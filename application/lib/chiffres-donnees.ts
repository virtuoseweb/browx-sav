// Données de « Mes chiffres » (§K.1 de la spécification) : une lecture de la base par requête et par page, puis les calculs des lots V, P et S tels quels.
// chargerBase lit la couverture puis les jours une seule fois ; D (dernier jour lisible) est la veille du jour de Paris du dernier curseur de mise à jour
// moins 10 minutes, comme periodesDe. Les ventes ne parlent jamais à Shopify : elles viennent de store/ventes.ts (§D.9) et de chiffres-sav-lecture.ts. Seuls
// les comptes des relances (groupes et paniers abandonnés, §K.8) sont lus dans Shopify, gardés cinq minutes et partagés par l'index et /business/relances.
// Chaque lecture secondaire (produits, clientèle, SAV) est isolée : un échec rend { etat: 'indisponible' } avec un code, journalisé côté serveur sans message
// brut, et n'efface pas le reste de la page.
import { lectureChiffres } from './lecture-gardee-serveur.ts';
import type { Db } from '../../store/db.ts';
import { lireMinutesParDemande } from '../../store/chiffres-reglages.ts';
import { lireCatalogue, lireCommandes, lireCouverture, lireJours, lireLignes, lireProduitsDesCommandes, lireProduitsParMois, lireProduitsPeriode, NUMEROS_PAR_APPEL_MAX } from '../../store/ventes.ts';
import type { Couverture } from '../../store/ventes.ts';
import { jourDeParis, jourPlus, joursDe } from '../../store/ventes-calcul.ts';
import { CHOIX_DEFAUT, enParametres, lireChoix, resoudrePeriode } from './chiffres-periodes.ts';
import type { Choix, CodeChoix, PeriodeResolue, Plage } from './chiffres-periodes.ts';
import { agregerPlage, comparerPlages, decomposerEcart, moisLu, moisPlus } from './chiffres-ventes.ts';
import type { AgregatPlage, Comparaison, Decomposition, JourHisto, MoisSerie } from './chiffres-ventes.ts';
import { analyserClientele, PREMIER_JOUR_BOUTIQUE, repartitionNouvelles } from './chiffres-clientele.ts';
import type { MoisClientele, SortieClientele } from './chiffres-clientele.ts';
import { ficheProduit, lignesProduits, periodesDuVerdict, trierEtFiltrer, verdictProduit } from './chiffres-produits.ts';
import type { FicheProduit, LigneProduit, OptionsTableau, ProduitPeriode, Verdict } from './chiffres-produits.ts';
import { courbeLancement } from './chiffres-lancements.ts';
import type { Lancements } from './chiffres-lancements.ts';
import { prevoir } from './chiffres-prevision.ts';
import type { SortiePrevision } from './chiffres-prevision.ts';
import { analyserSav, demandesParProduit, numeroNormalise, TRAITEMENTS } from './chiffres-sav.ts';
import type { CodeNoteSav, Comptes, Delai, SortieSav } from './chiffres-sav.ts';
import { lireCouvertureSav, lireDemandesSav, lireModeEnvoiService } from './chiffres-sav-lecture.ts';
import type { CouvertureSav } from './chiffres-sav-lecture.ts';
import { clesRepetees, LIBELLES_TRAITEMENT, libelleVerdict, phraseActualisation, statutProduit, TEXTES } from './chiffres-textes.ts';
import type { EtatDetail, IssueMinutes, RaisonSansProjection } from './chiffres-textes.ts';
import { montantCsv } from './chiffres-csv.ts';
import type { CelluleCsv } from './chiffres-csv.ts';
import type { ResultatActualisation } from '../../jobs/ventes-actualiser.ts';
import { PROPOSITIONS_EMAIL } from './business.ts';
import type { Groupe } from './business.ts';
import { roleDe } from '../../store/reglages.ts';
import { lireConsentementSegment, lirePaniersAbandonnes } from './lecture-directe.ts';
import type { ConsentementSegment, Lecture, PaniersAbandonnes } from './lecture-directe.ts';

type Lecteur = Pick<Db, 'select'>;
export type Parametres = Record<string, string | string[] | undefined>;
export type Lu<T> = { etat: 'ok'; valeur: T } | { etat: 'indisponible'; code: string };

export const JOURS_LUS_MAX = 1200; // borne de lireJours (§D.9)
const DIX_MINUTES_MS = 10 * 60_000;

// ---------- liens : l'état est dans l'URL, chaque lien interne le porte ----------

// Paramètres d'une requête de route (URLSearchParams) au format des pages : une clé répétée reste un tableau (lireChoix la refuse, comme sur une page).
export function parametresDe(s: URLSearchParams): Parametres {
  const p: Parametres = {};
  for (const cle of new Set(s.keys())) {
    const v = s.getAll(cle);
    p[cle] = v.length > 1 ? v : v[0];
  }
  return p;
}

export function hrefChiffres(chemin: string, choix: Choix, extra: Record<string, string> = {}, ancre?: string): string {
  const s = enParametres(choix);
  for (const [k, v] of Object.entries(extra)) s.set(k, v);
  const q = s.toString();
  return `${chemin}${q ? `?${q}` : ''}${ancre ? `#${ancre}` : ''}`;
}

// Champs cachés d'un formulaire GET : l'état courant moins les clés que le formulaire pose lui-même (sinon `cle_repetee`).
export function champsCaches(choix: Choix, sauf: readonly string[]): [string, string][] {
  return [...enParametres(choix).entries()].filter(([k]) => !sauf.includes(k));
}

// ---------- base commune ----------

export function dernierJourDe(majLe: Date | null): string | null {
  return majLe === null ? null : jourPlus(jourDeParis(new Date(majLe.getTime() - DIX_MINUTES_MS)), -1);
}

export interface BaseChiffres {
  etat: 'ok';
  choix: Choix; erreurs: CodeChoix[]; repetees: string[]; periode: PeriodeResolue; couverture: Couverture; jours: JourHisto[];
  dernierJour: string; maintenant: Date;
  courante: AgregatPlage; reference: AgregatPlage | null; comparaison: Comparaison; decomposition: Decomposition | null;
}
export interface BaseVide { etat: 'vide'; choix: Choix; erreurs: CodeChoix[]; couverture: Couverture }

async function journaliser<T>(code: string, f: () => Promise<T>): Promise<Lu<T>> {
  try {
    return { etat: 'ok', valeur: await f() };
  } catch (e) {
    console.error(`[mes-chiffres] ${code} : ${e instanceof Error ? e.name : 'erreur'}`);
    return { etat: 'indisponible', code };
  }
}

// État mixte du détail (lot GARDE : VENTES_DETAIL ouvert puis coupé, ou d'un seul côté) : des jours calculés après le premier jour de détail n'ont plus leur
// niveau commande. Leurs commandes lues seraient des 0 : les pages traitent alors le détail comme absent, jusqu'au recalcul de ces jours (`--reecrire`).
export function couvertureFiable(c: Couverture): Couverture {
  return c.trousDetail > 0 ? { ...c, premierJourDetail: null } : c;
}

export async function chargerBase(db: Lecteur, params: Parametres, maintenant: Date): Promise<BaseChiffres | BaseVide> {
  const couverture = couvertureFiable(await lireCouverture(db, maintenant));
  const d = dernierJourDe(couverture.majLe);
  if (d === null || couverture.premierJour === null) return { etat: 'vide', choix: CHOIX_DEFAUT, erreurs: [], couverture };
  const { choix, erreurs } = lireChoix(params, d);
  const periode = resoudrePeriode(choix, d, couverture.premierJour);
  const borne = jourPlus(d, 1 - JOURS_LUS_MAX);
  const de = couverture.premierJour > borne ? couverture.premierJour : borne;
  const jours = de <= d ? await lireJours(db, de, d) : [];
  const courante = agregerPlage(jours, periode.courante, maintenant);
  const reference = periode.couverture.reference ? agregerPlage(jours, periode.reference.plage, maintenant) : null;
  return {
    etat: 'ok', choix, erreurs, repetees: clesRepetees(params), periode, couverture, jours, dernierJour: d, maintenant,
    courante, reference, comparaison: comparerPlages(courante, reference), decomposition: decomposerEcart(courante, reference),
  };
}

// Les n derniers mois civils jusqu'au mois de D (le dernier en cours), du plus ancien au plus récent.
export function derniersMois(b: BaseChiffres, n: number): MoisSerie[] {
  const fin = b.dernierJour.slice(0, 7);
  return Array.from({ length: n }, (_, i) => moisLu(b.jours, moisPlus(fin, i - n + 1), b.maintenant, b.dernierJour));
}

// Les 30 derniers jours jusqu'à D sont-ils tous lus (total non nul) ? Condition pour la couverture de stock (§G.2, V2_UNITES30).
function trenteJoursLus(b: BaseChiffres): boolean {
  const lus = new Set(b.jours.filter((j) => j.totalCentimes !== null).map((j) => j.jour));
  return joursDe(jourPlus(b.dernierJour, -29), b.dernierJour).every((j) => lus.has(j));
}

// ---------- produits (lot P) ----------

export interface VueProduits {
  lignes: LigneProduit[]; moisCouverts: number; parMois: Awaited<ReturnType<typeof lireProduitsParMois>>;
  // Sous-lot W2, présents seulement quand l'appelant les demande : verdicts saisonniers (§G.2), demandes SAV rattachées (§H.4).
  // `incomplet` : verdict applicable, mais un jour manque dans la période ou sa comparaison (aucun verdict sur une somme partielle).
  verdicts?: 'calcules' | 'non_applicable' | 'incomplet'; sav?: SavProduits;
  // Un jour manque dans la période choisie ou dans sa comparaison : unités et ventes sont des minimums, les écarts ne sont pas calculés (null).
  plagesIncompletes: boolean;
}
// `inclure` (fiche produit) : un produit connu mais ni vendu sur les deux périodes ni en vente au catalogue reçoit sa ligne à 0 unité.
export interface OptionsProduits { verdicts?: boolean; sav?: boolean; inclure?: string }
export function chargerProduits(db: Lecteur, b: BaseChiffres, o: OptionsProduits = {}): Promise<Lu<VueProduits>> {
  return journaliser('produits', async () => {
    const p = b.periode;
    const debutMois = moisPlus(b.dernierJour.slice(0, 7), -14);
    const deMois = `${debutMois}-01` > b.couverture.premierJour! ? `${debutMois}-01` : b.couverture.premierJour!;
    const avec30 = trenteJoursLus(b);
    const incompletes = !plageLue(b, p.courante) || (b.reference !== null && !plageLue(b, p.reference.plage));
    const applicable = o.verdicts === true && verdictApplicable(p, b.choix) && b.reference !== null;
    const avecVerdicts = applicable && !incompletes;
    const decales = avecVerdicts ? periodesDuVerdict(p.courante, p.reference.plage, { premierJour: b.couverture.premierJour }) : { n1: null, n2: null };
    const lue = (x: { courante: Plage; reference: Plage } | null) => (x !== null && plageLue(b, x.courante) && plageLue(b, x.reference) ? x : null);
    const [n1, n2] = [lue(decales.n1), lue(decales.n2)];
    const lirePaire = (x: { courante: Plage; reference: Plage } | null) =>
      x === null ? Promise.resolve(null) : Promise.all([lireProduitsPeriode(db, x.courante.de, x.courante.a), lireProduitsPeriode(db, x.reference.de, x.reference.a)]).then(([c, r]) => ({ courante: c, reference: r }));
    const [courante, reference, parMois, catalogue, trente, l1, l2, sav] = await Promise.all([
      lireProduitsPeriode(db, p.courante.de, p.courante.a),
      b.reference === null ? Promise.resolve(null) : lireProduitsPeriode(db, p.reference.plage.de, p.reference.plage.a),
      lireProduitsParMois(db, deMois, b.dernierJour),
      lireCatalogue(db),
      avec30 ? lireProduitsPeriode(db, jourPlus(b.dernierJour, -29), b.dernierJour) : Promise.resolve(null),
      lirePaire(n1), lirePaire(n2),
      o.sav === true ? chargerSavProduits(db, b) : Promise.resolve(undefined),
    ]);
    const couverts = new Set(derniersMois(b, 15).filter((m) => m.statut === 'complet' || m.statut === 'en_cours').map((m) => m.mois));
    const vendus = o.inclure !== undefined && !courante.some((x) => x.cle === o.inclure) && !(reference ?? []).some((x) => x.cle === o.inclure);
    const actif = catalogue.find((x) => x.cle === o.inclure)?.statut?.toUpperCase() === 'ACTIVE';
    const titreConnu = catalogue.find((x) => x.cle === o.inclure)?.titre ?? parMois.find((x) => x.cle === o.inclure)?.titre ?? o.inclure;
    const courantes = vendus && !actif ? [...courante, { cle: o.inclure!, titre: titreConnu!, quantite: 0, caCentimes: 0, coutCentimes: 0, joursAvecVentes: 0, premierJour: p.courante.de, dernierJour: p.courante.de }] : courante;
    const verdicts = avecVerdicts && reference !== null ? verdictsDe({ courante, reference, n1: l1, n2: l2 }) : undefined;
    const calculees = lignesProduits({
      courante: courantes, reference, mois: parMois, catalogue, plage: p.courante, moisFin: b.dernierJour.slice(0, 7), dernierJour: b.dernierJour, moisCouverts: couverts,
      ...(trente === null ? {} : { unites30: new Map(trente.map((x) => [x.cle, x.quantite])) }),
      ...(verdicts === undefined ? {} : { verdicts }),
      ...(sav?.etat === 'ok' ? { demandesParProduit: sav.parProduit } : {}),
    });
    // Une somme partielle contre une somme entière n'est pas un écart : non calculé, jamais affiché comme exact.
    const lignes = incompletes ? calculees.map((l) => ({ ...l, ecartUnites: null, ecartUnitesRelatif: null, ecartCaRelatif: null })) : calculees;
    return {
      lignes, moisCouverts: couverts.size, parMois, plagesIncompletes: incompletes,
      ...(o.verdicts === true ? { verdicts: avecVerdicts ? 'calcules' as const : applicable ? 'incomplet' as const : 'non_applicable' as const } : {}),
      ...(sav === undefined ? {} : { sav }),
    };
  });
}

// ---------- verdict saisonnier (§G.2), applicable à un mois, un trimestre ou un semestre comparés à la période d'avant ----------

export function verdictApplicable(p: PeriodeResolue, choix: Choix): boolean {
  return choix.contre === 'avant' && (p.type === 'mois' || p.type === 'trimestre' || p.type === 'semestre') && p.couverture.reference;
}

// Une plage est lue quand chacun de ses jours est calculé en base (un jour manquant n'est jamais un jour sans vente).
function plageLue(b: BaseChiffres, x: Plage): boolean {
  const lus = new Set(b.jours.map((j) => j.jour));
  return joursDe(x.de, x.a).every((j) => lus.has(j));
}

type Paire = { courante: readonly ProduitPeriode[]; reference: readonly ProduitPeriode[] } | null;
// Verdict de chaque produit vendu sur la période ou sa comparaison : les unités de la boutique sont la somme de TOUS les produits de chaque période.
export function verdictsDe(e: { courante: readonly ProduitPeriode[]; reference: readonly ProduitPeriode[]; n1: Paire; n2: Paire }): Map<string, Verdict> {
  const total = (x: readonly ProduitPeriode[]) => x.reduce((s, p) => s + p.quantite, 0);
  const de = (x: readonly ProduitPeriode[] | undefined, cle: string): number => x?.find((p) => p.cle === cle)?.quantite ?? 0;
  const boutique = {
    courante: total(e.courante), reference: total(e.reference),
    n1Courante: e.n1 ? total(e.n1.courante) : null, n1Reference: e.n1 ? total(e.n1.reference) : null,
    n2Courante: e.n2 ? total(e.n2.courante) : null, n2Reference: e.n2 ? total(e.n2.reference) : null,
  };
  const v = new Map<string, Verdict>();
  for (const cle of new Set([...e.courante, ...e.reference].map((p) => p.cle))) {
    const r = verdictProduit({
      produit: {
        courante: de(e.courante, cle), reference: de(e.reference, cle),
        n1Courante: e.n1 ? de(e.n1.courante, cle) : null, n1Reference: e.n1 ? de(e.n1.reference, cle) : null,
        n2Courante: e.n2 ? de(e.n2.courante, cle) : null, n2Reference: e.n2 ? de(e.n2.reference, cle) : null,
      },
      boutique,
    });
    if (r !== null) v.set(cle, r);
  }
  return v;
}

// ---------- tableau des produits : liens, export (§K.5) ----------

export const CHEMIN_PRODUITS = '/business/produits';
// Réglages du tableau portés par les liens du sélecteur (§K.1) ; la page n'en fait pas partie (un changement de période revient à la première).
export function extraTableau(o: OptionsTableau): Record<string, string> {
  const e: Record<string, string> = {};
  if (o.tri !== 'rang') e.tri = o.tri;
  if (o.sens === 'desc') e.sens = 'desc';
  if (o.recherche !== '') e.q = o.recherche;
  if (o.statut !== 'tous') e.statut = o.statut;
  return e;
}
// La clé d'un produit peut contenir des espaces, des accents ou une barre (« t:<titre> ») : toujours encodée dans le chemin.
export const hrefFiche = (cle: string, choix: Choix, extra: Record<string, string> = {}, ancre?: string): string => hrefChiffres(`${CHEMIN_PRODUITS}/${encodeURIComponent(cle)}`, choix, extra, ancre);

// Toutes les lignes filtrées et triées, page après page (l'export ne s'arrête pas à la première page).
export function toutesLesLignes(lignes: readonly LigneProduit[], o: OptionsTableau): LigneProduit[] {
  const premiere = trierEtFiltrer(lignes, { ...o, page: 1 });
  const toutes = [...premiere.lignes];
  for (let page = 2; page <= premiere.pages; page++) toutes.push(...trierEtFiltrer(lignes, { ...o, page }).lignes);
  return toutes;
}

const pourCent = (r: number | null): number | null => (r === null ? null : Math.round(r * 1000) / 10);
const montant = (c: number | null): CelluleCsv => (c === null ? null : montantCsv(c));

// `savMinimum` : période à cheval sur le début du détail, les deux colonnes SAV sont des minimums et leur en-tête le dit.
export function csvProduits(lignes: readonly LigneProduit[], verdicts: boolean, savMinimum = false): { entetes: string[]; lignes: CelluleCsv[][] } {
  const auMoins = savMinimum ? ' (au moins)' : '';
  const entetes = ['Rang', 'Produit', 'Statut', 'Unités', 'Unités sur la période comparée', 'Écart des unités (%)', 'Ventes hors taxes estimées (€)', 'Ventes comparées (€)', 'Écart des ventes (%)',
    'Part des ventes (%)', 'Coût (€)', 'Marge (€)', 'Taux de marge (%)', `Demandes SAV${auMoins}`, `Demandes pour 100 unités${auMoins}`, 'Stock', 'Jours de stock', ...(verdicts ? ['Verdict saisonnier'] : [])];
  return {
    entetes,
    lignes: lignes.map((l): CelluleCsv[] => [
      l.rang, l.titre, statutProduit(l.statut, l.surCatalogue), l.unites, l.unitesReference, pourCent(l.ecartUnitesRelatif), montant(l.caCentimes), montant(l.caReferenceCentimes), pourCent(l.ecartCaRelatif),
      pourCent(l.partCa), montant(l.coutCentimes), montant(l.margeCentimes), pourCent(l.tauxMarge), l.demandesSav, l.savPour100Unites === null ? null : Math.round(l.savPour100Unites * 10) / 10,
      l.stock, l.couvertureJours === null ? null : Math.round(l.couvertureJours), ...(verdicts ? [l.verdict === null ? null : libelleVerdict(l.verdict)] : []),
    ]),
  };
}

// Un mois par ligne ; un mois en cours n'a ni sortie ni solde, une perte inconnue reste vide (jamais 0).
export function csvClientele(mois: readonly MoisClientele[]): { entetes: string[]; lignes: CelluleCsv[][] } {
  return {
    entetes: ['Mois', 'Mois en cours', 'Nouvelles clientes', 'Sorties', 'Revenues', 'Actives sur 12 mois', 'Perdues', 'Solde', 'Commandes de nouvelles clientes', 'Commandes de clientes déjà venues',
      'Commandes sans compte', 'Ventes des nouvelles clientes (€)', 'Ventes des clientes déjà venues (€)', 'Part des nouvelles clientes (%)'],
    lignes: mois.map((m): CelluleCsv[] => [
      m.mois, m.enCours ? 'oui' : 'non', m.acquises, m.enCours ? null : m.sorties, m.reactivees, m.actives12, m.enCours ? null : m.perdues, m.enCours ? null : m.solde,
      m.commandesNouvelles, m.commandesRecurrentes, m.commandesSansCompte, montant(m.ventesNouvellesCentimes), montant(m.ventesRecurrentesCentimes), pourCent(m.partNouvelles),
    ]),
  };
}

// ---------- SAV rattaché aux produits (§H.4) : seulement avec le détail des commandes ----------

// `minimumDepuis` : la période commence avant le premier jour lu en détail, les demandes rattachées sont des minimums (null : période entièrement couverte).
export type SavProduits =
  | { etat: 'ok'; rattachees: number; sansRattachement: number; parProduit: Map<string, number>; minimumDepuis: string | null }
  | { etat: 'detail_absent' } | { etat: 'avant_detail'; depuis: string } | { etat: 'indisponible' };
// Demandes de la période ; leurs numéros (500 au plus par appel) retrouvent les produits achetés. Sans détail : « absent », jamais 0 ; période finie avant le
// premier jour lu en détail : « avant le détail » (aucune commande à retrouver, jamais 0). Clé de hachage absente ou base illisible : « indisponible ».
export async function chargerSavProduits(db: Lecteur, b: BaseChiffres): Promise<SavProduits> {
  const premier = b.couverture.premierJourDetail;
  if (premier === null) return { etat: 'detail_absent' };
  if (b.periode.courante.a < premier) return { etat: 'avant_detail', depuis: premier };
  const l = await journaliser('sav-produits', async () => {
    const demandes = await lireDemandesSav(db, b.periode.courante.de, b.periode.courante.a, b.maintenant);
    const numeros = [...new Set(demandes.map((d) => numeroNormalise(d.commande)).filter((n): n is string => n !== null))];
    const produits = new Map<string, { cle: string; quantite: number }[]>();
    for (let i = 0; i < numeros.length; i += NUMEROS_PAR_APPEL_MAX) {
      for (const [k, v] of await lireProduitsDesCommandes(db, numeros.slice(i, i + NUMEROS_PAR_APPEL_MAX))) produits.set(k, v);
    }
    return demandesParProduit(demandes, produits);
  });
  if (l.etat !== 'ok') return { etat: 'indisponible' };
  return { etat: 'ok', rattachees: l.valeur.rattachees, sansRattachement: l.valeur.sansRattachement, parProduit: l.valeur.parProduit, minimumDepuis: b.periode.courante.de < premier ? premier : null };
}

// ---------- fiche produit (§K.5 bis) ----------

export const CLE_PRODUIT_MAX = 120;
export interface VueFiche {
  fiche: FicheProduit; detail: EtatDetail; sav: SavProduits; verdicts: 'calcules' | 'non_applicable' | 'incomplet'; plagesIncompletes: boolean; produitId: number | null;
  stock: { disponible: number | null; couvertureJours: number | null; ruptureLe: string | null }; // celui de la ligne du tableau : la fiche et le tableau disent la même chose
}
export function etatDetail(c: Couverture): EtatDetail {
  if (c.premierJourDetail === null) return { etat: 'absent' };
  if (c.premierJour !== null && c.premierJourDetail > c.premierJour) return { etat: 'partiel', depuis: c.premierJourDetail };
  return { etat: 'complet' };
}
// Mois couverts : chaque jour du mois depuis l'ouverture de la boutique et jusqu'à D est calculé (le mois d'ouverture n'est pas « incomplet » pour les
// jours d'avant). L'ouverture est celle de la boutique, pas le premier jour lu : un historique qui commence le 5 août laisse août incomplet (comme Ventes).
export function moisCouvertsDe(b: Pick<BaseChiffres, 'jours' | 'dernierJour'>): Set<string> {
  const lus = new Set(b.jours.map((j) => j.jour));
  const ouverture = PREMIER_JOUR_BOUTIQUE;
  const couverts = new Set<string>();
  for (let m = ouverture.slice(0, 7); m <= b.dernierJour.slice(0, 7); m = moisPlus(m, 1)) {
    const de = `${m}-01` < ouverture ? ouverture : `${m}-01`;
    const fin = jourPlus(`${moisPlus(m, 1)}-01`, -1);
    if (joursDe(de, fin < b.dernierJour ? fin : b.dernierJour).every((j) => lus.has(j))) couverts.add(m);
  }
  return couverts;
}
// null : produit inconnu (ni au catalogue, ni dans l'historique lu). La clé n'entre jamais dans une requête : elle est comparée en mémoire.
export function chargerFiche(db: Lecteur, b: BaseChiffres, cle: string): Promise<Lu<VueFiche | null>> {
  return journaliser('fiche', async () => {
    if (typeof cle !== 'string' || cle.length < 1 || cle.length > CLE_PRODUIT_MAX) return null;
    const de = b.jours[0]?.jour ?? b.couverture.premierJour!;
    const [catalogue, mois] = await Promise.all([lireCatalogue(db), lireProduitsParMois(db, de, b.dernierJour)]);
    const k = catalogue.find((x) => x.cle === cle) ?? null;
    if (k === null && !mois.some((m) => m.cle === cle)) return null;
    const detail = etatDetail(b.couverture);
    const borne = jourPlus(b.dernierJour, 1 - JOURS_LUS_MAX);
    const deDetail = b.couverture.premierJourDetail === null ? null : b.couverture.premierJourDetail > borne ? b.couverture.premierJourDetail : borne;
    const [vue, commandes, lignes] = await Promise.all([
      chargerProduits(db, b, { verdicts: true, sav: true, inclure: cle }),
      deDetail === null ? Promise.resolve([]) : lireCommandes(db, deDetail, b.dernierJour),
      deDetail === null ? Promise.resolve([]) : lireLignes(db, deDetail, b.dernierJour),
    ]);
    if (vue.etat !== 'ok') throw new Error('produits illisibles');
    const ligne = vue.valeur.lignes.find((l) => l.cle === cle);
    if (ligne === undefined) throw new Error('ligne du produit absente');
    // Seules les commandes qui contiennent le produit comptent (acheteuses, réachat, achetés avec).
    const refs = new Set(lignes.filter((l) => l.produitCle === cle && l.quantite > 0).map((l) => l.ref));
    const sav = vue.valeur.sav ?? { etat: 'indisponible' as const };
    const fiche = ficheProduit({
      cle, ligne, mois, commandes: commandes.filter((c) => refs.has(c.ref)), lignes: lignes.filter((l) => refs.has(l.ref)), catalogue: k, plage: b.periode.courante, dernierJour: b.dernierJour,
      moisCouverts: moisCouvertsDe(b),
      ...(sav.etat === 'ok' ? { savRattache: { demandes: sav.parProduit.get(cle) ?? 0, rattachees: sav.rattachees, sansRattachement: sav.sansRattachement } } : {}),
    });
    const id = k?.produitId ?? (/^p:([1-9]\d{0,14})$/.exec(cle) ? Number(cle.slice(2)) : null);
    return {
      fiche, detail, sav, verdicts: vue.valeur.verdicts ?? 'non_applicable', plagesIncompletes: vue.valeur.plagesIncompletes, produitId: id,
      stock: { disponible: ligne.stock, couvertureJours: ligne.couvertureJours, ruptureLe: ligne.couvertureJours === null ? null : jourPlus(b.dernierJour, Math.round(ligne.couvertureJours)) },
    };
  });
}

// Trois derniers mois clos contre les mêmes de l'an dernier (entrée de « À regarder ») ; null sous 15 mois couverts.
export function produits3Mois(b: BaseChiffres, v: VueProduits): { cle: string; titre: string; unitesCourantes: number; unitesReference: number }[] | null {
  const serie = derniersMois(b, 16);
  const clos = serie.filter((m) => m.statut === 'complet').map((m) => m.mois);
  const fin = clos[clos.length - 1];
  if (fin === undefined) return null;
  const courants = [moisPlus(fin, -2), moisPlus(fin, -1), fin];
  const anciens = courants.map((m) => moisPlus(m, -12));
  if (![...courants, ...anciens].every((m) => clos.includes(m))) return null;
  const somme = new Map<string, { titre: string; c: number; r: number }>();
  for (const x of v.parMois) {
    const e = somme.get(x.cle) ?? { titre: x.titre, c: 0, r: 0 };
    if (courants.includes(x.mois)) e.c += x.quantite;
    if (anciens.includes(x.mois)) e.r += x.quantite;
    somme.set(x.cle, e);
  }
  return [...somme.entries()].map(([cle, e]) => ({ cle, titre: e.titre, unitesCourantes: e.c, unitesReference: e.r }));
}

// ---------- clientèle (lot P) : seulement avec le détail des commandes ----------

export type Repartition = ReturnType<typeof repartitionNouvelles>;
// repartition et repartitionReference (sous-lot W2) : nouvelles contre récurrentes sur la plage et sur sa comparaison (null sans comparaison).
export type VueClientele = { detail: false } | { detail: true; premierJourDetail: string; sortie: SortieClientele; repartition?: Repartition; repartitionReference?: Repartition | null };
export function chargerClientele(db: Lecteur, b: BaseChiffres): Promise<Lu<VueClientele>> {
  return journaliser('clientele', async () => {
    const premier = b.couverture.premierJourDetail;
    if (premier === null) return { detail: false } as const;
    const borne = jourPlus(b.dernierJour, 1 - JOURS_LUS_MAX);
    const de = premier > borne ? premier : borne;
    const commandes = await lireCommandes(db, de, b.dernierJour);
    return {
      detail: true, premierJourDetail: premier, sortie: analyserClientele(commandes, { premierJourDetail: premier, premierMois: de.slice(0, 7), dernierMois: b.dernierJour.slice(0, 7), dernierJour: b.dernierJour }),
      repartition: repartitionNouvelles(commandes, b.periode.courante), repartitionReference: b.reference === null ? null : repartitionNouvelles(commandes, b.periode.reference.plage),
    } as const;
  });
}

// Clientèle utilisable : seulement si le détail couvre toute l'histoire de la boutique (couvertureComplete du lot P). Détail partiel (premier « Actualiser »
// sur une base remplie sans détail, ou détail lu depuis une date) : les comptes d'acquises et d'actives seraient faux, ils ne sont ni montrés ni passés
// à la prévision ; la page dit depuis quand le détail est lu. Trous de détail (lot GARDE) : couvertureFiable.
export type ClienteleLue = { etat: 'fiable'; sortie: SortieClientele } | { etat: 'indisponible' } | { etat: 'detail_absent' } | { etat: 'partielle'; depuis: string };
export function clienteleLue(l: Lu<VueClientele>): ClienteleLue {
  if (l.etat !== 'ok') return { etat: 'indisponible' };
  if (!l.valeur.detail) return { etat: 'detail_absent' };
  if (!l.valeur.sortie.couvertureComplete) return { etat: 'partielle', depuis: l.valeur.premierJourDetail };
  return { etat: 'fiable', sortie: l.valeur.sortie };
}

// ---------- lancements (lot P) et prévision (lot V) ----------

export function chargerLancements(db: Lecteur, b: BaseChiffres): Promise<Lu<Lancements | null>> {
  return journaliser('lancements', async () => {
    const premier = b.couverture.premierJourDetail;
    if (premier === null) return null;
    const borne = jourPlus(b.dernierJour, 1 - JOURS_LUS_MAX);
    const de = premier > borne ? premier : borne;
    const [lignes, catalogue] = await Promise.all([lireLignes(db, de, b.dernierJour), lireCatalogue(db)]);
    return courbeLancement({ lignes, catalogue, premierJourDetail: premier, dernierJour: b.dernierJour });
  });
}

export function prevision(b: BaseChiffres, clientele: Lu<VueClientele>, lancements: Lancements | null, lancementsPrevus: number): SortiePrevision {
  const c = clienteleLue(clientele);
  const mois = c.etat === 'fiable' ? c.sortie.mois : [];
  return prevoir({ jours: b.jours, clientele: mois, courbe: lancements?.courbe ?? null, lancementsPrevus: [lancementsPrevus, lancementsPrevus, lancementsPrevus], dernierJour: b.dernierJour });
}

// ---------- SAV (lot S) ----------

export function chargerSav(db: Lecteur, b: BaseChiffres): Promise<Lu<SortieSav>> {
  return journaliser('sav', async () => {
    const p = b.periode;
    const ref = b.reference === null ? null : p.reference.plage;
    const de = ref !== null && ref.de < p.courante.de ? ref.de : p.courante.de;
    const a = ref !== null && ref.a > p.courante.a ? ref.a : p.courante.a;
    const [demandes, couverture, mode, minutes] = await Promise.all([
      lireDemandesSav(db, de, a, b.maintenant), lireCouvertureSav(db), lireModeEnvoiService(db), lireMinutesParDemande(db),
    ]);
    return analyserSav({
      demandes, plage: p.courante, reference: ref, couverture, commandes: { courante: b.courante.commandes, reference: b.reference?.commandes ?? null },
      minutesParDemande: minutes, maintenant: b.maintenant, mode: mode.mode,
    });
  });
}

// ---------- relances (§K.8) : comptes Shopify partagés par l'index et la page des relances (mêmes clés de cache, cinq minutes) ----------

export const cleConsentement = (g: Groupe): string => `consentement:${g.cle}${g.filtres.produit ? `:${g.filtres.produit.id}:${g.filtres.produit.depuisJours}:${g.filtres.produit.jusquaJours}` : ''}`;
export const lireConsentementGroupe = (g: Groupe): Promise<Lecture<ConsentementSegment>> => lectureChiffres(cleConsentement(g), () => lireConsentementSegment(process.env, g.segment, g.filtres));
export const lirePaniersPartages = (): Promise<Lecture<PaniersAbandonnes>> => lectureChiffres('paniers-abandonnes', () => lirePaniersAbandonnes(process.env, new Date()));

// Demandes par mois civil (§K.7, volume sur 12 mois) : jusqu'à D, comme la plage. Un mois fini avant la première demande enregistrée n'a pas de compte (null,
// jamais 0) ; le mois d'ouverture et le mois en cours sont partiels.
export interface MoisSav { mois: string; demandes: number | null; partiel: boolean }
export function moisSav(demandes: readonly { jour: string }[], couverture: CouvertureSav, dernierJour: string, n = 12): MoisSav[] {
  const fin = dernierJour.slice(0, 7);
  return Array.from({ length: n }, (_, i) => {
    const mois = moisPlus(fin, i - n + 1);
    const debut = `${mois}-01`;
    const finMois = jourPlus(`${moisPlus(mois, 1)}-01`, -1);
    const borne = finMois < dernierJour ? finMois : dernierJour;
    const premier = couverture.premierJour;
    if (premier === null || borne < premier) return { mois, demandes: null, partiel: false };
    return { mois, demandes: demandes.filter((d) => d.jour >= debut && d.jour <= borne).length, partiel: debut < premier || finMois > dernierJour };
  });
}
// Une lecture de plus (12 mois jusqu'à D), isolée : un échec n'efface pas le reste de la page SAV.
export function chargerSavMois(db: Lecteur, b: BaseChiffres, n = 12): Promise<Lu<MoisSav[]>> {
  return journaliser('sav-mois', async () => {
    const de = `${moisPlus(b.dernierJour.slice(0, 7), 1 - n)}-01`;
    const [demandes, couverture] = await Promise.all([lireDemandesSav(db, de, b.dernierJour, b.maintenant), lireCouvertureSav(db)]);
    return moisSav(demandes, couverture, b.dernierJour, n);
  });
}

// Par produit (§K.7, point 8) : les dix produits les plus cités par les demandes de la période, avec leur titre du catalogue (« t:<titre> » : le titre lui-même).
export interface ProduitSav { cle: string; titre: string; demandes: number }
export async function produitsSav(db: Lecteur, sav: SavProduits, n = 10): Promise<ProduitSav[]> {
  if (sav.etat !== 'ok') return [];
  const catalogue = await lireCatalogue(db);
  const titres = new Map(catalogue.map((x) => [x.cle, x.titre]));
  return [...sav.parProduit.entries()]
    .map(([cle, demandes]) => ({ cle, titre: titres.get(cle) ?? (cle.startsWith('t:') ? cle.slice(2) : cle), demandes }))
    .sort((a, b) => b.demandes - a.demandes || a.titre.localeCompare(b.titre, 'fr'))
    .slice(0, n);
}

// Ce que la page SAV, la carte de l'index et l'export montrent de la sortie du lot S (revue W3) : une période comparée qui commence avant la première
// demande n'est jamais montrée (ses comptes seraient une somme partielle prise pour un total, §1.4) ; une période choisie à cheval sur l'ouverture est
// dite partielle ; la note « envoi coupé : aucune demande traitée seule » n'est gardée que si c'est vrai sur la période (le mode est celui d'aujourd'hui).
export interface VueSav {
  reference: Comptes | null; premiereReponseReference: Delai | null; partielle: boolean; reponsesService: number;
  notes: CodeNoteSav[]; sansProjection: RaisonSansProjection | null;
}
export function vueSav(s: SortieSav): VueSav {
  const refEntiere = s.etatReference === 'ok';
  const n = s.courante.parTraitement;
  const partielle = s.notes.includes('historique_court');
  return {
    reference: refEntiere ? s.reference : null,
    premiereReponseReference: refEntiere ? s.premiereReponseReference : null,
    partielle, reponsesService: n.traite_seul + n.service_puis_equipe,
    notes: s.notes.filter((c) => c !== 'envoi_coupe_aucun_traite_seul' || n.traite_seul === 0),
    sansProjection: s.temps.parMois !== null ? null : s.notes.includes('periode_en_cours') ? 'en_cours' : partielle || s.etat !== 'ok' ? 'incomplete' : 'courte',
  };
}

// Export SAV (§K.7, point 9) : des comptes et des délais, jamais un numéro de commande ni une donnée de cliente. Une valeur inconnue reste vide (jamais 0).
// Période comparée partielle : colonne vide et dite ; période choisie partielle : dite dans l'en-tête (comptes minimums).
export function csvSav(s: SortieSav, libelleSujet: (cle: string | null) => string): { entetes: string[]; lignes: CelluleCsv[][] } {
  const v = vueSav(s);
  const r = v.reference;
  const minutes = (x: number | null): number | null => (x === null ? null : Math.round(x));
  const dixieme = (x: number | null): number | null => (x === null ? null : Math.round(x * 10) / 10);
  return {
    entetes: ['Mesure', v.partielle ? 'Période choisie (partielle, comptes minimums)' : 'Période choisie', s.reference !== null && r === null ? 'Période comparée (pas de comparaison)' : 'Période comparée'],
    lignes: [
      ['Demandes', s.courante.demandes, r?.demandes ?? null],
      ...TRAITEMENTS.map((t): CelluleCsv[] => t === 'aurait_traite_seul'
        ? [LIBELLES_TRAITEMENT[t], s.ombreMesuree ? s.courante.parTraitement[t] : 'non mesuré', r === null ? null : s.ombreMesureeReference === false ? 'non mesuré' : r.parTraitement[t]]
        : [LIBELLES_TRAITEMENT[t], s.courante.parTraitement[t], r?.parTraitement[t] ?? null]),
      ['Demandes pour 100 commandes', dixieme(s.tauxParCommande.courante === null ? null : s.tauxParCommande.courante * 100), dixieme(s.tauxParCommande.reference === null ? null : s.tauxParCommande.reference * 100)],
      ['Première réponse, médiane (minutes)', minutes(s.premiereReponse.medianeMinutes), minutes(v.premiereReponseReference?.medianeMinutes ?? null)],
      ['Première réponse, moyenne (minutes)', minutes(s.premiereReponse.moyenneMinutes), minutes(v.premiereReponseReference?.moyenneMinutes ?? null)],
      ['Durée de traitement, médiane (minutes)', minutes(s.traitement.medianeMinutes), null],
      ['Base du temps récupéré (minutes par demande)', s.temps.minutesParDemande, null],
      ['Heures récupérées (traitées seules)', dixieme(s.temps.heures), null],
      ['Heures qui auraient été récupérées (l\'aurait traitée seule)', s.temps.heuresPotentielles === null ? 'non mesuré' : dixieme(s.temps.heuresPotentielles), null],
      ...s.motifs.map((m): CelluleCsv[] => [`Motif : ${libelleSujet(m.sujet)}`, m.demandes, r === null ? null : m.reference]),
    ],
  };
}

// Adresse de session de l'action des minutes (commandes-minutes.ts) : nulle sans session ou hors liste, même règle que les réglages (roleDe). Seul l'appel
// auth() reste dans l'action ; la règle est ici, testée avec le vrai magasin (contrats-chiffres.spec.ts).
export function adresseAutorisee(email: string | null | undefined, autorisee: (a: string | null | undefined) => boolean, adressesAdmin: string | undefined): string | null {
  const a = email ?? '';
  if (a === '') return null;
  return roleDe(a, autorisee(a), adressesAdmin) === null ? null : a;
}

// Groupe de réachat d'un produit : ses paramètres d'URL, portés par le sélecteur de /business/relances et par le lien de la fiche produit (W-M1).
export function extraReachat(g: Groupe): Record<string, string> {
  const p = g.filtres.produit;
  return p === undefined ? {} : { groupe: g.cle, produit: String(p.id), depuis: String(p.depuisJours), jusqua: String(p.jusquaJours) };
}

// « À regarder » (constat groupe_a_relancer, §F.7) : seuls les groupes dont le but est de relancer ; l'appelant nomme le groupe par l'indice dans CE tableau.
const BUT_RELANCER = new Set(PROPOSITIONS_EMAIL.flatMap((p) => (p.type === 'groupe' && p.but === 'relancer' ? [p.groupe.cle] : [])));
export function groupesAConstater<T extends { g: Groupe }>(comptes: readonly T[]): T[] {
  return comptes.filter((c) => BUT_RELANCER.has(c.g.cle));
}

// Réglage « minutes par demande » (§K.7, point 4), dépendances passées par app/(app)/business/sav/commandes-minutes.ts : aucune écriture sans adresse de
// session. La validation reste celle du magasin (store/chiffres-reglages.ts, `minutes_invalides`) : rien n'est écrit pour une valeur refusée.
export interface DependancesMinutes {
  adresse: () => Promise<string | null>;
  ecrire: (auteur: string, valeur: string) => Promise<{ avant: number; apres: number }>;
  journal: (ligne: string) => void;
}
export async function enregistrerMinutesAvec(d: DependancesMinutes, valeur: string): Promise<{ issue: IssueMinutes; minutes: number | null }> {
  const adresse = await d.adresse();
  if (adresse === null || adresse === '') return { issue: 'session', minutes: null };
  try {
    const r = await d.ecrire(adresse, valeur.trim());
    return { issue: r.avant === r.apres ? 'inchange' : 'enregistre', minutes: r.apres };
  } catch (e) {
    if (e instanceof Error && e.message === 'minutes_invalides') return { issue: 'refuse', minutes: null };
    d.journal(`[mes-chiffres] minutes : ${e instanceof Error ? e.name : 'erreur'}`);
    return { issue: 'erreur', minutes: null };
  }
}
// Adresse de retour : toujours /business/sav (jamais une adresse du formulaire), avec les seules clés de période en forme courte, puis l'issue.
const CLES_CHOIX = ['periode', 'ancre', 'du', 'au', 'contre', 'cdu', 'cau', 'mesure'] as const;
const VALEUR_CHOIX = /^[0-9a-z-]{1,12}$/;
export const ISSUES_MINUTES: readonly IssueMinutes[] = ['enregistre', 'inchange', 'refuse', 'session', 'erreur'];
export function cibleMinutes(champ: (cle: string) => string | null, issue: IssueMinutes): string {
  const q = new URLSearchParams();
  for (const k of CLES_CHOIX) { const v = champ(k); if (v !== null && VALEUR_CHOIX.test(v)) q.set(k, v); }
  q.set('reglage', issue);
  return `/business/sav?${q.toString()}#temps`;
}

// Corps de l'action « Actualiser » (§K.2), dépendances passées par app/(app)/business/commandes-actualiser.ts : aucune relecture sans rôle d'équipe. Le proxy coupe
// déjà toute requête hors liste, mais une action ne s'appuie pas sur une garde extérieure (lib/role.ts) : le contrôle est ici et testé seul.
export type EtatActualiser = { phrase: string | null; etat: string | null; essai: number };
export interface DependancesActualiser {
  role: () => Promise<'admin' | 'equipe' | null>;
  relire: (maintenant: Date) => Promise<ResultatActualisation>;
  rafraichir: () => void | Promise<void>;
  journal: (ligne: string) => void;
}
export async function actualiserAvec(d: DependancesActualiser, precedent: EtatActualiser, maintenant: Date): Promise<EtatActualiser> {
  const essai = precedent.essai + 1;
  if ((await d.role()) === null) return { phrase: TEXTES.sessionExpiree, etat: 'session', essai };
  const r = await d.relire(maintenant);
  if (r.etat === 'erreur') d.journal(`[mes-chiffres] actualiser : ${r.code ?? 'erreur'}`);
  if (r.etat === 'ok' || r.etat === 'borne') await d.rafraichir();
  return { phrase: phraseActualisation(r, maintenant, dernierJourDe(r.majLe)), etat: r.etat, essai };
}

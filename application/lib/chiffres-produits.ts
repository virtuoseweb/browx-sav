// Lot P de « Mes chiffres » : tableau de tous les produits, verdict saisonnier, fiche produit, réachat, produits à pousser.
// Module PUR : aucune base, aucun réseau, aucun texte d'écran (des codes et des nombres ; les phrases viennent de la vague 2).
// Les types d'entrée sont des miroirs de store/ventes.ts (§D.9 de la spécification) : aucun import entre lots en vague 1.
import { jourPlus, joursDe } from '../../store/ventes-calcul.ts';

// ---------- types miroirs ----------
// miroir de store/ventes.ts, §D.9 de la spécification
export interface ProduitPeriode {
  cle: string; titre: string; quantite: number;
  caCentimes: number | null; coutCentimes: number | null; // null si un jour du produit a null
  joursAvecVentes: number; premierJour: string; dernierJour: string;
}
// miroir de store/ventes.ts, §D.9 de la spécification
export interface ProduitMois { mois: string; cle: string; titre: string; quantite: number; caCentimes: number | null; coutCentimes: number | null }
// miroir de store/ventes.ts, §D.9 de la spécification
export interface CommandeHisto {
  ref: number; jour: string; creeeLe: Date; clientCle: string | null;
  totalCentimes: number | null; remisesCentimes: number | null; portCentimes: number | null; taxeCentimes: number | null; rembourseCentimes: number | null;
  devise: string | null;
}
// miroir de store/ventes.ts, §D.9 de la spécification
export interface LigneHisto { ref: number; jour: string; produitCle: string; varianteId: number | null; quantite: number; caCentimes: number | null; coutCentimes: number | null }
// miroir de store/ventes.ts, §D.9 de la spécification
export interface ProduitCatalogue {
  cle: string; produitId: number; titre: string; statut: string | null; creeLe: Date | null;
  variantes: number; variantesAvecCout: number;
  coutMoyenCentimes: number | null; coutMinCentimes: number | null; coutMaxCentimes: number | null;
  stock: number | null; luLe: Date;
}
// miroir de application/lib/chiffres-periodes.ts (lot V)
export interface Plage { de: string; a: string }

// ---------- réglages ----------
export const MIN_UNITES_VERDICT = 30;
export const SEUIL_VERDICT = 0.1;
export const MIN_ECHANTILLON_DELAI = 20;
export const MATURITE_REACHAT_JOURS = 90;
export const MIN_COACHATS = 10;
export const MIN_PRODUITS_COURBE = 5;
export const PAR_PAGE_PRODUITS = 50;
export const LONGUEUR_RECHERCHE_MAX = 80;

// ---------- tableau ----------
export type CodeVerdict = 'habituelle' | 'deja_vue' | 'non_vue' | 'inhabituelle' | 'pas_historique' | 'trop_peu' | 'nouveau';
export interface Verdict { sens: 'baisse' | 'hausse'; code: CodeVerdict; ecartRelatif: number | null; ecartsAnterieurs: { annees: 1 | 2; ecartRelatif: number | null }[] }
export interface LigneProduit {
  cle: string; titre: string; rang: number;
  unites: number; unitesReference: number | null; ecartUnites: number | null; ecartUnitesRelatif: number | null;
  caCentimes: number | null; caReferenceCentimes: number | null; ecartCaRelatif: number | null; partCa: number | null;
  coutCentimes: number | null; margeCentimes: number | null; tauxMarge: number | null;
  tendance12: (number | null)[];
  demandesSav: number | null; savPour100Unites: number | null;
  stock: number | null; couvertureJours: number | null; statut: string | null; surCatalogue: boolean;
  verdict: Verdict | null;
}

export type ColonneTri = 'rang' | 'titre' | 'ca' | 'unites' | 'marge' | 'tauxMarge' | 'partCa' | 'ecart' | 'couverture' | 'sav';
export interface OptionsTableau { tri: ColonneTri; sens: 'asc' | 'desc'; recherche: string; statut: 'tous' | 'actif' | 'sans_vente' | 'hors_catalogue'; page: number }

export interface EntreeVerdict {
  produit: { courante: number; reference: number; n1Courante: number | null; n1Reference: number | null; n2Courante: number | null; n2Reference: number | null };
  boutique: { courante: number; reference: number; n1Courante: number | null; n1Reference: number | null; n2Courante: number | null; n2Reference: number | null };
}

// ---------- fiche ----------
export interface CoAchat { cle: string; titre: string; commandesEnsemble: number; partDesCommandes: number }
export interface ReachatProduit {
  acheteuses: number; racheteuses: number; acheteusesMures: number; tauxReachat: number | null;
  delaiMedianJours: number | null; delaiQ1Jours: number | null; delaiQ3Jours: number | null; echantillon: number;
  sansCompte: number;
  aRelancer: number | null;                                                                           // null sans délai médian : inconnu, jamais zéro
}
export type CodeRecommandation = 'relancer_acheteuses' | 'reassort' | 'mise_en_avant' | 'verifier_prix' | 'verifier_fiche';
export interface Recommandation { code: CodeRecommandation; chiffres: Record<string, number | null>; valeurCentimes: number | null }
export interface FicheProduit {
  cle: string; titre: string; surCatalogue: boolean; statut: string | null;
  serie: { mois: string; unites: number | null; caCentimes: number | null; margeCentimes: number | null; enCours: boolean }[];   // enCours : le dernier jour lu tombe avant la fin du mois ; unites null : mois non couvert
  memeMois: { annee: number; unites: number | null; enCours: boolean }[];
  ligne: LigneProduit; coAchats: CoAchat[]; reachat: ReachatProduit;
  acheteuses: { nombre: number; sansCompte: number };
  sav: { demandes: number; pour100Unites: number | null; rattachees: number; sansRattachement: number } | null;
  stock: { disponible: number | null; couvertureJours: number | null; ruptureLe: string | null };
  recommandations: Recommandation[];
}

// ---------- constantes des recommandations (à valider par la direction) ----------
export const MIN_RELANCE = 20;
export const COUVERTURE_REASSORT_JOURS = 21;
export const COUVERTURE_MISE_EN_AVANT_JOURS = 45;
export const ECART_MISE_EN_AVANT = 0.2;
export const ECART_VERIFIER_FICHE = 0.2;
export const ECART_RECUL = 0.1;
export const ECART_TAUX_MARGE = 0.1;
export const JOURS_RYTHME = 30;
export const JOURS_PRIX_MOYEN = 90;
export const MAX_RECOMMANDATIONS = 3;
export const MAX_COACHATS = 5;
export const MAX_A_POUSSER = 5;

// ---------- outils ----------
const EPS = 1e-9;
const estActif = (statut: string | null): boolean => statut !== null && statut.toUpperCase() === 'ACTIVE';

// Quantile par interpolation linéaire (méthode 7) d'une liste déjà triée.
function quantile(tries: readonly number[], p: number): number {
  const pos = (tries.length - 1) * p;
  const bas = Math.floor(pos);
  const haut = Math.ceil(pos);
  return tries[bas]! + (tries[haut]! - tries[bas]!) * (pos - bas);
}

const indexMois = (m: string): number => { const [a, mm] = m.split('-'); return Number(a) * 12 + Number(mm) - 1; };
const moisDe = (i: number): string => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
const moisDuJour = (j: string): string => j.slice(0, 7);

// Le mois du dernier jour lu est en cours quand ce jour n'est pas le dernier du mois : ses chiffres sont partiels.
function moisEnCours(dernierJour: string): string | null {
  const a = Number(dernierJour.slice(0, 4)); const m = Number(dernierJour.slice(5, 7)); const j = Number(dernierJour.slice(8, 10));
  return j < new Date(Date.UTC(a, m, 0)).getUTCDate() ? dernierJour.slice(0, 7) : null;
}

// Mois couverts par les lignes reçues : de la plus ancienne à la plus récente (un mois sans ligne entre les deux est un mois sans vente).
function couvertureMois(mois: readonly ProduitMois[]): { min: number; max: number } | null {
  if (mois.length === 0) return null;
  let min = Infinity; let max = -Infinity;
  for (const m of mois) { const i = indexMois(m.mois); if (i < min) min = i; if (i > max) max = i; }
  return { min, max };
}

const ecartJours = (de: string, a: string): number => {
  const t = (j: string): number => { const [y, m, d] = j.split('-').map(Number); return Date.UTC(y!, m! - 1, d!); };
  return Math.round((t(a) - t(de)) / 86_400_000);
};

// Écart relatif d'une période, à la boutique : (produit.c ÷ produit.r) ÷ (boutique.c ÷ boutique.r) − 1. Les comparaisons de seuil se font en entiers
// (produit.c × boutique.r contre produit.r × boutique.c) : jamais d'arrondi de flottant au seuil exact de 10 %.
interface Periode4 { pc: number | null; pr: number | null; bc: number | null; br: number | null }
const connu = (x: Periode4): x is { pc: number; pr: number; bc: number; br: number } => x.pc !== null && x.pr !== null && x.bc !== null && x.br !== null && x.pr > 0 && x.bc > 0 && x.br > 0;
const ecartBoutique = (x: Periode4): number | null => (connu(x) ? (x.pc * x.br) / (x.pr * x.bc) - 1 : null);
// rapport ≤ 0,9 ⇔ 10 × pc × br ≤ 9 × pr × bc ; rapport ≥ 1,1 ⇔ 10 × pc × br ≥ 11 × pr × bc
const baisse = (x: Periode4): boolean | null => (connu(x) ? 10 * x.pc * x.br <= 9 * x.pr * x.bc : null);
const hausse = (x: Periode4): boolean | null => (connu(x) ? 10 * x.pc * x.br >= 11 * x.pr * x.bc : null);

// Couverture de stock en jours : stock ÷ (unités des 30 derniers jours ÷ 30). Stock inconnu ou négatif (vente au-delà du stock), rythme inconnu
// ou nul : null, jamais d'infini ni de couverture négative. Un stock de zéro donne zéro jour.
function couvertureDe(stock: number | null, unites30: number | null): number | null {
  if (stock === null || stock < 0 || unites30 === null || unites30 <= 0) return null;
  return (stock * JOURS_RYTHME) / unites30;
}

// ---------- tableau ----------
export function lignesProduits(e: {
  courante: readonly ProduitPeriode[]; reference: readonly ProduitPeriode[] | null; mois: readonly ProduitMois[];
  catalogue: readonly ProduitCatalogue[]; plage: Plage; moisFin: string; dernierJour: string;
  demandesParProduit?: ReadonlyMap<string, number>; verdicts?: ReadonlyMap<string, Verdict>;
  // Unités vendues par produit sur les 30 derniers jours jusqu'à dernierJour, fournies par l'appelant seulement si ces 30 jours sont tous lus (§G.2).
  // Absentes : aucune couverture de stock (jamais déduite de la plage, jamais un jour manquant compté comme un jour sans vente).
  unites30?: ReadonlyMap<string, number>;
  // Mois AAAA-MM réellement couverts (Couverture) ; absent : déduits des lignes reçues.
  moisCouverts?: ReadonlySet<string>;
}): LigneProduit[] {
  const courante = new Map(e.courante.map((p) => [p.cle, p]));
  const reference = e.reference === null ? null : new Map(e.reference.map((p) => [p.cle, p]));
  const catalogue = new Map(e.catalogue.map((p) => [p.cle, p]));
  const titres = new Map<string, string>();
  for (const c of e.catalogue) titres.set(c.cle, c.titre);
  for (const p of e.reference ?? []) titres.set(p.cle, p.titre);
  for (const p of e.courante) titres.set(p.cle, p.titre);
  const cles = new Set<string>([...courante.keys(), ...(reference?.keys() ?? [])]);
  for (const c of e.catalogue) if (estActif(c.statut)) cles.add(c.cle);

  // Jamais de somme partielle présentée comme un total : un CA inconnu dans la période rend toutes les parts inconnues.
  const caComplet = e.courante.every((p) => p.caCentimes !== null);
  const caTotal = e.courante.reduce((s, p) => s + (p.caCentimes ?? 0), 0);
  const couv = couvertureMois(e.mois);
  const enCours = moisEnCours(e.dernierJour);
  const fin = indexMois(e.moisFin);
  const parMois = new Map<string, number>();
  for (const m of e.mois) parMois.set(`${m.cle}|${m.mois}`, (parMois.get(`${m.cle}|${m.mois}`) ?? 0) + m.quantite);

  const lignes = [...cles].map((cle): LigneProduit => {
    const c = courante.get(cle);
    const r = reference?.get(cle);
    const k = catalogue.get(cle);
    const unites = c?.quantite ?? 0;
    const unitesReference = reference === null ? null : (r?.quantite ?? 0);
    const ca = c === undefined ? 0 : c.caCentimes;
    const cout = c === undefined ? 0 : c.coutCentimes;
    const caReference = reference === null ? null : r === undefined ? 0 : r.caCentimes;
    const marge = ca !== null && cout !== null ? ca - cout : null;
    const stock = k?.stock ?? null;
    const demandes = e.demandesParProduit === undefined ? null : (e.demandesParProduit.get(cle) ?? 0);
    const tendance12 = Array.from({ length: 12 }, (_, i): number | null => {
      const idx = fin - 11 + i;
      const m = moisDe(idx);
      if (m === enCours) return null; // mois partiel : jamais présenté comme un mois entier
      if (e.moisCouverts !== undefined ? !e.moisCouverts.has(m) : couv === null || idx < couv.min || idx > couv.max) return null;
      return parMois.get(`${cle}|${m}`) ?? 0;
    });
    return {
      cle, titre: titres.get(cle) ?? cle, rang: 0,
      unites, unitesReference,
      ecartUnites: unitesReference === null ? null : unites - unitesReference,
      ecartUnitesRelatif: unitesReference === null || unitesReference <= 0 ? null : (unites - unitesReference) / unitesReference,
      caCentimes: ca, caReferenceCentimes: caReference,
      ecartCaRelatif: ca === null || caReference === null || caReference <= 0 ? null : (ca - caReference) / caReference,
      partCa: ca === null || !caComplet || caTotal <= 0 ? null : ca / caTotal,
      coutCentimes: cout, margeCentimes: marge, tauxMarge: marge !== null && ca !== null && ca > 0 ? marge / ca : null,
      tendance12,
      demandesSav: demandes,
      savPour100Unites: demandes !== null && unites >= MIN_UNITES_VERDICT ? (demandes * 100) / unites : null,
      stock, couvertureJours: couvertureDe(stock, e.unites30?.get(cle) ?? null),
      statut: k?.statut ?? null, surCatalogue: k !== undefined,
      verdict: e.verdicts?.get(cle) ?? null,
    };
  });
  // rang : les produits vendus d'abord, par CA décroissant (CA inconnu après), puis unités, puis titre
  lignes.sort((a, b) =>
    Number(a.unites <= 0) - Number(b.unites <= 0)
    || (b.caCentimes ?? -Infinity) - (a.caCentimes ?? -Infinity) || b.unites - a.unites || a.titre.localeCompare(b.titre, 'fr'));
  lignes.forEach((l, i) => { l.rang = i + 1; });
  return lignes;
}

const COLONNES: readonly ColonneTri[] = ['rang', 'titre', 'ca', 'unites', 'marge', 'tauxMarge', 'partCa', 'ecart', 'couverture', 'sav'];
const STATUTS: readonly OptionsTableau['statut'][] = ['tous', 'actif', 'sans_vente', 'hors_catalogue'];
const seul = (v: string | string[] | undefined): string => (typeof v === 'string' ? v : '');

export function lireOptionsTableau(params: Record<string, string | string[] | undefined>): OptionsTableau {
  const tri = seul(params.tri);
  const statut = seul(params.statut);
  const page = seul(params.page);
  return {
    tri: (COLONNES as readonly string[]).includes(tri) ? (tri as ColonneTri) : 'rang',
    sens: seul(params.sens) === 'desc' ? 'desc' : 'asc',
    recherche: seul(params.q).trim().slice(0, LONGUEUR_RECHERCHE_MAX),
    statut: (STATUTS as readonly string[]).includes(statut) ? (statut as OptionsTableau['statut']) : 'tous',
    page: /^[1-9]\d{0,5}$/.test(page) ? Number(page) : 1,
  };
}

const normaliser = (t: string): string => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const CLE_TRI: Record<ColonneTri, (l: LigneProduit) => number | string | null> = {
  rang: (l) => l.rang, titre: (l) => l.titre, ca: (l) => l.caCentimes, unites: (l) => l.unites, marge: (l) => l.margeCentimes, tauxMarge: (l) => l.tauxMarge,
  partCa: (l) => l.partCa, ecart: (l) => l.ecartUnitesRelatif, couverture: (l) => l.couvertureJours, sav: (l) => l.savPour100Unites,
};

export function trierEtFiltrer(lignes: readonly LigneProduit[], o: OptionsTableau): { lignes: LigneProduit[]; total: number; pages: number } {
  const q = normaliser(o.recherche.slice(0, LONGUEUR_RECHERCHE_MAX));
  let liste = lignes.filter((l) => {
    if (q !== '' && !normaliser(l.titre).includes(q)) return false;
    if (o.statut === 'actif') return l.surCatalogue && estActif(l.statut);
    if (o.statut === 'sans_vente') return l.unites === 0;
    if (o.statut === 'hors_catalogue') return !l.surCatalogue;
    return true;
  });
  const cle = CLE_TRI[o.tri];
  const sens = o.sens === 'desc' ? -1 : 1;
  liste = [...liste].sort((a, b) => {
    const x = cle(a); const y = cle(b);
    if (x === null || y === null) { if (x !== y) return x === null ? 1 : -1; }
    else if (x !== y) return (typeof x === 'string' ? x.localeCompare(y as string, 'fr') : x - (y as number)) * sens;
    return a.rang - b.rang || a.titre.localeCompare(b.titre, 'fr');
  });
  const pages = Math.max(1, Math.ceil(liste.length / PAR_PAGE_PRODUITS));
  const page = Math.min(Math.max(1, o.page), pages);
  return { lignes: liste.slice((page - 1) * PAR_PAGE_PRODUITS, page * PAR_PAGE_PRODUITS), total: liste.length, pages };
}

// ---------- verdict ----------
export function verdictProduit(e: EntreeVerdict): Verdict | null {
  const p = e.produit; const b = e.boutique;
  const periodes: Periode4[] = [
    { pc: p.courante, pr: p.reference, bc: b.courante, br: b.reference },
    { pc: p.n1Courante, pr: p.n1Reference, bc: b.n1Courante, br: b.n1Reference },
    { pc: p.n2Courante, pr: p.n2Reference, bc: b.n2Courante, br: b.n2Reference },
  ];
  const [actuelle, n1, n2] = periodes as [Periode4, Periode4, Periode4];
  const maxUnites = Math.max(...[p.courante, p.reference, p.n1Courante, p.n1Reference, p.n2Courante, p.n2Reference].filter((x): x is number => x !== null));
  if (p.reference === 0 && p.courante > 0) {
    return { sens: 'hausse', code: maxUnites < MIN_UNITES_VERDICT ? 'trop_peu' : 'nouveau', ecartRelatif: null, ecartsAnterieurs: [] };
  }
  const sens: 'baisse' | 'hausse' | null = baisse(actuelle) ? 'baisse' : hausse(actuelle) ? 'hausse' : null;
  if (sens === null) return null;
  const ecartsAnterieurs: Verdict['ecartsAnterieurs'] = [{ annees: 1, ecartRelatif: ecartBoutique(n1) }, { annees: 2, ecartRelatif: ecartBoutique(n2) }];
  const resultat = (code: CodeVerdict): Verdict => ({ sens, code, ecartRelatif: ecartBoutique(actuelle), ecartsAnterieurs });
  if (maxUnites < MIN_UNITES_VERDICT) return resultat('trop_peu');
  const meme = sens === 'baisse' ? baisse : hausse;
  const a1 = meme(n1);
  const a2 = meme(n2);
  if (a1 === null) return resultat('pas_historique');
  if (a2 === null) return resultat(a1 ? 'deja_vue' : 'non_vue');
  return resultat(a1 && a2 ? 'habituelle' : 'inhabituelle');
}

const partiesJour = (j: string): [number, number, number] => { const [a, m, d] = j.split('-').map(Number); return [a!, m!, d!]; };
const joursDuMois = (a: number, m: number): number => new Date(Date.UTC(a, m, 0)).getUTCDate();
// Un an calendaire en arrière ; une fin de mois reste une fin de mois (29 février vers 28 février).
function decaleAns(jour: string, ans: number): string {
  const [a, m, d] = partiesJour(jour);
  const y = a - ans;
  const j = d === joursDuMois(a, m) ? joursDuMois(y, m) : Math.min(d, joursDuMois(y, m));
  return `${y}-${String(m).padStart(2, '0')}-${String(j).padStart(2, '0')}`;
}

export function periodesDuVerdict(courante: Plage, reference: Plage, historique: { premierJour: string | null }): { n1: { courante: Plage; reference: Plage } | null; n2: { courante: Plage; reference: Plage } | null } {
  const semaine = joursDe(courante.de, courante.a).length === 7;
  const decale = (j: string, ans: number): string => (semaine ? jourPlus(j, -364 * ans) : decaleAns(j, ans));
  const pour = (ans: 1 | 2): { courante: Plage; reference: Plage } | null => {
    const c = { de: decale(courante.de, ans), a: decale(courante.a, ans) };
    const r = { de: decale(reference.de, ans), a: decale(reference.a, ans) };
    const debut = c.de < r.de ? c.de : r.de;
    return historique.premierJour !== null && historique.premierJour <= debut ? { courante: c, reference: r } : null;
  };
  return { n1: pour(1), n2: pour(2) };
}

// ---------- réachat ----------
interface AchatsCliente { jours: string[]; derniere: string }

// Achats du produit regroupés par cliente : une commande contenant le produit compte une fois, quel que soit le nombre de lignes.
function achatsParCliente(cle: string, commandes: readonly CommandeHisto[], lignes: readonly LigneHisto[]): { clientes: Map<string, AchatsCliente>; sansCompte: number } {
  const parRef = new Map(commandes.map((c) => [c.ref, c]));
  const refs = new Set<number>();
  let sansCompte = 0;
  for (const l of lignes) {
    if (l.produitCle !== cle || l.quantite <= 0) continue;
    const c = parRef.get(l.ref);
    if (c === undefined || c.clientCle === null) { sansCompte += l.quantite; continue; }
    refs.add(l.ref);
  }
  const commandesDe = new Map<string, CommandeHisto[]>();
  for (const ref of refs) {
    const c = parRef.get(ref)!;
    const liste = commandesDe.get(c.clientCle!) ?? [];
    liste.push(c);
    commandesDe.set(c.clientCle!, liste);
  }
  const clientes = new Map<string, AchatsCliente>();
  for (const [client, liste] of commandesDe) {
    liste.sort((a, b) => a.creeeLe.getTime() - b.creeeLe.getTime() || a.ref - b.ref);
    clientes.set(client, { jours: liste.map((c) => c.jour), derniere: liste.at(-1)!.jour });
  }
  return { clientes, sansCompte };
}

export function reachatProduit(cle: string, commandes: readonly CommandeHisto[], lignes: readonly LigneHisto[], dernierJour: string): ReachatProduit {
  const { clientes, sansCompte } = achatsParCliente(cle, commandes, lignes);
  const delais: number[] = [];
  let racheteuses = 0; let mures = 0; let muresRacheteuses = 0;
  for (const c of clientes.values()) {
    const rachete = c.jours.length >= 2;
    if (rachete) { racheteuses++; delais.push(ecartJours(c.jours[0]!, c.jours[1]!)); }
    if (ecartJours(c.jours[0]!, dernierJour) >= MATURITE_REACHAT_JOURS) { mures++; if (rachete) muresRacheteuses++; }
  }
  delais.sort((a, b) => a - b);
  const assez = delais.length >= MIN_ECHANTILLON_DELAI;
  const mediane = assez ? quantile(delais, 0.5) : null;
  let aRelancer: number | null = null;
  if (mediane !== null) {
    aRelancer = 0;
    for (const c of clientes.values()) {
      const age = ecartJours(c.derniere, dernierJour);
      if (5 * age >= 4 * mediane && 2 * age <= 3 * mediane) aRelancer++;
    }
  }
  return {
    acheteuses: clientes.size, racheteuses, acheteusesMures: mures, tauxReachat: mures === 0 ? null : muresRacheteuses / mures,
    delaiMedianJours: mediane, delaiQ1Jours: assez ? quantile(delais, 0.25) : null, delaiQ3Jours: assez ? quantile(delais, 0.75) : null, echantillon: delais.length,
    sansCompte, aRelancer,
  };
}

// ---------- fiche ----------
function coAchatsDe(cle: string, lignes: readonly LigneHisto[], titres: ReadonlyMap<string, string>): CoAchat[] {
  const produitsParCommande = new Map<number, Set<string>>();
  for (const l of lignes) {
    if (l.quantite <= 0) continue;
    const s = produitsParCommande.get(l.ref) ?? new Set<string>();
    s.add(l.produitCle);
    produitsParCommande.set(l.ref, s);
  }
  const ensemble = new Map<string, number>();
  let commandes = 0;
  for (const s of produitsParCommande.values()) {
    if (!s.has(cle)) continue;
    commandes++;
    for (const autre of s) if (autre !== cle) ensemble.set(autre, (ensemble.get(autre) ?? 0) + 1);
  }
  return [...ensemble.entries()]
    .filter(([, n]) => n >= MIN_COACHATS)
    .map(([autre, n]): CoAchat => ({ cle: autre, titre: titres.get(autre) ?? autre, commandesEnsemble: n, partDesCommandes: n / commandes }))
    .sort((a, b) => b.commandesEnsemble - a.commandesEnsemble || a.titre.localeCompare(b.titre, 'fr'))
    .slice(0, MAX_COACHATS);
}

// Taux de marge de chaque produit sur les mois que touche la plage (CA et coût connus partout, CA positif).
function tauxMargeMedian(mois: readonly ProduitMois[], plage: Plage): number | null {
  const de = moisDuJour(plage.de); const a = moisDuJour(plage.a);
  const par = new Map<string, { ca: number; cout: number; ok: boolean }>();
  for (const m of mois) {
    if (m.mois < de || m.mois > a) continue;
    const x = par.get(m.cle) ?? { ca: 0, cout: 0, ok: true };
    if (m.caCentimes === null || m.coutCentimes === null) x.ok = false;
    else { x.ca += m.caCentimes; x.cout += m.coutCentimes; }
    par.set(m.cle, x);
  }
  const taux = [...par.values()].filter((x) => x.ok && x.ca > 0).map((x) => (x.ca - x.cout) / x.ca).sort((x, y) => x - y);
  return taux.length === 0 ? null : quantile(taux, 0.5);
}

export function ficheProduit(e: { cle: string; ligne: LigneProduit; mois: readonly ProduitMois[]; commandes: readonly CommandeHisto[]; lignes: readonly LigneHisto[]; catalogue: ProduitCatalogue | null; plage: Plage; dernierJour: string; savRattache?: { demandes: number; rattachees: number; sansRattachement: number }; moisCouverts?: ReadonlySet<string> }): FicheProduit {
  const { cle, ligne } = e;
  const titres = new Map(e.mois.map((m) => [m.cle, m.titre]));
  const couv = couvertureMois(e.mois);
  const siennes = e.mois.filter((m) => m.cle === cle);
  const parMois = new Map<string, ProduitMois[]>();
  for (const m of siennes) parMois.set(m.mois, [...(parMois.get(m.mois) ?? []), m]);
  const vendus = siennes.filter((m) => m.quantite > 0).map((m) => indexMois(m.mois));
  const premier = vendus.length === 0 ? null : Math.min(...vendus);

  const somme = (xs: (number | null)[]): number | null => (xs.some((x) => x === null) ? null : xs.reduce<number>((s, x) => s + x!, 0));
  const enCours = moisEnCours(e.dernierJour);
  const couvert = (i: number): boolean => (e.moisCouverts !== undefined ? e.moisCouverts.has(moisDe(i)) : couv !== null && i >= couv.min && i <= couv.max);
  const serie: FicheProduit['serie'] = [];
  if (premier !== null && couv !== null) {
    for (let i = premier; i <= couv.max; i++) {
      const m = moisDe(i);
      if (!couvert(i)) { serie.push({ mois: m, unites: null, caCentimes: null, margeCentimes: null, enCours: m === enCours }); continue; }
      const rows = parMois.get(m) ?? [];
      const ca = rows.length === 0 ? 0 : somme(rows.map((r) => r.caCentimes));
      const cout = rows.length === 0 ? 0 : somme(rows.map((r) => r.coutCentimes));
      serie.push({ mois: m, unites: rows.reduce((s, r) => s + r.quantite, 0), caCentimes: ca, margeCentimes: ca !== null && cout !== null ? ca - cout : null, enCours: m === enCours });
    }
  }
  const memeMois: FicheProduit['memeMois'] = [];
  if (premier !== null && couv !== null) {
    const mm = e.plage.a.slice(5, 7);
    for (let an = Math.floor(premier / 12); an <= Number(e.plage.a.slice(0, 4)); an++) {
      const m = `${an}-${mm}`;
      memeMois.push({ annee: an, unites: couvert(indexMois(m)) ? (parMois.get(m) ?? []).reduce((s, r) => s + r.quantite, 0) : null, enCours: m === enCours });
    }
  }

  const reachat = reachatProduit(cle, e.commandes, e.lignes, e.dernierJour);
  const mesLignes = e.lignes.filter((l) => l.produitCle === cle && l.quantite > 0);

  // Rythme exact des 30 derniers jours et prix moyen des 90 derniers, lus sur les lignes de commande.
  const depuis30 = jourPlus(e.dernierJour, -(JOURS_RYTHME - 1));
  const depuis90 = jourPlus(e.dernierJour, -(JOURS_PRIX_MOYEN - 1));
  const u30 = mesLignes.filter((l) => l.jour >= depuis30 && l.jour <= e.dernierJour).reduce((s, l) => s + l.quantite, 0);
  const l90 = mesLignes.filter((l) => l.jour >= depuis90 && l.jour <= e.dernierJour);
  const u90 = l90.reduce((s, l) => s + l.quantite, 0);
  const ca90 = somme(l90.map((l) => l.caCentimes));
  const prixMoyen = u90 > 0 && ca90 !== null ? ca90 / u90 : null;

  const disponible = e.catalogue?.stock ?? null;
  const couverture = couvertureDe(disponible, u30);
  const ruptureLe = couverture === null ? null : jourPlus(e.dernierJour, Math.round(couverture));

  const recos: Recommandation[] = [];
  if (reachat.delaiMedianJours !== null && reachat.aRelancer !== null && reachat.aRelancer >= MIN_RELANCE) {
    recos.push({
      code: 'relancer_acheteuses', chiffres: { aRelancer: reachat.aRelancer, delaiMedianJours: reachat.delaiMedianJours, tauxReachat: reachat.tauxReachat },
      valeurCentimes: reachat.tauxReachat === null || prixMoyen === null ? null : Math.round(reachat.aRelancer * reachat.tauxReachat * prixMoyen),
    });
  }
  if (couverture !== null && couverture <= COUVERTURE_REASSORT_JOURS && u30 >= MIN_UNITES_VERDICT) {
    recos.push({ code: 'reassort', chiffres: { couvertureJours: couverture, unitesParJour: u30 / JOURS_RYTHME }, valeurCentimes: null });
  }
  const ref = ligne.unitesReference;
  // +20 % ⇔ 5 × unités ≥ 6 × référence ; −20 % ⇔ 5 × unités ≤ 4 × référence ; −10 % ⇔ 10 × unités ≤ 9 × référence
  const monte = ref !== null && ref > 0 && 5 * ligne.unites >= 6 * ref;
  if (monte && ligne.unites >= MIN_UNITES_VERDICT && (disponible === null || (couverture !== null && couverture >= COUVERTURE_MISE_EN_AVANT_JOURS))) {
    recos.push({ code: 'mise_en_avant', chiffres: { ecartRelatif: ligne.ecartUnitesRelatif, couvertureJours: couverture }, valeurCentimes: null });
  }
  const recul = ref !== null && ref > 0 && 10 * ligne.unites <= 9 * ref;
  const median = tauxMargeMedian(e.mois, e.plage);
  if (recul && ligne.tauxMarge !== null && median !== null && median - ligne.tauxMarge >= ECART_TAUX_MARGE - EPS) {
    recos.push({
      code: 'verifier_prix', chiffres: { tauxMarge: ligne.tauxMarge, tauxMargeMedian: median },
      valeurCentimes: ligne.caCentimes === null ? null : Math.round((median - ligne.tauxMarge) * ligne.caCentimes),
    });
  }
  const forteBaisse = ref !== null && ref > 0 && 5 * ligne.unites <= 4 * ref && Math.max(ligne.unites, ref) >= MIN_UNITES_VERDICT;
  if ((ligne.verdict?.sens === 'baisse' && ligne.verdict.code === 'inhabituelle') || forteBaisse) {
    recos.push({ code: 'verifier_fiche', chiffres: { ecartRelatif: ligne.ecartUnitesRelatif ?? ligne.verdict?.ecartRelatif ?? null }, valeurCentimes: null });
  }

  const sav = e.savRattache === undefined ? null : {
    demandes: e.savRattache.demandes,
    pour100Unites: ligne.unites >= MIN_UNITES_VERDICT ? (e.savRattache.demandes * 100) / ligne.unites : null,
    rattachees: e.savRattache.rattachees, sansRattachement: e.savRattache.sansRattachement,
  };
  return {
    cle, titre: e.catalogue?.titre ?? ligne.titre, surCatalogue: e.catalogue !== null, statut: e.catalogue?.statut ?? null,
    serie, memeMois, ligne, coAchats: coAchatsDe(cle, e.lignes, titres), reachat,
    acheteuses: { nombre: reachat.acheteuses, sansCompte: reachat.sansCompte },
    sav, stock: { disponible, couvertureJours: couverture, ruptureLe },
    recommandations: recos.slice(0, MAX_RECOMMANDATIONS),
  };
}

// ---------- produits à mettre en avant ----------
export function produitsAPousser(lignes: readonly LigneProduit[]): { cle: string; titre: string; raison: 'meilleures_ventes' | 'monte' }[] {
  const meilleures = lignes.filter((l) => l.unites > 0).sort((a, b) => b.unites - a.unites || a.titre.localeCompare(b.titre, 'fr')).slice(0, 3);
  const pris = new Set(meilleures.map((l) => l.cle));
  const montent = lignes
    .filter((l) => !pris.has(l.cle) && l.unites > MIN_UNITES_VERDICT && l.ecartUnitesRelatif !== null && l.ecartUnitesRelatif > 0)
    .sort((a, b) => b.ecartUnitesRelatif! - a.ecartUnitesRelatif! || a.titre.localeCompare(b.titre, 'fr'))
    .slice(0, 3);
  return [
    ...meilleures.map((l) => ({ cle: l.cle, titre: l.titre, raison: 'meilleures_ventes' as const })),
    ...montent.map((l) => ({ cle: l.cle, titre: l.titre, raison: 'monte' as const })),
  ].slice(0, MAX_A_POUSSER);
}

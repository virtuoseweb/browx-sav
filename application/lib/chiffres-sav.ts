// Calculs purs de la section SAV de « Mes chiffres » (lot S, spec §H.3) : aucune base, aucun réseau, aucun texte d'écran. Entrées : les demandes lues par
// chiffres-sav-lecture.ts (types seuls importés, ici), des plages déjà résolues par le lot V (jamais une URL) et le réglage des minutes. Sorties : des nombres
// et des codes. Aucun numéro de commande ne sort d'ici : il ne sert qu'à rattacher une demande à ses produits, le temps d'un appel.
import { jourDeParis, joursDe } from '../../store/ventes-calcul.ts';
import type { CouvertureSav, DemandeSav, ModeEnvoiService, Traitement } from './chiffres-sav-lecture.ts';

// miroir de la plage résolue par chiffres-periodes.ts (lot V), §E.1 de la spécification
export interface Plage { de: string; a: string }

export interface EntreeSav {
  demandes: readonly DemandeSav[]; plage: Plage; reference: Plage | null; couverture: CouvertureSav;
  commandes: { courante: number | null; reference: number | null };
  minutesParDemande: number; maintenant: Date; mode: ModeEnvoiService;
  produitsParNumero?: ReadonlyMap<string, { cle: string; quantite: number }[]>;
}
export type EtatSav = 'ok' | 'incomplet' | 'absent' | 'indisponible';
export interface Comptes { demandes: number; parTraitement: Record<Traitement, number>; ouvertesDepuisMoinsDe2Jours: number }
export interface Delai { n: number; medianeMinutes: number | null; moyenneMinutes: number | null; q1Minutes: number | null; q3Minutes: number | null; p90Minutes: number | null; etale: boolean; ecartes: number }
export interface TempsEconomise { minutesParDemande: number; heures: number; heuresPotentielles: number | null; parMois: number | null; parAn: number | null; potentielParMois: number | null; potentielParAn: number | null; sensibilite: { minutes: number; heures: number; heuresPotentielles: number | null }[] }
export interface LigneMotif { sujet: string | null; demandes: number; part: number; reference: number | null; ecart: number | null; ecartRelatif: number | null; traiteSeul: number; auraitTraiteSeul: number }
export interface SortieSav {
  etat: EtatSav; etatReference: EtatSav | null; modeEnvoi: ModeEnvoiService;
  courante: Comptes; reference: Comptes | null;
  ecart: number | null; ecartRelatif: number | null;
  partTraiteSeul: number | null; partAuraitTraiteSeul: number | null; partReponseService: number | null;
  // L'ombre couvre-t-elle chaque demande non traitée par le service ? Faux : les comptes « aurait traité seul » sont des minimums, dits « non mesuré ».
  ombreMesuree: boolean; ombreMesureeReference: boolean | null;
  premiereReponse: Delai; traitement: Delai; premiereReponseReference: Delai | null;
  parTraitementDelai: { traitement: Traitement; premiereReponse: Delai }[];
  temps: TempsEconomise;
  tauxParCommande: { courante: number | null; reference: number | null };
  motifs: LigneMotif[];
  rattachement: { rattachees: number; sansRattachement: number; demandesParProduit: Map<string, number> } | null;
  notes: CodeNoteSav[];
}
export type CodeNoteSav = 'delai_depuis_lecture' | 'envoi_coupe_aucun_traite_seul' | 'periode_en_cours' | 'historique_court' | 'reference_absente' | 'gmail_derniere_reponse_seulement' | 'rattachement_partiel' | 'temps_mesure_pas_travail';

// --- Classement exclusif et total (§H.1) ---
// Cinq faits lus par la requête : `service` (une réponse du service partie), `equipe` (une réponse de l'équipe partie, application ou Gmail), `prise` (prise en main, ou
// exception en attente sans réponse Gmail), `ombre` (la dernière décision du routeur aurait répondu), `ticket` (réclamation du service prévue ou ouverte).
export interface FaitsTraitement { service: boolean; equipe: boolean; prise: boolean; ombre: boolean; ticket: boolean }
export function classerTraitement(f: FaitsTraitement): Traitement {
  if (f.service) return f.equipe || f.prise ? 'service_puis_equipe' : 'traite_seul';
  if (f.ombre) return 'aurait_traite_seul';
  if (f.ticket) return 'ticket_seul';
  if (f.equipe) return 'equipe';
  return 'sans_reponse';
}

export const TRAITEMENTS: readonly Traitement[] = ['traite_seul', 'service_puis_equipe', 'aurait_traite_seul', 'ticket_seul', 'equipe', 'sans_reponse'];
const comptesVides = (): Comptes => ({ demandes: 0, parTraitement: Object.fromEntries(TRAITEMENTS.map((t) => [t, 0])) as Record<Traitement, number>, ouvertesDepuisMoinsDe2Jours: 0 });

// --- Numéro de commande : même règle que normaliserNumeroCommande du lot D (§D.9) : trim, puis `#` et 3 à 9 chiffres, sinon null. L'égalité des deux est vérifiée par le
// test de contrat de la vague 2 (§K.9).
export function numeroNormalise(brut: string | null): string | null {
  if (brut === null) return null;
  const n = brut.trim();
  return /^#\d{3,9}$/.test(n) ? n : null;
}

// --- Délais ---
const MS_MINUTE = 60_000;
const MINUTES_JOUR = 1440;
const DELAI_MAX_MINUTES = 90 * MINUTES_JOUR;
const SEUIL_N = 10;
const rangProche = (tries: readonly number[], p: number): number => tries[Math.max(0, Math.ceil(p * tries.length) - 1)]!;
const mediane = (tries: readonly number[]): number => {
  const m = tries.length >> 1;
  return tries.length % 2 === 1 ? tries[m]! : (tries[m - 1]! + tries[m]!) / 2;
};

// Délais en minutes ; un délai négatif ou de plus de 90 jours est écarté et compté. Moins de 10 délais gardés : seul `n` est donné.
export function delaiDe(minutes: readonly number[]): Delai {
  const gardes = minutes.filter((m) => m >= 0 && m <= DELAI_MAX_MINUTES);
  const ecartes = minutes.length - gardes.length;
  if (gardes.length < SEUIL_N) return { n: gardes.length, medianeMinutes: null, moyenneMinutes: null, q1Minutes: null, q3Minutes: null, p90Minutes: null, etale: false, ecartes };
  const tries = [...gardes].sort((a, b) => a - b);
  const med = mediane(tries);
  const moy = tries.reduce((n, x) => n + x, 0) / tries.length;
  return { n: tries.length, medianeMinutes: med, moyenneMinutes: moy, q1Minutes: rangProche(tries, 0.25), q3Minutes: rangProche(tries, 0.75), p90Minutes: rangProche(tries, 0.9), etale: moy > 0 && moy >= 1.5 * med, ecartes };
}
const delaiVide = (): Delai => ({ n: 0, medianeMinutes: null, moyenneMinutes: null, q1Minutes: null, q3Minutes: null, p90Minutes: null, etale: false, ecartes: 0 });
const minutesEntre = (de: Date, a: Date): number => (a.getTime() - de.getTime()) / MS_MINUTE;
// Première réponse : jamais la seule date Gmail (c'est celle du dernier message de l'équipe, pas du premier).
const delaisPremiere = (ds: readonly DemandeSav[]): number[] => ds.filter((d) => d.premiereReponseLe !== null && d.premiereReponseSource !== 'gmail').map((d) => minutesEntre(d.ouvertLe, d.premiereReponseLe!));
// Durée de traitement : dernière réponse moins ouverture. Jamais `clos_le` : une demande se clôt aussi après N jours d'inactivité.
const delaisTraitement = (ds: readonly DemandeSav[]): number[] => ds.filter((d) => d.derniereReponseLe !== null).map((d) => minutesEntre(d.ouvertLe, d.derniereReponseLe!));

// --- Rattachement aux produits ---
export function demandesParProduit(d: readonly { id: number; commande: string | null }[], produits: ReadonlyMap<string, { cle: string; quantite: number }[]>): { rattachees: number; sansRattachement: number; parProduit: Map<string, number> } {
  const parProduit = new Map<string, number>();
  let rattachees = 0;
  for (const demande of d) {
    const numero = numeroNormalise(demande.commande);
    const lignes = numero === null ? undefined : produits.get(numero);
    if (lignes === undefined || lignes.length === 0) continue;
    rattachees += 1;
    for (const cle of new Set(lignes.map((l) => l.cle))) parProduit.set(cle, (parProduit.get(cle) ?? 0) + 1);
  }
  return { rattachees, sansRattachement: d.length - rattachees, parProduit };
}

// --- Plages et états ---
const nbJours = (p: Plage): number => joursDe(p.de, p.a).length;
const dansLaPlage = (d: DemandeSav, p: Plage): boolean => d.jour >= p.de && d.jour <= p.a;
interface Situation { etat: EtatSav; avantOuverture: boolean; enCours: boolean }
// `absent` : aucune couverture, plage avant le premier jour lu, ou plage future. `incomplet` : commence avant l'ouverture, ou contient aujourd'hui. Sinon `ok`.
function situer(p: Plage, c: CouvertureSav, aujourdhui: string): Situation {
  const avantOuverture = c.premierJour === null || p.de < c.premierJour;   // sans aucune demande lue, tout est avant l'ouverture
  const enCours = p.de <= aujourdhui && p.a >= aujourdhui;
  if (c.premierJour === null || c.demandes === 0 || p.a < c.premierJour || p.de > aujourdhui) return { etat: 'absent', avantOuverture, enCours };
  return { etat: avantOuverture || enCours ? 'incomplet' : 'ok', avantOuverture, enCours };
}

function compter(ds: readonly DemandeSav[], maintenant: Date): Comptes {
  const c = comptesVides();
  for (const d of ds) {
    c.demandes += 1;
    c.parTraitement[d.traitement] += 1;
    const age = maintenant.getTime() - d.ouvertLe.getTime();
    if (age >= 0 && age < 2 * 86_400_000) c.ouvertesDepuisMoinsDe2Jours += 1;
  }
  return c;
}
const rapport = (a: number, b: number | null): number | null => (b === null || b === 0 ? null : a / b);

function motifsDe(courante: readonly DemandeSav[], reference: readonly DemandeSav[] | null): LigneMotif[] {
  const cles = new Set<string | null>([...courante.map((d) => d.sujet), ...(reference ?? []).map((d) => d.sujet)]);
  const lignes: LigneMotif[] = [...cles].map((sujet) => {
    const c = courante.filter((d) => d.sujet === sujet);
    const ref = reference === null ? null : reference.filter((d) => d.sujet === sujet).length;
    const ecart = ref === null ? null : c.length - ref;
    return {
      sujet, demandes: c.length, part: courante.length === 0 ? 0 : c.length / courante.length, reference: ref, ecart,
      ecartRelatif: ecart === null || ref === null ? null : rapport(ecart, ref),
      traiteSeul: c.filter((d) => d.traitement === 'traite_seul').length, auraitTraiteSeul: c.filter((d) => d.traitement === 'aurait_traite_seul').length,
    };
  });
  return lignes.sort((a, b) => b.demandes - a.demandes || (a.sujet ?? '￿').localeCompare(b.sujet ?? '￿', 'en'));
}

// `aurait` null : l'ombre n'a pas été calculée pour toutes les demandes de la période (jamais un 0 à la place d'un non-mesuré).
function tempsDe(traiteSeul: number, aurait: number | null, minutes: number, plage: Plage, projetable: boolean): TempsEconomise {
  const heures = (n: number, m: number): number => (n * m) / 60;
  const heuresAurait = (m: number): number | null => (aurait === null ? null : heures(aurait, m));
  const jours = nbJours(plage);
  const projeter = (h: number, facteur: number): number | null => (projetable && jours >= 14 ? (h / jours) * facteur : null);
  const h = heures(traiteSeul, minutes);
  const hp = heuresAurait(minutes);
  const sensibilite = [minutes / 2, minutes, minutes * 1.5].map((x) => Math.max(1, Math.round(x))).map((m) => ({ minutes: m, heures: heures(traiteSeul, m), heuresPotentielles: heuresAurait(m) }));
  return {
    minutesParDemande: minutes, heures: h, heuresPotentielles: hp,
    parMois: projeter(h, 30.4375), parAn: projeter(h, 365), potentielParMois: hp === null ? null : projeter(hp, 30.4375), potentielParAn: hp === null ? null : projeter(hp, 365), sensibilite,
  };
}

export function analyserSav(e: EntreeSav): SortieSav {
  const aujourdhui = jourDeParis(e.maintenant);
  const sit = situer(e.plage, e.couverture, aujourdhui);
  const sitRef = e.reference === null ? null : situer(e.reference, e.couverture, aujourdhui);
  const courante = e.demandes.filter((d) => dansLaPlage(d, e.plage));
  // Une référence absente ou commençant avant l'ouverture n'est jamais comptée : ni comptes, ni motifs, ni taux (§H.3, « un zéro n'est jamais écrit à la place d'un absent »).
  const referenceLue = e.reference !== null && sitRef !== null && sitRef.etat !== 'absent';
  const referenceComplete = referenceLue && !sitRef!.avantOuverture;
  const reference = referenceLue ? e.demandes.filter((d) => dansLaPlage(d, e.reference!)) : null;
  const absent = sit.etat === 'absent';
  const cCourante = compter(courante, e.maintenant);
  const cReference = reference === null ? null : compter(reference, e.maintenant);
  const n = cCourante.parTraitement;
  const part = (k: number): number | null => (absent || cCourante.demandes === 0 ? null : k / cCourante.demandes);
  // « Aurait traité seul » n'est mesuré que si l'ombre a été calculée pour chaque demande que le service n'a pas traitée (l'ombre ne date que du 15 novembre 2026).
  const ombreCouvre = (ds: readonly DemandeSav[]): boolean => ds.every((d) => d.traitement === 'traite_seul' || d.traitement === 'service_puis_equipe' || d.ombreLue !== false);
  const ombreMesuree = ombreCouvre(courante);

  // Écart : aucune plage absente ni commençant avant l'ouverture (une période en cours garde son écart : la référence arrive tronquée à jours égaux, règle E.3 de V).
  const ecartPossible = !absent && referenceComplete && !sit.avantOuverture && cReference !== null;
  const ecart = ecartPossible ? cCourante.demandes - cReference!.demandes : null;

  const traitees = (t: Traitement): readonly DemandeSav[] => courante.filter((d) => d.traitement === t);
  const aVide = absent ? delaiVide() : null;
  const parTraitementDelai = (['traite_seul', 'service_puis_equipe', 'equipe'] as const).map((t) => ({ traitement: t, premiereReponse: aVide ?? delaiDe(delaisPremiere(traitees(t))) }));

  const notes: CodeNoteSav[] = [];
  if (!absent) notes.push('delai_depuis_lecture');
  if (e.mode === 'coupe') notes.push('envoi_coupe_aucun_traite_seul');
  if (sit.enCours && sit.etat !== 'absent') notes.push('periode_en_cours');
  if (sit.avantOuverture) notes.push('historique_court');
  if (sitRef !== null && sitRef.avantOuverture) notes.push('reference_absente');
  if (!absent && courante.some((d) => d.premiereReponseSource === 'gmail' || (d.derniereReponseLe !== null && d.premiereReponseLe === null))) notes.push('gmail_derniere_reponse_seulement');

  let rattachement: SortieSav['rattachement'] = null;
  if (e.produitsParNumero !== undefined) {
    const r = demandesParProduit(courante, e.produitsParNumero);
    rattachement = { rattachees: r.rattachees, sansRattachement: r.sansRattachement, demandesParProduit: r.parProduit };
    if (r.sansRattachement > 0) notes.push('rattachement_partiel');
  } else if (cCourante.demandes > 0) notes.push('rattachement_partiel');
  if (!absent) notes.push('temps_mesure_pas_travail');

  return {
    etat: sit.etat, etatReference: sitRef === null ? null : sitRef.etat, modeEnvoi: e.mode,
    courante: cCourante, reference: cReference,
    ecart, ecartRelatif: ecart === null ? null : rapport(ecart, cReference!.demandes),
    ombreMesuree, ombreMesureeReference: reference === null ? null : ombreCouvre(reference),
    partTraiteSeul: part(n.traite_seul), partAuraitTraiteSeul: ombreMesuree ? part(n.aurait_traite_seul) : null, partReponseService: part(n.traite_seul + n.service_puis_equipe),
    premiereReponse: aVide ?? delaiDe(delaisPremiere(courante)), traitement: aVide ?? delaiDe(delaisTraitement(courante)),
    premiereReponseReference: reference === null ? null : delaiDe(delaisPremiere(reference)),
    parTraitementDelai,
    temps: tempsDe(n.traite_seul, ombreMesuree ? n.aurait_traite_seul : null, e.minutesParDemande, e.plage, sit.etat === 'ok'),
    tauxParCommande: {
      // les jours d'avant l'ouverture compteraient zéro demande face à toutes les commandes de la plage : taux nul
      courante: absent || sit.avantOuverture ? null : rapport(cCourante.demandes, e.commandes.courante),
      reference: !referenceComplete ? null : rapport(cReference!.demandes, e.commandes.reference),
    },
    motifs: absent ? [] : motifsDe(courante, referenceComplete && !sit.avantOuverture ? reference : null),
    rattachement, notes,
  };
}

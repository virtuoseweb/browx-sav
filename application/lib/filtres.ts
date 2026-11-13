// Paramètres d'URL des listes (file, exceptions, passages, alertes) : listes fermées seulement (période, flux, route, motif et règle du
// graphe du routeur, origine=routeur, oui), et des ids entiers. Toute autre valeur est ignorée, jamais recopiée dans un lien : aucune donnée personnelle ne peut passer par l'URL.
// Fonctions pures, testées par `npm test` dans application/ (lib/filtres.spec.ts).
import { MOTIFS_DU_GRAPHE, REGLES_DU_GRAPHE } from '../../core/route/graphe.ts';
import { INTENTIONS, ROUTES } from '../../core/route/types.ts';
import type { Exclusion, Intention, Route } from '../../core/route/types.ts';
import { CATEGORIES_VUE, CATEGORIE_ECARTES, EXCLUSIONS } from '../../store/categories.ts';
import { FLUX } from '../../store/db.ts';
import { CLIENTS, PERIODES, debutDePeriode } from '../../store/tableau.ts';
import type { Client, EtatExceptions, FiltresFile, Periode } from '../../store/tableau.ts';
import { ISSUE_TRAITEMENT, REFUS_TRAITEMENT } from './libelles.ts';
import { ISSUE_TRAITEMENT_EQUIPE, REFUS_TRAITEMENT_EQUIPE } from './vocabulaire-equipe.ts';
import type { Famille } from './libelles.ts';

export const LIBELLE_PERIODE: Record<Periode, string> = { jour: 'aujourd\'hui', '7j': '7 derniers jours', '30j': '30 derniers jours', tout: 'depuis le début' };

export type Recherche = Record<string, string | string[] | undefined>;

const seule = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);
const parmi = <T extends string>(liste: readonly T[], v: string | undefined): T | null => (liste as readonly string[]).includes(v ?? '') ? (v as T) : null;

// Id de ligne : entier strictement positif d'au plus 10 chiffres et dans les entiers de Postgres ; sinon null.
export function lireId(v: string | string[] | undefined): number | null {
  const s = seule(v);
  if (s === undefined || !/^[1-9]\d{0,9}$/.test(s)) return null;
  const n = Number(s);
  return n <= 2_147_483_647 ? n : null;
}

export interface ParametresFile {
  periode: Periode;
  flux: string | null;
  route: Route | null;
  exception: boolean;
  urgente: boolean;
  motif: string | null; // nœud du canvas (core/route/graphe.ts)
  regle: string | null;
  routeur: boolean; // origine=routeur : sans les exceptions de l'exécuteur des envois, comme les compteurs du canvas
  // Lot L16 : catégorie (store/categories.ts, CATEGORIES_VUE, `ecartes` compris), intention, exclusion, client ; listes fermées.
  categorie: string | null;
  intention: Intention | null;
  exclusion: Exclusion | null;
  client: Client | null;
  avant: number | null;
}

export function lireParametresFile(r: Recherche, periodeParDefaut: Periode = '7j'): ParametresFile {
  return {
    periode: parmi(PERIODES, seule(r.periode)) ?? periodeParDefaut,
    flux: parmi(FLUX, seule(r.flux)),
    route: parmi(ROUTES, seule(r.route)),
    exception: seule(r.exception) === 'oui',
    urgente: seule(r.urgente) === 'oui',
    motif: parmi(MOTIFS_DU_GRAPHE, seule(r.motif)),
    regle: parmi(REGLES_DU_GRAPHE, seule(r.regle)),
    routeur: seule(r.origine) === 'routeur',
    categorie: parmi(CATEGORIES_VUE, seule(r.categorie)),
    intention: parmi(INTENTIONS, seule(r.intention)),
    exclusion: parmi(EXCLUSIONS, seule(r.exclusion)),
    client: parmi(CLIENTS, seule(r.client)),
    avant: lireId(r.avant),
  };
}

export function filtresDe(p: ParametresFile, maintenant: Date): FiltresFile {
  return {
    depuis: debutDePeriode(p.periode, maintenant), flux: p.flux, route: p.route, exception: p.exception, urgente: p.urgente, motif: p.motif, regle: p.regle, routeur: p.routeur,
    // `ecartes` n'est pas une catégorie de décision : la page lit alors requeteEcartes, jamais requeteFile.
    categorie: p.categorie === CATEGORIE_ECARTES ? null : p.categorie, intention: p.intention, exclusion: p.exclusion, client: p.client,
  };
}

// Chaîne de requête des paramètres posés (valeurs déjà validées), sans le curseur sauf s'il est demandé.
export function chaineFile(p: ParametresFile, avant: number | null = null): string {
  const q = new URLSearchParams();
  q.set('periode', p.periode);
  if (p.flux !== null) q.set('flux', p.flux);
  if (p.route !== null) q.set('route', p.route);
  if (p.exception) q.set('exception', 'oui');
  if (p.urgente) q.set('urgente', 'oui');
  if (p.motif !== null) q.set('motif', p.motif);
  if (p.regle !== null) q.set('regle', p.regle);
  if (p.routeur) q.set('origine', 'routeur');
  if (p.categorie !== null) q.set('categorie', p.categorie);
  if (p.intention !== null) q.set('intention', p.intention);
  if (p.exclusion !== null) q.set('exclusion', p.exclusion);
  if (p.client !== null) q.set('client', p.client);
  if (avant !== null) q.set('avant', String(avant));
  return q.toString();
}

// Onglet des exceptions : « à traiter » par défaut, « toutes » seulement sur `etat=toutes` ; toute autre valeur est ignorée.
export function lireEtatExceptions(r: Recherche): EtatExceptions {
  return seule(r.etat) === 'toutes' ? 'toutes' : 'a_traiter';
}

// Onglet des alertes : « non acquittées » par défaut (l'ancien `etat=non_acquittees` y mène aussi), « toutes » sur `etat=toutes`.
export function lireEtatAlertes(r: Recherche): 'non_acquittees' | 'toutes' {
  return seule(r.etat) === 'toutes' ? 'toutes' : 'non_acquittees';
}

// Message posé par une action (traitee, rouverte, acquittee = fait | inchange ; refus = code nommé de REFUS_TRAITEMENT) : listes fermées, jamais l'URL recopiée ; un autre code est ignoré.
export function lireMessageTraitement(r: Recherche): { texte: string; famille: Famille } | null {
  const refus = seule(r.refus);
  if (refus !== undefined && Object.hasOwn(REFUS_TRAITEMENT, refus)) return { texte: REFUS_TRAITEMENT[refus]!, famille: 'etat-echec' };
  for (const cle of ['traitee', 'rouverte', 'acquittee']) {
    const cles = `${cle}=${seule(r[cle])}`;
    if (Object.hasOwn(ISSUE_TRAITEMENT, cles)) return ISSUE_TRAITEMENT[cles]!;
  }
  return null;
}

// Lot U4 : le même message de traitement, dans les mots de l'équipe (lib/vocabulaire-equipe.ts : ISSUE_TRAITEMENT_EQUIPE, REFUS_TRAITEMENT_EQUIPE).
// Mêmes listes fermées que lireMessageTraitement (qui reste celle de /exceptions et des alertes) ; un code réservé à l'administration (null) ou
// inconnu n'affiche rien.
export function lireMessageTraitementEquipe(r: Recherche): { texte: string; famille: Famille } | null {
  const refus = seule(r.refus);
  if (refus !== undefined && Object.hasOwn(REFUS_TRAITEMENT_EQUIPE, refus)) {
    const texte = REFUS_TRAITEMENT_EQUIPE[refus as keyof typeof REFUS_TRAITEMENT_EQUIPE];
    return texte === null ? null : { texte, famille: 'etat-echec' };
  }
  for (const cle of ['traitee', 'rouverte']) {
    const cles = `${cle}=${seule(r[cle])}`;
    const texte = Object.hasOwn(ISSUE_TRAITEMENT_EQUIPE, cles) ? ISSUE_TRAITEMENT_EQUIPE[cles] : null;
    if (texte != null) return { texte, famille: ISSUE_TRAITEMENT[cles]!.famille };
  }
  return null;
}

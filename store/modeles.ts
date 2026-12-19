// Modèles versionnés (docs/application.md §2, phase 7, lot L5a) : versions des modèles écrits par Brow.X (messages T1 à T9, tickets F1 à
// F5), auteur et date, une seule active par code. Aucune version active pour un code : le fichier de templates/ fait foi (position sûre,
// comportement d'avant). Le contenu est le .md entier, validé par le parseur de core/modeles.ts AVANT toute écriture ; une version en base
// que le parseur refuse n'est jamais rendue (ErreurModele à l'envoi), et jamais remplacée en silence par le fichier.
// Enregistrer = nouvelle version active + ligne de journal_reglages (clé modele_<code>, avant et après = empreintes) dans une seule
// transaction, sous un verrou par code. Revenir à une version = nouvelle version au même contenu, journalisée de même. Revenir au fichier =
// désactiver la version active (aucune copie en base : une correction du fichier par Git atteint de nouveau les clientes), journalisé.
// Conflit : chaque écriture porte l'empreinte de la version effective vue à l'ouverture de la page ; si elle a changé depuis (une autre
// personne a enregistré), refus version_changee sans rien écrire : jamais d'écrasement silencieux.
// Droits (décision H11 de Simon, 2026-11-17) : toute adresse autorisée enregistre, même quand le sujet du texte répond seul ; l'enregistrement vaut
// validation (validee_par, validee_le), journalisé, avec retour à la version précédente ou au fichier.
import { createHash } from 'node:crypto';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  CODES_ENVOYABLES, DOSSIER_MODELES, estCodeNouveau, marqueursDe, ErreurModele, empreinteModele, estCodeModele, fichierDuModele, lireMd, texteEnvoye, validerModele, valeursEffacees,
} from '../core/modeles.ts';
import type { CodeModele } from '../core/modeles.ts';
import { CATALOGUE, CLE_MOTEUR, CLE_MOTEUR_LEVEES, leveesMoteurDeValeur, moteurOuvertDeValeur } from '../core/route/catalogue.ts';
import { CLE_LECTURE_PIECES, lectureOuverte } from '../core/route/pieces.ts';
import { FLUX, requeteEcrireParametre, requeteParametre } from './db.ts';
import type { Db } from './db.ts';
import { journalReglages, modelesVersions, parametres } from './schema.ts';
import {
  CLES_GESTES, CLE_BROUILLONS_OUVERTS, CLE_CLOTURE_FORMULE, CLE_MANQUE_PAR_LIGNES, CLE_MOTEUR_ENVOI, CLE_RENVOI_SUR_MANQUE, CLE_REPONSE_RECLAMATION, brouillonsOuvertsDeValeur, deuxPositionsDeValeur,
  manqueParLignesDeValeur, moteurEnvoiDeValeur, plafondActionDeValeur, positionDeValeur, renvoiSurManqueDeValeur,
} from '../core/gestes-positions.ts';
import { appliquerValeurs } from '../core/valeurs.ts';
import { CLES_MARCHE, CLE_SUITE_PIECES, CLE_VALIDATION_TEXTES, fluxCoupesDeLignes, suitePiecesDeValeur, validationTextesDeValeur } from '../core/flux.ts';
import { CODES_NOUVEAUX } from '../core/catalogue-modeles.ts';
import { lireLignesValeurs, lireValeursUtilisables } from './valeurs-lecture.ts';
import { valeurUtilisable } from '../core/valeurs.ts';
import { CLES_SUITE, reglagesSuiteDeValeurs } from '../core/suite.ts';
import type { ReglagesSuite } from '../core/suite.ts';

export const cleJournalModele = (code: CodeModele): string => `modele_${code}`;
export const MOTIF_ENREGISTREMENT = 'enregistrement';
export const motifRetour = (id: number): string => `retour_version_${id}`;
export const MOTIF_RETOUR_FICHIER = 'retour_fichier';

export type CodeRefusModele = 'code_inconnu' | 'auteur_invalide' | 'version_inconnue' | 'modele_invalide' | 'version_changee' | 'version_inactive' | 'a_completer';

// Code court seulement, plus le détail du parseur (code et noms de variables, jamais une valeur) pour une erreur lisible.
export class RefusModele extends Error {
  code: CodeRefusModele;
  detail: string | null;
  constructor(code: CodeRefusModele, detail: string | null = null) {
    super(`modèle refusé (${code}${detail === null ? '' : ` : ${detail}`})`);
    this.name = 'RefusModele';
    this.code = code;
    this.detail = detail;
  }
}

const AUTEUR = /^[^\s@<>",;]+@[^\s@<>",;]+$/;
function exigerAuteur(auteur: string): string {
  const a = auteur.trim().toLowerCase();
  if (!AUTEUR.test(a) || a.length > 200) throw new RefusModele('auteur_invalide');
  return a;
}

function exigerCode(code: string): CodeModele {
  if (!estCodeModele(code)) throw new RefusModele('code_inconnu');
  return code;
}

// Empreinte de la version effective vue à l'ouverture de la page ; absente ou mal formée (formulaire ancien) : traitée comme un conflit.
function exigerAttendue(attendue: string): string {
  if (!/^[0-9a-f]{64}$/.test(attendue)) throw new RefusModele('version_changee');
  return attendue;
}

// --- Lectures ---

export function requeteVersionActive(db: Pick<Db, 'select'>, code: CodeModele) {
  return db.select({ id: modelesVersions.id, contenu: modelesVersions.contenu, empreinte: modelesVersions.empreinte })
    .from(modelesVersions).where(and(eq(modelesVersions.code, code), eq(modelesVersions.active, true))).limit(1);
}

// Contenu actif d'un code : la version active en base, sinon le fichier. Une lecture en base qui échoue lève (jamais le fichier à la place).
export async function contenuActif(db: Pick<Db, 'select'>, code: CodeModele, dossier: URL = DOSSIER_MODELES): Promise<string> {
  const [v] = await requeteVersionActive(db, code);
  return v?.contenu ?? lireMd(fichierDuModele(code), dossier);
}

// Contenus actifs de plusieurs codes en une lecture (sélecteurs de réponses types de la page d'une demande) : version active en base, sinon le
// fichier ; un fichier illisible est écarté (jamais une erreur sur toute la liste).
export async function contenusActifs(db: Pick<Db, 'select'>, codes: readonly CodeModele[], dossier: URL = DOSSIER_MODELES): Promise<Map<CodeModele, string>> {
  const r = new Map<CodeModele, string>();
  if (codes.length === 0) return r;
  const lignes = await db.select({ code: modelesVersions.code, contenu: modelesVersions.contenu }).from(modelesVersions)
    .where(and(eq(modelesVersions.active, true), inArray(modelesVersions.code, [...codes])));
  const enBase = new Map(lignes.map((l) => [l.code, l.contenu]));
  for (const code of codes) {
    const c = enBase.get(code);
    if (c !== undefined) { r.set(code, c); continue; }
    try { r.set(code, lireMd(fichierDuModele(code), dossier)); } catch { /* écarté */ }
  }
  return r;
}

// Source des modèles du moteur (jobs/brouillons.ts, jobs/actions.ts) : relue à chaque rendu.
export const sourceModelesReelle = (db: Pick<Db, 'select'>) => (code: CodeModele): Promise<string> => contenuActif(db, code);

export function requeteVersionsActives(db: Pick<Db, 'select'>) {
  return db.select({ code: modelesVersions.code, id: modelesVersions.id, empreinte: modelesVersions.empreinte, auteur: modelesVersions.auteur, creeLe: modelesVersions.creeLe })
    .from(modelesVersions).where(eq(modelesVersions.active, true)).orderBy(asc(modelesVersions.code));
}

export interface ModeleEffectif {
  code: CodeModele;
  fichier: string;
  source: 'base' | 'fichier';
  empreinte: string;
  version: { id: number; auteur: string; creeLe: Date; rang: number } | null; // rang : n° de la version pour ce code (1 = première)
}

// Les modèles demandés (par défaut ceux que le passage rend : messages du routeur, tickets F1 à F5 ; la page /modeles passe CODES_MODELE, catalogue H10
// compris), chacun avec sa source effective (base ou fichier) et son empreinte. Rang : position de la version active parmi celles du code, par id croissant.
// Les codes nouveaux du catalogue H10 (T14, F6, F7, T23 à T85) n'entrent pas dans l'empreinte de configuration (empreinteConfiguration, ombre-humain) :
// aucun n'est rendu par le passage ni admissible au moteur ; ils y entreront avec la première fiche admissible (suite MOTEUR-NOUVEAUX-EMPREINTE).
export async function modelesEffectifs(db: Pick<Db, 'select'>, dossier: URL = DOSSIER_MODELES, codes: readonly CodeModele[] = CODES_ENVOYABLES): Promise<ModeleEffectif[]> {
  const actives = new Map((await requeteVersionsActives(db)).map((v) => [v.code, v]));
  const rangs = new Map((await db.select({ code: modelesVersions.code, n: sql<number>`count(*)::int` }).from(modelesVersions)
    .where(sql`${modelesVersions.id} <= (select a.id from ${modelesVersions} a where a.code = ${modelesVersions.code} and a.active)`)
    .groupBy(modelesVersions.code)).map((r) => [r.code, Number(r.n)]));
  return codes.map((code) => {
    const v = actives.get(code);
    const fichier = fichierDuModele(code);
    if (v === undefined) return { code, fichier, source: 'fichier', empreinte: empreinteModele(lireMd(fichier, dossier)), version: null };
    return { code, fichier, source: 'base', empreinte: v.empreinte, version: { id: v.id, auteur: v.auteur, creeLe: v.creeLe, rang: rangs.get(code) ?? 1 } };
  });
}

// Empreinte de la configuration qui change un envoi sans changer le code : modèles effectifs (base ou fichier) et réglages de mode des flux
// (valeur brute, absente = vide). Ajoutée à la version du routeur (jobs/passage.ts, versionDuRouteur).
// Lecture des pièces par l'IA (2026-11-15) : sa valeur EFFECTIVE (ouverte ou coupée) y entre aussi, une valeur inconnue valant coupée. `piecesOuvertes` :
// la valeur déjà lue par l'appelant (une seule lecture par passage : l'empreinte et la décision voient la même) ; absente, lue ici.
export async function empreinteConfiguration(
  db: Pick<Db, 'select'>, dossier: URL = DOSSIER_MODELES, piecesOuvertes?: boolean, manqueOuvert?: boolean, renvoiSurManque?: boolean, moteurEnvoi?: boolean, brouillons?: readonly string[],
  reponses?: ReglagesRouteur['reglagesReponses'], parcours?: Pick<ReglagesRouteur, 'fluxCoupes' | 'suitePiecesSansValidation' | 'valeursRenseignees' | 'leveesMoteur' | 'retourCoupe'>,
): Promise<string> {
  const modeles = await modelesEffectifs(db, dossier);
  const cles = FLUX.map((f) => `mode_${f}`);
  const modes = new Map((await db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres).where(inArray(parametres.cle, cles)))
    .map((l) => [l.cle, l.valeur]));
  return configurationEnTexte(modeles.map((m) => [m.code, m.empreinte]), [...cles.map((c): [string, string] => [c, modes.get(c) ?? '']), reglageLecturePieces(piecesOuvertes ?? await lecturePiecesOuverte(db)),
    ...reglageManqueParLignes(manqueOuvert ?? await manqueParLignesOuvert(db)), ...reglageRenvoiSurManque(renvoiSurManque ?? await renvoiSurManqueOuvert(db)),
    ...reglageMoteurEnvoi(moteurEnvoi ?? await moteurEnvoiOuvert(db)), ...reglageBrouillonsOuverts(brouillons ?? await brouillonsOuverts(db)),
    ...reglagesDesReponses(reponses ?? await reglagesReponsesLus(db)), ...reglagesDesParcours(parcours ?? {}), ...reglageValidationTextes(await validationTextesRequise(db))]);
}

// `moteur_envoi` (lot V4) : lu OUVERT seulement si `moteur_actif` vaut `oui` ET `moteur_envoi` vaut `envoi` (sans l'interrupteur, le réglage n'a aucun effet). Le passage réel
// appelle alors le moteur (jobs/passage.ts moteurDuPassage) : sa décision change, donc la version. Absent, `ombre`, valeur illisible : fermé, jamais une erreur.
// Relu par l'exécuteur à la planification et juste avant l'envoi (jobs/actions.ts depotReel, portesMoteur) ; fermé, l'empreinte d'avant reste inchangée.
export async function moteurEnvoiOuvert(db: Pick<Db, 'select'>): Promise<boolean> {
  const lignes = await db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres).where(inArray(parametres.cle, [CLE_MOTEUR, CLE_MOTEUR_ENVOI]));
  const brute = (cle: string): string | null => lignes.find((l) => l.cle === cle)?.valeur ?? null;
  try {
    return moteurOuvertDeValeur(brute(CLE_MOTEUR)) && moteurEnvoiDeValeur(brute(CLE_MOTEUR_ENVOI)) === 'envoi';
  } catch {
    return false;
  }
}
// Disjoncteur du moteur (moteur partout, 2026-11-23, jobs/actions.ts) : repasse `moteur_envoi` en `ombre`, un arrêt seulement (jamais `envoi`, que seule
// la page Réglages écrit). Réouverture : administration, panneau.
export async function couperMoteurEnvoi(db: Pick<Db, 'insert'>): Promise<void> {
  await requeteEcrireParametre(db, CLE_MOTEUR_ENVOI, 'ombre');
}
export const reglageMoteurEnvoi = (ouvert: boolean): [string, string][] => (ouvert ? [[CLE_MOTEUR_ENVOI, 'envoi']] : []);

// `brouillons_ouverts` (lot V4) : codes de T19 à T22 que l'administration a ouverts (core/route/types.ts brouillonFerme). Absent, vide, valeur illisible : aucun (tous fermés).
export async function brouillonsOuverts(db: Pick<Db, 'select'>): Promise<readonly string[]> {
  const [l] = await db.select({ valeur: parametres.valeur }).from(parametres).where(eq(parametres.cle, CLE_BROUILLONS_OUVERTS));
  try {
    return brouillonsOuvertsDeValeur(l?.valeur ?? null);
  } catch {
    return [];
  }
}
export const reglageBrouillonsOuverts = (ouverts: readonly string[]): [string, string][] => (ouverts.length > 0 ? [[CLE_BROUILLONS_OUVERTS, ouverts.join(',')]] : []);

// Réglages qui changent la décision du routeur (vague 3), lus ICI et nulle part ailleurs : le passage réel (jobs/passage.ts main) et l'ombre (jobs/ombre-humain.ts)
// appellent cette seule fonction, pour que l'ombre route comme le passage (R10B-OMBRE-REGLAGE). Valeur inconnue d'une position de réponse : la lecture lève (jamais une
// position supposée). `constat_lu_futurlog` n'y figure pas : le routeur ne le lit pas (seul l'exécuteur, store/constats-lus.ts).
// Flux manquants et parcours autonomes (Simon, 2026-11-22) : `fluxCoupes` (interrupteurs marche/arrêt de l'écran des flux, core/flux.ts),
// `suitePiecesSansValidation` (absent : ouverte), `valeursRenseignees` (valeurs proposées utilisables, en listes, lues pour les conditions du moteur).
// Optionnels : un appelant (test, outil) qui ne les donne pas garde le comportement d'avant.
export interface ReglagesRouteur {
  piecesOuvertes: boolean;
  manqueParLignes: boolean;
  renvoiSurManque: boolean;
  moteurEnvoi: boolean;
  brouillonsOuverts: readonly string[];
  reglagesReponses: { reponseReclamation: boolean; clotureFormule: boolean };
  fluxCoupes?: readonly string[];
  suitePiecesSansValidation?: boolean;
  valeursRenseignees?: Readonly<Record<string, readonly string[]>>;
  leveesMoteur?: readonly string[];
  // F9-TICKET-RETOUR-1202 : position `geste_retour` à « Coupé » (ou illisible) : le routeur garde T13 au lieu de T180, dont le texte annonce le ticket de retour.
  retourCoupe?: boolean;
  // Suites (lot suites, 2026-11-23) : réglages de l'étape suite (core/suite.ts) ; null : `suite_active` coupé (sorties d'avant).
  suite?: ReglagesSuite | null;
}
export async function lireReglagesDuRouteur(db: Pick<Db, 'select'>, maintenant: Date = new Date()): Promise<ReglagesRouteur> {
  const piecesOuvertes = await lecturePiecesOuverte(db);
  const manqueParLignes = await manqueParLignesOuvert(db);
  const renvoiSurManque = await renvoiSurManqueOuvert(db);
  const moteurEnvoi = await moteurEnvoiOuvert(db);
  const brouillons = await brouillonsOuverts(db);
  return {
    piecesOuvertes, manqueParLignes, renvoiSurManque, moteurEnvoi, brouillonsOuverts: brouillons, reglagesReponses: await reglagesReponsesLus(db),
    fluxCoupes: await fluxCoupes(db), suitePiecesSansValidation: await suitePiecesOuverte(db), valeursRenseignees: await valeursRenseignees(db, maintenant),
    leveesMoteur: await leveesMoteurLues(db), suite: await reglagesSuiteLus(db), retourCoupe: await retourCoupeLu(db),
  };
}
// F9-TICKET-RETOUR-1202 : demande de retour du colis coupée (`geste_retour` à « Coupé ») ; absente : « À confirmer » (non coupée) ; illisible ou lecture en
// échec : coupée (T180 ne promet jamais un ticket que le service ne fera pas).
export async function retourCoupeLu(db: Pick<Db, 'select'>): Promise<boolean> {
  try {
    return positionDeValeur(CLES_GESTES.retour, (await requeteParametre(db, CLES_GESTES.retour))[0]?.valeur ?? null) === 'coupe';
  } catch {
    return true;
  }
}
// Réglages des suites : les six clés lues en une requête (core/suite.ts reglagesSuiteDeValeurs). `suite_active` absent = actif en ombre ; lecture en
// échec : coupé (jamais une étape supposée ouverte).
export async function reglagesSuiteLus(db: Pick<Db, 'select'>): Promise<ReglagesSuite | null> {
  try {
    const lignes = await db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres).where(inArray(parametres.cle, [...CLES_SUITE]));
    const m = new Map(lignes.map((l) => [l.cle, l.valeur]));
    return reglagesSuiteDeValeurs((cle) => m.get(cle) ?? null);
  } catch {
    return null;
  }
}
// Moteur partout (2026-11-23) : levées ouvertes par `moteur_levees` (Contexte.leveesMoteur). Absent ou vide : aucune ; valeur illisible : aucune
// (fermé, jamais une levée supposée ouverte).
export async function leveesMoteurLues(db: Pick<Db, 'select'>): Promise<string[]> {
  try {
    return leveesMoteurDeValeur((await requeteParametre(db, CLE_MOTEUR_LEVEES))[0]?.valeur ?? null);
  } catch {
    return [];
  }
}
// Interrupteurs marche/arrêt des flux (clés `marche_<flux>`) : flux coupés, triés. Valeur inconnue : la lecture lève (jamais une position supposée).
export async function fluxCoupes(db: Pick<Db, 'select'>): Promise<string[]> {
  return fluxCoupesDeLignes(await db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres).where(inArray(parametres.cle, [...CLES_MARCHE])));
}
// Suite sans validation après des pièces lues conformes : absente = ouverte ; valeur inconnue : la lecture lève.
export async function suitePiecesOuverte(db: Pick<Db, 'select'>): Promise<boolean> {
  return suitePiecesDeValeur((await requeteParametre(db, CLE_SUITE_PIECES))[0]?.valeur ?? null);
}
// Valeurs renseignées pour les conditions du moteur (Contexte.valeursRenseignees) : valeurs proposées utilisables (core/valeurs.ts valeurUtilisable), en
// listes de chaînes : un texte, des textes, ou les titres des produits (repli : le handle). Une valeur de fichier n'y entre pas.
export async function valeursRenseignees(db: Pick<Db, 'select'>, maintenant: Date): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  for (const l of await lireLignesValeurs(db)) {
    if (!valeurUtilisable(l, maintenant)) continue;
    const v = l.valeur;
    const liste = typeof v === 'string' ? [v] : (v as unknown[]).map((x) => (typeof x === 'string' ? x : (x as { titre?: string | null; handle?: string }).titre ?? (x as { handle?: string }).handle ?? ''));
    const propres = liste.map((x) => x.replace(/\s+/g, ' ').trim()).filter((x) => x !== '');
    if (propres.length > 0) out[l.cle] = propres;
  }
  return out;
}
// Entrées de l'empreinte pour ces réglages : seulement quand ils diffèrent du défaut ou portent une valeur (sinon rien : l'empreinte d'avant reste).
export const reglagesDesParcours = (r: Pick<ReglagesRouteur, 'fluxCoupes' | 'suitePiecesSansValidation' | 'valeursRenseignees' | 'leveesMoteur' | 'retourCoupe'>): [string, string][] => [
  ...(r.retourCoupe === true ? [[CLES_GESTES.retour, 'coupe'] as [string, string]] : []),
  ...((r.fluxCoupes ?? []).length > 0 ? [['flux_coupes', [...r.fluxCoupes!].sort().join(',')] as [string, string]] : []),
  ...(r.suitePiecesSansValidation === true ? [[CLE_SUITE_PIECES, 'oui'] as [string, string]] : []),
  ...((r.leveesMoteur ?? []).length > 0 ? [[CLE_MOTEUR_LEVEES, [...r.leveesMoteur!].sort().join(',')] as [string, string]] : []),
  ...(r.valeursRenseignees !== undefined && Object.keys(r.valeursRenseignees).length > 0
    ? [['valeurs_renseignees', createHash('sha256').update(JSON.stringify(Object.keys(r.valeursRenseignees).sort().map((k) => [k, r.valeursRenseignees![k]]))).digest('hex').slice(0, 16)] as [string, string]]
    : []),
];
// Positions de réponse (deux positions : `auto` ouvre, absent ou `coupe` ferme ; valeur inconnue : la lecture lève, jamais une position supposée).
export async function reglagesReponsesLus(db: Pick<Db, 'select'>): Promise<ReglagesRouteur['reglagesReponses']> {
  const position = async (cle: string): Promise<boolean> => deuxPositionsDeValeur(cle, (await requeteParametre(db, cle))[0]?.valeur ?? null) === 'auto';
  return { reponseReclamation: await position(CLE_REPONSE_RECLAMATION), clotureFormule: await position(CLE_CLOTURE_FORMULE) };
}
// Entrées de la version de l'ombre pour les réglages de décision : seulement ouverts (fermés, rien : l'empreinte d'avant reste inchangée). `moteur_envoi` n'y entre pas :
// il ne change que la date d'envoi, jamais la route ni l'étape, et l'ombre n'écrit jamais de date.
export const reglagesDeDecision = (r: Pick<ReglagesRouteur, 'manqueParLignes' | 'renvoiSurManque' | 'brouillonsOuverts' | 'reglagesReponses' | 'fluxCoupes' | 'suitePiecesSansValidation' | 'valeursRenseignees' | 'leveesMoteur' | 'retourCoupe'>): [string, string][] => [
  ...reglageManqueParLignes(r.manqueParLignes), ...reglageRenvoiSurManque(r.renvoiSurManque), ...reglageBrouillonsOuverts(r.brouillonsOuverts),
  ...reglagesDesReponses(r.reglagesReponses), ...reglagesDesParcours(r),
];
// Positions de réponse ouvertes (`reponse_reclamation_en_cours`, `cloture_sur_remerciement`) : UNE liste pour l'empreinte du passage (empreinteConfiguration) et la version de l'ombre
// (reglagesDeDecision) ; fermées, rien (l'empreinte d'avant reste inchangée). PASSAGE-EMPREINTE-REPONSES.
export const reglagesDesReponses = (r: ReglagesRouteur['reglagesReponses']): [string, string][] => [
  ...(r.reponseReclamation ? [[CLE_REPONSE_RECLAMATION, 'auto'] as [string, string]] : []),
  ...(r.clotureFormule ? [[CLE_CLOTURE_FORMULE, 'auto'] as [string, string]] : []),
];

// `manque_prouve_par_lignes` (lot R10b) : change T4 d'une commande au manque prouvé, donc la version. Fermé (défaut) : rien, l'empreinte d'avant reste
// inchangée. Lu une fois par passage (jobs/passage.ts, main) ; absent, `non` ou valeur illisible : fermé, jamais une erreur.
export async function manqueParLignesOuvert(db: Pick<Db, 'select'>): Promise<boolean> {
  const [l] = await db.select({ valeur: parametres.valeur }).from(parametres).where(eq(parametres.cle, CLE_MANQUE_PAR_LIGNES));
  try {
    return manqueParLignesDeValeur(l?.valeur ?? null);
  } catch {
    return false;
  }
}
export const reglageManqueParLignes = (ouvert: boolean): [string, string][] => (ouvert ? [[CLE_MANQUE_PAR_LIGNES, 'ouvert']] : []);

// `renvoi_sur_manque_lignes` (lot V2) : lu OUVERT par le routeur seulement si le réglage vaut `oui` ET que le renvoi n'est pas coupé (`geste_renvoi` en `confirme` ou
// `auto`) : coupé, la décision resterait sans réponse ni fiche, donc T4 comme avant. Une seule requête, une seule lecture par passage (jobs/passage.ts, main) ;
// absent, `non`, valeur illisible : fermé, jamais une erreur. Fermé, l'empreinte d'avant reste inchangée.
// Revue de la vague 3 (plan D-V2, conditions de T64) : les trois plafonds du renvoi (nombre et valeur du jour, même cliente sur 90 jours) doivent aussi être posés, sinon la
// fiche automatique attendrait un clic pour chaque renvoi et aucune demande ne devrait choisir T64 : retiré (« aucun »), absent ou illisible : fermé.
export const CLES_PLAFONDS_DU_RENVOI: readonly string[] = ['renvois_max_par_jour', 'renvois_valeur_max_jour_centimes', 'renvois_max_par_demandeur_90_jours'];
export async function renvoiSurManqueOuvert(db: Pick<Db, 'select'>): Promise<boolean> {
  const lignes = await db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres)
    .where(inArray(parametres.cle, [CLE_RENVOI_SUR_MANQUE, CLES_GESTES.renvoi, ...CLES_PLAFONDS_DU_RENVOI]));
  const brute = (cle: string): string | null => lignes.find((l) => l.cle === cle)?.valeur ?? null;
  try {
    return renvoiSurManqueDeValeur(brute(CLE_RENVOI_SUR_MANQUE)) && positionDeValeur(CLES_GESTES.renvoi, brute(CLES_GESTES.renvoi)) !== 'coupe'
      && CLES_PLAFONDS_DU_RENVOI.every((cle) => plafondActionDeValeur(cle, brute(cle)) !== null);
  } catch {
    return false;
  }
}
export const reglageRenvoiSurManque = (ouvert: boolean): [string, string][] => (ouvert ? [[CLE_RENVOI_SUR_MANQUE, 'ouvert']] : []);

// Interrupteur « Lecture des pièces jointes par l'IA » : clé absente ou `oui` : ouverte ; `non` ou toute autre valeur : coupée (jamais une erreur).
// Lu une fois par passage (jobs/passage.ts, main) et par exécution de l'ombre.
export async function lecturePiecesOuverte(db: Pick<Db, 'select'>): Promise<boolean> {
  const [l] = await db.select({ valeur: parametres.valeur }).from(parametres).where(eq(parametres.cle, CLE_LECTURE_PIECES));
  return lectureOuverte(l?.valeur ?? null);
}
export const reglageLecturePieces = (ouverte: boolean): [string, string] => [CLE_LECTURE_PIECES, ouverte ? 'ouverte' : 'coupee'];

// --- Moteur de conversation (lot 3, tranche 2) ---

// Interrupteur `moteur_actif` : seul `oui` ouvre (absent ou toute autre valeur : coupé). Lu une fois par exécution de l'ombre ; jamais par un passage réel.
export async function moteurOuvert(db: Pick<Db, 'select'>): Promise<boolean> {
  const [l] = await db.select({ valeur: parametres.valeur }).from(parametres).where(eq(parametres.cle, CLE_MOTEUR));
  return moteurOuvertDeValeur(l?.valeur ?? null);
}

// Porte H8 : codes dont la version ACTIVE est validée par une personne. Le fichier de templates/ n'est jamais « validé » : un code sans version en base
// n'est pas envoyable par le moteur, quel que soit son texte.
export function requeteCodesValides(db: Pick<Db, 'select'>) {
  return db.select({ code: modelesVersions.code }).from(modelesVersions)
    .where(and(eq(modelesVersions.active, true), sql`${modelesVersions.valideePar} is not null`)).orderBy(asc(modelesVersions.code));
}
// Simon, 2026-11-22 (« les textes servent tels quels, ils valident et personnalisent plus tard ») : par défaut, la porte H8 ne bloque plus. Un code
// dont le texte existe (fichier de templates/ ou version active en base) vaut validé : tous les codes envoyables, les fiches du moteur et les codes
// nouveaux du registre. Le marqueur {A_RENSEIGNER:...} reste un arrêt (codesIncomplets) : un texte incomplet ne part jamais. Le réglage
// `validation_textes_requise` à `oui` rétablit l'ancienne porte (seule une version active validée par une personne), journalisé (journal_reglages).
export async function codesValides(db: Pick<Db, 'select'>): Promise<Set<string>> {
  if (await validationTextesRequise(db)) return new Set((await requeteCodesValides(db)).map((l) => l.code));
  return new Set<string>([...CODES_ENVOYABLES, ...CATALOGUE.map((f) => f.code), ...CODES_NOUVEAUX]);
}
// `validation_textes_requise` : absent ou `non` = non requise ; valeur inconnue : requise (jamais une porte supposée ouverte sur une valeur illisible).
export async function validationTextesRequise(db: Pick<Db, 'select'>): Promise<boolean> {
  try {
    return validationTextesDeValeur((await requeteParametre(db, CLE_VALIDATION_TEXTES))[0]?.valeur ?? null);
  } catch {
    return true;
  }
}
export const reglageValidationTextes = (requise: boolean): [string, string][] => (requise ? [[CLE_VALIDATION_TEXTES, 'oui']] : []);

// Réglage du moteur dans l'empreinte de l'ombre : rien quand il est coupé (version d'avant inchangée), sinon `ouvert` et les codes validés (ils changent la
// route du jour d'un choix du moteur). Le passage réel n'appelle jamais le moteur : son empreinte (empreinteConfiguration) ne le lit pas.
// Codes incomplets (H10) : seulement s'il y en a (aucun aujourd'hui : l'empreinte d'avant la tranche 3a est inchangée).
export const reglagesMoteur = (ouvert: boolean, valides: ReadonlySet<string>, incomplets: ReadonlySet<string> = new Set()): [string, string][] =>
  ouvert ? [[CLE_MOTEUR, `ouvert ${[...valides].sort().join(',')}${incomplets.size > 0 ? ` incomplets ${[...incomplets].sort().join(',')}` : ''}`]] : [];

// Codes des fiches du moteur (core/route/catalogue.ts CATALOGUE) dont le texte actif (base, sinon fichier) garde une valeur à renseigner (H10, marqueur
// {A_RENSEIGNER:nom} dans le bloc envoyé ou l'objet). Lu une fois par exécution de l'ombre, comme les codes validés.
export async function codesIncomplets(db: Pick<Db, 'select'>, codes: readonly CodeModele[], dossier: URL = DOSSIER_MODELES): Promise<Set<string>> {
  const out = new Set<string>();
  for (const code of codes) if (marqueursDe(texteEnvoye(code, await contenuActif(db, code, dossier))).length > 0) out.add(code);
  return out;
}

export const motifValidation = (id: number): string => `validation_version_${id}`;
export const MOTIF_VALIDATION_FICHIER = 'validation_fichier';

// Validation d'une version par une personne (porte H8) : la version ACTIVE du code seulement, sous le verrou du code ; une version déjà validée ne change
// pas (inchange) ; journalisée (clé modele_<code>, avant = après = empreinte de la version, motif validation_version_<id>). Aucun écran ne l'appelle encore.
export async function validerVersion(db: Db, d: { auteur: string; code: string; id: number }): Promise<{ issue: 'validee' | 'inchange' }> {
  const auteur = exigerAuteur(d.auteur);
  const code = exigerCode(d.code);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`browx-sav:modele:${code}`}))`);
    const [v] = await tx.select({ id: modelesVersions.id, empreinte: modelesVersions.empreinte, active: modelesVersions.active, valideePar: modelesVersions.valideePar })
      .from(modelesVersions).where(and(eq(modelesVersions.id, d.id), eq(modelesVersions.code, code))).limit(1);
    if (v === undefined) throw new RefusModele('version_inconnue');
    if (!v.active) throw new RefusModele('version_inactive');
    if (v.valideePar !== null) return { issue: 'inchange' } as const;
    await tx.update(modelesVersions).set({ valideePar: auteur, valideeLe: sql`now()` }).where(eq(modelesVersions.id, v.id));
    await tx.insert(journalReglages).values({ auteur, cle: cleJournalModele(code), avant: v.empreinte, apres: v.empreinte, motif: motifValidation(v.id) });
    return { issue: 'validee' } as const;
  });
}

// Codes pour lesquels une validation sert (porte H8) : fiches du moteur (core/route/catalogue.ts) et codes nouveaux du catalogue H10. Les autres (T1 à T18,
// tickets F1 à F5) partent par le routeur sans porte H8 : les valider figerait une copie du fichier en base, qui ne recevrait plus les corrections faites
// par Git (revue de la tranche 3a). L'écran « Valider » ne s'y montre pas, et l'action le refuse.
export const validationUtile = (code: string): boolean => CATALOGUE.some((f) => f.code === code) || estCodeNouveau(code);

// Écran « Valider » (tranche 3a, suite MOTEUR-ECRAN-VALIDATION) : valide le texte en vigueur, tel quel. Version active non validée (enregistrée avant H11) :
// validerVersion. Aucune version active (le fichier fait foi) : le fichier, revalidé par le parseur, devient une version active validée, journalisée
// (motif validation_fichier). Conflit contrôlé comme un enregistrement (`attendue`). Limite connue (suite VALIDATION-FICHIER-FIGE) : cette copie ne suit plus
// le fichier ; une correction par Git de ce texte demande un retour au fichier puis une nouvelle validation.
export async function validerTexteEnVigueur(db: Db, d: { auteur: string; code: string; attendue: string }, dossier: URL = DOSSIER_MODELES, maintenant: Date = new Date()): Promise<{ issue: 'validee' | 'inchange' }> {
  const auteur = exigerAuteur(d.auteur);
  const code = exigerCode(d.code);
  const attendue = exigerAttendue(d.attendue);
  const fichier = lireMd(fichierDuModele(code), dossier);
  return db.transaction(async (tx) => {
    const { active } = await relireSousVerrou(tx, code, attendue, dossier);
    // Parcours réel de /modeles (2026-11-18, défaut 3) : un texte qui garde une valeur à renseigner (H10) ne se valide pas tel quel ; « validé » au-dessus
    // de « À compléter » trompait. La valeur se saisit et s'enregistre (enregistrer vaut validation, H11).
    // Lot V (H12 a) : une case couverte par une valeur proposée utilisable (core/valeurs.ts valeurUtilisable, lue sous la transaction) ne bloque pas ; la
    // version validée garde le marqueur, et valider le texte ne vérifie pas les valeurs.
    const valeurs = await lireValeursUtilisables(tx, maintenant);
    if (marqueursDe(texteEnvoye(code, appliquerValeurs(code, active?.contenu ?? fichier, valeurs))).length > 0) throw new RefusModele('a_completer');
    if (active !== undefined) {
      const [v] = await tx.select({ valideePar: modelesVersions.valideePar }).from(modelesVersions).where(eq(modelesVersions.id, active.id));
      if (v!.valideePar !== null) return { issue: 'inchange' } as const;
      await tx.update(modelesVersions).set({ valideePar: auteur, valideeLe: sql`now()` }).where(eq(modelesVersions.id, active.id));
      await tx.insert(journalReglages).values({ auteur, cle: cleJournalModele(code), avant: active.empreinte, apres: active.empreinte, motif: motifValidation(active.id) });
      return { issue: 'validee' } as const;
    }
    try {
      validerModele(code, fichier, dossier);
    } catch (e) {
      if (e instanceof ErreurModele) throw new RefusModele('modele_invalide', e.detail);
      throw e;
    }
    const empreinte = empreinteModele(fichier);
    await tx.insert(modelesVersions).values({ code, contenu: fichier, empreinte, auteur, active: true, valideePar: auteur, valideeLe: sql`now()` });
    await tx.insert(journalReglages).values({ auteur, cle: cleJournalModele(code), avant: empreinte, apres: empreinte, motif: MOTIF_VALIDATION_FICHIER });
    return { issue: 'validee' } as const;
  });
}

// État de validation de la version active de chaque code (null : aucune version active, le fichier fait foi, jamais validé).
export function requeteValidationsActives(db: Pick<Db, 'select'>) {
  return db.select({ code: modelesVersions.code, valideePar: modelesVersions.valideePar, valideeLe: modelesVersions.valideeLe, contenu: modelesVersions.contenu })
    .from(modelesVersions).where(eq(modelesVersions.active, true));
}

export function configurationEnTexte(modeles: [string, string][], modes: [string, string][]): string {
  const h = createHash('sha256');
  for (const [c, e] of [...modeles].sort()) h.update(`modele ${c} ${e}\n`);
  for (const [c, v] of [...modes].sort()) h.update(`reglage ${c} ${v}\n`);
  return h.digest('hex');
}

export interface VersionHistorique {
  id: number;
  empreinte: string;
  auteur: string;
  creeLe: Date;
  active: boolean;
  contenu: string;
}

export function requeteHistorique(db: Pick<Db, 'select'>, code: CodeModele, limite: number) {
  return db.select({
    id: modelesVersions.id, empreinte: modelesVersions.empreinte, auteur: modelesVersions.auteur, creeLe: modelesVersions.creeLe,
    active: modelesVersions.active, contenu: modelesVersions.contenu,
  }).from(modelesVersions).where(eq(modelesVersions.code, code)).orderBy(desc(modelesVersions.id)).limit(limite);
}

// MODELES-JOURNAL-RETOUR-FICHIER (lot C, 2026-11-19) : les retours au texte d'origine ne sont écrits que dans le journal (revenirAuFichier) ;
// « Les changements de ce texte » les lit ici (qui, quand), avec les versions.
export function requeteRetoursAuFichier(db: Pick<Db, 'select'>, code: CodeModele, limite: number) {
  return db.select({ id: journalReglages.id, auteur: journalReglages.auteur, le: journalReglages.le }).from(journalReglages)
    .where(and(eq(journalReglages.cle, cleJournalModele(code)), eq(journalReglages.motif, MOTIF_RETOUR_FICHIER))).orderBy(desc(journalReglages.id)).limit(limite);
}

// --- Écritures ---

export type IssueModele =
  | { issue: 'change'; id: number; avant: string; apres: string }
  | { issue: 'fichier'; avant: string; apres: string } // version active désactivée : le fichier fait foi
  | { issue: 'inchange' };

// Sous le verrou du code : version active relue et empreinte effective (base, sinon fichier) comparée à celle vue par la page.
async function relireSousVerrou(tx: Parameters<Parameters<Db['transaction']>[0]>[0], code: CodeModele, attendue: string, dossier: URL) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`browx-sav:modele:${code}`}))`);
  const [active] = await requeteVersionActive(tx, code);
  const avant = active?.empreinte ?? empreinteModele(lireMd(fichierDuModele(code), dossier));
  if (avant !== attendue) throw new RefusModele('version_changee'); // avant « inchange » : une page périmée n'écrit jamais
  return { active, avant };
}

// Contenu validé par le parseur avant la base ; dans la transaction, sous un verrou par code : conflit contrôlé ; contenu identique à
// l'effectif : rien n'est écrit ; sinon l'ancienne active est désactivée, la nouvelle insérée active ET validée (H11 : validee_par = auteur), et la ligne
// de journal écrite. Retour au fichier : aucune version active, donc aucune version validée (le fichier n'est jamais validé, porte H8).
// L'index unique partiel garantit une seule active même si le verrou manquait.
// `garderValeurs` (enregistrement) : une valeur à renseigner du texte actif, relu sous le verrou, effacée sans valeur est refusée (valeur_effacee,
// core/modeles.ts valeursEffacees). Un retour à une version antérieure ne la contrôle pas : il remet un texte déjà enregistré.
async function ecrireVersion(db: Db, code: CodeModele, contenu: string, auteur: string, motif: string, attendue: string, dossier: URL, garderValeurs = false): Promise<IssueModele> {
  return db.transaction(async (tx) => {
    const { active, avant } = await relireSousVerrou(tx, code, attendue, dossier);
    const apres = empreinteModele(contenu);
    if (avant === apres) return { issue: 'inchange' } as const;
    if (garderValeurs) {
      const effacees = valeursEffacees(code, active?.contenu ?? lireMd(fichierDuModele(code), dossier), contenu);
      if (effacees.length > 0) throw new RefusModele('modele_invalide', new ErreurModele('valeur_effacee', effacees).detail);
    }
    if (active !== undefined) await tx.update(modelesVersions).set({ active: false }).where(eq(modelesVersions.id, active.id));
    // H11 (Simon, 2026-11-17) : l'enregistrement vaut validation du texte, par la personne qui enregistre, au même instant (une seule transaction).
    const [l] = await tx.insert(modelesVersions).values({ code, contenu, empreinte: apres, auteur, active: true, valideePar: auteur, valideeLe: sql`now()` })
      .returning({ id: modelesVersions.id });
    await tx.insert(journalReglages).values({ auteur, cle: cleJournalModele(code), avant, apres, motif });
    return { issue: 'change', id: l!.id, avant, apres } as const;
  });
}

// `attendue` : empreinte de la version effective vue à l'ouverture de la page (champ caché du formulaire).
export async function enregistrerModele(db: Db, d: { auteur: string; code: string; contenu: string; attendue: string }, dossier: URL = DOSSIER_MODELES): Promise<IssueModele> {
  const auteur = exigerAuteur(d.auteur);
  const code = exigerCode(d.code);
  const attendue = exigerAttendue(d.attendue);
  const contenu = d.contenu.replace(/\r\n/g, '\n'); // un formulaire poste des fins de ligne CRLF : le parseur lit des LF
  try {
    validerModele(code, contenu, dossier);
  } catch (e) {
    if (e instanceof ErreurModele) throw new RefusModele('modele_invalide', e.detail);
    throw e;
  }
  return ecrireVersion(db, code, contenu, auteur, MOTIF_ENREGISTREMENT, attendue, dossier, true);
}

// Retour à une version antérieure : nouvelle version au même contenu (revalidé : le parseur a pu se durcir depuis), journalisée.
export async function revenirAVersion(db: Db, d: { auteur: string; code: string; id: number; attendue: string }, dossier: URL = DOSSIER_MODELES): Promise<IssueModele> {
  const auteur = exigerAuteur(d.auteur);
  const code = exigerCode(d.code);
  const attendue = exigerAttendue(d.attendue);
  const [v] = await db.select({ contenu: modelesVersions.contenu }).from(modelesVersions)
    .where(and(eq(modelesVersions.id, d.id), eq(modelesVersions.code, code))).limit(1);
  if (v === undefined) throw new RefusModele('version_inconnue');
  try {
    validerModele(code, v.contenu, dossier);
  } catch (e) {
    if (e instanceof ErreurModele) throw new RefusModele('modele_invalide', e.detail);
    throw e;
  }
  return ecrireVersion(db, code, v.contenu, auteur, motifRetour(d.id), attendue, dossier);
}

// Retour au texte du fichier de templates/ : la version active est désactivée (aucune copie en base), journalisée avec avant = empreinte de
// l'active, après = empreinte du fichier ; même une copie identique au fichier est désactivée. Aucune version active : rien n'est écrit.
// Le fichier est revalidé d'abord : un fichier que le parseur refuse ne redevient jamais actif.
export async function revenirAuFichier(db: Db, d: { auteur: string; code: string; attendue: string }, dossier: URL = DOSSIER_MODELES): Promise<IssueModele> {
  const auteur = exigerAuteur(d.auteur);
  const code = exigerCode(d.code);
  const attendue = exigerAttendue(d.attendue);
  const contenu = lireMd(fichierDuModele(code), dossier);
  try {
    validerModele(code, contenu, dossier);
  } catch (e) {
    if (e instanceof ErreurModele) throw new RefusModele('modele_invalide', e.detail);
    throw e;
  }
  return db.transaction(async (tx) => {
    const { active, avant } = await relireSousVerrou(tx, code, attendue, dossier);
    if (active === undefined) return { issue: 'inchange' } as const;
    const apres = empreinteModele(contenu);
    await tx.update(modelesVersions).set({ active: false }).where(eq(modelesVersions.id, active.id));
    await tx.insert(journalReglages).values({ auteur, cle: cleJournalModele(code), avant, apres, motif: MOTIF_RETOUR_FICHIER });
    return { issue: 'fichier', avant, apres } as const;
  });
}

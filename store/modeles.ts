// Modèles versionnés (docs/application.md §2, phase 7, lot L5a) : versions des modèles écrits par Brow.X (messages T1 à T9, tickets F1 à
// F5), auteur et date, une seule active par code. Aucune version active pour un code : le fichier de templates/ fait foi (position sûre,
// comportement d'avant). Le contenu est le .md entier, validé par le parseur de core/modeles.ts AVANT toute écriture ; une version en base
// que le parseur refuse n'est jamais rendue (ErreurModele à l'envoi), et jamais remplacée en silence par le fichier.
// Enregistrer = nouvelle version active + ligne de journal_reglages (clé modele_<code>, avant et après = empreintes) dans une seule
// transaction, sous un verrou par code. Revenir à une version = nouvelle version au même contenu, journalisée de même. Revenir au fichier =
// désactiver la version active (aucune copie en base : une correction du fichier par Git atteint de nouveau les clientes), journalisé.
// Conflit : chaque écriture porte l'empreinte de la version effective vue à l'ouverture de la page ; si elle a changé depuis (une autre
// personne a enregistré), refus version_changee sans rien écrire : jamais d'écrasement silencieux.
// Droits : toute adresse autorisée édite (Brow.X écrit ses modèles) ; « activation réservée à l'admin quand le flux du modèle est en
// envoi » est à trancher par Simon (docs/application.md).
import { createHash } from 'node:crypto';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  CODES_MODELE, DOSSIER_MODELES, ErreurModele, empreinteModele, estCodeModele, fichierDuModele, lireMd, validerModele,
} from '../core/modeles.ts';
import type { CodeModele } from '../core/modeles.ts';
import { CLE_MOTEUR, moteurOuvertDeValeur } from '../core/route/catalogue.ts';
import { CLE_LECTURE_PIECES, lectureOuverte } from '../core/route/pieces.ts';
import { FLUX } from './db.ts';
import type { Db } from './db.ts';
import { journalReglages, modelesVersions, parametres } from './schema.ts';

export const cleJournalModele = (code: CodeModele): string => `modele_${code}`;
export const MOTIF_ENREGISTREMENT = 'enregistrement';
export const motifRetour = (id: number): string => `retour_version_${id}`;
export const MOTIF_RETOUR_FICHIER = 'retour_fichier';

export type CodeRefusModele = 'code_inconnu' | 'auteur_invalide' | 'version_inconnue' | 'modele_invalide' | 'version_changee' | 'version_inactive';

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

// Les 21 modèles (messages du routeur, tickets Futurlog), chacun avec sa source effective (base ou fichier) et son empreinte. Rang : position de la version active parmi celles
// du code, par id croissant.
export async function modelesEffectifs(db: Pick<Db, 'select'>, dossier: URL = DOSSIER_MODELES): Promise<ModeleEffectif[]> {
  const actives = new Map((await requeteVersionsActives(db)).map((v) => [v.code, v]));
  const rangs = new Map((await db.select({ code: modelesVersions.code, n: sql<number>`count(*)::int` }).from(modelesVersions)
    .where(sql`${modelesVersions.id} <= (select a.id from ${modelesVersions} a where a.code = ${modelesVersions.code} and a.active)`)
    .groupBy(modelesVersions.code)).map((r) => [r.code, Number(r.n)]));
  return CODES_MODELE.map((code) => {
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
export async function empreinteConfiguration(db: Pick<Db, 'select'>, dossier: URL = DOSSIER_MODELES, piecesOuvertes?: boolean): Promise<string> {
  const modeles = await modelesEffectifs(db, dossier);
  const cles = FLUX.map((f) => `mode_${f}`);
  const modes = new Map((await db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres).where(inArray(parametres.cle, cles)))
    .map((l) => [l.cle, l.valeur]));
  return configurationEnTexte(modeles.map((m) => [m.code, m.empreinte]), [...cles.map((c): [string, string] => [c, modes.get(c) ?? '']), reglageLecturePieces(piecesOuvertes ?? await lecturePiecesOuverte(db))]);
}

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
export async function codesValides(db: Pick<Db, 'select'>): Promise<Set<string>> {
  return new Set((await requeteCodesValides(db)).map((l) => l.code));
}

// Réglage du moteur dans l'empreinte de l'ombre : rien quand il est coupé (version d'avant inchangée), sinon `ouvert` et les codes validés (ils changent la
// route du jour d'un choix du moteur). Le passage réel n'appelle jamais le moteur : son empreinte (empreinteConfiguration) ne le lit pas.
export const reglagesMoteur = (ouvert: boolean, valides: ReadonlySet<string>): [string, string][] =>
  ouvert ? [[CLE_MOTEUR, `ouvert ${[...valides].sort().join(',')}`]] : [];

export const motifValidation = (id: number): string => `validation_version_${id}`;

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
// l'effectif : rien n'est écrit ; sinon l'ancienne active est désactivée, la nouvelle insérée active, et la ligne de journal écrite.
// L'index unique partiel garantit une seule active même si le verrou manquait.
async function ecrireVersion(db: Db, code: CodeModele, contenu: string, auteur: string, motif: string, attendue: string, dossier: URL): Promise<IssueModele> {
  return db.transaction(async (tx) => {
    const { active, avant } = await relireSousVerrou(tx, code, attendue, dossier);
    const apres = empreinteModele(contenu);
    if (avant === apres) return { issue: 'inchange' } as const;
    if (active !== undefined) await tx.update(modelesVersions).set({ active: false }).where(eq(modelesVersions.id, active.id));
    const [l] = await tx.insert(modelesVersions).values({ code, contenu, empreinte: apres, auteur, active: true }).returning({ id: modelesVersions.id });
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
  return ecrireVersion(db, code, contenu, auteur, MOTIF_ENREGISTREMENT, attendue, dossier);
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

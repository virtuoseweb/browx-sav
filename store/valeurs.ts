// Écritures des valeurs proposées (H12 a, lot V ; règles pures : core/valeurs.ts). Chaque écriture se fait sous un verrou par clé, dans une transaction
// qui écrit aussi sa ligne de journal (journal_reglages, clé valeur_<cle>, motif dans MOTIFS_JOURNAL_VALEUR) ; une page périmée (version vue différente)
// n'écrit jamais (version_changee). Gardes refaites ici quelle que soit la saisie : clé du catalogue, forme fermée (controlerValeur), sources, puis, pour
// chaque code qui porte la clé dans son texte, le parseur du moteur sur la phrase réelle (validerModele après appliquerValeurs : date promise, HTML, lien,
// donnée personnelle, signature). Aucun chemin d'envoi ne lit ces valeurs dans ce lot (suite VALEURS-BRANCHEMENT-RENDU).
import { and, eq, sql } from 'drizzle-orm';
import { DOSSIER_MODELES, ErreurModele, estCodeModele, validerModele } from '../core/modeles.ts';
import type { CodeModele } from '../core/modeles.ts';
import {
  aConfirmer, appliquerValeurs, cleJournalValeur, controlerValeur, emplacementDe, sourcesRefusees, texteDeValeur, codesDeValeur,
} from '../core/valeurs.ts';
import type { MotifPeremption, OrigineValeur, SourceValeur, ValeurStockee } from '../core/valeurs.ts';
import type { Db } from './db.ts';
import { contenuActif } from './modeles.ts';
import { alertes, journalReglages } from './schema.ts';
import { valeursProposees } from './schema-valeurs.ts';
import { lireLignesValeurs, carteUtilisable } from './valeurs-lecture.ts';

export type CodeRefusValeurProposee = 'cle_inconnue' | 'auteur_invalide' | 'version_changee' | 'valeur_invalide' | 'modele_invalide' | 'absente' | 'deja_presente' | 'sources_invalides';
export class RefusValeurProposee extends Error {
  code: CodeRefusValeurProposee;
  detail: string | null;
  constructor(code: CodeRefusValeurProposee, detail: string | null = null) {
    super(`valeur refusée (${code}${detail === null ? '' : ` : ${detail}`})`);
    this.name = 'RefusValeurProposee';
    this.code = code;
    this.detail = detail;
  }
}

export const AUTEUR_SERVICE = 'service';
const AUTEUR = /^[^\s@<>",;]+@[^\s@<>",;]+$/;
function exigerAuteur(auteur: string): string {
  const a = auteur.trim().toLowerCase();
  if (!AUTEUR.test(a) || a.length > 200) throw new RefusValeurProposee('auteur_invalide');
  return a;
}
const enJournal = (v: ValeurStockee): string => JSON.stringify(v).slice(0, 4000);
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
const verrou = (tx: Tx, cle: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`browx-sav:valeur:${cle}`}))`);
const ligneDe = async (tx: Tx, cle: string) => (await tx.select().from(valeursProposees).where(eq(valeursProposees.cle, cle)).limit(1))[0];

function valeurControlee(cle: string, brute: unknown): ValeurStockee {
  const r = controlerValeur(cle, brute);
  if ('refus' in r) throw new RefusValeurProposee(r.refus === 'cle_inconnue' ? 'cle_inconnue' : 'valeur_invalide', r.refus);
  return r.valeur;
}

// Garde 3 : pour chaque code qui porte la clé dans son texte, la phrase réelle (texte actif, valeurs utilisables, plus la nouvelle) passe le parseur.
async function validerPhrases(db: Pick<Db, 'select'>, cle: string, valeur: ValeurStockee, maintenant: Date, dossier: URL): Promise<void> {
  const texte = texteDeValeur(valeur);
  if (texte === null) return;
  const codes = codesDeValeur(cle).filter((c) => emplacementDe(c, cle) === 'texte' && estCodeModele(c)) as CodeModele[];
  if (codes.length === 0) return;
  const carte = carteUtilisable(await lireLignesValeurs(db), maintenant);
  carte.set(cle, texte);
  for (const code of codes) {
    try {
      validerModele(code, appliquerValeurs(code, await contenuActif(db, code, dossier), carte), dossier);
    } catch (e) {
      if (e instanceof ErreurModele) throw new RefusValeurProposee('modele_invalide', e.detail);
      throw e;
    }
  }
}

// --- Chargement par le service (scripts/poser-valeurs-proposees.ts) ---
// N'écrase jamais une clé présente (l'équipe a pu la corriger) ; ne recrée jamais une clé retirée par l'équipe (journal `retrait`). Relue nulle : la
// valeur n'est pas utilisable avant la première relecture réussie.
export async function poserValeurProposee(db: Db, d: { cle: string; valeur: unknown; confiance: 'sur' | 'probable'; sources: unknown }, dossier: URL = DOSSIER_MODELES,
  maintenant: Date = new Date()): Promise<'posee' | 'existe' | 'retiree'> {
  const valeur = valeurControlee(d.cle, d.valeur);
  if (sourcesRefusees(d.sources, 'delegation')) throw new RefusValeurProposee('sources_invalides');
  await validerPhrases(db, d.cle, valeur, maintenant, dossier);
  return db.transaction(async (tx) => {
    await verrou(tx, d.cle);
    if ((await ligneDe(tx, d.cle)) !== undefined) return 'existe' as const;
    const [retrait] = await tx.select({ id: journalReglages.id }).from(journalReglages)
      .where(and(eq(journalReglages.cle, cleJournalValeur(d.cle)), eq(journalReglages.motif, 'retrait'))).limit(1);
    if (retrait !== undefined) return 'retiree' as const;
    await tx.insert(valeursProposees).values({ cle: d.cle, valeur, origine: 'delegation', confiance: d.confiance, sources: d.sources as SourceValeur[], poseePar: AUTEUR_SERVICE });
    await tx.insert(journalReglages).values({ auteur: AUTEUR_SERVICE, cle: cleJournalValeur(d.cle), avant: null, apres: enJournal(valeur), motif: 'proposition' });
    return 'posee' as const;
  });
}

// --- Gestes de l'équipe (H11 : toute adresse autorisée) ---

// « C'est juste ». Valeur suspendue : vaut correction à l'identique (origine équipe, péremption levée, plus relue), sinon la relecture suivante la
// suspendrait de nouveau, alerte comprise. Jamais une relecture : relue_le n'est pas touchée (revue adverse du lot V, conception §5.3) ; la confirmation
// sert 7 jours par sa propre règle (core/valeurs.ts valeurUtilisable, décision V12). Une valeur confirmée devenue inutilisable se reconfirme.
export async function verifierValeur(db: Db, d: { cle: string; version: number; auteur: string }, maintenant: Date = new Date()): Promise<'verifiee' | 'corrigee' | 'inchange'> {
  const auteur = exigerAuteur(d.auteur);
  return db.transaction(async (tx) => {
    await verrou(tx, d.cle);
    const l = await ligneDe(tx, d.cle);
    if (l === undefined) throw new RefusValeurProposee('absente');
    if (l.version !== d.version) throw new RefusValeurProposee('version_changee');
    if (l.perimeeLe !== null) {
      await tx.update(valeursProposees).set({
        origine: 'equipe', confiance: null, sources: [{ type: 'equipe', url: null, extrait: null, lu_le: null }], perimeeLe: null, motifPeremption: null,
        relueLe: null, verifieePar: auteur, verifieeLe: maintenant, version: l.version + 1,
      }).where(eq(valeursProposees.cle, d.cle));
      await tx.insert(journalReglages).values({ auteur, cle: cleJournalValeur(d.cle), avant: enJournal(l.valeur), apres: enJournal(l.valeur), motif: 'correction' });
      return 'corrigee' as const;
    }
    if (!aConfirmer({ ...l, origine: l.origine as OrigineValeur }, maintenant)) return 'inchange' as const;
    await tx.update(valeursProposees).set({ verifieePar: auteur, verifieeLe: maintenant, version: l.version + 1 }).where(eq(valeursProposees.cle, d.cle));
    await tx.insert(journalReglages).values({ auteur, cle: cleJournalValeur(d.cle), avant: enJournal(l.valeur), apres: enJournal(l.valeur), motif: 'verification' });
    return 'verifiee' as const;
  });
}

// « Enregistrer » : nouvelle valeur écrite par l'équipe (correction d'une ligne, ou valeur vide renseignée : version nulle). Plus relue, déjà vérifiée.
export async function corrigerValeur(db: Db, d: { cle: string; version: number | null; valeur: unknown; auteur: string }, dossier: URL = DOSSIER_MODELES,
  maintenant: Date = new Date()): Promise<'corrigee' | 'inchange'> {
  const auteur = exigerAuteur(d.auteur);
  const valeur = valeurControlee(d.cle, d.valeur);
  await validerPhrases(db, d.cle, valeur, maintenant, dossier);
  return db.transaction(async (tx) => {
    await verrou(tx, d.cle);
    const l = await ligneDe(tx, d.cle);
    if (l === undefined && d.version !== null) throw new RefusValeurProposee('version_changee');
    if (l !== undefined && d.version === null) throw new RefusValeurProposee('deja_presente');
    if (l !== undefined && l.version !== d.version) throw new RefusValeurProposee('version_changee');
    if (l !== undefined && l.origine === 'equipe' && l.perimeeLe === null && JSON.stringify(l.valeur) === JSON.stringify(valeur)) return 'inchange' as const;
    const champs = {
      valeur, origine: 'equipe', confiance: null, sources: [{ type: 'equipe' as const, url: null, extrait: null, lu_le: null }], verifieePar: auteur, verifieeLe: sql`now()`,
      relueLe: null, perimeeLe: null, motifPeremption: null,
    };
    if (l === undefined) await tx.insert(valeursProposees).values({ cle: d.cle, poseePar: auteur, ...champs });
    else await tx.update(valeursProposees).set({ ...champs, version: l.version + 1 }).where(eq(valeursProposees.cle, d.cle));
    await tx.insert(journalReglages).values({ auteur, cle: cleJournalValeur(d.cle), avant: l === undefined ? null : enJournal(l.valeur), apres: enJournal(valeur), motif: 'correction' });
    return 'corrigee' as const;
  });
}

// « Ne plus utiliser » : la ligne est supprimée, le marqueur revient ; le chargement ne la recrée pas.
export async function retirerValeur(db: Db, d: { cle: string; version: number; auteur: string }): Promise<'retiree'> {
  const auteur = exigerAuteur(d.auteur);
  return db.transaction(async (tx) => {
    await verrou(tx, d.cle);
    const l = await ligneDe(tx, d.cle);
    if (l === undefined) throw new RefusValeurProposee('absente');
    if (l.version !== d.version) throw new RefusValeurProposee('version_changee');
    await tx.delete(valeursProposees).where(eq(valeursProposees.cle, d.cle));
    await tx.insert(journalReglages).values({ auteur, cle: cleJournalValeur(d.cle), avant: enJournal(l.valeur), apres: 'retiree', motif: 'retrait' });
    return 'retiree' as const;
  });
}

// --- Relecture (jobs/valeurs-relecture.ts) ---

// Relecture réussie : relue_le posée, sans changer la version (une page ouverte reste valide).
export async function marquerRelue(db: Db, cle: string, maintenant: Date): Promise<void> {
  await db.update(valeursProposees).set({ relueLe: maintenant }).where(and(eq(valeursProposees.cle, cle), eq(valeursProposees.origine, 'delegation')));
}

// Source changée ou absente : la valeur est suspendue une seule fois (journal `peremption`, alerte valeur_perimee, détail = codes seuls).
export async function suspendreValeur(db: Db, cle: string, motif: MotifPeremption, maintenant: Date): Promise<'suspendue' | 'deja'> {
  return db.transaction(async (tx) => {
    await verrou(tx, cle);
    const l = await ligneDe(tx, cle);
    if (l === undefined || l.origine !== 'delegation' || l.perimeeLe !== null) return 'deja' as const;
    await tx.update(valeursProposees).set({ perimeeLe: maintenant, motifPeremption: motif, version: l.version + 1 }).where(eq(valeursProposees.cle, cle));
    await tx.insert(journalReglages).values({ auteur: AUTEUR_SERVICE, cle: cleJournalValeur(cle), avant: enJournal(l.valeur), apres: enJournal(l.valeur), motif: 'peremption' });
    await tx.insert(alertes).values({ type: 'valeur_perimee', flux: null, detail: `${cle} ${motif}`.slice(0, 200) });
    return 'suspendue' as const;
  });
}

// Garde de masse : une seule alerte par exécution, rien n'est suspendu.
export async function alerterRelectureIllisible(db: Db, perimees: number, total: number): Promise<void> {
  await db.insert(alertes).values({ type: 'valeur_perimee', flux: null, detail: `relecture_illisible ${perimees}/${total}` });
}

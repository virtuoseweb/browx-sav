// Traductions gardées (migration 0087, TRADUCTION-1215) : lues par la page d'une demande (aucun appel d'IA à l'affichage quand la collecte a déjà
// traduit), écrites par la collecte (jobs/collecte.ts traduireMessages) ou par le bouton « Traduire » de la page. En clair, comme les fils Gmail
// (choix de Simon du 2026-12-15), purgées par date. Une écriture qui échoue ne lève jamais : la page et la collecte continuent sans traduction.
import { eq, inArray, lt, sql } from 'drizzle-orm';
import type { Db } from './db.ts';
import { traductions } from './schema-fils.ts';
import { envois, parametres } from './schema.ts';
import { LANGUES_ENVOI, cleEnvoiTraduit, estDansLaLangue } from '../core/langue-envoi.ts';
import type { FilGmail } from '../connectors/gmail.ts';
import { CLE_ENVOI_LANGUE_CLIENTE, CLE_REPONSES_LANGUE_CLIENTE } from './reglages.ts';

// Réglage « Répondre dans la langue de la cliente » (absent = coupé).
export async function reponsesDansLaLangue(db: Pick<Db, 'select'>): Promise<boolean> {
  const [l] = await db.select({ valeur: parametres.valeur }).from(parametres).where(eq(parametres.cle, CLE_REPONSES_LANGUE_CLIENTE));
  return l?.valeur === 'oui';
}

// Réglage « Réponses automatiques dans la langue de la cliente » (LANGUE-CLIENTE-1230, absent = coupé), relu à chaque envoi.
export async function envoisDansLaLangue(db: Pick<Db, 'select'>): Promise<boolean> {
  const [l] = await db.select({ valeur: parametres.valeur }).from(parametres).where(eq(parametres.cle, CLE_ENVOI_LANGUE_CLIENTE));
  return l?.valeur === 'oui';
}

export interface TraductionGardee { langueSource: string; vers: string; texte: string }

const CLE = /^message:[0-9a-f]{40}:[a-z]{2}$/;

export async function lireTraductions(db: Pick<Db, 'select'>, cles: readonly string[]): Promise<Map<string, TraductionGardee>> {
  const valides = [...new Set(cles)].filter((c) => CLE.test(c));
  const m = new Map<string, TraductionGardee>();
  if (valides.length === 0) return m;
  const lignes = await db.select().from(traductions).where(inArray(traductions.cle, valides));
  for (const l of lignes) m.set(l.cle, { langueSource: l.langueSource, vers: l.vers, texte: l.traduction });
  return m;
}

export async function garderTraduction(db: Pick<Db, 'insert'>, cle: string, t: TraductionGardee, maintenant: Date = new Date()): Promise<boolean> {
  if (!CLE.test(cle)) return false;
  try {
    await db.insert(traductions).values({ cle, langueSource: t.langueSource, vers: t.vers, traduction: t.texte, le: maintenant })
      .onConflictDoUpdate({ target: traductions.cle, set: { langueSource: sql`excluded.langue_source`, traduction: sql`excluded.traduction`, le: sql`excluded.le` } });
    return true;
  } catch {
    console.error('traductions_ecriture_echec');
    return false;
  }
}

// LANGUE-CLIENTE-1230 : français des réponses parties traduites, par identifiant Gmail de nos messages (Gmail remplace notre Message-ID, la ligne d'envoi garde les deux).
export async function francaisDeNosEnvois(db: Pick<Db, 'select'>, gmailIds: readonly string[]): Promise<Map<string, TraductionGardee>> {
  if (gmailIds.length === 0) return new Map();
  const lignes = await db.select({ gmail: envois.gmailMessageId, messageId: envois.messageId }).from(envois).where(inArray(envois.gmailMessageId, [...gmailIds]));
  const cles = new Map(lignes.flatMap((l) => (l.gmail === null ? [] : [[l.gmail, cleEnvoiTraduit(l.messageId)] as const])));
  const gardees = await lireTraductions(db, [...cles.values()]);
  return new Map([...cles].flatMap(([gmail, cle]) => { const g = gardees.get(cle); return g === undefined ? [] : [[gmail, g] as const]; }));
}
// Conversation telle que le passage la lit : nos réponses traduites y reprennent leur texte français. Les messages de la cliente et de l'équipe ne changent pas. La base n'est lue que si
// un de nos messages est écrit dans une des quatre langues ; en échec, la lecture de la conversation échoue (elle attend) plutôt que de juger à l'aveugle.
export async function nosReponsesEnFrancais(db: Pick<Db, 'select'>, fil: FilGmail): Promise<FilGmail> {
  const etrangers = fil.messages.filter((m) => m.labelIds.includes('SENT') && LANGUES_ENVOI.some((l) => estDansLaLangue(m.texte, l))).map((m) => m.id);
  if (etrangers.length === 0) return fil;
  const gardees = await francaisDeNosEnvois(db, etrangers);
  return gardees.size === 0 ? fil : { ...fil, messages: fil.messages.map((m) => { const t = gardees.get(m.id); return t === undefined ? m : { ...m, texte: t.texte }; }) };
}

export async function oublierTraduction(db: Pick<Db, 'delete'>, cle: string): Promise<boolean> {
  try {
    await db.delete(traductions).where(eq(traductions.cle, cle));
    return true;
  } catch {
    console.error('traductions_oubli_echec');
    return false;
  }
}

// Même durée que les lectures gardées (30 jours) : un message plus ancien se retraduit au besoin, d'un clic.
export const DUREE_TRADUCTIONS_MS = 30 * 86_400_000;
export async function purgerTraductions(db: Pick<Db, 'delete'>, maintenant: Date = new Date()): Promise<number> {
  const avant = new Date(maintenant.getTime() - DUREE_TRADUCTIONS_MS);
  const r = await db.delete(traductions).where(lt(traductions.le, sql`${avant.toISOString()}::timestamptz`)).returning({ cle: traductions.cle });
  return r.length;
}

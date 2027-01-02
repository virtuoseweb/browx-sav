// E-mails automatiques (EMAILS-AUTO-1222, migration 0104) : textes de l'équipe et envois, une ligne par e-mail, commande et occurrence, réservée AVANT
// l'appel. Écrire un texte et couper : toute l'équipe ; ouvrir : administration (règle de la facture à l'expédition).
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import type { Evenement, RefusEmail } from '../core/emails-auto.ts';
import { validerEmail } from '../core/emails-auto.ts';
import type { TypeDocument } from '../core/facture.ts';
import type { Db } from './db.ts';
import type { Role } from './reglages.ts';
import { closEnSql } from './dossiers.ts';
import { dossiers } from './schema.ts';
import { emailsAuto, emailsAutoEnvois } from './schema-emails-auto.ts';
import type { EtatEmailAuto } from './schema-emails-auto.ts';

export type EmailAuto = typeof emailsAuto.$inferSelect;
export type RefusEcriture = RefusEmail | 'reserve_admin' | 'introuvable' | 'modifie_entre_temps';

// La table naît au premier passage après la mise en ligne : l'application lit avant.
export async function emailsAutoPrets(db: Pick<Db, 'execute'>): Promise<boolean> {
  const [l] = (await db.execute(sql`select to_regclass('public.emails_auto_envois') is not null as ok`)) as unknown as { ok: boolean }[];
  return l?.ok === true;
}
export async function listerEmails(db: Pick<Db, 'select'>): Promise<EmailAuto[]> {
  return db.select().from(emailsAuto).where(isNull(emailsAuto.archiveLe)).orderBy(asc(emailsAuto.id));
}
export async function lireEmail(db: Pick<Db, 'select'>, id: number): Promise<EmailAuto | null> {
  return (await db.select().from(emailsAuto).where(and(eq(emailsAuto.id, id), isNull(emailsAuto.archiveLe))))[0] ?? null;
}
export async function emailsOuverts(db: Pick<Db, 'select'>): Promise<(EmailAuto & { actifDepuis: Date })[]> {
  return (await db.select().from(emailsAuto).where(and(isNull(emailsAuto.archiveLe), isNotNull(emailsAuto.actifDepuis))).orderBy(asc(emailsAuto.id)))
    .filter((e): e is EmailAuto & { actifDepuis: Date } => e.actifDepuis !== null);
}

export type Saisie = Parameters<typeof validerEmail>[0];
// Enregistrer un texte n'ouvre jamais un e-mail. `vuLe` : version lue par la personne ; une autre écriture entre-temps est refusée, jamais écrasée.
// Changer l'évènement, le délai ou la pièce d'un e-mail ouvert change qui le reçoit : administration.
export async function enregistrerEmail(db: Pick<Db, 'transaction'>, p: { id: number | null; vuLe: string | null; saisie: Saisie; auteur: string; role: Role }):
  Promise<{ ok: true; id: number } | { ok: false; refus: RefusEcriture; detail?: string }> {
  const v = validerEmail(p.saisie);
  if (!v.ok) return v;
  return db.transaction(async (tx) => {
    const valeurs = { ...v.email, majPar: p.auteur, majLe: new Date() };
    if (p.id === null) {
      const [l] = await tx.insert(emailsAuto).values(valeurs).returning({ id: emailsAuto.id });
      return { ok: true as const, id: l!.id };
    }
    const [avant] = await tx.select().from(emailsAuto).where(and(eq(emailsAuto.id, p.id), isNull(emailsAuto.archiveLe))).for('update');
    if (avant === undefined) return { ok: false as const, refus: 'introuvable' as const };
    if (avant.majLe.toISOString() !== p.vuLe) return { ok: false as const, refus: 'modifie_entre_temps' as const };
    const cible = avant.evenement !== v.email.evenement || avant.delaiJours !== v.email.delaiJours || avant.piece !== v.email.piece;
    if (avant.actifDepuis !== null && cible && p.role !== 'admin') return { ok: false as const, refus: 'reserve_admin' as const };
    // Autre évènement : rouvert à partir de maintenant, les commandes passées ne reçoivent rien.
    const actifDepuis = avant.actifDepuis !== null && avant.evenement !== v.email.evenement ? valeurs.majLe : avant.actifDepuis;
    await tx.update(emailsAuto).set({ ...valeurs, actifDepuis }).where(eq(emailsAuto.id, p.id));
    return { ok: true as const, id: p.id };
  });
}

export async function basculerEmail(db: Pick<Db, 'update'>, p: { id: number; ouvrir: boolean; auteur: string; role: Role }): Promise<{ ok: true } | { ok: false; refus: RefusEcriture }> {
  if (p.ouvrir && p.role !== 'admin') return { ok: false, refus: 'reserve_admin' };
  const maintenant = new Date();
  // Déjà dans l'état voulu : rien ne change (un double clic ne décale pas l'instant d'ouverture).
  const l = await db.update(emailsAuto).set({ actifDepuis: p.ouvrir ? sql`coalesce(${emailsAuto.actifDepuis}, ${maintenant.toISOString()}::timestamptz)` : null, majPar: p.auteur, majLe: maintenant })
    .where(and(eq(emailsAuto.id, p.id), isNull(emailsAuto.archiveLe))).returning({ id: emailsAuto.id });
  return l.length > 0 ? { ok: true } : { ok: false, refus: 'introuvable' };
}
export async function retirerEmail(db: Pick<Db, 'update'>, p: { id: number; auteur: string }): Promise<boolean> {
  const maintenant = new Date();
  return (await db.update(emailsAuto).set({ actifDepuis: null, archiveLe: maintenant, majPar: p.auteur, majLe: maintenant })
    .where(and(eq(emailsAuto.id, p.id), isNull(emailsAuto.archiveLe))).returning({ id: emailsAuto.id })).length > 0;
}

// --- Envois ---
export interface CleEnvoi { emailId: number; commande: string; occurrence: string }
export const cleEnvoi = (c: CleEnvoi): string => `${c.emailId} ${c.commande} ${c.occurrence}`;
const laLigne = (c: CleEnvoi) => and(eq(emailsAutoEnvois.emailId, c.emailId), eq(emailsAutoEnvois.commande, c.commande), eq(emailsAutoEnvois.occurrence, c.occurrence));

export async function envoisDejaTraites(db: Pick<Db, 'select'>, emailIds: readonly number[]): Promise<Set<string>> {
  if (emailIds.length === 0) return new Set();
  const l = await db.select({ emailId: emailsAutoEnvois.emailId, commande: emailsAutoEnvois.commande, occurrence: emailsAutoEnvois.occurrence }).from(emailsAutoEnvois)
    .where(and(inArray(emailsAutoEnvois.emailId, [...emailIds]), gte(emailsAutoEnvois.creeLe, new Date(Date.now() - 120 * 86_400_000))));
  return new Set(l.map(cleEnvoi));
}
export async function reserverEnvoi(db: Pick<Db, 'insert'>, c: CleEnvoi, piece: TypeDocument | null): Promise<boolean> {
  return (await db.insert(emailsAutoEnvois).values({ ...c, piece, etat: 'en_cours' }).onConflictDoNothing().returning({ commande: emailsAutoEnvois.commande })).length > 0;
}
export async function noterEnvoi(db: Pick<Db, 'update'>, c: CleEnvoi, i: { etat: Exclude<EtatEmailAuto, 'en_cours'>; detail?: string; messageId?: string; filId?: string | null }): Promise<void> {
  await db.update(emailsAutoEnvois).set({ etat: i.etat, detail: i.detail?.slice(0, 80) ?? null, messageId: i.messageId ?? null, filId: i.filId ?? null, majLe: new Date() })
    .where(and(laLigne(c), eq(emailsAutoEnvois.etat, 'en_cours')));
}
// Rien n'est parti (refus certain et passager) : la réservation est rendue, reprise à la tournée suivante.
export async function rendreEnvoi(db: Pick<Db, 'delete'>, c: CleEnvoi): Promise<void> {
  await db.delete(emailsAutoEnvois).where(and(laLigne(c), eq(emailsAutoEnvois.etat, 'en_cours')));
}
export async function perimerEnvois(db: Pick<Db, 'update'>, avant: Date): Promise<number> {
  return (await db.update(emailsAutoEnvois).set({ etat: 'echec', detail: 'issue_inconnue', majLe: new Date() })
    .where(and(eq(emailsAutoEnvois.etat, 'en_cours'), lt(emailsAutoEnvois.creeLe, avant))).returning({ commande: emailsAutoEnvois.commande })).length;
}

// Une demande encore ouverte sur cette commande : « votre commande est arrivée, elle vous plaît ? » serait mal venu.
export async function demandeOuverte(db: Pick<Db, 'select'>, commande: string, maintenant: Date): Promise<boolean> {
  return (await db.select({ id: dossiers.id }).from(dossiers).where(and(eq(dossiers.commande, commande), sql`not ${closEnSql(maintenant)}`)).limit(1)).length > 0;
}

// REMBOURSER-ET-PREVENIR-1225 : ce remboursement (même commande, même somme) est déjà annoncé par la réponse vue au clic « Je valide », partie ou sur le départ : un seul e-mail. Fiche pas
// encore relue (à faire dans Shopify, en cours, issue inconnue) : la somme validée fait foi. Une réponse d'un remboursement plus ancien ne tait pas celui-ci.
export const ANNONCE_JOURS = 4; // un envoi en attente périme à 3 jours (jobs/actions.ts ENVOI_PERIME_JOURS)
export async function remboursementAnnonce(db: Pick<Db, 'execute'>, commande: string, centimes: number, le: Date): Promise<boolean> {
  const depuis = new Date(le.getTime() - ANNONCE_JOURS * 86_400_000).toISOString();
  const l = await db.execute(sql`select 1 from "fiches_remboursement" f join "envois_manuels_remboursement" l on l."fiche_id" = f."id" join "envois_manuels" m on m."id" = l."envoi_manuel_id"
    where f."commande" = ${commande} and m."cree_le" >= ${depuis}::timestamptz
      and (f."difference_relue_centimes" = ${centimes} or (f."etat" in ('a_faire_shopify', 'rembourse_en_cours', 'ambigu') and f."montant_propose_centimes" = ${centimes})) and m."statut" in ('planifie', 'prevu', 'envoye', 'ambigu') limit 1`);
  return (l as unknown as unknown[]).length > 0;
}

// --- Lectures de l'application ---
export async function comptesEnvoyes(db: Pick<Db, 'select'>, depuis: Date): Promise<Map<number, number>> {
  const l = await db.select({ id: emailsAutoEnvois.emailId, n: sql<number>`count(*)::int` }).from(emailsAutoEnvois)
    .where(and(eq(emailsAutoEnvois.etat, 'envoye'), gte(emailsAutoEnvois.majLe, depuis))).groupBy(emailsAutoEnvois.emailId);
  return new Map(l.map((x) => [x.id, x.n]));
}
export async function derniersEnvois(db: Pick<Db, 'select'>, emailId: number, max = 20) {
  return db.select({ commande: emailsAutoEnvois.commande, etat: emailsAutoEnvois.etat, le: emailsAutoEnvois.majLe }).from(emailsAutoEnvois)
    .where(and(eq(emailsAutoEnvois.emailId, emailId), inArray(emailsAutoEnvois.etat, ['envoye', 'echec']))).orderBy(desc(emailsAutoEnvois.majLe)).limit(max);
}
export async function envoisEnEchec(db: Pick<Db, 'selectDistinct'>, depuis: Date): Promise<string[]> {
  const l = await db.selectDistinct({ commande: emailsAutoEnvois.commande }).from(emailsAutoEnvois)
    .where(and(eq(emailsAutoEnvois.etat, 'echec'), gte(emailsAutoEnvois.majLe, depuis))).limit(50);
  return l.map((x) => x.commande);
}
export async function envoisDeLaCommande(db: Pick<Db, 'select'>, commande: string): Promise<{ intitule: string; evenement: Evenement; le: Date }[]> {
  return db.select({ intitule: emailsAuto.intitule, evenement: emailsAuto.evenement, le: emailsAutoEnvois.majLe }).from(emailsAutoEnvois)
    .innerJoin(emailsAuto, eq(emailsAuto.id, emailsAutoEnvois.emailId)).where(and(eq(emailsAutoEnvois.commande, commande), eq(emailsAutoEnvois.etat, 'envoye'))).orderBy(asc(emailsAutoEnvois.majLe));
}

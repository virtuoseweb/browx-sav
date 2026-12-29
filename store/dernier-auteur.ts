// Lot E1 : auteur du dernier message d'un fil (code fermé `fils.dernier_auteur`, store/schema.ts AUTEURS_MESSAGE) et relecture bornée des fils où
// l'équipe a pu répondre dans Gmail. Une réponse tapée dans Gmail ne crée qu'un message SENT, sans INBOX : la liste du passage (`in:inbox after:`)
// ne revoit pas ce fil quand le message de la cliente est plus ancien que le curseur, ou quand l'équipe l'a archivé. Le passage liste donc aussi
// `in:sent after:` et relit au plus RELECTURE_MAX fils connus, encore ouverts, dont le historyId a changé. Lectures seules ; aucun texte ni adresse.
// Ce code sert au classement de l'équipe (application/lib/demandes-base.ts) et, depuis le lot IA-5, à réserver la proposition en ombre aux
// fils dont le dernier message est celui de la cliente (store/propositions.ts) : aucune décision ni aucun envoi du service n'en dépend.
import { and, eq, inArray, isNotNull, or, sql } from 'drizzle-orm';
import { envoisMarketingDuFil } from './db.ts';
import type { Db } from './db.ts';
import { closEnSql } from './dossiers.ts';
import { dossiers, dossiersFils, envois, envoisManuels, fils } from './schema.ts';
import type { AuteurMessage } from './schema.ts';

// Fils relus en plus de la liste, par passage, et toujours dans le plafond de lecture du passage (jobs/passage.ts).
export const RELECTURE_MAX = 10;
// Fenêtre de la liste `in:sent`, indépendante du curseur : un fil laissé au-delà de RELECTURE_MAX est encore listé aux passages suivants.
export const RELECTURE_JOURS = 7;

// Envois connus du fil, du service (`envois`) et de l'application (`envois_manuels`), tous statuts : un message du fil qui porte l'un de ces
// identifiants (id Gmail rendu, ou Message-ID choisi avant l'appel) est un envoi connu, jamais une réponse tapée dans Gmail.
export async function nosEnvoisDuFil(db: Pick<Db, 'select'>, filId: string): Promise<{ messageIds: string[]; gmailIds: string[] }> {
  const [auto, manuels] = await Promise.all([
    db.select({ m: envois.messageId, g: envois.gmailMessageId }).from(envois).where(eq(envois.filId, filId)),
    db.select({ m: envoisManuels.messageId, g: envoisManuels.gmailMessageId }).from(envoisManuels).where(eq(envoisManuels.filId, filId)),
  ]);
  const lignes = [...auto, ...manuels];
  // Les e-mails de campagne partis dans le fil sont des envois connus (store/db.ts envoisMarketingDuFil).
  return { messageIds: lignes.map((l) => l.m), gmailIds: [...lignes.flatMap((l) => (l.g ? [l.g] : [])), ...(await envoisMarketingDuFil(db, filId))] };
}

// Décisions prises sans lire le fil (jobs/passage.ts : `lecture_impossible`, au ECHECS_MAX-ième échec ; son message est `fil:<id>:<passage>`
// quand le fil n'a pas été lu du tout) : l'auteur relevé ne dit rien de ce qu'elles couvrent (application/lib/demandes-base.ts).
export const MOTIFS_SANS_LECTURE = ['lecture_impossible'] as const;
export const PREFIXE_MESSAGE_SANS_LECTURE = 'fil:';

// Mise à jour seule, jamais une création ; `dernier_auteur_releve_le` : now() de la base, comme decisions.decide_le, écrit APRÈS les décisions
// du passage (jobs/passage.ts) : un relevé du même passage est postérieur à ses décisions. : un fil écarté avant le routeur n'a pas de ligne `fils` et n'en reçoit pas (lot L16).
export function requeteEcrireDernierAuteur(db: Pick<Db, 'update'>, filId: string, auteur: AuteurMessage, le: Date | null) {
  return db.update(fils).set({ dernierAuteur: auteur, dernierMessageLe: le, dernierAuteurReleveLe: sql`now()` }).where(eq(fils.id, filId));
}
export async function ecrireDernierAuteur(db: Db, filId: string, auteur: AuteurMessage, le: Date | null): Promise<void> {
  await requeteEcrireDernierAuteur(db, filId, auteur, le);
}

// Fils candidats à la relecture parmi ceux d'une liste `in:sent` : déjà décidés, rattachés à une demande ouverte (ni close, ni sans message depuis
// JOURS_CLOTURE_DOSSIER jours, sauf réclamation Futurlog ouverte) qui attend l'équipe (une exception du routeur, ou un fil HUMAIN). Lecture du moteur : aucun état de vue.
export function requeteFilsARelire(db: Pick<Db, 'selectDistinct'>, ids: string[], maintenant: Date) {
  return db.selectDistinct({ id: fils.id, historyId: fils.historyId, releveLe: fils.dernierAuteurReleveLe }).from(fils)
    .innerJoin(dossiersFils, eq(dossiersFils.filId, fils.id))
    .innerJoin(dossiers, eq(dossiers.id, dossiersFils.dossierId))
    .where(and(
      inArray(fils.id, ids), isNotNull(fils.dernierMessage), sql`not ${closEnSql(maintenant)}`, // règle d'estClos (G13-LECTURES)
      or(eq(fils.etat, 'HUMAIN'), sql`exists (select 1 from "decisions" "xr" where "xr"."dossier_id" = "dossiers"."id" and "xr"."route_aujourdhui" = 'exception')`),
    ));
}

// Au plus `limite` fils dont le historyId listé diffère de celui gardé à la dernière lecture complète (un historyId absent de la liste ne se
// compare pas : le fil n'est pas relu). Ordre stable, indépendant de la liste Gmail : jamais relevé en tête, puis l'auteur relevé le plus ancien,
// puis l'id. Un fil relu garde le historyId lu et sort des candidats ; un fil relu illisible est relevé `inconnu` (jobs/passage.ts) et passe en
// fin d'ordre : dix fils durablement illisibles ne bloquent jamais les suivants.
export async function filsARelire(db: Pick<Db, 'selectDistinct'>, candidats: readonly { id: string; historyId: string | null }[], limite: number, maintenant: Date): Promise<string[]> {
  const comparables = candidats.filter((c) => c.historyId !== null);
  if (limite <= 0 || comparables.length === 0) return [];
  const listes = new Map(comparables.map((c) => [c.id, c.historyId]));
  return (await requeteFilsARelire(db, [...listes.keys()], maintenant))
    .filter((l) => l.historyId !== listes.get(l.id))
    .sort((a, b) => (a.releveLe?.getTime() ?? -Infinity) - (b.releveLe?.getTime() ?? -Infinity) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, limite).map((l) => l.id);
}

// ESCALIER-REDACTION-1222 (Brow.X, 2026-12-22 : « on relit les anciens contenus, on vérifie ceux qui ont eu une intervention humaine […] si on n'a pas
// répondu à un client […] on traite auto la suite ») : fils repris par l'équipe (HUMAIN) dont la cliente a écrit en dernier (auteur relevé `cliente`)
// depuis au plus REPRISE_JOURS jours, rattachés à une demande ouverte, et que la reprise n'a pas encore vus sur ce dernier message (aucune décision de
// version `…+reprise` sur lui). Les plus récents d'abord, au plus `limite`. Lecture seule.
export const REPRISE_JOURS = 14;
export const REPRISE_MAX = 25; // 10 jusqu'au 2026-12-25 : la file (21 demandes) laissait les plus anciennes, sorties du spam, au troisième passage
// MOINS-A-L-EQUIPE-1222 : le suffixe porte la version de la reprise. Changer la rédaction (consignes, contrôles, faits) et ce chiffre rejoue UNE fois chaque
// demande encore sans réponse ; sans lui, un refus d'avant la correction restait définitif.
export const SUFFIXE_REPRISE = '+reprise9';
// Demandes laissées à l'équipe à la première lecture (fil NOUVEAU, dernière décision sur ce message : exception), jamais rejouées jusqu'ici. Fermées : la
// réponse suspendue par un disjoncteur (elle attend Simon, l'IA ne le contourne pas) et un rebond de notre envoi.
export const MOTIFS_SANS_REPRISE = ['envoi_annule_reports_disjoncteur', 'rebond_apres_envoi'] as const;
// ACTUALISER-TRAITE-1223 : `demande` = une personne a cliqué « Actualiser » sur ces conversations : une demande déjà rejouée, ou arrêtée par un disjoncteur
// rouvert depuis, se rejoue (les données ont pu changer) ; toutes les autres gardes (déjà répondu, traitée, close, plus récente ailleurs) tiennent.
export async function filsReprisEnAttente(db: Pick<Db, 'selectDistinct'>, limite: number, maintenant: Date, demande?: readonly string[]): Promise<string[]> {
  if (demande !== undefined && demande.length === 0) return [];
  if (limite <= 0) return [];
  const depuis = new Date(maintenant.getTime() - REPRISE_JOURS * 24 * 3600 * 1000);
  const lignes = await db.selectDistinct({ id: fils.id, le: fils.dernierMessageLe }).from(fils)
    .innerJoin(dossiersFils, eq(dossiersFils.filId, fils.id))
    .innerJoin(dossiers, eq(dossiers.id, dossiersFils.dossierId))
    .where(and(
      or(eq(fils.etat, 'HUMAIN'), and(
        eq(fils.etat, 'NOUVEAU'),
        sql`(select "xd"."route" = 'exception' and "xd"."motif" not in ${demande === undefined ? [...MOTIFS_SANS_REPRISE] : ['rebond_apres_envoi']} from "decisions" "xd" where "xd"."fil_id" = ${fils.id} and "xd"."message_gmail" = ${fils.dernierMessage} order by "xd"."id" desc limit 1)`,
        // Un envoi annulé (par l'équipe, par un contrôle) ne se rejoue pas ; seule exception : la réponse arrêtée parce que le lien de suivi avait disparu.
        sql`not exists (select 1 from "envois" "xe" where "xe"."fil_id" = ${fils.id} and "xe"."message_gmail" = ${fils.dernierMessage} and ("xe"."statut" <> 'annule' or "xe"."detail" is null or "xe"."detail" not in ${demande === undefined ? ['redaction_suivi'] : ['redaction_suivi', 'reports_disjoncteur']}))`,
      )), eq(fils.dernierAuteur, 'cliente'), isNotNull(fils.dernierMessage), sql`${fils.dernierMessageLe} >= ${depuis.toISOString()}::timestamptz`,
      sql`not ${closEnSql(maintenant)}`,
      // Une cliente qui a écrit dans plusieurs conversations de la même demande reçoit une réponse, dans la dernière : jamais deux ou trois e-mails d'un coup.
      sql`not exists (select 1 from "dossiers_fils" "xa" join "fils" "xf" on "xf"."id" = "xa"."fil_id" where "xa"."dossier_id" = ${dossiers.id} and "xf"."id" <> ${fils.id} and "xf"."dernier_message_le" > ${fils.dernierMessageLe})`,
      // TRAITEE-PAR-L-EQUIPE-1223 : une personne a marqué la demande « Traité » après ce message, sans écrire : sa décision tient, aucune réponse seule (rouvrir la rend).
      sql`not exists (select 1 from "exceptions_traitees" "xt" join "decisions" "xm2" on "xm2"."id" = "xt"."decision_id" where "xm2"."fil_id" = ${fils.id} and "xt"."traitee_le" >= ${fils.dernierMessageLe})`,
      // DEJA-REPONDU-1223 : une réponse écrite depuis l'application (partie ou en route) après ce message : l'auteur relevé date du dernier passage, pas elle.
      sql`not exists (select 1 from "envois_manuels" "xm" where ("xm"."fil_id" = ${fils.id} or "xm"."dossier_id" = ${dossiers.id}) and "xm"."statut" not in ('annule', 'echec')
        and coalesce("xm"."envoye_le", "xm"."cree_le") > ${fils.dernierMessageLe})`,
      // UNE-REPONSE-PAR-DEMANDE-1229 : de même pour une réponse du service partie dans une autre conversation de la demande après ce message (elle vient de la recevoir).
      sql`not exists (select 1 from "envois" "xs" where "xs"."dossier_id" = ${dossiers.id} and "xs"."fil_id" <> ${fils.id} and "xs"."statut" in ('envoye', 'prevu', 'ambigu')
        and coalesce("xs"."envoye_le", "xs"."cree_le") > ${fils.dernierMessageLe})`,
      demande === undefined ? sql`not exists (select 1 from "decisions" "xp" where "xp"."message_gmail" = ${fils.dernierMessage} and "xp"."version_routeur" like ${`%${SUFFIXE_REPRISE}`})` : inArray(fils.id, [...demande]),
    ));
  return lignes.sort((a, b) => (b.le?.getTime() ?? 0) - (a.le?.getTime() ?? 0) || (a.id < b.id ? -1 : 1)).slice(0, limite).map((l) => l.id);
}

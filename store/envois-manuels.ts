// Envois manuels depuis l'application (docs/application.md §3, lot L6) : requêtes de la table `envois_manuels`. Le texte d'un message de l'équipe
// n'est JAMAIS en base (il vit dans un brouillon Gmail marqué, connectors/gmail-brouillons.ts) : ici, des identifiants, des empreintes, des
// statuts, des dates. Deux lecteurs : l'application (écrit l'intention puis lie le brouillon, annule) et le module d'écriture unique
// (jobs/actions.ts : envoie au passage suivant). Requêtes seules (non exécutées tant qu'on ne les attend pas) : les tests lisent leur SQL.
import { and, asc, eq, gt, inArray, lt, sql as sqlBrut } from 'drizzle-orm';
import type { Db } from './db.ts';
import { STATUTS_MANUEL_BLOQUANT, envoisManuels } from './schema.ts';
import { envoisManuelsPieces, envoisManuelsRemboursement } from './schema-fils.ts';
import type { StatutEnvoiManuel } from './schema.ts';

export type LigneEnvoiManuel = typeof envoisManuels.$inferInsert;

// Orphelines : une ligne `brouillon_prevu` que l'application n'a jamais liée à un brouillon (processus mort entre l'intention et drafts.create).
// Passé ce délai, le passage la clôt (`echec`, ambigu:intention_sans_resultat) : sinon l'index unique bloquerait le fil pour toujours.
export const MANUEL_ORPHELIN_MINUTES = 15;

// --- Application ---

// Intention (C16) : écrite AVANT drafts.create. Rend l'id, ou rien si une ligne est déjà en attente sur le fil (index unique partiel : une
// seule à la fois, la base tranche, jamais « lire puis insérer »).
export function requeteReserverEnvoiManuel(db: Pick<Db, 'insert'>, l: LigneEnvoiManuel) {
  return db.insert(envoisManuels).values({ ...l, statut: 'brouillon_prevu', brouillonId: null }).onConflictDoNothing().returning({ id: envoisManuels.id });
}

// Brouillon créé : `brouillon_prevu` devient `planifie`, avec l'id du brouillon ; rien si la ligne a changé entre-temps.
export function requeteLierBrouillonManuel(db: Pick<Db, 'update'>, id: number, brouillonId: string) {
  return db.update(envoisManuels).set({ statut: 'planifie', brouillonId })
    .where(and(eq(envoisManuels.id, id), eq(envoisManuels.statut, 'brouillon_prevu'))).returning({ id: envoisManuels.id });
}

// Création du brouillon en échec : `echec`, détail court (`ambigu:…` quand le brouillon existe peut-être : inoffensif, To = la boîte, filtré).
export function requeteEchecCreationManuel(db: Pick<Db, 'update'>, id: number, detail: string) {
  return db.update(envoisManuels).set({ statut: 'echec', detail: detail.slice(0, 200) })
    .where(and(eq(envoisManuels.id, id), eq(envoisManuels.statut, 'brouillon_prevu'))).returning({ id: envoisManuels.id });
}

// Annulation par l'équipe : seulement tant que la ligne est `planifie` (après `prevu`, le passage a la main). Rend l'id du brouillon et
// l'empreinte, pour le supprimer au mieux.
export function requeteAnnulerParEquipe(db: Pick<Db, 'update'>, id: number, auteur: string) {
  return db.update(envoisManuels).set({ statut: 'annule', detail: 'annule_par_equipe', annulePar: auteur })
    .where(and(eq(envoisManuels.id, id), eq(envoisManuels.statut, 'planifie')))
    .returning({ id: envoisManuels.id, brouillonId: envoisManuels.brouillonId, empreinte: envoisManuels.empreinte });
}

// Lignes qui bloquent un fil (STATUTS_MANUEL_BLOQUANT : en attente, ou `ambigu`) : refus d'une seconde demande ou d'une relance du flux, attente d'un
// envoi automatique (executerUn). Le statut dit lequel : `ambigu` se lève par « Lever le blocage », une ligne en attente s'annule ou part.
export function requeteManuelEnAttenteDuFil(db: Pick<Db, 'select'>, filId: string) {
  return db.select({ id: envoisManuels.id, statut: envoisManuels.statut, auteur: envoisManuels.auteur, creeLe: envoisManuels.creeLe })
    .from(envoisManuels).where(and(eq(envoisManuels.filId, filId), inArray(envoisManuels.statut, [...STATUTS_MANUEL_BLOQUANT])));
}

// Levée d'un blocage par l'équipe (lot L7a) : une ligne `ambigu` devient `annule`, `annule_par` = l'admin, détail nommé. Statut existant, sans
// migration : la contrainte de statut et l'index unique ne bougent pas, et la réconciliation (`prevu`, `ambigu`) cesse d'elle-même. Rien si la
// ligne n'est plus `ambigu` (réconciliée `envoye` entre-temps) ou n'est pas du dossier posté. L'admin a vérifié dans Gmail que le message n'est pas parti.
export const DETAIL_LEVEE = 'leve_par_equipe_non_parti';
export function requeteLeverManuelAmbigu(db: Pick<Db, 'update'>, id: number, dossierId: number, auteur: string) {
  return db.update(envoisManuels).set({ statut: 'annule', detail: DETAIL_LEVEE, annulePar: auteur })
    .where(and(eq(envoisManuels.id, id), eq(envoisManuels.dossierId, dossierId), eq(envoisManuels.statut, 'ambigu')))
    .returning({ id: envoisManuels.id, filId: envoisManuels.filId, dossierId: envoisManuels.dossierId });
}

// Une ligne par id (annulation : le fil et le statut relus côté serveur).
export function requeteEnvoiManuel(db: Pick<Db, 'select'>, id: number) {
  return db.select({ id: envoisManuels.id, filId: envoisManuels.filId, dossierId: envoisManuels.dossierId, statut: envoisManuels.statut })
    .from(envoisManuels).where(eq(envoisManuels.id, id));
}

// Lignes d'un ensemble de dossiers, pour la chronologie : jamais le texte (qu'on ne garde pas), jamais l'empreinte ni le Message-ID.
export function requeteEnvoisManuelsDes(db: Pick<Db, 'select'>, dossierIds: number[]) {
  return db.select({
    id: envoisManuels.id, dossierId: envoisManuels.dossierId, filId: envoisManuels.filId, messageGmail: envoisManuels.messageGmail, auteur: envoisManuels.auteur, statut: envoisManuels.statut,
    detail: envoisManuels.detail, annulePar: envoisManuels.annulePar, creeLe: envoisManuels.creeLe, envoyeLe: envoisManuels.envoyeLe,
  }).from(envoisManuels).where(inArray(envoisManuels.dossierId, dossierIds));
}

// REMBOURSER-ET-PREVENIR-1225 : lien de la réponse à la fiche qu'elle attend, écrit entre l'intention et le brouillon (jamais une réponse planifiée sans son lien).
export interface FicheAttendue { etat: string; montant: number | null; difference: number | null }
export function requeteLierFiche(db: Pick<Db, 'insert'>, id: number, ficheId: number) {
  return db.insert(envoisManuelsRemboursement).values({ envoiManuelId: id, ficheId }).returning({ id: envoisManuelsRemboursement.envoiManuelId });
}
// Dernière réponse liée à chaque fiche, pour l'écran et pour l'annuler avec la fiche.
export interface ReponseLiee { ficheId: number; id: number; dossierId: number | null; statut: StatutEnvoiManuel }
export async function reponsesDesFiches(db: Pick<Db, 'select'>, ficheIds: readonly number[]): Promise<Map<number, ReponseLiee>> {
  if (ficheIds.length === 0) return new Map();
  const l = await db.select({ ficheId: envoisManuelsRemboursement.ficheId, id: envoisManuels.id, dossierId: envoisManuels.dossierId, statut: envoisManuels.statut })
    .from(envoisManuelsRemboursement).innerJoin(envoisManuels, eq(envoisManuels.id, envoisManuelsRemboursement.envoiManuelId))
    .where(inArray(envoisManuelsRemboursement.ficheId, [...ficheIds])).orderBy(asc(envoisManuels.id));
  return new Map(l.map((x) => [x.ficheId, x]));
}

// DOCUMENTS-EQUIPE-1228 : empreinte de chaque fichier joint par l'équipe, écrite entre l'intention et le brouillon ; le passage n'envoie que ceux-là, pour CETTE ligne.
export interface PieceAdmise { sha256: string; type: string; taille: number }
export function requeteLierPieces(db: Pick<Db, 'insert'>, id: number, pieces: readonly PieceAdmise[]) {
  return db.insert(envoisManuelsPieces).values(pieces.map((p) => ({ envoiManuelId: id, ...p }))).onConflictDoNothing().returning({ id: envoisManuelsPieces.envoiManuelId });
}
export function requetePiecesAdmises(db: Pick<Db, 'select'>, id: number) {
  return db.select({ sha256: envoisManuelsPieces.sha256, type: envoisManuelsPieces.type, taille: envoisManuelsPieces.taille })
    .from(envoisManuelsPieces).where(eq(envoisManuelsPieces.envoiManuelId, id));
}
// Faux tant que le service n'a pas passé la migration 0108.
export async function piecesDisponibles(db: Pick<Db, 'execute'>): Promise<boolean> {
  const [l] = await db.execute<{ la: boolean }>(sqlBrut`select to_regclass('envois_manuels_pieces') is not null as "la"`);
  return l?.la === true;
}

// --- Passage (jobs/actions.ts) ---

// Lignes à envoyer : `planifie`, les plus anciennes d'abord.
export function requeteManuelsPlanifies(db: Pick<Db, 'select'>) {
  return db.select({
    id: envoisManuels.id, filId: envoisManuels.filId, messageGmail: envoisManuels.messageGmail, demandeurHache: envoisManuels.demandeurHache,
    brouillonId: envoisManuels.brouillonId, empreinte: envoisManuels.empreinte, messageId: envoisManuels.messageId, creeLe: envoisManuels.creeLe,
    campagneId: envoisManuels.campagneId, // lot L15 : une ligne de campagne garde la fenêtre d'envoi, un message de dossier part dès que possible
    apresMessage: envoisManuels.apresMessage, // SUITE-EQUIPE-1221 : message de suite, ancré sur le dernier message vu
    // Revue L7a : une autre ligne `ambigu` du même fil (paire créée avant L7a) : la ligne est annulée par executerUnManuel, jamais envoyée.
    filAmbigu: sqlBrut<boolean>`exists (select 1 from "envois_manuels" as "m_ambigu" where "m_ambigu"."fil_id" = "envois_manuels"."fil_id" and "m_ambigu"."statut" = 'ambigu')`.mapWith(Boolean),
    // REMBOURSER-ET-PREVENIR-1225 : la fiche de remboursement que cette réponse attend (null : réponse ordinaire).
    fiche: sqlBrut<FicheAttendue | null>`(select jsonb_build_object('etat', "fa"."etat", 'montant', "fa"."montant_propose_centimes", 'difference', "fa"."difference_relue_centimes")
      from "envois_manuels_remboursement" "la" join "fiches_remboursement" "fa" on "fa"."id" = "la"."fiche_id" where "la"."envoi_manuel_id" = "envois_manuels"."id")`,
  }).from(envoisManuels).where(eq(envoisManuels.statut, 'planifie')).orderBy(asc(envoisManuels.creeLe), asc(envoisManuels.id));
}

// Intention (C16) : `planifie` devient `prevu` AVANT messages.send ; rien si la ligne n'est plus `planifie` (annulée entre-temps par l'équipe).
export function requeteMarquerManuelPrevu(db: Pick<Db, 'update'>, id: number) {
  return db.update(envoisManuels).set({ statut: 'prevu' }).where(and(eq(envoisManuels.id, id), eq(envoisManuels.statut, 'planifie'))).returning({ id: envoisManuels.id });
}

// Refus de limite de débit de Google, rien n'est parti : `prevu` redevient `planifie`.
export function requeteRendrePlanifieManuel(db: Pick<Db, 'update'>, id: number) {
  return db.update(envoisManuels).set({ statut: 'planifie' }).where(and(eq(envoisManuels.id, id), eq(envoisManuels.statut, 'prevu'))).returning({ id: envoisManuels.id });
}

// Annulation par le passage (un contrôle a refusé, ligne périmée) : seulement depuis `planifie`, `annule_par` reste vide (le détail dit pourquoi).
// Rend l'id si la ligne a changé : une ligne déjà annulée (par l'équipe, entre-temps) ne produit pas d'exception.
export function requeteAnnulerParPassage(db: Pick<Db, 'update'>, id: number, detail: string) {
  return db.update(envoisManuels).set({ statut: 'annule', detail: detail.slice(0, 200) }).where(and(eq(envoisManuels.id, id), eq(envoisManuels.statut, 'planifie')))
    .returning({ id: envoisManuels.id });
}

export interface IssueManuel {
  statut: 'envoye' | 'ambigu' | 'echec';
  detail?: string | null;
  gmailMessageId?: string | null;
  envoyeLe?: Date; // lot L14 : heure réelle d'un envoi réconcilié (internalDate du message retrouvé) ; absente : now()
}

// Issue d'un envoi tenté : depuis `prevu` (appel fait) ou `ambigu` (réconcilié) ; `envoye` date l'envoi.
export function requeteIssueManuel(db: Pick<Db, 'update'>, id: number, issue: IssueManuel, depuis: readonly StatutEnvoiManuel[] = ['prevu', 'ambigu']) {
  return db.update(envoisManuels).set({
    statut: issue.statut, detail: issue.detail?.slice(0, 200) ?? null, gmailMessageId: issue.gmailMessageId ?? null,
    ...(issue.statut === 'envoye' ? { envoyeLe: issue.envoyeLe ?? sqlBrut`now()` } : {}),
  }).where(and(eq(envoisManuels.id, id), inArray(envoisManuels.statut, [...depuis]))).returning({ id: envoisManuels.id, filId: envoisManuels.filId });
}

// Réconciliation : `prevu` (processus coupé entre l'intention et le résultat) et `ambigu`, sur la fenêtre.
export function requeteManuelsAReconcilier(db: Pick<Db, 'select'>, depuis: Date) {
  return db.select({ id: envoisManuels.id, filId: envoisManuels.filId, statut: envoisManuels.statut, messageId: envoisManuels.messageId, demandeurHache: envoisManuels.demandeurHache })
    .from(envoisManuels).where(and(inArray(envoisManuels.statut, ['prevu', 'ambigu']), gt(envoisManuels.creeLe, depuis)));
}

// Orphelines : `brouillon_prevu` créées avant `avant` (voir MANUEL_ORPHELIN_MINUTES).
export function requeteManuelsOrphelins(db: Pick<Db, 'select'>, avant: Date) {
  return db.select({ id: envoisManuels.id, filId: envoisManuels.filId, messageId: envoisManuels.messageId, demandeurHache: envoisManuels.demandeurHache })
    .from(envoisManuels).where(and(eq(envoisManuels.statut, 'brouillon_prevu'), lt(envoisManuels.creeLe, avant)));
}

// Clôture d'une orpheline : `echec`, ambigu:intention_sans_resultat (un brouillon existe peut-être : inoffensif).
export function requeteCloreOrpheline(db: Pick<Db, 'update'>, id: number) {
  return db.update(envoisManuels).set({ statut: 'echec', detail: 'ambigu:intention_sans_resultat' })
    .where(and(eq(envoisManuels.id, id), eq(envoisManuels.statut, 'brouillon_prevu'))).returning({ id: envoisManuels.id });
}

// Fils qui ont une ligne bloquante (en attente ou `ambigu`) : le routeur ne les décide pas pendant ce passage (jamais deux réponses). Le statut
// nomme le compte du passage (message_manuel_en_attente ou message_manuel_incertain).
export function requeteFilsManuelsEnAttente(db: Pick<Db, 'select'>) {
  return db.select({ filId: envoisManuels.filId, statut: envoisManuels.statut }).from(envoisManuels).where(inArray(envoisManuels.statut, [...STATUTS_MANUEL_BLOQUANT]));
}

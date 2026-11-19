// Conversations aux rangs 2 et suivants (lot 3, tranche 3c, migration 0044) : seul module d'accès aux tables conversations et etapes_conversation.
// Règles pures dans core/conversation.ts. Écrivains : le module d'écriture (jobs/actions.ts, par depotReel : réservation d'un envoi avant l'appel,
// production de l'état dans la transaction qui passe l'envoi à `envoye`, gel sur un envoi manuel, réclamation à la création d'un ticket), le passage
// (lecture d'une réponse de la cliente dans la transaction de sa décision, mail Futurlog « résolu »), le job d'échéance (jobs/echeances.ts, sous son
// interrupteur), le gel et le retour au service (store/reglages.ts prendreLaMain, rendreAuService) et les tests. Jamais un texte de cliente.
import { and, eq, inArray, isNotNull, lte, ne, sql } from 'drizzle-orm';
import {
  CONVERSATION_INITIALE, VERSION_CONVERSATION, apresEnvoi, apresMailFuturlogResolu, apresReponse, cleEvenement, conversationLue, DELAIS_DEFAUT, geler,
  rendreAuService as rendreEtat, sujetEnvoi,
} from '../core/conversation.ts';
import type { AttenteDe, Delais, EtatConversation, FinAttente, LectureReponse, RefusEnvoi } from '../core/conversation.ts';
import type { Db } from './db.ts';
import { dossiers, dossiersFils, envois, fils, parametres, tickets } from './schema.ts';
import { conversations, etapesConversation } from './schema-conversations.ts';
import { dossiersAvecFicheOuverte } from './remboursements.ts';

type Lecteur = Pick<Db, 'select'>;
type Ecrivain = Pick<Db, 'select' | 'insert' | 'update'>;

// Réglages du registre (h9/catalogue.json : relance_delai_jours_ouvres, cloture_apres_relance_jours_ouvres, fin_attente_sans_reponse), lus dans
// `parametres` ; absents ou illisibles : valeurs par défaut du registre (4, 4, « clore »). Le délai de relance se règle dans l'application par l'équipe
// (page Réglages, store/reglages.ts) ; les deux autres réglages restent sans écran (suite REGLAGES-FIN-ATTENTE-ECRAN).
// ECHEANCE-BRANCHEMENT : interrupteur du job d'échéance dans le passage (jobs/passage.ts main) ; seul `oui` ouvre, absent ou toute autre valeur : coupé.
// Ouvert, le job ne fait partir AUCUN e-mail : une relance due est journalisée `prevu` (ombre) ; l'envoi réel d'une relance est une suite
// (ECHEANCE-RELANCE-ENVOI : les codes de relance ne sont pas des modèles du routeur, CodeMessage).
export const CLE_ECHEANCES = 'echeances_actives';
export const echeancesOuvertesDeValeur = (v: string | null): boolean => v === 'oui';
export async function echeancesOuvertes(db: Lecteur): Promise<boolean> {
  const [l] = await db.select({ valeur: parametres.valeur }).from(parametres).where(eq(parametres.cle, CLE_ECHEANCES));
  return echeancesOuvertesDeValeur(l?.valeur ?? null);
}
export const CLES_DELAIS = { relance: 'relance_delai_jours_ouvres', cloture: 'cloture_apres_relance_jours_ouvres', fin: 'fin_attente_sans_reponse' } as const;
export function delaisDeValeurs(v: (cle: string) => string | null): Delais {
  const jours = (brute: string | null, defaut: number): number => (brute !== null && /^\d{1,2}$/.test(brute) && Number(brute) >= 1 && Number(brute) <= 30 ? Number(brute) : defaut);
  const fin = v(CLES_DELAIS.fin);
  return {
    relance: jours(v(CLES_DELAIS.relance), DELAIS_DEFAUT.relance),
    cloture: jours(v(CLES_DELAIS.cloture), DELAIS_DEFAUT.cloture),
    fin: fin === 'clore' || fin === 'equipe' ? fin as FinAttente : DELAIS_DEFAUT.fin,
  };
}
export async function lireDelais(db: Lecteur): Promise<Delais> {
  const lignes = await db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres)
    .where(inArray(parametres.cle, Object.values(CLES_DELAIS)));
  return delaisDeValeurs((cle) => lignes.find((l) => l.cle === cle)?.valeur ?? null);
}

export interface ConversationLue { dossierId: number; etat: EtatConversation; version: number }

const colonnes = {
  dossierId: conversations.dossierId, etape: conversations.etape, attenteDe: conversations.attenteDe, modeleAttendu: conversations.modeleAttendu,
  demandeLe: conversations.demandeLe, echeanceLe: conversations.echeanceLe, relances: conversations.relances, gelee: conversations.gelee, version: conversations.version,
  reclamationDepuis: conversations.reclamationDepuis,
};
type Ligne = { dossierId: number; etape: string; attenteDe: string; modeleAttendu: string | null; demandeLe: Date | null; echeanceLe: Date | null; relances: number; gelee: boolean; version: number; reclamationDepuis: Date | null };
function deLigne(l: Ligne): ConversationLue | null {
  const etat = conversationLue({
    etape: l.etape, attenteDe: l.attenteDe, modeleAttendu: l.modeleAttendu, demandeLe: l.demandeLe?.toISOString() ?? null,
    echeanceLe: l.echeanceLe?.toISOString() ?? null, relances: l.relances, gelee: l.gelee, reclamationDepuis: l.reclamationDepuis?.toISOString() ?? null,
  });
  return etat === null ? null : { dossierId: l.dossierId, etat, version: l.version };
}

export async function lireConversation(db: Lecteur, dossierId: number): Promise<ConversationLue | null> {
  const [l] = await db.select(colonnes).from(conversations).where(eq(conversations.dossierId, dossierId));
  return l === undefined ? null : deLigne(l);
}
// Même lecture, ligne verrouillée jusqu'à la fin de la transaction (gel et retour : jamais une écriture perdue face au job d'échéance).
async function lireConversationVerrouillee(tx: Lecteur, dossierId: number): Promise<ConversationLue | null> {
  const [l] = await tx.select(colonnes).from(conversations).where(eq(conversations.dossierId, dossierId)).for('update');
  return l === undefined ? null : deLigne(l);
}

const valeurs = (e: EtatConversation) => ({
  etape: e.etape, attenteDe: e.attenteDe, modeleAttendu: e.modeleAttendu, demandeLe: e.demandeLe === null ? null : new Date(e.demandeLe),
  echeanceLe: e.echeanceLe === null ? null : new Date(e.echeanceLe), relances: e.relances, gelee: e.gelee,
  reclamationDepuis: e.reclamationDepuis === null ? null : new Date(e.reclamationDepuis),
});

// Écrit l'état sous verrou optimiste : `versionAttendue` null = la conversation ne doit pas exister ; sinon la version lue. Faux : quelqu'un a écrit entre
// la lecture et l'écriture (rien n'est écrit, l'appelant relit).
export async function poserConversation(db: Ecrivain, dossierId: number, etat: EtatConversation, versionAttendue: number | null): Promise<boolean> {
  if (versionAttendue === null) {
    const r = await db.insert(conversations).values({ dossierId, ...valeurs(etat) }).onConflictDoNothing({ target: conversations.dossierId }).returning({ id: conversations.id });
    return r.length === 1;
  }
  const r = await db.update(conversations).set({ ...valeurs(etat), version: sql`${conversations.version} + 1`, majLe: sql`now()` })
    .where(and(eq(conversations.dossierId, dossierId), eq(conversations.version, versionAttendue))).returning({ id: conversations.id });
  return r.length === 1;
}

export interface LigneEtape {
  dossierId: number;
  evenement: string; // core/conversation.ts cleEvenement
  source: 'moteur' | 'echeance' | 'equipe' | 'evenement';
  etapeAvant: string;
  etapeApres: string;
  codeModele: string | null;
  lecture?: LectureReponse | null;
  issue: 'prevu' | 'envoye' | 'annule' | 'equipe' | 'clos' | 'gele' | 'rendu';
  versionMoteur: string;
  sujet?: string | null; // migration 0045 : sujet d'un envoi (core/conversation.ts sujetEnvoi) ; posé sur les lignes d'envoi seulement
}
// Journal en ajout seul ; unicité (dossier_id, evenement). Faux : l'événement a déjà son issue (jamais deux lignes, donc jamais deux e-mails, sur un même événement).
export async function journaliserEtape(db: Pick<Db, 'insert'>, l: LigneEtape): Promise<boolean> {
  const r = await db.insert(etapesConversation).values({ ...l, lecture: l.lecture ?? null, sujet: l.sujet ?? null })
    .onConflictDoNothing({ target: [etapesConversation.dossierId, etapesConversation.evenement] }).returning({ id: etapesConversation.id });
  return r.length === 1;
}

// Échéances dues (dossier ouvert) : attente de la cliente seulement (H10 c : une attente de Futurlog n'a jamais d'échéance, CHECK de 0044 ; filtrée ici aussi).
// Une conversation gelée n'a jamais d'échéance (CHECK conversations_gel).
export async function echeancesDues(db: Lecteur, maintenant: Date): Promise<ConversationLue[]> {
  const l = await db.select(colonnes).from(conversations).innerJoin(dossiers, eq(dossiers.id, conversations.dossierId))
    .where(and(isNotNull(conversations.echeanceLe), lte(conversations.echeanceLe, maintenant), eq(conversations.attenteDe, 'cliente'),
      sql`${dossiers.closLe} is null`));
  return l.map(deLigne).filter((x): x is ConversationLue => x !== null);
}

// Gel par dossier (prise de main) et retour au service : dans la transaction de store/reglages.ts. Sans conversation : une ligne gelée est créée (une
// conversation qui naîtrait ensuite reste gelée jusqu'au retour). Ligne lue sous verrou (le job d'échéance la verrouille aussi) ; une écriture refusée
// lève une erreur et annule toute la prise de main ou tout le retour (jamais « pris » avec une conversation non gelée).
export async function gelerDossier(tx: Ecrivain, dossierId: number): Promise<void> {
  // Deux essais : une conversation créée au même instant par une autre transaction (insertion en conflit) est relue sous verrou, puis gelée.
  for (let essai = 0; essai < 2; essai++) {
    const c = await lireConversationVerrouillee(tx, dossierId);
    if (c !== null && c.etat.gelee) return;
    if (c === null ? await poserConversation(tx, dossierId, geler(CONVERSATION_INITIALE), null) : await poserConversation(tx, dossierId, geler(c.etat), c.version)) return;
  }
  throw new Error('conversation modifiée pendant la prise de main : rien n\'est pris, réessayer');
}
// Le gel est par dossier (G7) : tant qu'un autre fil du dossier est tenu par l'équipe (HUMAIN), la conversation reste gelée. Appelé après que le fil
// rendu a quitté HUMAIN, dans la même transaction.
export async function rendreDossier(tx: Ecrivain, dossierId: number): Promise<void> {
  const c = await lireConversationVerrouillee(tx, dossierId);
  if (c === null || !c.etat.gelee) return;
  const [autre] = await tx.select({ id: fils.id }).from(fils).innerJoin(dossiersFils, eq(dossiersFils.filId, fils.id))
    .where(and(eq(dossiersFils.dossierId, dossierId), eq(fils.etat, 'HUMAIN'))).limit(1);
  if (autre !== undefined) return;
  if (!(await poserConversation(tx, dossierId, rendreEtat(c.etat), c.version))) throw new Error('conversation modifiée pendant le retour au service : réessayer');
}

// Un ticket attend encore Futurlog (G13, store/dossiers.ts reclamationOuverteDe ; vue des attentes ; levée par un mail « resolue ») : `cree`, ou
// d'issue inconnue (`prevu`, `ambigu` : il existe peut-être chez Futurlog), et le dernier mail Futurlog DE SON NUMÉRO, par date de réception puis
// id, n'est pas « resolue » reçu après lui.
export const STATUTS_TICKET_OUVERT = ['cree', 'prevu', 'ambigu'] as const;
const STATUTS_TICKET_OUVERT_SQL = STATUTS_TICKET_OUVERT.map((s) => `'${s}'`).join(', ');
// `t` : alias SQL de la table tickets dans la requête appelante (nom écrit en entier, jamais une valeur lue).
export function ticketSansReponseSql(t: string): string {
  return `("${t}"."statut" in (${STATUTS_TICKET_OUVERT_SQL}) and not exists (select 1 from (select "mts"."statut", "mts"."recu_le" from "mails_futurlog" "mts" `
    + `where "mts"."dossier_id" = "${t}"."dossier_id" and "mts"."ticket_futurlog" = "${t}"."ticket_futurlog" order by "mts"."recu_le" desc, "mts"."id" desc limit 1) "dts" `
    + `where "dts"."statut" = 'resolue' and "dts"."recu_le" > "${t}"."cree_le"))`;
}

// Dossiers en attente, par type, avec leur ancienneté (H10 c : une attente de Futurlog est suivie, jamais relancée ni close sur la durée). Sources, dossiers
// ouverts seulement : conversations avec une attente (une réclamation ouverte compte en attente de Futurlog depuis son ouverture, même sous une question
// à la cliente), et tickets Futurlog sans réponse (`cree`, ou `prevu` et `ambigu` d'issue inconnue), qui existent avant toute conversation.
// `source` : la conversation (tranche 3c, en ombre aujourd'hui) ou un ticket Futurlog sans réponse.
// `fiche` (H9, tranche 5) : fiche de remboursement réelle ouverte (store/remboursements.ts), « un geste de votre équipe », sauf si la conversation de la même
// demande attend déjà l'équipe (comptée une fois).
export interface DossierEnAttente { dossierId: number; attenteDe: Exclude<AttenteDe, 'aucune'>; depuis: Date; gelee: boolean; source: 'conversation' | 'ticket' | 'fiche' }
export async function dossiersEnAttente(db: Lecteur): Promise<DossierEnAttente[]> {
  const lues = await db.select({ dossierId: conversations.dossierId, attenteDe: conversations.attenteDe, depuis: conversations.demandeLe, gelee: conversations.gelee,
    reclamationDepuis: conversations.reclamationDepuis })
    .from(conversations).innerJoin(dossiers, eq(dossiers.id, conversations.dossierId))
    .where(and(sql`${dossiers.closLe} is null`, sql`(${conversations.attenteDe} <> 'aucune' or ${conversations.reclamationDepuis} is not null)`));
  const conv = lues.flatMap((c) => [
    ...(c.attenteDe !== 'aucune' && c.attenteDe !== 'futurlog' ? [{ dossierId: c.dossierId, attenteDe: c.attenteDe, depuis: c.depuis!, gelee: c.gelee }] : []),
    ...(c.reclamationDepuis !== null ? [{ dossierId: c.dossierId, attenteDe: 'futurlog', depuis: c.reclamationDepuis, gelee: c.gelee }] : []),
  ]);
  const tic = await db.select({ dossierId: tickets.dossierId, depuis: sql<Date>`min(${tickets.creeLe})`.mapWith((v: string | Date) => new Date(v)) })
    .from(tickets).innerJoin(dossiers, eq(dossiers.id, tickets.dossierId))
    // Même règle que la garde G13 (store/dossiers.ts ticketSansReponseSql) : ticket `cree` ou d'issue inconnue, sans « resolue » de SON numéro après lui.
    .where(and(sql`${dossiers.closLe} is null`, sql.raw(ticketSansReponseSql('tickets'))))
    .groupBy(tickets.dossierId);
  const vus = new Set(conv.filter((c) => c.attenteDe === 'futurlog').map((c) => c.dossierId)); // une réclamation déjà vue par la conversation n'est pas comptée deux fois
  const equipe = new Set(conv.filter((c) => c.attenteDe === 'equipe').map((c) => c.dossierId));
  const fic = await dossiersAvecFicheOuverte(db);
  return [
    ...conv.map((c) => ({ dossierId: c.dossierId, attenteDe: c.attenteDe as DossierEnAttente['attenteDe'], depuis: c.depuis, gelee: c.gelee, source: 'conversation' as const })),
    ...tic.filter((t) => t.dossierId !== null && !vus.has(t.dossierId)).map((t) => ({ dossierId: t.dossierId!, attenteDe: 'futurlog' as const, depuis: t.depuis, gelee: false, source: 'ticket' as const })),
    ...fic.filter((f) => !equipe.has(f.dossierId)).map((f) => ({ dossierId: f.dossierId, attenteDe: 'equipe' as const, depuis: f.depuis, gelee: false, source: 'fiche' as const })),
  ].sort((a, b) => a.depuis.getTime() - b.depuis.getTime() || a.dossierId - b.dossierId);
}

// Regroupement pour le rapport et la vue : nombre par type et ancienneté du plus ancien, en jours entiers.
export function attentesParType(l: readonly DossierEnAttente[], maintenant: Date): { attenteDe: DossierEnAttente['attenteDe']; nombre: number; plusAncienJours: number }[] {
  const par = new Map<DossierEnAttente['attenteDe'], { nombre: number; plusAncien: number }>();
  for (const d of l) {
    const x = par.get(d.attenteDe) ?? { nombre: 0, plusAncien: maintenant.getTime() };
    par.set(d.attenteDe, { nombre: x.nombre + 1, plusAncien: Math.min(x.plusAncien, d.depuis.getTime()) });
  }
  return [...par].map(([attenteDe, x]) => ({ attenteDe, nombre: x.nombre, plusAncienJours: Math.floor((maintenant.getTime() - x.plusAncien) / 86_400_000) }))
    .sort((a, b) => a.attenteDe.localeCompare(b.attenteDe));
}

// --- Producteur d'envoi (CONVERSATION-PRODUCTEUR-ENVOI, conception §3 « Transaction d'envoi ») ---
// Une ligne de journal par envoi (`message:<message de la cliente>.e<id de l'envoi>`), sujet `message:<message de la cliente>` (sujetEnvoi). Seule
// exception à l'ajout seul du journal : cette ligne est RÉSERVÉE en `prevu` avant l'appel, puis passe à `envoye` (envoi parti) ou `annule` (refus sûr,
// annulation) par mise à jour. L'index unique partiel de 0045 (dossier, sujet) sur les lignes `prevu` ou `envoye` garantit qu'un seul e-mail part sur un
// même sujet ; une ligne annulée libère le sujet (l'envoi peut être repris). `conversations` ne change QUE dans la transaction qui passe l'envoi à `envoye`.
export const cleEnvoi = (messageGmail: string, envoiId: number): string => cleEvenement('message', `${messageGmail}.e${envoiId}`);
export type RefusReservation = RefusEnvoi | 'sujet_pris';

// Avant l'appel (C16), dans la transaction de `marquerPrevu` : tous les refus se décident ici, car au passage à `envoye` le message est parti.
// Rend null (réservé, ou envoi hors dossier : aucune conversation) ou le refus : conversation gelée, deux questions de suite (G11, H7), relance hors
// échéance, sujet déjà pris par un autre envoi prévu ou parti.
export async function reserverEnvoi(tx: Ecrivain, envoiId: number, le: Date): Promise<RefusReservation | null> {
  const [e] = await tx.select({ dossierId: envois.dossierId, code: envois.codeMessage, messageGmail: envois.messageGmail }).from(envois).where(eq(envois.id, envoiId));
  if (e === undefined || e.dossierId === null) return null;
  const c = await lireConversationVerrouillee(tx, e.dossierId);
  const etat = c?.etat ?? CONVERSATION_INITIALE;
  const r = apresEnvoi(etat, e.code, le); // refuse aussi une conversation gelée (conversation_gelee)
  if ('refus' in r) return r.refus;
  const evenement = cleEnvoi(e.messageGmail, envoiId);
  const sujet = sujetEnvoi(e.messageGmail, evenement);
  const [pris] = await tx.select({ id: etapesConversation.id }).from(etapesConversation)
    .where(and(eq(etapesConversation.dossierId, e.dossierId), eq(etapesConversation.sujet, sujet), ne(etapesConversation.evenement, evenement),
      isNotNull(etapesConversation.codeModele), inArray(etapesConversation.issue, ['prevu', 'envoye']))).limit(1);
  if (pris !== undefined) return 'sujet_pris';
  // Réservation : neuve, ou reprise d'une ligne annulée du même envoi (une ligne `prevu` ou `envoye` existante reste telle quelle).
  await tx.insert(etapesConversation).values({
    dossierId: e.dossierId, evenement, source: 'moteur', etapeAvant: etat.etape, etapeApres: etat.etape, codeModele: e.code, lecture: null, issue: 'prevu',
    versionMoteur: VERSION_CONVERSATION, sujet,
  }).onConflictDoUpdate({
    target: [etapesConversation.dossierId, etapesConversation.evenement], set: { issue: 'prevu', sujet },
    setWhere: sql`${etapesConversation.issue} = 'annule'`,
  });
  return null;
}

// Refus sûr ou annulation après réservation : la ligne repasse `annule`, le sujet est libre, la conversation n'a pas changé. Un envoi ambigu garde sa
// réservation (compté comme parti).
export async function libererEnvoi(tx: Ecrivain, envoiId: number): Promise<void> {
  const [e] = await tx.select({ dossierId: envois.dossierId, messageGmail: envois.messageGmail }).from(envois).where(eq(envois.id, envoiId));
  if (e === undefined || e.dossierId === null) return;
  await tx.update(etapesConversation).set({ issue: 'annule' })
    .where(and(eq(etapesConversation.dossierId, e.dossierId), eq(etapesConversation.evenement, cleEnvoi(e.messageGmail, envoiId)), eq(etapesConversation.issue, 'prevu')));
}

// Après l'appel, dans la transaction qui passe l'envoi à `envoye` (envoi direct ou réconciliation) : producteur TOTAL, qui ne refuse jamais (le message
// est parti). Idempotent : l'état ne change que si la ligne du journal passe à `envoye` maintenant (une réconciliation rejouée ne produit rien deux
// fois). Conversation gelée entre-temps : la ligne dit `envoye`, l'état reste gelé. Refus survenu entre la réservation et l'envoi : l'état reste tel quel.
export async function produireEnvoi(tx: Ecrivain, envoiId: number, le: Date): Promise<void> {
  const [e] = await tx.select({ dossierId: envois.dossierId, code: envois.codeMessage, messageGmail: envois.messageGmail }).from(envois).where(eq(envois.id, envoiId));
  if (e === undefined || e.dossierId === null) return;
  const c = await lireConversationVerrouillee(tx, e.dossierId);
  const etat = c?.etat ?? CONVERSATION_INITIALE;
  const r = etat.gelee ? null : apresEnvoi(etat, e.code, le, await lireDelais(tx));
  const apres = r === null || 'refus' in r ? etat : r.etat;
  const evenement = cleEnvoi(e.messageGmail, envoiId);
  // Ligne réservée : passe à `envoye` ; absente (envoi tenté avant ce module) : écrite `envoye`, sauf conflit de sujet (rien, jamais d'erreur).
  const maj = await tx.update(etapesConversation).set({ issue: 'envoye', etapeApres: apres.etape })
    .where(and(eq(etapesConversation.dossierId, e.dossierId), eq(etapesConversation.evenement, evenement), ne(etapesConversation.issue, 'envoye')))
    .returning({ id: etapesConversation.id });
  let neuve = maj.length === 1;
  if (!neuve) {
    const [deja] = await tx.select({ id: etapesConversation.id }).from(etapesConversation)
      .where(and(eq(etapesConversation.dossierId, e.dossierId), eq(etapesConversation.evenement, evenement))).limit(1);
    if (deja !== undefined) return; // déjà `envoye` : rien deux fois
    const ins = await tx.insert(etapesConversation).values({
      dossierId: e.dossierId, evenement, source: 'moteur', etapeAvant: etat.etape, etapeApres: apres.etape, codeModele: e.code, lecture: null, issue: 'envoye',
      versionMoteur: VERSION_CONVERSATION, sujet: sujetEnvoi(e.messageGmail, evenement),
    }).onConflictDoNothing().returning({ id: etapesConversation.id });
    neuve = ins.length === 1;
  }
  if (!neuve || apres === etat) return;
  await poserConversation(tx, e.dossierId, apres, c?.version ?? null);
}

// Ticket Futurlog créé (F1 à F5) : la réclamation est notée dans la conversation (reclamationDepuis), dans la transaction qui passe le ticket à `cree`.
export async function produireTicket(tx: Ecrivain, ticketId: number, le: Date): Promise<void> {
  const [t] = await tx.select({ dossierId: tickets.dossierId, code: tickets.codeAction, statut: tickets.statut }).from(tickets).where(eq(tickets.id, ticketId));
  if (t === undefined || t.dossierId === null || t.statut !== 'cree') return;
  const c = await lireConversationVerrouillee(tx, t.dossierId);
  const etat = c?.etat ?? CONVERSATION_INITIALE;
  if (etat.gelee || etat.reclamationDepuis !== null) return;
  const r = apresEnvoi(etat, t.code, le);
  if ('refus' in r) return;
  await poserConversation(tx, t.dossierId, r.etat, c?.version ?? null);
}

// Envoi manuel parti (message écrit par l'équipe) : une réponse humaine, la conversation existante est gelée (aucune relance ensuite) ; aucune n'est
// créée (le geste « Je m'en occupe » en crée une gelée).
export async function gelerSiConversation(tx: Ecrivain, filId: string): Promise<void> {
  const ds = await tx.select({ dossierId: dossiersFils.dossierId }).from(dossiersFils).where(eq(dossiersFils.filId, filId));
  for (const { dossierId } of ds) {
    const c = await lireConversationVerrouillee(tx, dossierId);
    if (c !== null && !c.etat.gelee) await poserConversation(tx, dossierId, geler(c.etat), c.version);
  }
}

// --- Lecture d'une réponse de la cliente (LECTURE-REPONSE-BRANCHEMENT, G14) ---
// Dans la transaction de la décision du message (store/db.ts enregistrerEtRattacher) : la ligne `message:<id Gmail>` est écrite d'abord ; l'état ne
// change que si elle est neuve (le même message relu ne change rien deux fois). Conversation gelée : journal seul. Sans conversation : rien (aucune
// conversation n'est créée par un message).
// `lire` : la lecture du message dans l'état courant (le texte reste en mémoire chez l'appelant) ; une lecture déjà faite peut être passée telle quelle.
export async function lireReponseEnBase(tx: Ecrivain, dossierId: number, m: { messageGmail: string; lire: ((etat: EtatConversation) => LectureReponse) | LectureReponse; langue: string | null; le: Date }): Promise<boolean> {
  const c = await lireConversationVerrouillee(tx, dossierId);
  if (c === null) return false;
  const lecture = typeof m.lire === 'function' ? m.lire(c.etat) : m.lire;
  const apres = c.etat.gelee ? c.etat : apresReponse(c.etat, lecture, m.le, m.langue);
  const neuve = await journaliserEtape(tx, {
    dossierId, evenement: cleEvenement('message', m.messageGmail), source: 'moteur', etapeAvant: c.etat.etape, etapeApres: apres.etape, codeModele: null,
    // Issue : gelée (journal seul), passée à l'équipe, close (remerciement ou clôture en français, G14), sinon l'échéance éventuelle est annulée.
    lecture, issue: c.etat.gelee ? 'gele' : apres.attenteDe === 'equipe' && c.etat.attenteDe !== 'equipe' ? 'equipe' : apres.etape === 'close' && c.etat.etape !== 'close' ? 'clos' : 'annule',
    versionMoteur: VERSION_CONVERSATION,
  });
  if (!neuve || apres === c.etat) return neuve;
  if (!(await poserConversation(tx, dossierId, apres, c.version))) throw new Error('conversation modifiée sous verrou');
  return true;
}

// --- Événement Futurlog (CONVERSATION-EVENEMENT-FUTURLOG) ---
// Un mail Futurlog « resolue » rattaché au dossier lève la réclamation ouverte (apresMailFuturlogResolu), à clé unique `mail_futurlog:<id>` : le même
// mail relu ne produit rien deux fois. Sans conversation ni réclamation : rien. Un autre ticket du dossier sans réponse de Futurlog : rien (le
// « resolue » d'un ticket ne lève jamais la réclamation d'un autre).
export async function mailFuturlogResolu(tx: Ecrivain, dossierId: number, mailId: number, recuLe: Date): Promise<boolean> {
  const c = await lireConversationVerrouillee(tx, dossierId);
  if (c === null || c.etat.reclamationDepuis === null) return false;
  // Un autre ticket du dossier attend encore Futurlog (même règle que G13, lue dans la transaction, le mail déjà écrit) : la réclamation reste ouverte.
  const [reste] = await tx.select({ id: tickets.id }).from(tickets).where(and(eq(tickets.dossierId, dossierId), sql.raw(ticketSansReponseSql('tickets')))).limit(1);
  if (reste !== undefined) return false;
  const apres = apresMailFuturlogResolu(c.etat, recuLe);
  if (apres === c.etat) return false;
  const neuve = await journaliserEtape(tx, {
    dossierId, evenement: cleEvenement('mail_futurlog', String(mailId)), source: 'evenement', etapeAvant: c.etat.etape, etapeApres: apres.etape, codeModele: null,
    issue: apres.attenteDe === 'equipe' && c.etat.attenteDe !== 'equipe' ? 'equipe' : 'annule', versionMoteur: VERSION_CONVERSATION,
  });
  if (!neuve) return false;
  if (!(await poserConversation(tx, dossierId, apres, c.version))) throw new Error('conversation modifiée sous verrou');
  return true;
}

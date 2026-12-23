// Conversations aux rangs 2 et suivants (lot 3, tranche 3c, migration 0044) : seul module d'accès aux tables conversations et etapes_conversation.
// Règles pures dans core/conversation.ts. Écrivains : le module d'écriture (jobs/actions.ts, par depotReel : réservation d'un envoi avant l'appel,
// production de l'état dans la transaction qui passe l'envoi à `envoye`, gel sur un envoi manuel, réclamation à la création d'un ticket), le passage
// (lecture d'une réponse de la cliente dans la transaction de sa décision, mail Futurlog « résolu »), le job d'échéance (jobs/echeances.ts, sous son
// interrupteur), le gel et le retour au service (store/reglages.ts prendreLaMain, rendreAuService) et les tests. Jamais un texte de cliente.
import { and, desc, eq, gt, inArray, isNotNull, isNull, like, lte, ne, notInArray, or, sql } from 'drizzle-orm';
import {
  CONVERSATION_INITIALE, RELANCE_DE, VERSION_CONVERSATION, apresEnvoi, apresMailFuturlogResolu, apresReponse, cleEvenement, conversationLue, DELAIS_DEFAUT,
  estCodeRelance, geler, rendreAuService as rendreEtat, sansReclamation, sujetDeSuite, sujetEnvoi,
} from '../core/conversation.ts';
import type { AttenteDe, Delais, EtatConversation, FaitsEcheance, FinAttente, LectureReponse, RefusEnvoi } from '../core/conversation.ts';
import type { CodeMessage } from '../core/route/types.ts';
import type { Db } from './db.ts';
import type { CodeDocument } from '../core/documents-ia.ts';
import { documentDeLEnvoi } from './document-redaction.ts';
import { codesValides } from './modeles.ts';
import { dossiers, dossiersFils, envois, envoisManuels, fils, parametres, tickets } from './schema.ts';
import { conversations, etapesConversation } from './schema-conversations.ts';

type Lecteur = Pick<Db, 'select'>;
type Ecrivain = Pick<Db, 'select' | 'insert' | 'update'>;

// Réglages du registre (h9/catalogue.json : relance_delai_jours_ouvres, cloture_apres_relance_jours_ouvres, fin_attente_sans_reponse), lus dans
// `parametres` ; absents ou illisibles : valeurs par défaut du registre (4, 4, « clore »). Le délai de relance se règle dans l'application par l'équipe
// (page Réglages, store/reglages.ts) ; les deux autres se règlent aussi sur la page Réglages (délai de clôture par l'équipe, fin d'attente `clore` par l'administration).
// ECHEANCE-BRANCHEMENT : interrupteur du job d'échéance dans le passage (jobs/passage.ts main) ; seul `oui` ouvre, absent ou toute autre valeur : coupé.
// Ouvert, le job ne fait partir AUCUN e-mail lui-même : une relance due est journalisée `prevu` ; sous `relance_cliente = auto` et quand le passage se
// donne (lot L4, jobs/echeances.ts), elle est aussi planifiée dans `envois`, réservée par reserverRelance et produite par produireRelance (ci-dessous).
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

// --- Faits d'une échéance (lot L4 : déplacés de jobs/echeances.ts, qui les réexporte ; lus aussi par reserverRelance, sous le verrou) ---
// Faits lus en base pour une conversation échue. `garde` : une réclamation Futurlog créée sur le dossier, ou une commande rattachée au dossier : l'état
// de la commande (payée ni livrée, ni remboursée…) n'est pas encore lu ici, donc une commande connue vaut garde (jamais de clôture sur une supposition ;
// suite GARDE-FAITS-COMMANDE). Seul un dossier sans commande ni réclamation peut être clos à la fin d'attente.
export async function faitsEcheanceEnBase(db: Lecteur, c: ConversationLue, valides: ReadonlySet<string>): Promise<FaitsEcheance> {
  const demande = c.etat.demandeLe === null ? null : new Date(c.etat.demandeLe);
  const code = c.etat.modeleAttendu === null ? undefined : RELANCE_DE[c.etat.modeleAttendu];
  const filsDuDossier = db.select({ filId: dossiersFils.filId }).from(dossiersFils).where(eq(dossiersFils.dossierId, c.dossierId));
  const [d] = await db.select({ hache: dossiers.demandeurHache, commande: dossiers.commande }).from(dossiers).where(eq(dossiers.id, c.dossierId));
  // Tous les fils du même demandeur, tous dossiers confondus (conception §4, échéance, point 2) ; demandeur inconnu : les fils du dossier.
  const memeDemandeur = d?.hache === null || d === undefined
    ? filsDuDossier
    : db.select({ filId: dossiersFils.filId }).from(dossiersFils).innerJoin(dossiers, eq(dossiers.id, dossiersFils.dossierId)).where(eq(dossiers.demandeurHache, d.hache));
  // G7 : un fil HUMAIN du même demandeur (l'équipe tient l'échange, ici ou dans un autre dossier) : aucune relance.
  const [humain] = await db.select({ id: fils.id }).from(fils).where(and(inArray(fils.id, memeDemandeur), eq(fils.etat, 'HUMAIN'))).limit(1);
  // G6 : un message après la demande sur un fil du même demandeur, QUEL QU'EN SOIT L'AUTEUR (la cliente, l'équipe dans Gmail, le service ailleurs) annule
  // la relance. Seule exception : le dernier message du service sur un fil DE CE DOSSIER, qui peut être la question elle-même (ou sa relance) ; sans
  // elle, chaque relance s'annulerait d'elle-même. Auteur inconnu : compté comme une réponse.
  const [rep] = demande === null ? [] : await db.select({ id: fils.id }).from(fils)
    .where(and(inArray(fils.id, memeDemandeur), gt(fils.dernierMessageLe, demande),
      or(sql`${fils.dernierAuteur} is distinct from 'service'`, notInArray(fils.id, filsDuDossier)))).limit(1);
  // G6-ENVOIS-LUS : un e-mail du service ou de l'équipe vers le même demandeur après la demande, parti ou en vol (planifié, prévu, ambigu), annule aussi la
  // relance, même si le fil n'est pas encore relu (fils.dernier_message_le en retard d'un passage). Lus : `envois` (réponses types) et `envois_manuels`
  // (messages de l'équipe, brouillon compris). Seules exceptions, sur ce dossier : l'envoi de la question attendue elle-même et celui de SA relance
  // (lot L4, rupture 5 : une relance partie ne compte jamais comme une réponse, sinon la fin d'attente après une relance réelle ne serait jamais lue).
  const propres = code === undefined ? [c.etat.modeleAttendu ?? ''] : [c.etat.modeleAttendu ?? '', code];
  const [auto] = demande === null ? [] : await db.select({ id: envois.id }).from(envois)
    .where(and(inArray(envois.filId, memeDemandeur), inArray(envois.statut, ['planifie', 'prevu', 'envoye', 'ambigu']), sql`coalesce(${envois.envoyeLe}, ${envois.creeLe}) > ${demande.toISOString()}::timestamptz`,
      or(and(notInArray(envois.codeMessage, propres as CodeMessage[]), sql`${documentDeLEnvoi} is distinct from ${c.etat.modeleAttendu ?? ''}`), sql`${envois.dossierId} is distinct from ${c.dossierId}::integer`))).limit(1);
  const [manuel] = demande === null ? [] : await db.select({ id: envoisManuels.id }).from(envoisManuels)
    .where(and(inArray(envoisManuels.filId, memeDemandeur), inArray(envoisManuels.statut, ['brouillon_prevu', 'planifie', 'prevu', 'envoye', 'ambigu']),
      sql`coalesce(${envoisManuels.envoyeLe}, ${envoisManuels.creeLe}) > ${demande.toISOString()}::timestamptz`)).limit(1);
  const [ticket] = await db.select({ id: tickets.id }).from(tickets).where(and(eq(tickets.dossierId, c.dossierId), eq(tickets.statut, 'cree'))).limit(1);
  return {
    reponseDepuis: rep !== undefined || auto !== undefined || manuel !== undefined,
    filHumain: humain !== undefined,
    relanceValidee: code !== undefined && valides.has(code),
    garde: ticket !== undefined || (d?.commande ?? null) !== null,
  };
}

// Dossiers en attente et leur regroupement : store/attentes.ts (ATTENTES-ONGLET-COHERENCE ; module à part, il lit closEnSql de store/dossiers.ts
// qui importe ce module).

// --- Producteur d'envoi (CONVERSATION-PRODUCTEUR-ENVOI, conception §3 « Transaction d'envoi ») ---
// Une ligne de journal par envoi (`message:<message de la cliente>.e<id de l'envoi>`), sujet `message:<message de la cliente>` (sujetEnvoi). Seule
// exception à l'ajout seul du journal : cette ligne est RÉSERVÉE en `prevu` avant l'appel, puis passe à `envoye` (envoi parti) ou `annule` (refus sûr,
// annulation) par mise à jour. L'index unique partiel de 0045 (dossier, sujet) sur les lignes `prevu` ou `envoye` garantit qu'un seul e-mail part sur un
// même sujet ; une ligne annulée libère le sujet (l'envoi peut être repris). `conversations` ne change QUE dans la transaction qui passe l'envoi à `envoye`.
export const cleEnvoi = (messageGmail: string, envoiId: number): string => cleEvenement('message', `${messageGmail}.e${envoiId}`);
export type RefusReservation = RefusEnvoi | 'sujet_pris';

// ESCALIER-REDACTION-1222 : ligne `REDACTION` (ou `REDACTION:<id>`) d'une rédaction de reprise (core/redaction.ts codeRedactionDe, PREFIXE_REPRISE ; module
// non importé ici). Rend la clé de sa simulation (`reprise-…`), sinon null.
async function versionDeRedaction(tx: Ecrivain, envoiId: number, prefixe: string): Promise<string | null> {
  // SQL brut : store/schema-redaction.ts importe core/redaction.ts (client d'IA), que ce module ne doit jamais charger (core/connaissance-isolement.test.ts).
  const [l] = await tx.select({ version: sql<string>`(select "r"."version_ombre" from "redactions" "r" where "r"."id" = ${envois.redactionId})` }).from(envois)
    .where(and(eq(envois.id, envoiId), sql`exists (select 1 from "redactions" "r" where "r"."id" = ${envois.redactionId} and "r"."version_ombre" like ${`${prefixe}%`})`)).limit(1);
  return l?.version ?? null;
}
const redactionDeReprise = (tx: Ecrivain, envoiId: number): Promise<string | null> => versionDeRedaction(tx, envoiId, 'reprise-');
const PREFIXE_LIVRAISON = 'livraison-'; // core/redaction.ts, non importé ici
const estCodeRedaction = (code: string): boolean => code === 'REDACTION' || code.startsWith('REDACTION:');
// Code écrit dans `etapes_conversation` (CHECK etapes_conversation_modele) : `REDACTION` pour toute rédaction, reprise comprise.
const codeEtape = (code: string): string => (estCodeRedaction(code) ? 'REDACTION' : code);
// DOCUMENTS-IA-1223 : une réponse de l'IA à laquelle le code a joint un document vaut la question de T7 ou de T4 : même attente, même relance unique.
const codeDeLEtat = (e: { code: string; document: CodeDocument | null }): string => (estCodeRedaction(e.code) ? e.document ?? e.code : e.code);
// Attestation revenue incomplète (clé `complement-…`, une par conversation, store/complement-document.ts) : la réponse de la cliente a rendu la main à l'équipe ; cette
// seule nouvelle demande repart d'une conversation sans attente (sinon `deux_questions`). Gelée : inchangée, donc refusée.
const PREFIXE_COMPLEMENT = 'complement-'; // core/redaction.ts, non importé ici
async function avantComplement(tx: Ecrivain, envoiId: number, code: string, etat: EtatConversation): Promise<EtatConversation> {
  if (etat.gelee || etat.attenteDe !== 'equipe' || !estCodeRedaction(code) || (await versionDeRedaction(tx, envoiId, PREFIXE_COMPLEMENT)) === null) return etat;
  return { ...etat, etape: 'initiale', attenteDe: 'aucune', modeleAttendu: null, demandeLe: null, echeanceLe: null, relances: 0 };
}
// SUITE-FUTURLOG-1222 : la suite d'une réponse de Futurlog (clé `reprise-futurlog-<id du mail>`) prend le sujet `mail_futurlog:<id du mail>` : la cliente
// a déjà eu une réponse à son dernier message, l'événement nouveau est la réponse du logisticien (une seule suite par e-mail de Futurlog).
const PREFIXE_SUITE_FUTURLOG = 'reprise-futurlog-';

// Avant l'appel (C16), dans la transaction de `marquerPrevu` : tous les refus se décident ici, car au passage à `envoye` le message est parti.
// Rend null (réservé, ou envoi hors dossier : aucune conversation) ou le refus : conversation gelée, deux questions de suite (G11, H7), relance hors
// échéance, sujet déjà pris par un autre envoi prévu ou parti.
// `suite` (D10, H12 b) : e-mail de suite d'un geste (jobs/actions.ts traiterGestes), avec la clé de son événement. Si le sujet du message est déjà pris,
// le sujet devient la clé de l'événement SEULEMENT quand le dernier e-mail parti du dossier l'annonçait (core/conversation.ts sujetDeSuite) ; sinon
// `sujet_pris`, comme sans suite. Absent : la règle d'avant, inchangée.
export async function reserverEnvoi(tx: Ecrivain, envoiId: number, le: Date, suite?: { evenement: string }): Promise<RefusReservation | null> {
  const [e] = await tx.select({ dossierId: envois.dossierId, code: envois.codeMessage, messageGmail: envois.messageGmail, document: documentDeLEnvoi }).from(envois).where(eq(envois.id, envoiId));
  // Lot L4 (D-C6) : une relance (T24, T27…) ne part que par son échéance ; sans dossier, elle n'a pas de conversation qui la justifie : refusée.
  if (e !== undefined && estCodeRelance(e.code)) return e.dossierId === null ? 'relance_hors_echeance' : reserverRelance(tx, e.dossierId, e.code, le);
  if (e === undefined || e.dossierId === null) return null;
  const c = await lireConversationVerrouillee(tx, e.dossierId);
  // ESCALIER-REDACTION-1222 (Brow.X, 2026-12-22) : une rédaction de reprise (clé `reprise-…`, fil repris par l'équipe où la cliente attend une réponse)
  // passe le gel de la conversation ; l'état reste gelé (produireEnvoi n'y change rien), aucune relance ne suivra.
  const reprise = estCodeRedaction(e.code as string) ? await redactionDeReprise(tx, envoiId) : null;
  const gelee = c?.etat.gelee === true && reprise !== null ? { ...c!.etat, gelee: false } : null;
  const etat = gelee ?? c?.etat ?? CONVERSATION_INITIALE;
  const r = apresEnvoi(await avantComplement(tx, envoiId, e.code, etat), codeDeLEtat(e), le); // refuse aussi une conversation gelée (conversation_gelee)
  if ('refus' in r) return r.refus;
  const evenement = cleEnvoi(e.messageGmail, envoiId);
  const prisSur = async (sujet: string) => (await tx.select({ id: etapesConversation.id }).from(etapesConversation)
    .where(and(eq(etapesConversation.dossierId, e.dossierId!), eq(etapesConversation.sujet, sujet), ne(etapesConversation.evenement, evenement),
      isNotNull(etapesConversation.codeModele), inArray(etapesConversation.issue, ['prevu', 'envoye']))).limit(1))[0];
  // LIVRAISON-APRES-REPONSE-1222 : l'annonce de livraison (clé `livraison-<id de l'envoi suivi>`) suit une réponse déjà partie au même message : l'événement
  // nouveau est la livraison, une seule annonce par réponse suivie. Elle ne passe pas le gel (ce n'est pas une reprise).
  const livraison = reprise === null && estCodeRedaction(e.code as string) ? await versionDeRedaction(tx, envoiId, PREFIXE_LIVRAISON) : null;
  let sujet = livraison !== null ? cleEvenement('message', livraison) : reprise?.startsWith(PREFIXE_SUITE_FUTURLOG) === true ? cleEvenement('mail_futurlog', reprise.slice(PREFIXE_SUITE_FUTURLOG.length)) : sujetEnvoi(e.messageGmail, evenement);
  let pris = await prisSur(sujet);
  if (pris !== undefined && suite !== undefined) {
    const [precedent] = await tx.select({ code: etapesConversation.codeModele }).from(etapesConversation)
      .where(and(eq(etapesConversation.dossierId, e.dossierId), ne(etapesConversation.evenement, evenement), isNotNull(etapesConversation.codeModele),
        eq(etapesConversation.issue, 'envoye'))).orderBy(desc(etapesConversation.id)).limit(1);
    const annonce = sujetDeSuite(precedent?.code ?? null, suite.evenement);
    if (annonce !== null) {
      sujet = annonce;
      pris = await prisSur(sujet);
    }
  }
  if (pris !== undefined) return 'sujet_pris';
  // Réservation : neuve, ou reprise d'une ligne annulée du même envoi (une ligne `prevu` ou `envoye` existante reste telle quelle).
  await tx.insert(etapesConversation).values({
    dossierId: e.dossierId, evenement, source: 'moteur', etapeAvant: etat.etape, etapeApres: etat.etape, codeModele: codeEtape(e.code), lecture: null, issue: 'prevu',
    versionMoteur: VERSION_CONVERSATION, sujet,
  }).onConflictDoUpdate({
    target: [etapesConversation.dossierId, etapesConversation.evenement], set: { issue: 'prevu', sujet },
    setWhere: sql`${etapesConversation.issue} = 'annule'`,
  });
  return null;
}

// Lot L4 (D-C6, défaut 2 de la revue du plan conversation) : réservation d'une relance planifiée par le job d'échéance (jobs/echeances.ts), juste avant
// l'appel, conversation verrouillée. Les faits de l'échéance sont REJOUÉS ici (G6 : aucune réponse ni envoi depuis la demande, G7 : aucun fil HUMAIN,
// H8 : texte de la relance validé), car la relance a été planifiée à un passage et part à un autre. Acceptée seulement si : conversation non gelée qui
// attend la cliente, aucune relance déjà comptée, échéance passée, relance prévue de la question attendue, ligne `echeance:<échéance>` encore `prevu`
// avec ce code, et aucune suite `<clé>:fin` (l'équipe a déjà repris). Aucune insertion : la ligne d'échéance tient la réservation (son sujet est unique,
// index de 0045). Tout refus laisse la ligne `prevu` : l'équipe reprend à la seconde échéance (finApresRelanceSimulee), jamais un second essai.
export async function reserverRelance(tx: Ecrivain, dossierId: number, code: string, le: Date): Promise<RefusReservation | null> {
  const c = await lireConversationVerrouillee(tx, dossierId);
  if (c === null) return 'relance_hors_echeance';
  if (c.etat.gelee) return 'conversation_gelee';
  const e = c.etat;
  if (e.attenteDe !== 'cliente' || e.relances !== 0 || e.echeanceLe === null || Date.parse(e.echeanceLe) > le.getTime() || e.modeleAttendu === null
    || RELANCE_DE[e.modeleAttendu] !== code) return 'relance_hors_echeance';
  const cle = cleEvenement('echeance', e.echeanceLe);
  const [prevue] = await tx.select({ id: etapesConversation.id }).from(etapesConversation)
    .where(and(eq(etapesConversation.dossierId, dossierId), eq(etapesConversation.evenement, cle), eq(etapesConversation.issue, 'prevu'), eq(etapesConversation.codeModele, code))).limit(1);
  if (prevue === undefined) return 'relance_hors_echeance';
  const [fin] = await tx.select({ id: etapesConversation.id }).from(etapesConversation)
    .where(and(eq(etapesConversation.dossierId, dossierId), eq(etapesConversation.evenement, cleEvenement('echeance', `${e.echeanceLe}:fin`)))).limit(1);
  if (fin !== undefined) return 'relance_hors_echeance';
  const f = await faitsEcheanceEnBase(tx, c, await codesValides(tx));
  if (f.reponseDepuis || f.filHumain || !f.relanceValidee) return 'relance_hors_echeance';
  return null;
}

// Refus sûr ou annulation après réservation : la ligne repasse `annule`, le sujet est libre, la conversation n'a pas changé. Un envoi ambigu garde sa
// réservation (compté comme parti).
export async function libererEnvoi(tx: Ecrivain, envoiId: number): Promise<void> {
  const [e] = await tx.select({ dossierId: envois.dossierId, code: envois.codeMessage, messageGmail: envois.messageGmail }).from(envois).where(eq(envois.id, envoiId));
  // Relance (lot L4) : sa ligne d'échéance reste `prevu` (jamais libérée : aucun second essai, l'équipe reprend à la seconde échéance).
  if (e === undefined || e.dossierId === null || estCodeRelance(e.code)) return;
  await tx.update(etapesConversation).set({ issue: 'annule' })
    .where(and(eq(etapesConversation.dossierId, e.dossierId), eq(etapesConversation.evenement, cleEnvoi(e.messageGmail, envoiId)), eq(etapesConversation.issue, 'prevu')));
}

// Après l'appel, dans la transaction qui passe l'envoi à `envoye` (envoi direct ou réconciliation) : producteur TOTAL, qui ne refuse jamais (le message
// est parti). Idempotent : l'état ne change que si la ligne du journal passe à `envoye` maintenant (une réconciliation rejouée ne produit rien deux
// fois). Conversation gelée entre-temps : la ligne dit `envoye`, l'état reste gelé. Refus survenu entre la réservation et l'envoi : l'état reste tel quel.
export async function produireEnvoi(tx: Ecrivain, envoiId: number, le: Date): Promise<void> {
  const [e] = await tx.select({ dossierId: envois.dossierId, code: envois.codeMessage, messageGmail: envois.messageGmail, commande: envois.commande, document: documentDeLEnvoi }).from(envois).where(eq(envois.id, envoiId));
  if (e === undefined || e.dossierId === null) return;
  if (estCodeRelance(e.code)) return produireRelance(tx, e.dossierId, e.code, le);
  // DOCUMENTS-IA-1223 : une réponse de l'IA part sur une exception, sans n° retenu ; le document demandé porte la commande de l'envoi, que la pièce au retour, la relance
  // et la fin d'attente lisent sur le dossier, comme après T7 ou T4. Jamais remplacée si le dossier en a déjà une.
  if (e.document !== null && e.commande !== null) await tx.update(dossiers).set({ commande: e.commande }).where(and(eq(dossiers.id, e.dossierId), isNull(dossiers.commande)));
  const c = await lireConversationVerrouillee(tx, e.dossierId);
  const etat = c?.etat ?? CONVERSATION_INITIALE;
  const delais = await lireDelais(tx);
  const depart = await avantComplement(tx, envoiId, e.code, etat);
  const apresDe = (base: EtatConversation): EtatConversation => {
    const r = base.gelee ? null : apresEnvoi(base === etat ? depart : base, codeDeLEtat(e), le, delais);
    return r === null || 'refus' in r ? base : r.etat;
  };
  let apres = apresDe(etat);
  const evenement = cleEnvoi(e.messageGmail, envoiId);
  // Ligne réservée : passe à `envoye` ; absente (envoi tenté avant ce module) : écrite `envoye`, sauf conflit de sujet (rien, jamais d'erreur).
  const maj = await tx.update(etapesConversation).set({ issue: 'envoye', etapeApres: apres.etape })
    .where(and(eq(etapesConversation.dossierId, e.dossierId), eq(etapesConversation.evenement, evenement), ne(etapesConversation.issue, 'envoye')))
    .returning({ id: etapesConversation.id });
  let ligne = maj[0]?.id;
  if (ligne === undefined) {
    const [deja] = await tx.select({ id: etapesConversation.id }).from(etapesConversation)
      .where(and(eq(etapesConversation.dossierId, e.dossierId), eq(etapesConversation.evenement, evenement))).limit(1);
    if (deja !== undefined) return; // déjà `envoye` : rien deux fois
    const ins = await tx.insert(etapesConversation).values({
      dossierId: e.dossierId, evenement, source: 'moteur', etapeAvant: etat.etape, etapeApres: apres.etape, codeModele: codeEtape(e.code), lecture: null, issue: 'envoye',
      versionMoteur: VERSION_CONVERSATION, sujet: sujetEnvoi(e.messageGmail, evenement),
    }).onConflictDoNothing().returning({ id: etapesConversation.id });
    ligne = ins[0]?.id;
  }
  if (ligne === undefined) return;
  // Lot B (h12/auto-futurlog.md D-F2 b) : T48 vient de partir (la ligne vient de passer à `envoye`, jamais à la réservation : un envoi annulé ne lève
  // rien) : le renvoi règle les réclamations F1, F2 et F3 `cree` de SA commande (celle du geste, `envois.commande` ; absente : aucune), `renvoi_expedie`.
  // Une réclamation d'une autre commande du dossier reste ouverte (sens sûr). La réclamation de la conversation tombe si plus aucun ticket du dossier
  // n'attend Futurlog (garde `reste`) ; gelée, l'état reste tel quel. Aucun appel à Futurlog.
  if (String(e.code) === CODE_RENVOI_EXPEDIE) { // code nouveau (CODES_NOUVEAUX), hors du type CodeMessage du routeur
    const ouverts = await tx.select({ id: tickets.id }).from(tickets)
      .where(and(eq(tickets.dossierId, e.dossierId), eq(tickets.commande, e.commande ?? ''), eq(tickets.statut, 'cree'), inArray(tickets.codeAction, ['F1', 'F2', 'F3'])));
    const { reste } = await leverTickets(tx, { dossierId: e.dossierId, ids: ouverts.map((t) => t.id), detail: 'renvoi_expedie', le });
    if (!reste && !etat.gelee) {
      apres = apresDe(sansReclamation(etat));
      await tx.update(etapesConversation).set({ etapeApres: apres.etape }).where(eq(etapesConversation.id, ligne));
    }
  }
  if (apres === etat) return;
  await poserConversation(tx, e.dossierId, apres, c?.version ?? null);
}
const CODE_RENVOI_EXPEDIE = 'T48';

// Lot L4 (D-C6) : relance partie. Sa ligne d'échéance (`echeance:<X>`, la plus récente encore `prevu` avec ce code) passe à `envoye`, même si l'équipe a
// repris entre-temps (le journal dit ce qui est parti). L'état d'après relance (relance comptée, seconde échéance à `cloture` jours ouvrés de l'envoi)
// n'est écrit que si la ligne vient de passer à `envoye` ET que la conversation attend encore cette échéance-là (échéance égale à X : ni gelée, ni
// répondue, ni rendue à l'équipe, ni déjà relancée, car tous ces états effacent ou déplacent l'échéance). Sinon, journal seul : jamais une erreur
// (le message est parti), jamais le CHECK conversations_echeance_cliente forcé.
async function produireRelance(tx: Ecrivain, dossierId: number, code: string, le: Date): Promise<void> {
  const c = await lireConversationVerrouillee(tx, dossierId);
  const [ligne] = await tx.select({ id: etapesConversation.id, evenement: etapesConversation.evenement }).from(etapesConversation)
    .where(and(eq(etapesConversation.dossierId, dossierId), eq(etapesConversation.issue, 'prevu'), eq(etapesConversation.codeModele, code),
      eq(etapesConversation.source, 'echeance'), like(etapesConversation.evenement, 'echeance:%'))).orderBy(desc(etapesConversation.id)).limit(1);
  if (ligne === undefined) return;
  const maj = await tx.update(etapesConversation).set({ issue: 'envoye' })
    .where(and(eq(etapesConversation.id, ligne.id), eq(etapesConversation.issue, 'prevu'))).returning({ id: etapesConversation.id });
  if (maj.length !== 1 || c === null || c.etat.echeanceLe === null || ligne.evenement !== cleEvenement('echeance', c.etat.echeanceLe)) return;
  const r = apresEnvoi(c.etat, code, le, await lireDelais(tx), true);
  if ('refus' in r) return;
  if (!(await poserConversation(tx, dossierId, r.etat, c.version))) throw new Error('conversation modifiée sous verrou');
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
// `reprise` (D-C2, lot L4) : vrai seulement si le passage a lu core/conversation.ts repriseDuNumero sur l'état d'avant le routage ; transmis à apresReponse.
export async function lireReponseEnBase(tx: Ecrivain, dossierId: number, m: { messageGmail: string; lire: ((etat: EtatConversation) => LectureReponse) | LectureReponse; langue: string | null; le: Date; reprise?: boolean }): Promise<boolean> {
  const c = await lireConversationVerrouillee(tx, dossierId);
  if (c === null) return false;
  const lecture = typeof m.lire === 'function' ? m.lire(c.etat) : m.lire;
  const apres = c.etat.gelee ? c.etat : apresReponse(c.etat, lecture, m.le, m.langue, m.reprise === true);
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
// Lot A2 (défaut 8) : le mail neuf pose aussi la date d'inactivité du dossier à sa réception, toujours (le ticket ne compte plus comme ouvert dès ce
// mail, même sans conversation) : la clôture part de la réponse de Futurlog, jamais d'avant.
export async function mailFuturlogResolu(tx: Ecrivain, dossierId: number, mailId: number, recuLe: Date): Promise<boolean> {
  await tx.update(dossiers).set({ majLe: sql`greatest(${dossiers.majLe}, ${recuLe.toISOString()}::timestamptz)` }).where(eq(dossiers.id, dossierId));
  const c = await lireConversationVerrouillee(tx, dossierId);
  if (c === null || c.etat.reclamationDepuis === null) return false;
  // Un autre ticket du dossier attend encore Futurlog (même règle que G13, lue dans la transaction, le mail déjà écrit) : la réclamation reste ouverte.
  if (await resteUnTicketOuvert(tx, dossierId)) return false;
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

// Un ticket du dossier attend encore Futurlog (même règle que G13, lue dans la transaction appelante) : la réclamation de la conversation reste ouverte.
async function resteUnTicketOuvert(tx: Lecteur, dossierId: number): Promise<boolean> {
  const [reste] = await tx.select({ id: tickets.id }).from(tickets).where(and(eq(tickets.dossierId, dossierId), sql.raw(ticketSansReponseSql('tickets')))).limit(1);
  return reste !== undefined;
}

// Fonction de levée unique (lot A2, h12/auto-futurlog.md D-F2 ; appelants : le clic « Réclamation réglée », puis la levée par l'état et T48, lot B).
// Seuls des tickets `cree` de CE dossier passent à `leve`, avec leur cause (`detail`) et l'instant ; un ticket levé ne compte plus comme réclamation
// ouverte (ticketSansReponseSql ne lit que `cree`, `prevu`, `ambigu`). La date d'inactivité du dossier (maj_le, lue par requeteCloreInactifs) part de
// la levée, jamais d'avant (défaut 8 : un F1 de plus de 30 jours ne se clôt pas au passage de sa levée). Aucun appel à Futurlog, aucun e-mail.
// `annulation_faite` : lot V5, ticket F6 d'un geste d'annulation fait ; `annulation_trop_tard` : revue de la vague 4, Futurlog a répondu « trop tard » (T13 ou exception du geste) ; `adresse_faite` et `adresse_trop_tard` : V5-F7-NON-LEVE, ticket F7 d'un geste d'adresse conclu (T58 planifiée, ou Futurlog a répondu « trop tard ») ; `adresse_sans_objet` : F7-SANS-OBJET-NON-LEVE, geste d'adresse conclu sans objet (écart relu, « Je reprends la main »).
export const DETAILS_LEVEE = ['colis_livre', 'renvoi_expedie', 'annulation_faite', 'annulation_trop_tard', 'adresse_faite', 'adresse_trop_tard', 'adresse_sans_objet', 'annulation_sans_objet', 'constat_equipe'] as const;
export type DetailLevee = (typeof DETAILS_LEVEE)[number];
export async function leverTickets(tx: Ecrivain, d: { dossierId: number; ids: readonly number[]; detail: DetailLevee; le: Date }): Promise<{ leves: number[]; reste: boolean }> {
  const leves = d.ids.length === 0 ? [] : (await tx.update(tickets).set({ statut: 'leve', detail: d.detail, resultatLe: d.le })
    .where(and(inArray(tickets.id, [...d.ids]), eq(tickets.dossierId, d.dossierId), eq(tickets.statut, 'cree'))).returning({ id: tickets.id })).map((t) => t.id);
  if (leves.length > 0) await tx.update(dossiers).set({ majLe: sql`greatest(${dossiers.majLe}, ${d.le.toISOString()}::timestamptz)` }).where(eq(dossiers.id, d.dossierId));
  return { leves, reste: await resteUnTicketOuvert(tx, d.dossierId) };
}

// Lève les tickets, puis la réclamation de la conversation si plus aucun ticket du dossier n'attend Futurlog (garde `reste`, défaut 9 : la levée d'un
// ticket ne lève jamais la réclamation d'un autre). Conversation lue sous verrou ; aucune ligne d'étape (rien n'est parti, comme le gel).
export async function leverReclamation(tx: Ecrivain, d: { dossierId: number; ids: readonly number[]; detail: DetailLevee; le: Date }): Promise<number[]> {
  const { leves, reste } = await leverTickets(tx, d);
  if (leves.length === 0 || reste) return leves;
  const c = await lireConversationVerrouillee(tx, d.dossierId);
  if (c === null || c.etat.reclamationDepuis === null) return leves;
  if (!(await poserConversation(tx, d.dossierId, sansReclamation(c.etat), c.version))) throw new Error('conversation modifiée sous verrou');
  return leves;
}

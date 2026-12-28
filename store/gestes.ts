// Fiches de geste de H12 b (migration 0052) : seul module d'accès à la table `gestes`. Règles pures et listes fermées : core/gestes.ts.
// Écrivains : le service qui prépare (jobs/actions.ts, fiche réelle ; jobs/ombre-humain.ts, fiche SIMULÉE : lots D et E), les clics de l'équipe
// (application, lot F : confirmer, refuser, « Plus lieu d'être ») et les tests. Aucun de ces écrivains n'appelle Shopify ni Futurlog : seul l'exécuteur le
// fait, après relecture (core/gestes.ts gestePermis), au passage lancé par le clic.
// Idempotence (modèle store/remboursements.ts) : création par `on conflict do nothing` (un geste par commande et type, un ouvert par commande et un par
// dossier, simulés à part) ; chaque clic est une mise à jour conditionnelle sur l'état attendu : un double clic ou deux personnes n'écrivent qu'une fois,
// la seconde lit qui l'a fait.
import { and, asc, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { CONSTATS_CLIC, ETAPES_REPRENABLES, ETATS_OUVERTS_GESTE, conclureRenvoi, etapeInitiale, leveeDuGesteConclu, plafondsPermis } from '../core/gestes.ts';
import type { ConstatGeste, ConstatRenvoi, EtapeGeste, EtatGeste, LigneRenvoi, PlafondsGeste, PositionFiche, TypeGeste, VoieGeste } from '../core/gestes.ts';
import { CLES_GESTES, CLE_RENVOI_APRES_PERTE, positionDeValeur, renvoiApresPerteDeValeur } from '../core/gestes-positions.ts';
import type { MOTIFS_ATTENTE } from '../core/gestes.ts';
type MotifAttente = (typeof MOTIFS_ATTENTE)[number];
import type { Db } from './db.ts';
import { gestes } from './schema-gestes.ts';
import { decisions, dossiers, fils, intentionsAction, tickets } from './schema.ts';
import { leverReclamation, lireConversation } from './conversations.ts';
import type { DetailLevee } from './conversations.ts';
import { etatFilVerrouille, requeteParametre, requeteReserverTicket } from './db.ts';
import { PREFIXES_EXECUTEUR } from './tableau.ts';
import { brouillonDeLaCommande } from './brouillons-renvoi.ts';
import { commandeCiteeParLaDemande } from './commande-citee.ts';
import { etatsFuturlogDe } from './etats-futurlog.ts';

type Lecteur = Pick<Db, 'select'>;
type Ecrivain = Pick<Db, 'select' | 'insert' | 'update'>;

// F7-REGLABLE-GESTE-OUVERT (corrections de la vague 5) : un ticket F7 dont le geste d'adresse RÉEL de la même commande et du même dossier n'est pas conclu
// (ETATS_OUVERTS_GESTE : à confirmer, confirmé, en attente de Futurlog, ambigu). Ce F7 se lève avec l'issue du geste (jobs/actions.ts) : « Réclamation réglée »
// le refuse (store/suivi-reclamation.ts) et la page le cache, sinon le dossier se clorait à J+31 pendant que le geste attend Futurlog. Lu sur la ligne "tickets".
// Corrections de la vague 6 : même garde pour le F6 et le geste d'annulation (F6 réglable une fois l'annulation conclue). Un geste d'un autre type ne retient pas.
// Vague 7 (F2-REGLABLE-RENVOI-EN-COURS, décision par délégation, à vérifier par Simon) : même garde pour le F2 et le renvoi réel de la même commande (type `renvoi`).
// Renvoi `fait` (expédié) : T48 planifiée ; T48 partie lève les F1, F2 et F3 `cree` de la commande (store/conversations.ts, `renvoi_expedie`). leveeDuGesteConclu ne lève rien
// pour un renvoi : dans les autres issues (sans objet, échec, refusé), ou tant que T48 n'est pas partie, le F2 reste `cree` et se règle par le clic.
export const gesteDuTicketEnCoursSql = sql<boolean>`("tickets"."code_action" in ('F2', 'F6', 'F7') and exists (select 1 from "gestes" "gad" where "gad"."dossier_id" = "tickets"."dossier_id"
  and "gad"."commande" = "tickets"."commande" and "gad"."type" = (case "tickets"."code_action" when 'F2' then 'renvoi' when 'F6' then 'annulation' else 'adresse' end) and not "gad"."simule"
  and "gad"."etat" in (${sql.raw(ETATS_OUVERTS_GESTE.map((e) => `'${e}'`).join(', '))})))`;

export interface NouveauGeste {
  dossierId: number;
  decisionId: number;
  filId: string;
  messageGmail: string;
  commande: string;
  type: TypeGeste;
  voie: VoieGeste;
  position: PositionFiche; // `ombre` : fiche simulée (aucun effet dehors, jamais un clic)
  lignes?: readonly LigneRenvoi[]; // renvoi seulement
  empreinteAdresse?: string | null; // adresse seulement : HMAC de l'adresse Shopify lue à la préparation
  paysGarde?: string | null; // adresse seulement : pays de livraison lu à la préparation (ISO, deux lettres)
  motifAttente?: MotifAttente | null; // H13 : pourquoi une fiche demandée en automatique attend un clic (plafond vide ou atteint)
  prepare?: { par: string; le: Date }; // renvoi réel (migration 0054) : la personne qui a dit « Futurlog reconnaît l'erreur » (ou « confirme la perte »)
  detail?: string; // RENVOI-PROPOSE-1219 : fiche simulée seulement, d'où vient la proposition (code court, CHECK gestes_detail)
}
export type IssueCreation = { issue: 'creee' | 'existe'; id: number };

// Création idempotente ; la première étape vient de la voie (core/gestes.ts etapeInitiale, qui lève sur une voie hors geste) ; `simule` vient de la
// position (CHECK gestes_simule_position). Rend l'id du geste créé, ou de celui qui tient la place (même commande et type, ou geste ouvert de la
// commande ou du dossier).
export async function creerGeste(db: Ecrivain, g: NouveauGeste): Promise<IssueCreation> {
  const simule = g.position === 'ombre';
  const neuf = await db.insert(gestes).values({
    dossierId: g.dossierId, decisionId: g.decisionId, filId: g.filId, messageGmail: g.messageGmail, commande: g.commande, type: g.type, voie: g.voie,
    simule, position: g.position, etape: etapeInitiale(g.type, g.voie), lignes: g.lignes === undefined ? null : g.lignes.map((l) => ({ sku: l.sku, quantite: l.quantite })),
    empreinteAdresse: g.empreinteAdresse ?? null, paysGarde: g.paysGarde ?? null, motifAttente: g.motifAttente ?? null,
    preparePar: g.prepare?.par ?? null, prepareLe: g.prepare?.le ?? null,
    ...(g.detail !== undefined && simule ? { detail: g.detail } : {}),
    // H13 : une fiche automatique naît confirmée sans clic (CHECK gestes_traces : position `auto`) ; jamais une fiche simulée.
    ...(g.position === 'auto' ? { etat: 'confirme' } : {}),
  }).onConflictDoNothing().returning({ id: gestes.id });
  if (neuf[0] !== undefined) return { issue: 'creee', id: neuf[0].id };
  const tenu = await db.select({ id: gestes.id }).from(gestes)
    .where(and(eq(gestes.simule, simule), sql`((${gestes.commande} = ${g.commande} and ${gestes.type} = ${g.type})
      or ((${gestes.commande} = ${g.commande} or ${gestes.dossierId} = ${g.dossierId}) and ${gestes.etat} in ('a_confirmer', 'confirme', 'attente_futurlog', 'ambigu')))`))
    .orderBy(asc(gestes.id)).limit(1);
  if (tenu[0] === undefined) throw new Error('geste : conflit sans geste relu');
  return { issue: 'existe', id: tenu[0].id };
}

export interface GesteLu {
  id: number;
  dossierId: number;
  decisionId: number;
  filId: string;
  messageGmail: string;
  commande: string;
  type: TypeGeste;
  simule: boolean;
  voie: VoieGeste;
  etat: EtatGeste;
  etape: EtapeGeste | null;
  lignes: LigneRenvoi[] | null;
  empreinteAdresse: string | null;
  paysGarde: string | null;
  position: PositionFiche;
  confirmePar: string | null;
  confirmeLe: Date | null;
  refusePar: string | null;
  refuseLe: Date | null;
  motifRefus: string | null;
  sansObjetPar: string | null;
  sansObjetLe: Date | null;
  constat: string | null;
  constatPar: string | null;
  constatLe: Date | null;
  ticketId: number | null;
  commandeRenvoi: string | null;
  detail: string | null;
  valeurCentimes: number | null; // renvoi : valeur relue juste avant l'appel (0054)
  preparePar: string | null;
  prepareLe: Date | null;
  creeLe: Date;
  faitLe: Date | null;
  // Revue de la vague 4 : T13 du geste d'annulation « trop tard » (ligne `envois` de la décision du geste, code T13) ; la fiche ne dit plus « la demande vous
  // revient » quand la cliente a reçu, ou va recevoir seule, « commande trop avancée ». Absente (lectures d'avant) : null.
  reponseT13?: 'planifiee' | 'envoyee' | null;
}
const colonnes = {
  id: gestes.id, dossierId: gestes.dossierId, decisionId: gestes.decisionId, filId: gestes.filId, messageGmail: gestes.messageGmail, commande: gestes.commande,
  type: gestes.type, simule: gestes.simule, voie: gestes.voie, etat: gestes.etat, etape: gestes.etape, lignes: gestes.lignes, empreinteAdresse: gestes.empreinteAdresse,
  paysGarde: gestes.paysGarde, position: gestes.position, confirmePar: gestes.confirmePar, confirmeLe: gestes.confirmeLe, refusePar: gestes.refusePar, refuseLe: gestes.refuseLe,
  motifRefus: gestes.motifRefus, sansObjetPar: gestes.sansObjetPar, sansObjetLe: gestes.sansObjetLe, constat: gestes.constat, constatPar: gestes.constatPar,
  constatLe: gestes.constatLe, ticketId: gestes.ticketId,
  commandeRenvoi: gestes.commandeRenvoi, detail: gestes.detail, valeurCentimes: gestes.valeurCentimes, preparePar: gestes.preparePar, prepareLe: gestes.prepareLe,
  creeLe: gestes.creeLe, faitLe: gestes.faitLe,
  reponseT13: sql<'planifiee' | 'envoyee' | null>`(select case when e.statut = 'envoye' then 'envoyee' when e.statut in ('planifie', 'prevu') then 'planifiee' end
    from envois e where e.fil_id = "gestes"."fil_id" and e.decision_id = "gestes"."decision_id" and e.code_message = 'T13' limit 1)`, // colonnes qualifiées : non qualifiées, elles liraient e.*
};
const lu = (r: Record<string, unknown>): GesteLu => r as unknown as GesteLu;

export async function lireGeste(db: Lecteur, id: number): Promise<GesteLu | null> {
  const r = await db.select(colonnes).from(gestes).where(eq(gestes.id, id)).limit(1);
  return r[0] === undefined ? null : lu(r[0]);
}
export async function gestesDuDossier(db: Lecteur, dossierId: number): Promise<GesteLu[]> {
  return (await db.select(colonnes).from(gestes).where(eq(gestes.dossierId, dossierId)).orderBy(desc(gestes.id))).map(lu);
}
// Liste « Actions à confirmer » : gestes réels ouverts, les plus anciens d'abord ; gestes d'essai (simulés, `a_confirmer` à vie) : les ESSAIS_MAX plus récents.
export const ESSAIS_MAX = 30;
export async function gestesOuverts(db: Lecteur, simule: boolean): Promise<GesteLu[]> {
  const q = db.select(colonnes).from(gestes).where(and(eq(gestes.simule, simule), inArray(gestes.etat, [...ETATS_OUVERTS_GESTE])));
  if (simule) return (await q.orderBy(desc(gestes.creeLe), desc(gestes.id)).limit(ESSAIS_MAX)).map(lu);
  return (await q.orderBy(asc(gestes.creeLe), asc(gestes.id))).map(lu);
}

// --- Clics de l'équipe ---
export type RefusClic =
  | { code: 'introuvable' }
  | { code: 'simule' }
  | { code: 'auteur' }
  | { code: 'motif' }
  | { code: 'constat' }
  | { code: 'deja'; etat: EtatGeste; par: string | null; le: Date | null };
export type IssueClic = { ok: true; geste: GesteLu } | ({ ok: false } & RefusClic);

const auteurValide = (a: string): boolean => a.length >= 1 && a.length <= 200;
export function motifRefusGeste(brut: string): string | null {
  const m = brut.trim();
  return m.length >= 3 && m.length <= 500 ? m : null;
}

async function refusDe(db: Lecteur, id: number): Promise<IssueClic> {
  const g = await lireGeste(db, id);
  if (g === null) return { ok: false, code: 'introuvable' };
  if (g.simule) return { ok: false, code: 'simule' };
  const [par, le] = g.etat === 'refuse' ? [g.refusePar, g.refuseLe] : g.etat === 'sans_objet' ? [g.sansObjetPar, g.sansObjetLe] : [g.confirmePar, g.confirmeLe];
  return { ok: false, code: 'deja', etat: g.etat, par, le };
}

// « Annuler la commande » / « C'est fait dans Shopify » / « Créer le renvoi » : a_confirmer → confirme. Rien n'est appelé ici ; l'exécuteur relit tout.
// H13 (correction 16) : une fiche née en automatique (`confirme`, sans clic) que la position ramène à « confirmé » reçoit aussi le clic : il pose
// l'auteur et l'heure, rien d'autre ; un geste déjà commencé (étape avancée, ticket, constat) ne se confirme plus.
export async function confirmerGeste(db: Ecrivain, id: number, auteur: string, maintenant: Date = new Date()): Promise<IssueClic> {
  if (!auteurValide(auteur)) return { ok: false, code: 'auteur' };
  const sansClic = and(eq(gestes.etat, 'confirme'), isNull(gestes.confirmePar), isNull(gestes.ticketId), isNull(gestes.constat),
    sql`${gestes.etape} in ('ticket_f6', 'ticket_f7', 'ordercreate')`);
  const r = await db.update(gestes).set({ etat: 'confirme', confirmePar: auteur, confirmeLe: maintenant })
    .where(and(eq(gestes.id, id), or(eq(gestes.etat, 'a_confirmer'), sansClic), eq(gestes.simule, false))).returning({ id: gestes.id });
  if (r[0] === undefined) return refusDe(db, id);
  return { ok: true, geste: (await lireGeste(db, id))! };
}

// « Je refuse » : motif écrit par l'équipe (3 à 500 signes), jamais repris dans un journal ni un rapport.
export async function refuserGeste(db: Ecrivain, id: number, auteur: string, motifBrut: string, maintenant: Date = new Date()): Promise<IssueClic> {
  if (!auteurValide(auteur)) return { ok: false, code: 'auteur' };
  const motif = motifRefusGeste(motifBrut);
  if (motif === null) return { ok: false, code: 'motif' };
  const r = await db.update(gestes).set({ etat: 'refuse', refusePar: auteur, refuseLe: maintenant, motifRefus: motif })
    .where(and(eq(gestes.id, id), eq(gestes.etat, 'a_confirmer'), eq(gestes.simule, false))).returning({ id: gestes.id });
  if (r[0] === undefined) return refusDe(db, id);
  return { ok: true, geste: (await lireGeste(db, id))! };
}

// « Plus lieu d'être » : un geste préparé et pas encore confirmé se clôt sans rien faire. « Clore : c'est vérifié » (revue du lot D) : un geste
// `ambigu` (issue inconnue, jamais rejouée) se clôt par une personne qui a vérifié dans MyFuturLog ou Shopify ; `detail` devient `ambigu_verifie`, l'auteur
// et l'heure sont gardés (sans_objet_par, sans_objet_le) ; la place de la commande et du dossier se libère.
export async function classerGesteSansObjet(db: Ecrivain, id: number, auteur: string, maintenant: Date = new Date()): Promise<IssueClic> {
  if (!auteurValide(auteur)) return { ok: false, code: 'auteur' };
  const r = await db.update(gestes).set({
    etat: 'sans_objet', sansObjetPar: auteur, sansObjetLe: maintenant, detail: sql`case when ${gestes.etat} = 'ambigu' then 'ambigu_verifie' else ${gestes.detail} end`,
  }).where(and(eq(gestes.id, id), inArray(gestes.etat, ['a_confirmer', 'ambigu']), eq(gestes.simule, false))).returning({ id: gestes.id });
  if (r[0] === undefined) return refusDe(db, id);
  return { ok: true, geste: (await lireGeste(db, id))! };
}

// Constat d'une personne qui a lu la réponse de Futurlog dans la boîte (FORMULES vide, core/futurlog-mail.ts) : « Futurlog a fait le changement »
// (`futurlog_fait`), « Futurlog dit que c'est trop tard », « Je reprends la main » (`repris`). Lot F. Seulement sur une demande envoyée à Futurlog
// (`attente_futurlog`) sans constat ; les trois traces ensemble (CHECK gestes_constat_traces). L'exécuteur en tire la suite au passage suivant.
// H13 : plus aucun constat fermé par le code (« Futurlog a fait le changement » d'une adresse mène à l'attente du transporteur, puis T58 rendue en entier).
// H13, fin : `renvoi_cree_main` n'est jamais un constat de clic (CONSTATS_CLIC) : il ne s'écrit que par noterRenvoiMain, avec le n° du renvoi.
export async function constaterGeste(db: Ecrivain & Pick<Db, 'transaction'>, id: number, auteur: string, constat: ConstatGeste, maintenant: Date = new Date()): Promise<IssueClic> {
  if (!auteurValide(auteur)) return { ok: false, code: 'auteur' };
  if (!(CONSTATS_CLIC as readonly string[]).includes(constat)) return { ok: false, code: 'constat' };
  const r = await db.update(gestes).set({ constat, constatPar: auteur, constatLe: maintenant })
    .where(and(eq(gestes.id, id), eq(gestes.etat, 'attente_futurlog'), isNull(gestes.constat), eq(gestes.simule, false))).returning({ id: gestes.id });
  if (r[0] !== undefined) return { ok: true, geste: (await lireGeste(db, id))! };
  // Revue H13 (M10) : « Je reprends la main » aussi sur une étape qui attend autre chose qu'un clic (core/gestes.ts ETAPES_REPRENABLES) : la fiche se
  // clôt tout de suite (sans_objet, `repris`, auteur et heure gardés). Conditionnelle sur l'étape relue : si le passage a avancé entre-temps, rien.
  if (constat === 'repris') {
    // F7-SANS-OBJET-NON-LEVE (lot L1) et corrections de la vague 6 : un geste repris tout de suite lève son ticket selon la règle unique leveeDuGesteConclu (core/gestes.ts),
    // sur l'étape relue sous verrou avant la clôture (toutes les étapes reprenables d'une annulation ou d'une adresse suivent la réponse « fait » de Futurlog). La clôture et
    // la levée s'écrivent ensemble.
    const repris = await db.transaction(async (tx) => {
      const [avant] = await tx.select({ etape: gestes.etape }).from(gestes).where(eq(gestes.id, id)).for('update');
      const p = await tx.update(gestes).set({ etat: 'sans_objet', etape: null, detail: 'repris', sansObjetLe: maintenant, constat, constatPar: auteur, constatLe: maintenant })
        .where(and(eq(gestes.id, id), eq(gestes.etat, 'confirme'), inArray(gestes.etape, [...ETAPES_REPRENABLES]), isNull(gestes.constat), eq(gestes.simule, false)))
        .returning({ id: gestes.id, type: gestes.type, dossierId: gestes.dossierId, commande: gestes.commande });
      if (p[0] === undefined) return false;
      const levee = leveeDuGesteConclu(p[0].type as TypeGeste, 'sans_objet', (avant?.etape ?? null) as EtapeGeste | null);
      if (levee !== null) await leverTicketsDuGeste(tx, p[0], levee.code, levee.detail, maintenant);
      return true;
    });
    if (repris) return { ok: true, geste: (await lireGeste(db, id))! };
  }
  const [g] = await db.select({ simule: gestes.simule, etat: gestes.etat, etape: gestes.etape, constat: gestes.constat, constatPar: gestes.constatPar, constatLe: gestes.constatLe }).from(gestes).where(eq(gestes.id, id));
  if (g === undefined) return { ok: false, code: 'introuvable' };
  if (g.simule) return { ok: false, code: 'simule' };
  return { ok: false, code: 'deja', etat: g.etat as EtatGeste, par: g.constatPar, le: g.constatLe };
}

// Levée des tickets `cree` d'un code (F6 ou F7) de la commande et du dossier d'un geste conclu, dans la transaction de l'issue (jobs/actions.ts) ou du constat
// direct (constaterGeste), selon leveeDuGesteConclu (core/gestes.ts). Seuls ces tickets : un autre code ou une autre commande du dossier reste ouvert. Aucun appel dehors, aucun e-mail.
export async function leverTicketsDuGeste(tx: Ecrivain, g: { dossierId: number; commande: string }, code: 'F6' | 'F7', detail: DetailLevee, le: Date = new Date()): Promise<number[]> {
  const ouverts = await tx.select({ id: tickets.id }).from(tickets)
    .where(and(eq(tickets.dossierId, g.dossierId), eq(tickets.commande, g.commande), eq(tickets.codeAction, code), eq(tickets.statut, 'cree')));
  return leverReclamation(tx, { dossierId: g.dossierId, ids: ouverts.map((t) => t.id), detail, le });
}

// Menu « À confirmer » et Aujourd'hui (lot F) : fiches RÉELLES qui attendent un clic (jamais une fiche d'essai, qui n'attend personne). H13 : aucune
// preuve ne ferme plus un clic (une étape Shopify sans preuve est faite par une personne plus loin), toutes comptent.
export async function nombreAConfirmer(db: Lecteur): Promise<number> {
  const r = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(gestes).where(and(eq(gestes.simule, false), eq(gestes.etat, 'a_confirmer')));
  return r[0]?.n ?? 0;
}

// Fiche de remboursement née d'une annulation (lot F, `remboursementFait`) : la table des fiches n'a aucun lien vers `gestes` ; le lien se lit : une
// annulation RÉELLE faite sur le même dossier et la même commande. Rend l'id du geste, ou null (fiche ordinaire).
export async function annulationFaiteDeFiche(db: Lecteur, f: { dossierId: number; commande: string }): Promise<number | null> {
  const [g] = await db.select({ id: gestes.id }).from(gestes)
    .where(and(eq(gestes.simule, false), eq(gestes.type, 'annulation'), eq(gestes.etat, 'fait'), eq(gestes.dossierId, f.dossierId), eq(gestes.commande, f.commande)))
    .orderBy(desc(gestes.id)).limit(1);
  return g?.id ?? null;
}

// --- Exécuteur (jobs/actions.ts traiterGestes, lot D) : seules écritures du service sur la table, toutes conditionnelles sur l'état relu ---
// Gestes RÉELS à faire avancer : `confirme` (clic donné, ou position automatique), ou `attente_futurlog` dont une personne a posé le constat, ou
// (H13, correction 6) l'attente d'une annulation chez Futurlog, que le passage relit dans le suivi (état 6 : annulée ; colis : trop tard). Jamais
// un geste simulé (`simule`), jamais un geste à confirmer : sans clic, rien ne part. Le demandeur haché vient de la décision qui a préparé.
export interface GesteAExecuter extends GesteLu {
  demandeurHache: string | null;
}
export async function gestesAExecuter(db: Lecteur): Promise<GesteAExecuter[]> {
  const r = await db.select({ ...colonnes, demandeurHache: decisions.demandeurHache }).from(gestes)
    .innerJoin(decisions, eq(decisions.id, gestes.decisionId))
    .where(and(eq(gestes.simule, false), sql`(${gestes.etat} = 'confirme' or (${gestes.etat} = 'attente_futurlog' and (${gestes.constat} is not null or ${gestes.etape} = 'attente_constat_f6')))`))
    .orderBy(asc(gestes.id));
  return r as unknown as GesteAExecuter[];
}

// ANNULATION-AUTO-1228 : une autre conversation de la même demande porte un message plus récent que celle du geste (ou d'une date inconnue) : jamais d'annulation sans clic.
export async function ecritDansUneAutreConversation(db: Pick<Db, 'execute'>, dossierId: number, filId: string): Promise<boolean> {
  const l = await db.execute(sql`select 1 from dossiers_fils df join fils f on f.id = df.fil_id where df.dossier_id = ${dossierId} and df.fil_id <> ${filId}
    and coalesce(f.dernier_message_le > (select g.dernier_message_le from fils g where g.id = ${filId}), true) limit 1`);
  return [...l].length > 0;
}

// Position repassée à « Coupé » (§8.8) : un geste `confirme` qui n'a RIEN commencé redevient `a_confirmer` (traces du clic effacées, sinon le CHECK
// gestes_traces refuse). Commencé = étape différente de la première, ticket réservé, constat posé ou intention d'appel écrite (intentions_action
// `geste:<id>:…`) : il ne revient jamais en arrière. Rend vrai si la ligne a changé.
// H13, fin : `motif` (facultatif) dit pourquoi une fiche automatique attend un clic (plafond vide, atteint, valeur inconnue).
export async function rendreGesteAConfirmer(db: Pick<Db, 'update'>, id: number, etapeInitiale: EtapeGeste, motif?: MotifAttente): Promise<boolean> {
  const r = await db.update(gestes).set({ etat: 'a_confirmer', confirmePar: null, confirmeLe: null, ...(motif === undefined ? {} : { motifAttente: motif }) })
    .where(and(eq(gestes.id, id), eq(gestes.etat, 'confirme'), eq(gestes.simule, false), eq(gestes.etape, etapeInitiale), isNull(gestes.ticketId),
      isNull(gestes.constat), sql`not exists (select 1 from intentions_action i where i.type like ${`geste:${id}:%`})`))
    .returning({ id: gestes.id });
  return r.length > 0;
}

// Ticket d'un geste (F6, F7, F9) réservé AVANT l'appel (C16), dans une transaction, verrous dans l'ordre de reserverTicket : le fil (HUMAIN : refus), puis
// le geste (toujours `confirme`, à la même étape, sans ticket : sinon un autre passage l'a pris), puis la ligne tickets `prevu` (une par commande et
// code, reprise seulement après `echec`). Le n° de la ligne est écrit sur le geste dans la même transaction : il ne peut plus revenir à confirmer.
export type ReservationTicketGeste = number | 'fil_repris' | 'pris' | 'deja_ligne';
export async function reserverTicketGeste(
  db: Db, g: { id: number; etape: EtapeGeste; filId: string },
  ligne: { passageId: number; decisionId: number; commande: string; codeAction: 'F6' | 'F7' | 'F9'; modeleEmpreinte: string },
): Promise<ReservationTicketGeste> {
  return db.transaction(async (tx) => {
    if ((await etatFilVerrouille(tx, g.filId)) === 'HUMAIN') return 'fil_repris' as const;
    const [tenu] = await tx.select({ id: gestes.id }).from(gestes)
      .where(and(eq(gestes.id, g.id), eq(gestes.etat, 'confirme'), eq(gestes.simule, false), eq(gestes.etape, g.etape), isNull(gestes.ticketId))).for('update');
    if (tenu === undefined) return 'pris' as const;
    const [t] = await requeteReserverTicket(tx, ligne);
    if (t === undefined) return 'deja_ligne' as const;
    await tx.update(gestes).set({ ticketId: t.id }).where(eq(gestes.id, g.id));
    return t.id;
  });
}

// Issue d'une étape : état, étape suivante et code court, seulement si le geste est encore à l'état et à l'étape relus (jamais deux issues).
// `fait` pose fait_le ; `sans_objet` (écart relu par le service) pose sans_objet_le, le code dit pourquoi. Rend vrai si la ligne a changé.
export async function avancerGeste(
  db: Pick<Db, 'update'>, id: number, avant: { etat: EtatGeste; etape: EtapeGeste | null },
  apres: { etat: EtatGeste; etape: EtapeGeste | null; detail?: string | null; constatService?: ConstatGeste; commandeRenvoi?: string },
  maintenant: Date,
): Promise<boolean> {
  const r = await db.update(gestes).set({
    etat: apres.etat, etape: apres.etape,
    // Lot V5 : le marqueur `saisie_adresse_attendue` (adresse automatique pas encore saisie dans Shopify) tombe dès que la fiche change d'étape ou d'état ; sinon le
    // Journal compterait encore « à saisir » une adresse déjà saisie (étape `attente_transporteur`, état `confirme`).
    ...(apres.detail !== undefined ? { detail: apres.detail }
      : apres.etape !== avant.etape || apres.etat !== avant.etat ? { detail: sql`case when ${gestes.detail} = 'saisie_adresse_attendue' then null else ${gestes.detail} end` } : {}),
    // H13, fin : n° du renvoi relu dans Shopify (orderCreate accepté, ou renvoi trouvé par la réconciliation), écrit avec l'issue.
    ...(apres.commandeRenvoi === undefined ? {} : { commandeRenvoi: apres.commandeRenvoi }),
    // H13, correction 6 : constat lu par le service dans le suivi Futurlog (auteur `service`), jamais sur un constat déjà posé.
    ...(apres.constatService === undefined ? {} : { constat: apres.constatService, constatPar: AUTEUR_SERVICE, constatLe: maintenant }),
    ...(apres.etat === 'fait' ? { faitLe: maintenant } : {}), ...(apres.etat === 'sans_objet' ? { sansObjetLe: maintenant } : {}),
  }).where(and(eq(gestes.id, id), eq(gestes.etat, avant.etat), eq(gestes.simule, false),
    avant.etape === null ? isNull(gestes.etape) : eq(gestes.etape, avant.etape), ...(apres.constatService === undefined ? [] : [isNull(gestes.constat)])))
    .returning({ id: gestes.id });
  return r.length > 0;
}
export const AUTEUR_SERVICE = 'service';

// Ticket du geste relu (reprise après un passage coupé pendant l'appel : la réconciliation des tickets l'a passé `ambigu`).
export async function ticketDuGeste(db: Lecteur, ticketId: number): Promise<{ statut: string; ticketFuturlog: string | null } | null> {
  const [t] = await db.select({ statut: tickets.statut, ticketFuturlog: tickets.ticketFuturlog }).from(tickets).where(eq(tickets.id, ticketId));
  return t ?? null;
}

// Gestes réels des fils donnés, les plus récents d'abord (réponse d'un geste planifiée dans `envois` : la ligne porte le fil du geste ; l'exécuteur prend
// le plus récent du type que la réponse attend).
// H13, fin : `constat` (renvoi créé par une personne), `commandeRenvoi` et `lignes` : variables de T47 et T48, calculées à l'envoi.
export interface GesteDeReponse {
  id: number; filId: string; type: TypeGeste; confirmePar: string | null; constatPar: string | null; constat: string | null; position: PositionFiche;
  commandeRenvoi: string | null; lignes: LigneRenvoi[] | null; preparePar: string | null;
}
export async function gestesDesFils(db: Lecteur, filIds: readonly string[]): Promise<GesteDeReponse[]> {
  if (filIds.length === 0) return [];
  return await db.select({
    id: gestes.id, filId: gestes.filId, type: gestes.type, confirmePar: gestes.confirmePar, constatPar: gestes.constatPar, constat: gestes.constat, position: gestes.position,
    commandeRenvoi: gestes.commandeRenvoi, lignes: gestes.lignes, preparePar: gestes.preparePar,
  })
    .from(gestes).where(and(eq(gestes.simule, false), inArray(gestes.filId, [...filIds]))).orderBy(desc(gestes.id)) as GesteDeReponse[];
}

// --- H13, lot X : préparation réelle bornée par le plafond du jour, intention avant un appel Shopify ---

// Début du jour à Paris (plafonds du jour) : minuit heure de Paris, en instant.
export function debutJourParis(maintenant: Date): Date {
  const parties = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
    .formatToParts(d).reduce<Record<string, number>>((a, x) => (x.type === 'literal' ? a : { ...a, [x.type]: Number(x.value) }), {});
  const decalage = (d: Date): number => { // heure de Paris moins UTC, à l'instant d
    const p = parties(d);
    return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!) - Math.floor(d.getTime() / 1000) * 1000;
  };
  const p = parties(maintenant);
  const minuitUtc = Date.UTC(p.year!, p.month! - 1, p.day!);
  return new Date(minuitUtc - decalage(new Date(minuitUtc - decalage(maintenant)))); // décalage relu à minuit (jour de changement d'heure)
}

// Types qui partagent un plafond du jour (gestes_max_par_jour : annulation et adresse ; renvois_max_par_jour : renvoi).
const TYPES_DU_PLAFOND: Readonly<Record<TypeGeste, readonly TypeGeste[]>> = { annulation: ['annulation', 'adresse'], adresse: ['annulation', 'adresse'], renvoi: ['renvoi'], tva: ['tva'], retour: ['retour'] };

// Fiche RÉELLE préparée par le service (H13 §4.1, H13-PLAFOND-COMPTE). Position `confirme` : fiche à confirmer. Position `auto` : dans UNE transaction,
// sous verrou consultatif du plafond, les fiches automatiques du jour (créées depuis minuit à Paris, quel que soit leur état : engagées, faites ou
// ambiguës) sont comptées ; sous le plafond, la fiche naît confirmée sans clic ; plafond absent ou atteint, elle naît à confirmer avec son motif.
export async function preparerGesteReel(
  db: Pick<Db, 'transaction'>, g: Omit<NouveauGeste, 'position' | 'motifAttente'>, position: 'confirme' | 'auto', plafond: number | null, maintenant: Date,
): Promise<IssueCreation & { position: 'confirme' | 'auto'; motifAttente: MotifAttente | null }> {
  return db.transaction(async (tx) => {
    let motif: MotifAttente | null = null;
    if (position === 'auto') {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`browx-sav:gestes-jour:${TYPES_DU_PLAFOND[g.type].join('+')}`}))`);
      if (plafond === null) motif = 'plafond_vide';
      else {
        const [n] = await tx.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(gestes)
          .where(and(eq(gestes.simule, false), eq(gestes.position, 'auto'), inArray(gestes.type, [...TYPES_DU_PLAFOND[g.type]]),
            sql`${gestes.creeLe} >= ${debutJourParis(maintenant).toISOString()}::timestamptz`));
        if ((n?.n ?? 0) >= plafond) motif = 'plafond_atteint';
      }
    }
    const effective = motif === null ? position : 'confirme';
    const c = await creerGeste(tx, { ...g, position: effective, motifAttente: motif });
    return { ...c, position: effective, motifAttente: motif };
  });
}

// Intention d'un appel Shopify d'un geste (orderCancel, orderCreate), écrite AVANT l'appel dans UNE transaction : le geste est verrouillé à l'état
// et à l'étape relus, puis la ligne intentions_action `geste:<id>:<appel>` est insérée (unique par commande et type : un second passage ne la reprend
// jamais, et rendreGesteAConfirmer la lit déjà). Rend faux si le geste a bougé ou si l'intention existe.
export async function reserverIntentionGeste(
  db: Pick<Db, 'transaction'>, g: { id: number; etape: EtapeGeste; commande: string }, appel: 'ordercancel' | 'ordercreate' | 'orderupdate', passageId: number,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [tenu] = await tx.select({ id: gestes.id }).from(gestes)
      .where(and(eq(gestes.id, g.id), eq(gestes.etat, 'confirme'), eq(gestes.simule, false), eq(gestes.etape, g.etape))).for('update');
    if (tenu === undefined) return false;
    const r = await tx.insert(intentionsAction).values({ commande: g.commande, type: `geste:${g.id}:${appel}`, passageId }).onConflictDoNothing()
      .returning({ id: intentionsAction.id });
    return r.length > 0;
  });
}
// Résultat d'un appel gardé sur son intention (gid du résultat d'annulation, n° du renvoi) : jamais un texte de Shopify.
export async function noterResultatIntention(db: Pick<Db, 'update'>, gesteId: number, appel: 'ordercancel' | 'ordercreate' | 'orderupdate', resultat: string, maintenant: Date): Promise<void> {
  await db.update(intentionsAction).set({ resultat, resultatLe: maintenant }).where(eq(intentionsAction.type, `geste:${gesteId}:${appel}`));
}
// Intention d'un appel, existante ou non (réconciliation : une intention sans issue écrite sur le geste vient d'un processus coupé).
export async function intentionGeste(db: Lecteur, gesteId: number, appel: 'ordercancel' | 'ordercreate' | 'orderupdate'): Promise<{ resultat: string | null; creeLe: Date } | null> {
  const [r] = await db.select({ resultat: intentionsAction.resultat, creeLe: intentionsAction.creeLe }).from(intentionsAction).where(eq(intentionsAction.type, `geste:${gesteId}:${appel}`)).limit(1);
  return r ?? null;
}
export async function resultatIntention(db: Lecteur, gesteId: number, appel: 'ordercancel' | 'ordercreate' | 'orderupdate'): Promise<string | null> {
  const [r] = await db.select({ resultat: intentionsAction.resultat }).from(intentionsAction).where(eq(intentionsAction.type, `geste:${gesteId}:${appel}`)).limit(1);
  return r?.resultat ?? null;
}

// --- H13, fin : renvoi de bout en bout (conception `h12/h13-fin.md` §2.3) ---

// Constat d'une personne sur la page d'une demande (« Futurlog reconnaît l'erreur de préparation » ou « Futurlog confirme la perte ») : prépare la fiche
// de renvoi RÉELLE, dans UNE transaction (verrou du dossier, réglages relus, dernière décision du routeur du dossier, règle pure conclureRenvoi). Aucun
// appel dehors : le passage relit la commande d'origine dans Shopify juste avant l'appel. Position `confirme` : fiche à confirmer ; `auto` : fiche née
// confirmée sans clic (l'exécuteur relit les plafonds à l'intention). Un seul renvoi par commande (contrainte gestes_commande_type) : un second constat
// sur la même commande est refusé (`deja_ouvert`), comme une autre fiche ouverte sur la commande ou le dossier ; renvoi déjà clos : `deja_traite`.
export type RefusRenvoi =
  | 'auteur' | 'dossier_introuvable' | 'position_coupee' | 'reglage_illisible' | 'sans_commande' | 'perte_non_reglee' | 'sans_lignes' | 'lignes_invalides' | 'deja_ouvert'
  | 'deja_traite' | 'commande_inconnue' | 'conversation_reprise' | 'deja_renvoyee' | 'brouillon_existe';
export type IssuePreparationRenvoi = { ok: true; id: number; position: 'confirme' | 'auto' } | { ok: false; code: RefusRenvoi; id?: number; brouillonShopify?: string | null };
const EXECUTEUR_DECISION = new RegExp(`^(${PREFIXES_EXECUTEUR.join('|')}):`);
const NUMERO_COMMANDE = /^#[0-9]{4,7}$/;

export async function preparerRenvoiReel(
  // `commande` : écrite dans la demande, quand le dernier message (« le renvoi, merci ») ne la porte pas.
  // `formulaire` (RENVOI-ARTICLES-1228) : « Renvoyer des articles » d'une demande. La commande que la personne voit et choisit fait foi, si la demande la cite ;
  // `malgreBrouillon` : elle a vu qu'un brouillon Shopify existe pour cette commande et ne s'en servira pas.
  db: Pick<Db, 'transaction'>, d: { dossierId: number; auteur: string; constat: ConstatRenvoi; lignes: readonly LigneRenvoi[]; commande?: string;
    formulaire?: { commande: string | null; malgreBrouillon: boolean } }, maintenant: Date,
): Promise<IssuePreparationRenvoi> {
  if (!auteurValide(d.auteur)) return { ok: false, code: 'auteur' };
  return db.transaction(async (tx) => {
    const [dossier] = await tx.select({ id: dossiers.id }).from(dossiers).where(eq(dossiers.id, d.dossierId)).for('update');
    if (dossier === undefined) return { ok: false, code: 'dossier_introuvable' } as const;
    let position: 'coupe' | 'confirme' | 'auto';
    let apresPerte: boolean;
    try {
      position = positionDeValeur(CLES_GESTES.renvoi, (await requeteParametre(tx, CLES_GESTES.renvoi))[0]?.valeur ?? null);
      apresPerte = renvoiApresPerteDeValeur((await requeteParametre(tx, CLE_RENVOI_APRES_PERTE))[0]?.valeur ?? null);
    } catch {
      return { ok: false, code: 'reglage_illisible' } as const; // valeur illisible : arrêt, jamais une ouverture
    }
    if (position === 'coupe') return { ok: false, code: 'position_coupee' } as const;
    // Dernière décision du routeur pour ce dossier (les lignes de l'exécuteur ne comptent pas) : message auquel répondre, demandeur, n° retenu.
    const lignesDecision = await tx.select({
      id: decisions.id, filId: decisions.filId, messageGmail: decisions.messageGmail, demandeurHache: decisions.demandeurHache, numeroRetenu: decisions.numeroRetenu,
    }).from(decisions).where(eq(decisions.dossierId, d.dossierId)).orderBy(desc(decisions.id)).limit(20);
    const decision = lignesDecision.find((l) => !EXECUTEUR_DECISION.test(l.messageGmail));
    const choisie = d.formulaire?.commande ?? null;
    if (choisie !== null && !(await commandeCiteeParLaDemande(tx, d.dossierId, choisie))) return { ok: false, code: 'commande_inconnue' } as const;
    const commande = choisie ?? decision?.numeroRetenu ?? d.commande ?? null;
    if (decision === undefined || decision.demandeurHache === null || commande === null || !NUMERO_COMMANDE.test(commande) || (d.commande !== undefined && commande !== d.commande)) {
      return { ok: false, code: 'sans_commande' } as const;
    }
    const c = conclureRenvoi({ constat: d.constat, renvoiApresPerte: apresPerte, lignes: d.lignes });
    if ('aucun' in c) return { ok: false, code: c.aucun } as const;
    if (d.formulaire !== undefined) {
      // Ce que l'exécuteur refuserait de toute façon après le clic (core/gestes.ts gestePermis) se dit avant : une fiche close garde la place de la commande.
      const [fil] = await tx.select({ etat: fils.etat }).from(fils).where(eq(fils.id, decision.filId));
      if (fil?.etat === 'HUMAIN' || (await lireConversation(tx, d.dossierId))?.etat.gelee === true) return { ok: false, code: 'conversation_reprise' } as const;
      if ((await etatsFuturlogDe(tx, [commande])).lignes.some((l) => l.renvoi !== undefined)) return { ok: false, code: 'deja_renvoyee' } as const;
      const brouillon = d.formulaire.malgreBrouillon ? null : await brouillonDeLaCommande(tx, commande);
      if (brouillon !== null) return { ok: false, code: 'brouillon_existe', brouillonShopify: brouillon.brouillonShopify } as const;
    }
    // Décision de l'équipe (RENVOI-ARTICLES-1228) : jamais automatique, le clic « Créer le renvoi » reste exigé quel que soit le réglage.
    if (d.constat === 'decision_equipe') position = 'confirme';
    const g = await creerGeste(tx, {
      dossierId: d.dossierId, decisionId: decision.id, filId: decision.filId, messageGmail: decision.messageGmail, commande,
      type: 'renvoi', voie: 'ordercreate', position, lignes: c.lignes, prepare: { par: d.auteur, le: maintenant },
    });
    if (g.issue === 'existe') {
      // Revue de H13, fin : le renvoi qui tient la commande est clos (refusé, fait, sans objet, échec, trop tard) : un seul renvoi par commande, le dire
      // tel quel (`deja_traite`), jamais « déjà ouvert ».
      const [tenu] = await tx.select({ type: gestes.type, etat: gestes.etat }).from(gestes).where(eq(gestes.id, g.id));
      const ouvert = tenu === undefined || tenu.type !== 'renvoi' || ['a_confirmer', 'confirme', 'attente_futurlog', 'ambigu'].includes(tenu.etat);
      return { ok: false, code: ouvert ? 'deja_ouvert' : 'deja_traite', id: g.id } as const;
    }
    return { ok: true, id: g.id, position } as const;
  });
}

// Plafonds du renvoi relus juste avant l'appel, sous verrou consultatif `browx-sav:renvois-jour` (deux passages concurrents ne comptent jamais la même
// place) : renvois dont l'intention date d'aujourd'hui à Paris (engagés, faits ou ambigus), somme de leur valeur, renvois du même demandeur sur 90 jours.
// Fiche automatique (sans clic) refusée par plafondsPermis : AUCUNE intention, la fiche revient à confirmer avec son motif. Fiche cliquée : la personne
// a décidé (D5), l'intention s'écrit. Permis : intention insérée, puis valeur posée sur le geste, dans la même transaction.
export type ReservationRenvoi = { issue: 'reserve' } | { issue: 'pris' } | { issue: 'attente'; motif: MotifAttente };
export async function reserverIntentionRenvoi(
  db: Pick<Db, 'transaction'>,
  g: { id: number; commande: string; demandeurHache: string | null; clic: boolean },
  plafonds: PlafondsGeste, valeurCentimes: number | null, passageId: number, maintenant: Date,
): Promise<ReservationRenvoi> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('browx-sav:renvois-jour'))`);
    const [tenu] = await tx.select({ id: gestes.id }).from(gestes)
      .where(and(eq(gestes.id, g.id), eq(gestes.etat, 'confirme'), eq(gestes.simule, false), eq(gestes.type, 'renvoi'), eq(gestes.etape, 'ordercreate'))).for('update');
    if (tenu === undefined) return { issue: 'pris' } as const;
    // Intention déjà écrite (passage mort après l'écriture) : jamais une seconde, ni un retour à confirmer.
    const [deja] = await tx.select({ id: intentionsAction.id }).from(intentionsAction).where(eq(intentionsAction.type, `geste:${g.id}:ordercreate`)).limit(1);
    if (deja !== undefined) return { issue: 'pris' } as const;
    const debut = debutJourParis(maintenant).toISOString();
    const [jour] = await tx.select({
      n: sql<number>`count(*)`.mapWith(Number), valeur: sql<number>`coalesce(sum(${gestes.valeurCentimes}), 0)`.mapWith(Number),
    }).from(intentionsAction).innerJoin(gestes, sql`${intentionsAction.type} = 'geste:' || ${gestes.id} || ':ordercreate'`)
      .where(and(eq(gestes.simule, false), sql`${intentionsAction.creeLe} >= ${debut}::timestamptz`));
    // Même cliente sur 90 jours (revue de H13, fin) : renvois du service (intention orderCreate) ET renvois créés à la main dans Shopify (constat
    // `renvoi_cree_main`, n° donné ; un n° relu non conforme est effacé par rejeterRenvoiMain, donc jamais compté). Un geste compte une fois.
    const depuis = new Date(maintenant.getTime() - 90 * 86_400_000).toISOString();
    const [demandeur] = g.demandeurHache === null ? [{ n: Number.MAX_SAFE_INTEGER }] : await tx.select({ n: sql<number>`count(distinct ${gestes.id})`.mapWith(Number) })
      .from(gestes).innerJoin(decisions, eq(decisions.id, gestes.decisionId))
      .where(and(eq(gestes.simule, false), eq(gestes.type, 'renvoi'), eq(decisions.demandeurHache, g.demandeurHache), sql`(exists (select 1 from ${intentionsAction}
        where ${intentionsAction.type} = 'geste:' || ${gestes.id} || ':ordercreate' and ${intentionsAction.creeLe} >= ${depuis}::timestamptz)
        or (${gestes.constat} = 'renvoi_cree_main' and ${gestes.constatLe} >= ${depuis}::timestamptz))`));
    const p = plafondsPermis('renvoi', g.clic ? 'confirme' : 'auto', plafonds,
      { aujourdhui: jour?.n ?? 0, valeurAujourdhuiCentimes: jour?.valeur ?? 0, demandeur90Jours: demandeur?.n ?? 0 }, valeurCentimes);
    if (!p.permis) {
      const motif: MotifAttente = p.motif === 'position_coupee' ? 'plafond_vide' : p.motif;
      await rendreGesteAConfirmer(tx, g.id, 'ordercreate', motif);
      return { issue: 'attente', motif } as const;
    }
    const r = await tx.insert(intentionsAction).values({ commande: g.commande, type: `geste:${g.id}:ordercreate`, passageId }).onConflictDoNothing()
      .returning({ id: intentionsAction.id });
    if (r.length === 0) return { issue: 'pris' } as const;
    if (valeurCentimes !== null) await tx.update(gestes).set({ valeurCentimes }).where(eq(gestes.id, g.id));
    return { issue: 'reserve' } as const;
  });
}

// Preuve d'orderCreate absente : une personne crée le renvoi dans Shopify et donne son n° (étape `renvoi_shopify_main`). Le n° et le constat
// `renvoi_cree_main` (auteur, heure) s'écrivent ensemble ; le passage relit ce n° dans Shopify (core/gestes.ts renvoiMainConforme) avant T47.
// Un n° déjà porté par une autre fiche (renvoi d'une autre commande) est refusé (`deja_utilise`) : deux réponses n'annoncent jamais le même renvoi.
export type IssueRenvoiMain = { ok: true } | { ok: false; code: 'auteur' | 'numero' | 'meme_commande' | 'deja' | 'deja_utilise' };
export async function noterRenvoiMain(db: Pick<Db, 'update' | 'select'>, id: number, auteur: string, numeroBrut: string, maintenant: Date = new Date()): Promise<IssueRenvoiMain> {
  if (!auteurValide(auteur)) return { ok: false, code: 'auteur' };
  const numero = numeroBrut.trim().replace(/^(?!#)/, '#');
  if (!NUMERO_COMMANDE.test(numero)) return { ok: false, code: 'numero' };
  const r = await db.update(gestes).set({ commandeRenvoi: numero, constat: 'renvoi_cree_main', constatPar: auteur, constatLe: maintenant })
    .where(and(eq(gestes.id, id), eq(gestes.etat, 'confirme'), eq(gestes.etape, 'renvoi_shopify_main'), eq(gestes.simule, false), isNull(gestes.constat),
      isNull(gestes.commandeRenvoi), sql`${gestes.commande} <> ${numero}`, sql`not exists (select 1 from ${gestes} autre where autre.commande_renvoi = ${numero} and autre.id <> ${id})`))
    .returning({ id: gestes.id });
  if (r.length > 0) return { ok: true };
  const [g] = await db.select({ commande: gestes.commande, commandeRenvoi: gestes.commandeRenvoi }).from(gestes).where(eq(gestes.id, id));
  if (g !== undefined && g.commande === numero) return { ok: false, code: 'meme_commande' };
  if (g !== undefined && g.commandeRenvoi === null) {
    const [autre] = await db.select({ id: gestes.id }).from(gestes).where(and(eq(gestes.commandeRenvoi, numero), sql`${gestes.id} <> ${id}`)).limit(1);
    if (autre !== undefined) return { ok: false, code: 'deja_utilise' };
  }
  return { ok: false, code: 'deja' };
}
// N° relu non conforme : n° et constat effacés (la fiche redemande le n°), seulement s'ils sont toujours ceux relus.
export async function rejeterRenvoiMain(db: Pick<Db, 'update'>, id: number, numero: string): Promise<boolean> {
  const r = await db.update(gestes).set({ commandeRenvoi: null, constat: null, constatPar: null, constatLe: null })
    .where(and(eq(gestes.id, id), eq(gestes.etat, 'confirme'), eq(gestes.etape, 'renvoi_shopify_main'), eq(gestes.constat, 'renvoi_cree_main'), eq(gestes.commandeRenvoi, numero)))
    .returning({ id: gestes.id });
  return r.length > 0;
}

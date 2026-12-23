// Validation humaine d'un dossier avant un ticket F2 (erreur de préparation) ou F3 (livré non reçu) : migration 0038, table
// validations_dossier (store/schema.ts). Écrite par l'application (geste de l'équipe, application/lib/validation-dossier.ts), lue par le
// passage (jobs/passage.ts : état VALIDE_HUMAIN du fil) et par le module d'écriture (jobs/actions.ts : ticket après relecture). Rien n'est
// deviné : chaque valeur saisie passe par validerSaisie, chaque pièce par validerPieces, et la base refuse le reste (contraintes de 0038).
import { and, desc, eq, ne, sql } from 'drizzle-orm';
import type { Db } from './db.ts';
import { CHAMPS_VALIDATION, PIECES_VALIDATION_MAX, decisions, tickets, validationsDossier } from './schema.ts';
import { PREFIXES_EXECUTEUR } from './tableau.ts';
import type { CodeValidation, PieceValidee, StatutTicket } from './schema.ts';

export { CHAMPS_VALIDATION, PIECES_VALIDATION_MAX };
export type { CodeValidation, PieceValidee };

export const PIECE_VALIDEE_MAX_OCTETS = 5 * 1024 * 1024; // plafond de CreateSupportRequest, le même que core/lecture-pieces.ts
export const SIGNATURES_LIVRAISON = ['avec signature', 'sans signature'] as const;
// DOCUMENTS-IA-1223 : validation écrite par le service lui-même (pièces demandées, lues conformes) ; jamais un nom de l'équipe.
export const AUTEUR_SERVICE = 'service';
export const FLUX_DU_TICKET: Readonly<Record<CodeValidation, 'flux_3' | 'flux_4'>> = { F2: 'flux_3', F3: 'flux_4' };

// --- Saisie de l'équipe (fonction pure) ---

const SKU = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
const QUANTITE = /^[1-9][0-9]{0,3}$/;
const DATE_ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
// Ni caractère de contrôle ou de format, ni crochet ni accolade (le rendu des modèles les refuse dans une variable : core/modeles.ts, remplir).
const sansControle = (v: string): boolean => !/[\p{Cc}\p{Cf}{}[\]]/u.test(v);

// Valeurs saisies → variables du modèle, ou le premier champ refusé. Un champ en trop ou manquant est refusé (champs fermés).
// F3 : la date saisie (AAAA-MM-JJ, champ date du navigateur) est une date réelle, jamais après `maintenant`, écrite JJ/MM/AAAA dans le ticket.
export function validerSaisie(code: CodeValidation, brut: Record<string, string>, maintenant: Date): { ok: true; variables: Record<string, string> } | { ok: false; champ: string } {
  const attendus: readonly string[] = CHAMPS_VALIDATION[code];
  for (const k of Object.keys(brut)) if (!attendus.includes(k)) return { ok: false, champ: k };
  const v: Record<string, string> = {};
  for (const k of attendus) {
    const valeur = (brut[k] ?? '').replace(/\s+/g, ' ').trim();
    if (valeur === '' || valeur.length > 200 || !sansControle(valeur)) return { ok: false, champ: k };
    v[k] = valeur;
  }
  if (code === 'F2') {
    if (!SKU.test(v.sku!)) return { ok: false, champ: 'sku' };
    if (!QUANTITE.test(v.quantite!)) return { ok: false, champ: 'quantite' };
    return { ok: true, variables: v };
  }
  const d = DATE_ISO.exec(v.date_livraison!);
  const date = d === null ? null : new Date(Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3])));
  if (d === null || date === null || date.getUTCDate() !== Number(d[3]) || date.getUTCMonth() !== Number(d[2]) - 1 || date.getTime() > maintenant.getTime()) {
    return { ok: false, champ: 'date_livraison' };
  }
  if (!(SIGNATURES_LIVRAISON as readonly string[]).includes(v.signature_livraison!)) return { ok: false, champ: 'signature_livraison' };
  return { ok: true, variables: { date_livraison: `${d[3]}/${d[2]}/${d[1]}`, signature_livraison: v.signature_livraison! } };
}

const ID_GMAIL = /^[A-Za-z0-9_-]{1,100}$/;
const PARTIE = /^(r|\d{1,4}(\.\d{1,4}){0,9})$/;
const EXTENSION: Readonly<Record<PieceValidee['format'], string>> = { jpeg: 'jpg', png: 'png', pdf: 'pdf' };

// Pièces retenues : 1 à 3, rangs 1..n dans l'ordre, chacune une fois, format admis par Futurlog (jpg, png, pdf), 5 Mo au plus, nom généré
// `piece-<rang>.<ext>`. Rend la raison du refus, ou null.
export function validerPieces(pieces: readonly PieceValidee[]): 'aucune_piece' | 'trop_de_pieces' | 'piece_invalide' | 'piece_en_double' | null {
  if (pieces.length === 0) return 'aucune_piece';
  if (pieces.length > PIECES_VALIDATION_MAX) return 'trop_de_pieces';
  const vues = new Set<string>();
  for (const [i, p] of pieces.entries()) {
    const ok = ID_GMAIL.test(p.message) && PARTIE.test(p.partie) && p.rang === i + 1 && Object.hasOwn(EXTENSION, p.format)
      && p.fichier === `piece-${p.rang}.${EXTENSION[p.format]}` && Number.isSafeInteger(p.taille) && p.taille > 0 && p.taille <= PIECE_VALIDEE_MAX_OCTETS;
    if (!ok) return 'piece_invalide';
    const cle = `${p.message}/${p.partie}`;
    if (vues.has(cle)) return 'piece_en_double';
    vues.add(cle);
  }
  return null;
}

export const nomGenere = (rang: number, format: PieceValidee['format']): string => `piece-${rang}.${EXTENSION[format]}`;

// --- Base ---

export interface LigneValidation {
  dossierId: number;
  filId: string;
  codeAction: CodeValidation;
  commande: string;
  auteur: string;
  messageVu: string;
  messageCite: string | null;
  variables: Record<string, string>;
  pieces: PieceValidee[];
}

export interface ValidationLue extends LigneValidation {
  id: number;
  creeLe: Date;
  dejaTicket: boolean; // un ticket (commande, code) existe hors `echec` : jamais un second
}

// Statuts d'un ticket qui comptent comme ouvert ou peut-être ouvert : tout sauf `echec` (refus sûr, rien de créé, reprenable). Colonnes écrites en
// toutes lettres : une colonne drizzle dans un sql`` de sélection perd sa table, et `t."commande" = "commande"` serait toujours vrai.
const ticketNonEchec = sql<boolean>`exists (select 1 from "tickets" t where t."commande" = "validations_dossier"."commande" and t."code_action" = "validations_dossier"."code_action" and t."statut" <> 'echec')`;

export type IssueReservation = { ok: true; id: number } | { ok: false; code: 'deja_validee' | 'autre_validation' | 'ticket_existant' };

// Une validation par dossier et code ; une validation annulée peut être refaite (même ligne, remise à neuf). Refusée si une autre validation du
// dossier est en cours (un dossier n'ouvre qu'un ticket à la fois) ou si un ticket (commande, code) existe déjà hors `echec`.
export async function reserverValidation(db: Db, l: LigneValidation): Promise<IssueReservation> {
  return db.transaction(async (tx) => {
    const autre = await tx.select({ id: validationsDossier.id }).from(validationsDossier)
      .where(and(eq(validationsDossier.dossierId, l.dossierId), ne(validationsDossier.codeAction, l.codeAction), eq(validationsDossier.statut, 'validee'))).limit(1);
    if (autre.length > 0) return { ok: false, code: 'autre_validation' } as const;
    const ticket = await tx.select({ id: tickets.id }).from(tickets)
      .where(and(eq(tickets.commande, l.commande), eq(tickets.codeAction, l.codeAction), ne(tickets.statut, 'echec'))).limit(1);
    if (ticket.length > 0) return { ok: false, code: 'ticket_existant' } as const;
    const [r] = await requeteReserverValidation(tx, l);
    return r === undefined ? { ok: false, code: 'deja_validee' } as const : { ok: true, id: r.id } as const;
  });
}

// DOCUMENTS-IA-1223 : validation F3 du service (attestation sûre), dans la transaction de la réservation du ticket : jamais l'une sans l'autre. Refusée si l'équipe a déjà
// touché ce dossier (validation en cours ou annulée : son geste prime) ou si un ticket (commande, code) existe. Rend true si la ligne est écrite.
export async function ecrireValidationDuService(db: Pick<Db, 'select' | 'insert'>, decisionId: number, l: Omit<LigneValidation, 'dossierId' | 'auteur'>): Promise<boolean> {
  const [d] = await db.select({ dossierId: decisions.dossierId }).from(decisions).where(eq(decisions.id, decisionId)).limit(1);
  if (d === undefined || d.dossierId === null) return false;
  const deja = await db.select({ id: validationsDossier.id }).from(validationsDossier).where(eq(validationsDossier.dossierId, d.dossierId)).limit(1);
  if (deja.length > 0) return false;
  const ticket = await db.select({ id: tickets.id }).from(tickets).where(and(eq(tickets.commande, l.commande), eq(tickets.codeAction, l.codeAction), ne(tickets.statut, 'echec'))).limit(1);
  if (ticket.length > 0) return false;
  // Jamais l'upsert de l'équipe : une validation qu'elle vient d'annuler ne se réactive pas.
  return (await db.insert(validationsDossier).values({ ...l, dossierId: d.dossierId, auteur: AUTEUR_SERVICE, statut: 'validee' }).onConflictDoNothing().returning({ id: validationsDossier.id })).length === 1;
}

export function requeteReserverValidation(db: Pick<Db, 'insert'>, l: LigneValidation) {
  return db.insert(validationsDossier).values({ ...l, statut: 'validee' }).onConflictDoUpdate({
    target: [validationsDossier.dossierId, validationsDossier.codeAction],
    set: {
      filId: l.filId, commande: l.commande, auteur: l.auteur, messageVu: l.messageVu, messageCite: l.messageCite, variables: l.variables, pieces: l.pieces,
      statut: 'validee', annulePar: null, annuleLe: null, creeLe: sql`now()`,
    },
    setWhere: eq(validationsDossier.statut, 'annulee'),
  }).returning({ id: validationsDossier.id });
}

// Annulation par l'équipe : seulement une validation `validee` de ce dossier dont aucun ticket n'existe hors `echec` (un ticket créé ne se défait pas).
export function requeteAnnulerValidation(db: Pick<Db, 'update'>, d: { id: number; dossierId: number; auteur: string }) {
  return db.update(validationsDossier).set({ statut: 'annulee', annulePar: d.auteur, annuleLe: sql`now()` })
    .where(and(eq(validationsDossier.id, d.id), eq(validationsDossier.dossierId, d.dossierId), eq(validationsDossier.statut, 'validee'), sql`not ${ticketNonEchec}`))
    .returning({ id: validationsDossier.id });
}

// Geste « Annuler la validation » de l'application (revue adverse, 2026-11-17). Deux requêtes dans une transaction, jamais l'UPDATE seul : un UPDATE
// qui a attendu le verrou d'une réservation de ticket (depotReel, reserverTicket) réévalue sa sous-requête `tickets` sur l'instantané d'AVANT
// l'attente, ne voit pas le ticket réservé entre-temps et annulerait une validation dont la réclamation part. Ici la ligne est d'abord verrouillée
// (on attend la réservation en cours), puis l'UPDATE est une nouvelle requête, donc un nouvel instantané : le ticket validé est vu, l'annulation
// refusée. Rend true si la validation est annulée.
export async function annulerValidation(db: Db, d: { id: number; dossierId: number; auteur: string }): Promise<boolean> {
  return db.transaction(async (tx) => {
    const verrou = await tx.select({ id: validationsDossier.id }).from(validationsDossier)
      .where(and(eq(validationsDossier.id, d.id), eq(validationsDossier.dossierId, d.dossierId), eq(validationsDossier.statut, 'validee'))).for('update');
    if (verrou.length === 0) return false;
    return (await requeteAnnulerValidation(tx, d)).length === 1;
  });
}

// Réservation d'un ticket F2 ou F3 (jobs/actions.ts, depotReel) : la validation lue avant la relecture du fil et des pièces est-elle TOUJOURS en
// cours, avec le même contenu ? Ligne verrouillée jusqu'à la fin de la transaction de réservation (une annulation attend, puis voit le ticket).
// Le contenu est comparé, pas la date : la base garde la microseconde, JS la milliseconde, et une validation annulée puis refaite reprend la
// même ligne (même id) ; une saisie changée pendant la relecture ne donne jamais un ticket rendu avec l'ancienne.
export async function validationIntacteVerrouillee(db: Pick<Db, 'select'>, v: ValidationLue): Promise<boolean> {
  const lignes = await db.select({ id: validationsDossier.id }).from(validationsDossier).where(and(
    eq(validationsDossier.id, v.id), eq(validationsDossier.statut, 'validee'), eq(validationsDossier.filId, v.filId), eq(validationsDossier.codeAction, v.codeAction),
    eq(validationsDossier.commande, v.commande), eq(validationsDossier.messageVu, v.messageVu),
    sql`${validationsDossier.messageCite} is not distinct from ${v.messageCite}`,
    sql`${validationsDossier.variables} = ${JSON.stringify(v.variables)}::jsonb`,
    sql`${validationsDossier.pieces} = ${JSON.stringify(v.pieces)}::jsonb`,
  )).for('update');
  return lignes.length === 1;
}

const colonnes = {
  id: validationsDossier.id, dossierId: validationsDossier.dossierId, filId: validationsDossier.filId, codeAction: validationsDossier.codeAction,
  commande: validationsDossier.commande, auteur: validationsDossier.auteur, messageVu: validationsDossier.messageVu, messageCite: validationsDossier.messageCite,
  variables: validationsDossier.variables, pieces: validationsDossier.pieces, creeLe: validationsDossier.creeLe, dejaTicket: ticketNonEchec,
};

// Validation en cours du fil (la plus récente), lue par le passage et par le module d'écriture ; null : aucune.
export async function validationDuFil(db: Pick<Db, 'select'>, filId: string): Promise<ValidationLue | null> {
  const [v] = await db.select(colonnes).from(validationsDossier)
    .where(and(eq(validationsDossier.filId, filId), eq(validationsDossier.statut, 'validee'))).orderBy(desc(validationsDossier.id)).limit(1);
  return v === undefined ? null : { ...v, dejaTicket: v.dejaTicket === true };
}

export interface ValidationDuDossier {
  id: number;
  filId: string; // lu côté serveur seulement (Relancer), jamais écrit dans la page
  codeAction: CodeValidation;
  commande: string;
  auteur: string;
  creeLe: Date;
  statut: 'validee' | 'annulee';
  pieces: number;
  ticket: { statut: StatutTicket; numero: string | null } | null; // ligne tickets (commande, code), quelle que soit son issue
}

// Validations du dossier pour la fiche de l'application, avec l'état du ticket (commande, code) ; jamais une valeur saisie ni un identifiant Gmail.
export async function validationsDuDossier(db: Pick<Db, 'select'>, dossierId: number): Promise<ValidationDuDossier[]> {
  const lignes = await db.select({
    id: validationsDossier.id, filId: validationsDossier.filId, codeAction: validationsDossier.codeAction, commande: validationsDossier.commande, auteur: validationsDossier.auteur,
    creeLe: validationsDossier.creeLe, statut: validationsDossier.statut, pieces: sql<number>`jsonb_array_length("validations_dossier"."pieces")`,
    ticketStatut: tickets.statut, ticketNumero: tickets.ticketFuturlog,
  }).from(validationsDossier)
    .leftJoin(tickets, and(eq(tickets.commande, validationsDossier.commande), eq(tickets.codeAction, validationsDossier.codeAction)))
    .where(eq(validationsDossier.dossierId, dossierId)).orderBy(desc(validationsDossier.id));
  return lignes.map((l) => ({
    id: l.id, filId: l.filId, codeAction: l.codeAction, commande: l.commande, auteur: l.auteur, creeLe: l.creeLe, statut: l.statut, pieces: Number(l.pieces),
    ticket: l.ticketStatut === null ? null : { statut: l.ticketStatut, numero: l.ticketNumero },
  }));
}

// --- Fiche de validation : quand l'équipe peut valider ---

// La fiche s'ouvre sur un seul signal du routeur : la dernière décision du fil (hors lignes de l'exécuteur) a rattaché les pièces demandées
// (motif `pieces_rattachees`, action `fiche_validation_humaine`, core/route.ts R2.2) sur flux_3 (F2) ou flux_4 (F3), avec un n° de commande
// retenu. Elle se rouvre après une annulation si la dernière décision est déjà la validation (VALIDE_HUMAIN, dossier_valide_*) sur le même message.
// Rien d'autre ne l'ouvre : le code et la commande ne sont jamais choisis par l'équipe, le message vu est celui que le routeur a décidé.
export const CODE_DE_ROUTE: Readonly<Record<string, CodeValidation>> = { flux_3: 'F2', flux_4: 'F3' };
export interface DecisionDuFil { route: string; motif: string; actions: readonly string[]; messageGmail: string; numeroRetenu: string | null }
export interface FicheOuverte { code: CodeValidation; messageVu: string; commande: string }

export function ficheDeDecision(d: DecisionDuFil | null): FicheOuverte | null {
  if (d === null) return null;
  const rattachees = d.motif === 'pieces_rattachees' && d.actions.includes('fiche_validation_humaine');
  const deja = (d.motif === 'dossier_valide_f2_t5' && d.route === 'flux_3') || (d.motif === 'dossier_valide_f3_t8' && d.route === 'flux_4');
  if (!rattachees && !deja) return null;
  const code = Object.hasOwn(CODE_DE_ROUTE, d.route) ? CODE_DE_ROUTE[d.route]! : null;
  if (code === null || d.numeroRetenu === null || !/^#[0-9]{5}$/.test(d.numeroRetenu)) return null;
  return { code, messageVu: d.messageGmail, commande: d.numeroRetenu };
}

const EXECUTEUR = new RegExp(`^(${PREFIXES_EXECUTEUR.join('|')}):`);

// Dernière décision du routeur pour ce fil dans ce dossier (les lignes de l'exécuteur, `envoi:` et autres, ne comptent pas) ; null : aucune.
export async function derniereDecisionDuFil(db: Pick<Db, 'select'>, dossierId: number, filId: string): Promise<DecisionDuFil | null> {
  const lignes = await db.select({
    route: decisions.route, motif: decisions.motif, actions: decisions.actions, messageGmail: decisions.messageGmail, numeroRetenu: decisions.numeroRetenu,
  }).from(decisions).where(and(eq(decisions.dossierId, dossierId), eq(decisions.filId, filId))).orderBy(desc(decisions.id)).limit(20);
  return lignes.find((l) => !EXECUTEUR.test(l.messageGmail)) ?? null;
}

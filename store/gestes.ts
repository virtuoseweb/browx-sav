// Fiches de geste de H12 b (migration 0052) : seul module d'accès à la table `gestes`. Règles pures et listes fermées : core/gestes.ts.
// Écrivains : le service qui prépare (jobs/actions.ts, fiche réelle ; jobs/ombre-humain.ts, fiche SIMULÉE : lots D et E), les clics de l'équipe
// (application, lot F : confirmer, refuser, « Plus lieu d'être ») et les tests. Aucun de ces écrivains n'appelle Shopify ni Futurlog : seul l'exécuteur le
// fait, après relecture (core/gestes.ts gestePermis), au passage lancé par le clic.
// Idempotence (modèle store/remboursements.ts) : création par `on conflict do nothing` (un geste par commande et type, un ouvert par commande et un par
// dossier, simulés à part) ; chaque clic est une mise à jour conditionnelle sur l'état attendu : un double clic ou deux personnes n'écrivent qu'une fois,
// la seconde lit qui l'a fait.
import { and, asc, desc, eq, inArray, isNull, notInArray, sql } from 'drizzle-orm';
import { CONSTATS_GESTE, ETAPES_CONSTAT_FERME, ETAPES_GESTE, ETATS_OUVERTS_GESTE, constatFerme, etapeInitiale, preuvesManquantes } from '../core/gestes.ts';
import type { ConstatGeste, EtapeGeste, EtatGeste, LigneRenvoi, PositionFiche, TypeGeste, VoieGeste } from '../core/gestes.ts';
import type { Db } from './db.ts';
import { gestes } from './schema-gestes.ts';
import { decisions, tickets } from './schema.ts';
import { etatFilVerrouille, requeteReserverTicket } from './db.ts';

type Lecteur = Pick<Db, 'select'>;
type Ecrivain = Pick<Db, 'select' | 'insert' | 'update'>;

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
    empreinteAdresse: g.empreinteAdresse ?? null, paysGarde: g.paysGarde ?? null,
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
  creeLe: Date;
  faitLe: Date | null;
}
const colonnes = {
  id: gestes.id, dossierId: gestes.dossierId, decisionId: gestes.decisionId, filId: gestes.filId, messageGmail: gestes.messageGmail, commande: gestes.commande,
  type: gestes.type, simule: gestes.simule, voie: gestes.voie, etat: gestes.etat, etape: gestes.etape, lignes: gestes.lignes, empreinteAdresse: gestes.empreinteAdresse,
  paysGarde: gestes.paysGarde, position: gestes.position, confirmePar: gestes.confirmePar, confirmeLe: gestes.confirmeLe, refusePar: gestes.refusePar, refuseLe: gestes.refuseLe,
  motifRefus: gestes.motifRefus, sansObjetPar: gestes.sansObjetPar, sansObjetLe: gestes.sansObjetLe, constat: gestes.constat, constatPar: gestes.constatPar,
  constatLe: gestes.constatLe, ticketId: gestes.ticketId,
  commandeRenvoi: gestes.commandeRenvoi, detail: gestes.detail, creeLe: gestes.creeLe, faitLe: gestes.faitLe,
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
  | { code: 'reponse_non_montree' }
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
export async function confirmerGeste(db: Ecrivain, id: number, auteur: string, maintenant: Date = new Date()): Promise<IssueClic> {
  if (!auteurValide(auteur)) return { ok: false, code: 'auteur' };
  const r = await db.update(gestes).set({ etat: 'confirme', confirmePar: auteur, confirmeLe: maintenant })
    .where(and(eq(gestes.id, id), eq(gestes.etat, 'a_confirmer'), eq(gestes.simule, false))).returning({ id: gestes.id });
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
// Constat fermé par le code (core/gestes.ts constatFerme : « Futurlog a fait le changement » d'une adresse, T58 jamais montrée en entier) : rien n'est écrit.
export async function constaterGeste(db: Ecrivain, id: number, auteur: string, constat: ConstatGeste, maintenant: Date = new Date()): Promise<IssueClic> {
  if (!auteurValide(auteur)) return { ok: false, code: 'auteur' };
  if (!(CONSTATS_GESTE as readonly string[]).includes(constat)) return { ok: false, code: 'constat' };
  const fermees = ETAPES_CONSTAT_FERME(constat);
  const r = await db.update(gestes).set({ constat, constatPar: auteur, constatLe: maintenant })
    .where(and(eq(gestes.id, id), eq(gestes.etat, 'attente_futurlog'), isNull(gestes.constat), eq(gestes.simule, false),
      ...(fermees.length === 0 ? [] : [notInArray(gestes.etape, fermees)]))).returning({ id: gestes.id });
  if (r[0] !== undefined) return { ok: true, geste: (await lireGeste(db, id))! };
  const [g] = await db.select({ simule: gestes.simule, etat: gestes.etat, etape: gestes.etape, constat: gestes.constat, constatPar: gestes.constatPar, constatLe: gestes.constatLe }).from(gestes).where(eq(gestes.id, id));
  if (g === undefined) return { ok: false, code: 'introuvable' };
  if (g.simule) return { ok: false, code: 'simule' };
  if (g.etat === 'attente_futurlog' && g.constat === null && constatFerme(g.etape as EtapeGeste | null, constat) !== null) return { ok: false, code: 'reponse_non_montree' };
  return { ok: false, code: 'deja', etat: g.etat as EtatGeste, par: g.constatPar, le: g.constatLe };
}

// Menu « À confirmer » et Aujourd'hui (lot F) : fiches RÉELLES qui attendent un clic (jamais une fiche d'essai, qui n'attend personne), sauf celles
// dont le clic est fermé par une preuve du lot 0 (core/gestes.ts preuvesManquantes, liste calculée, jamais recopiée) : personne ne peut les confirmer,
// la fiche dit « À vous de la faire » (revue du lot D).
export async function nombreAConfirmer(db: Lecteur): Promise<number> {
  const fermees = ETAPES_GESTE.filter((e) => preuvesManquantes(e).length > 0);
  const r = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(gestes).where(and(eq(gestes.simule, false), eq(gestes.etat, 'a_confirmer'),
    ...(fermees.length === 0 ? [] : [sql`(${gestes.etape} is null or ${notInArray(gestes.etape, fermees)})`])));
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
// Gestes RÉELS à faire avancer : `confirme` (clic donné, ou position automatique), ou `attente_futurlog` dont une personne a posé le constat. Jamais
// un geste simulé (`simule`), jamais un geste à confirmer : sans clic, rien ne part. Le demandeur haché vient de la décision qui a préparé.
export interface GesteAExecuter extends GesteLu {
  demandeurHache: string | null;
}
export async function gestesAExecuter(db: Lecteur): Promise<GesteAExecuter[]> {
  const r = await db.select({ ...colonnes, demandeurHache: decisions.demandeurHache }).from(gestes)
    .innerJoin(decisions, eq(decisions.id, gestes.decisionId))
    .where(and(eq(gestes.simule, false), sql`(${gestes.etat} = 'confirme' or (${gestes.etat} = 'attente_futurlog' and ${gestes.constat} is not null))`))
    .orderBy(asc(gestes.id));
  return r as unknown as GesteAExecuter[];
}

// Position repassée à « Coupé » (§8.8) : un geste `confirme` qui n'a RIEN commencé redevient `a_confirmer` (traces du clic effacées, sinon le CHECK
// gestes_traces refuse). Commencé = étape différente de la première, ticket réservé, constat posé ou intention d'appel écrite (intentions_action
// `geste:<id>:…`) : il ne revient jamais en arrière. Rend vrai si la ligne a changé.
export async function rendreGesteAConfirmer(db: Pick<Db, 'update'>, id: number, etapeInitiale: EtapeGeste): Promise<boolean> {
  const r = await db.update(gestes).set({ etat: 'a_confirmer', confirmePar: null, confirmeLe: null })
    .where(and(eq(gestes.id, id), eq(gestes.etat, 'confirme'), eq(gestes.simule, false), eq(gestes.etape, etapeInitiale), isNull(gestes.ticketId),
      isNull(gestes.constat), sql`not exists (select 1 from intentions_action i where i.type like ${`geste:${id}:%`})`))
    .returning({ id: gestes.id });
  return r.length > 0;
}

// Ticket d'un geste (F6, F7) réservé AVANT l'appel (C16), dans une transaction, verrous dans l'ordre de reserverTicket : le fil (HUMAIN : refus), puis
// le geste (toujours `confirme`, à la même étape, sans ticket : sinon un autre passage l'a pris), puis la ligne tickets `prevu` (une par commande et
// code, reprise seulement après `echec`). Le n° de la ligne est écrit sur le geste dans la même transaction : il ne peut plus revenir à confirmer.
export type ReservationTicketGeste = number | 'fil_repris' | 'pris' | 'deja_ligne';
export async function reserverTicketGeste(
  db: Db, g: { id: number; etape: EtapeGeste; filId: string },
  ligne: { passageId: number; decisionId: number; commande: string; codeAction: 'F6' | 'F7'; modeleEmpreinte: string },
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
  db: Pick<Db, 'update'>, id: number, avant: { etat: EtatGeste; etape: EtapeGeste | null }, apres: { etat: EtatGeste; etape: EtapeGeste | null; detail?: string | null },
  maintenant: Date,
): Promise<boolean> {
  const r = await db.update(gestes).set({
    etat: apres.etat, etape: apres.etape, ...(apres.detail === undefined ? {} : { detail: apres.detail }),
    ...(apres.etat === 'fait' ? { faitLe: maintenant } : {}), ...(apres.etat === 'sans_objet' ? { sansObjetLe: maintenant } : {}),
  }).where(and(eq(gestes.id, id), eq(gestes.etat, avant.etat), eq(gestes.simule, false),
    avant.etape === null ? isNull(gestes.etape) : eq(gestes.etape, avant.etape))).returning({ id: gestes.id });
  return r.length > 0;
}

// Ticket du geste relu (reprise après un passage coupé pendant l'appel : la réconciliation des tickets l'a passé `ambigu`).
export async function ticketDuGeste(db: Lecteur, ticketId: number): Promise<{ statut: string; ticketFuturlog: string | null } | null> {
  const [t] = await db.select({ statut: tickets.statut, ticketFuturlog: tickets.ticketFuturlog }).from(tickets).where(eq(tickets.id, ticketId));
  return t ?? null;
}

// Gestes réels des fils donnés, les plus récents d'abord (réponse d'un geste planifiée dans `envois` : la ligne porte le fil du geste ; l'exécuteur prend
// le plus récent du type que la réponse attend).
export interface GesteDeReponse { id: number; filId: string; type: TypeGeste; confirmePar: string | null; constatPar: string | null }
export async function gestesDesFils(db: Lecteur, filIds: readonly string[]): Promise<GesteDeReponse[]> {
  if (filIds.length === 0) return [];
  return await db.select({ id: gestes.id, filId: gestes.filId, type: gestes.type, confirmePar: gestes.confirmePar, constatPar: gestes.constatPar })
    .from(gestes).where(and(eq(gestes.simule, false), inArray(gestes.filId, [...filIds]))).orderBy(desc(gestes.id)) as GesteDeReponse[];
}

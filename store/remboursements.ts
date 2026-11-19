// Fiches de feu vert du remboursement (H9, tranche 5, migration 0046) : seul module d'accès à la table fiches_remboursement. Règles pures dans
// core/remboursement.ts. Écrivains : l'ombre (jobs/ombre-humain.ts, fiche SIMULÉE), les gestes de l'équipe (application, commandes-remboursement.ts :
// valider, refuser, « Je l'ai fait dans Shopify ») et les tests. Aucun de ces écrivains n'appelle Shopify : la personne rembourse elle-même.
// Idempotence : création par `on conflict do nothing` (une fiche par commande et règle, une ouverte par commande, simulées à part) ; chaque geste est
// une mise à jour conditionnelle sur l'état attendu : un double clic ou deux personnes en même temps n'écrivent qu'une fois, la seconde lit qui l'a fait.
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { constatRelecture, ETATS_OUVERTS, montantPropose, motifRefus } from '../core/remboursement.ts';
import type { EtatFiche, Manque, MontantsLus, RegleRemboursement } from '../core/remboursement.ts';
import type { Db } from './db.ts';
import { decisions, journalReglages } from './schema.ts';
import { fichesRemboursement } from './schema-remboursements.ts';

type Lecteur = Pick<Db, 'select'>;
type Ecrivain = Pick<Db, 'select' | 'insert' | 'update'>;

export interface NouvelleFiche {
  dossierId: number;
  commande: string;
  regle: RegleRemboursement;
  simulee: boolean;
  montants: MontantsLus;
}
export type IssueCreation = { issue: 'creee' | 'existe'; id: number };

// Création idempotente : montant proposé calculé ici (jamais fourni par l'appelant), insertion sans erreur si la fiche existe déjà ; rend l'id de la fiche
// créée, ou de celle qui tient la place (même commande et même règle, ou fiche ouverte de la commande).
export async function creerFiche(db: Ecrivain, f: NouvelleFiche): Promise<IssueCreation> {
  const { centimes, manques } = montantPropose(f.regle, f.montants);
  const lu = (v: number | null | undefined): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null);
  const neuve = await db.insert(fichesRemboursement).values({
    dossierId: f.dossierId, commande: f.commande, regle: f.regle, simulee: f.simulee, montantProposeCentimes: centimes,
    totalPayeCentimes: lu(f.montants.totalPaye), dejaRembourseCentimes: lu(f.montants.dejaRembourse), manques,
  }).onConflictDoNothing().returning({ id: fichesRemboursement.id });
  if (neuve[0] !== undefined) return { issue: 'creee', id: neuve[0].id };
  const tenue = await db.select({ id: fichesRemboursement.id }).from(fichesRemboursement)
    .where(and(eq(fichesRemboursement.commande, f.commande), eq(fichesRemboursement.simulee, f.simulee),
      sql`(${fichesRemboursement.regle} = ${f.regle} or ${fichesRemboursement.etat} in ('a_valider', 'a_faire_shopify'))`))
    .orderBy(asc(fichesRemboursement.id)).limit(1);
  if (tenue[0] === undefined) throw new Error('fiche de remboursement : conflit sans fiche relue');
  return { issue: 'existe', id: tenue[0].id };
}

// Ombre : fiche SIMULÉE rattachée au dossier de la décision réelle rejouée. Une décision sans dossier (rejeu, ou d'avant les dossiers) : aucune fiche.
export async function creerFicheSimulee(db: Ecrivain, f: Omit<NouvelleFiche, 'dossierId' | 'simulee'> & { decisionId: number }): Promise<IssueCreation['issue'] | 'sans_dossier'> {
  const d = await db.select({ dossierId: decisions.dossierId }).from(decisions).where(eq(decisions.id, f.decisionId)).limit(1);
  const dossierId = d[0]?.dossierId ?? null;
  if (dossierId === null) return 'sans_dossier';
  return (await creerFiche(db, { dossierId, commande: f.commande, regle: f.regle, simulee: true, montants: f.montants })).issue;
}

export interface FicheLue {
  id: number;
  dossierId: number;
  commande: string;
  regle: RegleRemboursement;
  simulee: boolean;
  etat: EtatFiche;
  montantProposeCentimes: number | null;
  totalPayeCentimes: number | null;
  dejaRembourseCentimes: number | null;
  manques: Manque[];
  creeLe: Date;
  valideePar: string | null;
  valideeLe: Date | null;
  refuseePar: string | null;
  refuseeLe: Date | null;
  motifRefus: string | null;
  faitePar: string | null;
  faiteLe: Date | null;
  sansObjetPar: string | null;
  sansObjetLe: Date | null;
  differenceRelueCentimes: number | null; // migration 0049 : différence relue dans Shopify à « Je l'ai fait » ; null : non relue
}
const colonnes = {
  id: fichesRemboursement.id, dossierId: fichesRemboursement.dossierId, commande: fichesRemboursement.commande, regle: fichesRemboursement.regle,
  simulee: fichesRemboursement.simulee, etat: fichesRemboursement.etat, montantProposeCentimes: fichesRemboursement.montantProposeCentimes,
  totalPayeCentimes: fichesRemboursement.totalPayeCentimes, dejaRembourseCentimes: fichesRemboursement.dejaRembourseCentimes, manques: fichesRemboursement.manques,
  creeLe: fichesRemboursement.creeLe, valideePar: fichesRemboursement.valideePar, valideeLe: fichesRemboursement.valideeLe, refuseePar: fichesRemboursement.refuseePar,
  refuseeLe: fichesRemboursement.refuseeLe, motifRefus: fichesRemboursement.motifRefus, faitePar: fichesRemboursement.faitePar, faiteLe: fichesRemboursement.faiteLe,
  sansObjetPar: fichesRemboursement.sansObjetPar, sansObjetLe: fichesRemboursement.sansObjetLe, differenceRelueCentimes: fichesRemboursement.differenceRelueCentimes,
};
const lue = (r: Record<string, unknown>): FicheLue => r as unknown as FicheLue;

export async function lireFiche(db: Lecteur, id: number): Promise<FicheLue | null> {
  const r = await db.select(colonnes).from(fichesRemboursement).where(eq(fichesRemboursement.id, id)).limit(1);
  return r[0] === undefined ? null : lue(r[0]);
}
export async function fichesDuDossier(db: Lecteur, dossierId: number): Promise<FicheLue[]> {
  return (await db.select(colonnes).from(fichesRemboursement).where(eq(fichesRemboursement.dossierId, dossierId)).orderBy(desc(fichesRemboursement.id))).map(lue);
}
// VUE CLIENT (lot C, 2026-11-19) : les fiches réelles de plusieurs demandes en une requête (fiche d'une cliente), les plus récentes d'abord.
export async function fichesDesDossiers(db: Lecteur, ids: readonly number[]): Promise<FicheLue[]> {
  if (ids.length === 0) return [];
  return (await db.select(colonnes).from(fichesRemboursement).where(and(inArray(fichesRemboursement.dossierId, [...ids]), eq(fichesRemboursement.simulee, false)))
    .orderBy(desc(fichesRemboursement.creeLe), desc(fichesRemboursement.id))).map(lue);
}
// Liste « Remboursements à valider » : fiches ouvertes, les plus anciennes d'abord (une fiche qui attend passe avant). `simulee` : fiches d'essai, à part.
// Fiches d'essai : elles restent `a_valider` à vie (CHECK fiches_remboursement_simulee) ; la liste n'en montre que les ESSAIS_MAX plus récentes.
export const ESSAIS_MAX = 30;
export async function fichesOuvertes(db: Lecteur, simulee: boolean): Promise<FicheLue[]> {
  const q = db.select(colonnes).from(fichesRemboursement)
    .where(and(eq(fichesRemboursement.simulee, simulee), inArray(fichesRemboursement.etat, [...ETATS_OUVERTS])));
  if (simulee) return (await q.orderBy(desc(fichesRemboursement.creeLe), desc(fichesRemboursement.id)).limit(ESSAIS_MAX)).map(lue);
  return (await q.orderBy(asc(fichesRemboursement.creeLe), asc(fichesRemboursement.id))).map(lue);
}

// Page /remboursements : fiches réelles ouvertes (toutes) et fiches d'essai (les plus récentes), lues ensemble.
export async function lireListeRemboursements(db: Lecteur): Promise<{ reelles: FicheLue[]; essais: FicheLue[] }> {
  const [reelles, essais] = await Promise.all([fichesOuvertes(db, false), fichesOuvertes(db, true)]);
  return { reelles, essais };
}

// --- Gestes de l'équipe ---
// Refus d'un geste : la fiche n'existe pas, est simulée (jamais un geste), ou n'est plus dans l'état attendu (`deja` : son état et qui l'a mise là).
export type RefusGeste =
  | { code: 'introuvable' }
  | { code: 'simulee' }
  | { code: 'deja'; etat: EtatFiche; par: string | null; le: Date | null }
  // Revue adverse du lot C : une fiche validée (à faire dans Shopify) ne se défait (annuler, plus lieu d'être) que par la personne qui l'a validée,
  // celle qui rembourse, ou par l'administration ; jamais par une autre, qui ne peut pas savoir si rien n'a été remboursé.
  | { code: 'pas_vous'; par: string | null }
  // Lot D, REMBOURSEMENT-RELECTURE (core/remboursement.ts constatRelecture) : « Je valide » sur une fiche dont la somme remboursée relue diffère de celle
  // gardée (fiche périmée) ; « Je l'ai fait » quand la somme relue n'a pas augmenté depuis la fiche (rien remboursé).
  | { code: 'perimee'; relu: number }
  | { code: 'rien_rembourse' };
export type IssueGeste = { ok: true; fiche: FicheLue } | ({ ok: false } & RefusGeste);

async function refusDe(db: Lecteur, id: number): Promise<IssueGeste> {
  const f = await lireFiche(db, id);
  if (f === null) return { ok: false, code: 'introuvable' };
  if (f.simulee) return { ok: false, code: 'simulee' };
  const [par, le] = f.etat === 'refusee' ? [f.refuseePar, f.refuseeLe] : f.etat === 'faite' ? [f.faitePar, f.faiteLe] : f.etat === 'sans_objet' ? [f.sansObjetPar, f.sansObjetLe] : [f.valideePar, f.valideeLe];
  return { ok: false, code: 'deja', etat: f.etat, par, le };
}
const auteurValide = (a: string): boolean => a.length >= 1 && a.length <= 200;

// Somme remboursée relue dans Shopify juste avant le geste (lot D) : un entier de centimes, ou null quand la lecture n'a pas pu se faire (le geste passe
// alors sans vérification, l'écran le dit). Absente : appel sans relecture (tests anciens, outils).
const relue = (v: number | null | undefined): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null);

// « Je valide ce remboursement » : de `a_valider` à `a_faire_shopify`, auteur et heure gardés. N'exécute rien dans Shopify. Somme relue différente de la
// somme gardée : fiche périmée, rien n'est écrit (condition dans la même mise à jour : aucune course entre la relecture et l'écriture de la fiche).
export async function validerFiche(db: Ecrivain, g: { id: number; auteur: string; le: Date; relu?: number | null }): Promise<IssueGeste> {
  if (!auteurValide(g.auteur)) throw new Error('fiche de remboursement : auteur invalide');
  const relu = relue(g.relu);
  const accord = relu === null ? undefined : sql`(${fichesRemboursement.dejaRembourseCentimes} is null or ${fichesRemboursement.dejaRembourseCentimes} = ${relu})`;
  const r = await db.update(fichesRemboursement).set({ etat: 'a_faire_shopify', valideePar: g.auteur, valideeLe: g.le })
    .where(and(eq(fichesRemboursement.id, g.id), eq(fichesRemboursement.etat, 'a_valider'), eq(fichesRemboursement.simulee, false), accord)).returning(colonnes);
  if (r[0] !== undefined) return { ok: true, fiche: lue(r[0]) };
  const f = await lireFiche(db, g.id);
  if (f !== null && !f.simulee && f.etat === 'a_valider') {
    const c = constatRelecture('valider', f.dejaRembourseCentimes, relu);
    if (c.constat === 'perimee') return { ok: false, code: 'perimee', relu: c.relu };
  }
  return refusDe(db, g.id);
}

// « Je refuse » : de `a_valider` à `refusee`, motif obligatoire (core/remboursement.ts motifRefus). Motif invalide : lève avant toute écriture.
export async function refuserFiche(db: Ecrivain, g: { id: number; auteur: string; motif: string; le: Date }): Promise<IssueGeste> {
  if (!auteurValide(g.auteur)) throw new Error('fiche de remboursement : auteur invalide');
  const motif = motifRefus(g.motif);
  if (motif === null) throw new Error('fiche de remboursement : motif invalide');
  const r = await db.update(fichesRemboursement).set({ etat: 'refusee', refuseePar: g.auteur, refuseeLe: g.le, motifRefus: motif })
    .where(and(eq(fichesRemboursement.id, g.id), eq(fichesRemboursement.etat, 'a_valider'), eq(fichesRemboursement.simulee, false))).returning(colonnes);
  return r[0] !== undefined ? { ok: true, fiche: lue(r[0]) } : refusDe(db, g.id);
}

// « Je l'ai fait dans Shopify » : de `a_faire_shopify` à `faite`. Lot D (REMBOURSEMENT-RELECTURE) : la somme remboursée relue moins celle gardée à la
// création est la différence confirmée, écrite sur la fiche (jamais le total) ; relue sans hausse : rien remboursé depuis la fiche, rien n'est écrit.
// Lecture impossible (relu null) ou somme gardée inconnue : la fiche passe `faite` sans différence (croyance sur parole, dite à l'écran).
export async function marquerFaite(db: Ecrivain, g: { id: number; auteur: string; le: Date; relu?: number | null }): Promise<IssueGeste> {
  if (!auteurValide(g.auteur)) throw new Error('fiche de remboursement : auteur invalide');
  const relu = relue(g.relu);
  const garde = fichesRemboursement.dejaRembourseCentimes;
  const hausse = relu === null ? undefined : sql`(${garde} is null or ${garde} < ${relu})`;
  const difference = relu === null ? null : sql`case when ${garde} is null then null else ${relu}::int - ${garde} end`;
  const r = await db.update(fichesRemboursement).set({ etat: 'faite', faitePar: g.auteur, faiteLe: g.le, differenceRelueCentimes: difference })
    .where(and(eq(fichesRemboursement.id, g.id), eq(fichesRemboursement.etat, 'a_faire_shopify'), eq(fichesRemboursement.simulee, false), hausse)).returning(colonnes);
  if (r[0] !== undefined) return { ok: true, fiche: lue(r[0]) };
  const f = await lireFiche(db, g.id);
  if (f !== null && !f.simulee && f.etat === 'a_faire_shopify' && constatRelecture('faite', f.dejaRembourseCentimes, relu).constat === 'rien_rembourse') return { ok: false, code: 'rien_rembourse' };
  return refusDe(db, g.id);
}

// Lot C, REMBOURSEMENTS-ECRAN-ALLEGE : les deux issues manquantes. Chacune est une mise à jour conditionnelle sur l'état attendu ET une ligne de
// journal_reglages, dans la même transaction (jamais l'une sans l'autre) ; motif `fiche <id>` : ni n° de commande, ni montant.
export const CLE_VALIDATION_ANNULEE = 'remboursement_validation_annulee';
export const CLE_SANS_OBJET = 'remboursement_sans_objet';

// « Annuler ma validation » : une validation faite par erreur, rien remboursé dans Shopify (case exigée par l'action serveur). De `a_faire_shopify` à
// `a_valider` ; qui l'avait validée et quand partent dans le journal (`avant`), la fiche n'en garde rien (CHECK fiches_remboursement_traces).
export async function annulerValidation(db: Pick<Db, 'transaction' | 'select'>, g: { id: number; auteur: string; le: Date; admin?: boolean }): Promise<IssueGeste> {
  if (!auteurValide(g.auteur)) throw new Error('fiche de remboursement : auteur invalide');
  const sienne = g.admin === true ? undefined : sql`lower(${fichesRemboursement.valideePar}) = lower(${g.auteur})`;
  const r = await db.transaction(async (tx) => {
    const [avant] = await tx.select({ par: fichesRemboursement.valideePar, le: fichesRemboursement.valideeLe }).from(fichesRemboursement)
      .where(and(eq(fichesRemboursement.id, g.id), eq(fichesRemboursement.etat, 'a_faire_shopify'), eq(fichesRemboursement.simulee, false), sienne)).for('update');
    if (avant === undefined) return null;
    const [l] = await tx.update(fichesRemboursement).set({ etat: 'a_valider', valideePar: null, valideeLe: null })
      .where(and(eq(fichesRemboursement.id, g.id), eq(fichesRemboursement.etat, 'a_faire_shopify'), eq(fichesRemboursement.simulee, false), sienne)).returning(colonnes);
    if (l === undefined) return null;
    await tx.insert(journalReglages).values({ auteur: g.auteur, cle: CLE_VALIDATION_ANNULEE, le: g.le,
      avant: JSON.stringify({ etat: 'a_faire_shopify', valideePar: avant.par, valideeLe: avant.le?.toISOString() ?? null }), apres: 'a_valider', motif: `fiche ${g.id}` });
    return lue(l);
  });
  return r !== null ? { ok: true, fiche: r } : refusValidee(db, g);
}

// Refus d'un geste réservé : la fiche est validée par une autre personne (`pas_vous`), sinon le refus ordinaire.
async function refusValidee(db: Lecteur, g: { id: number; auteur: string; admin?: boolean }): Promise<IssueGeste> {
  const r = await refusDe(db, g.id);
  if (!r.ok && r.code === 'deja' && r.etat === 'a_faire_shopify' && g.admin !== true && (r.par ?? '').toLowerCase() !== g.auteur.toLowerCase()) return { ok: false, code: 'pas_vous', par: r.par };
  return r;
}

// « Cette fiche n'a plus lieu d'être » : fiche ouverte (à valider, ou validée et pas encore faite) close sans remboursement. Une validation déjà
// donnée reste écrite sur la fiche ; l'état d'avant part dans le journal.
export async function classerSansObjet(db: Pick<Db, 'transaction' | 'select'>, g: { id: number; auteur: string; le: Date; admin?: boolean }): Promise<IssueGeste> {
  if (!auteurValide(g.auteur)) throw new Error('fiche de remboursement : auteur invalide');
  // À valider : toute personne autorisée ; validée : la personne qui l'a validée ou l'administration (refusValidee).
  const permis = g.admin === true ? undefined : sql`(${fichesRemboursement.etat} = 'a_valider' or lower(${fichesRemboursement.valideePar}) = lower(${g.auteur}))`;
  const r = await db.transaction(async (tx) => {
    const [avant] = await tx.select({ etat: fichesRemboursement.etat }).from(fichesRemboursement)
      .where(and(eq(fichesRemboursement.id, g.id), inArray(fichesRemboursement.etat, [...ETATS_OUVERTS]), eq(fichesRemboursement.simulee, false), permis)).for('update');
    if (avant === undefined) return null;
    const [l] = await tx.update(fichesRemboursement).set({ etat: 'sans_objet', sansObjetPar: g.auteur, sansObjetLe: g.le })
      .where(and(eq(fichesRemboursement.id, g.id), eq(fichesRemboursement.etat, avant.etat), eq(fichesRemboursement.simulee, false), permis)).returning(colonnes);
    if (l === undefined) return null;
    await tx.insert(journalReglages).values({ auteur: g.auteur, cle: CLE_SANS_OBJET, le: g.le, avant: avant.etat, apres: 'sans_objet', motif: `fiche ${g.id}` });
    return lue(l);
  });
  return r !== null ? { ok: true, fiche: r } : refusValidee(db, g);
}

// --- Rapport quotidien et Journal du jour : nombres seulement (aucun n° de commande, aucun montant, aucun motif) ---
export interface BilanFiches {
  creees: number;
  validees: number;
  refusees: number;
  faites: number;
  enAttente: number; // à valider
  aFaire: number; // validées, à faire dans Shopify
  plusAncienneJours: number | null; // ancienneté de la plus ancienne fiche ouverte, en jours entiers
  simulees: number; // fiches d'essai créées depuis (ombre), comptées à part
  simuleesOuvertes: number;
}
const JOUR_MS = 86_400_000;
export async function bilanFiches(db: Lecteur, depuis: Date, maintenant: Date): Promise<BilanFiches> {
  const r = await db.select({
    creees: sql<number>`count(*) filter (where not ${fichesRemboursement.simulee} and ${fichesRemboursement.creeLe} >= ${depuis.toISOString()})`.mapWith(Number),
    validees: sql<number>`count(*) filter (where ${fichesRemboursement.valideeLe} >= ${depuis.toISOString()})`.mapWith(Number),
    refusees: sql<number>`count(*) filter (where ${fichesRemboursement.refuseeLe} >= ${depuis.toISOString()})`.mapWith(Number),
    faites: sql<number>`count(*) filter (where ${fichesRemboursement.faiteLe} >= ${depuis.toISOString()})`.mapWith(Number),
    enAttente: sql<number>`count(*) filter (where not ${fichesRemboursement.simulee} and ${fichesRemboursement.etat} = 'a_valider')`.mapWith(Number),
    aFaire: sql<number>`count(*) filter (where not ${fichesRemboursement.simulee} and ${fichesRemboursement.etat} = 'a_faire_shopify')`.mapWith(Number),
    plusAncienne: sql<string | null>`min(${fichesRemboursement.creeLe}) filter (where not ${fichesRemboursement.simulee} and ${fichesRemboursement.etat} in ('a_valider', 'a_faire_shopify'))`,
    simulees: sql<number>`count(*) filter (where ${fichesRemboursement.simulee} and ${fichesRemboursement.creeLe} >= ${depuis.toISOString()})`.mapWith(Number),
    simuleesOuvertes: sql<number>`count(*) filter (where ${fichesRemboursement.simulee} and ${fichesRemboursement.etat} = 'a_valider')`.mapWith(Number),
  }).from(fichesRemboursement);
  const x = r[0]!;
  const plus = x.plusAncienne === null ? null : new Date(x.plusAncienne);
  return {
    creees: x.creees, validees: x.validees, refusees: x.refusees, faites: x.faites, enAttente: x.enAttente, aFaire: x.aFaire,
    plusAncienneJours: plus === null ? null : Math.max(0, Math.floor((maintenant.getTime() - plus.getTime()) / JOUR_MS)),
    simulees: x.simulees, simuleesOuvertes: x.simuleesOuvertes,
  };
}

// « Ce que le service attend » (store/conversations.ts dossiersEnAttente) : fiches réelles ouvertes, une ligne par demande, depuis la plus ancienne
// fiche. Une fiche ouverte attend un geste même si sa demande a été close à la main : même lecture que la liste /remboursements, le lien d'Aujourd'hui
// et le rapport (revue équipe). L'inactivité ne clôt jamais une telle demande (store/dossiers.ts ficheRemboursementOuverteDe). Une fiche simulée
// n'attend personne.
export async function dossiersAvecFicheOuverte(db: Lecteur): Promise<{ dossierId: number; depuis: Date }[]> {
  return db.select({ dossierId: fichesRemboursement.dossierId, depuis: sql<Date>`min(${fichesRemboursement.creeLe})`.mapWith((v: string | Date) => new Date(v)) })
    .from(fichesRemboursement)
    .where(and(eq(fichesRemboursement.simulee, false), inArray(fichesRemboursement.etat, [...ETATS_OUVERTS])))
    .groupBy(fichesRemboursement.dossierId);
}

// Lien « N remboursements à valider » d'Aujourd'hui : fiches RÉELLES à valider seulement (une fiche d'essai n'attend personne).
export async function nombreAValider(db: Lecteur): Promise<number> {
  const r = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(fichesRemboursement)
    .where(and(eq(fichesRemboursement.simulee, false), eq(fichesRemboursement.etat, 'a_valider')));
  return r[0]?.n ?? 0;
}

// Journal du jour et rapport quotidien (store/journal-jour.ts) : gestes de la fenêtre [debut, fin) par demande, fiches ouvertes à l'instant (état
// présent), fiches d'essai créées dans la fenêtre (comptées à part). Jamais un n° de commande, un montant ni un motif.
export interface FichesDuJournal {
  creees: number[]; // dossiers, une entrée par fiche réelle créée
  validees: number[];
  refusees: number[];
  faites: number[];
  simulees: number; // fiches d'essai créées dans la fenêtre
  ouvertes: { dossierId: number; etat: 'a_valider' | 'a_faire_shopify'; depuis: Date }[]; // depuis : création (à valider) ou validation (à faire)
}
export async function lireFichesJournal(db: Lecteur, debut: Date, fin: Date): Promise<FichesDuJournal> {
  const t = fichesRemboursement;
  const dans = (c: typeof t.creeLe | typeof t.valideeLe) => sql`${c} >= ${debut.toISOString()}::timestamptz and ${c} < ${fin.toISOString()}::timestamptz`;
  const lignes = await db.select({
    dossierId: t.dossierId, simulee: t.simulee, etat: t.etat, creeLe: t.creeLe, valideeLe: t.valideeLe,
    creee: sql<boolean>`${dans(t.creeLe)}`, validee: sql<boolean>`coalesce(${dans(t.valideeLe)}, false)`,
    refusee: sql<boolean>`coalesce(${dans(t.refuseeLe)}, false)`, faite: sql<boolean>`coalesce(${dans(t.faiteLe)}, false)`,
  }).from(t).where(sql`${t.etat} in ('a_valider', 'a_faire_shopify') or ${dans(t.creeLe)} or coalesce(${dans(t.valideeLe)}, false)
    or coalesce(${dans(t.refuseeLe)}, false) or coalesce(${dans(t.faiteLe)}, false)`).orderBy(asc(t.creeLe), asc(t.id));
  const reelles = lignes.filter((l) => !l.simulee);
  return {
    creees: reelles.filter((l) => l.creee).map((l) => l.dossierId),
    validees: reelles.filter((l) => l.validee).map((l) => l.dossierId),
    refusees: reelles.filter((l) => l.refusee).map((l) => l.dossierId),
    faites: reelles.filter((l) => l.faite).map((l) => l.dossierId),
    simulees: lignes.filter((l) => l.simulee && l.creee).length,
    ouvertes: reelles.filter((l) => l.etat === 'a_valider' || l.etat === 'a_faire_shopify')
      .map((l) => ({ dossierId: l.dossierId, etat: l.etat as 'a_valider' | 'a_faire_shopify', depuis: l.etat === 'a_valider' ? l.creeLe : l.valideeLe ?? l.creeLe })),
  };
}

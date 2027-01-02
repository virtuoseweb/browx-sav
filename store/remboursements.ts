// Fiches de feu vert du remboursement (H9, tranche 5, migration 0046) : seul module d'accès à la table fiches_remboursement. Règles pures dans
// core/remboursement.ts. Écrivains : l'ombre (jobs/ombre-humain.ts, fiche SIMULÉE), les gestes de l'équipe (application, commandes-remboursement.ts :
// valider, refuser, « Je l'ai fait dans Shopify ») et les tests. Aucun de ces écrivains n'appelle Shopify : la personne rembourse elle-même.
// Idempotence : création par `on conflict do nothing` (une fiche par commande et règle, une ouverte par commande, simulées à part) ; chaque geste est
// une mise à jour conditionnelle sur l'état attendu : un double clic ou deux personnes en même temps n'écrivent qu'une fois, la seconde lit qui l'a fait.
import { and, asc, desc, eq, inArray, not, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { CODES_CONFIRMATION, CONFIRMATION_DE_REGLE, constatRelecture, ETATS_OUVERTS, ETATS_TENANT_LA_COMMANDE, montantPropose, motifDemande, motifRefus, REGLE_EQUIPE, REGLES_DU_SERVICE, REGLES_EXECUTABLES } from '../core/remboursement.ts';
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
      or(eq(fichesRemboursement.regle, f.regle), inArray(fichesRemboursement.etat, [...ETATS_TENANT_LA_COMMANDE])))) // H13 : en cours et ambigu tiennent aussi la commande
    .orderBy(asc(fichesRemboursement.id)).limit(1);
  if (tenue[0] === undefined) throw new Error('fiche de remboursement : conflit sans fiche relue');
  return { issue: 'existe', id: tenue[0].id };
}

// Bouton « Rembourser » d'une personne de l'équipe (REMBOURSEMENT-EQUIPE-1219, règle `demande_equipe`) : fiche RÉELLE à valider, montant saisi
// (centimes, déjà borné par l'action serveur sur ce qui reste à rembourser relu dans Shopify), déjà remboursé relu gardé (référence de la relecture de
// l'exécuteur), auteur et motif gardés. Sous le verrou de la commande (le même que rattacherFicheAnnulation) :
//  - aucune fiche ne tient la commande : fiche créée ;
//  - une fiche `sans_regle` à valider, jamais rendue (née d'une demande de la cliente que le service ne sait pas chiffrer) : requalifiée en demande de
//    l'équipe (montant, motif, auteur), sans nouvelle fiche ;
//  - toute autre fiche tient la commande (une fiche à règle, validée, en cours de remboursement ou d'issue inconnue) : rien n'est écrit, `fiche_ouverte`
//    avec son id ; un double clic retombe ici sur la fiche créée par le premier.
export type IssueFicheEquipe = { issue: 'creee' | 'requalifiee'; id: number } | { issue: 'fiche_ouverte'; id: number };
export async function creerFicheEquipe(
  db: Pick<Db, 'transaction'>,
  f: { dossierId: number; commande: string; centimes: number; dejaRembourseCentimes: number; totalPayeCentimes: number | null; auteur: string; motif: string },
): Promise<IssueFicheEquipe> {
  if (!auteurValide(f.auteur)) throw new Error('fiche de remboursement : auteur invalide');
  const motif = motifDemande(f.motif);
  if (motif === null) throw new Error('fiche de remboursement : motif invalide');
  if (!Number.isSafeInteger(f.centimes) || f.centimes <= 0) throw new Error('fiche de remboursement : montant invalide');
  if (!Number.isSafeInteger(f.dejaRembourseCentimes) || f.dejaRembourseCentimes < 0) throw new Error('fiche de remboursement : déjà remboursé invalide');
  const t = fichesRemboursement;
  const total = f.totalPayeCentimes !== null && Number.isSafeInteger(f.totalPayeCentimes) && f.totalPayeCentimes >= 0 ? f.totalPayeCentimes : null;
  const valeurs = { regle: REGLE_EQUIPE, montantProposeCentimes: f.centimes, totalPayeCentimes: total, dejaRembourseCentimes: f.dejaRembourseCentimes, manques: [], demandeePar: f.auteur, motifDemande: motif };
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`browx-sav:fiche:${f.commande}`}))`);
    const [ouverte] = await tx.select({ id: t.id, regle: t.regle, etat: t.etat, detail: t.detail }).from(t)
      .where(and(eq(t.commande, f.commande), eq(t.simulee, false), inArray(t.etat, [...ETATS_TENANT_LA_COMMANDE]))).for('update');
    if (ouverte !== undefined) {
      if (ouverte.regle !== 'sans_regle' || ouverte.etat !== 'a_valider' || ouverte.detail !== null) return { issue: 'fiche_ouverte', id: ouverte.id } as const;
      // Fiche née d'une autre demande de la même commande : elle suit la demande d'où la personne rembourse, sinon l'e-mail serait refusé (conversation d'un autre dossier).
      await tx.update(t).set({ ...valeurs, dossierId: f.dossierId }).where(and(eq(t.id, ouverte.id), eq(t.etat, 'a_valider'), eq(t.regle, 'sans_regle')));
      return { issue: 'requalifiee', id: ouverte.id } as const;
    }
    const [n] = await tx.insert(t).values({ dossierId: f.dossierId, commande: f.commande, simulee: false, ...valeurs }).returning({ id: t.id });
    return { issue: 'creee', id: n!.id } as const;
  });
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
  // Migration 0098 : demande de l'équipe (règle `demande_equipe`) : qui l'a demandée et pourquoi ; null pour toute autre fiche. Facultatifs : les
  // fiches construites telles quelles par les tests d'écran n'en ont pas.
  demandeePar?: string | null;
  motifDemande?: string | null;
}
const colonnes = {
  id: fichesRemboursement.id, dossierId: fichesRemboursement.dossierId, commande: fichesRemboursement.commande, regle: fichesRemboursement.regle,
  simulee: fichesRemboursement.simulee, etat: fichesRemboursement.etat, montantProposeCentimes: fichesRemboursement.montantProposeCentimes,
  totalPayeCentimes: fichesRemboursement.totalPayeCentimes, dejaRembourseCentimes: fichesRemboursement.dejaRembourseCentimes, manques: fichesRemboursement.manques,
  creeLe: fichesRemboursement.creeLe, valideePar: fichesRemboursement.valideePar, valideeLe: fichesRemboursement.valideeLe, refuseePar: fichesRemboursement.refuseePar,
  refuseeLe: fichesRemboursement.refuseeLe, motifRefus: fichesRemboursement.motifRefus, faitePar: fichesRemboursement.faitePar, faiteLe: fichesRemboursement.faiteLe,
  sansObjetPar: fichesRemboursement.sansObjetPar, sansObjetLe: fichesRemboursement.sansObjetLe, differenceRelueCentimes: fichesRemboursement.differenceRelueCentimes,
  demandeePar: fichesRemboursement.demandeePar, motifDemande: fichesRemboursement.motifDemande,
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
// `sauf` : condition des fiches à ne pas compter (celles qui attendent la cliente, application/lib/remboursements-attente.ts).
export async function nombreAValider(db: Lecteur, sauf?: SQL<boolean>): Promise<number> {
  const r = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(fichesRemboursement)
    .where(and(eq(fichesRemboursement.simulee, false), eq(fichesRemboursement.etat, 'a_valider'), sauf === undefined ? undefined : not(sauf)));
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

// --- H13 : fiche née d'une annulation du service, remboursement par le service (h13-fonctionnel.md §5 et corrections 2, 4, 13, 14) ---
// Les montants sont toujours calculés ici (montantPropose), jamais fournis par l'appelant. Aucun appel à Shopify : l'exécuteur (jobs/actions.ts, lot X)
// relit, juge par core/remboursement.ts remboursementPermis, réserve ici, appelle refundCreate une fois, puis écrit l'issue ici.

// Traces du service sur une fiche (lues à part pour ne pas changer FicheLue, construite telle quelle par les écrans).
export interface ServiceFiche {
  gesteId: number | null;
  faiteParService: boolean;
  refundId: string | null;
  cleIdempotence: string | null;
  detail: string | null;
  rembourseLe: Date | null;
}
export async function lireServiceFiche(db: Lecteur, id: number): Promise<ServiceFiche | null> {
  const t = fichesRemboursement;
  const [r] = await db.select({ gesteId: t.gesteId, faiteParService: t.faiteParService, refundId: t.refundId, cleIdempotence: t.cleIdempotence, detail: t.detail, rembourseLe: t.rembourseLe })
    .from(t).where(eq(t.id, id)).limit(1);
  return r ?? null;
}

// Rattachement d'une fiche réelle à l'annulation que le service vient de faire (correction 2), APPELÉ DANS SA PROPRE TRANSACTION, après celle qui a
// écrit l'issue « fait » d'orderCancel : un conflit ne défait jamais l'issue, il rend un code (l'exécuteur lève une exception d'équipe).
//  - fiche réelle ouverte `sans_regle` à valider (née d'un « annulez et remboursez-moi ») : requalifiée en annulation avant expédition, montants
//    relus, lien posé ;
//  - fiche réelle ouverte déjà `annulation_avant_expedition` sans lien : lien posé ;
//  - aucune fiche ouverte : fiche créée avec le lien ;
//  - fiche de même règle déjà close (`regle_close`), ou fiche ouverte qui n'est pas requalifiable (`fiche_tenue`) : rien n'est écrit.
export type IssueRattachement = { issue: 'requalifiee' | 'liee' | 'creee'; id: number } | { conflit: 'regle_close' | 'fiche_tenue'; id: number };
export async function rattacherFicheAnnulation(
  db: Pick<Db, 'transaction'>, f: { dossierId: number; commande: string; gesteId: number; montants: MontantsLus },
): Promise<IssueRattachement> {
  const regle: RegleRemboursement = 'annulation_avant_expedition';
  const t = fichesRemboursement;
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`browx-sav:fiche:${f.commande}`}))`);
    const [ouverte] = await tx.select({ id: t.id, regle: t.regle, etat: t.etat, gesteId: t.gesteId }).from(t)
      .where(and(eq(t.commande, f.commande), eq(t.simulee, false), inArray(t.etat, [...ETATS_TENANT_LA_COMMANDE]))).for('update');
    const [close] = await tx.select({ id: t.id }).from(t)
      .where(and(eq(t.commande, f.commande), eq(t.simulee, false), eq(t.regle, regle), sql`${t.etat} not in ('a_valider', 'a_faire_shopify', 'rembourse_en_cours', 'ambigu')`));
    if (ouverte !== undefined) {
      if (ouverte.regle === regle && ouverte.gesteId === null) {
        await tx.update(t).set({ gesteId: f.gesteId }).where(eq(t.id, ouverte.id));
        return { issue: 'liee', id: ouverte.id } as const;
      }
      if (ouverte.regle === 'sans_regle' && ouverte.etat === 'a_valider' && close === undefined) {
        const { centimes, manques } = montantPropose(regle, f.montants);
        const lu = (v: number | null | undefined): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null);
        await tx.update(t).set({
          regle, gesteId: f.gesteId, montantProposeCentimes: centimes, totalPayeCentimes: lu(f.montants.totalPaye), dejaRembourseCentimes: lu(f.montants.dejaRembourse), manques,
        }).where(and(eq(t.id, ouverte.id), eq(t.etat, 'a_valider')));
        return { issue: 'requalifiee', id: ouverte.id } as const;
      }
      return { conflit: 'fiche_tenue', id: ouverte.id } as const;
    }
    if (close !== undefined) return { conflit: 'regle_close', id: close.id } as const;
    const { centimes, manques } = montantPropose(regle, f.montants);
    const lu = (v: number | null | undefined): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null);
    const [n] = await tx.insert(t).values({
      dossierId: f.dossierId, commande: f.commande, regle, simulee: false, montantProposeCentimes: centimes, totalPayeCentimes: lu(f.montants.totalPaye),
      dejaRembourseCentimes: lu(f.montants.dejaRembourse), manques, gesteId: f.gesteId,
    }).returning({ id: t.id });
    return { issue: 'creee', id: n!.id } as const;
  });
}

// Somme du jour engagée par le service (correction 13) : remboursements faits par le service, en cours et d'issue inconnue, depuis `debutJour`.
export async function sommeServiceDuJour(db: Lecteur, debutJour: Date): Promise<number> {
  const t = fichesRemboursement;
  const [r] = await db.select({ s: sql<number>`coalesce(sum(${t.montantProposeCentimes}), 0)`.mapWith(Number) }).from(t)
    .where(and(eq(t.faiteParService, true), inArray(t.etat, ['faite', 'rembourse_en_cours', 'ambigu']), sql`${t.rembourseLe} >= ${debutJour.toISOString()}::timestamptz`));
  return r?.s ?? 0;
}

// Intention avant refundCreate (§5.3 étape 5) : dans UNE transaction, sous verrou consultatif du jour, la somme engagée est relue (faites + en cours +
// ambiguës) ; si le plafond du jour le permet (null : position confirmée, aucun plafond jugé ici), la fiche passe `rembourse_en_cours` avec une clé
// d'idempotence neuve (UUID, correction 14), envoyée telle quelle à refundCreate. Un second passage ne la reprend jamais (`pris`). Fiche sans annulation
// du service : sa conversation sûre (décision lue par FIL_DE_FICHE) est figée dans la même écriture (migration 0056) ; un fil rattaché plus tard au
// dossier ne change plus ni la relecture d'une issue inconnue ni la conversation de T53.
export type IssueReservation = { ok: true; cle: string } | { ok: false; code: 'pris' | 'plafond_atteint' };
export async function reserverRemboursement(
  db: Pick<Db, 'transaction'>, r: { id: number; plafondJourCentimes: number | null; debutJour: Date; maintenant: Date; decisionConversation?: number | null },
): Promise<IssueReservation> {
  const t = fichesRemboursement;
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('browx-sav:remboursement:jour'))`);
    const [f] = await tx.select({ montant: t.montantProposeCentimes }).from(t)
      .where(and(eq(t.id, r.id), eq(t.simulee, false), inArray(t.etat, ['a_valider', 'a_faire_shopify']))).for('update');
    if (f === undefined || f.montant === null) return { ok: false, code: 'pris' } as const;
    if (r.plafondJourCentimes !== null && (await sommeServiceDuJour(tx, r.debutJour)) + f.montant > r.plafondJourCentimes) return { ok: false, code: 'plafond_atteint' } as const;
    const cle = randomUUID();
    await tx.update(t).set({ etat: 'rembourse_en_cours', faiteParService: true, cleIdempotence: cle, rembourseLe: r.maintenant, detail: null, decisionConversationId: r.decisionConversation ?? null })
      .where(eq(t.id, r.id));
    return { ok: true, cle } as const;
  });
}

// Issue de refundCreate, seulement sur une fiche `rembourse_en_cours` (jamais deux issues). `fait` : différence relue de totalRefundedSet (> 0) et gid
// du remboursement ; `refuse` (refus sûr, rien n'est remboursé) : la fiche revient à l'état d'avant (validée ou non), clé effacée, code gardé ;
// `ambigu` : jamais rejouée, une personne vérifie (ou la relecture du passage suivant conclut `fait`).
export type IssueService = { statut: 'fait'; refundId: string | null; differenceCentimes: number } | { statut: 'refuse' | 'ambigu'; detail: string };
export async function issueRemboursementService(db: Pick<Db, 'update'>, id: number, i: IssueService, maintenant: Date, depuis: 'rembourse_en_cours' | 'ambigu' = 'rembourse_en_cours'): Promise<boolean> {
  const t = fichesRemboursement;
  const set = i.statut === 'fait'
    ? { etat: 'faite', faiteLe: maintenant, refundId: i.refundId, differenceRelueCentimes: i.differenceCentimes, detail: null }
    : i.statut === 'ambigu'
      ? { etat: 'ambigu', detail: i.detail }
      : { etat: sql`case when ${t.valideePar} is null then 'a_valider' else 'a_faire_shopify' end`, faiteParService: false, cleIdempotence: null, rembourseLe: null, detail: i.detail, decisionConversationId: null };
  const r = await db.update(t).set(set).where(and(eq(t.id, id), eq(t.etat, depuis), eq(t.faiteParService, true))).returning({ id: t.id });
  return r.length > 0;
}

// --- H13, lot X : lectures de l'exécuteur (jobs/actions.ts traiterRemboursements) ---
// Fiche que le service peut rembourser ou relire, avec le geste d'annulation lié (son fil porte la réponse T53) : réelle, règle exécutable, et à
// valider, validée ou d'issue inconnue (`ambigu`, relue jamais rejouée). Périmètre réglé (H13, `remboursement_perimetre`) : une fiche SANS geste
// n'est remboursée par le service que si sa conversation est sûre (FIL_DE_FICHE ci-dessous) ; sinon ses champs de fil restent nuls et l'exécuteur
// la laisse à une personne (rien ne dirait à la cliente que l'argent est rendu).
export interface FicheAExecuter {
  id: number;
  dossierId: number;
  commande: string;
  regle: RegleRemboursement;
  etat: EtatFiche;
  montantProposeCentimes: number | null;
  manques: string[];
  dejaRembourseCentimes: number | null;
  valideePar: string | null;
  faiteParService: boolean;
  differenceRelueCentimes: number | null;
  gesteId: number | null;
  gesteFait: boolean;
  filId: string | null;
  messageGmail: string | null;
  decisionId: number | null;
  demandeurHache: string | null;
}
type LecteurSql = Pick<Db, 'execute'>;
// Conversation d'une fiche sans geste (H13, périmètre réglé), UNE définition pour l'exécuteur et l'écran (filsConnusDesFiches) : le dossier de la fiche
// n'a qu'un seul fil (deux ou plus : ambigu, aucun), et ce fil a une décision du routeur sur un vrai message (jamais une ligne de l'exécuteur, dont la
// clé tient lieu de message : store/tableau.ts PREFIXES_EXECUTEUR, égalité vérifiée par store/remboursements.test.ts) ; la dernière donne le message
// auquel T53 répond et le demandeur haché. Alias `f` (fiche) requis ; rend `dd` (décision, avec son fil). Fiche réservée par le service (migration
// 0056) : la décision figée à la réservation, jamais recalculée (un second fil rattaché après coup ne la rend pas ambiguë).
// Vérification de la page Réglages : une seule T53 par fil (index des envois). Tant que le service n'a pas réservé la fiche (`faite_par_service`), sa conversation n'est donc sûre que
// si aucune autre fiche réelle encore vivante (ni refusée ni sans objet) ne vise ce fil et qu'aucune T53 n'y est déjà écrite ; sinon le service
// rembourserait deux fois pour un seul message, au montant de la première : les deux fiches restent à une personne.
export const PREFIXES_CLES_EXECUTEUR = ['envoi', 'ticket', 'decision', 'manuel', 'attente', 'geste', 'campagne'] as const;
const CLE_EXECUTEUR = sql.raw(`'^(${PREFIXES_CLES_EXECUTEUR.join('|')}):'`);
// Listes SQL tirées des constantes du cœur (jamais recopiées) : règles exécutables, codes de confirmation, code de confirmation de chaque règle.
const litteral = (v: string): string => {
  if (!/^[a-z0-9_]{1,60}$/i.test(v)) throw new Error(`littéral SQL refusé : ${v}`);
  return `'${v}'`;
};
export const SQL_REGLES_EXECUTABLES = sql.raw(`(${REGLES_EXECUTABLES.map(litteral).join(', ')})`);
// Règles relues par l'exécuteur : les exécutables et la demande de l'équipe (remboursée au clic seulement, core/remboursement.ts remboursementPermis).
const SQL_REGLES_DU_SERVICE = sql.raw(`(${REGLES_DU_SERVICE.map(litteral).join(', ')})`);
const SQL_CODES_CONFIRMATION = sql.raw(`(${CODES_CONFIRMATION.map(litteral).join(', ')})`);
const SQL_CONFIRMATION_DE_LA_FICHE = sql.raw(`(case f.regle ${Object.entries(CONFIRMATION_DE_REGLE).map(([r, c]) => `when ${litteral(r)} then ${litteral(c!)}`).join(' ')} end)`);
const FIL_DE_FICHE = sql`left join lateral (
      select u.fil_id from (
        select min(df.fil_id) as fil_id from dossiers_fils df where df.dossier_id = f.dossier_id and f.geste_id is null and f.decision_conversation_id is null having count(*) = 1
      ) u
      where f.faite_par_service or (not exists (select 1 from envois e where e.fil_id = u.fil_id and e.code_message in ${SQL_CODES_CONFIRMATION})
        and not exists (select 1 from fiches_remboursement o
          left join gestes og on og.id = o.geste_id
          left join decisions od on od.id = o.decision_conversation_id
          where o.id <> f.id and not o.simulee and o.etat not in ('refusee', 'sans_objet')
            and (og.fil_id = u.fil_id or od.fil_id = u.fil_id or exists (select 1 from dossiers_fils odf where odf.dossier_id = o.dossier_id and odf.fil_id = u.fil_id))))
    ) seul on true
    left join lateral (
      select x.id, x.fil_id, x.message_gmail, x.demandeur_hache from decisions x
      where f.geste_id is null and (x.id = f.decision_conversation_id or (f.decision_conversation_id is null and x.fil_id = seul.fil_id and x.message_gmail !~ ${CLE_EXECUTEUR}))
      order by x.id desc limit 1
    ) dd on true`;
async function fichesAvecGeste(db: LecteurSql, condition: ReturnType<typeof sql>): Promise<FicheAExecuter[]> {
  const r = await db.execute(sql`select f.id, f.dossier_id as "dossierId", f.commande, f.regle, f.etat, f.montant_propose_centimes as "montantProposeCentimes",
      f.manques, f.deja_rembourse_centimes as "dejaRembourseCentimes", f.validee_par as "valideePar", f.faite_par_service as "faiteParService",
      f.difference_relue_centimes as "differenceRelueCentimes", f.geste_id as "gesteId", coalesce(g.etat = 'fait', false) as "gesteFait",
      coalesce(g.fil_id, dd.fil_id) as "filId", coalesce(g.message_gmail, dd.message_gmail) as "messageGmail",
      coalesce(g.decision_id, dd.id) as "decisionId", coalesce(d.demandeur_hache, dd.demandeur_hache) as "demandeurHache"
    from fiches_remboursement f
    left join gestes g on g.id = f.geste_id and not g.simule
    left join decisions d on d.id = g.decision_id
    ${FIL_DE_FICHE}
    where not f.simulee and ${condition}
    order by f.id`);
  return (r as unknown as Record<string, unknown>[]).map((x) => ({ ...x, manques: (x.manques ?? []) as string[] }) as unknown as FicheAExecuter);
}
// Une fiche ouverte qui porte un `detail` a été rendue à une personne (rendreFicheAUnePersonne, ou refus sûr de refundCreate) : le service ne la
// reprend plus jamais, une personne la rembourse dans Shopify (« Je l'ai fait » rendu par l'écran, lib/gestes-ecran.ts modeRemboursement).
export function fichesARembourser(db: LecteurSql): Promise<FicheAExecuter[]> {
  return fichesAvecGeste(db, sql`(f.etat = 'ambigu' or (f.etat in ('a_valider', 'a_faire_shopify') and f.detail is null)) and f.regle in ${SQL_REGLES_DU_SERVICE}`);
}
// Revue de H13 : la relecture juste avant refundCreate refuse pour une raison qui ne passera pas seule (montant changé, plusieurs paiements, déjà
// remboursé, devise…) : la fiche est rendue à une personne, marquée par son code (`a_la_main_<code>`), jamais retentée par le service.
export async function rendreFicheAUnePersonne(db: Pick<Db, 'update'>, id: number, detail: string): Promise<boolean> {
  const t = fichesRemboursement;
  const r = await db.update(t).set({ detail }).where(and(eq(t.id, id), eq(t.simulee, false), inArray(t.etat, ['a_valider', 'a_faire_shopify']), sql`${t.detail} is null`))
    .returning({ id: t.id });
  return r.length > 0;
}
// Fiches `rembourse_en_cours` : lues par la réconciliation au début d'un passage, sous le verrou (aucun autre passage ne tourne), donc laissées par un
// processus coupé entre la réservation et l'issue de refundCreate.
export function fichesRembourseEnCours(db: LecteurSql): Promise<FicheAExecuter[]> {
  return fichesAvecGeste(db, sql`f.etat = 'rembourse_en_cours'`);
}
// Fiches faites (par une personne après « Je l'ai fait dans Shopify », ou par le service) nées d'une annulation du service, avec une hausse relue,
// dont le fil n'a encore aucune ligne T53 : la réponse est à planifier (H12-T53-PLANIFICATION). Une seule T53 par fil (index envois fil et code).
// Périmètre réglé (H13) : une fiche sans geste remboursée PAR LE SERVICE, conversation sûre (FIL_DE_FICHE), reçoit aussi sa T53 ; faite par une
// personne, rien ne change (la personne prévient la cliente, comme avant).
export function fichesFaitesSansReponse(db: LecteurSql): Promise<FicheAExecuter[]> {
  return fichesAvecGeste(db, sql`f.etat = 'faite' and f.difference_relue_centimes > 0
    and (f.geste_id is not null or (f.faite_par_service and dd.id is not null))
    and f.regle in ${SQL_REGLES_EXECUTABLES}
    and not exists (select 1 from envois e where e.fil_id = coalesce(g.fil_id, dd.fil_id) and e.code_message = ${SQL_CONFIRMATION_DE_LA_FICHE})`);
}
export async function ficheDuGeste(db: LecteurSql, gesteId: number): Promise<FicheAExecuter | null> {
  return (await fichesAvecGeste(db, sql`f.geste_id = ${gesteId}`))[0] ?? null;
}
// T53 d'une fiche sans geste (H13, périmètre réglé) : la fiche remboursée par le service dont la conversation sûre est ce fil.
// `code` : la confirmation de la ligne (T53 ou T63) ; seule une fiche dont la règle se confirme par ce code répond (jamais T53 pour un produit endommagé).
export async function ficheSansGesteDuFil(db: LecteurSql, filId: string, code: 'T53' | 'T63' = 'T53'): Promise<FicheAExecuter | null> {
  return (await fichesAvecGeste(db, sql`f.geste_id is null and f.faite_par_service and dd.fil_id = ${filId} and ${SQL_CONFIRMATION_DE_LA_FICHE} = ${code}`))[0] ?? null;
}
// Écran (lib/gestes-page.ts modesDesFiches) : même définition que l'exécuteur. `filConnu` : la réponse à la cliente a une conversation sûre.
export async function filsConnusDesFiches(db: LecteurSql, ids: readonly number[]): Promise<Map<number, { filConnu: boolean }>> {
  if (ids.length === 0) return new Map();
  const l = await fichesAvecGeste(db, sql`f.id in (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`);
  return new Map(l.map((f) => [f.id, { filConnu: f.filId !== null && f.decisionId !== null && f.messageGmail !== null }]));
}

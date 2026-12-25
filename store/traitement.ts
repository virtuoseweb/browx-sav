// Traiter une exception, acquitter une alerte (lot L11, docs/application.md §3) : deux gestes de l'équipe, de simples ÉTATS DE VUE. Rien n'est
// envoyé, aucun réglage ne change : toute adresse autorisée peut les faire (la session est relue par la Server Action, jamais ici).
// Jamais lus par le moteur : `deja_decide`, canvas, disjoncteur, veille, récapitulatif, rapport, diffusion des alertes ignorent exceptions_traitees,
// alertes.acquittee_le et alertes.acquittee_par (store/traitement.test.ts le garde : grep des sources, comptes du canvas et disjoncteur inchangés).
// Acquitter une alerte de disjoncteur ou `controle_en_echec` ne rouvre ni ne ferme aucun flux : le disjoncteur reste dans Réglages, avec sa case.
// Chaque geste écrit sa ligne de `journal_reglages` dans la même transaction, seulement si une ligne a changé (idempotent) ; ni adresse de cliente
// ni texte : l'identifiant de la ligne, et avant/après en codes.
import { and, eq, inArray, isNotNull, isNull, like, not, sql } from 'drizzle-orm';
import type { Db } from './db.ts';
import { RefusReglage, exigerAuteur } from './reglages.ts';
import { alertes, decisions, dossiers, exceptionsTraitees, journalReglages } from './schema.ts';
import { MOTIF_VERSION_REJEU } from './tableau.ts';

export type CodeRefusTraitement = 'auteur_invalide' | 'id_invalide' | 'pas_une_exception' | 'alerte_inconnue';

// Code court seulement : l'application l'affiche tel quel (comme RefusReglage).
export class RefusTraitement extends Error {
  code: CodeRefusTraitement;
  constructor(code: CodeRefusTraitement) {
    super(`traitement refusé (${code})`);
    this.name = 'RefusTraitement';
    this.code = code;
  }
}

export const CLE_EXCEPTION_TRAITEE = 'exception_traitee';
export const CLE_ALERTE_ACQUITTEE = 'alerte_acquittee';

const ID_MAX = 2_147_483_647;
function exigerId(id: number): number {
  if (!Number.isInteger(id) || id < 1 || id > ID_MAX) throw new RefusTraitement('id_invalide');
  return id;
}
function exigerMembre(auteur: string): string {
  try {
    return exigerAuteur(auteur);
  } catch (e) {
    if (e instanceof RefusReglage) throw new RefusTraitement('auteur_invalide');
    throw e;
  }
}

export type IssueTraitement = 'fait' | 'inchange';

// Marque l'exception traitée. Refus : id illisible ; décision absente, de rejeu ou dont la route du jour n'est pas `exception`.
// Une marque ne vaut que si traitee_le >= decide_le : une décision redécidée (requeteDecision, store/db.ts) renouvelle decide_le et périme la marque,
// qui reste en base. `on conflict do update ... where traitee_le < decide_le` la remplace alors ; une marque valable ne bouge pas : la deuxième marque
// ne crée ni ligne ni journal (deux clics, ou deux membres en même temps).
export async function marquerTraitee(db: Db, d: { auteur: string; decisionId: number }): Promise<IssueTraitement> {
  const auteur = exigerMembre(d.auteur);
  const id = exigerId(d.decisionId);
  return db.transaction(async (tx) => {
    const [cible] = await tx.select({ id: decisions.id }).from(decisions)
      .where(and(eq(decisions.id, id), eq(decisions.routeAujourdhui, 'exception'), not(like(decisions.versionRouteur, MOTIF_VERSION_REJEU))));
    if (cible === undefined) throw new RefusTraitement('pas_une_exception');
    const [ligne] = await tx.insert(exceptionsTraitees).values({ decisionId: id, traiteePar: auteur }).onConflictDoUpdate({
      target: exceptionsTraitees.decisionId,
      set: { traiteeLe: sql`now()`, traiteePar: auteur },
      setWhere: sql`${exceptionsTraitees.traiteeLe} < (select "decide_le" from "decisions" where "id" = ${id})`,
    }).returning({ id: exceptionsTraitees.decisionId });
    if (ligne === undefined) return 'inchange';
    await tx.insert(journalReglages).values({ auteur, cle: CLE_EXCEPTION_TRAITEE, avant: 'a_traiter', apres: 'traitee', motif: `decision ${id}` });
    return 'fait';
  });
}

// Revue de l'intégration (2026-11-21) : « Réclamation réglée » (store/suivi-reclamation.ts reglerReclamation) règle aussi les exceptions écrites sur ce
// ticket (clé `ticket:<id>:…`, motifs `motifs`), dans la transaction de l'appelant, avec la même marque et le même journal que marquerTraitee ; une
// marque encore valable ne bouge pas. Rend le nombre d'exceptions réglées. Ici, parce que ce module est le seul à écrire les états de vue.
export async function reglerExceptionsDuTicket(tx: Pick<Db, 'select' | 'insert'>, d: { auteur: string; ticketId: number; motifs: readonly string[] }): Promise<number> {
  const ouvertes = await tx.select({ id: decisions.id }).from(decisions)
    .where(and(like(decisions.messageGmail, `ticket:${d.ticketId}:%`), inArray(decisions.motif, [...d.motifs]), eq(decisions.routeAujourdhui, 'exception'),
      not(like(decisions.versionRouteur, MOTIF_VERSION_REJEU)),
      sql`not exists (select 1 from ${exceptionsTraitees} x where x.decision_id = ${decisions.id} and x.traitee_le >= ${decisions.decideLe})`));
  for (const o of ouvertes) {
    await tx.insert(exceptionsTraitees).values({ decisionId: o.id, traiteePar: d.auteur })
      .onConflictDoUpdate({ target: exceptionsTraitees.decisionId, set: { traiteeLe: sql`now()`, traiteePar: d.auteur } });
    await tx.insert(journalReglages).values({ auteur: d.auteur, cle: CLE_EXCEPTION_TRAITEE, avant: 'a_traiter', apres: 'traitee', motif: `decision ${o.id}` });
  }
  return ouvertes.length;
}

// Rouvre une exception marquée (supprime la marque VALABLE). Une suite dérivée (réponse envoyée) ne se rouvre pas : elle n'a pas de marque ; une marque
// périmée (décision redécidée depuis) n'est plus visible : rien à rouvrir, ni suppression ni journal.
export async function rouvrirException(db: Db, d: { auteur: string; decisionId: number }): Promise<IssueTraitement> {
  const auteur = exigerMembre(d.auteur);
  const id = exigerId(d.decisionId);
  return db.transaction(async (tx) => {
    const [ligne] = await tx.delete(exceptionsTraitees)
      .where(and(eq(exceptionsTraitees.decisionId, id), sql`${exceptionsTraitees.traiteeLe} >= (select "decide_le" from "decisions" where "id" = ${id})`)).returning({ id: exceptionsTraitees.decisionId });
    if (ligne === undefined) return 'inchange';
    await tx.insert(journalReglages).values({ auteur, cle: CLE_EXCEPTION_TRAITEE, avant: 'traitee', apres: 'a_traiter', motif: `decision ${id}` });
    return 'fait';
  });
}

// Acquitte une alerte : un seul UPDATE pose l'heure et l'adresse, seulement si elle n'est pas déjà acquittée (la première adresse reste).
export async function acquitterAlerte(db: Db, d: { auteur: string; alerteId: number }): Promise<IssueTraitement> {
  const auteur = exigerMembre(d.auteur);
  const id = exigerId(d.alerteId);
  return db.transaction(async (tx) => {
    const [ligne] = await tx.update(alertes).set({ acquitteeLe: sql`now()`, acquitteePar: auteur }).where(and(eq(alertes.id, id), isNull(alertes.acquitteeLe))).returning({ id: alertes.id });
    if (ligne === undefined) {
      const [existe] = await tx.select({ id: alertes.id }).from(alertes).where(eq(alertes.id, id));
      if (existe === undefined) throw new RefusTraitement('alerte_inconnue');
      return 'inchange';
    }
    await tx.insert(journalReglages).values({ auteur, cle: CLE_ALERTE_ACQUITTEE, avant: 'non_acquittee', apres: 'acquittee', motif: `alerte ${id}` });
    return 'fait';
  });
}

// Marque valable d'une décision (en-tête du dossier) : qui et quand, ou null. Valable : traitee_le >= decide_le (store/tableau.ts, marqueEnBase).
export async function marqueDeLaDecision(db: Pick<Db, 'select'>, decisionId: number): Promise<{ par: string; le: Date } | null> {
  const [m] = await db.select({ par: exceptionsTraitees.traiteePar, le: exceptionsTraitees.traiteeLe }).from(exceptionsTraitees)
    .innerJoin(decisions, eq(decisions.id, exceptionsTraitees.decisionId))
    .where(and(eq(exceptionsTraitees.decisionId, decisionId), sql`${exceptionsTraitees.traiteeLe} >= ${decisions.decideLe}`));
  return m ?? null;
}

// « C'est réglé » sur une ou plusieurs demandes (NOTIFICATIONS-1215, Simon, 2026-12-15 : « l'utilisateur puisse indiquer quand il est clôturé ») :
// dans une transaction par demande, chaque exception encore à traiter est marquée traitée (même marque et même journal que marquerTraitee) et la
// demande est close (`clos_le`), journalisée `demande_reglee`. Une demande déjà close sans exception ouverte ne bouge pas, sauf si un message est
// parti ou arrivé depuis (REGLEES-JUSTES-1222 : elle est ressortie de « Réglées », le geste l'y remet). Rouvrir retire `clos_le`.
export const CLE_DEMANDE_REGLEE = 'demande_reglee';
export const CLE_DEMANDE_ROUVERTE = 'demande_rouverte';
export const REGLER_MAX = 100;

// `service` : le passage range seul une demande satisfaite (CLOTURE-SATISFAITE-1225, jobs/cloture-satisfaite.ts).
export async function reglerDemandes(db: Db, d: { auteur: string; dossierIds: number[] }): Promise<number> {
  const auteur = d.auteur === 'service' ? 'service' : exigerMembre(d.auteur);
  const ids = [...new Set(d.dossierIds.filter((i) => Number.isInteger(i) && i > 0 && i <= 2_147_483_647))].slice(0, REGLER_MAX);
  let reglees = 0;
  for (const id of ids) {
    reglees += await db.transaction(async (tx) => {
      const ouvertes = await tx.select({ id: decisions.id }).from(decisions)
        .where(and(eq(decisions.dossierId, id), eq(decisions.routeAujourdhui, 'exception'), not(like(decisions.versionRouteur, MOTIF_VERSION_REJEU)),
          sql`not exists (select 1 from ${exceptionsTraitees} x where x.decision_id = ${decisions.id} and x.traitee_le >= ${decisions.decideLe})`));
      for (const o of ouvertes) {
        await tx.insert(exceptionsTraitees).values({ decisionId: o.id, traiteePar: auteur })
          .onConflictDoUpdate({ target: exceptionsTraitees.decisionId, set: { traiteeLe: sql`now()`, traiteePar: auteur } });
        await tx.insert(journalReglages).values({ auteur, cle: CLE_EXCEPTION_TRAITEE, avant: 'a_traiter', apres: 'traitee', motif: `decision ${o.id}` });
      }
      const [close] = await tx.update(dossiers).set({ closLe: sql`now()` }).where(and(eq(dossiers.id, id), sql`(${dossiers.closLe} is null
        or exists (select 1 from "dossiers_fils" "df" join "fils" "f" on "f"."id" = "df"."fil_id" where "df"."dossier_id" = ${id} and "f"."dernier_message_le" > ${dossiers.closLe})
        or exists (select 1 from "envois" "e" where "e"."dossier_id" = ${id} and "e"."cree_le" > ${dossiers.closLe})
        or exists (select 1 from "envois_manuels" "em" where "em"."dossier_id" = ${id} and "em"."cree_le" > ${dossiers.closLe})
        or exists (select 1 from "tickets_manuels" "tm" where "tm"."dossier_id" = ${id} and "tm"."cree_le" > ${dossiers.closLe}))`)).returning({ id: dossiers.id });
      if (close === undefined && ouvertes.length === 0) return 0;
      await tx.insert(journalReglages).values({ auteur, cle: CLE_DEMANDE_REGLEE, avant: 'ouverte', apres: 'reglee', motif: `dossier ${id}` });
      return 1;
    });
  }
  return reglees;
}

export async function rouvrirDemande(db: Db, d: { auteur: string; dossierId: number }): Promise<boolean> {
  const auteur = exigerMembre(d.auteur);
  return db.transaction(async (tx) => {
    const [l] = await tx.update(dossiers).set({ closLe: null }).where(and(eq(dossiers.id, d.dossierId), isNotNull(dossiers.closLe))).returning({ id: dossiers.id });
    if (l === undefined) return false;
    await tx.insert(journalReglages).values({ auteur, cle: CLE_DEMANDE_ROUVERTE, avant: 'reglee', apres: 'ouverte', motif: `dossier ${d.dossierId}` });
    return true;
  });
}

// REGLEES-JUSTES-1222 : défait une clôture en bloc. `clos_le` retiré, et seulement les marques posées par la même transaction de clôture (reglerDemandes : même now()).
// `service` : le passage le fait seul (Brow.X, 2026-12-22 : « je veux que ça soit automatique »).
export async function rouvrirDemandesCloses(db: Db, d: { auteur: string; dossierIds: readonly number[] }): Promise<number> {
  const auteur = d.auteur === 'service' ? 'service' : exigerMembre(d.auteur);
  if (d.dossierIds.length === 0) return 0;
  return db.transaction(async (tx) => {
    const cibles = [...new Set(d.dossierIds)];
    await tx.delete(exceptionsTraitees).where(sql`exists (select 1 from "decisions" "dx" join "dossiers" "do" on "do"."id" = "dx"."dossier_id"
      where "dx"."id" = ${exceptionsTraitees.decisionId} and "do"."clos_le" = ${exceptionsTraitees.traiteeLe} and ${inArray(sql`"do"."id"`, cibles)})`);
    const l = await tx.update(dossiers).set({ closLe: null }).where(and(inArray(dossiers.id, cibles), isNotNull(dossiers.closLe))).returning({ id: dossiers.id });
    if (l.length > 0) await tx.insert(journalReglages).values(l.map((x) => ({ auteur, cle: CLE_DEMANDE_ROUVERTE, avant: 'reglee', apres: 'ouverte', motif: `dossier ${x.id}` })));
    return l.length;
  });
}

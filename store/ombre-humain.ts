// Route d'ombre « première lecture » : seul module d'accès aux tables routes_ombre et essais_ombre (store/schema-ombre.ts), avec jobs/ombre-humain.ts (calcul) et
// scripts/mesure-ombre.ts (lecture). Ni l'application, ni jobs/actions.ts, ni le disjoncteur, ni le canvas ne l'importent (garde de source,
// jobs/ombre-isolement.test.ts). Interrupteur `ombre_humain_active` : 'oui' exact ouvre, toute autre valeur ou l'absence coupe ; il n'est pas
// réglable depuis l'application (absent de CLES_REGLABLES), seule l'administration le pose en base.
import { and, asc, eq, gt, inArray, isNull, like, lt, not, or, sql } from 'drizzle-orm';
import type { Db, Observation } from './db.ts';
import { requeteParametre } from './db.ts';
import { decisions, observationsColis } from './schema.ts';
import { essaisOmbre, routesOmbre } from './schema-ombre.ts';
import { PREFIXES_EXECUTEUR, decisionDeLExecuteur } from './tableau.ts';

type Lecture = Pick<Db, 'select'>;

export const CLE_OMBRE = 'ombre_humain_active';

export const ombreOuverteDeValeur = (valeur: string | null | undefined): boolean => valeur === 'oui';

export async function lireInterrupteurOmbre(db: Lecture): Promise<boolean> {
  const [ligne] = await requeteParametre(db, CLE_OMBRE);
  return ombreOuverteDeValeur(ligne?.valeur);
}

// Migration 0023 appliquée ? Le pas d'ombre ne migre jamais (le passage le fait) : table absente, il sort sans rien faire.
export async function tableOmbrePresente(db: Pick<Db, 'execute'>): Promise<boolean> {
  const lignes = await db.execute(sql`select to_regclass('public.routes_ombre') is not null as ok`);
  return (lignes as unknown as { ok: boolean }[])[0]?.ok === true;
}

// Décision antérieure du même fil qui compte comme une décision du routeur : ni exécuteur (envoi:, ticket:, decision:, manuel:), ni rejeu.
const RE_EXECUTEUR = `^(${PREFIXES_EXECUTEUR.join('|')}):`;
const premiereDuFil = sql`not exists (select 1 from ${decisions} as "anterieure" where "anterieure"."fil_id" = ${decisions.filId}
  and "anterieure"."id" < ${decisions.id} and "anterieure"."message_gmail" !~ ${RE_EXECUTEUR} and "anterieure"."version_routeur" not like ${'%-rejeu'})`;
const sansLigneOmbre = sql`not exists (select 1 from ${routesOmbre} where ${routesOmbre.decisionId} = ${decisions.id})`;

// Au-delà, une cible sans issue n'est plus retentée (abandonnée, comptée par scripts/mesure-ombre.ts).
export const ESSAIS_OMBRE_MAX = 3;

// Cibles : décisions réelles exception/fil_humain de moins de `jours` jours, PREMIÈRE décision du routeur de leur fil, sans ligne d'ombre, tentées
// moins de ESSAIS_OMBRE_MAX fois ; les moins tentées d'abord (une cible sans issue cède sa place), puis les plus anciennes, au plus `limite`.
export function requeteCiblesOmbre(db: Lecture, o: { jours: number; limite: number }) {
  return db.select({ decisionId: decisions.id, filId: decisions.filId, messageGmail: decisions.messageGmail, versionRouteur: decisions.versionRouteur })
    .from(decisions)
    .leftJoin(essaisOmbre, eq(essaisOmbre.decisionId, decisions.id))
    .where(and(
      eq(decisions.motif, 'fil_humain'), eq(decisions.route, 'exception'), not(decisionDeLExecuteur),
      not(like(decisions.versionRouteur, '%-rejeu')), not(like(decisions.versionRouteur, '%+fil:%')),
      gt(decisions.decideLe, sql`now() - make_interval(days => ${o.jours}::int)`),
      premiereDuFil, sansLigneOmbre, or(isNull(essaisOmbre.essais), lt(essaisOmbre.essais, ESSAIS_OMBRE_MAX)),
    ))
    .orderBy(sql`coalesce(${essaisOmbre.essais}, 0)`, asc(decisions.decideLe), asc(decisions.id))
    .limit(o.limite);
}

// Une tentative de plus pour chaque cible retenue, avant le calcul : un plantage compte aussi.
export async function noterEssais(db: Pick<Db, 'insert'>, decisionIds: readonly number[]): Promise<void> {
  if (decisionIds.length === 0) return;
  await db.insert(essaisOmbre).values(decisionIds.map((decisionId) => ({ decisionId, essais: 1 })))
    .onConflictDoUpdate({ target: essaisOmbre.decisionId, set: { essais: sql`${essaisOmbre.essais} + 1`, derniereTentative: sql`now()` } });
}

export type LigneOmbre = typeof routesOmbre.$inferInsert;

// Premier calcul gagnant : une ligne déjà écrite pour la décision n'est jamais remplacée. true si la ligne est neuve.
export async function ecrireOmbre(db: Pick<Db, 'insert'>, ligne: LigneOmbre): Promise<boolean> {
  const ecrites = await db.insert(routesOmbre).values(ligne).onConflictDoNothing({ target: routesOmbre.decisionId }).returning({ id: routesOmbre.decisionId });
  return ecrites.length > 0;
}

// Observations existantes, en lecture seule (le passage réel est seul à les écrire : un autre `instant` fausserait son immobilité A2).
export async function lireObservations(db: Lecture, commandes: string[]): Promise<Observation[]> {
  const sortie: Observation[] = [];
  for (let i = 0; i < commandes.length; i += 500) {
    const lot = commandes.slice(i, i + 500);
    if (lot.length > 0) sortie.push(...await db.select().from(observationsColis).where(inArray(observationsColis.commande, lot)));
  }
  return sortie;
}

// Lecture pour scripts/mesure-ombre.ts : toutes les lignes, codes seulement, avec la date de la décision réelle (délai de lecture de l'ombre).
export function requeteRoutesOmbre(db: Lecture) {
  return db.select({
    decisionId: routesOmbre.decisionId, filId: routesOmbre.filId, memeMessage: routesOmbre.memeMessage, route: routesOmbre.route,
    codeMessage: routesOmbre.codeMessage, motif: routesOmbre.motif, flux: routesOmbre.flux, sansClassifieur: routesOmbre.sansClassifieur,
    reponseEquipeGmailId: routesOmbre.reponseEquipeGmailId, reponseEquipeLe: routesOmbre.reponseEquipeLe, source: routesOmbre.source,
    versionOmbre: routesOmbre.versionOmbre, decideLe: decisions.decideLe, calculeLe: routesOmbre.calculeLe,
  }).from(routesOmbre).innerJoin(decisions, eq(decisions.id, routesOmbre.decisionId))
    .orderBy(asc(routesOmbre.calculeLe), asc(routesOmbre.decisionId));
}

// Cibles abandonnées (ESSAIS_OMBRE_MAX tentatives sans ligne d'ombre) : la mesure les compte, pour qu'une perte ne passe jamais en silence.
export function requeteAbandonsOmbre(db: Lecture) {
  return db.select({ decisionId: essaisOmbre.decisionId, essais: essaisOmbre.essais, derniereTentative: essaisOmbre.derniereTentative })
    .from(essaisOmbre)
    .where(and(sql`${essaisOmbre.essais} >= ${ESSAIS_OMBRE_MAX}`, sql`not exists (select 1 from ${routesOmbre} where ${routesOmbre.decisionId} = ${essaisOmbre.decisionId})`))
    .orderBy(asc(essaisOmbre.decisionId));
}

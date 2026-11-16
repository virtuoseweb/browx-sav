// Lecture de l'onglet « Simulé » de Demandes (lot L3, docs/ux-equipe.md « Simulé ») : base seule, aucun appel externe, aucune écriture. Vue NON exclusive : une
// demande y figure en plus de son onglet (groupeEnBase, GroupeDemandes et les comptes des quatre onglets n'en savent rien). Concordance sur base :
// lib/simule-base.spec.ts (le compte de l'onglet est une requête SQL indépendante).
//
// Portée : toutes les demandes qui ne sont pas des e-mails ignorés (exclueEnBase) et qui ont au moins une décision du routeur (lue ou simulée).
// Décision simulée d'une demande (decisionSimuleeEnBase) : la simulation du rang le plus récent (table `simulations`, lue ici comme store/revue-simulations.ts
// lireCartes : par la décision de départ de la simulation). « Le plus récent » : la réponse de l'équipe la plus récente (à défaut le message simulé, puis le calcul), puis le
// rang le plus haut : un rang n'est comparable qu'au sein d'une conversation, et une demande peut en avoir plusieurs ; à défaut la dernière décision du routeur qui a vraiment lu le message (motif ni `fil_humain`,
// ni `lecture_impossible`) ; sinon null (« pas encore simulée »). Codes et dates seulement, aucun texte de cliente.
import { and, eq, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Db } from '../../store/db.ts';
import { dossiers } from '../../store/schema.ts';
import { MOTIFS_SANS_LECTURE } from '../../store/dernier-auteur.ts';
import { PAR_PAGE, conditionSujet, dateDemandeEnBase, exclueEnBase, routeurSql, sourceDateEnBase, sujetEnBase } from './demandes-base.ts';
import type { SourceDate } from './demandes-base.ts';
import { bilanSimule, decisionSimuleeLue } from './simule.ts';
import type { BilanSimule, DecisionSimulee } from './simule.ts';

const enDate = (v: unknown): Date => (v instanceof Date ? v : new Date(String(v)));
const motifsSansLecture = ['fil_humain', ...MOTIFS_SANS_LECTURE].map((m) => `'${m}'`).join(', ');

const simulation = `(select jsonb_build_object('source', 'simulation', 'route', "sm"."route", 'aujourdhui', "sm"."route_aujourdhui", 'motif', "sm"."motif",
    'code', "sm"."code_message", 'actions', "sm"."actions")
  from "simulations" "sm" join "decisions" "dsm" on "dsm"."id" = "sm"."decision_id" where "dsm"."dossier_id" = "dossiers"."id"
  order by coalesce("sm"."reponse_equipe_le", "sm"."message_le", "sm"."calcule_le") desc, "sm"."rang" desc, "sm"."calcule_le" desc, "sm"."id" desc limit 1)`;
const lecture = `(select jsonb_build_object('source', 'decision', 'route', "dl"."route", 'aujourdhui', "dl"."route_aujourdhui", 'motif', "dl"."motif",
    'code', "dl"."code_message", 'actions', "dl"."actions")
  from "decisions" "dl" where "dl"."dossier_id" = "dossiers"."id" and ${routeurSql('dl')} and "dl"."motif" not in (${motifsSansLecture})
  order by "dl"."decide_le" desc, "dl"."id" desc limit 1)`;
export const decisionSimuleeEnBase = sql.raw(`coalesce(${simulation}, ${lecture})`) as SQL<unknown>;

export const simuleeEnBase = sql<boolean>`(not ${exclueEnBase} and exists (select 1 from "decisions" "dpo" where "dpo"."dossier_id" = "dossiers"."id" and ${sql.raw(routeurSql('dpo'))}))`;

// Comptes de l'onglet : une requête groupée (jamais une ligne par demande), la classification se fait ensuite sur les quelques décisions distinctes.
export async function lireBilanSimule(db: Pick<Db, 'select'>, sujet: string | null): Promise<BilanSimule> {
  const l = await db.select({ d: decisionSimuleeEnBase, n: sql<number>`count(*)`.mapWith(Number) }).from(dossiers)
    .where(and(simuleeEnBase, conditionSujet(sujet))).groupBy(sql`1`);
  return bilanSimule(l.map((x) => ({ d: decisionSimuleeLue(x.d), n: x.n })));
}

export interface LigneSimulee {
  id: number;
  client: string | null; // empreinte du demandeur, jamais l'adresse : sert au nom de la cliente, comme dans les autres onglets
  commande: string | null;
  sujet: string | null;
  recuLe: Date;
  recuSource: SourceDate;
  decision: DecisionSimulee | null;
}

// Une page de l'onglet, les plus récentes d'abord (la date de la demande, comme les autres onglets).
export async function lireLignesSimulees(db: Pick<Db, 'select'>, sujet: string | null, page: number): Promise<{ lignes: LigneSimulee[]; suivante: boolean }> {
  const l = await db.select({ id: dossiers.id, client: dossiers.demandeurHache, commande: dossiers.commande, sujet: sujetEnBase, recuLe: dateDemandeEnBase.mapWith(enDate), recuSource: sourceDateEnBase, d: decisionSimuleeEnBase })
    .from(dossiers).where(and(simuleeEnBase, conditionSujet(sujet)))
    .orderBy(sql`${dateDemandeEnBase} desc`, sql`${dossiers.id} desc`).limit(PAR_PAGE + 1).offset((page - 1) * PAR_PAGE);
  return {
    lignes: l.slice(0, PAR_PAGE).map((x) => ({ id: x.id, client: x.client, commande: x.commande, sujet: x.sujet, recuLe: x.recuLe, recuSource: x.recuSource, decision: decisionSimuleeLue(x.d) })),
    suivante: l.length > PAR_PAGE,
  };
}

// La même décision simulée pour UNE demande : la page d'une demande lit la règle de l'onglet, jamais une seconde (« Ce qui manque pour qu'il réponde seul »,
// bouton « Voir la réponse que le service aurait écrite »). null : pas encore simulée, ou demande inconnue.
export async function lireDecisionSimulee(db: Pick<Db, 'select'>, dossierId: number): Promise<DecisionSimulee | null> {
  const l = await db.select({ d: decisionSimuleeEnBase }).from(dossiers).where(eq(dossiers.id, dossierId));
  return l.length === 0 ? null : decisionSimuleeLue(l[0]!.d);
}

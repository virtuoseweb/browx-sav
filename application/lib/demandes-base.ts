// Lecture de la liste des demandes de l'équipe (lot U4, docs/ux-equipe.md §3.2) : base seule, aucun appel externe. Le groupe (À vous de
// répondre, Le service s’en occupe, Réglées) et le sujet sont des colonnes SQL calculées, pour filtrer et compter AVANT la pagination ; la page
// d'une demande lit son groupe par la même expression (faitsDeLaDemande) : une seule définition.
//
// Priorité du groupe (la première qui s'applique) :
//   1. À vous de répondre : une décision « à vous » du jour sans suite ni marque (la même condition que l'écran Aujourd'hui et que /exceptions :
//      conditionsFile avec exception, et exceptionNonTraitee de store/tableau.ts) ;
//   2. Réglées : demande close (clos_le, ou sans message depuis JOURS_CLOTURE_DOSSIER jours, la règle d'estClos), ou dont la dernière décision
//      a été marquée « C'est réglé » sans rien de nouveau depuis ;
//   3. À vous de répondre : un fil pris par « Je m'en occupe » (fils.etat HUMAIN et dernier geste du journal `main_prise`, comme etatsMain), tant
//      qu'aucune réponse n'est partie ou prévue depuis le dernier message lu (sinon la demande attend la cliente, rien à répondre) ; un fil HUMAIN
//      parce que l'équipe a répondu dans Gmail n'attend rien d'elle tant que la cliente n'a pas récrit ;
//   4. Le service s'en occupe : le reste.
// Ces fonctions ne lisent que des identifiants, des codes et des dates ; aucun texte de cliente.
import { and, desc, eq, inArray, isNotNull, like, lte, not, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Db } from '../../store/db.ts';
import { JOURS_CLOTURE_DOSSIER } from '../../store/dossiers.ts';
import { CLE_MAIN_PRISE, CLE_MAIN_RENDUE } from '../../store/reglages.ts';
import { decisions, dossiers } from '../../store/schema.ts';
import { MOTIF_VERSION_REJEU, SANS_FILTRE, conditionsFile, exceptionNonTraitee, marqueEnBase } from '../../store/tableau.ts';
import type { GroupeDemandes } from './vocabulaire-equipe.ts';
import { FLUX_SUJET, INTENTIONS_AUTRE, SUJET_AUTRE_CLE, SUJET_QUESTION } from './demandes.ts';

const JOUR_MS = 86_400_000;
export const PAR_PAGE = 50;

const horsRejeu = not(like(decisions.versionRouteur, MOTIF_VERSION_REJEU));
// La demande de la requête englobante, écrite en entier : en colonne d'une requête sur une seule table, drizzle écrirait `"id"`, qui dans une
// sous-requête se lie à la table la plus proche (« fils », « decisions »). Garde : lib/demandes.spec.ts.
const DOSSIER = sql.raw('"dossiers"."id"');
const litteral = (v: string): SQL => sql.raw(`'${v.replace(/'/g, "''")}'`); // constantes du code seulement, jamais une valeur reçue

// Une décision « à vous » en attente sur la demande.
export const exceptionEnAttenteEnBase = sql<boolean>`exists (select 1 from ${decisions} where ${decisions.dossierId} = ${DOSSIER} and ${conditionsFile({ ...SANS_FILTRE, exception: true })} and ${exceptionNonTraitee})`;

// Close : la règle d'estClos (store/dossiers.ts), la borne passant par l'encodage de la colonne.
export const closeEnBase = (maintenant: Date): SQL =>
  or(isNotNull(dossiers.closLe), lte(dossiers.majLe, new Date(maintenant.getTime() - JOURS_CLOTURE_DOSSIER * JOUR_MS)))!;

// La dernière décision (hors rejeu) de la demande est marquée « C'est réglé » (store/tableau.ts, marqueEnBase : une marque postérieure à elle).
export const derniereMarqueeEnBase = sql<boolean>`exists (select 1 from ${decisions} where ${decisions.dossierId} = ${DOSSIER} and ${horsRejeu} and ${marqueEnBase}
  and not exists (select 1 from "decisions" "d2" where "d2"."dossier_id" = ${DOSSIER} and "d2"."version_routeur" not like ${MOTIF_VERSION_REJEU}
    and ("d2"."decide_le", "d2"."id") > (${decisions.decideLe}, ${decisions.id})))`;

// Un fil de la demande pris par « Je m'en occupe » : HUMAIN, et le dernier geste du journal sur ce fil est la prise. Le motif du journal est
// `fil <16 premiers caractères hex du sha256 de l'id>` (store/reglages.ts, empreinteFil) ; test de concordance : lib/demandes.spec.ts.
export const MOTIF_FIL_SQL = `'fil ' || left(encode(sha256(convert_to("f"."id", 'UTF8')), 'hex'), 16)`;
export const priseEnBase = sql<boolean>`exists (select 1 from "dossiers_fils" "df" join "fils" "f" on "f"."id" = "df"."fil_id"
  where "df"."dossier_id" = ${DOSSIER} and "f"."etat" = 'HUMAIN'
  and (select "j"."cle" from "journal_reglages" "j" where "j"."cle" in (${litteral(CLE_MAIN_PRISE)}, ${litteral(CLE_MAIN_RENDUE)})
    and "j"."motif" = ${sql.raw(MOTIF_FIL_SQL)} order by "j"."id" desc limit 1) = ${litteral(CLE_MAIN_PRISE)})`;

// Une réponse (du service ou de l'équipe, ni annulée ni en échec) partie ou prévue après la dernière décision de la demande. Alias écrits en entier
// (voir sujetEnBase).
const derniereDecisionSql = `(select max("dm"."decide_le") from "decisions" "dm" where "dm"."dossier_id" = "dossiers"."id" and "dm"."version_routeur" not like '${MOTIF_VERSION_REJEU.replace(/'/g, "''")}')`;
export const reponseDepuisEnBase = sql.raw(`(exists (select 1 from "envois" "re" where "re"."dossier_id" = "dossiers"."id" and "re"."statut" not in ('annule', 'echec')
    and coalesce("re"."envoye_le", "re"."cree_le") > ${derniereDecisionSql})
  or exists (select 1 from "envois_manuels" "rm" where "rm"."dossier_id" = "dossiers"."id" and "rm"."statut" not in ('annule', 'echec')
    and coalesce("rm"."envoye_le", "rm"."cree_le") > ${derniereDecisionSql}))`) as SQL<boolean>;

export const groupeEnBase = (maintenant: Date): SQL<GroupeDemandes> => sql<GroupeDemandes>`(case
  when ${exceptionEnAttenteEnBase} then 'aVous'
  when (${closeEnBase(maintenant)}) or ${derniereMarqueeEnBase} then 'reglees'
  when ${priseEnBase} and not ${reponseDepuisEnBase} then 'aVous'
  else 'service' end)`;

// Sujet : la dernière décision (hors rejeu) de la demande, même règle que cleSujet (lib/demandes.ts) ; sans décision, le sujet du flux.
// Noms écrits en entier avec un alias (« dsu ») : dans la liste des colonnes d'une requête sur une seule table, drizzle écrit les colonnes SANS
// leur table ; `decisions.dossier_id = dossiers.id` devenait `"dossier_id" = "id"`, vrai pour toute décision (garde : lib/demandes.spec.ts).
const casFlux = sql.raw(`case "dossiers"."flux" ${Object.entries(FLUX_SUJET).map(([f, s]) => `when '${f}' then '${s}'`).join(' ')} end`);
export const sujetEnBase = sql<string | null>`coalesce((select case
    when ("dsu"."intention_a" = 'hors_perimetre' and ("dsu"."intention_b" is null or "dsu"."intention_b" = 'hors_perimetre'))
      or ("dsu"."intention_a" is null and "dsu"."intention_b" = 'hors_perimetre') then ${litteral(SUJET_QUESTION)}
    else coalesce("dsu"."intention_a", "dsu"."intention_b") end
  from "decisions" "dsu" where "dsu"."dossier_id" = "dossiers"."id" and "dsu"."version_routeur" not like ${MOTIF_VERSION_REJEU}
  order by "dsu"."decide_le" desc, "dsu"."id" desc limit 1), ${casFlux})`;

export function conditionSujet(sujet: string | null): SQL | undefined {
  if (sujet === null) return undefined;
  if (sujet === SUJET_AUTRE_CLE) return sql`(${sujetEnBase} is null or ${sujetEnBase} in (${sql.join(INTENTIONS_AUTRE.map(litteral), sql`, `)}))`;
  return sql`${sujetEnBase} = ${sujet}`;
}

export interface LigneDemande {
  id: number;
  client: string | null; // empreinte du demandeur, jamais l'adresse
  commande: string | null;
  majLe: Date;
  etat: string;
  groupe: GroupeDemandes;
  sujet: string | null;
  prise: boolean; // une conversation prise par « Je m'en occupe »
}

export function requeteDemandes(db: Pick<Db, 'select'>, groupe: GroupeDemandes, sujet: string | null, maintenant: Date, limite: number, decalage: number) {
  return db.select({
    id: dossiers.id, client: dossiers.demandeurHache, commande: dossiers.commande, majLe: dossiers.majLe, etat: dossiers.etat,
    groupe: groupeEnBase(maintenant), sujet: sujetEnBase, prise: priseEnBase,
  }).from(dossiers)
    .where(and(sql`${groupeEnBase(maintenant)} = ${groupe}`, conditionSujet(sujet)))
    .orderBy(desc(dossiers.majLe), desc(dossiers.id)).limit(limite).offset(decalage);
}

export function requeteComptesDemandes(db: Pick<Db, 'select'>, sujet: string | null, maintenant: Date) {
  const g = groupeEnBase(maintenant);
  return db.select({ groupe: g, n: sql<number>`count(*)`.mapWith(Number) }).from(dossiers).where(conditionSujet(sujet)).groupBy(sql`1`);
}

// Numéros de commande cités par les décisions des demandes (pour retrouver le nom de la cliente dans Shopify, lib/noms-clients.ts).
export function requeteNumerosCites(db: Pick<Db, 'select'>, ids: number[]) {
  return db.select({ dossierId: decisions.dossierId, retenu: decisions.numeroRetenu, extraits: decisions.numerosExtraits })
    .from(decisions).where(and(inArray(decisions.dossierId, ids), horsRejeu));
}

export async function lireDemandes(db: Pick<Db, 'select'>, groupe: GroupeDemandes, sujet: string | null, maintenant: Date, page: number) {
  const lues = (await requeteDemandes(db, groupe, sujet, maintenant, PAR_PAGE + 1, (page - 1) * PAR_PAGE)) as LigneDemande[];
  return { lignes: lues.slice(0, PAR_PAGE), suivante: lues.length > PAR_PAGE };
}

export async function compterDemandes(db: Pick<Db, 'select'>, sujet: string | null, maintenant: Date): Promise<Record<GroupeDemandes, number>> {
  const comptes: Record<GroupeDemandes, number> = { aVous: 0, service: 0, reglees: 0 };
  for (const l of await requeteComptesDemandes(db, sujet, maintenant)) comptes[l.groupe as GroupeDemandes] = l.n;
  return comptes;
}

// Groupe et sujet d'UNE demande (page d'une demande, titre de l'onglet), lus par les mêmes expressions que la liste.
export async function faitsDeLaDemande(db: Pick<Db, 'select'>, id: number, maintenant: Date): Promise<{ groupe: GroupeDemandes; sujet: string | null } | null> {
  const [l] = await db.select({ groupe: groupeEnBase(maintenant), sujet: sujetEnBase }).from(dossiers).where(eq(dossiers.id, id));
  return l === undefined ? null : { groupe: l.groupe as GroupeDemandes, sujet: l.sujet };
}

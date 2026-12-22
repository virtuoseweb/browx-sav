// Remettre en attente les demandes closes en bloc à tort (REGLEES-JUSTES-1222, Brow.X, 2026-12-22 : « pourquoi je vois réglés alors que beaucoup étaient simplement
// en attente de réponse client ? »). La clôture du 20 décembre 2026 (lib/clore-anciennes.ts) a rangé en « Réglées » des demandes où nous avions répondu et où la
// cliente n'avait pas encore réécrit. Ici : lesquelles (lecture seule), puis la remise en attente, faite
// seule par le passage (jobs/passage.ts, Brow.X, 2026-12-22 : « je veux que ça soit automatique »), qui défait la clôture et rien d'autre.
//
// Une demande est reprise si elle a été close en bloc (au moins BLOC_MIN demandes closes à moins de 5 minutes d'elle : jamais un « C'est réglé » donné seul), si notre
// réponse est le dernier message, si elle a bougé depuis moins de 30 jours (au-delà elle se ferme seule) et si sa conversation ne continue pas dans une demande plus récente.
// Le geste retire `clos_le` et les marques posées par la même transaction de clôture (même instant exact) ; une marque donnée avant reste. Journalisé `demande_rouverte`.
import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '../../store/db.ts';
import { JOURS_CLOTURE_DOSSIER } from '../../store/dossiers.ts';
import { rouvrirDemandesCloses } from '../../store/regler-demandes.ts';
import { dossiers } from '../../store/schema.ts';
import { envoiIncertainEnBase, exclueEnBase, groupeEnBase, repondueDansGmailEnBase, reponseDepuisEnBase } from './demandes-base.ts';

export const BLOC_MIN = 20;
// Clôtures d'avant la correction seulement : depuis, la clôture en bloc laisse ouvertes les demandes en attente, et un « C'est réglé » donné par l'équipe n'est jamais défait.
export const CLOTURES_AVANT = new Date('2026-12-22T00:00:00Z');

export async function demandesARemettreEnAttente(db: Pick<Db, 'select'>, maintenant: Date = new Date(), avant: Date = CLOTURES_AVANT): Promise<number[]> {
  const borne = new Date(maintenant.getTime() - JOURS_CLOTURE_DOSSIER * 86_400_000).toISOString();
  const l = await db.select({ id: dossiers.id }).from(dossiers).where(and(
    sql`${dossiers.closLe} < ${avant.toISOString()}::timestamptz`, sql`${dossiers.majLe} > ${borne}::timestamptz`,
    sql`(select count(*) from "dossiers" "bloc" where "bloc"."clos_le" between ${dossiers.closLe} - interval '5 minutes' and ${dossiers.closLe} + interval '5 minutes') >= ${BLOC_MIN}`,
    sql`not ${exclueEnBase}`, sql`not ${envoiIncertainEnBase}`, sql`(${reponseDepuisEnBase} or ${repondueDansGmailEnBase})`,
    eq(groupeEnBase(maintenant), 'reglees'),
    // Déjà marquée réglée par une personne avant la clôture en bloc : elle le reste.
    sql`not exists (select 1 from "exceptions_traitees" "xa" join "decisions" "da2" on "da2"."id" = "xa"."decision_id" where "da2"."dossier_id" = "dossiers"."id"
      and "xa"."traitee_le" >= "da2"."decide_le" and "xa"."traitee_le" <> "dossiers"."clos_le")`,
    sql`not exists (select 1 from "dossiers_fils" "dfa2" join "dossiers_fils" "dfb2" on "dfb2"."fil_id" = "dfa2"."fil_id" and "dfb2"."dossier_id" > "dfa2"."dossier_id" where "dfa2"."dossier_id" = "dossiers"."id")`,
  )).orderBy(dossiers.id);
  return l.map((x) => x.id);
}

export async function remettreEnAttente(db: Db, auteur: string, maintenant: Date = new Date(), avant: Date = CLOTURES_AVANT): Promise<number> {
  return rouvrirDemandesCloses(db, { auteur, dossierIds: await demandesARemettreEnAttente(db, maintenant, avant) });
}

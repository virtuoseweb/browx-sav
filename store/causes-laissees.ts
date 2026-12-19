// Pourquoi le service laisse des demandes à l'équipe (POURQUOI-1216, demande de Brow.X du 2026-12-16) : les décisions réelles dont la route du jour est
// l'exception, regroupées par cause (motif), sur une période. Lecture seule, codes et identifiants seulement (aucun texte de cliente) ; la page met les
// mots (application/lib/explications-motifs.ts). Les mêmes demandes reviennent souvent : on compte les décisions et les dossiers distincts.
import { sql } from 'drizzle-orm';
import type { Db } from './db.ts';

export interface CauseLaissee {
  motif: string;
  decisions: number;
  // POURQUOI-1216 : conversations reprises par l'équipe (motif `fil_humain`), comptées sous la cause de leur rejeu en ombre (jouée comme si personne
  // n'avait répondu) : le retrait est la règle, la cause du rejeu dit ce qui aurait encore arrêté le service. CAUSE-MEME-MESSAGE-1219 : la simulation
  // du MÊME message d'abord (la plus récente), sinon la dernière du fil ; avant, un premier message était compté sous la cause d'une suite du fil.
  reprises: number;
  // RATTRAPEES-1219 : demandes décidées en direct par le service (pas une reprise) que la simulation du même message, jouée avec le dernier recours (réponses
  // types choisies par l'IA, modèles appris, base), aurait fait partir : la cause du routeur reste la cause, mais elle n'aurait pas arrêté le service.
  rattrapees: number;
  commeEquipe: number; // COMME-EQUIPE-1219 : la simulation du même message aurait répondu ET le juge la trouve comparable à la réponse de l'équipe
  dossiers: number;
  derniere: Date;
  exemples: number[]; // dossiers les plus récents (au plus 5)
  intentions: { intention: string; n: number }[]; // sujet lu par les deux lecteurs quand ils s'accordent
  // Pièce jointe non demandée : ce que le texte seul aurait donné quand il laisse aussi la demande (simulation du fil, texte_inattendu), les plus fréquents.
  derriere: { motif: string; n: number }[];
}

export async function causesLaissees(db: Pick<Db, 'execute'>, depuis: Date): Promise<CauseLaissee[]> {
  const lignes = (await db.execute(sql`
    with brut as (
      select d0.motif, d0.dossier_id, d0.decide_le, case when d0.intention_a = d0.intention_b then d0.intention_a end as intention,
        (select s.texte_inattendu->>'motif' from simulations s where s.fil_id = d0.fil_id and s.motif = 'piece_jointe_inattendue'
          and s.texte_inattendu->>'route' = 'exception' order by (s.message_gmail = d0.message_gmail) desc, s.calcule_le desc, s.id desc limit 1) as derriere,
        case when d0.motif = 'fil_humain' then (
          select case when s.route = 'exception' and s.motif = 'fil_humain' then 'fil_humain_ombre_non_rejoue'
            -- ETAT-NON-DATE-1219 : l'état du colis a changé après le message, la simulation l'a retiré (core/faits-a-la-date.ts, futurlog_posterieur) ;
            -- en direct, le service lit l'état du moment : ce n'est pas une panne de lecture chez Futurlog.
            when s.route = 'exception' and s.motif = 'etat_non_relu' and s.faits_masques && array['futurlog_posterieur']::text[] then 'fil_humain_ombre_etat_non_date'
            when s.route = 'exception' then s.motif
            when s.route = 'aucune_action' then 'fil_humain_ombre_rien' when s.code_message like 'A%' then 'fil_humain_ombre_repond_appris'
            else 'fil_humain_ombre_repond' end
          from simulations s where s.fil_id = d0.fil_id order by (s.message_gmail = d0.message_gmail) desc, s.calcule_le desc, s.id desc limit 1) end as rejeu
        , case when d0.route <> 'exception' then 'reponse_trouvee_non_ouverte' end as retenue
        , case when d0.motif <> 'fil_humain' and d0.route = 'exception' then coalesce((
          select s.route not in ('exception', 'aucune_action') from simulations s where s.fil_id = d0.fil_id and s.message_gmail = d0.message_gmail
          order by s.calcule_le desc, s.id desc limit 1), false) else false end as rattrapee
        -- COMME-EQUIPE-1219 (Brow.X, 2026-12-19 : « la raison devrait devenir : l'écriture n'est pas ouverte, sinon le service aurait fait comme l'équipe ») :
        -- la simulation la plus récente du MÊME message aurait répondu, et le juge l'a trouvée comparable à la vraie réponse de l'équipe (dernier jugement).
        , coalesce((select s.route not in ('exception', 'aucune_action') and (select c.gravite in ('issue_compatible', 'meme_issue', 'divergence_benigne')
            from concordances c where c.simulation_id = s.id order by c.juge_le desc, c.id desc limit 1)
          from simulations s where s.fil_id = d0.fil_id and s.message_gmail = d0.message_gmail order by s.calcule_le desc, s.id desc limit 1), false) as comme_equipe
      from decisions d0 where d0.route_aujourdhui = 'exception' and d0.decide_le >= ${depuis.toISOString()}::timestamptz
    ),
    -- POURQUOI-VRAIE-1218 : une pièce non demandée dont le texte seul aurait aussi laissé la demande est comptée sous la raison du texte (la pièce n'est
    -- pas la cause) ; une réponse type trouvée mais retenue (route du jour exception, route décidée hors exception) a sa propre cause.
    b2 as (select coalesce(retenue, rejeu, motif) as m0, * from brut),
    d as (select case when m0 = 'piece_jointe_inattendue' and derriere is not null then derriere else m0 end as motif, dossier_id, decide_le, intention,
      (rejeu is not null) as repris, rattrapee, comme_equipe, case when m0 = 'piece_jointe_inattendue' and derriere is not null then 'piece_jointe_inattendue' end as derriere from b2)
    select motif, count(*)::int as decisions, count(*) filter (where repris)::int as reprises, count(*) filter (where rattrapee)::int as rattrapees, count(*) filter (where comme_equipe)::int as comme_equipe, count(distinct dossier_id)::int as dossiers, max(decide_le) as derniere,
      (select coalesce(array_agg(x.dossier_id), '{}') from (
        select dossier_id, max(decide_le) m from d d2 where d2.motif = d.motif and dossier_id is not null group by dossier_id order by m desc limit 5) x) as exemples,
      (select coalesce(json_agg(json_build_object('intention', y.intention, 'n', y.n) order by y.n desc), '[]') from (
        select intention, count(*)::int n from d d3 where d3.motif = d.motif and intention is not null group by intention order by n desc limit 4) y) as intentions,
      (select coalesce(json_agg(json_build_object('motif', z.derriere, 'n', z.n) order by z.n desc), '[]') from (
        select derriere, count(*)::int n from d d4 where d4.motif = d.motif and derriere is not null group by derriere order by n desc limit 5) z) as derriere
    from d group by motif order by decisions desc, motif`)) as unknown as {
    motif: string; decisions: number; reprises: number; rattrapees: number; comme_equipe: number; dossiers: number; derniere: Date | string; exemples: number[]; intentions: { intention: string; n: number }[]; derriere: { motif: string; n: number }[];
  }[];
  return lignes.map((l) => ({
    motif: l.motif, decisions: l.decisions, reprises: l.reprises, rattrapees: l.rattrapees, commeEquipe: l.comme_equipe, dossiers: l.dossiers, derniere: new Date(l.derniere),
    exemples: l.exemples.map(Number), intentions: l.intentions, derriere: l.derriere,
  }));
}

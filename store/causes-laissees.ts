// Pourquoi le service laisse des demandes à l'équipe (POURQUOI-1216, demande de Brow.X du 2026-12-16) : les décisions réelles dont la route du jour est
// l'exception, regroupées par cause (motif), sur une période. Lecture seule, codes et identifiants seulement (aucun texte de cliente) ; la page met les
// mots (application/lib/explications-motifs.ts). Les mêmes demandes reviennent souvent : on compte les décisions et les dossiers distincts.
import { sql } from 'drizzle-orm';
import type { Db } from './db.ts';

export interface CauseLaissee {
  motif: string;
  decisions: number;
  // POURQUOI-1216 : conversations reprises par l'équipe (motif `fil_humain`), comptées sous la cause de leur rejeu en ombre (la dernière simulation du
  // fil, jouée comme si personne n'avait répondu) : le retrait est la règle, la cause du rejeu dit ce qui aurait encore arrêté le service.
  reprises: number;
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
          and s.texte_inattendu->>'route' = 'exception' order by s.calcule_le desc, s.id desc limit 1) as derriere,
        case when d0.motif = 'fil_humain' then (
          select case when s.route = 'exception' then s.motif when s.route = 'aucune_action' then 'fil_humain_ombre_rien' else 'fil_humain_ombre_repond' end
          from simulations s where s.fil_id = d0.fil_id order by s.calcule_le desc, s.id desc limit 1) end as rejeu
      from decisions d0 where d0.route_aujourdhui = 'exception' and d0.decide_le >= ${depuis.toISOString()}::timestamptz
    ),
    d as (select coalesce(rejeu, motif) as motif, dossier_id, decide_le, intention, (rejeu is not null) as repris,
      case when coalesce(rejeu, motif) = 'piece_jointe_inattendue' then derriere end as derriere from brut)
    select motif, count(*)::int as decisions, count(*) filter (where repris)::int as reprises, count(distinct dossier_id)::int as dossiers, max(decide_le) as derniere,
      (select coalesce(array_agg(x.dossier_id), '{}') from (
        select dossier_id, max(decide_le) m from d d2 where d2.motif = d.motif and dossier_id is not null group by dossier_id order by m desc limit 5) x) as exemples,
      (select coalesce(json_agg(json_build_object('intention', y.intention, 'n', y.n) order by y.n desc), '[]') from (
        select intention, count(*)::int n from d d3 where d3.motif = d.motif and intention is not null group by intention order by n desc limit 4) y) as intentions,
      (select coalesce(json_agg(json_build_object('motif', z.derriere, 'n', z.n) order by z.n desc), '[]') from (
        select derriere, count(*)::int n from d d4 where d4.motif = d.motif and derriere is not null group by derriere order by n desc limit 5) z) as derriere
    from d group by motif order by decisions desc, motif`)) as unknown as {
    motif: string; decisions: number; reprises: number; dossiers: number; derniere: Date | string; exemples: number[]; intentions: { intention: string; n: number }[]; derriere: { motif: string; n: number }[];
  }[];
  return lignes.map((l) => ({
    motif: l.motif, decisions: l.decisions, reprises: l.reprises, dossiers: l.dossiers, derniere: new Date(l.derniere),
    exemples: l.exemples.map(Number), intentions: l.intentions, derriere: l.derriere,
  }));
}

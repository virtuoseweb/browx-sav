// Pourquoi le service laisse des demandes à l'équipe (POURQUOI-1216, demande de Brow.X du 2026-12-16) : les décisions réelles dont la route du jour est
// l'exception, regroupées par cause (motif), sur une période. Lecture seule, codes et identifiants seulement (aucun texte de cliente) ; la page met les
// mots (application/lib/explications-motifs.ts). Les mêmes demandes reviennent souvent : on compte les décisions et les dossiers distincts.
import { sql } from 'drizzle-orm';
import type { Db } from './db.ts';

export interface CauseLaissee {
  motif: string;
  decisions: number;
  dossiers: number;
  derniere: Date;
  exemples: number[]; // dossiers les plus récents (au plus 5)
  intentions: { intention: string; n: number }[]; // sujet lu par les deux lecteurs quand ils s'accordent
}

export async function causesLaissees(db: Pick<Db, 'execute'>, depuis: Date): Promise<CauseLaissee[]> {
  const lignes = (await db.execute(sql`
    with d as (
      select motif, dossier_id, decide_le, case when intention_a = intention_b then intention_a end as intention
      from decisions where route_aujourdhui = 'exception' and decide_le >= ${depuis.toISOString()}::timestamptz
    )
    select motif, count(*)::int as decisions, count(distinct dossier_id)::int as dossiers, max(decide_le) as derniere,
      (select coalesce(array_agg(x.dossier_id), '{}') from (
        select dossier_id, max(decide_le) m from d d2 where d2.motif = d.motif and dossier_id is not null group by dossier_id order by m desc limit 5) x) as exemples,
      (select coalesce(json_agg(json_build_object('intention', y.intention, 'n', y.n) order by y.n desc), '[]') from (
        select intention, count(*)::int n from d d3 where d3.motif = d.motif and intention is not null group by intention order by n desc limit 4) y) as intentions
    from d group by motif order by decisions desc, motif`)) as unknown as {
    motif: string; decisions: number; dossiers: number; derniere: Date | string; exemples: number[]; intentions: { intention: string; n: number }[];
  }[];
  return lignes.map((l) => ({
    motif: l.motif, decisions: l.decisions, dossiers: l.dossiers, derniere: new Date(l.derniere),
    exemples: l.exemples.map(Number), intentions: l.intentions,
  }));
}

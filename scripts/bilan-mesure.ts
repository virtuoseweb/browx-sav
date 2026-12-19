// Bilan d'une ou plusieurs mesures étiquetées (rejeu complet sur base jetable, jobs/ombre-humain.ts --etiquette, puis scripts/juge-concordance.ts --etiquette).
// `DATABASE_URL=<branche jetable> node scripts/bilan-mesure.ts <etiquette> [<etiquette>…]` : lecture seule, codes et compteurs seulement, jamais un texte.
// Cinq cases par mesure (Brow.X, 2026-12-19, BOUCLE-MESURE-1219) : comme l'équipe, accusé là où l'équipe a agi, écart net, laissée, non comparable.
// Avec deux étiquettes : les étapes dont la case change de la première à la seconde.
import postgres from 'postgres';

export type Case = 'comme_equipe' | 'accuse_action_equipe' | 'ecart_net' | 'laissee' | 'non_comparable' | 'non_jugee';
export function caseDe(l: { route: string; code: string | null; gravite: string | null; cause: string | null }): Case {
  if (l.gravite === null) return l.route === 'exception' ? 'laissee' : 'non_jugee';
  if (l.gravite === 'laisse' || (l.route === 'exception' && l.gravite !== 'divergence_grave')) return 'laissee';
  if (['issue_compatible', 'meme_issue', 'divergence_benigne'].includes(l.gravite)) return 'comme_equipe';
  if (l.gravite === 'divergence_grave') return l.cause === 'ecriture_manquante' && /^A\d+$/.test(l.code ?? '') ? 'accuse_action_equipe' : 'ecart_net';
  return 'non_comparable';
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const etiquettes = process.argv.slice(2);
  if (etiquettes.length === 0 || !process.env.DATABASE_URL) throw new Error('usage : DATABASE_URL=… node scripts/bilan-mesure.ts <etiquette> [<etiquette>…]');
  const sql = postgres(process.env.DATABASE_URL, { max: 1 });
  const lire = async (et: string): Promise<Map<string, { c: Case; d: string }>> => {
    const r = await sql`select distinct on (s.fil_id, s.rang) left(s.fil_id, 10) || '/r' || s.rang k, s.route, s.code_message code, s.motif,
      (select c.gravite from concordances c where c.simulation_id = s.id order by c.juge_le desc, c.id desc limit 1) gravite,
      (select c.cause_gravite from concordances c where c.simulation_id = s.id order by c.juge_le desc, c.id desc limit 1) cause
      from simulations s where s.version_ombre like ${`%~${et}`} order by s.fil_id, s.rang, s.id desc`;
    return new Map(r.map((x) => [x.k as string, { c: caseDe(x as never), d: `${x.route}:${x.code ?? '-'}:${x.motif}:${x.cause ?? '-'}` }]));
  };
  const mesures = new Map<string, Map<string, { c: Case; d: string }>>();
  for (const et of etiquettes) {
    const m = await lire(et); mesures.set(et, m);
    const n: Record<string, number> = {};
    for (const v of m.values()) n[v.c] = (n[v.c] ?? 0) + 1;
    console.log(`${et} : ${m.size} étapes | ${Object.entries(n).sort().map(([k, v]) => `${k}=${v}`).join(' ')}`);
  }
  if (etiquettes.length >= 2) {
    const [a, b] = [mesures.get(etiquettes[0]!)!, mesures.get(etiquettes.at(-1)!)!];
    for (const [k, v] of b) { const av = a.get(k); if (av !== undefined && av.c !== v.c) console.log(`  ${k} ${av.c} → ${v.c} | ${av.d} → ${v.d}`); }
  }
  await sql.end();
}

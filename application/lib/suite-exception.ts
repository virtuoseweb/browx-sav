// Ce que dit la ligne d'une exception « traitée » par une suite (lot L13) : la règle de store/exception-suite.ts compte un envoi planifié, prévu
// ou d'issue incertaine comme une suite ; la ligne ne doit donc pas dire « réponse envoyée » quand rien n'est encore parti. Libellé selon les
// statuts des effets postérieurs : un envoi parti l'emporte, puis une issue incertaine (famille attention : à vérifier dans Gmail), sinon planifiée.
// La règle de suite elle-même n'est pas touchée : ce module ne décide pas si l'exception est traitée, il nomme la suite. Pas de `server-only` :
// testé par node --test (lib/suite-exception.spec.ts) ; la requête prend la base en paramètre.
import { sql } from 'drizzle-orm';
import { STATUTS_SANS_SUITE } from '../../store/exception-suite.ts';
import { premiereLecture } from '../../store/tableau.ts';
import type { Db } from '../../store/db.ts';
import type { Famille } from './libelles.ts';

export type Suite = 'envoyee' | 'planifiee' | 'incertaine';

export const SUITE: Record<Suite, { libelle: string; famille: Famille }> = {
  envoyee: { libelle: 'réponse envoyée', famille: 'etat-clos' },
  planifiee: { libelle: 'réponse planifiée', famille: 'etat-clos' },
  incertaine: { libelle: 'envoi incertain', famille: 'etat-attention' },
};

export function suiteDe(statuts: readonly string[]): Suite {
  if (statuts.includes('envoye')) return 'envoyee';
  if (statuts.includes('ambigu')) return 'incertaine';
  return 'planifiee';
}

const STATUTS_SQL = sql.raw(STATUTS_SANS_SUITE.map((x) => `'${x}'`).join(', '));

// Statuts des effets de suite (envois et messages de l'équipe du dossier, strictement postérieurs à la décision, hors annulé et échec, comme
// tableau.ts suiteEnBase) de chaque décision, en une requête. Une décision sans suite n'a pas d'entrée.
export async function suitesDes(db: Pick<Db, 'execute'>, ids: number[]): Promise<Map<number, Suite>> {
  if (ids.length === 0) return new Map();
  const liste = sql.join(ids.map((i) => sql`${i}`), sql`, `);
  const lignes = await db.execute(sql`
    select d."id" as "id", e."statut" as "statut" from "decisions" d
    join (
      select "dossier_id", "statut", coalesce("envoye_le", "cree_le") as "le" from "envois"
      union all
      select "dossier_id", "statut", coalesce("envoye_le", "cree_le") as "le" from "envois_manuels"
    ) e on e."dossier_id" = d."dossier_id" and date_trunc('milliseconds', e."le") > date_trunc('milliseconds', coalesce(${premiereLecture('d')}, d."decide_le")) and e."statut" not in (${STATUTS_SQL})
    where d."id" in (${liste})`);
  const par = new Map<number, string[]>();
  for (const l of lignes as unknown as { id: number; statut: string }[]) par.set(Number(l.id), [...(par.get(Number(l.id)) ?? []), l.statut]);
  return new Map([...par].map(([id, statuts]) => [id, suiteDe(statuts)]));
}

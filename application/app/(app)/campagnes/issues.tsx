// Issues d'une campagne comptées : un marqueur par libellé (lib/libelles.ts, issueCampagne), les comptes des codes de même libellé
// additionnés (plusieurs refus, plusieurs décisions de même réponse), les codes et leur compte en infobulle. Sans état ni lecture : partagé
// par la liste, la page d'une campagne et la progression côté navigateur.
import { Marqueur, Vide } from '../../../lib/affichage.tsx';
import type { Famille } from '../../../lib/affichage.tsx';
import { issueCampagne } from '../../../lib/libelles.ts';

export function Issues({ issues }: { issues: Record<string, number> }) {
  const groupes = new Map<string, { famille: Famille; n: number; codes: string[] }>();
  for (const [code, n] of Object.entries(issues).sort(([a], [b]) => a.localeCompare(b))) {
    const s = issueCampagne(code);
    const g = groupes.get(s.libelle) ?? { famille: s.famille, n: 0, codes: [] };
    g.n += n;
    g.codes.push(`${code} : ${n}`);
    groupes.set(s.libelle, g);
  }
  if (groupes.size === 0) return <Vide />;
  return (
    <span className="rangee rangee-serree">
      {[...groupes].map(([libelle, g]) => <Marqueur key={libelle} famille={g.famille} titre={g.codes.join(', ')}>{libelle}&nbsp;: {g.n}</Marqueur>)}
    </span>
  );
}

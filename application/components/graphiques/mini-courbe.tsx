// Mini-courbe (lot G) : sans axe ni légende, `aria-label` complet, dernière valeur marquée. Ne porte jamais seule une information : la valeur est aussi
// écrite dans la cellule du tableau qui l'accueille.
import { modeleMiniCourbe } from '../../lib/graphiques/modeles.ts';
import type { UniteGraphique } from '../../lib/graphiques/modeles.ts';
import './graphiques.css';

export interface MiniCourbeProps { valeurs: readonly (number | null)[]; libelle: string; unite: UniteGraphique; largeur?: number; hauteur?: number }

export function MiniCourbe(p: MiniCourbeProps) {
  const m = modeleMiniCourbe(p);
  return (
    <svg className="graph-mini" width={m.largeur} height={m.hauteur} viewBox={`0 0 ${m.largeur} ${m.hauteur}`} role="img" aria-label={m.ariaLabel}>
      {m.segments.map((s, i) => s.points.length > 1 && <path key={i} className="graph-trait" d={s.d} />)}
      {m.dernier && <circle className="graph-point" cx={m.dernier.x} cy={m.dernier.y} r={m.dernier.rayon} />}
    </svg>
  );
}

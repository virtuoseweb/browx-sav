// Courbe (lot G) : une seule échelle verticale, ligne de 2 px, marqueurs de 8 px, prévision en tirets, bandes de scénarios en aplat léger, un null coupe
// la ligne. Composant serveur mince : géométrie et textes viennent de lib/graphiques/modeles.ts.
import { modeleCourbe } from '../../lib/graphiques/modeles.ts';
import type { RoleSerie, UniteGraphique } from '../../lib/graphiques/modeles.ts';
import { Legende } from './legende.tsx';
import { TableDonnees } from './table-donnees.tsx';
import './graphiques.css';

export interface CourbeProps {
  id: string; titre: string; description: string; unite: UniteGraphique;
  series: readonly { cle: string; libelle: string; valeurs: readonly (number | null)[]; role: RoleSerie }[];
  abscisses: readonly string[]; cumul?: boolean; bandes?: readonly { libelle: string; basses: readonly (number | null)[]; hautes: readonly (number | null)[] }[]; hauteur?: number; largeur?: number;
}

export function Courbe(p: CourbeProps) {
  const m = modeleCourbe(p);
  const zone = m.zoneTrace;
  return (
    <figure className="graph">
      <figcaption className="graph-tete">
        <span className="graph-titre" id={`${p.id}-titre`}>{p.titre}</span>
        <span className="graph-description" id={`${p.id}-description`}>{p.description}</span>
      </figcaption>
      <div className="graph-defile" tabIndex={0} role="group" aria-labelledby={`${p.id}-titre`}>
        <svg className="graph-svg graph-svg-large" viewBox={`0 0 ${m.largeur} ${m.hauteur}`} role="img" aria-labelledby={`${p.id}-titre ${p.id}-description ${p.id}-alt`}>
          <desc id={`${p.id}-alt`}>{m.texteAlternatif}</desc>
          {m.bandes.map((b) => b.segments.map((g, i) => <path key={`${b.libelle}-${i}`} className="graph-bande" d={g.d}><title>{b.libelle}</title></path>))}
          {m.ticks.map((t) => (
            <g key={t.valeur}>
              {t.valeur !== 0 && <line className="graph-grille" x1={zone.x} x2={zone.x + zone.largeur} y1={t.y} y2={t.y} />}
              <text className="graph-texte-fin" x={zone.x - 8} y={t.y + 4} textAnchor="end">{t.texte}</text>
            </g>
          ))}
          <line className="graph-base" x1={zone.x} x2={zone.x + zone.largeur} y1={m.yZero} y2={m.yZero} />
          {m.series.map((s) => (
            <g key={s.cle}>
              {s.segments.map((g, i) => g.points.length > 1 && <path key={i} className={s.tirets ? 'graph-trait graph-tirets' : 'graph-trait'} d={g.d} stroke={s.teinte} />)}
              {s.marqueurs.map((pt) => (
                <circle key={`${pt.x}:${pt.y}`} className="graph-marque" cx={pt.x} cy={pt.y} r={pt.rayon} fill={s.teinte}><title>{`${s.libelle}, ${pt.abscisse} : ${pt.texte}`}</title></circle>
              ))}
              {s.etiquetteFinale && <text className="graph-texte-fort" x={s.etiquetteFinale.x} y={s.etiquetteFinale.y}>{s.etiquetteFinale.texte}</text>}
            </g>
          ))}
          {m.abscisses.map((a) => a.afficher && <text key={a.libelle + a.x} x={a.x} y={m.hauteur - 8} textAnchor="middle">{a.libelle}</text>)}
        </svg>
      </div>
      <Legende id={p.id} items={m.legende} />
      <TableDonnees legende={p.titre} colonnes={m.table.colonnes} lignes={m.table.lignes} />
    </figure>
  );
}

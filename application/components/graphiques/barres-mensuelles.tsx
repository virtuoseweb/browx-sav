// Barres mensuelles (lot G) : deux barres par mois (courante pleine, référence hachurée), 4 px d'arrondi au sommet seulement, zone cliquable pleine
// hauteur par mois si `href`, étiquette de valeur sur la dernière barre. Composant serveur mince : tout le calcul est dans lib/graphiques/modeles.ts.
import { modeleBarresMensuelles } from '../../lib/graphiques/modeles.ts';
import type { UniteGraphique } from '../../lib/graphiques/modeles.ts';
import { Legende, Motifs, fondMotif } from './legende.tsx';
import { TableDonnees } from './table-donnees.tsx';
import './graphiques.css';

export interface PointMois { cle: string; valeur: number | null; reference: number | null; partiel?: boolean; href?: string }
export interface BarresMensuellesProps { id: string; titre: string; description: string; unite: UniteGraphique; mois: readonly PointMois[]; legende: { courante: string; reference: string | null }; hauteur?: number; largeur?: number }

export function BarresMensuelles(p: BarresMensuellesProps) {
  const m = modeleBarresMensuelles(p);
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
          <Motifs id={p.id} />
          {m.ticks.map((t) => (
            <g key={t.valeur}>
              {t.valeur !== 0 && <line className="graph-grille" x1={zone.x} x2={zone.x + zone.largeur} y1={t.y} y2={t.y} />}
              <text className="graph-texte-fin" x={zone.x - 8} y={t.y + 4} textAnchor="end">{t.texte}</text>
            </g>
          ))}
          <line className="graph-base" x1={zone.x} x2={zone.x + zone.largeur} y1={m.yZero} y2={m.yZero} />
          {m.mois.map((mo) => {
            const marques = (
              <>
                <rect className="graph-zone" x={mo.zone.x} y={mo.zone.y} width={mo.zone.largeur} height={mo.zone.hauteur}><title>{mo.libelle}</title></rect>
                {[mo.courante, mo.reference].map((b) => b && b.chemin !== '' && (
                  <path key={b.role} d={b.chemin} fill={fondMotif(p.id, b.motif, b.teinte)} className={b.role === 'reference' ? 'graph-barre-reference' : undefined}>
                    <title>{`${mo.libelle}, ${b.role === 'reference' ? p.legende.reference : p.legende.courante} : ${b.texte}`}</title>
                  </path>
                ))}
                {mo.donneeAbsente && <text className="graph-texte-fin" x={mo.xCentre} y={m.yZero - 6} textAnchor="middle">–</text>}
                {mo.etiquetteValeur && <text className="graph-texte-fort" x={mo.etiquetteValeur.x} y={mo.etiquetteValeur.y} textAnchor="middle">{mo.etiquetteValeur.texte}</text>}
              </>
            );
            // Zone cliquable pour la souris seulement : le dessin est une image pour un lecteur d'écran, les liens atteignables sont ceux de la liste sous la figure.
            return mo.href ? <a key={mo.cle} className="graph-lien" href={mo.href} aria-hidden="true" tabIndex={-1}>{marques}</a> : <g key={mo.cle}>{marques}</g>;
          })}
          {m.mois.map((mo) => mo.afficherEtiquette && <text key={mo.cle} x={mo.xCentre} y={m.hauteur - 8} textAnchor="middle">{mo.libelleCourt}</text>)}
        </svg>
      </div>
      <Legende id={p.id} items={m.legende} />
      {m.liens.length > 0 && (
        <ul className="graph-liens" aria-label="Détail par mois">
          {m.liens.map((l) => <li key={l.href}><a href={l.href}>{l.libelle}</a></li>)}
        </ul>
      )}
      <TableDonnees legende={p.titre} colonnes={m.table.colonnes} lignes={m.table.lignes} />
    </figure>
  );
}

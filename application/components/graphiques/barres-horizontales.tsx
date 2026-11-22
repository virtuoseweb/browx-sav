// Barres horizontales (lot G) : une barre fine de 8 px par ligne de 32 px, libellé tronqué à 36 caractères (texte complet en <title>), valeur écrite à
// droite, échelle commune par `max`, ligne cliquable si `href`. Composant serveur mince.
import { modeleBarresHorizontales } from '../../lib/graphiques/modeles.ts';
import type { UniteGraphique } from '../../lib/graphiques/modeles.ts';
import { Legende, Motifs, fondMotif } from './legende.tsx';
import { TableDonnees } from './table-donnees.tsx';
import './graphiques.css';

export interface BarresHorizontalesProps {
  id: string; titre: string; description: string; unite: UniteGraphique;
  lignes: readonly { cle: string; libelle: string; valeur: number | null; reference?: number | null; note?: string; href?: string }[];
  legende?: { courante: string; reference: string }; max?: number;
}

export function BarresHorizontales(p: BarresHorizontalesProps) {
  const m = modeleBarresHorizontales(p);
  return (
    <figure className="graph">
      <figcaption className="graph-tete">
        <span className="graph-titre" id={`${p.id}-titre`}>{p.titre}</span>
        <span className="graph-description" id={`${p.id}-description`}>{p.description}</span>
      </figcaption>
      <div className="graph-defile" tabIndex={0} role="group" aria-labelledby={`${p.id}-titre`}>
        <svg className="graph-svg graph-svg-large" width={m.largeur} viewBox={`0 0 ${m.largeur} ${m.hauteur}`} role="img" aria-labelledby={`${p.id}-titre ${p.id}-description ${p.id}-alt`}>
          <desc id={`${p.id}-alt`}>{m.texteAlternatif}</desc>
          <Motifs id={p.id} />
          <line className="graph-base" x1={m.xBarres} x2={m.xBarres} y1={0} y2={m.hauteur} />
          {m.lignes.map((l) => {
            const contenu = (
              <>
                <rect className="graph-zone" x={0} y={l.y} width={m.largeur} height={l.hauteur} />
                <text className="graph-texte-fort" x={m.xLibelle} y={l.y + l.hauteur / 2 + 4}>
                  {l.titreComplet && <title>{l.titreComplet}</title>}
                  {l.libelle}
                </text>
                {[l.courante, l.reference].map((b, k) => b && (
                  <g key={k}>
                    {b.largeur > 0 && <rect x={m.xBarres} y={b.y} width={b.largeur} height={b.hauteur} rx={2} fill={fondMotif(p.id, b.motif, b.teinte)} className={b.motif === 'hachure' ? 'graph-barre-reference' : undefined} />}
                    {/* Deux valeurs empilées à 12 px : la première monte d'un cran, la seconde se pose sur le bas de sa barre (3 px d'écart entre les chiffres). */}
                    <text className={k === 0 ? 'graph-texte-fort' : undefined} x={m.xValeur} y={k === 0 ? b.y + b.hauteur - 2 : b.y + b.hauteur}>{b.texte}</text>
                  </g>
                ))}
              </>
            );
            // Zone cliquable pour la souris seulement : les liens atteignables au clavier et au lecteur d'écran sont ceux de la liste sous la figure.
            return l.href ? <a key={l.cle} className="graph-lien" href={l.href} aria-hidden="true" tabIndex={-1}>{contenu}</a> : <g key={l.cle}>{contenu}</g>;
          })}
        </svg>
      </div>
      <Legende id={p.id} items={m.legende} />
      {m.liens.length > 0 && (
        <ul className="graph-liens" aria-label="Détail par ligne">
          {m.liens.map((l) => <li key={l.href}><a href={l.href}>{l.libelle}</a></li>)}
        </ul>
      )}
      <TableDonnees legende={p.titre} colonnes={m.table.colonnes} lignes={m.table.lignes} />
    </figure>
  );
}

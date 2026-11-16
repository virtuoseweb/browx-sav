// Carte de chaleur des cohortes (lot G) : un seul bleu en cinq paliers, la valeur écrite dans chaque cellule (jamais la couleur seule), cellule absente
// hachurée et vide, ligne de petite taille grisée avec la mention « peu de clientes ». Composant serveur mince.
import { modeleCarteChaleur } from '../../lib/graphiques/modeles.ts';
import { Motifs } from './legende.tsx';
import { TableDonnees } from './table-donnees.tsx';
import './graphiques.css';

export interface CarteChaleurProps {
  id: string; titre: string; description: string; colonnes: readonly string[];
  lignes: readonly { cle: string; libelle: string; taille: number; petite: boolean; valeurs: readonly (number | null)[] }[];
  unite: 'pourcent';
}

// Texte de cellule : une classe par couleur (une règle de feuille l'emporterait sur l'attribut `fill`).
const CLASSE_TEXTE = { 'var(--ink)': 'graph-texte-ink', 'var(--on-ink)': 'graph-texte-on-ink', 'var(--body)': 'graph-texte-corps' } as const;

export function CarteChaleur(p: CarteChaleurProps) {
  const m = modeleCarteChaleur(p);
  return (
    <figure className="graph">
      <figcaption className="graph-tete">
        <span className="graph-titre" id={`${p.id}-titre`}>{p.titre}</span>
        <span className="graph-description" id={`${p.id}-description`}>{p.description}</span>
      </figcaption>
      <div className="graph-defile" tabIndex={0} role="group" aria-labelledby={`${p.id}-titre`}>
        <svg className="graph-svg graph-svg-fixe" width={m.largeur} viewBox={`0 0 ${m.largeur} ${m.hauteur}`} role="img" aria-labelledby={`${p.id}-titre ${p.id}-description ${p.id}-alt`}>
          <desc id={`${p.id}-alt`}>{m.texteAlternatif}</desc>
          <Motifs id={p.id} />
          <text className="graph-texte-fin" x={m.xTaille + 56} y={18} textAnchor="end">Clientes</text>
          {m.enTetes.map((h) => <text key={h.libelle} className="graph-texte-fin" x={h.x} y={18} textAnchor="middle">{h.libelle}</text>)}
          {m.lignes.map((l) => (
            <g key={l.cle} className={l.petite ? 'graph-petite' : undefined}>
              <text className="graph-texte-fort" x={m.xLibelle} y={l.y + 15}>{l.libelle}</text>
              {l.mention && <text className="graph-texte-fin" x={m.xLibelle} y={l.y + 28}>{l.mention}</text>}
              <text className="graph-texte-fin" x={m.xTaille + 56} y={l.y + 20} textAnchor="end">{l.tailleTexte}</text>
              {l.cellules.map((c, j) => (
                <g key={j}>
                  <rect x={c.x + 1} y={c.y + 1} width={c.largeur - 2} height={c.hauteur - 2} rx={2} fill={c.hachuree ? `url(#${p.id}-hachure)` : c.fond} className={c.hachuree ? 'graph-cellule-hachuree' : undefined} />
                  {!c.hachuree && <text className={CLASSE_TEXTE[c.couleurTexte]} x={c.x + c.largeur / 2} y={c.y + 20} textAnchor="middle">{c.texte}</text>}
                </g>
              ))}
            </g>
          ))}
        </svg>
      </div>
      {m.echelle.length > 0 && (
        <ul className="graph-echelle" aria-label="Échelle des couleurs">
          {m.echelle.map((e) => (
            <li key={e.fond}>
              <svg viewBox="0 0 16 10" aria-hidden="true" focusable="false"><rect width="16" height="10" rx="2" fill={e.fond} /></svg>
              <span>{e.libelle}</span>
            </li>
          ))}
        </ul>
      )}
      <TableDonnees legende={p.titre} colonnes={m.table.colonnes} lignes={m.table.lignes} />
    </figure>
  );
}

// Légende et motifs des graphiques (lot G, docs/design.md « Graphiques ») : composant serveur mince, aucun calcul. La légende nomme toujours les séries
// (texte en encre `body`, jamais la teinte de la série) ; la pastille porte la teinte ET le motif, pour ne pas reposer sur la couleur seule.
import type { ItemLegende } from '../../lib/graphiques/modeles.ts';
import { TEINTES } from '../../lib/graphiques/couleurs.ts';
import './graphiques.css';

// Motifs partagés par les marques d'une figure : hachure à 45° (référence) et pointillé (mois en cours). `id` rend les identifiants uniques.
export function Motifs({ id }: { id: string }) {
  return (
    <defs>
      <pattern id={`${id}-hachure`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="6" height="6" fill="var(--canvas)" />
        <rect width="2.5" height="6" fill={TEINTES.reference} />
      </pattern>
      <pattern id={`${id}-pointille`} width="5" height="5" patternUnits="userSpaceOnUse">
        <rect width="5" height="5" fill={TEINTES.courante} />
        <circle cx="2.5" cy="2.5" r="1" fill="var(--on-ink)" />
      </pattern>
    </defs>
  );
}

export const fondMotif = (id: string, motif: 'plein' | 'hachure' | 'pointille', teinte: string): string => (motif === 'plein' ? teinte : `url(#${id}-${motif})`);

export function Legende({ id, items }: { id: string; items: readonly ItemLegende[] }) {
  if (items.length === 0) return null;
  return (
    <ul className="graph-legende" aria-label="Légende">
      {items.map((it) => (
        <li key={it.cle}>
          <svg viewBox="0 0 16 10" aria-hidden="true" focusable="false">
            {it.motif === 'hachure' || it.motif === 'pointille' ? (
              <>
                <Motifs id={`${id}-lg-${it.cle}`} />
                <rect x="0" y="0" width="16" height="10" rx="2" fill={`url(#${id}-lg-${it.cle}-${it.motif})`} stroke={it.teinte} strokeWidth="1" />
              </>
            ) : it.motif === 'tirets' ? (
              <line x1="0" y1="5" x2="16" y2="5" stroke={it.teinte} strokeWidth="2" strokeDasharray="5 3" />
            ) : it.motif === 'aplat' ? (
              <rect x="0" y="0" width="16" height="10" rx="2" fill={it.teinte} fillOpacity="0.1" stroke={it.teinte} strokeWidth="1" />
            ) : it.forme === 'barre' ? (
              <line x1="0" y1="5" x2="16" y2="5" stroke={it.teinte} strokeWidth="2" />
            ) : (
              <rect x="0" y="0" width="16" height="10" rx="2" fill={it.teinte} />
            )}
          </svg>
          <span>{it.libelle}</span>
        </li>
      ))}
    </ul>
  );
}

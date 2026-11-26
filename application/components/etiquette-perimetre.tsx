// Étiquette de périmètre de la démonstration (lib/perimetre.ts, docs/demo-client.md §3.3) : pastille aux marqueurs d'état existants (globals.css,
// `.marqueur` : v1 en famille succès, bêta en famille bêta, jetons de docs/design.md §2). Aucun code couleur ici. Présentation seule : l'appelant décide,
// côté serveur, s'il y a une étiquette (réglage DEMO_PERIMETRE) ; `null` ne rend rien. Variante `compacte` (menu latéral) : « V1 » ou « Bêta », le
// libellé complet en `title` et en texte masqué pour les lecteurs d'écran. Importable par le menu (client) comme par les pages (serveur).
import { LIBELLE_PERIMETRE } from '../lib/libelles.ts';
import type { Perimetre } from '../lib/perimetre.ts';

export const LIBELLE_COMPACT: Record<Perimetre, string> = { v1: 'V1', beta: 'Bêta' };

export function EtiquettePerimetre({ perimetre, variante = 'longue' }: { perimetre: Perimetre | null | undefined; variante?: 'longue' | 'compacte' }) {
  if (perimetre === null || perimetre === undefined) return null;
  const famille = perimetre === 'v1' ? 'etat-succes' : 'etat-beta';
  if (variante === 'compacte') {
    return (
      <span className={`marqueur etiquette-perimetre etiquette-compacte ${famille}`} data-perimetre={perimetre} title={LIBELLE_PERIMETRE[perimetre]}>
        <span aria-hidden="true">{LIBELLE_COMPACT[perimetre]}</span>
        <span className="masque">{LIBELLE_PERIMETRE[perimetre]}</span>
      </span>
    );
  }
  return (
    <span className={`marqueur etiquette-perimetre ${famille}`} data-perimetre={perimetre}>
      <span className="pastille" aria-hidden="true" />
      {LIBELLE_PERIMETRE[perimetre]}
    </span>
  );
}

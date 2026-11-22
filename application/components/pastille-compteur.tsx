// Pastille d'un compteur du menu (valeur de lib/etat-service.ts) : le nombre en clair, sa phrase pour les lecteurs d'écran et en infobulle.
import type { Famille } from '../lib/libelles.ts';

export function PastilleCompteur({ c, donnee }: { c: { texte: string; libelle: string; famille: Famille } | null; donnee: string }) {
  if (c === null) return null;
  return (
    <span className={`compteur ${c.famille}`} title={c.libelle} data-compteur={donnee}>
      <span aria-hidden="true">{c.texte}</span><span className="masque">{c.libelle}</span>
    </span>
  );
}

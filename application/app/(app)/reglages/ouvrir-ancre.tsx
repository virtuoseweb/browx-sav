'use client';
// Lien vers une rangée de /reglages (#r-…, depuis Parcours ou une demande) : la rangée peut être dans un groupe replié. On l'ouvre, puis on y va.
import { useEffect } from 'react';

export function OuvrirAncre() {
  useEffect(() => {
    const ouvrir = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      const cible = id === '' ? null : document.getElementById(id);
      if (cible === null) return;
      let ferme = false;
      for (let p = cible.parentElement; p !== null; p = p.parentElement) if (p instanceof HTMLDetailsElement && !p.open) { p.open = true; ferme = true; }
      if (ferme) cible.scrollIntoView();
    };
    ouvrir();
    window.addEventListener('hashchange', ouvrir);
    return () => window.removeEventListener('hashchange', ouvrir);
  }, []);
  return null;
}

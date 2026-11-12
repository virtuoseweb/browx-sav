'use client';
// Deux gestes de lecture du dossier (docs/design.md §7, chronologie de dossier), côté navigateur, sans aucune donnée lue ici.
// PanneauRepliable : panneau latéral du dossier, ouvert au bureau (≥ 1200 px, où il est collant à droite de la conversation), replié sous
// cette largeur, avant la conversation. Rendu serveur replié (la largeur n'est connue qu'au navigateur) : au bureau, il s'ouvre à
// l'hydratation, dans sa propre colonne, sans déplacer la conversation. Une fois ouvert ou fermé à la main, il garde ce choix.
// TexteMessage : corps d'un message ; replié, un aperçu sans lignes vides ni formule d'appel (lib/conversation.ts), quatre lignes puis
// « Lire tout » ; déplié, le texte entier tel qu'écrit.
import { useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { apercuMessage, estLong } from '../lib/conversation.ts';

const LARGE = '(min-width: 1200px)';
const abonner = (avertir: () => void) => {
  const m = window.matchMedia(LARGE);
  m.addEventListener('change', avertir);
  return () => m.removeEventListener('change', avertir);
};

export function PanneauRepliable({ resume, children }: { resume: ReactNode; children: ReactNode }) {
  const large = useSyncExternalStore(abonner, () => window.matchMedia(LARGE).matches, () => false);
  const [choix, setChoix] = useState<boolean | null>(null);
  const ouvert = choix ?? large;
  return (
    <details className="panneau" open={ouvert} onToggle={(e) => { if (e.currentTarget.open !== ouvert) setChoix(e.currentTarget.open); }}>
      <summary className="panneau-resume">{resume}</summary>
      <div className="panneau-corps">{children}</div>
    </details>
  );
}

// Le texte reste du texte (jamais interprété en HTML).
export function TexteMessage({ texte, id }: { texte: string; id: string }) {
  const [entier, setEntier] = useState(false);
  const long = estLong(texte);
  const replie = long && !entier;
  return (
    <>
      <p id={id} className={`corps-texte${replie ? ' corps-texte-replie' : ''}`}>{replie ? apercuMessage(texte) : texte}</p>
      {long && (
        <button type="button" className="lien-bouton" aria-expanded={entier} aria-controls={id} onClick={() => setEntier(!entier)}>
          {entier ? 'Réduire' : 'Lire tout'}
        </button>
      )}
    </>
  );
}

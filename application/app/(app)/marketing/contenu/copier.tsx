'use client';
// Copie d'un export de l'atelier de contenu (texte brut ou HTML simple construit et échappé par le serveur) dans le presse-papiers. Sans
// JavaScript ou si la copie est refusée, la zone de texte reste sélectionnable et le lien de téléchargement fonctionne.
import { useState } from 'react';

export function Copier({ texte, libelle }: { texte: string; libelle: string }) {
  const [etat, setEtat] = useState<'pret' | 'copie' | 'refus'>('pret');
  return (
    <button
      type="button"
      className="bouton bouton-secondaire"
      onClick={() => {
        navigator.clipboard.writeText(texte).then(() => setEtat('copie'), () => setEtat('refus'));
      }}
    >
      {etat === 'copie' ? 'Copié' : etat === 'refus' ? 'Copie refusée : sélectionnez le texte' : libelle}
    </button>
  );
}

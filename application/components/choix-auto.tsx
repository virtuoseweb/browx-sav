'use client';
// UI-1219 : liste de choix d'un filtre qui s'applique dès qu'on choisit (le bouton « Afficher » reste pour un navigateur sans JavaScript).
import type { ReactNode } from 'react';

export function ChoixAuto({ name, defaultValue, className, children }: { name: string; defaultValue: string; className: string; children: ReactNode }) {
  return (
    <select name={name} defaultValue={defaultValue} className={className} onChange={(e) => e.currentTarget.form?.requestSubmit()}>
      {children}
    </select>
  );
}

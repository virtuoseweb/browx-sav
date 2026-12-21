'use client';
// Réunion du 21/12 (« le compteur ne se met pas à jour, il augmente au lieu de diminuer ») : le layout (menu, pastilles « À confirmer »,
// « Notifications ») ne se rend pas de nouveau à la navigation interne, et une page restée ouverte ne voit ni le passage ni l'action d'une
// collègue. Ce composant relit la page et le layout (router.refresh, https://nextjs.org/docs/app/api-reference/functions/use-router) :
//   - quand l'onglet redevient visible ;
//   - toutes les 60 secondes tant qu'il est visible.
// Jamais pendant une saisie : un champ de texte qui a le focus, ou un champ modifié depuis l'arrivée sur la page (la réponse tapée n'est
// jamais relue ni effacée). router.refresh garde l'état des composants client ; il ne recharge pas la page.
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';

export const RAFRAICHIR_MS = 60_000;

const enSaisie = (): boolean => {
  const a = document.activeElement;
  if (a === null) return false;
  if (a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement) return true;
  if (a instanceof HTMLInputElement) return !['button', 'submit', 'reset', 'checkbox', 'radio', 'hidden'].includes(a.type);
  return a instanceof HTMLElement && a.isContentEditable;
};

export function RafraichirAuto() {
  const router = useRouter();
  const chemin = usePathname();
  const modifie = useRef(false);

  useEffect(() => {
    modifie.current = false; // nouvelle page : rien n'est encore tapé
    const marquer = (e: Event) => { if (e.target instanceof HTMLElement && e.target.closest('form') !== null) modifie.current = true; };
    const rafraichir = () => {
      if (document.visibilityState !== 'visible' || modifie.current || enSaisie()) return;
      router.refresh();
    };
    const visible = () => { if (document.visibilityState === 'visible') rafraichir(); };
    document.addEventListener('input', marquer, true);
    document.addEventListener('visibilitychange', visible);
    const minuteur = window.setInterval(rafraichir, RAFRAICHIR_MS);
    return () => {
      document.removeEventListener('input', marquer, true);
      document.removeEventListener('visibilitychange', visible);
      window.clearInterval(minuteur);
    };
  }, [router, chemin]);

  return null;
}

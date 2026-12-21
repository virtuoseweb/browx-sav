'use client';
// Rafraîchit la page à intervalle régulier tant qu'elle le demande (réunion du 21/12 : la réponse programmée doit passer d'elle-même de « en cours
// d'envoi » à « partie », sans que l'équipe recharge la page). Rien quand l'onglet est caché ; s'arrête dès que la page ne le rend plus.
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

export function Rafraichir({ toutesLesMs = 20_000 }: { toutesLesMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    // Jamais pendant une saisie (même règle que components/rafraichir-auto.tsx) : un champ de texte qui a le focus n'est pas relu.
    const enSaisie = () => { const a = document.activeElement; return a instanceof HTMLTextAreaElement || (a instanceof HTMLInputElement && !['button', 'submit', 'checkbox', 'radio', 'hidden'].includes(a.type)); };
    const t = window.setInterval(() => { if (document.visibilityState === 'visible' && !enSaisie()) router.refresh(); }, toutesLesMs);
    return () => window.clearInterval(t);
  }, [router, toutesLesMs]);
  return null;
}

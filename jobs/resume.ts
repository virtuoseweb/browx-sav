// Résumé GitHub Actions des CLI de contrôle (veille, récapitulatif, disjoncteur) : comptes et codes seulement, jamais de donnée client.
import { appendFileSync } from 'node:fs';

export function ecrireResume(texte: string, env: Record<string, string | undefined> = process.env): void {
  const fichier = env.GITHUB_STEP_SUMMARY;
  if (!fichier) return;
  try {
    appendFileSync(fichier, `${texte}\n`);
  } catch {
    console.error('résumé GitHub non écrit');
  }
}

// Contrôle des sources d'une information fait dans la page (components/champ-sources.tsx), sans module serveur : même règle que
// lib/connaissance.ts sourcesDeSaisie et core/connaissance-controle.ts urlHttps, ce que lib/connaissance.spec.ts vérifie cas par cas.
export const SOURCES_MAX_PAGE = 5;

export function sourcesLisibles(texte: string): boolean {
  const lignes = [...new Set(texte.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== ''))];
  if (lignes.length > SOURCES_MAX_PAGE) return false;
  return lignes.every((l) => {
    if (l.length > 2000) return false;
    try {
      const x = new URL(l);
      return x.protocol === 'https:' && x.hostname.includes('.') && x.username === '' && x.password === '';
    } catch {
      return false;
    }
  });
}

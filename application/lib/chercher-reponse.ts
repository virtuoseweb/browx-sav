// Recherche d'une réponse type (RECHERCHE-REPONSES-1228, Brow.X : « la barre de recherche ne fonctionne pas correctement ») : elle ne lisait que le titre et les
// 140 premiers caractères du texte. Titre, rubrique et texte entier, sans accents, apostrophes ni pluriel ; les réponses dont le titre porte les mots d'abord.
export interface ReponseCherchable { titre: string; rubrique: string; texte: string }

const VIDES: ReadonlySet<string> = new Set(['a', 'au', 'aux', 'd', 'de', 'des', 'du', 'en', 'et', 'l', 'la', 'le', 'les', 'n', 'ou', 'par', 'pour', 's', 'sur', 'un', 'une']);
const plier = (t: string): string => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/gi, 'oe').toLowerCase();
const jetons = (t: string): string[] => plier(t).split(/[^a-z0-9]+/).filter((m) => m !== '');
const singulier = (m: string): string => (m.length > 3 ? m.replace(/[sx]$/, '') : m);

export function motsCherches(q: string): string[] {
  const tous = jetons(q);
  const utiles = tous.filter((m) => !VIDES.has(m));
  return (utiles.length > 0 ? utiles : tous).map(singulier);
}

// Un mot cherché trouve un mot qui commence par lui (« rembours » : remboursement), jamais un morceau de mot (« ion »).
const porte = (mots: readonly string[], m: string): boolean => mots.some((x) => singulier(x).startsWith(m));

export function chercherReponses<T extends ReponseCherchable>(elements: readonly T[], q: string): T[] {
  const cherches = motsCherches(q);
  if (cherches.length === 0) return [...elements];
  const rangs = elements.map((e) => {
    const titre = jetons(e.titre);
    const tout = [...titre, ...jetons(e.rubrique), ...jetons(e.texte)];
    if (!cherches.every((m) => porte(tout, m))) return null;
    return cherches.every((m) => porte(titre, m)) ? 0 : cherches.some((m) => porte(titre, m)) ? 1 : 2;
  });
  return [0, 1, 2].flatMap((r) => elements.filter((_, i) => rangs[i] === r));
}

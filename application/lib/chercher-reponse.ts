// Recherche d'une réponse type (RECHERCHE-REPONSES-1228, Brow.X : « facture, remboursement, endommagé, cassé : on trouve pas ce qu'il faut, on perd du temps ») : elle ne
// lisait que le titre et les 140 premiers caractères du texte. Titre, rubrique et texte entier, sans accents, apostrophes ni pluriel, mots proches compris ; les réponses
// dont le titre porte les mots d'abord. Chaque résultat montre l'extrait où le mot se trouve, surligné.
export interface ReponseCherchable { titre: string; rubrique: string; texte: string }

const VIDES: ReadonlySet<string> = new Set(['a', 'au', 'aux', 'd', 'de', 'des', 'du', 'en', 'et', 'l', 'la', 'le', 'les', 'n', 'ou', 'par', 'pour', 's', 'sur', 'un', 'une']);
// Débuts de mots que l'équipe emploie l'un pour l'autre (sans accents). Un mot cherché qui commence par l'un d'eux trouve les autres, après les réponses qui le portent lui-même.
const PROCHES: readonly (readonly string[])[] = [
  ['cass', 'endommag', 'abim', 'defectueu', 'defaut', 'bris', 'renvers', 'fuit'],
  ['manqu', 'incomplet', 'oubli'],
  ['perdu', 'introuvable', 'egar'],
  ['revend', 'reven', 'distribu', 'redistribu', 'grossiste'],
  ['annul', 'retract'],
  ['suivi', 'tracking', 'achemin'],
];
const plier = (t: string): string => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/gi, 'oe').toLowerCase();
const jetons = (t: string): string[] => plier(t).split(/[^a-z0-9]+/).filter((m) => m !== '');
const singulier = (m: string): string => (m.length > 3 ? m.replace(/[sx]$/, '') : m);

export function motsCherches(q: string): string[] {
  const tous = jetons(q);
  const utiles = tous.filter((m) => !VIDES.has(m));
  return (utiles.length > 0 ? utiles : tous).map(singulier);
}
const debutsProches = (m: string): readonly string[] => PROCHES.find((g) => g.some((d) => m.startsWith(d))) ?? [];

// Un mot cherché trouve un mot qui commence par lui (« rembours » : remboursement), jamais un morceau de mot (« ion »).
const exact = (mot: string, m: string): boolean => singulier(mot).startsWith(m);
const trouve = (mot: string, m: string): boolean => exact(mot, m) || debutsProches(m).some((d) => mot.startsWith(d));
const porte = (mots: readonly string[], m: string, test = trouve): boolean => mots.some((x) => test(x, m));

export function chercherReponses<T extends ReponseCherchable>(elements: readonly T[], q: string): T[] {
  const cherches = motsCherches(q);
  if (cherches.length === 0) return [...elements];
  const rangs = elements.map((e) => {
    const titre = jetons(e.titre);
    const tout = [...titre, ...jetons(e.rubrique), ...jetons(e.texte)];
    if (!cherches.every((m) => porte(tout, m))) return null;
    if (cherches.every((m) => porte(titre, m, exact))) return 0;
    if (cherches.every((m) => porte(titre, m))) return 1;
    return cherches.every((m) => porte(tout, m, exact)) ? 2 : 3;
  });
  return [0, 1, 2, 3].flatMap((r) => elements.filter((_, i) => rangs[i] === r));
}

export interface Morceau { t: string; trouve: boolean }
// Texte découpé, les mots trouvés à part : le composant les surligne.
export function morceaux(texte: string, q: string): Morceau[] {
  const cherches = motsCherches(q);
  if (cherches.length === 0) return [{ t: texte, trouve: false }];
  const r: Morceau[] = [];
  for (const t of texte.split(/([\p{L}\p{N}]+)/u)) {
    if (t === '') continue;
    const oui = jetons(t).some((x) => cherches.some((m) => trouve(x, m)));
    const avant = r.at(-1);
    if (avant !== undefined && avant.trouve === oui && !oui) avant.t += t;
    else r.push({ t, trouve: oui });
  }
  return r;
}
// Une ligne autour du premier mot trouvé dans le texte ; null : le mot n'est que dans le titre (le début du texte reste montré).
const AVANT = 50;
const LONGUEUR = 140;
export function extrait(texte: string, q: string): string | null {
  const ligne = texte.replace(/\s+/g, ' ').trim();
  let i = 0;
  for (const m of morceaux(ligne, q)) {
    if (m.trouve) {
      const debut = i <= AVANT ? 0 : ligne.indexOf(' ', i - AVANT) + 1;
      const fin = Math.min(ligne.length, debut + LONGUEUR);
      return `${debut > 0 ? '…' : ''}${ligne.slice(debut, fin).trimEnd()}${fin < ligne.length ? '…' : ''}`;
    }
    i += m.t.length;
  }
  return null;
}

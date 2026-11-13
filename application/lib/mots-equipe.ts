// Mots interdits pour l'équipe (docs/ux-equipe.md §4, « Mots interdits pour l'équipe ») : recherche pure, sans dépendance, partagée par
// le test des libellés (lib/vocabulaire-equipe.spec.ts), par la garde des pages rendues (scripts/verifier-mots-equipe.ts) et par tout code qui
// reçoit un texte d'une action (refus, message de retour) avant de le montrer à l'équipe : `texteSurPourEquipe`.
//
// Deux familles de règles, volontairement distinctes :
//  - les mots du §4 : mots entiers, sans casse ; « fil » ne touche pas « Profil », « défilé » ni « filtre » ;
//  - les codes (T1, F2, COLISPRIVE, colisee_en_attente, §) : avec la casse, sinon `[A-Z]{6,}` attraperait « Bonjour ».
// La frontière de mot est écrite avec `\p{L}\p{N}_` : le `\b` de JavaScript ne connaît que l'ASCII et couperait « défilé » en « fil ».

const FRONTIERE_AVANT = '(?<![\\p{L}\\p{N}_])';
const FRONTIERE_APRES = '(?![\\p{L}\\p{N}_])';

export interface RegleMot {
  id: string;
  // Expression globale ; `id` nomme la règle dans le rapport d'échec.
  motif: RegExp;
}

// Un mot entier, avec son pluriel (« passage », « passages »). `forme` est un fragment d'expression, déjà sûr.
const mot = (id: string, forme: string, pluriel = true): RegleMot => ({
  id,
  motif: new RegExp(`${FRONTIERE_AVANT}${forme}${pluriel ? 's?' : ''}${FRONTIERE_APRES}`, 'giu'),
});
const code = (id: string, forme: string): RegleMot => ({ id, motif: new RegExp(`${FRONTIERE_AVANT}${forme}${FRONTIERE_APRES}`, 'gu') });

export const REGLES_MOTS_INTERDITS: readonly RegleMot[] = [
  mot('passage', 'passage'),
  mot('flux', 'flux', false),
  mot('fil', 'fil'),
  mot('dossier', 'dossier'),
  mot('exception', 'exception'),
  mot('disjoncteur', 'disjoncteur'),
  mot('ombre', 'ombre'),
  mot('empreinte', 'empreinte'),
  mot('hmac', 'hmac', false),
  mot('route', 'route'),
  mot('intention', 'intention'),
  mot('exclusion', 'exclusion'),
  // « acquitter et ses formes » : acquitter, acquitte, acquittée, acquittement…
  mot('acquitter', 'acquitt\\p{L}*', false),
  mot('github', 'github', false),
  mot('jeton', 'jeton'),
  mot('ticket', 'ticket'),
  mot('rfm', 'rfm', false),
  mot('cadence', 'cadence'),
  mot('moteur', 'moteur'),
  mot('canvas', 'canvas', false),
  mot('campagne', 'campagne'),
  mot('interrupteur', 'interrupteur'),
  // Codes de modèle (T1 à T15, F1 à F4) : avec la casse, ils s'écrivent toujours en capitales.
  code('code_modele_t', 'T\\d{1,2}'),
  code('code_modele_f', 'F\\d'),
  { id: 'signe_paragraphe', motif: /§/gu },
  // Codes de la machine : snake_case (colisee_en_attente), CAPITALES_AVEC_TIRET_BAS (GITHUB_JETON_DECLENCHEUR), capitales de six lettres ou plus
  // (COLISPRIVE).
  code('snake_case', '[a-z][a-z0-9]*(?:_[a-z0-9]+)+'),
  code('capitales_tiret_bas', '[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+'),
  code('capitales_longues', '[A-Z]{6,}'),
];

// Les mots du §4, pour l'affichage d'un rapport (une règle par entrée, sans le détail des expressions).
export const MOTS_INTERDITS: readonly string[] = REGLES_MOTS_INTERDITS.map((r) => r.id);

export interface MotTrouve {
  regle: string;
  mot: string;
  // Position du mot dans le texte normalisé (NFC) et extrait court autour, pour retrouver l'endroit sans recopier toute la page.
  index: number;
  extrait: string;
}

const EXTRAIT = 24;

// Tous les mots interdits d'un texte, dans l'ordre où ils apparaissent. Texte normalisé en NFC : « é » décomposé ne doit rien cacher.
export function trouverMotsInterdits(texte: string): MotTrouve[] {
  const t = texte.normalize('NFC');
  const trouves: MotTrouve[] = [];
  const vus = new Set<string>(); // une même occurrence ne se rapporte qu'une fois, par la première règle qui la trouve (« DOSSIER » : mot, puis capitales)
  for (const regle of REGLES_MOTS_INTERDITS) {
    for (const m of t.matchAll(regle.motif)) {
      const index = m.index ?? 0;
      if (vus.has(`${index}:${m[0].length}`)) continue;
      vus.add(`${index}:${m[0].length}`);
      trouves.push({
        regle: regle.id, mot: m[0], index,
        extrait: t.slice(Math.max(0, index - EXTRAIT), index + m[0].length + EXTRAIT).replace(/\s+/g, ' ').trim(),
      });
    }
  }
  return trouves.sort((a, b) => a.index - b.index);
}

export const estSurPourEquipe = (texte: string): boolean => trouverMotsInterdits(texte).length === 0;

// Traduction d'un texte reçu d'une action (message de refus, de retour ou d'erreur) : le texte passe tel quel s'il est propre, sinon l'équipe
// voit le repli (le libellé d'équipe du code, pris de vocabulaire-equipe.ts). Jamais un texte « nettoyé » à moitié.
export const texteSurPourEquipe = (texte: string, repli: string): string => (estSurPourEquipe(texte) ? texte : repli);

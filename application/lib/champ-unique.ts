// Champ unique de la barre du haut (lot P1, docs/ux-equipe.md §2 et §5), agent ouvert : la saisie cherche une cliente ou pose une question.
// Rien n'est aiguillé en cachette : sous le champ, les deux gestes sont montrés, et celui que fera Entrée est mis en avant. Cette fonction
// choisit seulement lequel est mis en avant d'abord ; une flèche ou un clic prend l'autre.
//
// Règle de sûreté : par défaut, c'est une recherche. La saisie ne part à l'agent que si c'est clairement une question : elle finit par un
// point d'interrogation, ou elle commence par un mot de question sans ambiguïté (« combien », « pourquoi », « est-ce »…) suivi d'au moins
// deux mots. Les mots sont comptés sur les espaces seulement : « Anne-Marie Le Gall-Durand » fait trois mots, une particule compte pour un.
// Les mots qui peuvent ouvrir un nom ou un salon (« est », « que », « a », « y », « liste », « compte ») ne décident jamais.
export type Choix = 'chercher' | 'demander';

export const MOTS_APRES_QUESTION = 2;

const MOTS_DE_QUESTION = new Set([
  'combien', 'qui', 'quel', 'quelle', 'quels', 'quelles', 'quand', 'pourquoi', 'comment', 'où', 'quoi', 'lequel', 'laquelle', 'lesquels',
  'lesquelles', 'est-ce', 'qu’est-ce', 'qu\'est-ce',
]);

export function choixParDefaut(saisie: string): Choix {
  const t = saisie.normalize('NFC').trim().toLocaleLowerCase('fr-FR');
  if (t === '') return 'chercher';
  if (/[?？]$/.test(t)) return 'demander';
  const mots = t.split(/\s+/u);
  return MOTS_DE_QUESTION.has(mots[0]!) && mots.length > MOTS_APRES_QUESTION ? 'demander' : 'chercher';
}

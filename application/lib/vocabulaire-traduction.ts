// Mots de la traduction (TRADUCTION-1215) : phrases courtes, sans détail technique (lib/mots-equipe.ts).
import { nomLangue } from '../../core/langues.ts';

const de = (code: string): string => {
  const n = nomLangue(code);
  return n === null ? 'd’une autre langue' : /^[aeiouh]/.test(n) ? `de l’${n}` : `du ${n}`;
};
const en = (code: string): string => (nomLangue(code) === null ? 'dans sa langue' : `en ${nomLangue(code)}`);

export const TRADUCTION = {
  traduitDe: (code: string): string => `Traduit ${de(code)}`,
  original: 'Message d’origine',
  traduire: 'Traduire en français',
  traduireReponse: (code: string): string => `Traduire ${en(code)}`,
  traduireEnCours: 'Traduction…',
  revenirFrancais: 'Revenir au français',
  reponseTraduite: (code: string): string => `Votre réponse est traduite ${en(code)}. Relisez-la avant d’envoyer.`,
  reponseVide: 'Écrivez d’abord votre réponse en français.',
  tropLong: 'Réponse trop longue pour être traduite.',
  gardeRefusee: 'La traduction changeait un numéro ou un lien. Votre texte n’a pas bougé.',
  indisponible: 'Traduction indisponible pour le moment.',
  aideReponse: (code: string): string => `La cliente écrit ${en(code)}. Écrivez en français, puis traduisez.`,
} as const;

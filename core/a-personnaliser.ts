// Marqueur « à personnaliser » (Simon, 2026-11-23, flux manquants : « aucune valeur vide, que des placeholder à remplacer ou personnaliser ; si c'est une
// valeur fictive ou tu sais pas, dans le brouillon tu indiques [valeurfictiveàpersonnaliser] et c'est dans le modèle ce qui sera envoyé sans que cela
// empêche le flux d'avancer et nous donner un vert »). Forme exacte, visible dans le texte du modèle : « [à personnaliser : <quoi>] », sans crochet
// imbriqué ni retour à la ligne. Le rendu le garde tel quel (core/modeles.ts remplir) : l'ombre, la simulation et le banc comptent le cas normalement.
// Garde d'orchestrateur : en ENVOI RÉEL, un texte qui porte encore un marqueur n'est jamais envoyé à une cliente (jobs/actions.ts à la planification
// et juste avant l'appel, connectors/gmail-envoi.ts en dernière ligne). Module pur, sans import : le composant client de /modeles et le connecteur le lisent.
export const MARQUEUR_PERSONNALISER = /\[à personnaliser : [^[\]\n]+\]/g;
export const marqueursAPersonnaliser = (texte: string): string[] =>
  [...new Set([...texte.matchAll(MARQUEUR_PERSONNALISER)].map((m) => m[0]))];
// Garde d'envoi, plus large que la forme exacte : tout crochet qui parle de personnaliser ou d'une valeur fictive (une forme tapée à la main, sans
// accent ou sans espace), un marqueur {A_RENSEIGNER:…} ou le texte d'aperçu « à renseigner : » (core/modeles.ts montrerMarqueur).
const INTERDIT_A_L_ENVOI = /\[[^\]\n]*(?:personnalis|fictiv)[^\]\n]*\]|\{A_RENSEIGNER|à renseigner :/i;
export const porteUnMarqueur = (texte: string): boolean => INTERDIT_A_L_ENVOI.test(texte);

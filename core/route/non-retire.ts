import { motif } from './texte.ts';

// MODELES-MANQUANTS-1202 (point 2, décision 29) : colis non retiré, revenu ou renvoyé à l'expéditeur (formes repliées : « dépassé » devient « depase »,
// « d'aller » devient « daler »). Liste fermée, positive : un retrait encore possible, une adresse ou un point relais à changer n'y sont pas.
export const NON_RETIRE: readonly RegExp[] = [
  'pas retire*',
  'pas ete retire*',
  'non retire*',
  'pas eu le temps de le|la|les recuper*|retir*|chercher',
  'pas eu le temps daler le|la|les chercher|recuper*',
  'pas pu daler le|la|les chercher',
  'retour* a|chez lexpediteur',
  'retourne* a|chez lexpediteur',
  'renvoy* a|chez lexpediteur',
  'delai* de retrait|garde depase*',
  'delai* depase*',
].map((m) => motif(m));

// Un texte envoyé est-il un gabarit rempli, sans autre changement ? (lot K, revue adverse ; déplacé ici par COPILOTE-1218 pour servir aussi au
// passage : une réponse type envoyée telle quelle par l'équipe compte comme « C'est juste » sur la carte du service, store/envois-tels-quels.ts).
// Chaque variable vaut une valeur de sa forme, jamais une phrase : un paragraphe ajouté par l'équipe ne passe jamais pour une valeur.
// Espaces d'une ligne réduites, lignes vides retirées : une variable ne peut jamais avaler un retour à la ligne (un paragraphe ajouté).
const normaliser = (t: string): string => t.normalize('NFC').replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/[ \t\u00a0\u202f]+/g, ' ').trim()).filter((l) => l !== '').join('\n');
const echapper = (t: string): string => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Forme permise de la valeur de chaque variable (revue adverse du lot K) : un prénom est fait de un à trois mots de lettres, sans ponctuation de
// phrase ; un numéro, de lettres, de chiffres et de tirets. Une phrase ajoutée par l'équipe ne peut donc jamais passer pour une valeur.
const MOT_NOM = "\\p{L}[\\p{L}'’\\-]{0,30}";
const FORMES: Record<string, string> = {
  prenom: `${MOT_NOM}(?: ${MOT_NOM}){0,2}`,
  nom: `${MOT_NOM}(?: ${MOT_NOM}){0,2}`,
  commande: '#?[\\p{L}\\p{N}\\-]{1,30}',
  numero_commande: '#?[\\p{L}\\p{N}\\-]{1,30}',
};
const FORME_AUTRE = '[^\\s,.;:!?]{1,120}';

// Le texte envoyé est-il le gabarit rempli, sans autre changement ? Chaque variable vaut une valeur de sa forme (FORMES), jamais une phrase.
export function texteTelQuel(gabarit: string, texte: string): boolean {
  const g = normaliser(gabarit);
  const noms = [...g.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]!);
  const morceaux = g.split(/\{[a-z_]+\}/);
  const motif = new RegExp(`^${morceaux.map((m, i) => echapper(m) + (i < noms.length ? `(?:${FORMES[noms[i]!] ?? FORME_AUTRE})` : '')).join('')}$`, 'u');
  return motif.test(normaliser(texte));
}


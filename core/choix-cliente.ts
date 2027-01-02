// CHOIX-CLIENTE-1225 (Simon, 2026-12-25 : « le choix appartient au client, on propose et il choisit, puis grâce à la réponse on agit et on laisse l'exécution finale dans à confirmer
// pour browx ») : après une preuve transmise à Futurlog (core/ticket-service.ts, motif `preuve`), le service propose le renvoi ou le remboursement du produit, lit la réponse
// et prépare la fiche « à confirmer ». Module PUR : aucun montant, aucune promesse, rien ne part d'ici.
import { plier } from './anonymize.ts';

export interface ChoixRecu { choix: Choix; commande: string; article: number | null } // `article` : rang dans les lignes Shopify de la commande ; null : non reconnu
export type Choix = 'renvoi' | 'remboursement';
export interface LigneCommande { titre: string; sku: string | null; quantite: number }

// Paragraphe ajouté par le code après le texte de l'IA (jobs/actions.ts) : la validation par l'équipe y est dite, rien n'est accordé.
export const PROPOSITION_CHOIX = [
  'Pour la suite, le choix vous appartient : le renvoi du produit concerné, ou son remboursement. Que préférez-vous ?',
  'Merci de nous répondre à cet e-mail en précisant le nom du produit. Notre équipe valide ensuite votre choix et vous le confirme.',
].join('\n\n');

const mots = (t: string): string => ` ${plier(t).replace(/[^a-z0-9]+/g, ' ').trim()} `;
const PROPOSE = /\b(?:prefere[zr]?|choix vous appartient|choisi\w*|souhaite[zr]?|convien\w*)\b/;
const solutions = (t: string): Set<Choix> => new Set<Choix>([
  ...(/ (?:renvoi|renvoyer|renvoyez|renvoie|reexpedi\w*|remplacement|remplacer|echange\w*|reenvi\w*|resend|replacement) /.test(t) ? ['renvoi' as const] : []),
  ...(/ (?:rembours\w*|reembols\w*|refund\w*) /.test(t) ? ['remboursement' as const] : []),
]);
// Notre dernier message proposait-il les deux solutions, avec une question ?
export function choixPropose(notreDernier: string | null): boolean {
  if (notreDernier === null || !notreDernier.includes('?')) return false;
  const t = mots(notreDernier);
  return PROPOSE.test(t) && solutions(t).size === 2;
}
// Refus, condition, attente ou reproche : une personne lit. « Je ne veux pas de remboursement, le renvoi » nomme les deux : rien non plus.
const DOUTE = / (?:ne|n|pas|non|ni|sauf|sinon|mais|toujours|aucun\w*|jamais|encore|deja|no|not|pero|but) /;
export function choixDeLaCliente(notreDernier: string | null, texte: string): Choix | null {
  if (!choixPropose(notreDernier) || texte.includes('?')) return null;
  const t = mots(texte);
  const s = [...solutions(t)];
  return s.length === 1 && !DOUTE.test(t) && t.trim().split(' ').length <= 60 ? s[0]! : null;
}
// CHOIX-SEUL-1231 (demande 926) : elle ne dit que son choix, avec au plus sa raison. Un mot d'une autre demande, ou un message long : l'IA rédige, comme avant.
const AUTRE_DEMANDE = / (?:facture\w*|adresse|numero|telephone|appel\w*|code|promo\w*|avoir|bon|frais|quand|combien|delai\w*|date|vite|rapid\w*|relais|domicile|retour\w*|annul\w*|banque|litige|plainte|inadmissible|honte|reponse|savoir|pouvez|pourriez|aussi|egalement|ainsi que|par contre|en plus) /;
export function choixSeul(notreDernier: string | null, texte: string): Choix | null {
  const c = choixDeLaCliente(notreDernier, texte);
  const t = mots(texte);
  return c !== null && !AUTRE_DEMANDE.test(t) && t.trim().split(' ').length <= 25 ? c : null;
}
// CHOIX-REEXPEDITION-1229 (demande 947) : l'équipe, ou T181, a proposé à une cliente dont le colis est revenu la réexpédition en point relais ou à domicile, parfois le remboursement.
// Sa réponse en nomme une seule : c'est son choix, l'équipe l'organise. Aucune fiche n'en est tirée (décision 29 : le choix revient à l'équipe). Une question ou un doute : null.
export type ChoixReexpedition = 'domicile' | 'relais' | 'remboursement';
export function choixDeReexpedition(notreDernier: string | null, texte: string): ChoixReexpedition | null {
  if (notreDernier === null || texte.includes('?')) return null;
  const n = mots(notreDernier), t = mots(texte);
  if (!/ (?:reexpedi\w*|renvoyer|renvoi) /.test(n) || !/ domicile /.test(n) || !/ (?:point relais|point de retrait) /.test(n)) return null;
  const nommes: ChoixReexpedition[] = [
    ...(/ (?:a domicile|domicile|chez moi) /.test(t) ? ['domicile' as const] : []),
    ...(/ (?:points? relais|relais|point de retrait|locker|mondial relay) /.test(t) ? ['relais' as const] : []),
    ...(/ rembours\w* /.test(t) ? ['remboursement' as const] : []),
  ];
  return nommes.length === 1 && !DOUTE.test(t) && t.trim().split(' ').length <= 60 ? nommes[0]! : null;
}
// CHOIX-ATTENTE-1230 (demande 986) : produit en rupture, l'équipe propose d'attendre le réassort, le remboursement ou un autre produit ; elle répond « j'attends le réassort ».
// Son choix est nommé et seul : l'attendre. Une question, un délai, un reproche, ou une autre solution citée : null.
const RETOUR_EN_STOCK = / (?:reassort\w*|reapprovisionn\w*|(?:retour|remise|remis|revenu|arrivee?) (?:en|du) stock) /;
const ATTENDRE = / (?:j attends|j attendrai|attendre|patienter|patiente|patienterai) /;
const PAS_UN_CHOIX = / (?:depuis|quand|combien|delai\w*|longtemps|trop|marre|inadmissible|annul\w*|opter|opte|gamme|kit|avoir|avant|sinon|dernier\w*) /;
export function attenteChoisie(notreDernier: string | null, texte: string): boolean {
  if (notreDernier === null || texte.includes('?')) return false;
  const n = mots(notreDernier), t = mots(texte.replace(/<?https?:\/\/\S+/g, ' '));
  if (!/ (?:attendre|patienter) /.test(n) || !RETOUR_EN_STOCK.test(n) || solutions(n).size === 0 || !/ (?:choi\w*|solutions?|options?|prefere\w*) /.test(n)) return false;
  return ATTENDRE.test(t) && (RETOUR_EN_STOCK.test(t) || / (?:prefere|choisis|souhaite|veux|vais|prefererais|choix) /.test(t))
    && solutions(t).size === 0 && !DOUTE.test(t) && !PAS_UN_CHOIX.test(t) && t.trim().split(' ').length <= 40;
}
// Dès son premier message : « merci de me renvoyer l'article manquant ». Une seule solution nommée, demandée, sans doute.
const DEMANDE = / (?:merci de|pouvez vous|pourriez vous|je (?:souhaite|voudrais|veux|prefere|demande|souhaiterais|prefererais)|j aimerais|quiero|quisiera|please) /;
export function souhaitDeLaCliente(texte: string): Choix | null {
  const phrases = texte.split(/(?<=[.!?\n])\s*/).map(mots).filter((p) => DEMANDE.test(p) && solutions(p).size > 0);
  const s = new Set(phrases.flatMap((p) => [...solutions(p)]));
  return s.size === 1 && !phrases.some((p) => DOUTE.test(p)) ? [...s][0]! : null;
}

// Article de la commande que la cliente nomme : un mot du titre qu'aucun autre article de la commande ne porte. Deux articles possibles, ou aucun : null, jamais deviné.
const VIDES = new Set(['brow', 'pro', 'pour', 'avec', 'sans', 'nouvelle', 'nouveau', 'generation', 'pack', 'the', 'and', 'les', 'des']);
export function articleNomme(lignes: readonly LigneCommande[] | null | undefined, texte: string): number | null {
  if (lignes == null || lignes.length === 0) return null;
  if (lignes.length === 1) return 0;
  const dits = new Set(mots(texte).trim().split(' '));
  const titres = lignes.map((l) => new Set(mots(l.titre).trim().split(' ').filter((m) => m.length > 3 && !VIDES.has(m))));
  const nommes = titres.flatMap((t, i) => ([...t].some((m) => dits.has(m) && titres.every((x, k) => k === i || !x.has(m))) ? [i] : []));
  return nommes.length === 1 ? nommes[0]! : null;
}

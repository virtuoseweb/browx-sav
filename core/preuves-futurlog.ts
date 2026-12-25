// PIECES-FUTURLOG-1225 : Futurlog demande-t-il des preuves de la cliente ? Tri en code du dernier message lu au portail (texte non fiable, jamais recopié). Liste fermée,
// écrite sur les 700 messages de Futurlog relevés du 2026-08-28 au 2026-12-24 : deux gabarits (« pièces justificatives obligatoires à obtenir de la part de votre
// client », « une photo de chaque produit endommagé ») et quelques demandes courtes (« est-ce que je peux avoir une photo du colis ? »).
//  - `attestation` : contestation de livraison, attestation sur l'honneur ; Futurlog y demande aussi la pièce d'identité, qu'une personne seule transmet ;
//  - `photos` : produit abîmé, erreur de préparation, état du colis.
// Jamais : la preuve de livraison (elle vient du transporteur), la photo d'une page de la boutique, un accusé (« merci pour les photos »).
import { plier } from './route/texte.ts';
import { sansSignatureFuturlog } from './suite-portail.ts';

export type PreuveDemandee = 'photos' | 'attestation';

// Écrits sur le texte plié (sans accent ni apostrophe, lettres doublées réduites à une).
const ATTESTATION = /\bpieces justificatives obligatoires\b|\bdans le cas d ?une contestation\b|\batestation (?:sur l ?honeur|de non reception)|\bcontestation\b.*\bdocument\b|\bdocument\b.*\bcontestation\b|\bremplir ce document\b/;
const PHOTOS = /\bune photo de (?:chaque|l ?ensemble|l ?etiquete)\b|\bdans le cas d ?une ereur de preparation\b|\b(?:avoir|envoyer|fournir|transmetre|parvenir|avez vous|vous avez)(?: \w+){0,3} photos?\b/;
const HORS_SUJET = /\bne remonte pas\b|\bsur votre (?:site|boutique|page|shopify)\b|\bmerci pour (?:les|la|vos) photos?\b|\bphotos? des codes? bar/;

export function preuveDemandee(texte: string): PreuveDemandee | null {
  const lues = sansSignatureFuturlog(texte).split(/(?<=[.!?…:])\s+|\n+/).map((x) => plier(x).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()).filter((x) => x !== '' && !HORS_SUJET.test(x));
  if (lues.some((x) => ATTESTATION.test(x))) return 'attestation';
  return lues.some((x) => PHOTOS.test(x)) ? 'photos' : null;
}

// Message qui accompagne les preuves. Il dit ce qui est joint, jamais que le dossier est complet ni ce que les photos montrent : Futurlog juge.
export function texteDesPreuves(d: { commande: string | null; pieces: number; video: boolean }): string {
  const commande = d.commande === null ? '' : ` pour la commande ${d.commande}`;
  return [
    'Bonjour,', '',
    d.pieces === 1 ? `Vous trouverez ci-joint la pièce transmise par la cliente${commande}.` : `Vous trouverez ci-joint les ${d.pieces} pièces transmises par la cliente${commande}.`,
    ...(d.video ? ['Elle nous a aussi envoyé une vidéo, que nous ne pouvons pas joindre ici.'] : []),
    'S’il vous manque un élément, dites-nous lequel et nous le lui demanderons.', '', 'Merci d’avance.',
  ].join('\n');
}

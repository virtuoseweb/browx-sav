// TICKET-SERVICE-1225 (Simon, 2026-12-25 : « le système doit lui-même aussi faire les tickets futurlog […] il a accès à l'api shopify et futurlog pourtant il
// agit pas ») : quand la voie C répond à une demande que les règles n'ont pas traitée, le service écrivait « nous vérifions » et n'ouvrait rien. Module PUR : dit
// si les faits lus permettent d'ouvrir le ticket Futurlog que l'équipe aurait ouvert, et lequel. Il part par le chemin des messages de l'équipe
// (`tickets_manuels`, jobs/tickets-manuels.ts : un appel, jamais rejoué), et la réponse de Futurlog revient à la cliente par SUITE-PORTAIL-1223.
//  - `relais` : la cliente envoie la capture du point relais que nous lui avons demandée, colis pas encore fermé chez Futurlog ;
//  - `preuve` (PREUVES-FUTURLOG-1225, Simon : « quand il a une preuve, une pièce, il doit être capable de l'envoyer direct à futurlog, créer le ticket ») : article manquant,
//    mauvais article ou casse à la livraison, avec une photo du produit LUE. La photo ne décide jamais seule (G4) : les lectures et le texte disent la même chose ;
//  - `colis` : colis en route sans mouvement chez le transporteur au-delà du délai de la ligne C (F1), question sur la livraison.
// Jamais si un ticket porte déjà la commande (équipe comprise) ou si on ne sait pas s'il y en a un ; jamais sur un renvoi, une commande annulée, remboursée ou en retour.
import { estFormatFuturlog } from './pieces-futurlog.ts';
import { immobiliteLue } from './suivi-transporteur.ts';
import { plier } from './anonymize.ts';
import { lire } from './route/lexiques.ts';
import type { CodesPiece, PieceLue } from './route/pieces.ts';
import type { CommandeLue, Entree } from './route/types.ts';

export const MOTIFS_TICKET_SERVICE = ['relais', 'colis', 'preuve'] as const;
export type MotifTicketService = (typeof MOTIFS_TICKET_SERVICE)[number];
export interface TicketService { motif: MotifTicketService; commande: string; nature?: 'casse' | 'erreur'; rangs?: number[] } // `rangs` : pièces lues à joindre (motif `preuve`)
export const AUTEUR_TICKET_SERVICE = 'Service automatique';
// Mêmes délais que la ligne C du routeur (core/route.ts IMMOBILE_N_JO, NON_ENLEVE_N_JO ; égalité testée).
export const SEUILS_COLIS = { enRoute: 2, nonEnleve: 1 } as const;

// Dernier message écrit de notre côté dans les échanges (jobs/entree.ts echangesDuFil), et demande de la capture du point relais par ce message.
const deNotreCote = (echanges: string | undefined): string[] =>
  (echanges ?? '').split(/\n\n(?=(?:Cliente|Équipe|Service|Logisticien) : )/).filter((m) => /^(?:Équipe|Service) : /.test(m)).map((m) => m.replace(/^\S+ : /, ''));
export const dernierDeNotreCote = (echanges: string | undefined): string | null => deNotreCote(echanges).at(-1) ?? null;
export function captureRelaisDemandee(echanges: string | undefined): boolean {
  const m = dernierDeNotreCote(echanges);
  if (m === null) return false;
  const t = plier(m).replace(/\s+/g, ' '); // un e-mail coupé à 72 caractères écrit « point⏎relais » (demande 908)
  return /\bcaptures?\b/.test(t) && /\b(?:points? (?:de )?(?:relais|retrait)|mondial relay)\b/.test(t);
}

// RELAIS-DU-RENVOI-1230 (demande 908) : l'équipe propose de renvoyer la commande et demande la capture du point relais. La suite porte sur ce renvoi : l'état du premier colis
// (« disponible dans votre point relais »), que la cliente vient de dire introuvable, n'est plus une réponse. Lu sur le dernier message de l'ÉQUIPE : une réponse du service écrite
// depuis n'efface pas sa proposition.
export function renvoiParRelaisPropose(echanges: string | undefined): boolean {
  const m = (echanges ?? '').split(/\n\n(?=(?:Cliente|Équipe|Service|Logisticien) : )/).filter((x) => x.startsWith('Équipe : ')).at(-1);
  if (m === undefined || !captureRelaisDemandee(m)) return false;
  return plier(m).replace(/\s+/g, ' ').split(/(?<=[.!?]) /).some((t) => /\b(?:renvoi|renvoyer|renvoyons|reexpedi\w*)\b/.test(t) && !/\b(?:ne|pas|apres|une fois|retour)\b|\bn['’]/.test(t));
}

export const enPointMondialRelay = (c: Pick<CommandeLue, 'carrierCode' | 'livraisonRelais'>): boolean => c.carrierCode === null ? c.livraisonRelais === true : c.carrierCode.startsWith('MRE');

// La capture demandée, et elle seule : une pièce, lue, reconnue comme capture d'écran, dans un format que Futurlog accepte. Une photo de produit, une vidéo, une
// pièce non lue ou deux images : aucun ticket (il dirait « visible sur la capture jointe »), une personne regarde.
export function captureSeule(p: Entree['pieces']): boolean {
  const l = p?.lues[0];
  return p !== undefined && p.nonLue === null && p.lues.length === 1 && l !== undefined && l.codes.type_piece === 'capture_ecran' && !l.codes.instruction_detectee
    && estFormatFuturlog(l.format);
}

// Pièces de la cliente qui peuvent partir chez Futurlog : lues, et reconnues comme une photo du produit ou du colis, ou une attestation. Jamais une pièce d'identité, une
// capture (relevé bancaire), une facture, une pièce non lue ou douteuse : rien n'est transmis à l'aveugle. Aucune photo du produit : rien ne part.
const PREUVES: readonly CodesPiece['type_piece'][] = ['photo_produit', 'photo_colis_etiquette', 'attestation'];
export function preuvesAJoindre(lues: readonly PieceLue[]): number[] {
  if (lues.some((l) => l.codes.instruction_detectee)) return [];
  const bonnes = lues.filter((l) => PREUVES.includes(l.codes.type_piece) && !l.codes.identite_visible && estFormatFuturlog(l.format));
  // Le produit posé sur l'étiquette du colis est lu « étiquette » (demande 893) : le produit visible compte, quel que soit le type retenu.
  return bonnes.some((l) => l.codes.type_piece !== 'attestation' && l.codes.produit_visible) ? bonnes.map((l) => l.rang) : [];
}
// Casse à la livraison, jamais la qualité du produit (couleur, odeur, texture, date, lot, bouchon qui fuit) : Futurlog n'y peut rien (demandes 832, 645, 479, 368).
const CASSE = /\b(?:cas[es]+|explose[es]*|ecrase[es]*|brise[es]*|fendue?s?|plie[es]*|ecoule[es]*|coule[es]*|renverse[es]*|endomage[es]*|abime[es]*|broken|damaged|roto|rota|danad[oa]s?)\b/;
const QUALITE = /\b(?:couleur|teinte|odeur|texture|oxyde[es]*|perime[es]*|peremption|seches?|ancien(?:e)? formule|efet|eficace|tient pas|resultat)\b/;
const ERREUR_DE_LA_CLIENTE = /\b(?:je me suis trompe|j ?ai mal (?:lu|commande)|mon ereur|persuade d|par ereur j ?ai commande)\b/;
// Lettres doublées réduites à une : les listes ci-dessus sont écrites ainsi (« case » = cassé, « ereur » = erreur).
const plat = (t: string): string => plier(t).replace(/[^a-z0-9 ]+/g, ' ').replace(/([a-z])\1+/g, '$1').replace(/\s+/g, ' ');
export function natureDeLaPreuve(texte: string, intentions: readonly (string | null | undefined)[], justificatifsDemandes: boolean): 'casse' | 'erreur' | null {
  if (lire(texte).signaux.has('sante')) return null;
  const t = plat(texte);
  const lues = intentions.filter((x): x is string => x != null && x !== 'sans_demande');
  if (justificatifsDemandes ? lues.every((x) => x === 'erreur_preparation') : lues.length > 0 && lues.every((x) => x === 'erreur_preparation')) return ERREUR_DE_LA_CLIENTE.test(t) ? null : 'erreur';
  return lues.includes('produit_defectueux') && lues.every((x) => x === 'produit_defectueux' || x === 'erreur_preparation') && CASSE.test(t) && !QUALITE.test(t) ? 'casse' : null;
}
// En main de la cliente : partie depuis un jour au moins, quel que soit l'état relevé (826 : reçue, et toujours « en route » chez Futurlog cinq jours après).
export const PREUVE_JOURS_MAX = 30;
export const ETATS_PARTIS: readonly number[] = [40, 50, 55, 60, 70, 90];
export function colisEntreSesMains(c: Pick<CommandeLue, 'etat' | 'etatsColis' | 'livreeIlYaJours' | 'expedieeIlYaJours'>): boolean {
  const age = c.livreeIlYaJours ?? c.expedieeIlYaJours;
  return ETATS_PARTIS.includes(c.etat) && c.etatsColis.length > 0 && (c.etat === 90 || (c.expedieeIlYaJours ?? 0) >= 1) && age !== null && age <= PREUVE_JOURS_MAX;
}
function ticketDePreuve(d: { entree: Readonly<Entree>; numero: string; commande: CommandeLue; intentions: readonly (string | null | undefined)[] }): TicketService | null {
  const c = d.commande;
  if (d.entree.pieces === undefined || !colisEntreSesMains(c) || (c.manque != null && c.manque.length > 0)) return null; // `manque` : article en rupture, parti sans lui (599, 636, 721, 733)
  const nature = natureDeLaPreuve(d.entree.messages.map((m) => m.texte).join('\n'), d.intentions, d.entree.fil.etat === 'JUSTIFICATIFS_DEMANDES');
  const rangs = nature === null ? [] : preuvesAJoindre(d.entree.pieces.lues);
  return nature === null || rangs.length === 0 ? null : { motif: 'preuve', commande: d.numero, nature, rangs };
}

const libre = (c: CommandeLue): boolean => !c.annulee && !c.remboursement && !c.articleRembourse && !c.retourExistant && c.renvoi !== true && c.etatRelu === true;
export function ticketDuService(d: {
  entree: Readonly<Entree>; numero: string | null; intentions: readonly (string | null | undefined)[]; echanges?: string | undefined; maintenant: Date;
}): TicketService | null {
  const c = d.numero === null ? undefined : d.entree.commandes[d.numero];
  if (d.numero === null || !/^#\d{5}$/.test(d.numero) || c === undefined || !libre(c)) return null;
  if (!(c.emailIdentique === true && d.entree.expediteur.authentifie === true && d.entree.expediteur.replyToDifferent === false)) return null;
  const tickets = d.entree.contexte.ticketsFuturlog?.[d.numero];
  if (tickets !== undefined && tickets !== 'aucun' && tickets !== 'ancien') return null; // commande retrouvée dans la conversation : non lus ici, relus par store/ticket-service.ts
  if (captureRelaisDemandee(d.echanges)) {
    return captureSeule(d.entree.pieces) && enPointMondialRelay(c) && [1, 25, 30].includes(c.etat) && !c.colise && c.expedieeIlYaJours === null && c.fulfillment === 'UNFULFILLED'
      ? { motif: 'relais', commande: d.numero } : null;
  }
  const preuve = ticketDePreuve({ entree: d.entree, numero: d.numero, commande: c, intentions: d.intentions });
  if (preuve !== null) return preuve;
  if (!d.intentions.some((x) => x === 'suivi_colis' || x === 'point_relais')) return null;
  if (![40, 55, 60].includes(c.etat) || c.etatsColis.length !== 1 || c.suiviTransporteur == null || c.suiviTransporteur.etape === 'inconnu') return null;
  return immobiliteLue(c.suiviTransporteur, d.maintenant, SEUILS_COLIS) === 'immobile' ? { motif: 'colis', commande: d.numero } : null;
}

// Textes fixes, sans donnée de la cliente (le point choisi est dans la capture jointe). `colis` : le texte du modèle F1 (templates/futurlog-ticket-reclamation.md).
export function texteTicketService(t: TicketService): { sujet: string; texte: string } {
  const n = t.commande.replace('#', '');
  if (t.motif === 'preuve') {
    return t.nature === 'casse'
      ? { sujet: `${n} - Produit endommagé à la réception`, texte: `Bonjour,\n\nCommande : ${n}\n\nLa cliente signale un produit endommagé à la réception de son colis (photos en pièces jointes).\n\nMerci d’ouvrir une réclamation auprès du transporteur, et de nous dire s’il vous manque un élément : nous le lui demanderons.\n\nL’équipe Brow.X Professionnel` }
      : { sujet: `${n} - Erreur de préparation`, texte: `Bonjour,\n\nCommande : ${n}\n\nLa cliente signale un article manquant ou différent de sa commande (éléments en pièces jointes).\n\nMerci de vérifier la préparation, de nous dire si l’erreur est confirmée et, dans ce cas, de prendre en charge les frais de la commande de renvoi. S’il vous manque un élément, dites-nous lequel.\n\nL’équipe Brow.X Professionnel` };
  }
  if (t.motif === 'colis') return { sujet: `${n} - Où est le colis ?`, texte: `${n} - Où est le colis ? FAIRE UNE RECLAMATION, merci.\n\nNuméro de commande : ${n}` };
  return {
    sujet: `${n} - Changement de point relais`,
    texte: `Bonjour,\n\nCommande : ${n}\n\nLa cliente demande à être livrée au point relais Mondial Relay visible sur la capture jointe.\n\nMerci de remplacer le point relais avant l’expédition et de nous confirmer la modification, ou de nous dire si ce n’est plus possible.\n\nL’équipe Brow.X Professionnel`,
  };
}

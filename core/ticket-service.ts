// TICKET-SERVICE-1225 (Simon, 2026-12-25 : « le système doit lui-même aussi faire les tickets futurlog […] il a accès à l'api shopify et futurlog pourtant il
// agit pas ») : quand la voie C répond à une demande que les règles n'ont pas traitée, le service écrivait « nous vérifions » et n'ouvrait rien. Module PUR : dit
// si les faits lus permettent d'ouvrir le ticket Futurlog que l'équipe aurait ouvert, et lequel. Il part par le chemin des messages de l'équipe
// (`tickets_manuels`, jobs/tickets-manuels.ts : un appel, jamais rejoué), et la réponse de Futurlog revient à la cliente par SUITE-PORTAIL-1223.
//  - `relais` : la cliente envoie la capture du point relais que nous lui avons demandée, colis pas encore fermé chez Futurlog ;
//  - `colis` : colis en route sans mouvement chez le transporteur au-delà du délai de la ligne C (F1), question sur la livraison.
// Jamais si un ticket porte déjà la commande (équipe comprise) ou si on ne sait pas s'il y en a un ; jamais sur un renvoi, une commande annulée, remboursée ou en retour.
import { estFormatFuturlog } from './pieces-futurlog.ts';
import { immobiliteLue } from './suivi-transporteur.ts';
import { plier } from './anonymize.ts';
import type { CommandeLue, Entree } from './route/types.ts';

export const MOTIFS_TICKET_SERVICE = ['relais', 'colis'] as const;
export type MotifTicketService = (typeof MOTIFS_TICKET_SERVICE)[number];
export interface TicketService { motif: MotifTicketService; commande: string }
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
  const t = plier(m);
  return /\bcaptures?\b/.test(t) && /\b(?:points? (?:de )?(?:relais|retrait)|mondial relay)\b/.test(t);
}

export const enPointMondialRelay = (c: Pick<CommandeLue, 'carrierCode' | 'livraisonRelais'>): boolean => c.carrierCode === null ? c.livraisonRelais === true : c.carrierCode.startsWith('MRE');

// La capture demandée, et elle seule : une pièce, lue, reconnue comme capture d'écran, dans un format que Futurlog accepte. Une photo de produit, une vidéo, une
// pièce non lue ou deux images : aucun ticket (il dirait « visible sur la capture jointe »), une personne regarde.
export function captureSeule(p: Entree['pieces']): boolean {
  const l = p?.lues[0];
  return p !== undefined && p.nonLue === null && p.lues.length === 1 && l !== undefined && l.codes.type_piece === 'capture_ecran' && !l.codes.instruction_detectee
    && estFormatFuturlog(l.format);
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
  if (!d.intentions.some((x) => x === 'suivi_colis' || x === 'point_relais')) return null;
  if (![40, 55, 60].includes(c.etat) || c.etatsColis.length !== 1 || c.suiviTransporteur == null || c.suiviTransporteur.etape === 'inconnu') return null;
  return immobiliteLue(c.suiviTransporteur, d.maintenant, SEUILS_COLIS) === 'immobile' ? { motif: 'colis', commande: d.numero } : null;
}

// Textes fixes, sans donnée de la cliente (le point choisi est dans la capture jointe). `colis` : le texte du modèle F1 (templates/futurlog-ticket-reclamation.md).
export function texteTicketService(t: TicketService): { sujet: string; texte: string } {
  const n = t.commande.replace('#', '');
  if (t.motif === 'colis') return { sujet: `${n} - Où est le colis ?`, texte: `${n} - Où est le colis ? FAIRE UNE RECLAMATION, merci.\n\nNuméro de commande : ${n}` };
  return {
    sujet: `${n} - Changement de point relais`,
    texte: `Bonjour,\n\nCommande : ${n}\n\nLa cliente demande à être livrée au point relais Mondial Relay visible sur la capture jointe.\n\nMerci de remplacer le point relais avant l’expédition et de nous confirmer la modification, ou de nous dire si ce n’est plus possible.\n\nL’équipe Brow.X Professionnel`,
  };
}

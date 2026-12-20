// Commandes payées que le logisticien n'a pas expédiées (COMMANDES-NON-EXPEDIEES-1219, demande de Brow.X du 2026-12-17 : « ouvrir un ticket chez Futurlog
// pour les commandes payées non traitées sous 2 jours »). Règle PURE : aucun appel, aucune horloge implicite, aucune donnée de cliente (n° de commande,
// dates, codes). Elle juge des faits déjà lus ailleurs : la commande Shopify (payée, non annulée, non remboursée, non expédiée), l'état gardé de la commande
// chez Futurlog (store/etats-futurlog.ts), les commandes en erreur de Futurlog (GetOrderErrors), les tickets déjà ouverts et les gestes d'adresse en cours.
// « En retard » : plus de N jours OUVRÉS (Paris, fériés compris, core/route/calendrier.ts joursOuvresEntreInstants) après le jour de la commande, N réglable
// (défaut 2) : une commande du lundi est en retard le jeudi, jamais le mercredi. Aucun fait inventé : précommande et rupture ne sont lues nulle part,
// donc aucune exclusion pour elles (l'équipe voit la commande et décide en préparant le ticket).
// Rien ne part seul : la liste propose, le ticket est préparé et envoyé par le clic d'une personne (store/tickets-commandes.ts).
import { joursOuvresEntreInstants } from './route/calendrier.ts';

export const CLE_NON_EXPEDIEES_ACTIVES = 'commandes_non_expediees_actives';
export const CLE_NON_EXPEDIEES_JOURS = 'commandes_non_expediees_jours';
export const CLES_NON_EXPEDIEES = [CLE_NON_EXPEDIEES_ACTIVES, CLE_NON_EXPEDIEES_JOURS] as const;
export const JOURS_NON_EXPEDIEES_DEFAUT = 2;
export const JOURS_NON_EXPEDIEES_BORNES = { min: 1, max: 10 } as const;

// Interrupteur : absent = coupé, `oui` ouvre, `non` coupe, toute autre valeur LÈVE (une valeur abîmée ne rouvre jamais une lecture).
export function nonExpedieesActivesDeValeur(brute: string | null): boolean {
  if (brute === null || brute === 'non') return false;
  if (brute === 'oui') return true;
  throw new Error(`${CLE_NON_EXPEDIEES_ACTIVES} : valeur inconnue`);
}

// Délai en jours ouvrés : absent = 2 ; entier de 1 à 10, sinon LÈVE.
export function nonExpedieesJoursDeValeur(brute: string | null): number {
  if (brute === null) return JOURS_NON_EXPEDIEES_DEFAUT;
  if (!/^(?:[1-9]|10)$/.test(brute)) throw new Error(`${CLE_NON_EXPEDIEES_JOURS} : valeur inconnue`);
  return Number(brute);
}

// Commande lue chez Shopify (connectors/shopify-non-expediees.ts) : statuts tels que reçus (PAID, REFUNDED… ; UNFULFILLED, FULFILLED…).
export interface CommandeALire {
  numero: string; // « #15400 »
  creeeLe: Date;
  annuleeLe: Date | null;
  statutPaiement: string | null;
  statutExpedition: string | null;
}

// Colis gardé de l'état Futurlog (store/schema.ts ColisGarde), réduit à ce que la règle lit.
export interface EtatFuturlogLu {
  codeEtat: number | null;
  colis: { numeroSuivi: string | null; dateExpedition: string | null }[];
}

export interface FaitsNonExpediee {
  futurlog: EtatFuturlogLu[] | null; // null : commande jamais vue chez Futurlog (le cas typique d'une commande non traitée)
  enErreurChezFuturlog: boolean | null; // GetOrderErrors ; null : lecture impossible, aucune exclusion (la liste ne cache rien sur un doute)
  ticketOuvert: boolean; // ticket Futurlog déjà ouvert (service ou équipe) pour cette commande
  adresseEnAttente: boolean; // geste de modification d'adresse en cours
}

export const RAISONS_EXCLUSION = [
  'annulee', 'non_payee', 'remboursee', 'expediee', 'expediee_futurlog', 'annulee_futurlog', 'en_erreur_futurlog', 'ticket_ouvert', 'adresse_en_attente',
] as const;
export type RaisonExclusion = (typeof RAISONS_EXCLUSION)[number];

export type JugementNonExpediee =
  | { enRetard: true; joursOuvres: number }
  | { enRetard: false; raison: RaisonExclusion | 'dans_les_delais' | 'date_illisible'; joursOuvres: number | null };

const CODE_ANNULEE_FUTURLOG = 6; // connectors/futurlog.ts : 6 = annulée

// Juge une commande à l'instant `maintenant`. Les exclusions passent AVANT le délai : une commande exclue n'est jamais proposée, quel que soit son âge.
export function jugerNonExpediee(c: CommandeALire, f: FaitsNonExpediee, maintenant: Date, joursMax: number): JugementNonExpediee {
  const jours = joursOuvresEntreInstants(c.creeeLe, maintenant);
  const exclue = (raison: RaisonExclusion): JugementNonExpediee => ({ enRetard: false, raison, joursOuvres: jours });
  if (c.annuleeLe !== null) return exclue('annulee');
  if (c.statutPaiement === 'REFUNDED' || c.statutPaiement === 'PARTIALLY_REFUNDED') return exclue('remboursee');
  if (c.statutPaiement !== 'PAID') return exclue('non_payee');
  if (c.statutExpedition !== 'UNFULFILLED') return exclue('expediee');
  if (f.futurlog !== null) {
    if (f.futurlog.some((e) => e.codeEtat === CODE_ANNULEE_FUTURLOG)) return exclue('annulee_futurlog');
    if (f.futurlog.some((e) => e.colis.some((k) => k.dateExpedition !== null || k.numeroSuivi !== null))) return exclue('expediee_futurlog');
  }
  if (f.enErreurChezFuturlog === true) return exclue('en_erreur_futurlog');
  if (f.ticketOuvert) return exclue('ticket_ouvert');
  if (f.adresseEnAttente) return exclue('adresse_en_attente');
  if (jours === null) return { enRetard: false, raison: 'date_illisible', joursOuvres: null };
  return jours > joursMax ? { enRetard: true, joursOuvres: jours } : { enRetard: false, raison: 'dans_les_delais', joursOuvres: jours };
}

// Ligne gardée pour l'écran : aucun nom, aucune adresse.
export interface LigneNonExpediee { commande: string; creeeLe: string; joursOuvres: number }

// Tri : les plus anciennes d'abord (la plus en retard en tête), puis par n° pour un ordre stable.
export function lignesEnRetard(
  commandes: readonly { commande: CommandeALire; faits: FaitsNonExpediee }[], maintenant: Date, joursMax: number,
): { lignes: LigneNonExpediee[]; exclues: Record<string, number> } {
  const lignes: LigneNonExpediee[] = [];
  const exclues: Record<string, number> = {};
  for (const { commande, faits } of commandes) {
    const j = jugerNonExpediee(commande, faits, maintenant, joursMax);
    if (j.enRetard) lignes.push({ commande: commande.numero, creeeLe: commande.creeeLe.toISOString(), joursOuvres: j.joursOuvres });
    else if (j.raison !== 'dans_les_delais') exclues[j.raison] = (exclues[j.raison] ?? 0) + 1;
  }
  lignes.sort((a, b) => a.creeeLe.localeCompare(b.creeeLe) || a.commande.localeCompare(b.commande));
  return { lignes, exclues };
}

// Texte prérempli du ticket, court, factuel, modifiable ; rien n'est envoyé par ce texte (store/tickets-commandes.ts, clic de la personne).
export const SIGNATURE_NON_EXPEDIEE = 'L’équipe Brow.X Professionnel';
const JOUR_FR = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' });
export function brouillonTicketNonExpediee(commande: string, creeeLe: Date): { sujet: string; texte: string } {
  const date = Number.isNaN(creeeLe.getTime()) ? '' : ` passée le ${JOUR_FR.format(creeeLe)}`;
  return {
    sujet: 'Commande payée non expédiée',
    texte: [
      'Bonjour,',
      '',
      `La commande ${commande}${date} n’est pas expédiée à ce jour. Merci de nous indiquer la raison et la date d’expédition.`,
      '',
      'Bien cordialement,',
      SIGNATURE_NON_EXPEDIEE,
    ].join('\n'),
  };
}

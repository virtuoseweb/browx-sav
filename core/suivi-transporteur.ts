// Fait « suivi transporteur » (SUIVI-COLIS-1202, décisions 27, 42 et 46 de Simon du 2026-12-02). Module pur : ni base ni réseau.
// Deux sources admises seulement (décision 46, aucune protection contournée) : les événements d'expédition de Shopify (remplis pour UPS aujourd'hui) et la
// page publique du lien de suivi Colis Privé. Aucun lecteur pour Mondial Relay, Colissimo, Chronopost, GLS ni DHL.
// Un événement ne garde que son étape (liste fermée) et sa date : ni ville, ni adresse, ni phrase, ni nom de signataire. Une phrase ou un statut inconnu
// devient l'étape `inconnu` (comptée par l'appelant), jamais devinée. Aucune date promise n'est lue (estimatedDeliveryAt n'est pas demandé à Shopify).
import { joursOuvresEntreInstants, partiesParis } from './route/calendrier.ts';

export const ETAPES_SUIVI = [
  'preparation', 'pris_en_charge', 'en_transit', 'en_livraison', 'tentative_echouee', 'point_relais', 'livre', 'inconnu',
] as const;
export type EtapeSuivi = (typeof ETAPES_SUIVI)[number];

export const SOURCES_SUIVI = ['shopify', 'colis_prive'] as const;
export type SourceSuivi = (typeof SOURCES_SUIVI)[number];

// `le` : jour de Paris « AAAA-MM-JJ » (Colis Privé ne date qu'au jour) ou instant ISO 8601 (Shopify happenedAt).
export interface EvenementSuivi {
  etape: EtapeSuivi;
  le: string;
}

// Fait lu pour une commande : étape et date du dernier événement ; date de livraison seulement si ce dernier événement est une livraison.
export interface SuiviTransporteur {
  source: SourceSuivi;
  etape: EtapeSuivi;
  dernierEvenementLe: string;
  livreLe: string | null;
}

const JOUR = /^(\d{4})-(\d{2})-(\d{2})$/;

// Jour de Paris d'une date d'événement ; null si illisible.
export function jourParisDe(le: string): string | null {
  const m = JOUR.exec(le);
  if (m !== null) {
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) ? le : null;
  }
  const t = Date.parse(le);
  if (Number.isNaN(t) || !/^\d{4}-\d{2}-\d{2}T/.test(le)) return null;
  const p = partiesParis(new Date(t));
  return `${p.annee}-${String(p.mois).padStart(2, '0')}-${String(p.jour).padStart(2, '0')}`;
}

// Fait d'une liste d'événements, la plus récente en premier (ordre de la source, jamais retrié : deux lignes du même jour gardent l'ordre de la page).
// Liste vide : rien de lu (null).
export function faitDeSuivi(source: SourceSuivi, evenements: readonly EvenementSuivi[]): SuiviTransporteur | null {
  const dernier = evenements[0];
  if (dernier === undefined) return null;
  return { source, etape: dernier.etape, dernierEvenementLe: dernier.le, livreLe: dernier.etape === 'livre' ? dernier.le : null };
}

// Date de livraison qu'un modèle peut citer : livraison lue, jour passé ou du jour (jamais une date à venir), au format JJ/MM/AAAA ; sinon null.
export function dateLivraisonCitable(f: SuiviTransporteur | null | undefined, maintenant: Date): string | null {
  if (f == null || f.etape !== 'livre' || f.livreLe === null) return null;
  const jour = jourParisDe(f.livreLe);
  const aujourdhui = jourParisDe(maintenant.toISOString());
  if (jour === null || aujourdhui === null || jour > aujourdhui) return null;
  const [a, m, j] = jour.split('-');
  return `${j}/${m}/${a}`;
}

// SUIVI-COLIS-RECLAMATION (décision 27 de Simon du 2026-12-02 : « colis bloqué ou immobile : réclamation Futurlog ouverte par le service ») : preuve
// d'immobilité lue chez le transporteur (R14 b), aux délais de la ligne C passés par le routeur (jamais redéfinis ici) : colis non enlevé (étape
// `preparation`) depuis plus de `seuilNonEnleve` jours ouvrés, colis en route (pris en charge, en transit, en distribution) sans événement depuis plus de
// `seuilEnRoute` jours ouvrés. Jours ouvrés français (fériés compris) entre le jour de Paris du dernier événement et `maintenant`. Une tentative de
// livraison échouée n'est pas une immobilité : `tentative` (l'appelant garde son motif). Date illisible ou à venir, étape livrée, au relais ou inconnue :
// null, aucune preuve.
export function immobiliteLue(
  f: SuiviTransporteur, maintenant: Date, seuils: { enRoute: number; nonEnleve: number },
): 'immobile' | 'tentative' | null {
  if (f.etape === 'tentative_echouee') return 'tentative';
  const seuil = f.etape === 'preparation' ? seuils.nonEnleve
    : f.etape === 'pris_en_charge' || f.etape === 'en_transit' || f.etape === 'en_livraison' ? seuils.enRoute : null;
  if (seuil === null) return null;
  const jour = jourParisDe(f.dernierEvenementLe);
  if (jour === null) return null;
  const jours = joursOuvresEntreInstants(new Date(`${jour}T12:00:00Z`), maintenant);
  return jours !== null && jours > seuil ? 'immobile' : null;
}

// Rejeu (core/faits-a-la-date.ts, jobs/rejeu-fil.ts) : événements connus au message rejoué. Un instant est gardé s'il est au plus tard à t ; un jour
// seulement s'il est STRICTEMENT antérieur au jour de Paris de t (un événement du même jour peut suivre le message : non daté, retiré).
export function evenementsALaDate(evenements: readonly EvenementSuivi[], t: Date): EvenementSuivi[] {
  const jourT = jourParisDe(t.toISOString());
  return evenements.filter((e) => {
    if (JOUR.test(e.le)) return jourT !== null && e.le < jourT;
    const x = Date.parse(e.le);
    return !Number.isNaN(x) && x <= t.getTime();
  });
}

// --- Shopify : FulfillmentEventStatus (documentation Admin GraphQL) ---
// DELAYED et FAILURE ne disent pas où est le colis (retard, échec ou retour) : `inconnu`, jamais deviné.
const ETAPE_SHOPIFY: Readonly<Record<string, EtapeSuivi>> = {
  LABEL_PRINTED: 'preparation', LABEL_PURCHASED: 'preparation', CONFIRMED: 'preparation',
  CARRIER_PICKED_UP: 'pris_en_charge', IN_TRANSIT: 'en_transit', OUT_FOR_DELIVERY: 'en_livraison',
  ATTEMPTED_DELIVERY: 'tentative_echouee', READY_FOR_PICKUP: 'point_relais', DELIVERED: 'livre', PICKED_UP: 'livre',
};
export function etapeShopify(statut: string): EtapeSuivi {
  return Object.hasOwn(ETAPE_SHOPIFY, statut) ? ETAPE_SHOPIFY[statut]! : 'inconnu';
}

// --- Colis Privé : phrases de la page publique (relevé sur 60 colis, 2026-12-02), comparées par début de phrase après normalisation ---
// Trois phrases tranchées (SUIVI-COLIS-1202) : « mise en relais confirmée », « rendez-vous confirmé » (porte une date promise, jamais gardée) et « livré
// dans un autre relais » disent un colis encore en route : `en_transit`. « Remis au relais » : livré.
export function normaliserPhrase(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[’‘`´]/g, '\'').replace(/\s+/g, ' ').trim().toLowerCase();
}
const PHRASES_COLIS_PRIVE: readonly [string, EtapeSuivi][] = [
  ['votre colis est en cours de preparation par l\'expediteur', 'preparation'],
  ['votre colis est pris en charge par colis prive', 'pris_en_charge'],
  ['votre colis est arrive sur notre agence regionale de distribution', 'en_transit'],
  ['votre demande de mise en relais est confirmee', 'en_transit'],
  ['votre rendez-vous est confirme', 'en_transit'],
  ['votre colis va etre livre dans un autre relais', 'en_transit'],
  ['votre colis est en cours de distribution par le livreur', 'en_livraison'],
  ['nous avons tente de livrer votre colis', 'tentative_echouee'],
  ['nous n\'avons pas pu livrer votre colis', 'tentative_echouee'],
  ['votre colis vous attend au relais', 'point_relais'],
  ['votre colis vous a ete remis au relais', 'livre'],
  ['votre colis a ete livre', 'livre'],
];
export function etapeColisPrive(phrase: string): EtapeSuivi {
  const p = normaliserPhrase(phrase);
  return PHRASES_COLIS_PRIVE.find(([debut]) => p.startsWith(debut))?.[1] ?? 'inconnu';
}

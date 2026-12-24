// ALERTES-FUTURLOG-1224 : e-mails automatiques de Futurlog à la boîte SAV, « problème de livraison » et « commande en erreur ». Règle PURE, liste fermée,
// sans IA : expéditeur exact, objet et phrase du corps exacts, même n° dans les deux. L'authentification de l'expéditeur est vérifiée par l'appelant
// (jobs/alertes-futurlog.ts). Rend des codes : jamais le nom de la cliente (écrit entre parenthèses), le n° de suivi, ni l'heure écrite (en UTC dans
// l'e-mail : la date gardée est celle de réception). L'e-mail reste exclu de toute réponse (`exclusion_futurlog`) ; rien d'ici ne va à l'IA ni à une cliente.
import { commandeDeBase } from './renvoi.ts';
import { normaliserPhrase } from './suivi-transporteur.ts';

export const EXPEDITEUR_ALERTES = 'noreply@futurlog.com';
export const DOMAINE_ALERTES = 'futurlog.com';
export const ALERTES_JOURS = 60; // comme la fenêtre des commandes lues chez Futurlog

export const TRANSPORTEURS_ALERTE = ['DHL', 'Chronopost', 'Mondial Relay', 'Colissimo', 'GLS', 'Colis Privé'] as const;
export type TransporteurAlerte = (typeof TRANSPORTEURS_ALERTE)[number];

export const CAUSES_ERREUR = [
  'point_relais_absent', 'point_relais_incoherent', 'adresse_incorrecte', 'adresse_longue', 'nom_interdit', 'transporteur_indetermine', 'transporteur_incoherent',
  'douane', 'montant_ligne', 'montant_total', 'autre',
] as const;
export type CauseErreur = (typeof CAUSES_ERREUR)[number];

export type AlerteFuturlog =
  | { type: 'livraison'; commande: string; transporteur: TransporteurAlerte | null }
  | { type: 'erreur'; commande: string; cause: CauseErreur };
export type AlerteGardee = AlerteFuturlog & { id: string; le: string }; // id : message Gmail ; le : réception (ISO)

// Débuts des libellés lus du 2026-11-25 au 2026-12-24 (85 e-mails), normalisés. Un libellé inconnu rend « autre » : la commande est montrée, sa cause se lit chez Futurlog.
const LIBELLES: readonly [string, CauseErreur][] = [
  ['point relais non renseigne', 'point_relais_absent'],
  ['le point relais ne correspond pas', 'point_relais_incoherent'],
  ['adresse incorrecte', 'adresse_incorrecte'],
  ['addresse 1 trop longue', 'adresse_longue'],
  ['le nom contient des caracteres interdits', 'nom_interdit'],
  ['impossible de determiner le transporteur', 'transporteur_indetermine'],
  ['transporteur incoherent', 'transporteur_incoherent'],
  ['nomenclature douaniere ou pays d\'origine', 'douane'],
  ['montant de la ligne de commande', 'montant_ligne'],
  ['montant total invalide', 'montant_total'],
];
const causeDe = (libelle: string): CauseErreur => LIBELLES.find(([debut]) => normaliserPhrase(libelle).startsWith(debut))?.[1] ?? 'autre';

export const transporteurAlerte = (brut: string): TransporteurAlerte | null => TRANSPORTEURS_ALERTE.find((t) => normaliserPhrase(brut).startsWith(normaliserPhrase(t))) ?? null;

const N = '(\\d{4,7}(?:BIS[BIS\\d]*)?)';
const OBJET_LIVRAISON = new RegExp(`^Commande #?${N} en problème de livraison$`);
const CORPS_LIVRAISON = new RegExp(`^La commande #?${N}(?: \\([^\\n]*\\))? est passée en problème de livraison le \\d{2}/\\d{2}/\\d{4} \\d{2}h\\d{2}\\.?$`, 'm');
const OBJET_ERREUR = new RegExp(`^Erreur sur la commande n° ?#?${N}$`);
const CORPS_ERREUR = new RegExp(`^Vous recevez ce mail parce que la commande #?${N} est actuellement en erreur\\.?$`, 'm');

export function alerteDuMail(m: { de: string; objet: string; texte: string }): AlerteFuturlog | null {
  if (m.de.trim().toLowerCase() !== EXPEDITEUR_ALERTES) return null;
  const objet = m.objet.normalize('NFC').replace(/\s+/g, ' ').trim();
  const texte = m.texte.normalize('NFC').split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).join('\n');
  const livraison = OBJET_LIVRAISON.exec(objet)?.[1];
  if (livraison !== undefined) {
    if (CORPS_LIVRAISON.exec(texte)?.[1] !== livraison) return null;
    return { type: 'livraison', commande: `#${livraison}`, transporteur: transporteurAlerte(/^Transporteurs? ?: ?(.+)$/m.exec(texte)?.[1] ?? '') };
  }
  const erreur = OBJET_ERREUR.exec(objet)?.[1];
  const cause = /^L['’]erreur est la suivante ?: ?(.+)$/m.exec(texte)?.[1];
  if (erreur === undefined || cause === undefined || CORPS_ERREUR.exec(texte)?.[1] !== erreur) return null;
  return { type: 'erreur', commande: `#${erreur}`, cause: causeDe(cause) };
}

export const sansAnciennes = (alertes: readonly AlerteGardee[], maintenant: Date): AlerteGardee[] =>
  alertes.filter((a) => new Date(a.le).getTime() >= maintenant.getTime() - ALERTES_JOURS * 86_400_000);

const parDate = (a: { le: string }, b: { le: string }): number => a.le.localeCompare(b.le);

export interface CommandeACorriger { commande: string; cause: CauseErreur | null; signaleeLe: string | null }

// Commandes à corriger : celles que Futurlog dit en erreur MAINTENANT (GetOrderErrors) ; l'e-mail ne donne que la cause (la dernière) et la date (la première).
// Une commande corrigée sort donc seule. Sans e-mail lu : en tête, cause et date inconnues (son âge ne se sait pas).
export function aCorriger(enErreur: readonly string[], alertes: readonly AlerteGardee[]): CommandeACorriger[] {
  return [...new Set(enErreur)].map((commande) => {
    const siennes = alertes.filter((a) => a.type === 'erreur' && commandeDeBase(a.commande) === commande).sort(parDate);
    const derniere = siennes.at(-1);
    return { commande, cause: derniere?.type === 'erreur' ? derniere.cause : null, signaleeLe: siennes[0]?.le ?? null };
  }).sort((a, b) => (a.signaleeLe ?? '').localeCompare(b.signaleeLe ?? '') || a.commande.localeCompare(b.commande));
}

// Ce que la fiche d'une demande lit de l'état gardé d'une commande (store/etats-futurlog.ts lignesSuivies) : codes des expéditions, référence du renvoi suivi.
export interface EtatSuivi { commande: string; codes: readonly (number | null)[]; renvoi?: string }
export type AlerteAffichee =
  | { type: 'livraison'; commande: string; transporteur: TransporteurAlerte | null; le: string }
  | { type: 'erreur'; commande: string; cause: CauseErreur | null; le: string | null };

const FINIS: readonly (number | null)[] = [6, 90]; // annulée, livrée

// Alertes encore utiles des commandes d'une demande, sous le n° de la commande : une erreur tant que Futurlog la dit ; le dernier problème de livraison tant
// que le colis suivi n'est ni livré ni annulé. Commande renvoyée : l'alerte du premier colis ne vaut plus.
export function alertesDeLaDemande(numeros: readonly string[], alertes: readonly AlerteGardee[], enErreur: readonly string[], etats: readonly EtatSuivi[]): AlerteAffichee[] {
  return [...new Set(numeros)].flatMap((n): AlerteAffichee[] => {
    const erreurs = aCorriger(enErreur.filter((e) => e === n), alertes).map((c) => ({ type: 'erreur' as const, commande: n, cause: c.cause, le: c.signaleeLe }));
    const derniere = alertes.filter((a) => a.type === 'livraison' && commandeDeBase(a.commande) === n).sort(parDate).at(-1);
    if (derniere?.type !== 'livraison') return erreurs;
    const etat = etats.find((e) => e.commande === n);
    const suivie = etat?.renvoi === undefined ? n : `#${etat.renvoi}`;
    const finie = etat !== undefined && etat.codes.length > 0 && etat.codes.every((c) => FINIS.includes(c));
    if (derniere.commande === suivie ? finie : suivie !== n) return erreurs;
    return [...erreurs, { type: 'livraison', commande: n, transporteur: derniere.transporteur, le: derniere.le }];
  });
}

// Mots des alertes de Futurlog (ALERTES-FUTURLOG-1224) : liste « À corriger chez Futurlog » et bloc de la page d'une demande, dans les mots de l'équipe.
import type { CauseErreur } from '../../core/alertes-futurlog.ts';

export const EXTRANET_FUTURLOG = 'https://extranet.futurlog.com'; // adresse écrite par Futurlog dans ses e-mails

const CAUSE_INCONNUE = 'Cause à lire chez Futurlog';
export const CAUSES: Record<CauseErreur, string> = {
  point_relais_absent: 'Point relais manquant',
  point_relais_incoherent: 'Le point relais ne correspond pas à l’adresse',
  adresse_incorrecte: 'Adresse incorrecte',
  adresse_longue: 'Adresse trop longue (35 caractères au plus)',
  nom_interdit: 'Caractères refusés dans le nom',
  transporteur_indetermine: 'Transporteur impossible à déterminer',
  transporteur_incoherent: 'Transporteur incompatible avec la livraison',
  douane: 'Informations de douane manquantes',
  montant_ligne: 'Montant d’un article manquant ou incorrect',
  montant_total: 'Montant total invalide',
  autre: CAUSE_INCONNUE,
};
export const causeEnMots = (c: CauseErreur | null): string => (c === null ? CAUSE_INCONNUE : CAUSES[c]);

export const ALERTES = {
  titre: 'À corriger chez Futurlog',
  intro: 'Futurlog bloque ces commandes tant qu’elles ne sont pas corrigées sur son site. Sans correction, il les rejette un mois après les avoir reçues.',
  vide: 'Aucune commande à corriger.',
  jamais: 'Pas encore relevé.',
  indisponible: 'Les commandes à corriger n’ont pas pu être lues. Réessayez dans un instant.',
  le: (date: string): string => `Relevé ${date}.`,
  nombre: (n: number): string => (n === 1 ? '1 commande' : `${n} commandes`),
  signalee: (jour: string, jours: number): string => `signalée le ${jour}${jours === 0 ? '' : `, il y a ${jours} jour${jours === 1 ? '' : 's'}`}`,
  rejetProche: 'Rejet proche',
  ouvrir: 'Corriger sur le site de Futurlog',
  demande: {
    erreur: 'Commande bloquée chez Futurlog',
    livraison: 'Problème de livraison',
    corriger: (cause: string, jour: string | null): string => `${cause}.${jour === null ? '' : ` Signalée le ${jour}.`} À corriger sur son site.`,
    signale: (jour: string, transporteur: string | null): string => `Signalé par Futurlog le ${jour}${transporteur === null ? '' : ` (${transporteur})`}. Aucune livraison vue depuis.`,
  },
} as const;

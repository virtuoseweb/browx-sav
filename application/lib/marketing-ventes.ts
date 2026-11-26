// Ventes attribuées et réponses d'une campagne marketing, en mots (lot M3, Simon, 2026-11-26 ; docs/application.md §3 ter) : module pur, sans base
// ni horloge. Les sommes viennent de store/marketing.ts (ventesParCampagne, reponsesParCampagne) ; la règle, de core/marketing-attribution.ts.
//  - Le mode affiché d'une campagne suit ses destinataires : des envois réels, les ventes réelles ; seulement des simulations (mode « J'observe »), les
//    ventes qui AURAIENT été attribuées, dites comme telles. Les deux ne sont jamais additionnées.
//  - Taux : commandes attribuées / destinataires envoyés (ou simulés), en pour cent ; sans destinataire, aucun taux.
//  - Marques « réponse à la campagne » : la demande et la fiche cliente sont des pages de l'équipe ; le mot « campagne » leur est interdit
//    (lib/mots-equipe.ts) : elles disent « e-mail marketing ».
import { euros, pourcent } from './chiffres-textes.ts';

export interface SommeVentes { commandes: number; centimes: number; sansMontant: number; devise: string | null }
export type VentesDesModes = Partial<Record<'reel' | 'ombre', SommeVentes>>;

export interface LigneVentes {
  mode: 'reel' | 'ombre';
  commandes: number;
  chiffre: string | null; // null : aucun montant lisible
  taux: string | null;
  destinataires: number;
  sansMontant: number;
}

// null : la campagne n'a encore ni envoi ni simulation (rien à attribuer).
export function ligneVentes(v: VentesDesModes | undefined, comptes: Record<string, number>): LigneVentes | null {
  const envoyes = comptes.envoye ?? 0;
  const simules = comptes.simule ?? 0;
  const mode = envoyes > 0 ? 'reel' : simules > 0 ? 'ombre' : null;
  if (mode === null) return null;
  const s = v?.[mode] ?? { commandes: 0, centimes: 0, sansMontant: 0, devise: null };
  const destinataires = mode === 'reel' ? envoyes : simules;
  const avecMontant = s.commandes - s.sansMontant;
  return {
    mode, commandes: s.commandes, destinataires, sansMontant: s.sansMontant,
    chiffre: avecMontant > 0 || s.commandes === 0 ? euros(s.centimes, s.devise ?? 'EUR') : null,
    taux: pourcent(s.commandes / destinataires, 1),
  };
}

export function regleAttribution(jours: number): string {
  return `Une commande compte pour une campagne quand la cliente qui a reçu l’e-mail la passe dans les ${jours > 1 ? `${jours} jours` : '24 heures'} qui suivent. `
    + 'Si elle a reçu plusieurs campagnes, la dernière reçue avant la commande l’emporte. Une commande annulée ou entièrement remboursée ne compte pas ; '
    + 'le chiffre est le total payé moins les remboursements. Une commande sans compte client ne peut pas être reliée. Règle par défaut, à confirmer par Brow.X.';
}

export const MENTION_OMBRE = 'Mode « J’observe » : aucun e-mail n’est parti. Ce sont les commandes que ces clientes ont passées dans la fenêtre, celles qui auraient été attribuées si l’e-mail était parti.';

export function phraseReponses(r: { clientes: number; messages: number; desinscriptions: number } | undefined): string {
  if (r === undefined || r.messages === 0) return 'Aucune réponse reçue dans la boîte du SAV.';
  const base = `${r.clientes} cliente${r.clientes > 1 ? 's ont' : ' a'} répondu (${r.messages} message${r.messages > 1 ? 's' : ''}).`;
  return r.desinscriptions === 0 ? base : `${base} ${r.desinscriptions} désinscrite${r.desinscriptions > 1 ? 's' : ''} par sa réponse.`;
}

// Marque d'une demande ou d'une fiche cliente (pages de l'équipe).
export function marqueReponse(m: { intitule: string; desinscription: boolean }): string {
  return `Réponse à l’e-mail marketing « ${m.intitule} »${m.desinscription ? ' : désinscrite des e-mails marketing à sa demande' : ''}`;
}

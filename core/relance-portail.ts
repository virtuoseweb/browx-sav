// RELANCE-PORTAIL-1225 (Simon, 2026-12-25 : « on fait en sorte que tous les tickets soient relancés automatiquement sur futurlog si on a pas de réponse sous 5 jours ») : la relance
// d'avant (core/relance-futurlog.ts) ne voyait que les tickets F1 à F3 du service, soit aucun en pratique. Celle-ci part du relevé MyFuturLog : tout ticket que Futurlog doit
// faire avancer, ouvert par l'équipe comme par le service, rattaché à une demande ou non. Règle PURE ; store/relance-portail.ts lit, jobs/actions.ts envoie. Aucun e-mail.
// « Pas de réponse » : rien de nouveau dans le ticket depuis N jours, même si le dernier mot est « je vous tiens informé ».
import { joursCalendairesParis, estSamediParis } from './relance-futurlog.ts';
import type { ReglagesRelance } from './relance-futurlog.ts';
import { plier } from './route/texte.ts';
import { sansSignatureFuturlog } from './suite-portail.ts';

export const AUTEUR_RELANCE = 'Relance automatique';
export const ANCIENNETE_MAX_JOURS = 60; // au-delà, un dossier d'archive : une personne juge
export const RELANCES_PORTAIL_PAR_PASSAGE = 10; // les plus anciennes d'abord, le reste au passage suivant
export interface TicketEnAttente {
  ticket: string; commande: string | null; statut: string; dernierLe: Date; dernierAuteur: 'futurlog' | 'marchand'; dernierTexte: string | null;
  notreDernierLe: Date | null; // dernier message écrit d'ici sur ce ticket (équipe, service, relance), parti ou d'issue inconnue
  enAttente: boolean; // un message de notre côté va partir
  relances: number; // relances de cette règle depuis le dernier message de Futurlog
  suiviParLeService: boolean; // F1 à F3 : relance d'avant
}
export type SansRelance = 'coupee' | 'samedi' | 'statut' | 'suivi_service' | 'en_attente' | 'trop_tot' | 'ancien' | 'regle' | 'question' | 'non_lu' | 'plafond';

// Le ticket est réglé, même s'il reste ouvert chez Futurlog (« l'avoir apparaîtra sur la facture »). Écrit sur le texte plié.
const REGLE = /\blitige a (?:bien )?ete valide\b|\bremboursement est en cours et l ?avoir\b|\bnous vous avons rembourser?s?\b|\bc ?est fait\b|\bne pour(?:rons|ons) pas prendre en charge\b|\bgarder chaque sujet sur les tickets existants\b/;
export function etatDuDernierMot(texte: string): 'regle' | 'question' | null {
  const t = sansSignatureFuturlog(texte);
  const p = plier(t).replace(/[^a-z0-9?]+/g, ' ');
  if (REGLE.test(p)) return 'regle';
  return t.replace(/https?:\S+/g, '').includes('?') ? 'question' : null; // il attend une réponse : à l'équipe, jamais une relance
}

export function relancePortail(t: TicketEnAttente, r: ReglagesRelance, maintenant: Date): { relancer: true } | { relancer: false; motif: SansRelance } {
  const non = (motif: SansRelance) => ({ relancer: false, motif }) as const;
  if (!r.active) return non('coupee');
  if (estSamediParis(maintenant)) return non('samedi');
  if (t.statut !== 'en_cours' && t.statut !== 'attente_futurlog') return non('statut');
  if (t.suiviParLeService) return non('suivi_service');
  if (t.enAttente) return non('en_attente');
  const depuis = t.notreDernierLe !== null && t.notreDernierLe > t.dernierLe ? t.notreDernierLe : t.dernierLe;
  if (joursCalendairesParis(depuis, maintenant) < r.delaiJours) return non('trop_tot');
  if (joursCalendairesParis(t.dernierLe, maintenant) > ANCIENNETE_MAX_JOURS) return non('ancien');
  if (t.dernierAuteur === 'futurlog') {
    if (t.dernierTexte === null || t.dernierTexte.trim() === '') return non('non_lu');
    const mot = etatDuDernierMot(t.dernierTexte);
    if (mot !== null) return non(mot);
  }
  return t.relances >= r.max ? non('plafond') : { relancer: true };
}

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export function texteRelancePortail(t: Pick<TicketEnAttente, 'commande' | 'dernierLe'>): string {
  const [m, j] = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Paris', month: 'numeric', day: 'numeric' }).format(t.dernierLe).split('/').map(Number);
  const commande = t.commande === null ? '' : ` pour la commande ${t.commande.replace('#', '')}`;
  return `Bonjour,\n\nAvez-vous du nouveau${commande} ? Le dernier message de ce ticket date du ${j === 1 ? '1er' : j} ${MOIS[m! - 1]}.\n\nMerci d’avance pour votre retour.\n\nL’équipe Brow.X Professionnel`;
}

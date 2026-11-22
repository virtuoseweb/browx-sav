// Colis livré pendant une réclamation (lot B, h12/auto-futurlog.md D-F2 a) : règle pure, sans import. Les faits sont relus en base par
// store/suivi-reclamation.ts suivreReclamationsLivrees, dans la transaction qui agit, ticket verrouillé.
//  - `rien` : colis pas à 90, ou à 90 depuis avant le ticket (`etat_depuis` est la première vue de l'état : un colis déjà livré à l'ouverture n'est
//    jamais une preuve de fin), T2 pas parti (la cliente n'a pas été invitée à suivre son colis), ou une réponse de Futurlog est à lire (l'exception
//    `mail_futurlog_a_lire` est déjà chez l'équipe : rien de plus) ;
//  - `lever` : position `lever` réglée par l'administration et conversation non reprise par l'équipe ;
//  - `exception` : sinon (défaut `equipe`, ou conversation gelée) : l'équipe décide, par « Réclamation réglée ».
// Aucun e-mail dans aucun cas (D-F4) : la levée change l'état interne seulement.
export type SuiteDuSuivi = 'rien' | 'exception' | 'lever';
export const ETAT_LIVRE = 90;

export function suiteDuSuivi(f: {
  etat: number; etatDepuis: Date; ticketCreeLe: Date; t2Envoye: boolean; mailALire: boolean; gelee: boolean; position: 'equipe' | 'lever';
}): SuiteDuSuivi {
  if (f.etat !== ETAT_LIVRE || f.etatDepuis.getTime() <= f.ticketCreeLe.getTime() || !f.t2Envoye || f.mailALire) return 'rien';
  return f.position === 'lever' && !f.gelee ? 'lever' : 'exception';
}

// Tickets dont une personne constate la fin (« Réclamation réglée », store/suivi-reclamation.ts) : les réclamations (F1 colis, F2 erreur de
// préparation, F3 livré non reçu) et le F7 d'une modification d'adresse sans geste (V5-F7-NON-LEVE), seulement quand elles sont `cree`. Ici, sans base : la page de la demande la lit aussi.
// Corrections de la vague 6 : F6 aussi, une fois l'annulation conclue sans levée (garde « geste en cours » de store/gestes.ts gesteDuTicketEnCoursSql).
export const CODES_REGLABLES = ['F1', 'F2', 'F3', 'F6', 'F7'] as const;

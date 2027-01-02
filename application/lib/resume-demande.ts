// « En bref » d'une demande (réunion du 21/12, RESUME-ENQUETE-1222) : trois lignes au plus. Ce qu'elle demande, où en est la commande, le colis ou Futurlog,
// ce qui reste à faire. Module pur : tout vient de l'enquête déjà en mots (lib/enquete-equipe.ts, tables fermées, dernière décision seulement) ; aucun
// code, aucun texte de l'IA, aucune lecture de plus. Sans enquête : la phrase du sujet et la raison, comme avant.
//
// Ce qui ne se dit pas ici :
// - un état vague ou déjà dit (« je n'ai pas pu savoir », « en attente de la cliente » que l'étiquette porte, « livré » sous « indiqué livré ») ;
// - une action quand la raison du passage de main est là (elle est plus précise), ou qui contredit la catégorie de la demande (elle date de la dernière lecture) ;
// - tout état sur une demande traitée ou réglée : il peut avoir vieilli, le panneau « Ce que j'ai vérifié » le garde avec sa date.
import type { ActionEnquete } from '../../core/enquete.ts';
import type { EnqueteEquipe } from './enquete-equipe.ts';
import { ENQUETE_EQUIPE, ENQUETE_FAITS_EQUIPE } from './vocabulaire-equipe.ts';
import type { GroupeDemandes } from './vocabulaire-equipe.ts';

export const LIGNES_MAX = 3;

const { etats, actions } = ENQUETE_EQUIPE;
const ETATS_TUS = new Set<string>([etats.indetermine, etats.en_attente_client]);
// Faits qui changent la suite de la demande ; les autres (transporteur, n° de suivi…) restent au panneau.
const FAITS_UTILES = new Set(['shopify_commande', 'shopify_annulee', 'shopify_remboursement', 'shopify_rattachement', 'futurlog_expedie_depuis', 'futurlog_retour', 'mail_futurlog_dernier']
  .flatMap((cle) => Object.values(ENQUETE_FAITS_EQUIPE[cle] ?? {})).filter((mot): mot is string => mot !== null));
const ACTIONS_DU_GROUPE: Partial<Record<GroupeDemandes, readonly ActionEnquete[]>> = {
  aVous: ['repondre_client', 'ouvrir_ticket_futurlog', 'relancer_futurlog', 'verifier_commande', 'reprise_equipe'],
  aConfirmer: ['ouvrir_ticket_futurlog', 'relancer_futurlog', 'verifier_commande', 'reprise_equipe'],
  futurlog: ['relancer_futurlog', 'attendre_futurlog'],
};
const GROUPES_OUVERTS = new Set<GroupeDemandes>(['aVous', 'aConfirmer', 'futurlog', 'attente']);

const fmtJour = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' });

export interface EntreesResume {
  groupe: GroupeDemandes;
  sujet: string | null;
  demande: string | null; // phrase du sujet (lib/demandes.ts enBref)
  raison: string | null; // pourquoi le service vous la laisse
  texteParle: string | null; // « Le texte parle de : … »
  enquete: EnqueteEquipe | null;
  maintenant: Date;
}
export interface ResumeDemande { demande: string | null; situation: string | null; raison: string | null; texteParle: string | null; action: string | null }

function situationEnMots(x: EntreesResume): string | null {
  const e = x.enquete;
  if (e === null || !GROUPES_OUVERTS.has(x.groupe)) return null;
  const dejaDit = ETATS_TUS.has(e.etat) || (x.sujet === 'livre_non_recu' && e.etat === etats.livre);
  const fait = e.faits.find((f) => FAITS_UTILES.has(f)) ?? null;
  const etat = dejaDit ? null : e.aConfirmer ? `${e.etat}, ${ENQUETE_EQUIPE.aConfirmer}` : e.etat;
  const mots = [etat, fait].filter((m): m is string => m !== null);
  if (mots.length === 0) return null;
  // Vérifié un autre jour : la date suit, un état ancien ne se fait pas passer pour celui d'aujourd'hui.
  const jour = fmtJour.format(e.luLe);
  return `${mots.join(' · ')}${jour === fmtJour.format(x.maintenant) ? '' : ` (vérifié le ${jour.slice(0, 5)})`}`;
}

export function resumeDemande(x: EntreesResume): ResumeDemande {
  const permises = (ACTIONS_DU_GROUPE[x.groupe] ?? []).map((a): string => actions[a]);
  const action = x.raison === null && x.enquete !== null && x.enquete.action !== null && permises.includes(x.enquete.action) ? x.enquete.action : null;
  const autres = [x.demande, x.raison, x.texteParle, action].filter((l) => l !== null).length;
  return { demande: x.demande, situation: autres < LIGNES_MAX ? situationEnMots(x) : null, raison: x.raison, texteParle: x.texteParle, action };
}

export const resumeVide = (r: ResumeDemande): boolean => Object.values(r).every((l) => l === null);

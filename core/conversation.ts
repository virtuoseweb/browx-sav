// Conversation aux rangs 2 et suivants (lot 3, tranche 3c ; conception « moteur de conversation » §3 et §4, registre docs/decisions-delegation.md, principes
// communs : événements à clé unique, fin d'attente). Fonctions PURES : états d'attente, producteurs d'états, lecture d'une réponse de la cliente dans son
// état, échéance (relance unique puis fin d'attente), gel et « Rendre au service », clé d'événement, rattachement d'un message tardif. Aucun texte n'est
// rédigé ici, aucune valeur n'est fournie par l'IA, aucun envoi n'est décidé hors d'un modèle du catalogue. Lues par la simulation chaînée (jobs/entree.ts,
// etat_simule), le job d'échéance (jobs/echeances.ts) et le producteur d'envoi (store/conversations.ts). Lot L1 (h12/auto-conversation.md, D-C2, D-C3,
// D-C8) : T6 pose l'attente du n° et sa relance T27 ; `repriseDuNumero` dit quand une réponse à cette attente laisse repartir la conversation ;
// `estCodeRelance` et `auReposPourFormule` servent au routeur et au store (lots L2 et L4), qui ne les lisent pas encore.
//
// Décisions qui priment (Simon, 2026-11-17, docs/propositions-brow-x.md H7 et H10) :
//  - H7 : une question ouverte à la fois ; une seule relance, à la cliente ; jamais deux demandes de suite ; aucun menu.
//  - H10 c (échéances) : aucune échéance vers Futurlog. Une attente de Futurlog n'a pas d'échéance (CHECK de la migration 0044) ; le job d'échéance
//    l'ignore, même sur la durée ; elle reste visible avec son ancienneté. La relance de Futurlog (décision de Brow.X du 2026-11-30, qui remplace H10 c
//    pour les relances) ne passe pas par les conversations : core/relance-futurlog.ts et jobs/actions.ts relancerFuturlog, table relances_futurlog.
//  - regleFinAttente (registre h9/catalogue.json) : à la seconde échéance sans réponse après la relance, réglage fin_attente_sans_reponse (défaut
//    « clore ») ; jamais de clôture quand Brow.X garde un colis ou de l'argent (commande payée ni livrée, ni remboursée, ni réexpédiée, ni annulée),
//    ni quand une réclamation Futurlog est ouverte ou une fiche attend un clic : la demande va à l'équipe.
import { MODELES_CATALOGUE } from './catalogue-modeles.ts';
import { estJourOuvre } from './route/calendrier.ts';
import { plier } from './route/texte.ts';

// --- Listes fermées du registre (h9/catalogue.json : etapes, attente_de) ---
export const ETAPES = [
  'initiale', 'attente_numero', 'attente_pieces', 'attente_choix', 'attente_information', 'reclamation_ouverte', 'attente_retour_colis',
  'attente_paiement', 'attente_feu_vert', 'attente_expedition', 'close', 'equipe',
] as const;
export type Etape = (typeof ETAPES)[number];
// Version des règles de conversation, écrite dans etapes_conversation.version_moteur (le rejeu d'une ligne ancienne sait sous quelles règles elle est née).
export const VERSION_CONVERSATION = 'conversation-3c-1';
export const ATTENTES = ['aucune', 'cliente', 'futurlog', 'equipe', 'evenement'] as const;
export type AttenteDe = (typeof ATTENTES)[number];

// Réglages du registre (h9/catalogue.json, reglages ; « fournit : équipe ») : valeurs par défaut, réglables (store/conversations.ts lireDelais).
export const RELANCE_DELAI_JOURS_OUVRES = 4;
export const CLOTURE_APRES_RELANCE_JOURS_OUVRES = 4;
export type FinAttente = 'clore' | 'equipe';
export const FIN_ATTENTE_DEFAUT: FinAttente = 'clore';
export interface Delais { relance: number; cloture: number; fin: FinAttente }
export const DELAIS_DEFAUT: Delais = { relance: RELANCE_DELAI_JOURS_OUVRES, cloture: CLOTURE_APRES_RELANCE_JOURS_OUVRES, fin: FIN_ATTENTE_DEFAUT };

export interface EtatConversation {
  etape: Etape;
  attenteDe: AttenteDe;
  modeleAttendu: string | null; // code du modèle qui a posé l'attente
  demandeLe: string | null; // ISO ; null si aucune attente
  echeanceLe: string | null; // ISO ; toujours null pour une attente de Futurlog (H10 c)
  relances: 0 | 1;
  gelee: boolean; // posé dès qu'une personne de l'équipe répond ; levé par « Rendre au service »
  // Réclamation Futurlog ouverte (ISO de son ouverture ; null sinon), tenue À PART de attenteDe (revue adverse 3c) : une seule colonne ne peut pas porter
  // à la fois l'attente de la cliente et celle de Futurlog. Posée par F1 à F3 et les modèles qui transmettent une réclamation ; ni une question, ni une
  // réponse, ni « Rendre au service », ni l'échéance ne la lèvent : seul un événement Futurlog le fera (suite CONVERSATION-EVENEMENT-FUTURLOG). Tant
  // qu'elle est posée, la conversation sans autre attente est en attente de Futurlog, et la fin d'attente ne clôt jamais (garde).
  reclamationDepuis: string | null;
}
export const CONVERSATION_INITIALE: EtatConversation = {
  etape: 'initiale', attenteDe: 'aucune', modeleAttendu: null, demandeLe: null, echeanceLe: null, relances: 0, gelee: false, reclamationDepuis: null,
};

// Repos d'une conversation sans attente de la cliente ni de l'équipe : en attente de Futurlog si une réclamation est ouverte, sinon aucune attente.
function auRepos(etat: EtatConversation, etape: Etape): EtatConversation {
  const base = { ...etat, modeleAttendu: null, echeanceLe: null, relances: 0 as const };
  if (etat.reclamationDepuis !== null) return { ...base, etape: 'reclamation_ouverte', attenteDe: 'futurlog', demandeLe: etat.reclamationDepuis };
  return { ...base, etape, attenteDe: 'aucune', demandeLe: null };
}

// --- Calendrier : n-ième jour ouvré après un instant (jour civil de Paris, fériés français) ---
const JOUR_MS = 86_400_000;
const PARIS = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
// Heure murale de Paris d'un instant, lue comme si elle était UTC (millisecondes) : la différence avec l'instant est le décalage du moment.
function muraleParis(t: number): number {
  const p = Object.fromEntries(PARIS.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second)) + (t % 1000 + 1000) % 1000;
}
export function apresJoursOuvres(depuis: Date, n: number): Date {
  const murale = muraleParis(depuis.getTime());
  const minuit = Math.floor(murale / JOUR_MS) * JOUR_MS;
  let jour = minuit;
  let reste = Math.max(1, Math.trunc(n));
  while (reste > 0) {
    jour += JOUR_MS;
    const d = new Date(jour);
    if (estJourOuvre(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())) reste--;
  }
  // Même heure MURALE de Paris que la demande, le jour ouvré trouvé (un changement d'heure entre les deux ne décale pas le passage visé), convertie en
  // instant avec le décalage de Paris de ce jour-là.
  const cible = jour + (murale - minuit);
  const essai = cible - (muraleParis(cible) - cible);
  return new Date(cible - (muraleParis(essai) - essai));
}

// --- Modèles : rôle et état d'après envoi ---
// Questions du routeur déjà en service (docs/routage.md §5) : pièces de T4, T7, T16 (relance par la relance des pièces), précision de T9 (aucune relance).
// Tickets F1 à F3 : réclamation ouverte, attente de Futurlog, sans échéance. T18 : réponse d'attente, l'équipe reprend.
const PAR_CODE = new Map(MODELES_CATALOGUE.map((m) => [m.code, m]));
const RELANCE_PIECES = MODELES_CATALOGUE.find((m) => m.nomRegistre === 'RELANCE_PIECES')!.code;
// Question → relance unique (registre, etatApres.relance), en codes du dépôt ; test de concordance dans core/conversation.test.ts.
export const RELANCE_DE: Readonly<Record<string, string>> = {
  T6: 'T27', T23: 'T27', T29: 'T25', T30: 'T25', T31: 'T26', T36: 'T27', T49: 'T24', T50: 'T25', T52: 'T72', T55: 'T72', T61: 'T72', T67: 'T72', T73: 'T24',
  T4: RELANCE_PIECES, T7: RELANCE_PIECES, T16: RELANCE_PIECES,
};
// Codes de relance (valeurs uniques de RELANCE_DE) : une relance n'est jamais la « dernière réponse » d'un fil ni une réponse de la cliente (lot L4).
export const CODES_RELANCE: readonly string[] = [...new Set(Object.values(RELANCE_DE))];
export const estCodeRelance = (code: string): boolean => CODES_RELANCE.includes(code);
interface ApresEnvoi { role: 'question' | 'relance' | 'reponse' | 'ticket' | 'attente' | 'autre'; etape: Etape | 'inchangee'; attenteDe: AttenteDe }
const ROUTEUR: Readonly<Record<string, ApresEnvoi>> = {
  T4: { role: 'question', etape: 'attente_pieces', attenteDe: 'cliente' },
  // T6 (e-mail A, n° de commande demandé) : D-C3, une question qui attend la cliente ; une T6 décidée quand la conversation est à l'équipe est refusée
  // `deux_questions` (H7), refus voulu et visible (exception de l'exécuteur).
  T6: { role: 'question', etape: 'attente_numero', attenteDe: 'cliente' },
  T7: { role: 'question', etape: 'attente_pieces', attenteDe: 'cliente' },
  T16: { role: 'question', etape: 'attente_pieces', attenteDe: 'cliente' },
  T9: { role: 'question', etape: 'attente_information', attenteDe: 'cliente' },
  T18: { role: 'attente', etape: 'equipe', attenteDe: 'equipe' },
  F1: { role: 'ticket', etape: 'reclamation_ouverte', attenteDe: 'futurlog' },
  F2: { role: 'ticket', etape: 'reclamation_ouverte', attenteDe: 'futurlog' },
  F3: { role: 'ticket', etape: 'reclamation_ouverte', attenteDe: 'futurlog' },
  // Réponse tirée de la base en automatique (K8, H13, fin) : une réponse d'information clôt l'étape, la cliente peut réécrire.
  BASE: { role: 'reponse', etape: 'close', attenteDe: 'aucune' },
};
export function apresEnvoiDe(code: string): ApresEnvoi {
  if (Object.hasOwn(ROUTEUR, code)) return ROUTEUR[code]!;
  const m = PAR_CODE.get(code);
  if (m === undefined) return { role: 'reponse', etape: 'close', attenteDe: 'aucune' };
  const role: ApresEnvoi['role'] = m.role === 'question' || m.role === 'relance' || m.role === 'reponse' || m.role === 'ticket' || m.role === 'attente' ? m.role : 'autre';
  const etape = (ETAPES as readonly string[]).includes(m.etapeApres) ? m.etapeApres as Etape : m.etapeApres === 'inchangee' ? 'inchangee' : 'equipe';
  const attenteDe = (ATTENTES as readonly string[]).includes(m.attenteDe) ? m.attenteDe as AttenteDe : 'equipe';
  return { role, etape, attenteDe };
}

export type RefusEnvoi = 'deux_questions' | 'conversation_gelee' | 'relance_hors_echeance';

// Producteur d'état : ce que l'envoi d'un modèle laisse. Refus (aucun changement, l'envoi ne doit pas partir) :
//  - deux_questions : une question alors qu'une question attend déjà la cliente (H7, garde « seconde_demande » prolongée au catalogue) ;
//  - relance_hors_echeance : une relance ne part que par l'échéance (echeance()), jamais sur un message ;
//  - conversation_gelee : une personne de l'équipe a repris la main.
export function apresEnvoi(etat: EtatConversation, code: string, le: Date, delais: Delais = DELAIS_DEFAUT, parEcheance = false): { etat: EtatConversation } | { refus: RefusEnvoi } {
  if (etat.gelee) return { refus: 'conversation_gelee' };
  const a = apresEnvoiDe(code);
  if (a.role === 'relance' && !parEcheance) return { refus: 'relance_hors_echeance' };
  // G11 : une question attend la cliente, ou la réponse à une question est passée à l'équipe : jamais une autre question du service (H7).
  if (a.role === 'question' && (etat.attenteDe === 'cliente' || etat.attenteDe === 'equipe')) return { refus: 'deux_questions' };
  if (a.role === 'relance') {
    return { etat: { ...etat, relances: 1, echeanceLe: apresJoursOuvres(le, delais.cloture).toISOString() } };
  }
  const etape: Etape = a.etape === 'inchangee' ? etat.etape : a.etape;
  if (a.attenteDe === 'cliente') {
    return { etat: { ...etat, etape, attenteDe: 'cliente', modeleAttendu: code, demandeLe: le.toISOString(), echeanceLe: apresJoursOuvres(le, delais.relance).toISOString(), relances: 0 } };
  }
  if (a.attenteDe === 'futurlog') {
    // H10 c : jamais d'échéance vers Futurlog. La réclamation est notée à part ; une attente de la cliente ou de l'équipe déjà posée reste la principale.
    const reclamationDepuis = etat.reclamationDepuis ?? le.toISOString();
    if (etat.attenteDe === 'cliente' || etat.attenteDe === 'equipe') return { etat: { ...etat, reclamationDepuis } };
    return { etat: { ...etat, etape, attenteDe: 'futurlog', modeleAttendu: code, demandeLe: reclamationDepuis, echeanceLe: null, relances: 0, reclamationDepuis } };
  }
  if (a.attenteDe === 'equipe' || a.attenteDe === 'evenement') {
    // L'attente d'un clic de l'équipe ou d'un événement n'a pas d'échéance (rien ne part seul).
    return { etat: { ...etat, etape, attenteDe: a.attenteDe, modeleAttendu: code, demandeLe: le.toISOString(), echeanceLe: null, relances: 0 } };
  }
  return { etat: auRepos(etat, etape) };
}

// --- Lecture d'une réponse de la cliente dans son état ---
// Déterministe (aucune IA) : pièce reçue, précision (n° strict), remerciement ou clôture (cinq langues), sinon « autre ». Une formule seule n'est lue
// comme remerciement ou clôture que si le message est court et ne contient aucune autre demande (aucun « ? », aucun mot de manque).
export type LectureReponse = 'piece_recue' | 'precision' | 'remerciement' | 'cloture' | 'autre';
const FORMULES_MERCI = [
  'merci', 'merci beaucoup', 'merci bien', 'mille merci', 'mille mercis', 'super merci', 'parfait merci', 'top merci',
  'thank you', 'thanks', 'many thanks', 'thank you very much', 'thanks a lot',
  'gracias', 'muchas gracias', 'mil gracias',
  'grazie', 'grazie mille', 'molte grazie',
  'danke', 'vielen dank', 'danke schon', 'danke sehr',
];
const FORMULES_CLOTURE = [
  'c’est bon', 'c’est parfait', 'c’est réglé', 'tout est bon', 'tout est en ordre', 'j’ai bien reçu', 'bien reçu', 'problème réglé', 'problème résolu', 'c’est résolu',
  'all good', 'problem solved', 'received it', 'i got it', 'all sorted',
  'todo bien', 'ya lo recibi', 'problema resuelto', 'todo correcto',
  'tutto a posto', 'ricevuto', 'problema risolto', 'tutto ok',
  'alles gut', 'alles in ordnung', 'erhalten', 'problem gelost', 'hat sich erledigt',
];
const POLITESSE = new Set(['bonjour', 'bonsoir', 'madame', 'monsieur', 'cordialement', 'bonne', 'journee', 'soiree', 'hello', 'hi', 'hola', 'ciao', 'buongiorno', 'hallo',
  'regards', 'best', 'saludos', 'saluti', 'gruss', 'grusse', 'liebe', 'a', 'vous', 'et', 'and', 'y', 'e', 'und', 'encore', 'again', 'de', 'nouveau', 'tres', 'very', 'pour', 'tout', 'for', 'everything',
  'votre', 'aide', 'your', 'help', 'su', 'ayuda', 'il', 'vostro', 'aiuto', 'ihre', 'hilfe', 'l', 'equipe', 'team']);
// Repliées comme le message (plier : accents, lettres doublées « mille » → « mile ») avant toute comparaison.
const normal = (t: string): string => plier(t).replace(/[^\p{L}\p{N}?\s]/gu, ' ').replace(/\s+/g, ' ').trim();
const MERCI_PLIES = FORMULES_MERCI.map(normal);
const CLOTURE_PLIES = FORMULES_CLOTURE.map(normal);
const POLITESSE_PLIEE = new Set([...POLITESSE].map(normal));
const MOTS_MAX_FORMULE = 14;
const NUMERO_STRICT = /(?:^|[^\d])#?\s?(\d{4,7})(?!\d)/g;

export function lireReponse(etat: EtatConversation, m: { texte: string; pieces: number }): LectureReponse {
  const p = normal(m.texte);
  if (etat.etape === 'attente_pieces' && m.pieces > 0) return 'piece_recue';
  if (etat.etape === 'attente_numero') {
    const nums = [...new Set([...m.texte.matchAll(NUMERO_STRICT)].map((x) => x[1]))];
    if (nums.length === 1 && p.split(' ').length <= 25 && !/[?？¿]/.test(m.texte)) return 'precision';
  }
  // Une question, ou un message long, n'est jamais une simple formule ; un mot de manque (« toujours rien ») n'est pas de la politesse : « autre » plus bas.
  if (/[?？¿]/.test(m.texte) || p.split(' ').length > MOTS_MAX_FORMULE) return 'autre';
  // Reste du message après retrait des formules : seulement de la politesse.
  const reste = (formules: readonly string[]): string[] | null => {
    let t = ` ${p} `;
    let trouve = false;
    for (const f of [...formules].sort((a, b) => b.length - a.length)) {
      const re = new RegExp(` ${f} `, 'g');
      if (re.test(t)) { trouve = true; t = t.replace(re, ' '); }
    }
    return trouve ? t.trim().split(' ').filter((x) => x !== '') : null;
  };
  const cloture = reste(CLOTURE_PLIES);
  const merci = reste([...MERCI_PLIES, ...CLOTURE_PLIES]);
  if (cloture !== null && merci !== null && merci.every((x) => POLITESSE_PLIEE.has(x))) return 'cloture';
  const seulMerci = reste(MERCI_PLIES);
  if (seulMerci !== null && seulMerci.every((x) => POLITESSE_PLIEE.has(x))) return 'remerciement';
  return 'autre';
}

// Une réponse de la cliente annule toujours l'échéance en cours (conception §4.3) ; la fin d'attente reste au code : une pièce reçue ou une précision
// stricte termine l'attente vers l'équipe (aucun modèle de rang suivant n'est admissible aujourd'hui), un remerciement ou une clôture referme une
// conversation sans attente, tout le reste passe à l'équipe. Jamais une clôture d'attente sur un simple avis.
// G14 : un remerciement ou une clôture referme une conversation sans attente seulement en français (`langue` 'fr', détectée par le passage) ; lue dans
// une autre langue, la formule est gardée au journal pour la mesure et ne clôt jamais (la réponse éventuelle part en français, modèles de Brow.X).
// `le` : instant de la réponse ; une attente passée à l'équipe est datée de cet instant (CHECK conversations_demande : une attente a toujours sa date).
// `reprise` (D-C2) : vrai seulement si repriseDuNumero l'a dit ; l'attente de la cliente se termine alors sans attente (étape initiale), pour que la
// question suivante du routeur (T7) puisse partir. H7 tient : la réponse est arrivée avant la question suivante.
export function apresReponse(etat: EtatConversation, lecture: LectureReponse, le: Date, langue: string | null = null, reprise = false): EtatConversation {
  const sansEcheance = { ...etat, echeanceLe: null };
  if (etat.attenteDe === 'futurlog') return sansEcheance; // la réclamation reste ouverte ; la réponse de la cliente va à l'équipe par le routeur
  if (etat.attenteDe === 'cliente' && reprise) return auRepos(sansEcheance, 'initiale');
  // Attente de la cliente : pièce reçue, précision stricte ou toute autre réponse, l'attente se termine vers l'équipe (aucun modèle de rang suivant n'est
  // admissible aujourd'hui : core/route/catalogue.ts FICHES_NON_ADMISSIBLES) ; la lecture est gardée au journal pour la mesure.
  if (etat.attenteDe === 'cliente') return { ...sansEcheance, etape: 'equipe', attenteDe: 'equipe', modeleAttendu: null, demandeLe: le.toISOString(), relances: 0 };
  if ((lecture === 'remerciement' || lecture === 'cloture') && langue === 'fr' && (etat.etape === 'close' || etat.etape === 'initiale')) return { ...sansEcheance, etape: 'close' };
  return { ...sansEcheance, etape: etat.etape === 'close' ? 'close' : etat.etape };
}

// D-C2 : reprise après une attente du n° (T6, T23). Vraie si la conversation, non gelée, attend la cliente à l'étape attente_numero et que la route
// du jour envoie (au sens de envoiSimule, jobs/entree.ts) : le routeur a lu la réponse et décidé la suite. Tout autre cas : l'équipe reprend.
// La production (passage) et l'ombre (conversationApresRang) lisent la même règle.
export function repriseDuNumero(etat: EtatConversation, envoie: boolean): boolean {
  return envoie && !etat.gelee && etat.attenteDe === 'cliente' && etat.etape === 'attente_numero';
}

// D-C8 : conversation au repos pour un remerciement seul (cloture_sur_remerciement) : non gelée, sans attente, sans réclamation Futurlog, étape close
// ou initiale. Les réclamations et fiches de remboursement ouvertes du dossier sont lues à part (store/dossiers.ts).
export function auReposPourFormule(etat: EtatConversation): boolean {
  return !etat.gelee && etat.attenteDe === 'aucune' && etat.reclamationDepuis === null && (etat.etape === 'close' || etat.etape === 'initiale');
}

// --- Échéance (job sans IA) ---
export interface FaitsEcheance {
  reponseDepuis: boolean; // un message ou un envoi du même demandeur après demandeLe, tous dossiers confondus
  filHumain: boolean; // un fil du dossier est HUMAIN
  relanceValidee: boolean; // le code de relance a une version active validée (porte H8)
  // Brow.X garde un colis ou de l'argent (commande payée ni livrée, ni remboursée, ni réexpédiée, ni annulée), réclamation Futurlog ouverte, fiche qui
  // attend un clic : jamais de clôture, l'équipe reprend.
  garde: boolean;
}
export type IssueEcheance =
  | { issue: 'aucune' }
  | { issue: 'relance'; code: string; etat: EtatConversation }
  | { issue: 'clore'; etat: EtatConversation }
  | { issue: 'equipe'; motif: 'attente_sans_reponse' | 'relance_annulee_reponse_ailleurs' | 'relance_non_validee' | 'garde_fin_attente'; etat: EtatConversation };

export function echeance(etat: EtatConversation, maintenant: Date, f: FaitsEcheance, delais: Delais = DELAIS_DEFAUT): IssueEcheance {
  // H10 c : une attente de Futurlog n'a pas d'échéance et le job l'ignore entièrement (ni relance, ni remise à l'équipe sur la durée).
  if (etat.attenteDe !== 'cliente' || etat.gelee || etat.echeanceLe === null || Date.parse(etat.echeanceLe) > maintenant.getTime()) return { issue: 'aucune' };
  // Datée de l'échéance : l'ancienneté affichée est celle du passage à l'équipe, pas celle de la question.
  const versEquipe = (motif: Extract<IssueEcheance, { issue: 'equipe' }>['motif']): IssueEcheance =>
    ({ issue: 'equipe', motif, etat: { ...etat, etape: 'equipe', attenteDe: 'equipe', modeleAttendu: null, demandeLe: maintenant.toISOString(), echeanceLe: null } });
  if (f.reponseDepuis || f.filHumain) return versEquipe('relance_annulee_reponse_ailleurs');
  if (etat.relances === 0) {
    const code = etat.modeleAttendu === null ? undefined : RELANCE_DE[etat.modeleAttendu];
    if (code === undefined) return versEquipe('attente_sans_reponse'); // question sans relance prévue (T9, demandes d'information)
    if (!f.relanceValidee) return versEquipe('relance_non_validee');
    const r = apresEnvoi(etat, code, maintenant, delais, true);
    return 'refus' in r ? versEquipe('attente_sans_reponse') : { issue: 'relance', code, etat: r.etat };
  }
  // Seconde échéance : jamais une seconde relance.
  const garde = f.garde || etat.reclamationDepuis !== null; // réclamation Futurlog ouverte : jamais de clôture
  if (garde || delais.fin === 'equipe') return versEquipe(garde ? 'garde_fin_attente' : 'attente_sans_reponse');
  return { issue: 'clore', etat: auRepos(etat, 'close') };
}

// ECHEANCE-OMBRE-ETAT : suite d'une échéance dont la relance n'est que journalisée (`prevu`, jamais partie). L'état stocké garde `relances: 0` et sa
// première échéance. Réponse ailleurs ou fil HUMAIN : l'équipe reprend tout de suite. Sinon, à la seconde échéance que la relance aurait ouverte (datée
// de la première, comme echeancesSimulees ; délai `cloture`), l'équipe reprend. Jamais de clôture : la cliente n'a reçu aucune relance. L'état rendu est
// bâti sur l'état réel (jamais « relance faite »). `aucune` : la relance reste due.
export function finApresRelanceSimulee(etat: EtatConversation, maintenant: Date, f: FaitsEcheance, delais: Delais = DELAIS_DEFAUT): IssueEcheance {
  if (etat.attenteDe !== 'cliente' || etat.gelee || etat.echeanceLe === null || etat.relances !== 0) return { issue: 'aucune' };
  const versEquipe = (motif: Extract<IssueEcheance, { issue: 'equipe' }>['motif']): IssueEcheance =>
    ({ issue: 'equipe', motif, etat: { ...etat, etape: 'equipe', attenteDe: 'equipe', modeleAttendu: null, demandeLe: maintenant.toISOString(), echeanceLe: null } });
  if (f.reponseDepuis || f.filHumain) return versEquipe('relance_annulee_reponse_ailleurs');
  const seconde = apresJoursOuvres(new Date(etat.echeanceLe), delais.cloture);
  if (seconde.getTime() > maintenant.getTime()) return { issue: 'aucune' };
  return versEquipe(f.garde || etat.reclamationDepuis !== null ? 'garde_fin_attente' : 'attente_sans_reponse');
}

// --- Gel et « Rendre au service » ---
// Dès qu'une personne de l'équipe répond (fil HUMAIN), la conversation est gelée : aucune relance, aucune échéance jouée, aucun envoi du moteur.
export const geler = (etat: EtatConversation): EtatConversation => ({ ...etat, gelee: true, echeanceLe: null });
// « Rendre au service » : la conversation repart sans attente de la cliente ni échéance (le service ne relance jamais une question posée avant la prise de
// main) ; une réclamation Futurlog ouverte le reste (H10 c, G13 : le service attend et suit, rien ne la lève ici).
export const rendreAuService = (etat: EtatConversation): EtatConversation =>
  auRepos({ ...etat, gelee: false }, etat.etape === 'close' ? 'close' : 'initiale');

// --- Événements internes à clé unique (registre, regleEvenements) ---
export const TYPES_EVENEMENT = ['message', 'echeance', 'mail_futurlog', 'feu_vert', 'retour_stock', 'renvoi_cree', 'renvoi_expedie', 'perte_marquee', 'modification_confirmee', 'paiement_recu', 'trop_tard'] as const;
export type TypeEvenement = (typeof TYPES_EVENEMENT)[number];
// Clé d'unicité (dossier_id, evenement) de etapes_conversation : un même événement ne produit jamais deux lignes, donc jamais deux e-mails.
export function cleEvenement(type: TypeEvenement, ref: string): string {
  if (!(TYPES_EVENEMENT as readonly string[]).includes(type)) throw new Error(`type d'événement inconnu : ${type}`);
  const r = ref.trim();
  if (r === '' || r.length > 120 || /\s/.test(r) || (type !== 'echeance' && r.includes(':'))) throw new Error('référence d\'événement invalide');
  return `${type}:${r}`;
}
// Sujet d'un envoi (regleEvenements : « une réponse à un message exclut un envoi d'événement prévu ou parti sur le même sujet depuis ce message, et
// inversement »). Le sujet est le dernier message de la cliente auquel l'envoi fait suite : la réponse au message X et un envoi d'événement décidé après X
// partagent le sujet `message:X`, donc un seul des deux part (index unique partiel etapes_conversation_sujet_unique de la migration 0045, et refus avant
// l'appel : store/conversations.ts reserverEnvoi). Sans message de la cliente (une relance d'échéance), le sujet est la clé de l'événement lui-même.
// Aucun envoi d'événement n'existe encore (aucun modèle d'événement admissible) : aujourd'hui l'exclusion tient entre deux envois au même message.
export function sujetEnvoi(dernierMessageCliente: string | null, evenement: string): string {
  return dernierMessageCliente === null ? evenement : cleEvenement('message', dernierMessageCliente);
}

// D10 (H12 b, décision par délégation du 2026-11-20, docs/decisions-delegation.md) : un e-mail de SUITE annoncé prend comme sujet la clé de son
// événement (`feu_vert:<fiche>`, `mail_futurlog:<ticket>`, `renvoi_cree:<geste>`, `renvoi_expedie:<n° du renvoi>`, `modification_confirmee:<geste>`, `trop_tard:<geste>` : T13 après une annulation que Futurlog dit trop tard),
// et non le dernier message de la cliente, SEULEMENT si l'e-mail précédent du dossier l'annonçait : rôle `attente` ou `confirmation` au catalogue, attente
// de Futurlog ou d'un événement. Sinon (aucun e-mail précédent, rôle `reponse`, attente de la cliente), null : la règle de sujetEnvoi s'applique et le
// second e-mail rend `sujet_pris`. Une fois par événement : l'index unique (dossier, sujet) de 0045 refuse le second envoi du même événement.
// Amende la règle « une réponse à un message exclut un envoi d'événement sur le même sujet » pour la seule suite annoncée.
export const TYPES_SUITE: readonly TypeEvenement[] = ['mail_futurlog', 'feu_vert', 'renvoi_cree', 'renvoi_expedie', 'modification_confirmee', 'trop_tard'];
// Lot V5 (P4b) : T2 et T5, e-mails du routeur (absents du catalogue des modèles nouveaux), annoncent une suite : le ticket F1 ou F2 est ouvert chez
// Futurlog et la cliente est prévenue qu'on revient vers elle. Un renvoi (T47, T64, T48) peut donc suivre sur le même message. T66 (simple accusé), T8
// (issue déjà donnée) et les autres modèles du routeur n'annoncent rien : liste fermée.
export const ANNONCES_ROUTEUR: readonly string[] = ['T2', 'T5'];
export function sujetDeSuite(precedentCode: string | null, evenement: string): string | null {
  if (precedentCode === null) return null;
  const i = evenement.indexOf(':');
  const type = evenement.slice(0, i) as TypeEvenement;
  if (i <= 0 || !TYPES_SUITE.includes(type)) return null;
  const cle = cleEvenement(type, evenement.slice(i + 1)); // lève sur une référence invalide
  if (ANNONCES_ROUTEUR.includes(precedentCode)) return cle;
  // SUITE-GESTE-1228 (relecture de la PR 118) : l'IA a déjà répondu au message (« nous étudions votre demande »), puis une personne a cliqué : « nous avons demandé le retour » ou
  // « l'annulation est transmise » est la suite que la fiche promet. Sans cela la cliente n'apprenait jamais ce qui était fait. Une fois par geste (sujet unique).
  if (precedentCode === 'REDACTION' && type === 'modification_confirmee') return cle;
  const precedent = MODELES_CATALOGUE.find((m) => m.code === precedentCode);
  if (precedent === undefined || (precedent.role !== 'attente' && precedent.role !== 'confirmation')) return null;
  return precedent.attenteDe === 'futurlog' || precedent.attenteDe === 'evenement' ? cle : null;
}

// --- Événement Futurlog (CONVERSATION-EVENEMENT-FUTURLOG) ---
// Un mail Futurlog « résolu », reçu après l'ouverture de la réclamation, la lève. Si la conversation n'attendait que Futurlog, l'équipe reprend : le
// contenu du mail n'est jamais lu comme une issue (core/futurlog-mail.ts, FORMULES vide), un membre de l'équipe le lit et répond. Reçu avant
// l'ouverture (mail d'une réclamation plus ancienne) : sans effet.
export function apresMailFuturlogResolu(etat: EtatConversation, recuLe: Date): EtatConversation {
  if (etat.reclamationDepuis === null || Date.parse(etat.reclamationDepuis) >= recuLe.getTime()) return etat;
  const leve = { ...etat, reclamationDepuis: null };
  if (etat.attenteDe !== 'futurlog') return leve;
  return { ...leve, etape: 'equipe', attenteDe: 'equipe', modeleAttendu: null, demandeLe: recuLe.toISOString(), echeanceLe: null, relances: 0 };
}

// Fin de la réclamation sans e-mail (lot A2, h12/auto-futurlog.md D-F2 : clic « Réclamation réglée », plus tard levée par l'état et T48) : la
// réclamation n'est plus ouverte ; si la conversation n'attendait que Futurlog, elle est close, sans attente. Toute autre attente (cliente, équipe)
// et le gel restent tels quels : seule la réclamation est levée.
export function sansReclamation(etat: EtatConversation): EtatConversation {
  const leve = { ...etat, reclamationDepuis: null };
  if (etat.attenteDe !== 'futurlog') return leve;
  return { ...leve, etape: 'close', attenteDe: 'aucune', modeleAttendu: null, demandeLe: null, echeanceLe: null, relances: 0 };
}

// --- Échéances simulées (RELANCE-SIMULEE) ---
// L'ombre joue les échéances tombées avant le message suivant de la cliente (conception §7, « Échéances ») : relance unique, puis fin d'attente. Aucune
// réponse n'est arrivée entre-temps (le message suivant est après), aucun fil n'est tenu par l'équipe (retirée du rejeu). `relanceValidee` : la porte
// H8 lue par l'appelant ; `garde` : une commande rattachée (même règle que le job réel, suite GARDE-FAITS-COMMANDE). Au plus deux échéances (relance,
// puis fin d'attente) : jamais une seconde relance.
export function echeancesSimulees(etat: EtatConversation, jusqua: Date, f: { relanceValidee: boolean; garde: boolean }, delais: Delais = DELAIS_DEFAUT):
  { etat: EtatConversation; relances: string[]; fin: 'clore' | 'equipe' | null } {
  let e = etat;
  const relances: string[] = [];
  for (let i = 0; i < 2; i++) {
    if (e.echeanceLe === null || Date.parse(e.echeanceLe) > jusqua.getTime()) break;
    const r = echeance(e, new Date(e.echeanceLe), { reponseDepuis: false, filHumain: false, relanceValidee: f.relanceValidee, garde: f.garde }, delais);
    if (r.issue === 'aucune') break;
    e = r.etat;
    if (r.issue === 'relance') relances.push(r.code);
    else return { etat: e, relances, fin: r.issue === 'clore' ? 'clore' : 'equipe' };
  }
  return { etat: e, relances, fin: null };
}

// --- Rattachement d'un message tardif à un dossier clos ---
// Un message reçu après une clôture ouvre un nouveau dossier (store/dossiers.ts) ; on retrouve le dossier clos du même demandeur ET de la même commande
// (jamais l'un sans l'autre, jamais sur un demandeur ou une commande inconnus) ; le plus récent l'emporte. Retourne son id et son étape, sinon null.
export interface DossierClos { id: number; demandeurHache: string | null; commande: string | null; closLe: Date; etape: Etape }
export function rattacherTardif(clos: readonly DossierClos[], m: { demandeurHache: string | null; commande: string | null }): { dossierId: number; etape: Etape } | null {
  if (m.demandeurHache === null || m.commande === null) return null;
  const d = clos.filter((x) => x.demandeurHache === m.demandeurHache && x.commande === m.commande).sort((a, b) => b.closLe.getTime() - a.closLe.getTime() || b.id - a.id)[0];
  return d === undefined ? null : { dossierId: d.id, etape: d.etape };
}

// --- Lecture tolérante d'un état stocké (jsonb) : une forme inattendue vaut null, jamais un état deviné ---
export function conversationLue(brut: unknown): EtatConversation | null {
  if (typeof brut !== 'object' || brut === null || Array.isArray(brut)) return null;
  const o = brut as Record<string, unknown>;
  const iso = (v: unknown) => v === null || (typeof v === 'string' && !Number.isNaN(Date.parse(v)));
  if (!(ETAPES as readonly string[]).includes(o.etape as string) || !(ATTENTES as readonly string[]).includes(o.attenteDe as string)) return null;
  if (!(o.modeleAttendu === null || (typeof o.modeleAttendu === 'string' && /^[TF]\d{1,3}$/.test(o.modeleAttendu)))) return null;
  if (!iso(o.demandeLe) || !iso(o.echeanceLe) || !iso(o.reclamationDepuis) || (o.relances !== 0 && o.relances !== 1) || typeof o.gelee !== 'boolean') return null;
  // Mêmes invariants que les CHECK de la migration 0044 : un état que la table refuserait n'est jamais lu (ni en base, ni dans etat_simule).
  if ((o.attenteDe === 'aucune') !== (o.demandeLe === null)) return null; // conversations_demande
  if (o.echeanceLe !== null && o.attenteDe !== 'cliente') return null; // conversations_echeance_cliente, conversations_futurlog (H10 c)
  if (o.gelee && o.echeanceLe !== null) return null; // conversations_gel
  if (o.attenteDe === 'futurlog' && o.reclamationDepuis === null) return null; // conversations_reclamation
  return { etape: o.etape as Etape, attenteDe: o.attenteDe as AttenteDe, modeleAttendu: o.modeleAttendu as string | null, demandeLe: o.demandeLe as string | null,
    echeanceLe: o.echeanceLe as string | null, relances: o.relances as 0 | 1, gelee: o.gelee, reclamationDepuis: o.reclamationDepuis as string | null };
}

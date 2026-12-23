// « Ce que j'ai vérifié » d'après l'enquête du dossier (lot D1, docs/agent-ia.md brique 1 et lot 4, docs/ux-equipe.md §3.3). Module pur : l'enquête
// est écrite en codes par le passage (core/enquete.ts, table `enquetes`) ; ici, une table fermée la change en mots d'équipe. Aucun texte libre
// de l'IA n'existe (sortie Zod en listes fermées) : rien n'est jamais repris tel quel, un code absent des tables n'est pas montré.
//
// Deux gardes avant tout mot :
// - interrupteur `enquete_active` coupé (ou illisible), ou aucune enquête : rien, ni panneau ni promesse ;
// - l'enquête doit porter sur la DERNIÈRE décision de la demande, au sens du passage qui l'écrit (store/enquetes.ts, dossiersAEnqueter :
//   `decide_le` décroissant puis `id` décroissant, décisions de l'exécuteur comprises). Une décision plus récente (nouveau message, envoi en
//   échec) rend l'enquête périmée : rien n'est montré jusqu'à la suivante.
//
// Confiance (0 à 100 en base) : jamais un nombre pour l'équipe ; « à confirmer » sous SEUIL_A_CONFIRMER, rien au-dessus.
// Demande close ou exception marquée « C'est réglé » (`traitee`) : l'état et l'heure restent, l'action et la réponse type sont tues.
//
// Cinq lignes au plus : état, un fait, action, réponse type, heure. Le fait n'est gardé que s'il n'est pas déjà dit par les lignes par commande
// rendues juste dessous (lib/demandes.ts, faitsVerifies : commande, expédition, annulation, remise au transporteur, réclamations, Futurlog).
import type { ActionEnquete, EtatEnquete } from '../../core/enquete.ts';
import { heure } from './demandes.ts';
import { CODES_EQUIPE, NOM_MODELE } from './modeles.ts';
import { ENQUETE_EQUIPE, ENQUETE_FAITS_EQUIPE, STATUT_TICKET_EQUIPE } from './vocabulaire-equipe.ts';

// Seuil : la seule échelle de confiance écrite du projet est celle du classifieur (core/classify.ts : « 0,9 et plus : sans ambiguïté »). Le
// prompt de l'enquête n'en fixe aucune et son étalonnage n'est pas encore mesuré en ombre (docs/agent-ia.md) : sous 90, l'état est dit
// « à confirmer ». Prudent : l'équipe vérifie plus souvent, elle ne lit jamais un état incertain comme sûr.
export const SEUIL_A_CONFIRMER = 90;
// Un fait au plus : avec l'état, l'action, la réponse type et l'heure, le bloc tient en cinq lignes au plus.
export const FAITS_MAX = 1;
// Familles de faits que les lignes par commande disent déjà (lib/demandes.ts, faitsVerifies) : écartées quand ces lignes existent. `ticket` :
// les réclamations `ticket_f1` à `ticket_f5`.
const DITS_PAR_COMMANDE = new Set(['ticket', 'shopify_commande', 'shopify_expedition', 'shopify_annulee', 'shopify_transporteur', 'futurlog_etat', 'futurlog_colis', 'futurlog_transporteur']);
const famille = (id: string): string => { const cle = id.slice(0, id.indexOf(':')); return /^ticket_f[1-5]$/.test(cle) ? 'ticket' : cle; };

// Tables typées par les énumérations du moteur : une valeur ajoutée à ETATS_ENQUETE ou ACTIONS_ENQUETE sans mot casse `tsc`.
const ETATS: Record<EtatEnquete, string> = ENQUETE_EQUIPE.etats;
const ACTIONS: Record<ActionEnquete, string> = ENQUETE_EQUIPE.actions;

// Ligne de la table `enquetes`, telle que lue (lib/enquete-lue.ts).
export interface EnqueteLue {
  version: number;
  decisionId: number;
  etat: string;
  prochaineAction: string;
  modeleConseille: string;
  confiance: number;
  faits: readonly string[];
  luLe: Date;
}

export interface LectureEnquete {
  active: boolean; // interrupteur `enquete_active` à `oui`
  enquete: EnqueteLue | null; // dernière version écrite pour le dossier
  derniereDecisionId: number | null; // dernière décision du dossier, même ordre que le passage
  traitee: boolean; // demande close, ou dernière décision marquée « C'est réglé » (après la décision)
  repondueParIA?: boolean; // RESUME-REPONSE-IA-1222 : réponse de l'IA (voie C) partie pour la dernière décision
}

export interface EnqueteEquipe {
  etat: string;
  aConfirmer: boolean;
  faits: string[];
  action: string | null;
  modele: string | null;
  luLe: Date;
}

const possede = <T>(table: Record<string, T>, cle: string): boolean => Object.hasOwn(table, cle);

// L'enquête montrable : interrupteur ouvert, enquête présente, sur la dernière décision (aucune décision : aucune égalité). Sinon null.
export function enqueteAffichable(l: LectureEnquete | null): EnqueteLue | null {
  if (l === null || !l.active || l.enquete === null) return null;
  return l.enquete.decisionId === l.derniereDecisionId ? l.enquete : null;
}

// Un fait en mots, ou null : clé ou valeur absente des tables fermées (un code inconnu ou mal formé ne trouve rien), ou connue et tue. Les
// faits de la décision (`decision_motif`, `decision_intention`) n'y sont pas, volontairement : le sujet est dans le titre, la raison dans « En bref ».
export function faitEnMots(id: string): string | null {
  const i = id.indexOf(':');
  const cle = id.slice(0, i);
  const valeur = id.slice(i + 1);
  // Réclamation Futurlog d'un code connu (`ticket_f1` à `ticket_f5`), dans son statut d'équipe.
  if (/^ticket_f[1-5]$/.test(cle)) return possede(STATUT_TICKET_EQUIPE, valeur) ? STATUT_TICKET_EQUIPE[valeur as keyof typeof STATUT_TICKET_EQUIPE] : null;
  if (!possede(ENQUETE_FAITS_EQUIPE, cle)) return null;
  const valeurs = ENQUETE_FAITS_EQUIPE[cle]!;
  return possede(valeurs, valeur) ? valeurs[valeur]! : null;
}

// Contexte du rendu : `traitee` tait l'action et la réponse type ; `lignesCommande` (la page rend des lignes par commande) écarte leurs faits.
// `repondueParIA` : les deux actions qui demandent de répondre deviennent « l'IA a répondu, reste-t-il un geste ? » ; les autres (réclamation…) restent.
export interface ContexteEnquete { traitee: boolean; lignesCommande: boolean; repondueParIA?: boolean }
const ACTIONS_DE_REPONSE: ReadonlySet<string> = new Set<ActionEnquete>(['reprise_equipe', 'repondre_client']);

// L'enquête en mots ; null si son état n'a pas de mot (rien de partiel : sans état, pas de panneau).
export function enqueteEnMots(e: EnqueteLue, c: ContexteEnquete): EnqueteEquipe | null {
  if (!possede(ETATS, e.etat)) return null;
  const etat = ETATS[e.etat as EtatEnquete];
  const faits: string[] = [];
  for (const id of e.faits) {
    if (c.lignesCommande && DITS_PAR_COMMANDE.has(famille(id))) continue;
    const mot = faitEnMots(id);
    // Un fait qui redit l'état (« Colis en chemin » sous « Colis en chemin ») n'est pas une ligne de plus.
    if (mot !== null && mot !== etat && !faits.includes(mot)) faits.push(mot);
    if (faits.length === FAITS_MAX) break;
  }
  // « aucun » n'est pas un code d'équipe : aucune ligne.
  // Codes du routeur seulement (l'enquête conseille T1 à T9) : un code du catalogue H10 n'est jamais une réponse conseillée.
  const modele = c.traitee ? null : (CODES_EQUIPE as readonly string[]).includes(e.modeleConseille) && possede(NOM_MODELE, e.modeleConseille)
    ? ENQUETE_EQUIPE.modele(NOM_MODELE[e.modeleConseille]!) : null;
  return {
    etat,
    // « indetermine » dit déjà l'incertitude : jamais suivi de « à confirmer ».
    aConfirmer: e.etat !== 'indetermine' && !(e.confiance >= SEUIL_A_CONFIRMER),
    faits,
    action: c.traitee || !possede(ACTIONS, e.prochaineAction) ? null
      : c.repondueParIA === true && ACTIONS_DE_REPONSE.has(e.prochaineAction) ? ENQUETE_EQUIPE.repondueParIA : ACTIONS[e.prochaineAction as ActionEnquete],
    modele,
    luLe: e.luLe,
  };
}

// Jour de Paris « 13/11 » (même forme que libelleDepart, lib/envoi-manuel.ts) ; l'heure par le helper de la page (« 10 h 20 »).
const fmtJourNum = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit' });

export interface LignesEnquete { etat: string; faits: string[]; action: string | null; modele: string | null; verifie: string }

// Lignes du bloc, dans l'ordre de lecture : état, fait, action, réponse type conseillée, heure de l'enquête.
export function lignesEnquete(e: EnqueteEquipe): LignesEnquete {
  return {
    etat: e.aConfirmer ? `${e.etat}, ${ENQUETE_EQUIPE.aConfirmer}` : e.etat,
    faits: e.faits,
    action: e.action,
    modele: e.modele,
    verifie: ENQUETE_EQUIPE.verifieLe(fmtJourNum.format(e.luLe), heure(e.luLe)),
  };
}

// Les mêmes lignes à plat, dans l'ordre rendu (panneau et agent) ; l'heure en dernier, cinq au plus.
export function lignesAPlat(l: LignesEnquete, avecHeure = true): string[] {
  return [l.etat, ...l.faits, ...(l.action === null ? [] : [l.action]), ...(l.modele === null ? [] : [l.modele]), ...(avecHeure ? [l.verifie] : [])];
}

// Tout le chemin : la lecture, les gardes, puis les mots ; null : aucun panneau.
export function enqueteDeLaDemande(l: LectureEnquete | null, lignesCommande: boolean): EnqueteEquipe | null {
  const e = enqueteAffichable(l);
  return e === null ? null : enqueteEnMots(e, { traitee: l!.traitee, lignesCommande, repondueParIA: l!.repondueParIA === true });
}

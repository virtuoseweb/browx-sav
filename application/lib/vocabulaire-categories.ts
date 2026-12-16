// Mots d'équipe du lot « étiquettes exactes et catégories détaillées » : ce que dit l'écran à la place de « message pas compris » quand c'est faux, et le
// détail de « Autre » (sous-catégorie, core/sous-categorie-codes.ts). Fichier à part de lib/vocabulaire-equipe.ts, qui reste la table des motifs
// de départ (motifEquipe) : raisonExacte la complète avec ce que la décision sait de plus (lectures A et B, langue) et se replie sur elle.
// Phrases courtes, sans détail technique, jamais un code. Une clé absente de ces tables n'est jamais devinée : repli, ou null.
import { FAMILLE_INTENTION } from '../../store/familles-intention.ts';
import { INTENTIONS_SAV_IA, SOUS_CATEGORIES_IA, SOUS_CATEGORIES_MOTIF } from '../../core/sous-categorie-codes.ts';
import type { SousCategorieLue } from '../../store/sous-categories-lues.ts';
import { DEMANDE, PHRASES, REPONSE_GMAIL, SUJETS, SUJET_QUESTION_AVANT_ACHAT, motifEquipe } from './vocabulaire-equipe.ts';

// Détail de « Autre » : un mot par sous-catégorie (liste fermée, couverte par vocabulaire-categories.spec.ts).
export const SOUS_CATEGORIE_EQUIPE: Record<string, string> = {
  // Intentions SAV rendues par l'IA pour un fil repris par l'équipe : le mot du sujet (lib/vocabulaire-equipe.ts SUJETS), jamais un second vocabulaire.
  ...Object.fromEntries(INTENTIONS_SAV_IA.map((i) => [i, SUJETS[i]])),
  notification_automatique: 'Notification automatique',
  liste_diffusion: 'Liste de diffusion',
  message_court: 'Message trop court',
  texte_illisible: 'Texte illisible',
  piece_jointe_seule: 'Pièce jointe non demandée', // même mot que la raison du passage de main (FIXES) : le texte est lu, « seule » serait faux
  repondu_dans_gmail: 'Répondu dans Gmail avant ma lecture',
  spam: 'Message indésirable',
  demarchage_commercial: 'Démarchage commercial',
  partenariat_influence: 'Partenariat',
  candidature: 'Candidature',
  remerciement: 'Remerciement',
  question_produit: 'Conseil d’utilisation',
  question_avant_achat: SUJET_QUESTION_AVANT_ACHAT, // le mot de la famille prospect, jamais un second vocabulaire
  revendeur_pro: 'Revendeur ou professionnel',
  fournisseur_ou_prestataire: 'Fournisseur ou prestataire',
  autre: 'Autre',
};
export const CODES_SOUS_CATEGORIE: readonly string[] = [...SOUS_CATEGORIES_MOTIF, ...SOUS_CATEGORIES_IA];

const AUTRE = SUJETS.autre_sav;

export type { SousCategorieLue };
// Ce que sait la ligne d'une demande : lectures A et B des deux classifieurs, langue lue. Tout peut manquer (fil repris, exception sans lecture).
// langue : lue mais jamais affichée (voir FIXES). filDejaLu : une décision antérieure du même fil a déjà lu le message (lib/demandes.ts, filDejaLu) : le motif
// `fil_humain` d'une décision plus récente ne dit plus « répondu avant ma lecture » mais que la cliente a écrit après la réponse de l'équipe.
export interface LectureDuMessage { a?: string | null; b?: string | null; langue?: string | null; filDejaLu?: boolean }

// Mot d'une sous-catégorie ou de l'intention de la route d'ombre ; null quand il n'apprend rien (absente, inconnue, ou « Autre » lui-même).
export function libelleSousCategorie(s: SousCategorieLue | null | undefined): string | null {
  if (s === null || s === undefined) return null;
  if (s.intention !== null) {
    const mot = Object.hasOwn(SUJETS, s.intention) ? SUJETS[s.intention as keyof typeof SUJETS] : null;
    if (mot !== null && mot !== AUTRE) return mot;
    return Object.hasOwn(FAMILLE_INTENTION, s.intention) && FAMILLE_INTENTION[s.intention as keyof typeof FAMILLE_INTENTION] === 'prospect' ? SUJET_QUESTION_AVANT_ACHAT : null;
  }
  if (s.sousCategorie !== null && Object.hasOwn(SOUS_CATEGORIE_EQUIPE, s.sousCategorie) && s.sousCategorie !== 'autre') return SOUS_CATEGORIE_EQUIPE[s.sousCategorie]!;
  return null;
}

// Sujet affiché : le sujet du dossier, sauf quand il dit « Autre », « Question avant achat » ou « Demande » (aucun sujet connu : les mots qui cachent le
// plus) et que le détail existe. Un sujet précis (suivi de colis, facture…) n'est jamais remplacé.
// `aVous` : la demande attend l'équipe. « Répondu dans Gmail avant ma lecture » y serait faux (la cliente a réécrit après la réponse de l'équipe,
// sinon la demande serait traitée) : le mot dit alors ce qui attend (Simon, 2026-12-15).
export const CLIENTE_A_REECRIT = 'La cliente a réécrit après votre réponse';
export function sujetAffine(sujet: string, s: SousCategorieLue | null | undefined, aVous = false): string {
  if (aVous && s?.sousCategorie === 'repondu_dans_gmail' && (sujet === AUTRE || sujet === DEMANDE.sujetInconnu)) return CLIENTE_A_REECRIT;
  if (sujet !== AUTRE && sujet !== SUJET_QUESTION_AVANT_ACHAT && sujet !== DEMANDE.sujetInconnu) return sujet;
  // « Répondu dans Gmail » est un état, jamais une catégorie : il ne passe pas devant un sujet que le dossier sait (ici « Question avant achat », lu
  // d'une décision antérieure ou du formulaire) ni devant « Demande » (le mot neutre d'un dossier sans sujet, qui ne disait pas « Répondu dans Gmail » avant
  // le lot) ; il ne reste que le dernier recours de « Autre ».
  if (sujet !== AUTRE && s?.sousCategorie === 'repondu_dans_gmail') return sujet;
  return libelleSousCategorie(s) ?? sujet;
}

// --- Raison du passage de main ---

const minuscule = (t: string): string => t.charAt(0).toLocaleLowerCase('fr-FR') + t.slice(1);

// Nom d'une lecture dans une phrase (« livré non reçu ») ; null quand elle ne désigne aucun sujet (absente, hors liste, « Autre »).
function nomLecture(i: string | null | undefined): string | null {
  if (i === null || i === undefined || !Object.hasOwn(SUJETS, i)) return null;
  if (FAMILLE_INTENTION[i as keyof typeof FAMILLE_INTENTION] === 'prospect') return minuscule(SUJET_QUESTION_AVANT_ACHAT);
  const mot = SUJETS[i as keyof typeof SUJETS];
  return mot === AUTRE ? 'autre demande' : minuscule(mot);
}

export const DEUX_LECTURES = 'Deux lectures possibles de ce message';
// Deux lectures qui hésitaient entre deux sujets : on les nomme (« Deux lectures possibles : livré non reçu ou suivi de colis »). Une lecture
// absente, ou les deux identiques : la phrase sans noms, jamais des noms devinés.
export function deuxLectures(l: LectureDuMessage): string {
  const a = nomLecture(l.a);
  const b = nomLecture(l.b);
  return a !== null && b !== null && a !== b ? `Deux lectures possibles : ${a} ou ${b}` : DEUX_LECTURES;
}

export const NON_LATIN = 'Écrit dans un alphabet que je ne lis pas';
export const LANGUE_INCERTAINE = 'Langue du message incertaine';
export const MANQUE_INCERTAIN = 'Je ne sais pas ce qu’il manque pour répondre';

// Motifs dont le mot ne dépend que du motif : ce qui manque, l'état du message, la reprise dans Gmail.
const FIXES: Record<string, string> = {
  precision_divergente: MANQUE_INCERTAIN,
  // Corrections de l'équipe suivies en ombre (CONSIGNES-OMBRE-1215).
  consigne_exclure: 'Votre correction sur un cas semblable : ne plus proposer cette réponse',
  consigne_laisser: 'Votre correction sur un cas semblable : vous laisser la demande',
  // Étiquettes par sujet (ETIQUETTES-1215) : votre choix dans Réglages, « Qui répond, par sujet ».
  etiquette_a_valider: 'Votre choix pour ce sujet : réponse à valider par vous',
  etiquette_equipe: 'Votre choix pour ce sujet : vous gardez la demande',
  // Motifs T9 où aucune question n'est envoyée : l'équipe ne doit pas attendre une réponse de la cliente.
  seconde_t9_interdite: 'Une question a déjà été posée à la cliente',
  t9_pas_premier_envoi: 'Une réponse est déjà partie à la cliente',
  t9_reprise_impossible: 'Une question ne suffirait pas à répondre',
  // La langue du détecteur n'est pas stockée (decisions.langue = A ou B, justement ceux qui la contredisent) : jamais une langue nommée.
  langue_non_concordante: LANGUE_INCERTAINE,
  langue_non_confirmee: LANGUE_INCERTAINE,
  manques_differents: 'Les deux lectures ne voient pas le même manque',
  manques_differents_livre_non_recu: 'Livré non reçu : les deux lectures ne voient pas le même manque',
  veto_t9_livre_non_recu: 'Livré non reçu : il manque plus que le numéro de commande',
  divergence_numero_ab: 'Les deux lectures ne donnent pas le même numéro de commande',
  ecriture_non_latine: NON_LATIN,
  fil_humain: 'Répondu dans Gmail avant ma lecture',
  moins_de_3_mots: 'Message trop court pour être lu',
  texte_masque: 'Texte caché dans le message',
  piece_jointe_inattendue: 'Pièce jointe non demandée',
};
const DIVERGENCES = ['divergence_ab', 'divergence_livre_non_recu', 'divergence_non_joignable'] as const;

// Mot d'équipe exact d'un motif : celui de motifEquipe, sauf là où la décision en dit plus ou là où « message pas compris » serait faux. « Message
// pas compris, à lire » reste pour preuve_invalide (motifEquipe) ; classification_absente dit « Lecture automatique en échec » (la lecture est tombée en panne,
// le message n'a pas été jugé incompris).
// null pour un code inconnu (jamais deviné), PHRASES.motifALire pour un motif réservé : mêmes sorties que motifEquipe.
export function raisonExacte(motif: string, l: LectureDuMessage = {}): string | null {
  if ((DIVERGENCES as readonly string[]).includes(motif)) return deuxLectures(l);
  if (motif === 'fil_humain' && l.filDejaLu === true) return REPONSE_GMAIL.motifClienteApres;
  if (Object.hasOwn(FIXES, motif)) return FIXES[motif]!;
  return motifEquipe(motif);
}

// Pièce jointe non demandée (R2.2) : le TEXTE du message est lu ; la pièce ne l'est que si le texte mène à un code ouvrable (G4), et ce motif reste alors celui d'un veto. Une ligne seulement quand A et B s'accordent sur un sujet
// nommé (« Autre » ou aucune lecture : rien). Jamais une lecture de la pièce.
export function texteParleDe(motif: string, l: LectureDuMessage = {}): string | null {
  if (motif !== 'piece_jointe_inattendue' || l.a === null || l.a === undefined || l.a !== l.b) return null;
  const mot = nomLecture(l.a);
  return mot === null || mot === 'autre demande' ? null : DEMANDE.texteParleDe(mot);
}

// Le mot générique « Demande à lire » n'apprend rien de plus que la ligne elle-même : les écrans le taisent.
export const estRaisonGenerique = (r: string | null): boolean => r === null || r === PHRASES.motifALire;

// --- Lot L3 : raison pour laquelle le service aurait laissé une demande à l'équipe (onglet « Simulé », carte « Ce qui manque pour qu'il réponde seul ») ---
// Regroupement des motifs de décision en quelques raisons en clair. Un motif inconnu tombe dans `autre`, jamais deviné plus finement. `fermee` : le routage
// prévoyait une réponse, pas encore ouverte au service aujourd'hui (route prévue différente de la route d'aujourd'hui).
export const RAISONS_SIMULEES = {
  fermee: 'Cette réponse type n’est pas encore ouverte au service',
  sans_modele: 'Aucun modèle Brow.X ne correspond à ce cas',
  lecture_en_echec: 'Lecture automatique en échec',
  lecture_incertaine: 'Les deux lectures du message ne s’accordent pas',
  // POURQUOI-1216 : trois causes autrefois rangées à tort sous « ne s'accordent pas » (les lecteurs peuvent être d'accord sur le sujet).
  plusieurs_demandes: 'Le message contient plusieurs demandes à la fois',
  langue: 'La langue ou l’alphabet du message n’est pas sûr',
  lecture_non_fiable: 'Un lecteur cite des mots qui ne sont pas dans le message',
  information_manquante: 'Il manque une information pour répondre (n° de commande, précision…)',
  precision_bloquee: 'Une question de précision était prévue, mais le message contient des mots ou un signal que le service ne traite pas seul',
  remboursement: 'Rétractation, retour ou remboursement, c’est à votre équipe de décider',
  sensible: 'Message à regarder par une personne (pièce jointe, signal d’alerte…)',
  reprise: 'Votre équipe avait déjà repris la conversation',
  autre: 'Autre cas à lire par votre équipe',
} as const;
export type RaisonSimulee = keyof typeof RAISONS_SIMULEES;
export const ORDRE_RAISONS_SIMULEES = Object.keys(RAISONS_SIMULEES) as RaisonSimulee[];

// changement_adresse_ou_relais (lot 5, 2026-11-16) : aucun modèle Brow.X ne répond à un changement d'adresse sur un colis parti.
const MOTIF_SANS_MODELE = /^intention_[a-z_]+_sans_flux$|^intention_(inconnue|sans_ligne)$|^changement_adresse_ou_relais$/;
const MOTIF_LECTURE_INCERTAINE = /^(divergence_|manques_differents)/;
const MOTIF_LANGUE = /^(langue_|ecriture_non_latine$)/;
// commande_en_preparation_incomplete (2026-11-16) : l'état « incomplète ou stock insuffisant » n'est pas lu (GetOrderErrors), c'est une information
// manquante pour répondre. commande_en_preparation_en_retard reste « autre » : la donnée est lue, c'est une anomalie à vérifier par l'équipe.
// trop_tard_colis_immobile (lot 5) reste « autre » pour la même raison : âge du colisage ou du mouvement lu, colis immobile à traiter par l'équipe.
// Lot 6 (T16, T18) : retour ou remboursement demandé pour un défaut = remboursement ; photos reçues et défaut d'usage = sensible (le produit est en cause) ;
// commande non livrée = information manquante (rien à photographier) ; conversation en cours = reprise ; démarchage et partenariat = autre.
const MOTIF_INFORMATION_MANQUANTE = /^(precision_|seconde_t9|t9_|numero_|numeros_|sans_numero|e_mail_a_numero|reference_temporelle|historique_|deux_numeros|second_numero|lignes_non_lues|parcel_lines|moins_de_3_mots|lien_suivi|etats_colis|ecart_numero|commande_en_preparation_incomplete$|produit_defectueux_non_livre$)/;
const MOTIF_REMBOURSEMENT = /^(retractation_|retour_ou_remboursement|aucune_preuve_de_retour|remboursement_|defaut_decision_demandee$)/;
const MOTIF_SENSIBLE = /^(menace$|veto_|signal_|piece_jointe|texte_masque$|consigne_ia$|pieces_|texte_a_lire_pieces$|reponse_attendue_sans_piece$|retrait_en_difficulte$|photos_produit_recues$|defaut_non_visible$)/;

// `routePrevue` : la route du routage ; `routeAujourdhui` : celle permise aujourd'hui. Prévue hors exception mais refusée aujourd'hui : réponse pas ouverte.
export function raisonSimulee(motif: string, routePrevue: string, routeAujourdhui: string): RaisonSimulee {
  if (routeAujourdhui === 'exception' && routePrevue !== 'exception' && routePrevue !== 'aucune_action') return 'fermee';
  if (motif === 'classification_absente') return 'lecture_en_echec';
  if (motif === 'fil_humain' || motif === 'conversation_en_cours') return 'reprise';
  if (MOTIF_SANS_MODELE.test(motif)) return 'sans_modele';
  if (MOTIF_REMBOURSEMENT.test(motif)) return 'remboursement';
  if (motif === 'mixed' || motif === 'fusion_deux_demandes') return 'plusieurs_demandes';
  if (MOTIF_LANGUE.test(motif)) return 'langue';
  if (motif === 'preuve_invalide') return 'lecture_non_fiable';
  if (MOTIF_LECTURE_INCERTAINE.test(motif)) return 'lecture_incertaine';
  if (motif === 'veto_t9_vocabulaire' || motif === 'veto_t9_signal') return 'precision_bloquee';
  if (MOTIF_INFORMATION_MANQUANTE.test(motif)) return 'information_manquante';
  if (MOTIF_SENSIBLE.test(motif)) return 'sensible';
  return 'autre';
}

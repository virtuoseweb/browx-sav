// Inventaire des réglages de /reglages (conception `h12/reglages-h13.md` §2 et §3) : source UNIQUE. Une entrée par clé, un domicile fixe (section,
// ordre, ancre), le nom et les phrases fixes, ce que l'équipe voit et la seule valeur qu'elle peut poser. Aucune règle recopiée : le sens d'un
// changement vient de store/reglages.ts (sensDuChangement), la protection de core/gestes-positions.ts (ecritureProtegee), les bornes des modules
// qui les lisent. Toute clé de CLES_REGLABLES a une place, plus une clé lue hors de la liste (le plafond de dépense, lecture seule, réglé sur Coûts IA).
// Les phrases d'effet qui dépendent de l'état (actions, sujets, plafonds, preuves) ne sont pas ici : elles viennent du code (lib/actions-reglages.ts,
// lib/etat-service.ts). Les textes des entrées que l'équipe voit sont en mots d'équipe (lib/mots-equipe.ts, vérifié par reglages-rendu.spec.ts).
import { CLES_PLAFONDS, CLES_PLAFONDS_BASE, CLES_PREUVES_LISTE, PLAFONDS, PLAFONDS_BASE, ecritureProtegee } from '../../../../core/gestes-positions.ts';
import { CLES_MAIL_FUTURLOG } from '../../../../core/futurlog-mail.ts';
import { ATTRIBUTION_JOURS_MAX, CLE_JOURNAL_CHECKLIST, CLE_JOURNAL_MARKETING, CONTENU_MAX_JOUR_MAX, FREQUENCE_MARKETING_MAX, FREQUENCE_MARKETING_MIN, QUOTA_MARKETING_MAX } from '../../../../core/marketing-reglages.ts';
import { FLUX, FLUX_DU_CODE } from '../../../../store/db.ts';
import { JETONS_JOUR_MAX, QUESTIONS_JOUR_MAX } from '../../../../store/agent.ts';
import { OMBRE_FILS_DEPART, OMBRE_FILS_MAX, OMBRE_FILS_MIN, SIMULATIONS_PAR_FIL } from '../../../../store/ombre-fils.ts';
import { CLES_MARCHE, CLES_REGLABLES, sensDuChangement } from '../../../../store/reglages.ts';
import type { Famille } from '../../../lib/affichage.tsx';
import { perimetreVuParLEquipe } from '../../../lib/actions-reglages.ts';
import type { CarteAction, CodeCarte } from '../../../lib/actions-reglages.ts';
import {
  LIBELLES_CONNAISSANCE, LIBELLES_PLAFONDS, LIBELLES_PLAFONDS_BASE, LIBELLES_PREUVES, LIBELLE_ECHEANCES, LIBELLE_JUGE, LIBELLE_PORTAIL_FUTURLOG, LIBELLES_RELANCE_FUTURLOG, LIBELLES_NON_EXPEDIEES, LIBELLE_OMBRE_FILS, LIBELLE_RELECTURE_VALEURS,
  LIBELLE_BROUILLONS_OUVERTS, LIBELLE_CONSTAT_LU, LIBELLE_MANQUE_PAR_LIGNES, LIBELLE_MOTEUR_ENVOI, LIBELLE_RENVOI_SUR_MANQUE, LIBELLE_SOUS_CATEGORIE, LIBELLES_MARKETING,
} from '../../../lib/journal-reglages.ts';
import { ETIQUETTES_EQUIPE, FLUX_EQUIPE, REGLAGES_EQUIPE, SUJETS_COMPLEMENT } from '../../../lib/vocabulaire-equipe.ts';
import { LIBELLE_INTENTION } from '../../../lib/libelles.ts';
import { SUJETS_ETIQUETTE, SUJET_SANTE } from '../../../../core/etiquettes.ts';
import type { Intention } from '../../../../core/route/types.ts';

export type SectionReglages = 'seul' | 'prepare' | 'limites' | 'textes' | 'administration';
export type Genre =
  | 'pause' | 'interrupteur' | 'sujet' | 'pause_sujet' | 'action' | 'perte' | 'perimetre' | 'arret_actions' | 'plafond' | 'nombre' | 'liste'
  | 'choix' | 'preuve' | 'lecture' | 'deux_positions' | 'phrases' | 'brouillons' | 'etiquette';

export interface Entree {
  cle: string;
  ancre: string;
  section: SectionReglages | 'tete';
  groupe?: string; // sous-titre dans sa section (Limites, Administration)
  parent?: string; // ancre de la rangée qui l'accueille (sous-rangée)
  libelle: string;
  genre: Genre;
  equipeVoit: boolean;
  hors?: true; // clé lue hors de CLES_REGLABLES : lecture seule ici
  valeurs?: readonly [string, string]; // genre `deux_positions` : les deux valeurs, dans l'ordre de la rangée (la clé de `mots` et d'`effets`)
  mots?: Readonly<Record<string, string>>; // valeur effective → mot de l'état
  phrases?: Readonly<Record<string, string>>; // valeur effective → phrase sous l'état
  effets?: Readonly<Record<string, string>>; // valeur cible → phrase du panneau de confirmation (Simon)
  equipeVers?: string; // seule valeur que l'équipe peut poser (un arrêt, vérifié par sensDuChangement), avec son bouton et sa phrase
  equipeBouton?: string;
  equipeEffet?: string;
  bornes?: { min: number; max: number };
  unite?: string | readonly [string, string]; // après le nombre (« par jour ») ; paire : singulier, pluriel
}

// Bornes non exportées par leur module : relance (store/conversations.ts delaisDeValeurs, 1 à 30), plafond d'envois (store/db.ts plafondDeValeur,
// 1 à 9999), recherches (store/connaissance-reglages.ts, 1 à 100). Le magasin les rejuge à l'écriture.
const JOURS = { min: 1, max: 30 };
const GROUPE_SUJETS = 'Réponses aux clientes';
const GROUPE_ACTIONS = 'Actions sur les commandes';
// « Couper » d'une action, permis à l'équipe (un arrêt, jugé par le magasin) : l'effet dit ce qui s'arrête, même une fiche confirmée pas commencée.
const couperAction = {
  equipeBouton: REGLAGES_EQUIPE.couper,
  equipeEffet: 'Plus rien n’est préparé ni fait pour cette action, même une fiche déjà confirmée qui n’a pas commencé. Seul Simon peut la rouvrir.',
};
const ouiNon = (oui: string, non: string) => ({ oui, non });

const SEUL: Entree[] = [
  {
    cle: 'envoi_actif', ancre: 'envois-du-service', section: 'seul', libelle: 'Envois du service', genre: 'interrupteur', equipeVoit: true,
    mots: ouiNon('Ouverts', 'Coupés'),
    phrases: ouiNon('Le service peut envoyer seul ce que ses réglages ouvrent, plus bas : réponses des sujets où il répond seul, actions en Automatique.',
      'Rien ne part sans votre clic : ni réponse du service, ni action automatique. Seul Simon peut les ouvrir.'),
    effets: ouiNon('Les sujets en envoi, hors pause, écrivent réellement aux clientes et à Futurlog ; les actions automatiques peuvent partir.',
      'Plus aucun e-mail ni ticket réel ne part seul ; les actions automatiques attendent un clic.'),
  },
  ...FLUX.flatMap((f): Entree[] => {
    const ancre = ancreSujet(f);
    return [
      {
        cle: `mode_${f}`, ancre, section: 'seul', groupe: GROUPE_SUJETS, libelle: FLUX_EQUIPE[f] ?? f, genre: 'sujet', equipeVoit: true,
        equipeVers: 'ombre', equipeBouton: 'Revenir à l’observation',
        equipeEffet: `Le service ne répondra plus seul ${SUJETS_COMPLEMENT[f] ?? ''} : il observe seulement. Seul Simon peut le remonter.`,
        effets: {
          ombre: 'Ce sujet observe seulement : rien ne part.',
          brouillon: 'Ce sujet prépare des brouillons Gmail pour essai ; rien ne part.',
          envoi: 'Ce sujet répond seul quand les envois du service sont ouverts, la limite des tournées en envoi et le sujet hors pause.',
        },
      },
      {
        cle: `disjoncteur_${f}`, ancre: `${ancre}-pause`, section: 'seul', parent: ancre, libelle: `Pause du sujet ${FLUX_EQUIPE[f] ?? f}`,
        genre: 'pause_sujet', equipeVoit: false, mots: { ouvert: 'En pause', ferme: 'Pas en pause' },
        effets: {
          ouvert: 'Ce sujet n’écrit plus rien dehors jusqu’à sa reprise (disjoncteur ouvert, alerte journalisée).',
          ferme: 'Ce sujet peut de nouveau écrire dehors, selon son mode. Tant que le critère global tient sur ses 3 jours, il se rouvre au contrôle suivant.',
        },
      },
    ];
  }),
  { cle: 'geste_annulation', ancre: 'annulation', section: 'seul', groupe: GROUPE_ACTIONS, libelle: 'Annulation de commande', genre: 'action', equipeVoit: true, equipeVers: 'coupe', ...couperAction },
  { cle: 'geste_adresse', ancre: 'changement-adresse', section: 'seul', groupe: GROUPE_ACTIONS, libelle: 'Changement d’adresse', genre: 'action', equipeVoit: true, equipeVers: 'coupe', ...couperAction },
  { cle: 'geste_renvoi', ancre: 'renvoi', section: 'seul', groupe: GROUPE_ACTIONS, libelle: 'Renvoi d’un produit', genre: 'action', equipeVoit: true, equipeVers: 'coupe', ...couperAction },
  {
    cle: 'renvoi_apres_perte', ancre: 'renvoi-apres-perte', section: 'seul', parent: 'renvoi', libelle: 'Renvoi après une perte', genre: 'perte', equipeVoit: true,
    mots: ouiNon('Ouvert', 'Coupé'),
    phrases: ouiNon('Quand Futurlog confirme la perte d’un colis, un renvoi peut être préparé ; il suit la position du renvoi.',
      'Un colis perdu ne donne lieu à aucun renvoi préparé : seul le renvoi après une erreur de préparation est proposé.'),
    effets: ouiNon('Quand une personne dit que Futurlog confirme la perte, un renvoi gratuit est préparé ; il part selon la position du renvoi (à confirmer ou automatique, dans ses limites).',
      'Plus aucun renvoi n’est préparé après une perte ; les fiches déjà préparées restent à leur place.'),
  },
  { cle: 'geste_tva', ancre: 'numero-tva', section: 'seul', groupe: GROUPE_ACTIONS, libelle: 'Numéro de TVA sur la commande', genre: 'action', equipeVoit: true, equipeVers: 'coupe', ...couperAction },
  // F9-TICKET-RETOUR-1202 (décision 28) : demande de retour du colis à Futurlog pour une annulation trop tardive ; « à confirmer » par défaut.
  { cle: 'geste_retour', ancre: 'demande-retour', section: 'seul', groupe: GROUPE_ACTIONS, libelle: 'Demande de retour du colis à Futurlog', genre: 'action', equipeVoit: true, equipeVers: 'coupe', ...couperAction },
  { cle: 'geste_remboursement', ancre: 'remboursement', section: 'seul', groupe: GROUPE_ACTIONS, libelle: 'Remboursement', genre: 'action', equipeVoit: true, equipeVers: 'coupe', ...couperAction },
  { cle: 'remboursement_perimetre', ancre: 'fiches-remboursees', section: 'seul', parent: 'remboursement', libelle: 'Fiches remboursées par le service', genre: 'perimetre', equipeVoit: true },
  // Une réponse à la cliente, sous la porte du sujet Question produit (pas l'arrêt des actions) : rangée parmi les réponses.
  { cle: 'geste_reponse_base', ancre: 'reponse-base', section: 'seul', groupe: GROUPE_SUJETS, libelle: 'Réponse tirée de ce que le service sait', genre: 'action', equipeVoit: true, equipeVers: 'coupe', ...couperAction },
  // Lot conversation L3 : trois réponses de la conversation, à deux positions (coupé par défaut ; automatique : Simon seul, panneau renforcé, journal).
  // Lues par le magasin (core/gestes-positions.ts deuxPositionsDeValeur) ; depuis le lot L5, la relance et le « Merci » seul aussi par le moteur, la réponse
  // sur une réclamation est lue (lot V4 : T66 n'est plus fermée en dur, seule sa position la retient) ; aucune ne fait partir quoi que ce soit sans les envois du service ouverts.
  {
    cle: 'relance_cliente', ancre: 'relance-de-la-cliente', section: 'seul', groupe: GROUPE_SUJETS, libelle: 'Relance unique de la cliente', genre: 'deux_positions', equipeVoit: true,
    valeurs: ['coupe', 'auto'], mots: { coupe: 'Coupée', auto: 'Automatique' },
    phrases: {
      coupe: 'Le service ne relance jamais une cliente seul : une question restée sans réponse reste à vous.',
      auto: 'Une cliente qui ne répond pas à une question reçoit un seul rappel, après le délai de relance ci-dessous. La relance part seulement si les envois du service, la tournée et le sujet sont ouverts, et son texte validé.',
    },
    effets: {
      coupe: 'Plus aucune relance ne part seule ; une demande en attente d’une réponse de la cliente attend votre décision.',
      auto: 'Le service enverra seul le rappel unique à la cliente, le nombre de jours ouvrés réglé plus bas après une question restée sans réponse. Sans réponse ensuite, la demande se termine ou vous revient, selon « Quand la cliente ne répond pas ». Rien ne part tant que les envois du service, la tournée, le sujet et les échéances ne sont pas ouverts et que le texte n’est pas validé.',
    },
    equipeVers: 'coupe', equipeBouton: REGLAGES_EQUIPE.couper,
    equipeEffet: 'Plus aucune relance de la cliente ne partira seule. Seul Simon peut la rouvrir.',
  },
  {
    cle: 'reponse_reclamation_en_cours', ancre: 'reponse-sur-la-reclamation', section: 'seul', groupe: GROUPE_SUJETS, libelle: 'Réponse sur une réclamation en cours', genre: 'deux_positions',
    equipeVoit: true, valeurs: ['coupe', 'auto'], mots: { coupe: 'Coupée', auto: 'Automatique' },
    phrases: {
      coupe: 'Une cliente qui demande où en est sa réclamation reste à vous : le service ne lui répond pas seul.',
      auto: 'Une cliente qui demande où en est sa réclamation reçoit une seule réponse, sans date, tant que Futurlog n’a pas répondu. Elle part seulement si les envois du service sont ouverts.',
    },
    effets: {
      coupe: 'Plus aucune réponse sur une réclamation ne part seule : ces messages restent à vous.',
      auto: 'Le service répondra seul, une fois par réclamation, à une cliente qui demande où en est sa réclamation Futurlog. Rien ne part tant que les envois du service ne sont pas ouverts et que le texte n’est pas validé.',
    },
    equipeVers: 'coupe', equipeBouton: REGLAGES_EQUIPE.couper,
    equipeEffet: 'Le service ne répondra plus seul sur une réclamation en cours : ces messages resteront à vous. Seul Simon peut la rouvrir.',
  },
  {
    cle: 'cloture_sur_remerciement', ancre: 'merci-seul', section: 'seul', groupe: GROUPE_SUJETS, libelle: 'Un « Merci » seul termine la demande', genre: 'deux_positions', equipeVoit: true,
    valeurs: ['coupe', 'auto'], mots: { coupe: 'Coupé', auto: 'Automatique' },
    phrases: {
      coupe: 'Un remerciement seul arrive chez vous, comme n’importe quel message.',
      auto: 'Un remerciement seul, quand rien n’est en cours, ne reçoit ni réponse ni alerte : la demande se termine.',
    },
    effets: {
      coupe: 'Un remerciement seul revient chez vous, comme avant.',
      auto: 'Un remerciement seul, quand rien n’est en cours, ne recevra pas de réponse ni d’alerte. Rien n’est envoyé à la cliente.',
    },
    equipeVers: 'coupe', equipeBouton: REGLAGES_EQUIPE.couper,
    equipeEffet: 'Un remerciement seul reviendra chez vous. Seul Simon peut rouvrir cette règle.',
  },
  // Lot B (h12/auto-futurlog.md §3) : colis livré pendant une réclamation F1, lu par le passage (jobs/actions.ts, store/suivi-reclamation.ts) ; `lever`
  // est protégé (core/gestes-positions.ts ecritureProtegee) : administration, panneau, journal. Aucun e-mail dans les deux positions.
  {
    cle: 'suivi_reclamation_livre', ancre: 'colis-livre-reclamation', section: 'seul', groupe: GROUPE_SUJETS, libelle: 'Colis livré pendant une réclamation', genre: 'deux_positions',
    equipeVoit: true, valeurs: ['equipe', 'lever'], mots: { equipe: 'La demande vous revient', lever: 'La réclamation se lève seule' },
    phrases: {
      equipe: 'Quand Futurlog montre le colis livré pendant une réclamation, sans réponse de Futurlog à lire, la demande vous revient : à vous de cliquer « Réclamation réglée ».',
      lever: 'Quand Futurlog montre le colis livré pendant une réclamation, sans réponse de Futurlog à lire, le service lève seul la réclamation, sans envoyer d’e-mail. La demande se termine trente jours plus tard.',
    },
    effets: {
      equipe: 'Chaque colis livré pendant une réclamation vous reviendra, une fois par réclamation.',
      lever: 'Le service lèvera seul la réclamation d’un colis livré ; la demande se terminera trente jours plus tard. Aucun e-mail ne part, rien n’est écrit chez Futurlog.',
    },
    equipeVers: 'equipe', equipeBouton: 'La demande me revient',
    equipeEffet: 'Un colis livré pendant une réclamation vous reviendra au lieu d’être levé seul. Seul Simon peut remettre « La réclamation se lève seule ».',
  },
  // Lot V4 (décision D-V4) : le choix de l'IA parmi les modèles validés part seul. Ombre par défaut ; `envoi` : administration, panneau, journal
  // (core/gestes-positions.ts ecritureProtegee) ; revenir à l'ombre : toute l'équipe. Lu par le passage (jobs/passage.ts moteurDuPassage) et par
  // l'exécuteur (jobs/actions.ts, à chaque envoi : couper arrête aussi une ligne déjà planifiée).
  {
    cle: 'moteur_envoi', ancre: 'choix-de-l-ia', section: 'seul', groupe: GROUPE_SUJETS, libelle: LIBELLE_MOTEUR_ENVOI, genre: 'deux_positions', equipeVoit: true,
    valeurs: ['ombre', 'envoi'], mots: { ombre: 'J’observe', envoi: 'Il répond seul' },
    phrases: {
      ombre: 'L’IA choisit parmi vos réponses types, mais le service ne l’envoie jamais : le choix est seulement mesuré contre vos réponses.',
      envoi: 'L’IA choisit parmi vos réponses types validées, et la réponse part seule, sans date promise, après les vérifications du service. Elle part seulement si les envois du service, la tournée et le sujet sont ouverts.',
    },
    effets: {
      ombre: 'Plus aucune réponse choisie par l’IA ne part seule, même une réponse déjà planifiée qui n’est pas partie.',
      envoi: 'Le service enverra seul la réponse type que l’IA choisit (un texte écrit par Brow.X, jamais un texte de l’IA), dans les limites des envois du service. Rien ne part tant que les envois du service, la tournée et le sujet ne sont pas ouverts, que le moteur de conversation est ouvert et que le texte du modèle n’est pas validé.',
    },
    equipeVers: 'ombre', equipeBouton: REGLAGES_EQUIPE.couper,
    equipeEffet: 'Plus aucune réponse choisie par l’IA ne partira seule, même une réponse déjà planifiée. Seul Simon peut la rouvrir.',
  },
  // Lot V4 : les brouillons de la marque (T19 à T22) ne partent jamais seuls tant que leur code n'est pas dans cette liste. Ouvrir un code : administration,
  // panneau, journal ; en retirer un, ou fermer tout : toute l'équipe (store/reglages.ts sensBrouillonsOuverts).
  {
    cle: 'brouillons_ouverts', ancre: 'brouillons-ouverts', section: 'seul', groupe: GROUPE_SUJETS, libelle: LIBELLE_BROUILLONS_OUVERTS, genre: 'brouillons', equipeVoit: true,
    equipeVers: '', equipeBouton: 'Fermer tous les brouillons',
    equipeEffet: 'Plus aucun brouillon de la marque ne partira seul : ils resteront à vous. Seul Simon peut en rouvrir.',
    phrases: {
      '': 'Aucun brouillon de la marque ne part seul : ces réponses restent à vous.',
      '*': 'Les brouillons de la marque dont le code est listé peuvent partir seuls, sous les vérifications du service ; les autres restent à vous.',
    },
    effets: { '*': 'Les brouillons de la marque dont vous listez le code pourront partir seuls : le texte est celui de Brow.X, rien n’est écrit par l’IA. Un code retiré de la liste s’arrête aussitôt, même une réponse déjà planifiée.' },
  },
  {
    cle: 'disjoncteur_gestes', ancre: 'arret-des-actions', section: 'seul', groupe: GROUPE_ACTIONS, libelle: 'Arrêt des actions automatiques', genre: 'arret_actions', equipeVoit: true,
    mots: { ouvert: 'Arrêt posé', ferme: 'Pas d’arrêt' },
    equipeVers: 'ouvert', equipeBouton: 'Arrêter les actions automatiques',
    equipeEffet: 'Annulations, changements d’adresse, renvois et remboursements ne partiront plus seuls : les fiches attendront votre clic. Seul Simon peut lever l’arrêt.',
    effets: {
      ouvert: 'Plus aucune annulation, modification d’adresse, renvoi ni remboursement ne part seul (la réponse tirée de la base a sa propre porte : la pause du sujet Question produit).',
      ferme: 'Les annulations, modifications d’adresse, renvois et remboursements en position automatique peuvent de nouveau partir seuls.',
    },
  },
];

const PREPARE: Entree[] = [
  {
    cle: 'envoi_manuel_actif', ancre: 'vos-envois', section: 'prepare', libelle: REGLAGES_EQUIPE.envois, genre: 'interrupteur', equipeVoit: true,
    mots: ouiNon(REGLAGES_EQUIPE.ouverts, REGLAGES_EQUIPE.coupes), phrases: ouiNon(REGLAGES_EQUIPE.envoisOuvertsPhrase, REGLAGES_EQUIPE.envoisCoupesPhrase),
    equipeVers: 'non', equipeBouton: REGLAGES_EQUIPE.couper, equipeEffet: REGLAGES_EQUIPE.confirmerCouperEnvois,
    effets: ouiNon('Un message écrit par l’équipe dans une demande part réellement à la cliente, à la tournée suivante, quel que soit le mode des sujets.',
      'Plus aucun message écrit dans une demande ne part ; ceux en attente restent en attente.'),
  },
  {
    cle: 'proposition_active', ancre: 'proposer', section: 'prepare', libelle: 'Proposer une réponse', genre: 'interrupteur', equipeVoit: true,
    mots: ouiNon('Ouvert', 'Coupé'),
    phrases: ouiNon('Dans une demande, « Proposer une réponse » écrit un texte que vous relisez. Il ne part que si vous cliquez sur Envoyer.',
      'Le bouton « Proposer une réponse » est grisé. Seul Simon peut l’ouvrir, avec l’accord de Brow.X.'),
    effets: ouiNon('Le service rédige une proposition après l’enquête (jamais envoyée) et « Proposer une réponse » devient utilisable par l’équipe ; chaque proposition appelle Claude avec la clé du projet.',
      'Le service ne rédige plus aucune proposition ; le bouton de l’équipe est grisé.'),
  },
  {
    cle: 'enquete_active', ancre: 'enquete', section: 'prepare', libelle: 'Enquête sur les demandes', genre: 'interrupteur', equipeVoit: true,
    mots: ouiNon('Ouverte', 'Coupée'),
    phrases: ouiNon('Pour une demande hors des cas courants, le service rassemble la commande, le colis et les réclamations, puis ce qui reste à faire.',
      'Le service ne rassemble rien de plus pour les demandes hors des cas courants. Seul Simon peut l’ouvrir.'),
    effets: ouiNon('Le passage enquête les dossiers en exception et appelle Claude avec la clé du projet.', 'Le passage n’enquête plus aucun dossier.'),
  },
  {
    cle: 'lecture_pieces_active', ancre: 'pieces-jointes', section: 'prepare', libelle: 'Lecture des pièces jointes', genre: 'interrupteur', equipeVoit: true,
    mots: ouiNon('Ouverte', 'Coupée'),
    phrases: ouiNon('Le service lit seulement les pièces qu’il a demandées à la cliente, comme des photos. Il ne décide rien : la demande reste à vous. Pour l’instant, aucune pièce n’est encore lue.',
      'Ces messages restent « pièce jointe à regarder ». Seul Simon peut la rouvrir.'),
    equipeVers: 'non', equipeBouton: REGLAGES_EQUIPE.couper, equipeEffet: 'Le service ne lira plus aucune pièce jointe : ces messages resteront à regarder. Seul Simon peut la rouvrir.',
    effets: ouiNon('L’IA lit de nouveau les pièces jointes demandées par les flux et appelle Claude avec la clé du projet.', 'L’IA ne lit plus aucune pièce jointe ; ces messages restent à regarder par l’équipe.'),
  },
  // SPAM-REMONTE-1223 (demande de Brow.X) : les e-mails de clientes tombés dans le Spam reviennent dans la boîte de réception.
  {
    cle: 'spam_remonte', ancre: 'emails-en-spam', section: 'prepare', libelle: 'E-mails de clientes tombés dans le spam', genre: 'interrupteur', equipeVoit: true,
    mots: ouiNon('Ouvert', 'Coupé'),
    phrases: ouiNon('À chaque tournée, le service sort du spam les e-mails de clientes des 14 derniers jours et les traite comme les autres. Il ne touche à rien d’autre dans le spam.',
      'Le service ne regarde plus le spam : un e-mail de cliente qui y tombe n’est pas traité. Seul Simon peut le rouvrir.'),
    equipeVers: 'non', equipeBouton: REGLAGES_EQUIPE.couper, equipeEffet: 'Le service ne regardera plus le spam : un e-mail de cliente qui y tombe restera sans réponse. Seul Simon peut le rouvrir.',
    effets: ouiNon('À la tournée suivante, les e-mails de clientes tombés dans le spam reviennent dans la boîte de réception.', 'Le spam n’est plus ni lu ni modifié.'),
  },
  // REPONSES-EXEMPLE-IA-1219 (Brow.X, 2026-12-19) : les réponses que vous enregistrez servent d'exemples de ton à la réponse préparée, jamais à un envoi seul.
  {
    cle: 'reponses_exemples_ia', ancre: 'reponses-exemples', section: 'prepare', libelle: 'Vos réponses types comme exemples', genre: 'interrupteur', equipeVoit: true,
    mots: ouiNon('Ouvert', 'Coupé'),
    phrases: ouiNon('Pour préparer une réponse, le service s’inspire du ton de trois de vos réponses types au plus, sans leurs noms ni leurs numéros. Il ne copie jamais leurs valeurs. Vous relisez, rien ne part sans votre clic.',
      'Le service prépare ses réponses sans s’inspirer de vos réponses types. Seul Simon peut le rouvrir.'),
    equipeVers: 'non', equipeBouton: REGLAGES_EQUIPE.couper, equipeEffet: 'Le service ne lira plus vos réponses types pour préparer une réponse. Seul Simon peut le rouvrir.',
    effets: ouiNon('Chaque réponse préparée peut recevoir jusqu’à trois de vos réponses types comme exemples de ton, avec la clé du projet.', 'Les réponses préparées n’ont plus aucun exemple de vos réponses types.'),
  },
  {
    cle: 'agent_actif', ancre: 'agent', section: 'prepare', libelle: REGLAGES_EQUIPE.agent, genre: 'interrupteur', equipeVoit: true,
    mots: ouiNon(REGLAGES_EQUIPE.agentOuvert, REGLAGES_EQUIPE.agentCoupe), phrases: ouiNon(REGLAGES_EQUIPE.agentOuvertPhrase, REGLAGES_EQUIPE.agentCoupePhrase),
    equipeVers: 'non', equipeBouton: REGLAGES_EQUIPE.couper, equipeEffet: REGLAGES_EQUIPE.confirmerCouperAgent,
    effets: ouiNon('L’équipe peut poser des questions à l’agent ; chaque question appelle Claude avec la clé du projet, dans ses limites.', 'L’agent ne répond plus à aucune question.'),
  },
  {
    cle: 'alertes_actives', ancre: 'alertes', section: 'prepare', libelle: 'Alertes par e-mail', genre: 'interrupteur', equipeVoit: true,
    mots: ouiNon('Ouvertes', 'Coupées'),
    phrases: ouiNon('Quand quelque chose bloque, un e-mail part aux adresses de l’équipe choisies par Simon.',
      'Les alertes restent dans l’application, aucun e-mail ne part. Seul Simon peut les rouvrir.'),
    equipeVers: 'non', equipeBouton: REGLAGES_EQUIPE.couper, equipeEffet: 'Plus aucune alerte ne partira par e-mail ; elles restent dans l’application. Seul Simon peut les rouvrir.',
    effets: ouiNon('Les alertes partent par e-mail aux destinataires.', 'Les alertes restent en base, aucun e-mail ne part.'),
  },
  {
    cle: 'alertes_destinataires', ancre: 'destinataires', section: 'prepare', parent: 'alertes', libelle: 'Qui les reçoit', genre: 'liste', equipeVoit: true,
    equipeVers: '', equipeBouton: 'Vider la liste', equipeEffet: 'Plus aucune alerte ne partira par e-mail. Seul Simon peut ajouter des adresses.',
    effets: { '': 'Les alertes partent à ces adresses de l’équipe, et à elles seules (vide : aucune alerte ne part).' },
  },
];

const plafond = (cle: string, groupe: string): Entree => ({
  cle, ancre: ANCRES_PLAFONDS[cle]!, section: 'limites', groupe, libelle: LIBELLES_PLAFONDS[cle] ?? LIBELLES_PLAFONDS_BASE[cle] ?? cle,
  genre: CLES_PLAFONDS.includes(cle) ? 'plafond' : 'nombre', equipeVoit: true, bornes: PLAFONDS[cle] ?? PLAFONDS_BASE[cle],
});
const ANCRES_PLAFONDS: Readonly<Record<string, string>> = {
  gestes_max_par_jour: 'annulations-adresses-par-jour', renvois_max_par_jour: 'renvois-par-jour', renvois_valeur_max_jour_centimes: 'valeur-des-renvois-par-jour',
  renvois_max_par_demandeur_90_jours: 'renvois-par-cliente', remboursement_auto_max_centimes: 'montant-par-remboursement',
  remboursement_auto_max_jour_centimes: 'remboursements-par-jour', reponse_base_auto_max_jour: 'reponses-base-seules-par-jour',
  reponse_base_max_par_passage: 'reponses-base-par-tournee', reponse_base_max_par_jour: 'reponses-base-par-jour',
};
const LIMITES: Entree[] = [
  ...['gestes_max_par_jour', 'renvois_max_par_jour', 'renvois_valeur_max_jour_centimes', 'renvois_max_par_demandeur_90_jours'].map((k) => plafond(k, GROUPE_ACTIONS)),
  ...['remboursement_auto_max_centimes', 'remboursement_auto_max_jour_centimes'].map((k) => plafond(k, 'Remboursement')),
  ...['reponse_base_auto_max_jour', 'reponse_base_max_par_passage', 'reponse_base_max_par_jour'].map((k) => plafond(k, 'Réponses tirées de ce que le service sait')),
  {
    cle: 'plafond_envois_passage', ancre: 'envois-par-tournee', section: 'limites', groupe: 'Envois, agent et dépense', libelle: 'Envois par tournée', genre: 'nombre',
    equipeVoit: true, bornes: { min: 1, max: 9999 }, unite: 'au plus', phrases: { '*': 'Au-delà, les réponses suivantes attendent la tournée d’après.' },
  },
  {
    cle: 'agent_questions_jour', ancre: 'questions-a-l-agent', section: 'limites', groupe: 'Envois, agent et dépense', libelle: 'Questions à l’agent', genre: 'nombre',
    equipeVoit: true, bornes: { min: 1, max: QUESTIONS_JOUR_MAX }, unite: 'par personne et par jour', phrases: { '*': 'Au-delà, l’agent ne répond plus avant le lendemain.' },
  },
  {
    // Volume de texte et dépense : réservés à Simon (revue de la page, l'équipe n'y agit pas et ne les lit pas pour décider).
    cle: 'agent_jetons_jour', ancre: 'volume-de-l-agent', section: 'limites', groupe: 'Envois, agent et dépense', libelle: 'Volume de texte de l’agent par jour', genre: 'nombre',
    equipeVoit: false, bornes: { min: 1, max: JETONS_JOUR_MAX }, phrases: { '*': 'Toute l’équipe compte ensemble ; au-delà, l’agent ne répond plus avant le lendemain.' },
  },
  {
    cle: 'plafond_cout_mensuel_usd', ancre: 'depense-ia', section: 'limites', groupe: 'Envois, agent et dépense', libelle: 'Dépense du mois pour l’IA', genre: 'lecture',
    // Lecteurs du plafond (store/appels-ia.ts lireCouts) : le moteur de conversation s'arrête une fois atteint (jobs/ombre-humain.ts), la recherche sur
    // internet ne tourne que sous un plafond fixé et non atteint (jobs/connaissance-recherche.ts), la réponse tirée de la base ne part seule que sous un
    // plafond fixé et non atteint (core/gestes.ts effetReel). L'agent, « Proposer une réponse », l'enquête et la lecture des pièces ne le lisent pas.
    equipeVoit: false, hors: true,
    phrases: {
      aucun: 'La recherche sur internet ne tourne pas et aucune réponse tirée de ce que le service sait ne part seule. Les autres appels à l’IA ne la lisent pas.',
      '*': 'Une fois atteinte, jusqu’au mois suivant : le moteur de conversation s’arrête, la recherche sur internet aussi, et aucune réponse tirée de ce que le service sait ne part seule. L’agent, « Proposer une réponse », l’enquête et la lecture des pièces ne la lisent pas.',
    },
  },
];

const TEXTES: Entree[] = [
  { cle: 'relance_delai_jours_ouvres', ancre: 'relance', section: 'textes', libelle: REGLAGES_EQUIPE.relance, genre: 'nombre', equipeVoit: true, bornes: JOURS },
  {
    cle: 'delai_relance_futurlog_jours', ancre: 'relances-futurlog-delai', section: 'textes', libelle: LIBELLES_RELANCE_FUTURLOG.delai_relance_futurlog_jours!, genre: 'nombre', equipeVoit: true,
    bornes: { min: 1, max: 30 }, unite: ['jour', 'jours'], phrases: { '*': 'Sans nouvelle de Futurlog sur une demande depuis ce délai, le service le relance, y compris pour vos propres messages. Jamais le samedi, ni quand Futurlog attend votre réponse.' },
  },
  {
    cle: 'cloture_apres_relance_jours_ouvres', ancre: 'fin-de-l-attente', section: 'textes', libelle: 'Fin de l’attente après la relance', genre: 'nombre', equipeVoit: true, bornes: JOURS,
    phrases: { '*': 'Après la relance, la demande attend encore ce délai ; ensuite, la règle juste dessous s’applique. Aucun message ne part à cause de ce délai.' },
  },
  {
    cle: 'fin_attente_sans_reponse', ancre: 'sans-reponse', section: 'textes', libelle: 'Quand la cliente ne répond pas', genre: 'deux_positions', equipeVoit: true,
    valeurs: ['equipe', 'clore'], mots: { clore: 'La demande se termine', equipe: 'La demande vous revient' },
    phrases: {
      clore: 'Après la relance et le délai ci-dessus sans réponse, la demande se termine seule, sans autre message.',
      equipe: 'Après la relance et le délai ci-dessus sans réponse, la demande vous revient.',
    },
    effets: {
      clore: 'Une demande dont la cliente n’a pas répondu à la relance se terminera seule, sans que vous la regardiez. Rien n’est envoyé à la cliente.',
      equipe: 'Une demande dont la cliente n’a pas répondu à la relance vous reviendra pour décision.',
    },
    equipeVers: 'equipe', equipeBouton: 'La demande me revient',
    equipeEffet: 'Une demande restée sans réponse après la relance vous reviendra au lieu de se terminer seule. Seul Simon peut remettre « La demande se termine ».',
  },
  // TRADUCTION-1215 (Simon, 2026-12-15) : réponse type et réponse proposée posées dans la langue de la cliente ; rien ne part sans votre clic.
  {
    cle: 'reponses_langue_cliente', ancre: 'langue-de-la-cliente', section: 'textes', libelle: 'Répondre dans la langue de la cliente', genre: 'deux_positions', equipeVoit: true,
    valeurs: ['non', 'oui'], mots: { non: 'En français', oui: 'Dans sa langue' },
    phrases: {
      non: 'Les réponses types et les réponses proposées sont posées en français. Le bouton « Traduire » reste là.',
      oui: 'Quand la cliente écrit dans une autre langue, la réponse type ou proposée est traduite dans le champ. Vous la relisez avant d’envoyer.',
    },
    effets: {
      non: 'Les réponses seront posées en français.',
      oui: 'Les réponses types et proposées seront traduites dans la langue de la cliente, dans le champ. Rien ne part sans votre clic.',
    },
    equipeVers: 'non', equipeBouton: 'Répondre en français', equipeEffet: 'Les réponses seront posées en français. Seul Simon peut remettre la traduction automatique.',
  },
  // LANGUE-CLIENTE-1230 (Simon, 2026-12-30) : réponses que le service envoie seul, traduites juste avant l'envoi. Coupé par défaut.
  {
    cle: 'envoi_langue_cliente', ancre: 'envoi-langue-de-la-cliente', section: 'textes', libelle: 'Réponses automatiques dans la langue de la cliente', genre: 'deux_positions', equipeVoit: true,
    valeurs: ['non', 'oui'], mots: { non: 'En français', oui: 'Dans sa langue' },
    phrases: {
      non: 'Les réponses que le service envoie seul partent en français, même à une cliente qui écrit dans une autre langue.',
      oui: 'Une cliente qui écrit en anglais, en espagnol, en italien ou en allemand reçoit la réponse automatique dans sa langue. En cas de doute sur la traduction, elle part en français.',
    },
    effets: {
      non: 'Les réponses automatiques partiront en français.',
      oui: 'Les réponses automatiques seront traduites par l’IA et partiront sans relecture. Les documents joints et les réponses que vous validez restent en français.',
    },
    equipeVers: 'non', equipeBouton: 'Répondre en français', equipeEffet: 'Les réponses automatiques partiront en français. Seul Simon peut remettre la traduction.',
  },
  // FACTURES-1219 (Brow.X, 2026-12-19) : « un mode simple comme eux et un mode pro avec un bouton on off et au début on fait simple ».
  {
    cle: 'factures_mode', ancre: 'factures-mode', section: 'textes', libelle: 'Factures', genre: 'deux_positions', equipeVoit: true,
    valeurs: ['simple', 'pro'], mots: { simple: 'Mode simple', pro: 'Mode pro' },
    phrases: {
      simple: 'Comme Simple Invoice : vous corrigez la facture (nom, société, adresse, n° de TVA) et elle garde le numéro de la commande.',
      pro: 'Règle comptable : une facture corrigée devient une facture rectificative (n° de commande suivi de -R1) qui remplace l’originale ; un remboursement donne un avoir.',
    },
    effets: {
      simple: 'Une facture corrigée gardera le numéro de la commande, comme Simple Invoice.',
      pro: 'Une facture corrigée deviendra une facture rectificative qui remplace l’originale.',
    },
    equipeVers: 'simple', equipeBouton: 'Revenir au mode simple', equipeEffet: 'Une facture corrigée gardera le numéro de la commande. Seul Simon peut remettre le mode pro.',
  },
];

const interrupteurAdmin = (cle: string, ancre: string, groupe: string, libelle: string, effets: { oui: string; non: string }): Entree => ({
  cle, ancre, section: 'administration', groupe, libelle, genre: 'interrupteur', equipeVoit: false, mots: ouiNon('Ouvert', 'Coupé'), effets,
});
const ANCRES_PREUVES: Readonly<Record<string, string>> = {
  preuve_ordercancel_sans_remboursement: 'preuve-annulation', preuve_ordercreate_jeton: 'preuve-renvoi', preuve_orderupdate_tva: 'preuve-tva', preuve_refundcreate: 'preuve-remboursement',
};
const GROUPE_FUTURLOG = 'Réponses de Futurlog';
const GROUPE_MARKETING = 'Marketing';
const ADMINISTRATION: Entree[] = [
  { cle: 'mode_cron', ancre: 'limite-des-tournees', section: 'administration', groupe: 'Tournées et modèle', libelle: 'Limite de toutes les tournées (mode du passage planifié)', genre: 'choix', equipeVoit: false,
    effets: {
      ombre: 'Les prochains passages (planifiés, lancés à la main, relances d’un fil, campagnes) ne vont pas au-delà de l’ombre.',
      brouillon: 'Les prochains passages écrivent au plus des brouillons Gmail.',
      envoi: 'Les sujets autorisés écrivent réellement, si les envois du service, leur mode et leur disjoncteur le permettent.',
    } },
  { cle: 'agent_modele', ancre: 'modele-de-l-agent', section: 'administration', groupe: 'Tournées et modèle', libelle: 'Modèle de l’agent', genre: 'choix', equipeVoit: false,
    effets: { '*': 'Les prochaines questions utilisent ce modèle (coût et qualité changent).' } },
  interrupteurAdmin('sous_categorie_active', 'rangement-autre', 'Tournées et modèle', LIBELLE_SOUS_CATEGORIE,
    ouiNon('Le passage range les messages « Autre » par sujet (20 au plus) et appelle Claude avec la clé du projet.', 'Les messages « Autre » ne sont plus rangés par sujet.')),
  { cle: 'ombre_fils_par_passage', ancre: 'conversations-rejouees', section: 'administration', groupe: 'Mesure', libelle: LIBELLE_OMBRE_FILS, genre: 'nombre', equipeVoit: false,
    bornes: { min: OMBRE_FILS_MIN, max: OMBRE_FILS_MAX }, unite: ['conversation', 'conversations'],
    phrases: { '*': `Valeur habituelle : ${OMBRE_FILS_DEPART}. Après un changement de règles, la monter (jusqu’à ${OMBRE_FILS_MAX}) pour tout rejouer, puis la remettre à ${OMBRE_FILS_DEPART}. Chaque conversation coûte environ ${SIMULATIONS_PAR_FIL} appels d’IA.` } },
  interrupteurAdmin('moteur_actif', 'moteur-de-conversation', 'Mesure', 'Moteur de conversation',
    ouiNon('Le moteur de conversation tourne dans le passage (appels d’IA avec la clé du projet).', 'Le moteur de conversation ne tourne plus.')),
  // Moteur partout (Simon, 2026-11-23) : demandes que le routeur laissait à l'équipe et que le moteur regarde aussi, en ombre. Aucune (défaut) ou toutes ;
  // en ajouter : administration ; tout retirer : arrêt. Un choix fait ainsi ne part jamais seul (mesure d'abord).
  { cle: 'moteur_levees', ancre: 'moteur-partout', section: 'administration', groupe: 'Mesure', libelle: 'Moteur sur les demandes laissées à l’équipe', genre: 'choix', equipeVoit: false,
    effets: {
      '': 'Le moteur ne regarde que les demandes sans sujet connu, comme avant.',
      '*': 'Le moteur regarde aussi, en ombre, des demandes que les règles laissaient à l’équipe (un mot d’un autre sujet, un mot hors liste, un n° introuvable, une pièce jointe sans enjeu). Rien ne part seul : la mesure d’abord.',
    } },
  // Voie C (Simon, 2026-11-23, core/redaction-reglages.ts) : la rédaction d'une réponse par l'IA, en ombre seulement (absente = active) ; elle ne regarde que
  // les demandes que le moteur n'a pas su traiter. L'envoi suit `redaction_envoi` (REDACTION-ENVOI-1220, ouvert au lancement).
  interrupteurAdmin('redaction_ombre_active', 'redaction-en-essai', 'Mesure', 'Réponses rédigées par le service (essai)',
    ouiNon('Quand aucune réponse type ne convient, l’IA écrit en essai un modèle de réponse ; le service le vérifie et l’enregistre dans « Appris par le service ». Rien ne part.', 'Le service n’écrit plus de modèle de réponse en essai.')),
  {
    cle: 'redaction_envoi', ancre: 'redaction-envoi', section: 'administration', groupe: 'Mesure', libelle: 'Envoi des réponses rédigées par le service',
    genre: 'deux_positions', equipeVoit: false, valeurs: ['ombre', 'envoi'], mots: { ombre: 'J’observe', envoi: 'Il répond seul' },
    phrases: {
      ombre: 'Les modèles de réponse écrits par le service sont seulement mesurés contre vos réponses ; aucun ne part.',
      envoi: 'Quand aucune réponse type ne convient, l’IA écrit la réponse ; une fois vérifiée, elle part seule.',
    },
    effets: { ombre: 'Plus aucun modèle écrit par le service ne partira seul.', envoi: 'Les réponses écrites par l’IA et vérifiées partiront seules, sans date promise ni geste d’argent.' },
  },
  { cle: 'redaction_max_jour', ancre: 'redactions-par-jour', section: 'administration', groupe: 'Mesure', libelle: 'Réponses rédigées en essai par jour', genre: 'nombre', equipeVoit: false,
    bornes: { min: 1, max: 10000 }, unite: 'au plus', phrases: { '*': 'Au-delà, le service n’écrit plus de modèle avant le lendemain.' } },
  // REDACTION-ENVOI-1220 : plafond propre des réponses rédigées qui partent seules (absent : 20).
  { cle: 'redaction_envoi_max_jour', ancre: 'redactions-envoyees-par-jour', section: 'administration', groupe: 'Mesure', libelle: 'Réponses rédigées envoyées seules par jour', genre: 'nombre', equipeVoit: false,
    bornes: { min: 1, max: 100 }, unite: 'au plus', phrases: { '*': 'Au-delà, les demandes suivantes restent à l’équipe jusqu’au lendemain.' } },
  interrupteurAdmin('modeles_appris_actifs', 'modeles-appris-choisis', 'Mesure', 'Modèles appris proposés au service (essai)',
    ouiNon('Les modèles de « Appris par le service » sont essayés en observation comme les autres réponses types. Rien ne part.', 'Aucun modèle appris n’est plus essayé ; ils restent dans « Appris par le service ».')),
  { cle: 'modeles_appris_max', ancre: 'modeles-appris-par-sujet', section: 'administration', groupe: 'Mesure', libelle: 'Modèles appris par sujet', genre: 'nombre', equipeVoit: false,
    bornes: { min: 1, max: 20 }, unite: 'au plus', phrases: { '*': 'Au-delà, le service n’apprend plus de nouveau modèle pour ce sujet ; il renforce ceux qui existent.' } },
  // Recours en dernier ressort (lot 1, 2026-11-23, core/recours-reglages.ts) : quand ni les règles ni le moteur ne traitent une demande, l'IA choisit en essai un
  // modèle, deux modèles fusionnés, une action préparée ou l'équipe, avec une raison (absent = actif). L'envoi (`recours_envoi`) n'a aucun effet dans ce lot (REGLAGES_SANS_EFFET).
  interrupteurAdmin('recours_actif', 'recours-en-essai', 'Mesure', 'Dernier recours de l’IA (essai)',
    ouiNon('Quand les règles et le choix de l’IA laissent une demande à l’équipe, l’IA propose en essai une réponse type, une action préparée ou l’équipe avec sa raison. Rien ne part.', 'Les demandes laissées par les règles vont à l’équipe, comme avant.')),
  {
    cle: 'recours_envoi', ancre: 'recours-envoi', section: 'administration', groupe: 'Mesure', libelle: 'Envoi des réponses du dernier recours',
    genre: 'deux_positions', equipeVoit: false, valeurs: ['ombre', 'envoi'], mots: { ombre: 'J’observe', envoi: 'Il répond seul' },
    phrases: {
      ombre: 'Les choix du dernier recours sont seulement mesurés contre vos réponses ; aucune ne part.',
      envoi: 'Une réponse type choisie par le dernier recours partirait seule, après la mesure.',
    },
    effets: { ombre: 'Plus aucune réponse du dernier recours ne partira seule.', envoi: 'Les réponses types choisies par le dernier recours pourront partir seules, sans date promise ni geste d’argent.' },
  },
  { cle: 'recours_max_jour', ancre: 'recours-par-jour', section: 'administration', groupe: 'Mesure', libelle: 'Appels du dernier recours par jour', genre: 'nombre', equipeVoit: false,
    bornes: { min: 1, max: 10000 }, unite: 'au plus', phrases: { '*': 'Au-delà, les demandes vont à l’équipe sans appel avant le lendemain.' } },
  { cle: 'recours_motifs', ancre: 'recours-motifs', section: 'administration', groupe: 'Mesure', libelle: 'Demandes regardées par le dernier recours', genre: 'choix', equipeVoit: false,
    effets: {
      '': 'Le dernier recours regarde toutes les demandes laissées à l’équipe, sauf celles qui restent toujours à l’équipe (santé, message automatique, consigne).',
      '*': 'Le dernier recours ne regarde que les motifs listés.',
    } },
  // Lot suites (Simon, 2026-11-23, core/suite.ts) : les messages suivants d'une conversation (après un e-mail du service), lus par le service en essai (absent =
  // actif). L'envoi (`suite_envoi`) reste fermé par défaut ; `envoi` : administration, panneau. L'interrupteur d'un sujet (écran des flux) coupe aussi ses suites.
  interrupteurAdmin('suite_active', 'messages-suivants', 'Mesure', 'Réponses aux messages suivants (essai)',
    ouiNon('Quand une cliente répond après un e-mail du service, le service lit son message (merci, réponse attendue, relance, nouvelle demande) et prépare la suite en essai. Rien ne part.', 'Les messages suivants vont à l’équipe, comme avant.')),
  // Actions A (2026-11-23, core/futurlog-constat.ts) : lecture de la réponse de Futurlog aux tickets F1 et F3 (colis perdu, retrouvé, livré avec preuve…), en essai
  // (absent = actif). Aucun envoi derrière : la réponse reste à lire par l'équipe.
  interrupteurAdmin('constat_futurlog_actif', 'reponse-futurlog-lue', 'Mesure', 'Lecture des réponses de Futurlog (essai)',
    ouiNon('Quand Futurlog répond à une réclamation de colis, le service reconnaît sa réponse (colis perdu, retrouvé, livré avec preuve, renvoyé, adresse à corriger, documents demandés, enquête en cours) et la compte en essai. Rien ne part ; vous lisez toujours la réponse.', 'Les réponses de Futurlog ne sont plus reconnues ; vous les lisez comme avant.')),
  {
    cle: 'suite_envoi', ancre: 'messages-suivants-envoi', section: 'administration', groupe: 'Mesure', libelle: 'Envoi des réponses aux messages suivants',
    genre: 'deux_positions', equipeVoit: false, valeurs: ['ombre', 'envoi'], mots: { ombre: 'J’observe', envoi: 'Il répond seul' },
    phrases: {
      ombre: 'Les réponses aux messages suivants sont seulement mesurées contre vos réponses ; aucune ne part.',
      envoi: 'La réponse préparée pour un message suivant partirait seule, si le sujet est en envoi et les envois du service ouverts.',
    },
    effets: { ombre: 'Plus aucune réponse à un message suivant ne partira seule.', envoi: 'Les réponses aux messages suivants pourront partir seules : jamais deux fois le même modèle, jamais deux réponses au même message.' },
  },
  { cle: 'suite_tours_max', ancre: 'messages-suivants-plafond', section: 'administration', groupe: 'Mesure', libelle: 'Réponses du service par conversation', genre: 'nombre', equipeVoit: false,
    bornes: { min: 1, max: 20 }, unite: 'au plus', phrases: { '*': 'Au-delà, une relance sans élément nouveau revient à l’équipe. Une nouvelle demande, avec un autre modèle, continue.' } },
  interrupteurAdmin('suite_levee_moteur', 'messages-suivants-moteur', 'Mesure', 'Choix de l’IA sur les messages suivants (essai)',
    ouiNon('Le choix de l’IA regarde aussi, en essai, une nouvelle demande ou une relance reçue après un e-mail du service.', 'Le choix de l’IA ne regarde que le premier message, comme avant.')),
  interrupteurAdmin('suite_levee_redaction', 'messages-suivants-redaction', 'Mesure', 'Réponses rédigées sur les messages suivants (essai)',
    ouiNon('Le service rédige aussi, en essai, un modèle pour une nouvelle demande reçue après un e-mail du service.', 'Le service ne rédige que pour le premier message, comme avant.')),
  interrupteurAdmin('suite_fusion_active', 'deux-demandes-un-message', 'Mesure', 'Deux demandes dans un message : une seule réponse (essai)',
    ouiNon('Un message qui contient deux demandes, chacune avec sa réponse type, reçoit en essai un seul e-mail qui répond aux deux. Rien ne part.', 'Un message qui contient deux demandes va à l’équipe, comme avant.')),
  interrupteurAdmin('echeances_actives', 'relances-jouees', 'Mesure', LIBELLE_ECHEANCES,
    ouiNon('Les échéances des conversations sont jouées à chaque passage, sans aucun envoi.', 'Les échéances ne sont plus jouées.')),
  interrupteurAdmin('connaissance_fiches_actives', 'fiches-produits', 'Base et valeurs', LIBELLES_CONNAISSANCE.connaissance_fiches_actives ?? 'Fiches produits',
    ouiNon('Le service relit les fiches produits de Shopify pour la base.', 'Les fiches produits ne sont plus relues.')),
  interrupteurAdmin('connaissance_recherche_active', 'recherche-internet', 'Base et valeurs', LIBELLES_CONNAISSANCE.connaissance_recherche_active ?? 'Recherche sur internet',
    ouiNon('Le service fait ses recherches sur internet pour la base (appels d’IA avec la clé du projet).', 'Plus aucune recherche sur internet.')),
  { cle: 'connaissance_recherches_par_execution', ancre: 'recherches-par-execution', section: 'administration', groupe: 'Base et valeurs',
    libelle: LIBELLES_CONNAISSANCE.connaissance_recherches_par_execution ?? 'Recherches par exécution', genre: 'nombre', equipeVoit: false, bornes: { min: 1, max: 100 }, unite: 'par exécution' },
  interrupteurAdmin('connaissance_ombre_active', 'essai-de-la-base', 'Base et valeurs', LIBELLES_CONNAISSANCE.connaissance_ombre_active ?? 'Essai de la base',
    ouiNon('Les réponses tirées de la base sont rédigées en ombre pour mesure, jamais envoyées.', 'Plus aucune réponse tirée de la base n’est rédigée en ombre.')),
  interrupteurAdmin('connaissance_boite_active', 'reponses-passees', 'Base et valeurs', LIBELLES_CONNAISSANCE.connaissance_boite_active ?? 'Réponses passées de l’équipe',
    ouiNon('Simon peut lancer, sur son poste, la relecture des réponses de l’équipe dans Gmail : les informations trouvées arrivent « À vérifier », sans IA. Rien ne se lance seul.',
      'Les réponses de l’équipe dans Gmail ne sont plus relues.')),
  interrupteurAdmin('valeurs_relecture_active', 'relecture-des-valeurs', 'Base et valeurs', LIBELLE_RELECTURE_VALEURS,
    ouiNon('Les pages du site d’où viennent les valeurs proposées sont relues chaque jour ouvré.', 'Les sources ne sont plus relues.')),
  interrupteurAdmin('juge_actif', 'juge-de-l-ombre', 'Mesure', LIBELLE_JUGE,
    ouiNon('Le juge compare chaque simulation à la réponse de l’équipe, à chaque passage planifié (appels d’IA avec la clé du projet, sous le plafond du mois).', 'Le juge ne tourne plus.')),
  // Simon, 2026-11-22 (« pas de validation humaine, les parcours autonomes sont confirmés ») : deux réglages des parcours, ouverts par défaut (clé absente).
  {
    cle: 'suite_pieces_sans_validation', ancre: 'suite-des-pieces', section: 'administration', groupe: 'Tournées et modèle', libelle: 'Suite après des pièces lues conformes',
    genre: 'deux_positions', equipeVoit: false, valeurs: ['non', 'oui'], mots: { non: 'Fiche de l’équipe', oui: 'Automatique' },
    phrases: {
      non: 'Quand les photos ou les pièces demandées arrivent et sont lues conformes, une fiche de validation vient à l’équipe.',
      oui: 'Quand les photos ou les pièces demandées arrivent et sont lues conformes, la suite du parcours se fait sans fiche de validation.',
    },
    effets: { non: 'Chaque suite après des pièces reçues attendra une fiche de l’équipe.', oui: 'La suite après des pièces lues conformes se fera sans fiche de validation.' },
  },
  {
    cle: 'validation_textes_requise', ancre: 'validation-des-textes', section: 'administration', groupe: 'Tournées et modèle', libelle: 'Validation des textes avant envoi',
    genre: 'deux_positions', equipeVoit: false, valeurs: ['non', 'oui'], mots: { non: 'Non exigée', oui: 'Exigée' },
    phrases: {
      non: 'Un texte écrit dans le dossier de la marque ou une version active compte comme validé : Brow.X le personnalise plus tard.',
      oui: 'Seul un texte dont la version active a été validée par une personne peut partir.',
    },
    effets: { non: 'Les textes du dossier de la marque pourront partir sans validation.', oui: 'Seuls les textes validés par une personne pourront partir.' },
  },
  interrupteurAdmin('portail_futurlog_actif', 'portail-myfuturlog', GROUPE_FUTURLOG, LIBELLE_PORTAIL_FUTURLOG,
    ouiNon('À chaque passage, le service se connecte au portail MyFuturLog et relève l’état des tickets (statut, date, dernière réponse), sans rien décider ni envoyer.', 'Le portail n’est plus lu : seuls les e-mails de Futurlog disent qu’il a répondu.')),
  // Relances des réclamations Futurlog (décision de Brow.X du 2026-11-30, core/relance-futurlog.ts) : ouvertes par défaut (décision du client), délai et plafond ;
  // administration seule dans les deux sens. Rien ne part tant que les envois du service et le sujet ne sont pas en envoi : la relance est seulement simulée.
  interrupteurAdmin('relance_futurlog_active', 'relances-futurlog', GROUPE_FUTURLOG, LIBELLES_RELANCE_FUTURLOG.relance_futurlog_active!,
    ouiNon('Tant que Futurlog n’a rien écrit de nouveau sur une demande en cours, le service le relance à intervalle régulier.', 'Le service ne relance plus Futurlog ; les réclamations attendent, avec leur ancienneté.')),
  { cle: 'relance_futurlog_max', ancre: 'relances-futurlog-plafond', section: 'administration', groupe: GROUPE_FUTURLOG, libelle: LIBELLES_RELANCE_FUTURLOG.relance_futurlog_max!, genre: 'nombre', equipeVoit: false,
    bornes: { min: 1, max: 30 }, unite: 'au plus', phrases: { '*': 'Après ce nombre de relances sans réponse, le service s’arrête et la réclamation vous revient.' } },
  // Commandes payées non expédiées (COMMANDES-NON-EXPEDIEES-1219, core/commandes-non-expediees.ts) : une lecture Shopify et une liste Futurlog par passage, aucun envoi ;
  // le ticket part au clic d'une personne. Couper : toute l'équipe ; rouvrir et régler le délai : administration.
  interrupteurAdmin('commandes_non_expediees_actives', 'commandes-non-expediees', 'Commandes non expédiées', LIBELLES_NON_EXPEDIEES.commandes_non_expediees_actives!,
    ouiNon('À chaque passage, le service relève les commandes payées que Futurlog n’a pas expédiées dans le délai. Il ne crée aucun ticket seul.', 'Le service ne relève plus les commandes non expédiées.')),
  { cle: 'commandes_non_expediees_jours', ancre: 'commandes-non-expediees-delai', section: 'administration', groupe: 'Commandes non expédiées', libelle: LIBELLES_NON_EXPEDIEES.commandes_non_expediees_jours!, genre: 'nombre', equipeVoit: false,
    bornes: { min: 1, max: 10 }, unite: ['jour', 'jours'], phrases: { '*': 'Jours ouvrés après la commande au bout desquels une commande payée, non expédiée, apparaît dans la liste. Valeur demandée par Brow.X : 2.' } },
  // Lot A2 (h12/auto-futurlog.md §3) : lecture des e-mails Futurlog, phrases relevées sur de vrais e-mails ; vides en production. Lues par le passage
  // (store/enquetes.ts lireReglagesFuturlog). Administration dans les deux sens, panneau ; journal : un nombre de phrases.
  ...([
    ['formules_futurlog_recue', 'formules-futurlog-recue', 'Phrases d’un accusé de réception'],
    ['formules_futurlog_resolue', 'formules-futurlog-resolue', 'Phrases d’une réclamation résolue'],
    // Lot V3a (D-V3a) : phrases d'un constat lu ; cherchées seulement au-dessus de la fin de la dernière réponse, sur le ticket qui les porte.
    ['formules_futurlog_erreur_reconnue', 'formules-futurlog-erreur-reconnue', 'Phrases « Futurlog reconnaît l’erreur de préparation »'],
    ['formules_futurlog_adresse_modifiee', 'formules-futurlog-adresse-modifiee', 'Phrases « Futurlog a modifié l’adresse »'],
  ] as const).map(([cle, ancre, libelle]): Entree => ({
    cle, ancre, section: 'administration', groupe: GROUPE_FUTURLOG, libelle, genre: 'phrases', equipeVoit: false,
    phrases: {
      '': cle === 'formules_futurlog_erreur_reconnue' || cle === 'formules_futurlog_adresse_modifiee'
        ? 'Vide : le service ne lit aucun constat dans les réponses de Futurlog, elles vont à l’équipe.'
        : 'Vide : chaque réponse de Futurlog va à l’équipe, à lire.',
      '*': cle === 'formules_futurlog_recue'
        ? 'Un e-mail de Futurlog qui contient une de ces phrases (et aucune d’une autre liste) est noté reçu, sans rien demander à l’équipe.'
        : cle === 'formules_futurlog_erreur_reconnue'
          ? 'Un e-mail de Futurlog sur une erreur de préparation, avec une de ces phrases au-dessus de la fin de la dernière réponse, vaut « Futurlog reconnaît l’erreur ». Sans effet tant que « Constat lu dans les réponses de Futurlog » est coupé.'
          : cle === 'formules_futurlog_adresse_modifiee'
            ? 'Un e-mail de Futurlog sur un changement d’adresse, avec une de ces phrases au-dessus de la fin de la dernière réponse, vaut « Futurlog a fait le changement ». Sans effet tant que « Constat lu dans les réponses de Futurlog » est coupé.'
            : 'Un e-mail de Futurlog qui contient une de ces phrases (et aucune d’une autre liste) lève la réclamation ; il reste à lire par l’équipe, et la demande se ferme 30 jours plus tard.',
    },
    effets: { '*': cle === 'formules_futurlog_recue'
      ? 'Les e-mails de Futurlog qui contiennent ces phrases ne viendront plus à l’équipe : ils seront notés reçus.'
      : cle === 'formules_futurlog_erreur_reconnue'
        ? 'Quand « Constat lu dans les réponses de Futurlog » sera ouvert, ces phrases feront préparer seul le renvoi de l’article réclamé, sans que l’équipe lise la réponse.'
        : cle === 'formules_futurlog_adresse_modifiee'
          ? 'Quand « Constat lu dans les réponses de Futurlog » sera ouvert, ces phrases feront écrire à la cliente que son adresse est changée, sans que l’équipe lise la réponse.'
          : 'Les e-mails de Futurlog qui contiennent ces phrases lèveront seuls la réclamation, sans e-mail à la cliente ; la demande se fermera 30 jours après l’e-mail.' },
  })),
  {
    cle: 'futurlog_separateur_historique', ancre: 'separateur-futurlog', section: 'administration', groupe: GROUPE_FUTURLOG, libelle: 'Fin de la dernière réponse de Futurlog',
    genre: 'phrases', equipeVoit: false,
    phrases: {
      '': 'Vide : les phrases sont cherchées dans tout l’e-mail, sauf pour les réclamations qui recopient un texte de la cliente (erreur de préparation, adresse), qui restent à l’équipe. « Futurlog reconnaît l’erreur » et « Futurlog a modifié l’adresse » ne sont jamais lus.',
      '*': 'Les phrases ne sont cherchées qu’au-dessus de cette ligne (la dernière réponse de Futurlog) ; absente de l’e-mail, rien n’est lu.',
    },
    effets: { '*': 'À poser seulement après avoir vérifié sur de vrais e-mails que le texte au-dessus ne recopie jamais la réclamation. Les phrases seront alors lues aussi pour les erreurs de préparation et les changements d’adresse, et le constat lu de Futurlog devient possible.' },
  },
  // Lot V3a (décision D-V3a) : lu au rattachement du mail (store/enquetes.ts) et par traiterGestes (store/constats-lus.ts) ; n'entre pas dans l'empreinte (aucune route
  // ne change). Administration dans les deux sens, panneau, journal (core/gestes-positions.ts ecritureProtegee). Coupé par défaut ; sans effet si les phrases ou la fin
  // de la dernière réponse sont vides, ou si le service est en ombre.
  {
    cle: 'constat_lu_futurlog', ancre: 'constat-lu-futurlog', section: 'administration', groupe: GROUPE_FUTURLOG, libelle: LIBELLE_CONSTAT_LU,
    genre: 'interrupteur', equipeVoit: false, mots: ouiNon('Ouvert', 'Coupé'),
    phrases: ouiNon('Quand Futurlog écrit l’une des phrases relevées, le service fait le constat à votre place : renvoi préparé après une erreur reconnue, réponse à la cliente après une adresse modifiée. Sans effet si les phrases ou la fin de la dernière réponse sont vides.',
      'Les réponses de Futurlog restent à lire par l’équipe, qui fait le constat elle-même.'),
    effets: ouiNon('Le service fera seul le constat quand Futurlog écrit l’une des phrases relevées : renvoi préparé (créé ensuite selon la position du renvoi et ses plafonds, à vos frais) ou réponse à la cliente après le changement d’adresse. Ces réponses de Futurlog ne viendront plus à l’équipe. Sans effet en ombre, ni si les phrases ou la fin de la dernière réponse sont vides.',
      'Le service ne fera plus aucun constat : les réponses de Futurlog reviennent à l’équipe.'),
  },
  // Lot R10b (décision D-R10b) : lu par le passage (jobs/entree.ts commandeLue) ; entre dans l'empreinte de configuration. Administration dans les deux sens,
  // panneau, journal (core/gestes-positions.ts ecritureProtegee). Coupé par défaut : la question 19 est ouverte.
  {
    cle: 'manque_prouve_par_lignes', ancre: 'manque-prouve-par-les-lignes', section: 'administration', groupe: GROUPE_FUTURLOG, libelle: LIBELLE_MANQUE_PAR_LIGNES,
    genre: 'interrupteur', equipeVoit: false, mots: ouiNon('Ouvert', 'Coupé'),
    phrases: ouiNon('Un article commandé qui manque dans les colis de Futurlog est tenu pour une erreur de préparation. Tant que la question 19 n’est pas tranchée, un envoi en plusieurs fois peut donner le même écart.',
      'Un article absent des colis ne prouve rien : la demande reste à l’équipe, car un colis envoyé en plusieurs fois donne le même écart (question 19).'),
    effets: ouiNon('Une ligne commandée absente des colis de Futurlog vaudra erreur de préparation, sans que l’équipe la vérifie. À n’ouvrir qu’une fois la question 19 tranchée : un envoi en plusieurs fois donne le même écart.',
      'Une ligne absente des colis ne sera plus tenue pour une erreur de préparation ; ces demandes reviennent à l’équipe.'),
  },
  // Lot V2 (décision D-V2) : lu par le passage (jobs/passage.ts, avec la position du renvoi) ; entre dans l'empreinte de configuration. Administration dans les
  // deux sens, panneau, journal (core/gestes-positions.ts ecritureProtegee). Coupé par défaut : sans effet tant que le renvoi est coupé et que ses plafonds sont vides.
  {
    cle: 'renvoi_sur_manque_lignes', ancre: 'renvoi-sur-manque-prouve', section: 'administration', groupe: GROUPE_ACTIONS, libelle: LIBELLE_RENVOI_SUR_MANQUE,
    genre: 'interrupteur', equipeVoit: false, mots: ouiNon('Ouvert', 'Coupé'),
    phrases: ouiNon('Un article manquant prouvé par les lignes de Futurlog est renvoyé par le service, à vos frais, sans photo ni accord de Futurlog. Il faut aussi « Renvoi d’un produit » réglé et les plafonds du renvoi renseignés.',
      'Un article manquant prouvé par les lignes reçoit la demande de justificatifs habituelle, comme avant.'),
    effets: ouiNon('Le service préparera seul la fiche d’un renvoi à 0 € et écrira à la cliente, sans photo ni accord de Futurlog : en « À confirmer » elle attend votre clic, en « Automatique » le service crée seul la commande dans Shopify (une fois le premier appel prouvé), dans les limites des plafonds du renvoi. Sans effet si « Renvoi d’un produit » est coupé, si l’un des trois plafonds du renvoi n’est pas posé ou si l’article manquant n’est pas prouvé (réglage au-dessus).',
      'Le service ne renverra plus seul : ces demandes reçoivent la demande de justificatifs habituelle.'),
  },
  ...CLES_PREUVES_LISTE.map((cle): Entree => ({
    cle, ancre: ANCRES_PREUVES[cle]!, section: 'administration', groupe: 'Premiers appels prouvés', libelle: LIBELLES_PREUVES[cle] ?? cle, genre: 'preuve', equipeVoit: false,
    mots: ouiNon('Prouvé', 'Non prouvé'),
  })),
  // Module Marketing (lot M1, Simon, 2026-11-24, core/marketing-reglages.ts) : coupé par défaut, administration dans les deux sens ; l'envoi réel (`envoi`)
  // derrière le panneau (core/gestes-positions.ts ecritureProtegee) ; quota 30 au plus par jour ; l'arrêt du service coupe aussi le marketing.
  interrupteurAdmin('marketing_actif', 'marketing', GROUPE_MARKETING, LIBELLES_MARKETING.marketing_actif!,
    ouiNon('L’écran Marketing apparaît dans votre menu : listes de clientes abonnées et campagnes d’e-mails, à part des demandes du SAV.', 'L’écran Marketing disparaît et aucune campagne ne progresse.')),
  {
    cle: 'marketing_envoi', ancre: 'marketing-envoi', section: 'administration', groupe: GROUPE_MARKETING, libelle: LIBELLES_MARKETING.marketing_envoi!,
    genre: 'deux_positions', equipeVoit: false, valeurs: ['ombre', 'envoi'], mots: { ombre: 'J’observe', envoi: 'E-mails réels' },
    phrases: {
      ombre: 'Les campagnes planifiées sont seulement simulées : chaque destinataire est compté, aucun e-mail ne part.',
      envoi: 'Les campagnes planifiées envoient leurs e-mails par la boîte du SAV, dans la limite du quota du jour.',
    },
    effets: {
      ombre: 'Plus aucun e-mail marketing ne partira ; les destinataires suivants seront seulement simulés.',
      envoi: 'Les e-mails des campagnes planifiées partiront réellement à des clientes abonnées, avec le lien de désinscription, au plus le quota du jour.',
    },
  },
  { cle: 'marketing_quota_jour', ancre: 'marketing-quota', section: 'administration', groupe: GROUPE_MARKETING, libelle: LIBELLES_MARKETING.marketing_quota_jour!, genre: 'nombre', equipeVoit: false,
    bornes: { min: 1, max: QUOTA_MARKETING_MAX }, unite: 'par jour', phrases: { '*': 'Au-delà, les destinataires attendent le lendemain (jour de Paris). Les simulations comptent aussi.' } },
  { cle: 'marketing_frequence_jours', ancre: 'marketing-frequence', section: 'administration', groupe: GROUPE_MARKETING, libelle: LIBELLES_MARKETING.marketing_frequence_jours!, genre: 'nombre',
    equipeVoit: false, bornes: { min: FREQUENCE_MARKETING_MIN, max: FREQUENCE_MARKETING_MAX }, unite: ['jour', 'jours'],
    phrases: { '*': 'Une cliente qui a reçu un e-mail marketing dans ce délai est écartée de la campagne suivante.' } },
  // Lot M2 (atelier de contenu) : appels à l'agent de contenu par jour de Paris, réservés avant l'appel ; défaut 50.
  { cle: 'marketing_contenu_max_jour', ancre: 'marketing-contenu-max', section: 'administration', groupe: GROUPE_MARKETING, libelle: LIBELLES_MARKETING.marketing_contenu_max_jour!,
    genre: 'nombre', equipeVoit: false, bornes: { min: 1, max: CONTENU_MAX_JOUR_MAX }, unite: 'par jour',
    phrases: { '*': 'Au-delà, l’atelier de contenu n’appelle plus l’agent avant le lendemain (jour de Paris) ; la vérification par le code reste possible.' } },
  // Lot M3 (ventes attribuées) : fenêtre après l'envoi, 1 à 30 jours, défaut 7 ; règle d'affichage seule, administration dans les deux sens.
  { cle: 'marketing_attribution_jours', ancre: 'marketing-attribution', section: 'administration', groupe: GROUPE_MARKETING, libelle: LIBELLES_MARKETING.marketing_attribution_jours!,
    genre: 'nombre', equipeVoit: false, bornes: { min: 1, max: ATTRIBUTION_JOURS_MAX }, unite: ['jour', 'jours'],
    phrases: { '*': 'Une commande passée par une cliente dans ce délai après un e-mail de campagne est attribuée à la dernière campagne reçue. Rien n’est envoyé ni écrit dans Shopify.' } },
];

function ancreSujet(f: string): string {
  return (FLUX_EQUIPE[f] ?? f).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

// Étiquettes par sujet (ETIQUETTES-1215, core/etiquettes.ts) : une rangée par sujet, trois positions, toute l'équipe dans les trois sens.
const ETIQUETTES: Entree[] = SUJETS_ETIQUETTE.map((sujet): Entree => ({
  cle: `etiquette_${sujet}`, ancre: `etiquette-${sujet.replace(/_/g, '-')}`, section: 'seul', groupe: ETIQUETTES_EQUIPE.groupe,
  libelle: sujet === SUJET_SANTE ? ETIQUETTES_EQUIPE.sante : LIBELLE_INTENTION[sujet as Intention] ?? sujet, genre: 'etiquette', equipeVoit: true,
  mots: ETIQUETTES_EQUIPE.mots, phrases: ETIQUETTES_EQUIPE.phrases, effets: ETIQUETTES_EQUIPE.effets,
}));

export const INVENTAIRE: readonly Entree[] = [
  { cle: 'interrupteur_arret', ancre: 'pause', section: 'tete', libelle: 'Pause du service', genre: 'pause', equipeVoit: true },
  ...SEUL, ...ETIQUETTES, ...PREPARE, ...LIMITES, ...TEXTES, ...ADMINISTRATION,
];
export const CLES_HORS_LISTE: readonly string[] = INVENTAIRE.filter((e) => e.hors === true).map((e) => e.cle);

// Hors de la page, nommées (§2.8) : un réglage d'un autre écran et un repère écrit par un job.
// Marche et arrêt des flux (`marche_<flux>`) : réglés sur l'écran des flux (/canvas), une ligne de la page y renvoie.
export const HORS_PAGE: readonly string[] = ['chiffres_minutes_par_demande', 'rapport_quotidien', ...CLES_MARCHE];
// Clés du journal des réglages, jamais des réglages de `parametres`.
export const CLES_JOURNAL: readonly string[] = [
  'passage_lance', 'relance_fil', 'campagne', 'main_prise', 'main_rendue', 'envoi_manuel_leve', 'envoi_automatique_leve', 'ticket_futurlog_leve', 'reclamation_reglee',
  'remboursement_validation_annulee', 'remboursement_sans_objet', 'exception_traitee', 'alerte_acquittee', CLE_JOURNAL_MARKETING, CLE_JOURNAL_CHECKLIST, 'purge_fils', 'demande_reglee', 'demande_rouverte', 'litige_futurlog',
];

const PAR_CLE = new Map(INVENTAIRE.map((e) => [e.cle, e]));
const PAR_ANCRE = new Map(INVENTAIRE.map((e) => [e.ancre, e]));
export const entree = (cle: string): Entree | undefined => PAR_CLE.get(cle);
export const ancreDeCle = (cle: string): string | null => PAR_CLE.get(cle)?.ancre ?? null;
// Formulaire posté par ancre (jamais la clé dans le HTML de l'équipe) : une ancre inconnue rend null, l'action serveur refuse (cle_inconnue).
export const cleDeAncre = (ancre: string): string | null => PAR_ANCRE.get(ancre)?.cle ?? null;
// Section d'une ancre (pour la redirection et le message de retour) ; la pause de la tête vit en tête de page.
export const sectionDeCle = (cle: string): string => {
  const e = PAR_CLE.get(cle);
  return e === undefined ? 'seul' : e.section === 'tete' ? 'haut' : e.section;
};
// Réglages dans chaque écran (Simon, 2026-12-15 : « Réglages dans chaque écran, avec moins de texte ») : l'association écran → réglages vit ICI seulement.
// Une clé de rangée de premier niveau (jamais une sous-rangée : elle suit sa parente), possible sur plusieurs écrans ; les rangées, droits et gestes sont
// ceux de /reglages (RangeeDe). Un écran sans entrée (Stocks, Mes chiffres : aucun réglage de l'inventaire ne les concerne) n'affiche aucun bouton.
export const ECRANS_REGLAGES = ['aujourdhui', 'demandes', 'a_confirmer', 'stocks', 'chiffres', 'connaissance', 'reponses_types', 'campagnes', 'parcours'] as const;
export type EcranReglage = typeof ECRANS_REGLAGES[number];
export const REGLAGES_PAR_ECRAN: Readonly<Record<EcranReglage, readonly string[]>> = {
  aujourdhui: ['envoi_actif', 'alertes_actives', 'plafond_envois_passage'],
  demandes: ['envoi_manuel_actif', 'proposition_active', 'enquete_active', 'lecture_pieces_active', 'spam_remonte', 'reponses_exemples_ia', 'agent_actif', 'agent_questions_jour',
    'relance_cliente', 'relance_delai_jours_ouvres', 'delai_relance_futurlog_jours', 'cloture_apres_relance_jours_ouvres', 'fin_attente_sans_reponse'],
  a_confirmer: ['geste_annulation', 'geste_adresse', 'geste_renvoi', 'geste_retour', 'geste_tva', 'geste_remboursement', 'disjoncteur_gestes',
    'gestes_max_par_jour', 'renvois_max_par_jour', 'renvois_valeur_max_jour_centimes', 'renvois_max_par_demandeur_90_jours', 'remboursement_auto_max_centimes', 'remboursement_auto_max_jour_centimes'],
  stocks: [],
  chiffres: [],
  connaissance: ['geste_reponse_base', 'reponse_base_max_par_passage', 'reponse_base_max_par_jour', 'reponse_base_auto_max_jour', 'connaissance_fiches_actives',
    'connaissance_recherche_active', 'connaissance_recherches_par_execution', 'connaissance_ombre_active', 'connaissance_boite_active'],
  reponses_types: ['reponses_langue_cliente', 'envoi_langue_cliente', 'factures_mode', 'validation_textes_requise', 'modeles_appris_actifs', 'modeles_appris_max', 'redaction_ombre_active', 'redaction_envoi', 'redaction_max_jour', 'redaction_envoi_max_jour'],
  campagnes: ['relance_futurlog_active', 'relance_futurlog_max'],
  // Parcours (PARCOURS-MODIFIABLE-1215) : chaque sujet se règle là où on le lit (qui répond par sujet, et ce que le service fait de chaque sujet).
  parcours: INVENTAIRE.filter((e) => e.parent === undefined && (e.genre === 'etiquette' || e.genre === 'sujet')).map((e) => e.cle),
};
export const entreesDeEcran = (ecran: EcranReglage): Entree[] => REGLAGES_PAR_ECRAN[ecran].flatMap((k) => PAR_CLE.get(k) ?? []);
// Ce que ce rôle voit dans le panneau d'un écran : tout pour Simon, pour l'équipe ce que equipeVoitRangee lui ouvre (même règle que la page Réglages).
export const entreesVisibles = (ecran: EcranReglage, role: 'equipe' | 'admin', cartes: ReadonlyMap<string, CarteAction>): Entree[] =>
  entreesDeEcran(ecran).filter((e) => role === 'admin' || equipeVoitRangee(e, cartes));
export const estEcranReglage = (v: unknown): v is EcranReglage => typeof v === 'string' && (ECRANS_REGLAGES as readonly string[]).includes(v);
export const CHEMIN_ECRAN: Readonly<Record<EcranReglage, string>> = {
  aujourdhui: '/', demandes: '/dossiers', a_confirmer: '/remboursements', stocks: '/stocks', chiffres: '/business',
  connaissance: '/connaissance', reponses_types: '/modeles', campagnes: '/campagnes', parcours: '/parcours',
};
export const entreesDe = (section: SectionReglages): Entree[] => INVENTAIRE.filter((e) => e.section === section && e.parent === undefined);
export const sousRangees = (ancre: string): Entree[] => INVENTAIRE.filter((e) => e.parent === ancre);
export const estReglable = (cle: string): boolean => CLES_REGLABLES.includes(cle);

// Écriture protégée (panneau « Ce qui partira seul » et case exigés) : la règle du magasin (store/reglages.ts changerReglage), importée.
export const protege = (cle: string, apres: string): boolean => ecritureProtegee(cle, apres) || CLES_PLAFONDS.includes(cle) || CLES_PREUVES_LISTE.includes(cle)
  || CLES_MAIL_FUTURLOG.includes(cle); // lot A2 : même règle que changerReglage (store/reglages.ts)

// Seule valeur que l'équipe peut poser depuis la page (ou null) : celle de l'inventaire, si le magasin y voit un arrêt depuis la valeur en base.
// La relance (deux sens, permis par le magasin) passe par son champ. Une valeur illisible : aucun geste (le magasin le réserve à Simon).
export function gesteEquipe(cle: string, brute: string | null, effective: string | null): string | null {
  const e = PAR_CLE.get(cle);
  if (e?.equipeVers === undefined || effective === null || effective === e.equipeVers) return null;
  if (e.genre === 'liste' && effective === '') return null;
  return sensDuChangement(cle, brute, e.equipeVers) === 'arret' ? e.equipeVers : null;
}

// Une famille par effet (§4.1) : « à confirmer » en attention, seul l'effet `auto` porte l'encre et le filet. Un automatique retenu dit ce qui le
// retient (même condition que la phrase de core/gestes.ts effetReel pour ce code), en mots courts.
const RAISON_RETENU: Readonly<Partial<Record<CodeCarte, string>>> = {
  auto_envoi_coupe: 'envois du service coupés', auto_mode: 'tournées sans envoi', auto_disjoncteur: 'actions arrêtées',
  auto_sans_preuve: 'premier essai pas encore prouvé', auto_version_api: 'version de Shopify à vérifier', auto_sans_plafond_ia: 'dépense de l’IA sans limite ou atteinte',
  auto_sans_plafond: 'limite pas encore fixée', auto_plafond_atteint: 'limite du jour atteinte',
};
// La réponse tirée de la base a la porte du sujet « Question produit » (core/gestes.ts effetReel) : son mode et sa pause, jamais l'arrêt des actions.
const RAISON_RETENU_BASE: Readonly<Partial<Record<CodeCarte, string>>> = { auto_mode: 'Question produit ne répond pas seule', auto_disjoncteur: 'Question produit en pause' };
export function familleEffet(code: CodeCarte, action?: string): { mot: string; famille: Famille; filet: boolean } {
  if (code === 'auto') return { mot: 'Automatique', famille: 'etat-envoi', filet: true };
  const raison = (action === 'reponse_base' ? RAISON_RETENU_BASE[code] : undefined) ?? RAISON_RETENU[code];
  if (raison !== undefined) return { mot: `Automatique, retenu : ${raison}`, famille: 'etat-attention', filet: false };
  if (code === 'apres_clic' || code === 'a_vous_dans_shopify' || code === 'proposee') return { mot: 'À confirmer', famille: 'etat-attention', filet: false };
  if (code === 'clic_impossible') return { mot: 'À confirmer, bloqué : vos envois coupés', famille: 'etat-attention', filet: false };
  if (code === 'ombre') return { mot: 'J’observe', famille: 'etat-ombre', filet: false };
  if (code === 'coupe') return { mot: 'Coupé', famille: 'etat-clos', filet: false };
  if (code === 'arret') return { mot: 'En pause', famille: 'etat-echec', filet: false };
  return { mot: 'Je n’arrive pas à lire ce réglage', famille: 'etat-echec', filet: false };
}

// Limite que l'équipe peut baisser (store/reglages.ts sensDuChangement : plus bas = arrêt ; plafonds d'argent et de l'automatique réservés à
// Simon) : bornes du champ, de la plus basse permise à la valeur en vigueur moins un ; null si la limite n'est pas à elle ou ne peut plus baisser.
export function baisseEquipe(e: Entree, brute: string | null, effective: string | null): { min: number; max: number } | null {
  if (e.section !== 'limites' || e.genre !== 'nombre' || !e.equipeVoit || e.bornes === undefined || effective === null) return null;
  const n = Number(effective);
  if (!Number.isInteger(n) || n - 1 < e.bornes.min) return null;
  try {
    return sensDuChangement(e.cle, brute, String(n - 1)) === 'arret' ? { min: e.bornes.min, max: n - 1 } : null;
  } catch {
    return null;
  }
}

// Ce que l'équipe voit, rangée par rangée : l'inventaire, puis l'état. Le périmètre du remboursement n'est montré que si le service rembourse
// lui-même (lib/actions-reglages.ts perimetreVuParLEquipe). Fonction unique, lue par la vue et par lib/reglages-rendu.spec.ts.
export function equipeVoitRangee(e: Entree, cartes: ReadonlyMap<string, CarteAction>): boolean {
  if (!e.equipeVoit) return false;
  if (e.genre !== 'perimetre') return true;
  const c = cartes.get('geste_remboursement');
  return c !== undefined && perimetreVuParLEquipe(c);
}
// Actions que l'arrêt retient (`disjoncteur_gestes`, lu par la porte des fiches, jobs/actions.ts) : annulation, adresse, renvoi, remboursement. La
// réponse tirée de la base n'en dépend pas (porte du sujet « Question produit »).
const retenuesParLArret = (cartes: ReadonlyMap<string, CarteAction>): CarteAction[] => [...cartes.values()].filter((c) => c.action !== 'reponse_base');
// Une de ces actions réglée sur Automatique (partie ou retenue) : sans elle, rien à arrêter, l'équipe n'a pas de bouton.
export const actionEnAutomatique = (cartes: ReadonlyMap<string, CarteAction>): boolean => retenuesParLArret(cartes).some((c) => c.position === 'auto');
// Geste de l'équipe montré dans sa rangée : celui du magasin (gesteEquipe), sauf l'arrêt des actions quand aucune n'est en Automatique.
export function gesteEquipeVu(e: Entree, brute: string | null, effective: string | null, cartes: ReadonlyMap<string, CarteAction>): string | null {
  if (e.genre === 'arret_actions' && !actionEnAutomatique(cartes)) return null;
  return gesteEquipe(e.cle, brute, effective);
}
// Phrase de l'arrêt des actions, tirée des cartes (jamais une phrase fixe qui supposerait une action en Automatique).
const BASE_A_PART = ' La réponse tirée de ce que le service sait ne dépend pas de cet arrêt : elle se coupe sur sa rangée.';
export function phraseArretActions(valeur: string | null, cartes: ReadonlyMap<string, CarteAction>): string | null {
  if (valeur === null) return null;
  const base = cartes.get('geste_reponse_base')?.position === 'auto' ? BASE_A_PART : '';
  if (valeur === 'ouvert') return `Annulations, changements d’adresse, renvois et remboursements ne partent plus seuls : les fiches attendent votre clic. Seul Simon peut lever l’arrêt.${base}`;
  const c = retenuesParLArret(cartes);
  if (c.some((x) => x.effet.code === 'auto')) return `Des actions en Automatique partent seules, dans leurs limites.${base}`;
  if (c.some((x) => x.position === 'auto')) return `Des actions sont en Automatique, mais retenues pour l’instant : elles ne partent pas seules.${base}`;
  return `Aucune annulation, aucun changement d’adresse, renvoi ni remboursement n’est en Automatique : rien à arrêter.${base}`;
}

// Tête « En ce moment » (§3.2) : ce qui part sans clic, sur deux sources seulement (sujets qui répondent seuls, actions d'effet `auto`).
const NOMBRES = ['', 'une seule', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix'];
const QUOI_ACTION: Readonly<Record<string, string>> = {
  annulation: 'les annulations de commande', adresse: 'les changements d’adresse', renvoi: 'les renvois de produit', remboursement: 'les remboursements', tva: 'les ajouts de numéro de TVA', retour: 'les demandes de retour du colis',
  reponse_base: 'les réponses tirées de ce que le service sait',
};
export interface PartSeul { ancre: string; nom: string; quoi: string; groupe: string }
// Réponses de la conversation en position automatique (lot L3) : seulement celles qui peuvent réellement écrire à la cliente (envois du service ouverts,
// tournée en envoi ; la relance demande aussi les échéances). Le remerciement seul n'écrit rien : il n'entre pas dans « ce qui part ».
// Réglages que le moteur ne lit pas encore (aucune lecture dans jobs/ ni store/) : l'écran le dit, et la tête ne les compte pas parmi ce qui part seul.
// Retirer une clé d'ici dans le commit qui la branche. Lot L5 : relance_cliente (échéances et exécuteur, jobs/actions.ts porteRelance) et
// cloture_sur_remerciement (routeur, jobs/passage.ts) branchés. Intégration de la vague 2 (2026-11-21) : reponse_reclamation_en_cours est lu (jobs/passage.ts,
// jobs/entree.ts, porteT66) ; il sort d'ici pour la liste juste dessous.
// Recours (lot 1) : `recours_envoi` n'est lu par aucun envoi (main ne passe jamais le recours, jobs/passage-recours.test.ts).
export const REGLAGES_SANS_EFFET: readonly string[] = ['recours_envoi'];
// Revue de la vague 3 : réglages dont l'effet suppose d'autres réglages ouverts (lus comme le passage les lit : store/modeles.ts, jobs/ombre-humain.ts). Une dépendance fermée
// alors que le réglage est ouvert : la rangée le dit (« Sans effet »), au lieu d'affirmer un effet qui n'a pas lieu. `ouvert` : la valeur du réglage qui l'ouvre.
const DEPENDANCES: Readonly<Record<string, { ouvert: string | null; exige: readonly { ok: (r: Readonly<Record<string, { effective: string | null }>>) => boolean; phrase: string }[] }>> = {
  // Les deux positions : « J'observe » suppose aussi le moteur ouvert (ombre-humain.ts : absent ou coupé, aucun moteur, rien n'est mesuré), et la rangée remplace sa phrase.
  moteur_envoi: { ouvert: null, exige: [{ ok: (r) => r.moteur_actif?.effective === 'oui', phrase: 'Sans effet : l’IA ne choisit aucune réponse tant que Simon n’a pas ouvert la mesure du choix de l’IA.' }] },
  renvoi_sur_manque_lignes: {
    ouvert: 'oui',
    exige: [
      { ok: (r) => r.geste_renvoi?.effective !== undefined && r.geste_renvoi.effective !== 'coupe' && r.geste_renvoi.effective !== null, phrase: 'Sans effet : « Renvoi d’un produit » est coupé.' },
      { ok: (r) => r.manque_prouve_par_lignes?.effective === 'oui', phrase: 'Sans effet : l’article manquant n’est pas prouvé par les lignes (« Manque prouvé par les lignes » est coupé).' },
      { ok: (r) => ['renvois_max_par_jour', 'renvois_valeur_max_jour_centimes', 'renvois_max_par_demandeur_90_jours'].every((k) => { const v = r[k]?.effective; return v !== undefined && v !== null && v !== 'aucun'; }),
        phrase: 'Sans effet : les trois plafonds du renvoi ne sont pas tous posés.' },
    ],
  },
};
export function sansEffetParDependance(cle: string, r: Readonly<Record<string, { effective: string | null }>>): string | null {
  const d = DEPENDANCES[cle];
  if (d === undefined || (d.ouvert !== null && r[cle]?.effective !== d.ouvert)) return null;
  return d.exige.find((x) => !x.ok(r))?.phrase ?? null;
}
export const PHRASE_SANS_EFFET = 'Sans effet pour l’instant : le service ne lit pas encore ce réglage. Une fois branché :';
// Raison qui retient un réglage à l'écran (phrase entière, et son début « Une fois … : » devant les phrases de la rangée et du panneau), ou null.
export function retenueDuReglage(cle: string): { phrase: string; suite: string } | null {
  const p = REGLAGES_SANS_EFFET.includes(cle) ? PHRASE_SANS_EFFET : null;
  if (p === null) return null;
  const i = p.lastIndexOf(' Une fois ');
  return { phrase: p.slice(0, i), suite: p.slice(i + 1) };
}
// `texte` : la réponse ne part qu'avec son texte validé : « relance » (jobs/actions.ts porteRelance, relance_non_validee ; `relanceValidee` le dit), « reclamation » (porteT66,
// reponse_reclamation_non_validee ; `reclamationValidee` le dit : le texte de T66, jamais celui d'une relance).
// Lot V4 : le choix de l'IA (`moteur_envoi` = `envoi`, moteur ouvert) et les brouillons de la marque ouverts (liste non vide) partent aussi seuls.
// Revue de la vague 3 : un brouillon de la marque ne part seul que si le mode du flux de son code est « envoi » (store/db.ts modeEffectif : plafond du mode du flux) ;
// ombre par défaut, la rangée ne dit alors pas « part sans votre clic ».
const brouillonPartSeul = (v: string | null, r: Readonly<Record<string, { effective: string | null }>>): boolean =>
  v !== null && v !== '' && v.split(',').some((code) => r[`mode_${FLUX_DU_CODE[code]}`]?.effective === 'envoi');
const QUOI_REPONSE: Readonly<Record<string, { quoi: string; exige: readonly string[]; texte?: 'relance' | 'reclamation'; actif?: (v: string | null, r: Readonly<Record<string, { effective: string | null }>>) => boolean }>> = {
  relance_cliente: { quoi: 'la relance unique de la cliente', exige: ['envoi_actif', 'echeances_actives'], texte: 'relance' },
  reponse_reclamation_en_cours: { quoi: 'les réponses sur une réclamation en cours', exige: ['envoi_actif'], texte: 'reclamation' },
  moteur_envoi: { quoi: 'les réponses types choisies par l’IA', exige: ['envoi_actif', 'moteur_actif'], actif: (v) => v === 'envoi' },
  brouillons_ouverts: { quoi: 'les brouillons de la marque ouverts', exige: ['envoi_actif'], actif: brouillonPartSeul },
  redaction_envoi: { quoi: 'les réponses écrites par l’IA', exige: ['envoi_actif'], actif: (v) => v === 'envoi' },
  suite_envoi: { quoi: 'les réponses aux messages suivants', exige: ['envoi_actif', 'suite_active'], actif: (v) => v === 'envoi' },
};
export function reponsesSeules(r: Readonly<Record<string, { effective: string | null }>>, sansEffet: readonly string[] = REGLAGES_SANS_EFFET,
  relanceValidee = false, reclamationValidee = false): PartSeul[] {
  if (r.mode_cron?.effective !== 'envoi' || r.interrupteur_arret?.effective === 'oui') return [];
  return Object.entries(QUOI_REPONSE)
    .filter(([cle, q]) => !sansEffet.includes(cle) && (q.actif === undefined ? r[cle]?.effective === 'auto' : q.actif(r[cle]?.effective ?? null, r)) && q.exige.every((k) => r[k]?.effective === 'oui') && (q.texte === undefined || (q.texte === 'relance' ? relanceValidee : reclamationValidee)))
    .map(([cle, q]) => ({ ancre: PAR_CLE.get(cle)!.ancre, nom: PAR_CLE.get(cle)!.libelle, quoi: q.quoi, groupe: GROUPE_SUJETS }));
}
export function partSeul(sujets: readonly { flux: string; sujet: string; etat: string }[], actions: readonly { action: string; libelle: string; ancre: string; code: CodeCarte }[],
  reponses: readonly PartSeul[] = []): PartSeul[] {
  return [
    ...sujets.filter((s) => s.etat === 'repond').map((s) => ({ ancre: ancreSujet(s.flux), nom: s.sujet, quoi: `les réponses ${SUJETS_COMPLEMENT[s.flux] ?? 'aux autres demandes'}`, groupe: GROUPE_SUJETS })),
    ...actions.filter((a) => a.code === 'auto').map((a) => ({ ancre: a.ancre, nom: a.libelle, quoi: QUOI_ACTION[a.action] ?? a.libelle,
      groupe: INVENTAIRE.find((e) => e.ancre === a.ancre)?.groupe ?? GROUPE_ACTIONS })),
    ...reponses,
  ];
}
export function phraseDeTete(p: readonly PartSeul[]): string {
  if (p.length === 0) return 'Aujourd’hui, rien ne part sans votre clic.';
  const liste = p.length === 1 ? p[0]!.quoi : `${p.slice(0, -1).map((x) => x.quoi).join(', ')} et ${p.at(-1)!.quoi}`;
  if (p.length === 1) return `Aujourd’hui, une seule chose part sans votre clic : ${liste}.`;
  return `Aujourd’hui, ${NOMBRES[p.length] ?? String(p.length)} choses partent sans votre clic : ${liste}.`;
}
export const PHRASE_PAUSE = 'Le service est en pause : rien ne part, ni ses réponses ni les vôtres.';
export const PHRASE_ILLISIBLE = 'Je n’arrive pas à lire les réglages. Par prudence, considérez que rien ne part.';

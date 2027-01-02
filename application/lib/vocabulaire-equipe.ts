// Vocabulaire de l'équipe Brow.X (Myriam, Cindy) : le dictionnaire du §4 de docs/ux-equipe.md en données, indexé par les mêmes clés que les
// tables de lib/libelles.ts (qui reste le vocabulaire de l'administration, non modifié). Une seule source pour les pages, les refus et les
// notifications destinés à l'équipe ; lib/vocabulaire-equipe.spec.ts vérifie que chaque clé de libelles.ts a son mot d'équipe ou est réservée à
// l'administration, et que aucun mot ne contient un mot interdit (lib/mots-equipe.ts).
//
// Règles d'écriture : un mot par idée ; une action garde son nom du bouton à la notification ; les états disent ce que vit la cliente ; les
// refus disent ce qui s'est passé et quoi faire. Les clientes sont au féminin, l'équipier vouvoie.
//
// `null` : réservé à l'administration, jamais rendu à l'équipe (Détails techniques, Espace Simon). Ce n'est pas un oubli : le test de
// couverture exige que chaque clé soit présente, avec un mot ou avec `null`.
//
// Lot U0 : aucun import exécutable (le module sera importé par des composants client, un import de store/ tirerait la base dans le bundle).
// Un lot suivant qui découvre une clé manquante l'ajoute EN FIN DE FICHIER seulement, comme pour lib/libelles.ts pendant L14 et L16.
import { MOTIFS_EXECUTEUR_MOTS, MOTS_EQUIPE_COMPLETS, motDeFamille } from './motifs-executeur.ts';
import type { Intention, Route } from '../../core/route/types.ts';
import type { ETATS_FIL, StatutBrouillon, StatutEnvoi, StatutEnvoiManuel, StatutPassage, StatutTicket, TypeAlerte, TypeCampagne, StatutCampagne, ModePassage } from '../../store/schema.ts';
import type { CodeRefus as CodeRefusReglage, CodeRefusMain } from '../../store/reglages.ts';
import type { CodeRefusModele } from '../../store/modeles.ts';
import type { PeriodeDerniere } from '../../connectors/shopify.ts';
import type { CodeRefusTraitement } from '../../store/traitement.ts';
import type { CodeRefusManuel } from './envoi-manuel.ts';
import { REFUS_FICHIER } from './vocabulaire-factures.ts';
import type { MotifClic } from './gestes-ecran.ts';
import type { DetailClos, DetailEchec, VoieGeste } from '../../core/gestes.ts';

export type Mot = string | null;
export type EtatDemande = (typeof ETATS_FIL)[number];

// --- Navigation, recherche, boutons (§2, §4) ---

export const NAVIGATION = {
  aujourdhui: 'Aujourd’hui',
  demandes: 'À traiter', // réunion du 21/12 : l'entrée « Demandes » devient « À traiter », juste sous Aujourd'hui
  remboursements: 'À confirmer', // D7 (H12 b) : l'entrée « Remboursements » devient « À confirmer », remboursements et actions
  clientes: 'Clientes',
  chiffres: 'Mes chiffres',
  emails: 'E-mails clientes',
  connaissance: 'Base de connaissance',
  reglages: 'Réglages',
  reponsesTypes: 'Réponses types',
  journal: 'Journal du jour',
  colisRevenus: 'Colis revenus', // STOCKS-RETOURS-1202 : retours lus à l'entrepôt
  commandesNonExpediees: 'Non expédiées', // COMMANDES-NON-EXPEDIEES-1219
  litiges: 'Litiges', // LITIGES-FUTURLOG-1222 et LITIGES-SUIVI-1223
  stocks: 'Stocks', // STOCKS-RETOURS-1202 : stock de chaque produit à l'entrepôt
  parcours: 'Parcours', // éditeur de flux en blocs (2026-12-15) : chaque sujet et ses réponses, construits depuis le code
} as const;

export const RECHERCHE_INDICATIF = 'Nom, e-mail ou n° de commande';
export const RECHERCHE_IGNORE = 'E-mail ignoré';

export const BOUTONS = {
  envoyer: 'Envoyer',
  lireEtRepondre: 'Lire et répondre',
  jeMenOccupe: 'Je m’en occupe',
  serviceReprend: 'Le service peut reprendre',
  regle: 'C’est réglé',
  pasRegle: 'Pas réglé',
  debloquer: 'Débloquer',
  mettreEnPause: 'Mettre en pause',
  annuler: 'Annuler',
  voirSaDemande: 'Voir sa demande en cours',
  preparerEmail: 'Préparer un e-mail',
} as const;

// --- Phrases fixes (§3, §4) ---

export const PHRASES = {
  vide: 'Rien ne vous attend. Je vous préviens ici dès qu’une cliente a besoin de vous.',
  signature: 'Votre signature est ajoutée.',
  tournee: 'Il partira avec la tournée de 11 h ou de 19 h 30.',
  envoiNonConfirme: 'Envoi non confirmé : vérifiez dans Gmail',
  reponseReportee: 'Réponse reportée à la tournée suivante',
  messagePasCompris: 'Message pas compris, à lire',
  questionALaCliente: 'Question posée à la cliente',
  clienteSansCompte: 'Cliente sans compte Shopify',
  futurlogAbsent: 'Pas encore de nouvelle de Futurlog',
  decisionDuService: 'Ce que le service a fait',
  shopifyIndisponible: 'Shopify ne répond pas. Réessayez dans une minute.',
  reconnexion: 'Reconnectez-vous.',
  ignores: 'Ignorés (publicité, robots)',
  // Repli quand un motif réservé à l'administration remonte jusqu'à une page de l'équipe : jamais le code, jamais un libellé deviné.
  motifALire: 'Demande à lire',
  mainPrise: 'Vous avez la main : je n’écris plus à cette cliente. Ses prochains messages arrivent dans « À vous de répondre ».',
  mainRendue: 'Le service peut reprendre : je décide de nouveau de ses prochains messages.',
} as const;

// Phrase d'état de la barre du haut et de l'accueil (§2, table de vérité). U1 choisit la ligne d'après les réglages lus ; ces textes sont la
// donnée. `{sujets}` : U1 cite les sujets d'après les modes lus (aujourd'hui un seul sujet répond seul : le suivi de colis).
export const PHRASES_ETAT = {
  pause: {
    courte: 'En pause, rien ne part',
    longue: 'Le service est en pause : rien ne part, ni mes réponses ni les vôtres. Seul Simon peut le relancer.',
  },
  observeDepartImmediat: {
    courte: 'Je trie, vos réponses partent',
    longue: 'Je lis et je trie vos e-mails. Je ne réponds pas encore seule. Vos réponses partent dans quelques minutes.',
  },
  observeDepartTournee: {
    courte: 'Je trie, vos réponses partent',
    longue: 'Je lis et je trie vos e-mails. Je ne réponds pas encore seule. Vos réponses partent avec la tournée de 11 h ou de 19 h 30.',
  },
  observeEnvoiCoupe: {
    courte: 'Je trie, rien ne part',
    longue: 'Je lis et je trie vos e-mails. Rien ne part pour l’instant, ni de moi ni de vous. Simon peut ouvrir vos envois.',
  },
  prepare: {
    courte: 'Je prépare pour essai',
    longue: 'Je prépare des réponses pour essai, en brouillon dans Gmail, adressées à la boîte SAV. Elles ne partent jamais vers la cliente.',
  },
  repondSeule: {
    courte: 'Je réponds aux demandes simples',
    longue: 'Je réponds seule au suivi de colis. Je vous laisse les autres demandes.',
  },
  sujetEnPause: {
    courte: ', un sujet en pause',
    longue: 'Un sujet est en pause automatique après des erreurs. Simon regarde.',
  },
  illisible: {
    courte: 'État inconnu, rien ne part',
    longue: 'Je n’arrive pas à lire les réglages. Par prudence, considérez que rien ne part. Réessayez dans une minute.',
  },
} as const;

// --- Sujets (pourquoi elle écrit) : liste fermée, la même partout ---

export const SUJETS: Record<Intention, string> = {
  suivi_colis: 'Suivi de colis',
  livre_non_recu: 'Livré non reçu',
  retractation: 'Rétractation',
  erreur_preparation: 'Erreur de produit',
  produit_defectueux: 'Produit défectueux',
  annulation: 'Annulation',
  modification: 'Modification de commande',
  facture: 'Facture',
  point_relais: 'Point relais',
  autre_sav: 'Autre',
  hors_perimetre: 'Autre',
  sans_demande: 'Autre',
  suivi_retour: 'Suivi d’un retour',
};
export const SUJET_QUESTION_AVANT_ACHAT = 'Question avant achat';
// Étiquettes en plus du sujet (lib/etiquettes.ts, ETIQUETTES-1225) : ce que la cliente dit aussi.
export const ETIQUETTES_PLUS = { remboursement: 'Remboursement', sante: 'Santé' } as const;
export const ETIQUETTES = { parleAussi: 'Elle parle aussi de :' } as const;

// Route du routeur : le sujet de la réponse, jamais le nom de la route. Une route sans sujet (exception, aucune action) n'a pas de mot.
export const ROUTES_EQUIPE: Record<Route, Mot> = {
  flux_1_A2: 'Suivi de colis',
  flux_1_C: 'Suivi de colis',
  flux_2: 'Rétractation',
  flux_3: 'Erreur de produit',
  flux_4: 'Livré non reçu',
  modele_brow_x: null,
  exception: 'À vous de répondre',
  aucune_action: null,
};

// Flux d'envoi (store/db.ts FLUX) : liste des sujets ; « Précision » devient « Question à la cliente ».
export const FLUX_EQUIPE: Record<string, string> = {
  flux_1: 'Suivi de colis',
  flux_2: 'Rétractation',
  flux_3: 'Erreur de produit',
  flux_4: 'Livré non reçu',
  precision: 'Question à la cliente',
  // Lot 1 (2026-11-16, store/db.ts FLUX_DU_CODE) : T15, T16, T18, réglables à part.
  question_produit: 'Question produit',
  produit_defectueux: 'Produit défectueux',
  partenariat: 'Partenariat',
  // Flux manquants (2026-11-23) : chacun son interrupteur sur l'écran des flux et sa catégorie filtrable.
  livraison_avant_achat: 'Livraison avant achat',
  facture: 'Facture',
  professionnel: 'Professionnelle',
  formation: 'Formation',
  code_promo_fidelite: 'Code promo et fidélité',
  frais_retour: 'Frais de retour',
  // Argent, annulation et retour (2026-11-23).
  remboursement_annulation: 'Remboursement et annulation',
};

// Catégories d'e-mail de la vue (store/categories.ts, CATEGORIES_VUE). Les e-mails ignorés ne s'affichent pas pour l'équipe : leur mot sert
// seulement à les compter (« 2 publicités ignorées »).
export const CATEGORIES_EQUIPE: Record<string, string> = {
  spam: 'Ignoré (publicité, robots)',
  automatique: 'Ignoré (publicité, robots)',
  ecartes: 'Ignoré (publicité, robots)',
  pris_equipe: 'Vous vous en occupez',
  urgente: 'À vous de répondre',
  exception: 'À vous de répondre',
  prospect: 'Question avant achat',
  sans_demande: 'Autre',
  sav_autre: 'Autre',
  sav_flux_1: 'Suivi de colis',
  sav_flux_2: 'Rétractation',
  sav_flux_3: 'Erreur de produit',
  sav_flux_4: 'Livré non reçu',
  sav_precision: 'Question à la cliente',
  sav_question_produit: 'Question produit',
  sav_produit_defectueux: 'Produit défectueux',
  sav_partenariat: 'Partenariat',
  sav_livraison_avant_achat: 'Livraison avant achat',
  sav_facture: 'Facture',
  sav_professionnel: 'Professionnelle',
  sav_formation: 'Formation',
  sav_code_promo_fidelite: 'Code promo et fidélité',
  sav_frais_retour: 'Frais de retour',
  sav_remboursement_annulation: 'Remboursement et annulation',
};

// --- États (ce que vit la cliente) ---

// État du fil de la demande, en mots. Le regroupement en trois états du filtre de la page Demandes (§3.2) est GROUPES_DEMANDES.
export const ETATS_DEMANDE: Record<EtatDemande, string> = {
  NOUVEAU: 'Pas encore lu',
  AUTO: 'En cours',
  HUMAIN: 'Vous vous en occupez',
  VALIDE_HUMAIN: 'En cours',
  EN_ATTENTE_NUMERO_COMMANDE: 'N° de commande attendu',
  EN_ATTENTE_PRECISION: 'Réponse de la cliente attendue',
  JUSTIFICATIFS_DEMANDES: 'Justificatifs attendus',
  ATTESTATION_ATTENDUE: 'Attestation attendue',
  CLOS: 'Réglée',
};
// Cinq groupes, chacun défini par une règle (lib/demandes-base.ts, groupeDemande) : aucun « reste » caché. `autre` : ce qu'aucune règle des quatre
// premiers ne prend (aucune suite à donner, aucun traitement du service) ; il se voit dans la liste dès qu'il n'est pas vide.
export type GroupeDemandes = 'aVous' | 'aConfirmer' | 'futurlog' | 'attente' | 'traitees' | 'reglees' | 'autre';
export const GROUPES_DEMANDES: Record<GroupeDemandes, string> = {
  aVous: 'À vous de répondre',
  // A-CONFIRMER-1225 : la cliente a sa réponse ; il reste un geste de l'équipe, ou une réponse à Futurlog. Le même nom que l'écran où il se fait.
  aConfirmer: 'À confirmer',
  // Réunion du 21/12 : un ticket ou une réclamation attend Futurlog (ou l'équipe vient de lui écrire) : qui doit agir, comme les autres libellés.
  futurlog: 'À Futurlog de répondre',
  // Réunion du 17/12 : « En attente de la cliente » se lisait aussi « la cliente attend » ; le libellé dit qui doit agir, comme « À vous de répondre ».
  attente: 'À la cliente de répondre',
  traitees: 'Traitées par le service',
  reglees: 'Réglées',
  autre: 'Autres demandes',
};
// Onglet et repère de ligne : qui a répondu, en plus de l'état (SERVICE-A-REPONDU-1225, lib/demandes-base.ts serviceAEcritEnBase).
export const SERVICE_A_REPONDU = { libelle: 'Le service a répondu', sens: 'Un e-mail du service est parti dans cette demande. L’étiquette d’à côté dit ce qu’il reste à faire.' } as const;
// État d'UNE demande, au singulier (« Traitée par le service », « Réglée ») : le libellé pluriel de l'onglet ne dit pas l'état d'une seule demande.
export const ETAT_UNE_DEMANDE: Record<GroupeDemandes, string> = {
  aVous: 'À vous de répondre',
  aConfirmer: GROUPES_DEMANDES.aConfirmer,
  futurlog: GROUPES_DEMANDES.futurlog,
  attente: GROUPES_DEMANDES.attente,
  traitees: 'Traitée par le service',
  reglees: 'Réglée',
  autre: 'Autre demande',
};
// Groupe par défaut d'un état de fil seul ; une demande en exception non réglée passe en « À vous de répondre » quel que soit son état de fil.
export const GROUPE_DE_ETAT: Record<EtatDemande, GroupeDemandes> = {
  NOUVEAU: 'autre',
  AUTO: 'autre',
  HUMAIN: 'aVous',
  VALIDE_HUMAIN: 'autre',
  EN_ATTENTE_NUMERO_COMMANDE: 'autre',
  EN_ATTENTE_PRECISION: 'autre',
  JUSTIFICATIFS_DEMANDES: 'autre',
  ATTESTATION_ATTENDUE: 'autre',
  CLOS: 'reglees',
};

export const OUVERTURE_EQUIPE: Record<'ouvert' | 'clos', string> = { ouvert: 'En cours', clos: 'Réglée' };

// --- État d'une demande en quatre statuts (lib/demandes-etat.ts, STATUT_DE_GROUPE) : les mots des groupes, aucun synonyme nouveau (§4). ---
// « En cours » réunit « En attente de la cliente » et « Traitée par le service » ; la raison reste le libellé du groupe (etatEnMots).
export const STATUTS_DEMANDE: Record<'aVous' | 'enCours' | 'reglee' | 'autre', string> = {
  aVous: GROUPES_DEMANDES.aVous, enCours: OUVERTURE_EQUIPE.ouvert, reglee: ETAT_UNE_DEMANDE.reglees, autre: ETAT_UNE_DEMANDE.autre,
};
const accord = (n: number, un: string, plusieurs: string): string => `${n} ${n > 1 ? plusieurs : un}`;
// Bilan d'une cliente (carte Par cliente, carnet, fiche), en minuscules, sans point : « 1 à vous de répondre, 2 en cours, 1 réglée ».
// Des parts disjointes, les mots des marqueurs de ligne (un mot par idée, §4) : « en cours » = en attente de la cliente ou traitée par le service,
// jamais « à vous de répondre ». Une part à zéro n'est pas citée ; aucune demande : ''.
export function bilanEtat(c: { aVous: number; enCours: number; reglees: number; autres: number }): string {
  const parts: string[] = [];
  if (c.aVous > 0) parts.push(`${c.aVous} à vous de répondre`);
  if (c.enCours > 0) parts.push(`${c.enCours} en cours`);
  if (c.reglees > 0) parts.push(accord(c.reglees, 'réglée', 'réglées'));
  if (c.autres > 0) parts.push(accord(c.autres, 'autre demande', 'autres demandes'));
  return parts.join(', ');
}

// Sens de chaque étiquette d'état (réunion du 17/12 : la cliente lisait mal « À vous de répondre », « En attente de la cliente »…) : une phrase courte
// qui dit qui doit agir, en infobulle de chaque étiquette et dans la légende repliable de la liste (components/marqueur-etat.tsx). Mêmes mots partout.
export const SENS_ETATS = {
  aVous: 'La cliente attend une réponse : c’est à vous.',
  aConfirmer: 'La cliente a déjà sa réponse. Il reste un geste de votre côté, ou une réponse à donner à Futurlog.',
  prise: 'Vous avez pris la main : le service n’écrit plus à cette cliente.',
  attente: 'Une réponse est partie. Rien à faire tant que la cliente ne réécrit pas.',
  traitees: 'Le service s’en est chargé seul. Rien à faire.',
  reglees: 'Terminée. Rien à faire.',
  autre: 'Pas une question pour le SAV (notification, message sans demande). Rien à faire.',
  urgente: 'À traiter en premier : annulation, plainte ou délai.',
  futurlog: 'Une demande ou une réclamation est chez Futurlog, ou vous venez de lui écrire : on attend sa réponse. Quand il répond, la demande passe « À confirmer ».',
  nonLu: 'Un message de cette demande n’est pas encore lu dans Gmail. Ouvrir la demande ici le marque lu dans Gmail.',
} as const;
export const LEGENDE_ETATS = {
  nonLu: 'Non lu', // réunion du 21/12 : non lu dans Gmail
  titre: 'Que veulent dire les étiquettes\u00a0?',
  urgente: 'Urgente',
  // Couleurs, dites en mots pour qui ne les distingue pas.
  couleurs: 'Bleu : à vous. Orange : un geste à faire. Gris : on attend quelqu’un. Vert : fait par le service. Rouge : urgent.',
} as const;

// Mode d'un sujet : ce que fait le service.
export const MODES_EQUIPE: Record<ModePassage, string> = {
  ombre: 'J’observe',
  brouillon: 'Je prépare pour essai, rien ne part',
  envoi: 'Je réponds seule',
};

// Envoi automatique, brouillon, réclamation Futurlog, message de l'équipe : l'équipe voit un sort en mots, pas un statut de table.
export const STATUT_ENVOI_EQUIPE: Record<StatutEnvoi, string> = {
  planifie: 'Réponse prévue',
  prevu: 'Réponse en cours d’envoi',
  envoye: 'Réponse envoyée',
  ambigu: PHRASES.envoiNonConfirme,
  echec: 'Réponse non envoyée',
  annule: 'Réponse annulée',
};
export const STATUT_BROUILLON_EQUIPE: Record<StatutBrouillon, string> = {
  cree: 'Brouillon prêt',
  variable_manquante: 'Il manque une information',
  erreur: 'Brouillon non créé',
  supprime: 'Brouillon supprimé',
  envoye: 'Envoyé',
};
// Journal d'une demande (lib/demandes.ts actionsDuService) : les mêmes états en phrases entières, qui disent qui a fait quoi (relecture du tour 2).
export const JOURNAL_ENVOI_SERVICE: Record<StatutEnvoi, string> = {
  planifie: 'Le service a prévu une réponse, elle partira à la prochaine tournée.',
  prevu: 'La réponse du service est en train de partir.',
  envoye: 'Le service a envoyé sa réponse à la cliente.',
  ambigu: PHRASES.envoiNonConfirme,
  echec: 'La réponse du service n’est pas partie.',
  annule: 'La réponse prévue par le service a été annulée avant de partir.',
};
export const JOURNAL_BROUILLON_SERVICE: Record<StatutBrouillon, string> = {
  cree: 'Le service a préparé un brouillon de réponse dans Gmail.',
  variable_manquante: 'Le service n’a pas préparé de brouillon : il manque une information.',
  erreur: 'Le service n’a pas pu créer le brouillon dans Gmail.',
  supprime: 'Le brouillon du service a été supprimé.',
  envoye: 'Le brouillon du service est parti.',
};
export const STATUT_TICKET_EQUIPE: Record<StatutTicket, string> = {
  prevu: 'Réclamation en cours d’envoi à Futurlog',
  cree: 'Réclamation envoyée à Futurlog',
  ambigu: 'Réclamation à vérifier chez Futurlog',
  echec: 'Réclamation refusée par Futurlog',
  leve: 'Réclamation levée', // lot A2 : par l'administration ou par « Réclamation réglée »
};
export const STATUT_ENVOI_MANUEL_EQUIPE: Record<StatutEnvoiManuel, string> = {
  brouillon_prevu: 'En préparation',
  planifie: 'Envoi prévu',
  prevu: 'En cours d’envoi',
  envoye: 'Envoyé',
  ambigu: PHRASES.envoiNonConfirme,
  echec: 'Non envoyé',
  annule: 'Annulé',
};
// Passages, campagnes : réservés à l'administration (Espace Simon).
export const STATUT_PASSAGE_EQUIPE: Record<StatutPassage, Mot> = { reussi: null, echec: null, en_cours: null };
export const TYPE_CAMPAGNE_EQUIPE: Record<TypeCampagne, Mot> = { message: null, relance: null };
export const STATUT_CAMPAGNE_EQUIPE: Record<StatutCampagne, Mot> = { en_cours: null, terminee: null };
// Alertes : l'équipe ne voit que les pauses de sujet (disjoncteur → « en pause automatique », fermé → « repris »).
export const TYPE_ALERTE_EQUIPE: Record<TypeAlerte, Mot> = {
  disjoncteur_ouvert: 'Un sujet est en pause automatique',
  disjoncteur_ouvert_manuel: 'Un sujet est en pause',
  disjoncteur_ferme: 'Un sujet est repris',
  passage_manquant: null,
  controle_en_echec: null,
  envoi_en_attente: null,
  valeur_perimee: null, // lot V : visible dans « Réponses types » (« À revoir »), pas dans les alertes de l'équipe
  portail_futurlog_en_echec: null, // relevé du portail MyFuturLog en panne : administration seule
};
// État d'expédition Shopify (displayFulfillmentStatus).
export const EXPEDITION_EQUIPE: Record<string, string> = {
  FULFILLED: 'expédiée',
  PARTIALLY_FULFILLED: 'expédiée en partie',
  UNFULFILLED: 'pas encore expédiée',
  IN_PROGRESS: 'en préparation',
  PENDING_FULFILLMENT: 'en attente d’expédition',
  SCHEDULED: 'programmée',
  OPEN: 'à expédier',
  ON_HOLD: 'en attente',
  REQUEST_DECLINED: 'expédition refusée',
  RESTOCKED: 'remise en stock',
};

// Transporteurs : le nom en clair, jamais le code ni un lien de suivi. Sources : docs/flux-livre-non-recu.md §5 et l'exemple COLISPRIVE du §4.
// Un code hors de la liste dit « Transporteur inconnu » : jamais le code, jamais un nom deviné. ENL_COL est l'enlèvement à l'entrepôt (Lot A, 2026-11-15).
export const ENLEVEMENT_ENTREPOT = 'Enlèvement à l’entrepôt';
export const TRANSPORTEURS_EXACTS: Record<string, string> = { COLISPRIVE: 'Colis Privé' };
export const TRANSPORTEURS_PREFIXES: ReadonlyArray<readonly [string, string]> = [
  ['GLS_', 'GLS'], ['GLD_', 'GLS'], ['DPD_', 'DPD'], ['DPC_', 'DPD'], ['MRE', 'Mondial Relay'], ['CPR', 'Colis Privé'], ['UPS', 'UPS'],
  ['CHR', 'Chronopost'], ['COL', 'Colissimo'], ['DHL', 'DHL'],
  // Codes de GetCarriers (docs/capacites-sav.md) : Colis Privé sans ou avec signature, Chronopost, Colissimo, et l'enlèvement à l'entrepôt (sans suivi).
  ['CPS', 'Colis Privé'], ['CPA', 'Colis Privé'], ['C2S', 'Chronopost'], ['CHS', 'Chronopost'], ['CEX', 'Colissimo'], ['CAC', 'Colissimo'],
  ['ENL', ENLEVEMENT_ENTREPOT],
];
export const TRANSPORTEUR_INCONNU = 'Transporteur inconnu';
export function transporteurEquipe(code: string | null): string {
  if (code === null) return TRANSPORTEUR_INCONNU;
  if (Object.hasOwn(TRANSPORTEURS_EXACTS, code)) return TRANSPORTEURS_EXACTS[code]!;
  return TRANSPORTEURS_PREFIXES.find(([p]) => code.startsWith(p))?.[1] ?? TRANSPORTEUR_INCONNU;
}

// --- Clientes ---

// Commandes Shopify trouvées pour l'expéditeur : connue, sans commande, non vérifiée (ne s'affiche pas).
export const CLIENTE_EQUIPE: Record<'connu' | 'nouveau' | 'inconnu', Mot> = { connu: 'Cliente Brow.X', nouveau: 'Pas encore cliente', inconnu: null };

export const SEGMENTS_EQUIPE: Record<string, { titre: string; definition: string }> = {
  acheteurs: { titre: 'Toutes', definition: 'au moins une commande' },
  fideles: { titre: 'Fidèles', definition: '3 commandes ou plus, dont une dans les 12 derniers mois' },
  grands_comptes: { titre: 'Grands comptes', definition: 'montant dépensé au-dessus du seuil' },
  a_risque: { titre: 'À relancer', definition: '2 commandes ou plus, la dernière il y a plus de 6 mois' },
  nouveaux: { titre: 'Nouvelles', definition: 'première commande il y a moins de 90 jours' },
  pros: { titre: 'Pros', definition: 'étiquette Shopify des professionnels' },
};

// Profil d'achat (statistics.rfmGroup et predictedSpendTier de Shopify), en mots. Ces valeurs viennent d'une énumération externe : une valeur
// inconnue ne s'affiche pas (profilAchatEquipe renvoie null), jamais son code.
export const PROFIL_ACHAT_EQUIPE: Record<string, string> = {
  CHAMPIONS: 'Très bonne cliente',
  LOYAL: 'Fidèle',
  ACTIVE: 'Active',
  NEW: 'Nouvelle',
  PROMISING: 'Prometteuse',
  NEEDS_ATTENTION: 'À ne pas oublier',
  AT_RISK: 'À relancer',
  ALMOST_LOST: 'Presque perdue',
  PREVIOUSLY_LOYAL: 'Ancienne fidèle',
  DORMANT: 'Sans commande depuis longtemps',
  PROSPECTS: 'Pas encore cliente',
};
export const PALIER_ACHAT_EQUIPE: Record<string, string> = {
  HIGH: 'Devrait beaucoup acheter',
  MEDIUM: 'Devrait acheter normalement',
  LOW: 'Devrait peu acheter',
};
export const profilAchatEquipe = (code: string): string | null => (Object.hasOwn(PROFIL_ACHAT_EQUIPE, code) ? PROFIL_ACHAT_EQUIPE[code]! : null);
export const palierAchatEquipe = (code: string): string | null => (Object.hasOwn(PALIER_ACHAT_EQUIPE, code) ? PALIER_ACHAT_EQUIPE[code]! : null);

// Exclusions du routeur et raisons d'écart avant routeur : les e-mails ignorés ne s'affichent pas pour l'équipe.
export const EXCLUSIONS_EQUIPE: Record<string, string> = {
  spam: 'Publicité ignorée',
  reponse_automatique: 'Message automatique ignoré',
  rebond_autre: 'Message automatique ignoré',
  no_reply: 'Message automatique ignoré',
  futurlog: 'Message automatique ignoré',
  notification: 'Message automatique ignoré',
  liste_diffusion: 'Publicité ignorée',
};
export const RAISONS_ECART_EQUIPE: Record<string, Mot> = { vide: null, propre_adresse: null, rebond: null, reponse_automatique: null };

// --- Motifs (lib/libelles.ts, MOTIFS) : équivalents d'équipe par famille, d'après le §4 ---

const PAS_COMPRIS = 'Message pas compris, à lire';
// La lecture automatique est tombée en panne : le message n'a pas été jugé incompris, il n'a pas été lu (classification_absente).
const LECTURE_EN_ECHEC = 'Lecture automatique en échec : à lire';
const QUESTION = 'Question posée à la cliente';
const REPORTEE = 'Réponse reportée à la tournée suivante';
const FUTURLOG_SHOPIFY = 'Futurlog et Shopify ne disent pas la même chose';
const PHOTOS = 'Photos à regarder';
const FORMULAIRE = 'Formulaire de contact : sujet inconnu';
const ENVOI = 'Envoi non confirmé : vérifiez dans Gmail';
const BROUILLON_EQUIPE = 'Un brouillon attend dans Gmail pour cette cliente';

export const MOTIFS_EQUIPE: Record<string, string> = {
  // V4-MOTIFS-EQUIPE-RESTE : le reste des motifs de l'exécuteur de jobs/actions.ts (lib/motifs-executeur.ts), mot par mot.
  ...Object.fromEntries(Object.entries(MOTIFS_EXECUTEUR_MOTS).map(([k, m]) => [k, m.equipe])),
  ...MOTS_EQUIPE_COMPLETS,
  // Lectures en désaccord, Classification manquante, Classification sans appui.
  divergence_ab: PAS_COMPRIS, divergence_livre_non_recu: PAS_COMPRIS, divergence_non_joignable: PAS_COMPRIS,
  classification_absente: LECTURE_EN_ECHEC, preuve_invalide: PAS_COMPRIS,
  // Précision (T9), les cinq motifs de la demande de précision à la cliente.
  precision_divergente: QUESTION, seconde_t9_interdite: QUESTION, t9_pas_premier_envoi: QUESTION, t9_reprise_impossible: QUESTION, t9_precision: QUESTION,
  // MERCI-APRES-REPONSE-1223 (core/route.ts MOTIF_MERCI).
  remerciement_apres_reponse: 'La cliente vous remercie : il n’y a rien à répondre.',
  // Brouillon de suivi refusé au passage de 19 h 30 (code `brouillon_t1_a_16h` conservé), hors 11 h.
  brouillon_t1_a_16h: REPORTEE, brouillon_t1_hors_11h: REPORTEE,
  // État logistique inconnu, États incohérents.
  state_code_inconnu: FUTURLOG_SHOPIFY, etat_incoherent_futurlog_shopify: FUTURLOG_SHOPIFY,
  // Pièces (trois motifs).
  texte_a_lire_pieces: PHOTOS, pieces_rattachees: PHOTOS, reponse_attendue_sans_piece: PHOTOS,
  // RELANCE-PIECES-REPONSE-1221 : la cliente relance sans les pièces, le service les redemande (T24).
  pieces_toujours_attendues: 'Relance sans les pièces : documents redemandés',
  // Lecture des pièces par l'IA (R2.2 ; pièce non demandée lue, G4) : non conformes, non lues ou étape interne, toujours à regarder par l'équipe.
  pieces_non_conformes: 'Pièces lues : ne correspondent pas à la demande', pieces_non_lues: PHOTOS,
  pieces_a_lire: PHOTOS,
  // MOTIFS-PASSAGE-HORS-RELEVE : motifs écrits en littéraux par jobs/passage.ts hors du routeur (relevés par vocabulaire-equipe.spec.ts), chacun avec son mot propre ;
  // piece_jointe_inattendue a le sien dans raisonExacte (vocabulaire-categories.ts FIXES, le chemin de l'écran) et reste dans la réserve.
  formulaire_non_conforme: 'Formulaire de contact pas conforme, à lire', lecture_impossible: LECTURE_EN_ECHEC,
  doublon_non_authentifie: 'Message en double, expéditeur à vérifier',
  // Catégorie du formulaire (inconnue, incompatible).
  categorie_inconnue: FORMULAIRE, categorie_incompatible: FORMULAIRE,
  // Envoi incertain (confirmé ou non).
  ecriture_confirmee_jamais_de_renvoi: ENVOI, ecriture_ambigue_jamais_de_renvoi: ENVOI,
  sous_type_portail_en_echec: 'Le portail de retour ne marche pas',
  reponse_hors_cadre: 'Réponse inattendue, à lire',
  numero_faible_hors_fenetre: 'Commande ancienne',
  // Lot 2 (2026-11-16) : une demande de remboursement reste à l'équipe (liste du point 9), jamais de question à la cliente.
  remboursement_demande: 'Demande de remboursement : à votre équipe de décider',
  // Suivi de colis, réponses types de Brow.X (T10, T11, T12) : ce que l'équipe doit vérifier quand le service ne répond pas seul.
  lien_suivi_absent: 'Lien de suivi du colis absent : à vérifier',
  lien_suivi_non_conforme: 'Lien de suivi du colis douteux : à vérifier',
  retrait_en_difficulte: 'Colis au point relais, la cliente ne peut pas le retirer : à regarder',
  etats_colis_non_homogenes: 'Colis à des étapes différentes : à vérifier',
  commande_en_preparation_trop_ancienne: 'Commande en préparation depuis longtemps : à regarder',
  commande_en_preparation_en_retard: 'Commande encore en préparation après plus d\'un jour ouvré : à vérifier',
  commande_en_preparation_incomplete: 'Commande en préparation, stock ou commande complète à vérifier avant de répondre',
  // Motifs de l'exécuteur des envois (hors graphe) : un brouillon de l'équipe attend dans Gmail sur un autre fil du dossier.
  envoi_annule_brouillon_equipe_autre_fil: BROUILLON_EQUIPE,
  // Lot 3 (2026-11-16) : la réponse type prévue n'est plus juste, l'équipe répond.
  envoi_annule_etat_change: 'Le colis a changé d\'étape avant l\'envoi : à vérifier',
  envoi_annule_lien_suivi_change: 'Lien de suivi changé avant l\'envoi : à vérifier',
  envoi_annule_commande_en_preparation_en_retard: 'Commande encore en préparation au moment de l\'envoi : à vérifier',
  envoi_annule_mouvement_plus_recent: 'Colis sans mouvement récent au moment de l\'envoi : à vérifier',
  envoi_annule_trop_tard_a_revoir: 'Annulation ou modification trop tard, à revoir au moment de l\'envoi : à vous de répondre',
  envoi_annule_commande_deja_traitee: 'Commande annulée, remboursée, retournée ou introuvable au moment de l\'envoi : à vérifier',
  // Lot 3 : la conversation du dossier refuse l'envoi juste avant l'appel.
  envoi_annule_conversation_gelee: 'L\'équipe a repris cette demande avant l\'envoi : à vous de répondre',
  envoi_annule_conversation_deux_questions: 'Une question attend déjà la réponse de la cliente : à regarder',
  envoi_annule_conversation_relance_hors_echeance: 'Relance prévue hors de son échéance : à regarder',
  envoi_annule_conversation_sujet_pris: 'Un autre e-mail est déjà prévu ou parti sur ce message : à vérifier',
  // Lot A (2026-11-19) : réponse type d'ombre seule (T19 à T22), jamais envoyée par le service.
  envoi_annule_ombre_seule: 'Réponse type pas encore validée par Brow.X, rien n\'est parti : à vous de répondre',
  // Lot V4 : brouillon de la marque fermé, ou envoi du choix de l'IA coupé, au moment de l'envoi.
  envoi_annule_brouillon_ferme: 'Cette réponse type est fermée, rien n\'est parti : à vous de répondre',
  envoi_annule_moteur_coupe: 'Les réponses choisies par l\'IA sont coupées, rien n\'est parti : à vous de répondre',
  envoi_annule_flux_coupe: 'Ce sujet est arrêté, rien n\'est parti : à vous de répondre',
  // Revue adverse du 2026-11-17, tour 2 : réclamation Futurlog (F2, F3) retenue, la commande relue dans Shopify n'est plus à réclamer ou pas lue.
  ticket_commande_deja_traitee: 'Réclamation non envoyée : commande annulée, remboursée, retournée ou introuvable, à vérifier',
  ticket_commande_illisible: 'Réclamation non envoyée : commande pas lue dans Shopify, à vérifier',
  manuel_brouillon_equipe_autre_fil: BROUILLON_EQUIPE,
  // Lot 5 (2026-11-16) : annulation ou modification trop tard que le service ne traite pas seul, et suite d'une réponse d'attente (T15, T18 depuis le lot 6).
  changement_adresse_ou_relais: 'Adresse, lieu ou contact évoqué, colis déjà parti : à regarder',
  trop_tard_colis_immobile: 'Annulation ou modification demandée, colis immobile : à regarder',
  reponse_attente_suite_equipe: 'Réponse d\'attente envoyée : à vous de répondre à la cliente',
  ticket_service_impossible: 'Demande à Futurlog annoncée mais pas partie : à faire par vous',
  // Lot 6 (2026-11-16) : produit défectueux (T16) et partenariat (T18) que le service laisse à l'équipe.
  photos_produit_recues: 'Photos du produit défectueux reçues : à regarder',
  photos_defaut_visibles: 'Photos du produit défectueux lues, défaut visible : remboursement préparé',
  defaut_decision_demandee: 'Produit défectueux, retour ou remboursement demandé : à votre équipe de décider',
  // SUIVI-COLIS-1202 (2026-12-02) : suivi lu chez le transporteur.
  suivi_tentative_echouee: 'Le transporteur n’a pas pu livrer le colis : à vous de répondre',
  suivi_transporteur_contredit: 'Le transporteur et Futurlog ne disent pas la même chose : à vérifier',
  defaut_non_visible: 'Produit défectueux, dommage non affirmé (usage, doute, emballage) : à regarder',
  produit_defectueux_non_livre: 'Produit défectueux, commande pas encore livrée : à vérifier',
  conversation_en_cours: 'Conversation déjà en cours : à vous de répondre',
  partenariat_expediteur_non_verifie: 'Demande de partenariat, expéditeur à vérifier',
  demarchage_commercial: 'Démarchage commercial : à trier',
  partenariat_avec_commande: 'Partenariat avec un n° de commande : à lire',
  // PRO-PARTENARIAT-1202 (décision 38, 2026-12-02) : partenariat porteur (centre de formation, école, élèves ou volumes), signalé urgent.
  partenariat_porteur: 'Partenariat à étudier : centre de formation ou volumes, à votre équipe de répondre',
  // Série 5, T66 (lot conversation L2) : la cliente dont la réclamation est ouverte demande où elle en est.
  reclamation_en_cours: 'Réclamation en cours : point d’avancement',
  reclamation_deja_repondue: 'Réclamation déjà répondue une fois : à vous de répondre',
  reclamation_mail_futurlog_recu: 'Futurlog a répondu à la réclamation : à regarder',
  // Lot A2 : chaque réponse de Futurlog (hors accusé de réception) revient à l'équipe. Phrase courte (Aujourd'hui à 375 px) : la consigne
  // « Réclamation réglée » est sur la page de la demande (vue-equipe.tsx ReclamationsAReglerEquipe), jamais dans le motif.
  mail_futurlog_a_lire: 'Futurlog a répondu, à lire dans Gmail',
  // Lot B : colis relu livré pendant une réclamation, la levée attend une personne (position « La demande vous revient »).
  reclamation_colis_livre: 'Colis livré pendant la réclamation, à vérifier',
  // Lot V3a : Futurlog a écrit qu'il reconnaît l'erreur ou qu'il a modifié l'adresse. Les deux premiers : le service l'a constaté à votre place ; les autres : à vous de lire sa réponse.
  constat_lu_renvoi_prepare: 'Futurlog reconnaît l’erreur : renvoi préparé pour vous',
  constat_lu_adresse_constatee: 'Futurlog a modifié l’adresse : constaté pour vous',
  // L9, voie B : réclamation Futurlog ouverte par une campagne (trace, aucune exception).
  campagne_reclamation_ancree: 'Réclamation Futurlog ouverte pour vous',
  constat_lu_position_coupee: 'Futurlog a répondu : l’action est coupée, à vous de lire',
  constat_lu_deja_ouvert: 'Futurlog a répondu : un renvoi existe déjà, à vérifier',
  constat_lu_deja_constate: 'Futurlog a répondu : déjà constaté par vous, à vérifier',
  constat_lu_sans_lignes: 'Futurlog reconnaît l’erreur : articles à renseigner pour le renvoi',
  constat_lu_ticket_ferme: 'Futurlog a répondu : la réclamation est déjà levée, à lire',
  constat_lu_sans_geste: 'Futurlog a répondu : aucune fiche en attente, à lire',
  constat_lu_impossible: 'Futurlog a répondu : à lire dans Gmail',
  // Revue de la vague 3 : motifs levés par l'exécuteur que l'équipe voyait comme « Demande à lire » (jobs/actions.ts : lever, exceptionGeste, T66). Le reste de l'exécuteur
  // (annulations de détail, motifs de geste et de remboursement non listés ici) garde le repli : suite V4-MOTIFS-EQUIPE-RESTE.
  preparation_impossible_annulation: 'Annulation impossible à préparer : à vous de répondre à la cliente',
  preparation_impossible_adresse: 'Changement d’adresse impossible à préparer : à vous de répondre à la cliente',
  preparation_impossible_retour: 'Retour du colis impossible à préparer : à vous de répondre à la cliente',
  fiche_produit_endommage_impossible: 'Produit endommagé, remboursement impossible à préparer : à vous de répondre à la cliente',
  geste_saisie_adresse_attendue: 'Adresse à saisir dans Shopify : la cliente attend',
  geste_renvoi_manque_position_coupee: 'Article manquant prouvé, renvoi coupé : à vous de répondre à la cliente',
  geste_renvoi_manque_sans_lignes: 'Article manquant prouvé, articles pas lisibles : à vous de répondre à la cliente',
  geste_renvoi_manque_lignes_invalides: 'Article manquant prouvé, articles hors limites : à vous de répondre à la cliente',
  geste_renvoi_manque_sans_dossier: 'Article manquant prouvé, demande introuvable : à vous de répondre à la cliente',
  geste_renvoi_manque_deja_ouvert: 'Article manquant prouvé, une action est déjà ouverte : à vous de répondre à la cliente',
  geste_trop_tard: 'Trop tard chez Futurlog : à vous de répondre à la cliente',
  geste_annulation_a_confirmer: 'Annulation à relire avant d’aller plus loin : la cliente, l’équipe ou Futurlog a écrit entre-temps',
  // Relances Futurlog (décision de Brow.X du 2026-11-30) : la relance ne repart plus, l'équipe regarde.
  relance_futurlog_ambigue: 'Une relance à Futurlog n’a peut-être pas abouti : vérifiez dans MyFuturLog',
  relance_futurlog_refusee: 'Futurlog a refusé la relance : à vous de relancer à la main',
  relance_futurlog_sans_reponse: 'Futurlog n’a pas répondu malgré les relances : à vous de voir',
  relance_futurlog_rendu_impossible: 'La relance à Futurlog n’a pas pu être préparée : à vous de relancer',
  geste_colis_parti: 'Le colis est parti avant la réponse : à vous',
  geste_renvoi_non_transmis: 'Renvoi pas expédié par Futurlog : voir MyFuturLog',
  geste_ordercancel_echec: 'L’annulation dans Shopify n’a pas abouti : à vous',
  geste_ordercancel_refuse: 'Shopify a refusé l’annulation : à vous',
  geste_ordercancel_ambigu: 'Annulation sans réponse sûre : vérifiez dans Shopify',
  geste_ordercreate_refuse: 'Shopify a refusé le renvoi : créez-le à la main',
  geste_ordercreate_ambigu: 'Renvoi sans réponse sûre : cherchez-le dans Shopify',
  geste_orderupdate_refuse: 'Shopify a refusé l’ajout du numéro de TVA : à vous',
  geste_orderupdate_ambigu: 'Ajout du numéro de TVA sans réponse sûre : vérifiez dans Shopify',
  geste_tva_differente: 'La commande porte déjà un autre numéro de TVA : à vous',
  geste_tva_illisible: 'Numéro de TVA illisible dans Shopify ou le message : à vous',
  geste_tva_deja_identique: 'Le numéro de TVA était déjà sur la commande : rien n’est changé',
  geste_tva_relue_differente: 'Le numéro de TVA relu a changé depuis la préparation : à vous',
  // F9-TICKET-RETOUR-1202 (décision 28) : demande de retour du colis à Futurlog, puis colis revenu (relevé des retours).
  colis_revenu_remboursement: 'Colis revenu : remboursement à décider',
  geste_retour_deja_annonce: 'Un retour est déjà annoncé chez Futurlog : rien n’est redemandé',
  geste_retour_non_relu: 'Retours Futurlog illisibles : rien n’est demandé, à vous',
  geste_renvoi_relu_non_conforme: 'Renvoi du service non conforme : vérifiez dans Shopify',
  geste_remboursement_a_faire: 'Annulée, remboursement coupé : à faire dans Shopify',
  geste_ticket_ouvert_suite_a_faire: 'Demande à Futurlog envoyée, la suite est à faire',
  ticket_ouvert_email_a_faire: 'Réclamation ouverte chez Futurlog, e-mail à la cliente à faire',
  planification_en_echec: 'Réponse non préparée, un incident est survenu : à vous de répondre',
  planification_interrompue: 'Préparation de la réponse interrompue : à vous de répondre',
  envoi_non_planifie_rendu: 'Réponse non préparée, le texte n’a pas pu être rempli : à vous de répondre',
  envoi_non_planifie_a_personnaliser: 'Réponse type encore à personnaliser, rien n’est parti : à vous de répondre',
  envoi_non_replanifie: 'Réponse non préparée de nouveau : à vous de répondre',
  envoi_refuse_brouillon_ferme: 'Cette réponse type est fermée, rien n’est parti : à vous de répondre',
  envoi_annule_fil_repris: 'Conversation reprise par une personne, rien n’est parti : à vous',
  envoi_annule_reponse_reclamation_coupee: 'La réponse aux réclamations est coupée, rien n’est parti : à vous de répondre',
  envoi_annule_reclamation_mail_futurlog_recu: 'Futurlog a répondu à la réclamation, rien n’est parti : à vous de répondre',
  envoi_annule_reponse_reclamation_non_validee: 'Le texte de la réponse aux réclamations n’est pas validé, rien n’est parti : à vous de répondre',
  envoi_annule_reclamation_close: 'Réclamation levée entre-temps, rien n’est parti : à regarder',
  envoi_annule_reclamation_deja_repondue: 'Réclamation déjà répondue une fois, rien n’est parti : à vous de répondre',
  // Lot L4 : la cliente n'a pas répondu à temps, la demande revient à l'équipe.
  echeance_sans_reponse: 'La cliente n’a pas répondu à temps, à vous de décider',
  reclamation_commande_non_ancree: 'Réclamation : commande pas sûre, à vérifier',
  reclamation_ouverte_autre_demande: 'Réclamation ouverte, autre demande : à lire',
  // RELANCE-NOUVEAU-FIL-1219 (R11 a) : relance dans une conversation neuve, l'équipe a écrit en dernier dans une autre conversation de la cliente.
  relance_dossier_suivi: 'Elle vous relance : vous lui avez déjà écrit dans une autre conversation',
  // SPAM-REMONTE-1223 : message d'une cliente resté plus de trois jours dans les spams.
  spam_ancien: 'Message retrouvé dans les spams après plusieurs jours : à lire',
};

// Motifs sans équivalent d'équipe dans le §4 : réservés à l'administration, l'équipe voit `PHRASES.motifALire`. Liste explicite (le test de
// couverture compare MOTIFS_EQUIPE et cette liste aux clés de libelles.ts) ; un lot qui écrit le texte d'un motif le déplace dans MOTIFS_EQUIPE.
export const MOTIFS_RESERVES_ADMIN: readonly string[] = [
  'exclusion_reponse_automatique', 'exclusion_rebond_autre', 'exclusion_no_reply', 'exclusion_futurlog',
  'exclusion_notification', 'exclusion_liste_diffusion', 'exclusion_spam', 'adresse_brow_x_reprise_humaine', 'fil_humain', 'fil_clos_rouvert',
  'brouillon_caduc_deja_repondu', 'texte_masque', 'consigne_ia', 'ecriture_non_latine', 'langue_non_confirmee', 'validation_incomplete',
  'envoi_a_faire_a_la_main', 'dossier_deja_ticket', 'dossier_valide_f2_t5', 'etat_non_relu', 'f3_exige_statut_livre', 'dossier_valide_f3_t8',
  'piece_jointe_inattendue', 'formule_seule_en_attente', 'formule_avec_marqueur', 'cloture_formule', 'premier_message_non_clos',
  'sans_numero_ni_piece', 'second_numero', 'resolu_probable', 'numero_seul_ne_repond_pas', 'moins_de_3_mots', 'reponse_apres_modele',
  // Lot suites (2026-11-23) : messages suivants et fusion, en essai ; l'équipe voit la phrase des motifs à lire.
  'suite_a_classer', 'suite_remerciement', 'suite_remerciement_en_attente', 'suite_attente_continue', 'suite_meme_modele', 'suite_plafond_tours',
  'suite_relance_rembourse', 'fusion_deux_demandes',
  'intention_inconnue', 'mixed', 'langue_non_concordante', 'manques_differents', 'manques_differents_livre_non_recu', 'veto_t9_livre_non_recu',
  'divergence_numero_ab', 'deux_numeros', 'ecart_numero_schema_code', 'numeros_connus_multiples', 'doublon_rattache', 'relance_apres_envoi',
  'numero_introuvable', 'precision_numero_deja_donne', 'veto_sante', 'sous_type_article_en_trop', 'sous_type_colis_vide', 'veto_t9_signal', 'veto_t9_vocabulaire',
  'numero_probable_non_ancre', 'urgence_prime_sur_precision', 'sans_demande_non_close', 'sans_demande_clos', 't6_deja_envoye', 'numero_connu_base',
  'e_mail_a_numero_absent', 'numero_absent', 'numero_expediteur_non_verifie', 'code_transporteur_inconnu', 'commande_deja_traitee', 'commande_annulee',
  'reference_temporelle_non_verifiee', 'reference_temporelle_incompatible', 'pas_la_plus_recente', 'commande_concurrente_plausible',
  'identite_non_confirmee', 'ecart_parcel_lines_autre_intention', 'suivi_90_ambigu',
  'trente_non_colise_sans_ligne', 'colisee_en_attente', 'commande_en_preparation', 'colis_en_acheminement', 'colis_au_point_relais', 'colis_indique_livre', 'colis_livre_date_lue', 'colis_au_point_relais_lu', 'colis_en_route_lu', 'colis_en_acheminement_sans_lien', 'colis_au_point_relais_sans_lien', 'colis_indique_livre_sans_lien', 'colis_pris_en_charge_sans_mouvement', 'ambassadrice_programme_complet', 'revendeur_prix_professionnels', 'code_premiere_commande', 'geste_commercial_refuse', 'formateur_trois_questions', 'negociation_position_inchangee', 'colis_immobile_reclamation', 'colis_immobile_suivi_lu', 'preuve_transporteur_absente', 'tickets_futurlog_non_relus',
  'historique_colisage_insuffisant', 'historique_insuffisant', 'mouvement_recent_cas_b', 'etat_sans_ligne', 'intention_sans_ligne',
  'parcel_lines_inconnues', 't1_report_jour_non_ouvre', 'retractation_retour',
  'retractation_commande_1_annulation', 'retractation_hors_etat_90', 'aucune_preuve_de_retour', 'retour_ou_remboursement_existant',
  'erreur_preparation_justificatifs', 'article_manquant_renvoi', 'erreur_preparation_hors_90', 'colis_multiples_c8', 'commande_incomplete_r10', 'article_hors_commande',
  'lignes_non_lues', 'livre_non_recu_verifications', 'livre_non_recu_suivi_lu', 'livre_non_recu_mondial_relay', 'attestation_dpd_incomplete', 'livre_non_recu_remboursement_demande',
  'livree_apres_message', 'a_verifier_colis_multiples_ou_code_inconnu', 'autre_commande_probable', 'etat_en_retard_possible', 'point_relais_ou_annulee', 'seconde_demande',
  'signal_defaut', 'signal_sante', 'signal_colis_recu_sans_contenu', 'signal_evenement_transporteur', 'signal_retour_deja_poste',
  'signal_parcours_deja_tente', 'signal_verifications_deja_faites', 'signal_autre_commande', 'veto_autoErreur', 'veto_envoiErrone', 'veto_defaut',
  'veto_nonReception', 'veto_annulMod', 'veto_livreNonRecu', 'intention_produit_defectueux_sans_flux', 'intention_facture_sans_flux',
  'intention_autre_sav_sans_flux', 'intention_hors_perimetre_sans_flux', 'intention_point_relais_sans_flux', 'intention_suivi_retour_sans_flux',
  'intention_annulation_sans_flux', 'intention_modification_sans_flux', 'commande_trop_avancee', 'question_produit_attente', 'question_produit_libre',
  'produit_defectueux_photos', 'partenariat_reponse_attente',
  'delai_livraison', 'info_douane', 'boutique_physique', 'orientation_commande_site',
  // Flux manquants (Simon, 2026-11-22) : fiches du moteur et démarchage sans réponse.
  'livraison_zone_oui', 'livraison_zone_et_iles', 'formation_commande_introuvable', 'orientation_formation', 'faq_usage_video',
  'douane_a_charge_destinataire', 'point_relais_non_modifiable', 'adresse_demandee', 'demarchage_sans_reponse', 'distribution_gammes', 'distribution_infos', 'partenariat_infos',
  // Flux manquants, lot du 2026-11-23.
  'guide_numerique', 'appel_telephonique_refuse', 'livraison_frais_et_delai', 'facture_espace_client', 'facture_informations_demandees', 'facture_a_refaire', 'facture_tva_a_ajouter', 'annulation_trop_tard_retour', 'colis_non_retire_revenu', 'erreur_enseigne', 'article_manquant_sans_numero', 'produit_en_rupture_lu', 'professionnel_prix_du_site',
  'partenariat_programme_complet', 'partenariat_message_transmis', 'formation_produits_separes', 'code_promo_refuse', 'code_promo_demande', 'frais_retour_par_zone',
  // Questions produit (2026-11-23).
  'question_produit_protocole', 'question_produit_temps_de_pose', 'question_produit_resultat_decevant', 'question_produit_choix_gamme', 'question_produit_composition',
  'question_produit_compatibilite', 'question_produit_conservation', 'question_produit_disponibilite', 'question_produit_formation',
  // Argent, annulation et retour (2026-11-23) : T110 à T116.
  'retour_dans_le_delai', 'demande_argent_transmise', 'annulation_avant_expedition_recue', 'commande_expediee_retour_apres_reception', 'remboursement_deja_effectue', 'remboursement_deja_effectue_detaille',
  'retour_enregistre_en_attente', 'numero_demande_argent',
  // Signalements (2026-11-24) : T140 à T143.
  'plainte_accusee', 'menace_accusee', 'paiement_conteste_accuse', 'montant_verifie',
  // Moteur partout (2026-11-23) : T23 choisi par le moteur après la levée numero_introuvable.
  'commande_introuvable_numero',
  // PRO-PARTENARIAT-1202 (2026-12-02, décision 33) : T31 choisi par le moteur après la levée defaut_decision.
  'video_defaut_demandee',
];

// Mot d'équipe d'un motif : son équivalent, ou le repli générique pour un motif réservé ; `null` pour un code inconnu (jamais deviné).
export function motifEquipe(motif: string): string | null {
  if (Object.hasOwn(MOTIFS_EQUIPE, motif)) return MOTIFS_EQUIPE[motif]!;
  const famille = motDeFamille(motif);
  if (famille !== null) return famille.equipe;
  return MOTIFS_RESERVES_ADMIN.includes(motif) ? PHRASES.motifALire : null;
}

// --- Refus : ce qui s'est passé et quoi faire, en une phrase ---

const RECONNEXION = PHRASES.reconnexion;
const RECHARGER = 'Rechargez la page.';
// Parcours réel de /modeles (2026-11-18, défaut 3) : un texte qui garde une valeur à renseigner ne se valide pas tel quel (store/modeles.ts, a_completer).
const REFUS_TEXTE_EQUIPE_A_COMPLETER = 'Ce texte a encore une case « À renseigner » : il ne peut pas être validé tel quel. Écrivez la valeur dans son champ, puis enregistrez.';
const EN_PAUSE = 'Le service est en pause : rien ne part. Simon peut le relancer.';

// Message de l'équipe (lib/envoi-manuel.ts, CodeRefusManuel). `satisfies` : un code ajouté à l'union sans mot ne compile pas.
export const REFUS_MANUEL = {
  texte_vide: 'Écrivez un message avant d’envoyer.',
  texte_trop_long: 'Le message est trop long : 5 000 caractères au plus.',
  texte_caracteres: 'Un caractère invisible s’est glissé. Retapez le texte.',
  variable_restante: 'Une information entre accolades n’est pas remplie. Complétez-la ou retirez-la avant d’envoyer.',
  arret_actif: EN_PAUSE,
  envoi_manuel_coupe: 'Vos envois ne sont pas encore ouverts. Préparez le texte, Simon les ouvrira.',
  configuration_absente: 'L’envoi n’est pas encore branché. Prévenez Simon.',
  dossier_inconnu: `Cette demande n’existe plus. ${RECHARGER}`,
  fil_hors_dossier: `Cette conversation n’appartient pas à cette demande. ${RECHARGER}`,
  dossier_sans_demandeur: 'Je ne sais pas à qui écrire : l’adresse de la cliente manque.',
  deja_en_attente: 'Un message est déjà en attente pour cette cliente. Annulez-le d’abord.',
  gmail_indisponible: 'Gmail ne répond pas. Réessayez dans une minute.',
  fil_refuse: 'La cliente a écrit entre-temps. Relisez son message avant d’envoyer.',
  brouillon_non_cree: 'Le brouillon n’a pas pu être créé, rien n’est envoyé. Réessayez.',
  ligne_changee: `La demande a changé entre-temps. ${RECHARGER}`,
  ligne_inconnue: `Cette demande n’existe plus. ${RECHARGER}`,
  plus_annulable: 'Trop tard : l’envoi est déjà parti.',
  reponse_automatique_en_attente: 'Une de mes réponses est en cours d’envoi. Attendez qu’elle soit partie.',
  envoi_manuel_incertain: 'Un de vos messages n’est pas confirmé : vérifiez dans Gmail, puis prévenez Simon.',
  reponse_en_cours_autre_fil: 'Une réponse est déjà en cours pour cette cliente. Attendez qu’elle soit partie.',
  reponse_deja_partie_autre_fil: 'Une réponse est déjà partie pour cette cliente depuis son dernier message.',
  brouillon_equipe_autre_fil: 'Un brouillon attend dans Gmail pour cette cliente. Envoyez-le ou supprimez-le d’abord.',
  attestation_indisponible: 'Le guide ou l’attestation n’a pas pu être lu. Rien n’est envoyé, prévenez Simon.',
  ...REFUS_FICHIER,
  document_refuse: 'Un des documents préparés n’est pas valable. Rien n’est envoyé, prévenez Simon.',
  document_retire: 'Un document choisi vient d’être retiré de la liste. Rien n’est envoyé : choisissez-en un autre.',
  fichiers_pas_prets: 'L’envoi de vos propres fichiers n’est pas encore disponible. Rien n’est envoyé : renvoyez votre réponse sans eux.',
  fichiers_non_joints: 'Vos fichiers n’ont pas pu être joints. Rien n’est envoyé, réessayez.',
  facture_indisponible: 'La facture n’a pas pu être préparée : Shopify ne répond pas ou la commande est introuvable. Rien n’est envoyé, réessayez.',
} as const satisfies Record<CodeRefusManuel, string>;

// Réglages (store/reglages.ts, CodeRefus).
export const REFUS_REGLAGE = {
  cle_inconnue: 'Ce réglage n’existe pas.',
  valeur_invalide: 'Cette valeur n’est pas valable. Corrigez-la.',
  reserve_admin: 'Seul Simon peut faire ce changement.',
  confirmation_requise: 'Cochez la case de confirmation pour continuer.',
  verification_requise: 'Cochez la vérification pour continuer.',
  auteur_invalide: RECONNEXION,
  panneau_requis: 'Cochez la case de confirmation.',
} as const satisfies Record<CodeRefusReglage, string>;

// Prendre la main, rendre au service (store/reglages.ts, CodeRefusMain).
export const REFUS_MAIN = {
  fil_invalide: `Cette conversation est introuvable. ${RECHARGER}`,
  fil_hors_dossier: `Cette conversation n’appartient pas à cette demande. ${RECHARGER}`,
  fil_inconnu: `Cette conversation est introuvable. ${RECHARGER}`,
  auteur_invalide: RECONNEXION,
  pas_prise_par_equipe: 'Vous avez répondu dans Gmail : le service ne reprend pas cette conversation.',
  reponse_en_cours: 'Une réponse est en cours. Attendez qu’elle soit partie avant de rendre la main au service.',
} as const satisfies Record<CodeRefusMain, string>;

// C'est réglé, Pas réglé (store/traitement.ts, CodeRefusTraitement). L'alerte est une page de l'administration.
export const REFUS_TRAITEMENT_EQUIPE = {
  auteur_invalide: RECONNEXION,
  id_invalide: `Cette demande est introuvable. ${RECHARGER}`,
  pas_une_exception: 'Cette demande n’attend pas de réponse de votre part.',
  alerte_inconnue: null,
} as const satisfies Record<CodeRefusTraitement, Mot>;

// Réponses types (store/modeles.ts, CodeRefusModele).
export const REFUS_MODELE = {
  code_inconnu: 'Cette réponse type n’existe pas.',
  auteur_invalide: RECONNEXION,
  version_inconnue: `Cette réponse type a changé. ${RECHARGER}`,
  modele_invalide: 'Le texte de cette réponse type n’est pas valable. Corrigez-le.',
  version_changee: 'Cette réponse type a été modifiée depuis l’ouverture de la page. Rechargez, puis reprenez votre modification.',
  version_inactive: `Seule la version en service d’une réponse type peut être validée. ${RECHARGER}`,
  a_completer: REFUS_TEXTE_EQUIPE_A_COMPLETER,
} as const satisfies Record<CodeRefusModele, string>;

// Issue d'un geste (code court de l'URL, lib/libelles.ts ISSUE_TRAITEMENT). Les alertes sont à l'administration.
export const ISSUE_TRAITEMENT_EQUIPE: Record<string, Mot> = {
  'traitee=fait': 'C’est réglé.',
  'traitee=inchange': 'C’était déjà réglé : rien à changer.',
  'rouverte=fait': 'Pas réglé : la demande revient dans « À vous de répondre ».',
  'rouverte=inchange': 'Rien à rouvrir : la demande n’était pas réglée.',
  'acquittee=fait': null,
  'acquittee=inchange': null,
};

// Refus d'un lot qui n'est pas listé ci-dessus (code ajouté plus tard, lecture d'un dossier d'administration) : phrase sans code.
export const REFUS_INCONNU = 'Ça n’a pas marché. Réessayez dans une minute, puis prévenez Simon.';

// --- Lot U1 : phrase d'état (clés ajoutées en fin de fichier) ---

// Complément d'un sujet dans « Je réponds seule … » et « … les réponses … » : la grammaire tient pour chaque flux, « precision » compris.
export const SUJETS_COMPLEMENT: Record<string, string> = {
  flux_1: 'au suivi de colis',
  flux_2: 'aux demandes de rétractation',
  flux_3: 'aux erreurs de produit',
  flux_4: 'aux colis livrés non reçus',
  precision: 'aux messages à préciser',
  question_produit: 'aux questions sur les produits',
  produit_defectueux: 'aux produits défectueux',
  partenariat: 'aux demandes de partenariat',
  // Flux manquants (2026-11-23).
  livraison_avant_achat: 'aux questions de livraison avant achat',
  facture: 'aux demandes de facture',
  professionnel: 'aux professionnelles qui veulent commander',
  formation: 'aux questions sur les formations',
  code_promo_fidelite: 'aux demandes de code promo',
  frais_retour: 'aux questions sur les frais de retour',
  remboursement_annulation: 'aux demandes de remboursement et d’annulation',
};
// Phrases composées d'après les modes lus (U1, lib/etat-service.ts) : des fonctions, pas des gabarits à accolades. `sujets` : compléments joints
// par « , » et « et » (« au suivi de colis et aux erreurs de produit ») ; lib/etat-service.spec.ts vérifie les phrases produites.
export const PHRASES_ETAT_SUJETS = {
  repondSeule: (sujets: string) => `Je réponds seule ${sujets}. Je vous laisse les autres demandes.`,
  // Mode brouillon : le brouillon Gmail est adressé à la boîte SAV elle-même (connectors/gmail-brouillons.ts, To = From = boîte), jamais à la
  // cliente ; c'est un essai à lire, pas une réponse à envoyer (lib/etat-service.spec.ts lie ce texte à cette sûreté).
  prepareCourte: 'Je prépare des réponses d’essai',
  prepare: (sujets: string) => `Je prépare pour essai les réponses ${sujets} : vous les voyez en brouillon dans Gmail, adressées à la boîte SAV. Elles ne partent jamais vers la cliente.`,
  // La cause d'un sujet en pause n'est pas lue (pause automatique ou à la main) : la phrase ne l'affirme pas.
  enPause: (sujets: string, n: number) => `Je ne réponds plus seule ${sujets} : ${n > 1 ? 'ces sujets sont' : 'ce sujet est'} en pause. Simon regarde.`,
  // J'observe (/reglages, phrase sous un sujet) : le service lit et trie, la demande revient à l'équipe.
  observe: (sujets: string) => `Je ne réponds pas seule ${sujets} : je lis et je trie ces demandes, elles vous reviennent.`,
  courteEnPause: (n: number) => (n > 1 ? `, ${n} sujets en pause` : PHRASES_ETAT.sujetEnPause.courte),
  vosReponsesImmediat: 'Vos réponses partent dans quelques minutes.',
  vosReponsesTournee: 'Vos réponses partent avec la tournée de 11 h ou de 19 h 30.',
  vosReponsesCoupe: 'Vos réponses ne partent pas encore : Simon peut ouvrir vos envois.',
} as const;
// État d'un sujet dans le panneau de la phrase d'état.
export const ETAT_SUJET_EQUIPE = {
  observe: 'J’observe',
  prepare: 'Je prépare pour essai',
  repond: 'Je réponds seule',
  pause: 'En pause',
} as const;
// Panneau de la phrase d'état : titre, mise en pause (action existante, confirmation qui nomme l'effet).
export const PANNEAU_ETAT = {
  titreSujets: 'Par sujet',
  confirmerPause: 'Je confirme : plus rien ne part, ni vos réponses ni les miennes.',
} as const;
// Lecture en direct impossible (lib/affichage.tsx, SourceIndisponible, rôle equipe) : ce qui s'est passé et quoi faire, sans code. `source` :
// Shopify ou Gmail.
export const SOURCE_INDISPONIBLE_EQUIPE = {
  non_configure: (source: string) => `${source} n’est pas encore branché. Prévenez Simon.`,
  delai: (source: string) => `${source} ne répond pas. Réessayez dans une minute.`,
  refus: (source: string) => `${source} refuse la lecture. Prévenez Simon.`,
  erreur: (source: string) => `${source} ne répond pas. Réessayez dans une minute.`,
} as const;
// Nom d'une cliente non retrouvé sans absence vérifiée : Shopify sans réponse, commande non lue ou d'une autre (lib/nom-affiche.ts). Ni
// l'empreinte, ni « sans compte » supposé.
export const NOM_INDISPONIBLE = 'Nom indisponible';

// --- Lot U4 : Demandes et page d'une demande (docs/ux-equipe.md §3.2, §3.3), clés ajoutées en fin de fichier ---

// Liste des demandes : contrôle segmenté (paramètre d'URL `vue`, défaut « a-vous » : ce qui attend une personne passe avant), filtre Sujet.
// Lot 3, MODELES-JOURNAL-VISIBLE (H11) : qui a changé une réponse type et quand (components/historique-modele-equipe.tsx).
export const HISTORIQUE_EQUIPE = {
  titre: 'Les changements de ce texte',
  modifie: (date: string, qui: string) => `Changé le ${date} par ${qui}`,
  enVigueur: 'en vigueur',
  origine: 'Texte d’origine de Brow.X',
  retour: (date: string, qui: string) => `Texte d’origine remis le ${date} par ${qui}`,
  enPlus: 'Les changements plus anciens ne sont pas affichés.',
} as const;

// Lot 3, VUE-ATTENTES-CONVERSATION : ce que le service attend, dans l'onglet « En attente » (components/attentes-conversation.tsx).
export const ATTENTES_CONVERSATION = {
  titre: 'Ce que le service attend',
  legende: 'Demandes en attente, avec leur ancienneté',
  // ATTENTES-ONGLET-COHERENCE : la définition, une phrase, sur l'onglet seulement. Le Journal du jour n'a pas de filtre : il n'est cité comme le même
  // nombre que sans filtre (revue adverse du lot C).
  definition: (filtre: boolean) => (filtre
    ? '« Réponse de la cliente » compte les demandes listées ci-dessous : vous lui avez répondu et elle n’a pas récrit. Le même nombre que l’onglet, sous le même filtre.'
    : '« Réponse de la cliente » compte les demandes listées ci-dessous : vous lui avez répondu et elle n’a pas récrit. Le même nombre que l’onglet et le Journal du jour.'),
  // Décision de Brow.X du 2026-11-30 (remplace H10 c) : le service relance Futurlog tous les 5 jours sans réponse ; le détail est sur la page de la demande.
  aide: 'Sans réponse de Futurlog, le service relance la réclamation tous les 5 jours : ces demandes restent ici jusqu’à sa réponse. Le service ne relance pas encore les clientes : à vous de relancer une cliente sans réponse.',
  nomEnCours: 'Recherche du nom',
  illisible: 'Les attentes du service n’ont pas pu être lues.',
  type: { cliente: 'Réponse de la cliente', futurlog: 'Réponse de Futurlog', equipe: 'Un geste de votre équipe', evenement: 'Un événement à venir' },
  votreReponse: 'Votre réponse', // ATTENTES-FICHE-1223 : une demande « À vous de répondre », sur la fiche de la cliente
  qui: { cliente: 'La cliente', futurlog: 'Futurlog', equipe: 'À vous', evenement: 'Le service' },
  prise: 'votre équipe s’en occupe',
  demande: 'Demande', // sujet inconnu : jamais un numéro de demande
  depuis: (j: number) => (j === 0 ? 'depuis aujourd’hui' : `depuis ${j} jour${j > 1 ? 's' : ''}`),
} as const;

export const DEMANDES = {
  titre: 'À traiter',
  ongletNavigateur: 'À traiter · SAV Brow.X',
  vues: 'Afficher les demandes',
  sujet: 'Sujet',
  tousSujets: 'Tous les sujets',
  afficher: 'Afficher',
  legende: 'Demandes, les plus récentes d’abord',
  chargement: 'Chargement des demandes',
  vide: {
    aVous: 'Aucune demande n’attend votre réponse.',
    aConfirmer: 'Aucun geste à faire.',
    futurlog: 'Aucune demande n’attend Futurlog.',
    attente: 'Aucune demande n’attend une réponse de la cliente.',
    traitees: 'Le service n’a répondu à aucune demande pour l’instant.',
    reglees: 'Aucune demande réglée pour l’instant.',
    autre: 'Aucune autre demande.',
  },
  videSujet: 'Aucune demande sur ce sujet ici.',
  pagePrecedente: 'Page précédente',
  pageSuivante: 'Page suivante',
  pagination: 'Pages de la liste',
  page: (n: number) => `Page ${n}`,
  nomEnCours: 'Recherche du nom',
  // Affichage par demande ou par cliente, et tri (retour de Simon, 2026-11-15 : deux demandes d'une même cliente ne doivent plus se lire comme
  // deux clientes). Les mots de la liste fermée (§4) : ni « fil », ni « dossier ».
  affichage: 'Affichage',
  affichages: { demandes: 'Par demande', clientes: 'Par cliente' },
  tri: 'Trier par',
  reglagesAffichage: 'Affichage et filtres',
  tris: { recentes: 'Plus récentes d’abord', attente: 'Attendent depuis le plus longtemps d’abord', anciennes: 'Plus anciennes d’abord', nombre: 'Le plus de demandes non réglées d’abord' },
  // Filtre « Demandes non réglées » (paramètre `nonreglees`, liste blanche lib/demandes-etat.ts SEUILS_NON_REGLEES) : sur toutes les demandes de la cliente.
  nonReglees: {
    libelle: 'Demandes non réglées',
    toutes: 'Toutes',
    seuil: (n: number) => `${n} ou plus`,
    resume: (n: number) => `${n} demandes non réglées ou plus`,
    vide: (n: number) => `Aucune cliente n’a au moins ${n} demandes non réglées ici.`,
    videSujet: (n: number) => `Aucune demande sur ce sujet ici, parmi les clientes qui ont au moins ${n} demandes non réglées.`,
    // Limite connue, dite sous le contrôle : le compte se fait par adresse, ou par cliente Shopify retrouvée ; deux adresses reliées seulement par
    // la commande citée sont comptées chacune à part, et la cliente peut ne pas atteindre le seuil (lib/demandes-base.ts conditionNonReglees).
    limite: 'Une cliente qui écrit depuis deux adresses peut manquer à ce filtre.',
  },
  // Filtre « En attente de Futurlog » (paramètre `futurlog=1`) : une réclamation Futurlog ouverte, sans réponse de Futurlog.
  futurlog: {
    libelle: 'Futurlog',
    toutes: 'Toutes',
    attente: 'À Futurlog de répondre', // réunion du 17/12 : qui doit agir, comme les états des demandes
    vide: 'Aucune demande n’attend Futurlog ici.',
  },
  legendeTri: (tri: string) => `Demandes, ${tri.charAt(0).toLocaleLowerCase('fr-FR')}${tri.slice(1)}`,
  parCliente: {
    region: (vue: string) => `${vue}, par cliente`,
    // « 11 demandes de 8 clientes. » : le compte qui montre qu'une cliente a écrit plusieurs fois.
    compte: (demandes: number, clientes: number) =>
      `${demandes} demande${demandes > 1 ? 's' : ''} de ${clientes} cliente${clientes > 1 ? 's' : ''}.`,
    // Borne atteinte : jamais une coupe silencieuse.
    borne: (montrees: number, clientes: number, total: number) =>
      `Je montre ici les ${montrees} premières demandes, de ${clientes} cliente${clientes > 1 ? 's' : ''}, sur ${total}. Les autres sont dans l’affichage Par demande.`,
    voirParDemande: 'Voir toutes les demandes',
    resume: (n: number, commandes: number) =>
      `${n} demande${n > 1 ? 's' : ''}${commandes > 1 ? `, sur ${commandes} commandes différentes` : ''}`,
    // « à 10 h 08 » ne se coupe jamais avant « 08 » (espaces insécables autour du « h »).
    dernierMessage: (quand: string) => `dernier message ${quand.replace(/(\d) h (\d)/g, '$1\u00a0h\u00a0$2')}`,
    // Date Gmail inconnue : l'heure où le service a lu le message, dite « lu ».
    dernierMessageLu: (quand: string) => `dernier message lu ${quand.replace(/(\d) h (\d)/g, '$1\u00a0h\u00a0$2')}`,
    luIlYa: (ilYa: string) => `lue ${ilYa}`,
    enAttenteDepuis: (ilYa: string) => (ilYa.startsWith('il y a ') ? `en attente depuis ${ilYa.slice(7)}` : 'en attente depuis un instant'),
    ficheCliente: 'Voir sa fiche',
    sesDemandes: 'Ses demandes, dans l’ordre du temps',
    sansCommande: 'sans n° de commande',
    historique: 'Voir l’historique',
    historiqueNombre: (n: number) => `${n} autre${n > 1 ? 's' : ''} demande${n > 1 ? 's' : ''}`,
    historiqueListe: 'Ses autres demandes, dans l’ordre du temps',
    historiqueBorne: (n: number) => `Les ${n} plus récentes seulement.`,
    // Ligne de bilan sous le nom : toutes ses demandes, pas seulement celles de l'onglet.
    bilan: (c: { aVous: number; enCours: number; reglees: number; autres: number }) => {
      const b = bilanEtat(c);
      return b === '' ? '' : `Toutes ses demandes : ${b}`;
    },
  },
  // Une phrase sous le contrôle segmenté dit ce que veut dire l'onglet ouvert (lot « Demandes justes ») : chaque demande est dans un seul onglet.
  explications: {
    aVous: 'La cliente attend une réponse.',
    aConfirmer: 'La cliente a déjà sa réponse ; il reste un geste de votre côté (remboursement, facture, renvoi, vérification), ou une réponse à donner à Futurlog. Les mêmes demandes sont dans « À confirmer », avec de quoi répondre.',
    futurlog: 'Une demande ou une réclamation est chez Futurlog, ou vous venez de lui écrire : sa réponse est attendue. Quand Futurlog répond, la demande passe dans « À confirmer ».',
    attente: 'Vous avez répondu (dans Gmail ou depuis l’application) : la cliente n’a pas récrit depuis.',
    traitees: 'Toutes les demandes où le service a écrit à la cliente ou ouvert une réclamation chez Futurlog. L’étiquette de chaque ligne dit ce qu’il reste à faire ; les mêmes demandes sont aussi dans l’onglet de cette étiquette.',
    reglees: 'Demandes closes ou marquées réglées.',
    autre: 'Ni une réponse attendue, ni une réponse partie, ni un traitement du service : par exemple une notification ou un message sans demande.',
  },
  // Date d'une demande : celle du dernier message de la cliente chez Gmail quand elle est connue, sinon l'heure où le service l'a lu (dite « lu »).
  date: {
    lu: (quand: string) => `lu ${quand}`,
    // Onglet « En attente de la cliente » : la date de notre dernière réponse (Gmail ou application) remplace les deux autres.
    repondu: (quand: string) => `répondu ${quand}`,
    infobulleRepondu: 'Date de votre dernière réponse (Gmail ou application).',
    infobulleGmail: 'Date du dernier message de la cliente.',
    infobulleLu: 'Heure à laquelle le service a lu le message : la date du message n’est pas connue.',
  },
} as const;

// Noms d'équipe des réponses types (T1 à T18, sans T14 ni T17) et des réclamations Futurlog (F1 à F5), codes de core/route/types.ts, jamais le code lui-même (§4) : source
// unique, lib/modeles.ts (NOM_MODELE, page /modeles) la reprend.
export const MODELE_EQUIPE: Readonly<Record<string, string>> = {
  T1: 'Colis en attente chez le transporteur', T2: 'Réclamation en cours', T3: 'Rétractation et retour', T4: 'Erreur de produit : justificatifs',
  T5: 'Erreur de produit : prise en charge', T6: 'Livré non reçu : n° de commande', T7: 'Livré non reçu : vérifications', T8: 'Livré non reçu : litige accepté',
  T9: 'Demande de précision', T10: 'Commande en préparation', T11: 'Colis en acheminement', T12: 'Colis au point relais',
  T13: 'Commande trop avancée', T15: 'Question produit : réponse d’attente', T16: 'Produit défectueux : photos', T18: 'Partenariat : réponse d’attente',
  T19: 'Colis en acheminement : délai de livraison', T20: 'Frais de douane hors Union européenne', T21: 'Boutique physique et retrait sur place', T22: 'Obtenir les produits : commander sur le site',
  // Lot conversation L2 : point d'avancement d'une réclamation ouverte (nom du catalogue, core/catalogue-modeles.ts).
  T66: 'Où en est ma réclamation',
  // SUIVI-LIVRE-1126 (2026-11-26) : colis indiqué livré, lien de suivi pour vérifier (nom du catalogue, core/catalogue-modeles.ts).
  T150: 'Colis indiqué livré : lien de suivi pour vérifier',
  // NEGO-1201 (2026-12-01) : négociation commerciale, ombre seule (noms du catalogue, core/catalogue-modeles.ts).
  T160: 'Ambassadrice : programme complet', T161: 'Revendeur : prix professionnels', T162: 'Code de première commande', T163: 'Geste commercial : refus poli',
  T164: 'Formateur : trois questions', T165: 'Négociation : position inchangée',
  // FACTURE-1201 (2026-12-01) : n° de TVA ajouté à la commande.
  T170: 'Facture : n° de TVA ajouté à la commande',
  // MODELES-MANQUANTS-1202 (2026-12-02) : ombre seule (noms du catalogue, core/catalogue-modeles.ts).
  T180: 'Annulation trop tardive : retour demandé, remboursement à réception', T181: 'Colis non retiré revenu : réexpédition au choix', T182: 'Numéro d’une autre enseigne', T183: 'Article manquant sans numéro : numéro, pièces et attestations',
  // SUIVI-SANS-LIEN-1202 (2026-12-02) : ombre seule (noms du catalogue, core/catalogue-modeles.ts).
  T184: 'Colis en cours d’acheminement : sans lien de suivi', T185: 'Colis disponible au point relais : sans lien de suivi', T186: 'Colis indiqué livré : sans lien de suivi', T187: 'Colis pris en charge par le transporteur : sans mouvement ni date',
  // COLIS-BLOQUE-RUPTURE-1202 (2026-12-02) : rupture de stock lue, ombre seule (nom du catalogue, core/catalogue-modeles.ts).
  T38: 'Produit en rupture de stock',
  T24: 'Rappel : documents attendus',
  // Lot V6 : la réponse tirée de la base (code d'envoi BASE, jamais un modèle de la page /modeles : NOM_MODELE ne parcourt que MODELES) est nommée dans le rapport, le journal et les écrans.
  BASE: 'Réponse tirée de la base',
};
export const RECLAMATION_EQUIPE: Readonly<Record<string, string>> = {
  F1: 'colis immobile', F2: 'erreur de préparation', F3: 'livré non reçu', F4: 'erreur de préparation', F5: 'livré non reçu',
};

// Journal du jour (tranche 4, page /journal) : les lignes du rapport quotidien (store/journal-jour.ts, composerJournal), sur une journée de minuit à
// minuit (l'e-mail, lui, couvre de 20 h 15 à 20 h 15), avec un lien vers chaque demande ; ici, les mots de la page autour d'elles.
export const JOURNAL = {
  intro: 'Tout ce que le service a fait ce jour-là, ou aurait fait tant qu’il observe, de minuit à minuit. Le rapport du soir en donne le résumé, de 20 h 15 la veille à 20 h 15, quand son envoi est ouvert.',
  chargement: 'Chargement du journal',
  journeeDu: (jour: string) => `Journée du ${jour}.`,
  jourPrecedent: 'Jour précédent',
  jourSuivant: 'Jour suivant',
  revenirAujourdhui: 'Revenir à aujourd’hui',
  jourInconnu: 'Ce jour n’est pas reconnu : voici le journal d’aujourd’hui.',
  jourFutur: 'Ce jour n’est pas encore passé : voici le journal d’aujourd’hui.',
  attenteAujourdhui: 'Les demandes en attente et les réclamations à valider se lisent sur le journal d’aujourd’hui.',
  demandesConcernees: 'Demandes concernées',
  etAutres: (n: number) => `et ${n} autre${n > 1 ? 's' : ''}`,
  lectureImpossible: 'Le journal n’a pas pu être lu. Réessayez dans un instant.',
} as const;

// Ce que le service a fait ou aurait fait d'une demande (onglet « Traitées par le service », journal de la page). Le conditionnel dit ce qui n'est pas
// parti : « a envoyé » seulement quand une ligne d'envoi ou de réclamation existe ; « aurait » pour tout le reste, quel que soit le mode.
export const TRAITEMENT = {
  aEnvoye: (nom: string, quand: string) => `Le service a envoyé la réponse type « ${nom} » ${quand}.`,
  vaEnvoyer: (nom: string) => `Le service va envoyer la réponse type « ${nom} ».`,
  auraitEnvoye: (nom: string) => `Le service aurait envoyé la réponse type « ${nom} ».`,
  auraitRepondu: 'Le service aurait répondu seul.',
  aOuvert: (nom: string, quand: string) => `Le service a ouvert une réclamation Futurlog (${nom}) ${quand}.`,
  vaOuvrir: (nom: string) => `Le service va ouvrir une réclamation Futurlog (${nom}).`,
  auraitOuvert: (nom: string) => `Le service aurait ouvert une réclamation Futurlog (${nom}).`,
  auraitRelance: (nom: string) => `Le service aurait relancé Futurlog (${nom}).`,
  auraitLaisse: (raison: string | null) => `Le service l’aurait laissée à l’équipe${raison === null ? '' : ` : ${raison}`}.`,
  reponseVaPartir: 'Votre réponse va partir depuis l’application.',
  vousAvezRepondu: { gmail: (quand: string | null) => `Vous avez répondu dans Gmail${quand === null ? '' : ` ${quand}`}.`, application: (quand: string | null) => `Vous avez répondu depuis l’application${quand === null ? '' : ` ${quand}`}.` },
  // Journal « Ce que le service a fait ».
  rienDejaRepondu: (quand: string | null) => `Le service n’a rien fait : vous aviez déjà répondu dans Gmail${quand === null ? '' : ` ${quand}`}.`,
  luEtTrieAurait: (aurait: string) => `Le service a lu le message. ${aurait}`,
  sansVotreReponse: (aurait: string) => `Avant votre réponse : ${aurait.charAt(0).toLocaleLowerCase('fr-FR')}${aurait.slice(1)}`,
} as const;

// Sujet d'une demande, sans sujet lu (aucune lecture de message) : le même mot que la liste fermée.
export const SUJET_AUTRE = SUJETS.autre_sav;

// « En bref » (§3.3) : une phrase tirée du sujet, jamais rédigée par l'IA. Sujet « Autre » : pas de phrase (rien d'inventé).
export const EN_BREF: Record<string, string> = {
  suivi_colis: 'Elle demande où est son colis.',
  livre_non_recu: 'Son colis est indiqué livré, mais elle ne l’a pas reçu.',
  retractation: 'Elle veut renvoyer sa commande.',
  erreur_preparation: 'Elle a reçu un produit qui n’est pas le bon.',
  produit_defectueux: 'Elle signale un produit abîmé ou qui ne marche pas.',
  annulation: 'Elle veut annuler sa commande.',
  modification: 'Elle veut modifier sa commande.',
  facture: 'Elle demande une facture.',
  point_relais: 'Elle a une question sur son point relais.',
  suivi_retour: 'Elle demande où en est son retour.',
  question_avant_achat: 'Elle pose une question avant d’acheter.',
};

// Nombre de commandes d'une cliente : une seule règle pour la page d'une demande et la fiche (lib/fiche-cliente.ts `phraseCommandes`).
// Les annulées sont retirées du nombre et dites à part : « 6 commandes…, sans celle annulée ».
export const sansAnnulees = (n: number): string => (n === 0 ? '' : `, sans ${n === 1 ? 'celle annulée' : `les ${n} annulées`}`);

// Page d'une demande.
export const DEMANDE = {
  ongletNavigateur: (sujet: string) => `Demande, ${sujet} · SAV Brow.X`,
  ongletSansSujet: 'Demande · SAV Brow.X',
  ici: 'Vous êtes ici',
  titreSansNom: (sujet: string) => `Demande, ${sujet}`,
  enBref: 'En bref',
  // Réclamation Futurlog ouverte (revue de l'intégration, 2026-11-21) : visible et réglable par toute l'équipe, sur la page de la demande.
  reclamationTitre: (numero: string | null) => (numero === null ? 'Réclamation Futurlog' : `Réclamation Futurlog n° ${numero}`),
  reponsesFuturlogALire: (n: number) => (n === 1 ? 'Futurlog a répondu : lisez sa réponse dans Gmail.' : `Futurlog a répondu ${n} fois : lisez ses réponses dans Gmail.`),
  // Corrections de la vague 6 : réponse de Futurlog déjà prise en compte par le service (constat lu : renvoi préparé, adresse constatée), aucune autre à lire.
  reponsesFuturlogTraitees: (n: number) => (n === 1 ? 'Futurlog a répondu et le service a pris sa réponse en compte. Elle reste lisible dans Gmail.' : `Futurlog a répondu ${n} fois et le service a pris ses réponses en compte. Elles restent lisibles dans Gmail.`),
  reclamationSansReponse: 'Futurlog n’a pas encore répondu. Si c’est réglé autrement (colis livré, par exemple), vous pouvez le dire ici.',
  // Relances de la réclamation (décision de Brow.X du 2026-11-30 : « relance tous les 4 jours, autant de fois que nécessaire »), jours déjà mis en mots
  // (lib/demandes.ts jour). `simulees` : le service est en simulation, rien n'est parti chez Futurlog. `arret` : core/relance-futurlog.ts MotifSansRelance.
  relancesFuturlog: (r: { reelles: number; simulees: number; derniere: string | null; prochaine: string | null; arret: string | null }) => {
    const fois = (n: number) => (n === 1 ? 'une fois' : `${n} fois`);
    const faites = r.reelles > 0
      ? `Relancée ${fois(r.reelles)}, dernière relance le ${r.derniere ?? '?'}`
      : r.simulees > 0 ? `En simulation, elle aurait été relancée ${fois(r.simulees)}, dernière le ${r.derniere ?? '?'} (rien n’est parti chez Futurlog)` : 'Pas encore relancée';
    if (r.prochaine !== null) return `${faites}, prochaine le ${r.prochaine}.`;
    const pourquoi: Record<string, string> = {
      coupee: 'les relances sont coupées dans les réglages',
      plafond: 'le service s’arrête là, sans réponse de Futurlog : à vous de voir',
      relance_ambigue: 'une relance n’a peut-être pas abouti : vérifiez dans MyFuturLog',
      relance_refusee: 'Futurlog a refusé une relance : vérifiez dans MyFuturLog',
      repondu: 'Futurlog a répondu',
      gele: 'la demande est suivie par l’équipe',
      dossier_clos: 'la demande est close',
      reglee: 'la réclamation est réglée',
    };
    const raison = r.arret === null ? undefined : pourquoi[r.arret];
    return raison === undefined ? `${faites}.` : `${faites}. Aucune autre relance prévue : ${raison}.`;
  },
  caseReclamationReglee: 'J’ai lu la réponse de Futurlog et la demande est réglée',
  boutonReclamationReglee: 'Réclamation réglée',
  reclamationReglee: 'Réclamation réglée : elle ne compte plus comme ouverte, c’est noté au journal. La demande se fermera 30 jours après ce clic sans nouveau message. Rien n’est envoyé à Futurlog ni à la cliente.',
  // « Je » : l'équipier dit pourquoi il passe la main (raison tirée du motif, §4).
  laissee: (raison: string) => `Je vous la laisse : ${raison}.`,
  // Pièce jointe non demandée : le texte du message est lu (la pièce seulement pour un code ouvrable, G4, et sous ce motif elle a été refusée), la demande reste à l'équipe ; le sujet que la lecture a vu, quand les deux lectures s'accordent.
  texteParleDe: (sujet: string) => `Le texte parle de : ${sujet}.`,
  aEcrit: (quand: string) => `Elle a écrit ${quand}.`,
  // n : commandes lues, annulées retirées ; partiel : plus de commandes que la lecture n'en a lu (« au moins »).
  commandes: (n: number, annulees = 0, partiel = false) => (partiel
    ? `Elle a passé au moins ${n} commande${n > 1 ? 's' : ''} chez Brow.X.`
    : n === 1 && annulees === 0 ? 'C’est sa première commande chez Brow.X.' : `Elle a passé ${n} commande${n > 1 ? 's' : ''} chez Brow.X${sansAnnulees(annulees)}.`),
  // Conversation : messages de la cliente et nos réponses, du plus ancien au plus récent.
  conversation: 'La conversation',
  nous: 'Brow.X',
  cliente: 'La cliente',
  parService: 'réponse du service',
  parVous: 'réponse de l’équipe',
  dansGmail: 'écrite dans Gmail',
  pieceJointe: 'Pièce jointe',
  // Gmail indisponible : un message de la cliente lu par le service, sans heure de réception (la base ne la garde pas).
  texteNonLu: 'Un message de la cliente. Son texte s’affichera quand Gmail répondra.',
  // Conversation supprimée dans Gmail (404) : le texte n'existe plus, rien à réessayer.
  conversationSupprimee: 'Cette conversation a été supprimée dans Gmail : son texte n’existe plus. Ce que le service a fait reste ci-dessous. Si la demande est close, cliquez « C’est réglé ».',
  texteSupprime: 'Un message de la cliente, supprimé depuis dans Gmail.',
  autreExpediteur: 'Autre expéditeur',
  // Historique (réunion du 17/12) : qui a écrit, d'un coup d'œil ; une pastille de couleur constante par auteur.
  qui: { cliente: 'Cliente', equipe: 'Équipe', gmail: 'Équipe, dans Gmail', service: 'Service automatique', futurlog: 'Futurlog', aFuturlog: 'Brow.X à Futurlog', accuse: 'Réponse automatique', nous: 'Brow.X', autre: 'Autre expéditeur' },
  conversationVide: 'Aucun message pour l’instant.',
  clientesMelangees: (nom: string | null) => `Gmail a rangé ici les messages de deux clientes différentes. « Envoyer » répond à ${nom ?? 'la dernière'}. Répondez à l’autre depuis Gmail.`,
  conversationsNonLues: (n: number) => `${n} autre${n > 1 ? 's' : ''} conversation${n > 1 ? 's' : ''} non affichée${n > 1 ? 's' : ''}.`,
  // Ce que j'ai vérifié : seulement les faits qui ont une source.
  verifie: 'Ce que j’ai vérifié',
  commande: (numero: string, jour: string, etat: string) => `Commande ${numero} du ${jour}, ${etat}`,
  commandeSansEtat: (numero: string, jour: string) => `Commande ${numero} du ${jour}`,
  annulee: 'annulée',
  commandeAutreAdresse: (numero: string) => `La commande ${numero} n’est pas à son adresse e-mail`,
  commandeIntrouvable: (numero: string) => `Commande ${numero} introuvable dans Shopify`,
  remise: (transporteur: string, jour: string) => `Remise à ${transporteur} le ${jour}`,
  remiseSansNom: (jour: string) => `Remise au transporteur le ${jour}`,
  colisPrepare: 'Colis déjà préparé chez Futurlog : trop tard pour changer l’adresse, le point relais ou les produits',
  immobile: (jours: number) => `Pas de mouvement depuis ${jours} jours`,
  suiviInterrompu: (jours: number) => `Suivi interrompu chez Futurlog\u00a0: expédiée il y a ${jours}\u00a0jours, sans nouvelle étape`,
  mouvement: (jours: number) => (jours === 0 ? 'Dernier mouvement aujourd’hui' : `Dernier mouvement il y a ${jours} jour${jours > 1 ? 's' : ''}`),
  ticket: (etat: string, jour: string) => `${etat} le ${jour}`,
  futurlogVu: (quand: string) => `Futurlog vérifié ${quand}`,
  renvoi: (reference: string) => `Commande renvoyée sous le n° ${reference}\u00a0: le suivi ci-dessous est celui du renvoi`,
  livreFuturlog: (jour: string) => `Colis livré selon Futurlog, vu le ${jour}`,
  sourceShopify: 'Shopify, lu à l’instant',
  sourceFuturlog: 'Futurlog',
  sourceService: 'Service',
  sansCommande: 'Elle n’a cité aucune commande : rien à vérifier pour l’instant.',
  // Liaison avec sa fiche, ses commandes et ses autres demandes (lot « liaison »).
  voirSaFiche: 'Voir sa fiche',
  voirCommande: (numero: string) => `Voir la commande ${numero}`,
  autresDemandes: 'Ses autres demandes',
  // RATTACHEMENT-TARDIF-LECTURE (lot C) : une cliente qui récrit après la clôture d'une demande ouvre une demande liée à la précédente.
  suiteDe: 'Elle a récrit après la clôture d’une demande précédente.',
  voirPrecedente: 'Voir la demande précédente',
  repriseDans: 'Elle a récrit après la clôture de cette demande : la suite est dans une nouvelle demande.',
  voirSuite: 'Voir la nouvelle demande',
  // Ce que le service a fait : le résumé (panneau replié) ; le détail étape par étape est la frise (lib/vocabulaire-suivi.ts FRISE.titre).
  // Relecture du tour 2 : les deux titres étaient presque les mêmes ; les lignes disent ce qui s'est passé et pourquoi, en phrases entières.
  fait: 'Ce que le service a fait, en résumé',
  lu: 'Le service a lu le message et l’a classé.',
  laisseePourVous: 'Le service n’a pas répondu seul : la demande vous attend.',
  redigeeParIA: 'Aucune réponse type ne convenait : l’IA a écrit la réponse.',
  laisseePourVousRaison: (raison: string) => `Le service n’a pas répondu seul, la demande vous attend. Pourquoi : ${raison}.`,
  marqueeReglee: 'Votre équipe a cliqué « C’est réglé ».',
  rienFait: 'Rien pour l’instant.',
  // Répondre.
  repondre: 'Répondre',
  champ: 'Votre réponse',
  // REPONSE-PRETE-1216 : réponse préparée par le service à chaque passage, posée dans le champ, relue par l'équipe avant l'envoi.
  reponsePrete: 'Réponse préparée : relisez-la avant d’envoyer.',
  aVerifier: 'À vérifier :',
  aVerifierGlobal: { questions: 'plusieurs questions', mots: 'réponse longue' } as Record<string, string>,
  // GESTES-CONSEILLES-AFFICHES-1219 : ce que l'équipe fait d'habitude dans cette situation (codes gardés avec la réponse préparée). Le service ne fait rien de
  // lui-même : la ligne rappelle seulement le geste à faire, avec les boutons du dossier, avant d'envoyer.
  gestesConseilles: 'D’habitude, avant d’envoyer :',
  gesteConseille: {
    ticket_transporteur: 'une réclamation chez Futurlog', remboursement: 'le remboursement', annulation: 'l’annulation de la commande',
    modification_adresse: 'le changement d’adresse', renvoi: 'le renvoi du produit', geste_commercial: 'un geste commercial', facture: 'la facture',
  } as Record<string, string>,
  signature: 'Votre signature est déjà écrite en bas du message.',
  departImmediat: 'Votre réponse part dans quelques minutes. Juste avant, je relis la conversation : si la cliente a écrit entre-temps, rien ne part.',
  departTournee: 'Votre réponse partira avec la tournée de 11 h ou de 19 h 30. Juste avant, je relis la conversation : si la cliente a écrit entre-temps, rien ne part.',
  repondreA: 'Répondre à',
  // L'heure où le service l'a lu (la base ne garde pas l'heure de réception Gmail).
  sonMessage: (quand: string) => `Son message lu ${quand}`,
  // Date Gmail du message inconnue : l'heure de lecture du service, dite « lu » (jamais présentée comme la date du message).
  sonMessageLu: (quand: string) => `Son message a été lu ${quand}.`,
  enAttente: 'Votre réponse part dans quelques minutes.',
  enAttenteTournee: 'Votre réponse partira avec la tournée de 11 h ou de 19 h 30.',
  // Délai inconnu (page rechargée, lancement non confirmé) : aucun délai annoncé.
  enAttenteSansDelai: 'Votre réponse va partir. Vous pouvez encore l’annuler.',
  incertain: 'Je ne sais pas si votre réponse est partie : vérifiez dans Gmail, puis prévenez Simon avant de répondre de nouveau.',
  incertainAutre: 'Je ne sais pas si une réponse à cette cliente est partie : vérifiez dans Gmail, puis prévenez Simon.',
  reglagesIllisibles: 'Je n’arrive pas à lire les réglages. Par prudence, rien ne part.',
  // Prise de main (§3.3, secondaires).
  vousVousEnOccupez: 'Vous vous en occupez : je n’écris plus à cette cliente.',
  // Notification de « Je m'en occupe » : le geste garde son nom.
  mainPrise: 'Vous vous en occupez : je n’écris plus à cette cliente. Ses prochains messages arrivent dans « À vous de répondre ».',
  // Sujet d'une demande sans flux ni intention connue.
  sujetInconnu: 'Demande',
  // Notifications (une action garde son nom du bouton à la notification).
  envoiEnCours: 'Envoi en cours, il part dans quelques minutes.',
  envoiEnCoursTournee: `Envoi en cours. ${PHRASES.tournee}`,
  envoiAnnule: 'Envoi annulé.',
  dejaAnnule: 'Cette réponse était déjà annulée : rien ne part.',
  fermer: 'Fermer',
  notification: 'Notification',
  // Administration seulement (rendu côté serveur pour elle seule).
  detailsTechniques: 'Détails techniques',
} as const;

// Cause d'un refus d'envoi (lib/demandes.ts, causeRefusEnvoi) : chaque refus dit ce qui s'est vraiment passé et quoi faire.
export const REFUS_CAUSE = {
  nouveau_message: 'La cliente a écrit entre-temps. Relisez son message avant d’envoyer.',
  repondu_gmail: 'Une réponse a été écrite dans Gmail depuis son dernier message : rien ne part. Relisez la conversation dans Gmail.',
  deja_repondu: 'Une réponse est déjà partie depuis son dernier message : rien ne part.',
  destinataire: 'L’adresse de la cliente a changé dans la conversation : rien ne part. Prévenez Simon.',
  rebond: 'Un e-mail de cette conversation est revenu sans être remis : rien ne part. Vérifiez son adresse dans Gmail.',
  autre: 'Je ne trouve pas de message de la cliente auquel répondre dans cette conversation : rien ne part. Répondez depuis Gmail.',
  incertain: 'Je ne sais pas si une réponse à cette cliente est partie : vérifiez dans Gmail, puis prévenez Simon.',
  en_cours: 'Trop tard pour annuler : votre réponse est en train de partir.',
} as const;

// Une réponse de l'équipe dans « Ce que le service a fait » : au féminin (la réponse), ce qui s'est passé.
export const REPONSE_EQUIPE: Record<StatutEnvoiManuel, string> = {
  brouillon_prevu: 'Votre réponse est en préparation',
  planifie: 'Votre réponse va partir',
  prevu: 'Votre réponse est en train de partir',
  envoye: 'Votre réponse est partie',
  ambigu: 'Envoi non confirmé : vérifiez dans Gmail',
  echec: 'Votre réponse n’est pas partie',
  annule: 'Votre réponse a été annulée',
};

// --- Clientes, fiche et commande (lot U5, docs/ux-equipe.md §3.4 et §3.5) ---
// Titres et phrases fixes ; les phrases composées (rythme, demandes, Futurlog) sont dans lib/fiche-cliente.ts.
export const FICHE_CLIENTE = {
  titreCarnet: 'Clientes',
  chargementCarnet: 'Chargement des clientes',
  titreRythme: 'Rythme d’achat',
  titreAchats: 'Ce qu’elle achète',
  titreDemandes: 'Ses demandes',
  // CRM-FICHE-EMPREINTE-RELIEE : la fiche réunit les demandes de ses autres adresses quand Shopify les relie au même client (aucune adresse montrée).
  autresAdressesIncluses: 'Les demandes de ses autres adresses sont incluses.',
  // VUE CLIENT (lot C, 2026-11-19) : ce qui attend, et ses remboursements, sur sa fiche (components/suivi-cliente.tsx).
  titreSuivi: 'Ce qui attend, et ses remboursements',
  rienEnAttente: 'Rien n’attend pour elle : ni réponse, ni Futurlog, ni geste de votre part.',
  titreRemboursements: 'Ses remboursements',
  aucunRemboursement: 'Aucun remboursement préparé pour elle.',
  remboursement: (commande: string, montant: string | null) => `Commande ${commande}${montant === null ? '' : ` · ${montant}`}`,
  ilYa: (j: number) => (j === 0 ? 'aujourd’hui' : j === 1 ? 'il y a 1 jour' : `il y a ${j} jours`),
  voirDemande: 'Voir la demande',
  suiviIllisible: 'Ce qui attend n’a pas pu être lu. Rechargez la page.',
  titreCommandes: 'Ses commandes',
  titreCommande: 'La commande',
  titreExpedition: 'Expédition',
  titreDemandesLiees: 'Demandes liées',
  professionnelle: 'Professionnelle',
  ouvrirShopify: 'Ouvrir dans Shopify',
  rachatTousLes: 'Elle rachète environ tous les',
  rachatChaqueJour: 'Elle rachète presque chaque jour.',
  auraitDu: 'Elle aurait dû recommander vers le',
  attendue: 'Prochaine commande attendue vers le',
  unSeulAchat: 'Une seule commande : pas encore de rythme d’achat.',
  aucunAchat: 'Aucune commande pour l’instant.',
  aujourdhui: 'aujourd’hui',
  aucuneDemande: 'Aucune demande depuis que je lis vos e-mails.',
  aucuneDemandeLiee: 'Aucune demande ne cite cette commande.',
  aucunProduit: 'Aucun produit lu sur ses commandes.',
  futurlogVerifie: 'Futurlog vérifié',
  retourEnCours: 'retour en cours',
  retourTermine: 'retour terminé',
  retourRefuse: 'retour refusé',
  retourAnnule: 'retour annulé',
  remboursee: 'remboursée',
  annulee: 'annulée',
  transporteurPasEncore: 'pas encore remise au transporteur',
  transporteurInconnu: 'transporteur pas encore connu',
  futurlogFenetre: 'Futurlog ne suit que les commandes des 60 derniers jours.',
  futurlogTropAncienne: 'Commande de plus de 60 jours : Futurlog ne la suit plus.',
  futurlogAnnulee: 'Commande annulée : rien à expédier.',
  sansRythme: 'Ses commandes sont trop rapprochées pour en tirer un rythme.',
  selonCompte: 'selon son compte Shopify',
  nonCherchee: 'Cliente',
  nonChercheePhrase: 'Aucune commande citée dans ses messages : je ne peux pas la retrouver dans Shopify.',
  sansNom: 'Cliente sans nom',
  nonRetrouvee: 'Cliente non retrouvée dans Shopify',
  nonRetrouveePhrase: 'Aucune commande citée dans ses messages n’est à son adresse dans Shopify.',
  sansComptePhrase: 'Elle a commandé sans créer de compte : je n’ai que ses demandes.',
  aucuneCliente: 'Aucune cliente dans ce groupe avec ce filtre.',
  derniereCommande: 'Dernière commande',
  toutes: 'toutes',
  filtrer: 'Filtrer',
  pageSuivante: 'Page suivante',
  premierePage: 'Première page',
  commandesPlusAnciennes: 'Seules ses commandes les plus récentes sont lues.',
  commandesExactes: (n: number) => (n === 1 ? 'Seulement celles qui ont commandé une seule fois.' : `Seulement celles qui ont commandé ${n} fois.`),
  retirerFiltre: 'Retirer',
  commandesMin: (n: number) => `Au moins ${n} commande${n > 1 ? 's' : ''}.`,
  depenseMin: (n: number) => `Au moins ${n.toLocaleString('fr-FR')}\u00a0€ dépensés.`,
  preparerSansFiltres: (onglet: string) => `L’e-mail ira à toutes les clientes de l’onglet « ${onglet} », sans les filtres choisis ici.`,
  // État de ses demandes (spec « états et filtres », lot C : lib/fiche-cliente.ts phraseDemandes, carnet de l'équipe).
  // Une seule demande : « 1 demande, réglée. » ; plusieurs : « 4 demandes pour 8 commandes : 1 à vous de répondre, 1 en cours, 2 réglées. »
  etatUneDemande: { aVous: 'à vous de répondre', enCours: 'en cours', reglee: 'réglée', autre: 'autre demande' },
  colDemandes: 'Demandes',
  limiteCarnet: 'Seules les demandes envoyées depuis l’adresse de la cliente sont comptées ici ; sa fiche compte aussi ses autres adresses.',
} as const;

// --- Lot U3 : écran Aujourd'hui (clés ajoutées en fin de fichier ; phrases composées : lib/aujourdhui.ts, testées par lib/aujourdhui.spec.ts) ---
export const AUJOURDHUI = {
  bonjour: 'Bonjour',
  voirJournal: 'Voir le journal du jour : tout ce que le service a fait',
  titreAVous: 'À vous de répondre',
  voirToutes: (n: number) => `Voir les ${n}`,
  // Lien d'une ligne : le bouton garde son nom, la cliente est lue par le lecteur d'écran seulement (« Lire et répondre à Camille Exemple »).
  // Nom inconnu (null : indisponible, sans compte, pas encore lu) : « à cette demande », jamais « à Nom indisponible ».
  aCliente: (nom: string | null) => (nom === null ? ' à cette demande' : ` à ${nom}`),
  pourCliente: (nom: string | null) => (nom === null ? ' pour cette demande' : ` pour ${nom}`),
  // Le dernier message envoyé de la conversation vient de l'équipe, après la demande : il reste à dire « C'est réglé ».
  reponduDansGmail: 'Vous avez répondu dans Gmail',
  // Demandes en attente sans page (conversation rattachée à aucune demande) : l'équipe n'a aucun geste possible, elles sont dites, pas nommées.
  // `seule` : aucune demande nommée au-dessus (ni « autre » ni « aussi »).
  sansPage: (n: number, seule: boolean) => {
    if (seule) return n === 1 ? 'Une demande attend Simon\u202f: il doit la régler lui-même.' : `${n} demandes attendent Simon\u202f: il doit les régler lui-même.`;
    return n === 1 ? 'Une autre demande attend aussi\u202f: Simon doit la régler lui-même.' : `${n} autres demandes attendent aussi\u202f: Simon doit les régler lui-même.`;
  },
  etAutres: (n: number) => `et ${n} autre${n > 1 ? 's' : ''}`,
  depuis24h: 'Depuis 24\u00a0h',
  aucunEmail: 'Depuis 24\u00a0h, je n’ai reçu aucun e-mail.',
  repondueSeuleAucune: 'Je n’ai encore répondu seule à aucune cliente.',
  aLInstant: 'à l’instant',
  hier: 'hier',
  ilYa: (duree: string) => `il y a ${duree}`,
  // Date Gmail du message inconnue : depuis quand le service l'a lu, dit « lue » (la même règle que la liste des demandes).
  lueIlYa: (age: string) => `lue ${age}`,
  ventes: 'Ventes des 30 derniers jours',
  ventesPlus: (ecart: string) => `${ecart} de plus que les 30\u00a0jours d’avant`,
  ventesMoins: (ecart: string) => `${ecart} de moins que les 30\u00a0jours d’avant`,
  ventesAutant: 'Autant que les 30\u00a0jours d’avant',
  colisAucun: (enRoute: number, seuil: number) => `Aucun colis immobile depuis ${seuil}\u00a0jours, sur ${enRoute} en chemin`,
  colisInterrompu: (n: number, jours: number) => `Suivi interrompu chez Futurlog\u00a0: ${n} colis expédié${n > 1 ? 's' : ''} il y a plus de ${jours}\u00a0jours sans nouvelle étape`,
  colisEnlevements: (n: number) => `${n} enlèvement${n > 1 ? 's' : ''} à l’entrepôt écarté${n > 1 ? 's' : ''} (sans suivi)`,
  colisVerifie: (quand: string) => `Futurlog vérifié ${quand}`,
  lesVoir: 'Les voir',
  reperes: 'Ventes et colis',
  journee: 'Ma journée',
} as const;

// --- Lot U6 : Mes chiffres (§3.6) et E-mails clientes (§3.7) ---
// Phrases fixes des deux écrans ; les phrases à nombres sont composées par lib/business.ts (fonctions testées, mêmes règles).

// Suite du nom d'un groupe filtré par sa dernière commande (« Pros sans commande depuis 90 jours »).
export const DERNIERE_COMMANDE_GROUPE: Record<string, string> = {
  moins_30j: 'qui ont commandé ces 30 derniers jours',
  moins_90j: 'qui ont commandé ces 90 derniers jours',
  moins_365j: 'qui ont commandé ces 12 derniers mois',
  plus_90j: 'sans commande depuis 90 jours',
  plus_180j: 'sans commande depuis 6 mois',
  plus_365j: 'sans commande depuis un an',
  entre_60j_180j: 'dont la dernière commande a 2 à 6 mois',
  entre_90j_365j: 'dont la dernière commande a 3 à 12 mois',
};

// Groupe restreint à une seule commande (« Nouvelles sans 2e achat ») : suite du nom, et ce que la définition ajoute.
export const GROUPE_UNE_COMMANDE = { nom: 'sans 2e achat', definition: 'une seule commande' } as const;

// Chantier « Mes chiffres », lot P : groupes ajoutés pour /emails (nom et définition ; les trois groupes déjà là gardent les leurs, composés
// par lib/business.ts) et phrase d'angle de chaque groupe. Les angles sont des suggestions à valider par Myriam et Cindy, jamais du texte envoyé.
export const GROUPES_EMAIL_EQUIPE: Record<string, { nom: string; definition: string }> = {
  'acheteurs:ralentissent': { nom: 'Fidèles qui ralentissent', definition: '2 commandes ou plus, la dernière il y a 2 à 6 mois' },
  'grands_comptes:sommeil': { nom: 'Fortes valeurs en sommeil', definition: 'montant dépensé au-dessus du seuil, 2 commandes ou plus, la dernière il y a plus de 3 mois' },
  'acheteurs:une_commande_3_12_mois': { nom: 'Une seule commande, il y a 3 à 12 mois', definition: 'une seule commande, passée il y a 3 à 12 mois' },
  'fideles:actives': { nom: 'Fidèles actives', definition: '3 commandes ou plus, la dernière il y a moins de 3 mois' },
  reachat_produit: { nom: 'Réachat d’un produit', definition: 'ont acheté ce produit il y a à peu près le délai habituel entre deux achats' },
  paniers_abandonnes: { nom: 'Paniers abandonnés (compte seul)', definition: 'paniers commencés et pas finis' },
};
export const ANGLES_GROUPES_EMAIL: Record<string, string> = {
  a_risque: 'Leur rappeler ce qu’elles aimaient et leur proposer une nouveauté',
  'acheteurs:ralentissent': 'Rappeler le produit qu’elles rachètent d’habitude',
  'grands_comptes:sommeil': 'Un mot personnel, sans remise d’office',
  'acheteurs:une_commande_3_12_mois': 'Leur proposer le produit qui va avec leur premier achat',
  'nouveaux:une_commande': 'Les remercier et leur présenter le reste de la gamme',
  'pros:plus_90j': 'Prendre des nouvelles et proposer un réassort',
  'fideles:actives': 'Les remercier et leur donner une avant-première',
  reachat_produit: 'Rappeler que c’est le moment de recommander',
};

export const CHIFFRES_EQUIPE = {
  titre: 'Mes chiffres',
  periode: '30 derniers jours',
  ventes: 'Ventes',
  commandes: 'Commandes',
  panier: 'Panier moyen',
  demandes: 'Demandes SAV',
  quiRelancer: 'Qui relancer',
  quiRelancerPhrase: 'Les groupes à qui un e-mail peut redonner envie de commander.',
  voir: 'Voir',
  pourquoi: 'Pourquoi elles écrivent',
  pourquoiVide: 'Aucune demande ces 30 derniers jours.',
  monte: 'Ce qui monte',
  baisse: 'Ce qui baisse',
  monteBaisse: 'Ce qui monte, ce qui baisse',
  monteBaissePhrase: 'Unités vendues ces 30 jours, contre les 30 jours d’avant.',
  rienNeMonte: 'Aucun produit ne se vend mieux que pendant les 30 jours d’avant.',
  rienNeBaisse: 'Aucun produit ne se vend moins bien que pendant les 30 jours d’avant.',
  lignesTronquees: 'Certaines grandes commandes ne sont lues qu’en partie : ces quantités sont un minimum.',
  partiel: 'calcul partiel',
  sansComparaison: 'pas de comparaison possible',
  demandesIllisibles: 'Je n’arrive pas à lire les demandes. Réessayez dans une minute.',
  administration: 'Détails de la boutique',
  detailsTechniques: 'Détails techniques',
} as const;

export const EMAILS_EQUIPE = {
  titre: 'E-mails clientes',
  phrase: 'Je choisis le groupe et je compte les clientes. Shopify Email envoie, et gère les désinscriptions.',
  etapeGroupe: 'Le groupe',
  etapeQui: 'Qui le recevra',
  etapeShopify: 'Dans Shopify',
  etapeResultat: 'Le résultat',
  choisirGroupe: 'Choisir ce groupe',
  groupe: 'Groupe',
  optionVide: 'Choisir un groupe',
  sansGroupe: 'Choisissez d’abord le groupe à qui écrire.',
  groupeVide: 'Ce groupe est vide aujourd’hui : il n’y a personne à qui écrire.',
  prosVide: 'Aucune cliente n’a l’étiquette pro dans Shopify. Dites à Simon quelle étiquette vous utilisez.',
  groupeHorsListe: 'Ce groupe n’est pas dans la liste. Choisissez-en un ci-dessus.',
  ouvrirShopifyEmail: 'Ouvrir Shopify Email',
  groupeAbsentShopify: 'S’il n’apparaît pas dans la liste, Simon le crée dans Shopify : une fois suffit.',
  adresseAbsente: 'L’adresse de votre boutique Shopify n’est pas encore réglée. Prévenez Simon.',
  personneNAccepte: 'Personne dans ce groupe n’accepte les e-mails : Shopify n’enverrait rien.',
  resultatShopify: 'Shopify Email compte lui-même les commandes passées après votre e-mail. Ouvrez l’e-mail envoyé dans Shopify Email pour voir son rapport : les chiffres peuvent mettre 24 heures à arriver.',
  voirRapports: 'Voir les rapports dans Shopify Email',
  rienNePart: 'Rien ne part d’ici : l’envoi se fait dans Shopify Email.',
  rienTantQueVide: 'Rien à faire ici tant que le groupe est vide.',
  apercuQui: 'Je compte celles qui acceptent les e-mails.',
  apercuShopify: 'Vous écrivez et envoyez l’e-mail dans Shopify Email.',
  apercuResultat: 'Shopify Email compte les commandes passées après votre e-mail.',
  nouvelOnglet: '(s’ouvre dans un nouvel onglet)',
  // Chantier « Mes chiffres », lot P
  chevauchement: 'Une cliente peut être dans deux groupes. Ne pas écrire à deux groupes le même jour.',
  angleTitre: 'Idée de message, à valider par Myriam et Cindy',
  etiquetteAConfirmer: 'Étiquette à confirmer',
  produitChoisi: 'Groupe préparé depuis la fiche d’un produit.',
  autreGroupe: 'Choisir un autre groupe',
  paniersTitre: 'Paniers abandonnés (compte seul)',
  paniersPhrase: 'Ici, un compte seulement : il n’y a pas de groupe à préparer. Vérifiez d’abord l’automatisation de panier déjà active dans Shopify, pour ne pas envoyer deux fois le même message.',
  reachatInclutRacheteuses: 'Ce compte inclut aussi des clientes qui ont déjà racheté ce produit.',
  groupeReachatAbsent: 'Ce groupe est propre à un produit : il n’existe pas d’avance dans Shopify, Simon doit le créer pour ce produit.',
} as const;

// Liste déroulante « Dernière commande » de la page Clientes : un libellé par période de PERIODES_DERNIERE (le type refuse une clé oubliée).
export const PERIODES_DERNIERE_LIBELLES: Record<PeriodeDerniere, string> = {
  moins_30j: 'il y a moins de 30 jours', moins_90j: 'il y a moins de 90 jours', moins_365j: 'il y a moins d’un an',
  plus_90j: 'il y a plus de 90 jours', plus_180j: 'il y a plus de 180 jours', plus_365j: 'il y a plus d’un an',
  entre_60j_180j: 'il y a 2 à 6 mois', entre_90j_365j: 'il y a 3 à 12 mois',
};

// --- Lot U7 : Réglages et Réponses types de l'équipe (docs/ux-equipe.md §3.8 et §3.8 bis ; clés ajoutées en fin de fichier) ---
// Chaque geste garde son nom du bouton au message de retour : « Mettre en pause » → « Le service est en pause », « Couper » → « coupés ».
const plurielU7 = (n: number) => (n > 1 ? 's' : '');
export const REGLAGES_EQUIPE = {
  // Lot 3 : délai avant la relance unique de la cliente (une question restée sans réponse). Aujourd'hui, la relance n'est que simulée.
  relance: 'Relance de la cliente',
  // Revue de l'intégration (constat 22) : refus d'une phrase Futurlog (core/futurlog-mail.ts phraseValide, FORMULES_MAX ; un doublon replié est refusé
  // par validerReglage). La saisie refusée revient dans le formulaire (changerPhrases, useActionState) : le texte « saisieGardeeFuturlog » s'y ajoute.
  refusFormulesFuturlog: 'Refusé, rien n’a changé : chaque phrase fait de 6 à 120 caractères, sans chiffre, une seule fois ; 10 phrases au plus.',
  refusSeparateurFuturlog: 'Refusé, rien n’a changé : une seule ligne de 6 à 120 caractères, sans chiffre.',
  saisieGardeeFuturlog: 'Votre saisie est gardée dans le champ.',
  relancePhrase: 'Quand une cliente ne répond pas à une question, le service la relancera une seule fois, après ce délai. La relance elle-même est le réglage « Relance unique de la cliente », coupée tant que Simon ne l’ouvre pas.',
  relanceJours: (n: number) => `${n} jour${n > 1 ? 's' : ''} ouvré${n > 1 ? 's' : ''}`,
  parDefaut: '(par défaut)',
  relanceIllisible: 'Délai illisible : le délai par défaut s’applique',
  relanceChamp: 'Délai en jours ouvrés (1 à 30)',
  relanceConfirmer: 'Je confirme le nouveau délai avant la relance.',
  relanceBouton: 'Changer le délai',
  service: 'Le service',
  parSujet: 'Par sujet',
  confirmerPause: 'Plus rien ne part, ni mes réponses ni les vôtres. Seul Simon peut relancer.',
  ouiPause: 'Oui, mettre en pause',
  annuler: 'Annuler',
  envois: 'Vos envois depuis l’application',
  ouverts: 'Ouverts',
  coupes: 'Coupés',
  enPause: 'En pause',
  envoisPausePhrase: 'Vos réponses ne partent pas tant que le service est en pause.',
  envoisOuvertsPhrase: 'Les réponses que vous écrivez dans une demande partent à la cliente.',
  envoisCoupesPhrase: 'Vos réponses ne partent pas. Seul Simon peut rouvrir vos envois.',
  couper: 'Couper',
  ouiCouper: 'Oui, couper',
  confirmerCouperEnvois: 'Vos prochaines réponses ne partiront plus. Celles déjà en attente restent en attente. Seul Simon peut rouvrir.',
  agent: 'Demander à l’agent',
  agentOuvert: 'Ouvert',
  agentCoupe: 'Coupé',
  // Ne promettre que ce qui existe (contre-revue U7) : depuis P1 et D1, l'agent est dans la barre du haut, sur Aujourd'hui et sur la page d'une demande (lot U8).
  agentOuvertPhrase: 'Il répond à vos questions dans la barre du haut, sur Aujourd’hui et sur la page d’une demande, sans rien faire à votre place.',
  agentCoupePhrase: 'Il ne répondra pas aux questions. Seul Simon peut l’ouvrir.',
  confirmerCouperAgent: 'L’agent ne répondra pas à vos questions. Seul Simon peut le rouvrir.',
  // Parcours réel du lot K/V (défaut 3) : « Proposer une réponse » tirée de ce que le service sait (geste_reponse_base). Trois positions :
  // coupée, préparée puis confirmée (la réponse est insérée, elle ne part qu'au clic Envoyer), ou automatique (H13, fin : le service l'envoie seul
  // à la place de la réponse d'attente, dans les plafonds ; lib/actions-reglages.ts rangeeReponseBase).
  reponseBase: 'Réponses tirées de ce que le service sait',
  reponseBaseCoupee: 'Coupées',
  reponseBaseConfirmee: 'Préparées, à confirmer',
  reponseBaseAuto: 'Envoyées seules',
  reponseBaseCoupeePhrase: '« Proposer une réponse » n’utilise pas ce que le service sait. Seul Simon peut l’ouvrir.',
  reponseBaseConfirmeePhrase: '« Proposer une réponse » peut insérer une réponse tirée de ce que le service sait. Elle ne part que si vous cliquez sur Envoyer.',
  reponseBaseAutoPhrase: 'Pour une question sur un produit, le service envoie seul une réponse tirée de ce qu’il sait, dans les plafonds fixés par Simon. Sinon il envoie la réponse d’attente, comme avant.',
  confirmerCouperReponseBase: 'Plus aucune réponse ne sera tirée de ce que le service sait : ni avec « Proposer une réponse », ni envoyée seule. Seul Simon peut le rouvrir.',
  reponseBaseIllisible: 'Je n’arrive pas à lire ce réglage. Par prudence, considérez qu’il est coupé.',
  usageTitre: 'Aujourd’hui',
  // Usage du jour, lu dans le journal des questions (codes seulement) : jamais « jeton », la part du volume se dit en pourcentage.
  usagePersonne: (posees: number, plafond: number) => `Vous avez posé ${posees} question${plurielU7(posees)} sur ${plafond} permise${plurielU7(plafond)} par personne et par jour.`,
  usageEquipe: (n: number) => (n === 0 ? 'L’équipe ne lui a encore rien demandé.' : `L’équipe lui a posé ${n} question${plurielU7(n)} en tout.`),
  usageIllisible: 'Je n’arrive pas à lire les questions du jour.',
  reponsesTypes: 'Réponses types',
  textes: (n: number, modifies: number) => `${n} texte${plurielU7(n)}${modifies === 0 ? '' : `, dont ${modifies} modifié${plurielU7(modifies)}`}`,
  lesVoir: 'Les voir',
  signature: 'Votre signature',
  signaturePhrase: 'Écrite d’avance au bas de chaque réponse que vous préparez dans une demande. Pour la changer, demandez à Simon.',
  illisible: 'Je n’arrive pas à lire ce réglage. Par prudence, considérez que rien ne part.',
  agentIllisible: 'Je n’arrive pas à lire ce réglage. Par prudence, l’agent est coupé.',
  // Administration : où se trouve le geste réservé, dans les sections techniques de la même page.
  versTechnique: 'Réglages techniques, plus bas',
  techniques: 'Réglages techniques',
} as const;
// Retour d'un geste de la page (?fait=<clé>), dans les mots du bouton ; une autre clé : « C'est enregistré. ».
export const FAIT_REGLAGE_EQUIPE: Record<string, string> = {
  // La phrase du service (juste dessous) dit déjà « rien ne part, seul Simon peut le relancer » : le retour ne la répète pas.
  interrupteur_arret: 'C’est fait.',
  envoi_manuel_actif: 'Vos envois sont coupés. Seul Simon peut les rouvrir.',
  agent_actif: 'L’agent est coupé. Seul Simon peut le rouvrir.',
  relance_delai_jours_ouvres: 'Le nouveau délai est enregistré.',
  cloture_apres_relance_jours_ouvres: 'Le nouveau délai est enregistré.',
  relance_cliente: 'La relance de la cliente est coupée. Seul Simon peut la rouvrir.',
  reponse_reclamation_en_cours: 'Les réponses sur une réclamation sont coupées. Seul Simon peut les rouvrir.',
  cloture_sur_remerciement: 'Un « Merci » seul revient chez vous. Seul Simon peut rouvrir cette règle.',
  fin_attente_sans_reponse: 'Une demande restée sans réponse vous reviendra. Seul Simon peut remettre « La demande se termine ».',
  geste_annulation: 'Les annulations sont coupées. Seul Simon peut les rouvrir.',
  geste_adresse: 'Les changements d’adresse sont coupés. Seul Simon peut les rouvrir.',
  geste_renvoi: 'Les renvois sont coupés. Seul Simon peut les rouvrir.',
  geste_tva: 'Les ajouts de numéro de TVA sont coupés. Seul Simon peut les rouvrir.',
  geste_retour: 'Les demandes de retour du colis sont coupées. Seul Simon peut les rouvrir.',
};
export const FAIT_REGLAGE_AUTRE = 'C’est enregistré.';
export const INCHANGE_REGLAGE = 'Rien à changer : c’était déjà fait.';

// Réponses types (§3.8 bis) : le nom de chaque texte, jamais son code ; les informations remplies pour chaque cliente, en marqueurs.
export const REPONSES_TYPES = {
  titre: 'Réponses types',
  intro: 'Les textes des réponses à vos clientes, rangés par sujet. Ouvrez-en un pour le corriger.',
  // Tous les sujets en observation : rien ne part seul (phrase d'état, lib/etat-service.ts).
  introObserve: 'J’observe pour l’instant : aucun de ces textes ne part seul.',
  texteOrigine: 'Texte d’origine',
  modifiee: (date: string, qui: string) => `Modifié le ${date} par ${qui}`,
  objet: 'Objet de l’e-mail',
  objetConversation: 'Réponse dans la même conversation que la cliente',
  champ: 'Texte de la réponse',
  aide: 'Les cases grises sont remplies pour chaque cliente. Elles ne se tapent pas : écrivez autour. « Ajouter » en pose une là où se trouve le curseur.',
  // Parcours réel (2026-11-18, défaut 6) : les cases « À renseigner » sont orange, et se remplissent par leur champ, pas dans le texte.
  aideValeurs: 'Les cases orange « À renseigner » ne se tapent pas non plus : écrivez leur valeur dans son champ, sous le texte.',
  ajouter: 'Ajouter un champ',
  effet: 'Ce texte remplacera l’ancien pour les prochaines réponses, y compris celles du service. La signature se remet toute seule.',
  enregistrer: 'Enregistrer',
  enregistrement: 'Enregistrement…',
  annuler: 'Annuler',
  enregistre: 'Enregistré. Les prochaines réponses utilisent ce texte.',
  identique: 'Rien n’a changé : le texte est le même qu’avant.',
  revenu: 'Le texte d’origine est revenu.',
  // MODELES-APERCU-EQUIPE (lot C, 2026-11-19) : aperçu avant d'enregistrer, rien n'est écrit.
  voir: 'Voir comme la cliente',
  voirEnCours: 'Préparation de l’aperçu…',
  apercuTitre: 'Ce que la cliente lira',
  apercuAide: 'Les cases sont remplies avec un exemple. Rien n’est enregistré.',
  apercuObjetFil: 'Réponse dans la même conversation que la cliente',
  parVous: 'vous',
  parSimon: 'Simon',
  parEquipe: 'l’équipe',
} as const;
// « Partir d'une réponse enregistrée » (/modeles/[code], H12 c) : le texte d'une réponse de l'équipe remplit l'éditeur ; une information qu'une
// réponse type ne peut pas recevoir est refusée en mots.
export const DEPART_REPONSE = {
  titre: 'Partir d’une réponse enregistrée',
  choisir: 'Choisir une réponse',
  reprendre: 'Utiliser ce texte',
  aide: 'Choisir une réponse montre son texte. «\u00a0Utiliser ce texte\u00a0» le met à la place du texte ci-dessous ; rien n’est enregistré avant «\u00a0Enregistrer\u00a0».',
  reprise: (titre: string) => `Texte repris de «\u00a0${titre}\u00a0». Pas encore enregistré : cochez la case, puis cliquez sur «\u00a0Enregistrer\u00a0».`,
  sans: (noms: readonly string[]) => `Cette réponse contient ${noms.length > 1 ? 'des informations' : 'une information'} que ce texte ne peut pas recevoir : ${noms.join(', ')}. Retirez-les de la réponse enregistrée ou écrivez le texte ici.`,
  variables: { nom: 'nom de la cliente', email: 'adresse e-mail', telephone: 'n° de téléphone', adresse: 'adresse postale', numero_suivi: 'n° de suivi' } as Record<string, string>,
} as const;
// Libellé de chaque information remplie à l'envoi (variables des messages, core/modeles.ts VARIABLES_PERMISES).
export const VARIABLES_EQUIPE: Record<string, string> = {
  prenom: 'prénom de la cliente',
  numero_commande: 'n° de commande',
  lien_portail: 'lien du portail de retour',
  lien_suivi: 'lien de suivi du colis',
  // Catalogue H10 (tranche 3a) : informations des autres réponses types, remplies pour chaque cliente le jour où elles auront une source.
  nom_formation: 'nom de la formation', nom_produit: 'nom du produit', objet_remboursement: 'ce qui est remboursé', montant_rembourse: 'montant remboursé',
  date_remboursement: 'date du remboursement', montant_geste: 'montant du bon d’achat', code_promo: 'code promo', numero_commande_renvoi: 'n° de la commande de renvoi',
  articles_renvoyes: 'articles renvoyés', pays_livraison: 'pays de livraison', articles_manquants: 'articles manquants', tarif_reexpedition: 'prix de la réexpédition',
  montant_complement: 'montant du complément', transporteur: 'transporteur', commandes_concernees: 'commandes concernées', retour_colis: 'moment du remboursement',
  lien_bordereau: 'lien du bordereau de retour', interlocuteurs: 'interlocuteurs de la réclamation', nom_kit: 'nom du kit', nom_lot: 'nom du lot',
};
// Refus du texte d'une réponse type, en mots : ce qui ne va pas et quoi faire (erreurs du parseur, core/modeles.ts ErreurModele).
export const REFUS_TEXTE_EQUIPE = {
  videOuLong: 'Le texte est vide ou trop long. Corrigez-le.',
  donnee: (quoi: string) => `Le texte contient en clair ${quoi}. Une réponse type sert à toutes les clientes : retirez ${quoi.includes(' et ') ? 'ces données' : 'cette donnée'}.`,
  donnees: { adresse_email: 'une adresse e-mail', telephone: 'un n° de téléphone', numero_commande: 'un n° de commande' } as Record<string, string>,
  signes: 'Les accolades et les crochets ne peuvent pas être tapés dans le texte. Retirez-les.',
  prenomHorsBonjour: 'Le prénom de la cliente ne peut aller que dans la première ligne, « Bonjour …, ». Déplacez-le.',
  nonDisponible: (noms: string) => `Cette information n’est pas connue pour cette réponse : ${noms}. Retirez-la.`,
  forme: 'Le texte n’a pas la bonne forme. Vérifiez qu’aucune case grise n’a été retirée, puis réessayez.',
  // Décision G2 du 2026-11-16 : toute réponse type finit par cette signature (core/modeles.ts SIGNATURE_MODELE).
  signature: 'La dernière ligne doit rester « L’équipe Brow.X Professionnel ✨ ». Remettez-la, puis réessayez.',
  confirmation: 'Cochez la case de confirmation pour enregistrer.',
  cloture: 'Le texte contient trois accents graves de suite, qui ne peuvent pas être tapés. Retirez-les.',
  numeroUneFois: 'Le n° de commande doit figurer une seule fois dans ce texte, sur sa ligne d’origine : sans n° connu, cette ligne est remplacée. Retirez le n° ajouté, ou remettez celui d’origine.',
  // H11 (2026-11-17) : l'équipe enregistre tous les textes, même quand le sujet répond seul ; l'enregistrement vaut validation.
  marqueurInconnu: 'Une case « à renseigner » de ce texte n’est pas prévue pour cette réponse. Retirez-la, puis réessayez.',
  // Revue de la tranche 3a : une case « à renseigner » retirée sans valeur laisserait un trou dans la phrase.
  valeurEffacee: 'Une case « à renseigner » a été retirée sans valeur : la phrase aurait un trou. Annulez, puis écrivez la valeur dans son champ sous le texte.',
  valeurHorsCase: 'Une case « à renseigner » a disparu du texte. Annulez, puis écrivez la valeur dans son champ sous le texte : elle y est vérifiée.',
  fragment: 'Le texte contient « à renseigner » écrit à la main. Écrivez la valeur à la place, ou annulez.',
  lien: 'Un lien doit commencer par « https:// ». Corrigez-le.',
  // Parcours réel de /modeles (2026-11-18) : valeur sans borne, adresse dans une valeur qui n'est pas un lien, saisie vide, validation d'un texte incomplet.
  valeurLongue: (max: number, lien: number) => `Une valeur est trop longue : ${max} signes au plus, ${lien} pour un lien. Raccourcissez-la.`,
  valeurAdresse: 'Une adresse internet ne peut aller que dans un champ de lien. Retirez-la de cette valeur.',
  valeurVide: 'Aucune valeur n’a été écrite. Écrivez-la dans son champ sous le texte, puis enregistrez.',
  aCompleterValidation: REFUS_TEXTE_EQUIPE_A_COMPLETER,
  balise: 'Le texte contient des signes « < … > », qui partiraient tels quels. Retirez-les.',
  datePromise: 'Le texte promet un jour de livraison (« demain », « garanti »…). Nous ne promettons jamais de date : retirez cette promesse.',
} as const;

// --- Tranche 3a (décisions H9, H10, H11) : catalogue des modèles et valeurs à renseigner, page /modeles ---
export const CATALOGUE_EQUIPE = {
  titre: 'Autres réponses types',
  intro: 'Les réponses écrites pour les autres situations, rangées par famille. Elles ne servent pas encore : aucune ne part ni n’est essayée aujourd’hui.',
  familles: {
    livraison: 'Livraison et suivi', commande: 'Commande : changement et annulation', reclamation: 'Erreur, article manquant, produit abîmé',
    remboursement: 'Remboursement', formation: 'Formations', produits: 'Produits et conseils', partenariat: 'Partenariat et distribution',
    relances: 'Rappels à la cliente',
  } as Record<string, string>,
  filtreTous: 'Toutes',
  filtreACompleter: 'À compléter',
  filtreNom: 'Afficher',
  compteur: (n: number) => (n === 0 ? 'Aucune réponse à compléter.' : `${n} réponse${n > 1 ? 's' : ''} à compléter.`),
  filtreAVerifier: 'À vérifier',
  compteurAVerifier: (n: number) => (n === 0 ? '' : ` ${n} réponse${n > 1 ? 's' : ''} avec une valeur proposée à vérifier.`),
  aRevoir: 'À revoir',
  valeurProposee: 'Valeur proposée',
  aCompleter: 'À compléter',
  // Valeurs à renseigner (H10) : ce qui manque, en mots simples.
  manque: 'Ce qu’il manque :',
  dansLeTexte: 'à écrire dans le texte',
  plusTard: 'à préciser plus tard, par Simon',
  // Revue de la tranche 3a : seules les valeurs du texte se saisissent ici ; les autres ne comptent pas dans « À compléter ».
  plusTardListe: 'À préciser plus tard, par Simon :',
  pretSaufValeur: 'Tant qu’une case « à renseigner » reste dans le texte, cette réponse ne part jamais.',
  // Ces réponses ne partent pas encore : jamais « les prochaines réponses utilisent ce texte ».
  enregistre: 'Enregistré et validé. Le nouveau texte est proposé dans « Répondre ».',
} as const;

export const VALEURS_EQUIPE = {
  titre: 'Valeurs à renseigner',
  intro: 'Écrivez chaque valeur demandée : elle remplace sa case « À renseigner » dans le texte à l’enregistrement. Une valeur laissée vide reste à compléter.',
  marqueur: (description: string) => `À renseigner : ${description}`,
  champ: (description: string) => description,
  plusTardTitre: 'À préciser plus tard',
  plusTardIntro: 'Ces informations serviront à reconnaître les demandes concernées. Elles ne se saisissent pas encore ici.',
  // Validation (H11) : l'enregistrement vaut validation ; un texte jamais enregistré se valide d'un clic.
  validePar: (qui: string, date: string) => `Texte validé par ${qui} le ${date}.`,
  nonValide: 'Ce texte n’a pas encore été validé par l’équipe.',
  valider: 'Valider ce texte tel quel',
  valide: 'Texte validé.',
  revenirPrecedent: 'Revenir au texte précédent',
  revenirOrigine: 'Revenir au texte d’origine',
  revenu: 'Le texte précédent est revenu.',
  // Texte d'origine validé tel quel (copie du fichier en base) : jamais « Modifié ».
  origineValidee: 'Texte d’origine, validé',
  // Parcours réel (2026-11-18, défaut 3) : un texte validé qui garde une case « À renseigner » ne part pas ; jamais « validé » seul au-dessus de « À compléter ».
  origineACompleter: 'Texte d’origine, à compléter',
  valideMaisACompleter: 'Il reste une valeur à écrire : ce texte ne part pas tant qu’elle manque.',
  // Lot V (H12 a) : valeurs proposées par le service, à vérifier par l'équipe. Jamais « peut partir » tant que la réponse ne sert pas.
  proposeesTitre: 'Valeurs proposées par le service',
  proposeesIntro: 'Le service a cherché ces valeurs sur le site de la boutique. Vérifiez chacune : confirmez-la, corrigez-la ou retirez-la.',
  proposee: 'Proposée par le service, à vérifier',
  verifieePar: (qui: string, date: string) => `Vérifiée par ${qui} le ${date}`,
  ecritePar: (qui: string, date: string) => `Écrite par ${qui} le ${date}`,
  aRevoir: (date: string) => `La source a changé le ${date} : à revoir`,
  // Revue adverse du lot V : « C'est juste » sert 7 jours (décision V12) ; au-delà, sans relecture récente, la valeur ne sert plus et le dit.
  aReconfirmer: (date: string) => `Confirmée le ${date}, il y a plus de 7 jours : à confirmer de nouveau`,
  marqueProposee: 'Valeur proposée',
  marqueARevoir: 'À revoir',
  source: 'D’où elle vient :',
  sourceFiche: 'la fiche du produit sur le site',
  sourcePolitique: 'la page « Livraison » du site',
  sourceEquipe: 'écrite par l’équipe',
  luLe: (date: string) => `lue le ${date}`,
  confiance: { sur: 'sûre', probable: 'probable' } as Record<string, string>,
  produits: 'Produits concernés :',
  uneParLigne: 'Une par ligne.',
  lienParLigne: 'Un lien de produit du site par ligne.',
  verificationObligatoire: 'À confirmer avant tout usage : c’est un montant ou une consigne d’application.',
  cEstJuste: 'C’est juste',
  enregistrerValeur: 'Enregistrer',
  corriger: 'Pour la corriger, écrivez la bonne valeur.',
  nePlusUtiliser: 'Ne plus utiliser',
  confirmerRetrait: 'Je confirme : la case « À renseigner » revient dans le texte.',
  pasEncore: 'Une valeur a été proposée par le service. Vérifiez-la quand vous pouvez. Cette réponse ne part pas encore.',
  phraseARevoir: 'Une valeur est à revoir : la source a changé. Confirmez-la ou corrigez-la.',
  retour: {
    verifiee: 'Valeur confirmée. Merci.', corrigee: 'Valeur enregistrée.', inchange: 'Rien n’a changé.', retiree: 'Valeur retirée : la case revient dans le texte.',
    version_changee: 'Cette valeur a changé depuis l’ouverture de la page. Rien n’a été écrit : rechargez la page.',
    valeur_invalide: 'Cette valeur n’est pas acceptée : écrivez un texte court, sans adresse internet ni numéro de commande. Un montant s’écrit comme « 14,99 € ».',
    modele_invalide: 'Avec cette valeur, la phrase de la réponse serait refusée (date promise, lien ou donnée personnelle). Rien n’a été écrit.',
    absente: 'Cette valeur n’existe plus. Rechargez la page.', deja_presente: 'Cette valeur vient d’être écrite par quelqu’un d’autre. Rechargez la page.',
    confirmation_requise: 'Cochez la case pour retirer la valeur.', refus: 'Refusé.',
  } as Record<string, string>,
  // « Ce qu'il me manque pour répondre seule » (liste des valeurs vides, page /modeles).
  manquesTitre: 'Ce qu’il me manque pour répondre seule',
  manquesIntro: 'Ces informations ne se trouvent pas sur le site. Écrivez celles que vous connaissez : elles sont gardées comme écrites par vous. Ces réponses ne partent pas encore.',
  manquesDemandes: (n: number) => (n === 0 ? 'Aucune demande passée ne l’a demandée' : `${n} demande${n > 1 ? 's' : ''} passée${n > 1 ? 's' : ''} l’aurai${n > 1 ? 'ent' : 't'} utilisée`),
  manquesPour: 'Pour :',
  manquesFichier: 'C’est un document à joindre : il ne s’ajoute pas encore ici.',
  manquesRetiree: 'Cette réponse ne sert plus telle quelle : elle sera réécrite.',
  // Réponse retirée (V-T85) : page sans éditeur ni validation, refus de l'action si elle est postée quand même.
  // Lecture des valeurs proposées en panne (parcours réel du lot V, défaut 4) : dit, jamais « 0 à vérifier » ni une liste vide en silence.
  lectureEnPanne: 'Les valeurs proposées ne peuvent pas être lues pour l’instant. Ce qui reste à vérifier n’est pas compté ici. Réessayez dans quelques minutes.',
  reponseRetiree: 'Cette réponse ne sert plus telle quelle : elle sera réécrite. Rien ne peut y être écrit ici pour l’instant.',
  manquesCondition: 'Elle servira à reconnaître les demandes concernées, quand cette réponse sera mise en service.',
} as const;

// --- Lot L0 : « C'est réglé » alors que la cliente a écrit en dernier : une confirmation avant de marquer ---
export const REGLER_SANS_REPONSE = {
  question: 'La cliente attend une réponse. La marquer réglée sans lui répondre ?',
  confirmer: 'Oui, marquer réglée',
} as const;

// --- Lot E1 : réponse tapée dans Gmail, page d'une demande (clés ajoutées en fin de fichier) ---
export const REPONSE_GMAIL = {
  // `quand` : « aujourd’hui à 10 h 20 », « hier à 18 h 12 », « le 10 nov. à 9 h 40 » (lib/demandes.ts, quand ; heure de Paris).
  ligne: (quand: string) => `Vous avez répondu dans Gmail ${quand}.`,
  // Fil HUMAIN (l'équipe a répondu dans Gmail, le service ne répond plus sur ce fil) : la même ligne reprend REFUS_MAIN.pas_prise_par_equipe.
  ligneHumain: (quand: string) => `Vous avez répondu dans Gmail ${quand} : le service ne reprend pas cette conversation.`,
  // Fil HUMAIN dont la cliente a écrit en dernier (même fait que la liste : « À vous de répondre »).
  clienteApres: 'La cliente a écrit après votre réponse dans Gmail. Le service ne reprend pas cette conversation : à vous de répondre.',
  // Motif `fil_humain` d'une décision que le service a prise APRÈS avoir déjà lu ce fil : la réponse de l'équipe n'était pas antérieure à la lecture.
  motifClienteApres: 'La cliente a écrit après votre réponse dans Gmail',
} as const;

// --- Lot P1 : « Demander à l'agent » sur la boutique (§2, barre du haut ; §5) ---
// Barre du haut, agent ouvert : un seul champ. Vide, il dit ses deux usages ; dès la saisie, il montre les deux gestes, celui que fera Entrée
// mis en avant (choisi d'après la saisie, lib/champ-unique.ts), l'autre à un clic ou une flèche. Aujourd'hui : le champ en grand et trois
// exemples, chacun servi par une lecture de la portée boutique (colis immobiles, groupes de clientes, comptes par sujet).
export const AGENT_BOUTIQUE = {
  indicatif: 'Chercher une cliente ou poser une question',
  etiquette: 'Chercher une cliente ou demander à l’agent',
  chercher: 'Chercher',
  chercherAide: 'un nom, un e-mail ou un n°\u00a0de commande',
  chercherDetail: 'Clientes, commandes et demandes',
  demander: 'Demander à l’agent',
  demanderAide: 'une question sur la boutique, par exemple «\u00a0Combien de colis sont bloqués\u202f?\u00a0»',
  demanderDetail: 'Une réponse avec les chiffres de la boutique',
  entree: 'Entrée',
  gestes: 'Chercher ou demander',
  // Un seul verbe pour la recherche, partout (bouton, attente, étiquette) : « Chercher ».
  chercherEtiquette: 'Chercher une cliente ou une commande',
  chercherEnCours: 'Je cherche…',
  titre: 'Demander à l’agent',
  phrase: 'Posez votre question comme à une collègue. Je réponds avec les chiffres de la boutique\u00a0: colis, ventes, clientes et demandes.',
  champ: 'Votre question pour l’agent',
  indicatifGrand: 'Écrivez votre question',
  exemplesTitre: 'Exemples de questions',
  exemples: [
    'Combien de colis sont bloqués\u202f?',
    'Combien de clientes sont à relancer\u202f?',
    'Quel sujet revient le plus ce mois-ci\u202f?',
  ],
} as const;

// --- Lot D1 : « Ce que j'ai vérifié » d'après l'enquête (lot IA-4) et « Demander sur cette demande » (§3.3, §5) ---
// L'enquête est écrite en codes (core/enquete.ts) ; lib/enquete-equipe.ts lit ces tables fermées. Un code absent d'une table n'est jamais
// montré ; `null` : code connu, volontairement tu (déjà dit ailleurs sur la page, ou sans intérêt pour l'équipe). Table unique : le panneau
// « Ce que j'ai vérifié » et l'outil `lire_enquete` de l'agent (lib/agent-sav.ts) la lisent tous deux par lib/enquete-equipe.ts.
export const ENQUETE_EQUIPE = {
  // Une ligne par état (ETATS_ENQUETE). « indetermine » se dit en phrase, jamais suivi de « à confirmer ».
  etats: {
    en_preparation: 'Commande en préparation',
    expedie_en_cours: 'Colis en chemin',
    disponible_point_retrait: 'Colis disponible en point de retrait',
    livre: 'Colis livré',
    annule: 'Commande annulée',
    retour_ou_rembourse: 'Retour ou remboursement',
    ticket_futurlog_ouvert: 'Réclamation envoyée à Futurlog',
    en_attente_client: 'En attente de la cliente',
    indetermine: 'Je n’ai pas pu savoir où en est sa commande',
  },
  // La prochaine action conseillée, en une phrase (ACTIONS_ENQUETE) ; tue quand la demande est close ou marquée réglée.
  actions: {
    repondre_client: 'À faire : répondre à la cliente.',
    ouvrir_ticket_futurlog: 'À faire : ouvrir une réclamation Futurlog.',
    relancer_futurlog: 'À faire : relancer Futurlog.',
    attendre_futurlog: 'À faire : attendre Futurlog.',
    attendre_transporteur: 'À faire : attendre le transporteur.',
    verifier_commande: 'À faire : vérifier la commande.',
    reprise_equipe: 'À faire : reprendre la demande vous-même, je n’ai pas pu trancher.',
    aucune: 'Rien à faire pour l’instant.',
  },
  // RESUME-REPONSE-IA-1222 : l'IA a répondu à la dernière décision ; « reprendre la demande vous-même » ou « répondre à la cliente » serait faux.
  repondueParIA: 'L’IA a répondu à la cliente. Vérifiez s’il reste un geste à faire : remboursement, échange ou réclamation.',
  // Confiance sous le seuil (lib/enquete-equipe.ts, SEUIL_A_CONFIRMER) : jamais un nombre.
  aConfirmer: 'à confirmer',
  modele: (nom: string) => `Réponse type conseillée : ${nom}`,
  // « Vérifié le 13/11 à 10 h 20 » : jour et heure de Paris de l'enquête.
  verifieLe: (jour: string, heure: string) => `Vérifié le ${jour} à ${heure}`,
  // Région de la page (lecteur d'écran) : le panneau garde son titre « Ce que j'ai vérifié ».
  region: 'Ce que j’ai vérifié sur cette demande',
} as const;

// Faits de l'enquête, `<source>_<clé>:<valeur>` (core/enquete.ts, construireFaits). Clé, puis valeur ; les réclamations (`ticket_f1` à `ticket_f5`)
// sont lues dans STATUT_TICKET_EQUIPE (lib/enquete-equipe.ts).
export const ENQUETE_FAITS_EQUIPE: Record<string, Record<string, string | null>> = {
  // Expédition Shopify en phrase complète, une par statut d'EXPEDITION_EQUIPE (clé en minuscules, comme le code du fait).
  shopify_expedition: {
    fulfilled: 'Commande expédiée d’après Shopify', partially_fulfilled: 'Commande expédiée en partie d’après Shopify',
    unfulfilled: 'Commande pas encore expédiée d’après Shopify', in_progress: 'Commande en préparation d’après Shopify',
    pending_fulfillment: 'Commande en attente d’expédition d’après Shopify', scheduled: 'Expédition programmée d’après Shopify',
    open: 'Commande à expédier d’après Shopify', on_hold: 'Commande en attente d’après Shopify', request_declined: 'Expédition refusée d’après Shopify',
    restocked: 'Commande remise en stock d’après Shopify',
  },
  shopify_commande: { connue: null, indisponible: null, introuvable: 'Commande introuvable dans Shopify', sans_numero: 'Aucun n° de commande dans sa demande' },
  shopify_annulee: { oui: 'Commande annulée dans Shopify' },
  shopify_commande_depuis: { '0_3': 'Commande passée il y a 3 jours ou moins', '4_7': 'Commande passée il y a 4 à 7 jours', '8_14': 'Commande passée il y a 8 à 14 jours', '15_plus': 'Commande passée il y a plus de 14 jours' },
  shopify_remboursement: { total: 'Commande déjà remboursée dans Shopify', partiel: 'Commande déjà remboursée en partie dans Shopify' },
  futurlog_expedie_depuis: { '0_3': 'Colis parti il y a 3 jours ou moins', '4_7': 'Colis parti il y a 4 à 7 jours', '8_14': 'Colis parti il y a 8 à 14 jours, pas encore livré', '15_plus': 'Colis parti il y a plus de 14 jours, pas encore livré' },
  // ENQUETE-COMMANDE-EMAIL-1219 : dossier sans n° de commande, commande cherchée par l'adresse de l'expéditrice.
  shopify_rattachement: {
    email_seule: 'Commande retrouvée avec son adresse e-mail (elle ne l’a pas écrite)', email_plusieurs: 'Plusieurs commandes récentes à son adresse e-mail',
    email_aucune: 'Aucune commande récente à son adresse e-mail',
  },
  shopify_suivi: { present: 'N° de suivi présent dans Shopify', absent: 'Pas de n° de suivi dans Shopify' },
  shopify_transporteur: {
    colissimo: 'Transporteur : Colissimo', colis_prive: 'Transporteur : Colis Privé', chronopost: 'Transporteur : Chronopost',
    mondial_relay: 'Transporteur : Mondial Relay', ups: 'Transporteur : UPS', gls: 'Transporteur : GLS', dhl: 'Transporteur : DHL', dpd: 'Transporteur : DPD',
    autre: null, inconnu: null,
  },
  // Échelle des commandes Futurlog (GetStates, docs/capacites-sav.md §6).
  futurlog_etat: {
    1: 'Commande reçue par Futurlog', 25: 'Commande en préparation chez Futurlog', 30: 'Commande préparée chez Futurlog',
    40: 'Commande expédiée par Futurlog', 55: 'Colis en chemin', 60: 'Colis en cours de livraison', 70: 'Colis disponible au point de retrait',
    80: 'Colis en dédouanement', 90: 'Colis livré d’après Futurlog', 6: 'Commande annulée chez Futurlog',
    // Aucun état gardé : tu (sans n° de commande, ce serait faux ; avec, les lignes par commande le disent déjà).
    inconnu: null,
  },
  // Échelle des colis (Parcels[].StateCode, même source) ; 0 sans libellé : tu.
  futurlog_colis: {
    35: 'Colis emballé chez Futurlog', 40: 'Colis expédié', 50: 'Colis pris en charge par le transporteur', 55: 'Colis en chemin',
    60: 'Colis en cours de livraison', 70: 'Colis disponible au point de retrait', 90: 'Colis livré d’après Futurlog', 0: null, inconnu: null,
  },
  futurlog_retour: { revenu_non_remis: 'Colis revenu à l’entrepôt sans avoir été remis à la cliente' },
  // Code transporteur de Futurlog (GetCarriers), réduit à son préfixe en minuscules.
  futurlog_transporteur: {
    mre: 'Transporteur : Mondial Relay', cpr: 'Transporteur : Colis Privé', cps: 'Transporteur : Colis Privé', cpa: 'Transporteur : Colis Privé',
    chr: 'Transporteur : Chronopost', c2s: 'Transporteur : Chronopost', chs: 'Transporteur : Chronopost', col: 'Transporteur : Colissimo',
    cex: 'Transporteur : Colissimo', cac: 'Transporteur : Colissimo', ups: 'Transporteur : UPS', gld: 'Transporteur : GLS', gls: 'Transporteur : GLS',
    dhl: 'Transporteur : DHL', dpc: 'Transporteur : DPD', dpd: 'Transporteur : DPD', inconnu: null,
  },
  ticket_futurlog: { aucun: 'Aucune réclamation envoyée à Futurlog' },
  // E-mails de Futurlog rattachés à la réclamation (core/futurlog-mail.ts) ; leur nombre est tu.
  mail_futurlog_dernier: {
    recue: 'Futurlog a accusé réception de la réclamation', mise_a_jour: 'Futurlog a répondu à la réclamation',
    resolue: 'Futurlog dit la réclamation réglée', autre: null,
    // Lot V3a : constats lus dans la dernière réponse de Futurlog (core/futurlog-mail.ts).
    erreur_reconnue: 'Futurlog reconnaît l’erreur de préparation', adresse_modifiee: 'Futurlog dit l’adresse modifiée',
  },
  mail_futurlog_recus: { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null, 7: null, 8: null, 9: null },
};

// « Demander sur cette demande » (§5, portée demande), sous Répondre.
export const DEMANDER_DEMANDE = {
  titre: 'Demander sur cette demande',
  phrase: 'Je lis ses messages, sa commande et Futurlog, puis je vous réponds. Je ne fais rien à votre place.',
} as const;

// --- Livraison et suivi d'une commande (Lot A, 2026-11-15) : le bloc partagé de la page commande et de la demande ---
export const LIVRAISON = {
  titre: 'Livraison et suivi',
  lectureEnCours: 'Lecture de la livraison',
  adresse: 'Adresse de livraison',
  facturation: 'Adresse de facturation',
  facturationIdentique: 'Identique à l’adresse de livraison',
  pointRelais: 'Livraison en point relais',
  pointRelaisSansNom: 'Nom du point non indiqué',
  mode: 'Mode de livraison',
  modeInconnu: 'non indiqué',
  contact: 'Contact',
  email: 'E-mail',
  telephone: 'Téléphone',
  aucuneAdresse: 'Aucune adresse de livraison sur la commande.',
  suiviShopify: 'Suivi indiqué dans Shopify',
  suiviFuturlog: 'Colis vus chez Futurlog',
  aucunSuivi: 'Pas encore de suivi dans Shopify.',
  aucunColis: 'Futurlog n’a pas encore de colis pour cette commande.',
  futurlogIllisible: 'Je n’ai pas pu lire Futurlog pour le moment.',
  expedieLe: 'expédié le',
  etatInconnu: 'état inconnu',
  commandeInconnue: 'Shopify ne connaît aucune commande de ce numéro.',
  suivreColis: 'Suivre le colis',
  numeroSuivi: 'n° de suivi',
  reexpedition: 'réexpédition de la commande',
  renvoi: 'Renvoi',
  livreeLe: 'livrée le',
  leDate: 'le',
  pour: 'Pour',
  nonIndiquee: 'non indiquée',
  aucunContact: 'aucun',
} as const;

// Shopify, Fulfillment.displayStatus : l'état d'une expédition en mots. Un état hors de la liste : « état inconnu », jamais le code.
export const ETAT_EXPEDITION_SHOPIFY: Record<string, string> = {
  CONFIRMED: 'confirmée',
  FULFILLED: 'expédiée',
  MARKED_AS_FULFILLED: 'marquée expédiée',
  SUBMITTED: 'transmise au transporteur',
  LABEL_PURCHASED: 'étiquette achetée',
  LABEL_PRINTED: 'étiquette imprimée',
  LABEL_VOIDED: 'étiquette annulée',
  CARRIER_PICKED_UP: 'pris en charge par le transporteur',
  DELAYED: 'en retard',
  IN_TRANSIT: 'en chemin',
  OUT_FOR_DELIVERY: 'en cours de livraison',
  ATTEMPTED_DELIVERY: 'livraison tentée',
  READY_FOR_PICKUP: 'disponible au point de retrait',
  PICKED_UP: 'retirée',
  DELIVERED: 'livrée',
  NOT_DELIVERED: 'non livrée',
  CANCELED: 'annulée',
  FAILURE: 'en échec',
};

// --- Coquille : erreur de page et page introuvable (lot A) ---
// Une phrase, une action (docs/design.md §7) : jamais le message ni la pile de l'erreur. « Voir les demandes » est le libellé du même lien
// dans lib/agent-sav.ts. L'administration garde ses propres textes (lib/coquille.ts), qui nomment les dossiers.
export const COQUILLE = {
  erreurTitre: 'Cette page n’a pas pu s’afficher',
  erreurPhrase: 'Un incident empêche d’afficher cette page. Réessayez dans un instant, ou repartez de l’accueil. Vérifiez que votre dernière action n’a pas déjà été prise en compte avant de recommencer.',
  reessayer: 'Réessayer',
  accueil: 'Revenir à l’accueil',
  reference: 'Référence',
  introuvableTitre: 'Page introuvable',
  introuvablePhrase: 'Cette page n’existe pas, ou ce n° ne correspond à rien. Vérifiez l’adresse, ou repartez de la liste des demandes.',
  voirDemandes: 'Voir les demandes',
} as const;

// --- Lot B : CRM en lecture seule (échanges d'une demande, réclamation sur la commande) ---
export const ECHANGES = {
  // Réclamation Futurlog d'une demande : « Réclamation envoyée à Futurlog (colis immobile), le 10 nov. » ; type absent de la liste : sans parenthèse.
  reclamation: (statut: string, type: string | null, quand: string) => `${statut}${type === null ? '' : ` (${type})`}, le ${quand}`,
  voirDemande: 'Voir la demande',
  demandesParCliente: 'À vous de répondre, par cliente',
} as const;

// --- Lot L3 : onglet « Simulé » de Demandes (docs/ux-equipe.md « Simulé ») ---
// Ce que le service aurait fait seul de chaque demande, de bout en bout, sans rien envoyer. Le conditionnel est partout : le service n'agit pas. Les
// étapes qu'on ne peut pas simuler honnêtement sont dites « non simulé », jamais inventées. Les raisons du passage de main (RAISONS_SIMULEES) sont dans
// lib/vocabulaire-categories.ts.
const minuscule = (t: string): string => `${t.charAt(0).toLocaleLowerCase('fr-FR')}${t.slice(1)}`;
export const SIMULE = {
  libelle: 'Suivi du service', // lot S1 : l'onglet « Simulé » devient « Suivi du service » (même adresse, vue=simule), lib/vocabulaire-suivi.ts
  // Filtre « À vérifier » (JUGE-A-VERIFIER) : les demandes où une étape attend un avis de l'équipe ; la liste est tirée du juge, jamais d'un hasard.
  filtre: 'Voir', // jamais « Afficher » : c'est le bouton du filtre Sujet, juste à côté
  toutes: 'Toutes',
  aVerifier: 'À vérifier',
  aVerifierExplication: 'Les demandes où une étape est à vérifier : le service aurait peut-être fait autrement que votre équipe, ou l’étape fait partie des cinq choisies cette semaine. Ouvrez la demande, puis cliquez sur « C’est juste » ou « À corriger ».',
  aVerifierVide: 'Rien à vérifier cette semaine.',
  aVerifierVideSujet: 'Rien à vérifier cette semaine sur ce sujet.',
  explication: 'Pour chaque demande, ce que le service aurait fait seul à chaque étape, comme s’il agissait. Une étape, ce sont les messages de la cliente jusqu’à une de vos réponses. Chaque étape est simulée sur les vrais messages de la cliente, qui répondait à votre équipe et non au service. Il n’agit pas : rien n’est envoyé et aucune réclamation n’est ouverte. Une demande peut figurer ici et dans un autre onglet.',
  nonSimule: 'Non simulé : la réponse de Futurlog, la relance après quelques jours, la solution finale d’un remboursement.',
  titreComptes: 'Ce que le service aurait fait, de bout en bout',
  // Phrase de tête : le dénominateur est le total des demandes de l'onglet, non simulées comprises, jamais un sous-ensemble choisi.
  tete: (seul: number, total: number): string => (total === 0 ? '' : `Si le service avait agi seul, il aurait traité de bout en bout ${seul} demande${seul > 1 ? 's' : ''} sur ${total}. Rien n’a été envoyé.`),
  comptes: {
    seul: 'qu’il aurait traitées seul, de bout en bout',
    sansReponse: 'dont sans aucune réponse à envoyer',
    reclamationOuverte: 'avec une réclamation Futurlog qu’il aurait ouverte, issue inconnue : à part, non comptées',
    arrete: 'qu’il vous aurait laissées avant la fin',
    diverge: 'où il aurait fait autre chose que votre équipe : non comptées',
    nonMesurable: 'non mesurables jusqu’au bout',
    pasSimulee: 'pas encore simulées',
  },
  marqueur: {
    seul: 'Aurait traité seul',
    seulRien: 'Aurait traité seul, rien à envoyer',
    reclamationOuverte: 'Aurait ouvert une réclamation',
    arrete: 'Se serait arrêté',
    diverge: 'Aurait fait autre chose',
    nonMesurable: 'Non mesurable',
    pasSimulee: 'Pas encore simulée',
  },
  noteEtapes: 'Le compte porte sur les étapes déjà vues : on ne sait pas d’avance combien d’étapes une demande aura.',
  // Quand le service aurait ouvert une réclamation Futurlog, la réponse de Futurlog n'est pas simulée : la demande n'est pas close, elle n'est pas comptée parmi celles traitées seul.
  noteReclamation: 'Quand le service aurait ouvert une réclamation Futurlog, on ne sait pas comment elle se termine : la demande n’est pas comptée parmi celles qu’il aurait traitées seul, elle est montrée à part.',
  // Le compte peut baisser : dit en mots simples, sans rien compenser (tranche 1 du moteur de conversation, plan-autonomie-90 arbitrages 7 à 9).
  noteBaisse: 'Ce nombre peut baisser. Le service rejoue maintenant chaque étape d’une même conversation après ce qu’il aurait déjà envoyé à l’étape d’avant (pas encore d’une conversation à l’autre : la première étape d’une seconde conversation de la même demande n’est pas comptée), et ne compte plus une étape qu’il ne peut pas prouver : état de la commande sans date, étape pas encore comparée à votre réponse, ou différente de ce que vous avez fait. Rien n’est compensé.',
  noteNonMesurable: (max: number): string => `Non mesurable : une étape n’est pas simulée, ou pas encore comparée à votre réponse, ou décidée sur un état de commande relevé trop tard : on ne peut pas dire ce que le service aurait fait ensuite. Au-delà de ${max} étapes, rien n’est simulé.`,
  // Celles qu'il n'a pas encore simulées ne sont pas des refus (on ne sait pas ce qu'il en aurait fait) : elles sont dites à part.
  pasSimuleeNote: (n: number): string => `${n} demande${n > 1 ? 's ne sont' : ' n’est'} pas encore simulée${n > 1 ? 's' : ''} : on ne sait pas encore ce que le service en aurait fait.`,
  titreArrets: 'Où le service se serait arrêté, et ce qui n’est pas simulé',
  arret: (etape: number, cause: string, n: number): string => `Étape ${etape}, ${minuscule(cause)} : ${n}`,
  causes: {
    attente: 'il aurait fait patienter la cliente, puis vous l’aurait laissée',
    validation: 'une fiche à valider par une personne de l’équipe',
    // Tranche 3c (moteur de conversation, en ombre) : le choix est fait, il manque une valeur ou la validation du texte par l'équipe.
    valeurARenseigner: 'modèle prêt, valeur à renseigner dans Réponses types',
    moteurNonValide: 'il aurait choisi une réponse type qui ne part pas encore seule',
    nonSimulee: 'pas simulée, la suite est inconnue',
    plafond: (max: number): string => `au-delà de ${max} étapes, rien n’est simulé`,
    // Mesure honnête (tranche 1) : pourquoi une étape n'est pas comptée.
    sansEtat: 'cette étape n’a pas été simulée à la suite de la précédente',
    divergence: 'il aurait fait autre chose que votre équipe',
    faitsNonDates: 'il aurait décidé sur l’état d’une commande relevé plus tard que le message de la cliente',
    nonComparable: 'sa décision ne se compare pas à ce que votre équipe a fait',
    nonJugee: 'pas encore comparée à votre réponse',
  },
  vide: 'Aucune demande lue ou simulée pour l’instant.',
  // Lecture en échec : jamais « aucune demande », qui ferait croire qu'il n'y a rien.
  illisible: 'Cette liste n’a pas pu être lue. Réessayez dans un instant, ou prévenez Simon si cela dure.',
  region: 'Demandes simulées',
  legende: 'Demandes simulées, les plus récentes d’abord',
  // Une ligne : ce que le service aurait fait. « de bout en bout » partout : ne pas confondre avec « l'aurait traitée seule » de Mes chiffres.
  ligne: {
    laisse: (raison: string | null): string => `Il vous l’aurait laissée${raison === null ? '' : ` : ${minuscule(raison)}`}.`,
    rien: 'Il n’aurait rien fait.',
    // Réponse d'attente (T15, lot 5) : un message part, mais la demande revient à l'équipe.
    attente: 'Le service aurait fait patienter la cliente, puis vous l’aurait laissée.',
    pasSimulee: 'Pas encore simulée : le service n’a pas encore lu ni simulé cette demande.',
    seul: (n: number): string => `Le service l’aurait traitée seul de bout en bout, en ${n} étape${n > 1 ? 's' : ''}.`,
    seulRien: 'Le service l’aurait traitée seul : aucune réponse à envoyer.',
    arrete: (k: number, cause: string): string => `Le service se serait arrêté à l’étape ${k} : ${minuscule(cause)}.`,
    diverge: (k: number): string => `Il aurait fait autre chose que votre équipe à l’étape ${k}.`,
    nonMesurableA: (k: number, cause: string): string => `Non mesurable à l’étape ${k} : ${minuscule(cause)}.`,
    reclamationOuverte: (n: number): string => `Le service aurait tout fait seul jusqu’à une réclamation Futurlog, en ${n} étape${n > 1 ? 's' : ''}. On ne connaît pas l’issue de la réclamation : la demande n’est pas comptée comme traitée seul.`,
    nonMesurable: (n: number): string => (n === 0 ? 'Non mesurable : la première étape n’est pas simulée.' : `Non mesurable au-delà de l’étape ${n} : la suite n’est pas simulée.`),
    plafond: (n: number): string => `Non mesurable au-delà de l’étape ${n} : rien n’est simulé après ${n} étapes.`,
    reclamation: 'Le service aurait ouvert une réclamation Futurlog. La réponse de Futurlog n’est pas simulée : la demande reste ouverte.',
    derniere: (phrase: string): string => `Dernière étape connue : ${minuscule(phrase)}`,
  },
  voirDemande: 'Voir la demande',
} as const;

// H9, tranche 5 : fiche de feu vert du remboursement (components/fiche-remboursement.tsx, page /remboursements, page d'une demande). Le service
// prépare ; une personne valide ou refuse, puis rembourse elle-même dans Shopify. Rien ne part vers Shopify depuis l'application.
// Notes internes d'une demande et note de la commande dans Shopify (NOTES-EQUIPE-1221, réunion du 21/12).
export const NOTES = {
  titre: 'Notes', interne: 'Visible par l’équipe seulement', ajouter: 'Ajouter une note', champ: 'Votre note', enregistrer: 'Enregistrer', retirer: 'Retirer',
  shopify: (commande: string) => `Note de la commande ${commande} dans Shopify`,
  renvoi: 'Renvoyée avec la commande',
  illisibles: 'Vos notes n’ont pas pu être lues. Rechargez la page.',
} as const;

export const REMBOURSEMENT = {
  titreListe: 'Remboursements à valider',
  ongletNavigateur: 'Remboursements à valider · SAV Brow.X',
  intro: 'Le service prépare chaque remboursement. Chaque fiche dit qui rembourse : vous dans Shopify, le service après votre « Je valide », ou le service seul, dans les plafonds, quand Simon a passé le remboursement en automatique.',
  vide: 'Aucun remboursement n’attend votre feu vert.',
  illisible: 'Les remboursements n’ont pas pu être lus. Rechargez la page.',
  illisibleAujourdhui: 'Les remboursements à valider n’ont pas pu être lus.',
  chargement: 'Chargement des remboursements',
  voirListe: 'Voir tous les remboursements à valider',
  titreAFaire: 'Validés, à rembourser',
  videAFaire: 'Aucun remboursement validé n’attend d’être fait.',
  titreAttente: 'En attente de la cliente',
  aideAttente: 'Rien à faire pour l’instant. Le remboursement remonte dans « à valider » dès qu’elle répond, ou après 7 jours sans réponse.',
  titreEssais: 'Préparés en essai',
  aideEssais: 'Le service a préparé ces remboursements pour vérifier ses calculs. La cliente n’a rien reçu et aucun geste n’est demandé.',
  titreFiche: 'Remboursement',
  commande: (n: string) => `Commande ${n}`,
  pourquoi: 'Pourquoi',
  calcul: 'Comment le montant est calculé',
  source: 'D’après les règles d’argent de Brow.X (remboursement).',
  montant: 'Montant proposé',
  montantAFixer: 'À fixer par vous dans Shopify',
  montantEssai: 'Non calculé (essai)',
  dejaRembourse: 'Déjà remboursé quand la fiche a été préparée',
  inconnu: 'Non lu',
  manques: 'Le service n’a pas pu lire :',
  regles: {
    annulation_avant_expedition: { pourquoi: 'La commande a été annulée avant l’expédition.', calcul: 'Le total payé.' },
    perte_choix: { pourquoi: 'Le colis est perdu et la cliente a choisi le remboursement.', calcul: 'Le total payé.' },
    point_relais_trop_tard: { pourquoi: 'Le colis est revenu : il n’a pas été retiré à temps au point relais.', calcul: 'Le total payé.' },
    non_retire_revenu: { pourquoi: 'Le colis n’a pas été retiré et revient à l’entrepôt.', calcul: 'Le total payé, moins les frais de port de la commande.' },
    retractation_refus: { pourquoi: 'La cliente s’est rétractée ou a refusé la livraison.', calcul: 'Les produits, moins les frais de retour de son pays.' },
    erreur_produit_gardee: { pourquoi: 'La cliente garde un produit envoyé par erreur.', calcul: 'La différence de prix.' },
    produit_endommage: { pourquoi: 'Le produit est arrivé endommagé.', calcul: 'Le prix payé pour ce produit.' },
    express_retard: { pourquoi: 'La livraison express est arrivée en retard.', calcul: 'Les frais de livraison express.' },
    sans_regle: { pourquoi: 'La cliente demande un remboursement et aucune règle ne fixe le montant.', calcul: 'Aucune règle ne fixe le montant.' },
    demande_equipe: { pourquoi: 'Remboursement demandé par l’équipe.', calcul: 'Le montant saisi par la personne qui l’a demandé.' },
  },
  // REMBOURSEMENT-EQUIPE-1219 : fiche née du bouton « Rembourser » d'une demande ; aucune réponse ne part seule à la cliente.
  demandeePar: (par: string, motif: string) => `Demandé par ${par} : ${motif}`,
  reponseAEcrire: 'Le service n’écrit rien à la cliente pour ce remboursement : la réponse reste à écrire par vous.',
  // REMBOURSER-ET-PREVENIR-1225 : la réponse vue avant « Je valide », envoyée une fois le remboursement fait et relu.
  prevenir: 'Prévenir la cliente par e-mail dès que le remboursement est fait',
  texteReponse: 'E-mail à la cliente',
  aideReponse: 'Il part tout seul une fois le remboursement vérifié dans Shopify, jamais avant. Si la cliente écrit entre-temps, ou si la somme n’est pas celle prévue, il ne part pas et la demande vous revient.',
  reponseLiee: { en_attente: 'E-mail prêt : il part à la cliente dès que le remboursement est vérifié dans Shopify.', partie: 'La cliente a été prévenue par e-mail.' },
  manque: {
    total_paye: 'le total payé', port_initial: 'les frais de port payés', produits: 'le prix des produits', frais_retour_pays: 'les frais de retour du pays',
    prix_ligne: 'le prix du produit', difference_prix: 'la différence de prix', ligne_expedition: 'les frais de livraison express',
    deja_rembourse: 'ce qui a déjà été remboursé', depasse_le_reste: 'un montant qui ne dépasse pas ce qui reste à rembourser', montant_negatif: 'un montant positif',
    deja_rembourse_partiel: 'ce qui reste à rembourser, une partie l’ayant déjà été',
    // Lot D : montants lus dans Shopify qui ne tiennent pas ensemble, ou commande sans paiement encaissé.
    montants_incoherents: 'des montants qui concordent dans Shopify (total, produits, port, déjà remboursé)',
    commande_non_payee: 'un paiement encaissé (la commande n’est pas payée)',
    devise_paiement: 'un paiement en euros (la cliente a payé dans une autre devise, ou la devise n’a pas pu être lue)',
  },
  etat: { a_valider: 'À valider', a_faire_shopify: 'À faire dans Shopify', faite: 'Fait dans Shopify', refusee: 'Refusé', sans_objet: 'Plus lieu d’être', rembourse_en_cours: 'Remboursement en cours', ambigu: 'À vérifier dans Shopify' },
  essai: 'Essai',
  confirme: 'Je confirme : j’ai vérifié la commande et le montant',
  valider: 'Je valide ce remboursement',
  refuser: 'Je refuse',
  motif: 'Pourquoi vous refusez',
  envoyerRefus: 'Confirmer mon refus',
  detail: 'Le détail du calcul',
  // Lot C : annuler une validation faite par erreur, clore une fiche sans objet.
  annuler: 'Annuler ma validation',
  annulerConfirme: 'Je confirme : rien n’a été remboursé dans Shopify',
  annulerBouton: 'Remettre à valider',
  sansObjet: 'Plus lieu d’être',
  sansObjetConfirme: 'Je confirme : ce remboursement n’a plus lieu d’être, rien n’est à rembourser',
  // Fiche validée : la personne qui l'a validée devait rembourser dans Shopify ; la case parle de Shopify.
  sansObjetConfirmeValidee: 'Je confirme : rien n’a été remboursé dans Shopify et ce remboursement n’a plus lieu d’être',
  // Revue adverse du lot C : seule la personne qui a validé (celle qui rembourse) ou l’administration défait une validation.
  reserveValidatrice: (par: string) => `Seule la personne qui l’a validé (${par}) peut annuler sa validation ou le clore : c’est elle qui rembourse dans Shopify.`,
  reserveValidatriceService: (par: string) => `Seule la personne qui l’a validé (${par}) peut annuler sa validation ou le clore avant que le service rembourse.`,
  sansObjetBouton: 'Clore ce remboursement',
  closeSansObjet: (par: string, le: string) => `Clos sans remboursement par ${par}, ${le}`,
  motifAide: 'Quelques mots pour votre collègue, 3 à 500 caractères.',
  marche: 'À faire dans Shopify',
  etapes: (montant: string | null) => [
    'Ouvrez la commande dans Shopify.',
    'Vérifiez ce qui a déjà été remboursé.',
    montant === null ? 'Remboursez le montant que vous jugez juste.' : `Remboursez ${montant}.`,
    'Revenez ici et cliquez sur « Je l’ai fait dans Shopify ».',
  ],
  ouvrirShopify: 'Ouvrir la commande dans Shopify',
  sansLien: 'Cherchez la commande par son numéro dans Shopify.',
  fait: 'Je l’ai fait dans Shopify',
  rienNePart: 'Valider ne rembourse rien : c’est vous qui remboursez dans Shopify.',
  // PD-REMBOURSEMENT-AUTO : état du remboursement d'une fiche ouverte, en une ligne (components/fiche-remboursement.tsx etatDuRemboursement).
  etatDuRemboursement: {
    auto: 'Sera remboursé automatiquement',
    confirmation: 'Attend une confirmation',
    bloque: 'Bloqué : aucune limite de remboursement fixée dans Réglages, le service ne rembourse pas seul',
  },
  // H13 : le service rembourse lui-même une fiche née de son annulation, quand Simon a posé la preuve et les plafonds (lib/gestes-ecran.ts modeRemboursement).
  serviceAuClic: (montant: string) => `Après votre clic, le service rembourse ${montant} dans Shopify, une seule fois, sans rien faire d’autre. Juste avant, il relit la commande : au moindre écart, rien n’est remboursé et la fiche vous revient.`,
  serviceSeul: (montant: string) => `Le service rembourse ${montant} dans Shopify seul, une seule fois, au prochain créneau ou dès que la limite du jour le permet. Juste avant, il relit la commande : au moindre écart, la fiche vous revient. Vous pouvez le refuser ou le clore avant.`,
  serviceVaRembourser: (montant: string) => `Le service rembourse ${montant} dans Shopify dans les minutes qui suivent, une seule fois. Ne le faites pas vous-même : annulez plutôt votre validation si besoin. Au moindre écart relu dans Shopify, la fiche vous revient ici.`,
  // Revue de H13 : état d'une fiche validée que le service rembourse (jamais « À faire dans Shopify » à côté de « Ne le faites pas vous-même »).
  etatParLeService: 'Validé, le service rembourse',
  // Revue de H13 : la relecture juste avant le remboursement a refusé ; la fiche revient à une personne pour toujours (lib/gestes-ecran.ts `rendue`).
  rendue: (pourquoi: string) => `Le service ne rembourse pas cette fiche : ${pourquoi}. C’est à vous de le faire dans Shopify, puis de le dire ici.`,
  rendueDe: {
    a_la_main_montant_change: 'le montant à rembourser a changé dans Shopify',
    a_la_main_plusieurs_paiements: 'la commande a été payée en plusieurs fois',
    a_la_main_deja_rembourse: 'une somme a déjà été remboursée dans Shopify',
    a_la_main_non_annulee: 'la commande n’est plus annulée dans Shopify',
    a_la_main_non_payee: 'la commande n’est pas payée dans Shopify',
    a_la_main_non_remboursable: 'Shopify ne permet pas de la rembourser',
    a_la_main_devise: 'la cliente a payé dans une autre devise que l’euro',
    a_la_main_montant_absent: 'le montant n’a pas pu être fixé',
    a_la_main_regle_non_executable: 'ce cas de remboursement n’est pas pris en charge par le service',
    a_la_main_commande_annulee: 'la commande a été annulée dans Shopify depuis la fiche',
    a_la_main_plafond_vide: 'aucune limite de remboursement n’est posée pour le service',
    a_la_main_plafond_depasse: 'le montant dépasse la limite de remboursement fixée pour le service',
    a_la_main_depasse_le_reste: 'le montant dépasse ce qui reste à rembourser dans Shopify',
  } as Readonly<Record<string, string>>,
  rendueAutre: 'Shopify a refusé le remboursement',
  enCoursService: 'Le service a demandé le remboursement à Shopify : je relis son issue au prochain créneau, sans jamais le redemander.',
  ambiguService: 'Je ne sais pas si le remboursement est passé : vérifiez dans Shopify avant tout autre geste. Je ne le redemande jamais.',
  faiteService: (le: string) => `Remboursé par le service dans Shopify, ${le}`,
  validee: (par: string, le: string) => `Validé par ${par}, ${le}`,
  refusee: (par: string, le: string) => `Refusé par ${par}, ${le}`,
  faite: (par: string, le: string) => `Fait dans Shopify par ${par}, ${le}`,
  // Lot D, REMBOURSEMENT-RELECTURE : la différence relue dans Shopify (somme remboursée relue moins celle de la fiche), jamais le total.
  differenceRelue: (montant: string) => `Remboursement relu dans Shopify : ${montant}`,
  motifDit: (m: string) => `Motif : ${m}`,
  voirDemande: 'Voir la demande',
  depuis: (j: number) => (j === 0 ? 'depuis aujourd’hui' : `depuis ${j} jour${j > 1 ? 's' : ''}`),
  lienAujourdhui: (n: number) => `${n} remboursement${n > 1 ? 's' : ''} à valider`,
  retours: {
    validee: { texte: 'Remboursement validé. Faites-le maintenant dans Shopify, puis dites-le ici.', erreur: false },
    refusee: { texte: 'Remboursement refusé. Rien n’est fait dans Shopify.', erreur: false },
    faite: { texte: 'C’est noté : le remboursement est fait dans Shopify.', erreur: false },
    deja: { texte: 'Une autre personne s’en est déjà occupée : la fiche est à jour.', erreur: true },
    essai: { texte: 'Ce remboursement est un essai : aucun geste n’est possible.', erreur: true },
    introuvable: { texte: 'Ce remboursement n’existe plus.', erreur: true },
    confirmation_requise: { texte: 'Cochez la confirmation avant de valider.', erreur: true },
    motif_invalide: { texte: 'Écrivez pourquoi vous refusez, en 3 à 500 caractères.', erreur: true },
    validation_annulee: { texte: 'Validation annulée : le remboursement est de nouveau à valider.', erreur: false },
    sans_objet: { texte: 'Remboursement clos : il n’a plus lieu d’être. Rien n’est fait dans Shopify.', erreur: false },
    confirmation_annulation: { texte: 'Cochez la confirmation avant d’annuler.', erreur: true },
    confirmation_sans_objet: { texte: 'Cochez la confirmation avant de clore.', erreur: true },
    // Lot D : relecture de ce qui est déjà remboursé dans Shopify, juste avant le geste.
    validee_service: { texte: 'Remboursement validé. Le service le fait dans Shopify dans les minutes qui suivent : ne le faites pas vous-même.', erreur: false },
    validee_service_reponse: { texte: 'Remboursement validé. Le service le fait dans Shopify dans les minutes qui suivent, puis l’e-mail part à la cliente. Vous n’avez rien d’autre à faire.', erreur: false },
    somme_contredite: { texte: 'Rien n’a été remboursé : l’e-mail annonce une autre somme que le remboursement. Corrigez la somme dans l’e-mail sur la fiche, puis cliquez « Je valide ».', erreur: true },
    validee_service_sans_reponse: { texte: 'Remboursement validé : le service le fait dans Shopify dans les minutes qui suivent. L’e-mail n’a pas pu être préparé : écrivez à la cliente depuis sa demande.', erreur: true },
    validee_reponse: { texte: 'Remboursement validé. Faites-le maintenant dans Shopify, puis cliquez « Je l’ai fait dans Shopify » : l’e-mail partira à la cliente.', erreur: false },
    validee_sans_reponse: { texte: 'Remboursement validé : faites-le maintenant dans Shopify. L’e-mail n’a pas pu être préparé : écrivez à la cliente depuis sa demande.', erreur: true },
    faite_reponse: { texte: 'C’est noté : le remboursement est vérifié dans Shopify. L’e-mail part à la cliente dans quelques minutes.', erreur: false },
    faite_non_relue_reponse: { texte: 'C’est noté, mais Shopify n’a pas pu être relu : l’e-mail à la cliente ne partira pas tout seul. Écrivez-lui depuis sa demande.', erreur: true },
    validee_non_relue: { texte: 'Remboursement validé. Shopify n’a pas pu être relu : vérifiez ce qui est déjà remboursé avant de le faire.', erreur: false },
    faite_non_relue: { texte: 'C’est noté. Shopify n’a pas pu être relu : le remboursement n’a pas été vérifié.', erreur: false },
    perimee: { texte: 'Quelque chose a été remboursé depuis la préparation de ce remboursement. Vérifiez la commande dans Shopify : refusez ce remboursement, ou indiquez qu’il n’a plus lieu d’être.', erreur: true },
    rien_rembourse: { texte: 'Shopify ne montre aucun nouveau remboursement sur cette commande. Faites-le dans Shopify, puis revenez.', erreur: true },
    pas_vous: { texte: 'Seule la personne qui a validé ce remboursement peut annuler sa validation ou le clore : c’est elle qui rembourse dans Shopify.', erreur: true },
  },
  retourInconnu: { texte: 'Le geste n’a pas abouti. Rechargez la page.', erreur: true },
} as const;

// Bouton « Rembourser » de la page d'une demande (REMBOURSEMENT-EQUIPE-1219, app/(app)/dossiers/[id]/rembourser.tsx) : une personne de l'équipe
// demande un remboursement, total ou partiel. Il devient une fiche à valider ; après « Je valide », le service rembourse dans Shopify (position « à
// confirmer »), sinon la personne le fait elle-même. Aucun texte ne part vers la cliente.
export const REMBOURSER_EQUIPE = {
  bouton: 'Rembourser',
  titre: 'Rembourser la cliente',
  commande: 'Commande',
  montant: 'Montant à rembourser, en euros',
  aideMontant: (restant: string) => `Il reste ${restant} à rembourser sur cette commande. Vous pouvez rembourser moins.`,
  aideMontantNonLu: 'Shopify n’a pas pu être relu : le montant restant est inconnu. Réessayez plus tard.',
  lecture: 'Je relis la commande dans Shopify…',
  rienARembourser: (commande: string) => `Il ne reste rien à rembourser sur la commande ${commande}.`,
  motif: 'Pourquoi',
  aideMotif: 'Quelques mots pour vos collègues, 3 à 200 caractères.',
  confirme: (montant: string, commande: string) => `Je confirme : rembourser ${montant} sur la commande ${commande}`,
  confirmeSansMontant: (commande: string) => `Je confirme : rembourser ce montant sur la commande ${commande}`,
  envoyer: 'Préparer le remboursement',
  // REMBOURSER-ET-PREVENIR-1225 : en une étape, depuis « À confirmer ».
  envoyerDirect: 'Rembourser et prévenir la cliente',
  envoyerDirectSansReponse: 'Rembourser',
  motifDirect: 'Demande de la cliente',
  suiteDirecte: 'Le service relit la commande, rembourse exactement ce montant dans Shopify, une seule fois, puis envoie l’e-mail. Si le remboursement par le service est coupé dans Réglages, la fiche vous dit de le faire dans Shopify.',
  suite: 'Le remboursement devient une fiche à valider, plus bas. Rien n’est remboursé avant « Je valide ». L’e-mail à la cliente se relit sur cette fiche, avant de valider.',
  retours: {
    creee: { texte: 'Remboursement préparé : il attend « Je valide » sur sa fiche, plus bas, avec l’e-mail à la cliente.', erreur: false },
    requalifiee: { texte: 'Remboursement préparé sur la fiche déjà ouverte pour cette commande : il attend « Je valide », avec l’e-mail à la cliente.', erreur: false },
    fiche_ouverte: { texte: 'Un remboursement est déjà ouvert pour cette commande. Validez-le, refusez-le ou fermez-le d’abord.', erreur: true },
    confirmation_requise: { texte: 'Cochez la confirmation du montant avant de préparer le remboursement.', erreur: true },
    montant_invalide: { texte: 'Écrivez un montant en euros, par exemple 12,50.', erreur: true },
    depasse_le_reste: { texte: 'Ce montant dépasse ce qui reste à rembourser sur la commande.', erreur: true },
    restant_change: { texte: 'Rien n’a été fait : la commande a déjà été remboursée, en tout ou partie, depuis l’ouverture de la page. Vérifiez le reste à rembourser avant de recommencer.', erreur: true },
    restant_inconnu: { texte: 'Shopify n’a pas pu être relu : rien n’est préparé. Réessayez plus tard.', erreur: true },
    devise: { texte: 'La cliente a payé dans une autre devise que l’euro : remboursez-la dans Shopify.', erreur: true },
    non_payee: { texte: 'La commande n’est pas payée, ou déjà remboursée en totalité : rien n’est préparé.', erreur: true },
    motif_invalide: { texte: 'Écrivez pourquoi vous remboursez, en 3 à 200 caractères.', erreur: true },
    commande_inconnue: { texte: 'Cette commande n’est pas celle de la demande.', erreur: true },
  },
  retourInconnu: { texte: 'Le remboursement n’a pas été préparé. Rechargez la page.', erreur: true },
} as const;

// H12 b, lot F : actions préparées par le service, confirmées par une personne (annulation, changement d'adresse, renvoi ;
// components/fiche-geste.tsx, page « À confirmer », page d'une demande). Jamais « geste », « ticket », « orderCancel » ni un code : on dit
// « annulation », « demande à Futurlog », « renvoi ». Le clic n'appelle rien depuis l'application : le service s'en occupe dans les minutes qui suivent.
// Fiches d'action closes par le service (revue du lot D) : une phrase par cause (core/gestes.ts DetailClos, vérifié par tsc), jamais « la commande a
// changé » pour tout. La suite « La demande vous revient. » est ajoutée par la fiche.
const PLUS_POSSIBLE_DE: Readonly<Record<DetailClos, string>> = {
  etape_hors_geste: 'Cette action ne correspond plus à la demande : rien n’est fait.',
  colis_parti: 'Le colis est déjà parti : le suivi répondra à la cliente.',
  nouveau_message: 'La cliente a écrit depuis votre clic : rien n’est fait. Lisez son dernier message.',
  reponse_equipe: 'Une personne de l’équipe lui a répondu depuis votre clic : rien n’est fait.',
  fil_humain: 'Cette conversation a été reprise par l’équipe : rien n’est fait.',
  conversation_gelee: 'Cette conversation est arrêtée : rien n’est fait.',
  etat_change: 'La commande a avancé chez Futurlog ou dans Shopify depuis votre clic : rien n’est fait.',
  deja_fait: 'La commande est déjà annulée, remboursée ou en retour : rien n’est fait.',
  absente_du_releve: 'Je ne retrouve pas la commande chez Futurlog : rien n’est fait.',
  adresse_inchangee: 'L’adresse n’a pas changé dans Shopify : rien n’est demandé à Futurlog.',
  adresse_illisible: 'Je n’arrive pas à lire l’adresse dans Shopify : rien n’est demandé à Futurlog.',
  pays_change: 'Le pays de livraison a changé dans Shopify, donc les frais et les taxes aussi : rien n’est demandé à Futurlog.',
  renvoi_non_relu: 'Je n’ai pas pu relire la commande d’origine : rien n’est créé.',
  recherche_incertaine: 'Je ne peux pas vérifier qu’aucun renvoi n’existe déjà : rien n’est créé.',
  deja_renvoyee: 'Cette commande a déjà été renvoyée par Futurlog : rien n’est créé une seconde fois.',
  stock: 'Le stock ne suffit pas : rien n’est créé.',
  lignes_hors_commande: 'Les articles demandés ne correspondent plus à la commande d’origine : rien n’est créé.',
  commande_introuvable: 'Je ne trouve plus la commande dans Shopify : rien n’est fait.',
  ticket_rendu_impossible: 'Je n’ai pas pu préparer la demande à Futurlog : rien n’est demandé.',
  ticket_deja_ligne: 'Une demande à Futurlog existe déjà pour cette commande : rien n’est demandé une seconde fois.',
  executeur_non_construit: 'Le service ne sait pas encore faire cette action : rien n’est fait.',
  tva_deja_identique: 'Ce numéro de TVA est déjà sur la commande : rien n’est changé.',
  tva_differente: 'La commande porte déjà un autre numéro de TVA : rien n’est changé, l’équipe tranche.',
  tva_illisible: 'Je n’arrive pas à relire le numéro de TVA dans le message ou dans Shopify : rien n’est changé.',
  tva_relue_differente: 'Le numéro de TVA de la commande a changé depuis la préparation : rien n’est changé.',
  retour_non_relu: 'Je n’ai pas pu relire les retours annoncés chez Futurlog : rien n’est demandé.',
  retour_deja_annonce: 'Un retour de cette commande est déjà annoncé chez Futurlog : rien n’est demandé une seconde fois.',
};
const ECHEC_DE: Readonly<Record<DetailEchec, string>> = {
  annulee_futurlog_pas_shopify: 'Annulée chez Futurlog, mais pas dans Shopify. Annulez-la dans Shopify à la main, sans rembourser.',
  ordercancel_refuse: 'Futurlog a annulé, mais Shopify a refusé l’annulation. Annulez-la dans Shopify à la main, sans rembourser.',
  ordercancel_echec: 'L’annulation dans Shopify n’a pas abouti. Annulez-la dans Shopify à la main, sans rembourser.',
  ticket_f6_refuse: 'Futurlog a refusé la demande d’annulation : rien n’est fait.',
  ticket_f7_refuse: 'Futurlog a refusé la demande de changement d’adresse : rien n’est changé chez Futurlog.',
  ordercreate_refuse: 'Shopify a refusé le renvoi : rien n’est créé.',
  orderupdate_refuse: 'Shopify a refusé l’ajout du numéro de TVA : rien n’est changé sur la commande.',
  ticket_f9_refuse: 'Futurlog a refusé la demande de retour du colis : rien n’est demandé.',
};
// Issue inconnue : où vérifier, selon la voie (la demande à Futurlog se vérifie dans MyFuturLog et la boîte, pas dans Shopify).
const AMBIGU_DE: Readonly<Record<VoieGeste, string>> = {
  ticket_f6: 'Je ne sais pas si la demande d’annulation est bien partie chez Futurlog. Regardez dans MyFuturLog et dans la boîte avant toute autre action.',
  ticket_f7: 'Je ne sais pas si la demande de changement d’adresse est bien partie chez Futurlog. Regardez dans MyFuturLog et dans la boîte avant toute autre action.',
  ordercreate: 'Je n’ai pas pu vérifier si le renvoi a été créé. Cherchez-le dans Shopify avant toute autre action.',
  orderupdate: 'Je ne sais pas si le numéro de TVA a bien été ajouté à la commande. Regardez-la dans Shopify avant toute autre action.',
  ticket_f9: 'Je ne sais pas si la demande de retour du colis est bien partie chez Futurlog. Regardez dans MyFuturLog et dans la boîte avant toute autre action.',
};
// Revue H13 (M11) : l'issue inconnue vient de l'annulation dans Shopify (après « Futurlog a annulé »), pas de la demande à Futurlog : où regarder.
const AMBIGU_ORDERCANCEL = 'Futurlog a annulé, mais je ne sais pas si la commande est bien annulée dans Shopify. Regardez-la dans Shopify avant toute autre action. Je ne rembourse rien : si elle est annulée, faites le remboursement vous-même.';
// Fiche confirmée (ou constat posé) dont la porte est fermée À L'AFFICHAGE : ce qui se passe vraiment, à la place de « Je m'en occupe ».
const EN_COURS: Readonly<Record<MotifClic, string>> = {
  arret: 'Le service est en pause : rien n’est fait tant qu’il l’est.',
  envoi_manuel_coupe: 'Envois depuis l’application coupés : rien n’est fait tant qu’ils le sont.',
  position_coupee: 'Cette action est coupée dans Réglages : rien n’est fait. Si rien n’a commencé, elle revient à confirmer ; sinon elle attend.',
  position_illisible: 'Je n’arrive pas à lire le réglage de cette action : par prudence, rien n’est fait pour l’instant.',
  reglages_illisibles: 'Je n’arrive pas à lire les réglages : par prudence, rien n’est fait pour l’instant.',
  sans_suite: 'Rien n’est fait pour l’instant.', texte_non_vu: 'Rien n’est fait pour l’instant.',
  ombre: 'Rien n’est fait pour l’instant.', envoi_coupe: 'Rien n’est fait pour l’instant.', disjoncteur_ouvert: 'Rien n’est fait pour l’instant.', mode_passage: 'Rien n’est fait pour l’instant.',
};

// Demandes répondues où il reste un geste (A-CONFIRMER-1225, components/demandes-a-confirmer.tsx), en tête de « À confirmer ».
export const A_CONFIRMER = {
  titre: 'Répondu, un geste reste à faire',
  intro: 'La cliente a déjà une réponse, ou Futurlog attend la vôtre. « C’est fait, sans écrire » range la demande sans prévenir la cliente.',
  illisible: 'Ces demandes n’ont pas pu être lues. Rechargez la page.',
  nomEnCours: 'Recherche du nom',
  allerA: 'Aller à un type de décision',
  groupes: { futurlog: 'Futurlog a écrit', argent: 'Remboursements', colis: 'Colis et commandes', suite: 'Autres suites' },
  // La décision, en titre de la carte (lib/carte-a-confirmer.ts decider) : elle nomme ce qui est à trancher, jamais un droit. Sans point final (docs/design.md §3).
  decision: {
    direRemboursement: (montant: string | null) => (montant === null ? 'Dire à la cliente que son remboursement est fait' : `Dire à la cliente que ses ${montant} sont remboursés`),
    photos: 'Envoyer à Futurlog les photos qu’il demande',
    attestation: 'Envoyer à Futurlog l’attestation et les justificatifs qu’il demande',
    demanderPhotos: 'Demander à la cliente les photos que Futurlog attend', // elle n'a envoyé aucune pièce
    demanderAttestation: 'Demander à la cliente les justificatifs que Futurlog attend',
    lireFuturlog: 'Lire le message de Futurlog et lui répondre',
    questionFuturlog: 'Répondre à la question de Futurlog',
    // Par sorte de message (core/suite-portail.ts). `accuse` et `interne` sont aussi ce que le tri rend quand il ne reconnaît rien, ou sur un mot isolé : titre neutre, le message est cité dessous.
    futurlog: {
      vide: 'Lire le message de Futurlog et lui répondre',
      equipe: 'Dire à Futurlog ce que vous décidez',
      interne: 'Lire le message de Futurlog et lui répondre',
      accuse: 'Lire le message de Futurlog, le relancer si besoin',
      nouvelle: 'Futurlog donne des nouvelles du colis : lui répondre si besoin',
    },
    mailFuturlog: 'Lire l’e-mail de Futurlog et y donner suite',
    conseils: {
      annulation: 'annuler la commande si elle n’est pas partie', modification_adresse: 'changer l’adresse ou le point relais', remboursement: 'rembourser la cliente',
      ticket_transporteur: 'ouvrir ou relancer la réclamation chez Futurlog', renvoi: 'renvoyer le produit', facture: 'envoyer la facture', geste_commercial: 'décider d’un geste commercial',
    },
    rembourserOuNon: 'Accorder ou refuser le remboursement',
    choisir: (a: string, b: string) => `Choisir : ${a} ou ${b}`,
    decider: (choses: readonly string[]) => `À faire : ${choses.slice(0, -1).join(', ')} et ${choses.at(-1) ?? ''}`,
    tenir: 'Faire ce qui a été annoncé, puis le dire à la cliente',
    lire: 'Lire la demande et y donner suite',
  },
  // Ce que mesure l'attente, nommé : à côté du nom de la cliente, « attend depuis 6 h » se lisait comme son attente à elle.
  depuis: { futurlog: (ilYa: string) => `Futurlog a écrit ${ilYa}`, reponse: (ilYa: string) => `nous avons répondu ${ilYa}`, cliente: (ilYa: string) => `a écrit ${ilYa}` },
  // Les faits, un par étiquette (lib/carte-a-confirmer.ts faitsDeLaCarte).
  titreFaits: 'Ce que l’on sait',
  faits: {
    commandeDu: (jour: string) => `Commande du ${jour}`,
    produit: (n: number, titre: string) => `${n}\u00a0× ${titre}`,
    autres: (n: number) => ` et ${n} autre${n > 1 ? 's' : ''} article${n > 1 ? 's' : ''}`,
    renvoyee: (reference: string) => `Déjà renvoyée sous le n°\u00a0${reference}`,
    retourAnnonce: (jour: string) => `Retour annoncé le ${jour}, pas encore revenu`,
    retourRevenu: (jour: string) => `Retour revenu à l’entrepôt le ${jour}`,
    reclamation: (n: string, jour: string) => `Réclamation n°\u00a0${n}, ouverte le ${jour}`,
    reclamationOuverte: (jour: string) => `Réclamation ouverte le ${jour}`, // son n° est écrit avec le message de Futurlog
    reclamationReglee: (n: string, jour: string) => `Réclamation n°\u00a0${n} du ${jour}, réglée`,
    ecritAFuturlog: (jour: string) => `Vous avez écrit à Futurlog le ${jour}`,
    rembourse: (montant: string | null) => (montant === null ? 'Déjà remboursée' : `Déjà remboursée de ${montant}`),
    gesteFait: { annulation: 'Commande annulée', adresse: 'Adresse changée', renvoi: 'Renvoi créé', tva: 'N° de TVA ajouté', retour: 'Retour du colis demandé' } as Record<string, string>,
    photos: (n: number) => (n > 1 ? `${n} photos ou vidéos reçues` : '1 photo ou vidéo reçue'),
  },
  cliente: 'La cliente',
  futurlog: 'Futurlog',
  futurlogNumero: (n: string, quand: string | null) => `n°\u00a0${n}${quand === null ? '' : `, ${quand}`}`,
  promis: 'Nous avons promis',
  repondu: 'Nous avons répondu',
  lireEntier: 'Lire en entier',
  reduire: 'Réduire',
  emailRetire: '[e-mail]',
  telephoneRetire: '[téléphone]',
  reponseType: (nom: string) => `Réponse type « ${nom} ».`,
  repondre: 'Répondre à la cliente',
  pieces: 'Ses pièces, vues par le service',
  reponseTypeChoix: 'Réponse type',
  reponseLibre: 'Écrire moi-même',
  rembourser: 'Rembourser',
  reclamation: 'Voir la réclamation Futurlog',
  shopify: 'Ouvrir dans Shopify',
  aideRepondre: 'Faites d’abord ce que l’e-mail annonce. La réponse part comme depuis la demande : la conversation est relue juste avant, et rien ne part si la cliente a écrit entre-temps.',
  envoyer: 'Envoyer',
  fait: 'C’est fait, sans écrire',
  lienAujourdhui: (n: number) => `${n} demande${n > 1 ? 's' : ''} répondue${n > 1 ? 's' : ''}, un geste reste à faire`,
  ouvrir: 'Ouvrir la demande',
  repondreFuturlog: 'Répondre à Futurlog',
  envoyerPreuves: 'Envoyer les preuves à Futurlog',
  envoye: { planifie: 'Votre réponse est enregistrée : elle part dans quelques minutes.', attente_planifie: 'Votre réponse est enregistrée : elle part avec la prochaine tournée.' } as Record<string, string>,
  regle: (n: number) => (n > 0 ? 'C’est noté : la demande est réglée.' : 'Rien n’a changé : la demande était déjà réglée.'),
} as const;

export const GESTE = {
  titrePage: 'À confirmer',
  ongletNavigateur: 'À confirmer · SAV Brow.X',
  intro: 'Le service prépare, vous confirmez. Ce qui passe seul est indiqué sur la fiche.', // raccourcie le 2026-12-19
  titreListe: 'Actions à confirmer',
  vide: 'Rien n’attend votre clic.',
  illisible: 'Les actions à confirmer n’ont pas pu être lues. Rechargez la page.',
  illisibleAujourdhui: 'Les actions à confirmer n’ont pas pu être lues.',
  illisibleEssais: 'Les actions préparées en essai n’ont pas pu être lues. Rechargez la page.',
  titreEssais: 'Actions préparées en essai',
  aideEssais: 'Le service a préparé ces actions pour vérifier son jugement. Rien n’a été fait et la cliente n’a rien reçu.',
  titreDemande: 'Actions',
  voirListe: 'Voir tout ce qui est à confirmer',
  voirDemande: 'Voir la demande',
  essai: 'Essai',
  type: { annulation: 'Annulation', adresse: 'Changement d’adresse', renvoi: 'Renvoi', tva: 'Numéro de TVA', retour: 'Retour du colis' },
  titre: (commande: string, type: string) => `Commande ${commande}, ${type.toLocaleLowerCase('fr-FR')}`,
  etat: {
    a_confirmer: 'À confirmer', confirme: 'Confirmé', attente_futurlog: 'Demandé à Futurlog', fait: 'Fait', trop_tard: 'Trop tard', refuse: 'Refusé',
    sans_objet: 'Plus lieu d’être', echec: 'Pas abouti', ambigu: 'À vérifier',
  },
  pourquoi: {
    annulation: 'La cliente demande l’annulation de sa commande.',
    adresse: 'La cliente demande à changer l’adresse de livraison.',
    renvoi: 'Un renvoi gratuit est préparé pour cette commande.',
    tva: 'La cliente donne son numéro de TVA pour la facture : seul ce numéro est ajouté à la commande.',
    retour: 'La cliente veut annuler, mais le colis est déjà prêt ou parti : Futurlog ne peut plus l’arrêter, seulement le faire revenir.',
  },
  // État Futurlog lu à la préparation (la voie en vient), avec son heure : jamais présenté comme lu à l'instant.
  situation: {
    ticket_f6: (le: string) => `À la préparation, ${le}, la commande était en préparation chez Futurlog : seule Futurlog pouvait encore l’arrêter.`,
    ticket_f7: (le: string) => `À la préparation, ${le}, la commande n’était pas encore en préparation chez Futurlog.`,
    ordercreate: (_le: string) => 'Le renvoi part à la même adresse que la commande d’origine.',
    orderupdate: (_le: string) => 'La commande n’a pas encore de numéro de TVA dans Shopify.',
    ticket_f9: (le: string) => `À la préparation, ${le}, le colis était déjà prêt ou parti chez Futurlog : il ne peut plus être arrêté, seulement revenir.`,
  },
  ceQueJeVaisFaire: 'Ce que je vais faire',
  etapes: {
    ticket_f6: ['Demander à Futurlog d’arrêter la commande.', 'Envoyer à la cliente la réponse prête ci-dessous.', 'Relire chez Futurlog à chaque créneau si la commande est arrêtée.',
      'Faire annuler la commande dans Shopify, sans la rembourser.', 'Le remboursement a sa propre fiche.'],
    ticket_f7: ['Vous changez l’adresse dans Shopify.', 'Je relis l’adresse dans Shopify, puis je demande le changement à Futurlog.', 'Quand Futurlog répond, vous me dites ce qu’il a fait.'],
    ordercreate: ['Créer dans Shopify une commande de renvoi à 0 €, avec les articles ci-dessous.', 'Envoyer à la cliente la réponse prête ci-dessous.'],
    orderupdate: ['Relire la commande dans Shopify : si elle porte déjà un autre numéro de TVA, rien n’est changé et la demande vous revient.', 'Ajouter le numéro de TVA écrit par la cliente à la commande, sans toucher à l’adresse, au nom ni au montant.', 'Envoyer à la cliente la réponse prête ci-dessous, une fois l’ajout confirmé.'],
    ticket_f9: ['Relire la commande chez Futurlog et dans Shopify : si un retour est déjà annoncé, rien n’est redemandé.', 'Demander à Futurlog le retour du colis à l’entrepôt, une seule fois.', 'Envoyer à la cliente la réponse prête ci-dessous, une fois la demande faite.', 'Vous prévenir quand le colis est revenu : le remboursement reste à vous.'],
  },
  bouton: { ticket_f6: 'Demander l’annulation à Futurlog', ticket_f7: 'C’est fait dans Shopify', ordercreate: 'Créer le renvoi', orderupdate: 'Ajouter le numéro de TVA', ticket_f9: 'Demander le retour à Futurlog' },
  confirme: {
    annulation: 'Je confirme l’annulation de cette commande',
    adresse: 'Je confirme : la nouvelle adresse est enregistrée dans Shopify',
    renvoi: 'Je confirme ce renvoi gratuit',
    tva: 'Je confirme : ce numéro de TVA est celui de la cliente',
    retour: 'Je confirme : la cliente veut annuler et le colis doit revenir',
  },
  consigneAdresse: 'Faites le changement dans Shopify, puis dites-le moi.',
  ouvrirShopify: 'Ouvrir la commande dans Shopify',
  sansLien: 'Cherchez la commande par son numéro dans Shopify.',
  apresClic: 'Je m’en occupe dans les minutes qui suivent votre clic.',
  reponsePrete: 'Réponse prête',
  partira: {
    clic: 'Elle partira juste après votre clic.',
    constat: 'Elle partira seule quand Futurlog aura fait le changement et que le colis portera un transporteur connu, si les envois depuis l’application sont ouverts ; sinon la demande vous revient.',
    remboursement: 'Elle partira seule une fois le remboursement fait, avec le montant relu dans Shopify, si les envois depuis l’application sont ouverts ; sinon la demande vous revient.',
  },
  voirReponse: 'Voir la réponse',
  prenomNote: 'Le prénom de la cliente est ajouté à l’envoi quand il est sûr.',
  reponseIllisible: 'Je n’arrive pas à préparer la réponse : elle ne partira pas et la demande vous reviendra.',
  transporteurInconnu: 'Le nom du transporteur n’est pas encore connu : je ne peux pas encore vous montrer cette réponse en entier. Elle partira seule quand le colis portera un transporteur connu.',
  // Clic impossible : la phrase dit pourquoi, le bouton n'est pas dessiné (motifs de lib/gestes-ecran.ts clicPermis).
  bloque: {
    position_coupee: 'Cette action est coupée dans Réglages : rien n’est fait. Faites-la vous-même, comme d’habitude.',
    position_illisible: 'Je n’arrive pas à lire le réglage de cette action : par prudence, rien n’est fait.',
    reglages_illisibles: 'Je n’arrive pas à lire les réglages : par prudence, rien n’est fait.',
    arret: 'Le service est en pause : rien n’est fait.',
    envoi_manuel_coupe: 'Envois depuis l’application coupés : rien n’est fait.',
    texte_non_vu: 'Rien n’est fait.',
    sans_suite: 'Il n’y a rien à faire partir depuis cette fiche : à vous, comme d’habitude.',
    ombre: 'Rien n’est fait.', envoi_coupe: 'Rien n’est fait.', disjoncteur_ouvert: 'Rien n’est fait.', mode_passage: 'Rien n’est fait.',
  },
  refuser: 'Je refuse',
  motif: 'Pourquoi vous refusez',
  motifAide: 'Quelques mots pour votre collègue, 3 à 500 caractères.',
  envoyerRefus: 'Confirmer mon refus',
  sansObjet: 'Plus lieu d’être',
  sansObjetConfirme: 'Je confirme : cette action n’a plus lieu d’être, rien n’est fait',
  sansObjetBouton: 'Clore cette action',
  confirmePar: (par: string, le: string) => `Confirmé par ${par}, ${le}.`,
  confirmeAuto: 'Lancé par le service.',
  // H13 : fiche née en automatique alors que l'action est revenue à « confirmé » (ou que l'automatique est en pause) : elle attend un clic.
  autoEnAttente: 'Préparé par le service en automatique, mais l’automatique ne joue pas en ce moment : rien n’est fait sans votre clic.',
  // Revue H13 (M12) : étapes d'une annulation selon les réglages (lib/gestes-ecran.ts suiteAnnulation) ; les trois premières ne changent pas.
  etapesAnnulation: {
    annulation: { service: 'Annuler la commande dans Shopify, sans la rembourser.', personne: 'Vous demander d’annuler la commande dans Shopify, sans la rembourser.' },
    remboursement: {
      coupe: 'Le remboursement est coupé dans Réglages : vous le faites vous-même dans Shopify.',
      personne: 'Ouvrir une fiche de remboursement : vous remboursez dans Shopify.',
      service_au_clic: 'Ouvrir une fiche de remboursement : je rembourse après votre « Je valide ».',
      service_seul: 'Rembourser seul, dans les limites posées dans Réglages ; un montant au-dessus de ces limites vous revient.',
    },
  },
  // H13 : étapes où la fiche attend quelque chose d'autre qu'un clic ; le service relit seul à chaque créneau.
  etapeEnCours: {
    annulation_shopify_main: 'Annulez la commande dans Shopify, sans rembourser. Je relis Shopify à chaque créneau et je passe seul à la suite ; le remboursement a sa propre fiche.',
    ordercancel_job: 'Shopify est en train d’annuler la commande, sans la rembourser : je relis où elle en est au créneau suivant, sans jamais redemander.',
    attente_transporteur: 'Futurlog a fait le changement. La réponse à la cliente partira dès que le colis porte un transporteur connu.',
    renvoi_shopify_main: 'Créez le renvoi dans Shopify à 0 €, pour la même cliente et les mêmes articles, puis donnez-moi son numéro. Je le relis dans Shopify avant d’écrire à la cliente.',
    attente_expedition_renvoi: 'Le renvoi est créé dans Shopify. La cliente a reçu son numéro ; je lui envoie le lien de suivi dès que Futurlog l’expédie.',
  },
  // H13, fin : renvoi (constat sur la page d'une demande, n° d'un renvoi créé à la main, envoi en retard chez Futurlog).
  renvoi: {
    // Le formulaire : lib/vocabulaire-renvoi.ts (RENVOI-ARTICLES-1228).
    ensuite: { confirme: 'Je prépare le renvoi ; il attend ensuite votre clic sur « Créer le renvoi ».', auto: 'Je prépare le renvoi ; il attend votre clic sur « Créer le renvoi », ou part seul selon Réglages si Futurlog a reconnu l’erreur ou la perte.' },
    adresse: 'Il partira à cette adresse',
    articles: 'Articles à renvoyer',
    article: (sku: string, quantite: number) => `${sku} : ${quantite}`,
    numero: 'Numéro du renvoi créé dans Shopify',
    numeroAide: 'Le numéro de la nouvelle commande, par exemple #15999.',
    noter: 'C’est créé dans Shopify',
    numeroNote: (numero: string, par: string, le: string) => `Renvoi ${numero} noté par ${par}, ${le}. Je le relis dans Shopify au prochain créneau.`,
    nonTransmis: 'Futurlog n’a toujours pas expédié le renvoi, deux jours ouvrés après sa création. Regardez dans MyFuturLog : je continue à suivre.',
  },
  jeMEnOccupe: 'Je m’en occupe.',
  enCours: EN_COURS,
  attente: (le: string) => `Demande envoyée à Futurlog, ${le}. Quand Futurlog répond dans la boîte, dites-moi ce qu’il a fait :`,
  constat: { annulation: 'Futurlog a annulé', adresse: 'Futurlog a fait le changement', renvoi: 'Futurlog a fait le changement', tva: 'Futurlog a fait le changement', retour: 'Futurlog a fait le changement', trop_tard: 'Futurlog dit que c’est trop tard', repris: 'Je reprends la main' },
  constatDit: (par: string, le: string) => `${par} me l’a dit, ${le}.`,
  constatRepris: (par: string, le: string) => `Vous avez repris la main (${par}, ${le}) : rien d’autre n’est fait.`,
  fait: {
    annulation: (le: string) => `Fait, ${le} : la commande est annulée dans Shopify, sans remboursement. Le remboursement suit sur sa propre fiche.`,
    adresse: (le: string) => `Fait, ${le} : Futurlog a changé l’adresse.`,
    renvoi: (le: string) => `Fait, ${le} : le renvoi est créé dans Shopify.`,
    tva: (le: string) => `Fait, ${le} : le numéro de TVA est ajouté à la commande dans Shopify.`,
    retour: (le: string) => `Fait, ${le} : le retour du colis est demandé à Futurlog. Je vous préviens quand il est revenu ; le remboursement reste à vous.`,
  },
  // Revue H13 (M8) : ce qui suit l'annulation, selon ce que le service a relu dans Shopify (`detail` du geste, jobs/actions.ts annulationConclue).
  faitAnnulationDe: {
    rembourse_par_annulation: (le: string) => `Fait, ${le} : la commande est annulée dans Shopify, mais Shopify indique un remboursement. Vérifiez-le : la demande vous revient.`,
    paiement_libere: (le: string) => `Fait, ${le} : la commande est annulée dans Shopify. Le paiement n’avait pas été encaissé : il n’y a rien à rembourser.`,
    statut_financier_inattendu: (le: string) => `Fait, ${le} : la commande est annulée dans Shopify. Je ne sais pas lire son paiement : regardez le remboursement vous-même.`,
    remboursement_a_faire: (le: string) => `Fait, ${le} : la commande est annulée dans Shopify, sans remboursement. Le remboursement est coupé dans Réglages : faites-le vous-même dans Shopify.`,
  } as Record<string, (le: string) => string>,
  tropTard: {
    annulation: 'Futurlog dit que c’est trop tard : la commande part. La demande vous revient.',
    adresse: 'Futurlog dit que c’est trop tard : le colis part à l’adresse d’origine. Remettez-la dans Shopify. La demande vous revient.',
    renvoi: 'Trop tard. La demande vous revient.',
    tva: 'Trop tard. La demande vous revient.',
    retour: 'Trop tard. La demande vous revient.',
  },
  // Revue de la vague 4 : annulation automatique, T13 planifiée ou partie (store/gestes.ts reponseT13) : rien ne revient à l'équipe.
  tropTardReponse: {
    planifiee: 'Futurlog dit que c’est trop tard : la commande part. La réponse « commande trop avancée » part seule à la cliente.',
    envoyee: 'Futurlog dit que c’est trop tard : la commande part. La cliente a reçu la réponse « commande trop avancée ».',
  },
  refusePar: (par: string, le: string) => `Refusé par ${par}, ${le}`,
  motifDit: (m: string) => `Motif : ${m}`,
  closePar: (par: string, le: string) => `Clos par ${par}, ${le}. Rien n’est fait.`,
  reprise: 'Vous avez repris la main : rien d’autre n’est fait.',
  plusPossible: 'Plus possible : rien n’est fait.',
  plusPossibleDe: PLUS_POSSIBLE_DE,
  demandeRevient: 'La demande vous revient.',
  adresseARemettre: 'L’adresse a peut-être déjà été changée dans Shopify : remettez-la ou prévenez Futurlog.',
  echec: 'Cela n’a pas abouti, rien n’est fait. La demande vous revient.',
  echecDe: ECHEC_DE,
  ambiguDe: AMBIGU_DE,
  ambiguOrderCancel: AMBIGU_ORDERCANCEL,
  verifieConfirme: 'J’ai vérifié : je m’occupe moi-même de la suite',
  verifieBouton: 'Clore : c’est vérifié',
  verifiePar: (par: string, le: string) => `Vérifié et clos par ${par}, ${le}. La suite est à vous.`,
  ceQueJaiVerifie: 'Ce que je vérifie',
  verifie: (le: string) => `Préparé par le service, ${le}. À la préparation, la cliente écrivait avec la même adresse que la commande. Juste avant d’agir, je relis la commande dans Shopify, son état chez Futurlog et la conversation : au moindre changement, je ne fais rien et la demande vous revient.`,
  lienAujourdhui: (n: number) => `${n} action${n > 1 ? 's' : ''} à confirmer`,
  retours: {
    confirme: { texte: 'C’est confirmé. Je m’en occupe dans les minutes qui suivent.', erreur: false },
    confirme_attente: { texte: 'C’est confirmé. Je m’en occupe au prochain créneau, à 11 h ou à 19 h 30, du dimanche au vendredi.', erreur: false },
    refuse: { texte: 'Action refusée : rien n’est fait.', erreur: false },
    sans_objet: { texte: 'Action close : rien n’est fait.', erreur: false },
    verifie: { texte: 'C’est noté : la fiche est close, la suite est à vous.', erreur: false },
    constat: { texte: 'C’est noté. Je m’en occupe dans les minutes qui suivent.', erreur: false },
    constat_attente: { texte: 'C’est noté. Je m’en occupe au prochain créneau, à 11 h ou à 19 h 30, du dimanche au vendredi.', erreur: false },
    deja: { texte: 'Une autre personne s’en est déjà occupée : la fiche est à jour.', erreur: true },
    essai: { texte: 'Cette action est un essai : aucun clic n’est possible.', erreur: true },
    introuvable: { texte: 'Cette action n’existe plus.', erreur: true },
    confirmation_requise: { texte: 'Cochez la confirmation avant de cliquer.', erreur: true },
    renvoi_a_verifier: { texte: 'Rien n’est parti : un brouillon existe déjà, ou la commande est celle d’une autre adresse e-mail. Vérifiez, cochez la case sur la fiche, puis recommencez.', erreur: true },
    motif_invalide: { texte: 'Écrivez pourquoi vous refusez, en 3 à 500 caractères.', erreur: true },
    constat_inconnu: { texte: 'Je n’ai pas compris ce que Futurlog a fait. Rechargez la page.', erreur: true },
    position_coupee: { texte: 'Cette action est coupée dans Réglages : rien n’est fait.', erreur: true },
    position_illisible: { texte: 'Je n’arrive pas à lire le réglage de cette action : rien n’est fait.', erreur: true },
    reglages_illisibles: { texte: 'Je n’arrive pas à lire les réglages : rien n’est fait.', erreur: true },
    arret: { texte: 'Le service est en pause : rien n’est fait.', erreur: true },
    envoi_manuel_coupe: { texte: 'Envois depuis l’application coupés : rien n’est fait.', erreur: true },
    sans_suite: { texte: 'Il n’y a rien à faire partir depuis cette fiche : rien n’est fait.', erreur: true },
    renvoi_prepare: { texte: 'Le renvoi est préparé : il attend votre confirmation dans la liste des actions.', erreur: false },
    renvoi_prepare_auto: { texte: 'Le renvoi est préparé : je le crée seul au prochain créneau, dans les limites posées dans Réglages.', erreur: false },
    renvoi_position_coupee: { texte: 'Le renvoi est coupé dans Réglages : rien n’est préparé.', erreur: true },
    renvoi_reglage_illisible: { texte: 'Je n’arrive pas à lire les réglages du renvoi : rien n’est préparé.', erreur: true },
    renvoi_sans_commande: { texte: 'Je ne sais pas encore quelle commande renvoyer : rien n’est préparé.', erreur: true },
    renvoi_perte_non_reglee: { texte: 'Le renvoi après une perte n’est pas ouvert dans Réglages : rien n’est préparé.', erreur: true },
    renvoi_sans_lignes: { texte: 'Donnez au moins un article à renvoyer.', erreur: true },
    renvoi_lignes_invalides: { texte: 'Chaque article demande une référence différente et une quantité de 1 à 20, vingt articles au plus.', erreur: true },
    renvoi_deja_ouvert: { texte: 'Un renvoi ou une autre action est déjà ouvert pour cette commande : rien n’est préparé.', erreur: true },
    renvoi_deja_traite: { texte: 'Un renvoi a déjà été préparé pour cette commande, et le service n’en crée qu’un par commande : rien n’est préparé. S’il faut encore renvoyer, préparez un brouillon dans Shopify.', erreur: true },
    renvoi_commande_inconnue: { texte: 'Cette commande n’est pas celle de la demande : rien n’est préparé.', erreur: true },
    renvoi_conversation_reprise: { texte: 'L’équipe a pris cette conversation en main : le service n’y crée pas de renvoi. Préparez un brouillon dans Shopify, ou cliquez d’abord sur « Le service peut reprendre ».', erreur: true },
    renvoi_deja_renvoyee: { texte: 'Futurlog a déjà renvoyé cette commande : rien n’est préparé. S’il faut un autre colis, préparez un brouillon dans Shopify.', erreur: true },
    renvoi_brouillon_existe: { texte: 'Un brouillon Shopify existe déjà pour cette commande : rien n’est préparé.', erreur: true },
    renvoi_dossier_introuvable: { texte: 'Cette demande n’existe plus.', erreur: true },
    renvoi_note: { texte: 'C’est noté. Je relis le renvoi dans Shopify dans les minutes qui suivent.', erreur: false },
    renvoi_note_attente: { texte: 'C’est noté. Je relis le renvoi dans Shopify au prochain créneau, à 11 h ou à 19 h 30, du dimanche au vendredi.', erreur: false },
    renvoi_main_numero: { texte: 'Ce numéro ne ressemble pas à un numéro de commande, par exemple #15999.', erreur: true },
    renvoi_main_meme_commande: { texte: 'C’est le numéro de la commande d’origine : donnez celui du renvoi.', erreur: true },
    renvoi_main_deja: { texte: 'Un numéro de renvoi est déjà noté sur cette fiche.', erreur: true },
    renvoi_main_deja_utilise: { texte: 'Ce numéro de renvoi est déjà noté pour une autre commande : vérifiez le numéro dans Shopify.', erreur: true },
  },
  retourInconnu: { texte: 'Le clic n’a pas abouti. Rechargez la page.', erreur: true },
  // Réglages (page /reglages, sans refonte) : une rangée de l'équipe pour les trois actions, une carte par action dans les réglages techniques.
  reglages: {
    titre: 'Actions sur les commandes',
    titreTechnique: 'Actions du service',
    phrase: 'Chaque action dit ce qui se passe aujourd’hui. Vous pouvez couper une action ; seul Simon l’ouvre ou la passe en automatique.',
    nom: { annulation: 'Annulation', adresse: 'Changement d’adresse', renvoi: 'Renvoi', remboursement: 'Remboursement', tva: 'Numéro de TVA', retour: 'Retour du colis' },
    position: { coupe: 'Coupé', confirme: 'À confirmer', auto: 'Automatique' },
    illisible: 'illisible',
    couper: (type: string) => `Couper : ${type.toLocaleLowerCase('fr-FR')}`,
    confirmerCouper: (type: string) => `${type} : plus rien n’est fait, même une action déjà confirmée qui n’a pas commencé. Seul Simon peut rouvrir.`,
  },
} as const;

// Étiquettes par sujet (ETIQUETTES-1215, décision de Simon du 2026-12-15, 12 h 33) : l'équipe choisit, sujet par sujet, qui répond.
// Pendant l'essai, le service applique ce choix sur ce qu'il aurait fait (simulation) ; rien de plus ne part.
export const ETIQUETTES_EQUIPE = {
  groupe: 'Qui répond, par sujet',
  sante: 'Santé (allergie, réaction, grossesse)',
  mots: { service: 'Le service répond', a_valider: 'À valider', equipe: 'L’équipe garde' },
  phrases: {
    service: 'Le service traite ce sujet comme aujourd’hui.',
    a_valider: 'Le service prépare la réponse ; rien ne part sans le clic d’une personne de l’équipe.',
    equipe: 'Le service vous laisse la demande, sans rien préparer.',
  },
  phraseSante: 'La santé ne part jamais seule : vous choisissez seulement si une réponse est préparée pour vous.',
  effets: {
    service: 'Le service traitera de nouveau ce sujet comme aujourd’hui.',
    a_valider: 'Le service préparera la réponse de ce sujet ; elle attendra votre clic. Pendant l’essai, cela se voit d’abord dans les simulations.',
    equipe: 'Le service vous laissera les demandes de ce sujet, sans rien préparer. Pendant l’essai, cela se voit d’abord dans les simulations.',
  },
} as const;

// Carte de notification dont la cliente n'a pas de nom lu (ni Shopify, ni son message) : un libellé humain et le n° de la demande, jamais une empreinte.
export const CLIENTE_SANS_NOM = (dossier: number): string => `Une cliente, demande n° ${dossier}`;

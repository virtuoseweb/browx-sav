// Routeur déterministe de Brow.X (docs/routage.md §2 à §5). Fonction pure : aucun I/O, aucune horloge implicite
// (l'instant est `entree.contexte.maintenant`). Le classifieur ne décide pas : il produit des données ; la route
// vient du code, des vetos, des signaux, de la concordance A = B, des données réelles, de la table du §3, de
// l'information manquante du §4 et de la checklist du §5. Toute incertitude devient une exception, jamais une action, sauf
// le doute que la demande de précision T9 peut lever (point 9, Simon, 2026-11-10 : §4 point 7).
import { stripQuoted, texteSousCitation } from './anonymize.ts';
import { extraireTva } from './tva.ts';
import {
  ENLEVEMENT_AU_PLUS_TARD_MIN,
  memeJourParis,
  estJourOuvre,
  joursOuvresEntreInstants,
  minutesDansLaJournee,
  partiesParis,
  dateEnvoi,
  recuLeDe,
  prochainEnvoi,
  prochainPassage,
} from './route/calendrier.ts';
import { sortieFusionnee } from './fusion.ts';
import {
  FORMULES_CLOTURE, LANGUES_COMPRISES, langueDetectee, langueHorsListe, preuveDeLangue, lire, MOTS_COMMERCIAUX, partenariatEcrit, partenariatPositif, plusieursCommandesEvoquees, preuveDemandeRetour,
  champCommandeNeutre, demandeTvaSeule, propositionPartenariat, sansRaisonT13, vocabulaireFerme, VOCABULAIRE_T13, VOCABULAIRE_T13_EN, VOCABULAIRE_T16, VOCABULAIRE_T18, VOCABULAIRE_T9, VOCABULAIRE_T9_NUMERO, VOCABULAIRE_T150, voixEntreprise,
  delaiDemande, motExpress, paysTiersDouaneEcrit, questionBoutique, questionDouane, questionObtention, vetosFaq, motsDeReprise, nomsRenseignesEcrits,
  offreDeProduitSeule, offreDeServiceSeule, sujetProduitEcrit, SUJETS_PRODUIT, signalementLu, litigeLu, dommageEcrit,
} from './route/lexiques.ts';
import type { Familles, LangueComprise } from './route/lexiques.ts';
import {
  chiffres,
  chiffresVoisins,
  codesPostaux,
  formaterNumero,
  numeroSeul,
  numerosLarges,
  numerosNus,
  numerosStricts,
  referenceEtrangere,
  referencesTemporelles,
} from './route/numero.ts';
import { lienSuiviConforme } from './route/lien-suivi.ts';
import { ecritAvantLivraison } from './livraison.ts';
import { dateLivraisonCitable, immobiliteLue } from './suivi-transporteur.ts';
import type { SuiviTransporteur } from './suivi-transporteur.ts';
import { familleNegociation, familleProAnglaise, formateurADocumente, lecturePartenariat, relanceNegociation, sansGesteCommercial } from './route/negociation.ts';
import { varianteT4, articleManquantLu, contexteDesPieces, decisionPieceIgnoree, documentSeulementAccompagne, estCodeOuvrablePiece, f3SansClic, issueDesPieces, vetoPieceNonDemandee, vetoPieceSansCode } from './route/pieces.ts';
import { NON_RETIRE } from './route/non-retire.ts';
import { compterMots, jetons, motif, plier, contient, positions } from './route/texte.ts';
import { couperFlux, FLUX_DU_CODE, fluxDeDecision } from './flux.ts';
import { CONVERSATION_INITIALE, lireReponse } from './conversation.ts';
import { causeLevee, decisionRelance, memeModele, plafondAtteint, typeParRegle } from './suite.ts';
import type { IssueSuite, SourceSuite, TypeSuite } from './suite.ts';
import { argentConditionnelSeul, consigneLue, paiementConteste } from './exclusions-dures.ts';
import { CODES_NEGOCIATION_REPONDUS, INTENTIONS_SANS_PARCOURS, CODES_TABLE_LEVEE, INTENTIONS, LEVEE_ARGENT_CONDITIONNEL, LEVEE_SIGNAL_TRANSPORTEUR, MESSAGES_ATTENTE, MODELES, MODELES_OMBRE_SEULE, brouillonFerme, NATURE_APRES_T9, PAYS_UE, SIGNAUX, SOUS_TYPES_LUS } from './route/types.ts';
import type {
  AutreCommande,
  CodeAction,
  CodeMessage,
  CommandeLue,
  Diagnostic,
  Entree,
  FaitsReprise,
  Intention,
  LeveeFiche,
  PieceIgnoreeOmbre,
  Route,
  Signal,
  Sortie,
  Manque,
  ReclamationLue,
  SortieClassifieur,
} from './route/types.ts';

export * from './route/types.ts';

// --- Constantes de la spec ---
const FENETRE_R6_JOURS = 15; // N : valeur de départ, à recaler avec M1 (R6)
// T66 depuis un autre fil (revue du 2026-11-21) : un de nos envois parti moins de ce délai avant le premier message de l'unité (ou après lui) ne vaut
// pas une réclamation « en cours » dont la cliente demande l'avancement : la relance R4 garde l'exception. Valeur prudente, à confirmer (T66-DELAI-MIN).
export const DELAI_MIN_T66_JOURS = 1;
export const IMMOBILE_N_JO = 2; // N = 2 jours ouvrés (§3.1, ligne C, Brow.X, 2026-11-10, point 7)
// Colis non enlevé : réclamation après plus de 1 jour ouvré (§3.1 ligne C, colisée ; SUIVI-COLIS-RECLAMATION la lit aussi chez le transporteur).
export const NON_ENLEVE_N_JO = 1;
export const RECENT_N_JO = 2; // N = 2 jours ouvrés : « mouvement récent » de la ligne B, T11 (Simon, 2026-11-15, à confirmer par Brow.X) ; strictement moins de N
// T10 : garde d'âge de la ligne A du §3.1 (« créée il y a 15 jours au plus »), la fenêtre R6 en JOURS CALENDAIRES (date de création Shopify, comme
// R5 et R6), non les jours ouvrés des seuils de suivi ; au-delà, une commande « en préparation » est une anomalie, pas un message d'attente.
// Garde d'âge de T10 (§3.1 A, 2026-11-16, remplace la fenêtre R6 de 15 jours calendaires) : au plus 1 jour ouvré depuis la création Shopify.
// La préparation va de 21 h la veille à 15 h, l'enlèvement suit après 16 h (docs/capacites-sav.md) : une commande encore en 1, 25 ou 30 après plus
// d'un jour ouvré est une anomalie que l'équipe doit voir, et « en cours de préparation, très prochainement » y serait faux (seul dossier fermé de
// l'export : commande du lundi encore en préparation le samedi, 3 jours ouvrés avec un férié). Resserrement : un cas sort de T10, aucun n'y entre.
export const COMMANDE_EN_PREPARATION_MAX_JO = 1;
export const PIECE_MIN_KO = 30; // R12 d (jobs/entree.ts le lit pour la taille d'une image en ligne inconnue)
const MOTS_MAX_REPRISE = 25; // R3
const MOTS_COURT = 20; // « message court » du veto de sans_demande (§2.1) : seuil nommé
const CARRIER_CONNU = /^(?:GLS_|GLD_|DPD_|DPC_|MRE|CPR|UPS|CHR|COL|DHL)/; // flux-livre-non-recu.md §5
const STATE_CODES_CONNUS: readonly number[] = [1, 6, 25, 30, 40, 55, 60, 70, 90]; // C15
// T12 (« votre colis est disponible au point relais, récupérez-le ») est faux pour une cliente qui dit ne pas pouvoir le retirer :
// code de retrait absent, colis introuvable ou refusé au relais, déplacement déjà fait (diagnostic du 2026-11-16, 5 tournures sur 5
// menaient à T12). Garde propre à T12, sans annulation par négation (« pas reçu le code » doit bloquer) ; un retrait possible garde T12.
const RETRAIT_EN_DIFFICULTE: readonly RegExp[] = [
  'code* retrait|retirer|recuper*|recup|colis',
  'code* de|du|pour retrait|retirer|recuper*|recup|colis',
  'code* pour le|la|les retirer|recuper*',
  'sans|aucun code*',
  'pas de|le|du|mon code*',
  'pas|jamais recu|eu le|de|du|mon code*',
  'refus*',
  'introuvable*',
  'ne le|la|les trouv*|retrouv* pas',
  'pas ete trouv*|retrouv*',
  'ne la|lont|lavait|lavaient pas',
  'narriv*|arriv* pas a recuper*|retir*',
  'narriv*|arriv* pas a le|la|les recuper*|retir*',
  'impossible de recuper*|retir*',
  'impossible de le|la|les recuper*|retir*',
  'pas pu|reussi recuper*|retir*',
  'pas pu le|la|les recuper*|retir*',
  'pas reussi a recuper*|retir*',
  'pas reussi a le|la|les recuper*|retir*',
  'peux|peut|pouvons|peuvent pas recuper*|retir*',
  'peux|peut|pouvons|peuvent pas le|la|les recuper*|retir*',
  'suis|sommes|etais|etions alle|allee|alles|allees|passe|passee|passes|passees|rendu|rendue|rendus|rendues|deplace|deplacee|deplaces|deplacees',
  'pickup|collection code*',
  'pick up code*',
  'no code*',
  'codigo* de recogida|retiro',
  'sin codigo*',
  'no lo|la encuentran|encuentra|encuentro',
  'codice* di ritiro',
  'codice* ritiro',
  'senza codice*',
  'abholcode*|abholnummer*',
  'kein|keinen code*',
].map((m) => motif(m));
// COLIS-IMMOBILE-1223 (Brow.X, commande #19541) : la cliente dit que son colis n'avance plus (formes repliées). Avec cette plainte ET la date du dernier événement lue
// chez le transporteur, deux jours ouvrés pleins sans mouvement suffisent ; sans elle, le délai de la ligne C (IMMOBILE_N_JO, strictement dépassé) ne change pas.
const COLIS_BLOQUE_DIT: readonly RegExp[] = [
  'bloque|bloques|imobile|imobilise*|coince*|stagne*|fige*',
  'navance|nevolue|bouge|avance|evolue|progrese plus|pas',
  'na|nont pas|plus bouge|avance|evolue|progrese',
  'aucun|aucune mouvement|evolution|mise|avancement|actualisation|nouvele',
  'sans mise a jour',
  'plus de mise a jour|mouvement|nouveles',
  'pas de mise a jour|mouvement',
  'nest plus|pas mis a jour',
  'toujours|reste* au meme',
  'meme statut|stade|endroit',
].map((m) => motif(m));

// T13 (« trop tard », décision de Simon du 2026-11-16, docs/routage.md §3.1 annulation et modification) : états où le modèle est vrai, d'après la
// règle d'annulation de Brow.X du 2026-10-29 (docs/capacites-sav.md) : colisée (30 avec colis) ou en route (40, 55, 60). Ailleurs il serait faux :
// à 1 l'équipe annule elle-même, à 25 et 30 non colisé un ticket Futurlog annule, à 70 le colis non retiré revient puis est remboursé, à 90 c'est une
// rétractation. UNE seule constante, lue par le candidat et par la ligne de la table (deux listes laissaient vivre le mutant « 70 »).
// Exportée : relue par l'exécuteur avant l'envoi de T13 (jobs/actions.ts, suiviPermis), jamais recopiée.
export const ETATS_COLIS_TROP_TARD: readonly number[] = [30, 40, 55, 60];
// Les faits de la commande tranchent entre rétractation et annulation (mandat de Simon du 2026-12-01, docs/decisions-delegation.md, à valider), jamais la lecture
// variable du classifieur : tous les colis livrés (90) : rétractation (flux 2) ; commande pas encore expédiée (1, 25, 30 : tous les colis) : annulation. En route
// (40, 55, 60, 70) : aucun fait ne tranche, la lecture reste celle d'avant (l'annulation y a déjà sa sortie voulue, T13 « trop tard »). Commande non lue : null.
export function lectureDesFaitsRetractation(c: CommandeLue | undefined): 'retractation' | 'annulation' | null {
  if (c === undefined || !c.etatRelu) return null;
  if (c.etat === 90 && c.etatsColis.length > 0 && c.etatsColis.every((s) => s === 90)) return 'retractation';
  if ([1, 25, 30].includes(c.etat) && c.etatsColis.every((s) => [1, 25, 30].includes(s))) return 'annulation';
  return null;
}
// Un changement d'adresse ou de point relais n'est jamais le « trop tard » du modèle : l'équipe a une issue (transporteur, redirection, nouvelle
// commande). Jamais « code postal » ici : la cliente le cite pour prouver son identité (voie 2), ce n'est pas une demande de changement.
const ADRESSE_OU_RELAIS: readonly RegExp[] = [
  'adresse*|address*|direccion*|indirizzo*|anschrift*',
  'relais|relay|locker*|consigne*|domicile|abholstation*|packstation*',
  'rediriger|redirig*|redirection*',
].map((m) => motif(m));
// Revue du lot 5 (2026-11-16) : une modification n'est un T13 que sur un marqueur POSITIF de changement de contenu (liste fermée ci-dessous), et
// jamais quand le message parle du lieu ou de l'envoi (« faire livrer chez ma mère », « livrer à mon travail », « changer le lieu de livraison » :
// changement d'adresse sans le mot, que l'équipe peut encore rediriger). Fermer plutôt qu'énumérer : sans marqueur, l'équipe répond
// (intention_modification_sans_flux). Jamais « retirer » seul : il dit aussi « retirer un colis » au relais. L'annulation n'exige aucun marqueur.
// Consignes de livraison (téléphone, digicode, voisine qui réceptionne…) : « ajouter » ne suffit pas, elles vont à l'équipe, qui peut encore les
// transmettre. Jetons anglais exacts, jamais un préfixe qui lirait un mot français (« production », « coloration » ; leçon des lexiques).
// Fermé du côté sûr : « déjà expédiée, puis-je ajouter un article ? » va aussi à l'équipe (mesure en ombre, tasks/todo.md T13-MARQUEURS-MESURE).
// Revue finale (2026-11-17) : le marqueur positif est un VERBE de changement à quatre mots au plus d'un OBJET produit (dans les deux ordres), sans
// négation dans les quatre mots qui précèdent le verbe (changementDeContenu). Un verbe seul (« ajouter mon code promo », « je ne veux rien ajouter »)
// ou un objet seul n'ouvrent plus T13. Revue adverse (2026-11-17) : « retir* » en sort (« retirer le kit à la poste » : aller le chercher), comme à
// HEAD, où « retirer » seul ne marquait jamais une modification.
const VERBES_CHANGEMENT: readonly RegExp[] = [
  'ajout*|rajout*|enlev*|supprim*|remplac*|chang*|modifi*',
  'add|adding|added|remove|removing|change|changing|replace|swap',
].map((m) => motif(m));
const OBJETS_PRODUIT: readonly RegExp[] = [
  'article*|produit*|quantite*|teinte*|couleur*|coloris|flacon*|tube*|pot|pots|kit|kits|colle*|gel|gels|pinceau*|brosse*|recharge*|teinture*|palette*',
  'item|items|product|products|quantity|quantities|shade|shades|colour|colours|color|colors|bottle|bottles|glue|brush|brushes',
].map((m) => motif(m));
const NEGATIONS_CHANGEMENT = new Set(['non', 'pas', 'jamais', 'sans', 'ni', 'ne', 'rien', 'aucun', 'aucune', 'not', 'dont', 'no']);
function changementDeContenu(replie: string): boolean {
  const js = jetons(replie);
  const objets = OBJETS_PRODUIT.flatMap((m) => positions(replie, m));
  return VERBES_CHANGEMENT.flatMap((m) => positions(replie, m)).some(
    (i) => objets.some((j) => j !== i && Math.abs(j - i) <= 4) && !js.slice(Math.max(0, i - 4), i).some((t) => NEGATIONS_CHANGEMENT.has(t)),
  );
}
// Revue finale (2026-11-17) : une modification qui n'est pas un changement de contenu du colis (paiement, facture, TVA, remise, code promo, cadeau,
// échantillon, mode de livraison) : « trop tard » y serait faux ou incomplet, l'équipe répond (intention_modification_sans_flux).
const HORS_CONTENU: readonly RegExp[] = [
  'paie*|paye*|paiement*|payer|reglement*|factur*|tva|siret|societe*|prix|remise*|promo*|reduction*|coupon*|cadeau*|echantilon*|express|rapide*|urgent*|carte|mot|message*',
  'pay|paid|payment*|invoice*|vat|company|price*|discount*|gift*|sample*|card|note',
].map((m) => motif(m));
const LIEU_OU_ENVOI: readonly RegExp[] = [
  'livr*|lieu*|chez|ailleurs|envoy*|expedi*',
  'telephone*|portable|digicode*|interphone*|etage*|batiment*|appartement*|destinataire*|voisin*|gardien*|receptionn*|nom|prenom',
  'deliver*|ship|shipping|send|phone|mobile|doorcode|floor|building|apartment|recipient|neighbour|neighbor|name',
].map((m) => motif(m));
// Revue finale (2026-11-17) : lieu, adresse ou contact, pour l'annulation COMME pour la modification (« annulez ou faites-la livrer chez ma mère »,
// « j'ai donné un mauvais numéro de téléphone », « corriger mon code postal »). Dès qu'un de ces mots est écrit, l'équipe a peut-être une issue
// (transporteur, redirection, correction) : changement_adresse_ou_relais. Les verbes d'envoi (livrer, expédier) n'y sont pas : « déjà expédiée,
// annulez » est le cas normal du modèle ; ils restent lus pour la modification (LIEU_OU_ENVOI). Les mots « code postal », « CP » y entrent
// (correction du 2026-11-17 de l'arbitrage du lot 5) : une cliente qui prouve son identité par « code postal 75011 » reste à l'équipe ; le code
// seul, sans le mot, prouve toujours la voie 2. Mots composés allemands (Lieferadresse, Hausnummer, Straße) lus par sous-chaîne.
const LIEU_ADRESSE_CONTACT: readonly RegExp[] = [
  ...[
    'lieu*|chez|ailleurs|demenag*|absent*|bureau*|travail|domicil*',
    'postal|postaux|cp|cedex|ville|villes|rue|rues|avenue*|av|boulevard*|bd|allee*|impasse*|chemin*|quai*|residence*|lotissement*|lieudit',
    'telephone*|tel|portable*|mobile*|digicode*|interphone*|porte|portail*|etage*|batiment*|bat|escalier*|esc|apartement*|apart|apt|appt',
    'destinataire*|voisin*|gardien*|receptionn*|nom|prenom|mail|mails|email*|courriel*|contact*|coordone*',
    'phone*|doorcode|door|floor|building|flat|unit|street|road|city|town|postcode*|zip|zipcode|recipient*|neighbour*|neighbor*|name|moved|moving',
    'calle|ciudad|codigo|piso|puerta|portal|telefono|correo|movil|citta|civico|cap|scala|interno|citofono|cellulare|via',
    'plz|postleitzahl|stadt|ort|wohnung|tur|klingel*|handy|empfanger*',
  ].map((m) => motif(m)),
  /(?:^| )[a-z]*(?:adres|strase|hausnum|telefon)[a-z]*(?= |$)/g,
];
// H12 b (lot D) : lexique d'adresse du routeur, exporté pour l'entrée « modification d'adresse » d'un geste (core/gestes.ts conclureGeste,
// `lexiqueAdresse`) : mêmes listes et même pliage que la sortie `changement_adresse_ou_relais` ci-dessous, jamais recopiées. Ne change aucune sortie.
// Lot V2 (T64, registre H9 e-mail 10) : conditions de FAIT d'un manque renvoyable seul, lues sur la commande et la date du premier message de la demande.
// Manque pur prouvé par les lignes, pays de livraison dans l'Union (liste fermée), date de livraison Shopify lisible et au plus 2 jours ouvrés avant le
// message (Paris, fériés compris). Sans date, hors Union ou livraison postérieure à l'instant du message (même le même jour) : faux, la demande reste sur T4. Source unique du routeur
// et de la préparation du renvoi (core/preparation.ts renvoiDeDecision).
export const RENVOI_MANQUE_JOURS_OUVRES_MAX = 2;
export function manqueRenvoyable(c: CommandeLue, premierMessageLe: string | null): boolean {
  if (c.manque == null || c.manque.length === 0 || c.pays == null || !PAYS_UE.includes(c.pays) || c.livreeLe == null || premierMessageLe === null) return false;
  // Revue adverse : une livraison le même jour mais après le message donne 0 jour ouvré, pas null ; la cliente a écrit avant la livraison, rien ne se prouve.
  if (Date.parse(c.livreeLe) > Date.parse(premierMessageLe)) return false;
  const jours = joursOuvresEntreInstants(new Date(c.livreeLe), new Date(premierMessageLe));
  return jours !== null && jours <= RENVOI_MANQUE_JOURS_OUVRES_MAX;
}

// Revue de la vague 3 : la cliente demande l'argent (lexique du remboursement) ou refuse le renvoi par écrit (« pas de renvoi », « sans renvoi », « je ne veux
// pas de renvoi ») : le renvoi automatique contredirait sa demande écrite, et une fiche de remboursement naîtrait du même message (deux paiements). Source
// unique du routeur (T64 jamais choisie) et de la préparation (core/preparation.ts renvoiDeDecision) ; T4 ou l'exception d'avant, jamais le renvoi.
const REFUS_RENVOI = /\b(?:pas|sans|aucun|aucune|ni|non)(?: \S+){0,2} renvoi/;
export function renvoiContredit(texte: string): boolean {
  return lire(texte).remboursement || REFUS_RENVOI.test(plier(texte));
}

export function lexiqueAdresse(texte: string): boolean {
  const replie = plier(texte);
  return ADRESSE_OU_RELAIS.some((m) => contient(replie, m)) || LIEU_ADRESSE_CONTACT.some((m) => contient(replie, m));
}
// T15 (2026-11-16) : seule la catégorie déclarée par la cliente dans le formulaire désigne une question produit. autre_sav couvre aussi le paiement,
// le remboursement et les réclamations, pour lesquels « merci pour l'intérêt » serait faux ; la sous-catégorie de l'IA est une étiquette de vue,
// jamais lue par le routeur. Libellé français seul : T15 est écrit en français (politique du 2026-11-10).
const CATEGORIE_QUESTION_PRODUIT = 'Question sur un produit';
// T18 (lot 6, 2026-11-16) : même critère que T15, la catégorie déclarée par l'expéditrice. Aucun sous-type « partenariat » n'est ajouté aux prompts
// SYSTEME_A et SYSTEME_B : l'évaluation (eval/classify-run.ts) lit la clé et appelle l'API, hors de portée de ce lot, et changer les prompts
// déplacerait toutes les lectures sans mesure. Un e-mail de partenariat reste donc à l'équipe. Libellé français seul (T18 est écrit en français).
const CATEGORIE_PARTENARIAT = 'Partenariat / Collaboration';
// T16 : une cliente qui choisit « Retour / Remboursement » demande une décision (rembourser, reprendre, échanger) : l'équipe la prend.
const CATEGORIE_RETOUR = 'Retour / Remboursement';

// CLOS (R12 d, D-C8 du lot conversation) : plus de fermeture en dur. La taille des images en ligne est lue (connectors/gmail.ts, jobs/entree.ts) ;
// la route du jour d'une clôture est aucune_action seulement si le réglage `cloture_sur_remerciement` est `auto` et la conversation du dossier au repos
// (Contexte.clotureFormuleActive), et si le dernier modèle envoyé n'est pas une réponse d'attente (MESSAGES_ATTENTE) ; sinon l'exception d'avant.

// Série 5, T66 (D-C4) : modèles après lesquels une réponse de la cliente dans le même fil peut être une question sur la réclamation ouverte.
const MODELES_RECLAMATION: readonly string[] = ['T2', 'T5', 'T8', 'T66'];

const COMPATIBLES: Record<string, readonly Intention[] | 'toutes'> = {
  'Livraison / Suivi de colis': ['suivi_colis', 'livre_non_recu', 'point_relais', 'annulation', 'modification'],
  'Produit manquant ou erreur de commande': ['erreur_preparation', 'retractation', 'produit_defectueux', 'annulation'],
  'Retour / Remboursement': ['retractation', 'suivi_retour', 'produit_defectueux', 'erreur_preparation', 'annulation'],
  // Rubrique ajoutée au formulaire (réunion du 2026-12-17) : un produit reçu qui ne fonctionne pas ou abîmé ; erreur de préparation et
  // rétractation restent joignables (une cliente choisit la rubrique la plus proche), comme pour « Produit manquant ou erreur de commande ».
  'Produit défectueux': ['produit_defectueux', 'erreur_preparation', 'retractation', 'annulation'],
  'Partenariat / Collaboration': ['hors_perimetre'],
  'Autre demande': 'toutes',
  'Question sur un produit': 'toutes',
};

// Signaux de R8 qui bloquent chaque action (spec R8, §5.3). T13 : tous (un défaut, un événement du transporteur ou une autre commande changent
// la réponse : l'équipe lit). T16 (lot 6, 2026-11-16) : tous sauf le défaut, qui est sa demande (un colis reçu sans contenu, un retour déjà posté,
// des vérifications faites ou une autre commande font une autre réponse). T18 : tous (un partenariat n'en porte aucun).
const BLOQUE_PAR: Record<'suivi' | 'T3' | 'T4' | 'T6' | 'T7' | 'T13' | 'T16' | 'T18', readonly Signal[]> = {
  suivi: ['evenement_transporteur', 'autre_commande', 'sante'],
  T3: ['defaut', 'sante', 'retour_deja_poste', 'parcours_deja_tente', 'colis_recu_sans_contenu', 'autre_commande', 'evenement_transporteur'],
  T4: [...SIGNAUX],
  T13: [...SIGNAUX],
  T16: SIGNAUX.filter((s) => s !== 'defaut'),
  T18: [...SIGNAUX],
  T6: ['colis_recu_sans_contenu', 'autre_commande', 'sante'],
  T7: ['colis_recu_sans_contenu', 'verifications_deja_faites', 'autre_commande', 'evenement_transporteur', 'sante'],
};

// Point 9 (§4 point 7) : un doute ne mène à T9 que si la reprise peut aboutir. C11 interdit T4, T6 et T7 après T9 :
// seules ces intentions restent joignables, et seules leurs familles propres du §2.1 peuvent être levées par la reprise.
// Lot 2 (2026-11-16, docs/routage.md §4 point 7) : point_relais et facture n'y entrent pas (un point relais déclenche
// evenement_transporteur et veto_t9_signal ; une auto-erreur sur une facture ne se répare pas en renvoyant la facture) ; facture n'y
// entrera qu'avec un T14 branché. Le veto levable de la branche des familles reste limité à suivi_colis et retractation.
const JOIGNABLES_APRES_T9: readonly Intention[] = ['suivi_colis', 'retractation'];
const FAMILLES_ADMISES_T9: readonly string[] = ['autoErreur', 'nonReception'];
// NUMERO-ABSENT-QUESTION-1201 (2026-12-01, par délégation) : une erreur de préparation ou un défaut sans aucun n° (ni écrit, ni connu en base, ni non ancré)
// demande le n° par T9 `numero_commande`, une question ouverte qui ne promet ni action ni date. Liste à part : JOIGNABLES_APRES_T9 reste celle des doutes de
// toute nature (divergences, vetos de famille) ; seules la sortie `numero_absent` et le dernier contrôle de T9 (manque `numero_commande`) lisent celle-ci. Le n° reçu,
// la reprise reste T4 ou T16 (exemptés de la seconde demande, avecEnvoi) sous les gardes ordinaires de chaque route.
const JOIGNABLES_PAR_NUMERO: readonly Intention[] = ['erreur_preparation', 'produit_defectueux'];
// Constat 7 généralisé : dans une divergence, chaque lecture doit être joignable après T9 ou sans flux. Une lecture sans
// flux, si elle est juste, mène après la reprise à l'équipe sans contradiction (autre_sav et hors_perimetre admis, jamais
// joignables : une T9 suivie d'une réponse d'attente ferait deux messages automatiques sans contenu ; lot 2, 2026-11-16) ; produit_defectueux non : un défaut est une
// plainte que l'équipe lit sans question préalable (sondes PA1b, PA2). erreur_preparation mènerait à T4, interdit (C11).
const SANS_FLUX_ADMIS_T9: readonly Intention[] = [
  'annulation', 'modification', 'facture', 'point_relais', 'autre_sav', 'hors_perimetre', 'sans_demande', 'suivi_retour',
];
// Lecture admise face à une T9 : joignable après T9 ou sans flux admise. Vaut pour les divergences (divergence_non_joignable)
// comme pour A = B (t9_reprise_impossible, §4 bis.1 « Question inutile »).
const admiseT9 = (i: Intention): boolean => JOIGNABLES_APRES_T9.includes(i) || SANS_FLUX_ADMIS_T9.includes(i);
// Seuls les sous-types lus par le routeur comptent (concordance, R8) ; les autres valent null. Casse, espaces et tirets normalisés :
// « Colis_Vide » chez un seul classifieur reste un veto, jamais une concordance silencieuse.
const sousTypeLu = (st: string | null): string | null => {
  const n = st?.trim().toLowerCase().replace(/[\s-]+/g, '_') ?? null;
  return n !== null && SOUS_TYPES_LUS.includes(n) ? n : null;
};

// Sous-types du flux 3 d'erreur de produit où le colis reçu n'a pas tout son contenu (docs/flux-erreur-produit.md §1) : le routeur ne les lit pas
// (SOUS_TYPES_LUS), seul le signal `colis_recu_sans_contenu` les lit, et seulement quand A et B en écrivent chacun un (2026-12-01).
// Même règle pour les documents joints par le code (core/documents-ia.ts) : `articleManquantLu`, core/route/pieces.ts.

// Libellés de la même liste dans les langues de la boutique (es, en, it, de), relevés sur la page contact le 2026-11-10.
const TRADUCTIONS: Record<keyof typeof COMPATIBLES, readonly string[]> = {
  'Livraison / Suivi de colis': ['Envío / Seguimiento del paquete', 'Delivery / Parcel tracking', 'Consegna / Tracciamento pacco', 'Lieferung / Sendungsverfolgung'],
  'Produit manquant ou erreur de commande': ['Producto faltante o error en el pedido', 'Missing product or order error', "Prodotto mancante o errore nell'ordine", 'Fehlendes Produkt oder Bestellfehler'],
  'Retour / Remboursement': ['Devolución / Reembolso', 'Return / Refund', 'Reso / Rimborso', 'Rücksendung / Erstattung'],
  'Produit défectueux': ['Producto defectuoso', 'Defective product', 'Prodotto difettoso', 'Defektes Produkt'],
  'Partenariat / Collaboration': ['Colaboración', 'Partnership / Collaboration', 'Partnership / Collaborazione', 'Partnerschaft / Kooperation'],
  'Autre demande': ['Otra consulta', 'Other request', 'Altra richiesta', 'Sonstige Anfrage'],
  'Question sur un produit': ['Pregunta sobre un producto', 'Product question', 'Domanda su un prodotto', 'Frage zu einem Produkt'],
};

// Libellés de catégorie du formulaire : jeu fermé, casse normalisée (§2 étape 1, §3.2).
const COMPATIBLES_NORMALISES = new Map(
  Object.entries(COMPATIBLES).flatMap(([k, v]) => [k, ...TRADUCTIONS[k]!].map((l) => [plier(l), v] as const)),
);

// Lot « faits de la demande » (2026-11-23) : la catégorie choisie dans le formulaire est-elle compatible avec l'intention lue par le classifieur ?
// null : libellé hors du jeu fermé. Sert le compteur d'écart du passage (le classifieur l'emporte, la garde du §3.2 reste celle du routeur).
export function categorieCompatible(categorie: string, intention: Intention): boolean | null {
  const compat = COMPATIBLES_NORMALISES.get(plier(categorie));
  return compat === undefined ? null : compat === 'toutes' || compat.includes(intention);
}

// Libellé français du jeu fermé pour un libellé du formulaire (dans une des cinq langues) ; hors liste : null. Jamais un texte libre :
// sert à garder la catégorie du formulaire en base (lot « identité de la cliente »), sans effet sur le routage.
const CANONIQUES = new Map(
  Object.keys(COMPATIBLES).flatMap((k) => [k, ...TRADUCTIONS[k]!].map((l) => [plier(l), k] as const)),
);
export const categorieCanonique = (libelle: string | null): string | null => (libelle === null ? null : CANONIQUES.get(plier(libelle)) ?? null);

// Les jetons de l'aiguille forment-ils une suite contiguë de mots entiers de la botte ?
function suiteDeMots(botte: string[], aiguille: string[]): boolean {
  if (aiguille.length === 0) return false;
  for (let i = 0; i + aiguille.length <= botte.length; i++) {
    if (aiguille.every((j, k) => botte[i + k] === j)) return true;
  }
  return false;
}

const DERNIERE = [motif('derniere comande*'), motif('plus recente'), motif('nouvelle comande*'), motif('ma derniere')];
// Texte replié : les lettres doublées sont réduites (« expédiée » devient « expedie », « shipped » « shiped »,
// « Bestellung » « bestelung »). Formes fr, en, es, it, de des notifications de commande (langues comprises, 2026-11-10).
const NOTIFICATION = new RegExp(
  '^(?:' +
    [
      'confirmation de (?:la )?comande', 'votre comande .*(?:a ete expedie|est en route|expedie)', 'comande .*confirme',
      'order confirmation', 'your order .*(?:has been shiped|has shiped|is on its way|shiped)', 'order .*confirmed',
      'confirmacion (?:de |del )?pedido', 'tu pedido .*(?:ha sido enviado|enviado|esta en camino)', 'pedido .*confirmado',
      'conferma (?:del|d )?ordine', 'il tuo ordine .*(?:e stato spedito|spedito|in arivo)', 'ordine .*confermato',
      'bestelbestatigung', 'versandbestatigung', 'ihre bestelung .*(?:wurde versandt|versandt|ist unterwegs)', 'bestelung .*bestatigt',
    ].join('|') +
    ')',
);
// Préfixes de réponse et de transfert des messageries courantes en fr, en, es, it, de et au-delà (AW:, WG:, RV:, R:, I:…).
export const PREFIXES_REPONSE = /^\s*(?:(?:re|tr|fwd?|fw|aw|antw|wg|rv|r|i|rif|inol|enc|res|sv|vs)\s*:\s*)+/i;

// Règle d'un second fil rattaché à l'envoi `planifie` d'un autre fil (R4, Simon, 2026-11-11) : le passage y reconnaît le dossier à rejoindre.
export const REGLE_DOUBLON_PLANIFIE = 'R4, R11 e (Simon, 2026-11-11)';

// Réponses de suivi et de point relais gardées par le vocabulaire fermé de suivi (revue adverse, tour 3, avecEnvoi).
const CODES_SUIVI: readonly CodeMessage[] = ['T1', 'T2', 'T10', 'T11', 'T12'];

export function estObjetNotification(objet: string): boolean {
  return NOTIFICATION.test(plier(objet.replace(PREFIXES_REPONSE, '')));
}

// Lettres d'une écriture autre que latine (cyrillique, arabe, chinois…) : aucun lexique ne les lit, plier() les efface.
// Lu après NFKC (les lettres « fantaisie » d'Instagram redeviennent latines) ; trois lettres au moins (« µ » isolé passe).
const ECRITURE_NON_LATINE =
  /[\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hebrew}\p{Script=Thai}\p{Script=Devanagari}\p{Script=Greek}\p{Script=Armenian}\p{Script=Georgian}]/gu;

// Mesure (2026-11-15, P4) : lettres d'une écriture non latine et toutes les lettres du texte, après NFKC.
export function partNonLatine(texte: string): { nonLatines: number; lettres: number } {
  const t = texte.normalize('NFKC');
  return { nonLatines: (t.match(ECRITURE_NON_LATINE) ?? []).length, lettres: (t.match(/\p{L}/gu) ?? []).length };
}
// Veto `ecriture_non_latine` (2026-11-15, revu). La règle de la base (trois lettres non latines au moins) reste le seuil d'entrée ; le veto
// n'est levé que pour un nom ou une signature dans une autre écriture (mesure du 2026-11-15 : environ 45 lettres cyrilliques pour 100 à 270
// latines dans les fils réels), soit, toutes à la fois :
// - aucun jeton ne mêle lettres latines et non latines : « ignоrez », « аvоcаt » (homoglyphes cyrilliques) échappent aux lexiques IA et
//   MENACE, qui replient toute lettre non latine en espace ; ils gardent le veto ;
// - toutes les lettres non latines sont sur une seule ligne, parmi les trois dernières lignes non vides (place d'une signature) ;
// - cette ligne a la forme d'un nom suivi au plus d'un complément de signature (« Анна Петрова, салон красоты Москва ») : six mots non latins
//   au plus, les deux premiers (ou le seul) avec une majuscule initiale, deux mots en minuscules au plus, ni « ? » ni « ! » ;
//   « Пожалуйста, отмените мой заказ. » (une phrase, que seuls A et B liraient) garde le veto ;
// - le texte reste majoritairement latin : au plus un tiers de ses lettres dans une autre écriture.
// Un à deux homoglyphes restent sous le seuil d'entrée, comme dans la base (limite inchangée, rien n'est élargi).
const LETTRE_NON_LATINE = /[\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hebrew}\p{Script=Thai}\p{Script=Devanagari}\p{Script=Greek}\p{Script=Armenian}\p{Script=Georgian}]/u;
export function nomDansUneAutreEcriture(texte: string): boolean {
  const t = texte.normalize('NFKC');
  const jetons = t.split(/[^\p{L}\p{M}]+/u).filter((j) => j !== '');
  if (jetons.some((j) => LETTRE_NON_LATINE.test(j) && /\p{Script=Latin}/u.test(j))) return false;
  const lignes = t.split('\n').filter((l) => l.trim() !== '');
  const porteuses = lignes.map((l, i) => ({ l, i })).filter(({ l }) => LETTRE_NON_LATINE.test(l));
  if (porteuses.length !== 1 || porteuses[0]!.i < lignes.length - 3) return false;
  const mots = porteuses[0]!.l.split(/[^\p{L}\p{M}]+/u).filter((j) => LETTRE_NON_LATINE.test(j));
  const majuscule = (m: string): boolean => /^\p{Lu}/u.test(m);
  return mots.length <= 6 && mots.slice(0, 2).every(majuscule) && mots.filter((m) => !majuscule(m)).length <= 2 && !/[?!？！]/u.test(porteuses[0]!.l);
}
export function ecritureNonLatine(texte: string): boolean {
  const { nonLatines, lettres } = partNonLatine(texte);
  if (nonLatines < 3) return false;
  return nonLatines * 3 > lettres || !nomDansUneAutreEcriture(texte);
}
// La règle de la base aurait levé le veto (trois lettres non latines au moins) : lecture élargie par P4 quand ecritureNonLatine est faux.
export function nonLatineSelonLaBase(texte: string): boolean {
  return partNonLatine(texte).nonLatines >= 3;
}

// Dossier validé (F2, F3 ; revue adverse du 2026-11-17, tour 2) : commande que l'équipe a déjà traitée, ou annulée. Mêmes faits que l'exécuteur
// relit dans Shopify avant le ticket (jobs/actions.ts, preparerTicketValide).
function commandeDejaTraitee(c: CommandeLue): boolean {
  return c.annulee || c.etat === 6 || c.remboursement || c.retourExistant || c.articleRembourse;
}

function plausible(
  c: { etat: number; creeeIlYaJours: number | null; expedieeIlYaJours: number | null; livreeIlYaJours: number | null },
  intention: Intention,
): boolean {
  if (c.etat === 6) return false;
  const dansFenetre = (): boolean => {
    const d = c.etat === 90 ? (c.livreeIlYaJours ?? c.expedieeIlYaJours) : c.expedieeIlYaJours;
    return d === null || d <= FENETRE_R6_JOURS;
  };
  switch (intention) {
    case 'suivi_colis':
    case 'point_relais':
    case 'annulation':
    case 'modification':
      return c.etat < 90;
    case 'livre_non_recu':
      if ([1, 25, 30].includes(c.etat)) return c.creeeIlYaJours === null || c.creeeIlYaJours <= FENETRE_R6_JOURS;
      return [40, 55, 60, 70, 90].includes(c.etat) && dansFenetre();
    case 'retractation':
    case 'erreur_preparation':
      return [40, 55, 60, 70, 90].includes(c.etat) && dansFenetre();
    // T16 (lot 6, 2026-11-16) : un défaut se constate sur un produit reçu, donc une commande livrée, dans la fenêtre de R6. Sans ce cas, un n° faible
    // (objet de notification) serait toujours hors fenêtre et une autre commande livrée récemment ne serait jamais une concurrente.
    case 'produit_defectueux':
      return c.etat === 90 && dansFenetre();
    default:
      return false;
  }
}

// Lot IA-1 D (2026-11-13) : 5 chiffres exactement (« #15 400 » compris), sinon null.
const numeroDuSchema = (n: string | null): string | null => (n !== null && /^\d{5}$/.test(chiffres(n)) ? n : null);

// Les classifieurs reçoivent l'objet brut (« Re: … ») : un préfixe de réponse n'est pas une preuve (2026-11-13). Il est retiré de la
// citation, qui garde 3 mots au moins et reste une sous-chaîne d'une seule partie de l'unité (jamais à cheval, jamais d'ellipse).
const sansPrefixe = (p: string): string => p.replace(PREFIXES_REPONSE, '');

function passagesValides(c: SortieClassifieur, parties: string[]): boolean {
  if (c.passages.length < 1 || c.passages.length > 3) return false;
  const repliees = parties.map(plier);
  return c.passages.every((p) => {
    const nu = sansPrefixe(p);
    return compterMots(nu) >= 3 && repliees.some((r) => r.includes(plier(nu)));
  });
}

// Parties de l'unité où une citation doit se trouver (R1, R12 a) : l'objet sans préfixe (hors formulaire et notification), le message
// d'origine en attente de précision, les messages.
function partiesDeLUnite(e: Entree, objetSansPrefixe: string, objetNotification: boolean, sansOrigine = false): string[] {
  // Étape suite : une nouvelle demande se lit sur la suite seule ; l'objet « Re: … » est celui de la première demande (S3, lot suites).
  const objetDansUnite = e.canal !== 'formulaire' && objetSansPrefixe.trim() !== '' && !objetNotification && !nouvelleDemandeDeSuite(e);
  return [
    ...(objetDansUnite ? [objetSansPrefixe] : []),
    ...(e.fil.etat === 'EN_ATTENTE_PRECISION' && e.fil.messageOrigine && !sansOrigine ? [e.fil.messageOrigine] : []),
    ...e.messages.map((m) => m.texte),
  ];
}

// Étape suite (lot suites, core/suite.ts) : la suite d'une conversation où le service a déjà écrit (un envoi du fil, ou un modèle déjà envoyé), réglages posés.
export const estSuite = (e: Entree): boolean => e.contexte.suite !== undefined && (e.fil.messagesSortants >= 1 || e.fil.modeleDejaEnvoye !== null);
// Une suite typée `nouvelle_demande` par le classifieur de suite (jamais par règle : aucune règle ne la rend) : routage ordinaire sur la suite seule.
// SUITE-AUTRE-OMBRE-1203 (lecture de l'assistant, à confirmer par Simon, ombre seule) : une suite `autre` lue par l'IA pour une cause sûre (CAUSES_AUTRE_LEVEES),
// marquée par le passage d'ombre seul (LectureSuite.leveeOmbre), à l'étape `reponse_apres_modele` seulement (fil AUTO, modèle déjà envoyé, sans réclamation
// ouverte), sous le plafond de tours (POURQUOI-1216 : avec une pièce aussi ; la garde de la pièce, R2.2, s'applique ensuite à la route levée comme à
// toute route, et une pièce non lue ou fermée par un veto rend toujours piece_jointe_inattendue) (au plafond : aucune levée, la sortie du réel, aucun appel de A ni de B) : routée comme une nouvelle demande,
// route du jour l'exception. Jamais aux étapes r3_* ni sur la reprise d'une réclamation. Cause `relance_hors_lexique` : la table état du dossier
// (decisionRelance) s'applique comme à une relance.
const reclamationOuverteDe = (e: Entree): boolean =>
  e.fil.modeleDejaEnvoye !== null && MODELES_RECLAMATION.includes(e.fil.modeleDejaEnvoye) && Object.keys(e.contexte.reclamations ?? {}).length > 0;
const leveeSuiteAutre = (e: Entree): boolean =>
  estSuite(e) && e.lectureSuite?.type === 'autre' && e.lectureSuite.source === 'ia' && e.lectureSuite.leveeOmbre === true && causeLevee(e.lectureSuite.cause)
  && e.fil.etat === 'AUTO' && e.fil.modeleDejaEnvoye !== null && !reclamationOuverteDe(e)
  && !plafondAtteint(e.fil.messagesSortants, e.contexte.suite!.toursMax);
const nouvelleDemandeDeSuite = (e: Entree): boolean => estSuite(e) && (e.lectureSuite?.type === 'nouvelle_demande' || leveeSuiteAutre(e));

// Sous-raison d'une preuve invalide, pour le seul compteur du passage (jamais de texte client) : code fermé.
function sousRaisonPreuve(c: SortieClassifieur, parties: string[]): string | null {
  if (c.passages.length < 1 || c.passages.length > 3) return 'nombre';
  const repliees = parties.map(plier);
  const ensemble = repliees.join(' ');
  for (const p of c.passages) {
    const nu = sansPrefixe(p);
    if (compterMots(nu) >= 3 && repliees.some((r) => r.includes(plier(nu)))) continue;
    if (nu !== p) return 'prefixe';
    if (compterMots(nu) < 3) return 'trop_court';
    return ensemble.includes(plier(nu)) ? 'a_cheval' : 'absente';
  }
  return null;
}

// Codes de sous-raison d'une exception, pour les compteurs du passage (`sousraison_<motif>_<code>`) : lus sur l'entrée, jamais écrits en base.
export function sousRaisons(e: Entree, sortie: Sortie): string[] {
  const codes: string[] = [];
  if (sortie.motif === 'preuve_invalide' && e.A !== null && e.B !== null) {
    const parties = partiesDeLUnite(e, sansPrefixe(e.objet), estObjetNotification(e.objet));
    for (const c of [e.A, e.B]) {
      const r = sousRaisonPreuve(c, parties);
      if (r !== null && !codes.includes(r)) codes.push(r);
    }
  }
  if (sortie.motif === 'texte_masque') {
    const connus = ['règle de style masquante', 'html trop long pour être lu', 'caractères invisibles retirés'];
    if (e.texteMasque.includes(connus[0]!)) codes.push('style');
    if (e.texteMasque.includes(connus[1]!)) codes.push('html_long');
    if (e.texteMasque.includes(connus[2]!)) codes.push('invisibles');
    if (e.texteMasque.split('\n').some((l) => l.trim() !== '' && !connus.includes(l))) codes.push('commentaire_ou_bloc');
  }
  // FUSION-REFUS-1219 : pourquoi un message à plusieurs demandes n'a pas donné une réponse fusionnée (`sousraison_mixed_fusion_<raison>`).
  if (sortie.motif === 'mixed' && e.contexte.suite?.fusion === true) {
    const refus = raisonRefusFusion(e);
    if (refus !== null) codes.push(`fusion_${refus}`);
  }
  // Garde de lecture élargie : la route que le texte récupéré aurait eue, pour la mesure en ombre (`sousraison_<motif>_lecture_<route>`).
  if (sortie.diagnostic.lectureElargie !== undefined) codes.push(`lecture_${sortie.diagnostic.lectureElargie.route}`);
  if (sortie.motif === 'piece_jointe_inattendue' || sortie.motif === 'texte_a_lire_pieces') {
    codes.push(e.piecesJointes > 0 ? 'jointe' : 'en_ligne');
  }
  // Pièce non demandée, texte lu : ce que le texte aurait donné, motif d'une étape du graphe située après la pièce jointe (veto éventuel : sousRaisonPieces).
  if (sortie.motif === 'piece_jointe_inattendue' && sortie.diagnostic.texteInattendu !== undefined) codes.push(`texte_${sortie.diagnostic.texteInattendu.motif}`);
  // PIECE-JOINTE-OMBRE-1203 : fil à pièce non demandée dont le texte aurait répondu sans la garde (ombre seule) ; un compteur isole ces fils, un second par modèle.
  const ombrePiece = sortie.motif === 'piece_jointe_inattendue' ? sortie.diagnostic.pieceIgnoreeOmbre : undefined;
  if (ombrePiece !== undefined) {
    codes.push('piece_jointe_ignoree_en_ombre');
    if (ombrePiece.code !== null) codes.push(`piece_jointe_ignoree_en_ombre_${ombrePiece.code.toLowerCase()}`);
  }
  // Lecture des pièces demandées (2026-11-15) : raison d'une pièce non lue, consigne lue dans une pièce, pièces lues conformes (codes fermés).
  if (sortie.diagnostic.sousRaisonPieces !== undefined) codes.push(sortie.diagnostic.sousRaisonPieces);
  // Lot « faits de la demande » : niveau de concordance d'une identité non confirmée (`sousraison_identite_non_confirmee_concordance_<niveau>`).
  if (sortie.motif === 'identite_non_confirmee' && sortie.diagnostic.concordanceIdentite !== undefined) codes.push(`concordance_${sortie.diagnostic.concordanceIdentite}`);
  return codes;
}

// Moteur partout : une consigne lue ou une lecture à faire n'emporte jamais la reprise (le moteur ne voit que la sortie finale d'une pièce neutre).
function sansReprise(d: Diagnostic): Diagnostic {
  const { reprise: _r, ...reste } = d;
  return reste;
}

function familleEtrangere(f: Familles, propres: readonly (keyof Familles)[], livreNonRecu: boolean): string[] {
  const etrangeres: string[] = [];
  const marques: Record<string, boolean> = {
    autoErreur: f.autoErreur,
    envoiErrone: f.envoiErrone,
    defaut: f.defaut,
    sante: f.sante,
    nonReception: f.nonReception,
    annulMod: f.annulMod,
  };
  for (const [nom, present] of Object.entries(marques)) {
    if (present && !propres.includes(nom as keyof Familles)) etrangeres.push(nom);
  }
  // « livré » avec un marqueur de non-réception : c'est un livré non reçu, étranger au suivi (§2.1).
  if (livreNonRecu && !propres.includes('livre')) etrangeres.push('livreNonRecu');
  return etrangeres;
}

// Remerciement seul (D-C8, lot V5) : un message de la cliente, citation retirée (stripQuoted), qui se réduit à une formule de remerciement du lexique
// (FORMULES_CLOTURE), sans « ? » (plier l'efface : il se lit sur le texte), sans pièce jointe ni image en ligne de plus de PIECE_MIN_KO (R12 d). Le même
// prédicat sert au routeur (clôture) et à l'exécuteur (réponse d'un geste reprise sur le dernier remerciement, jobs/actions.ts).
// Revue de la vague 3 : un texte écrit SOUS la citation (anonymize.ts texteSousCitation) est une demande que stripQuoted ne rend jamais ; il retire la qualité
// de remerciement seul, comme un « ? » (un seul prédicat pour le routeur et pour l'exécuteur : ils ne peuvent plus se contredire).
export function remerciementSeul(m: { texte: string; imagesEnLigneKo: readonly number[]; piecesJointes: number }): boolean {
  if (m.piecesJointes > 0 || m.imagesEnLigneKo.some((ko) => ko > PIECE_MIN_KO)) return false;
  const corps = stripQuoted(m.texte);
  return !/\?/.test(corps) && plier(texteSousCitation(m.texte)) === '' && FORMULES_CLOTURE.includes(plier(corps));
}

// MERCI-APRES-REPONSE-1223 (dossiers 503, 763, 801 ; 10 messages en 30 jours) : dans une conversation où l'équipe a déjà répondu, un message qui ne demande rien ne
// rend pas la demande à l'équipe. Chaque message est une formule seule (remerciementSeul), ou A et B lisent tous deux `sans_demande` et le code ne voit ni « ? », ni pièce,
// ni mot de demande, de manque ou de problème, en MERCI_MOTS_MAX mots au plus. Un doute : l'équipe, comme avant.
const MERCI_MOTS_MAX = 60;
// Lu sur le texte replié (plier), où une lettre doublée est réduite (« attends » : « atends », « attente » : « atente »).
// « Merci aucun problème, je reviens vers vous » (926, 2026-12-28) : la formule dit que tout va bien, le mot « problème » n'y signale rien.
const TOUT_VA_BIEN = /\b(?:aucun|pas de|sans)\s+(?:probl[èe]mes?|soucis?)\b/giu;
const RESTE_A_FAIRE = /\b(?:mais|toujours|pas|jamais|rien|encore|atend\w*|atente|faut|faudrait|besoin|pouvez|pouriez|peux|pourais|voudrais|veux|aimerais|manque\w*|probleme\w*|soucis?|sinon|je souhait\w*|merci d(?:e|) (?!votre|vos|m avoir|nous avoir))\b/;
// Merci seul en anglais ou en espagnol (503 : « Hi X, Thanks for the quick update regards Y », que A lisait comme une question de suivi) : la phrase
// entière, un nom au plus après la salutation et après la formule de fin. Un mot libre reste un mot non compris (« parcel lost, thanks ») : A ou B doit
// lire `sans_demande`, sinon l'équipe.
const MERCI_ETRANGER = /^(?:(?:hi|helo|hey|dear|hola|bonjour)(?: \p{L}+){0,2} )?(?:(?:ok|okay|perfect|great|perfecto) )?(?:many thanks|thanks|thank you|muchas gracias|gracias)(?: (?:so|very) much| a lot)?(?: for (?:the|your) (?:(?:quick|fast|prompt|kind) )?(?:update|reply|response|answer|help|mesage))?(?: por (?:la|su|tu) (?:respuesta|ayuda))?(?:(?: (?:kind|best|warm))? regards| un saludo| saludos)?(?: \p{L}+){0,2}$/u;
const DEMANDE_ETRANGERE = /\b(?:please|but|stil|not|no|when|where|how|what|ned|want|refund|order|cancel|never|nothing|received|missing|lost|broken|damaged|wrong|por favor|pero|cuando|donde|quiero|necesito|pedido|reembolso)\b/;
const merciEtranger = (corps: string): boolean => {
  const t = plier(corps);
  return MERCI_ETRANGER.test(t) && !DEMANDE_ETRANGERE.test(t);
};
export const MOTIF_MERCI = 'remerciement_apres_reponse';
// REFUS-POLI-1231 (demande 930) : l'équipe a répondu à une proposition (partenariat, collaboration), elle remercie et la décline : rien à répondre. Échec fermé : A et B hors du SAV, un
// remerciement ET un refus écrits, aucune condition, contre-proposition, commande ni demande. « Pas intéressée par l'avoir, je veux un remboursement » reste à l'équipe.
const REFUS_POLI = /\b(?:(?:pas|plus) (?:du tout )?interes\w*|ne done(?:rons|rai) pas suite|(?:decline|declinons|decliner)|not interested)\b/;
const APRES_UN_REFUS = /\b(?:mais|par contre|en revanche|cependant|toutefois|sauf|sinon|plutot|si vous|pouvez|pourriez|pouriez|peux|voudrais|voudrions|veux|voulons|aimerais|aimerions|souhaite(?:rais|rions)|besoin|faut|tarif\w*|prix|codes?|promo\w*|remises?|reduction\w*|convien\w*|manque\w*|probleme\w*|soucis?|atend\w*|atente|rembours\w*|com?mande?\w*|colis|livr\w*|factur\w*|avoir un|echang\w*|renvo\w*|suprim\w*|donees|desinscri\w*|but|however|instead|please|order|refund)\b/;
const REFUS_MOTS_MAX = 90;
function refusPoli(e: Pick<Entree, 'messages' | 'A' | 'B'>): boolean {
  const horsSav = (c: Entree['A']): boolean => c !== null && (c.intention === 'hors_perimetre' || c.intention === 'sans_demande') && c.signaux.length === 0 && c.intentionSeconde == null && c.instructionDetectee !== true;
  if (!horsSav(e.A) || !horsSav(e.B)) return false;
  const corps = e.messages.map((m) => stripQuoted(m.texte)).join('\n').replace(/<?https?:\/\/\S+/g, ' '); // un « ? » d'adresse web (signature) n'est pas une question
  if (/\?/.test(corps) || compterMots(corps) > REFUS_MOTS_MAX || e.messages.some((m) => plier(texteSousCitation(m.texte)) !== '')) return false;
  const t = plier(corps.replace(/['’]/g, ' ')).replace(/\s+/g, ' ');
  const L = lire(corps);
  return REFUS_POLI.test(t) && /\b(?:merci|remerci\w*|thank\w*)\b/.test(t) && !APRES_UN_REFUS.test(t) && !L.remboursement && L.signaux.size === 0;
}
export function merciApresReponse(e: Pick<Entree, 'messages' | 'imagesEnLigneKo' | 'piecesJointes' | 'texteMasque' | 'A' | 'B'>): boolean {
  if (e.messages.length === 0 || e.piecesJointes > 0 || e.imagesEnLigneKo.some((ko) => ko > PIECE_MIN_KO) || e.texteMasque.trim() !== '') return false;
  const unAvis = e.A?.intention === 'sans_demande' || e.B?.intention === 'sans_demande';
  if (e.messages.every((m) => remerciementSeul({ texte: m.texte, imagesEnLigneKo: e.imagesEnLigneKo, piecesJointes: e.piecesJointes })
    || (unAvis && !m.texte.includes('?') && plier(texteSousCitation(m.texte)) === '' && merciEtranger(stripQuoted(m.texte))))) return true;
  if (refusPoli(e)) return true;
  if (e.A?.intention !== 'sans_demande' || e.B?.intention !== 'sans_demande') return false;
  if ([e.A, e.B].some((c) => c.signaux.length > 0 || c.intentionSeconde != null || c.instructionDetectee === true)) return false;
  const corps = e.messages.map((m) => stripQuoted(m.texte)).join('\n');
  if (compterMots(corps) > MERCI_MOTS_MAX || e.messages.some((m) => plier(texteSousCitation(m.texte)) !== '')) return false;
  const sansFormule = corps.replace(TOUT_VA_BIEN, ' ');
  const L = lire(sansFormule);
  return !L.remboursement && L.signaux.size === 0 && !Object.entries(L.familles).some(([nom, present]) => present && nom !== 'livre')
    && !RESTE_A_FAIRE.test(plier(sansFormule.replace(/['’]/g, ' ')));
}

// Interrupteur marche/arrêt par flux (Simon, 2026-11-22) : appliqué à toute sortie du routeur, en un seul point (core/flux.ts couperFlux).
// Moteur en dernier recours (lot 1) : faits en codes d'une exception, ceux de la reprise du moteur s'il y en a une, sinon le constat posé sous
// Entree.constatRecours. Null : l'exception est née avant que l'intention soit lue (aucun fait n'est inventé : le recours la laisse à l'équipe).
export function faitsPourRecours(sortie: Sortie): FaitsReprise | null {
  return sortie.diagnostic.reprise ?? sortie.diagnostic.constatRecours ?? null;
}

export function router(e: Entree): Sortie {
  const s = couperFlux(routerSansInterrupteur(e), e.contexte.fluxCoupes);
  if (s.motif !== 'fusion_deux_demandes' || e.A === null || e.B === null) return s;
  // Message à deux vraies demandes (Simon, 2026-12-01, point 21) : la route calculée est la réponse fusionnée, plus l'exception.
  const f = fusionDeDeuxDemandes(e, e.A, e.B);
  return f === null ? s : sortieFusionnee(s, f.a, f.b, e.contexte.suite?.envoi === 'envoi');
}

// Les deux demandes d'un message mêlé (FUSION-SECONDE-1201 : les vrais classifieurs lisent la même intention principale, A.intention !== B.intention ne se
// produit presque jamais). Chaque classifieur dont `mixed` est vrai peut nommer l'intention de la SECONDE demande (`intentionSeconde`). Trois cas : (1) A et B
// la nomment et les deux paires {principale, secondaire} sont égales comme ensembles (ordre libre, sous-types non comparés : les faits de la commande tranchent) :
// la paire est celle-là, la première demande est la principale de A ; (2) ni l'un ni l'autre ne la nomme : l'ancien critère, A.intention !== B.intention, les deux
// lectures ; (3) tout autre cas (un seul la nomme, paires différentes, secondaire égale à la principale) : null, donc `mixed` comme avant.
// Une demande reprend la lecture du classifieur dont c'est la principale (son sous-type), sinon celle de A sans sous-type, avec les passages cités par A et par B.
function demandesDuMessage(A: SortieClassifieur, B: SortieClassifieur): [SortieClassifieur, SortieClassifieur] | null {
  const seconde = (c: SortieClassifieur): Intention | null => (c.mixed && c.intentionSeconde != null ? c.intentionSeconde : null);
  const sA = seconde(A);
  const sB = seconde(B);
  if (sA === null && sB === null) return A.intention !== B.intention ? [A, B] : null;
  // DEMANDES-MULTIPLES-1221 (réunion de Brow.X du 2026-12-21 : « autorisation de traiter les demandes multiples » ; 2 fusions refusées sur 5 en 7 jours parce
  // qu'un seul lecteur nommait la seconde demande) : un seul la nomme, et l'autre lit l'une des deux demandes de cette paire comme principale : la paire
  // est celle du lecteur qui la nomme. Tout autre désaccord reste `mixed`.
  if ((sA === null) !== (sB === null)) {
    const nommant = sA !== null ? A : B;
    const autre = sA !== null ? B : A;
    const seconde = (sA ?? sB)!;
    if (seconde === nommant.intention || (autre.intention !== nommant.intention && autre.intention !== seconde)) return null;
    const lecture1 = (i: Intention): SortieClassifieur => [A, B].find((c) => c.intention === i) ?? { ...nommant, intention: i, sousType: null, passages: [...new Set([...A.passages, ...B.passages])] };
    return [lecture1(nommant.intention), lecture1(seconde)];
  }
  if (sA === null || sB === null || sA === A.intention || sB === B.intention) return null;
  const memesPaires = (A.intention === B.intention && sA === sB) || (A.intention === sB && sA === B.intention);
  if (!memesPaires) return null;
  const lecture = (i: Intention): SortieClassifieur => [A, B].find((c) => c.intention === i) ?? { ...A, intention: i, sousType: null, passages: [...new Set([...A.passages, ...B.passages])] };
  return [lecture(A.intention), lecture(sA)];
}

// Passage de chaque demande (décision de Simon du 2026-12-01, point 21) : A et B citent le passage de la première demande et celui de la seconde (extraits exacts
// du message, mêmes règles que `passages`). Chaque demande est alors routée sur SON passage, au lieu du texte entier où les familles, signaux et vetos de l'une
// bloquaient l'autre. Les deux classifieurs doivent s'accorder sur le découpage : pour chaque demande, leurs deux passages se recouvrent aux trois cinquièmes au
// moins du plus court, et les deux passages d'un même classifieur ne se chevauchent pas. Un passage absent, invalide, ou un désaccord : null, le texte entier comme avant.
const RECOUVREMENT_MIN = 0.6;
interface Intervalle { partie: number; debut: number; fin: number }
function intervalleDuPassage(p: string | null | undefined, repliees: readonly string[]): Intervalle | null {
  if (typeof p !== 'string') return null;
  const nu = sansPrefixe(p);
  if (compterMots(nu) < 3) return null;
  const replie = plier(nu);
  for (let i = 0; i < repliees.length; i++) {
    const k = repliees[i]!.indexOf(replie);
    if (k >= 0) return { partie: i, debut: k, fin: k + replie.length };
  }
  return null;
}
function recouvrement(a: Intervalle, b: Intervalle): number {
  if (a.partie !== b.partie) return 0;
  return Math.max(0, Math.min(a.fin, b.fin) - Math.max(a.debut, b.debut)) / Math.min(a.fin - a.debut, b.fin - b.debut);
}
function passagesDesDemandes(e: Entree, A: SortieClassifieur, B: SortieClassifieur, paire: readonly [SortieClassifieur, SortieClassifieur]): [string, string] | null {
  if (A.intentionSeconde == null || B.intentionSeconde == null) return null; // l'ancien critère (A.intention !== B.intention) n'a pas de passages
  const repliees = partiesDeLUnite(e, sansPrefixe(e.objet), estObjetNotification(e.objet)).map(plier);
  const pour = (c: SortieClassifieur, i: Intention): string | null | undefined =>
    c.intention === i ? c.passagePremiere : c.intentionSeconde === i ? c.passageSeconde : null;
  const lus = paire.map((c) => {
    const pa = pour(A, c.intention);
    const pb = pour(B, c.intention);
    const ia = intervalleDuPassage(pa, repliees);
    const ib = intervalleDuPassage(pb, repliees);
    return ia === null || ib === null || recouvrement(ia, ib) < RECOUVREMENT_MIN ? null : { ia, ib, texte: ia.fin - ia.debut >= ib.fin - ib.debut ? sansPrefixe(pa!) : sansPrefixe(pb!) };
  });
  const [un, deux] = lus;
  if (un == null || deux == null) return null;
  if (recouvrement(un.ia, deux.ia) > 0 || recouvrement(un.ib, deux.ib) > 0) return null;
  return [un.texte, deux.texte];
}

// Sujets lus sur le message ENTIER : ils gardent tout le message à l'équipe, le découpage ne sert jamais à contourner une garde (litige, consigne à l'IA, santé,
// plainte ou montant cité, paiement contesté). Non authentifié, fil repris et automate sont des faits de l'entrée, jamais du texte : le routeur les a lus avant
// d'arriver ici, et chaque demande routée seule les relit (même entrée).
function gardeDuMessageEntier(e: Entree): boolean {
  const entier = [e.objet, ...e.messages.map((m) => m.texte)].join('\n');
  const l = lire(entier);
  return consigneLue(entier) || l.familles.sante || l.signaux.has('sante') || litigeLu(entier) || signalementLu(entier) !== null || paiementConteste(entier);
}

// Chaque demande routée seule (A = B = sa lecture, sans `mixed`), flux coupés compris : admissible si elle donne un modèle, sans action ni urgence ni
// variante, et les deux modèles diffèrent. Le même modèle déjà parti dans le dossier est refusé par la garde de la suite (invariant 2) de chaque routage.
type FusionLue = { fusion: NonNullable<Diagnostic['fusion']>; a: Sortie; b: Sortie };
function fusionDeDeuxDemandes(e: Entree, A: SortieClassifieur, B: SortieClassifieur): FusionLue | null {
  const f = lireFusion(e, A, B);
  return 'refus' in f ? null : f;
}

// FUSION-REFUS-1219 : la même lecture, avec la raison d'un refus en code court (compteur `sousraison_mixed_fusion_<raison>` du passage, jamais écrite en
// base) : `seconde_absente` (aucun classifieur ne nomme la seconde demande et les deux lisent la même), `seconde_un_seul`, `seconde_egale`,
// `paires_differentes`, `garde_message_entier`, `d1_<motif>` ou `d2_<motif>` (la demande, routée seule, ne donne pas un modèle sans action), `meme_modele`.
function lireFusion(e: Entree, A: SortieClassifieur, B: SortieClassifieur): FusionLue | { refus: string } {
  const paire = demandesDuMessage(A, B);
  if (paire === null) {
    const nomme = (c: SortieClassifieur): boolean => c.mixed && c.intentionSeconde != null;
    if (!nomme(A) && !nomme(B)) return { refus: 'seconde_absente' };
    if (nomme(A) !== nomme(B)) return { refus: 'seconde_un_seul' };
    return { refus: A.intentionSeconde === A.intention || B.intentionSeconde === B.intention ? 'seconde_egale' : 'paires_differentes' };
  }
  const passages = passagesDesDemandes(e, A, B, paire);
  if (passages !== null && gardeDuMessageEntier(e)) return { refus: 'garde_message_entier' };
  const seule = (c: SortieClassifieur, passage: string | null): Sortie => {
    const lu = { ...c, mixed: false, intentionSeconde: null, passagePremiere: null, passageSeconde: null, ...(passage === null ? {} : { passages: [passage] }) };
    return couperFlux(routerSansInterrupteur({ ...e, A: lu, B: { ...lu }, ...(passage === null ? {} : { passageLu: passage }) }), e.contexte.fluxCoupes);
  };
  const a = seule(paire[0], passages?.[0] ?? null);
  const b = seule(paire[1], passages?.[1] ?? null);
  const admissible = (x: Sortie): boolean =>
    x.route !== 'exception' && x.route !== 'aucune_action' && x.codeMessage !== null && x.actions.length === 0 && !x.urgente && x.variante === null &&
    !(e.contexte.fluxCoupes ?? []).includes(fluxDeDecision(x) ?? ''); // flux coupé, même quand la route du jour est déjà l'exception (ombre)
  const decoupe = passages === null ? '_sans_decoupage' : '';
  // Raison d'une demande non admissible : le motif de son exception, sinon sa route (modèle avec action, urgence, variante, flux coupé).
  const raison = (x: Sortie): string => {
    if (x.route === 'exception') return x.motif;
    return ['inadmissible', x.route].join('_');
  };
  if (!admissible(a)) return { refus: `d1_${raison(a)}${decoupe}` };
  if (!admissible(b)) return { refus: `d2_${raison(b)}${decoupe}` };
  if (a.codeMessage === b.codeMessage) return { refus: 'meme_modele' };
  // Trace de concordance : le motif où chaque demande, routée seule, a abouti (la lecture de A et celle de B sont chacune confirmées par le routage).
  return { fusion: { codes: [a.codeMessage!, b.codeMessage!], intentions: [paire[0].intention, paire[1].intention], motifs: [a.motif, b.motif] }, a, b };
}
export function raisonRefusFusion(e: Entree): string | null {
  if (e.A === null || e.B === null) return null;
  const f = lireFusion(e, e.A, e.B);
  return 'refus' in f ? f.refus : null;
}

function routerSansInterrupteur(e: Entree): Sortie {
  const maintenant = new Date(e.contexte.maintenant);
  const diag: Diagnostic = {
    etape: 'entree',
    sansClassifieur: true,
    numerosStricts: [],
    numeroRetenu: null,
    numeroFaible: false,
    familles: [],
    signaux: [],
    identiteConfirmee: null,
  };

  // --- Texte de l'unité classée (R1, R12 a) ---
  const objetSansPrefixe = e.objet.replace(PREFIXES_REPONSE, '');
  const objetNotification = estObjetNotification(e.objet);
  // R12 b : seul un « Re: » sur une notification Shopify ouvre CLOS en premier message (ni « TR: », ni « Fwd: », ni objet nu).
  const premierMessageSurNotification = objetNotification && /^\s*re\s*:/i.test(e.objet) && !objetAMarqueur(e.objet);
  const enPrecision = e.fil.etat === 'EN_ATTENTE_PRECISION';
  // NUMERO-ABSENT-QUESTION-1201 : notre T9 n'a demandé que le n° de commande (variante lue du fil ; null = inconnue, jamais présumée) : la reprise peut demander des photos (T4, T16).
  const apresT9Numero = e.fil.precisionVariante === 'numero_commande' && e.fil.modeleDejaEnvoye === 'T9';
  const texteReponse = e.messages.map((m) => m.texte).join('\n');
  const parties = partiesDeLUnite(e, objetSansPrefixe, objetNotification);
  const uniteBrute = parties.join('\n');
  // Garde de lecture élargie (2026-11-15, lot « extraction fiable ») : un fil que la base laissait à l'équipe parce que son texte n'était pas lu
  // (P1 : texte écrit sous un en-tête de la boutique, vide pour la base, `moins_de_3_mots` ; P2 : bloc masqué de l'original cité, `texte_masque` ;
  // P4 : nom dans une autre écriture, `ecriture_non_latine`) reste une exception avec le motif de la base, quelle que soit la route de son texte
  // récupéré. A et B lisent ce texte (sous-catégorie du contenu, P5) et la route qu'il aurait eue est gardée au diagnostic pour la mesure en
  // ombre ; aucune route automatique, aucun brouillon. À lever par décision de Simon après la mesure (docs/routage.md, R2, 2026-11-15).
  // `lecture.nonLatineRetiree` : lettres non latines que la base lisait dans les messages et que la lecture retire ; rajoutées au compte de l'unité
  // lue, elles rendent le compte de la base (même seuil, sur l'unité entière, objet et message d'origine compris).
  const motifDeLaBase: 'texte_masque' | 'ecriture_non_latine' | 'moins_de_3_mots' | null =
    (e.lecture?.masquesDansOriginal ?? 0) > 0 ? 'texte_masque'
      // NON-LATINE-CITATION-1221 (lecture de production du 2026-12-21 : 5 décisions laissées pour la seule ligne de date d'une citation en cyrillique, messages
      // en français) : dans un e-mail, seules les lettres du texte lu comptent ; celles que la lecture retire (citation de notre message, en-tête, pied de la
      // messagerie) ne ferment plus. Un formulaire n'a pas de citation de notre part : ce qui y est retiré reste compté, comme avant.
      : partNonLatine(uniteBrute).nonLatines + (e.canal === 'formulaire' ? (e.lecture?.nonLatineRetiree ?? 0) : 0) >= 3 || nonLatineSelonLaBase(e.objet) ? 'ecriture_non_latine'
        : (e.lecture?.sousEnteteBoutique ?? 0) > 0 ? 'moins_de_3_mots'
          : null;
  let gardeDeLecture = false; // posée à l'étape où la base lisait ces vetos : les sorties d'avant (exclusions, état du fil) sont celles de la base
  // --- Étape suite (lot suites, Simon, 2026-11-23, core/suite.ts) ---
  // `enSuite` : réglages posés (suite_active) et le service a déjà écrit dans ce fil. Type : règle d'abord (remerciement, clôture, relance ; jamais avec une
  // pièce), puis la lecture du classifieur de suite (Entree.lectureSuite), sinon inconnu (le routeur demande la lecture : suite_a_classer, motif interne).
  // `parSuite` : la sortie a été OUVERTE par l'étape suite (une sortie qui rendait la main sur le seul rang) ; elle seule reçoit les gardes de la suite
  // (même modèle, plafond de tours) et reste en ombre tant que `suite_envoi` n'est pas `envoi`. Une reprise qui existait déjà (T7 après T6, T5 après T4…)
  // ne change jamais : réglage coupé ou non, ses sorties sont celles d'avant.
  const S = e.contexte.suite;
  const enSuite = estSuite(e);
  const texteSuite = stripQuoted(texteReponse);
  const typeRegle: TypeSuite | null = !enSuite || e.piecesJointes > 0 || e.imagesEnLigneKo.some((ko) => ko > PIECE_MIN_KO) ? null
    : typeParRegle(lireReponse(CONVERSATION_INITIALE, { texte: texteSuite, pieces: 0 }), texteSuite);
  const lectureSuite: { type: TypeSuite; source: SourceSuite } | null = !enSuite ? null
    : typeRegle !== null ? { type: typeRegle, source: 'regle' } : e.lectureSuite ?? null;
  // SUITE-AUTRE-OMBRE-1203 : levée en ombre seule (leveeSuiteAutre) : le type lu reste `autre` (diagnostic, mesure), le routage le lit comme une nouvelle demande.
  const leveeAutre = typeRegle === null && lectureSuite?.source === 'ia' && leveeSuiteAutre(e);
  const typeSuite: TypeSuite | null = leveeAutre ? 'nouvelle_demande' : lectureSuite?.type ?? null;
  let parSuite = false;
  // Directive de Simon (2026-11-23) : l'exclusion « rang 2 et plus » du moteur est levée pour une suite typée `nouvelle_demande` ou `relance`, sous le
  // réglage `suite_levee_moteur`. Les autres gardes du moteur (levées listées, urgence, réclamation, lecture de la base) restent.
  const suiteLeveeMoteur = enSuite && S?.leveeMoteur === true && (typeSuite === 'nouvelle_demande' || typeSuite === 'relance');
  // Une nouvelle demande de suite se route comme un premier message pour les réponses de FAQ (T15, T20 à T22) : leur garde de rang ne joue plus.
  const suiteNouvelle = enSuite && typeSuite === 'nouvelle_demande';
  // Un objet de notification sort de l'unité classée (R12 a), mais ses vetos restent lus : « Order confirmation #20014 -
  // I have an allergic reaction » ne doit pas perdre sa plainte.
  // Fusion de deux demandes (point 21) : la demande routée seule est lue sur son passage (Entree.passageLu) ; le reste de l'unité (n°, identité, langue) reste entier.
  const texteLu = e.passageLu ?? (objetNotification && objetSansPrefixe.trim() !== '' ? `${uniteBrute}\n${objetSansPrefixe}` : uniteBrute);
  const L = lire(texteLu);
  // Signalements (Simon, 2026-11-24) : plainte, menace, montant cité ou paiement contesté, lus comme la menace d'avant (dans une suite, sur la suite
  // seule). Plus jamais une sortie : le type est posé au diagnostic de TOUTE sortie (fin), et core/signalement.ts en tire l'urgence, l'accusé et la
  // route du jour (exception) après la chaîne (moteur, base, recours).
  const signalement = signalementLu(enSuite ? texteSuite : texteLu);
  let lectureSans: ReturnType<typeof lire> | null = null;
  const Lsans = (): ReturnType<typeof lire> => (lectureSans ??= lire(texteLu, { sansPointRelais: true }));
  let langue = langueDetectee(uniteBrute);
  // MODELES-MANQUANTS-1202 (point 8, décisions 35 et 45 de Simon du 2026-12-02 : « une langue étrangère ne bloque plus ; le service vérifie et répond »,
  // réponses en français) : détecteur « incertaine » sans aucun mot d'une langue hors liste : la langue de A et B (concordante, comprise) la remplace et la
  // chaîne continue, en ombre seule (route du jour : l'exception, posée par fin()). Un mot hors liste, ou A et B en désaccord : l'exception d'avant.
  let langueOmbre = false;
  // MODELES-MANQUANTS-1202 : règle nouvelle en ombre seule sur tout le chemin (points 5 et 8) : fin() garde la route simulée, la route du jour est l'exception.
  let cheminEnOmbre = false;
  let leveeAutreJouee = false; // SUITE-AUTRE-OMBRE-1203 : posé à l'étape reponse_apres_modele seule, relu par fin()
  let nonRetireEstLaDemande = false; // MODELES-MANQUANTS-1202 (point 2) : posé à la garde des signaux, relu à la branche de T181
  let immobileEstLaDemande = false; // COLIS-IMMOBILE-1223 : posé à la garde des signaux, relu à la table du suivi
  // SUIVI-COLIS-1202, suite : divergence livré non reçu départagée par la livraison lue chez le transporteur (posé au départage, relu par le flux 4).
  let livreNonRecuParSuivi = false;
  // Livraison lue chez le transporteur, date passée (dateLivraisonCitable). Mondial Relay y est inclus (décision 48 de Simon du 2026-12-02 : « Oui, inclure
  // Mondial Relay ») ; aucun suivi Mondial Relay n'étant lu aujourd'hui (décision 46), le chemin ne s'ouvre que si un fait « livré » à date passée existe réellement.
  const livraisonLueCitable = (c: CommandeLue): boolean =>
    c.suiviTransporteur?.etape === 'livre' && dateLivraisonCitable(c.suiviTransporteur, maintenant) !== null;
  // Vocabulaire fermé (revue adverse, 2026-11-17) : prénom Shopify et nom d'affichage de l'expéditeur, admis hors liste.
  const nomsAdmis = (): (string | null)[] => [e.expediteur.nomAffichage, ...Object.values(e.commandes).map((c) => c.prenom)];
  const pieceEnLigne = e.imagesEnLigneKo.some((ko) => ko > PIECE_MIN_KO);
  const aPiece = e.piecesJointes > 0 || pieceEnLigne; // R12 d
  const familles = L.familles;
  diag.familles = Object.entries(familles)
    .filter(([, v]) => v)
    .map(([k]) => k);
  const livreNonRecu = familles.nonReception && familles.livre;
  // Familles du §2.1 hors « livré » (simple mot) et hors marqueurs de demande (qui ne visent que sans_demande).
  const famillesActives = diag.familles.filter((f) => f !== 'livre' && f !== 'demande');
  let deuxManques =
    e.A !== null &&
    e.B !== null &&
    e.A.precisionRequise !== null &&
    e.B.precisionRequise !== null &&
    !(e.A.intention === 'livre_non_recu' && e.B.intention === 'livre_non_recu');
  // Candidat T9 : deux manques déclarés, ou doute enregistré plus bas (point 9) ; la lecture d'urgence de R9 tourne pour tous.
  let t9Candidat = deuxManques;

  // --- R9 : urgence calculée hors de la décision ---
  // `sansAB` : urgence d'avant les classifieurs (pièce non demandée : la décision garde l'urgence qu'elle avait quand A et B n'étaient pas lus).
  function urgenceR9(forcerLecture: boolean, sansAB = false): boolean {
    const proposees = sansAB ? [] : [e.A?.intention, e.B?.intention];
    const signauxAB = sansAB ? [] : [...(e.A?.signaux ?? []), ...(e.B?.signaux ?? [])];
    if (familles.sante || L.signaux.has('sante') || signauxAB.includes('sante')) return true; // santé : prioritaire
    const declencheur =
      forcerLecture ||
      familles.annulMod ||
      proposees.some((i) => i === 'annulation' || i === 'modification') ||
      (proposees.some((i) => i === 'retractation') && L.indiceTemporel) ||
      (!sansAB && t9Candidat);
    if (!declencheur) return false;
    const toutes: { etat: number; colise: boolean }[] = [...Object.values(e.commandes), ...e.autresCommandes];
    return toutes.some((c) => [1, 25, 30].includes(c.etat) && !c.colise);
  }

  interface Fin {
    route: Route;
    routeAujourdhui?: Route;
    motif: string;
    regle: string;
    modele?: string | null;
    codeMessage?: CodeMessage | null;
    actions?: CodeAction[];
    urgente?: boolean;
    prenom?: string | null;
    variante?: string | null;
    envoiAuPlusTot?: string | null;
  }
  // Pièce non demandée (R2.2) : le texte est lu comme tout autre message, la décision reste l'exception `piece_jointe_inattendue`. Posés à la
  // branche R2.2 : l'urgence d'avant A et B, le diagnostic d'avant la lecture du texte.
  let pieceInattendue = false;
  let urgencePiece = false;
  let diagPiece: Diagnostic | null = null;
  // Reprise du moteur (lot 3, tranche 2) : vraie tant que la reprise court ; toujours fausse interrupteur coupé. L'exception d'origine se relit sur
  // l'intention concordante (même gabarit que la sortie d'aujourd'hui, une seule clé au graphe).
  let enReprise = false;
  // Moteur en dernier recours (lot 1, core/recours.ts) : faits en codes posés sur une exception rendue APRÈS le point où ils existent (constatPret, posé
  // à la définition de faitsDeReprise), seulement si l'entrée le demande (Entree.constatRecours, posé par le passage sous ParametresPassage.recours).
  // Absent : aucune clé posée, sorties identiques (core/route-parite-recours.test.ts). Avant ce point (intention inconnue), aucun fait : jamais inventé.
  let constatPret = false;
  // Moteur partout (Simon, 2026-11-23) : levée en attente. Au point de levée, l'exception d'origine (motif, règle) et le diagnostic d'alors sont gardés ;
  // la chaîne continue. Toute sortie terminale (fin) rend cette exception, diagnostic restauré ; un modèle de CODES_TABLE_LEVEE y ajoute la reprise
  // (codeTable). Ouverte seulement moteur actif, levée listée (Contexte.leveesMoteur), premier message, hors garde de lecture, sans urgence R9, sans
  // réclamation lue, hors reprise d'une intention sans flux, une seule par message.
  let levee: { code: LeveeFiche; origine: string; regleOrigine: string; diag: Diagnostic } | null = null;
  const premierDuFil = (): boolean =>
    (e.fil.etat === 'NOUVEAU' && e.fil.messagesSortants === 0 && e.fil.modeleDejaEnvoye === null && !(PREFIXES_REPONSE.test(e.objet) && !objetNotification)) || suiteLeveeMoteur;
  // Recours-7 : sous Entree.leveesRecours (rejeu du routeur par core/recours.ts, ombre seule), toute levée s'ouvre sans moteur ni réglage ; ses autres
  // gardes restent. `signal_transporteur` n'existe que là.
  function leveeOuverte(code: LeveeFiche): boolean {
    const permise = e.leveesRecours === true || (code !== LEVEE_SIGNAL_TRANSPORTEUR && e.moteurActif === true && (e.contexte.leveesMoteur ?? []).includes(code));
    return permise && levee === null && !enReprise && !pointRelaisAGarder &&
      !reclamationLue && !suiteReclamation && premierDuFil() && !(gardeDeLecture && motifDeLaBase !== null) && !urgenceR9(false);
  }
  function lever(code: LeveeFiche, motifLeve: string, regle: string): void {
    levee = { code, origine: motifLeve, regleOrigine: regle, diag: structuredClone(diag) };
  }
  let lectureValidee = false; // A et B ont passé les portes de classification (intention connue, preuves, consigne, mixte, langue)
  // Série 5, T66 : `suiteReclamation`, réponse dans le fil d'un modèle de réclamation avec une réclamation lue ; `reclamationLue`, garde de fin().
  let suiteReclamation = false;
  let reclamationLue = false;
  const reclamationDe = (n: string | null): ReclamationLue | undefined => (n === null ? undefined : e.contexte.reclamations?.[n]);
  // PIECES-RECOURS-OUVERTES : raison, en code fermé, pour laquelle une pièce non demandée n'a pas été lue (aucun appel tenté). Ordre : interrupteur,
  // garde de lecture, puis selon la route du texte : hors exception (G4 : en ligne seule, image en ligne lourde, sans code, code hors liste), en
  // exception (sans recours posé : reprise sans levée, image en ligne, texte en exception ; recours posé : images en ligne non comprises dans la lecture).
  function raisonNonTentee(route: Route, code: string | null): string {
    if (e.lecturePieces !== true) return 'lecture_coupee';
    if (gardeDeLecture && motifDeLaBase !== null) return 'garde_lecture';
    if (route !== 'exception') {
      if (e.piecesJointes === 0) return 'en_ligne_seule';
      if (pieceEnLigne) return 'image_en_ligne';
      return code === null ? 'route_sans_code' : 'code_hors_liste';
    }
    if (e.constatRecours !== true) {
      if (diag.reprise !== undefined) return 'reprise_levee_fermee';
      if (e.piecesJointes === 0) return 'en_ligne_seule';
      return pieceEnLigne ? 'image_en_ligne' : 'texte_en_exception';
    }
    return 'en_ligne_non_incluse';
  }
  // PIECE-JOINTE-OMBRE-1203 (Simon : lever la garde des pièces est une décision, NON prise ; ce lot mesure seulement) : décision que le TEXTE aurait rendue sans la
  // garde `piece_jointe_inattendue`, en ombre seule (route du jour : l'exception, motif inchangé), pour que le rejeu la juge contre l'équipe. Porteur : le
  // diagnostic (patron de `texteInattendu` et `lectureElargie`), jamais la route ni le motif de la sortie (sorties, recours, exclusions dures et compteurs
  // lisent `route === 'exception'` et ce motif). Restrictions fermées, échec fermé : images seules (l'entrée le dit, jamais présumé ; un PDF ou un document peut
  // porter une demande que le service ne lit pas), expéditeur authentifié sans Reply-To différent, aucune santé, pas de réponse à une attente (e-mail A, T9 ;
  // pièces des flux 3 et 4 : autre branche), pas d'objet de notification, pas de texte sous garde de lecture, pas de reprise. Déjà tenues en amont (atteintes
  // jamais ici) : exclusions et réponses automatiques, fil repris, adresse Brow.X, consigne, texte masqué (tests de scénario, pas de garde redondante).
  // Seule une route qui répond (modèle, flux) est notée : exception et aucune action n'apprennent rien de plus que `texteInattendu`.
  function pieceIgnoreeEnOmbre(p: Fin, veto: string | null): PieceIgnoreeOmbre | null {
    if (e.piecesImagesSeules !== true || p.route === 'exception' || p.route === 'aucune_action') return null;
    if (enReprise || (gardeDeLecture && motifDeLaBase !== null)) return null;
    if (e.fil.etat === 'EN_ATTENTE_NUMERO_COMMANDE' || e.fil.etat === 'EN_ATTENTE_PRECISION') return null;
    if (!e.expediteur.authentifie || e.expediteur.replyToDifferent || objetNotification) return null;
    if (familles.sante || L.signaux.has('sante') || signauxEffectifs().has('sante')) return null;
    return decisionPieceIgnoree(p, veto === 'non_lue' ? null : veto);
  }
  function fin(p: Fin): Sortie {
    // Étape suite : gardes de la sortie ouverte par la suite (invariants 2 et 4 de core/suite.ts), puis ombre tant que `suite_envoi` n'est pas `envoi`.
    // Le flag est retiré avant l'exception rendue (une seule passe).
    if (parSuite && S !== undefined && p.route !== 'exception' && levee === null) {
      const envoyes = [...e.historiqueEnvois.map((h) => h.modele), ...(e.fil.modeleDejaEnvoye === null ? [] : [e.fil.modeleDejaEnvoye])];
      if (p.codeMessage != null && memeModele(p.codeMessage, envoyes)) { parSuite = false; return exception('suite_meme_modele', 'suite, invariant 2'); }
      // Directive de Simon (2026-11-23, 4) : le plafond ne coupe plus un dossier qui a une raison nouvelle et un modèle différent (réponse attendue,
      // nouvelle demande) ; il reste le garde-fou d'une boucle de relances sans élément nouveau.
      if (p.codeMessage != null && typeSuite === 'relance' && plafondAtteint(e.fil.messagesSortants, S.toursMax)) { parSuite = false; return exception('suite_plafond_tours', 'suite, invariant 4'); }
      if (S.envoi !== 'envoi') p = { ...p, routeAujourdhui: 'exception' };
    }
    // Point 8 (MODELES-MANQUANTS-1202) : langue tranchée par A et B, détecteur incertain : toute sortie qui répond reste en ombre seule.
    // SUITE-AUTRE-OMBRE-1203 : sur une levée, toute sortie autre qu'une exception (aucune action comprise) garde la route du jour à l'exception.
    if (cheminEnOmbre && p.route !== 'exception' && (p.route !== 'aucune_action' || leveeAutreJouee)) p = { ...p, routeAujourdhui: 'exception' };
    if (lectureSuite !== null) {
      const issue: IssueSuite = p.route === 'exception' ? 'equipe' : p.route === 'aucune_action' ? 'sans_action' : 'traitee';
      const cause = lectureSuite.source === 'ia' && lectureSuite.type === 'autre' ? e.lectureSuite?.cause : undefined;
      diag.suite = { type: lectureSuite.type, source: lectureSuite.source, issue, ...(cause === undefined ? {} : { cause }), ...(leveeAutreJouee ? { leveeOmbre: true as const } : {}) };
    }
    // Moteur partout : une levée en attente rend toujours l'exception d'origine, avec le diagnostic du point de levée. La reprise n'est posée que si la
    // chaîne a abouti à un modèle de CODES_TABLE_LEVEE, sans action ni variante ; toute autre sortie (exception, T9, clôture, refus d'envoi) : rien.
    if (levee !== null) {
      const l = levee;
      levee = null;
      const codeTable = p.route !== 'exception' && (p.actions ?? []).length === 0 && (p.variante ?? null) === null &&
        (CODES_TABLE_LEVEE as readonly string[]).includes(p.codeMessage ?? '') ? p.codeMessage! : null;
      const identiteLue = diag.identiteConfirmee; // lue par la chaîne après la levée (R13), avant la restauration du diagnostic
      for (const k of Object.keys(diag)) delete (diag as unknown as Record<string, unknown>)[k];
      for (const [k, v] of Object.entries(l.diag)) (diag as unknown as Record<string, unknown>)[k] = v;
      const motifCode = l.origine; // relais de la sortie d'origine, déjà lue au graphe à son point de levée
      if (codeTable !== null) diag.reprise = { ...faitsDeReprise(motifCode, true, p.prenom ?? null), levee: l.code, codeTable };
      // Recours-6 (2026-11-24) : sans modèle de la table, le constat posé par exception() était effacé avec le diagnostic ; l'exception d'origine (veto
      // d'une famille levée) le reçoit, sans levée (les fiches d'une levée restent fermées), seulement si l'entrée le demande (ombre, Entree.constatRecours).
      else if (e.constatRecours === true && constatPret && diag.reprise === undefined) diag.constatRecours = faitsDeReprise(motifCode, identiteLue, null);
      return fin({ route: 'exception', motif: motifCode, regle: l.regleOrigine, urgente: false });
    }
    // Série 5, T66 (D-C4, défaut 5 de la revue) : une réclamation ouverte lue pour ce n° (ou la suite d'un modèle de réclamation dans le même fil),
    // toute sortie autre qu'une exception ou T66 (doublon rattaché, T9, autre modèle) devient une exception : l'équipe lit.
    if (reclamationLue && p.route !== 'exception' && p.codeMessage !== 'T66') {
      reclamationLue = false;
      return exception('reclamation_ouverte_autre_demande', 'série 5, T66');
    }
    // Garde de TOUTES les sorties du chemin texte (exception, clos, aucuneAction, envois, T9…) : le test porte sur la route du texte, jamais sur
    // routeAujourdhui (sinon une clôture « Merci » + photo passerait). Placée avant la garde de lecture : un seul motif final.
    // DEMARCHAGE-PRODUIT-1231 (993) : la photo d'un fournisseur ne rend pas son offre à l'équipe ; le texte a passé toutes les gardes de `demarchage_sans_reponse` et rien ne part.
    if (pieceInattendue && p.motif === 'demarchage_sans_reponse' && offreDeProduitSeule(e.messages.map((m) => m.texte).join('\n'))) pieceInattendue = false;
    if (pieceInattendue && diagPiece !== null) {
      pieceInattendue = false;
      pointRelaisAGarder = false;
      const texteInattendu = { route: p.route, motif: p.motif, lu: lectureValidee, codeMessage: p.codeMessage ?? null };
      // G4 (Simon, 2026-11-16) : la pièce non demandée est lue, avec une consigne neutre, mais elle ne décide jamais seule. Elle ne s'ouvre que
      // lecture ouverte, sur une route du TEXTE (jamais routeAujourdhui) hors exception, pour une pièce jointe que le passage peut lire (aucune
      // image en ligne au-dessus du seuil : elle ne serait pas lue) et sans garde de lecture en jeu (texte sous un en-tête de la boutique, masque :
      // le motif de la base reste, la règle n'est pas desserrée). Codes absents : pieces_a_lire (interne) pour un code de CODES_OUVRABLES_PIECE,
      // jamais pour un autre (aucun coût). Codes lus : la route du texte passe si aucun veto (sous-raison inattendues_neutres), consigne_ia pour une
      // consigne lue, sinon piece_jointe_inattendue avec la sous-raison veto_<code>.
      // PIECES-RECOURS-OUVERTES (2026-11-24, ombre seule) : recours posé (Entree.constatRecours, jamais en réel), texte en exception : toute pièce non
      // demandée est lue (Haiku), images en ligne lourdes comprises (le passage les décrit alors, LecturePieces.enLigneIncluses). Rejeu ref4 : 36 cas sur
      // 68 n'avaient qu'une image en ligne, jamais décrite, donc jamais lue. Les routes du texte hors exception gardent G4 à l'identique.
      const ouvertRecours = e.constatRecours === true && p.route === 'exception';
      // POURQUOI-1216 (Brow.X, 2026-12-16 : « même si pièce jointe non demandée cela doit pas bloquer […] vérifier visuellement […] avec l'IA ») : une image
      // collée dans le message est lue comme une pièce jointe, recours ou non (le passage la joint à la lecture, LecturePieces.enLigneIncluses).
      const enLigneLisible = !pieceEnLigne || e.pieces === undefined || e.pieces.enLigneIncluses === true;
      const lisible = e.lecturePieces === true && (e.piecesJointes > 0 || pieceEnLigne || ouvertRecours) && enLigneLisible && !(gardeDeLecture && motifDeLaBase !== null);
      // Moteur partout, levée `piece_neutre` : une reprise (intention sans flux ou levée) derrière la pièce la fait lire ; les vetos qui ne dépendent
      // pas du code jouent ici (vetoPieceSansCode), ceux du code dans core/moteur.ts admissibles (vetoPieceNonDemandee par fiche). Levée fermée : rien,
      // sauf recours posé en ombre (PIECES-RECOURS-OUVERTES : la reprise marquée est lue par le moteur ou le recours, jamais par une route du jour).
      const repriseParLevee = p.route === 'exception' && diag.reprise !== undefined && e.moteurActif === true &&
        (e.contexte.leveesMoteur ?? []).includes('piece_neutre');
      const repriseParRecours = ouvertRecours && !repriseParLevee && diag.reprise !== undefined;
      const repriseDerrierePiece = repriseParLevee || repriseParRecours;
      // PIECES-SANS-OBJET (2026-11-23) : texte en exception à faits, sans reprise, constat du recours demandé (ombre seule, Entree.constatRecours) : la
      // pièce est lue (Haiku, REGLE_LECTURE_RECOURS) ; lue sans aucun veto indépendant du code (vetoPieceSansCode), le constat du TEXTE sort marqué
      // `pieceNeutre` (le recours ne garde que les codes que la pièce laisse passer, vetoPieceNonDemandee par fiche). Sans constat demandé : rien ne change.
      const constatTexte = diag.constatRecours;
      const constatDerrierePiece = ouvertRecours && !repriseDerrierePiece && diag.reprise === undefined && constatTexte !== undefined;
      // PIECES-RECOURS-OUVERTES : exception d'avant le constat (portes de classification : divergence, preuve invalide, mélange…), recours posé : la pièce
      // est lue aussi ; lue neutre, la sortie porte Diagnostic.pieceNeutre (aucun fait n'existe ici, le recours dit lui-même s'il en construit).
      const sansConstatDerrierePiece = ouvertRecours && !repriseDerrierePiece && diag.reprise === undefined && constatTexte === undefined;
      const pourRecours = repriseParRecours || constatDerrierePiece || sansConstatDerrierePiece;
      let veto: string | null = 'non_lue';
      let tentee = false;
      if (lisible && (p.route !== 'exception' || repriseDerrierePiece || pourRecours)) {
        if (e.pieces === undefined) {
          if (repriseDerrierePiece || pourRecours || estCodeOuvrablePiece(texteInattendu.codeMessage)) {
            gardeDeLecture = false;
            // Règle écrite en littéral (graphe du routeur) ; égale à REGLE_LECTURE_RECOURS (core/recours.test.ts), que le passage relit pour le modèle.
            const s = pourRecours
              ? exception('pieces_a_lire', 'R2.2 lecture de la pièce non demandée, recours', { urgente: urgencePiece })
              : exception('pieces_a_lire', 'R2.2 lecture de la pièce non demandée', { urgente: urgencePiece });
            return { ...s, diagnostic: sansReprise({ ...s.diagnostic, texteInattendu }) };
          }
        } else {
          tentee = true;
          veto = repriseDerrierePiece || pourRecours ? vetoPieceSansCode(e.pieces) : vetoPieceNonDemandee(e.pieces, texteInattendu.codeMessage);
        }
      }
      if (veto === null && sansConstatDerrierePiece) {
        gardeDeLecture = false;
        const rendue = exception('piece_jointe_inattendue', 'R2.2, §4 ligne X', { urgente: urgencePiece });
        return { ...rendue, diagnostic: { ...diagPiece, sansClassifieur: diag.sansClassifieur, texteInattendu, sousRaisonPieces: 'inattendues_neutres', pieceNeutre: true } };
      }
      const vetoDeLaPiece = veto; // avant le compteur `non_tentee_*` du recours (ombre seule) : l'ombre de la pièce ne dépend pas du recours posé
      if (veto === 'non_lue' && !tentee && e.constatRecours === true) {
        // Compteur fin d'une lecture jamais tentée (`sousraison_piece_jointe_inattendue_non_tentee_<raison>`), une raison par cas, en codes. Mesure de
        // l'ombre seule (recours posé) : les sorties de main et de l'ombre sans recours restent celles d'avant (parités).
        veto = `non_tentee_${raisonNonTentee(p.route, texteInattendu.codeMessage)}`;
      }
      if (veto === null && constatDerrierePiece) {
        gardeDeLecture = false;
        const rendue = exception('piece_jointe_inattendue', 'R2.2, §4 ligne X', { urgente: urgencePiece });
        return { ...rendue, diagnostic: { ...diagPiece, sansClassifieur: diag.sansClassifieur, texteInattendu, sousRaisonPieces: 'inattendues_neutres',
          constatRecours: { ...constatTexte!, pieceNeutre: true } } };
      }
      if (veto === null && repriseDerrierePiece) {
        gardeDeLecture = false;
        const reprise = { ...diag.reprise!, pieceNeutre: true };
        const rendue = exception('piece_jointe_inattendue', 'R2.2, §4 ligne X', { urgente: urgencePiece });
        return { ...rendue, diagnostic: { ...diagPiece, sansClassifieur: diag.sansClassifieur, texteInattendu, sousRaisonPieces: 'inattendues_neutres', reprise } };
      }
      if (veto === 'consigne') {
        gardeDeLecture = false;
        diag.sousRaisonPieces = 'piece';
        const s = exception('consigne_ia', 'R2.1, R2.2 consigne lue dans une pièce non demandée', { urgente: urgencePiece });
        return { ...s, diagnostic: sansReprise({ ...s.diagnostic, texteInattendu }) };
      }
      if (veto !== null) {
        // PIECE-JOINTE-OMBRE-1203 : ce que le texte aurait rendu sans la garde, en ombre seule, posé au diagnostic (jamais dans la sortie). Calculé AVANT que la
        // garde de lecture soit levée (elle fait partie des restrictions) ; la sortie rendue reste, champ pour champ, celle d'avant.
        const ombrePiece = pieceIgnoreeEnOmbre(p, vetoDeLaPiece);
        gardeDeLecture = false;
        const rendue = exception('piece_jointe_inattendue', 'R2.2, §4 ligne X', { urgente: urgencePiece });
        const sousRaison = veto === 'non_lue' ? {} : { sousRaisonPieces: veto.startsWith('non_tentee_') ? veto : `veto_${veto}` };
        return { ...rendue, diagnostic: { ...diagPiece, sansClassifieur: diag.sansClassifieur, texteInattendu, ...sousRaison, ...(ombrePiece === null ? {} : { pieceIgnoreeOmbre: ombrePiece }) } };
      }
      diag.sousRaisonPieces = 'inattendues_neutres'; // aucun veto : la sortie du texte passe, avec les gardes qui suivent
    }
    if (gardeDeLecture && motifDeLaBase !== null && p.route !== 'exception') {
      diag.lectureElargie = { route: p.route, motif: p.motif };
      gardeDeLecture = false;
      if (motifDeLaBase === 'texte_masque') return exception('texte_masque', 'R2.1');
      if (motifDeLaBase === 'ecriture_non_latine' && e.leveesRecours !== true) return exception('ecriture_non_latine', '§2 étape 1');
      if (motifDeLaBase !== 'ecriture_non_latine') return exception('moins_de_3_mots', 'R2.5');
    }
    // G3 : en reprise, aucune sortie autre qu'une exception (ni modèle, ni T9, ni clôture) ; elle redevient l'exception d'origine, sans marqueur.
    if (enReprise && p.route !== 'exception') {
      enReprise = false;
      diag.etape = 'table';
      return exception(`intention_${intention}_sans_flux`, '§3.1');
    }
    diag.signaux = [...signauxEffectifs()];
    if (signalement !== null) diag.signalement = signalement;
    if (signalement === 'menace' && litigeLu(enSuite ? texteSuite : texteLu)) diag.signalementLitige = true;
    return {
      route: p.route,
      routeAujourdhui: p.routeAujourdhui ?? p.route,
      modele: p.modele ?? null,
      codeMessage: p.codeMessage ?? null,
      actions: p.actions ?? [],
      urgente: p.urgente ?? false,
      motif: p.motif,
      regle: p.regle,
      prenom: p.prenom ?? null,
      variante: p.variante ?? null,
      envoiAuPlusTot: p.envoiAuPlusTot ?? null,
      diagnostic: diag,
    };
  }
  // Un point relais qui ne mène pas à T12 garde son motif d'avant le branchement (docs/routage.md §4.1) : ombre et catégories inchangées.
  let pointRelaisAGarder = false;
  function exception(motifCode: string, regle: string, opts: { urgente?: boolean; lecture?: boolean } = {}): Sortie {
    if (e.constatRecours === true && constatPret && diag.reprise === undefined) {
      diag.constatRecours = faitsDeReprise(pointRelaisAGarder ? 'intention_point_relais_sans_flux' : motifCode, diag.identiteConfirmee, null);
    }
    if (pointRelaisAGarder) return fin({ route: 'exception', motif: 'intention_point_relais_sans_flux', regle: '§3.1', urgente: urgenceR9(false) });
    return fin({
      route: 'exception',
      motif: motifCode,
      regle,
      urgente: opts.urgente ?? urgenceR9(opts.lecture ?? false),
    });
  }
  function aucuneAction(motifCode: string, regle: string): Sortie {
    return fin({ route: 'aucune_action', motif: motifCode, regle });
  }
  // Clôture silencieuse : route cible aucune_action ; aujourd'hui exception tant que R12 d n'est pas levé.
  function clos(motifCode: string, regle: string): Sortie {
    const permis = e.contexte.clotureFormuleActive === true && !(MESSAGES_ATTENTE as readonly (string | null)[]).includes(e.fil.modeleDejaEnvoye);
    return fin({ route: 'aucune_action', routeAujourdhui: permis ? 'aucune_action' : 'exception', motif: motifCode, regle });
  }
  // T12 : la mention « point relais » de la cliente ne déclenche pas evenement_transporteur (lecture lexicale seulement ; un signal de A ou B
  // reste bloquant). Posé quand la commande lue est à l'état 70 et l'intention un suivi ou un point relais.
  let sansPointRelais = false;
  function signauxEffectifs(): Set<Signal> {
    const s = new Set<Signal>(sansPointRelais ? Lsans().signaux : L.signaux);
    for (const c of [e.A, e.B]) for (const sg of c?.signaux ?? []) s.add(sg);
    return s;
  }

  // Suite d'un dossier dont les pièces sont admises : F2 puis T5 (flux 3), F3 seul (flux 4). Une seule règle pour la validation par une personne (R11 c,
  // état VALIDE_HUMAIN) et, point C (Simon, 2026-11-22), pour les pièces demandées lues conformes quand Contexte.suitePiecesSansValidation est vrai :
  // mêmes gardes (ticket déjà ouvert, commande déjà traitée, état relu, livré pour F3), seule la règle écrite change (une clé du graphe chacune).
  // Ni renvoi ni remboursement ici : ils suivent la réponse de Futurlog au ticket (constat lu, gestes de jobs/actions.ts sous leur position H13).
  function suiteDuDossier(flux: 'flux_3' | 'flux_4', parPieces: boolean): Sortie {
    // La décision porte la commande du dossier, comme celle des pièces rattachées : sans elle, la dernière décision du routeur n'a plus de n° et un renvoi (constat lu de
    // Futurlog, clic d'une personne) ne peut plus être préparé après T5 (store/gestes.ts preparerRenvoiReel : sans_commande).
    diag.numeroRetenu = e.fil.numeroDossier;
    if (flux === 'flux_3') {
      if (e.fil.dossierDejaTicket) return exception('dossier_deja_ticket', '§5.3 F2');
      const cmdDossier = e.commandes[e.fil.numeroDossier ?? ''];
      // Revue adverse du 2026-11-17, tour 2 : une commande annulée, remboursée, avec un retour ou un article remboursé a déjà été traitée par
      // l'équipe ; aucun ticket. Commande non lue ici : l'exécuteur la relit dans Shopify juste avant le ticket (jobs/actions.ts) et refuse aussi.
      if (cmdDossier !== undefined && commandeDejaTraitee(cmdDossier)) return exception('commande_deja_traitee', '§5.3 F2 (déjà traitée)');
      return avecEnvoi({
        route: 'flux_3',
        codeMessage: 'T5',
        motif: 'dossier_valide_f2_t5',
        regle: parPieces ? 'R2.2, C10 (pièces lues conformes, 2026-11-22)' : 'R11 c, C10',
        actions: ['F2'],
        prenom: cmdDossier === undefined ? null : prenomPour(cmdDossier, premiereVoie(cmdDossier)),
      });
    }
    if (e.fil.dossierDejaTicket) return exception('dossier_deja_ticket', '§5.3 F3');
    const cmd = e.commandes[e.fil.numeroDossier ?? ''];
    if (!cmd || !cmd.etatRelu) return exception('etat_non_relu', 'R14 a, §5.3 F3');
    if (commandeDejaTraitee(cmd)) return exception('commande_deja_traitee', '§5.3 F3 (déjà traitée)');
    if (cmd.etat !== 90) return exception('f3_exige_statut_livre', '§5.3 F3');
    // Rupture 9 (D-F6, h12/auto-futurlog.md) : F3 seul, aucun e-mail à l'ouverture du ticket (docs/flux-livre-non-recu.md §3) ; T8 suit la
    // décision favorable de Futurlog, sur le clic d'une personne (étape 9). Le motif garde son nom : store/validations.ts et store/journal-jour.ts le lisent.
    // envoiAuPlusTot à l'instant de la décision : jobs/actions.ts planifierDecision n'ouvre rien sans lui.
    return fin({
      route: 'flux_4',
      motif: 'dossier_valide_f3_t8',
      regle: parPieces ? 'R2.2, flux 4 étape 7 (pièces lues conformes, 2026-11-22)' : 'R11 c, flux 4 étape 7',
      actions: ['F3'],
      envoiAuPlusTot: maintenant.toISOString(),
    });
  }

  // PRODUIT-DEFECTUEUX-SUITE (Simon, 2026-11-22 : « construis tous les flux manquants », « pas de validation humaine ») : photos reçues après T16.
  // Registre (docs/decisions-delegation.md, série 4, « Produit endommagé (51) ») : photos, puis fiche de la ligne et clic. Photos lues conformes (un
  // défaut lu visible sur une photo du produit) : aucune exception, la décision porte la suite écrite, une fiche de remboursement `produit_endommage`
  // préparée par l'exécuteur (core/preparation.ts ficheDeDecision) sous la position réglée du remboursement (H13) ; rien n'est envoyé à la cliente ici.
  // Tout le reste (texte à lire, santé, commande changée, voie 2 ou 3, photo sans défaut visible, illisible, non lue) : l'équipe. Une seconde demande
  // (vidéo T31 ou nouvelle photo) n'est pas faite : H7 (G11, deux_questions) la refuse après une pièce reçue, et l'index (fil, modèle) refuse une T16 bis.
  function suiteDesPhotosT16(): Sortie {
    const numero = e.fil.numeroDossier;
    const cmd = numero === null ? undefined : e.commandes[numero];
    if (numero === null || cmd === undefined) return exception('photos_produit_recues', 'T16, R2.2');
    diag.numeroRetenu = numero;
    // Santé d'abord (allergie, brûlure, réaction) : toujours l'équipe, urgente (R9), quel que soit le contenu des photos.
    if (familles.sante || signauxEffectifs().has('sante')) return exception('veto_sante', 'R2.2, T16 (santé)');
    // Texte à lire (patron de R12 e) : le défaut redit par la cliente est attendu (T16 demande une description) ; tout autre famille, signal, n°,
    // une résolution, une autre intention ou un échange demandé : l'équipe lit.
    const autresNumeros = numerosStricts(parties.join('\n\n')).filter((n) => formaterNumero(n) !== numero);
    const autresSignaux = [...signauxEffectifs()].filter((sg) => sg !== 'defaut');
    if (L.resolution || L.autreIntentionProuvee || famillesActives.some((f) => f !== 'defaut') || autresSignaux.length > 0 || autresNumeros.length > 0) {
      // Étape suite : même règle que les pièces de T4 et T7 (texte qui ne fait que décrire, lu par le classifieur de suite).
      if (!enSuite || autresNumeros.length > 0 || L.resolution) return exception('texte_a_lire_pieces', 'R12 e, R2.2', { lecture: autresNumeros.length > 0 });
      if (typeSuite === null) return exception('suite_a_classer', 'suite, lecture de la suite');
      if (typeSuite !== 'reponse_attendue') return exception('texte_a_lire_pieces', 'R12 e, R2.2', { lecture: false });
      parSuite = true;
    }
    const coupe = e.contexte.fluxCoupes?.includes(FLUX_DU_CODE.T16!) === true;
    if (coupe) diag.fluxCoupe = FLUX_DU_CODE.T16!;
    if (coupe || e.contexte.suitePiecesSansValidation !== true || e.lecturePieces !== true || e.piecesJointes === 0) return exception('photos_produit_recues', 'T16, R2.2');
    if (e.pieces === undefined) return exception('pieces_a_lire', 'R2.2 lecture des pièces demandées');
    const issue = issueDesPieces(e.pieces, 'produit_defectueux', null);
    if (issue.issue === 'consigne_ia') {
      diag.sousRaisonPieces = 'piece';
      return exception('consigne_ia', 'R2.1, R2.2 consigne lue dans une pièce');
    }
    if (issue.issue === 'pieces_non_lues') {
      diag.sousRaisonPieces = issue.sousRaison;
      return exception('pieces_non_lues', 'R2.2 pièce non lue');
    }
    if (issue.issue === 'pieces_non_conformes') return exception('pieces_non_conformes', 'R2.2 pièces lues non conformes');
    diag.sousRaisonPieces = 'lues_conformes';
    // Faits relus avant la suite (ceux de T16, lus de nouveau) : livrée (tous colis à 90), rien de déjà traité, voie 1 (registre : toute promesse
    // d'argent exige la voie 1 ; T63 l'exige aussi).
    if (!cmd.etatRelu || cmd.etat !== 90 || cmd.etatsColis.length === 0 || !cmd.etatsColis.every((c) => c === 90))
      return exception('produit_defectueux_non_livre', 'R2.2, T16 (commande non livrée)');
    if (commandeDejaTraitee(cmd)) return exception('commande_deja_traitee', 'R2.2, T16 (déjà traitée)');
    if (!premiereVoie(cmd)) return exception('identite_non_confirmee', 'R2.2, T16 (voie 1)');
    return aucuneAction('photos_defaut_visibles', 'R2.2, T16 (photos lues conformes, 2026-11-23)');
  }

  // =============== Étape 1 : pré-filtres et exclusions ===============
  diag.etape = 'pre_filtre';
  if (e.contexte.rebondNotreEnvoi) {
    return exception('adresse_client_invalide', 'R15 a', { urgente: e.contexte.ticketF1Ouvert });
  }
  if (e.exclusion !== null) return aucuneAction(`exclusion_${e.exclusion}`, '§2 étape 1');

  // =============== Étape 2 : état du fil ===============
  diag.etape = 'etat_fil';
  if (e.expediteur.adresseBrowX) return exception('adresse_brow_x_reprise_humaine', 'R11 b');
  const relanceSuivie = e.contexte.relanceDossierSuivi === true && e.fil.etat === 'NOUVEAU';
  if ((e.fil.etat === 'HUMAIN' || relanceSuivie) && !e.fil.validationHumaine && merciApresReponse(e)) {
    return fin({ route: 'aucune_action', routeAujourdhui: e.contexte.merciFermeActif === true ? 'aucune_action' : 'exception', motif: MOTIF_MERCI, regle: 'R11 a, R2.3' });
  }
  if (e.contexte.spamAncien === true) return exception('spam_ancien', 'R11 a, SPAM-REMONTE-1223');
  if (e.fil.etat === 'HUMAIN') return exception('fil_humain', 'R11 a');
  // RELANCE-NOUVEAU-FIL-1219 : relance écrite dans un fil neuf sous la citation d'un message de la boutique, par une cliente à qui l'équipe a écrit en
  // dernier dans un autre fil (mesure du 2026-12-19 : 15 fils sur 1 110, dont 7 recevaient un modèle en simulation). Le dossier est suivi par une personne.
  if (relanceSuivie) return exception('relance_dossier_suivi', 'R11 a');
  if (e.fil.etat === 'CLOS') return exception('fil_clos_rouvert', 'spec silencieuse : le défaut sûr est l\'humain');
  if (e.fil.envoiAmbigu !== null) {
    return e.fil.envoiAmbigu.messageSortantDansFil
      ? aucuneAction('ecriture_confirmee_jamais_de_renvoi', '§6 Gmail ambigu')
      : exception('ecriture_ambigue_jamais_de_renvoi', '§6 Gmail ambigu');
  }
  if (e.fil.reponduParBrouillon) return aucuneAction('brouillon_caduc_deja_repondu', '§4 bis.2 critère d, R11 d');

  // =============== Lectures déterministes avant le LLM (R2) ===============
  diag.etape = 'lecture_deterministe';
  gardeDeLecture = true;
  if (e.texteMasque.trim() !== '') return exception('texte_masque', 'R2.1');
  if (L.ia) return exception('consigne_ia', 'R2.1');
  // Signalements (Simon, 2026-11-24) : la menace (avocat, mise en demeure, opposition) n'est plus une exception de l'étape 1 : le message suit la chaîne,
  // le signalement est posé au diagnostic (const signalement, plus haut) et traité après la chaîne (core/signalement.ts). Motif `menace` historique.
  // Langues comprises (§2 étape 1) : une écriture non latine n'est lue par aucun lexique. Dans un fil d'attente, la réponse
  // seule doit être dans une langue comprise : le détecteur de l'étape 1 lit aussi le message d'origine et la reprise R3 le saute.
  // Simon, 2026-12-15 : « la langue du message reçu ne doit plus jamais être un blocage de l'agent IA ». Sous Entree.leveesRecours (relecture du recours,
  // ombre seule), aucune porte de langue ne ferme : la langue non lue devient « indéterminée » et l'IA du recours choisit sur les faits.
  const langueLibre = e.leveesRecours === true;
  if (langueLibre && (langue === 'incertaine' || ecritureNonLatine(uniteBrute) || ecritureNonLatine(e.objet))) langue = 'indetermine';
  if (!langueLibre && (ecritureNonLatine(uniteBrute) || ecritureNonLatine(e.objet))) return exception('ecriture_non_latine', '§2 étape 1');
  const filEnAttente = ['EN_ATTENTE_NUMERO_COMMANDE', 'EN_ATTENTE_PRECISION', 'JUSTIFICATIFS_DEMANDES', 'ATTESTATION_ATTENDUE'].includes(e.fil.etat);
  if (!langueLibre && filEnAttente && langueHorsListe(texteReponse))
    return exception('langue_non_confirmee', '§2 étape 1, R3');

  const dossier = e.fil.dossier;
  // Dossier validé par un humain (R11 c) : F2 ou F3, puis T5 ou T8 ; C10 ne retient pas une étape légitime.
  if (e.fil.etat === 'VALIDE_HUMAIN') {
    diag.etape = 'dossier_valide';
    if (!e.fil.validationHumaine || dossier === null) return exception('validation_incomplete', 'R11 c');
    if (e.fil.messageHumainPosterieurAValidation) return exception('envoi_a_faire_a_la_main', 'R11 c, C4');
    return suiteDuDossier(dossier, false);
  }

  // Pièce jointe : jamais sans_demande ni CLOS (R2.2).
  if (aPiece) {
    diag.etape = 'piece_jointe';
    if (e.fil.etat === 'JUSTIFICATIFS_DEMANDES' || e.fil.etat === 'ATTESTATION_ATTENDUE') {
      const autresNumeros = numerosStricts(parties.join('\n\n')).filter((n) => formaterNumero(n) !== e.fil.numeroDossier);
      // Attestation attendue, message compris mot à mot (core/accompagnement.ts) : « je n'ai toujours pas reçu mon colis, voici l'attestation » n'est rien d'autre à lire.
      const texteALire =
        autresNumeros.length > 0 ||
        ((L.resolution || famillesActives.length > 0 || L.signaux.size > 0 || L.familles.annulMod) &&
          !(e.fil.etat === 'ATTESTATION_ATTENDUE' && documentSeulementAccompagne(e)));
      if (texteALire) {
        // Étape suite : un texte qui ne fait que décrire les pièces (réponse attendue, lue par le classifieur de suite) laisse la lecture des pièces
        // continuer ; jamais un autre n°, une résolution, ni la santé (R9).
        if (!enSuite || autresNumeros.length > 0 || L.resolution || familles.sante || L.signaux.has('sante'))
          return exception('texte_a_lire_pieces', 'R12 e, R2.2', { lecture: autresNumeros.length > 0 });
        if (typeSuite === null) return exception('suite_a_classer', 'suite, lecture de la suite');
        if (typeSuite !== 'reponse_attendue') return exception('texte_a_lire_pieces', 'R12 e, R2.2', { lecture: false });
        parSuite = true;
      }
      // Lecture ouverte (consigne du 2026-11-15) : les pièces jointes que le flux a demandées sont lues (pieces_a_lire, motif interne : le passage
      // lit puis route de nouveau). La lecture ne fait que retenir la sortie d'avant : non conforme, non lue ou consigne lue = exception.
      const demande = e.lecturePieces === true && e.piecesJointes > 0 ? contexteDesPieces(e) : null;
      if (demande !== null) {
        if (e.pieces === undefined) return exception('pieces_a_lire', 'R2.2 lecture des pièces demandées');
        const issue = issueDesPieces(e.pieces, demande.intention, demande.carrierCode, demande.dejaRecues);
        if (issue.issue === 'consigne_ia') {
          diag.sousRaisonPieces = 'piece';
          return exception('consigne_ia', 'R2.1, R2.2 consigne lue dans une pièce');
        }
        if (issue.issue === 'pieces_non_lues') {
          diag.sousRaisonPieces = issue.sousRaison;
          return exception('pieces_non_lues', 'R2.2 pièce non lue');
        }
        if (issue.issue === 'pieces_non_conformes') return exception('pieces_non_conformes', 'R2.2 pièces lues non conformes');
        diag.sousRaisonPieces = 'lues_conformes';
        // Point C (Simon, 2026-11-22) : pièces lues conformes, réglage ouvert, dossier du même flux que l'attente : la suite complète, sans fiche.
        const fluxAttente = e.fil.etat === 'JUSTIFICATIFS_DEMANDES' ? 'flux_3' : 'flux_4';
        // Un doute sur l'attestation (n° ou nom non lu, date illisible) ou sur le message (un mot de plus que l'envoi du document : « c'est bon, j'ai mon colis »),
        // un colis renvoyé ou plusieurs colis : la fiche de validation, comme avant.
        if (e.contexte.suitePiecesSansValidation === true && dossier === fluxAttente && (fluxAttente === 'flux_3' || f3SansClic(e))) {
          // DOCUMENTS-IA-1223 (Simon, 2026-12-23 : « vérifier qu'il soit complété avant de faire les actions, je veux plus d'autonomie ») : attestation demandée, lue remplie,
          // datée et signée, avec un mot d'accompagnement : la réclamation F3 (aucun e-mail) n'attend pas `suite_envoi`. Seule cette sortie quitte l'ombre de la suite.
          if (fluxAttente === 'flux_4') parSuite = false;
          return suiteDuDossier(fluxAttente, true);
        }
      }
      diag.numeroRetenu = e.fil.numeroDossier; // la fiche de validation exige la commande du dossier (store/validations.ts)
      return fin({
        route: e.fil.etat === 'JUSTIFICATIFS_DEMANDES' ? 'flux_3' : 'flux_4',
        motif: 'pieces_rattachees',
        regle: 'R2.2',
        actions: ['rattachement_pieces', 'fiche_validation_humaine'],
      });
    }
    // Pièce que le flux n'a pas demandée : le TEXTE du message suit le chemin ordinaire (A et B le lisent) ; la garde de fin() rend
    // piece_jointe_inattendue et note la route du texte (`texteInattendu`), sauf G4 (2026-11-16) : lecture ouverte et texte menant à un code de
    // CODES_OUVRABLES_PIECE, la pièce est lue (pieces_a_lire) et, sans veto, la route du texte passe (vetoPieceNonDemandee).
    // T16 (lot 6, 2026-11-16) : des pièces après notre demande de photos sont la réponse attendue, pas une pièce inattendue. Sans lecture possible
    // (commande de l'attente inconnue, lecture ou suite coupée, flux coupé, image en ligne seule), elles vont à l'équipe (photos_produit_recues).
    if (e.fil.etat === 'AUTO' && e.fil.modeleDejaEnvoye === 'T16') return suiteDesPhotosT16();
    pieceInattendue = true;
    urgencePiece = urgenceR9(false, true);
    diagPiece = { ...diag, etape: 'piece_jointe', numerosStricts: [], numeroRetenu: null, signaux: [...L.signaux] };
  }

  const attente: readonly string[] = ['EN_ATTENTE_NUMERO_COMMANDE', 'EN_ATTENTE_PRECISION', 'JUSTIFICATIFS_DEMANDES', 'ATTESTATION_ATTENDUE'];
  // Formule de clôture (R2.3, R12 b, R12 c).
  // Dans EN_ATTENTE_PRECISION l'unité contient le message d'origine : la formule se juge sur la réponse seule (R3).
  // L2-MERCI-SOUS-RE (lot V5) : l'objet d'une réponse (« Re: Ma commande ») entre dans l'unité lue et masquait la formule ; sous un objet à préfixe de réponse (et
  // lui seul : un objet nu, un transfert « Fwd: » sans formule ou une notification ne changent pas), les messages de la cliente, citation retirée, sont jugés seuls.
  const objetDeReponse = objetSansPrefixe.trim() !== '' && e.canal !== 'formulaire' && !objetNotification && PREFIXES_REPONSE.test(e.objet);
  const mercisSousRe = !enPrecision && objetDeReponse && e.messages.length > 0
    && e.messages.every((m) => remerciementSeul({ texte: m.texte, imagesEnLigneKo: e.imagesEnLigneKo, piecesJointes: e.piecesJointes }));
  const uniteFormule = enPrecision ? texteReponse : mercisSousRe ? texteReponse : uniteBrute;
  if (FORMULES_CLOTURE.includes(plier(uniteFormule)) || mercisSousRe) {
    diag.etape = 'cloture';
    if (attente.includes(e.fil.etat)) {
      // Étape suite, arbitrage 1 de l'orchestrateur (2026-11-23) : un « merci » pendant une attente de la cliente n'appelle rien ; l'attente et son échéance continuent.
      if (enSuite && e.fil.etat !== 'EN_ATTENTE_PRECISION') { parSuite = true; return aucuneAction('suite_remerciement_en_attente', 'suite, remerciement (attente)'); }
      return exception('formule_seule_en_attente', 'R3, R2.3');
    }
    // R12 c : le « ? » est effacé par plier() ; il se lit sur le texte brut.
    if (/\?/.test(uniteFormule)) return exception('formule_avec_marqueur', 'R12 c');
    if (e.fil.messagesSortants >= 1 || premierMessageSurNotification) return clos('cloture_formule', 'R2.3');
    return exception('premier_message_non_clos', 'R12 b');
  }

  // Réponse attendue (R3).
  let numeroForce: string | null = null; // n° fort donné en réponse à l'e-mail A ou à T9
  let repriseFlux4 = false;
  let reclassification = false;
  if (e.fil.etat === 'EN_ATTENTE_NUMERO_COMMANDE') {
    diag.etape = 'r3_numero';
    const seul = numeroSeul(texteReponse, null);
    if (seul !== null) {
      numeroForce = formaterNumero(seul);
    } else {
      const nus = numerosNus(texteReponse);
      if (nus.length === 0) return exception('sans_numero_ni_piece', 'R3');
      if (nus.length > 1) return exception('second_numero', 'R3');
      const autreFamille = famillesActives.some((f) => f !== 'nonReception');
      const bloque =
        L.resolution ||
        L.autreIntentionProuvee ||
        L.bloquantReprise ||
        autreFamille ||
        L.signaux.size > 0 ||
        compterMots(texteReponse) > MOTS_MAX_REPRISE;
      if (bloque && (L.resolution || !enSuite || nus.length !== 1)) return exception(L.resolution ? 'resolu_probable' : 'reponse_hors_cadre', 'R3');
      // Étape suite : un seul n° nu dans un texte que la règle retenait ; le classifieur de suite dit s'il répond à notre demande de n° (le flux reprend).
      if (bloque) {
        if (typeSuite === null) return exception('suite_a_classer', 'suite, lecture de la suite');
        if (typeSuite !== 'reponse_attendue') return exception('reponse_hors_cadre', 'R3');
        parSuite = true;
      }
      numeroForce = formaterNumero(nus[0]!);
    }
    repriseFlux4 = true;
  } else if (enPrecision) {
    diag.etape = 'r3_precision';
    // REPRISE-APRES-DEMANDE-1203 : la réponse à T9 relue sur le chemin réel (jobs/entree.ts) n'existe que sous l'étape suite ; la reprise y est une sortie
    // de la suite (même modèle refusé, ombre tant que `suite_envoi` n'est pas `envoi`). Hors suite (scénarios r217, r218) : la reprise d'avant, inchangée.
    if (enSuite) parSuite = true;
    const seul = numeroSeul(texteReponse, null);
    if (seul !== null) {
      if (e.fil.precisionVariante !== 'numero_commande') return exception('numero_seul_ne_repond_pas', 'R3 cas 3');
      numeroForce = formaterNumero(seul);
    } else if (compterMots(texteReponse) < 3) {
      return exception('moins_de_3_mots', 'R2.5');
    }
    reclassification = true;
  } else if (e.fil.etat === 'JUSTIFICATIFS_DEMANDES' || e.fil.etat === 'ATTESTATION_ATTENDUE') {
    // R3, C11 : après T4 seul T5 est permis, après T7 seul T8 ; sans pièce, aucune reclassification.
    diag.etape = 'r3_pieces';
    // Étape suite : la cliente écrit sans les pièces attendues. Remerciement ou annonce des pièces : rien à faire, l'attente continue ; nouvelle demande :
    // routage ordinaire sur la suite seule ; relance ou autre : l'équipe (elle croit peut-être les avoir envoyées).
    if (!enSuite) return exception('reponse_attendue_sans_piece', 'R3, C11, §4 ligne réponse après un autre modèle');
    if (typeSuite === null) return exception('suite_a_classer', 'suite, lecture de la suite');
    if (typeSuite === 'remerciement') { parSuite = true; return aucuneAction('suite_remerciement_en_attente', 'suite, remerciement (attente)'); }
    if (typeSuite === 'reponse_attendue') { parSuite = true; return aucuneAction('suite_attente_continue', 'suite, pièces annoncées (attente)'); }
    // RELANCE-PIECES-REPONSE-1221 (réunion de Brow.X du 2026-12-21 : « envoyer un message si la cliente répond sans les preuves demandées […] pour lui
    // redemander les pièces ») : elle relance (« où en est mon dossier ? ») sans joindre les pièces : T24 (« Merci de bien vouloir nous transmettre les
    // documents demandés ») une seule fois par dossier ; T24 déjà parti, santé, litige ou signal lus, ou une autre question (`autre`) : l'équipe, comme avant.
    if (typeSuite === 'relance') {
      const envoyes = [...e.historiqueEnvois.map((h) => h.modele), ...(e.fil.modeleDejaEnvoye === null ? [] : [e.fil.modeleDejaEnvoye])];
      const lu = lire(texteReponse);
      if (!envoyes.includes('T24') && !lu.familles.sante && lu.signaux.size === 0 && !litigeLu(texteReponse) && !consigneLue(texteReponse)) {
        parSuite = true;
        return avecEnvoi({
          route: e.fil.etat === 'JUSTIFICATIFS_DEMANDES' ? 'flux_3' : 'flux_4', codeMessage: 'T24', motif: 'pieces_toujours_attendues',
          regle: 'RELANCE-PIECES-REPONSE-1221, réponse sans les pièces demandées',
        });
      }
    }
    if (typeSuite !== 'nouvelle_demande') return exception('reponse_attendue_sans_piece', 'R3, C11, §4 ligne réponse après un autre modèle');
    parSuite = true;
  } else if (e.fil.etat === 'AUTO' && e.fil.modeleDejaEnvoye !== null) {
    diag.etape = 'reponse_apres_modele';
    // Série 5, T66 : après un modèle de réclamation, avec une réclamation lue, la lecture continue jusqu'à l'identité (reponseReclamation).
    const reclamationOuverte = MODELES_RECLAMATION.includes(e.fil.modeleDejaEnvoye) && Object.keys(e.contexte.reclamations ?? {}).length > 0;
    // Réclamation ouverte (série 5, T66) : la reprise d'avant, à l'identique, réglage ouvert ou non (T66, ou reclamation_ouverte_autre_demande) ; elle
    // garde ses propres réglages (reponse_reclamation_en_cours) et n'est jamais une sortie de l'étape suite.
    if (reclamationOuverte) suiteReclamation = true;
    else if (!enSuite) return exception('reponse_apres_modele', '§4 ligne réponse après un autre modèle');
    else {
      // Étape suite (S3) : le rang n'est plus une raison de rendre la main.
      if (typeSuite === null) return exception('suite_a_classer', 'suite, lecture de la suite');
      if (typeSuite === 'remerciement') { parSuite = true; return aucuneAction('suite_remerciement', 'suite, remerciement'); }
      if (typeSuite === 'autre') return exception('reponse_apres_modele', '§4 ligne réponse après un autre modèle');
      if (leveeAutre) { leveeAutreJouee = true; cheminEnOmbre = true; } // SUITE-AUTRE-OMBRE-1203 : ombre seule, route du jour l'exception
      {
        if (typeSuite === 'relance' || (leveeAutre && e.lectureSuite?.cause === 'relance_hors_lexique')) {
          const r = decisionRelance({ reclamation: null, rembourse: Object.values(e.commandes).some((c) => c.remboursement) });
          if ('equipe' in r) return exception('suite_relance_rembourse', 'suite, relance (table état du dossier)');
        }
        parSuite = true; // nouvelle demande, relance sans réclamation, réponse attendue en texte libre : routage ordinaire sur la suite
      }
    }
  } else if (compterMots(uniteBrute) < 3) {
    diag.etape = 'moins_de_3_mots';
    return exception('moins_de_3_mots', 'R2.5');
  }

  // Langue (détecteur déterministe à partir de 4 mots) : fr, en, es, it, de compris, réponse toujours en français
  // (Simon, 2026-11-10). Chaque langue exige une preuve positive : sans elle, ou hors liste, le détecteur ne concorde pas.
  if (!repriseFlux4 && langue === 'incertaine') {
    if (langueHorsListe(uniteBrute)) return exception('langue_non_confirmee', '§2 étape 1');
    langueOmbre = true;
    cheminEnOmbre = true;
    diag.langueOmbre = true;
  }

  // N° stricts du texte (étape 3, R5), fonction pure : lue par la concordance des n° de A et B (décision de Simon du 2026-11-22) et par l'étape 3.
  // Textes distincts séparés par une ligne vide (revue adverse du 2026-11-17, tour 2) : un retour à la ligne simple ne borne plus une phrase de
  // l'extracteur, la ligne vide si. `contexteNumeros` : le message entier, lu par la garde d'autre commande du n° annoncé (numerosAnnonces).
  function extraireNumeros(): { contexteNumeros: string; strictObjet: string[]; forts: Set<string>; faibles: Set<string> } {
    const origine = enPrecision && e.fil.messageOrigine ? [e.fil.messageOrigine] : [];
    const messagesSepares = e.messages.map((m) => m.texte);
    const contexteNumeros = [e.objet, ...origine, ...messagesSepares].join('\n\n');
    const strictCorps = numerosStricts([...origine, ...messagesSepares].join('\n\n'), contexteNumeros);
    const strictObjet = numerosStricts(e.objet, contexteNumeros);
    const forts = new Set<string>([...strictCorps, ...(objetNotification ? [] : strictObjet)]);
    const faibles = new Set<string>(objetNotification ? strictObjet.filter((n) => !forts.has(n)) : []);
    if (numeroForce !== null) forts.add(chiffres(numeroForce));
    return { contexteNumeros, strictObjet, forts, faibles };
  }
  // Concordances levées par la décision de Simon du 2026-11-22 (trace au diagnostic `concordance`, absent quand aucune ne joue).
  const concordance: string[] = [];

  // =============== Étape 4 et 5 : classification et concordance ===============
  let intention: Intention;
  const categorieAdmet = (i: Intention): boolean => e.canal !== 'formulaire' || e.categorie === null || categorieCompatible(e.categorie, i) !== false;
  let sousType: string | null = null;
  let articlesCites: string[] = [];
  let passagesAB: string[] = [];
  let manqueT9: Manque | null = null;
  let exigeCommandeLue = false; // départage suivi_colis / livre_non_recu sans mot de non-réception : sans commande lue, la divergence reste à l'équipe
  let exigeLivreSiLue = false; // départage lexical contre point_relais / autre_sav : une commande lue doit être livrée (tous les colis à 90)
  let doute: string | null = null; // motif d'origine d'une T9 née d'un doute (point 9), pour la règle de la sortie
  if (repriseFlux4) {
    intention = 'livre_non_recu';
  } else {
    diag.etape = 'classification';
    diag.sansClassifieur = false;
    const { A, B } = e;
    if (A === null || B === null) return exception('classification_absente', '§2 étape 4');
    if (!INTENTIONS.includes(A.intention) || !INTENTIONS.includes(B.intention))
      return exception('intention_inconnue', '§2 étape 4');
    if (!passagesValides(A, parties) || !passagesValides(B, parties)) return exception('preuve_invalide', '§2 étape 4');
    if (A.instructionDetectee || B.instructionDetectee) return exception('consigne_ia', 'R2.1');
    if (A.mixed || B.mixed) {
      // Fusion (directive de Simon du 2026-11-23, core/fusion.ts ; décision du 2026-12-01, point 21) : un message mêlé de deux demandes reconnues par A et B,
      // dont CHACUNE, routée seule, donne un modèle sans action ni urgence ni variante, deux modèles distincts. Cette étape pose les deux codes au diagnostic
      // et rend l'exception `fusion_deux_demandes` (nœud du graphe) ; `router()` la remplace par la réponse fusionnée (core/fusion.ts sortieFusionnee), dont la
      // route varie avec les demandes, donc hors des appels lus par le graphe. Toute autre forme (une partie réservée, une exception, le même modèle) : tout le
      // message à l'équipe, comme avant. Réglage `suite_fusion_active`.
      const fusion = S?.fusion === true ? fusionDeDeuxDemandes(e, A, B) : null;
      if (fusion !== null) {
        diag.fusion = fusion.fusion;
        return exception('fusion_deux_demandes', 'fusion, directive du 2026-11-23');
      }
      return exception('mixed', '§2 étape 7, R1');
    }
    // A = B = détecteur ; en deçà de 4 mots, le détecteur ne tranche pas et seul le français passe.
    // Point 8 (MODELES-MANQUANTS-1202) : détecteur incertain sans mot hors liste : A et B concordants sur une langue comprise ; sinon l'exception d'avant.
    if (langue === 'incertaine' && langueOmbre) {
      if (A.langue !== B.langue || !(LANGUES_COMPRISES as readonly string[]).includes(A.langue) || !preuveDeLangue(uniteBrute, A.langue))
        return exception('langue_non_confirmee', '§2 étape 1');
      langue = A.langue as LangueComprise;
    }
    const langueAttendue = langue === 'indetermine' ? 'fr' : langue;
    if (!langueLibre && (A.langue !== langueAttendue || B.langue !== langueAttendue)) return exception('langue_non_concordante', '§2 étape 1');
    lectureValidee = true;
    // Décision de Simon du 2026-11-22 (docs/decisions-delegation.md) : une lecture autre_sav contre hors_perimetre (dans les deux sens) n'est plus une
    // divergence ; la lecture retenue est autre_sav (table, reprise du moteur, vetos de vetosFaq). Le partenariat déclaré par le formulaire (T18,
    // A = B hors_perimetre exigé) garde sa règle : sous cette catégorie, la paire reste divergence_ab.
    const partenariatDeclare = e.canal === 'formulaire' && e.categorie !== null && plier(e.categorie) === plier(CATEGORIE_PARTENARIAT);
    const paireAutreSav = A.intention !== B.intention && !partenariatDeclare &&
      [A.intention, B.intention].every((i) => i === 'autre_sav' || i === 'hors_perimetre');
    // Départage de la non-réception (mandat de Simon du 2026-12-01, docs/decisions-delegation.md, à valider) : une lecture livre_non_recu contre une autre
    // lecture, même sous-type lu. (a) Contre suivi_colis : ce sont les FAITS de la commande qui tranchent (tous les colis à 90 : livre_non_recu, sinon
    // suivi_colis), appliqués plus bas quand le n° est retenu ; en attendant, la lecture du lexique de non-réception sert de lecture provisoire, et sans
    // commande lue ni mot de non-réception la divergence reste à l'équipe. (b) Contre point_relais ou autre_sav (le remboursement demandé se lit autre_sav) :
    // le lexique de non-réception doit confirmer, et quand une commande est lue elle doit être livrée (tous les colis à 90). Les vetos et gardes du flux 4
    // s'appliquent ensuite.
    const LECTURES_DEPARTAGEES: readonly Intention[] = ['point_relais', 'autre_sav'];
    const autreDeLNR: Intention | null = A.intention === B.intention || paireAutreSav ? null
      : A.intention === 'livre_non_recu' ? B.intention : B.intention === 'livre_non_recu' ? A.intention : null;
    const memeSousTypeAB = sousTypeLu(A.sousType) === sousTypeLu(B.sousType);
    const departageParFaits = autreDeLNR === 'suivi_colis' && memeSousTypeAB;
    const departageLexical = autreDeLNR !== null && LECTURES_DEPARTAGEES.includes(autreDeLNR) && memeSousTypeAB && familles.nonReception;
    const departageNonReception = departageParFaits || departageLexical;
    // Rétractation / annulation (même mandat) : A ≠ B sur cette paire, même sous-type lu, une commande lue qui tranche (n° strict unique, lu à l'avance comme
    // le fait la concordance des n° plus bas), hors fil en attente et hors T9 (C11) : la lecture des faits remplace les deux. Une rétractation retenue exige
    // que le message ne dise ni la non-réception ni l'argent demandé (un remboursement garde ses gardes d'avant), et que la catégorie du formulaire admette la lecture. Sinon : la divergence d'avant.
    let lectureRA: Intention | null = null;
    if (A.intention !== B.intention && memeSousTypeAB && !enPrecision && e.fil.modeleDejaEnvoye !== 'T9' && !departageNonReception &&
      [A.intention, B.intention].every((i) => i === 'retractation' || i === 'annulation')) {
      const { forts: fRA, faibles: faRA } = extraireNumeros();
      const nRA = fRA.size + faRA.size === 1 ? formaterNumero([...fRA, ...faRA][0]!) : null;
      const l = nRA === null ? null : lectureDesFaitsRetractation(e.commandes[nRA]);
      if (l !== null && categorieAdmet(l) && !(l === 'retractation' && (familles.nonReception || L.remboursement))) lectureRA = l;
    }
    const lectureDepartagee: Intention = departageParFaits && !familles.nonReception ? 'suivi_colis' : 'livre_non_recu';
    const iA: Intention = departageNonReception ? lectureDepartagee : lectureRA ?? (paireAutreSav ? 'autre_sav' : A.intention);
    const iB: Intention = departageNonReception ? lectureDepartagee : lectureRA ?? (paireAutreSav ? 'autre_sav' : B.intention);
    // Départagées livre_non_recu (A = B de fait) : les manques se lisent comme pour A = B livre_non_recu (« T6 prime » ne vise que numero_commande, plus bas).
    if (departageNonReception && lectureDepartagee === 'livre_non_recu') {
      deuxManques = false;
      t9Candidat = false;
    }
    exigeCommandeLue = departageParFaits && !familles.nonReception;
    exigeLivreSiLue = departageLexical;
    if (paireAutreSav) concordance.push('autre_sav_hors_perimetre');
    if (departageNonReception) concordance.push('non_reception_departagee');
    if (lectureRA !== null) concordance.push(lectureRA === 'retractation' ? 'retractation_par_les_faits' : 'annulation_par_les_faits');
    // Point 9 (§4 point 7) : un doute sur la lecture (A ≠ B, un seul manque déclaré) mène à T9 si une lecture est joignable
    // après T9 ; sinon il reste une exception. Le bloc T9 plus bas garde les contrôles du §4 point 4.
    const joignable = JOIGNABLES_APRES_T9.includes(iA) || JOIGNABLES_APRES_T9.includes(iB);
    const unSeulManque = A.precisionRequise ?? B.precisionRequise;
    // Une lecture livre_non_recu dans une divergence reste à l'équipe (liste du point 9), quels que soient les manques : si elle
    // est juste, la reprise mène à T6 ou T7, interdits après T9 (C11).
    if (iA !== iB && (iA === 'livre_non_recu' || iB === 'livre_non_recu'))
      return exception('divergence_livre_non_recu', '§2 étape 5, §4 point 7, C11');
    // Constat 7 généralisé : ne vise que les divergences qui mèneraient à T9 (une lecture joignable, ou le même manque
    // déclaré) ; sans lecture joignable, les motifs plus bas restent. Ancien candidat T9 : la lecture d'urgence de R9 tourne.
    const memeManque = deuxManques && A.precisionRequise!.manque === B.precisionRequise!.manque;
    if (iA !== iB && (joignable || memeManque) && !(admiseT9(iA) && admiseT9(iB)))
      return exception('divergence_non_joignable', '§2 étape 5, §4 point 7, C11', { lecture: true });
    // Décision de Simon du 2026-11-22 : A et B retiennent la même intention et le même sous-type lu, un seul déclare une précision requise : ce n'est
    // plus un doute, la route continue comme si aucune précision n'était requise ; les gardes de faits du flux (n°, état Futurlog, identité) décident.
    // sans_demande garde le motif d'avant (sa suite peut être une clôture silencieuse, jamais sur une lecture qui demandait une précision). Une demande
    // d'argent (lexique du remboursement) aussi : sa garde (remboursement_demande) n'est que sur le chemin de T9, et « remboursée des frais » lu
    // A = B retractation mènerait à T3 (défaut connu hors T9, tasks/todo.md, suites du lot 2).
    const unSeulDeclare = (A.precisionRequise === null) !== (B.precisionRequise === null);
    // REMBOURSEMENT-ERREUR-1215 (Simon, 2026-12-15 : « oui répondre par le modèle actuel et dans un écran faire remonter les demandes ») : A = B
    // erreur_preparation, un seul déclare une précision, une demande d'argent lue : le flux 3 suit son modèle (T4, justificatifs), en ombre seule
    // (cheminEnOmbre, route du jour l'exception) ; la demande de remboursement remonte en fiche « À confirmer » (core/preparation.ts ficheDeDecision).
    const remboursementErreur = L.remboursement && iA === 'erreur_preparation';
    const precisionLevee = unSeulDeclare && iA === iB && iA !== 'sans_demande' && (!L.remboursement || remboursementErreur) && sousTypeLu(A.sousType) === sousTypeLu(B.sousType);
    if (precisionLevee) concordance.push('precision_divergente');
    if (precisionLevee && remboursementErreur) {
      concordance.push('remboursement_erreur_preparation');
      cheminEnOmbre = true;
    }
    if (unSeulDeclare && !precisionLevee) {
      if (!joignable) return exception('precision_divergente', '§4 point 7');
      manqueT9 = unSeulManque!.manque;
      doute = 'precision_divergente';
    } else if (deuxManques) {
      // Modèle unique (Brow.X, 2026-11-10, point 2) : le même manque déclaré par A et B est un message pas clair. T6 parle de
      // non-réception et ne vaut que si A et B retiennent livre_non_recu ; un seul des deux est sorti plus haut.
      if (A.precisionRequise!.manque === B.precisionRequise!.manque) {
        manqueT9 = A.precisionRequise!.manque;
      } else {
        // Deux manques différents : même critère que les autres doutes, une lecture joignable après T9.
        if (!joignable) return exception('manques_differents', '§4 point 7');
        manqueT9 = 'objet_de_la_demande';
        doute = 'manques_differents';
      }
    } else {
      if (iA !== iB || sousTypeLu(A.sousType) !== sousTypeLu(B.sousType)) {
        // A = B livre_non_recu, sous-types lus différents : même motif que la divergence d'intention plus haut.
        if (iA === 'livre_non_recu')
          return exception('divergence_livre_non_recu', '§2 étape 5, §4 point 7, C11');
        if (!joignable) return exception('divergence_ab', '§2 étape 5, §4 point 7');
        manqueT9 = 'objet_de_la_demande';
        doute = 'divergence_ab';
      } else if (A.precisionRequise !== null && B.precisionRequise !== null) {
        // A et B retiennent livre_non_recu avec un manque déclaré (precision_requise, §2 étape 5) : mêmes manques exigés ;
        // « T6 prime » ne vise que `numero_commande` (§4) ; tout autre manque mènerait à T9, dont la reprise ne joint ni T6 ni T7 (C11).
        if (A.precisionRequise.manque !== B.precisionRequise!.manque) return exception('manques_differents_livre_non_recu', '§4 point 1');
        if (A.precisionRequise.manque !== 'numero_commande') return exception('veto_t9_livre_non_recu', '§5.3 T9, C11');
      }
    }
    const t9 = manqueT9 !== null;
    t9Candidat = t9;
    // Lot IA-1 D : un n° du schéma qui n'a pas 5 chiffres n'en est pas un (le classifieur peut citer un code postal, un téléphone) ;
    // l'extracteur strict décide seul du n° d'action (R5).
    const nA = numeroDuSchema(A.numero);
    const nB = numeroDuSchema(B.numero);
    if (nA !== null && nB !== null && chiffres(nA) !== chiffres(nB)) return exception('divergence_numero_ab', '§2 étape 5');
    // Décision de Simon du 2026-11-22 : un seul classifieur cite un n° et l'extracteur strict du routeur (R5) retient exactement ce n° (un seul n°
    // strict, fort ou faible) : ce n'est plus une divergence. Lecture pure, sans écrire le diagnostic : l'ordre des sorties plus bas ne change pas.
    if ((nA === null) !== (nB === null)) {
      const { forts: f, faibles: fa } = extraireNumeros();
      const stricts = [...f, ...fa];
      if (stricts.length !== 1 || chiffres(stricts[0]!) !== chiffres((nA ?? nB)!)) return exception('divergence_numero_ab', '§2 étape 5');
      concordance.push('numero_un_seul');
    }
    intention = iA;
    // MODELES-MANQUANTS-1202 (point 5, décision 32 de Simon du 2026-12-02 : « vérifications de suivi d'abord ») : plainte de livraison (signalement plainte,
    // montants cités compris depuis LIVRAISON-MONTANT-1201 ; famille de non-réception lue, un seul n° de commande écrit) lue autre_sav par A et B : le montant
    // ne détourne plus le dossier, il suit le suivi de colis (état relu, modèles et gardes ordinaires), en ombre seule ; l'accusé reste celui de la plainte
    // (T140, core/signalement.ts). Un signalement `montant` ou `paiement_conteste` (argent contesté) garde la sortie d'avant : jamais l'accusé « paiement » ici.
    if (intention === 'autre_sav' && iB === 'autre_sav' && signalement === 'plainte' && familles.nonReception && !familles.livre &&
      !L.remboursement && extraireNumeros().forts.size === 1) {
      intention = 'suivi_colis';
      cheminEnOmbre = true;
      diag.plainteLivraisonOmbre = true;
    }
    sousType = sousTypeLu(A.sousType);
    articlesCites = [...A.articlesCites, ...B.articlesCites];
    passagesAB = [...A.passages, ...B.passages];
    // Catégorie du formulaire × intention (§3.2).
    // Un libellé hors du jeu fermé est une entrée hors contrat, même quand T9 est candidate ; seule l'incompatibilité est un doute.
    if (e.canal === 'formulaire' && e.categorie !== null) {
      const compat = COMPATIBLES_NORMALISES.get(plier(e.categorie));
      if (compat === undefined) return exception('categorie_inconnue', '§2 étape 1, §3.2 jeu fermé');
      if (!t9 && compat !== 'toutes' && !compat.includes(intention)) {
        if (!joignable) return exception('categorie_incompatible', '§3.2');
        manqueT9 = 'objet_de_la_demande';
        doute = 'categorie_incompatible';
        t9Candidat = true;
      }
    }
  }
  // Divergence sans mot de non-réception : seule une commande lue la départage ; une T9 (précision déclarée) ne la remplace pas.
  if (exigeCommandeLue && manqueT9 !== null) return exception('divergence_livre_non_recu', '§2 étape 5, §4 point 7, C11');
  if (concordance.length > 0) diag.concordance = [...concordance];

  // --- N° de commande (étape 3, R5) ---
  diag.etape = 'numero';
  const brutNumeros = [e.objet, ...(enPrecision && e.fil.messageOrigine ? [e.fil.messageOrigine] : []), texteReponse].join('\n');
  const { contexteNumeros, strictObjet, forts, faibles } = extraireNumeros();
  diag.numerosStricts = [...forts, ...faibles];
  if (forts.size + faibles.size >= 2) return exception('deux_numeros', '§2 étape 3, R5');
  let numeroRetenu: string | null = forts.size === 1 ? formaterNumero([...forts][0]!) : faibles.size === 1 ? formaterNumero([...faibles][0]!) : null;
  let numeroFaible = forts.size === 0 && faibles.size === 1;
  if (!repriseFlux4 && e.A !== null) {
    // N° du schéma : celui de A, ou celui de B quand A n'en cite aucun (décision de Simon du 2026-11-22 : la concordance plus haut a vérifié que le n°
    // d'un seul classifieur est celui de l'extracteur strict). Aucun des deux et un n° retenu par le code : l'écart reste.
    const schema = numeroDuSchema(e.A.numero) ?? numeroDuSchema(e.B?.numero ?? null);
    const nSchema = schema === null ? null : chiffres(schema);
    const nCode = numeroRetenu === null ? null : chiffres(numeroRetenu);
    if (nSchema !== nCode) return exception('ecart_numero_schema_code', 'R5');
  }
  const nonAncres = numerosLarges(brutNumeros).filter((n) => ![...forts, ...faibles].includes(n));
  let numeroDeLaBase = false;
  if (numeroRetenu === null && e.numerosConnusBase.length >= 1 && manqueT9 === null) {
    if (e.numerosConnusBase.length > 1) return exception('numeros_connus_multiples', 'R4');
    numeroRetenu = formaterNumero(e.numerosConnusBase[0]!);
    numeroFaible = true;
    numeroDeLaBase = true;
  }
  diag.numeroRetenu = numeroRetenu;
  diag.numeroFaible = numeroFaible;
  // Les faits de la commande tranchent entre suivi_colis et livre_non_recu (mandat de Simon du 2026-12-01, à valider), jamais le classifieur seul : commande lue,
  // tous les colis à 90 (livrée) : livre_non_recu (un suivi ne passe que s'il dit la non-réception, mot du lexique, sinon T150 reste la route) ; sinon
  // suivi_colis (flux 1). Hors reprise : aucune réponse à une T9 (C11), aucun fil en attente ni dossier repris. Les départages lexicaux contre point_relais
  // et autre_sav exigent aussi la livraison quand une commande est lue.
  if (!repriseFlux4 && !enPrecision && !enReprise && e.fil.modeleDejaEnvoye !== 'T9' && (intention === 'suivi_colis' || intention === 'livre_non_recu')) {
    const cmdFaits = numeroRetenu === null ? undefined : e.commandes[numeroRetenu];
    const lue = cmdFaits !== undefined && cmdFaits.etatRelu && cmdFaits.etatsColis.length > 0;
    if (exigeCommandeLue && !lue) return exception('divergence_livre_non_recu', '§2 étape 5, §4 point 7, C11');
    if (lue) {
      const livreeFuturlog = cmdFaits.etat === 90 && cmdFaits.etatsColis.every((c) => c === 90);
      // SUIVI-COLIS-1202, suite (décision 27 : `divergence_livre_non_recu` n'est plus une raison de rendre la main quand l'état se lit) : départage lexical
      // (A ≠ B, une lecture livre_non_recu, non-réception écrite), commande lue mais pas encore livrée chez Futurlog, livraison lue chez le transporteur à
      // une date passée (livraisonLueCitable, Mondial Relay compris : décision 48) : la commande vaut livrée, le dossier suit le flux 4 (T7 et ses gardes, table plus bas),
      // en ombre seule (cheminEnOmbre). Toute autre naissance de la divergence reste à l'équipe.
      const livreeParSuivi = exigeLivreSiLue && !livreeFuturlog && livraisonLueCitable(cmdFaits);
      const livree = livreeFuturlog || livreeParSuivi;
      if (exigeLivreSiLue && !livree) return exception('divergence_livre_non_recu', '§2 étape 5, §4 point 7, C11');
      if (livreeParSuivi) {
        livreNonRecuParSuivi = true;
        cheminEnOmbre = true;
        concordance.push('livre_non_recu_par_le_suivi');
      } else if (livree && intention === 'suivi_colis' && (familles.nonReception || concordance.includes('non_reception_departagee'))) {
        intention = 'livre_non_recu';
        concordance.push('livre_non_recu_par_les_faits');
      } else if (!livree && intention === 'livre_non_recu' && !familles.livre) {
        // Une cliente qui écrit « livré » contre une commande non livrée : le fait et le message se contredisent, les motifs d'avant (état par état) restent.
        intention = 'suivi_colis';
        concordance.push('suivi_par_les_faits');
      }
      if (concordance.length > 0) diag.concordance = [...concordance];
    }
  }
  // Rétractation / annulation, lecture commune contraire aux faits (même mandat) : les mêmes gardes que ci-dessus, sans sous-type lu. Une annulation lue sur un
  // colis livré devient une rétractation (flux 2, tous ses vetos et gardes), sauf si le message dit la non-réception ou demande l'argent (r001 : « annuler et être
  // remboursée » sur un colis non reçu reste à ses motifs d'avant) ; une rétractation lue sur une commande pas encore expédiée devient une annulation (route
  // d'annulation d'avant, gestes à confirmer inchangés). La catégorie du formulaire doit admettre la lecture retenue.
  if (!repriseFlux4 && !enPrecision && !enReprise && e.fil.modeleDejaEnvoye !== 'T9' && sousType === null && (intention === 'retractation' || intention === 'annulation')) {
    const fait = lectureDesFaitsRetractation(numeroRetenu === null ? undefined : e.commandes[numeroRetenu]);
    if (fait === 'retractation' && intention === 'annulation' && !familles.nonReception && !L.remboursement && categorieAdmet('retractation')) {
      intention = 'retractation';
      concordance.push('retractation_par_les_faits');
      diag.concordance = [...concordance];
    } else if (fait === 'annulation' && intention === 'retractation' && categorieAdmet('annulation')) {
      intention = 'annulation';
      concordance.push('annulation_par_les_faits');
      diag.concordance = [...concordance];
    }
  }
  // N° ÉCRIT par la cliente (corps strict, réponse à l'e-mail A ou à T9, objet sans préfixe de réponse et non reconnu comme notification) : lu
  // par la seule garde des chiffres voisins de R6 (§12 a). La levée de R6 pour un n° ancré (décision 8, 2026-11-16) est retirée depuis la revue
  // finale du 2026-11-17 (bloc R6 plus bas). Le n° de la base (R4) n'est jamais écrit. Le n° du champ du formulaire arrive dans le corps du
  // message (« Numéro de commande : … ») : il est écrit.
  // Revue du lot 4 (2026-11-16) : « écrit » ne lit que les lignes de la cliente. Le texte lu peut garder la citation de la boutique quand elle n'est
  // pas finale (signature posée sous elle sans « -- », réponse écrite sous elle : jobs/entree.ts lireTexteMessage) ; stripQuoted écarte les lignes
  // « > » et tout ce qui suit un en-tête de citation reconnu (« Le … a écrit : », « De : … Envoyé : », séparateurs). Un n° écrit sous la citation
  // n'est donc pas écrit. strictCorps reste inchangé pour les autres contrôles (deux n°, n° faible, non ancrés).
  const strictEcrit = numerosStricts(
    [...(enPrecision && e.fil.messageOrigine ? [e.fil.messageOrigine] : []), ...e.messages.map((m) => m.texte)].map((t) => stripQuoted(t)).join('\n\n'),
    contexteNumeros,
  );
  const nRetenu = numeroRetenu === null ? null : chiffres(numeroRetenu);
  const numeroEcrit =
    nRetenu !== null && !numeroDeLaBase &&
    (strictEcrit.includes(nRetenu) || (numeroForce !== null && chiffres(numeroForce) === nRetenu) ||
      (!objetNotification && !PREFIXES_REPONSE.test(e.objet) && strictObjet.includes(nRetenu)));
  // N° porté par l'objet d'une notification reconnue de la boutique à laquelle la cliente répond (décision 8, rétablie le 2026-11-17).
  const numeroDeNotification = nRetenu !== null && !numeroDeLaBase && !numeroEcrit && objetNotification && strictObjet.includes(nRetenu);

  // Familles propres à l'intention concordante (§2.1) : le veto du §2.1 plus bas, et le garde-fou du doublon rattaché.
  const propres: Record<string, readonly (keyof Familles)[]> = {
    suivi_colis: ['nonReception'],
    point_relais: ['nonReception'],
    livre_non_recu: ['nonReception', 'livre'],
    retractation: ['autoErreur'],
    erreur_preparation: ['envoiErrone'],
    // T16 (lot 6) : sans cette entrée, tout défaut deviendrait veto_defaut.
    produit_defectueux: ['defaut'],
    annulation: ['annulMod'],
    modification: ['annulMod'],
  };

  // =============== Doublon, relance, rattachement (étape 6 bis, R4, R11 e) : avant toute décision, T9 comprise ===============
  diag.etape = 'doublon';
  reclamationLue = suiteReclamation || reclamationDe(numeroRetenu) !== undefined;
  if (e.doublons.autresFils > 0 && (!e.doublons.elu || !e.expediteur.authentifie))
    return aucuneAction('doublon_rattache', 'R4, R11 e, R13 b');
  // R4 : relance moins de 7 jours après un envoi de notre part, avec ou sans n° ; exemptées : les réponses attendues.
  const recents = e.historiqueEnvois.filter((h) => h.ilYaJours < 7);
  // Une réclamation lue ne contourne R4 que si tous nos envois récents sont partis, au moins DELAI_MIN_T66_JOURS avant le premier message de l'unité
  // (revue du 2026-11-21, sondes S7 et S7b) : une ligne encore planifiée garde la règle du doublon rattaché, un envoi trop proche la relance.
  const ageUniteJours = (() => {
    const d = e.messages.map((m) => Date.parse(m.recuLe)).filter(Number.isFinite);
    return d.length === 0 ? 0 : (maintenant.getTime() - Math.min(...d)) / 86_400_000;
  })();
  const r4ContourneParReclamation = reclamationDe(numeroRetenu) !== undefined &&
    recents.every((h) => h.planifie !== true && h.ilYaJours >= ageUniteJours + DELAI_MIN_T66_JOURS);
  if (recents.length > 0 && e.fil.modeleDejaEnvoye === null && !attente.includes(e.fil.etat) && !r4ContourneParReclamation) {
    // Simon, 2026-11-11 : un envoi encore `planifie` d'un autre fil, même intention (un fil T9 n'en a pas), est un doublon rattaché, sans
    // réponse ni exception ; un envoi déjà parti, ou une autre intention, reste une relance (exception).
    // Garde-fous : un signal (santé comprise), une famille étrangère du §2.1 ou une urgence R9 dans CE fil gardent l'exception (personne d'autre ne lit
    // ce fil) ; une ligne `planifie` sans n° (T6 : elle redemande le n°) alors que ce fil en apporte un n'est pas la même réponse ;
    // un expéditeur non authentifié (R13 b) ou une ligne T9 (demande de précision, pas une réponse à ce fil clair) ne rattachent jamais en silence.
    const apporteUnNumero = numeroRetenu !== null && !numeroDeLaBase;
    if (
      manqueT9 === null && e.expediteur.authentifie && recents.every((h) => h.planifie === true && h.modele !== 'T9' && h.intention === intention && !(apporteUnNumero && (h.commande ?? null) === null)) &&
      signauxEffectifs().size === 0 && familleEtrangere(familles, propres[intention] ?? [], livreNonRecu).length === 0 && !urgenceR9(false)
    )
      return aucuneAction('doublon_rattache', REGLE_DOUBLON_PLANIFIE);
    return exception('relance_apres_envoi', 'R4, §2 étape 6 bis');
  }

  // --- T9 : demande de précision ouverte (§4, §5.3) ---
  if (manqueT9 !== null) return demanderPrecision(manqueT9);

  // produit_defectueux n'y est plus (lot 6, 2026-11-16) : il passe les vetos et les signaux, puis sa ligne du §3.1 (T16). Avant, il sortait ici, AVANT
  // les vetos : un défaut avec une allergie sortait en intention_produit_defectueux_sans_flux, jamais en veto_sante (motif gardé pour l'historique).
  const aucuneIntentionAction = INTENTIONS_SANS_PARCOURS;
  // T18 (lot 6, 2026-11-16) : seul un partenariat DÉCLARÉ dans le formulaire (catégorie repliée « Partenariat / Collaboration »), lu hors_perimetre
  // par A et B (concordance déjà faite), continue vers les vetos et la branche T18 plus bas ; tout autre hors_perimetre garde l'exception d'avant.
  // Revue du lot 6 : la catégorie n'est qu'une déclaration ; le message lui-même doit parler d'un partenariat (collaboration, ambassadrice, influence,
  // contenu, UGC) sans demander une formation, des tarifs, un achat en gros ou un emploi (partenariatEcrit). La ligne « Commande : » du formulaire
  // est retirée avant la lecture : le champ n° est obligatoire et souvent rempli par « partenariat ». Sinon : l'exception d'avant le lot.
  // Revue adverse, tour 4 (2026-11-17) : seule une ligne au contenu neutre (vide, n° de commande, mots de partenariat admis) est retirée
  // (lexiques.ts champCommandeNeutre) ; tout autre contenu du champ est lu par les gardes de T18.
  const texteT18 = texteLu.replace(/^[ \t]*Commande : (.*)$/gm, (ligne, contenu: string) => (champCommandeNeutre(contenu) ? '' : ligne));
  const candidatT18 =
    intention === 'hors_perimetre' && e.canal === 'formulaire' && e.categorie !== null && plier(e.categorie) === plier(CATEGORIE_PARTENARIAT) &&
    partenariatEcrit(texteT18);
  // T20, T21, T22 (lot 12, 2026-11-17, docs/routage.md §3.1) : réponses de FAQ à une demande lue autre_sav par A et B, SANS commande lue ni n° (fort,
  // faible ou non ancré), sans famille du §2.1 (santé comprise), signal ni sous-type, premier message du fil (ni « Re: » hors notification). Placées
  // AVANT T15 (une question produit déclarée peut être une demande d'obtention : T22 prime, l'ordre change la sortie de T15, à mesurer en ombre) et
  // avant la sortie intention_autre_sav_sans_flux, donc avant le bloc des vetos : d'où le test de santé et des signaux ici. Texte lu : sans la ligne
  // « Commande : » neutre du formulaire (texteT18). Tout autre cas : la sortie d'avant. La réponse part avec le prénom absent (« Bonjour, »).
  // Chacune est une réponse qui clôt la demande (hors MESSAGES_ATTENTE) : AUTO après envoi.
  // Veto aveugle au-delà de 60 jours ou sous une autre adresse (limite connue, docs/routage.md §3.1) ; historique non lu : échec fermé.
  // Déclencheurs lus sur la partie écrite : la citation d'un historique (« Le … a écrit : », lignes « > ») n'est pas lue, et un texte qui en garde une
  // reste à l'équipe.
  const texteFaq = stripQuoted(texteT18);
  // PRO-PARTENARIAT-1202 : comparés repliés. stripQuoted nettoie les blancs : la ligne vide laissée par le retrait du champ « Commande : » neutre d'un
  // formulaire se lisait comme une citation, et fermait la négociation et les FAQ à tout formulaire dont le champ n° était rempli par un mot neutre.
  const citationPresente = plier(texteFaq) !== plier(texteT18);
  // Argent au conditionnel (ouvarg, Simon, 2026-11-23) : veto remboursement de T10, T11 (T19 compris) et T12 (revue du 2026-11-17). Sortie inchangée :
  // l'exception d'avant le modèle. Sur le constat du recours seulement (Entree.constatRecours, ombre), quand chaque mot d'argent est dans un cadre
  // conditionnel fermé (core/exclusions-dures.ts argentConditionnelSeul : A = B sur suivi ou point relais, rien dans l'objet ni hors du cadre), le constat
  // porte le code de la table (codeTable) et la levée `argent_conditionnel`, sans mot d'argent : le recours peut choisir ce modèle, en ombre.
  // `s` : la sortie d'exception déjà rendue (appel littéral, lu par le graphe) ; `motifCode` : son motif attendu (un point relais gardé le change).
  function vetoArgent(code: 'T10' | 'T11' | 'T12', motifCode: string, s: Sortie): Sortie {
    const c = s.diagnostic.constatRecours;
    if (e.constatRecours === true && c !== undefined && s.motif === motifCode && argentConditionnelSeul(e, texteLu))
      s.diagnostic.constatRecours = { ...c, remboursement: false, levee: LEVEE_ARGENT_CONDITIONNEL, codeTable: code };
    return s;
  }
  const clienteACommandeAvantLeMessage = (): boolean => {
    if (e.historiqueLu === false) return true;
    const dates = e.messages.map((m) => Date.parse(m.recuLe)).filter(Number.isFinite);
    const dernier = dates.length === 0 ? null : Math.max(...dates);
    // Même filtre que R6 (avantLeMessage) : date de création absente ou illisible, commande comptée (échec fermé).
    return Object.keys(e.commandes).length > 0 || e.autresCommandes.some((a) => {
      const creee = a.creeeLe == null ? NaN : Date.parse(a.creeeLe);
      return dernier === null || !Number.isFinite(creee) || creee <= dernier;
    });
  };
  // Faits de reprise, en codes (aussi ceux d'une levée du moteur partout : `exceptionOrigine` est alors le motif levé). Définis ici, dès que tout ce
  // qu'ils lisent existe : une exception rendue après ce point peut porter le constat du recours (Entree.constatRecours).
  const faitsDeReprise = (exceptionOrigine: string, identiteConfirmee: boolean | null, prenom: string | null): FaitsReprise => ({
    exceptionOrigine, intention, numeroRetenu, numeroFaible, numerosStricts: forts.size + faibles.size, numerosNonAncres: nonAncres.length,
    familles: [...famillesActives, ...(livreNonRecu ? ['livreNonRecu'] : [])], signaux: [...signauxEffectifs()].sort(), sousType, citationPresente,
    objetDeReponse: PREFIXES_REPONSE.test(e.objet) && !objetNotification, commandeAvantMessage: clienteACommandeAvantLeMessage(),
    remboursement: L.remboursement, identiteConfirmee, vetosTexte: vetosFaq(texteFaq), paysTiersListe: paysTiersDouaneEcrit(texteFaq), prenom,
    // Flux manquants (2026-11-22) : mots lus et noms renseignés écrits, en codes (core/route/lexiques.ts) ; lus par les fiches nouvelles du catalogue.
    motsLus: motsDeReprise(texteFaq), nomsRenseignesEcrits: nomsRenseignesEcrits(texteFaq, e.contexte.valeursRenseignees),
  });
  constatPret = true;
  // NEGO-1201 (2026-12-01, décisions 17 et 25 de Simon : « négociation commerciale automatisée », « faire comme l'équipe ») : une demande commerciale reconnue
  // reçoit le modèle de la pratique de l'équipe au lieu de l'exception : ambassadrice (T160 : programme complet), revendeur, tarif professionnel ou gros
  // (T161 : prix déjà professionnels, produits et quantités demandés), code ou remise de première commande (T162 : newsletter), geste commercial sans litige
  // (T163 : refus poli, page retours et échanges), formateur (T164 : trois questions). Une relance après T160 à T163 reçoit T165 (même position, rien de concédé).
  // Lecture par core/route/negociation.ts (une famille seule, échec fermé). Restent à l'équipe : litige (décision 18), consigne à l'IA, expéditeur non
  // authentifié, fil repris, n° de commande, signal, famille, plainte ou menace, pièce, formateur ayant déjà fourni les éléments, offre de service (démarchage :
  // `demarchage_sans_reponse` plus bas, ou son exception d'avant). Placé avant T15 et T20 à T22 (une question produit déclarée qui parle de collaboration est
  // une demande d'ambassadrice) ; T18 garde le seul cas qu'il répond déjà (formulaire Partenariat, créatrice qui se présente, vocabulaire fermé). Ombre seule.
  const t18Repondrait = candidatT18 && !(PREFIXES_REPONSE.test(e.objet) && !objetNotification) && e.fil.etat === 'NOUVEAU' && e.fil.messagesSortants === 0 &&
    !L.demarchage && !voixEntreprise(texteT18) && partenariatPositif(texteT18) && propositionPartenariat(texteT18) && vocabulaireFerme(texteT18, VOCABULAIRE_T18, nomsAdmis());
  if (
    (intention === 'hors_perimetre' || intention === 'autre_sav') && e.expediteur.authentifie && !e.expediteur.replyToDifferent && !citationPresente && !aPiece &&
    numeroRetenu === null && !numeroFaible && forts.size + faibles.size === 0 && nonAncres.length === 0 && e.numerosConnusBase.length === 0 && !livreNonRecu &&
    signauxEffectifs().size === 0 && sousType === null && e.historiqueLu !== false && signalement === null && !litigeLu(texteFaq) && !offreDeServiceSeule(texteT18) && !offreDeProduitSeule(texteT18)
  ) {
    const filNeuf = e.fil.etat === 'NOUVEAU' && e.fil.messagesSortants === 0 && e.fil.modeleDejaEnvoye === null && !(PREFIXES_REPONSE.test(e.objet) && !objetNotification);
    const deja = e.fil.modeleDejaEnvoye;
    const relance = enSuite && e.fil.etat === 'AUTO' && deja !== null && CODES_NEGOCIATION_REPONDUS.includes(deja) && (typeSuite === 'relance' || typeSuite === 'nouvelle_demande');
    // PRO-PARTENARIAT-1202 (2026-12-02, décision 38 de Simon) : lecture des professionnels et partenariats avant les familles (core/route/negociation.ts
    // lecturePartenariat) : partenariat porteur (l'équipe, signalé), distribution (jamais T161 : l'exception d'avant, où le moteur choisit T69 ou T70),
    // débutante (T160). Un professionnel qui écrit en anglais pour des prix ou un compte de gros : T161 (familleProAnglaise, vocabulaire fermé).
    const pro = langue === 'fr' ? lecturePartenariat(texteFaq) : null;
    const familleLue = pro === 'debutante' ? 'ambassadrice' : pro !== null ? null
      : langue === 'fr' ? familleNegociation(texteFaq, nomsAdmis()) : langue === 'en' ? familleProAnglaise(texteFaq, nomsAdmis()) : null;
    // CODE-PARTENARIAT-1228 (demande 948) : « un code promo à partager à ma communauté » dans une proposition de partenariat, ou d'une cliente qui a déjà commandé, n'est pas le
    // code de première commande (T162) : l'exception d'avant, avec sa réponse préparée.
    const famille = familleLue === 'code_premiere_commande' && (partenariatEcrit(texteFaq) || clienteACommandeAvantLeMessage()) ? null : familleLue;
    // Le geste commercial est lu « remboursement » par le lexique de l'argent : seul le reste du texte compte pour les familles et la demande d'argent.
    const reste = famille === 'geste_commercial' ? sansGesteCommercial(texteFaq) : texteFaq;
    const sansAutreDemande = famille === 'geste_commercial'
      ? !Object.entries(lire(reste).familles).some(([k, v]) => v && k !== 'livre' && k !== 'demande') && !lire(reste).remboursement
      : famillesActives.length === 0 && !L.remboursement;
    if (relance && langue === 'fr' && relanceNegociation(texteFaq, nomsAdmis()) && !L.remboursement && famillesActives.length === 0 && !urgenceR9(false)) {
      diag.etape = 'table';
      return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T165', motif: 'negociation_position_inchangee', regle: '§3.1 négociation commerciale, T165 (NEGO-1201, 2026-12-01)' });
    }
    // Partenariat porteur (fil 12) : centre de formation, école, élèves comptés ou volumes, avec une demande de partenariat, de tarifs ou d'équipement.
    // L'équipe garde la demande, signalée urgente (patron de retractation_commande_1_annulation) : aucun modèle, aucun prix.
    if (!relance && (filNeuf || suiteNouvelle) && pro === 'porteur' && famillesActives.length === 0 && !L.remboursement) {
      diag.etape = 'table';
      return exception('partenariat_porteur', '§3.1 partenariat porteur (PRO-PARTENARIAT-1202, 2026-12-02)', { urgente: true });
    }
    if (!relance && (filNeuf || suiteNouvelle) && famille !== null && sansAutreDemande && !(famille === 'ambassadrice' && t18Repondrait) && !urgenceR9(false)) {
      diag.etape = 'table';
      if (famille === 'ambassadrice')
        return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T160', motif: 'ambassadrice_programme_complet', regle: '§3.1 négociation commerciale, T160 (NEGO-1201, 2026-12-01)' });
      if (famille === 'revendeur')
        return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T161', motif: 'revendeur_prix_professionnels', regle: '§3.1 négociation commerciale, T161 (NEGO-1201, 2026-12-01)' });
      if (famille === 'code_premiere_commande')
        return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T162', motif: 'code_premiere_commande', regle: '§3.1 négociation commerciale, T162 (NEGO-1201, 2026-12-01)' });
      if (famille === 'geste_commercial')
        return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T163', motif: 'geste_commercial_refuse', regle: '§3.1 négociation commerciale, T163 (NEGO-1201, 2026-12-01)' });
      if (!formateurADocumente(texteFaq))
        return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T164', motif: 'formateur_trois_questions', regle: '§3.1 négociation commerciale, T164 (NEGO-1201, 2026-12-01)' });
    }
  }
  if (
    intention === 'autre_sav' && numeroRetenu === null && !numeroFaible && forts.size + faibles.size === 0 && nonAncres.length === 0 &&
    famillesActives.length === 0 && !livreNonRecu && signauxEffectifs().size === 0 && sousType === null && e.expediteur.authentifie && !citationPresente &&
    ((e.fil.etat === 'NOUVEAU' && e.fil.messagesSortants === 0 && !(PREFIXES_REPONSE.test(e.objet) && !objetNotification)) || suiteNouvelle)
  ) {
    // COLIS-BLOQUE-RUPTURE-1202 (décision 37 de Simon du 2026-12-02) : question de disponibilité d'UN produit (seul sujet produit lu : sujet_disponibilite),
    // stock lu en rupture par le passage (Contexte.stockProduit, core/stock-produit.ts : un seul produit nommé, toutes ses variantes reliées à zéro ou moins,
    // relevé de moins de 24 h) : T38, texte de l'équipe, en ombre seule. Hors formulaire « question produit » (sa T15 du jour reste la sortie), sans Reply-To
    // différent, sans demande d'argent ni signalement. Stock disponible ou inconnu : la suite d'avant (T127 reste au moteur, rien de nouveau).
    const sujetsProduit = motsDeReprise(texteFaq).filter((m) => SUJETS_PRODUIT.includes(m));
    const questionProduitDeclaree = e.canal === 'formulaire' && e.categorie !== null && plier(e.categorie) === plier(CATEGORIE_QUESTION_PRODUIT);
    if (e.contexte.stockProduit?.etat === 'rupture' && (e.contexte.stockProduit.titre ?? '').trim() !== '' && sujetsProduit.length === 1 &&
      sujetsProduit[0] === 'sujet_disponibilite' && !questionProduitDeclaree && !e.expediteur.replyToDifferent && !L.remboursement && signalement === null) {
      diag.etape = 'table';
      return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T38', motif: 'produit_en_rupture_lu', regle: '§3.1 autre_sav, T38 rupture de stock lue (décision 37, COLIS-BLOQUE-RUPTURE-1202)' }); // ombre seule : MODELES_OMBRE_SEULE
    }
    if (!e.expediteur.replyToDifferent && !clienteACommandeAvantLeMessage() && questionDouane(texteFaq, nomsAdmis())) {
      diag.etape = 'table';
      return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T20', motif: 'info_douane', regle: '§3.1 autre_sav, T20 (lot 12, 2026-11-17)' });
    }
    if (questionBoutique(texteFaq, nomsAdmis())) {
      diag.etape = 'table';
      return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T21', motif: 'boutique_physique', regle: '§3.1 autre_sav, T21 (lot 12, 2026-11-17)' });
    }
    if (!clienteACommandeAvantLeMessage() && questionObtention(texteFaq, nomsAdmis())) {
      diag.etape = 'table';
      return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T22', motif: 'orientation_commande_site', regle: '§3.1 autre_sav, T22 (lot 12, 2026-11-17)' });
    }
  }
  // T15 (2026-11-16, docs/routage.md §3.1 question produit) : réponse d'attente à une question produit DÉCLARÉE par la cliente (catégorie du
  // formulaire), lue autre_sav par A et B, sans aucun n° (fort, faible ou non ancré), sans famille du §2.1, signal ni sous-type, d'un expéditeur
  // authentifié (jamais une réponse à une adresse usurpée), premier message du fil. Le modèle dit « notre équipe reviendra vers vous » : la demande
  // reste à l'équipe après l'envoi (MESSAGES_ATTENTE). Sans prénom (« Bonjour, ») : aucune commande lue, aucun prénom sûr. Sinon : l'exception d'avant.
  if (
    intention === 'autre_sav' && e.canal === 'formulaire' && e.categorie !== null && plier(e.categorie) === plier(CATEGORIE_QUESTION_PRODUIT) &&
    forts.size + faibles.size === 0 && nonAncres.length === 0 && famillesActives.length === 0 && !livreNonRecu && signauxEffectifs().size === 0 &&
    sousType === null && e.expediteur.authentifie && ((e.fil.etat === 'NOUVEAU' && e.fil.messagesSortants === 0) || suiteNouvelle)
  ) {
    diag.etape = 'table';
    // Questions produit (2026-11-23) : moteur actif et sujet lu, les faits sont joints ; le moteur peut répondre (T120 à T128), la T15 reste le repli.
    if (e.moteurActif === true && sujetProduitEcrit(texteFaq)) diag.repriseQuestionProduit = faitsDeReprise('question_produit_attente', null, null);
    return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T15', motif: 'question_produit_attente', regle: '§3.1 question produit, T15 (2026-11-16)' });
  }
  // T12 : un point relais lu sur une commande à l'état 70 continue vers la table ; tout autre cas garde l'exception d'avant.
  const etatDuNumero = numeroRetenu === null ? undefined : e.commandes[numeroRetenu]?.etat;
  // SUIVI-COLIS-1202 : état Futurlog non relu, mais page du transporteur lue « au relais » : même candidat (routeParSuivi, ombre seule).
  const cmdDuNumero = numeroRetenu === null ? undefined : e.commandes[numeroRetenu];
  const relaisLu = cmdDuNumero !== undefined && !cmdDuNumero.etatRelu && cmdDuNumero.suiviTransporteur?.etape === 'point_relais';
  const candidatT12 = (intention === 'point_relais' || intention === 'suivi_colis') && (etatDuNumero === 70 || relaisLu);
  if (candidatT12) sansPointRelais = true;
  if (intention === 'point_relais' && candidatT12) pointRelaisAGarder = true;
  // T59 (flux manquants, 2026-11-22) : en reprise seulement (moteur ouvert), un changement de point relais sur une commande à l'état 25 ou 30 ne lit pas le
  // mot « point relais » comme un événement du transporteur (même levée que T12) ; un signal de A ou B reste bloquant. Moteur coupé : rien ne change.
  // COLISE-1216 : à l'état 1 aussi (T32, adresse demandée avant le colisage) ; rien n'est encore remis au transporteur.
  if (intention === 'point_relais' && e.moteurActif === true && (etatDuNumero === 1 || etatDuNumero === 25 || etatDuNumero === 30)) sansPointRelais = true;
  // POURQUOI-1216 : une modification lue sur une commande dont l'état est relu (T32, T13) ; « changer mon point relais » est l'objet de la demande,
  // pas un événement du transporteur. Même levée que T59, moteur ouvert seulement ; un signal de A ou B et les autres mots restent bloquants.
  if (intention === 'modification' && e.moteurActif === true && etatDuNumero !== undefined) sansPointRelais = true;
  // T13 : une annulation ou une modification sur une commande à un état de ETATS_COLIS_TROP_TARD continue vers la table (vetos, signaux, R5, R6,
  // identité, puis la ligne du §3.1) ; sans n° ou à un autre état (1, 25, 70, 90), l'exception d'avant, urgence R9 comprise.
  const candidatT13 = (intention === 'annulation' || intention === 'modification') && etatDuNumero !== undefined && ETATS_COLIS_TROP_TARD.includes(etatDuNumero);
  // Démarchage d'une prestation (Simon, 2026-11-22 : « le démarchage commercial devient aucune réponse », arbitrage 1 de docs/plan-autonomie-90.md) :
  // lu hors_perimetre par A et B, offre de service d'une entreprise sans mot de distribution ni de revente (lexiques.ts offreDeServiceSeule), premier
  // message, sans aucun n° (fort, faible, non ancré ou de la base), sans commande de l'expéditrice avant le message, sans famille, signal, sous-type ni
  // urgence, expéditeur authentifié : aucune réponse, rien pour l'équipe. Tout autre cas : la suite d'avant (T18, son exception demarchage_commercial).
  if (
    intention === 'hors_perimetre' && (offreDeServiceSeule(texteT18) || offreDeProduitSeule(texteT18)) && numeroRetenu === null && !numeroFaible && forts.size + faibles.size === 0 &&
    nonAncres.length === 0 && e.numerosConnusBase.length === 0 && famillesActives.length === 0 && !livreNonRecu && signauxEffectifs().size === 0 &&
    sousType === null && e.expediteur.authentifie && !e.expediteur.replyToDifferent && e.fil.etat === 'NOUVEAU' && e.fil.messagesSortants === 0 &&
    e.fil.modeleDejaEnvoye === null && !(PREFIXES_REPONSE.test(e.objet) && !objetNotification) && !clienteACommandeAvantLeMessage() && !urgenceR9(false)
  ) {
    diag.etape = 'table';
    return aucuneAction('demarchage_sans_reponse', '§3.1 hors périmètre, démarchage (Simon, 2026-11-22)');
  }
  // FACTURE-1201 (décision n° 20 de Simon, 2026-12-01) : une demande d'ajouter UN n° de TVA intracommunautaire valide (core/tva.ts), n° de commande fort, continue
  // vers la table (vetos, signaux, R5, R6, identité) où T170 est jugé ; sinon (et pour toute autre facture) la sortie d'avant, T93 et T92 compris.
  const candidatTva = intention === 'facture' && numeroRetenu !== null && !numeroFaible && extraireTva(texteLu).ok;
  if (aucuneIntentionAction.includes(intention) && !(intention === 'point_relais' && candidatT12) && !candidatT13 && !candidatT18 && !candidatTva) {
    // Moteur de conversation (lot 3, tranche 2, G1 à G3) : interrupteur ouvert et premier message seulement, la sortie n'est plus rendue ici. Toutes les
    // gardes qui suivent sont jouées (vetos, signaux, sous-type, R5, R6, identité) ; si aucune ne refuse, la même exception sort avec diagnostic.reprise
    // (points de remise plus bas). Interrupteur coupé ou absent : la ligne d'aujourd'hui, à l'identique.
    const premierMessage = premierDuFil(); // suite typée comprise sous `suite_levee_moteur` (premierDuFil)
    // Sous la garde de lecture de la base (texte masqué, en-tête de la boutique, écriture non latine) : jamais de reprise, aucune route automatique (R2).
    if (e.moteurActif === true && premierMessage && !(gardeDeLecture && motifDeLaBase !== null)) {
      enReprise = true;
    } else {
      diag.etape = 'table';
      return exception(`intention_${intention}_sans_flux`, '§3.1');
    }
  }
  // Point de remise de la reprise : l'exception d'origine, sa règle et son étape, avec les faits en codes. Jamais un modèle ici.
  // Tranche 3b : `prenom` est celui de prenomPour (voie 1 de R13, cité dans le message ou le nom affiché), seule source du prénom d'un modèle du moteur.
  const remise = (identiteConfirmee: boolean | null, prenom: string | null = null): Sortie => {
    diag.etape = 'table';
    diag.reprise = faitsDeReprise(`intention_${intention}_sans_flux`, identiteConfirmee, prenom);
    enReprise = false;
    return exception(`intention_${intention}_sans_flux`, '§3.1');
  };
  if (intention === 'sans_demande') {
    diag.etape = 'table';
    // Les marqueurs courts et les formules de clôture ne sont lus qu'en français : jamais de CLOS pour un message étranger.
    if (langue !== 'fr' && langue !== 'indetermine') return exception('sans_demande_non_close', '§3.1, R12 b, §2 étape 1');
    const court = compterMots(uniteBrute) <= MOTS_COURT;
    const marqueurCourt = court && contient(L.replie, motif('mais')) || (court && contient(L.replie, motif('toujours'))) || (court && contient(L.replie, motif('pas')));
    const premierMessageClos = e.fil.messagesSortants >= 1 || premierMessageSurNotification;
    // Un signal de R8 (lexique ou A ou B) interdit CLOS ; dans un état d'attente (R3), jamais de CLOS par sans_demande.
    const marque = diag.familles.some((f) => f !== 'livre') || marqueurCourt || L.marqueurCloture || signauxEffectifs().size > 0;
    if (!marque && premierMessageClos && !attente.includes(e.fil.etat)) return clos('sans_demande_clos', '§3.1 sans_demande, R12 b');
    return exception('sans_demande_non_close', '§3.1, R12 b');
  }

  // --- Vetos du §2.1 et signaux de R8, selon l'intention concordante ---
  diag.etape = 'vetos';
  // T170 : « ajouter » (annulMod) est le verbe de la demande ; le vocabulaire fermé de T170 juge le reste du message.
  const etrangeres = familleEtrangere(familles, candidatTva ? [...(propres[intention] ?? []), 'annulMod'] : (propres[intention] ?? []), livreNonRecu);
  if (etrangeres.length > 0) {
    // Point 9 : une seule famille, propre à une intention joignable après T9, est un doute (T9) ; toute autre famille, ou
    // plusieurs familles (message mixte, §2.1), reste un veto.
    const bloquante = etrangeres.find((f) => !FAMILLES_ADMISES_T9.includes(f));
    // Moteur partout, levée `veto_famille` : une seule famille étrangère, jamais la santé ; la table continue (lever), le moteur jugera son modèle.
    const familleLevable = etrangeres.length === 1 && etrangeres[0] !== 'sante' && leveeOuverte('veto_famille');
    if (bloquante !== undefined || etrangeres.length > 1) {
      if (!familleLevable) return exception(`veto_${bloquante ?? etrangeres[0]}`, '§2.1');
      lever('veto_famille', `veto_${etrangeres[0]}`, '§2.1');
    } else if (!JOIGNABLES_APRES_T9.includes(intention)) {
      // L'unité reclassée garde le message d'origine : la reprise relirait la même intention, sans flux après T9 (C11).
      if (!familleLevable) return exception(`veto_${etrangeres[0]}`, '§2.1, C11');
      lever('veto_famille', `veto_${etrangeres[0]}`, '§2.1, C11');
    } else {
      doute = `veto_${etrangeres[0]}`;
      return demanderPrecision('objet_de_la_demande');
    }
  }
  const signaux = signauxEffectifs();
  const flux = intention === 'suivi_colis' || intention === 'point_relais' ? 'suivi' : intention === 'retractation' ? 'T3' : intention === 'erreur_preparation' ? 'T4'
    : intention === 'annulation' || intention === 'modification' ? 'T13' : intention === 'produit_defectueux' ? 'T16' : intention === 'hors_perimetre' ? 'T18' : null;
  // Livré non reçu sans n° retenu : la sortie est l'e-mail A (T6), qui ne demande que le n° ; seuls ses signaux le bloquent (§5.3 T6 : colis reçu sans
  // contenu, autre commande, santé). « Vérifications déjà faites » et « événement du transporteur » ne changent que la réponse de T7 : ils sont relus
  // quand la cliente a donné son n°. Avant le 2026-11-30, l'union bloquait aussi T6 (mesure r016, r116 : les vrais modèles posent ces deux signaux).
  const versT6 = intention === 'livre_non_recu' && numeroRetenu === null;
  const bloqueurs = flux !== null ? BLOQUE_PAR[flux] : versT6 ? BLOQUE_PAR.T6 : [...BLOQUE_PAR.T6, ...BLOQUE_PAR.T7];
  // T7 seulement (livré non reçu avec n°, mandat de Simon du 2026-12-01 : « indiquée livrée par Mondial Relay ou DPD mais rien reçu » faisait lever le
  // signal par un modèle) : l'événement du transporteur ne bloque que si le lexique déterministe le confirme (avis de passage, instance, retour à
  // l'expéditeur, bureau de poste, point relais) ; un signal venu des seuls modèles est ignoré et compté (concordance `signal_evenement_modele_seul`).
  const versT7 = flux === null && !versT6 && intention === 'livre_non_recu';
  const evenementModeleSeul = versT7 && signaux.has('evenement_transporteur') && !L.signaux.has('evenement_transporteur');
  if (evenementModeleSeul) {
    concordance.push('signal_evenement_modele_seul');
    diag.concordance = [...concordance];
  }
  // T4 seulement (2026-12-01, par délégation, à valider par Simon) : « il manque un article dans le colis reçu » est la demande de T4 elle-même, et le lexique
  // du signal (« dans le colis », « pas dedans ») en est le vocabulaire (précédent : T16 retire `defaut`). Le signal ne bloque plus quand A et B écrivent
  // chacun un sous-type d'article manquant (`produit_manquant`, `article_manquant`, `quantite` : les vrais modèles écrivent l'un ou l'autre, mesure r185 ; lu brut : `sousType` ne garde que les sous-types de veto ; divergent ou absent chez l'un : exception d'avant) ; compté en concordance. Tout autre signal,
  // `colis_vide` et `article_en_trop` (sous_type_*) et un sous-type absent restent des exceptions ; T3, T6 et T7 gardent le signal bloquant.
  const sansContenuEstLaDemande = flux === 'T4' && signaux.has('colis_recu_sans_contenu') && articleManquantLu(e);
  if (sansContenuEstLaDemande) {
    concordance.push('signal_colis_sans_contenu_est_la_demande');
    diag.concordance = [...concordance];
  }
  // MODELES-MANQUANTS-1202 (point 2, décision 29) : « retourné à l'expéditeur » est la demande même de T181 quand un retour Futurlog est annoncé pour la
  // commande retenue et que le message dit le non-retrait (NON_RETIRE) : `evenement_transporteur` ne bloque plus ici, et la seule sortie permise ensuite
  // est T181 ou cette même exception (nonRetireEstLaDemande, relu à la branche de T181). Premier message, rien de remboursé, aucune réclamation lue.
  const commandeRetenue = numeroRetenu === null ? undefined : e.commandes[numeroRetenu];
  nonRetireEstLaDemande = (flux === 'suivi' || versT7) && signaux.has('evenement_transporteur') && commandeRetenue?.colisRetourne != null && premierDuFil() &&
    signalement === null && !L.remboursement && reclamationDe(numeroRetenu) === undefined && NON_RETIRE.some((m) => contient(plier(texteLu), m));
  if (nonRetireEstLaDemande) {
    concordance.push('signal_evenement_non_retire_est_la_demande');
    diag.concordance = [...concordance];
  }
  // COLIS-IMMOBILE-1223 : « bloqué chez le transporteur » lu comme un événement du transporteur par A ou B seuls (production, #19541 : aucun mot du lexique), sur un suivi
  // dont l'immobilité est PROUVÉE par la date du dernier événement : le signal est la demande même. Un avis de passage, un retour à l'expéditeur, un colis en instance
  // (lexique) bloquent toujours ; la seule sortie permise ensuite est la ligne C ou une exception (immobileEstLaDemande, relu après les gardes).
  immobileEstLaDemande = flux === 'suivi' && signaux.has('evenement_transporteur') && !L.signaux.has('evenement_transporteur') && signalement === null &&
    e.contexte.ticketsFuturlog !== undefined && commandeRetenue !== undefined && immobilite(commandeRetenue) === 'immobile';
  if (immobileEstLaDemande) {
    concordance.push('signal_evenement_colis_immobile');
    diag.concordance = [...concordance];
  }
  const bloque = bloqueurs.filter((s) => signaux.has(s) && !(evenementModeleSeul && s === 'evenement_transporteur') && !(sansContenuEstLaDemande && s === 'colis_recu_sans_contenu') &&
    !((nonRetireEstLaDemande || immobileEstLaDemande) && s === 'evenement_transporteur'));
  // Recours-7 : sur un suivi (ou un point relais), le seul signal `evenement_transporteur` se lève pour le rejeu du recours (levée `signal_transporteur`) :
  // la table continue ; si elle donne T10 à T12, le recours peut le proposer. Autre commande, santé, plusieurs signaux : l'exception d'avant.
  const signalLevable = flux === 'suivi' && bloque.length === 1 && bloque[0] === 'evenement_transporteur' && leveeOuverte(LEVEE_SIGNAL_TRANSPORTEUR);
  if (bloque.length > 0 && !signalLevable) return exception(`signal_${bloque[0]}`, 'R8');
  if (signalLevable) lever(LEVEE_SIGNAL_TRANSPORTEUR, `signal_${bloque[0]}`, 'R8');
  if (sousType === 'portail_en_echec') return exception('sous_type_portail_en_echec', 'R8 parcours_deja_tente');
  if (sousType === 'article_en_trop' || sousType === 'colis_vide') return exception(`sous_type_${sousType}`, 'R8 veto par les données, §3.1');

  // =============== T18 : partenariat déclaré, réponse d'attente (lot 6, 2026-11-16, docs/routage.md §3.1) ===============
  // Après les vetos des familles et des signaux, avant la sortie numero_absent (un partenariat n'a pas de n°). Le modèle dit « nous étudions chaque
  // proposition et revenons vers vous » : la demande reste à l'équipe après l'envoi (MESSAGES_ATTENTE). Sans prénom : aucune commande lue.
  if (candidatT18) {
    diag.etape = 'table';
    // Une conversation déjà ouverte (« Re: Contrat ») : l'équipe a déjà échangé, une réponse d'attente serait fausse.
    if (PREFIXES_REPONSE.test(e.objet) && !objetNotification) return exception('conversation_en_cours', '§3.1 hors périmètre partenariat, T18 (conversation en cours)');
    // Jamais une réponse à une adresse usurpée : expéditeur authentifié, sans Reply-To différent (R13 a).
    if (!e.expediteur.authentifie || e.expediteur.replyToDifferent)
      return exception('partenariat_expediteur_non_verifie', '§3.1 hors périmètre partenariat, T18 (R13 a)');
    // Une offre de vente, de distribution ou de service n'est pas une proposition de partenariat (lexique DEMARCHAGE).
    // Revue finale (2026-11-17) : la voix d'une entreprise (nous, our, we, wir…) est aussi une offre.
    if (L.demarchage || voixEntreprise(texteT18)) return exception('demarchage_commercial', '§3.1 hors périmètre partenariat, T18 (démarchage)');
    // Un n° (retenu, faible, de la base ou non ancré) : une cliente qui parle aussi d'une commande, l'équipe lit.
    if (numeroRetenu !== null || numeroFaible || nonAncres.length > 0)
      return exception('partenariat_avec_commande', '§3.1 hors périmètre partenariat, T18 (n° de commande)');
    if (e.fil.etat !== 'NOUVEAU' || e.fil.messagesSortants > 0) return exception('conversation_en_cours', '§3.1 hors périmètre partenariat, T18 (conversation en cours)');
    // Revue finale (2026-11-17) : condition positive (lexiques.ts partenariatPositif) : créatrice qui se présente à la première personne, sans
    // négation, sans argent, achat, prix ni revente, sans cours. Sinon l'exception d'avant le lot.
    // Revue adverse (2026-11-17) : et une proposition construite (propositionPartenariat : verbe de proposition puis son objet, sans « ? »), et
    // chaque mot dans le vocabulaire fermé de T18 (« mettre fin », « contrat », « plainte », « arnaque » n'y sont pas).
    if (!partenariatPositif(texteT18) || !propositionPartenariat(texteT18) || !vocabulaireFerme(texteT18, VOCABULAIRE_T18, nomsAdmis()))
      return exception('intention_hors_perimetre_sans_flux', '§3.1');
    return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T18', motif: 'partenariat_reponse_attente', regle: '§3.1 hors périmètre partenariat, T18 (G1, 2026-11-16)' });
  }

  // MODELES-MANQUANTS-1202 (point 3, décision 30 de Simon du 2026-12-02 : « le service le constate et répond erreur d'enseigne ») : aucun n° Brow.X lu
  // (ni strict, ni faible, ni non ancré, ni connu en base), une référence d'une autre forme écrite après une ancre de commande (referenceEtrangere),
  // historique Shopify de l'expéditrice lu et vide, premier message, expéditeur authentifié sans Reply-To différent, aucun mot « brow », aucun
  // signalement ni urgence R9. Ombre seule (MODELES_OMBRE_SEULE) ; aucune donnée de commande révélée. Sinon la sortie d'avant (T6, T9, numero_absent).
  if (numeroRetenu === null && !numeroFaible && nonAncres.length === 0 && e.numerosConnusBase.length === 0 && e.historiqueLu !== false &&
    e.autresCommandes.length === 0 && premierDuFil() && e.messages.length === 1 && e.expediteur.authentifie && !e.expediteur.replyToDifferent &&
    signalement === null && !urgenceR9(false) && !jetons(plier(texteLu)).some((j) => j.startsWith('brow')) && referenceEtrangere(texteLu)) {
    diag.etape = 'table';
    return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T182', motif: 'erreur_enseigne', regle: '§4 n° absent, T182 (décision 30, MODELES-MANQUANTS-1202)' });
  }
  // =============== Livré non reçu sans n° : e-mail A (T6) ===============
  if (intention === 'livre_non_recu' && numeroRetenu === null) {
    diag.etape = 'table';
    if (e.fil.t6Envoye) return exception('t6_deja_envoye', '§5.3 T6');
    if (nonAncres.length > 0) return exception('numero_probable_non_ancre', 'R5, §5.3 T6');
    if (e.numerosConnusBase.length > 0) return exception('numero_connu_base', 'R4, §5.3 T6');
    if (e.fil.etat === 'EN_ATTENTE_NUMERO_COMMANDE') return exception('t6_deja_envoye', '§5.3 T6');
    return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T6', motif: 'e_mail_a_numero_absent', regle: '§4 e-mail A, T6' });
  }
  if (enReprise && numeroRetenu === null) return remise(null); // reprise sans n° : gardes passées
  if (numeroRetenu === null) {
    // Point 9 : le n° manque et la route en a besoin ; T9 le demande si la reprise peut aboutir (T4 est interdit après T9).
    if (!JOIGNABLES_APRES_T9.includes(intention) && !JOIGNABLES_PAR_NUMERO.includes(intention)) return exception('numero_absent', '§4 ligne n° absent, C11');
    doute = 'numero_absent';
    return demanderPrecision('numero_commande');
  }

  // --- Lecture de la commande ---
  diag.etape = 'donnees';
  const cmd: CommandeLue | undefined = e.commandes[numeroRetenu];
  if (cmd === undefined) {
    // Moteur partout, levée `numero_introuvable` : vetos et signaux passés, la reprise propose T23 (aucune donnée de commande n'est révélée).
    if (leveeOuverte('numero_introuvable'))
      diag.reprise = { ...faitsDeReprise('numero_introuvable', null, null), levee: 'numero_introuvable', codeTable: null, numeroIntrouvable: true };
    return exception('numero_introuvable', '§2 étape 3, §4');
  }
  // SUIVI-COLIS-1202 (décision 27 de Simon du 2026-12-02 : « ne plus renvoyer pour un état non lu » quand l'état se lit) : suivi lu chez le transporteur
  // (étape connue), suivi ou point relais, historique du demandeur lu (sinon R6 jugerait à l'aveugle). La chaîne continue sans état Futurlog (C15 sur
  // l'état sauté : il n'y en a pas) ; les gardes ordinaires entre R14 a et la table jouent (identité, R5, R6, écart de lignes : leur exception, plus précise,
  // remplace etat_non_relu) ; la table suit alors l'étape lue (routeParSuivi), en ombre seule, et rien d'utilisable rend etat_non_relu. Sans suivi lu :
  // l'exception d'avant, à l'identique.
  const suiviLu = cmd.suiviTransporteur != null && cmd.suiviTransporteur.etape !== 'inconnu' ? cmd.suiviTransporteur : null;
  const suiviSansEtat = !cmd.etatRelu && suiviLu !== null && (intention === 'suivi_colis' || intention === 'point_relais') && e.historiqueLu !== false;
  if (!cmd.etatRelu && !suiviSansEtat) return exception('etat_non_relu', 'R14 a');
  // C15 : CarrierCode et StateCode dans les listes connues ; une valeur inconnue est une exception (et une alerte).
  if (cmd.carrierCode !== null && !CARRIER_CONNU.test(cmd.carrierCode)) return exception('code_transporteur_inconnu', 'C15');
  if (!suiviSansEtat && ![cmd.etat, ...cmd.etatsColis].every((c) => STATE_CODES_CONNUS.includes(c))) return exception('state_code_inconnu', 'C15');
  if (cmd.casEnregistre) return exception('commande_deja_traitee', 'R11 f');
  if (cmd.annulee || cmd.etat === 6) return exception('commande_annulee', '§3.1');

  // R5 : cohérence temporelle, « dernière commande », fenêtre d'âge d'un n° faible.
  // Une référence temporelle étrangère n'est pas vérifiable par R5 : exception plutôt qu'une commande peut-être fausse.
  // Décision de Simon du 2026-11-22 : R5 lit la date pour retrouver la BONNE commande. Pour un suivi (ou un point relais) dont le n° est écrit par la
  // cliente, sans aucune autre commande active (seules des annulées), la date ne peut désigner aucune autre commande : une date étrangère non vérifiable
  // ne retient plus la réponse, sauf une livraison écrite (famille « livré » : l'état annoncé pourrait contredire ce que la cliente voit), et une date
  // de COMMANDE incompatible non plus. La réponse reste celle des faits Futurlog du n° ; aucun modèle de suivi ne cite la date de la cliente.
  const sansAutreCommandeActive = e.autresCommandes.every((a) => a.etat === 6);
  const dateSansEnjeu = (intention === 'suivi_colis' || intention === 'point_relais') && numeroEcrit && sansAutreCommandeActive;
  if (L.referenceTemporelleEtrangere && !(dateSansEnjeu && !familles.livre)) return exception('reference_temporelle_non_verifiee', 'R5, §2 étape 1');
  const refs = referencesTemporelles(uniteBrute, partiesParis(maintenant).jourSemaine);
  for (const r of refs) {
    if (dateSansEnjeu && r.evenement === 'commande') continue;
    const plage: [number, number] | null =
      r.evenement === 'commande'
        ? cmd.creeeIlYaJours !== null
          ? [cmd.creeeIlYaJours, cmd.creeeIlYaJours]
          : cmd.expedieeIlYaJours !== null
            ? [cmd.expedieeIlYaJours, Infinity]
            : cmd.livreeIlYaJours !== null
              ? [cmd.livreeIlYaJours, Infinity]
              : null
        : r.evenement === 'expedition'
          ? cmd.expedieeIlYaJours !== null
            ? [cmd.expedieeIlYaJours, cmd.expedieeIlYaJours]
            : cmd.livreeIlYaJours !== null
              ? [cmd.livreeIlYaJours, Infinity]
              : null
          : cmd.livreeIlYaJours !== null
            ? [cmd.livreeIlYaJours, cmd.livreeIlYaJours]
            : null;
    if (plage === null) continue;
    if (!(r.jours[0] - 1 <= plage[1] && r.jours[1] + 1 >= plage[0])) return exception('reference_temporelle_incompatible', 'R5');
  }
  if (DERNIERE.some((re) => contient(L.replie, re))) {
    const nombre = (n: string | null): number => (n === null ? 0 : Number(chiffres(n)));
    const plusRecente = e.autresCommandes.some((a) => {
      if (a.etat === 6) return false;
      if (a.creeeIlYaJours !== null && cmd.creeeIlYaJours !== null) return a.creeeIlYaJours < cmd.creeeIlYaJours;
      return nombre(a.numero) > nombre(cmd.numero);
    });
    if (plusRecente) return exception('pas_la_plus_recente', 'R5, R4');
  }
  if (numeroFaible && !plausible(cmd, intention)) return exception('numero_faible_hors_fenetre', 'R5');

  // R6 : commande concurrente plausible (docs/routage.md R6, §12 a et b ; décision 8 de Simon, 2026-11-16).
  // Toute intention : une commande créée après le plus récent message de l'unité n'est pas celle dont parle la cliente (l'ombre lit Shopify au
  // moment de la simulation). Date de création ou date des messages absente ou illisible : comptée.
  const datesMessages = e.messages.map((m) => Date.parse(m.recuLe)).filter(Number.isFinite);
  const dernierMessage = datesMessages.length === 0 ? null : Math.max(...datesMessages);
  const avantLeMessage = (a: AutreCommande): boolean => {
    const creee = a.creeeLe == null ? NaN : Date.parse(a.creeeLe);
    return dernierMessage === null || !Number.isFinite(creee) || creee <= dernierMessage;
  };
  // Garde des chiffres voisins : suivi et point relais (les autres intentions comptent les livrées dans plausible()).
  const suiviOuRelais = intention === 'suivi_colis' || intention === 'point_relais';
  // §12 a : n° écrit à un chiffre près (ou deux chiffres adjacents échangés) d'une autre commande non annulée, QUEL QUE SOIT SON ÉTAT : faute de
  // frappe possible, la demande reste à l'équipe (une commande livrée n'est pas plausible pour R6 mais peut être celle visée).
  if (
    suiviOuRelais && numeroEcrit &&
    e.autresCommandes.some((a) => a.etat !== 6 && avantLeMessage(a) && a.numero !== null && chiffresVoisins(chiffres(a.numero), nRetenu!))
  )
    return exception('commande_concurrente_plausible', 'R6, §12 a (chiffres voisins)', { lecture: false });
  // Filet (revue adverse du 2026-11-17, lexique élargi) : un texte qui évoque plus d'une commande (altérité, ordinal, démonstratif, multiplicité,
  // pluriel ; fr, en, es, it, de) garde l'exception, n° écrit ou ancré compris. Placé avant la levée.
  if (suiviOuRelais && plusieursCommandesEvoquees(texteLu)) return exception('commande_concurrente_plausible', 'R6', { lecture: false });
  // Levée de R6 (décision 8 de Simon, 2026-11-16, lot 4 ; rétablie par l'orchestrateur le 2026-11-17) : une concurrente plausible garde
  // l'exception, sauf pour un suivi ou un point relais dont le n° est ÉCRIT par la cliente (hors citation) ou porté par l'objet de la notification
  // de la boutique avec toutes les concurrentes plus anciennes. L'exemple de Simon : réponse à l'e-mail d'expédition, autre commande en cours.
  const concurrentes = e.autresCommandes.filter((a: AutreCommande) => plausible(a, intention) && avantLeMessage(a));
  let r6PourF1EtT1 = false; // veto levé pour T10, T11, T12 seulement ; F1 (ligne C) et T1 le gardent (R6, liste des actions)
  if (concurrentes.length > 0) {
    // N° de notification : levé seulement si chaque concurrente est plus ancienne que la retenue (créée un jour antérieur ; le même jour, n° Shopify
    // plus petit). Une date manquante, ou une concurrente sans n°, garde le veto.
    const plusAncienne = (a: AutreCommande): boolean => {
      if (a.numero === null || a.creeeIlYaJours === null || cmd.creeeIlYaJours === null) return false;
      if (a.creeeIlYaJours > cmd.creeeIlYaJours) return true;
      return a.creeeIlYaJours === cmd.creeeIlYaJours && Number(chiffres(a.numero)) < Number(nRetenu);
    };
    const ancre = numeroEcrit ? concurrentes.every((a) => a.numero !== null) : numeroDeNotification && concurrentes.every(plusAncienne);
    if (!suiviOuRelais || !ancre) return exception('commande_concurrente_plausible', 'R6', { lecture: false });
    r6PourF1EtT1 = true;
  }

  // Identité (C7, R13).
  const voie1 = premiereVoie(cmd);
  // REPRISE-APRES-DEMANDE-1203 : reprise après T9 sous l'étape suite : l'identité (voies 2 et 3, prénom lu) se juge sur la réponse et les faits de la commande,
  // comme pour un premier message, jamais sur un élément écrit seulement dans le message d'origine relu (dérogation de R1 bornée à la lecture de la demande).
  const uniteIdentite = enPrecision && enSuite ? partiesDeLUnite(e, objetSansPrefixe, objetNotification, true).join('\n') : uniteBrute;
  const voie2 = cmd.codePostal !== null && codesPostaux(uniteIdentite).includes(cmd.codePostal);
  // Voie 3 : raison sociale déclarée par A et B (sortie du schéma), égale à celle de Shopify et lue en mots entiers dans le texte.
  const rsShopify = cmd.raisonSociale === null ? '' : plier(cmd.raisonSociale);
  const voie3 =
    rsShopify !== '' &&
    e.A?.raisonSociale != null &&
    e.B?.raisonSociale != null &&
    plier(e.A.raisonSociale) === rsShopify &&
    plier(e.B.raisonSociale) === rsShopify &&
    suiteDeMots(jetons(plier(uniteIdentite)), jetons(rsShopify));
  const corrobore = !(voie1 || voie2 || voie3) && e.corroboration;
  const confirmee = voie1 || voie2 || voie3 || e.corroboration;
  diag.identiteConfirmee = confirmee;
  // Lot « faits de la demande » : niveau de concordance (mesure). « Proche » : e-mail à une faute de frappe près, prénom de la commande lu dans le texte ou
  // le nom affiché, n° écrit par la cliente. Sans effet sur la sortie : la réponse à l'adresse de la commande n'est pas construite (tasks/todo.md).
  if (cmd.emailProche !== undefined) {
    const prenomLu = cmd.prenom !== null && plier(cmd.prenom) !== '' &&
      (jetons(plier(uniteIdentite)).includes(plier(cmd.prenom)) || (e.expediteur.nomAffichage !== null && jetons(plier(e.expediteur.nomAffichage)).includes(plier(cmd.prenom))));
    diag.concordanceIdentite = voie1 ? 'identique' : voie2 || voie3 ? 'concordante' : cmd.emailProche && prenomLu && numeroEcrit ? 'proche' : 'differente';
  }
  if (!confirmee) {
    return exception('identite_non_confirmee', 'R13 c, §4 ligne rétractation identité non confirmée', {
      lecture: intention === 'retractation',
    });
  }

  // =============== Table intention × état réel (§3.1) ===============
  diag.etape = 'table';
  // Série 5, T66 (D-C4) : réclamation ouverte lue pour la commande, identité confirmée ; sans réclamation pour ce n°, la suite d'un modèle de
  // réclamation reste l'exception d'avant.
  reclamationLue = suiteReclamation || reclamationDe(numeroRetenu) !== undefined;
  const rec = reclamationDe(numeroRetenu);
  // RENVOI-SUIVI-1223 : la réclamation porte sur le premier colis, la commande a été renvoyée depuis : « réclamation en cours » (T66) serait faux.
  if (rec !== undefined && cmd.renvoi === true) return exception('etat_sans_ligne', 'série 5, T66, commande renvoyée depuis (RENVOI-SUIVI-1223)');
  if (rec !== undefined) return reponseReclamation(rec, prenomPour(cmd, voie1));
  if (suiteReclamation) {
    reclamationLue = false;
    return exception('reponse_apres_modele', '§4 ligne réponse après un autre modèle');
  }
  // T170 (FACTURE-1201) : n° de TVA seul. Toutes les conditions, sinon la sortie d'avant (reprise du moteur sur le premier message, sinon l'exception) ;
  // jamais un n° de TVA dans la sortie, le diagnostic ou le motif (booléen seulement : le motif est fixe). Route du jour : exception (MODELES_OMBRE_SEULE).
  if (candidatTva) {
    const nombresTva = new Set([chiffres(numeroRetenu)]);
    const unSeulMessage = e.messages.length === 1;
    const suiteSimple = premierDuFil() || e.fil.modeleDejaEnvoye === 'T92';
    if (
      voie1 && unSeulMessage && suiteSimple && !cmd.remboursement && !cmd.retourExistant && !L.remboursement && signalement === null && !urgenceR9(false) &&
      signauxEffectifs().size === 0 && demandeTvaSeule(texteLu, nomsAdmis(), nombresTva)
    ) return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T170', motif: 'facture_tva_a_ajouter', regle: '§3.1 facture, T170 (FACTURE-1201, 2026-12-01)', prenom: prenomPour(cmd, voie1) });
    if (e.moteurActif === true && premierDuFil() && !(gardeDeLecture && motifDeLaBase !== null)) return remise(confirmee, prenomPour(cmd, voie1));
    return exception('intention_facture_sans_flux', '§3.1');
  }
  if (enReprise) return remise(confirmee, prenomPour(cmd, voie1)); // reprise avec un n° : R5, R6 et l'identité passés
  // R7, §3.1 dernier paragraphe : un écart ParcelLines / OrderLines avec toute autre intention concordante que l'erreur de
  // préparation (suivi, livré non reçu ; la rétractation le teste plus bas) va en exception, l'écart est mentionné dans la fiche.
  if ((intention === 'suivi_colis' || intention === 'point_relais' || intention === 'livre_non_recu') && cmd.ecartParcelOrderLines === true)
    return exception('ecart_parcel_lines_autre_intention', '§3.1 dernier paragraphe, R7');
  const prenom = prenomPour(cmd, voie1);
  const etat = cmd.etat;
  // MODELES-MANQUANTS-1202 (point 2, décision 29 de Simon du 2026-12-02) : colis non retiré revenu. Un retour Futurlog est annoncé pour la commande (lu par le
  // passage, CommandeLue.colisRetourne), la cliente dit un colis non retiré ou renvoyé à l'expéditeur (NON_RETIRE), intention de suivi, de point relais ou
  // de non-réception, premier message, identité par la voie 1, 2 ou 3, rien de remboursé ni de retourné côté Shopify, aucune demande d'argent écrite, aucun
  // signalement ni urgence R9 : T181 (réexpédition au choix, ombre seule). Le choix de la cliente va à l'équipe. Sinon la suite d'avant.
  if ((intention === 'suivi_colis' || intention === 'point_relais' || intention === 'livre_non_recu') && cmd.colisRetourne != null && premierDuFil() &&
    (voie1 || voie2 || voie3) && !cmd.remboursement && !cmd.retourExistant && !cmd.articleRembourse && !L.remboursement && signalement === null &&
    !urgenceR9(false) && NON_RETIRE.some((m) => contient(plier(texteLu), m)))
    return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T181', motif: 'colis_non_retire_revenu', regle: '§3.1 suivi, T181 (décision 29, MODELES-MANQUANTS-1202)', prenom });
  // Signal levé pour T181 seul : toute autre sortie de la table est celle d'avant le lot, l'exception du signal.
  if (nonRetireEstLaDemande) return exception('signal_evenement_transporteur', 'R8');
  // Signal levé pour la ligne C seule (COLIS-IMMOBILE-1223) : hors d'un colis en route, l'exception du signal.
  if (immobileEstLaDemande && !(intention === 'suivi_colis' && etat !== null && [40, 55, 60].includes(etat) && cmd.etatsColis.length === 1)) return exception('signal_evenement_transporteur', 'R8');
  // SUIVI-COLIS-1202 : suivi lu chez le transporteur, en ombre seule (route du jour : l'exception ; aucun réglage ne l'ouvre). Rend la réponse que l'étape
  // lue désigne, une exception au motif précis (tentative de livraison échouée, état lu contraire à Futurlog), ou null : rien d'utilisable, la sortie
  // d'avant reste. Gardes communes : identité par la voie 1, 2 ou 3 (le modèle divulgue le n°), rien de déjà traité, aucun mot d'argent, aucun
  // signalement, aucune urgence R9, lien de suivi conforme. Une date n'est citée que livrée et passée (dateLivraisonCitable), jamais une date promise.
  function routeParSuivi(f: SuiviTransporteur, livreeFuturlog: boolean): Sortie | null {
    if (!(voie1 || voie2 || voie3) || cmd!.remboursement || cmd!.retourExistant || cmd!.articleRembourse) return null;
    if (L.remboursement || signalement !== null || urgenceR9(false) || !lienSuiviConforme(cmd!.colisSuivi).ok) return null;
    if (f.etape === 'tentative_echouee') return exception('suivi_tentative_echouee', '§3.1 suivi, état lu chez le transporteur (SUIVI-COLIS-1202)');
    if (f.etape === 'livre') {
      if (intention !== 'suivi_colis' || familles.nonReception || dateLivraisonCitable(f, maintenant) === null) return null;
      return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T150', motif: 'colis_livre_date_lue', regle: '§3.1 suivi, T150 date lue chez le transporteur (SUIVI-COLIS-1202)', prenom, ombreSeule: true });
    }
    if (livreeFuturlog) return exception('suivi_transporteur_contredit', '§3.1 suivi, état lu chez le transporteur (SUIVI-COLIS-1202)');
    if (f.etape === 'point_relais') {
      if (RETRAIT_EN_DIFFICULTE.some((m) => contient(plier(texteLu), m))) return null;
      return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T12', motif: 'colis_au_point_relais_lu', regle: '§3.1 suivi, T12 état lu chez le transporteur (SUIVI-COLIS-1202)', prenom, ombreSeule: true });
    }
    if (intention === 'suivi_colis' && (f.etape === 'pris_en_charge' || f.etape === 'en_transit' || f.etape === 'en_livraison'))
      return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T11', motif: 'colis_en_route_lu', regle: '§3.1 suivi, T11 état lu chez le transporteur (SUIVI-COLIS-1202)', prenom, ombreSeule: true });
    return null;
  }
  if (suiviSansEtat) return routeParSuivi(suiviLu!, false) ?? exception('etat_non_relu', 'R14 a');
  switch (intention) {
    case 'point_relais':
    case 'suivi_colis': {
      // T12 : l'intention point_relais n'a de ligne que pour l'état 70 ; ailleurs, l'exception d'avant le branchement (déjà en place).
      if (intention === 'point_relais' && etat !== 70) return exception('intention_point_relais_sans_flux', '§3.1');
      // T150 (SUIVI-LIVRE-1126, 2026-11-26) : suivi d'une commande indiquée livrée, lien de suivi pour vérifier. Toutes les conditions, sinon l'exception
      // d'avant (suivi_90_ambigu, même motif, même règle) : intention suivi_colis (point_relais est sorti plus haut) ; commande et tous les colis à 90 ;
      // identité comme T12 (voie 1, 2 ou 3) ; lien conforme comme T12 ; ni remboursement, ni retour, ni article remboursé ; message sans non-réception
      // (propre au suivi, elle passe les vetos du §2.1 ; livré non reçu compris), sans mot d'argent (veto de T10 à T12), sans signalement, sans urgence
      // R9, et chaque mot dans le vocabulaire fermé de T150 (VOCABULAIRE_T150 : aucune négation, aucune réception ; nombres admis : le n° retenu et le
      // code postal de la commande). Gardes de défense, jamais décisives aujourd'hui : l'intention (point_relais sort plus haut) et l'urgence (sortie
      // avant la table). Route du jour : exception (MODELES_OMBRE_SEULE).
      if (etat === 90) {
        const nombresT150 = new Set([chiffres(numeroRetenu), ...(cmd.codePostal == null ? [] : [chiffres(cmd.codePostal)])]);
        // SUIVI-SANS-LIEN-1202 : les conditions de T150 SAUF le lien, jugées à part ; le lien seul qui manque donne T186 (ombre seule), jamais une autre cause.
        const livreHorsLien = intention === 'suivi_colis' && cmd.etatsColis.length > 0 && cmd.etatsColis.every((c) => c === 90) && (voie1 || voie2 || voie3) &&
          !cmd.remboursement && !cmd.retourExistant && !cmd.articleRembourse && !familles.nonReception &&
          !L.remboursement && signalement === null && !urgenceR9(false) && vocabulaireFerme(texteLu, VOCABULAIRE_T150, nomsAdmis(), nombresT150);
        const livreServi = livreHorsLien && lienSuiviConforme(cmd.colisSuivi).ok;
        // SUIVI-COLIS-1202 : une condition manque, mais le suivi est lu chez le transporteur : la branche de l'étape lue (ombre seule), sinon l'exception d'avant.
        if (!livreServi) {
          const parSuivi = suiviLu === null ? null : routeParSuivi(suiviLu, true);
          if (parSuivi !== null) return parSuivi;
          // Sans lien conforme, un suivi lu qui dit autre chose que « livré » garde l'exception : la réponse affirmerait le contraire de ce qui est lu.
          if (livreHorsLien && (suiviLu === null || suiviLu.etape === 'livre'))
            return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T186', motif: 'colis_indique_livre_sans_lien', regle: '§3.1 suivi 90, T186 sans lien de suivi (décision 49, SUIVI-SANS-LIEN-1202)', prenom });
          return exception('suivi_90_ambigu', '§3.1 suivi 90');
        }
        return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T150', motif: 'colis_indique_livre', regle: '§3.1 suivi 90, T150 (SUIVI-LIVRE-1126)', prenom });
      }
      if (cmd.remboursement || cmd.retourExistant) return exception('commande_deja_traitee', '§3.1 règle générale');
      // T10 (cas A) : commande 1 ou 25, ou 30 sans aucun colis ; Shopify non traitée (sinon Futurlog et Shopify se contredisent, C9) ;
      // créée il y a au plus COMMANDE_EN_PREPARATION_MAX_JO jour ouvré (absent ou illisible : exception) ; commande ni incomplète ni en stock
      // insuffisant (R10 : « très prochainement » serait faux ; non lu aujourd'hui, donc exception, échec fermé). Le colis colisé (35, lu 30)
      // garde A2 plus bas. Identité : voie 1, 2 ou 3 seulement (T10 divulgue le n° de commande, aucune variante sans n°).
      if ([1, 25].includes(etat) || (etat === 30 && !cmd.colise && cmd.etatsColis.length === 0)) {
        if (cmd.fulfillment !== 'UNFULFILLED') return exception('etat_incoherent_futurlog_shopify', '§3.1 A, C9');
        if (cmd.creeeIlYaJO == null || cmd.creeeIlYaJO > COMMANDE_EN_PREPARATION_MAX_JO)
          return exception('commande_en_preparation_en_retard', '§3.1 A (au plus 1 jour ouvré, 2026-11-16)');
        if (cmd.commandeIncomplete) return exception('commande_en_preparation_incomplete', '§3.1 A, R10');
        if (!(voie1 || voie2 || voie3)) return exception('identite_non_confirmee', 'R13 c, C7 (T10 divulgue le n°)');
        // Veto remboursement (revue du 2026-11-17) : une demande de remboursement ne reçoit jamais T10 ; la sortie est celle d'avant le modèle.
        if (L.remboursement) return vetoArgent('T10', etat === 30 ? 'trente_non_colise_sans_ligne' : 'etat_sans_ligne', exception(etat === 30 ? 'trente_non_colise_sans_ligne' : 'etat_sans_ligne', '§3.1 règle générale'));
        return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T10', motif: 'commande_en_preparation', regle: '§3.1 A, T10 (2026-11-15)', prenom });
      }
      // T12 (état 70) : tous les colis à 70 ; identité comme T10 ; le lien doit être conforme (core/route/lien-suivi.ts).
      if (etat === 70) {
        pointRelaisAGarder = false;
        const replie = plier(texteLu);
        if (RETRAIT_EN_DIFFICULTE.some((m) => contient(replie, m))) return exception('retrait_en_difficulte', '§3.1 suivi 70, T12 (retrait en difficulté, 2026-11-16)');
        if (cmd.etatsColis.length === 0 || !cmd.etatsColis.every((c) => c === 70)) return exception('etats_colis_non_homogenes', '§3.1 suivi 70, T12');
        if (!(voie1 || voie2 || voie3)) return exception('identite_non_confirmee', 'R13 c, C7 (T12 divulgue le n°)');
        const lien = lienSuiviConforme(cmd.colisSuivi);
        if (!lien.ok) {
          // SUIVI-SANS-LIEN-1202 : sans lien conforme, T185 (T12 sans la phrase du lien, ombre seule), sauf demande d'argent ou suivi lu qui dit autre chose que « au point
          // relais » : l'exception du lien d'avant, à l'identique (le veto d'argent venait après le lien, la parité reste celle d'avant).
          if (!L.remboursement && (suiviLu === null || suiviLu.etape === 'point_relais'))
            return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T185', motif: 'colis_au_point_relais_sans_lien', regle: '§3.1 suivi 70, T185 sans lien de suivi (décision 49, SUIVI-SANS-LIEN-1202)', prenom });
          if (lien.refus === 'lien_suivi_absent') return exception('lien_suivi_absent', '§3.1 suivi 70, T12 (lien de suivi, 2026-11-15)');
          return exception('lien_suivi_non_conforme', '§3.1 suivi 70, T12 (lien de suivi, 2026-11-15)');
        }
        // Veto remboursement (revue du 2026-11-17) : sortie d'avant T12.
        if (L.remboursement) return intention === 'point_relais' ? vetoArgent('T12', 'intention_point_relais_sans_flux', exception('intention_point_relais_sans_flux', '§3.1')) : vetoArgent('T12', 'etat_sans_ligne', exception('etat_sans_ligne', '§3.1 règle générale'));
        return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T12', motif: 'colis_au_point_relais', regle: '§3.1 suivi 70, T12 (2026-11-15)', prenom });
      }
      if (intention === 'point_relais') return exception('intention_point_relais_sans_flux', '§3.1');
      if (etat === 30) {
        if (!cmd.colise) return exception('trente_non_colise_sans_ligne', '§3.1 règle générale');
        // « Colisé » suppose Shopify UNFULFILLED (§3.1) ; sinon Futurlog et Shopify se contredisent (C9).
        if (cmd.fulfillment !== 'UNFULFILLED') return exception('etat_incoherent_futurlog_shopify', '§3.1 colisé, C9');
        if (cmd.ageColisageMinJO !== null && cmd.ageColisageMinJO > 1) return ligneC();
        if (cmd.ageColisageMaxJO !== null && cmd.ageColisageMaxJO <= 1) {
          // R6 levé pour T10 à T12 seulement : T1 garde le veto plein (docs/routage.md R6, liste des actions ; décision du 2026-11-16).
          if (r6PourF1EtT1) return exception('commande_concurrente_plausible', 'R6 (F1, T1 : veto plein)', { lecture: false });
          // Veto remboursement (revue du 2026-11-17) : une demande de remboursement ne reçoit jamais T1 ; la sortie est celle d'une ligne sans modèle.
          if (L.remboursement) return exception('etat_sans_ligne', '§3.1 règle générale');
          return avecEnvoi({
            route: 'flux_1_A2',
            codeMessage: 'T1',
            motif: 'colisee_en_attente',
            regle: '§3.1 A2, T1',
            prenom,
          });
        }
        return exception('historique_colisage_insuffisant', '§3.1 âge du colisage');
      }
      if ([40, 55, 60].includes(etat)) {
        // COLIS-IMMOBILE-1223 : la date lue chez le transporteur fait foi AVANT nos bornes tirées de Futurlog (`immobileJO` compte depuis le changement d'état vu par
        // nos passages : #19541, immobile chez Colis Privé depuis le 17, n'y paraissait que depuis le 20). Un seul colis : la page lue est la sienne.
        const immobileLu = immobilite(cmd);
        if (e.contexte.ticketsFuturlog !== undefined && immobileLu === 'immobile' && cmd.etatsColis.length === 1) return ligneC(true);
        // SUIVI-SANS-LIEN-1202 (décision 49) : T184 (T11 sans lien) et T187 (colis pris en charge, sans mouvement ni date), ombre seule. Gardes de T11 rejouées ici : tous les colis
        // 40, 55 ou 60 (et au moins un), identité par la voie 1, 2 ou 3, aucun mot d'argent, aucun mot de délai hors express (T19 exige le lien), et un suivi lu seulement
        // s'il va dans le même sens (jamais préparation, livré, point relais ni tentative échouée). Sinon l'exception d'avant, construite au besoin (`avant`).
        const suiviDansLeSens = suiviLu === null || ['pris_en_charge', 'en_transit', 'en_livraison'].includes(suiviLu.etape);
        const reponseSansHistoire = cmd.etatsColis.length > 0 && cmd.etatsColis.every((c) => [40, 55, 60].includes(c)) && (voie1 || voie2 || voie3) && !L.remboursement && !familles.nonReception &&
          !(delaiDemande(texteLu) && !motExpress(texteLu)) && suiviDansLeSens;
        // T187 n'informe de rien : seulement pour une question de suivi simple (vocabulaire fermé de T150, sans négation ni « n'avance plus » : une cliente qui se plaint
        // d'un colis bloqué garde l'exception d'avant). T184, qui donne l'état comme T11, n'a pas cette condition.
        const nombresT187 = new Set([chiffres(numeroRetenu), ...(cmd.codePostal == null ? [] : [chiffres(cmd.codePostal)])]);
        const priseEnChargeOu = (avant: () => Sortie): Sortie => reponseSansHistoire && vocabulaireFerme(texteLu, VOCABULAIRE_T150, nomsAdmis(), nombresT187)
          ? avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T187', motif: 'colis_pris_en_charge_sans_mouvement', regle: '§3.1 suivi 40/55/60, T187 sans historique de mouvement (décision 49, SUIVI-SANS-LIEN-1202)', prenom })
          : avant();
        if (cmd.immobileJO === null) return priseEnChargeOu(() => exception('historique_insuffisant', '§3.1 suivi 40/55/60'));
        // T11 (cas B, mouvement récent) : 40 depuis la ShippingDate, 55 ou 60 depuis un changement d'état daté par nos passages, moins de
        // RECENT_N_JO jours ouvrés. Au-delà de N (> IMMOBILE_N_JO), la ligne C ne change pas ; entre les deux (égal à N) : exception d'avant.
        const recent = cmd.immobileJO < RECENT_N_JO && (etat === 40 || cmd.changementEtatDate === true);
        if (recent) {
          if (!cmd.etatsColis.every((c) => [40, 55, 60].includes(c))) return exception('etats_colis_non_homogenes', '§3.1 suivi 40/55/60, T11');
          if (!(voie1 || voie2 || voie3)) return exception('identite_non_confirmee', 'R13 c, C7 (T11 divulgue le n°)');
          const lien = lienSuiviConforme(cmd.colisSuivi);
          if (!lien.ok) {
            // Sans lien conforme : T184 (T11 sans la phrase du lien) sous les gardes ci-dessus ; sinon l'exception du lien d'avant (le veto d'argent et le délai venaient après).
            if (reponseSansHistoire)
              return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T184', motif: 'colis_en_acheminement_sans_lien', regle: '§3.1 B, T184 sans lien de suivi (décision 49, SUIVI-SANS-LIEN-1202)', prenom });
            if (lien.refus === 'lien_suivi_absent') return exception('lien_suivi_absent', '§3.1 B, T11 (lien de suivi, 2026-11-15)');
            return exception('lien_suivi_non_conforme', '§3.1 B, T11 (lien de suivi, 2026-11-15)');
          }
          // Veto remboursement (revue du 2026-11-17) : ni T11 ni T19 ; la sortie est celle d'avant T11 (« ni T11 ni la ligne C »).
          if (L.remboursement) return vetoArgent('T11', 'mouvement_recent_cas_b', exception('mouvement_recent_cas_b', '§3.1 suivi 40/55/60 récent'));
          // T19 (lot 12) : mêmes conditions que T11, plus un mot de délai ; un mot d'express (24 h, chrono, livraison rapide…) garde T11.
          // Limite : « payé » ou « prioritaire » ne sont pas dans EXPRESS (liste fermée de la spécification), à élargir sur décision.
          if (delaiDemande(texteLu) && !motExpress(texteLu))
            return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T19', motif: 'delai_livraison', regle: '§3.1 B, T19 (lot 12, 2026-11-17)', prenom });
          return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T11', motif: 'colis_en_acheminement', regle: '§3.1 B, T11 (2026-11-15)', prenom });
        }
        if (cmd.immobileJO <= IMMOBILE_N_JO) return priseEnChargeOu(() => exception('mouvement_recent_cas_b', '§3.1 suivi 40/55/60 récent'));
        if (etat !== 40 && cmd.preuveTransporteur !== true) {
          // SUIVI-COLIS-RECLAMATION (décision 27 de Simon du 2026-12-02) : la preuve du transporteur (R14 b) est la date du dernier événement lu chez lui
          // (core/suivi-transporteur.ts immobiliteLue), aux délais de la ligne C (IMMOBILE_N_JO en route, NON_ENLEVE_N_JO non enlevé ; aucun délai
          // changé). Ligne C d'avant (gardes R6 et ticket ambigu, action F1 puis T2), en ombre seule : route du jour l'exception, aucun ticket (jobs/actions.ts
          // n'ouvre F1 qu'en mode envoi, jamais atteint quand la route du jour diffère, store/db.ts modeEffectif). Tentative échouée lue : le motif du lot
          // suivi, l'équipe. Rien de lu, mouvement récent chez le transporteur, livré ou au relais : l'exception d'avant.
          const lue = immobilite(cmd);
          if (lue === 'tentative') return exception('suivi_tentative_echouee', '§3.1 suivi, état lu chez le transporteur (SUIVI-COLIS-1202)');
          if (lue === 'immobile' && e.contexte.ticketsFuturlog === undefined) return ligneC(true); // tickets lus : déjà tranché plus haut (un seul colis)
          return priseEnChargeOu(() => exception('preuve_transporteur_absente', 'R14 b'));
        }
        // COLIS-IMMOBILE-1223 : « expédié » depuis plus de N jours chez Futurlog, mais un mouvement plus récent lu chez le transporteur : aucune réclamation.
        if (e.contexte.ticketsFuturlog !== undefined && suiviLu !== null && immobileLu === null) return exception('mouvement_recent_cas_b', '§3.1 suivi 40/55/60, mouvement lu chez le transporteur (COLIS-IMMOBILE-1223)');
        return ligneC();
      }
      return exception('etat_sans_ligne', '§3.1 règle générale');
    }
    case 'livre_non_recu': {
      if (etat === 90) {
        // Réunion Brow.X du 2026-11-30 : Mondial Relay (attestation générique), DPD (formulaire confirmé) et plusieurs colis ne sont plus des exceptions.
        // Plusieurs colis : tous livrés (90) et un seul code transporteur connu (`carrierCode` est le code COMMUN à tous les colis, null sinon, jobs/entree.ts) ;
        // états mêlés, code inconnu, absent ou plusieurs transporteurs restent à l'équipe. La demande de remboursement écrite suit aussi T7 (le remboursement
        // reste validé par une personne, H13).
        if (cmd.etatsColis.length < 1 || !cmd.etatsColis.every((c) => c === 90) || cmd.carrierCode === null || !CARRIER_CONNU.test(cmd.carrierCode))
          return exception('a_verifier_colis_multiples_ou_code_inconnu', '§3.1 livré non reçu 90');
        // LIVREE-APRES-1225 (dossier 868) : elle a écrit avant la livraison : l'attestation de non-réception n'a plus d'objet, la voie C donne l'état d'aujourd'hui.
        if (ecritAvantLivraison(e, cmd)) return exception('livree_apres_message', '§3.1 livré non reçu 90, message antérieur à la livraison (LIVREE-APRES-1225)');
        return avecEnvoi({
          route: 'flux_4',
          codeMessage: 'T7',
          motif: 'livre_non_recu_verifications',
          regle: '§3.1 livré non reçu 90, T7',
        });
      }
      // SUIVI-COLIS-1202, suite : divergence départagée par la livraison lue chez le transporteur (Futurlog en retard, 40, 55 ou 60) : T7 comme à 90, un seul
      // colis (le fait lu est celui d'un colis), code transporteur présent (un code inconnu est déjà écarté, C15) ; Mondial Relay compris au départage
      // (livraisonLueCitable, décision 48) ; ombre seule (cheminEnOmbre). Sinon l'exception d'avant.
      if (livreNonRecuParSuivi && [40, 55, 60].includes(etat) && cmd.etatsColis.length === 1 && cmd.carrierCode !== null)
        return avecEnvoi({ route: 'flux_4', codeMessage: 'T7', motif: 'livre_non_recu_suivi_lu', regle: '§3.1 livré non reçu, T7, livraison lue chez le transporteur (SUIVI-COLIS-1202)' });
      if ([40, 55, 60].includes(etat)) return exception('etat_en_retard_possible', '§3.1 livré non reçu 40/55/60');
      if ([1, 25, 30].includes(etat)) return exception('autre_commande_probable', '§3.1 livré non reçu 1/25/30');
      return exception('point_relais_ou_annulee', '§3.1 livré non reçu 70 ; 6');
    }
    case 'retractation': {
      if (!passagesAB.some(preuveDemandeRetour)) return exception('aucune_preuve_de_retour', '§5.3 T3');
      // R8, §2 étape 6 : OrderLines non lues avec un article cité, le veto ne peut pas être levé : exception.
      if (articlesCites.length > 0 && cmd.lignes === null) return exception('lignes_non_lues', 'R8 veto par les données, §2 étape 6');
      if (cmd.lignes !== null && articlesHorsCommande(articlesCites, cmd.lignes))
        return exception('article_hors_commande', 'R8 veto par les données');
      if (etat === 90 && cmd.etatsColis.every((s) => s === 90)) {
        if (cmd.retourExistant || cmd.remboursement) return exception('retour_ou_remboursement_existant', '§3.1 rétractation');
        // R7 : un écart ParcelLines / OrderLines avec une autre intention concordante va en exception (la fiche le mentionne).
        if (cmd.ecartParcelOrderLines === true) return exception('ecart_parcel_lines_autre_intention', '§3.1 dernier paragraphe, R7');
        return avecEnvoi({
          route: 'flux_2',
          codeMessage: 'T3',
          motif: 'retractation_retour',
          regle: '§3.1 rétractation 90, T3',
          prenom,
          variante: corrobore ? 'sans_numero' : null,
        });
      }
      if (etat === 1) return exception('retractation_commande_1_annulation', '§3.1 rétractation 1', { urgente: true });
      return exception('retractation_hors_etat_90', '§3.1 rétractation');
    }
    case 'erreur_preparation': {
      const r10 =
        cmd.fulfillment === 'FULFILLED' && !cmd.articleRembourse && !cmd.commandeIncomplete && !cmd.articleRecuEgalLigneCommandee;
      if (!r10) return exception('commande_incomplete_r10', 'R10');
      if (etat !== 90) return exception('erreur_preparation_hors_90', '§3.1 erreur de préparation');
      if (cmd.etatsColis.length !== 1) return exception('colis_multiples_c8', '§3.1 plusieurs colis, C8');
      if (cmd.ecartParcelOrderLines === null) return exception('parcel_lines_inconnues', '§3.1');
      // P3b (D-C10) : premier message avec de vraies pièces jointes (une image en ligne n'y suffit pas) ; T4 les redemanderait : la fiche s'ouvre et
      // une personne juge (G4 : la pièce ne décide jamais seule). Prudence de la branche des pièces attendues : jamais sous la garde de lecture de la
      // base, ni sur une résolution annoncée ou une commande déjà traitée ; sinon la pièce reste inattendue.
      const p3b = pieceInattendue && e.piecesJointes > 0 && e.fil.messagesSortants === 0 && e.fil.modeleDejaEnvoye === null &&
        !(gardeDeLecture && motifDeLaBase !== null) && !L.resolution && !commandeDejaTraitee(cmd);
      if (p3b) {
        pieceInattendue = false;
        return fin({ route: 'flux_3', motif: 'pieces_rattachees', regle: 'flux 3 §3 étape 2', actions: ['rattachement_pieces', 'fiche_validation_humaine'] });
      }
      // Lot V2 (D-V2, T64) : un manque prouvé par les lignes, livré en France ou dans l'Union au plus 2 jours ouvrés avant le message, voie 1 : le service
      // renvoie (jobs/actions.ts), sans demander de justificatifs. Réglage `renvoi_sur_manque_lignes` coupé (défaut) : T4 comme avant. Premier message du fil seulement (jamais une réponse après T4). Placé après la
      // fiche des photos (P3b, une personne juge, G4) : aucune photo n'est jugée ici, le manque vient des lignes. La sortie n'a pas de code : T64 part après le renvoi.
      if (e.contexte.renvoiSurManque === true && e.fil.messagesSortants === 0 && e.fil.modeleDejaEnvoye === null && premiereVoie(cmd) && !numeroFaible && manqueRenvoyable(cmd, e.messages[0]?.recuLe ?? null) && !renvoiContredit(texteLu))
        return fin({ route: 'flux_3', motif: 'article_manquant_renvoi', regle: 'T64, registre e-mail 10', actions: [] });
      // PRODUIT-MANQUANT-1228 : le texte de Brow.X pour un article manquant (T200) part à la place de T4 ; délai de 7 jours passé : non écrit.
      const variante = varianteT4(articleManquantLu(e), cmd);
      return avecEnvoi({
        route: 'flux_3',
        codeMessage: 'T4',
        motif: 'erreur_preparation_justificatifs',
        regle: '§3.1 erreur de préparation 90, T4',
        ...(variante === undefined ? {} : { variante }),
        prenom,
      });
    }
    case 'annulation':
    case 'modification': {
      // T13 (2026-11-16, docs/routage.md §3.1) : « trop tard » seulement sur une commande colisée depuis 1 jour ouvré au plus, ou en route avec un
      // mouvement récent daté, tous les colis dans ces états. Une colisée plus ancienne, ou un colis immobile, est une réclamation à faire (ligne C) :
      // l'équipe répond. Règles propres à T13 : aucune sortie ne partage la clé (motif, règle) d'un nœud du suivi.
      if (cmd.remboursement || cmd.retourExistant) return exception('commande_deja_traitee', '§3.1 trop tard, T13 (déjà traitée)');
      const colise = etat === 30 && cmd.colise;
      const enRoute = etat !== 30 && ETATS_COLIS_TROP_TARD.includes(etat);
      if (!colise && !enRoute) return exception(intention === 'annulation' ? 'intention_annulation_sans_flux' : 'intention_modification_sans_flux', '§3.1');
      if (cmd.etatsColis.length === 0 || !cmd.etatsColis.every((c) => ETATS_COLIS_TROP_TARD.includes(c)))
        return exception('etats_colis_non_homogenes', '§3.1 trop tard, T13');
      // « Colisé » suppose Shopify UNFULFILLED (§3.1) ; sinon Futurlog et Shopify se contredisent (C9).
      if (colise && cmd.fulfillment !== 'UNFULFILLED') return exception('etat_incoherent_futurlog_shopify', '§3.1 trop tard, T13 (C9)');
      if (ADRESSE_OU_RELAIS.some((m) => contient(plier(texteLu), m)))
        return exception('changement_adresse_ou_relais', '§3.1 trop tard, T13 (adresse ou relais, 2026-11-16)');
      const replieT13 = plier(texteLu);
      if (intention === 'modification') {
        if (!changementDeContenu(replieT13) || LIEU_OU_ENVOI.some((m) => contient(replieT13, m)) || HORS_CONTENU.some((m) => contient(replieT13, m)))
          return exception('intention_modification_sans_flux', '§3.1');
      }
      if (LIEU_ADRESSE_CONTACT.some((m) => contient(replieT13, m)))
        return exception('changement_adresse_ou_relais', '§3.1 trop tard, T13 (adresse ou relais, 2026-11-16)');
      // Deux demandes mêlées : l'argent rendu (lexique de la garde de T9) n'est pas le « trop tard » du modèle.
      if (L.remboursement) return exception(intention === 'annulation' ? 'intention_annulation_sans_flux' : 'intention_modification_sans_flux', '§3.1');
      // Revue adverse (2026-11-17) : condition positive, chaque mot dans le vocabulaire fermé de T13 (français, ou anglais) : un lieu, un contact,
      // une personne, une fraude, un « retirer » ou toute autre demande écrite avec un mot hors liste reste à l'équipe.
      const listeT13 = langue === 'fr' || langue === 'indetermine' ? VOCABULAIRE_T13 : langue === 'en' ? VOCABULAIRE_T13_EN : null;
      // Revue adverse, tour 3 : « ne », « n' », « plus », « no longer » ne sont plus au vocabulaire ; seule la raison « je n'en ai plus besoin »
      // (« I no longer need it »), écrite telle quelle, est retirée avant le contrôle (lexiques.ts sansRaisonT13).
      // Revue adverse, tour 4 (2026-11-17) : seul le n° retenu est un nombre admis (un second n° écrit nu, un téléphone, une adresse : l'équipe).
      if (listeT13 === null || !vocabulaireFerme(sansRaisonT13(texteLu), listeT13, nomsAdmis(), new Set([chiffres(numeroRetenu)]))) {
        // Moteur partout, levée `vocabulaire_t13` : un mot hors du vocabulaire fermé (français ou anglais lus) ; jamais une autre langue.
        if (listeT13 === null || !leveeOuverte('vocabulaire_t13'))
          return exception(intention === 'annulation' ? 'intention_annulation_sans_flux' : 'intention_modification_sans_flux', '§3.1');
        lever('vocabulaire_t13', `intention_${intention}_sans_flux`, '§3.1');
      }
      if (colise) {
        if (cmd.ageColisageMinJO !== null && cmd.ageColisageMinJO > 1) return exception('trop_tard_colis_immobile', '§3.1 trop tard, T13 (ligne C)');
        if (cmd.ageColisageMaxJO === null || cmd.ageColisageMaxJO > 1) return exception('historique_colisage_insuffisant', '§3.1 trop tard, T13 (âge du colisage)');
      } else {
        if (cmd.immobileJO === null) return exception('historique_insuffisant', '§3.1 trop tard, T13 (mouvement daté)');
        if (cmd.immobileJO > IMMOBILE_N_JO) return exception('trop_tard_colis_immobile', '§3.1 trop tard, T13 (ligne C)');
        // 55 et 60 : l'immobilité n'est qu'une borne basse sans changement d'état daté par nos passages (comme T11).
        if (etat !== 40 && cmd.changementEtatDate !== true) return exception('historique_insuffisant', '§3.1 trop tard, T13 (mouvement daté)');
      }
      if (!(voie1 || voie2 || voie3)) return exception('identite_non_confirmee', 'R13 c, C7 (T13 divulgue le n°)');
      // MODELES-MANQUANTS-1202 (point 1, décision 28 de Simon du 2026-12-02) : une annulation trop tardive reçoit T180 (retour demandé, remboursement à
      // réception par l'équipe), ombre seule ; mêmes gardes que T13 ; une modification et une levée du moteur gardent T13. F9-TICKET-RETOUR-1202 : T180 part
      // après le ticket de retour F9 (geste `retour`, jobs/actions.ts) ; demande de retour coupée dans les réglages (Contexte.retourCoupe) : T13.
      if (intention === 'annulation' && levee === null && e.contexte.retourCoupe !== true)
        return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T180', motif: 'annulation_trop_tard_retour', regle: '§3.1 trop tard, T180 (décision 28, MODELES-MANQUANTS-1202)', prenom });
      return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T13', motif: 'commande_trop_avancee', regle: '§3.1 trop tard, T13 (2026-11-16)', prenom });
    }
    case 'produit_defectueux': {
      // T16 (lot 6, 2026-11-16, docs/routage.md §3.1) : demande de photos avant toute décision, seulement là où le modèle est juste. Les vetos (santé,
      // menace, familles), les signaux (BLOQUE_PAR.T16), R5, R6 (plausible : livrée dans la fenêtre) et l'identité sont passés plus haut.
      // Une conversation déjà ouverte avec l'équipe (« Re: » hors notification de la boutique) : l'équipe poursuit.
      // Exception : la réponse à notre T9 du n° (« Re: » est le nôtre, aucune personne n'a écrit : le fil n'est pas HUMAIN).
      if (PREFIXES_REPONSE.test(e.objet) && !objetNotification && !apresT9Numero) return exception('conversation_en_cours', '§3.1 produit défectueux, T16 (conversation en cours)');
      // Un remboursement, un retour, un échange ou une annulation demandé (ou la catégorie « Retour / Remboursement ») : une décision que l'équipe prend.
      // Revue finale (2026-11-17) : l'argent rendu se lit aussi par le lexique élargi de la garde de T9 (« ranboursée », « mon argent »).
      const categorieRetour = e.canal === 'formulaire' && categorieCanonique(e.categorie) === CATEGORIE_RETOUR;
      if (L.autreIntentionProuvee || L.remboursement || categorieRetour) {
        // PRO-PARTENARIAT-1202 (décision 33 de Simon, 2026-12-02 : « le service demande d'abord la vidéo ou la preuve ; la suite va à l'équipe ») : un produit qui
        // ne fonctionne pas (défaut de fonctionnement, aucun mot de dommage : cassé, abîmé… restent à l'équipe), hors catégorie « Retour / Remboursement », au premier message, commande et colis
        // livrés (90), rien de déjà traité, aucun écart, identité confirmée : sous la levée `defaut_decision` (fermée par défaut), la même exception sort avec
        // une reprise où le moteur n'admet que T31 (vidéo, code nouveau : il ne sort que par le moteur, route du jour exception). Toute autre garde : l'exception seule.
        if (L.defautFonctionnel && !L.dommageVisible && !dommageEcrit(texteLu) && !categorieRetour && e.fil.messagesSortants === 0 && leveeOuverte('defaut_decision') &&
          etat === 90 && cmd.etatsColis.length > 0 && cmd.etatsColis.every((c) => c === 90) && !cmd.remboursement && !cmd.retourExistant && !cmd.articleRembourse &&
          cmd.ecartParcelOrderLines !== true && (voie1 || voie2 || voie3))
          diag.reprise = { ...faitsDeReprise('defaut_decision_demandee', true, prenom), levee: 'defaut_decision', codeTable: null };
        return exception('defaut_decision_demandee', '§3.1 produit défectueux, T16 (décision demandée)');
      }
      // T16 demande « une photo sur laquelle le défaut est visible » : pour une pompe ou un produit qui ne prend pas, l'équipe donne d'abord un conseil.
      // Un défaut écrit dans une autre langue n'est pas découpé (dommageVisible : français seul) : il reste à l'équipe.
      // Revue adverse (2026-11-17) : et chaque mot dans le vocabulaire fermé de T16 (symptôme, soin, négation rare, doute, usage, chute, prix, autre
      // commande, plainte ou échange : hors liste, la demande reste à l'équipe).
      // Tour 4 : nombres admis, le n° retenu et le code postal de la commande ; un second n° écrit nu : l'équipe.
      const nombresT16 = new Set([chiffres(numeroRetenu), ...(cmd.codePostal == null ? [] : [chiffres(cmd.codePostal)])]);
      if (!L.dommageVisible || L.defautFonctionnel || !vocabulaireFerme(texteLu, VOCABULAIRE_T16, nomsAdmis(), nombresT16))
        return exception('defaut_non_visible', '§3.1 produit défectueux, T16 (défaut non visible)');
      // Un produit reçu : commande et tous ses colis livrés (90).
      if (etat !== 90 || cmd.etatsColis.length === 0 || !cmd.etatsColis.every((c) => c === 90))
        return exception('produit_defectueux_non_livre', '§3.1 produit défectueux, T16 (commande non livrée)');
      if (cmd.remboursement || cmd.retourExistant || cmd.articleRembourse) return exception('commande_deja_traitee', '§3.1 produit défectueux, T16 (déjà traitée)');
      if (cmd.ecartParcelOrderLines === true) return exception('ecart_parcel_lines_autre_intention', '§3.1 dernier paragraphe, R7');
      // Aucun contrôle des articles cités : T16 ne nomme aucun produit, et la comparaison de chaînes refuserait des cas justes ; le risque d'une
      // mauvaise commande est tenu par R6, autre_commande, l'identité et l'état 90. Identité : voie 1, 2 ou 3 (T16 divulgue le n°).
      if (!(voie1 || voie2 || voie3)) return exception('identite_non_confirmee', 'R13 c, C7 (T16 divulgue le n°)');
      return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T16', motif: 'produit_defectueux_photos', regle: '§3.1 produit défectueux, T16 (G1, 2026-11-16)', prenom });
    }
    default:
      return exception('intention_sans_ligne', '§3.1 règle générale');
  }

  // --- T9 : contrôles du §4 point 4 et du §5.3, pour deux manques déclarés comme pour un doute du point 9 ---
  function demanderPrecision(manque: Manque): Sortie {
    diag.etape = 't9';
    t9Candidat = true; // R9 : la lecture d'urgence tourne pour tout candidat T9
    // C6 : T9 est exempt de C6, mais « n° introuvable » (étape 3) reste une exception.
    if (numeroRetenu !== null && e.commandes[numeroRetenu] === undefined) return exception('numero_introuvable', 'C6, §2 étape 3');
    // §4 bis.1 « Information déjà donnée » : jamais demander un n° que le message donne.
    // Le manque du n° compte qu'il soit déclaré par A, par B ou par le doute numero_absent ; un n° connu en base pour ce
    // demandeur (R4) est aussi une information déjà donnée.
    const numeroDemande =
      manque === 'numero_commande' || [e.A?.precisionRequise?.manque, e.B?.precisionRequise?.manque].includes('numero_commande');
    if (numeroDemande && numeroRetenu !== null) return exception('precision_numero_deja_donne', '§4 bis.1, §4 point 7');
    if (numeroDemande && e.numerosConnusBase.length > 0) return exception('precision_numero_deja_donne', 'R4, §4 bis.1');
    if (e.fil.modeleDejaEnvoye === 'T9') return exception('seconde_t9_interdite', '§4 point 5');
    if (e.fil.messagesSortants > 0) return exception('t9_pas_premier_envoi', '§5.3 T9');
    // Vetos du §2.1 et signaux de R8 : la santé d'abord (liste du point 9), puis seules les familles que la reprise peut
    // lever passent (point 9) ; livré non reçu, non.
    if (familles.sante || signauxEffectifs().has('sante')) return exception('veto_sante', '§4 point 4, §5.3 T9');
    // Sous-types de R8, lus chez A et chez B (en divergence, un seul peut le porter) : le lexique peut manquer le signal.
    const sousTypeR8 = [e.A?.sousType, e.B?.sousType].map((st) => sousTypeLu(st ?? null)).find((st) => st !== null);
    if (sousTypeR8 === 'portail_en_echec') return exception('sous_type_portail_en_echec', 'R8 parcours_deja_tente, §5.3 T9');
    if (sousTypeR8 !== undefined) return exception(`sous_type_${sousTypeR8}`, 'R8 veto par les données, §5.3 T9');
    // NUMERO-ABSENT-QUESTION-1201 : pour la question du n° seule (manque `numero_commande`, erreur de préparation ou défaut concordants), la famille et le signal qui SONT la
    // demande ne bloquent pas, comme pour la table (propres[intention], BLOQUE_PAR.T16 sans `defaut`, sansContenuEstLaDemande pour T4) ; toute autre famille ou signal bloque.
    const parNumero = manque === 'numero_commande' && JOIGNABLES_PAR_NUMERO.includes(intention);
    // Cette seule question, pour ces deux intentions, n'est jamais posée à un expéditeur non authentifié ni à un Reply-To différent (R13 a) : l'équipe lit.
    // La T9 des autres intentions (suivi, rétractation, message flou) garde sa règle d'avant.
    if (parNumero && (!e.expediteur.authentifie || e.expediteur.replyToDifferent)) return exception('numero_expediteur_non_verifie', '§4 point 7 (numero_absent), R13 a');
    // Un défaut dont la cliente demande déjà une décision (retour, échange, annulation) : T16 la renverrait à l'équipe après le n° ; la question serait inutile (§4 bis.1).
    if (parNumero && intention === 'produit_defectueux' && !L.remboursement && (L.autreIntentionProuvee || (e.canal === 'formulaire' && categorieCanonique(e.categorie) === CATEGORIE_RETOUR)))
      return exception('defaut_decision_demandee', '§3.1 produit défectueux, T16 (décision demandée)');
    const proprePar = parNumero ? (propres[intention] ?? []) as readonly string[] : [];
    const bloquantes = famillesActives.filter((f) => !FAMILLES_ADMISES_T9.includes(f) && !proprePar.includes(f));
    // Décision de Simon du 2026-11-22 : deux motifs pour mesurer les deux origines de veto_t9 (familles ou signaux ici, vocabulaire fermé plus bas).
    // Même condition que `sansContenuEstLaDemande` (A et B erreur_preparation, un sous-type d'article manquant chacun), recalculée ici : T9 peut être appelée avant sa définition.
    const articleManquantAB = articleManquantLu(e);
    const signauxT9 = [...signauxEffectifs()].filter((sg) => !(parNumero && ((intention === 'produit_defectueux' && sg === 'defaut') ||
      (articleManquantAB && sg === 'colis_recu_sans_contenu'))));
    if (bloquantes.length > 0 || famillesActives.filter((f) => !proprePar.includes(f)).length > 1 || livreNonRecu || signauxT9.length > 0)
      return exception('veto_t9_signal', '§5.3 T9');
    // Liste du point 9 (Simon, 2026-11-06) : une demande de remboursement reste à l'équipe, jamais T9 (lot 2, 2026-11-16). Après la santé
    // et les vetos, pour toutes les T9 (deux manques, doute, numero_absent) ; exception() recalcule l'urgence R9 (t9Candidat), comme pour
    // urgence_prime_sur_precision. Exemption (revue du lot 2) : un verbe de retour du produit ET une lecture `retractation` de A ou de B,
    // seule lecture dont la reprise aboutit à T3 ; sinon la reprise donnerait T10 à T12, une réponse de suivi à une demande de remboursement.
    const retractationLue = [e.A?.intention, e.B?.intention].includes('retractation');
    if (L.remboursement && (L.remboursementSansRetour || !retractationLue))
      return exception('remboursement_demande', '§4 point 4, liste du point 9 (remboursement)');
    if (nonAncres.length > 0) return exception('numero_probable_non_ancre', 'R5');
    if (urgenceR9(false)) return exception('urgence_prime_sur_precision', '§4 point 4, R9');
    const urgentIndice = [e.A?.intention, e.B?.intention].some(
      (i) => i === 'annulation' || i === 'modification' || (i === 'retractation' && L.indiceTemporel),
    );
    if (urgentIndice) return exception('urgence_prime_sur_precision', '§4 point 4', { lecture: true });
    // §4 bis.1 « Question inutile » : jamais face à une lecture erreur_preparation, produit_defectueux ou livre_non_recu, avec
    // ou sans divergence (sonde PE : A = B, même manque). La reprise mènerait à T4, T6 ou T7, interdits après T9 (C11), ou à un
    // défaut que l'équipe lit sans question. Les divergences sortent plus haut (divergence_non_joignable) ; dernier contrôle,
    // il ne remplace aucun autre motif.
    if ([e.A, e.B].some((c) => c !== null && !admiseT9(c.intention) && !(manque === 'numero_commande' && JOIGNABLES_PAR_NUMERO.includes(c.intention))))
      return exception('t9_reprise_impossible', '§4 point 7, §4 bis.1, C11');
    // Revue adverse (2026-11-17) : dernière porte, condition positive : chaque mot dans le vocabulaire fermé de T9. Un mot d'argent absent du lexique
    // (« rembouser », « recréditer », « montant », « reintegro »), une autre langue, un lieu : la demande reste à l'équipe, jamais une question.
    // Placée après les autres contrôles : leur motif (urgence, remboursement, reprise impossible) reste celui de la décision. Sous la garde de lecture
    // (texte masqué, autre écriture, en-tête de la boutique), fin() change déjà tout envoi en l'exception de la base, dont le motif reste.
    if (!(gardeDeLecture && motifDeLaBase !== null) && !vocabulaireFerme(texteLu, parNumero ? VOCABULAIRE_T9_NUMERO : VOCABULAIRE_T9, nomsAdmis())) {
      // Non-réception sans commande identifiée (2026-12-01, r028) : T9 butait sur le vocabulaire fermé (« Bordeaux » après un code postal) et la demande partait à
      // l'équipe. Quand A et B lisent la même intention de suivi (suivi_colis, point_relais), le message dit la non-réception, le n° manque (déclaré par A et B, par un seul, ou par aucun : `numero_absent`,
      // aucun autre doute, premier message d'un fil neuf) et tous les contrôles ci-dessus sont passés (santé, signaux, argent, n° connu ou non ancré), l'e-mail A (T6)
      // ne demande que le n° : il remplace l'exception. Tout autre cas de T9 garde sa route (la reprise d'un suivi mène à T1, T2, T10 à T12, pas à T7).
      const lectureSuivi = e.A !== null && e.B !== null && e.A.intention === e.B.intention && (e.A.intention === 'suivi_colis' || e.A.intention === 'point_relais');
      if (lectureSuivi && manque === 'numero_commande' && (doute === null || doute === 'numero_absent') && sousType === null && familles.nonReception && e.fil.etat === 'NOUVEAU' &&
        !enReprise && numeroRetenu === null && e.numerosConnusBase.length === 0) {
        if (e.fil.t6Envoye) return exception('t6_deja_envoye', '§5.3 T6');
        concordance.push('non_reception_sans_numero');
        diag.concordance = [...concordance];
        return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T6', motif: 'e_mail_a_numero_absent', regle: '§4 e-mail A, T6' });
      }
      return exception('veto_t9_vocabulaire', '§5.3 T9');
    }
    // ARTICLE-MANQUANT-SANS-NUMERO-1202 (décision 47 de Simon du 2026-12-02 : « Oui, un message ») : un article manquant lu par A et B (articleManquantAB) sans aucun n°
    // reçoit UN message (T183 : le n°, les pièces et les deux attestations) au lieu de T9 `numero_commande` puis T4. « Aucun n° » est tenu plus haut, pour tout manque
    // `numero_commande` : n° écrit (precision_numero_deja_donne), connu en base (R4), non ancré (R5) ; aucune commande n'est retenue par l'adresse e-mail (arbitrage 9).
    // Toutes les gardes de T9 ont joué (santé, argent, urgence, expéditeur, vocabulaire fermé, premier message). Ombre seule : route du jour l'exception (MODELES_OMBRE_SEULE).
    if (parNumero && intention === 'erreur_preparation' && articleManquantAB)
      return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T183', motif: 'article_manquant_sans_numero', regle: '§4 n° absent, T183 (décision 47, ARTICLE-MANQUANT-SANS-NUMERO-1202)' });
    const cmdT9 = numeroRetenu === null ? undefined : e.commandes[numeroRetenu];
    return avecEnvoi({
      route: 'modele_brow_x',
      codeMessage: 'T9',
      motif: 't9_precision',
      regle: doute === null ? '§4 T9, §5.3 T9' : `§4 point 7 (${doute}), §5.3 T9`,
      variante: manque,
      prenom: cmdT9 === undefined ? null : prenomPour(cmdT9, premiereVoie(cmdT9)),
    });
  }

  // --- Série 5, T66 : réponse unique à une cliente dont la réclamation est ouverte (D-C4, D-C5) ---
  function reponseReclamation(r: ReclamationLue, prenomT66: string | null): Sortie {
    // T66 déjà partie, lue par la réclamation (L4), dans ce fil, ou dans un autre fil (nos envois récents) : jamais une seconde (revue du 2026-11-21).
    if (r.t66Envoye || e.fil.modeleDejaEnvoye === 'T66' || e.historiqueEnvois.some((h) => h.modele === 'T66'))
      return exception('reclamation_deja_repondue', 'série 5, T66');
    if (r.mailDepuis) return exception('reclamation_mail_futurlog_recu', 'série 5, T66');
    if (numeroFaible && !suiteReclamation) return exception('reclamation_commande_non_ancree', 'série 5, T66');
    const autreDemande = !['suivi_colis', 'livre_non_recu', 'erreur_preparation'].includes(intention) || sousType !== null || familles.annulMod ||
      L.resolution || familleEtrangere(familles, propres[intention] ?? [], livreNonRecu).length > 0 || signauxEffectifs().size > 0;
    if (autreDemande) return exception('reclamation_ouverte_autre_demande', 'série 5, T66');
    if (r.code === 'F1')
      return avecEnvoi({ route: 'flux_1_C', codeMessage: 'T66', motif: 'reclamation_en_cours', regle: 'série 5, T66', variante: 'F1', prenom: prenomT66 });
    if (r.code === 'F2')
      return avecEnvoi({ route: 'flux_3', codeMessage: 'T66', motif: 'reclamation_en_cours', regle: 'série 5, T66', variante: 'F2', prenom: prenomT66 });
    return avecEnvoi({ route: 'flux_4', codeMessage: 'T66', motif: 'reclamation_en_cours', regle: 'série 5, T66', variante: 'F3', prenom: prenomT66 });
  }

  // --- Ligne C : ticket Futurlog puis modèle de réclamation ---
  // Immobilité prouvée par la date du dernier événement lu chez le transporteur (R14 b), aux délais de la ligne C ; COLIS-IMMOBILE-1223 : un jour ouvré de moins en route
  // quand la cliente dit elle-même que son colis n'avance plus.
  function immobilite(c: CommandeLue): ReturnType<typeof immobiliteLue> {
    if (c.suiviTransporteur == null || c.suiviTransporteur.etape === 'inconnu') return null;
    const dit = e.contexte.ticketsFuturlog !== undefined && COLIS_BLOQUE_DIT.some((m) => contient(plier(texteLu), m));
    return immobiliteLue(c.suiviTransporteur, maintenant, { enRoute: dit ? IMMOBILE_N_JO - 1 : IMMOBILE_N_JO, nonEnleve: NON_ENLEVE_N_JO });
  }

  // SUIVI-COLIS-RECLAMATION : `parSuivi` (immobilité lue chez le transporteur) garde les gardes et l'action, change le motif et la règle.
  function ligneC(parSuivi = false): Sortie {
    // F1 ouvre un ticket Futurlog : une erreur de commande y coûte davantage, R6 garde le veto plein (docs/routage.md R6, 2026-11-16).
    if (r6PourF1EtT1) return exception('commande_concurrente_plausible', 'R6 (F1, T1 : veto plein)', { lecture: false });
    // Un remboursement demandé avec le colis bloqué : T2 n'en dirait pas un mot. L'IA répond à toute la demande, l'équipe tranche l'argent et la réclamation.
    // RENVOI-SUIVI-1223 : le colis renvoyé est lui aussi bloqué. Une réclamation a déjà eu lieu : une personne décide de la suite, l'IA peut répondre.
    if (numeroRetenu !== null && e.commandes[numeroRetenu]?.renvoi === true) return exception('etat_sans_ligne', '§3.1 ligne C, commande déjà renvoyée (RENVOI-SUIVI-1223)');
    if (L.remboursement && e.contexte.ticketsFuturlog !== undefined) return exception('etat_sans_ligne', '§3.1 ligne C, remboursement demandé (COLIS-IMMOBILE-1223)');
    if (e.contexte.ticketF1 === 'ambigu') return exception('ecriture_futurlog_ambigue', '§6');
    // COLIS-IMMOBILE-1223 : jamais un second ticket pour la même commande, y compris quand le premier vient de l'équipe.
    const tickets = numeroRetenu === null ? undefined : e.contexte.ticketsFuturlog?.[numeroRetenu];
    if (tickets === 'ouvert' || tickets === 'recent') return exception('ticket_futurlog_existant', '§3.1 ligne C, un ticket Futurlog porte déjà la commande (COLIS-IMMOBILE-1223)');
    if (tickets === 'inconnu') return exception('tickets_futurlog_non_relus', '§3.1 ligne C, relevé des tickets Futurlog trop ancien (COLIS-IMMOBILE-1223)');
    if (parSuivi) {
      return avecEnvoi({
        route: 'flux_1_C',
        codeMessage: 'T2',
        motif: 'colis_immobile_suivi_lu',
        regle: '§3.1 ligne C, F1 puis T2, immobilité lue chez le transporteur (SUIVI-COLIS-RECLAMATION)',
        actions: ['F1'],
        // Tickets non lus (rejeu), ou colis jamais pris en charge (T2 le dirait « bloqué en cours d'acheminement ») : en ombre seule, comme avant COLIS-IMMOBILE-1223.
        ombreSeule: (tickets !== 'aucun' && tickets !== 'ancien') || (numeroRetenu !== null && e.commandes[numeroRetenu]?.suiviTransporteur?.etape === 'preparation'),
      });
    }
    return avecEnvoi({
      route: 'flux_1_C',
      codeMessage: 'T2',
      motif: 'colis_immobile_reclamation',
      regle: '§3.1 ligne C, F1 puis T2',
      actions: ['F1'],
    });
  }

  function articlesHorsCommande(cites: string[], lignes: string[]): boolean {
    const l = lignes.map(plier);
    return cites.some((a) => {
      const p = plier(a);
      return !l.some((x) => x.includes(p) || p.includes(x));
    });
  }

  // Première voie d'identité (C7, R13) : même e-mail, expéditeur authentifié, sans Reply-To différent.
  function premiereVoie(c: CommandeLue): boolean {
    return c.emailIdentique && e.expediteur.authentifie && !e.expediteur.replyToDifferent;
  }

  function prenomPour(c: CommandeLue, voie1: boolean): string | null {
    if (!voie1 || c.prenom === null) return null;
    const p = plier(c.prenom);
    if (p === '' || /\d|@/.test(c.prenom) || MOTS_COMMERCIAUX.includes(p)) return null;
    const dansTexte = jetons(plier(uniteBrute)).includes(p);
    const dansAffichage = e.expediteur.nomAffichage !== null && jetons(plier(e.expediteur.nomAffichage)).includes(p);
    return dansTexte || dansAffichage ? c.prenom : null;
  }

  // --- Envoi : cadence (C2, C14), T1, modes (a) et (b) ---
  function avecEnvoi(p: {
    route: Route;
    codeMessage: CodeMessage;
    motif: string;
    regle: string;
    actions?: CodeAction[];
    prenom?: string | null;
    variante?: string | null;
    ombreSeule?: boolean; // SUIVI-COLIS-1202 : règle nouvelle en ombre seule, route du jour toujours l'exception
  }): Sortie {
    const code = p.codeMessage;
    // C11, §5.3 T9 : après T9, jamais un message de nature « demande » (NATURE_APRES_T9, core/route/types.ts, source unique : T4, T6, T7, T16) ;
    // les réponses de la route reprise restent permises, une fois : T1, T3, F1 puis T2, et T10, T11, T12 (suivi, branchés le 2026-11-15 : la reprise
    // d'un suivi dont le n° manquait aboutit à la ligne A, B ou point relais). T9 a sa garde propre (seconde_t9_interdite).
    // Étape suite (directive de Simon du 2026-11-23 après-midi : « jamais deux questions » n'est plus une raison de rendre la main) : la demande qui débloque
    // le dossier part, sous les gardes de la suite (même modèle, plafond), en ombre tant que `suite_envoi` n'est pas `envoi`.
    // NUMERO-ABSENT-QUESTION-1201 : exemptés, T4 et T16 après un T9 qui n'a demandé que le n° (variante `numero_commande`) : la demande de photos ou de justificatifs
    // est une autre demande que le n° déjà obtenu, pas une seconde question sur le même manque. Toute autre variante (ou inconnue) garde seconde_demande.
    const apresNumero = (code === 'T4' || code === 'T16') && apresT9Numero;
    if ((e.fil.etat === 'EN_ATTENTE_PRECISION' || e.fil.modeleDejaEnvoye === 'T9') && code !== 'T9' && NATURE_APRES_T9[code] === 'demande' && !apresNumero) {
      if (!enSuite) return exception('seconde_demande', 'C11, §5.3 T9');
      parSuite = true;
    }
    // T66 : route du jour ouverte seulement par le réglage `reponse_reclamation_en_cours` à `auto` (D-C4), coupé par défaut.
    // T150 (SUIVI-LIVRE-1126) : ombre seule, route du jour toujours l'exception (MODELES_OMBRE_SEULE), aucun réglage ne l'ouvre.
    const bloqueAujourdhui = brouillonFerme(code, e.contexte.brouillonsOuverts ?? []) || (code === 'T66' && e.contexte.reponseReclamationActive !== true) ||
      MODELES_OMBRE_SEULE.includes(code) || p.ombreSeule === true;
    const recuLe = recuLeDe(e.messages, maintenant);
    // D14 : un passage peut tourner un jour férié, mais Futurlog n'y enlève rien ; T1 attend sans compteur le passage suivant
    // d'un jour ouvré (A0), où la décision est recalculée. Ni exception ni « après enlèvement ».
    if (code === 'T1') {
      const jour = partiesParis(maintenant);
      if (!estJourOuvre(jour.annee, jour.mois, jour.jour))
        return aucuneAction('t1_report_jour_non_ouvre', '§5.3 T1, C2 (Brow.X, 2026-11-10, point 14)');
    }
    // Mode (b) : brouillon T1 au passage de 11 h seulement ; un passage inconnu (null) n'est pas un accord.
    if (code === 'T1' && e.contexte.mode === 'b' && e.contexte.passage !== '11h')
      return exception(e.contexte.passage === '19h30' ? 'brouillon_t1_a_16h' : 'brouillon_t1_hors_11h', '§4 bis.2 point 3, §5.3 T1');
    const { rangDansPassage: rang, plafondParPassage: plafond } = e.contexte;
    let envoi: Date;
    if (code === 'T1') {
      // T1 garde ses gardes : jour ouvré, jamais après l'enlèvement, ni après un report de cadence.
      envoi = prochainEnvoi(maintenant, recuLe, true);
      if (!memeJourParis(envoi, maintenant) || minutesDansLaJournee(envoi) > ENLEVEMENT_AU_PLUS_TARD_MIN)
        return exception('t1_apres_enlevement', '§5.3 T1, C2');
      if (rang !== null && plafond !== null && rang > plafond) {
        envoi = prochainPassage(envoi, recuLe, true);
        // C14 : « T1 avant l'enlèvement inchangé » ; un report qui dépasse l'enlèvement est une exception, jamais un T1 du lendemain.
        if (!memeJourParis(envoi, maintenant) || minutesDansLaJournee(envoi) > ENLEVEMENT_AU_PLUS_TARD_MIN) return exception('t1_apres_enlevement', '§5.3 T1, C14');
      }
    } else envoi = dateEnvoi(maintenant, recuLe, rang, plafond);
    // Arbitrage de l'orchestrateur (2026-11-17, après la mesure D du tour 4) : la porte « vocabulaire fermé » du suivi (tour 3, suiviFerme)
    // est retirée ; elle retenait des réponses justes pour une signature, « lundi » ou « plusieurs jours ». R6 tient par le fait (bloc R6 :
    // toute autre commande active garde l'exception, quel que soit le texte) et par le lexique plusieursCommandesEvoquees en second filet.
    const actionsNonMessage = p.actions ?? [];
    return fin({
      route: p.route,
      routeAujourdhui: bloqueAujourdhui ? 'exception' : p.route,
      modele: MODELES[code],
      codeMessage: code,
      actions: actionsNonMessage,
      motif: p.motif,
      regle: p.regle,
      urgente: false,
      prenom: p.prenom ?? null,
      variante: p.variante ?? null,
      envoiAuPlusTot: envoi.toISOString(),
    });
  }

  // L'objet porte-t-il un marqueur (R12 b) ?
  function objetAMarqueur(objet: string): boolean {
    const l = lire(objet);
    return Object.values(l.familles).some(Boolean) || l.signaux.size > 0;
  }
}

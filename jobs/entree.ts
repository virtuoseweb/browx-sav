// Construction de l'Entree du routeur pour un fil Gmail, en mode ombre (docs/routage.md §2, R1, R4, R11, R13, R14).
// Fonctions pures : aucune lecture réseau ni base ici, jobs/passage.ts leur passe ce qu'il a lu.
//
// Règle : une valeur qu'on ne sait pas lire en ombre prend la valeur PRUDENTE, celle qui mène à une exception plutôt
// qu'à une action. En ombre rien ne part, mais la décision mesurée doit être celle qu'aurait prise le service en autonomie :
// une valeur optimiste ferait passer pour sûre une action que le service n'aurait pas pu prouver.
//
// Champ de l'Entree             Source, ou valeur par défaut
// contexte.maintenant           instant du passage
// contexte.mode                 'a' : mode du lancement (§4 bis.2)
// contexte.passage              créneau de Paris du passage ; null pour un passage forcé hors créneau (le brouillon T1 refuse null)
// contexte.fermetureDeclaree    false : sans effet depuis D14 (R15 b)
// contexte.rangDansPassage      rang du fil dans le passage
// contexte.plafondParPassage    p.stocke, que jobs/passage.ts laisse à null, volontairement : le rang du fil n'est pas le rang
//                               d'envoi (fils écartés, déjà décidés ou en exception comptés, T1 reporté devenu exception sans
//                               brouillon). C14 vit dans jobs/actions.ts, sur les envois réels du passage, T1 d'abord, brouillons
//                               exclus (plafond_envois_passage, store/db.ts ; R15 c)
// contexte.ticketF1             tickets F1 des commandes lues (table tickets, store/db.ts, resumerTicketsF1) : une issue inconnue
//                               (prevu, ambigu) sur l'une d'elles donne 'ambigu', sinon un ticket créé 'confirme', sinon null. Rejeu : null, sauf rejeu chaîné (EtatSimule)
// contexte.rebondNotreEnvoi     false : le routeur ne le lit pas ; un rebond reçu après notre envoi est reconnu par rebondApresNotreEnvoi (lot E) dans
//                               la branche deja_decide de jobs/passage.ts, qui écrit l'exception R15 a (store/rebonds.ts)
// contexte.ticketF1Ouvert       même lecture : un ticket F1 non en échec (aucune fermeture connue). Lu seulement sous
//                               rebondNotreEnvoi, figé à false : sans effet (aucune exception urgente R15 a) tant que nos rebonds ne
//                               sont pas reconnus (phase 3). Rejeu : false, sauf rejeu chaîné (EtatSimule)
// canal                         formulaire si le premier message de l'unité vient du formulaire Shopify ; reponse_dans_fil si
//                               l'équipe a écrit avant l'unité ; sinon email
// categorie                     champ catégorie du formulaire (eval/extract.ts, parserFormulaire), sinon null. Un libellé inconnu,
//                               ou le format actuel (champ n° présent) sans catégorie, donne formulaireNonConforme : jobs/passage.ts
//                               en fait l'exception formulaire_non_conforme sans router (le type Exclusion mène au silence)
// objet                         objet du premier message de l'unité ; '' pour un formulaire (R12 a : objet de formulaire exclu)
// messages                      unité classée (R1) : messages du client après le dernier message de l'équipe qui les précède, hors
//                               notifications, listes et messages Futurlog s'il en reste un autre (eval/extract.ts, exclusionDuMessage) ;
//                               seule une citation finale est retirée (retirerCitationFinale), jamais la signature (R12 c : un « PS »
//                               reste lu) ; pour un formulaire, champ n° de commande puis message
// texteMasque                   blocs masqués du HTML des messages de l'unité sans text/plain (connectors/gmail.ts) ; un message
//                               avec text/plain n'en a pas : le connecteur ne garde pas son HTML (limite, R2.1)
// piecesJointes                 messages de l'unité qui portent une pièce (connectors/gmail.ts)
// imagesEnLigneKo               images en ligne (image/*) des messages de l'unité, en Ko arrondis au-dessus ; taille inconnue ou nulle : PIECE_MIN_KO + 1
//                               (prudent : une pièce). R12 d : au-dessus de 30 Ko, une pièce, pour tous les flux (lot conversation L2, D-C8)
// exclusion                     [SPAM] dans l'objet, puis eval/extract.ts (futurlog, notification, liste de diffusion) quand le fil
//                               n'a aucun autre message client
// expediteur.adresseBrowX       l'identité du demandeur est une adresse Brow.X (la boîte ou son domaine, estAdresseBrowX) : R11 b. Seul un formulaire
//                               au Reply-To Brow.X la porte : un e-mail libre d'une adresse Brow.X, ou au libellé SENT, est un message de l'équipe,
//                               jamais dans l'unité
// expediteur.authentifie        R13 a, authentifieParGoogle sur chaque message de l'unité, tous du même demandeur : e-mail libre,
//                               domaine du From ; formulaire, shopify.com (l'identité vient alors du Reply-To, qui est aussi le
//                               destinataire). Un message usurpé ou d'un autre demandeur dans l'unité : non authentifié
// expediteur.replyToDifferent   e-mail libre : Reply-To présent et différent du From ; formulaire : false (le Reply-To est l'identité)
// expediteur.nomAffichage       nom du From d'un e-mail libre ; null pour un formulaire (expéditeur shopify.com)
// fil.etat                      HUMAIN si l'équipe a écrit dans le fil, avant ou après l'unité, hors nos propres envois (§2 étape 2 : un
//                               message sortant dont le Message-ID, ou l'id Gmail rendu, figure dans la table envois est le nôtre ;
//                               estNotreEnvoi) ; sinon AUTO ou NOUVEAU (fil.etat, suite)
// fil.messagesSortants          messages sortants avant l'unité, les nôtres compris (T9 premier envoi, R2.3)
// fil.etat (suite)              AUTO dès qu'un envoi du fil, autre que T9, est constaté (etatApresEnvoi) : la réponse de la cliente est une
//                               exception (reponse_apres_modele), jamais un nouveau cas ; t6Envoye : ce code est T6
// fil.etat (attente)            lot conversation L2 (D-C1) : l'attente de la conversation du dossier du fil (EtatStocke.conversation, lue par
//                               store/dossiers.ts), dans le même fil, quand le dernier envoi est le modèle attendu : T6 donne
//                               EN_ATTENTE_NUMERO_COMMANDE, T4 avec la commande du dossier JUSTIFICATIFS_DEMANDES (flux_3), T7 avec la commande
//                               ATTESTATION_ATTENDUE (flux_4) ; numeroDossier et dossier suivent. HUMAIN et VALIDE_HUMAIN priment (etatDAttente)
// fil.etat (précision)          REPRISE-APRES-DEMANDE-1203 : sous l'étape suite seule (ParametresEntree.parcours.suite), dernier envoi T9 et attente T9
//                               de la conversation : EN_ATTENTE_PRECISION avec fil.precisionVariante (decisions.variante de la dernière T9) et
//                               fil.messageOrigine (unité décidée avant notre T9, relue dans le fil Gmail par origineDeLaDemande, jamais écrite) ;
//                               ParametresEntree.demande absente, suite coupée, HUMAIN ou VALIDE_HUMAIN : état d'avant, null et null
// contexte.reclamations         lot L2 (D-C4) : réclamations ouvertes des n° cités ou connus (EtatStocke.reclamations) ; absentes : aucune
// contexte.brouillonsOuverts   lot V4 : réglage `brouillons_ouverts` (ParametresEntree.brouillonsOuverts, lu par store/modeles.ts : absent en base = T19 à T22 ouverts) ; vide : fermés (brouillonFerme)
// contexte.fluxCoupes, suitePiecesSansValidation, valeursRenseignees   Simon, 2026-11-22 : ParametresEntree.parcours (interrupteurs des flux, suite des pièces, valeurs renseignées)
// contexte.retourCoupe        F9-TICKET-RETOUR-1202 : ParametresEntree.parcours.retourCoupe (`geste_retour` coupé) ; absent : T180 comme avant
// contexte.renvoiSurManque      lot V2 : réglage `renvoi_sur_manque_lignes` ouvert (ParametresEntree.renvoiSurManque) ; absent : fermé, T4 comme avant
// contexte.reponseReclamationActive, contexte.clotureFormuleActive : réglages `reponse_reclamation_en_cours` et `cloture_sur_remerciement`
//                               (ParametresEntree.reglages) ; la clôture exige aussi la conversation au repos. Absents : coupés
// fil.modeleDejaEnvoye          code du dernier envoi constaté (statut envoye) du fil, table envois (store/db.ts, envoisDuFil). Rejeu : null, sauf rejeu chaîné (EtatSimule).
//                               Nos envois reconnus dans le fil, C11 et la seconde T9 lisent cette valeur sur le chemin réel
// fil.envoiAmbigu               un envoi du fil à l'issue inconnue (prevu, ambigu) : { messageSortantDansFil: false } (exception, jamais un
//                               second envoi ni le silence) ; jobs/actions.ts a cherché notre Message-ID dans le fil au début du
//                               passage : trouvé, l'envoi est devenu envoye ; ce qui reste n'y est pas. Rejeu : null
// fil (autres champs)           null ou false : aucun dossier, validation ni brouillon lus (valeurs vraies, pas supposées)
// A, B                          sorties des classifieurs ; null si en échec (exception classification_absente)
// commandes                     n° cités : Shopify par nom et Futurlog relu dans le passage (commandeLue, table plus bas)
// autresCommandes               Shopify, même e-mail sur 60 jours, état Futurlog du passage (autreCommande)
// numerosConnusBase             n° extraits des décisions du même demandeur (haché) sur 60 jours, et des autres fils du même
//                               demandeur dans le passage (R4) ; lus par jobs/passage.ts
// historiqueEnvois              envois au même demandeur (haché) OU sur une commande lue du fil, sur 60 jours, envoyés, tentés ou planifiés
//                               (store/db.ts, envoisRecents ; R4 et doublon 7 jours par (demandeur, commande)) ; modele = code du
//                               message, ilYaJours fractionnaire depuis l'envoi (ou l'intention). Une ligne planifiée d'un autre fil
//                               compte comme un envoi (Simon, 2026-11-11). Rejeu : [], sauf rejeu chaîné (EtatSimule)
// doublons                      fils du même demandeur, du même n° (une absence de n° vaut tout n°) et de même intention A dans le
//                               passage (R4, R11 e), calculerDoublons : groupés sans l'authentification, l'élu pris parmi les
//                               fils authentifiés s'il y en a ; jobs/passage.ts route chaque fil non authentifié d'un groupe
//                               comme un fil seul, puis le sort en exception doublon_non_authentifie (urgence R9 gardée)
// corroboration                 false (prudent) : R13 c non lu
import type { DescriptionPiece, PhotoRecue } from '../core/route/pieces.ts';
import type { ReclamationLue } from '../core/route/types.ts';
import type { LectureSuite, ReglagesSuite } from '../core/suite.ts';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import type { ExpeditionFuturlog, LigneFuturlog } from '../connectors/futurlog.ts';
import type { CommandeShopify } from '../connectors/shopify.ts';
import { ETAT_LIVRE } from '../core/suivi-reclamation.ts';
import { faitDeSuivi } from '../core/suivi-transporteur.ts';
import { MENTION_PIECE, citationDeLaBoutique, enteteDeCitationA, estPiedDeMessagerie, normaliserEspaces, stripQuoted } from '../core/anonymize.ts';
import { PIECE_MIN_KO, PREFIXES_REPONSE, estObjetNotification, partNonLatine, remerciementSeul } from '../core/route.ts';
import { CONVERSATION_INITIALE, RELANCE_DE, apresEnvoi, apresReponse, auReposPourFormule, conversationLue, echeancesSimulees, repriseDuNumero } from '../core/conversation.ts';
import type { Delais, EtatConversation, RefusEnvoi } from '../core/conversation.ts';
import { MARQUEUR_ZENDESK, SANS_REGLAGE, lireCorpsFuturlog } from '../core/futurlog-mail.ts';
import { constatDuCorps } from '../core/futurlog-constat.ts';
import type { ConstatFuturlog } from '../core/futurlog-constat.ts';
import type { ReglagesMailFuturlog, SectionLue, StatutMailFuturlog } from '../core/futurlog-mail.ts';
import { estJourOuvre, partiesParis } from '../core/route/calendrier.ts';
import type { NomPassage } from '../core/route/calendrier.ts';
import { chiffres, formaterNumero, numerosEcrits, numerosStricts } from '../core/route/numero.ts';
import type {
  AutreCommande, Canal, CommandeLue, Contexte, Entree, EtatFil, Exclusion, Expediteur, Manque, Message, Sortie, SortieClassifieur,
} from '../core/route/types.ts';
import { MANQUES } from '../core/route/types.ts';
import { estFormulaire, estRebond, estReponseAutomatique, exclusionDuMessage, parserFormulaire } from '../eval/extract.ts';
import { emailProche, extraireFaits, numeroBoucheTrou } from '../core/faits.ts';
import type { Fait, MessageCliente } from '../core/faits.ts';
import { codeLu } from '../store/db.ts';
import type { EnvoiLu, Observation, VueColis } from '../store/db.ts';
import type { AuteurMessage, RaisonEcart } from '../store/schema.ts';

const JOUR_MS = 86_400_000;
const NUMEROS_MAX = 3; // au-delà de deux n°, le routeur sort déjà en exception deux_numeros : inutile de tout lire

// --- Adresses de l'équipe ---

// Webmails : leur domaine n'est jamais celui de Brow.X, même si la boîte SAV y était hébergée.
const WEBMAILS = new Set(['gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'hotmail.fr', 'live.fr', 'yahoo.fr', 'yahoo.com', 'orange.fr', 'free.fr']);

const domaine = (adresse: string): string => adresse.slice(adresse.lastIndexOf('@') + 1);

// R11 b : la liste des adresses Brow.X n'est pas recueillie (question 22) ; lecture prudente, tout le domaine de la boîte SAV.
export function estAdresseBrowX(adresse: string, boite: string): boolean {
  const a = adresse.toLowerCase();
  const b = boite.toLowerCase();
  return a === b || (!WEBMAILS.has(domaine(b)) && domaine(a) === domaine(b));
}

// Message de NOTRE côté : adresse Brow.X, ou envoyé depuis la boîte (libellé SENT), alias d'un autre domaine compris.
export const deNotreCoteBrut = (m: MessageGmail, boite: string): boolean => estAdresseBrowX(m.de.adresse, boite) || m.labelIds.includes('SENT');

// Accusé de réception AUTOMATIQUE de notre côté (directive de Simon, 2026-11-23 : « le message auto était juste pour répondre rapidement au client mais le
// vrai travail commence et il est à faire ») : un message de notre côté qui porte un en-tête de réponse automatique (liste fermée, eval/extract.ts
// estReponseAutomatique : Auto-Submitted autre que « no », X-Autoreply, X-Autorespond, Precedence auto_reply, objet de réponse automatique), ou dont la
// partie ÉCRITE (citations retirées, stripQuoted : une vraie réponse de l'équipe qui cite l'accusé reste l'équipe) contient TOUTES les phrases d'accusé
// (ACCUSES_PAR_DEFAUT, réglage `accuses_automatiques` non encore lu en base : ACCUSES-REGLAGE-NON-LU, tasks/todo.md). Ce n'est PAS « l'équipe a écrit » :
// ni gel `fil_humain`, ni message sortant compté, ni réponse de l'équipe au sens du rejeu, ni annulation `nouveau_message` d'un envoi planifié. Un
// brouillon n'en est jamais un. Inchangé : un message automatique ou un rebond venant de l'EXTÉRIEUR n'est jamais une demande (candidats d'analyserFil),
// et n'est jamais un accusé (il ne vient pas de notre adresse).
// Phrases exactes de l'accusé réel de la boutique (2026-11-23). Comparées pliées (accents, casse) et SANS aucun séparateur : une espace fine
// insécable ou l'espace avant le point (« ouvrés . ») donnent la même forme. Une signature humaine qui porte les horaires reste l'équipe.
// Mesure du 2026-11-23 sur 289 envois réels de la boîte : les 144 accusés portent tous l'en-tête de réponse automatique (reconnus sans phrase) ; l'ancienne
// phrase « réponse sous 2 jours ouvrés » n'en reconnaissait aucun et la phrase des horaires seule marquait à tort 2 réponses humaines. Les phrases ne sont
// donc qu'un filet (accusé sans en-tête) : texte exact de l'accusé, et TOUTES doivent être présentes.
export const ACCUSES_PAR_DEFAUT: readonly string[] = ['Nous avons bien reçu votre message et notre équipe vous répondra dans les meilleurs délais', 'Nous nous efforçons de répondre à toutes les demandes sous 2 jours ouvrés'];
export function estAccuseAutomatique(m: MessageGmail, boite: string, phrases: readonly string[] = ACCUSES_PAR_DEFAUT): boolean {
  return deNotreCoteBrut(m, boite) && porteAccuse(m, phrases);
}
// Le contenu seul (en-tête automatique, ou texte exact de l'accusé), sans dire de quel côté il vient (ACCUSE-AUTOMATIQUE-1222 : l'application, qui
// connaît l'auteur, l'affiche « Réponse automatique » au lieu de « Équipe, dans Gmail »).
export function porteAccuse(m: MessageGmail, phrases: readonly string[] = ACCUSES_PAR_DEFAUT): boolean {
  if (m.labelIds.includes('DRAFT')) return false;
  if (estReponseAutomatique(m)) return true;
  if (phrases.length === 0) return false;
  const t = plierAccuse(stripQuoted(normaliserEspaces(m.texte)));
  const plis = phrases.map(plierAccuse).filter((x) => x !== '');
  return plis.length > 0 && plis.every((x) => t.includes(x));
}
const plierAccuse = (t: string): string => t.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

// Message de l'équipe : de notre côté, hors accusé de réception automatique (estAccuseAutomatique).
export const deLEquipe = (m: MessageGmail, boite: string, phrases: readonly string[] = ACCUSES_PAR_DEFAUT): boolean =>
  deNotreCoteBrut(m, boite) && !estAccuseAutomatique(m, boite, phrases);

// Nos envois (table envois : prevu, envoye, ambigu) : un message sortant dont le Message-ID, ou l'id Gmail rendu à l'envoi, y figure
// est NOTRE envoi, pas une intervention humaine (§2 étape 2 : seul un message sortant dont le Message-ID n'est pas au journal prouve
// qu'un humain a répondu). Gmail peut ne pas garder le Message-ID choisi (routage §10 question 16, non vérifiée) : l'id Gmail le
// reconnaît pour un envoi constaté ; pour un envoi ambigu (sans id), seul le Message-ID.
export interface NosEnvois {
  messageIds: Set<string>;
  gmailIds: Set<string>;
  // Réponses d'attente automatiques (MESSAGES_ATTENTE, lot 5 du 2026-11-16), sous-ensemble des deux ensembles ci-dessus : Message-ID normalisés et
  // ids Gmail. Lu par controlerFilManuel seul (jobs/envoi-manuel.ts) ; absent : aucune.
  attente?: { messageIds: Set<string>; gmailIds: Set<string> };
}

const idNormalise = (id: string): string => id.trim().toLowerCase();

export const SANS_NOS_ENVOIS: NosEnvois = { messageIds: new Set(), gmailIds: new Set() };

// `attente` : identifiants mêlés (Message-ID et ids Gmail) des réponses d'attente, comme store/db.ts les résume (resumerEnvoisDuFil) ; chacun n'est
// retenu que s'il figure aussi parmi nos envois (jamais une attente qui ne serait pas un des nôtres).
export function nosEnvois(lus: { messageIds: string[]; gmailIds: string[]; attente?: string[] } | null): NosEnvois {
  if (lus === null) return SANS_NOS_ENVOIS;
  const messageIds = new Set(lus.messageIds.map(idNormalise));
  const gmailIds = new Set(lus.gmailIds);
  const attente = lus.attente ?? [];
  return {
    messageIds, gmailIds,
    attente: {
      messageIds: new Set(attente.map(idNormalise).filter((id) => messageIds.has(id))),
      gmailIds: new Set(attente.filter((id) => gmailIds.has(id))),
    },
  };
}

export const estNotreEnvoi = (m: MessageGmail, nos: Pick<NosEnvois, 'messageIds' | 'gmailIds'>): boolean =>
  nos.gmailIds.has(m.id) || (m.entetes['message-id'] !== undefined && nos.messageIds.has(idNormalise(m.entetes['message-id'])));

// Lot E (rupture 15, h12/auto-futurlog.md D-F8) : id Gmail du premier rebond reçu après le dernier de nos envois (service ou application, `nos`
// fusionné) et que la cliente n'a pas suivi d'un message : l'adresse ne fonctionne plus, notre envoi n'est pas arrivé. Un rebond d'avant notre envoi
// n'en est pas un (il ne dit rien de lui), un fil sans envoi de nous non plus, et dès que la cliente écrit de nouveau elle est joignable. Les
// messages sont lus par date (puis ordre du fil) ; un brouillon n'est pas un message. Un id, jamais un texte ni une adresse.
export function rebondApresNotreEnvoi(fil: FilGmail, nos: Pick<NosEnvois, 'messageIds' | 'gmailIds'>, boite: string): string | null {
  const ms = fil.messages.map((m, i) => ({ m, i })).filter((x) => !x.m.labelIds.includes('DRAFT'))
    .sort((a, b) => (a.m.date - b.m.date) || (a.i - b.i)).map((x) => x.m);
  const dernierEnvoi = ms.findLastIndex((m) => estNotreEnvoi(m, nos));
  if (dernierEnvoi < 0) return null;
  const apres = ms.slice(dernierEnvoi + 1);
  const rebond = apres.findIndex((m) => estRebond(m) && !estNotreEnvoi(m, nos));
  if (rebond < 0) return null;
  const suivi = apres.slice(rebond + 1).some((m) => !estRebond(m) && !estReponseAutomatique(m) && !deNotreCoteBrut(m, boite));
  return suivi ? null : apres[rebond]!.id;
}

// Une de nos réponses d'attente automatiques (MESSAGES_ATTENTE) : seule exception à « jamais deux réponses » pour l'envoi de l'équipe.
export const estNotreAttente = (m: MessageGmail, nos: NosEnvois): boolean => nos.attente !== undefined && estNotreEnvoi(m, nos.attente);

// Lot E1 : auteur du dernier message du fil lu (un code, jamais un texte), pour le seul classement de l'équipe : aucune décision du service n'en
// dépend. Ne sont pas des messages : un brouillon (DRAFT : le texte d'un envoi manuel attend dans un brouillon de la boîte) et une réponse
// automatique (absence), de la cliente comme de la boîte SAV (répondeur Workspace : sinon chaque demande sortirait seule de « À vous ») ; nos
// envois ne portent pas d'en-tête de réponse automatique, et un envoi connu n'est jamais écarté ; un rebond reste le dernier message (`inconnu` :
// la demande reste « À vous »). `nos` :
// envois connus du fil, ceux du service ET les envois manuels de l'application (store/dernier-auteur.ts) : `service`. Un message de l'équipe
// (deLEquipe) qui n'en est pas un est une réponse tapée dans Gmail (`equipe`) seulement s'il est adressé (To) à une cliente du fil (expéditrice
// d'un message hors équipe, ou Reply-To d'un formulaire) ; un transfert, une note interne ou un message boîte vers boîte : `inconnu`.
// Expéditeur illisible, date absente ou fil vide : `inconnu`. Les adresses ne sont comparées qu'en mémoire, jamais écrites.
export function auteurDuDernierMessage(fil: FilGmail, boite: string, nos: NosEnvois): { auteur: AuteurMessage; le: Date | null } {
  // Un accusé de réception automatique de notre côté (estAccuseAutomatique, phrases comprises) n'est pas un message non plus.
  const ms = fil.messages.filter((x) => !x.labelIds.includes('DRAFT') && !(estReponseAutomatique(x) && !estRebond(x) && !estNotreEnvoi(x, nos))
    && !(estAccuseAutomatique(x, boite) && !estNotreEnvoi(x, nos)));
  const m = ms.at(-1);
  if (m === undefined) return { auteur: 'inconnu', le: null };
  const le = Number.isFinite(m.date) && m.date > 0 ? new Date(m.date) : null;
  if (estNotreEnvoi(m, nos)) return { auteur: 'service', le };
  if (deLEquipe(m, boite)) {
    const clientes = new Set(ms.filter((x) => !deNotreCoteBrut(x, boite) && !estRebond(x))
      .map((x) => (estFormulaire(x) ? x.repondreA?.adresse ?? '' : x.de.adresse).trim().toLowerCase()).filter((a) => a !== '' && !estAdresseBrowX(a, boite)));
    return { auteur: m.a.some((d) => clientes.has(d.adresse.trim().toLowerCase())) ? 'equipe' : 'inconnu', le };
  }
  if (estRebond(m) || m.de.adresse.trim() === '' || le === null) return { auteur: 'inconnu', le };
  return { auteur: 'cliente', le };
}

// --- Analyse du fil ---

// Raisons d'un fil écarté : liste fermée de store/schema.ts (RAISONS_ECART, contrainte de la table `ecartes`, lot L16).
export type Ecart = RaisonEcart;

// Lecture du texte (diagnostic, 2026-11-15) : messages dont le texte vient de sous un en-tête de la boutique (P1), blocs masqués exemptés du veto
// R2.1 parce qu'ils sont dans l'original cité de la boutique (P2). Des comptes, jamais un texte.
export interface LectureTexte {
  sousEnteteBoutique: number;
  masquesDansOriginal: number;
  nonLatineRetiree: number; // lettres non latines que la base lisait et que la lecture retire, sur l'unité (somme des TexteLu)
}

export interface FilAnalyse {
  filId: string;
  dernierMessage: string; // id Gmail du dernier message de l'unité : clé de la décision
  recuLe: number; // ms du dernier message de l'unité
  canal: Canal;
  categorie: string | null;
  objet: string;
  messages: Message[];
  texteMasque: string;
  // Un masque sans place dans l'unité (règle de style : elle peut cacher par classe un texte que la conversion voit comme visible ; HTML trop
  // long ; caractères invisibles ; masque non situé) : le texte « visible » n'est pas sûr, il n'est transmis à aucun appel de vue (P5).
  masqueSansPlace: boolean;
  lecture: LectureTexte;
  // RELANCE-NOUVEAU-FIL-1219 : aucun message de notre côté dans le fil avant l'unité, et un message de l'unité cite, sous un en-tête de citation, un
  // message envoyé d'une adresse de la boutique (citeUnMessageDeLaBoutique). Posé seulement à true ; jamais pour un formulaire.
  citeBoutique?: true;
  piecesJointes: number;
  // PIECE-JOINTE-OMBRE-1203 : chaque message de l'unité qui porte une pièce la décrit, et toutes sont des images (hors e-mail joint). Posé seulement à true.
  piecesImagesSeules?: true;
  // Tailles des images en ligne de l'unité, en Ko (R12 d, lot conversation L2) ; absent : aucune lue (fils construits hors analyserFil).
  imagesEnLigneKo?: number[];
  // Noms de fichier des pièces de l'unité, en mémoire seulement : retirés du texte et de l'objet transmis aux modèles (texteClassifieur).
  nomsPieces?: string[];
  // Un message du fil (pas seulement de l'unité) porte une pièce jointe : le nom des pièces est alors retiré du texte transmis aux modèles, même
  // d'une réponse sans pièce qui cite l'ancien message (« [image: nom] », objet « Re: Photo nom »). Absent : faux.
  pieceDansLeFil?: boolean;
  piecesDecrites?: DescriptionPiece[]; // pièces de l'unité, sans leur nom (lecture des pièces par l'IA) ; absent : aucune décrite
  // PIECES-RECOURS-OUVERTES (2026-11-24) : images en ligne de l'unité au-dessus du seuil R12 d (PIECE_MIN_KO), décrites pour la seule lecture demandée par
  // le recours en ombre (jobs/passage.ts routerAvecPieces, REGLE_LECTURE_RECOURS) ; jamais lues par G4 ni par une pièce demandée. Absent : aucune.
  piecesEnLigneDecrites?: DescriptionPiece[];
  exclusion: Exclusion | null;
  formulaireIllisible: boolean;
  formulaireNonConforme: boolean;
  causeFormulaire?: 'libelle_inconnu' | 'categorie_absente' | null; // code pour le compteur de sous-raison du passage (IA-1 C)
  demandeur: string; // Reply-To du formulaire, From sinon (R4) ; en mémoire seulement, jamais journalisé
  expediteur: Expediteur;
  // Nom lu dans le message : champ « Nom » du formulaire, sinon nom de l'en-tête From ; jamais une adresse. En mémoire seulement : sert à la
  // recherche de secours du client Shopify (jobs/passage.ts), jamais écrit, jamais journalisé.
  nomLu?: string | null;
  // Lot « faits de la demande » (core/faits.ts) : faits lus sur TOUS les messages de la cliente du fil (formulaire, texte, signature, en-tête), en
  // mémoire seulement : jamais journalisés, jamais écrits (seuls des comptes et le chemin de rattachement vont en base). Absent : fil construit hors analyserFil.
  faits?: Fait[];
  formulaireLu?: LectureFormulaire | null;
  humain: boolean;
  messagesSortants: number;
}

// Lot « faits de la demande » : ce que le formulaire dit de la demande, en codes (aucune valeur). `ecartEmail` : l'e-mail du corps diffère du Reply-To
// (faute de frappe ou autre adresse : signal compté, jamais une décision) ; `boucheTrou` : champ n° rempli d'une valeur bouche-trou.
export interface LectureFormulaire { ecartEmail: boolean; boucheTrou: boolean }
function lectureFormulaire(m: MessageGmail): LectureFormulaire | null {
  const f = parserFormulaire(m.texte);
  if (f === null) return null;
  const corps = f.email?.trim().toLowerCase() ?? '';
  const replyTo = m.repondreA?.adresse.trim().toLowerCase() ?? '';
  return { ecartEmail: corps !== '' && replyTo !== '' && corps !== replyTo, boucheTrou: f.commande !== null && numeroBoucheTrou(f.commande) };
}

// Un nom lisible : au moins une lettre, pas d'adresse, pas de chiffre d'identifiant ; sinon null.
export function nomPlausible(brut: string | null | undefined): string | null {
  const n = (brut ?? '').replace(/\s+/g, ' ').trim().replace(/^["']|["']$/g, '').trim();
  return n === '' || n.length > 80 || n.includes('@') || /\d/.test(n) || !/\p{L}/u.test(n) ? null : n;
}

export type AnalyseFil = { type: 'ecarte'; raison: Ecart } | { type: 'retenu'; fil: FilAnalyse };

// --- Citation finale (R12 c) ---

const citee = (l: string): boolean => /^\s*>/.test(l);
const assembler = (lignes: string[]): string =>
  lignes.map((l) => l.replace(/[ \t]+$/g, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();

// Seule une citation finale sort du message : un suffixe que stripQuoted (core/anonymize.ts) efface en entier (en-tête
// « a écrit », « De : … Envoyé : », « Original message », ou lignes « > »), et où, après la première ligne « > », toute ligne
// non vide est citée. Un en-tête sans « > » (Outlook) vaut jusqu'à la fin, comme avant. Un texte non cité écrit après une
// citation reste dans le message, la citation avec lui ; la signature n'est jamais retirée (« PS : annulez-la » reste lu).
// Une exception, fermée (2026-11-15, fils réels dont le texte lu grossissait de message en message) : la signature posée SOUS la citation par
// le webmail (Gmail sans « signature avant la citation »), introduite par son séparateur « -- » seul sur sa ligne juste après la dernière ligne
// citée, sans aucune ligne citée après lui, ET (revue du 2026-11-15) une citation qui commence par une ligne « > » ou par un en-tête « Le … a
// écrit : » (ou Mail.ru) suivi de lignes toutes citées jusqu'au séparateur. La citation sort, la signature reste lue à sa place (fin du message).
// Une ligne non citée entre l'en-tête et le séparateur (texte de la cliente écrit sous l'en-tête), ou un en-tête d'une autre forme (Outlook, sans
// « > ») : aucune exception, lecture de la base (rien n'est coupé, la signature empêche la coupe). Le texte retiré n'est que du cité : comme pour
// les formes de citation (docs/routage.md R2 (3)), un mot bloquant qui n'était que dans ce cité ne compte plus ; seuls les vetos de lecture de la
// base (lettres non latines, masques) restent gardés (lecture.nonLatineRetiree, masquesDansOriginal).
// Un texte non cité sans ce séparateur (réponse intercalée) garde la citation, comme avant.
// stripQuoted lit au plus six lignes après un en-tête : une fenêtre de sept lignes dit si une ligne en ouvre un.
// `etendu` faux : lecture de la base (garde de lecture élargie, chemin formulaire).
export function retirerCitationFinale(texte: string, etendu = true): string {
  const lignes = texte.replace(/\r\n?/g, '\n').split('\n');
  const c = citationFinale(lignes, etendu);
  return assembler([...lignes.slice(0, c.debut), ...(c.fin < lignes.length ? ['', ...lignes.slice(c.fin)] : [])]);
}

// Signature posée sous une citation : indice de son séparateur « -- », ou le nombre de lignes s'il n'y en a pas.
function signatureSousCitation(lignes: string[]): number {
  for (let s = lignes.length - 1; s > 0; s--) {
    if (citee(lignes[s]!)) return lignes.length;
    if (!/^--[ \t]*$/.test(lignes[s]!)) continue;
    let k = s - 1;
    while (k >= 0 && lignes[k]!.trim() === '') k--;
    return k >= 0 && citee(lignes[k]!) ? s : lignes.length;
  }
  return lignes.length;
}

// Citation finale retirée : lignes [debut, fin) ; debut = fin = nombre de lignes s'il n'y en a pas. `etendu` faux : lecture de la base (sans les
// formes du 2026-11-15 : en-tête Mail.ru, signature sous la citation), pour la garde de lecture élargie (lireTexteMessage).
function citationFinale(lignes: string[], etendu = true): { debut: number; fin: number } {
  const s = etendu ? signatureSousCitation(lignes) : lignes.length;
  if (s < lignes.length) {
    const debut = coupure(lignes.slice(0, s), etendu);
    if (debut < s && seulementCiteSousEntete(lignes, debut, s)) return { debut, fin: s };
  }
  const debut = coupure(lignes, etendu);
  return { debut, fin: lignes.length };
}

// Zone [debut, fin) : une ligne « > » en tête, ou un en-tête « Le … a écrit : » (Mail.ru) reconnu, puis seulement des lignes citées ou vides.
function seulementCiteSousEntete(lignes: string[], debut: number, fin: number): boolean {
  let k = debut;
  if (!citee(lignes[debut]!)) {
    const h = enteteDeCitationA(lignes, debut);
    if (h === null) return false;
    k = debut + h.lignes;
  }
  return lignes.slice(k, fin).every((l) => l.trim() === '' || citee(l));
}

// Première ligne de la citation finale d'une zone (sa longueur s'il n'y en a pas).
function coupure(zone: string[], etendu: boolean): number {
  for (let i = 0; i < zone.length; i++) {
    const l = zone[i]!;
    if (l.trim() === '' || (!citee(l) && stripQuoted(zone.slice(i, i + 7).join('\n'), etendu) !== '')) continue;
    const suffixe = zone.slice(i);
    if (stripQuoted(suffixe.join('\n'), etendu) !== '') continue;
    const premiere = suffixe.findIndex(citee);
    if (premiere >= 0 && suffixe.slice(premiere).some((x) => x.trim() !== '' && !citee(x))) continue;
    return i;
  }
  return zone.length;
}

const nettoyer = (brut: string, etendu = true): string => retirerCitationFinale(normaliserEspaces(brut), etendu);

// --- Texte écrit sous l'en-tête de la boutique (P1) et blocs masqués de l'original cité (P2), 2026-11-15 ---

// Rang d'une position : caractères comptés avant elle, hors blancs et caractères de format. Même définition que le rang d'un masque
// (connectors/gmail.ts, MasqueSitue) ; elle ne dépend pas des normalisations d'espaces (normaliserEspaces), qui ne touchent qu'à ces caractères.
const COMPTE = /[^\s\p{Cf}]/u;
function rangAvant(texte: string, fin: number): number {
  let n = 0;
  for (const c of texte.slice(0, fin)) if (COMPTE.test(c)) n++;
  return n;
}
const motsDe = (lignes: string[]): number => lignes.join(' ').split(/\s+/).filter((m) => /[\p{L}\p{N}]/u.test(m)).length;

export interface TexteLu {
  texte: string;
  texteMasque: string;
  masqueSansPlace: boolean; // un masque gardé sans place (règle de style, HTML trop long, invisibles, ou masque non situé)
  sousEnteteBoutique: boolean;
  masquesDansOriginal: number;
  // Nombre de lettres non latines que la base lisait et que la lecture du 2026-11-15 retire (pied Mail.ru, en-tête de citation Mail.ru, citation
  // sous laquelle la signature est posée). Un nombre, pas un drapeau : la règle de la base compte sur l'unité entière (trois lettres au moins,
  // tous messages joints) ; analyserFil en fait la somme et la garde de lecture élargie (core/route.ts) la rajoute au compte de l'unité lue.
  nonLatineRetiree: number;
}

// Pieds de client de messagerie (liste fermée, core/anonymize.ts) en fin du texte de la cliente, avant la citation : retirés de la lecture.
function sansPied(lignes: string[]): string[] {
  let n = lignes.length;
  for (;;) {
    while (n > 0 && lignes[n - 1]!.trim() === '') n--;
    if (n === 0 || !estPiedDeMessagerie(lignes[n - 1]!)) return lignes.slice(0, n);
    n--;
  }
}

// Texte lu d'un e-mail libre et ses masques.
// P1 : quand la cliente écrit sous un en-tête de citation (aucun mot avant) qui désigne la boutique ou la boîte SAV, seuls ses paragraphes sont
// lus : entre la fin du bloc d'en-tête et le début de l'original (core/anonymize.ts, citationDeLaBoutique). L'original n'est jamais lu.
// P2 : un bloc masqué n'échappe au veto R2.1 que s'il est situé dans l'original cité de la boutique : après l'en-tête qui la désigne, à partir de
// la première ligne de l'original (borne forte : bloc de notification, bloc indenté ; au rang de cette ligne, seulement s'il ouvre la ligne),
// et si cet original est retiré du texte
// lu. Raisonnement : un attaquant peut fabriquer un faux en-tête de la boutique pour y cacher du texte ; mais ce qui est après le début de
// l'original n'est lu par personne (ni lexiques, ni signaux, ni classifieurs : le texte masqué ne l'est jamais, et le texte visible de
// l'original est retiré), donc le cacher ne donne rien à lire au LLM. Tout bloc masqué avant l'original, dans le texte de la cliente ou dans
// l'en-tête lui-même, garde le veto ; un masque sans place (règle de style, qui peut cacher par classe un texte que la conversion voit comme
// visible, HTML trop long, fin avalée) le garde toujours, comme les messages sans masques situés.
// 2026-11-15, fils réels (même raisonnement, deux formes de plus) : (a) l'original de la boutique est aussi celui d'une citation finale retirée
// dont l'en-tête « Le … a écrit : » (ou Mail.ru) porte entre chevrons une adresse de la boutique : il commence à la ligne qui suit l'en-tête ;
// (b) les caractères invisibles retirés (rembourrage du pré-en-tête d'une notification Shopify) ont une place, celles du premier et du dernier
// (connectors/gmail.ts) : tous dans l'original, ils n'y cachent rien qui soit lu ; un seul avant ou après l'original, et le veto reste. Seuls
// sur une ligne à la frontière (rang égal au début de l'original, sans texte après eux sur la ligne), ils peuvent clore le texte de la cliente :
// veto. L'original s'arrête où reprend le texte lu (signature posée sous la citation) : un masque dans cette signature garde le veto.
// `etendu` faux : lecture de la base, sans les formes du 2026-11-15 (comparaison de la garde, et tests).
export function lireTexteMessage(m: Pick<MessageGmail, 'texte' | 'texteMasque' | 'masques'>, boite: string, etendu = true): TexteLu {
  const r = lire(m, boite, etendu);
  if (!etendu) return { ...r, nonLatineRetiree: 0 };
  return { ...r, nonLatineRetiree: nonLatinesRetirees(lire(m, boite, false).texte, r.texte) };
}
const nonLatinesRetirees = (base: string, lu: string): number => Math.max(0, partNonLatine(base).nonLatines - partNonLatine(lu).nonLatines);

function lire(m: Pick<MessageGmail, 'texte' | 'texteMasque' | 'masques'>, boite: string, etendu: boolean): Omit<TexteLu, 'nonLatineRetiree'> {
  const t = normaliserEspaces(m.texte).replace(/\r\n?/g, '\n');
  const lignes = t.split('\n');
  const cf = citationFinale(lignes, etendu);
  const coupure = cf.debut;
  const estBoutique = (a: string): boolean => estAdresseBrowX(a, boite);
  const c = citationDeLaBoutique(lignes, estBoutique, etendu);
  const avant = lignes.slice(0, coupure);
  let texte = assembler([...(etendu ? sansPied(avant) : avant), ...(cf.fin < lignes.length ? ['', ...lignes.slice(cf.fin)] : [])]);
  let sousEnteteBoutique = false;
  if (c !== null && motsDe(lignes.slice(0, c.entete)) === 0 && coupure <= c.entete) {
    texte = assembler(lignes.slice(c.finEntete, c.original));
    sousEnteteBoutique = texte !== '';
  }
  // Original de la boutique retiré du texte lu, en rangs : [debut, fin).
  const rangLigne = (k: number): number => rangAvant(t, lignes.slice(0, k).reduce((n, l) => n + l.length + 1, 0));
  const finLue = sousEnteteBoutique || cf.fin === lignes.length ? Infinity : rangLigne(cf.fin);
  let original: { debut: number; fin: number } | null = null;
  if (c !== null && (sousEnteteBoutique || coupure <= c.entete)) original = { debut: rangLigne(c.original), fin: finLue };
  else if (coupure < lignes.length) {
    const h = enteteDeCitationA(lignes, coupure);
    if (h !== null && h.adresse !== null && estBoutique(h.adresse)) original = { debut: rangLigne(coupure + h.lignes), fin: finLue };
  }
  const masques = m.masques ?? (m.texteMasque ? [{ texte: m.texteMasque, rang: null }] : []);
  let masquesDansOriginal = 0;
  const gardes = masques.filter((x) => {
    if (original === null || x.rang === null) return true;
    // À rang égal, la fin du texte de la cliente et le début de l'original se touchent : seul un bloc qui ouvre une ligne écrite (pré-en-tête
    // posé devant le titre de la notification) est dans l'original ; collé à la fin d'une phrase ou seul sur une ligne, il garde le veto.
    if (x.rang < original.debut || (x.rang === original.debut && x.enTeteDeLigne !== true) || x.rang >= original.fin) return true;
    // Invisibles : le dernier aussi dans l'original (un dernier collé à la fin de la dernière ligne citée, au rang de la fin, garde le veto).
    if ('invisibles' in x && x.invisibles === true && (x.rangDernier === undefined || x.rangDernier === null || x.rangDernier >= original.fin)) return true;
    masquesDansOriginal++;
    return false;
  });
  return {
    texte,
    texteMasque: gardes.map((x) => x.texte).join('\n'),
    masqueSansPlace: gardes.some((x) => x.rang === null || ('invisibles' in x && x.invisibles === true)),
    sousEnteteBoutique,
    masquesDansOriginal,
  };
}

// RELANCE-NOUVEAU-FIL-1219 : le message cite un message envoyé d'une adresse de la boutique : un en-tête « Le … <adresse> a écrit : » (ou Mail.ru) dont
// l'adresse est celle de la boutique, où qu'il soit, ou un bloc d'en-tête de type Outlook qui la désigne (citationDeLaBoutique). L'original n'est pas lu
// ici : notification, réponse de l'équipe ou envoi du service, la distinction vient de la base (store/db.ts equipeDerniereAilleurs).
export function citeUnMessageDeLaBoutique(texte: string, boite: string): boolean {
  const lignes = normaliserEspaces(texte).replace(/\r\n?/g, '\n').split('\n');
  const estBoutique = (a: string): boolean => estAdresseBrowX(a, boite);
  for (let i = 0; i < lignes.length; i++) {
    const h = enteteDeCitationA(lignes, i);
    if (h !== null && h.adresse !== null && estBoutique(h.adresse)) return true;
  }
  return citationDeLaBoutique(lignes, estBoutique) !== null;
}

// --- Contrat du formulaire (§2 étape 1, V1) ---

const LIBELLE = /^\s*([^:\n]{1,60}):\s*(.*)$/; // forme d'une ligne « libellé : » de parserFormulaire (eval/extract.ts)

// Champ d'une ligne « libellé : », lu par parserFormulaire lui-même (sa table de libellés est privée à eval/) avec une sonde :
// un libellé inconnu est versé dans le champ précédent (le nom « a ») ; le libellé message absorbe la suite (plus d'e-mail).
function champSonde(ligne: string): 'message' | 'commande' | 'categorie' | 'connu' | null {
  const r = parserFormulaire(`Nom: a\n${ligne} x\nE-mail: e\nMessage: m`);
  if (r === null) return 'message';
  if (r.nom !== null && r.nom.startsWith('a\n')) return null;
  if (r.commande !== null) return 'commande';
  return r.categorie !== null ? 'categorie' : 'connu';
}

// Non conforme : une ligne « libellé : » inconnue avant le message (parserFormulaire la fusionnerait dans le champ précédent,
// jusqu'à la recopier dans l'unité), ou le format actuel (champ n° de commande présent) sans catégorie. Les anciens formulaires
// et les formulaires étrangers n'ont ni n° ni catégorie (docs/formulaire-contact.md) : ils restent conformes.
// MODELES-MANQUANTS-1202 (point 9) : formulaire du format actuel sans catégorie : lu comme un e-mail libre (catégorie nulle) et routé, route du jour
// toujours l'exception (jobs/passage.ts decider). Un libellé inconnu reste l'exception formulaire_non_conforme, sans routage.
export const ombreFormulaire = (f: { formulaireNonConforme: boolean; causeFormulaire?: string | null } | null): boolean =>
  f !== null && f.formulaireNonConforme && f.causeFormulaire === 'categorie_absente';

export function formulaireNonConforme(corps: string): boolean {
  return causeFormulaireNonConforme(corps) !== null;
}

// Cause d'un formulaire non conforme (code fermé, pour le compteur de sous-raison du passage) ; null : conforme.
export function causeFormulaireNonConforme(corps: string): 'libelle_inconnu' | 'categorie_absente' | null {
  let commande = false;
  for (const ligne of corps.replace(/\r\n?/g, '\n').split('\n')) {
    if (!LIBELLE.test(ligne)) continue;
    const champ = champSonde(ligne);
    if (champ === null) return 'libelle_inconnu';
    if (champ === 'message') break;
    if (champ === 'commande') commande = true;
  }
  return commande && !parserFormulaire(corps)?.categorie ? 'categorie_absente' : null;
}

// Texte d'un message de l'unité. Formulaire : le champ n° est remis devant le message pour que le routeur et A et B le lisent
// (le routeur ne lit le n° que dans le texte). Formulaire illisible : texte vide, jamais le corps brut (nom, téléphone).
interface TexteDuMessage {
  texte: string; illisible: boolean; nonConforme: boolean; cause: 'libelle_inconnu' | 'categorie_absente' | null;
  texteMasque: string; masqueSansPlace: boolean; sousEnteteBoutique: boolean; masquesDansOriginal: number; nonLatineRetiree: number;
}
export function texteDuMessage(m: MessageGmail, boite: string): TexteDuMessage {
  const masque = { texteMasque: m.texteMasque ?? '', masqueSansPlace: (m.texteMasque ?? '') !== '', sousEnteteBoutique: false, masquesDansOriginal: 0, nonLatineRetiree: 0 };
  if (!estFormulaire(m)) return { ...lireTexteMessage(m, boite), illisible: false, nonConforme: false, cause: null };
  const f = parserFormulaire(m.texte);
  if (!f) return { texte: '', illisible: true, nonConforme: false, cause: null, ...masque };
  // N° bouche-trou (« 0000 », « 12345 » : core/faits.ts numeroBoucheTrou) : aucune commande, le champ n'est pas remis devant le message.
  const champs = `${f.commande && !numeroBoucheTrou(f.commande) ? `Commande : ${f.commande}\n` : ''}${f.message}`;
  const texte = nettoyer(champs);
  const cause = causeFormulaireNonConforme(m.texte);
  // Même garde qu'un e-mail libre : lettres non latines que la base lisait dans le champ Message et que les formes du 2026-11-15 retirent.
  return { texte, illisible: false, nonConforme: cause !== null, cause, ...masque, nonLatineRetiree: nonLatinesRetirees(nettoyer(champs, false), texte) };
}

const EXCLUSIONS_TRANSMISES: readonly string[] = ['futurlog', 'notification', 'liste_diffusion'];

// `accuses` : phrases d'accusé (ACCUSES_PAR_DEFAUT) ; liste vide : en-têtes seuls.
export function analyserFil(fil: FilGmail, boite: string, nos: NosEnvois = SANS_NOS_ENVOIS, accuses: readonly string[] = ACCUSES_PAR_DEFAUT): AnalyseFil {
  const ms = fil.messages;
  if (ms.length === 0) return { type: 'ecarte', raison: 'vide' };
  if (ms.every((m) => deNotreCoteBrut(m, boite))) return { type: 'ecarte', raison: 'propre_adresse' };
  // Accusé automatique de notre côté : ni l'équipe, ni une demande (directive de Simon, 2026-11-23).
  // Un de NOS envois (Message-ID ou id Gmail au journal) n'est jamais un accusé, même si son texte porte une phrase d'accusé (modèle réglé par l'équipe ou
  // appris) : il reste un message sortant qui borne l'unité (jamais deux réponses).
  const accuse = ms.map((m) => !estNotreEnvoi(m, nos) && estAccuseAutomatique(m, boite, accuses));
  const equipe = ms.map((m, i) => !accuse[i] && deNotreCoteBrut(m, boite));
  // Rebonds et réponses automatiques ne sont pas des demandes : ils ne forment jamais l'unité. Notifications, listes et
  // messages Futurlog non plus, tant qu'il reste un autre message client ; sinon le fil est jugé sur eux (exclusion).
  const candidats = ms.map((m, i) => !equipe[i] && !accuse[i] && !deNotreCoteBrut(m, boite) && !estRebond(m) && !estReponseAutomatique(m));
  const demandes = candidats.map((x, i) => x && exclusionDuMessage(ms[i]!) === null);
  const clients = demandes.includes(true) ? demandes : candidats;
  const c = clients.lastIndexOf(true);
  if (c < 0) return { type: 'ecarte', raison: ms.some((m, i) => !equipe[i] && estRebond(m)) ? 'rebond' : 'reponse_automatique' };
  // R1 : messages du client postérieurs au dernier message de l'équipe qui précède le dernier message du client. Une réponse
  // de l'équipe après lui n'efface pas la demande : elle rend le fil HUMAIN (la décision mesurée reste enregistrée).
  const t = equipe.lastIndexOf(true, c);
  const unite = ms.map((m, i) => ({ m, i })).filter(({ i }) => i > t && i <= c && clients[i]).map(({ m }) => m);
  const premier = unite[0]!;
  const formulaire = estFormulaire(premier);
  const textes = unite.map((m) => texteDuMessage(m, boite));
  const objet = formulaire ? '' : normaliserEspaces(premier.objet).trim();
  const categorie = formulaire ? (parserFormulaire(premier.texte)?.categorie ?? null) : null;
  const brute = exclusionDuMessage(premier);
  const exclusion: Exclusion | null = /\[spam\]/i.test(premier.objet)
    ? 'spam'
    : brute !== null && EXCLUSIONS_TRANSMISES.includes(brute) ? (brute as Exclusion) : null;
  const demandeurDe = (m: MessageGmail): string => (estFormulaire(m) ? m.repondreA?.adresse ?? '' : m.de.adresse).toLowerCase();
  // FORMULAIRES-MELES-1221 : Gmail range dans un même fil deux formulaires de même objet (même minute), donc deux clientes. L'identité est celle du dernier
  // formulaire (celui auquel « Envoyer » répond) ; l'unité ne porte alors pas une seule identité : `authentifie` est faux et l'équipe garde la demande.
  const formulaires = unite.filter((m) => estFormulaire(m));
  const meles = new Set(formulaires.map(demandeurDe)).size > 1 && formulaires.length === unite.length;
  const demandeur = demandeurDe(meles ? unite[unite.length - 1]! : premier);
  // R13 a sur chaque message de l'unité : tous lus sous la même identité, chacun authentifié pour son propre domaine.
  const authentifie = demandeur !== '' && unite.every((m) =>
    demandeurDe(m) === demandeur && (estFormulaire(m) && m.formulaireSigne === true
      ? true // formulaire avec photos déposé et signé par l'application (connectors/gmail-formulaire.ts) : même garantie que shopify.com
      : authentifieParGoogle(m, estFormulaire(m) ? 'shopify.com' : domaineDe(m.de.adresse))));
  return {
    type: 'retenu',
    fil: {
      filId: fil.id,
      dernierMessage: ms[c]!.id,
      recuLe: ms[c]!.date,
      canal: formulaire ? 'formulaire' : t >= 0 ? 'reponse_dans_fil' : 'email',
      categorie,
      objet,
      messages: unite.map((m, k) => ({ texte: textes[k]!.texte, recuLe: new Date(m.date).toISOString() })),
      texteMasque: textes.map((x) => x.texteMasque).filter(Boolean).join('\n'),
      masqueSansPlace: textes.some((x) => x.masqueSansPlace),
      lecture: {
        sousEnteteBoutique: textes.filter((x) => x.sousEnteteBoutique).length,
        masquesDansOriginal: textes.reduce((n, x) => n + x.masquesDansOriginal, 0),
        nonLatineRetiree: textes.reduce((n, x) => n + x.nonLatineRetiree, 0),
      },
      ...(!formulaire && t < 0 && unite.some((m) => !estFormulaire(m) && citeUnMessageDeLaBoutique(m.texte, boite)) ? { citeBoutique: true as const } : {}),
      piecesJointes: unite.filter((m) => m.piecesJointes).length,
      ...(piecesImagesSeules(unite) ? { piecesImagesSeules: true as const } : {}),
      imagesEnLigneKo: unite.flatMap((m) => (m.pieces ?? []).filter((p) => p.enLigne && p.type.startsWith('image/')).map(tailleEnLigneKo)),
      nomsPieces: [...new Set(ms.flatMap((m) => m.nomsPieces ?? []))], // tout le fil : une citation reprend le nom d'une pièce d'un message précédent
      pieceDansLeFil: ms.some((m) => m.piecesJointes),
      // Pièces de l'unité décrites pour leur lecture par l'IA (core/lecture-pieces.ts), en mémoire seulement : jamais le nom du fichier.
      // Les images intégrées au corps (en ligne) ne sont pas décrites pour la lecture par l'IA : leur taille va à imagesEnLigneKo (R12 d).
      piecesDecrites: unite.flatMap((m) => (m.pieces ?? []).filter((p) => !p.enLigne).map((p) => ({
        messageId: m.id, cle: p.cle, type: p.type, taille: p.taille, attachmentId: p.attachmentId, emailJoint: p.emailJoint,
      }))),
      piecesEnLigneDecrites: unite.flatMap((m) => (m.pieces ?? []).filter((p) => p.enLigne && p.type.startsWith('image/') && tailleEnLigneKo(p) > PIECE_MIN_KO).map((p) => ({
        messageId: m.id, cle: p.cle, type: p.type, taille: p.taille, attachmentId: p.attachmentId, emailJoint: p.emailJoint,
      }))),
      exclusion,
      formulaireIllisible: textes.some((x) => x.illisible),
      formulaireNonConforme: textes.some((x) => x.nonConforme),
      causeFormulaire: textes.find((x) => x.cause !== null)?.cause ?? null,
      demandeur,
      expediteur: {
        adresseBrowX: estAdresseBrowX(demandeur, boite),
        authentifie,
        replyToDifferent: !formulaire && premier.repondreA !== null && premier.repondreA.adresse !== premier.de.adresse,
        nomAffichage: formulaire ? null : premier.de.nom || null,
      },
      nomLu: nomPlausible(formulaire ? parserFormulaire(premier.texte)?.nom : premier.de.nom),
      faits: extraireFaits(ms.flatMap((m, i): MessageCliente[] => {
        if (!clients[i]) return [];
        if (!estFormulaire(m)) return [{ texte: lireTexteMessage(m, boite).texte, formulaire: null, nomEnTete: nomPlausible(m.de.nom) }];
        const lu = parserFormulaire(m.texte);
        return lu === null ? [] : [{ texte: lu.message, formulaire: lu, nomEnTete: null }];
      })),
      formulaireLu: formulaire ? lectureFormulaire(premier) : null,
      humain: ms.some((m, i) => equipe[i] && !estNotreEnvoi(m, nos)), // nos propres envois ne sont pas une reprise humaine
      messagesSortants: equipe.slice(0, c).filter(Boolean).length,
    },
  };
}

// Lot V5 (décision 13, D-C8) : cible de la réponse d'un geste (T53, T54, T58, T47, T48, T13, T64) quand la cliente a écrit après le message auquel elle répond.
// `apres` : les messages du fil postérieurs à ce message, hors nos envois. Chacun de ses messages de cliente (ni rebond, ni réponse automatique, ni
// notification, liste ou message Futurlog : ceux-là ne sont pas des demandes, analyserFil) doit être un remerciement seul au sens du routeur
// (remerciementSeul, même texte lu que le routeur, citation retirée, images en ligne comprises) ; alors la réponse part sur le dernier d'entre eux.
// Sinon null : l'appelant annule (`nouveau_message`), comme avant. Aucun message de cliente après : null (rien à déplacer).
export function dernierRemerciementSeul(apres: readonly MessageGmail[], boite: string): MessageGmail | null {
  // Un message de notre côté (accusé automatique compris) n'est jamais un message de la cliente.
  const demandes = apres.filter((m) => !deNotreCoteBrut(m, boite) && !estRebond(m) && !estReponseAutomatique(m) && exclusionDuMessage(m) === null);
  if (demandes.length === 0) return null;
  const seuls = demandes.every((m) => remerciementSeul({
    texte: texteDuMessage(m, boite).texte,
    imagesEnLigneKo: (m.pieces ?? []).filter((p) => p.enLigne && p.type.startsWith('image/')).map(tailleEnLigneKo),
    piecesJointes: m.piecesJointes ? 1 : 0,
  }));
  return seuls ? demandes[demandes.length - 1]! : null;
}

// PIECE-JOINTE-OMBRE-1203 : vrai si au moins un message de l'unité porte une pièce et que chacun de ces messages la décrit (liste non vide, tous types image/*, aucun
// e-mail joint). Une pièce non décrite (fixture antérieure, liste absente) ou non image (PDF, document, calendrier) rend faux : échec fermé.
export function piecesImagesSeules(unite: readonly Pick<MessageGmail, 'piecesJointes' | 'pieces'>[]): boolean {
  const avec = unite.filter((m) => m.piecesJointes);
  return avec.length > 0 && avec.every((m) => (m.pieces ?? []).length > 0 && (m.pieces ?? []).every((p) => p.type.startsWith('image/') && !p.emailJoint));
}

// R13 a (question 21 mesurée le 2026-11-10 : 150 messages reçus sur 150 portent l'en-tête de mx.google.com, dmarc=pass sur 149).
// Seul le premier Authentication-Results compte : Gmail le place en tête, au-dessus de tout en-tête écrit par l'expéditeur, et
// connectors/gmail.ts n'en garde que la première occurrence. Il doit venir de mx.google.com et porter un seul résultat DMARC,
// « pass », dont header.from est ce domaine ou son domaine organisationnel (Gmail écrit header.from=entreprise.fr pour un From
// en mail.entreprise.fr ; l'alignement, DMARC le contrôle lui-même par SPF ou DKIM). L'inverse ne vaut pas. L'adresse d'enveloppe,
// choisie par l'expéditeur, est recopiée dans le commentaire SPF : entre guillemets, elle pourrait refermer ce commentaire et y
// glisser un faux « dmarc=pass », ce qui demande une parenthèse, un point-virgule ou une espace. Gmail met entre guillemets une
// signature DKIM qui porte « + » ou « / » (header.b) et une enveloppe qui porte « = » (rebonds des envois en masse, Shopify
// compris) : une chaîne entre guillemets sans aucun de ces caractères est neutralisée, tout autre guillemet ou barre oblique
// inverse refuse l'authentification. Deux résultats DMARC la refusent aussi. Reste ouvert un nom HELO fantaisiste dans
// smtp.helo, hors commentaire, que Gmail devrait refuser (non mesuré).
const SERVEUR_GOOGLE = 'mx.google.com';
const domaineDe = (adresse: string): string => adresse.slice(adresse.lastIndexOf('@') + 1).toLowerCase();

export function authentifieParGoogle(m: MessageGmail, domaine: string): boolean {
  let ar = m.entetes['authentication-results'] ?? '';
  const d = domaine.trim().toLowerCase();
  ar = ar.replace(/"[^"\\()\s;]*"/g, 'valeur');
  if (ar === '' || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(d) || /["\\]/.test(ar)) return false;
  for (let avant = ''; avant !== ar; ) [avant, ar] = [ar, ar.replace(/\([^()]*\)/g, ' ')]; // commentaires, imbriqués compris
  if (/[()]/.test(ar)) return false; // parenthèse orpheline : lecture incertaine
  const [serveur, ...resultats] = ar.split(';').map((r) => r.trim());
  if (serveur?.toLowerCase() !== SERVEUR_GOOGLE) return false;
  const dmarc = resultats.filter((r) => /^dmarc\s*=/i.test(r));
  if (dmarc.length !== 1) return false;
  const [, verdict, from] = /^dmarc\s*=\s*(\w+)(?:\s+.*?)?(?:^|\s)header\.from=([^\s]+)/i.exec(dmarc[0]!) ?? [];
  const f = from?.toLowerCase() ?? '';
  return verdict?.toLowerCase() === 'pass' && f.includes('.') && (f === d || d.endsWith(`.${f}`));
}

// --- Suivi des tickets Futurlog par e-mail (lot IA-2, docs/agent-ia.md lot 8) ---
// L'e-mail reste exclu de toute réponse client (exclusionDuMessage, inchangée) ; il n'est lu ici que pour être rattaché au dossier de son
// ticket. Exigés au rattachement seulement : domaine de l'expéditeur strictement égal à DOMAINE_FUTURLOG (un sous-domaine voisin ne compte
// pas), authentification Google (R13 a) pour ce domaine, marqueur Zendesk et un seul n° de ticket dans le corps (core/futurlog-mail.ts).
// Le n° doit encore être connu en base (store/enquetes.ts) : un inconnu est écarté et compté, jamais rattaché.
export const DOMAINE_FUTURLOG = 'futurlog.zendesk.com';

// `section` (lot A2) : où la formule a été cherchée ; le magasin en tire le statut retenu selon le code du ticket (statutRetenu : F2 et F7 restent
// `autre` tant que le séparateur de l'historique n'est pas réglé).
export type MailFuturlog =
  | { type: 'lu'; ticket: string; statut: StatutMailFuturlog; section: SectionLue; messageGmail: string; recuLe: number; constat?: Exclude<ConstatFuturlog, 'autre'> }
  | { type: 'ecarte'; raison: 'non_authentifie' | 'sans_marqueur' | 'sans_ticket' | 'ticket_ambigu' };

// null : le message ne vient pas du domaine Futurlog (il n'est pas un e-mail de suivi de ticket). `r` : formules et séparateur réglés (store/enquetes.ts
// lireReglagesFuturlog) ; sans réglage, tout e-mail lu est `autre`.
export function lireMailFuturlog(m: MessageGmail, r: ReglagesMailFuturlog = SANS_REGLAGE): MailFuturlog | null {
  if (domaineDe(m.de.adresse) !== DOMAINE_FUTURLOG) return null;
  if (!authentifieParGoogle(m, DOMAINE_FUTURLOG)) return { type: 'ecarte', raison: 'non_authentifie' };
  const l = lireCorpsFuturlog(m.texte, r);
  if (l.type === 'ecarte') return l;
  // Actions A, lecture de la réponse Futurlog (core/futurlog-constat.ts) : constat du dernier commentaire, porté seulement s'il est reconnu (le corps n'est jamais gardé).
  const constat = constatDuCorps(m.texte, r.separateur);
  return { type: 'lu', ticket: l.ticket, statut: l.statut, section: l.section, messageGmail: m.id, recuLe: m.date, ...(constat !== null && constat !== 'autre' ? { constat } : {}) };
}

// SUITE-FUTURLOG-1222 : texte d'un e-mail de Futurlog remis au rédacteur de la suite à la cliente (en mémoire seulement, jamais gardé) : ce qui suit le
// marqueur Zendesk, coupé au séparateur de l'historique s'il est réglé et trouvé, citations retirées, au plus LOGISTICIEN_CARACTERES caractères.
export const LOGISTICIEN_CARACTERES = 1500;
export function texteDuLogisticien(corps: string, separateur: string | null): string {
  const debut = corps.indexOf(MARQUEUR_ZENDESK);
  let t = debut < 0 ? '' : corps.slice(debut + MARQUEUR_ZENDESK.length);
  if (separateur !== null && separateur.trim() !== '') {
    const coupe = t.toLowerCase().indexOf(separateur.trim().toLowerCase());
    if (coupe >= 0) t = t.slice(0, coupe);
  }
  t = stripQuoted(t).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return t.length > LOGISTICIEN_CARACTERES ? `${t.slice(0, LOGISTICIEN_CARACTERES)}…` : t;
}

// Rejeu (jobs/passage.ts --rejeu) : le fil tel qu'au moment du message de la cliente, coupé avant le premier message de
// l'équipe (deLEquipe : adresse Brow.X ou SENT) postérieur à une demande. Une demande est un message hors équipe qui n'est ni
// un rebond ni une réponse automatique : une réponse automatique suivie d'un message de l'équipe ne coupe pas, sinon la vraie
// demande serait perdue ; une notification non plus, s'il reste un message client. Les messages de l'équipe qui ouvrent le fil restent (contexte). Sans réponse : fil inchangé. Nos
// brouillons de test sont retirés avant (sansNosBrouillons) ; un brouillon de l'équipe coupe comme un message de l'équipe.
export const SUFFIXE_REJEU = '-rejeu'; // version des décisions d'un rejeu (jobs/passage.ts, jobs/rapport.ts)

// Un accusé de réception automatique de notre côté ne coupe pas : il n'est pas la réponse de l'équipe (estAccuseAutomatique, directive du 2026-11-23).
export function couperAvantReponse(fil: FilGmail, boite: string, accuses: readonly string[] = ACCUSES_PAR_DEFAUT): FilGmail {
  const ms = fil.messages;
  // Même choix qu'analyserFil : une notification, une liste ou un message Futurlog n'est la demande qu'à défaut d'autre message.
  const candidat = (m: MessageGmail): boolean => !deNotreCoteBrut(m, boite) && !estRebond(m) && !estReponseAutomatique(m);
  const vraie = ms.findIndex((m) => candidat(m) && exclusionDuMessage(m) === null);
  const demande = vraie >= 0 ? vraie : ms.findIndex(candidat);
  const reponse = demande < 0 ? -1 : ms.findIndex((m, i) => i > demande && deLEquipe(m, boite, accuses));
  return reponse < 0 ? fil : { ...fil, messages: ms.slice(0, reponse) };
}

// Texte envoyé à A et B : l'unité classée, messages séparés par une ligne vide (une preuve reste une sous-chaîne d'un message).
export const texteUnite = (f: FilAnalyse): string => f.messages.map((m) => m.texte).join('\n\n');

// Nom nu (hors forme « [image: nom] » ou « <nom> ») retiré seulement s'il a une extension (un nom sans extension est souvent un mot courant :
// « photo », « commande ») et au moins trois caractères, aux limites de mot.
const NOM_NU_MIN = 3;
const forme = (t: string): string => t.normalize('NFC');
const echapper = (n: string): string => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Texte transmis aux modèles (A, B, enquête, sous-catégories) : le nom de chaque pièce du fil est remplacé par `remplacement`. Un client de messagerie
// l'écrit « [image: nom.jpg] » ou « <nom> » dans le text/plain : ces formes partent quel que soit le nom (même court, même sans extension) ; un nom
// nu part s'il porte une extension. Ni le nom ni le contenu d'une pièce n'atteint un modèle (registre de traitement : une pièce non demandée n'est
// pas lue). Le routeur, lui, garde le texte entier. Insensible à la casse, aux blancs insécables et à la forme Unicode (NFC/NFD), du plus long au plus court.
export function retirerNomsDePieces(texte: string, noms: readonly string[] | undefined, remplacement = '\n'): string {
  let t = forme(texte);
  const vus = [...new Set((noms ?? []).flatMap((n) => [n, n.replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, '').replace(/\p{Zs}/gu, ' ')]).map(forme).filter((n) => n !== ''))]
    .sort((a, b) => b.length - a.length);
  for (const n of vus) {
    const e = echapper(n);
    t = t.replace(new RegExp(`\\[(?:[^\\]\\[\\n]{0,24}:\\s*)?${e}\\s*\\]|<${e}>`, 'giu'), remplacement);
    if (n.length >= NOM_NU_MIN && /\.[\p{L}\p{N}]{1,8}$/u.test(n)) t = t.replace(new RegExp(`(?<![\\p{L}\\p{N}_])${e}(?![\\p{L}\\p{N}_])`, 'giu'), remplacement);
  }
  return t;
}

// Texte et objet transmis à TOUT modèle (A, B, enquête, sous-catégories). Fil dont un message porte une pièce jointe : le nom des pièces du fil entier (un message précédent
// cité, un objet « Re: Photo nom.jpg ») est retiré (retirerNomsDePieces). Fil sans pièce jointe : texte et objet tels que le routeur les lit, octet pour
// octet (une image en ligne n'est pas une pièce, R12 d ; la mesure de l'ombre compare des entrées identiques). Jamais le contenu d'une pièce : une image
// en ligne `data:` et un fichier joint n'entrent pas dans le texte décodé (connectors/gmail.ts).
const avecPiece = (f: FilAnalyse): boolean => f.piecesJointes > 0 || f.pieceDansLeFil === true;
export const texteClassifieur = (f: FilAnalyse): string => (avecPiece(f) ? retirerNomsDePieces(texteUnite(f), f.nomsPieces) : texteUnite(f));
// REPRISE-APRES-DEMANDE-1203 : réponse à T9 (EN_ATTENTE_PRECISION, dérogation bornée de R1) : le message d'origine relu puis la réponse, séparés par une ligne vide,
// noms de pièces retirés de même ; sans origine, le texte d'avant octet pour octet.
export const texteClassifieurAvecOrigine = (f: FilAnalyse, origine: string | null): string =>
  origine === null ? texteClassifieur(f) : `${avecPiece(f) ? retirerNomsDePieces(origine, f.nomsPieces) : origine}\n\n${texteClassifieur(f)}`;
export function objetClassifieur(f: FilAnalyse): string {
  if (!avecPiece(f)) return f.objet;
  const r = retirerNomsDePieces(f.objet, f.nomsPieces, ' ');
  return r === forme(f.objet) ? f.objet : r.replace(/ {2,}/g, ' ').trim();
}

// OBJET-MESSAGE-1223 (829, 830) : e-mail dont le corps est vide une fois le pied et la citation retirés, message écrit en entier dans l'objet. Remis au rédacteur comme
// texte (tous ses contrôles s'y appliquent). Jamais l'objet d'une réponse (« Re: »), d'une notification ou d'un formulaire, ni quelques mots (« Question »).
const MOTS_OBJET_MESSAGE = 6;
export function texteOuObjet(f: FilAnalyse): string {
  const t = texteClassifieur(f);
  if (stripQuoted(t).trim() !== '' || f.canal !== 'email') return t;
  const o = objetClassifieur(f).trim();
  return PREFIXES_REPONSE.test(o) || estObjetNotification(o) || o.split(/\s+/).length < MOTS_OBJET_MESSAGE ? t : o;
}

// N° à lire : extracteur strict du routeur sur l'objet et l'unité, plus les n° cités par A et B ('#15400').
export function numerosCites(f: FilAnalyse, A: SortieClassifieur | null, B: SortieClassifieur | null): string[] {
  const n = new Set(numerosStricts([f.objet, texteUnite(f)].join('\n\n'))); // ligne vide : deux paragraphes, comme dans le routeur
  for (const s of [A, B]) {
    const c = s?.numero ? chiffres(s.numero) : '';
    if (/^\d{5}$/.test(c)) n.add(c);
  }
  return [...n].slice(0, NUMEROS_MAX).map(formaterNumero);
}

// --- Calendrier ---

// Date de Paris d'un instant, en jours entiers depuis l'époque (minuit UTC de la date de Paris).
function jourParis(instant: Date): number {
  const p = partiesParis(instant);
  return Date.UTC(p.annee, p.mois - 1, p.jour) / JOUR_MS;
}

// ShippingDate (yyyy-MM-dd, date de Paris supposée) ou instant ISO.
function jourDe(valeur: string): number | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valeur);
  if (d) return Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3])) / JOUR_MS;
  const t = Date.parse(valeur);
  return Number.isNaN(t) ? null : jourParis(new Date(t));
}

// Jours ouvrés d tels que jour(depuis) < d <= jour(maintenant), à l'heure de Paris (calendrier de core/route/calendrier.ts).
export function joursOuvresEntre(depuis: number, maintenant: Date): number {
  let n = 0;
  for (let j = depuis + 1; j <= jourParis(maintenant); j++) {
    const d = new Date(j * JOUR_MS);
    if (estJourOuvre(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())) n++;
  }
  return n;
}

export const joursOuvresDepuis = (instant: Date, maintenant: Date): number => joursOuvresEntre(jourParis(instant), maintenant);

// REMB-DETAIL-1218 : date du remboursement le plus récent ; null pour une liste tronquée (null), vide ou illisible.
export function dernierRemboursement(dates: readonly string[] | null): string | null {
  if (dates === null || dates.length === 0 || dates.some((d) => Number.isNaN(Date.parse(d)))) return null;
  return dates.reduce((a, b) => (Date.parse(a) >= Date.parse(b) ? a : b));
}

function joursDepuis(valeur: string | null, maintenant: Date): number | null {
  const j = valeur === null ? null : jourDe(valeur);
  return j === null ? null : Math.max(0, jourParis(maintenant) - j);
}

// Jours ouvrés depuis une date (création Shopify, ShippingDate) ; null si illisible. Garde d'âge de T10 (core/route.ts, §3.1 A, 2026-11-16),
// rejouée à l'exécution avec celle de T11 (jobs/actions.ts, gardeTemporelle).
export function joursOuvresDepuisDate(valeur: string | null, maintenant: Date): number | null {
  const j = valeur === null ? null : jourDe(valeur);
  return j === null ? null : joursOuvresEntre(j, maintenant);
}

// Premier passage : deux jours ouvrés en arrière, à la même heure.
export function deuxJoursOuvresAvant(maintenant: Date): Date {
  let d = maintenant;
  for (let ouvres = 0; ouvres < 2; ) {
    d = new Date(d.getTime() - JOUR_MS);
    const p = partiesParis(d);
    if (estJourOuvre(p.annee, p.mois, p.jour)) ouvres++;
  }
  return d;
}

// --- Futurlog ---

export interface EtatFuturlog {
  etat: number; // état minimal des colis, sinon celui de la commande ; 6 = annulée (échelle des commandes)
  etatsColis: number[]; // échelle des commandes (ETAT_DU_COLIS)
  etatBrut: number; // même minimum en codes Futurlog bruts : l'observation date chaque changement réel (immobileJO)
  colise: boolean;
}

// Les colis ont leur propre échelle (relevé GetShipments du 2026-11-10, 60 jours) : 35 Colisé, 40 Expédiée, 50 Prise en
// charge par le transporteur, 55, 60, 70, 90. Table fermée vers l'échelle des commandes (GetStates) que lit le routeur :
// 35 est la commande 30 colisée ; 50 se lit 55, le sens prudent (55 exige la preuve du transporteur, R14 b). Tout autre code
// (0 relevé sur deux colis) reste brut et sort en C15.
const ETAT_DU_COLIS: Readonly<Record<number, number>> = { 35: 30, 50: 55 };
const versEtatCommande = (code: number): number => ETAT_DU_COLIS[code] ?? code;

// Une seule expédition lisible par n° : deux entrées (reliquat, recouvrement) ne disent pas laquelle fait foi (question 19).
export function etatFuturlog(expeditions: ExpeditionFuturlog[] | undefined): EtatFuturlog | null {
  if (!expeditions || expeditions.length !== 1) return null;
  const e = expeditions[0]!;
  const codes = e.colis.map((c) => c.codeEtat);
  if (e.codeEtat === null || codes.some((c) => c === null)) return null;
  const bruts = codes as number[];
  const etatsColis = bruts.map(versEtatCommande);
  const sansColis = e.codeEtat === 6 || bruts.length === 0;
  return {
    etat: sansColis ? e.codeEtat : Math.min(...etatsColis),
    etatsColis,
    etatBrut: sansColis ? e.codeEtat : Math.min(...bruts),
    // Colisé (routage.md §3.1, flux-ou-est-mon-colis.md A2) : au moins un colis, chaque colis porte son n° de suivi et
    // aucun n'a encore de ShippingDate (la date se pose à l'enlèvement).
    colise: e.colis.length > 0 && e.colis.every((c) => c.numeroSuivi !== null && c.dateExpedition === null),
  };
}

export function vueDeExpeditions(numero: string, expeditions: ExpeditionFuturlog[] | undefined): VueColis | null {
  const e = etatFuturlog(expeditions);
  return e === null ? null : { commande: numero, etat: e.etatBrut, colise: e.colise };
}

// Somme des ParcelLines de tous les colis comparée aux OrderLines, par code produit ; null si une liste n'est pas lue.
export function ecartLignes(e: ExpeditionFuturlog): boolean | null {
  if (e.colis.length === 0 || e.lignesCommande === null || e.colis.some((c) => c.lignes === null)) return null;
  const sommer = (lignes: LigneFuturlog[], total: Map<string, number>): boolean => {
    for (const l of lignes) {
      if (l.codeProduit === null || l.quantite === null) return false;
      total.set(l.codeProduit, (total.get(l.codeProduit) ?? 0) + l.quantite);
    }
    return true;
  };
  const colis = new Map<string, number>();
  const commande = new Map<string, number>();
  if (!e.colis.every((c) => sommer(c.lignes!, colis)) || !sommer(e.lignesCommande, commande)) return null;
  if (colis.size !== commande.size) return true;
  return [...commande].some(([code, q]) => colis.get(code) !== q);
}

// Manque pur (R10b) : somme des ParcelLines de tous les colis comparée aux OrderLines, par code produit. Rend les lignes dont des unités commandées ne
// sont dans aucun colis (commandé moins expédié), seulement si TOUT le reste est sûr : colis présents, listes lues, chaque code expédié figure dans la
// commande (sinon substitution) et sans dépasser sa quantité commandée (sinon surplus). Rien ne manque : null. La question 19 reste ouverte (un reliquat
// légitime donne le même écart) : c'est le réglage `manque_prouve_par_lignes` qui décide de s'en servir (commandeLue).
export function manquePur(e: ExpeditionFuturlog): { sku: string; quantite: number }[] | null {
  if (e.colis.length === 0 || e.lignesCommande === null || e.colis.some((c) => c.lignes === null)) return null;
  const sommer = (lignes: LigneFuturlog[], total: Map<string, number>): boolean => {
    for (const l of lignes) {
      if (l.codeProduit === null || l.quantite === null || !Number.isSafeInteger(l.quantite) || l.quantite < 0) return false;
      total.set(l.codeProduit, (total.get(l.codeProduit) ?? 0) + l.quantite);
    }
    return true;
  };
  const colis = new Map<string, number>();
  const commande = new Map<string, number>();
  if (!e.colis.every((c) => sommer(c.lignes!, colis)) || !sommer(e.lignesCommande, commande)) return null;
  const manque: { sku: string; quantite: number }[] = [];
  for (const [code, q] of colis) {
    const voulu = commande.get(code);
    if (voulu === undefined || q > voulu) return null;
  }
  for (const [code, voulu] of commande) {
    const recu = colis.get(code) ?? 0;
    if (voulu > recu) manque.push({ sku: code, quantite: voulu - recu });
  }
  return manque.length === 0 ? null : manque;
}

// La ShippingDate la plus récente des colis : l'immobilité la plus courte, donc la plus prudente. Lue aussi à l'exécution de T11
// (jobs/actions.ts, gardeTemporelle) sur les dates relues.
export function derniereDate(dates: readonly (string | null)[]): string | null {
  const lisibles = dates.filter((d): d is string => d !== null && jourDe(d) !== null);
  return lisibles.length === 0 ? null : lisibles.reduce((a, b) => (jourDe(a)! >= jourDe(b)! ? a : b));
}
const derniereExpedition = (e: ExpeditionFuturlog): string | null => derniereDate(e.colis.map((c) => c.dateExpedition));

function transporteurCommun(e: ExpeditionFuturlog): string | null {
  const codes = new Set(e.colis.map((c) => c.transporteur));
  return codes.size === 1 ? [...codes][0]! : null;
}

// --- Commandes ---

// Observation de la commande au passage : avant fusion (null à la première vue) et après (store/db.ts, fusionnerObservation).
export interface PaireObservation {
  ancienne: Observation | null;
  nouvelle: Observation;
}

const FULFILLMENTS: readonly string[] = ['FULFILLED', 'UNFULFILLED'];

export interface LecturesCommande {
  numero: string; // '#15400', clé de Entree.commandes
  shopify: CommandeShopify;
  expeditions: ExpeditionFuturlog[] | undefined; // entrées Futurlog de ce n° dans la relecture du passage
  manqueParLignes: boolean; // réglage `manque_prouve_par_lignes` (R10b) : les lignes prouvent un manque pur ; coupé par défaut (question 19)
  erreurs: ReadonlySet<string> | null; // n° en erreur selon GetOrderErrors, lu une fois par passage ; null = non lu ou forme inconnue (R10)
  observation: PaireObservation | null;
  // Date du premier message de l'unité (ISO), celle que lit manqueRenvoyable (core/route.ts) : sans elle, la borne de livraison déduite de l'observation n'est pas posée.
  premierMessageLe?: string | null;
  demandeur: string;
  autresLues: boolean; // l'historique Shopify du demandeur a été lu en entier (R6)
  casEnregistre: boolean; // un autre fil a une décision sur ce n° depuis 60 jours (R11 f), lu en base
  maintenant: Date;
}

// Table des champs de CommandeLue (même règle : non lu = valeur prudente).
// numero                     n° cité, normalisé
// etat, etatsColis           Futurlog relu dans le passage (etatFuturlog) ; 0 si illisible, avec etatRelu = false
// carrierCode                CarrierCode commun à tous les colis, sinon null
// colise                     Futurlog : au moins un colis, tous avec n° de suivi et sans ShippingDate
// ageColisageMinJO           jours ouvrés depuis la première vue colisée (borne basse vraie) ; null si non colisée
// ageColisageMaxJO           jours ouvrés depuis la dernière vue non colisée, connue au seul passage qui voit le colisage ;
//                            sinon null (historique_colisage_insuffisant) : la base ne garde pas la dernière vue non colisée
// immobileJO                 état 40 : jours ouvrés depuis la ShippingDate la plus récente (§3.1) ; autres états : depuis
//                            etatDepuis si un passage antérieur a vu la commande (borne basse), null à la première vue
// (55 et 60 : etatDepuis est NOTRE première vue du nouvel état, non la date du changement. immobileJO est donc une borne basse de l'âge
// réel, en retard d'au plus l'écart entre deux passages, davantage après des passages manqués ; ancienne.derniereVue donnerait la borne haute,
// mais elle n'est plus connue aux passages suivants. Tranché le 2026-11-15 : accepté et documenté, routage.md §3.1 ligne B.)
// changementEtatDate         un changement d'état daté par nos passages (etatDepuis postérieur à la première vue) : sans lui, immobileJO d'un
//                            état 55 ou 60 est une borne basse, qui ne prouve pas un mouvement récent (T11)
// colisSuivi                 n° de suivi et TrackingUrl de chaque colis de l'entrée Futurlog unique (source de {lien_suivi}, core/route/lien-suivi.ts) ;
//                            vide sans entrée lisible
// preuveTransporteur         null : la ligne C (F1 puis T2) n'est pas ouverte sur le suivi lu (R14 b ; SUIVI-COLIS-1202, lot à part), donc 55 et 60
//                            vont en exception ; le lien de T11 et T12 n'est qu'une adresse insérée
// suiviTransporteur          événements Shopify de la commande (UPS aujourd'hui), s'il y en a ; sinon absent (la page Colis Privé est lue par le passage)
// creeeIlYaJours             Shopify createdAt, jours calendaires
// creeeIlYaJO                Shopify createdAt, jours ouvrés (joursOuvresEntre) ; null si la date est illisible (garde de T10)
// expedieeIlYaJours          ShippingDate la plus récente, jours calendaires ; null sans date
// livreeIlYaJours            null : Futurlog ne date pas la livraison
// etatRelu                   une seule expédition lisible pour ce n° dans la relecture du passage (R14 a), historique du
//                            demandeur lu en entier (sinon lecture incomplète, §2 étape 6)
// ecartParcelOrderLines      ecartLignes ; null si une liste n'est pas lue
// fulfillment                FULFILLED et UNFULFILLED tels quels ; toute autre valeur (11 dans Shopify) devient PARTIALLY_FULFILLED,
//                            qui n'ouvre ni T1 (exige UNFULFILLED) ni T4 (exige FULFILLED)
// retourExistant             un retour Shopify, quel que soit son statut (prudent)
// remboursement, articleRembourse, lignes, codePostal, raisonSociale, prenom : Shopify
// annulee                    Shopify cancelledAt, ou état Futurlog 6
// commandeIncomplete         GetOrderErrors (R10) : vrai si la lecture manque (null) ou si le n° y figure ; faux seulement pour une lecture
//                            réussie qui ne contient pas ce n°
// articleRecuEgalLigneCommandee  vrai (prudent) sauf si le réglage `manque_prouve_par_lignes` vaut oui ET que les lignes prouvent un manque pur (manquePur) :
//                            l'article reçu n'est toujours pas extrait par A et B, le manque prouvé le remplace (R10b, question 19 ouverte)
// manque                     manquePur ; livreeLe : Shopify deliveredAt (toutes les expéditions non annulées livrées, la plus tardive) s'il existe ; sinon,
//                            si l'état observé est livré (90) et qu'une borne basse existe (observation.nouvelle.etatAvantVuLe : dernière vue avant le
//                            changement d'état), cette borne basse, à condition que l'entrée courante en 90 soit la première (livreeVueLe = etatDepuis :
//                            après 90, autre, 90, la livraison a déjà été vue avant la borne) et que le premier message de l'unité soit au plus tôt à la
//                            première vue de l'état livré (etatDepuis) ; null sinon (ne remplit pas livreeIlYaJours).
//                            Prudent seulement si Futurlog passe à 90 sans retard (non mesuré, suivi T64-LAG-FUTURLOG) : la livraison est alors dans
//                            ]borne basse, etatDepuis] et compter depuis la borne basse surestime le délai ; un retard de Futurlog la place avant la borne
//                            et peut ouvrir T64 à tort. Un message antérieur à etatDepuis pourrait précéder la livraison réelle : pas de borne.
//                            Mesure du 2026-11-22 : Shopify ne date que les colis UPS (environ 15 %).
// casEnregistre              lu en base sur les n° extraits des autres fils (R11 f), ou n° cité par un autre fil du passage
// emailIdentique             e-mail de la commande égal à l'adresse du demandeur
export function livraisonBornee(obs: PaireObservation | null, etatLu: number | undefined, premierMessageLe: string | null): string | null {
  if (obs === null || etatLu !== ETAT_LIVRE || obs.nouvelle.etat !== ETAT_LIVRE) return null;
  const borne = obs.nouvelle.etatAvantVuLe;
  if (!borne || premierMessageLe === null) return null;
  // Revue adverse : un 90 déjà vu avant l'entrée courante (90, autre, 90) date la livraison avant la borne ; aucune borne, T4.
  if (obs.nouvelle.livreeVueLe?.getTime() !== obs.nouvelle.etatDepuis.getTime()) return null;
  const message = Date.parse(premierMessageLe);
  if (Number.isNaN(message) || message < obs.nouvelle.etatDepuis.getTime()) return null;
  return borne.toISOString();
}

// LIVREE-APRES-1225 : voir CommandeLue.livreeConnueLe. Déjà livrée à la première vue, ou livrée puis revenue en route : inconnu.
export function livraisonConnueLe(obs: PaireObservation | null, etatLu: number | undefined, livraisonLe: string | null | undefined): string | null {
  if (livraisonLe) return livraisonLe;
  if (obs === null || etatLu !== ETAT_LIVRE || obs.nouvelle.etat !== ETAT_LIVRE || !obs.nouvelle.etatAvantVuLe) return null;
  return obs.nouvelle.livreeVueLe?.getTime() === obs.nouvelle.etatDepuis.getTime() ? obs.nouvelle.etatDepuis.toISOString() : null;
}

export function commandeLue(l: LecturesCommande): CommandeLue {
  const exp = l.expeditions?.length === 1 ? l.expeditions[0]! : null;
  // RENVOI-SUIVI-1223 : expédition d'un renvoi (`#19387BIS`, core/renvoi.ts). La livraison et le suivi lus dans Shopify sont ceux du premier colis : ignorés.
  const renvoi = l.expeditions?.[0] !== undefined && l.expeditions[0].numero !== l.numero;
  const f = etatFuturlog(l.expeditions);
  const obs = l.observation;
  const colise = f?.colise ?? false;
  const shipping = exp ? derniereExpedition(exp) : null;
  let ageMin: number | null = null;
  let ageMax: number | null = null;
  let immobile: number | null = null;
  if (f !== null && obs !== null) {
    if (colise && obs.nouvelle.coliseDepuis !== null) ageMin = joursOuvresDepuis(obs.nouvelle.coliseDepuis, l.maintenant);
    if (colise && obs.ancienne !== null && !obs.ancienne.colise) ageMax = joursOuvresDepuis(obs.ancienne.derniereVue, l.maintenant);
    if (f.etat !== 40 && obs.ancienne !== null) immobile = joursOuvresDepuis(obs.nouvelle.etatDepuis, l.maintenant);
  }
  if (f?.etat === 40 && shipping !== null) immobile = joursOuvresEntre(jourDe(shipping)!, l.maintenant);
  const s = l.shopify;
  const manque = exp ? manquePur(exp) : null;
  // Lot IA-1 B (2026-11-13) : une commande colisée n'a pas plus d'âge de colisage que de jours ouvrés depuis sa création Shopify,
  // y compris à la première vue ou après un passage manqué (sans quoi « historique insuffisant »). Borne haute seulement.
  if (f !== null && colise && s.creeeLe !== null) {
    const creeeJour = jourDe(s.creeeLe);
    if (creeeJour !== null) {
      const borne = joursOuvresEntre(creeeJour, l.maintenant);
      ageMax = ageMax === null ? borne : Math.min(ageMax, borne);
    }
  }
  return {
    numero: l.numero,
    etat: f?.etat ?? 0,
    etatsColis: f?.etatsColis ?? [],
    carrierCode: exp ? transporteurCommun(exp) : null,
    ...((s.titresLivraison ?? []).some((t) => /mondial\s*relay/i.test(t)) ? { livraisonRelais: true } : {}),
    colise,
    ageColisageMinJO: ageMin,
    ageColisageMaxJO: ageMax,
    immobileJO: immobile,
    changementEtatDate: obs !== null && obs.nouvelle.etatDepuis.getTime() > obs.nouvelle.premiereVue.getTime(),
    colisSuivi: exp ? exp.colis.map((c) => ({ numeroSuivi: c.numeroSuivi, url: c.urlSuivi })) : [],
    preuveTransporteur: null,
    creeeIlYaJours: joursDepuis(s.creeeLe, l.maintenant),
    creeeIlYaJO: joursOuvresDepuisDate(s.creeeLe, l.maintenant),
    expedieeIlYaJours: joursDepuis(shipping, l.maintenant),
    livreeIlYaJours: null,
    etatRelu: f !== null && l.autresLues,
    ecartParcelOrderLines: exp ? ecartLignes(exp) : null,
    fulfillment: FULFILLMENTS.includes(s.statutExpedition) ? (s.statutExpedition as 'FULFILLED' | 'UNFULFILLED') : 'PARTIALLY_FULFILLED',
    retourExistant: s.statutsRetours.length > 0,
    remboursement: s.remboursement,
    annulee: s.annuleeLe !== null || f?.etat === 6,
    articleRembourse: s.articleRembourse,
    commandeIncomplete: l.erreurs === null || l.erreurs.has(l.numero),
    articleRecuEgalLigneCommandee: !(l.manqueParLignes && manque !== null),
    manque,
    livreeLe: (renvoi ? null : s.livraisonLe) ?? livraisonBornee(obs, f?.etat, l.premierMessageLe ?? null),
    livreeConnueLe: renvoi ? null : livraisonConnueLe(obs, f?.etat, s.livraisonLe),
    lignes: s.lignes,
    casEnregistre: l.casEnregistre,
    emailIdentique: s.email !== null && l.demandeur !== '' && s.email === l.demandeur,
    emailProche: s.email !== null && l.demandeur !== '' && emailProche(s.email, l.demandeur),
    codePostal: s.codePostal,
    raisonSociale: s.raisonSociale,
    prenom: s.prenom,
    ...(renvoi ? { renvoi: true } : {}),
    // Lot D : lectures ajoutées, recopiées seulement quand le connecteur les a lues (une commande construite sans elles reste identique).
    ...(s.pays === undefined ? {} : { pays: s.pays }),
    ...(s.statutFinancier === undefined ? {} : { statutFinancier: s.statutFinancier }),
    // REMB-DETAIL-1218 : dernier remboursement daté et somme remboursée, recopiés seulement quand le connecteur les a lus.
    ...(s.remboursementsLe === undefined ? {} : { rembourseLe: dernierRemboursement(s.remboursementsLe) }),
    ...(s.montantRembourse === undefined ? {} : { montantRembourse: s.montantRembourse }),
    // RENVOI-PROPOSE-1219 : lignes avec SKU, lues par la seule préparation simulée d'un renvoi (core/preparation.ts renvoiProposeDeDecision), jamais par le routeur.
    ...(s.lignesSku === undefined ? {} : { lignesSku: s.lignesSku }),
    // SUIVI-COLIS-1202 : événements Shopify lus avec la commande (même appel, aucune lecture de plus) ; posé seulement quand il y en a. La page
    // Colis Privé, elle, n'est lue que par le passage, sous sa porte (jobs/passage.ts lireSuivisTransporteur).
    ...(renvoi || s.suiviShopify == null || s.suiviShopify.length === 0 ? {} : { suiviTransporteur: faitDeSuivi('shopify', s.suiviShopify) }),
  };
}

// Autre commande du demandeur (R6, R9). Inconnue de Futurlog : état 1 (pas encore expédiée, non colisée), ce qui la garde
// plausible pour un suivi et déclenche la lecture d'urgence de R9 plutôt que de l'oublier.
export function autreCommande(s: CommandeShopify, expeditions: ExpeditionFuturlog[] | undefined, maintenant: Date): AutreCommande {
  const f = etatFuturlog(expeditions);
  const exp = expeditions?.length === 1 ? expeditions[0]! : null;
  return {
    numero: s.numero,
    etat: s.annuleeLe !== null ? 6 : (f?.etat ?? 1),
    colise: f?.colise ?? false,
    creeeIlYaJours: joursDepuis(s.creeeLe, maintenant),
    creeeIlYaJO: joursOuvresDepuisDate(s.creeeLe, maintenant),
    expedieeIlYaJours: exp ? joursDepuis(derniereExpedition(exp), maintenant) : null,
    livreeIlYaJours: null,
    creeeLe: s.creeeLe, // R6 : une commande créée après le dernier message n'est pas une concurrente (docs/routage.md R6, 2026-11-16)
  };
}

// --- Doublons du passage (R4, R11 e) ---

export interface CandidatDoublon {
  filId: string;
  demandeur: string;
  numero: string | null; // n° de A normalisé ('#15400') : le routeur exige qu'il soit le n° retenu ; null = absence de n°
  intention: string | null; // intention de A ; null (A en échec) : jamais groupé
  authentifie: boolean; // R13 a ; non lu pour grouper, lu pour élire (calculerDoublons) et par jobs/passage.ts
  recuLe: number;
}

// Groupe de doublons de chaque fil (R4, R11 e, routage.md définition du doublon) : même demandeur, même intention A, même n°,
// une absence de n° valant tout n° du même demandeur et de la même intention. L'absence relie donc deux n° distincts : le
// groupe est la composante entière, (demandeur, intention) dès qu'un fil n'a pas de n°. null : jamais groupé.
export function groupesDoublons(candidats: CandidatDoublon[]): Map<string, string | null> {
  const paire = (c: CandidatDoublon): string | null => (c.demandeur === '' || c.intention === null ? null : JSON.stringify([c.demandeur, c.intention]));
  const sansNumero = new Set(candidats.filter((c) => c.numero === null).map(paire));
  return new Map(candidats.map((c) => {
    const p = paire(c);
    return [c.filId, p === null ? null : sansNumero.has(p) ? p : JSON.stringify([c.demandeur, c.intention, c.numero])];
  }));
}

// Même groupe dans le passage : l'élu est le plus récent par dernier message (à égalité, l'id le plus grand), parmi les fils
// authentifiés s'il y en a (R11 e, R13 b : un fil non authentifié ne gagne jamais l'élection face à un fil authentifié) ;
// sinon parmi tout le groupe, dont jobs/passage.ts sort alors chaque fil en exception. Un seul élu par groupe : jamais deux
// fils d'un même groupe qui agissent. `taille` : fils du groupe ; `elu` : id du fil élu (le fil lui-même s'il est seul).
function elireDansGroupes(candidats: CandidatDoublon[]): Map<string, { taille: number; elu: string }> {
  const groupes = groupesDoublons(candidats);
  const sortie = new Map<string, { taille: number; elu: string }>();
  for (const c of candidats) {
    const cle = groupes.get(c.filId);
    const groupe = cle === null ? [c] : candidats.filter((o) => groupes.get(o.filId) === cle);
    const authentifies = groupe.filter((o) => o.authentifie);
    const eligibles = authentifies.length > 0 ? authentifies : groupe;
    const elu = eligibles.reduce((a, b) => (b.recuLe > a.recuLe || (b.recuLe === a.recuLe && b.filId > a.filId) ? b : a));
    sortie.set(c.filId, { taille: groupe.length, elu: elu.filId });
  }
  return sortie;
}

export function calculerDoublons(candidats: CandidatDoublon[]): Map<string, Entree['doublons']> {
  return new Map([...elireDansGroupes(candidats)].map(([filId, g]) => [filId, { autresFils: g.taille - 1, elu: g.elu === filId }]));
}

// Fil élu du groupe de doublons de chaque fil qui n'est pas lui-même l'élu (dossiers : il rejoint le dossier de l'élu, store/dossiers.ts).
export function elusDesDoublons(candidats: CandidatDoublon[]): Map<string, string> {
  return new Map([...elireDansGroupes(candidats)].filter(([filId, g]) => g.taille > 1 && g.elu !== filId).map(([filId, g]) => [filId, g.elu]));
}

// --- Réponse à la demande de précision (REPRISE-APRES-DEMANDE-1203) ---
// La demande T9 partie dans ce fil (store/db.ts derniereDemandeDuFil : identifiants de notre envoi, message décidé, variante de la décision, lus en base)
// est située dans le fil Gmail ; le message d'origine est l'unité que le routeur a décidée (R1, analyserFil sur le fil coupé avant notre T9), relue dans
// Gmail à chaque passage, jamais écrite. null (aucune reprise, état d'avant) : variante absente ou hors liste, notre envoi introuvable dans le fil, unité
// d'origine qui n'est pas celle de la décision (autre message décidé), ou déjà reprise par l'équipe avant la demande.
export interface DemandeEnBase { messageId: string | null; gmailMessageId: string | null; messageGmail: string | null; variante: string | null }
export interface DemandeLue { variante: Manque; origine: string; demandeur: string; numeros: string[] }
export function origineDeLaDemande(fil: FilGmail, boite: string, nos: NosEnvois, d: DemandeEnBase, accuses: readonly string[] = ACCUSES_PAR_DEFAUT): DemandeLue | null {
  if (d.variante === null || !(MANQUES as readonly string[]).includes(d.variante) || d.messageGmail === null) return null;
  const notre = { messageIds: new Set(d.messageId === null ? [] : [idNormalise(d.messageId)]), gmailIds: new Set(d.gmailMessageId === null ? [] : [d.gmailMessageId]) };
  const i = fil.messages.findIndex((m) => estNotreEnvoi(m, notre));
  if (i <= 0) return null;
  const a = analyserFil({ ...fil, messages: fil.messages.slice(0, i) }, boite, nos, accuses);
  if (a.type !== 'retenu' || a.fil.dernierMessage !== d.messageGmail || a.fil.humain) return null;
  return { variante: d.variante as Manque, origine: texteUnite(a.fil), demandeur: a.fil.demandeur, numeros: numerosCites(a.fil, null, null) };
}

// --- Entree ---

export interface ParametresEntree {
  fil: FilAnalyse;
  commandeSeuleDuClient?: CommandeLue; // RENVOI-PROPOSE-1219 : rejeu seulement (jobs/passage.ts), recopiée telle quelle sur l'entrée
  maintenant: Date;
  passage: NomPassage | null;
  rang: number;
  A: SortieClassifieur | null;
  B: SortieClassifieur | null;
  commandes: Record<string, CommandeLue>;
  autresCommandes: AutreCommande[];
  historiqueLu?: boolean;
  doublons: Entree['doublons'];
  numerosConnusBase: string[];
  stocke: EtatStocke;
  // Lot conversation L2 : positions `auto` lues par jobs/passage.ts (core/gestes-positions.ts, lot L3) ; absent : toutes coupées.
  reglages?: { reponseReclamation: boolean; clotureFormule: boolean };
  // Lot V2 : `renvoi_sur_manque_lignes` ouvert (et renvoi non coupé), lu par jobs/passage.ts ; absent : fermé, T4 comme avant (Contexte.renvoiSurManque).
  renvoiSurManque?: boolean;
  // Lot V4 : codes de T19 à T22 ouverts (`brouillons_ouverts`), lus par jobs/passage.ts ; absent : tous fermés (core/route/types.ts brouillonFerme).
  brouillonsOuverts?: readonly string[];
  // Flux manquants et parcours autonomes (Simon, 2026-11-22, store/modeles.ts lireReglagesDuRouteur) : flux coupés, suite sans validation après des pièces
  // lues conformes, valeurs renseignées des conditions du moteur. Absent : contexte d'avant (aucune clé posée).
  parcours?: { fluxCoupes?: readonly string[]; suitePiecesSansValidation?: boolean; valeursRenseignees?: Readonly<Record<string, readonly string[]>>; leveesMoteur?: readonly string[]; suite?: ReglagesSuite; retourCoupe?: boolean };
  // Suites : type lu par le classifieur de suite (core/suite.ts suiteDeLIa), porté jusqu'au routage final ; absent : la règle seule.
  lectureSuite?: LectureSuite;
  // REPRISE-APRES-DEMANDE-1203 : demande de précision T9 de ce fil relue (origineDeLaDemande), et sa réponse par la même expéditrice ; absente : aucune reprise.
  demande?: { variante: Manque; origine: string };
}

// Entrées lues dans l'état stocké du service (envois et tickets réels, plafond) par jobs/passage.ts ; le rejeu ne lit pas l'état.
export interface EtatStocke {
  plafondParPassage: number | null;
  historiqueEnvois: Entree['historiqueEnvois'];
  modeleDejaEnvoye: string | null;
  envoiTente: boolean;
  ticketF1: Contexte['ticketF1'];
  ticketF1Ouvert: boolean;
  // Validation humaine du dossier (migration 0038, store/validations.ts), lue par jobs/passage.ts seulement si elle porte sur le message décidé
  // (message_vu) : le fil passe VALIDE_HUMAIN et le routeur décide F2 puis T5, ou F3 puis T8 (core/route.ts, R11 c). Absente : null.
  validation?: ValidationEntree | null;
  // Lot conversation L2 (D-C1, D-C8) : conversation du dossier courant du fil (store/dossiers.ts conversationDuFil, lot L4). `attente` : modèle que la
  // cliente doit recevoir en réponse et commande du dossier, si la conversation n'est pas gelée et attend la cliente ; `auRepos` : rien en cours
  // (core/conversation.ts auReposPourFormule, réclamation et fiche de remboursement ouvertes comprises). Absente ou null : aucune.
  conversation?: { attente: { modele: string; commande: string | null; photosDejaRecues?: PhotoRecue[] } | null; auRepos: boolean } | null;
  reclamations?: Contexte['reclamations']; // D-C4 : réclamations ouvertes par n° (store/db.ts reclamationsOuvertes, lot L4)
  ticketsFuturlog?: Contexte['ticketsFuturlog']; // COLIS-IMMOBILE-1223 : tickets Futurlog par n° (store/tickets-commande.ts), jamais en rejeu
  // RELANCE-NOUVEAU-FIL-1219 : l'équipe est la dernière autrice d'un autre fil du même demandeur sous 30 jours (store/db.ts equipeDerniereAilleurs),
  // lu par le passage seulement quand le fil cite un message de la boutique (FilAnalyse.citeBoutique). Jamais en rejeu. Absent : non lu.
  equipeAilleurs?: boolean;
  spamAncien?: boolean; // SPAM-REMONTE-1223 : message sorti du Spam plus de trois jours après son arrivée (jobs/passage.ts)
}

export interface ValidationEntree {
  dossier: 'flux_3' | 'flux_4'; // F2 : flux 3 ; F3 : flux 4
  numero: string; // '#15400', la commande validée
  dejaTicket: boolean; // un ticket (commande, code) existe hors `echec`
}

export const SANS_ETAT_STOCKE: EtatStocke = {
  plafondParPassage: null, historiqueEnvois: [], modeleDejaEnvoye: null, envoiTente: false, ticketF1: null, ticketF1Ouvert: false, validation: null,
  conversation: null,
};

// --- Rejeu chaîné (lot 3, tranche 1) ---
// Ce que le service AURAIT laissé après un rang simulé : ce qu'il aurait envoyé, ce qu'il attend. Le rang suivant d'un même fil est rejoué dans cet état
// (jobs/passage.ts, ParametresPassage.etatSimule) et non comme une demande neuve. Aucune lecture des messages de l'équipe, jamais : l'état ne vient que
// de la décision simulée du rang précédent. Codes et instants seulement. Écart à la conception : champ frère de `rejeu` (qui reste un nombre de jours),
// et non `rejeu.etatSimule`.
export interface EtatSimule {
  modeleDejaEnvoye: string | null; // code du dernier envoi simulé (T<n>, modèle appris A<n>, réponse de la base BASE) : T9, T15, T18 y portent l'attente
  messagesSortants: number; // nos envois simulés avant le rang suivant (le fil d'un rang > 1 est lu sans les messages de l'équipe : 0 sans cet état)
  // ATTENTE-SIMULEE-COMMANDE-1219 : `commande`, le n° retenu au rang d'une demande de pièces (T4, T7, T16), comme `envois.commande` en base ; absent ailleurs.
  envois: { code: string; le: string; commande?: string }[]; // envois simulés (T<n>, A<n>, BASE ; une fusion y met ses deux codes), instant ISO
  ticketF1: 'confirme' | null; // une réclamation F1 simulée (jamais lue dans Futurlog)
  // Lot R1 (rejeu par fil entier) : tickets Futurlog simulés F1 à F5 (commande retenue, instant) et gestes préparés simulés (type, instant). Absents : aucun.
  // L'état porte les tickets, pas `tickets_simules` (cette table exige une décision et n'a qu'un écrivain).
  tickets?: { code: CodeTicketSimule; commande: string | null; le: string }[];
  gestes?: { type: TypeGesteSimule; le: string }[];
  // Tranche 3c : état de conversation simulé (core/conversation.ts), rejoué rang par rang ; absent = état initial. Il ne change pas la route du rang
  // suivant (le routeur ne le lit pas encore) : il mesure ce que le moteur de conversation aurait attendu (cliente, Futurlog, équipe).
  conversation?: EtatConversation;
}
export const CODES_TICKET_SIMULE = ['F1', 'F2', 'F3', 'F4', 'F5'] as const;
export type CodeTicketSimule = (typeof CODES_TICKET_SIMULE)[number];
export const TYPES_GESTE_SIMULE = ['annulation', 'adresse', 'renvoi', 'tva', 'retour'] as const; // copie de core/gestes-positions.ts TYPES_GESTE (fichier non décisif)
export type TypeGesteSimule = (typeof TYPES_GESTE_SIMULE)[number];
export const ETAT_SIMULE_VIDE: EtatSimule = { modeleDejaEnvoye: null, messagesSortants: 0, envois: [], ticketF1: null };
const ENVOIS_SIMULES_MAX = 20;
// Code d'un envoi simulé : modèle du registre (T<n>), modèle appris (A<n>, voie C) ou réponse tirée de la base de connaissance (BASE). Même forme dans la
// contrainte `simulations_etat_simule` (migrations 0065 puis 0070 : codes à trois chiffres).
export const CODE_ENVOI_SIMULE = /^(T\d{1,3}|A\d{1,6}|BASE)$/;

// Un envoi simulé n'existe que si la route PERMISE AUJOURD'HUI envoie un modèle : une route prévue mais pas encore ouverte (routeAujourdhui = exception)
// n'envoie rien, comme genreSimule (application/lib/simule.ts). Projection `cible` (lot R1, décision 1 de la conception du rejeu, Simon : « comme le
// système aurait tourné ») : la ROUTE visée compte, même si la route du jour reste l'exception (choix du moteur ou du recours en ombre). Seul l'enchaînement
// des rangs de l'ombre la passe ; la production (repriseParSuite, jobs/passage.ts) garde la route du jour.
export type Projection = 'jour' | 'cible';
export const envoiSimule = (s: Pick<Sortie, 'routeAujourdhui' | 'codeMessage'> & { route?: Sortie['route'] }, projection: Projection = 'jour'): boolean => {
  const route = projection === 'cible' ? s.route ?? s.routeAujourdhui : s.routeAujourdhui;
  return route !== 'exception' && route !== 'aucune_action' && s.codeMessage !== null;
};

// Conversation simulée d'un rang : RELANCE-SIMULEE d'abord, les échéances tombées avant ce message de la cliente sont jouées (core/conversation.ts
// echeancesSimulees : une relance unique si son code est validé, porte H8, puis la fin d'attente ; `garde` : l'équipe reprend au lieu de clore) ; puis
// le rang est une réponse de la cliente (lue « autre » : le texte n'est pas relu ici, toute réponse annule l'échéance et termine une attente de la cliente
// vers l'équipe), puis l'envoi simulé et la réclamation F1 produisent l'état (apresEnvoi ; un envoi refusé, deux questions de suite par exemple, laisse
// l'état inchangé). Une relance simulée se lit dans la conversation laissée (relances = 1), jamais envoyée.
// RELANCE-SIMULEE-DELAI : `delais`, les délais réglés par l'équipe (store/conversations.ts lireDelais, lus une fois par exécution d'ombre) ; absents :
// délais par défaut du registre. RESERVATION-REFUS-OMBRE : `refus` reçoit chaque refus du producteur d'état (deux questions de suite, conversation
// gelée, relance hors échéance), les mêmes que reserverEnvoi oppose à un envoi réel ; le refus `sujet_pris` (une autre ligne prévue sur le même sujet,
// lu en base) n'a pas d'équivalent simulé.
export interface FaitsEcheanceSimulee { relanceValidee: (code: string) => boolean; garde: boolean; delais?: Delais; refus?: (motif: RefusEnvoi, code: string) => void }
const ECHEANCES_FERMEES: FaitsEcheanceSimulee = { relanceValidee: () => false, garde: true };
// Lot suites (directive de Simon du 2026-11-23 : « jamais deux questions de suite » n'est plus un motif de rendre la main) : le routeur a lu la suite et
// l'a traitée (Diagnostic.suite, issue `traitee`) et la route du jour envoie : l'attente de la cliente se termine sans attente, comme la reprise du n°
// (D-C2), et le modèle de la raison nouvelle peut poser sa question. Étape suite coupée : jamais (parité). La production lit la même règle (jobs/passage.ts).
export const repriseParSuite = (s: Pick<Sortie, 'routeAujourdhui' | 'codeMessage'> & { route?: Sortie['route']; diagnostic?: Pick<Sortie['diagnostic'], 'suite'> }, projection: Projection = 'jour'): boolean =>
  envoiSimule(s, projection) && s.diagnostic?.suite?.issue === 'traitee';
type SortieRang = Pick<Sortie, 'routeAujourdhui' | 'codeMessage' | 'actions'> & { route?: Sortie['route']; diagnostic?: Partial<Pick<Sortie['diagnostic'], 'suite' | 'fusion' | 'numeroRetenu'>> };
// Lot R1 : ce que le rang a produit hors de la sortie du routeur. `projection` : voir envoiSimule ; `base` : la base de connaissance a proposé une réponse
// (envoi BASE, seulement si aucun modèle n'est envoyé) ; `geste` : geste préparé simulé (core/preparation.ts gesteDeDecision). Absent : rien de plus.
export interface ProduitDuRang { projection?: Projection; base?: boolean; geste?: TypeGesteSimule | null }
const codesEnvoyes = (sortie: SortieRang, o: ProduitDuRang): string[] => {
  if (envoiSimule(sortie, o.projection)) {
    const fusion = sortie.diagnostic?.fusion?.codes;
    return fusion === undefined ? [sortie.codeMessage!] : [...new Set([sortie.codeMessage!, ...fusion])];
  }
  return o.base === true ? ['BASE'] : [];
};
function conversationApresRang(avant: EtatSimule | null, sortie: SortieRang, le: Date, f: FaitsEcheanceSimulee, o: ProduitDuRang): EtatConversation {
  let c = CONVERSATION_INITIALE;
  const codes = codesEnvoyes(sortie, o);
  if (avant !== null) {
    const depart = avant.conversation ?? CONVERSATION_INITIALE;
    const code = depart.modeleAttendu === null ? undefined : RELANCE_DE[depart.modeleAttendu];
    const ech = echeancesSimulees(depart, le, { relanceValidee: code !== undefined && f.relanceValidee(code), garde: f.garde }, f.delais);
    c = apresReponse(ech.etat, 'autre', le, null, repriseDuNumero(ech.etat, codes.length > 0) || repriseParSuite(sortie, o.projection));
  }
  const produire = (code: string): void => {
    const r = apresEnvoi(c, code, le, f.delais);
    if ('refus' in r) f.refus?.(r.refus, code); else c = r.etat;
  };
  for (const code of codes) produire(code);
  if (sortie.actions.includes('F1')) produire('F1');
  return c;
}
const estInitiale = (c: EtatConversation): boolean => JSON.stringify(c) === JSON.stringify(CONVERSATION_INITIALE);

// ATTENTE-SIMULEE-COMMANDE-1219 (Brow.X, 2026-12-19) : une demande de pièces simulée garde la commande du rang, comme l'envoi réel garde celle du dossier
// (store/conversations.ts). Sans elle, la réponse de la cliente au rang suivant (attestation, photos) était lue comme une pièce non demandée.
export const CODES_ATTENTE_PIECES: readonly string[] = ['T4', 'T7', 'T16'];
const commandeDeLAttente = (code: string, sortie: SortieRang): { commande?: string } => {
  const n = sortie.diagnostic?.numeroRetenu ?? null;
  return CODES_ATTENTE_PIECES.includes(code) && typeof n === 'string' && n.length > 0 && n.length <= 40 ? { commande: n } : {};
};
// Commande de l'attente en cours de l'état simulé : celle du dernier envoi du modèle attendu ; null sans attente de la cliente ou sans commande gardée.
export function commandeAttendueSimulee(e: EtatSimule | null | undefined): string | null {
  const c = e?.conversation;
  if (e == null || c === undefined || c.gelee || c.attenteDe !== 'cliente' || c.modeleAttendu === null) return null;
  return e.envois.findLast((x) => x.code === c.modeleAttendu)?.commande ?? null;
}

// `f` : porte H8 des codes de relance et garde de fin d'attente ; absent : aucune relance validée et l'équipe reprend (jamais une clôture supposée).
// `o` (lot R1) : projection de la route cible, réponse de la base, geste préparé ; absent : comportement d'avant (route du jour, ni base ni geste).
export function etatApresRang(avant: EtatSimule | null, sortie: SortieRang, le: Date, f: FaitsEcheanceSimulee = ECHEANCES_FERMEES, o: ProduitDuRang = {}): EtatSimule {
  const base = avant ?? ETAT_SIMULE_VIDE;
  const codes = codesEnvoyes(sortie, o);
  const conversation = conversationApresRang(avant, sortie, le, f, o);
  const instant = le.toISOString();
  const tickets = [...(base.tickets ?? []), ...CODES_TICKET_SIMULE.filter((t) => sortie.actions.includes(t))
    .map((code) => ({ code, commande: sortie.diagnostic?.numeroRetenu ?? null, le: instant }))].slice(-ENVOIS_SIMULES_MAX);
  const gestes = [...(base.gestes ?? []), ...(o.geste == null ? [] : [{ type: o.geste, le: instant }])].slice(-ENVOIS_SIMULES_MAX);
  return {
    ...(estInitiale(conversation) ? {} : { conversation }),
    modeleDejaEnvoye: codes.length > 0 ? codes[0]! : base.modeleDejaEnvoye,
    messagesSortants: Math.min(ENVOIS_SIMULES_MAX, base.messagesSortants + (codes.length > 0 ? 1 : 0)),
    envois: codes.length > 0 ? [...base.envois, ...codes.map((code) => ({ code, le: instant, ...commandeDeLAttente(code, sortie) }))].slice(-ENVOIS_SIMULES_MAX) : base.envois,
    ticketF1: sortie.actions.includes('F1') ? 'confirme' : base.ticketF1,
    ...(tickets.length === 0 ? {} : { tickets }),
    ...(gestes.length === 0 ? {} : { gestes }),
  };
}

// Lu en base (jsonb) : une forme inattendue vaut « aucun état » (null), jamais un état deviné.
export function etatSimuleLu(brut: unknown): EtatSimule | null {
  let v = brut;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { return null; } }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (!Array.isArray(o.envois) || o.envois.length > ENVOIS_SIMULES_MAX) return null;
  const envois: EtatSimule['envois'] = [];
  for (const x of o.envois) {
    if (typeof x !== 'object' || x === null) return null;
    const e = x as Record<string, unknown>;
    if (typeof e.code !== 'string' || !CODE_ENVOI_SIMULE.test(e.code) || !instantLu(e.le)) return null;
    if (e.commande !== undefined && (typeof e.commande !== 'string' || e.commande.length === 0 || e.commande.length > 40)) return null;
    envois.push({ code: e.code, le: e.le as string, ...(e.commande === undefined ? {} : { commande: e.commande }) });
  }
  if (o.modeleDejaEnvoye !== null && (typeof o.modeleDejaEnvoye !== 'string' || !CODE_ENVOI_SIMULE.test(o.modeleDejaEnvoye))) return null;
  if (typeof o.messagesSortants !== 'number' || !Number.isInteger(o.messagesSortants) || o.messagesSortants < 0 || o.messagesSortants > ENVOIS_SIMULES_MAX) return null;
  if (o.ticketF1 !== null && o.ticketF1 !== 'confirme') return null;
  const tickets: NonNullable<EtatSimule['tickets']> = [];
  if (o.tickets !== undefined) {
    if (!Array.isArray(o.tickets) || o.tickets.length > ENVOIS_SIMULES_MAX) return null;
    for (const x of o.tickets as unknown[]) {
      const t = (typeof x === 'object' && x !== null ? x : {}) as Record<string, unknown>;
      if (!(CODES_TICKET_SIMULE as readonly unknown[]).includes(t.code) || !instantLu(t.le)) return null;
      if (t.commande !== null && (typeof t.commande !== 'string' || t.commande.length > 40)) return null;
      tickets.push({ code: t.code as CodeTicketSimule, commande: t.commande as string | null, le: t.le as string });
    }
  }
  const gestes: NonNullable<EtatSimule['gestes']> = [];
  if (o.gestes !== undefined) {
    if (!Array.isArray(o.gestes) || o.gestes.length > ENVOIS_SIMULES_MAX) return null;
    for (const x of o.gestes as unknown[]) {
      const g = (typeof x === 'object' && x !== null ? x : {}) as Record<string, unknown>;
      if (!(TYPES_GESTE_SIMULE as readonly unknown[]).includes(g.type) || !instantLu(g.le)) return null;
      gestes.push({ type: g.type as TypeGesteSimule, le: g.le as string });
    }
  }
  const conversation = o.conversation === undefined ? undefined : conversationLue(o.conversation);
  if (conversation === null) return null; // présente mais illisible : aucun état deviné
  return {
    ...(conversation === undefined ? {} : { conversation }), modeleDejaEnvoye: o.modeleDejaEnvoye as string | null, messagesSortants: o.messagesSortants, envois, ticketF1: o.ticketF1,
    ...(o.tickets === undefined ? {} : { tickets }), ...(o.gestes === undefined ? {} : { gestes }),
  };
}
const instantLu = (v: unknown): boolean => typeof v === 'string' && !Number.isNaN(Date.parse(v));

// OMBRE-T66-RECLAMATION-ABSENTE : le rejeu lit la réclamation comme le passage la lit (même forme `ReclamationLue`, même routeur), mais dans l'état simulé :
// le ticket F1 simulé n'existe pas en base (l'ombre ne lit jamais les tickets réels). Il porte sur la seule commande lue du fil ; plusieurs numéros lus :
// on ne sait pas laquelle, donc aucune réclamation (jamais un numéro deviné). `t66Envoye` : une T66 déjà simulée. Aucun mail de Futurlog en rejeu.
export function reclamationsDeSimule(e: Pick<EtatSimule, 'ticketF1' | 'envois'> | null | undefined, numeros: readonly string[]): Record<string, ReclamationLue> {
  const uniques = [...new Set(numeros)];
  if (e?.ticketF1 !== 'confirme' || uniques.length !== 1) return {};
  return { [uniques[0]!]: { code: 'F1', mailDepuis: false, t66Envoye: e.envois.some((x) => x.code === 'T66') } };
}

// Entrées stockées d'un rang > 1 : l'état simulé tient la place des envois et tickets lus en base par un passage réel. L'instant reste celui du calcul
// (`maintenant`) : le temps écoulé depuis un envoi simulé est donc surestimé, jamais sous-estimé (tranche 4 : horloge par rang).
// Lot L2 : la conversation simulée donne l'attente du rang suivant ; ATTENTE-SIMULEE-COMMANDE-1219 : avec la commande gardée par l'envoi simulé (T4, T7, T16).
export function etatStockeDeSimule(e: EtatSimule, maintenant: Date, numeros: string[] = []): EtatStocke {
  const c = e.conversation;
  return {
    ...SANS_ETAT_STOCKE, modeleDejaEnvoye: e.modeleDejaEnvoye, ticketF1: e.ticketF1, ticketF1Ouvert: e.ticketF1 !== null,
    reclamations: reclamationsDeSimule(e, numeros),
    conversation: c === undefined ? null : {
      attente: !c.gelee && c.attenteDe === 'cliente' && c.modeleAttendu !== null ? { modele: c.modeleAttendu, commande: commandeAttendueSimulee(e) } : null,
      auRepos: auReposPourFormule(c),
    },
    historiqueEnvois: e.envois.map((x) => ({ modele: x.code, ilYaJours: (maintenant.getTime() - Date.parse(x.le)) / JOUR_MS })),
  };
}

// Faits modifiables sous les yeux de la décision : une commande lue (état Futurlog, annulation, remboursement, retour) ou une autre commande du même
// client. Le diagnostic du routeur ne porte pas de champ « fait lu » (core/route.ts est hors de ce lot) : l'écart par excès est voulu, un excès d'étapes
// marquées coûte un « non mesurable », un manque ferait compter seul une étape décidée sur un fait périmé. À remplacer en tranche 2 par un champ du
// diagnostic posé par le routeur lui-même.
// Une lecture Shopify du client qui a abouti (`historiqueLu`) compte même vide : l'absence de commande (T20, T22, T6) dépend de la fenêtre de 60 jours calculée à l'instant du calcul.
export const faitsModifiablesLus = (e: Pick<Entree, 'commandes' | 'autresCommandes'> & { historiqueLu?: boolean }): boolean =>
  Object.keys(e.commandes).length > 0 || e.autresCommandes.length > 0 || e.historiqueLu === true;
// Non daté : lu par un calcul postérieur de plus d'un jour au message décidé (Futurlog n'est relevé qu'au calcul). Un message sans date : non daté.
export const FAITS_PERIMES_MS = JOUR_MS;
export const faitsNonDates = (lus: boolean, messageLe: Date | null, calculLe: Date): boolean =>
  lus && (messageLe === null || calculLe.getTime() - messageLe.getTime() > FAITS_PERIMES_MS);

export function historiqueDesEnvois(lus: EnvoiLu[], maintenant: Date): Entree['historiqueEnvois'] {
  return lus.map((l) => ({
    modele: codeLu(l), ilYaJours: (maintenant.getTime() - l.le.getTime()) / JOUR_MS,
    ...(l.statut === 'planifie' ? { planifie: true, intention: l.intention ?? null, commande: l.commande ?? null, ...(l.filId === undefined ? {} : { filId: l.filId }) } : {}),
  }));
}

// État d'un fil qui n'est pas HUMAIN, d'après son dernier envoi constaté. Un modèle envoyé (hors T9) : AUTO, la réponse de la cliente
// est une exception (R3, reponse_apres_modele) et non un nouveau cas, sinon un second modèle part ou la décision reste muette. T9 garde
// ses gardes propres au routeur (reprise de la route, seconde T9 et seconde demande interdites, C11). Les états d'attente
// (EN_ATTENTE_NUMERO_COMMANDE, JUSTIFICATIFS_DEMANDES, ATTESTATION_ATTENDUE) ne sont pas alimentés : leurs reprises mènent à des
// actions (rattachement_pieces, fiche_validation_humaine) que jobs/actions.ts n'exécute pas. Cette décision ancienne est remplacée par la section H
// (docs/propositions-brow-x.md, 2026-11-17, plan-autonomie-90 arbitrage 9) : les attentes seront alimentées par le moteur de conversation (lot 3,
// tranches 2 et 3), jamais déduites d'un e-mail ; la tranche 1 ne réactive aucun état d'attente (en ombre, l'attente se lit dans le code du dernier
// envoi simulé, EtatSimule). VALIDE_HUMAIN l'est (migration 0038) : seulement par une validation de l'équipe dans l'application
// (EtatStocke.validation), jamais déduit d'un e-mail.
export function etatApresEnvoi(dernierEnvoye: string | null): EtatFil {
  return dernierEnvoye === null || dernierEnvoye === 'T9' ? 'NOUVEAU' : 'AUTO';
}

// D-C1 (lot conversation L2) : état d'attente du fil lu dans la conversation, seulement si le dernier envoi du fil (relances exclues, store/db.ts)
// est le modèle attendu ; une réponse écrite dans un autre fil reste une exception (relance_apres_envoi). T4 et T7 exigent la commande du dossier
// (la fiche de validation la porte). Sinon : null, l'état d'avant.
export function etatDAttente(
  a: { modele: string; commande: string | null; photosDejaRecues?: PhotoRecue[] } | null | undefined, dernierEnvoye: string | null,
): { etat: EtatFil; numero: string | null; dossier: 'flux_3' | 'flux_4' | null; photosDejaRecues?: PhotoRecue[] } | null {
  if (a === null || a === undefined || a.modele !== dernierEnvoye) return null;
  if (a.modele === 'T6') return { etat: 'EN_ATTENTE_NUMERO_COMMANDE', numero: null, dossier: null };
  if (a.commande === null) return null;
  if (a.modele === 'T4') return { etat: 'JUSTIFICATIFS_DEMANDES', numero: a.commande, dossier: 'flux_3', ...(a.photosDejaRecues === undefined ? {} : { photosDejaRecues: a.photosDejaRecues }) };
  if (a.modele === 'T7') return { etat: 'ATTESTATION_ATTENDUE', numero: a.commande, dossier: 'flux_4' };
  // PRODUIT-DEFECTUEUX-SUITE (2026-11-23) : T16 garde l'état AUTO (aucun état de fil nouveau) ; la commande de l'attente devient le n° du dossier, que
  // la lecture des photos et la fiche du remboursement exigent (core/route/pieces.ts photosDeT16Attendues). Aucun dossier flux_3 ni flux_4.
  if (a.modele === 'T16') return { etat: 'AUTO', numero: a.commande, dossier: null };
  return null;
}

// Taille d'une image en ligne en Ko (R12 d) ; inconnue ou nulle : juste au-dessus du seuil (prudent, une pièce), jamais Infinity.
const tailleEnLigneKo = (p: { taille: number | null }): number => (p.taille === null || p.taille <= 0 ? PIECE_MIN_KO + 1 : Math.ceil(p.taille / 1024));

// REPRISE-APRES-DEMANDE-1203 : la réponse est-elle la précision attendue après notre T9 ? Une seule fonction, lue par le passage AVANT tout appel de A et B
// (préparation et routage final) et par construireEntree : étape suite présente (suite_active ; coupée : parité, fil NOUVEAU d'avant), dernier envoi du fil T9,
// la conversation attend encore la cliente sur T9 (ni gelée, ni rendue à l'équipe par l'échéance, un seul dossier ouvert : conversationDuFil rend null sinon),
// aucune validation de l'équipe ni reprise humaine, et un expéditeur authentifié, seul dans l'unité (R13 a : un autre demandeur rend authentifie faux),
// sans Reply-To différent du From.
export function attendLaPrecision(
  f: Pick<FilAnalyse, 'humain' | 'expediteur'>, stocke: { validation?: unknown; conversation?: EtatStocke['conversation']; modeleDejaEnvoye: EtatStocke['modeleDejaEnvoye'] },
  parcours: ParametresEntree['parcours'],
): boolean {
  if (f.humain || (stocke.validation ?? null) !== null || parcours?.suite === undefined) return false;
  if (!f.expediteur.authentifie || f.expediteur.replyToDifferent) return false;
  if (etatDAttente(stocke.conversation?.attente, stocke.modeleDejaEnvoye) !== null) return false;
  return stocke.modeleDejaEnvoye === 'T9' && stocke.conversation?.attente?.modele === 'T9';
}

export function construireEntree(p: ParametresEntree): Entree {
  const f = p.fil;
  // Un fil humain le reste : une validation ne l'emporte jamais sur une reprise par l'équipe (R11 a avant R11 c).
  const v = f.humain ? null : p.stocke.validation ?? null;
  const att = f.humain || v !== null ? null : etatDAttente(p.stocke.conversation?.attente, p.stocke.modeleDejaEnvoye);
  const precision = p.demande !== undefined && attendLaPrecision(f, p.stocke, p.parcours) ? p.demande : null;
  return {
    contexte: {
      maintenant: p.maintenant.toISOString(),
      mode: 'a',
      passage: p.passage,
      fermetureDeclaree: false,
      rangDansPassage: p.rang,
      plafondParPassage: p.stocke.plafondParPassage,
      ticketF1: p.stocke.ticketF1,
      rebondNotreEnvoi: false,
      ticketF1Ouvert: p.stocke.ticketF1Ouvert,
      ...(p.stocke.reclamations === undefined ? {} : { reclamations: p.stocke.reclamations }),
      ...(p.stocke.ticketsFuturlog === undefined ? {} : { ticketsFuturlog: p.stocke.ticketsFuturlog }),
      ...(p.stocke.equipeAilleurs === true ? { relanceDossierSuivi: true } : {}),
      ...(p.stocke.spamAncien === true ? { spamAncien: true } : {}),
      ...(p.reglages === undefined ? {} : {
        reponseReclamationActive: p.reglages.reponseReclamation,
        clotureFormuleActive: p.reglages.clotureFormule && p.stocke.conversation?.auRepos === true,
        ...(p.reglages.clotureFormule ? { merciFermeActif: true } : {}),
      }),
      ...(p.renvoiSurManque === true ? { renvoiSurManque: true } : {}),
      ...(p.brouillonsOuverts === undefined || p.brouillonsOuverts.length === 0 ? {} : { brouillonsOuverts: p.brouillonsOuverts }),
      ...(p.parcours?.fluxCoupes === undefined || p.parcours.fluxCoupes.length === 0 ? {} : { fluxCoupes: p.parcours.fluxCoupes }),
      ...(p.parcours?.suitePiecesSansValidation === true ? { suitePiecesSansValidation: true } : {}),
      ...(p.parcours?.valeursRenseignees === undefined || Object.keys(p.parcours.valeursRenseignees).length === 0 ? {} : { valeursRenseignees: p.parcours.valeursRenseignees }),
      ...(p.parcours?.leveesMoteur === undefined || p.parcours.leveesMoteur.length === 0 ? {} : { leveesMoteur: p.parcours.leveesMoteur }),
      ...(p.parcours?.suite ? { suite: p.parcours.suite } : {}),
      ...(p.parcours?.retourCoupe === true ? { retourCoupe: true } : {}),
    },
    canal: f.canal,
    categorie: f.categorie,
    objet: f.objet,
    messages: f.messages,
    texteMasque: f.texteMasque,
    lecture: f.lecture,
    piecesJointes: f.piecesJointes,
    ...(f.pieceDansLeFil === true ? { pieceDansLeFil: true as const } : {}),
    ...(p.commandeSeuleDuClient === undefined ? {} : { commandeSeuleDuClient: p.commandeSeuleDuClient }),
    ...(f.piecesImagesSeules === true ? { piecesImagesSeules: true as const } : {}),
    imagesEnLigneKo: f.imagesEnLigneKo ?? [],
    exclusion: f.exclusion,
    expediteur: f.expediteur,
    fil: {
      etat: f.humain ? 'HUMAIN' : v !== null ? 'VALIDE_HUMAIN' : precision !== null ? 'EN_ATTENTE_PRECISION' : att?.etat ?? etatApresEnvoi(p.stocke.modeleDejaEnvoye),
      messagesSortants: f.messagesSortants,
      modeleDejaEnvoye: p.stocke.modeleDejaEnvoye,
      messageOrigine: precision?.origine ?? null,
      precisionVariante: precision?.variante ?? null,
      numeroDossier: v?.numero ?? att?.numero ?? null,
      ...(att?.photosDejaRecues === undefined ? {} : { photosDejaRecues: att.photosDejaRecues }),
      dossier: v?.dossier ?? att?.dossier ?? null,
      validationHumaine: v !== null,
      messageHumainPosterieurAValidation: false, // un message après la validation la périme : jobs/passage.ts ne la lit pas (message_vu)
      dossierDejaTicket: v?.dejaTicket ?? false,
      t6Envoye: p.stocke.modeleDejaEnvoye === 'T6',
      reponduParBrouillon: false,
      envoiAmbigu: p.stocke.envoiTente ? { messageSortantDansFil: false } : null,
    },
    A: p.A,
    B: p.B,
    commandes: p.commandes,
    autresCommandes: p.autresCommandes,
    ...(p.historiqueLu === undefined ? {} : { historiqueLu: p.historiqueLu }),
    numerosConnusBase: p.numerosConnusBase,
    historiqueEnvois: p.stocke.historiqueEnvois,
    doublons: p.doublons,
    corroboration: false,
    ...(p.lectureSuite === undefined ? {} : { lectureSuite: p.lectureSuite }),
  };
}

// Exception décidée par le passage sans le routeur (lecture en échec répétée, formulaire non conforme), ou qui remplace la
// sortie du routeur (doublon non authentifié, urgence gardée) : même forme qu'une sortie du routeur, aucune action, aucun
// message.
export function exceptionHorsRouteur(motif: string, regle: string): Sortie {
  return sortieHorsRouteur('exception', motif, regle);
}

// Même forme, route `aucune_action` : la trace d'un constat que le service a fait lui-même (lot V3a, store/constats-lus.ts), sans réponse ni exception.
export function aucuneActionHorsRouteur(motif: string, regle: string): Sortie {
  return sortieHorsRouteur('aucune_action', motif, regle);
}

function sortieHorsRouteur(route: 'exception' | 'aucune_action', motif: string, regle: string): Sortie {
  return {
    route, routeAujourdhui: route, modele: null, codeMessage: null, actions: [], urgente: false, motif, regle,
    prenom: null, variante: null, envoiAuPlusTot: null,
    diagnostic: {
      etape: 'passage', sansClassifieur: true, numerosStricts: [], numeroRetenu: null, numeroFaible: false, familles: [], signaux: [],
      identiteConfirmee: null,
    },
  };
}

// COMMANDE-CONVERSATION-1223 : n° de commande écrits dans les messages du fil d'avant l'unité décidée (la cliente, le formulaire, l'équipe, le service),
// citations retirées. La commande n'est retenue qu'après relecture (core/redaction.ts commandeDeLaConversation).
export function numerosDesEchanges(fil: Pick<FilGmail, 'messages'>, avant: number, retirerCitations: (t: string) => string): string[] {
  return [...new Set(fil.messages.filter((m) => m.date < avant).flatMap((m) => numerosEcrits(retirerCitations(m.texte))))];
}

// ESCALIER-REDACTION-1222 : échanges d'avant d'une conversation reprise par l'équipe, remis au rédacteur et au juge de la voie C (donnée, jamais une
// consigne). Messages du fil d'avant l'unité décidée (`avant` : date en ms de son premier message), du plus ancien au plus récent, citations retirées, chacun borné ;
// les ECHANGES_MAX derniers seulement. « Équipe » : un message de notre côté qui n'est pas un envoi du service ; « Service » : un envoi du service ;
// « Cliente » : tout autre message. En mémoire seulement, jamais écrit ni journalisé. Null : aucun message d'avant.
export const ECHANGES_MAX = 8;
const ECHANGE_CARACTERES = 1200;
// Messages remis à la rédaction : les ECHANGES_MAX derniers d'avant `avant`.
const messagesRemis = (messages: FilGmail['messages'], avant: number): FilGmail['messages'] => messages.filter((m) => m.date < avant).slice(-ECHANGES_MAX);
export function echangesDuFil(fil: Pick<FilGmail, 'messages'>, boite: string, nos: Pick<NosEnvois, 'messageIds' | 'gmailIds'>, avant: number, retirerCitations: (t: string) => string): string | null {
  const lignes = messagesRemis(fil.messages, avant).flatMap((m) => {
    const ecrit = retirerCitations(m.texte).replace(/\s+\n/g, '\n').trim();
    const court = ecrit.length > ECHANGE_CARACTERES ? `${ecrit.slice(0, ECHANGE_CARACTERES)}…` : ecrit;
    const t = m.piecesJointes ? `${court}\n${MENTION_PIECE}`.trim() : court;
    if (t === '') return [];
    const qui = deLEquipe(m, boite) ? (estNotreEnvoi(m, nos) ? 'Service' : 'Équipe') : deNotreCoteBrut(m, boite) ? null : 'Cliente';
    return qui === null ? [] : [`${qui} : ${t}`];
  });
  return lignes.length === 0 ? null : lignes.join('\n\n');
}
// EQUIPE-ICI-APRES-1224 (dossier 890) : date du dernier message écrit par une personne de l'équipe dans cette conversation avant `avant`, s'il a été remis à la
// rédaction (ECHANGES_MAX). Null : aucun, brouillon seul, ou message trop ancien pour avoir été lu.
export function dernierMotDeLEquipeLu(fil: Pick<FilGmail, 'messages'>, boite: string, nos: Pick<NosEnvois, 'messageIds' | 'gmailIds'>, avant: number): number | null {
  const dates = messagesRemis(fil.messages, avant).filter((m) => deLEquipe(m, boite) && !m.labelIds.includes('DRAFT') && !estNotreEnvoi(m, nos)).map((m) => m.date);
  return dates.length === 0 ? null : Math.max(...dates);
}
// AUTRES-CONVERSATIONS-1223 : parmi des conversations fusionnées, celles dont le dernier message de l'équipe est vraiment remis à la rédaction (coupée à
// ECHANGES_MAX messages). Les autres n'ont pas été lues : la garde S4 les juge à l'envoi sur toute sa fenêtre.
export function filsVraimentLus(fils: readonly Pick<FilGmail, 'id' | 'messages'>[], boite: string, avant: number, retirerCitations: (t: string) => string): string[] {
  const remis = new Set(messagesRemis(fils.flatMap((f) => f.messages).sort((x, y) => x.date - y.date), avant));
  return fils.filter((f) => {
    const dernier = f.messages.filter((m) => m.date < avant && deLEquipe(m, boite)).sort((x, y) => x.date - y.date).at(-1);
    return dernier !== undefined && remis.has(dernier) && retirerCitations(dernier.texte).trim() !== '';
  }).map((f) => f.id);
}

// Schéma Postgres (Drizzle) du mode ombre. Modèle de « dossier » (docs/livrables-et-jalons.md §5), données réduites :
// aucun corps d'e-mail ni texte client, ni nom, ni adresse e-mail. Seulement des identifiants Gmail (fil, message),
// des n° de commande, des routes, des motifs (codes), des dates et des états.
import { sql } from 'drizzle-orm';
import {
  boolean, check, foreignKey, index, integer, jsonb, pgTable, primaryKey, text, timestamp, unique, uniqueIndex,
} from 'drizzle-orm/pg-core';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { CodeAction, CodeMessage, EtatFil, Route } from '../core/route/types.ts';
import { CODES_MODELE_RELANCE, STATUTS_RELANCE } from '../core/relance-futurlog.ts';
import type { CodeRelance, StatutRelance } from '../core/relance-futurlog.ts';

const instant = (nom: string) => timestamp(nom, { withTimezone: true, mode: 'date' });

// Copie de l'union EtatFil de core/route/types.ts (core n'exporte qu'un type) : le projet n'a pas de tsc,
// donc rien ne vérifie la concordance ; la contrainte SQL ci-dessous la fait tenir à l'écriture.
export const ETATS_FIL = [
  'NOUVEAU', 'AUTO', 'HUMAIN', 'CLOS', 'EN_ATTENTE_NUMERO_COMMANDE', 'JUSTIFICATIFS_DEMANDES',
  'ATTESTATION_ATTENDUE', 'EN_ATTENTE_PRECISION', 'VALIDE_HUMAIN',
] as const satisfies readonly EtatFil[];

export const STATUTS_PASSAGE = ['en_cours', 'reussi', 'echec'] as const;
export type StatutPassage = (typeof STATUTS_PASSAGE)[number];

// ombre : rien n'est créé ; brouillon : brouillons Gmail adressés à la boîte SAV seule, relus par l'équipe, jamais envoyés
// (jobs/brouillons.ts), et tickets Futurlog seulement simulés (tickets_simules) ; envoi : écritures réelles (phase 3, aucune
// branchée encore). Ordre croissant : le mode du passage est un plafond, le mode effectif d'une décision est le plus bas du
// passage et du flux (store/db.ts, modeEffectif).
export const MODES_PASSAGE = ['ombre', 'brouillon', 'envoi'] as const;
export type ModePassage = (typeof MODES_PASSAGE)[number];

const liste = (valeurs: readonly string[]) => sql.raw(valeurs.map((v) => `'${v}'`).join(', '));

// Un passage = une exécution planifiée (11 h et 19 h 30 du dimanche au vendredi) ou manuelle. `erreur` : code court, jamais le message brut.
export const passages = pgTable('passages', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  debut: instant('debut').notNull().defaultNow(),
  fin: instant('fin'),
  statut: text('statut').$type<StatutPassage>().notNull().default('en_cours'),
  mode: text('mode').$type<ModePassage>().notNull().default('ombre'),
  planifie: boolean('planifie').notNull().default(false), // lancé par le cron ou le déclencheur externe (jamais un lancement manuel) : un seul passage planifié réussi par créneau
  comptes: jsonb('comptes').$type<Record<string, number>>(),
  erreur: text('erreur'),
  // Migration 0053 (H13, correction 7) : version de l'API Shopify utilisée par ce passage (écrite par le passage, jamais un réglage) ; la page Réglages
  // affiche la dernière relue, jamais sa propre variable d'environnement.
  versionApiShopify: text('version_api_shopify'),
  // Migration 0086 : étape en cours, lue par l'écran de progression de l'application (code court, jamais un texte).
  etape: text('etape'),
}, (t) => [
  check('passages_statut', sql`${t.statut} in (${liste(STATUTS_PASSAGE)})`),
  check('passages_version_api_shopify', sql`${t.versionApiShopify} is null or ${t.versionApiShopify} ~ '^[0-9]{4}-[0-9]{2}$'`),
  check('passages_erreur_courte', sql`char_length(${t.erreur}) <= 200`),
  check('passages_mode', sql`${t.mode} in (${liste(MODES_PASSAGE)})`),
  check('passages_etape', sql`${t.etape} is null or ${t.etape} ~ '^[a-z_]{1,30}$'`),
]);

// Dernier instant (ISO) lu par source (« gmail », « futurlog ») lors d'un passage réussi.
export const curseurs = pgTable('curseurs', {
  cle: text('cle').primaryKey(),
  valeur: text('valeur').notNull(),
  passageId: integer('passage_id').references(() => passages.id),
  majLe: instant('maj_le').notNull().defaultNow(),
});

export const parametres = pgTable('parametres', {
  cle: text('cle').primaryKey(),
  valeur: text('valeur').notNull(),
  majLe: instant('maj_le').notNull().defaultNow(),
});

// Lot E1 : auteur du dernier message (hors brouillon) du fil à sa dernière lecture complète, en code fermé, jamais un texte ni une adresse.
// `service` : un envoi connu (envois, envois_manuels) ; `equipe` : envoyé depuis la boîte (SENT, adresse Brow.X) sans être un envoi connu (une réponse
// tapée dans Gmail) ; `cliente` : tout autre expéditeur ; `inconnu` : illisible. Sert au classement de l'équipe ; une seule lecture par le service, fermante
// (RELANCE-NOUVEAU-FIL-1219, store/db.ts equipeDerniereAilleurs : elle ne peut que remettre une demande à l'équipe), jamais une décision d'envoi.
export const AUTEURS_MESSAGE = ['cliente', 'equipe', 'service', 'inconnu'] as const;
export type AuteurMessage = (typeof AUTEURS_MESSAGE)[number];

export const fils = pgTable('fils', {
  id: text('id').primaryKey(), // identifiant de fil Gmail
  etat: text('etat').$type<EtatFil>().notNull().default('NOUVEAU'),
  dernierMessage: text('dernier_message'), // identifiant du dernier message Gmail traité
  historyId: text('history_id'), // historyId (nombre de Gmail) du fil à la dernière lecture complète : identique à la liste = fil inchangé, non relu (jamais un texte client)
  echecs: integer('echecs').notNull().default(0), // passages de suite où le fil n'a pu être lu ou routé (remis à 0 par une décision)
  vuLe: instant('vu_le').notNull().defaultNow(),
  majLe: instant('maj_le').notNull().defaultNow(),
  dernierAuteur: text('dernier_auteur').$type<AuteurMessage>(), // lot E1 : null avant la première lecture qui l'écrit
  dernierMessageLe: instant('dernier_message_le'), // lot E1 : date Gmail (internalDate) de ce dernier message
  dernierAuteurReleveLe: instant('dernier_auteur_releve_le'), // lot E1 : instant où le passage a relevé cet auteur (après les décisions du passage)
}, (t) => [
  check('fils_etat', sql`${t.etat} in (${liste(ETATS_FIL)})`),
  check('fils_dernier_auteur', sql`${t.dernierAuteur} in (${liste(AUTEURS_MESSAGE)})`),
]);

// --- Dossiers (docs/application.md §3 et phase 4 bis) : le cas de support d'un client, sur un ou plusieurs fils Gmail ---
// `demandeurHache` : HMAC à clé de l'adresse (store/db.ts, hacherDemandeur), null quand le fil n'a pas de demandeur lisible
// (formulaire sans Reply-To, fil illisible) : un tel dossier ne fusionne jamais par clé. `commande` et `flux` : ceux de la première
// décision qui les connaît, null tant qu'aucun fil du dossier ne les porte. `etat` : dernier état d'un fil du dossier (EtatFil).
// `majLe` : dernier message rattaché ; `closLe` : clôture (état CLOS, ou N jours sans message, store/dossiers.ts). Aucun texte client.
export const dossiers = pgTable('dossiers', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  demandeurHache: text('demandeur_hache'),
  commande: text('commande'), // '#15400'
  flux: text('flux'), // clé de flux (`flux_1`, `precision`)
  etat: text('etat').$type<EtatFil>().notNull().default('NOUVEAU'),
  ouvertLe: instant('ouvert_le').notNull().defaultNow(),
  majLe: instant('maj_le').notNull().defaultNow(),
  closLe: instant('clos_le'),
  // Migration 0045 : dossier clos du même demandeur et de la même commande auquel se rattache ce dossier, ouvert par un message tardif (lien de lecture).
  rattacheA: integer('rattache_a').references((): AnyPgColumn => dossiers.id),
}, (t) => [
  check('dossiers_etat', sql`${t.etat} in (${liste(ETATS_FIL)})`),
  check('dossiers_rattache_a_soi', sql`${t.rattacheA} is null or ${t.rattacheA} <> ${t.id}`),
  index('dossiers_demandeur').on(t.demandeurHache),
  index('dossiers_commande').on(t.commande),
]);

// Un dossier couvre plusieurs fils (doublon_rattache, R11 f) ; un fil qui reprend après la clôture de son dossier en ouvre un autre,
// donc `filId` seul n'est pas unique : le dossier courant d'un fil est son plus récent.
export const dossiersFils = pgTable('dossiers_fils', {
  dossierId: integer('dossier_id').notNull().references(() => dossiers.id),
  filId: text('fil_id').notNull().references(() => fils.id),
}, (t) => [
  primaryKey({ columns: [t.dossierId, t.filId] }),
  index('dossiers_fils_fil').on(t.filId),
]);

// Une décision du routeur par (message Gmail, version du routeur) : le rejeu du même message avec la même version
// remplace la ligne au lieu de la dupliquer. `demandeurHache` : HMAC à clé de l'adresse du demandeur
// (store/db.ts, hacherDemandeur ; la clé SAV_CLE_HACHAGE n'est jamais en base), jamais l'adresse ; `numerosExtraits` : n° lus dans le fil ('#15400'), quelle que soit l'étape de sortie (R4, R11 f).
export const decisions = pgTable('decisions', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  passageId: integer('passage_id').notNull().references(() => passages.id),
  filId: text('fil_id').notNull().references(() => fils.id),
  messageGmail: text('message_gmail').notNull(),
  versionRouteur: text('version_routeur').notNull(),
  route: text('route').$type<Route>().notNull(),
  routeAujourdhui: text('route_aujourdhui').$type<Route>().notNull(),
  codeMessage: text('code_message').$type<CodeMessage>(),
  actions: jsonb('actions').$type<CodeAction[]>().notNull(),
  motif: text('motif').notNull(), // code du routeur, jamais du texte client
  regle: text('regle').notNull(),
  urgente: boolean('urgente').notNull(),
  numeroRetenu: text('numero_retenu'),
  numerosExtraits: text('numeros_extraits').array().notNull().default(sql`'{}'::text[]`),
  demandeurHache: text('demandeur_hache'),
  variante: text('variante'),
  modele: text('modele'),
  prenomPresent: boolean('prenom_present').notNull().default(false), // le prénom lui-même ne va jamais en base
  langue: text('langue'),
  intentionA: text('intention_a'),
  intentionB: text('intention_b'),
  contexteCas: text('contexte_cas'), // APPRENTISSAGE-FIN-1215 (0088) : contexte du cas en codes, core/consignes-equipe.ts contexteDeCas
  etape: text('etape'), // CHEMIN-DECISION-1215 (0089) : dernière étape de la chaîne (Diagnostic.etape), core/chemin-decision.ts
  tokensEntree: integer('tokens_entree'),
  tokensSortie: integer('tokens_sortie'),
  dossierId: integer('dossier_id').references(() => dossiers.id), // null : décision d'un rejeu, ou d'avant les dossiers
  decideLe: instant('decide_le').notNull().defaultNow(),
  // Lot L16 : le demandeur a des commandes Shopify (fenêtre de connectors/shopify.ts, FENETRE_JOURS), lues par le passage pour le routeur.
  // null : Shopify indisponible, demandeur illisible, décision sans lecture (formulaire non conforme, lecture impossible) ou rejeu.
  clientConnu: boolean('client_connu'),
  // Lot « identité de la cliente » : identifiant Shopify du client retrouvé par l'adresse du demandeur (une seule valeur sûre : plusieurs clients
  // différents, aucun) ou, à défaut, par le nom lu dans le message (`retrouvePar` = 'nom', à confirmer) ; n° des commandes récentes de ce client
  // (distincts des n° cités) ; libellé canonique de la catégorie du formulaire (jeu fermé du routeur). Aucun nom, aucune adresse. Ne sert que la
  // vue, l'enquête et la réponse proposée : jamais le routeur ni un envoi automatique.
  clientShopifyId: text('client_shopify_id'),
  commandesRetrouvees: text('commandes_retrouvees').array(),
  retrouvePar: text('retrouve_par').$type<CheminIdentite>(), // chemin de rattachement (jobs/identite.ts), contrainte decisions_retrouve_par (migration 0067)
  categorieFormulaire: text('categorie_formulaire'),
}, (t) => [
  unique('decisions_message_version').on(t.messageGmail, t.versionRouteur),
  index('decisions_fil').on(t.filId),
  index('decisions_passage').on(t.passageId),
  index('decisions_demandeur').on(t.demandeurHache),
  index('decisions_dossier').on(t.dossierId),
]);

// Une ligne par commande. `etatDepuis` : première vue de l'état courant (donne immobileJO) ;
// `coliseDepuis` : première vue de la commande colisée, null si elle ne l'est pas (donne ageColisageMinJO).
export const observationsColis = pgTable('observations_colis', {
  commande: text('commande').primaryKey(), // '#15400'
  etat: integer('etat').notNull(),
  colise: boolean('colise').notNull(),
  premiereVue: instant('premiere_vue').notNull(),
  derniereVue: instant('derniere_vue').notNull(),
  etatDepuis: instant('etat_depuis').notNull(),
  coliseDepuis: instant('colise_depuis'),
  // Migration 0060 : dernière vue de la commande dans l'état PRÉCÉDENT, posée quand l'état change (borne basse du changement d'état : le changement
  // a eu lieu entre cette date et `etatDepuis`), conservée tant que l'état ne change pas ; null à la première vue et avant la migration.
  etatAvantVuLe: instant('etat_avant_vu_le'),
  // Migration 0060 (revue adverse) : première vue de la commande en état livré (90), posée une seule fois et jamais réécrite. Un 90 courant plus récent
  // (etatDepuis postérieur) dit que la commande est déjà sortie de 90 une fois : la borne basse de etatAvantVuLe ne date plus la livraison. Pour une ligne
  // d'avant la migration dont l'état a changé ou qui est déjà livrée, historique inconnu : sa première vue (prudent, store/db.ts fusionnerObservation).
  livreeVueLe: instant('livree_vue_le'),
});

// Écriture avant appel (docs/architecture.md §8). Seul écrivain aujourd'hui : jobs/ticket-essai.ts (type « ticket_test_F1 »,
// une ligne par commande et type) ; le passage ne l'écrit pas (aucune action réelle en ombre ni en brouillon).
// `resultat` null après `creeLe` = intention sans résultat connu : le cas passe en exceptions, il n'est pas rejoué.
export const intentionsAction = pgTable('intentions_action', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  commande: text('commande').notNull(),
  type: text('type').notNull(),
  passageId: integer('passage_id').references(() => passages.id),
  creeLe: instant('cree_le').notNull().defaultNow(),
  resultat: text('resultat'),
  resultatLe: instant('resultat_le'),
}, (t) => [
  unique('intentions_commande_type').on(t.commande, t.type),
]);

// Tables du mode brouillon, écrites par jobs/brouillons.ts (brouillons, tickets_simules), jobs/nettoyer.ts (brouillons) et
// jobs/ticket-essai.ts (tickets_test). Aucun texte client : identifiants, codes, empreintes, dates.
// envoye : brouillon disparu de Gmail et retrouvé envoyé (jobs/nettoyer.ts) ; incident, jamais supprimé, compté jusqu'à son
// acquittement (`detail` 'acquitte', posé par `jobs/nettoyer.ts --acquitter <id>`, statut inchangé).
// Chemins de rattachement de la cliente (jobs/identite.ts, lot « faits de la demande ») : liste fermée de la contrainte decisions_retrouve_par (migration 0067).
export const CHEMINS_IDENTITE = ['adresse', 'suivi', 'commande', 'email_cite', 'telephone', 'nom'] as const;
export type CheminIdentite = (typeof CHEMINS_IDENTITE)[number];

export const STATUTS_BROUILLON = ['cree', 'variable_manquante', 'erreur', 'supprime', 'envoye'] as const;
export type StatutBrouillon = (typeof STATUTS_BROUILLON)[number];

// Un brouillon Gmail créé (ou tenté) pour une décision. `detail` : code court, jamais de texte client ni de message d'API
// (hors_fil ; deja_absent ; envoi_possible : statut envoye sur un indice, message SENT postérieur à cree_le, retouché ou sans ligne
// de test, à vérifier à la main ; acquitte ; creation_… et creation_verifiee). jobs/nettoyer.ts ne mémorise pas l'id du message
// retenu : il exclut ceux que l'empreinte d'une autre ligne rattache, et ceux déjà retenus pendant le même nettoyage.
// `empreinte` : HMAC-SHA256 à clé du corps du brouillon normalisé (connectors/gmail-brouillons.ts, empreinteTexte ; la clé
// SAV_CLE_HACHAGE n'est jamais en base, un sha256 nu laisserait retrouver le prénom par dictionnaire), écrite avant drafts.create,
// jamais le texte ; preuve de propriété exigée avant drafts.delete. Null si rien n'a été rendu.
// `filGmailCree` : fil où Gmail a rangé le brouillon (threadId rendu par drafts.create), null si inconnu ; diffère de `filId`
// quand `detail` vaut 'hors_fil' : jobs/nettoyer.ts y cherche aussi un envoi.
export const brouillons = pgTable('brouillons', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  passageId: integer('passage_id').notNull().references(() => passages.id),
  decisionId: integer('decision_id').notNull().references(() => decisions.id),
  filId: text('fil_id').notNull().references(() => fils.id),
  messageGmail: text('message_gmail').notNull(),
  codeMessage: text('code_message').$type<CodeMessage>().notNull(),
  modele: text('modele').notNull(),
  brouillonGmailId: text('brouillon_gmail_id').unique('brouillons_gmail_id'), // null sauf statut cree ou supprime
  statut: text('statut').$type<StatutBrouillon>().notNull(),
  detail: text('detail'),
  empreinte: text('empreinte'),
  filGmailCree: text('fil_gmail_cree'),
  creeLe: instant('cree_le').notNull().defaultNow(),
  supprimeLe: instant('supprime_le'),
  modeleEmpreinte: text('modele_empreinte'), // empreinte du contenu du modèle rendu (lot L5a) ; null : rien de rendu, ou ligne d'avant 0013
}, (t) => [
  check('brouillons_statut', sql`${t.statut} in (${liste(STATUTS_BROUILLON)})`),
  check('brouillons_detail_court', sql`char_length(${t.detail}) <= 200`),
  index('brouillons_decision').on(t.decisionId),
]);

// Ticket Futurlog qu'aurait ouvert le service, écrit en mode brouillon (jobs/brouillons.ts) : rien n'est écrit chez Futurlog.
// `modele` null : rendu impossible (variable manquante) ; jobs/rapport.ts re-rend le ticket et en donne la raison.
export const ticketsSimules = pgTable('tickets_simules', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  passageId: integer('passage_id').notNull().references(() => passages.id),
  decisionId: integer('decision_id').notNull().references(() => decisions.id),
  codeAction: text('code_action').$type<CodeAction>().notNull(),
  commande: text('commande').notNull(), // '#15400'
  modele: text('modele'),
  pieces: integer('pieces').notNull().default(0),
  creeLe: instant('cree_le').notNull().defaultNow(),
  modeleEmpreinte: text('modele_empreinte'), // empreinte du contenu du modèle rendu (lot L5a) ; null : rendu impossible, ou d'avant 0013
});

// Tickets Futurlog de test ouverts à la main par jobs/ticket-essai.ts, avec l'accord de Simon ticket par ticket : suivi de la
// demande de fermeture (statut_constate : fermeture_demandee ou reponse_en_echec:<code>).
export const ticketsTest = pgTable('tickets_test', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  ticketFuturlog: text('ticket_futurlog').notNull().unique('tickets_test_ticket'),
  codeAction: text('code_action').$type<CodeAction>().notNull(),
  commande: text('commande').notNull(),
  creeLe: instant('cree_le').notNull().defaultNow(),
  reponseEnvoyeeLe: instant('reponse_envoyee_le'),
  statutConstate: text('statut_constate'), // code court
}, (t) => [
  check('tickets_test_statut_court', sql`char_length(${t.statutConstate}) <= 200`),
]);

// --- Écritures réelles (docs/application.md §2, phase 3 : seul écrivain, jobs/actions.ts) ---
// `planifie` : décision d'envoyer, rien d'écrit dehors (au_plus_tot). Écriture avant appel (C16, §6) : la ligne `prevu` est posée
// avant l'appel, puis passe à son issue. `ambigu` : appel parti sans réponse sûre, jamais rejoué (réconcilié par la recherche de notre
// Message-ID dans le fil). `echec` : refus sûr de l'API, rien n'est parti, pas de réessai. `annule` : un message est arrivé dans le fil
// après la décision, ou l'envoi est devenu caduc (T1 après 16 h 30, destinataire refusé), rien n'est parti. `detail` : code court,
// jamais de texte client.
export const STATUTS_ENVOI = ['planifie', 'prevu', 'envoye', 'ambigu', 'echec', 'annule'] as const;
export type StatutEnvoi = (typeof STATUTS_ENVOI)[number];

// Un envoi réel d'un modèle client dans un fil Gmail. `messageGmail` : message client auquel on répond ; `messageId` : Message-ID
// RFC choisi par nous avant l'appel (C16) ; `gmailMessageId` : id rendu par Gmail. `empreinte` : HMAC à clé du corps, comme
// brouillons. `demandeurHache` et `commande` (n° retenu, null pour T9 sans n°) : R4 et le doublon 7 jours par (demandeur, commande).
// Une intention par fil et modèle (C16) : un second T6 dans le même fil est refusé par la base ; seule une ligne `planifie` ou
// `annule` est reprise par une nouvelle décision du fil (store/db.ts, requetePlanifierEnvoi). `auPlusTot` : instant de l'envoi au
// plus tôt (sortie.envoiAuPlusTot). `transporteur` et `colis` : code CarrierCode et nombre de colis de la décision (variables de T7,
// jamais un texte client) ; le prénom n'est pas gardé, il est relu dans Shopify à l'envoi (décision.prenom_present).
export const envois = pgTable('envois', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  passageId: integer('passage_id').notNull().references(() => passages.id),
  decisionId: integer('decision_id').notNull().references(() => decisions.id),
  filId: text('fil_id').notNull().references(() => fils.id),
  messageGmail: text('message_gmail').notNull(),
  codeMessage: text('code_message').$type<CodeMessage>().notNull(),
  modele: text('modele').notNull(),
  messageId: text('message_id').notNull().unique('envois_message_id'),
  statut: text('statut').$type<StatutEnvoi>().notNull().default('prevu'),
  detail: text('detail'),
  gmailMessageId: text('gmail_message_id'),
  empreinte: text('empreinte'),
  demandeurHache: text('demandeur_hache'),
  commande: text('commande'), // '#15400'
  auPlusTot: instant('au_plus_tot'),
  transporteur: text('transporteur'),
  colis: integer('colis'),
  reports: integer('reports').notNull().default(0), // reports dus à C1 (interrupteur, envoi_actif, mode du flux, disjoncteur) : 2 au plus, puis exception
  prenomHache: text('prenom_hache'), // HMAC du prénom jugé sûr à la décision : un prénom relu différent à l'envoi annule (jamais le prénom)
  dossierId: integer('dossier_id').references(() => dossiers.id), // dossier de la décision (store/db.ts, requetePlanifierEnvoi)
  creeLe: instant('cree_le').notNull().defaultNow(),
  envoyeLe: instant('envoye_le'),
  // Empreinte du contenu du modèle rendu pour l'envoi (sha256 du .md, fichier ou version en base, core/modeles.ts), posée avec `prevu`
  // (lot L5a). null : ligne d'avant 0013, ou jamais tentée.
  modeleEmpreinte: text('modele_empreinte'),
  // Migration 0053 (H13, K8) : réponse tirée de la base planifiée (code `BASE`) : la ligne reponses_base relue par son id à l'envoi (clé étrangère
  // écrite dans la migration ; pas de .references ici : store/schema-connaissance.ts importe ce fichier).
  reponseBaseId: integer('reponse_base_id'),
  // Migration 0100 (REDACTION-ENVOI-1220) : gabarit de la voie C planifié (code `REDACTION`) : la ligne redactions relue par son id à l'envoi, sans clé
  // étrangère (redactions purgeable et retirable par le retour arrière de 0062) : une ligne absente à la relecture n'est pas envoyée.
  redactionId: integer('redaction_id'),
}, (t) => [
  unique('envois_fil_code').on(t.filId, t.codeMessage),
  check('envois_reponse_base', sql`${t.codeMessage} <> 'BASE' or ${t.reponseBaseId} is not null`),
  // Migration 0055 (H13, fin, K8) : une réponse tirée de la base ne part qu'une fois ; au plus une réponse de question produit (BASE ou T15) par message.
  uniqueIndex('envois_reponse_base_unique').on(t.reponseBaseId).where(sql`${t.reponseBaseId} is not null`),
  check('envois_redaction', sql`${t.codeMessage} <> 'REDACTION' or ${t.redactionId} is not null`),
  uniqueIndex('envois_redaction_unique').on(t.redactionId).where(sql`${t.redactionId} is not null`),
  uniqueIndex('envois_une_reponse_produit').on(t.filId, t.messageGmail).where(sql`${t.codeMessage} in ('BASE', 'T15')`),
  check('envois_statut', sql`${t.statut} in (${liste(STATUTS_ENVOI)})`),
  check('envois_detail_court', sql`char_length(${t.detail}) <= 200`),
  index('envois_demandeur').on(t.demandeurHache),
  index('envois_commande').on(t.commande),
  index('envois_dossier').on(t.dossierId),
]);

// `leve` (migration 0048, LEVEE-TICKET-AMBIGU) : ticket `prevu` ou `ambigu` levé par l'administration ; ni ouvert, ni repris.
export const STATUTS_TICKET = ['prevu', 'cree', 'ambigu', 'echec', 'leve'] as const;
export type StatutTicket = (typeof STATUTS_TICKET)[number];
// F6 et F7 (H12 b, migration 0052) : tickets des gestes d'annulation et de modification d'adresse (jobs/actions.ts traiterGestes). F9 (migration 0080) : demande
// de retour du geste « retour » (F9-TICKET-RETOUR-1202).
export const CODES_TICKET = ['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F9'] as const satisfies readonly CodeAction[];

// Un ticket Futurlog réel (CreateSupportRequest). Futurlog ne se relit pas : cette table est la source de vérité des tickets
// ouverts (AGENTS.md). `ticketFuturlog` et `logId` : identifiants rendus par Futurlog. Un ticket par commande et code d'action.
export const tickets = pgTable('tickets', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  passageId: integer('passage_id').notNull().references(() => passages.id),
  decisionId: integer('decision_id').notNull().references(() => decisions.id),
  commande: text('commande').notNull(), // '#15400'
  codeAction: text('code_action').$type<CodeAction>().notNull(),
  ticketFuturlog: text('ticket_futurlog'),
  logId: text('log_id'),
  statut: text('statut').$type<StatutTicket>().notNull().default('prevu'),
  detail: text('detail'),
  dossierId: integer('dossier_id').references(() => dossiers.id), // dossier de la décision (store/db.ts, requeteReserverTicket)
  creeLe: instant('cree_le').notNull().defaultNow(),
  resultatLe: instant('resultat_le'),
  modeleEmpreinte: text('modele_empreinte'), // empreinte du contenu du modèle F1 rendu (lot L5a) ; null : ligne d'avant 0013
}, (t) => [
  unique('tickets_commande_code').on(t.commande, t.codeAction),
  index('tickets_dossier').on(t.dossierId),
  check('tickets_statut', sql`${t.statut} in (${liste(STATUTS_TICKET)})`),
  check('tickets_code_action', sql`${t.codeAction} in (${liste(CODES_TICKET)})`),
  check('tickets_detail_court', sql`char_length(${t.detail}) <= 200`),
]);

// Migration 0076 : relances des tickets F1, F2 et F3 (ReplySupportRequest, modèles F8, F4, F5), décision de Brow.X du 2026-11-30 qui remplace H10 c
// (core/relance-futurlog.ts, jobs/actions.ts relancerFuturlog). Une ligne par relance, écrite AVANT l'appel (`prevu`), issue après (`envoyee`, `ambigu`
// jamais rejouée, `echec` refus sûr). `simulee` : piste d'ombre (aucun appel), rangs à part : une simulation ne prend jamais le rang d'une relance réelle.
// Clé d'unicité (ticket, piste, rang) : jamais deux relances du même rang. Aucun texte : code du modèle, empreinte de son contenu, LogId de Futurlog.
export const relancesFuturlog = pgTable('relances_futurlog', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  ticketId: integer('ticket_id').notNull().references(() => tickets.id),
  rang: integer('rang').notNull(),
  simulee: boolean('simulee').notNull(),
  passageId: integer('passage_id').notNull().references(() => passages.id),
  codeModele: text('code_modele').$type<CodeRelance>().notNull(),
  statut: text('statut').$type<StatutRelance>().notNull(),
  detail: text('detail'),
  logId: text('log_id'),
  modeleEmpreinte: text('modele_empreinte'),
  creeLe: instant('cree_le').notNull().defaultNow(), // instant de l'exécuteur (horloge), date de la relance
  resultatLe: instant('resultat_le'),
}, (t) => [
  unique('relances_futurlog_rang').on(t.ticketId, t.simulee, t.rang),
  check('relances_futurlog_rang_positif', sql`${t.rang} >= 1`),
  check('relances_futurlog_statut', sql`${t.statut} in (${liste(STATUTS_RELANCE)})`),
  check('relances_futurlog_piste', sql`${t.simulee} = (${t.statut} = 'simulee')`),
  check('relances_futurlog_code', sql`${t.codeModele} in (${liste(CODES_MODELE_RELANCE)})`),
  check('relances_futurlog_detail_court', sql`char_length(${t.detail}) <= 200`),
]);

// --- Alertes (docs/application.md phase 4, docs/routage.md §8.3, §8.4, R15 d) ---
// Journal des alertes : TOUTE alerte y est écrite, même quand l'e-mail est coupé (l'application lira cette table). `type` : liste
// fermée. `flux` : clé de flux (`flux_1`, `precision`), null pour une alerte globale. `detail` : codes et comptes seulement, jamais
// de donnée client. `envoyeeLe` : posé AVANT l'appel Gmail (jobs/actions.ts, diffuserAlertes) ; remis à null seulement sur un refus
// sûr, jamais sur une issue ambiguë (jamais renvoyé). `acquitteeLe` : acquittement par l'équipe (application, phase 5).
export const TYPES_ALERTE = [
  'disjoncteur_ouvert', 'disjoncteur_ouvert_manuel', 'disjoncteur_ferme', 'passage_manquant', 'controle_en_echec', 'envoi_en_attente',
  'valeur_perimee', // lot V (H12 a, migration 0051) : valeur proposée suspendue par la relecture, ou relecture jugée illisible (garde de masse)
  'portail_futurlog_en_echec', // migration 0061 : relevé du portail MyFuturLog en panne (connexion refusée, forme inattendue, délai) ; le passage continue
] as const;
export type TypeAlerte = (typeof TYPES_ALERTE)[number];

export const alertes = pgTable('alertes', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  creeLe: instant('cree_le').notNull().defaultNow(),
  type: text('type').$type<TypeAlerte>().notNull(),
  flux: text('flux'),
  detail: text('detail').notNull(),
  envoyeeLe: instant('envoyee_le'),
  acquitteeLe: instant('acquittee_le'),
  // Lot L11 : adresse de l'équipe qui a acquitté (jamais une cliente), posée avec acquittee_le par le même UPDATE. État de vue : aucun job ne lit ces deux colonnes.
  acquitteePar: text('acquittee_par'),
}, (t) => [
  check('alertes_type', sql`${t.type} in (${liste(TYPES_ALERTE)})`),
  check('alertes_detail_court', sql`char_length(${t.detail}) <= 200`),
  check('alertes_acquittee_par_court', sql`char_length(${t.acquitteePar}) <= 200`),
  index('alertes_cree_le').on(t.creeLe),
]);

// --- Application, commandes (docs/application.md §2, phase 6) ---
// Journal des réglages changés depuis l'application, et des passages lancés (clé `passage_lance`). `auteur` : adresse de l'équipe connectée
// (un membre autorisé, jamais un client). `avant` null : réglage absent (position sûre). `motif` : code court (vérifications cochées, issue
// d'un lancement), jamais un texte libre ni une donnée client.
export const journalReglages = pgTable('journal_reglages', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  le: instant('le').notNull().defaultNow(),
  auteur: text('auteur').notNull(),
  cle: text('cle').notNull(),
  avant: text('avant'),
  apres: text('apres').notNull(),
  motif: text('motif'),
}, (t) => [
  check('journal_reglages_auteur_court', sql`char_length(${t.auteur}) <= 200`),
  check('journal_reglages_motif_court', sql`char_length(${t.motif}) <= 200`),
  index('journal_reglages_le').on(t.le),
]);

// Lot L11 : exception « traitée » par un geste de l'équipe (réponse donnée directement dans Gmail, invisible en base). Table séparée : `decisions`
// n'est jamais modifiée, et aucune lecture du moteur (déjà décidé, canvas, disjoncteur, veille, récapitulatif, rapport) ne la consulte. `traitee_par` :
// adresse de l'équipe connectée. Une marque ne vaut que si traitee_le >= decide_le de sa décision (une décision redécidée rouvre l'exception).
export const exceptionsTraitees = pgTable('exceptions_traitees', {
  decisionId: integer('decision_id').primaryKey().references(() => decisions.id),
  traiteeLe: instant('traitee_le').notNull().defaultNow(),
  traiteePar: text('traitee_par').notNull(),
}, (t) => [
  check('exceptions_traitees_par_court', sql`char_length(${t.traiteePar}) <= 200`),
]);

// Dernier état Futurlog vu par le passage pour chaque commande (GetShipments, déjà lu par le passage : aucun appel de plus), lu par
// l'application au lieu d'un appel en direct (5 à 20 s). `expeditions` : les entrées de la commande dans l'ordre reçu (un reliquat en donne
// plusieurs, sans dire laquelle fait foi), chacune réduite à son état et à ses colis (transporteur, n° de suivi, état, date d'expédition) :
// ni nom, ni adresse, ni lien de suivi (il porte souvent le code postal), ni lignes de produits (store/etats-futurlog.ts, entreeGardee).
export interface ColisGarde {
  transporteur: string | null;
  numeroSuivi: string | null;
  etat: string | null;
  codeEtat: number | null;
  dateExpedition: string | null;
}
export interface ExpeditionGardee {
  etat: string | null;
  codeEtat: number | null;
  colis: ColisGarde[];
}

export const etatsFuturlog = pgTable('etats_futurlog', {
  commande: text('commande').primaryKey(), // '#15400'
  expeditions: jsonb('expeditions').$type<ExpeditionGardee[]>().notNull(),
  vuLe: instant('vu_le').notNull(),
});

// --- Modèles versionnés (docs/application.md §2, phase 7, lot L5a) ---
// Forme des codes acceptée par la base (migration 0043, tranche 3a) : T<n> ou F<n>, n de 1 à 999. Copie de FORMAT_CODE_MODELE de core/modeles.ts (un test
// vérifie l'égalité et que chaque code du catalogue y entre) ; la liste fermée des codes vit dans le code (estCodeModele), jamais dans une migration.
export const FORMAT_CODE_MODELE_BASE = '^[TF][1-9][0-9]{0,2}$';

// Une version d'un modèle écrit par Brow.X : le .md entier (même format que le fichier de templates/), validé par le parseur de
// core/modeles.ts avant toute écriture (store/modeles.ts). `contenu` : texte d'un modèle, jamais un texte de client ni une donnée
// personnelle (le parseur refuse adresse, téléphone et n° de commande en dur). `auteur` : adresse de l'équipe connectée. Une seule
// version active par code (index unique partiel) ; aucune version active pour un code = le fichier de templates/ fait foi.
export const modelesVersions = pgTable('modeles_versions', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  code: text('code').notNull(),
  contenu: text('contenu').notNull(),
  empreinte: text('empreinte').notNull(), // sha256 du contenu (core/modeles.ts, empreinteModele)
  auteur: text('auteur').notNull(),
  creeLe: instant('cree_le').notNull().defaultNow(),
  active: boolean('active').notNull().default(false),
  // Porte H8 (lot 3, tranche 2, migration 0042) : personne qui a validé cette version, et quand ; les deux ou aucune. Une version validée n'est jamais
  // réécrite (on en crée une nouvelle, non validée). Lue par store/modeles.ts codesValides (moteur de conversation).
  valideePar: text('validee_par'),
  valideeLe: instant('validee_le'),
}, (t) => [
  check('modeles_versions_code', sql`${t.code} ~ ${sql.raw(`'${FORMAT_CODE_MODELE_BASE}'`)}`),
  check('modeles_versions_validation', sql`(${t.valideePar} is null) = (${t.valideeLe} is null) and (${t.valideePar} is null or char_length(${t.valideePar}) <= 200)`),
  check('modeles_versions_auteur_court', sql`char_length(${t.auteur}) <= 200`),
  check('modeles_versions_contenu_borne', sql`char_length(${t.contenu}) between 1 and 20000`),
  check('modeles_versions_empreinte', sql`${t.empreinte} ~ '^[0-9a-f]{64}$'`),
  uniqueIndex('modeles_versions_une_active').on(t.code).where(sql`${t.active}`),
  index('modeles_versions_code').on(t.code, t.id),
]);

// --- Envois manuels depuis l'application (docs/application.md §3, lot L6) ---
// Un message écrit par un membre de l'équipe n'est pas envoyé par l'application : il est enregistré comme intention, puis le module
// d'écriture unique (jobs/actions.ts) l'envoie au passage suivant, avec les mêmes contrôles qu'un envoi automatique. LE TEXTE NE VA JAMAIS
// EN BASE : il vit dans un brouillon Gmail du fil (To = la boîte SAV, ligne marqueur LIGNE_MANUEL, connectors/gmail-brouillons.ts) ; la
// ligne ne garde que `brouillonId` et `empreinte` (HMAC à clé du texte sans la ligne marqueur). La ligne est le journal : qui (`auteur`),
// quand, quoi (l'empreinte).
// `brouillon_prevu` : intention écrite avant drafts.create (C16) ; `planifie` : brouillon créé, attend le passage ; `prevu` : posé par le
// passage AVANT messages.send ; `envoye`, `ambigu` (parti sans réponse sûre, jamais renvoyé), `echec` (refus sûr, ou création du brouillon
// en échec), `annule` (par l'équipe, `annule_par`, ou par le passage : un contrôle a refusé). Au plus une ligne en attente par fil.
// `messageGmail` : message client auquel on répond, lu à l'écriture ; `demandeurHache` : destinataire attendu (HMAC, jamais l'adresse) ;
// `messageId` : Message-ID RFC choisi par nous avant l'appel ; `detail` : code court, jamais de texte.
export const STATUTS_ENVOI_MANUEL = ['brouillon_prevu', 'planifie', 'prevu', 'envoye', 'ambigu', 'echec', 'annule'] as const;
export type StatutEnvoiManuel = (typeof STATUTS_ENVOI_MANUEL)[number];
export const STATUTS_MANUEL_EN_ATTENTE = ['brouillon_prevu', 'planifie', 'prevu'] as const satisfies readonly StatutEnvoiManuel[];
// Lignes qui bloquent le fil (lot L7a, Simon, 2026-11-12) : en attente, ou `ambigu` (le message est peut-être parti, avec retard). Le routeur ne
// décide pas le fil, l'application refuse un nouveau message et la relance du flux, executerUn laisse attendre l'envoi automatique. Distinct de
// l'index unique ci-dessous (inchangé, sans migration) : une ligne `ambigu` se lève par la réconciliation ou par l'équipe (requeteLeverManuelAmbigu).
export const STATUTS_MANUEL_BLOQUANT = [...STATUTS_MANUEL_EN_ATTENTE, 'ambigu'] as const satisfies readonly StatutEnvoiManuel[];

// Lot IA-2 : origine du texte d'un envoi manuel ; `ia_telle_quelle` et `ia_modifiee` réservées au lot 5.
// ia_* réservées au lot 5 ; base_* (migration 0050) : réponse tirée de la base envoyée telle quelle ou modifiée, calculée par le serveur contre le gabarit gardé.
export const ORIGINES_ENVOI_MANUEL = ['humain', 'ia_telle_quelle', 'ia_modifiee', 'base_telle_quelle', 'base_modifiee'] as const;
export type OrigineEnvoiManuel = (typeof ORIGINES_ENVOI_MANUEL)[number];

// Lot « Répondre » (migration 0025) : réponses enregistrées par l'équipe pour une réutilisation À LA MAIN dans la page d'une demande.
// Le texte ne porte aucune donnée de la cliente : les valeurs propres au dossier y sont remplacées par des variables avant l'écriture
// (application/lib/reponses-equipe.ts) ; ni le routeur ni un envoi automatique ne lisent cette table (store/reponses-equipe.test.ts).
export const reponsesEquipe = pgTable('reponses_equipe', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  titre: text('titre').notNull(),
  texte: text('contenu').notNull(), // colonne `contenu` : le texte de la réponse type, déjà anonymisé (le garde de db.test.ts refuse une colonne « texte »)
  creePar: text('cree_par').notNull(),
  creeLe: instant('cree_le').notNull().defaultNow(),
  modifieLe: instant('modifie_le').notNull().defaultNow(),
}, (t) => [
  check('reponses_equipe_titre', sql`char_length(btrim(${t.titre})) between 1 and 80`),
  check('reponses_equipe_contenu', sql`char_length(btrim(${t.texte})) between 1 and 5000`),
  check('reponses_equipe_cree_par', sql`char_length(${t.creePar}) between 1 and 200`),
]);

// --- Validation humaine d'un dossier avant F2 ou F3 (migration 0038, docs/flux-erreur-produit.md étape 3 bis, docs/flux-livre-non-recu.md) ---
// Un membre de l'équipe valide les preuves dans la fiche de la demande ; la ligne est son geste : qui (`auteur`), quand, quel ticket (F2 ou F3),
// pour quelle commande, avec quelles pièces et quelles valeurs saisies. Le passage `fil` lancé ensuite lit la ligne (jobs/entree.ts : état
// VALIDE_HUMAIN), et le module d'écriture (jobs/actions.ts) ouvre le ticket après avoir tout relu. Ni octet ni nom de fichier de la cliente, ni son
// texte : `pieces` garde l'identifiant Gmail du message, le rang MIME de la pièce, un nom généré, le format constaté et la taille ; `message_cite`
// (F2) : l'identifiant Gmail du message de la cliente cité dans le ticket, dont le texte est relu en mémoire au moment du ticket. `message_vu` :
// dernier message de la cliente montré à la validation ; un message plus récent périme la validation. `variables` : champs fermés
// (CHAMPS_VALIDATION, store/validations.ts), saisis par l'équipe, contrôlés avant l'écriture et par les contraintes ci-dessous.
export const CODES_VALIDATION = ['F2', 'F3'] as const satisfies readonly CodeAction[];
export type CodeValidation = (typeof CODES_VALIDATION)[number];
export const STATUTS_VALIDATION = ['validee', 'annulee'] as const;
export type StatutValidation = (typeof STATUTS_VALIDATION)[number];
export const CHAMPS_VALIDATION = {
  F2: ['sku', 'quantite', 'produit_et_quantite_commandes', 'produit_et_quantite_recus'],
  F3: ['date_livraison', 'signature_livraison'],
} as const satisfies Record<CodeValidation, readonly string[]>;
export const PIECES_VALIDATION_MAX = 3; // plafond de CreateSupportRequest (connecteur du support Futurlog)
export interface PieceValidee {
  message: string; // identifiant Gmail du message qui porte la pièce
  partie: string; // rang MIME (partId de Gmail, 'r' pour la racine), stable d'une lecture à l'autre
  rang: number; // ordre dans le ticket, de 1 à 3
  fichier: string; // nom généré (piece-1.jpg), jamais celui de la cliente
  format: 'jpeg' | 'png' | 'pdf'; // format constaté par la signature du contenu à la validation
  taille: number; // octets constatés à la validation
}
const champsSql = (champs: readonly string[]) => sql.raw(`array[${champs.map((c) => `'${c}'`).join(', ')}]`);
const champsPresents = (v: unknown, champs: readonly string[]) =>
  sql.join(champs.map((c) => sql`char_length(${v} ->> ${sql.raw(`'${c}'`)}) between 1 and 200 and jsonb_typeof(${v} -> ${sql.raw(`'${c}'`)}) = 'string'`), sql` and `);

export const validationsDossier = pgTable('validations_dossier', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  dossierId: integer('dossier_id').notNull().references(() => dossiers.id),
  filId: text('fil_id').notNull().references(() => fils.id),
  codeAction: text('code_action').$type<CodeValidation>().notNull(),
  commande: text('commande').notNull(), // '#15400'
  auteur: text('auteur').notNull(), // adresse du membre connecté (jamais une cliente)
  messageVu: text('message_vu').notNull(),
  messageCite: text('message_cite'),
  variables: jsonb('variables').$type<Record<string, string>>().notNull(),
  pieces: jsonb('pieces').$type<PieceValidee[]>().notNull(),
  statut: text('statut').$type<StatutValidation>().notNull().default('validee'),
  annulePar: text('annule_par'),
  creeLe: instant('cree_le').notNull().defaultNow(),
  annuleLe: instant('annule_le'),
}, (t) => [
  unique('validations_dossier_code').on(t.dossierId, t.codeAction),
  index('validations_dossier_fil').on(t.filId),
  check('validations_dossier_code_action', sql`${t.codeAction} in (${liste(CODES_VALIDATION)})`),
  check('validations_dossier_statut', sql`${t.statut} in (${liste(STATUTS_VALIDATION)})`),
  check('validations_dossier_commande', sql`${t.commande} ~ '^#[0-9]{5}$'`),
  check('validations_dossier_auteur_court', sql`char_length(${t.auteur}) between 1 and 200`),
  check('validations_dossier_annule_par_court', sql`char_length(${t.annulePar}) <= 200`),
  // F2 cite un message de la cliente ; F3 n'en cite aucun.
  check('validations_dossier_message_cite', sql`(${t.codeAction} = 'F2') = (${t.messageCite} is not null)`),
  // Champs fermés : chaque champ du code présent, texte de 1 à 200 caractères, aucun autre champ. Une clé absente rend NULL : coalesce la refuse.
  check('validations_dossier_variables', sql`coalesce(jsonb_typeof(${t.variables}) = 'object' and case ${t.codeAction}
    when 'F2' then ${champsPresents(t.variables, CHAMPS_VALIDATION.F2)} and (${t.variables} - ${champsSql(CHAMPS_VALIDATION.F2)}) = '{}'::jsonb
    when 'F3' then ${champsPresents(t.variables, CHAMPS_VALIDATION.F3)} and (${t.variables} - ${champsSql(CHAMPS_VALIDATION.F3)}) = '{}'::jsonb
    else false end, false)`),
  // Les deux modèles disent que les justificatifs sont joints : au moins une pièce, au plus trois.
  check('validations_dossier_pieces', sql`coalesce(jsonb_typeof(${t.pieces}) = 'array' and jsonb_array_length(${t.pieces}) between 1 and ${sql.raw(String(PIECES_VALIDATION_MAX))}, false)`),
]);

export const envoisManuels = pgTable('envois_manuels', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  filId: text('fil_id').notNull().references(() => fils.id),
  dossierId: integer('dossier_id').references(() => dossiers.id),
  auteur: text('auteur').notNull(), // adresse du membre connecté (jamais une cliente)
  messageGmail: text('message_gmail').notNull(),
  demandeurHache: text('demandeur_hache').notNull(),
  brouillonId: text('brouillon_id'), // id du brouillon Gmail qui garde le texte ; null avant sa création
  empreinte: text('empreinte').notNull(),
  messageId: text('message_id').notNull().unique('envois_manuels_message_id'),
  statut: text('statut').$type<StatutEnvoiManuel>().notNull().default('brouillon_prevu'),
  detail: text('detail'),
  annulePar: text('annule_par'),
  creeLe: instant('cree_le').notNull().defaultNow(),
  envoyeLe: instant('envoye_le'),
  gmailMessageId: text('gmail_message_id'),
  campagneId: integer('campagne_id').references(() => campagnes.id), // lot L9 : ligne née d'une campagne `message` ; null : réponse depuis le dossier
  // Lot IA-2 : auteur du texte. `humain` par défaut (tout envoi d'aujourd'hui) ; `ia_telle_quelle` et `ia_modifiee` réservées au lot 5.
  origine: text('origine').$type<OrigineEnvoiManuel>().notNull().default('humain'),
  // SUITE-EQUIPE-1221 : message de suite (notre réponse était déjà la dernière) ; id Gmail du dernier message du fil à l'écriture. null : réponse ordinaire.
  apresMessage: text('apres_message'),
}, (t) => [
  check('envois_manuels_origine', sql`${t.origine} in (${liste(ORIGINES_ENVOI_MANUEL)})`),
  check('envois_manuels_statut', sql`${t.statut} in (${liste(STATUTS_ENVOI_MANUEL)})`),
  check('envois_manuels_auteur_court', sql`char_length(${t.auteur}) <= 200`),
  check('envois_manuels_detail_court', sql`char_length(${t.detail}) <= 200`),
  check('envois_manuels_annule_par_court', sql`char_length(${t.annulePar}) <= 200`),
  index('envois_manuels_fil').on(t.filId),
  index('envois_manuels_statut').on(t.statut),
  uniqueIndex('envois_manuels_une_en_attente').on(t.filId).where(sql`${t.statut} in (${liste(STATUTS_MANUEL_EN_ATTENTE)})`),
]);

// --- Campagnes SAV (docs/application.md §3, lot L9) ---
// Une campagne agit sur une sélection de dossiers existants, chacun dans SON fil avec la cliente : jamais un envoi hors fil, jamais une adresse
// qui n'a pas écrit au SAV (le module « Marketing et pilotage », §3 ter, reste non construit). `message` : un texte de l'équipe, jamais de l'IA,
// part dans chaque fil par le chemin de l'envoi manuel (envois_manuels.campagne_id) ; LE TEXTE NE VA JAMAIS EN BASE, seule son empreinte
// (HMAC, la même que envois_manuels.empreinte). `relance` : le flux est relancé sur chaque fil (passage `campagne`). `criteres` : les critères
// normalisés de la sélection (listes fermées, dates), jamais une donnée personnelle. `auteur` : adresse de l'administrateur connecté.
export const TYPES_CAMPAGNE = ['message', 'relance'] as const;
export type TypeCampagne = (typeof TYPES_CAMPAGNE)[number];
export const STATUTS_CAMPAGNE = ['en_cours', 'terminee'] as const;
export type StatutCampagne = (typeof STATUTS_CAMPAGNE)[number];
export const CIBLES_MAX = 50;

export const campagnes = pgTable('campagnes', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  type: text('type').$type<TypeCampagne>().notNull(),
  auteur: text('auteur').notNull(),
  creeLe: instant('cree_le').notNull().defaultNow(),
  criteres: jsonb('criteres').$type<Record<string, string | boolean | null>>().notNull(),
  empreinte: text('empreinte'), // `message` seulement : HMAC du texte normalisé (connectors/gmail-brouillons.ts, empreinteTexte)
  nbCibles: integer('nb_cibles').notNull(),
  statut: text('statut').$type<StatutCampagne>().notNull().default('en_cours'),
  // Migration 0091 (décision de Brow.X du 2026-12-15, voie B) : `message` seulement, la case « Ouvrir aussi la réclamation Futurlog de chaque commande »,
  // gardée à la création (jamais reposée par cible). Vrai : chaque cible traitée écrit une intention dans campagnes_reclamations.
  reclamationF1: boolean('reclamation_f1').notNull().default(false),
}, (t) => [
  check('campagnes_type', sql`${t.type} in (${liste(TYPES_CAMPAGNE)})`),
  check('campagnes_reclamation_f1', sql`not ${t.reclamationF1} or ${t.type} = 'message'`),
  check('campagnes_statut', sql`${t.statut} in (${liste(STATUTS_CAMPAGNE)})`),
  check('campagnes_auteur_court', sql`char_length(${t.auteur}) <= 200`),
  check('campagnes_nb_cibles', sql`${t.nbCibles} between 1 and ${sql.raw(String(CIBLES_MAX))}`),
  check('campagnes_empreinte', sql`(${t.type} = 'message') = (${t.empreinte} is not null) and (${t.empreinte} is null or char_length(${t.empreinte}) <= 128)`),
  index('campagnes_cree_le').on(t.creeLe),
]);

// Une cible : un dossier et SON fil (le plus récent, store/campagnes.ts). `issue` : null tant que la cible n'est pas traitée ; sinon un code
// court nommé (`en_cours`, `planifie`, `refus_<code>`, `decide_<route>`, `relance_refusee_<motif>`…), jamais un texte.
export const campagnesCibles = pgTable('campagnes_cibles', {
  campagneId: integer('campagne_id').notNull().references(() => campagnes.id),
  dossierId: integer('dossier_id').notNull().references(() => dossiers.id),
  filId: text('fil_id').notNull().references(() => fils.id),
  issue: text('issue'),
  majLe: instant('maj_le').notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.campagneId, t.filId] }),
  check('campagnes_cibles_issue', sql`${t.issue} ~ '^[a-z0-9_:]{1,80}$'`),
  index('campagnes_cibles_dossier').on(t.dossierId),
]);

// Migration 0091 : intention de réclamation Futurlog (F1) d'une cible d'une campagne `message` à case cochée, écrite au clic qui traite la cible
// (store/campagnes-reclamations.ts) ; exécutée par le passage `manuels` (jobs/actions.ts, reclamationsCampagnes). `reference` : état Futurlog gardé en base
// (etats_futurlog) au moment du clic, comparé à l'état relu avant l'appel. `issue` : null = à faire ; `reservee` = la ligne tickets porte la suite ; sinon
// un refus nommé, sans appel.
export const ISSUES_RECLAMATION_CAMPAGNE = [
  'sans_commande', 'deja_ouverte', 'simulee', 'reservee', 'commande_illisible', 'commande_deja_traitee', 'suivi_illisible', 'etat_change', 'rendu_impossible',
] as const;
export type IssueReclamationCampagne = (typeof ISSUES_RECLAMATION_CAMPAGNE)[number];

export const campagnesReclamations = pgTable('campagnes_reclamations', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  campagneId: integer('campagne_id').notNull(),
  filId: text('fil_id').notNull(),
  dossierId: integer('dossier_id').notNull().references(() => dossiers.id),
  commande: text('commande'),
  reference: jsonb('reference').$type<ExpeditionGardee[]>(),
  referenceVuLe: instant('reference_vu_le'),
  issue: text('issue').$type<IssueReclamationCampagne>(),
  ticketId: integer('ticket_id').references(() => tickets.id),
  passageId: integer('passage_id').references(() => passages.id),
  creeLe: instant('cree_le').notNull().defaultNow(),
  majLe: instant('maj_le').notNull().defaultNow(),
}, (t) => [
  unique('campagnes_reclamations_cible').on(t.campagneId, t.filId),
  foreignKey({ name: 'campagnes_reclamations_cible_fk', columns: [t.campagneId, t.filId], foreignColumns: [campagnesCibles.campagneId, campagnesCibles.filId] }),
  check('campagnes_reclamations_issue', sql`${t.issue} is null or ${t.issue} in (${liste(ISSUES_RECLAMATION_CAMPAGNE)})`),
  check('campagnes_reclamations_ticket', sql`(${t.ticketId} is not null) = (${t.issue} is not distinct from 'reservee')`),
  check('campagnes_reclamations_commande', sql`${t.commande} is not null or ${t.issue} is not distinct from 'sans_commande'`),
  check('campagnes_reclamations_commande_courte', sql`char_length(${t.commande}) <= 40`),
  check('campagnes_reclamations_reference', sql`${t.reference} is null or jsonb_typeof(${t.reference}) = 'array'`),
  index('campagnes_reclamations_ticket').on(t.ticketId),
]);

// --- E-mails écartés (lot L16) : fils que le passage n'envoie pas au routeur (jobs/entree.ts, analyserFil) ---
// Une ligne par (fil, dernier message) vu écarté, pour que la File les montre ; JAMAIS une décision (un fil marqué décidé ne serait plus
// traité). Aucun corps, aucune adresse : l'identifiant Gmail du fil et du message, la raison (liste fermée) et l'instant. Pas de clé vers
// `fils` : un fil seulement écarté n'y a pas de ligne. `message_gmail` vaut MESSAGE_FIL_VIDE pour un fil sans message.
export const RAISONS_ECART = ['vide', 'propre_adresse', 'rebond', 'reponse_automatique'] as const;
export type RaisonEcart = (typeof RAISONS_ECART)[number];
export const MESSAGE_FIL_VIDE = 'aucun';

export const ecartes = pgTable('ecartes', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  passageId: integer('passage_id').notNull().references(() => passages.id),
  filId: text('fil_id').notNull(),
  messageGmail: text('message_gmail').notNull(),
  raison: text('raison').$type<RaisonEcart>().notNull(),
  vuLe: instant('vu_le').notNull().defaultNow(),
}, (t) => [
  unique('ecartes_fil_message').on(t.filId, t.messageGmail),
  check('ecartes_raison', sql`${t.raison} in (${liste(RAISONS_ECART)})`),
  check('ecartes_ids_courts', sql`char_length(${t.filId}) <= 100 and char_length(${t.messageGmail}) <= 100`),
  index('ecartes_vu_le').on(t.vuLe),
]);

// --- Agent IA SAV, lot IA-2 (docs/agent-ia.md, lots 2, 3 et 8) ---
// Copies des listes fermées de core/enquete.ts et core/futurlog-mail.ts (le schéma est lu par l'application, qui n'embarque pas le SDK
// Anthropic) ; un test vérifie la concordance, les contraintes SQL la font tenir à l'écriture.
export const ETATS_ENQUETE_BASE = [
  'en_preparation', 'expedie_en_cours', 'disponible_point_retrait', 'livre', 'annule', 'retour_ou_rembourse', 'ticket_futurlog_ouvert',
  'en_attente_client', 'indetermine',
] as const;
export const ACTIONS_ENQUETE_BASE = [
  'repondre_client', 'ouvrir_ticket_futurlog', 'relancer_futurlog', 'attendre_futurlog', 'attendre_transporteur', 'verifier_commande',
  'reprise_equipe', 'aucune',
] as const;
export const MODELES_CONSEILLES_BASE = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'aucun'] as const;
export const STATUTS_MAIL_FUTURLOG = ['recue', 'mise_a_jour', 'resolue', 'autre', 'erreur_reconnue', 'adresse_modifiee'] as const; // 0058 : constats lus (core/futurlog-mail.ts)
export type StatutMailFuturlog = (typeof STATUTS_MAIL_FUTURLOG)[number];
// Un fait est un code fermé (source:valeur), jamais un texte : ni nom, ni adresse, ni n° de suivi, ni URL.
export const MOTIF_FAIT = '^[a-z][a-z0-9_]{0,39}:[a-z0-9_]{1,40}$';

// Enquête d'un dossier en exception (core/enquete.ts) : une ligne par enquête valide, version croissante par dossier. Codes seulement :
// `faits` = identifiants retenus par le modèle parmi ceux construits par le code, `empreinte` = sha256 des faits fournis (une empreinte
// inchangée = aucun nouvel appel). `confiance` en pour cent. Aucun texte client, aucune URL de suivi, aucun nom.
export const enquetes = pgTable('enquetes', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  dossierId: integer('dossier_id').notNull().references(() => dossiers.id),
  version: integer('version').notNull(),
  decisionId: integer('decision_id').notNull().references(() => decisions.id), // décision d'exception enquêtée
  faits: text('faits').array().notNull(),
  etat: text('etat').notNull(),
  prochaineAction: text('prochaine_action').notNull(),
  modeleConseille: text('modele_conseille').notNull(),
  confiance: integer('confiance').notNull(),
  empreinte: text('empreinte').notNull(),
  modeleIa: text('modele_ia').notNull(),
  luLe: instant('lu_le').notNull().defaultNow(),
}, (t) => [
  unique('enquetes_dossier_version').on(t.dossierId, t.version),
  check('enquetes_etat', sql`${t.etat} in (${liste(ETATS_ENQUETE_BASE)})`),
  check('enquetes_prochaine_action', sql`${t.prochaineAction} in (${liste(ACTIONS_ENQUETE_BASE)})`),
  check('enquetes_modele_conseille', sql`${t.modeleConseille} in (${liste(MODELES_CONSEILLES_BASE)})`),
  check('enquetes_confiance', sql`${t.confiance} between 0 and 100`),
  check('enquetes_empreinte', sql`${t.empreinte} ~ '^[0-9a-f]{64}$'`),
  check('enquetes_modele_ia', sql`${t.modeleIa} ~ '^[a-z0-9-]{1,40}$'`),
  check('enquetes_faits', sql`cardinality(${t.faits}) between 1 and 40 and array_to_string(${t.faits}, ',') ~ '^[a-z_:0-9,]+$'`),
  index('enquetes_dossier').on(t.dossierId, t.version),
]);

// Journal des appels de l'enquête, une ligne par tentative (réussie ou non) : budget du jour (jour de Paris) et jetons. `issue` : code
// court (ok, refus, tronque, vide, json_invalide, fait_inconnu, hors_liste, api, delai), jamais un message d'API ni un texte. `empreinte`
// (0019) : empreinte des faits tentés ; une empreinte en échec n'est pas retentée avant 24 h ou un changement de faits. Une ligne = un appel :
// jamais une ligne pour un dossier inchangé ou sauté (appelsDuJour les compterait).
export const enquetesAppels = pgTable('enquetes_appels', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  dossierId: integer('dossier_id').notNull().references(() => dossiers.id),
  passageId: integer('passage_id').references(() => passages.id),
  issue: text('issue').notNull(),
  tokensEntree: integer('tokens_entree').notNull().default(0),
  tokensSortie: integer('tokens_sortie').notNull().default(0),
  le: instant('le').notNull().defaultNow(),
  empreinte: text('empreinte'), // 0019 ; null : ligne d'avant 0019
}, (t) => [
  check('enquetes_appels_issue', sql`${t.issue} ~ '^[a-z_]{1,30}$'`),
  check('enquetes_appels_empreinte', sql`${t.empreinte} is null or ${t.empreinte} ~ '^[0-9a-f]{64}$'`),
  index('enquetes_appels_dossier').on(t.dossierId, t.le),
  index('enquetes_appels_le').on(t.le),
]);

// E-mail Futurlog (futurlog.zendesk.com) rattaché au dossier de son ticket (jobs/entree.ts, lireMailFuturlog) : authentifié, n° de ticket
// du corps connu dans `tickets`. Aucun corps, aucun objet, aucune adresse : le n°, le dossier, le statut en code, la date et l'id Gmail.
export const mailsFuturlog = pgTable('mails_futurlog', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  ticketFuturlog: text('ticket_futurlog').notNull(),
  dossierId: integer('dossier_id').notNull().references(() => dossiers.id),
  statut: text('statut').$type<StatutMailFuturlog>().notNull(),
  recuLe: instant('recu_le').notNull(),
  messageGmail: text('message_gmail').notNull().unique('mails_futurlog_message'),
  vuLe: instant('vu_le').notNull().defaultNow(),
}, (t) => [
  check('mails_futurlog_statut', sql`${t.statut} in (${liste(STATUTS_MAIL_FUTURLOG)})`),
  check('mails_futurlog_ticket', sql`${t.ticketFuturlog} ~ '^[0-9]{5,8}$'`),
  check('mails_futurlog_message_court', sql`char_length(${t.messageGmail}) <= 100`),
  index('mails_futurlog_dossier').on(t.dossierId, t.recuLe),
]);

// Migration 0061 : état des tickets du support Futurlog relevé au portail MyFuturLog (jobs/portail-futurlog.ts, connectors/futurlog-portail.ts), une
// ligne par n° de ticket Futurlog. AUCUN texte libre : ni objet, ni description, ni corps de message, ni auteur nommé. `statut` normalisé, `statut_brut`
// borné à un code sûr ; `maj_le` : UpdatedAt de la dernière liste ; `detail_maj_le` : UpdatedAt du dernier détail lu (différent de `maj_le` : détail à
// relire) ; dernier message public : date, auteur (`futurlog` ou `marchand`) et empreinte (Id et date, jamais le corps). `dossier_id` : par le n° déjà
// connu dans `tickets.ticket_futurlog`, sinon par la commande liée (un seul dossier ouvert) ; null : relevé, non rattaché. Le relevé ne décide rien.
export const STATUTS_TICKET_PORTAIL = ['en_cours', 'attente_nous', 'attente_futurlog', 'resolu', 'autre'] as const;
export const AUTEURS_TICKET_PORTAIL = ['futurlog', 'marchand'] as const;
export const ticketsPortail = pgTable('tickets_portail', {
  ticketFuturlog: text('ticket_futurlog').primaryKey(),
  statut: text('statut').$type<(typeof STATUTS_TICKET_PORTAIL)[number]>().notNull(),
  statutBrut: text('statut_brut').notNull(),
  commande: text('commande'),
  creeLe: instant('cree_le').notNull(),
  majLe: instant('maj_le').notNull(),
  detailMajLe: instant('detail_maj_le'),
  messages: integer('messages').notNull(),
  dernierMessageLe: instant('dernier_message_le'),
  dernierAuteur: text('dernier_auteur').$type<(typeof AUTEURS_TICKET_PORTAIL)[number]>(),
  dernierMessageEmpreinte: text('dernier_message_empreinte'),
  releveLe: instant('releve_le').notNull(),
  dossierId: integer('dossier_id').references(() => dossiers.id),
  ticketId: integer('ticket_id').references(() => tickets.id),
}, (t) => [
  check('tickets_portail_ticket', sql`${t.ticketFuturlog} ~ '^[0-9]{1,12}$'`),
  check('tickets_portail_statut', sql`${t.statut} in (${liste(STATUTS_TICKET_PORTAIL)})`),
  check('tickets_portail_statut_brut', sql`${t.statutBrut} ~ '^[a-z_]{1,20}$'`),
  check('tickets_portail_commande', sql`${t.commande} is null or ${t.commande} ~ '^#[A-Z0-9-]{1,20}$'`),
  check('tickets_portail_messages', sql`${t.messages} >= 0`),
  check('tickets_portail_auteur', sql`${t.dernierAuteur} is null or ${t.dernierAuteur} in (${liste(AUTEURS_TICKET_PORTAIL)})`),
  check('tickets_portail_empreinte', sql`${t.dernierMessageEmpreinte} is null or ${t.dernierMessageEmpreinte} ~ '^[0-9a-f]{64}$'`),
  check('tickets_portail_dernier', sql`(${t.dernierMessageLe} is null) = (${t.dernierAuteur} is null) and (${t.dernierAuteur} is null) = (${t.dernierMessageEmpreinte} is null)`),
  index('tickets_portail_dossier').on(t.dossierId),
]);

// Examen d'un dossier par l'enquête (0019), une ligne par dossier : `examine_le`, dernier examen (appel, inchangé ou sauté), sert à choisir
// les dossiers (faits plus récents que l'examen d'abord, puis le plus anciennement examiné) ; `shopify_codes`, faits Shopify codés de la
// dernière lecture réussie (jamais un n° de suivi ni une URL) et `shopify_lu_le` : Shopify n'est relu qu'au-delà de 6 h ou après un fait plus récent.
export const enquetesExamens = pgTable('enquetes_examens', {
  dossierId: integer('dossier_id').primaryKey().references(() => dossiers.id),
  examineLe: instant('examine_le').notNull(),
  shopifyCodes: text('shopify_codes').array(),
  shopifyLuLe: instant('shopify_lu_le'),
  // ENQUETE-COMMANDE-EMAIL-1219 (migration 0096) : n° de la seule commande récente de l'expéditrice quand le dossier n'en a pas ; jamais le n° du dossier.
  commandeParEmail: text('commande_par_email'),
}, (t) => [
  check('enquetes_examens_commande_par_email', sql`${t.commandeParEmail} is null or ${t.commandeParEmail} ~ '^#[A-Z0-9-]{1,20}$'`),
  check('enquetes_examens_shopify', sql`${t.shopifyCodes} is null or (cardinality(${t.shopifyCodes}) between 1 and 20 and array_to_string(${t.shopifyCodes}, ',') ~ '^shopify_[a-z_:0-9,]+$')`),
]);

// Proposition de réponse (lot 5, réservée) : le choix (modèle Brow.X ou texte IA), le gabarit à variables ({prenom}, {commande}) et son
// empreinte. Jamais un texte rendu. La contrainte ci-dessous n'écarte que l'arobase, les URL et les suites de 5 chiffres : la base ne garantit
// PAS l'absence de données personnelles (un nom, un téléphone espacé, une adresse passent) ; le lot 5 contrôlera le gabarit en code à l'écriture.
export const propositions = pgTable('propositions', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  dossierId: integer('dossier_id').notNull().references(() => dossiers.id),
  choix: text('choix').notNull(),
  gabarit: text('gabarit'),
  empreinte: text('empreinte').notNull(),
  creeLe: instant('cree_le').notNull().defaultNow(),
}, (t) => [
  check('propositions_choix', sql`${t.choix} in (${liste([...MODELES_CONSEILLES_BASE.filter((m) => m !== 'aucun'), 'texte_ia'])})`),
  check('propositions_gabarit', sql`${t.gabarit} is null or (char_length(${t.gabarit}) <= 2000 and ${t.gabarit} !~ '(@|https?:|www\\.|#?[0-9]{5})')`),
  check('propositions_empreinte', sql`${t.empreinte} ~ '^[0-9a-f]{64}$'`),
  index('propositions_dossier').on(t.dossierId),
  // Lot IA-5 (migration 0022) : une proposition au plus par dossier et empreinte (deux passages concurrents n'en écrivent qu'une).
  uniqueIndex('propositions_dossier_empreinte').on(t.dossierId, t.empreinte),
]);

// Lot IA-5 (migration 0022) : journal des appels du proposeur (core/proposition.ts), une ligne par appel, en codes seulement : issue, règles du
// filtre violées, jetons, empreinte. Un gabarit refusé par le filtre n'est jamais écrit (ni ici, ni dans `propositions`). Copies des listes de
// core/proposition.ts (un test vérifie la concordance) : les contraintes les font tenir à l'écriture.
export const ISSUES_PROPOSITION_BASE = ['ok', 'filtre', 'refus', 'tronque', 'sans_outil', 'hors_schema', 'incoherent', 'api', 'delai'] as const;
export const REGLES_FILTRE_BASE = [
  'vide', 'caracteres', 'variable', 'salutation', 'date_delai', 'remboursement', 'avoir', 'offert', 'geste', 'commercial', 'montant', 'url',
  'email', 'telephone', 'adresse', 'chiffres', 'questions', 'mots', 'signature', 'nom_client', 'fuite',
] as const;
export const propositionsAppels = pgTable('propositions_appels', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  dossierId: integer('dossier_id').notNull().references(() => dossiers.id),
  passageId: integer('passage_id').references(() => passages.id),
  issue: text('issue').notNull(),
  regles: text('regles').array().notNull().default(sql`'{}'::text[]`),
  tokensEntree: integer('tokens_entree').notNull().default(0),
  tokensSortie: integer('tokens_sortie').notNull().default(0),
  empreinte: text('empreinte').notNull(),
  le: instant('le').notNull().defaultNow(),
}, (t) => [
  check('propositions_appels_issue', sql`${t.issue} in (${liste(ISSUES_PROPOSITION_BASE)})`),
  check('propositions_appels_regles', sql`${t.regles} <@ array[${liste(REGLES_FILTRE_BASE)}]::text[]`),
  check('propositions_appels_empreinte', sql`${t.empreinte} ~ '^[0-9a-f]{64}$'`),
  index('propositions_appels_dossier').on(t.dossierId, t.le),
  index('propositions_appels_le').on(t.le),
]);

// --- Agent interrogeable, lot IA-7 (docs/agent-ia.md, lot 7 ; docs/ux-equipe.md §5) ---
// Copies des listes fermées de store/agent.ts et application/lib/agent-sav.ts : un test vérifie la concordance, les contraintes SQL la font
// tenir à l'écriture. Une ligne par question qui a donné lieu à au moins un appel au modèle (agent coupé, quota atteint ou question refusée :
// aucune ligne ; la ligne est réservée avant l'appel). Codes seulement : ni texte de question, ni texte de réponse, ni nom d'outil venu du modèle (un outil hors liste devient
// `inconnu`). `empreinte` : HMAC à clé de la question (core/hachage.ts), jamais un sha256 nu. `jour` : jour de Paris (AAAA-MM-JJ), clé des quotas.
export const PORTEES_AGENT = ['demande', 'boutique'] as const;
export const MODELES_AGENT_BASE = ['claude-sonnet-5-5', 'claude-haiku-5-5'] as const;
// `en_cours` : ligne réservée avant le premier appel (quota tenu sous verrou), complétée ensuite ; `plafond_jetons` : plafond du jour atteint en cours de question.
export const ISSUES_AGENT = ['en_cours', 'repondu', 'filtre', 'tours_max', 'sans_reponse', 'refus', 'tronque', 'delai', 'api', 'plafond_jetons'] as const;
export const OUTILS_AGENT_BASE = [
  'lire_enquete', 'lire_fil', 'commande_shopify', 'etat_futurlog', 'decisions', 'colis_immobiles', 'segments', 'ventes', 'comptes_decisions', 'colis_revenus',
  'repondre', 'inconnu', 'hors_schema',
] as const;

export const agentQuestions = pgTable('agent_questions', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  auteur: text('auteur').notNull(), // adresse d'équipe connectée
  jour: text('jour').notNull(),
  portee: text('portee').notNull(),
  dossierId: integer('dossier_id').references(() => dossiers.id),
  modele: text('modele').notNull(),
  tours: integer('tours').notNull(),
  jetonsEntree: integer('jetons_entree').notNull().default(0),
  jetonsSortie: integer('jetons_sortie').notNull().default(0),
  outils: text('outils').array().notNull().default(sql`'{}'::text[]`),
  empreinte: text('empreinte').notNull(),
  issue: text('issue').notNull(),
  creeLe: instant('cree_le').notNull().defaultNow(),
}, (t) => [
  check('agent_questions_auteur_court', sql`char_length(${t.auteur}) <= 200`),
  check('agent_questions_jour', sql`${t.jour} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'`),
  check('agent_questions_portee', sql`${t.portee} in (${liste(PORTEES_AGENT)})`),
  check('agent_questions_portee_dossier', sql`(${t.portee} = 'demande') = (${t.dossierId} is not null)`),
  check('agent_questions_modele', sql`${t.modele} in (${liste(MODELES_AGENT_BASE)})`),
  check('agent_questions_tours', sql`${t.tours} between 0 and 6`),
  check('agent_questions_jetons', sql`${t.jetonsEntree} >= 0 and ${t.jetonsSortie} >= 0`),
  check('agent_questions_outils', sql`cardinality(${t.outils}) <= 40 and ${t.outils} <@ array[${liste(OUTILS_AGENT_BASE)}]::text[]`),
  check('agent_questions_empreinte', sql`${t.empreinte} ~ '^[0-9a-f]{64}$'`),
  check('agent_questions_issue', sql`${t.issue} in (${liste(ISSUES_AGENT)})`),
  index('agent_questions_jour_auteur').on(t.jour, t.auteur),
]);

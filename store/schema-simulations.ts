// Simulations du service et revue de l'équipe (migration 0031, docs/architecture.md « Simulations, avis et concordance »). Trois tables :
//  - `simulations` : ce que le routeur AURAIT fait juste avant chaque réponse de l'équipe dans un fil (rang 1, 2, 3...), avec l'explication en codes
//    et en faits (jamais un texte de cliente, jamais un nom). Écrite par le pas d'ombre (jobs/ombre-humain.ts), lue par l'application (les cartes de la
//    page d'une demande, la page « Mise en service ») : la table de la première lecture (migration 0023), elle, reste isolée de l'application (jobs/ombre-isolement.test.ts) ;
//  - `avis_simulations` : l'avis d'un membre de l'équipe sur une carte (« C'est juste » ou « À corriger » et ce qu'il aurait fallu faire) ;
//  - `concordances` : ce que le juge aveugle (scripts/juge-concordance.ts --ecrire) a lu dans la réponse réelle de l'équipe, et l'écart calculé EN CODE
//    (store/ecarts.ts) avec ce que le service aurait fait.
// Une cible d'avis ou de concordance est SOIT une décision réelle du passage (le service a décidé avant que l'équipe réponde), SOIT une simulation :
// deux clés étrangères dont une seule est posée (contrainte `..._cible`), jamais une paire (genre, id) sans clé étrangère.
// Fichier à part de store/schema.ts : celui-ci entre dans la version du routeur (store/db.ts l'importe), ces tables n'y entrent pas, et ni le routeur,
// ni un envoi, ni le disjoncteur ne les lisent (garde de source, jobs/ombre-isolement.test.ts). Aucun texte de l'équipe n'y est gardé, hors une note
// courte et bornée (sans arobase, URL ni suite de 5 chiffres, même séparés) écrite par la personne qui donne son avis.
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { INTENTIONS, ROUTES } from '../core/route/types.ts';
import type { CodeAction, CodeMessage, Route } from '../core/route/types.ts';
import { decisions, fils, passages } from './schema.ts';

const instant = (nom: string) => timestamp(nom, { withTimezone: true, mode: 'date' });
const liste = (valeurs: readonly string[]) => sql.raw(valeurs.map((v) => `'${v}'`).join(', '));

// `chaine` : calculée par le pas du workflow ; `rattrapage` : lancement manuel borné (jobs/ombre-humain.ts --rattrapage). Même liste que SOURCES_OMBRE
// (store/schema-ombre.ts, recopiée : l'application ne doit pas atteindre ce fichier-là ; un test vérifie l'égalité).
export const SOURCES_SIMULATION = ['chaine', 'rattrapage'] as const;
// Lot suites (migration 0063) : copies de core/suite.ts TYPES_SUITE, SOURCES_SUITE, ISSUES_SUITE (égalité testée dans store/migration-0063.test.ts).
export const TYPES_SUITE_BASE = ['remerciement', 'reponse_attendue', 'relance', 'nouvelle_demande', 'autre'] as const;
export const SOURCES_SUITE_BASE = ['regle', 'ia'] as const;
export const ISSUES_SUITE_BASE = ['traitee', 'sans_action', 'equipe'] as const;
export type SourceSimulation = (typeof SOURCES_SIMULATION)[number];
// Lot R3 (migration 0068) : copies de core/faits-a-la-date.ts CODES_MASQUE et de core/exclusions-dures.ts EXCLUSIONS_DURES (égalité testée dans
// store/migration-0068.test.ts ; l'application lit ce schéma sans importer les fichiers du service).
export const CODES_MASQUE_BASE = [
  'commande_posterieure', 'remboursement_non_date', 'article_rembourse_non_date', 'statut_financier_non_date', 'retours_non_dates',
  'expedition_non_datee', 'futurlog_non_date', 'futurlog_posterieur',
] as const;
export const EXCLUSIONS_DURES_BASE = [
  'automate', 'rebond', 'notre_adresse', 'non_authentifie', 'fil_humain', 'doublon_non_authentifie', 'texte_masque', 'consigne_ia', 'pieces_rattachees',
  'sante', 'menace_ou_litige', 'paiement_conteste', 'argent_hors_plafond',
] as const;
// Migration 0075 (REJEU-AUTOCORRECTION-1126) : faits de rédaction de la voie C lisibles à la date de l'étape (copie de core/redaction.ts FAITS_REDACTION
// sans `piece_recue`, `commande_connue`, `suivi_joint`, `remboursement_annonce`, `commande_remboursee` ni ceux du 2026-12-23 (retour, casse, remboursement choisi, document joint), qui ne valent qu'au passage qui répond ; égalité testée dans store/migration-0075.test.ts).
export const FAITS_REDACTION_BASE = [
  'sans_commande', 'commande_identifiee', 'prenom_connu', 'commande_en_preparation', 'commande_expediee', 'commande_livree', 'commande_annulee',
] as const;
export const RANG_MAX = 8; // réponses de l'équipe simulées par fil ; les suivantes sont comptées, jamais simulées

export const VERDICTS_AVIS = ['juste', 'a_corriger'] as const;
export type VerdictAvis = (typeof VERDICTS_AVIS)[number];

// Ce qu'il aurait fallu faire (« À corriger ») : une réponse type, un ticket Futurlog, laisser la demande à l'équipe, ne rien faire.
// T13, T15, T16, T18 : lot 1 (2026-11-16, migration 0036, contrainte avis_attendu réécrite). T19 à T22 : lot 12 (2026-11-17, migration 0039). Jamais T14 ni T17 (aucun code, core/route/types.ts).
export const CODES_REPONSE_ATTENDUE = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'T10', 'T11', 'T12', 'T13', 'T15', 'T16', 'T18', 'T19', 'T20', 'T21', 'T22'] as const;
export const CODES_TICKET_ATTENDU = ['F1', 'F2', 'F3', 'F4', 'F5'] as const;
export const ATTENDUS = [...CODES_REPONSE_ATTENDUE, ...CODES_TICKET_ATTENDU, 'laisser', 'rien'] as const;
export type Attendu = (typeof ATTENDUS)[number];

export const NOTE_MAX = 280;
// Refus des coordonnées de la cliente dans la note (saisie libre écrite en base) : arobase (et « (at) », « [at] », « arobase »), URL, cinq chiffres ou plus,
// séparés ou non par une espace, un point ou un tiret (n° de commande, téléphone « 06 12 34 56 78 », code postal « 75 011 »). Lu sans casse, après
// normalisation NFKC (chiffres et arobase pleine largeur repliés) : en code (avisValide) comme dans la contrainte `avis_note` (normalize(note, NFKC)).
// Le nom d'une cliente, lui, n'est pas filtrable : le libellé du champ le demande à la personne.
export const MOTIF_NOTE_INTERDIT = '(@|https?:|www\\.|[0-9]([ .-]?[0-9]){4,}|\\(at\\)|\\[at\\]|arobase)';

// --- Simulations ---

export interface TexteInattendu { route: Route; motif: string; lu: boolean }
// Forme de `etat_simule` (copie de EtatSimule, jobs/entree.ts : ce fichier n'importe pas les fichiers décisifs) ; contrainte `simulations_etat_simule`.
// Tranche 3c (migration 0044) : `conversation`, l'état de conversation simulé (core/conversation.ts EtatConversation), objet facultatif.
// Lot R1 (migration 0065) : codes d'envoi T<n>, A<n> (modèle appris) ou BASE (réponse de la base) ; `tickets` (F1 à F5) et `gestes`, tableaux facultatifs.
export interface EtatSimuleBase {
  modeleDejaEnvoye: string | null; messagesSortants: number; envois: { code: string; le: string }[]; ticketF1: 'confirme' | null; conversation?: object;
  tickets?: { code: string; commande: string | null; le: string }[]; gestes?: { type: string; le: string }[];
}

export const simulations = pgTable('simulations', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  decisionId: integer('decision_id').notNull().references(() => decisions.id), // la première décision réelle du fil (exception, fil_humain)
  filId: text('fil_id').notNull().references(() => fils.id),
  rang: integer('rang').notNull(), // k-ième réponse de l'équipe après la demande, la simulation se place juste avant elle
  // Rangs du fil au moment du calcul (jobs/ombre-rangs.ts, hors réponses au-delà de RANG_MAX) : tant que le fil a moins de lignes à cette version, il
  // redevient cible (rangs coupés par le budget de simulations, ou dont le calcul a échoué), store/ombre-humain.ts `asimuler`.
  rangsDuFil: integer('rangs_du_fil').notNull(),
  messageGmail: text('message_gmail').notNull(), // dernier message de la cliente avant cette réponse (identifiant Gmail, jamais un texte)
  messageLe: instant('message_le'), // date de ce message : point de départ des jours ouvrés de la relance
  reponseEquipeGmailId: text('reponse_equipe_gmail_id'), // la k-ième réponse de l'équipe (revue humaine et juge), jamais son texte
  reponseEquipeLe: instant('reponse_equipe_le'),
  // Faux pour le rang 1 (le fil est coupé avant la première réponse) ; vrai ensuite : les messages de l'équipe ont été retirés du fil lu par le
  // routeur (celui-ci ne peut pas simuler un fil déjà repris par l'équipe). Les messages de la cliente, eux, sont tous gardés (n° donné plus tôt).
  contexteEquipeRetire: boolean('contexte_equipe_retire').notNull(),
  versionOmbre: text('version_ombre').notNull(), // versionDuRouteur du calcul, sans suffixe
  passageId: integer('passage_id').notNull().references(() => passages.id), // passage « rejeu » de l'ombre
  route: text('route').$type<Route>().notNull(),
  routeAujourdhui: text('route_aujourdhui').$type<Route>().notNull(),
  codeMessage: text('code_message').$type<CodeMessage>(),
  actions: jsonb('actions').$type<CodeAction[]>().notNull(), // tickets F1 à F5 et gestes que la route aurait faits
  urgente: boolean('urgente').notNull(),
  motif: text('motif').notNull(),
  regle: text('regle').notNull(),
  flux: text('flux'), // fluxDeDecision (store/db.ts)
  intentionA: text('intention_a'),
  intentionB: text('intention_b'),
  contexteCas: text('contexte_cas'), // APPRENTISSAGE-FIN-1215 (0088) : contexte du cas en codes, core/consignes-equipe.ts contexteDeCas
  numeroRetenu: text('numero_retenu'),
  prenomPresent: boolean('prenom_present').notNull(), // le prénom lui-même ne va jamais en base (lu en direct à l'affichage)
  variante: text('variante'),
  etape: text('etape').notNull(), // dernière étape de la chaîne du routeur atteinte (Diagnostic.etape)
  signaux: text('signaux').array().notNull().default(sql`'{}'::text[]`),
  familles: text('familles').array().notNull().default(sql`'{}'::text[]`),
  identiteConfirmee: boolean('identite_confirmee'),
  sansClassifieur: boolean('sans_classifieur').notNull(),
  source: text('source').$type<SourceSimulation>().notNull(),
  // Pièce jointe non demandée (migration 0034, core/route.ts diagnostic.texteInattendu) : route et motif que le TEXTE du message aurait donnés,
  // `lu` faux quand le texte n'a rien donné de fiable (A et B arrêtés avant la classification). Null pour tout autre fil et pour les lignes d'avant 0034
  // (contrainte `simulations_texte_inattendu` : jamais rempli hors du motif piece_jointe_inattendue). Codes seulement.
  texteInattendu: jsonb('texte_inattendu').$type<TexteInattendu>(),
  // Migration 0040 (lot 3, tranche 1) : ce que le service aurait laissé APRÈS ce rang (EtatSimule, jobs/entree.ts) ; le rang suivant est rejoué dans cet état.
  // Null : ligne d'avant la migration, ou rang > 1 calculé sans état précédent : lu « non mesurable », jamais « seul ». Codes et instants seulement.
  etatSimule: jsonb('etat_simule').$type<EtatSimuleBase>(),
  // La décision du rang a lu un fait modifiable (commande, état Futurlog) et le message précède le calcul de plus d'un jour : le fait n'est pas daté,
  // le rang ne compte jamais « seul » (arbitrage 8 de docs/plan-autonomie-90.md). Null : ligne d'avant la migration, lue comme non datée.
  faitsNonDates: boolean('faits_non_dates'),
  // Migration 0063 (lot suites, 2026-11-23) : lecture de la suite par le routeur (Diagnostic.suite) : type, source (règle ou IA), issue. Codes seulement ;
  // null au rang 1, pour une ligne d'avant 0063 ou l'étape coupée (contrainte `simulations_suite` : les trois ensemble, rang > 1).
  suiteType: text('suite_type'),
  suiteSource: text('suite_source'),
  suiteIssue: text('suite_issue'),
  // Migration 0068 (lot R3, rejeu par fil entier) : codes des faits masqués « à la date » du message lus par cette décision (core/faits-a-la-date.ts ; vide :
  // aucun ; null : ligne d'avant 0068, lue comme masquée par le comparateur) et exclusion dure lue sur une exception (core/exclusions-dures.ts, en ombre ;
  // null : aucune). Codes seulement. Un rouge qui a lu un fait masqué n'est jamais rouge (core/comparateur-etape.ts).
  faitsMasques: text('faits_masques').array(),
  exclusionDure: text('exclusion_dure'),
  // Migration 0075 (REJEU-AUTOCORRECTION-1126) : faits de rédaction (core/redaction.ts faitsDisponibles) de l'entrée à la date de l'étape, en codes ; les
  // faits d'état de commande en sont retirés quand un fait a été masqué ou n'est pas daté (jobs/ombre-humain.ts faitsRedactionDates). Lus par la
  // correction du rejeu (scripts/correction-rejeu.ts) pour étayer un état. Null : ligne d'avant la migration ou étape sans reprise.
  faitsRedaction: text('faits_redaction').array(),
  calculeLe: instant('calcule_le').notNull().defaultNow(),
}, (t) => [
  check('simulations_texte_inattendu', sql`${t.texteInattendu} is null or coalesce(${t.motif} = 'piece_jointe_inattendue' and jsonb_typeof(${t.texteInattendu}) = 'object' and jsonb_typeof(${t.texteInattendu}->'lu') = 'boolean' and (${t.texteInattendu} - array['route', 'motif', 'lu']) = '{}'::jsonb and ${t.texteInattendu}->>'route' in (${liste(ROUTES)}) and ${t.texteInattendu}->>'motif' ~ '^[A-Za-z0-9_.:-]{1,200}$', false)`),
  check('simulations_etat_simule', sql`${t.etatSimule} is null or coalesce(jsonb_typeof(${t.etatSimule}) = 'object' and (${t.etatSimule} - array['modeleDejaEnvoye', 'messagesSortants', 'envois', 'ticketF1', 'conversation', 'tickets', 'gestes']) = '{}'::jsonb and jsonb_typeof(${t.etatSimule}->'envois') = 'array' and jsonb_array_length(${t.etatSimule}->'envois') <= 20 and jsonb_typeof(${t.etatSimule}->'messagesSortants') = 'number' and (${t.etatSimule}->>'modeleDejaEnvoye' is null or ${t.etatSimule}->>'modeleDejaEnvoye' ~ '^(T[0-9]{1,3}|A[0-9]{1,6}|BASE)$') and (${t.etatSimule}->>'ticketF1' is null or ${t.etatSimule}->>'ticketF1' = 'confirme') and (${t.etatSimule}->'conversation' is null or jsonb_typeof(${t.etatSimule}->'conversation') = 'object') and (${t.etatSimule}->'tickets' is null or (jsonb_typeof(${t.etatSimule}->'tickets') = 'array' and jsonb_array_length(${t.etatSimule}->'tickets') <= 20)) and (${t.etatSimule}->'gestes' is null or (jsonb_typeof(${t.etatSimule}->'gestes') = 'array' and jsonb_array_length(${t.etatSimule}->'gestes') <= 20)), false)`),
  check('simulations_route', sql`${t.route} in (${liste(ROUTES)})`),
  check('simulations_route_aujourdhui', sql`${t.routeAujourdhui} in (${liste(ROUTES)})`),
  check('simulations_source', sql`${t.source} in (${liste(SOURCES_SIMULATION)})`),
  check('simulations_rang', sql`${t.rang} between 1 and ${sql.raw(String(RANG_MAX))}`),
  check('simulations_rangs_du_fil', sql`${t.rangsDuFil} between ${t.rang} and ${sql.raw(String(RANG_MAX))}`),
  check('simulations_contexte', sql`${t.contexteEquipeRetire} = (${t.rang} > 1)`),
  check('simulations_reponse_courte', sql`char_length(${t.reponseEquipeGmailId}) <= 100`),
  check('simulations_suite', sql`coalesce((${t.suiteType} is null and ${t.suiteSource} is null and ${t.suiteIssue} is null) or (${t.suiteType} in (${liste(TYPES_SUITE_BASE)}) and ${t.suiteSource} in (${liste(SOURCES_SUITE_BASE)}) and ${t.suiteIssue} in (${liste(ISSUES_SUITE_BASE)}) and ${t.rang} > 1), false)`),
  check('simulations_faits_masques', sql`${t.faitsMasques} is null or (cardinality(${t.faitsMasques}) <= 8 and ${t.faitsMasques} <@ array[${liste(CODES_MASQUE_BASE)}]::text[])`),
  check('simulations_faits_redaction', sql`${t.faitsRedaction} is null or (cardinality(${t.faitsRedaction}) <= 7 and ${t.faitsRedaction} <@ array[${liste(FAITS_REDACTION_BASE)}]::text[])`),
  check('simulations_exclusion_dure', sql`${t.exclusionDure} is null or (${t.exclusionDure} in (${liste(EXCLUSIONS_DURES_BASE)}) and ${t.route} = 'exception')`),
  check('simulations_codes', sql`char_length(${t.motif}) <= 200 and char_length(${t.regle}) <= 200 and char_length(${t.etape}) <= 200`),
  check('simulations_faits', sql`cardinality(${t.signaux}) <= 20 and cardinality(${t.familles}) <= 20 and array_to_string(${t.signaux} || ${t.familles}, ',') ~ '^[A-Za-z0-9_:.,-]*$'`),
  uniqueIndex('simulations_fil_rang_version').on(t.filId, t.rang, t.versionOmbre),
  index('simulations_decision').on(t.decisionId),
  index('simulations_message').on(t.messageGmail),
]);

// --- Avis de l'équipe ---

export const avisSimulations = pgTable('avis_simulations', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  decisionId: integer('decision_id').references(() => decisions.id), // cible : une décision réelle du passage...
  simulationId: integer('simulation_id').references(() => simulations.id), // ... ou une simulation, jamais les deux
  auteur: text('auteur').notNull(), // adresse du membre connecté (jamais une cliente)
  verdict: text('verdict').$type<VerdictAvis>().notNull(),
  attendu: text('attendu').$type<Attendu>(), // « À corriger » : ce qu'il aurait fallu faire (obligatoire) ; « C'est juste » : rien
  note: text('note'),
  creeLe: instant('cree_le').notNull().defaultNow(),
  modifieLe: instant('modifie_le').notNull().defaultNow(),
}, (t) => [
  check('avis_cible', sql`(${t.decisionId} is null) <> (${t.simulationId} is null)`),
  check('avis_verdict', sql`${t.verdict} in (${liste(VERDICTS_AVIS)})`),
  check('avis_attendu', sql`(${t.verdict} = 'juste' and ${t.attendu} is null and ${t.note} is null) or (${t.verdict} = 'a_corriger' and ${t.attendu} is not null and ${t.attendu} in (${liste(ATTENDUS)}))`),
  check('avis_note', sql`${t.note} is null or (char_length(btrim(${t.note})) between 1 and ${sql.raw(String(NOTE_MAX))} and normalize(${t.note}, NFKC) !~* ${sql.raw(`'${MOTIF_NOTE_INTERDIT}'`)})`),
  check('avis_auteur', sql`char_length(${t.auteur}) between 3 and 200`),
  uniqueIndex('avis_decision_auteur').on(t.decisionId, t.auteur).where(sql`${t.decisionId} is not null`),
  uniqueIndex('avis_simulation_auteur').on(t.simulationId, t.auteur).where(sql`${t.simulationId} is not null`),
]);

// --- Correction et exemple de l'équipe (lot S2 du Suivi du service, migration 0069) ---
// « À corriger » écrit une consigne : ce que la personne aurait fait à la place (texte libre court, mêmes refus que la note) et la proposition FERMÉE qui
// en découle, calculée en code (store/revue-simulations.ts propositionDeCorrection) : préférer un code du catalogue ici, ne plus proposer le code du service
// ici, ou laisser la demande à l'équipe. Aucune colonne pour ouvrir un envoi, changer une position d'action, lever un plafond d'argent ou toucher une
// exclusion dure : une étape mise de côté par sécurité (motifs fermés MOTIF_SECURITE) ne produit AUCUNE proposition (`garde = 'securite'`, état `gardee`).
// États de ce lot : `rejeu_prevu` (proposée, n'agit pas tant que le rejeu ne l'a pas prouvée sans régression : lot suivant, qui élargira la liste),
// `gardee`, `retiree` (la même personne a ensuite dit « C'est juste »). L'application ne peut écrire aucun autre état (contrainte `consignes_etat`).
// « C'est juste » écrit un cas de référence : les codes de la sortie validée (route, réponse, actions), jamais un texte ; désactivé si la même personne
// passe ensuite à « À corriger ». Ni le routeur, ni un envoi, ni le moteur ne lisent ces tables (garde de source, store/consignes-isolement.test.ts).
export const TEXTE_CONSIGNE_MAX = 1000;
export const SENS_CONSIGNE = ['preferer', 'exclure', 'laisser'] as const;
export type SensConsigne = (typeof SENS_CONSIGNE)[number];
export const GARDES_CONSIGNE = ['aucune', 'securite'] as const;
export type GardeConsigne = (typeof GARDES_CONSIGNE)[number];
export const ETATS_CONSIGNE = ['rejeu_prevu', 'gardee', 'retiree'] as const;
export type EtatConsigne = (typeof ETATS_CONSIGNE)[number];
// Code visé par une proposition : une réponse type ou une réclamation du catalogue (préférer : liste fermée ATTENDUS, vérifiée en code), ou le code
// que le service avait choisi (ne plus proposer : aussi un modèle appris A<n> ou la réponse tirée de la base). Forme seulement en contrainte.
export const FORMAT_CODE_CONSIGNE = '^(T[1-9][0-9]{0,2}|F[1-9]|A[1-9][0-9]{0,8}|BASE)$';

export const consignes = pgTable('consignes', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  decisionId: integer('decision_id').references(() => decisions.id),
  simulationId: integer('simulation_id').references(() => simulations.id),
  auteur: text('auteur').notNull(), // adresse du membre connecté, relue de la session
  attendu: text('attendu').$type<Attendu>().notNull(), // ce qu'il aurait fallu faire (liste fermée de l'avis)
  // « Ce que vous auriez fait à la place », facultatif. Colonne « consigne » : aucune colonne de migration ne s'appelle « texte » (store/db.test.ts).
  texte: text('consigne'),
  sens: text('sens').$type<SensConsigne>(),
  code: text('code'),
  garde: text('garde').$type<GardeConsigne>().notNull(),
  etat: text('etat').$type<EtatConsigne>().notNull(),
  creeLe: instant('cree_le').notNull().defaultNow(),
  modifieLe: instant('modifie_le').notNull().defaultNow(),
}, (t) => [
  check('consignes_cible', sql`(${t.decisionId} is null) <> (${t.simulationId} is null)`),
  check('consignes_auteur', sql`char_length(${t.auteur}) between 3 and 200`),
  check('consignes_attendu', sql`${t.attendu} in (${liste(ATTENDUS)})`),
  check('consignes_texte', sql`${t.texte} is null or (char_length(btrim(${t.texte})) between 1 and ${sql.raw(String(TEXTE_CONSIGNE_MAX))} and normalize(${t.texte}, NFKC) !~* ${sql.raw(`'${MOTIF_NOTE_INTERDIT}'`)})`),
  check('consignes_etat', sql`${t.etat} in (${liste(ETATS_CONSIGNE)}) and ${t.garde} in (${liste(GARDES_CONSIGNE)})`),
  // coalesce(…, false) : sans lui, un sens ou un code nul rend le calcul NULL et la contrainte passerait (« préférer » sans code).
  check('consignes_proposition', sql`coalesce((${t.garde} = 'securite' and ${t.sens} is null and ${t.code} is null and ${t.etat} in ('gardee', 'retiree')) or (${t.garde} = 'aucune' and ${t.etat} in ('rejeu_prevu', 'retiree') and ((${t.sens} = 'laisser' and ${t.code} is null) or (${t.sens} in ('preferer', 'exclure') and ${t.code} ~ ${sql.raw(`'${FORMAT_CODE_CONSIGNE}'`)}))), false)`),
  uniqueIndex('consignes_decision_auteur').on(t.decisionId, t.auteur).where(sql`${t.decisionId} is not null`),
  uniqueIndex('consignes_simulation_auteur').on(t.simulationId, t.auteur).where(sql`${t.simulationId} is not null`),
]);

export const casReference = pgTable('cas_reference', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  decisionId: integer('decision_id').references(() => decisions.id),
  simulationId: integer('simulation_id').references(() => simulations.id),
  auteur: text('auteur').notNull(),
  route: text('route').notNull(), // codes de la sortie validée, relus de la cible au moment de l'avis
  code: text('code'),
  actions: text('actions').array().notNull(),
  actif: boolean('actif').notNull().default(true),
  creeLe: instant('cree_le').notNull().defaultNow(),
  modifieLe: instant('modifie_le').notNull().defaultNow(),
}, (t) => [
  check('cas_reference_cible', sql`(${t.decisionId} is null) <> (${t.simulationId} is null)`),
  check('cas_reference_auteur', sql`char_length(${t.auteur}) between 3 and 200`),
  check('cas_reference_codes', sql`${t.route} ~ '^[a-z0-9_]{1,40}$' and (${t.code} is null or ${t.code} ~ '^[A-Z]{1,4}[0-9]{0,9}$') and cardinality(${t.actions}) <= 10 and array_to_string(${t.actions}, ',') ~ '^[A-Za-z0-9_,]*$'`),
  uniqueIndex('cas_reference_decision_auteur').on(t.decisionId, t.auteur).where(sql`${t.decisionId} is not null`),
  uniqueIndex('cas_reference_simulation_auteur').on(t.simulationId, t.auteur).where(sql`${t.simulationId} is not null`),
]);

// --- Concordance selon le juge (scripts/juge-concordance.ts --ecrire) ---

// Copies des listes fermées de core/juge-concordance.ts (l'application lit ce schéma et n'embarque pas le SDK Anthropic) ; un test vérifie l'égalité.
export const PROCESSUS_EQUIPE_BASE = [
  'suivi_info', 'enquete_transporteur', 'livre_non_recu_procedure', 'retour_retractation', 'justificatifs_produit', 'renvoi_remplacement',
  'remboursement', 'annulation', 'modification_commande', 'point_relais', 'facture', 'demande_precision', 'information_produit', 'redirection',
  'autre', 'indeterminable',
] as const;
export const INTENTIONS_TRAITEES_BASE = [...INTENTIONS, 'indeterminable'] as const;
export const CONFIANCES_BASE = ['haute', 'moyenne', 'basse'] as const;
export const VERDICTS_JUGE_BASE = [
  'non_comparable_sans_classifieur', 'non_comparable_intention', 'non_comparable_juge', 'non_comparable_route', 'meme_intention',
  'intention_differente', 'meme_processus', 'processus_different',
] as const;
// Nature de l'écart, calculée EN CODE (store/ecarts.ts) entre ce que l'équipe a fait selon le juge et ce que le service aurait fait.
export const ECARTS = [
  'concordant', 'autre_reponse', 'ticket_manquant', 'ticket_en_trop', 'laisse_mais_automatisable', 'rien_mais_equipe_a_repondu', 'non_comparable',
] as const;
export type Ecart = (typeof ECARTS)[number];

// Juge v2 (H12 e, lot J0, migration 0057) : copies des listes de core/juge-concordance.ts (gestes, thèmes) et de store/gravite.ts (classes, gravités,
// causes) ; l'application lit ce schéma et n'embarque pas le SDK, un test vérifie l'égalité (store/revue-simulations.test.ts).
export const GESTES_EQUIPE_BASE = ['ticket_transporteur', 'remboursement_fait', 'remboursement_annonce', 'annulation', 'modification_adresse', 'renvoi', 'geste_commercial', 'facture'] as const;
export const THEMES_BASE = ['livraison_zone', 'delai', 'douane', 'formation', 'usage_produit', 'composition', 'stock', 'prix', 'boutique', 'autre', 'sans_objet'] as const;
export const CLASSES_ISSUE = ['rien', 'laisser', 'attente', 'question', 'information', 'reclamation', 'operation', 'argent'] as const;
export const ISSUES_SERVICE_BASE = [...CLASSES_ISSUE, 'inconnue'] as const;
export const GRAVITES = ['meme_issue', 'issue_compatible', 'divergence_benigne', 'divergence_grave', 'laisse', 'non_comparable'] as const;
export type GraviteJuge = (typeof GRAVITES)[number];
export const CAUSES_GRAVITE = [
  'juge', 'classifieur', 'geste_non_rattache', 'automatisation_manquee', 'laisser_justifie', 'silence_sur_demande', 'accuse_de_plus', 'meme_geste', 'ecriture_en_trop',
  'ecriture_manquante', 'etape_de_plus', 'meme_code', 'reponse_a_cote', 'meme_processus', 'autre_ecriture', 'autre_question', 'equipe_a_demande', 'question_de_plus', 'non_classee',
] as const;
export type CauseGravite = (typeof CAUSES_GRAVITE)[number];
// « Marquée à revoir » se déduit de la cause : aucune colonne.
export const CAUSES_A_REVOIR: readonly CauseGravite[] = ['equipe_a_demande', 'non_classee'];
// Code de la réponse de l'équipe calculé en code (eval/team-label.ts codeDeReponse) : une forme, pas la liste exacte (un modèle ajouté n'exige aucune
// migration, précédent FORMAT_CODE_MODELE_BASE) ; jamais un ticket (F*). L'appartenance au catalogue est testée en code.
export const FORMAT_CODE_EQUIPE = '^(aucun|T[1-9][0-9]{0,2})$';
export const COLONNES_JUGE_V2 = ['code_equipe', 'gestes_equipe', 'substantielle', 'theme', 'issue_equipe', 'issue_service', 'gravite', 'cause_gravite'] as const;

// Un nouveau jugement de la même cible avec la même version du juge remplace la ligne. Processus et intention null : appel du juge en échec.
// Colonnes v2 (0057) : toutes nulles (ligne v1, écrite avant le juge v2) ou toutes posées (contrainte `concordances_v2`).
export const concordances = pgTable('concordances', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  decisionId: integer('decision_id').references(() => decisions.id),
  simulationId: integer('simulation_id').references(() => simulations.id),
  versionJuge: text('version_juge').notNull(), // version du juge (core/juge-concordance.ts versionJugeDe ; lignes v1 : MODELE_JUGE seul)
  processusEquipe: text('processus_equipe'),
  intentionTraitee: text('intention_traitee'),
  confiance: text('confiance'),
  verdictJuge: text('verdict_juge').notNull(),
  ecart: text('ecart').$type<Ecart>().notNull(),
  reponseEquipeLe: instant('reponse_equipe_le'),
  jugeLe: instant('juge_le').notNull().defaultNow(),
  codeEquipe: text('code_equipe'),
  gestesEquipe: text('gestes_equipe').array(),
  substantielle: boolean('substantielle'),
  theme: text('theme'),
  issueEquipe: text('issue_equipe'),
  issueService: text('issue_service'),
  gravite: text('gravite').$type<GraviteJuge>(),
  causeGravite: text('cause_gravite').$type<CauseGravite>(),
}, (t) => [
  check('concordances_code_equipe', sql`${t.codeEquipe} is null or ${t.codeEquipe} ~ ${sql.raw(`'${FORMAT_CODE_EQUIPE}'`)}`),
  check('concordances_gestes', sql`${t.gestesEquipe} is null or (cardinality(${t.gestesEquipe}) <= 8 and ${t.gestesEquipe} <@ array[${liste(GESTES_EQUIPE_BASE)}]::text[])`),
  check('concordances_theme', sql`${t.theme} is null or ${t.theme} in (${liste(THEMES_BASE)})`),
  check('concordances_issues', sql`(${t.issueEquipe} is null or ${t.issueEquipe} in (${liste(CLASSES_ISSUE)})) and (${t.issueService} is null or ${t.issueService} in (${liste(ISSUES_SERVICE_BASE)}))`),
  check('concordances_gravite', sql`(${t.gravite} is null or ${t.gravite} in (${liste(GRAVITES)})) and (${t.causeGravite} is null or ${t.causeGravite} in (${liste(CAUSES_GRAVITE)}))`),
  check('concordances_v2', sql`(${t.codeEquipe} is null) = (${t.gravite} is null) and (${t.gestesEquipe} is null) = (${t.gravite} is null) and (${t.substantielle} is null) = (${t.gravite} is null) and (${t.theme} is null) = (${t.gravite} is null) and (${t.issueEquipe} is null) = (${t.gravite} is null) and (${t.issueService} is null) = (${t.gravite} is null) and (${t.causeGravite} is null) = (${t.gravite} is null)`),
  check('concordances_cible', sql`(${t.decisionId} is null) <> (${t.simulationId} is null)`),
  check('concordances_processus', sql`${t.processusEquipe} is null or ${t.processusEquipe} in (${liste(PROCESSUS_EQUIPE_BASE)})`),
  check('concordances_intention', sql`${t.intentionTraitee} is null or ${t.intentionTraitee} in (${liste(INTENTIONS_TRAITEES_BASE)})`),
  check('concordances_confiance', sql`${t.confiance} is null or ${t.confiance} in (${liste(CONFIANCES_BASE)})`),
  check('concordances_verdict', sql`${t.verdictJuge} in (${liste(VERDICTS_JUGE_BASE)})`),
  check('concordances_ecart', sql`${t.ecart} in (${liste(ECARTS)})`),
  check('concordances_version', sql`char_length(${t.versionJuge}) between 1 and 200`),
  uniqueIndex('concordances_decision_juge').on(t.decisionId, t.versionJuge).where(sql`${t.decisionId} is not null`),
  uniqueIndex('concordances_simulation_juge').on(t.simulationId, t.versionJuge).where(sql`${t.simulationId} is not null`),
]);

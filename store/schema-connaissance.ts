// Base de connaissance (H12 c et d, migration 0050, conception `connaissance.md` §3) : ce que le service sait pour répondre aux questions
// d'information, visible et modifiable par l'équipe (« Ce que le service sait »). Quatre tables :
//  - `connaissance_entrees` : une information (question type, réponse, produit, sources, état), état courant ;
//  - `connaissance_versions` : historique, par ajouts seulement, une ligne par geste dans la même transaction ;
//  - `connaissance_questions` : file des questions sans réponse, reformulées, sans donnée personnelle ni question de santé (jamais écrite) ;
//  - `reponses_base` : chaque tentative de réponse tirée de la base, en ombre (clé de la simulation) ou réelle (dossier).
// Colonnes nommées pour passer la garde des noms (store/db.test.ts) : `question`, `reponse`, `sujet`, `gabarit`, jamais `texte` ni `nom`.
// Aucun texte de cliente : la question de la file est reformulée et contrôlée (core/connaissance-controle.ts) ; le gabarit est bâti sur la base seule.
import { sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { bigint, boolean, check, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import {
  CHEMINS_REPONSE, ETATS_INFORMATION, ETIQUETTES_INFORMATION, ETATS_QUESTION, ISSUES_REPONSE_BASE, JEUX_REPONSE, MOTIFS_VERSION, ORIGINES_INFORMATION, ORIGINES_QUESTION,
} from '../core/connaissance-controle.ts';
import type { EtatInformation, EtatQuestion, EtiquetteInformation, IssueReponseBase, MotifVersion, OrigineInformation, Source } from '../core/connaissance-controle.ts';
import { dossiers } from './schema.ts';

const instant = (nom: string) => timestamp(nom, { withTimezone: true, mode: 'date' });
const liste = (valeurs: readonly string[]) => sql.raw(valeurs.map((v) => `'${v}'`).join(', '));

export const connaissanceQuestions = pgTable('connaissance_questions', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  question: text('question').notNull(),
  empreinte: text('empreinte').notNull(),
  produitId: bigint('produit_id', { mode: 'number' }),
  origine: text('origine').notNull(),
  etat: text('etat').$type<EtatQuestion>().notNull().default('a_chercher'),
  essais: integer('essais').notNull().default(0),
  derniereIssue: text('derniere_issue'),
  creeLe: instant('cree_le').notNull().defaultNow(),
  chercheeLe: instant('cherchee_le'),
  entreeId: integer('entree_id').references((): AnyPgColumn => connaissanceEntrees.id),
}, (t) => [
  uniqueIndex('connaissance_questions_empreinte').on(t.empreinte),
  index('connaissance_questions_etat').on(t.etat, t.creeLe),
  check('connaissance_questions_question', sql`char_length(${t.question}) between 1 and 200 and ${t.question} !~ '(@|https?:|www\\.|[0-9]{5})'`),
  check('connaissance_questions_empreinte', sql`${t.empreinte} ~ '^[0-9a-f]{64}$'`),
  check('connaissance_questions_origine', sql`${t.origine} in (${liste(ORIGINES_QUESTION)})`),
  check('connaissance_questions_etat', sql`${t.etat} in (${liste(ETATS_QUESTION)})`),
  check('connaissance_questions_essais', sql`${t.essais} between 0 and 2`),
  check('connaissance_questions_issue', sql`${t.derniereIssue} is null or ${t.derniereIssue} ~ '^[a-z0-9_]{1,40}$'`),
  check('connaissance_questions_trouvee', sql`${t.etat} <> 'trouvee' or ${t.entreeId} is not null`),
]);

export const connaissanceEntrees = pgTable('connaissance_entrees', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  sujet: text('sujet').notNull(),
  produitId: bigint('produit_id', { mode: 'number' }), // id Shopify du produit ; pas de clé étrangère (le catalogue des ventes est réécrit à chaque relevé et reste isolé)
  produitTitre: text('produit_titre'),
  produitEnLigne: boolean('produit_en_ligne').notNull().default(false),
  produitRetireLe: instant('produit_retire_le'), // produit absent d'une lecture complète du catalogue : sort des candidates, rien n'est supprimé
  question: text('question').notNull(),
  reponse: text('reponse').notNull(),
  sources: jsonb('sources').$type<Source[]>().notNull().default(sql`'[]'::jsonb`),
  origine: text('origine').$type<OrigineInformation>().notNull(),
  etat: text('etat').$type<EtatInformation>().notNull().default('proposee'),
  sensible: boolean('sensible').notNull().default(false),
  etiquette: text('etiquette').$type<EtiquetteInformation>(), // choix de l'équipe (ETIQ-FICHE-1218) ; null = lecture automatique (`sensible`)
  cleRecherche: text('cle_recherche').notNull(),
  empreinte: text('empreinte').notNull(),
  empreinteFiche: text('empreinte_fiche'),
  ficheChangeeLe: instant('fiche_changee_le'),
  questionId: integer('question_id').references((): AnyPgColumn => connaissanceQuestions.id),
  version: integer('version').notNull().default(1),
  modifieeParEquipe: boolean('modifiee_par_equipe').notNull().default(false),
  creePar: text('cree_par').notNull(),
  modifiePar: text('modifie_par').notNull(),
  verifieePar: text('verifiee_par'),
  creeLe: instant('cree_le').notNull().defaultNow(),
  modifieLe: instant('modifie_le').notNull().defaultNow(),
  verifieeLe: instant('verifiee_le'),
}, (t) => [
  index('connaissance_entrees_etat').on(t.etat, t.creeLe.desc()),
  index('connaissance_entrees_produit').on(t.produitId),
  index('connaissance_entrees_recherche').using('gin', sql`to_tsvector('french', ${t.cleRecherche})`),
  uniqueIndex('connaissance_entrees_fiche').on(t.produitId).where(sql`${t.origine} = 'fiche_shopify'`),
  check('connaissance_entrees_sujet', sql`char_length(${t.sujet}) between 1 and 120`),
  check('connaissance_entrees_produit_titre', sql`${t.produitTitre} is null or char_length(${t.produitTitre}) between 1 and 300`),
  check('connaissance_entrees_question', sql`char_length(${t.question}) between 1 and 300 and ${t.question} !~ '(@|[0-9]{5})'`),
  check('connaissance_entrees_reponse', sql`char_length(${t.reponse}) between 1 and 2000 and ${t.reponse} !~ '(@|[0-9]{5})'`),
  check('connaissance_entrees_sources', sql`coalesce(jsonb_typeof(${t.sources}) = 'array' and jsonb_array_length(${t.sources}) <= 5, false)`),
  check('connaissance_entrees_origine', sql`${t.origine} in (${liste(ORIGINES_INFORMATION)})`),
  check('connaissance_entrees_etat', sql`${t.etat} in (${liste(ETATS_INFORMATION)})`),
  check('connaissance_entrees_empreintes', sql`${t.empreinte} ~ '^[0-9a-f]{64}$' and (${t.empreinteFiche} is null or ${t.empreinteFiche} ~ '^[0-9a-f]{64}$')`),
  check('connaissance_entrees_fiche', sql`(${t.origine} = 'fiche_shopify' and ${t.produitId} is not null and ${t.empreinteFiche} is not null) or (${t.origine} <> 'fiche_shopify' and ${t.empreinteFiche} is null)`),
  check('connaissance_entrees_version', sql`${t.version} >= 1`),
  check('connaissance_entrees_auteurs', sql`char_length(${t.creePar}) between 1 and 200 and char_length(${t.modifiePar}) between 1 and 200 and coalesce(char_length(${t.verifieePar}), 1) between 1 and 200`),
  // Vérifiée : l'auteur et l'heure vont ensemble (patron modeles_versions_validation) ; une information vérifiée porte les deux.
  check('connaissance_entrees_etiquette', sql`${t.etiquette} is null or ${t.etiquette} in (${liste(ETIQUETTES_INFORMATION)})`),
  check('connaissance_entrees_verification', sql`(${t.verifieePar} is null) = (${t.verifieeLe} is null) and (${t.etat} <> 'verifiee' or ${t.verifieePar} is not null)`),
]);

export const connaissanceVersions = pgTable('connaissance_versions', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  entreeId: integer('entree_id').notNull().references(() => connaissanceEntrees.id),
  version: integer('version').notNull(),
  question: text('question').notNull(),
  reponse: text('reponse').notNull(),
  sources: jsonb('sources').$type<Source[]>().notNull(),
  etat: text('etat').$type<EtatInformation>().notNull(),
  auteur: text('auteur').notNull(),
  le: instant('le').notNull().defaultNow(),
  motif: text('motif').$type<MotifVersion>().notNull(),
  etiquette: text('etiquette').$type<EtiquetteInformation>(),
}, (t) => [
  uniqueIndex('connaissance_versions_entree_version').on(t.entreeId, t.version),
  check('connaissance_versions_motif', sql`${t.motif} in (${liste(MOTIFS_VERSION)})`),
  check('connaissance_versions_etiquette', sql`${t.etiquette} is null or ${t.etiquette} in (${liste(ETIQUETTES_INFORMATION)})`),
  check('connaissance_versions_etat', sql`${t.etat} in (${liste(ETATS_INFORMATION)})`),
  check('connaissance_versions_auteur', sql`char_length(${t.auteur}) between 1 and 200`),
  check('connaissance_versions_contenu', sql`char_length(${t.question}) between 1 and 300 and char_length(${t.reponse}) between 1 and 2000 and ${t.question} !~ '(@|[0-9]{5})' and ${t.reponse} !~ '(@|[0-9]{5})'`),
]);

export const reponsesBase = pgTable('reponses_base', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  dossierId: integer('dossier_id').references(() => dossiers.id),
  filId: text('fil_id'),
  rang: integer('rang'),
  versionOmbre: text('version_ombre'),
  simulee: boolean('simulee').notNull(),
  chemin: text('chemin').notNull(),
  jeu: text('jeu').notNull(),
  issue: text('issue').$type<IssueReponseBase>().notNull(),
  gabarit: text('gabarit'),
  entrees: integer('entrees').array(),
  empreinteEntrees: text('empreinte_entrees'),
  questionId: integer('question_id').references(() => connaissanceQuestions.id),
  version: text('version').notNull(),
  regles: text('regles').array().notNull().default(sql`'{}'::text[]`),
  creeLe: instant('cree_le').notNull().defaultNow(),
}, (t) => [
  uniqueIndex('reponses_base_simulation').on(t.filId, t.rang, t.versionOmbre).where(sql`${t.simulee}`),
  index('reponses_base_dossier').on(t.dossierId).where(sql`not ${t.simulee}`),
  index('reponses_base_question').on(t.questionId),
  check('reponses_base_simulee', sql`${t.simulee} = (${t.filId} is not null and ${t.rang} is not null and ${t.versionOmbre} is not null) and (${t.simulee} or ${t.dossierId} is not null)`),
  check('reponses_base_chemin', sql`${t.chemin} in (${liste(CHEMINS_REPONSE)}) and (${t.chemin} = 'ombre') = ${t.simulee}`),
  check('reponses_base_jeu', sql`${t.jeu} in (${liste(JEUX_REPONSE)})`),
  check('reponses_base_issue', sql`${t.issue} in (${liste(ISSUES_REPONSE_BASE)})`),
  check('reponses_base_gabarit', sql`${t.gabarit} is null or (char_length(${t.gabarit}) between 1 and 1200 and ${t.gabarit} !~ '(@|[0-9]{5})' and ${t.issue} = 'ok')`),
  check('reponses_base_entrees', sql`${t.entrees} is null or cardinality(${t.entrees}) between 1 and 128`), // ENTREES_MAX (0074)
  check('reponses_base_empreinte', sql`${t.empreinteEntrees} is null or ${t.empreinteEntrees} ~ '^[0-9a-f]{64}$'`),
  check('reponses_base_regles', sql`cardinality(${t.regles}) <= 30 and array_to_string(${t.regles}, ',') ~ '^[a-z0-9_,]*$'`),
  check('reponses_base_version', sql`char_length(${t.version}) between 1 and 40`),
]);

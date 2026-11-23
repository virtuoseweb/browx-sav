// Voie C (Simon, 2026-11-23, migration 0062, core/redaction.ts) : deux tables.
//  - `modeles_appris` : un gabarit accepté (contrôles de code et juge passés), devenu modèle que le moteur choisit en ombre (code `A<id>`) ; l'équipe
//    le corrige (nouvelle version, mêmes contrôles) ou le coupe. Aucun texte de cliente : le gabarit est à variables, sans donnée personnelle (filtre
//    du code, puis contrainte SQL : ni arobase, ni lien, ni cinq chiffres de suite, ni accolade hors {prenom} et {commande}).
//  - `redactions` : chaque tentative de rédaction en ombre (clé de la simulation : fil, rang, version de l'ombre), issue, règles et verdict du juge en codes ;
//    le gabarit n'est gardé que si tout est passé. Purge à 90 jours des lignes qui n'ont fait naître aucun modèle (jobs/nettoyer.ts).
// Colonnes nommées pour passer la garde des noms (store/db.test.ts) : `gabarit`, jamais `texte` ni `nom`.
import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { ACTES, ETATS_APPRIS, ISSUES_REDACTION, SOCLES, VERDICTS_JUGE } from '../core/redaction.ts';
import type { Acte, EtatAppris, IssueRedaction, Socle, VerdictJuge } from '../core/redaction.ts';
import { passages } from './schema.ts';

const instant = (nom: string) => timestamp(nom, { withTimezone: true, mode: 'date' });
const liste = (valeurs: readonly string[]) => sql.raw(valeurs.map((v) => `'${v}'`).join(', '));
// Gabarit sans donnée personnelle, vérifié par la base elle-même (seconde barrière après core/redaction.ts controlerRedaction).
const gabaritSur = (c: unknown) =>
  sql`char_length(${c}) between 1 and 1200 and ${c} !~ '(@|[0-9]{5}|https?:|www\\.)' and regexp_replace(${c}, '\\{(prenom|commande)\\}', '', 'g') !~ '[{}]' and ${c} like 'Bonjour {prenom},%'`;

export const modelesAppris = pgTable('modeles_appris', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  etat: text('etat').$type<EtatAppris>().notNull().default('actif'),
  intention: text('intention').notNull(),
  acte: text('acte').$type<Acte>().notNull(),
  socle: text('socle').$type<Socle>().notNull(),
  gabarit: text('gabarit').notNull(),
  empreinte: text('empreinte').notNull(),
  version: integer('version').notNull().default(1),
  occurrences: integer('occurrences').notNull().default(1),
  reemplois: integer('reemplois').notNull().default(0),
  creeLe: instant('cree_le').notNull().defaultNow(),
  modifieLe: instant('modifie_le').notNull().defaultNow(),
  modifiePar: text('modifie_par'),
}, (t) => [
  index('modeles_appris_intention').on(t.intention, t.etat),
  check('modeles_appris_etat', sql`${t.etat} in (${liste(ETATS_APPRIS)})`),
  check('modeles_appris_acte', sql`${t.acte} in (${liste(ACTES)})`),
  check('modeles_appris_socle', sql`${t.socle} in (${liste(SOCLES)})`),
  check('modeles_appris_intention', sql`${t.intention} ~ '^[a-z_]{1,40}$'`),
  check('modeles_appris_gabarit', gabaritSur(t.gabarit)),
  check('modeles_appris_empreinte', sql`${t.empreinte} ~ '^[0-9a-f]{64}$'`),
  check('modeles_appris_compteurs', sql`${t.version} >= 1 and ${t.occurrences} >= 1 and ${t.reemplois} >= 0`),
  check('modeles_appris_auteur', sql`${t.modifiePar} is null or (char_length(${t.modifiePar}) <= 200 and ${t.modifiePar} ~ '^[^[:space:]@]+@[^[:space:]@]+$')`),
]);

export const redactions = pgTable('redactions', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  filId: text('fil_id').notNull(),
  rang: integer('rang').notNull(),
  versionOmbre: text('version_ombre').notNull(),
  passageId: integer('passage_id').references(() => passages.id),
  intention: text('intention').notNull(),
  issue: text('issue').$type<IssueRedaction>().notNull(),
  regles: text('regles').array().notNull().default(sql`'{}'::text[]`),
  acte: text('acte').$type<Acte>(),
  faitsCites: text('faits_cites').array().notNull().default(sql`'{}'::text[]`),
  gabarit: text('gabarit'),
  juge: text('juge').$type<VerdictJuge>(),
  jugeCodes: text('juge_codes').array().notNull().default(sql`'{}'::text[]`),
  modeleApprisId: integer('modele_appris_id').references(() => modelesAppris.id),
  naissance: text('naissance'),
  version: text('version').notNull(),
  creeLe: instant('cree_le').notNull().defaultNow(),
}, (t) => [
  uniqueIndex('redactions_simulation').on(t.filId, t.rang, t.versionOmbre),
  index('redactions_modele').on(t.modeleApprisId),
  check('redactions_issue', sql`${t.issue} in (${liste(ISSUES_REDACTION)})`),
  check('redactions_acte', sql`${t.acte} is null or ${t.acte} in (${liste(ACTES)})`),
  check('redactions_juge', sql`${t.juge} is null or ${t.juge} in (${liste(VERDICTS_JUGE)})`),
  check('redactions_gabarit', sql`${t.gabarit} is null or (${t.issue} = 'ok' and ${gabaritSur(t.gabarit)})`),
  check('redactions_codes', sql`cardinality(${t.regles}) <= 30 and array_to_string(${t.regles}, ',') ~ '^[a-z0-9_,]*$' and cardinality(${t.faitsCites}) <= 6 and array_to_string(${t.faitsCites}, ',') ~ '^[a-z0-9_,]*$' and cardinality(${t.jugeCodes}) <= 6 and array_to_string(${t.jugeCodes}, ',') ~ '^[a-z0-9_,]*$'`),
  check('redactions_naissance', sql`${t.naissance} is null or ${t.naissance} ~ '^[a-z_]{1,30}$'`),
  check('redactions_intention', sql`${t.intention} ~ '^[a-z_]{1,40}$'`),
  check('redactions_cle', sql`char_length(${t.filId}) between 1 and 200 and ${t.rang} >= 1 and char_length(${t.versionOmbre}) between 1 and 200 and char_length(${t.version}) between 1 and 40`),
]);

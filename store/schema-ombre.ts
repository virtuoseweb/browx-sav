// Route d'ombre « première lecture » (migration 0023, docs/architecture.md « Route d'ombre fil_humain ») : pour un fil dont la PREMIÈRE décision
// réelle est exception/fil_humain (R11 a), la route que le routeur aurait prise si le fil s'arrêtait avant la réponse de l'équipe. Une ligne par
// décision réelle, écrite une fois (jobs/ombre-humain.ts). Fichier à part de store/schema.ts : celui-ci entre dans la version du routeur (store/db.ts
// l'importe), cette table n'y entre pas. Lue seulement par store/ombre-humain.ts et scripts/mesure-ombre.ts ; l'application n'en lit que par les deux sorties de store/ombre-humain.ts
// (affichage de ce que le routeur aurait fait), jamais le disjoncteur, le canvas ni jobs/actions.ts. Codes et identifiants seulement : aucun texte client, aucun nom, aucune adresse.
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { ROUTES } from '../core/route/types.ts';
import type { CodeMessage, Route } from '../core/route/types.ts';
import { decisions, fils, passages } from './schema.ts';

// Mêmes aides que store/schema.ts (non exportées là-bas, et ce fichier ne le modifie pas).
const instant = (nom: string) => timestamp(nom, { withTimezone: true, mode: 'date' });
const liste = (valeurs: readonly string[]) => sql.raw(valeurs.map((v) => `'${v}'`).join(', '));

// `chaine` : calculée par le pas du workflow après le passage ; `rattrapage` : script manuel borné (--rattrapage), jamais lancé par le cron.
export const SOURCES_OMBRE = ['chaine', 'rattrapage'] as const;
export type SourceOmbre = (typeof SOURCES_OMBRE)[number];

export const routesOmbre = pgTable('routes_ombre', {
  decisionId: integer('decision_id').primaryKey().references(() => decisions.id), // la décision réelle exception/fil_humain
  filId: text('fil_id').notNull().references(() => fils.id),
  messageGmail: text('message_gmail').notNull(), // message décidé par l'ombre (identifiant Gmail, jamais un texte)
  memeMessage: boolean('meme_message').notNull(), // faux : la cliente a réécrit après la réponse de l'équipe, à exclure de la mesure
  versionDecision: text('version_decision').notNull(), // version_routeur de la décision réelle
  versionOmbre: text('version_ombre').notNull(), // versionDuRouteur du calcul, sans suffixe
  passageId: integer('passage_id').notNull().references(() => passages.id), // passage « rejeu » de l'ombre
  route: text('route').$type<Route>().notNull(),
  routeAujourdhui: text('route_aujourdhui').$type<Route>().notNull(),
  codeMessage: text('code_message').$type<CodeMessage>(),
  motif: text('motif').notNull(),
  regle: text('regle').notNull(),
  flux: text('flux'), // fluxDeDecision (store/db.ts)
  intentionA: text('intention_a'),
  intentionB: text('intention_b'),
  tokensEntree: integer('tokens_entree'),
  tokensSortie: integer('tokens_sortie'),
  sansClassifieur: boolean('sans_classifieur').notNull(), // aucun appel de classifieur pour ce calcul
  reponseEquipeGmailId: text('reponse_equipe_gmail_id'), // premier message de l'équipe après la demande (revue humaine), jamais son texte
  reponseEquipeLe: instant('reponse_equipe_le'),
  source: text('source').$type<SourceOmbre>().notNull(),
  calculeLe: instant('calcule_le').notNull().defaultNow(),
}, (t) => [
  check('routes_ombre_route', sql`${t.route} in (${liste(ROUTES)})`),
  check('routes_ombre_route_aujourdhui', sql`${t.routeAujourdhui} in (${liste(ROUTES)})`),
  check('routes_ombre_source', sql`${t.source} in (${liste(SOURCES_OMBRE)})`),
  check('routes_ombre_reponse_courte', sql`char_length(${t.reponseEquipeGmailId}) <= 100`),
  index('routes_ombre_calcule_le').on(t.calculeLe),
]);

// Tentatives par décision cible (jobs/ombre-humain.ts) : incrémentées à chaque exécution qui la retient, avant le calcul. Une cible sans issue
// (fil illisible, classification reportée, plantage) cède sa place aux cibles jamais tentées et sort des cibles à ESSAIS_OMBRE_MAX ; elle reste
// comptée comme abandonnée par scripts/mesure-ombre.ts. Aucune autre table n'est touchée.
export const essaisOmbre = pgTable('essais_ombre', {
  decisionId: integer('decision_id').primaryKey().references(() => decisions.id),
  essais: integer('essais').notNull(),
  derniereTentative: instant('derniere_tentative').notNull().defaultNow(),
}, (t) => [check('essais_ombre_positifs', sql`${t.essais} > 0`)]);

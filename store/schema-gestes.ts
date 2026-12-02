// Fiches de geste de H12 b (annulation, modification d'adresse, renvoi ; migration 0052, conception `h12/ecritures.md` §7). Listes fermées relues de
// core/gestes.ts (store/gestes.test.ts compare chaque CHECK de la migration à ces constantes). Aucune colonne d'adresse, de nom ni de texte : l'adresse
// n'est gardée que par son empreinte HMAC, `detail` est un code court, `motif_refus` est écrit par l'équipe et n'entre dans aucun journal.
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, pgTable, text, timestamp, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { CONSTATS_GESTE, ETAPES_GESTE, ETATS_GESTE, ETATS_OUVERTS_GESTE, MESURES_GESTE, MOTIFS_ATTENTE, POSITIONS_FICHE, REPONSES_VUES, TYPES_GESTE, VOIES_GESTE } from '../core/gestes.ts';
import type { LigneRenvoi } from '../core/gestes.ts';
import { decisions, dossiers, fils, tickets } from './schema.ts';

const instant = (nom: string) => timestamp(nom, { withTimezone: true, mode: 'date' });
const liste = (valeurs: readonly string[]) => sql.raw(valeurs.map((v) => `'${v}'`).join(', '));
// Une personne a confirmé, ou la position automatique a lancé le geste.
const confirmeOuAuto = (t: { position: unknown; confirmePar: unknown; confirmeLe: unknown }) =>
  sql`(${t.position} = 'auto' or (${t.confirmePar} is not null and ${t.confirmeLe} is not null))`;

export const gestes = pgTable('gestes', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  dossierId: integer('dossier_id').notNull().references(() => dossiers.id),
  decisionId: integer('decision_id').notNull().references(() => decisions.id), // décision qui a préparé (ou du ticket F2 pour un renvoi)
  filId: text('fil_id').notNull().references(() => fils.id),
  messageGmail: text('message_gmail').notNull(), // message de la cliente auquel répondre (identifiant Gmail)
  commande: text('commande').notNull(),
  type: text('type').notNull(),
  simule: boolean('simule').notNull(),
  voie: text('voie').notNull(),
  etat: text('etat').notNull().default('a_confirmer'),
  etape: text('etape'), // prochaine étape d'exécution (core/gestes.ts ETAPES_GESTE)
  lignes: jsonb('lignes').$type<LigneRenvoi[]>(), // renvoi : [{ sku, quantite }], jamais un nom ni une adresse
  empreinteAdresse: text('empreinte_adresse'), // adresse : HMAC de l'adresse Shopify à la préparation
  paysGarde: text('pays_garde'), // adresse : pays de livraison lu à la préparation (code ISO à deux lettres, jamais une adresse)
  position: text('position').notNull(), // position du réglage à la préparation : ombre, confirme, auto
  confirmePar: text('confirme_par'),
  confirmeLe: instant('confirme_le'),
  refusePar: text('refuse_par'),
  refuseLe: instant('refuse_le'),
  motifRefus: text('motif_refus'),
  sansObjetPar: text('sans_objet_par'),
  sansObjetLe: instant('sans_objet_le'),
  constat: text('constat'),
  constatPar: text('constat_par'),
  constatLe: instant('constat_le'),
  ticketId: integer('ticket_id').references(() => tickets.id),
  commandeRenvoi: text('commande_renvoi'),
  detail: text('detail'), // code court (^[a-z0-9_]{1,60}$), jamais un texte de Shopify ou de Futurlog
  mesure: text('mesure'),
  // Migration 0053 (H13, C6) : réponse montrée en entier sur la fiche puis cliquée (« texte vu ») : code, heure et auteur, ensemble ou nuls ; jamais
  // déduite d'un constat. `motif_attente` : pourquoi une fiche automatique attend un clic (code court).
  reponseVueCode: text('reponse_vue_code'),
  reponseVueLe: instant('reponse_vue_le'),
  reponseVuePar: text('reponse_vue_par'),
  motifAttente: text('motif_attente'),
  // Migration 0054 (H13, fin) : valeur du renvoi relue juste avant l'appel (centimes, prix d'origine en EUR) ; personne qui a dit « Futurlog reconnaît
  // l'erreur » (ou « confirme la perte »), exigée pour un renvoi réel.
  valeurCentimes: integer('valeur_centimes'),
  preparePar: text('prepare_par'),
  prepareLe: instant('prepare_le'),
  mesureLe: instant('mesure_le'),
  creeLe: instant('cree_le').notNull().defaultNow(),
  faitLe: instant('fait_le'),
}, (t) => [
  unique('gestes_commande_type').on(t.commande, t.type, t.simule),
  uniqueIndex('gestes_ouvert_commande').on(t.commande, t.simule).where(sql`${t.etat} in (${liste(ETATS_OUVERTS_GESTE)})`),
  uniqueIndex('gestes_ouvert_dossier').on(t.dossierId, t.simule).where(sql`${t.etat} in (${liste(ETATS_OUVERTS_GESTE)})`),
  index('gestes_dossier').on(t.dossierId),
  check('gestes_commande', sql`${t.commande} ~ '^#[0-9]{4,7}$'`),
  check('gestes_commande_renvoi', sql`${t.commandeRenvoi} is null or ${t.commandeRenvoi} ~ '^#[0-9]{4,7}$'`),
  check('gestes_message_gmail', sql`char_length(${t.messageGmail}) between 1 and 200`),
  check('gestes_type', sql`${t.type} in (${liste(TYPES_GESTE)})`),
  check('gestes_voie', sql`${t.voie} in (${liste(VOIES_GESTE)})`),
  check('gestes_type_voie', sql`case ${t.type} when 'annulation' then ${t.voie} = 'ticket_f6' when 'adresse' then ${t.voie} = 'ticket_f7' when 'renvoi' then ${t.voie} = 'ordercreate' when 'tva' then ${t.voie} = 'orderupdate' when 'retour' then ${t.voie} = 'ticket_f9' else false end`),
  check('gestes_etat', sql`${t.etat} in (${liste(ETATS_GESTE)})`),
  check('gestes_etape', sql`${t.etape} is null or ${t.etape} in (${liste(ETAPES_GESTE)})`),
  check('gestes_position', sql`${t.position} in (${liste(POSITIONS_FICHE)})`),
  check('gestes_simule', sql`not ${t.simule} or ${t.etat} = 'a_confirmer'`),
  check('gestes_simule_position', sql`${t.simule} = (${t.position} = 'ombre')`),
  check('gestes_constat', sql`${t.constat} is null or ${t.constat} in (${liste(CONSTATS_GESTE)})`),
  check('gestes_mesure', sql`${t.mesure} is null or ${t.mesure} in (${liste(MESURES_GESTE)})`),
  check('gestes_mesure_le', sql`(${t.mesure} is null) = (${t.mesureLe} is null)`),
  check('gestes_lignes', sql`((${t.type} = 'renvoi') = (${t.lignes} is not null)) and (${t.lignes} is null or (jsonb_typeof(${t.lignes}) = 'array' and jsonb_array_length(${t.lignes}) between 1 and 50))`),
  check('gestes_adresse', sql`(${t.type} = 'adresse' or (${t.empreinteAdresse} is null and ${t.paysGarde} is null)) and (${t.empreinteAdresse} is null or ${t.empreinteAdresse} ~ '^[0-9a-f]{64}$') and (${t.paysGarde} is null or ${t.paysGarde} ~ '^[A-Z]{2}$')`),
  check('gestes_detail', sql`${t.detail} is null or ${t.detail} ~ '^[a-z0-9_]{1,60}$'`),
  check('gestes_auteurs', sql`coalesce(char_length(${t.confirmePar}), 1) between 1 and 200 and coalesce(char_length(${t.refusePar}), 1) between 1 and 200
    and coalesce(char_length(${t.sansObjetPar}), 1) between 1 and 200 and coalesce(char_length(${t.constatPar}), 1) between 1 and 200`),
  check('gestes_motif', sql`${t.motifRefus} is null or char_length(${t.motifRefus}) between 3 and 500`),
  check('gestes_reponse_vue', sql`(${t.reponseVueCode} is null) = (${t.reponseVueLe} is null) and (${t.reponseVueLe} is null) = (${t.reponseVuePar} is null)
    and (${t.reponseVueCode} is null or ${t.reponseVueCode} in (${liste(REPONSES_VUES)})) and coalesce(char_length(${t.reponseVuePar}), 1) between 1 and 200`),
  check('gestes_motif_attente', sql`${t.motifAttente} is null or ${t.motifAttente} in (${liste(MOTIFS_ATTENTE)})`),
  check('gestes_valeur', sql`${t.valeurCentimes} is null or (${t.type} = 'renvoi' and ${t.valeurCentimes} between 0 and 10000000)`),
  check('gestes_prepare', sql`(${t.preparePar} is null) = (${t.prepareLe} is null) and coalesce(char_length(${t.preparePar}), 1) between 1 and 200`),
  check('gestes_renvoi_prepare', sql`${t.type} <> 'renvoi' or ${t.simule} or ${t.preparePar} is not null`),
  check('gestes_constat_traces', sql`(${t.constat} is null) = (${t.constatPar} is null) and (${t.constatPar} is null) = (${t.constatLe} is null)`),
  // Chaque état porte exactement ses traces (même texte que la migration 0052).
  check('gestes_traces', sql`case ${t.etat}
    when 'a_confirmer' then ${t.confirmePar} is null and ${t.confirmeLe} is null and ${t.refusePar} is null and ${t.refuseLe} is null and ${t.motifRefus} is null and ${t.sansObjetPar} is null and ${t.sansObjetLe} is null and ${t.constat} is null and ${t.ticketId} is null and ${t.commandeRenvoi} is null and ${t.faitLe} is null
    when 'confirme' then ${confirmeOuAuto(t)} and ${t.refusePar} is null and ${t.refuseLe} is null and ${t.motifRefus} is null and ${t.sansObjetPar} is null and ${t.sansObjetLe} is null and ${t.faitLe} is null
    when 'attente_futurlog' then ${confirmeOuAuto(t)} and ${t.ticketId} is not null and ${t.refusePar} is null and ${t.refuseLe} is null and ${t.motifRefus} is null and ${t.sansObjetLe} is null and ${t.faitLe} is null
    when 'fait' then ${confirmeOuAuto(t)} and ${t.faitLe} is not null and ${t.refusePar} is null and ${t.refuseLe} is null and ${t.motifRefus} is null and ${t.sansObjetLe} is null
    when 'trop_tard' then ${confirmeOuAuto(t)} and coalesce(${t.constat} = 'futurlog_trop_tard', false) and ${t.refusePar} is null and ${t.refuseLe} is null and ${t.motifRefus} is null and ${t.faitLe} is null
    when 'refuse' then ${t.refusePar} is not null and ${t.refuseLe} is not null and ${t.motifRefus} is not null and ${t.confirmePar} is null and ${t.confirmeLe} is null and ${t.sansObjetLe} is null and ${t.faitLe} is null
    when 'sans_objet' then ${t.sansObjetLe} is not null and (${t.sansObjetPar} is not null or ${t.detail} is not null) and ${t.refusePar} is null and ${t.refuseLe} is null and ${t.motifRefus} is null and ${t.faitLe} is null
    when 'echec' then ${confirmeOuAuto(t)} and ${t.detail} is not null and ${t.refusePar} is null and ${t.refuseLe} is null and ${t.motifRefus} is null and ${t.faitLe} is null
    when 'ambigu' then ${confirmeOuAuto(t)} and ${t.detail} is not null and ${t.refusePar} is null and ${t.refuseLe} is null and ${t.motifRefus} is null and ${t.faitLe} is null
    else false end`),
]);

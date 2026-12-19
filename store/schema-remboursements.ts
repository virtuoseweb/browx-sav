// Fiches de feu vert du remboursement (H9, tranche 5, migration 0046 ; règles pures : core/remboursement.ts). Une fiche dit pourquoi un remboursement
// est dû (règle du registre), pour quelle commande et quel montant proposé ; une personne de l'équipe la valide (case de confirmation, auteur et heure
// gardés) ou la refuse (motif), puis rembourse ELLE-MÊME dans Shopify et dit « Je l'ai fait dans Shopify ». Aucune écriture vers Shopify n'en part.
// Fiche simulée (ombre) : comptée à part, jamais un geste (CHECK fiches_remboursement_simulee). Aucune colonne de texte de cliente : codes, montants en
// centimes, dates et adresses de l'équipe ; le motif de refus est écrit par l'équipe et n'entre dans aucun journal ni rapport.
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { ETATS_FICHE, ETATS_TENANT_LA_COMMANDE, MANQUES, REGLES_REMBOURSEMENT } from '../core/remboursement.ts';
import { decisions, dossiers } from './schema.ts';
import { gestes } from './schema-gestes.ts';

const instant = (nom: string) => timestamp(nom, { withTimezone: true, mode: 'date' });
const liste = (valeurs: readonly string[]) => sql.raw(valeurs.map((v) => `'${v}'`).join(', '));

export const fichesRemboursement = pgTable('fiches_remboursement', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  dossierId: integer('dossier_id').notNull().references(() => dossiers.id),
  commande: text('commande').notNull(), // '#15400'
  regle: text('regle').notNull(),
  simulee: boolean('simulee').notNull(),
  etat: text('etat').notNull().default('a_valider'),
  montantProposeCentimes: integer('montant_propose_centimes'), // null : non calculable (manques) ou sans règle
  totalPayeCentimes: integer('total_paye_centimes'),
  dejaRembourseCentimes: integer('deja_rembourse_centimes'), // totalRefundedSet gardé à la création (registre, feu vert version 1)
  manques: jsonb('manques').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  creeLe: instant('cree_le').notNull().defaultNow(),
  valideePar: text('validee_par'),
  valideeLe: instant('validee_le'),
  refuseePar: text('refusee_par'),
  refuseeLe: instant('refusee_le'),
  motifRefus: text('motif_refus'),
  faitePar: text('faite_par'),
  faiteLe: instant('faite_le'),
  // Migration 0047 (lot C) : fiche close sans objet, par qui et quand ; une validation antérieure reste écrite.
  sansObjetPar: text('sans_objet_par'),
  sansObjetLe: instant('sans_objet_le'),
  // Migration 0049 (lot D) : différence relue dans Shopify à « Je l'ai fait » (somme remboursée relue moins celle gardée) ; null : non relue.
  differenceRelueCentimes: integer('difference_relue_centimes'),
  // Migration 0053 (H13) : lien explicite vers l'annulation faite par le service (correction 4 : seule une telle fiche peut être remboursée seule) ;
  // remboursement fait par le service (refundCreate) : identifiant Shopify du remboursement (gid seul, jamais un montant ni un nom), clé d'idempotence
  // tirée à l'intention et envoyée telle quelle (correction 14), code court d'un refus ou d'une attente.
  gesteId: integer('geste_id').references(() => gestes.id),
  faiteParService: boolean('faite_par_service').notNull().default(false),
  refundId: text('refund_id'),
  cleIdempotence: text('cle_idempotence'),
  detail: text('detail'),
  rembourseLe: instant('rembourse_le'), // intention écrite (rembourse_en_cours) : heure ; compte dans la somme du jour
  // Migration 0056 (revue de la page Réglages) : conversation sûre figée à la réservation d'une fiche sans annulation du service (FIL_DE_FICHE) ; la
  // décision porte le fil, le message auquel T53 répond et le demandeur haché. Effacée sur un refus sûr ; null pour toute autre fiche.
  decisionConversationId: integer('decision_conversation_id').references(() => decisions.id),
  // Migration 0098 (REMBOURSEMENT-EQUIPE-1219) : fiche `demande_equipe` née du bouton « Rembourser » d'une personne de l'équipe : qui l'a demandée
  // (adresse de la session) et pourquoi (motif court écrit par elle, jamais dans un journal ni dans le rapport) ; null pour toute autre fiche.
  demandeePar: text('demandee_par'),
  motifDemande: text('motif_demande'),
}, (t) => [
  // Aucune fiche en double pour une même commande et une même règle ; une seule fiche ouverte par commande (registre). Fiches simulées à part.
  // Migration 0098 : partielle, plusieurs demandes de l'équipe peuvent se suivre sur une commande (une seule ouverte à la fois, index suivant).
  uniqueIndex('fiches_remboursement_commande_regle').on(t.commande, t.regle, t.simulee).where(sql`${t.regle} <> 'demande_equipe'`),
  uniqueIndex('fiches_remboursement_ouverte').on(t.commande, t.simulee).where(sql`${t.etat} in (${liste(ETATS_TENANT_LA_COMMANDE)})`),
  uniqueIndex('fiches_remboursement_cle_idempotence').on(t.cleIdempotence),
  check('fiches_remboursement_geste', sql`${t.gesteId} is null or not ${t.simulee}`),
  check('fiches_remboursement_conversation_reelle', sql`${t.decisionConversationId} is null or not ${t.simulee}`),
  check('fiches_remboursement_refund_id', sql`${t.refundId} is null or ${t.refundId} ~ '^gid://shopify/Refund/[0-9]{1,20}$'`),
  check('fiches_remboursement_cle_idempotence', sql`${t.cleIdempotence} is null or ${t.cleIdempotence} ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'`),
  check('fiches_remboursement_detail', sql`${t.detail} is null or ${t.detail} ~ '^[a-z0-9_]{1,60}$'`),
  check('fiches_remboursement_service', sql`(not ${t.faiteParService} or (${t.cleIdempotence} is not null and ${t.rembourseLe} is not null)) and (${t.refundId} is null or ${t.faiteParService})`),
  index('fiches_remboursement_dossier').on(t.dossierId),
  check('fiches_remboursement_commande', sql`${t.commande} ~ '^#[0-9]{4,7}$'`),
  check('fiches_remboursement_regle', sql`${t.regle} in (${liste(REGLES_REMBOURSEMENT)})`),
  check('fiches_remboursement_etat', sql`${t.etat} in (${liste(ETATS_FICHE)})`),
  check('fiches_remboursement_montants', sql`coalesce(${t.montantProposeCentimes}, 0) >= 0 and coalesce(${t.totalPayeCentimes}, 0) >= 0 and coalesce(${t.dejaRembourseCentimes}, 0) >= 0`),
  check('fiches_remboursement_demande_equipe', sql`case when ${t.regle} = 'demande_equipe' then not ${t.simulee} and ${t.demandeePar} is not null
    and char_length(${t.demandeePar}) between 1 and 200 and ${t.motifDemande} is not null and char_length(${t.motifDemande}) between 3 and 200
    and coalesce(${t.montantProposeCentimes}, 0) > 0 and ${t.manques} = '[]'::jsonb else ${t.demandeePar} is null and ${t.motifDemande} is null end`),
  check('fiches_remboursement_sans_regle', sql`${t.regle} <> 'sans_regle' or ${t.montantProposeCentimes} is null`),
  check('fiches_remboursement_manques', sql`coalesce(jsonb_typeof(${t.manques}) = 'array' and jsonb_array_length(${t.manques}) <= 14
    and ${t.manques} <@ jsonb_build_array(${liste(MANQUES)}), false)`),
  check('fiches_remboursement_difference_relue', sql`${t.differenceRelueCentimes} is null or (${t.differenceRelueCentimes} > 0 and ${t.etat} = 'faite')`),
  check('fiches_remboursement_simulee', sql`not ${t.simulee} or ${t.etat} = 'a_valider'`),
  check('fiches_remboursement_auteurs', sql`coalesce(char_length(${t.valideePar}), 1) between 1 and 200 and coalesce(char_length(${t.refuseePar}), 1) between 1 and 200
    and coalesce(char_length(${t.faitePar}), 1) between 1 and 200 and coalesce(char_length(${t.sansObjetPar}), 1) between 1 and 200`),
  check('fiches_remboursement_motif', sql`${t.motifRefus} is null or char_length(${t.motifRefus}) between 3 and 500`),
  // Chaque état porte exactement ses traces : valider, refuser et « fait » ne se mêlent jamais.
  check('fiches_remboursement_traces', sql`case ${t.etat}
    when 'a_valider' then ${t.valideePar} is null and ${t.valideeLe} is null and ${t.refuseePar} is null and ${t.refuseeLe} is null and ${t.motifRefus} is null and ${t.faitePar} is null and ${t.faiteLe} is null and ${t.sansObjetPar} is null and ${t.sansObjetLe} is null
    when 'a_faire_shopify' then ${t.valideePar} is not null and ${t.valideeLe} is not null and ${t.refuseePar} is null and ${t.refuseeLe} is null and ${t.motifRefus} is null and ${t.faitePar} is null and ${t.faiteLe} is null and ${t.sansObjetPar} is null and ${t.sansObjetLe} is null
    when 'faite' then ((${t.valideePar} is not null and ${t.valideeLe} is not null and ${t.faitePar} is not null) or (${t.faiteParService} and ${t.faitePar} is null and (${t.valideePar} is null) = (${t.valideeLe} is null))) and ${t.refuseePar} is null and ${t.refuseeLe} is null and ${t.motifRefus} is null and ${t.faiteLe} is not null and ${t.sansObjetPar} is null and ${t.sansObjetLe} is null
    when 'rembourse_en_cours' then ${t.faiteParService} and (${t.valideePar} is null) = (${t.valideeLe} is null) and ${t.refuseePar} is null and ${t.refuseeLe} is null and ${t.motifRefus} is null and ${t.faitePar} is null and ${t.faiteLe} is null and ${t.sansObjetPar} is null and ${t.sansObjetLe} is null
    when 'ambigu' then ${t.faiteParService} and (${t.valideePar} is null) = (${t.valideeLe} is null) and ${t.refuseePar} is null and ${t.refuseeLe} is null and ${t.motifRefus} is null and ${t.faitePar} is null and ${t.faiteLe} is null and ${t.sansObjetPar} is null and ${t.sansObjetLe} is null
    when 'refusee' then ${t.valideePar} is null and ${t.valideeLe} is null and ${t.refuseePar} is not null and ${t.refuseeLe} is not null and ${t.motifRefus} is not null and ${t.faitePar} is null and ${t.faiteLe} is null and ${t.sansObjetPar} is null and ${t.sansObjetLe} is null
    when 'sans_objet' then (${t.valideePar} is null) = (${t.valideeLe} is null) and ${t.refuseePar} is null and ${t.refuseeLe} is null and ${t.motifRefus} is null and ${t.faitePar} is null and ${t.faiteLe} is null and ${t.sansObjetPar} is not null and ${t.sansObjetLe} is not null
    else false end`),
]);

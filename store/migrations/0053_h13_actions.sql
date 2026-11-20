-- H13, lot R (conception `h12/h13-fonctionnel.md` §8 et « Corrections après critique ») : chaque action construite de bout en bout, décidée par son
-- réglage. Listes fermées relues de core/gestes.ts et core/remboursement.ts (store/migration-0053.test.ts compare chaque CHECK à ces constantes).
-- 1. gestes : voie `cancelorder` retirée (forme de CancelOrder non documentée, suite H13-CANCELORDER-DIRECT) ; les fiches qui la portaient (simulées
--    seulement : aucune préparation réelle n'existait) passent à `ticket_f6`, comme les états 25 et 30. Étapes faites par une personne quand la preuve du
--    premier appel manque (`annulation_shopify_main`, `renvoi_shopify_main`) et attentes relues par le passage (`attente_transporteur`,
--    `attente_expedition_renvoi`). Réponse montrée puis cliquée (« texte vu », C6) : code, heure, auteur ; motif d'attente d'une fiche automatique.
-- 2. fiches_remboursement : lien vers l'annulation du service (`geste_id`), remboursement fait par le service (`faite_par_service`, `refund_id` gid seul,
--    `cle_idempotence` tirée à l'intention, `rembourse_le`, `detail` code court), états `rembourse_en_cours` et `ambigu` qui tiennent la place de la
--    commande (index fiches_remboursement_ouverte étendu).
-- 3. envois : `reponse_base_id` (réponse tirée de la base relue par son id à l'envoi, code `BASE`).
-- 4. passages : `version_api_shopify` écrite par le passage (la page l'affiche, jamais sa propre variable).
-- AUCUNE insertion dans `parametres` : positions, plafonds et preuves se posent dans /reglages par l'administration (H13).
-- Retour arrière, à la main et jamais automatique (perd les colonnes neuves ; échoue tant qu'une ligne porte un état, une étape ou une voie neuve, ou
-- une ligne `BASE` : les retirer d'abord ; les fiches réécrites `ticket_f6` le restent) :
--   ALTER TABLE "passages" DROP CONSTRAINT IF EXISTS "passages_version_api_shopify";
--   ALTER TABLE "passages" DROP COLUMN IF EXISTS "version_api_shopify";
--   ALTER TABLE "envois" DROP CONSTRAINT IF EXISTS "envois_reponse_base";
--   ALTER TABLE "envois" DROP COLUMN IF EXISTS "reponse_base_id";
--   DROP INDEX IF EXISTS "fiches_remboursement_cle_idempotence";
--   DROP INDEX IF EXISTS "fiches_remboursement_ouverte";
--   CREATE UNIQUE INDEX IF NOT EXISTS "fiches_remboursement_ouverte" ON "fiches_remboursement" ("commande", "simulee") WHERE "etat" in ('a_valider', 'a_faire_shopify');
--   ALTER TABLE "fiches_remboursement" DROP CONSTRAINT IF EXISTS "fiches_remboursement_traces";
--   ALTER TABLE "fiches_remboursement" DROP CONSTRAINT IF EXISTS "fiches_remboursement_etat";
--   ALTER TABLE "fiches_remboursement" ADD CONSTRAINT "fiches_remboursement_etat" CHECK ("etat" in ('a_valider', 'a_faire_shopify', 'faite', 'refusee', 'sans_objet'));
--   ALTER TABLE "fiches_remboursement" ADD CONSTRAINT "fiches_remboursement_traces" CHECK (case "etat" when 'a_valider' then "validee_par" is null and "validee_le" is null and "refusee_par" is null and "refusee_le" is null and "motif_refus" is null and "faite_par" is null and "faite_le" is null and "sans_objet_par" is null and "sans_objet_le" is null when 'a_faire_shopify' then "validee_par" is not null and "validee_le" is not null and "refusee_par" is null and "refusee_le" is null and "motif_refus" is null and "faite_par" is null and "faite_le" is null and "sans_objet_par" is null and "sans_objet_le" is null when 'faite' then "validee_par" is not null and "validee_le" is not null and "refusee_par" is null and "refusee_le" is null and "motif_refus" is null and "faite_par" is not null and "faite_le" is not null and "sans_objet_par" is null and "sans_objet_le" is null when 'refusee' then "validee_par" is null and "validee_le" is null and "refusee_par" is not null and "refusee_le" is not null and "motif_refus" is not null and "faite_par" is null and "faite_le" is null and "sans_objet_par" is null and "sans_objet_le" is null when 'sans_objet' then ("validee_par" is null) = ("validee_le" is null) and "refusee_par" is null and "refusee_le" is null and "motif_refus" is null and "faite_par" is null and "faite_le" is null and "sans_objet_par" is not null and "sans_objet_le" is not null else false end);
--   ALTER TABLE "fiches_remboursement" DROP CONSTRAINT IF EXISTS "fiches_remboursement_service";
--   ALTER TABLE "fiches_remboursement" DROP CONSTRAINT IF EXISTS "fiches_remboursement_detail";
--   ALTER TABLE "fiches_remboursement" DROP CONSTRAINT IF EXISTS "fiches_remboursement_cle_idempotence";
--   ALTER TABLE "fiches_remboursement" DROP CONSTRAINT IF EXISTS "fiches_remboursement_refund_id";
--   ALTER TABLE "fiches_remboursement" DROP CONSTRAINT IF EXISTS "fiches_remboursement_geste";
--   ALTER TABLE "fiches_remboursement" DROP COLUMN IF EXISTS "rembourse_le";
--   ALTER TABLE "fiches_remboursement" DROP COLUMN IF EXISTS "detail";
--   ALTER TABLE "fiches_remboursement" DROP COLUMN IF EXISTS "cle_idempotence";
--   ALTER TABLE "fiches_remboursement" DROP COLUMN IF EXISTS "refund_id";
--   ALTER TABLE "fiches_remboursement" DROP COLUMN IF EXISTS "faite_par_service";
--   ALTER TABLE "fiches_remboursement" DROP COLUMN IF EXISTS "geste_id";
--   ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_motif_attente";
--   ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_reponse_vue";
--   ALTER TABLE "gestes" DROP COLUMN IF EXISTS "motif_attente";
--   ALTER TABLE "gestes" DROP COLUMN IF EXISTS "reponse_vue_par";
--   ALTER TABLE "gestes" DROP COLUMN IF EXISTS "reponse_vue_le";
--   ALTER TABLE "gestes" DROP COLUMN IF EXISTS "reponse_vue_code";
--   ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_etape";
--   ALTER TABLE "gestes" ADD CONSTRAINT "gestes_etape" CHECK ("etape" is null or "etape" in ('cancelorder', 'ordercancel_apres_cancelorder', 'ticket_f6', 'attente_constat_f6', 'ordercancel_apres_f6', 'ordercancel_job', 'ticket_f7', 'attente_constat_f7', 'ordercreate'));
--   ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_type_voie";
--   ALTER TABLE "gestes" ADD CONSTRAINT "gestes_type_voie" CHECK (case "type" when 'annulation' then "voie" in ('cancelorder', 'ticket_f6') when 'adresse' then "voie" = 'ticket_f7' when 'renvoi' then "voie" = 'ordercreate' else false end);
--   ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_voie";
--   ALTER TABLE "gestes" ADD CONSTRAINT "gestes_voie" CHECK ("voie" in ('cancelorder', 'ticket_f6', 'ticket_f7', 'ordercreate'));
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1797300000000;
ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_voie";--> statement-breakpoint
ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_type_voie";--> statement-breakpoint
ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_etape";--> statement-breakpoint
UPDATE "gestes" SET "voie" = 'ticket_f6' WHERE "voie" = 'cancelorder';--> statement-breakpoint
UPDATE "gestes" SET "etape" = 'ticket_f6' WHERE "etape" = 'cancelorder';--> statement-breakpoint
UPDATE "gestes" SET "etape" = 'ordercancel_apres_f6' WHERE "etape" = 'ordercancel_apres_cancelorder';--> statement-breakpoint
ALTER TABLE "gestes" ADD CONSTRAINT "gestes_voie" CHECK ("voie" in ('ticket_f6', 'ticket_f7', 'ordercreate'));--> statement-breakpoint
ALTER TABLE "gestes" ADD CONSTRAINT "gestes_type_voie" CHECK (case "type" when 'annulation' then "voie" = 'ticket_f6' when 'adresse' then "voie" = 'ticket_f7' when 'renvoi' then "voie" = 'ordercreate' else false end);--> statement-breakpoint
ALTER TABLE "gestes" ADD CONSTRAINT "gestes_etape" CHECK ("etape" is null or "etape" in ('ticket_f6', 'attente_constat_f6', 'ordercancel_apres_f6', 'ordercancel_job', 'annulation_shopify_main', 'ticket_f7', 'attente_constat_f7', 'attente_transporteur', 'ordercreate', 'renvoi_shopify_main', 'attente_expedition_renvoi'));--> statement-breakpoint
ALTER TABLE "gestes" ADD COLUMN IF NOT EXISTS "reponse_vue_code" text;--> statement-breakpoint
ALTER TABLE "gestes" ADD COLUMN IF NOT EXISTS "reponse_vue_le" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "gestes" ADD COLUMN IF NOT EXISTS "reponse_vue_par" text;--> statement-breakpoint
ALTER TABLE "gestes" ADD COLUMN IF NOT EXISTS "motif_attente" text;--> statement-breakpoint
ALTER TABLE "gestes" ADD CONSTRAINT "gestes_reponse_vue" CHECK (("reponse_vue_code" is null) = ("reponse_vue_le" is null) and ("reponse_vue_le" is null) = ("reponse_vue_par" is null) and ("reponse_vue_code" is null or "reponse_vue_code" in ('T32', 'T47', 'T48', 'T53', 'T54', 'T58')) and coalesce(char_length("reponse_vue_par"), 1) between 1 and 200);--> statement-breakpoint
ALTER TABLE "gestes" ADD CONSTRAINT "gestes_motif_attente" CHECK ("motif_attente" is null or "motif_attente" in ('plafond_vide', 'plafond_atteint', 'envoi_coupe'));--> statement-breakpoint
ALTER TABLE "fiches_remboursement" ADD COLUMN IF NOT EXISTS "geste_id" integer REFERENCES "gestes"("id");--> statement-breakpoint
ALTER TABLE "fiches_remboursement" ADD COLUMN IF NOT EXISTS "faite_par_service" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "fiches_remboursement" ADD COLUMN IF NOT EXISTS "refund_id" text;--> statement-breakpoint
ALTER TABLE "fiches_remboursement" ADD COLUMN IF NOT EXISTS "cle_idempotence" text;--> statement-breakpoint
ALTER TABLE "fiches_remboursement" ADD COLUMN IF NOT EXISTS "detail" text;--> statement-breakpoint
ALTER TABLE "fiches_remboursement" ADD COLUMN IF NOT EXISTS "rembourse_le" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "fiches_remboursement" ADD CONSTRAINT "fiches_remboursement_geste" CHECK ("geste_id" is null or not "simulee");--> statement-breakpoint
ALTER TABLE "fiches_remboursement" ADD CONSTRAINT "fiches_remboursement_refund_id" CHECK ("refund_id" is null or "refund_id" ~ '^gid://shopify/Refund/[0-9]{1,20}$');--> statement-breakpoint
ALTER TABLE "fiches_remboursement" ADD CONSTRAINT "fiches_remboursement_cle_idempotence" CHECK ("cle_idempotence" is null or "cle_idempotence" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$');--> statement-breakpoint
ALTER TABLE "fiches_remboursement" ADD CONSTRAINT "fiches_remboursement_detail" CHECK ("detail" is null or "detail" ~ '^[a-z0-9_]{1,60}$');--> statement-breakpoint
ALTER TABLE "fiches_remboursement" ADD CONSTRAINT "fiches_remboursement_service" CHECK ((not "faite_par_service" or ("cle_idempotence" is not null and "rembourse_le" is not null)) and ("refund_id" is null or "faite_par_service"));--> statement-breakpoint
ALTER TABLE "fiches_remboursement" DROP CONSTRAINT IF EXISTS "fiches_remboursement_etat";--> statement-breakpoint
ALTER TABLE "fiches_remboursement" ADD CONSTRAINT "fiches_remboursement_etat" CHECK ("etat" in ('a_valider', 'a_faire_shopify', 'faite', 'refusee', 'sans_objet', 'rembourse_en_cours', 'ambigu'));--> statement-breakpoint
ALTER TABLE "fiches_remboursement" DROP CONSTRAINT IF EXISTS "fiches_remboursement_traces";--> statement-breakpoint
ALTER TABLE "fiches_remboursement" ADD CONSTRAINT "fiches_remboursement_traces" CHECK (case "etat"
    when 'a_valider' then "validee_par" is null and "validee_le" is null and "refusee_par" is null and "refusee_le" is null and "motif_refus" is null and "faite_par" is null and "faite_le" is null and "sans_objet_par" is null and "sans_objet_le" is null
    when 'a_faire_shopify' then "validee_par" is not null and "validee_le" is not null and "refusee_par" is null and "refusee_le" is null and "motif_refus" is null and "faite_par" is null and "faite_le" is null and "sans_objet_par" is null and "sans_objet_le" is null
    when 'faite' then (("validee_par" is not null and "validee_le" is not null and "faite_par" is not null) or ("faite_par_service" and "faite_par" is null and ("validee_par" is null) = ("validee_le" is null))) and "refusee_par" is null and "refusee_le" is null and "motif_refus" is null and "faite_le" is not null and "sans_objet_par" is null and "sans_objet_le" is null
    when 'refusee' then "validee_par" is null and "validee_le" is null and "refusee_par" is not null and "refusee_le" is not null and "motif_refus" is not null and "faite_par" is null and "faite_le" is null and "sans_objet_par" is null and "sans_objet_le" is null
    when 'sans_objet' then ("validee_par" is null) = ("validee_le" is null) and "refusee_par" is null and "refusee_le" is null and "motif_refus" is null and "faite_par" is null and "faite_le" is null and "sans_objet_par" is not null and "sans_objet_le" is not null
    when 'rembourse_en_cours' then "faite_par_service" and ("validee_par" is null) = ("validee_le" is null) and "refusee_par" is null and "refusee_le" is null and "motif_refus" is null and "faite_par" is null and "faite_le" is null and "sans_objet_par" is null and "sans_objet_le" is null
    when 'ambigu' then "faite_par_service" and ("validee_par" is null) = ("validee_le" is null) and "refusee_par" is null and "refusee_le" is null and "motif_refus" is null and "faite_par" is null and "faite_le" is null and "sans_objet_par" is null and "sans_objet_le" is null
    else false end);--> statement-breakpoint
DROP INDEX IF EXISTS "fiches_remboursement_ouverte";--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "fiches_remboursement_ouverte" ON "fiches_remboursement" ("commande", "simulee") WHERE "etat" in ('a_valider', 'a_faire_shopify', 'rembourse_en_cours', 'ambigu');--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "fiches_remboursement_cle_idempotence" ON "fiches_remboursement" ("cle_idempotence");--> statement-breakpoint
ALTER TABLE "envois" ADD COLUMN IF NOT EXISTS "reponse_base_id" integer REFERENCES "reponses_base"("id");--> statement-breakpoint
ALTER TABLE "envois" ADD CONSTRAINT "envois_reponse_base" CHECK ("code_message" <> 'BASE' or "reponse_base_id" is not null);--> statement-breakpoint
ALTER TABLE "passages" ADD COLUMN IF NOT EXISTS "version_api_shopify" text;--> statement-breakpoint
ALTER TABLE "passages" ADD CONSTRAINT "passages_version_api_shopify" CHECK ("version_api_shopify" is null or "version_api_shopify" ~ '^[0-9]{4}-[0-9]{2}$');

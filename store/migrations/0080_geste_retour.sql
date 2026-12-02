-- Geste « retour » et ticket F9 (F9-TICKET-RETOUR-1202, décision 28 de Simon du 2026-12-02) : pour une annulation trop tardive (commande colisée ou en route),
-- le service demande à Futurlog le retour du colis (ticket F9, voie et étape `ticket_f9`), puis T180 part ; le relevé des retours prévient l'équipe une fois
-- quand le colis est revenu, le remboursement reste son geste. Quatre contraintes de `gestes` sont redéfinies (type, voie, correspondance type-voie, étape)
-- et `tickets_code_action` admet F9 : chaque liste reste égale aux constantes de core/gestes.ts et store/schema.ts (store/migration-0080.test.ts).
-- Une colonne neuve, `retours_futurlog.signale_le` : instant où l'équipe a été prévenue de CE retour (jamais deux alertes pour un même retour), nulle partout
-- à la migration. Aucune donnée lue, écrite ni réécrite, aucune insertion dans `parametres` (`geste_retour` absent = « confirme »).
-- Numéro : 0080, premier numéro libre après la 0079.
-- Retour arrière, à la main et seulement si aucune fiche `retour` ni aucun ticket F9 n'existe (sinon la recréation des contraintes échoue) :
--   ALTER TABLE "retours_futurlog" DROP COLUMN IF EXISTS "signale_le";
--   ALTER TABLE "tickets" DROP CONSTRAINT IF EXISTS "tickets_code_action";
--   ALTER TABLE "tickets" ADD CONSTRAINT "tickets_code_action" CHECK ("code_action" in ('F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7'));
--   ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_type";
--   ALTER TABLE "gestes" ADD CONSTRAINT "gestes_type" CHECK ("type" in ('annulation', 'adresse', 'renvoi', 'tva'));
--   ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_voie";
--   ALTER TABLE "gestes" ADD CONSTRAINT "gestes_voie" CHECK ("voie" in ('ticket_f6', 'ticket_f7', 'ordercreate', 'orderupdate'));
--   ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_type_voie";
--   ALTER TABLE "gestes" ADD CONSTRAINT "gestes_type_voie" CHECK (case "type" when 'annulation' then "voie" = 'ticket_f6' when 'adresse' then "voie" = 'ticket_f7' when 'renvoi' then "voie" = 'ordercreate' when 'tva' then "voie" = 'orderupdate' else false end);
--   ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_etape";
--   ALTER TABLE "gestes" ADD CONSTRAINT "gestes_etape" CHECK ("etape" is null or "etape" in ('ticket_f6', 'attente_constat_f6', 'ordercancel_apres_f6', 'ordercancel_job', 'annulation_shopify_main', 'ticket_f7', 'attente_constat_f7', 'attente_transporteur', 'ordercreate', 'renvoi_shopify_main', 'attente_expedition_renvoi', 'orderupdate'));
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1800000000000;
ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_type";--> statement-breakpoint
ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_voie";--> statement-breakpoint
ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_type_voie";--> statement-breakpoint
ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_etape";--> statement-breakpoint
ALTER TABLE "tickets" DROP CONSTRAINT IF EXISTS "tickets_code_action";--> statement-breakpoint
ALTER TABLE "gestes" ADD CONSTRAINT "gestes_type" CHECK ("type" in ('annulation', 'adresse', 'renvoi', 'tva', 'retour'));--> statement-breakpoint
ALTER TABLE "gestes" ADD CONSTRAINT "gestes_voie" CHECK ("voie" in ('ticket_f6', 'ticket_f7', 'ordercreate', 'orderupdate', 'ticket_f9'));--> statement-breakpoint
ALTER TABLE "gestes" ADD CONSTRAINT "gestes_type_voie" CHECK (case "type" when 'annulation' then "voie" = 'ticket_f6' when 'adresse' then "voie" = 'ticket_f7' when 'renvoi' then "voie" = 'ordercreate' when 'tva' then "voie" = 'orderupdate' when 'retour' then "voie" = 'ticket_f9' else false end);--> statement-breakpoint
ALTER TABLE "gestes" ADD CONSTRAINT "gestes_etape" CHECK ("etape" is null or "etape" in ('ticket_f6', 'attente_constat_f6', 'ordercancel_apres_f6', 'ordercancel_job', 'annulation_shopify_main', 'ticket_f7', 'attente_constat_f7', 'attente_transporteur', 'ordercreate', 'renvoi_shopify_main', 'attente_expedition_renvoi', 'orderupdate', 'ticket_f9'));--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_code_action" CHECK ("code_action" in ('F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F9'));--> statement-breakpoint
ALTER TABLE "retours_futurlog" ADD COLUMN IF NOT EXISTS "signale_le" timestamp with time zone;

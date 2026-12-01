-- Geste « tva » (FACTURE-1201, décision n° 20 de Simon, 2026-12-01) : ajouter le SEUL n° de TVA écrit par la cliente à l'attribut de commande `vat_number`
-- (mutation orderUpdate, voie `orderupdate`, étape `orderupdate`). Quatre contraintes de `gestes` sont redéfinies (type, voie, correspondance type-voie, étape) :
-- chaque liste reste égale aux constantes de core/gestes.ts (store/migration-0077.test.ts). Purement élargissant : aucune donnée lue, écrite ni réécrite, aucune
-- colonne, aucune insertion dans `parametres` (`geste_tva` absent = « confirme », aucune preuve posée : rien ne part sans réglage de l'administration).
-- Numéro : 0077, premier numéro libre après la 0076.
-- Retour arrière, à la main et seulement si aucune fiche `tva` n'existe (sinon la recréation des contraintes échoue) :
--   ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_type";
--   ALTER TABLE "gestes" ADD CONSTRAINT "gestes_type" CHECK ("type" in ('annulation', 'adresse', 'renvoi'));
--   ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_voie";
--   ALTER TABLE "gestes" ADD CONSTRAINT "gestes_voie" CHECK ("voie" in ('ticket_f6', 'ticket_f7', 'ordercreate'));
--   ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_type_voie";
--   ALTER TABLE "gestes" ADD CONSTRAINT "gestes_type_voie" CHECK (case "type" when 'annulation' then "voie" = 'ticket_f6' when 'adresse' then "voie" = 'ticket_f7' when 'renvoi' then "voie" = 'ordercreate' else false end);
--   ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_etape";
--   ALTER TABLE "gestes" ADD CONSTRAINT "gestes_etape" CHECK ("etape" is null or "etape" in ('ticket_f6', 'attente_constat_f6', 'ordercancel_apres_f6', 'ordercancel_job', 'annulation_shopify_main', 'ticket_f7', 'attente_constat_f7', 'attente_transporteur', 'ordercreate', 'renvoi_shopify_main', 'attente_expedition_renvoi'));
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1799700000000;
ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_type";--> statement-breakpoint
ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_voie";--> statement-breakpoint
ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_type_voie";--> statement-breakpoint
ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_etape";--> statement-breakpoint
ALTER TABLE "gestes" ADD CONSTRAINT "gestes_type" CHECK ("type" in ('annulation', 'adresse', 'renvoi', 'tva'));--> statement-breakpoint
ALTER TABLE "gestes" ADD CONSTRAINT "gestes_voie" CHECK ("voie" in ('ticket_f6', 'ticket_f7', 'ordercreate', 'orderupdate'));--> statement-breakpoint
ALTER TABLE "gestes" ADD CONSTRAINT "gestes_type_voie" CHECK (case "type" when 'annulation' then "voie" = 'ticket_f6' when 'adresse' then "voie" = 'ticket_f7' when 'renvoi' then "voie" = 'ordercreate' when 'tva' then "voie" = 'orderupdate' else false end);--> statement-breakpoint
ALTER TABLE "gestes" ADD CONSTRAINT "gestes_etape" CHECK ("etape" is null or "etape" in ('ticket_f6', 'attente_constat_f6', 'ordercancel_apres_f6', 'ordercancel_job', 'annulation_shopify_main', 'ticket_f7', 'attente_constat_f7', 'attente_transporteur', 'ordercreate', 'renvoi_shopify_main', 'attente_expedition_renvoi', 'orderupdate'));

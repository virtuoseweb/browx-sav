-- H13, fin (conception `h12/h13-fin.md` §2 et §6) : renvoi de bout en bout. Listes fermées relues de core/gestes.ts (store/migration-0054.test.ts
-- compare chaque CHECK à ces constantes). Les index d'envois de la réponse tirée de la base (§6, points 5 et 6) ne sont pas ici : ils viennent avec
-- K8 (suite H13-BASE-AUTO), dans une migration à part.
-- 1. gestes.valeur_centimes : valeur du renvoi relue juste avant l'appel (prix d'origine, EUR), comptée par le plafond de valeur du jour.
-- 2. gestes.prepare_par, prepare_le : la personne qui a dit « Futurlog reconnaît l'erreur » (ou « confirme la perte ») ; un renvoi réel les exige.
-- 3. CHECK gestes_constat élargi à `renvoi_cree_main` (n° d'un renvoi créé dans Shopify par une personne, relu par le passage).
-- 4. CHECK gestes_motif_attente élargi à `valeur_inconnue` (valeur illisible : un renvoi automatique attend un clic).
-- AUCUNE insertion dans `parametres` : positions, plafonds, preuves et la réexpédition après perte se posent dans /reglages par l'administration (H13).
-- Retour arrière, à la main et jamais automatique (perd les colonnes neuves ; échoue tant qu'une ligne porte le constat ou le motif neufs : les
-- retirer d'abord) :
--   ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_motif_attente";
--   ALTER TABLE "gestes" ADD CONSTRAINT "gestes_motif_attente" CHECK ("motif_attente" is null or "motif_attente" in ('plafond_vide', 'plafond_atteint', 'envoi_coupe'));
--   ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_constat";
--   ALTER TABLE "gestes" ADD CONSTRAINT "gestes_constat" CHECK ("constat" is null or "constat" in ('futurlog_fait', 'futurlog_trop_tard', 'repris'));
--   ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_renvoi_prepare";
--   ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_prepare";
--   ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_valeur";
--   ALTER TABLE "gestes" DROP COLUMN IF EXISTS "prepare_le";
--   ALTER TABLE "gestes" DROP COLUMN IF EXISTS "prepare_par";
--   ALTER TABLE "gestes" DROP COLUMN IF EXISTS "valeur_centimes";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1797400000000;
ALTER TABLE "gestes" ADD COLUMN IF NOT EXISTS "valeur_centimes" integer;--> statement-breakpoint
ALTER TABLE "gestes" ADD COLUMN IF NOT EXISTS "prepare_par" text;--> statement-breakpoint
ALTER TABLE "gestes" ADD COLUMN IF NOT EXISTS "prepare_le" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "gestes" ADD CONSTRAINT "gestes_valeur" CHECK ("valeur_centimes" is null or ("type" = 'renvoi' and "valeur_centimes" between 0 and 10000000));--> statement-breakpoint
ALTER TABLE "gestes" ADD CONSTRAINT "gestes_prepare" CHECK (("prepare_par" is null) = ("prepare_le" is null) and coalesce(char_length("prepare_par"), 1) between 1 and 200);--> statement-breakpoint
ALTER TABLE "gestes" ADD CONSTRAINT "gestes_renvoi_prepare" CHECK ("type" <> 'renvoi' or "simule" or "prepare_par" is not null);--> statement-breakpoint
ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_constat";--> statement-breakpoint
ALTER TABLE "gestes" ADD CONSTRAINT "gestes_constat" CHECK ("constat" is null or "constat" in ('futurlog_fait', 'futurlog_trop_tard', 'repris', 'renvoi_cree_main'));--> statement-breakpoint
ALTER TABLE "gestes" DROP CONSTRAINT IF EXISTS "gestes_motif_attente";--> statement-breakpoint
ALTER TABLE "gestes" ADD CONSTRAINT "gestes_motif_attente" CHECK ("motif_attente" is null or "motif_attente" in ('plafond_vide', 'plafond_atteint', 'envoi_coupe', 'valeur_inconnue'));

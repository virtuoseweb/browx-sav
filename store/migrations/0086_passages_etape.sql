-- Étape en cours d'un passage (PASSAGE-FORCE-1215, Simon, 2026-12-15 : « un écran de chargement qui montre la progression ») : l'écran de progression
-- de l'application la lit. Un code court, jamais un texte. Purement additive. Retour arrière, à la main :
--   ALTER TABLE "passages" DROP COLUMN IF EXISTS "etape";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1800600000000;
ALTER TABLE "passages" ADD COLUMN IF NOT EXISTS "etape" text;
--> statement-breakpoint
ALTER TABLE "passages" DROP CONSTRAINT IF EXISTS "passages_etape";
--> statement-breakpoint
ALTER TABLE "passages" ADD CONSTRAINT "passages_etape" CHECK ("passages"."etape" is null or "passages"."etape" ~ '^[a-z_]{1,30}$');

-- Étiquette d'une information choisie par l'équipe (ETIQ-FICHE-1218, décision du 2026-12-15 à 12 h 33 : « c'est à l'équipe de statuer elle-même sur ce
-- qu'elle doit elle-même répondre ou déléguer au service, donc pas de blocage comme santé ») : `service` (le service peut s'en servir, même marquée santé
-- par le lexique), `equipe` (jamais lue par le service), null (lecture automatique : `sensible` décide, comme avant). Gardée dans l'historique (motif
-- `etiquette`). Purement additive : aucune ligne existante ne change de comportement.
-- Retour arrière, à la main :
--   ALTER TABLE "connaissance_versions" DROP CONSTRAINT IF EXISTS "connaissance_versions_etiquette";
--   ALTER TABLE "connaissance_versions" DROP COLUMN IF EXISTS "etiquette";
--   ALTER TABLE "connaissance_entrees" DROP CONSTRAINT IF EXISTS "connaissance_entrees_etiquette";
--   ALTER TABLE "connaissance_entrees" DROP COLUMN IF EXISTS "etiquette";
--   (et remettre connaissance_versions_motif sans 'etiquette', après avoir retiré ces lignes)
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1801100000000;
ALTER TABLE "connaissance_entrees" ADD COLUMN IF NOT EXISTS "etiquette" text;
--> statement-breakpoint
ALTER TABLE "connaissance_entrees" DROP CONSTRAINT IF EXISTS "connaissance_entrees_etiquette";
--> statement-breakpoint
ALTER TABLE "connaissance_entrees" ADD CONSTRAINT "connaissance_entrees_etiquette" CHECK ("etiquette" is null or "etiquette" in ('service', 'equipe'));
--> statement-breakpoint
ALTER TABLE "connaissance_versions" ADD COLUMN IF NOT EXISTS "etiquette" text;
--> statement-breakpoint
ALTER TABLE "connaissance_versions" DROP CONSTRAINT IF EXISTS "connaissance_versions_etiquette";
--> statement-breakpoint
ALTER TABLE "connaissance_versions" ADD CONSTRAINT "connaissance_versions_etiquette" CHECK ("etiquette" is null or "etiquette" in ('service', 'equipe'));
--> statement-breakpoint
ALTER TABLE "connaissance_versions" DROP CONSTRAINT IF EXISTS "connaissance_versions_motif";
--> statement-breakpoint
ALTER TABLE "connaissance_versions" ADD CONSTRAINT "connaissance_versions_motif" CHECK ("motif" in ('creation', 'modification', 'verification', 'ecart', 'retablissement', 'fiche_relue', 'retour_version', 'etiquette'));

-- Chemin de décision (CHEMIN-DECISION-1215, Simon, 2026-12-15 : « pour chaque cas on veut savoir comment le système a fait pour parvenir au résultat ») :
-- dernière étape de la chaîne atteinte (Diagnostic.etape : moteur_choix, recours_modele, initiale…), écrite avec chaque décision réelle comme elle l'est
-- déjà pour chaque simulation. Codes seulement, aucun texte de la cliente. Purement additive ; les décisions antérieures restent sans étape.
-- Retour arrière, à la main :
--   ALTER TABLE "decisions" DROP COLUMN IF EXISTS "etape";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1800900000000;
ALTER TABLE "decisions" ADD COLUMN IF NOT EXISTS "etape" text;
--> statement-breakpoint
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_etape" CHECK ("decisions"."etape" IS NULL OR ("decisions"."etape" ~ '^[a-z0-9_]+$' AND char_length("decisions"."etape") <= 60));

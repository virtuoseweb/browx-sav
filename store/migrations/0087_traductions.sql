-- Traductions (TRADUCTION-1215, Simon, 2026-12-15 : « la lecture dans l'app est toujours traduite en français en voyant le message d'origine ») :
-- une ligne par texte et par langue cible, clé = empreinte du texte (core/traduction.ts cleTraduction). La traduction est gardée en clair, comme
-- les fils Gmail (0082, même choix de Simon), et purgée avec eux par date. Usage de coût `traduction` ajouté à appels_ia. Purement additive.
-- Retour arrière, à la main :
--   DROP TABLE IF EXISTS "traductions";
--   ALTER TABLE "appels_ia" DROP CONSTRAINT IF EXISTS "appels_ia_usage";
--   ALTER TABLE "appels_ia" ADD CONSTRAINT "appels_ia_usage" CHECK ("appels_ia"."usage" in ('tri_A', 'tri_B', 'sous_categorie', 'enquete', 'agent', 'juge', 'evaluation', 'autre', 'pieces', 'moteur', 'connaissance', 'reponse_base', 'redaction', 'juge_redaction', 'suite', 'recours', 'marketing_contenu'));
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1800700000000;
CREATE TABLE IF NOT EXISTS "traductions" (
	"cle" text PRIMARY KEY NOT NULL,
	"langue_source" text NOT NULL,
	"vers" text NOT NULL,
	"traduction" text NOT NULL,
	"le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "traductions_cle" CHECK ("traductions"."cle" ~ '^message:[0-9a-f]{40}:[a-z]{2}$'),
	CONSTRAINT "traductions_langue_source" CHECK ("traductions"."langue_source" ~ '^[a-z]{2}$'),
	CONSTRAINT "traductions_vers" CHECK ("traductions"."vers" ~ '^[a-z]{2}$'),
	CONSTRAINT "traductions_longueur" CHECK (char_length("traductions"."traduction") <= 8000)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "traductions_le" ON "traductions" USING btree ("le");
--> statement-breakpoint
ALTER TABLE "appels_ia" DROP CONSTRAINT IF EXISTS "appels_ia_usage";
--> statement-breakpoint
ALTER TABLE "appels_ia" ADD CONSTRAINT "appels_ia_usage" CHECK ("appels_ia"."usage" in ('tri_A', 'tri_B', 'sous_categorie', 'enquete', 'agent', 'juge', 'evaluation', 'autre', 'pieces', 'moteur', 'connaissance', 'reponse_base', 'redaction', 'juge_redaction', 'suite', 'recours', 'marketing_contenu', 'traduction'));

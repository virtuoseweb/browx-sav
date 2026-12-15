-- Fils Gmail gardés en base (FILS-GARDES-1215, demande de Simon du 2026-12-15 : « les messages Gmail deviennent de la data dans l'app ») : l'application lit
-- les messages en base au lieu d'appeler Gmail à chaque page. Le fil entier (messages, en-têtes, texte) est gardé en clair en jsonb
-- (choix de Simon du 2026-12-15 : « je préfère garder en clair pas de chiffrement on fait au plus simple »). Écrit par le passage, la collecte (jobs/collecte.ts) et
-- la lecture de l'application (store/fils-gardes.ts) ; purgé par date depuis l'application (administration). Aucune autre table n'est touchée.
-- Purement additive. Numéro : 0082, premier numéro libre après la 0081.
-- Retour arrière, à la main et jamais automatique (les fils gardés sont perdus, l'application relit Gmail) :
--   DROP TABLE IF EXISTS "fils_gardes";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1800200000000;
CREATE TABLE IF NOT EXISTS "fils_gardes" (
	"fil_id" text PRIMARY KEY NOT NULL,
	"fil" jsonb NOT NULL,
	"messages" integer NOT NULL,
	"dernier_message_le" timestamp with time zone,
	"lu_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fils_gardes_fil" CHECK ("fils_gardes"."fil_id" ~ '^[A-Za-z0-9_-]{1,100}$'),
	CONSTRAINT "fils_gardes_messages" CHECK ("fils_gardes"."messages" >= 0)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "fils_gardes_dernier" ON "fils_gardes" ("dernier_message_le");

-- Reprises des appels aux prestataires (REPRISES-API-1215, demande de Simon du 2026-12-15 : « indiquer clairement quand le retry va se faire à nouveau
-- et combien de try on a déjà fait ») : une ligne par lecture ou écriture qui a échoué malgré les réessais immédiats, tant qu'elle n'a pas réussi ; un échec définitif (fil supprimé dans Gmail) la ferme `abandonnee`, sans nouvel essai.
-- `objet` : id du fil Gmail ou nom d'une opération (« liste »), jamais un texte de cliente ; `code` : code court sûr du connecteur. Écrite par la collecte
-- et l'application (store/reprises-api.ts), lue par « Aujourd'hui ». Purement additive. Numéro : 0083.
-- Retour arrière, à la main : DROP TABLE IF EXISTS "reprises_api"; DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1800300000000;
CREATE TABLE IF NOT EXISTS "reprises_api" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "reprises_api_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"source" text NOT NULL,
	"operation" text NOT NULL,
	"objet" text NOT NULL,
	"essais" integer NOT NULL,
	"code" text,
	"premier_echec_le" timestamp with time zone DEFAULT now() NOT NULL,
	"dernier_essai_le" timestamp with time zone DEFAULT now() NOT NULL,
	"prochain_essai_le" timestamp with time zone,
	"resolu_le" timestamp with time zone,
	"abandonnee" boolean DEFAULT false NOT NULL,
	CONSTRAINT "reprises_api_source" CHECK ("reprises_api"."source" in ('gmail', 'shopify', 'futurlog', 'claude')),
	CONSTRAINT "reprises_api_operation" CHECK ("reprises_api"."operation" in ('lecture', 'ecriture', 'envoi')),
	CONSTRAINT "reprises_api_objet" CHECK ("reprises_api"."objet" ~ '^[A-Za-z0-9_:-]{1,100}$'),
	CONSTRAINT "reprises_api_code" CHECK ("reprises_api"."code" is null or "reprises_api"."code" ~ '^[A-Za-z0-9_]{1,60}$'),
	CONSTRAINT "reprises_api_essais" CHECK ("reprises_api"."essais" >= 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "reprises_api_ouverte" ON "reprises_api" ("source", "operation", "objet") WHERE "resolu_le" IS NULL;

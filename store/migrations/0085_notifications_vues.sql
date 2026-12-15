-- Notifications de l'équipe (NOTIFICATIONS-1215, Simon, 2026-12-15) : les notifications sont calculées à la lecture depuis l'état des demandes ;
-- cette table ne garde que ce que l'équipe a écarté (une ligne par clé `<type>:<dossier>:<repère>`), pour ne plus le proposer.
-- Purement additive. Retour arrière, à la main :
--   DROP TABLE IF EXISTS "notifications_ecartees";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1800500000000;
CREATE TABLE IF NOT EXISTS "notifications_ecartees" (
	"cle" text PRIMARY KEY NOT NULL,
	"auteur" text NOT NULL,
	"le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notifications_ecartees_cle" CHECK ("notifications_ecartees"."cle" ~ '^[a-z_]{1,30}:[0-9]{1,10}:[0-9A-Za-z_-]{1,40}$'),
	CONSTRAINT "notifications_ecartees_auteur" CHECK (char_length("notifications_ecartees"."auteur") <= 200)
);

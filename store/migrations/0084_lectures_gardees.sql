-- Lectures Shopify gardées en base (LECTURES-GARDEES-1215, Simon, 2026-12-15 : « aucun temps de rechargement, tout se précharge ») : la page d'une demande
-- affiche la dernière lecture gardée sans attendre Shopify, et la relit après coup si elle date de plus de 10 minutes ou sur « Actualiser ».
-- Une ligne par clé (ex. shopify:client:<dossier>, shopify:activite:<id client>). Jamais d'adresse, de téléphone ni d'e-mail : l'appelant les retire avant.
-- Purement additive. Retour arrière, à la main :
--   DROP TABLE IF EXISTS "lectures_gardees";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1800400000000;
CREATE TABLE IF NOT EXISTS "lectures_gardees" (
	"cle" text PRIMARY KEY NOT NULL,
	"valeur" jsonb NOT NULL,
	"lu_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lectures_gardees_cle" CHECK ("lectures_gardees"."cle" ~ '^[a-z]{1,20}:[a-z]{1,20}:[A-Za-z0-9_:-]{1,120}$')
);

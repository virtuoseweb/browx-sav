-- Retours et stocks Futurlog pour l'application (STOCKS-RETOURS-1202, demande de Simon du 2026-12-02 ; store/schema-logistique.ts, jobs/retours-stocks.ts) :
-- le passage relit GetReturns (90 jours) et GetStocks, en lecture seule, et garde ici ce que montrent les écrans « Colis revenus » et « Stocks ».
-- Purement additive : deux tables neuves, aucune donnée écrite, aucune table existante touchée. AUCUNE donnée de cliente : ni nom, ni adresse, ni e-mail,
-- ni téléphone, ni n° client, ni lien de suivi. Clé d'un retour : (commande, date d'annonce), fixe chez Futurlog quand l'état et le n° de suivi évoluent.
-- La date de la dernière lecture réussie va dans `curseurs` (clés `futurlog:retours` et `futurlog:stocks`), sans colonne neuve.
-- Numéro : 0079, premier numéro libre après la 0078.
-- Retour arrière, à la main et jamais automatique (les relevés sont perdus, le passage suivant les refait) :
--   DROP TABLE IF EXISTS "retours_futurlog";
--   DROP TABLE IF EXISTS "stocks_futurlog";
--   DELETE FROM "curseurs" WHERE "cle" IN ('futurlog:retours', 'futurlog:stocks');
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1799900000000;
CREATE TABLE IF NOT EXISTS "retours_futurlog" (
	"commande" text NOT NULL,
	"annonce_le" timestamp with time zone NOT NULL,
	"etat_code" integer,
	"etat" text,
	"revenu_le" timestamp with time zone,
	"transporteur" text,
	"numero_suivi" text,
	"lignes" jsonb NOT NULL,
	"premiere_vue" timestamp with time zone NOT NULL,
	"vu_le" timestamp with time zone NOT NULL,
	CONSTRAINT "retours_futurlog_pk" PRIMARY KEY("commande","annonce_le"),
	CONSTRAINT "retours_futurlog_courts" CHECK (char_length("retours_futurlog"."commande") between 2 and 40 and ("retours_futurlog"."etat" is null or char_length("retours_futurlog"."etat") <= 80) and ("retours_futurlog"."transporteur" is null or char_length("retours_futurlog"."transporteur") <= 80) and ("retours_futurlog"."numero_suivi" is null or char_length("retours_futurlog"."numero_suivi") <= 80)),
	CONSTRAINT "retours_futurlog_lignes" CHECK (jsonb_typeof("retours_futurlog"."lignes") = 'array')
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "stocks_futurlog" (
	"code" text PRIMARY KEY NOT NULL,
	"code_barre" text,
	"disponible" integer,
	"reserve" integer,
	"lots" jsonb NOT NULL,
	"lu_le" timestamp with time zone NOT NULL,
	CONSTRAINT "stocks_futurlog_courts" CHECK (char_length("stocks_futurlog"."code") between 1 and 80 and ("stocks_futurlog"."code_barre" is null or char_length("stocks_futurlog"."code_barre") <= 80)),
	CONSTRAINT "stocks_futurlog_lots" CHECK (jsonb_typeof("stocks_futurlog"."lots") = 'array')
);

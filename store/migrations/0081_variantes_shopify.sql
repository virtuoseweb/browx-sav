-- Variantes Shopify pour nommer les produits de l'écran « Stocks » (NOMS-PRODUITS-SKU-1202, décision 37 de Simon du 2026-12-02 ; store/schema-logistique.ts,
-- jobs/retours-stocks.ts) : le SKU d'une variante est le code d'entrepôt Futurlog ; le passage relit les variantes (lecture seule) et garde ici, par SKU normalisé,
-- l'id et le titre du produit, le titre de la variante et le statut. Relevé remplacé en entier à chaque lecture complète.
-- Purement additive : une table neuve, aucune donnée écrite, aucune table existante touchée. AUCUNE donnée de cliente, aucun prix, aucun stock.
-- La date de la dernière lecture réussie va dans `curseurs` (clé `shopify:variantes`), sans colonne neuve.
-- Numéro : 0081, premier numéro libre après la 0080.
-- Retour arrière, à la main et jamais automatique (le relevé est perdu, le passage suivant le refait) :
--   DROP TABLE IF EXISTS "variantes_shopify";
--   DELETE FROM "curseurs" WHERE "cle" = 'shopify:variantes';
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1800100000000;
CREATE TABLE IF NOT EXISTS "variantes_shopify" (
	"sku" text PRIMARY KEY NOT NULL,
	"variante_id" bigint NOT NULL,
	"produit_id" bigint NOT NULL,
	"titre_produit" text NOT NULL,
	"titre_variante" text,
	"statut" text,
	"lu_le" timestamp with time zone NOT NULL,
	CONSTRAINT "variantes_shopify_courts" CHECK (char_length("variantes_shopify"."sku") between 1 and 80 and char_length("variantes_shopify"."titre_produit") between 1 and 300 and ("variantes_shopify"."titre_variante" is null or char_length("variantes_shopify"."titre_variante") <= 300) and ("variantes_shopify"."statut" is null or char_length("variantes_shopify"."statut") <= 20))
);

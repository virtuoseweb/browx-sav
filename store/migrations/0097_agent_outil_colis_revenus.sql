-- Agent interrogeable : l'outil de lecture `colis_revenus` (nombre exact de retours annoncés au logisticien, par état et par transporteur ; demande de Brow.X,
-- réunion du 2026-12-17). Élargit la liste fermée des outils journalisés dans `agent_questions` (store/schema.ts OUTILS_AGENT_BASE). Purement additive :
-- les lignes existantes restent valides.
-- Retour arrière, à la main (après avoir retiré les lignes qui citent colis_revenus) :
--   ALTER TABLE "agent_questions" DROP CONSTRAINT IF EXISTS "agent_questions_outils";
--   ALTER TABLE "agent_questions" ADD CONSTRAINT "agent_questions_outils" CHECK (cardinality("agent_questions"."outils") <= 40 and "agent_questions"."outils" <@ array['lire_enquete', 'lire_fil', 'commande_shopify', 'etat_futurlog', 'decisions', 'colis_immobiles', 'segments', 'ventes', 'comptes_decisions', 'repondre', 'inconnu', 'hors_schema']::text[]);
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1801300000000;
ALTER TABLE "agent_questions" DROP CONSTRAINT IF EXISTS "agent_questions_outils";
--> statement-breakpoint
ALTER TABLE "agent_questions" ADD CONSTRAINT "agent_questions_outils" CHECK (cardinality("agent_questions"."outils") <= 40 and "agent_questions"."outils" <@ array['lire_enquete', 'lire_fil', 'commande_shopify', 'etat_futurlog', 'decisions', 'colis_immobiles', 'segments', 'ventes', 'comptes_decisions', 'colis_revenus', 'repondre', 'inconnu', 'hors_schema']::text[]);

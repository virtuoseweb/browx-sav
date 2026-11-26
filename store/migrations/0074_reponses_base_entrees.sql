-- Réponse tirée de la base, candidates élargies (KB-CANDIDATES-1126, 2026-11-26 ; core/connaissance-controle.ts ENTREES_MAX, store/connaissance.ts candidates) :
-- toutes les fiches générales admissibles (120 au plus) sont montrées à l'IA en plus des 8 candidates classées ; `reponses_base.entrees` garde la liste
-- complète des informations montrées (relue par relireReponseBaseAuto avant l'envoi). Seule la borne du CHECK change : 8 devient 128.
-- Aucune donnée écrite, aucune insertion dans `parametres`.
-- Retour arrière, à la main et jamais automatique (échoue tant qu'une ligne porte plus de 8 entrées : les vider d'abord) :
--   UPDATE "reponses_base" SET "entrees" = NULL WHERE cardinality("entrees") > 8;
--   ALTER TABLE "reponses_base" DROP CONSTRAINT IF EXISTS "reponses_base_entrees";
--   ALTER TABLE "reponses_base" ADD CONSTRAINT "reponses_base_entrees" CHECK ("entrees" is null or cardinality("entrees") between 1 and 8);
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1799400000000;
ALTER TABLE "reponses_base" DROP CONSTRAINT IF EXISTS "reponses_base_entrees";--> statement-breakpoint
ALTER TABLE "reponses_base" ADD CONSTRAINT "reponses_base_entrees" CHECK ("reponses_base"."entrees" is null or cardinality("reponses_base"."entrees") between 1 and 128);

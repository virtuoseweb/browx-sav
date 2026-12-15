-- Apprentissage fin (APPRENTISSAGE-FIN-1215, Simon, 2026-12-15) : contexte du cas en codes (core/consignes-equipe.ts contexteDeCas : état de la commande,
-- expédition, transporteur, jours sans mouvement, jours depuis la livraison, premier message ou suite, familles lues), écrit avec chaque décision et
-- chaque simulation. Une correction de l'équipe ne s'applique d'elle-même qu'aux cas de même contexte. Aucun texte de la cliente. Purement additive.
-- Retour arrière, à la main :
--   ALTER TABLE "decisions" DROP COLUMN IF EXISTS "contexte_cas";
--   ALTER TABLE "simulations" DROP COLUMN IF EXISTS "contexte_cas";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1800800000000;
ALTER TABLE "decisions" ADD COLUMN IF NOT EXISTS "contexte_cas" text;
--> statement-breakpoint
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_contexte_cas" CHECK ("decisions"."contexte_cas" IS NULL OR ("decisions"."contexte_cas" ~ '^[a-z0-9_=;+-]+$' AND char_length("decisions"."contexte_cas") <= 400));
--> statement-breakpoint
ALTER TABLE "simulations" ADD COLUMN IF NOT EXISTS "contexte_cas" text;
--> statement-breakpoint
ALTER TABLE "simulations" ADD CONSTRAINT "simulations_contexte_cas" CHECK ("simulations"."contexte_cas" IS NULL OR ("simulations"."contexte_cas" ~ '^[a-z0-9_=;+-]+$' AND char_length("simulations"."contexte_cas") <= 400));

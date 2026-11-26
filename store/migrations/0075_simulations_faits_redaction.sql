-- Faits de rédaction à la date de l'étape (REJEU-AUTOCORRECTION-1126, 2026-11-26 ; jobs/ombre-humain.ts, scripts/correction-rejeu.ts) : `simulations`
-- reçoit une colonne de codes, `faits_redaction`, écrite par l'ombre (rejeu et ombre ordinaire, même chemin) : les faits de rédaction de la voie C
-- (core/redaction.ts faitsDisponibles) de l'entrée à la date du message, sans fait d'état de commande quand un fait a été masqué ou n'est pas daté.
-- La correction du rejeu les lit pour étayer un état de commande dans un gabarit. Jamais une valeur, jamais `piece_recue`. Null pour toute ligne d'avant.
-- Additive : aucune donnée modifiée, aucune insertion dans `parametres`.
-- Retour arrière, à la main et jamais automatique :
--   ALTER TABLE "simulations" DROP CONSTRAINT IF EXISTS "simulations_faits_redaction";
--   ALTER TABLE "simulations" DROP COLUMN IF EXISTS "faits_redaction";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1799500000000;
ALTER TABLE "simulations" ADD COLUMN IF NOT EXISTS "faits_redaction" text[];--> statement-breakpoint
ALTER TABLE "simulations" ADD CONSTRAINT "simulations_faits_redaction" CHECK ("simulations"."faits_redaction" is null or (cardinality("simulations"."faits_redaction") <= 7 and "simulations"."faits_redaction" <@ array['sans_commande', 'commande_identifiee', 'prenom_connu', 'commande_en_preparation', 'commande_expediee', 'commande_livree', 'commande_annulee']::text[]));

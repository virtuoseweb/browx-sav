-- Lot V5 (V5-T13-TROP-TARD, h12/auto-validations.md D-V5 « T13 après F6 ») : nouveau type d'événement de suite `trop_tard:<geste>` pour la réponse T13 qui suit
-- T54 quand Futurlog dit « trop tard » (core/conversation.ts TYPES_EVENEMENT et TYPES_SUITE). Les deux CHECK de `etapes_conversation` qui énumèrent les types
-- (`evenement` et `sujet`) sont réécrits avec `trop_tard` en plus ; aucune colonne, aucune donnée réécrite, AUCUNE insertion dans `parametres`.
-- Numéro : 0059, premier numéro libre après la 0058 de V3a (`constats_lus`) : ferme V3A-ORDRE-MIGRATION.
-- Retour arrière, à la main et jamais automatique (échoue tant qu'une ligne porte un type `trop_tard` : les retirer d'abord) :
--   ALTER TABLE "etapes_conversation" DROP CONSTRAINT IF EXISTS "etapes_conversation_evenement";
--   ALTER TABLE "etapes_conversation" DROP CONSTRAINT IF EXISTS "etapes_conversation_sujet";
--   ALTER TABLE "etapes_conversation" ADD CONSTRAINT "etapes_conversation_evenement" CHECK ("evenement" ~ '^(message|echeance|mail_futurlog|feu_vert|retour_stock|renvoi_cree|renvoi_expedie|perte_marquee|modification_confirmee|paiement_recu):[^[:space:]]{1,120}$');
--   ALTER TABLE "etapes_conversation" ADD CONSTRAINT "etapes_conversation_sujet" CHECK ("sujet" is null or "sujet" ~ '^(message|echeance|mail_futurlog|feu_vert|retour_stock|renvoi_cree|renvoi_expedie|perte_marquee|modification_confirmee|paiement_recu):[^[:space:]]{1,120}$');
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1797900000000;
ALTER TABLE "etapes_conversation" DROP CONSTRAINT IF EXISTS "etapes_conversation_evenement";--> statement-breakpoint
ALTER TABLE "etapes_conversation" DROP CONSTRAINT IF EXISTS "etapes_conversation_sujet";--> statement-breakpoint
ALTER TABLE "etapes_conversation" ADD CONSTRAINT "etapes_conversation_evenement" CHECK ("evenement" ~ '^(message|echeance|mail_futurlog|feu_vert|retour_stock|renvoi_cree|renvoi_expedie|perte_marquee|modification_confirmee|paiement_recu|trop_tard):[^[:space:]]{1,120}$');--> statement-breakpoint
ALTER TABLE "etapes_conversation" ADD CONSTRAINT "etapes_conversation_sujet" CHECK ("sujet" is null or "sujet" ~ '^(message|echeance|mail_futurlog|feu_vert|retour_stock|renvoi_cree|renvoi_expedie|perte_marquee|modification_confirmee|paiement_recu|trop_tard):[^[:space:]]{1,120}$');

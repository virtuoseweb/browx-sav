-- Lot 3, branchement de la tranche 3c (CONVERSATION-PRODUCTEUR-ENVOI, EVENEMENT-SUJET-EXCLUSION, RATTACHEMENT-TARDIF-BRANCHEMENT).
-- 1. etapes_conversation.sujet : dernier message de la cliente auquel un envoi fait suite (core/conversation.ts sujetEnvoi). Index unique partiel : sur un
--    même dossier et un même sujet, une seule ligne d'envoi (code de modèle posé) prévue ou partie, donc jamais deux e-mails sur le même sujet
--    (regleEvenements : une réponse à un message exclut un envoi d'événement sur le même sujet depuis ce message, et inversement).
-- 2. dossiers.rattache_a : dossier clos du même demandeur et de la même commande auquel se rattache le dossier ouvert par un message tardif
--    (core/conversation.ts rattacherTardif, store/dossiers.ts rattacher). Lien de lecture seul : aucun dossier n'est rouvert, la route ne change pas.
-- Retour arrière, à la main et jamais automatique (les sujets et liens écrits sont perdus) :
--   DROP INDEX IF EXISTS "etapes_conversation_sujet_unique";
--   ALTER TABLE "etapes_conversation" DROP CONSTRAINT IF EXISTS "etapes_conversation_sujet";
--   ALTER TABLE "etapes_conversation" DROP COLUMN IF EXISTS "sujet";
--   ALTER TABLE "dossiers" DROP CONSTRAINT IF EXISTS "dossiers_rattache_a_soi";
--   ALTER TABLE "dossiers" DROP COLUMN IF EXISTS "rattache_a";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1796500000000;
ALTER TABLE "etapes_conversation" ADD COLUMN IF NOT EXISTS "sujet" text;--> statement-breakpoint
ALTER TABLE "etapes_conversation" ADD CONSTRAINT "etapes_conversation_sujet" CHECK ("sujet" is null or "sujet" ~ '^(message|echeance|mail_futurlog|feu_vert|retour_stock|renvoi_cree|renvoi_expedie|perte_marquee|modification_confirmee|paiement_recu):[^[:space:]]{1,120}$');--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "etapes_conversation_sujet_unique" ON "etapes_conversation" ("dossier_id", "sujet") WHERE "sujet" is not null and "code_modele" is not null and "issue" in ('prevu', 'envoye');--> statement-breakpoint
ALTER TABLE "dossiers" ADD COLUMN IF NOT EXISTS "rattache_a" integer REFERENCES "dossiers"("id");--> statement-breakpoint
ALTER TABLE "dossiers" ADD CONSTRAINT "dossiers_rattache_a_soi" CHECK ("rattache_a" is null or "rattache_a" <> "id");

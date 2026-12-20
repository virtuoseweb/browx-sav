-- Envoi de la voie C (REDACTION-ENVOI-1220, décision de Brow.X du 2026-12-20 : « en fall back avec escalation ») : un gabarit rédigé, contrôlé par le code
-- et accepté par le juge (ligne `redactions`, issue `ok`) peut être planifié en envoi réel, code `REDACTION`, sous `redaction_envoi` = `envoi` seulement.
-- 1. `envois.redaction_id` : la ligne `redactions` relue par son id juste avant l'envoi (jamais un texte gardé sur la ligne `envois`, comme `BASE`).
--    Sans clé étrangère : `redactions` reste retirable par le retour arrière de 0062 et purgeable à 90 jours ; une ligne absente à la relecture n'est pas envoyée.
-- 2. `envois_redaction` : une ligne `REDACTION` porte toujours son id de rédaction.
-- 3. `envois_redaction_unique` : une rédaction ne part qu'une fois.
-- 4. `etapes_conversation_modele` admet `REDACTION` : l'envoi est réservé dans la conversation du dossier comme tout envoi (store/conversations.ts reserverEnvoi).
-- Purement additive : aucune ligne existante n'a `redaction_id` ni le code `REDACTION`. AUCUNE insertion dans `parametres` (`redaction_envoi` reste `ombre`).
-- Retour arrière, à la main (après avoir vérifié qu'aucune ligne `REDACTION` n'existe) :
--   ALTER TABLE "etapes_conversation" DROP CONSTRAINT "etapes_conversation_modele";
--   ALTER TABLE "etapes_conversation" ADD CONSTRAINT "etapes_conversation_modele" CHECK ("code_modele" is null or "code_modele" ~ '^([TF][1-9][0-9]{0,2}|BASE)$');
--   DROP INDEX IF EXISTS "envois_redaction_unique";
--   ALTER TABLE "envois" DROP CONSTRAINT IF EXISTS "envois_redaction";
--   ALTER TABLE "envois" DROP COLUMN IF EXISTS "redaction_id";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1801450000000;
ALTER TABLE "envois" ADD COLUMN IF NOT EXISTS "redaction_id" integer;--> statement-breakpoint
ALTER TABLE "envois" ADD CONSTRAINT "envois_redaction" CHECK ("code_message" <> 'REDACTION' or "redaction_id" is not null);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "envois_redaction_unique" ON "envois" ("redaction_id") WHERE "redaction_id" is not null;--> statement-breakpoint
ALTER TABLE "etapes_conversation" DROP CONSTRAINT "etapes_conversation_modele";--> statement-breakpoint
ALTER TABLE "etapes_conversation" ADD CONSTRAINT "etapes_conversation_modele" CHECK ("code_modele" is null or "code_modele" ~ '^([TF][1-9][0-9]{0,2}|BASE|REDACTION)$');

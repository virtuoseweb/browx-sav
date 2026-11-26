-- Module Marketing, lot M3 (Simon, 2026-11-26 ; docs/application.md §3 ter, core/marketing-attribution.ts, core/marketing-reponses.ts, store/schema-marketing.ts) :
-- 1. marketing_destinataires : `fil_id`, fil Gmail rendu par l'envoi réel (messages.send), et `fil_releve`, historyId du fil la dernière fois que le
--    job a lu ses réponses. Aucun texte ni adresse : deux identifiants Gmail.
-- 2. marketing_oppositions : source `reponse` (désinscription demandée en réponse à un e-mail de campagne) ajoutée au CHECK.
-- 3. Table neuve `marketing_reponses` : un message de la cliente reçu dans le fil d'un e-mail de campagne (id Gmail, jamais son texte), sa date, et
--    si une demande de désinscription y a été lue.
-- 4. Table neuve `marketing_attributions` : par jour de Paris, campagne et mode (`reel` : envoi parti ; `ombre` : envoi simulé, ventes qui auraient été
--    attribuées), nombre de commandes attribuées et montant en centimes. Agrégats seulement : ni commande, ni cliente.
-- 5. Table neuve `marketing_attributions_jours` : jour de Paris relu dans Shopify, instant de la lecture et fenêtre d'attribution appliquée.
-- Additive hormis le CHECK des sources d'opposition remplacé ; AUCUNE insertion dans `parametres` : `marketing_attribution_jours` absent = 7 jours.
-- Retour arrière, à la main et jamais automatique (ventes attribuées, réponses relevées et fils des envois perdus ; les désinscriptions par réponse
-- restent des oppositions, la source devient `lien`) :
--   DROP TABLE IF EXISTS "marketing_attributions_jours";
--   DROP TABLE IF EXISTS "marketing_attributions";
--   DROP TABLE IF EXISTS "marketing_reponses";
--   UPDATE "marketing_oppositions" SET "source" = 'lien' WHERE "source" = 'reponse';
--   ALTER TABLE "marketing_oppositions" DROP CONSTRAINT IF EXISTS "marketing_oppositions_source";
--   ALTER TABLE "marketing_oppositions" ADD CONSTRAINT "marketing_oppositions_source" CHECK ("source" in ('lien', 'un_clic'));
--   ALTER TABLE "marketing_destinataires" DROP COLUMN IF EXISTS "fil_releve";
--   ALTER TABLE "marketing_destinataires" DROP COLUMN IF EXISTS "fil_id";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1799300000000;
ALTER TABLE "marketing_destinataires" ADD COLUMN IF NOT EXISTS "fil_id" text;--> statement-breakpoint
ALTER TABLE "marketing_destinataires" ADD COLUMN IF NOT EXISTS "fil_releve" text;--> statement-breakpoint
ALTER TABLE "marketing_destinataires" ADD CONSTRAINT "marketing_destinataires_fil" CHECK (("marketing_destinataires"."fil_id" is null or ("marketing_destinataires"."fil_id" ~ '^[0-9a-zA-Z_-]{1,64}$' and "marketing_destinataires"."issue" = 'envoye')) and ("marketing_destinataires"."fil_releve" is null or ("marketing_destinataires"."fil_releve" ~ '^[0-9]{1,30}$' and "marketing_destinataires"."fil_id" is not null)));--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "marketing_destinataires_fil_idx" ON "marketing_destinataires" USING btree ("fil_id");--> statement-breakpoint
ALTER TABLE "marketing_oppositions" DROP CONSTRAINT IF EXISTS "marketing_oppositions_source";--> statement-breakpoint
ALTER TABLE "marketing_oppositions" ADD CONSTRAINT "marketing_oppositions_source" CHECK ("marketing_oppositions"."source" in ('lien', 'un_clic', 'reponse'));--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "marketing_reponses" (
	"gmail_message" text PRIMARY KEY NOT NULL,
	"destinataire_id" integer NOT NULL REFERENCES "marketing_destinataires"("id"),
	"campagne_id" integer NOT NULL REFERENCES "marketing_campagnes"("id"),
	"fil_id" text NOT NULL,
	"recu_le" timestamp with time zone NOT NULL,
	"desinscription" boolean DEFAULT false NOT NULL,
	"releve_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketing_reponses_ids" CHECK ("marketing_reponses"."gmail_message" ~ '^[0-9a-zA-Z_-]{1,64}$' and "marketing_reponses"."fil_id" ~ '^[0-9a-zA-Z_-]{1,64}$')
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "marketing_reponses_campagne" ON "marketing_reponses" USING btree ("campagne_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "marketing_reponses_fil" ON "marketing_reponses" USING btree ("fil_id");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "marketing_attributions" (
	"jour" text NOT NULL,
	"campagne_id" integer NOT NULL REFERENCES "marketing_campagnes"("id"),
	"mode" text NOT NULL,
	"commandes" integer NOT NULL,
	"centimes" integer NOT NULL,
	"sans_montant" integer NOT NULL,
	"devise" text,
	CONSTRAINT "marketing_attributions_pk" PRIMARY KEY("jour","campagne_id","mode"),
	CONSTRAINT "marketing_attributions_jour" CHECK ("marketing_attributions"."jour" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
	CONSTRAINT "marketing_attributions_mode" CHECK ("marketing_attributions"."mode" in ('reel', 'ombre')),
	CONSTRAINT "marketing_attributions_nombres" CHECK ("marketing_attributions"."commandes" >= 1 and "marketing_attributions"."centimes" >= 0 and "marketing_attributions"."sans_montant" between 0 and "marketing_attributions"."commandes"),
	CONSTRAINT "marketing_attributions_devise" CHECK ("marketing_attributions"."devise" is null or "marketing_attributions"."devise" ~ '^[A-Z]{3}$')
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "marketing_attributions_campagne" ON "marketing_attributions" USING btree ("campagne_id");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "marketing_attributions_jours" (
	"jour" text PRIMARY KEY NOT NULL,
	"lu_le" timestamp with time zone NOT NULL,
	"fenetre_jours" integer NOT NULL,
	CONSTRAINT "marketing_attributions_jours_jour" CHECK ("marketing_attributions_jours"."jour" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
	CONSTRAINT "marketing_attributions_jours_fenetre" CHECK ("marketing_attributions_jours"."fenetre_jours" between 1 and 30)
);

-- Module Marketing (lot M1, Simon, 2026-11-24 : « outil d'envoi gmail avec quota 30 / jour […] campagne marketing avec des listes pré établit
-- pertinente pour augmenter les ventes de browx dans un écran différent des clientes SAV » ; docs/application.md §3 ter, store/schema-marketing.ts) :
-- 1. Table neuve `marketing_campagnes` : campagne écrite par l'équipe (intitulé, sujet, contenu : texte de l'équipe, sans donnée de cliente), liste
--    préétablie (code fermé), statut brouillon → planifiee → en_cours → terminee ou arretee, auteurs et dates.
-- 2. Table neuve `marketing_destinataires` : une cliente par identifiant Shopify et empreinte HMAC de son adresse (jamais l'adresse ni le nom), rang de
--    priorité, issue (en_attente, en_cours, envoye, simule, echec, exclu_<raison>) ; une seule ligne par cliente et par campagne (index unique).
-- 3. Table neuve `marketing_oppositions` : empreinte d'une adresse désinscrite, date, source (lien, un_clic).
-- Purement additive ; AUCUNE insertion dans `parametres` : `marketing_actif` absent = module coupé, `marketing_envoi` absent = ombre.
-- Retour arrière, à la main et jamais automatique (campagnes, destinataires et désinscriptions sont perdus ; exporter d'abord les oppositions) :
--   DROP TABLE IF EXISTS "marketing_oppositions";
--   DROP TABLE IF EXISTS "marketing_destinataires";
--   DROP TABLE IF EXISTS "marketing_campagnes";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1799100000000;
CREATE TABLE IF NOT EXISTS "marketing_campagnes" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY NOT NULL,
	"intitule" text NOT NULL,
	"liste" text NOT NULL,
	"sujet" text NOT NULL,
	"contenu" text NOT NULL,
	"statut" text DEFAULT 'brouillon' NOT NULL,
	"auteur" text NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"planifiee_le" timestamp with time zone,
	"planifiee_par" text,
	"terminee_le" timestamp with time zone,
	"arretee_le" timestamp with time zone,
	"arretee_par" text,
	"non_abonnees" integer,
	"partiel" boolean DEFAULT false NOT NULL,
	CONSTRAINT "marketing_campagnes_statut" CHECK ("marketing_campagnes"."statut" in ('brouillon', 'planifiee', 'en_cours', 'terminee', 'arretee')),
	CONSTRAINT "marketing_campagnes_liste" CHECK ("marketing_campagnes"."liste" in ('reachat', 'une_commande', 'meilleures', 'inactives', 'nouvelles_mois')),
	CONSTRAINT "marketing_campagnes_longueurs" CHECK (char_length("marketing_campagnes"."intitule") between 1 and 80 and char_length("marketing_campagnes"."sujet") between 1 and 150 and char_length("marketing_campagnes"."contenu") between 1 and 5000),
	CONSTRAINT "marketing_campagnes_auteurs" CHECK (char_length("marketing_campagnes"."auteur") <= 200 and ("marketing_campagnes"."planifiee_par" is null or char_length("marketing_campagnes"."planifiee_par") <= 200) and ("marketing_campagnes"."arretee_par" is null or char_length("marketing_campagnes"."arretee_par") <= 200)),
	CONSTRAINT "marketing_campagnes_planifiee" CHECK (("marketing_campagnes"."statut" = 'brouillon') = ("marketing_campagnes"."planifiee_le" is null)),
	CONSTRAINT "marketing_campagnes_non_abonnees" CHECK ("marketing_campagnes"."non_abonnees" is null or "marketing_campagnes"."non_abonnees" >= 0)
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "marketing_campagnes_statut_idx" ON "marketing_campagnes" USING btree ("statut");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "marketing_destinataires" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY NOT NULL,
	"campagne_id" integer NOT NULL REFERENCES "marketing_campagnes"("id"),
	"client_shopify" text NOT NULL,
	"empreinte" text,
	"rang" integer NOT NULL,
	"issue" text DEFAULT 'en_attente' NOT NULL,
	"detail" text,
	"reserve_le" timestamp with time zone,
	"traite_le" timestamp with time zone,
	"gmail_id" text,
	CONSTRAINT "marketing_destinataires_client" CHECK ("marketing_destinataires"."client_shopify" ~ '^[1-9][0-9]{0,19}$'),
	CONSTRAINT "marketing_destinataires_empreinte" CHECK ("marketing_destinataires"."empreinte" is null or "marketing_destinataires"."empreinte" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "marketing_destinataires_rang" CHECK ("marketing_destinataires"."rang" >= 0),
	CONSTRAINT "marketing_destinataires_issue" CHECK ("marketing_destinataires"."issue" in ('en_attente', 'en_cours', 'envoye', 'simule', 'echec') or "marketing_destinataires"."issue" ~ '^exclu_[a-z_]{1,40}$'),
	CONSTRAINT "marketing_destinataires_detail" CHECK ("marketing_destinataires"."detail" is null or "marketing_destinataires"."detail" ~ '^[a-z0-9_:]{1,80}$'),
	CONSTRAINT "marketing_destinataires_gmail" CHECK ("marketing_destinataires"."gmail_id" is null or "marketing_destinataires"."gmail_id" ~ '^[0-9a-zA-Z_-]{1,64}$'),
	CONSTRAINT "marketing_destinataires_reserve" CHECK (("marketing_destinataires"."issue" = 'en_attente') = ("marketing_destinataires"."reserve_le" is null) or "marketing_destinataires"."issue" like 'exclu_%')
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "marketing_destinataires_une_cliente" ON "marketing_destinataires" USING btree ("campagne_id", "client_shopify");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "marketing_destinataires_file" ON "marketing_destinataires" USING btree ("issue", "campagne_id", "rang");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "marketing_destinataires_empreinte_idx" ON "marketing_destinataires" USING btree ("empreinte", "reserve_le");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "marketing_oppositions" (
	"empreinte" text PRIMARY KEY NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"source" text NOT NULL,
	CONSTRAINT "marketing_oppositions_empreinte" CHECK ("marketing_oppositions"."empreinte" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "marketing_oppositions_source" CHECK ("marketing_oppositions"."source" in ('lien', 'un_clic'))
);

-- Réunion du 21/12 : deux tables, purement additives.
-- `factures_envoyees` (FACTURE-AUTO-1221, jobs/factures.ts) : une ligne par commande dont la facture est envoyée à la cliente quand la commande passe
-- « Traitée » (FULFILLED) dans Shopify. La ligne est réservée AVANT l'appel Gmail (clé primaire : jamais deux factures pour une commande). Aucune
-- adresse ni aucun nom : l'adresse est relue dans Shopify au moment de l'envoi.
-- `notes_dossiers` (NOTES-EQUIPE-1221) : notes internes de l'équipe sur une demande. Jamais envoyées à la cliente, jamais lues par le service ni par l'IA.
-- Retour arrière, à la main :
--   DROP TABLE IF EXISTS "factures_envoyees";
--   DROP TABLE IF EXISTS "notes_dossiers";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1801600000000;
CREATE TABLE IF NOT EXISTS "factures_envoyees" (
  "commande" text PRIMARY KEY NOT NULL,
  "etat" text NOT NULL,
  "detail" text,
  "gmail_id" text,
  "fil_id" text,
  "cree_le" timestamp with time zone DEFAULT now() NOT NULL,
  "maj_le" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "factures_envoyees_commande" CHECK ("commande" ~ '^#[A-Z0-9-]{1,20}$'),
  CONSTRAINT "factures_envoyees_etat" CHECK ("etat" in ('en_cours', 'envoyee', 'echec', 'sans_objet')),
  CONSTRAINT "factures_envoyees_detail" CHECK ("detail" is null or char_length("detail") <= 80)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "factures_envoyees_maj" ON "factures_envoyees" ("etat", "maj_le");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "factures_envoyees_fil" ON "factures_envoyees" ("fil_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "notes_dossiers" (
  "id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "dossier_id" integer NOT NULL REFERENCES "dossiers"("id"),
  "contenu" text NOT NULL,
  "cree_par" text NOT NULL,
  "cree_le" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "notes_dossiers_contenu" CHECK (char_length(btrim("contenu")) between 1 and 1000),
  CONSTRAINT "notes_dossiers_cree_par" CHECK (char_length("cree_par") between 1 and 200)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notes_dossiers_dossier" ON "notes_dossiers" ("dossier_id", "cree_le");

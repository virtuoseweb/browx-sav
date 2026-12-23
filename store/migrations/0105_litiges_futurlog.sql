-- Litiges Futurlog (LITIGES-FUTURLOG-1222) : une table, purement additive. Ce que le logisticien doit à Brow.X, ce qui a été réclamé, ce qui a été
-- réglé ; une ligne par commande et cause. Aucune donnée de cliente (ni nom, ni adresse, ni texte libre).
-- Retour arrière, à la main :
--   DROP TABLE IF EXISTS "litiges_futurlog";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1801700000000;
CREATE TABLE "litiges_futurlog" (
  "id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "commande" text NOT NULL,
  "dossier_id" integer REFERENCES "dossiers"("id"),
  "cause" text NOT NULL,
  "montant_centimes" integer,
  "etat" text DEFAULT 'a_reclamer' NOT NULL,
  "montant_regle_centimes" integer,
  "ticket_futurlog" text,
  "cree_par" text NOT NULL,
  "cree_le" timestamp with time zone DEFAULT now() NOT NULL,
  "maj_par" text NOT NULL,
  "maj_le" timestamp with time zone DEFAULT now() NOT NULL,
  "reclame_le" timestamp with time zone,
  "clos_le" timestamp with time zone,
  CONSTRAINT "litiges_futurlog_commande" CHECK ("commande" ~ '^#[A-Z0-9-]{1,20}$'),
  CONSTRAINT "litiges_futurlog_cause" CHECK ("cause" in ('colis_perdu', 'livre_non_recu', 'colis_abime', 'erreur_preparation', 'produit_manquant', 'autre')),
  CONSTRAINT "litiges_futurlog_etat" CHECK ("etat" in ('a_reclamer', 'reclame', 'accepte', 'refuse', 'regle', 'sans_suite')),
  CONSTRAINT "litiges_futurlog_montant" CHECK ("montant_centimes" is null or "montant_centimes" > 0),
  CONSTRAINT "litiges_futurlog_montant_regle" CHECK ("montant_regle_centimes" is null or ("montant_regle_centimes" >= 0 and "etat" = 'regle')),
  CONSTRAINT "litiges_futurlog_ticket" CHECK ("ticket_futurlog" is null or "ticket_futurlog" ~ '^[0-9]{1,12}$'),
  CONSTRAINT "litiges_futurlog_auteurs" CHECK (char_length("cree_par") between 1 and 200 and char_length("maj_par") between 1 and 200)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "litiges_futurlog_commande_cause" ON "litiges_futurlog" ("commande", "cause");
--> statement-breakpoint
CREATE INDEX "litiges_futurlog_dossier" ON "litiges_futurlog" ("dossier_id");

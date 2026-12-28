-- Brouillons de renvoi dans Shopify (RENVOI-ARTICLES-1228) : une table, purement additive. Une ligne par brouillon demandé par une personne : la commande
-- d'origine, les articles (référence et quantité), qui l'a demandé, où en est la création. Jamais une adresse, un nom, ni un texte de Shopify.
-- Retour arrière, à la main :
--   DROP TABLE IF EXISTS "brouillons_renvoi";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1801790000000;
CREATE TABLE "brouillons_renvoi" (
  "id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "dossier_id" integer NOT NULL REFERENCES "dossiers"("id") ON DELETE CASCADE,
  "commande" text NOT NULL,
  "lignes" jsonb NOT NULL,
  "cle" text NOT NULL,
  "etat" text DEFAULT 'demande' NOT NULL,
  "demande_par" text NOT NULL,
  "demande_le" timestamp with time zone DEFAULT now() NOT NULL,
  "tente_le" timestamp with time zone,
  "brouillon_shopify" text,
  "code" text,
  CONSTRAINT "brouillons_renvoi_commande" CHECK ("commande" ~ '^#[0-9]{4,7}$'),
  CONSTRAINT "brouillons_renvoi_lignes" CHECK (jsonb_typeof("lignes") = 'array' and jsonb_array_length("lignes") between 1 and 50),
  CONSTRAINT "brouillons_renvoi_cle" CHECK ("cle" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "brouillons_renvoi_etat" CHECK ("etat" in ('demande', 'en_cours', 'cree', 'refuse', 'ambigu')),
  CONSTRAINT "brouillons_renvoi_auteur" CHECK (char_length("demande_par") between 1 and 200),
  CONSTRAINT "brouillons_renvoi_cree" CHECK (("etat" = 'cree') = ("brouillon_shopify" is not null) and ("brouillon_shopify" is null or "brouillon_shopify" ~ '^[0-9]{1,20}$')),
  CONSTRAINT "brouillons_renvoi_code" CHECK ("code" is null or "code" ~ '^[A-Za-z0-9_]{1,60}$')
);
--> statement-breakpoint
CREATE UNIQUE INDEX "brouillons_renvoi_en_attente" ON "brouillons_renvoi" ("commande", "cle") WHERE "etat" in ('demande', 'en_cours');
--> statement-breakpoint
CREATE INDEX "brouillons_renvoi_dossier" ON "brouillons_renvoi" ("dossier_id");

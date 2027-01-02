-- Documents joints par l'équipe (DOCUMENTS-EQUIPE-1228) : deux tables, purement additif. `documents_equipe` : la liste que l'équipe tient elle-même, octets compris
-- (4 Mo par document). `envois_manuels_pieces` : empreinte, type et taille de chaque fichier joint à une réponse de l'équipe, pour que le passage n'envoie que ce
-- qu'elle a choisi ; jamais le nom ni les octets. Aucun lien entre les deux : retirer un document ne change rien à une réponse qui attend.
-- Retour arrière, à la main :
--   DROP TABLE IF EXISTS "envois_manuels_pieces";
--   DROP TABLE IF EXISTS "documents_equipe";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1801770000000;
CREATE TABLE "documents_equipe" (
  "id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "titre" text NOT NULL,
  "type" text NOT NULL,
  "taille" integer NOT NULL,
  "contenu" bytea NOT NULL,
  "ajoute_par" text NOT NULL,
  "ajoute_le" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "documents_equipe_titre" CHECK (char_length(btrim("titre")) between 1 and 80),
  CONSTRAINT "documents_equipe_type" CHECK ("type" ~ '^[a-z]+/[a-z0-9.+-]{1,100}$'),
  CONSTRAINT "documents_equipe_taille" CHECK ("taille" between 1 and 4000000 and octet_length("contenu") = "taille"),
  CONSTRAINT "documents_equipe_ajoute_par" CHECK (char_length("ajoute_par") between 1 and 200)
);
--> statement-breakpoint
CREATE TABLE "envois_manuels_pieces" (
  "envoi_manuel_id" integer NOT NULL REFERENCES "envois_manuels"("id") ON DELETE CASCADE,
  "sha256" text NOT NULL,
  "type" text NOT NULL,
  "taille" integer NOT NULL,
  CONSTRAINT "envois_manuels_pieces_pk" PRIMARY KEY ("envoi_manuel_id", "sha256"),
  CONSTRAINT "envois_manuels_pieces_sha256" CHECK ("sha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "envois_manuels_pieces_type" CHECK ("type" ~ '^[a-z]+/[a-z0-9.+-]{1,100}$'),
  CONSTRAINT "envois_manuels_pieces_taille" CHECK ("taille" between 1 and 4000000)
);

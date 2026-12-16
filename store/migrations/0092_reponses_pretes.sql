-- Réponse prête à l'ouverture de chaque demande (REPONSE-PRETE-1216, accord de Brow.X du 2026-12-15 à 22 h 56, « oui accord », idées 1 et 2 de l'audit IA) :
-- le passage prépare un brouillon pour chaque demande qui attend l'équipe, gardé ici en gabarit ({prenom}, {commande} remplis à l'affichage), avec les
-- passages à vérifier (dates, montants, remboursement, promesses) surlignés au lieu d'être refusés. Une personne le relit et l'envoie : rien ne part seul.
-- Une ligne par dossier, remplacée quand la cliente réécrit (empreinte). Purgée avec les fils gardés. Purement additive.
-- Retour arrière, à la main :
--   DROP TABLE IF EXISTS "reponses_pretes";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1801050000000;
CREATE TABLE IF NOT EXISTS "reponses_pretes" (
	"dossier_id" integer PRIMARY KEY NOT NULL REFERENCES "dossiers"("id"),
	"fil_id" text NOT NULL,
	"empreinte" text NOT NULL,
	"gabarit" text NOT NULL,
	"a_verifier" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"version" text NOT NULL,
	"passage_id" integer REFERENCES "passages"("id"),
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reponses_pretes_gabarit" CHECK (char_length("reponses_pretes"."gabarit") between 1 and 2000),
	CONSTRAINT "reponses_pretes_empreinte" CHECK ("reponses_pretes"."empreinte" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "reponses_pretes_a_verifier" CHECK (jsonb_typeof("reponses_pretes"."a_verifier") = 'array')
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "reponses_pretes_cree" ON "reponses_pretes" USING btree ("cree_le");

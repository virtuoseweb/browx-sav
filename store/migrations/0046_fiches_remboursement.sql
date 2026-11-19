-- H9, tranche 5 : fiche de feu vert du remboursement (store/schema-remboursements.ts, core/remboursement.ts). Le service prépare la fiche ; une personne la
-- valide ou la refuse, rembourse elle-même dans Shopify, puis dit « Je l'ai fait ». Aucune écriture vers Shopify. Fiche simulée (ombre) : jamais un geste.
-- Retour arrière, à la main et jamais automatique (les fiches écrites sont perdues) :
--   DROP TABLE IF EXISTS "fiches_remboursement";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1796600000000;
CREATE TABLE IF NOT EXISTS "fiches_remboursement" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "fiches_remboursement_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"dossier_id" integer NOT NULL REFERENCES "dossiers"("id"),
	"commande" text NOT NULL,
	"regle" text NOT NULL,
	"simulee" boolean NOT NULL,
	"etat" text DEFAULT 'a_valider' NOT NULL,
	"montant_propose_centimes" integer,
	"total_paye_centimes" integer,
	"deja_rembourse_centimes" integer,
	"manques" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"validee_par" text,
	"validee_le" timestamp with time zone,
	"refusee_par" text,
	"refusee_le" timestamp with time zone,
	"motif_refus" text,
	"faite_par" text,
	"faite_le" timestamp with time zone,
	CONSTRAINT "fiches_remboursement_commande_regle" UNIQUE("commande","regle","simulee"),
	CONSTRAINT "fiches_remboursement_commande" CHECK ("commande" ~ '^#[0-9]{4,7}$'),
	CONSTRAINT "fiches_remboursement_regle" CHECK ("regle" in ('annulation_avant_expedition', 'perte_choix', 'point_relais_trop_tard', 'non_retire_revenu', 'retractation_refus', 'erreur_produit_gardee', 'produit_endommage', 'express_retard', 'sans_regle')),
	CONSTRAINT "fiches_remboursement_etat" CHECK ("etat" in ('a_valider', 'a_faire_shopify', 'faite', 'refusee')),
	CONSTRAINT "fiches_remboursement_montants" CHECK (coalesce("montant_propose_centimes", 0) >= 0 and coalesce("total_paye_centimes", 0) >= 0 and coalesce("deja_rembourse_centimes", 0) >= 0),
	CONSTRAINT "fiches_remboursement_sans_regle" CHECK ("regle" <> 'sans_regle' or "montant_propose_centimes" is null),
	CONSTRAINT "fiches_remboursement_manques" CHECK (coalesce(jsonb_typeof("manques") = 'array' and jsonb_array_length("manques") <= 11 and "manques" <@ jsonb_build_array('total_paye', 'port_initial', 'produits', 'frais_retour_pays', 'prix_ligne', 'difference_prix', 'ligne_expedition', 'deja_rembourse', 'depasse_le_reste', 'montant_negatif', 'deja_rembourse_partiel'), false)),
	CONSTRAINT "fiches_remboursement_simulee" CHECK (not "simulee" or "etat" = 'a_valider'),
	CONSTRAINT "fiches_remboursement_auteurs" CHECK (coalesce(char_length("validee_par"), 1) between 1 and 200 and coalesce(char_length("refusee_par"), 1) between 1 and 200 and coalesce(char_length("faite_par"), 1) between 1 and 200),
	CONSTRAINT "fiches_remboursement_motif" CHECK ("motif_refus" is null or char_length("motif_refus") between 3 and 500),
	CONSTRAINT "fiches_remboursement_traces" CHECK (case "etat"
    when 'a_valider' then "validee_par" is null and "validee_le" is null and "refusee_par" is null and "refusee_le" is null and "motif_refus" is null and "faite_par" is null and "faite_le" is null
    when 'a_faire_shopify' then "validee_par" is not null and "validee_le" is not null and "refusee_par" is null and "refusee_le" is null and "motif_refus" is null and "faite_par" is null and "faite_le" is null
    when 'faite' then "validee_par" is not null and "validee_le" is not null and "refusee_par" is null and "refusee_le" is null and "motif_refus" is null and "faite_par" is not null and "faite_le" is not null
    when 'refusee' then "validee_par" is null and "validee_le" is null and "refusee_par" is not null and "refusee_le" is not null and "motif_refus" is not null and "faite_par" is null and "faite_le" is null
    else false end)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "fiches_remboursement_ouverte" ON "fiches_remboursement" ("commande", "simulee") WHERE "etat" in ('a_valider', 'a_faire_shopify');--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "fiches_remboursement_dossier" ON "fiches_remboursement" ("dossier_id");

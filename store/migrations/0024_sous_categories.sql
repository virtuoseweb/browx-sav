CREATE TABLE "sous_categories" (
	"decision_id" integer PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"sous_categorie" text,
	"intention" text,
	"modele" text,
	"tokens_entree" integer,
	"tokens_sortie" integer,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sous_categories_source" CHECK ("sous_categories"."source" in ('ia', 'ombre')),
	CONSTRAINT "sous_categories_ia" CHECK ("sous_categories"."source" <> 'ia' or ("sous_categories"."sous_categorie" in ('spam', 'demarchage_commercial', 'partenariat_influence', 'candidature', 'remerciement', 'question_produit', 'revendeur_pro', 'fournisseur_ou_prestataire', 'autre') and "sous_categories"."intention" is null)),
	CONSTRAINT "sous_categories_ombre" CHECK ("sous_categories"."source" <> 'ombre' or ("sous_categories"."intention" in ('suivi_colis', 'livre_non_recu', 'retractation', 'erreur_preparation', 'produit_defectueux', 'annulation', 'modification', 'facture', 'point_relais', 'autre_sav', 'hors_perimetre', 'sans_demande', 'suivi_retour') and "sous_categories"."sous_categorie" is null))
);
--> statement-breakpoint
ALTER TABLE "sous_categories" ADD CONSTRAINT "sous_categories_decision_id_decisions_id_fk" FOREIGN KEY ("decision_id") REFERENCES "public"."decisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sous_categories_cree_le" ON "sous_categories" USING btree ("cree_le");--> statement-breakpoint
INSERT INTO "sous_categories" ("decision_id", "source", "intention")
SELECT "decision_id", 'ombre', coalesce("intention_a", "intention_b") FROM "routes_ombre"
WHERE coalesce("intention_a", "intention_b") IN ('suivi_colis', 'livre_non_recu', 'retractation', 'erreur_preparation', 'produit_defectueux', 'annulation', 'modification', 'facture', 'point_relais', 'hors_perimetre', 'suivi_retour')
ON CONFLICT ("decision_id") DO NOTHING;

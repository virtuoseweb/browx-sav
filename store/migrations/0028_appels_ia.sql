CREATE TABLE "appels_ia" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "appels_ia_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"le" timestamp with time zone DEFAULT now() NOT NULL,
	"usage" text NOT NULL,
	"modele" text NOT NULL,
	"jetons_entree" integer DEFAULT 0 NOT NULL,
	"jetons_cache_ecriture" integer DEFAULT 0 NOT NULL,
	"jetons_cache_lecture" integer DEFAULT 0 NOT NULL,
	"jetons_sortie" integer DEFAULT 0 NOT NULL,
	"cout_usd" numeric(14, 6) NOT NULL,
	"version_tarif" text NOT NULL,
	"passage_id" integer,
	CONSTRAINT "appels_ia_usage" CHECK ("appels_ia"."usage" in ('tri_A', 'tri_B', 'sous_categorie', 'enquete', 'agent', 'juge', 'evaluation', 'autre')),
	CONSTRAINT "appels_ia_jetons" CHECK ("appels_ia"."jetons_entree" >= 0 and "appels_ia"."jetons_cache_ecriture" >= 0 and "appels_ia"."jetons_cache_lecture" >= 0 and "appels_ia"."jetons_sortie" >= 0),
	CONSTRAINT "appels_ia_cout" CHECK ("appels_ia"."cout_usd" >= 0)
);
--> statement-breakpoint
ALTER TABLE "appels_ia" ADD CONSTRAINT "appels_ia_passage_id_passages_id_fk" FOREIGN KEY ("passage_id") REFERENCES "public"."passages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "appels_ia_le" ON "appels_ia" USING btree ("le");--> statement-breakpoint
CREATE INDEX "appels_ia_passage" ON "appels_ia" USING btree ("passage_id");

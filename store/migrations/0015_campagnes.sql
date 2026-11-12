CREATE TABLE "campagnes" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "campagnes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"type" text NOT NULL,
	"auteur" text NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"criteres" jsonb NOT NULL,
	"empreinte" text,
	"nb_cibles" integer NOT NULL,
	"statut" text DEFAULT 'en_cours' NOT NULL,
	CONSTRAINT "campagnes_type" CHECK ("campagnes"."type" in ('message', 'relance')),
	CONSTRAINT "campagnes_statut" CHECK ("campagnes"."statut" in ('en_cours', 'terminee')),
	CONSTRAINT "campagnes_auteur_court" CHECK (char_length("campagnes"."auteur") <= 200),
	CONSTRAINT "campagnes_nb_cibles" CHECK ("campagnes"."nb_cibles" between 1 and 50),
	CONSTRAINT "campagnes_empreinte" CHECK (("campagnes"."type" = 'message') = ("campagnes"."empreinte" is not null) and ("campagnes"."empreinte" is null or char_length("campagnes"."empreinte") <= 128))
);
--> statement-breakpoint
CREATE TABLE "campagnes_cibles" (
	"campagne_id" integer NOT NULL,
	"dossier_id" integer NOT NULL,
	"fil_id" text NOT NULL,
	"issue" text,
	"maj_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "campagnes_cibles_campagne_id_fil_id_pk" PRIMARY KEY("campagne_id","fil_id"),
	CONSTRAINT "campagnes_cibles_issue" CHECK ("campagnes_cibles"."issue" ~ '^[a-z0-9_:]{1,80}$')
);
--> statement-breakpoint
ALTER TABLE "envois_manuels" ADD COLUMN "campagne_id" integer;--> statement-breakpoint
ALTER TABLE "campagnes_cibles" ADD CONSTRAINT "campagnes_cibles_campagne_id_campagnes_id_fk" FOREIGN KEY ("campagne_id") REFERENCES "public"."campagnes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campagnes_cibles" ADD CONSTRAINT "campagnes_cibles_dossier_id_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."dossiers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campagnes_cibles" ADD CONSTRAINT "campagnes_cibles_fil_id_fils_id_fk" FOREIGN KEY ("fil_id") REFERENCES "public"."fils"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "campagnes_cree_le" ON "campagnes" USING btree ("cree_le");--> statement-breakpoint
CREATE INDEX "campagnes_cibles_dossier" ON "campagnes_cibles" USING btree ("dossier_id");--> statement-breakpoint
ALTER TABLE "envois_manuels" ADD CONSTRAINT "envois_manuels_campagne_id_campagnes_id_fk" FOREIGN KEY ("campagne_id") REFERENCES "public"."campagnes"("id") ON DELETE no action ON UPDATE no action;
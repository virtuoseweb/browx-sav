CREATE TABLE "envois_manuels" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "envois_manuels_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"fil_id" text NOT NULL,
	"dossier_id" integer,
	"auteur" text NOT NULL,
	"message_gmail" text NOT NULL,
	"demandeur_hache" text NOT NULL,
	"brouillon_id" text,
	"empreinte" text NOT NULL,
	"message_id" text NOT NULL,
	"statut" text DEFAULT 'brouillon_prevu' NOT NULL,
	"detail" text,
	"annule_par" text,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"envoye_le" timestamp with time zone,
	"gmail_message_id" text,
	CONSTRAINT "envois_manuels_message_id" UNIQUE("message_id"),
	CONSTRAINT "envois_manuels_statut" CHECK ("envois_manuels"."statut" in ('brouillon_prevu', 'planifie', 'prevu', 'envoye', 'ambigu', 'echec', 'annule')),
	CONSTRAINT "envois_manuels_auteur_court" CHECK (char_length("envois_manuels"."auteur") <= 200),
	CONSTRAINT "envois_manuels_detail_court" CHECK (char_length("envois_manuels"."detail") <= 200),
	CONSTRAINT "envois_manuels_annule_par_court" CHECK (char_length("envois_manuels"."annule_par") <= 200)
);
--> statement-breakpoint
ALTER TABLE "envois_manuels" ADD CONSTRAINT "envois_manuels_fil_id_fils_id_fk" FOREIGN KEY ("fil_id") REFERENCES "public"."fils"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "envois_manuels" ADD CONSTRAINT "envois_manuels_dossier_id_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."dossiers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "envois_manuels_fil" ON "envois_manuels" USING btree ("fil_id");--> statement-breakpoint
CREATE INDEX "envois_manuels_statut" ON "envois_manuels" USING btree ("statut");--> statement-breakpoint
CREATE UNIQUE INDEX "envois_manuels_une_en_attente" ON "envois_manuels" USING btree ("fil_id") WHERE "envois_manuels"."statut" in ('brouillon_prevu', 'planifie', 'prevu');
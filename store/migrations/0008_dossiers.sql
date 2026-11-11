CREATE TABLE "dossiers" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "dossiers_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"demandeur_hache" text,
	"commande" text,
	"flux" text,
	"etat" text DEFAULT 'NOUVEAU' NOT NULL,
	"ouvert_le" timestamp with time zone DEFAULT now() NOT NULL,
	"maj_le" timestamp with time zone DEFAULT now() NOT NULL,
	"clos_le" timestamp with time zone,
	CONSTRAINT "dossiers_etat" CHECK ("dossiers"."etat" in ('NOUVEAU', 'AUTO', 'HUMAIN', 'CLOS', 'EN_ATTENTE_NUMERO_COMMANDE', 'JUSTIFICATIFS_DEMANDES', 'ATTESTATION_ATTENDUE', 'EN_ATTENTE_PRECISION', 'VALIDE_HUMAIN'))
);
--> statement-breakpoint
CREATE TABLE "dossiers_fils" (
	"dossier_id" integer NOT NULL,
	"fil_id" text NOT NULL,
	CONSTRAINT "dossiers_fils_dossier_id_fil_id_pk" PRIMARY KEY("dossier_id","fil_id")
);
--> statement-breakpoint
ALTER TABLE "decisions" ADD COLUMN "dossier_id" integer;--> statement-breakpoint
ALTER TABLE "envois" ADD COLUMN "dossier_id" integer;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "dossier_id" integer;--> statement-breakpoint
ALTER TABLE "dossiers_fils" ADD CONSTRAINT "dossiers_fils_dossier_id_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."dossiers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dossiers_fils" ADD CONSTRAINT "dossiers_fils_fil_id_fils_id_fk" FOREIGN KEY ("fil_id") REFERENCES "public"."fils"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dossiers_demandeur" ON "dossiers" USING btree ("demandeur_hache");--> statement-breakpoint
CREATE INDEX "dossiers_commande" ON "dossiers" USING btree ("commande");--> statement-breakpoint
CREATE INDEX "dossiers_fils_fil" ON "dossiers_fils" USING btree ("fil_id");--> statement-breakpoint
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_dossier_id_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."dossiers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "envois" ADD CONSTRAINT "envois_dossier_id_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."dossiers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_dossier_id_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."dossiers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "decisions_dossier" ON "decisions" USING btree ("dossier_id");--> statement-breakpoint
CREATE INDEX "envois_dossier" ON "envois" USING btree ("dossier_id");--> statement-breakpoint
CREATE INDEX "tickets_dossier" ON "tickets" USING btree ("dossier_id");
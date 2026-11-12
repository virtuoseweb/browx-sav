CREATE TABLE "modeles_versions" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "modeles_versions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"code" text NOT NULL,
	"contenu" text NOT NULL,
	"empreinte" text NOT NULL,
	"auteur" text NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"active" boolean DEFAULT false NOT NULL,
	CONSTRAINT "modeles_versions_code" CHECK ("modeles_versions"."code" in ('T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'F1', 'F2', 'F3', 'F4', 'F5')),
	CONSTRAINT "modeles_versions_auteur_court" CHECK (char_length("modeles_versions"."auteur") <= 200),
	CONSTRAINT "modeles_versions_contenu_borne" CHECK (char_length("modeles_versions"."contenu") between 1 and 20000),
	CONSTRAINT "modeles_versions_empreinte" CHECK ("modeles_versions"."empreinte" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "brouillons" ADD COLUMN "modele_empreinte" text;--> statement-breakpoint
ALTER TABLE "envois" ADD COLUMN "modele_empreinte" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "modele_empreinte" text;--> statement-breakpoint
ALTER TABLE "tickets_simules" ADD COLUMN "modele_empreinte" text;--> statement-breakpoint
CREATE UNIQUE INDEX "modeles_versions_une_active" ON "modeles_versions" USING btree ("code") WHERE "modeles_versions"."active";--> statement-breakpoint
CREATE INDEX "modeles_versions_code" ON "modeles_versions" USING btree ("code","id");
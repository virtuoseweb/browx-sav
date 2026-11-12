CREATE TABLE "etats_futurlog" (
	"commande" text PRIMARY KEY NOT NULL,
	"expeditions" jsonb NOT NULL,
	"vu_le" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "journal_reglages" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "journal_reglages_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"le" timestamp with time zone DEFAULT now() NOT NULL,
	"auteur" text NOT NULL,
	"cle" text NOT NULL,
	"avant" text,
	"apres" text NOT NULL,
	"motif" text,
	CONSTRAINT "journal_reglages_auteur_court" CHECK (char_length("journal_reglages"."auteur") <= 200),
	CONSTRAINT "journal_reglages_motif_court" CHECK (char_length("journal_reglages"."motif") <= 200)
);
--> statement-breakpoint
CREATE INDEX "journal_reglages_le" ON "journal_reglages" USING btree ("le");
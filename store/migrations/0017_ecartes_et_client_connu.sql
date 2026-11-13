CREATE TABLE "ecartes" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ecartes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"passage_id" integer NOT NULL,
	"fil_id" text NOT NULL,
	"message_gmail" text NOT NULL,
	"raison" text NOT NULL,
	"vu_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ecartes_fil_message" UNIQUE("fil_id","message_gmail"),
	CONSTRAINT "ecartes_raison" CHECK ("ecartes"."raison" in ('vide', 'propre_adresse', 'rebond', 'reponse_automatique')),
	CONSTRAINT "ecartes_ids_courts" CHECK (char_length("ecartes"."fil_id") <= 100 and char_length("ecartes"."message_gmail") <= 100)
);
--> statement-breakpoint
ALTER TABLE "decisions" ADD COLUMN "client_connu" boolean;--> statement-breakpoint
ALTER TABLE "ecartes" ADD CONSTRAINT "ecartes_passage_id_passages_id_fk" FOREIGN KEY ("passage_id") REFERENCES "public"."passages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ecartes_vu_le" ON "ecartes" USING btree ("vu_le");
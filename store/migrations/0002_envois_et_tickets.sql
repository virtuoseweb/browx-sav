CREATE TABLE "envois" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "envois_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"passage_id" integer NOT NULL,
	"decision_id" integer NOT NULL,
	"fil_id" text NOT NULL,
	"message_gmail" text NOT NULL,
	"code_message" text NOT NULL,
	"modele" text NOT NULL,
	"message_id" text NOT NULL,
	"statut" text DEFAULT 'prevu' NOT NULL,
	"detail" text,
	"gmail_message_id" text,
	"empreinte" text,
	"demandeur_hache" text,
	"commande" text,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"envoye_le" timestamp with time zone,
	CONSTRAINT "envois_message_id" UNIQUE("message_id"),
	CONSTRAINT "envois_fil_code" UNIQUE("fil_id","code_message"),
	CONSTRAINT "envois_statut" CHECK ("envois"."statut" in ('prevu', 'envoye', 'ambigu', 'echec')),
	CONSTRAINT "envois_detail_court" CHECK (char_length("envois"."detail") <= 200)
);
--> statement-breakpoint
CREATE TABLE "tickets" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "tickets_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"passage_id" integer NOT NULL,
	"decision_id" integer NOT NULL,
	"commande" text NOT NULL,
	"code_action" text NOT NULL,
	"ticket_futurlog" text,
	"log_id" text,
	"statut" text DEFAULT 'prevu' NOT NULL,
	"detail" text,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"resultat_le" timestamp with time zone,
	CONSTRAINT "tickets_commande_code" UNIQUE("commande","code_action"),
	CONSTRAINT "tickets_statut" CHECK ("tickets"."statut" in ('prevu', 'cree', 'ambigu', 'echec')),
	CONSTRAINT "tickets_code_action" CHECK ("tickets"."code_action" in ('F1', 'F2', 'F3', 'F4', 'F5')),
	CONSTRAINT "tickets_detail_court" CHECK (char_length("tickets"."detail") <= 200)
);
--> statement-breakpoint
ALTER TABLE "envois" ADD CONSTRAINT "envois_passage_id_passages_id_fk" FOREIGN KEY ("passage_id") REFERENCES "public"."passages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "envois" ADD CONSTRAINT "envois_decision_id_decisions_id_fk" FOREIGN KEY ("decision_id") REFERENCES "public"."decisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "envois" ADD CONSTRAINT "envois_fil_id_fils_id_fk" FOREIGN KEY ("fil_id") REFERENCES "public"."fils"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_passage_id_passages_id_fk" FOREIGN KEY ("passage_id") REFERENCES "public"."passages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_decision_id_decisions_id_fk" FOREIGN KEY ("decision_id") REFERENCES "public"."decisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "envois_demandeur" ON "envois" USING btree ("demandeur_hache");--> statement-breakpoint
CREATE INDEX "envois_commande" ON "envois" USING btree ("commande");
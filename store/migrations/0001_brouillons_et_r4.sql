CREATE TABLE "brouillons" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "brouillons_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"passage_id" integer NOT NULL,
	"decision_id" integer NOT NULL,
	"fil_id" text NOT NULL,
	"message_gmail" text NOT NULL,
	"code_message" text NOT NULL,
	"modele" text NOT NULL,
	"brouillon_gmail_id" text,
	"statut" text NOT NULL,
	"detail" text,
	"empreinte" text,
	"fil_gmail_cree" text,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"supprime_le" timestamp with time zone,
	CONSTRAINT "brouillons_gmail_id" UNIQUE("brouillon_gmail_id"),
	CONSTRAINT "brouillons_statut" CHECK ("brouillons"."statut" in ('cree', 'variable_manquante', 'erreur', 'supprime', 'envoye')),
	CONSTRAINT "brouillons_detail_court" CHECK (char_length("brouillons"."detail") <= 200)
);
--> statement-breakpoint
CREATE TABLE "tickets_simules" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "tickets_simules_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"passage_id" integer NOT NULL,
	"decision_id" integer NOT NULL,
	"code_action" text NOT NULL,
	"commande" text NOT NULL,
	"modele" text,
	"pieces" integer DEFAULT 0 NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tickets_test" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "tickets_test_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"ticket_futurlog" text NOT NULL,
	"code_action" text NOT NULL,
	"commande" text NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"reponse_envoyee_le" timestamp with time zone,
	"statut_constate" text,
	CONSTRAINT "tickets_test_ticket" UNIQUE("ticket_futurlog"),
	CONSTRAINT "tickets_test_statut_court" CHECK (char_length("tickets_test"."statut_constate") <= 200)
);
--> statement-breakpoint
ALTER TABLE "decisions" ADD COLUMN "numeros_extraits" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "decisions" ADD COLUMN "demandeur_hache" text;--> statement-breakpoint
ALTER TABLE "decisions" ADD COLUMN "variante" text;--> statement-breakpoint
ALTER TABLE "decisions" ADD COLUMN "modele" text;--> statement-breakpoint
ALTER TABLE "decisions" ADD COLUMN "prenom_present" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "fils" ADD COLUMN "echecs" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "brouillons" ADD CONSTRAINT "brouillons_passage_id_passages_id_fk" FOREIGN KEY ("passage_id") REFERENCES "public"."passages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brouillons" ADD CONSTRAINT "brouillons_decision_id_decisions_id_fk" FOREIGN KEY ("decision_id") REFERENCES "public"."decisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brouillons" ADD CONSTRAINT "brouillons_fil_id_fils_id_fk" FOREIGN KEY ("fil_id") REFERENCES "public"."fils"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets_simules" ADD CONSTRAINT "tickets_simules_passage_id_passages_id_fk" FOREIGN KEY ("passage_id") REFERENCES "public"."passages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets_simules" ADD CONSTRAINT "tickets_simules_decision_id_decisions_id_fk" FOREIGN KEY ("decision_id") REFERENCES "public"."decisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "brouillons_decision" ON "brouillons" USING btree ("decision_id");--> statement-breakpoint
CREATE INDEX "decisions_demandeur" ON "decisions" USING btree ("demandeur_hache");--> statement-breakpoint
ALTER TABLE "passages" ADD CONSTRAINT "passages_mode" CHECK ("passages"."mode" in ('ombre', 'brouillon'));
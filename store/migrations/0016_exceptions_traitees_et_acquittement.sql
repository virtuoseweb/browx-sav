CREATE TABLE "exceptions_traitees" (
	"decision_id" integer PRIMARY KEY NOT NULL,
	"traitee_le" timestamp with time zone DEFAULT now() NOT NULL,
	"traitee_par" text NOT NULL,
	CONSTRAINT "exceptions_traitees_par_court" CHECK (char_length("exceptions_traitees"."traitee_par") <= 200)
);
--> statement-breakpoint
ALTER TABLE "alertes" ADD COLUMN "acquittee_par" text;--> statement-breakpoint
ALTER TABLE "exceptions_traitees" ADD CONSTRAINT "exceptions_traitees_decision_id_decisions_id_fk" FOREIGN KEY ("decision_id") REFERENCES "public"."decisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alertes" ADD CONSTRAINT "alertes_acquittee_par_court" CHECK (char_length("alertes"."acquittee_par") <= 200);
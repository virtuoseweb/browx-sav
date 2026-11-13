CREATE TABLE "essais_ombre" (
	"decision_id" integer PRIMARY KEY NOT NULL,
	"essais" integer NOT NULL,
	"derniere_tentative" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "essais_ombre_positifs" CHECK ("essais_ombre"."essais" > 0)
);
--> statement-breakpoint
CREATE TABLE "routes_ombre" (
	"decision_id" integer PRIMARY KEY NOT NULL,
	"fil_id" text NOT NULL,
	"message_gmail" text NOT NULL,
	"meme_message" boolean NOT NULL,
	"version_decision" text NOT NULL,
	"version_ombre" text NOT NULL,
	"passage_id" integer NOT NULL,
	"route" text NOT NULL,
	"route_aujourdhui" text NOT NULL,
	"code_message" text,
	"motif" text NOT NULL,
	"regle" text NOT NULL,
	"flux" text,
	"intention_a" text,
	"intention_b" text,
	"tokens_entree" integer,
	"tokens_sortie" integer,
	"sans_classifieur" boolean NOT NULL,
	"reponse_equipe_gmail_id" text,
	"reponse_equipe_le" timestamp with time zone,
	"source" text NOT NULL,
	"calcule_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "routes_ombre_route" CHECK ("routes_ombre"."route" in ('flux_1_A2', 'flux_1_C', 'flux_2', 'flux_3', 'flux_4', 'modele_brow_x', 'exception', 'aucune_action')),
	CONSTRAINT "routes_ombre_route_aujourdhui" CHECK ("routes_ombre"."route_aujourdhui" in ('flux_1_A2', 'flux_1_C', 'flux_2', 'flux_3', 'flux_4', 'modele_brow_x', 'exception', 'aucune_action')),
	CONSTRAINT "routes_ombre_source" CHECK ("routes_ombre"."source" in ('chaine', 'rattrapage')),
	CONSTRAINT "routes_ombre_reponse_courte" CHECK (char_length("routes_ombre"."reponse_equipe_gmail_id") <= 100)
);
--> statement-breakpoint
ALTER TABLE "essais_ombre" ADD CONSTRAINT "essais_ombre_decision_id_decisions_id_fk" FOREIGN KEY ("decision_id") REFERENCES "public"."decisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "routes_ombre" ADD CONSTRAINT "routes_ombre_decision_id_decisions_id_fk" FOREIGN KEY ("decision_id") REFERENCES "public"."decisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "routes_ombre" ADD CONSTRAINT "routes_ombre_fil_id_fils_id_fk" FOREIGN KEY ("fil_id") REFERENCES "public"."fils"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "routes_ombre" ADD CONSTRAINT "routes_ombre_passage_id_passages_id_fk" FOREIGN KEY ("passage_id") REFERENCES "public"."passages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "routes_ombre_calcule_le" ON "routes_ombre" USING btree ("calcule_le");
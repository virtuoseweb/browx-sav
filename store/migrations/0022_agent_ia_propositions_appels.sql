CREATE TABLE "propositions_appels" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "propositions_appels_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"dossier_id" integer NOT NULL,
	"passage_id" integer,
	"issue" text NOT NULL,
	"regles" text[] DEFAULT '{}'::text[] NOT NULL,
	"tokens_entree" integer DEFAULT 0 NOT NULL,
	"tokens_sortie" integer DEFAULT 0 NOT NULL,
	"empreinte" text NOT NULL,
	"le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "propositions_appels_issue" CHECK ("propositions_appels"."issue" in ('ok', 'filtre', 'refus', 'tronque', 'sans_outil', 'hors_schema', 'incoherent', 'api', 'delai')),
	CONSTRAINT "propositions_appels_regles" CHECK ("propositions_appels"."regles" <@ array['vide', 'caracteres', 'variable', 'salutation', 'date_delai', 'remboursement', 'avoir', 'offert', 'geste', 'commercial', 'montant', 'url', 'email', 'telephone', 'adresse', 'chiffres', 'questions', 'mots', 'signature', 'nom_client', 'fuite']::text[]),
	CONSTRAINT "propositions_appels_empreinte" CHECK ("propositions_appels"."empreinte" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "propositions_appels" ADD CONSTRAINT "propositions_appels_dossier_id_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."dossiers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "propositions_appels" ADD CONSTRAINT "propositions_appels_passage_id_passages_id_fk" FOREIGN KEY ("passage_id") REFERENCES "public"."passages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "propositions_appels_dossier" ON "propositions_appels" USING btree ("dossier_id","le");--> statement-breakpoint
CREATE INDEX "propositions_appels_le" ON "propositions_appels" USING btree ("le");--> statement-breakpoint
CREATE UNIQUE INDEX "propositions_dossier_empreinte" ON "propositions" USING btree ("dossier_id","empreinte");
CREATE TABLE "enquetes" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "enquetes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"dossier_id" integer NOT NULL,
	"version" integer NOT NULL,
	"decision_id" integer NOT NULL,
	"faits" text[] NOT NULL,
	"etat" text NOT NULL,
	"prochaine_action" text NOT NULL,
	"modele_conseille" text NOT NULL,
	"confiance" integer NOT NULL,
	"empreinte" text NOT NULL,
	"modele_ia" text NOT NULL,
	"lu_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "enquetes_dossier_version" UNIQUE("dossier_id","version"),
	CONSTRAINT "enquetes_etat" CHECK ("enquetes"."etat" in ('en_preparation', 'expedie_en_cours', 'disponible_point_retrait', 'livre', 'annule', 'retour_ou_rembourse', 'ticket_futurlog_ouvert', 'en_attente_client', 'indetermine')),
	CONSTRAINT "enquetes_prochaine_action" CHECK ("enquetes"."prochaine_action" in ('repondre_client', 'ouvrir_ticket_futurlog', 'relancer_futurlog', 'attendre_futurlog', 'attendre_transporteur', 'verifier_commande', 'reprise_equipe', 'aucune')),
	CONSTRAINT "enquetes_modele_conseille" CHECK ("enquetes"."modele_conseille" in ('T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'aucun')),
	CONSTRAINT "enquetes_confiance" CHECK ("enquetes"."confiance" between 0 and 100),
	CONSTRAINT "enquetes_empreinte" CHECK ("enquetes"."empreinte" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "enquetes_modele_ia" CHECK ("enquetes"."modele_ia" ~ '^[a-z0-9-]{1,40}$'),
	CONSTRAINT "enquetes_faits" CHECK (cardinality("enquetes"."faits") between 1 and 40 and array_to_string("enquetes"."faits", ',') ~ '^[a-z_:0-9,]+$')
);
--> statement-breakpoint
CREATE TABLE "enquetes_appels" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "enquetes_appels_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"dossier_id" integer NOT NULL,
	"passage_id" integer,
	"issue" text NOT NULL,
	"tokens_entree" integer DEFAULT 0 NOT NULL,
	"tokens_sortie" integer DEFAULT 0 NOT NULL,
	"le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "enquetes_appels_issue" CHECK ("enquetes_appels"."issue" ~ '^[a-z_]{1,30}$')
);
--> statement-breakpoint
CREATE TABLE "mails_futurlog" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "mails_futurlog_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"ticket_futurlog" text NOT NULL,
	"dossier_id" integer NOT NULL,
	"statut" text NOT NULL,
	"recu_le" timestamp with time zone NOT NULL,
	"message_gmail" text NOT NULL,
	"vu_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mails_futurlog_message" UNIQUE("message_gmail"),
	CONSTRAINT "mails_futurlog_statut" CHECK ("mails_futurlog"."statut" in ('recue', 'mise_a_jour', 'resolue', 'autre')),
	CONSTRAINT "mails_futurlog_ticket" CHECK ("mails_futurlog"."ticket_futurlog" ~ '^[0-9]{5,8}$'),
	CONSTRAINT "mails_futurlog_message_court" CHECK (char_length("mails_futurlog"."message_gmail") <= 100)
);
--> statement-breakpoint
CREATE TABLE "propositions" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "propositions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"dossier_id" integer NOT NULL,
	"choix" text NOT NULL,
	"gabarit" text,
	"empreinte" text NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "propositions_choix" CHECK ("propositions"."choix" in ('T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'texte_ia')),
	CONSTRAINT "propositions_gabarit" CHECK ("propositions"."gabarit" is null or (char_length("propositions"."gabarit") <= 2000 and "propositions"."gabarit" !~ '(@|https?:|www\.|#?[0-9]{5})')),
	CONSTRAINT "propositions_empreinte" CHECK ("propositions"."empreinte" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "envois_manuels" ADD COLUMN "origine" text DEFAULT 'humain' NOT NULL;--> statement-breakpoint
ALTER TABLE "enquetes" ADD CONSTRAINT "enquetes_dossier_id_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."dossiers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enquetes" ADD CONSTRAINT "enquetes_decision_id_decisions_id_fk" FOREIGN KEY ("decision_id") REFERENCES "public"."decisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enquetes_appels" ADD CONSTRAINT "enquetes_appels_dossier_id_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."dossiers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enquetes_appels" ADD CONSTRAINT "enquetes_appels_passage_id_passages_id_fk" FOREIGN KEY ("passage_id") REFERENCES "public"."passages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mails_futurlog" ADD CONSTRAINT "mails_futurlog_dossier_id_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."dossiers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "propositions" ADD CONSTRAINT "propositions_dossier_id_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."dossiers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "enquetes_dossier" ON "enquetes" USING btree ("dossier_id","version");--> statement-breakpoint
CREATE INDEX "enquetes_appels_le" ON "enquetes_appels" USING btree ("le");--> statement-breakpoint
CREATE INDEX "mails_futurlog_dossier" ON "mails_futurlog" USING btree ("dossier_id","recu_le");--> statement-breakpoint
CREATE INDEX "propositions_dossier" ON "propositions" USING btree ("dossier_id");--> statement-breakpoint
ALTER TABLE "envois_manuels" ADD CONSTRAINT "envois_manuels_origine" CHECK ("envois_manuels"."origine" in ('humain', 'ia_telle_quelle', 'ia_modifiee'));
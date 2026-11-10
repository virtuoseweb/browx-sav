CREATE TABLE "curseurs" (
	"cle" text PRIMARY KEY NOT NULL,
	"valeur" text NOT NULL,
	"passage_id" integer,
	"maj_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "decisions" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "decisions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"passage_id" integer NOT NULL,
	"fil_id" text NOT NULL,
	"message_gmail" text NOT NULL,
	"version_routeur" text NOT NULL,
	"route" text NOT NULL,
	"route_aujourdhui" text NOT NULL,
	"code_message" text,
	"actions" jsonb NOT NULL,
	"motif" text NOT NULL,
	"regle" text NOT NULL,
	"urgente" boolean NOT NULL,
	"numero_retenu" text,
	"langue" text,
	"intention_a" text,
	"intention_b" text,
	"tokens_entree" integer,
	"tokens_sortie" integer,
	"decide_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "decisions_message_version" UNIQUE("message_gmail","version_routeur")
);
--> statement-breakpoint
CREATE TABLE "fils" (
	"id" text PRIMARY KEY NOT NULL,
	"etat" text DEFAULT 'NOUVEAU' NOT NULL,
	"dernier_message" text,
	"vu_le" timestamp with time zone DEFAULT now() NOT NULL,
	"maj_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fils_etat" CHECK ("fils"."etat" in ('NOUVEAU', 'AUTO', 'HUMAIN', 'CLOS', 'EN_ATTENTE_NUMERO_COMMANDE', 'JUSTIFICATIFS_DEMANDES', 'ATTESTATION_ATTENDUE', 'EN_ATTENTE_PRECISION', 'VALIDE_HUMAIN'))
);
--> statement-breakpoint
CREATE TABLE "intentions_action" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "intentions_action_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"commande" text NOT NULL,
	"type" text NOT NULL,
	"passage_id" integer,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"resultat" text,
	"resultat_le" timestamp with time zone,
	CONSTRAINT "intentions_commande_type" UNIQUE("commande","type")
);
--> statement-breakpoint
CREATE TABLE "observations_colis" (
	"commande" text PRIMARY KEY NOT NULL,
	"etat" integer NOT NULL,
	"colise" boolean NOT NULL,
	"premiere_vue" timestamp with time zone NOT NULL,
	"derniere_vue" timestamp with time zone NOT NULL,
	"etat_depuis" timestamp with time zone NOT NULL,
	"colise_depuis" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "parametres" (
	"cle" text PRIMARY KEY NOT NULL,
	"valeur" text NOT NULL,
	"maj_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "passages" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "passages_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"debut" timestamp with time zone DEFAULT now() NOT NULL,
	"fin" timestamp with time zone,
	"statut" text DEFAULT 'en_cours' NOT NULL,
	"mode" text DEFAULT 'ombre' NOT NULL,
	"comptes" jsonb,
	"erreur" text,
	CONSTRAINT "passages_statut" CHECK ("passages"."statut" in ('en_cours', 'reussi', 'echec')),
	CONSTRAINT "passages_erreur_courte" CHECK (char_length("passages"."erreur") <= 200)
);
--> statement-breakpoint
ALTER TABLE "curseurs" ADD CONSTRAINT "curseurs_passage_id_passages_id_fk" FOREIGN KEY ("passage_id") REFERENCES "public"."passages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_passage_id_passages_id_fk" FOREIGN KEY ("passage_id") REFERENCES "public"."passages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_fil_id_fils_id_fk" FOREIGN KEY ("fil_id") REFERENCES "public"."fils"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intentions_action" ADD CONSTRAINT "intentions_action_passage_id_passages_id_fk" FOREIGN KEY ("passage_id") REFERENCES "public"."passages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "decisions_fil" ON "decisions" USING btree ("fil_id");--> statement-breakpoint
CREATE INDEX "decisions_passage" ON "decisions" USING btree ("passage_id");
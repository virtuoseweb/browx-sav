CREATE TABLE "agent_questions" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "agent_questions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"auteur" text NOT NULL,
	"jour" text NOT NULL,
	"portee" text NOT NULL,
	"dossier_id" integer,
	"modele" text NOT NULL,
	"tours" integer NOT NULL,
	"jetons_entree" integer DEFAULT 0 NOT NULL,
	"jetons_sortie" integer DEFAULT 0 NOT NULL,
	"outils" text[] DEFAULT '{}'::text[] NOT NULL,
	"empreinte" text NOT NULL,
	"issue" text NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_questions_auteur_court" CHECK (char_length("agent_questions"."auteur") <= 200),
	CONSTRAINT "agent_questions_jour" CHECK ("agent_questions"."jour" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
	CONSTRAINT "agent_questions_portee" CHECK ("agent_questions"."portee" in ('demande', 'boutique')),
	CONSTRAINT "agent_questions_portee_dossier" CHECK (("agent_questions"."portee" = 'demande') = ("agent_questions"."dossier_id" is not null)),
	CONSTRAINT "agent_questions_modele" CHECK ("agent_questions"."modele" in ('claude-sonnet-5-5', 'claude-haiku-5-5')),
	CONSTRAINT "agent_questions_tours" CHECK ("agent_questions"."tours" between 0 and 6),
	CONSTRAINT "agent_questions_jetons" CHECK ("agent_questions"."jetons_entree" >= 0 and "agent_questions"."jetons_sortie" >= 0),
	CONSTRAINT "agent_questions_outils" CHECK (cardinality("agent_questions"."outils") <= 40 and "agent_questions"."outils" <@ array['lire_enquete', 'lire_fil', 'commande_shopify', 'etat_futurlog', 'decisions', 'colis_immobiles', 'segments', 'ventes', 'comptes_decisions', 'repondre', 'inconnu', 'hors_schema']::text[]),
	CONSTRAINT "agent_questions_empreinte" CHECK ("agent_questions"."empreinte" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "agent_questions_issue" CHECK ("agent_questions"."issue" in ('en_cours', 'repondu', 'filtre', 'tours_max', 'sans_reponse', 'refus', 'tronque', 'delai', 'api', 'plafond_jetons'))
);
--> statement-breakpoint
ALTER TABLE "agent_questions" ADD CONSTRAINT "agent_questions_dossier_id_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."dossiers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_questions_jour_auteur" ON "agent_questions" USING btree ("jour","auteur");
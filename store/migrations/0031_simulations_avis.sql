-- Simulations du service (une par réponse de l'équipe), avis de l'équipe et concordance du juge (store/schema-simulations.ts). Purement additive : trois tables neuves.
CREATE TABLE "avis_simulations" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "avis_simulations_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"decision_id" integer,
	"simulation_id" integer,
	"auteur" text NOT NULL,
	"verdict" text NOT NULL,
	"attendu" text,
	"note" text,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"modifie_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "avis_cible" CHECK (("avis_simulations"."decision_id" is null) <> ("avis_simulations"."simulation_id" is null)),
	CONSTRAINT "avis_verdict" CHECK ("avis_simulations"."verdict" in ('juste', 'a_corriger')),
	CONSTRAINT "avis_attendu" CHECK (("avis_simulations"."verdict" = 'juste' and "avis_simulations"."attendu" is null and "avis_simulations"."note" is null) or ("avis_simulations"."verdict" = 'a_corriger' and "avis_simulations"."attendu" is not null and "avis_simulations"."attendu" in ('T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'T10', 'T11', 'T12', 'F1', 'F2', 'F3', 'F4', 'F5', 'laisser', 'rien'))),
	CONSTRAINT "avis_note" CHECK ("avis_simulations"."note" is null or (char_length(btrim("avis_simulations"."note")) between 1 and 280 and normalize("avis_simulations"."note", NFKC) !~* '(@|https?:|www\.|[0-9]([ .-]?[0-9]){4,}|\(at\)|\[at\]|arobase)')),
	CONSTRAINT "avis_auteur" CHECK (char_length("avis_simulations"."auteur") between 3 and 200)
);
--> statement-breakpoint
CREATE TABLE "concordances" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "concordances_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"decision_id" integer,
	"simulation_id" integer,
	"version_juge" text NOT NULL,
	"processus_equipe" text,
	"intention_traitee" text,
	"confiance" text,
	"verdict_juge" text NOT NULL,
	"ecart" text NOT NULL,
	"reponse_equipe_le" timestamp with time zone,
	"juge_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "concordances_cible" CHECK (("concordances"."decision_id" is null) <> ("concordances"."simulation_id" is null)),
	CONSTRAINT "concordances_processus" CHECK ("concordances"."processus_equipe" is null or "concordances"."processus_equipe" in ('suivi_info', 'enquete_transporteur', 'livre_non_recu_procedure', 'retour_retractation', 'justificatifs_produit', 'renvoi_remplacement', 'remboursement', 'annulation', 'modification_commande', 'point_relais', 'facture', 'demande_precision', 'information_produit', 'redirection', 'autre', 'indeterminable')),
	CONSTRAINT "concordances_intention" CHECK ("concordances"."intention_traitee" is null or "concordances"."intention_traitee" in ('suivi_colis', 'livre_non_recu', 'retractation', 'erreur_preparation', 'produit_defectueux', 'annulation', 'modification', 'facture', 'point_relais', 'autre_sav', 'hors_perimetre', 'sans_demande', 'suivi_retour', 'indeterminable')),
	CONSTRAINT "concordances_confiance" CHECK ("concordances"."confiance" is null or "concordances"."confiance" in ('haute', 'moyenne', 'basse')),
	CONSTRAINT "concordances_verdict" CHECK ("concordances"."verdict_juge" in ('non_comparable_sans_classifieur', 'non_comparable_intention', 'non_comparable_juge', 'non_comparable_route', 'meme_intention', 'intention_differente', 'meme_processus', 'processus_different')),
	CONSTRAINT "concordances_ecart" CHECK ("concordances"."ecart" in ('concordant', 'autre_reponse', 'ticket_manquant', 'ticket_en_trop', 'laisse_mais_automatisable', 'rien_mais_equipe_a_repondu', 'non_comparable')),
	CONSTRAINT "concordances_version" CHECK (char_length("concordances"."version_juge") between 1 and 200)
);
--> statement-breakpoint
CREATE TABLE "simulations" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "simulations_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"decision_id" integer NOT NULL,
	"fil_id" text NOT NULL,
	"rang" integer NOT NULL,
	"rangs_du_fil" integer NOT NULL,
	"message_gmail" text NOT NULL,
	"message_le" timestamp with time zone,
	"reponse_equipe_gmail_id" text,
	"reponse_equipe_le" timestamp with time zone,
	"contexte_equipe_retire" boolean NOT NULL,
	"version_ombre" text NOT NULL,
	"passage_id" integer NOT NULL,
	"route" text NOT NULL,
	"route_aujourdhui" text NOT NULL,
	"code_message" text,
	"actions" jsonb NOT NULL,
	"urgente" boolean NOT NULL,
	"motif" text NOT NULL,
	"regle" text NOT NULL,
	"flux" text,
	"intention_a" text,
	"intention_b" text,
	"numero_retenu" text,
	"prenom_present" boolean NOT NULL,
	"variante" text,
	"etape" text NOT NULL,
	"signaux" text[] DEFAULT '{}'::text[] NOT NULL,
	"familles" text[] DEFAULT '{}'::text[] NOT NULL,
	"identite_confirmee" boolean,
	"sans_classifieur" boolean NOT NULL,
	"source" text NOT NULL,
	"calcule_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "simulations_route" CHECK ("simulations"."route" in ('flux_1_A2', 'flux_1_C', 'flux_2', 'flux_3', 'flux_4', 'modele_brow_x', 'exception', 'aucune_action')),
	CONSTRAINT "simulations_route_aujourdhui" CHECK ("simulations"."route_aujourdhui" in ('flux_1_A2', 'flux_1_C', 'flux_2', 'flux_3', 'flux_4', 'modele_brow_x', 'exception', 'aucune_action')),
	CONSTRAINT "simulations_source" CHECK ("simulations"."source" in ('chaine', 'rattrapage')),
	CONSTRAINT "simulations_rang" CHECK ("simulations"."rang" between 1 and 8),
	CONSTRAINT "simulations_rangs_du_fil" CHECK ("simulations"."rangs_du_fil" between "simulations"."rang" and 8),
	CONSTRAINT "simulations_contexte" CHECK ("simulations"."contexte_equipe_retire" = ("simulations"."rang" > 1)),
	CONSTRAINT "simulations_reponse_courte" CHECK (char_length("simulations"."reponse_equipe_gmail_id") <= 100),
	CONSTRAINT "simulations_codes" CHECK (char_length("simulations"."motif") <= 200 and char_length("simulations"."regle") <= 200 and char_length("simulations"."etape") <= 200),
	CONSTRAINT "simulations_faits" CHECK (cardinality("simulations"."signaux") <= 20 and cardinality("simulations"."familles") <= 20 and array_to_string("simulations"."signaux" || "simulations"."familles", ',') ~ '^[A-Za-z0-9_:.,-]*$')
);
--> statement-breakpoint
ALTER TABLE "avis_simulations" ADD CONSTRAINT "avis_simulations_decision_id_decisions_id_fk" FOREIGN KEY ("decision_id") REFERENCES "public"."decisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "avis_simulations" ADD CONSTRAINT "avis_simulations_simulation_id_simulations_id_fk" FOREIGN KEY ("simulation_id") REFERENCES "public"."simulations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "concordances" ADD CONSTRAINT "concordances_decision_id_decisions_id_fk" FOREIGN KEY ("decision_id") REFERENCES "public"."decisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "concordances" ADD CONSTRAINT "concordances_simulation_id_simulations_id_fk" FOREIGN KEY ("simulation_id") REFERENCES "public"."simulations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "simulations" ADD CONSTRAINT "simulations_decision_id_decisions_id_fk" FOREIGN KEY ("decision_id") REFERENCES "public"."decisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "simulations" ADD CONSTRAINT "simulations_fil_id_fils_id_fk" FOREIGN KEY ("fil_id") REFERENCES "public"."fils"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "simulations" ADD CONSTRAINT "simulations_passage_id_passages_id_fk" FOREIGN KEY ("passage_id") REFERENCES "public"."passages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "avis_decision_auteur" ON "avis_simulations" USING btree ("decision_id","auteur") WHERE "avis_simulations"."decision_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "avis_simulation_auteur" ON "avis_simulations" USING btree ("simulation_id","auteur") WHERE "avis_simulations"."simulation_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "concordances_decision_juge" ON "concordances" USING btree ("decision_id","version_juge") WHERE "concordances"."decision_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "concordances_simulation_juge" ON "concordances" USING btree ("simulation_id","version_juge") WHERE "concordances"."simulation_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "simulations_fil_rang_version" ON "simulations" USING btree ("fil_id","rang","version_ombre");--> statement-breakpoint
CREATE INDEX "simulations_decision" ON "simulations" USING btree ("decision_id");--> statement-breakpoint
CREATE INDEX "simulations_message" ON "simulations" USING btree ("message_gmail");
-- Suivi du service, lot S2 (2026-11-23) : la correction de l'équipe sur une étape (« À corriger » et « Ce que vous auriez fait à la place ») et l'exemple
-- à garder (« C'est juste »), store/schema-simulations.ts. Purement additive : deux tables neuves, aucune donnée écrite, aucune colonne d'une table existante
-- touchée. Une consigne n'a AUCUNE colonne pour ouvrir un envoi, changer une position d'action, lever un plafond d'argent ou toucher une exclusion dure ;
-- ses états s'arrêtent à « rejeu prévu » (le rejeu qui la prouvera est un lot suivant, qui élargira consignes_etat). Aucun texte de cliente.
-- consignes_proposition est enveloppée dans coalesce(…, false) : une contrainte dont le calcul vaut NULL (sens ou code nul) passerait sinon.
-- Numéro : 0069, réservé à ce lot (0068 est prise par un autre lot en parallèle).
-- Retour arrière, à la main (les corrections et exemples de l'équipe sont perdus) :
--   DROP TABLE "cas_reference";
--   DROP TABLE "consignes";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1798900000000;
CREATE TABLE "consignes" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "consignes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"decision_id" integer,
	"simulation_id" integer,
	"auteur" text NOT NULL,
	"attendu" text NOT NULL,
	"consigne" text,
	"sens" text,
	"code" text,
	"garde" text NOT NULL,
	"etat" text NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"modifie_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "consignes_cible" CHECK (("consignes"."decision_id" is null) <> ("consignes"."simulation_id" is null)),
	CONSTRAINT "consignes_auteur" CHECK (char_length("consignes"."auteur") between 3 and 200),
	CONSTRAINT "consignes_attendu" CHECK ("consignes"."attendu" in ('T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'T10', 'T11', 'T12', 'T13', 'T15', 'T16', 'T18', 'T19', 'T20', 'T21', 'T22', 'F1', 'F2', 'F3', 'F4', 'F5', 'laisser', 'rien')),
	CONSTRAINT "consignes_texte" CHECK ("consignes"."consigne" is null or (char_length(btrim("consignes"."consigne")) between 1 and 1000 and normalize("consignes"."consigne", NFKC) !~* '(@|https?:|www\.|[0-9]([ .-]?[0-9]){4,}|\(at\)|\[at\]|arobase)')),
	CONSTRAINT "consignes_etat" CHECK ("consignes"."etat" in ('rejeu_prevu', 'gardee', 'retiree') and "consignes"."garde" in ('aucune', 'securite')),
	CONSTRAINT "consignes_proposition" CHECK (coalesce(("consignes"."garde" = 'securite' and "consignes"."sens" is null and "consignes"."code" is null and "consignes"."etat" in ('gardee', 'retiree')) or ("consignes"."garde" = 'aucune' and "consignes"."etat" in ('rejeu_prevu', 'retiree') and (("consignes"."sens" = 'laisser' and "consignes"."code" is null) or ("consignes"."sens" in ('preferer', 'exclure') and "consignes"."code" ~ '^(T[1-9][0-9]{0,2}|F[1-9]|A[1-9][0-9]{0,8}|BASE)$'))), false))
);--> statement-breakpoint
CREATE TABLE "cas_reference" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "cas_reference_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"decision_id" integer,
	"simulation_id" integer,
	"auteur" text NOT NULL,
	"route" text NOT NULL,
	"code" text,
	"actions" text[] NOT NULL,
	"actif" boolean DEFAULT true NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"modifie_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cas_reference_cible" CHECK (("cas_reference"."decision_id" is null) <> ("cas_reference"."simulation_id" is null)),
	CONSTRAINT "cas_reference_auteur" CHECK (char_length("cas_reference"."auteur") between 3 and 200),
	CONSTRAINT "cas_reference_codes" CHECK ("cas_reference"."route" ~ '^[a-z0-9_]{1,40}$' and ("cas_reference"."code" is null or "cas_reference"."code" ~ '^[A-Z]{1,4}[0-9]{0,9}$') and cardinality("cas_reference"."actions") <= 10 and array_to_string("cas_reference"."actions", ',') ~ '^[A-Za-z0-9_,]*$')
);--> statement-breakpoint
ALTER TABLE "consignes" ADD CONSTRAINT "consignes_decision_id_decisions_id_fk" FOREIGN KEY ("decision_id") REFERENCES "public"."decisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consignes" ADD CONSTRAINT "consignes_simulation_id_simulations_id_fk" FOREIGN KEY ("simulation_id") REFERENCES "public"."simulations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cas_reference" ADD CONSTRAINT "cas_reference_decision_id_decisions_id_fk" FOREIGN KEY ("decision_id") REFERENCES "public"."decisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cas_reference" ADD CONSTRAINT "cas_reference_simulation_id_simulations_id_fk" FOREIGN KEY ("simulation_id") REFERENCES "public"."simulations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "consignes_decision_auteur" ON "consignes" USING btree ("decision_id","auteur") WHERE "consignes"."decision_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "consignes_simulation_auteur" ON "consignes" USING btree ("simulation_id","auteur") WHERE "consignes"."simulation_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "cas_reference_decision_auteur" ON "cas_reference" USING btree ("decision_id","auteur") WHERE "cas_reference"."decision_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "cas_reference_simulation_auteur" ON "cas_reference" USING btree ("simulation_id","auteur") WHERE "cas_reference"."simulation_id" is not null;

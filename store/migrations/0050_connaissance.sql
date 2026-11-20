-- H12 c et d (lot K0) : base de connaissance et réponses tirées de la base (store/schema-connaissance.ts, core/connaissance-controle.ts).
-- 1. Quatre tables neuves : connaissance_entrees (une information), connaissance_versions (historique, par ajouts), connaissance_questions (file des
--    questions sans réponse, reformulées), reponses_base (tentatives de réponse, en ombre à la clé de la simulation, ou réelles par dossier).
-- 2. appels_ia : usages `connaissance` (recherche web) et `reponse_base` (rédaction) ; colonne recherches_web (recherches facturées 0,01 $ chacune).
-- 3. envois_manuels : origines `base_telle_quelle` et `base_modifiee`, calculées par le serveur contre le gabarit gardé (jamais déclarées par le client).
-- Additive hormis les deux CHECK remplacés. Rien n'est lu ni écrit tant que les réglages connaissance_* et geste_reponse_base sont absents (coupés).
-- Retour arrière, à la main et jamais automatique (tout ce que la base a appris est perdu) :
--   DELETE FROM "appels_ia" WHERE "usage" in ('connaissance', 'reponse_base');
--   ALTER TABLE "appels_ia" DROP CONSTRAINT IF EXISTS "appels_ia_usage";
--   ALTER TABLE "appels_ia" ADD CONSTRAINT "appels_ia_usage" CHECK ("usage" in ('tri_A', 'tri_B', 'sous_categorie', 'enquete', 'agent', 'juge', 'evaluation', 'autre', 'pieces', 'moteur'));
--   ALTER TABLE "appels_ia" DROP COLUMN IF EXISTS "recherches_web";
--   UPDATE "envois_manuels" SET "origine" = 'humain' WHERE "origine" in ('base_telle_quelle', 'base_modifiee');
--   ALTER TABLE "envois_manuels" DROP CONSTRAINT IF EXISTS "envois_manuels_origine";
--   ALTER TABLE "envois_manuels" ADD CONSTRAINT "envois_manuels_origine" CHECK ("origine" in ('humain', 'ia_telle_quelle', 'ia_modifiee'));
--   DROP TABLE IF EXISTS "reponses_base";
--   ALTER TABLE "connaissance_questions" DROP CONSTRAINT IF EXISTS "connaissance_questions_entree_id_fk";
--   DROP TABLE IF EXISTS "connaissance_versions";
--   DROP TABLE IF EXISTS "connaissance_entrees";
--   DROP TABLE IF EXISTS "connaissance_questions";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1797000000000;
CREATE TABLE IF NOT EXISTS "connaissance_questions" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "connaissance_questions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"question" text NOT NULL,
	"empreinte" text NOT NULL,
	"produit_id" bigint,
	"origine" text NOT NULL,
	"etat" text DEFAULT 'a_chercher' NOT NULL,
	"essais" integer DEFAULT 0 NOT NULL,
	"derniere_issue" text,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"cherchee_le" timestamp with time zone,
	"entree_id" integer,
	CONSTRAINT "connaissance_questions_question" CHECK (char_length("question") between 1 and 200 and "question" !~ '(@|https?:|www\.|[0-9]{5})'),
	CONSTRAINT "connaissance_questions_empreinte" CHECK ("empreinte" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "connaissance_questions_origine" CHECK ("origine" in ('ombre', 'passage', 'application', 'equipe')),
	CONSTRAINT "connaissance_questions_etat" CHECK ("etat" in ('a_chercher', 'en_cours', 'trouvee', 'sans_resultat', 'ecartee')),
	CONSTRAINT "connaissance_questions_essais" CHECK ("essais" between 0 and 2),
	CONSTRAINT "connaissance_questions_issue" CHECK ("derniere_issue" is null or "derniere_issue" ~ '^[a-z0-9_]{1,40}$'),
	CONSTRAINT "connaissance_questions_trouvee" CHECK ("etat" <> 'trouvee' or "entree_id" is not null)
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "connaissance_entrees" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "connaissance_entrees_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"sujet" text NOT NULL,
	"produit_id" bigint,
	"produit_titre" text,
	"produit_en_ligne" boolean DEFAULT false NOT NULL,
	"produit_retire_le" timestamp with time zone,
	"question" text NOT NULL,
	"reponse" text NOT NULL,
	"sources" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"origine" text NOT NULL,
	"etat" text DEFAULT 'proposee' NOT NULL,
	"sensible" boolean DEFAULT false NOT NULL,
	"cle_recherche" text NOT NULL,
	"empreinte" text NOT NULL,
	"empreinte_fiche" text,
	"fiche_changee_le" timestamp with time zone,
	"question_id" integer,
	"version" integer DEFAULT 1 NOT NULL,
	"modifiee_par_equipe" boolean DEFAULT false NOT NULL,
	"cree_par" text NOT NULL,
	"modifie_par" text NOT NULL,
	"verifiee_par" text,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"modifie_le" timestamp with time zone DEFAULT now() NOT NULL,
	"verifiee_le" timestamp with time zone,
	CONSTRAINT "connaissance_entrees_question_id_fk" FOREIGN KEY ("question_id") REFERENCES "connaissance_questions"("id"),
	CONSTRAINT "connaissance_entrees_sujet" CHECK (char_length("sujet") between 1 and 120),
	CONSTRAINT "connaissance_entrees_produit_titre" CHECK ("produit_titre" is null or char_length("produit_titre") between 1 and 300),
	CONSTRAINT "connaissance_entrees_question" CHECK (char_length("question") between 1 and 300 and "question" !~ '(@|[0-9]{5})'),
	CONSTRAINT "connaissance_entrees_reponse" CHECK (char_length("reponse") between 1 and 2000 and "reponse" !~ '(@|[0-9]{5})'),
	CONSTRAINT "connaissance_entrees_sources" CHECK (coalesce(jsonb_typeof("sources") = 'array' and jsonb_array_length("sources") <= 5, false)),
	CONSTRAINT "connaissance_entrees_origine" CHECK ("origine" in ('fiche_shopify', 'recherche_web', 'equipe')),
	CONSTRAINT "connaissance_entrees_etat" CHECK ("etat" in ('proposee', 'verifiee', 'ecartee')),
	CONSTRAINT "connaissance_entrees_empreintes" CHECK ("empreinte" ~ '^[0-9a-f]{64}$' and ("empreinte_fiche" is null or "empreinte_fiche" ~ '^[0-9a-f]{64}$')),
	CONSTRAINT "connaissance_entrees_fiche" CHECK (("origine" = 'fiche_shopify' and "produit_id" is not null and "empreinte_fiche" is not null) or ("origine" <> 'fiche_shopify' and "empreinte_fiche" is null)),
	CONSTRAINT "connaissance_entrees_version" CHECK ("version" >= 1),
	CONSTRAINT "connaissance_entrees_auteurs" CHECK (char_length("cree_par") between 1 and 200 and char_length("modifie_par") between 1 and 200 and coalesce(char_length("verifiee_par"), 1) between 1 and 200),
	CONSTRAINT "connaissance_entrees_verification" CHECK (("verifiee_par" is null) = ("verifiee_le" is null) and ("etat" <> 'verifiee' or "verifiee_par" is not null))
);--> statement-breakpoint
ALTER TABLE "connaissance_questions" ADD CONSTRAINT "connaissance_questions_entree_id_fk" FOREIGN KEY ("entree_id") REFERENCES "connaissance_entrees"("id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "connaissance_questions_empreinte" ON "connaissance_questions" USING btree ("empreinte");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "connaissance_questions_etat" ON "connaissance_questions" USING btree ("etat", "cree_le");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "connaissance_entrees_etat" ON "connaissance_entrees" USING btree ("etat", "cree_le" desc);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "connaissance_entrees_produit" ON "connaissance_entrees" USING btree ("produit_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "connaissance_entrees_recherche" ON "connaissance_entrees" USING gin (to_tsvector('simple', "cle_recherche"));--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "connaissance_entrees_fiche" ON "connaissance_entrees" USING btree ("produit_id") WHERE "origine" = 'fiche_shopify';--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "connaissance_versions" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "connaissance_versions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"entree_id" integer NOT NULL,
	"version" integer NOT NULL,
	"question" text NOT NULL,
	"reponse" text NOT NULL,
	"sources" jsonb NOT NULL,
	"etat" text NOT NULL,
	"auteur" text NOT NULL,
	"le" timestamp with time zone DEFAULT now() NOT NULL,
	"motif" text NOT NULL,
	CONSTRAINT "connaissance_versions_entree_id_fk" FOREIGN KEY ("entree_id") REFERENCES "connaissance_entrees"("id"),
	CONSTRAINT "connaissance_versions_motif" CHECK ("motif" in ('creation', 'modification', 'verification', 'ecart', 'retablissement', 'fiche_relue', 'retour_version')),
	CONSTRAINT "connaissance_versions_etat" CHECK ("etat" in ('proposee', 'verifiee', 'ecartee')),
	CONSTRAINT "connaissance_versions_auteur" CHECK (char_length("auteur") between 1 and 200),
	CONSTRAINT "connaissance_versions_contenu" CHECK (char_length("question") between 1 and 300 and char_length("reponse") between 1 and 2000 and "question" !~ '(@|[0-9]{5})' and "reponse" !~ '(@|[0-9]{5})')
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "connaissance_versions_entree_version" ON "connaissance_versions" USING btree ("entree_id", "version");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "reponses_base" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "reponses_base_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"dossier_id" integer,
	"fil_id" text,
	"rang" integer,
	"version_ombre" text,
	"simulee" boolean NOT NULL,
	"chemin" text NOT NULL,
	"jeu" text NOT NULL,
	"issue" text NOT NULL,
	"gabarit" text,
	"entrees" integer[],
	"empreinte_entrees" text,
	"question_id" integer,
	"version" text NOT NULL,
	"regles" text[] DEFAULT '{}'::text[] NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reponses_base_dossier_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "dossiers"("id"),
	CONSTRAINT "reponses_base_question_id_fk" FOREIGN KEY ("question_id") REFERENCES "connaissance_questions"("id"),
	CONSTRAINT "reponses_base_simulee" CHECK ("simulee" = ("fil_id" is not null and "rang" is not null and "version_ombre" is not null) and ("simulee" or "dossier_id" is not null)),
	CONSTRAINT "reponses_base_chemin" CHECK ("chemin" in ('ombre', 'passage', 'application') and ("chemin" = 'ombre') = "simulee"),
	CONSTRAINT "reponses_base_jeu" CHECK ("jeu" in ('confirme', 'auto')),
	CONSTRAINT "reponses_base_issue" CHECK ("issue" in ('ok', 'sans_candidate', 'non_couverte', 'hors_base', 'citation', 'ancrage', 'sante', 'temps_de_pose', 'date_livraison', 'filtre', 'refus', 'hors_schema', 'api', 'delai', 'plafond')),
	CONSTRAINT "reponses_base_gabarit" CHECK ("gabarit" is null or (char_length("gabarit") between 1 and 1200 and "gabarit" !~ '(@|[0-9]{5})' and "issue" = 'ok')),
	CONSTRAINT "reponses_base_entrees" CHECK ("entrees" is null or cardinality("entrees") between 1 and 8),
	CONSTRAINT "reponses_base_empreinte" CHECK ("empreinte_entrees" is null or "empreinte_entrees" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "reponses_base_regles" CHECK (cardinality("regles") <= 30 and array_to_string("regles", ',') ~ '^[a-z0-9_,]*$'),
	CONSTRAINT "reponses_base_version" CHECK (char_length("version") between 1 and 40)
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "reponses_base_simulation" ON "reponses_base" USING btree ("fil_id", "rang", "version_ombre") WHERE "simulee";--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "reponses_base_dossier" ON "reponses_base" USING btree ("dossier_id") WHERE not "simulee";--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "reponses_base_question" ON "reponses_base" USING btree ("question_id");--> statement-breakpoint
ALTER TABLE "appels_ia" ADD COLUMN IF NOT EXISTS "recherches_web" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "appels_ia" DROP CONSTRAINT IF EXISTS "appels_ia_recherches_web";--> statement-breakpoint
ALTER TABLE "appels_ia" ADD CONSTRAINT "appels_ia_recherches_web" CHECK ("recherches_web" >= 0);--> statement-breakpoint
ALTER TABLE "appels_ia" DROP CONSTRAINT IF EXISTS "appels_ia_usage";--> statement-breakpoint
ALTER TABLE "appels_ia" ADD CONSTRAINT "appels_ia_usage" CHECK ("usage" in ('tri_A', 'tri_B', 'sous_categorie', 'enquete', 'agent', 'juge', 'evaluation', 'autre', 'pieces', 'moteur', 'connaissance', 'reponse_base'));--> statement-breakpoint
ALTER TABLE "envois_manuels" DROP CONSTRAINT IF EXISTS "envois_manuels_origine";--> statement-breakpoint
ALTER TABLE "envois_manuels" ADD CONSTRAINT "envois_manuels_origine" CHECK ("origine" in ('humain', 'ia_telle_quelle', 'ia_modifiee', 'base_telle_quelle', 'base_modifiee'));

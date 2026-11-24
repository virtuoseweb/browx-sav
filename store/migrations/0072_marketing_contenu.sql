-- Atelier de contenu du module Marketing (lot M2, Simon, 2026-11-24 : « outil in app inspiré des tool populaires pour écrire article/revoir contenu/
-- améliorer le seo/site web avec l'IA et checklist pour le contenu que l'agent IA marketing doit suivre » ; docs/application.md §3 ter,
-- core/marketing-contenu.ts, store/schema-marketing.ts) :
-- 1. appels_ia : usage `marketing_contenu`, pour que chaque appel de l'atelier ait sa ligne (coût dans le plafond mensuel). Le CHECK est reconstruit
--    depuis USAGES_IA courant.
-- 2. Table neuve `marketing_contenus` : contenu (type, titre, brief, contenu, titre et description SEO), résultat de la checklist et sa version,
--    changements de la dernière revue, statut brouillon, pret ou archive (jamais supprimé), auteurs et dates. Aucune donnée de cliente.
-- 3. Table neuve `marketing_checklists` : versions de la checklist en ajout seul ; aucune ligne = version 0, celle du code (CHECKLIST_DEFAUT).
-- 4. Table neuve `marketing_contenu_appels` : un appel à l'agent, réservé `en_cours` avant l'appel (plafond du jour), complété après.
-- Additive hormis le CHECK des usages remplacé ; AUCUNE insertion dans `parametres` : `marketing_contenu_max_jour` absent = 50 appels par jour.
-- Retour arrière, à la main et jamais automatique (contenus, checklists enregistrées et coûts de l'atelier sont perdus) :
--   DROP TABLE IF EXISTS "marketing_contenu_appels";
--   DROP TABLE IF EXISTS "marketing_checklists";
--   DROP TABLE IF EXISTS "marketing_contenus";
--   DELETE FROM "appels_ia" WHERE "usage" = 'marketing_contenu';
--   ALTER TABLE "appels_ia" DROP CONSTRAINT IF EXISTS "appels_ia_usage";
--   ALTER TABLE "appels_ia" ADD CONSTRAINT "appels_ia_usage" CHECK ("usage" in ('tri_A', 'tri_B', 'sous_categorie', 'enquete', 'agent', 'juge', 'evaluation', 'autre', 'pieces', 'moteur', 'connaissance', 'reponse_base', 'redaction', 'juge_redaction', 'suite', 'recours'));
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1799200000000;
ALTER TABLE "appels_ia" DROP CONSTRAINT IF EXISTS "appels_ia_usage";--> statement-breakpoint
ALTER TABLE "appels_ia" ADD CONSTRAINT "appels_ia_usage" CHECK ("appels_ia"."usage" in ('tri_A', 'tri_B', 'sous_categorie', 'enquete', 'agent', 'juge', 'evaluation', 'autre', 'pieces', 'moteur', 'connaissance', 'reponse_base', 'redaction', 'juge_redaction', 'suite', 'recours', 'marketing_contenu'));--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "marketing_contenus" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY NOT NULL,
	"type" text NOT NULL,
	"titre" text NOT NULL,
	"brief" jsonb NOT NULL,
	"contenu" text DEFAULT '' NOT NULL,
	"titre_seo" text,
	"description_seo" text,
	"resultat" jsonb,
	"checklist_version" integer,
	"changements" jsonb,
	"statut" text DEFAULT 'brouillon' NOT NULL,
	"auteur" text NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"modifie_le" timestamp with time zone DEFAULT now() NOT NULL,
	"modifie_par" text NOT NULL,
	"pret_le" timestamp with time zone,
	"pret_par" text,
	"archive_le" timestamp with time zone,
	"archive_par" text,
	CONSTRAINT "marketing_contenus_type" CHECK ("marketing_contenus"."type" in ('article', 'fiche_produit', 'page', 'email')),
	CONSTRAINT "marketing_contenus_statut" CHECK ("marketing_contenus"."statut" in ('brouillon', 'pret', 'archive')),
	CONSTRAINT "marketing_contenus_longueurs" CHECK (char_length("marketing_contenus"."titre") between 1 and 200 and char_length("marketing_contenus"."contenu") <= 20000 and ("marketing_contenus"."titre_seo" is null or char_length("marketing_contenus"."titre_seo") <= 200) and ("marketing_contenus"."description_seo" is null or char_length("marketing_contenus"."description_seo") <= 600)),
	CONSTRAINT "marketing_contenus_brief" CHECK (jsonb_typeof("marketing_contenus"."brief") = 'object' and char_length("marketing_contenus"."brief"::text) <= 4000),
	CONSTRAINT "marketing_contenus_resultat" CHECK (("marketing_contenus"."resultat" is null) = ("marketing_contenus"."checklist_version" is null) and ("marketing_contenus"."checklist_version" is null or "marketing_contenus"."checklist_version" >= 0)),
	CONSTRAINT "marketing_contenus_changements" CHECK ("marketing_contenus"."changements" is null or (jsonb_typeof("marketing_contenus"."changements") = 'array' and jsonb_array_length("marketing_contenus"."changements") <= 20)),
	CONSTRAINT "marketing_contenus_pret" CHECK (("marketing_contenus"."statut" = 'pret') = ("marketing_contenus"."pret_le" is not null)),
	CONSTRAINT "marketing_contenus_archive" CHECK (("marketing_contenus"."statut" = 'archive') = ("marketing_contenus"."archive_le" is not null)),
	CONSTRAINT "marketing_contenus_auteurs" CHECK (char_length("marketing_contenus"."auteur") <= 200 and char_length("marketing_contenus"."modifie_par") <= 200 and ("marketing_contenus"."pret_par" is null or char_length("marketing_contenus"."pret_par") <= 200) and ("marketing_contenus"."archive_par" is null or char_length("marketing_contenus"."archive_par") <= 200))
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "marketing_contenus_statut_idx" ON "marketing_contenus" USING btree ("statut", "modifie_le");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "marketing_checklists" (
	"version" integer PRIMARY KEY NOT NULL,
	"exigences" jsonb NOT NULL,
	"auteur" text NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketing_checklists_version" CHECK ("marketing_checklists"."version" >= 1),
	CONSTRAINT "marketing_checklists_exigences" CHECK (jsonb_typeof("marketing_checklists"."exigences") = 'array' and jsonb_array_length("marketing_checklists"."exigences") between 1 and 40),
	CONSTRAINT "marketing_checklists_auteur" CHECK (char_length("marketing_checklists"."auteur") <= 200)
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "marketing_contenu_appels" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY NOT NULL,
	"le" timestamp with time zone DEFAULT now() NOT NULL,
	"contenu_id" integer NOT NULL REFERENCES "marketing_contenus"("id"),
	"geste" text NOT NULL,
	"modele" text NOT NULL,
	"issue" text DEFAULT 'en_cours' NOT NULL,
	"auteur" text NOT NULL,
	CONSTRAINT "marketing_contenu_appels_geste" CHECK ("marketing_contenu_appels"."geste" in ('ecrire', 'revoir', 'verifier')),
	CONSTRAINT "marketing_contenu_appels_issue" CHECK ("marketing_contenu_appels"."issue" in ('en_cours', 'ok', 'refus', 'tronque', 'vide', 'json_invalide', 'hors_schema', 'trop_long', 'api', 'interrompu')),
	CONSTRAINT "marketing_contenu_appels_modele" CHECK ("marketing_contenu_appels"."modele" ~ '^claude-[a-z0-9-]{1,60}$'),
	CONSTRAINT "marketing_contenu_appels_auteur" CHECK (char_length("marketing_contenu_appels"."auteur") <= 200)
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "marketing_contenu_appels_le" ON "marketing_contenu_appels" USING btree ("le");

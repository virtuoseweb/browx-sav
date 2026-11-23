-- Rejeu par fil entier, lot R3 (2026-11-23, conception du rejeu ; store/schema-mesure.ts, store/mesure-fil.ts, scripts/rapport-rejeu-fil.ts) :
-- 1. `simulations` : deux colonnes de codes écrites par l'ombre (jobs/ombre-humain.ts) : `faits_masques` (faits masqués à la date du message lus par la
--    décision, core/faits-a-la-date.ts CODES_MASQUE) et `exclusion_dure` (exclusion dure lue sur une exception, core/exclusions-dures.ts). Null pour toute
--    ligne d'avant : lue comme « masques non relevés » (un rouge y devient non mesurable, jamais l'inverse).
-- 2. Table neuve `executions_mesure` : une exécution de mesure (mode rejeu ; banc réservé au lot B), étiquette, versions, coût, comptes, statut.
-- 3. Table neuve `verdicts_fil` : verdict d'un fil (ou d'une situation du banc), échantillon mesure ou contrôle, étapes en codes (jsonb), rupture, cause,
--    second jugement et accord pour un fil de contrôle.
-- 4. Vue `etapes_mesurees` : une ligne par étape des fils de MESURE (les fils de contrôle n'y sont pas : leur détail est caché, décision 3).
-- Additive : aucune donnée modifiée, AUCUNE insertion dans `parametres`. Aucun usage neuf dans `appels_ia` (le juge et le comparateur écrivent sous `juge`).
-- Numéro : 0068, premier numéro libre après la 0067 (la 0069 est réservée au lot S2 ; à renuméroter à la fusion si un autre lot l'a prise).
-- Retour arrière, à la main et jamais automatique (les mesures sont perdues) :
--   DROP VIEW IF EXISTS "etapes_mesurees";
--   DROP TABLE IF EXISTS "verdicts_fil";
--   DROP TABLE IF EXISTS "executions_mesure";
--   ALTER TABLE "simulations" DROP CONSTRAINT IF EXISTS "simulations_exclusion_dure";
--   ALTER TABLE "simulations" DROP CONSTRAINT IF EXISTS "simulations_faits_masques";
--   ALTER TABLE "simulations" DROP COLUMN IF EXISTS "exclusion_dure";
--   ALTER TABLE "simulations" DROP COLUMN IF EXISTS "faits_masques";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1798800000000;
ALTER TABLE "simulations" ADD COLUMN IF NOT EXISTS "faits_masques" text[];--> statement-breakpoint
ALTER TABLE "simulations" ADD COLUMN IF NOT EXISTS "exclusion_dure" text;--> statement-breakpoint
ALTER TABLE "simulations" ADD CONSTRAINT "simulations_faits_masques" CHECK ("simulations"."faits_masques" is null or (cardinality("simulations"."faits_masques") <= 8 and "simulations"."faits_masques" <@ array['commande_posterieure', 'remboursement_non_date', 'article_rembourse_non_date', 'statut_financier_non_date', 'retours_non_dates', 'expedition_non_datee', 'futurlog_non_date', 'futurlog_posterieur']::text[]));--> statement-breakpoint
ALTER TABLE "simulations" ADD CONSTRAINT "simulations_exclusion_dure" CHECK ("simulations"."exclusion_dure" is null or ("simulations"."exclusion_dure" in ('automate', 'rebond', 'notre_adresse', 'non_authentifie', 'fil_humain', 'doublon_non_authentifie', 'texte_masque', 'consigne_ia', 'pieces_rattachees', 'sante', 'menace_ou_litige', 'paiement_conteste', 'argent_hors_plafond') and "simulations"."route" = 'exception'));--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "executions_mesure" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY NOT NULL,
	"mode" text NOT NULL,
	"etiquette" text NOT NULL,
	"version_ombre" text,
	"version_juge" text NOT NULL,
	"version_comparateur" text NOT NULL,
	"statut" text DEFAULT 'en_cours' NOT NULL,
	"debut" timestamp with time zone DEFAULT now() NOT NULL,
	"fin" timestamp with time zone,
	"cout_usd" numeric(14, 6) DEFAULT '0' NOT NULL,
	"comptes" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "executions_mesure_mode" CHECK ("executions_mesure"."mode" in ('rejeu', 'banc')),
	CONSTRAINT "executions_mesure_statut" CHECK ("executions_mesure"."statut" in ('en_cours', 'reussi', 'echec')),
	CONSTRAINT "executions_mesure_etiquette" CHECK ("executions_mesure"."etiquette" ~ '^[a-z0-9][a-z0-9-]{0,23}$'),
	CONSTRAINT "executions_mesure_versions" CHECK (char_length("executions_mesure"."version_juge") between 1 and 200 and char_length("executions_mesure"."version_comparateur") between 1 and 60 and ("executions_mesure"."version_ombre" is null or char_length("executions_mesure"."version_ombre") between 1 and 200)),
	CONSTRAINT "executions_mesure_cout" CHECK ("executions_mesure"."cout_usd" >= 0),
	CONSTRAINT "executions_mesure_comptes" CHECK (jsonb_typeof("executions_mesure"."comptes") = 'object'),
	CONSTRAINT "executions_mesure_fin" CHECK (("executions_mesure"."statut" = 'en_cours') = ("executions_mesure"."fin" is null))
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "verdicts_fil" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY NOT NULL,
	"execution_id" integer NOT NULL REFERENCES "executions_mesure"("id"),
	"fil_id" text REFERENCES "fils"("id"),
	"situation_cle" text,
	"echantillon" text NOT NULL,
	"etapes" jsonb NOT NULL,
	"nb_etapes" integer NOT NULL,
	"etape_rupture" integer,
	"cause_rupture" text,
	"verdict" text NOT NULL,
	"verdict_controle" text,
	"accord_controle" boolean,
	"flux" text,
	"palier" text,
	"case_matrice" text,
	"cout_usd" numeric(14, 6) DEFAULT '0' NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "verdicts_fil_cible" CHECK (("verdicts_fil"."fil_id" is null) <> ("verdicts_fil"."situation_cle" is null)),
	CONSTRAINT "verdicts_fil_echantillon" CHECK ("verdicts_fil"."echantillon" in ('mesure', 'controle')),
	CONSTRAINT "verdicts_fil_verdict" CHECK ("verdicts_fil"."verdict" in ('vert', 'ecart', 'rouge', 'bloque', 'mis_de_cote', 'non_mesurable', 'panne', 'non_joue') and ("verdicts_fil"."verdict_controle" is null or "verdicts_fil"."verdict_controle" in ('vert', 'ecart', 'rouge', 'bloque', 'mis_de_cote', 'non_mesurable', 'panne', 'non_joue'))),
	CONSTRAINT "verdicts_fil_controle" CHECK (("verdicts_fil"."verdict_controle" is null) = ("verdicts_fil"."accord_controle" is null) and ("verdicts_fil"."verdict_controle" is null or "verdicts_fil"."echantillon" = 'controle')),
	CONSTRAINT "verdicts_fil_cause" CHECK ("verdicts_fil"."cause_rupture" is null or "verdicts_fil"."cause_rupture" in ('modele_different', 'action_manquante', 'action_en_trop', 'action_differente', 'silence', 'chemin_different', 'laisse', 'automatisation_manquee', 'exclusion_dure', 'information_absente', 'fait_masque', 'juge_en_echec', 'comparateur_en_echec', 'etape_non_jugee')),
	CONSTRAINT "verdicts_fil_etapes" CHECK (jsonb_typeof("verdicts_fil"."etapes") = 'array' and jsonb_array_length("verdicts_fil"."etapes") = "verdicts_fil"."nb_etapes" and "verdicts_fil"."nb_etapes" between 0 and 8),
	CONSTRAINT "verdicts_fil_rupture" CHECK (("verdicts_fil"."etape_rupture" is null) = ("verdicts_fil"."verdict" = 'vert' or "verdicts_fil"."nb_etapes" = 0) and ("verdicts_fil"."etape_rupture" is null or "verdicts_fil"."etape_rupture" between 1 and "verdicts_fil"."nb_etapes") and ("verdicts_fil"."nb_etapes" > 0 or "verdicts_fil"."verdict" = 'non_joue')),
	CONSTRAINT "verdicts_fil_codes" CHECK (("verdicts_fil"."flux" is null or "verdicts_fil"."flux" ~ '^[a-z0-9_]{1,60}$') and ("verdicts_fil"."palier" is null or "verdicts_fil"."palier" ~ '^[a-z0-9_]{1,40}$') and ("verdicts_fil"."case_matrice" is null or "verdicts_fil"."case_matrice" ~ '^[a-z0-9_:.-]{1,120}$') and ("verdicts_fil"."situation_cle" is null or "verdicts_fil"."situation_cle" ~ '^[a-z0-9_:.-]{1,120}$')),
	CONSTRAINT "verdicts_fil_cout" CHECK ("verdicts_fil"."cout_usd" >= 0)
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "verdicts_fil_execution_fil" ON "verdicts_fil" USING btree ("execution_id", "fil_id") WHERE "verdicts_fil"."fil_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "verdicts_fil_execution_situation" ON "verdicts_fil" USING btree ("execution_id", "situation_cle") WHERE "verdicts_fil"."situation_cle" is not null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "verdicts_fil_fil" ON "verdicts_fil" USING btree ("fil_id");--> statement-breakpoint
CREATE OR REPLACE VIEW "etapes_mesurees" AS
SELECT v."execution_id", x."mode", x."etiquette", v."id" AS "verdict_fil_id", v."fil_id", v."situation_cle", v."flux", v."verdict" AS "verdict_fil", v."etape_rupture",
	e.ord::integer AS "etape", (e.val->>'rang')::integer AS "rang", (e.val->>'simulation_id')::integer AS "simulation_id", e.val->>'statut' AS "statut",
	e.val->>'cause' AS "cause", e.val->>'meme_finalite' AS "meme_finalite", (e.val->>'memes_actions')::boolean AS "memes_actions",
	(e.val->>'resolution_correcte')::boolean AS "resolution_correcte",
	array(select jsonb_array_elements_text(e.val->'actions_service')) AS "actions_service", array(select jsonb_array_elements_text(e.val->'actions_equipe')) AS "actions_equipe",
	e.val->>'source_verdict' AS "source_verdict", (e.val->>'chaine_divergente')::boolean AS "chaine_divergente"
FROM "verdicts_fil" v
JOIN "executions_mesure" x ON x."id" = v."execution_id"
CROSS JOIN LATERAL jsonb_array_elements(v."etapes") WITH ORDINALITY AS e(val, ord)
WHERE v."echantillon" = 'mesure';

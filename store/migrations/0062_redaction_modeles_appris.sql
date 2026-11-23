-- Voie C (Simon, 2026-11-23 : « les textes écrits deviennent un texte de modèle enregistré réutilisé ensuite », core/redaction.ts) :
-- 1. Table neuve `modeles_appris` : gabarit à variables accepté (contrôles de code et juge passés), choisi par le moteur en ombre sous le code A<id> ;
--    état, intention, acte, socle, empreinte, compteurs. Gabarit sans donnée personnelle, vérifié par la base (ni arobase, ni lien, ni cinq chiffres,
--    ni accolade hors {prenom} et {commande}, salutation du code en tête).
-- 2. Table neuve `redactions` : chaque tentative en ombre (fil, rang, version de l'ombre), issue, règles et verdict du juge en codes ; gabarit gardé
--    seulement si l'issue est `ok`. AUCUN texte de cliente.
-- 3. appels_ia : usages `redaction` et `juge_redaction`. Le CHECK est reconstruit depuis USAGES_IA courant (store/schema-appels-ia.ts).
-- Additive hormis le CHECK remplacé ; AUCUNE insertion dans `parametres` : `redaction_ombre_active` absent = actif en ombre, `redaction_envoi` absent = ombre.
-- Migration et code se déploient ensemble. Numéro : 0062, premier numéro libre après la 0061 (à renuméroter à la fusion si un autre lot l'a prise).
-- Retour arrière, à la main et jamais automatique (les rédactions et modèles appris sont perdus) :
--   DELETE FROM "appels_ia" WHERE "usage" in ('redaction', 'juge_redaction');
--   ALTER TABLE "appels_ia" DROP CONSTRAINT IF EXISTS "appels_ia_usage";
--   ALTER TABLE "appels_ia" ADD CONSTRAINT "appels_ia_usage" CHECK ("usage" in ('tri_A', 'tri_B', 'sous_categorie', 'enquete', 'agent', 'juge', 'evaluation', 'autre', 'pieces', 'moteur', 'connaissance', 'reponse_base'));
--   DROP TABLE IF EXISTS "redactions";
--   DROP TABLE IF EXISTS "modeles_appris";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1798200000000;
CREATE TABLE IF NOT EXISTS "modeles_appris" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY NOT NULL,
	"etat" text DEFAULT 'actif' NOT NULL,
	"intention" text NOT NULL,
	"acte" text NOT NULL,
	"socle" text NOT NULL,
	"gabarit" text NOT NULL,
	"empreinte" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"occurrences" integer DEFAULT 1 NOT NULL,
	"reemplois" integer DEFAULT 0 NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"modifie_le" timestamp with time zone DEFAULT now() NOT NULL,
	"modifie_par" text,
	CONSTRAINT "modeles_appris_etat" CHECK ("modeles_appris"."etat" in ('appris', 'actif', 'coupe')),
	CONSTRAINT "modeles_appris_acte" CHECK ("modeles_appris"."acte" in ('information', 'question_precision', 'orientation')),
	CONSTRAINT "modeles_appris_socle" CHECK ("modeles_appris"."socle" in ('sans_commande', 'avec_commande')),
	CONSTRAINT "modeles_appris_intention" CHECK ("modeles_appris"."intention" ~ '^[a-z_]{1,40}$'),
	CONSTRAINT "modeles_appris_gabarit" CHECK (char_length("modeles_appris"."gabarit") between 1 and 1200 and "modeles_appris"."gabarit" !~ '(@|[0-9]{5}|https?:|www\.)' and regexp_replace("modeles_appris"."gabarit", '\{(prenom|commande)\}', '', 'g') !~ '[{}]' and "modeles_appris"."gabarit" like 'Bonjour {prenom},%'),
	CONSTRAINT "modeles_appris_empreinte" CHECK ("modeles_appris"."empreinte" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "modeles_appris_compteurs" CHECK ("modeles_appris"."version" >= 1 and "modeles_appris"."occurrences" >= 1 and "modeles_appris"."reemplois" >= 0),
	CONSTRAINT "modeles_appris_auteur" CHECK ("modeles_appris"."modifie_par" is null or (char_length("modeles_appris"."modifie_par") <= 200 and "modeles_appris"."modifie_par" ~ '^[^[:space:]@]+@[^[:space:]@]+$'))
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "modeles_appris_intention" ON "modeles_appris" USING btree ("intention", "etat");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "redactions" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY NOT NULL,
	"fil_id" text NOT NULL,
	"rang" integer NOT NULL,
	"version_ombre" text NOT NULL,
	"passage_id" integer REFERENCES "passages"("id"),
	"intention" text NOT NULL,
	"issue" text NOT NULL,
	"regles" text[] DEFAULT '{}'::text[] NOT NULL,
	"acte" text,
	"faits_cites" text[] DEFAULT '{}'::text[] NOT NULL,
	"gabarit" text,
	"juge" text,
	"juge_codes" text[] DEFAULT '{}'::text[] NOT NULL,
	"modele_appris_id" integer REFERENCES "modeles_appris"("id"),
	"naissance" text,
	"version" text NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "redactions_issue" CHECK ("redactions"."issue" in ('ok', 'non_couverte', 'faits', 'acte', 'filtre', 'sante', 'commercial', 'engagement', 'etat_non_etaye', 'langue', 'consigne', 'variable', 'juge_refus', 'juge_erreur', 'refus', 'hors_schema', 'api', 'delai')),
	CONSTRAINT "redactions_acte" CHECK ("redactions"."acte" is null or "redactions"."acte" in ('information', 'question_precision', 'orientation')),
	CONSTRAINT "redactions_juge" CHECK ("redactions"."juge" is null or "redactions"."juge" in ('accepte', 'refuse', 'erreur')),
	CONSTRAINT "redactions_gabarit" CHECK ("redactions"."gabarit" is null or ("redactions"."issue" = 'ok' and char_length("redactions"."gabarit") between 1 and 1200 and "redactions"."gabarit" !~ '(@|[0-9]{5}|https?:|www\.)' and regexp_replace("redactions"."gabarit", '\{(prenom|commande)\}', '', 'g') !~ '[{}]' and "redactions"."gabarit" like 'Bonjour {prenom},%')),
	CONSTRAINT "redactions_codes" CHECK (cardinality("redactions"."regles") <= 30 and array_to_string("redactions"."regles", ',') ~ '^[a-z0-9_,]*$' and cardinality("redactions"."faits_cites") <= 6 and array_to_string("redactions"."faits_cites", ',') ~ '^[a-z0-9_,]*$' and cardinality("redactions"."juge_codes") <= 6 and array_to_string("redactions"."juge_codes", ',') ~ '^[a-z0-9_,]*$'),
	CONSTRAINT "redactions_naissance" CHECK ("redactions"."naissance" is null or "redactions"."naissance" ~ '^[a-z_]{1,30}$'),
	CONSTRAINT "redactions_intention" CHECK ("redactions"."intention" ~ '^[a-z_]{1,40}$'),
	CONSTRAINT "redactions_cle" CHECK (char_length("redactions"."fil_id") between 1 and 200 and "redactions"."rang" >= 1 and char_length("redactions"."version_ombre") between 1 and 200 and char_length("redactions"."version") between 1 and 40)
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "redactions_simulation" ON "redactions" USING btree ("fil_id", "rang", "version_ombre");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "redactions_modele" ON "redactions" USING btree ("modele_appris_id");--> statement-breakpoint
ALTER TABLE "appels_ia" DROP CONSTRAINT IF EXISTS "appels_ia_usage";--> statement-breakpoint
ALTER TABLE "appels_ia" ADD CONSTRAINT "appels_ia_usage" CHECK ("usage" in ('tri_A', 'tri_B', 'sous_categorie', 'enquete', 'agent', 'juge', 'evaluation', 'autre', 'pieces', 'moteur', 'connaissance', 'reponse_base', 'redaction', 'juge_redaction'));

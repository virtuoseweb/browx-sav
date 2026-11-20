-- H12 a (lot V) : valeurs proposées (store/schema-valeurs.ts, core/valeurs.ts).
-- 1. Table neuve valeurs_proposees : une ligne par valeur à renseigner du catalogue H10 (valeur proposée par le service ou écrite par l'équipe).
-- 2. alertes : type `valeur_perimee` (valeur suspendue par la relecture des sources publiques, ou relecture jugée illisible). Le CHECK est reconstruit
--    depuis TYPES_ALERTE courant (store/schema.ts), jamais depuis une liste d'origine.
-- Additive hormis le CHECK remplacé. Rien n'est lu ni écrit par un chemin d'envoi ; la relecture reste coupée tant que valeurs_relecture_active est absente.
-- Retour arrière, à la main et jamais automatique (les valeurs vérifiées ou écrites par l'équipe sont perdues ; leur historique reste au journal) :
--   DELETE FROM "alertes" WHERE "type" = 'valeur_perimee';
--   ALTER TABLE "alertes" DROP CONSTRAINT IF EXISTS "alertes_type";
--   ALTER TABLE "alertes" ADD CONSTRAINT "alertes_type" CHECK ("alertes"."type" in ('disjoncteur_ouvert', 'disjoncteur_ouvert_manuel', 'disjoncteur_ferme', 'passage_manquant', 'controle_en_echec', 'envoi_en_attente'));
--   DROP TABLE IF EXISTS "valeurs_proposees";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1797100000000;
CREATE TABLE IF NOT EXISTS "valeurs_proposees" (
	"cle" text PRIMARY KEY NOT NULL,
	"valeur" jsonb NOT NULL,
	"origine" text NOT NULL,
	"confiance" text,
	"sources" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"posee_par" text NOT NULL,
	"posee_le" timestamp with time zone DEFAULT now() NOT NULL,
	"verifiee_par" text,
	"verifiee_le" timestamp with time zone,
	"relue_le" timestamp with time zone,
	"perimee_le" timestamp with time zone,
	"motif_peremption" text,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "valeurs_proposees_cle" CHECK ("valeurs_proposees"."cle" ~ '^[a-z_]{1,60}$'),
	CONSTRAINT "valeurs_proposees_valeur" CHECK (jsonb_typeof("valeurs_proposees"."valeur") in ('string', 'array') and octet_length("valeurs_proposees"."valeur"::text) <= 4000),
	CONSTRAINT "valeurs_proposees_origine" CHECK ("valeurs_proposees"."origine" in ('delegation', 'equipe')),
	CONSTRAINT "valeurs_proposees_confiance" CHECK (("valeurs_proposees"."confiance" is null and "valeurs_proposees"."origine" = 'equipe') or ("valeurs_proposees"."confiance" in ('sur', 'probable') and "valeurs_proposees"."origine" = 'delegation')),
	CONSTRAINT "valeurs_proposees_sources" CHECK (jsonb_typeof("valeurs_proposees"."sources") = 'array' and jsonb_array_length("valeurs_proposees"."sources") <= 5),
	CONSTRAINT "valeurs_proposees_auteur" CHECK (char_length("valeurs_proposees"."posee_par") between 1 and 200),
	CONSTRAINT "valeurs_proposees_verification" CHECK (("valeurs_proposees"."verifiee_par" is null) = ("valeurs_proposees"."verifiee_le" is null)),
	CONSTRAINT "valeurs_proposees_peremption" CHECK (("valeurs_proposees"."perimee_le" is null) = ("valeurs_proposees"."motif_peremption" is null) and ("valeurs_proposees"."motif_peremption" is null or "valeurs_proposees"."motif_peremption" in ('source_changee', 'source_absente'))),
	CONSTRAINT "valeurs_proposees_version" CHECK ("valeurs_proposees"."version" >= 1)
);--> statement-breakpoint
ALTER TABLE "alertes" DROP CONSTRAINT IF EXISTS "alertes_type";--> statement-breakpoint
ALTER TABLE "alertes" ADD CONSTRAINT "alertes_type" CHECK ("alertes"."type" in ('disjoncteur_ouvert', 'disjoncteur_ouvert_manuel', 'disjoncteur_ferme', 'passage_manquant', 'controle_en_echec', 'envoi_en_attente', 'valeur_perimee'));

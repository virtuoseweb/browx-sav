-- Lot 3, tranche 3c (conversation aux rangs 2 et suivants, conception « moteur de conversation » §3) : état persistant d'une conversation par dossier
-- et journal de ses étapes en ajout seul. Le passage réel n'écrit aucune ligne ; « Je m'en occupe » et « Rendre au service » (store/reglages.ts) gèlent et
-- rendent la conversation en production ; le job d'échéance (jobs/echeances.ts, non branché) lit et écrit ces seules tables, jamais `envois`. H10 c dans la structure : une attente de Futurlog n'a jamais d'échéance (CHECK conversations_futurlog).
-- Unicité (dossier_id, evenement) : un même événement ne produit jamais deux lignes, donc jamais deux e-mails ; l'exclusion par sujet de regleEvenements
-- n'est pas appliquée ici (suite EVENEMENT-SUJET-EXCLUSION).
-- L'état simulé de la chaîne d'ombre (simulations.etat_simule, migration 0040) accepte la clé `conversation` (objet).
-- Retour arrière, à la main et jamais automatique (les lignes écrites sont perdues, décision de Simon). La clé `conversation` des simulations chaînées
-- est retirée avant de reposer l'ancienne contrainte (sinon refusée dès le premier passage d'ombre), et la ligne de journal drizzle de 0044 (created_at =
-- son « when » dans meta/_journal.json) est retirée pour qu'un passage suivant la rejoue :
--   UPDATE "simulations" SET "etat_simule" = "etat_simule" - 'conversation' WHERE "etat_simule" ? 'conversation';
--   DROP TABLE IF EXISTS "etapes_conversation";
--   DROP TABLE IF EXISTS "conversations";
--   ALTER TABLE "simulations" DROP CONSTRAINT IF EXISTS "simulations_etat_simule";
--   ALTER TABLE "simulations" ADD CONSTRAINT "simulations_etat_simule" CHECK ("simulations"."etat_simule" is null or coalesce(jsonb_typeof("simulations"."etat_simule") = 'object' and ("simulations"."etat_simule" - array['modeleDejaEnvoye', 'messagesSortants', 'envois', 'ticketF1']) = '{}'::jsonb and jsonb_typeof("simulations"."etat_simule"->'envois') = 'array' and jsonb_array_length("simulations"."etat_simule"->'envois') <= 20 and jsonb_typeof("simulations"."etat_simule"->'messagesSortants') = 'number' and ("simulations"."etat_simule"->>'modeleDejaEnvoye' is null or "simulations"."etat_simule"->>'modeleDejaEnvoye' ~ '^T[0-9]{1,2}$') and ("simulations"."etat_simule"->>'ticketF1' is null or "simulations"."etat_simule"->>'ticketF1' = 'confirme'), false));
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1796400000000;
CREATE TABLE IF NOT EXISTS "conversations" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
	"dossier_id" integer NOT NULL REFERENCES "dossiers"("id"),
	"etape" text NOT NULL DEFAULT 'initiale',
	"attente_de" text NOT NULL DEFAULT 'aucune',
	"modele_attendu" text,
	"demande_le" timestamp with time zone,
	"echeance_le" timestamp with time zone,
	"relances" integer NOT NULL DEFAULT 0,
	"gelee" boolean NOT NULL DEFAULT false,
	"reclamation_depuis" timestamp with time zone,
	"version" integer NOT NULL DEFAULT 0,
	"maj_le" timestamp with time zone NOT NULL DEFAULT now(),
	CONSTRAINT "conversations_dossier" UNIQUE ("dossier_id"),
	CONSTRAINT "conversations_etape" CHECK ("etape" in ('initiale', 'attente_numero', 'attente_pieces', 'attente_choix', 'attente_information', 'reclamation_ouverte', 'attente_retour_colis', 'attente_paiement', 'attente_feu_vert', 'attente_expedition', 'close', 'equipe')),
	CONSTRAINT "conversations_attente" CHECK ("attente_de" in ('aucune', 'cliente', 'futurlog', 'equipe', 'evenement')),
	CONSTRAINT "conversations_relances" CHECK ("relances" in (0, 1)),
	CONSTRAINT "conversations_modele" CHECK ("modele_attendu" is null or "modele_attendu" ~ '^[TF][1-9][0-9]{0,2}$'),
	CONSTRAINT "conversations_demande" CHECK (("attente_de" = 'aucune') = ("demande_le" is null)),
	CONSTRAINT "conversations_futurlog" CHECK ("attente_de" <> 'futurlog' or "echeance_le" is null),
	CONSTRAINT "conversations_echeance_cliente" CHECK ("echeance_le" is null or "attente_de" = 'cliente'),
	CONSTRAINT "conversations_gel" CHECK (not "gelee" or "echeance_le" is null),
	CONSTRAINT "conversations_reclamation" CHECK ("attente_de" <> 'futurlog' or "reclamation_depuis" is not null)
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "conversations_echeance" ON "conversations" ("echeance_le") WHERE "echeance_le" is not null;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "etapes_conversation" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
	"dossier_id" integer NOT NULL REFERENCES "dossiers"("id"),
	"evenement" text NOT NULL,
	"source" text NOT NULL,
	"etape_avant" text NOT NULL,
	"etape_apres" text NOT NULL,
	"code_modele" text,
	"lecture" text,
	"issue" text NOT NULL,
	"version_moteur" text NOT NULL,
	"cree_le" timestamp with time zone NOT NULL DEFAULT now(),
	CONSTRAINT "etapes_conversation_evenement_unique" UNIQUE ("dossier_id", "evenement"),
	CONSTRAINT "etapes_conversation_evenement" CHECK ("evenement" ~ '^(message|echeance|mail_futurlog|feu_vert|retour_stock|renvoi_cree|renvoi_expedie|perte_marquee|modification_confirmee|paiement_recu):[^[:space:]]{1,120}$'),
	CONSTRAINT "etapes_conversation_source" CHECK ("source" in ('moteur', 'echeance', 'equipe', 'evenement')),
	CONSTRAINT "etapes_conversation_issue" CHECK ("issue" in ('prevu', 'envoye', 'annule', 'equipe', 'clos', 'gele', 'rendu')),
	CONSTRAINT "etapes_conversation_lecture" CHECK ("lecture" is null or "lecture" in ('piece_recue', 'precision', 'remerciement', 'cloture', 'autre')),
	CONSTRAINT "etapes_conversation_modele" CHECK ("code_modele" is null or "code_modele" ~ '^[TF][1-9][0-9]{0,2}$'),
	CONSTRAINT "etapes_conversation_version" CHECK (char_length("version_moteur") between 1 and 80)
);--> statement-breakpoint
ALTER TABLE "simulations" DROP CONSTRAINT IF EXISTS "simulations_etat_simule";--> statement-breakpoint
ALTER TABLE "simulations" ADD CONSTRAINT "simulations_etat_simule" CHECK ("simulations"."etat_simule" is null or coalesce(jsonb_typeof("simulations"."etat_simule") = 'object' and ("simulations"."etat_simule" - array['modeleDejaEnvoye', 'messagesSortants', 'envois', 'ticketF1', 'conversation']) = '{}'::jsonb and jsonb_typeof("simulations"."etat_simule"->'envois') = 'array' and jsonb_array_length("simulations"."etat_simule"->'envois') <= 20 and jsonb_typeof("simulations"."etat_simule"->'messagesSortants') = 'number' and ("simulations"."etat_simule"->>'modeleDejaEnvoye' is null or "simulations"."etat_simule"->>'modeleDejaEnvoye' ~ '^T[0-9]{1,2}$') and ("simulations"."etat_simule"->>'ticketF1' is null or "simulations"."etat_simule"->>'ticketF1' = 'confirme') and ("simulations"."etat_simule"->'conversation' is null or jsonb_typeof("simulations"."etat_simule"->'conversation') = 'object'), false));

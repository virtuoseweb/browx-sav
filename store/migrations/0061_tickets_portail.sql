-- Lecture des tickets du support Futurlog par le portail MyFuturLog (2026-11-22) : l'API officielle n'a aucune lecture de ticket.
-- 1. Table neuve `tickets_portail` : état relevé de chaque ticket (n°, statut normalisé et brut borné, commande liée, dates, nombre de messages, date,
--    auteur et empreinte du dernier message, dossier et ticket interne rattachés). AUCUN texte libre : ni objet, ni description, ni corps de message.
-- 2. alertes : type `portail_futurlog_en_echec` (relevé en panne : connexion refusée, forme inattendue, délai ; le passage continue). Le CHECK est
--    reconstruit depuis TYPES_ALERTE courant (store/schema.ts).
-- Additive hormis le CHECK remplacé ; AUCUNE insertion dans `parametres` : `portail_futurlog_actif` absent = relevé coupé (ni connexion, ni appel).
-- Migration et code se déploient ensemble. Numéro : 0061, premier numéro libre après la 0060.
-- Retour arrière, à la main et jamais automatique (les états relevés sont perdus ; le portail les rend au relevé suivant) :
--   DELETE FROM "alertes" WHERE "type" = 'portail_futurlog_en_echec';
--   ALTER TABLE "alertes" DROP CONSTRAINT IF EXISTS "alertes_type";
--   ALTER TABLE "alertes" ADD CONSTRAINT "alertes_type" CHECK ("alertes"."type" in ('disjoncteur_ouvert', 'disjoncteur_ouvert_manuel', 'disjoncteur_ferme', 'passage_manquant', 'controle_en_echec', 'envoi_en_attente', 'valeur_perimee'));
--   DROP TABLE IF EXISTS "tickets_portail";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1798100000000;
CREATE TABLE IF NOT EXISTS "tickets_portail" (
	"ticket_futurlog" text PRIMARY KEY NOT NULL,
	"statut" text NOT NULL,
	"statut_brut" text NOT NULL,
	"commande" text,
	"cree_le" timestamp with time zone NOT NULL,
	"maj_le" timestamp with time zone NOT NULL,
	"detail_maj_le" timestamp with time zone,
	"messages" integer NOT NULL,
	"dernier_message_le" timestamp with time zone,
	"dernier_auteur" text,
	"dernier_message_empreinte" text,
	"releve_le" timestamp with time zone NOT NULL,
	"dossier_id" integer REFERENCES "dossiers"("id"),
	"ticket_id" integer REFERENCES "tickets"("id"),
	CONSTRAINT "tickets_portail_ticket" CHECK ("tickets_portail"."ticket_futurlog" ~ '^[0-9]{1,12}$'),
	CONSTRAINT "tickets_portail_statut" CHECK ("tickets_portail"."statut" in ('en_cours', 'attente_nous', 'attente_futurlog', 'resolu', 'autre')),
	CONSTRAINT "tickets_portail_statut_brut" CHECK ("tickets_portail"."statut_brut" ~ '^[a-z_]{1,20}$'),
	CONSTRAINT "tickets_portail_commande" CHECK ("tickets_portail"."commande" is null or "tickets_portail"."commande" ~ '^#[A-Z0-9-]{1,20}$'),
	CONSTRAINT "tickets_portail_messages" CHECK ("tickets_portail"."messages" >= 0),
	CONSTRAINT "tickets_portail_auteur" CHECK ("tickets_portail"."dernier_auteur" is null or "tickets_portail"."dernier_auteur" in ('futurlog', 'marchand')),
	CONSTRAINT "tickets_portail_empreinte" CHECK ("tickets_portail"."dernier_message_empreinte" is null or "tickets_portail"."dernier_message_empreinte" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "tickets_portail_dernier" CHECK (("tickets_portail"."dernier_message_le" is null) = ("tickets_portail"."dernier_auteur" is null) and ("tickets_portail"."dernier_auteur" is null) = ("tickets_portail"."dernier_message_empreinte" is null))
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tickets_portail_dossier" ON "tickets_portail" USING btree ("dossier_id");--> statement-breakpoint
ALTER TABLE "alertes" DROP CONSTRAINT IF EXISTS "alertes_type";--> statement-breakpoint
ALTER TABLE "alertes" ADD CONSTRAINT "alertes_type" CHECK ("alertes"."type" in ('disjoncteur_ouvert', 'disjoncteur_ouvert_manuel', 'disjoncteur_ferme', 'passage_manquant', 'controle_en_echec', 'envoi_en_attente', 'valeur_perimee', 'portail_futurlog_en_echec'));

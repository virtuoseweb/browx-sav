-- Fil Futurlog dans le dossier (FIL-FUTURLOG-1218, demande de Brow.X du 2026-12-18 : « on doit pouvoir voir le fil reconstitué de futurlog comme gmail »
-- et « la possibilité d'envoyer directement un ticket futurlog ») : messages publics des tickets lus au portail, gardés en clair comme les fils Gmail ;
-- messages écrits à Futurlog par l'équipe depuis le dossier, envoyés par le passage (jamais par l'application). Purement additive.
-- Retour arrière, à la main :
--   DROP TABLE IF EXISTS "messages_portail"; DROP TABLE IF EXISTS "tickets_manuels";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1801150000000;
CREATE TABLE IF NOT EXISTS "messages_portail" (
	"ticket_futurlog" text NOT NULL,
	"message_id" text NOT NULL,
	"le" timestamp with time zone NOT NULL,
	"auteur" text NOT NULL,
	"texte" text NOT NULL,
	"pieces" integer DEFAULT 0 NOT NULL,
	"lu_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messages_portail_ticket" CHECK ("messages_portail"."ticket_futurlog" ~ '^[0-9]{1,12}$'),
	CONSTRAINT "messages_portail_message_id" CHECK ("messages_portail"."message_id" ~ '^[0-9]{1,19}$'),
	CONSTRAINT "messages_portail_auteur" CHECK ("messages_portail"."auteur" in ('futurlog', 'marchand')),
	CONSTRAINT "messages_portail_texte" CHECK (char_length("messages_portail"."texte") <= 20000),
	CONSTRAINT "messages_portail_pieces" CHECK ("messages_portail"."pieces" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "messages_portail_message" ON "messages_portail" USING btree ("ticket_futurlog","message_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "messages_portail_le" ON "messages_portail" USING btree ("ticket_futurlog","le");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "tickets_manuels" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "tickets_manuels_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"dossier_id" integer NOT NULL REFERENCES "dossiers"("id"),
	"commande" text,
	"ticket_cible" text,
	"sujet" text,
	"texte" text NOT NULL,
	"auteur" text NOT NULL,
	"statut" text DEFAULT 'planifie' NOT NULL,
	"ticket_futurlog" text,
	"log_id" text,
	"detail" text,
	"annule_par" text,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"envoye_le" timestamp with time zone,
	CONSTRAINT "tickets_manuels_statut" CHECK ("tickets_manuels"."statut" in ('planifie', 'en_cours', 'envoye', 'echec', 'ambigu', 'annule')),
	CONSTRAINT "tickets_manuels_cible" CHECK (("tickets_manuels"."ticket_cible" is null and "tickets_manuels"."commande" ~ '^#[0-9]{5}$' and char_length("tickets_manuels"."sujet") between 1 and 200) or ("tickets_manuels"."ticket_cible" ~ '^[0-9]{1,12}$')),
	CONSTRAINT "tickets_manuels_texte" CHECK (char_length("tickets_manuels"."texte") between 1 and 5000),
	CONSTRAINT "tickets_manuels_auteur" CHECK (char_length("tickets_manuels"."auteur") <= 200),
	CONSTRAINT "tickets_manuels_detail" CHECK (char_length("tickets_manuels"."detail") <= 200)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tickets_manuels_dossier" ON "tickets_manuels" USING btree ("dossier_id","cree_le");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tickets_manuels_statut" ON "tickets_manuels" USING btree ("statut");

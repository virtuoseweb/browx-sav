-- Campagne `message` avec réclamation Futurlog (L9, décision de Brow.X du 2026-12-15, voie B) : la case « Ouvrir aussi la réclamation Futurlog de chaque
-- commande » est gardée sur la campagne à sa création (`reclamation_f1`, jamais reposée à chaque cible) ; chaque cible traitée par le clic écrit UNE intention
-- (commande du dossier, état Futurlog gardé en base à cet instant = état de référence). Le passage `manuels` l'exécute (jobs/actions.ts, reclamationsCampagnes) :
-- relecture Shopify et Futurlog, réservation dans `tickets` (ancrée sur une décision `aucune_action` de clé `campagne:<id>:<fil>:ancre`), un appel.
-- `issue` : null = à faire ; `reservee` = la ligne `tickets` (ticket_id) porte la suite (prevu, cree, echec, ambigu) ; sinon un refus nommé, sans appel.
-- Aucune donnée personnelle : n° de commande et états réduits de etats_futurlog (transporteur, n° de suivi, codes). Purement additive.
-- Retour arrière, à la main :
--   DROP TABLE IF EXISTS "campagnes_reclamations";
--   ALTER TABLE "campagnes" DROP CONSTRAINT IF EXISTS "campagnes_reclamation_f1";
--   ALTER TABLE "campagnes" DROP COLUMN IF EXISTS "reclamation_f1";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1801000000000;
ALTER TABLE "campagnes" ADD COLUMN IF NOT EXISTS "reclamation_f1" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "campagnes" ADD CONSTRAINT "campagnes_reclamation_f1" CHECK (not "campagnes"."reclamation_f1" or "campagnes"."type" = 'message');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "campagnes_reclamations" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY NOT NULL,
	"campagne_id" integer NOT NULL,
	"fil_id" text NOT NULL,
	"dossier_id" integer NOT NULL REFERENCES "dossiers"("id"),
	"commande" text,
	"reference" jsonb,
	"reference_vu_le" timestamp with time zone,
	"issue" text,
	"ticket_id" integer REFERENCES "tickets"("id"),
	"passage_id" integer REFERENCES "passages"("id"),
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"maj_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "campagnes_reclamations_cible" UNIQUE ("campagne_id", "fil_id"),
	CONSTRAINT "campagnes_reclamations_cible_fk" FOREIGN KEY ("campagne_id", "fil_id") REFERENCES "campagnes_cibles"("campagne_id", "fil_id"),
	CONSTRAINT "campagnes_reclamations_issue" CHECK ("campagnes_reclamations"."issue" is null or "campagnes_reclamations"."issue" in ('sans_commande', 'deja_ouverte', 'simulee', 'reservee', 'commande_illisible', 'commande_deja_traitee', 'suivi_illisible', 'etat_change', 'rendu_impossible')),
	CONSTRAINT "campagnes_reclamations_ticket" CHECK (("campagnes_reclamations"."ticket_id" is not null) = ("campagnes_reclamations"."issue" is not distinct from 'reservee')),
	CONSTRAINT "campagnes_reclamations_commande" CHECK ("campagnes_reclamations"."commande" is not null or "campagnes_reclamations"."issue" is not distinct from 'sans_commande'),
	CONSTRAINT "campagnes_reclamations_commande_courte" CHECK (char_length("campagnes_reclamations"."commande") <= 40),
	CONSTRAINT "campagnes_reclamations_reference" CHECK ("campagnes_reclamations"."reference" is null or jsonb_typeof("campagnes_reclamations"."reference") = 'array')
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "campagnes_reclamations_ticket" ON "campagnes_reclamations" USING btree ("ticket_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "campagnes_reclamations_a_faire" ON "campagnes_reclamations" USING btree ("id") WHERE "campagnes_reclamations"."issue" is null;

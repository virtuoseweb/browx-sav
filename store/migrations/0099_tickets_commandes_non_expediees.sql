-- Ticket Futurlog demandé depuis la liste « Commandes non expédiées » (COMMANDES-NON-EXPEDIEES-1219, demande de Brow.X du 2026-12-17) : cette liste n'a pas de
-- dossier (la cliente n'a rien écrit), le message de l'équipe à Futurlog (0094) peut donc n'en avoir aucun. Une colonne qui accepte null, et un index unique
-- partiel : jamais deux nouveaux tickets sans dossier pour la même commande tant que le premier n'est pas refusé ou annulé. Aucune ligne existante n'est
-- touchée (toutes ont un dossier) : l'index ne peut pas échouer sur l'existant. Purement additive.
-- Retour arrière, à la main (seulement si aucune ligne sans dossier n'existe) :
--   DROP INDEX IF EXISTS "tickets_manuels_commande_sans_dossier";
--   ALTER TABLE "tickets_manuels" ALTER COLUMN "dossier_id" SET NOT NULL;
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1801350000000;
ALTER TABLE "tickets_manuels" ALTER COLUMN "dossier_id" DROP NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "tickets_manuels_commande_sans_dossier" ON "tickets_manuels" ("commande") WHERE "dossier_id" is null and "ticket_cible" is null and "statut" in ('planifie', 'en_cours', 'envoye', 'ambigu');

-- Réponse de l'équipe qui attend un remboursement (REMBOURSER-ET-PREVENIR-1225) : une table, purement additive. La réponse préparée au clic « Je valide »
-- (envois_manuels, texte dans son brouillon Gmail) ne part qu'une fois le remboursement de cette fiche fait et relu dans Shopify. Jamais un texte ni un montant.
-- Retour arrière, à la main :
--   DROP TABLE IF EXISTS "envois_manuels_remboursement";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1801760000000;
CREATE TABLE "envois_manuels_remboursement" (
  "envoi_manuel_id" integer PRIMARY KEY REFERENCES "envois_manuels"("id") ON DELETE CASCADE,
  "fiche_id" integer NOT NULL REFERENCES "fiches_remboursement"("id") ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX "envois_manuels_remboursement_fiche" ON "envois_manuels_remboursement" ("fiche_id");

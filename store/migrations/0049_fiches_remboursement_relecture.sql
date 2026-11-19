-- Lot D, tranche 7 (lectures en lecture seule) : REMBOURSEMENT-MONTANTS-LUS et REMBOURSEMENT-RELECTURE (core/remboursement.ts, store/remboursements.ts).
-- 1. Trois manques nouveaux : `montants_incoherents` (montants lus dans Shopify qui ne tiennent pas ensemble : devise, somme au centime, lignes, déjà
--    remboursé), `commande_non_payee` (statut financier sans encaissement) et `devise_paiement` (payée dans une autre devise que l'euro) ; la liste
--    fermée de la contrainte les accepte, au plus 14 codes.
-- 2. `difference_relue_centimes` : somme remboursée relue dans Shopify à « Je l'ai fait dans Shopify », moins celle gardée à la création (registre :
--    « Le service relit la somme remboursée et confirme la différence, jamais le total ») ; null quand la lecture n'a pas pu se faire.
-- Retour arrière, à la main et jamais automatique (les fiches qui portent un manque nouveau perdent ce manque, la différence relue est perdue) :
--   ALTER TABLE "fiches_remboursement" DROP CONSTRAINT IF EXISTS "fiches_remboursement_manques";
--   UPDATE "fiches_remboursement" SET "manques" = "manques" - 'montants_incoherents' - 'commande_non_payee' - 'devise_paiement';
--   ALTER TABLE "fiches_remboursement" ADD CONSTRAINT "fiches_remboursement_manques" CHECK (coalesce(jsonb_typeof("manques") = 'array' and jsonb_array_length("manques") <= 11 and "manques" <@ jsonb_build_array('total_paye', 'port_initial', 'produits', 'frais_retour_pays', 'prix_ligne', 'difference_prix', 'ligne_expedition', 'deja_rembourse', 'depasse_le_reste', 'montant_negatif', 'deja_rembourse_partiel'), false));
--   ALTER TABLE "fiches_remboursement" DROP COLUMN IF EXISTS "difference_relue_centimes";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1796900000000;
ALTER TABLE "fiches_remboursement" ADD COLUMN IF NOT EXISTS "difference_relue_centimes" integer;--> statement-breakpoint
ALTER TABLE "fiches_remboursement" DROP CONSTRAINT IF EXISTS "fiches_remboursement_difference_relue";--> statement-breakpoint
ALTER TABLE "fiches_remboursement" ADD CONSTRAINT "fiches_remboursement_difference_relue" CHECK ("difference_relue_centimes" is null or ("difference_relue_centimes" > 0 and "etat" = 'faite'));--> statement-breakpoint
ALTER TABLE "fiches_remboursement" DROP CONSTRAINT IF EXISTS "fiches_remboursement_manques";--> statement-breakpoint
ALTER TABLE "fiches_remboursement" ADD CONSTRAINT "fiches_remboursement_manques" CHECK (coalesce(jsonb_typeof("manques") = 'array' and jsonb_array_length("manques") <= 14 and "manques" <@ jsonb_build_array('total_paye', 'port_initial', 'produits', 'frais_retour_pays', 'prix_ligne', 'difference_prix', 'ligne_expedition', 'deja_rembourse', 'depasse_le_reste', 'montant_negatif', 'deja_rembourse_partiel', 'montants_incoherents', 'commande_non_payee', 'devise_paiement'), false));

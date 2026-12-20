-- Remboursement à l'initiative d'une personne de l'équipe (REMBOURSEMENT-EQUIPE-1219, demande de Brow.X du 2026-12-19 : « que le bouton dans notre app
-- pour faire un remboursement soit dispo ») : bouton « Rembourser » de la page d'une demande (core/remboursement.ts REGLE_EQUIPE, store/remboursements.ts
-- creerFicheEquipe). Montant saisi par la personne (partiel permis), motif court et auteur gardés ; remboursé par le service au clic « Je valide » seulement.
-- 1. Règle nouvelle `demande_equipe` dans la liste fermée de `regle`.
-- 2. `demandee_par` (adresse de la personne) et `motif_demande` (3 à 200 caractères), présents exactement sur une fiche `demande_equipe`, avec un
--    montant positif et aucun manque.
-- 3. Unicité (commande, règle, simulée) rendue partielle : plusieurs demandes de l'équipe peuvent se suivre sur une commande (remboursements partiels
--    successifs) ; une seule fiche ouverte par commande reste garantie (index fiches_remboursement_ouverte, inchangé).
-- Retour arrière, à la main et jamais automatique (échoue tant qu'une fiche `demande_equipe` existe, ou que deux fiches de même commande et règle
-- existent : les retirer d'abord ; motifs et auteurs des demandes sont perdus) :
--   DROP INDEX IF EXISTS "fiches_remboursement_commande_regle";
--   ALTER TABLE "fiches_remboursement" ADD CONSTRAINT "fiches_remboursement_commande_regle" UNIQUE ("commande", "regle", "simulee");
--   ALTER TABLE "fiches_remboursement" DROP CONSTRAINT IF EXISTS "fiches_remboursement_demande_equipe";
--   ALTER TABLE "fiches_remboursement" DROP COLUMN IF EXISTS "motif_demande";
--   ALTER TABLE "fiches_remboursement" DROP COLUMN IF EXISTS "demandee_par";
--   ALTER TABLE "fiches_remboursement" DROP CONSTRAINT IF EXISTS "fiches_remboursement_regle";
--   ALTER TABLE "fiches_remboursement" ADD CONSTRAINT "fiches_remboursement_regle" CHECK ("regle" in ('annulation_avant_expedition', 'perte_choix', 'point_relais_trop_tard', 'non_retire_revenu', 'retractation_refus', 'erreur_produit_gardee', 'produit_endommage', 'express_retard', 'sans_regle'));
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1801300000000;
ALTER TABLE "fiches_remboursement" DROP CONSTRAINT IF EXISTS "fiches_remboursement_regle";
--> statement-breakpoint
ALTER TABLE "fiches_remboursement" ADD CONSTRAINT "fiches_remboursement_regle" CHECK ("regle" in ('annulation_avant_expedition', 'perte_choix', 'point_relais_trop_tard', 'non_retire_revenu', 'retractation_refus', 'erreur_produit_gardee', 'produit_endommage', 'express_retard', 'sans_regle', 'demande_equipe'));
--> statement-breakpoint
ALTER TABLE "fiches_remboursement" ADD COLUMN IF NOT EXISTS "demandee_par" text;
--> statement-breakpoint
ALTER TABLE "fiches_remboursement" ADD COLUMN IF NOT EXISTS "motif_demande" text;
--> statement-breakpoint
ALTER TABLE "fiches_remboursement" DROP CONSTRAINT IF EXISTS "fiches_remboursement_demande_equipe";
--> statement-breakpoint
ALTER TABLE "fiches_remboursement" ADD CONSTRAINT "fiches_remboursement_demande_equipe" CHECK (case when "regle" = 'demande_equipe' then not "simulee" and "demandee_par" is not null and char_length("demandee_par") between 1 and 200 and "motif_demande" is not null and char_length("motif_demande") between 3 and 200 and coalesce("montant_propose_centimes", 0) > 0 and "manques" = '[]'::jsonb else "demandee_par" is null and "motif_demande" is null end);
--> statement-breakpoint
ALTER TABLE "fiches_remboursement" DROP CONSTRAINT IF EXISTS "fiches_remboursement_commande_regle";
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "fiches_remboursement_commande_regle" ON "fiches_remboursement" ("commande", "regle", "simulee") WHERE "regle" <> 'demande_equipe';

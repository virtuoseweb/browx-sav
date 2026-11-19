-- Lot C, REMBOURSEMENTS-ECRAN-ALLEGE : deux issues manquantes de la fiche de feu vert (store/remboursements.ts, core/remboursement.ts).
-- 1. Annuler une validation faite par erreur : la fiche repasse `a_valider` (validée par et le effacés, CHECK fiches_remboursement_traces inchangé pour
--    cet état) ; qui l'avait validée et qui annule sont gardés dans journal_reglages (clé remboursement_validation_annulee), aucune colonne neuve.
-- 2. Clore une fiche devenue sans objet : état `sans_objet`, auteur et heure (sans_objet_par, sans_objet_le) ; une fiche validée puis close garde sa
--    validation. Ni refus ni « fait » : la fiche n'est plus ouverte (index fiches_remboursement_ouverte), rien n'est remboursé.
-- Retour arrière, à la main et jamais automatique (les fiches closes sans objet repassent `refusee` avec un motif écrit, faute d'état) :
--   ALTER TABLE "fiches_remboursement" DROP CONSTRAINT IF EXISTS "fiches_remboursement_traces";
--   ALTER TABLE "fiches_remboursement" DROP CONSTRAINT IF EXISTS "fiches_remboursement_etat";
--   UPDATE "fiches_remboursement" SET "etat" = 'refusee', "refusee_par" = "sans_objet_par", "refusee_le" = "sans_objet_le", "motif_refus" = 'sans objet (retour arrière de 0047)', "validee_par" = NULL, "validee_le" = NULL WHERE "etat" = 'sans_objet';
--   ALTER TABLE "fiches_remboursement" DROP CONSTRAINT IF EXISTS "fiches_remboursement_auteurs";
--   ALTER TABLE "fiches_remboursement" DROP COLUMN IF EXISTS "sans_objet_par";
--   ALTER TABLE "fiches_remboursement" DROP COLUMN IF EXISTS "sans_objet_le";
--   ALTER TABLE "fiches_remboursement" ADD CONSTRAINT "fiches_remboursement_etat" CHECK ("etat" in ('a_valider', 'a_faire_shopify', 'faite', 'refusee'));
--   ALTER TABLE "fiches_remboursement" ADD CONSTRAINT "fiches_remboursement_auteurs" CHECK (coalesce(char_length("validee_par"), 1) between 1 and 200 and coalesce(char_length("refusee_par"), 1) between 1 and 200 and coalesce(char_length("faite_par"), 1) between 1 and 200);
--   ALTER TABLE "fiches_remboursement" ADD CONSTRAINT "fiches_remboursement_traces" CHECK (case "etat" when 'a_valider' then "validee_par" is null and "validee_le" is null and "refusee_par" is null and "refusee_le" is null and "motif_refus" is null and "faite_par" is null and "faite_le" is null when 'a_faire_shopify' then "validee_par" is not null and "validee_le" is not null and "refusee_par" is null and "refusee_le" is null and "motif_refus" is null and "faite_par" is null and "faite_le" is null when 'faite' then "validee_par" is not null and "validee_le" is not null and "refusee_par" is null and "refusee_le" is null and "motif_refus" is null and "faite_par" is not null and "faite_le" is not null when 'refusee' then "validee_par" is null and "validee_le" is null and "refusee_par" is not null and "refusee_le" is not null and "motif_refus" is not null and "faite_par" is null and "faite_le" is null else false end);
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1796700000000;
ALTER TABLE "fiches_remboursement" ADD COLUMN IF NOT EXISTS "sans_objet_par" text;--> statement-breakpoint
ALTER TABLE "fiches_remboursement" ADD COLUMN IF NOT EXISTS "sans_objet_le" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "fiches_remboursement" DROP CONSTRAINT IF EXISTS "fiches_remboursement_etat";--> statement-breakpoint
ALTER TABLE "fiches_remboursement" ADD CONSTRAINT "fiches_remboursement_etat" CHECK ("etat" in ('a_valider', 'a_faire_shopify', 'faite', 'refusee', 'sans_objet'));--> statement-breakpoint
ALTER TABLE "fiches_remboursement" DROP CONSTRAINT IF EXISTS "fiches_remboursement_auteurs";--> statement-breakpoint
ALTER TABLE "fiches_remboursement" ADD CONSTRAINT "fiches_remboursement_auteurs" CHECK (coalesce(char_length("validee_par"), 1) between 1 and 200 and coalesce(char_length("refusee_par"), 1) between 1 and 200 and coalesce(char_length("faite_par"), 1) between 1 and 200 and coalesce(char_length("sans_objet_par"), 1) between 1 and 200);--> statement-breakpoint
ALTER TABLE "fiches_remboursement" DROP CONSTRAINT IF EXISTS "fiches_remboursement_traces";--> statement-breakpoint
ALTER TABLE "fiches_remboursement" ADD CONSTRAINT "fiches_remboursement_traces" CHECK (case "etat"
    when 'a_valider' then "validee_par" is null and "validee_le" is null and "refusee_par" is null and "refusee_le" is null and "motif_refus" is null and "faite_par" is null and "faite_le" is null and "sans_objet_par" is null and "sans_objet_le" is null
    when 'a_faire_shopify' then "validee_par" is not null and "validee_le" is not null and "refusee_par" is null and "refusee_le" is null and "motif_refus" is null and "faite_par" is null and "faite_le" is null and "sans_objet_par" is null and "sans_objet_le" is null
    when 'faite' then "validee_par" is not null and "validee_le" is not null and "refusee_par" is null and "refusee_le" is null and "motif_refus" is null and "faite_par" is not null and "faite_le" is not null and "sans_objet_par" is null and "sans_objet_le" is null
    when 'refusee' then "validee_par" is null and "validee_le" is null and "refusee_par" is not null and "refusee_le" is not null and "motif_refus" is not null and "faite_par" is null and "faite_le" is null and "sans_objet_par" is null and "sans_objet_le" is null
    when 'sans_objet' then ("validee_par" is null) = ("validee_le" is null) and "refusee_par" is null and "refusee_le" is null and "motif_refus" is null and "faite_par" is null and "faite_le" is null and "sans_objet_par" is not null and "sans_objet_le" is not null
    else false end);

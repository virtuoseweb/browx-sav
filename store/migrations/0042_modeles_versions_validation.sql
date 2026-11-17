-- Lot 3, tranche 2 (porte H8) : une version de modèle n'est envoyable par le moteur de conversation que validée par une personne (adresse et instant).
-- Colonnes nulles : aucune version existante n'est validée (enregistrerModele crée toujours une version non validée). Les deux ou aucune.
-- Retour arrière, à la main et jamais automatique :
--   ALTER TABLE "modeles_versions" DROP CONSTRAINT IF EXISTS "modeles_versions_validation";
--   ALTER TABLE "modeles_versions" DROP COLUMN IF EXISTS "validee_le";
--   ALTER TABLE "modeles_versions" DROP COLUMN IF EXISTS "validee_par";
ALTER TABLE "modeles_versions" ADD COLUMN IF NOT EXISTS "validee_par" text;--> statement-breakpoint
ALTER TABLE "modeles_versions" ADD COLUMN IF NOT EXISTS "validee_le" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "modeles_versions" ADD CONSTRAINT "modeles_versions_validation" CHECK (("modeles_versions"."validee_par" is null) = ("modeles_versions"."validee_le" is null) and ("modeles_versions"."validee_par" is null or char_length("modeles_versions"."validee_par") <= 200));

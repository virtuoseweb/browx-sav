-- Lot 3, tranche 1 (rejeu chaîné) : ce que le service aurait laissé après un rang simulé, et si la décision du rang a lu un fait modifiable.
-- Colonnes nulles pour les lignes d'avant : un rang > 1 sans état est lu « non mesurable » (application/lib/simule.ts), jamais « seul ».
-- Retour arrière, à la main et jamais automatique (les lignes écrites restent, seules les deux colonnes disparaissent) :
--   ALTER TABLE "simulations" DROP CONSTRAINT IF EXISTS "simulations_etat_simule";
--   ALTER TABLE "simulations" DROP COLUMN IF EXISTS "faits_non_dates";
--   ALTER TABLE "simulations" DROP COLUMN IF EXISTS "etat_simule";
ALTER TABLE "simulations" ADD COLUMN IF NOT EXISTS "etat_simule" jsonb;--> statement-breakpoint
ALTER TABLE "simulations" ADD COLUMN IF NOT EXISTS "faits_non_dates" boolean;--> statement-breakpoint
ALTER TABLE "simulations" ADD CONSTRAINT "simulations_etat_simule" CHECK ("simulations"."etat_simule" is null or coalesce(jsonb_typeof("simulations"."etat_simule") = 'object' and ("simulations"."etat_simule" - array['modeleDejaEnvoye', 'messagesSortants', 'envois', 'ticketF1']) = '{}'::jsonb and jsonb_typeof("simulations"."etat_simule"->'envois') = 'array' and jsonb_array_length("simulations"."etat_simule"->'envois') <= 20 and jsonb_typeof("simulations"."etat_simule"->'messagesSortants') = 'number' and ("simulations"."etat_simule"->>'modeleDejaEnvoye' is null or "simulations"."etat_simule"->>'modeleDejaEnvoye' ~ '^T[0-9]{1,2}$') and ("simulations"."etat_simule"->>'ticketF1' is null or "simulations"."etat_simule"->>'ticketF1' = 'confirme'), false));

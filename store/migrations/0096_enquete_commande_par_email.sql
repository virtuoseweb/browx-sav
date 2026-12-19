-- Commande retrouvée par l'adresse e-mail (ENQUETE-COMMANDE-EMAIL-1219, mandat de Brow.X du 2026-12-19 : « bien chercher trier l'information ») :
-- quand le dossier n'a pas de n° de commande (la cliente ne l'a pas écrit, ou le fil a été repris par l'équipe avant toute lecture), l'enquête cherche
-- les commandes récentes passées avec l'adresse de l'expéditrice. Une seule : son n° est gardé ici, à part du n° du dossier (jamais deviné, il reste
-- vide), pour l'enquête, le fil Futurlog et la page de la demande. Plusieurs ou aucune : null. Aucune adresse n'est gardée. Purement additive.
-- Retour arrière, à la main :
--   ALTER TABLE "enquetes_examens" DROP CONSTRAINT IF EXISTS "enquetes_examens_commande_par_email";
--   ALTER TABLE "enquetes_examens" DROP COLUMN IF EXISTS "commande_par_email";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1801250000000;
ALTER TABLE "enquetes_examens" ADD COLUMN IF NOT EXISTS "commande_par_email" text;
--> statement-breakpoint
ALTER TABLE "enquetes_examens" DROP CONSTRAINT IF EXISTS "enquetes_examens_commande_par_email";
--> statement-breakpoint
ALTER TABLE "enquetes_examens" ADD CONSTRAINT "enquetes_examens_commande_par_email" CHECK ("commande_par_email" is null or "commande_par_email" ~ '^#[A-Z0-9-]{1,20}$');

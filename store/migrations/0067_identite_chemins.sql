-- Lot « faits de la demande » (Simon, 2026-11-23 : « plusieurs moyens de trouver ou retrouver l'info en faisant les bons liens ») : chemins de rattachement
-- de la cliente ajoutés à la liste fermée de `decisions.retrouve_par` (store/schema.ts CHEMINS_IDENTITE, jobs/identite.ts) : `suivi` (n° de suivi cité,
-- colis Futurlog lu), `email_cite` (adresse écrite par la cliente), `telephone` (téléphone écrit). Aucune donnée écrite : seul le code du chemin.
-- Numéro : 0067, premier numéro libre après la 0066 (à renuméroter à la fusion si un autre lot l'a prise).
-- Retour arrière : aucune ligne ne porte encore un chemin nouveau avant le premier passage ; sinon les remettre à null avant de rétablir la 0027 :
--   UPDATE "decisions" SET "retrouve_par" = NULL WHERE "retrouve_par" in ('suivi', 'email_cite', 'telephone');
--   ALTER TABLE "decisions" DROP CONSTRAINT "decisions_retrouve_par";
--   ALTER TABLE "decisions" ADD CONSTRAINT "decisions_retrouve_par" CHECK ("decisions"."retrouve_par" in ('adresse', 'nom', 'commande'));
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1798700000000;
ALTER TABLE "decisions" DROP CONSTRAINT "decisions_retrouve_par";--> statement-breakpoint
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_retrouve_par" CHECK ("decisions"."retrouve_par" in ('adresse', 'suivi', 'commande', 'email_cite', 'telephone', 'nom'));

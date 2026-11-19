-- Lot C, LEVEE-TICKET-AMBIGU : un ticket Futurlog `prevu` (appel jamais conclu) ou `ambigu` (issue incertaine) comptait sans fin comme réclamation
-- ouverte (G13, « Ce que le service attend », Journal du jour). L'administration le lève après avoir vérifié dans MyFuturLog : statut `leve`
-- (store/reglages.ts leverTicketAmbigu, journal `ticket_futurlog_leve` dans la même transaction). Jamais repris par le passage (requeteReserverTicket
-- ne reprend que `echec`), jamais un appel à Futurlog.
-- Retour arrière, à la main et jamais automatique (les tickets levés repassent `ambigu`, jamais repris par le passage ; leur détail n'a pas
-- été touché, et leur statut d'origine, `prevu` ou `ambigu`, reste dans le journal `ticket_futurlog_leve`, champ `avant`) :
--   ALTER TABLE "tickets" DROP CONSTRAINT IF EXISTS "tickets_statut";
--   UPDATE "tickets" SET "statut" = 'ambigu' WHERE "statut" = 'leve';
--   ALTER TABLE "tickets" ADD CONSTRAINT "tickets_statut" CHECK ("statut" in ('prevu', 'cree', 'ambigu', 'echec'));
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1796800000000;
ALTER TABLE "tickets" DROP CONSTRAINT IF EXISTS "tickets_statut";--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_statut" CHECK ("statut" in ('prevu', 'cree', 'ambigu', 'echec', 'leve'));

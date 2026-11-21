-- H13, revue de la page Réglages (constat « fiche réservée puis rattachée à un second fil ») : la conversation sûre d'une fiche sans annulation du service
-- (store/remboursements.ts FIL_DE_FICHE : un seul fil dans le dossier, une décision du routeur) est figée sur la fiche au moment où le service réserve
-- refundCreate (reserverRemboursement). Avant, elle était recalculée à chaque lecture : un second fil rattaché après la réservation laissait la fiche
-- `rembourse_en_cours` ou `ambigu` sans relecture, sans exception ni T53. La décision suffit : elle porte le fil, le message auquel T53 répond et le
-- demandeur haché. Effacée avec la réservation sur un refus sûr (issueRemboursementService). Colonne nullable, aucune donnée réécrite.
-- Retour arrière, à la main et jamais automatique (après avoir vérifié qu'aucune fiche `rembourse_en_cours` ni `ambigu` ne la porte) :
--   ALTER TABLE "fiches_remboursement" DROP CONSTRAINT "fiches_remboursement_conversation_reelle";
--   ALTER TABLE "fiches_remboursement" DROP COLUMN "decision_conversation_id";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1797600000000;
ALTER TABLE "fiches_remboursement" ADD COLUMN IF NOT EXISTS "decision_conversation_id" integer REFERENCES "decisions"("id");--> statement-breakpoint
ALTER TABLE "fiches_remboursement" ADD CONSTRAINT "fiches_remboursement_conversation_reelle" CHECK ("decision_conversation_id" is null or not "simulee");

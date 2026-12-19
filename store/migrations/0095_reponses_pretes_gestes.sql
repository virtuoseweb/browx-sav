-- Gestes conseillés avec la réponse prête (REPONSE-PRETE-1219, mandat de Brow.X du 2026-12-19 : « qu'un minimum de commande soit laissé à l'équipe ») :
-- le brouillon préparé par le passage dit aussi ce que l'équipe fait d'habitude dans cette situation (ticket transporteur, remboursement, annulation,
-- modification d'adresse, renvoi, geste commercial, facture). Des codes fermés, jamais un texte ; rien n'est fait : une personne confirme chaque geste.
-- Purement additive : les lignes existantes gardent une liste vide.
-- Retour arrière, à la main :
--   ALTER TABLE "reponses_pretes" DROP CONSTRAINT IF EXISTS "reponses_pretes_gestes";
--   ALTER TABLE "reponses_pretes" DROP COLUMN IF EXISTS "gestes";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1801200000000;
ALTER TABLE "reponses_pretes" ADD COLUMN IF NOT EXISTS "gestes" text[] DEFAULT '{}'::text[] NOT NULL;
--> statement-breakpoint
ALTER TABLE "reponses_pretes" DROP CONSTRAINT IF EXISTS "reponses_pretes_gestes";
--> statement-breakpoint
ALTER TABLE "reponses_pretes" ADD CONSTRAINT "reponses_pretes_gestes" CHECK (cardinality("gestes") <= 7 and "gestes" <@ array['ticket_transporteur', 'remboursement', 'annulation', 'modification_adresse', 'renvoi', 'geste_commercial', 'facture']::text[]);

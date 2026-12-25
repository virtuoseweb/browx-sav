-- Pièces jointes des messages à Futurlog (PIECES-FUTURLOG-1225) : une table, purement additive. Une ligne par pièce choisie : où la relire dans Gmail
-- au moment de l'envoi (fil, message, partie). Jamais son nom, ni ses octets.
-- Retour arrière, à la main :
--   DROP TABLE IF EXISTS "tickets_manuels_pieces";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1801750000000;
CREATE TABLE "tickets_manuels_pieces" (
  "ticket_manuel_id" integer NOT NULL REFERENCES "tickets_manuels"("id") ON DELETE CASCADE,
  "rang" integer NOT NULL,
  "fil_id" text NOT NULL,
  "message_gmail" text NOT NULL,
  "partie" text NOT NULL,
  CONSTRAINT "tickets_manuels_pieces_pk" PRIMARY KEY ("ticket_manuel_id", "rang"),
  CONSTRAINT "tickets_manuels_pieces_rang" CHECK ("rang" between 1 and 10),
  CONSTRAINT "tickets_manuels_pieces_fil" CHECK ("fil_id" ~ '^[A-Za-z0-9_-]{1,100}$'),
  CONSTRAINT "tickets_manuels_pieces_message" CHECK ("message_gmail" ~ '^[A-Za-z0-9_-]{1,100}$'),
  CONSTRAINT "tickets_manuels_pieces_partie" CHECK ("partie" ~ '^(r|[0-9]{1,4}([.][0-9]{1,4}){0,9})$')
);

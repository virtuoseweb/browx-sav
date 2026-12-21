-- Réponses types Futurlog enregistrées par l'équipe (réunion du 21/12 : « permettre la sauvegarde des réponses types et des nouveaux tickets Futurlog ») :
-- un titre, l'objet d'un nouveau ticket (null : réponse dans un ticket existant) et le texte, où le n° de commande et le n° de ticket sont remplacés par
-- {numero_commande} et {numero_ticket} à l'enregistrement (application/lib/modeles-futurlog.ts). Proposées dans « Réponses types Futurlog » du dossier,
-- remplies pour la commande choisie, envoyées seulement au clic « Envoyer à Futurlog ». Aucun service, aucun job ni l'IA ne lisent cette table.
-- Purement additive. Retour arrière, à la main :
--   DROP TABLE IF EXISTS "modeles_futurlog_equipe";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1801500000000;
CREATE TABLE IF NOT EXISTS "modeles_futurlog_equipe" (
  "id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "titre" text NOT NULL,
  "sujet" text,
  "contenu" text NOT NULL,
  "cree_par" text NOT NULL,
  "cree_le" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "modeles_futurlog_equipe_titre" CHECK (char_length(btrim("titre")) between 1 and 80),
  CONSTRAINT "modeles_futurlog_equipe_sujet" CHECK ("sujet" is null or char_length(btrim("sujet")) between 1 and 200),
  CONSTRAINT "modeles_futurlog_equipe_contenu" CHECK (char_length(btrim("contenu")) between 1 and 5000),
  CONSTRAINT "modeles_futurlog_equipe_cree_par" CHECK (char_length("cree_par") between 1 and 200)
);

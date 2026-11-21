-- H13, fin (conception `h12/h13-fin.md` §3 et §6, points 5 et 6) : réponse tirée de la base en automatique (K8). Deux index uniques sur `envois`, en
-- filet de la conversation (store/conversations.ts reserverEnvoi : `sujet_pris`) :
-- 5. `envois_reponse_base_unique` : une ligne `reponses_base` ne part qu'une fois (une ligne `envois` au plus par reponse_base_id).
-- 6. `envois_une_reponse_produit` : au plus une réponse de question produit (`BASE` ou `T15`) par message de la cliente, même si deux passages se
--    croisent (`envois_fil_code` ne l'empêche pas : deux codes). Par message et non par fil : une nouvelle question plus tard dans le fil reste possible.
--    Avant de le créer, la migration vérifie qu'aucun doublon n'existe et échoue en le nommant (jamais une ligne supprimée).
-- 7. `etapes_conversation_modele` admet `BASE` : la réponse tirée de la base est réservée dans la conversation du dossier comme tout envoi
--    (store/conversations.ts reserverEnvoi, code_modele = code de la ligne `envois`) ; sans cela l'intention `prevu` échouerait.
-- AUCUNE insertion dans `parametres` : position automatique et plafonds se posent dans /reglages (H13). store/schema.ts décrit les deux index.
-- Retour arrière, à la main et jamais automatique (après avoir vérifié qu'aucune étape de conversation `BASE` n'existe) :
--   ALTER TABLE "etapes_conversation" DROP CONSTRAINT "etapes_conversation_modele";
--   ALTER TABLE "etapes_conversation" ADD CONSTRAINT "etapes_conversation_modele" CHECK ("code_modele" is null or "code_modele" ~ '^[TF][1-9][0-9]{0,2}$');
--   DROP INDEX IF EXISTS "envois_une_reponse_produit";
--   DROP INDEX IF EXISTS "envois_reponse_base_unique";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1797500000000;
DO $$
DECLARE doublon text;
BEGIN
  SELECT "fil_id" || ' / ' || "message_gmail" INTO doublon FROM "envois" WHERE "code_message" in ('BASE', 'T15')
    GROUP BY "fil_id", "message_gmail" HAVING count(*) > 1 LIMIT 1;
  IF doublon IS NOT NULL THEN
    RAISE EXCEPTION 'migration 0055 : deux réponses de question produit pour le même message (fil / message : %), à trancher avant la migration', doublon;
  END IF;
END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "envois_reponse_base_unique" ON "envois" ("reponse_base_id") WHERE "reponse_base_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "envois_une_reponse_produit" ON "envois" ("fil_id", "message_gmail") WHERE "code_message" in ('BASE', 'T15');--> statement-breakpoint
ALTER TABLE "etapes_conversation" DROP CONSTRAINT "etapes_conversation_modele";--> statement-breakpoint
ALTER TABLE "etapes_conversation" ADD CONSTRAINT "etapes_conversation_modele" CHECK ("code_modele" is null or "code_modele" ~ '^([TF][1-9][0-9]{0,2}|BASE)$');

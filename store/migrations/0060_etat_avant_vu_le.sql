-- Lot « mesures réelles » (2026-11-22) : `observations_colis.etat_avant_vu_le`, dernière vue de la commande dans l'état précédent, posée par le passage quand l'état
-- change (jobs/passage.ts observer, store/db.ts fusionnerObservation), conservée tant que l'état ne change pas, nulle à la première vue. Elle borne par le bas la date
-- d'un changement d'état : la livraison (état 90) a eu lieu entre elle et `etat_depuis` (jobs/entree.ts commandeLue, livreeLe). Colonne nullable, aucune donnée réécrite
-- (les lignes existantes restent nulles : livreeLe reste null pour elles), AUCUNE insertion dans `parametres`.
-- Revue adverse du lot : `livree_vue_le`, première vue en état livré (90), posée une seule fois. Sans elle, un retour 90, autre, 90 placerait la borne basse
-- après une livraison déjà vue (délai sous-estimé, T64 à tort) : la borne n'est posée que si l'entrée courante en 90 est la première (livree_vue_le = etat_depuis).
-- Colonne nullable, aucune donnée réécrite : une ligne d'avant la migration reçoit sa valeur au passage suivant (fusionnerObservation, historique inconnu traité en prudent).
-- Migration et code se déploient ensemble.
-- Numéro : 0060, premier numéro libre après la 0059 (lot V5).
-- Retour arrière, à la main et jamais automatique :
--   ALTER TABLE "observations_colis" DROP COLUMN IF EXISTS "livree_vue_le";
--   ALTER TABLE "observations_colis" DROP COLUMN IF EXISTS "etat_avant_vu_le";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1798000000000;
ALTER TABLE "observations_colis" ADD COLUMN IF NOT EXISTS "etat_avant_vu_le" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "observations_colis" ADD COLUMN IF NOT EXISTS "livree_vue_le" timestamp with time zone;

-- Rapport TVA (Simon, 2026-12-15 : « pays, taux, TVA, remboursements, anomalies ») : pays de livraison (code ISO à deux lettres, aucune adresse) et
-- lignes de taxe de chaque commande ([{ "taux": 20, "centimes": 1667 }]). Nuls pour une commande calculée avant cette migration. Purement additive.
-- Retour arrière, à la main :
--   ALTER TABLE "ventes_commandes" DROP COLUMN IF EXISTS "pays", DROP COLUMN IF EXISTS "taxes";
ALTER TABLE "ventes_commandes" ADD COLUMN IF NOT EXISTS "pays" text;--> statement-breakpoint
ALTER TABLE "ventes_commandes" ADD COLUMN IF NOT EXISTS "taxes" jsonb;--> statement-breakpoint
ALTER TABLE "ventes_commandes" ADD CONSTRAINT "ventes_commandes_pays" CHECK ("pays" is null or "pays" ~ '^[A-Z]{2}$');--> statement-breakpoint
ALTER TABLE "ventes_commandes" ADD CONSTRAINT "ventes_commandes_taxes" CHECK ("taxes" is null or jsonb_typeof("taxes") = 'array');

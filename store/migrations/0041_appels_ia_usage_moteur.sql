-- Lot 3, tranche 2 : usage `moteur` (choix d'un modèle par le moteur de conversation, en ombre seulement), une ligne par appel.
-- Retour arrière, à la main (après suppression des lignes `moteur`) : reposer la liste de 0032.
ALTER TABLE "appels_ia" DROP CONSTRAINT "appels_ia_usage";--> statement-breakpoint
ALTER TABLE "appels_ia" ADD CONSTRAINT "appels_ia_usage" CHECK ("appels_ia"."usage" in ('tri_A', 'tri_B', 'sous_categorie', 'enquete', 'agent', 'juge', 'evaluation', 'autre', 'pieces', 'moteur'));

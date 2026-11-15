ALTER TABLE "appels_ia" DROP CONSTRAINT "appels_ia_usage";--> statement-breakpoint
ALTER TABLE "appels_ia" ADD CONSTRAINT "appels_ia_usage" CHECK ("appels_ia"."usage" in ('tri_A', 'tri_B', 'sous_categorie', 'enquete', 'agent', 'juge', 'evaluation', 'autre', 'pieces'));

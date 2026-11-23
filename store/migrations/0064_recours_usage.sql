-- Moteur en dernier recours (lot 1, Simon, 2026-11-23, core/recours.ts) : usage `recours` dans `appels_ia`, pour que chaque appel du recours de l'ombre
-- ait sa ligne (coût dans le plafond mensuel, appels du jour relus pour `recours_max_jour`). Le CHECK est reconstruit depuis USAGES_IA courant.
-- Additive hormis le CHECK remplacé ; AUCUNE insertion dans `parametres` : `recours_actif` absent = actif en ombre (core/recours-reglages.ts).
-- Numéro : 0064, premier numéro libre après la 0063 (à renuméroter à la fusion si un autre lot l'a prise).
-- Retour arrière, à la main et jamais automatique (les coûts du recours sont perdus) :
--   DELETE FROM "appels_ia" WHERE "usage" = 'recours';
--   ALTER TABLE "appels_ia" DROP CONSTRAINT IF EXISTS "appels_ia_usage";
--   ALTER TABLE "appels_ia" ADD CONSTRAINT "appels_ia_usage" CHECK ("usage" in ('tri_A', 'tri_B', 'sous_categorie', 'enquete', 'agent', 'juge', 'evaluation', 'autre', 'pieces', 'moteur', 'connaissance', 'reponse_base', 'redaction', 'juge_redaction', 'suite'));
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1798400000000;
ALTER TABLE "appels_ia" DROP CONSTRAINT IF EXISTS "appels_ia_usage";--> statement-breakpoint
ALTER TABLE "appels_ia" ADD CONSTRAINT "appels_ia_usage" CHECK ("appels_ia"."usage" in ('tri_A', 'tri_B', 'sous_categorie', 'enquete', 'agent', 'juge', 'evaluation', 'autre', 'pieces', 'moteur', 'connaissance', 'reponse_base', 'redaction', 'juge_redaction', 'suite', 'recours'));

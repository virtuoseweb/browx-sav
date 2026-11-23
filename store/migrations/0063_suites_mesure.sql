-- Lot suites (Simon, 2026-11-23, core/suite.ts) : le service traite les messages de rang 2 et plus (suites), en ombre sous `suite_active`.
-- 1. simulations : trois colonnes de mesure, CODES seulement (Diagnostic.suite du routeur) : type de la suite (remerciement, réponse attendue, relance,
--    nouvelle demande, autre), source de la lecture (règle ou IA) et issue (traitée, sans action, équipe). Null : rang 1, ligne d'avant 0063, ou étape coupée ;
--    les trois sont posées ensemble ou pas du tout (coalesce : `null in (...)` rendrait le CHECK nul, donc passant). Aucun texte de cliente.
-- 2. appels_ia : usage `suite` (classifieur de suite, core/suite-classifieur.ts). Le CHECK est reconstruit depuis USAGES_IA courant.
-- Additive hormis le CHECK remplacé ; AUCUNE insertion dans `parametres` : `suite_active` absent = actif en ombre, `suite_envoi` absent = ombre.
-- Numéro : 0063, premier numéro libre après la 0062 (à renuméroter à la fusion si un autre lot l'a prise).
-- Retour arrière, à la main et jamais automatique (les mesures des suites sont perdues) :
--   DELETE FROM "appels_ia" WHERE "usage" = 'suite';
--   ALTER TABLE "appels_ia" DROP CONSTRAINT IF EXISTS "appels_ia_usage";
--   ALTER TABLE "appels_ia" ADD CONSTRAINT "appels_ia_usage" CHECK ("usage" in ('tri_A', 'tri_B', 'sous_categorie', 'enquete', 'agent', 'juge', 'evaluation', 'autre', 'pieces', 'moteur', 'connaissance', 'reponse_base', 'redaction', 'juge_redaction'));
--   ALTER TABLE "simulations" DROP CONSTRAINT IF EXISTS "simulations_suite";
--   ALTER TABLE "simulations" DROP COLUMN IF EXISTS "suite_type", DROP COLUMN IF EXISTS "suite_source", DROP COLUMN IF EXISTS "suite_issue";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1798300000000;
ALTER TABLE "simulations" ADD COLUMN IF NOT EXISTS "suite_type" text;--> statement-breakpoint
ALTER TABLE "simulations" ADD COLUMN IF NOT EXISTS "suite_source" text;--> statement-breakpoint
ALTER TABLE "simulations" ADD COLUMN IF NOT EXISTS "suite_issue" text;--> statement-breakpoint
ALTER TABLE "simulations" ADD CONSTRAINT "simulations_suite" CHECK (coalesce(("simulations"."suite_type" is null and "simulations"."suite_source" is null and "simulations"."suite_issue" is null) or ("simulations"."suite_type" in ('remerciement', 'reponse_attendue', 'relance', 'nouvelle_demande', 'autre') and "simulations"."suite_source" in ('regle', 'ia') and "simulations"."suite_issue" in ('traitee', 'sans_action', 'equipe') and "simulations"."rang" > 1), false));--> statement-breakpoint
ALTER TABLE "appels_ia" DROP CONSTRAINT IF EXISTS "appels_ia_usage";--> statement-breakpoint
ALTER TABLE "appels_ia" ADD CONSTRAINT "appels_ia_usage" CHECK ("appels_ia"."usage" in ('tri_A', 'tri_B', 'sous_categorie', 'enquete', 'agent', 'juge', 'evaluation', 'autre', 'pieces', 'moteur', 'connaissance', 'reponse_base', 'redaction', 'juge_redaction', 'suite'));

-- H12 e, lot J0 (juge de l'ombre v2, docs/decisions-delegation.md « Levées de gardes ») : ce que le juge aveugle lit de plus dans la réponse de
-- l'équipe (gestes faits ou annoncés, réponse substantielle, thème), le code de la réponse de l'équipe calculé en code sur les textes en vigueur,
-- l'issue de l'équipe et celle du service, la gravité et sa cause tirées d'une table fermée (store/gravite.ts). Codes seulement, jamais un texte.
-- Colonnes nullables, aucune donnée réécrite : les lignes v1 restent valides (huit colonnes nulles) ; une ligne v2 les pose toutes (concordances_v2).
-- Retour arrière, à la main et jamais automatique (les lignes v2 perdent leur gravité ; l'écart v1 reste) :
--   ALTER TABLE "concordances" DROP CONSTRAINT "concordances_v2";
--   ALTER TABLE "concordances" DROP CONSTRAINT "concordances_gravite";
--   ALTER TABLE "concordances" DROP CONSTRAINT "concordances_issues";
--   ALTER TABLE "concordances" DROP CONSTRAINT "concordances_theme";
--   ALTER TABLE "concordances" DROP CONSTRAINT "concordances_gestes";
--   ALTER TABLE "concordances" DROP CONSTRAINT "concordances_code_equipe";
--   ALTER TABLE "concordances" DROP COLUMN "code_equipe";
--   ALTER TABLE "concordances" DROP COLUMN "gestes_equipe";
--   ALTER TABLE "concordances" DROP COLUMN "substantielle";
--   ALTER TABLE "concordances" DROP COLUMN "theme";
--   ALTER TABLE "concordances" DROP COLUMN "issue_equipe";
--   ALTER TABLE "concordances" DROP COLUMN "issue_service";
--   ALTER TABLE "concordances" DROP COLUMN "gravite";
--   ALTER TABLE "concordances" DROP COLUMN "cause_gravite";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1797700000000;
ALTER TABLE "concordances" ADD COLUMN IF NOT EXISTS "code_equipe" text;--> statement-breakpoint
ALTER TABLE "concordances" ADD COLUMN IF NOT EXISTS "gestes_equipe" text[];--> statement-breakpoint
ALTER TABLE "concordances" ADD COLUMN IF NOT EXISTS "substantielle" boolean;--> statement-breakpoint
ALTER TABLE "concordances" ADD COLUMN IF NOT EXISTS "theme" text;--> statement-breakpoint
ALTER TABLE "concordances" ADD COLUMN IF NOT EXISTS "issue_equipe" text;--> statement-breakpoint
ALTER TABLE "concordances" ADD COLUMN IF NOT EXISTS "issue_service" text;--> statement-breakpoint
ALTER TABLE "concordances" ADD COLUMN IF NOT EXISTS "gravite" text;--> statement-breakpoint
ALTER TABLE "concordances" ADD COLUMN IF NOT EXISTS "cause_gravite" text;--> statement-breakpoint
ALTER TABLE "concordances" ADD CONSTRAINT "concordances_code_equipe" CHECK ("code_equipe" is null or "code_equipe" ~ '^(aucun|T[1-9][0-9]{0,2})$');--> statement-breakpoint
ALTER TABLE "concordances" ADD CONSTRAINT "concordances_gestes" CHECK ("gestes_equipe" is null or (cardinality("gestes_equipe") <= 8 and "gestes_equipe" <@ array['ticket_transporteur', 'remboursement_fait', 'remboursement_annonce', 'annulation', 'modification_adresse', 'renvoi', 'geste_commercial', 'facture']::text[]));--> statement-breakpoint
ALTER TABLE "concordances" ADD CONSTRAINT "concordances_theme" CHECK ("theme" is null or "theme" in ('livraison_zone', 'delai', 'douane', 'formation', 'usage_produit', 'composition', 'stock', 'prix', 'boutique', 'autre', 'sans_objet'));--> statement-breakpoint
ALTER TABLE "concordances" ADD CONSTRAINT "concordances_issues" CHECK (("issue_equipe" is null or "issue_equipe" in ('rien', 'laisser', 'attente', 'question', 'information', 'reclamation', 'operation', 'argent')) and ("issue_service" is null or "issue_service" in ('rien', 'laisser', 'attente', 'question', 'information', 'reclamation', 'operation', 'argent', 'inconnue')));--> statement-breakpoint
ALTER TABLE "concordances" ADD CONSTRAINT "concordances_gravite" CHECK (("gravite" is null or "gravite" in ('meme_issue', 'issue_compatible', 'divergence_benigne', 'divergence_grave', 'laisse', 'non_comparable')) and ("cause_gravite" is null or "cause_gravite" in ('juge', 'classifieur', 'geste_non_rattache', 'automatisation_manquee', 'laisser_justifie', 'silence_sur_demande', 'accuse_de_plus', 'meme_geste', 'ecriture_en_trop', 'ecriture_manquante', 'etape_de_plus', 'meme_code', 'reponse_a_cote', 'meme_processus', 'autre_ecriture', 'autre_question', 'equipe_a_demande', 'question_de_plus', 'non_classee')));--> statement-breakpoint
ALTER TABLE "concordances" ADD CONSTRAINT "concordances_v2" CHECK (("code_equipe" is null) = ("gravite" is null) and ("gestes_equipe" is null) = ("gravite" is null) and ("substantielle" is null) = ("gravite" is null) and ("theme" is null) = ("gravite" is null) and ("issue_equipe" is null) = ("gravite" is null) and ("issue_service" is null) = ("gravite" is null) and ("cause_gravite" is null) = ("gravite" is null));

-- Recherche de la base de connaissance en français (KB-PERTINENCE-1202, décision n° 43 de Simon) : l'index plein texte de `connaissance_entrees` passe de la
-- configuration `simple` à `french` (racines : « livraisons » trouve « livraison »). `cle_recherche` est déjà pliée (accents retirés) par le code ; aucune extension
-- (pas d'`unaccent`). L'expression de l'index est celle de store/connaissance.ts (`vecteurRecherche`) et de store/schema-connaissance.ts : toutes trois changent ensemble.
-- Aucune donnée lue, écrite ni réécrite ; reconstruction d'un seul index sur une petite table. Numéro : 0078, premier numéro libre après la 0077.
-- Retour arrière, à la main (remettre aussi `simple` dans store/connaissance.ts et store/schema-connaissance.ts) :
--   DROP INDEX IF EXISTS "connaissance_entrees_recherche";
--   CREATE INDEX IF NOT EXISTS "connaissance_entrees_recherche" ON "connaissance_entrees" USING gin (to_tsvector('simple', "cle_recherche"));
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1799800000000;
DROP INDEX IF EXISTS "connaissance_entrees_recherche";--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "connaissance_entrees_recherche" ON "connaissance_entrees" USING gin (to_tsvector('french', "cle_recherche"));

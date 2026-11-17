-- Tranche 3a (catalogue H10, décisions H9 à H11) : la contrainte de modeles_versions ne liste plus les codes un par un ; elle n'accepte que leur forme,
-- T<n> (message à la cliente) ou F<n> (ticket Futurlog), n de 1 à 999. La liste fermée vit dans le code (core/modeles.ts, estCodeModele, catalogue
-- core/catalogue-modeles.ts) et filtre chaque écriture (store/modeles.ts, exigerCode) : ajouter un modèle ne demande plus de migration.
-- Retour arrière, à la main et jamais automatique (refusé tant qu'une version d'un code nouveau existe : la supprimer d'abord, décision de Simon) :
--   ALTER TABLE "modeles_versions" DROP CONSTRAINT "modeles_versions_code";
--   ALTER TABLE "modeles_versions" ADD CONSTRAINT "modeles_versions_code" CHECK ("modeles_versions"."code" in ('T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'T10', 'T11', 'T12', 'T13', 'T15', 'T16', 'T18', 'T19', 'T20', 'T21', 'T22', 'F1', 'F2', 'F3', 'F4', 'F5'));
ALTER TABLE "modeles_versions" DROP CONSTRAINT "modeles_versions_code";--> statement-breakpoint
ALTER TABLE "modeles_versions" ADD CONSTRAINT "modeles_versions_code" CHECK ("modeles_versions"."code" ~ '^[TF][1-9][0-9]{0,2}$');

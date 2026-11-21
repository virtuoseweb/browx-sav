-- Lot V3a (h12/auto-validations.md D-V3a, constats lus de Futurlog) : `mails_futurlog_statut` élargi à `erreur_reconnue` (ticket F2) et `adresse_modifiee` (ticket F7),
-- les deux statuts qu'un e-mail de Futurlog peut porter quand une formule réglée par l'administration est lue AVANT le séparateur de l'historique
-- (core/futurlog-mail.ts lireCorpsFuturlog ; store/enquetes.ts rattacherMailFuturlog, store/constats-lus.ts). La liste est celle de STATUTS_MAIL_FUTURLOG
-- (store/migration-0058.test.ts la compare). Aucune colonne, aucune donnée réécrite, AUCUNE insertion dans `parametres` : `constat_lu_futurlog` et les formules se
-- posent dans /reglages par l'administration (défaut : coupé, vide).
-- Numéro : 0058, premier numéro libre (le plan disait 0059, le lot B n'a livré aucune migration) ; le suivi V5-T13-TROP-TARD réservait aussi 0058 : à renuméroter à la fusion.
-- Retour arrière, à la main et jamais automatique (échoue tant qu'une ligne porte un statut neuf : les retirer d'abord) :
--   ALTER TABLE "mails_futurlog" DROP CONSTRAINT IF EXISTS "mails_futurlog_statut";
--   ALTER TABLE "mails_futurlog" ADD CONSTRAINT "mails_futurlog_statut" CHECK ("statut" in ('recue', 'mise_a_jour', 'resolue', 'autre'));
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1797800000000;
ALTER TABLE "mails_futurlog" DROP CONSTRAINT IF EXISTS "mails_futurlog_statut";--> statement-breakpoint
ALTER TABLE "mails_futurlog" ADD CONSTRAINT "mails_futurlog_statut" CHECK ("statut" in ('recue', 'mise_a_jour', 'resolue', 'autre', 'erreur_reconnue', 'adresse_modifiee'));

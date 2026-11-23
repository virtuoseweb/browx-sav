-- Portail MyFuturLog, auteur d'un message (mesure du 2026-11-23 sur 2 353 messages réels) : `User.IsLogisticProvider` vaut false pour TOUS les auteurs,
-- agents Futurlog compris ; l'auteur `futurlog` se lit désormais aussi par `IsExtendedOperationsUser` ou `IsSuperAdmin` (connectors/futurlog-portail.ts
-- auteurDuMessage). Les lignes déjà relevées portent `dernier_auteur = 'marchand'` à tort : `detail_maj_le` remis à null fait relire le détail de chaque
-- ticket aux passages suivants (jobs/portail-futurlog.ts, plafond de détails par passage inchangé, le reste se rattrape). Aucune autre colonne modifiée,
-- aucun texte libre écrit ; l'auteur reste celui d'avant jusqu'à la relecture de son ticket (le signal « Futurlog a répondu » ne peut que s'allumer).
-- Numéro : 0066, premier numéro libre après la 0065 (à renuméroter à la fusion si un autre lot l'a prise).
-- Retour arrière : aucune donnée à restaurer (la date du dernier détail lu n'est qu'un repère de relecture) ; retirer la ligne du journal :
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1798600000000;
UPDATE "tickets_portail" SET "detail_maj_le" = NULL;

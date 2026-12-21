-- SUITE-EQUIPE-1221 : message de suite écrit par l'équipe quand sa propre réponse est déjà le dernier message du fil. `apres_message` = id Gmail
-- du dernier message du fil au moment d'écrire ; le passage ne refuse que ce qui est arrivé après lui (jobs/envoi-manuel.ts, controlerFilManuel).
ALTER TABLE "envois_manuels" ADD COLUMN IF NOT EXISTS "apres_message" text;

-- Relance des réclamations Futurlog (décision de Brow.X, réunion du 2026-11-30, qui remplace H10 c « aucune relance ni aucun délai vers Futurlog ») :
-- « relance tous les 4 jours, autant de fois que nécessaire ». Table neuve `relances_futurlog` (store/schema.ts) : une ligne par relance d'un ticket F1,
-- F2 ou F3 (modèles F8, F4, F5 par ReplySupportRequest), écrite avant l'appel ; `simulee` pour la piste d'ombre (aucun appel), rangs à part.
-- Purement additive : aucune donnée écrite, aucune table existante touchée, aucune insertion dans `parametres` (`relance_futurlog_active` absent = ouvert,
-- mais rien ne part tant que `envoi_actif`, le mode du passage et celui du flux ne sont pas en envoi : ligne simulée seulement). Les échéances des
-- conversations ne sont pas utilisées : la contrainte `conversations_futurlog` (0044) reste entière. Aucun texte : code, empreinte, LogId.
-- Numéro : 0076, premier numéro libre après la 0075.
-- Retour arrière, à la main et jamais automatique (l'historique des relances est perdu) :
--   DROP TABLE IF EXISTS "relances_futurlog";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1799600000000;
CREATE TABLE IF NOT EXISTS "relances_futurlog" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "relances_futurlog_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"ticket_id" integer NOT NULL REFERENCES "tickets"("id"),
	"rang" integer NOT NULL,
	"simulee" boolean NOT NULL,
	"passage_id" integer NOT NULL REFERENCES "passages"("id"),
	"code_modele" text NOT NULL,
	"statut" text NOT NULL,
	"detail" text,
	"log_id" text,
	"modele_empreinte" text,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"resultat_le" timestamp with time zone,
	CONSTRAINT "relances_futurlog_rang" UNIQUE("ticket_id","simulee","rang"),
	CONSTRAINT "relances_futurlog_rang_positif" CHECK ("relances_futurlog"."rang" >= 1),
	CONSTRAINT "relances_futurlog_statut" CHECK ("relances_futurlog"."statut" in ('simulee', 'prevu', 'envoyee', 'ambigu', 'echec')),
	CONSTRAINT "relances_futurlog_piste" CHECK ("relances_futurlog"."simulee" = ("relances_futurlog"."statut" = 'simulee')),
	CONSTRAINT "relances_futurlog_code" CHECK ("relances_futurlog"."code_modele" in ('F8', 'F4', 'F5')),
	CONSTRAINT "relances_futurlog_detail_court" CHECK (char_length("relances_futurlog"."detail") <= 200)
);

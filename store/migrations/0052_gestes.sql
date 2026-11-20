-- H12 b, lot A : écritures préparées puis confirmées (annulation, modification d'adresse, renvoi ; conception `h12/ecritures.md` §7). Une fiche par
-- geste : préparée par le service (réelle, ou simulée en ombre), confirmée ou refusée par une personne, puis exécutée par jobs/actions.ts (lot D, seul
-- module d'écriture). Règles pures et listes fermées : core/gestes.ts ; seul accès à la table : store/gestes.ts. AUCUNE colonne d'adresse, de nom ni de
-- texte : l'adresse n'est gardée que par son empreinte HMAC (core/hachage.ts) et son pays (code ISO à deux lettres, `pays_garde`, lot D : « pays
-- inchangé » relu avant le ticket F7), `detail` est un code court, jamais un texte de Shopify ou de Futurlog.
-- tickets : F6 (annulation) et F7 (modification d'adresse) admis par la base ; CODES_TICKET de store/schema.ts va de F1 à F7 depuis le lot D.
-- Retour arrière, à la main et jamais automatique (les fiches écrites sont perdues ; échoue tant qu'un ticket F6 ou F7 existe : le retirer d'abord) :
--   DROP TABLE IF EXISTS "gestes";
--   ALTER TABLE "tickets" DROP CONSTRAINT IF EXISTS "tickets_code_action";
--   ALTER TABLE "tickets" ADD CONSTRAINT "tickets_code_action" CHECK ("code_action" in ('F1', 'F2', 'F3', 'F4', 'F5'));
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1797200000000;
CREATE TABLE IF NOT EXISTS "gestes" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "gestes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"dossier_id" integer NOT NULL REFERENCES "dossiers"("id"),
	"decision_id" integer NOT NULL REFERENCES "decisions"("id"),
	"fil_id" text NOT NULL REFERENCES "fils"("id"),
	"message_gmail" text NOT NULL,
	"commande" text NOT NULL,
	"type" text NOT NULL,
	"simule" boolean NOT NULL,
	"voie" text NOT NULL,
	"etat" text DEFAULT 'a_confirmer' NOT NULL,
	"etape" text,
	"lignes" jsonb,
	"empreinte_adresse" text,
	"pays_garde" text,
	"position" text NOT NULL,
	"confirme_par" text,
	"confirme_le" timestamp with time zone,
	"refuse_par" text,
	"refuse_le" timestamp with time zone,
	"motif_refus" text,
	"sans_objet_par" text,
	"sans_objet_le" timestamp with time zone,
	"constat" text,
	"constat_par" text,
	"constat_le" timestamp with time zone,
	"ticket_id" integer REFERENCES "tickets"("id"),
	"commande_renvoi" text,
	"detail" text,
	"mesure" text,
	"mesure_le" timestamp with time zone,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"fait_le" timestamp with time zone,
	CONSTRAINT "gestes_commande_type" UNIQUE("commande","type","simule"),
	CONSTRAINT "gestes_commande" CHECK ("commande" ~ '^#[0-9]{4,7}$'),
	CONSTRAINT "gestes_commande_renvoi" CHECK ("commande_renvoi" is null or "commande_renvoi" ~ '^#[0-9]{4,7}$'),
	CONSTRAINT "gestes_message_gmail" CHECK (char_length("message_gmail") between 1 and 200),
	CONSTRAINT "gestes_type" CHECK ("type" in ('annulation', 'adresse', 'renvoi')),
	CONSTRAINT "gestes_voie" CHECK ("voie" in ('cancelorder', 'ticket_f6', 'ticket_f7', 'ordercreate')),
	CONSTRAINT "gestes_type_voie" CHECK (case "type" when 'annulation' then "voie" in ('cancelorder', 'ticket_f6') when 'adresse' then "voie" = 'ticket_f7' when 'renvoi' then "voie" = 'ordercreate' else false end),
	CONSTRAINT "gestes_etat" CHECK ("etat" in ('a_confirmer', 'confirme', 'attente_futurlog', 'fait', 'trop_tard', 'refuse', 'sans_objet', 'echec', 'ambigu')),
	CONSTRAINT "gestes_etape" CHECK ("etape" is null or "etape" in ('cancelorder', 'ordercancel_apres_cancelorder', 'ticket_f6', 'attente_constat_f6', 'ordercancel_apres_f6', 'ordercancel_job', 'ticket_f7', 'attente_constat_f7', 'ordercreate')),
	CONSTRAINT "gestes_position" CHECK ("position" in ('ombre', 'confirme', 'auto')),
	CONSTRAINT "gestes_simule" CHECK (not "simule" or "etat" = 'a_confirmer'),
	CONSTRAINT "gestes_simule_position" CHECK ("simule" = ("position" = 'ombre')),
	CONSTRAINT "gestes_constat" CHECK ("constat" is null or "constat" in ('futurlog_fait', 'futurlog_trop_tard', 'repris')),
	CONSTRAINT "gestes_mesure" CHECK ("mesure" is null or "mesure" in ('accord', 'desaccord', 'inconnu')),
	CONSTRAINT "gestes_mesure_le" CHECK (("mesure" is null) = ("mesure_le" is null)),
	CONSTRAINT "gestes_lignes" CHECK ((("type" = 'renvoi') = ("lignes" is not null)) and ("lignes" is null or (jsonb_typeof("lignes") = 'array' and jsonb_array_length("lignes") between 1 and 50))),
	CONSTRAINT "gestes_adresse" CHECK (("type" = 'adresse' or ("empreinte_adresse" is null and "pays_garde" is null)) and ("empreinte_adresse" is null or "empreinte_adresse" ~ '^[0-9a-f]{64}$') and ("pays_garde" is null or "pays_garde" ~ '^[A-Z]{2}$')),
	CONSTRAINT "gestes_detail" CHECK ("detail" is null or "detail" ~ '^[a-z0-9_]{1,60}$'),
	CONSTRAINT "gestes_auteurs" CHECK (coalesce(char_length("confirme_par"), 1) between 1 and 200 and coalesce(char_length("refuse_par"), 1) between 1 and 200 and coalesce(char_length("sans_objet_par"), 1) between 1 and 200 and coalesce(char_length("constat_par"), 1) between 1 and 200),
	CONSTRAINT "gestes_motif" CHECK ("motif_refus" is null or char_length("motif_refus") between 3 and 500),
	CONSTRAINT "gestes_constat_traces" CHECK (("constat" is null) = ("constat_par" is null) and ("constat_par" is null) = ("constat_le" is null)),
	CONSTRAINT "gestes_traces" CHECK (case "etat"
    when 'a_confirmer' then "confirme_par" is null and "confirme_le" is null and "refuse_par" is null and "refuse_le" is null and "motif_refus" is null and "sans_objet_par" is null and "sans_objet_le" is null and "constat" is null and "ticket_id" is null and "commande_renvoi" is null and "fait_le" is null
    when 'confirme' then ("position" = 'auto' or ("confirme_par" is not null and "confirme_le" is not null)) and "refuse_par" is null and "refuse_le" is null and "motif_refus" is null and "sans_objet_par" is null and "sans_objet_le" is null and "fait_le" is null
    when 'attente_futurlog' then ("position" = 'auto' or ("confirme_par" is not null and "confirme_le" is not null)) and "ticket_id" is not null and "refuse_par" is null and "refuse_le" is null and "motif_refus" is null and "sans_objet_le" is null and "fait_le" is null
    when 'fait' then ("position" = 'auto' or ("confirme_par" is not null and "confirme_le" is not null)) and "fait_le" is not null and "refuse_par" is null and "refuse_le" is null and "motif_refus" is null and "sans_objet_le" is null
    when 'trop_tard' then ("position" = 'auto' or ("confirme_par" is not null and "confirme_le" is not null)) and coalesce("constat" = 'futurlog_trop_tard', false) and "refuse_par" is null and "refuse_le" is null and "motif_refus" is null and "fait_le" is null
    when 'refuse' then "refuse_par" is not null and "refuse_le" is not null and "motif_refus" is not null and "confirme_par" is null and "confirme_le" is null and "sans_objet_le" is null and "fait_le" is null
    when 'sans_objet' then "sans_objet_le" is not null and ("sans_objet_par" is not null or "detail" is not null) and "refuse_par" is null and "refuse_le" is null and "motif_refus" is null and "fait_le" is null
    when 'echec' then ("position" = 'auto' or ("confirme_par" is not null and "confirme_le" is not null)) and "detail" is not null and "refuse_par" is null and "refuse_le" is null and "motif_refus" is null and "fait_le" is null
    when 'ambigu' then ("position" = 'auto' or ("confirme_par" is not null and "confirme_le" is not null)) and "detail" is not null and "refuse_par" is null and "refuse_le" is null and "motif_refus" is null and "fait_le" is null
    else false end)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "gestes_ouvert_commande" ON "gestes" ("commande", "simule") WHERE "etat" in ('a_confirmer', 'confirme', 'attente_futurlog', 'ambigu');--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "gestes_ouvert_dossier" ON "gestes" ("dossier_id", "simule") WHERE "etat" in ('a_confirmer', 'confirme', 'attente_futurlog', 'ambigu');--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "gestes_dossier" ON "gestes" ("dossier_id");--> statement-breakpoint
ALTER TABLE "tickets" DROP CONSTRAINT IF EXISTS "tickets_code_action";--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_code_action" CHECK ("code_action" in ('F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7'));

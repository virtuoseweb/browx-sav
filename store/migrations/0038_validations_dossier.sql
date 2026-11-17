CREATE TABLE "validations_dossier" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "validations_dossier_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"dossier_id" integer NOT NULL,
	"fil_id" text NOT NULL,
	"code_action" text NOT NULL,
	"commande" text NOT NULL,
	"auteur" text NOT NULL,
	"message_vu" text NOT NULL,
	"message_cite" text,
	"variables" jsonb NOT NULL,
	"pieces" jsonb NOT NULL,
	"statut" text DEFAULT 'validee' NOT NULL,
	"annule_par" text,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"annule_le" timestamp with time zone,
	CONSTRAINT "validations_dossier_code" UNIQUE("dossier_id","code_action"),
	CONSTRAINT "validations_dossier_code_action" CHECK ("validations_dossier"."code_action" in ('F2', 'F3')),
	CONSTRAINT "validations_dossier_statut" CHECK ("validations_dossier"."statut" in ('validee', 'annulee')),
	CONSTRAINT "validations_dossier_commande" CHECK ("validations_dossier"."commande" ~ '^#[0-9]{5}$'),
	CONSTRAINT "validations_dossier_auteur_court" CHECK (char_length("validations_dossier"."auteur") between 1 and 200),
	CONSTRAINT "validations_dossier_annule_par_court" CHECK (char_length("validations_dossier"."annule_par") <= 200),
	CONSTRAINT "validations_dossier_message_cite" CHECK (("validations_dossier"."code_action" = 'F2') = ("validations_dossier"."message_cite" is not null)),
	CONSTRAINT "validations_dossier_variables" CHECK (coalesce(jsonb_typeof("validations_dossier"."variables") = 'object' and case "validations_dossier"."code_action"
    when 'F2' then char_length("validations_dossier"."variables" ->> 'sku') between 1 and 200 and jsonb_typeof("validations_dossier"."variables" -> 'sku') = 'string' and char_length("validations_dossier"."variables" ->> 'quantite') between 1 and 200 and jsonb_typeof("validations_dossier"."variables" -> 'quantite') = 'string' and char_length("validations_dossier"."variables" ->> 'produit_et_quantite_commandes') between 1 and 200 and jsonb_typeof("validations_dossier"."variables" -> 'produit_et_quantite_commandes') = 'string' and char_length("validations_dossier"."variables" ->> 'produit_et_quantite_recus') between 1 and 200 and jsonb_typeof("validations_dossier"."variables" -> 'produit_et_quantite_recus') = 'string' and ("validations_dossier"."variables" - array['sku', 'quantite', 'produit_et_quantite_commandes', 'produit_et_quantite_recus']) = '{}'::jsonb
    when 'F3' then char_length("validations_dossier"."variables" ->> 'date_livraison') between 1 and 200 and jsonb_typeof("validations_dossier"."variables" -> 'date_livraison') = 'string' and char_length("validations_dossier"."variables" ->> 'signature_livraison') between 1 and 200 and jsonb_typeof("validations_dossier"."variables" -> 'signature_livraison') = 'string' and ("validations_dossier"."variables" - array['date_livraison', 'signature_livraison']) = '{}'::jsonb
    else false end, false)),
	CONSTRAINT "validations_dossier_pieces" CHECK (coalesce(jsonb_typeof("validations_dossier"."pieces") = 'array' and jsonb_array_length("validations_dossier"."pieces") between 1 and 3, false))
);
--> statement-breakpoint
ALTER TABLE "validations_dossier" ADD CONSTRAINT "validations_dossier_dossier_id_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."dossiers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "validations_dossier" ADD CONSTRAINT "validations_dossier_fil_id_fils_id_fk" FOREIGN KEY ("fil_id") REFERENCES "public"."fils"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "validations_dossier_fil" ON "validations_dossier" USING btree ("fil_id");

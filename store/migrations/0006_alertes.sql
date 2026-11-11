CREATE TABLE "alertes" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "alertes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"type" text NOT NULL,
	"flux" text,
	"detail" text NOT NULL,
	"envoyee_le" timestamp with time zone,
	"acquittee_le" timestamp with time zone,
	CONSTRAINT "alertes_type" CHECK ("alertes"."type" in ('disjoncteur_ouvert', 'disjoncteur_ouvert_manuel', 'disjoncteur_ferme', 'passage_manquant')),
	CONSTRAINT "alertes_detail_court" CHECK (char_length("alertes"."detail") <= 200)
);
--> statement-breakpoint
CREATE INDEX "alertes_cree_le" ON "alertes" USING btree ("cree_le");
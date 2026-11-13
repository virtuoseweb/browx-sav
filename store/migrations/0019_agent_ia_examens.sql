CREATE TABLE "enquetes_examens" (
	"dossier_id" integer PRIMARY KEY NOT NULL,
	"examine_le" timestamp with time zone NOT NULL,
	"shopify_codes" text[],
	"shopify_lu_le" timestamp with time zone,
	CONSTRAINT "enquetes_examens_shopify" CHECK ("enquetes_examens"."shopify_codes" is null or (cardinality("enquetes_examens"."shopify_codes") between 1 and 20 and array_to_string("enquetes_examens"."shopify_codes", ',') ~ '^shopify_[a-z_:0-9,]+$'))
);
--> statement-breakpoint
ALTER TABLE "enquetes_appels" ADD COLUMN "empreinte" text;--> statement-breakpoint
ALTER TABLE "enquetes_examens" ADD CONSTRAINT "enquetes_examens_dossier_id_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."dossiers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "enquetes_appels_dossier" ON "enquetes_appels" USING btree ("dossier_id","le");--> statement-breakpoint
ALTER TABLE "enquetes_appels" ADD CONSTRAINT "enquetes_appels_empreinte" CHECK ("enquetes_appels"."empreinte" is null or "enquetes_appels"."empreinte" ~ '^[0-9a-f]{64}$');
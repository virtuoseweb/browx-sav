ALTER TABLE "decisions" ADD COLUMN "client_shopify_id" text;--> statement-breakpoint
ALTER TABLE "decisions" ADD COLUMN "commandes_retrouvees" text[];--> statement-breakpoint
ALTER TABLE "decisions" ADD COLUMN "retrouve_par" text;--> statement-breakpoint
ALTER TABLE "decisions" ADD COLUMN "categorie_formulaire" text;--> statement-breakpoint
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_retrouve_par" CHECK ("decisions"."retrouve_par" in ('adresse', 'nom'));--> statement-breakpoint
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_identite_courte" CHECK (char_length("decisions"."client_shopify_id") <= 20 and char_length("decisions"."categorie_formulaire") <= 80);--> statement-breakpoint
CREATE INDEX "decisions_client_shopify" ON "decisions" USING btree ("demandeur_hache","decide_le") WHERE "decisions"."client_shopify_id" is not null;

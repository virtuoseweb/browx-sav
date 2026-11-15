ALTER TABLE "decisions" DROP CONSTRAINT "decisions_retrouve_par";--> statement-breakpoint
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_retrouve_par" CHECK ("decisions"."retrouve_par" in ('adresse', 'nom', 'commande'));--> statement-breakpoint
CREATE INDEX "decisions_client_shopify_id" ON "decisions" USING btree ("client_shopify_id") WHERE "decisions"."client_shopify_id" is not null;

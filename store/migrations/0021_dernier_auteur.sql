ALTER TABLE "fils" ADD COLUMN "dernier_auteur" text;--> statement-breakpoint
ALTER TABLE "fils" ADD COLUMN "dernier_message_le" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "fils" ADD COLUMN "dernier_auteur_releve_le" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "fils" ADD CONSTRAINT "fils_dernier_auteur" CHECK ("fils"."dernier_auteur" in ('cliente', 'equipe', 'service', 'inconnu'));
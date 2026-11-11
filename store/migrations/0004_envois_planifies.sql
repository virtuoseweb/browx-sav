ALTER TABLE "envois" DROP CONSTRAINT "envois_statut";--> statement-breakpoint
ALTER TABLE "envois" ADD COLUMN "au_plus_tot" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "envois" ADD COLUMN "transporteur" text;--> statement-breakpoint
ALTER TABLE "envois" ADD COLUMN "colis" integer;--> statement-breakpoint
ALTER TABLE "envois" ADD CONSTRAINT "envois_statut" CHECK ("envois"."statut" in ('planifie', 'prevu', 'envoye', 'ambigu', 'echec', 'annule'));
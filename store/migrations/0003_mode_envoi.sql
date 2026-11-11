ALTER TABLE "passages" DROP CONSTRAINT "passages_mode";--> statement-breakpoint
ALTER TABLE "passages" ADD CONSTRAINT "passages_mode" CHECK ("passages"."mode" in ('ombre', 'brouillon', 'envoi'));
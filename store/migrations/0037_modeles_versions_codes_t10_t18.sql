ALTER TABLE "modeles_versions" DROP CONSTRAINT "modeles_versions_code";--> statement-breakpoint
ALTER TABLE "modeles_versions" ADD CONSTRAINT "modeles_versions_code" CHECK ("modeles_versions"."code" in ('T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'T10', 'T11', 'T12', 'T13', 'T15', 'T16', 'T18', 'F1', 'F2', 'F3', 'F4', 'F5'));

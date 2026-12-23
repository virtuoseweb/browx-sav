// DOCUMENTS-IA-1223 : un envoi `REDACTION` auquel le code a joint un document (core/documents-ia.ts) vaut la demande de T7 ou de T4 : même attente, même
// relance, même lecture de la pièce au retour. Lu en SQL brut sur `redactions` (store/schema-redaction.ts importe core/redaction.ts, client d'IA, que
// store/conversations.ts ne doit jamais charger). Noms écrits en clair : interpolée, la colonne extérieure sortirait non qualifiée.
import { sql } from 'drizzle-orm';
import type { CodeDocument } from '../core/documents-ia.ts';

// Mêmes codes que core/documents-ia.ts codeDuDocument (égalité testée dans jobs/parcours/documents-ia.test.ts).
const CAS = `case when 'attestation_jointe' = any("doc"."faits_cites") or 'attestation_a_completer' = any("doc"."faits_cites") then 'T7' when 'justificatifs_joints' = any("doc"."faits_cites") then 'T4' when 'justificatifs_sans_numero' = any("doc"."faits_cites") then 'T183' end`;
export const documentDeLEnvoi = sql<CodeDocument | null>`(select ${sql.raw(CAS)} from "redactions" "doc" where "doc"."id" = "envois"."redaction_id")`;
// Codes gardés avec cette rédaction : photos déjà reçues, que le contrôle au retour n'exige pas (core/documents-ia.ts photosDejaRecues).
export const faitsDeLEnvoi = sql<string[] | null>`(select "doc"."faits_cites" from "redactions" "doc" where "doc"."id" = "envois"."redaction_id")`;
// Relance (T24) planifiée par l'échéance : elle copie la décision de sa question ; celle-ci était une réponse de l'IA avec un document : lequel (jobs/actions.ts, flux).
export const documentDeLaQuestion = sql<CodeDocument | null>`(select ${sql.raw(CAS)} from "envois" "q" join "redactions" "doc" on "doc"."id" = "q"."redaction_id" where "q"."decision_id" = "envois"."decision_id" and "q"."id" <> "envois"."id" order by "q"."id" desc limit 1)`;

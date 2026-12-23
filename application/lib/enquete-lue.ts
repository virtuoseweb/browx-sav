// Lecture de l'enquête d'une demande (lot D1) : l'interrupteur `enquete_active`, la dernière version écrite pour le dossier, la dernière
// décision du dossier, dans l'ordre exact du passage qui écrit l'enquête (store/enquetes.ts, dossiersAEnqueter : `decide_le` décroissant,
// puis `id` décroissant, sans filtre sur l'exécuteur), et si la demande est traitée : close (store/vue-client.ts, estOuvert) ou dernière décision
// marquée « C'est réglé » après elle (lib/demandes-base.ts, marquesDesDecisions). Les gardes et les mots sont dans lib/enquete-equipe.ts.
// Lue par la page de la demande et par l'outil `lire_enquete` de l'agent (lib/agent-sav.ts) : mêmes gardes, mêmes mots. Rien d'écrit.
import { and, desc, eq, inArray } from 'drizzle-orm';
import { estCodeRedaction } from '../../core/redaction.ts';
import type { Db } from '../../store/db.ts';
import { enqueteActive } from '../../store/enquetes.ts';
import { decisions, dossiers, enquetes, envois } from '../../store/schema.ts';
import { estOuvert } from '../../store/vue-client.ts';
import { marquesDesDecisions } from './demandes-base.ts';
import type { LectureEnquete } from './enquete-equipe.ts';

export async function lireEnqueteDemande(db: Db, dossierId: number, maintenant: Date): Promise<LectureEnquete> {
  const [active, [e], [d], [dossier]] = await Promise.all([
    enqueteActive(db),
    db.select({
      version: enquetes.version, decisionId: enquetes.decisionId, etat: enquetes.etat, prochaineAction: enquetes.prochaineAction,
      modeleConseille: enquetes.modeleConseille, confiance: enquetes.confiance, faits: enquetes.faits, luLe: enquetes.luLe,
    }).from(enquetes).where(eq(enquetes.dossierId, dossierId)).orderBy(desc(enquetes.version)).limit(1),
    db.select({ id: decisions.id }).from(decisions).where(eq(decisions.dossierId, dossierId)).orderBy(desc(decisions.decideLe), desc(decisions.id)).limit(1),
    db.select({ closLe: dossiers.closLe, majLe: dossiers.majLe }).from(dossiers).where(eq(dossiers.id, dossierId)).limit(1),
  ]);
  const derniereDecisionId = d?.id ?? null;
  const close = dossier !== undefined && !estOuvert(dossier, maintenant);
  const reglee = !close && derniereDecisionId !== null && (await marquesDesDecisions(db, [derniereDecisionId])).has(derniereDecisionId);
  // Réponse de l'IA (voie C) partie ou prête à partir (comme application/lib/demandes.ts reponduParIA) pour cette décision : le conseil « reprenez la demande vous-même » n'est plus vrai (RESUME-REPONSE-IA-1222).
  const partis = derniereDecisionId === null ? [] : await db.select({ code: envois.codeMessage }).from(envois).where(and(eq(envois.decisionId, derniereDecisionId), inArray(envois.statut, ['envoye', 'prevu', 'planifie'])));
  return { active, enquete: e ?? null, derniereDecisionId, traitee: close || reglee, repondueParIA: partis.some((x) => estCodeRedaction(x.code)) };
}

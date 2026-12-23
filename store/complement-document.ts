// DOCUMENTS-IA-1223 (Simon, 2026-12-23 : « vérifier qu'il soit complété avant de faire les actions ») : attestation demandée, revenue incomplète. Une ligne
// `redactions` à texte FIXE (aucune IA) porte ce qui manque en codes ; jobs/actions.ts la planifie comme toute rédaction et y joint le formulaire vierge. Une par
// conversation (index unique fil + rang + clé) : la seconde fois, rien n'est déposé et l'équipe reprend.
import type { Db } from './db.ts';
import { redactions } from './schema-redaction.ts';
import { GABARIT_COMPLEMENT, PREFIXE_COMPLEMENT } from '../core/redaction.ts';

const VERSION_COMPLEMENT = 'complement-1';

export async function deposerComplement(db: Pick<Db, 'insert'>, c: { filId: string; passageId: number; faits: string[] }): Promise<number | null> {
  const [l] = await db.insert(redactions).values({
    filId: c.filId, rang: 1, versionOmbre: `${PREFIXE_COMPLEMENT}${c.filId}`.slice(0, 200), passageId: c.passageId, intention: 'livre_non_recu', issue: 'ok', acte: 'information',
    faitsCites: c.faits, gabarit: GABARIT_COMPLEMENT, version: VERSION_COMPLEMENT,
  }).onConflictDoNothing().returning({ id: redactions.id });
  return l?.id ?? null;
}

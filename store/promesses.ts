// TRAITEES-JUSTES-1225 (Simon, 2026-12-25 : « certains dossiers sont placés dans traité par le service alors que non », 826) : réponses de l'IA envoyées depuis 14 jours,
// dernier mot de la conversation, dont la demande n'est pas revenue à l'équipe. jobs/actions.ts relit le texte : s'il annonce une suite, l'équipe la voit. Lecture seule.
// Écartées : demande close ou marquée réglée, réponse suivie d'une autre (service, équipe), demande déjà suivie chez Futurlog.
import { sql } from 'drizzle-orm';
import type { Db } from './db.ts';

export const PROMESSES_JOURS = 14;
export interface PromesseARelire { messageId: string; filId: string; demandeurHache: string | null; codeMessage: string; redactionId: number }
export async function promessesARelire(db: Pick<Db, 'execute'>): Promise<PromesseARelire[]> {
  const l = await db.execute(sql`select e.message_id, e.fil_id, e.demandeur_hache, e.code_message, e.redaction_id
    from envois e join dossiers d on d.id = e.dossier_id join fils f on f.id = e.fil_id
    where e.statut = 'envoye' and e.redaction_id is not null and e.envoye_le > now() - make_interval(days => ${PROMESSES_JOURS}) and d.clos_le is null and f.dernier_auteur = 'service'
      and not exists (select 1 from decisions x where x.message_gmail = 'attente:' || e.message_id)
      and not exists (select 1 from envois s where s.dossier_id = e.dossier_id and s.statut = 'envoye' and s.envoye_le > e.envoye_le)
      and not exists (select 1 from envois_manuels m where m.dossier_id = e.dossier_id and m.statut = 'envoye' and m.envoye_le > e.envoye_le)
      and not exists (select 1 from tickets_manuels t where t.dossier_id = e.dossier_id and t.statut not in ('annule', 'echec') and t.cree_le > e.cree_le - interval '10 minutes')
      and not exists (select 1 from exceptions_traitees t join decisions x on x.id = t.decision_id where x.dossier_id = e.dossier_id and t.traitee_le > e.envoye_le)
    order by e.id limit 50`);
  return (l as unknown as Record<string, unknown>[]).map((r) => ({
    messageId: r.message_id as string, filId: r.fil_id as string, demandeurHache: (r.demandeur_hache as string | null) ?? null, codeMessage: r.code_message as string, redactionId: Number(r.redaction_id),
  }));
}

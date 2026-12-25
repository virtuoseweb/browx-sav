// PREUVES-FUTURLOG-1225 (demande 893 : Futurlog attendait des photos depuis deux jours, la cliente les avait envoyées la veille dans une autre conversation) : tickets où le
// dernier message est celui de Futurlog, qui attend notre réponse, et où personne n'a répondu ni ne va le faire. Le texte est trié en code (core/preuves-futurlog.ts). Lecture seule.
import { sql } from 'drizzle-orm';
import type { Db } from './db.ts';

export interface PreuveAttendue { ticket: string; dossierId: number; commande: string | null; texte: string; le: Date }
export const RELEVE_HEURES_MAX = 24; // relevé plus vieux : l'équipe a pu répondre dans MyFuturLog sans que nous le sachions
export const DEMANDE_JOURS_MAX = 15;
export async function preuvesAttendues(db: Pick<Db, 'execute'>, maintenant: Date): Promise<PreuveAttendue[]> {
  const t = maintenant.toISOString();
  const l = await db.execute(sql`select p.ticket_futurlog as ticket, p.dossier_id as "dossierId", p.commande, m.texte, m.le
    from tickets_portail p join dossiers d on d.id = p.dossier_id
    join lateral (select texte, le, auteur from messages_portail x where x.ticket_futurlog = p.ticket_futurlog order by x.le desc, x.message_id desc limit 1) m on true
    where p.statut = 'attente_nous' and p.dernier_auteur = 'futurlog' and m.auteur = 'futurlog' and d.clos_le is null
      and m.le > ${t}::timestamptz - make_interval(days => ${DEMANDE_JOURS_MAX})
      and exists (select 1 from parametres r where r.cle = 'portail_futurlog_liste_le' and r.valeur::timestamptz > ${t}::timestamptz - make_interval(hours => ${RELEVE_HEURES_MAX}))
      and not exists (select 1 from tickets_manuels tm where tm.ticket_cible = p.ticket_futurlog and tm.statut <> 'annule' and tm.cree_le > m.le)
    order by m.le limit 20`);
  return (l as unknown as Record<string, unknown>[]).map((r) => ({
    ticket: r.ticket as string, dossierId: Number(r.dossierId), commande: (r.commande as string | null) ?? null, texte: String(r.texte), le: new Date(r.le as string),
  }));
}

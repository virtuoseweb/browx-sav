// Ce qui interdit une annulation SANS clic, relu en base (ANNULATION-AUTO-1228) : à la préparation de la fiche, puis juste avant la demande à Futurlog (`avantEnvoi`), après les décisions du
// passage, quand les conversations et les tickets du portail viennent d'être relus. Un seul obstacle suffit : la fiche attend un clic. Lecture seule.
import { sql } from 'drizzle-orm';
import type { Db } from './db.ts';
import { ticketsDesCommandes } from './tickets-commande.ts';

const MERCIS = ['remerciement_apres_reponse', 'suite_remerciement', 'cloture_formule'] as const; // motifs du routeur pour un merci sans demande (core/route.ts)
export type ObstacleAnnulation = 'ticket_existant' | 'conversation_reprise' | 'ecrit_ailleurs';

// Un ticket ouvert, récent, ou une liste du portail trop ancienne pour le savoir ; une conversation que l'équipe tient ; et, avant l'envoi, un message plus récent que celui du geste (ou
// lue récemment sans date) dans une autre conversation de la même demande ou de la même cliente : « finalement je la garde » peut y être écrit.
export async function obstacleAnnulationAuto(
  // `depuisDecision` (décision de la fiche) : Futurlog a annulé, reste Shopify. Le ticket de la demande existe (normal) ; un nouveau message de la cliente décidé dans un passage suivant,
  // même dans sa conversation, même si le service y a déjà répondu, arrête. Lu dans les décisions, jamais à l'heure des messages. Un simple merci et un message relu ne comptent pas.
  db: Pick<Db, 'select' | 'execute'>, d: { commande: string; filId: string; avantEnvoi: boolean; depuisDecision?: number }, maintenant: Date,
): Promise<ObstacleAnnulation | null> {
  if (d.depuisDecision === undefined) {
    const t = (await ticketsDesCommandes(db, [d.commande], maintenant))[d.commande];
    if (t !== 'aucun' && t !== 'ancien') return 'ticket_existant';
  }
  const reprise = await db.execute(sql`select 1 from fils f where f.id = ${d.filId} and f.etat = 'HUMAIN'
    union all select 1 from dossiers_fils df join conversations c on c.dossier_id = df.dossier_id where df.fil_id = ${d.filId} and c.gelee limit 1`);
  if ([...reprise].length > 0) return 'conversation_reprise';
  if (!d.avantEnvoi) return null;
  const ailleurs = await db.execute(sql`
    with miens as (
      select df2.fil_id from dossiers_fils df join dossiers_fils df2 on df2.dossier_id = df.dossier_id where df.fil_id = ${d.filId}
      union select d2.fil_id from decisions d1 join decisions d2 on d2.demandeur_hache = d1.demandeur_hache where d1.fil_id = ${d.filId} and d1.demandeur_hache is not null
      union select ${d.filId}
    )
    ${d.depuisDecision !== undefined
    ? sql`select 1 from miens m join decisions n on n.fil_id = m.fil_id join decisions g on g.id = ${d.depuisDecision}
      where n.passage_id > g.passage_id and n.message_gmail not like '%:%' and n.motif not in (${sql.join(MERCIS.map((x) => sql`${x}`), sql`, `)})
        and not exists (select 1 from decisions a where a.message_gmail = n.message_gmail and a.passage_id <= g.passage_id) limit 1`
    : sql`select 1 from miens m join fils f on f.id = m.fil_id where m.fil_id <> ${d.filId}
      and case when f.dernier_message_le is null then f.maj_le > ${new Date(maintenant.getTime() - 2 * 86_400_000).toISOString()}::timestamptz
        else coalesce(f.dernier_message_le > (select g.dernier_message_le from fils g where g.id = ${d.filId}), true) end limit 1`}`);
  return [...ailleurs].length > 0 ? 'ecrit_ailleurs' : null;
}

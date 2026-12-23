// Message à la livraison (LIVRAISON-APRES-REPONSE-1222, Brow.X, 2026-12-22, dossier 746) : le service a répondu à une question de suivi, le transporteur a
// livré après cette réponse. Le passage le voit déjà (observations_colis.livree_vue_le) ; il planifie maintenant un court message, texte fixe sans IA
// (core/redaction.ts GABARIT_LIVRAISON), auquel l'exécuteur ajoute l'état et le lien relus à l'instant.
// Jamais : une conversation reprise ou répondue par l'équipe, une cliente qui a réécrit, une autre demande que le suivi, un second message, une livraison vue
// il y a plus de trois jours (aucun rattrapage du passé). Coupé par le disjoncteur ou l'interrupteur du flux 1 (Où est mon colis) et par `redaction_envoi`.
import { eq, sql } from 'drizzle-orm';
import { GABARIT_LIVRAISON, PREFIXE_LIVRAISON, codeRedactionDe } from '../core/redaction.ts';
import { reglagesAvantEcriture } from './db.ts';
import type { Db } from './db.ts';
import { planifierLigneRedaction, reglagesRedactionEnvoi } from './redaction-envoi.ts';
import { redactions } from './schema-redaction.ts';

const RATTRAPAGE_MAX_JOURS = 3; // aucun passage le samedi
const VERSION_LIVRAISON = 'livraison-1';

export interface LivraisonAAnnoncer { envoiId: number; decisionId: number; filId: string; messageGmail: string; demandeurHache: string; commande: string }

// Réponses de suivi parties (T1, T2, T10, T11, ou rédaction de l'IA à une question de suivi), commande livrée depuis, rien d'autre sur le fil depuis.
export async function livraisonsAAnnoncer(db: Pick<Db, 'execute'>, maintenant: Date): Promise<LivraisonAAnnoncer[]> {
  return await db.execute(sql`select distinct on (e.id) e.id as "envoiId", e.decision_id as "decisionId", e.fil_id as "filId", e.message_gmail as "messageGmail", e.demandeur_hache as "demandeurHache", e.commande as commande
    from envois e
    join decisions d on d.id = e.decision_id
    join fils f on f.id = e.fil_id
    -- RENVOI-SUIVI-1223 : la commande, ou son dernier renvoi non annulé (« #19387BIS »). Le premier colis livré alors qu'un renvoi roule n'annonce rien : l'envoi
    -- s'annulerait à la relecture, et l'annonce du renvoi serait perdue (une seule par réponse).
    join observations_colis o on o.commande = e.commande or regexp_replace(o.commande, 'BIS[BIS0-9]*$', '') = e.commande
    left join redactions r on r.id = e.redaction_id
    where e.statut = 'envoye' and e.demandeur_hache is not null and f.etat <> 'HUMAIN'
      and o.etat = 90 and o.livree_vue_le > e.envoye_le
      and o.livree_vue_le >= ${maintenant.toISOString()}::timestamptz - make_interval(days => ${RATTRAPAGE_MAX_JOURS})
      and not exists (select 1 from observations_colis b where regexp_replace(b.commande, 'BIS[BIS0-9]*$', '') = e.commande and b.commande <> e.commande
        and b.etat <> 6 and (length(b.commande), b.commande) > (length(o.commande), o.commande))
      and (e.code_message in ('T1', 'T2', 'T10', 'T11') or (e.code_message like 'REDACTION%' and r.intention = 'suivi_colis' and r.version_ombre not like ${`${PREFIXE_LIVRAISON}%`}))
      and d.intention_a = 'suivi_colis' and d.intention_b = 'suivi_colis'
      and not exists (select 1 from decisions s where s.fil_id = e.fil_id and s.id > d.id and s.message_gmail <> d.message_gmail and s.message_gmail not like '%:%')
      and not exists (select 1 from envois s where s.fil_id = e.fil_id and s.id > e.id)
      and not exists (select 1 from envois_manuels m where m.fil_id = e.fil_id and m.cree_le > e.envoye_le)
    order by e.id`) as unknown as LivraisonAAnnoncer[];
}

export async function annoncerLivraisons(db: Db, o: { passageId: number; maintenant: Date; messageId: () => string; compter: (cle: string) => void }): Promise<void> {
  const reglages = await reglagesRedactionEnvoi(db);
  if (!reglages.ouvert) return;
  const flux = await reglagesAvantEcriture(db, 'flux_1');
  if (flux.disjoncteurOuvert || flux.fluxCoupe === true) return o.compter('livraison_annonce_flux_coupe');
  for (const c of await livraisonsAAnnoncer(db, o.maintenant)) {
    const versionOmbre = `${PREFIXE_LIVRAISON}${c.envoiId}`;
    const [neuve] = await db.insert(redactions).values({
      filId: c.filId, rang: 1, versionOmbre, passageId: o.passageId, intention: 'suivi_colis', issue: 'ok', acte: 'information', faitsCites: ['suivi_joint'], gabarit: GABARIT_LIVRAISON,
      version: VERSION_LIVRAISON,
    }).onConflictDoNothing().returning({ id: redactions.id });
    if (neuve === undefined) {
      o.compter('livraison_annonce_deja_faite');
      continue;
    }
    const id = await planifierLigneRedaction(db, {
      passageId: o.passageId, decisionId: c.decisionId, filId: c.filId, messageGmail: c.messageGmail, messageId: o.messageId(), demandeurHache: c.demandeurHache, commande: c.commande,
      auPlusTot: o.maintenant, transporteur: null, colis: null, prenomHache: null, redactionId: neuve.id,
    }, reglages.maxJour, o.maintenant, codeRedactionDe({ id: neuve.id, versionOmbre }));
    // Plafond du jour atteint : la rédaction est retirée, le passage suivant réessaie.
    if (id === 'plafond') await db.delete(redactions).where(eq(redactions.id, neuve.id));
    o.compter(id === 'plafond' ? 'livraison_annonce_plafond_jour' : id === null ? 'livraison_annonce_non_replanifiee' : 'livraison_annonce_planifiee');
  }
}

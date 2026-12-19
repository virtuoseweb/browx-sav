// Réponses prêtes lues par l'application (page d'une demande, origine d'un envoi) et purge : sans le préparateur (core/reponse-prete.ts), que
// l'application n'atteint jamais (core/proposition-isolement.test.ts).
import { eq, lt, sql } from 'drizzle-orm';
import type { Db } from './db.ts';
import { GESTES_CONSEILLES_BASE, reponsesPretes } from './schema-fils.ts';
import type { GesteConseilleBase, PassageAVerifier } from './schema-fils.ts';

// `gestes` (migration 0095) : ce que l'équipe fait d'habitude dans cette situation, conseillé avec le brouillon ; des codes, rien n'est fait.
export interface ReponsePreteLue { dossierId: number; filId: string; gabarit: string; aVerifier: PassageAVerifier[]; gestes: GesteConseilleBase[]; creeLe: Date }

// Lue par la page d'une demande : seulement si elle répond encore au dernier message (aucun message ni envoi depuis sa préparation).
// `gestes` est lue par to_jsonb : la page vit aussi tant que la migration 0095 n'est pas passée (elle passe au premier passage après la mise en ligne).
export async function lireReponsePrete(db: Db, dossierId: number): Promise<ReponsePreteLue | null> {
  const lignes = await db.execute(sql`
    select r.dossier_id, r.fil_id, r.gabarit, r.a_verifier, r.cree_le, to_jsonb(r) -> 'gestes' as gestes
    from reponses_pretes r join fils f on f.id = r.fil_id
    where r.dossier_id = ${dossierId} and f.dernier_auteur = 'cliente' and f.dernier_message_le <= r.cree_le
      and not exists (select 1 from envois_manuels m where (m.fil_id = r.fil_id or m.dossier_id = r.dossier_id) and m.statut <> 'annule' and m.cree_le >= r.cree_le)
      and not exists (select 1 from envois v where v.fil_id = r.fil_id and v.statut <> 'annule' and v.cree_le >= r.cree_le)`);
  const l = (lignes as unknown as Record<string, unknown>[])[0];
  if (l === undefined) return null;
  return { dossierId: Number(l.dossier_id), filId: String(l.fil_id), gabarit: String(l.gabarit), aVerifier: (l.a_verifier as PassageAVerifier[] | null) ?? [],
    gestes: GESTES_CONSEILLES_BASE.filter((g) => Array.isArray(l.gestes) && (l.gestes as unknown[]).includes(g)), creeLe: new Date(l.cree_le as string),
  };
}

// Gabarit gardé d'une réponse prête, pour l'origine d'un envoi (lib/proposer-base.ts origineEnvoi) : jamais une origine déclarée par la page.
export async function gabaritReponsePrete(db: Db, dossierId: number): Promise<string | null> {
  const [l] = await db.select({ gabarit: reponsesPretes.gabarit }).from(reponsesPretes).where(eq(reponsesPretes.dossierId, dossierId));
  return l?.gabarit ?? null;
}

export async function purgerReponsesPretes(db: Pick<Db, 'delete'>, avant: Date): Promise<number> {
  const r = await db.delete(reponsesPretes).where(lt(reponsesPretes.creeLe, sql`${avant.toISOString()}::timestamptz`)).returning({ id: reponsesPretes.dossierId });
  return r.length;
}

// « À confirmer » (réunion du 21/12, ATTENTE-CLIENTE-1221) : un remboursement à valider dont la demande attend la réponse de la cliente (attestation,
// photo, choix) n'est pas à valider tout de suite. Il passe dans « En attente de la cliente », avec ses mêmes boutons, et sort du compteur du menu.
// Il revient tout seul dans « À valider » dès que la cliente répond (la demande quitte le groupe « À la cliente de répondre »), ou après
// JOURS_ATTENTE_CLIENTE jours sans réponse, pour ne jamais être oublié. Jamais mis en attente : une demande faite par l'équipe et une commande déjà
// annulée (l'argent est dû quoi que réponde la cliente).
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Db } from '../../store/db.ts';
import { dossiers } from '../../store/schema.ts';
import { fichesRemboursement } from '../../store/schema-remboursements.ts';
import type { RegleRemboursement } from '../../core/remboursement.ts';
import { groupeEnBase } from './demandes-base.ts';

export const JOURS_ATTENTE_CLIENTE = 7;
export const REGLES_SANS_ATTENTE: readonly RegleRemboursement[] = ['demande_equipe', 'annulation_avant_expedition'];

export const attendLaCliente = (maintenant: Date): SQL<boolean> => sql<boolean>`(
  ${fichesRemboursement.regle} not in (${sql.join(REGLES_SANS_ATTENTE.map((r) => sql`${r}`), sql`, `)})
  and ${fichesRemboursement.creeLe} > ${new Date(maintenant.getTime() - JOURS_ATTENTE_CLIENTE * 86_400_000).toISOString()}::timestamptz
  and exists (select 1 from ${dossiers} where ${dossiers.id} = ${fichesRemboursement.dossierId} and ${groupeEnBase(maintenant)} = 'attente'))`;

export async function fichesEnAttenteDeLaCliente(db: Pick<Db, 'select'>, ids: readonly number[], maintenant: Date): Promise<Set<number>> {
  if (ids.length === 0) return new Set();
  const l = await db.select({ id: fichesRemboursement.id }).from(fichesRemboursement)
    .where(and(inArray(fichesRemboursement.id, [...ids]), eq(fichesRemboursement.etat, 'a_valider'), attendLaCliente(maintenant)));
  return new Set(l.map((x) => x.id));
}

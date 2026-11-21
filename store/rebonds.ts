// Lot E (rupture 15, h12/auto-futurlog.md D-F8) : un rebond reçu après notre envoi dit que l'adresse de la cliente ne fonctionne plus et que notre
// réponse n'est pas arrivée. Le service ne répond jamais à un rebond : le dossier revient à l'équipe par une exception `adresse_client_invalide`
// (R15 a), une par rebond, urgente si un ticket du dossier attend encore Futurlog (ticketSansReponseSql). Aucun envoi, aucun appel externe.
import { and, desc, eq, isNotNull, sql } from 'drizzle-orm';
import { exceptionHorsRouteur } from '../jobs/entree.ts';
import { ecrireDecision } from './db.ts';
import type { Db } from './db.ts';
import { ticketSansReponseSql } from './conversations.ts';
import { decisions, tickets } from './schema.ts';

export const MOTIF_REBOND = 'adresse_client_invalide';
// `envoi:` : préfixe de l'exécuteur (store/tableau.ts PREFIXES_EXECUTEUR), jamais un id Gmail (hexadécimal). Un id de rebond par exception.
export const cleRebond = (rebond: string): string => `envoi:rebond:${rebond}`;

// `ecrite` : exception neuve. `deja` : une décision porte déjà cette clé, quelle que soit sa version du routeur ; sans ce contrôle, une décision
// sur le même message et la même version du routeur serait remplacée (store/schema.ts) et rouvrirait une exception que l'équipe a traitée.
export async function ecrireExceptionRebond(
  db: Db, d: { filId: string; rebond: string; passageId: number; versionRouteur: string },
): Promise<'ecrite' | 'deja'> {
  const cle = cleRebond(d.rebond);
  return db.transaction(async (tx) => {
    const [existe] = await tx.select({ id: decisions.id }).from(decisions).where(eq(decisions.messageGmail, cle)).limit(1);
    if (existe !== undefined) return 'deja' as const;
    // Dossier courant du fil : même règle que requeteDecision (non clos d'abord, puis le plus récemment touché, puis l'id le plus grand).
    const [ouvert] = await tx.select({ id: tickets.id }).from(tickets).where(and(
      sql`${tickets.dossierId} = (select df."dossier_id" from "dossiers_fils" df join "dossiers" o on o."id" = df."dossier_id" where df."fil_id" = ${d.filId} order by (o."clos_le" is null) desc, o."maj_le" desc, o."id" desc limit 1)`,
      sql.raw(ticketSansReponseSql('tickets')),
    )).limit(1);
    // Demandeur : celui de la dernière décision du fil qui en porte un (la clé de hachage reste en mémoire, rien d'autre n'est lu).
    const [dem] = await tx.select({ h: decisions.demandeurHache }).from(decisions).where(and(eq(decisions.filId, d.filId), isNotNull(decisions.demandeurHache))).orderBy(desc(decisions.id)).limit(1);
    await ecrireDecision(tx, {
      passageId: d.passageId, filId: d.filId, messageGmail: cle, versionRouteur: d.versionRouteur,
      sortie: { ...exceptionHorsRouteur(MOTIF_REBOND, 'R15 a'), urgente: ouvert !== undefined },
      A: null, B: null, tokens: null, demandeurHache: dem?.h ?? null, numerosExtraits: [],
    });
    return 'ecrite' as const;
  });
}

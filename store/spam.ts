// Dépôt de la remontée du Spam (SPAM-REMONTE-1223, jobs/spam.ts). Aucune migration : la mémoire est une ligne de `curseurs` (identifiants Gmail,
// dates et codes seulement, jamais une adresse ni un texte), le réglage une ligne de `parametres`.
import { and, eq, inArray, like, not, notInArray, sql } from 'drizzle-orm';
import { hacherDemandeur, requeteParametre } from './db.ts';
import type { Db } from './db.ts';
import { curseurs, decisions, envois, envoisManuels } from './schema.ts';
import { CLE_SPAM_REMONTE, spamRemonteDeValeur } from './spam-reglage.ts';
import type { DepotSpam, MemoireSpam } from '../jobs/spam.ts';

export const MEMOIRE_SPAM = 'spam:remonte';
// Une décision écartée ou de démarchage ne fait pas d'une expéditrice une demandeuse connue.
const MOTIFS_HORS_CLIENTE = ['demarchage_sans_reponse', 'demarchage_commercial'];

export function depotSpam(db: Db): DepotSpam {
  return {
    async ouvert() {
      const [l] = await requeteParametre(db, CLE_SPAM_REMONTE);
      return spamRemonteDeValeur(l?.valeur ?? null);
    },
    async lireMemoire() {
      const [c] = await db.select({ valeur: curseurs.valeur }).from(curseurs).where(eq(curseurs.cle, MEMOIRE_SPAM));
      if (c === undefined) return {};
      try {
        return JSON.parse(c.valeur) as MemoireSpam;
      } catch {
        return {};
      }
    },
    async ecrireMemoire(m) {
      const valeur = JSON.stringify(m);
      await db.insert(curseurs).values({ cle: MEMOIRE_SPAM, valeur }).onConflictDoUpdate({ target: curseurs.cle, set: { valeur, majLe: sql`now()` } });
    },
    async demandeurConnu(adresse) {
      const hache = hacherDemandeur(adresse);
      if (hache === null) return false;
      const l = await db.select({ id: decisions.id }).from(decisions).where(and(
        eq(decisions.demandeurHache, hache), not(like(decisions.versionRouteur, '%\\-rejeu')),
        not(like(decisions.motif, 'exclusion%')), notInArray(decisions.motif, MOTIFS_HORS_CLIENTE),
        sql`not (coalesce(${decisions.intentionA}, '') = 'hors_perimetre' and coalesce(${decisions.intentionB}, '') = 'hors_perimetre')`,
      )).limit(1);
      return l.length > 0;
    },
    async messageIdEnvoye(ids) {
      const a = await db.select({ id: envois.id }).from(envois).where(inArray(envois.messageId, ids)).limit(1);
      if (a.length > 0) return true;
      return (await db.select({ id: envoisManuels.id }).from(envoisManuels).where(inArray(envoisManuels.messageId, ids)).limit(1)).length > 0;
    },
  };
}

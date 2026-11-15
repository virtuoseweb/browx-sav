// Sous-catégorie de « Autre » (migration 0024, store/schema-sous-categories.ts) : dépôt du classifieur de fin de passage, interrupteur, et copie de
// l'intention de la route d'ombre. Les lectures de l'application sont dans store/sous-categories-lues.ts, hors de la version du routeur (ce module-ci
// est importé par le passage). Ce module ne nomme jamais la table de la route d'ombre : c'est jobs/ombre-humain.ts qui lui passe l'intention (garde de
// source jobs/ombre-isolement.test.ts). Aucune dépendance au client Claude. L'interrupteur `sous_categorie_active` est lu dans `parametres`
// (absent ou toute valeur autre que `oui` = coupé) ; réglable par l'administration seule (store/reglages.ts).
import { inArray, sql } from 'drizzle-orm';
import { CLE_INTERRUPTEUR, estIntention, estIntentionSansDetail } from '../core/sous-categorie-codes.ts';
import type { DepotSousCategories } from '../core/sous-categorie.ts';
import { requeteParametre } from './db.ts';
import type { Db } from './db.ts';
import { sousCategories } from './schema-sous-categories.ts';

export async function sousCategorieActive(db: Pick<Db, 'select'>): Promise<boolean> {
  const [l] = await requeteParametre(db, CLE_INTERRUPTEUR);
  return l?.valeur === 'oui';
}

export function depotSousCategoriesReel(db: Db): DepotSousCategories {
  return {
    active: () => sousCategorieActive(db),
    async dejaClassees(ids) {
      if (ids.length === 0) return new Set();
      const l = await db.select({ id: sousCategories.decisionId }).from(sousCategories).where(inArray(sousCategories.decisionId, [...ids]));
      return new Set(l.map((x) => x.id));
    },
    async ecrire(l) {
      const r = await db.insert(sousCategories).values({
        decisionId: l.decisionId, source: 'ia', sousCategorie: l.sousCategorie, modele: l.modele, tokensEntree: l.tokensEntree, tokensSortie: l.tokensSortie,
      }).onConflictDoNothing({ target: sousCategories.decisionId }).returning({ id: sousCategories.decisionId });
      return r.length > 0;
    },
  };
}

// Intention de la route d'ombre d'un fil repris par l'équipe : elle remplace une sous-catégorie IA (une lecture de la route vaut mieux qu'un
// classement du seul message), sauf deux cas où elle effacerait un détail : une intention vague (autre_sav, sans_demande : rien n'est écrit) et
// hors_perimetre face à une ligne IA précise (la ligne IA reste ; une ligne IA « autre » est remplacée). Intention hors liste ou absente : rien.
// true si une ligne est écrite.
export async function ecrireIntentionOmbre(db: Pick<Db, 'insert'>, decisionId: number, intention: string | null): Promise<boolean> {
  if (!estIntention(intention) || estIntentionSansDetail(intention)) return false;
  const garde = intention === 'hors_perimetre' ? sql`${sousCategories.source} <> 'ia' or ${sousCategories.sousCategorie} = 'autre'` : undefined;
  const r = await db.insert(sousCategories).values({ decisionId, source: 'ombre', intention })
    .onConflictDoUpdate({
      target: sousCategories.decisionId,
      set: { source: 'ombre', intention, sousCategorie: null, modele: null, tokensEntree: null, tokensSortie: null, creeLe: sql`now()` },
      setWhere: garde,
    }).returning({ id: sousCategories.decisionId });
  return r.length > 0;
}

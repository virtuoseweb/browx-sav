// Magasin des réponses passées de l'équipe vers la base (H12 h, lot K9, conception `h12/ingestion-h13.md` §4.2 et §4.4). Lectures seules de la base,
// sauf le curseur `connaissance:boite`. L'écriture d'une information passe par creerInformation (store/connaissance.ts), jamais par ici.
// Sélection SANS lire de texte : fils dont une décision a donné T15 ou dont l'IA a rangé un message en `question_produit`. Ordre stable par
// (date du dernier message, sinon première vue ; id du fil) et comparaison stricte : plusieurs fils vus au même instant (une même transaction du
// passage) ne bloquent jamais le curseur. L'instant est gardé à la précision de Postgres (texte), jamais tronqué à la milliseconde par JavaScript.
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { ProduitConnu } from '../core/connaissance-boite.ts';
import { AUTEUR_SERVICE, empreinteInformation } from '../core/connaissance-controle.ts';
import { CLE_BOITE_CONNAISSANCE, ouvertDeValeur } from './connaissance-reglages.ts';
import type { Db } from './db.ts';
import { connaissanceEntrees, connaissanceVersions } from './schema-connaissance.ts';
import { curseurs, parametres } from './schema.ts';

export const CLE_CURSEUR_BOITE = 'connaissance:boite';

// Absent = coupé ; une valeur inconnue lève (le script s'arrête, jamais ne s'ouvre).
export async function boiteOuverte(db: Pick<Db, 'select'>): Promise<boolean> {
  const [l] = await db.select({ valeur: parametres.valeur }).from(parametres).where(eq(parametres.cle, CLE_BOITE_CONNAISSANCE));
  return ouvertDeValeur(l?.valeur ?? null);
}

export interface PositionBoite { le: string; id: string }

// Valeur du curseur : `instant|id du fil` ; illisible ou absente : depuis le début.
export async function lireCurseurBoite(db: Pick<Db, 'select'>): Promise<PositionBoite | null> {
  const [l] = await db.select({ valeur: curseurs.valeur }).from(curseurs).where(eq(curseurs.cle, CLE_CURSEUR_BOITE));
  const i = l?.valeur.indexOf('|') ?? -1;
  if (!l || i <= 0 || i === l.valeur.length - 1) return null;
  return { le: l.valeur.slice(0, i), id: l.valeur.slice(i + 1) };
}

export async function ecrireCurseurBoite(db: Pick<Db, 'insert'>, p: PositionBoite): Promise<void> {
  const valeur = `${p.le}|${p.id}`;
  await db.insert(curseurs).values({ cle: CLE_CURSEUR_BOITE, valeur }).onConflictDoUpdate({ target: curseurs.cle, set: { valeur, majLe: sql`now()` } });
}

// Fils retenus après `apres`, au plus `max`, dans l'ordre du curseur. `question_avant_achat` exclu en v1 (prix, disponibilité : pas de fait durable).
export async function filsDeLaBoite(db: Pick<Db, 'execute'>, apres: PositionBoite | null, max: number): Promise<PositionBoite[]> {
  const suite = apres === null ? sql`true` : sql`(coalesce(f.dernier_message_le, f.vu_le), f.id) > (${apres.le}::timestamptz, ${apres.id})`;
  const lignes = await db.execute(sql`select f.id, coalesce(f.dernier_message_le, f.vu_le)::text as le from fils f
    where ${suite} and exists (select 1 from decisions d left join sous_categories s on s.decision_id = d.id
      where d.fil_id = f.id and (d.code_message = 'T15' or (s.source = 'ia' and s.sous_categorie = 'question_produit')))
    order by coalesce(f.dernier_message_le, f.vu_le), f.id limit ${max}`) as unknown as { id: string; le: string }[];
  return lignes.map((l) => ({ id: l.id, le: l.le }));
}

// Une entrée de la boîte au même texte existe-t-elle déjà, quel que soit son état ? Une entrée écartée par l'équipe n'est jamais recréée.
export async function empreinteBoiteConnue(db: Pick<Db, 'select'>, empreinte: string): Promise<boolean> {
  const [l] = await db.select({ id: connaissanceEntrees.id }).from(connaissanceEntrees).where(and(
    eq(connaissanceEntrees.origine, 'equipe'), eq(connaissanceEntrees.creePar, AUTEUR_SERVICE), eq(connaissanceEntrees.empreinte, empreinte),
  )).limit(1);
  return l !== undefined;
}

// Empreintes de toutes les versions des entrées de la boîte (texte d'origine du service compris) : une entrée corrigée par l'équipe change d'empreinte,
// mais son fil repasse après le curseur dès que la cliente répond ; sans ces empreintes, le texte d'origine renaîtrait « À vérifier » (revue K9, S1).
// Recalculées depuis connaissance_versions (question, réponse, sources de chaque version), même règle que creerInformation.
export async function empreintesVersionsBoite(db: Pick<Db, 'select'>): Promise<Set<string>> {
  const l = await db.select({ question: connaissanceVersions.question, reponse: connaissanceVersions.reponse, sources: connaissanceVersions.sources })
    .from(connaissanceVersions).innerJoin(connaissanceEntrees, eq(connaissanceEntrees.id, connaissanceVersions.entreeId))
    .where(and(eq(connaissanceEntrees.origine, 'equipe'), eq(connaissanceEntrees.creePar, AUTEUR_SERVICE)));
  return new Set(l.map((v) => empreinteInformation(v.question, v.reponse, v.sources)));
}

// Produits des fiches Shopify encore en boutique : titre et gamme (sujet de la fiche), pour ancrer une réponse à un seul produit.
export async function produitsConnus(db: Pick<Db, 'selectDistinctOn'>): Promise<ProduitConnu[]> {
  const l = await db.selectDistinctOn([connaissanceEntrees.produitId], {
    produitId: connaissanceEntrees.produitId, titre: connaissanceEntrees.produitTitre, sujet: connaissanceEntrees.sujet,
  }).from(connaissanceEntrees).where(and(
    eq(connaissanceEntrees.origine, 'fiche_shopify'), isNull(connaissanceEntrees.produitRetireLe),
    sql`${connaissanceEntrees.produitId} is not null`, sql`${connaissanceEntrees.produitTitre} is not null`,
  )).orderBy(connaissanceEntrees.produitId, connaissanceEntrees.id);
  return l.map((x) => ({ produitId: x.produitId!, titre: x.titre!, sujet: x.sujet }));
}

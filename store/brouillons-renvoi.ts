// Magasin des brouillons de renvoi Shopify (RENVOI-ARTICLES-1228, migration 0109). Le clic d'une personne écrit une demande ; le passage `manuels`
// (jobs/actions.ts) la réserve AVANT son unique appel, puis écrit l'issue. Un brouillon n'expédie et ne réserve rien : il ne prend jamais la place d'un
// renvoi (table `gestes`), mais les deux se voient, pour ne jamais expédier deux fois sans le dire.
// La table peut manquer (déploiement avant migration) : tableBrouillonsPresente, lue par l'écran, l'action et l'exécuteur.
import { createHash } from 'node:crypto';
import { and, asc, desc, eq, inArray, notInArray, sql } from 'drizzle-orm';
import { conclureRenvoi } from '../core/gestes.ts';
import type { LigneRenvoi } from '../core/gestes.ts';
import { commandeCiteeParLaDemande } from './commande-citee.ts';
import type { Db } from './db.ts';
import { brouillonsRenvoi } from './schema-brouillons-renvoi.ts';
import { gestes } from './schema-gestes.ts';
import { dossiers } from './schema.ts';

const t = brouillonsRenvoi;
export type BrouillonRenvoi = typeof brouillonsRenvoi.$inferSelect;

export async function tableBrouillonsPresente(db: Pick<Db, 'execute'>): Promise<boolean> {
  const [l] = (await db.execute(sql`select to_regclass('public.brouillons_renvoi') is not null as ok`)) as unknown as { ok: boolean }[];
  return l?.ok === true;
}

// « Les mêmes articles » : références et quantités triées, quel que soit l'ordre de saisie.
export const cleDesLignes = (lignes: readonly LigneRenvoi[]): string =>
  createHash('sha256').update(JSON.stringify(lignes.map((l) => [l.sku, l.quantite]).sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1)))).digest('hex');

export type RefusBrouillon = 'auteur' | 'dossier_introuvable' | 'commande_inconnue' | 'sans_lignes' | 'lignes_invalides' | 'brouillon_attend' | 'brouillon_existe' | 'renvoi_existe';
export type IssueBrouillon = { ok: true; id: number } | { ok: false; code: RefusBrouillon; brouillonShopify?: string | null };

// Demande d'une personne. `malgre` : elle a vu qu'un brouillon ou un renvoi existe déjà et en veut un autre ; sans lui, rien n'est écrit et l'écran le dit.
// Une demande identique qui attend encore n'est jamais doublée, même avec `malgre`.
export async function demanderBrouillon(
  db: Pick<Db, 'transaction'>, d: { dossierId: number; commande: string; lignes: readonly LigneRenvoi[]; auteur: string; malgre: boolean }, maintenant: Date = new Date(),
): Promise<IssueBrouillon> {
  if (d.auteur.length < 1 || d.auteur.length > 200) return { ok: false, code: 'auteur' };
  const c = conclureRenvoi({ constat: 'decision_equipe', renvoiApresPerte: false, lignes: d.lignes });
  if ('aucun' in c) return { ok: false, code: c.aucun === 'sans_lignes' ? 'sans_lignes' : 'lignes_invalides' };
  const cle = cleDesLignes(c.lignes);
  return db.transaction(async (tx) => {
    const [dossier] = await tx.select({ id: dossiers.id }).from(dossiers).where(eq(dossiers.id, d.dossierId)).for('update');
    if (dossier === undefined) return { ok: false, code: 'dossier_introuvable' } as const;
    if (!(await commandeCiteeParLaDemande(tx, d.dossierId, d.commande))) return { ok: false, code: 'commande_inconnue' } as const;
    if (!d.malgre) {
      const [deja] = await tx.select({ etat: t.etat, brouillonShopify: t.brouillonShopify }).from(t)
        .where(and(eq(t.commande, d.commande), eq(t.cle, cle), inArray(t.etat, ['cree', 'ambigu']))).orderBy(desc(t.id)).limit(1);
      if (deja !== undefined) return { ok: false, code: 'brouillon_existe', brouillonShopify: deja.brouillonShopify } as const;
      const [renvoi] = await tx.select({ id: gestes.id }).from(gestes)
        .where(and(eq(gestes.commande, d.commande), eq(gestes.type, 'renvoi'), eq(gestes.simule, false), notInArray(gestes.etat, ['refuse', 'sans_objet', 'echec']))).limit(1);
      if (renvoi !== undefined) return { ok: false, code: 'renvoi_existe' } as const;
    }
    const [neuf] = await tx.insert(t).values({ dossierId: d.dossierId, commande: d.commande, lignes: c.lignes, cle, demandePar: d.auteur, demandeLe: maintenant })
      .onConflictDoNothing().returning({ id: t.id });
    return neuf === undefined ? { ok: false, code: 'brouillon_attend' } as const : { ok: true, id: neuf.id } as const;
  });
}

// Brouillon de la commande qui peut encore devenir un colis (demandé, créé ou issue inconnue) : « Préparer le renvoi » le dit avant (store/gestes.ts).
export async function brouillonDeLaCommande(db: Pick<Db, 'select' | 'execute'>, commande: string): Promise<{ brouillonShopify: string | null } | null> {
  if (!(await tableBrouillonsPresente(db))) return null;
  const [b] = await db.select({ brouillonShopify: t.brouillonShopify }).from(t).where(and(eq(t.commande, commande), sql`${t.etat} <> 'refuse'`)).orderBy(desc(t.id)).limit(1);
  return b ?? null;
}

export async function brouillonsDuDossier(db: Pick<Db, 'select'>, dossierId: number): Promise<BrouillonRenvoi[]> {
  return db.select().from(t).where(eq(t.dossierId, dossierId)).orderBy(desc(t.id)).limit(5);
}

// --- Exécuteur (jobs/actions.ts) ---
export async function brouillonsAFaire(db: Pick<Db, 'select' | 'execute'>): Promise<BrouillonRenvoi[]> {
  if (!(await tableBrouillonsPresente(db))) return [];
  return db.select().from(t).where(eq(t.etat, 'demande')).orderBy(asc(t.id)).limit(20);
}
// Réservation avant l'appel : un seul passage la prend.
export async function reserverBrouillon(db: Pick<Db, 'update'>, id: number, maintenant: Date): Promise<boolean> {
  return (await db.update(t).set({ etat: 'en_cours', tenteLe: maintenant }).where(and(eq(t.id, id), eq(t.etat, 'demande'))).returning({ id: t.id })).length > 0;
}
export type IssueDuBrouillon = { etat: 'cree'; brouillonShopify: string } | { etat: 'refuse' | 'ambigu'; code: string };
export async function issueBrouillon(db: Pick<Db, 'update'>, id: number, i: IssueDuBrouillon): Promise<void> {
  await db.update(t).set(i.etat === 'cree' ? { etat: 'cree', brouillonShopify: i.brouillonShopify, code: null } : { etat: i.etat, code: /^[A-Za-z0-9_]{1,60}$/.test(i.code) ? i.code : 'inconnu' })
    .where(and(eq(t.id, id), inArray(t.etat, ['demande', 'en_cours'])));
}
// Passage coupé pendant l'appel : issue inconnue, jamais rejouée ; l'écran demande de regarder dans Shopify.
export const DELAI_BROUILLON_COUPE_MS = 15 * 60_000;
export async function brouillonsCoupes(db: Pick<Db, 'update'>, maintenant: Date): Promise<number> {
  return (await db.update(t).set({ etat: 'ambigu', code: 'processus_coupe' })
    .where(and(eq(t.etat, 'en_cours'), sql`${t.tenteLe} < ${new Date(maintenant.getTime() - DELAI_BROUILLON_COUPE_MS).toISOString()}::timestamptz`)).returning({ id: t.id })).length;
}

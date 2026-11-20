// Relevé des fiches produit Shopify dans la base de connaissance (H12 c, conception `connaissance.md` §4.1). Aucune IA, coût 0 $.
// Job CLI hors du passage (jamais pendant une réponse à une cliente), coupé par défaut : il ne lit rien tant que `connaissance_fiches_actives`
// n'est pas à « oui » (réglage admin). Fraîcheur 24 h par le curseur `connaissance:fiches`.
// Contrôle d'agrégat (leçon active) : le nombre de fiches lues doit égaler `productsCount` exact ; sinon rien n'est écrit.
// Une fiche ne supprime jamais rien : un produit absent d'une lecture complète est marqué « retiré de la boutique » et sort des candidates.
import { compterProduits, lireFichesProduits } from '../connectors/shopify-fiches.ts';
import { ErreurAuthShopify, obtenirJeton } from '../connectors/shopify.ts';
import type { ConfigShopify } from '../connectors/shopify.ts';
import { informationSensible, sensibleBase } from '../core/connaissance-controle.ts';
import { informationDeFiche } from '../core/connaissance-fiche.ts';
import { lireReglagesConnaissance, marquerProduitsRetires, relireFiche } from '../store/connaissance.ts';
import type { IssueFiche } from '../store/connaissance.ts';
import { erreurCourte, exigerTables, lireInterrupteur, ouvrir } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import { curseurs } from '../store/schema.ts';
import { ecrireResume } from './resume.ts';
import { eq, sql } from 'drizzle-orm';

export const CLE_CURSEUR_FICHES = 'connaissance:fiches';
export const FICHES_FRAICHEUR_MS = 24 * 60 * 60_000;
export const PAGES_MAX_FICHES = 100; // 1 000 produits actifs ; la boutique en a au plus 250 (250 variantes au 2026-11-15)

export type EtatFiches = 'coupe' | 'frais' | 'illisible' | 'compte_non_exact' | 'incomplet' | 'ecart' | 'ecrit';
export interface ParGamme { fiches: number; refusees: number; sensibles: number; listeSensible: number }
export interface BilanFiches {
  etat: EtatFiches;
  produits: number | null; // productsCount actif
  lues: number;
  coutDemande: number | null;
  issues: Record<IssueFiche, number>;
  declinaisonsTronquees: number;
  retires: number;
  parGamme: Record<string, ParGamme>;
}

const issuesVides = (): Record<IssueFiche, number> =>
  ({ creee: 0, inchangee: 0, relue: 0, changee_apres_equipe: 0, ecartee_changee: 0, ecartee_inchangee: 0, refusee: 0 });

async function lireCurseur(db: Pick<Db, 'select'>): Promise<Date | null> {
  const [l] = await db.select({ valeur: curseurs.valeur }).from(curseurs).where(eq(curseurs.cle, CLE_CURSEUR_FICHES));
  if (!l) return null;
  const d = new Date(l.valeur);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function releverFiches(o: {
  db: Db; config: ConfigShopify; jeton: string; maintenant: Date; signal?: AbortSignal; forcer?: boolean; journal?: (ligne: string) => void;
}): Promise<BilanFiches> {
  const journal = o.journal ?? ((l: string) => console.log(l));
  const bilan: BilanFiches = { etat: 'coupe', produits: null, lues: 0, coutDemande: null, issues: issuesVides(), declinaisonsTronquees: 0, retires: 0, parGamme: {} };
  if (!(await lireReglagesConnaissance(o.db)).fiches) {
    journal('fiches : relevé coupé (connaissance_fiches_actives), rien n’est lu');
    return bilan;
  }
  const dernier = await lireCurseur(o.db);
  if (!o.forcer && dernier !== null && o.maintenant.getTime() - dernier.getTime() < FICHES_FRAICHEUR_MS) return { ...bilan, etat: 'frais' };
  let compte: { nombre: number; exact: boolean };
  let lecture: Awaited<ReturnType<typeof lireFichesProduits>>;
  try {
    compte = await compterProduits(o.config, o.jeton);
    bilan.produits = compte.nombre;
    if (!compte.exact) {
      journal(`fiches : compte de produits non exact (${compte.nombre}), rien n’est écrit`);
      return { ...bilan, etat: 'compte_non_exact' };
    }
    lecture = await lireFichesProduits(o.config, o.jeton, { pagesMax: PAGES_MAX_FICHES, continuer: () => !o.signal?.aborted });
  } catch (e) {
    if (e instanceof ErreurAuthShopify) throw e;
    journal(`fiches : lecture impossible (${erreurCourte(e)}), rien n’est écrit`);
    return { ...bilan, etat: 'illisible' };
  }
  bilan.coutDemande = lecture.coutDemande;
  bilan.lues = lecture.fiches.length;
  if (!lecture.complet) {
    journal(`fiches : lecture incomplète (${lecture.pages} pages), rien n’est écrit`);
    return { ...bilan, etat: 'incomplet' };
  }
  const ids = new Set(lecture.fiches.map((f) => f.produitId));
  if (ids.size !== lecture.fiches.length || lecture.fiches.length !== compte.nombre) {
    journal(`fiches : ${lecture.fiches.length} fiches lues (${ids.size} produits distincts) pour ${compte.nombre} produits actifs, rien n’est écrit`);
    return { ...bilan, etat: 'ecart' };
  }
  for (const fiche of lecture.fiches) {
    const info = informationDeFiche(fiche, o.maintenant);
    const issue = await relireFiche(o.db, info, o.maintenant);
    bilan.issues[issue] += 1;
    if (fiche.declinaisonsTronquees) bilan.declinaisonsTronquees += 1;
    const g = (bilan.parGamme[info.sujet] ??= { fiches: 0, refusees: 0, sensibles: 0, listeSensible: 0 });
    g.fiches += 1;
    if (issue === 'refusee') g.refusees += 1;
    if (informationSensible(info.question, info.reponse)) g.sensibles += 1;
    // Décision 10 : combien de fiches la liste SENSIBLE_BASE aurait touchées si elle marquait les informations (elle ne les marque pas).
    if (sensibleBase(`${info.question}\n${info.reponse}`)) g.listeSensible += 1;
  }
  bilan.retires = await marquerProduitsRetires(o.db, [...ids], o.maintenant);
  const iso = o.maintenant.toISOString();
  await o.db.insert(curseurs).values({ cle: CLE_CURSEUR_FICHES, valeur: iso }).onConflictDoUpdate({ target: curseurs.cle, set: { valeur: iso, majLe: sql`now()` } });
  bilan.etat = 'ecrit';
  for (const l of resumerFiches(bilan)) journal(l);
  return bilan;
}

export function resumerFiches(b: BilanFiches): string[] {
  const lignes = [`Fiches : ${b.lues} lues pour ${b.produits ?? 'un nombre inconnu de'} produits actifs (état ${b.etat}).`];
  if (b.coutDemande !== null) lignes.push(`Coût demandé de la première page : ${b.coutDemande} points (limite 1 000).`);
  const i = b.issues;
  lignes.push(`${i.creee} créées, ${i.relue} relues (À vérifier), ${i.inchangee} inchangées, ${i.changee_apres_equipe} changées après une modification de l’équipe, `
    + `${i.ecartee_changee + i.ecartee_inchangee} écartées gardées telles quelles, ${i.refusee} refusées par les contrôles.`);
  if (b.declinaisonsTronquees > 0) lignes.push(`${b.declinaisonsTronquees} fiches ont plus de 25 déclinaisons (la réponse le dit).`);
  if (b.retires > 0) lignes.push(`${b.retires} produits retirés de la boutique (sortis des réponses).`);
  for (const [gamme, g] of Object.entries(b.parGamme).sort()) {
    lignes.push(`Gamme ${gamme} : ${g.fiches} fiches, ${g.refusees} refusées, ${g.sensibles} sensibles (santé), ${g.listeSensible} touchées par la liste sensible.`);
  }
  return lignes;
}

const VARIABLES = ['DATABASE_URL', 'SHOPIFY_STORE_HANDLE', 'SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET', 'SHOPIFY_API_VERSION'] as const;

export async function main(argv: string[], env: Record<string, string | undefined> = process.env): Promise<number> {
  const forcer = argv.includes('--forcer');
  const manquantes = VARIABLES.filter((n) => !env[n]?.trim());
  if (manquantes.length > 0) throw new Error(`variables manquantes : ${manquantes.join(', ')}`);
  const config: ConfigShopify = { handle: env.SHOPIFY_STORE_HANDLE!, clientId: env.SHOPIFY_CLIENT_ID!, clientSecret: env.SHOPIFY_CLIENT_SECRET!, version: env.SHOPIFY_API_VERSION! };
  const base = ouvrir(env.DATABASE_URL!);
  try {
    await exigerTables(base.sql as unknown as Parameters<typeof exigerTables>[0], ['connaissance_entrees', 'connaissance_versions', 'curseurs', 'parametres']);
    if (await lireInterrupteur(base.db)) {
      console.log('interrupteur d’arrêt actif : aucune lecture');
      return 0;
    }
    // Réglage lu avant d'obtenir un jeton : coupé, aucun appel à Shopify.
    if (!(await lireReglagesConnaissance(base.db)).fiches) {
      console.log('fiches : relevé coupé (connaissance_fiches_actives), rien n’est lu');
      return 0;
    }
    const jt = await obtenirJeton(config);
    const bilan = await releverFiches({ db: base.db, config, jeton: jt.jeton, maintenant: new Date(), forcer });
    ecrireResume(`## Fiches produit\n\n${resumerFiches(bilan).map((l) => `- ${l}`).join('\n')}\n`);
    return bilan.etat === 'ecrit' || bilan.etat === 'frais' || bilan.etat === 'coupe' ? 0 : 1;
  } finally {
    await base.fermer();
  }
}

if (import.meta.main) {
  main(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (e: unknown) => {
      const notre = e instanceof Error && /^(variables manquantes|tables absentes)/.test(e.message);
      console.error(`Erreur : ${notre ? (e as Error).message : erreurCourte(e)}${e instanceof ErreurAuthShopify ? ' (accès Shopify refusé)' : ''}`);
      process.exitCode = 1;
    },
  );
}

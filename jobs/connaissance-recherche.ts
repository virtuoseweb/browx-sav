// Recherche web de la file des questions sans réponse (H12 d, conception `connaissance.md` §4.2). Job CLI hors du passage, jamais pendant une
// réponse à une cliente ; coupé par défaut (`connaissance_recherche_active`, réglage admin).
// Ne cherche rien : sans domaines permis (CONNAISSANCE_DOMAINES, décision 3 laissée à Simon), sans plafond mensuel saisi, à 80 % du plafond ou
// au-delà, ou si les coûts sont illisibles. Dans une exécution : au plus `connaissance_recherches_par_execution` questions et au plus
// BUDGET_RECHERCHE_EXECUTION_USD, relus dans les lignes appels_ia écrites. Une ligne appels_ia par requête (usage `connaissance`, recherches web
// comprises) ; une ligne qui ne s'écrit pas arrête l'exécution (une dépense non comptée ne continue jamais).
// Toute information trouvée naît « À vérifier » ; seule une personne la vérifie.
import Anthropic from '@anthropic-ai/sdk';
import { chercher, MODELE_RECHERCHE } from '../core/connaissance-recherche.ts';
import type { EntreeRecherche } from '../core/connaissance-recherche.ts';
import type { ClientEnquete } from '../core/enquete.ts';
import { enregistrerAppel, lireCouts } from '../store/appels-ia.ts';
import { creerInformation, finirQuestion, lireMotsProduits, lireReglagesConnaissance, prendreQuestions, RefusConnaissance } from '../store/connaissance.ts';
import { erreurCourte, exigerTables, lireInterrupteur, ouvrir } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import { connaissanceEntrees } from '../store/schema-connaissance.ts';
import { ecrireResume } from './resume.ts';
import { and, eq, sql } from 'drizzle-orm';

export const BUDGET_RECHERCHE_EXECUTION_USD = 2;

export type EtatRecherche = 'coupe' | 'sans_domaines' | 'plafond_aucun' | 'plafond_quatre_vingts' | 'plafond_atteint' | 'couts_illisibles' | 'fait' | 'fatale' | 'journal_couts';
export interface BilanRecherche { etat: EtatRecherche; cherchees: number; trouvees: number; informations: number; depenseUsd: number; comptes: Record<string, number> }

// Domaines permis, liste fermée séparée par des virgules : noms d'hôte seuls (ni schéma, ni chemin, ni joker).
export function domainesDeValeur(brute: string | undefined): string[] {
  const l = (brute ?? '').split(',').map((d) => d.trim().toLowerCase()).filter((d) => d !== '');
  return l.every((d) => /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(d)) ? [...new Set(l)].slice(0, 20) : [];
}

async function depenseDepuis(db: Pick<Db, 'execute'>, debut: Date): Promise<number> {
  const [l] = await db.execute(sql`select coalesce(sum(cout_usd), 0)::float8 as n from appels_ia where usage = 'connaissance' and le >= ${debut.toISOString()}::timestamptz`) as unknown as { n: number }[];
  return l?.n ?? 0;
}

async function produitDe(db: Pick<Db, 'select'>, produitId: number | null): Promise<EntreeRecherche['produit']> {
  if (produitId === null) return null;
  const [f] = await db.select({ titre: connaissanceEntrees.produitTitre, sujet: connaissanceEntrees.sujet, reponse: connaissanceEntrees.reponse }).from(connaissanceEntrees)
    .where(and(eq(connaissanceEntrees.origine, 'fiche_shopify'), eq(connaissanceEntrees.produitId, produitId)));
  return f && f.titre !== null ? { titre: f.titre, type: f.sujet, description: f.reponse } : null;
}

export async function rechercherQuestions(o: {
  db: Db; client: ClientEnquete; domaines: readonly string[]; maintenant: Date; budgetUsd?: number; delaiMs?: number; journal?: (l: string) => void;
}): Promise<BilanRecherche> {
  const journal = o.journal ?? ((l: string) => console.log(l));
  const b: BilanRecherche = { etat: 'coupe', cherchees: 0, trouvees: 0, informations: 0, depenseUsd: 0, comptes: {} };
  const compter = (c: string, n = 1) => { b.comptes[c] = (b.comptes[c] ?? 0) + n; };
  const reglages = await lireReglagesConnaissance(o.db);
  if (!reglages.recherche) return b;
  if (o.domaines.length === 0) {
    compter('connaissance_sans_domaines');
    return { ...b, etat: 'sans_domaines' };
  }
  let etat: string;
  try {
    etat = (await lireCouts(o.db, o.maintenant)).etat;
  } catch {
    compter('connaissance_plafond_illisible');
    return { ...b, etat: 'couts_illisibles' };
  }
  if (etat !== 'ok') {
    compter(`connaissance_plafond_${etat}`);
    return { ...b, etat: `plafond_${etat}` as EtatRecherche };
  }
  const [{ debut }] = await o.db.execute(sql`select now() as debut`) as unknown as [{ debut: Date }];
  const budget = o.budgetUsd ?? BUDGET_RECHERCHE_EXECUTION_USD;
  b.etat = 'fait';
  const motsProduits = await lireMotsProduits(o.db); // même liste que le magasin à l'écriture
  for (const q of await prendreQuestions(o.db, reglages.recherchesParExecution, o.maintenant)) {
    b.depenseUsd = await depenseDepuis(o.db, new Date(debut));
    if (b.depenseUsd >= budget) {
      compter('connaissance_budget_execution');
      await finirSansEssai(o.db, q.id);
      continue;
    }
    if (b.etat !== 'fait') { await finirSansEssai(o.db, q.id); continue; }
    b.cherchees += 1;
    const r = await chercher(o.client, { question: q.question, produit: await produitDe(o.db, q.produitId) }, { domaines: o.domaines, maintenant: o.maintenant, delaiMs: o.delaiMs, motsProduits });
    for (const a of r.appels) {
      if (!(await enregistrerAppel(o.db, { usage: 'connaissance', modele: MODELE_RECHERCHE, jetons: a.jetons, recherchesWeb: a.recherches }))) b.etat = 'journal_couts';
    }
    compter(`connaissance_issue_${r.issue}`);
    for (const [c, n] of Object.entries(r.refus)) compter(`connaissance_refus_${c}`, n);
    for (const [c, n] of Object.entries(r.erreursOutil)) compter(`connaissance_outil_${c}`, n);
    if (r.fatale) {
      b.etat = 'fatale';
      await finirSansEssai(o.db, q.id);
      continue;
    }
    let premiere: number | null = null;
    for (const i of r.informations) {
      try {
        const e = await creerInformation(o.db, { origine: 'recherche_web', sujet: i.sujet, question: i.question, reponse: i.reponse, sources: i.sources, auteur: 'service', produitId: q.produitId, questionId: q.id });
        premiere ??= e.id;
        b.informations += 1;
      } catch (e) {
        if (!(e instanceof RefusConnaissance)) throw e;
        compter(`connaissance_ecrit_${e.code}`);
      }
    }
    if (premiere !== null) b.trouvees += 1;
    await finirQuestion(o.db, { id: q.id, issue: r.issue, entreeId: premiere });
  }
  b.depenseUsd = await depenseDepuis(o.db, new Date(debut));
  journal(`recherche : ${b.cherchees} questions cherchées, ${b.trouvees} trouvées, ${b.informations} informations À vérifier, ${b.depenseUsd.toFixed(2)} $ (état ${b.etat})`);
  return b;
}

// Question prise mais non cherchée (budget, arrêt fatal) : rendue à la file sans compter d'essai.
async function finirSansEssai(db: Pick<Db, 'execute'>, id: number): Promise<void> {
  await db.execute(sql`update connaissance_questions set etat = 'a_chercher' where id = ${id} and etat = 'en_cours'`);
}

const VARIABLES = ['DATABASE_URL', 'ANTHROPIC_API_KEY'] as const;

export async function main(_argv: string[], env: Record<string, string | undefined> = process.env, client?: ClientEnquete): Promise<number> {
  const manquantes = VARIABLES.filter((n) => !env[n]?.trim());
  if (manquantes.length > 0) throw new Error(`variables manquantes : ${manquantes.join(', ')}`);
  const base = ouvrir(env.DATABASE_URL!);
  try {
    await exigerTables(base.sql as unknown as Parameters<typeof exigerTables>[0], ['connaissance_entrees', 'connaissance_questions', 'appels_ia', 'parametres']);
    if (await lireInterrupteur(base.db)) {
      console.log('interrupteur d’arrêt actif : aucune recherche');
      return 0;
    }
    const bilan = await rechercherQuestions({
      db: base.db, client: client ?? new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 2 }), domaines: domainesDeValeur(env.CONNAISSANCE_DOMAINES), maintenant: new Date(),
    });
    const lignes = [`état ${bilan.etat}`, `${bilan.cherchees} questions cherchées, ${bilan.trouvees} trouvées, ${bilan.informations} informations À vérifier`,
      `dépense de l’exécution : ${bilan.depenseUsd.toFixed(2)} $`, ...Object.entries(bilan.comptes).sort().map(([c, n]) => `${c} : ${n}`)];
    for (const l of lignes) console.log(l);
    ecrireResume(`## Recherche web\n\n${lignes.map((l) => `- ${l}`).join('\n')}\n`);
    return bilan.etat === 'fatale' || bilan.etat === 'journal_couts' || bilan.etat === 'couts_illisibles' ? 1 : 0;
  } finally {
    await base.fermer();
  }
}

if (import.meta.main) {
  main(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (e: unknown) => {
      console.error(`Erreur : ${e instanceof Error && /^(variables manquantes|tables absentes)/.test(e.message) ? e.message : erreurCourte(e)}`);
      process.exitCode = 1;
    },
  );
}

// Rattrapage de la catégorie des demandes déjà décidées (lot « catégorie jamais perdue »).
// `node --env-file=.env scripts/rattraper-categories.ts [--max N] [--dry-run] [--forcer-ia]`
// Cible : les conversations dont AUCUNE décision (routeur, hors rejeu) n'a d'intention précise (suivi de colis, livré non reçu… : store/categories.ts
// INTENTIONS_PRECISES), dont aucune décision ne garde déjà une catégorie du formulaire qui dit le sujet (« Autre demande » n apprend rien : revue), et dont aucune décision n'a de ligne dans sous_categories : en
// pratique les conversations reprises par l'équipe dans Gmail (`fil_humain`) avant que le service ait pu les classer. Une conversation dont la dernière
// décision est un e-mail ignoré (exclusion du routeur : publicité, robot) n'est pas choisie.
// Pour chacune : lecture du fil Gmail (source injectable, lecture seule), puis
//   1. catégorie du formulaire (core/route.ts categorieCanonique, sans IA) : écrite dans decisions.categorie_formulaire de la dernière décision de
//      la conversation, seulement si la colonne est vide ;
//   2. si la catégorie du formulaire ne dit rien (aucun formulaire, ou « Autre demande ») ET que l'interrupteur `sous_categorie_active` est ouvert OU
//      que --forcer-ia est passé : le classifieur de sous-catégorie (core/sous-categorie.ts, liste fermée, Haiku), dont le résultat est écrit dans
//      sous_categories (une ligne par décision, jamais de remplacement). L'interrupteur et le plafond du classifieur ne changent pas : --forcer-ia
//      ouvre seulement CE passage, sans écrire l'interrupteur. Une catégorie du formulaire qui dit déjà le sujet épargne l'appel.
// Écrit dans notre base SEULEMENT, dans decisions.categorie_formulaire, sous_categories et appels_ia (coût des appels IA) : aucune décision du routeur modifiée, aucun envoi, aucune
// écriture Gmail ni Shopify. Vue seulement : le routeur ne lit rien de ces deux colonnes (jobs/ombre-isolement.test.ts).
// Bornes : --max (défaut 50, au plus 500) conversations par exécution, les plus récentes d'abord, une lecture Gmail chacune, au plus --max appels IA.
// Idempotent : une conversation traitée (catégorie ou ligne écrite) n'est plus choisie ; une conversation sans résultat n'écrit rien et sera revue
// (le formulaire ou l'interrupteur peuvent changer). --dry-run : lit tout (Gmail compris), n'écrit rien, n'appelle pas l'IA, compte ce qu'il ferait.
// Sortie : des comptes seulement (jamais un nom, une adresse, un n° de commande, un texte client).
import { and, desc, eq, isNull } from 'drizzle-orm';
import { getThread, accessToken } from '../connectors/gmail.ts';
import type { FilGmail } from '../connectors/gmail.ts';
import { categorieCanonique } from '../core/route.ts';
import { executerSousCategories } from '../core/sous-categorie.ts';
import type { CandidatSousCategorie } from '../core/sous-categorie.ts';
import type { ClientEnquete } from '../core/enquete.ts';
import { analyserFil, objetClassifieur, texteClassifieur } from '../jobs/entree.ts';
import { appelsDesComptes, enregistrerAppel } from '../store/appels-ia.ts';
import { MOTIF_PIECE_NON_DEMANDEE, estIntentionPrecise, intentionDuFormulaire } from '../store/categories.ts';
import { ouvrir } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import { decisions } from '../store/schema.ts';
import { sousCategories } from '../store/schema-sous-categories.ts';
import { depotSousCategoriesReel } from '../store/sous-categories.ts';
import { SANS_FILTRE, conditionsFile } from '../store/tableau.ts';

export const MAX_DEFAUT = 50;
export const MAX_ABSOLU = 500;
const BUDGET_IA_MS = 30 * 60_000;

export interface SourcesCategories {
  lireFil(id: string): Promise<FilGmail>;
  client?: ClientEnquete; // absent : aucun appel d'IA possible (compté `ia_sans_client`)
}
export interface Parametres { max: number; dryRun: boolean; forcerIa: boolean; boite: string }
export interface Bilan {
  examinees: number; formulaires: number; ia_candidates: number; sans_resultat: number; fil_illisible: number; ecartees: number; erreurs: number;
  ia: Record<string, number>;
}

export async function rattraper(db: Db, sources: SourcesCategories, p: Parametres, journal: (ligne: string) => void = () => {}): Promise<Bilan> {
  const max = Math.min(Math.max(1, Math.trunc(p.max)), MAX_ABSOLU);
  const bilan: Bilan = { examinees: 0, formulaires: 0, ia_candidates: 0, sans_resultat: 0, fil_illisible: 0, ecartees: 0, erreurs: 0, ia: {} };
  const lues = await db.select({
    id: decisions.id, filId: decisions.filId, a: decisions.intentionA, b: decisions.intentionB, le: decisions.decideLe, motif: decisions.motif,
    formulaire: decisions.categorieFormulaire, ligne: sousCategories.decisionId,
  }).from(decisions).leftJoin(sousCategories, eq(sousCategories.decisionId, decisions.id))
    .where(conditionsFile({ ...SANS_FILTRE, routeur: true }))
    .orderBy(desc(decisions.decideLe), desc(decisions.id));
  // Une entrée par conversation : sa dernière décision (celle qui reçoit les écritures) et ce que ses décisions savent déjà.
  const parFil = new Map<string, { derniere: (typeof lues)[number]; sait: boolean }>();
  for (const l of lues) {
    const e = parFil.get(l.filId);
    const sait = estIntentionPrecise(l.motif === MOTIF_PIECE_NON_DEMANDEE ? null : l.a ?? l.b) || intentionDuFormulaire(l.formulaire) !== null || l.ligne !== null;
    if (e === undefined) parFil.set(l.filId, { derniere: l, sait });
    else if (sait) e.sait = true;
  }
  const choisies = [...parFil.values()].filter((e) => !e.sait && !e.derniere.motif.startsWith('exclusion_')).slice(0, max);
  const candidatsIa: CandidatSousCategorie[] = [];
  for (const c of choisies) {
    const d = c.derniere;
    bilan.examinees++;
    try {
      let fil: FilGmail;
      try {
        fil = await sources.lireFil(d.filId);
      } catch {
        bilan.fil_illisible++;
        continue;
      }
      const a = analyserFil(fil, p.boite);
      if (a.type !== 'retenu') {
        bilan.ecartees++;
        continue;
      }
      const f = a.fil;
      const categorie = f.canal === 'formulaire' ? categorieCanonique(f.categorie) : null;
      let rien = true;
      if (categorie !== null) {
        if (!p.dryRun) await db.update(decisions).set({ categorieFormulaire: categorie }).where(and(eq(decisions.id, d.id), isNull(decisions.categorieFormulaire)));
        bilan.formulaires++;
        rien = false;
        journal(`décision ${d.id} : catégorie du formulaire gardée`);
      }
      // Masque sans place (règle de style : un texte caché par classe paraît visible à la conversion ; HTML trop long ; invisibles) : le texte
      // « visible » n'est pas sûr, il n'est transmis à aucun LLM, comme au passage (jobs/passage.ts).
      if (intentionDuFormulaire(categorie) === null && f.exclusion === null && !f.masqueSansPlace) {
        candidatsIa.push({ decisionId: d.id, objet: objetClassifieur(f), texte: texteClassifieur(f) });
        bilan.ia_candidates++;
        rien = false;
      }
      if (rien) bilan.sans_resultat++;
    } catch {
      bilan.erreurs++; // arrêt de cette conversation seulement : le détail (qui peut porter une adresse) n'est jamais affiché
    }
  }
  if (candidatsIa.length > 0 && !p.dryRun) {
    if (sources.client === undefined) bilan.ia.ia_sans_client = candidatsIa.length;
    else {
      const reel = depotSousCategoriesReel(db);
      // --forcer-ia ouvre seulement ce passage : l'interrupteur n'est pas écrit, la lecture réelle reste celle du dépôt.
      const depot = { ...reel, active: p.forcerIa ? async () => true : reel.active };
      bilan.ia = await executerSousCategories(depot, sources.client, candidatsIa, { plafond: max, budgetMs: BUDGET_IA_MS });
      // Coûts : chaque appel du rattrapage est écrit dans appels_ia comme ceux du passage (store/appels-ia.ts, appelsDesComptes : une ligne
      // par usage et par modèle, jetons de cache séparés), sans passage (passage_id nul). Ne lève jamais : le journal ne change aucune écriture.
      for (const a of appelsDesComptes(bilan.ia)) await enregistrerAppel(db, a);
    }
  }
  return bilan;
}

export function lireArguments(argv: string[], env: Record<string, string | undefined>): Parametres | string {
  let max = MAX_DEFAUT;
  let dryRun = false;
  let forcerIa = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--dry-run') dryRun = true;
    else if (a === '--forcer-ia') forcerIa = true;
    else if (a === '--max') {
      const v = argv[++i] ?? '';
      if (!/^\d{1,9}$/.test(v) || Number(v) < 1) return 'valeur invalide pour --max';
      max = Math.min(Number(v), MAX_ABSOLU);
    } else return `argument inconnu : ${a}`;
  }
  const boite = env.SAV_MAILBOX?.trim() ?? '';
  if (boite === '') return 'SAV_MAILBOX absente';
  return { max, dryRun, forcerIa, boite };
}

async function main(argv: string[]): Promise<number> {
  const env = process.env;
  const p = lireArguments(argv, env);
  if (typeof p === 'string') {
    console.error(p);
    return 2;
  }
  const manque = ['DATABASE_URL', 'GOOGLE_REFRESH_TOKEN', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'].filter((n) => (env[n] ?? '') === '');
  if (manque.length > 0) {
    console.error(`variables absentes : ${manque.join(', ')}`);
    return 2;
  }
  const gmail = await accessToken(env.GOOGLE_REFRESH_TOKEN!, env.GOOGLE_CLIENT_ID!, env.GOOGLE_CLIENT_SECRET!);
  // Client Claude seulement si une clé existe (même fabrique que le passage) : sans clé, les appels d'IA sont comptés `ia_sans_client`, rien ne casse.
  const client = (env.ANTHROPIC_API_KEY ?? '') === '' ? undefined : (await import('../eval/classify-run.ts')).createClient(env.ANTHROPIC_API_KEY!) as unknown as ClientEnquete;
  const base = ouvrir(env.DATABASE_URL!);
  try {
    const bilan = await rattraper(base.db, { lireFil: (id) => getThread(gmail, id), client }, p, console.log);
    console.log(`${p.dryRun ? 'à blanc : ' : ''}${JSON.stringify(bilan)}`);
    return bilan.erreurs > 0 ? 1 : 0;
  } finally {
    await base.fermer();
  }
}

if (import.meta.main) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, () => { console.error('échec'); process.exitCode = 1; });
}

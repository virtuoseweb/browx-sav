// Agent interrogeable (lot IA-7, docs/agent-ia.md lot 7) : réglages, quotas du jour et journal en codes (table `agent_questions`).
// Les analyseurs de réglages vivent ici et sont importés par store/reglages.ts (jamais l'inverse) : l'application et le moteur lisent la même règle.
//
// Réglages (Simon, 2026-11-13 : « la clé avec celle qu'on a, sonnet ou haiku, et un plafond configurable ») :
// - agent_actif : `oui` ouvre l'agent ; absent ou autre valeur = coupé (position sûre). Ouvrir : admin ; couper : toute l'équipe.
// - agent_modele : Sonnet 5.5 par défaut, Haiku 5.5 au choix. Tout changement : admin (il change le coût et la qualité).
// - agent_questions_jour : questions par personne et par jour de Paris, 30 par défaut. Baisser : équipe ; relever : admin.
// - agent_jetons_jour : jetons (entrée + sortie) de toute l'équipe par jour de Paris. Défaut 1 000 000 : une décision du passage coûte
//   ≈ 6 100 jetons d'entrée mesurés (docs/agent-ia.md, lot 1) ; une question de l'agent renvoie le contexte à chaque tour (6 au plus),
//   soit ≈ 15 000 à 50 000 jetons ; 1 000 000 couvre ≈ 20 à 60 questions par jour, ≈ 2 à 3 $ par jour en Sonnet 5.5 (2 $ le million en entrée).
// Le plafond de dépense de la clé elle-même se règle dans la console Anthropic (Simon).
import { createHmac } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Db } from './db.ts';
import { agentQuestions, ISSUES_AGENT, MODELES_AGENT_BASE, OUTILS_AGENT_BASE, parametres, PORTEES_AGENT } from './schema.ts';

export const CLE_AGENT_ACTIF = 'agent_actif';
export const CLE_AGENT_MODELE = 'agent_modele';
export const CLE_AGENT_QUESTIONS = 'agent_questions_jour';
export const CLE_AGENT_JETONS = 'agent_jetons_jour';
export const CLES_AGENT = [CLE_AGENT_ACTIF, CLE_AGENT_MODELE, CLE_AGENT_QUESTIONS, CLE_AGENT_JETONS] as const;

export type ModeleAgent = (typeof MODELES_AGENT_BASE)[number];
export type PorteeAgent = (typeof PORTEES_AGENT)[number];
export type IssueAgent = (typeof ISSUES_AGENT)[number];
export type CodeOutil = (typeof OUTILS_AGENT_BASE)[number];

export const MODELE_AGENT_DEFAUT: ModeleAgent = 'claude-haiku-5-5'; // TOUT-HAIKU-1219
export const QUESTIONS_JOUR_DEFAUT = 30;
export const JETONS_JOUR_DEFAUT = 1_000_000;
export const QUESTIONS_JOUR_MAX = 500;
export const JETONS_JOUR_MAX = 20_000_000;

// Valeur effective de chaque clé (absente = position sûre) ; lève sur une valeur inconnue, comme les analyseurs de store/db.ts.
export function agentActifDeValeur(brute: string | null): boolean {
  if (brute === null || brute === 'non') return false;
  if (brute === 'oui') return true;
  throw new Error('agent_actif illisible');
}
export function modeleAgentDeValeur(brute: string | null): ModeleAgent {
  if (brute === null) return MODELE_AGENT_DEFAUT;
  if ((MODELES_AGENT_BASE as readonly string[]).includes(brute)) return brute as ModeleAgent;
  throw new Error('agent_modele illisible');
}
const entierBorne = (brute: string | null, defaut: number, max: number, nom: string): number => {
  if (brute === null) return defaut;
  if (!/^[1-9][0-9]{0,8}$/.test(brute) || Number(brute) > max) throw new Error(`${nom} illisible`);
  return Number(brute);
};
export const questionsJourDeValeur = (brute: string | null): number => entierBorne(brute, QUESTIONS_JOUR_DEFAUT, QUESTIONS_JOUR_MAX, CLE_AGENT_QUESTIONS);
export const jetonsJourDeValeur = (brute: string | null): number => entierBorne(brute, JETONS_JOUR_DEFAUT, JETONS_JOUR_MAX, CLE_AGENT_JETONS);

// Valeur effective en texte (store/reglages.ts, valeurEffective) ; lève sur une clé ou une valeur inconnue.
export function valeurAgent(cle: string, brute: string | null): string {
  if (cle === CLE_AGENT_ACTIF) return agentActifDeValeur(brute) ? 'oui' : 'non';
  if (cle === CLE_AGENT_MODELE) return modeleAgentDeValeur(brute);
  if (cle === CLE_AGENT_QUESTIONS) return String(questionsJourDeValeur(brute));
  if (cle === CLE_AGENT_JETONS) return String(jetonsJourDeValeur(brute));
  throw new Error('clé inconnue');
}

// Sens du changement (store/reglages.ts) : couper ou baisser arrête (équipe) ; ouvrir, relever ou changer de modèle part (admin).
// Avant illisible : départ (réservé).
export function sensAgent(cle: string, avant: string | null, apres: string): 'arret' | 'depart' {
  if (cle === CLE_AGENT_ACTIF) return apres === 'non' ? 'arret' : 'depart';
  if (cle === CLE_AGENT_MODELE) return 'depart';
  const lire = cle === CLE_AGENT_QUESTIONS ? questionsJourDeValeur : cle === CLE_AGENT_JETONS ? jetonsJourDeValeur : null;
  if (lire === null) throw new Error('clé inconnue');
  try {
    return Number(apres) < lire(avant) ? 'arret' : 'depart';
  } catch {
    return 'depart';
  }
}

export interface ReglagesAgent { actif: boolean; modele: ModeleAgent; questionsJour: number; jetonsJour: number }

// Lecture des quatre réglages ; une valeur illisible coupe l'agent (actif: false), jamais un plafond inventé.
export async function lireReglagesAgent(db: Pick<Db, 'select'>): Promise<ReglagesAgent> {
  const lignes = await db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres)
    .where(sql`${parametres.cle} in (${sql.join(CLES_AGENT.map((c) => sql`${c}`), sql`, `)})`);
  const v = (cle: string): string | null => lignes.find((l) => l.cle === cle)?.valeur ?? null;
  try {
    return {
      actif: agentActifDeValeur(v(CLE_AGENT_ACTIF)), modele: modeleAgentDeValeur(v(CLE_AGENT_MODELE)),
      questionsJour: questionsJourDeValeur(v(CLE_AGENT_QUESTIONS)), jetonsJour: jetonsJourDeValeur(v(CLE_AGENT_JETONS)),
    };
  } catch {
    return { actif: false, modele: MODELE_AGENT_DEFAUT, questionsJour: 0, jetonsJour: 0 };
  }
}

// Jour de Paris (AAAA-MM-JJ) de l'instant : la clé des quotas.
export const jourDeParis = (instant: Date): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);

// Coût maximal d'une question, compté pour chaque ligne `en_cours` (ses jetons ne sont connus qu'à la fin) : 6 tours (TOURS_MAX de
// application/lib/agent-sav.ts) × (entrée d'un tour au plus estimée + 4 096 en sortie, MAX_TOKENS). Entrée d'un tour : système et outils
// (≈ 3 000), question (500 caractères), résultats bornés (fil : 24 000 caractères au plus, ≈ 8 000 jetons ; autres outils : quelques
// centaines) et historique des tours : 40 000 couvre le pire cas avec marge. Le spec vérifie la concordance avec les bornes de la boucle.
export const TOURS_QUESTION_MAX = 6;
export const ENTREE_TOUR_MAX = 40_000;
export const SORTIE_TOUR_MAX = 4_096;
export const JETONS_QUESTION_MAX = TOURS_QUESTION_MAX * (ENTREE_TOUR_MAX + SORTIE_TOUR_MAX);
// Une ligne `en_cours` plus vieille que la durée maximale de la route (maxDuration, 90 s) ne finira jamais : close en `api` à la réservation.
export const EN_COURS_PERIME_S = 90;

export interface ComptesDuJour { questionsPersonne: number; jetonsEquipe: number }

export async function comptesDuJour(db: Pick<Db, 'select'>, auteur: string, jour: string): Promise<ComptesDuJour> {
  const [p] = await db.select({ n: sql<number>`count(*)::int` }).from(agentQuestions)
    .where(and(eq(agentQuestions.jour, jour), eq(agentQuestions.auteur, auteur.trim().toLowerCase())));
  const [e] = await db.select({
    n: sql<number>`coalesce(sum(case when ${agentQuestions.issue} = 'en_cours' then ${sql.raw(String(JETONS_QUESTION_MAX))} else ${agentQuestions.jetonsEntree} + ${agentQuestions.jetonsSortie} end), 0)::int`,
  })
    .from(agentQuestions).where(eq(agentQuestions.jour, jour));
  return { questionsPersonne: p?.n ?? 0, jetonsEquipe: e?.n ?? 0 };
}

export type EtatQuota = 'ok' | 'quota_personne' | 'quota_jetons';
export function quota(r: Pick<ReglagesAgent, 'questionsJour' | 'jetonsJour'>, c: ComptesDuJour): EtatQuota {
  if (c.questionsPersonne >= r.questionsJour) return 'quota_personne';
  if (c.jetonsEquipe >= r.jetonsJour) return 'quota_jetons';
  return 'ok';
}

// Empreinte de la question : HMAC à clé (SAV_CLE_HACHAGE, même règle que core/hachage.ts). Un sha256 nu d'une question courte citant un nom
// se retrouverait par dictionnaire. Clé absente : lève (la question n'est alors pas posée, aucun appel).
export function empreinteQuestion(question: string, env: Record<string, string | undefined> = process.env): string {
  const cle = env.SAV_CLE_HACHAGE?.trim() ?? '';
  if (cle.length < 32 || cle.startsWith('REMPLACER_')) throw new Error('SAV_CLE_HACHAGE absente');
  return createHmac('sha256', cle).update(`agent:${question.normalize('NFC')}`, 'utf8').digest('hex');
}

export interface LigneJournalAgent {
  auteur: string;
  jour: string;
  portee: PorteeAgent;
  dossierId: number | null;
  modele: ModeleAgent;
  tours: number;
  jetonsEntree: number;
  jetonsSortie: number;
  outils: CodeOutil[];
  empreinte: string;
  issue: IssueAgent;
}

export async function journaliserQuestion(db: Pick<Db, 'insert'>, l: LigneJournalAgent): Promise<number> {
  const [r] = await db.insert(agentQuestions).values({ ...l, auteur: l.auteur.trim().toLowerCase(), outils: l.outils.slice(0, 40) })
    .returning({ id: agentQuestions.id });
  return r!.id;
}

// Réservation d'une question : dans une transaction, verrou d'équipe du jour PUIS verrou de la personne (ordre fixe), clôture des lignes
// `en_cours` périmées, recompte, puis ligne `en_cours` (tours 0, jetons 0). Une ligne `en_cours` compte au forfait JETONS_QUESTION_MAX dans
// les jetons de l'équipe : N questions simultanées (même de N personnes) ne dépassent pas ensemble le plafond du jour. Le reste du plafond est
// rendu à la boucle, qui s'arrête quand elle l'atteint.
export type Reservation = { etat: 'ok'; id: number; jetonsRestants: number } | { etat: 'quota_personne' | 'quota_jetons' };

export async function reserverQuestion(
  db: Db, reglages: Pick<ReglagesAgent, 'questionsJour' | 'jetonsJour'>,
  l: Pick<LigneJournalAgent, 'auteur' | 'jour' | 'portee' | 'dossierId' | 'modele' | 'empreinte'>,
): Promise<Reservation> {
  const auteur = l.auteur.trim().toLowerCase();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('agent:' || ${l.jour}))`);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('agent:' || ${l.jour} || ${auteur}))`);
    await tx.update(agentQuestions).set({ issue: 'api' })
      .where(and(eq(agentQuestions.issue, 'en_cours'), sql`${agentQuestions.creeLe} < now() - make_interval(secs => ${EN_COURS_PERIME_S})`));
    const c = await comptesDuJour(tx, auteur, l.jour);
    const etat = quota(reglages, c);
    if (etat !== 'ok') return { etat };
    const id = await journaliserQuestion(tx, { ...l, auteur, tours: 0, jetonsEntree: 0, jetonsSortie: 0, outils: [], issue: 'en_cours' });
    return { etat: 'ok', id, jetonsRestants: Math.max(0, reglages.jetonsJour - c.jetonsEquipe) };
  });
}

// Fin de la question : la ligne réservée reçoit tours, jetons, outils et issue (une ligne déjà complétée n'est jamais réécrite).
export async function completerQuestion(
  db: Pick<Db, 'update'>, id: number, r: Pick<LigneJournalAgent, 'tours' | 'jetonsEntree' | 'jetonsSortie' | 'outils' | 'issue'>,
): Promise<void> {
  await db.update(agentQuestions).set({ ...r, outils: r.outils.slice(0, 40) })
    .where(and(eq(agentQuestions.id, id), eq(agentQuestions.issue, 'en_cours')));
}

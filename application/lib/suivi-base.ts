// Lecture de l'onglet « Suivi du service » (lot S1, conception de l'écran de suivi §2.6) : base seule, aucun appel externe, aucune écriture.
// Portée : les demandes de l'onglet d'avant (simuleeEnBase : pas un e-mail ignoré, au moins une décision du routeur), dans une fenêtre glissante
// (7, 30 ou 90 jours, bornes de Paris). Les étapes sont celles du parcours de lib/simule-base.ts (même version par demande, même masque, même repli
// par conversation), enrichies des faits du suivi (parcoursSuiviEnBase) : date de rattachement, dernier jugement, avis, effets réels.
//
// Choix du lot S1 : la requête préfiltre la fenêtre en SQL (sur-ensemble), puis l'état de chaque étape est calculé en code par lib/suivi.ts (une seule
// règle, testée), sur TOUTE la fenêtre : la synthèse ne porte jamais sur la page seule. ≈ 600 demandes en 30 jours : pas de cache. Aucun index ajouté
// ici (aucune migration dans ce lot) : à mesurer avant d'en ajouter un sur simulations(message_le).
import { and, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Db } from '../../store/db.ts';
import { dossiers } from '../../store/schema.ts';
import { PAR_PAGE, conditionSujet, dateDemandeEnBase, routeurSql, sourceDateEnBase, sujetEnBase } from './demandes-base.ts';
import type { SourceDate } from './demandes-base.ts';
import { conditionCibles, deLaDemande, lireCiblesAVerifier, parcoursSuiviEnBase, simuleeEnBase } from './simule-base.ts';
import { decisionSimuleeLue } from './simule.ts';
import { manquesDe } from './manques.ts';
import type { Manques } from './manques.ts';
import { PERIODE_PAR_DEFAUT, dansFenetre, debutFenetre, garderHorsEtat, lireSuivi, synthese, trierSuivi } from './suivi.ts';
import type { FaitsEtape, FiltreSuivi, LectureSuivi, Periode, SyntheseSuivi } from './suivi.ts';

const enDate = (v: unknown): Date => (v instanceof Date ? v : new Date(String(v)));
const dateOuNull = (v: unknown): Date | null => {
  if (typeof v !== 'string' && !(v instanceof Date)) return null;
  const d = enDate(v);
  return Number.isNaN(d.getTime()) ? null : d;
};
const nombre = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : 0);
const chaines = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const texteOuNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);

// Lu en base (jsonb du parcours enrichi) : une forme inattendue retire l'étape (jamais un état deviné). Les passages en brouillon ou en envoi sont le mode
// réel ; un passage simulé (et toute simulation) est « rejoué ».
export function etapesSuiviLues(brut: unknown): FaitsEtape[] {
  let v = brut;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { return []; } }
  if (typeof v !== 'object' || v === null || !Array.isArray((v as { etapes?: unknown }).etapes)) return [];
  const faits: FaitsEtape[] = [];
  for (const x of (v as { etapes: unknown[] }).etapes) {
    if (typeof x !== 'object' || x === null) continue;
    const e = x as Record<string, unknown>;
    const decision = decisionSimuleeLue(e.decision);
    if (decision === null || typeof e.fil !== 'number' || typeof e.rang !== 'number') continue;
    const brute = (e.decision as Record<string, unknown>).suivi;
    const s = typeof brute === 'object' && brute !== null ? brute as Record<string, unknown> : {};
    const juge = typeof s.juge === 'object' && s.juge !== null ? s.juge as Record<string, unknown> : {};
    const passage = texteOuNull(s.passage);
    faits.push({
      fil: e.fil, rang: e.rang, decision, le: dateOuNull(s.le),
      mode: decision.source === 'decision' && (passage === 'envoi' || passage === 'brouillon') ? 'reel' : 'rejeu',
      gravite: texteOuNull(juge.gravite), cause: texteOuNull(juge.cause), processusEquipe: texteOuNull(juge.processus),
      avisJuste: nombre(s.juste), avisCorriger: nombre(s.corriger),
      envois: chaines(s.envois), tickets: chaines(s.tickets), gestes: chaines(s.gestes), brouillon: passage === 'brouillon',
    });
  }
  return faits;
}

// Préfiltre SQL de la fenêtre (sur-ensemble de la règle exacte, lib/suivi.ts dansFenetre) : une étape simulée ou une décision du routeur depuis le début,
// ou la demande elle-même. Les identifiants de tables sont écrits en littéral ; la seule valeur, la date, est un paramètre.
function conditionFenetre(debut: Date): SQL {
  const iso = debut.toISOString();
  return or(
    sql`${dateDemandeEnBase} >= ${iso}::timestamptz`,
    sql`exists (select 1 from "decisions" "dfw" where ${sql.raw(deLaDemande('dfw'))} and ${sql.raw(routeurSql('dfw'))} and "dfw"."decide_le" >= ${iso}::timestamptz)`,
    sql`exists (select 1 from "simulations" "sfw" join "decisions" "dsw" on "dsw"."id" = "sfw"."decision_id" where ${sql.raw(deLaDemande('dsw'))} and coalesce("sfw"."message_le", "dsw"."decide_le") >= ${iso}::timestamptz)`,
  )!;
}

export interface LigneSuivi {
  id: number;
  client: string | null; // empreinte du demandeur, jamais l'adresse : sert au nom de la cliente
  commande: string | null;
  sujet: string | null;
  recuLe: Date;
  recuSource: SourceDate;
  lecture: LectureSuivi;
}

// `total` : toutes les demandes de la fenêtre et du sujet (hors cibles « À vérifier », hors autres filtres) : la pastille de l'onglet.
// `manques` (lot S2) : « Ce qui manque », sur les mêmes demandes que la synthèse (fenêtre et filtres hors État), jamais sur la page.
export interface LectureSuiviPage { lignes: LigneSuivi[]; suivante: boolean; synthese: SyntheseSuivi; manques: Manques; debut: Date; total: number | null }

// Toutes les demandes de la fenêtre, avec leurs étapes lues (aucun filtre d'état ni de mode : appliqués en code).
export async function lireFenetreSuivi(db: Pick<Db, 'select'>, sujet: string | null, debut: Date, options: { cibles?: Parameters<typeof conditionCibles>[0] } = {}): Promise<LigneSuivi[]> {
  const l = await db.select({ id: dossiers.id, client: dossiers.demandeurHache, commande: dossiers.commande, sujet: sujetEnBase, recuLe: dateDemandeEnBase.mapWith(enDate), recuSource: sourceDateEnBase, p: parcoursSuiviEnBase })
    .from(dossiers).where(and(simuleeEnBase, conditionSujet(sujet), conditionFenetre(debut), options.cibles === undefined ? undefined : conditionCibles(options.cibles)));
  return l.map((x) => ({ id: x.id, client: x.client, commande: x.commande, sujet: x.sujet, recuLe: x.recuLe, recuSource: x.recuSource, lecture: lireSuivi(etapesSuiviLues(x.p)) }))
    .filter((x) => dansFenetre(x.lecture, x.recuLe, debut));
}

// La page de l'onglet : fenêtre, filtres, synthèse (hors filtre État) et une page de 50. `verifier` : le filtre « À vérifier » d'avant, dont les cibles
// viennent de la mesure du juge (une seule source, lib/simule-base.ts lireCiblesAVerifier), TOUJOURS passées à la lecture.
export async function lireSuiviDeLaVue(db: Pick<Db, 'select'>, sujet: string | null, filtre: FiltreSuivi, page: number, verifier: boolean, maintenant: Date): Promise<LectureSuiviPage> {
  const debut = debutFenetre(maintenant, filtre.periode);
  const toutes = await lireFenetreSuivi(db, sujet, debut, verifier ? { cibles: await lireCiblesAVerifier(db, maintenant) } : {});
  const horsEtat = toutes.filter((x) => garderHorsEtat(x.lecture, filtre));
  const gardees = trierSuivi(filtre.etat === null ? horsEtat : horsEtat.filter((x) => x.lecture.pire === filtre.etat), filtre.ordre);
  const premier = (page - 1) * PAR_PAGE;
  return {
    lignes: gardees.slice(premier, premier + PAR_PAGE), suivante: gardees.length > premier + PAR_PAGE, synthese: synthese(horsEtat.map((x) => x.lecture), filtre.periode), manques: manquesDe(horsEtat), debut,
    total: verifier ? null : toutes.length,
  };
}

// Pastille de l'onglet hors de l'onglet : les demandes de la fenêtre par défaut, même règle que la liste (jamais un compte de toute l'histoire).
export async function compterSuivi(db: Pick<Db, 'select'>, sujet: string | null, maintenant: Date, jours: Periode = PERIODE_PAR_DEFAUT): Promise<number> {
  return (await lireFenetreSuivi(db, sujet, debutFenetre(maintenant, jours))).length;
}

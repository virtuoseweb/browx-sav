// Coûts de la clé API Claude du service : écriture (un appel ou un lot par usage et par modèle) et lecture de l'écran « Coûts IA » (Espace Simon).
// Aucune donnée personnelle ni aucun texte : usage, modèle, compteurs de jetons, dollars. Écrit par le passage (à sa clôture, depuis ses comptes déjà
// faits), la file des propositions, l'agent SAV, le juge et le script d'évaluation ; lu par l'écran seul, jamais par le routeur, un envoi ni le disjoncteur.
// Règle de sûreté : une écriture qui échoue ne lève JAMAIS (elle rend faux, avec un code court) : le journal des coûts ne change aucune décision
// et n'arrête aucun passage.
import { sql } from 'drizzle-orm';
import { PRIX_RECHERCHE_WEB_USD, VERSION_TARIF, coutUsd, modeleConnu, PRICES } from '../core/prix-claude.ts';
import type { UsageFacture } from '../core/prix-claude.ts';
import { appelsIa } from './schema-appels-ia.ts';
import type { UsageIA } from './schema-appels-ia.ts';
import type { Db } from './db.ts';

export { USAGES_IA } from './schema-appels-ia.ts';
export type { UsageIA } from './schema-appels-ia.ts';

// Modèles des usages tirés des comptes du passage. Recopiés pour ne charger aucun client Claude dans l'application ; store/appels-ia.test.ts
// vérifie l'égalité avec core/classifieurs.ts, core/enquete.ts et core/sous-categorie.ts.
export const MODELE_TRI_A = 'claude-haiku-5-5';
// TRI-B-HAIKU-1129 : le second tri est sur Haiku ; ses lignes d'avant restent écrites en Sonnet (une ligne par appel porte son modèle, voir appelsManquants).
export const MODELE_TRI_B = 'claude-haiku-5-5';
// TOUT-HAIKU-1219 : classifieur de suite (core/suite-classifieur.ts, MODELE_SUITE = MODELE_B), enquête et pièces passent sur Haiku 5.5 ; ces constantes ne servent
// plus qu'aux appels chiffrés d'après les comptes d'un passage. Les passages d'avant le détail des jetons (tokens_entree, enquete_tokens_*) datent de l'ère
// Sonnet : leurs fourchettes gardent le prix Sonnet (MODELE_HISTORIQUE_COUTS), la borne haute ne doit pas baisser.
export const MODELE_SUITE_COUTS = 'claude-haiku-5-5';
export const MODELE_ENQUETE_COUTS = 'claude-haiku-5-5';
export const MODELE_HISTORIQUE_COUTS = 'claude-sonnet-5-5';
export const MODELE_SOUS_CATEGORIE_COUTS = 'claude-haiku-5-5';
// Lecture des pièces (core/lecture-pieces.ts, MODELE_PIECES) : une ligne par appel, écrite par le passage au moment de l'appel (écrivain injecté),
// jamais tirée des comptes `pieces_jetons_*` (aucun double compte) ; seuls les appels dont la ligne n'a pas pu s'écrire le sont, depuis
// `pieces_cout_en_echec_jetons_*` (écrits à la clôture, ou recomptés par lignesHistoriques si la clôture échoue aussi).
export const MODELE_PIECES_COUTS = 'claude-haiku-5-5';

export const CLE_PLAFOND_COUT = 'plafond_cout_mensuel_usd';

export interface AppelIA {
  usage: UsageIA;
  modele: string;
  jetons: UsageFacture;
  passageId?: number | null;
  le?: Date;
  // Recherches web facturées par la requête (usage `connaissance`, `usage.server_tool_use.web_search_requests`) : 0,01 $ chacune, en plus des jetons.
  recherchesWeb?: number;
}

const NATURES = [['entree', 'inputTokens'], ['cache_ecriture', 'cacheCreationTokens'], ['cache_lecture', 'cacheReadTokens'], ['sortie', 'outputTokens']] as const;
const total = (u: UsageFacture): number => u.inputTokens + u.outputTokens + u.cacheCreationTokens + u.cacheReadTokens;

// Une ligne par appel ou lot. Ne lève jamais : faux si rien n'a pu être écrit (modèle sans prix, base indisponible).
export async function enregistrerAppel(db: Pick<Db, 'insert'>, a: AppelIA, journal: (ligne: string) => void = console.error): Promise<boolean> {
  try {
    const recherches = a.recherchesWeb ?? 0;
    if (!Number.isInteger(recherches) || recherches < 0) throw new Error('recherches_invalides');
    if (total(a.jetons) === 0 && recherches === 0) return true; // rien de facturé : rien à écrire, rien d'échoué
    if (!modeleConnu(a.modele)) throw new Error('modele_sans_prix');
    await db.insert(appelsIa).values({
      usage: a.usage, modele: a.modele, jetonsEntree: a.jetons.inputTokens, jetonsCacheEcriture: a.jetons.cacheCreationTokens,
      jetonsCacheLecture: a.jetons.cacheReadTokens, jetonsSortie: a.jetons.outputTokens,
      coutUsd: (coutUsd(a.modele, a.jetons) + recherches * PRIX_RECHERCHE_WEB_USD).toFixed(6), recherchesWeb: recherches,
      versionTarif: VERSION_TARIF, passageId: a.passageId ?? null, ...(a.le === undefined ? {} : { le: a.le }),
    });
    return true;
  } catch {
    try {
      journal('appels_ia_echec');
    } catch {
      // le journal lui-même ne doit rien lever
    }
    return false;
  }
}

function jetonsDes(comptes: Readonly<Record<string, number>>, prefixe: string): UsageFacture {
  const u: UsageFacture = { inputTokens: 0, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0 };
  for (const [nature, champ] of NATURES) {
    const n = comptes[`${prefixe}_${nature}`];
    if (typeof n === 'number' && Number.isFinite(n) && n > 0) u[champ] = n;
  }
  return u;
}

const a_ = (usage: UsageIA, modele: string, jetons: UsageFacture): AppelIA[] => (total(jetons) === 0 ? [] : [{ usage, modele, jetons }]);

// Appels décrits par les comptes d'un passage : classifieurs A et B (jetons_A_*, jetons_B_*), détail de « Autre » (jetons_sous_categorie_*), enquête
// (enquete_jetons_*, cache séparé) et proposition (proposition_jetons_*, cache séparé). Les comptes d'avant ces clés (enquete_tokens_*,
// proposition_tokens_* : entrée et cache additionnés) ne donnent pas de ligne exacte : ils se lisent par fourchette (lignesHistoriques).
export function appelsDesComptes(comptes: Readonly<Record<string, number>>): AppelIA[] {
  return [
    ...a_('tri_A', MODELE_TRI_A, jetonsDes(comptes, 'jetons_A')),
    ...a_('tri_B', MODELE_TRI_B, jetonsDes(comptes, 'jetons_B')),
    ...a_('sous_categorie', MODELE_SOUS_CATEGORIE_COUTS, jetonsDes(comptes, 'jetons_sous_categorie')),
    ...a_('enquete', MODELE_ENQUETE_COUTS, jetonsDes(comptes, 'enquete_jetons')),
    ...a_('enquete', MODELE_ENQUETE_COUTS, jetonsDes(comptes, 'proposition_jetons')),
    ...a_('enquete', MODELE_ENQUETE_COUTS, jetonsDes(comptes, 'reponse_prete_jetons')), // REPONSE-PRETE-1216 : même modèle que l'enquête
    ...a_('pieces', MODELE_PIECES_COUTS, jetonsDes(comptes, 'pieces_cout_en_echec_jetons')),
    ...a_('suite', MODELE_SUITE_COUTS, jetonsDes(comptes, 'jetons_suite')), // lot suites : classifieur de suite (MODELE_B)
  ];
}

// Écrit les lignes d'un passage à partir de ses comptes. Ne lève jamais ; rend le nombre de lignes écrites.
export async function journaliserCoutsDuPassage(
  db: Pick<Db, 'insert'>, passageId: number, comptes: Readonly<Record<string, number>>, journal?: (ligne: string) => void,
): Promise<number> {
  let n = 0;
  try {
    for (const a of appelsDesComptes(comptes)) if (await enregistrerAppel(db, { ...a, passageId }, journal)) n++;
  } catch {
    // appelsDesComptes ne lève pas ; garde-fou : le passage ne dépend jamais de ce journal
  }
  return n;
}

// --- Lecture : agrégats de l'écran ---

export interface LigneCout {
  le: Date;
  usage: UsageIA | 'tri_estime';
  modele: string; // « mixte » : classifieurs A et B confondus (comptes d'avant le détail)
  bas: number;
  haut: number; // égal à `bas` quand la ligne est exacte
  exact: boolean;
}

export interface Fourchette { bas: number; haut: number; exact: boolean }
const vide = (): Fourchette => ({ bas: 0, haut: 0, exact: true });
function ajouter(f: Fourchette, l: LigneCout): void {
  f.bas += l.bas;
  f.haut += l.haut;
  f.exact &&= l.exact;
}

export interface PassageSansLigne { debut: Date; comptes: Record<string, number> | null }

// Une ligne déjà écrite dans appels_ia pour le passage : l'usage, le modèle et les quatre compteurs.
export interface LigneEcrite { usage: string; modele: string; jetons: UsageFacture }
const cleAppel = (usage: string, modele: string, j: UsageFacture): string => `${usage}|${modele}|${j.inputTokens}|${j.cacheCreationTokens}|${j.cacheReadTokens}|${j.outputTokens}`;

// Appels décrits par les comptes d'un passage et pas encore écrits : une écriture en échec (partielle, ou lignes de clôture manquantes alors que celle de la
// proposition s'est écrite) ne fait jamais disparaître la dépense. Comparaison par multiensemble (usage, modèle, compteurs) : deux lignes identiques comptent deux fois.
export function appelsManquants(comptes: Readonly<Record<string, number>>, ecrites: readonly LigneEcrite[]): AppelIA[] {
  // tri_B (TRI-B-HAIKU-1129), enquête, pièces et suite (TOUT-HAIKU-1219) se rapprochent sans le modèle : leurs lignes écrites avant le changement portent Sonnet,
  // les comptes les lisent désormais en Haiku ; sans cela chaque passage d'avant serait chiffré deux fois (sa ligne Sonnet, plus un « manquant » Haiku).
  // Dans un même passage, l'usage et les compteurs fixent déjà l'appel. tri_A et sous_categorie n'ont jamais changé de modèle : rapprochés avec lui.
  const SANS_MODELE = new Set(['tri_B', 'enquete', 'pieces', 'suite']);
  const cle = (usage: string, modele: string, j: UsageFacture): string => cleAppel(usage, SANS_MODELE.has(usage) ? '' : modele, j);
  const restant = new Map<string, number>();
  for (const e of ecrites) restant.set(cle(e.usage, e.modele, e.jetons), (restant.get(cle(e.usage, e.modele, e.jetons)) ?? 0) + 1);
  return appelsDesComptes(comptes).filter((a) => {
    const k = cle(a.usage, a.modele, a.jetons);
    const n = restant.get(k) ?? 0;
    if (n > 0) restant.set(k, n - 1);
    return n === 0;
  });
}

// Ce que les comptes d'un passage disent et que appels_ia n'a pas (`ecrites` : ses lignes déjà écrites, aucune pour un passage d'avant la table) : exact
// quand les clés jetons_* par classifieur existent ; sinon, pour tokens_entree et tokens_sortie additionnant A et B cache compris, fourchette basse (tout
// en lecture de cache de A : les classifieurs mettent leur prompt en cache, le coût réel ne descend pas dessous) et haute (tout au prix de B, entrée à
// 1,25 fois) ; l'enquête et la proposition d'avant le cache séparé, entre le prix de la lecture et celui de l'écriture de cache.
export function lignesHistoriques(p: PassageSansLigne, ecrites: readonly LigneEcrite[] = []): LigneCout[] {
  const c = p.comptes ?? {};
  const sortie: LigneCout[] = [];
  for (const a of appelsManquants(c, ecrites)) sortie.push({ le: p.debut, usage: a.usage, modele: a.modele, bas: coutUsd(a.modele, a.jetons), haut: coutUsd(a.modele, a.jetons), exact: true });
  const aDesCles = (re: RegExp): boolean => Object.keys(c).some((k) => re.test(k));
  if (!aDesCles(/^jetons_[AB]_/) && ((c.tokens_entree ?? 0) > 0 || (c.tokens_sortie ?? 0) > 0)) {
    const e = c.tokens_entree ?? 0;
    const s = c.tokens_sortie ?? 0;
    const bas = (e * PRICES[MODELE_TRI_A]!.cacheRead + s * PRICES[MODELE_TRI_A]!.output) / 1_000_000;
    const haut = (e * PRICES[MODELE_HISTORIQUE_COUTS]!.input * 1.25 + s * PRICES[MODELE_HISTORIQUE_COUTS]!.output) / 1_000_000;
    sortie.push({ le: p.debut, usage: 'tri_estime', modele: 'mixte', bas, haut, exact: false });
  }
  if (!aDesCles(/^enquete_jetons_/) && ((c.enquete_tokens_entree ?? 0) > 0 || (c.enquete_tokens_sortie ?? 0) > 0)) {
    const e = c.enquete_tokens_entree ?? 0;
    const s = c.enquete_tokens_sortie ?? 0;
    const p_ = PRICES[MODELE_HISTORIQUE_COUTS]!;
    sortie.push({
      le: p.debut, usage: 'enquete', modele: MODELE_HISTORIQUE_COUTS, exact: false,
      bas: (e * p_.cacheRead + s * p_.output) / 1_000_000, haut: (e * p_.cacheWrite + s * p_.output) / 1_000_000,
    });
  }
  if (!aDesCles(/^proposition_jetons_/) && ((c.proposition_tokens_entree ?? 0) > 0 || (c.proposition_tokens_sortie ?? 0) > 0)) {
    const e = c.proposition_tokens_entree ?? 0; // entrée et cache additionnés : le cache n'était pas séparé
    const s = c.proposition_tokens_sortie ?? 0;
    const p_ = PRICES[MODELE_HISTORIQUE_COUTS]!;
    sortie.push({
      le: p.debut, usage: 'enquete', modele: MODELE_HISTORIQUE_COUTS, exact: false,
      bas: (e * p_.cacheRead + s * p_.output) / 1_000_000, haut: (e * p_.cacheWrite + s * p_.output) / 1_000_000,
    });
  }
  return sortie;
}

// Début du jour et du mois à Paris (UTC+1 ou +2) : calculés par la base, les agrégats en dépendent.
export interface BornesCouts { debutJour: Date; debutMois: Date; il_y_a_30_jours: Date }

export interface SyntheseCouts {
  jour: Fourchette;
  mois: Fourchette;
  trenteJours: Fourchette;
  parUsage: Record<string, Fourchette>; // 30 derniers jours
  parModele: Record<string, Fourchette>;
  demandesClassees: number; // sur 30 jours : fils classés par A et B (appels_classifieur / 2)
  coutTriParDemande: Fourchette | null; // tri_A + tri_B (+ estimé) sur 30 jours, divisé par les demandes classées
}

export function synthetiser(lignes: readonly LigneCout[], b: BornesCouts, demandesClassees: number): SyntheseCouts {
  const s: SyntheseCouts = { jour: vide(), mois: vide(), trenteJours: vide(), parUsage: {}, parModele: {}, demandesClassees, coutTriParDemande: null };
  const tri = vide();
  for (const l of lignes) {
    if (l.le >= b.debutJour) ajouter(s.jour, l);
    if (l.le >= b.debutMois) ajouter(s.mois, l);
    if (l.le >= b.il_y_a_30_jours) {
      ajouter(s.trenteJours, l);
      ajouter((s.parUsage[l.usage] ??= vide()), l);
      ajouter((s.parModele[l.modele] ??= vide()), l);
      if (l.usage === 'tri_A' || l.usage === 'tri_B' || l.usage === 'tri_estime') ajouter(tri, l);
    }
  }
  if (demandesClassees > 0) s.coutTriParDemande = { bas: tri.bas / demandesClassees, haut: tri.haut / demandesClassees, exact: tri.exact };
  return s;
}

export type EtatPlafond = 'aucun' | 'ok' | 'quatre_vingts' | 'atteint';

// Alerte : 80 % puis 100 % du plafond mensuel, jugés sur le haut de la fourchette du mois (la dépense estimée compte au plus cher : mieux vaut
// une alerte de trop qu'un dépassement non vu).
export function etatPlafond(depenseMoisHaut: number, plafond: number | null): EtatPlafond {
  if (plafond === null || plafond <= 0) return 'aucun';
  if (depenseMoisHaut >= plafond) return 'atteint';
  return depenseMoisHaut >= plafond * 0.8 ? 'quatre_vingts' : 'ok';
}

// Plafond saisi par Simon : dollars, 0 ou absent = aucun plafond. Une valeur illisible en base vaut « aucun plafond » à l'affichage (jamais un plafond inventé).
export function plafondDeValeur(brute: string | null): number | null {
  if (brute === null) return null;
  const n = Number(brute);
  return /^(0|[1-9]\d{0,5})(\.\d{1,2})?$/.test(brute) && Number.isFinite(n) && n > 0 ? n : null;
}

export async function lirePlafondCout(db: Pick<Db, 'execute'>): Promise<number | null> {
  const l = await db.execute(sql`select valeur from parametres where cle = ${CLE_PLAFOND_COUT}`) as unknown as { valeur: string }[];
  return plafondDeValeur(l[0]?.valeur ?? null);
}

export interface CoutsLus { synthese: SyntheseCouts; plafond: number | null; etat: EtatPlafond; maintenant: Date }

// Lit la fenêtre (le plus ancien du mois courant et des 30 derniers jours) : lignes de la table et passages sans ligne ; bornes du jour et du mois à Paris.
export async function lireCouts(db: Pick<Db, 'execute'>, maintenant: Date): Promise<CoutsLus> {
  const [b] = await db.execute(sql`select
      date_trunc('day', ${maintenant.toISOString()}::timestamptz at time zone 'Europe/Paris') at time zone 'Europe/Paris' as jour,
      date_trunc('month', ${maintenant.toISOString()}::timestamptz at time zone 'Europe/Paris') at time zone 'Europe/Paris' as mois`) as unknown as { jour: Date; mois: Date }[];
  const bornes: BornesCouts = { debutJour: new Date(b!.jour), debutMois: new Date(b!.mois), il_y_a_30_jours: new Date(maintenant.getTime() - 30 * 86_400_000) };
  const depuis = new Date(Math.min(bornes.debutMois.getTime(), bornes.il_y_a_30_jours.getTime()));
  const rows = await db.execute(sql`select le, usage, modele, cout_usd::float8 as cout from appels_ia where le >= ${depuis.toISOString()}::timestamptz`) as unknown as
    { le: Date; usage: UsageIA; modele: string; cout: number }[];
  // Lignes déjà écrites des passages de la fenêtre, pour ne rendre que ce qui manque à chacun (et non seulement les passages sans aucune ligne).
  const ecrites = await db.execute(sql`select a.passage_id, a.usage, a.modele, a.jetons_entree, a.jetons_cache_ecriture, a.jetons_cache_lecture, a.jetons_sortie
      from appels_ia a join passages p on p.id = a.passage_id where p.debut >= ${depuis.toISOString()}::timestamptz`) as unknown as
    { passage_id: number; usage: string; modele: string; jetons_entree: number; jetons_cache_ecriture: number; jetons_cache_lecture: number; jetons_sortie: number }[];
  const parPassage = new Map<number, LigneEcrite[]>();
  for (const e of ecrites) {
    const l = parPassage.get(e.passage_id) ?? [];
    l.push({ usage: e.usage, modele: e.modele, jetons: { inputTokens: e.jetons_entree, cacheCreationTokens: e.jetons_cache_ecriture, cacheReadTokens: e.jetons_cache_lecture, outputTokens: e.jetons_sortie } });
    parPassage.set(e.passage_id, l);
  }
  const passagesLus = await db.execute(sql`select p.id, p.debut, p.comptes from passages p
      where p.debut >= ${depuis.toISOString()}::timestamptz and p.comptes is not null`) as unknown as { id: number; debut: Date; comptes: Record<string, number> | null }[];
  const [demandes] = await db.execute(sql`select coalesce(sum((comptes ->> 'appels_classifieur')::int), 0)::int as n from passages
      where debut >= ${bornes.il_y_a_30_jours.toISOString()}::timestamptz and comptes is not null`) as unknown as { n: number }[];
  const lignes: LigneCout[] = [
    ...rows.map((r) => ({ le: new Date(r.le), usage: r.usage, modele: r.modele, bas: r.cout, haut: r.cout, exact: true })),
    ...passagesLus.flatMap((p) => lignesHistoriques({ debut: new Date(p.debut), comptes: p.comptes }, parPassage.get(p.id) ?? [])),
  ];
  const synthese = synthetiser(lignes, bornes, Math.floor((demandes?.n ?? 0) / 2));
  const plafond = await lirePlafondCout(db);
  return { synthese, plafond, etat: etatPlafond(synthese.mois.haut, plafond), maintenant };
}

// Moteur partout (2026-11-23) : appels du moteur depuis minuit (Paris), toutes exécutions confondues ; lu au départ d'une exécution (core/moteur.ts
// budgetMoteurNeuf, PLAFOND_APPELS_MOTEUR_JOUR). Même requête que la réponse tirée de la base (store/connaissance.ts appelsReponseBaseDuJour).
export async function appelsMoteurDuJour(db: Pick<Db, 'execute'>, maintenant: Date): Promise<number> {
  const [l] = await db.execute(sql`select count(*)::int as n from appels_ia where usage = 'moteur'
    and le >= date_trunc('day', ${maintenant.toISOString()}::timestamptz at time zone 'Europe/Paris') at time zone 'Europe/Paris'`) as unknown as { n: number }[];
  return l?.n ?? 0;
}
// Moteur en dernier recours (lot 1, core/recours.ts) : appels du recours depuis minuit (Paris), bornés par `recours_max_jour` ; même règle que le moteur.
export async function appelsRecoursDuJour(db: Pick<Db, 'execute'>, maintenant: Date): Promise<number> {
  const [l] = await db.execute(sql`select count(*)::int as n from appels_ia where usage = 'recours'
    and le >= date_trunc('day', ${maintenant.toISOString()}::timestamptz at time zone 'Europe/Paris') at time zone 'Europe/Paris'`) as unknown as { n: number }[];
  return l?.n ?? 0;
}

// Historique des ventes (Mes chiffres, §D.5) : `node --env-file=.env jobs/ventes-histo.ts [--depuis AAAA-MM-JJ] [--jusqua AAAA-MM-JJ] [--budget <minutes>]
// [--max-jours N] [--reecrire]` (remplissage), ou un mode : `--maturite [--max-jours 10]`, `--detail`, `--essai AAAA-MM-JJ`, `--verifier`, `--catalogue`.
// Lancement manuel (le soir, le week-end) ; seul le pas `--maturite` part du workflow, après jobs/ventes.ts. Lecture Shopify seule (documents `query`).
//
// Remplissage : du plus récent au plus ancien, de --jusqua (défaut aujourd'hui − 61 : la fenêtre aujourd'hui − 60 à aujourd'hui appartient au cron, ce job
// n'y écrit JAMAIS) à --depuis (défaut 2024-10-22, première commande mesurée). Un jour qui a calcule_le ET detail_le est sauté ; un jour calculé avant 0035
// (detail_le nul) est relu. INTERRUPTEUR RGPD : sans VENTES_DETAIL=oui (detailAutorise, valeur exacte), AUCUNE ligne de commande ni de ligne n'est écrite, aucune clé
// n'est calculée, detail_le reste nul, un jour est sauté dès que calcule_le est posé (sinon chaque lancement relirait tout), `--detail` est refusé (sortie 2),
// `--maturite`, `--verifier`, `--essai` et `--catalogue` fonctionnent sur les agrégats, et le journal dit une fois « détail des commandes non écrit (VENTES_DETAIL) ». --reecrire ne saute rien (rotation de SAV_CLE_HACHAGE, correction d'une plage) et exige --depuis. Chaque jour est lu ENTIER puis
// écrit par ecrireJour en une transaction ; un jour qui échoue n'écrit rien. La table est l'état de reprise : aucun curseur. Le catalogue est relu d'abord.
// --maturite : relit au plus N jours de joursAMaturer (remboursements arrivés après le calcul). --detail : relit les jours hors fenêtre sans détail.
// --essai : lit UN jour sans rien écrire et imprime coût demandé et réel, débit, ordersCount et l'écart, rapprochement des lignes, lignes au coût connu.
// --verifier : lecture seule, compare mois par mois (commandes + annulées) de l'agrégat à ordersCount ; sortie 1 si un écart. --catalogue : relève et sort.
// Verrou consultatif commun avec jobs/ventes.ts (`browx-sav:ventes`) : jamais deux lectures en parallèle ; verrou pris : sortie 0 sans lire.
// Sorties : 0 fin, borne (budget, --max-jours), quota Shopify, verrou pris, interrupteur, rien à faire ; 1 erreur, portée read_all_orders absente (aucun jour
// écrit), SAV_CLE_HACHAGE absente, --verifier en écart ; 2 usage.
import {
  COUT_DEMANDE_PAGE_JOUR, ErreurAuthShopify, ErreurQuotaShopify, ErreurShopify, capaciteDuSeau, commandesDuJour, compterCommandesPeriode, lireVariantesCatalogue, obtenirJeton, porteeLecture,
} from '../connectors/shopify.ts';
import type { ConfigShopify, CoutRequete, JetonShopify } from '../connectors/shopify.ts';
import { exigerCleHachage } from '../core/hachage.ts';
import { enCentimes } from '../core/montant.ts';
import { erreurCourte, exigerTables, lireInterrupteur, ouvrir } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import {
  JOURS_SUIVIS, deverrouillerVentes, ecrireJour, hacheurDeLEnvironnement, joursAMaturer, lireCoutsVariantes, verrouillerVentes,
} from '../store/ventes.ts';
import { ventesJours } from '../store/schema-ventes.ts';
import { agregerJour, bornesDuJour, detailAutorise, jourDeParis, jourPlus, joursDe } from '../store/ventes-calcul.ts';
import type { CoutsVariantes, Hacheur } from '../store/ventes-calcul.ts';
import { rafraichirCatalogue } from './ventes-catalogue.ts';
import { ecrireResume } from './resume.ts';
import { and, asc, desc, gte, isNotNull, isNull, lte } from 'drizzle-orm';

export const PREMIER_JOUR_BOUTIQUE = '2024-10-22';
export const HISTO_JOURS_MAX = 1_100;
export const BUDGET_DEFAUT_MIN = 45;
export const BUDGET_MAX_MIN = 240;
export const MATURITE_JOURS_DEFAUT = 10;
const PAGES_PAR_JOUR_MAX = 400; // un jour très chargé : 400 pages de 9 commandes, bien au-delà du jour le plus chargé mesuré (≈ 90 commandes)
const ATTENTE_RESERVE_MAX_MS = 10_000; // attente bornée sur la réserve et THROTTLED

export type ModeHisto = 'remplir' | 'maturite' | 'detail' | 'essai' | 'verifier' | 'catalogue';
export interface ArgumentsHisto { mode: ModeHisto; depuis: string; jusqua: string; budgetMin: number; maxJours: number | null; reecrire: boolean; jour: string | null }

export class ErreurUsage extends Error {
  override name = 'ErreurUsage';
}
const usage = (m: string): ErreurUsage => new ErreurUsage(`usage : ${m}`);
const JOUR = /^\d{4}-\d{2}-\d{2}$/;
const jourValide = (v: string | undefined): v is string => v !== undefined && JOUR.test(v) && jourPlus(v, 0) === v;

// Dernier jour que ce job peut écrire : la veille du premier jour de la fenêtre suivie par le cron (aujourd'hui − 60).
export const dernierJourHisto = (maintenant: Date): string => jourPlus(jourDeParis(maintenant), -JOURS_SUIVIS);

export function lireArgumentsHisto(argv: readonly string[], maintenant: Date): ArgumentsHisto {
  const aujourdhui = jourDeParis(maintenant);
  // Défaut : la première commande, sans jamais remonter au-delà de la borne (passé le 2027-10-27 la première commande a plus de 1 100 jours : la borne ne
  // doit refuser que ce que l'opératrice demande, jamais le défaut des autres modes, dont le pas --maturite du workflow).
  const plancher = jourPlus(aujourdhui, -HISTO_JOURS_MAX);
  const r: ArgumentsHisto = { mode: 'remplir', depuis: PREMIER_JOUR_BOUTIQUE > plancher ? PREMIER_JOUR_BOUTIQUE : plancher, jusqua: dernierJourHisto(maintenant), budgetMin: BUDGET_DEFAUT_MIN, maxJours: null, reecrire: false, jour: null };
  const modes: ModeHisto[] = [];
  let depuisDonne = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const valeur = (): string => {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw usage(`${a} attend une valeur`);
      return v;
    };
    if (a === '--depuis') { r.depuis = valeur(); depuisDonne = true; if (!jourValide(r.depuis)) throw usage('--depuis AAAA-MM-JJ'); }
    else if (a === '--jusqua') { r.jusqua = valeur(); if (!jourValide(r.jusqua)) throw usage('--jusqua AAAA-MM-JJ'); }
    else if (a === '--budget') {
      const v = valeur();
      if (!/^\d{1,3}$/.test(v) || Number(v) < 1 || Number(v) > BUDGET_MAX_MIN) throw usage(`--budget : 1 à ${BUDGET_MAX_MIN} minutes`);
      r.budgetMin = Number(v);
    } else if (a === '--max-jours') {
      const v = valeur();
      if (!/^\d{1,4}$/.test(v) || Number(v) < 1) throw usage('--max-jours : un entier positif');
      r.maxJours = Number(v);
    } else if (a === '--reecrire') r.reecrire = true;
    else if (a === '--essai') { modes.push('essai'); r.jour = valeur(); if (!jourValide(r.jour) || r.jour > aujourdhui) throw usage('--essai AAAA-MM-JJ'); }
    else if (a === '--maturite' || a === '--detail' || a === '--verifier' || a === '--catalogue') modes.push(a.slice(2) as ModeHisto);
    else throw usage(`option inconnue ${a}`);
  }
  if (modes.length > 1) throw usage('un seul mode à la fois');
  if (modes.length === 1) r.mode = modes[0]!;
  if (r.mode === 'maturite' && r.maxJours === null) r.maxJours = MATURITE_JOURS_DEFAUT;
  if (r.depuis < PREMIER_JOUR_BOUTIQUE) throw usage(`--depuis : pas avant ${PREMIER_JOUR_BOUTIQUE} (première commande)`);
  if (depuisDonne && r.depuis < plancher) throw usage(`--depuis : ${HISTO_JOURS_MAX} jours en arrière au plus`);
  if (r.jusqua > dernierJourHisto(maintenant)) throw usage('--jusqua : la fenêtre suivie par le cron (aujourd\'hui − 60 à aujourd\'hui) n\'est jamais écrite par ce job');
  if (r.depuis > r.jusqua) throw usage('--depuis après --jusqua');
  if (r.reecrire && !depuisDonne) throw usage('--reecrire exige --depuis');
  if (r.reecrire && r.mode !== 'remplir') throw usage('--reecrire : remplissage seulement');
  return r;
}

export interface BilanHisto { joursEcrits: number; joursRestants: number; requetes: number; borne: boolean; dureeMs: number }

interface Contexte {
  db: Db; config: ConfigShopify; maintenant: Date; hacheur: Hacheur; journal: (l: string) => void;
  detail: boolean; // VENTES_DETAIL = « oui » (detailAutorise) : sinon agrégats seuls, aucune ligne de commande, aucune clé calculée
  echeance: number; signal: AbortSignal; jeton: () => Promise<JetonShopify>;
}

// Lit chaque jour en entier et l'écrit (une transaction par jour). S'arrête à la borne (temps, --max-jours) ou au premier jour incomplet.
// Seul chemin d'écriture des modes remplir, --maturite et --detail : tous lisent des jours de plus de 60 jours, que Shopify omet EN SILENCE sans read_all_orders
// (lecture « complète » et vide) ; la portée est donc vérifiée ici, avant toute lecture : absente, null (sortie 1) et aucun jour écrit.
async function lireEtEcrire(c: Contexte, jours: readonly string[], maxJours: number | null): Promise<BilanHisto | null> {
  const debut = Date.now();
  const bilan: BilanHisto = { joursEcrits: 0, joursRestants: jours.length, requetes: 0, borne: false, dureeMs: 0 };
  const jt = await c.jeton();
  if (!jt.portees.includes('read_all_orders')) {
    c.journal('La portée read_all_orders manque au jeton : Shopify omettrait en silence les commandes de plus de 60 jours. Aucun jour écrit.');
    return null;
  }
  if (jours.length === 0) return bilan;
  const limite = dernierJourHisto(c.maintenant);
  if (jours.some((j) => j > limite)) throw new Error('jour de la fenêtre suivie : jamais écrit par l\'historique'); // garde, en plus de l'usage
  await rafraichirCatalogue({ db: c.db, config: c.config, jeton: jt.jeton, maintenant: c.maintenant, signal: c.signal, journal: c.journal });
  const couts: CoutsVariantes | null = await lireCoutsVariantes(c.db);
  const capacite = (await capaciteDuSeau(c.config, jt.jeton)).maximum;
  const continuer = (): boolean => Date.now() < c.echeance && !c.signal.aborted;
  for (const jour of jours) {
    if (!continuer() || (maxJours !== null && bilan.joursEcrits >= maxJours)) {
      bilan.borne = true;
      break;
    }
    const { debut: d, fin } = bornesDuJour(jour);
    const lu = await commandesDuJour(c.config, jt.jeton, d, fin, { pagesMax: PAGES_PAR_JOUR_MAX, continuer, capacite, attenteReserveMaxMs: ATTENTE_RESERVE_MAX_MS });
    bilan.requetes += lu.pages;
    if (!lu.complet) {
      bilan.borne = true;
      break;
    }
    await ecrireJour(c.db, jour, agregerJour(lu.commandes, c.detail ? c.hacheur : undefined, couts), c.maintenant, { detail: c.detail });
    bilan.joursEcrits++;
    bilan.joursRestants--;
  }
  bilan.dureeMs = Date.now() - debut;
  return bilan;
}

function resumer(b: BilanHisto, journal: (l: string) => void): void {
  const parJour = b.joursEcrits > 0 ? b.dureeMs / b.joursEcrits : null;
  journal(`${b.joursEcrits} jour${b.joursEcrits > 1 ? 's' : ''} écrit${b.joursEcrits > 1 ? 's' : ''}, ${b.joursRestants} restant${b.joursRestants > 1 ? 's' : ''}.`);
  journal(`${b.requetes} requêtes de commandes, ${b.requetes * COUT_DEMANDE_PAGE_JOUR} points demandés au plus (le coût réel facturé est inférieur).`);
  if (b.joursRestants > 0 && parJour !== null) journal(`Durée restante estimée : ${Math.ceil((parJour * b.joursRestants) / 60_000)} minutes à ce rythme.`);
  if (b.borne) journal('Borne atteinte (budget, --max-jours ou jour incomplet) : relancer reprend où il s\'est arrêté.');
}

async function remplir(c: Contexte, a: ArgumentsHisto): Promise<number> {
  const deja = await c.db.select({ jour: ventesJours.jour }).from(ventesJours)
    .where(and(gte(ventesJours.jour, a.depuis), lte(ventesJours.jour, a.jusqua), isNotNull(ventesJours.calculeLe), ...(c.detail ? [isNotNull(ventesJours.detailLe)] : [])));
  const sautes = a.reecrire ? new Set<string>() : new Set(deja.map((l) => l.jour));
  const jours = joursDe(a.depuis, a.jusqua).reverse().filter((j) => !sautes.has(j));
  return bilanEtCode(await lireEtEcrire(c, jours, a.maxJours), c.journal);
}

const bilanEtCode = (b: BilanHisto | null, journal: (l: string) => void): number => {
  if (b === null) return 1;
  resumer(b, journal);
  return 0;
};

async function essai(c: Contexte, jour: string): Promise<number> {
  const jt = await c.jeton();
  const seau = await capaciteDuSeau(c.config, jt.jeton);
  const { debut, fin } = bornesDuJour(jour);
  let premier: CoutRequete | null = null;
  const lu = await commandesDuJour(c.config, jt.jeton, debut, fin, {
    pagesMax: PAGES_PAR_JOUR_MAX, continuer: () => Date.now() < c.echeance, capacite: seau.maximum, attenteReserveMaxMs: ATTENTE_RESERVE_MAX_MS,
    surCout: (k) => { premier ??= k; },
  });
  const compte = await compterCommandesPeriode(c.config, jt.jeton, debut, fin);
  // Coûts d'achat : ceux déjà en base, sinon le catalogue lu sans être écrit (l'essai n'écrit rien).
  let couts = await lireCoutsVariantes(c.db);
  if (couts === null) {
    const cat = await lireVariantesCatalogue(c.config, jt.jeton, { pagesMax: 40, continuer: () => Date.now() < c.echeance });
    const eur = cat.variantes.filter((v) => v.coutCentimes !== null && v.coutDevise !== null);
    couts = eur.length === 0 ? null : { devise: eur[0]!.coutDevise!, parVariante: new Map(eur.filter((v) => v.coutDevise === eur[0]!.coutDevise).map((v) => [v.varianteId, v.coutCentimes!])) };
  }
  const calcul = agregerJour(lu.commandes, c.detail ? c.hacheur : undefined, couts);
  const valides = lu.commandes.filter((x) => x.annuleeLe === null);
  const somme = (f: (x: (typeof valides)[number]) => number | null): number | null => valides.reduce<number | null>((s, x) => (s === null || f(x) === null ? null : s + f(x)!), 0);
  const lignesTtc = somme((x) => x.lignes.reduce<number | null>((s, l) => {
    const t = l.total === null ? null : enCentimes(l.total);
    return s === null || t === null || l.quantiteInitiale === 0 ? null : s + Math.round((t * l.quantite) / l.quantiteInitiale);
  }, 0));
  const totalMoinsPort = somme((x) => (x.total === null || x.port === null ? null : enCentimes(x.total.montant)! - enCentimes(x.port)!));
  const totalHtMoinsPort = somme((x) => (x.total === null || x.port === null || x.taxe === null ? null : enCentimes(x.total.montant)! - enCentimes(x.taxe)! - enCentimes(x.port)!));
  const lignes = calcul.commandesDetail.flatMap((x) => x.lignes);
  const p = premier as CoutRequete | null;
  for (const l of [
    `Essai du ${jour} (lecture seule, rien n'est écrit).`,
    `coût demandé d'une page : ${p?.demande ?? 'inconnu'} points ; coût réel : ${p?.reel ?? 'inconnu'} points ; restauration : ${seau.cout.restauration ?? 'inconnue'} points par seconde ; capacité : ${seau.maximum ?? 'inconnue'}.`,
    `commandes lues : ${lu.commandes.length} (dont ${lu.commandes.length - valides.length} annulées) en ${lu.pages} requêtes ; lecture ${lu.complet ? 'complète' : 'INCOMPLÈTE'}.`,
    `ordersCount : ${compte.nombre}${compte.exact ? '' : ' (plancher)'} ; écart : ${compte.nombre - lu.commandes.length}.`,
    `rapprochement : lignes TTC remisées ${lignesTtc ?? 'illisible'} centimes contre total − port ${totalMoinsPort ?? 'illisible'} ; CA HT estimé des lignes ${calcul.caProduitsCentimes ?? 'illisible'} contre total − taxe − port ${totalHtMoinsPort ?? 'illisible'}.`,
    `lignes au coût connu : ${lignes.filter((l) => l.coutCentimes !== null).length} sur ${lignes.length}.`,
  ]) c.journal(l);
  return 0;
}

// Seuls les jours calculés APRÈS leur fin sont complets : un jour calculé pendant la journée (aujourd'hui au dernier cron) ignore les commandes arrivées ensuite,
// et ordersCount les compterait en « écart ». Ces jours partiels sont exclus de la comparaison et nommés à part ; ils coupent les plages comparées.
async function verifier(c: Contexte): Promise<number> {
  const jt = await c.jeton();
  const lus = await c.db.select({ jour: ventesJours.jour, commandes: ventesJours.commandes, annulees: ventesJours.annulees, calculeLe: ventesJours.calculeLe }).from(ventesJours)
    .where(isNotNull(ventesJours.calculeLe)).orderBy(asc(ventesJours.jour));
  interface Plage { mois: string; premier: string; dernier: string; n: number }
  const plages: Plage[] = [];
  const exclus: string[] = [];
  let courante: Plage | null = null;
  for (const l of lus) {
    if (l.calculeLe!.getTime() < bornesDuJour(l.jour).fin.getTime()) {
      exclus.push(l.jour);
      courante = null;
      continue;
    }
    const m = l.jour.slice(0, 7);
    if (courante === null || courante.mois !== m) {
      courante = { mois: m, premier: l.jour, dernier: l.jour, n: 0 };
      plages.push(courante);
    }
    courante.dernier = l.jour;
    courante.n += (l.commandes ?? 0) + (l.annulees ?? 0);
  }
  let ecarts = 0;
  for (const x of plages) {
    const r = await compterCommandesPeriode(c.config, jt.jeton, bornesDuJour(x.premier).debut, bornesDuJour(x.dernier).fin);
    const ecart = r.nombre - x.n;
    if (ecart !== 0 || !r.exact) ecarts++;
    c.journal(`${x.mois} : agrégat ${x.n}, Shopify ${r.nombre}${r.exact ? '' : ' (plancher)'}, écart ${ecart} (du ${x.premier} au ${x.dernier}).`);
  }
  if (exclus.length > 0) c.journal(`Jours partiels exclus de la comparaison (calculés avant la fin du jour) : ${exclus.join(', ')}.`);
  c.journal(ecarts === 0 ? `Cohérence : ${new Set(plages.map((x) => x.mois)).size} mois sans écart.` : `Cohérence : ${ecarts} plage${ecarts > 1 ? 's' : ''} en écart.`);
  return ecarts === 0 ? 0 : 1;
}

const VARIABLES_SHOPIFY = ['SHOPIFY_STORE_HANDLE', 'SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET', 'SHOPIFY_API_VERSION'] as const;

// La fonction du CLI : arguments, variables, clé de hachage, base, interrupteur, verrou, mode. `o.config` remplace la configuration Shopify de l'environnement
// (tests : faux fetch) ; `o.maintenant` fixe l'instant.
export async function executerHisto(
  argv: readonly string[], env: Record<string, string | undefined>, o: { config?: ConfigShopify; maintenant?: Date; journal?: (l: string) => void; hacheur?: Hacheur } = {},
): Promise<number> {
  const journal = o.journal ?? ((l: string) => console.log(l));
  const maintenant = o.maintenant ?? new Date();
  let a: ArgumentsHisto;
  try {
    a = lireArgumentsHisto(argv, maintenant);
  } catch (e) {
    if (e instanceof ErreurUsage) { journal(e.message); return 2; }
    throw e;
  }
  // Interrupteur RGPD du détail par commande, décidé une fois ici (detailAutorise) : `--detail` n'a pas de sens coupé, refusé avant toute base et toute lecture Shopify.
  const detail = detailAutorise(env);
  if (a.mode === 'detail' && !detail) {
    journal('usage : --detail exige VENTES_DETAIL=oui (finalité « pilotage commercial » pas encore validée par Brow.X) : aucune lecture, rien d\'écrit');
    return 2;
  }
  const manquantes = ['DATABASE_URL', 'SAV_CLE_HACHAGE', ...(o.config ? [] : VARIABLES_SHOPIFY)].filter((n) => !env[n]?.trim());
  if (manquantes.length > 0) throw new Error(`variables manquantes : ${manquantes.join(', ')}`);
  const avant = process.env.SAV_CLE_HACHAGE;
  process.env.SAV_CLE_HACHAGE = env.SAV_CLE_HACHAGE;
  try {
    exigerCleHachage();
    const config: ConfigShopify = o.config ?? { handle: env.SHOPIFY_STORE_HANDLE!, clientId: env.SHOPIFY_CLIENT_ID!, clientSecret: env.SHOPIFY_CLIENT_SECRET!, version: env.SHOPIFY_API_VERSION! };
    const base = ouvrir(env.DATABASE_URL!);
    const sql = base.sql as unknown as Parameters<typeof exigerTables>[0];
    try {
      await exigerTables(sql, ['ventes_jours', 'ventes_jours_produits', 'ventes_commandes', 'ventes_commandes_lignes', 'catalogue_produits', 'catalogue_variantes', 'curseurs', 'parametres']);
      if (await lireInterrupteur(base.db)) {
        journal('interrupteur d’arrêt actif : aucune lecture');
        return 0;
      }
      if (!(await verrouillerVentes(sql))) {
        journal('un autre lancement des ventes tourne : rien à faire');
        return 0;
      }
      try {
        const budgetMs = a.budgetMin * 60_000;
        const signal = AbortSignal.timeout(budgetMs);
        const echeance = Date.now() + budgetMs;
        let jeton: JetonShopify | undefined;
        const c: Contexte = { db: base.db, config, maintenant, hacheur: o.hacheur ?? hacheurDeLEnvironnement(), detail, journal, echeance, signal, jeton: async () => (jeton ??= await obtenirJeton(config)) };
        // Dit une fois en tête de lancement (jamais par jour) pour les modes qui écrivent.
        if (!detail && (a.mode === 'remplir' || a.mode === 'maturite')) journal('détail des commandes non écrit (VENTES_DETAIL)');
        return await porteeLecture.run({ signal, echeance }, async () => {
          try {
            return await executerMode(c, a);
          } catch (e) {
            if (e instanceof ErreurQuotaShopify || (e instanceof ErreurShopify && signal.aborted)) {
              journal(signal.aborted ? 'borne de temps atteinte : relancer reprend où il s\'est arrêté' : 'quota Shopify atteint : relancer plus tard reprend où il s\'est arrêté');
              return 0;
            }
            throw e;
          }
        });
      } finally {
        await deverrouillerVentes(sql);
      }
    } finally {
      await base.fermer();
    }
  } finally {
    if (avant === undefined) delete process.env.SAV_CLE_HACHAGE;
    else process.env.SAV_CLE_HACHAGE = avant;
  }
}

async function executerMode(c: Contexte, a: ArgumentsHisto): Promise<number> {
  switch (a.mode) {
    case 'remplir':
      return remplir(c, a);
    case 'essai':
      return essai(c, a.jour!);
    case 'verifier':
      return verifier(c);
    case 'catalogue': {
      const jt = await c.jeton();
      const r = await rafraichirCatalogue({ db: c.db, config: c.config, jeton: jt.jeton, maintenant: c.maintenant, signal: c.signal, forcer: true, journal: c.journal });
      return r.lu ? 0 : 1;
    }
    case 'maturite': {
      const jours = await joursAMaturer(c.db, jourDeParis(c.maintenant), a.maxJours ?? MATURITE_JOURS_DEFAUT);
      return bilanEtCode(await lireEtEcrire(c, jours, a.maxJours), c.journal);
    }
    case 'detail': {
      const jours = (await c.db.select({ jour: ventesJours.jour }).from(ventesJours)
        .where(and(lte(ventesJours.jour, dernierJourHisto(c.maintenant)), isNotNull(ventesJours.calculeLe), isNull(ventesJours.detailLe))).orderBy(desc(ventesJours.jour))).map((l) => l.jour);
      return bilanEtCode(await lireEtEcrire(c, jours, a.maxJours), c.journal);
    }
  }
}

if (import.meta.main) {
  const lignes: string[] = [];
  executerHisto(process.argv.slice(2), process.env, { journal: (l) => { lignes.push(l); console.log(l); } }).then(
    (code) => {
      if (lignes.length > 0) ecrireResume(`## Historique des ventes\n\n${lignes.map((l) => `- ${l}`).join('\n')}\n`);
      process.exitCode = code;
    },
    (e: unknown) => {
      const notre = e instanceof Error && /^(variables manquantes|tables absentes|SAV_CLE_HACHAGE)/.test(e.message);
      const auth = e instanceof ErreurAuthShopify ? ' (accès Shopify refusé)' : '';
      console.error(`Erreur : ${notre ? (e as Error).message : erreurCourte(e)}${auth}`);
      process.exitCode = 1;
    },
  );
}

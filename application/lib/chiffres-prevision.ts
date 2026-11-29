// Prévision de « Mes chiffres » (lot V, §F.1 à §F.6 de la spécification). Module pur : jours lus (JourHisto) et jour de référence D en argument.
// Garde-fous : le rythme des 4 dernières semaines est la référence ; une autre méthode ne la remplace que si son erreur mesurée à rebours est plus
// petite d'au moins 10 % sur 6 tests au moins ; une composante non testable (nouveaux produits) reste à part ; jamais d'approximation (un jour
// manquant, un moment fort ou une devise mixte masque la prévision). Les jours postérieurs à D sont ignorés.
import { jourPlus, joursDe } from '../../store/ventes-calcul.ts';
import { moisPlus, plageDuMois } from './chiffres-ventes.ts';
import type { JourHisto, Plage } from './chiffres-ventes.ts';
import { MOMENTS, blackFriday, momentDuJour, occurrencesDe, prochaineOccurrence } from './chiffres-moments.ts';
import type { IdMoment, Occurrence } from './chiffres-moments.ts';

export { blackFriday };

// miroir de la sortie de serieClientele (lot P, §G.3 de la spécification)
export interface ClienteleMois { mois: string; acquises: number; sorties: number; reactivees: number; actives12: number }
// miroir de Lancements.courbe (lot P, §G.4 de la spécification)
export interface CourbeLancementEntree {
  nbProduits: number;
  parMois: { k: number; nbProduits: number; caMoyenCentimes: number; caQ1Centimes: number; caQ3Centimes: number }[]; // k = 1 à 12, k = 1 : les 30 premiers jours
}

// ---------- moments forts (§F.2) ----------

export interface MomentFort { nom: 'black_friday_cyber_monday'; de: string; a: string } // du Black Friday au Cyber Monday inclus

const momentDe = (annee: number): MomentFort => {
  const bf = blackFriday(annee);
  return { nom: 'black_friday_cyber_monday', de: bf, a: jourPlus(bf, 3) }; // Cyber Monday : le lundi qui suit
};
export function momentFortDans(plage: Plage): MomentFort | null {
  for (let a = Number(plage.de.slice(0, 4)) - 1; a <= Number(plage.a.slice(0, 4)); a++) {
    const m = momentDe(a);
    if (m.de <= plage.a && m.a >= plage.de) return m;
  }
  return null;
}

// ---------- lecture des jours ----------

const BASE_JOURS = 28;
type Index = Map<string, JourHisto>;
const indexer = (jours: readonly JourHisto[], dernierJour: string): Index => new Map(jours.filter((j) => j.jour <= dernierJour).map((j) => [j.jour, j]));
const moisDe = (jour: string): string => jour.slice(0, 7);
const finDe = (mois: string): string => plageDuMois(mois).a;
const ecartMois = (de: string, a: string): number => (Number(a.slice(0, 4)) - Number(de.slice(0, 4))) * 12 + Number(a.slice(5, 7)) - Number(de.slice(5, 7));
const dernierMoisClos = (d: string): string => (finDe(moisDe(d)) === d ? moisDe(d) : moisPlus(moisDe(d), -1));
const jourSerie = (j: string): number => Date.parse(`${j}T00:00:00Z`) / 86_400_000;

// Total d'une plage, ou null si un jour manque, est illisible ou si deux devises se mêlent.
function totalPlage(idx: Index, de: string, a: string): { total: number; commandes: number; caProduits: number | null } | null {
  let total = 0;
  let commandes = 0;
  let caProduits: number | null = 0;
  let devise: string | null = null;
  for (const jour of joursDe(de, a)) {
    const j = idx.get(jour);
    if (j === undefined || j.totalCentimes === null) return null;
    if (j.devise !== null) {
      if (devise !== null && j.devise !== devise) return null;
      devise = j.devise;
    }
    total += j.totalCentimes;
    commandes += j.commandes;
    caProduits = caProduits === null || j.caProduitsCentimes === null ? null : caProduits + j.caProduitsCentimes;
  }
  return { total, commandes, caProduits };
}
const totalMois = (idx: Index, mois: string): number | null => totalPlage(idx, `${mois}-01`, finDe(mois))?.total ?? null;

// ---------- méthodes (§F.3) ----------

export type IdMethode = 'rythme_28j' | 'an_dernier_tendance' | 'clientele' | 'saison' | 'moments_forts';
const METHODES: readonly IdMethode[] = ['rythme_28j', 'an_dernier_tendance', 'clientele', 'saison', 'moments_forts'];

// Rythme par jour de semaine des 4 dernières semaines : chaque jour à prévoir vaut la moyenne des 4 mêmes jours de semaine de [D − 27, D] ;
// pour le mois de D, plus le réalisé du 1er à D. Blocs k = 0 à 3 ([D − 7k − 6, D − 7k]) : les 4 projections dont la moyenne est la centrale.
function rythme(idx: Index, d: string, cible: string): { centrale: number; basse: number; haute: number } | null {
  const valeurs: number[] = [];
  for (let i = 0; i < BASE_JOURS; i++) {
    const j = idx.get(jourPlus(d, -i));
    if (j === undefined || j.totalCentimes === null) return null; // jamais remplacé par zéro
    valeurs.push(j.totalCentimes);
  }
  const moisD = moisDe(d);
  let realise = 0;
  let debut: string;
  if (cible === moisD) {
    const r = totalPlage(idx, `${moisD}-01`, d);
    if (r === null) return null;
    realise = r.total;
    debut = jourPlus(d, 1);
  } else if (cible > moisD) debut = `${cible}-01`;
  else return null;
  const projections = [0, 0, 0, 0];
  const sd = jourSerie(d);
  for (const j of debut <= finDe(cible) ? joursDe(debut, finDe(cible)) : []) {
    const decalage = (((sd - jourSerie(j)) % 7) + 7) % 7;
    for (let k = 0; k < 4; k++) projections[k]! += valeurs[7 * k + decalage]!;
  }
  const moyenne = projections.reduce((s, v) => s + v, 0) / 4;
  return { centrale: Math.round(realise + moyenne), basse: realise + Math.min(...projections), haute: realise + Math.max(...projections) };
}

function anDernierTendance(idx: Index, d: string, cible: string): number | null {
  const m = dernierMoisClos(d);
  if (cible <= m) return null;
  let recents = 0;
  let avant = 0;
  for (let i = 0; i < 3; i++) {
    const r = totalMois(idx, moisPlus(m, -i));
    const a = totalMois(idx, moisPlus(m, -i - 12));
    if (r === null || a === null) return null;
    recents += r;
    avant += a;
  }
  const base = totalMois(idx, moisPlus(cible, -12));
  if (base === null || avant <= 0) return null;
  return Math.round((base * recents) / avant);
}

function clienteleMethode(idx: Index, clientele: readonly ClienteleMois[], d: string, cible: string): number | null {
  const m = dernierMoisClos(d);
  const h = ecartMois(m, cible);
  if (h < 1) return null;
  const parMois = new Map(clientele.map((c) => [c.mois, c]));
  for (let i = 0; i < 6; i++) if (!parMois.has(moisPlus(m, -i))) return null; // 6 mois de série au moins
  const trois = [0, 1, 2].map((i) => parMois.get(moisPlus(m, -i))!);
  const actives12 = trois[0]!.actives12;
  if (actives12 <= 0) return null;
  const totaux = [0, 1, 2].map((i) => totalPlage(idx, `${moisPlus(m, -i)}-01`, finDe(moisPlus(m, -i))));
  if (totaux.some((t) => t === null)) return null;
  const ventes3 = totaux.reduce((s, t) => s + t!.total, 0);
  const commandes3 = totaux.reduce((s, t) => s + t!.commandes, 0);
  if (commandes3 <= 0) return null;
  const moy = (f: (c: ClienteleMois) => number) => trois.reduce((s, c) => s + f(c), 0) / 3;
  const actives = actives12 + h * moy((c) => c.acquises) - h * moy((c) => c.sorties);
  const frequence = commandes3 / 3 / actives12;
  const panier = ventes3 / commandes3;
  return Math.round(actives * frequence * panier);
}

// Série des mois clos complets, du premier mois lu jusqu'au dernier mois clos à D (sans regard sur l'avenir).
function serieClose(idx: Index, d: string): { mois: string; ventesCentimes: number | null }[] {
  const jours = [...idx.keys()].filter((j) => j <= d).sort();
  if (jours.length === 0) return [];
  const fin = dernierMoisClos(d);
  const serie: { mois: string; ventesCentimes: number | null }[] = [];
  for (let m = moisDe(jours[0]!); m <= fin; m = moisPlus(m, 1)) serie.push({ mois: m, ventesCentimes: totalMois(idx, m) });
  return serie;
}

function saisonMethode(idx: Index, d: string, cible: string): number | null {
  const r = rythme(idx, d, cible);
  if (r === null) return null;
  const s = indicesSaisonniers(serieClose(idx, d));
  if (!s.disponible) return null;
  const ic = s.indices[Number(cible.slice(5, 7)) - 1];
  const id = s.indices[Number(d.slice(5, 7)) - 1];
  if (ic == null || id == null || id.indice <= 0) return null;
  return Math.round((r.centrale * ic.indice) / id.indice);
}

// ---------- moments forts (Simon, 2026-11-30) ----------
// Formule : ventes d'un jour à venir = rythme ordinaire actuel du même jour de semaine × effet observé du moment fort de ce jour (1 hors moment fort).
// Le rythme ordinaire est celui des 28 derniers jours hors moment fort : il porte la progression de la boutique. L'effet est mesuré, année après année,
// sur les occurrences entièrement passées : ventes de l'occurrence / ventes qu'aurait données le rythme ordinaire autour d'elle (moyenne des 28 jours
// ordinaires d'avant et des 28 d'après quand ils sont lus, sinon ceux d'avant : une boutique qui grandit ne voit pas sa croissance comptée comme un effet).
// Rien d'approché : un jour ordinaire manquant, ou un moment fort jamais observé dans la période à prévoir, rend la méthode inapplicable.

const RECUL_ORDINAIRE_MAX = 84;
// Moyenne par jour de semaine (indice jourSerie % 7) des 28 derniers jours ordinaires jusqu'à `d` inclus (4 par jour de semaine).
function rythmeOrdinaire(idx: Index, d: string, sens: -1 | 1 = -1, borne: string | null = null): number[] | null {
  const sommes = [0, 0, 0, 0, 0, 0, 0];
  const comptes = [0, 0, 0, 0, 0, 0, 0];
  let pris = 0;
  for (let i = 0; i < RECUL_ORDINAIRE_MAX && pris < BASE_JOURS; i++) {
    const jour = jourPlus(d, sens * i);
    if (borne !== null && jour > borne) return null; // rien de postérieur au jour de référence
    if (momentDuJour(jour) !== null) continue;
    const j = idx.get(jour);
    if (j === undefined || j.totalCentimes === null) return null; // jamais remplacé par zéro
    const s = jourSerie(jour) % 7;
    if (comptes[s]! >= 4) continue;
    sommes[s]! += j.totalCentimes;
    comptes[s]! += 1;
    pris += 1;
  }
  return pris < BASE_JOURS ? null : sommes.map((s) => s / 4);
}

export interface MomentMesure { id: IdMoment; annee: number; de: string; a: string; ventesCentimes: number; ordinaireCentimes: number; effet: number }
// Occurrences entièrement passées à `d` et entièrement lues, de la plus ancienne à la plus récente.
function momentsMesures(idx: Index, d: string): MomentMesure[] {
  const lus = [...idx.keys()].sort();
  if (lus.length === 0) return [];
  const sortie: MomentMesure[] = [];
  for (let annee = Number(lus[0]!.slice(0, 4)); annee <= Number(d.slice(0, 4)); annee++) {
    for (const o of occurrencesDe(annee)) {
      if (o.a > d) continue;
      const jours = joursDe(o.de, o.a).filter((j) => momentDuJour(j)?.id === o.id); // les jours pris par un moment prioritaire ne comptent pas
      let ventes = 0;
      let lisible = true;
      for (const j of jours) {
        const x = idx.get(j);
        if (x === undefined || x.totalCentimes === null) { lisible = false; break; }
        ventes += x.totalCentimes;
      }
      const avant = lisible ? rythmeOrdinaire(idx, jourPlus(o.de, -1)) : null;
      if (avant === null) continue;
      // boutique en progression : le rythme d'avant sous-estime ce qu'aurait été la période ; dès que les 28 jours ordinaires d'après sont lus,
      // la référence est la moyenne de l'avant et de l'après (la tendance est retirée de l'effet)
      const apres = rythmeOrdinaire(idx, jourPlus(o.a, 1), 1, d);
      const base = apres === null ? avant : avant.map((v, i) => (v + apres[i]!) / 2);
      const ordinaire = jours.reduce((s, j) => s + base[jourSerie(j) % 7]!, 0);
      if (ordinaire <= 0) continue;
      sortie.push({ ...o, ventesCentimes: ventes, ordinaireCentimes: Math.round(ordinaire), effet: ventes / ordinaire });
    }
  }
  return sortie;
}
// Effet retenu d'un moment fort : moyenne des effets observés ; null s'il n'a jamais été observé.
function effetsRetenus(mesures: readonly MomentMesure[]): Map<IdMoment, number> {
  const m = new Map<IdMoment, number>();
  for (const id of MOMENTS) {
    const e = mesures.filter((x) => x.id === id).map((x) => x.effet);
    if (e.length > 0) m.set(id, e.reduce((s, x) => s + x, 0) / e.length);
  }
  return m;
}

// Occurrence en cours à `d` : dès 3 jours lus, son propre effet (ventes de ses jours passés / rythme ordinaire d'avant elle) remplace celui des années
// passées pour ses jours restants : ce que la boutique fait cette année compte plus que ce qu'elle a fait les autres années.
export const JOURS_EFFET_EN_COURS = 3;
function effetEnCours(idx: Index, d: string, o: Occurrence): number | null {
  const passes = joursDe(o.de, o.a).filter((j) => j <= d && momentDuJour(j)?.id === o.id);
  if (passes.length < JOURS_EFFET_EN_COURS) return null;
  const base = rythmeOrdinaire(idx, jourPlus(o.de, -1));
  if (base === null) return null;
  let ventes = 0;
  for (const j of passes) {
    const x = idx.get(j);
    if (x === undefined || x.totalCentimes === null) return null;
    ventes += x.totalCentimes;
  }
  const ordinaire = passes.reduce((s, j) => s + base[jourSerie(j) % 7]!, 0);
  return ordinaire > 0 ? ventes / ordinaire : null;
}

function momentsForts(idx: Index, d: string, cible: string): number | null {
  const base = rythmeOrdinaire(idx, d);
  if (base === null) return null;
  const effets = effetsRetenus(momentsMesures(idx, d));
  const moisD = moisDe(d);
  let total = 0;
  let debut: string;
  if (cible === moisD) {
    const r = totalPlage(idx, `${moisD}-01`, d);
    if (r === null) return null;
    total = r.total;
    debut = jourPlus(d, 1);
  } else if (cible > moisD) debut = `${cible}-01`;
  else return null;
  for (const j of debut <= finDe(cible) ? joursDe(debut, finDe(cible)) : []) {
    const o = momentDuJour(j);
    const effet = o === null ? 1 : (o.de <= d ? effetEnCours(idx, d, o) : null) ?? effets.get(o.id);
    if (effet === undefined) return null; // moment fort jamais observé : aucun chiffre inventé
    total += base[jourSerie(j) % 7]! * effet;
  }
  return Math.round(total);
}

function prevoirIndex(id: IdMethode, idx: Index, clientele: readonly ClienteleMois[], d: string, cible: string): number | null {
  switch (id) {
    case 'rythme_28j': return rythme(idx, d, cible)?.centrale ?? null;
    case 'an_dernier_tendance': return anDernierTendance(idx, d, cible);
    case 'clientele': return clienteleMethode(idx, clientele, d, cible);
    case 'moments_forts': return momentsForts(idx, d, cible);
    default: return saisonMethode(idx, d, cible);
  }
}

// Total prévu du mois `cible` vu depuis le jour `dernierJour`, par une méthode ; null si elle est inapplicable.
export function prevoirMethode(id: IdMethode, jours: readonly JourHisto[], clientele: readonly ClienteleMois[], dernierJour: string, cible: string): number | null {
  return prevoirIndex(id, indexer(jours, dernierJour), clientele, dernierJour, cible);
}

// ---------- saisonnalité (§F.4) ----------

export interface Saisonnalite {
  disponible: boolean; raison: 'moins_de_24_mois' | 'trop_peu_de_mois_observes' | null;
  indices: ({ indice: number; observations: number } | null)[]; // 12 entrées, janvier à décembre
}
export const MOIS_SAISON_MIN = 24;
export const INDICES_MIN = 8;

// indice(m) = moyenne sur les années de CA(m) / racine(CA(m − 1) × CA(m + 1)) ; deux observations au moins par mois ; disponible avec 8 indices.
export function indicesSaisonniers(serie: readonly { mois: string; ventesCentimes: number | null }[]): Saisonnalite {
  const v = new Map(serie.filter((x) => x.ventesCentimes !== null && x.ventesCentimes > 0).map((x) => [x.mois, x.ventesCentimes!]));
  const rapports: number[][] = Array.from({ length: 12 }, () => []);
  for (const [mois, ca] of v) {
    const avant = v.get(moisPlus(mois, -1));
    const apres = v.get(moisPlus(mois, 1));
    if (avant === undefined || apres === undefined) continue;
    rapports[Number(mois.slice(5, 7)) - 1]!.push(ca / Math.sqrt(avant * apres));
  }
  const indices = rapports.map((r) => (r.length >= 2 ? { indice: r.reduce((s, x) => s + x, 0) / r.length, observations: r.length } : null));
  const couverts = serie.filter((x) => x.ventesCentimes !== null).length;
  const raison = couverts < MOIS_SAISON_MIN ? 'moins_de_24_mois' : indices.filter((i) => i !== null).length < INDICES_MIN ? 'trop_peu_de_mois_observes' : null;
  return { disponible: raison === null, raison, indices };
}

// ---------- mesure à rebours (§F.5) ----------

export interface ErreurMesuree { moyenne: number; e80: number; pire: number; biais: number; tests: number; exclusMomentFort: number } // erreurs relatives absolues ; biais signé moyen
export interface ResultatMethode { id: IdMethode; horizon: 0 | 1 | 2 | 3; applicable: boolean; erreur: ErreurMesuree | null } // horizon 0 : fin du mois en cours, mesurée au 15
export const MIN_TESTS = 6;
export const GAIN_EXIGE = 0.9; // une méthode remplace la référence si son erreur moyenne est ≤ 90 % de celle de la référence
const HORIZONS = [0, 1, 2, 3] as const;

// Erreurs signées (prévu − réel) / réel : moyenne et pire des valeurs absolues, 80e centile au rang le plus proche, biais signé ; null sous 6 tests.
export function resumerErreurs(signees: readonly number[], exclusMomentFort: number): ErreurMesuree | null {
  const n = signees.length;
  if (n < MIN_TESTS) return null;
  const abs = signees.map(Math.abs).sort((a, b) => a - b);
  return {
    moyenne: abs.reduce((s, x) => s + x, 0) / n,
    e80: abs[Math.ceil(0.8 * n) - 1]!,
    pire: abs[n - 1]!,
    biais: signees.reduce((s, x) => s + x, 0) / n,
    tests: n,
    exclusMomentFort,
  };
}

interface Essai { mois: string; prevu: number; reel: number }
// Origines d'un horizon : horizon 0, le 14 de chaque mois clos (prévision du mois) ; horizons 1 à 3, le dernier jour du mois clos M (prévision de M + h).
function essais(id: IdMethode, h: 0 | 1 | 2 | 3, idx: Index, clientele: readonly ClienteleMois[], dernierJour: string): { essais: Essai[]; exclus: number } {
  const lus = [...idx.keys()].sort();
  const sortie: Essai[] = [];
  let exclus = 0;
  if (lus.length === 0) return { essais: sortie, exclus };
  for (let cible = moisDe(lus[0]!); cible <= dernierMoisClos(dernierJour); cible = moisPlus(cible, 1)) {
    const reel = totalMois(idx, cible);
    if (reel === null || reel <= 0) continue;
    const origine = h === 0 ? `${cible}-14` : finDe(moisPlus(cible, -h));
    // §F.5 à la lettre : le bloc de 28 jours OU le mois cible croise un moment fort (les mois intermédiaires n'excluent pas ; §F.6 masque, lui, toute la fenêtre)
    // la méthode des moments forts est faite pour ces origines : elle n'en est pas exclue
    if (id !== 'moments_forts' && (momentFortDans({ de: jourPlus(origine, 1 - BASE_JOURS), a: origine }) !== null || momentFortDans({ de: `${cible}-01`, a: finDe(cible) }) !== null)) { exclus += 1; continue; }
    // un jour de la base manque : origine exclue, sans être comptée (§F.5) ; chaque méthode le refuse aussi d'elle-même, la règle reste écrite ici
    if (totalPlage(idx, jourPlus(origine, 1 - BASE_JOURS), origine) === null) continue;
    const vue = new Map([...idx].filter(([j]) => j <= origine)); // rien de postérieur à l'origine
    const prevu = prevoirIndex(id, vue, clientele.filter((c) => c.mois <= moisDe(origine)), origine, cible);
    if (prevu === null) continue;
    sortie.push({ mois: cible, prevu, reel });
  }
  return { essais: sortie, exclus };
}

function cibleDe(h: 0 | 1 | 2 | 3, dernierJour: string): string {
  return moisPlus(moisDe(dernierJour), h);
}

export function mesurerAReculons(jours: readonly JourHisto[], clientele: readonly ClienteleMois[], dernierJour: string): ResultatMethode[] {
  const idx = indexer(jours, dernierJour);
  const sortie: ResultatMethode[] = [];
  for (const id of METHODES) {
    for (const h of HORIZONS) {
      const { essais: e, exclus } = essais(id, h, idx, clientele, dernierJour);
      const applicable = prevoirIndex(id, idx, clientele, dernierJour, cibleDe(h, dernierJour)) !== null;
      sortie.push({ id, horizon: h, applicable, erreur: resumerErreurs(e.map((x) => (x.prevu - x.reel) / x.reel), exclus) });
    }
  }
  return sortie;
}

export function choisirMethode(resultats: readonly ResultatMethode[], horizon: 0 | 1 | 2 | 3): IdMethode {
  const ref = resultats.find((r) => r.id === 'rythme_28j' && r.horizon === horizon);
  if (ref?.erreur == null || ref.erreur.tests < MIN_TESTS || ref.erreur.moyenne <= 0) return 'rythme_28j';
  let choisie: ResultatMethode | null = null;
  for (const r of resultats) {
    if (r.id === 'rythme_28j' || r.horizon !== horizon || !r.applicable || r.erreur === null || r.erreur.tests < MIN_TESTS) continue;
    if (r.erreur.moyenne > GAIN_EXIGE * ref.erreur.moyenne) continue;
    if (choisie === null || r.erreur.moyenne < choisie.erreur!.moyenne) choisie = r;
  }
  return choisie?.id ?? 'rythme_28j';
}

// ---------- sorties (§F.6) ----------

export type MotifMasque = 'jour_manquant' | 'historique_court' | 'mois_termine' | 'moment_fort' | 'devise_mixte';
export interface PrevisionMois {
  mois: string; etat: 'ok' | 'masquee'; motif: MotifMasque | null; momentFort: MomentFort | null; methode: IdMethode;
  realiseCentimes: number | null; joursRestants: number;
  basseCentimes: number | null; centraleCentimes: number | null; hauteCentimes: number | null; // fourchette des 4 blocs (référence) ou centrale ± e80 (moments forts)
  reperAnDernierCentimes: number | null; // total du même mois l'an dernier
  erreur: ErreurMesuree | null; // horizon 0 de la méthode affichée
}
export interface PrevisionHorizon {
  h: 1 | 2 | 3; mois: string; etat: 'ok' | 'masquee'; motif: MotifMasque | null; momentFort: MomentFort | null;
  methode: IdMethode; methodeMesuree: boolean;
  prudentCentimes: number | null; centralCentimes: number | null; optimisteCentimes: number | null; // central ± e80 si 6 tests, sinon null pour prudent et optimiste
  erreur: ErreurMesuree | null; reperAnDernierCentimes: number | null;
}
export interface SuiviErreur { mois: string; methode: IdMethode; prevuCentimes: number; reelCentimes: number; erreurRelative: number } // prévu au 15, contre réel
export interface ApportLancements { h: 1 | 2 | 3; centralCentimes: number; basseCentimes: number; hauteCentimes: number; mesure: false }
// Un moment fort vu de D : ses occurrences mesurées, l'effet retenu, la prochaine occurrence et ce qu'elle donnerait (ventes attendues, dont le gain sur le rythme ordinaire).
export interface MomentVue {
  id: IdMoment; mesures: MomentMesure[]; effet: number | null; effetEnCours: number | null; progression: number | null; // ventes de la dernière occurrence / celles de la précédente − 1
  prochaine: Occurrence; enCours: boolean; attenduCentimes: number | null; ordinaireCentimes: number | null;
}
export interface SortiePrevision {
  finDeMois: PrevisionMois | null; mois: PrevisionHorizon[]; methodes: ResultatMethode[]; moments: MomentVue[];
  saisonnalite: Saisonnalite; suivi: SuiviErreur[]; lancements: ApportLancements[] | null;
}
export const LANCEMENTS_PRODUITS_MIN = 5;
export const JOURS_RAPPORT_TTC = 90;

// Motif de masquage d'une prévision faite à D pour le mois `cible` (dans l'ordre : historique court, jour manquant, devise mixte, moment fort).
function masque(idx: Index, d: string, cible: string, premierJour: string | null): { motif: MotifMasque; momentFort: MomentFort | null } | null {
  const debutBase = jourPlus(d, 1 - BASE_JOURS);
  if (premierJour === null || premierJour > debutBase) return { motif: 'historique_court', momentFort: null };
  const debut = cible === moisDe(d) && `${cible}-01` < debutBase ? `${cible}-01` : debutBase;
  let devise: string | null = null;
  let mixte = false;
  for (const jour of joursDe(debut, d)) {
    const j = idx.get(jour);
    if (j === undefined || j.totalCentimes === null) return { motif: 'jour_manquant', momentFort: null };
    if (j.devise !== null) {
      if (devise !== null && j.devise !== devise) mixte = true;
      devise = j.devise;
    }
  }
  if (mixte) return { motif: 'devise_mixte', momentFort: null };
  const mf = momentFortDans({ de: debutBase, a: finDe(cible) });
  if (mf !== null) return { motif: 'moment_fort', momentFort: mf };
  return null;
}

function apportLancements(idx: Index, d: string, courbe: CourbeLancementEntree | null, prevus: readonly number[]): ApportLancements[] | null {
  if (courbe === null || courbe.nbProduits < LANCEMENTS_PRODUITS_MIN) return null;
  const t = totalPlage(idx, jourPlus(d, 1 - JOURS_RAPPORT_TTC), d);
  if (t === null || t.caProduits === null || t.caProduits <= 0) return null;
  const rapport = t.total / t.caProduits; // TTC par euro de CA produits, sur les 90 derniers jours
  const parK = new Map(courbe.parMois.map((p) => [p.k, p]));
  const sortie: ApportLancements[] = [];
  for (const h of [1, 2, 3] as const) {
    let central = 0;
    let basse = 0;
    let haute = 0;
    for (let j = 1; j <= h; j++) {
      const x = prevus[j - 1] ?? 0;
      const c = parK.get(h - j + 1);
      if (c === undefined) return null;
      central += x * c.caMoyenCentimes;
      basse += x * c.caQ1Centimes;
      haute += x * c.caQ3Centimes;
    }
    sortie.push({ h, centralCentimes: Math.round(central * rapport), basseCentimes: Math.round(basse * rapport), hauteCentimes: Math.round(haute * rapport), mesure: false });
  }
  return sortie;
}

function vuesDesMoments(idx: Index, d: string): MomentVue[] {
  const mesures = momentsMesures(idx, d);
  const effets = effetsRetenus(mesures);
  const base = rythmeOrdinaire(idx, d);
  return MOMENTS.map((id) => {
    const siennes = mesures.filter((x) => x.id === id);
    const [avant, derniere] = [siennes.at(-2), siennes.at(-1)];
    const prochaine = prochaineOccurrence(id, d);
    const jours = joursDe(prochaine.de, prochaine.a).filter((j) => momentDuJour(j)?.id === id);
    const enCours = prochaine.de <= d ? effetEnCours(idx, d, prochaine) : null;
    const effet = enCours ?? effets.get(id) ?? null;
    const passes = jours.filter((j) => j <= d);
    const realise = passes.length === 0 ? 0 : totalPlage(idx, passes[0]!, passes.at(-1)!)?.total ?? null;
    const ordinaire = base === null ? null : jours.reduce((s, j) => s + base[jourSerie(j) % 7]!, 0);
    const attendu = base === null || effet === null || realise === null ? null : realise + jours.filter((j) => j > d).reduce((s, j) => s + base[jourSerie(j) % 7]! * effet, 0);
    return {
      id, mesures: siennes, effet: effets.get(id) ?? null, effetEnCours: enCours, prochaine, enCours: prochaine.de <= d,
      progression: avant && derniere && derniere.annee === avant.annee + 1 && avant.ventesCentimes > 0 ? derniere.ventesCentimes / avant.ventesCentimes - 1 : null,
      attenduCentimes: attendu === null ? null : Math.round(attendu), ordinaireCentimes: ordinaire === null ? null : Math.round(ordinaire),
    };
  });
}

export function prevoir(entree: { jours: readonly JourHisto[]; clientele: readonly ClienteleMois[]; courbe: CourbeLancementEntree | null; lancementsPrevus: readonly number[]; dernierJour: string }): SortiePrevision {
  const d = entree.dernierJour;
  const idx = indexer(entree.jours, d);
  const lus = [...idx.keys()].sort();
  const premierJour = lus[0] ?? null;
  const methodes = mesurerAReculons(entree.jours, entree.clientele, d);
  const erreurDe = (id: IdMethode, h: 0 | 1 | 2 | 3) => methodes.find((r) => r.id === id && r.horizon === h)?.erreur ?? null;
  const moisD = moisDe(d);

  let finDeMois: PrevisionMois | null = null;
  if (premierJour !== null) {
    const realise = totalPlage(idx, `${moisD}-01`, d)?.total ?? null;
    const base: PrevisionMois = {
      mois: moisD, etat: 'masquee', motif: null, momentFort: null, methode: 'rythme_28j', realiseCentimes: realise, joursRestants: joursDe(d, finDe(moisD)).length - 1,
      basseCentimes: null, centraleCentimes: null, hauteCentimes: null, reperAnDernierCentimes: totalMois(idx, moisPlus(moisD, -12)), erreur: erreurDe('rythme_28j', 0),
    };
    const m = finDe(moisD) === d ? { motif: 'mois_termine' as const, momentFort: null } : masque(idx, d, moisD, premierJour);
    const r = m === null ? rythme(idx, d, moisD) : null;
    const mf = m?.motif === 'moment_fort' ? momentsForts(idx, d, moisD) : null;
    if (mf !== null) {
      const e = erreurDe('moments_forts', 0);
      // la borne basse ne descend jamais sous le réalisé du mois
      finDeMois = { ...base, etat: 'ok', methode: 'moments_forts', momentFort: m!.momentFort, centraleCentimes: mf, erreur: e, basseCentimes: e === null ? null : Math.max(realise ?? 0, Math.round(mf * (1 - e.e80))), hauteCentimes: e === null ? null : Math.round(mf * (1 + e.e80)) };
    } else if (m !== null) finDeMois = { ...base, motif: m.motif, momentFort: m.momentFort };
    else if (r === null) finDeMois = { ...base, motif: 'jour_manquant' };
    else finDeMois = { ...base, etat: 'ok', basseCentimes: r.basse, centraleCentimes: r.centrale, hauteCentimes: r.haute };
  }

  const mois: PrevisionHorizon[] = ([1, 2, 3] as const).map((h) => {
    const cible = moisPlus(moisD, h);
    let methode = choisirMethode(methodes, h);
    const reper = totalMois(idx, moisPlus(cible, -12));
    let m = masque(idx, d, cible, premierJour);
    let central = m === null ? prevoirIndex(methode, idx, entree.clientele, d, cible) : null;
    if (m?.motif === 'moment_fort') { // un moment fort dans la fenêtre : seule la méthode qui le mesure peut répondre
      const mf = momentsForts(idx, d, cible);
      if (mf !== null) { methode = 'moments_forts'; central = mf; m = null; }
    }
    if (m === null && central === null && methode !== 'rythme_28j') {
      methode = 'rythme_28j';
      central = prevoirIndex(methode, idx, entree.clientele, d, cible);
    }
    const erreur = erreurDe(methode, h);
    const etat = central === null ? 'masquee' : 'ok';
    return {
      h, mois: cible, etat, motif: m?.motif ?? (central === null ? 'jour_manquant' : null), momentFort: m?.momentFort ?? null,
      methode, methodeMesuree: erreur !== null,
      prudentCentimes: central !== null && erreur !== null ? Math.round(central * (1 - erreur.e80)) : null,
      centralCentimes: central,
      optimisteCentimes: central !== null && erreur !== null ? Math.round(central * (1 + erreur.e80)) : null,
      erreur, reperAnDernierCentimes: reper,
    };
  });

  const suivi: SuiviErreur[] = essais('rythme_28j', 0, idx, entree.clientele, d).essais.map((e) => ({
    mois: e.mois, methode: 'rythme_28j', prevuCentimes: e.prevu, reelCentimes: e.reel, erreurRelative: (e.prevu - e.reel) / e.reel,
  }));

  return {
    finDeMois, mois, methodes, moments: vuesDesMoments(idx, d),
    saisonnalite: indicesSaisonniers(serieClose(idx, d)),
    suivi,
    lancements: apportLancements(idx, d, entree.courbe, entree.lancementsPrevus), // à part, jamais ajouté au chiffre principal
  };
}

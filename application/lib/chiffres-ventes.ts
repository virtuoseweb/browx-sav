// Agrégation, comparaison et séries des ventes de « Mes chiffres » (lot V, §E.4 et §E.5 de la spécification). Module pur : il reçoit des jours lus
// (JourHisto) et des plages déjà résolues par chiffres-periodes.ts. Un jour sans ligne vaut « manquant », jamais zéro ; une plage incomplète n'a aucune mesure.
import { jourDeParis, jourPlus, joursDe } from '../../store/ventes-calcul.ts';

// miroir de store/ventes.ts, §D.9 de la spécification
export interface JourHisto {
  jour: string; commandes: number; annulees: number;
  totalCentimes: number | null; devise: string | null; rembourseCentimes: number | null;
  remisesCentimes: number | null; portCentimes: number | null; taxeCentimes: number | null;
  caProduitsCentimes: number | null; coutCentimes: number | null; caSansCoutCentimes: number | null;
  detail: boolean;                // detail_le non nul : niveau commande et ligne écrit
  aRefaire: boolean; calculeLe: Date;
}

export interface Plage { de: string; a: string }

export interface AgregatPlage {
  plage: Plage; nbJours: number; joursLus: number; premierJourManquant: string | null; // premier jour absent, illisible ou de devise différente
  etat: 'ok' | 'incomplet' | 'absent'; // ok : tous les jours existent, sont calculés, ont un total non nul
  provisoire: boolean; // un jour a été calculé moins de 90 jours après sa date (date de Paris de calculeLe < jour + 90)
  devise: string | null;
  commandes: number | null; annulees: number | null;
  ventesCentimes: number | null; panierCentimes: number | null; ventesParJourCentimes: number | null;
  rembourseCentimes: number | null; partRemboursee: number | null; // rembourse / ventes
  remisesCentimes: number | null; partRemise: number | null; // remises / (ventes + remises) ; null si un jour a remises nul
  portCentimes: number | null; taxeCentimes: number | null;
  caProduitsCentimes: number | null; coutCentimes: number | null; caSansCoutCentimes: number | null;
  couvertureCout: number | null; // 1 − caSansCout / caProduits
  margeCentimes: number | null; tauxMarge: number | null; // seulement si caProduits, coût et CA sans coût sont lus sur chaque jour (colonnes écrites même sans détail par commande, VENTES_DETAIL) et couvertureCout ≥ SEUIL_COUVERTURE_COUT
}

export const SEUIL_COUVERTURE_COUT = 0.95;
export const JOURS_PROVISOIRE = 90;

const somme = (jours: readonly JourHisto[], f: (j: JourHisto) => number | null): number | null => {
  let s = 0;
  for (const j of jours) {
    const v = f(j);
    if (v === null) return null;
    s += v;
  }
  return s;
};
const part = (n: number | null, d: number | null): number | null => (n === null || d === null || d === 0 ? null : n / d);

// Devise commune des jours qui ont des commandes ; undefined si deux devises se mêlent (un jour sans commande n'a pas de devise et ne compte pas).
function deviseCommune(jours: readonly JourHisto[]): string | null | undefined {
  let devise: string | null = null;
  for (const j of jours) {
    if (j.commandes === 0 && j.devise === null) continue;
    if (j.devise === null || (devise !== null && j.devise !== devise)) return undefined;
    devise = j.devise;
  }
  return devise;
}

// Premier jour qui empêche la plage d'être lisible : absent, au total illisible (null) ou de devise différente (même règle que deviseCommune) ; null si aucun.
// C'est le contenu de `premierJourManquant` : la vague 2 sait ainsi de quel jour parler, sans lire « 3 jours lus sur 3, incomplet ».
function premierJourEnCause(attendus: readonly string[], parJour: ReadonlyMap<string, JourHisto>): string | null {
  let devise: string | null = null;
  for (const jour of attendus) {
    const j = parJour.get(jour);
    if (j === undefined || j.totalCentimes === null) return jour;
    if (j.commandes === 0 && j.devise === null) continue;
    if (j.devise === null || (devise !== null && j.devise !== devise)) return jour;
    devise = j.devise;
  }
  return null;
}

export function agregerPlage(jours: readonly JourHisto[], plage: Plage, maintenant: Date): AgregatPlage {
  void maintenant; // signature du contrat : le caractère provisoire se lit sur calculeLe de chaque jour, pas sur l'horloge
  const attendus = joursDe(plage.de, plage.a);
  const parJour = new Map(jours.filter((j) => j.jour >= plage.de && j.jour <= plage.a).map((j) => [j.jour, j]));
  const lus = attendus.map((j) => parJour.get(j)).filter((j): j is JourHisto => j !== undefined);
  const premierJourManquant = premierJourEnCause(attendus, parJour);
  const provisoire = lus.some((j) => jourDeParis(j.calculeLe) < jourPlus(j.jour, JOURS_PROVISOIRE));
  const devise = deviseCommune(lus);
  const ok = lus.length === attendus.length && lus.length > 0 && lus.every((j) => j.totalCentimes !== null) && devise !== undefined;
  const etat: AgregatPlage['etat'] = lus.length === 0 ? 'absent' : ok ? 'ok' : 'incomplet';
  const vide: AgregatPlage = {
    plage, nbJours: attendus.length, joursLus: lus.length, premierJourManquant, etat, provisoire, devise: null,
    commandes: null, annulees: null, ventesCentimes: null, panierCentimes: null, ventesParJourCentimes: null,
    rembourseCentimes: null, partRemboursee: null, remisesCentimes: null, partRemise: null, portCentimes: null, taxeCentimes: null,
    caProduitsCentimes: null, coutCentimes: null, caSansCoutCentimes: null, couvertureCout: null, margeCentimes: null, tauxMarge: null,
  };
  if (etat !== 'ok') return vide;

  const commandes = somme(lus, (j) => j.commandes)!;
  const ventes = somme(lus, (j) => j.totalCentimes)!;
  const rembourse = somme(lus, (j) => j.rembourseCentimes);
  const remises = somme(lus, (j) => j.remisesCentimes);
  const caProduits = somme(lus, (j) => j.caProduitsCentimes);
  const cout = somme(lus, (j) => j.coutCentimes);
  const caSansCout = somme(lus, (j) => j.caSansCoutCentimes);
  const couvertureCout = caProduits === null || caSansCout === null || caProduits === 0 ? null : 1 - caSansCout / caProduits;
  const margeLisible = caProduits !== null && cout !== null && caSansCout !== null && couvertureCout !== null && couvertureCout >= SEUIL_COUVERTURE_COUT;
  const marge = margeLisible ? caProduits - caSansCout - cout : null;
  return {
    ...vide,
    devise: devise ?? null,
    commandes, annulees: somme(lus, (j) => j.annulees),
    ventesCentimes: ventes, panierCentimes: commandes > 0 ? Math.round(ventes / commandes) : null, ventesParJourCentimes: Math.round(ventes / attendus.length),
    rembourseCentimes: rembourse, partRemboursee: part(rembourse, ventes),
    remisesCentimes: remises, partRemise: remises === null ? null : part(remises, ventes + remises),
    portCentimes: somme(lus, (j) => j.portCentimes), taxeCentimes: somme(lus, (j) => j.taxeCentimes),
    caProduitsCentimes: caProduits, coutCentimes: cout, caSansCoutCentimes: caSansCout, couvertureCout,
    margeCentimes: marge, tauxMarge: marge === null ? null : part(marge, caProduits! - caSansCout!),
  };
}

// ---------- comparaison ----------

export interface EcartMesure {
  courante: number | null; reference: number | null; absolu: number | null; relatif: number | null;
  etat: 'ok' | 'reference_zero' | 'reference_incomplete' | 'reference_absente' | 'courante_incomplete' | 'devises_differentes';
}
export interface Comparaison {
  ventes: EcartMesure; commandes: EcartMesure; panier: EcartMesure; marge: EcartMesure;
  partRemisePoints: number | null; partRembourseePoints: number | null; tauxMargePoints: number | null; // différence en points (0,02 = 2 points)
  longueursDifferentes: boolean;
}

function ecart(c: AgregatPlage, r: AgregatPlage | null, f: (a: AgregatPlage) => number | null): EcartMesure {
  const vc = c.etat === 'ok' ? f(c) : null;
  const vr = r !== null && r.etat === 'ok' ? f(r) : null;
  const sans = (etat: EcartMesure['etat']): EcartMesure => ({ courante: vc, reference: vr, absolu: null, relatif: null, etat });
  if (c.etat !== 'ok') return sans('courante_incomplete');
  if (r === null || r.etat === 'absent') return sans('reference_absente');
  if (r.etat !== 'ok') return sans('reference_incomplete');
  if (c.devise !== null && r.devise !== null && c.devise !== r.devise) return sans('devises_differentes');
  if (vc === null) return sans('courante_incomplete');
  if (vr === null) return sans('reference_incomplete');
  const absolu = vc - vr;
  if (vr === 0) return { courante: vc, reference: vr, absolu, relatif: null, etat: 'reference_zero' };
  return { courante: vc, reference: vr, absolu, relatif: absolu / vr, etat: 'ok' };
}

function points(c: AgregatPlage, r: AgregatPlage | null, f: (a: AgregatPlage) => number | null): number | null {
  if (c.etat !== 'ok' || r === null || r.etat !== 'ok') return null;
  const a = f(c);
  const b = f(r);
  return a === null || b === null ? null : a - b;
}

export function comparerPlages(c: AgregatPlage, r: AgregatPlage | null): Comparaison {
  return {
    ventes: ecart(c, r, (a) => a.ventesCentimes),
    commandes: ecart(c, r, (a) => a.commandes),
    panier: ecart(c, r, (a) => a.panierCentimes),
    marge: ecart(c, r, (a) => a.margeCentimes),
    partRemisePoints: points(c, r, (a) => a.partRemise),
    partRembourseePoints: points(c, r, (a) => a.partRemboursee),
    tauxMargePoints: points(c, r, (a) => a.tauxMarge),
    longueursDifferentes: r !== null && r.nbJours !== c.nbJours,
  };
}

// ---------- décomposition : ΔCA = (Nc − Nr) × pr + (pc − pr) × Nc ----------

export interface Decomposition { ecartCentimes: number; effetCommandesCentimes: number; effetPanierCentimes: number; commandesCourantes: number; commandesReference: number }

export function decomposerEcart(c: AgregatPlage, r: AgregatPlage | null): Decomposition | null {
  if (r === null || c.etat !== 'ok' || r.etat !== 'ok') return null;
  if (c.devise !== null && r.devise !== null && c.devise !== r.devise) return null;
  const nc = c.commandes!;
  const nr = r.commandes!;
  const vc = c.ventesCentimes!;
  const vr = r.ventesCentimes!;
  if (nr <= 0) return null;
  const ecartCentimes = vc - vr;
  const effetCommandesCentimes = Math.round(((nc - nr) * vr) / nr);
  return { ecartCentimes, effetCommandesCentimes, effetPanierCentimes: ecartCentimes - effetCommandesCentimes, commandesCourantes: nc, commandesReference: nr };
}

// ---------- séries (§E.5) ----------

export type StatutMois = 'complet' | 'en_cours' | 'incomplet' | 'absent' | 'futur';
export interface MoisSerie {
  mois: string; // 'AAAA-MM'
  statut: StatutMois; provisoire: boolean;
  ventesCentimes: number | null; commandes: number | null; panierCentimes: number | null; margeCentimes: number | null;
  joursLus: number; nbJours: number;
}

const deux = (n: number): string => String(n).padStart(2, '0');
export function plageDuMois(mois: string): Plage {
  const a = Number(mois.slice(0, 4));
  const m = Number(mois.slice(5, 7));
  return { de: `${mois}-01`, a: `${mois}-${deux(new Date(Date.UTC(a, m, 0)).getUTCDate())}` };
}
export function moisPlus(mois: string, n: number): string {
  const t = Number(mois.slice(0, 4)) * 12 + Number(mois.slice(5, 7)) - 1 + n;
  return `${Math.floor(t / 12)}-${deux((t % 12) + 1)}`;
}

// Un mois civil lu sur ses jours : complet (toute la plage ok), en cours (contient D, réalisé jusqu'à D), incomplet, absent, futur.
export function moisLu(jours: readonly JourHisto[], mois: string, maintenant: Date, dernierJour: string): MoisSerie {
  const p = plageDuMois(mois);
  if (p.de > dernierJour) return { mois, statut: 'futur', provisoire: false, ventesCentimes: null, commandes: null, panierCentimes: null, margeCentimes: null, joursLus: 0, nbJours: joursDe(p.de, p.a).length };
  const enCours = dernierJour < p.a;
  const a = agregerPlage(jours, enCours ? { de: p.de, a: dernierJour } : p, maintenant);
  const statut: StatutMois = a.etat === 'absent' ? 'absent' : a.etat === 'incomplet' ? 'incomplet' : enCours ? 'en_cours' : 'complet';
  return {
    mois, statut, provisoire: a.provisoire,
    ventesCentimes: a.ventesCentimes, commandes: a.commandes, panierCentimes: a.panierCentimes, margeCentimes: a.margeCentimes,
    joursLus: a.joursLus, nbJours: a.nbJours,
  };
}

export function serieMensuelle(jours: readonly JourHisto[], annee: number, maintenant: Date, dernierJour: string): MoisSerie[] {
  return Array.from({ length: 12 }, (_, i) => moisLu(jours, `${annee}-${deux(i + 1)}`, maintenant, dernierJour));
}

export function cumulAnnuel(serie: readonly MoisSerie[], mesure: 'ventes' | 'commandes' | 'marge'): (number | null)[] {
  const valeur = (m: MoisSerie): number | null => (mesure === 'ventes' ? m.ventesCentimes : mesure === 'commandes' ? m.commandes : m.margeCentimes);
  let cumul: number | null = 0;
  return serie.map((m) => {
    if (cumul === null || (m.statut !== 'complet' && m.statut !== 'en_cours') || valeur(m) === null) cumul = null;
    else cumul += valeur(m)!;
    return cumul;
  });
}

export interface PointJour { jour: string; ventesCentimes: number | null; commandes: number | null }
export function serieJournaliere(jours: readonly JourHisto[], plage: Plage): PointJour[] {
  const parJour = new Map(jours.map((j) => [j.jour, j]));
  return joursDe(plage.de, plage.a).map((jour) => {
    const j = parJour.get(jour);
    return { jour, ventesCentimes: j?.totalCentimes ?? null, commandes: j === undefined ? null : j.commandes };
  });
}

// Ventes des 12 mois civils clos les plus récents contre les 12 d'avant, moins 1 ; null si l'un des 24 mois n'est pas complet, si deux devises se mêlent ou si les 12 mois d'avant sont à 0.
export function croissance12Mois(jours: readonly JourHisto[], dernierJour: string): number | null {
  const moisD = dernierJour.slice(0, 7);
  const dernierClos = plageDuMois(moisD).a === dernierJour ? moisD : moisPlus(moisD, -1);
  const maintenant = new Date(`${dernierJour}T12:00:00Z`);
  const totaux: number[] = [];
  let devise: string | null = null;
  for (let i = 0; i < 24; i++) {
    const p = plageDuMois(moisPlus(dernierClos, -i));
    const a = agregerPlage(jours, p, maintenant);
    if (a.etat !== 'ok') return null;
    if (devise !== null && a.devise !== null && a.devise !== devise) return null;
    devise = a.devise ?? devise;
    totaux.push(a.ventesCentimes!);
  }
  const recents = totaux.slice(0, 12).reduce((s, v) => s + v, 0);
  const avant = totaux.slice(12).reduce((s, v) => s + v, 0);
  return avant === 0 ? null : recents / avant - 1;
}

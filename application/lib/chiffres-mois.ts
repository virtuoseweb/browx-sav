// « Par mois » de Mes chiffres : les 13 derniers mois civils (Europe/Paris) et le rapport de TVA d'un mois. Module pur : il reçoit des jours lus (JourHisto) et,
// pour le rapport, les commandes du mois. La marge et sa règle de couverture sont CELLES de agregerPlage (chiffres-ventes.ts) : un mois est agrégé comme une plage.
// Une valeur inconnue reste null (affichée « — »), jamais 0. Aucune donnée de cliente : les commandes n'arrivent ici qu'avec montants, jour, devise et drapeau de taxes.
import { joursDe } from '../../store/ventes-calcul.ts';
import { agregerPlage, moisPlus, plageDuMois } from './chiffres-ventes.ts';
import type { JourHisto } from './chiffres-ventes.ts';
import type { CelluleXlsx, FeuilleXlsx } from './xlsx.ts';

export const MOIS_AFFICHES = 13;

export type EtatMois = 'complet' | 'en_cours' | 'incomplet' | 'absent';
export interface LigneMois {
  mois: string; etat: EtatMois; devise: string | null;
  commandes: number | null; ventesCentimes: number | null; taxeCentimes: number | null; rembourseCentimes: number | null;
  coutCentimes: number | null; margeCentimes: number | null; tauxMarge: number | null; couvertureCout: number | null;
}

export const moisCourant = (dernierJour: string): string => dernierJour.slice(0, 7);
export const premierMoisAffiche = (dernierJour: string): string => moisPlus(moisCourant(dernierJour), 1 - MOIS_AFFICHES);

// Du plus récent au plus ancien. Le mois qui contient le dernier jour lu est « en cours » : réalisé jusqu'à ce jour.
export function lignesParMois(jours: readonly JourHisto[], dernierJour: string, maintenant: Date): LigneMois[] {
  const fin = moisCourant(dernierJour);
  return Array.from({ length: MOIS_AFFICHES }, (_, i) => {
    const mois = moisPlus(fin, -i);
    const p = plageDuMois(mois);
    const enCours = dernierJour < p.a;
    const a = agregerPlage(jours, enCours ? { de: p.de, a: dernierJour } : p, maintenant);
    const etat: EtatMois = a.etat === 'absent' ? 'absent' : a.etat === 'incomplet' ? 'incomplet' : enCours ? 'en_cours' : 'complet';
    return {
      mois, etat, devise: a.devise, commandes: a.commandes, ventesCentimes: a.ventesCentimes, taxeCentimes: a.taxeCentimes, rembourseCentimes: a.rembourseCentimes,
      coutCentimes: a.coutCentimes, margeCentimes: a.margeCentimes, tauxMarge: a.tauxMarge, couvertureCout: a.couvertureCout,
    };
  });
}

// ---------- rapport de TVA ----------

export interface CommandeTva {
  jour: string; totalCentimes: number | null; taxeCentimes: number | null; rembourseCentimes: number | null; devise: string | null; taxesIncluses: boolean | null;
  pays?: string | null; taxes?: unknown; // pays (deux lettres) et taxes réelles [{ taux: 20, centimes: 1667 }] : nuls avant la migration 0090, absents pour les anciennes lignes
}

export interface LigneTaux { taux: number; centimes: number } // taux en fraction (0,2)
export const paysDe = (c: CommandeTva): string | null => (typeof c.pays === 'string' && /^[A-Za-z]{2}$/.test(c.pays) ? c.pays.toUpperCase() : null);

// Taux réels de la commande si `taxes` est lu et lisible ; sinon le taux implicite (une ligne) ; null si rien n'est lisible.
export function lignesTaux(c: CommandeTva): { lignes: LigneTaux[]; reel: boolean } | null {
  if (Array.isArray(c.taxes) && c.taxes.length > 0) {
    const l: LigneTaux[] = [];
    for (const x of c.taxes) {
      const t = (x as { taux?: unknown })?.taux; const m = (x as { centimes?: unknown })?.centimes;
      if (typeof t !== 'number' || typeof m !== 'number' || !Number.isFinite(t) || !Number.isFinite(m) || t < 0 || m < 0) return null;
      l.push({ taux: t / 100, centimes: m });
    }
    return { lignes: l, reel: true };
  }
  const t = tauxImplicite(c);
  return t === null || c.taxeCentimes === null ? null : { lignes: [{ taux: t, centimes: c.taxeCentimes }], reel: false };
}
const etiquetteTaux = (t: number): string => `${String(Math.round(t * 1000) / 10).replace('.', ',')} %`;

export const TAUX_CONNUS = [0, 0.055, 0.1, 0.2] as const;
export const TOLERANCE_TAUX = 0.006; // ±0,6 point
export const ETIQUETTES_TAUX = ['0 %', '5,5 %', '10 %', '20 %'] as const;

// Taux implicite : taxe / (total − taxe) si les taxes sont incluses, sinon taxe / total. null si un montant ou le drapeau est illisible, ou si la base n'est pas positive
// alors qu'il y a de la taxe. Une commande sans taxe et sans base (total 0) vaut 0.
export function tauxImplicite(c: Pick<CommandeTva, 'totalCentimes' | 'taxeCentimes' | 'taxesIncluses'>): number | null {
  if (c.totalCentimes === null || c.taxeCentimes === null || c.taxesIncluses === null) return null;
  const base = c.taxesIncluses ? c.totalCentimes - c.taxeCentimes : c.totalCentimes;
  if (base <= 0) return c.taxeCentimes === 0 ? 0 : null;
  return c.taxeCentimes / base;
}

// Indice dans TAUX_CONNUS, ou 'autre' (taux lisible hors des quatre taux), ou 'illisible' (taux null).
export function groupeDeTaux(t: number | null): number | 'autre' | 'illisible' {
  if (t === null) return 'illisible';
  const i = TAUX_CONNUS.findIndex((k) => Math.abs(t - k) <= TOLERANCE_TAUX + 1e-12);
  return i === -1 ? 'autre' : i;
}

const euros2 = (c: number | null): number | null => (c === null ? null : Math.round(c) / 100);
const eur = (c: number | null): CelluleXlsx => (c === null ? null : { n: euros2(c)!, format: 'euros' });
const tiret = (c: CelluleXlsx): CelluleXlsx => (c === null ? '—' : c);
const fmtPct = (t: number): string => `${(t * 100).toFixed(2).replace('.', ',')} %`;

export interface Anomalie { jour: string; motif: string; commande: CommandeTva; taux: number | null }

export function anomaliesDe(commandes: readonly CommandeTva[]): Anomalie[] {
  const sortie: Anomalie[] = [];
  for (const c of commandes) {
    const lt = lignesTaux(c);
    const taux = lt === null ? null : lt.lignes.length === 1 ? lt.lignes[0]!.taux : tauxImplicite(c);
    const autre = lt === null ? undefined : lt.lignes.find((x) => groupeDeTaux(x.taux) === 'autre');
    const ajout = (motif: string) => sortie.push({ jour: c.jour, motif, commande: c, taux });
    if (c.totalCentimes === null || c.taxeCentimes === null || lt === null) ajout('Montant illisible');
    if (c.taxeCentimes === 0 && c.totalCentimes !== null && c.totalCentimes > 0) ajout('Taxe nulle sur une commande non nulle');
    if (c.devise !== 'EUR') ajout(c.devise === null ? 'Devise absente' : `Devise autre que EUR (${c.devise})`);
    if (autre !== undefined) ajout(`Taux hors 0 %, 5,5 %, 10 %, 20 % (${fmtPct(autre.taux)})`);
    if (c.totalCentimes !== null && c.rembourseCentimes !== null && c.rembourseCentimes > c.totalCentimes) ajout('Remboursé supérieur au total');
  }
  return sortie;
}

export interface EntreeRapportTva {
  mois: string; ligne: LigneMois; commandes: readonly CommandeTva[];
  joursDuMois: number; joursAvecDetail: number; // jours attendus du mois (jusqu'au dernier jour lu) et jours dont le détail par commande est écrit
}

const NOM_ETAT: Record<EtatMois, string> = { complet: 'complet', en_cours: 'en cours (réalisé jusqu\'au dernier jour lu)', incomplet: 'incomplet : un jour manque ou est illisible', absent: 'aucun jour lu' };

export function feuillesRapportTva(e: EntreeRapportTva): FeuilleXlsx[] {
  const l = e.ligne;
  const ht = l.ventesCentimes !== null && l.taxeCentimes !== null ? l.ventesCentimes - l.taxeCentimes : null;
  const resume: FeuilleXlsx = {
    nom: 'Résumé', largeurs: [34, 24],
    lignes: [
      [e.commandes.some((c) => paysDe(c) !== null) ? 'Remboursements comptés au mois de la commande' : 'Pays : pas encore relevé · Remboursements comptés au mois de la commande'],
      [],
      ['Mois', e.mois],
      ['État du mois', NOM_ETAT[l.etat]],
      ['Commandes', tiret(l.commandes)],
      ['Total TTC', tiret(eur(l.ventesCentimes))],
      ['TVA', tiret(eur(l.taxeCentimes))],
      ['HT (total − TVA)', tiret(eur(ht))],
      ['Remboursements', tiret(eur(l.rembourseCentimes))],
      ['Devise', l.devise ?? '—'],
      ['Jours avec le détail par commande', `${e.joursAvecDetail} sur ${e.joursDuMois}`],
    ],
  };

  const lt = e.commandes.map(lignesTaux);
  const groupes = [...ETIQUETTES_TAUX, 'autre', 'illisible'] as const;
  const idx = (t: number): number => { const g = groupeDeTaux(t); return g === 'autre' ? 4 : g === 'illisible' ? 5 : g; };
  interface Cumul { n: number; total: number; taxe: number; ht: number; multi: number }
  const vide = (): Cumul => ({ n: 0, total: 0, taxe: 0, ht: 0, multi: 0 });
  const cumul = groupes.map(vide);
  const parPays = new Map<string, Cumul>();
  const ajouter = (x: Cumul, c: CommandeTva, ligne: LigneTaux, seule: boolean) => {
    x.n += 1; x.taxe += ligne.centimes;
    if (seule) { x.total += c.totalCentimes!; x.ht += c.taxesIncluses === false ? c.totalCentimes! : c.totalCentimes! - ligne.centimes; } else x.multi += 1; // plusieurs taux : le total n'est pas réparti
  };
  e.commandes.forEach((c, i) => {
    const l = lt[i]!;
    if (l === null || c.totalCentimes === null) { cumul[5]!.n += 1; return; }
    const seule = l.lignes.length === 1;
    for (const ligne of l.lignes) {
      ajouter(cumul[idx(ligne.taux)]!, c, ligne, seule);
      const cle = `${paysDe(c) ?? 'non relevé'}\u0000${idx(ligne.taux)}`;
      if (!parPays.has(cle)) parPays.set(cle, vide());
      ajouter(parPays.get(cle)!, c, ligne, seule);
    }
  });
  const nomGroupe = (k: number): string => (k === 4 ? 'Autre' : k === 5 ? 'Illisible' : ETIQUETTES_TAUX[k]!);
  const rangsTaux: CelluleXlsx[][] = groupes.flatMap((_, k) => {
    const x = cumul[k]!;
    if (k === 5 && x.n === 0) return [];
    return [[nomGroupe(k), x.n, k === 5 ? null : eur(x.total), k === 5 ? null : eur(x.taxe), k === 5 ? null : eur(x.ht)]];
  });
  const multi = cumul.reduce((s, x) => s + x.multi, 0);
  const parTaux: FeuilleXlsx = {
    nom: 'Par taux', largeurs: [24, 12, 16, 16, 16],
    lignes: [['Taux', 'Commandes', 'Total TTC', 'TVA', 'HT'], ...rangsTaux, [],
      ['Taux réels lus dans le détail de la commande s\'ils sont connus, sinon taux implicite. Commandes du détail du mois seulement (voir le Résumé).'],
      ...(multi > 0 ? [[`${multi} ligne(s) de commandes à plusieurs taux : TVA comptée, total et HT non répartis.`]] : [])],
  };
  const paysRangs: CelluleXlsx[][] = [...parPays.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([cle, x]) => {
    const [pays, k] = cle.split('\u0000');
    return [pays!, nomGroupe(Number(k)), x.n, eur(x.taxe), eur(x.total)];
  });
  const parPaysEtTaux: FeuilleXlsx = { nom: 'Par pays et taux', largeurs: [16, 14, 12, 16, 16], lignes: [['Pays', 'Taux', 'Commandes', 'TVA', 'Total TTC'], ...paysRangs] };

  const commandes: FeuilleXlsx = {
    nom: 'Commandes', largeurs: [14, 10, 16, 14, 14, 18, 10],
    lignes: [['Jour', 'Pays', 'Total TTC', 'TVA', 'Remboursé', 'Taux', 'Devise'],
      ...e.commandes.map((c, i): CelluleXlsx[] => {
        const l = lt[i]!;
        const taux: CelluleXlsx = l === null ? null : l.lignes.length === 1 ? { n: l.lignes[0]!.taux, format: 'pourcent' } : l.lignes.map((x) => etiquetteTaux(x.taux)).join(' + ');
        return [c.jour, paysDe(c) ?? 'non relevé', eur(c.totalCentimes), eur(c.taxeCentimes), eur(c.rembourseCentimes), taux, c.devise];
      })],
  };

  const anomalies = anomaliesDe(e.commandes);
  const feuilleAnomalies: FeuilleXlsx = {
    nom: 'Anomalies', largeurs: [14, 56, 16, 14, 14, 18],
    lignes: [['Jour', 'Anomalie', 'Total TTC', 'TVA', 'Remboursé', 'Taux implicite'],
      ...(anomalies.length === 0 ? [['Aucune anomalie relevée']] : anomalies.map((a): CelluleXlsx[] => [a.jour, a.motif, eur(a.commande.totalCentimes), eur(a.commande.taxeCentimes), eur(a.commande.rembourseCentimes), a.taux === null ? null : { n: a.taux, format: 'pourcent' }]))],
  };
  return [resume, parTaux, parPaysEtTaux, commandes, feuilleAnomalies];
}

export const joursDuMoisLu = (mois: string, dernierJour: string): number => {
  const p = plageDuMois(mois);
  return p.de > dernierJour ? 0 : joursDe(p.de, dernierJour < p.a ? dernierJour : p.a).length;
};

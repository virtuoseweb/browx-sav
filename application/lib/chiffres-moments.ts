// Moments forts commerciaux de « Mes chiffres » (Simon, 2026-11-30 : « adapter le calcul avec les chiffres observés d'une année à l'autre sur des périodes
// comme soldes, Black Friday, Noël […] avec la bonne formule pour prendre en compte la progression »). Module pur : des dates, aucune vente.
// Liste fermée, règles de date écrites ici (France) ; un jour appartient à un seul moment fort (ordre de MOMENTS : le premier qui le contient).
//   soldes_hiver  du 2e mercredi de janvier (le 1er s'il tombe après le 12) pendant 4 semaines ;
//   soldes_ete    du dernier mercredi de juin (l'avant-dernier s'il tombe après le 28) pendant 4 semaines ;
//   black_friday  du lundi de la semaine du Black Friday (lendemain du 4e jeudi de novembre) au Cyber Monday inclus ;
//   noel          du 1er au 24 décembre (les jours déjà pris par le Black Friday lui restent).
import { jourPlus } from '../../store/ventes-calcul.ts';

export type IdMoment = 'soldes_hiver' | 'soldes_ete' | 'black_friday' | 'noel';
export const MOMENTS: readonly IdMoment[] = ['soldes_hiver', 'soldes_ete', 'black_friday', 'noel'];
export interface Occurrence { id: IdMoment; annee: number; de: string; a: string }

const j2 = (n: number): string => String(n).padStart(2, '0');
const jourSemaine = (annee: number, mois: number, jour: number): number => new Date(Date.UTC(annee, mois - 1, jour)).getUTCDay(); // 0 dimanche … 6 samedi
// Quantième du n-ième jour de semaine `js` du mois (n à partir de 1).
const nieme = (annee: number, mois: number, js: number, n: number): number => 1 + ((js - jourSemaine(annee, mois, 1) + 7) % 7) + 7 * (n - 1);

// Lendemain du 4e jeudi de novembre.
export function blackFriday(annee: number): string {
  return `${annee}-11-${j2(nieme(annee, 11, 4, 4) + 1)}`;
}

export function occurrencesDe(annee: number): Occurrence[] {
  const hiver2 = nieme(annee, 1, 3, 2);
  const hiver = `${annee}-01-${j2(hiver2 > 12 ? hiver2 - 7 : hiver2)}`;
  let ete = nieme(annee, 6, 3, 1);
  while (ete + 7 <= 30) ete += 7; // dernier mercredi de juin
  if (ete > 28) ete -= 7;
  const bf = blackFriday(annee);
  return [
    { id: 'soldes_hiver', annee, de: hiver, a: jourPlus(hiver, 27) },
    { id: 'soldes_ete', annee, de: `${annee}-06-${j2(ete)}`, a: jourPlus(`${annee}-06-${j2(ete)}`, 27) },
    { id: 'black_friday', annee, de: jourPlus(bf, -4), a: jourPlus(bf, 3) },
    { id: 'noel', annee, de: `${annee}-12-01`, a: `${annee}-12-24` },
  ];
}

// Moment fort d'un jour, ou null : aucune fenêtre ne passe d'une année civile à l'autre, l'année du jour suffit.
export function momentDuJour(jour: string): Occurrence | null {
  const occurrences = occurrencesDe(Number(jour.slice(0, 4)));
  for (const id of MOMENTS) {
    const o = occurrences.find((x) => x.id === id)!;
    if (o.de <= jour && jour <= o.a) return o;
  }
  return null;
}

// Prochaine occurrence d'un moment fort dont le dernier jour est postérieur à `jour` (en cours comprise).
export function prochaineOccurrence(id: IdMoment, jour: string): Occurrence {
  const annee = Number(jour.slice(0, 4));
  const cette = occurrencesDe(annee).find((o) => o.id === id)!;
  return cette.a > jour ? cette : occurrencesDe(annee + 1).find((o) => o.id === id)!;
}

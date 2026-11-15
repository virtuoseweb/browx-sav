// Périodes et comparaisons de « Mes chiffres » (lot V, §E.1 à §E.3 de la spécification) : lecture des paramètres d'URL en liste blanche, forme canonique,
// résolution des plages civiles et glissantes, référence à nombre de jours égal, navigation M-1 et M-n. Module pur : aucune base, aucune horloge (D est
// passé en argument : veille du jour de Paris du curseur de mise à jour moins 10 minutes, comme periodesDe), aucun texte d'écran (des codes seulement).
import { jourPlus, joursDe } from '../../store/ventes-calcul.ts';

export type TypePeriode = '7j' | '30j' | 'semaine' | 'mois' | 'trimestre' | 'semestre' | 'annee' | '12mois' | 'perso';
export type GenreReference = 'avant' | 'an-dernier' | 'perso';
export type MesureGraphique = 'ventes' | 'commandes' | 'panier' | 'marge';
export interface Plage { de: string; a: string }
export type CodeChoix = 'periode_inconnue' | 'ancre_invalide' | 'perso_invalide' | 'contre_inconnu' | 'contre_perso_invalide' | 'mesure_inconnue' | 'cle_repetee';
export interface Choix {
  periode: TypePeriode; ancre: string | null; du: string | null; au: string | null;
  contre: GenreReference; cdu: string | null; cau: string | null; mesure: MesureGraphique;
}
export interface EtiquettePeriode {
  type: TypePeriode; annee: number | null;
  mois: number | null; trimestre: number | null; semestre: number | null; // 1 à 12, 1 à 4, 1 à 2
  semaineIso: { annee: number; numero: number } | null;
}
export interface Reference {
  genre: GenreReference; plage: Plage; naturelle: Plage;
  plafonnee: boolean; // plage raccourcie à la fin naturelle de la référence (février)
  entiere: boolean; // la période courante est terminée : la référence est prise en entier
  nbJours: number; longueursDifferentes: boolean; etiquette: EtiquettePeriode | null;
}
export interface PeriodeResolue {
  type: TypePeriode; courante: Plage; naturelle: Plage; nbJours: number; enCours: boolean; // enCours : courante.a < naturelle.a
  etiquette: EtiquettePeriode; reference: Reference;
  navigation: { precedente: Choix | null; suivante: Choix | null };
  couverture: { courante: boolean; reference: boolean };
}

export const PERIODE_JOURS_MAX = 1100;
export const BORNE_PREMIER_JOUR = '2024-10-01'; // aucune ancre ni plage personnalisée avant ce jour (ouverture de la boutique : 2024-10-22)
export const CHOIX_DEFAUT: Choix = Object.freeze({ periode: '30j', ancre: null, du: null, au: null, contre: 'avant', cdu: null, cau: null, mesure: 'ventes' }) as Choix;

const PERIODES: readonly TypePeriode[] = ['7j', '30j', 'semaine', 'mois', 'trimestre', 'semestre', 'annee', '12mois', 'perso'];
const CONTRES: readonly GenreReference[] = ['avant', 'an-dernier', 'perso'];
const MESURES: readonly MesureGraphique[] = ['ventes', 'commandes', 'panier', 'marge'];
const CIVILES = new Set<TypePeriode>(['semaine', 'mois', 'trimestre', 'semestre', 'annee']);

// ---------- dates (jours AAAA-MM-JJ, calcul en jours UTC sans heure) ----------

const deux = (n: number): string => String(n).padStart(2, '0');
const date = (a: number, m: number, j: number): string => `${a}-${deux(m)}-${deux(j)}`;
const parties = (j: string): [number, number, number] => [Number(j.slice(0, 4)), Number(j.slice(5, 7)), Number(j.slice(8, 10))];
const finDuMois = (a: number, m: number): number => new Date(Date.UTC(a, m, 0)).getUTCDate();
const nbJoursDe = (p: Plage): number => joursDe(p.de, p.a).length;
const min = (x: string, y: string): string => (x < y ? x : y);

// Jour de la semaine ISO : 1 lundi … 7 dimanche.
function jourSemaine(j: string): number {
  const [a, m, d] = parties(j);
  const w = new Date(Date.UTC(a, m - 1, d)).getUTCDay();
  return w === 0 ? 7 : w;
}

// Même jour l'an dernier (ou l'an prochain) : le 29 février devient le 28 février.
function decalerAnnees(j: string, n: number): string {
  const [a, m, d] = parties(j);
  return date(a + n, m, Math.min(d, finDuMois(a + n, m)));
}

function jourValide(x: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
  const [a, m, d] = parties(x);
  return m >= 1 && m <= 12 && d >= 1 && d <= finDuMois(a, m);
}

// ---------- lecture des paramètres (§E.1) ----------

type Lu = { valeur: string | undefined; repetee: boolean };
function lire(params: Record<string, string | string[] | undefined>, cle: string): Lu {
  const v = Object.prototype.hasOwnProperty.call(params, cle) ? params[cle] : undefined;
  if (Array.isArray(v)) return v.length > 1 ? { valeur: undefined, repetee: true } : { valeur: v[0], repetee: false };
  return { valeur: v, repetee: false };
}

export function lireChoix(params: Record<string, string | string[] | undefined>, dernierJour: string): { choix: Choix; erreurs: CodeChoix[] } {
  const erreurs: CodeChoix[] = [];
  const noter = (c: CodeChoix) => { if (!erreurs.includes(c)) erreurs.push(c); };
  const jourAdmis = (x: string): boolean => jourValide(x) && x >= BORNE_PREMIER_JOUR && x <= dernierJour;
  const plageAdmise = (du: string | undefined, au: string | undefined): boolean =>
    du !== undefined && au !== undefined && jourAdmis(du) && jourAdmis(au) && du <= au && nbJoursDe({ de: du, a: au }) <= PERIODE_JOURS_MAX;

  const p = lire(params, 'periode');
  let periode: TypePeriode = CHOIX_DEFAUT.periode;
  let repli = false; // la période a replié sur le défaut : l'ancre tombe avec elle (l'écran dira « 30 derniers jours », la plage doit être celle du jour)
  if (p.repetee) { noter('cle_repetee'); repli = true; }
  else if (p.valeur !== undefined) {
    if ((PERIODES as readonly string[]).includes(p.valeur)) periode = p.valeur as TypePeriode;
    else { noter('periode_inconnue'); repli = true; }
  }

  const an = lire(params, 'ancre');
  let ancre: string | null = null;
  if (an.repetee) noter('cle_repetee');
  else if (an.valeur !== undefined) {
    if (jourAdmis(an.valeur)) ancre = an.valeur;
    else noter('ancre_invalide');
  }

  let du: string | null = null;
  let au: string | null = null;
  if (periode === 'perso') {
    const d = lire(params, 'du');
    const f = lire(params, 'au');
    if (d.repetee || f.repetee) { noter('cle_repetee'); periode = CHOIX_DEFAUT.periode; repli = true; }
    else if (plageAdmise(d.valeur, f.valeur)) { du = d.valeur!; au = f.valeur!; }
    else { noter('perso_invalide'); periode = CHOIX_DEFAUT.periode; repli = true; }
  }
  if (periode === 'perso' || repli) ancre = null; // l'ancre ne sert pas à une période personnalisée

  const c = lire(params, 'contre');
  let contre: GenreReference = CHOIX_DEFAUT.contre;
  if (c.repetee) noter('cle_repetee');
  else if (c.valeur !== undefined) {
    if ((CONTRES as readonly string[]).includes(c.valeur)) contre = c.valeur as GenreReference;
    else noter('contre_inconnu');
  }
  let cdu: string | null = null;
  let cau: string | null = null;
  if (contre === 'perso') {
    const d = lire(params, 'cdu');
    const f = lire(params, 'cau');
    if (d.repetee || f.repetee) { noter('cle_repetee'); contre = CHOIX_DEFAUT.contre; }
    else if (plageAdmise(d.valeur, f.valeur)) { cdu = d.valeur!; cau = f.valeur!; }
    else { noter('contre_perso_invalide'); contre = CHOIX_DEFAUT.contre; }
  }

  const me = lire(params, 'mesure');
  let mesure: MesureGraphique = CHOIX_DEFAUT.mesure;
  if (me.repetee) noter('cle_repetee');
  else if (me.valeur !== undefined) {
    if ((MESURES as readonly string[]).includes(me.valeur)) mesure = me.valeur as MesureGraphique;
    else noter('mesure_inconnue');
  }

  return { choix: { periode, ancre, du, au, contre, cdu, cau, mesure }, erreurs };
}

// Forme canonique : défauts omis, ordre fixe periode, ancre, du, au, contre, cdu, cau, mesure.
export function enParametres(choix: Choix): URLSearchParams {
  const s = new URLSearchParams();
  if (choix.periode !== CHOIX_DEFAUT.periode) s.set('periode', choix.periode);
  if (choix.ancre !== null) s.set('ancre', choix.ancre);
  if (choix.du !== null) s.set('du', choix.du);
  if (choix.au !== null) s.set('au', choix.au);
  if (choix.contre !== CHOIX_DEFAUT.contre) s.set('contre', choix.contre);
  if (choix.cdu !== null) s.set('cdu', choix.cdu);
  if (choix.cau !== null) s.set('cau', choix.cau);
  if (choix.mesure !== CHOIX_DEFAUT.mesure) s.set('mesure', choix.mesure);
  return s;
}

// ---------- périodes civiles ----------

// La période civile de type `type` qui contient le jour `j`.
function civile(type: TypePeriode, j: string): Plage {
  const [a, m] = parties(j);
  switch (type) {
    case 'semaine': {
      const lundi = jourPlus(j, 1 - jourSemaine(j));
      return { de: lundi, a: jourPlus(lundi, 6) };
    }
    case 'mois': return { de: date(a, m, 1), a: date(a, m, finDuMois(a, m)) };
    case 'trimestre': {
      const m1 = 3 * Math.floor((m - 1) / 3) + 1;
      return { de: date(a, m1, 1), a: date(a, m1 + 2, finDuMois(a, m1 + 2)) };
    }
    case 'semestre': return m <= 6 ? { de: date(a, 1, 1), a: date(a, 6, 30) } : { de: date(a, 7, 1), a: date(a, 12, 31) };
    default: return { de: date(a, 1, 1), a: date(a, 12, 31) };
  }
}

function semaineIso(lundi: string): { annee: number; numero: number } {
  const jeudi = jourPlus(lundi, 3);
  const annee = parties(jeudi)[0];
  return { annee, numero: Math.floor((nbJoursDe({ de: date(annee, 1, 1), a: jeudi }) - 1) / 7) + 1 };
}

function etiquetteDe(type: TypePeriode, naturelle: Plage): EtiquettePeriode {
  const vide: EtiquettePeriode = { type, annee: null, mois: null, trimestre: null, semestre: null, semaineIso: null };
  if (!CIVILES.has(type)) return vide;
  const [a, m] = parties(naturelle.de);
  if (type === 'semaine') {
    const s = semaineIso(naturelle.de);
    return { ...vide, annee: s.annee, semaineIso: s };
  }
  if (type === 'mois') return { ...vide, annee: a, mois: m };
  if (type === 'trimestre') return { ...vide, annee: a, trimestre: (m + 2) / 3 };
  if (type === 'semestre') return { ...vide, annee: a, semestre: m === 1 ? 1 : 2 };
  return { ...vide, annee: a };
}

// ---------- résolution (§E.2, §E.3) ----------

function courante(choix: Choix, dernierJour: string): { courante: Plage; naturelle: Plage } {
  const ancre = choix.ancre ?? dernierJour;
  switch (choix.periode) {
    case '7j': { const p = { de: jourPlus(ancre, -6), a: ancre }; return { courante: p, naturelle: p }; }
    case '30j': { const p = { de: jourPlus(ancre, -29), a: ancre }; return { courante: p, naturelle: p }; }
    case '12mois': { const p = { de: jourPlus(decalerAnnees(ancre, -1), 1), a: ancre }; return { courante: p, naturelle: p }; }
    case 'perso': { const p = { de: choix.du!, a: choix.au! }; return { courante: p, naturelle: p }; }
    default: {
      const n = civile(choix.periode, ancre);
      return { courante: { de: n.de, a: min(n.a, dernierJour) }, naturelle: n };
    }
  }
}

function reference(choix: Choix, c: Plage, n: Plage): Reference {
  const nb = nbJoursDe(c);
  const enCours = c.a < n.a;
  const civ = CIVILES.has(choix.periode);
  const fin = (plage: Plage, naturelle: Plage, plafonnee: boolean, entiere: boolean, etiquette: EtiquettePeriode | null): Reference => {
    const nbr = nbJoursDe(plage);
    return { genre: choix.contre, plage, naturelle, plafonnee, entiere, nbJours: nbr, longueursDifferentes: nbr !== nb, etiquette };
  };
  if (choix.contre === 'perso') {
    const p = { de: choix.cdu!, a: choix.cau! };
    return fin(p, p, false, false, null);
  }
  if (!civ) {
    // glissantes et perso : même durée, sans troncature ; l'an dernier est ancré sur le dernier jour (7 jours : 364 jours, mêmes jours de la semaine)
    let a: string;
    if (choix.contre === 'avant') a = jourPlus(c.de, -1);
    else a = choix.periode === '7j' ? jourPlus(c.a, -364) : decalerAnnees(c.a, -1);
    const p = { de: jourPlus(a, 1 - nb), a };
    return fin(p, p, false, false, null);
  }
  let naturelle: Plage;
  if (choix.contre === 'avant') naturelle = civile(choix.periode, jourPlus(n.de, -1));
  else naturelle = choix.periode === 'semaine' ? { de: jourPlus(n.de, -364), a: jourPlus(n.a, -364) } : civile(choix.periode, decalerAnnees(n.de, -1));
  const etiquette = etiquetteDe(choix.periode, naturelle);
  if (!enCours) return fin(naturelle, naturelle, false, true, etiquette);
  const voulu = jourPlus(naturelle.de, nb - 1);
  const plafonnee = voulu > naturelle.a;
  return fin({ de: naturelle.de, a: plafonnee ? naturelle.a : voulu }, naturelle, plafonnee, false, etiquette);
}

function navigation(choix: Choix, c: Plage, n: Plage, dernierJour: string): { precedente: Choix | null; suivante: Choix | null } {
  const avec = (x: Partial<Choix>): Choix => ({ ...choix, ...x });
  const admise = (j: string): boolean => j >= BORNE_PREMIER_JOUR && j <= dernierJour;
  if (choix.periode === 'perso') {
    // suivante : `au` est tronqué à D pour que le lien reste valide (un perso au-delà de D serait perso_invalide) ; la durée n'est alors pas conservée
    // et precedente ne rend pas la période d'origine (cas déclaré, testé)
    const nb = nbJoursDe(c);
    const pd = jourPlus(c.de, -nb);
    const sd = jourPlus(c.de, nb);
    return {
      precedente: admise(pd) ? avec({ du: pd, au: jourPlus(c.a, -nb) }) : null,
      suivante: sd <= dernierJour ? avec({ du: sd, au: min(jourPlus(c.a, nb), dernierJour) }) : null,
    };
  }
  if (CIVILES.has(choix.periode)) {
    const p = jourPlus(n.de, -1);
    const s = jourPlus(n.a, 1);
    return { precedente: admise(p) ? avec({ ancre: p }) : null, suivante: s <= dernierJour ? avec({ ancre: s }) : null };
  }
  // glissantes : la fin recule ou avance de la durée ; une suivante qui atteint D redevient la période du jour (ancre nulle)
  const fin = c.a;
  const p = choix.periode === '12mois' ? decalerAnnees(fin, -1) : jourPlus(fin, choix.periode === '7j' ? -7 : -30);
  const s = choix.periode === '12mois' ? decalerAnnees(fin, 1) : jourPlus(fin, choix.periode === '7j' ? 7 : 30);
  return {
    precedente: admise(p) ? avec({ ancre: p }) : null,
    suivante: fin >= dernierJour ? null : avec({ ancre: s >= dernierJour ? null : s }),
  };
}

export function resoudrePeriode(choix: Choix, dernierJour: string, premierJourDispo: string | null): PeriodeResolue {
  const { courante: c, naturelle: n } = courante(choix, dernierJour);
  const ref = reference(choix, c, n);
  const couvre = (p: Plage): boolean => premierJourDispo !== null && p.de >= premierJourDispo && p.a <= dernierJour;
  return {
    type: choix.periode, courante: c, naturelle: n, nbJours: nbJoursDe(c), enCours: c.a < n.a,
    etiquette: etiquetteDe(choix.periode, n), reference: ref,
    navigation: navigation(choix, c, n, dernierJour),
    couverture: { courante: couvre(c), reference: couvre(ref.plage) },
  };
}

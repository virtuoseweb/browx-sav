// Modèles des graphiques « Mes chiffres » (lot G) : toute la géométrie, tous les textes et toute la table équivalente sont calculés ici, en fonctions
// pures. Les composants `.tsx` posent le modèle en JSX sans rien calculer. Aucun accès base, aucun module `chiffres-*`.
// Règles : une valeur `null` n'est jamais tracée comme un zéro (barre absente, courbe interrompue, cellule hachurée) ; une seule échelle ; les barres
// partent de zéro ; deux séries ont toujours une légende et un motif différent hors couleur ; la table équivalente porte les mêmes nombres formatés.
import { ABSENT, FINE, INSECABLE, formatDuree, formatEuros, formatNombre, formatPourcent, formatUnite, libelleMois, type UniteGraphique } from './formats.ts';
import { echelleLineaire, graduations, graduationsSymetriques } from './echelles.ts';
import { FOND_PETITE, RAMPE_CHALEUR, TEINTES, TEXTE_PETITE, teinteChaleur, type TexteChaleur } from './couleurs.ts';

export type { UniteGraphique } from './formats.ts';

// ───────────────────────── contrats de base ─────────────────────────

export interface MarqueBarre { x: number; y: number; largeur: number; hauteur: number; valeur: number | null; texte: string; href: string | null; partiel: boolean }
export type MotifMarque = 'plein' | 'hachure' | 'pointille';
// Une barre à dessiner : la marque, son motif (la référence est toujours hachurée, un mois partiel toujours pointillé), sa teinte et son chemin.
export interface BarreDessinee extends MarqueBarre { role: 'courante' | 'reference'; motif: MotifMarque; teinte: string; chemin: string }

export interface ItemLegende { cle: string; libelle: string; teinte: string; motif: 'plein' | 'hachure' | 'pointille' | 'tirets' | 'aplat'; forme: 'carre' | 'barre' }
export interface TableEquivalente { colonnes: string[]; lignes: { libelle: string; cellules: string[] }[] }

const arr = (x: number): number => Math.round(x * 100) / 100;
const minusculeInitiale = (t: string): string => (/^\p{Lu}\p{Ll}/u.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t);

// Table équivalente : mêmes nombres formatés que le graphique ; une cellule `null` devient « – ».
export function tableEquivalente(e: { colonnes: string[]; lignes: { libelle: string; cellules: (string | null)[] }[] }): TableEquivalente {
  return { colonnes: [...e.colonnes], lignes: e.lignes.map((l) => ({ libelle: l.libelle, cellules: l.cellules.map((c) => c ?? ABSENT) })) };
}

// Texte alternatif : une phrase de fait, jamais « graphique de… » seul. « Barres : ventes TTC par mois de janvier 2025 à octobre 2026, dernier mois … ».
export function texteAlternatif(e: { type: string; titre: string; faits: string[] }): string {
  const type = e.type.charAt(0).toUpperCase() + e.type.slice(1);
  const corps = [minusculeInitiale(e.titre.trim()), ...e.faits.map((f) => f.trim()).filter((f) => f !== '')].join(', ');
  return `${type}${FINE}: ${corps}.`;
}

// Chemin d'une barre dont seul le sommet est arrondi (4 px), ancrée à la ligne de zéro ; vers le bas pour une valeur négative.
export function cheminBarre(b: { x: number; y: number; largeur: number; hauteur: number }, vers: 'haut' | 'bas' = 'haut', rayon = 4): string {
  const { x, y, largeur: w, hauteur: h } = b;
  if (w <= 0 || h <= 0) return '';
  const r = Math.min(rayon, w / 2, h);
  if (vers === 'haut') return `M${arr(x)} ${arr(y + h)}V${arr(y + r)}Q${arr(x)} ${arr(y)} ${arr(x + r)} ${arr(y)}H${arr(x + w - r)}Q${arr(x + w)} ${arr(y)} ${arr(x + w)} ${arr(y + r)}V${arr(y + h)}Z`;
  return `M${arr(x)} ${arr(y)}V${arr(y + h - r)}Q${arr(x)} ${arr(y + h)} ${arr(x + r)} ${arr(y + h)}H${arr(x + w - r)}Q${arr(x + w)} ${arr(y + h)} ${arr(x + w)} ${arr(y + h - r)}V${arr(y)}Z`;
}

const present = (v: number | null | undefined): v is number => v !== null && v !== undefined && Number.isFinite(v);

// Texte d'une graduation avec `d` niveaux de précision : 0 = l'unité affichée, plus = les décimales que le pas réclame.
function texteGraduation(unite: UniteGraphique, v: number, d: number): string {
  switch (unite) {
    case 'euros': return formatEuros(v, { compact: true, decimales: d > 0 ? 2 : 0 });
    case 'nombre': return formatNombre(v, { decimales: d });
    case 'pourcent': return formatPourcent(v, { decimales: d > 0 ? 1 : 0 });
    case 'minutes': return formatDuree(v);
  }
}

// Les graduations d'un même axe ne s'écrivent jamais deux fois pareil : on ajoute des décimales tant que deux textes se confondent (petits montants, petites parts).
function textesGraduations(unite: UniteGraphique, valeurs: number[]): string[] {
  let t: string[] = [];
  for (let d = 0; d <= 3; d += 1) {
    t = valeurs.map((v) => texteGraduation(unite, v, d));
    if (new Set(t).size === t.length) return t;
  }
  return t;
}

// Graduations (haut → bas) d'un domaine donné : valeurs, position verticale, texte compact.
function ticksY(valeurs: number[], echelle: (v: number) => number, unite: UniteGraphique): { valeur: number; y: number; texte: string }[] {
  const textes = textesGraduations(unite, valeurs);
  return valeurs.map((v, i) => ({ valeur: v, y: arr(echelle(v)), texte: textes[i]! }));
}

// Domaine vertical commun aux barres et aux courbes : de zéro au maximum propre ; avec des valeurs négatives, symétrique autour de zéro.
function domaineVertical(valeurs: readonly (number | null)[]): { bas: number; haut: number; valeurs: number[] } {
  const vrai = valeurs.filter(present);
  // Aucune valeur lue : pas de graduation chiffrée (un « 0 € » ne dirait rien), la ligne de zéro reste tracée.
  if (vrai.length === 0) return { bas: 0, haut: 1, valeurs: [] };
  const maxi = Math.max(0, ...vrai);
  const mini = Math.min(0, ...vrai);
  if (mini < 0) {
    const g = graduationsSymetriques(Math.max(maxi, -mini));
    return { bas: -g.max, haut: g.max, valeurs: g.valeurs };
  }
  const g = graduations(maxi);
  return { bas: 0, haut: g.max, valeurs: g.valeurs };
}

// ───────────────────────── barres mensuelles ─────────────────────────

export interface EntreeBarresMensuelles {
  id: string; titre: string; description: string; unite: UniteGraphique;
  mois: readonly { cle: string; valeur: number | null; reference: number | null; partiel?: boolean; href?: string }[];
  legende: { courante: string; reference: string | null };
  hauteur?: number; largeur?: number;
}
export interface MoisBarres {
  cle: string; libelle: string; libelleCourt: string; xCentre: number; afficherEtiquette: boolean; partiel: boolean; href: string | null;
  zone: { x: number; y: number; largeur: number; hauteur: number };
  courante: BarreDessinee; reference: BarreDessinee | null;
  etiquetteValeur: { x: number; y: number; texte: string } | null;
  donneeAbsente: boolean;
}
export interface ModeleBarresMensuelles {
  id: string; titre: string; description: string; texteAlternatif: string; largeur: number; hauteur: number;
  zoneTrace: { x: number; y: number; largeur: number; hauteur: number }; yZero: number;
  ticks: { valeur: number; y: number; texte: string }[];
  mois: MoisBarres[]; legende: ItemLegende[]; noteMoisEnCours: boolean;
  // Liste de liens sous la figure : le dessin est une image pour un lecteur d'écran, ses liens internes ne s'y atteignent pas.
  liens: { href: string; libelle: string }[];
  table: TableEquivalente;
}

const MARGE = { haut: 20, droite: 16, bas: 28, gauche: 56 } as const;
const ECART = 2;

export function modeleBarresMensuelles(e: EntreeBarresMensuelles): ModeleBarresMensuelles {
  const largeur = e.largeur ?? 720;
  const hauteur = e.hauteur ?? 260;
  const avecRef = e.legende.reference !== null;
  const x0 = MARGE.gauche;
  const largeurTrace = Math.max(0, largeur - MARGE.gauche - MARGE.droite);
  const yHaut = MARGE.haut;
  const yBas = hauteur - MARGE.bas;
  const toutes: (number | null)[] = e.mois.flatMap((m) => (avecRef ? [m.valeur, m.reference] : [m.valeur]));
  const dom = domaineVertical(toutes);
  const echelle = echelleLineaire([dom.bas, dom.haut], [yBas, yHaut]);
  const yZero = arr(echelle(0));
  const n = e.mois.length;
  const bande = n === 0 ? 0 : largeurTrace / n;
  const occupe = bande * 0.8;
  const nBarres = avecRef ? 2 : 1;
  const largeurBarre = Math.max(0, (occupe - ECART * (nBarres - 1)) / nBarres);
  // La dernière valeur courante lue porte l'étiquette de valeur ; elle seule (une étiquette par barre noierait la lecture).
  let dernierLu = -1;
  e.mois.forEach((m, i) => { if (present(m.valeur)) dernierLu = i; });

  const dessiner = (v: number | null, x: number, role: 'courante' | 'reference', partiel: boolean, href: string | null): BarreDessinee => {
    const texte = formatUnite(e.unite, v);
    const motif: MotifMarque = role === 'reference' ? 'hachure' : partiel ? 'pointille' : 'plein';
    const teinte = role === 'reference' ? TEINTES.reference : TEINTES.courante;
    if (!present(v)) return { x: arr(x), y: yZero, largeur: arr(largeurBarre), hauteur: 0, valeur: null, texte, href, partiel, role, motif, teinte, chemin: '' };
    const yv = echelle(v);
    const h = Math.abs(yZero - yv);
    const y = v >= 0 ? yv : yZero;
    const m = { x: arr(x), y: arr(y), largeur: arr(largeurBarre), hauteur: arr(h) };
    return { ...m, valeur: v, texte, href, partiel, role, motif, teinte, chemin: cheminBarre(m, v >= 0 ? 'haut' : 'bas') };
  };

  const affiche = (i: number): boolean => n <= 13 || (n - 1 - i) % 2 === 0;
  // Sur plus de douze mois, un même mois court (« févr. ») revient : l'année s'écrit sur la première étiquette écrite et à chaque changement d'année.
  const anneeDe = (cle: string): string | null => /^(\d{4})-/.exec(cle)?.[1] ?? null;
  const plusieursAnnees = n > 12 && new Set(e.mois.map((m) => anneeDe(m.cle))).size > 1;
  let anneePrecedente: string | null = null;
  const courtDe = (i: number): string => {
    const m = e.mois[i]!;
    const court = libelleMois(m.cle, { court: true });
    if (!plusieursAnnees || !affiche(i)) return court;
    const annee = anneeDe(m.cle);
    const avec = annee !== null && annee !== anneePrecedente;
    anneePrecedente = annee;
    return avec ? `${court}${INSECABLE}${annee}` : court;
  };
  const moisModele: MoisBarres[] = e.mois.map((m, i) => {
    const bx = x0 + i * bande;
    const xCentre = bx + bande / 2;
    const xDebut = xCentre - occupe / 2;
    const href = m.href ?? null;
    const partiel = m.partiel === true;
    const courante = dessiner(m.valeur, xDebut, 'courante', partiel, href);
    const reference = avecRef ? dessiner(m.reference, xDebut + largeurBarre + ECART, 'reference', false, href) : null;
    const etiquetteValeur = i === dernierLu && present(m.valeur)
      ? { x: arr(courante.x + courante.largeur / 2), y: arr(m.valeur >= 0 ? courante.y - 4 : courante.y + courante.hauteur + 12), texte: courante.texte }
      : null;
    return {
      cle: m.cle, libelle: libelleMois(m.cle), libelleCourt: courtDe(i), xCentre: arr(xCentre),
      // Au-delà de 13 mois : une étiquette sur deux, en comptant depuis le dernier mois (le dernier est toujours écrit).
      afficherEtiquette: affiche(i),
      partiel, href,
      zone: { x: arr(bx), y: yHaut, largeur: arr(bande), hauteur: yBas - yHaut },
      courante, reference, etiquetteValeur,
      donneeAbsente: !present(m.valeur) || (avecRef && !present(m.reference)),
    };
  });

  const legende: ItemLegende[] = [{ cle: 'courante', libelle: e.legende.courante, teinte: TEINTES.courante, motif: 'plein', forme: 'carre' }];
  if (avecRef) legende.push({ cle: 'reference', libelle: e.legende.reference!, teinte: TEINTES.reference, motif: 'hachure', forme: 'carre' });
  const noteMoisEnCours = e.mois.some((m) => m.partiel === true);
  if (noteMoisEnCours) legende.push({ cle: 'partiel', libelle: 'mois en cours', teinte: TEINTES.courante, motif: 'pointille', forme: 'carre' });

  const colonnes = avecRef ? [e.legende.courante, e.legende.reference!] : [e.legende.courante];
  const table = tableEquivalente({
    colonnes,
    lignes: moisModele.map((m) => ({
      libelle: m.partiel ? `${m.libelle} (mois en cours)` : m.libelle,
      cellules: avecRef ? [present(m.courante.valeur) ? m.courante.texte : null, m.reference && present(m.reference.valeur) ? m.reference.texte : null]
        : [present(m.courante.valeur) ? m.courante.texte : null],
    })),
  });

  const premier = e.mois[0];
  const dernier = e.mois[n - 1];
  const faits: string[] = [];
  const enCours = (m: { partiel?: boolean }): string => (m.partiel === true ? ' (mois en cours)' : '');
  if (premier && dernier) faits.push(`de ${libelleMois(premier.cle)} à ${libelleMois(dernier.cle)}`);
  if (dernier && present(dernier.valeur)) {
    faits.push(`dernier mois ${formatUnite(e.unite, dernier.valeur)}${enCours(dernier)}`);
    const avant = e.mois[n - 2];
    if (avant) faits.push(`mois précédent ${formatUnite(e.unite, avant.valeur)}`);
  } else if (dernier) {
    // Dernier mois absent (ou à venir) : on le dit sans le tracer comme zéro, et la valeur est portée par le dernier mois réellement lu.
    faits.push('dernier mois sans donnée');
    const lu = dernierLu >= 0 ? e.mois[dernierLu] : undefined;
    if (lu) faits.push(`dernier mois lu ${libelleMois(lu.cle)} ${formatUnite(e.unite, lu.valeur)}${enCours(lu)}`);
  }
  return {
    id: e.id, titre: e.titre, description: e.description,
    texteAlternatif: texteAlternatif({ type: 'barres', titre: e.titre, faits }),
    largeur, hauteur, zoneTrace: { x: x0, y: yHaut, largeur: arr(largeurTrace), hauteur: yBas - yHaut }, yZero,
    ticks: ticksY(dom.valeurs, echelle, e.unite), mois: moisModele, legende, noteMoisEnCours,
    liens: moisModele.filter((m) => m.href !== null).map((m) => ({ href: m.href!, libelle: m.libelle })), table,
  };
}

// ───────────────────────── courbe ─────────────────────────

export type RoleSerie = 'courante' | 'reference' | 'prevision';
export interface EntreeCourbe {
  id: string; titre: string; description: string; unite: UniteGraphique;
  series: readonly { cle: string; libelle: string; valeurs: readonly (number | null)[]; role: RoleSerie }[];
  abscisses: readonly string[]; cumul?: boolean;
  // Fourchette (scénarios) : une aire entre deux séries de valeurs par abscisse, sur la même échelle que les courbes ; un `null` à l'une des deux bornes coupe l'aire.
  bandes?: readonly { libelle: string; basses: readonly (number | null)[]; hautes: readonly (number | null)[] }[];
  hauteur?: number; largeur?: number;
}
export interface PointBande { x: number; yBas: number; yHaut: number }
export interface PointCourbe { x: number; y: number; valeur: number; texte: string; abscisse: string }
export interface SerieCourbe {
  cle: string; libelle: string; role: RoleSerie; teinte: string; tirets: boolean;
  // Un segment par suite de valeurs lues : un `null` coupe la ligne, rien n'est relié à travers.
  segments: { points: PointCourbe[]; d: string }[];
  marqueurs: (PointCourbe & { rayon: number })[];
  etiquetteFinale: { x: number; y: number; texte: string } | null;
}
export interface ModeleCourbe {
  id: string; titre: string; description: string; texteAlternatif: string; largeur: number; hauteur: number;
  zoneTrace: { x: number; y: number; largeur: number; hauteur: number }; yZero: number;
  ticks: { valeur: number; y: number; texte: string }[];
  abscisses: { libelle: string; x: number; afficher: boolean }[];
  series: SerieCourbe[];
  bandes: { libelle: string; segments: { points: PointBande[]; d: string }[] }[];
  legende: ItemLegende[]; cumul: boolean; table: TableEquivalente;
}

const RAYON_MARQUEUR = 4; // diamètre de 8 px
const ECART_ETIQUETTES = 14;

export function modeleCourbe(e: EntreeCourbe): ModeleCourbe {
  const largeur = e.largeur ?? 720;
  const hauteur = e.hauteur ?? 260;
  const cumul = e.cumul === true;
  const droite = cumul ? 88 : MARGE.droite + 8;
  const x0 = MARGE.gauche;
  const largeurTrace = Math.max(0, largeur - MARGE.gauche - droite);
  const yHaut = MARGE.haut;
  const yBas = hauteur - MARGE.bas;
  const n = e.abscisses.length;
  const dom = domaineVertical([...e.series.flatMap((s) => s.valeurs), ...(e.bandes ?? []).flatMap((b) => [...b.basses, ...b.hautes])]);
  const ey = echelleLineaire([dom.bas, dom.haut], [yBas, yHaut]);
  const ex = (i: number): number => (n <= 1 ? x0 + largeurTrace / 2 : x0 + (i * largeurTrace) / (n - 1));
  const pas = Math.max(1, Math.ceil(n / 12));

  const series: SerieCourbe[] = e.series.map((s) => {
    const segments: SerieCourbe['segments'] = [];
    let courant: PointCourbe[] | null = null;
    s.valeurs.forEach((v, i) => {
      if (!present(v) || i >= n) { courant = null; return; }
      const p: PointCourbe = { x: arr(ex(i)), y: arr(ey(v)), valeur: v, texte: formatUnite(e.unite, v), abscisse: e.abscisses[i]! };
      if (!courant) { courant = []; segments.push({ points: courant, d: '' }); }
      courant.push(p);
    });
    for (const seg of segments) seg.d = seg.points.map((p, k) => `${k === 0 ? 'M' : 'L'}${p.x} ${p.y}`).join('');
    const tous = segments.flatMap((g) => g.points);
    const premier = tous[0];
    const dernier = tous[tous.length - 1];
    const marqueurs: SerieCourbe['marqueurs'] = [];
    const vus = new Set<string>();
    const poser = (p: PointCourbe | undefined): void => {
      if (!p || vus.has(`${p.x}:${p.y}`)) return;
      vus.add(`${p.x}:${p.y}`);
      marqueurs.push({ ...p, rayon: RAYON_MARQUEUR });
    };
    poser(premier);
    // Un point isolé (entouré de valeurs absentes) n'a pas de ligne : sans marqueur il serait invisible.
    for (const g of segments) if (g.points.length === 1) poser(g.points[0]);
    poser(dernier);
    return {
      cle: s.cle, libelle: s.libelle, role: s.role,
      teinte: s.role === 'reference' ? TEINTES.reference : TEINTES.courante,
      tirets: s.role === 'prevision',
      segments, marqueurs,
      etiquetteFinale: cumul && dernier ? { x: arr(dernier.x + 10), y: arr(dernier.y + 4), texte: dernier.texte } : null,
    };
  });
  // Étiquettes finales voisines : au moins 14 px entre deux textes, sans sortir de la zone de tracé.
  const posees = series.flatMap((s) => (s.etiquetteFinale ? [s.etiquetteFinale] : [])).sort((u, v) => u.y - v.y);
  for (let i = 1; i < posees.length; i += 1) posees[i]!.y = arr(Math.max(posees[i]!.y, posees[i - 1]!.y + ECART_ETIQUETTES));
  const plancher = yBas + 4;
  const dernierePosee = posees[posees.length - 1];
  if (dernierePosee && dernierePosee.y > plancher) {
    dernierePosee.y = plancher;
    for (let i = posees.length - 2; i >= 0; i -= 1) posees[i]!.y = arr(Math.min(posees[i]!.y, posees[i + 1]!.y - ECART_ETIQUETTES));
  }

  const bandes = (e.bandes ?? []).map((b) => {
    const segments: { points: PointBande[]; d: string }[] = [];
    let courant: PointBande[] | null = null;
    for (let i = 0; i < n; i += 1) {
      const bas = b.basses[i];
      const haut = b.hautes[i];
      if (!present(bas) || !present(haut)) { courant = null; continue; }
      if (!courant) { courant = []; segments.push({ points: courant, d: '' }); }
      courant.push({ x: arr(ex(i)), yBas: arr(ey(Math.min(bas, haut))), yHaut: arr(ey(Math.max(bas, haut))) });
    }
    for (const g of segments) {
      const pts = g.points;
      // Un seul horizon lu : une bande étroite de 6 px, sinon la fourchette serait invisible.
      const [p0] = pts;
      g.d = pts.length === 1 && p0
        ? `M${arr(p0.x - 3)} ${p0.yHaut}H${arr(p0.x + 3)}V${p0.yBas}H${arr(p0.x - 3)}Z`
        : `${pts.map((p, k) => `${k === 0 ? 'M' : 'L'}${p.x} ${p.yHaut}`).join('')}${[...pts].reverse().map((p) => `L${p.x} ${p.yBas}`).join('')}Z`;
    }
    return { libelle: b.libelle, segments };
  });

  const legende: ItemLegende[] = e.series.length >= 2 ? e.series.map((s) => ({
    cle: s.cle, libelle: s.libelle,
    teinte: s.role === 'reference' ? TEINTES.reference : TEINTES.courante,
    motif: s.role === 'prevision' ? 'tirets' : 'plein', forme: 'barre',
  })) : [];
  for (const b of bandes) legende.push({ cle: `bande-${b.libelle}`, libelle: b.libelle, teinte: TEINTES.courante, motif: 'aplat', forme: 'carre' });

  const table = tableEquivalente({
    colonnes: e.series.map((s) => s.libelle),
    lignes: e.abscisses.map((a, i) => ({ libelle: a, cellules: e.series.map((s) => (present(s.valeurs[i]) ? formatUnite(e.unite, s.valeurs[i]!) : null)) })),
  });

  const faits: string[] = [];
  if (n > 0) faits.push(`de ${e.abscisses[0]} à ${e.abscisses[n - 1]}`);
  for (const s of series) {
    const tous = s.segments.flatMap((g) => g.points);
    const d = tous[tous.length - 1];
    faits.push(d ? `${s.libelle} ${d.texte} à ${d.abscisse}` : `${s.libelle} sans donnée`);
  }
  return {
    id: e.id, titre: e.titre, description: e.description,
    texteAlternatif: texteAlternatif({ type: cumul ? 'courbe cumulée' : 'courbe', titre: e.titre, faits }),
    largeur, hauteur, zoneTrace: { x: x0, y: yHaut, largeur: arr(largeurTrace), hauteur: yBas - yHaut }, yZero: arr(ey(0)),
    ticks: ticksY(dom.valeurs, ey, e.unite),
    abscisses: e.abscisses.map((a, i) => ({ libelle: a, x: arr(ex(i)), afficher: (n - 1 - i) % pas === 0 })),
    series, bandes, legende, cumul, table,
  };
}

// ───────────────────────── mini-courbe ─────────────────────────

export interface EntreeMiniCourbe { valeurs: readonly (number | null)[]; libelle: string; unite: UniteGraphique; largeur?: number; hauteur?: number }
export interface ModeleMiniCourbe {
  largeur: number; hauteur: number; ariaLabel: string;
  segments: { d: string; points: { x: number; y: number }[] }[];
  dernier: { x: number; y: number; rayon: number } | null;
}

export function modeleMiniCourbe(e: EntreeMiniCourbe): ModeleMiniCourbe {
  const largeur = e.largeur ?? 96;
  const hauteur = e.hauteur ?? 24;
  const bord = 3;
  const lues = e.valeurs.filter(present);
  const n = e.valeurs.length;
  const ey = echelleLineaire([Math.min(...lues), Math.max(...lues)], [hauteur - bord, bord]);
  const ex = (i: number): number => (n <= 1 ? largeur / 2 : bord + (i * (largeur - 2 * bord)) / (n - 1));
  const segments: ModeleMiniCourbe['segments'] = [];
  let courant: { x: number; y: number }[] | null = null;
  let dernier: ModeleMiniCourbe['dernier'] = null;
  e.valeurs.forEach((v, i) => {
    if (!present(v)) { courant = null; return; }
    const p = { x: arr(ex(i)), y: arr(ey(v)) };
    if (!courant) { courant = []; segments.push({ d: '', points: courant }); }
    courant.push(p);
    dernier = { ...p, rayon: 2 };
  });
  for (const s of segments) s.d = s.points.map((p, k) => `${k === 0 ? 'M' : 'L'}${p.x} ${p.y}`).join('');
  const premierLu = lues[0];
  const dernierLu = lues[lues.length - 1];
  const ariaLabel = premierLu === undefined || dernierLu === undefined
    ? `${e.libelle}, aucune donnée`
    : `${e.libelle} de ${formatUnite(e.unite, premierLu)} à ${formatUnite(e.unite, dernierLu)}`;
  return { largeur, hauteur, ariaLabel, segments, dernier };
}

// ───────────────────────── barres horizontales ─────────────────────────

export interface EntreeBarresHorizontales {
  id: string; titre: string; description: string; unite: UniteGraphique;
  lignes: readonly { cle: string; libelle: string; valeur: number | null; reference?: number | null; note?: string; href?: string }[];
  legende?: { courante: string; reference: string };
  max?: number;
}
export interface LigneBarres {
  cle: string; libelle: string; titreComplet: string | null; note: string | null; href: string | null; y: number; hauteur: number;
  courante: { x: number; y: number; largeur: number; hauteur: number; texte: string; valeur: number | null; teinte: string; motif: MotifMarque };
  reference: { x: number; y: number; largeur: number; hauteur: number; texte: string; valeur: number | null; teinte: string; motif: MotifMarque } | null;
}
export interface ModeleBarresHorizontales {
  id: string; titre: string; description: string; texteAlternatif: string; largeur: number; hauteur: number;
  xLibelle: number; xBarres: number; xValeur: number; maxEchelle: number;
  lignes: LigneBarres[]; legende: ItemLegende[]; liens: { href: string; libelle: string }[]; table: TableEquivalente;
}

export const LIGNE_HAUTEUR = 32;
export const BARRE_HAUTEUR = 8;
export const LIBELLE_MAX = 36;

export function tronquerLibelle(l: string, max = LIBELLE_MAX): { texte: string; complet: string | null } {
  const c = [...l];
  return c.length <= max ? { texte: l, complet: null } : { texte: `${c.slice(0, max - 1).join('').trimEnd()}…`, complet: l };
}

export function modeleBarresHorizontales(e: EntreeBarresHorizontales): ModeleBarresHorizontales {
  const largeur = 640;
  const xLibelle = 0;
  // Un libellé de 36 caractères en graisse 500 à 12 px mesure jusqu'à 250 px (mesuré en navigateur) : les barres commencent après.
  const xBarres = 296;
  const largeurBarres = 240;
  const xValeur = xBarres + largeurBarres + 12;
  const avecRef = e.legende !== undefined;
  const valeurs = e.lignes.flatMap((l) => (avecRef ? [l.valeur, l.reference ?? null] : [l.valeur])).filter(present);
  const plusGrande = Math.max(0, ...valeurs);
  const maxEchelle = e.max !== undefined && Number.isFinite(e.max) && e.max > 0 ? e.max : plusGrande > 0 ? plusGrande : 1;
  const ex = echelleLineaire([0, maxEchelle], [0, largeurBarres]);
  const haut = avecRef ? 2 * BARRE_HAUTEUR + 2 : BARRE_HAUTEUR;
  const lignes: LigneBarres[] = e.lignes.map((l, i) => {
    const y = i * LIGNE_HAUTEUR;
    const y1 = y + (LIGNE_HAUTEUR - haut) / 2;
    const t = tronquerLibelle(l.libelle);
    const barre = (v: number | null | undefined, yb: number, role: 'courante' | 'reference'): LigneBarres['courante'] => ({
      x: xBarres, y: yb, largeur: present(v) && v > 0 ? arr(Math.min(largeurBarres, ex(v))) : 0, hauteur: BARRE_HAUTEUR,
      texte: formatUnite(e.unite, v ?? null), valeur: v ?? null,
      teinte: role === 'reference' ? TEINTES.reference : TEINTES.courante, motif: role === 'reference' ? 'hachure' : 'plein',
    });
    return {
      cle: l.cle, libelle: t.texte, titreComplet: t.complet, note: l.note ?? null, href: l.href ?? null, y, hauteur: LIGNE_HAUTEUR,
      courante: barre(l.valeur, y1, 'courante'),
      reference: avecRef ? barre(l.reference ?? null, y1 + BARRE_HAUTEUR + 2, 'reference') : null,
    };
  });
  const legende: ItemLegende[] = e.legende
    ? [
      { cle: 'courante', libelle: e.legende.courante, teinte: TEINTES.courante, motif: 'plein', forme: 'carre' },
      { cle: 'reference', libelle: e.legende.reference, teinte: TEINTES.reference, motif: 'hachure', forme: 'carre' },
    ]
    : [];
  const aNotes = e.lignes.some((l) => l.note);
  const colonnes = [e.legende?.courante ?? 'Valeur', ...(avecRef ? [e.legende!.reference] : []), ...(aNotes ? ['Note'] : [])];
  const table = tableEquivalente({
    colonnes,
    lignes: e.lignes.map((l) => ({
      libelle: l.libelle,
      cellules: [present(l.valeur) ? formatUnite(e.unite, l.valeur) : null,
        ...(avecRef ? [present(l.reference) ? formatUnite(e.unite, l.reference) : null] : []),
        ...(aNotes ? [l.note ?? null] : [])],
    })),
  });
  const faits: string[] = [`${e.lignes.length} ${e.lignes.length > 1 ? 'lignes' : 'ligne'}`];
  const premiere = e.lignes[0];
  const derniere = e.lignes[e.lignes.length - 1];
  if (premiere) faits.push(`${premiere.libelle} ${formatUnite(e.unite, premiere.valeur)}`);
  if (derniere && e.lignes.length > 1) faits.push(`${derniere.libelle} ${formatUnite(e.unite, derniere.valeur)}`);
  return {
    id: e.id, titre: e.titre, description: e.description, texteAlternatif: texteAlternatif({ type: 'barres horizontales', titre: e.titre, faits }),
    largeur, hauteur: Math.max(1, e.lignes.length) * LIGNE_HAUTEUR, xLibelle, xBarres, xValeur, maxEchelle, lignes, legende,
    liens: e.lignes.filter((l) => l.href !== undefined).map((l) => ({ href: l.href!, libelle: l.libelle })), table,
  };
}

// ───────────────────────── carte de chaleur ─────────────────────────

export interface EntreeCarteChaleur {
  id: string; titre: string; description: string; colonnes: readonly string[];
  lignes: readonly { cle: string; libelle: string; taille: number; petite: boolean; valeurs: readonly (number | null)[] }[];
  unite: 'pourcent';
}
export interface CelluleChaleur {
  x: number; y: number; largeur: number; hauteur: number; valeur: number | null; texte: string;
  fond: string; couleurTexte: TexteChaleur | typeof TEXTE_PETITE; palier: number | null; hachuree: boolean;
}
export interface LigneChaleur { cle: string; libelle: string; mention: string | null; taille: number; tailleTexte: string; petite: boolean; y: number; cellules: CelluleChaleur[] }
export interface ModeleCarteChaleur {
  id: string; titre: string; description: string; texteAlternatif: string; largeur: number; hauteur: number;
  enTetes: { libelle: string; x: number }[]; xLibelle: number; xTaille: number; maxEchelle: number;
  lignes: LigneChaleur[]; echelle: { fond: string; texte: TexteChaleur; libelle: string }[]; table: TableEquivalente;
}

export const MENTION_PETITE = 'peu de clientes';
const CHALEUR = { libelle: 188, taille: 64, cellule: 56, hautLigne: 32, hautEntete: 28 } as const;

export function modeleCarteChaleur(e: EntreeCarteChaleur): ModeleCarteChaleur {
  const xLibelle = 0;
  const xTaille = CHALEUR.libelle;
  const xCellules = CHALEUR.libelle + CHALEUR.taille;
  // Colonne 0 = mois d'acquisition, toujours 100 % : elle n'entre pas dans l'échelle, sinon toute rétention réelle (5 à 25 %) tomberait aux deux paliers clairs.
  const lisibles = e.lignes.filter((l) => !l.petite).flatMap((l) => l.valeurs.slice(1)).filter(present);
  const maxEchelle = Math.max(0, ...lisibles);
  const lignes: LigneChaleur[] = e.lignes.map((l, i) => {
    const y = CHALEUR.hautEntete + i * CHALEUR.hautLigne;
    const cellules: CelluleChaleur[] = e.colonnes.map((_, c) => {
      const v = l.valeurs[c] ?? null;
      const x = xCellules + c * CHALEUR.cellule;
      const base = { x, y, largeur: CHALEUR.cellule, hauteur: CHALEUR.hautLigne };
      if (!present(v)) return { ...base, valeur: null, texte: '', fond: 'var(--canvas)', couleurTexte: 'var(--ink)', palier: null, hachuree: true };
      const texte = formatPourcent(v, { decimales: 0 });
      if (l.petite) return { ...base, valeur: v, texte, fond: FOND_PETITE, couleurTexte: TEXTE_PETITE, palier: null, hachuree: false };
      const t = teinteChaleur(v, maxEchelle)!;
      return { ...base, valeur: v, texte, fond: t.fond, couleurTexte: t.texte, palier: t.palier, hachuree: false };
    });
    return { cle: l.cle, libelle: l.libelle, mention: l.petite ? MENTION_PETITE : null, taille: l.taille, tailleTexte: formatNombre(l.taille), petite: l.petite, y, cellules };
  });
  const paliers = RAMPE_CHALEUR.length;
  // Bornes d'un palier : à l'unité de pourcent, ou à une décimale quand deux bornes voisines s'écriraient pareil (« 0 % à 0 % »). Rien de lisible : pas d'échelle.
  const bornes = Array.from({ length: paliers + 1 }, (_, p) => (p / paliers) * maxEchelle);
  const decimales = new Set(bornes.map((b) => formatPourcent(b, { decimales: 0 }))).size === bornes.length ? 0 : 1;
  const echelle = maxEchelle > 0 ? RAMPE_CHALEUR.map((fond, p) => {
    const t = teinteChaleur((p + 0.5) / paliers * maxEchelle, maxEchelle);
    return { fond, texte: (t?.texte ?? 'var(--ink)') as TexteChaleur, libelle: `${formatPourcent(bornes[p]!, { decimales })} à ${formatPourcent(bornes[p + 1]!, { decimales })}` };
  }) : [];
  const table = tableEquivalente({
    colonnes: ['Clientes', ...e.colonnes],
    lignes: e.lignes.map((l) => ({
      libelle: l.petite ? `${l.libelle} (${MENTION_PETITE})` : l.libelle,
      cellules: [formatNombre(l.taille), ...e.colonnes.map((_, c) => (present(l.valeurs[c]) ? formatPourcent(l.valeurs[c]!, { decimales: 0 }) : null))],
    })),
  });
  const premiere = e.lignes[0];
  const faits = [`${e.lignes.length} ${e.lignes.length > 1 ? 'groupes' : 'groupe'} sur ${e.colonnes.length} ${e.colonnes.length > 1 ? 'périodes' : 'période'}`];
  if (premiere) faits.push(`${premiere.libelle}, ${formatNombre(premiere.taille)} clientes, ${e.colonnes[0] ?? ''} ${present(premiere.valeurs[0]) ? formatPourcent(premiere.valeurs[0], { decimales: 0 }) : ABSENT}`);
  return {
    id: e.id, titre: e.titre, description: e.description, texteAlternatif: texteAlternatif({ type: 'carte de chaleur', titre: e.titre, faits }),
    largeur: xCellules + e.colonnes.length * CHALEUR.cellule, hauteur: CHALEUR.hautEntete + e.lignes.length * CHALEUR.hautLigne,
    enTetes: e.colonnes.map((libelle, c) => ({ libelle, x: xCellules + c * CHALEUR.cellule + CHALEUR.cellule / 2 })),
    xLibelle, xTaille, maxEchelle, lignes, echelle, table,
  };
}

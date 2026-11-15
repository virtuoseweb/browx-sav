// Modèles des graphiques (lot G) : jeux à solution connue (positions, hauteurs proportionnelles, `null` sans barre, mois partiel, courbe coupée, cumul,
// bandes), table équivalente identique au modèle cellule par cellule, texte alternatif sans mot interdit, légende toujours là pour deux séries.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { FINE, INSECABLE } from './formats.ts';
import { JEU_BARRES, JEU_CHALEUR, JEU_COURBE, JEU_LIGNES } from './jeux.ts';
import {
  cheminBarre, modeleBarresHorizontales, modeleBarresMensuelles, modeleCarteChaleur, modeleCourbe, modeleMiniCourbe, tableEquivalente, texteAlternatif,
  tronquerLibelle, type ModeleBarresMensuelles,
} from './modeles.ts';
import { trouverMotsInterdits } from '../mots-equipe.ts';

const propre = (t: string) => assert.deepEqual(trouverMotsInterdits(t), [], t);
const proche = (a: number, b: number, tol = 0.011) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);

describe('barres mensuelles', () => {
  const m = modeleBarresMensuelles(JEU_BARRES);
  const hauteurTrace = m.zoneTrace.hauteur;

  it('graduations : au plus six, zéro inclus, domaine partant de zéro, maximum ≥ plus grande valeur', () => {
    assert.ok(m.ticks.length <= 6);
    assert.equal(m.ticks[0]!.valeur, 0);
    const max = m.ticks[m.ticks.length - 1]!.valeur;
    assert.ok(max >= 400_000_00);
    // Ligne de zéro = bas de la zone de tracé : le domaine commence à 0 et non au minimum des valeurs.
    proche(m.yZero, m.zoneTrace.y + hauteurTrace);
    assert.equal(m.ticks[0]!.y, m.yZero);
  });
  it('hauteurs proportionnelles aux valeurs, ancrées à la ligne de zéro', () => {
    const max = m.ticks[m.ticks.length - 1]!.valeur;
    const b = m.mois[1]!.courante; // 200 000 €
    proche(b.hauteur, (200_000_00 / max) * hauteurTrace);
    proche(b.y + b.hauteur, m.yZero);
    const d = m.mois[3]!.courante; // 400 000 €
    proche(d.hauteur / b.hauteur, 2);
    const refMars = m.mois[2]!.reference!;
    proche(refMars.hauteur, (120_000_00 / max) * hauteurTrace);
  });
  it('un minimum bien supérieur à zéro ne relève pas la base (la plus petite barre garde sa proportion)', () => {
    const e = modeleBarresMensuelles({ ...JEU_BARRES, mois: [{ cle: '2026-01', valeur: 1000, reference: 1100 }, { cle: '2026-02', valeur: 1050, reference: 1000 }] });
    const max = e.ticks[e.ticks.length - 1]!.valeur;
    proche(e.mois[0]!.courante.hauteur, (1000 / max) * e.zoneTrace.hauteur);
    assert.ok(e.mois[0]!.courante.hauteur > e.mois[1]!.courante.hauteur * 0.9, 'barres de 1000 et 1050 presque égales');
  });
  it('une valeur null n’a pas de barre : hauteur 0, chemin vide, texte « – », jamais tracée comme 0', () => {
    const mars = m.mois[2]!;
    assert.equal(mars.courante.valeur, null);
    assert.equal(mars.courante.hauteur, 0);
    assert.equal(mars.courante.chemin, '');
    assert.equal(mars.courante.texte, '–');
    assert.equal(mars.donneeAbsente, true);
    const janvier = m.mois[0]!;
    assert.equal(janvier.reference!.valeur, null);
    assert.equal(janvier.reference!.hauteur, 0);
    // Une vraie valeur 0 reste une valeur : texte 0 €, pas « – ».
    const zero = modeleBarresMensuelles({ ...JEU_BARRES, mois: [{ cle: '2026-01', valeur: 0, reference: 5 }] });
    assert.equal(zero.mois[0]!.courante.valeur, 0);
    assert.equal(zero.mois[0]!.courante.texte, `0${FINE}€`);
  });
  it('la référence est toujours hachurée, la courante pleine, et le mois partiel pointillé', () => {
    assert.equal(m.mois[1]!.courante.motif, 'plein');
    assert.equal(m.mois[1]!.reference!.motif, 'hachure');
    assert.equal(m.mois[5]!.partiel, true);
    assert.equal(m.mois[5]!.courante.partiel, true);
    assert.equal(m.mois[5]!.courante.motif, 'pointille');
    assert.equal(m.mois[1]!.courante.partiel, false);
  });
  it('teintes : la référence ne reprend pas celle de la courante', () => {
    assert.notEqual(m.mois[1]!.courante.teinte, m.mois[1]!.reference!.teinte);
  });
  it('deux barres par mois séparées de 2 px, sans chevauchement, dans la bande du mois', () => {
    for (const mo of m.mois) {
      const c = mo.courante; const r = mo.reference!;
      proche(r.x - (c.x + c.largeur), 2);
      assert.ok(c.x >= mo.zone.x && r.x + r.largeur <= mo.zone.x + mo.zone.largeur + 0.01);
    }
  });
  it('sans référence : une seule barre par mois, légende à un item', () => {
    const e = modeleBarresMensuelles({ ...JEU_BARRES, legende: { courante: 'Ventes', reference: null } });
    assert.equal(e.mois[0]!.reference, null);
    assert.equal(e.legende.filter((l) => l.cle !== 'partiel').length, 1);
  });
  it('étiquette de valeur sur la dernière barre seulement', () => {
    const avec = m.mois.filter((x) => x.etiquetteValeur !== null);
    assert.equal(avec.length, 1);
    assert.equal(avec[0]!.cle, '2026-06');
    assert.equal(avec[0]!.etiquetteValeur!.texte, `250${FINE}000${FINE}€`);
  });
  it('l’étiquette de valeur se pose sur la dernière valeur lue quand le dernier mois est absent', () => {
    const e = modeleBarresMensuelles({ ...JEU_BARRES, mois: JEU_BARRES.mois.map((x, i) => (i === 5 ? { ...x, valeur: null } : x)) });
    const avec = e.mois.filter((x) => x.etiquetteValeur !== null);
    assert.equal(avec.length, 1);
    assert.equal(avec[0]!.cle, '2026-05');
  });
  it('un href est porté par la zone cliquable et par les deux barres ; sans href, null', () => {
    const avril = m.mois[3]!;
    assert.equal(avril.href, '/business/ventes?mois=2026-04');
    assert.equal(avril.courante.href, avril.href);
    assert.equal(avril.reference!.href, avril.href);
    assert.equal(avril.zone.hauteur, m.zoneTrace.hauteur, 'zone cliquable pleine hauteur');
    assert.equal(m.mois[0]!.href, null);
  });
  it('étiquettes de mois : toutes jusqu’à 13 mois, puis une sur deux en gardant le dernier', () => {
    assert.ok(m.mois.every((x) => x.afficherEtiquette));
    const cles = Array.from({ length: 18 }, (_, i) => `${2025 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`);
    const long = modeleBarresMensuelles({ ...JEU_BARRES, mois: cles.map((cle) => ({ cle, valeur: 1, reference: 1 })) });
    assert.equal(long.mois.filter((x) => x.afficherEtiquette).length, 9);
    assert.equal(long.mois[17]!.afficherEtiquette, true);
    assert.equal(long.mois[16]!.afficherEtiquette, false);
  });
  it('légende : deux séries nommées, plus « mois en cours » si un mois est partiel', () => {
    assert.deepEqual(m.legende.map((l) => l.libelle), ['Cette année', 'Année dernière', 'mois en cours']);
    assert.notEqual(m.legende[0]!.motif, m.legende[1]!.motif, 'distinction hors couleur');
    assert.equal(m.noteMoisEnCours, true);
  });
  it('valeurs négatives : domaine symétrique, barre vers le bas', () => {
    const e = modeleBarresMensuelles({ ...JEU_BARRES, unite: 'nombre', mois: [{ cle: '2026-01', valeur: -50, reference: 100 }] });
    const c = e.mois[0]!.courante;
    proche(c.y, e.yZero);
    assert.ok(c.hauteur > 0);
    assert.ok(e.yZero > e.zoneTrace.y && e.yZero < e.zoneTrace.y + e.zoneTrace.hauteur, 'ligne de zéro au milieu');
    assert.ok(e.ticks.some((t) => t.valeur < 0));
  });
  it('sans référence (légende null), une référence masquée ne compte pas dans le domaine vertical', () => {
    const e = modeleBarresMensuelles({ ...JEU_BARRES, unite: 'nombre', legende: { courante: 'Ventes', reference: null }, mois: [{ cle: '2026-01', valeur: 100, reference: 1_000_000 }, { cle: '2026-02', valeur: 50, reference: 900_000 }] });
    assert.equal(e.ticks[e.ticks.length - 1]!.valeur, 100);
    proche(e.mois[0]!.courante.hauteur, e.zoneTrace.hauteur);
  });
  it('donnée absente : vraie dès que la valeur OU la référence manque (avec référence), fausse si les deux sont lues', () => {
    assert.equal(m.mois[0]!.donneeAbsente, true, 'valeur lue, référence absente');
    assert.equal(m.mois[1]!.donneeAbsente, false);
    assert.equal(m.mois[2]!.donneeAbsente, true, 'valeur absente');
    const sans = modeleBarresMensuelles({ ...JEU_BARRES, legende: { courante: 'Ventes', reference: null } });
    assert.equal(sans.mois[0]!.donneeAbsente, false, 'sans référence, une référence null n’est pas une absence');
  });
  it('graduations de petites valeurs : jamais deux fois le même texte, décimales déduites du pas', () => {
    const t = (e: ReturnType<typeof modeleBarresMensuelles>) => e.ticks.map((x) => x.texte);
    const euros = modeleBarresMensuelles({ ...JEU_BARRES, mois: [{ cle: '2026-01', valeur: 150, reference: null }] });
    assert.equal(new Set(t(euros)).size, euros.ticks.length, t(euros).join(' | '));
    const pct = modeleBarresMensuelles({ ...JEU_BARRES, unite: 'pourcent', mois: [{ cle: '2026-01', valeur: 0.004, reference: null }] });
    assert.equal(new Set(t(pct)).size, pct.ticks.length, t(pct).join(' | '));
    const gros = modeleBarresMensuelles(JEU_BARRES);
    assert.ok(!t(gros).some((x) => /,\d/.test(x.replace(/k€|M€/, '')) && !/[kM]€/.test(x)), 'grands montants : pas de décimales superflues');
  });
  it('aucune valeur lue : aucune graduation chiffrée, la ligne de zéro reste tracée', () => {
    const vide = modeleBarresMensuelles({ ...JEU_BARRES, mois: [{ cle: '2026-01', valeur: null, reference: null }, { cle: '2026-02', valeur: null, reference: null }] });
    assert.deepEqual(vide.ticks, []);
    assert.ok(Number.isFinite(vide.yZero));
    const vc = modeleCourbe({ ...JEU_COURBE, series: [{ cle: 'a', libelle: 'A', role: 'courante', valeurs: [null, null, null, null] }] });
    assert.deepEqual(vc.ticks, []);
  });
  it('étiquettes de mois au-delà de 12 mois : l’année figure sur la première étiquette écrite et à chaque changement d’année (13 mois : aucune étiquette en double)', () => {
    const cles = Array.from({ length: 24 }, (_, i) => `${2025 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`);
    const long = modeleBarresMensuelles({ ...JEU_BARRES, mois: cles.map((cle) => ({ cle, valeur: 1, reference: 1 })) });
    const ecrites = long.mois.filter((x) => x.afficherEtiquette).map((x) => x.libelleCourt);
    assert.match(ecrites[0]!, /\s2025$/);
    assert.equal(ecrites.filter((x) => /\s20\d\d$/.test(x)).length, 2, ecrites.join(','));
    const treize = modeleBarresMensuelles({ ...JEU_BARRES, mois: ['2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10'].map((cle) => ({ cle, valeur: 1, reference: 1 })) });
    const e13 = treize.mois.filter((x) => x.afficherEtiquette).map((x) => x.libelleCourt);
    assert.equal(new Set(e13).size, e13.length, e13.join(','));
    assert.ok(m.mois.every((x) => !/\d{4}/.test(x.libelleCourt)), 'sur une année, aucune année dans les étiquettes');
  });
  it('liens : la liste sous la figure reprend chaque href avec le libellé du mois ; vide sans href', () => {
    assert.deepEqual(m.liens, [{ href: '/business/ventes?mois=2026-04', libelle: `avril${INSECABLE}2026` }]);
    const sans = modeleBarresMensuelles({ ...JEU_BARRES, mois: JEU_BARRES.mois.map((x) => ({ cle: x.cle, valeur: x.valeur, reference: x.reference })) });
    assert.deepEqual(sans.liens, []);
  });
  it('chemin : sommet arrondi de 4 px seulement, base carrée', () => {
    const d = cheminBarre({ x: 10, y: 20, largeur: 20, hauteur: 50 });
    assert.equal(d, 'M10 70V24Q10 20 14 20H26Q30 20 30 24V70Z');
    assert.equal(cheminBarre({ x: 0, y: 0, largeur: 10, hauteur: 0 }), '');
    const petite = cheminBarre({ x: 0, y: 0, largeur: 20, hauteur: 2 });
    assert.match(petite, /^M0 2V2Q/, 'rayon réduit à la hauteur d’une très petite barre');
  });
});

describe('table équivalente', () => {
  it('chaque cellule de la table est le texte de la marque du graphique, cellule par cellule', () => {
    const m: ModeleBarresMensuelles = modeleBarresMensuelles(JEU_BARRES);
    assert.deepEqual(m.table.colonnes, ['Cette année', 'Année dernière']);
    assert.equal(m.table.lignes.length, m.mois.length);
    m.mois.forEach((mo, i) => {
      const l = m.table.lignes[i]!;
      assert.equal(l.cellules[0], mo.courante.valeur === null ? '–' : mo.courante.texte);
      assert.equal(l.cellules[1], mo.reference!.valeur === null ? '–' : mo.reference!.texte);
      assert.ok(l.libelle.startsWith(mo.libelle));
    });
    assert.equal(m.table.lignes[5]!.libelle, `juin 2026 (mois en cours)`);
  });
  it('tableEquivalente : null devient « – », rien d’autre ne change', () => {
    const t = tableEquivalente({ colonnes: ['A', 'B'], lignes: [{ libelle: 'x', cellules: ['1', null] }] });
    assert.deepEqual(t, { colonnes: ['A', 'B'], lignes: [{ libelle: 'x', cellules: ['1', '–'] }] });
  });
  it('courbe : même contrat, valeurs absentes en « – »', () => {
    const c = modeleCourbe(JEU_COURBE);
    assert.deepEqual(c.table.colonnes, ['Cette année', 'Année dernière']);
    assert.deepEqual(c.table.lignes.map((l) => l.cellules), [['10', '5'], ['20', '15'], ['–', '25'], ['50', '35']]);
    c.series.forEach((s, k) => {
      s.segments.flatMap((g) => g.points).forEach((p) => {
        const i = JEU_COURBE.abscisses.indexOf(p.abscisse);
        assert.equal(c.table.lignes[i]!.cellules[k], p.texte);
      });
    });
  });
  it('barres horizontales : colonnes, notes et valeurs absentes', () => {
    const h = modeleBarresHorizontales(JEU_LIGNES);
    assert.deepEqual(h.table.colonnes, ['Cette période', 'Période précédente', 'Note']);
    assert.deepEqual(h.table.lignes.map((l) => l.cellules), [['100', '50', '–'], ['50', '–', '–'], ['–', '20', 'nouveau']]);
    h.lignes.forEach((l, i) => assert.equal(h.table.lignes[i]!.cellules[0], l.courante.valeur === null ? '–' : l.courante.texte));
  });
  it('carte de chaleur : taille puis valeurs, cellule absente « – », petite cohorte mentionnée', () => {
    const c = modeleCarteChaleur(JEU_CHALEUR);
    assert.deepEqual(c.table.colonnes, ['Clientes', 'Mois 0', 'Mois 1', 'Mois 2']);
    assert.deepEqual(c.table.lignes[1]!.cellules, ['150', `100${FINE}%`, `10${FINE}%`, '–']);
    assert.match(c.table.lignes[2]!.libelle, /\(peu de clientes\)$/);
    c.lignes.forEach((l, i) => l.cellules.forEach((ce, j) => assert.equal(c.table.lignes[i]!.cellules[j + 1], ce.valeur === null ? '–' : ce.texte)));
  });
});

describe('courbe', () => {
  const c = modeleCourbe(JEU_COURBE);
  const courante = c.series[0]!;
  const reference = c.series[1]!;
  it('un null coupe la ligne : deux segments, aucun trait à travers le trou', () => {
    assert.equal(courante.segments.length, 2);
    assert.deepEqual(courante.segments.map((g) => g.points.length), [2, 1]);
    assert.equal(reference.segments.length, 1);
    for (const s of c.series) for (const g of s.segments) assert.equal((g.d.match(/M/g) ?? []).length, 1, 'un seul départ par segment');
    assert.doesNotMatch(courante.segments[0]!.d, /L.*L/, 'le premier segment ne contient que deux points');
  });
  it('un seul axe vertical : la position suit la valeur sur la même échelle pour les deux séries', () => {
    const pc = courante.segments[0]!.points[1]!; // 20
    const pr = reference.segments[0]!.points[1]!; // 15
    assert.ok(pc.y < pr.y, 'plus grand = plus haut');
    const p10 = courante.segments[0]!.points[0]!; const p5 = reference.segments[0]!.points[0]!;
    proche((p10.y - pc.y) / (p5.y - pr.y), 1, 0.01); // 10→20 et 5→15 : même écart, même échelle
    assert.ok(c.ticks.length <= 6 && c.ticks[0]!.valeur === 0);
  });
  it('marqueurs de 8 px aux extrémités et au dernier point, point isolé marqué', () => {
    assert.ok(courante.marqueurs.every((p) => p.rayon === 4));
    const xs = courante.marqueurs.map((p) => p.abscisse);
    assert.deepEqual(xs, ['janv.', 'avr.']);
    const isole = modeleCourbe({ ...JEU_COURBE, series: [{ cle: 'a', libelle: 'A', role: 'courante', valeurs: [1, null, 3, null, 5] }], abscisses: ['a', 'b', 'c', 'd', 'e'], cumul: false });
    assert.deepEqual(isole.series[0]!.marqueurs.map((p) => p.abscisse), ['a', 'c', 'e']);
  });
  it('cumul : étiquette directe au dernier point de chaque série ; sans cumul, aucune', () => {
    assert.equal(courante.etiquetteFinale!.texte, '50');
    assert.equal(reference.etiquetteFinale!.texte, '35');
    const sans = modeleCourbe({ ...JEU_COURBE, cumul: false });
    assert.ok(sans.series.every((s) => s.etiquetteFinale === null));
    assert.ok(c.largeur - courante.etiquetteFinale!.x > 40, 'la place pour l’étiquette existe');
  });
  it('prévision en tirets, référence grise, courante bleue', () => {
    const p = modeleCourbe({ ...JEU_COURBE, series: [...JEU_COURBE.series, { cle: 'p', libelle: 'Prévision', role: 'prevision', valeurs: [null, null, null, 60] }] });
    assert.deepEqual(p.series.map((s) => s.tirets), [false, false, true]);
    assert.notEqual(p.series[0]!.teinte, p.series[1]!.teinte);
    assert.ok(p.legende.length >= 3);
  });
  it('bandes : une aire entre deux séries (basses et hautes) qui varie par abscisse, coupée par un null, sur la même échelle verticale', () => {
    const b = modeleCourbe({ ...JEU_COURBE, bandes: [{ libelle: 'fourchette des scénarios', basses: [null, 20, 30, 40], hautes: [null, 30, null, 70] }] });
    assert.equal(b.bandes.length, 1);
    // Seule l'abscisse 1 a les deux bornes lues, puis l'abscisse 3 : deux morceaux d'un point chacun, aucune aire tracée à travers le trou.
    assert.equal(b.bandes[0]!.segments.length, 2);
    const plein = modeleCourbe({ ...JEU_COURBE, bandes: [{ libelle: 'f', basses: [10, 20, 30, 40], hautes: [20, 30, 45, 70] }] }).bandes[0]!;
    assert.equal(plein.segments.length, 1);
    const pts = plein.segments[0]!.points;
    assert.equal(pts.length, 4);
    pts.forEach((p, i) => { proche(p.x, b.abscisses[i]!.x); assert.ok(p.yHaut < p.yBas, 'la borne haute est au-dessus de la basse'); });
    // Hauteur de la fourchette variable par horizon : 10 à l'abscisse 0, 30 à l'abscisse 3.
    assert.ok(pts[3]!.yBas - pts[3]!.yHaut > (pts[0]!.yBas - pts[0]!.yHaut) * 2.5);
    // Même échelle que la courbe : la borne haute 70 est un point de la même échelle que la série (valeur 50 plus bas).
    const courante = modeleCourbe({ ...JEU_COURBE, bandes: [{ libelle: 'f', basses: [10, 20, 30, 40], hautes: [20, 30, 45, 70] }] }).series[0]!;
    assert.ok(pts[3]!.yHaut < courante.segments[1]!.points[0]!.y, '70 est tracé plus haut que 50');
    assert.match(plein.segments[0]!.d, /^M.*Z$/);
    assert.ok(b.legende.some((l) => l.libelle === 'fourchette des scénarios'));
  });
  it('bandes : une borne absente ne trace rien ; le domaine inclut les bornes hautes', () => {
    const vide = modeleCourbe({ ...JEU_COURBE, bandes: [{ libelle: 'f', basses: [null, null, null, null], hautes: [10, 10, 10, 10] }] });
    assert.deepEqual(vide.bandes[0]!.segments, []);
    const haut = modeleCourbe({ ...JEU_COURBE, bandes: [{ libelle: 'f', basses: [1, 1, 1, 1], hautes: [1000, 1000, 1000, 1000] }] });
    assert.ok(haut.ticks[haut.ticks.length - 1]!.valeur >= 1000);
  });
  it('cumul : deux étiquettes finales voisines sont écartées d’au moins 14 px, dans la zone de tracé', () => {
    const proches = modeleCourbe({ ...JEU_COURBE, series: [
      { cle: 'a', libelle: 'A', role: 'courante', valeurs: [10, 20, 30, 50] }, { cle: 'b', libelle: 'B', role: 'reference', valeurs: [10, 20, 30, 49] },
      { cle: 'c', libelle: 'C', role: 'prevision', valeurs: [null, null, null, 50] },
    ] });
    const ys = proches.series.map((x) => x.etiquetteFinale!.y).sort((u, v) => u - v);
    for (let i = 1; i < ys.length; i += 1) assert.ok(ys[i]! - ys[i - 1]! >= 14 - 0.01, ys.join(','));
    assert.ok(ys[ys.length - 1]! <= proches.zoneTrace.y + proches.zoneTrace.hauteur + 4 + 0.01, 'reste dans la zone');
    const loin = modeleCourbe(JEU_COURBE);
    assert.equal(loin.series[0]!.etiquetteFinale!.y, loin.series[0]!.segments[1]!.points[0]!.y + 4, 'des étiquettes déjà écartées ne bougent pas');
  });
  it('deux séries : légende présente avec leurs deux noms ; une seule série : aucune légende', () => {
    assert.deepEqual(c.legende.map((l) => l.libelle), ['Cette année', 'Année dernière']);
    const une = modeleCourbe({ ...JEU_COURBE, series: [JEU_COURBE.series[0]!] });
    assert.deepEqual(une.legende, []);
  });
  it('une abscisse seule est centrée ; aucune abscisse ne casse', () => {
    const u = modeleCourbe({ ...JEU_COURBE, abscisses: ['a'], series: [{ cle: 'a', libelle: 'A', role: 'courante', valeurs: [3] }] });
    assert.equal(u.series[0]!.marqueurs.length, 1);
    assert.ok(Number.isFinite(u.series[0]!.marqueurs[0]!.x));
    const v = modeleCourbe({ ...JEU_COURBE, abscisses: [], series: [{ cle: 'a', libelle: 'A', role: 'courante', valeurs: [] }] });
    assert.equal(v.series[0]!.segments.length, 0);
  });
});

describe('mini-courbe', () => {
  it('96 × 24 par défaut, dernière valeur marquée, aria-label « de X à Y »', () => {
    const m = modeleMiniCourbe({ valeurs: [1, 2, 3, 5], libelle: 'Commandes', unite: 'nombre' });
    assert.equal(m.largeur, 96);
    assert.equal(m.hauteur, 24);
    assert.equal(m.ariaLabel, 'Commandes de 1 à 5');
    assert.equal(m.dernier!.x, m.segments[0]!.points[3]!.x);
    assert.ok(m.segments[0]!.points[3]!.y < m.segments[0]!.points[0]!.y);
  });
  it('un null coupe le trait, jamais un zéro ; aucune donnée : phrase honnête ; valeurs égales : milieu', () => {
    const m = modeleMiniCourbe({ valeurs: [1, null, 3], libelle: 'x', unite: 'nombre' });
    assert.equal(m.segments.length, 2);
    assert.equal(modeleMiniCourbe({ valeurs: [null, null], libelle: 'Colis', unite: 'nombre' }).ariaLabel, 'Colis, aucune donnée');
    const p = modeleMiniCourbe({ valeurs: [4, 4, 4], libelle: 'x', unite: 'nombre' });
    assert.equal(p.segments[0]!.points[0]!.y, 12);
  });
  it('montants : « de 1 000 € à 2 000 € »', () => {
    assert.equal(modeleMiniCourbe({ valeurs: [100_000, 200_000], libelle: 'Ventes', unite: 'euros' }).ariaLabel, `Ventes de 1${FINE}000${FINE}€ à 2${FINE}000${FINE}€`);
  });
});

describe('barres horizontales', () => {
  const h = modeleBarresHorizontales(JEU_LIGNES);
  it('lignes de 32 px, barre de 8 px, longueurs proportionnelles sur un max commun', () => {
    assert.equal(h.lignes[0]!.hauteur, 32);
    assert.equal(h.lignes[1]!.y, 32);
    assert.equal(h.lignes[0]!.courante.hauteur, 8);
    proche(h.lignes[1]!.courante.largeur * 2, h.lignes[0]!.courante.largeur);
    assert.equal(h.maxEchelle, 100);
    const commun = modeleBarresHorizontales({ ...JEU_LIGNES, max: 200 });
    proche(commun.lignes[0]!.courante.largeur * 2, h.lignes[0]!.courante.largeur);
  });
  it('null : pas de barre, texte « – » ; référence hachurée ; ligne cliquable seulement avec href', () => {
    assert.equal(h.lignes[2]!.courante.largeur, 0);
    assert.equal(h.lignes[2]!.courante.texte, '–');
    assert.equal(h.lignes[0]!.reference!.motif, 'hachure');
    assert.equal(h.lignes[1]!.reference!.largeur, 0);
    assert.equal(h.lignes[0]!.href, '/business/produits/a');
    assert.equal(h.lignes[1]!.href, null);
  });
  it('libellé tronqué à 36 caractères avec le texte complet conservé', () => {
    const court = tronquerLibelle('a'.repeat(36));
    assert.deepEqual(court, { texte: 'a'.repeat(36), complet: null });
    const long = tronquerLibelle('b'.repeat(40));
    assert.equal([...long.texte].length, 36);
    assert.ok(long.texte.endsWith('…'));
    assert.equal(long.complet, 'b'.repeat(40));
    const m = modeleBarresHorizontales({ ...JEU_LIGNES, lignes: [{ cle: 'x', libelle: 'c'.repeat(50), valeur: 1 }] });
    assert.equal(m.lignes[0]!.titreComplet, 'c'.repeat(50));
  });
  it('sans référence : légende vide, une seule barre ; max absent et valeurs nulles : échelle 1', () => {
    const s = modeleBarresHorizontales({ ...JEU_LIGNES, legende: undefined, lignes: [{ cle: 'a', libelle: 'A', valeur: 0 }] });
    assert.deepEqual(s.legende, []);
    assert.equal(s.lignes[0]!.reference, null);
    assert.equal(s.maxEchelle, 1);
  });
  it('deux séries : légende présente avec les deux noms et les mêmes motifs que les barres (hors couleur)', () => {
    assert.deepEqual(h.legende.map((l) => l.libelle), ['Cette période', 'Période précédente']);
    assert.equal(h.legende[1]!.motif, 'hachure');
    assert.equal(h.legende[1]!.motif, h.lignes[0]!.reference!.motif);
    assert.equal(h.legende[0]!.motif, h.lignes[0]!.courante.motif);
    assert.notEqual(h.legende[0]!.motif, h.legende[1]!.motif);
  });
  it('le libellé le plus long (36 caractères) tient avant les barres : au moins 290 px réservés, valeurs écrites dans la largeur', () => {
    assert.ok(h.xBarres >= 290, String(h.xBarres));
    assert.ok(h.xValeur + 90 <= h.largeur, 'la plus longue valeur écrite reste dans le dessin');
  });
  it('liens : un par ligne avec href, libellé complet', () => {
    assert.deepEqual(h.liens, [{ href: '/business/produits/a', libelle: 'Produit A' }]);
    const long = modeleBarresHorizontales({ ...JEU_LIGNES, lignes: [{ cle: 'x', libelle: 'c'.repeat(50), valeur: 1, href: '/x' }] });
    assert.equal(long.liens[0]!.libelle, 'c'.repeat(50));
  });
});

describe('carte de chaleur', () => {
  const c = modeleCarteChaleur(JEU_CHALEUR);
  it('la valeur est écrite dans chaque cellule lue ; cellule absente hachurée et vide', () => {
    const l0 = c.lignes[0]!;
    assert.deepEqual(l0.cellules.map((x) => x.texte), [`100${FINE}%`, `20${FINE}%`, `10${FINE}%`]);
    const absente = c.lignes[1]!.cellules[2]!;
    assert.equal(absente.hachuree, true);
    assert.equal(absente.texte, '');
    assert.equal(absente.palier, null);
    assert.equal(l0.cellules[0]!.hachuree, false);
  });
  it('palier et texte suivent la valeur ; max pris sur les lignes lisibles seulement', () => {
    assert.equal(c.maxEchelle, 0.2);
    assert.equal(c.lignes[0]!.cellules[0]!.palier, 4);
    assert.equal(c.lignes[0]!.cellules[0]!.couleurTexte, 'var(--on-ink)');
    assert.equal(c.lignes[0]!.cellules[2]!.palier, 2);
    assert.equal(c.lignes[0]!.cellules[2]!.couleurTexte, 'var(--ink)');
    const sansPetite = modeleCarteChaleur({ ...JEU_CHALEUR, lignes: [{ cle: 'p', libelle: 'p', taille: 3, petite: true, valeurs: [1, 0.9] }, { cle: 'q', libelle: 'q', taille: 100, petite: false, valeurs: [1, 0.2] }], colonnes: ['M0', 'M1'] });
    assert.equal(sansPetite.maxEchelle, 0.2, 'une petite cohorte à 90 % n’écrase pas l’échelle');
    assert.equal(sansPetite.lignes[1]!.cellules[1]!.palier, 4);
  });
  it('ligne petite : grisée, mention « peu de clientes », aucun palier de rampe', () => {
    const p = c.lignes[2]!;
    assert.equal(p.petite, true);
    assert.equal(p.mention, 'peu de clientes');
    assert.ok(p.cellules.every((x) => x.palier === null && !x.hachuree && x.texte !== ''));
    assert.equal(c.lignes[0]!.mention, null);
  });
  it('échelle de lecture : cinq paliers du clair au foncé, bornes en pourcentage', () => {
    assert.equal(c.echelle.length, 5);
    assert.equal(c.echelle[0]!.libelle, `0${FINE}% à 4${FINE}%`);
    assert.equal(c.echelle[4]!.libelle, `16${FINE}% à 20${FINE}%`);
  });
  it('échelle sur les colonnes k ≥ 1 : le mois d’acquisition (k = 0, toujours 100 %) n’écrase pas la rampe', () => {
    const r = modeleCarteChaleur({ ...JEU_CHALEUR, colonnes: ['M0', 'M1', 'M2', 'M3', 'M4'], lignes: [
      { cle: 'a', libelle: 'a', taille: 100, petite: false, valeurs: [1, 0.18, 0.12, 0.09, 0.07] },
      { cle: 'b', libelle: 'b', taille: 100, petite: false, valeurs: [1, 0.22, 0.15, 0.1, null] },
    ] });
    assert.equal(r.maxEchelle, 0.22);
    const paliers = r.lignes.flatMap((l) => l.cellules.slice(1).map((x) => x.palier)).filter((p): p is number => p !== null);
    assert.ok(new Set(paliers).size >= 4, paliers.join(','));
    assert.equal(Math.max(...paliers), 4);
    assert.equal(r.lignes[0]!.cellules[0]!.palier, 4, 'la colonne d’acquisition prend le palier le plus foncé');
  });
  it('échelle vide quand aucune valeur ne se lit au-delà de k = 0 ; sinon jamais deux bornes identiques', () => {
    const rien = modeleCarteChaleur({ ...JEU_CHALEUR, colonnes: ['M0'], lignes: [{ cle: 'a', libelle: 'a', taille: 100, petite: false, valeurs: [1] }] });
    assert.deepEqual(rien.echelle, []);
    const petite = modeleCarteChaleur({ ...JEU_CHALEUR, lignes: [{ cle: 'a', libelle: 'a', taille: 100, petite: true, valeurs: [1, 0.5, 0.4] }] });
    assert.deepEqual(petite.echelle, [], 'une seule ligne petite : rien de lisible');
    const fin = modeleCarteChaleur({ ...JEU_CHALEUR, colonnes: ['M0', 'M1'], lignes: [{ cle: 'a', libelle: 'a', taille: 100, petite: false, valeurs: [1, 0.03] }] });
    for (const e of fin.echelle) { const [de, a] = e.libelle.split(' à '); assert.notEqual(de, a, e.libelle); }
  });
  it('géométrie : cellules alignées sous leurs en-têtes', () => {
    c.lignes[0]!.cellules.forEach((ce, j) => proche(ce.x + ce.largeur / 2, c.enTetes[j]!.x));
    assert.ok(c.largeur >= c.lignes[0]!.cellules[2]!.x + 56);
  });
});

describe('textes alternatifs', () => {
  it('une phrase de fait avec les valeurs, jamais « graphique de » seul', () => {
    const t = modeleBarresMensuelles(JEU_BARRES).texteAlternatif;
    assert.match(t, /^Barres\s:\sventes TTC par mois, de janvier\s2026 à juin\s2026, dernier mois 250\s000\s€ \(mois en cours\), mois précédent 300\s000\s€\.$/u);
    assert.doesNotMatch(t, /^graphique/i);
  });
  it('le dernier mois absent est dit « sans donnée » (jamais 0), et le dernier mois lu porte la valeur', () => {
    const t = modeleBarresMensuelles({ ...JEU_BARRES, mois: JEU_BARRES.mois.map((x, i) => (i === 5 ? { ...x, valeur: null } : x)) }).texteAlternatif;
    assert.match(t, /dernier mois sans donnée, dernier mois lu mai\s2026 300\s000\s€\.$/u);
    assert.doesNotMatch(t, /dernier mois –/);
  });
  it('un mois en cours (partiel) est dit tel quel : pas de chute fantôme du dernier mois', () => {
    const t = modeleBarresMensuelles({ ...JEU_BARRES, mois: [{ cle: '2026-10', valeur: 410_000_00, reference: null }, { cle: '2026-11', valeur: 90_000_00, reference: null, partiel: true }] }).texteAlternatif;
    assert.match(t, /dernier mois 90\s000\s€ \(mois en cours\), mois précédent 410\s000\s€\.$/u);
    const lu = modeleBarresMensuelles({ ...JEU_BARRES, mois: [{ cle: '2026-10', valeur: 410_000_00, reference: null }, { cle: '2026-11', valeur: 90_000_00, reference: null, partiel: true }, { cle: '2026-12', valeur: null, reference: null }] }).texteAlternatif;
    assert.match(lu, /dernier mois sans donnée, dernier mois lu novembre\s2026 90\s000\s€ \(mois en cours\)\.$/u);
  });
  it('texteAlternatif : type en capitale, deux-points avec espace fine, faits vides ignorés', () => {
    assert.equal(texteAlternatif({ type: 'courbe', titre: 'Ventes', faits: ['a 1', ' ', 'b 2'] }), `Courbe : ventes, a 1, b 2.`);
    assert.equal(texteAlternatif({ type: 'barres', titre: 'ROI net', faits: [] }), `Barres : ROI net.`, 'sigle conservé');
  });
  it('aucun texte généré ne contient un mot interdit pour l’équipe', () => {
    const textes = [
      modeleBarresMensuelles(JEU_BARRES).texteAlternatif, modeleCourbe(JEU_COURBE).texteAlternatif, modeleBarresHorizontales(JEU_LIGNES).texteAlternatif,
      modeleCarteChaleur(JEU_CHALEUR).texteAlternatif, modeleMiniCourbe({ valeurs: [1, 2], libelle: 'Commandes', unite: 'nombre' }).ariaLabel,
    ];
    const m = modeleBarresMensuelles(JEU_BARRES);
    textes.push(...m.legende.map((l) => l.libelle), ...m.ticks.map((t) => t.texte), ...m.table.lignes.flatMap((l) => [l.libelle, ...l.cellules]));
    const c = modeleCarteChaleur(JEU_CHALEUR);
    textes.push(...c.echelle.map((x) => x.libelle), ...c.lignes.map((l) => l.mention ?? ''), ...c.table.lignes.flatMap((l) => [l.libelle, ...l.cellules]));
    for (const t of textes) propre(t);
    for (const t of textes) assert.doesNotMatch(t, / [:;!?»%]|« |\d (h|min|€|%)/u, `espace ordinaire mal placée : ${t}`);
  });
  it('aucun tiret cadratin dans les textes générés', () => {
    const m = modeleBarresMensuelles(JEU_BARRES);
    for (const t of [m.texteAlternatif, ...m.table.lignes.flatMap((l) => l.cellules)]) assert.doesNotMatch(t, /\u2014/);
  });
});

describe('composants minces (lecture statique des .tsx : node ne lit pas le JSX)', () => {
  const dossier = new URL('../../components/graphiques/', import.meta.url);
  const fichiers = readdirSync(dossier).filter((f) => f.endsWith('.tsx'));
  const source = (f: string) => readFileSync(new URL(f, dossier), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  it('sept composants présents', () => {
    assert.deepEqual(fichiers.sort(), ['barres-horizontales.tsx', 'barres-mensuelles.tsx', 'carte-chaleur.tsx', 'courbe.tsx', 'legende.tsx', 'mini-courbe.tsx', 'table-donnees.tsx']);
  });
  it('aucun script client, aucun état, aucun HTML injecté, aucun foreignObject, aucun style en ligne, aucune bibliothèque', () => {
    for (const f of fichiers) {
      const s = source(f);
      assert.doesNotMatch(s, /['"]use client['"]|useState|useEffect|dangerouslySetInnerHTML|foreignObject|style=\{|style="/, f);
      for (const m of s.matchAll(/^import .* from '([^']+)'/gm)) assert.match(m[1]!, /^(\.\.?\/|react$)/, `${f} importe ${m[1]}`);
    }
  });
  it('figures : figure, figcaption, role img, aria-labelledby, table équivalente et feuille importée', () => {
    for (const f of ['barres-horizontales.tsx', 'barres-mensuelles.tsx', 'carte-chaleur.tsx', 'courbe.tsx']) {
      const s = source(f);
      assert.match(s, /<figure[\s>]/, f);
      assert.match(s, /<figcaption/, f);
      assert.match(s, /role="img"/, f);
      assert.match(s, /aria-labelledby=\{`\$\{p\.id\}-titre \$\{p\.id\}-description \$\{p\.id\}-alt`\}/, `${f} : aria-labelledby = titre, description, texte alternatif`);
      assert.match(s, /<TableDonnees/, f);
      assert.match(s, /import '\.\/graphiques\.css'/, f);
    }
    assert.match(source('mini-courbe.tsx'), /role="img"[^>]*aria-label=\{m\.ariaLabel\}|aria-label=\{m\.ariaLabel\}/);
    const t = source('table-donnees.tsx');
    assert.match(t, /<details/);
    assert.match(t, /<summary>Voir les chiffres<\/summary>/);
    assert.match(t, /<caption>/);
    assert.match(t, /scope="col"/);
    assert.match(t, /scope="row"/);
  });
  it('aucun lien dans le dessin role="img" lisible par un lecteur d’écran : liens du SVG masqués et hors tabulation, liste de liens sous la figure', () => {
    for (const f of ['barres-horizontales.tsx', 'barres-mensuelles.tsx']) {
      const s = source(f);
      const lien = /<a key=\{[^}]+\} className="graph-lien"[^>]*>/.exec(s);
      assert.ok(lien, f);
      assert.match(lien[0], /aria-hidden="true"/, f);
      assert.match(lien[0], /tabIndex=\{-1\}/, f);
      assert.doesNotMatch(lien[0], /aria-label/, f);
      assert.match(s, /<ul className="graph-liens"/, `${f} : liste de liens sous la figure`);
      assert.match(s, /m\.liens\.map/, f);
    }
  });
  it('table de données : clés React par index, jamais par libellé (deux libellés identiques)', () => {
    const s = source('table-donnees.tsx');
    assert.doesNotMatch(s, /key=\{c\}|key=\{l\.libelle\}/);
    assert.match(s, /key=\{`c\$\{/);
    assert.match(s, /key=\{`l\$\{/);
  });
  it('la feuille : une règle pour la liste de liens', () => {
    assert.match(readFileSync(new URL('graphiques.css', dossier), 'utf8'), /\.graph-liens\b/);
  });
  it('les composants posent le modèle : ils appellent leur modèle et ne calculent pas d’échelle', () => {
    for (const [f, fn] of [['barres-mensuelles.tsx', 'modeleBarresMensuelles'], ['courbe.tsx', 'modeleCourbe'], ['mini-courbe.tsx', 'modeleMiniCourbe'], ['barres-horizontales.tsx', 'modeleBarresHorizontales'], ['carte-chaleur.tsx', 'modeleCarteChaleur']] as const) {
      const s = source(f);
      assert.match(s, new RegExp(`${fn}\\(`), f);
      assert.doesNotMatch(s, /echelleLineaire|graduations|Math\.(min|max|round)/, f);
    }
  });
  it('la feuille n’écrit aucune teinte en dur (jetons seulement)', () => {
    const css = readFileSync(new URL('graphiques.css', dossier), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  });
});

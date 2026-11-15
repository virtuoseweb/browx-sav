// Lot P : tableau de tous les produits, verdict saisonnier, réachat, fiche, recommandations. Jeux synthétiques, valeurs calculées à la main.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { jourPlus } from '../../store/ventes-calcul.ts';
import {
  MIN_COACHATS, MIN_ECHANTILLON_DELAI, PAR_PAGE_PRODUITS, ficheProduit, lignesProduits, lireOptionsTableau, periodesDuVerdict, produitsAPousser, reachatProduit, trierEtFiltrer, verdictProduit,
} from './chiffres-produits.ts';
import type { CommandeHisto, EntreeVerdict, LigneHisto, LigneProduit, ProduitCatalogue, ProduitMois, ProduitPeriode, Verdict } from './chiffres-produits.ts';

const D = '2026-11-15';
const PLAGE = { de: '2026-10-17', a: D }; // 30 jours
const age = (n: number): string => jourPlus(D, -n);

const pp = (cle: string, titre: string, quantite: number, caCentimes: number | null, coutCentimes: number | null): ProduitPeriode =>
  ({ cle, titre, quantite, caCentimes, coutCentimes, joursAvecVentes: 1, premierJour: PLAGE.de, dernierJour: PLAGE.a });
const pm = (mois: string, cle: string, quantite: number, caCentimes: number | null = null, coutCentimes: number | null = null): ProduitMois =>
  ({ mois, cle, titre: `Produit ${cle}`, quantite, caCentimes, coutCentimes });
const cat = (cle: string, titre: string, statut: string | null, stock: number | null, produitId = 1): ProduitCatalogue =>
  ({ cle, produitId, titre, statut, creeLe: null, variantes: 1, variantesAvecCout: 1, coutMoyenCentimes: null, coutMinCentimes: null, coutMaxCentimes: null, stock, luLe: new Date('2026-11-15T00:00:00Z') });
const cmd = (ref: number, jour: string, clientCle: string | null): CommandeHisto =>
  ({ ref, jour, creeeLe: new Date(`${jour}T10:00:00Z`), clientCle, totalCentimes: null, remisesCentimes: null, portCentimes: null, taxeCentimes: null, rembourseCentimes: null, devise: 'EUR' });
const lg = (ref: number, jour: string, produitCle: string, quantite = 1, caCentimes: number | null = 1000 * quantite, coutCentimes: number | null = 400 * quantite): LigneHisto =>
  ({ ref, jour, produitCle, varianteId: null, quantite, caCentimes, coutCentimes });

describe('types miroirs : forme', () => {
  it('les objets d\'essai portent exactement les propriétés du contrat de store/ventes.ts', () => {
    assert.deepEqual(Object.keys(pp('a', 'A', 1, 1, 1)).sort(), ['caCentimes', 'cle', 'coutCentimes', 'dernierJour', 'joursAvecVentes', 'premierJour', 'quantite', 'titre']);
    assert.deepEqual(Object.keys(pm('2026-01', 'a', 1)).sort(), ['caCentimes', 'cle', 'coutCentimes', 'mois', 'quantite', 'titre']);
    assert.deepEqual(Object.keys(cmd(1, D, null)).sort(), ['clientCle', 'creeeLe', 'devise', 'jour', 'portCentimes', 'ref', 'rembourseCentimes', 'remisesCentimes', 'taxeCentimes', 'totalCentimes']);
    assert.deepEqual(Object.keys(lg(1, D, 'a')).sort(), ['caCentimes', 'coutCentimes', 'jour', 'produitCle', 'quantite', 'ref', 'varianteId']);
    assert.deepEqual(Object.keys(cat('a', 'A', null, null)).sort(), ['cle', 'coutMaxCentimes', 'coutMinCentimes', 'coutMoyenCentimes', 'creeLe', 'luLe', 'produitId', 'statut', 'stock', 'titre', 'variantes', 'variantesAvecCout']);
  });
});

// ---------- tableau ----------
const COURANTE = [pp('A', 'Gel test A', 10, 50_000, 20_000), pp('B', 'Crème test B', 30, 50_000, null), pp('C', 'Sérum test C', 5, null, null)];
const REFERENCE = [pp('B', 'Crème test B', 20, 40_000, null), pp('C', 'Sérum test C', 5, 1_000, null)];
const CATALOGUE = [cat('A', 'Gel test A', 'ACTIVE', 60), cat('B', 'Crème test B', 'ACTIVE', null), cat('D', 'Huile test D', 'ACTIVE', 10), cat('E', 'Baume test E', 'ARCHIVED', 5)];
const MOIS = [pm('2025-12', 'A', 3), pm('2026-10', 'A', 10), pm('2026-10', 'B', 30)];
const entree = (o: Partial<Parameters<typeof lignesProduits>[0]> = {}) => ({ courante: COURANTE, reference: REFERENCE, mois: MOIS, catalogue: CATALOGUE, plage: PLAGE, moisFin: '2026-10', dernierJour: D, ...o });
const parCle = (l: LigneProduit[], cle: string): LigneProduit => l.find((x) => x.cle === cle)!;

describe('tableau de tous les produits', () => {
  it('union des produits vendus, de la référence et des produits actifs du catalogue ; archivé sans vente absent ; hors catalogue signalé', () => {
    const l = lignesProduits(entree());
    assert.deepEqual(l.map((x) => x.cle).sort(), ['A', 'B', 'C', 'D']);
    assert.equal(parCle(l, 'D').unites, 0, 'actif sans vente : présent avec 0 unité');
    assert.equal(parCle(l, 'C').surCatalogue, false, 'vendu mais absent du catalogue');
    assert.equal(parCle(l, 'C').statut, null);
    assert.equal(parCle(l, 'A').surCatalogue, true);
    assert.equal(parCle(l, 'A').statut, 'ACTIVE');
    // produit vendu seulement dans la référence : présent, 0 unité aujourd'hui
    const seul = lignesProduits(entree({ reference: [...REFERENCE, pp('F', 'Lotion test F', 7, 700, 100)] }));
    assert.equal(parCle(seul, 'F').unites, 0);
    assert.equal(parCle(seul, 'F').unitesReference, 7);
  });

  it('rang : les produits vendus par CA décroissant (CA inconnu après), puis unités, puis titre ; les produits sans vente à la fin', () => {
    const l = lignesProduits(entree());
    assert.deepEqual([parCle(l, 'B').rang, parCle(l, 'A').rang, parCle(l, 'C').rang, parCle(l, 'D').rang], [1, 2, 3, 4]);
  });

  it('écarts, parts, CA : la référence absente compte 0 ; sans plage de référence, tout est null', () => {
    const l = lignesProduits(entree());
    const a = parCle(l, 'A'); const b = parCle(l, 'B'); const c = parCle(l, 'C');
    assert.deepEqual([a.unitesReference, a.ecartUnites, a.ecartUnitesRelatif, a.ecartCaRelatif], [0, 10, null, null]);
    assert.deepEqual([b.unitesReference, b.ecartUnites, b.ecartUnitesRelatif, b.caReferenceCentimes, b.ecartCaRelatif], [20, 10, 0.5, 40_000, 0.25]);
    assert.deepEqual([c.ecartUnites, c.ecartUnitesRelatif, c.caCentimes, c.ecartCaRelatif, c.partCa], [0, 0, null, null, null]);
    assert.deepEqual([a.partCa, b.partCa, parCle(l, 'D').partCa], [null, null, null], 'le CA de C est inconnu : aucune part n\'est présentée comme un total');
    const connu = lignesProduits(entree({ courante: COURANTE.filter((p) => p.cle !== 'C') }));
    assert.deepEqual([parCle(connu, 'A').partCa, parCle(connu, 'B').partCa, parCle(connu, 'D').partCa], [0.5, 0.5, 0]);
    const sans = lignesProduits(entree({ reference: null }));
    const a2 = parCle(sans, 'A');
    assert.deepEqual([a2.unitesReference, a2.ecartUnites, a2.ecartUnitesRelatif, a2.caReferenceCentimes, a2.ecartCaRelatif], [null, null, null, null, null]);
  });

  it('marge : seulement quand le CA et le coût sont connus ; un coût inconnu n\'est jamais pris pour 0', () => {
    const l = lignesProduits(entree());
    const a = parCle(l, 'A'); const b = parCle(l, 'B');
    assert.deepEqual([a.coutCentimes, a.margeCentimes, a.tauxMarge], [20_000, 30_000, 0.6]);
    assert.deepEqual([b.coutCentimes, b.margeCentimes, b.tauxMarge], [null, null, null]);
    assert.deepEqual([parCle(l, 'C').margeCentimes, parCle(l, 'C').tauxMarge], [null, null]);
  });

  it('couverture de stock : stock ÷ (unités des 30 derniers jours ÷ 30) ; stock inconnu, négatif ou rythme nul : null, jamais d\'infini', () => {
    const u30 = new Map([['A', 10], ['B', 30], ['C', 5]]);
    const l = lignesProduits(entree({ unites30: u30 }));
    assert.equal(parCle(l, 'A').couvertureJours, 180); // 60 ÷ (10 ÷ 30)
    assert.equal(parCle(l, 'A').stock, 60);
    assert.equal(parCle(l, 'B').couvertureJours, null, 'stock inconnu');
    assert.equal(parCle(l, 'D').couvertureJours, null, 'aucune vente');
    assert.equal(parCle(l, 'C').couvertureJours, null, 'hors catalogue');
    const vide = lignesProduits(entree({ catalogue: [cat('A', 'Gel test A', 'ACTIVE', 0)], unites30: u30 }));
    assert.equal(parCle(vide, 'A').couvertureJours, 0, 'stock épuisé : zéro jour, pas null');
  });

  it('couverture de stock : le rythme est celui des 30 derniers jours, jamais celui de la plage choisie', () => {
    // plage d\'un an : 365 unités sur l\'année dont 100 sur les 30 derniers jours ; stock de 100 : 30 jours de couverture, pas 100
    const an = { de: '2025-11-16', a: D };
    const l = lignesProduits(entree({ plage: an, courante: [pp('A', 'Gel test A', 365, 50_000, 20_000)], unites30: new Map([['A', 100]]), catalogue: [cat('A', 'Gel test A', 'ACTIVE', 100)] }));
    assert.equal(parCle(l, 'A').couvertureJours, 30);
    // plage de 90 jours : même règle
    const q = lignesProduits(entree({ plage: { de: '2026-08-18', a: D }, courante: [pp('A', 'Gel test A', 90, 50_000, 20_000)], unites30: new Map([['A', 15]]), catalogue: [cat('A', 'Gel test A', 'ACTIVE', 50)] }));
    assert.equal(parCle(q, 'A').couvertureJours, 100); // 50 ÷ (15 ÷ 30)
  });

  it('couverture de stock : sans les unités des 30 jours (un jour manquant n\'est pas un jour sans vente) ou avec un stock négatif : null', () => {
    const sans = lignesProduits(entree());
    assert.equal(parCle(sans, 'A').couvertureJours, null, 'rythme non fourni : jamais déduit de la plage');
    const negatif = lignesProduits(entree({ catalogue: [cat('A', 'Gel test A', 'ACTIVE', -3)], unites30: new Map([['A', 10]]) }));
    assert.equal(parCle(negatif, 'A').couvertureJours, null, 'vente au-delà du stock : pas de couverture négative');
  });

  it('tendance sur 12 mois : le mois en cours (dernier jour lu avant la fin du mois) est null, jamais présenté comme un mois entier', () => {
    const mois = [pm('2026-10', 'A', 10), pm('2026-11', 'A', 4)];
    const partiel = parCle(lignesProduits(entree({ mois, moisFin: '2026-11' })), 'A').tendance12;
    assert.deepEqual(partiel.slice(-2), [10, null]);
    const entier = parCle(lignesProduits(entree({ mois, moisFin: '2026-11', dernierJour: '2026-11-30', plage: { de: '2026-11-01', a: '2026-11-30' } })), 'A').tendance12;
    assert.deepEqual(entier.slice(-2), [10, 4], 'dernier jour du mois lu : le mois est entier');
  });

  it('tendance sur 12 mois : un mois que la couverture ne couvre pas est null même au milieu des mois couverts', () => {
    const mois = [pm('2026-01', 'A', 5), pm('2026-03', 'A', 7)];
    const e = { mois, moisFin: '2026-03', dernierJour: '2026-03-31', plage: { de: '2026-03-01', a: '2026-03-31' } };
    assert.deepEqual(parCle(lignesProduits(entree(e)), 'A').tendance12.slice(-3), [5, 0, 7], 'sans information : déduite des lignes reçues');
    assert.deepEqual(parCle(lignesProduits(entree({ ...e, moisCouverts: new Set(['2026-01', '2026-03']) })), 'A').tendance12.slice(-3), [5, null, 7]);
  });

  it('tendance sur 12 mois : une valeur par mois civil jusqu\'au mois de la plage ; null hors de la période couverte', () => {
    const t = parCle(lignesProduits(entree()), 'A').tendance12;
    assert.equal(t.length, 12);
    assert.deepEqual(t, [null, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 10]); // 2025-11 (non couvert) à 2026-10
  });

  it('demandes SAV : seulement si l\'appelant les fournit ; pour 100 unités à partir de 30 unités', () => {
    const l = lignesProduits(entree({ demandesParProduit: new Map([['A', 4], ['B', 3]]) }));
    assert.deepEqual([parCle(l, 'A').demandesSav, parCle(l, 'A').savPour100Unites], [4, null]);
    assert.deepEqual([parCle(l, 'B').demandesSav, parCle(l, 'B').savPour100Unites], [3, 10]);
    assert.deepEqual([parCle(l, 'C').demandesSav, parCle(l, 'C').savPour100Unites], [0, null]);
    const sans = parCle(lignesProduits(entree()), 'B');
    assert.deepEqual([sans.demandesSav, sans.savPour100Unites], [null, null]);
  });

  it('verdicts fournis par l\'appelant : reportés tels quels', () => {
    const v: Verdict = { sens: 'baisse', code: 'habituelle', ecartRelatif: -0.2, ecartsAnterieurs: [] };
    const l = lignesProduits(entree({ verdicts: new Map([['A', v]]) }));
    assert.equal(parCle(l, 'A').verdict, v);
    assert.equal(parCle(l, 'B').verdict, null);
  });
});

describe('tri, filtre, recherche', () => {
  const l = lignesProduits(entree({ unites30: new Map([['A', 10]]) }));
  const o = (x: Partial<Parameters<typeof trierEtFiltrer>[1]> = {}) => ({ tri: 'rang' as const, sens: 'asc' as const, recherche: '', statut: 'tous' as const, page: 1, ...x });
  const cles = (r: { lignes: LigneProduit[] }): string[] => r.lignes.map((x) => x.cle);

  it('lireOptionsTableau : liste blanche, toute valeur hors liste prend le défaut', () => {
    assert.deepEqual(lireOptionsTableau({}), o());
    assert.deepEqual(lireOptionsTableau({ tri: 'ca', sens: 'desc', q: 'gel', statut: 'actif', page: '2' }), o({ tri: 'ca', sens: 'desc', recherche: 'gel', statut: 'actif', page: 2 }));
    assert.deepEqual(lireOptionsTableau({ tri: 'DROP TABLE', sens: 'x', statut: 'zz', page: '0', q: ['a', 'b'] }), o());
    assert.deepEqual(lireOptionsTableau({ page: '-3' }), o());
    assert.deepEqual(lireOptionsTableau({ page: '1e3' }), o());
    assert.equal(lireOptionsTableau({ q: 'x'.repeat(200) }).recherche.length, 80);
    for (const tri of ['rang', 'titre', 'ca', 'unites', 'marge', 'tauxMarge', 'partCa', 'ecart', 'couverture', 'sav']) assert.equal(lireOptionsTableau({ tri }).tri, tri);
  });

  it('tri : chaque colonne ; les valeurs null en dernier dans les deux sens ; ex æquo départagés par rang', () => {
    assert.deepEqual(cles(trierEtFiltrer(l, o({ tri: 'marge', sens: 'asc' }))), ['D', 'A', 'B', 'C']);
    assert.deepEqual(cles(trierEtFiltrer(l, o({ tri: 'marge', sens: 'desc' }))), ['A', 'D', 'B', 'C']);
    assert.deepEqual(cles(trierEtFiltrer(l, o({ tri: 'unites', sens: 'desc' }))), ['B', 'A', 'C', 'D']);
    assert.deepEqual(cles(trierEtFiltrer(l, o({ tri: 'titre' }))), ['B', 'A', 'D', 'C'], 'Crème, Gel, Huile, Sérum');
    assert.deepEqual(cles(trierEtFiltrer(l, o({ tri: 'ca', sens: 'desc' }))), ['B', 'A', 'D', 'C']);
    assert.deepEqual(cles(trierEtFiltrer(l, o({ tri: 'ecart', sens: 'desc' }))), ['B', 'C', 'A', 'D'], 'écart relatif des unités, null en dernier');
    assert.deepEqual(cles(trierEtFiltrer(l, o({ tri: 'couverture', sens: 'asc' }))), ['A', 'B', 'C', 'D'], 'une seule couverture connue (A), les autres null dans l\'ordre du rang');
    assert.deepEqual(cles(trierEtFiltrer(l, o({ tri: 'tauxMarge', sens: 'desc' }))), ['A', 'B', 'C', 'D'], 'seul A a un taux de marge');
    assert.deepEqual(cles(trierEtFiltrer(l, o({ tri: 'partCa', sens: 'desc' }))), ['B', 'A', 'C', 'D'], 'CA de C inconnu : aucune part, ordre du rang');
    const connu = lignesProduits(entree({ courante: COURANTE.filter((p) => p.cle !== 'C') }));
    assert.deepEqual(cles(trierEtFiltrer(connu, o({ tri: 'partCa', sens: 'desc' }))), ['B', 'A', 'D', 'C']);
    const sav = lignesProduits(entree({ demandesParProduit: new Map([['A', 1], ['B', 9]]) }));
    assert.deepEqual(cles(trierEtFiltrer(sav, o({ tri: 'sav', sens: 'desc' }))), ['B', 'A', 'C', 'D'], 'demandes inconnues (null) ou 0 pour 100 : B seul a un taux ; null en dernier');
  });

  it('recherche : sous-chaîne sans accents ni majuscules ; jamais une expression régulière', () => {
    assert.deepEqual(cles(trierEtFiltrer(l, o({ recherche: 'CREME' }))), ['B']);
    assert.deepEqual(cles(trierEtFiltrer(l, o({ recherche: 'serum' }))), ['C']);
    assert.deepEqual(cles(trierEtFiltrer(l, o({ recherche: 'test' }))).length, 4);
    for (const q of ['.*', 'Gel|Huile', '(', '[a-z]+', '^Gel', 'Gel$']) assert.deepEqual(cles(trierEtFiltrer(l, o({ recherche: q }))), [], q);
    assert.equal(trierEtFiltrer(l, o({ recherche: 'zzz' })).total, 0);
  });

  it('filtre par statut', () => {
    assert.deepEqual(cles(trierEtFiltrer(l, o({ statut: 'actif' }))).sort(), ['A', 'B', 'D']);
    assert.deepEqual(cles(trierEtFiltrer(l, o({ statut: 'sans_vente' }))), ['D']);
    assert.deepEqual(cles(trierEtFiltrer(l, o({ statut: 'hors_catalogue' }))), ['C']);
  });

  it('pagination : 50 lignes par page, page hors bornes ramenée à la dernière', () => {
    const base = parCle(l, 'A');
    const beaucoup = Array.from({ length: 120 }, (_, i) => ({ ...base, cle: `p${i}`, titre: `Produit ${String(i).padStart(3, '0')}`, rang: i + 1 }));
    const p1 = trierEtFiltrer(beaucoup, o());
    assert.deepEqual([p1.lignes.length, p1.total, p1.pages, PAR_PAGE_PRODUITS], [50, 120, 3, 50]);
    const p3 = trierEtFiltrer(beaucoup, o({ page: 3 }));
    assert.deepEqual([p3.lignes.length, p3.lignes[0]!.cle], [20, 'p100']);
    assert.equal(trierEtFiltrer(beaucoup, o({ page: 99 })).lignes[0]!.cle, 'p100');
    assert.deepEqual(trierEtFiltrer([], o()), { lignes: [], total: 0, pages: 1 });
  });
});

// ---------- verdict ----------
const bout = { courante: 100, reference: 100, n1Courante: 100, n1Reference: 100, n2Courante: 100, n2Reference: 100 };
const prod = (o: Partial<EntreeVerdict['produit']>): EntreeVerdict['produit'] => ({ courante: 100, reference: 100, n1Courante: 100, n1Reference: 100, n2Courante: 100, n2Reference: 100, ...o });
const verdict = (p: Partial<EntreeVerdict['produit']>, b: Partial<EntreeVerdict['boutique']> = {}): Verdict | null => verdictProduit({ produit: prod(p), boutique: { ...bout, ...b } });

describe('verdict saisonnier', () => {
  it('écart relatif à la boutique : le seuil de −10 % est inclus (écart exactement −10 % : baisse), +10 % inclus pour la hausse', () => {
    const v = verdict({ courante: 90, n1Courante: 80, n2Courante: 85 })!;
    assert.deepEqual([v.sens, v.code], ['baisse', 'habituelle']);
    assert.ok(Math.abs(v.ecartRelatif! + 0.1) < 1e-12);
    assert.equal(verdict({ courante: 91 }), null, '−9 % : pas de verdict');
    assert.equal(verdict({ courante: 109 }), null);
    assert.equal(verdict({ courante: 110, n1Courante: 120, n2Courante: 130 })!.sens, 'hausse');
  });

  it('l\'écart brut ne compte pas : une croissance de toute la boutique est neutralisée', () => {
    // produit stable (100 contre 100) pendant que la boutique est multipliée par 1,5 : en réalité −33 % relatif
    assert.equal(verdict({}, { courante: 150 })!.sens, 'baisse');
    // produit en hausse de 40 % brute, mais la boutique monte de 50 % : −7 % relatif, pas de verdict
    assert.equal(verdict({ courante: 140 }, { courante: 150 }), null);
  });

  it('baisse : habituelle, déjà vue, non vue, inhabituelle, pas d\'historique', () => {
    const base = { courante: 80 };
    assert.equal(verdict({ ...base, n1Courante: 80, n2Courante: 85 })!.code, 'habituelle');
    assert.equal(verdict({ ...base, n1Courante: 80, n2Courante: null })!.code, 'deja_vue');
    assert.equal(verdict({ ...base, n1Courante: 100, n2Courante: null })!.code, 'non_vue');
    assert.equal(verdict({ ...base, n1Courante: 80, n2Courante: 100 })!.code, 'inhabituelle');
    assert.equal(verdict({ ...base, n1Courante: 100, n2Courante: 80 })!.code, 'inhabituelle');
    assert.equal(verdict({ ...base, n1Courante: null })!.code, 'pas_historique');
    assert.equal(verdict({ ...base, n1Courante: null, n2Courante: 80 })!.code, 'pas_historique');
    // N−2 : une période de référence nulle rend l'écart inconnu
    assert.equal(verdict({ ...base, n1Courante: 80, n2Reference: 0 })!.code, 'deja_vue');
  });

  it('hausse : même règle en miroir (≥ +10 %)', () => {
    const base = { courante: 130 };
    assert.equal(verdict({ ...base, n1Courante: 120, n2Courante: 115 })!.code, 'habituelle');
    assert.equal(verdict({ ...base, n1Courante: 120, n2Courante: null })!.code, 'deja_vue');
    assert.equal(verdict({ ...base, n1Courante: 100, n2Courante: null })!.code, 'non_vue');
    assert.equal(verdict({ ...base, n1Courante: 120, n2Courante: 100 })!.code, 'inhabituelle');
    assert.equal(verdict({ ...base, n1Courante: null })!.code, 'pas_historique');
    // une baisse l'an dernier ne vaut pas hausse habituelle
    assert.equal(verdict({ ...base, n1Courante: 80, n2Courante: 120 })!.code, 'inhabituelle');
  });

  it('trop_peu : maximum des unités du produit sur les six périodes connues sous 30 ; 30 inclus pour un verdict', () => {
    const peu = { courante: 18, reference: 25, n1Courante: 18, n1Reference: 25, n2Courante: 18, n2Reference: 25 };
    assert.deepEqual([verdict(peu)!.sens, verdict(peu)!.code], ['baisse', 'trop_peu']);
    assert.equal(verdict({ courante: 20, reference: 30, n1Courante: 20, n1Reference: 30, n2Courante: 20, n2Reference: 30 })!.code, 'habituelle', 'maximum 30 : assez d\'unités');
    assert.equal(verdict({ courante: 18, reference: 25, n1Courante: 18, n1Reference: 25, n2Courante: null, n2Reference: null })!.code, 'trop_peu', 'les périodes inconnues ne comptent pas');
  });

  it('nouveau : référence à 0 et ventes aujourd\'hui ; trop_peu passe avant', () => {
    const n = verdict({ courante: 40, reference: 0 })!;
    assert.deepEqual([n.sens, n.code, n.ecartRelatif], ['hausse', 'nouveau', null]);
    assert.equal(verdict({ courante: 5, reference: 0, n1Courante: null, n1Reference: null, n2Courante: null, n2Reference: null })!.code, 'trop_peu');
    assert.equal(verdict({ courante: 0, reference: 0 }), null, 'ni vendu ni avant : rien à dire');
  });

  it('écart de la boutique inconnu ou nul : pas de verdict ; les écarts antérieurs sont rendus', () => {
    assert.equal(verdict({ courante: 50 }, { reference: 0 }), null);
    assert.equal(verdict({ courante: 50 }, { courante: 0 }), null);
    const v = verdict({ courante: 80, n1Courante: 80, n2Courante: null })!;
    assert.deepEqual(v.ecartsAnterieurs.map((e) => e.annees), [1, 2]);
    assert.ok(Math.abs(v.ecartsAnterieurs[0]!.ecartRelatif! + 0.2) < 1e-12);
    assert.equal(v.ecartsAnterieurs[1]!.ecartRelatif, null);
  });
});

describe('périodes du verdict', () => {
  const c = { de: '2026-10-01', a: '2026-10-31' };
  const r = { de: '2026-09-01', a: '2026-09-30' };
  it('un an et deux ans calendaires en arrière ; historique couvert seulement s\'il remonte jusqu\'à la référence décalée', () => {
    const p = periodesDuVerdict(c, r, { premierJour: '2024-08-01' });
    assert.deepEqual(p.n1, { courante: { de: '2025-10-01', a: '2025-10-31' }, reference: { de: '2025-09-01', a: '2025-09-30' } });
    assert.deepEqual(p.n2, { courante: { de: '2024-10-01', a: '2024-10-31' }, reference: { de: '2024-09-01', a: '2024-09-30' } });
    const court = periodesDuVerdict(c, r, { premierJour: '2024-10-22' });
    assert.equal(court.n2, null, 'la référence de 2024 commence avant la première commande');
    assert.notEqual(court.n1, null);
    assert.equal(periodesDuVerdict(c, r, { premierJour: '2025-09-01' }).n1!.reference.de, '2025-09-01', 'début exactement couvert');
    assert.equal(periodesDuVerdict(c, r, { premierJour: '2025-09-02' }).n1, null);
    assert.deepEqual(periodesDuVerdict(c, r, { premierJour: null }), { n1: null, n2: null });
  });

  it('fin de mois conservée (février bissextile), semaines décalées de 364 jours', () => {
    const p = periodesDuVerdict({ de: '2024-02-01', a: '2024-02-29' }, { de: '2024-01-01', a: '2024-01-31' }, { premierJour: '2020-01-01' });
    assert.deepEqual(p.n1!.courante, { de: '2023-02-01', a: '2023-02-28' });
    const sem = periodesDuVerdict({ de: '2026-11-02', a: '2026-11-08' }, { de: '2026-10-26', a: '2026-11-01' }, { premierJour: '2020-01-01' });
    assert.deepEqual(sem.n1!.courante, { de: '2025-11-03', a: '2025-11-09' });
    assert.deepEqual(sem.n2!.courante, { de: '2024-11-04', a: '2024-11-10' });
  });
});

// ---------- réachat ----------
// n clientes qui achètent le produit P deux fois, `ecart` jours entre les deux commandes, la seconde il y a `ageSeconde` jours.
function racheteuses(n: number, ecart: (i: number) => number, ageSeconde: number, depart = 1000): { commandes: CommandeHisto[]; lignes: LigneHisto[] } {
  const commandes: CommandeHisto[] = []; const lignes: LigneHisto[] = [];
  for (let i = 0; i < n; i++) {
    const client = `cle-${String(i).padStart(4, '0')}`;
    const r1 = depart + 2 * i; const r2 = r1 + 1;
    commandes.push(cmd(r1, age(ageSeconde + ecart(i)), client), cmd(r2, age(ageSeconde), client));
    lignes.push(lg(r1, age(ageSeconde + ecart(i)), 'P'), lg(r2, age(ageSeconde), 'P'));
  }
  return { commandes, lignes };
}

describe('réachat par produit', () => {
  it('une commande à deux lignes du même produit compte une fois ; une cliente à une commande n\'a pas racheté', () => {
    const commandes = [cmd(1, age(200), 'c1'), cmd(2, age(10), 'c2'), cmd(3, age(150), 'c3'), cmd(4, age(100), 'c3')];
    const lignes = [lg(1, age(200), 'P'), lg(1, age(200), 'P'), lg(2, age(10), 'P'), lg(3, age(150), 'P'), lg(4, age(100), 'P')];
    const r = reachatProduit('P', commandes, lignes, D);
    assert.deepEqual([r.acheteuses, r.racheteuses], [3, 1]);
    assert.deepEqual([r.acheteusesMures, r.tauxReachat], [2, 0.5], 'c2 a acheté il y a 10 jours : pas encore mûre ; c1 et c3 oui ; seule c3 a racheté');
  });

  it('délai entre la première et la deuxième commande : médiane et quartiles à partir de 20 observations', () => {
    const { commandes, lignes } = racheteuses(25, (i) => 20 + i, 56); // écarts 20 à 44
    const r = reachatProduit('P', commandes, lignes, D);
    assert.deepEqual([r.echantillon, r.delaiMedianJours, r.delaiQ1Jours, r.delaiQ3Jours], [25, 32, 26, 38]);
  });

  it('19 observations : aucun délai affiché ; 20 : affiché', () => {
    const dix9 = racheteuses(19, () => 30, 56);
    const r19 = reachatProduit('P', dix9.commandes, dix9.lignes, D);
    assert.deepEqual([r19.echantillon, r19.delaiMedianJours, r19.delaiQ1Jours, r19.delaiQ3Jours, MIN_ECHANTILLON_DELAI], [19, null, null, null, 20]);
    assert.equal(r19.aRelancer, null, 'sans médiane, le nombre à relancer est inconnu, pas zéro');
    const vingt = racheteuses(20, () => 30, 56);
    assert.equal(reachatProduit('P', vingt.commandes, vingt.lignes, D).delaiMedianJours, 30);
  });

  it('à relancer : dernier achat entre 0,8 et 1,5 fois le délai médian avant la fin de plage (bornes incluses)', () => {
    const base = racheteuses(20, () => 40, 56); // médiane 40 : fenêtre de 32 à 60 jours
    const unique = (ref: number, jours: number, client: string) => ({ c: cmd(ref, age(jours), client), l: lg(ref, age(jours), 'P') });
    const extra = [unique(9001, 32, 'x1'), unique(9002, 60, 'x2'), unique(9003, 31, 'x3'), unique(9004, 61, 'x4')];
    const r = reachatProduit('P', [...base.commandes, ...extra.map((e) => e.c)], [...base.lignes, ...extra.map((e) => e.l)], D);
    assert.equal(r.delaiMedianJours, 40);
    assert.equal(r.aRelancer, 20 + 2, '20 racheteuses dont la seconde commande a 56 jours, plus x1 (32) et x2 (60) ; x3 (31) et x4 (61) hors fenêtre');
  });

  it('commandes sans clé de cliente : unités comptées à part, jamais des acheteuses', () => {
    const commandes = [cmd(1, age(50), null), cmd(2, age(40), 'c1')];
    const lignes = [lg(1, age(50), 'P', 3), lg(2, age(40), 'P', 1)];
    const r = reachatProduit('P', commandes, lignes, D);
    assert.deepEqual([r.acheteuses, r.sansCompte], [1, 3]);
    assert.equal(reachatProduit('P', [], [], D).tauxReachat, null);
  });
});

// ---------- fiche ----------
describe('fiche produit', () => {
  it('produits achetés ensemble : seuil de 10 commandes, cinq au plus, le produit lui-même exclu, part des commandes du produit', () => {
    const commandes: CommandeHisto[] = []; const lignes: LigneHisto[] = [];
    let ref = 1;
    const commande = (autres: string[]) => { commandes.push(cmd(ref, age(5), null)); lignes.push(lg(ref, age(5), 'P')); for (const a of autres) lignes.push(lg(ref, age(5), a)); ref++; };
    for (let i = 0; i < 10; i++) commande(['X']); // 10 ensemble : retenu
    for (let i = 0; i < 9; i++) commande(['Y']); // 9 : écarté
    for (let i = 0; i < 12; i++) commande(['Z', 'X']);
    for (let i = 0; i < 4; i++) commande([]); // P seul : ne compte pas comme co-achat
    const titres = [pm('2026-10', 'X', 1), pm('2026-10', 'Z', 1)];
    const f = ficheProduit({ cle: 'P', ligne: ligneVide('P'), mois: titres, commandes, lignes, catalogue: null, plage: PLAGE, dernierJour: D });
    assert.deepEqual(f.coAchats.map((c) => [c.cle, c.commandesEnsemble]), [['X', 22], ['Z', 12]]);
    assert.equal(f.coAchats[0]!.titre, 'Produit X');
    assert.equal(f.coAchats[0]!.partDesCommandes, 22 / 35);
    assert.equal(MIN_COACHATS, 10);
    assert.ok(f.coAchats.every((c) => c.cle !== 'P'));
  });

  it('cinq co-achats au plus, départagés par commandes puis titre', () => {
    const commandes: CommandeHisto[] = []; const lignes: LigneHisto[] = [];
    for (let i = 0; i < 10; i++) { commandes.push(cmd(i + 1, age(5), null)); lignes.push(lg(i + 1, age(5), 'P')); for (const a of ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7']) lignes.push(lg(i + 1, age(5), a)); }
    const f = ficheProduit({ cle: 'P', ligne: ligneVide('P'), mois: [], commandes, lignes, catalogue: null, plage: PLAGE, dernierJour: D });
    assert.deepEqual(f.coAchats.map((c) => c.cle), ['A1', 'A2', 'A3', 'A4', 'A5'], 'à égalité, par titre (ici la clé, faute de titre)');
  });

  it('série depuis le premier mois de vente, même mois les années précédentes, SAV rattaché, acheteuses', () => {
    const mois = [pm('2025-10', 'P', 7, 7000, 2800), pm('2025-11', 'P', 2, 2000, 800), pm('2026-10', 'P', 12, 12_000, null), pm('2026-10', 'Q', 5), pm('2024-12', 'Q', 1)];
    const f = ficheProduit({
      cle: 'P', ligne: { ...ligneVide('P'), unites: 12, titre: 'Produit P' }, mois, commandes: [], lignes: [], catalogue: cat('P', 'Produit P', 'ACTIVE', 40), plage: PLAGE, dernierJour: D,
      savRattache: { demandes: 6, rattachees: 6, sansRattachement: 2 },
    });
    assert.equal(f.serie[0]!.mois, '2025-10');
    assert.equal(f.serie.at(-1)!.mois, '2026-10');
    assert.equal(f.serie.length, 13);
    assert.deepEqual(f.serie[0], { mois: '2025-10', unites: 7, caCentimes: 7000, margeCentimes: 4200, enCours: false });
    assert.deepEqual(f.serie.at(-1), { mois: '2026-10', unites: 12, caCentimes: 12_000, margeCentimes: null, enCours: false });
    assert.deepEqual(f.serie[2], { mois: '2025-12', unites: 0, caCentimes: 0, margeCentimes: 0, enCours: false });
    assert.deepEqual(f.memeMois, [{ annee: 2025, unites: 2, enCours: false }, { annee: 2026, unites: null, enCours: true }], 'novembre : 2025 connu, novembre 2026 pas encore couvert (et en cours)');
    assert.deepEqual(f.sav, { demandes: 6, pour100Unites: null, rattachees: 6, sansRattachement: 2 }, 'moins de 30 unités : pas de taux');
    assert.equal(f.surCatalogue, true);
    assert.deepEqual(f.acheteuses, { nombre: 0, sansCompte: 0 });
    const g = ficheProduit({ cle: 'P', ligne: { ...ligneVide('P'), unites: 60 }, mois, commandes: [], lignes: [], catalogue: null, plage: PLAGE, dernierJour: D, savRattache: { demandes: 6, rattachees: 6, sansRattachement: 0 } });
    assert.equal(g.sav!.pour100Unites, 10);
    assert.equal(g.surCatalogue, false);
    assert.equal(g.sav !== null && ficheProduit({ cle: 'P', ligne: ligneVide('P'), mois, commandes: [], lignes: [], catalogue: null, plage: PLAGE, dernierJour: D }).sav, null);
  });
});

function ligneVide(cle: string): LigneProduit {
  return {
    cle, titre: `Produit ${cle}`, rang: 1, unites: 0, unitesReference: null, ecartUnites: null, ecartUnitesRelatif: null, caCentimes: null, caReferenceCentimes: null, ecartCaRelatif: null, partCa: null,
    coutCentimes: null, margeCentimes: null, tauxMarge: null, tendance12: [], demandesSav: null, savPour100Unites: null, stock: null, couvertureJours: null, statut: null, surCatalogue: false, verdict: null,
  };
}

describe('recommandations chiffrées', () => {
  // 30 jours de ventes de P (2 unités par jour) : 60 unités sur 30 jours, 1 000 centimes l'unité
  function trenteJours(parJour = 2): { commandes: CommandeHisto[]; lignes: LigneHisto[] } {
    const commandes: CommandeHisto[] = []; const lignes: LigneHisto[] = [];
    for (let i = 0; i < 30; i++) { commandes.push(cmd(100 + i, age(i), null)); lignes.push(lg(100 + i, age(i), 'P', parJour)); }
    return { commandes, lignes };
  }
  const fiche = (o: { ligne?: Partial<LigneProduit>; stock?: number | null; ventes?: ReturnType<typeof trenteJours>; mois?: ProduitMois[]; rachat?: ReturnType<typeof racheteuses> } = {}) => {
    const v = o.ventes ?? trenteJours();
    const r = o.rachat ?? { commandes: [], lignes: [] };
    return ficheProduit({
      cle: 'P', ligne: { ...ligneVide('P'), unites: 60, unitesReference: 60, ecartUnitesRelatif: 0, caCentimes: 60_000, ...o.ligne }, mois: o.mois ?? [], commandes: [...v.commandes, ...r.commandes], lignes: [...v.lignes, ...r.lignes],
      catalogue: o.stock === undefined ? null : cat('P', 'Produit P', 'ACTIVE', o.stock), plage: PLAGE, dernierJour: D,
    });
  };
  const codes = (f: ReturnType<typeof fiche>): string[] => f.recommandations.map((x) => x.code);

  it('réassort : couverture de 21 jours ou moins et 30 unités sur 30 jours ; rupture à la date de fin de couverture', () => {
    const f = fiche({ stock: 42 }); // 2 par jour : 21 jours
    assert.deepEqual(codes(f), ['reassort']);
    assert.deepEqual(f.stock, { disponible: 42, couvertureJours: 21, ruptureLe: '2026-12-06' });
    assert.deepEqual(f.recommandations[0]!.chiffres, { couvertureJours: 21, unitesParJour: 2 });
    assert.equal(f.recommandations[0]!.valeurCentimes, null);
    assert.deepEqual(codes(fiche({ stock: 44 })), [], '22 jours : assez de stock');
    assert.deepEqual(codes(fiche({ stock: 10, ventes: trenteJours(0) })), [], 'aucune vente : pas de couverture, pas de réassort');
    // moins de 30 unités sur 30 jours : pas de réassort même avec une couverture courte
    const peu = { commandes: [cmd(1, age(2), null)], lignes: [lg(1, age(2), 'P', 20)] };
    assert.deepEqual(codes(fiche({ stock: 5, ventes: peu })), []);
  });

  it('mise en avant : +20 % relatif et 30 unités, couverture de 45 jours ou stock inconnu', () => {
    const monte = { ecartUnitesRelatif: 0.2, unites: 60, unitesReference: 50 };
    assert.deepEqual(codes(fiche({ ligne: monte })), ['mise_en_avant'], 'stock inconnu');
    assert.deepEqual(codes(fiche({ ligne: monte, stock: 90 })), ['mise_en_avant'], 'couverture de 45 jours');
    assert.deepEqual(codes(fiche({ ligne: monte, stock: 88 })), [], '44 jours : trop juste (le réassort ne s\'applique pas non plus)');
    assert.deepEqual(codes(fiche({ ligne: { ...monte, ecartUnitesRelatif: 0.19, unites: 59, unitesReference: 50 }, stock: 500 })), []);
    assert.deepEqual(codes(fiche({ ligne: { ...monte, unites: 29, unitesReference: 20, ecartUnitesRelatif: 0.45 } })), [], 'moins de 30 unités');
    assert.deepEqual(fiche({ ligne: monte }).recommandations[0]!.chiffres, { ecartRelatif: 0.2, couvertureJours: null });
  });

  it('vérifier la fiche : verdict inhabituel en baisse, ou −20 % relatif avec 30 unités', () => {
    const inhab: Verdict = { sens: 'baisse', code: 'inhabituelle', ecartRelatif: -0.15, ecartsAnterieurs: [] };
    assert.deepEqual(codes(fiche({ ligne: { verdict: inhab, ecartUnitesRelatif: -0.15, unites: 85, unitesReference: 100 } })), ['verifier_fiche']);
    assert.deepEqual(codes(fiche({ ligne: { ecartUnitesRelatif: -0.2, unites: 40, unitesReference: 50 } })), ['verifier_fiche']);
    assert.deepEqual(codes(fiche({ ligne: { ecartUnitesRelatif: -0.19, unites: 81, unitesReference: 100 } })), []);
    assert.deepEqual(codes(fiche({ ligne: { ecartUnitesRelatif: -0.5, unites: 10, unitesReference: 20 } })), [], 'sous 30 unités');
    const hausse: Verdict = { sens: 'hausse', code: 'inhabituelle', ecartRelatif: 0.3, ecartsAnterieurs: [] };
    assert.deepEqual(codes(fiche({ ligne: { verdict: hausse } })), []);
  });

  it('vérifier le prix : taux de marge inférieur de 10 points à la médiane, produit en recul ; valeur = écart × CA', () => {
    const mois = [
      pm('2026-10', 'P', 60, 100_000, 80_000), pm('2026-10', 'Q', 60, 100_000, 40_000), pm('2026-10', 'R', 60, 100_000, 40_000), pm('2026-10', 'S', 60, 100_000, 45_000),
    ];
    const recul = { tauxMarge: 0.2, caCentimes: 100_000, unites: 90, unitesReference: 100, ecartUnitesRelatif: -0.1 };
    const f = fiche({ mois, ligne: recul });
    assert.deepEqual(codes(f), ['verifier_prix']);
    assert.equal(f.recommandations[0]!.chiffres.tauxMarge, 0.2);
    assert.ok(Math.abs(f.recommandations[0]!.chiffres.tauxMargeMedian! - 0.575) < 1e-9);
    assert.equal(f.recommandations[0]!.valeurCentimes, 37_500);
    assert.deepEqual(codes(fiche({ mois, ligne: { ...recul, unites: 91 } })), [], 'produit pas en recul');
    assert.deepEqual(codes(fiche({ mois, ligne: { ...recul, tauxMarge: 0.48 } })), [], 'écart de 9,5 points seulement');
    assert.deepEqual(codes(fiche({ mois: [], ligne: recul })), [], 'médiane inconnue');
  });

  it('relancer les acheteuses : 20 à relancer et un délai médian ; valeur = relancer × taux de réachat × prix moyen sur 90 jours', () => {
    const rachat = racheteuses(25, () => 40, 56); // médiane 40 jours : fenêtre de 32 à 60 jours, 25 clientes dans la fenêtre
    const f = fiche({ rachat, ventes: trenteJours(0) });
    assert.deepEqual(codes(f), ['relancer_acheteuses']);
    assert.deepEqual(f.recommandations[0]!.chiffres, { aRelancer: 25, delaiMedianJours: 40, tauxReachat: 1 });
    assert.equal(f.recommandations[0]!.valeurCentimes, 25_000, '25 × 1 × 1 000 centimes : seules les secondes commandes (56 jours) sont dans les 90 jours');
    assert.equal(f.reachat.aRelancer, 25);
    const peu = fiche({ rachat: racheteuses(20, () => 40, 62), ventes: trenteJours(0) });
    assert.deepEqual(codes(peu), [], 'seconde commande à 62 jours : hors fenêtre');
  });

  it('stock négatif (vente au-delà du stock) : aucune couverture, aucune rupture, aucun réassort', () => {
    const f = fiche({ stock: -10 });
    assert.deepEqual(f.stock, { disponible: -10, couvertureJours: null, ruptureLe: null });
    assert.deepEqual(codes(f), []);
    assert.deepEqual(fiche({ stock: 0 }).stock, { disponible: 0, couvertureJours: 0, ruptureLe: D }, 'stock épuisé : zéro jour, rupture aujourd\'hui');
  });

  it('la date de rupture arrondit la couverture au jour le plus proche (22,5 jours : le 23e)', () => {
    const f = fiche({ stock: 45 }); // 2 par jour : 22,5 jours
    assert.equal(f.stock.couvertureJours, 22.5);
    assert.equal(f.stock.ruptureLe, '2026-12-08');
  });

  it('un mois en cours est signalé : la fiche ne le présente pas comme un mois entier', () => {
    const mois = [pm('2025-11', 'P', 300), pm('2026-10', 'P', 200), pm('2026-11', 'P', 140)];
    const f = fiche({ mois }); // dernier jour lu : le 15 novembre
    assert.deepEqual(f.memeMois, [{ annee: 2025, unites: 300, enCours: false }, { annee: 2026, unites: 140, enCours: true }]);
    assert.deepEqual(f.serie.map((x) => [x.mois, x.enCours]).filter(([m]) => m === '2026-10' || m === '2026-11'), [['2026-10', false], ['2026-11', true]]);
    // le dernier jour du mois est lu : le mois est entier
    const fin = ficheProduit({ cle: 'P', ligne: ligneVide('P'), mois, commandes: [], lignes: [], catalogue: null, plage: { de: '2026-11-01', a: '2026-11-30' }, dernierJour: '2026-11-30' });
    assert.equal(fin.memeMois.at(-1)!.enCours, false);
    assert.equal(fin.serie.at(-1)!.enCours, false);
  });

  it('un mois où toute la boutique manque de données : null (jamais 0) quand l\'appelant donne les mois couverts', () => {
    const mois = [pm('2026-01', 'P', 50), pm('2026-03', 'P', 70)];
    const plage = { de: '2026-03-01', a: '2026-03-31' };
    const base = { cle: 'P', ligne: ligneVide('P'), mois, commandes: [], lignes: [], catalogue: null, plage, dernierJour: '2026-03-31' };
    assert.deepEqual(ficheProduit(base).serie.map((x) => [x.mois, x.unites]), [['2026-01', 50], ['2026-02', 0], ['2026-03', 70]], 'sans information de couverture : déduite des lignes reçues');
    const f = ficheProduit({ ...base, moisCouverts: new Set(['2026-01', '2026-03']) });
    assert.deepEqual(f.serie.map((x) => [x.mois, x.unites, x.caCentimes, x.margeCentimes]), [['2026-01', 50, null, null], ['2026-02', null, null, null], ['2026-03', 70, null, null]]);
  });

  it('au plus trois recommandations, dans l\'ordre de priorité', () => {
    const rachat = racheteuses(25, () => 40, 56);
    const mois = [pm('2026-10', 'P', 60, 100_000, 80_000), pm('2026-10', 'Q', 60, 100_000, 40_000), pm('2026-10', 'R', 60, 100_000, 40_000)];
    const inhab: Verdict = { sens: 'baisse', code: 'inhabituelle', ecartRelatif: -0.4, ecartsAnterieurs: [] };
    const f = fiche({ rachat, mois, stock: 20, ligne: { tauxMarge: 0.2, caCentimes: 100_000, unites: 60, unitesReference: 100, ecartUnitesRelatif: -0.4, verdict: inhab } });
    assert.deepEqual(codes(f), ['relancer_acheteuses', 'reassort', 'verifier_prix'], 'verifier_fiche est la quatrième : écartée');
    assert.equal(f.recommandations.length, 3);
  });
});

describe('produits à mettre en avant', () => {
  const l = (cle: string, unites: number, ecart: number | null): LigneProduit => ({ ...ligneVide(cle), titre: `T ${cle}`, unites, ecartUnitesRelatif: ecart });
  it('les 3 premiers en unités puis les 3 qui montent le plus parmi ceux de plus de 30 unités ; jamais plus de 5, sans doublon', () => {
    const lignes = [l('a', 500, 0.1), l('b', 400, -0.2), l('c', 300, 0.05), l('d', 200, 0.9), l('e', 100, 0.5), l('f', 40, 2), l('g', 29, 5), l('h', 35, 0.3), l('i', 30, 4)];
    const r = produitsAPousser(lignes);
    assert.deepEqual(r.map((x) => [x.cle, x.raison]), [['a', 'meilleures_ventes'], ['b', 'meilleures_ventes'], ['c', 'meilleures_ventes'], ['f', 'monte'], ['d', 'monte']]);
    assert.deepEqual(produitsAPousser([]), []);
    assert.deepEqual(produitsAPousser([l('z', 0, null)]), [], 'un produit sans vente n\'est pas poussé');
  });
});

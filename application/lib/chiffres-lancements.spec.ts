// Lot P : lancements de produits et courbe de lancement moyenne. Jeux synthétiques, quartiles calculés à la main.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { jourPlus } from '../../store/ventes-calcul.ts';
import { courbeLancement } from './chiffres-lancements.ts';
import type { CourbeLancementEntree, LigneHisto, ProduitCatalogue } from './chiffres-lancements.ts';
import { catalogueFictif, ligneFictive } from './chiffres-produits-jeux.ts';

// miroir de application/lib/chiffres-prevision.ts (lot V), §F.6 : la courbe doit lui être assignable
interface CourbeLancementV { nbProduits: number; parMois: { k: number; nbProduits: number; caMoyenCentimes: number; caQ1Centimes: number; caQ3Centimes: number }[] }
const assignable = (c: CourbeLancementEntree): CourbeLancementV => c;

const D = '2026-11-15';
const OUVERTURE = '2024-10-22';
let ref = 1;
const prod = (cle: string, creeLe: string | null, titre = `Gel test ${cle}`): ProduitCatalogue => ({ ...catalogueFictif(1, () => null)[0]!, cle, produitId: ref++, titre, creeLe: creeLe === null ? null : new Date(`${creeLe}T09:00:00Z`) });
const vente = (cle: string, jour: string, ca: number | null = 1000): LigneHisto => ligneFictive(ref++, jour, cle, ca);
// Une ligne au milieu de chaque bloc de 30 jours écoulé : CA = 1000 × rang × k
const blocs = (cle: string, premier: string, rang: number, n: number): LigneHisto[] => Array.from({ length: n }, (_, i) => vente(cle, jourPlus(premier, 30 * i + 5), 1000 * rang * (i + 1)));
const entree = (catalogue: ProduitCatalogue[], lignes: LigneHisto[], o: Partial<Parameters<typeof courbeLancement>[0]> = {}) => ({ lignes, catalogue, premierJourDetail: OUVERTURE, dernierJour: D, ...o });

function monde() {
  const catalogue: ProduitCatalogue[] = []; const lignes: LigneHisto[] = [];
  for (let i = 1; i <= 6; i++) {
    catalogue.push(prod(`L${i}`, '2025-06-01'));
    lignes.push(vente(`L${i}`, '2025-06-10', 1000 * i), ...blocs(`L${i}`, '2025-06-10', i, 12).slice(1)); // bloc 1 = la première ligne, blocs 2 à 12 ensuite
  }
  catalogue.push(prod('R', '2026-10-01'), prod('R2', '2026-10-20'), prod('N', '2026-09-20'), prod('Ancien', '2024-10-30'), prod('Tard', '2025-06-01'));
  lignes.push(vente('R', '2026-10-10', 7000), vente('R2', '2026-11-02', 500), vente('N', '2026-09-25', null), vente('Ancien', '2025-01-10'), vente('Tard', '2025-09-01'), vente('Absent', '2025-02-02'));
  return { catalogue, lignes };
}

describe('lancements', () => {
  const { catalogue, lignes } = monde();
  const r = courbeLancement(entree(catalogue, lignes));

  it('un vrai lancement : produit du catalogue créé 30 jours au moins après l\'ouverture, première vente dans les 60 jours', () => {
    assert.deepEqual(r.produits.map((p) => p.cle), ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'N', 'R', 'R2']);
    assert.deepEqual(r.produits[0], { cle: 'L1', titre: 'Gel test L1', premierJour: '2025-06-10', creeLe: new Date('2025-06-01T09:00:00Z') });
    assert.ok(!r.produits.some((p) => p.cle === 'Ancien'), 'créé avant l\'ouverture + 30 jours : date de lancement inconnue (censure à gauche)');
    assert.ok(!r.produits.some((p) => p.cle === 'Tard'), 'première vente 92 jours après la création');
    assert.deepEqual(r.exclus, { sansCatalogue: 1, anterieursALouverture: 1, sansCaConnu: 1 });
  });

  it('bornes : 30 jours après l\'ouverture inclus (21 novembre 2024), 60 jours après la création inclus', () => {
    const c = [prod('A', '2024-11-21'), prod('B', '2024-11-20'), prod('C', '2025-06-01'), prod('D', '2025-06-01')];
    const l = [vente('A', '2024-12-01'), vente('B', '2024-12-01'), vente('C', '2025-07-31'), vente('D', '2025-08-01')];
    assert.deepEqual(courbeLancement(entree(c, l)).produits.map((p) => p.cle), ['A', 'C']);
  });

  it('une création sans date est antérieure à l\'ouverture (date de lancement inconnue)', () => {
    const x = courbeLancement(entree([prod('A', null)], [vente('A', '2025-01-01')]));
    assert.deepEqual([x.produits.length, x.exclus.anterieursALouverture], [0, 1]);
    assert.equal(courbeLancement(entree([prod('A', '2025-06-01')], [vente('A', '2025-06-02')], { premierJourDetail: null })).produits.length, 0, 'ouverture inconnue : aucun lancement certain');
  });

  it('courbe : blocs de 30 jours entièrement écoulés, moyenne et quartiles du CA par produit, nombre de produits par bloc', () => {
    const c = r.courbe!;
    assert.equal(c.nbProduits, 7, 'six produits et R au bloc 1 ; N (CA inconnu) et R2 (bloc non écoulé) exclus');
    assert.equal(c.parMois.length, 12);
    assert.deepEqual(c.parMois[0], { k: 1, nbProduits: 7, caMoyenCentimes: 4000, caQ1Centimes: 2500, caQ3Centimes: 5500 });
    assert.deepEqual(c.parMois[1], { k: 2, nbProduits: 6, caMoyenCentimes: 7000, caQ1Centimes: 4500, caQ3Centimes: 9500 }, 'R n\'a pas de bloc 2 écoulé');
    assert.deepEqual(c.parMois[11], { k: 12, nbProduits: 6, caMoyenCentimes: 3500 * 12, caQ1Centimes: 2250 * 12, caQ3Centimes: 4750 * 12 });
    assert.equal(assignable(c).nbProduits, 7);
  });

  it('blocs : le jour 29 est dans le bloc 1, le jour 30 dans le bloc 2 ; un bloc sans vente compte 0', () => {
    const c: ProduitCatalogue[] = []; const l: LigneHisto[] = [];
    for (let i = 0; i < 5; i++) { c.push(prod(`Z${i}`, '2025-06-01')); l.push(vente(`Z${i}`, '2025-06-10', 1000), vente(`Z${i}`, jourPlus('2025-06-10', 29), 500), vente(`Z${i}`, jourPlus('2025-06-10', 30), 2000)); }
    const k = courbeLancement(entree(c, l)).courbe!.parMois;
    assert.deepEqual([k[0]!.caMoyenCentimes, k[1]!.caMoyenCentimes, k[2]!.caMoyenCentimes], [1500, 2000, 0]);
  });

  it('un bloc non écoulé à la fin de plage n\'entre pas dans la courbe (dernier jour du bloc ≤ fin de plage)', () => {
    const c: ProduitCatalogue[] = []; const l: LigneHisto[] = [];
    for (let i = 0; i < 5; i++) { c.push(prod(`Z${i}`, '2026-09-01')); l.push(vente(`Z${i}`, '2026-10-01', 1000)); }
    const fin = jourPlus('2026-10-01', 29); // dernier jour du bloc 1
    assert.equal(courbeLancement(entree(c, l, { dernierJour: fin })).courbe!.nbProduits, 5);
    assert.equal(courbeLancement(entree(c, l, { dernierJour: jourPlus(fin, -1) })).courbe, null, 'le bloc 1 n\'est pas fini : aucun produit retenu');
  });

  it('courbe publiée seulement avec 5 produits au bloc 1', () => {
    const c = Array.from({ length: 4 }, (_, i) => prod(`Z${i}`, '2025-06-01')); const l = c.flatMap((p) => blocs(p.cle, '2025-06-10', 1, 2));
    const quatre = courbeLancement(entree(c, l));
    assert.equal(quatre.courbe, null);
    assert.equal(quatre.produits.length, 4, 'les lancements sont listés même sans courbe');
    const c5 = [...c, prod('Z4', '2025-06-01')];
    assert.notEqual(courbeLancement(entree(c5, [...l, ...blocs('Z4', '2025-06-10', 1, 2)])).courbe, null);
  });

  it('lancements par mois de première vente, moyenne des 12 derniers mois clos (null sous 12 mois de couverture)', () => {
    assert.deepEqual(r.lancementsParMois, [{ mois: '2025-06', n: 6 }, { mois: '2026-09', n: 1 }, { mois: '2026-10', n: 1 }, { mois: '2026-11', n: 1 }]);
    assert.ok(Math.abs(r.moyenneMensuelle12Mois! - 2 / 12) < 1e-12, 'novembre 2025 à octobre 2026 : N et R');
    assert.equal(courbeLancement(entree(catalogue, lignes, { premierJourDetail: '2026-01-01' })).moyenneMensuelle12Mois, null);
    assert.equal(courbeLancement(entree([], [])).courbe, null);
  });
});

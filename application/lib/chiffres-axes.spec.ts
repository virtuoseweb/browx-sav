// « À regarder » (lib/chiffres-axes.ts, lot V, §F.7 de la spécification) : au plus trois constats déterministes, chaque règle à son seuil exact,
// tri par euros connus puis ordre du tableau. Agrégats calculés par chiffres-ventes.ts sur des jours synthétiques ; aucune base.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SEUILS_AXES, evaluerAxes } from './chiffres-axes.ts';
import type { EntreeAxes } from './chiffres-axes.ts';
import { agregerPlage, comparerPlages, decomposerEcart } from './chiffres-ventes.ts';
import type { JourHisto } from './chiffres-ventes.ts';
import { jourHisto } from './chiffres-ventes-jeux.ts';

const MAINTENANT = new Date('2026-11-15T08:00:00Z');
const C = { de: '2026-03-01', a: '2026-03-03' };
const R = { de: '2026-02-01', a: '2026-02-03' };
const jours = (p: { de: string }, champs: Partial<JourHisto>) => [0, 1, 2].map((i) => jourHisto(`${p.de.slice(0, 8)}0${i + 1}`, champs));

function periode(c: Partial<JourHisto>, r: Partial<JourHisto>, provisoireCourante = false): EntreeAxes['periode'] {
  const jc = jours(C, c).map((j) => (provisoireCourante ? { ...j, calculeLe: new Date('2026-03-10T12:00:00Z') } : j));
  const courante = agregerPlage(jc, C, MAINTENANT);
  const reference = agregerPlage(jours(R, r), R, MAINTENANT);
  return { courante, reference, comparaison: comparerPlages(courante, reference), decomposition: decomposerEcart(courante, reference) };
}
const NEUTRE: EntreeAxes = {
  periode: periode({}, {}),
  produits3Mois: [{ cle: 'p:1', titre: 'Gel test A', unitesCourantes: 100, unitesReference: 100 }],
  groupes: [{ cle: 'g1', abonnees: 100 }, { cle: 'g2', abonnees: null }],
  concentration: { part5Premiers: 0.59 },
  clientele: { perduesCourantes: 119, perduesReference: 100 },
  ruptures: [{ cle: 'p:2', titre: 'Gel test B', couvertureJours: 14, rang: 1 }, { cle: 'p:3', titre: 'Gel test C', couvertureJours: 2, rang: 11 }],
};
const codes = (e: Partial<EntreeAxes>) => evaluerAxes({ ...NEUTRE, ...e }).map((x) => x.code);

describe('constats « À regarder » (§F.7)', () => {
  it('seuils visibles en code, à valider par la direction', () => {
    assert.deepEqual(SEUILS_AXES, { panierRecul: -0.05, remboursementsPoints: 0.02, produitBaisse: -0.2, produitMinUnitesRef: 30, groupeMin: 100, dependance: 0.6, margePoints: 0.03, perduesHausse: 0.2, ruptureJours: 14 });
  });

  it('rien d\'inhabituel : aucun constat ; entrées absentes : aucun constat', () => {
    assert.deepEqual(evaluerAxes(NEUTRE), []);
    assert.deepEqual(evaluerAxes({ periode: null, produits3Mois: null, groupes: null, concentration: null, clientele: null, ruptures: null }), []);
  });

  it('panier en recul : à −5 % exactement, oui ; à −4,9 %, non ; valeur = effet panier', () => {
    const e = evaluerAxes({ ...NEUTRE, periode: periode({ totalCentimes: 95_000 }, {}) });
    assert.deepEqual(e.map((x) => x.code), ['panier_recul']);
    assert.equal(e[0]!.valeurCentimes, -15_000);
    assert.equal(e[0]!.lien, 'ventes');
    assert.equal(e[0]!.chiffres.panierRelatif, -0.05);
    assert.equal(e[0]!.chiffres.partRemisePoints, null);
    assert.deepEqual(codes({ periode: periode({ totalCentimes: 95_100 }, {}) }), []);
    const remise = evaluerAxes({ ...NEUTRE, periode: periode({ totalCentimes: 95_000, remisesCentimes: 5_000 }, { remisesCentimes: 2_000 }) });
    assert.ok((remise[0]!.chiffres.partRemisePoints ?? 0) >= 0.02);
    assert.deepEqual(codes({ periode: periode({ totalCentimes: 95_000 }, { commandes: 0, totalCentimes: 0, devise: null }) }), []);
  });

  it('remboursements en hausse : +2 points, périodes complètes et non provisoires', () => {
    const e = evaluerAxes({ ...NEUTRE, periode: periode({ rembourseCentimes: 7_000 }, { rembourseCentimes: 5_000 }) });
    assert.deepEqual(e.map((x) => x.code), ['remboursements_hausse']);
    assert.equal(e[0]!.valeurCentimes, 6_000);
    assert.equal(e[0]!.lien, 'sav');
    assert.deepEqual(codes({ periode: periode({ rembourseCentimes: 6_900 }, { rembourseCentimes: 5_000 }) }), []);
    assert.deepEqual(codes({ periode: periode({ rembourseCentimes: 7_000 }, { rembourseCentimes: 5_000 }, true) }), []);
  });

  it('produit en baisse sur 3 mois : −20 % et 30 unités en référence', () => {
    const p = (c: number, r: number) => [{ cle: 'p:9', titre: 'Gel test Z', unitesCourantes: c, unitesReference: r }];
    const e = evaluerAxes({ ...NEUTRE, produits3Mois: [...NEUTRE.produits3Mois!, ...p(24, 30)] });
    assert.deepEqual(e.map((x) => x.code), ['produit_baisse_3_mois']);
    assert.equal(e[0]!.valeurCentimes, null);
    assert.equal(e[0]!.chiffres.indice, 1);
    assert.equal(e[0]!.chiffres.unitesReference, 30);
    assert.deepEqual(codes({ produits3Mois: p(25, 30) }), []);
    assert.deepEqual(codes({ produits3Mois: p(20, 29) }), []);
  });

  it('groupe à relancer (plus de 100), dépendance (60 %), clientes perdues (+20 %), rupture proche (top 10, moins de 14 jours)', () => {
    assert.deepEqual(codes({ groupes: [{ cle: 'g', abonnees: 101 }] }), ['groupe_a_relancer']);
    assert.deepEqual(codes({ concentration: { part5Premiers: 0.6 } }), ['dependance_produits']);
    assert.deepEqual(codes({ clientele: { perduesCourantes: 120, perduesReference: 100 } }), ['clientes_perdues_hausse']);
    assert.deepEqual(codes({ clientele: { perduesCourantes: 5, perduesReference: 0 } }), []);
    const r = evaluerAxes({ ...NEUTRE, ruptures: [{ cle: 'p:4', titre: 'Gel test D', couvertureJours: 13, rang: 10 }] });
    assert.deepEqual(r.map((x) => x.code), ['rupture_proche']);
    assert.equal(r[0]!.chiffres.rang, 10);
    assert.equal(r[0]!.lien, 'produits');
  });

  it('marge en recul : −3 points, deux périodes à marge connue ; valeur = Δ taux × CA produits courant', () => {
    const e = evaluerAxes({ ...NEUTRE, periode: periode({ coutCentimes: 43_000 }, {}) });
    assert.deepEqual(e.map((x) => x.code), ['marge_recul']);
    assert.equal(e[0]!.valeurCentimes, -9_000);
    assert.deepEqual(codes({ periode: periode({ coutCentimes: 42_900 }, {}) }), []);
    // Marge de référence inconnue (montants par produit absents) : aucun constat. Le détail par commande n'y entre plus (VENTES_DETAIL).
    assert.deepEqual(codes({ periode: periode({ coutCentimes: 43_000 }, { caProduitsCentimes: null }) }), []);
  });

  it('tri : euros connus d\'abord par montant décroissant, puis l\'ordre du tableau ; trois au plus', () => {
    const tout: EntreeAxes = {
      periode: periode({ totalCentimes: 90_000, rembourseCentimes: 9_000, coutCentimes: 50_000 }, { rembourseCentimes: 1_000 }),
      produits3Mois: [{ cle: 'p:9', titre: 'Gel test Z', unitesCourantes: 10, unitesReference: 100 }],
      groupes: [{ cle: 'g', abonnees: 500 }],
      concentration: { part5Premiers: 0.9 },
      clientele: { perduesCourantes: 200, perduesReference: 100 },
      ruptures: [{ cle: 'p:4', titre: 'Gel test D', couvertureJours: 3, rang: 1 }],
    };
    const e = evaluerAxes(tout);
    assert.equal(e.length, 3);
    // panier : −30 000 ; remboursements : (0,1 − 0,01) × 270 000 = 24 300 ; marge : taux 0,5 contre 0,6, −0,1 × 300 000 = −30 000
    assert.deepEqual(e.map((x) => [x.code, x.valeurCentimes]), [['panier_recul', -30_000], ['marge_recul', -30_000], ['remboursements_hausse', 24_300]]);
    const sansEuros = evaluerAxes({ ...tout, periode: null });
    assert.deepEqual(sansEuros.map((x) => x.code), ['produit_baisse_3_mois', 'groupe_a_relancer', 'dependance_produits']);
  });
});

describe('signe de valeurCentimes (§F.7, revue V)', () => {
  it('signé : négatif pour un recul de panier ou de marge, positif pour une hausse des remboursements ; le tri porte sur la valeur absolue', () => {
    const e = evaluerAxes({
      ...NEUTRE,
      periode: periode({ totalCentimes: 90_000, rembourseCentimes: 9_000, coutCentimes: 50_000 }, { rembourseCentimes: 1_000 }),
    });
    const v = (code: string) => e.find((x) => x.code === code)?.valeurCentimes;
    assert.ok(v('panier_recul')! < 0);
    assert.ok(v('marge_recul')! < 0);
    assert.ok(v('remboursements_hausse')! > 0);
    assert.equal(e[e.length - 1]!.code, 'remboursements_hausse'); // 24 300 est le plus petit en valeur absolue, bien que seul positif
  });
});

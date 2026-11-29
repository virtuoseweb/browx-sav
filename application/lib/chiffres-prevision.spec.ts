// Prévision de « Mes chiffres » (lib/chiffres-prevision.ts, lot V, §F.1 à §F.6 de la spécification) : moments forts, méthodes comparées, saisonnalité,
// mesure à rebours, masquages, scénarios et apport des lancements. Jours synthétiques à solution connue (chiffres-ventes-jeux.ts) ; aucune base.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { jourPlus, joursDe } from '../../store/ventes-calcul.ts';
import {
  MIN_TESTS, blackFriday, choisirMethode, indicesSaisonniers, mesurerAReculons, momentFortDans, prevoir, prevoirMethode, resumerErreurs,
} from './chiffres-prevision.ts';
import type { ClienteleMois, CourbeLancementEntree, IdMethode, ResultatMethode } from './chiffres-prevision.ts';
import type { JourHisto } from './chiffres-ventes.ts';
import { jourHisto, joursConstants } from './chiffres-ventes-jeux.ts';

const constant = (de: string, a: string, v = 100_000) => joursConstants(de, a, () => v);
const entree = (jours: JourHisto[], dernierJour: string, extra: Partial<Parameters<typeof prevoir>[0]> = {}) => prevoir({ jours, clientele: [], courbe: null, lancementsPrevus: [0, 0, 0], dernierJour, ...extra });

describe('contrats miroirs (§3.4)', () => {
  it('ClienteleMois et CourbeLancementEntree ont exactement les champs de §F.3 et §F.6', () => {
    const c: ClienteleMois = { mois: '2026-01', acquises: 1, sorties: 1, reactivees: 0, actives12: 10 };
    assert.deepEqual(Object.keys(c), ['mois', 'acquises', 'sorties', 'reactivees', 'actives12']);
    const k: CourbeLancementEntree = { nbProduits: 5, parMois: [{ k: 1, nbProduits: 5, caMoyenCentimes: 1, caQ1Centimes: 1, caQ3Centimes: 1 }] };
    assert.deepEqual(Object.keys(k), ['nbProduits', 'parMois']);
    assert.deepEqual(Object.keys(k.parMois[0]!), ['k', 'nbProduits', 'caMoyenCentimes', 'caQ1Centimes', 'caQ3Centimes']);
  });
});

describe('moments forts (§F.2)', () => {
  it('Black Friday : lendemain du 4e jeudi de novembre', () => {
    assert.equal(blackFriday(2018), '2018-11-23');
    assert.equal(blackFriday(2024), '2024-11-29');
    assert.equal(blackFriday(2025), '2025-11-28');
    assert.equal(blackFriday(2026), '2026-11-27');
  });

  it('momentFortDans : du Black Friday au Cyber Monday inclus, premier moment qui croise la plage', () => {
    assert.deepEqual(momentFortDans({ de: '2026-11-01', a: '2026-11-30' }), { nom: 'black_friday_cyber_monday', de: '2026-11-27', a: '2026-11-30' });
    assert.deepEqual(momentFortDans({ de: '2025-12-01', a: '2025-12-31' }), { nom: 'black_friday_cyber_monday', de: '2025-11-28', a: '2025-12-01' });
    assert.equal(momentFortDans({ de: '2025-12-02', a: '2026-11-26' }), null);
    assert.deepEqual(momentFortDans({ de: '2024-01-01', a: '2026-12-31' })?.de, '2024-11-29');
  });
});

describe('méthodes (§F.3) sur des jeux à solution connue', () => {
  it('rythme des 4 semaines : centrale = moyenne des blocs, basse et haute = semaine la plus faible et la plus forte', () => {
    // D = dimanche 14 juin 2026 ; blocs de 7 jours : le plus récent à 400 par jour, puis 300, 200, 100
    const D = '2026-06-14';
    const jours = joursDe(jourPlus(D, -27), D).map((j) => {
      const k = Math.floor((Date.parse(`${D}T00:00:00Z`) - Date.parse(`${j}T00:00:00Z`)) / (7 * 86_400_000));
      return jourHisto(j, { totalCentimes: [400, 300, 200, 100][k]! });
    });
    const s = entree(jours, D);
    assert.equal(s.finDeMois?.etat, 'ok');
    assert.equal(s.finDeMois?.realiseCentimes, 7 * 300 + 7 * 400);
    assert.equal(s.finDeMois?.joursRestants, 16);
    assert.equal(s.finDeMois?.centraleCentimes, 4_900 + 16 * 250);
    assert.equal(s.finDeMois?.basseCentimes, 4_900 + 16 * 100);
    assert.equal(s.finDeMois?.hauteCentimes, 4_900 + 16 * 400);
  });

  it('rythme par jour de semaine exact : lundi 100 … dimanche 700, juin 2026', () => {
    const D = '2026-06-14';
    const dow = (j: string) => { const w = new Date(`${j}T00:00:00Z`).getUTCDay(); return w === 0 ? 7 : w; };
    const jours = joursDe('2026-05-01', D).map((j) => jourHisto(j, { totalCentimes: 100 * dow(j) }));
    assert.equal(prevoirMethode('rythme_28j', jours, [], D, '2026-06'), 5_600 + 5_600 + 100 + 200);
    assert.equal(prevoirMethode('rythme_28j', jours, [], D, '2026-07'), 4 * 2_800 + 300 + 400 + 500);
  });

  it('an dernier × tendance : même mois l\'an dernier × (3 derniers mois clos / les mêmes un an avant)', () => {
    const jours = joursConstants('2024-10-01', '2025-12-31', (j) => (j < '2025-01-01' ? 100 : 200));
    assert.equal(prevoirMethode('an_dernier_tendance', jours, [], '2025-12-31', '2026-01'), 31 * 200 * 2);
    assert.equal(prevoirMethode('an_dernier_tendance', jours.filter((j) => j.jour !== '2024-11-03'), [], '2025-12-31', '2026-01'), null);
    assert.equal(prevoirMethode('an_dernier_tendance', jours, [], '2025-12-31', '2027-01'), null);
  });

  it('clientèle : actives × fréquence × panier ; 6 mois de série exigés', () => {
    const jours = constant('2025-10-01', '2025-12-31'); // 10 commandes par jour, 100 000 par jour
    const serie: ClienteleMois[] = ['2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12'].map((mois) => ({ mois, acquises: 30, sorties: 10, reactivees: 0, actives12: 1_000 }));
    assert.equal(prevoirMethode('clientele', jours, serie, '2025-12-31', '2026-01'), Math.round((1_020 / 1_000) * (9_200_000 / 3)));
    assert.equal(prevoirMethode('clientele', jours, serie, '2025-12-31', '2026-02'), Math.round((1_040 / 1_000) * (9_200_000 / 3)));
    assert.equal(prevoirMethode('clientele', jours, serie.slice(1), '2025-12-31', '2026-01'), null);
  });
});

describe('saisonnalité (§F.4)', () => {
  // 24 mois de 2024-11 à 2026-10, croissance de 10 % par mois, novembre deux fois plus fort
  const serie = Array.from({ length: 24 }, (_, t) => {
    const a = 2024 + Math.floor((10 + t) / 12);
    const m = ((10 + t) % 12) + 1;
    return { mois: `${a}-${String(m).padStart(2, '0')}`, ventesCentimes: Math.round(1_000_000 * 1.1 ** t * (m === 11 ? 2 : 1)) };
  });

  it('le voisin géométrique annule la tendance ; deux observations exigées par mois', () => {
    const s = indicesSaisonniers(serie);
    assert.equal(s.disponible, true);
    assert.equal(s.raison, null);
    assert.equal(s.indices.length, 12);
    assert.equal(s.indices[10], null); // novembre : une seule observation (2025-11), 2024-11 n'a pas d'octobre
    assert.equal(s.indices[9], null); // octobre : 2026-10 n'a pas de novembre
    assert.equal(s.indices[0]!.observations, 2);
    assert.ok(Math.abs(s.indices[0]!.indice - 1) < 1e-5, 'janvier sans saison : 1 malgré 10 % de croissance par mois');
    assert.ok(Math.abs(s.indices[11]!.indice - 1 / Math.SQRT2) < 1e-5, 'décembre, voisin de novembre');
  });

  it('moins de 24 mois : indisponible ; un mois nul n\'est pas observé', () => {
    assert.equal(indicesSaisonniers(serie.slice(1)).raison, 'moins_de_24_mois');
    assert.equal(indicesSaisonniers(serie.slice(1)).disponible, false);
    const trous = serie.map((x, i) => (i % 2 === 0 ? { ...x, ventesCentimes: null } : x));
    assert.equal(indicesSaisonniers([...trous, ...trous.map((x) => ({ ...x, mois: `${Number(x.mois.slice(0, 4)) + 2}${x.mois.slice(4)}` }))]).raison, 'trop_peu_de_mois_observes');
  });
});

// Saison : chaque mois a un niveau à lui, multiplié par 1,5 chaque année ; aucun rythme de semaine. L'an dernier × tendance est exact, le rythme non.
const NIVEAU = [1, 1.4, 0.7, 1.2, 0.8, 1.5, 0.6, 1.3, 0.9, 1.1, 1.6, 0.5];
const saisonnier = constant('2024-10-01', '2026-10-31').map((j) => {
  const a = Number(j.jour.slice(0, 4));
  const m = Number(j.jour.slice(5, 7));
  const t = Math.round(10_000 * NIVEAU[m - 1]! * 1.5 ** (a - 2024));
  return { ...j, totalCentimes: t };
});
const trouver = (r: ResultatMethode[], id: IdMethode, h: 0 | 1 | 2 | 3) => r.find((x) => x.id === id && x.horizon === h)!;

describe('mesure à rebours (§F.5)', () => {
  it('erreurs : moyenne, 80e centile au rang le plus proche (jamais la médiane), pire, biais ; nulle sous 6 tests', () => {
    const e = resumerErreurs([0.01, -0.02, 0.03, -0.04, 0.05, 0.06, -0.07, 0.08, 0.09, -0.10], 2)!;
    assert.ok(Math.abs(e.moyenne - 0.055) < 1e-12);
    assert.equal(e.e80, 0.08);
    assert.equal(e.pire, 0.1);
    assert.ok(Math.abs(e.biais - 0.009) < 1e-12);
    assert.equal(e.tests, 10);
    assert.equal(e.exclusMomentFort, 2);
    assert.equal(MIN_TESTS, 6);
    assert.equal(resumerErreurs([0.1, 0.1, 0.1, 0.1, 0.1], 0), null);
    assert.equal(resumerErreurs([0.1, 0.2, 0.3, 0.4, 0.5, 0.6], 0)!.e80, 0.5);
  });

  it('une méthode bat nettement la référence : elle est choisie', () => {
    const r = mesurerAReculons(saisonnier, [], '2026-10-31');
    assert.equal(r.length, 20);
    const ref = trouver(r, 'rythme_28j', 0);
    const ad = trouver(r, 'an_dernier_tendance', 0);
    assert.ok(ref.erreur !== null && ref.erreur.moyenne > 0.02, JSON.stringify(ref.erreur));
    assert.ok(ad.erreur !== null && ad.erreur.moyenne < 1e-3, JSON.stringify(ad.erreur));
    assert.equal(ad.erreur.tests, 10);
    assert.equal(ad.applicable, false); // D est le dernier jour du mois : pas de fin de mois à prévoir
    assert.equal(choisirMethode(r, 0), 'rythme_28j'); // une méthode inapplicable n'est jamais choisie
    assert.equal(choisirMethode(r, 1), 'an_dernier_tendance');
    assert.equal(choisirMethode(r, 3), 'an_dernier_tendance');
    assert.equal(trouver(r, 'clientele', 1).applicable, false);
    assert.equal(trouver(r, 'clientele', 1).erreur, null);
  });

  it('aucune ne la bat : la référence reste (mars 2025 doublé fausse l\'an dernier bien plus que le rythme)', () => {
    const jours = constant('2024-10-01', '2026-10-31').map((j) => (j.jour.startsWith('2025-03') ? { ...j, totalCentimes: 200_000 } : j));
    const r = mesurerAReculons(jours, [], '2026-10-31');
    const ad = trouver(r, 'an_dernier_tendance', 0).erreur!;
    const ref = trouver(r, 'rythme_28j', 0).erreur!;
    assert.ok(ad.moyenne > 0.15 && ref.moyenne < 0.05, `${ad.moyenne} ${ref.moyenne}`);
    assert.ok(trouver(r, 'an_dernier_tendance', 1).applicable);
    assert.ok(trouver(r, 'an_dernier_tendance', 1).erreur!.moyenne > 0.9 * trouver(r, 'rythme_28j', 1).erreur!.moyenne);
    assert.equal(choisirMethode(r, 1), 'rythme_28j');
    assert.equal(choisirMethode(r, 2), 'rythme_28j');
  });

  it('origines : celles qui croisent un moment fort sont exclues et comptées ; un jour manquant exclut sans compter', () => {
    const r = mesurerAReculons(constant('2024-10-01', '2026-10-31'), [], '2026-10-31');
    const e = trouver(r, 'rythme_28j', 0).erreur!;
    assert.equal(e.tests, 20); // 24 mois clos de 2024-11 à 2026-10, moins novembre et décembre 2024 et 2025
    assert.equal(e.exclusMomentFort, 4);
    assert.equal(e.moyenne, 0);
  });

  it('jamais un manquant compté zéro : prevoirMethode du rythme rend null si un jour des 28 manque, aux deux bords et au milieu', () => {
    const D = '2026-06-14';
    const base = constant('2026-04-01', D);
    for (const cible of ['2026-06', '2026-07']) {
      assert.notEqual(prevoirMethode('rythme_28j', base, [], D, cible), null, cible);
      for (const trou of [D, jourPlus(D, -13), jourPlus(D, -27), '2026-05-20']) {
        assert.equal(prevoirMethode('rythme_28j', base.filter((j) => j.jour !== trou), [], D, cible), null, `${cible} sans ${trou}`);
        assert.equal(prevoirMethode('rythme_28j', base.map((j) => (j.jour === trou ? { ...j, totalCentimes: null } : j)), [], D, cible), null, `${cible} illisible ${trou}`);
      }
    }
  });

  it('un jour manquant dans un mois exclut des origines sans les compter comme moment fort ; aucun test ne le complète par zéro', () => {
    const plein = constant('2024-10-01', '2026-10-31');
    const troue = plein.filter((j) => j.jour !== '2025-06-10');
    const a = mesurerAReculons(plein, [], '2026-10-31');
    const b = mesurerAReculons(troue, [], '2026-10-31');
    for (const id of ['rythme_28j', 'an_dernier_tendance'] as const) {
      for (const h of [0, 1, 2, 3] as const) {
        const ea = trouver(a, id, h).erreur!;
        const eb = trouver(b, id, h).erreur; // null sous 6 tests : an_dernier_tendance perd trois mois de base autour du trou
        if (eb === null) continue;
        assert.equal(eb.exclusMomentFort, ea.exclusMomentFort, `${id} h${h} : exclus inchangés`);
        assert.ok(eb.tests < ea.tests, `${id} h${h} : moins de tests (${eb.tests} contre ${ea.tests})`);
        assert.equal(eb.moyenne, 0, `${id} h${h} : jeu constant, aucune erreur ; un zéro aurait créé une erreur`);
      }
    }
    assert.equal(trouver(b, 'an_dernier_tendance', 3).erreur, null);
    // rythme : juin 2025 (total du mois illisible) ; en plus, pour h ≥ 1, l'origine de fin juin dont la base contient le jour manquant
    assert.equal(trouver(b, 'rythme_28j', 0).erreur!.tests, trouver(a, 'rythme_28j', 0).erreur!.tests - 1);
    assert.equal(trouver(b, 'rythme_28j', 1).erreur!.tests, trouver(a, 'rythme_28j', 1).erreur!.tests - 2);
  });

  it('F.5 à la lettre : une origine est exclue si son bloc de 28 jours OU le mois cible croise un moment fort (pas les mois intermédiaires)', () => {
    const r = mesurerAReculons(constant('2024-10-01', '2026-10-31'), [], '2026-10-31');
    // cibles de 2025-01 à 2026-10 : 22 ; h = 3, exclues : février (bloc de fin novembre), novembre et décembre ; janvier (origine fin octobre) est testé
    assert.equal(trouver(r, 'rythme_28j', 3).erreur!.tests, 18);
    assert.equal(trouver(r, 'rythme_28j', 3).erreur!.exclusMomentFort, 6);
    assert.equal(trouver(r, 'rythme_28j', 0).erreur!.tests, 20);
    assert.equal(trouver(r, 'rythme_28j', 0).erreur!.exclusMomentFort, 4);
    assert.deepEqual([1, 2].map((h) => [trouver(r, 'rythme_28j', h as 1 | 2).erreur!.tests, trouver(r, 'rythme_28j', h as 1 | 2).erreur!.exclusMomentFort]), [[20, 4], [18, 6]]); // main calcul : 24 cibles moins 4 ; 23 moins 5, plus novembre 2024 compté sans données
  });

  it('sous 6 tests, aucune erreur (5 mois testables) ; à 6 tests, l\'erreur est donnée', () => {
    assert.equal(trouver(mesurerAReculons(constant('2026-01-01', '2026-06-30'), [], '2026-06-30'), 'rythme_28j', 0).erreur, null);
    assert.equal(trouver(mesurerAReculons(constant('2026-01-01', '2026-07-31'), [], '2026-07-31'), 'rythme_28j', 0).erreur?.tests, 6);
  });

  it('choisirMethode : 10 % de mieux exigés, sur 6 tests au moins ; sans mesure, la référence', () => {
    const err = (moyenne: number, tests = 8) => ({ moyenne, e80: moyenne, pire: moyenne, biais: 0, tests, exclusMomentFort: 0 });
    const res = (alt: number, tests = 8, refErr: number | null = 0.1): ResultatMethode[] => [
      { id: 'rythme_28j', horizon: 1, applicable: true, erreur: refErr === null ? null : err(refErr) },
      { id: 'saison', horizon: 1, applicable: true, erreur: err(alt, tests) },
    ];
    assert.equal(choisirMethode(res(0.095), 1), 'rythme_28j');
    assert.equal(choisirMethode(res(0.0901), 1), 'rythme_28j');
    assert.equal(choisirMethode(res(0.09), 1), 'saison');
    assert.equal(choisirMethode(res(0.05, 5), 1), 'rythme_28j');
    assert.equal(choisirMethode(res(0.05, 8, null), 1), 'rythme_28j');
    assert.equal(choisirMethode(res(0.05), 2), 'rythme_28j');
  });
});

describe('sorties de la prévision (§F.6)', () => {
  it('masquages : jour manquant (jamais remplacé par zéro), historique court, mois terminé, devise mixte', () => {
    const D = '2026-06-14';
    const base = constant('2026-04-01', D);
    const trou = entree(base.filter((j) => j.jour !== '2026-06-02'), D);
    assert.equal(trou.finDeMois?.etat, 'masquee');
    assert.equal(trou.finDeMois?.motif, 'jour_manquant');
    assert.equal(trou.finDeMois?.centraleCentimes, null);
    assert.ok(trou.mois.every((m) => m.etat === 'masquee' && m.motif === 'jour_manquant' && m.centralCentimes === null));
    const illisible = entree(base.map((j) => (j.jour === '2026-05-20' ? { ...j, totalCentimes: null } : j)), D);
    assert.equal(illisible.finDeMois?.motif, 'jour_manquant');
    assert.equal(entree(constant('2026-06-01', D), D).finDeMois?.motif, 'historique_court');
    const fin = entree(constant('2026-04-01', '2026-06-30'), '2026-06-30');
    assert.equal(fin.finDeMois?.motif, 'mois_termine');
    assert.equal(fin.finDeMois?.realiseCentimes, 3_000_000);
    assert.equal(fin.finDeMois?.joursRestants, 0);
    const chf = entree(base.map((j) => (j.jour === '2026-06-10' ? { ...j, devise: 'CHF' } : j)), D);
    assert.equal(chf.finDeMois?.motif, 'devise_mixte');
    assert.equal(entree([], D).finDeMois, null);
  });

  it('moment fort observé : la prévision est donnée par la méthode des moments forts (ventes constantes : effet 1)', () => {
    const s = entree(constant('2024-10-01', '2026-11-14'), '2026-11-14');
    assert.equal(s.finDeMois?.etat, 'ok');
    assert.equal(s.finDeMois?.methode, 'moments_forts');
    assert.equal(s.finDeMois?.momentFort?.de, '2026-11-27');
    assert.equal(s.finDeMois?.reperAnDernierCentimes, 3_000_000);
    assert.equal(s.finDeMois?.centraleCentimes, 3_000_000);
    assert.deepEqual(s.mois.map((m) => [m.mois, m.etat, m.methode, m.centralCentimes]), [
      ['2026-12', 'ok', 'moments_forts', 3_100_000], ['2027-01', 'ok', 'moments_forts', 3_100_000], ['2027-02', 'ok', 'moments_forts', 2_800_000],
    ]);
    const bf = s.moments.find((m) => m.id === 'black_friday')!;
    assert.deepEqual(bf.mesures.map((m) => [m.annee, m.de, m.a, m.effet]), [[2024, '2024-11-25', '2024-12-02', 1], [2025, '2025-11-24', '2025-12-01', 1]]);
    assert.deepEqual([bf.effet, bf.effetEnCours, bf.progression, bf.enCours, bf.prochaine.de, bf.attenduCentimes, bf.ordinaireCentimes], [1, null, 0, false, '2026-11-23', 800_000, 800_000]);
  });

  it('moment fort jamais observé : la prévision reste masquée, aucun chiffre inventé', () => {
    const s = entree(constant('2026-08-05', '2026-11-14'), '2026-11-14');
    assert.equal(s.finDeMois?.etat, 'masquee');
    assert.equal(s.finDeMois?.motif, 'moment_fort');
    assert.equal(s.finDeMois?.centraleCentimes, null);
    assert.deepEqual(s.mois.map((m) => [m.etat, m.motif]), [['masquee', 'moment_fort'], ['masquee', 'moment_fort'], ['masquee', 'moment_fort']]);
    assert.deepEqual(s.moments.map((m) => [m.id, m.mesures.length, m.effet, m.attenduCentimes]), [['soldes_hiver', 0, null, null], ['soldes_ete', 0, null, null], ['black_friday', 0, null, null], ['noel', 0, null, null]]);
  });

  it('formule : rythme ordinaire actuel × effet observé ; la progression de la boutique est portée par le rythme, pas par les ventes de l\'an dernier', () => {
    // semaine du Black Friday à 3 fois le rythme en 2024 et 2025 ; niveau ordinaire 100 000 jusqu'à fin mars 2026, 200 000 ensuite (la boutique a doublé)
    const niveau = (j: string) => (j >= '2026-04-01' ? 200_000 : 100_000);
    const semaineBf = (j: string) => (j >= '2024-11-25' && j <= '2024-12-02') || (j >= '2025-11-24' && j <= '2025-12-01');
    const jours = joursConstants('2024-10-01', '2026-11-14', (j) => niveau(j) * (semaineBf(j) ? 3 : 1));
    const s = entree(jours, '2026-11-14');
    const bf = s.moments.find((m) => m.id === 'black_friday')!;
    assert.deepEqual(bf.mesures.map((m) => [m.annee, m.ventesCentimes, m.ordinaireCentimes, m.effet]), [[2024, 2_400_000, 800_000, 3], [2025, 2_400_000, 800_000, 3]]);
    assert.equal(bf.effet, 3);
    // prochaine occurrence, du 23 au 30 novembre 2026 : 8 jours à 200 000 × 3, dont 3 200 000 de gain sur le rythme ordinaire
    assert.deepEqual([bf.prochaine.de, bf.prochaine.a, bf.attenduCentimes, bf.ordinaireCentimes], ['2026-11-23', '2026-11-30', 4_800_000, 1_600_000]);
    // novembre 2026 : 14 jours réalisés + 8 jours ordinaires + 8 jours de Black Friday à l'effet 3, au niveau de 2026
    assert.equal(s.finDeMois?.centraleCentimes, 14 * 200_000 + 8 * 200_000 + 8 * 600_000);
    assert.equal(s.finDeMois?.reperAnDernierCentimes, 23 * 100_000 + 7 * 300_000); // le même mois l'an dernier, deux fois plus bas : jamais la base du calcul
    // décembre 2026 : le Cyber Monday est passé ; Noël (effet 1 ici) du 1er au 24
    assert.equal(s.mois[0]!.centralCentimes, 31 * 200_000);
  });

  it('boutique qui grandit : l\'effet est mesuré contre le rythme d\'avant ET d\'après, la croissance n\'est pas comptée comme un effet', () => {
    // aucun effet réel : le niveau double simplement le 20 janvier 2026, au milieu des soldes d'hiver (du 7 janvier au 3 février)
    const jours = joursConstants('2025-10-01', '2026-06-30', (j) => (j >= '2026-01-20' ? 200_000 : 100_000));
    const soldes = entree(jours, '2026-06-30').moments.find((m) => m.id === 'soldes_hiver')!.mesures[0]!;
    assert.equal(soldes.ventesCentimes, 13 * 100_000 + 15 * 200_000);
    assert.equal(soldes.ordinaireCentimes, 28 * 150_000); // moyenne de l'avant (100 000) et de l'après (200 000)
    assert.ok(Math.abs(soldes.effet - 1) < 0.03, String(soldes.effet));
    // sans les jours d'après (vu du 10 février), seule la référence d'avant existe : l'effet est alors surestimé, et il sera corrigé dès que l'après est lu
    const tot = entree(jours.filter((j) => j.jour <= '2026-02-10'), '2026-02-10').moments.find((m) => m.id === 'soldes_hiver')!.mesures[0]!;
    assert.equal(tot.ordinaireCentimes, 28 * 100_000);
  });

  it('moment fort en cours : le réalisé de l\'occurrence plus les jours restants à l\'effet observé', () => {
    const semaineBf = (j: string) => (j >= '2024-11-25' && j <= '2024-12-02') || (j >= '2025-11-24' && j <= '2025-12-01') || (j >= '2026-11-23' && j <= '2026-11-30');
    const jours = joursConstants('2024-10-01', '2026-11-26', (j) => 100_000 * (semaineBf(j) ? (j.startsWith('2026') ? 2 : 3) : 1));
    const bf = entree(jours, '2026-11-26').moments.find((m) => m.id === 'black_friday')!;
    // 4 jours lus à l'effet 2 : les 4 jours restants suivent l'effet de cette année, pas le 3 des années passées
    assert.deepEqual([bf.enCours, bf.effet, bf.effetEnCours, bf.attenduCentimes, bf.ordinaireCentimes], [true, 3, 2, 8 * 200_000, 800_000]);
    // moins de 3 jours lus : l'effet des années passées
    const debut = entree(jours.filter((j) => j.jour <= '2026-11-24'), '2026-11-24').moments.find((m) => m.id === 'black_friday')!;
    assert.deepEqual([debut.effetEnCours, debut.attenduCentimes], [null, 2 * 200_000 + 6 * 300_000]);
  });

  it('hors moment fort : prévision et scénarios à ±e80 avec 6 tests ; fourchette des 4 blocs ; suivi de l\'erreur au 15', () => {
    const s = entree(saisonnier, '2026-10-14');
    assert.equal(s.finDeMois?.etat, 'ok');
    assert.equal(s.finDeMois?.erreur?.tests, trouver(s.methodes, 'rythme_28j', 0).erreur?.tests);
    const h1 = s.mois[0]!;
    assert.equal(h1.mois, '2026-11');
    assert.equal(h1.etat, 'ok'); // la fenêtre [D − 27, 30 novembre] contient le Black Friday, observé en 2024 et 2025
    assert.equal(h1.methode, 'moments_forts');
    const t = entree(saisonnier.filter((j) => j.jour <= '2026-07-31'), '2026-07-31');
    const m = t.mois[0]!;
    assert.equal(m.mois, '2026-08');
    assert.equal(m.etat, 'ok');
    assert.equal(m.methode, 'an_dernier_tendance');
    assert.equal(m.methodeMesuree, true);
    assert.equal(m.centralCentimes, Math.round(31 * 10_000 * NIVEAU[7]! * 1.5 ** 2));
    assert.equal(m.prudentCentimes, Math.round(m.centralCentimes! * (1 - m.erreur!.e80)));
    assert.equal(m.optimisteCentimes, Math.round(m.centralCentimes! * (1 + m.erreur!.e80)));
    assert.ok(t.suivi.length >= MIN_TESTS);
    for (const x of t.suivi) {
      assert.equal(x.methode, 'rythme_28j');
      assert.equal(x.erreurRelative, (x.prevuCentimes - x.reelCentimes) / x.reelCentimes);
    }
    assert.equal(t.saisonnalite.indices.length, 12);
  });

  it('sous 6 tests : ni prudent ni optimiste (aucune fourchette qui se prétend statistique)', () => {
    const s = entree(constant('2026-03-01', '2026-06-14'), '2026-06-14');
    assert.equal(s.mois[0]!.etat, 'ok');
    assert.equal(s.mois[0]!.methodeMesuree, false);
    assert.equal(s.mois[0]!.centralCentimes, 3_100_000);
    assert.equal(s.mois[0]!.prudentCentimes, null);
    assert.equal(s.mois[0]!.optimisteCentimes, null);
    assert.equal(s.finDeMois?.basseCentimes, 3_000_000);
  });

  it('apport des lancements : convolution, à part, toujours non mesuré, jamais ajouté au chiffre principal', () => {
    const D = '2026-06-14';
    const jours = constant('2026-03-01', D);
    const courbe: CourbeLancementEntree = { nbProduits: 5, parMois: [1, 2, 3].map((k) => ({ k, nbProduits: 5, caMoyenCentimes: 1_000 * k, caQ1Centimes: 500 * k, caQ3Centimes: 1_500 * k })) };
    const avec = entree(jours, D, { courbe, lancementsPrevus: [2, 1, 0] });
    assert.deepEqual(avec.lancements, [
      { h: 1, centralCentimes: 2_000, basseCentimes: 1_000, hauteCentimes: 3_000, mesure: false },
      { h: 2, centralCentimes: 5_000, basseCentimes: 2_500, hauteCentimes: 7_500, mesure: false },
      { h: 3, centralCentimes: 8_000, basseCentimes: 4_000, hauteCentimes: 12_000, mesure: false },
    ]);
    const sans = entree(jours, D);
    assert.equal(sans.lancements, null);
    assert.deepEqual(avec.mois.map((m) => m.centralCentimes), sans.mois.map((m) => m.centralCentimes));
    assert.equal(avec.finDeMois?.centraleCentimes, sans.finDeMois?.centraleCentimes);
    assert.equal(entree(jours, D, { courbe: { ...courbe, nbProduits: 4 }, lancementsPrevus: [2, 1, 0] }).lancements, null);
    // rapport TTC / CA produits de 1,25 sur 90 jours
    const ttc = entree(jours.map((j) => ({ ...j, caProduitsCentimes: 80_000 })), D, { courbe, lancementsPrevus: [2, 1, 0] });
    assert.equal(ttc.lancements?.[0]?.centralCentimes, 2_500);
  });
});

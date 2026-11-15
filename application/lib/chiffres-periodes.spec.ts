// Périodes et comparaisons de « Mes chiffres » (lib/chiffres-periodes.ts, lot V, §E.1 à §E.3 de la spécification) : paramètres d'URL en liste blanche,
// résolution des plages civiles et glissantes, référence à nombre de jours égal, navigation M-1 et M-n. Fonctions pures, valeurs calculées à la main.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { jourPlus } from '../../store/ventes-calcul.ts';
import { BORNE_PREMIER_JOUR, CHOIX_DEFAUT, PERIODE_JOURS_MAX, enParametres, lireChoix, resoudrePeriode } from './chiffres-periodes.ts';
import type { Choix } from './chiffres-periodes.ts';

const D = '2026-11-14';
const choix = (c: Partial<Choix>): Choix => ({ ...CHOIX_DEFAUT, ...c });
const res = (c: Partial<Choix>, d = D, premier: string | null = '2024-10-22') => resoudrePeriode(choix(c), d, premier);

describe('paramètres d\'URL (§E.1)', () => {
  it('défauts : 30 jours, contre la période d\'avant, mesure des ventes ; aucune erreur', () => {
    assert.deepEqual(CHOIX_DEFAUT, { periode: '30j', ancre: null, du: null, au: null, contre: 'avant', cdu: null, cau: null, mesure: 'ventes' });
    assert.deepEqual(lireChoix({}, D), { choix: CHOIX_DEFAUT, erreurs: [] });
    assert.equal(PERIODE_JOURS_MAX, 1100);
    assert.equal(BORNE_PREMIER_JOUR, '2024-10-01');
  });

  it('chaque valeur invalide replie sur le défaut de sa famille et porte son code', () => {
    assert.deepEqual(lireChoix({ periode: 'decennie' }, D), { choix: CHOIX_DEFAUT, erreurs: ['periode_inconnue'] });
    assert.deepEqual(lireChoix({ periode: '' }, D).erreurs, ['periode_inconnue']);
    assert.deepEqual(lireChoix({ contre: 'hier' }, D), { choix: CHOIX_DEFAUT, erreurs: ['contre_inconnu'] });
    assert.deepEqual(lireChoix({ mesure: 'stock' }, D), { choix: CHOIX_DEFAUT, erreurs: ['mesure_inconnue'] });
    assert.deepEqual(lireChoix({ periode: 'mois', mesure: 'marge', contre: 'an-dernier' }, D), { choix: choix({ periode: 'mois', mesure: 'marge', contre: 'an-dernier' }), erreurs: [] });
  });

  it('ancre : jour de calendrier de 2024-10-01 à D inclus ; une ancre future, antérieure ou impossible est ignorée (ancre_invalide)', () => {
    assert.equal(lireChoix({ periode: 'mois', ancre: D }, D).choix.ancre, D);
    assert.equal(lireChoix({ periode: 'mois', ancre: '2024-10-01' }, D).choix.ancre, '2024-10-01');
    for (const a of [jourPlus(D, 1), '2027-01-01', '2024-09-30', '2026-02-30', '2026-13-01', '14/11/2026', '2026-1-1']) {
      assert.deepEqual(lireChoix({ periode: 'mois', ancre: a }, D), { choix: choix({ periode: 'mois' }), erreurs: ['ancre_invalide'] }, a);
    }
  });

  it('perso : du et au exigés, 2024-10-01 ≤ du ≤ au ≤ D ; sinon repli 30 jours (perso_invalide)', () => {
    assert.deepEqual(lireChoix({ periode: 'perso', du: '2026-03-01', au: '2026-03-31' }, D), { choix: choix({ periode: 'perso', du: '2026-03-01', au: '2026-03-31' }), erreurs: [] });
    for (const p of [{ du: '2026-03-01' }, { au: '2026-03-31' }, { du: '2026-03-31', au: '2026-03-01' }, { du: '2024-09-30', au: '2024-10-05' }, { du: '2026-11-01', au: jourPlus(D, 1) }, { du: '2026-02-29', au: '2026-03-02' }]) {
      assert.deepEqual(lireChoix({ periode: 'perso', ...p }, D), { choix: CHOIX_DEFAUT, erreurs: ['perso_invalide'] }, JSON.stringify(p));
    }
    // du et au hors de perso : ignorés, sans erreur
    assert.deepEqual(lireChoix({ periode: 'mois', du: '2026-03-01', au: '2026-03-31' }, D), { choix: choix({ periode: 'mois' }), erreurs: [] });
  });

  it('perso de 1 100 jours accepté, de 1 101 refusé (bornes incluses)', () => {
    const d = '2028-01-01';
    const du = '2024-10-01';
    assert.deepEqual(lireChoix({ periode: 'perso', du, au: jourPlus(du, 1099) }, d).erreurs, []);
    assert.deepEqual(lireChoix({ periode: 'perso', du, au: jourPlus(du, 1100) }, d), { choix: CHOIX_DEFAUT, erreurs: ['perso_invalide'] });
  });

  it('contre perso : cdu et cau suivent les règles de du et au ; sinon repli « avant » (contre_perso_invalide)', () => {
    assert.deepEqual(lireChoix({ contre: 'perso', cdu: '2025-01-01', cau: '2025-03-31' }, D).choix, choix({ contre: 'perso', cdu: '2025-01-01', cau: '2025-03-31' }));
    for (const p of [{ cdu: '2025-01-01' }, { cdu: '2025-03-31', cau: '2025-01-01' }, { cdu: '2024-01-01', cau: '2024-12-01' }]) {
      assert.deepEqual(lireChoix({ contre: 'perso', ...p }, D), { choix: CHOIX_DEFAUT, erreurs: ['contre_perso_invalide'] }, JSON.stringify(p));
    }
  });

  it('une clé répétée est invalide (cle_repetee, repli de sa famille) ; une clé inconnue est ignorée ; un tableau d\'une valeur vaut la valeur', () => {
    assert.deepEqual(lireChoix({ periode: ['mois', 'annee'] }, D), { choix: CHOIX_DEFAUT, erreurs: ['cle_repetee'] });
    assert.deepEqual(lireChoix({ periode: 'mois', ancre: ['2026-10-01', '2026-10-02'] }, D), { choix: choix({ periode: 'mois' }), erreurs: ['cle_repetee'] });
    assert.deepEqual(lireChoix({ periode: ['mois'], inconnue: 'x', utm_source: ['a', 'b'] }, D), { choix: choix({ periode: 'mois' }), erreurs: [] });
  });

  it('forme canonique : défauts omis, ordre fixe ; relire ses paramètres redonne le même choix (point fixe)', () => {
    assert.equal(enParametres(CHOIX_DEFAUT).toString(), '');
    const c = choix({ periode: 'perso', du: '2026-01-01', au: '2026-02-01', contre: 'perso', cdu: '2025-01-01', cau: '2025-02-01', mesure: 'panier' });
    assert.equal(enParametres(c).toString(), 'periode=perso&du=2026-01-01&au=2026-02-01&contre=perso&cdu=2025-01-01&cau=2025-02-01&mesure=panier');
    assert.equal(enParametres(choix({ periode: 'mois', ancre: '2026-10-31', contre: 'an-dernier' })).toString(), 'periode=mois&ancre=2026-10-31&contre=an-dernier');
    const entrees: Record<string, string | string[] | undefined>[] = [
      {}, { periode: 'mois', ancre: '2026-03-15' }, { periode: 'semaine', contre: 'an-dernier', mesure: 'commandes' }, { periode: 'perso', du: '2025-05-01', au: '2025-06-01', ancre: '2025-05-02' },
      { contre: 'perso', cdu: '2025-01-01', cau: '2025-01-31' }, { periode: 'x', ancre: 'y', mesure: ['a', 'b'] }, { periode: '12mois', ancre: '2026-02-28' },
    ];
    for (const p of entrees) {
      const premier = lireChoix(p, D).choix;
      const relu = lireChoix(Object.fromEntries(enParametres(premier)), D);
      assert.deepEqual(relu, { choix: premier, erreurs: [] }, JSON.stringify(p));
    }
  });
});

describe('résolution des périodes (§E.2) et nombre de jours égal (§E.3)', () => {
  it('mois en cours, du 1er au 14 novembre, contre les 14 premiers jours d\'octobre (jamais le mois entier)', () => {
    const r = res({ periode: 'mois' });
    assert.deepEqual(r.courante, { de: '2026-11-01', a: '2026-11-14' });
    assert.deepEqual(r.naturelle, { de: '2026-11-01', a: '2026-11-30' });
    assert.equal(r.nbJours, 14);
    assert.equal(r.enCours, true);
    assert.deepEqual(r.etiquette, { type: 'mois', annee: 2026, mois: 11, trimestre: null, semestre: null, semaineIso: null });
    assert.deepEqual(r.reference.plage, { de: '2026-10-01', a: '2026-10-14' });
    assert.deepEqual(r.reference.naturelle, { de: '2026-10-01', a: '2026-10-31' });
    assert.equal(r.reference.nbJours, 14);
    assert.equal(r.reference.plafonnee, false);
    assert.equal(r.reference.entiere, false);
    assert.equal(r.reference.longueursDifferentes, false);
    assert.equal(r.reference.etiquette?.mois, 10);
  });

  it('février : référence plafonnée à sa fin naturelle (28 jours, 29 en 2028)', () => {
    const r = res({ periode: 'mois' }, '2026-03-30');
    assert.deepEqual(r.reference.plage, { de: '2026-02-01', a: '2026-02-28' });
    assert.equal(r.reference.plafonnee, true);
    assert.equal(r.reference.nbJours, 28);
    assert.equal(r.reference.longueursDifferentes, true);
    const b = res({ periode: 'mois' }, '2028-03-30');
    assert.deepEqual(b.reference.plage, { de: '2028-02-01', a: '2028-02-29' });
    assert.equal(b.reference.plafonnee, true);
    assert.equal(b.reference.nbJours, 29);
    const sansPlafond = res({ periode: 'mois' }, '2028-03-29');
    assert.deepEqual(sansPlafond.reference.plage, { de: '2028-02-01', a: '2028-02-29' });
    assert.equal(sansPlafond.reference.plafonnee, false);
  });

  it('période terminée : référence prise en entier, longueurs différentes dites (mars contre février)', () => {
    const r = res({ periode: 'mois', ancre: '2026-03-15' });
    assert.deepEqual(r.courante, { de: '2026-03-01', a: '2026-03-31' });
    assert.equal(r.enCours, false);
    assert.equal(r.reference.entiere, true);
    assert.deepEqual(r.reference.plage, { de: '2026-02-01', a: '2026-02-28' });
    assert.equal(r.reference.longueursDifferentes, true);
    assert.equal(r.reference.plafonnee, false);
  });

  it('trimestres de 90 et 92 jours ; trimestre en cours à nombre de jours égal', () => {
    const q1 = res({ periode: 'trimestre', ancre: '2026-02-10' });
    assert.deepEqual(q1.courante, { de: '2026-01-01', a: '2026-03-31' });
    assert.equal(q1.nbJours, 90);
    assert.deepEqual(q1.reference.plage, { de: '2025-10-01', a: '2025-12-31' });
    assert.equal(q1.reference.nbJours, 92);
    assert.equal(q1.reference.longueursDifferentes, true);
    assert.equal(q1.etiquette.trimestre, 1);
    const q3 = res({ periode: 'trimestre', ancre: '2026-08-31' });
    assert.equal(q3.nbJours, 92);
    const q4 = res({ periode: 'trimestre' });
    assert.deepEqual(q4.courante, { de: '2026-10-01', a: '2026-11-14' });
    assert.deepEqual(q4.naturelle, { de: '2026-10-01', a: '2026-12-31' });
    assert.deepEqual(q4.reference.plage, { de: '2026-07-01', a: '2026-08-14' });
    assert.equal(q4.etiquette.trimestre, 4);
  });

  it('semestre en cours : 137 jours depuis le 1er juillet, contre les 137 premiers jours du semestre d\'avant', () => {
    const r = res({ periode: 'semestre' });
    assert.deepEqual(r.courante, { de: '2026-07-01', a: '2026-11-14' });
    assert.deepEqual(r.naturelle, { de: '2026-07-01', a: '2026-12-31' });
    assert.equal(r.nbJours, 137);
    assert.deepEqual(r.reference.plage, { de: '2026-01-01', a: '2026-05-17' });
    assert.equal(r.etiquette.semestre, 2);
    const an = res({ periode: 'annee' });
    assert.deepEqual(an.courante, { de: '2026-01-01', a: '2026-11-14' });
    assert.deepEqual(an.reference.plage, { de: '2025-01-01', a: '2025-11-14' });
    assert.equal(an.etiquette.annee, 2026);
  });

  it('semaine ISO : du lundi au dimanche, autour du 1er janvier et du 29 décembre', () => {
    const j1 = res({ periode: 'semaine', ancre: '2026-01-01' });
    assert.deepEqual(j1.naturelle, { de: '2025-12-29', a: '2026-01-04' });
    assert.deepEqual(j1.etiquette.semaineIso, { annee: 2026, numero: 1 });
    const l = res({ periode: 'semaine', ancre: '2025-12-29' });
    assert.deepEqual(l.naturelle, { de: '2025-12-29', a: '2026-01-04' });
    const dim = res({ periode: 'semaine', ancre: '2024-12-29' });
    assert.deepEqual(dim.naturelle, { de: '2024-12-23', a: '2024-12-29' });
    assert.deepEqual(dim.etiquette.semaineIso, { annee: 2024, numero: 52 });
    const s53 = res({ periode: 'semaine', ancre: '2027-01-01' }, '2027-06-01');
    assert.deepEqual(s53.naturelle, { de: '2026-12-28', a: '2027-01-03' });
    assert.deepEqual(s53.etiquette.semaineIso, { annee: 2026, numero: 53 });
    const enCours = res({ periode: 'semaine' }); // samedi 14 novembre 2026
    assert.deepEqual(enCours.courante, { de: '2026-11-09', a: '2026-11-14' });
    assert.equal(enCours.enCours, true);
    assert.deepEqual(enCours.reference.plage, { de: '2026-11-02', a: '2026-11-07' });
  });

  it('glissantes : 7 jours, 30 jours, 12 mois (le 29 février), sans troncature', () => {
    const s = res({ periode: '7j' });
    assert.deepEqual(s.courante, { de: '2026-11-08', a: '2026-11-14' });
    assert.deepEqual(s.reference.plage, { de: '2026-11-01', a: '2026-11-07' });
    assert.equal(s.enCours, false);
    const t = res({});
    assert.deepEqual(t.courante, { de: '2026-10-16', a: '2026-11-14' });
    assert.deepEqual(t.reference.plage, { de: '2026-09-16', a: '2026-10-15' });
    assert.equal(t.etiquette.annee, null);
    assert.equal(t.reference.etiquette, null);
    const m = res({ periode: '12mois', ancre: '2028-02-29' }, '2028-12-31');
    assert.deepEqual(m.courante, { de: '2027-03-01', a: '2028-02-29' });
    assert.equal(m.nbJours, 366);
    assert.deepEqual(m.reference.plage, { de: '2026-02-28', a: '2027-02-28' });
    assert.equal(m.reference.longueursDifferentes, false);
  });

  it('an dernier : 364 jours pour 7 jours et la semaine (mêmes jours de la semaine), année civile ailleurs ; le 29 février devient le 28', () => {
    const s = res({ periode: '7j', contre: 'an-dernier' });
    assert.deepEqual(s.reference.plage, { de: '2025-11-09', a: '2025-11-15' });
    const w = res({ periode: 'semaine', contre: 'an-dernier' });
    assert.deepEqual(w.reference.naturelle, { de: '2025-11-10', a: '2025-11-16' });
    assert.deepEqual(w.reference.plage, { de: '2025-11-10', a: '2025-11-15' });
    const m = res({ periode: 'mois', contre: 'an-dernier' });
    assert.deepEqual(m.reference.plage, { de: '2025-11-01', a: '2025-11-14' });
    assert.equal(m.reference.etiquette?.annee, 2025);
    const f = res({ periode: '30j', ancre: '2028-02-29', contre: 'an-dernier' }, '2028-12-31');
    assert.deepEqual(f.reference.plage, { de: '2027-01-30', a: '2027-02-28' });
    assert.equal(f.reference.nbJours, 30);
    const fe = res({ periode: 'mois', ancre: '2028-02-29', contre: 'an-dernier' }, '2028-12-31');
    assert.deepEqual(fe.reference.plage, { de: '2027-02-01', a: '2027-02-28' });
    assert.equal(fe.reference.longueursDifferentes, true);
  });

  it('contre perso : la plage choisie telle quelle, longueurs différentes dites', () => {
    const r = res({ periode: 'mois', contre: 'perso', cdu: '2025-06-01', cau: '2025-06-30' });
    assert.deepEqual(r.reference.plage, { de: '2025-06-01', a: '2025-06-30' });
    assert.equal(r.reference.genre, 'perso');
    assert.equal(r.reference.nbJours, 30);
    assert.equal(r.reference.longueursDifferentes, true);
    assert.equal(r.reference.etiquette, null);
  });

  it('couverture : une plage avant le premier jour disponible ou sans historique n\'est pas lisible', () => {
    assert.deepEqual(res({ periode: 'mois' }).couverture, { courante: true, reference: true });
    assert.deepEqual(res({ periode: 'mois', ancre: '2024-11-05' }).couverture, { courante: true, reference: false });
    assert.deepEqual(res({ periode: 'mois', ancre: '2024-10-25' }).couverture, { courante: false, reference: false });
    assert.deepEqual(res({ periode: 'mois' }, D, null).couverture, { courante: false, reference: false });
  });
});

describe('navigation M-1, M-n (§E.2)', () => {
  it('mois d\'avant : ancre au dernier jour du mois d\'avant ; puis M-2 ; suivante revient ; suivante nulle au-delà de D', () => {
    const r = res({ periode: 'mois', contre: 'an-dernier', mesure: 'marge' });
    assert.equal(r.navigation.suivante, null);
    const p1 = r.navigation.precedente!;
    assert.deepEqual(p1, choix({ periode: 'mois', ancre: '2026-10-31', contre: 'an-dernier', mesure: 'marge' }));
    const r1 = resoudrePeriode(p1, D, '2024-10-22');
    assert.deepEqual(r1.courante, { de: '2026-10-01', a: '2026-10-31' });
    assert.equal(r1.navigation.precedente?.ancre, '2026-09-30');
    assert.equal(r1.navigation.suivante?.ancre, '2026-11-01');
  });

  it('M-n : toute période depuis octobre 2024 est atteignable, puis la navigation s\'arrête', () => {
    let c: Choix | null = choix({ periode: 'mois' });
    let pas = 0;
    let dernier = '';
    while (c !== null && pas < 100) {
      const r = resoudrePeriode(c, D, '2024-10-22');
      dernier = r.courante.de;
      c = r.navigation.precedente;
      pas += 1;
    }
    assert.equal(dernier, '2024-10-01');
    assert.equal(pas, 26);
  });

  it('glissantes et perso : décalage de la durée ; la suivante d\'une glissante qui atteint D redevient la période du jour', () => {
    const r = res({ periode: '7j' });
    assert.equal(r.navigation.suivante, null);
    assert.equal(r.navigation.precedente?.ancre, '2026-11-07');
    assert.deepEqual(resoudrePeriode(r.navigation.precedente!, D, null).navigation.suivante, choix({ periode: '7j' }));
    const t = res({ periode: '30j', ancre: '2026-09-01' });
    assert.equal(t.navigation.precedente?.ancre, '2026-08-02');
    assert.equal(t.navigation.suivante?.ancre, '2026-10-01');
    const a = res({ periode: '12mois', ancre: '2026-02-28' });
    assert.equal(a.navigation.precedente?.ancre, '2025-02-28');
    const p = res({ periode: 'perso', du: '2026-03-01', au: '2026-03-10' });
    assert.deepEqual(p.navigation.precedente, choix({ periode: 'perso', du: '2026-02-19', au: '2026-02-28' }));
    assert.deepEqual(p.navigation.suivante, choix({ periode: 'perso', du: '2026-03-11', au: '2026-03-20' }));
    assert.equal(res({ periode: 'perso', du: '2024-10-01', au: '2024-10-10' }).navigation.precedente, null);
  });
});

describe('repli d\'une période invalide : l\'ancre tombe avec elle (§E.1, revue V)', () => {
  const ANCRE = '2025-01-10'; // valide : la phrase « 30 derniers jours » ne doit jamais s\'afficher sur une plage ancrée en 2025
  const cas: [string, Record<string, string | string[]>, string[]][] = [
    ['periode inconnue', { periode: 'xyz' }, ['periode_inconnue']],
    ['periode répétée', { periode: ['mois', 'annee'] }, ['cle_repetee']],
    ['perso sans du ni au', { periode: 'perso' }, ['perso_invalide']],
    ['perso du > au', { periode: 'perso', du: '2026-03-31', au: '2026-03-01' }, ['perso_invalide']],
    ['perso du répété', { periode: 'perso', du: ['2026-03-01', '2026-03-02'], au: '2026-03-31' }, ['cle_repetee']],
  ];
  for (const [nom, p, erreurs] of cas) {
    it(nom, () => {
      assert.deepEqual(lireChoix({ ...p, ancre: ANCRE }, D), { choix: CHOIX_DEFAUT, erreurs });
      assert.equal(res(lireChoix({ ...p, ancre: ANCRE }, D).choix).courante.a, D);
    });
  }
  it('une ancre invalide en plus de la période invalide : les deux codes, repli complet', () => {
    assert.deepEqual(lireChoix({ periode: 'xyz', ancre: '2020-01-01' }, D), { choix: CHOIX_DEFAUT, erreurs: ['periode_inconnue', 'ancre_invalide'] });
  });
  it('une période valide garde son ancre', () => {
    assert.equal(lireChoix({ periode: '30j', ancre: ANCRE }, D).choix.ancre, ANCRE);
  });
});

describe('navigation : cas non réversibles déclarés (revue V)', () => {
  it('perso près de D : suivante tronquée à D (lien valide), la durée n\'est pas conservée ; precedente ne rend pas l\'origine', () => {
    const origine = choix({ periode: 'perso', du: '2026-11-05', au: '2026-11-12' });
    const suivante = resoudrePeriode(origine, D, null).navigation.suivante!;
    assert.deepEqual(suivante, choix({ periode: 'perso', du: '2026-11-13', au: D }));
    assert.deepEqual(lireChoix({ periode: 'perso', du: suivante.du!, au: suivante.au! }, D).erreurs, []); // jamais un lien perso_invalide
    assert.notDeepEqual(resoudrePeriode(suivante, D, null).navigation.precedente, origine);
  });
  it('12mois ancré au 29 février : precedente puis suivante revient au 28 février (effet du 29 février, noté)', () => {
    const d = '2028-12-31';
    const p = resoudrePeriode(choix({ periode: '12mois', ancre: '2028-02-29' }), d, null).navigation.precedente!;
    assert.equal(p.ancre, '2027-02-28');
    assert.equal(resoudrePeriode(p, d, null).navigation.suivante?.ancre, '2028-02-28');
  });
});

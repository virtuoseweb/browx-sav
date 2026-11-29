// Phrases de « Mes chiffres » (lib/chiffres-textes.ts, vague 2, §K.1 et §K.2 de la spécification) : codes et nombres des calculs vers des phrases
// d'équipe. Les plages viennent du vrai resoudrePeriode (lot V) ; chaque phrase est relue contre trouverMotsInterdits. Aucun accès base.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CHOIX_DEFAUT, lireChoix, resoudrePeriode } from './chiffres-periodes.ts';
import type { Choix, CodeChoix } from './chiffres-periodes.ts';
import { agregerPlage, comparerPlages, decomposerEcart } from './chiffres-ventes.ts';
import type { EcartMesure } from './chiffres-ventes.ts';
import { jourHisto, joursConstants } from './chiffres-ventes-jeux.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';
import {
  METHODES_PREVISION, TEXTES, ecartEnMots, phraseErreurPrevision, euros, heureEnMots, jourEnMots, libellePeriode, messageChoix, nombre, phraseActualisation, phraseComparaison, phraseDecomposition,
  phraseConstat, phraseEtatPlage, phraseFraicheur, phraseMotifPrevision, phrasesCouverture, plageEnMots, pourcent, valeurOuAbsence,
  clesRepetees, fourchetteFinDeMois, heuresEnMots, phraseClientelePartielle, phraseCroissance, phraseMarge, phraseProjectionPotentielle, phraseSavCarte,
  METHODES_COURTES, NOMS_MOMENTS, effetEnMots, phraseErreurCourte, phraseMoments, plageCourte,
} from './chiffres-textes.ts';
import type { ResultatActualisation } from '../../jobs/ventes-actualiser.ts';
import type { Verdict } from './chiffres-produits.ts';
import { DEFINITIONS_CLIENTELE, libelleVerdict, phraseDetail, phraseRecommandation, phraseSavLie, phraseStock, raisonAPousser, statutProduit, tauxPour100, tendanceEnMots, valeurClientele } from './chiffres-textes.ts';

const D = '2026-11-14';
const espaces = (s: string): string => s.replace(/[  ]/g, ' ');
const res = (c: Partial<Choix>, premier: string | null = '2024-10-22') => resoudrePeriode({ ...CHOIX_DEFAUT, ...c }, D, premier);
const sur = (t: string) => assert.deepEqual(trouverMotsInterdits(t), [], t);

describe('dates en mots', () => {
  it('jour : « 1er » pour le premier du mois, mois en minuscules, année facultative', () => {
    assert.equal(jourEnMots('2026-11-01'), '1er novembre 2026');
    assert.equal(jourEnMots('2026-11-14'), '14 novembre 2026');
    assert.equal(jourEnMots('2026-02-28', false), '28 février');
  });

  it('plage : un jour, un même mois, une même année, deux années', () => {
    assert.equal(plageEnMots({ de: '2026-11-03', a: '2026-11-03' }), 'le 3 novembre 2026');
    assert.equal(plageEnMots({ de: '2026-11-01', a: '2026-11-14' }), 'du 1er au 14 novembre 2026');
    assert.equal(plageEnMots({ de: '2026-10-16', a: '2026-11-14' }), 'du 16 octobre au 14 novembre 2026');
    assert.equal(plageEnMots({ de: '2025-12-20', a: '2026-01-18' }), 'du 20 décembre 2025 au 18 janvier 2026');
  });

  it('heure de Paris : « 14 h 32 » (heure d\'hiver, UTC+1) et « 9 h 05 »', () => {
    assert.equal(heureEnMots(new Date('2026-11-15T13:32:00Z')), '14 h 32');
    assert.equal(heureEnMots(new Date('2026-07-15T07:05:00Z')), '9 h 05');
  });
});

describe('libellé de la période choisie', () => {
  it('un libellé par type, avec le numéro civil', () => {
    assert.equal(libellePeriode(res({})), '30 derniers jours');
    assert.equal(libellePeriode(res({ periode: '7j' })), '7 derniers jours');
    assert.equal(libellePeriode(res({ periode: 'mois', ancre: '2026-10-05' })), 'Octobre 2026');
    assert.equal(libellePeriode(res({ periode: 'trimestre' })), '4e trimestre 2026');
    assert.equal(libellePeriode(res({ periode: 'trimestre', ancre: '2026-02-01' })), '1er trimestre 2026');
    assert.equal(libellePeriode(res({ periode: 'semestre' })), '2e semestre 2026');
    assert.equal(libellePeriode(res({ periode: 'annee' })), 'Année 2026');
    assert.equal(libellePeriode(res({ periode: 'semaine', ancre: '2026-11-11' })), 'Semaine 46 de 2026');
    assert.equal(libellePeriode(res({ periode: '12mois' })), '12 mois glissants');
    assert.equal(libellePeriode(res({ periode: 'perso', du: '2026-03-01', au: '2026-03-31' })), 'Période personnalisée');
  });
});

describe('phrase « comparé à quoi » (W-M5)', () => {
  it('mois en cours contre le même nombre de jours du mois d\'avant', () => {
    const t = phraseComparaison(res({ periode: 'mois' }));
    assert.equal(t, 'Du 1er au 14 novembre 2026, comparé à la période du 1er au 14 octobre 2026 (même nombre de jours).');
  });

  it('référence plafonnée : mars en cours au 30 contre février entier, dite', () => {
    const p = resoudrePeriode({ ...CHOIX_DEFAUT, periode: 'mois' }, '2026-03-30', '2024-10-22');
    assert.equal(p.reference.plafonnee, true);
    assert.match(phraseComparaison(p), /comparé à la période du 1er au 28 février 2026 \(limitée à la fin de février\)\.$/);
  });

  it('période terminée : la référence est prise en entier, les longueurs différentes sont dites', () => {
    const p = res({ periode: 'mois', ancre: '2026-10-10' });
    assert.equal(p.reference.entiere, true);
    assert.equal(phraseComparaison(p), 'Du 1er au 31 octobre 2026, comparé à la période du 1er au 30 septembre 2026 (mois entiers : 31 jours contre 30, comparez aussi par jour).');
  });

  it('même période l\'an dernier, autre période choisie (longueurs différentes)', () => {
    assert.match(phraseComparaison(res({ contre: 'an-dernier' })), /^Du 16 octobre au 14 novembre 2026, comparé à la même période l'an dernier, du 16 octobre au 14 novembre 2025/);
    const p = res({ contre: 'perso', cdu: '2026-01-01', cau: '2026-01-10' });
    assert.equal(phraseComparaison(p), 'Du 16 octobre au 14 novembre 2026, comparé à la période du 1er au 10 janvier 2026 (30 jours contre 10, comparez aussi par jour).');
  });

  it('référence avant l\'ouverture de la base : « pas de comparaison », jamais une comparaison muette', () => {
    const p = res({ periode: 'mois', ancre: '2024-10-25' });
    assert.equal(p.couverture.reference, false);
    assert.equal(phraseComparaison(p), 'Du 1er au 31 octobre 2024 : la période comparée est avant l\'ouverture de la base, pas de comparaison.');
  });

  it('chaque phrase nomme la période choisie et la période comparée (ou son absence)', () => {
    const cas: Partial<Choix>[] = [{}, { periode: '7j' }, { periode: 'semaine' }, { periode: 'trimestre' }, { periode: 'semestre' }, { periode: 'annee' }, { periode: '12mois' }, { contre: 'an-dernier', periode: '7j' }];
    for (const c of cas) {
      const p = res(c);
      const t = phraseComparaison(p);
      assert.match(t, /comparé à/, JSON.stringify(c));
      assert.ok(t.includes(plageEnMots(p.reference.plage).replace(/^du /, '')) || t.includes(plageEnMots(p.reference.plage)), `${JSON.stringify(c)} : ${t}`);
      sur(t);
    }
  });
});

describe('message d\'un choix non reconnu', () => {
  it('aucun code : rien ; période : les 30 derniers jours s\'affichent ; comparaison et mesure ont leur repli dit', () => {
    assert.equal(messageChoix([]), null);
    for (const c of ['periode_inconnue', 'perso_invalide'] as CodeChoix[]) assert.match(messageChoix([c])!, /n'a pas été reconnu.*30 derniers jours/, c);
    assert.match(messageChoix(['contre_inconnu'])!, /comparaison.*période d'avant/);
    assert.match(messageChoix(['contre_perso_invalide'])!, /comparaison.*période d'avant/);
    assert.match(messageChoix(['mesure_inconnue'])!, /ventes/);
    sur(messageChoix(['periode_inconnue', 'contre_inconnu', 'mesure_inconnue'])!);
  });

  // Revue W1 : le message suit le repli RÉEL de lireChoix (lot V), lu ici sur de vraies adresses fautives ; une date refusée garde la période choisie.
  it('le message dit ce que la page affiche vraiment : date refusée, réglage répété nommé', () => {
    const cas: [string, RegExp][] = [
      ['periode=decennie', /^Ce choix de période n'a pas été reconnu : les 30 derniers jours s'affichent\.$/],
      ['periode=perso&du=2026-02-30&au=2026-03-01', /^Ce choix de période n'a pas été reconnu : les 30 derniers jours s'affichent\.$/],
      ['periode=mois&periode=annee', /^La période est donnée plusieurs fois dans l'adresse : les 30 derniers jours s'affichent\.$/],
      ['periode=perso&du=2026-01-01&du=2026-01-02&au=2026-01-05', /^La période est donnée plusieurs fois dans l'adresse : les 30 derniers jours s'affichent\.$/],
      ['periode=mois&ancre=2099-01-01', /^La date choisie n'a pas été reconnue : la période en cours s'affiche\.$/],
      ['periode=mois&ancre=2026-09-03&ancre=2026-09-04', /^La date est donnée plusieurs fois dans l'adresse : la période en cours s'affiche\.$/],
      ['periode=trimestre&mesure=ventes&mesure=marge', /^La mesure est donnée plusieurs fois dans l'adresse : les ventes s'affichent\.$/],
      ['contre=an-dernier&contre=avant', /^La comparaison est donnée plusieurs fois dans l'adresse : comparaison à la période d'avant\.$/],
      ['contre=perso&cdu=2026-01-01&cdu=2026-01-02&cau=2026-01-09', /^La comparaison est donnée plusieurs fois dans l'adresse : comparaison à la période d'avant\.$/],
    ];
    for (const [q, attendu] of cas) {
      const s = new URLSearchParams(q);
      const params: Record<string, string | string[]> = {};
      for (const k of new Set(s.keys())) { const v = s.getAll(k); params[k] = v.length > 1 ? v : v[0]!; }
      const { choix, erreurs } = lireChoix(params, D);
      const t = messageChoix(erreurs, clesRepetees(params));
      assert.match(t ?? '', attendu, q);
      sur(t!);
      // Cohérence avec la période réellement résolue (le titre du sélecteur) : « 30 derniers jours » seulement si la page affiche les 30 derniers jours.
      if (/30 derniers jours/.test(t!)) assert.equal(choix.periode, '30j', q);
      if (/période en cours/.test(t!)) assert.ok(choix.periode !== '30j' && choix.ancre === null, q);
    }
    // du/au ne sont lus que pour une période personnalisée : répétés ailleurs, ils ne sont pas un réglage refusé.
    assert.deepEqual(clesRepetees({ periode: 'mois', du: ['a', 'b'], mesure: ['ventes', 'marge'] }), ['mesure']);
  });
});

describe('valeurs : absent n\'est jamais 0 (W-M4)', () => {
  it('euros arrondis à l\'euro, null reste null', () => {
    assert.equal(espaces(euros(1_234_567, 'EUR')!), '12 346 €');
    assert.equal(euros(null, 'EUR'), null);
    assert.equal(euros(5_000, null), null);
    assert.equal(nombre(null), null);
    assert.equal(espaces(nombre(16886)!), '16 886');
    assert.equal(espaces(pourcent(0.123)!), '12 %');
    assert.equal(pourcent(null), null);
  });

  it('valeurOuAbsence : une valeur absente se dit, jamais « 0 »', () => {
    assert.equal(valeurOuAbsence(null, 'absent'), 'aucun chiffre');
    assert.equal(valeurOuAbsence(null, 'incomplet'), 'incomplet');
    assert.equal(valeurOuAbsence('0 €', 'ok'), '0 €');
  });

  it('état d\'une plage : absente, incomplète (avec le premier jour manquant), complète', () => {
    const maintenant = new Date('2026-11-15T12:00:00Z');
    const jours = joursConstants('2026-10-01', '2026-10-31', () => 100_000).filter((j) => j.jour !== '2026-10-10');
    assert.equal(phraseEtatPlage(agregerPlage(jours, { de: '2026-10-01', a: '2026-10-31' }, maintenant)), 'Chiffres incomplets : le 10 octobre 2026 manque, aucun total n\'est donné.');
    assert.equal(phraseEtatPlage(agregerPlage([], { de: '2026-10-01', a: '2026-10-31' }, maintenant)), 'Aucun chiffre enregistré sur cette période.');
    assert.equal(phraseEtatPlage(agregerPlage(jours, { de: '2026-10-11', a: '2026-10-31' }, maintenant)), null);
  });
});

describe('écarts : signe et mot, jamais la couleur seule', () => {
  const e = (x: Partial<EcartMesure>): EcartMesure => ({ courante: 1, reference: 1, absolu: 0, relatif: 0, etat: 'ok', ...x });
  it('hausse et baisse en mots, montants en euros, nombres en unités', () => {
    assert.deepEqual({ ...ecartEnMots(e({ absolu: 12_000, relatif: 0.12 }), 'montant', 'EUR'), texte: espaces(ecartEnMots(e({ absolu: 12_000, relatif: 0.12 }), 'montant', 'EUR').texte) }, { sens: 'hausse', texte: '+12 % (hausse de 120 €)' });
    assert.deepEqual({ ...ecartEnMots(e({ absolu: -5, relatif: -0.05 }), 'nombre', null), texte: espaces(ecartEnMots(e({ absolu: -5, relatif: -0.05 }), 'nombre', null).texte) }, { sens: 'baisse', texte: '−5 % (baisse de 5)' });
    assert.equal(ecartEnMots(e({ absolu: 0, relatif: 0 }), 'nombre', null).sens, 'stable');
  });
  it('états sans écart : dits en mots, sans nombre', () => {
    assert.equal(ecartEnMots(e({ etat: 'reference_absente', absolu: null, relatif: null }), 'montant', 'EUR').texte, 'pas de comparaison');
    assert.equal(ecartEnMots(e({ etat: 'reference_incomplete', absolu: null, relatif: null }), 'montant', 'EUR').texte, 'comparaison impossible : période comparée incomplète');
    assert.equal(ecartEnMots(e({ etat: 'reference_zero', relatif: null, absolu: 7 }), 'nombre', null).texte, 'rien sur la période comparée');
    assert.equal(ecartEnMots(e({ etat: 'devises_differentes', absolu: null, relatif: null }), 'montant', 'EUR').texte, 'comparaison impossible : devises différentes');
    assert.equal(ecartEnMots(e({ etat: 'courante_incomplete', absolu: null, relatif: null }), 'montant', 'EUR').texte, 'période incomplète');
  });
});

describe('décomposition, prévision, couverture, fraîcheur', () => {
  it('décomposition : l\'écart et ses deux effets, signés, dont la somme est l\'écart', () => {
    const m = new Date('2026-11-15T12:00:00Z');
    const c = agregerPlage([jourHisto('2026-11-01', { commandes: 12, totalCentimes: 132_000 })], { de: '2026-11-01', a: '2026-11-01' }, m);
    const r = agregerPlage([jourHisto('2026-10-01', { commandes: 10, totalCentimes: 100_000 })], { de: '2026-10-01', a: '2026-10-01' }, m);
    const d = decomposerEcart(c, r)!;
    assert.equal(espaces(phraseDecomposition(d, 'EUR')), 'Sur +320 € d\'écart, +200 € viennent du nombre de commandes (12 contre 10) et +120 € du panier moyen.');
    assert.ok(comparerPlages(c, r).ventes.etat === 'ok');
  });

  it('prévision masquée : la raison en une phrase', () => {
    assert.equal(phraseMotifPrevision('moment_fort'), 'Moment fort dans la période, pas encore observé dans l\'historique : pas de prévision.');
    for (const m of ['jour_manquant', 'historique_court', 'mois_termine', 'devise_mixte'] as const) { assert.match(phraseMotifPrevision(m), /prévision|prévoir/); sur(phraseMotifPrevision(m)); }
  });

  it('moments forts : plage courte, effet et formes courtes du tableau', () => {
    assert.equal(espaces(plageCourte('2027-01-06', '2027-02-02')), '6 janv. au 2 févr. 2027');
    assert.equal(espaces(effetEnMots(2.14)), '× 2,1');
    assert.equal(phraseErreurCourte(null), 'écart non mesuré');
    assert.equal(espaces(phraseErreurCourte({ moyenne: 0.28, e80: 0.3, pire: 0.5, biais: 0, tests: 12, exclusMomentFort: 0 })), 'écart moyen 28 % sur 12 mois');
    for (const x of [...Object.values(METHODES_COURTES), ...Object.values(NOMS_MOMENTS), phraseMoments]) sur(x);
  });

  it('erreur de prévision : mesurée ou dite absente (aucune fourchette)', () => {
    assert.equal(phraseErreurPrevision(null), 'Pas assez de mois passés pour mesurer l\'erreur : aucune fourchette n\'est donnée.');
    assert.equal(espaces(phraseErreurPrevision({ moyenne: 0.084, e80: 0.12, pire: 0.2, biais: 0.01, tests: 9, exclusMomentFort: 1 })), 'En rejouant la méthode sur 9 mois passés, l\'écart moyen a été de 8 %.');
    for (const t of Object.values(METHODES_PREVISION)) sur(t);
  });

  it('fraîcheur : jusqu\'à quel jour, et quand a eu lieu la dernière mise à jour', () => {
    assert.equal(phraseFraicheur(new Date('2026-11-15T13:32:00Z'), '2026-11-14'), 'Chiffres à jour jusqu\'au 14 novembre. Dernière mise à jour le 15 novembre à 14 h 32.');
    assert.equal(phraseFraicheur(null, null), 'Les chiffres n\'ont encore jamais été mis à jour.');
  });

  it('couverture incomplète : jours manquants, détail non lu avant une date, détail absent', () => {
    const c = { premierJour: '2024-10-22', dernierJour: '2026-11-14', joursCalcules: 700, premierJourDetail: '2025-03-01', joursSansDetail: 3, joursManquants: 2, premierTrou: '2026-09-10', joursARefaire: 1 };
    const t = phrasesCouverture(c);
    assert.ok(t.includes('2 jours manquent dans l\'historique, à partir du 10 septembre 2026.'), t.join(' | '));
    assert.ok(t.includes('Le détail des commandes n\'est pas lu avant le 1er mars 2025.'), t.join(' | '));
    assert.deepEqual(phrasesCouverture({ ...c, joursManquants: 0, premierTrou: null, premierJourDetail: '2024-10-22', joursSansDetail: 0, joursARefaire: 0 }), []);
    assert.deepEqual(phrasesCouverture({ ...c, joursManquants: 0, premierTrou: null, premierJourDetail: null, joursARefaire: 0 }), [TEXTES.detailAbsent]);
  });
});

describe('phrases du bouton « Actualiser » (§K.2)', () => {
  const r = (x: Partial<ResultatActualisation>): ResultatActualisation => ({ etat: 'ok', majLe: null, joursRecalcules: 0, joursRestants: 0, reessayerDansS: null, code: null, ...x });
  const m = new Date('2026-11-15T13:32:00Z');
  it('une phrase par état, jamais un code brut', () => {
    assert.equal(phraseActualisation(r({ etat: 'ok', majLe: m, joursRecalcules: 3 }), m), 'Mis à jour à 14 h 32. 3 jours relus.');
    assert.equal(phraseActualisation(r({ etat: 'trop_tot', reessayerDansS: 100 }), m), 'Déjà mis à jour il y a 20 secondes. Réessayez dans 100 secondes.');
    assert.equal(phraseActualisation(r({ etat: 'occupe' }), m), 'Une mise à jour est déjà en cours.');
    assert.equal(phraseActualisation(r({ etat: 'arret' }), m), 'Le service est arrêté, rien n\'a été relu.');
    assert.equal(phraseActualisation(r({ etat: 'non_configure' }), m), 'La connexion à la boutique n\'est pas réglée.');
    assert.equal(phraseActualisation(r({ etat: 'erreur', code: 'shopify_quota' }), m), 'La mise à jour n\'a pas abouti, les chiffres d\'avant sont conservés.');
    // « jusqu'au jour J » (§K.2) : le jour lu, celui du bandeau de fraîcheur, jamais l'heure du curseur.
    assert.equal(phraseActualisation(r({ etat: 'borne', majLe: m, joursRecalcules: 2, joursRestants: 4 }), m, '2026-11-14'), 'Mis à jour jusqu\'au 14 novembre, il reste 4 jours à relire (relancez).');
    assert.equal(phraseActualisation(r({ etat: 'borne', majLe: null, joursRestants: 1 }), m, null), 'Mis à jour jusqu\'au dernier jour lu, il reste 1 jour à relire (relancez).');
    for (const e of ['ok', 'trop_tot', 'occupe', 'arret', 'non_configure', 'erreur', 'borne'] as const) {
      const t = phraseActualisation(r({ etat: e, majLe: m, reessayerDansS: 5, code: 'shopify_auth' }), m, '2026-11-14');
      assert.doesNotMatch(t, /shopify_auth|undefined|null|NaN/);
      sur(t);
    }
  });
});

describe('« À regarder » : une phrase par constat, avec son chiffre', () => {
  it('chaque code a sa phrase, sans mot refusé ni valeur manquante', () => {
    const titre = (i: number) => (i === 0 ? 'Gel test 4' : null);
    const cas = [
      { code: 'panier_recul', chiffres: { panierRelatif: -0.08, panierCourantCentimes: 4_600, panierReferenceCentimes: 5_000, partRemisePoints: 0.03 } },
      { code: 'remboursements_hausse', chiffres: { partRembourseePoints: 0.025, partCourante: 0.05, partReference: 0.025 } },
      { code: 'produit_baisse_3_mois', chiffres: { indice: 0, relatif: -0.3, unitesCourantes: 70, unitesReference: 100, produits: 2 } },
      { code: 'groupe_a_relancer', chiffres: { indice: 0, abonnees: 412 } },
      { code: 'dependance_produits', chiffres: { part5Premiers: 0.64 } },
      { code: 'marge_recul', chiffres: { tauxMargePoints: -0.04, tauxCourant: 0.5, tauxReference: 0.54 } },
      { code: 'clientes_perdues_hausse', chiffres: { hausse: 0.25, perduesCourantes: 50, perduesReference: 40 } },
      { code: 'rupture_proche', chiffres: { indice: 0, rang: 2, couvertureJours: 9.4 } },
    ] as const;
    for (const c of cas) {
      const t = espaces(phraseConstat({ ...c, valeurCentimes: null, lien: 'ventes', chiffres: { ...c.chiffres } }, titre, 'EUR'));
      assert.doesNotMatch(t, /\?|undefined|NaN|null/, t);
      sur(t);
    }
    assert.equal(espaces(phraseConstat({ code: 'rupture_proche', valeurCentimes: null, lien: 'produits', chiffres: { indice: 0, rang: 2, couvertureJours: 9.4 } }, titre, 'EUR')), '« Gel test 4 », n° 2 des ventes, n\'a plus que 9 jours de stock.');
    assert.equal(espaces(phraseConstat({ code: 'panier_recul', valeurCentimes: -1, lien: 'ventes', chiffres: cas[0].chiffres }, titre, 'EUR')), 'Le panier moyen recule de 8 % (46 € contre 50 €), et la part des remises monte de 3 points.');
  });
});

describe('corrections de la revue W1 : chaque phrase dit l\'état réel', () => {
  it('croissance : une phrase neutre, juste quel que soit le signe', () => {
    assert.equal(espaces(TEXTES.croissance(-0.08)), 'Sur 12 mois, la boutique a évolué de −8 % : l\'an dernier est un repère à prendre avec prudence.');
    assert.equal(espaces(TEXTES.croissance(0.02)), 'Sur 12 mois, la boutique a évolué de +2 % : l\'an dernier est un repère à prendre avec prudence.');
    assert.equal(espaces(TEXTES.croissance(0.6)), 'Sur 12 mois, la boutique a évolué de +60 % : l\'an dernier est un repère à prendre avec prudence.');
    for (const r of [-0.08, 0.02, 0.6]) assert.doesNotMatch(TEXTES.croissance(r), /grandi/);
  });

  it('marge non affichée : montants par produit manquants d\'abord, la couverture des coûts seulement sous le seuil, arrondie vers le bas', () => {
    const plage = { de: '2026-11-01', a: '2026-11-14' };
    const m = new Date('2026-11-15T10:00:00Z');
    // Production sans détail par commande (VENTES_DETAIL coupé) : les colonnes du jour sont lues, la marge s'affiche comme celle des produits.
    const sansDetail = joursConstants(plage.de, plage.a, () => 100_000).map((j) => ({ ...j, detail: false }));
    const a = agregerPlage(sansDetail, plage, m);
    assert.notEqual(a.margeCentimes, null);
    assert.equal(phraseMarge(a), null);
    // Jours calculés avant 0035 : montants par produit absents.
    const anciens = sansDetail.map((j, i) => (i < 3 ? { ...j, caProduitsCentimes: null } : j));
    const z = agregerPlage(anciens, plage, m);
    assert.equal(z.margeCentimes, null);
    assert.equal(phraseMarge(z), 'Les montants par produit de cette période ne sont pas encore calculés : marge non affichée.');
    // Coût connu pour 94,6 % du CA : « 94 % », jamais le seuil (95 %) affiché avec « non affichée ».
    const couverts = joursConstants(plage.de, plage.a, () => 100_000).map((j) => ({ ...j, caSansCoutCentimes: 5_400 }));
    const b = agregerPlage(couverts, plage, m);
    assert.equal(b.margeCentimes, null);
    assert.equal(espaces(phraseMarge(b)!), 'Marge : coût connu pour 94 % des ventes, non affichée.');
    for (const t of [phraseMarge(z)!, phraseMarge(b)!]) { sur(t); assert.doesNotMatch(t, /clientes/); }
  });


  it('prévision : la fourchette seulement quand l\'erreur est mesurée (arbitrage V S1)', () => {
    const e = { moyenne: 0.08, e80: 0.1, pire: 0.2, biais: 0, tests: 9, exclusMomentFort: 0 };
    assert.equal(espaces(fourchetteFinDeMois({ basseCentimes: 1_000_000, hauteCentimes: 1_200_000, erreur: e }, 'EUR')!), 'entre 10 000 € et 12 000 €');
    assert.equal(fourchetteFinDeMois({ basseCentimes: 1_000_000, hauteCentimes: 1_200_000, erreur: null }, 'EUR'), null);
    assert.equal(fourchetteFinDeMois({ basseCentimes: null, hauteCentimes: 1_200_000, erreur: e }, 'EUR'), null);
  });

  it('carte SAV : heures à une décimale, les deux chiffres quand le mode d\'envoi est illisible, jamais additionnés', () => {
    assert.equal(espaces(heuresEnMots(2.46)), '2,5 h');
    assert.equal(espaces(heuresEnMots(0.4)), '0,4 h');
    const s = (modeEnvoi: 'ouvert' | 'coupe' | 'inconnu') => espaces(phraseSavCarte({ modeEnvoi, partTraiteSeul: 0.1, partAuraitTraiteSeul: 0.42, temps: { heures: 0.4, heuresPotentielles: 2.46 } }));
    assert.equal(s('ouvert'), 'Traitée seule : 10 %, soit 0,4 h économisées.');
    // Envoi coupé aujourd'hui avec 10 % traitées seules sur la période : les deux chiffres (revue W3) ; sans traitée seule, « l'aurait » seul.
    assert.equal(s('coupe'), 'Envoi automatique coupé aujourd\'hui. Sur cette période : traitée seule 10 % (0,4 h économisées), l\'aurait traitée seule 42 % (2,5 h potentielles).');
    assert.equal(espaces(phraseSavCarte({ modeEnvoi: 'coupe', partTraiteSeul: 0, partAuraitTraiteSeul: 0.42, temps: { heures: 0, heuresPotentielles: 2.46 } })), 'L\'aurait traitée seule : 42 %, soit 2,5 h qui auraient été économisées.');
    assert.equal(s('inconnu'), 'Mode d\'envoi non lisible : traitée seule 10 % (0,4 h économisées), l\'aurait traitée seule 42 % (2,5 h potentielles).');
    assert.doesNotMatch(s('inconnu'), /2,9|2,86/);
    for (const x of ['ouvert', 'coupe', 'inconnu'] as const) sur(s(x));
    assert.match(espaces(phraseSavCarte({ modeEnvoi: 'ouvert', partTraiteSeul: null, partAuraitTraiteSeul: null, temps: { heures: 0, heuresPotentielles: 0 } })), /aucun chiffre/);
  });

  it('clientèle lue en partie : la date de début dite, aucun compte donné', () => {
    assert.equal(phraseClientelePartielle('2026-11-10'), 'Les commandes avant le 10 novembre 2026 ne sont pas connues en détail : les comptes de clientes ne sont pas donnés.');
    sur(phraseClientelePartielle('2026-11-10'));
  });
});

describe('tous les textes fixes passent la relecture des mots de l\'équipe', () => {
  it('TEXTES', () => {
    for (const [cle, t] of Object.entries(TEXTES)) sur(typeof t === 'function' ? (t as (x: number) => string)(0.42) : `${cle} ${t}`);
  });
});

// ---------- vague 2, sous-lot W2 : produits, fiche produit, clientèle ----------
describe('W2 : verdict saisonnier, recommandations, stock, statut', () => {
  const v = (sens: 'baisse' | 'hausse', code: Verdict['code'], ecartRelatif: number | null = -0.18): Verdict => ({ sens, code, ecartRelatif, ecartsAnterieurs: [] });

  it('verdict : un libellé par code et par sens, l\'écart relatif à la boutique écrit, jamais la couleur seule', () => {
    assert.equal(espaces(libelleVerdict(v('baisse', 'habituelle'))), 'Baisse habituelle à cette saison (−18 % par rapport à la boutique)');
    assert.equal(espaces(libelleVerdict(v('baisse', 'inhabituelle'))), 'Baisse inhabituelle (−18 % par rapport à la boutique)');
    assert.equal(espaces(libelleVerdict(v('hausse', 'non_vue', 0.25))), 'Hausse non vue l\'an dernier (+25 % par rapport à la boutique)');
    assert.equal(libelleVerdict(v('baisse', 'trop_peu', null)), 'Trop peu de ventes pour juger');
    assert.equal(libelleVerdict(v('hausse', 'nouveau', null)), 'Nouveau sur la période');
    const codes: Verdict['code'][] = ['habituelle', 'deja_vue', 'non_vue', 'inhabituelle', 'pas_historique', 'trop_peu', 'nouveau'];
    for (const s of ['baisse', 'hausse'] as const) for (const c of codes) sur(libelleVerdict(v(s, c)));
    sur(TEXTES.verdictNonApplicable); sur(TEXTES.produitRemplace);
    assert.equal(TEXTES.verdictNonApplicable, 'Verdict saisonnier disponible pour un mois, un trimestre ou un semestre comparés à la période d\'avant.');
  });

  it('recommandations : chiffres écrits, montant étiqueté « estimation », jamais une promesse ; un chiffre absent n\'est pas 0', () => {
    const r1 = phraseRecommandation({ code: 'relancer_acheteuses', chiffres: { aRelancer: 34, delaiMedianJours: 41, tauxReachat: 0.27 }, valeurCentimes: 45_900 }, 'EUR');
    assert.equal(espaces(r1.texte), 'Relancer 34 acheteuses : leur dernier achat date de 0,8 à 1,5 fois le délai habituel de réachat (41 jours), sans nouvel achat depuis ; 27 % des acheteuses rachètent.');
    assert.equal(espaces(r1.estimation!), 'Estimation : 459 € de ventes si elles rachètent au même taux.');
    const r2 = phraseRecommandation({ code: 'reassort', chiffres: { couvertureJours: 12.4, unitesParJour: 3.25 }, valeurCentimes: null }, 'EUR', '2026-11-26');
    assert.equal(espaces(r2.texte), 'Réassort à prévoir : 12 jours de stock au rythme de 3,3 unités par jour, rupture probable vers le 26 novembre 2026.');
    assert.equal(r2.estimation, null);
    const r3 = phraseRecommandation({ code: 'mise_en_avant', chiffres: { ecartRelatif: 0.32, couvertureJours: null }, valeurCentimes: null }, 'EUR');
    assert.equal(espaces(r3.texte), 'À mettre en avant : ventes en hausse de 32 % sur la période comparée, stock non suivi.');
    const r4 = phraseRecommandation({ code: 'verifier_prix', chiffres: { tauxMarge: 0.31, tauxMargeMedian: 0.48 }, valeurCentimes: 12_000 }, 'EUR');
    assert.equal(espaces(r4.texte), 'Vérifier le prix : taux de marge de 31 % contre 48 % pour le produit médian, et ventes en recul.');
    assert.equal(espaces(r4.estimation!), 'Estimation : 120 € de marge en plus au taux du produit médian.');
    const r5 = phraseRecommandation({ code: 'verifier_fiche', chiffres: { ecartRelatif: null }, valeurCentimes: null }, 'EUR');
    assert.equal(r5.texte, 'Vérifier la fiche produit : ventes en net recul sur la période comparée.');
    assert.doesNotMatch(r5.texte, /\b0\b/);
    for (const r of [r1, r2, r3, r4, r5]) { sur(r.texte); if (r.estimation) sur(r.estimation); }
  });

  it('stock : rupture probable dite, stock inconnu ou négatif dit, jamais un nombre inventé', () => {
    assert.equal(espaces(phraseStock(120, 18.6, '2026-12-03')), '120 en stock, environ 19 jours au rythme des 30 derniers jours (rupture probable vers le 3 décembre 2026).');
    assert.equal(phraseStock(null, null, null), 'Stock non suivi dans la boutique.');
    assert.equal(phraseStock(-4, null, null), 'Stock négatif dans la boutique (vendu au-delà du stock) : couverture non calculée.');
    assert.equal(phraseStock(40, null, null), '40 en stock ; couverture non calculée (les 30 derniers jours ne sont pas tous lus, ou aucune vente).');
    assert.equal(phraseStock(0, 0, '2026-11-14'), '0 en stock : rupture.');
    for (const t of [phraseStock(120, 18.6, '2026-12-03'), phraseStock(null, null, null), phraseStock(-4, null, null), phraseStock(40, null, null)]) sur(t);
  });

  it('statut du produit et raison de le mettre en avant', () => {
    assert.equal(statutProduit('ACTIVE', true), 'en vente');
    assert.equal(statutProduit('DRAFT', true), 'brouillon');
    assert.equal(statutProduit('ARCHIVED', true), 'archivé');
    assert.equal(statutProduit(null, false), 'retiré du catalogue');
    assert.equal(statutProduit('UNLISTED', true), 'non listé');
    assert.equal(raisonAPousser('meilleures_ventes', null), 'parmi les trois meilleures ventes en unités');
    assert.equal(espaces(raisonAPousser('monte', 0.42)), 'en hausse de 42 % contre la période comparée');
    for (const t of [statutProduit('ACTIVE', true), statutProduit(null, false), raisonAPousser('monte', 0.42)]) sur(t);
  });
});

describe('W2 : détail par commande absent ou partiel, SAV lié, clientèle', () => {
  it('détail absent : la phrase de l\'arbitrage, jamais 0 ; partiel : la date dite', () => {
    assert.equal(phraseDetail({ etat: 'absent' }), TEXTES.detailAbsent);
    assert.equal(phraseDetail({ etat: 'partiel', depuis: '2025-06-01' }), 'Le détail des commandes n\'est lu que depuis le 1er juin 2025 : ces nombres sont des minimums.');
    assert.equal(phraseDetail({ etat: 'complet' }), null);
    sur(phraseDetail({ etat: 'partiel', depuis: '2025-06-01' })!);
  });

  it('SAV lié : part rattachable dite ; détail absent ou lecture impossible, jamais 0', () => {
    assert.equal(espaces(phraseSavLie({ etat: 'ok', rattachees: 30, sansRattachement: 10 })), '30 demandes sur 40 de la période ont un numéro de commande retrouvé (75 %).');
    assert.equal(phraseSavLie({ etat: 'ok', rattachees: 0, sansRattachement: 0 }), 'Aucune demande SAV sur la période.');
    assert.equal(phraseSavLie({ etat: 'detail_absent' }), TEXTES.detailAbsent);
    assert.equal(phraseSavLie({ etat: 'indisponible' }), 'Demandes SAV non rattachables pour le moment : réessayez dans quelques minutes.');
    for (const t of [phraseSavLie({ etat: 'ok', rattachees: 30, sansRattachement: 10 }), phraseSavLie({ etat: 'indisponible' })]) sur(t);
  });

  it('clientèle : une définition par chiffre ; mois en cours et pertes non calculables dits en mots, jamais 0', () => {
    for (const c of ['acquises', 'sorties', 'reactivees', 'actives12', 'perdues', 'solde'] as const) { assert.ok(DEFINITIONS_CLIENTELE[c].length > 20, c); sur(DEFINITIONS_CLIENTELE[c]); }
    const enCours = { sorties: 0, perdues: null, solde: 12, enCours: true };
    assert.equal(valeurClientele('sorties', enCours), 'à la fin du mois');
    assert.equal(valeurClientele('solde', enCours), 'à la fin du mois');
    assert.equal(valeurClientele('perdues', { sorties: 3, perdues: null, solde: 2, enCours: false }), 'pas encore 12 mois d\'historique');
    assert.equal(valeurClientele('sorties', { sorties: 0, perdues: 4, solde: -2, enCours: false }), '0');
    assert.equal(espaces(valeurClientele('solde', { sorties: 0, perdues: 4, solde: -1234, enCours: false })), '−1 234');
    assert.equal(valeurClientele('solde', { sorties: 0, perdues: 4, solde: 5, enCours: false }), '+5');
  });
});

describe('revue W2 : taux pour 100 unités, détail lu après la période, jour manquant, valeurs non calculées', () => {
  it('taux SAV pour 100 unités : une décimale, jamais arrondi à l\'entier, jamais un faux zéro', () => {
    assert.equal(tauxPour100(0.4), '0,4');
    assert.equal(tauxPour100(0.5), '0,5');
    assert.equal(tauxPour100(2.6), '2,6');
    assert.equal(tauxPour100(2.64), '2,6');
    assert.equal(tauxPour100(12), '12');
    assert.equal(tauxPour100(0), '0');
    assert.equal(tauxPour100(0.03), 'moins de 0,1');
    assert.equal(tauxPour100(null), null);
  });

  it('SAV lié : période entièrement avant le détail, la date dite ; période à cheval, des minimums', () => {
    const avant = phraseSavLie({ etat: 'avant_detail', depuis: '2026-06-01' });
    assert.equal(avant, 'Le détail des commandes n\'est lu qu\'à partir du 1er juin 2026 : les demandes SAV de cette période ne peuvent pas être liées à un produit.');
    assert.doesNotMatch(avant, /0 demande/);
    const cheval = espaces(phraseSavLie({ etat: 'ok', rattachees: 3, sansRattachement: 1, minimumDepuis: '2026-06-01' }));
    assert.equal(cheval, '3 demandes sur 4 de la période ont un numéro de commande retrouvé (75 %). Le détail des commandes n\'est lu qu\'à partir du 1er juin 2026 : ces nombres sont des minimums.');
    assert.equal(espaces(phraseSavLie({ etat: 'ok', rattachees: 3, sansRattachement: 1, minimumDepuis: null })), '3 demandes sur 4 de la période ont un numéro de commande retrouvé (75 %).');
    for (const t of [avant, cheval]) sur(t);
  });

  it('jour manquant : les nombres des produits sont des minimums, aucun verdict', () => {
    assert.equal(TEXTES.produitsIncomplets, 'Un jour manque dans la période choisie ou dans la comparaison : unités et ventes sont des minimums, les écarts et le verdict saisonnier ne sont pas calculés.');
    assert.equal(TEXTES.margeAvertissement, 'Marge calculée avec le coût d\'aujourd\'hui, appliqué aux ventes passées.');
    sur(TEXTES.produitsIncomplets);
  });
});

describe('revue W2 : tendance sur 12 mois écrite en mots', () => {
  it('les 12 valeurs, du plus ancien au plus récent, un mois non compté dit en mots, jamais 0', () => {
    const v = [3, 0, null, 4, 5, 6, 7, 8, 9, 10, 1234, null];
    const t = espaces(tendanceEnMots(v, '2026-11'));
    assert.equal(t, 'décembre 2025 : 3 ; janvier 2026 : 0 ; février 2026 : non compté ; mars 2026 : 4 ; avril 2026 : 5 ; mai 2026 : 6 ; juin 2026 : 7 ; juillet 2026 : 8 ; août 2026 : 9 ; septembre 2026 : 10 ; octobre 2026 : 1 234 ; novembre 2026 : non compté');
    sur(t);
  });
});

// ---------- sous-lot W3 : page SAV (§K.7) ----------
import {
  LIBELLES_TRAITEMENT, NOTES_SAV, dureeEnMots, phraseBaseMinutes, phraseEnTeteSav, phraseReglageMinutes, phraseTauxSav, pour100Commandes,
} from './chiffres-textes.ts';

describe('W3 : page SAV', () => {
  it('phrase d\'en-tête : une par mode d\'envoi, exactement celle de la spécification', () => {
    assert.equal(phraseEnTeteSav('coupe'), 'L\'envoi automatique est coupé : le service n\'a répondu à aucune demande seul. Voici ce qu\'il aurait traité seul.');
    assert.equal(phraseEnTeteSav('ouvert'), 'Le service répond seul aux demandes simples.');
    assert.equal(phraseEnTeteSav('inconnu'), 'Mode d\'envoi non lisible : les deux chiffres sont montrés.');
    for (const m of ['coupe', 'ouvert', 'inconnu'] as const) sur(phraseEnTeteSav(m));
  });

  it('un libellé par traitement, « réclamation » jamais « ticket », aucun mot refusé', () => {
    assert.deepEqual(Object.keys(LIBELLES_TRAITEMENT).sort(), ['aurait_traite_seul', 'equipe', 'sans_reponse', 'service_puis_equipe', 'ticket_seul', 'traite_seul']);
    assert.equal(LIBELLES_TRAITEMENT.traite_seul, 'Traitée seule');
    assert.equal(LIBELLES_TRAITEMENT.aurait_traite_seul, 'L\'aurait traitée seule');
    assert.equal(LIBELLES_TRAITEMENT.ticket_seul, 'Réclamation ouverte par le service');
    for (const t of Object.values(LIBELLES_TRAITEMENT)) sur(t);
  });

  it('une phrase par note, dont « des délais écoulés, pas du temps de travail »', () => {
    assert.match(NOTES_SAV.temps_mesure_pas_travail, /^Ce sont des délais écoulés, pas du temps de travail/);
    assert.match(NOTES_SAV.delai_depuis_lecture, /depuis l'ouverture de la demande par le service, pas depuis l'heure de réception chez Gmail/);
    for (const t of Object.values(NOTES_SAV)) { sur(t); assert.ok(t.length > 10); }
  });

  it('durées : minutes, heures, jours ; null reste null, jamais 0', () => {
    assert.equal(dureeEnMots(null), null);
    assert.equal(dureeEnMots(0), 'moins d\'une minute');
    assert.equal(dureeEnMots(0.4), 'moins d\'une minute');
    assert.equal(dureeEnMots(12.4), '12 min');
    assert.equal(dureeEnMots(59.6), '1 h');
    assert.equal(dureeEnMots(125), '2 h 05');
    assert.equal(dureeEnMots(24 * 60 + 30), '1 j 1 h');
    assert.equal(dureeEnMots(3 * 24 * 60), '3 j');
  });

  it('base des minutes toujours écrite ; réglage : enregistré, inchangé, refus expliqué, session', () => {
    assert.equal(espaces(phraseBaseMinutes(4)), 'Base : 4 minutes par demande traitée.');
    assert.equal(espaces(phraseBaseMinutes(1)), 'Base : 1 minute par demande traitée.');
    assert.equal(phraseReglageMinutes('enregistre', 6), 'Réglage enregistré : 6 minutes par demande.');
    assert.equal(phraseReglageMinutes('inchange', 6), 'Rien n\'a changé : la base était déjà de 6 minutes par demande.');
    assert.equal(phraseReglageMinutes('refuse', 4), 'Valeur refusée : indiquez un nombre entier de minutes, de 1 à 60. La base reste de 4 minutes par demande.');
    assert.match(phraseReglageMinutes('session', 4), /session/);
    assert.match(phraseReglageMinutes('erreur', 4), /n'a pas été enregistré/);
    for (const i of ['enregistre', 'inchange', 'refuse', 'session', 'erreur'] as const) sur(phraseReglageMinutes(i, 4));
  });

  it('taux pour 100 commandes : une décimale, null sans commande, la limite de lecture dite', () => {
    assert.equal(pour100Commandes(0.0261), '2,6');
    assert.equal(pour100Commandes(null), null);
    assert.equal(pour100Commandes(0), '0');
    assert.match(phraseTauxSav, /Une demande arrive après la commande/);
    sur(phraseTauxSav);
  });
});

// ---------- revue du lot W3 (constats 1, 2 et 5) ----------
import { compteGroupeEnMots, ecartSavEnMots, phraseProjection } from './chiffres-textes.ts';

describe('revue W3 : phrases SAV fidèles aux chiffres affichés', () => {
  it('envoi coupé aujourd\'hui, mais des réponses du service parties sur la période : la phrase de la spécification ne s\'écrit pas', () => {
    assert.equal(phraseEnTeteSav('coupe', 0), 'L\'envoi automatique est coupé : le service n\'a répondu à aucune demande seul. Voici ce qu\'il aurait traité seul.');
    const t = phraseEnTeteSav('coupe', 10);
    assert.equal(t, 'L\'envoi automatique est coupé aujourd\'hui ; sur cette période, le service a répondu à 10 demandes. Voici aussi ce qu\'il aurait traité seul.');
    assert.equal(phraseEnTeteSav('coupe', 1), 'L\'envoi automatique est coupé aujourd\'hui ; sur cette période, le service a répondu à 1 demande. Voici aussi ce qu\'il aurait traité seul.');
    assert.equal(phraseEnTeteSav('ouvert', 10), 'Le service répond seul aux demandes simples.');
    sur(t);
  });

  it('carte de l\'index, envoi coupé et demandes traitées seules : les deux chiffres, chacun avec ses heures, jamais additionnés', () => {
    const c = espaces(phraseSavCarte({ modeEnvoi: 'coupe', partTraiteSeul: 0.16, partAuraitTraiteSeul: 0.16, temps: { heures: 0.33, heuresPotentielles: 0.33 } }));
    assert.equal(c, 'Envoi automatique coupé aujourd\'hui. Sur cette période : traitée seule 16 % (0,3 h économisées), l\'aurait traitée seule 16 % (0,3 h potentielles).');
    assert.equal(espaces(phraseSavCarte({ modeEnvoi: 'coupe', partTraiteSeul: 0, partAuraitTraiteSeul: 0.2, temps: { heures: 0, heuresPotentielles: 0.1 } })), 'L\'aurait traitée seule : 20 %, soit 0,1 h qui auraient été économisées.');
    sur(c);
  });

  it('projection absente : une seule mention, avec la vraie raison', () => {
    assert.equal(espaces(phraseProjection(0.33, 4.1, null)), 'Projection : 0,3 h par mois, 4,1 h par an.');
    assert.equal(phraseProjection(null, null, 'courte'), 'Projection : donnée pour une période finie de 14 jours au moins.');
    assert.equal(phraseProjection(null, null, 'incomplete'), 'Projection : non donnée, la période commence avant la première demande enregistrée.');
    assert.equal(phraseProjection(null, null, 'en_cours'), 'Projection : donnée quand la période sera finie.');
    for (const r of ['courte', 'incomplete', 'en_cours'] as const) { const t = phraseProjection(null, null, r); sur(t); assert.equal(t.split('Projection').length, 2, t); }
  });

  it('écart des demandes : nul dit en mots, jamais « hausse de 0 % » ; inconnu dit pourquoi', () => {
    assert.equal(ecartSavEnMots(0, 0, true), 'même nombre que la période comparée');
    assert.equal(espaces(ecartSavEnMots(1, 1 / 30, true)), '+1 contre la période comparée (hausse de 3 %)');
    assert.equal(espaces(ecartSavEnMots(-1, -1 / 31, true)), '−1 contre la période comparée (baisse de 3 %)');
    assert.equal(ecartSavEnMots(null, null, false), 'pas de comparaison');
    assert.equal(ecartSavEnMots(null, null, true), 'écart non calculé');
    assert.equal(espaces(ecartSavEnMots(3, null, true)), '+3 contre la période comparée');
  });

  it('compte d\'un groupe : accord au singulier, aucune cliente dite en mots', () => {
    assert.equal(espaces(compteGroupeEnMots(950, 570)), '950 clientes, 570 acceptent les e-mails');
    assert.equal(compteGroupeEnMots(1, 1), '1 cliente, 1 accepte les e-mails');
    assert.equal(compteGroupeEnMots(3, 0), '3 clientes, aucune n\'accepte les e-mails');
    assert.equal(compteGroupeEnMots(0, 0), 'aucune cliente');
    for (const t of [compteGroupeEnMots(1, 1), compteGroupeEnMots(3, 0)]) sur(t);
  });

  it('note de la référence avant l\'ouverture : pas de comparaison, plus seulement « pas d\'écart »', () => {
    assert.equal(NOTES_SAV.reference_absente, 'La période comparée commence avant la première demande enregistrée : ses comptes seraient partiels, pas de comparaison.');
  });
});

describe('Mes chiffres · trous de détail (fusion du lot GARDE)', async () => {
  const { couvertureFiable, etatDetail } = await import('./chiffres-donnees.ts');
  const base = {
    premierJour: '2026-01-01', dernierJour: '2026-11-14', joursCalcules: 318, majLe: null, premierJourDetail: '2026-01-01', dernierJourDetail: '2026-11-14',
    joursSansDetail: 0, trousDetail: 0, premierTrouDetail: null, detailAbsent: false,
  } as unknown as Parameters<typeof couvertureFiable>[0];
  it('sans trou : la couverture est rendue telle quelle, détail complet', () => {
    assert.equal(couvertureFiable(base), base);
    assert.equal(etatDetail(couvertureFiable(base)).etat, 'complet');
  });
  it('un trou au milieu : le détail est dit absent, jamais un 0 lu sur les jours purgés', () => {
    const mixte = { ...base, trousDetail: 3, premierTrouDetail: '2026-10-01', joursSansDetail: 3 };
    assert.equal(couvertureFiable(mixte).premierJourDetail, null);
    assert.equal(etatDetail(couvertureFiable(mixte)).etat, 'absent');
    assert.equal(mixte.premierJourDetail, '2026-01-01');
  });
});

describe('Mes chiffres · mois couverts de la fiche produit', async () => {
  const { moisCouvertsDe } = await import('./chiffres-donnees.ts');
  const jours = (de: string, a: string) => { const r: { jour: string }[] = []; for (let d = new Date(`${de}T12:00:00Z`); d.toISOString().slice(0, 10) <= a; d.setUTCDate(d.getUTCDate() + 1)) r.push({ jour: d.toISOString().slice(0, 10) }); return r; };
  it('un historique qui commence le 5 août laisse août incomplet, comme la page Ventes', () => {
    const c = moisCouvertsDe({ jours: jours('2026-08-05', '2026-11-14') as never, dernierJour: '2026-11-14' });
    assert.deepEqual([...c].sort(), ['2026-09', '2026-10', '2026-11']);
  });
  it('le mois d\'ouverture de la boutique (22 octobre 2024) est couvert sans les jours d\'avant', () => {
    const c = moisCouvertsDe({ jours: jours('2024-10-22', '2024-11-30') as never, dernierJour: '2024-11-30' });
    assert.deepEqual([...c].sort(), ['2024-10', '2024-11']);
  });
});

describe('carte SAV : ombre non mesurée', () => {
  it('dit « pas encore mesuré », jamais « 0 %, soit 0 h »', () => {
    const t = phraseSavCarte({ modeEnvoi: 'coupe', partTraiteSeul: 0, partAuraitTraiteSeul: null, temps: { heures: 0, heuresPotentielles: null } });
    assert.equal(t, `L'aurait traitée seule : ${TEXTES.ombreNonMesuree}.`);
    assert.doesNotMatch(t, /0 h|0\s?%/);
    assert.equal(heuresEnMots(null), 'non mesuré');
  });
});

describe('relecture docs du 2026-11-16 : croissance, projection potentielle, marge d\'une plage incomplète', () => {
  it('croissance : le chiffre quand il est mesurable, la phrase sans chiffre seulement sinon', () => {
    assert.equal(phraseCroissance(null), TEXTES.croissanceSansChiffre);
    assert.equal(phraseCroissance(0.6), TEXTES.croissance(0.6));
    assert.match(espaces(phraseCroissance(0.6)), /\+60 %/);
  });

  it('projection potentielle : sans ombre, la raison est l\'ombre, jamais la période courte', () => {
    assert.equal(phraseProjectionPotentielle(null, null, null, 'courte'), TEXTES.projectionOmbre);
    assert.equal(phraseProjectionPotentielle(null, null, null, null), TEXTES.projectionOmbre);
    assert.notEqual(phraseProjectionPotentielle(3, null, null, 'courte'), TEXTES.projectionOmbre);
    assert.match(phraseProjectionPotentielle(3, 6, 72, null), /^Projection : 6 h/);
  });

  it('marge d\'une plage incomplète : « chiffres incomplets », pas « montants pas encore calculés »', () => {
    const plage = { de: '2026-11-01', a: '2026-11-14' };
    const m = new Date('2026-11-15T10:00:00Z');
    const trou = joursConstants(plage.de, plage.a, () => 100_000).filter((j) => j.jour !== '2026-11-07');
    const a = agregerPlage(trou, plage, m);
    assert.notEqual(a.etat, 'ok');
    assert.equal(a.margeCentimes, null);
    assert.equal(phraseMarge(a), TEXTES.margeIncomplete);
  });
});

// Agrégation, comparaison, décomposition et séries des ventes (lib/chiffres-ventes.ts, lot V, §E.4 et §E.5 de la spécification). Jours synthétiques
// (chiffres-ventes-jeux.ts), valeurs calculées à la main ; aucune base.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { jourPlus } from '../../store/ventes-calcul.ts';
import { SEUIL_COUVERTURE_COUT, agregerPlage, comparerPlages, croissance12Mois, cumulAnnuel, decomposerEcart, serieJournaliere, serieMensuelle } from './chiffres-ventes.ts';
import type { AgregatPlage, JourHisto } from './chiffres-ventes.ts';
import { generateur, jourHisto, joursConstants } from './chiffres-ventes-jeux.ts';

const MAINTENANT = new Date('2026-11-15T08:00:00Z');
const P = { de: '2026-03-01', a: '2026-03-03' };
const trois = (champs: Partial<JourHisto> = {}): JourHisto[] => ['2026-03-01', '2026-03-02', '2026-03-03'].map((j) => jourHisto(j, champs));

describe('contrat miroir (§3.4)', () => {
  it('JourHisto a exactement les champs de store/ventes.ts (§D.9)', () => {
    assert.deepEqual(Object.keys(jourHisto('2026-01-01')), [
      'jour', 'commandes', 'annulees', 'totalCentimes', 'devise', 'rembourseCentimes', 'remisesCentimes', 'portCentimes', 'taxeCentimes',
      'caProduitsCentimes', 'coutCentimes', 'caSansCoutCentimes', 'detail', 'aRefaire', 'calculeLe',
    ]);
  });
});

describe('agrégation d\'une plage (§E.4)', () => {
  it('trois jours complets : sommes, panier, parts, marge', () => {
    const a = agregerPlage(trois({ remisesCentimes: 25_000, rembourseCentimes: 5_000, portCentimes: 1_000, taxeCentimes: 16_000 }), P, MAINTENANT);
    assert.equal(a.etat, 'ok');
    assert.equal(a.nbJours, 3);
    assert.equal(a.joursLus, 3);
    assert.equal(a.premierJourManquant, null);
    assert.equal(a.devise, 'EUR');
    assert.equal(a.commandes, 30);
    assert.equal(a.ventesCentimes, 300_000);
    assert.equal(a.panierCentimes, 10_000);
    assert.equal(a.ventesParJourCentimes, 100_000);
    assert.equal(a.rembourseCentimes, 15_000);
    assert.equal(a.partRemboursee, 0.05);
    assert.equal(a.remisesCentimes, 75_000);
    assert.equal(a.partRemise, 0.2);
    assert.equal(a.portCentimes, 3_000);
    assert.equal(a.taxeCentimes, 48_000);
    assert.equal(a.coutCentimes, 120_000);
    assert.equal(a.couvertureCout, 1);
    assert.equal(a.margeCentimes, 180_000);
    assert.equal(a.tauxMarge, 0.6);
    assert.equal(a.provisoire, false);
  });

  it('un jour sans ligne vaut « manquant », jamais zéro : incomplet, toutes les mesures nulles', () => {
    const jours = trois().filter((j) => j.jour !== '2026-03-02');
    const a = agregerPlage(jours, P, MAINTENANT);
    assert.equal(a.etat, 'incomplet');
    assert.equal(a.joursLus, 2);
    assert.equal(a.premierJourManquant, '2026-03-02');
    for (const k of ['commandes', 'ventesCentimes', 'panierCentimes', 'ventesParJourCentimes', 'margeCentimes', 'rembourseCentimes', 'devise', 'couvertureCout'] as const) assert.equal(a[k], null, k);
  });

  it('premierJourManquant porte le premier jour absent, illisible (total nul) ou de devise différente : la vague 2 dit pourquoi', () => {
    const illisible = trois();
    illisible[1] = { ...illisible[1]!, totalCentimes: null };
    const a = agregerPlage(illisible, P, MAINTENANT);
    assert.equal(a.etat, 'incomplet');
    assert.equal(a.joursLus, 3);
    assert.equal(a.premierJourManquant, '2026-03-02');
    const chf = trois();
    chf[2] = { ...chf[2]!, devise: 'CHF' };
    assert.equal(agregerPlage(chf, P, MAINTENANT).premierJourManquant, '2026-03-03');
    const mixte = trois().filter((j) => j.jour !== '2026-03-03');
    mixte[1] = { ...mixte[1]!, totalCentimes: null };
    assert.equal(agregerPlage(mixte, P, MAINTENANT).premierJourManquant, '2026-03-02'); // le premier des deux défauts, pas le dernier jour absent
    assert.equal(agregerPlage(trois(), P, MAINTENANT).premierJourManquant, null);
  });

  it('un jour au total illisible (null) ou deux devises : incomplet ; un jour sans commande (total 0, devise nulle) reste lisible', () => {
    const illisible = trois();
    illisible[1] = { ...illisible[1]!, totalCentimes: null };
    assert.equal(agregerPlage(illisible, P, MAINTENANT).etat, 'incomplet');
    assert.equal(agregerPlage(illisible, P, MAINTENANT).ventesCentimes, null);
    const devises = trois();
    devises[2] = { ...devises[2]!, devise: 'CHF' };
    assert.equal(agregerPlage(devises, P, MAINTENANT).etat, 'incomplet');
    const vide = trois();
    vide[1] = jourHisto('2026-03-02', { commandes: 0, totalCentimes: 0, devise: null, caProduitsCentimes: 0, coutCentimes: 0 });
    const a = agregerPlage(vide, P, MAINTENANT);
    assert.equal(a.etat, 'ok');
    assert.equal(a.devise, 'EUR');
    assert.equal(a.ventesCentimes, 200_000);
    assert.equal(a.commandes, 20);
  });

  it('aucun jour : absent ; jours hors plage ignorés ; panier nul sans commande', () => {
    assert.equal(agregerPlage([], P, MAINTENANT).etat, 'absent');
    assert.equal(agregerPlage([jourHisto('2026-04-01')], P, MAINTENANT).etat, 'absent');
    const zero = agregerPlage(trois({ commandes: 0, totalCentimes: 0, devise: null }), P, MAINTENANT);
    assert.equal(zero.etat, 'ok');
    assert.equal(zero.panierCentimes, null);
    assert.equal(zero.ventesCentimes, 0);
    assert.equal(zero.partRemboursee, null);
  });

  it('provisoire : calculé 89 jours après sa date, oui ; 90 jours après, non (jour de Paris)', () => {
    const a89 = trois();
    a89[0] = { ...a89[0]!, calculeLe: new Date(`${jourPlus('2026-03-01', 89)}T12:00:00Z`) };
    assert.equal(agregerPlage(a89, P, MAINTENANT).provisoire, true);
    const a90 = trois();
    a90[0] = { ...a90[0]!, calculeLe: new Date(`${jourPlus('2026-03-01', 90)}T12:00:00Z`) };
    assert.equal(agregerPlage(a90, P, MAINTENANT).provisoire, false);
    // 22 h 30 UTC le 89e jour est déjà le 90e jour à Paris (heure d'été de mai, UTC+2) : non provisoire
    const paris = trois();
    paris[0] = { ...paris[0]!, calculeLe: new Date(`${jourPlus('2026-03-01', 89)}T22:30:00Z`) };
    assert.equal(agregerPlage(paris, P, MAINTENANT).provisoire, false);
  });

  it('marge : refusée à 94 % de couverture du coût, acceptée à 95 % ; sans détail par commande, lue sur les colonnes du jour ; jamais sans montant par produit', () => {
    assert.equal(SEUIL_COUVERTURE_COUT, 0.95);
    const a94 = agregerPlage(trois({ caProduitsCentimes: 100_000, caSansCoutCentimes: 6_000 }), P, MAINTENANT);
    assert.equal(a94.couvertureCout, 0.94);
    assert.equal(a94.margeCentimes, null);
    assert.equal(a94.tauxMarge, null);
    const a95 = agregerPlage(trois({ caProduitsCentimes: 100_000, caSansCoutCentimes: 5_000 }), P, MAINTENANT);
    assert.equal(a95.couvertureCout, 0.95);
    assert.equal(a95.margeCentimes, 3 * (95_000 - 40_000));
    assert.equal(a95.tauxMarge, 55_000 / 95_000);
    const sansDetail = trois();
    sansDetail[1] = { ...sansDetail[1]!, detail: false };
    assert.notEqual(agregerPlage(trois(), P, MAINTENANT).margeCentimes, null);
    assert.equal(agregerPlage(sansDetail, P, MAINTENANT).margeCentimes, agregerPlage(trois(), P, MAINTENANT).margeCentimes);
    const sansLigne = trois();
    sansLigne[1] = { ...sansLigne[1]!, caProduitsCentimes: null };
    const s = agregerPlage(sansLigne, P, MAINTENANT);
    assert.equal(s.etat, 'ok');
    assert.equal(s.margeCentimes, null);
    const coutNul = trois();
    coutNul[0] = { ...coutNul[0]!, coutCentimes: null };
    assert.equal(agregerPlage(coutNul, P, MAINTENANT).margeCentimes, null);
    assert.equal(agregerPlage(coutNul, P, MAINTENANT).coutCentimes, null);
  });
});

const agregat = (jours: JourHisto[], plage = P): AgregatPlage => agregerPlage(jours, plage, MAINTENANT);

describe('comparaison (§E.4)', () => {
  const ref = { de: '2026-02-01', a: '2026-02-03' };
  const refJours = (champs: Partial<JourHisto> = {}) => ['2026-02-01', '2026-02-02', '2026-02-03'].map((j) => jourHisto(j, champs));

  it('deux plages complètes : écarts absolu et relatif, points de part et de taux', () => {
    const c = agregat(trois({ remisesCentimes: 25_000 }));
    const r = agregat(refJours({ totalCentimes: 80_000, commandes: 8, remisesCentimes: 20_000 }), ref);
    const k = comparerPlages(c, r);
    assert.deepEqual(k.ventes, { courante: 300_000, reference: 240_000, absolu: 60_000, relatif: 0.25, etat: 'ok' });
    assert.equal(k.commandes.absolu, 6);
    assert.equal(k.panier.relatif, 0);
    assert.equal(k.partRemisePoints, 0);
    assert.equal(k.longueursDifferentes, false);
    assert.equal(k.marge.etat, 'ok');
  });

  it('aucun écart si la référence est incomplète ou absente ; référence à zéro sans relatif', () => {
    const c = agregat(trois());
    const incomplete = agregat(refJours().slice(0, 2), ref);
    const k = comparerPlages(c, incomplete);
    assert.deepEqual(k.ventes, { courante: 300_000, reference: null, absolu: null, relatif: null, etat: 'reference_incomplete' });
    assert.equal(k.partRemisePoints, null);
    assert.equal(comparerPlages(c, null).ventes.etat, 'reference_absente');
    assert.equal(comparerPlages(c, agregat([], ref)).ventes.etat, 'reference_absente');
    assert.equal(comparerPlages(c, agregat([], ref)).ventes.absolu, null);
    const zero = comparerPlages(c, agregat(refJours({ totalCentimes: 0, commandes: 0, devise: null }), ref));
    assert.equal(zero.ventes.etat, 'reference_zero');
    assert.equal(zero.ventes.relatif, null);
    assert.equal(zero.ventes.absolu, 300_000);
    assert.equal(comparerPlages(agregat(trois().slice(1)), agregat(refJours(), ref)).ventes.etat, 'courante_incomplete');
    const chf = comparerPlages(c, agregat(refJours({ devise: 'CHF' }), ref));
    assert.equal(chf.ventes.etat, 'devises_differentes');
    assert.equal(chf.ventes.absolu, null);
  });
});

describe('décomposition de l\'écart (§E.4)', () => {
  it('cas à la main : plus de commandes, panier plus petit', () => {
    const c = agregat(trois({ commandes: 12, totalCentimes: 108_000 })); // 36 commandes, 324 000
    const r = agregat(['2026-02-01', '2026-02-02', '2026-02-03'].map((j) => jourHisto(j)), { de: '2026-02-01', a: '2026-02-03' }); // 30, 300 000
    const d = decomposerEcart(c, r)!;
    assert.deepEqual(d, { ecartCentimes: 24_000, effetCommandesCentimes: 60_000, effetPanierCentimes: -36_000, commandesCourantes: 36, commandesReference: 30 });
    assert.equal(decomposerEcart(c, null), null);
    assert.equal(decomposerEcart(c, agregat(trois({ commandes: 0, totalCentimes: 0, devise: null }))), null);
  });

  it('identité exacte au centime sur 1 000 tirages à graine fixe, effet panier à un centime de la valeur réelle', () => {
    const tirer = generateur(42);
    const plage = { de: '2026-01-01', a: '2026-01-01' };
    for (let i = 0; i < 1_000; i++) {
      const nc = 1 + Math.floor(tirer() * 2_000);
      const nr = 1 + Math.floor(tirer() * 2_000);
      const vc = Math.floor(tirer() * 50_000_000);
      const vr = Math.floor(tirer() * 50_000_000);
      const c = agregat([jourHisto('2026-01-01', { commandes: nc, totalCentimes: vc })], plage);
      const r = agregat([jourHisto('2026-01-01', { commandes: nr, totalCentimes: vr })], plage);
      const d = decomposerEcart(c, r)!;
      assert.equal(d.effetCommandesCentimes + d.effetPanierCentimes, vc - vr);
      assert.ok(Number.isInteger(d.effetCommandesCentimes) && Number.isInteger(d.effetPanierCentimes));
      assert.ok(Math.abs(d.effetPanierCentimes - (vc / nc - vr / nr) * nc) <= 1, `${i}`);
      assert.ok(Math.abs(d.effetCommandesCentimes - (nc - nr) * (vr / nr)) <= 0.5, `${i}`);
    }
  });

  it('signes : même panier et plus de commandes, effet panier nul ; mêmes commandes et panier plus petit, effet commandes nul', () => {
    const plage = { de: '2026-01-01', a: '2026-01-01' };
    const j = (n: number, v: number) => agregat([jourHisto('2026-01-01', { commandes: n, totalCentimes: v })], plage);
    assert.deepEqual(decomposerEcart(j(20, 200_000), j(10, 100_000)), { ecartCentimes: 100_000, effetCommandesCentimes: 100_000, effetPanierCentimes: 0, commandesCourantes: 20, commandesReference: 10 });
    assert.deepEqual(decomposerEcart(j(10, 80_000), j(10, 100_000)), { ecartCentimes: -20_000, effetCommandesCentimes: 0, effetPanierCentimes: -20_000, commandesCourantes: 10, commandesReference: 10 });
  });
});

describe('séries (§E.5)', () => {
  const D = '2026-11-14';
  const annee = joursConstants('2026-01-01', D, () => 100_000).filter((j) => j.jour !== '2026-03-10');

  it('série mensuelle : 12 mois, mois incomplet jamais sommé, mois en cours jusqu\'à D, mois futur', () => {
    const s = serieMensuelle(annee, 2026, MAINTENANT, D);
    assert.equal(s.length, 12);
    assert.deepEqual(s.map((m) => m.statut), ['complet', 'complet', 'incomplet', 'complet', 'complet', 'complet', 'complet', 'complet', 'complet', 'complet', 'en_cours', 'futur']);
    assert.equal(s[0]!.mois, '2026-01');
    assert.equal(s[0]!.ventesCentimes, 3_100_000);
    assert.equal(s[1]!.ventesCentimes, 2_800_000);
    assert.equal(s[2]!.ventesCentimes, null);
    assert.equal(s[2]!.joursLus, 30);
    assert.equal(s[2]!.nbJours, 31);
    assert.equal(s[10]!.ventesCentimes, 1_400_000);
    assert.equal(s[10]!.nbJours, 14);
    assert.equal(s[11]!.ventesCentimes, null);
    assert.equal(s[11]!.joursLus, 0);
    assert.equal(s[0]!.commandes, 310);
    assert.equal(s[0]!.panierCentimes, 10_000);
    assert.equal(s[0]!.margeCentimes, 3_100_000 - 1_240_000);
    const vide = serieMensuelle([], 2025, MAINTENANT, D);
    assert.ok(vide.every((m) => m.statut === 'absent'));
  });

  it('cumul annuel : arrêté au premier mois ni complet ni en cours', () => {
    const s = serieMensuelle(annee, 2026, MAINTENANT, D);
    assert.deepEqual(cumulAnnuel(s, 'ventes'), [3_100_000, 5_900_000, null, null, null, null, null, null, null, null, null, null]);
    const complet = serieMensuelle(joursConstants('2026-01-01', D, () => 100_000), 2026, MAINTENANT, D);
    const c = cumulAnnuel(complet, 'commandes');
    assert.equal(c[10], 3_180);
    assert.equal(c[11], null);
  });

  it('série journalière : un point par jour, nul si manquant', () => {
    const s = serieJournaliere(annee, { de: '2026-03-09', a: '2026-03-11' });
    assert.deepEqual(s, [
      { jour: '2026-03-09', ventesCentimes: 100_000, commandes: 10 },
      { jour: '2026-03-10', ventesCentimes: null, commandes: null },
      { jour: '2026-03-11', ventesCentimes: 100_000, commandes: 10 },
    ]);
  });

  it('croissance sur 12 mois : 12 mois complets contre les 12 d\'avant ; nulle sous 24 mois complets', () => {
    const jours = joursConstants('2024-11-01', '2026-10-31', (j) => (j < '2025-11-01' ? 100_000 : 150_000));
    assert.equal(croissance12Mois(jours, '2026-10-31'), 0.5);
    assert.equal(croissance12Mois(jours, '2026-11-14'), 0.5);
    assert.equal(croissance12Mois(jours.filter((j) => j.jour !== '2025-02-02'), '2026-10-31'), null);
    assert.equal(croissance12Mois(jours.filter((j) => j.jour >= '2024-12-01'), '2026-10-31'), null);
  });
});

describe('mesure non lisible sur une période complète (§E.4, revue V : contrat à trancher par l\'orchestrateur)', () => {
  it('marge illisible (couverture 0,90) sur deux périodes ok : l\'écart de marge porte courante_incomplete ; la vague 2 relit couvertureCout et detail avant d\'écrire « période incomplète »', () => {
    const c = agregat(trois({ caProduitsCentimes: 100_000, caSansCoutCentimes: 10_000 }));
    const r = agregat(trois());
    assert.equal(c.etat, 'ok');
    assert.equal(c.couvertureCout, 0.9);
    assert.equal(c.margeCentimes, null);
    const cmp = comparerPlages(c, r);
    assert.equal(cmp.ventes.etat, 'ok'); // la période est complète : seule la marge est illisible
    assert.equal(cmp.marge.etat, 'courante_incomplete'); // faute d'état « mesure non calculable » dans l'énumération de EcartMesure
    assert.equal(comparerPlages(r, c).marge.etat, 'reference_incomplete');
    assert.equal(cmp.tauxMargePoints, null);
  });
});

// Contrats de « Mes chiffres » (§K.9, partie W1) : liens qui portent l'état de l'URL, lecture des paramètres de route, D, puis chargerBase et les
// lectures du lot D sur une base jetable remplie par la fausse boutique (chemin réel du job), comparées aux sommes recalculées À PART depuis les commandes
// factices. Les types miroirs des lots V, P et S reçoivent les sorties réelles du lot D (`satisfies`) : `npx tsc --noEmit` échoue si l'un dérive.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { commandesDuJour, reessaisShopify } from '../../connectors/shopify.ts';
import { rafraichirCatalogue } from '../../jobs/ventes-catalogue.ts';
import { boutique26Mois, boutiqueFactice, PREMIER_JOUR_FACTICE } from '../../jobs/ventes-boutique-factice.ts';
import { actualiserVentes, INTERVALLE_ACTUALISER_S } from '../../jobs/ventes-actualiser.ts';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import { avancerMaj, ecrireJour, hacheurDeLEnvironnement, lireCatalogue, lireCommandes, lireCoutsVariantes, lireJours, lireLignes, lireProduitsParMois, lireProduitsPeriode } from '../../store/ventes.ts';
import { agregerJour, bornesDuJour, jourDeParis, jourPlus, joursDe } from '../../store/ventes-calcul.ts';
import { CHOIX_DEFAUT, lireChoix } from './chiffres-periodes.ts';
import type { Choix } from './chiffres-periodes.ts';
import { actualiserAvec, champsCaches, chargerBase, chargerClientele, chargerLancements, chargerProduits, clienteleLue, dernierJourDe, hrefChiffres, parametresDe, prevision } from './chiffres-donnees.ts';
import { chargerFiche, chargerSavProduits, csvClientele, csvProduits, extraTableau, hrefFiche, toutesLesLignes, verdictApplicable, verdictsDe } from './chiffres-donnees.ts';
import { lireOptionsTableau, MIN_ECHANTILLON_DELAI, verdictProduit } from './chiffres-produits.ts';
import { groupeReachatProduit, hrefEmails, lireGroupe } from './business.ts';
import type { LigneProduit } from './chiffres-produits.ts';
import { resoudrePeriode } from './chiffres-periodes.ts';
import { versCsv } from './chiffres-csv.ts';
import * as s from '../../store/schema.ts';
import type { JourHisto as JourVentes } from './chiffres-ventes.ts';
import type { ClienteleMois, CourbeLancementEntree } from './chiffres-prevision.ts';
import type { CommandeHisto as CommandeClientele, MoisClientele } from './chiffres-clientele.ts';
import type { CommandeHisto as CommandeProduits, LigneHisto as LigneProduits, ProduitCatalogue as CatalogueProduits, ProduitMois as MoisProduits, ProduitPeriode as PeriodeProduits } from './chiffres-produits.ts';
import { phraseActualisation } from './chiffres-textes.ts';

const D = '2026-11-14';
const choix = (c: Partial<Choix>): Choix => ({ ...CHOIX_DEFAUT, ...c });
const relire = (href: string): Record<string, string | string[] | undefined> => parametresDe(new URL(href, 'http://x').searchParams);

describe('liens : chaque lien interne porte l\'état complet (W-M1)', () => {
  const cas: Choix[] = [
    CHOIX_DEFAUT, choix({ periode: 'mois', ancre: '2026-09-03' }), choix({ periode: 'perso', du: '2026-01-01', au: '2026-03-31', contre: 'an-dernier' }),
    choix({ periode: 'semaine', ancre: '2026-11-11', contre: 'perso', cdu: '2026-10-01', cau: '2026-10-07', mesure: 'marge' }), choix({ periode: '12mois', mesure: 'panier' }),
  ];
  it('relire un lien redonne exactement le même choix, sur toutes les pages, avec une ancre de section et un paramètre de plus', () => {
    for (const c of cas) {
      for (const chemin of ['/business', '/business/ventes', '/business/produits', '/business/ventes/export']) {
        const href = hrefChiffres(chemin, c, { lancements: '3' }, 'prevision');
        assert.ok(href.startsWith(chemin), href);
        assert.ok(href.endsWith('#prevision'), href);
        const p = relire(href.split('#')[0]!);
        assert.equal(p.lancements, '3');
        assert.deepEqual(lireChoix(p, D), { choix: c, erreurs: [] }, href);
      }
    }
    assert.equal(hrefChiffres('/business', CHOIX_DEFAUT), '/business');
  });

  it('champs cachés d\'un formulaire : l\'état sauf les clés que le formulaire pose (aucune clé répétée)', () => {
    const c = cas[3]!;
    const caches = champsCaches(c, ['periode', 'ancre', 'du', 'au']);
    assert.deepEqual(caches.map(([k]) => k), ['contre', 'cdu', 'cau', 'mesure']);
    const s = new URLSearchParams(caches);
    s.set('periode', 'perso'); s.set('du', '2026-02-01'); s.set('au', '2026-02-10');
    assert.deepEqual(lireChoix(parametresDe(s), D).erreurs, []);
  });

  it('paramètres de route : une clé répétée reste un tableau, donc refusée comme sur une page', () => {
    const p = parametresDe(new URLSearchParams('periode=mois&periode=annee&mesure=marge'));
    assert.deepEqual(p.periode, ['mois', 'annee']);
    assert.deepEqual(lireChoix(p, D).erreurs, ['cle_repetee']);
  });
});

describe('revue W1 : action, clientèle partielle, réglages répétés (sans base)', () => {
  it('garde de source (W-M3) : l\'action passe le vrai rôle de session, jamais un rôle écrit en dur', () => {
    const src = readFileSync(new URL('../app/(app)/business/commandes-actualiser.ts', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
    assert.match(src, /^'use server';/);
    assert.match(src, /import \{ roleCourant \} from '\.\.\/\.\.\/\.\.\/lib\/role\.ts';/);
    assert.match(src, /actualiserAvec\(\{\s*role: roleCourant,/);
    assert.equal(src.match(/\brole:/g)?.length, 1, 'un seul rôle passé');
  });

  it('« partiel » : la phrase dit le jour lu (D tiré de majLe, comme le bandeau), pas l\'heure du curseur', async () => {
    const majLe = new Date('2026-11-15T21:39:00Z');
    const r = await actualiserAvec({
      role: async () => 'equipe', rafraichir: () => {}, journal: () => {},
      relire: async () => ({ etat: 'borne', majLe, joursRecalcules: 1, joursRestants: 8, reessayerDansS: null, code: null }),
    }, { phrase: null, etat: null, essai: 0 }, majLe);
    assert.equal(r.phrase, `Mis à jour jusqu'au 14 novembre, il reste 8 jours à relire (relancez).`);
  });

  it('clientèle : fiable seulement avec un détail complet ; partielle, absente ou illisible sinon', () => {
    const sortie = (complete: boolean) => ({ couvertureComplete: complete, mois: [], valeurVie: {} as never, cohortes: [] });
    assert.deepEqual(clienteleLue({ etat: 'indisponible', code: 'clientele' }), { etat: 'indisponible' });
    assert.deepEqual(clienteleLue({ etat: 'ok', valeur: { detail: false } }), { etat: 'detail_absent' });
    assert.deepEqual(clienteleLue({ etat: 'ok', valeur: { detail: true, premierJourDetail: '2026-11-10', sortie: sortie(false) } }), { etat: 'partielle', depuis: '2026-11-10' });
    assert.equal(clienteleLue({ etat: 'ok', valeur: { detail: true, premierJourDetail: '2024-10-22', sortie: sortie(true) } }).etat, 'fiable');
  });
});

describe('D et anti-rafale', () => {
  it('D : veille du jour de Paris du curseur moins 10 minutes', () => {
    assert.equal(dernierJourDe(new Date('2026-11-15T13:32:00Z')), '2026-11-14');
    assert.equal(dernierJourDe(new Date('2026-11-14T23:05:00Z')), '2026-11-13'); // 0 h 05 à Paris le 15, moins 10 minutes : 23 h 55 le 14, donc D le 13
    assert.equal(dernierJourDe(null), null);
  });
  it('la phrase « trop tôt » compte sur le même intervalle que jobs/ventes-actualiser.ts', () => {
    const r = { etat: 'trop_tot' as const, majLe: null, joursRecalcules: 0, joursRestants: 0, reessayerDansS: INTERVALLE_ACTUALISER_S, code: null };
    assert.match(phraseActualisation(r, new Date()), /il y a 0 seconde\. Réessayez dans 120 secondes/);
  });
});

// Base dédiée (§K.9) : ce fichier vide les tables ventes_* et les curseurs ventes:%, jamais sur la base partagée SAV_TEST_DATABASE_URL.
const BRUTE = process.env.W_CONTRATS_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const MAINTENANT = new Date('2026-11-15T15:00:00Z');

describe('base jetable remplie par la fausse boutique', { skip: URL_BASE ? false : 'W_CONTRATS_TEST_DATABASE_URL absente ou non locale (base jetable dédiée, par exemple biz_w_contrats)' }, () => {
  let base: Base;
  const boutique = boutique26Mois(11, MAINTENANT, { diviseur: 4 });
  const attendu = (de: string, a: string) => {
    const dans = boutique.commandes.filter((c) => { const j = jourDeParis(c.creeeLe); return j >= de && j <= a && !c.annuleeLe; });
    return { commandes: dans.length, ventes: dans.reduce((s, c) => s + Math.round(Number(c.total ?? '10.00') * 100), 0) };
  };

  before(async () => {
    process.env.SAV_CLE_HACHAGE = 'cle-de-test-synthetique-contrats-w1-0123456789';
    reessaisShopify.max = 0;
    base = ouvrir(URL_BASE!);
    await base.sql`truncate ventes_jours_produits, ventes_jours, ventes_commandes, ventes_commandes_lignes, catalogue_variantes, catalogue_produits restart identity cascade`;
    await base.sql`delete from curseurs where cle like 'ventes:%'`;
    const b = boutiqueFactice(boutique.commandes, { maintenant: MAINTENANT, variantes: boutique.variantes });
    await rafraichirCatalogue({ db: base.db, config: b.config, jeton: 'j', maintenant: MAINTENANT, journal: () => {} });
    const couts = await lireCoutsVariantes(base.db);
    for (const jour of joursDe(PREMIER_JOUR_FACTICE, '2026-11-14')) {
      const { debut, fin } = bornesDuJour(jour);
      const lu = await commandesDuJour(b.config, 'j', debut, fin, { pagesMax: 50, continuer: () => true });
      await ecrireJour(base.db, jour, agregerJour(lu.commandes, hacheurDeLEnvironnement(), couts), new Date(Math.min(Date.parse(`${jour}T23:30:00Z`) + 100 * 86_400_000, MAINTENANT.getTime())), { detail: true });
    }
    await avancerMaj(base.db, new Date('2026-11-15T14:00:00Z'));
  });
  after(async () => { await base?.fermer(); });

  it('chargerBase : D, mois d\'octobre contre septembre égaux aux sommes des commandes factices', async () => {
    const b = await chargerBase(base.db, { periode: 'mois', ancre: '2026-10-05' }, MAINTENANT);
    assert.equal(b.etat, 'ok');
    if (b.etat !== 'ok') return;
    assert.equal(b.dernierJour, D);
    const oct = attendu('2026-10-01', '2026-10-31');
    const sep = attendu('2026-09-01', '2026-09-30');
    assert.equal(b.courante.etat, 'ok');
    assert.equal(b.courante.commandes, oct.commandes);
    assert.equal(b.courante.ventesCentimes, oct.ventes);
    assert.equal(b.reference?.ventesCentimes, sep.ventes);
    assert.equal(b.comparaison.ventes.absolu, oct.ventes - sep.ventes);
    assert.ok(oct.commandes > 100);
  });

  it('une plage où un jour manque est incomplète : aucune somme partielle (W-M4, côté calcul), le trou est dit par la couverture', async () => {
    await base.sql`delete from ventes_jours where jour = '2024-10-25'`;
    const b = await chargerBase(base.db, { periode: 'mois', ancre: '2024-10-28' }, MAINTENANT);
    assert.ok(b.etat === 'ok' && b.courante.etat === 'incomplet' && b.courante.ventesCentimes === null && b.courante.commandes === null);
    assert.ok(b.etat === 'ok' && b.couverture.joursManquants === 1 && b.couverture.premierTrou === '2024-10-25');
  });

  it('paramètres refusés : repli 30 jours, codes rendus', async () => {
    const b = await chargerBase(base.db, { periode: 'decennie' }, MAINTENANT);
    assert.ok(b.etat === 'ok');
    if (b.etat !== 'ok') return;
    assert.deepEqual(b.erreurs, ['periode_inconnue']);
    assert.deepEqual(b.periode.courante, { de: jourPlus(D, -29), a: D });
    assert.equal(b.courante.ventesCentimes, attendu(jourPlus(D, -29), D).ventes);
  });

  it('contrats : les sorties réelles du lot D entrent dans les miroirs des lots V et P ; MoisClientele (P) entre dans ClienteleMois (V)', async () => {
    const jours = (await lireJours(base.db, '2026-10-01', '2026-10-31')) satisfies JourVentes[];
    const commandes = await lireCommandes(base.db, '2026-10-01', '2026-10-31');
    commandes satisfies CommandeClientele[];
    commandes satisfies CommandeProduits[];
    (await lireLignes(base.db, '2026-10-01', '2026-10-02')) satisfies LigneProduits[];
    (await lireCatalogue(base.db)) satisfies CatalogueProduits[];
    (await lireProduitsParMois(base.db, '2026-10-01', '2026-10-31')) satisfies MoisProduits[];
    (await lireProduitsPeriode(base.db, '2026-10-01', '2026-10-31')) satisfies PeriodeProduits[];
    const b = await chargerBase(base.db, {}, MAINTENANT);
    assert.ok(b.etat === 'ok');
    if (b.etat !== 'ok') return;
    const c = await chargerClientele(base.db, b);
    assert.ok(c.etat === 'ok' && c.valeur.detail);
    if (c.etat !== 'ok' || !c.valeur.detail) return;
    const mois: MoisClientele[] = c.valeur.sortie.mois;
    const pourV: ClienteleMois[] = mois;
    // Contrat Lancements.courbe (P) vers CourbeLancementEntree (V) : la VRAIE sortie de chargerLancements, non rétrécie à null.
    const l = await chargerLancements(base.db, b);
    assert.ok(l.etat === 'ok' && l.valeur !== null);
    if (l.etat !== 'ok' || l.valeur === null) return;
    const pourPrevision: CourbeLancementEntree | null = l.valeur.courbe;
    void pourPrevision;
    assert.equal(clienteleLue(c).etat, 'fiable', 'fausse boutique avec tout le détail : clientèle complète');
    assert.ok(pourV.length > 20 && jours.length === 31 && commandes.length === attendu('2026-10-01', '2026-10-31').commandes);
    const p = await chargerProduits(base.db, b);
    assert.equal(p.etat, 'ok');
    if (p.etat === 'ok') assert.ok(p.valeur.lignes.length >= 30);
  });
  it('action Actualiser (W-M3) : sans rôle, aucune relecture et le curseur ne bouge pas ; avec le rôle équipe, le vrai job relit', async () => {
    const curseur = async () => (await base.sql`select valeur from curseurs where cle = 'ventes:actualise'`)[0]?.valeur ?? null;
    await base.sql`delete from curseurs where cle = 'ventes:actualise'`;
    const b = boutiqueFactice(boutique.commandes, { maintenant: MAINTENANT, variantes: boutique.variantes });
    const appels: string[] = [];
    const deps = (role: 'equipe' | null) => ({
      role: async () => role,
      relire: (m: Date) => { appels.push('relire'); return actualiserVentes({ url: URL_BASE!, config: b.config, hacheur: hacheurDeLEnvironnement(), maintenant: m, env: { VENTES_DETAIL: 'oui' } }); },
      rafraichir: () => { appels.push('rafraichir'); }, journal: () => {},
    });
    const sans = await actualiserAvec(deps(null), { phrase: null, etat: null, essai: 0 }, MAINTENANT);
    assert.deepEqual([sans.etat, sans.essai, appels.length, await curseur()], ['session', 1, 0, null]);
    assert.match(sans.phrase ?? '', /session/);
    const avec = await actualiserAvec(deps('equipe'), sans, MAINTENANT);
    assert.ok(avec.etat === 'ok' || avec.etat === 'borne', String(avec.etat));
    assert.deepEqual(appels, ['relire', 'rafraichir']);
    assert.notEqual(await curseur(), null);
  });

  it('base mixte : détail lu depuis le 1er juin 2025 seulement, la clientèle est partielle et n\'entre pas dans la prévision', async () => {
    // Décor : l'état qu'un premier « Actualiser » laisse sur une base remplie sans détail (detail_le nul et aucun niveau commande avant le 1er juin 2025 ; 17 mois de clientèle calculés, mais faux).
    await base.sql`update ventes_jours set detail_le = null where jour < '2025-06-01'`;
    await base.sql`delete from ventes_commandes where jour < '2025-06-01'`;
    const b = await chargerBase(base.db, {}, MAINTENANT);
    assert.ok(b.etat === 'ok' && b.couverture.premierJourDetail === '2025-06-01');
    if (b.etat !== 'ok') return;
    const c = await chargerClientele(base.db, b);
    assert.ok(c.etat === 'ok' && c.valeur.detail && c.valeur.sortie.mois.length > 0, 'des mois sont calculés, sur un détail partiel');
    assert.deepEqual(clienteleLue(c), { etat: 'partielle', depuis: '2025-06-01' });
    assert.notDeepEqual(prevision(b, { etat: 'ok', valeur: { detail: true, premierJourDetail: '2024-10-22', sortie: { ...(c.etat === 'ok' && c.valeur.detail ? c.valeur.sortie : (null as never)), couvertureComplete: true } } }, null, 0), prevision(b, { etat: 'ok', valeur: { detail: false } }, null, 0), 'témoin : ces mois, crus complets, changeraient la prévision');
    assert.deepEqual(prevision(b, c, null, 0), prevision(b, { etat: 'ok', valeur: { detail: false } }, null, 0));
  });

  it('réglage répété : chargerBase rend les clés répétées lues, pour le message', async () => {
    const b = await chargerBase(base.db, { periode: ['mois', 'annee'], du: ['x', 'y'], mesure: 'marge' }, MAINTENANT);
    assert.ok(b.etat === 'ok');
    if (b.etat === 'ok') assert.deepEqual([b.erreurs, b.repetees], [['cle_repetee'], ['periode']]);
  });
});

// ---------- vague 2, sous-lot W2 : produits, fiche produit, clientèle ----------
const ligneP = (cle: string, quantite: number): PeriodeProduits => ({ cle, titre: cle, quantite, caCentimes: quantite * 1000, coutCentimes: quantite * 400, joursAvecVentes: 1, premierJour: '2026-10-01', dernierJour: '2026-10-01' });
const ligneTableau = (cle: string, titre: string, o: Partial<LigneProduit> = {}): LigneProduit => ({
  cle, titre, rang: 1, unites: 10, unitesReference: 8, ecartUnites: 2, ecartUnitesRelatif: 0.25, caCentimes: 10_000, caReferenceCentimes: 8_000, ecartCaRelatif: 0.25, partCa: 0.1,
  coutCentimes: 4_000, margeCentimes: 6_000, tauxMarge: 0.6, tendance12: [], demandesSav: null, savPour100Unites: null, stock: 12, couvertureJours: 30, statut: 'ACTIVE', surCatalogue: true, verdict: null, ...o,
});

describe('W2 : verdicts, liens du tableau, export (sans base)', () => {
  it('verdictsDe : les unités de la boutique sont la somme de TOUS les produits de chaque période ; N−1 et N−2 absentes : pas d\'historique', () => {
    // A baisse de 50 % quand la boutique est stable ; B et C font la boutique.
    const e = {
      courante: [ligneP('p:1', 50), ligneP('p:2', 450), ligneP('p:3', 500)], reference: [ligneP('p:1', 100), ligneP('p:2', 400), ligneP('p:3', 500)],
      n1: { courante: [ligneP('p:1', 40), ligneP('p:2', 960)], reference: [ligneP('p:1', 100), ligneP('p:2', 900)] },
      n2: { courante: [ligneP('p:1', 30), ligneP('p:2', 470)], reference: [ligneP('p:1', 60), ligneP('p:2', 440)] },
    };
    const v = verdictsDe(e);
    assert.deepEqual(v.get('p:1'), verdictProduit({
      produit: { courante: 50, reference: 100, n1Courante: 40, n1Reference: 100, n2Courante: 30, n2Reference: 60 },
      boutique: { courante: 1000, reference: 1000, n1Courante: 1000, n1Reference: 1000, n2Courante: 500, n2Reference: 500 },
    }));
    assert.equal(v.get('p:1')?.code, 'habituelle');
    assert.equal(v.get('p:3'), undefined, 'stable par rapport à la boutique : aucun verdict');
    const sansHistorique = verdictsDe({ ...e, n1: null, n2: null });
    assert.equal(sansHistorique.get('p:1')?.code, 'pas_historique');
  });

  it('verdictApplicable : mois, trimestre, semestre comparés à la période d\'avant seulement', () => {
    const r = (c: Partial<Choix>) => verdictApplicable(resoudrePeriode(choix(c), D, '2024-10-22'), choix(c));
    assert.equal(r({ periode: 'mois', ancre: '2026-10-05' }), true);
    assert.equal(r({ periode: 'trimestre', ancre: '2026-08-05' }), true);
    assert.equal(r({ periode: 'semestre', ancre: '2026-03-05' }), true);
    assert.equal(r({ periode: 'mois', ancre: '2026-10-05', contre: 'an-dernier' }), false);
    assert.equal(r({}), false);
    assert.equal(r({ periode: 'annee' }), false);
  });

  it('liens du tableau : tri, sens, recherche et filtre portés par chaque lien du sélecteur (W-M1), jamais la page ; fiche à la clé encodée', () => {
    const o = lireOptionsTableau({ tri: 'ca', sens: 'desc', q: 'gel', statut: 'actif', page: '3' });
    assert.deepEqual(extraTableau(o), { tri: 'ca', sens: 'desc', q: 'gel', statut: 'actif' });
    assert.deepEqual(extraTableau(lireOptionsTableau({})), {});
    const c = choix({ periode: 'mois', ancre: '2026-09-03', contre: 'an-dernier' });
    const cle = 't:Crème / brûlée #2';
    const href = hrefFiche(cle, c);
    assert.ok(href.startsWith('/business/produits/t%3ACr%C3%A8me%20%2F%20br%C3%BBl%C3%A9e%20%232?'), href);
    assert.equal(decodeURIComponent(href.split('?')[0]!.slice('/business/produits/'.length)), cle);
    assert.deepEqual(lireChoix(relire(href), D), { choix: c, erreurs: [] });
  });

  it('export : toutes les lignes filtrées (au-delà de la première page), agrégats seulement, formule neutralisée (W-M2)', () => {
    const lignes = Array.from({ length: 120 }, (_, i) => ligneTableau(`p:${i + 1}`, i === 7 ? '=SOMME(A1)' : `Gel test ${i + 1}`, { rang: i + 1, unites: 200 - i }));
    const toutes = toutesLesLignes(lignes, lireOptionsTableau({ tri: 'unites', sens: 'desc' }));
    assert.equal(toutes.length, 120);
    assert.equal(toutes[0]!.cle, 'p:1');
    assert.equal(toutesLesLignes(lignes, lireOptionsTableau({ q: 'test 11' })).length, 11);
    const sans = csvProduits(toutes, false);
    assert.ok(!sans.entetes.includes('Verdict saisonnier'));
    assert.ok(csvProduits(toutes, true).entetes.includes('Verdict saisonnier'));
    const texte = versCsv(sans.entetes, sans.lignes);
    assert.match(texte, /\r\n8;'=SOMME\(A1\);/);
    assert.doesNotMatch(texte, /client|e-mail|@/i);
    assert.equal(texte.split('\r\n').length, 121);
    // Demandes SAV non rattachables (sans détail) : cellules vides, jamais 0 ; rattachées : le nombre (W2-M2).
    const iSav = sans.entetes.indexOf('Demandes SAV');
    const [, sansSav] = versCsv(sans.entetes, csvProduits([ligneTableau('p:1', 'Gel test 1')], false).lignes).split('\r\n');
    assert.equal(sansSav!.split(';')[iSav], '');
    assert.equal(sansSav!.split(';')[iSav + 1], '');
    const [, avecSav] = versCsv(sans.entetes, csvProduits([ligneTableau('p:1', 'Gel test 1', { demandesSav: 0, savPour100Unites: 0 })], false).lignes).split('\r\n');
    assert.equal(avecSav!.split(';')[iSav], '0');
  });

  it('export clientèle : un mois par ligne ; mois en cours et perte non calculable vides, jamais 0 (W-M4)', () => {
    const m = (mois: string, o: Partial<MoisClientele> = {}): MoisClientele => ({
      mois, acquises: 10, sorties: 2, reactivees: 1, actives12: 100, perdues: 5, solde: 9, enCours: false, commandesNouvelles: 10, commandesRecurrentes: 20, commandesSansCompte: 1,
      excluesTotalNul: 0, ventesNouvellesCentimes: 50_000, ventesRecurrentesCentimes: 90_000, partNouvelles: 1 / 3, ...o,
    });
    const t = csvClientele([m('2025-10', { perdues: null }), m('2026-11', { enCours: true, sorties: 0, perdues: null, solde: 11 })]);
    const texte = versCsv(t.entetes, t.lignes);
    const [, oct, nov] = texte.split('\r\n');
    assert.match(oct!, /^2025-10;non;10;2;1;100;;9;/);
    assert.match(nov!, /^2026-11;oui;10;;1;100;;;/);
  });
});

const BRUTE_W2 = process.env.W_CONTRATS_TEST_DATABASE_URL;
const URL_W2 = BRUTE_W2 && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE_W2) ? BRUTE_W2 : undefined;

describe('W2 : produits, fiche, SAV lié et clientèle sur la fausse boutique', { skip: URL_W2 ? false : 'W_CONTRATS_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  const boutique = boutique26Mois(12, MAINTENANT, { diviseur: 2 });
  const valides = boutique.commandes.filter((c) => !c.annuleeLe);
  const jourDe = (c: { creeeLe: string }) => jourDeParis(new Date(c.creeeLe));
  // Unités par produit sur une plage, recalculées À PART depuis les commandes factices (unités restantes des commandes non annulées).
  const unites = (de: string, a: string): Map<string, number> => {
    const m = new Map<string, number>();
    for (const c of valides) {
      const j = jourDe(c);
      if (j < de || j > a) continue;
      for (const l of c.lignes ?? []) if (l.produit !== null && l.restante > 0) m.set(`p:${l.produit}`, (m.get(`p:${l.produit}`) ?? 0) + l.restante);
    }
    return m;
  };
  const somme = (m: Map<string, number>) => [...m.values()].reduce((s, x) => s + x, 0);

  before(async () => {
    process.env.SAV_CLE_HACHAGE = 'cle-de-test-synthetique-contrats-w2-0123456789';
    reessaisShopify.max = 0;
    base = ouvrir(URL_W2!);
    await base.sql`truncate ventes_jours_produits, ventes_jours, ventes_commandes, ventes_commandes_lignes, catalogue_variantes, catalogue_produits restart identity cascade`;
    await base.sql`truncate passages, fils, decisions, dossiers, dossiers_fils restart identity cascade`;
    await base.sql`delete from curseurs where cle like 'ventes:%'`;
    const b = boutiqueFactice(boutique.commandes, { maintenant: MAINTENANT, variantes: boutique.variantes });
    await rafraichirCatalogue({ db: base.db, config: b.config, jeton: 'j', maintenant: MAINTENANT, journal: () => {} });
    const couts = await lireCoutsVariantes(base.db);
    for (const jour of joursDe(PREMIER_JOUR_FACTICE, '2026-11-14')) {
      const { debut, fin } = bornesDuJour(jour);
      const lu = await commandesDuJour(b.config, 'j', debut, fin, { pagesMax: 50, continuer: () => true });
      await ecrireJour(base.db, jour, agregerJour(lu.commandes, hacheurDeLEnvironnement(), couts), new Date(Math.min(Date.parse(`${jour}T23:30:00Z`) + 100 * 86_400_000, MAINTENANT.getTime())), { detail: true });
    }
    await avancerMaj(base.db, new Date('2026-11-15T14:00:00Z'));
  });
  after(async () => { await base?.fermer(); });

  it('tableau : unités d\'octobre égales aux sommes des commandes factices ; verdict d\'un trimestre égal au calcul sur les sommes à part', async () => {
    const b = await chargerBase(base.db, { periode: 'mois', ancre: '2026-10-05' }, MAINTENANT);
    assert.ok(b.etat === 'ok');
    if (b.etat !== 'ok') return;
    const p = await chargerProduits(base.db, b, { verdicts: true });
    assert.ok(p.etat === 'ok');
    if (p.etat !== 'ok') return;
    const oct = unites('2026-10-01', '2026-10-31');
    for (const [cle, n] of oct) assert.equal(p.valeur.lignes.find((l) => l.cle === cle)?.unites, n, cle);
    assert.equal(p.valeur.verdicts, 'calcules');
    // Trimestre T3 2026 contre T2 2026 ; N−1 : T3 et T2 2025 ; N−2 : T3 et T2 2024 hors historique (ouverture le 22 octobre 2024).
    const t = await chargerBase(base.db, { periode: 'trimestre', ancre: '2026-08-05' }, MAINTENANT);
    assert.ok(t.etat === 'ok');
    if (t.etat !== 'ok') return;
    const pt = await chargerProduits(base.db, t, { verdicts: true });
    assert.ok(pt.etat === 'ok');
    if (pt.etat !== 'ok') return;
    const [c, r, c1, r1] = [unites('2026-07-01', '2026-09-30'), unites('2026-04-01', '2026-06-30'), unites('2025-07-01', '2025-09-30'), unites('2025-04-01', '2025-06-30')];
    let verifies = 0;
    for (const l of pt.valeur.lignes) {
      const attendu = verdictProduit({
        produit: { courante: c.get(l.cle) ?? 0, reference: r.get(l.cle) ?? 0, n1Courante: c1.get(l.cle) ?? 0, n1Reference: r1.get(l.cle) ?? 0, n2Courante: null, n2Reference: null },
        boutique: { courante: somme(c), reference: somme(r), n1Courante: somme(c1), n1Reference: somme(r1), n2Courante: null, n2Reference: null },
      });
      assert.deepEqual(l.verdict, attendu, l.cle);
      if (attendu !== null) verifies++;
    }
    assert.ok(verifies >= 3, `au moins trois verdicts réels (${verifies})`);
    // 30 jours : pas de verdict, colonne absente.
    const d = await chargerBase(base.db, {}, MAINTENANT);
    const pd = d.etat === 'ok' ? await chargerProduits(base.db, d, { verdicts: true }) : null;
    assert.ok(pd?.etat === 'ok' && pd.valeur.verdicts === 'non_applicable' && pd.valeur.lignes.every((l) => l.verdict === null));
  });

  it('fiche : produit connu, acheteuses égales au compte à part ; produit archivé sans vente sur la période connu ; clé inconnue ou trop longue : null', async () => {
    const b = await chargerBase(base.db, { periode: 'mois', ancre: '2026-10-05' }, MAINTENANT);
    assert.ok(b.etat === 'ok');
    if (b.etat !== 'ok') return;
    const f = await chargerFiche(base.db, b, 'p:5');
    assert.ok(f.etat === 'ok' && f.valeur !== null);
    if (f.etat !== 'ok' || f.valeur === null) return;
    const acheteuses = new Set(valides.filter((c) => jourDe(c) <= D && c.client !== null && c.client !== undefined && (c.lignes ?? []).some((l) => l.produit === 5 && l.restante > 0)).map((c) => c.client));
    assert.equal(f.valeur.fiche.reachat.acheteuses, acheteuses.size);
    assert.equal(f.valeur.fiche.ligne.unites, unites('2026-10-01', '2026-10-31').get('p:5'));
    assert.deepEqual(f.valeur.detail, { etat: 'complet' });
    const premierMois = valides.filter((c) => (c.lignes ?? []).some((l) => l.produit === 5 && l.restante > 0)).map((c) => jourDe(c).slice(0, 7)).sort()[0];
    assert.equal(f.valeur.fiche.serie[0]!.mois, premierMois);
    assert.equal(f.valeur.fiche.serie.find((m) => m.mois === '2025-10')?.unites, unites('2025-10-01', '2025-10-31').get('p:5'));
    assert.equal(f.valeur.produitId, 5);
    // Produit 13 : archivé ; sur une période d'un jour sans vente, il reste connu (historique), avec 0 unité.
    const jourSans = joursDe('2026-11-01', '2026-11-14').find((j) => !unites(j, j).has('p:13'))!;
    const b1 = await chargerBase(base.db, { periode: 'perso', du: jourSans, au: jourSans }, MAINTENANT);
    assert.ok(b1.etat === 'ok');
    if (b1.etat !== 'ok') return;
    const f13 = await chargerFiche(base.db, b1, 'p:13');
    assert.ok(f13.etat === 'ok' && f13.valeur !== null && f13.valeur.fiche.ligne.unites === 0 && f13.valeur.fiche.statut === 'ARCHIVED');
    for (const cle of ['p:999999', 'x'.repeat(121), '']) {
      const r = await chargerFiche(base.db, b, cle);
      assert.deepEqual(r, { etat: 'ok', valeur: null }, cle);
    }
  });

  it('SAV lié : demandes rattachées par le numéro de commande ; sans détail, l\'état « absent », jamais 0 (W-M4)', async () => {
    const oct = valides.filter((c) => { const j = jourDe(c); return j >= '2026-10-01' && j <= '2026-10-31'; });
    const choisies = [oct[3]!, oct[9]!, oct[20]!];
    const [p] = await base.db.insert(s.passages).values({ statut: 'reussi', mode: 'brouillon', debut: MAINTENANT, fin: MAINTENANT, comptes: {} }).returning();
    for (let i = 0; i < 4; i++) {
      const filId = `fil-w2-${i}`;
      const ouvert = new Date(`2026-10-${String(10 + i).padStart(2, '0')}T09:00:00Z`);
      await base.db.insert(s.fils).values({ id: filId, etat: 'AUTO' });
      const [d] = await base.db.insert(s.dossiers).values({ etat: 'AUTO', commande: i < 3 ? choisies[i]!.nom! : null, ouvertLe: ouvert, majLe: ouvert }).returning();
      await base.db.insert(s.dossiersFils).values({ dossierId: d!.id, filId });
      await base.db.insert(s.decisions).values({ passageId: p!.id, filId, messageGmail: `m-w2-${i}`, versionRouteur: 'v-test', route: 'aucune_action', routeAujourdhui: 'aucune_action', codeMessage: null, actions: [], motif: 'suivi_reconnu', regle: 'test', urgente: false, intentionA: null, dossierId: d!.id, decideLe: new Date(ouvert.getTime() + 60_000) });
    }
    const b = await chargerBase(base.db, { periode: 'mois', ancre: '2026-10-05' }, MAINTENANT);
    assert.ok(b.etat === 'ok');
    if (b.etat !== 'ok') return;
    const sav = await chargerSavProduits(base.db, b);
    assert.ok(sav.etat === 'ok');
    if (sav.etat !== 'ok') return;
    assert.deepEqual([sav.rattachees, sav.sansRattachement], [3, 1]);
    const attendu = new Map<string, number>();
    for (const c of choisies) for (const cle of new Set((c.lignes ?? []).filter((l) => l.restante > 0).map((l) => `p:${l.produit}`))) attendu.set(cle, (attendu.get(cle) ?? 0) + 1);
    assert.deepEqual([...sav.parProduit.entries()].sort(), [...attendu.entries()].sort());
    const pr = await chargerProduits(base.db, b, { sav: true });
    assert.ok(pr.etat === 'ok' && pr.valeur.lignes.every((l) => l.demandesSav === (attendu.get(l.cle) ?? 0)));
    const cle = [...attendu.keys()][0]!;
    const f = await chargerFiche(base.db, b, cle);
    assert.ok(f.etat === 'ok' && f.valeur !== null && f.valeur.fiche.sav?.demandes === attendu.get(cle) && f.valeur.fiche.sav?.rattachees === 3);

    // Détail coupé (état d'une production à VENTES_DETAIL absente) : ni 0 demande liée, ni 0 acheteuse.
    await base.sql`update ventes_jours set detail_le = null`;
    await base.sql`delete from ventes_commandes`;
    const b2 = await chargerBase(base.db, { periode: 'mois', ancre: '2026-10-05' }, MAINTENANT);
    assert.ok(b2.etat === 'ok');
    if (b2.etat !== 'ok') return;
    assert.deepEqual(await chargerSavProduits(base.db, b2), { etat: 'detail_absent' });
    const pr2 = await chargerProduits(base.db, b2, { sav: true });
    assert.ok(pr2.etat === 'ok' && pr2.valeur.lignes.length > 30 && pr2.valeur.lignes.every((l) => l.demandesSav === null && l.savPour100Unites === null));
    const f2 = await chargerFiche(base.db, b2, cle);
    assert.ok(f2.etat === 'ok' && f2.valeur !== null);
    if (f2.etat !== 'ok' || f2.valeur === null) return;
    assert.deepEqual(f2.valeur.detail, { etat: 'absent' });
    assert.equal(f2.valeur.fiche.sav, null);
    assert.equal(f2.valeur.fiche.ligne.unites, unites('2026-10-01', '2026-10-31').get(cle), 'les unités restent lues par jour et par produit');
    const c2 = await chargerClientele(base.db, b2);
    assert.deepEqual(c2, { etat: 'ok', valeur: { detail: false } });
  });
});

describe('W2 : clientèle, nouvelles contre récurrentes sur la fausse boutique', { skip: URL_W2 ? false : 'W_CONTRATS_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  const boutique = boutique26Mois(13, MAINTENANT, { diviseur: 4 });
  before(async () => {
    process.env.SAV_CLE_HACHAGE = 'cle-de-test-synthetique-contrats-w2-0123456789';
    base = ouvrir(URL_W2!);
    await base.sql`truncate ventes_jours_produits, ventes_jours, ventes_commandes, ventes_commandes_lignes, catalogue_variantes, catalogue_produits restart identity cascade`;
    await base.sql`delete from curseurs where cle like 'ventes:%'`;
    const b = boutiqueFactice(boutique.commandes, { maintenant: MAINTENANT, variantes: boutique.variantes });
    for (const jour of joursDe(PREMIER_JOUR_FACTICE, '2026-11-14')) {
      const { debut, fin } = bornesDuJour(jour);
      const lu = await commandesDuJour(b.config, 'j', debut, fin, { pagesMax: 50, continuer: () => true });
      await ecrireJour(base.db, jour, agregerJour(lu.commandes, hacheurDeLEnvironnement(), null), MAINTENANT, { detail: true });
    }
    await avancerMaj(base.db, new Date('2026-11-15T14:00:00Z'));
  });
  after(async () => { await base?.fermer(); });

  it('nouvelles + récurrentes + sans compte = commandes de la plage ; nouvelles = premières commandes recalculées à part', async () => {
    const b = await chargerBase(base.db, { periode: 'mois', ancre: '2026-10-05' }, MAINTENANT);
    assert.ok(b.etat === 'ok');
    if (b.etat !== 'ok') return;
    const c = await chargerClientele(base.db, b);
    assert.ok(c.etat === 'ok' && c.valeur.detail && c.valeur.repartition !== undefined);
    if (c.etat !== 'ok' || !c.valeur.detail || c.valeur.repartition === undefined) return;
    const valides = boutique.commandes.filter((x) => !x.annuleeLe).sort((x, y) => Date.parse(x.creeeLe) - Date.parse(y.creeeLe) || x.id - y.id);
    const premiere = new Map<number, number>();
    for (const x of valides) if (typeof x.client === 'number' && !premiere.has(x.client)) premiere.set(x.client, x.id);
    const oct = valides.filter((x) => { const j = jourDeParis(new Date(x.creeeLe)); return j >= '2026-10-01' && j <= '2026-10-31'; });
    const r = c.valeur.repartition;
    assert.equal(r.nouvelles + r.recurrentes + r.sansCompte, oct.length);
    assert.equal(r.nouvelles, oct.filter((x) => typeof x.client === 'number' && premiere.get(x.client) === x.id).length);
    assert.equal(r.sansCompte, oct.filter((x) => x.client === null).length);
    assert.ok(c.valeur.repartitionReference !== undefined && c.valeur.repartitionReference !== null);
  });
});

// ---------- revue W2 : détail lu à partir d'une date (état de la production après validation), jour manquant, réachat assez observé ----------

describe('revue W2 : détail partiel, jour manquant et réachat sur la fausse boutique', { skip: URL_W2 ? false : 'W_CONTRATS_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  const COUPURE = '2026-06-01';
  const boutique = boutique26Mois(14, MAINTENANT, { diviseur: 2 });
  // 25 clientes synthétiques achètent le produit 5 deux fois, à 60 jours d'écart, après la coupure : 25 réachats observés (20 au moins pour un délai).
  for (let i = 0; i < 25; i++) {
    for (const [k, jour] of [[0, '2026-06-10'], [1, '2026-08-09']] as const) {
      const id = 900_001 + i * 2 + k;
      boutique.commandes.push({ id, creeeLe: `${jour}T10:${String(i).padStart(2, '0')}:00Z`, total: '9.90', devise: 'EUR', rembourse: '0.00', remises: '0.00', port: '0.00', taxe: '1.65', taxesIncluses: true, nom: `#${id}`, client: 8_800_001 + i, lignes: [{ titre: 'Gel test 5', quantite: 1, restante: 1, produit: 5, variante: 51, montant: '9.90' }] });
    }
  }
  const valides = boutique.commandes.filter((c) => !c.annuleeLe);
  const jourDe = (c: { creeeLe: string }) => jourDeParis(new Date(c.creeeLe));
  const dans = (de: string, a: string) => valides.filter((c) => { const j = jourDe(c); return j >= de && j <= a && (c.lignes ?? []).some((l) => l.produit !== null && l.restante > 0); });

  before(async () => {
    process.env.SAV_CLE_HACHAGE = 'cle-de-test-synthetique-revue-w2-0123456789';
    reessaisShopify.max = 0;
    base = ouvrir(URL_W2!);
    await base.sql`truncate ventes_jours_produits, ventes_jours, ventes_commandes, ventes_commandes_lignes, catalogue_variantes, catalogue_produits restart identity cascade`;
    await base.sql`truncate passages, fils, decisions, dossiers, dossiers_fils restart identity cascade`;
    await base.sql`delete from curseurs where cle like 'ventes:%'`;
    const b = boutiqueFactice(boutique.commandes, { maintenant: MAINTENANT, variantes: boutique.variantes });
    await rafraichirCatalogue({ db: base.db, config: b.config, jeton: 'j', maintenant: MAINTENANT, journal: () => {} });
    const couts = await lireCoutsVariantes(base.db);
    for (const jour of joursDe(PREMIER_JOUR_FACTICE, '2026-11-14')) {
      const { debut, fin } = bornesDuJour(jour);
      const lu = await commandesDuJour(b.config, 'j', debut, fin, { pagesMax: 50, continuer: () => true });
      await ecrireJour(base.db, jour, agregerJour(lu.commandes, hacheurDeLEnvironnement(), couts), new Date(Math.min(Date.parse(`${jour}T23:30:00Z`) + 100 * 86_400_000, MAINTENANT.getTime())), { detail: true });
    }
    await avancerMaj(base.db, new Date('2026-11-15T14:00:00Z'));
    // Demandes SAV synthétiques : 6 en mars 2026 (avant la coupure), 4 du 20 mai au 10 juin (à cheval), chacune sur une vraie commande factice du jour.
    const [p] = await base.db.insert(s.passages).values({ statut: 'reussi', mode: 'brouillon', debut: MAINTENANT, fin: MAINTENANT, comptes: {} }).returning();
    const choisies = [...dans('2026-03-01', '2026-03-31').slice(0, 6), ...dans('2026-05-20', '2026-05-31').slice(0, 2), ...dans('2026-06-02', '2026-06-09').slice(0, 2)];
    assert.equal(choisies.length, 10);
    for (const [i, c] of choisies.entries()) {
      const filId = `fil-rw2-${i}`;
      const ouvert = new Date(`${jourDe(c)}T18:00:00Z`);
      await base.db.insert(s.fils).values({ id: filId, etat: 'AUTO' });
      const [d] = await base.db.insert(s.dossiers).values({ etat: 'AUTO', commande: c.nom!, ouvertLe: ouvert, majLe: ouvert }).returning();
      await base.db.insert(s.dossiersFils).values({ dossierId: d!.id, filId });
      await base.db.insert(s.decisions).values({ passageId: p!.id, filId, messageGmail: `m-rw2-${i}`, versionRouteur: 'v-test', route: 'aucune_action', routeAujourdhui: 'aucune_action', codeMessage: null, actions: [], motif: 'suivi_reconnu', regle: 'test', urgente: false, intentionA: null, dossierId: d!.id, decideLe: new Date(ouvert.getTime() + 60_000) });
    }
    // Production après validation de Brow.X : le détail n'est lu qu'à partir de la coupure, rien avant (ni commande, ni ligne).
    await base.sql`update ventes_jours set detail_le = null where jour < ${COUPURE}`;
    await base.sql`delete from ventes_commandes where jour < ${COUPURE}`;
  });
  after(async () => { await base?.fermer(); });

  it('période entièrement avant le détail : état « avant le détail » avec la date, aucune demande à 0 (W-M4)', async () => {
    const b = await chargerBase(base.db, { periode: 'mois', ancre: '2026-03-05' }, MAINTENANT);
    assert.ok(b.etat === 'ok' && b.couverture.premierJourDetail === COUPURE);
    if (b.etat !== 'ok') return;
    assert.deepEqual(await chargerSavProduits(base.db, b), { etat: 'avant_detail', depuis: COUPURE });
    const p = await chargerProduits(base.db, b, { sav: true });
    assert.ok(p.etat === 'ok' && p.valeur.lignes.length > 30);
    if (p.etat !== 'ok') return;
    assert.ok(p.valeur.lignes.every((l) => l.demandesSav === null && l.savPour100Unites === null), 'aucun 0 pour une donnée qui manque');
    const t = csvProduits(p.valeur.lignes, false);
    const iSav = t.entetes.findIndex((e) => e.startsWith('Demandes SAV'));
    assert.ok(t.lignes.every((l) => l[iSav] === null && l[iSav + 1] === null), 'export vide sur les deux colonnes SAV');
  });

  it('période à cheval sur le début du détail : nombres gardés, dits minimums (tableau, fiche, export)', async () => {
    const b = await chargerBase(base.db, { periode: 'perso', du: '2026-05-20', au: '2026-06-10' }, MAINTENANT);
    assert.ok(b.etat === 'ok');
    if (b.etat !== 'ok') return;
    const sav = await chargerSavProduits(base.db, b);
    assert.ok(sav.etat === 'ok', JSON.stringify(sav));
    if (sav.etat !== 'ok') return;
    assert.equal(sav.minimumDepuis, COUPURE);
    assert.deepEqual([sav.rattachees, sav.sansRattachement], [2, 2], 'les 2 demandes de mai ne retrouvent pas leur commande');
    const t = csvProduits([], false, true);
    assert.ok(t.entetes.includes('Demandes SAV (au moins)') && t.entetes.includes('Demandes pour 100 unités (au moins)'), t.entetes.join(';'));
    assert.ok(!csvProduits([], false, false).entetes.some((e) => e.includes('au moins')));
    const cle = [...sav.parProduit.keys()][0]!;
    const f = await chargerFiche(base.db, b, cle);
    assert.ok(f.etat === 'ok' && f.valeur !== null && f.valeur.sav.etat === 'ok' && f.valeur.sav.minimumDepuis === COUPURE);
    // Période après la coupure : aucun minimum.
    const b2 = await chargerBase(base.db, { periode: 'mois', ancre: '2026-10-05' }, MAINTENANT);
    const s2 = b2.etat === 'ok' ? await chargerSavProduits(base.db, b2) : null;
    assert.ok(s2?.etat === 'ok' && s2.minimumDepuis === null);
  });

  it('réachat assez observé : délai habituel calculé, lien « Préparer un e-mail » relu par /emails comme le même groupe', async () => {
    const b = await chargerBase(base.db, { periode: 'mois', ancre: '2026-10-05' }, MAINTENANT);
    assert.ok(b.etat === 'ok');
    if (b.etat !== 'ok') return;
    const f = await chargerFiche(base.db, b, 'p:5');
    assert.ok(f.etat === 'ok' && f.valeur !== null);
    if (f.etat !== 'ok' || f.valeur === null) return;
    const r = f.valeur.fiche.reachat;
    assert.ok(r.echantillon >= MIN_ECHANTILLON_DELAI && r.delaiMedianJours !== null, JSON.stringify(r));
    const g = groupeReachatProduit(f.valeur.produitId!, r.delaiMedianJours);
    assert.ok(g !== null);
    const href = hrefEmails(g!);
    assert.match(href, /^\/emails\?groupe=reachat_produit&produit=5&depuis=\d+&jusqua=\d+$/);
    assert.deepEqual(lireGroupe(parametresDe(new URL(href, 'http://x').searchParams)), g);
  });

  it('jour manquant dans la période ou dans sa comparaison : aucun verdict, aucun écart, nombres dits minimums', async () => {
    await base.sql`delete from ventes_jours where jour = '2026-03-10'`;
    for (const ancre of ['2026-03-05', '2026-04-05']) { // mars incomplet ; avril comparé à mars incomplet
      const b = await chargerBase(base.db, { periode: 'mois', ancre }, MAINTENANT);
      assert.ok(b.etat === 'ok');
      if (b.etat !== 'ok') return;
      const p = await chargerProduits(base.db, b, { verdicts: true });
      assert.ok(p.etat === 'ok');
      if (p.etat !== 'ok') return;
      assert.equal(p.valeur.plagesIncompletes, true, ancre);
      assert.equal(p.valeur.verdicts, 'incomplet', ancre);
      assert.ok(p.valeur.lignes.every((l) => l.verdict === null && l.ecartUnitesRelatif === null && l.ecartCaRelatif === null && l.ecartUnites === null), ancre);
    }
    const mai = await chargerBase(base.db, { periode: 'mois', ancre: '2026-05-05' }, MAINTENANT);
    const pm = mai.etat === 'ok' ? await chargerProduits(base.db, mai, { verdicts: true }) : null;
    assert.ok(pm?.etat === 'ok' && pm.valeur.plagesIncompletes === false && pm.valeur.verdicts === 'calcules');
  });
});

describe('revue W2 : gardes de source des pages et des exports (sans base)', () => {
  const lire = (f: string) => readFileSync(new URL(`../app/(app)/business/${f}`, import.meta.url), 'utf8').replace(/\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '');
  it('le tableau des produits passe ses réglages (tri, sens, q, statut) au sélecteur (W-M1)', () => {
    assert.match(lire('produits/page.tsx'), /<Selecteur [^>]*\bextra=\{extra\}/);
  });
  it('chaque export vérifie le rôle avant toute lecture de la base, 401 sinon', () => {
    for (const f of ['produits/export/route.ts', 'clientele/export/route.ts', 'ventes/export/route.ts']) {
      const src = lire(f);
      assert.match(src, /import \{ roleCourant \} from '[./]+lib\/role\.ts';/, f);
      const corps = src.slice(src.indexOf('export async function GET'));
      assert.match(corps, /^export async function GET\([^)]*\): Promise<Response> \{\s*const role = await roleCourant\(\);\s*if \(role === null\) return new Response\(null, \{ status: 401 \}\);/, f);
      assert.ok(corps.indexOf('base()') > corps.indexOf('status: 401'), f);
    }
  });
  it('pages W : le repère de navigation s\'annonce « Vous êtes ici » (EnTeteEquipe), jamais l\'ariane d\'EnTete', () => {
    for (const f of ['produits/page.tsx', 'produits/[cle]/page.tsx', 'clientele/page.tsx', 'ventes/page.tsx']) {
      const src = lire(f);
      assert.doesNotMatch(src, /<EnTete\b/, f);
      assert.match(src, /<EnTeteEquipe\b/, f);
    }
  });
  it('taux pour 100 unités écrit à une décimale (tauxPour100), jamais par nombre()', () => {
    for (const f of ['produits/page.tsx', 'produits/[cle]/page.tsx']) {
      const src = lire(f);
      assert.match(src, /tauxPour100\([^)]*(savPour100Unites|pour100Unites)\)/, f);
      assert.doesNotMatch(src, /nombre\([^)]*(savPour100Unites|pour100Unites)/, f);
    }
  });
  it('fiche sur une base vide : l\'état vide dit, pas un 404', () => {
    assert.doesNotMatch(lire('produits/[cle]/page.tsx'), /b\.etat === 'vide'\) notFound\(\)/);
  });
});

// ---------- sous-lot W3 : SAV, réglage des minutes, relances, contrats croisés restants (§K.7, §K.8, §K.9) ----------
import { normaliserNumeroCommande } from '../../store/ventes-calcul.ts';
import { BORNES_FILTRE_PRODUIT, requeteSegment } from '../../connectors/shopify.ts';
import { CLE_MINUTES_SAV, ecrireMinutesParDemande, lireMinutesParDemande } from '../../store/chiffres-reglages.ts';
import { routesOmbre } from '../../store/schema-ombre.ts';
import { numeroNormalise, TRAITEMENTS } from './chiffres-sav.ts';
import type { SortieSav } from './chiffres-sav.ts';
import { lireDemandesSav } from './chiffres-sav-lecture.ts';
import type { DemandeSav, Traitement } from './chiffres-sav-lecture.ts';
import { ficheProduit } from './chiffres-produits.ts';
import { chargerSav, chargerSavMois, cibleMinutes, csvSav, enregistrerMinutesAvec, moisSav } from './chiffres-donnees.ts';
import { PROPOSITIONS_EMAIL, QUI_RELANCER, GROUPES_EMAIL } from './business.ts';
import type { PointMois } from '../components/graphiques/barres-mensuelles.tsx';
import type { BarresHorizontalesProps } from '../components/graphiques/barres-horizontales.tsx';

describe('W3 : contrats croisés et pages sans base', () => {
  it('numeroNormalise (lot S) et normaliserNumeroCommande (lot D) : même sortie sur 20 entrées', () => {
    const table = ['#15400', ' #15400 ', '#123', '#123456789', '#1234567890', '#12', '', ' ', 'EXCH-12', '#EXCH-12', '15400', '# 15400', '#15400a', '\t#4567\n', '#000', '#٣٤٥٦', '#15400#', 'abc', '#99999', '##15400'];
    assert.equal(table.length, 20);
    for (const t of table) assert.equal(numeroNormalise(t), normaliserNumeroCommande(t), JSON.stringify(t));
    assert.equal(numeroNormalise(null), normaliserNumeroCommande(null));
  });

  it('réachat d\'un produit : lireGroupe (lot P) accepte exactement les bornes que requeteSegment (lot D) accepte', () => {
    const [idMin, idMax] = BORNES_FILTRE_PRODUIT.id;
    const [jMin, jMax] = BORNES_FILTRE_PRODUIT.jours;
    const cas: [number, number, number][] = [[idMin, jMax, jMin], [idMax, jMax, jMin], [idMax + 1, 30, 10], [idMin - 1, 30, 10], [5, jMax + 1, 10], [5, 30, jMin - 1], [5, 10, 30], [5, 30, 30]];
    for (const [id, depuis, jusqua] of cas) {
      const g = lireGroupe({ groupe: 'reachat_produit', produit: String(id), depuis: String(depuis), jusqua: String(jusqua) });
      let accepte = true;
      try { requeteSegment('acheteurs', { produit: { id, depuisJours: depuis, jusquaJours: jusqua } }); } catch { accepte = false; }
      assert.equal(g !== null, accepte, `${id} ${depuis} ${jusqua}`);
    }
  });

  it('QUI_RELANCER : les sept groupes des propositions, À relancer en tête, tous dans la liste fermée de /emails', () => {
    const groupes = PROPOSITIONS_EMAIL.flatMap((p) => (p.type === 'groupe' ? [p.groupe] : []));
    assert.deepEqual(QUI_RELANCER.map((g) => g.cle), groupes.map((g) => g.cle));
    assert.equal(QUI_RELANCER.length, 7);
    assert.equal(QUI_RELANCER[0]!.cle, 'a_risque');
    for (const g of QUI_RELANCER) assert.ok(GROUPES_EMAIL.includes(g), g.cle);
  });

  it('mois du SAV : avant la première demande, aucun compte (jamais 0) ; mois d\'ouverture et mois en cours partiels', () => {
    const d = (jour: string) => ({ jour });
    const m = moisSav([d('2026-09-20'), d('2026-10-01'), d('2026-10-31'), d('2026-11-14'), d('2026-11-15')], { premierJour: '2026-09-20', dernierJour: '2026-11-15', demandes: 5 }, '2026-11-14', 4);
    assert.deepEqual(m, [
      { mois: '2026-08', demandes: null, partiel: false },
      { mois: '2026-09', demandes: 1, partiel: true },
      { mois: '2026-10', demandes: 2, partiel: false },
      { mois: '2026-11', demandes: 1, partiel: true },
    ]);
    assert.ok(moisSav([], { premierJour: null, dernierJour: null, demandes: 0 }, '2026-11-14', 3).every((x) => x.demandes === null));
    // Contrat G : un mois du SAV entre dans un PointMois des barres mensuelles.
    const p: PointMois[] = m.map((x) => ({ cle: x.mois, valeur: x.demandes, reference: null, partiel: x.partiel }));
    assert.equal(p.length, 4);
  });

  it('réglage des minutes : sans session, aucune écriture ; refus expliqué sans écriture ; même valeur : inchangé', async () => {
    const ecrits: string[] = [];
    const d = (adresse: string | null) => ({
      adresse: async () => adresse,
      ecrire: async (_a: string, v: string) => { ecrits.push(v); if (!/^[1-9][0-9]?$/.test(v) || Number(v) > 60) throw new Error('minutes_invalides'); return { avant: 4, apres: Number(v) }; },
      journal: () => {},
    });
    assert.deepEqual(await enregistrerMinutesAvec(d(null), '6'), { issue: 'session', minutes: null });
    assert.deepEqual(await enregistrerMinutesAvec(d(''), '6'), { issue: 'session', minutes: null });
    assert.deepEqual(ecrits, [], 'sans session (W-M3 du réglage) : rien n\'est écrit');
    for (const v of ['0', '61', '4.5', '007', '', 'abc']) assert.equal((await enregistrerMinutesAvec(d('equipe@exemple.test'), v)).issue, 'refuse', v);
    assert.deepEqual(await enregistrerMinutesAvec(d('equipe@exemple.test'), '6'), { issue: 'enregistre', minutes: 6 });
    assert.deepEqual(await enregistrerMinutesAvec(d('equipe@exemple.test'), '4'), { issue: 'inchange', minutes: 4 });
  });

  it('retour après le réglage : toujours /business/sav, la période gardée, jamais une adresse venue du formulaire', () => {
    const champs = (o: Record<string, string>) => (k: string) => o[k] ?? null;
    assert.equal(cibleMinutes(champs({ periode: 'mois', ancre: '2026-10-05', contre: 'an' }), 'enregistre'), '/business/sav?periode=mois&ancre=2026-10-05&contre=an&reglage=enregistre#temps');
    assert.equal(cibleMinutes(champs({}), 'refuse'), '/business/sav?reglage=refuse#temps');
    // Clés hors liste, valeurs hors forme, adresse externe : ignorées.
    const c = cibleMinutes(champs({ retour: 'https://exemple.test/x', periode: '//exemple.test', chemin: '/clients', mesure: 'ventes"><' }), 'refuse');
    assert.equal(c, '/business/sav?reglage=refuse#temps');
    assert.ok(new URL(c, 'http://application.test').host === 'application.test');
  });

  it('gardes de source W3 : export SAV avec le rôle avant la base ; pages SAV et relances en EnTeteEquipe ; action des minutes avec la vraie session', () => {
    const lire = (f: string) => readFileSync(new URL(`../app/(app)/business/${f}`, import.meta.url), 'utf8').replace(/\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '');
    const src = lire('sav/export/route.ts');
    const corps = src.slice(src.indexOf('export async function GET'));
    assert.match(corps, /^export async function GET\([^)]*\): Promise<Response> \{\s*const role = await roleCourant\(\);\s*if \(role === null\) return new Response\(null, \{ status: 401 \}\);/);
    assert.ok(corps.indexOf('base()') > corps.indexOf('status: 401'));
    for (const f of ['sav/page.tsx', 'relances/page.tsx']) { assert.doesNotMatch(lire(f), /<EnTete\b/, f); assert.match(lire(f), /<EnTeteEquipe\b/, f); }
    const action = lire('sav/commandes-minutes.ts');
    assert.match(action, /^'use server';/);
    assert.match(action, /adresseAutorisee\(\(await auth\(\)\)\?\.user\?\.email, autorisee, process\.env\.ADRESSES_ADMIN\)/);
    assert.match(action, /redirect\(cibleMinutes\(/);
    assert.doesNotMatch(action, /redirect\([^)]*champ\(f, 'retour'\)/);
  });
});

// Demandes SAV synthétiques à solution connue (aucune donnée de cliente) : un type de traitement par jour, en boucle, d'août à mi-novembre 2026.
type Genre = 'seul' | 'spe' | 'aurait' | 'ticket' | 'equipe' | 'sans';
const GENRES: readonly Genre[] = ['seul', 'spe', 'aurait', 'ticket', 'equipe', 'sans'];
const TRAITEMENT_DU_GENRE: Record<Genre, Traitement> = { seul: 'traite_seul', spe: 'service_puis_equipe', aurait: 'aurait_traite_seul', ticket: 'ticket_seul', equipe: 'equipe', sans: 'sans_reponse' };
const SUJET_DU_GENRE: Record<Genre, string> = { seul: 'suivi_colis', spe: 'suivi_colis', aurait: 'facture', ticket: 'livre_non_recu', equipe: 'retractation', sans: 'produit_defectueux' };
interface DemandeEssai { jour: string; genre: Genre; ouvert: Date; reponseMin: number | null; commande: string | null }
function demandesEssai(numeros: readonly string[]): DemandeEssai[] {
  const r: DemandeEssai[] = [];
  let i = 0;
  for (const jour of joursDe('2026-08-01', '2026-11-14')) {
    const genre = GENRES[i % GENRES.length]!;
    const ouvert = new Date(`${jour}T08:30:00Z`);
    const reponseMin = genre === 'seul' || genre === 'spe' ? 5 + (i % 11) : genre === 'equipe' ? 60 + 7 * (i % 13) : null;
    r.push({ jour, genre, ouvert, reponseMin, commande: i % 4 === 3 ? null : numeros[i % numeros.length] ?? null });
    i += 1;
  }
  return r;
}
async function insererDemandesEssai(base: Base, essais: readonly DemandeEssai[]): Promise<void> {
  const db = base.db;
  const plus = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);
  const [p] = await db.insert(s.passages).values({ statut: 'reussi', mode: 'brouillon', debut: MAINTENANT, fin: MAINTENANT, comptes: {} }).returning();
  let n = 0;
  for (const e of essais) {
    n += 1;
    const filId = `fil-w3-${n}`;
    await db.insert(s.fils).values({ id: filId, etat: 'AUTO' });
    const flux = e.genre === 'seul' || e.genre === 'spe' ? 'flux_1' : null;
    const [d] = await db.insert(s.dossiers).values({ etat: 'AUTO', flux, commande: e.commande, ouvertLe: e.ouvert, majLe: plus(e.ouvert, 5) }).returning();
    await db.insert(s.dossiersFils).values({ dossierId: d!.id, filId });
    const ombre = e.genre === 'aurait';
    const [dec] = await db.insert(s.decisions).values({
      passageId: p!.id, filId, messageGmail: `m-w3-${n}`, versionRouteur: 'v-test', route: flux ? 'flux_1_A2' : ombre ? 'exception' : 'aucune_action', routeAujourdhui: flux ? 'flux_1_A2' : ombre ? 'exception' : 'aucune_action',
      codeMessage: null, actions: [], motif: e.genre === 'ticket' ? 'colis_immobile_reclamation' : ombre ? 'fil_humain' : flux ? 'suivi_reconnu' : 'formulaire_non_conforme', regle: '§test', urgente: false,
      intentionA: flux ? null : SUJET_DU_GENRE[e.genre], dossierId: d!.id, decideLe: plus(e.ouvert, 1),
    }).returning();
    if (flux) await db.insert(s.envois).values({ passageId: p!.id, decisionId: dec!.id, filId, messageGmail: `m-w3-${n}`, codeMessage: 'T1' as never, modele: 'm.md', messageId: `<w3-${n}@example.test>`, statut: 'envoye', dossierId: d!.id, creeLe: plus(e.ouvert, 2), envoyeLe: plus(e.ouvert, e.reponseMin!) });
    if (e.genre === 'spe' || e.genre === 'equipe') {
      const apres = e.genre === 'spe' ? 180 : e.reponseMin!;
      await db.insert(s.envoisManuels).values({ filId, dossierId: d!.id, auteur: 'equipe@example.test', messageGmail: `m-w3-${n}`, demandeurHache: 'h', empreinte: 'e', messageId: `<w3-${n}-m@example.test>`, statut: 'envoye', creeLe: plus(e.ouvert, apres - 1), envoyeLe: plus(e.ouvert, apres) });
    }
    if (ombre) {
      await db.insert(routesOmbre).values({ decisionId: dec!.id, filId, messageGmail: `m-w3-${n}`, memeMessage: true, versionDecision: 'v-test', versionOmbre: 'v-ombre', passageId: p!.id, route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: 'T3', motif: 'suivi_reconnu', regle: '§test', sansClassifieur: true, source: 'chaine' });
    } else {
      // Chaque décision a sa ligne d'ombre (production depuis le 2026-11-15) : sans elle, « aurait traité seul » n'est pas mesuré.
      await db.insert(routesOmbre).values({ decisionId: dec!.id, filId, messageGmail: `m-w3-${n}`, memeMessage: true, versionDecision: 'v-test', versionOmbre: 'v-ombre', passageId: p!.id, route: 'exception', routeAujourdhui: 'exception', codeMessage: null, motif: 'fil_humain', regle: '§test', sansClassifieur: true, source: 'chaine' });
    }
    if (e.genre === 'ticket') await db.insert(s.tickets).values({ passageId: p!.id, decisionId: dec!.id, commande: `#9${String(n).padStart(5, '0')}`, codeAction: 'F1', statut: 'cree', dossierId: d!.id });
  }
}

describe('W3 : page SAV et réglage des minutes sur la fausse boutique', { skip: URL_W2 ? false : 'W_CONTRATS_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  const boutique = boutique26Mois(13, MAINTENANT, { diviseur: 4 });
  let essais: DemandeEssai[] = [];
  const attendus = (de: string, a: string) => {
    const dans = essais.filter((e) => e.jour >= de && e.jour <= a);
    const par = Object.fromEntries(TRAITEMENTS.map((t) => [t, 0])) as Record<Traitement, number>;
    for (const e of dans) par[TRAITEMENT_DU_GENRE[e.genre]] += 1;
    return { demandes: dans.length, par };
  };

  before(async () => {
    process.env.SAV_CLE_HACHAGE = 'cle-de-test-synthetique-contrats-w3-0123456789';
    reessaisShopify.max = 0;
    base = ouvrir(URL_W2!);
    await base.sql`truncate ventes_jours_produits, ventes_jours, ventes_commandes, ventes_commandes_lignes, catalogue_variantes, catalogue_produits restart identity cascade`;
    await base.sql`truncate passages, fils, decisions, envois, envois_manuels, tickets, dossiers, dossiers_fils, journal_reglages, routes_ombre, parametres restart identity cascade`;
    await base.sql`delete from curseurs where cle like 'ventes:%'`;
    const b = boutiqueFactice(boutique.commandes, { maintenant: MAINTENANT, variantes: boutique.variantes });
    await rafraichirCatalogue({ db: base.db, config: b.config, jeton: 'j', maintenant: MAINTENANT, journal: () => {} });
    const couts = await lireCoutsVariantes(base.db);
    for (const jour of joursDe(PREMIER_JOUR_FACTICE, '2026-11-14')) {
      const { debut, fin } = bornesDuJour(jour);
      const lu = await commandesDuJour(b.config, 'j', debut, fin, { pagesMax: 50, continuer: () => true });
      await ecrireJour(base.db, jour, agregerJour(lu.commandes, hacheurDeLEnvironnement(), couts), new Date(Math.min(Date.parse(`${jour}T23:30:00Z`) + 100 * 86_400_000, MAINTENANT.getTime())), { detail: true });
    }
    await avancerMaj(base.db, new Date('2026-11-15T14:00:00Z'));
    const numeros = boutique.commandes.filter((c) => !c.annuleeLe && jourDeParis(new Date(c.creeeLe)) >= '2026-07-01').map((c) => c.nom!).filter((x) => x !== null);
    essais = demandesEssai(numeros);
    await insererDemandesEssai(base, essais);
  });
  after(async () => { await base?.fermer(); });

  it('octobre contre septembre : comptes par traitement égaux à la solution connue, jamais additionnés ; délais, temps, taux', async () => {
    const b = await chargerBase(base.db, { periode: 'mois', ancre: '2026-10-05' }, MAINTENANT);
    assert.ok(b.etat === 'ok');
    if (b.etat !== 'ok') return;
    const l = await chargerSav(base.db, b);
    assert.ok(l.etat === 'ok');
    if (l.etat !== 'ok') return;
    const sav = l.valeur satisfies SortieSav;
    const oct = attendus('2026-10-01', '2026-10-31');
    const sep = attendus('2026-09-01', '2026-09-30');
    assert.equal(sav.etat, 'ok');
    assert.equal(sav.courante.demandes, oct.demandes);
    assert.deepEqual(sav.courante.parTraitement, oct.par);
    assert.deepEqual(sav.reference?.parTraitement, sep.par);
    assert.equal(sav.ecart, oct.demandes - sep.demandes);
    assert.equal(sav.temps.heuresPotentielles, (oct.par.aurait_traite_seul * 4) / 60, 'aurait traité seul : 4 minutes par demande, à part');
    assert.equal(sav.temps.heures, (oct.par.traite_seul * 4) / 60, 'traitée seule seulement, jamais additionnée à « aurait »');
    // première réponse : service (seul, spe) et équipe par l'application, à la minute près
    const delais = essais.filter((e) => e.jour >= '2026-10-01' && e.jour <= '2026-10-31' && e.reponseMin !== null).map((e) => e.reponseMin!).sort((x, y) => x - y);
    const m = delais.length >> 1;
    assert.equal(sav.premiereReponse.n, delais.length);
    assert.equal(sav.premiereReponse.medianeMinutes, delais.length % 2 ? delais[m] : (delais[m - 1]! + delais[m]!) / 2);
    assert.equal(sav.tauxParCommande.courante, oct.demandes / b.courante.commandes!);
    assert.deepEqual(sav.motifs.map((x) => x.sujet).sort(), [...new Set(Object.values(SUJET_DU_GENRE))].sort());
    // Contrat croisé : la sortie `rattachement` du lot S entre dans `savRattache` de ficheProduit (lot P).
    type SavP = NonNullable<Parameters<typeof ficheProduit>[0]['savRattache']>;
    const r = (await lireDemandesSav(base.db, '2026-10-01', '2026-10-31', MAINTENANT)) satisfies DemandeSav[];
    assert.equal(r.length, oct.demandes);
    const sp = await chargerSavProduits(base.db, b);
    assert.ok(sp.etat === 'ok');
    if (sp.etat !== 'ok') return;
    const pourFiche: Pick<SavP, 'rattachees' | 'sansRattachement'> = sp;
    assert.equal(pourFiche.rattachees + pourFiche.sansRattachement, oct.demandes);
    assert.equal(pourFiche.sansRattachement, essais.filter((e) => e.jour >= '2026-10-01' && e.jour <= '2026-10-31' && e.commande === null).length);
    const barres: BarresHorizontalesProps['lignes'] = [...sp.parProduit.entries()].map(([cle, n]) => ({ cle, libelle: cle, valeur: n }));
    assert.ok(barres.length > 0);
    // Export : comptes seulement, aucun numéro de commande.
    const csv = versCsv(csvSav(sav, (k) => k ?? 'Autre').entetes, csvSav(sav, (k) => k ?? 'Autre').lignes);
    assert.doesNotMatch(csv, /#\d{3,9}/);
    assert.match(csv.split('\r\n')[1]!, new RegExp(`^Demandes;${oct.demandes};${sep.demandes}$`));
  });

  it('mois du SAV : douze mois jusqu\'à D, comptés à part, août partiel (ouverture), novembre en cours', async () => {
    const b = await chargerBase(base.db, {}, MAINTENANT);
    assert.ok(b.etat === 'ok');
    if (b.etat !== 'ok') return;
    const l = await chargerSavMois(base.db, b);
    assert.ok(l.etat === 'ok');
    if (l.etat !== 'ok') return;
    assert.equal(l.valeur.length, 12);
    const parMois = (m: string) => essais.filter((e) => e.jour.startsWith(m) && e.jour <= b.dernierJour).length;
    for (const x of l.valeur) assert.equal(x.demandes, x.mois < '2026-08' ? null : parMois(x.mois), x.mois);
    assert.deepEqual(l.valeur.filter((x) => x.partiel).map((x) => x.mois), ['2026-11']);
  });

  it('réglage des minutes par le vrai magasin : écrit puis relu en base, une ligne de journal ; refus et même valeur sans ligne', async () => {
    const d = { adresse: async () => 'equipe@exemple.test', ecrire: (auteur: string, valeur: string) => ecrireMinutesParDemande(base.db, { auteur, valeur }), journal: () => {} };
    assert.deepEqual(await enregistrerMinutesAvec(d, '6'), { issue: 'enregistre', minutes: 6 });
    assert.equal(await lireMinutesParDemande(base.db), 6);
    for (const v of ['0', '61', '4.5']) assert.equal((await enregistrerMinutesAvec(d, v)).issue, 'refuse');
    assert.equal((await enregistrerMinutesAvec(d, '6')).issue, 'inchange');
    assert.equal((await enregistrerMinutesAvec({ ...d, adresse: async () => null }, '9')).issue, 'session');
    const j = await base.sql`select auteur, avant, apres from journal_reglages where cle = ${CLE_MINUTES_SAV}`;
    assert.deepEqual(j.map((x) => [x.auteur, x.avant, x.apres]), [['equipe@exemple.test', null, '6']]);
    const b = await chargerBase(base.db, { periode: 'mois', ancre: '2026-10-05' }, MAINTENANT);
    assert.ok(b.etat === 'ok');
    if (b.etat !== 'ok') return;
    const l = await chargerSav(base.db, b);
    assert.ok(l.etat === 'ok' && l.valeur.temps.minutesParDemande === 6 && l.valeur.temps.heuresPotentielles === (attendus('2026-10-01', '2026-10-31').par.aurait_traite_seul * 6) / 60);
  });

  it('période avant la première demande : état « absent », l\'export n\'a rien à donner (jamais une ligne de zéros)', async () => {
    const b = await chargerBase(base.db, { periode: 'mois', ancre: '2026-03-05' }, MAINTENANT);
    assert.ok(b.etat === 'ok');
    if (b.etat !== 'ok') return;
    const l = await chargerSav(base.db, b);
    assert.ok(l.etat === 'ok' && l.valeur.etat === 'absent');
    assert.equal(l.etat === 'ok' ? l.valeur.partTraiteSeul : 'x', null);
  });

  it('août (ouverture) contre juillet sans demande : la colonne comparée du CSV reste vide, jamais 0 (W-M4)', async () => {
    const b = await chargerBase(base.db, { periode: 'mois', ancre: '2026-08-05' }, MAINTENANT);
    assert.ok(b.etat === 'ok');
    if (b.etat !== 'ok') return;
    const l = await chargerSav(base.db, b);
    assert.ok(l.etat === 'ok' && l.valeur.etat === 'ok');
    if (l.etat !== 'ok') return;
    const { entetes, lignes } = csvSav(l.valeur, (k) => k ?? 'Autre');
    const csv = versCsv(entetes, lignes).split('\r\n');
    assert.equal(csv[1], `Demandes;${attendus('2026-08-01', '2026-08-31').demandes};`);
    for (const ligne of csv.slice(1, 8)) assert.doesNotMatch(ligne, /;0$/, `référence inconnue écrite 0 : ${ligne}`);
  });
});

// ---------- revue du lot W3 : constats 1, 2, 4, 7 et 8 ----------
import { analyserSav } from './chiffres-sav.ts';
import { adresseAutorisee, extraReachat, groupesAConstater, vueSav } from './chiffres-donnees.ts';
import { evaluerAxes } from './chiffres-axes.ts';
import { phraseEnTeteSav } from './chiffres-textes.ts';
import { roleDe } from '../../store/reglages.ts';

// Demandes du calcul réel du lot S (analyserSav), une par jour, mêmes genres que la fausse boutique : août ouvre la base.
function sortieSav(plage: { de: string; a: string }, reference: { de: string; a: string } | null, mode: 'ouvert' | 'coupe' | 'inconnu' = 'coupe'): SortieSav {
  const demandes: DemandeSav[] = joursDe('2026-08-01', '2026-11-14').map((jour, i) => {
    const genre = GENRES[i % GENRES.length]!;
    const ouvertLe = new Date(`${jour}T08:30:00Z`);
    const reponse = genre === 'seul' || genre === 'spe' ? new Date(ouvertLe.getTime() + (5 + (i % 11)) * 60_000) : null;
    return { id: i + 1, jour, ouvertLe, sujet: SUJET_DU_GENRE[genre], traitement: TRAITEMENT_DU_GENRE[genre], premiereReponseLe: reponse, premiereReponseSource: reponse ? 'service' : null, derniereReponseLe: reponse, commande: null };
  });
  return analyserSav({ demandes, plage, reference, couverture: { premierJour: '2026-08-01', dernierJour: '2026-11-14', demandes: demandes.length }, commandes: { courante: 300, reference: 280 }, minutesParDemande: 4, maintenant: MAINTENANT, mode });
}

describe('revue W3 : ce que la page SAV montre est vrai sur la période', () => {
  it('constat 1 : envoi coupé aujourd\'hui, octobre avec des réponses du service : ni la phrase « aucune demande » ni la note qui le dit', () => {
    const s = sortieSav({ de: '2026-10-01', a: '2026-10-31' }, { de: '2026-09-01', a: '2026-09-30' });
    assert.ok(s.courante.parTraitement.traite_seul > 0);
    assert.ok(s.notes.includes('envoi_coupe_aucun_traite_seul'), 'le lot S émet la note selon le mode, la vue la filtre');
    const v = vueSav(s);
    assert.equal(v.reponsesService, s.courante.parTraitement.traite_seul + s.courante.parTraitement.service_puis_equipe);
    assert.ok(!v.notes.includes('envoi_coupe_aucun_traite_seul'));
    assert.doesNotMatch(phraseEnTeteSav(s.modeEnvoi, v.reponsesService), /aucune demande/);
    // Sans aucune réponse du service sur la période, la phrase et la note de la spécification restent.
    const vide = vueSav({ ...s, courante: { ...s.courante, parTraitement: { ...s.courante.parTraitement, traite_seul: 0, service_puis_equipe: 0 } } });
    assert.ok(vide.notes.includes('envoi_coupe_aucun_traite_seul'));
    assert.equal(vide.reponsesService, 0);
  });

  it('constat 2 : une période comparée qui commence avant la première demande n\'est jamais montrée comme un total (carte, qui a traité, délai, CSV)', () => {
    const s = sortieSav({ de: '2026-08-20', a: '2026-09-10' }, { de: '2026-07-29', a: '2026-08-19' });
    assert.ok(s.reference !== null && s.reference.demandes === 19, 'le lot S compte la référence partielle (19 demandes du 1er au 19 août)');
    const v = vueSav(s);
    assert.equal(v.reference, null);
    assert.equal(v.premiereReponseReference, null);
    assert.equal(v.partielle, false);
    const t = csvSav(s, (k) => k ?? 'Autre');
    assert.equal(t.entetes[2], 'Période comparée (pas de comparaison)');
    for (const l of t.lignes) assert.equal(l[2], null, `colonne comparée remplie : ${String(l[0])}`);
    // Une référence entière garde ses comptes.
    const ok = vueSav(sortieSav({ de: '2026-10-01', a: '2026-10-31' }, { de: '2026-09-01', a: '2026-09-30' }));
    assert.equal(ok.reference?.demandes, 30);
    assert.ok(ok.premiereReponseReference !== null);
  });

  it('constat 2 : une période choisie à cheval sur l\'ouverture est partielle ; le CSV le dit dans son en-tête', () => {
    const s = sortieSav({ de: '2026-07-25', a: '2026-08-10' }, { de: '2026-07-08', a: '2026-07-24' });
    const v = vueSav(s);
    assert.equal(v.partielle, true);
    assert.equal(v.sansProjection, 'incomplete');
    assert.equal(csvSav(s, (k) => k ?? 'Autre').entetes[1], 'Période choisie (partielle, comptes minimums)');
    const oct = sortieSav({ de: '2026-10-01', a: '2026-10-31' }, { de: '2026-09-01', a: '2026-09-30' });
    assert.equal(vueSav(oct).partielle, false);
    assert.equal(vueSav(oct).sansProjection, null);
    assert.equal(csvSav(oct, (k) => k ?? 'Autre').entetes[1], 'Période choisie');
  });

  it('CSV : « aurait traitée seule » et ses heures disent « non mesuré » sans ombre sur la période, jamais 0', () => {
    const oct = sortieSav({ de: '2026-10-01', a: '2026-10-31' }, { de: '2026-09-01', a: '2026-09-30' });
    const sans = { ...oct, ombreMesuree: false, ombreMesureeReference: false, temps: { ...oct.temps, heuresPotentielles: null } };
    const t = csvSav(sans, (k) => k ?? 'Autre');
    const aurait = t.lignes.find((l) => String(l[0]).startsWith('L\'aurait'));
    assert.deepEqual(aurait?.slice(1), ['non mesuré', 'non mesuré']);
    const heures = t.lignes.find((l) => String(l[0]).startsWith('Heures qui auraient'));
    assert.equal(heures?.[1], 'non mesuré');
    const avec = csvSav({ ...oct, ombreMesuree: true, ombreMesureeReference: true }, (k) => k ?? 'Autre').lignes.find((l) => String(l[0]).startsWith('L\'aurait'));
    assert.equal(typeof avec?.[1], 'number');
  });

  it('constat 5 : raison de l\'absence de projection (période courte, en cours)', () => {
    assert.equal(vueSav(sortieSav({ de: '2026-11-01', a: '2026-11-07' }, { de: '2026-10-25', a: '2026-10-31' })).sansProjection, 'courte');
    assert.equal(vueSav(sortieSav({ de: '2026-11-01', a: '2026-11-15' }, { de: '2026-10-17', a: '2026-10-31' })).sansProjection, 'en_cours');
  });
});

describe('revue W3 : relances, constats et session', () => {
  it('constat 4 : le groupe de réachat se garde dans les liens du sélecteur (W-M1) et la fiche mène à /business/relances', () => {
    const g = lireGroupe({ groupe: 'reachat_produit', produit: '38', depuis: '60', jusqua: '32' });
    assert.ok(g !== null);
    const extra = extraReachat(g!);
    assert.deepEqual(extra, { groupe: 'reachat_produit', produit: '38', depuis: '60', jusqua: '32' });
    const href = hrefChiffres('/business/relances', choix({ periode: 'mois', ancre: '2026-10-05' }), extra, 'groupes');
    const relu = lireGroupe(relire(href));
    assert.equal(relu?.cle, g!.cle);
    assert.deepEqual(relu?.filtres, g!.filtres);
    assert.ok(href.startsWith('/business/relances?'));
    assert.deepEqual(extraReachat(QUI_RELANCER[0]!), {}, 'un groupe sans produit n\'ajoute rien');
  });

  it('constat 7 : « À regarder » ne propose de relancer qu\'un groupe à relancer, et le nomme juste', () => {
    const comptes = QUI_RELANCER.map((g) => ({ g, abonnees: g.cle === 'fideles:actives' ? 5000 : g.cle === 'acheteurs:ralentissent' ? 4000 : 150 }));
    const gardes = groupesAConstater(comptes);
    assert.ok(gardes.length > 0);
    for (const c of gardes) assert.equal(PROPOSITIONS_EMAIL.find((p) => p.type === 'groupe' && p.groupe === c.g)?.but, 'relancer', c.g.cle);
    const k = evaluerAxes({ periode: null, produits3Mois: null, groupes: gardes.map((x) => ({ cle: x.g.cle, abonnees: x.abonnees })), concentration: null, clientele: null, ruptures: null });
    const constat = k.find((x) => x.code === 'groupe_a_relancer');
    assert.ok(constat !== undefined);
    const i = constat!.chiffres.indice!;
    assert.notEqual(gardes[i]!.g.cle, 'fideles:actives');
    assert.equal(gardes[i]!.abonnees, constat!.chiffres.abonnees);
  });

  it('constat 8 : la résolution de l\'adresse de l\'action refuse une session absente ou hors liste', () => {
    const admins = 'chef@exemple.test';
    assert.equal(adresseAutorisee(null, () => true, admins), null);
    assert.equal(adresseAutorisee(undefined, () => true, admins), null);
    assert.equal(adresseAutorisee('', () => true, admins), null);
    assert.equal(adresseAutorisee('intrus@ailleurs.test', () => false, admins), null);
    assert.equal(adresseAutorisee('equipe@exemple.test', (a) => a === 'equipe@exemple.test', admins), 'equipe@exemple.test');
    assert.equal(roleDe('equipe@exemple.test', true, admins), 'equipe');
  });
});

describe('revue W3 : sans session, l\'action des minutes n\'écrit rien en base', { skip: URL_W2 ? false : 'W_CONTRATS_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(async () => { base = ouvrir(URL_W2!); await base.sql`truncate journal_reglages restart identity`; await base.sql`delete from parametres where cle = ${CLE_MINUTES_SAV}`; });
  after(async () => { await base?.fermer(); });
  it('session nulle ou hors liste : le vrai magasin n\'est pas appelé, parametres et journal inchangés ; session valide : une écriture', async () => {
    const etat = async () => ({ p: (await base.sql`select valeur from parametres where cle = ${CLE_MINUTES_SAV}`).map((x) => x.valeur), j: Number((await base.sql`select count(*)::int as n from journal_reglages`)[0]!.n) });
    const avant = await etat();
    const dep = (email: string | null | undefined, liste: (a: string | null | undefined) => boolean) => ({
      adresse: async () => adresseAutorisee(email, liste, 'chef@exemple.test'),
      ecrire: (auteur: string, valeur: string) => ecrireMinutesParDemande(base.db, { auteur, valeur }), journal: () => {},
    });
    assert.deepEqual(await enregistrerMinutesAvec(dep(null, () => true), '9'), { issue: 'session', minutes: null });
    assert.deepEqual(await enregistrerMinutesAvec(dep('intrus@ailleurs.test', () => false), '9'), { issue: 'session', minutes: null });
    assert.deepEqual(await etat(), avant);
    assert.deepEqual(await enregistrerMinutesAvec(dep('equipe@exemple.test', () => true), '9'), { issue: 'enregistre', minutes: 9 });
    const apres = await etat();
    assert.equal(apres.j, avant.j + 1);
    assert.equal(await lireMinutesParDemande(base.db), 9);
  });
});

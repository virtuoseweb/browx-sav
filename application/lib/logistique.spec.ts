// Écrans « Stocks » et « Colis revenus » (STOCKS-RETOURS-1202) : fonctions pures (paramètres, filtres, tris, pastilles, états, articles, pagination)
// et mots de l'équipe. Le rendu réel des deux pages sur base : lib/logistique-rendu.spec.ts.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  SEUIL_STOCK_BAS, adresseRetours, adresseRetoursDeCommande, adresseFicheProduit, adresseStocks, articlesDuRetour, compterParEtat, compterRetoursEnCours, correspondRetour, correspondStock, decouper, etatRetour, filtreRetours,
  detailDuRetour, filtreStocks, lectureAncienne, nommerStocks, pastilleStock, retourEnCours, retoursAffiches, stocksAffiches, trierRetours, trierStocks,
} from './logistique.ts';
import type { RetourEcran, StockLu } from './logistique.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';
import { COLIS_REVENUS, ETAT_RETOUR, LECTURE, RETOUR_FICHE, STOCKS } from './vocabulaire-logistique.ts';

const s = (code: string, disponible: number | null, reserve: number | null = 0, codeBarre: string | null = null): StockLu => ({ code, codeBarre, disponible, reserve, lots: [] });
const j = (iso: string) => new Date(`${iso}T10:00:00Z`);
const r = (commande: string, etatCode: number | null, annonce: string, revenu: string | null, lignes: RetourEcran['lignes'] = []): RetourEcran => ({
  commande, etatCode, annonceLe: j(annonce), revenuLe: revenu === null ? null : j(revenu), lignes,
});
const ligne = (revenue: number | null, abimee: number | null) => ({ codeProduit: 'A', quantiteRevenue: revenue, quantiteAbimee: abimee, motifCode: null, motifLibelle: null });

describe('stocks', () => {
  it('pastilles : rupture à 0 ou moins, « Bas » jusqu\'au seuil (5), rien au-dessus, inconnu si illisible', () => {
    assert.equal(SEUIL_STOCK_BAS, 5);
    assert.deepEqual([-3, 0, 1, 5, 6, null].map(pastilleStock), ['rupture', 'rupture', 'bas', 'bas', null, 'inconnu']);
  });
  it('paramètres sur liste fermée : tri inconnu = disponible, ruptures seulement si « oui », page bornée ; adresse sans les valeurs par défaut', () => {
    assert.deepEqual(filtreStocks({}), { recherche: '', ruptures: false, tri: 'disponible', page: 1 });
    assert.deepEqual(filtreStocks({ q: '  LL12 ', ruptures: 'oui', tri: 'reserve', page: '3' }), { recherche: 'LL12', ruptures: true, tri: 'reserve', page: 3 });
    assert.deepEqual(filtreStocks({ tri: 'nom; drop', ruptures: '1', page: '0' }), { recherche: '', ruptures: false, tri: 'disponible', page: 1 });
    assert.equal(adresseStocks(filtreStocks({})), '/stocks');
    assert.equal(adresseStocks(filtreStocks({ q: 'LL 1', ruptures: 'oui', tri: 'code' }), 2), '/stocks?q=LL+1&ruptures=oui&tri=code&page=2');
  });
  it('recherche par code ou code-barres, sans casse, tous les mots', () => {
    const x = s('LL1274980', 4, 0, '3700000000017');
    assert.ok(correspondStock(x, 'll127'));
    assert.ok(correspondStock(x, '37000 4980'));
    assert.ok(!correspondStock(x, 'LL9'));
  });
  it('tri : disponible du plus bas (ruptures d\'abord, inconnu en dernier), réservé du plus haut, code naturel ; égalités par code', () => {
    const l = [s('B10', 3, 1), s('B2', null, 9), s('A', -1, 0), s('C', 3, null), s('B1', 40, 2)];
    assert.deepEqual(trierStocks(l, 'disponible').map((x) => x.code), ['A', 'B10', 'C', 'B1', 'B2']);
    assert.deepEqual(trierStocks(l, 'reserve').map((x) => x.code), ['B2', 'B1', 'B10', 'A', 'C']);
    assert.deepEqual(trierStocks(l, 'code').map((x) => x.code), ['A', 'B1', 'B2', 'B10', 'C']);
  });
  it('« Ruptures seulement » et recherche combinées', () => {
    const l = [s('LL1', 0), s('LL2', 3), s('XX3', -2), s('LL4', null)];
    assert.deepEqual(stocksAffiches(l, filtreStocks({ ruptures: 'oui' })).map((x) => x.code), ['XX3', 'LL1']);
    assert.deepEqual(stocksAffiches(l, filtreStocks({ ruptures: 'oui', q: 'll' })).map((x) => x.code), ['LL1']);
  });
  it('pagination : page bornée à la dernière', () => {
    const l = Array.from({ length: 7 }, (_, i) => i);
    assert.deepEqual(decouper(l, 2, 3), { lignes: [3, 4, 5], page: 2, pages: 3 });
    assert.deepEqual(decouper(l, 9, 3), { lignes: [6], page: 3, pages: 3 });
    assert.deepEqual(decouper([], 1, 3), { lignes: [], page: 1, pages: 1 });
  });
});

describe('noms des produits (NOMS-PRODUITS-SKU-1202)', () => {
  const variantes = [
    { sku: 'LL0000001', produitId: 101, titreProduit: 'Sérum fictif', titreVariante: '30 ml', fiche: true },
    { sku: 'LL0000002', produitId: 102, titreProduit: 'Colle fictive', titreVariante: null, fiche: false },
  ];
  it('relie un code d\'entrepôt à sa variante par la clé commune (majuscules, sans espace) ; code sans variante : produit null, jamais un nom deviné', () => {
    const n = nommerStocks([s('ll 0000001', 3), s('LL0000002', 0), s('LL0000099', 5), s('Sérum fictif', 1)], variantes);
    assert.deepEqual(n.map((x) => x.produit), [{ produitId: 101, titre: 'Sérum fictif', variante: '30 ml', fiche: true }, { produitId: 102, titre: 'Colle fictive', variante: null, fiche: false }, null, null]);
  });
  it('recherche par nom du produit ou de la variante, sans casse ni accent, tous les mots ; un code sans variante reste cherchable par son code', () => {
    const n = nommerStocks([s('LL0000001', 3), s('LL0000002', 0), s('LL0000099', 5)], variantes);
    assert.deepEqual(stocksAffiches(n, filtreStocks({ q: 'serum 30' })).map((x) => x.code), ['LL0000001']);
    assert.deepEqual(stocksAffiches(n, filtreStocks({ q: 'COLLE' })).map((x) => x.code), ['LL0000002']);
    assert.deepEqual(stocksAffiches(n, filtreStocks({ q: 'LL0000099' })).map((x) => x.code), ['LL0000099']);
    assert.deepEqual(stocksAffiches(n, filtreStocks({ q: 'serum colle' })), []);
  });
  it('fiche du produit : clé `p:<id>` encodée, comme celle de « Mes chiffres »', () => {
    assert.equal(adresseFicheProduit(101), '/business/produits/p%3A101');
  });
});

describe('colis revenus', () => {
  it('états en mots d\'équipe : 200 annoncé, 210 en route, 215 livré à l\'entrepôt, 300 remis en stock ; tout autre code : autre, jamais le libellé brut', () => {
    assert.deepEqual([200, 210, 215, 300, 6, null].map(etatRetour), ['annonce', 'en_route', 'livre', 'en_stock', 'autre', 'autre']);
    assert.deepEqual(ETAT_RETOUR, { annonce: 'Retour annoncé', en_route: 'Retour en cours de livraison', livre: 'Retour livré à l’entrepôt', en_stock: 'Remis en stock', autre: 'Autre état' });
  });
  it('tri : date de retour la plus récente d\'abord, puis les retours pas encore revenus, par annonce la plus récente', () => {
    const l = [r('#1', 200, '2026-11-20', null), r('#2', 300, '2026-11-01', '2026-11-10'), r('#3', 200, '2026-11-25', null), r('#4', 215, '2026-11-02', '2026-11-28')];
    assert.deepEqual(trierRetours(l).map((x) => x.commande), ['#4', '#2', '#3', '#1']);
  });
  it('filtre par état (adresse en mots simples) et recherche par n° de commande, avec ou sans « # »', () => {
    const l = [r('#15400', 200, '2026-11-20', null), r('#15401', 300, '2026-11-01', '2026-11-10'), r('#16000', 300, '2026-11-02', '2026-11-12')];
    assert.deepEqual(filtreRetours({ etat: 'en-stock' }), { etat: 'en_stock', recherche: '', page: 1 });
    assert.deepEqual(filtreRetours({ etat: 'en_stock' }).etat, null, 'clé d\'adresse inconnue ignorée');
    assert.deepEqual(retoursAffiches(l, filtreRetours({ etat: 'en-stock' })).map((x) => x.commande), ['#16000', '#15401']);
    assert.deepEqual(retoursAffiches(l, filtreRetours({ q: '#154' })).map((x) => x.commande), ['#15401', '#15400']);
    assert.ok(correspondRetour({ commande: '#15400BIS' }, '15400bis'));
    assert.equal(adresseRetours(filtreRetours({ etat: 'en-stock', q: '154' }), 2), '/colis-revenus?etat=en-stock&q=154&page=2');
    assert.equal(adresseRetours(filtreRetours({})), '/colis-revenus');
  });
  it('articles revenus et abîmés : somme des lignes ; une quantité illisible rend le total inconnu, jamais faux', () => {
    assert.deepEqual(articlesDuRetour([ligne(2, 1), ligne(3, 0)]), { revenus: 5, abimes: 1 });
    assert.deepEqual(articlesDuRetour([ligne(2, null), ligne(1, 0)]), { revenus: 3, abimes: null });
    assert.deepEqual(articlesDuRetour([]), { revenus: null, abimes: null });
    assert.equal(COLIS_REVENUS.articles(5, 1), '5 articles reçus, dont 1 abîmé');
    assert.equal(COLIS_REVENUS.articles(1, 0), '1 article reçu');
    assert.equal(COLIS_REVENUS.articles(4, 2), '4 articles reçus, dont 2 abîmés');
  });
  it('#18708 : trois articles listés par l\'entrepôt, deux comptés ; le troisième est montré, jamais ajouté au total', () => {
    const l = (codeProduit: string, n: number | null) => ({ ...ligne(n, 0), codeProduit });
    const lignes = [l('STEP1', 1), l('STEP2', 1), l('GLUE002', 0)];
    assert.equal(articlesDuRetour(lignes).revenus, 2);
    const revenu = { lignes, etatCode: 300, revenuLe: j('2026-12-24') };
    assert.deepEqual(detailDuRetour(revenu).map((a) => a.sort), ['recu', 'recu', 'pas_compte']);
    assert.deepEqual(detailDuRetour({ lignes: [l('GLUE002', 0), l('X', null)], etatCode: 210, revenuLe: null }).map((a) => a.sort), ['annonce', 'inconnu'], 'pas encore arrivé : rien à vérifier');
  });
  it('compte par état', () => {
    assert.deepEqual(compterParEtat([r('#1', 200, '2026-11-20', null), r('#2', 300, '2026-11-01', '2026-11-10'), r('#3', 9, '2026-11-01', null)]), { annonce: 1, en_route: 0, livre: 0, en_stock: 1, autre: 1 });
  });
  it('lecture ancienne : plus de 40 heures sans lecture réussie ; du vendredi soir au dimanche matin, rien à signaler', () => {
    const t = new Date('2026-12-27T10:00:00Z'); // dimanche 11 h
    assert.equal(lectureAncienne(new Date('2026-12-25T11:00:00Z'), t), true);
    assert.equal(lectureAncienne(new Date('2026-12-25T18:41:00Z'), t), false, 'vendredi 19 h 41, aucune tournée le samedi');
    assert.equal(lectureAncienne(null, t), false);
  });
});

describe('retours sur les fiches (RETOURS-FICHE-1202)', () => {
  it('« en cours » : tout retour pas encore remis en stock (annoncé, livré à l\'entrepôt, autre état) ; remis en stock : non', () => {
    assert.deepEqual([200, 215, 300, 999, null].map((etatCode) => retourEnCours({ etatCode })), [true, true, false, true, true]);
  });
  it('compte des retours en cours sur toutes les commandes d\'une fiche', () => {
    const m = new Map([['#1', [{ etatCode: 200 }, { etatCode: 300 }]], ['#2', [{ etatCode: 215 }]], ['#3', [{ etatCode: 300 }]]]);
    assert.equal(compterRetoursEnCours(m), 2);
    assert.equal(compterRetoursEnCours(new Map()), 0);
    assert.equal(RETOUR_FICHE.enCours(1), '1 retour en cours');
    assert.equal(RETOUR_FICHE.enCours(2), '2 retours en cours');
  });
  it('lien vers « Colis revenus » filtré sur la commande, sans « # » (un « # » deviendrait un fragment) ; la recherche de cet écran la retrouve', () => {
    assert.equal(adresseRetoursDeCommande('#29501'), '/colis-revenus?q=29501');
    assert.equal(adresseRetoursDeCommande('29501'), '/colis-revenus?q=29501');
    assert.ok(correspondRetour({ commande: '#29501' }, '29501'));
    assert.ok(!correspondRetour({ commande: '#29502' }, '29501'));
  });
});

describe('mots de l\'équipe', () => {
  const textes = (o: unknown, chemin: string): [string, string][] => {
    if (typeof o === 'string') return [[chemin, o]];
    if (typeof o === 'function') return [[chemin, String((o as (...a: unknown[]) => unknown)(3, 1))], [`${chemin}(1)`, String((o as (...a: unknown[]) => unknown)(1, 0))]];
    if (o !== null && typeof o === 'object') return Object.entries(o).flatMap(([k, v]) => textes(v, `${chemin}.${k}`));
    return [];
  };
  it('aucun mot interdit, aucun tiret long, dans les deux écrans, leurs états et la date de lecture', () => {
    assert.ok(textes(STOCKS, 'STOCKS').some(([c]) => c === 'STOCKS.nonRelie'));
    const tous = [...textes(STOCKS, 'STOCKS'), ...textes(COLIS_REVENUS, 'COLIS_REVENUS'), ...textes(ETAT_RETOUR, 'ETAT_RETOUR'), ...textes(LECTURE, 'LECTURE'), ...textes(RETOUR_FICHE, 'RETOUR_FICHE')];
    assert.ok(tous.length > 60);
    for (const [chemin, t] of tous) {
      assert.deepEqual(trouverMotsInterdits(t), [], `${chemin} : ${t}`);
      assert.doesNotMatch(t, /[—–]|Futurlog|SKU/, chemin);
    }
  });
});

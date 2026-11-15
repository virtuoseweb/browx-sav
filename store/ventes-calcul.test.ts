// Calcul pur de l'agrégat quotidien des ventes (store/ventes-calcul.ts) : jour de Paris, bornes minuit à minuit, règle de la page actuelle
// (application/lib/business.ts, ventes) reprise à l'identique, clé de produit. Aucune base, aucun réseau.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { agregerJour, bornesDuJour, cleProduit, fusionnerProduitsSupprimes, jourDeParis, jourPlus, joursDe } from './ventes-calcul.ts';
import type { CommandeAgregable } from './ventes-calcul.ts';

const cmd = (o: Partial<CommandeAgregable> & { lignes?: CommandeAgregable['lignes'] } = {}): CommandeAgregable => ({
  creeeLe: '2026-11-10T10:00:00Z', annuleeLe: null, total: { montant: '100.00', devise: 'EUR' }, rembourse: '0.00', lignes: [], ...o,
});

describe('jour de Paris et bornes', () => {
  it('une commande à 23 h 30 UTC (01 h 30 à Paris) tombe le jour de Paris suivant, pas le jour UTC', () => {
    assert.equal(jourDeParis(new Date('2026-11-10T23:30:00Z')), '2026-11-11');
    assert.equal(jourDeParis('2026-07-10T22:30:00Z'), '2026-07-11'); // heure d'été : 00 h 30
    assert.equal(jourDeParis(new Date('2026-11-10T22:59:59Z')), '2026-11-10');
  });

  it('bornes minuit à minuit de Paris, jamais debut + 24 h : le 25 octobre 2026 dure 25 heures', () => {
    const b = bornesDuJour('2026-10-25');
    assert.equal(b.debut.toISOString(), '2026-10-24T22:00:00.000Z');
    assert.equal(b.fin.toISOString(), '2026-10-25T23:00:00.000Z');
    assert.equal((b.fin.getTime() - b.debut.getTime()) / 3_600_000, 25);
    const p = bornesDuJour('2026-03-29'); // passage à l'heure d'été : 23 heures
    assert.equal((p.fin.getTime() - p.debut.getTime()) / 3_600_000, 23);
    const n = bornesDuJour('2026-11-10');
    assert.equal(n.debut.toISOString(), '2026-11-09T23:00:00.000Z');
    assert.equal(n.fin.toISOString(), bornesDuJour('2026-11-11').debut.toISOString()); // deux jours qui se suivent ne se recouvrent jamais
  });

  it('jourPlus et joursDe enjambent les mois et les années', () => {
    assert.equal(jourPlus('2026-03-01', -1), '2026-02-28');
    assert.equal(jourPlus('2026-12-31', 1), '2027-01-01');
    assert.deepEqual(joursDe('2026-02-27', '2026-03-02'), ['2026-02-27', '2026-02-28', '2026-03-01', '2026-03-02']);
  });
});

describe('agregerJour : la règle de la page actuelle', () => {
  it('une annulée n\'est ni dans les commandes, ni dans le total, ni dans les quantités, mais dans les annulées', () => {
    const j = agregerJour([
      cmd({ total: { montant: '40.00', devise: 'EUR' }, lignes: [{ produitId: 1, titre: 'A', quantite: 2 }] }),
      cmd({ annuleeLe: '2026-11-10T12:00:00Z', total: { montant: '999.00', devise: 'EUR' }, lignes: [{ produitId: 1, titre: 'A', quantite: 50 }] }),
    ]);
    assert.equal(j.commandes, 1);
    assert.equal(j.annulees, 1);
    assert.equal(j.totalCentimes, 4000);
    assert.equal(j.devise, 'EUR');
    assert.deepEqual(j.produits.map((p) => [p.cle, p.quantite]), [['p:1', 2]]);
  });

  it('un jour sans commande vaut zéro (total 0, devise nulle), pas inconnu', () => {
    assert.deepEqual(agregerJour([]), { commandes: 0, annulees: 0, totalCentimes: 0, devise: null, rembourseCentimes: 0, produits: [] });
  });

  it('un montant illisible ou deux devises le même jour : total nul, devise nulle, commandes comptées', () => {
    const illisible = agregerJour([cmd(), cmd({ total: { montant: 'abc', devise: 'EUR' } })]);
    assert.equal(illisible.commandes, 2);
    assert.equal(illisible.totalCentimes, null);
    assert.equal(illisible.devise, null);
    const deux = agregerJour([cmd(), cmd({ total: { montant: '5.00', devise: 'USD' } })]);
    assert.equal(deux.totalCentimes, null);
    assert.equal(agregerJour([cmd({ total: null })]).totalCentimes, null);
  });

  it('le remboursement est gardé à part, sans toucher au total', () => {
    const j = agregerJour([cmd({ total: { montant: '100.00', devise: 'EUR' }, rembourse: '25.50' }), cmd({ rembourse: '4.50' })]);
    assert.equal(j.totalCentimes, 20000);
    assert.equal(j.rembourseCentimes, 3000);
    assert.equal(agregerJour([cmd({ rembourse: 'x' })]).rembourseCentimes, null);
  });

  it('les quantités s\'additionnent par produit ; un produit remboursé en entier (somme 0) n\'est pas gardé', () => {
    const j = agregerJour([
      cmd({ lignes: [{ produitId: 7, titre: 'Gel', quantite: 2 }, { produitId: 8, titre: 'Rouge', quantite: 0 }] }),
      cmd({ lignes: [{ produitId: 7, titre: 'Gel', quantite: 3 }] }),
    ]);
    assert.deepEqual(j.produits.map((p) => [p.cle, p.quantite]), [['p:7', 5]]);
  });

  it('un produit renommé ne se scinde pas : même identifiant, titre le plus récent du jour', () => {
    const j = agregerJour([
      cmd({ creeeLe: '2026-11-10T14:00:00Z', lignes: [{ produitId: 7, titre: 'Gel sourcils V2', quantite: 1 }] }),
      cmd({ creeeLe: '2026-11-10T09:00:00Z', lignes: [{ produitId: 7, titre: 'Gel sourcils', quantite: 1 }] }),
    ]);
    assert.equal(j.produits.length, 1);
    assert.deepEqual([j.produits[0]!.titre, j.produits[0]!.quantite], ['Gel sourcils V2', 2]);
  });

  it('produit supprimé (identifiant absent) : clé par le titre en minuscules sans espaces de bord, casse ignorée', () => {
    assert.equal(cleProduit({ produitId: null, titre: '  Gel Sourcils ' }), 't:gel sourcils');
    assert.equal(cleProduit({ produitId: 12, titre: 'Gel' }), 'p:12');
    const j = agregerJour([cmd({ lignes: [{ produitId: null, titre: 'Gel Sourcils', quantite: 1 }, { produitId: null, titre: ' gel sourcils', quantite: 2 }] })]);
    assert.deepEqual(j.produits.map((p) => [p.cle, p.produitId, p.quantite]), [['t:gel sourcils', null, 3]]);
  });

  it('titres bornés à 300 caractères (CHECK de la table), jamais vides', () => {
    const j = agregerJour([cmd({ lignes: [{ produitId: 1, titre: 'x'.repeat(500), quantite: 1 }, { produitId: null, titre: 'y'.repeat(500), quantite: 1 }] })]);
    assert.ok(j.produits.every((p) => p.titre.length >= 1 && p.titre.length <= 300 && p.cle.length <= 310));
  });

  it('les commandes de test comptent, comme aujourd\'hui (aucun filtre dans la règle)', () => {
    assert.equal(agregerJour([cmd(), cmd()]).commandes, 2);
  });
});

describe('produit supprimé : fusion d\'une clé t: dans la clé p: de même titre', () => {
  const l = (cle: string, titre: string, courante: number, precedente = 0) => ({ cle, titre, courante, precedente });
  it('la quantité du titre rejoint le produit ; sans produit de ce titre, la clé t: reste seule ; casse et espaces ignorés', () => {
    assert.deepEqual(fusionnerProduitsSupprimes([l('p:7', 'Gel', 58, 60), l('t:gel', 'Gel', 2), l('t:autre', 'Autre', 1)]), [l('p:7', 'Gel', 60, 60), l('t:autre', 'Autre', 1)]);
    assert.deepEqual(fusionnerProduitsSupprimes([l('p:7', ' GEL ', 5), l('t:gel', 'Gel', 2)]), [l('p:7', ' GEL ', 7)]);
  });
  it('plusieurs produits de même titre : le plus vendu reçoit, puis la plus petite clé ; deux produits distincts de titres différents ne se mêlent pas', () => {
    assert.deepEqual(fusionnerProduitsSupprimes([l('p:7', 'Gel', 3), l('p:9', 'Gel', 10), l('t:gel', 'Gel', 2)]), [l('p:7', 'Gel', 3), l('p:9', 'Gel', 12)]);
    assert.deepEqual(fusionnerProduitsSupprimes([l('p:9', 'Gel', 3), l('p:7', 'Gel', 3), l('t:gel', 'Gel', 2)]), [l('p:9', 'Gel', 3), l('p:7', 'Gel', 5)]);
    assert.deepEqual(fusionnerProduitsSupprimes([l('p:7', 'Gel', 3), l('p:8', 'Pinceau', 4)]), [l('p:7', 'Gel', 3), l('p:8', 'Pinceau', 4)]);
  });
});

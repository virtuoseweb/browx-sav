// Données fictives : aucun nom, n° ni suivi réel.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ALERTES_JOURS, CAUSES_ERREUR, aCorriger, alerteDuMail, alertesDeLaDemande, sansAnciennes, transporteurAlerte } from './alertes-futurlog.ts';
import type { AlerteGardee } from './alertes-futurlog.ts';

const DE = 'noreply@futurlog.com';
const livraison = (n = '90101', de = DE) => ({
  de, objet: `Commande ${n} en problème de livraison`,
  texte: `Bonjour,\n\nLa commande ${n} (Camille Exemple) est passée en problème de livraison le 22/12/2026 09h14.\nTransporteur : DHL Express Monde\nNuméro(s) de suivi : 1234567890\nVoir la commande\n\nCordialement,\nFuturLog`,
});
const erreur = (cause = 'Adresse incorrecte', n = '90102', de = DE) => ({
  de, objet: `Erreur sur la commande n° ${n}`,
  texte: `Bonjour,\nVous recevez ce mail parce que la commande ${n} est actuellement en erreur.\nL'erreur est la suivante : ${cause}\nCette commande nécessite une intervention manuelle de votre part sur notre extranet : https://extranet.futurlog.com`,
});

describe('alerteDuMail : liste fermée des e-mails de Futurlog', () => {
  it('problème de livraison : commande et transporteur, jamais le nom, le n° de suivi ni l\'heure écrite (UTC)', () => {
    assert.deepEqual(alerteDuMail(livraison()), { type: 'livraison', commande: '#90101', transporteur: 'DHL' });
    assert.doesNotMatch(JSON.stringify(alerteDuMail(livraison())), /Camille|1234567890|09h14|22\/12/);
  });
  it('renvoi (BIS) : le n° garde sa marque', () => {
    assert.deepEqual(alerteDuMail(livraison('90101BIS')), { type: 'livraison', commande: '#90101BIS', transporteur: 'DHL' });
  });
  it('commande en erreur : chaque cause connue rend son code', () => {
    const lues = {
      'Point relais non renseigné': 'point_relais_absent', 'Adresse incorrecte': 'adresse_incorrecte', 'Impossible de déterminer le transporteur': 'transporteur_indetermine',
      'Transporteur incohérent avec les données de livraison': 'transporteur_incoherent', 'Le point relais ne correspond pas a l\'adresse transmise': 'point_relais_incoherent',
      'Nomenclature douanière ou pays d’origine non renseignés, obligatoires pour une destination hors UE (SKU)': 'douane',
      'Montant de la ligne de commande non renseigné ou incorrect': 'montant_ligne', 'Montant total invalide pour une destination hors UE': 'montant_total',
      'Le nom contient des caractères interdits': 'nom_interdit', 'Addresse 1 trop longue (35 max)': 'adresse_longue',
    };
    for (const [libelle, code] of Object.entries(lues)) assert.deepEqual(alerteDuMail(erreur(libelle)), { type: 'erreur', commande: '#90102', cause: code }, libelle);
    assert.deepEqual([...new Set([...Object.values(lues), 'autre'])].sort(), [...CAUSES_ERREUR].sort());
  });
  it('cause inconnue : « autre », le texte n\'est pas gardé', () => {
    assert.deepEqual(alerteDuMail(erreur('Libellé jamais vu de Camille Exemple')), { type: 'erreur', commande: '#90102', cause: 'autre' });
  });
  it('autre expéditeur, même forme : rien', () => {
    for (const de of ['noreply@futurlog.com.exemple.test', 'support@futurlog.zendesk.com', 'autre@futurlog.com', 'cliente@exemple.test']) {
      assert.equal(alerteDuMail(livraison('90101', de)), null, de);
      assert.equal(alerteDuMail(erreur('Adresse incorrecte', '90102', de)), null, de);
    }
  });
  it('forme inconnue : rien (produit, n° différents entre objet et corps, phrase dans une autre phrase, n° hors forme)', () => {
    assert.equal(alerteDuMail({ de: DE, objet: 'Erreur sur le produit 3760000000000', texte: 'le produit 3760000000000 est actuellement en erreur.' }), null);
    assert.equal(alerteDuMail({ ...livraison(), objet: 'Commande 90109 en problème de livraison' }), null);
    assert.equal(alerteDuMail({ ...erreur(), objet: 'Erreur sur la commande n° 90109' }), null);
    assert.equal(alerteDuMail({ ...livraison(), objet: 'Tr : Commande 90101 en problème de livraison' }), null);
    assert.equal(alerteDuMail({ ...livraison(), texte: 'La commande 90101 (X) n\'est plus en problème de livraison.' }), null);
    assert.equal(alerteDuMail(livraison('123')), null);
    assert.equal(alerteDuMail(livraison('90101-A')), null);
    assert.equal(alerteDuMail({ ...erreur(), texte: 'Vous recevez ce mail parce que la commande 90102 est actuellement en erreur.' }), null, 'sans ligne de cause');
  });
  it('transporteur : nom fermé, sinon rien', () => {
    assert.deepEqual(['DHL Economy UE', 'Chronopost 18H', 'Mondial Relay', 'Colissimo Monde', 'GLS', 'Colis Privé'].map(transporteurAlerte), ['DHL', 'Chronopost', 'Mondial Relay', 'Colissimo', 'GLS', 'Colis Privé']);
    assert.equal(transporteurAlerte('Transporteur de Camille'), null);
  });
});

const L = (commande: string, le: string, id = `${commande}${le}`): AlerteGardee => ({ id, le: `${le}T10:00:00.000Z`, type: 'livraison', commande, transporteur: 'DHL' });
const E = (commande: string, le: string, cause: 'adresse_incorrecte' | 'autre' = 'adresse_incorrecte'): AlerteGardee => ({ id: `${commande}${le}e`, le: `${le}T10:00:00.000Z`, type: 'erreur', commande, cause });

describe('aCorriger : la liste vient de Futurlog, l\'e-mail ne donne que la cause et la date', () => {
  it('une commande corrigée sort de la liste même si son e-mail est gardé ; la plus ancienne d\'abord', () => {
    const r = aCorriger(['#90103', '#90102'], [E('#90101', '2026-12-01'), E('#90102', '2026-12-02'), E('#90103', '2026-12-20')]);
    assert.deepEqual(r.map((x) => [x.commande, x.cause, x.signaleeLe]), [['#90102', 'adresse_incorrecte', '2026-12-02T10:00:00.000Z'], ['#90103', 'adresse_incorrecte', '2026-12-20T10:00:00.000Z']]);
  });
  it('plusieurs e-mails : la première date, la dernière cause', () => {
    assert.deepEqual(aCorriger(['#90102'], [E('#90102', '2026-12-10', 'autre'), E('#90102', '2026-12-02')]), [{ commande: '#90102', cause: 'autre', signaleeLe: '2026-12-02T10:00:00.000Z' }]);
  });
  it('en erreur sans e-mail lu : dans la liste quand même, en tête, sans cause ni date', () => {
    assert.deepEqual(aCorriger(['#90102', '#90104'], [E('#90102', '2026-12-02')]).map((x) => [x.commande, x.cause, x.signaleeLe]), [['#90104', null, null], ['#90102', 'adresse_incorrecte', '2026-12-02T10:00:00.000Z']]);
  });
});

describe('alertesDeLaDemande', () => {
  const etat = (commande: string, codes: (number | null)[], renvoi?: string) => ({ commande, codes, ...(renvoi === undefined ? {} : { renvoi }) });
  it('problème de livraison : montré tant que le colis n\'est ni livré ni annulé ; le dernier seulement', () => {
    const a = [L('#90101', '2026-12-20'), L('#90101', '2026-12-22')];
    assert.deepEqual(alertesDeLaDemande(['#90101'], a, [], [etat('#90101', [60])]).map((x) => [x.type, x.le]), [['livraison', '2026-12-22T10:00:00.000Z']]);
    assert.deepEqual(alertesDeLaDemande(['#90101'], a, [], [etat('#90101', [90])]), []);
    assert.deepEqual(alertesDeLaDemande(['#90101'], a, [], [etat('#90101', [6])]), []);
    assert.equal(alertesDeLaDemande(['#90101'], a, [], []).length, 1, 'état inconnu : montré');
    assert.deepEqual(alertesDeLaDemande(['#90109'], a, [], []), [], 'autre commande : rien');
  });
  it('commande renvoyée : l\'alerte du premier colis ne vaut plus, celle du renvoi est rattachée à la commande', () => {
    assert.deepEqual(alertesDeLaDemande(['#90101'], [L('#90101', '2026-12-10')], [], [etat('#90101', [60], '90101BIS')]), []);
    const r = alertesDeLaDemande(['#90101'], [L('#90101', '2026-12-10'), L('#90101BIS', '2026-12-20')], [], [etat('#90101', [60], '90101BIS')]);
    assert.deepEqual(r.map((x) => [x.commande, x.le]), [['#90101', '2026-12-20T10:00:00.000Z']]);
  });
  it('renvoi pas encore lu chez Futurlog : son alerte est montrée quand même', () => {
    assert.equal(alertesDeLaDemande(['#90101'], [L('#90101BIS', '2026-12-20')], [], [etat('#90101', [90])]).length, 1);
  });
  it('erreur : montrée seulement si Futurlog la dit encore en erreur', () => {
    const a = [E('#90102', '2026-12-02')];
    assert.deepEqual(alertesDeLaDemande(['#90102'], a, ['#90102'], []), [{ type: 'erreur', commande: '#90102', cause: 'adresse_incorrecte', le: '2026-12-02T10:00:00.000Z' }]);
    assert.deepEqual(alertesDeLaDemande(['#90102'], a, [], []), []);
  });
});

it('sansAnciennes : au-delà de la fenêtre, l\'alerte n\'est plus gardée', () => {
  const m = new Date('2026-12-24T10:00:00Z');
  const vieux = new Date(m.getTime() - (ALERTES_JOURS + 1) * 86_400_000).toISOString();
  assert.deepEqual(sansAnciennes([{ ...L('#90101', '2026-12-20') }, { ...L('#90102', '2026-12-20'), le: vieux }], m).map((x) => x.commande), ['#90101']);
});

// Lot B (CRM en lecture seule) : fonctions pures de lib/echanges-cliente.ts. Fixtures synthétiques, aucune donnée de cliente.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { arianeCommande, hrefDemandesParCliente, lignesEchanges, reclamationEnMots, reclamationsLiees } from './echanges-cliente.ts';
import { ECHANGES, RECLAMATION_EQUIPE, STATUT_TICKET_EQUIPE } from './vocabulaire-equipe.ts';
import { estSurPourEquipe } from './mots-equipe.ts';

const MAINTENANT = new Date('2026-11-13T14:00:00Z');
const LE = new Date('2026-11-10T09:08:00Z');

describe('lignesEchanges : « Ses échanges » d’une demande', () => {
  it('dit la date du dernier message, Gmail ou lecture', () => {
    assert.deepEqual(lignesEchanges({ dernierMessage: { le: LE, source: 'gmail' }, reclamation: null }, MAINTENANT), ['dernier message le 10 novembre à 10 h 08']);
    assert.deepEqual(lignesEchanges({ dernierMessage: { le: LE, source: 'lecture' }, reclamation: null }, MAINTENANT), ['dernier message lu le 10 novembre à 10 h 08']);
  });
  it('premier du mois : « 1er novembre », jamais « 1 novembre » (défaut relevé au parcours du 2026-12-01)', () => {
    assert.match(lignesEchanges({ dernierMessage: { le: new Date('2026-11-01T09:00:00Z'), source: 'lecture' }, reclamation: null }, MAINTENANT)[0]!, /lu le 1er novembre à /);
  });
  it('ajoute l’état de la réclamation Futurlog en mots d’équipe', () => {
    const l = lignesEchanges({ dernierMessage: { le: LE, source: 'gmail' }, reclamation: { statut: 'cree', codeAction: 'F1', le: LE } }, MAINTENANT);
    assert.equal(l.length, 2);
    assert.equal(l[1], `${STATUT_TICKET_EQUIPE.cree} (${RECLAMATION_EQUIPE.F1}), le 10 nov.`);
  });
  it('sans fait, aucune ligne', () => {
    assert.deepEqual(lignesEchanges({ dernierMessage: null, reclamation: null }, MAINTENANT), []);
  });
  it('une réclamation d’un statut inconnu ne s’écrit pas ; un code inconnu ou hérité n’est jamais recopié', () => {
    assert.equal(reclamationEnMots({ statut: 'inconnu', codeAction: 'F1', le: LE }, MAINTENANT), null);
    assert.equal(reclamationEnMots({ statut: 'prevu', codeAction: 'ZZ', le: LE }, MAINTENANT), `${STATUT_TICKET_EQUIPE.prevu}, le 10 nov.`);
    assert.equal(reclamationEnMots({ statut: 'prevu', codeAction: 'toString', le: LE }, MAINTENANT), `${STATUT_TICKET_EQUIPE.prevu}, le 10 nov.`);
  });
  it('les phrases passent la garde des mots d’équipe', () => {
    const l = lignesEchanges({ dernierMessage: { le: LE, source: 'lecture' }, reclamation: { statut: 'prevu', codeAction: 'F3', le: LE } }, MAINTENANT);
    for (const t of [...l, ECHANGES.voirDemande, ECHANGES.demandesParCliente]) assert.equal(estSurPourEquipe(t), true, t);
  });
});

describe('reclamationsLiees : réclamations des demandes d’une commande', () => {
  it('une ligne par demande qui a une réclamation, avec le numéro de la demande', () => {
    const t = new Map([[7, { statut: 'cree', codeAction: 'F2', le: LE }]]);
    assert.deepEqual(reclamationsLiees([7, 8, 9], t, MAINTENANT), [{ demande: 7, texte: `${STATUT_TICKET_EQUIPE.cree} (${RECLAMATION_EQUIPE.F2}), le 10 nov.` }]);
  });
  it('sans lecture (null), rien', () => assert.deepEqual(reclamationsLiees([7], null, MAINTENANT), []));
});

describe('arianeCommande : Clientes > cliente > Commande', () => {
  it('cliente connue : lien vers sa fiche avec son nom', () => {
    assert.deepEqual(arianeCommande({ id: '123', nom: 'Camille Exemple' }), [{ href: '/clients', libelle: 'Clientes' }, { href: '/clients/shopify/123', libelle: 'Camille Exemple' }]);
  });
  it('cliente sans nom : le libellé d’équipe, jamais l’identifiant', () => {
    const a = arianeCommande({ id: '123', nom: null });
    assert.equal(a.length, 2);
    assert.equal(a[1]!.libelle.includes('123'), false);
  });
  it('cliente inconnue, ou identifiant invalide : l’existant', () => {
    const seul = [{ href: '/clients', libelle: 'Clientes' }];
    assert.deepEqual(arianeCommande(null), seul);
    assert.deepEqual(arianeCommande({ id: '12/../x', nom: 'X' }), seul);
  });
});

describe('hrefDemandesParCliente : vue existante « À vous de répondre », par cliente', () => {
  it('pointe /dossiers?affichage=clientes', () => assert.equal(hrefDemandesParCliente(), '/dossiers?affichage=clientes'));
  it('le libellé ne promet pas un filtre « sans compte »', () => {
    assert.equal(/sans compte/i.test(ECHANGES.demandesParCliente), false);
    assert.equal(ECHANGES.demandesParCliente, 'À vous de répondre, par cliente');
  });
});

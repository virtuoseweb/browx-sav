// Lot IA-2 : lecture d'un e-mail de suivi de ticket Futurlog (core/futurlog-mail.ts) et gardes du rattachement (jobs/entree.ts,
// lireMailFuturlog). E-mails synthétiques (example.test) ; le rattachement en base est éprouvé par store/enquetes.test.ts.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MARQUEUR_ZENDESK, lireCorpsFuturlog } from './futurlog-mail.ts';
import { DOMAINE_FUTURLOG, lireMailFuturlog } from '../jobs/entree.ts';
import { exclusionDuMessage } from '../eval/extract.ts';

const corps = (n = '106613') => `${MARQUEUR_ZENDESK}\n\nVotre demande (${n}) a été mise à jour.\nRéférence : n° #${n}\n`;
const AUTH = { 'authentication-results': `mx.google.com; dkim=pass header.i=@${DOMAINE_FUTURLOG}; spf=pass smtp.mailfrom=${DOMAINE_FUTURLOG}; dmarc=pass (p=NONE) header.from=${DOMAINE_FUTURLOG}` };
const message = (o: { de?: string; entetes?: Record<string, string>; texte?: string; objet?: string } = {}) => ({
  id: 'm1', labelIds: ['INBOX'], date: Date.parse('2026-11-13T09:00:00Z'), entetes: o.entetes ?? AUTH, de: { nom: 'Futurlog', adresse: o.de ?? `support@${DOMAINE_FUTURLOG}` },
  repondreA: null, a: [], objet: o.objet ?? '[Futurlog] Sujet : commande #15400', texte: o.texte ?? corps(), piecesJointes: false,
});

describe('lireCorpsFuturlog : marqueur Zendesk et un seul n° de ticket', () => {
  it('les deux formes relevées, « (106613) » et « n° #106613 », donnent le même n°', () => {
    assert.deepEqual(lireCorpsFuturlog(corps()), { type: 'lu', ticket: '106613', statut: 'autre' });
    assert.deepEqual(lireCorpsFuturlog(`${MARQUEUR_ZENDESK}\nn° #106613`), { type: 'lu', ticket: '106613', statut: 'autre' });
    assert.deepEqual(lireCorpsFuturlog(`${MARQUEUR_ZENDESK}\n(106613)`), { type: 'lu', ticket: '106613', statut: 'autre' });
  });
  it('sans marqueur, sans n°, ou deux n° distincts : écarté', () => {
    assert.deepEqual(lireCorpsFuturlog('Votre demande (106613) a été mise à jour.'), { type: 'ecarte', raison: 'sans_marqueur' });
    assert.deepEqual(lireCorpsFuturlog(`${MARQUEUR_ZENDESK}\nCommande #15400, merci.`), { type: 'ecarte', raison: 'sans_ticket' });
    assert.deepEqual(lireCorpsFuturlog(`${MARQUEUR_ZENDESK}\n(106613) puis n° #106614`), { type: 'ecarte', raison: 'ticket_ambigu' });
  });
  it('statut : aucune formule relevée sur un vrai e-mail, donc `autre` (le rattachement n\'en dépend pas)', () => {
    assert.equal((lireCorpsFuturlog(`${MARQUEUR_ZENDESK}\nVotre demande (106613) a été résolue.`) as any).statut, 'autre');
  });
});

describe('lireMailFuturlog : domaine strict, authentification, corps seul', () => {
  it('authentifié, domaine exact, n° dans le corps : lu', () => {
    assert.deepEqual(lireMailFuturlog(message() as any), { type: 'lu', ticket: '106613', statut: 'autre', messageGmail: 'm1', recuLe: Date.parse('2026-11-13T09:00:00Z') });
  });
  it('hors du domaine Futurlog (y compris un domaine voisin) : null, ce n\'est pas un e-mail de suivi', () => {
    for (const de of ['client@example.test', 'support@autre.zendesk.com', 'x@futurlog.zendesk.com.example.test', 'x@evil-futurlog.zendesk.com']) {
      assert.equal(lireMailFuturlog(message({ de }) as any), null, de);
    }
  });
  it('usurpé : sans en-tête, DMARC en échec, ou en-tête qui ne vient pas de Google : écarté non_authentifie', () => {
    for (const entetes of [{} as Record<string, string>, { 'authentication-results': `mx.google.com; dmarc=fail header.from=${DOMAINE_FUTURLOG}` }, { 'authentication-results': `mx.autre.test; dmarc=pass header.from=${DOMAINE_FUTURLOG}` }]) {
      assert.deepEqual(lireMailFuturlog(message({ entetes }) as any), { type: 'ecarte', raison: 'non_authentifie' });
    }
  });
  it('jamais par l\'objet ni par le n° de commande : un objet qui porte le n° ne suffit pas', () => {
    assert.deepEqual(lireMailFuturlog(message({ objet: '[Futurlog] Ticket (106613)', texte: `${MARQUEUR_ZENDESK}\nCommande #15400` }) as any), { type: 'ecarte', raison: 'sans_ticket' });
  });
  it('l\'exclusion existante reste en place : un e-mail Futurlog n\'est jamais une demande client', () => {
    assert.equal(exclusionDuMessage(message() as any), 'futurlog');
  });
});

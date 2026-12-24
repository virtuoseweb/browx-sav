// SPAM-REMONTE-1223 : appels Gmail du Spam (faux fetch) : un seul POST messages/{id}/modify (SPAM retiré, INBOX ajouté), liste bornée avec
// includeSpamTrash, et lecture ordinaire d'un fil sans les messages en Spam.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ErreurGmail, getMessage, getThread, getThreadAvecSpam, listerMessages } from './gmail.ts';
import { sortirDuSpam } from './gmail-spam.ts';

const appels: { url: string; init: RequestInit }[] = [];
const faux = (corps: (url: string) => unknown, statut = 200) => (async (url: string | URL | Request, init?: RequestInit) => {
  appels.push({ url: String(url), init: init ?? {} });
  return new Response(JSON.stringify(corps(String(url))), { status: statut });
}) as typeof fetch;

describe('sortirDuSpam', () => {
  it('POST messages/{id}/modify, SPAM retiré et INBOX ajouté, rien d\'autre ; id hors forme jamais envoyé ; refus : ErreurGmail', async () => {
    appels.length = 0;
    await sortirDuSpam('t', 'abc', faux(() => ({})));
    assert.equal(appels.length, 1);
    assert.equal(appels[0]!.url, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/abc/modify');
    assert.equal(appels[0]!.init.method, 'POST');
    assert.deepEqual(JSON.parse(String(appels[0]!.init.body)), { removeLabelIds: ['SPAM'], addLabelIds: ['INBOX'] });
    await assert.rejects(sortirDuSpam('t', '../x', faux(() => ({}))), ErreurGmail);
    assert.equal(appels.length, 1);
    await assert.rejects(sortirDuSpam('t', 'abc', faux(() => ({}), 403)), ErreurGmail);
  });
});

describe('lectures', () => {
  const fil = { id: 'f', messages: [{ id: 'a', labelIds: ['INBOX'], internalDate: '1', payload: {} }, { id: 'b', labelIds: ['SPAM'], internalDate: '2', payload: { headers: [{ name: 'In-Reply-To', value: '<x@y>' }] } }] };
  it('getThread écarte les messages en Spam ; getThreadAvecSpam les rend avec In-Reply-To', async (t) => {
    t.mock.method(globalThis, 'fetch', faux(() => fil));
    assert.deepEqual((await getThread('t', 'f')).messages.map((m) => m.id), ['a']);
    const tout = await getThreadAvecSpam('t', 'f');
    assert.deepEqual(tout.messages.map((m) => m.id), ['a', 'b']);
    assert.equal(tout.messages[1]!.entetes['in-reply-to'], '<x@y>');
  });
  it('getMessage : un message, GET seul ; identifiant hors forme refusé avant tout appel', async (t) => {
    appels.length = 0;
    t.mock.method(globalThis, 'fetch', faux(() => ({ id: 'a', labelIds: ['TRASH'], internalDate: '5', payload: { headers: [{ name: 'Subject', value: 'Objet' }] } })));
    const m = await getMessage('t', 'a');
    assert.deepEqual([m.id, m.labelIds, m.date, m.objet], ['a', ['TRASH'], 5, 'Objet']);
    assert.match(appels[0]!.url, /\/messages\/a\?format=full$/);
    assert.equal(appels[0]!.init.method, 'GET');
    await assert.rejects(getMessage('t', '../threads/x'), ErreurGmail);
    assert.equal(appels.length, 1);
  });
  it('listerMessages : includeSpamTrash, pagination bornée, liste tronquée signalée', async (t) => {
    appels.length = 0;
    t.mock.method(globalThis, 'fetch', faux(() => ({ messages: [{ id: 'a', threadId: 'f' }], nextPageToken: 'p' })));
    const r = await listerMessages('t', 'in:spam newer_than:14d', 2, 100);
    assert.equal(appels.length, 2);
    assert.match(appels[0]!.url, /\/messages\?q=in%3Aspam\+newer_than%3A14d&maxResults=100&includeSpamTrash=true$/);
    assert.match(appels[1]!.url, /pageToken=p/);
    assert.deepEqual([r.messages.length, r.tronque], [2, true]);
    assert.ok(appels.every((a) => a.init.method === 'GET'));
  });
});

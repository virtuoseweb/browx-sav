// Marque « lu » dans Gmail (réunion du 21/12) : un seul appel par fil, threads.modify avec removeLabelIds UNREAD, rien d'autre.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { filNonLu, marquerFilsLus } from './gmail-lu.ts';

describe('marquer lu dans Gmail', () => {
  it('POST threads/{id}/modify, UNREAD retiré seulement ; un fil refusé ne bloque pas les autres ; un id hors forme n\'est jamais envoyé', async () => {
    const appels: { url: string; init: RequestInit }[] = [];
    const f = (async (url: string, init: RequestInit) => {
      appels.push({ url, init });
      return url.includes('/threads/b/') ? new Response(JSON.stringify({ error: { status: 'NOT_FOUND' } }), { status: 404 }) : new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;
    const r = await marquerFilsLus('jeton', ['a', 'b', 'a', '../x'], f);
    assert.deepEqual(r.lus, ['a']);
    assert.deepEqual(r.echecs.map((e) => [e.id, e.statut]), [['b', 404], ['../x', 400]]);
    assert.equal(appels.length, 2);
    assert.equal(appels[0]!.url, 'https://gmail.googleapis.com/gmail/v1/users/me/threads/a/modify');
    assert.equal(appels[0]!.init.method, 'POST');
    assert.deepEqual(JSON.parse(String(appels[0]!.init.body)), { removeLabelIds: ['UNREAD'] });
  });
  it('non lu : un message porte UNREAD', () => {
    assert.equal(filNonLu({ messages: [{ labelIds: ['INBOX'] }, { labelIds: ['INBOX', 'UNREAD'] }] }), true);
    assert.equal(filNonLu({ messages: [{ labelIds: ['INBOX'] }] }), false);
  });
});

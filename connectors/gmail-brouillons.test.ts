import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  LIGNE_TEST, construireMime, corpsDuBrouillon, creerBrouillon, estANous, objetDeReponse, reessaisBrouillons, sansNosBrouillons,
  supprimerBrouillon,
} from './gmail-brouillons.ts';
import type { ConfigBrouillons, DemandeBrouillon } from './gmail-brouillons.ts';
import { ErreurGmail, decoderMessage, decoderMotsEncodes } from './gmail.ts';
import type { FilGmail, MessageGmail } from './gmail.ts';

// Adresses fictives seulement.
const BOITE = 'sav@boite.test';
const b64 = (s: string): string => Buffer.from(s, 'utf8').toString('base64url');

const demande = (extra: Partial<DemandeBrouillon> = {}): DemandeBrouillon => ({
  filId: 'f1', messageIdClient: '<abc@client.test>', objetOrigine: 'Où est mon colis ?', code: 'T1',
  fichier: 'client-colisee-en-attente.fr.md', texte: 'Bonjour,\n\nMerci pour votre message.', pieces: [], ...extra,
});

// Lecture du MIME construit : en-têtes de tête, parties décodées.
function lireMime(mime: string): { entetes: string[]; corps: string } {
  const [tete, ...reste] = mime.split('\r\n\r\n');
  return { entetes: tete!.split('\r\n'), corps: reste.join('\r\n\r\n') };
}
const base64Parties = (mime: string): string[] =>
  [...mime.matchAll(/Content-Transfer-Encoding: base64\r\n(?:[^\r\n]+\r\n)*\r\n([A-Za-z0-9+/=\r\n]+)/g)].map((m) =>
    Buffer.from(m[1]!.replace(/\r\n/g, ''), 'base64').toString('utf8'));

interface Appel {
  url: string;
  init: RequestInit;
}
function fauxFetch(reponses: Array<Response | Error>): { fetch: typeof fetch; appels: Appel[] } {
  const appels: Appel[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    appels.push({ url: String(url), init: init ?? {} });
    const r = reponses[Math.min(appels.length - 1, reponses.length - 1)]!;
    if (r instanceof Error) throw r;
    return r.clone();
  }) as typeof fetch;
  return { fetch: f, appels };
}
const json = (corps: unknown, statut = 200): Response =>
  new Response(statut === 204 ? null : JSON.stringify(corps), { status: statut, headers: { 'content-type': 'application/json' } });
const config = (f: typeof fetch): ConfigBrouillons => ({ token: 'jeton-fictif', boite: BOITE, fetch: f });

const brouillonLu = (to: string, texte: string, cc?: string) => ({
  id: 'd1',
  message: {
    id: 'm9', threadId: 'f1', labelIds: ['DRAFT'],
    payload: {
      mimeType: 'text/plain',
      headers: [{ name: 'From', value: BOITE }, { name: 'To', value: to }, ...(cc ? [{ name: 'Cc', value: cc }] : [])],
      body: { data: b64(texte) },
    },
  },
});

beforeEach(() => {
  reessaisBrouillons.attenteBaseMs = 0;
});

describe('brouillon adressé à la boîte, dans le fil d\'origine (sûreté par construction)', () => {
  it('From et To valent la boîte seule ; In-Reply-To et References portent le Message-ID du client ; objet Re:', () => {
    const { entetes } = lireMime(construireMime(BOITE, demande()));
    assert.ok(entetes.includes(`From: ${BOITE}`));
    assert.ok(entetes.includes(`To: ${BOITE}`));
    assert.ok(entetes.includes('In-Reply-To: <abc@client.test>'));
    assert.ok(entetes.includes('References: <abc@client.test>'));
    assert.deepEqual(entetes.filter((e) => /^(to|cc|bcc|from):/i.test(e)).length, 2);
    const sujet = entetes.find((e) => e.startsWith('Subject: '))!.slice(9);
    assert.equal(decoderMotsEncodes(sujet.replace(/\r\n /g, ' ')), 'Re: Où est mon colis ?');
  });

  it('corps : ligne de test, ligne de présentation du modèle, puis le texte rendu', () => {
    const [texte] = base64Parties(construireMime(BOITE, demande()));
    assert.equal(texte, corpsDuBrouillon('T1', 'client-colisee-en-attente.fr.md', 'Bonjour,\n\nMerci pour votre message.'));
    assert.equal(texte, `${LIGNE_TEST}\nRéponse prévue pour la cliente de ce fil (modèle T1, client-colisee-en-attente.fr.md) :\n\nBonjour,\n\nMerci pour votre message.`);
  });

  it('pièces jointes : multipart/mixed, fichier en base64 au nom du modèle', () => {
    const contenu = new Uint8Array([37, 80, 68, 70, 0, 255]);
    const mime = construireMime(BOITE, demande({ pieces: [{ nom: 'attestation.pdf', type: 'application/pdf', contenu }] }));
    assert.match(mime, /Content-Type: multipart\/mixed; boundary="([^"]+)"/);
    assert.match(mime, /Content-Disposition: attachment; filename="attestation\.pdf"/);
    const brut = /filename="attestation\.pdf"\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)/.exec(mime)![1]!;
    assert.deepEqual(new Uint8Array(Buffer.from(brut.replace(/\r\n/g, ''), 'base64')), contenu);
  });

  it('un objet avec retour à la ligne n\'injecte aucun en-tête ; Re: dédoublonné', () => {
    const { entetes } = lireMime(construireMime(BOITE, demande({ objetOrigine: 'Colis\r\nBcc: cliente@client.test' })));
    assert.ok(!entetes.some((e) => /^bcc:/i.test(e)));
    assert.equal(objetDeReponse('Re: RE:  Colis'), 'Re: Colis');
    assert.equal(objetDeReponse('TR: Colis'), 'Re: TR: Colis');
    assert.equal(objetDeReponse(''), 'Re:');
  });

  it('Message-ID illisible ou boîte invalide : refus avant tout appel', () => {
    assert.throws(() => construireMime(BOITE, demande({ messageIdClient: 'abc' })), (e: ErreurGmail) => e.code === 'message_id_invalide');
    assert.throws(() => construireMime('sav@boite.test\r\nBcc: x@y.test', demande()), (e: ErreurGmail) => e.code === 'boite_invalide');
  });
});

describe('drafts.create, drafts.get, drafts.delete', () => {
  it('création : POST users/me/drafts { message: { raw, threadId } }, rend l\'id et le fil', async () => {
    const { fetch, appels } = fauxFetch([json({ id: 'd1', message: { id: 'm9', threadId: 'f1' } })]);
    assert.deepEqual(await creerBrouillon(config(fetch), demande()), { id: 'd1', threadId: 'f1' });
    assert.equal(appels.length, 1);
    assert.equal(appels[0]!.url, 'https://gmail.googleapis.com/gmail/v1/users/me/drafts');
    assert.equal(appels[0]!.init.method, 'POST');
    const corps = JSON.parse(String(appels[0]!.init.body)) as { message: { raw: string; threadId: string } };
    assert.equal(corps.message.threadId, 'f1');
    assert.match(Buffer.from(corps.message.raw, 'base64url').toString('utf8'), new RegExp(`\\r\\nTo: ${BOITE}\\r\\n`));
  });

  it('création en échec (500) : aucun réessai, un 5xx peut déjà avoir créé le brouillon', async () => {
    const { fetch, appels } = fauxFetch([json({ error: { status: 'INTERNAL' } }, 500)]);
    await assert.rejects(creerBrouillon(config(fetch), demande()), (e: ErreurGmail) => e.statut === 500);
    assert.equal(appels.length, 1);
  });

  it('suppression : relit le brouillon (format full) et ne supprime que le nôtre', async () => {
    const { fetch, appels } = fauxFetch([json(brouillonLu(BOITE, `${LIGNE_TEST}\nRéponse prévue…`)), json(null, 204)]);
    assert.equal(await supprimerBrouillon(config(fetch), 'd1'), 'supprime');
    assert.deepEqual(appels.map((a) => [a.init.method, a.url]), [
      ['GET', 'https://gmail.googleapis.com/gmail/v1/users/me/drafts/d1?format=full'],
      ['DELETE', 'https://gmail.googleapis.com/gmail/v1/users/me/drafts/d1'],
    ]);
  });

  for (const [cas, lu] of [
    ['adressé à une cliente', brouillonLu('cliente@client.test', `${LIGNE_TEST}\n…`)],
    ['boîte et une copie', brouillonLu(BOITE, `${LIGNE_TEST}\n…`, 'cliente@client.test')],
    ['sans la ligne de test', brouillonLu(BOITE, 'Bonjour,\n…')],
  ] as const) {
    it(`suppression refusée, aucun DELETE : brouillon ${cas}`, async () => {
      const { fetch, appels } = fauxFetch([json(lu), json(null, 204)]);
      await assert.rejects(supprimerBrouillon(config(fetch), 'd1'), (e: ErreurGmail) => e.code === 'brouillon_etranger');
      assert.deepEqual(appels.map((a) => a.init.method), ['GET']);
    });
  }

  it('brouillon déjà absent (404) : rien à supprimer, aucun DELETE', async () => {
    const { fetch, appels } = fauxFetch([json({ error: { status: 'NOT_FOUND' } }, 404)]);
    assert.equal(await supprimerBrouillon(config(fetch), 'd1'), 'absent');
    assert.equal(appels.length, 1);
  });
});

describe('aucun envoi possible', () => {
  it('le source n\'appelle que drafts (create, get, delete) : ni messages/send, ni drafts/send, ni /send', () => {
    const source = readFileSync(new URL('./gmail-brouillons.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /messages\/send|drafts\/send|\/send\b/);
    const chemins = [...source.matchAll(/`\$\{API\}\/([^`?]*)/g)].map((m) => m[1]);
    assert.ok(chemins.length > 0);
    for (const c of chemins) assert.match(c!, /^drafts(\/\$\{encodeURIComponent\(id\)\})?$/, c);
  });
});

describe('sansNosBrouillons', () => {
  it('retire du fil nos brouillons de test seulement (libellé DRAFT et ligne de test)', () => {
    const m = (id: string, labelIds: string[], texte: string): MessageGmail => ({
      ...decoderMessage({ id, labelIds, internalDate: '1', payload: { mimeType: 'text/plain', headers: [], body: { data: b64(texte) } } }),
    });
    const fil: FilGmail = {
      id: 'f1',
      messages: [m('a', ['INBOX'], 'Où est mon colis ?'), m('b', ['DRAFT'], `${LIGNE_TEST}\n…`), m('c', ['DRAFT'], 'Bonjour, brouillon de l\'équipe')],
    };
    assert.deepEqual(sansNosBrouillons(fil).messages.map((x) => x.id), ['a', 'c']);
    assert.equal(estANous(BOITE, fil.messages[1]!), false); // sans destinataire : pas à nous
  });
});

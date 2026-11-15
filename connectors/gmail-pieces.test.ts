// Pièces jointes (lot B) : description depuis l'arbre MIME (fixtures synthétiques) et lecture du contenu par attachments.get (fetch injecté).
import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { assainirNomPiece, decoderMessage, getAttachment } from './gmail.ts';

const b64 = (t: string) => Buffer.from(t, 'utf8').toString('base64url');
const entete = (name: string, value: string) => ({ name, value });
const message = (payload: object) => decoderMessage({ id: 'm1', payload } as Parameters<typeof decoderMessage>[0]);

const corps = { partId: '0', mimeType: 'text/plain', body: { data: b64('Bonjour, voici la photo.'), size: 24 } };

describe('décodage des pièces jointes', () => {
  it('décrit une pièce (nom, type, taille, partId, attachmentId) sans la télécharger', () => {
    const m = message({
      mimeType: 'multipart/mixed',
      parts: [corps, { partId: '1', mimeType: 'application/pdf', filename: 'bordereau-test.pdf', headers: [entete('Content-Disposition', 'attachment; filename="bordereau-test.pdf"')], body: { attachmentId: 'ANGjdJ_abc-123', size: 48213 } }],
    });
    assert.equal(m.piecesJointes, true);
    assert.deepEqual(m.pieces, [{ cle: '1', nom: 'bordereau-test.pdf', type: 'application/pdf', taille: 48213, attachmentId: 'ANGjdJ_abc-123', enLigne: false, emailJoint: false }]);
    assert.equal(m.texte, 'Bonjour, voici la photo.');
  });

  it('liste une image en ligne avec nom de fichier sans lever le booléen', () => {
    const m = message({
      mimeType: 'multipart/related',
      parts: [corps, { partId: '1', mimeType: 'image/png', filename: 'logo.png', headers: [entete('Content-Disposition', 'inline; filename="logo.png"')], body: { attachmentId: 'idLogo', size: 900 } }],
    });
    assert.equal(m.piecesJointes, false);
    assert.equal(m.pieces?.length, 1);
    assert.equal(m.pieces?.[0]?.enLigne, true);
    assert.equal(m.pieces?.[0]?.nom, 'logo.png');
  });

  it('liste un e-mail joint sans le lire ni descendre dans ses parties', () => {
    const m = message({
      mimeType: 'multipart/mixed',
      parts: [corps, { partId: '1', mimeType: 'message/rfc822', filename: 'transfert.eml', body: { attachmentId: 'idEml', size: 3000 }, parts: [{ partId: '1.1', mimeType: 'text/plain', body: { data: b64('TEXTE DU MESSAGE JOINT') } }] }],
    });
    assert.equal(m.piecesJointes, true);
    assert.equal(m.pieces?.[0]?.emailJoint, true);
    assert.equal(m.pieces?.[0]?.type, 'message/rfc822');
    assert.ok(!m.texte.includes('MESSAGE JOINT'));
  });

  it('une pièce sans nom mais avec attachmentId est listée ; une partie sans attachmentId a attachmentId null', () => {
    const m = message({
      mimeType: 'multipart/mixed',
      parts: [corps, { partId: '2', mimeType: 'application/octet-stream', body: { attachmentId: 'idSansNom', size: 10 } }, { partId: '3', mimeType: 'image/jpeg', filename: 'p.jpg', body: { data: 'AAAA', size: 3 } }],
    });
    assert.deepEqual(m.pieces?.map((p) => [p.cle, p.nom, p.attachmentId]), [['2', '', 'idSansNom'], ['3', 'p.jpg', null]]);
  });

  it('la racine sans partId reçoit la clé « r » ; une taille illisible devient null', () => {
    const m = message({ partId: '', mimeType: 'application/pdf', filename: 'seul.pdf', body: { attachmentId: 'idR', size: -4 } });
    assert.equal(m.pieces?.[0]?.cle, 'r');
    assert.equal(m.pieces?.[0]?.taille, null);
  });

  it('un message sans pièce a une liste vide et le booléen faux', () => {
    const m = message(corps);
    assert.deepEqual(m.pieces, []);
    assert.equal(m.piecesJointes, false);
  });
});

describe('assainirNomPiece : surrogate isolé', () => {
  it('un surrogate isolé est remplacé, le nom reste bien formé', () => {
    const n = assainirNomPiece('ab\ud800c.pdf');
    assert.equal(n.isWellFormed(), true);
    assert.equal(n, 'ab\ufffdc.pdf');
  });
});

describe('assainirNomPiece', () => {
  it('retire séparateurs de chemin, retours de ligne, marques de direction et points initiaux', () => {
    assert.equal(assainirNomPiece('../../etc/passwd'), '_.._etc_passwd');
    assert.equal(assainirNomPiece('a\r\nb.txt'), 'a b.txt');
    assert.equal(assainirNomPiece('fact‮gpj.exe'), 'factgpj.exe');
  });
  it('décode les mots encodés et borne la longueur en gardant l\'extension', () => {
    assert.equal(assainirNomPiece('=?UTF-8?B?cmV2dcOpLnBkZg==?='), 'revué.pdf');
    const long = assainirNomPiece(`${'a'.repeat(400)}.pdf`);
    assert.ok(long.length <= 150 && long.endsWith('.pdf'));
  });
});

describe('getAttachment (lecture seule)', () => {
  const vrai = globalThis.fetch;
  afterEach(() => { globalThis.fetch = vrai; });
  const simuler = (reponse: unknown) => {
    const appels: { url: string; methode: string }[] = [];
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      appels.push({ url: String(url), methode: init?.method ?? 'GET' });
      return new Response(JSON.stringify(reponse), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    return appels;
  };

  it('appelle attachments.get en GET et décode le base64url', async () => {
    const appels = simuler({ size: 5, data: Buffer.from('salut').toString('base64url') });
    const o = await getAttachment('jeton', 'abc123', 'att_9-Z', 1000);
    assert.equal(Buffer.from(o).toString(), 'salut');
    assert.deepEqual(appels, [{ url: 'https://gmail.googleapis.com/gmail/v1/users/me/messages/abc123/attachments/att_9-Z', methode: 'GET' }]);
  });

  it('refuse au-delà du plafond, annoncé ou constaté, avec le code trop_grande', async () => {
    simuler({ size: 2000, data: 'AAAA' });
    await assert.rejects(getAttachment('j', 'm1', 'a1', 1000), (e: { statut: number; code: string }) => e.statut === 413 && e.code === 'trop_grande');
    simuler({ data: 'A'.repeat(4000) });
    await assert.rejects(getAttachment('j', 'm1', 'a1', 1000), (e: { statut: number }) => e.statut === 413);
  });

  it('refuse un identifiant mal formé sans appel réseau', async () => {
    const appels = simuler({ data: 'AAAA' });
    await assert.rejects(getAttachment('j', 'm1', '../x?y=1', 1000), (e: { statut: number }) => e.statut === 400);
    await assert.rejects(getAttachment('j', 'm 1', 'a1', 1000), (e: { statut: number }) => e.statut === 400);
    assert.equal(appels.length, 0);
  });
});

// Route GET /api/piece (lot B) appelée pour de vrai (creerGet) ; seules les lectures brutes sont injectées (fils du dossier, Gmail, session).
// L'appartenance du message au fil et du fil au dossier est jugée par la route : aucune doublure ne la décide.
// Mutants attendus : la recherche du fil parmi ceux du dossier retirée, la recherche du message dans le fil retirée, le plafond annoncé retiré,
// un type ajouté à la liste en ligne, la session non relue : chacun fait échouer ce fichier.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FilGmail, MessageGmail, PieceJointe } from '../../connectors/gmail.ts';
import type { Lecture } from './lecture-directe.ts';
import { PIECE_MAX_OCTETS, valeurEmpreinte } from './pieces-jointes.ts';
import { MORCEAU_OCTETS, creerGet } from './route-piece.ts';
import type { DependancesPiece } from './route-piece.ts';

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const piece = (o: Partial<PieceJointe> = {}): PieceJointe => ({ cle: '1', nom: 'photo-test.png', type: 'image/png', taille: PNG.byteLength, attachmentId: 'att-1', enLigne: false, emailJoint: false, ...o });
const msg = (id: string, pieces: PieceJointe[]): MessageGmail => ({
  id, labelIds: [], date: 1, entetes: {}, de: { nom: '', adresse: 'cliente@exemple.test' }, repondreA: null, a: [], objet: 's', texte: 't', piecesJointes: pieces.length > 0, pieces,
});

interface Espion { lectures: string[]; pieces: string[]; fils: number[]; lecturesFil: string[] }
function monter(o: { fil?: FilGmail; filsDossier?: Record<number, string[]>; adresse?: string; autorise?: boolean; contenu?: Lecture<Uint8Array>; gmail?: Lecture<FilGmail> } = {}) {
  const e: Espion = { lectures: [], pieces: [], fils: [], lecturesFil: [] };
  const fil: FilGmail = o.fil ?? { id: 'filA', messages: [msg('msgA', [piece(), piece({ cle: '2', nom: 'page.html', type: 'text/html', attachmentId: 'att-2' })])], historyId: null } as FilGmail;
  const d: DependancesPiece = {
    session: async () => o.adresse ?? 'equipe@exemple.test',
    autorise: () => o.autorise ?? true,
    filsDuDossier: async (id) => { e.fils.push(id); return (o.filsDossier ?? { 7: ['filA'] })[id] ?? []; },
    lireFil: async (id) => { e.lecturesFil.push(id); return o.gmail ?? { etat: 'ok', valeur: fil }; },
    lirePiece: async (m, a) => { e.pieces.push(`${m}/${a}`); return o.contenu ?? { etat: 'ok', valeur: PNG }; },
  };
  const get = creerGet(d);
  const url = (q: Record<string, string>) => `http://localhost/api/piece?${new URLSearchParams({ dossier: '7', fil: valeurEmpreinte('filA'), message: valeurEmpreinte('msgA'), partie: '1', ...q })}`;
  return { e, appeler: (q: Record<string, string> = {}) => get(new Request(url(q))) };
}

describe('GET /api/piece : accès', () => {
  it('sans session : 401, rien n\'est lu', async () => {
    const { e, appeler } = monter({ adresse: '' });
    assert.equal((await appeler()).status, 401);
    assert.deepEqual([e.fils, e.lecturesFil, e.pieces], [[], [], []]);
  });
  it('adresse hors liste : 401', async () => {
    const { e, appeler } = monter({ autorise: false });
    assert.equal((await appeler()).status, 401);
    assert.equal(e.lecturesFil.length, 0);
  });
  it('entrées mal formées : 400 sans lecture (identifiant brut, partie hors format, dossier non numérique)', async () => {
    const { e, appeler } = monter();
    for (const q of ([{ fil: 'filA' }, { message: 'msgA' }, { partie: '../x' }, { partie: '' }, { dossier: '7x' }, { fil: 'e:ZZZZZZZZZZZZZZZZ' }] as Record<string, string>[])) assert.equal((await appeler(q)).status, 400, JSON.stringify(q));
    assert.equal(e.lecturesFil.length, 0);
  });
});

describe('GET /api/piece : appartenance', () => {
  it('un fil qui n\'est pas du dossier : 404, Gmail non appelé', async () => {
    const { e, appeler } = monter({ filsDossier: { 7: ['autreFil'] } });
    assert.equal((await appeler()).status, 404);
    assert.deepEqual([e.lecturesFil, e.pieces], [[], []]);
  });
  it('un dossier inconnu : 404', async () => {
    const { appeler } = monter();
    assert.equal((await appeler({ dossier: '999' })).status, 404);
  });
  it('un message hors du fil : 404, contenu non lu', async () => {
    const { e, appeler } = monter();
    assert.equal((await appeler({ message: valeurEmpreinte('msgDeLaBoite') })).status, 404);
    assert.equal(e.pieces.length, 0);
  });
  it('une pièce qui n\'existe pas : 404 ; une pièce sans attachmentId : 404', async () => {
    assert.equal((await monter().appeler({ partie: '9' })).status, 404);
    const sans = monter({ fil: { id: 'filA', messages: [msg('msgA', [piece({ attachmentId: null })])], historyId: null } as FilGmail });
    assert.equal((await sans.appeler()).status, 404);
    assert.equal(sans.e.pieces.length, 0);
  });
  it('l\'attachmentId lu est celui de Gmail, jamais celui de la requête', async () => {
    const { e, appeler } = monter();
    assert.equal((await appeler({ attachmentId: 'devine', attachment: 'devine' })).status, 200);
    assert.deepEqual(e.pieces, ['msgA/att-1']);
  });
});

describe('GET /api/piece : contenu et en-têtes', () => {
  it('une image : 200, en ligne, en-têtes sûrs, octets rendus', async () => {
    const r = await monter().appeler();
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('content-security-policy'), 'sandbox');
    assert.equal(r.headers.get('cache-control'), 'private, no-store');
    assert.equal(r.headers.get('content-type'), 'image/png');
    assert.match(r.headers.get('content-disposition')!, /^inline; filename="photo-test.png"/);
    assert.deepEqual(new Uint8Array(await r.arrayBuffer()), PNG);
  });
  it('du HTML joint : jamais en ligne, octet-stream, en pièce', async () => {
    const r = await monter().appeler({ partie: '2' });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'application/octet-stream');
    assert.match(r.headers.get('content-disposition')!, /^attachment/);
  });
  it('un e-mail joint : en pièce', async () => {
    const { appeler } = monter({ fil: { id: 'filA', messages: [msg('msgA', [piece({ type: 'message/rfc822', emailJoint: true, nom: 'transfert.eml' })])], historyId: null } as FilGmail });
    assert.match((await appeler()).headers.get('content-disposition')!, /^attachment/);
  });
  it('?telecharger=1 force la pièce même pour une image', async () => {
    assert.match((await monter().appeler({ telecharger: '1' })).headers.get('content-disposition')!, /^attachment/);
  });
  it('un nom hostile (CRLF) ne casse pas la réponse', async () => {
    const { appeler } = monter({ fil: { id: 'filA', messages: [msg('msgA', [piece({ nom: 'a"\r\nX: y.png' })])], historyId: null } as FilGmail });
    const r = await appeler();
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('x-y'), null);
  });
});

describe('GET /api/piece : plafond et pannes', () => {
  it('taille annoncée au-delà du plafond : 413 sans lire le contenu', async () => {
    const { e, appeler } = monter({ fil: { id: 'filA', messages: [msg('msgA', [piece({ taille: PIECE_MAX_OCTETS + 1 })])], historyId: null } as FilGmail });
    assert.equal((await appeler()).status, 413);
    assert.equal(e.pieces.length, 0);
  });
  it('lecture trop grande côté Gmail : 413 ; contenu constaté trop grand : 413', async () => {
    assert.equal((await monter({ contenu: { etat: 'indisponible', raison: 'erreur', code: 'trop_grande', statut: 413 } }).appeler()).status, 413);
    assert.equal((await monter({ contenu: { etat: 'ok', valeur: { byteLength: PIECE_MAX_OCTETS + 1 } as Uint8Array } }).appeler()).status, 413);
  });
  it('Gmail indisponible : 502 ; non configuré : 503 ; jamais de texte de l\'erreur', async () => {
    const r = await monter({ gmail: { etat: 'indisponible', raison: 'erreur', code: 'x' } }).appeler();
    assert.equal(r.status, 502);
    assert.deepEqual(await r.json(), { etat: 'gmail_indisponible' });
    assert.equal((await monter({ gmail: { etat: 'indisponible', raison: 'non_configure', code: null } }).appeler()).status, 503);
  });
});

describe('GET /api/piece : corps en flux', () => {
  it('une pièce de plusieurs morceaux est rendue en flux, octet pour octet, sans bloc unique', async () => {
    const gros = new Uint8Array(MORCEAU_OCTETS * 2 + 10).map((_, i) => (i === 0 ? 0x89 : i % 251));
    gros.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const { appeler } = monter({ fil: { id: 'filA', messages: [msg('msgA', [piece({ taille: gros.byteLength })])], historyId: null } as FilGmail, contenu: { etat: 'ok', valeur: gros } });
    const r = await appeler();
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-length'), String(gros.byteLength));
    const lecteur = r.body!.getReader();
    const morceaux: Uint8Array[] = [];
    for (;;) { const { done, value } = await lecteur.read(); if (done) break; morceaux.push(value); }
    assert.equal(morceaux.length, 3, 'trois morceaux de 64 Ko au plus');
    assert.ok(morceaux.every((m) => m.byteLength <= MORCEAU_OCTETS));
    assert.deepEqual(Buffer.concat(morceaux), Buffer.from(gros));
  });
});

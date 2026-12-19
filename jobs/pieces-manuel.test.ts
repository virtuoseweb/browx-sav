import { test } from 'node:test';
import assert from 'node:assert/strict';
import { piecesDuManuel } from './pieces-manuel.ts';

const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
const piece = (nom: string, attachmentId: string | null = 'a1') => ({ cle: '1', nom, type: 'application/pdf', taille: 10, attachmentId, enLigne: false, emailJoint: false });

test('sans pièce : rien à joindre', async () => {
  assert.deepEqual(await piecesDuManuel({ id: 'm', pieces: [], piecesJointes: false }, undefined), { ok: true, pieces: [] });
});

test('une facture de l\'application est reprise telle quelle', async () => {
  const r = await piecesDuManuel({ id: 'm', pieces: [piece('Facture-19749-R1.pdf')], piecesJointes: true }, async () => pdf);
  assert.ok(r.ok);
  assert.equal(r.pieces[0]!.nom, 'Facture-19749-R1.pdf');
  assert.equal(r.pieces[0]!.type, 'application/pdf');
});

test('une autre pièce ou un contenu qui n\'est pas un PDF refuse l\'envoi', async () => {
  assert.deepEqual(await piecesDuManuel({ id: 'm', pieces: [piece('photo.jpg')], piecesJointes: true }, async () => pdf), { ok: false, raison: 'brouillon_piece_inconnue' });
  assert.deepEqual(await piecesDuManuel({ id: 'm', pieces: [piece('Facture-1.pdf')], piecesJointes: true }, async () => new Uint8Array([1, 2, 3, 4, 5, 6])), { ok: false, raison: 'brouillon_piece_inconnue' });
  assert.deepEqual(await piecesDuManuel({ id: 'm', pieces: [piece('Facture-1.pdf')], piecesJointes: true }, async () => { throw new Error('x'); }), { ok: false, raison: 'brouillon_piece_illisible' });
  assert.deepEqual(await piecesDuManuel({ id: 'm', pieces: [], piecesJointes: true }, async () => pdf), { ok: false, raison: 'brouillon_piece_illisible' });
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ATTESTATIONS, GUIDES } from '../application/lib/vocabulaire-factures.ts';
import { lireAttestation } from '../application/lib/attestations.ts';
import { documentAdmis, empreintePiece, piecesDuManuel } from './pieces-manuel.ts';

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

// ATTESTATION-EQUIPE-1228 (demandes 826 et 926) : quatre réponses de l'équipe annulées parce que l'attestation proposée par l'application était refusée à l'envoi.
test('chaque attestation que l\'application propose part avec la réponse, à l\'octet près', async () => {
  for (const cle of [...ATTESTATIONS, ...GUIDES]) {
    const { nom, contenu } = lireAttestation(cle, new URL('../templates/', import.meta.url));
    const r = await piecesDuManuel({ id: 'm', pieces: [piece(nom)], piecesJointes: true }, async () => new Uint8Array(contenu));
    assert.equal(r.ok, true, `${cle} : ${JSON.stringify(r).slice(0, 80)}`);
    const modifie = new Uint8Array(contenu);
    modifie[modifie.length - 1] ^= 1;
    assert.equal(documentAdmis(nom, modifie), false, `${cle} modifiée`);
  }
});

// DOCUMENTS-EQUIPE-1228
test('un fichier dont l\'empreinte est gardée part avec son type gardé, jamais celui de Gmail ; un autre contenu refuse', async () => {
  const contenu = new Uint8Array([1, 2, 3]);
  const admises = [{ sha256: empreintePiece(contenu), type: 'image/png', taille: 3 }];
  const b = { id: 'm', pieces: [piece('photo.png')], piecesJointes: true };
  assert.deepEqual(await piecesDuManuel(b, async () => contenu, admises), { ok: true, pieces: [{ nom: 'photo.png', type: 'image/png', contenu }] });
  assert.deepEqual(await piecesDuManuel(b, async () => new Uint8Array([1, 2, 4]), admises), { ok: false, raison: 'brouillon_piece_inconnue' });
  assert.deepEqual(await piecesDuManuel(b, async () => contenu), { ok: false, raison: 'brouillon_piece_inconnue' });
});

// Pièces de la cliente proposées dans les formulaires Futurlog (PIECES-FUTURLOG-1225) : liste, choix posté, cases cochées d'office. Données synthétiques, aucun appel.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FilGmail, MessageGmail } from '../../connectors/gmail.ts';
import { choisirPieces, cleChoix, piecesACocher, piecesDeLaCliente } from './pieces-futurlog.ts';

const BOITE = 'sav@boutique.test';
type P = { cle: string; type?: string; taille?: number | null; enLigne?: boolean; attachmentId?: string | null };
const message = (id: string, de: string, date: number, pieces: P[], labelIds: string[] = []) => ({
  id, date, labelIds, de: { nom: '', adresse: de }, a: [], repondreA: null, objet: 'Colis', texte: 'Texte', piecesJointes: pieces.length > 0,
  pieces: pieces.map((p) => ({ cle: p.cle, nom: `${id}-${p.cle}`, type: p.type ?? 'image/jpeg', taille: p.taille === undefined ? 200_000 : p.taille, attachmentId: p.attachmentId === undefined ? 'a' : p.attachmentId, enLigne: p.enLigne ?? false, emailJoint: false })),
} as unknown as MessageGmail);
const fil = (id: string, messages: MessageGmail[]) => ({ id, messages } as FilGmail);

describe('piecesDeLaCliente', () => {
  it('toutes ses conversations, de la plus ancienne à la plus récente, chaque pièce une fois ; ni les nôtres, ni un brouillon, ni un logo de signature', () => {
    const un = fil('f1', [message('m1', 'cliente@exemple.test', 200, [{ cle: '1', type: 'image/png', taille: 8_821_000 }, { cle: '2', type: 'video/quicktime', taille: 12_000_000 }]), message('m2', BOITE, 300, [{ cle: '1' }], ['SENT'])]);
    const deux = fil('f2', [message('m3', 'cliente@exemple.test', 100, [{ cle: '1' }, { cle: '2', enLigne: true, taille: 4_000 }, { cle: '3', enLigne: true, taille: 90_000 }]), message('m4', 'cliente@exemple.test', 150, [{ cle: '1' }], ['DRAFT'])]);
    const l = piecesDeLaCliente([{ dossierId: 893, fil: un }, { dossierId: 827, fil: deux }, { dossierId: 825, fil: un }], BOITE);
    assert.deepEqual(l.map((p) => [cleChoix(p.choix), p.raison]), [['m3/1', null], ['m3/3', null], ['m1/1', null], ['m1/2', 'format']]);
    assert.match(l[0]!.href, /dossier=827/, 'le lien passe par la demande qui porte la conversation');
    assert.ok(l.every((p) => !p.valeur.includes('m1') && !p.valeur.includes('m3') && !p.href.includes('f1')), 'aucun identifiant Gmail dans la page');
  });
});

describe('choisirPieces', () => {
  const liste = piecesDeLaCliente([{ dossierId: 1, fil: fil('f1', [message('m1', 'c@exemple.test', 1, Array.from({ length: 12 }, (_, i) => ({ cle: String(i + 1), taille: i < 11 ? 100 : 100, type: i === 11 ? 'video/mp4' : 'image/png' })))]) }], BOITE);
  it('empreintes retrouvées, dans l’ordre de la liste ; rien de coché : rien de joint', () => {
    assert.deepEqual(choisirPieces([], null), { ok: true, pieces: [] });
    assert.deepEqual(choisirPieces([liste[1]!.valeur, liste[0]!.valeur], liste), { ok: true, pieces: [{ filId: 'f1', messageGmail: 'm1', partie: '1' }, { filId: 'f1', messageGmail: 'm1', partie: '2' }] });
  });
  it('valeur inconnue, pièce refusée par Futurlog, base muette, plus de dix, trop lourd : tout s’arrête', () => {
    assert.deepEqual(choisirPieces(['e:0000000000000000/1'], liste), { ok: false, code: 'piece_introuvable' });
    assert.deepEqual(choisirPieces([liste[0]!.valeur, liste[11]!.valeur], liste), { ok: false, code: 'piece_introuvable' });
    assert.deepEqual(choisirPieces([liste[0]!.valeur], null), { ok: false, code: 'piece_introuvable' });
    assert.deepEqual(choisirPieces(liste.slice(0, 11).map((p) => p.valeur), liste), { ok: false, code: 'trop_de_pieces' });
    const lourdes = piecesDeLaCliente([{ dossierId: 1, fil: fil('f', [message('m', 'c@exemple.test', 1, ['1', '2', '3', '4', '5'].map((cle) => ({ cle, taille: 9_000_000 })))]) }], BOITE);
    assert.deepEqual(choisirPieces(lourdes.map((p) => p.valeur), lourdes), { ok: false, code: 'pieces_trop_lourdes' });
    assert.equal(piecesACocher(lourdes, new Set(), null).size, 4, 'cochées d’office : jamais plus que ce qu’un message porte');
  });
  it('cochées d’office : ni refusée, ni déjà envoyée dans ce ticket, dix au plus', () => {
    const c = piecesACocher(liste, new Set(['m1/1']), '#15400');
    assert.equal(c.size, 10);
    assert.ok(!c.has(liste[0]!.valeur) && !c.has(liste[11]!.valeur));
    const deux = piecesDeLaCliente([{ dossierId: 1, commande: '#15400', fil: fil('f1', [message('m1', 'c@exemple.test', 1, [{ cle: '1' }])]) }, { dossierId: 2, commande: '#15999', fil: fil('f2', [message('m2', 'c@exemple.test', 2, [{ cle: '1' }])]) },
      { dossierId: 3, commande: null, fil: fil('f3', [message('m3', 'c@exemple.test', 3, [{ cle: '1' }])]) }], BOITE);
    assert.deepEqual([...piecesACocher(deux, new Set(), '#15400')], [deux[0]!.valeur, deux[2]!.valeur], 'une autre commande : listée, jamais cochée');
  });
});

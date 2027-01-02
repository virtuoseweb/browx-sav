// AVIS-PIECES-1225 sur base jetable : chaque pièce lisible d'une cliente est lue une fois, la plus récente d'abord ; en base, des codes seulement ; panne passagère : rien n'est gardé.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import type { FilGmail } from '../connectors/gmail.ts';
import { ouvrir } from '../store/db.ts';
import type { Base } from '../store/db.ts';
import { garderFils } from '../store/fils-gardes.ts';
import { lireAvis } from '../store/avis-pieces.ts';
import { donnerAvisPieces, piecesALire } from './avis-pieces.ts';
import Anthropic from '@anthropic-ai/sdk';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const BOITE = 'sav@boite.test';
const LE = new Date('2026-12-25T10:00:00Z');
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
const CODES = {
  type_piece: 'photo_produit', produit_visible: true, instruction_detectee: false, defaut_visible: 'oui', etiquette_lisible: 'oui', code_barres_concorde: 'sans_objet', attestation_formulaire: 'sans_objet',
  attestation_remplie: 'sans_objet', attestation_signee: 'sans_objet', nom_concordant: 'sans_objet', attestation_datee: 'sans_objet', numero_concordant: 'sans_objet', identite_visible: false,
};
const piece = (cle: string, o: object = {}) => ({ cle, nom: 'IMG_secret.jpg', type: 'image/jpeg', taille: 90_000, attachmentId: `att-${cle}`, enLigne: false, emailJoint: false, ...o });
const message = (id: string, date: number, pieces: object[], adresse = 'cliente@exemple.test', labelIds = ['INBOX']) =>
  ({ id, labelIds, date, entetes: {}, de: { nom: 'Cliente', adresse }, repondreA: null, a: [], objet: 'Colis', texte: 'Voici les photos.', piecesJointes: true, pieces });
const fil = (id: string, messages: object[]) => ({ id, historyId: '1', messages }) as unknown as FilGmail;
const T = LE.getTime();
const FIL = fil('f1', [
  message('m1', T - 7_200_000, [piece('1'), piece('2', { type: 'video/mp4' }), piece('3', { taille: 9_000_000 }), piece('0.1', { enLigne: true, taille: 4_000 })]),
  message('m2', T - 3_600_000, [piece('1.2')]),
  message('m3', T - 1_800_000, [piece('1')], BOITE, ['SENT']),
]);

it('pièces à lire : celles de la cliente, lisibles, la plus récente d’abord ; ni nos envois, ni un logo, ni une vidéo', () => {
  assert.deepEqual(piecesALire(FIL, BOITE).map((p) => `${p.messageId}/${p.cle}`), ['m2/1.2', 'm1/1']);
});

describe('avis donnés par la collecte, sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let lus: string[];
  let reponse: () => unknown;
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate lectures_gardees, fils_gardes, dossiers_fils, dossiers, fils, appels_ia restart identity cascade`;
    lus = [];
    reponse = () => ({ content: [{ type: 'text', text: JSON.stringify(CODES) }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 } });
    await garderFils(base.db, [FIL], LE);
    await base.sql`insert into fils (id, etat) values ('f1', 'AUTO')`;
    const [d] = await base.sql`insert into dossiers (commande, etat, maj_le) values ('#15432', 'AUTO', now()) returning id`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d!.id}, 'f1')`;
  });
  const sources = () => ({
    boite: BOITE, client: { messages: { create: async () => reponse(), countTokens: async () => ({ input_tokens: 1 }) } },
    lireOctets: async (m: string, a: string) => { lus.push(`${m}/${a}`); return JPEG; }, lireFil: async () => FIL,
  });
  const refs = [{ messageId: 'm1', cle: '1' }, { messageId: 'm2', cle: '1.2' }];

  it('chaque pièce lue une fois ; codes seulement en base, jamais le nom du fichier ; un appel compté par pièce', async () => {
    assert.deepEqual(await donnerAvisPieces(base.db, sources(), [], LE), { lues: 2, echecs: 0 });
    assert.deepEqual(lus, ['m2/att-1.2', 'm1/att-1']);
    assert.deepEqual([...(await lireAvis(base.db, refs)).values()], [{ codes: CODES }, { codes: CODES }]);
    const brut = JSON.stringify(await base.sql`select * from lectures_gardees`);
    assert.doesNotMatch(brut, /secret|jpg|exemple\.test/);
    assert.equal(Number((await base.sql`select count(*)::int as n from appels_ia where usage = 'pieces'`)[0]!.n), 2);
    assert.deepEqual(await donnerAvisPieces(base.db, sources(), [], LE), { lues: 0, echecs: 0 });
    assert.equal(lus.length, 2, 'jamais relue');
  });
  it('au plus `max` lectures ; une conversation sans demande n’est jamais lue', async () => {
    assert.deepEqual(await donnerAvisPieces(base.db, sources(), [FIL], LE, 1), { lues: 1, echecs: 0 });
    await base.sql`truncate lectures_gardees`;
    await base.sql`truncate dossiers_fils cascade`;
    assert.deepEqual(await donnerAvisPieces(base.db, sources(), [FIL], LE), { lues: 0, echecs: 0 });
  });
  it('« Lecture des pièces » coupée dans Réglages : aucune pièce ouverte, rien en base ; rouverte, la lecture reprend', async () => {
    await base.sql`insert into parametres (cle, valeur) values ('lecture_pieces_active', 'non') on conflict (cle) do update set valeur = 'non'`;
    try {
      assert.deepEqual(await donnerAvisPieces(base.db, sources(), [FIL], LE), { lues: 0, echecs: 0 });
      assert.deepEqual([lus, (await lireAvis(base.db, refs)).size], [[], 0]);
    } finally { await base.sql`delete from parametres where cle = 'lecture_pieces_active'`; }
    assert.equal((await donnerAvisPieces(base.db, sources(), [FIL], LE)).lues, 2);
  });
  it('panne passagère : rien n’est gardé, reprise à la collecte suivante ; contenu d’un autre format : la raison est gardée', async () => {
    reponse = () => { throw new Anthropic.APIConnectionError({ message: 'coupure' }); };
    assert.deepEqual(await donnerAvisPieces(base.db, sources(), [], LE), { lues: 0, echecs: 2 });
    assert.equal((await lireAvis(base.db, refs)).size, 0);
    assert.deepEqual(await donnerAvisPieces(base.db, { ...sources(), lireOctets: async () => new Uint8Array([1, 2, 3, 4]) }, [], LE), { lues: 2, echecs: 0 });
    assert.deepEqual([...(await lireAvis(base.db, refs)).values()], [{ nonLue: 'format' }, { nonLue: 'format' }]);
  });
});

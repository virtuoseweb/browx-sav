// Messages de l'équipe à Futurlog (FIL-FUTURLOG-1218) : règles pures du texte, puis, sur base jetable locale (SAV_TEST_DATABASE_URL), intention, porte des
// envois de l'équipe, un appel par ligne, issue sûre ou ambiguë jamais rejouée, retrait avant le passage. Données synthétiques ; aucun appel réseau.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { ErreurFuturlog } from '../connectors/futurlog.ts';
import { ouvrir } from '../store/db.ts';
import type { Base } from '../store/db.ts';
import { annulerTicketManuel, controlerDemande, demanderTicketManuel, filsDeLaCliente, piecesEnvoyees, tablePiecesPresente, ticketsManuelsDuDossier } from '../store/tickets-manuels.ts';
import { ErreurGmail } from '../connectors/gmail.ts';
import { envoyerTicketsManuels, relirePieces } from './tickets-manuels.ts';
import type { OutilsTicketsManuels } from './tickets-manuels.ts';

describe('messages de l’équipe à Futurlog : règles du texte', () => {
  it('nouveau ticket : commande #12345 et sujet ; réponse : n° de ticket ; texte non vide, borné, sans caractère de contrôle', () => {
    const base = { dossierId: 1, auteur: 'a@b.fr' };
    assert.deepEqual(controlerDemande({ ...base, texte: '  Bonjour\r\nmerci  ', commande: '#15400', sujet: ' Colis   bloqué ' }), { ok: true, texte: 'Bonjour\nmerci', sujet: 'Colis bloqué' });
    assert.deepEqual(controlerDemande({ ...base, texte: 'x', ticketCible: '106613' }), { ok: true, texte: 'x', sujet: null });
    assert.deepEqual(controlerDemande({ ...base, texte: ' ', ticketCible: '1' }), { ok: false, code: 'texte_vide' });
    assert.deepEqual(controlerDemande({ ...base, texte: 'x', commande: '15400', sujet: 's' }), { ok: false, code: 'commande_invalide' });
    assert.deepEqual(controlerDemande({ ...base, texte: 'x', commande: '#15400', sujet: '' }), { ok: false, code: 'sujet_vide' });
    assert.deepEqual(controlerDemande({ ...base, texte: 'x', ticketCible: '12a' }), { ok: false, code: 'ticket_invalide' });
    assert.deepEqual(controlerDemande({ ...base, texte: 'a\u0007', ticketCible: '1' }), { ok: false, code: 'texte_caracteres' });
    assert.deepEqual(controlerDemande({ ...base, texte: 'a'.repeat(5001), ticketCible: '1' }), { ok: false, code: 'texte_trop_long' });
  });
});

// PIECES-FUTURLOG-1225 : relecture des pièces choisies, avant tout appel à Futurlog.
const JPEG = (n = 40) => Uint8Array.from([0xff, 0xd8, 0xff, ...new Array<number>(n).fill(1)]);
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
const choix = (messageGmail: string, partie = '1', filId = 'fil1') => ({ filId, messageGmail, partie });
const fauxGmail = (contenus: Record<string, Uint8Array | Error>, o: { filEnPanne?: boolean } = {}) => {
  const lectures: string[] = [];
  return {
    lectures,
    async lireFil(id: string) {
      lectures.push(`fil:${id}`);
      if (o.filEnPanne) throw new ErreurGmail(503, 'panne', 'panne');
      const cles = Object.keys(contenus).map((c) => c.split('/') as [string, string]);
      return { messages: [...new Set(cles.map(([m]) => m))].map((m) => ({ id: m, pieces: cles.filter(([x]) => x === m).map(([, p]) => ({ cle: p, attachmentId: `a-${m}/${p}`, emailJoint: false })) })) } as never;
    },
    async lirePiece(m: string, a: string, max: number) {
      lectures.push(`piece:${m}:${max}`);
      const c = contenus[a.slice(2)]!;
      if (c instanceof Error) throw c;
      return c;
    },
  };
};
describe('relirePieces', () => {
  it('format lu dans le contenu, nom généré dans l’ordre choisi, un fil lu une seule fois', async () => {
    const g = fauxGmail({ 'm1/1': PNG, 'm2/1': JPEG() });
    const r = await relirePieces([choix('m2'), choix('m1')], g);
    assert.ok(Array.isArray(r));
    assert.deepEqual(r.map((p) => p.nom), ['piece-1.jpg', 'piece-2.png']);
    assert.deepEqual(g.lectures, ['fil:fil1', 'piece:m2:10000000', 'piece:m1:10000000']);
  });
  it('absente, illisible, vidéo déguisée, trop lourde, sans accès Gmail : la raison, jamais une liste incomplète', async () => {
    assert.deepEqual(await relirePieces([choix('m9')], fauxGmail({ 'm1/1': PNG })), { raison: 'absente' });
    assert.deepEqual(await relirePieces([choix('m1')], fauxGmail({ 'm1/1': PNG }, { filEnPanne: true })), { raison: 'illisible' });
    assert.deepEqual(await relirePieces([choix('m1'), choix('m2')], fauxGmail({ 'm1/1': PNG, 'm2/1': new Uint8Array([0, 0, 0, 1]) })), { raison: 'format' });
    assert.deepEqual(await relirePieces([choix('m1')], fauxGmail({ 'm1/1': new ErreurGmail(413, 'trop grande', 'trop_grande') })), { raison: 'taille' });
    assert.deepEqual(await relirePieces([choix('m1')], {}), { raison: 'illisible' });
    assert.deepEqual(await relirePieces(['1', '2', '3', '4'].map((p) => choix('m1', p)), fauxGmail(Object.fromEntries(['1', '2', '3', '4'].map((p) => [`m1/${p}`, JPEG(9_900_000)])))), { raison: 'total' });
    assert.deepEqual(await relirePieces([], {}), []);
  });
});

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;

describe('messages de l’équipe à Futurlog, sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let dossier: number;
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate tickets_manuels, parametres restart identity cascade`;
    const [d] = await base.sql`insert into dossiers (demandeur_hache, flux, commande) values (${'b'.repeat(64)}, 'flux_1', '#15400') returning id`;
    dossier = d!.id;
  });
  const ouvrirEnvois = () => base.sql`insert into parametres (cle, valeur) values ('envoi_manuel_actif', 'oui') on conflict (cle) do update set valeur = 'oui'`;
  const faux = (o: { refus?: ErreurFuturlog; panne?: Error } = {}) => {
    const appels: string[] = [];
    const outils: OutilsTicketsManuels = {
      async creerTicket(d) { appels.push(`creer:${d.commande}:${d.sujet}:${d.message}`); if (o.refus) throw o.refus; if (o.panne) throw o.panne; return { ticket: '200001', logId: 7 }; },
      async repondreTicket(t, m) { appels.push(`repondre:${t}:${m}`); if (o.refus) throw o.refus; if (o.panne) throw o.panne; return { logId: 8 }; },
    };
    return { outils, appels };
  };

  it('envois de l’équipe coupés (défaut) : rien ne part, la ligne attend ; ouverts : un appel par ligne, n° gardé ; relancé : rien de plus', async () => {
    assert.deepEqual(await demanderTicketManuel(base.db, { dossierId: dossier, auteur: 'equipe@brow.test', texte: 'Pouvez-vous vérifier ?', commande: '#15400', sujet: 'Colis bloqué' }), { ok: true, id: 1 });
    assert.deepEqual(await demanderTicketManuel(base.db, { dossierId: dossier, auteur: 'equipe@brow.test', texte: 'Merci', ticketCible: '106613' }), { ok: true, id: 2 });
    const f = faux();
    assert.deepEqual(await envoyerTicketsManuels(base.db, f.outils, () => {}), {});
    assert.equal(f.appels.length, 0);
    await ouvrirEnvois();
    assert.deepEqual(await envoyerTicketsManuels(base.db, f.outils, () => {}), { tickets_manuels_envoyes: 2 });
    assert.deepEqual(f.appels, ['creer:#15400:Colis bloqué:Pouvez-vous vérifier ?', 'repondre:106613:Merci']);
    const lus = await ticketsManuelsDuDossier(base.db, dossier);
    assert.deepEqual(lus.map((t) => [t.statut, t.ticketFuturlog]).sort(), [['envoye', '106613'], ['envoye', '200001']]);
    assert.deepEqual(await envoyerTicketsManuels(base.db, f.outils, () => {}), {});
    assert.equal(f.appels.length, 2);
  });

  it('refus sûr : `echec` ; issue inconnue : `ambigu`, jamais rejouée ; double demande refusée ; retrait possible seulement avant le passage', async () => {
    await ouvrirEnvois();
    await demanderTicketManuel(base.db, { dossierId: dossier, auteur: 'e', texte: 'a', ticketCible: '1' });
    assert.deepEqual(await demanderTicketManuel(base.db, { dossierId: dossier, auteur: 'e', texte: 'b', ticketCible: '1' }), { ok: false, code: 'deja_planifie' });
    assert.deepEqual(await envoyerTicketsManuels(base.db, faux({ refus: new ErreurFuturlog(200, 'refus', 'E_TICKET_CLOSED') }).outils, () => {}), { tickets_manuels_echec: 1 });
    await demanderTicketManuel(base.db, { dossierId: dossier, auteur: 'e', texte: 'c', ticketCible: '1' });
    const p = faux({ panne: new ErreurFuturlog(0, 'coupure', 'ticket_ambigu') });
    assert.deepEqual(await envoyerTicketsManuels(base.db, p.outils, () => {}), { tickets_manuels_ambigu: 1 });
    assert.deepEqual(await envoyerTicketsManuels(base.db, p.outils, () => {}), {}, 'ambigu : jamais rejoué');
    const { id } = (await demanderTicketManuel(base.db, { dossierId: dossier, auteur: 'e', texte: 'd', ticketCible: '1' })) as { id: number };
    assert.equal(await annulerTicketManuel(base.db, id, dossier, 'e'), true);
    assert.equal(await annulerTicketManuel(base.db, id, dossier, 'e'), false, 'déjà retirée');
    const lus = await ticketsManuelsDuDossier(base.db, dossier);
    assert.deepEqual(lus.map((t) => [t.texte, t.statut, t.detail]).sort(), [['a', 'echec', 'refus:E_TICKET_CLOSED'], ['c', 'ambigu', 'ambigu:ticket_ambigu'], ['d', 'annule', null]]);
  });

  it('PIECES-FUTURLOG-1225 : message et pièces partent ensemble ; une pièce illisible : rien ne part, `echec` avec sa raison', async () => {
    await ouvrirEnvois();
    const recus: { ticket: string; pieces: string[] }[] = [];
    const outils = (g: ReturnType<typeof fauxGmail>): OutilsTicketsManuels => ({
      lireFil: g.lireFil, lirePiece: g.lirePiece,
      async creerTicket(d) { recus.push({ ticket: 'nouveau', pieces: d.pieces.map((p) => p.nom) }); return { ticket: '200002', logId: null }; },
      async repondreTicket(ticket, _m, pieces) { recus.push({ ticket, pieces: pieces.map((p) => p.nom) }); return { logId: null }; },
    });
    await demanderTicketManuel(base.db, { dossierId: dossier, auteur: 'e', texte: 'Voici les photos', ticketCible: '113', pieces: [choix('m2'), choix('m1')] });
    await demanderTicketManuel(base.db, { dossierId: dossier, auteur: 'e', texte: 'Produit cassé', commande: '#15400', sujet: 'Cassé', pieces: [choix('m1')] });
    await demanderTicketManuel(base.db, { dossierId: dossier, auteur: 'e', texte: 'Sans pièce', ticketCible: '114' });
    assert.deepEqual(await envoyerTicketsManuels(base.db, outils(fauxGmail({ 'm1/1': PNG, 'm2/1': JPEG() })), () => {}), { tickets_manuels_pieces: 3, tickets_manuels_envoyes: 3 });
    assert.deepEqual(recus, [{ ticket: '113', pieces: ['piece-1.jpg', 'piece-2.png'] }, { ticket: 'nouveau', pieces: ['piece-1.png'] }, { ticket: '114', pieces: [] }]);
    assert.deepEqual((await ticketsManuelsDuDossier(base.db, dossier)).map((t) => [t.texte, t.pieces]).sort(), [['Produit cassé', 1], ['Sans pièce', 0], ['Voici les photos', 2]]);
    assert.deepEqual([...(await piecesEnvoyees(base.db, ['113', '200002', '114']))].map(([t, s]) => [t, [...s].sort()]).sort(), [['113', ['m1/1', 'm2/1']], ['200002', ['m1/1']]]);

    await demanderTicketManuel(base.db, { dossierId: dossier, auteur: 'e', texte: 'Autre photo', ticketCible: '113', pieces: [choix('m1'), choix('m9')] });
    assert.deepEqual(await envoyerTicketsManuels(base.db, outils(fauxGmail({ 'm1/1': PNG })), () => {}), { tickets_manuels_piece_refusee: 1 });
    assert.equal(recus.length, 3, 'aucun appel à Futurlog');
    const refuse = (await ticketsManuelsDuDossier(base.db, dossier)).find((t) => t.texte === 'Autre photo')!;
    assert.deepEqual([refuse.statut, refuse.detail], ['echec', 'piece:absente']);
    assert.deepEqual(await demanderTicketManuel(base.db, { dossierId: dossier, auteur: 'e', texte: 'x', ticketCible: '1', pieces: Array.from({ length: 11 }, (_, i) => choix('m1', String(i + 1))) }), { ok: false, code: 'trop_de_pieces' });
    await assert.rejects(demanderTicketManuel(base.db, { dossierId: dossier, auteur: 'e', texte: 'mal formée', ticketCible: '2', pieces: [choix('m1', 'pas une partie')] }));
    assert.ok(!(await ticketsManuelsDuDossier(base.db, dossier)).some((t) => t.texte === 'mal formée'), 'pièce refusée par la base : le message n’est pas gardé non plus');
  });

  it('PIECES-FUTURLOG-1225 : conversations de la cliente : la demande lue, puis ses autres demandes récentes ; jamais une autre cliente', async () => {
    await base.sql`truncate dossiers_fils, fils restart identity cascade`;
    const [autre] = await base.sql`insert into dossiers (demandeur_hache) values (${'b'.repeat(64)}) returning id`;
    const [etrangere] = await base.sql`insert into dossiers (demandeur_hache) values (${'c'.repeat(64)}) returning id`;
    for (const f of ['fa', 'fb', 'fc', 'fd'])
      await base.sql`insert into fils (id, dernier_message_le) values (${f}, ${new Date(Date.now() - (f === 'fd' ? 90 * 24 : f === 'fa' ? 1 : 2) * 3_600_000).toISOString()})`;
    for (const [d, f] of [[dossier, 'fa'], [autre!.id, 'fa'], [autre!.id, 'fb'], [autre!.id, 'fd'], [etrangere!.id, 'fc']] as const) await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d}, ${f})`;
    assert.deepEqual(await filsDeLaCliente(base.db, dossier), [{ dossierId: dossier, filId: 'fa', commande: '#15400' }, { dossierId: autre!.id, filId: 'fb', commande: null }]);
    assert.equal(await tablePiecesPresente(base.db), true);
  });

  it('sans accès Futurlog : compté, la ligne attend', async () => {
    await ouvrirEnvois();
    await demanderTicketManuel(base.db, { dossierId: dossier, auteur: 'e', texte: 'a', ticketCible: '1' });
    assert.deepEqual(await envoyerTicketsManuels(base.db, null, () => {}), { tickets_manuels_sans_acces: 1 });
    assert.equal((await ticketsManuelsDuDossier(base.db, dossier))[0]!.statut, 'planifie');
  });
});

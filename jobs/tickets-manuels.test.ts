// Messages de l'équipe à Futurlog (FIL-FUTURLOG-1218) : règles pures du texte, puis, sur base jetable locale (SAV_TEST_DATABASE_URL), intention, porte des
// envois de l'équipe, un appel par ligne, issue sûre ou ambiguë jamais rejouée, retrait avant le passage. Données synthétiques ; aucun appel réseau.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { ErreurFuturlog } from '../connectors/futurlog.ts';
import { ouvrir } from '../store/db.ts';
import type { Base } from '../store/db.ts';
import { annulerTicketManuel, controlerDemande, demanderTicketManuel, ticketsManuelsDuDossier } from '../store/tickets-manuels.ts';
import { envoyerTicketsManuels } from './tickets-manuels.ts';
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

  it('sans accès Futurlog : compté, la ligne attend', async () => {
    await ouvrirEnvois();
    await demanderTicketManuel(base.db, { dossierId: dossier, auteur: 'e', texte: 'a', ticketCible: '1' });
    assert.deepEqual(await envoyerTicketsManuels(base.db, null, () => {}), { tickets_manuels_sans_acces: 1 });
    assert.equal((await ticketsManuelsDuDossier(base.db, dossier))[0]!.statut, 'planifie');
  });
});

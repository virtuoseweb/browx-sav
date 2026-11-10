import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ENTETE_MESSAGE, PREFIXE_SUJET, REPONSE_FERMETURE, executerTicketTest, lireArguments, preparerTicketTest } from './ticket-essai.ts';
import type { DependancesTicketTest } from './ticket-essai.ts';
import { ErreurModele } from '../core/modeles.ts';
import { ErreurFuturlog } from '../connectors/futurlog.ts';
import type { ExpeditionFuturlog } from '../connectors/futurlog.ts';

// Valeurs fictives ; aucun appel Futurlog ni base : dépendances injectées.
const expedition = (transporteur: string, colis = 1): ExpeditionFuturlog => ({
  numero: '#15400', etat: null, codeEtat: 90, lignesCommande: null,
  colis: Array.from({ length: colis }, (_, i) => ({
    transporteur, numeroSuivi: `SUIVI${i}`, urlSuivi: null, dateExpedition: '2026-11-03', etat: null, codeEtat: 90, lignes: null,
  })),
});

describe('arguments', () => {
  it('--type F1|F3, --commande #NNNNN, --confirmer ; F3 exige date et signature saisies', () => {
    assert.deepEqual(lireArguments(['--type', 'F1', '--commande', '#15400']),
      { type: 'F1', commande: '#15400', confirmer: false, dateLivraison: null, signature: null });
    assert.deepEqual(lireArguments(['--type', 'F3', '--commande', '#15400', '--date-livraison', '2026-11-03', '--signature', 'sans', '--confirmer']),
      { type: 'F3', commande: '#15400', confirmer: true, dateLivraison: '2026-11-03', signature: 'sans' });
    for (const argv of [
      ['--type', 'F2', '--commande', '#15400'], ['--type', 'F1', '--commande', '15400'], ['--type', 'F1'],
      ['--type', 'F3', '--commande', '#15400', '--date-livraison', '03/11/2026', '--signature', 'sans'],
      ['--type', 'F3', '--commande', '#15400', '--date-livraison', '2026-11-03', '--signature', 'peut-etre'],
    ]) assert.throws(() => lireArguments(argv), /usage|argument/, argv.join(' '));
  });
});

describe('ticket préparé', () => {
  it('F1 : sujet préfixé, message qui commence par l\'avertissement puis le modèle rendu, aucune pièce', () => {
    const t = preparerTicketTest(lireArguments(['--type', 'F1', '--commande', '#15400']), [expedition('CPR_72A')]);
    assert.equal(t.sujet, `${PREFIXE_SUJET}15400 - Où est le colis ?`);
    assert.equal(PREFIXE_SUJET, 'TEST SAV automatique · ne pas traiter · ');
    assert.equal(t.message, `${ENTETE_MESSAGE}\n\n15400 - Où est le colis ? FAIRE UNE RECLAMATION, merci.\n\nNuméro de commande : 15400\nN° de suivi : SUIVI0`);
    assert.equal(ENTETE_MESSAGE, 'TICKET DE TEST DU SAV AUTOMATIQUE BROW.X : NE PAS TRAITER. Merci de le fermer sans aucune action.');
    assert.deepEqual(t.pieces, []);
    assert.equal(t.commande, '#15400');
  });

  it('F3 : attestation vierge choisie par transporteur, jamais une pièce de client ; date et signature dans le texte', () => {
    const a = lireArguments(['--type', 'F3', '--commande', '#15400', '--date-livraison', '2026-11-03', '--signature', 'avec']);
    const t = preparerTicketTest(a, [expedition('GLS_DEU')]);
    assert.deepEqual(t.pieces.map((p) => p.nom), ['attestation-non-reception-gls.pdf']);
    assert.equal(Buffer.from(t.pieces[0]!.contenu.subarray(0, 4)).toString('latin1'), '%PDF');
    assert.match(t.message, /\nDate de livraison indiquée : 2026-11-03\nLivraison avec ou sans signature : avec signature\n/);
    assert.throws(() => preparerTicketTest(a, [expedition('MRE_24R')]), (e: ErreurModele) => e.detail === 'piece_refusee:livre_non_recu_mondial_relay');
  });

  it('commande absente de Futurlog ou à plusieurs colis : refus', () => {
    const a = lireArguments(['--type', 'F1', '--commande', '#15400']);
    assert.throws(() => preparerTicketTest(a, []), /colis unique/);
    assert.throws(() => preparerTicketTest(a, [expedition('CPR_72A', 2)]), /colis unique/);
  });
});

describe('exécution confirmée', () => {
  function faux(o: { reserve?: boolean; creer?: () => Promise<{ ticket: string; logId: number | null }>; repondre?: () => Promise<{ logId: number | null }> } = {}) {
    const journal: string[] = [];
    const d: DependancesTicketTest = {
      async reserver(commande, type) {
        journal.push(`reserver:${commande}:${type}`);
        return o.reserve ?? true;
      },
      async resultat(commande, type, r) {
        journal.push(`resultat:${r}`);
      },
      async liberer(commande, type) {
        journal.push(`liberer:${commande}:${type}`);
      },
      async creer(t) {
        journal.push(`creer:${t.sujet.slice(0, 4)}`);
        return o.creer ? o.creer() : { ticket: '555', logId: 1 };
      },
      async enregistrer(l) {
        journal.push(`enregistrer:${l.ticketFuturlog}:${l.codeAction}:${l.commande}`);
      },
      async repondre(ticket, message) {
        journal.push(`repondre:${ticket}:${message === REPONSE_FERMETURE}`);
        return o.repondre ? o.repondre() : { logId: 2 };
      },
      async marquer(ticket, statut) {
        journal.push(`marquer:${ticket}:${statut}`);
      },
    };
    return { d, journal };
  }
  const t = () => preparerTicketTest(lireArguments(['--type', 'F1', '--commande', '#15400', '--confirmer']), [expedition('CPR_72A')]);

  it('intention écrite avant l\'appel, ticket enregistré avant la réponse de fermeture', async () => {
    const f = faux();
    assert.deepEqual(await executerTicketTest(t(), f.d), { ticket: '555', logId: 1, reponse: 'fermeture_demandee' });
    assert.deepEqual(f.journal, [
      'reserver:#15400:F1', 'creer:TEST', 'resultat:ticket:555', 'enregistrer:555:F1:#15400', 'repondre:555:true', 'marquer:555:fermeture_demandee',
    ]);
  });

  it('un ticket de test déjà tenté pour (commande, type) : aucun appel', async () => {
    const f = faux({ reserve: false });
    await assert.rejects(executerTicketTest(t(), f.d), /déjà tenté/);
    assert.deepEqual(f.journal, ['reserver:#15400:F1']);
  });

  it('création ambiguë : réservation gardée ; refus certain : réservation libérée ; réponse en échec : ticket gardé', async () => {
    const f = faux({ creer: async () => { throw new ErreurFuturlog(0, 'x', 'ticket_ambigu'); } });
    await assert.rejects(executerTicketTest(t(), f.d), (e: ErreurFuturlog) => e.code === 'ticket_ambigu');
    assert.deepEqual(f.journal, ['reserver:#15400:F1', 'creer:TEST', 'resultat:echec:ticket_ambigu']);
    const h = faux({ creer: async () => { throw new ErreurFuturlog(200, 'x', 'E_SUPPORT_NOT_ACTIVATED'); } });
    await assert.rejects(executerTicketTest(t(), h.d), (e: ErreurFuturlog) => e.code === 'E_SUPPORT_NOT_ACTIVATED');
    assert.deepEqual(h.journal, ['reserver:#15400:F1', 'creer:TEST', 'liberer:#15400:F1']);
    const g = faux({ repondre: async () => { throw new ErreurFuturlog(200, 'x', 'E_UNKNOWN_SUPPORT_REQUEST'); } });
    assert.equal((await executerTicketTest(t(), g.d)).reponse, 'reponse_en_echec:E_UNKNOWN_SUPPORT_REQUEST');
    assert.equal(g.journal.at(-1), 'marquer:555:reponse_en_echec:E_UNKNOWN_SUPPORT_REQUEST');
  });
});

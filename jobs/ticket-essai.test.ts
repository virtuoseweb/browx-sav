import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
  it('--type F1|F3, --commande #NNNNN, --confirmer ; F3 exige --type-reel-autorise, date et signature saisies', () => {
    assert.deepEqual(lireArguments(['--type', 'F1', '--commande', '#15400']),
      { type: 'F1', commande: '#15400', confirmer: false, dateLivraison: null, signature: null });
    assert.deepEqual(lireArguments([
      '--type', 'F3', '--commande', '#15400', '--date-livraison', '2026-11-03', '--signature', 'sans', '--type-reel-autorise', '--confirmer',
    ]), { type: 'F3', commande: '#15400', confirmer: true, dateLivraison: '2026-11-03', signature: 'sans' });
    for (const argv of [
      ['--type', 'F2', '--commande', '#15400'], ['--type', 'F1', '--commande', '15400'], ['--type', 'F1'],
      ['--type', 'F3', '--commande', '#15400', '--date-livraison', '03/11/2026', '--signature', 'sans', '--type-reel-autorise'],
      ['--type', 'F3', '--commande', '#15400', '--date-livraison', '2026-11-03', '--signature', 'peut-etre', '--type-reel-autorise'],
    ]) assert.throws(() => lireArguments(argv), /usage|argument/, argv.join(' '));
  });

  it('seul F1 part par défaut : F3 refusé sans --type-reel-autorise, même en aperçu ; F2, F4, F5 refusés même avec', () => {
    const f3 = ['--type', 'F3', '--commande', '#15400', '--date-livraison', '2026-11-03', '--signature', 'sans'];
    for (const argv of [f3, [...f3, '--confirmer']]) assert.throws(() => lireArguments(argv), /^Error: argument --type F3 refusé sans --type-reel-autorise/);
    for (const type of ['F2', 'F4', 'F5']) {
      assert.throws(() => lireArguments(['--type', type, '--commande', '#15400', '--type-reel-autorise', '--confirmer']), /argument --type invalide/);
    }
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
    const a = lireArguments(['--type', 'F3', '--commande', '#15400', '--date-livraison', '2026-11-03', '--signature', 'avec', '--type-reel-autorise']);
    const t = preparerTicketTest(a, [expedition('GLS_DEU')]);
    assert.deepEqual(t.pieces.map((p) => p.nom), ['attestation-non-reception-gls.pdf']);
    assert.equal(Buffer.from(t.pieces[0]!.contenu.subarray(0, 4)).toString('latin1'), '%PDF');
    assert.match(t.message, /\nDate de livraison indiquée : 2026-11-03\nLivraison avec ou sans signature : avec signature\n/);
    assert.deepEqual(preparerTicketTest(a, [expedition('MRE_24R')]).pieces.map((p) => p.nom), ['attestation-non-reception-generique.pdf']);
    assert.deepEqual(preparerTicketTest(a, [expedition('DPD_CLA')]).pieces.map((p) => p.nom), ['attestation-non-reception-dpd.pdf']);
    assert.throws(() => preparerTicketTest(a, [expedition('ENL_COL')]), (e: ErreurModele) => e.detail === 'piece_refusee:transporteur_inconnu');
  });

  it('commande absente de Futurlog ou à plusieurs colis : refus', () => {
    const a = lireArguments(['--type', 'F1', '--commande', '#15400']);
    assert.throws(() => preparerTicketTest(a, []), /colis unique/);
    assert.throws(() => preparerTicketTest(a, [expedition('CPR_72A', 2)]), /colis unique/);
  });
});

describe('exécution confirmée', () => {
  function faux(o: {
    reserve?: boolean; creer?: () => Promise<{ ticket: string; logId: number | null }>; repondre?: () => Promise<{ logId: number | null }>;
    resultat?: () => Promise<void>; enregistrer?: () => Promise<void>;
  } = {}) {
    const journal: string[] = [];
    const d: DependancesTicketTest = {
      async reserver(commande, type) {
        journal.push(`reserver:${commande}:${type}`);
        return o.reserve ?? true;
      },
      async resultat(commande, type, r) {
        journal.push(`resultat:${r}`);
        await o.resultat?.();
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
        await o.enregistrer?.();
      },
      async repondre(ticket, message) {
        journal.push(`repondre:${ticket}:${message === REPONSE_FERMETURE}`);
        return o.repondre ? o.repondre() : { logId: 2 };
      },
      async marquer(ticket, statut) {
        journal.push(`marquer:${ticket}:${statut}`);
      },
    };
    return { d, journal, ecrire: (ligne: string) => journal.push(`journal:${ligne}`) };
  }
  const t = () => preparerTicketTest(lireArguments(['--type', 'F1', '--commande', '#15400', '--confirmer']), [expedition('CPR_72A')]);

  it('intention écrite avant l\'appel, n° imprimé dès la création, ticket enregistré avant la réponse de fermeture', async () => {
    const f = faux();
    assert.deepEqual(await executerTicketTest(t(), f.d, f.ecrire), { ticket: '555', logId: 1, reponse: 'fermeture_demandee' });
    assert.deepEqual(f.journal, [
      'reserver:#15400:F1', 'creer:TEST', 'journal:Ticket 555 créé (LogId 1)', 'resultat:ticket:555', 'enregistrer:555:F1:#15400',
      'repondre:555:true', 'marquer:555:fermeture_demandee',
    ]);
  });

  it('écriture en base en échec après la création : n° déjà imprimé, fermeture demandée quand même, puis l\'erreur remonte', async () => {
    const panne = new Error('base coupée');
    const f = faux({ enregistrer: async () => { throw panne; } });
    await assert.rejects(executerTicketTest(t(), f.d, f.ecrire), (e) => e === panne);
    assert.equal(f.journal[2], 'journal:Ticket 555 créé (LogId 1)');
    assert.ok(f.journal.includes('repondre:555:true'));
    assert.ok(f.journal.indexOf('repondre:555:true') > f.journal.indexOf('enregistrer:555:F1:#15400'));
    const g = faux({ resultat: async () => { throw panne; } });
    await assert.rejects(executerTicketTest(t(), g.d, g.ecrire), (e) => e === panne);
    assert.ok(g.journal.includes('enregistrer:555:F1:#15400') && g.journal.includes('repondre:555:true'));
  });

  it('création ambiguë : LogId imprimé tout de suite ; une écriture en base en échec ne masque pas l\'erreur d\'origine', async () => {
    const ambigu = new ErreurFuturlog(0, 'x', 'ticket_ambigu', 77);
    const f = faux({ creer: async () => { throw ambigu; }, resultat: async () => { throw new Error('base coupée'); } });
    await assert.rejects(executerTicketTest(t(), f.d, f.ecrire), (e) => e === ambigu);
    assert.equal(f.journal[2], 'journal:Création du ticket F1 pour #15400 sans résultat connu (LogId 77) : vérifier dans MyFuturLog, ne pas relancer');
    assert.ok(!f.journal.some((l) => l.startsWith('repondre')));
  });

  it('le CLI ne migre pas : il exige intentions_action et tickets_test', () => {
    const source = readFileSync(new URL('./ticket-essai.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /appliquerMigrations|from '\.\.\/store\/migrer\.ts'/);
    assert.match(source, /exigerTables\(base\.sql, \['intentions_action', 'tickets_test'\]\)/);
  });

  it('un ticket de test déjà tenté pour (commande, type) : aucun appel', async () => {
    const f = faux({ reserve: false });
    await assert.rejects(executerTicketTest(t(), f.d, () => {}), /déjà tenté/);
    assert.deepEqual(f.journal, ['reserver:#15400:F1']);
  });

  it('création ambiguë : réservation gardée ; refus certain : réservation libérée ; réponse en échec : ticket gardé', async () => {
    const f = faux({ creer: async () => { throw new ErreurFuturlog(0, 'x', 'ticket_ambigu'); } });
    await assert.rejects(executerTicketTest(t(), f.d, () => {}), (e: ErreurFuturlog) => e.code === 'ticket_ambigu');
    assert.deepEqual(f.journal, ['reserver:#15400:F1', 'creer:TEST', 'resultat:echec:ticket_ambigu']);
    const h = faux({ creer: async () => { throw new ErreurFuturlog(200, 'x', 'E_SUPPORT_NOT_ACTIVATED'); } });
    await assert.rejects(executerTicketTest(t(), h.d, () => {}), (e: ErreurFuturlog) => e.code === 'E_SUPPORT_NOT_ACTIVATED');
    assert.deepEqual(h.journal, ['reserver:#15400:F1', 'creer:TEST', 'liberer:#15400:F1']);
    const g = faux({ repondre: async () => { throw new ErreurFuturlog(200, 'x', 'E_UNKNOWN_SUPPORT_REQUEST'); } });
    assert.equal((await executerTicketTest(t(), g.d, () => {})).reponse, 'reponse_en_echec:E_UNKNOWN_SUPPORT_REQUEST');
    assert.equal(g.journal.at(-1), 'marquer:555:reponse_en_echec:E_UNKNOWN_SUPPORT_REQUEST');
  });
});

// Rangs d'un fil pour les simulations (jobs/ombre-rangs.ts) : sans base ni réseau, fils synthétiques.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import { couperAvantReponse } from './entree.ts';
import { RANG_MAX } from '../store/schema-simulations.ts';
import { deNotreCote, rangsDuFil } from './ombre-rangs.ts';

const BOITE = 'sav@browx.example';
let n = 0;
const msg = (id: string, de: string, p: Partial<MessageGmail> = {}): MessageGmail => ({
  id, labelIds: [], date: Date.parse('2026-11-10T07:00:00Z') + ++n * 3_600_000, entetes: {}, de: { nom: 'X', adresse: de }, repondreA: null, a: [],
  objet: 'Ma commande', texte: `texte ${id}`, piecesJointes: false, ...p,
});
const c = (id: string, p: Partial<MessageGmail> = {}) => msg(id, 'cliente@exemple.test', p);
const e = (id: string, p: Partial<MessageGmail> = {}) => msg(id, BOITE, p);
const fil = (...messages: MessageGmail[]): FilGmail => ({ id: 'f1', messages });
const ids = (f: FilGmail): string[] => f.messages.map((m) => m.id);

describe('rangsDuFil', () => {
  it('rang 1 : exactement le fil de couperAvantReponse, réponse de l\'équipe relevée, contexte non retiré', () => {
    const lu = fil(c('c1'), e('e1'));
    const { rangs, horsRang } = rangsDuFil(lu, BOITE);
    assert.equal(horsRang, 0);
    assert.equal(rangs.length, 1);
    assert.equal(rangs[0]!.ouvert, undefined);
    assert.deepEqual(rangs[0]!.fil, couperAvantReponse(lu, BOITE));
    assert.deepEqual([rangs[0]!.rang, rangs[0]!.reponseId, rangs[0]!.contexteEquipeRetire], [1, 'e1', false]);
    assert.equal(rangs[0]!.reponseLe!.getTime(), lu.messages[1]!.date);
  });

  it('rang ouvert : la cliente a écrit après la dernière réponse de l\'équipe : un rang de plus en fin de liste, sans réponse, fil sans les messages de l\'équipe, contexte retiré', () => {
    const lu = fil(c('c1'), e('e1'), c('c2'), c('c3'));
    const { rangs, horsRang } = rangsDuFil(lu, BOITE);
    assert.equal(horsRang, 0);
    assert.deepEqual(rangs.map((r) => [r.rang, r.reponseId, r.contexteEquipeRetire, r.ouvert ?? false]), [[1, 'e1', false, false], [2, null, true, true]]);
    assert.deepEqual(ids(rangs[1]!.fil), ['c1', 'c2', 'c3']);
    assert.equal(rangs[1]!.reponseLe, null);
  });

  it('pas de rang ouvert : fil qui finit par l\'équipe, par une réponse automatique ou un rebond, ou sans réponse de l\'équipe du tout (rang 1 sans réponse, inchangé)', () => {
    assert.deepEqual(rangsDuFil(fil(c('c1'), e('e1'), c('c2'), e('e2')), BOITE).rangs.map((r) => r.rang), [1, 2]);
    const auto = c('a1', { entetes: { 'auto-submitted': 'auto-replied' } });
    assert.deepEqual(rangsDuFil(fil(c('c1'), e('e1'), auto), BOITE).rangs.map((r) => r.ouvert ?? false), [false]);
    assert.deepEqual(rangsDuFil(fil(c('c1')), BOITE).rangs.map((r) => [r.rang, r.reponseId, r.ouvert ?? false]), [[1, null, false]]);
  });

  it('rang ouvert au-delà de RANG_MAX : jamais simulé (contrainte simulations_rang), compté en horsRang', () => {
    const ms: MessageGmail[] = [];
    for (let k = 1; k <= RANG_MAX; k += 1) ms.push(c(`c${k}`), e(`e${k}`));
    ms.push(c('cfin'));
    const { rangs, horsRang } = rangsDuFil(fil(...ms), BOITE);
    assert.deepEqual([rangs.length, horsRang, rangs.some((r) => r.ouvert === true)], [RANG_MAX, 1, false]);
  });

  it('trois échanges : trois rangs, dernier message de la cliente distinct à chaque rang, aucun message de l\'équipe dans les rangs 2 et 3, tous ceux de la cliente gardés', () => {
    const lu = fil(c('c1'), e('e1'), c('c2'), e('e2'), c('c3'), e('e3'));
    const { rangs } = rangsDuFil(lu, BOITE);
    assert.deepEqual(rangs.map((r) => r.rang), [1, 2, 3]);
    assert.deepEqual(rangs.map((r) => r.reponseId), ['e1', 'e2', 'e3']);
    assert.deepEqual(rangs.map((r) => ids(r.fil)), [['c1'], ['c1', 'c2'], ['c1', 'c2', 'c3']]);
    assert.deepEqual(rangs.map((r) => r.contexteEquipeRetire), [false, true, true]);
    for (const r of rangs) assert.ok(!r.fil.messages.some((m) => deNotreCote(m, BOITE)), `rang ${r.rang} sans message de l'équipe`);
    assert.deepEqual(rangs.map((r) => r.fil.messages.at(-1)!.id), ['c1', 'c2', 'c3'], 'message décidé distinct par rang');
  });

  it('deux réponses de suite sans message de la cliente entre elles : un seul rang (même simulation, jamais en double)', () => {
    const { rangs } = rangsDuFil(fil(c('c1'), e('e1'), e('e2'), c('c2'), e('e3')), BOITE);
    assert.deepEqual(rangs.map((r) => [r.rang, r.reponseId]), [[1, 'e1'], [2, 'e3']]);
  });

  it('une réponse automatique ou un rebond ne compte pas comme un nouveau message de la cliente', () => {
    const auto = c('a1', { entetes: { 'auto-submitted': 'auto-replied' } });
    const { rangs } = rangsDuFil(fil(c('c1'), e('e1'), auto, e('e2')), BOITE);
    assert.deepEqual(rangs.map((r) => r.rang), [1]);
  });

  it('fil ouvert par l\'équipe, sans réponse après la demande : rang 1 sans réponse (la ligne fil_humain est écrite une fois)', () => {
    const lu = fil(e('e0'), c('c1'));
    const { rangs } = rangsDuFil(lu, BOITE);
    assert.equal(rangs.length, 1);
    assert.deepEqual([rangs[0]!.rang, rangs[0]!.reponseId, rangs[0]!.reponseLe], [1, null, null]);
    assert.deepEqual(rangs[0]!.fil, lu);
  });

  it('au-delà de RANG_MAX : les réponses suivantes sont comptées, jamais simulées', () => {
    const ms: MessageGmail[] = [];
    for (let k = 1; k <= RANG_MAX + 3; k++) ms.push(c(`c${k}`), e(`e${k}`));
    const { rangs, horsRang } = rangsDuFil(fil(...ms), BOITE);
    assert.equal(rangs.length, RANG_MAX);
    assert.equal(horsRang, 3);
  });

  it('un message envoyé depuis la boîte (libellé SENT, alias d\'un autre domaine) est de notre côté ; un brouillon de l\'équipe coupe comme une réponse', () => {
    const alias = msg('e1', 'alias@autre.example', { labelIds: ['SENT'] });
    const brouillon = e('d1', { labelIds: ['DRAFT'] });
    assert.deepEqual(rangsDuFil(fil(c('c1'), alias, c('c2'), e('e2')), BOITE).rangs.map((r) => r.reponseId), ['e1', 'e2']);
    assert.deepEqual(rangsDuFil(fil(c('c1'), brouillon), BOITE).rangs.map((r) => r.reponseId), ['d1']);
  });

  it('un identifiant Gmail de plus de 100 caractères n\'est pas gardé', () => {
    const long = 'x'.repeat(101);
    assert.equal(rangsDuFil(fil(c('c1'), e(long)), BOITE).rangs[0]!.reponseId, null);
  });
});

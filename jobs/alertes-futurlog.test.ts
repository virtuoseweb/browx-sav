// Relevé des alertes de Futurlog (ALERTES-FUTURLOG-1224) sur doublures. Données fictives.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import type { MessageGmail } from '../connectors/gmail.ts';
import type { MemoireAlertes } from '../store/alertes-futurlog.ts';
import { ALERTES_LUES_MAX, BUDGET_ALERTES_MS, REQUETE_ALERTES, alerteDuMessage, releverAlertes } from './alertes-futurlog.ts';

const MAINTENANT = new Date('2026-12-24T10:00:00Z');
const AR = (domaine: string, verdict = 'pass') => `mx.google.com; dkim=pass header.i=@${domaine}; dmarc=${verdict} (p=NONE) header.from=${domaine}`;
const message = (id: string, x: Partial<MessageGmail> = {}): MessageGmail => ({
  id, labelIds: ['TRASH'], date: Date.parse('2026-12-22T08:14:30Z'), entetes: { 'authentication-results': AR('futurlog.com') }, de: { nom: 'FuturLog', adresse: 'noreply@futurlog.com' },
  repondreA: null, a: [], objet: 'Commande 90101 en problème de livraison', piecesJointes: false,
  texte: 'Bonjour,\nLa commande 90101 (Camille Exemple) est passée en problème de livraison le 22/12/2026 07h14.\nTransporteur : Chronopost 18H\nNuméro(s) de suivi : XX123', ...x,
});
function monde(messages: MessageGmail[], memoire: MemoireAlertes = { alertes: [], ignores: [] }) {
  const m = {
    comptes: {} as Record<string, number>, ouverts: [] as string[], garde: null as MemoireAlertes | null, erreurs: null as readonly string[] | null,
    gmail: { lister: async () => messages.map((x) => x.id), lire: async (id: string) => { m.ouverts.push(id); return messages.find((x) => x.id === id)!; } },
    depot: {
      lire: async () => memoire, garder: async (v: MemoireAlertes) => { m.garde = v; return true; }, garderErreurs: async (n: readonly string[]) => { m.erreurs = n; return true; },
    },
    relever: (erreurs: ReadonlySet<string> | null, x: object = {}) =>
      releverAlertes({ gmail: m.gmail, depot: m.depot, erreurs, maintenant: MAINTENANT, compter: (c, n = 1) => { m.comptes[c] = (m.comptes[c] ?? 0) + n; }, ...x }),
  };
  return m;
}

describe('alerteDuMessage', () => {
  it('message authentifié, à la corbeille compris : l\'alerte, datée de sa réception (l\'heure écrite est en UTC, jamais lue)', () => {
    assert.deepEqual(alerteDuMessage(message('m1')), { id: 'm1', le: '2026-12-22T08:14:30.000Z', type: 'livraison', commande: '#90101', transporteur: 'Chronopost' });
  });
  it('non authentifié, authentifié pour un autre domaine, ou dans le Spam : rien', () => {
    assert.equal(alerteDuMessage(message('m1', { entetes: {} })), null);
    assert.equal(alerteDuMessage(message('m1', { entetes: { 'authentication-results': AR('futurlog.com', 'fail') } })), null);
    assert.equal(alerteDuMessage(message('m1', { entetes: { 'authentication-results': AR('exemple.test') } })), null);
    assert.equal(alerteDuMessage(message('m1', { labelIds: ['SPAM'] })), null);
  });
});

describe('releverAlertes', () => {
  it('n\'ouvre que les messages jamais ouverts ; un message non reconnu n\'est pas rouvert', async () => {
    const m = monde([message('m1'), message('m2', { objet: 'Autre objet' }), message('m3')], { alertes: [alerteDuMessage(message('m3'))!], ignores: ['parti'] });
    await m.relever(new Set(['#90102']));
    assert.deepEqual(m.ouverts, ['m2', 'm1'], 'le plus ancien d\'abord');
    assert.deepEqual(m.garde!.alertes.map((a) => a.id), ['m3', 'm1']);
    assert.deepEqual(m.garde!.ignores, ['m2'], 'un message disparu de Gmail quitte la mémoire');
    assert.deepEqual(m.erreurs, ['#90102']);
    assert.deepEqual(m.comptes, { commandes_en_erreur: 1, alertes_futurlog_livraison: 1, alertes_futurlog_forme_inconnue: 1 });
    assert.doesNotMatch(JSON.stringify(m.garde), /Camille|XX123/, 'aucun nom ni n° de suivi gardé');
  });
  it('erreurs illisibles (null) : rien n\'est écrit pour elles, les e-mails sont relevés quand même ; aucune erreur : liste vide écrite', async () => {
    const m = monde([message('m1')]);
    await m.relever(null);
    assert.equal(m.erreurs, null);
    assert.equal(m.garde!.alertes.length, 1);
    assert.equal(m.comptes.commandes_en_erreur_illisibles, 1);
    const v = monde([]);
    await v.relever(new Set());
    assert.deepEqual(v.erreurs, []);
  });
  it('panne de Gmail, mémoire illisible, écriture en échec : jamais levé, rien n\'est écrasé', async () => {
    const g = monde([message('m1')]);
    g.gmail.lister = async () => { throw new Error('réseau'); };
    await g.relever(new Set(['#90102']));
    assert.equal(g.garde, null);
    assert.deepEqual(g.erreurs, ['#90102'], 'les deux moitiés sont indépendantes');
    const l = monde([message('m1')]);
    l.depot.lire = async () => { throw new Error('base'); };
    l.depot.garderErreurs = async () => { throw new Error('base'); };
    await l.relever(new Set());
    assert.equal(l.garde, null);
    assert.deepEqual(l.comptes, { commandes_en_erreur_non_gardees: 1, alertes_futurlog_en_echec: 1 });
  });
  it('un message illisible est relu au passage suivant ; plafond par passage et budget de temps : le reste attend', async () => {
    const un = monde([message('m1'), message('m2')]);
    const lire = un.gmail.lire;
    un.gmail.lire = async (id) => { if (id === 'm1') throw new Error('quota'); return lire(id); };
    await un.relever(new Set());
    assert.deepEqual([un.garde!.alertes.map((a) => a.id), un.garde!.ignores, un.comptes.alertes_futurlog_illisibles], [['m2'], [], 1]);
    const tous = monde(Array.from({ length: ALERTES_LUES_MAX + 7 }, (_, i) => message(`m${i}`)));
    await tous.relever(new Set());
    assert.deepEqual([tous.ouverts.length, tous.comptes.alertes_futurlog_reportees], [ALERTES_LUES_MAX, 7]);
    let t = 0;
    const lent = monde([message('m1'), message('m2'), message('m3')]);
    await lent.relever(new Set(), { horloge: () => (t += BUDGET_ALERTES_MS * 0.6) });
    assert.deepEqual([lent.ouverts, lent.comptes.alertes_futurlog_reportees], [['m3'], 2]);
  });
  it('la recherche vise le seul expéditeur et les deux objets ; ce fichier ne sait ni écrire dans Gmail ni appeler l\'IA', () => {
    assert.match(REQUETE_ALERTES, /^from:noreply@futurlog\.com \{subject:"problème de livraison" subject:"erreur sur la commande"\} newer_than:60d$/);
    const source = readFileSync(new URL('./alertes-futurlog.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /fetch\(|POST|anthropic|envoyer|creerTicket/i);
  });
});

// Connecteur du portail MyFuturLog contre un faux portail (aucun appel réseau) : connexion, liste paginée, détail, statut inconnu, forme inattendue,
// session expirée en cours de route, aucun champ `User` ni texte libre gardé. Et la garde de source : seul le job du relevé importe ce module,
// qui n'appelle que trois chemins de lecture. Données fictives seulement.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { CHAMPS_AUTEUR_FUTURLOG, ErreurPortail, apercu, auteurDuMessage, corpsConnexion, datePortail, detailDe, lireTicket, listerTickets, ouvrirSession, ticketDe } from './futurlog-portail.ts';
import { SENTINELLES, configDe, elementPortail, fauxPortail, messagePortail } from './faux-portail.test.ts';

const code = (c: string) => (e: unknown): boolean => { assert.ok(e instanceof ErreurPortail, String(e)); assert.equal(e.code, c); return true; };
const sansSentinelle = (x: unknown): void => {
  const t = JSON.stringify(x);
  for (const s of SENTINELLES) assert.ok(!t.includes(s), `${s} dans ${t}`);
};

describe('portail MyFuturLog : connexion', () => {
  it('POST JSON du corps de connexion (hypothèse { Login, Password }), cookie gardé en nom=valeur seuls', async () => {
    const p = fauxPortail();
    const s = await ouvrirSession(configDe(p.fetch));
    assert.equal(s.cookie, 'session=abc123; autre=xyz');
    assert.deepEqual(p.appels.map((a) => [a.methode, a.chemin]), [['POST', '/api/User/LogIn']]);
    assert.deepEqual(p.appels[0]!.corps, corpsConnexion('equipe@exemple.test', 'MotDePasseSentinelle'));
    assert.deepEqual(corpsConnexion('a', 'b'), { Email: 'a', Password: 'b', Remember: false });
  });
  it('sans cookie de session, avec `Error`, ou 401 : connexion_refusee, une seule tentative ; le mot de passe ne sort jamais', async () => {
    for (const r of [
      () => Response.json({ Data: null, Error: null }),
      () => new Response(JSON.stringify({ Error: { Code: 'E_LOGIN' } }), { headers: { 'Set-Cookie': 'session=abc123' } }),
      () => new Response('', { status: 401 }),
    ]) {
      const p = fauxPortail({ connexion: r });
      const e = await ouvrirSession(configDe(p.fetch)).catch((x: unknown) => x);
      assert.ok(code('connexion_refusee')(e));
      assert.ok(!String((e as Error).message).includes('MotDePasseSentinelle') && !String((e as Error).stack).includes('MotDePasseSentinelle'));
      assert.equal(p.appels.length, 1, 'aucun réessai');
    }
  });
  it('réseau en panne et délai : codes reseau et delai ; HTTP 500 : HTTP_500, sans réessai', async () => {
    const enPanne = (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch;
    await assert.rejects(ouvrirSession(configDe(enPanne)), code('reseau'));
    const lent = (async () => { throw Object.assign(new Error('x'), { name: 'TimeoutError' }); }) as unknown as typeof fetch;
    await assert.rejects(ouvrirSession(configDe(lent)), code('delai'));
    const p = fauxPortail({ connexion: () => new Response('', { status: 500 }) });
    await assert.rejects(ouvrirSession(configDe(p.fetch)), code('HTTP_500'));
    assert.equal(p.appels.length, 1);
  });
  it('configuration hors forme (identifiant du marchand non numérique) : config_invalide, aucun appel', async () => {
    const p = fauxPortail();
    await assert.rejects(ouvrirSession({ ...configDe(p.fetch), marchandId: '42; drop' }), code('config_invalide'));
    assert.equal(p.appels.length, 0);
  });
});

describe('portail MyFuturLog : liste et détail', () => {
  it('liste paginée : en-têtes MerchantId, IsTest, cookie, corps relevé ; arrêt sur la page courte ; rien du texte libre', async () => {
    const p = fauxPortail({ liste: Array.from({ length: 23 }, (_, i) => elementPortail(106000 + i)) });
    const c = configDe(p.fetch);
    const s = await ouvrirSession(c);
    const l = await listerTickets(c, s, 5);
    assert.equal(l.tickets.length, 23);
    assert.deepEqual([l.total, l.suiteInconnue], [23, false]);
    const pages = p.appels.filter((a) => a.chemin === '/api/SupportRequest/GetAllSupportRequests');
    assert.deepEqual(pages.map((a) => (a.corps as { Page: number }).Page), [1, 2, 3]);
    assert.deepEqual(pages[0]!.corps, { Keywords: null, Limit: 10, Page: 1, Reference: null, SortOrder: null, Status: 'all', Subject: null });
    assert.deepEqual(pages[0]!.entetes, { 'Content-Type': 'application/json', Accept: 'application/json', MerchantId: '4242', IsTest: 'false', Cookie: 'session=abc123; autre=xyz' });
    assert.deepEqual(l.tickets[0], {
      ticket: '106000', statut: 'en_cours', statutBrut: 'open', commande: '#15400', creeLe: new Date('2026-11-20T09:00:00Z'), majLe: new Date('2026-11-21T10:00:00Z'), messages: 2,
    });
    sansSentinelle(l);
  });
  it('bornée à N pages : arrêt à la borne sur une page pleine, suite inconnue, jamais lue', async () => {
    const p = fauxPortail({ liste: Array.from({ length: 75 }, (_, i) => elementPortail(107000 + i)) });
    const c = configDe(p.fetch);
    const l = await listerTickets(c, await ouvrirSession(c), 5);
    assert.deepEqual([l.tickets.length, l.total, l.suiteInconnue], [50, 75, true]);
    assert.equal(p.appels.filter((a) => a.chemin.startsWith('/api/SupportRequest/GetAll')).length, 5);
  });
  it('total annoncé faux (49 pour 500, mesure du 2026-11-23) : la pagination continue jusqu\'à la page courte, le total ne borne rien', async () => {
    const p = fauxPortail({ liste: Array.from({ length: 503 }, (_, i) => elementPortail(108000 + i)), totalAnnonce: 49 });
    const c = configDe(p.fetch);
    const l = await listerTickets(c, await ouvrirSession(c), 60);
    assert.deepEqual([l.tickets.length, l.total, l.suiteInconnue], [503, 49, false]);
    assert.equal(p.appels.filter((a) => a.chemin.startsWith('/api/SupportRequest/GetAll')).length, 51);
    // Page pleine exactement à la fin : une page vide arrête aussi, sans suite inconnue.
    const q = fauxPortail({ liste: Array.from({ length: 30 }, (_, i) => elementPortail(109000 + i)), totalAnnonce: 10 });
    const lq = await listerTickets(configDe(q.fetch), await ouvrirSession(configDe(q.fetch)), 60);
    assert.deepEqual([lq.tickets.length, lq.suiteInconnue, q.appels.filter((a) => a.chemin.startsWith('/api/SupportRequest/GetAll')).length], [30, false, 4]);
    // Dernière page de 9 : courte, arrêt sans page de plus.
    const r = fauxPortail({ liste: Array.from({ length: 19 }, (_, i) => elementPortail(110000 + i)), totalAnnonce: 5 });
    await listerTickets(configDe(r.fetch), await ouvrirSession(configDe(r.fetch)), 60);
    assert.equal(r.appels.filter((a) => a.chemin.startsWith('/api/SupportRequest/GetAll')).length, 2);
  });
  it('statuts : open, pending, hold, solved, closed normalisés ; inconnu ou illisible : autre, jamais une exception', () => {
    const st = (Status: unknown) => { const t = ticketDe(elementPortail(1, { Status })); return [t.statut, t.statutBrut]; };
    assert.deepEqual(['open', 'pending', 'hold', 'solved', 'closed', 'New', 'en attente !', 42, null].map(st), [
      ['en_cours', 'open'], ['attente_nous', 'pending'], ['attente_futurlog', 'hold'], ['resolu', 'solved'], ['resolu', 'closed'], ['autre', 'new'],
      ['autre', 'illisible'], ['autre', 'illisible'], ['autre', 'illisible'],
    ]);
  });
  it('commande liée : seulement une référence `order` unique et de forme sûre', () => {
    const cmd = (LinkedReferences: unknown) => ticketDe(elementPortail(1, { LinkedReferences })).commande;
    assert.equal(cmd([{ Id: 1, Label: '#15400', Type: 'order' }, { Id: 2, Label: 'ABC', Type: 'shipment' }]), '#15400');
    assert.equal(cmd([{ Id: 1, Label: '15400', Type: 'order' }, { Id: 2, Label: '15401', Type: 'order' }]), null);
    assert.equal(cmd([{ Id: 1, Label: '15 400 rue', Type: 'order' }]), null);
    assert.equal(cmd([]), null);
    assert.equal(cmd(null), null);
  });
  it('commande du titre (lot du 2026-11-23) : sans référence `order`, un seul n° au titre retenu ; plusieurs ou aucun : null ; désaccord : la référence l\'emporte, écart marqué', () => {
    const t = (Subject: unknown, LinkedReferences: unknown) => ticketDe(elementPortail(1, { Subject, LinkedReferences }));
    assert.deepEqual([t('15400 - Où est le colis ?', []).commande, t('15400 - Où est le colis ?', []).commandeDuTitre], ['#15400', 'titre']);
    assert.equal(t('Commande n° 15400 – SKU 12345', null).commande, '#15400');
    assert.equal(t('Commande 15400 et commande 15401', []).commande, null);
    assert.equal(t('SKU 12345 manquant', []).commande, null);
    assert.equal(t(null, []).commande, null);
    assert.equal(t('15400 - colis', [{ Id: 1, Label: '15400', Type: 'order' }, { Id: 2, Label: '15401', Type: 'order' }]).commande, null, 'deux références liées : le titre ne tranche pas');
    const ecart = t('Commande n° 15401', [{ Id: 1, Label: '15400', Type: 'order' }]);
    assert.deepEqual([ecart.commande, ecart.commandeDuTitre], ['#15400', 'ecart']);
    assert.equal('commandeDuTitre' in t('Commande n° 15400', [{ Id: 1, Label: '15400', Type: 'order' }]), false);
    assert.ok(!JSON.stringify(t('15400 - SUJET-SENTINELLE', [])).includes('SENTINELLE'), 'le titre n\'est jamais gardé');
  });
  it('forme inattendue : Id absent, date illisible, liste non tableau, Data absente : forme_inattendue', async () => {
    for (const x of [{ Id: undefined }, { Id: 0 }, { CreatedAt: 'hier' }, { UpdatedAt: '2026-13-45' }, { SupportRequestMessages: null }, { LinkedReferences: 'x' }]) {
      assert.throws(() => ticketDe(elementPortail(1, x)), code('forme_inattendue'), JSON.stringify(x));
    }
    for (const corps of [{ Data: { SupportRequests: 'x', TotalRequests: 1 } }, { Data: null, Error: null }, '<html>connexion</html>']) {
      const p = fauxPortail({ reponse: (c) => (c.endsWith('GetAllSupportRequests') ? new Response(typeof corps === 'string' ? corps : JSON.stringify(corps)) : null) });
      const c = configDe(p.fetch);
      await assert.rejects(listerTickets(c, await ouvrirSession(c), 5), code('forme_inattendue'));
    }
    const p = fauxPortail({ reponse: (c) => (c.endsWith('GetAllSupportRequests') ? Response.json({ Data: null, Error: { Code: 'E_X' } }) : null) });
    const c = configDe(p.fetch);
    await assert.rejects(listerTickets(c, await ouvrirSession(c), 5), code('refus'));
  });
  it('dates : avec fuseau lues telles quelles ; sans fuseau lues en UTC (hypothèse à confirmer) ; sept décimales .NET tronquées', () => {
    assert.equal(datePortail('2026-11-21T10:00:00+01:00').toISOString(), '2026-11-21T09:00:00.000Z');
    assert.equal(datePortail('2026-11-21T10:00:00').toISOString(), '2026-11-21T10:00:00.000Z');
    assert.equal(datePortail('2026-11-21T10:00:00.1234567Z').toISOString(), '2026-11-21T10:00:00.123Z');
    assert.throws(() => datePortail('21/11/2026'), code('forme_inattendue'));
  });
  it('détail : dernier message public par date puis Id ; auteur Futurlog par IsSuperAdmin et IsExtendedOperationsUser (IsLogisticProvider faux) ; empreinte sans le corps ; rien de User', async () => {
    const d = elementPortail(106613, {
      Status: 'pending',
      SupportRequestMessages: { TotalRequestMessages: 3, OlderMessagesCursor: null, SupportRequestMessages: [
        messagePortail(1, '2026-11-20T09:00:00Z', false),
        messagePortail(3, '2026-11-21T08:00:00Z', true),
        messagePortail(4, '2026-11-21T09:30:00Z', false, { Public: false }), // note interne : ignorée
        messagePortail(2, '2026-11-21T08:00:00Z', false),
      ] },
    });
    const p = fauxPortail({ details: { 106613: d } });
    const c = configDe(p.fetch);
    const lu = await lireTicket(c, await ouvrirSession(c), '106613');
    assert.equal(p.appels.at(-1)!.chemin, '/api/SupportRequest/GetById?supportRequestId=106613');
    assert.equal(p.appels.at(-1)!.methode, 'GET');
    assert.equal(p.appels.at(-1)!.entetes['Content-Type'], undefined);
    assert.equal(lu.statut, 'attente_nous');
    assert.deepEqual([lu.dernierMessage!.le.toISOString(), lu.dernierMessage!.auteur], ['2026-11-21T08:00:00.000Z', 'futurlog']);
    assert.match(lu.dernierMessage!.empreinte, /^[0-9a-f]{64}$/);
    // Le corps ne compte pas dans l'empreinte : même Id et même date, autre corps, même empreinte.
    const autre = detailDe({ ...d, SupportRequestMessages: { ...(d.SupportRequestMessages as object), SupportRequestMessages: [messagePortail(3, '2026-11-21T08:00:00Z', true, { Body: 'AUTRE' })] } });
    assert.equal(autre.dernierMessage!.empreinte, lu.dernierMessage!.empreinte);
    assert.deepEqual(Object.keys(lu).sort(), ['commande', 'creeLe', 'curseurAnciens', 'dernierMessage', 'echanges', 'majLe', 'messages', 'statut', 'statutBrut', 'ticket']);
    assert.deepEqual(Object.keys(lu.dernierMessage!).sort(), ['auteur', 'empreinte', 'le']);
    // FIL-FUTURLOG-1218 : messages publics dans l'ordre, note interne absente, corps lu, pièces comptées (jamais leur nom).
    assert.deepEqual(lu.echanges.map((m) => [m.id, m.auteur, m.texte, m.pieces]), [['1', 'marchand', 'CORPS-SENTINELLE', 1], ['2', 'marchand', 'CORPS-SENTINELLE', 1], ['3', 'futurlog', 'CORPS-SENTINELLE', 1]]);
    assert.deepEqual(Object.keys(lu.echanges[0]!).sort(), ['auteur', 'id', 'le', 'pieces', 'texte']);
    sansSentinelle(lu);
    assert.equal(detailDe(elementPortail(5)).dernierMessage, null, 'aucun message : null');
    assert.throws(() => detailDe(elementPortail(5, { SupportRequestMessages: { TotalRequestMessages: 1, SupportRequestMessages: [{ Id: 1, CreatedAt: '2026-11-21T08:00:00Z' }] } })), code('forme_inattendue'), 'User absent');
  });
  it('messages plus anciens : lus par curseur jusqu’au bout, sans doublon, dans l’ordre (FIL-FUTURLOG-1218)', async () => {
    const d = elementPortail(7, { SupportRequestMessages: { TotalRequestMessages: 4, OlderMessagesCursor: 'c1', SupportRequestMessages: [messagePortail(30, '2026-11-21T10:00:00Z', true, { Body: 'trois' })] } });
    const p = fauxPortail({ details: { 7: d }, anciens: {
      c1: { SupportRequestMessages: [messagePortail(20, '2026-11-21T09:00:00Z', false, { Body: 'deux' }), messagePortail(30, '2026-11-21T10:00:00Z', true, { Body: 'trois' })], OlderMessagesCursor: 'c2' },
      c2: { SupportRequestMessages: [messagePortail(10, '2026-11-20T09:00:00Z', false, { Body: 'un\r\nsuite' })], OlderMessagesCursor: null },
    } });
    const c = configDe(p.fetch);
    const lu = await lireTicket(c, await ouvrirSession(c), '7');
    assert.deepEqual(lu.echanges.map((m) => [m.id, m.texte]), [['10', 'un\nsuite'], ['20', 'deux'], ['30', 'trois']]);
    assert.equal(lu.curseurAnciens, null);
    assert.equal(lu.dernierMessage!.auteur, 'futurlog');
    assert.equal(p.appels.filter((a) => a.chemin.startsWith('/api/SupportRequest/GetOlderMessages')).length, 2);
  });
  it('auteur : chacun des trois champs à true suffit ; tous faux ou absents sauf un faux : marchand ; IsAdmin, e-mail et nom jamais lus', () => {
    const a = (User: unknown) => auteurDuMessage({ Id: 1, User });
    assert.deepEqual([...CHAMPS_AUTEUR_FUTURLOG], ['IsLogisticProvider', 'IsExtendedOperationsUser', 'IsSuperAdmin']);
    for (const c of CHAMPS_AUTEUR_FUTURLOG) {
      const tousFaux = Object.fromEntries(CHAMPS_AUTEUR_FUTURLOG.map((x) => [x, false]));
      assert.equal(a({ ...tousFaux, [c]: true, IsAdmin: false }), 'futurlog', `${c} seul`);
      assert.equal(a({ [c]: true }), 'futurlog', `${c} seul présent`);
      assert.equal(a({ [c]: false }), 'marchand', `${c} seul présent, faux`);
    }
    // Compte de la boutique tel que relevé : IsAdmin vrai ne fait pas un agent Futurlog ; e-mail et nom d'un domaine Futurlog ne comptent pas.
    assert.equal(a({ IsLogisticProvider: false, IsSuperAdmin: false, IsExtendedOperationsUser: false, IsAdmin: true, Email: 'agent@futurlog.example', Name: 'Futurlog' }), 'marchand');
  });
  it('auteur, forme inattendue : champ présent non booléen, aucun des trois champs, User absent ou non objet ; aucune valeur dans l\'erreur', () => {
    for (const User of [
      { IsLogisticProvider: false, IsSuperAdmin: 'true' }, { IsExtendedOperationsUser: 1 }, { IsLogisticProvider: null, IsSuperAdmin: false },
      { IsAdmin: true, Email: 'cliente.sentinelle@exemple.test' }, {}, null, 'NomSentinelle', undefined,
    ]) {
      const e = (() => { try { auteurDuMessage({ Id: 1, User }); return null; } catch (x) { return x; } })();
      assert.ok(code('forme_inattendue')(e), JSON.stringify(User));
      sansSentinelle((e as ErreurPortail).message);
      sansSentinelle((e as ErreurPortail).lieu);
    }
  });
  it('session expirée en cours de route (redirection, puis 401) : session_expiree, aucune reconnexion', async () => {
    const p = fauxPortail({ liste: [elementPortail(106613), elementPortail(106614)], expireApres: 1 });
    const c = configDe(p.fetch);
    const s = await ouvrirSession(c);
    await listerTickets(c, s, 5);
    await assert.rejects(lireTicket(c, s, '106613'), code('session_expiree'));
    await assert.rejects(lireTicket(c, { cookie: 'session=perime' }, '106613'), code('session_expiree'));
    assert.equal(p.appels.filter((a) => a.chemin === '/api/User/LogIn').length, 1);
  });
});

describe('portail MyFuturLog : lieu d\'une forme inattendue', () => {
  it('aperçu : type, clés et silhouette, jamais une valeur', () => {
    assert.equal(apercu(null), 'null');
    assert.equal(apercu(undefined), 'absent');
    assert.equal(apercu(12), 'entier');
    assert.equal(apercu('23/11/2026 Sentinelle'), 'texte(21):99/99/9999 aaaaaaaaaa');
    assert.equal(apercu({ Id: 4, Nom: 'Sentinelle', 'clé avec espace': 1 }), 'objet{Id,Nom}');
    assert.equal(apercu([{ Id: 4, Nom: 'Sentinelle' }, 2]), 'tableau(2)[objet{Id,Nom}]');
    assert.ok(!apercu({ a: ['Sentinelle'], b: 'Sentinelle' }).includes('Sentinelle'));
  });
  it('une date hors format nomme son champ et sa silhouette', () => {
    assert.throws(() => ticketDe({ Id: 7, Status: 'open', LinkedReferences: null, CreatedAt: '23/11/2026 10:00', UpdatedAt: '2026-11-23T10:00:00', SupportRequestMessages: { TotalRequestMessages: 1 } }),
      (e: unknown) => e instanceof ErreurPortail && e.code === 'forme_inattendue' && e.lieu === 'ticket.CreatedAt=texte(16):99/99/9999 99:99');
  });
  it('un identifiant en texte nomme son champ', () => {
    assert.throws(() => ticketDe({ Id: '7' }), (e: unknown) => e instanceof ErreurPortail && e.lieu === 'ticket.Id=texte(1):9');
  });
});

describe('portail MyFuturLog : garde de source', () => {
  const racine = new URL('../', import.meta.url);
  const SAUTES = new Set(['node_modules', '.git', '.next', '.claude', 'data']);
  const sources = (dossier: string): string[] => readdirSync(new URL(dossier, racine), { withFileTypes: true }).flatMap((e) => {
    if (SAUTES.has(e.name)) return [];
    const chemin = `${dossier}${e.name}`;
    if (e.isDirectory()) return sources(`${chemin}/`);
    return /\.(ts|tsx|mjs)$/.test(e.name) && !/\.(test|spec)\.tsx?$/.test(e.name) ? [chemin] : [];
  });
  it('seul jobs/portail-futurlog.ts importe le connecteur du portail', () => {
    const importeurs = sources('').filter((f) => f !== 'connectors/futurlog-portail.ts' && /(from|import\()\s*['"][^'"]*futurlog-portail(\.ts)?['"]/.test(readFileSync(new URL(f, racine), 'utf8')));
    assert.deepEqual(importeurs, ['jobs/portail-futurlog.ts']);
  });
  // Réécrit le 2026-11-23 : un quatrième chemin, en lecture (GET), pour découvrir le marchand (Simon : FUTURLOG_PORTAIL_MARCHAND_ID facultatif).
  it('lecture seule : quatre chemins permis, aucune réponse ni création, aucun Create, Update ni Delete hors des noms de date', () => {
    const src = readFileSync(new URL('./futurlog-portail.ts', import.meta.url), 'utf8');
    assert.deepEqual([...new Set([...src.matchAll(/\/api\/[A-Za-z/]+/g)].map((m) => m[0]))].sort(), ['/api/Merchant/GetAll', '/api/SupportRequest/GetAllSupportRequests', '/api/SupportRequest/GetById', '/api/SupportRequest/GetOlderMessages', '/api/User/LogIn']);
    assert.match(src, /GetOlderMessages\?supportRequestId=\$\{ticket\}&cursor=[^\n]*\n[^\n]*lireDonnees\(config, url, \{ method: 'GET'/, 'messages anciens : GET seul');
    assert.match(src, /\/api\/Merchant\/GetAll\?isTest=false`, \{ method: 'GET'/, 'découverte du marchand : GET seul');
    assert.doesNotMatch(src, /ReplySupportRequest/);
    assert.doesNotMatch(src.replace(/CreatedAt|UpdatedAt/g, ''), /Create|Update|Delete/);
    assert.doesNotMatch(src, /method: '(PUT|PATCH|DELETE)'/);
  });
});

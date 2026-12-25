import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { creerTicket, repondreTicket, sujetAvecCommande } from './futurlog-support.ts';
import type { DemandeTicket, PieceTicket } from './futurlog-support.ts';
import { ErreurAuthFuturlog, ErreurFuturlog } from './futurlog.ts';
import type { ConfigFuturlog } from './futurlog.ts';

// Valeurs fictives : aucune donnée réelle, aucun appel réseau.
const CLE = 'cle-fictive-9f8e7d6c';
const LOGIN = 'login.fictif@exemple.test';

interface Appel {
  url: string;
  init: RequestInit;
}
function fauxFetch(reponses: Array<Response | Error>): { fetch: typeof fetch; appels: Appel[] } {
  const appels: Appel[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    appels.push({ url: String(url), init: init ?? {} });
    const r = reponses[Math.min(appels.length - 1, reponses.length - 1)]!;
    if (r instanceof Error) throw r;
    return r.clone();
  }) as typeof fetch;
  return { fetch: f, appels };
}
const json = (corps: unknown, statut = 200): Response => new Response(JSON.stringify(corps), { status: statut });
const config = (f: typeof fetch): ConfigFuturlog => ({ baseUrl: 'https://jws.exemple.test/', merchantCode: 'BRW', login: LOGIN, apiKey: CLE, fetch: f });
const demande: DemandeTicket = { sujet: 'Sujet', message: 'Message', commande: '#15400', pieces: [] };

describe('CreateSupportRequest', () => {
  it('POST /v2/Support/CreateSupportRequest/{merchant}, en-têtes de login, commande liée sans #, pièces en base64', async () => {
    const { fetch, appels } = fauxFetch([json({ Data: 123456, LogId: 77 })]);
    const r = await creerTicket(config(fetch), { ...demande, pieces: [{ nom: 'attestation.pdf', contenu: new Uint8Array([1, 2, 3]) }] });
    assert.deepEqual(r, { ticket: '123456', logId: 77 });
    const a = appels[0]!;
    assert.equal(a.url, 'https://jws.exemple.test/v2/Support/CreateSupportRequest/BRW');
    assert.equal(a.init.method, 'POST');
    const h = a.init.headers as Record<string, string>;
    assert.equal(h['X-FuturLog-Login'], LOGIN);
    assert.equal(h['X-FuturLog-Key'], CLE);
    assert.ok(!a.url.includes(CLE) && !a.url.includes(LOGIN));
    assert.deepEqual(JSON.parse(String(a.init.body)), {
      Subject: 'Commande n° 15400 : Sujet', Message: 'Message',
      Attachments: [{ FileName: 'attestation.pdf', ContentBase64: 'AQID' }],
      LinkedEntities: [{ Reference: '15400', Type: 'order' }],
    });
  });

  it('n° de ticket en chaîne de chiffres accepté ; Data absente : issue ambiguë, jamais de rejeu', async () => {
    assert.equal((await creerTicket(config(fauxFetch([json({ Data: '42', LogId: 1 })]).fetch), demande)).ticket, '42');
    const { fetch, appels } = fauxFetch([json({ LogId: 9 })]);
    await assert.rejects(creerTicket(config(fetch), demande), (e: ErreurFuturlog) => e.code === 'ticket_ambigu' && e.logId === 9);
    assert.equal(appels.length, 1);
  });

  it('erreur métier en HTTP 200 : code et LogId gardés ; identifiants refusés : arrêt', async () => {
    await assert.rejects(creerTicket(config(fauxFetch([json({ Error: { Code: 'E_SUPPORT_NOT_ACTIVATED', Message: 'texte libre' }, LogId: 5 })]).fetch), demande),
      (e: ErreurFuturlog) => e.code === 'E_SUPPORT_NOT_ACTIVATED' && e.logId === 5 && !e.message.includes('texte libre'));
    await assert.rejects(creerTicket(config(fauxFetch([json({ Error: { Code: 'E_UNKNOWN_USER_OR_KEY' }, LogId: 6 })]).fetch), demande),
      (e: unknown) => e instanceof ErreurAuthFuturlog);
  });

  it('coupure réseau ou 5xx : aucun réessai (deux appels créent deux tickets), issue ambiguë', async () => {
    const { fetch, appels } = fauxFetch([new Error('coupure')]);
    await assert.rejects(creerTicket(config(fetch), demande), (e: ErreurFuturlog) => e.code === 'ticket_ambigu');
    assert.equal(appels.length, 1);
    const cinq = fauxFetch([json({}, 502)]);
    await assert.rejects(creerTicket(config(cinq.fetch), demande), (e: ErreurFuturlog) => e.code === 'ticket_ambigu');
    assert.equal(cinq.appels.length, 1);
  });

  it('bornes contrôlées avant l\'appel : sujet 200, message 10 000, 10 pièces de 10 Mo, 37 Mo en tout, types png jpg pdf csv txt', async () => {
    const { fetch, appels } = fauxFetch([json({ Data: 1 })]);
    const p = (nom: string, taille = 1): PieceTicket => ({ nom, contenu: new Uint8Array(taille) });
    const refus: [Partial<typeof demande> & { pieces?: PieceTicket[] }, string][] = [
      [{ sujet: 'x'.repeat(201) }, 'sujet_trop_long'], [{ sujet: ' ' }, 'sujet_vide'], [{ message: 'x'.repeat(10_001) }, 'message_trop_long'],
      [{ pieces: Array.from({ length: 11 }, (_, i) => p(`${i}.pdf`)) }, 'pieces_trop_nombreuses'], [{ pieces: [1, 2, 3, 4].map((i) => p(`${i}.pdf`, 9_500_000)) }, 'pieces_trop_lourdes'],
      [{ pieces: [p('a.pdf', 10_000_001)] }, 'piece_trop_lourde'], [{ pieces: [p('a.docx')] }, 'piece_type_refuse'], [{ pieces: [p('a.jpeg')] }, 'piece_type_refuse'],
      [{ commande: '15400' }, 'commande_invalide'],
    ];
    for (const [d, code] of refus) await assert.rejects(creerTicket(config(fetch), { ...demande, ...d }), (e: ErreurFuturlog) => e.code === code, code);
    assert.equal(appels.length, 0);
  });
});

describe('ReplySupportRequest', () => {
  it('POST /v2/Support/ReplySupportRequest/{merchant} { TicketId, Message } ; Data vrai = succès', async () => {
    const { fetch, appels } = fauxFetch([json({ Data: true, LogId: 8 })]);
    assert.deepEqual(await repondreTicket(config(fetch), '123456', 'Merci de le fermer.'), { logId: 8 });
    assert.equal(appels[0]!.url, 'https://jws.exemple.test/v2/Support/ReplySupportRequest/BRW');
    assert.deepEqual(JSON.parse(String(appels[0]!.init.body)), { TicketId: 123456, Message: 'Merci de le fermer.' });
  });

  it('PIECES-FUTURLOG-1225 : les pièces jointes partent dans Attachments, base64, aux mêmes bornes', async () => {
    const { fetch, appels } = fauxFetch([json({ Data: true, LogId: 9 })]);
    await repondreTicket(config(fetch), '123456', 'Voici les photos.', [{ nom: 'piece-1.jpg', contenu: new Uint8Array([1, 2, 3]) }]);
    assert.deepEqual(JSON.parse(String(appels[0]!.init.body)), { TicketId: 123456, Message: 'Voici les photos.', Attachments: [{ FileName: 'piece-1.jpg', ContentBase64: 'AQID' }] });
    await assert.rejects(repondreTicket(config(fetch), '1', 'm', [{ nom: 'film.mov', contenu: new Uint8Array(1) }]), (e: ErreurFuturlog) => e.code === 'piece_type_refuse');
    assert.equal(appels.length, 1);
  });

  it('Data faux, ticket clos ou n° illisible : refus', async () => {
    await assert.rejects(repondreTicket(config(fauxFetch([json({ Data: false })]).fetch), '1', 'm'), (e: ErreurFuturlog) => e.code === 'reponse_refusee');
    await assert.rejects(repondreTicket(config(fauxFetch([json({ Error: { Code: 'E_UNKNOWN_SUPPORT_REQUEST' } })]).fetch), '1', 'm'),
      (e: ErreurFuturlog) => e.code === 'E_UNKNOWN_SUPPORT_REQUEST');
    await assert.rejects(repondreTicket(config(fauxFetch([json({ Data: true })]).fetch), 'abc', 'm'), (e: ErreurFuturlog) => e.code === 'ticket_invalide');
  });
});

describe('isolement des écritures Futurlog', () => {
  // Liste blanche explicite des seuls modules qui écrivent chez Futurlog : l'exécuteur du service et l'outil d'essai manuel.
  const ECRIVAINS_FUTURLOG = ['jobs/actions.ts', 'jobs/ticket-essai.ts'];
  it('seuls jobs/actions.ts et jobs/ticket-essai.ts importent ce module ; il n\'appelle que les deux méthodes du support', () => {
    const racine = new URL('../', import.meta.url);
    const sources: string[] = [];
    // Tout dossier de premier niveau et les fichiers de la racine, sauf node_modules, .git, data (jamais lus) et .claude (worktrees) : un nouveau dossier de code est scanné d'office, hors sortie de build de Next (application/.next).
    for (const e of readdirSync(racine, { withFileTypes: true })) {
      if (!e.isDirectory()) {
        if (/\.(?:ts|tsx|mts|cts|mjs|cjs|js|jsx)$/.test(e.name) && !/\.test\.[a-z]+$/.test(e.name)) sources.push(e.name);
        continue;
      }
      if (['node_modules', '.git', 'data', '.claude'].includes(e.name)) continue; // .claude : worktrees de travail (ignorés par git), copies du dépôt
      for (const n of readdirSync(new URL(`${e.name}/`, racine), { recursive: true, encoding: 'utf8' })) {
        if (/\.(?:ts|tsx|mts|cts|mjs|cjs|js|jsx)$/.test(n) && !/\.test\.[a-z]+$/.test(n) && !n.includes('migrations') && !n.includes('node_modules') && !/(?:^|\/)\.next\//.test(n)) sources.push(`${e.name}/${n}`);
      }
    }
    assert.ok(sources.includes('jobs/passage.ts') && sources.includes('jobs/brouillons.ts') && sources.includes('application/app/(app)/page.tsx'), 'la garde voit les modules du service et les pages de l\'application');
    const importeurs = sources.filter((f) => /futurlog-support/.test(readFileSync(new URL(f, racine), 'utf8')) && f !== 'connectors/futurlog-support.ts');
    assert.deepEqual(importeurs.filter((f) => !ECRIVAINS_FUTURLOG.includes(f)), []);
    for (const f of ['jobs/passage.ts', 'jobs/brouillons.ts', 'jobs/entree.ts'])
      assert.doesNotMatch(readFileSync(new URL(f, racine), 'utf8'), /CreateSupportRequest|ReplySupportRequest/, f);
    const source = readFileSync(new URL('./futurlog-support.ts', import.meta.url), 'utf8');
    assert.equal([...source.matchAll(/\/v2\//g)].length, 1);
    assert.match(source, /\/v2\/Support\/\$\{methode\}\//);
    const methodes = [...source.matchAll(/ecrire\(config, '([A-Za-z]+)'/g)].map((m) => m[1]);
    assert.deepEqual(methodes.sort(), ['CreateSupportRequest', 'ReplySupportRequest']);
  });
});

// Simon, 2026-11-23 : « les tickets futurlog créer dans le titre doivent tjr inclure le numéro de commande en lien ». Faux fetch seulement.
describe('titre du ticket : le n° de la commande liée toujours présent, une seule fois', () => {
  const corpsEnvoye = async (sujet: string): Promise<{ Subject: string } | null> => {
    const { fetch, appels } = fauxFetch([json({ Data: 1, LogId: 1 })]);
    await creerTicket(config(fetch), { ...demande, sujet });
    return appels.length === 0 ? null : JSON.parse(String(appels[0]!.init.body));
  };
  it('titre sans n° : préfixé ; titre avec le n° (forme des modèles F*) : inchangé', async () => {
    assert.equal((await corpsEnvoye('Où est le colis ?'))!.Subject, 'Commande n° 15400 : Où est le colis ?');
    for (const t of ['Réclamation livraison – Colis livré non reçu – Commande n° 15400', '15400 - Où est le colis ?', 'Réclamation – Erreur de préparation – Commande n°15400 – SKU 12345']) {
      assert.equal((await corpsEnvoye(t))!.Subject, t);
    }
    assert.equal(sujetAvecCommande('Commande n° 15400 : x', '#15400'), 'Commande n° 15400 : x', 'jamais deux fois');
  });
  it('titre portant un AUTRE n° : refus avant l\'appel, code sujet_autre_commande', async () => {
    const { fetch, appels } = fauxFetch([json({ Data: 1 })]);
    await assert.rejects(creerTicket(config(fetch), { ...demande, sujet: 'Commande n° 15401 : colis' }), (e: unknown) => e instanceof ErreurFuturlog && e.code === 'sujet_autre_commande');
    assert.equal(appels.length, 0);
  });
  it('troncature à 200 caractères après le préfixe', async () => {
    const s = (await corpsEnvoye('x'.repeat(200)))!.Subject;
    assert.equal(s.length, 200);
    assert.ok(s.startsWith('Commande n° 15400 : xxx'));
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { construireMimeCourrier, construireMimeEnvoi, construireMimeMarketing, destinataireDe, envoyerCourrier, envoyerMarketing, envoyerMessage, nouveauMessageId, trouverEnvoi } from './gmail-envoi.ts';
import type { ConfigEnvoi, DemandeEnvoi } from './gmail-envoi.ts';
import { ErreurGmail, codeErreur, estLimiteDeDebitEnvoi, estQuotaJournalier } from './gmail.ts';
import type { FilGmail, MessageGmail } from './gmail.ts';

// Adresses fictives seulement.
const BOITE = 'sav@boite.test';
const CLIENTE = 'cliente@exemple.test';

const demande = (extra: Partial<DemandeEnvoi> = {}): DemandeEnvoi => ({
  filId: 'f1', destinataire: CLIENTE, messageId: '<sav-1@boite.test>', messageIdClient: '<abc@client.test>', objetOrigine: 'Où est mon colis ?',
  texte: 'Bonjour,\n\nMerci pour votre message.', pieces: [], ...extra,
});

const lireMime = (mime: string): { entetes: string[]; corps: string } => {
  const [tete, ...reste] = mime.split('\r\n\r\n');
  return { entetes: tete!.split('\r\n'), corps: reste.join('\r\n\r\n') };
};
const base64Parties = (mime: string): string[] =>
  [...mime.matchAll(/Content-Transfer-Encoding: base64\r\n(?:[^\r\n]+\r\n)*\r\n([A-Za-z0-9+/=\r\n]+)/g)].map((m) =>
    Buffer.from(m[1]!.replace(/\r\n/g, ''), 'base64').toString('utf8'));

function fauxFetch(reponses: Array<Response | Error>): { fetch: typeof fetch; appels: { url: string; init: RequestInit }[] } {
  const appels: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    appels.push({ url: String(url), init: init ?? {} });
    const r = reponses[Math.min(appels.length - 1, reponses.length - 1)]!;
    if (r instanceof Error) throw r;
    return r.clone();
  }) as typeof fetch;
  return { fetch: f, appels };
}
const json = (corps: unknown, statut = 200): Response => new Response(JSON.stringify(corps), { status: statut, headers: { 'content-type': 'application/json' } });
const config = (f: typeof fetch): ConfigEnvoi => ({ token: 'jeton-fictif', boite: BOITE, fetch: f });

const message = (p: Partial<Omit<MessageGmail, 'de'>> & { de?: string; formulaireReplyTo?: string }): MessageGmail => ({
  id: p.id ?? 'm1', labelIds: p.labelIds ?? [], date: 1, entetes: p.entetes ?? {}, de: { nom: 'X', adresse: p.de ?? CLIENTE },
  repondreA: p.formulaireReplyTo ? { nom: '', adresse: p.formulaireReplyTo } : (p.repondreA ?? null), a: [], objet: 'o', texte: 't', piecesJointes: false,
});

describe('Message-ID choisi par nous', () => {
  it('au domaine de la boîte, unique, forme « <…@…> »', () => {
    const a = nouveauMessageId('SAV@Boite.TEST');
    assert.match(a, /^<sav-[0-9a-f-]{36}@boite\.test>$/);
    assert.notEqual(a, nouveauMessageId(BOITE));
    assert.throws(() => nouveauMessageId('pas une adresse'), (e: ErreurGmail) => e.code === 'boite_invalide');
  });
});

describe('destinataire relu dans le fil', () => {
  it('e-mail libre : l\'expéditeur ; formulaire : son Reply-To (jamais l\'expéditeur shopify.com)', () => {
    assert.equal(destinataireDe(message({ de: 'Cliente@Exemple.test' }), BOITE, false), CLIENTE);
    assert.equal(destinataireDe(message({ de: 'mailer@shopify.com', formulaireReplyTo: CLIENTE }), BOITE, true), CLIENTE);
    // Une adresse Reply-To sur un e-mail libre n'est pas lue : seul le formulaire a l'identité dans le Reply-To.
    assert.equal(destinataireDe(message({ de: CLIENTE, repondreA: { nom: '', adresse: 'autre@exemple.test' } }), BOITE, false), CLIENTE);
  });

  it('refus avant tout appel : formulaire sans Reply-To, adresse invalide, notre adresse (casse comprise), no-reply, rebond, adresse refusée par l\'appelant', () => {
    const code = (m: MessageGmail, f = false, refuse?: (a: string) => boolean) => {
      try {
        destinataireDe(m, BOITE, f, refuse);
        return 'accepte';
      } catch (e) {
        return (e as ErreurGmail).code;
      }
    };
    assert.equal(code(message({ de: 'mailer@shopify.com' }), true), 'destinataire_invalide');
    assert.equal(code(message({ de: 'pasuneadresse' })), 'destinataire_invalide');
    assert.equal(code(message({ de: 'a b@exemple.test' })), 'destinataire_invalide');
    assert.equal(code(message({ de: 'SAV@boite.test' })), 'destinataire_propre_adresse');
    assert.equal(code(message({ de: 'x@shopify.com', formulaireReplyTo: BOITE }), true), 'destinataire_propre_adresse');
    for (const a of ['no-reply@exemple.test', 'noreply@exemple.test', 'do-not-reply@exemple.test', 'mailer-daemon@exemple.test', 'postmaster@exemple.test', 'bounces+x@exemple.test'])
      assert.equal(code(message({ de: a })), 'destinataire_sans_reponse', a);
    assert.equal(code(message({ de: 'collegue@boite.test' }), false, (a) => a.endsWith('@boite.test')), 'destinataire_propre_adresse');
    assert.equal(code(message({ de: 'cliente@exemple.test' }), false, () => false), 'accepte');
  });
});

describe('MIME de l\'envoi', () => {
  it('From = boîte, To = destinataire, Message-ID choisi, In-Reply-To et References sur le message client, objet Re:, corps tel quel', () => {
    const { entetes, corps } = lireMime(construireMimeEnvoi(BOITE, demande()));
    assert.deepEqual(entetes, [
      'From: sav@boite.test', 'To: cliente@exemple.test', 'Subject: =?UTF-8?B?UmU6IE/DuSBlc3QgbW9uIGNvbGlzID8=?=', 'Message-ID: <sav-1@boite.test>',
      'In-Reply-To: <abc@client.test>', 'References: <abc@client.test>', 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64',
    ]);
    assert.deepEqual(base64Parties(construireMimeEnvoi(BOITE, demande())), ['Bonjour,\n\nMerci pour votre message.']);
    assert.ok(corps.length > 0);
  });

  it('aucune bannière de test : le corps est le texte du modèle, au caractère près', () => {
    const texte = 'Bonjour Camille,\n\nVotre commande part aujourd\'hui.\n\nL\'équipe Brow.X Professionnel';
    const [corps] = base64Parties(construireMimeEnvoi(BOITE, demande({ texte })));
    assert.equal(corps, texte);
    assert.doesNotMatch(corps!, /TEST|BROUILLON|NE PAS ENVOYER/);
  });

  // Flux manquants (Simon, 2026-11-23) : dernière ligne avant Gmail, un texte qui porte encore un marqueur n'est jamais construit (rien n'est appelé).
  it('marqueur « à personnaliser », forme tapée à la main ou {A_RENSEIGNER} : refusé texte_a_personnaliser ; un crochet ordinaire passe', () => {
    for (const texte of ['Bonjour,\n\nDélai : [à personnaliser : délai par zone].', 'Bonjour,\n\n[a personnaliser]', 'Bonjour,\n\n[valeur fictive]', 'Bonjour,\n\n{A_RENSEIGNER:zone}'])
      assert.throws(() => construireMimeEnvoi(BOITE, demande({ texte })), (e: ErreurGmail) => e.code === 'texte_a_personnaliser', texte);
    assert.equal(base64Parties(construireMimeEnvoi(BOITE, demande({ texte: 'Bonjour,\n\nVotre commande [n° 1] part.' })))[0], 'Bonjour,\n\nVotre commande [n° 1] part.');
  });

  it('pièces jointes du modèle en multipart/mixed, nom assaini', () => {
    const mime = construireMimeEnvoi(BOITE, demande({ pieces: [{ nom: 'attestation 1.pdf', type: 'application/pdf', contenu: Buffer.from('%PDF-1.4 x') }] }), 'FRONT');
    assert.match(mime, /Content-Type: multipart\/mixed; boundary="FRONT"/);
    assert.match(mime, /Content-Disposition: attachment; filename="attestation_1\.pdf"/);
    assert.deepEqual(base64Parties(mime), ['Bonjour,\n\nMerci pour votre message.', '%PDF-1.4 x']);
    assert.match(mime, /--FRONT--\r\n$/);
  });

  it('refus : destinataire invalide ou notre boîte, Message-ID mal formé ; un retour à la ligne de l\'objet n\'injecte aucun en-tête', () => {
    const code = (d: DemandeEnvoi) => {
      try {
        construireMimeEnvoi(BOITE, d);
        return 'accepte';
      } catch (e) {
        return (e as ErreurGmail).code;
      }
    };
    assert.equal(code(demande({ destinataire: 'x\r\nBcc: autre@exemple.test' })), 'destinataire_invalide');
    assert.equal(code(demande({ destinataire: BOITE })), 'destinataire_propre_adresse');
    assert.equal(code(demande({ destinataire: 'SAV@BOITE.TEST' })), 'destinataire_propre_adresse');
    assert.equal(code(demande({ messageId: 'sans-chevrons@boite.test' })), 'message_id_invalide');
    assert.equal(code(demande({ messageIdClient: '<a b>' })), 'message_id_invalide');
    const { entetes } = lireMime(construireMimeEnvoi(BOITE, demande({ objetOrigine: 'Sujet\r\nBcc: autre@exemple.test' })));
    assert.ok(!entetes.some((l) => /^Bcc:/i.test(l)));
  });
});

describe('envoyerMessage : un seul POST, jamais réessayé', () => {
  it('succès : POST users/me/messages/send { raw, threadId } avec le jeton, id Gmail et fil rendus', async () => {
    const { fetch, appels } = fauxFetch([json({ id: 'g1', threadId: 'f1' })]);
    assert.deepEqual(await envoyerMessage(config(fetch), demande()), { id: 'g1', threadId: 'f1' });
    assert.equal(appels.length, 1);
    assert.equal(appels[0]!.url, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
    assert.equal(appels[0]!.init.method, 'POST');
    assert.equal((appels[0]!.init.headers as Record<string, string>).authorization, 'Bearer jeton-fictif');
    const corps = JSON.parse(String(appels[0]!.init.body)) as { raw: string; threadId: string };
    assert.equal(corps.threadId, 'f1');
    assert.match(Buffer.from(corps.raw, 'base64url').toString('utf8'), /^From: sav@boite\.test\r\nTo: cliente@exemple\.test\r\n/);
  });

  it('DOCUMENTS-EQUIPE-1228 : gros message par /upload en deux parties, dans le bon fil ; 503 toujours ambigu, un seul appel', async () => {
    const lourd = demande({ pieces: [{ nom: 'guide.pdf', type: 'application/pdf', contenu: new Uint8Array(1_600_000).fill(65) }] });
    const { fetch, appels } = fauxFetch([json({ id: 'g1', threadId: 'f1' })]);
    assert.deepEqual(await envoyerMessage(config(fetch), lourd), { id: 'g1', threadId: 'f1' });
    assert.equal(appels[0]!.url, 'https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=multipart');
    const corps = Buffer.from(appels[0]!.init.body as Uint8Array).toString('utf8');
    assert.match(corps, /\r\n\r\n\{"threadId":"f1"\}\r\n--/);
    assert.match(corps, /Content-Type: message\/rfc822\r\n\r\nFrom: sav@boite\.test\r\nTo: cliente@exemple\.test\r\n/);
    const ambigu = fauxFetch([json({}, 503)]);
    await assert.rejects(envoyerMessage(config(ambigu.fetch), lourd), (e: ErreurGmail) => e.code === 'envoi_ambigu');
    assert.equal(ambigu.appels.length, 1);
  });

  it('issue ambiguë : réseau coupé, 500, 503, 2xx illisible ou sans id : envoi_ambigu, un seul appel (jamais de réessai)', async () => {
    const cas: Array<[string, Array<Response | Error>]> = [
      ['réseau', [new Error('coupé')]], ['500', [json({}, 500)]], ['503', [json({}, 503)]],
      ['illisible', [new Response('pas du json', { status: 200 })]], ['sans id', [json({ threadId: 'f1' })]], ['id vide', [json({ id: '' })]],
    ];
    for (const [nom, reponses] of cas) {
      const { fetch, appels } = fauxFetch([...reponses, json({ id: 'g-second' })]);
      await assert.rejects(envoyerMessage(config(fetch), demande()), (e: ErreurGmail) => e.code === 'envoi_ambigu', nom);
      assert.equal(appels.length, 1, `${nom} : un seul POST`);
    }
  });

  it('refus certain : 400 et 403 gardent leur statut et le code de Google, un seul appel ; 429 aussi (rien n\'est parti)', async () => {
    for (const [statut, raison] of [[400, 'invalidArgument'], [401, 'authError'], [403, 'forbidden'], [429, 'rateLimitExceeded']] as const) {
      const { fetch, appels } = fauxFetch([json({ error: { errors: [{ reason: raison }] } }, statut)]);
      await assert.rejects(envoyerMessage(config(fetch), demande()), (e: ErreurGmail) => e.statut === statut && e.code === raison, String(statut));
      assert.equal(appels.length, 1);
    }
  });

  it('refuse avant l\'appel un destinataire qui est notre boîte : aucun fetch', async () => {
    const { fetch, appels } = fauxFetch([json({ id: 'g1' })]);
    await assert.rejects(envoyerMessage(config(fetch), demande({ destinataire: BOITE })), (e: ErreurGmail) => e.code === 'destinataire_propre_adresse');
    assert.equal(appels.length, 0);
  });
});

describe('courrier interne (alertes, récapitulatif)', () => {
  const courrier = { destinataires: ['simon@exemple.test', 'equipe@exemple.test'], objet: '[SAV Brow.X] Récapitulatif du 11/11', texte: 'Décisions : 3.\n' };

  it('message neuf : From la boîte, To la liste, objet encodé, aucun fil ni In-Reply-To, texte en base64', () => {
    const mime = construireMimeCourrier(BOITE, courrier);
    const { entetes } = lireMime(mime);
    assert.equal(entetes[0], 'From: sav@boite.test');
    assert.equal(entetes[1], 'To: simon@exemple.test, equipe@exemple.test');
    assert.ok(entetes.some((l) => /^Message-ID: <sav-[0-9a-f-]{36}@boite\.test>$/.test(l)));
    assert.ok(!entetes.some((l) => /^(In-Reply-To|References|Bcc|Cc):/i.test(l)));
    assert.deepEqual(base64Parties(mime), ['Décisions : 3.\n']);
  });

  it('refuse avant tout appel : aucun destinataire, notre boîte, une adresse invalide ou à injection d\'en-tête', () => {
    const code = (destinataires: string[]): string => {
      try {
        construireMimeCourrier(BOITE, { ...courrier, destinataires });
      } catch (e) {
        return (e as ErreurGmail).code;
      }
      return 'accepte';
    };
    assert.equal(code([]), 'destinataire_invalide');
    assert.equal(code(['simon@exemple.test', 'SAV@boite.test']), 'destinataire_propre_adresse');
    assert.equal(code(['pas une adresse']), 'destinataire_invalide');
    assert.equal(code(['a@exemple.test\r\nBcc: b@exemple.test']), 'destinataire_invalide');
    assert.equal(code(['a@exemple.test,b@exemple.test']), 'destinataire_invalide');
    const { entetes } = lireMime(construireMimeCourrier(BOITE, { ...courrier, objet: 'Sujet\r\nBcc: autre@exemple.test' }));
    assert.ok(!entetes.some((l) => /^Bcc:/i.test(l)));
  });

  it('succès : un POST messages/send { raw } sans threadId, id rendu', async () => {
    const { fetch, appels } = fauxFetch([json({ id: 'g9', threadId: 't9' })]);
    assert.deepEqual(await envoyerCourrier(config(fetch), courrier), { id: 'g9' });
    assert.equal(appels.length, 1);
    assert.equal(appels[0]!.url, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
    const corps = JSON.parse(String(appels[0]!.init.body)) as Record<string, string>;
    assert.deepEqual(Object.keys(corps), ['raw']);
  });

  it('même sémantique d\'issue que l\'envoi client : 5xx et réseau ambigus, 4xx refus sûr, jamais de réessai ; boîte en destinataire : aucun fetch', async () => {
    const ambigu = fauxFetch([json({}, 503), json({ id: 'second' })]);
    await assert.rejects(envoyerCourrier(config(ambigu.fetch), courrier), (e: ErreurGmail) => e.code === 'envoi_ambigu');
    assert.equal(ambigu.appels.length, 1);
    const refus = fauxFetch([json({ error: { errors: [{ reason: 'forbidden' }] } }, 403)]);
    await assert.rejects(envoyerCourrier(config(refus.fetch), courrier), (e: ErreurGmail) => e.statut === 403 && e.code === 'forbidden');
    const propre = fauxFetch([json({ id: 'g1' })]);
    await assert.rejects(envoyerCourrier(config(propre.fetch), { ...courrier, destinataires: [BOITE] }), (e: ErreurGmail) => e.code === 'destinataire_propre_adresse');
    assert.equal(propre.appels.length, 0);
  });
});

describe('trouverEnvoi : notre Message-ID dans le fil', () => {
  const fil: FilGmail = { id: 'f1', messages: [
    message({ id: 'c1', entetes: { 'message-id': '<abc@client.test>' } }),
    message({ id: 'n1', labelIds: ['SENT'], entetes: { 'message-id': ' <SAV-1@boite.test> ' } }),
    message({ id: 'b1', labelIds: ['DRAFT'], entetes: { 'message-id': '<sav-2@boite.test>' } }),
  ] };

  it('retrouve le message (espaces et casse ignorés), jamais un brouillon, null sinon', () => {
    assert.equal(trouverEnvoi(fil, '<sav-1@boite.test>')?.id, 'n1');
    assert.equal(trouverEnvoi(fil, '<sav-2@boite.test>'), null, 'un brouillon n\'est pas un envoi');
    assert.equal(trouverEnvoi(fil, '<sav-3@boite.test>'), null);
    assert.equal(trouverEnvoi({ id: 'f', messages: [] }, '<sav-1@boite.test>'), null);
  });
});

describe('seul envoi du projet', () => {
  const IMPORT_ENVOI = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)['"`][^'"`\n]*\bgmail-envoi(?:\.ts)?['"`]/;
  it('le source n\'appelle que messages/send, sans bannière de test ni brouillon', () => {
    const source = readFileSync(new URL('./gmail-envoi.ts', import.meta.url), 'utf8');
    const chemins = [...source.matchAll(/`\$\{API\}\/([^`?]*)`/g)].map((m) => m[1]);
    assert.deepEqual(chemins, ['messages/send']);
    assert.doesNotMatch(source, /LIGNE_TEST|corpsDuBrouillon|drafts/);
    assert.equal([...source.matchAll(/\bfetch\b|f\(`/g)].length > 0, true);
  });

  // Liste blanche explicite : messages/send n'apparaît que dans ce module, et ce module n'est importé que par jobs/actions.ts.
  it('aucun autre module du dépôt n\'appelle messages/send ni n\'importe ce module hors jobs/actions.ts', () => {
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
    assert.ok(sources.includes('jobs/actions.ts') && sources.includes('connectors/gmail-brouillons.ts') && sources.includes('scripts/gmail-authorize.mjs') && sources.includes('drizzle.config.ts') && sources.includes('application/app/(app)/page.tsx'), 'la garde voit les modules du service, scripts/, la racine et les pages de l\'application compris');
    const lu = (f: string): string => readFileSync(new URL(f, racine), 'utf8');
    assert.deepEqual(sources.filter((f) => f !== 'connectors/gmail-envoi.ts' && /messages\/send|drafts\/send|\/send\b/.test(lu(f))), []);
    // Import sous toute forme : statique (apostrophes, guillemets, accent grave, import type, import nu) ou dynamique.
    assert.deepEqual(sources.filter((f) => f !== 'connectors/gmail-envoi.ts' && IMPORT_ENVOI.test(lu(f))).filter((f) => f !== 'jobs/actions.ts'), []);
  });

  it('la garde d\'import reconnaît toutes les formes d\'import du module d\'envoi', () => {
    for (const l of ["import { e } from './gmail-envoi.ts';", 'import { e } from "../connectors/gmail-envoi.ts";', "import type { C } from '../connectors/gmail-envoi.ts';",
      "const m = await import('../connectors/gmail-envoi.ts');", 'await import(`./gmail-envoi.ts`);', "import '../connectors/gmail-envoi.ts';",
      "const m = require('./gmail-envoi');"]) assert.ok(IMPORT_ENVOI.test(l), l);
    for (const l of ['// repris par connectors/gmail-envoi.ts', "import { x } from './gmail-brouillons.ts';"]) assert.ok(!IMPORT_ENVOI.test(l), l);
  });
});

describe('codeErreur : la limite quotidienne passe devant RESOURCE_EXHAUSTED', () => {
  it('un corps 429 RESOURCE_EXHAUSTED qui porte aussi dailyLimitExceeded est codé dailyLimitExceeded ; sans lui, RESOURCE_EXHAUSTED', () => {
    assert.equal(codeErreur({ error: { status: 'RESOURCE_EXHAUSTED', errors: [{ reason: 'dailyLimitExceeded' }] } }), 'dailyLimitExceeded');
    assert.equal(codeErreur({ error: { status: 'RESOURCE_EXHAUSTED', errors: [{ reason: 'other' }] } }), 'RESOURCE_EXHAUSTED');
  });
});

describe('envoi : refus de limite de Google, jamais de réessai dans le connecteur', () => {
  const reponse = (statut: number, raison: string, entetes: Record<string, string> = {}): typeof fetch =>
    (async () => new Response(JSON.stringify({ error: { errors: [{ reason: raison }] } }), { status: statut, headers: entetes })) as unknown as typeof fetch;
  const refus = async (statut: number, raison: string, entetes: Record<string, string> = {}): Promise<ErreurGmail> => {
    let n = 0;
    const base = reponse(statut, raison, entetes);
    const f = ((...a: Parameters<typeof fetch>) => (n++, base(...a))) as typeof fetch;
    const e = await envoyerMessage({ token: 't', boite: BOITE, fetch: f }, demande()).then(() => null, (x: unknown) => x as ErreurGmail);
    assert.equal(n, 1, 'un seul POST');
    return e!;
  };

  it('429 : limite de débit, Retry-After lu brut (secondes, jamais borné : l\'appelant juge), code court sûr', async () => {
    const e = await refus(429, 'rateLimitExceeded', { 'retry-after': '7' });
    assert.deepEqual([e.statut, e.code, e.attenteMs, estLimiteDeDebitEnvoi(e), estQuotaJournalier(e)], [429, 'rateLimitExceeded', 7000, true, false]);
    assert.equal((await refus(429, 'rateLimitExceeded', { 'retry-after': '3600' })).attenteMs, 3_600_000);
    assert.equal((await refus(429, 'rateLimitExceeded')).attenteMs, null);
  });

  it('403 de débit (userRateLimitExceeded) : même limite ; 403 d\'accès (forbidden) : un refus d\'accès, jamais une limite ; quota quotidien : pas une limite à attendre', async () => {
    assert.equal(estLimiteDeDebitEnvoi(await refus(403, 'userRateLimitExceeded')), true);
    assert.equal(estLimiteDeDebitEnvoi(await refus(403, 'forbidden')), false);
    const jour = await refus(403, 'dailyLimitExceeded');
    assert.deepEqual([estQuotaJournalier(jour), estLimiteDeDebitEnvoi(jour)], [true, false]);
    const jour429 = await refus(429, 'dailyLimitExceeded');
    assert.deepEqual([estQuotaJournalier(jour429), estLimiteDeDebitEnvoi(jour429)], [true, false]);
    const quota = await refus(429, 'quotaExceeded');
    assert.deepEqual([estQuotaJournalier(quota), estLimiteDeDebitEnvoi(quota)], [true, false], 'quotaExceeded sans « daily » : pas une limite de débit');
    assert.equal(estLimiteDeDebitEnvoi(await refus(400, 'invalidArgument')), false);
    assert.equal(estLimiteDeDebitEnvoi(new Error('x')), false);
  });
});

describe('e-mail marketing (lot M1)', () => {
  const lien = 'https://sav.exemple.test/desinscription/7.0123456789abcdef0123456789abcdef/confirmer';
  const courrier = { destinataire: CLIENTE, sujet: 'Nouveautés pour vous', texte: 'Bonjour,\n\n--\nPied\nhttps://sav.exemple.test/desinscription/7.x\n', desinscription: lien };

  it('message neuf : From la boîte, To la cliente seule, en-têtes de désinscription en un clic (RFC 8058), aucun fil, texte en base64', () => {
    const mime = construireMimeMarketing(BOITE, courrier);
    const { entetes } = lireMime(mime);
    assert.deepEqual(entetes.slice(0, 2), ['From: sav@boite.test', 'To: cliente@exemple.test']);
    assert.ok(entetes.includes(`List-Unsubscribe: <${lien}>`));
    assert.ok(entetes.includes('List-Unsubscribe-Post: List-Unsubscribe=One-Click'));
    assert.ok(!entetes.some((l) => /^(In-Reply-To|References|Bcc|Cc):/i.test(l)));
    assert.deepEqual(base64Parties(mime), [courrier.texte]);
  });

  it('refuse avant tout appel : adresse invalide ou à injection, notre boîte, lien non https ou à injection, marqueur à personnaliser', async () => {
    const code = (x: Partial<typeof courrier>): string => {
      try {
        construireMimeMarketing(BOITE, { ...courrier, ...x });
      } catch (e) {
        return (e as ErreurGmail).code;
      }
      return 'accepte';
    };
    assert.equal(code({ destinataire: 'a@exemple.test\r\nBcc: b@exemple.test' }), 'destinataire_invalide');
    assert.equal(code({ destinataire: 'SAV@boite.test' }), 'destinataire_propre_adresse');
    for (const d of ['http://sav.exemple.test/x', 'https://sav.exemple.test/x>\r\nBcc: b@exemple.test', 'mailto:x@exemple.test', '']) assert.equal(code({ desinscription: d }), 'desinscription_invalide', d);
    assert.equal(code({ texte: 'Code : [à personnaliser : code]' }), 'texte_a_personnaliser');
    assert.equal(code({ sujet: '[à personnaliser : objet]' }), 'texte_a_personnaliser');
    const { entetes } = lireMime(construireMimeMarketing(BOITE, { ...courrier, sujet: 'Sujet\r\nBcc: autre@exemple.test' }));
    assert.ok(!entetes.some((l) => /^Bcc:/i.test(l)));
    const propre = fauxFetch([json({ id: 'g1' })]);
    await assert.rejects(envoyerMarketing(config(propre.fetch), { ...courrier, destinataire: BOITE }), (e: ErreurGmail) => e.code === 'destinataire_propre_adresse');
    assert.equal(propre.appels.length, 0);
  });

  it('un POST { raw } sans threadId ; le fil rendu par Gmail est rendu (lot M3, réponses) ; 5xx ambigu jamais réessayé', async () => {
    const ok = fauxFetch([json({ id: 'g9', threadId: 't9' })]);
    assert.deepEqual(await envoyerMarketing(config(ok.fetch), courrier), { id: 'g9', threadId: 't9' });
    const sansFil = fauxFetch([json({ id: 'g8' })]);
    assert.deepEqual(await envoyerMarketing(config(sansFil.fetch), courrier), { id: 'g8', threadId: null });
    assert.deepEqual([ok.appels.length, Object.keys(JSON.parse(String(ok.appels[0]!.init.body)) as object)], [1, ['raw']]);
    const ambigu = fauxFetch([json({}, 503), json({ id: 'second' })]);
    await assert.rejects(envoyerMarketing(config(ambigu.fetch), courrier), (e: ErreurGmail) => e.code === 'envoi_ambigu');
    assert.equal(ambigu.appels.length, 1);
  });
});

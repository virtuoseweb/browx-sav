import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { ATTENTE_MAX_MS, decoderFil, delaiRetryAfter, ErreurGmail, getThread, htmlVersTexte, reessais } from '../connectors/gmail.ts';
import { agreger, cleErreurLecture, construireFil, lireTousLesFils, lireUnFil, mapLimite, parserFormulaire, scanner } from './extract.ts';
import type { Contexte, Resultat } from './extract.ts';
import { somme } from '../core/leak-check.ts';
import type { ThreadRecord } from '../core/types.ts';

interface FixMsg {
  id: string; date: string; labelIds: string[]; headers: Record<string, string>; texte?: string[]; html?: string;
}
interface FixFil { id: string; attachments?: string[]; messages: FixMsg[] }
const fix = JSON.parse(readFileSync(new URL('../fixtures/m1/fils.json', import.meta.url), 'utf8')) as {
  boite: string; fils: FixFil[]; libelles: Record<string, string>;
};

const b64 = (s: string): string => Buffer.from(s, 'utf8').toString('base64url');

// Reconstruit la forme réelle de l'API Gmail (multipart imbriqué, base64url).
function versGmail(f: FixFil): Parameters<typeof decoderFil>[0] {
  return {
    id: f.id,
    messages: f.messages.map((m) => {
      const alternatives: object[] = [];
      if (m.texte) alternatives.push({ mimeType: 'text/plain', headers: [{ name: 'Content-Type', value: 'text/plain; charset="UTF-8"' }], body: { data: b64(m.texte.join('\n')) } });
      if (m.html) alternatives.push({ mimeType: 'text/html', body: { data: b64(m.html) } });
      const corps = { mimeType: 'multipart/alternative', parts: alternatives };
      const piece = f.attachments && m === f.messages[0]
        ? [{ mimeType: 'application/pdf', filename: f.attachments[0], body: { attachmentId: 'ATT1', size: 10 } }]
        : [];
      return {
        id: m.id, labelIds: m.labelIds, internalDate: String(Date.parse(m.date)),
        payload: {
          mimeType: 'multipart/mixed',
          headers: Object.entries(m.headers).map(([name, value]) => ({ name, value })),
          parts: [corps, ...piece],
        },
      };
    }),
  } as Parameters<typeof decoderFil>[0];
}

const ctx: Contexte = { boite: fix.boite, libelles: new Map(Object.entries(fix.libelles)) };
const resultats = new Map<string, Resultat>(fix.fils.map((f) => [f.id, construireFil(decoderFil(versGmail(f)), ctx)]));
const garde = (id: string): ThreadRecord => {
  const r = resultats.get(id)!;
  assert.equal(r.type, 'garde', id);
  return (r as Extract<Resultat, { type: 'garde' }>).record;
};

test('exclusions : un cas par type', () => {
  const raison = (id: string): string => {
    const r = resultats.get(id)!;
    return r.type === 'exclu' ? r.raison : 'garde';
  };
  assert.equal(raison('fil-auto'), 'reponse_automatique');
  assert.equal(raison('fil-rebond'), 'rebond');
  assert.equal(raison('fil-propre'), 'propre_adresse');
  assert.equal(raison('fil-futurlog'), 'futurlog');
  assert.equal(raison('fil-notif'), 'notification');
  assert.equal(raison('fil-liste'), 'liste_diffusion');
  assert.equal(raison('fil-vide'), 'sans_texte');
  assert.equal(raison('fil-propre-formulaire'), 'propre_adresse');
  assert.equal(raison('fil-propre-sans-marqueur'), 'propre_adresse');
});

test('propre_adresse : Reply-To externe et marqueur de formulaire comptés sans lire le texte', () => {
  const { summary, diagnostic } = agreger([...resultats.values()], 90);
  assert.equal(summary.excluded.propre_adresse, 3);
  assert.deepEqual(diagnostic.propreAdresse, { total: 3, replyToExterne: 1, shopifyOuFormulaire: 1 });
  assert.deepEqual(diagnostic.keptParSource, { formulaire: 2, email: 2 });
});

test('formulaire fr : champs, catégorie, réponses, suites', () => {
  const r = garde('fil-form-fr');
  assert.equal(r.source, 'formulaire');
  assert.equal(r.formCategory, 'Livraison / Suivi de colis');
  assert.deepEqual(r.labels, ['SAV/Livraison']);
  assert.equal(r.followUps, 1);
  assert.equal(r.messageCount, 3);
  assert.equal(r.teamReplies.length, 1);
  assert.match(r.teamReplies[0], /^Bonjour \[NOM\],/);
  assert.ok(!r.teamReplies[0].includes('Cordialement'));
  assert.match(r.customerText, /\[COMMANDE\]/);
  assert.match(r.customerText, /\[URL:colisprive\.com\]/);
  assert.ok(!r.customerText.includes('Cordialement'));
  assert.match(r.id, /^[0-9a-f]{16}$/);
  assert.equal(r.date, '2026-10-12T10:32:00.000Z');
});

test('formulaire it, e-mail libre (pièce jointe, nom encodé) et html', () => {
  const it = garde('fil-form-it');
  assert.equal(it.source, 'formulaire');
  assert.equal(it.formCategory, null);
  assert.match(it.customerText, /\[ADRESSE\]/);
  assert.match(it.teamReplies[0], /^Ciao \[NOM\],/);

  const libre = garde('fil-libre');
  assert.equal(libre.source, 'email');
  assert.equal(libre.hasAttachments, true);
  assert.ok(!libre.customerText.includes('Bidon') && !libre.customerText.includes('Peupliers'));
  assert.ok(!libre.customerText.includes('merci pour votre achat'), 'historique cité retiré');
  assert.match(libre.customerText, /\[IBAN\]/);

  const html = garde('fil-html');
  assert.ok(!html.customerText.includes('confidentiel'));
  assert.match(html.customerText, /\[TEL\]/);
  assert.equal(html.hasAttachments, false);
});

test('aucun enregistrement conservé ne fuit, compteurs agrégés à zéro', () => {
  const { records, summary } = agreger([...resultats.values()], 90);
  assert.equal(summary.threadsSeen, fix.fils.length);
  assert.equal(summary.kept, 4);
  assert.equal(summary.kept + Object.values(summary.excluded).reduce((a, b) => a + b, 0), summary.threadsSeen);
  assert.deepEqual(summary.readErrors, {});
  assert.deepEqual(Object.values(summary.leaks).filter((n) => n !== 0), []);
  const texte = JSON.stringify(records).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  for (const s of ['martine', 'testeur', 'provola', 'exemplaire', 'paulette', 'exemple.invalid', 'fil-form', '6a1234', 'lilas']) {
    assert.ok(!texte.includes(s), s);
  }
});

test('le contrôle de fuite attrape un enregistrement non anonymisé', () => {
  const sale: ThreadRecord = { ...garde('fil-libre'), customerText: 'écrire à fuite@exemple.invalid' };
  assert.ok(somme(scanner(sale, [])) > 0);
});

test('parserFormulaire : champ « Nom de l’entreprise » connu, sa valeur ne passe ni dans le nom ni dans le message (ref33)', () => {
  const f = parserFormulaire('Nom:\nAda Fictive\nNom De L\'entreprise:\nInstitut Exemple\nE-mail:\na@b.invalid\nQuel Est Le Sujet De Votre Demande ?:\nAutre demande\nMessage:\nbonjour');
  assert.equal(f?.nom, 'Ada Fictive');
  assert.equal(f?.categorie, 'Autre demande');
  assert.equal(f?.message, 'bonjour');
  assert.equal(JSON.stringify(f).includes('Institut'), false);
});

test('parserFormulaire : valeur sur la ligne suivante ou sur la même ligne', () => {
  const f = parserFormulaire('Nom:\nAda Fictive\nE-mail:\na@b.invalid\nMessage: bonjour\nsuite');
  assert.deepEqual(f, { nom: 'Ada Fictive', categorie: null, commande: null, message: 'bonjour\nsuite', email: 'a@b.invalid', telephone: null, pays: null });
  const g = parserFormulaire('Nom:\nAda Fictive\nE-mail:\na@b.invalid\nNuméro De Commande #:\n#12345\nMessage:\nbonjour');
  assert.equal(g?.commande, '#12345');
  assert.equal(parserFormulaire('texte libre sans champs'), null);
});

test('parserFormulaire : libellés de catégorie it, es, en du formulaire en ligne', () => {
  const libelles = ["Qual è l'oggetto della tua richiesta?", '¿Cuál es el motivo de tu consulta?', 'What is your request about?'];
  for (const libelle of libelles) {
    const f = parserFormulaire(`Nome:\nAda Fictive\nEmail:\na@b.invalid\nOrder number:\n#12345\n${libelle}:\nSuivi\nMessage:\nciao`);
    assert.equal(f?.categorie, 'Suivi', libelle);
    assert.equal(f?.commande, '#12345', libelle);
  }
});

test('htmlVersTexte : blockquote retiré, entités décodées', () => {
  assert.equal(htmlVersTexte('<p>a&nbsp;&amp;&#233;</p><blockquote>x</blockquote><p>b<br>c</p>'), 'a &é\n\nb\nc');
});

test('getThread réessaie sur 429 et 503 puis réussit ; échec sans fuite de corps', async () => {
  const vrai = globalThis.fetch;
  const avant = { ...reessais };
  reessais.attenteBaseMs = 1;
  reessais.attenteQuotaMs = 1;
  let appels = 0;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    assert.equal(init?.method, 'GET');
    appels++;
    if (appels === 1) return new Response('{}', { status: 429 });
    if (appels === 2) return new Response('{}', { status: 503 });
    return new Response(JSON.stringify(versGmail(fix.fils[0])), { status: 200 });
  }) as typeof fetch;
  try {
    const fil = await getThread('jeton', 'abc');
    assert.equal(appels, 3);
    assert.equal(fil.messages.length, 3);
    appels = 0;
    globalThis.fetch = (async () => { appels++; return new Response('{"error":{"status":"PERMISSION_DENIED","message":"secret@x.fr"}}', { status: 403 }); }) as typeof fetch;
    await assert.rejects(getThread('jeton', 'abc'), (e: Error) => {
      assert.equal(appels, 1);
      assert.ok(!e.message.includes('secret'));
      return /403/.test(e.message);
    });
  } finally {
    globalThis.fetch = vrai;
    Object.assign(reessais, avant);
  }
});

test('mapLimite respecte la concurrence maximale', async () => {
  let actifs = 0;
  let pic = 0;
  await mapLimite([...Array(20).keys()], 5, async () => {
    pic = Math.max(pic, ++actifs);
    await new Promise((r) => setTimeout(r, 2));
    actifs--;
  });
  assert.equal(pic, 5);
});

test('CLI : variables absentes, code 1 sans réseau, code imprimé par le script', () => {
  const r = spawnSync('node', ['eval/extract.ts', '--days', '90'], {
    cwd: new URL('..', import.meta.url), env: { PATH: process.env.PATH }, encoding: 'utf8',
  });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /SAV_MAILBOX/);
  assert.match(r.stdout.trim().split('\n').at(-1) ?? '', /^code de sortie : 1$/);
});

test('CLI : --help sans effet de bord (ni variables, ni réseau, ni fichier)', () => {
  const r = spawnSync('node', ['eval/extract.ts', '--help'], {
    cwd: new URL('..', import.meta.url), env: { PATH: process.env.PATH }, encoding: 'utf8',
  });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /Usage/);
  assert.match(r.stdout.trim().split('\n').at(-1) ?? '', /^code de sortie : 0$/);
  assert.equal(r.stderr, '');
});

// ---------- lot de correction : chemin réel decoderFil -> construireFil -> scanner (données fictives) ----------

function partieTexte(texte: string): object {
  return { mimeType: 'text/plain', body: { data: b64(texte) } };
}
function filBrut(opts: {
  de: string; objet?: string; corps?: object[]; parts?: object[]; reponseA?: string;
}): Parameters<typeof decoderFil>[0] {
  const headers = [
    { name: 'From', value: opts.de }, { name: 'To', value: fix.boite }, { name: 'Subject', value: opts.objet ?? 'Mon colis' },
    ...(opts.reponseA ? [{ name: 'Reply-To', value: opts.reponseA }] : []),
  ];
  return {
    id: 'brut-1',
    messages: [{
      id: 'm1', labelIds: [], internalDate: String(Date.parse('2026-10-12T10:00:00Z')),
      payload: { mimeType: 'multipart/mixed', headers, parts: opts.parts ?? opts.corps },
    }],
  } as Parameters<typeof decoderFil>[0];
}
const passer = (fil: Parameters<typeof decoderFil>[0]): { json: string; fuites: number } => {
  const r = construireFil(decoderFil(fil), ctx);
  if (r.type !== 'garde') return { json: `exclu:${r.raison}`, fuites: 0 };
  return { json: sans(JSON.stringify(r.record)), fuites: somme(scanner(r.record, r.noms)) };
};
const sans = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

test('chemin réel : signature « Merci, » sans nom d\'en-tête, aucun secret ne survit et la barrière vaut 0', () => {
  const corps = [
    'Bonjour,', 'Où est mon colis ?', '', 'Merci,', 'Martine Testeur', 'Institut Belle Ombre', '12 cours Mirabeau',
    '06/12/34/56/78', 'martine.testeur (at) gmail.com', 'martine.t @ gmail.com',
  ].join('\n');
  const { json, fuites } = passer(filBrut({ de: 'martine.t@exemple.invalid', corps: [partieTexte(corps)] }));
  for (const s of ['martine', 'testeur', 'belle ombre', 'mirabeau', '06/12', 'gmail']) assert.ok(!json.includes(s), `${s} : ${json}`);
  assert.equal(fuites, 0, json);
});

test('chemin réel : nom en texte libre sans signature, la barrière ou l\'anonymiseur l\'arrête', () => {
  const corps = 'Bonjour,\nJe suis Martine Testeur, ma collègue Sandrine Exemple a commandé.\nOù est le colis ?';
  const { json, fuites } = passer(filBrut({ de: 'martine.t@exemple.invalid', corps: [partieTexte(corps)] }));
  assert.ok((!json.includes('testeur') && !json.includes('exemple ')) || fuites > 0, json);
  assert.ok(!json.includes('testeur') || fuites > 0, json);
});

test('chemin réel : nom connu séparé par des cellules de tableau html', () => {
  const html = '<table><tr><td>Martine</td><td>Testeur</td></tr></table><p>Où est mon colis ?</p>';
  assert.equal(htmlVersTexte(html).split('\n')[0], 'Martine Testeur');
  const fil = filBrut({
    de: 'Martine Testeur <martine.t@exemple.invalid>',
    corps: [{ mimeType: 'text/html', body: { data: b64(html) } }],
  });
  const { json, fuites } = passer(fil);
  assert.ok(!json.includes('martine') && !json.includes('testeur'), json);
  assert.equal(fuites, 0, json);
});

test('chemin réel : un e-mail joint (message/rfc822) n\'entre jamais dans le texte client', () => {
  const joint = { mimeType: 'message/rfc822', body: { attachmentId: 'A1' }, parts: [partieTexte('Paulette Interne, cours Lafayette')] };
  const fil = filBrut({ de: 'client@exemple.invalid', parts: [partieTexte('Où est mon colis ?'), joint] });
  const r = construireFil(decoderFil(fil), ctx);
  assert.equal(r.type, 'garde');
  const rec = (r as Extract<Resultat, { type: 'garde' }>).record;
  assert.ok(!sans(rec.customerText).includes('paulette'), rec.customerText);
  assert.equal(rec.hasAttachments, true);
  const att = { mimeType: 'text/plain', headers: [{ name: 'Content-Disposition', value: 'attachment' }], body: { data: b64('Secret Interne') } };
  const r2 = construireFil(decoderFil(filBrut({ de: 'client@exemple.invalid', parts: [partieTexte('Où est mon colis ?'), att] })), ctx);
  assert.ok(!sans(JSON.stringify(r2)).includes('secret'));
});

test('chemin réel : formulaire reconnu mais illisible, le corps entier n\'est jamais conservé', () => {
  const corps = 'Name:\nMartine Testeur\nEmail: martine.t@exemple.invalid\nMensagem: Where is my parcel';
  const fil = filBrut({
    de: 'Shopify <mailer@shopify.com>', objet: 'New customer message on Boutique Fictive',
    reponseA: 'martine.t@exemple.invalid', corps: [partieTexte(corps)],
  });
  const { json, fuites } = passer(fil);
  assert.equal(json, 'exclu:autre');
  assert.equal(fuites, 0, json);
});

test('parserFormulaire : libellé « Body » reconnu', () => {
  assert.equal(parserFormulaire('Name:\nAda Fictive\nEmail: a@b.invalid\nBody: hello')?.message, 'hello');
});

test('chemin réel : téléphone espagnol et insécables, jamais en clair', () => {
  const corps = 'Hola, mi paquete no llega.\nLlamar al 612.34.56.78 o al 06\u00a012\u202f34 56 78.';
  const { json, fuites } = passer(filBrut({ de: 'client@exemple.invalid', corps: [partieTexte(corps)] }));
  assert.ok(!json.includes('612.34') && !json.includes('12 34 56'), json);
  assert.equal(fuites, 0, json);
});

// ---------- limites de débit 403, codes sûrs, deuxième passe ----------

const reponse403 = (corps: unknown): Response => new Response(JSON.stringify(corps), { status: 403 });

async function avecFetch<T>(f: typeof fetch, corps: () => Promise<T>): Promise<T> {
  const vrai = globalThis.fetch;
  const avant = { ...reessais };
  reessais.attenteBaseMs = 1;
  reessais.attenteQuotaMs = 1;
  reessais.max = 2;
  globalThis.fetch = f;
  try {
    return await corps();
  } finally {
    globalThis.fetch = vrai;
    Object.assign(reessais, avant);
  }
}

test('403 de limite de débit réessayé quel que soit l\'endroit de la raison, puis ErreurGmail avec code sûr', async () => {
  const formes: Array<[string, unknown, string]> = [
    ['errors[].reason', { error: { errors: [{ reason: 'rateLimitExceeded' }] } }, 'rateLimitExceeded'],
    ['errors[].reason user', { error: { errors: [{ reason: 'userRateLimitExceeded' }] } }, 'userRateLimitExceeded'],
    ['status', { error: { status: 'RESOURCE_EXHAUSTED', errors: [] } }, 'RESOURCE_EXHAUSTED'],
    ['details[].reason', { error: { status: 'PERMISSION_DENIED', details: [{ reason: 'RATE_LIMIT_EXCEEDED' }] } }, 'RATE_LIMIT_EXCEEDED'],
    ['concurrent', { error: { errors: [{ reason: 'concurrentLimitExceeded' }] } }, 'concurrentLimitExceeded'],
  ];
  for (const [nom, corps, code] of formes) {
    let appels = 0;
    await avecFetch((async () => { appels++; return reponse403(corps); }) as typeof fetch, async () => {
      await assert.rejects(getThread('jeton', 'abc'), (e: unknown) => {
        assert.ok(e instanceof ErreurGmail, nom);
        assert.equal(e.statut, 403, nom);
        assert.equal(e.code, code, nom);
        assert.match(e.message, new RegExp(`403 \\(${code}\\)`), nom);
        return true;
      });
    });
    assert.equal(appels, 3, `${nom} : 1 appel + 2 réessais`);
  }
});

test('403 de limite de débit : réessai puis succès ; 403 de droit ou de forme inconnue : jamais réessayé', async () => {
  let appels = 0;
  await avecFetch((async () => {
    appels++;
    return appels === 1 ? reponse403({ error: { details: [{ reason: 'RATE_LIMIT_EXCEEDED' }] } }) : new Response(JSON.stringify(versGmail(fix.fils[0])), { status: 200 });
  }) as typeof fetch, async () => {
    assert.equal((await getThread('jeton', 'abc')).messages.length, 3);
  });
  assert.equal(appels, 2);

  for (const corps of [
    { error: { errors: [{ reason: 'insufficientPermissions' }], status: 'PERMISSION_DENIED' } },
    { error: { details: 'rate limit' } },
    'pas du json',
    null,
  ]) {
    appels = 0;
    await avecFetch((async () => { appels++; return reponse403(corps); }) as typeof fetch, async () => {
      await assert.rejects(getThread('jeton', 'abc'), (e: unknown) => e instanceof ErreurGmail && e.statut === 403);
    });
    assert.equal(appels, 1, JSON.stringify(corps));
  }
});

test('code d\'erreur : filtré par /^[A-Za-z_]{1,40}$/, jamais de texte libre dans le message', async () => {
  await avecFetch((async () => reponse403({ error: { status: 'secret@x.fr', errors: [{ reason: 'a b' }], message: 'Marie Testeur' } })) as typeof fetch, async () => {
    await assert.rejects(getThread('jeton', 'abc'), (e: unknown) => {
      assert.ok(e instanceof ErreurGmail);
      assert.equal(e.code, 'inconnue');
      assert.ok(!/secret|Marie|Testeur/.test(e.message));
      return true;
    });
  });
});

test('cleErreurLecture : statut et code sûr seulement', () => {
  assert.equal(cleErreurLecture(new ErreurGmail(403, 'x', 'rateLimitExceeded')), '403:rateLimitExceeded');
  assert.equal(cleErreurLecture(new ErreurGmail(0, 'x', 'reseau')), '0:reseau');
  assert.equal(cleErreurLecture(new ErreurGmail(500, 'x', 'a@b.fr')), '500:inconnue');
  assert.equal(cleErreurLecture(new Error('secret@x.fr Marie')), 'erreur:interne');
  assert.equal(cleErreurLecture('texte'), 'erreur:interne');
});

test('lireUnFil : erreur API -> erreur_lecture avec clé 403:code, message console sans texte libre', async () => {
  const lignes: string[] = [];
  const r = await avecFetch((async () => reponse403({ error: { errors: [{ reason: 'rateLimitExceeded', message: 'Marie Testeur' }] } })) as typeof fetch, () =>
    lireUnFil('abc', async () => 'jeton', ctx, (m) => lignes.push(m)));
  assert.deepEqual(r, { type: 'exclu', raison: 'erreur_lecture', erreur: '403:rateLimitExceeded' });
  assert.deepEqual(lignes, ['échec de lecture d\'un fil (403 rateLimitExceeded)']);
});

test('agreger : exclusion erreur_lecture distincte de autre, histogramme readErrors', () => {
  const rs: Resultat[] = [
    { type: 'exclu', raison: 'erreur_lecture', erreur: '403:rateLimitExceeded' },
    { type: 'exclu', raison: 'erreur_lecture', erreur: '403:rateLimitExceeded' },
    { type: 'exclu', raison: 'erreur_lecture', erreur: '500:backendError' },
    { type: 'exclu', raison: 'autre' },
  ];
  const { summary } = agreger(rs, 90);
  assert.equal(summary.excluded.erreur_lecture, 3);
  assert.equal(summary.excluded.autre, 1);
  assert.deepEqual(summary.readErrors, { '403:rateLimitExceeded': 2, '500:backendError': 1 });
});

test('lireTousLesFils : concurrence 3, seconde passe séquentielle après pause, fil relu sorti de erreur_lecture', async () => {
  const ids = [...Array(10).keys()].map((i) => `f${i}`);
  const ok = (id: string): Resultat => ({ type: 'exclu', raison: 'sans_texte', erreur: id });
  const echec: Resultat = { type: 'exclu', raison: 'erreur_lecture', erreur: '403:rateLimitExceeded' };
  const essais = new Map<string, number>();
  let actifs = 0;
  let pic = 0;
  let fin1 = 0;
  let debut2 = 0;
  const journal: string[] = [];
  const bilan = await lireTousLesFils(ids, async (id) => {
    const n = (essais.get(id) ?? 0) + 1;
    essais.set(id, n);
    if (n === 2 && !debut2) debut2 = Date.now();
    pic = Math.max(pic, ++actifs);
    await new Promise((r) => setTimeout(r, 3));
    actifs--;
    if (n === 1) fin1 = Date.now();
    if (n === 1 && ['f1', 'f4', 'f7'].includes(id)) return echec;
    if (n === 2 && id === 'f7') return echec; // toujours en échec à la seconde passe
    return ok(id);
  }, { pauseMs: 60, journal: (l) => journal.push(l) });
  assert.ok(pic <= 3 && pic >= 2, `pic de concurrence ${pic}`);
  assert.equal(bilan.echecsPremierePasse, 3);
  assert.equal(bilan.relus, 2);
  assert.ok(debut2 - fin1 >= 55, `pause de 60 ms respectée (${debut2 - fin1})`);
  assert.deepEqual(bilan.resultats.map((r) => (r.type === 'exclu' ? r.raison : 'garde')),
    ids.map((id) => (id === 'f7' ? 'erreur_lecture' : 'sans_texte')));
  assert.equal(essais.get('f0'), 1, 'un fil réussi n\'est jamais relu');
  assert.equal(essais.get('f4'), 2);
  assert.equal(journal.length, 2);
  const { summary } = agreger(bilan.resultats, 90);
  assert.deepEqual(summary.readErrors, { '403:rateLimitExceeded': 1 });
});

test('lireTousLesFils : seconde passe strictement séquentielle, absente sans échec', async () => {
  let actifs = 0;
  let pic2 = 0;
  const appels = new Map<string, number>();
  const bilan = await lireTousLesFils(['a', 'b', 'c', 'd'], async (id) => {
    const n = (appels.get(id) ?? 0) + 1;
    appels.set(id, n);
    actifs++;
    if (n === 2) pic2 = Math.max(pic2, actifs);
    await new Promise((r) => setTimeout(r, 2));
    actifs--;
    return n === 1 ? { type: 'exclu', raison: 'erreur_lecture', erreur: '429:rateLimitExceeded' } : { type: 'exclu', raison: 'sans_texte' };
  }, { pauseMs: 0 });
  assert.equal(pic2, 1);
  assert.equal(bilan.relus, 4);
  const sans = await lireTousLesFils(['a', 'b'], async () => ({ type: 'exclu', raison: 'sans_texte' }), { pauseMs: 10_000 });
  assert.equal(sans.echecsPremierePasse, 0);
});

test('chemin réel : objet et libellés ne laissent passer aucun nom, la barrière le mesure (constat bloquant)', () => {
  const fil = filBrut({ de: 'client@exemple.invalid', objet: 'Colis pour Gwendoline Kerbrat, Quimper', corps: [partieTexte('Où est mon colis ?')] });
  (fil.messages![0] as { labelIds: string[] }).labelIds = ['L1'];
  const ctxL: Contexte = { ...ctx, libelles: new Map([['L1', 'Clients/Kerbrat Gwendoline']]) };
  const r = construireFil(decoderFil(fil), ctxL);
  assert.equal(r.type, 'garde');
  if (r.type !== 'garde') return;
  const json = sans(JSON.stringify(r.record));
  for (const m of ['gwendoline', 'kerbrat', 'quimper']) assert.ok(!json.includes(m), `${m} : ${json}`);
  assert.equal(somme(scanner(r.record, r.noms)), 0);
  // la barrière voit un nom resté dans l'objet (mutant : enregistrement non masqué)
  const fautif = { ...r.record, subject: 'Colis pour Gwendoline Kerbrat' };
  assert.ok(scanner(fautif, r.noms).nom_probable > 0);
  const fautifLibelle = { ...r.record, labels: ['Clients Kerbrat Gwendoline'] };
  assert.ok(scanner(fautifLibelle, r.noms).nom_probable > 0);
  const agr = agreger([r], 90);
  assert.equal(agr.diagnostic.champs.subject.apres.nom_probable.occurrences, 0);
  assert.ok(agr.diagnostic.champs.subject.avant.nom_probable.occurrences > 0, 'le diagnostic mesure l\'objet au lieu d\'afficher 0 par construction');
  assert.ok(agr.diagnostic.champs.labels.avant.nom_probable.occurrences > 0);
});

test('Retry-After : secondes ou date HTTP, plafonné à 60 s, illisible ignoré', () => {
  const t0 = Date.parse('2026-11-06T10:00:00Z');
  assert.equal(delaiRetryAfter('2', t0), 2000);
  assert.equal(delaiRetryAfter('86400', t0), ATTENTE_MAX_MS);
  assert.equal(delaiRetryAfter(new Date(t0 + 5000).toUTCString(), t0), 5000);
  assert.equal(delaiRetryAfter(new Date(t0 + 3_600_000).toUTCString(), t0), ATTENTE_MAX_MS);
  assert.equal(delaiRetryAfter(new Date(t0 - 5000).toUTCString(), t0), null);
  assert.equal(delaiRetryAfter('n\'importe quoi', t0), null);
  assert.equal(delaiRetryAfter(null, t0), null);
  assert.equal(delaiRetryAfter('0', t0), null);
});

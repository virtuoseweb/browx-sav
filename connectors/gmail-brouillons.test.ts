import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  LIGNE_TEST, construireMime, normaliserTexte, corpsDuBrouillon, creerBrouillon, empreinteTexte, estANous, lireProfil, objetDeReponse, reessaisBrouillons,
  sansNosBrouillons, supprimerBrouillon,
} from './gmail-brouillons.ts';
import type { ConfigBrouillons, DemandeBrouillon } from './gmail-brouillons.ts';
import { ErreurGmail, decoderMessage, decoderMotsEncodes } from './gmail.ts';
import type { FilGmail, MessageGmail } from './gmail.ts';

// Adresses et clé fictives seulement. La clé est posée avant le calcul d'EMPREINTE ci-dessous (empreinteTexte l'exige à l'appel).
const CLE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
process.env.SAV_CLE_HACHAGE = CLE;
const BOITE = 'sav@boite.test';
const b64 = (s: string): string => Buffer.from(s, 'utf8').toString('base64url');

const demande = (extra: Partial<DemandeBrouillon> = {}): DemandeBrouillon => ({
  filId: 'f1', messageIdClient: '<abc@client.test>', objetOrigine: 'Où est mon colis ?', code: 'T1',
  fichier: 'client-colisee-en-attente.fr.md', texte: 'Bonjour,\n\nMerci pour votre message.', pieces: [], ...extra,
});

// Lecture du MIME construit : en-têtes de tête, parties décodées.
function lireMime(mime: string): { entetes: string[]; corps: string } {
  const [tete, ...reste] = mime.split('\r\n\r\n');
  return { entetes: tete!.split('\r\n'), corps: reste.join('\r\n\r\n') };
}
const base64Parties = (mime: string): string[] =>
  [...mime.matchAll(/Content-Transfer-Encoding: base64\r\n(?:[^\r\n]+\r\n)*\r\n([A-Za-z0-9+/=\r\n]+)/g)].map((m) =>
    Buffer.from(m[1]!.replace(/\r\n/g, ''), 'base64').toString('utf8'));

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
const json = (corps: unknown, statut = 200): Response =>
  new Response(statut === 204 ? null : JSON.stringify(corps), { status: statut, headers: { 'content-type': 'application/json' } });
const config = (f: typeof fetch): ConfigBrouillons => ({ token: 'jeton-fictif', boite: BOITE, fetch: f });

const brouillonLu = (to: string, texte: string, cc?: string, bcc?: string) => ({
  id: 'd1',
  message: {
    id: 'm9', threadId: 'f1', labelIds: ['DRAFT'],
    payload: {
      mimeType: 'text/plain',
      headers: [
        { name: 'From', value: BOITE }, { name: 'To', value: to }, ...(cc ? [{ name: 'Cc', value: cc }] : []),
        ...(bcc ? [{ name: 'Bcc', value: bcc }] : []),
      ],
      body: { data: b64(texte) },
    },
  },
});
// Corps d'un brouillon du service et son empreinte, telle qu'enregistrée à la création.
const CORPS = corpsDuBrouillon('T1', 'client-colisee-en-attente.fr.md', 'Bonjour,\n\nMerci pour votre message.');
const EMPREINTE = empreinteTexte(CORPS);

beforeEach(() => {
  reessaisBrouillons.attenteBaseMs = 0;
});

describe('brouillon adressé à la boîte, dans le fil d\'origine (sûreté par construction)', () => {
  it('From et To valent la boîte seule ; In-Reply-To et References portent le Message-ID du client ; objet Re:', () => {
    const { entetes } = lireMime(construireMime(BOITE, demande()));
    assert.ok(entetes.includes(`From: ${BOITE}`));
    assert.ok(entetes.includes(`To: ${BOITE}`));
    assert.ok(entetes.includes('In-Reply-To: <abc@client.test>'));
    assert.ok(entetes.includes('References: <abc@client.test>'));
    assert.deepEqual(entetes.filter((e) => /^(to|cc|bcc|from):/i.test(e)).length, 2);
    const sujet = entetes.find((e) => e.startsWith('Subject: '))!.slice(9);
    assert.equal(decoderMotsEncodes(sujet.replace(/\r\n /g, ' ')), 'Re: Où est mon colis ?');
  });

  it('corps : ligne de test, ligne de présentation du modèle, puis le texte rendu', () => {
    const [texte] = base64Parties(construireMime(BOITE, demande()));
    assert.equal(texte, corpsDuBrouillon('T1', 'client-colisee-en-attente.fr.md', 'Bonjour,\n\nMerci pour votre message.'));
    assert.equal(texte, `${LIGNE_TEST}\nRéponse prévue pour la cliente de ce fil (modèle T1, client-colisee-en-attente.fr.md) :\n\nBonjour,\n\nMerci pour votre message.`);
  });

  it('pièces jointes : multipart/mixed, fichier en base64 au nom du modèle', () => {
    const contenu = new Uint8Array([37, 80, 68, 70, 0, 255]);
    const mime = construireMime(BOITE, demande({ pieces: [{ nom: 'attestation.pdf', type: 'application/pdf', contenu }] }));
    assert.match(mime, /Content-Type: multipart\/mixed; boundary="([^"]+)"/);
    assert.match(mime, /Content-Disposition: attachment; filename="attestation\.pdf"/);
    const brut = /filename="attestation\.pdf"\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)/.exec(mime)![1]!;
    assert.deepEqual(new Uint8Array(Buffer.from(brut.replace(/\r\n/g, ''), 'base64')), contenu);
  });

  it('un objet avec retour à la ligne n\'injecte aucun en-tête ; Re: dédoublonné', () => {
    const { entetes } = lireMime(construireMime(BOITE, demande({ objetOrigine: 'Colis\r\nBcc: cliente@client.test' })));
    assert.ok(!entetes.some((e) => /^bcc:/i.test(e)));
    assert.equal(objetDeReponse('Re: RE:  Colis'), 'Re: Colis');
    assert.equal(objetDeReponse('TR: Colis'), 'Re: TR: Colis');
    assert.equal(objetDeReponse(''), 'Re:');
  });

  it('Message-ID illisible ou boîte invalide : refus avant tout appel', () => {
    assert.throws(() => construireMime(BOITE, demande({ messageIdClient: 'abc' })), (e: ErreurGmail) => e.code === 'message_id_invalide');
    assert.throws(() => construireMime('sav@boite.test\r\nBcc: x@y.test', demande()), (e: ErreurGmail) => e.code === 'boite_invalide');
  });
});

describe('drafts.create, drafts.get, drafts.delete', () => {
  it('création : POST users/me/drafts { message: { raw, threadId } }, rend l\'id et le fil', async () => {
    const { fetch, appels } = fauxFetch([json({ id: 'd1', message: { id: 'm9', threadId: 'f1' } })]);
    assert.deepEqual(await creerBrouillon(config(fetch), demande()), { id: 'd1', threadId: 'f1' });
    assert.equal(appels.length, 1);
    assert.equal(appels[0]!.url, 'https://gmail.googleapis.com/gmail/v1/users/me/drafts');
    assert.equal(appels[0]!.init.method, 'POST');
    const corps = JSON.parse(String(appels[0]!.init.body)) as { message: { raw: string; threadId: string } };
    assert.equal(corps.message.threadId, 'f1');
    assert.match(Buffer.from(corps.message.raw, 'base64url').toString('utf8'), new RegExp(`\\r\\nTo: ${BOITE}\\r\\n`));
  });

  it('création : 2xx au corps illisible = issue ambiguë (creation_ambigue), aucun réessai', async () => {
    const { fetch, appels } = fauxFetch([new Response('pas du json', { status: 200 })]);
    await assert.rejects(creerBrouillon(config(fetch), demande()), (e: ErreurGmail) => e.code === 'creation_ambigue');
    assert.equal(appels.length, 1);
  });

  it('création en échec (500) : aucun réessai, un 5xx peut déjà avoir créé le brouillon', async () => {
    const { fetch, appels } = fauxFetch([json({ error: { status: 'INTERNAL' } }, 500)]);
    await assert.rejects(creerBrouillon(config(fetch), demande()), (e: ErreurGmail) => e.statut === 500);
    assert.equal(appels.length, 1);
  });

  it('suppression : relit le brouillon (format full) et ne supprime que le nôtre', async () => {
    const { fetch, appels } = fauxFetch([json(brouillonLu(BOITE, CORPS)), json(null, 204)]);
    assert.equal(await supprimerBrouillon(config(fetch), 'd1', EMPREINTE), 'supprime');
    assert.deepEqual(appels.map((a) => [a.init.method, a.url]), [
      ['GET', 'https://gmail.googleapis.com/gmail/v1/users/me/drafts/d1?format=full'],
      ['DELETE', 'https://gmail.googleapis.com/gmail/v1/users/me/drafts/d1'],
    ]);
  });

  it('suppression : texte relu en CRLF, espaces de fin de ligne en plus : même empreinte, supprimé', async () => {
    const relu = `${CORPS.replace(/\n/g, '  \r\n')}\r\n`;
    assert.notEqual(relu, CORPS);
    const { fetch, appels } = fauxFetch([json(brouillonLu(BOITE, relu)), json(null, 204)]);
    assert.equal(await supprimerBrouillon(config(fetch), 'd1', EMPREINTE), 'supprime');
    assert.deepEqual(appels.map((a) => a.init.method), ['GET', 'DELETE']);
  });

  for (const [cas, lu, empreinte] of [
    ['adressé à une cliente', brouillonLu('cliente@client.test', CORPS), EMPREINTE],
    ['boîte et une copie', brouillonLu(BOITE, CORPS, 'cliente@client.test'), EMPREINTE],
    ['boîte et une copie cachée (Bcc)', brouillonLu(BOITE, CORPS, undefined, 'cliente@client.test'), EMPREINTE],
    ['sans la ligne de test', brouillonLu(BOITE, 'Bonjour,\n…'), empreinteTexte('Bonjour,\n…')],
    ['avec une ligne ajoutée après la création', brouillonLu(BOITE, `${CORPS}\nVotre remboursement est accordé.`), EMPREINTE],
    ['sans empreinte enregistrée', brouillonLu(BOITE, CORPS), null],
  ] as const) {
    it(`suppression refusée, aucun DELETE : brouillon ${cas}`, async () => {
      const { fetch, appels } = fauxFetch([json(lu), json(null, 204)]);
      await assert.rejects(supprimerBrouillon(config(fetch), 'd1', empreinte), (e: ErreurGmail) => e.code === 'brouillon_etranger');
      assert.deepEqual(appels.map((a) => a.init.method), ['GET']);
    });
  }

  it('brouillon déjà absent (404) : rien à supprimer, aucun DELETE', async () => {
    const { fetch, appels } = fauxFetch([json({ error: { status: 'NOT_FOUND' } }, 404)]);
    assert.equal(await supprimerBrouillon(config(fetch), 'd1', EMPREINTE), 'absent');
    assert.equal(appels.length, 1);
  });
});

describe('profil du jeton', () => {
  it('users.getProfile : GET users/me/profile, adresse en minuscules ; réponse sans adresse : refus', async () => {
    const { fetch, appels } = fauxFetch([json({ emailAddress: 'SAV@Boite.test', messagesTotal: 3 })]);
    assert.equal(await lireProfil(config(fetch)), BOITE);
    assert.deepEqual(appels.map((a) => [a.init.method, a.url]), [['GET', 'https://gmail.googleapis.com/gmail/v1/users/me/profile']]);
    const vide = fauxFetch([json({})]);
    await assert.rejects(lireProfil(config(vide.fetch)), (e: ErreurGmail) => e.code === 'forme_inattendue');
  });
});

describe('aucun envoi possible', () => {
  it('le source n\'appelle que drafts (create, get, delete) et profile : ni messages/send, ni drafts/send, ni /send', () => {
    const source = readFileSync(new URL('./gmail-brouillons.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /messages\/send|drafts\/send|\/send\b/);
    const chemins = [...source.matchAll(/`\$\{API\}\/([^`?]*)/g)].map((m) => m[1]);
    assert.ok(chemins.length > 0);
    for (const c of chemins) assert.match(c!, /^(drafts(\/\$\{encodeURIComponent\(id\)\})?|profile)$/, c);
  });
});

describe('empreinte du corps', () => {
  it('HMAC-SHA256 à clé du texte normalisé, jamais un sha256 nu (le prénom du corps se retrouverait par dictionnaire)', () => {
    assert.equal(EMPREINTE, createHmac('sha256', CLE).update(normaliserTexte(CORPS), 'utf8').digest('hex'));
    assert.notEqual(EMPREINTE, createHash('sha256').update(normaliserTexte(CORPS), 'utf8').digest('hex'));
    process.env.SAV_CLE_HACHAGE = `${CLE}-autre`;
    try {
      assert.notEqual(empreinteTexte(CORPS), EMPREINTE); // sans la clé, le dictionnaire ne retrouve rien
    } finally {
      process.env.SAV_CLE_HACHAGE = CLE;
    }
  });

  it('texte normalisé : fins de ligne, espaces de fin de ligne et blancs extrêmes ignorés, rien d\'autre', () => {
    assert.match(EMPREINTE, /^[0-9a-f]{64}$/);
    assert.equal(empreinteTexte(`\r\n${CORPS.replace(/\n/g, ' \t\r\n')}\n\n`), EMPREINTE);
    assert.equal(empreinteTexte(CORPS.normalize('NFD')), EMPREINTE);
    assert.notEqual(empreinteTexte(CORPS.replace('Merci', 'merci')), EMPREINTE);
    assert.notEqual(empreinteTexte(CORPS.replace('Bonjour,', 'Bonjour ,')), EMPREINTE);
    assert.notEqual(empreinteTexte(`${CORPS}\n.`), EMPREINTE);
  });
});

describe('sansNosBrouillons', () => {
  it('retire du fil nos brouillons de test seulement (libellé DRAFT et ligne de test)', () => {
    const m = (id: string, labelIds: string[], texte: string): MessageGmail => ({
      ...decoderMessage({ id, labelIds, internalDate: '1', payload: { mimeType: 'text/plain', headers: [], body: { data: b64(texte) } } }),
    });
    const fil: FilGmail = {
      id: 'f1',
      messages: [m('a', ['INBOX'], 'Où est mon colis ?'), m('b', ['DRAFT'], `${LIGNE_TEST}\n…`), m('c', ['DRAFT'], 'Bonjour, brouillon de l\'équipe')],
    };
    assert.deepEqual(sansNosBrouillons(fil).messages.map((x) => x.id), ['a', 'c']);
    assert.equal(estANous(BOITE, fil.messages[1]!, empreinteTexte(fil.messages[1]!.texte)), false); // sans destinataire : pas à nous
  });
});

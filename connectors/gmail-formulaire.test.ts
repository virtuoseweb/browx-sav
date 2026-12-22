// Formulaire de contact avec photos (connectors/gmail-formulaire.ts) : le message déposé est relu comme Gmail le rendrait (arbre MIME converti en
// payload de l'API), reconnu comme formulaire seulement s'il est signé, et son corps se lit comme l'e-mail de Shopify.
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cleFormulaire, oublierCleDuProcessus, signatureValide } from './formulaire-signature.ts';
import { construireMimeFormulaire, corpsFormulaire, deposerFormulaire, EXPEDITEUR_FORMULAIRE, typePhoto } from './gmail-formulaire.ts';
import type { DemandeFormulaire } from './gmail-formulaire.ts';
import { decoderMessage } from './gmail.ts';
import { estFormulaire, exclusionDuMessage, parserFormulaire } from '../eval/extract.ts';
import { analyserFil } from '../jobs/entree.ts';

const SECRET = 'secret-de-test';
const CLE = cleFormulaire(SECRET)!;
const BOITE = 'sav@exemple.test';
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9]);

const demande = (autre: Partial<DemandeFormulaire> = {}): DemandeFormulaire => ({
  champs: [
    ['Message', 'Bonjour, le flacon est arrivé cassé.\nVoici les photos.'],
    ['Nom', 'Cliente Exemple'],
    ['email', 'cliente@exemple.test'],
    ['Telephone', ''],
    ['Numéro de commande #', '15300'],
    ['Quel est le sujet de votre demande ?', 'Produit défectueux'],
  ],
  email: 'cliente@exemple.test',
  nom: 'Cliente Exemple',
  photos: [{ octets: JPEG, type: 'image/jpeg' }, { octets: PNG, type: 'image/png' }],
  recuLe: new Date('2026-12-19T21:30:00Z'),
  ...autre,
});

// Arbre MIME (le nôtre : un niveau multipart/mixed) → payload de l'API Gmail, comme users.threads.get le rend.
function enPayload(mime: string): object {
  const [tete, ...reste] = mime.split('\r\n\r\n');
  const corps = reste.join('\r\n\r\n');
  const headers = tete!.split(/\r\n(?![ \t])/).map((l) => {
    const i = l.indexOf(':');
    return { name: l.slice(0, i), value: l.slice(i + 1).replace(/\r\n[ \t]/g, ' ').trim() };
  });
  const frontiere = /boundary="([^"]+)"/.exec(tete!)![1]!;
  const parts = corps.split(`--${frontiere}`).slice(1, -1).map((p, i) => {
    const [t, ...b] = p.replace(/^\r\n/, '').split('\r\n\r\n');
    const h = t!.split('\r\n').map((l) => ({ name: l.slice(0, l.indexOf(':')), value: l.slice(l.indexOf(':') + 1).trim() }));
    const type = h.find((x) => x.name.toLowerCase() === 'content-type')!.value.split(';')[0]!;
    const octets = Buffer.from(b.join('').replace(/\s+/g, ''), 'base64');
    const nom = /filename="([^"]+)"/.exec(t!)?.[1];
    return nom
      ? { partId: String(i), mimeType: type, filename: nom, headers: h, body: { attachmentId: `piece${i}`, size: octets.byteLength } }
      : { partId: String(i), mimeType: type, headers: h, body: { data: octets.toString('base64url'), size: octets.byteLength } };
  });
  return { mimeType: 'multipart/mixed', headers, parts };
}
const relu = (mime: string, id = 'm1') => decoderMessage({ id, internalDate: '1797715800000', payload: enPayload(mime) } as Parameters<typeof decoderMessage>[0]);

describe('formulaire avec photos : message déposé', () => {
  beforeEach(() => {
    process.env.GOOGLE_CLIENT_SECRET = SECRET;
    oublierCleDuProcessus();
  });
  afterEach(() => {
    delete process.env.GOOGLE_CLIENT_SECRET;
    oublierCleDuProcessus();
  });

  it('relu par Gmail : signé, reconnu comme formulaire, cliente dans le Reply-To, photos en pièces jointes', () => {
    const { mime } = construireMimeFormulaire(CLE, BOITE, demande());
    const m = relu(mime);
    assert.equal(m.formulaireSigne, true);
    assert.equal(m.de.adresse, EXPEDITEUR_FORMULAIRE);
    assert.equal(m.repondreA?.adresse, 'cliente@exemple.test');
    assert.equal(estFormulaire(m), true);
    assert.equal(exclusionDuMessage(m), null);
    assert.deepEqual(m.pieces?.map((p) => [p.nom, p.type, p.enLigne]), [['photo-1.jpg', 'image/jpeg', false], ['photo-2.png', 'image/png', false]]);
    const f = parserFormulaire(m.texte);
    assert.equal(f?.categorie, 'Produit défectueux');
    assert.equal(f?.commande, '15300');
    assert.equal(f?.email, 'cliente@exemple.test');
    assert.equal(f?.message, 'Bonjour, le flacon est arrivé cassé.\nVoici les photos.');
  });

  it('le passage le lit comme un formulaire authentifié, avec ses deux photos à lire', () => {
    const m = relu(construireMimeFormulaire(CLE, BOITE, demande()).mime);
    const a = analyserFil({ id: 'f1', messages: [m], historyId: null }, BOITE);
    assert.equal(a.type, 'retenu');
    if (a.type !== 'retenu') return;
    assert.equal(a.fil.canal, 'formulaire');
    assert.equal(a.fil.categorie, 'Produit défectueux');
    assert.equal(a.fil.demandeur, 'cliente@exemple.test');
    assert.equal(a.fil.expediteur.authentifie, true);
    assert.equal(a.fil.formulaireNonConforme, false);
    assert.equal(a.fil.piecesDecrites?.length, 2);
  });

  it('sans signature valide : jamais un formulaire (Reply-To changé, autre clé, en-tête absent)', () => {
    const { mime } = construireMimeFormulaire(CLE, BOITE, demande());
    const change = relu(mime.replace('Reply-To: Cliente Exemple <cliente@exemple.test>', 'Reply-To: Autre <autre@exemple.test>'));
    assert.equal(change.formulaireSigne, undefined);
    assert.equal(estFormulaire(change), false);
    const autreCle = relu(construireMimeFormulaire(cleFormulaire('autre-secret')!, BOITE, demande()).mime);
    assert.equal(autreCle.formulaireSigne, undefined);
    const sans = relu(mime.replace(/X-BrowX-Formulaire: [^\r\n]+\r\n/, ''));
    assert.equal(estFormulaire(sans), false);
    process.env.GOOGLE_CLIENT_SECRET = '';
    oublierCleDuProcessus();
    assert.equal(relu(mime).formulaireSigne, undefined);
  });

  it('signatureValide : comparaison stricte', () => {
    assert.equal(signatureValide(CLE, 'v1.00', '<a@b>', 'x@y.test', 'Objet'), false);
    assert.equal(signatureValide(null, 'v1.00', '<a@b>', 'x@y.test', 'Objet'), false);
  });

  it('refus avant tout appel : adresse, photos, message vide, type annoncé contredit', () => {
    const code = (d: DemandeFormulaire) => { try { construireMimeFormulaire(CLE, BOITE, d); return 'ok'; } catch (e) { return (e as { code: string }).code; } };
    assert.equal(code(demande({ email: 'pas-une-adresse' })), 'email_invalide');
    assert.equal(code(demande({ email: BOITE })), 'email_invalide');
    assert.equal(code(demande({ photos: [] })), 'photos_nombre');
    assert.equal(code(demande({ photos: Array(6).fill({ octets: JPEG, type: 'image/jpeg' }) })), 'photos_nombre');
    assert.equal(code(demande({ photos: [{ octets: PNG, type: 'image/jpeg' }] })), 'photo_refusee');
    assert.equal(code(demande({ champs: [['Nom', 'X'], ['Message', '  ']] })), 'message_vide');
    assert.equal(code(demande({ champs: [['Nom', 'X'], ['Message', 'a'.repeat(5001)]] })), 'champs_invalides');
  });

  it('corps : message en dernier, aucun retour à la ligne dans un libellé, deux-points retirés', () => {
    assert.equal(corpsFormulaire([['Message', 'Texte'], ['Nom\r\nX: y', 'Z']]), 'Nom X  y:\nZ\nMessage:\nTexte\n');
  });

  it('objet propre à chaque dépôt : deux clientes dans la même minute ne partagent pas une conversation Gmail', () => {
    const objet = () => relu(construireMimeFormulaire(CLE, BOITE, demande()).mime).objet;
    const [a, b] = [objet(), objet()];
    assert.notEqual(a, b);
    assert.match(a, /\([0-9a-f]{6}\)$/);
  });

  it('typePhoto : signature du contenu', () => {
    assert.equal(typePhoto(JPEG), 'image/jpeg');
    assert.equal(typePhoto(PNG), 'image/png');
    assert.equal(typePhoto(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])), 'image/webp');
    assert.equal(typePhoto(new TextEncoder().encode('%PDF-1.7')), null);
  });

  it('dépôt : users.messages.insert dans la boîte de réception, non lu, rien d\'envoyé', async () => {
    const appels: Array<{ url: string; corps: { raw: string; labelIds: string[] } }> = [];
    const f = (async (url: string, init: RequestInit) => {
      appels.push({ url, corps: JSON.parse(String(init.body)) });
      return Response.json({ id: 'nouveau', threadId: 'fil' });
    }) as unknown as typeof fetch;
    const r = await deposerFormulaire('jeton', 'MIME', f);
    assert.deepEqual(r, { id: 'nouveau', threadId: 'fil' });
    assert.equal(appels[0]!.url, 'https://gmail.googleapis.com/gmail/v1/users/me/messages?internalDateSource=receivedTime');
    assert.ok(!appels[0]!.url.includes('/send'));
    assert.deepEqual(appels[0]!.corps.labelIds, ['INBOX', 'UNREAD']);
    assert.equal(Buffer.from(appels[0]!.corps.raw, 'base64url').toString('utf8'), 'MIME');
  });
});

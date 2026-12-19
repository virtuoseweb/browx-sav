// Route publique du formulaire avec photos (lib/formulaire-photos.ts), appelée pour de vrai avec des dépendances simulées : gardes avant tout appel,
// message déposé une seule fois, signé, au format de l'e-mail de Shopify.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cleFormulaire } from '../../connectors/formulaire-signature.ts';
import { CHAMP_PIEGE, DEPOTS_PAR_HEURE, creerOptions, creerPost, origineAdmise } from './formulaire-photos.ts';

const ORIGINE = 'https://browxprofessionnel.com';
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const CHAMPS = JSON.stringify([['Nom', 'Cliente Exemple'], ['email', 'cliente@exemple.test'], ['Quel est le sujet de votre demande ?', 'Produit défectueux'], ['Message', 'Cassé à la livraison.']]);

function requete(o: { origine?: string | null; champs?: string; photos?: Uint8Array<ArrayBuffer>[]; piege?: string } = {}): Request {
  const f = new FormData();
  f.set('champs', o.champs ?? CHAMPS);
  for (const p of o.photos ?? [JPEG]) f.append('photos', new Blob([p], { type: 'image/jpeg' }), 'p.jpg');
  if (o.piege !== undefined) f.set(CHAMP_PIEGE, o.piege);
  const r = new Request('https://app.exemple.test/api/formulaire', { method: 'POST', body: f, headers: o.origine === null ? {} : { origin: o.origine ?? ORIGINE } });
  return r;
}
// Request sans content-length (corps en flux) : on le pose comme le ferait le navigateur.
async function avecLongueur(r: Request): Promise<Request> {
  const corps = await r.arrayBuffer();
  const h = new Headers(r.headers);
  h.set('content-length', String(corps.byteLength));
  return new Request(r.url, { method: 'POST', body: corps, headers: h });
}

function deps(recents = 0) {
  const deposes: string[] = [];
  return {
    deposes,
    d: {
      cle: cleFormulaire('secret-de-test'), boite: 'sav@exemple.test',
      deposesRecemment: async () => recents,
      deposer: async (mime: string) => { deposes.push(mime); },
      maintenant: () => new Date('2026-12-19T21:30:00Z'),
    },
  };
}

describe('POST /api/formulaire', () => {
  it('formulaire avec photo : un message déposé, signé, cliente en Reply-To, photo jointe ; réponse CORS pour la boutique', async () => {
    const { d, deposes } = deps();
    const r = await creerPost(d)(await avecLongueur(requete()));
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('access-control-allow-origin'), ORIGINE);
    assert.equal(deposes.length, 1);
    assert.match(deposes[0]!, /Reply-To: [^\r\n]*<cliente@exemple\.test>/);
    assert.match(deposes[0]!, /X-BrowX-Formulaire: v1\.[0-9a-f]{64}/);
    assert.match(deposes[0]!, /Content-Type: image\/jpeg; name="photo-1\.jpg"/);
    assert.match(deposes[0]!, /Subject: =\?UTF-8\?B\?/);
  });

  it('refus sans dépôt : origine inconnue, champ piège, sans photo, photo qui n\'est pas une image, plafond horaire', async () => {
    const essai = async (r: Request, recents = 0) => {
      const { d, deposes } = deps(recents);
      const rep = await creerPost(d)(await avecLongueur(r));
      return [rep.status, ((await rep.json()) as { etat: string }).etat, deposes.length];
    };
    assert.deepEqual(await essai(requete({ origine: 'https://autre.exemple' })), [403, 'origine', 0]);
    assert.deepEqual(await essai(requete({ origine: null })), [403, 'origine', 0]);
    assert.deepEqual(await essai(requete({ piege: 'http://spam' })), [200, 'ok', 0]);
    assert.deepEqual(await essai(requete({ photos: [] })), [400, 'photos_nombre', 0]);
    assert.deepEqual(await essai(requete({ photos: [new TextEncoder().encode('%PDF-1.7')] })), [415, 'photo_format', 0]);
    assert.deepEqual(await essai(requete({ champs: '[["Nom","X"]' })), [400, 'requete_invalide', 0]);
    assert.deepEqual(await essai(requete({ champs: JSON.stringify([['Nom', 'X'], ['email', 'pas-une-adresse'], ['Message', 'Bonjour']]) })), [400, 'email_invalide', 0]);
    assert.deepEqual(await essai(requete(), DEPOTS_PAR_HEURE), [429, 'trop_de_messages', 0]);
  });

  it('non configurée (clé ou boîte absente) : 503, rien n\'est lu', async () => {
    const { d, deposes } = deps();
    const r = await creerPost({ ...d, cle: null })(await avecLongueur(requete()));
    assert.equal(r.status, 503);
    assert.equal(deposes.length, 0);
  });

  it('OPTIONS : autorisé pour la boutique et ses aperçus, refusé ailleurs', () => {
    const opt = creerOptions();
    const pour = (o: string) => opt(new Request('https://app.exemple.test/api/formulaire', { method: 'OPTIONS', headers: { origin: o } })).status;
    assert.equal(pour(ORIGINE), 204);
    assert.equal(pour('https://www.browxprofessionnel.com'), 204);
    assert.equal(pour('https://abc123-def.shopifypreview.com'), 204);
    assert.equal(pour('https://browxprofessionnel.com.attaque.test'), 403);
    assert.equal(origineAdmise('http://browxprofessionnel.com'), false);
  });
});

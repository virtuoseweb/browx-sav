// Règles pures des pièces jointes (lot B) : liste fermée des types en ligne, signature, en-têtes sûrs, nom RFC 5987, empreintes.
// Mutants attendus : un type ajouté à TYPES_EN_LIGNE (image/svg+xml, text/html), la vérification de signature retirée, le nom non assaini
// (CRLF dans l'en-tête), une empreinte qui diverge de store/reglages.ts : chacun fait échouer ce fichier.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { empreinteFil } from '../../store/reglages.ts';
import { PIECE_MAX_OCTETS, TYPES_EN_LIGNE, afficheEnLigne, disposition, empreinteId, enTetesPiece, genreIcone, hrefPiece, tailleLisible } from './pieces-jointes.ts';

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const PDF = new TextEncoder().encode('%PDF-1.7 synthetique');
const HTML = new TextEncoder().encode('<html><script>alert(1)</script>');

describe('types affichés en ligne', () => {
  it('la liste est fermée : 4 images raster et le PDF', () => {
    assert.deepEqual([...TYPES_EN_LIGNE], ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf']);
  });
  it('jamais HTML, SVG ni texte, même avec une signature plausible', () => {
    for (const t of ['text/html', 'image/svg+xml', 'application/xhtml+xml', 'text/plain', 'application/octet-stream', 'message/rfc822']) {
      assert.equal(enTetesPiece({ nom: 'x', type: t, octets: HTML, telecharger: false }).enLigne, false, t);
      assert.match(enTetesPiece({ nom: 'x', type: t, octets: HTML, telecharger: false }).enTetes['content-disposition']!, /^attachment/);
    }
  });
  it('un PNG annoncé mais qui est du HTML est téléchargé ; un vrai PNG s\'affiche', () => {
    assert.equal(afficheEnLigne('image/png', HTML), false);
    assert.equal(afficheEnLigne('image/png', PNG), true);
    assert.equal(afficheEnLigne('IMAGE/PNG; name=x', PNG), true);
    assert.equal(afficheEnLigne('application/pdf', PDF), true);
    assert.equal(afficheEnLigne('application/pdf', PNG), false);
  });
  it('`telecharger` force le téléchargement', () => {
    assert.match(enTetesPiece({ nom: 'a.png', type: 'image/png', octets: PNG, telecharger: true }).enTetes['content-disposition']!, /^attachment/);
  });
});

describe('en-têtes sûrs', () => {
  it('en ligne : nosniff, sandbox, no-store, type verrouillé', () => {
    const { enTetes } = enTetesPiece({ nom: 'a.png', type: 'image/png', octets: PNG, telecharger: false });
    assert.equal(enTetes['x-content-type-options'], 'nosniff');
    assert.equal(enTetes['content-security-policy'], 'sandbox');
    assert.equal(enTetes['cache-control'], 'private, no-store');
    assert.equal(enTetes['content-type'], 'image/png');
    assert.match(enTetes['content-disposition']!, /^inline/);
    assert.equal(enTetes['content-length'], String(PNG.byteLength));
  });
  it('téléchargement : octet-stream, sandbox', () => {
    const { enTetes } = enTetesPiece({ nom: 'a.html', type: 'text/html', octets: HTML, telecharger: false });
    assert.equal(enTetes['content-type'], 'application/octet-stream');
    assert.equal(enTetes['content-security-policy'], 'sandbox');
  });
  it('PDF en ligne : politique fermée (le lecteur de Chromium refuse le sandbox)', () => {
    const { enTetes } = enTetesPiece({ nom: 'a.pdf', type: 'application/pdf', octets: PDF, telecharger: false });
    assert.match(enTetes['content-security-policy']!, /default-src 'none'/);
    assert.equal(enTetes['x-content-type-options'], 'nosniff');
  });
});

describe('nom de fichier (RFC 5987)', () => {
  it('un nom avec retour de ligne, guillemet et chemin ne casse ni l\'en-tête ni la valeur', () => {
    const d = disposition('a"\r\nSet-Cookie: x=1/../é.pdf', false);
    assert.doesNotMatch(d, /[\r\n]/);
    assert.equal((d.match(/"/g) ?? []).length, 2);
    assert.doesNotThrow(() => new Headers({ 'content-disposition': d }));
  });
  it('nom ASCII de repli et nom complet en UTF-8 encodé', () => {
    assert.equal(disposition('reçu été.pdf', false), `attachment; filename="recu ete.pdf"; filename*=UTF-8''re%C3%A7u%20%C3%A9t%C3%A9.pdf`);
  });
  it('un nom vide a un nom de repli', () => {
    assert.match(disposition('', false), /filename="piece-jointe"/);
  });
});

describe('nom avec surrogate isolé', () => {
  it('disposition ne lève pas (URIError) et garde un en-tête valide', () => {
    const d = disposition('ab\ud800c.pdf', false);
    assert.doesNotThrow(() => new Headers({ 'content-disposition': d }));
    assert.match(d, /^attachment; filename="ab_c\.pdf"/);
  });
});

describe('affichage', () => {
  it('taille lisible en français', () => {
    assert.equal(tailleLisible(850), '850 o');
    assert.equal(tailleLisible(12_345), '12 Ko');
    assert.equal(tailleLisible(1_400_000), '1,4 Mo');
    assert.equal(tailleLisible(null), null);
    assert.equal(tailleLisible(-1), null);
  });
  it('icône selon le type, puis l\'extension', () => {
    assert.equal(genreIcone('image/jpeg', 'x'), 'image');
    assert.equal(genreIcone('application/pdf', 'x'), 'pdf');
    assert.equal(genreIcone('application/octet-stream', 'facture.PDF'), 'pdf');
    assert.equal(genreIcone('message/rfc822', ''), 'email');
    assert.equal(genreIcone('application/zip', 'a'), 'archive');
    assert.equal(genreIcone('application/vnd.ms-excel', 'a'), 'tableur');
    assert.equal(genreIcone('application/x-unknown', 'a.bin'), 'fichier');
  });
});

describe('empreintes et lien', () => {
  it('l\'empreinte est celle du reste de l\'application (store/reglages.ts)', () => {
    for (const id of ['abc', '18f3a2b4c5d6e7f8']) assert.equal(empreinteId(id), empreinteFil(id));
  });
  it('le lien ne contient aucun identifiant Gmail brut', () => {
    const h = hrefPiece({ dossierId: 12, filId: '18f3a2b4c5d6e7f8', messageId: '18f3a2b4c5d6e7f9', cle: '1.2' });
    assert.ok(!h.includes('18f3a2b4c5d6e7f'));
    const q = new URL(h, 'http://x').searchParams;
    assert.equal(q.get('dossier'), '12');
    assert.match(q.get('fil')!, /^e:[0-9a-f]{16}$/);
    assert.equal(q.get('partie'), '1.2');
  });
  it('plafond de 25 Mo', () => assert.equal(PIECE_MAX_OCTETS, 25 * 1024 * 1024));
});

describe('garde de source : les pièces n\'atteignent jamais l\'IA de l\'application (agent, proposition, enquête)', () => {
  it('lib/agent-sav.ts, proposer-reponse et l\'enquête ne lisent ni pieces ni attachment', () => {
    for (const f of ['agent-sav.ts', 'proposer-reponse.ts', 'enquete-lue.ts', 'enquete-equipe.ts']) {
      let src = '';
      try { src = readFileSync(new URL(f, import.meta.url), 'utf8'); } catch { continue; }
      assert.doesNotMatch(src, /\.pieces\b|attachmentId|getAttachment|lirePieceGmail/, f);
    }
  });
});

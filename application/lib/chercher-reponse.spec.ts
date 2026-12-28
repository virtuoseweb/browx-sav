// Recherche des réponses types (RECHERCHE-REPONSES-1228) sur les vrais textes du catalogue : les mots que l'équipe tape.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { MODELES_CATALOGUE } from '../../core/catalogue-modeles.ts';
import { chercherReponses, extrait, morceaux, motsCherches } from './chercher-reponse.ts';

const catalogue = MODELES_CATALOGUE.map((f) => ({ code: f.code as string, titre: f.nom, rubrique: f.famille as string, texte: readFileSync(new URL(`../../templates/${f.fichier}`, import.meta.url), 'utf8').split('```')[1] ?? '' }));
const codes = (q: string) => chercherReponses(catalogue, q).map((e) => e.code);

describe('chercher une réponse type', () => {
  it('trouve un mot loin dans le texte, au-delà du début montré dans la liste', () => {
    for (const e of catalogue) {
      const mots = e.texte.slice(e.texte.indexOf('\n', 300) + 1).match(/[a-zà-ÿœ]{7,}/gi) ?? [];
      if (mots[0] !== undefined) assert.ok(codes(mots[0]).includes(e.code), `${e.code} : ${mots[0]}`);
    }
  });
  it('accents, majuscules, apostrophes et pluriel ne comptent pas ; un début de mot suffit', () => {
    const attendu = codes('attestations');
    assert.ok(attendu.length > 0);
    for (const q of ['attestation', 'ATTESTATION', 'l’attestation', "l'attestation"]) assert.deepEqual(codes(q), attendu, q);
    for (const c of attendu) assert.ok(codes('attest').includes(c), c);
    assert.deepEqual(motsCherches('Le colis de l’entrepôt'), ['coli', 'entrepot']);
  });
  it('les mots de l\'équipe (Brow.X, 2026-12-28) : endommagé, cassé et abîmé trouvent les mêmes réponses, celle qui porte le mot d\'abord', () => {
    const casse = codes('cassé');
    assert.ok(casse.includes('T190') && casse.length >= 3, casse.join());
    assert.equal(casse[0], 'T190');
    for (const q of ['endommagé', 'abîmé', 'casse']) assert.deepEqual([...codes(q)].sort(), [...casse].sort(), q);
    assert.ok(codes('facture').length >= 5 && codes('remboursement').length >= 20);
    assert.deepEqual(codes('zzz'), []);
  });
  it('l\'extrait montre le mot trouvé, surligné, même loin dans le texte', () => {
    const texte = `Bonjour, ${'nous vous remercions pour votre message. '.repeat(8)}Votre flacon est arrivé abîmé, nous en sommes désolés.`;
    const x = extrait(texte, 'cassé')!;
    assert.match(x, /^….*arrivé abîmé, nous/);
    assert.ok(x.length <= 142);
    assert.deepEqual(morceaux('arrivé abîmé, nous', 'cassé'), [{ t: 'arrivé ', trouve: false }, { t: 'abîmé', trouve: true }, { t: ', nous', trouve: false }]);
    assert.equal(extrait('Bonjour', 'facture'), null);
    assert.equal(morceaux(texte, 'flacons').map((m) => m.t).join(''), texte, 'aucun caractère perdu');
  });
  it('les réponses dont le titre porte les mots viennent d\'abord ; tous les mots sont exigés', () => {
    const l = [{ titre: 'Colis bloqué', rubrique: '', texte: 'Votre remboursement suivra.' }, { titre: 'Remboursement fait', rubrique: '', texte: 'Bonjour' }];
    assert.deepEqual(chercherReponses(l, 'remboursement').map((e) => e.titre), ['Remboursement fait', 'Colis bloqué']);
    assert.deepEqual(chercherReponses(l, 'remboursement colis').map((e) => e.titre), ['Colis bloqué']);
    assert.deepEqual(chercherReponses(l, 'facture'), []);
    assert.deepEqual(chercherReponses(l, '  '), l);
  });
});

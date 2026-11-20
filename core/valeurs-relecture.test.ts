// Relecture des valeurs proposées (H12 a, lot V) : règle pure de jugement, normalisation, bloc de politique, garde de masse.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { blocPolitique, juger, lecturesDe, masseIllisible, normaliser } from './valeurs-relecture.ts';
import type { Lecture } from './valeurs-relecture.ts';
import type { LigneValeur } from './valeurs.ts';

const URL_P = 'https://browxprofessionnel.com/products/duo-pack';
const POL = 'https://browxprofessionnel.com/policies/shipping-policy';
const texte = (extrait: string, url = URL_P): Pick<LigneValeur, 'valeur' | 'sources' | 'origine'> =>
  ({ origine: 'delegation', valeur: '2 tubes', sources: [{ type: url === POL ? 'web' : 'shopify', url, extrait, lu_le: '2026-11-19' }] });
const produit = (handle: string, t: string): Lecture => ({ sorte: 'produit', statut: 200, handle, texte: normaliser(t) });

describe('juger', () => {
  it('extrait présent après normalisation (balises, entités, casse, espaces) : inchangée', () => {
    const l = new Map([['p:duo-pack', produit('duo-pack', 'Duo <b>Pack</b> : 2&nbsp;tubes de 10&#160;ml de la solution <em>Step&nbsp;1</em>')]]);
    assert.deepEqual(juger(texte('2 tubes de 10 ml de la solution Step 1'), l), { issue: 'inchangee' });
  });
  it('extrait disparu : source_changee ; fiche 404 : source_absente ; handle rendu différent (redirection) : source_changee', () => {
    assert.deepEqual(juger(texte('3 tubes'), new Map([['p:duo-pack', produit('duo-pack', '2 tubes')]])), { issue: 'perimee', motif: 'source_changee' });
    assert.deepEqual(juger(texte('2 tubes'), new Map<string, Lecture>([['p:duo-pack', { sorte: 'absente', statut: 404 }]])), { issue: 'perimee', motif: 'source_absente' });
    assert.deepEqual(juger(texte('2 tubes'), new Map([['p:duo-pack', produit('duo-pack-v2', '2 tubes')]])), { issue: 'perimee', motif: 'source_changee' });
  });
  it('lecture illisible, absente du budget, bloc de politique absent, source hors boutique : illisible (rien suspendu)', () => {
    assert.deepEqual(juger(texte('2 tubes'), new Map<string, Lecture>([['p:duo-pack', { sorte: 'illisible' }]])), { issue: 'illisible' });
    assert.deepEqual(juger(texte('2 tubes'), new Map()), { issue: 'illisible' });
    assert.deepEqual(juger(texte('Union Européenne : 14,99 €', POL), new Map<string, Lecture>([['politique', { sorte: 'politique', statut: 200, bloc: null }]])), { issue: 'illisible' });
    assert.deepEqual(juger(texte('x', 'https://ailleurs.test/p'), new Map()), { issue: 'illisible' });
  });
  it('liste de produits : chaque fiche doit répondre ; une seule absente suffit', () => {
    const l = { ...texte('Kit'), valeur: [{ handle: 'duo-pack', titre: 'Duo', url: URL_P }, { handle: 'kit-b', titre: 'Kit B', url: 'https://browxprofessionnel.com/products/kit-b' }] };
    assert.deepEqual(lecturesDe(l).sort(), ['p:duo-pack', 'p:kit-b']);
    assert.deepEqual(juger(l, new Map<string, Lecture>([['p:duo-pack', produit('duo-pack', 'Kit')], ['p:kit-b', { sorte: 'absente', statut: 404 }]])), { issue: 'perimee', motif: 'source_absente' });
    assert.deepEqual(juger(l, new Map<string, Lecture>([['p:duo-pack', produit('duo-pack', 'Kit')], ['p:kit-b', produit('kit-b', 'Autre')]])), { issue: 'inchangee' });
  });
  it('valeur de l\'équipe : jamais relue', () => {
    assert.deepEqual(lecturesDe({ ...texte('x'), origine: 'equipe' }), []);
  });
});

describe('politique et garde de masse', () => {
  it('bloc : page en français seulement, entre le corps de la politique et le pied de page', () => {
    const page = (lang: string) => `<html lang="${lang}"><body><div class="shopify-policy__body"><p>Union Européenne : 14,99&nbsp;€</p><script>x()</script></div></main><footer>MENTIONS LÉGALES</footer></body></html>`;
    assert.equal(blocPolitique(page('fr')), 'union européenne : 14,99 €');
    assert.equal(blocPolitique(page('en')), null);
    assert.equal(blocPolitique('<html lang="fr"><body>Contrôle</body></html>'), null);
  });
  it('plus de la moitié périmées : illisible ; la moitié tout juste : non', () => {
    assert.equal(masseIllisible(7, 12), true);
    assert.equal(masseIllisible(6, 12), false);
    assert.equal(masseIllisible(0, 0), false);
  });
});

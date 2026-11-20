// Base de connaissance (lot K0) : contrôles purs, liste SENSIBLE_BASE, `sensible` par le lexique de santé seul, mots de recherche. Sans base ni réseau.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  motsDeTitres, sansTitresProduits,
  controlerInformation, empreinteInformation, empreinteQuestion, informationSensible, motsPlies, PRENOM_EN_DUR, sensibleBase, sourcesValides, urlHttps,
} from './connaissance-controle.ts';
import type { Source } from './connaissance-controle.ts';

const LU = '2026-11-19T10:00:00.000Z';
const web = (url: string | null): Source => ({ type: 'web', url, titre: 'Fiche du fabricant', lu_le: LU });

describe('connaissance : contrôles d\'entrée', () => {
  it('SENSIBLE_BASE : grossesse, ingrédient, substance, test cutané ; ni « composition » ni « proposé »', () => {
    for (const t of ['Peut-on l\'utiliser enceinte ?', 'Quels ingrédients ?', 'Contient-il des substances ?', 'Faut-il un test cutané ?', 'pendant l\'allaitement', 'peau sensible']) {
      assert.equal(sensibleBase(t), true, t);
    }
    for (const t of ['Quelle est la composition du kit ?', 'Le produit proposé est-il en stock ?', 'Combien de pads ?']) assert.equal(sensibleBase(t), false, t);
  });

  it('sensible : santé du lexique seule ; une fiche qui liste ses ingrédients n\'est pas sensible', () => {
    assert.equal(informationSensible('Que contient le kit ?', 'Ingrédients : eau, glycérine. Kit de 10 pads.'), false);
    assert.equal(informationSensible('Que faire ?', 'En cas d\'irritation, rincez.'), true);
    assert.equal(informationSensible('Allergie ?', 'Réaction possible.'), true);
  });

  it('controlerInformation : longueurs, donnée personnelle, sources https, fuite, accolades, prénom en dur', () => {
    assert.deepEqual(controlerInformation('equipe', 'Combien de pads ?', 'Le kit contient 10 pads.', []), []);
    assert.deepEqual(controlerInformation('equipe', '', 'x', []), ['question_longueur']);
    assert.deepEqual(controlerInformation('equipe', 'q', 'x'.repeat(2001), []), ['reponse_longueur']);
    assert.ok(controlerInformation('equipe', 'Commande #15432 ?', 'Oui', []).includes('donnee_personnelle'));
    assert.ok(controlerInformation('equipe', 'q', 'Écrivez à contact@exemple.test', []).includes('donnee_personnelle'));
    assert.ok(controlerInformation('equipe', 'q', 'Bonjour {prenom}', []).includes('accolades'));
    assert.ok(controlerInformation('equipe', 'q', 'Bonjour Camille, voici la réponse', []).includes('prenom'));
    assert.deepEqual(controlerInformation('recherche_web', 'q', 'r', [web('https://exemple.test/fiche')]), []);
    assert.ok(controlerInformation('recherche_web', 'q', 'r', [web('http://exemple.test/fiche')]).includes('source_url'));
    assert.ok(controlerInformation('recherche_web', 'q', 'r', [web(null)]).includes('source_url'));
    assert.ok(controlerInformation('equipe', 'q', 'r', Array.from({ length: 6 }, () => ({ ...web(null), type: 'equipe' as const }))).includes('sources'));
    assert.ok(controlerInformation('recherche_web', 'q', 'Écrivez à Mme Camille Dupont, 12 rue des Lilas', [web('https://exemple.test/a')]).includes('fuite'));
  });

  // Parcours réel du lot K/V (défaut 5) : un titre de produit de la boutique en casse de titre n'est pas un nom de personne ; un vrai nom l'est toujours.
  it('fuite : titres des fiches de la boutique lus comme produits ; un nom, même collé à un produit, reste refusé', () => {
    const mots = motsDeTitres(['Teinture Sourcils Brun', 'Kit Rehaussement Essentiel', null]);
    const src = [web('https://fabricant.exemple.test/fiche')];
    const q = 'Quels sont les composants de la teinture ?';
    for (const r of ['La liste des composants de Teinture Sourcils Brun figure sur l’étiquette.', 'Le kit Rehaussement Essentiel contient une brosse.', 'Teinture Sourcils Brun\nKit Rehaussement Essentiel']) {
      assert.deepEqual(controlerInformation('recherche_web', q, r, src, 'Teintures', mots), [], r);
      assert.ok(controlerInformation('recherche_web', q, r, src, 'Teintures').includes('fuite'), `sans les titres : ${r}`);
    }
    for (const r of ['Écrivez à Mme Camille Dupont, 12 rue des Lilas', 'Selon Camille Teinture, la pose est simple.', 'Contactez Camille Dupont pour le Kit Rehaussement Essentiel.']) {
      assert.ok(controlerInformation('recherche_web', q, r, src, 'Teintures', mots).includes('fuite'), r);
    }
    assert.equal(sansTitresProduits('Teinture Sourcils Brun', new Set()), 'Teinture Sourcils Brun');
  });

  it('urlHttps : https avec un domaine seulement, jamais un identifiant dans l\'URL', () => {
    assert.equal(urlHttps('https://exemple.test/a'), true);
    for (const u of ['http://exemple.test', 'javascript:alert(1)', 'https://localhost/a', 'https://a:b@exemple.test/', 'pas une url']) assert.equal(urlHttps(u), false, u);
    assert.equal(sourcesValides([{ type: 'shopify', url: null, titre: 'Fiche', lu_le: LU }], 'fiche_shopify'), true);
  });

  it('PRENOM_EN_DUR : même expression que `controler` de l\'application (recopiée, égalité vérifiée)', () => {
    const app = readFileSync(new URL('../application/lib/reponses-equipe.ts', import.meta.url), 'utf8');
    assert.ok(app.includes(PRENOM_EN_DUR.source), 'expression de « Bonjour Prénom » divergente');
  });

  it('empreintes : stables, sensibles au texte et au produit', () => {
    assert.match(empreinteInformation('q', 'r', []), /^[0-9a-f]{64}$/);
    assert.notEqual(empreinteInformation('q', 'r', []), empreinteInformation('q', 'r2', []));
    assert.equal(empreinteQuestion('Combien  de pads ?', 1), empreinteQuestion('combien de PADS ?', 1));
    assert.notEqual(empreinteQuestion('Combien de pads ?', 1), empreinteQuestion('Combien de pads ?', 2));
  });

  it('motsPlies : lettres et chiffres, mots vides retirés, 12 au plus, jamais de syntaxe de requête', () => {
    assert.deepEqual(motsPlies('Bonjour, combien de pads contient le kit coréen ?'), ['combien', 'pads', 'contient', 'kit', 'coreen']);
    assert.deepEqual(motsPlies('a | b & !c <-> d'), []);
    assert.equal(motsPlies(Array.from({ length: 30 }, (_, i) => `mot${i}`).join(' ')).length, 12);
  });
});

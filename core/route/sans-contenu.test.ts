// NON-RECU-1224 : « jamais reçu le colis » n'est pas « reçu un colis vide » (faux signal mesuré sur 4 vrais messages « livré non reçu » sur 4). Phrases inventées.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { lire, temoinsDeLecture } from './lexiques.ts';

const S = 'colis_recu_sans_contenu';
const signal = (t: string): boolean => {
  const vu = lire(t).signaux.has(S);
  assert.equal((temoinsDeLecture(t).temoins[S]?.length ?? 0) > 0, vu, `témoin et signal d'accord : ${t}`);
  return vu;
};

describe('signal « colis reçu sans contenu » et négation', () => {
  for (const t of [
    'Ma commande est indiquée livrée mais je n\'ai jamais reçu le colis.', 'Je n\'ai toujours pas reçu le colis alors que le suivi dit livré.',
    'Je n\'ai reçu aucun colis.', 'Je n\'ai reçu aucun mail de suivi.', 'Je n\'ai reçu aucun e-mail.', 'Je n\'ai reçu aucun code de retrait.',
  ]) it(`colis non reçu : ${t}`, () => assert.equal(signal(t), false));
  for (const t of [
    'J\'ai bien reçu le colis mais il manque un flacon.', 'J\'ai reçu le colis vide.', 'Le carton était vide.', 'En ouvrant le colis, rien.', 'Je n\'ai reçu aucun produit.',
    'Je n\'ai reçu aucun des articles.', 'Je n\'ai pas reçu le colis complet.', 'Je n\'ai pas reçu le colis en entier.', 'Le flacon n\'était pas dedans.',
    'Je n\'ai jamais reçu le colis de juin, et hier j\'ai reçu le colis de juillet ouvert.',
  ]) it(`toujours arrêté : ${t}`, () => assert.equal(signal(t), true));
});

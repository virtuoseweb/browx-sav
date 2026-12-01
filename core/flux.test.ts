// Marche et arrêt des flux (Simon, 2026-11-22) par le vrai routeur : sur toutes les entrées de référence (fixtures/routage/sorties-reference.json),
// un flux coupé rend l'exception comme route du jour, sans date d'envoi, la route calculée gardée (visible en ombre) et le flux nommé au diagnostic ;
// les autres flux et les sorties sans flux sont identiques à la référence. Lecture des valeurs : absente = en marche, valeur inconnue = la lecture lève.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { CLES_MARCHE, FLUX, cleMarche, couperFlux, fluxCoupesDeLignes, fluxDeDecision, marcheDeValeur, suitePiecesDeValeur, validationTextesDeValeur } from './flux.ts';
import { router } from './route.ts';
import type { Entree, Sortie } from './route.ts';

interface Cas { entree: Entree; sortie: Sortie }
const reference: { scenarios: Cas[]; directes: Cas[]; remboursement: Cas[] } = JSON.parse(readFileSync(new URL('../fixtures/routage/sorties-reference.json', import.meta.url), 'utf8'));
const tous = [...reference.scenarios, ...reference.directes, ...reference.remboursement];
const json = (s: Sortie): unknown => JSON.parse(JSON.stringify(s));
const avec = (e: Entree, coupes: string[]): Entree => ({ ...e, contexte: { ...e.contexte, fluxCoupes: coupes } });

describe('marche et arrêt des flux : routeur', () => {
  it('aucun flux coupé (liste vide ou absente) : sorties identiques à la référence', () => {
    for (const c of tous) assert.deepEqual(json(router(avec(c.entree, []))), json(c.sortie));
  });

  it('chaque flux coupé à son tour : ses sorties deviennent l’exception du jour, route calculée gardée ; les autres inchangées', () => {
    let coupees = 0;
    for (const flux of FLUX) {
      for (const c of tous) {
        // Réponse fusionnée (r188) : un flux coupé rend la fusion inadmissible, le message entier va à l'équipe (core/route.ts fusionDeDeuxDemandes).
        if (c.sortie.motif === 'fusion_deux_demandes') continue;
        const s = router(avec(c.entree, [flux]));
        const visee = c.sortie.routeAujourdhui !== 'exception' && fluxDeDecision(c.sortie) === flux;
        if (!visee) {
          assert.deepEqual(json(s), json(c.sortie));
          continue;
        }
        coupees += 1;
        assert.equal(s.routeAujourdhui, 'exception');
        assert.equal(s.envoiAuPlusTot, null);
        assert.equal(s.route, c.sortie.route, 'route calculée gardée');
        assert.equal(s.codeMessage, c.sortie.codeMessage);
        assert.equal(s.motif, c.sortie.motif);
        assert.equal(s.diagnostic.fluxCoupe, flux);
      }
    }
    assert.ok(coupees >= 20, `assez de sorties de flux dans la référence (${coupees})`);
  });

  it('une sortie déjà en exception ou sans flux passe inchangée', () => {
    const exception = tous.find((c) => c.sortie.routeAujourdhui === 'exception')!;
    assert.deepEqual(json(couperFlux(exception.sortie, [...FLUX])), json(exception.sortie));
  });
});

describe('marche et arrêt des flux : valeurs', () => {
  it('une clé par flux ; absente ou « marche » = en marche ; « arret » = coupé ; autre valeur : la lecture lève', () => {
    assert.deepEqual(CLES_MARCHE, FLUX.map((f) => `marche_${f}`));
    assert.equal(marcheDeValeur('marche_flux_1', null), 'marche');
    assert.equal(marcheDeValeur('marche_flux_1', 'marche'), 'marche');
    assert.equal(marcheDeValeur('marche_flux_1', 'arret'), 'arret');
    assert.throws(() => marcheDeValeur('marche_flux_1', 'oui'), /valeur inconnue/);
    assert.deepEqual(fluxCoupesDeLignes([{ cle: cleMarche('flux_3'), valeur: 'arret' }, { cle: cleMarche('flux_1'), valeur: 'arret' }, { cle: cleMarche('flux_2'), valeur: 'marche' }, { cle: 'mode_flux_4', valeur: 'arret' }]), ['flux_1', 'flux_3']);
    assert.throws(() => fluxCoupesDeLignes([{ cle: cleMarche('flux_2'), valeur: 'zzz' }]), /valeur inconnue/);
  });

  it('parcours autonomes : suite après pièces ouverte par défaut, validation des textes non exigée par défaut ; valeur inconnue : la lecture lève', () => {
    assert.equal(suitePiecesDeValeur(null), true);
    assert.equal(suitePiecesDeValeur('non'), false);
    assert.throws(() => suitePiecesDeValeur('peut-être'));
    assert.equal(validationTextesDeValeur(null), false);
    assert.equal(validationTextesDeValeur('oui'), true);
    assert.throws(() => validationTextesDeValeur('zzz'));
  });
});

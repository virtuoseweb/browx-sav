// Moteur en dernier recours (lot 1) : coupé (Entree.constatRecours absent ou faux) = sorties de la référence, à l'identique, diagnostic compris. Ouvert :
// route, motif, règle, modèle, actions, urgence et tout le diagnostic hors `constatRecours` restent les mêmes ; seul le constat s'ajoute, sur des exceptions
// seulement. Référence : fixtures/routage/sorties-reference.json (185 entrées et plus, entrée et sortie gardées, aucun décor recalculé).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { faitsPourRecours, router } from './route.ts';
import type { Entree, Sortie } from './route.ts';

interface Cas { id?: string; nom?: string; entree: Entree; sortie: Sortie }
const reference: { scenarios: Cas[]; directes: Cas[]; remboursement: Cas[] } = JSON.parse(readFileSync(new URL('../fixtures/routage/sorties-reference.json', import.meta.url), 'utf8'));
const tous = [...reference.scenarios.map((c) => ({ ...c, nom: c.id! })), ...reference.directes, ...reference.remboursement];
const json = (s: Sortie): any => JSON.parse(JSON.stringify(s));

describe('recours coupé : parité stricte', () => {
  for (const [libelle, v] of [['absent', undefined], ['faux', false]] as const) {
    it(`constatRecours ${libelle} : chaque sortie égale la référence, sans clé constatRecours`, () => {
      for (const c of tous) {
        const e: Entree = v === undefined ? c.entree : { ...c.entree, constatRecours: v };
        const s = router(e);
        assert.deepStrictEqual(json(s), c.sortie, c.nom);
        assert.ok(!('constatRecours' in s.diagnostic), c.nom);
      }
    });
  }
});

describe('recours ouvert : seul le constat s\'ajoute, sur une exception', () => {
  it('toute sortie égale la référence une fois le constat retiré ; constat posé sur des exceptions seulement, et sur assez d\'entre elles', () => {
    let poses = 0;
    for (const c of tous) {
      const s = json(router({ ...c.entree, constatRecours: true }));
      const { constatRecours, ...diag } = s.diagnostic;
      // PIECES-RECOURS-OUVERTES : recours posé, une pièce non demandée jamais lue porte sa raison (mesure de l'ombre), sur piece_jointe_inattendue seule.
      if (typeof diag.sousRaisonPieces === 'string' && diag.sousRaisonPieces.startsWith('non_tentee_')) {
        assert.equal(s.motif, 'piece_jointe_inattendue', c.nom);
        delete diag.sousRaisonPieces;
      }
      assert.deepStrictEqual({ ...s, diagnostic: diag }, c.sortie, c.nom);
      if (constatRecours !== undefined) {
        poses += 1;
        assert.equal(s.route, 'exception', c.nom);
        assert.equal(constatRecours.exceptionOrigine, s.motif, c.nom);
        assert.equal(faitsPourRecours(s), s.diagnostic.reprise ?? constatRecours);
        // Codes seulement : aucune chaîne du constat ne porte une espace (jamais un texte de la cliente).
        for (const v of Object.values(constatRecours).flat()) if (typeof v === 'string') assert.doesNotMatch(v, /\s/, `${c.nom} : ${v}`);
      }
    }
    assert.ok(poses >= 30, `constats posés : ${poses}`);
  });
});

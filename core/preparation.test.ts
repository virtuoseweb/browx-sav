// Lot D de h12/auto-futurlog.md (rupture 13, D-F7) : le flux 2 (rétractation avec retour) n'ouvre aucune fiche de remboursement. Le remboursement ne
// vient qu'après réception du colis à l'entrepôt (docs/flux-retractation.md §4 bis) ; une fiche bloquerait la clôture du dossier (store/dossiers.ts).
// Chemin réel : router() sur l'entrée de référence r122 (fixtures/routage/sorties-reference.json, données fictives), puis ficheDeDecision, la fonction
// lue par l'ombre (jobs/ombre-humain.ts ficheDeRang) et par le réel (jobs/actions.ts apresDecision).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { ficheDeDecision } from './preparation.ts';
import { router } from './route.ts';
import type { Entree } from './route/types.ts';

const reference: { scenarios: { id: string; entree: Entree }[] } = JSON.parse(readFileSync(new URL('../fixtures/routage/sorties-reference.json', import.meta.url), 'utf8'));
const entree = (id: string): Entree => structuredClone(reference.scenarios.find((s) => s.id === id)!.entree);

describe('lot D : flux 2 sans fiche de remboursement', () => {
  it('r122 (« je souhaite être remboursée, j\'ai changé d\'avis ») : le routeur rend flux_2 T3, et aucune fiche n\'est préparée', () => {
    const e = entree('r122');
    const s = router(e);
    assert.deepEqual([s.route, s.codeMessage, s.diagnostic.numeroRetenu], ['flux_2', 'T3', '#20026']);
    assert.equal(ficheDeDecision(e, s), null);
  });
  it('témoin : la même demande de remboursement sur une autre route (flux_1_C) garde sa fiche sans règle (la garde ne vise que le flux 2)', () => {
    const e = entree('r122');
    const s = router(e);
    assert.deepEqual(ficheDeDecision(e, { ...s, route: 'flux_1_C' }), { regle: 'sans_regle', commande: '#20026', montants: { dejaRembourse: 0 } });
    assert.equal(ficheDeDecision(e, { ...s, route: 'exception' })?.regle, 'sans_regle');
  });
});

// Tests du canvas (node --test, lancés par `npm test` dans application/).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { NOEUDS } from '../../core/route/graphe.ts';
import { REGLE_DOUBLON_PLANIFIE } from '../../core/route.ts';
import { FLUX } from '../../store/db.ts';
import { etapesDeLaVue, filtreDuNoeud, libelleSortie, lienFile } from './canvas.ts';
import { lireParametresFile } from './filtres.ts';

const noeud = (id: string) => NOEUDS.find((n) => n.id === id)!;

describe('lien d\'un nœud vers la file', () => {
  it('un motif et une règle : les deux ; un motif émis par un autre nœud : avec sa règle', () => {
    assert.deepEqual(filtreDuNoeud(noeud('categorie-inconnue')), { motif: 'categorie_inconnue', regle: '§2 étape 1, §3.2 jeu fermé', route: 'exception' }); // `menace` n'est plus un nœud (2026-11-24)
    assert.deepEqual(filtreDuNoeud(noeud('doublon-planifie')), { motif: 'doublon_rattache', regle: REGLE_DOUBLON_PLANIFIE, route: 'aucune_action' });
  });

  it('T9 : un motif, huit règles : le motif seul ; plusieurs motifs : la règle si elle est propre au nœud, sinon aucun lien de nœud', () => {
    assert.deepEqual(filtreDuNoeud(noeud('t9-precision')), { motif: 't9_precision', route: 'modele_brow_x' });
    assert.deepEqual(filtreDuNoeud(noeud('signal')), { regle: 'R8', route: 'exception' });
    assert.deepEqual(filtreDuNoeud(noeud('veto-famille')), { regle: '§2.1', route: 'exception' }, 'veto_sante de la T9 a une autre règle : hors du filtre');
    assert.equal(filtreDuNoeud(noeud('t9-sous-type')), null, 'trois motifs, deux règles partagées avec d\'autres nœuds');
    assert.deepEqual(filtreDuNoeud(noeud('t9-numero-donne')), { motif: 'precision_numero_deja_donne', route: 'exception' }, 'motif propre au nœud, deux règles');
  });

  it('tout lien produit est relu tel quel par la file (listes fermées)', () => {
    for (const n of NOEUDS) {
      const liens = [filtreDuNoeud(n), ...n.sorties.map((s) => ({ motif: s.motif, regle: s.regle, route: s.route }))].filter((f) => f !== null);
      for (const f of liens) {
        const p = lireParametresFile(Object.fromEntries(new URL(lienFile(f, '30j'), 'http://x').searchParams));
        assert.equal(p.motif, f.motif ?? null, n.id);
        assert.equal(p.regle, f.regle ?? null, n.id);
        assert.equal(p.route, f.route ?? null, n.id);
        assert.equal(p.routeur, true, 'le canvas ne compte que le routeur : la file non plus');
        assert.equal(p.periode, '30j');
      }
    }
  });
});

describe('sorties d\'un nœud', () => {
  it('une route seule : dans le lien du nœud ; plusieurs routes : absente', () => {
    assert.ok(!('route' in filtreDuNoeud(noeud('pieces-rattachees'))!), 'flux_3 et flux_4');
  });

  it('libellés distincts dans chaque nœud : la route départage deux sorties de même règle', () => {
    for (const n of NOEUDS) {
      const parMotif = new Set(n.sorties.map((s) => s.motif)).size > 1;
      const libelles = n.sorties.map((s) => libelleSortie(n, s, parMotif));
      assert.equal(new Set(libelles).size, libelles.length, `${n.id} : ${libelles.join(' | ')}`);
    }
    const p = noeud('pieces-rattachees');
    assert.deepEqual(p.sorties.map((s) => libelleSortie(p, s, false)).sort(), ['R2.2 · flux_3', 'R2.2 · flux_4']);
    const t9 = noeud('t9-precision');
    assert.equal(libelleSortie(t9, t9.sorties[0]!, false), t9.sorties[0]!.regle, 'règles distinctes : la règle seule');
  });
});

describe('vues', () => {
  it('ensemble : toutes les étapes et tous les nœuds', () => {
    const e = etapesDeLaVue('ensemble');
    assert.equal(e.reduce((a, x) => a + x.noeuds.length, 0), NOEUDS.length);
  });

  it('flux 1 : ses nœuds, les contrôles communs regroupés, jamais un nœud d\'un autre flux', () => {
    const e = etapesDeLaVue('flux_1');
    const ids = e.flatMap((x) => x.noeuds.map((n) => n.id));
    assert.ok(ids.includes('suivi-t1') && ids.includes('suivi-c') && ids.includes('suivi-preuve'));
    assert.ok(!ids.includes('retr-t3') && !ids.includes('t6') && !ids.includes('t9-precision'));
    assert.ok(e.find((x) => x.etape.id === 'pre_filtre')!.communs.length > 0);
    assert.ok(!e.some((x) => x.etape.id === 't9'), 'la T9 n\'est pas du flux 1');
  });

  it('chaque flux a au moins un nœud d\'envoi', () => {
    // Flux déclarés au lot 1 (2026-11-16 : T16, T18), sans nœud tant qu'aucune règle ne les émet : liste exacte, réduite par le lot qui les branche
    // (question_produit retiré au lot 5 : T15 branché ; produit_defectueux et partenariat retirés au lot 6 : T16, T18 branchés).
    const nonEmis: string[] = [];
    for (const f of FLUX) assert.equal(etapesDeLaVue(f).some((x) => x.noeuds.some((n) => n.sorties.some((s) => s.code !== null))), !nonEmis.includes(f), f);
  });
});

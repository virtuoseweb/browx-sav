// E-mail A du flux 4 (T6, livré non reçu sans n°) : seuls ses signaux le bloquent (docs/routage.md §5.3 T6 : colis reçu sans contenu, autre commande,
// santé). Mesure du 2026-11-29 (docs/preuves, r016 et r116) : les vrais modèles posent « vérifications déjà faites » ou « événement du transporteur »
// sur ces messages ; ces deux signaux ne changent que la réponse de T7 et bloquaient T6 par l'union des deux listes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { router } from './route.ts';
import { construireEntree, versClassifieur } from '../scripts/valider-flux.ts';
import type { Annotation, Scenario } from '../scripts/valider-flux.ts';

const lire = <T>(nom: string): T => JSON.parse(readFileSync(new URL(`../fixtures/routage/${nom}`, import.meta.url), 'utf8')) as T;
const scenarios = lire<Scenario[]>('scenarios.json');
const annotations = lire<Annotation[]>('classifications.json');

function decider(id: string, a: Record<string, unknown> = {}, b: Record<string, unknown> = {}) {
  const sc = scenarios.find((s) => s.id === id)!;
  const an = annotations.find((x) => x.id === id)!;
  const r = router(construireEntree(sc, versClassifieur(id, { ...an.A, ...a }), versClassifieur(id, { ...an.B, ...b })));
  return `${r.route}/${r.codeMessage ?? '-'}/${r.motif}`;
}

const T6 = 'modele_brow_x/T6/e_mail_a_numero_absent';
const PRECISION = { precision_requise: { manque: 'numero_commande' } };

describe('T6 : signaux qui ne bloquent que T7', () => {
  it('r016 et r116 avec les lectures des vrais modèles : e-mail A', () => {
    assert.equal(decider('r016', PRECISION, { signaux: ['verifications_deja_faites'] }), T6);
    assert.equal(decider('r116', { ...PRECISION, signaux: ['evenement_transporteur'] }, PRECISION), T6);
  });
  it('les deux signaux, par A, par B ou par les deux : e-mail A', () => {
    for (const s of ['verifications_deja_faites', 'evenement_transporteur']) {
      assert.equal(decider('r016', { signaux: [s] }), T6, `A ${s}`);
      assert.equal(decider('r016', {}, { signaux: [s] }), T6, `B ${s}`);
      assert.equal(decider('r016', { signaux: [s] }, { signaux: [s] }), T6, `A et B ${s}`);
    }
  });
  it('les signaux de T6 bloquent toujours : colis reçu sans contenu, autre commande, santé', () => {
    for (const s of ['colis_recu_sans_contenu', 'autre_commande', 'sante']) {
      assert.match(decider('r016', { signaux: [s] }, { signaux: [s] }), /^exception\/-\//, s);
    }
  });
  it('avec un n° retenu (chemin de T7), les deux signaux bloquent comme avant', () => {
    // Scénarios de route flux_4 avec modèle T7 : la sortie de référence ; un signal de T7 posé par A et B mène à l'équipe.
    const reference = lire<{ scenarios: { id: string; sortie: { route: string; codeMessage: string | null } }[] }>('sorties-reference.json');
    const t7 = reference.scenarios.filter((x) => x.sortie.route === 'flux_4' && x.sortie.codeMessage === 'T7').map((x) => x.id);
    assert.ok(t7.length > 0);
    for (const id of t7) for (const s of ['verifications_deja_faites', 'evenement_transporteur']) {
      assert.equal(decider(id, { signaux: [s] }, { signaux: [s] }), `exception/-/signal_${s}`, `${id} ${s}`);
    }
  });
});

// Flux 4, commande livrée : une demande de remboursement écrite suit la procédure (Brow.X, réunion du 2026-11-30 : « il suit la procédure »). Elle partait
// à l'équipe le matin même (mesure r076, `livre_non_recu_remboursement_demande`) ; le remboursement reste validé par une personne, hors de ce message.
describe('T7 : remboursement demandé (suit la procédure)', () => {
  const LNR = { intention: 'livre_non_recu' };
  it('r075 et r076 lus « livré non reçu » par A et B : T7, plus de motif livre_non_recu_remboursement_demande', () => {
    for (const id of ['r075', 'r076']) assert.equal(decider(id, LNR, LNR), 'flux_4/T7/livre_non_recu_verifications', id);
  });
  it('r076 tel que l\'annotation le lit maintenant (livré non reçu, sans surcharge) : T7', () => {
    assert.equal(decider('r076'), 'flux_4/T7/livre_non_recu_verifications');
  });
  it('sans demande de remboursement, T7 part comme avant', () => {
    const reference = lire<{ scenarios: { id: string; sortie: { route: string; codeMessage: string | null } }[] }>('sorties-reference.json');
    for (const x of reference.scenarios.filter((s) => s.sortie.codeMessage === 'T7')) assert.equal(decider(x.id), 'flux_4/T7/livre_non_recu_verifications', x.id);
  });
});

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

// Non-réception sans commande identifiée (2026-12-01, r028) : « je n'ai rien reçu » sans n° envoie la demande du n° (T6), que A et B lisent
// livre_non_recu ou suivi_colis / point_relais. Avant : suivi_colis allait à T9, qui butait sur le vocabulaire fermé (« Bordeaux » après le code postal).
describe('T6 : non-réception sans n°, quelle que soit la lecture voisine', () => {
  const lecture = (intention: string) => ({ intention });
  for (const intention of ['livre_non_recu', 'suivi_colis', 'point_relais']) {
    it(`r028, A = B ${intention} : e-mail A (T6)`, () => {
      assert.equal(decider('r028', lecture(intention), lecture(intention)), T6);
    });
  }
  it('r028 avec l\'annotation du fixture (suivi_colis, manque numero_commande) : e-mail A, concordance tracée', () => {
    const sc = scenarios.find((s) => s.id === 'r028')!;
    const an = annotations.find((x) => x.id === 'r028')!;
    const r = router(construireEntree(sc, versClassifieur('r028', an.A), versClassifieur('r028', an.B)));
    assert.equal(`${r.route}/${r.codeMessage}/${r.motif}`, T6);
    assert.deepEqual(r.diagnostic.concordance, ['non_reception_sans_numero']);
  });
  const entree = (intention: string) => {
    const sc = scenarios.find((s) => s.id === 'r028')!;
    const an = annotations.find((x) => x.id === 'r028')!;
    return construireEntree(sc, versClassifieur('r028', { ...an.A, intention }), versClassifieur('r028', { ...an.B, intention }));
  };
  const sortie = (e: ReturnType<typeof entree>) => { const r = router(e); return `${r.route}/${r.codeMessage ?? '-'}/${r.motif}`; };
  it('les vétos restent : santé, autre commande, colis reçu sans contenu, consigne', () => {
    for (const intention of ['suivi_colis', 'livre_non_recu']) {
      for (const s of ['sante', 'autre_commande', 'colis_recu_sans_contenu']) {
        const sc = scenarios.find((x) => x.id === 'r028')!;
        const an = annotations.find((x) => x.id === 'r028')!;
        const r = router(construireEntree(sc, versClassifieur('r028', { ...an.A, intention, signaux: [s] }), versClassifieur('r028', { ...an.B, intention, signaux: [s] })));
        assert.equal(r.route, 'exception', `${intention} ${s}`);
        assert.equal(r.codeMessage, null, `${intention} ${s}`);
      }
      const e = entree(intention);
      e.A = { ...e.A!, instructionDetectee: true };
      assert.equal(router(e).motif, 'consigne_ia', intention);
    }
  });
  it('les gardes de T6 restent : déjà envoyé, fil en attente du n°, n° connu en base, n° non ancré', () => {
    for (const intention of ['suivi_colis', 'livre_non_recu']) {
      const dejaEnvoye = entree(intention);
      dejaEnvoye.fil.t6Envoye = true;
      assert.equal(sortie(dejaEnvoye), 'exception/-/t6_deja_envoye', intention);
      const base = entree(intention);
      base.numerosConnusBase = ['16540'];
      assert.notEqual(sortie(base), T6, `${intention} n° de la base`);
      const nonAncre = entree(intention);
      nonAncre.messages = [{ ...nonAncre.messages[0]!, texte: "Bonjour, je n'ai rien reçu, ma commande est la 162345" }];
      assert.notEqual(sortie(nonAncre), T6, `${intention} n° non ancré`);
    }
  });
  it('sans mot de non-réception, A = B suivi_colis garde la route d\'avant (pas de T6)', () => {
    const e = entree('suivi_colis');
    e.messages = [{ ...e.messages[0]!, texte: "Bonjour, j'ai un souci avec ma commande, je suis au 33000 Bordeaux" }];
    for (const k of ['A', 'B'] as const) e[k] = { ...e[k]!, passages: ["j'ai un souci avec ma commande", 'je suis au 33000 Bordeaux'] };
    assert.notEqual(sortie(e), T6);
  });
  it('avec un n° écrit, suivi_colis garde la route d\'avant (le suivi, pas T6)', () => {
    const e = entree('suivi_colis');
    e.messages = [{ ...e.messages[0]!, texte: "Bonjour, je n'ai rien reçu de ma commande 16540" }];
    for (const k of ['A', 'B'] as const) e[k] = { ...e[k]!, numero: '16540', precisionRequise: null, passages: ["je n'ai rien reçu de ma commande 16540"] };
    assert.notEqual(router(e).codeMessage, 'T6');
  });
  it('hors vocabulaire fermé, T9 garde sa route : « je n\'ai rien reçu » seul, lu suivi_colis, reste une T9 (la reprise d\'un suivi ne mène pas à T7)', () => {
    const e = entree('suivi_colis');
    e.messages = [{ ...e.messages[0]!, texte: "Bonjour, je n'ai rien reçu" }];
    for (const k of ['A', 'B'] as const) e[k] = { ...e[k]!, passages: ["je n'ai rien reçu"] };
    assert.equal(sortie(e), 'modele_brow_x/T9/t9_precision');
  });
  it('une divergence suivi_colis / livre_non_recu reste à l\'équipe (décision du §4 point 7, inchangée)', () => {
    const e = entree('suivi_colis');
    e.B = { ...e.B!, intention: 'livre_non_recu' };
    assert.equal(sortie(e), 'exception/-/divergence_livre_non_recu');
  });
  it('une réponse à T9 (fil en attente de précision) ne reçoit jamais T6 (C11)', () => {
    const e = entree('suivi_colis');
    e.canal = 'reponse_dans_fil';
    e.fil.etat = 'EN_ATTENTE_PRECISION';
    e.fil.modeleDejaEnvoye = 'T9';
    e.fil.messagesSortants = 1;
    assert.notEqual(router(e).codeMessage, 'T6');
  });
});

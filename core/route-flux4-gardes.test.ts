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
  it('avec un n° retenu (chemin de T7) : « vérifications déjà faites » bloque toujours ; « événement du transporteur » seulement si le lexique le confirme', () => {
    // Scénarios de route flux_4 avec modèle T7 : la sortie de référence ; un signal de T7 posé par A et B mène à l'équipe.
    const reference = lire<{ scenarios: { id: string; sortie: { route: string; codeMessage: string | null } }[] }>('sorties-reference.json');
    // r249 (COLIS-BLOQUE-RUPTURE-1202) : T7 dont la livraison est lue chez le transporteur, motif propre livre_non_recu_suivi_lu.
    const motifT7 = new Map(reference.scenarios.map((x) => [x.id, (x.sortie as { motif?: string }).motif]));
    const t7 = reference.scenarios.filter((x) => x.sortie.route === 'flux_4' && x.sortie.codeMessage === 'T7' && (x.sortie as { motif?: string }).motif !== 'fusion_deux_demandes').map((x) => x.id);
    assert.ok(t7.length > 0);
    for (const id of t7) {
      assert.equal(decider(id, { signaux: ['verifications_deja_faites'] }, { signaux: ['verifications_deja_faites'] }), 'exception/-/signal_verifications_deja_faites', id);
      // Signal des seuls modèles (« indiquée livrée par Mondial Relay ») : ignoré, compté (2026-12-01).
      for (const [a, b] of [[['evenement_transporteur'], ['evenement_transporteur']], [['evenement_transporteur'], []], [[], ['evenement_transporteur']]]) {
        assert.equal(decider(id, { signaux: a }, { signaux: b }), `flux_4/T7/${motifT7.get(id)}`, `${id} ${a}/${b}`);
      }
    }
  });
  it('événement du transporteur confirmé par le lexique (avis de passage, point relais) : T7 bloquée comme avant ; modèles seuls : trace signal_evenement_modele_seul', () => {
    const sc = scenarios.find((x) => x.id === 'r075')!;
    const an = annotations.find((x) => x.id === 'r075')!;
    const calcule = (texte: string, signaux: string[]) => {
      const e = construireEntree({ ...sc, message: texte }, versClassifieur('r075', { ...an.A, signaux, passages: [texte] }), versClassifieur('r075', { ...an.B, signaux, passages: [texte] }));
      e.messages = [{ ...e.messages[0]!, texte }];
      return router(e);
    };
    // Textes dont le lexique lève SEUL l'événement du transporteur (« en instance », « retour à l'expéditeur »), puis avec « vérifications déjà faites » en plus.
    for (const texte of ['Bonjour, commande 16540 indiquée livrée, colis en instance, merci.', 'Bonjour, commande 16540 indiquée livrée, retour à l\'expéditeur annoncé.']) {
      const r = calcule(texte, ['evenement_transporteur']);
      assert.deepEqual([r.route, r.motif], ['exception', 'signal_evenement_transporteur'], texte);
      assert.equal(calcule(texte, []).motif, 'signal_evenement_transporteur', `${texte} (lexique seul, aucun signal des modèles)`);
    }
    for (const texte of ['Bonjour, commande 16540 indiquée livrée, j\'ai un avis de passage mais pas de colis.', 'Bonjour, commande 16540 indiquée livrée au point relais mais pas de colis.']) {
      const r = calcule(texte, ['evenement_transporteur']);
      assert.deepEqual([r.route, /^signal_(evenement_transporteur|verifications_deja_faites)$/.test(r.motif)], ['exception', true], texte);
    }
    const r = calcule('Bonjour, commande 16540 indiquée livrée par Mondial Relay mais je n\'ai rien reçu.', ['evenement_transporteur']);
    assert.deepEqual([r.route, r.codeMessage, r.diagnostic.concordance], ['flux_4', 'T7', ['signal_evenement_modele_seul']]);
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
    for (const x of reference.scenarios.filter((s) => s.sortie.codeMessage === 'T7' && (s.sortie as { motif?: string }).motif !== 'fusion_deux_demandes')) assert.equal(decider(x.id), `flux_4/T7/${(x.sortie as { motif?: string }).motif === 'livre_non_recu_suivi_lu' ? 'livre_non_recu_suivi_lu' : 'livre_non_recu_verifications'}`, x.id);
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
  it('une réponse à T9 (fil en attente de précision) ne reçoit jamais T6 (C11)', () => {
    const e = entree('suivi_colis');
    e.canal = 'reponse_dans_fil';
    e.fil.etat = 'EN_ATTENTE_PRECISION';
    e.fil.modeleDejaEnvoye = 'T9';
    e.fil.messagesSortants = 1;
    assert.notEqual(router(e).codeMessage, 'T6');
  });
  it('r028, A et B sans manque déclaré (precision_requise null) ou un seul : e-mail A (T6), le mot de non-réception suffit', () => {
    const NUL = { precision_requise: null };
    assert.equal(decider('r028', NUL, NUL), T6);
    assert.equal(decider('r028', NUL, PRECISION), T6);
    assert.equal(decider('r028', PRECISION, NUL), T6);
  });
  it('r028 sans mot de non-réception, precision_requise null : pas de T6 (le parcours P10 de la suite sur base reste une reprise de suivi)', () => {
    const e = entree('suivi_colis');
    e.messages = [{ ...e.messages[0]!, texte: "Bonjour, j'ai un souci avec ma commande, je suis au 33000 Bordeaux" }];
    for (const k of ['A', 'B'] as const) e[k] = { ...e[k]!, precisionRequise: null, passages: ["j'ai un souci avec ma commande", 'je suis au 33000 Bordeaux'] };
    assert.notEqual(sortie(e), T6);
  });
});

// Départage de la non-réception (mandat de Simon du 2026-12-01, décision par délégation à valider, docs/decisions-delegation.md) : A ≠ B, une lecture
// livre_non_recu, l'autre suivi_colis, point_relais ou autre_sav (la demande de remboursement se lit autre_sav), et le lexique du code confirme la
// non-réception : la lecture retenue est livre_non_recu et les gardes du flux 4 décident. r075 (A autre_sav, B livre_non_recu, 2026-12-01) en est le cas réel.
describe('T7 : divergence A / B départagée par le lexique de non-réception', () => {
  const T7 = 'flux_4/T7/livre_non_recu_verifications';
  const lecture = (intention: string) => ({ intention });
  const entree = (intention: string) => {
    const sc = scenarios.find((s) => s.id === 'r075')!;
    const an = annotations.find((x) => x.id === 'r075')!;
    return construireEntree(sc, versClassifieur('r075', { ...an.A, intention }), versClassifieur('r075', { ...an.B, intention }));
  };
  const sortie = (e: ReturnType<typeof entree>) => { const r = router(e); return `${r.route}/${r.codeMessage ?? '-'}/${r.motif}`; };
  const AUTRES = ['autre_sav', 'suivi_colis', 'point_relais'];
  it('r075 : l\'autre lecture en A ou en B, T7 et trace `non_reception_departagee`', () => {
    for (const autre of AUTRES) {
      assert.equal(decider('r075', lecture(autre), lecture('livre_non_recu')), T7, `A ${autre}`);
      assert.equal(decider('r075', lecture('livre_non_recu'), lecture(autre)), T7, `B ${autre}`);
    }
    const sc = scenarios.find((s) => s.id === 'r075')!;
    const an = annotations.find((x) => x.id === 'r075')!;
    const r = router(construireEntree(sc, versClassifieur('r075', { ...an.A, intention: 'autre_sav' }), versClassifieur('r075', an.B)));
    assert.deepEqual(r.diagnostic.concordance, ['non_reception_departagee']);
  });
  const sansMot = (intention: string, etat?: number) => {
    const donnees = etat === undefined ? {} : { stateCode: etat };
    const sc = { ...scenarios.find((s) => s.id === 'r075')!, message: 'Bonjour, ma commande 16540 est indiquée livrée, je souhaite être remboursée. Cordialement' };
    sc.donnees = { ...sc.donnees, ...donnees };
    const an = annotations.find((x) => x.id === 'r075')!;
    const passages = ['ma commande 16540 est indiquée livrée, je souhaite être remboursée'];
    const e = construireEntree(sc, versClassifieur('r075', { ...an.A, intention: 'livre_non_recu', passages }), versClassifieur('r075', { ...an.B, intention, passages }));
    e.messages = [{ ...e.messages[0]!, texte: sc.message }];
    return router(e);
  };
  it('sans confirmation lexicale : point_relais et autre_sav contre livre_non_recu restent à l\'équipe ; suivi_colis suit les faits de la commande', () => {
    for (const autre of ['autre_sav', 'point_relais']) assert.equal(sansMot(autre).motif, 'divergence_livre_non_recu', autre);
    const livree = sansMot('suivi_colis');
    assert.deepEqual([livree.route, livree.codeMessage], ['flux_4', 'T7'], 'commande livrée : livre_non_recu');
    const enRoute = sansMot('suivi_colis', 40);
    assert.notEqual(enRoute.codeMessage, 'T7', 'colis non livré : le suivi, jamais T7');
  });
  it('sans mot de non-réception ni commande lue (aucun n°) : suivi_colis / livre_non_recu reste à l\'équipe, même avec un manque déclaré', () => {
    const texte = 'Bonjour, où est mon colis ? Je suis au 33000 Bordeaux';
    const sc = { ...scenarios.find((s) => s.id === 'r028')!, message: texte };
    const an = annotations.find((x) => x.id === 'r028')!;
    const passages = ['où est mon colis', 'Je suis au 33000 Bordeaux'];
    for (const precision_requise of [null, { manque: 'numero_commande' }]) for (const [a, b] of [['livre_non_recu', 'suivi_colis'], ['suivi_colis', 'livre_non_recu']]) {
      const e = construireEntree(sc, versClassifieur('r028', { ...an.A, intention: a, passages, precision_requise }), versClassifieur('r028', { ...an.B, intention: b, passages, precision_requise }));
      e.messages = [{ ...e.messages[0]!, texte }];
      assert.equal(router(e).motif, 'divergence_livre_non_recu', `${a}/${b} ${JSON.stringify(precision_requise)}`);
    }
  });
  it('principe : entre suivi_colis et livre_non_recu les faits de la commande tranchent, pas le classifieur (r027, colis non livré, « pas arrivée »)', () => {
    const attendu = decider('r027');
    assert.match(attendu, /^flux_1_C\/T2\//);
    for (const [a, b] of [['livre_non_recu', 'suivi_colis'], ['suivi_colis', 'livre_non_recu'], ['livre_non_recu', 'livre_non_recu']]) {
      assert.equal(decider('r027', lecture(a), lecture(b)), attendu, `${a}/${b}`);
    }
  });
  it('colis livré (r075) : A = B suivi_colis avec mot de non-réception : T7 ; sans mot de non-réception, T150 garde sa route (r107)', () => {
    assert.equal(decider('r075', lecture('suivi_colis'), lecture('suivi_colis')), T7);
    assert.equal(decider('r107'), 'exception/-/suivi_90_ambigu');
  });
  it('départage lexical contre autre_sav : une commande lue non livrée reste à l\'équipe', () => {
    const sc = { ...scenarios.find((s) => s.id === 'r075')!, donnees: { ...scenarios.find((s) => s.id === 'r075')!.donnees, stateCode: 40 } };
    const an = annotations.find((x) => x.id === 'r075')!;
    const r = router(construireEntree(sc, versClassifieur('r075', { ...an.A, intention: 'autre_sav' }), versClassifieur('r075', an.B)));
    assert.equal(r.motif, 'divergence_livre_non_recu');
  });
  it('r028 sans commande ni n° : A livre_non_recu / B suivi_colis, manques déclarés ou non : T6 (les deux lectures mènent à la même demande) ; deux manques différents restent à l\'équipe', () => {
    const NUM = { manque: 'numero_commande' };
    const OBJ = { manque: 'objet_de_la_demande' };
    const accepte: [unknown, unknown][] = [[null, null], [null, NUM], [NUM, null], [NUM, NUM], [OBJ, null], [null, OBJ]];
    for (const [a, b] of [['livre_non_recu', 'suivi_colis'], ['suivi_colis', 'livre_non_recu']]) {
      for (const [pa, pb] of accepte) {
        assert.equal(decider('r028', { intention: a, precision_requise: pa }, { intention: b, precision_requise: pb }), T6, `${a}/${b} ${JSON.stringify(pa)}/${JSON.stringify(pb)}`);
      }
      assert.match(decider('r028', { intention: a, precision_requise: NUM }, { intention: b, precision_requise: OBJ }), /^exception\/-\//, `${a}/${b} manques différents`);
    }
  });
  it('les vétos du flux 4 s\'appliquent à la lecture retenue : signal, consigne, état Futurlog autre que 90, sous-types différents', () => {
    for (const s of ['sante', 'autre_commande', 'colis_recu_sans_contenu']) {
      const r = decider('r075', { intention: 'autre_sav', signaux: [s] }, lecture('livre_non_recu'));
      assert.match(r, /^exception\/-\//, s);
    }
    const sc = scenarios.find((x) => x.id === 'r075')!;
    const an = annotations.find((x) => x.id === 'r075')!;
    const construire = (modifie: (e: ReturnType<typeof construireEntree>) => void) => {
      const e = construireEntree(sc, versClassifieur('r075', { ...an.A, intention: 'autre_sav' }), versClassifieur('r075', an.B));
      modifie(e);
      return router(e);
    };
    assert.equal(construire((e) => { e.A = { ...e.A!, instructionDetectee: true }; }).motif, 'consigne_ia');
    const pasLivre = scenarios.map((x) => (x.id === 'r075' ? { ...x, donnees: { ...x.donnees, stateCode: 40 } } : x)).find((x) => x.id === 'r075')!;
    const r40 = router(construireEntree(pasLivre, versClassifieur('r075', { ...an.A, intention: 'autre_sav' }), versClassifieur('r075', an.B)));
    assert.notEqual(r40.codeMessage, 'T7', 'colis non livré (40) : pas de T7');
    assert.equal(decider('r075', { intention: 'autre_sav', sous_type: 'colis_vide' }, lecture('livre_non_recu')), 'exception/-/divergence_livre_non_recu');
  });
  it('les autres paires ne sont pas départagées : retractation / livre_non_recu reste à l\'équipe', () => {
    assert.equal(decider('r075', lecture('retractation'), lecture('livre_non_recu')), 'exception/-/divergence_livre_non_recu');
  });
});

describe('T7 : message écrit avant la livraison (LIVREE-APRES-1225)', () => {
  const sc = scenarios.find((s) => s.id === 'r010')!;
  const an = annotations.find((x) => x.id === 'r010')!;
  const jouer = (livreeConnueLe: (recuLe: string) => string | null, texte?: string) => {
    const e = construireEntree(sc, versClassifieur('r010', an.A), versClassifieur('r010', an.B));
    const recu = e.messages.at(-1)!.recuLe;
    for (const c of Object.values(e.commandes)) c.livreeConnueLe = livreeConnueLe(recu);
    if (texte !== undefined) e.messages = e.messages.map((m) => ({ ...m, texte }));
    return router(e);
  };
  const decale = (h: number) => (recu: string) => new Date(Date.parse(recu) + h * 3_600_000).toISOString();
  it('livrée après son message : l\'équipe et la voie C, aucune attestation ; livrée avant ou date inconnue : T7', () => {
    const texte = `Bonjour, je n'ai rien reçu, commande ${Object.keys(construireEntree(sc, versClassifieur('r010', an.A), versClassifieur('r010', an.B)).commandes)[0]}.`;
    assert.deepEqual([jouer(decale(30), texte).route, jouer(decale(30), texte).motif], ['exception', 'livree_apres_message']);
    assert.equal(jouer(decale(-30), texte).codeMessage, 'T7');
    assert.equal(jouer(() => null, texte).codeMessage, 'T7');
  });
});

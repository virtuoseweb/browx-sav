// Lot K6 : « Proposer une réponse » tirée de ce que le service sait (lib/proposer-base.ts) et origine d'un envoi recalculée par le serveur. Vrai
// traiterParLaBase (gardes, admissibilité au chemin `application`) ; dépôt et client de Claude doublés, aucun réseau.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { etatBoutonProposer, nonCouverteDe, origineEnvoi, origineReponsePrete, proposerDepuisLaBase, texteTelQuel } from './proposer-base.ts';
import type { DepotProposerBase, LigneBaseLue } from './proposer-base.ts';
import type { LigneBase } from '../../core/connaissance-reponse.ts';

const QUESTION = 'Bonjour, avez-vous un magasin où je peux venir acheter vos produits directement ?';
const INFO = { id: 7, question: 'Avez-vous une boutique physique ?', reponse: 'Brow.X Professionnel vend ses produits en ligne seulement.', sujet: 'Boutique', produitTitre: null, sources: [], empreinte: 'e7' };
const REDIGE = { couverte: true, phrases: [{ contenu: 'Brow.X Professionnel vend ses produits en ligne seulement.', informations: [7] }], question_reformulee: 'Boutique physique ?', citations: ['avez-vous un magasin où je peux'], confiance: 'haute' };

function monter(o: { geste?: 'coupe' | 'confirme' | 'auto'; motif?: string; codeMessage?: string | null; prete?: LigneBaseLue | null; empreinte?: string; premier?: boolean; brut?: unknown; urgente?: boolean; texte?: string; appelsJour?: number; plafondJour?: number | 'erreur' } = {}) {
  const appels: unknown[] = [];
  const ecrites: LigneBase[] = [];
  const d: DepotProposerBase = {
    geste: async () => o.geste ?? 'confirme',
    sortie: async () => ({ codeMessage: o.codeMessage ?? null, motif: o.motif ?? 'intention_autre_sav_sans_flux', urgente: o.urgente ?? false }),
    message: async () => ({ objet: 'Question', texte: o.texte ?? QUESTION }),
    premierMessage: async () => o.premier ?? true,
    reponsePrete: async () => o.prete ?? null,
    ligne: async () => null,
    informations: async (ids) => ids.map((id) => ({ id, question: INFO.question, etat: 'proposee' as const, candidate: true })),
    empreinte: async () => o.empreinte ?? 'h',
    appelsJour: async () => o.appelsJour ?? 0,
    plafondJour: async () => { if (o.plafondJour === 'erreur') throw new Error('lecture'); return o.plafondJour ?? 30; },
    base: {
      titres: async () => [], candidates: async () => [INFO], noterQuestion: async () => 3,
      ecrire: async (l) => { ecrites.push(l); return 42; }, enregistrerAppel: async () => true,
    },
  };
  const client = { messages: { async create(p: unknown) {
    appels.push(p);
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(o.brut ?? REDIGE) }], usage: { input_tokens: 1, output_tokens: 1 } };
  } } };
  return { d, client, appels, ecrites };
}
const Q = { dossierId: 5, fil: 'f', valeurs: { prenom: 'Camille' } };

describe('proposer depuis ce que le service sait', () => {
  it('geste coupé : rien, aucun appel (le proposeur d\'avant prend la main)', async () => {
    const m = monter({ geste: 'coupe' });
    assert.deepEqual(await proposerDepuisLaBase(m.d, m.client, Q), { genre: 'hors' });
    assert.equal(m.appels.length, 0);
  });
  it('H13, fin : position « auto » (le passage répond seul) : la proposition à confirmer reste jouée, admissibilité comprise', async () => {
    const m = monter({ geste: 'auto' });
    assert.equal((await proposerDepuisLaBase(m.d, m.client, Q)).genre, 'ok');
    assert.equal(m.appels.length, 1);
    const h = monter({ geste: 'auto', premier: false });
    assert.deepEqual(await proposerDepuisLaBase(h.d, h.client, Q), { genre: 'hors' }, 'admissibilité jouée en « auto » aussi');
  });
  it('H13, fin (§4) : plafond du jour réglé lu ; atteint ou illisible : aucun appel, refus', async () => {
    for (const [o, appels] of [[{ appelsJour: 3, plafondJour: 3 }, 0], [{ appelsJour: 0, plafondJour: 'erreur' as const }, 0], [{ appelsJour: 3, plafondJour: 4 }, 1]] as const) {
      const m = monter(o);
      const r = await proposerDepuisLaBase(m.d, m.client, Q);
      assert.equal(m.appels.length, appels, JSON.stringify(o));
      if (appels === 0) assert.deepEqual(r, { genre: 'refus' });
    }
  });
  it('à confirmer : appel au chemin application, gabarit rempli, ligne du dossier, informations citées (à vérifier marquées)', async () => {
    const m = monter();
    const r = await proposerDepuisLaBase(m.d, m.client, Q);
    assert.equal(m.appels.length, 1);
    assert.deepEqual(r, { genre: 'ok', texte: 'Bonjour Camille,\n\nBrow.X Professionnel vend ses produits en ligne seulement.', restantes: [], ligneId: 42, prete: false,
      informations: [{ id: 7, question: INFO.question, aVerifier: true }] });
    assert.deepEqual([m.ecrites[0]!.chemin, m.ecrites[0]!.dossierId, m.ecrites[0]!.simulation ?? null], ['application', 5, null]);
  });
  it('pas le premier message, ou demande d\'un autre sujet : hors, aucun appel', async () => {
    for (const o of [{ premier: false }, { motif: 'livre_non_recu_cas_a' }]) {
      const m = monter(o);
      assert.deepEqual(await proposerDepuisLaBase(m.d, m.client, Q), { genre: 'hors' });
      assert.equal(m.appels.length, 0);
    }
  });
  it('réponse prête du passage, informations inchangées : posée sans appel ; empreinte changée : appel', async () => {
    const prete: LigneBaseLue = { id: 9, gabarit: 'Bonjour {prenom},\n\nTexte prêt.', entrees: [7], empreinteEntrees: 'h' };
    const m = monter({ prete });
    const r = await proposerDepuisLaBase(m.d, m.client, Q);
    assert.equal(m.appels.length, 0);
    assert.ok(r.genre === 'ok' && r.prete && r.ligneId === 9 && r.texte === 'Bonjour Camille,\n\nTexte prêt.');
    const n = monter({ prete, empreinte: 'autre' });
    const s = await proposerDepuisLaBase(n.d, n.client, Q);
    assert.equal(n.appels.length, 1);
    assert.ok(s.genre === 'ok' && !s.prete);
  });
  it('revue adverse : une réponse prête n\'est jamais reposée sans rejouer l\'admissibilité (urgence, santé, autre sujet, plus le premier message)', async () => {
    const prete: LigneBaseLue = { id: 9, gabarit: 'Bonjour {prenom},\n\nTexte prêt.', entrees: [7], empreinteEntrees: 'h' };
    for (const o of [{ urgente: true }, { motif: 'livre_non_recu_cas_a' }, { premier: false }, { texte: 'Bonjour, j\'ai une allergie grave après la pose, avez-vous un magasin ?' }]) {
      const m = monter({ prete, ...o });
      assert.deepEqual(await proposerDepuisLaBase(m.d, m.client, Q), { genre: 'hors' }, JSON.stringify(o));
      assert.equal(m.appels.length, 0);
    }
  });
  it('revue adverse : l\'IA ne reçoit que la partie écrite du message, sans l\'historique cité', async () => {
    const m = monter({ texte: `${QUESTION}\n\nLe 3 mars, Brow.X a écrit :\n> Ancienne réponse citée qui parle de remboursement.` });
    await proposerDepuisLaBase(m.d, m.client, Q);
    assert.equal(m.appels.length, 1);
    assert.doesNotMatch(JSON.stringify(m.appels[0]), /Ancienne réponse citée/);
  });
  it('non couverte : question notée, genre non_couverte', async () => {
    const m = monter({ brut: { ...REDIGE, couverte: false, phrases: [], confiance: 'basse' } });
    assert.deepEqual(await proposerDepuisLaBase(m.d, m.client, Q), { genre: 'non_couverte', question: 'notee' });
    assert.equal(m.ecrites[0]!.questionId, 3);
  });
});

describe('bouton « Proposer une réponse »', () => {
  it('geste « à confirmer » : ouvert même si le proposeur d\'avant est coupé ou à son plafond ; geste coupé : l\'état d\'avant', () => {
    assert.equal(etatBoutonProposer('coupee', 'confirme'), 'ouverte');
    assert.equal(etatBoutonProposer('plafond', 'confirme'), 'ouverte');
    assert.equal(etatBoutonProposer('coupee', 'coupe'), 'coupee');
    assert.equal(etatBoutonProposer('plafond', 'coupe'), 'plafond');
    assert.equal(etatBoutonProposer('ouverte', 'coupe'), 'ouverte');
    assert.equal(etatBoutonProposer('coupee', 'auto'), 'ouverte', 'revue H13 : « auto » vaut au moins « à confirmer »');
  });
});

describe('réponse non couverte : « notée » seulement si la question est écrite', () => {
  it('question notée, non notée, autre issue', () => {
    assert.equal(nonCouverteDe({ genre: 'non_couverte', question: 'notee' }), 'notee');
    assert.equal(nonCouverteDe({ genre: 'non_couverte', question: null }), 'non_notee');
    assert.equal(nonCouverteDe({ genre: 'hors' }), null);
    assert.equal(nonCouverteDe({ genre: 'refus' }), null);
  });
  it('par le vrai traitement : une question qui recopie le message n\'est pas notée, l\'écran ne dit pas « notée »', async () => {
    const m = monter({ brut: { ...REDIGE, couverte: false, phrases: [], confiance: 'basse', question_reformulee: QUESTION } });
    const r = await proposerDepuisLaBase(m.d, m.client, Q);
    assert.equal(nonCouverteDe(r), 'non_notee');
  });
});

describe('origine d\'un envoi, calculée par le serveur', () => {
  const ligne = (dossierId: number | null, simulee = false) => async () => ({ dossierId, simulee, issue: 'ok', gabarit: 'Bonjour {prenom},\n\nTexte prêt.' });
  it('texte égal au gabarit rempli (espaces normalisées) : telle quelle ; modifié : modifiée', async () => {
    assert.equal(await origineEnvoi(ligne(5), '9', 5, 'Bonjour Camille,\n\n Texte  prêt.'), 'base_telle_quelle');
    assert.equal(await origineEnvoi(ligne(5), '9', 5, 'Bonjour Camille,\n\nTexte prêt. Belle journée.'), 'base_modifiee');
  });
  it('id absent, illisible, d\'un autre dossier, ou ligne simulée : humain', async () => {
    assert.equal(await origineEnvoi(ligne(5), '', 5, 'x'), 'humain');
    assert.equal(await origineEnvoi(ligne(5), '9 or 1=1', 5, 'x'), 'humain');
    assert.equal(await origineEnvoi(ligne(6), '9', 5, 'Bonjour Camille,\n\nTexte prêt.'), 'humain');
    assert.equal(await origineEnvoi(ligne(5, true), '9', 5, 'Bonjour Camille,\n\nTexte prêt.'), 'humain');
  });
  it('revue adverse : une phrase ajoutée après le prénom n\'est jamais « telle quelle »', async () => {
    assert.equal(await origineEnvoi(ligne(5), '9', 5, 'Bonjour Camille, toutes nos excuses pour ce retard, nous vous offrons la livraison,\n\nTexte prêt.'), 'base_modifiee');
    assert.equal(await origineEnvoi(ligne(5), '9', 5, 'Bonjour Camille toutes nos excuses pour ce retard nous vous offrons la livraison,\n\nTexte prêt.'), 'base_modifiee');
    assert.equal(texteTelQuel('Bonjour {prenom},\n\nA.', 'Bonjour Marie-Hélène d\'Arc,\n\nA.'), true);
  });
  it('une variable vaut une valeur d\'une ligne, jamais un paragraphe ajouté', () => {
    assert.equal(texteTelQuel('Bonjour {prenom},\n\nA.', 'Bonjour Camille,\n\nA.'), true);
    assert.equal(texteTelQuel('Bonjour {prenom},\n\nA.', 'Bonjour Camille,\n\nAutre chose.\n\nA.'), false);
  });
});

// REPONSE-PRETE-1216 : origine d'un envoi parti de la réponse préparée, recalculée par le serveur contre le gabarit gardé.
describe('origine d\'une réponse préparée', () => {
  const SIG = '\n\nBelle journée à vous,\nL’équipe Brow.X Professionnel ✨';
  const lire = async (id: number) => (id === 5 ? 'Bonjour {prenom},\n\nVotre retour est arrivé.' : null);
  it('telle quelle, retouchée, ou humaine (autre dossier, rien de gardé, champ forgé)', async () => {
    assert.equal(await origineReponsePrete(lire, '5', 5, `Bonjour Camille,\n\nVotre retour est arrivé.${SIG}`, SIG), 'ia_telle_quelle');
    assert.equal(await origineReponsePrete(lire, '5', 5, `Bonjour Camille,\n\nVotre retour est arrivé, merci.${SIG}`, SIG), 'ia_modifiee');
    assert.equal(await origineReponsePrete(lire, '6', 5, 'x', SIG), 'humain');
    assert.equal(await origineReponsePrete(lire, '7', 7, 'x', SIG), 'humain');
    assert.equal(await origineReponsePrete(lire, '', 5, 'x', SIG), 'humain');
  });
});

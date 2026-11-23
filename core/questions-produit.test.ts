// Questions produit (Simon, 2026-11-23 : « même si les réponses sont inventées […] on personnalisera plus tard ») : T120 à T128 répondent à la question à
// la place de l'attente T15, qui ne reste que le repli. Chemin réel : router(), admissibles() et deciderMoteur() avec l'appel commun des classifieurs sur un
// client doublé (aucun appel réseau). Deux chemins : question libre (reprise d'une intention sans flux, T15 de fiche exclue dès qu'un sujet est lu) et
// formulaire « Question sur un produit » (T15 de la table, faits joints, le moteur la remplace ou la garde). Données synthétiques seulement.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { marqueursAPersonnaliser, porteUnMarqueur } from './a-personnaliser.ts';
import { entreeReprise } from './banc-reprise.ts';
import type { OptionsReprise } from './banc-reprise.ts';
import type { CodeNouveau } from './catalogue-modeles.ts';
import { FLUX_DU_CODE } from './flux.ts';
import { DOSSIER_MODELES, fichierDuModele, rendreNouveauDe, validerModele } from './modeles.ts';
import { admissibles, budgetMoteurNeuf, choisirModele, deciderMoteur } from './moteur.ts';
import type { ParametresDecision } from './moteur.ts';
import { router } from './route.ts';
import { CATALOGUE } from './route/catalogue.ts';
import type { Entree } from './route.ts';
import { motsDeReprise, sujetProduitEcrit } from './route/lexiques.ts';

const CODES = ['T120', 'T121', 'T122', 'T123', 'T124', 'T125', 'T126', 'T127', 'T128'] as const;
const POSE = 'Bonjour, combien de temps de pose faut-il pour le brow lift ?';
const GAMME = 'Bonjour, quelle gamme me conseillez-vous pour débuter le rehaussement de cils ?';
const HORS_LISTE = 'Bonjour, j\'ai une petite question sur un de vos produits, pouvez-vous m\'aider ?';

const formulaire = (e: Entree): void => {
  e.canal = 'formulaire';
  e.categorie = 'Question sur un produit';
};
const cliente = (e: Entree): void => {
  e.autresCommandes = [{ numero: '#15000', etat: 90, colise: false, creeeIlYaJours: 40, expedieeIlYaJours: null, livreeIlYaJours: 30, creeeLe: '2026-10-01T09:00:00+02:00' }];
};
const admis = (texte: string, o: OptionsReprise = {}): string[] => {
  const entree = entreeReprise(texte, o);
  return admissibles(entree, router(entree).diagnostic.reprise, new Set(), true).map((f) => f.code);
};

// Décision complète : routeur puis moteur, le faux client de Claude rend `code` (ou passer_equipe) avec une citation du message.
async function decider(texte: string, code: string, o: OptionsReprise = {}, p: Partial<ParametresDecision> = {}) {
  const entree = entreeReprise(texte, o);
  const sortie = router(entree);
  const appels: unknown[] = [];
  const comptes: string[] = [];
  const client = {
    messages: {
      async create(x: unknown) {
        appels.push(x);
        return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ modele: code, citations: [texte.slice(9, 60)], confiance: 'haute' }) }], usage: { input_tokens: 1, output_tokens: 1 } };
      },
    },
  };
  const d = await deciderMoteur({
    sortie, entree, message: { objet: entree.objet, texte }, valides: new Set(), ombre: true, envoi: false, budget: budgetMoteurNeuf(),
    choisir: (m, liste) => choisirModele(client as never, m, liste, { maxAttempts: 1, sleep: async () => {} }), compter: (k) => { comptes.push(k); }, ...p,
  });
  return { sortie, d, appels, comptes };
}

describe('questions produit : lexique des sujets', () => {
  it('chaque sujet est lu sur sa question, et seulement elle ; une question sans sujet n\'en lit aucun', () => {
    const sujets = (t: string): string[] => motsDeReprise(t).filter((m) => m.startsWith('sujet_') || m === 'formation');
    assert.deepEqual(sujets(POSE), ['sujet_temps_pose']);
    assert.deepEqual(sujets('Combien de temps faut-il laisser poser la teinture ?'), ['sujet_temps_pose']);
    assert.deepEqual(sujets('Quel est le temps de pose du lash lift ?'), ['sujet_temps_pose']);
    assert.deepEqual(sujets(GAMME), ['sujet_gamme']);
    assert.deepEqual(sujets('Quel est le protocole du rehaussement Pure K ?'), ['sujet_protocole']);
    assert.deepEqual(sujets('Mon rehaussement n\'a pas tenu, le résultat est décevant.'), ['sujet_echec']);
    assert.deepEqual(sujets('Quelle est la composition de la colle, est-elle vegan ?'), ['sujet_composition']);
    assert.deepEqual(sujets('Ces pads sont-ils compatibles avec une autre marque ?'), ['sujet_compatibilite']);
    assert.deepEqual(sujets('Combien de temps se conserve un sachet ouvert ?'), ['sujet_conservation']);
    assert.deepEqual(sujets('Le kit est en rupture, quand sera-t-il de retour en stock ?'), ['sujet_disponibilite']);
    assert.deepEqual(sujets('Proposez-vous une formation au brow lift ?'), ['formation']);
    assert.deepEqual(sujets(HORS_LISTE), []);
    // Délai de livraison : « combien de temps » seul n'est pas un temps de pose.
    assert.deepEqual(sujets('Combien de temps pour recevoir ma commande ?'), []);
    assert.equal(sujetProduitEcrit(POSE), true);
    assert.equal(sujetProduitEcrit(HORS_LISTE), false);
  });
});

describe('questions produit : question libre (reprise), T15 repli seulement', () => {
  it('temps de pose : T121 admissible, T15 non ; gamme : T123, T15 non ; hors liste : T15 seule de la famille', () => {
    const pose = admis(POSE);
    assert.ok(pose.includes('T121') && !pose.includes('T15'), pose.join());
    assert.deepEqual(pose.filter((c) => (CODES as readonly string[]).includes(c)), ['T121']);
    const gamme = admis(GAMME);
    assert.ok(gamme.includes('T123') && !gamme.includes('T15'), gamme.join());
    assert.deepEqual(gamme.filter((c) => (CODES as readonly string[]).includes(c)), ['T123']);
    const hors = admis(HORS_LISTE);
    assert.ok(hors.includes('T15'), hors.join());
    assert.deepEqual(hors.filter((c) => (CODES as readonly string[]).includes(c)), []);
  });
  it('une cliente qui a déjà commandé garde la fiche (question sur un produit reçu) ; un n° écrit la retire', () => {
    assert.ok(admis(POSE, { entree: cliente }).includes('T121'));
    assert.ok(!admis('Bonjour, pour ma commande #15432, combien de temps de pose pour le brow lift ?', { a: { numero: '#15432' }, b: { numero: '#15432' } }).includes('T121'));
  });
  it('santé : une allergie écrite ne laisse aucune fiche de la famille (l\'équipe)', () => {
    const t = 'Bonjour, je suis allergique, quelle est la composition de la teinture ?';
    assert.deepEqual(admis(t).filter((c) => (CODES as readonly string[]).includes(c) || c === 'T15'), []);
  });
  it('le moteur choisit T121 en ombre : moteur_choix, motif propre, flux question_produit, route du jour exception (non validé)', async () => {
    const { d } = await decider(POSE, 'T121');
    assert.deepEqual([d.route, d.codeMessage, d.motif, d.diagnostic.etape, d.routeAujourdhui], ['modele_brow_x', 'T121', 'question_produit_temps_de_pose', 'moteur_choix', 'exception']);
  });
});

describe('questions produit : formulaire « Question sur un produit », T15 de la table et repli', () => {
  it('moteur coupé : T15 à l\'identique, aucun fait joint (parité)', () => {
    const coupe = router(entreeReprise(POSE, { moteur: false, entree: formulaire }));
    assert.deepEqual([coupe.codeMessage, coupe.motif], ['T15', 'question_produit_attente']);
    assert.equal(coupe.diagnostic.repriseQuestionProduit, undefined);
  });
  it('moteur ouvert, sujet lu : T15 avec les faits joints ; sans sujet : aucun fait', () => {
    const s = router(entreeReprise(POSE, { entree: formulaire }));
    assert.deepEqual([s.codeMessage, s.motif, s.diagnostic.repriseQuestionProduit?.motsLus?.includes('sujet_temps_pose')], ['T15', 'question_produit_attente', true]);
    assert.equal(router(entreeReprise(HORS_LISTE, { entree: formulaire })).diagnostic.repriseQuestionProduit, undefined);
  });
  it('temps de pose : le moteur choisit T121 à la place de T15 (la liste montrée à l\'IA n\'a pas T15)', async () => {
    const { d, appels } = await decider(POSE, 'T121', { entree: formulaire });
    assert.deepEqual([d.codeMessage, d.motif, d.diagnostic.etape, d.variante], ['T121', 'question_produit_temps_de_pose', 'moteur_choix', 'moteur']);
    assert.equal(appels.length, 1);
    const liste = JSON.stringify(appels[0]);
    assert.ok(liste.includes('T121') && !liste.includes('- T15 '), 'T15 hors de la liste');
  });
  it('gamme pour débuter : le moteur choisit T123 à la place de T15', async () => {
    const { d } = await decider(GAMME, 'T123', { entree: formulaire });
    assert.deepEqual([d.codeMessage, d.motif, d.diagnostic.etape], ['T123', 'question_produit_choix_gamme', 'moteur_choix']);
  });
  it('hors liste : aucun appel, T15 inchangée ; une IA qui répondrait T121 n\'est même pas interrogée', async () => {
    const { sortie, d, appels } = await decider(HORS_LISTE, 'T121', { entree: formulaire });
    assert.equal(appels.length, 0);
    assert.deepEqual(d, sortie);
    assert.deepEqual([d.codeMessage, d.motif], ['T15', 'question_produit_attente']);
  });
  // T15 et T127 hors de l'énumération : sortie hors schéma, une relance de forme, puis refus (moteur_passe).
  it('refus de l\'IA (passer_equipe, T15 ou T127 hors liste) : T15 du routeur rendue inchangée, comptée moteur_repli_t15_moteur_passe', async () => {
    for (const code of ['passer_equipe', 'T15', 'T127']) {
      const { sortie, d, comptes, appels } = await decider(POSE, code, { entree: formulaire });
      assert.ok(appels.length >= 1, code);
      assert.deepEqual(d, sortie, code);
      assert.equal(d.codeMessage, 'T15', code);
      assert.ok(comptes.includes('moteur_repli_t15_moteur_passe'), `${code} : ${comptes.join()}`);
    }
  });
  it('hors ombre : un code non validé n\'est pas admissible (T15 gardée, aucun appel) ; validé, il prend la place de T15 avec la route du jour ouverte', async () => {
    const non = await decider(POSE, 'T121', { entree: formulaire }, { ombre: false });
    assert.equal(non.appels.length, 0);
    assert.deepEqual(non.d, non.sortie);
    const oui = await decider(POSE, 'T121', { entree: formulaire }, { ombre: false, valides: new Set(['T121']) });
    assert.deepEqual([oui.d.codeMessage, oui.d.routeAujourdhui], ['T121', 'modele_brow_x']);
    // Choix qui ne partirait pas aujourd'hui (modèle appris, jamais une route du jour) hors ombre : la T15 qui partirait reste.
    const appris = { ...CATALOGUE.find((f) => f.code === 'T121')!, code: 'A7' as never };
    const ferme = await decider(POSE, 'A7', { entree: formulaire }, { ombre: false, valides: new Set(['A7']), appris: [appris] });
    assert.equal(ferme.appels.length, 1);
    assert.deepEqual(ferme.d, ferme.sortie);
    assert.ok(ferme.comptes.includes('moteur_repli_t15_moteur_route_du_jour_fermee'), ferme.comptes.join());
  });
});

describe('questions produit : textes', () => {
  const md = (c: string): string => readFileSync(new URL(fichierDuModele(c as never), DOSSIER_MODELES), 'utf8');
  it('chaque texte est valide, porte au moins un marqueur précis et du fond (au moins deux phrases hors marqueurs) ; rangé dans question_produit', () => {
    for (const c of CODES) {
      assert.equal(validerModele(c, md(c)), md(c), c);
      const corps = rendreNouveauDe(c as CodeNouveau, md(c), { prenom: 'Camille' }).corps;
      assert.ok(marqueursAPersonnaliser(corps).length >= 1 && porteUnMarqueur(corps), c);
      const fond = corps.replace(/\[à personnaliser : [^\]]+\]/g, '').split(/(?<=[.!?])\s+/).filter((ph) => ph.length > 40);
      assert.ok(fond.length >= 2, `${c} : ${fond.length}`);
      assert.equal(FLUX_DU_CODE[c], 'question_produit', c);
    }
  });
  it('matière réelle de l\'équipe : vidéo Pure K, temps du Brow Lift, causes d\'échec, Pure K et kit découverte, académie ; aucune date de retour en stock', () => {
    const corps = (c: string): string => rendreNouveauDe(c as CodeNouveau, md(c), { prenom: 'Camille' }).corps;
    assert.match(corps('T120'), /https:\/\/youtu\.be\/v2m0xmS-Trg/);
    assert.match(corps('T121'), /étape 1, 6 à 8 minutes ; étape 2, 3 à 4 minutes/);
    assert.match(corps('T121'), /\[à personnaliser : temps de pose du produit concerné\]/);
    assert.match(corps('T122'), /balm ou de colle/);
    assert.match(corps('T122'), /ratio 1:1/);
    assert.match(corps('T123'), /Pure K/);
    assert.match(corps('T123'), /kit découverte/);
    assert.match(corps('T123'), /ne contient pas les pads/);
    assert.match(corps('T126'), /deux semaines au plus/);
    assert.match(corps('T128'), /https:\/\/browrenaissanceacademy\.com\/fr/);
    assert.match(corps('T128'), /Thinkific/);
    assert.doesNotMatch(corps('T127'), /\d/);
    assert.doesNotMatch(corps('T123'), /\?/, 'aucune question fermée ni menu');
  });
});

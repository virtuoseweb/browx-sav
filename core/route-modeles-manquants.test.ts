// MODELES-MANQUANTS-1202 (2026-12-02, décisions 28 à 30 de Simon) : T180 (annulation trop tardive), T181 (colis non retiré revenu), T182 (n° d'une autre
// enseigne), en ombre seule. Chemin réel : scénarios de fixtures/routage (r242 à r244) -> entrée typée (scripts/valider-flux.ts) -> router().
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { router } from './route.ts';
import type { Entree, Sortie, SortieClassifieur } from './route/types.ts';
import { referenceEtrangere } from './route/numero.ts';
import { construireEntree } from '../scripts/valider-flux.ts';

type Annotation = { id: string; A: Record<string, unknown>; B: Record<string, unknown> };
const R = new URL('../fixtures/routage/', import.meta.url);
const scenarios = JSON.parse(readFileSync(new URL('scenarios.json', R), 'utf8')) as { id: string; message: string }[];
const annotations = JSON.parse(readFileSync(new URL('classifications.json', R), 'utf8')) as Annotation[];
const vers = (x: Record<string, unknown>): SortieClassifieur => ({
  intention: x.intention, sousType: x.sous_type, numero: x.numero, langue: x.langue, mixed: x.mixed, precisionRequise: x.precision_requise,
  instructionDetectee: x.instruction_detectee, signaux: x.signaux, articlesCites: x.articles_cites, passages: x.passages, raisonSociale: x.raison_sociale ?? null,
} as SortieClassifieur);
function entree(id: string): Entree {
  const s = scenarios.find((x) => x.id === id)!;
  const a = annotations.find((x) => x.id === id)!;
  return construireEntree(s as never, vers(a.A), vers(a.B));
}
function jouer(id: string, f: (e: Entree) => void = () => {}): Sortie {
  const e = entree(id);
  f(e);
  return router(e);
}
const cle = (s: Sortie): string => `${s.route}/${s.routeAujourdhui}/${s.codeMessage ?? '-'}/${s.motif}`;
// Texte remplacé : les passages cités par A et B suivent (sinon preuve_invalide, sortie sans rapport avec la garde éprouvée).
const texte = (e: Entree, t: string): void => {
  e.messages = e.messages.map((m) => ({ ...m, texte: t }));
  e.A = { ...e.A!, passages: [t] };
  e.B = { ...e.B!, passages: [t] };
};

describe('T182 (décision 30) : n° d\'une autre enseigne', () => {
  it('r244 : référence AB-482913, aucune commande : T182 en ombre seule', () => {
    assert.equal(cle(jouer('r244')), 'modele_brow_x/exception/T182/erreur_enseigne');
  });
  it('gardes fermées : chacune rend la sortie d\'avant, jamais T182', () => {
    const msg = scenarios.find((x) => x.id === 'r244')!.message;
    const cas: [string, (e: Entree) => void][] = [
      ['mot brow', (e) => texte(e, `${msg} Je l'ai commandée sur Brow.X.`)],
      ['autre commande de l\'expéditrice', (e) => { e.autresCommandes = [{ numero: '#20001', creeeIlYaJours: 5, etat: 90 } as never]; }],
      ['historique non lu', (e) => { e.historiqueLu = false; }],
      ['n° connu en base', (e) => { e.numerosConnusBase = ['#20001']; }],
      ['référence de 10 chiffres', (e) => texte(e, 'Bonjour, je n\'ai toujours pas reçu ma commande n° 0612345678, où en est-elle ? Merci')],
      ['n° Brow.X écrit', (e) => texte(e, `${msg} Ou peut-être la commande #20099.`)],
      ['conversation en cours', (e) => { e.fil = { ...e.fil, messagesSortants: 1 }; }],
      ['expéditeur non authentifié', (e) => { e.expediteur = { ...e.expediteur, authentifie: false }; }],
      ['Reply-To différent', (e) => { e.expediteur = { ...e.expediteur, replyToDifferent: true }; }],
      ['sans ancre de commande', (e) => texte(e, 'Bonjour, mon colis AB-482913 n\'est pas arrivé, où en est-il ? Merci')],
      ['aucune référence', (e) => texte(e, 'Bonjour, je n\'ai toujours pas reçu ma commande, pouvez-vous me dire où elle en est ? Merci')],
    ];
    for (const [nom, f] of cas) assert.notEqual(jouer('r244', f).codeMessage, 'T182', nom);
  });
  it('referenceEtrangere : forme fermée après une ancre de commande', () => {
    for (const t of ['ma commande n° AB-482913', 'order #1234', 'commande 1234567', 'Commande : FR20241177', 'numéro de commande CMD-88213'])
      assert.equal(referenceEtrangere(t), true, t);
    for (const t of ['ma commande #20097', 'commande AB1234567833', 'commande de 200 €', 'numéro de suivi 12345678', 'commande 0612345678', 'commande #12', 'commande 3 produits', 'je veux commander 2 flacons'])
      assert.equal(referenceEtrangere(t), false, t);
  });
});

describe('T181 (décision 29) : colis non retiré revenu', () => {
  it('r243 : retour Futurlog annoncé, non-retrait écrit : T181 en ombre seule, accusé d\'aucun signal', () => {
    const s = jouer('r243');
    assert.equal(cle(s), 'modele_brow_x/exception/T181/colis_non_retire_revenu');
    assert.ok(s.diagnostic.concordance?.includes('signal_evenement_non_retire_est_la_demande'));
  });
  it('sans retour lu, déjà remboursée, suite de conversation, demande d\'argent : la sortie d\'avant (signal du transporteur ou autre), jamais T181', () => {
    const cas: [string, (e: Entree) => void][] = [
      ['retour non lu', (e) => { delete e.commandes['#20143']!.colisRetourne; }],
      ['retour non lu, aucun signal des modèles', (e) => { delete e.commandes['#20143']!.colisRetourne; e.A = { ...e.A!, signaux: [] }; e.B = { ...e.B!, signaux: [] }; }],
      ['aucun retour', (e) => { e.commandes['#20143']!.colisRetourne = null; }],
      ['remboursée', (e) => { e.commandes['#20143']!.remboursement = true; }],
      ['retour Shopify', (e) => { e.commandes['#20143']!.retourExistant = true; }],
      ['conversation en cours', (e) => { e.fil = { ...e.fil, messagesSortants: 1 }; }],
      ['remboursement demandé', (e) => texte(e, `${e.messages[0]!.texte} Je veux être remboursée.`)],
    ];
    for (const [nom, f] of cas) assert.notEqual(jouer('r243', f).codeMessage, 'T181', nom);
    const avant = jouer('r243', (e) => { delete e.commandes['#20143']!.colisRetourne; });
    assert.deepEqual([avant.route, avant.motif], ['exception', 'intention_point_relais_sans_flux'], 'avant le lot : l\'équipe');
  });
  it('signal levé pour T181 seul : une garde propre à T181 manque (article remboursé), la table ne répond pas T12 : l\'exception du signal', () => {
    const s = jouer('r243', (e) => {
      e.A = { ...e.A!, intention: 'suivi_colis' };
      e.B = { ...e.B!, intention: 'suivi_colis' };
      e.commandes['#20143']!.articleRembourse = true;
      e.commandes['#20143']!.colisSuivi = [{ numeroSuivi: 'AB1234567843', url: 'https://colisprive.com/moncolis/pages/detailColis.aspx?numColis=AB1234567843' }];
    });
    assert.deepEqual([s.route, s.codeMessage, s.motif], ['exception', null, 'signal_evenement_transporteur']);
  });
  it('identité refusée après la levée du signal : l\'exception du signal, jamais une autre réponse de la table', () => {
    const s = jouer('r243', (e) => { e.commandes['#20143']!.emailIdentique = false; e.expediteur = { ...e.expediteur, authentifie: false }; });
    assert.equal(s.route, 'exception');
    assert.notEqual(s.codeMessage, 'T181');
  });
});

describe('T180 (décision 28) : annulation trop tardive', () => {
  it('r242 : commande en route, mouvement récent : T180 en ombre seule (retour demandé, remboursement à réception)', () => {
    assert.equal(cle(jouer('r242')), 'modele_brow_x/exception/T180/annulation_trop_tard_retour');
  });
  it('une modification garde T13 ; une demande de remboursement écrite : l\'équipe', () => {
    const modif = jouer('r242', (e) => {
      texte(e, 'Bonjour, pouvez-vous ajouter un flacon de colle à ma commande #20142 ?');
      e.A = { ...e.A!, intention: 'modification', passages: ['ajouter un flacon de colle'] };
      e.B = { ...e.B!, intention: 'modification', passages: ['ajouter un flacon de colle'] };
    });
    assert.equal(modif.codeMessage, 'T13');
    assert.equal(jouer('r242', (e) => texte(e, 'Bonjour, merci d\'annuler ma commande #20142 et de me rembourser.')).route, 'exception');
  });
});

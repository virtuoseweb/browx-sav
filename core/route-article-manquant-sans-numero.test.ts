// ARTICLE-MANQUANT-SANS-NUMERO-1202 (2026-12-02, décision 47 de Simon : « Oui, un message ») : article manquant lu par A et B sans aucun n° de commande : UN message T183 (le n°, les
// pièces, les deux attestations) à la place de T9 `numero_commande` puis T4, en ombre seule. Chemin réel : scénarios de fixtures/routage (r211, r255 à r257) -> entrée typée
// (scripts/valider-flux.ts) -> router() ; rendu du modèle par core/modeles.ts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { router } from './route.ts';
import type { Entree, Sortie, SortieClassifieur } from './route/types.ts';
import { MODELES_OMBRE_SEULE } from './route/types.ts';
import { construireEntree } from '../scripts/valider-flux.ts';
import { lirePiece, rendreMessage } from './modeles.ts';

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
const declarerNumero = (e: Entree): void => {
  for (const k of ['A', 'B'] as const) e[k] = { ...e[k]!, precisionRequise: { manque: 'numero_commande' } } as never;
};
const texte = (e: Entree, t: string): void => {
  e.messages = e.messages.map((m) => ({ ...m, texte: t }));
  e.A = { ...e.A!, passages: [t] };
  e.B = { ...e.B!, passages: [t] };
};

describe('T183 (décision 47) : article manquant sans numéro, un seul message', () => {
  it('r211 et r255 : T183 à la place de T9, route du jour l\'exception, aucune variante', () => {
    for (const id of ['r211', 'r255']) {
      const s = jouer(id);
      assert.equal(cle(s), 'modele_brow_x/exception/T183/article_manquant_sans_numero', id);
      assert.equal(s.modele, 'client-article-manquant-sans-numero');
      assert.equal(s.variante, null);
      assert.deepEqual(s.actions, []);
    }
  });
  it('T183 est en ombre seule : aucun réglage ne l\'ouvre', () => {
    assert.ok(MODELES_OMBRE_SEULE.includes('T183'));
    const s = jouer('r211', (e) => { e.contexte = { ...e.contexte, brouillonsOuverts: ['T183'] } as never; });
    assert.equal(s.routeAujourdhui, 'exception');
  });
  it('r256 (n° écrit) : T4 comme avant, jamais T183', () => {
    const s = jouer('r256');
    assert.deepEqual([s.route, s.codeMessage, s.motif], ['flux_3', 'T4', 'erreur_preparation_justificatifs']);
  });
  it('r257 (A et B en désaccord) : l\'équipe, ni T183 ni T9', () => {
    const s = jouer('r257');
    assert.equal(s.route, 'exception');
    assert.equal(s.codeMessage, null);
    assert.equal(s.motif, 'divergence_livre_non_recu');
    assert.notEqual(s.motif, 't9_precision');
  });
  it('défaut sans n° (r212) : T9 numero_commande inchangé, jamais T183', () => {
    const s = jouer('r212');
    assert.deepEqual([s.codeMessage, s.variante], ['T9', 'numero_commande']);
  });
  it('un seul classifieur lit un article manquant (l\'autre sans sous-type d\'article manquant) : jamais T183', () => {
    for (const k of ['A', 'B'] as const) {
      const s = jouer('r211', (e) => { e[k] = { ...e[k]!, sousType: null }; });
      assert.notEqual(s.codeMessage, 'T183', k);
    }
  });

  // Garde « aucun numéro » : chaque cas rend la route d'avant (exception ou T4), jamais T183 ; A et B déclarent le manque du n° pour atteindre la demande de précision.
  it('garde aucun numéro : n° écrit, n° connu en base, n° non ancré : jamais T183', () => {
    const ecrit = jouer('r256', declarerNumero);
    assert.deepEqual([ecrit.route, ecrit.codeMessage, ecrit.motif], ['exception', null, 'precision_numero_deja_donne']);
    const base = jouer('r211', (e) => { declarerNumero(e); e.numerosConnusBase = ['#20043']; });
    assert.deepEqual([base.route, base.codeMessage, base.motif], ['exception', null, 'precision_numero_deja_donne']);
    const nonAncre = jouer('r211', (e) => {
      declarerNumero(e);
      texte(e, 'Bonjour, il manque un produit dans le colis que j\'ai reçu, voici 20043. Merci');
    });
    assert.deepEqual([nonAncre.route, nonAncre.codeMessage], ['exception', null]);
    // Sans déclaration du manque, n° connu en base : retenu, la route d'avant.
    const baseSeule = jouer('r211', (e) => { e.numerosConnusBase = ['#20043']; });
    assert.notEqual(baseSeule.codeMessage, 'T183');
  });

  // Gardes de T9 conservées : T183 ne les contourne pas.
  it('gardes de T9 : santé, argent, non authentifié, Reply-To, deuxième message, T9 déjà envoyée : jamais T183', () => {
    const cas: [string, (e: Entree) => void][] = [
      ['santé', (e) => texte(e, `${e.messages[0]!.texte} J'ai fait une réaction allergique.`)],
      ['argent', (e) => texte(e, `${e.messages[0]!.texte} Je veux être remboursée.`)],
      ['non authentifié', (e) => { e.expediteur.authentifie = false; }],
      ['Reply-To différent', (e) => { e.expediteur.replyToDifferent = true; }],
      ['déjà un envoi', (e) => { e.fil = { ...e.fil, messagesSortants: 1 }; }],
      ['T9 déjà envoyée', (e) => { e.fil = { ...e.fil, modeleDejaEnvoye: 'T9' } as never; }],
      ['mot hors vocabulaire', (e) => texte(e, `${e.messages[0]!.texte} Mon avocat me conseille d'écrire.`)],
    ];
    for (const [nom, f] of cas) {
      const s = jouer('r211', f);
      assert.equal(s.route, 'exception', nom);
      assert.notEqual(s.codeMessage, 'T183', nom);
    }
  });
});

describe('T183 : rendu du modèle', () => {
  it('un seul message : demande le n° et joint la seule attestation de non-détention (PRODUIT-MANQUANT-1228), objet de réponse, aucun n° en objet', () => {
    const r = rendreMessage('T183', { prenom: 'Camille' });
    assert.deepEqual(r.pieces.map((p) => p.nom), ['attestation-non-detention-produits.pdf']);
    for (const p of r.pieces) assert.ok(lirePiece(p).length > 100, p.nom);
    assert.match(r.corps, /^Bonjour Camille,/);
    assert.match(r.corps, /Le numéro de votre commande/);
    assert.match(r.corps, /l’attestation sur l’honneur de non-détention du produit/);
    assert.ok(r.corps.endsWith('Professionnel ✨'));
    assert.ok(r.objet === null || !/n°|numero_commande/.test(r.objet), String(r.objet));
    assert.doesNotMatch(r.corps, /\{[a-z_]+\}/);
  });
});

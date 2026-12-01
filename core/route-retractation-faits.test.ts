// Rétractation / annulation : les faits de la commande tranchent, pas la lecture variable du classifieur (mandat de Simon du 2026-12-01, docs/decisions-delegation.md,
// à valider ; même principe que suivi_colis / livre_non_recu, route-flux4-gardes.test.ts). Colis livré (tous à 90) : rétractation, flux 2 avec tous ses vetos ;
// commande pas encore expédiée (1, 25, 30) : annulation, route d'avant ; en route (40, 55, 60, 70) ou commande non lue : la lecture d'avant, rien ne change.
// Chemin réel : fixtures r183 et r184 -> entrée typée -> router().
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { lectureDesFaitsRetractation, router } from './route.ts';
import type { CommandeLue, Entree } from './route.ts';
import { construireEntree, versClassifieur } from '../scripts/valider-flux.ts';
import type { Annotation, Scenario } from '../scripts/valider-flux.ts';

const lire = <T>(nom: string): T => JSON.parse(readFileSync(new URL(`../fixtures/routage/${nom}`, import.meta.url), 'utf8')) as T;
const scenarios = lire<Scenario[]>('scenarios.json');
const annotations = lire<Annotation[]>('classifications.json');

interface Reglage {
  a?: string;
  b?: string;
  etat?: number;
  texte?: string;
  commande?: Partial<CommandeLue>;
  modifier?: (e: Entree) => void;
  sousTypeA?: string | null;
  sousTypeB?: string | null;
}
function sortie(id: 'r183' | 'r184', r: Reglage = {}) {
  const sc = scenarios.find((s) => s.id === id)!;
  const an = annotations.find((x) => x.id === id)!;
  const texte = r.texte ?? sc.message;
  const a = { ...an.A, intention: r.a ?? an.A.intention, ...(r.texte ? { passages: [r.texte] } : {}), ...(r.sousTypeA !== undefined ? { sous_type: r.sousTypeA } : {}) };
  const b = { ...an.B, intention: r.b ?? an.B.intention, ...(r.texte ? { passages: [r.texte] } : {}), ...(r.sousTypeB !== undefined ? { sous_type: r.sousTypeB } : {}) };
  const e = construireEntree({ ...sc, message: texte }, versClassifieur(id, a), versClassifieur(id, b));
  e.messages = [{ ...e.messages[0]!, texte }];
  for (const c of Object.values(e.commandes)) {
    if (r.etat !== undefined) { c.etat = r.etat; c.etatsColis = [r.etat]; }
    Object.assign(c, r.commande ?? {});
  }
  r.modifier?.(e);
  return router(e);
}
const trace = (s: ReturnType<typeof router>): string[] => (s.diagnostic.concordance as string[] | undefined) ?? [];
const RET = 'retractation_par_les_faits';
const ANN = 'annulation_par_les_faits';

describe('lectureDesFaitsRetractation : la table des faits', () => {
  const c = (etat: number, colis: number[], relu = true) => ({ etat, etatsColis: colis, etatRelu: relu }) as CommandeLue;
  it('livrée : rétractation ; pas expédiée : annulation ; en route, annulée, non lue ou colis mêlés : aucun fait', () => {
    assert.equal(lectureDesFaitsRetractation(c(90, [90])), 'retractation');
    assert.equal(lectureDesFaitsRetractation(c(90, [90, 90])), 'retractation');
    for (const [e, k] of [[1, []], [25, [25]], [30, [30]], [1, [1, 25]]] as const) assert.equal(lectureDesFaitsRetractation(c(e, [...k])), 'annulation', `${e}`);
    for (const [e, k] of [[40, [40]], [55, [55]], [60, [60]], [70, [70]], [6, [6]], [30, [30, 90]], [90, []], [90, [90, 70]]] as const) {
      assert.equal(lectureDesFaitsRetractation(c(e, [...k])), null, `${e} ${k}`);
    }
    assert.equal(lectureDesFaitsRetractation(c(90, [90], false)), null);
    assert.equal(lectureDesFaitsRetractation(undefined), null);
  });
});

describe('rétractation / annulation : divergence A ≠ B départagée par les faits', () => {
  it('r183 (A rétractation, B annulation, colis livré) : flux 2, T3, dans les deux sens', () => {
    for (const [a, b] of [['retractation', 'annulation'], ['annulation', 'retractation']]) {
      const s = sortie('r183', { a, b });
      assert.deepEqual([s.route, s.codeMessage, s.motif], ['flux_2', 'T3', 'retractation_retour'], `${a}/${b}`);
      assert.deepEqual(trace(s), [RET], `${a}/${b}`);
    }
  });
  it('r184 (A annulation, B rétractation, commande à 25) : route d\'annulation d\'avant, urgente, aucun envoi, dans les deux sens', () => {
    for (const [a, b] of [['annulation', 'retractation'], ['retractation', 'annulation']]) {
      const s = sortie('r184', { a, b });
      assert.deepEqual([s.route, s.codeMessage, s.motif, s.urgente], ['exception', null, 'intention_annulation_sans_flux', true], `${a}/${b}`);
      assert.deepEqual(trace(s), [ANN], `${a}/${b}`);
      assert.deepEqual(s.actions, []);
    }
  });
  it('commande non lue ou n° absent : la divergence d\'avant, aucune trace', () => {
    for (const [id, r] of [
      ['r183', { commande: { etatRelu: false } }],
      ['r184', { commande: { etatRelu: false } }],
      ['r183', { modifier: (e: Entree) => { e.commandes = {}; } }],
    ] as const) {
      const s = sortie(id, r);
      assert.deepEqual(trace(s), [], id);
      assert.notEqual(s.route, 'flux_2', id);
      assert.notEqual(s.motif, 'retractation_retour', id);
    }
  });
  it('en route (40, 55, 60, 70) : aucun fait ne tranche, la divergence d\'avant', () => {
    for (const etat of [40, 55, 60, 70]) {
      const s = sortie('r183', { etat });
      assert.deepEqual(trace(s), [], `${etat}`);
      assert.notEqual(s.route, 'flux_2', `${etat}`);
    }
  });
  it('gardes du principe : fil en attente, T9 déjà envoyée, sous-types lus différents : la divergence d\'avant', () => {
    const cas: [string, Reglage][] = [
      ['fil en attente', { modifier: (e) => { e.fil.etat = 'EN_ATTENTE_PRECISION'; } }],
      ['T9 envoyée', { modifier: (e) => { e.fil.modeleDejaEnvoye = 'T9'; } }],
      ['sous-types différents', { sousTypeA: 'portail_en_echec' }],
    ];
    for (const [nom, r] of cas) {
      const s = sortie('r183', r);
      assert.ok(!trace(s).includes(RET) && !trace(s).includes(ANN), nom);
      assert.notEqual(s.motif, 'retractation_retour', nom);
    }
  });
  it('non-réception ou argent demandé : jamais une rétractation par les faits, la divergence d\'avant', () => {
    for (const texte of [
      "Bonjour, je n'ai jamais reçu le produit que j'ai commandé, commande #20041.",
      'Bonjour, je souhaite être remboursée des frais de livraison de ma commande #20041.',
    ]) {
      const s = sortie('r183', { texte });
      assert.ok(!trace(s).includes(RET), texte);
      assert.notEqual(s.route, 'flux_2', texte);
    }
  });
  it('catégorie du formulaire qui n\'admet pas la lecture des faits : la divergence d\'avant', () => {
    const s = sortie('r183', { modifier: (e) => { e.categorie = 'Livraison / Suivi de colis'; } });
    assert.ok(!trace(s).includes(RET));
    assert.notEqual(s.route, 'flux_2');
  });
});

describe('rétractation / annulation : lecture commune contraire aux faits', () => {
  it('A = B annulation sur un colis livré : rétractation, flux 2', () => {
    const s = sortie('r183', { a: 'annulation', b: 'annulation' });
    assert.deepEqual([s.route, s.codeMessage], ['flux_2', 'T3']);
    assert.deepEqual(trace(s), [RET]);
  });
  it('A = B rétractation sur une commande pas encore expédiée (1, 25, 30) : annulation, route d\'avant', () => {
    for (const etat of [1, 25, 30]) {
      const s = sortie('r184', { a: 'retractation', b: 'retractation', etat });
      assert.equal(s.route, 'exception', `${etat}`);
      assert.equal(s.motif, 'intention_annulation_sans_flux', `${etat}`);
      assert.deepEqual(trace(s), [ANN], `${etat}`);
    }
  });
  it('A = B annulation sur un colis livré avec non-réception ou argent demandé : annulation d\'avant, aucune trace', () => {
    for (const texte of [
      "Bonjour, je n'ai jamais reçu le produit que j'ai commandé, commande #20041, je voudrais annuler.",
      'Bonjour, je souhaite annuler et être remboursée, commande #20041.',
    ]) {
      const s = sortie('r183', { a: 'annulation', b: 'annulation', texte });
      assert.deepEqual(trace(s), [], texte);
      assert.notEqual(s.route, 'flux_2', texte);
    }
  });
  it('A = B annulation ou rétractation en route (40, 55, 60) ou sans commande lue : rien ne change', () => {
    for (const intention of ['annulation', 'retractation']) {
      for (const etat of [40, 55, 60, 70]) assert.deepEqual(trace(sortie('r183', { a: intention, b: intention, etat })), [], `${intention} ${etat}`);
      assert.deepEqual(trace(sortie('r183', { a: intention, b: intention, commande: { etatRelu: false } })), [], `${intention} non lue`);
    }
  });
  it('A = B annulation sur un colis livré : fil en attente, T9 déjà envoyée, catégorie qui n\'admet pas la rétractation : aucune trace, jamais le flux 2', () => {
    const cas: [string, Reglage][] = [
      ['fil en attente', { modifier: (e) => { e.fil.etat = 'EN_ATTENTE_PRECISION'; } }],
      ['T9 envoyée', { modifier: (e) => { e.fil.modeleDejaEnvoye = 'T9'; } }],
      ['catégorie', { modifier: (e) => { e.categorie = 'Livraison / Suivi de colis'; } }],
      ['sous-type lu', { sousTypeA: 'portail_en_echec' }],
    ];
    for (const [nom, r] of cas) {
      const s = sortie('r183', { a: 'annulation', b: 'annulation', ...r });
      assert.ok(!trace(s).includes(RET), nom);
      assert.notEqual(s.route, 'flux_2', nom);
    }
  });
  it('A = B rétractation sur une commande pas encore expédiée : fil en attente, T9 déjà envoyée, catégorie qui n\'admet pas l\'annulation : aucune trace', () => {
    const cas: [string, Reglage][] = [
      ['fil en attente', { modifier: (e) => { e.fil.etat = 'EN_ATTENTE_PRECISION'; } }],
      ['T9 envoyée', { modifier: (e) => { e.fil.modeleDejaEnvoye = 'T9'; } }],
      ['catégorie', { modifier: (e) => { e.categorie = 'Partenariat / Collaboration'; } }],
    ];
    for (const [nom, r] of cas) assert.ok(!trace(sortie('r184', { a: 'retractation', b: 'retractation', ...r })).includes(ANN), nom);
  });
  it('A = B rétractation avec un sous-type lu (portail en échec) sur une commande pas encore expédiée : la route d\'avant, aucune trace', () => {
    const s = sortie('r184', { a: 'retractation', b: 'retractation', sousTypeA: 'portail_en_echec', sousTypeB: 'portail_en_echec' });
    assert.ok(!trace(s).includes(ANN));
  });
  it('les vetos et gardes du flux 2 restent entiers après la bascule : retour déjà existant, remboursement déjà fait', () => {
    for (const commande of [{ retourExistant: true }, { remboursement: true }] as Partial<CommandeLue>[]) {
      const s = sortie('r183', { commande });
      assert.deepEqual([s.route, s.motif], ['exception', 'retour_ou_remboursement_existant'], JSON.stringify(commande));
      assert.deepEqual(trace(s), [RET]);
    }
  });
});

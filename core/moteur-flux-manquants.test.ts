// Flux manquants (Simon, 2026-11-22, « construis tous les flux manquants ») : fiches nouvelles du catalogue du moteur, démarchage sans réponse,
// « dispute » et « chargeback » hors menace. Chemin réel : router() en reprise, admissibles() et deciderMoteur() avec l'appel commun des classifieurs
// sur un client doublé (aucun appel réseau). Données synthétiques seulement (n°, textes et noms inventés).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { admissibles, budgetMoteurNeuf, choisirModele, deciderMoteur } from './moteur.ts';
import type { ParametresDecision } from './moteur.ts';
import { entreeReprise, NUMERO } from './banc-reprise.ts';
import type { OptionsReprise } from './banc-reprise.ts';
import { router } from './route.ts';
import type { Entree, Sortie } from './route.ts';
import { lire } from './route/lexiques.ts';

const VIDEO = 'Brow.X Pro - Gamme fictive Step 1 & 2';
const VALEURS = {
  noms_reconnus_zone_livree: ['Belgique', 'België'], noms_reconnus_zone_principale: ['Espagne', 'España'], noms_reconnus_iles: ['Canaries'],
  gamme_video: [VIDEO],
};
const avecValeurs = (v: Record<string, string[]> = VALEURS) => (e: Entree): void => { e.contexte.valeursRenseignees = v; };
const repris = (texte: string, o: OptionsReprise = {}): { entree: Entree; sortie: Sortie } => {
  const entree = entreeReprise(texte, o);
  return { entree, sortie: router(entree) };
};
const codes = (texte: string, o: OptionsReprise = {}): string[] => {
  const { entree, sortie } = repris(texte, o);
  return admissibles(entree, sortie.diagnostic.reprise, new Set(), true).map((f) => f.code);
};
const n = { numero: '15432' };
// NEGO-1201 (2026-12-01) : le routeur répond lui-même à une demande commerciale reconnue (T160 à T165) ; pour éprouver les fiches du moteur sur ces
// textes, l'historique Shopify n'est pas lu (`historiqueLu` faux : échec fermé du bloc de négociation, que les fiches INFO de ces textes ne lisent pas).
const SANS_NEGOCIATION = (e: Entree): void => { e.historiqueLu = false; };
// Commande ancrée, voie 1 (même adresse), livrée en Suisse, ligne de la gamme vidéo.
const LIVREE_CH = { etat: 90, etatsColis: [90], expedieeIlYaJours: 6, livreeIlYaJours: 3, immobileJO: null, changementEtatDate: false, pays: 'CH', lignes: [VIDEO] };

async function decider(texte: string, code: string, o: { entree?: OptionsReprise; valides?: Set<string>; incomplets?: Set<string>; envoi?: boolean; ombre?: boolean } = {}) {
  const { entree, sortie } = repris(texte, o.entree);
  const client = {
    messages: {
      async create() {
        return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ modele: code, citations: [texte.slice(0, 60)], confiance: 'haute' }) }], usage: { input_tokens: 1, output_tokens: 1 } };
      },
    },
  };
  const p: ParametresDecision = {
    sortie, entree, message: { objet: entree.objet, texte }, valides: o.valides ?? new Set(), ombre: o.ombre ?? true, envoi: o.envoi ?? false, budget: budgetMoteurNeuf(),
    ...(o.incomplets ? { incomplets: o.incomplets } : {}),
    choisir: (m, liste) => choisirModele(client as never, m, liste, { maxAttempts: 1, sleep: async () => {} }),
    compter: () => {},
  };
  return deciderMoteur(p);
}

describe('flux manquants : fiches nouvelles admissibles sur leurs faits, et seulement sur eux', () => {
  it('T33 : pays renseigné écrit, sans commande ni douane ni express ; sans valeurs posées, jamais', () => {
    const t = 'Bonjour, livrez-vous en Belgique ? Merci.';
    assert.ok(codes(t, { entree: avecValeurs() }).includes('T33'));
    assert.ok(!codes(t).includes('T33'), 'valeurs non posées : faux');
    assert.ok(!codes('Bonjour, livrez-vous en Allemagne ? Merci.', { entree: avecValeurs() }).includes('T33'), 'pays non renseigné');
    assert.ok(!codes('Bonjour, livrez-vous en Belgique en express ? Merci.', { entree: avecValeurs() }).includes('T33'), 'express');
    assert.ok(!codes('Bonjour, y a-t-il des frais de douane pour la Belgique ?', { entree: avecValeurs() }).includes('T33'), 'douane');
    assert.ok(!codes(t, { entree: (e) => { avecValeurs()(e); e.historiqueLu = false; } }).includes('T33'), 'historique non lu');
    assert.ok(!codes(t, { entree: (e) => { avecValeurs()(e); e.fil.messagesSortants = 1; } }).includes('T33'), 'pas le premier message');
  });
  it('T76 : zone principale ou îles renseignées écrites', () => {
    assert.ok(codes('Bonjour, livrez-vous aux Canaries ?', { entree: avecValeurs() }).includes('T76'));
    assert.ok(codes('Bonjour, livrez-vous en Espagne ?', { entree: avecValeurs() }).includes('T76'));
    assert.ok(!codes('Bonjour, livrez-vous en Belgique ?', { entree: avecValeurs() }).includes('T76'));
  });
  it('T36 et T37 : formation écrite, aucune commande ; T37 refuse partenariat et revente', () => {
    const t = 'Bonjour, je souhaite suivre une formation au rehaussement de cils, comment faire ?';
    assert.deepEqual(codes(t).filter((c) => c === 'T36' || c === 'T37'), ['T36', 'T37']);
    assert.deepEqual(codes('Bonjour, je voudrais une formation et vos tarifs pour revendre vos produits.').filter((c) => c === 'T36' || c === 'T37'), ['T36']);
    assert.ok(!codes('Bonjour, comment se servir du produit ?').includes('T37'), 'sans formation écrite');
    assert.ok(!codes(t, { entree: (e) => { e.autresCommandes = [{ numero: '#15000', etat: 90, colise: false, creeeIlYaJours: 20, expedieeIlYaJours: null, livreeIlYaJours: 10, creeeLe: '2026-10-21T09:00:00+02:00' }]; } }).includes('T36'), 'commande avant le message');
  });
  it('T39 : commande ancrée voie 1 portant un produit de gamme_video', () => {
    const t = 'Bonjour, pour ma commande #15432, comment appliquer le produit reçu ?';
    const o: OptionsReprise = { a: n, b: n, commande: LIVREE_CH, entree: avecValeurs() };
    assert.ok(codes(t, o).includes('T39'));
    assert.ok(!codes(t, { ...o, entree: undefined }).includes('T39'), 'gamme non posée');
    assert.ok(!codes(t, { ...o, commande: { ...LIVREE_CH, lignes: ['Autre produit'] } }).includes('T39'), 'autre gamme');
    assert.ok(!codes(t, { ...o, commande: { ...LIVREE_CH, emailIdentique: false } }).includes('T39'), 'voie 2 ou 3');
  });
  it('T51 : douane écrite, livrée hors UE dans un pays de la table ; pays non listé, non livrée ou remboursement : jamais', () => {
    const t = 'Bonjour, j\'ai dû payer des frais de douane à la livraison de ma commande #15432, est-ce normal ?';
    const o: OptionsReprise = { a: n, b: n, commande: LIVREE_CH };
    assert.ok(codes(t, o).includes('T51'));
    assert.ok(!codes(t, { ...o, commande: { ...LIVREE_CH, pays: 'FR' } }).includes('T51'), 'pays hors table');
    assert.ok(!codes(t, { ...o, commande: { ...LIVREE_CH, etat: 60, etatsColis: [60] } }).includes('T51'), 'non livrée');
    assert.ok(!codes('Bonjour, j\'ai dû payer la douane pour ma commande #15432, je veux être remboursée.', o).includes('T51'), 'remboursement');
    assert.ok(!codes('Bonjour, ma commande #15432 est bien arrivée, merci, est-ce normal ?', o).includes('T51'), 'sans douane');
  });
  it('T59 : point relais, colis préparé (colisé, état 30), Mondial Relay, non expédiée ; avant le colisage, autre état ou transporteur : jamais', () => {
    const t = 'Bonjour, je voudrais changer le point relais de ma commande #15432, il est trop loin pour moi.';
    const PR = { etat: 30, etatsColis: [30], colise: true, carrierCode: 'MRE_24R', fulfillment: 'UNFULFILLED' as const, expedieeIlYaJours: null };
    const o: OptionsReprise = { intention: 'point_relais', a: n, b: n, commande: PR };
    assert.deepEqual(codes(t, o), ['T59']);
    // Brow.X, 2026-12-16 : avant le colisage, le point relais se change encore ; « plus possible » serait faux.
    assert.deepEqual(codes(t, { ...o, commande: { ...PR, etat: 25, etatsColis: [25], colise: false } }), ['T32'], 'en préparation, pas colisée : adresse demandée');
    assert.deepEqual(codes(t, { ...o, commande: { ...PR, colise: false } }), ['T32'], 'état 30 sans colis préparé : adresse demandée');
    assert.deepEqual(codes(t, { ...o, commande: { ...PR, carrierCode: 'CHR_STD' } }), []);
    assert.deepEqual(codes(t, { ...o, commande: { ...PR, etat: 40, etatsColis: [40], fulfillment: 'FULFILLED' } }), []);
    assert.deepEqual(codes(t, { ...o, intention: 'modification' }), [], 'modification : le geste d\'adresse décide, jamais deux réponses');
  });
  // Brow.X, 2026-12-16 : « colisé » = trop tard. Avant le colisage, la nouvelle adresse ou le point relais est demandé (T32), lu point relais ou modification.
  it('T32 : changement d\'adresse ou de point relais avant le colisage, rien d\'écrit : adresse demandée ; colisée, adresse écrite ou pièce : jamais', () => {
    const t = 'Bonjour, je voudrais changer le point relais de ma commande #15432, il est trop loin pour moi.';
    const AV = { etat: 25, etatsColis: [25], colise: false, carrierCode: 'MRE_24R', fulfillment: 'UNFULFILLED' as const, expedieeIlYaJours: null };
    const o: OptionsReprise = { intention: 'point_relais', a: n, b: n, commande: AV };
    assert.deepEqual(codes(t, o), ['T32']);
    assert.deepEqual(codes(t, { ...o, intention: 'modification' }), ['T32'], 'lu modification : même réponse');
    assert.deepEqual(codes(t, { ...o, commande: { ...AV, etat: 1, etatsColis: [1] } }), ['T32'], 'reçue informatiquement');
    assert.deepEqual(codes(t, { ...o, commande: { ...AV, etat: 30, etatsColis: [30] } }), ['T32'], 'état 30 sans colis préparé');
    assert.deepEqual(codes(t, { ...o, commande: { ...AV, etat: 30, etatsColis: [30], colise: true } }), ['T59'], 'colisée : trop tard');
    assert.deepEqual(codes(t, { ...o, commande: { ...AV, fulfillment: 'FULFILLED' } }), [], 'expédiée dans Shopify');
    assert.deepEqual(codes('Bonjour, pour ma commande #15432 merci de livrer au 12 rue des Lilas à la place.', { ...o, intention: 'modification' }), [], 'adresse écrite');
  });
  // POURQUOI-1216 : « changer le point relais » lu en modification, état relu : la mention nue n'est ni un événement du transporteur ni une vérification
  // déjà faite ; la demande arrive à sa sortie (geste d'adresse, sans flux) au lieu de R8. Un autre mot du transporteur reste bloquant.
  it('modification du point relais, état relu : plus arrêtée par R8 ; « disponible au point relais » le reste', () => {
    const t = 'Bonjour, je voudrais changer le point relais de ma commande #15432, il est trop loin pour moi.';
    for (const etat of [1, 25, 40, 70]) {
      const { sortie } = repris(t, { intention: 'modification', a: n, b: n, commande: { etat, etatsColis: [etat], carrierCode: 'MRE_24R', fulfillment: etat < 40 ? 'UNFULFILLED' : 'FULFILLED', expedieeIlYaJours: etat < 40 ? null : 2 } });
      assert.notEqual(sortie.motif, 'signal_evenement_transporteur', `état ${etat}`);
      assert.ok(!sortie.diagnostic.signaux?.includes('verifications_deja_faites'), `état ${etat}`);
    }
    const dispo = 'Bonjour, ma commande #15432 est disponible au point relais, je voudrais la modifier.';
    assert.equal(repris(dispo, { intention: 'modification', a: n, b: n, commande: { etat: 70, etatsColis: [70] } }).sortie.motif, 'signal_evenement_transporteur');
  });
  it('T69 et T70 : l\'un ou l\'autre selon les gammes renseignées, jamais les deux ; T71 sans valeur', () => {
    const t = 'Bonjour, je souhaiterais distribuer vos produits dans mon pays, quelles sont vos conditions ?';
    const o = (v?: Record<string, string[]>): OptionsReprise => ({ intention: 'hors_perimetre', entree: (e) => { SANS_NEGOCIATION(e); if (v) avecValeurs(v)(e); } });
    assert.deepEqual(codes(t, o({})), ['T70', 'T71']);
    assert.deepEqual(codes(t, o({ gammes_distribution_ouvertes: ['Gamme A et Gamme B'] })), ['T69', 'T71']);
    assert.deepEqual(codes(t, o()), ['T71'], 'valeurs non posées : ni T69 ni T70');
    assert.deepEqual(codes(t, { intention: 'hors_perimetre', a: n, b: n, commande: LIVREE_CH, entree: avecValeurs({}) }), [], 'n° de commande');
  });
  // PRO-PARTENARIAT-1202 (décision 38 de Simon, 2026-12-02, fil 1) : la distribution n'est plus lue « revendeur » (T161) par le routeur ; historique lu, la
  // reprise arrive au moteur, où T69 (valeur gammes_distribution_ouvertes posée) ou T70 (vide) est admissible, jamais les deux, jamais T69 sans valeur.
  it('T69 : « devenir distributrice de votre marque », historique lu, sans négociation : T69 avec les gammes, T70 sans', () => {
    const t = 'Bonjour, je souhaiterais devenir distributrice de votre marque en Belgique. Merci';
    const o = (v?: Record<string, string[]>): OptionsReprise => ({ intention: 'hors_perimetre', entree: (e) => { if (v) avecValeurs(v)(e); } });
    const { sortie } = repris(t, o({ gammes_distribution_ouvertes: ['Brow.X et Pure K'] }));
    assert.equal(sortie.codeMessage, null, sortie.motif);
    assert.equal(sortie.motif, 'intention_hors_perimetre_sans_flux');
    assert.ok(codes(t, o({ gammes_distribution_ouvertes: ['Brow.X et Pure K'] })).includes('T69'));
    assert.ok(!codes(t, o({ gammes_distribution_ouvertes: ['Brow.X et Pure K'] })).includes('T70'));
    assert.ok(codes(t, o({})).includes('T70') && !codes(t, o({})).includes('T69'), 'gammes vides : T70, jamais T69');
    assert.ok(!codes(t, o()).includes('T69'), 'valeurs non posées : jamais T69');
  });
});

describe('flux manquants : un code nouveau rendu par l\'exécuteur devient la route du jour (Simon, 2026-11-22) ; T51 aussi depuis que le pays est relu à l\'envoi (SOURCE-PAYS-ENVOI, 2026-11-23)', () => {
  it('T59 choisi, validé, envoi ouvert : route du jour modele_brow_x, date d\'envoi posée, variables tirées par le code', async () => {
    const t = 'Bonjour, je voudrais changer le point relais de ma commande #15432, il est trop loin pour moi.';
    const PR = { etat: 30, etatsColis: [30], colise: true, carrierCode: 'MRE_24R', fulfillment: 'UNFULFILLED' as const, expedieeIlYaJours: null };
    const s = await decider(t, 'T59', { entree: { intention: 'point_relais', a: n, b: n, commande: PR }, valides: new Set(['T59']), ombre: false, envoi: true });
    assert.deepEqual([s.route, s.routeAujourdhui, s.codeMessage, s.motif, s.diagnostic.etape, s.modele],
      ['modele_brow_x', 'modele_brow_x', 'T59', 'point_relais_non_modifiable', 'moteur_choix', 'client-pr-info-non-modifiable']);
    assert.notEqual(s.envoiAuPlusTot, null, 'route du jour ouverte, moteur_envoi ouvert : une date d\'envoi');
    // Interrupteur marche/arrêt : flux 1 coupé, le même choix reste la route idéale, route du jour exception, aucune date (core/flux.ts couperFlux).
    const coupe = await decider(t, 'T59', { entree: { intention: 'point_relais', a: n, b: n, commande: PR, entree: (e) => { e.contexte.fluxCoupes = ['flux_1']; } }, valides: new Set(['T59']), ombre: false, envoi: true });
    assert.deepEqual([coupe.route, coupe.routeAujourdhui, coupe.codeMessage, coupe.envoiAuPlusTot, coupe.diagnostic.fluxCoupe], ['modele_brow_x', 'exception', 'T59', null, 'flux_1']);
  });
  // Réécrit le 2026-11-23 (SOURCE-PAYS-ENVOI) : T51 était une route idéale seule (pays non relu à l'envoi) ; le pays est relu par jobs/actions.ts.
  it('T51 : pays tiré de la table fermée, route du jour (pays relu à l\'envoi) ; T33 incomplet : valeur à renseigner, aucune route', async () => {
    const t51 = 'Bonjour, j\'ai dû payer des frais de douane à la livraison de ma commande #15432, est-ce normal ?';
    const s51 = await decider(t51, 'T51', { entree: { a: n, b: n, commande: LIVREE_CH }, valides: new Set(['T51']), ombre: false, envoi: true });
    assert.deepEqual([s51.route, s51.routeAujourdhui, s51.codeMessage], ['modele_brow_x', 'modele_brow_x', 'T51']);
    assert.notEqual(s51.envoiAuPlusTot, null);
    const t33 = 'Bonjour, livrez-vous en Belgique ? Merci.';
    const s33 = await decider(t33, 'T33', { entree: { entree: avecValeurs() }, incomplets: new Set(['T33']) });
    assert.deepEqual([s33.route, s33.routeAujourdhui, s33.codeMessage, s33.diagnostic.etape], ['modele_brow_x', 'exception', 'T33', 'moteur_valeur_a_renseigner']);
  });
  it('témoin : un code du routeur (T21) choisi, validé, envoi ouvert, garde sa route du jour', async () => {
    const t = 'Bonjour, avez-vous un magasin en France où venir acheter vos produits ?';
    const s = await decider(t, 'T21', { valides: new Set(['T21']), ombre: false, envoi: true, entree: { entree: (e) => { e.contexte.brouillonsOuverts = ['T21']; } } });
    assert.deepEqual([s.routeAujourdhui, s.codeMessage], ['modele_brow_x', 'T21']);
    assert.notEqual(s.envoiAuPlusTot, null);
  });
});

describe('démarchage d\'une prestation : aucune réponse (Simon, 2026-11-22)', () => {
  const OFFRE = 'Bonjour, nous sommes une agence de création de contenus et proposons nos services à votre marque, je peux vous envoyer un devis.';
  const sortie = (texte: string, o: OptionsReprise = {}) => router(entreeReprise(texte, { intention: 'hors_perimetre', moteur: false, ...o }));
  it('offre de service d\'une entreprise, sans commande : aucune_action, rien pour l\'équipe', () => {
    const s = sortie(OFFRE);
    assert.deepEqual([s.route, s.routeAujourdhui, s.motif, s.codeMessage, s.actions], ['aucune_action', 'aucune_action', 'demarchage_sans_reponse', null, []]);
    assert.equal(sortie(OFFRE, { moteur: true }).motif, 'demarchage_sans_reponse', 'moteur ouvert : même sortie');
  });
  it('restent à l\'équipe : distribution ou revente, cliente connue, n°, conversation en cours, adresse non vérifiée, sans voix d\'entreprise, autre intention', () => {
    const cas: [string, string, OptionsReprise][] = [
      ['distribution', 'Bonjour, notre société souhaite distribuer vos produits, nos services commerciaux vous enverront un devis.', {}],
      ['grossiste', 'Bonjour, nous sommes une agence et grossiste, nous pouvons revendre vos produits.', {}],
      ['commande avant', OFFRE, { entree: (e) => { e.autresCommandes = [{ numero: '#15000', etat: 90, colise: false, creeeIlYaJours: 20, expedieeIlYaJours: null, livreeIlYaJours: 10, creeeLe: '2026-10-21T09:00:00+02:00' }]; } }],
      ['n° cité', `${OFFRE} Réf. commande #15432.`, { a: n, b: n }],
      ['n° connu', OFFRE, { entree: (e) => { e.numerosConnusBase = [NUMERO]; } }],
      ['Re:', OFFRE, { entree: (e) => { e.objet = 'Re: Proposition'; } }],
      ['déjà répondu', OFFRE, { entree: (e) => { e.fil.messagesSortants = 1; } }],
      ['non authentifiée', OFFRE, { entree: (e) => { e.expediteur.authentifie = false; } }],
      ['Reply-To', OFFRE, { entree: (e) => { e.expediteur.replyToDifferent = true; } }],
      ['je, sans voix d\'entreprise', 'Bonjour, je suis prestataire et je peux vous envoyer un devis.', {}],
      ['autre_sav', OFFRE, { intention: 'autre_sav' }],
    ];
    for (const [nom, texte, o] of cas) assert.notEqual(sortie(texte, o).route, 'aucune_action', nom);
  });
});

describe('« dispute » et « chargeback » ne sont plus des menaces (même décision que « litige », Simon, 2026-11-22)', () => {
  it('lexique : contestation de paiement en anglais, allemand, italien, espagnol', () => {
    for (const t of ['I opened a PayPal dispute for my order', 'I will file a chargeback', 'My bank dispute is open', 'Ich mache einen Chargeback',
      'Ho aperto una disputa con PayPal', 'Chiederò un chargeback', 'Haré un contracargo', 'Abrí una disputa con PayPal']) assert.equal(lire(t).menace, false, t);
  });
  it('témoins : une vraie menace reste une menace (avocat, lawyer, Anwalt, abogado)', () => {
    for (const t of ['I will contact my lawyer', 'Je vais contacter mon avocat', 'Mi rivolgerò a un avvocato', 'Voy a hablar con mi abogado.']) assert.equal(lire(t).menace, true, t);
  });
  it('routeur : un chargeback annoncé n\'est plus la sortie menace', () => {
    const s = router(entreeReprise('Hello, I opened a chargeback with my bank, where is my order #15432?', { intention: 'suivi_colis', a: n, b: n, commande: {}, moteur: false }));
    assert.notEqual(s.motif, 'menace');
  });
});

// Flux manquants, lot du 2026-11-23 (Simon : « même les partenariats devraient avoir un flux et tout devrait être identifiable facilement depuis notre
// app ») : T86, T91 à T96, T98 à T101 et T14 réécrit, T68 au moteur. Chemin réel : router() en reprise, admissibles() et deciderMoteur() avec l'appel
// commun des classifieurs sur un client doublé (aucun appel réseau). Un marqueur « [à personnaliser : …] » ne bloque ni l'ombre ni la simulation :
// moteur_choix, jamais moteur_valeur_a_renseigner. Données synthétiques seulement (n°, textes inventés).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { marqueursAPersonnaliser, porteUnMarqueur } from './a-personnaliser.ts';
import { entreeReprise } from './banc-reprise.ts';
import type { OptionsReprise } from './banc-reprise.ts';
import { DOSSIER_MODELES, ErreurModele, fichierDuModele, LIEN_PORTAIL, rendreExemple, rendreNouveauDe, validerModele } from './modeles.ts';
import { readFileSync } from 'node:fs';
import { admissibles, budgetMoteurNeuf, choisirModele, deciderMoteur } from './moteur.ts';
import type { ParametresDecision } from './moteur.ts';
import { FLUX_DU_CODE } from './flux.ts';
import { router } from './route.ts';
import type { Entree } from './route.ts';
import { numeroTvaEcrit } from './route/lexiques.ts';
import type { CodeNouveau } from './catalogue-modeles.ts';
import { categorieDe } from '../store/categories.ts';
import { partiesDuFlux } from '../store/tableau.ts';

const codes = (texte: string, o: OptionsReprise = {}): string[] => {
  const entree = entreeReprise(texte, o);
  const sortie = router(entree);
  return admissibles(entree, sortie.diagnostic.reprise, new Set(), true).map((f) => f.code);
};
const n = { numero: '15432' };
const LIVREE = { etat: 90, etatsColis: [90], expedieeIlYaJours: 6, livreeIlYaJours: 3, immobileJO: null, changementEtatDate: false, pays: 'FR', lignes: ['Brow.X Pro - Gamme fictive'] };
const ANCREE: OptionsReprise = { a: n, b: n, commande: LIVREE };
const FACTURE: OptionsReprise = { ...ANCREE, intention: 'facture' };
const cliente = (e: Entree): void => {
  e.autresCommandes = [{ numero: '#15000', etat: 90, colise: false, creeeIlYaJours: 40, expedieeIlYaJours: null, livreeIlYaJours: 30, creeeLe: '2026-10-01T09:00:00+02:00' }];
};
const md = (code: string): string => readFileSync(new URL(fichierDuModele(code as never), DOSSIER_MODELES), 'utf8');

async function decider(texte: string, code: string, o: OptionsReprise = {}) {
  const entree = entreeReprise(texte, o);
  const sortie = router(entree);
  const client = {
    messages: {
      async create() {
        return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ modele: code, citations: [texte.slice(0, 60)], confiance: 'haute' }) }], usage: { input_tokens: 1, output_tokens: 1 } };
      },
    },
  };
  const p: ParametresDecision = {
    sortie, entree, message: { objet: entree.objet, texte }, valides: new Set(), ombre: true, envoi: false, budget: budgetMoteurNeuf(),
    choisir: (m, liste) => choisirModele(client as never, m, liste, { maxAttempts: 1, sleep: async () => {} }),
    compter: () => {},
  };
  return deciderMoteur(p);
}

describe('flux manquants (2026-11-23) : chaque fiche admissible sur ses faits, et seulement sur eux', () => {
  it('T86 guide numérique : commande livrée, voie 1, mot guide ou notice ; sans commande ou non livrée : jamais', () => {
    // « pas trouvé dans le colis » est un signal du routeur (colis reçu sans contenu) : l'équipe, jamais le moteur.
    const t = 'Bonjour, pour ma commande #15432, où trouver le guide d\'utilisation du produit ?';
    assert.ok(codes(t, ANCREE).includes('T86'));
    // Lu « erreur de préparation » par A et B, le flux 3 répond (pièces demandées) : T86 n'y est admissible qu'en reprise (todo FM-GUIDE-FLUX3).
    assert.deepEqual(codes(t, { ...ANCREE, intention: 'erreur_preparation' }), []);
    assert.ok(!codes(t, { ...ANCREE, commande: { ...LIVREE, etat: 70, etatsColis: [70] } }).includes('T86'), 'non livrée');
    assert.ok(!codes(t, { ...ANCREE, commande: { ...LIVREE, emailIdentique: false } }).includes('T86'), 'voie 2 ou 3');
    assert.ok(!codes('Bonjour, pour ma commande #15432, quel est le délai ?', ANCREE).includes('T86'), 'sans mot de guide');
  });
  it('T101 appel : demande d\'appel, sans n° ; T91 livraison avant achat : frais ou délai, sans commande ni douane', () => {
    assert.ok(codes('Bonjour, pouvez-vous m\'appeler pour m\'expliquer la technique ?').includes('T101'));
    assert.ok(!codes('Bonjour, pouvez-vous m\'expliquer la technique ?').includes('T101'));
    const t = 'Bonjour, quels sont vos frais de livraison et le délai pour la Belgique ?';
    assert.ok(codes(t).includes('T91'));
    assert.ok(!codes('Bonjour, y a-t-il des frais de douane à la livraison en Suisse ?').includes('T91'), 'douane');
    assert.ok(!codes(t, { entree: cliente }).includes('T91'), 'commande avant le message');
  });
  it('T14, T92, T93 facture : sans correction (espace client), société sans TVA (informations demandées), n° de TVA écrit (accusé, équipe)', () => {
    assert.deepEqual(codes('Bonjour, pourriez-vous m\'envoyer la facture de ma commande #15432 ?', FACTURE).filter((c) => /^T(14|92|93)$/.test(c)), ['T14']);
    assert.deepEqual(codes('Bonjour, il me faudrait la facture de ma commande #15432 au nom de ma société.', FACTURE).filter((c) => /^T(14|92|93)$/.test(c)), ['T92']);
    assert.deepEqual(codes('Bonjour, merci de refaire la facture de la commande #15432 avec notre n° de TVA FR 12 345678901.', FACTURE).filter((c) => /^T(14|92|93)$/.test(c)), ['T93']);
    assert.deepEqual(codes('Bonjour, pourriez-vous m\'envoyer la facture ?', { intention: 'facture' }).filter((c) => /^T(14|92|93)$/.test(c)), [], 'commande non ancrée');
  });
  it('T94 professionnelle : salon ou institut, sans partenariat ni revente ; T68 partenariat sans commande ; T95 partenaire déjà cliente', () => {
    assert.ok(codes('Bonjour, je suis esthéticienne en institut, comment commander chez vous ?').includes('T94'));
    assert.ok(!codes('Bonjour, je suis esthéticienne, je voudrais revendre vos produits.').includes('T94'), 'revente');
    const p = 'Bonjour, je suis créatrice de contenu et je vous propose un partenariat sur Instagram.';
    assert.ok(codes(p, { intention: 'hors_perimetre' }).includes('T68'));
    assert.ok(!codes(p, { intention: 'hors_perimetre' }).includes('T95'), 'aucune commande avant : pas une cliente connue');
    assert.ok(codes(p, { intention: 'hors_perimetre', entree: cliente }).includes('T95'));
    assert.ok(!codes(p, { intention: 'hors_perimetre', entree: cliente }).includes('T68'), 'cliente connue : jamais « programme complet »');
    assert.ok(!codes('Bonjour, je souhaite distribuer vos produits en partenariat dans ma région.', { intention: 'hors_perimetre' }).includes('T68'), 'distribution');
  });
  it('T96 formation : produits fournis ? ; T98 code refusé ; T100 demande de code ; T99 frais de retour', () => {
    assert.ok(codes('Bonjour, les produits sont-ils fournis avec la formation ?').includes('T96'));
    assert.ok(!codes('Bonjour, quand commence la prochaine formation ?').includes('T96'));
    // « ne fonctionne pas » est un défaut pour le routeur (veto_defaut) et « refusé » un signal : l'équipe ; « expiré » reste au moteur.
    const refuse = codes('Bonjour, mon code promo est expiré ?');
    assert.ok(refuse.includes('T98') && !refuse.includes('T100'));
    // NEGO-1201 (2026-12-01) : une demande de code de première commande reçoit T162 du routeur (aucune reprise) ; la fiche T100 reste éprouvée quand le bloc de
    // négociation ne répond pas (historique Shopify non lu : échec fermé du bloc, que la fiche ne lit pas).
    assert.deepEqual(codes('Bonjour, auriez-vous un code promo pour ma première commande ?'), [], 'routeur : T162, plus de reprise');
    const demande = codes('Bonjour, auriez-vous un code promo pour ma première commande ?', { entree: (e) => { e.historiqueLu = false; } });
    assert.ok(demande.includes('T100') && !demande.includes('T98'));
    assert.ok(codes('Bonjour, combien coûte un retour depuis la Belgique ?').includes('T99'));
    assert.ok(!codes('Bonjour, je souhaite faire un retour de ma commande #15432.', ANCREE).includes('T99'), 'une demande de retour avec commande : jamais T99');
  });
  it('tout code livré est rangé dans un flux (interrupteur /canvas, catégorie sav_<flux>), filtrable dans la File même en ombre', () => {
    for (const c of ['T86', 'T101', 'T91', 'T14', 'T92', 'T93', 'T94', 'T68', 'T95', 'T96', 'T98', 'T100', 'T99']) assert.ok(FLUX_DU_CODE[c] !== undefined, c);
    // Filtre « flux » de la File (store/tableau.ts conditionFlux) : par route et code, sans la route du jour ; un choix en ombre y est donc trouvé.
    assert.deepEqual(partiesDuFlux('facture'), { routes: [], parCode: [{ route: 'modele_brow_x', codes: ['T14', 'T92', 'T93', 'T170'] }] }); // T170 : FACTURE-1201 (2026-12-01)
    assert.deepEqual(partiesDuFlux('livraison_avant_achat').parCode[0]!.codes, ['T91']);
    // Catégorie de la vue : sav_<flux> quand la route du jour envoie ; en ombre (route du jour exception), « À vous de répondre », comme tout choix du moteur.
    const ligne = { motif: 'livraison_frais_et_delai', route: 'modele_brow_x', codeMessage: 'T91', urgente: false, intentionA: 'autre_sav', intentionB: 'autre_sav', etatFil: 'NOUVEAU' };
    assert.equal(categorieDe({ ...ligne, routeAujourdhui: 'modele_brow_x' }), 'sav_livraison_avant_achat');
    assert.equal(categorieDe({ ...ligne, routeAujourdhui: 'exception' }), 'exception');
  });
});

describe('marqueur « à personnaliser » : ombre et simulation au vert, envoi réel refusé', () => {
  it('T91 (marqueur du délai) choisie : moteur_choix, jamais moteur_valeur_a_renseigner ; le rendu garde le marqueur, la garde d\'envoi le voit', async () => {
    const t = 'Bonjour, quels sont vos frais de livraison et le délai pour la Belgique ?';
    const s = await decider(t, 'T91');
    assert.equal(s.diagnostic.etape, 'moteur_choix');
    assert.equal(s.codeMessage, 'T91');
    const r = rendreNouveauDe('T91' as CodeNouveau, md('T91'), { prenom: 'Camille' });
    assert.deepEqual(marqueursAPersonnaliser(r.corps), ['[à personnaliser : délai indicatif de livraison par zone]']);
    assert.ok(porteUnMarqueur(r.corps));
    assert.ok(!porteUnMarqueur(rendreNouveauDe('T94' as CodeNouveau, md('T94'), { prenom: 'Camille' }).corps));
  });
  it('validerModele accepte la forme exacte ; un crochet nu, un marqueur non fermé ou imbriqué restent refusés (modele_illisible)', () => {
    assert.equal(validerModele('T86', md('T86')), md('T86'));
    const refus = (x: string) => assert.throws(() => validerModele('T94', md('T94').replace('Ajoutez des produits', `${x} Ajoutez des produits`)),
      (e: unknown) => e instanceof ErreurModele && e.code === 'modele_illisible', x);
    refus('[x]');
    refus('[à personnaliser : délai');
    refus('[à personnaliser : [délai]]');
    assert.ok(rendreExemple('T86' as CodeNouveau, md('T86')).corps.includes('[à personnaliser : lien ou mode d’accès au guide numérique]'));
    // Correction du 2026-11-23 : T99 n'a plus de marqueur (outre-mer : 25 €, page d'expédition) et donne le lien du portail, comme T3.
    const t99 = rendreNouveauDe('T99' as CodeNouveau, md('T99'), { prenom: 'Camille' }).corps;
    assert.deepEqual(marqueursAPersonnaliser(t99), []);
    assert.match(t99, /hors de l’Union européenne et en outre-mer, 25 €/);
    assert.ok(t99.includes(`rendez-vous sur notre portail de retour : ${LIEN_PORTAIL}`), t99);
  });
  it('n° de TVA : mot-clé et chiffres exigés, la valeur n\'est jamais gardée (booléen)', () => {
    assert.deepEqual(['TVA FR 12 345678901', 'VAT BE0123456789', 'SIRET 123 456 789 00012', 'TVA', 'commande du 12/11/2026 n° 15432'].map(numeroTvaEcrit),
      [true, true, true, false, false]);
  });
});

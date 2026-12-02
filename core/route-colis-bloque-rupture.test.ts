// COLIS-BLOQUE-RUPTURE-1202 (2026-12-02) : gardes des trois levées, par le vrai routeur sur le décor des scénarios r245 à r254.
// A (décision 27) : immobilité lue chez le transporteur, ligne C (F1 puis T2) en ombre seule, mêmes délais (2 JO en route, 1 JO non enlevé).
// B : livré non reçu contre une autre lecture, livraison lue chez le transporteur à une date passée : T7 en ombre seule, tous transporteurs dont Mondial Relay (décision 48).
// C (décision 37) : question de disponibilité d'un seul produit, stock lu en rupture : T38 en ombre seule ; formulaire « question produit » inchangé (T15).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { router } from './route.ts';
import { immobiliteLue } from './suivi-transporteur.ts';
import { construireEntree, versClassifieur } from '../scripts/valider-flux.ts';
import type { Annotation, Scenario } from '../scripts/valider-flux.ts';

const lire = <T>(nom: string): T => JSON.parse(readFileSync(new URL(`../fixtures/routage/${nom}`, import.meta.url), 'utf8')) as T;
const scenarios = lire<Scenario[]>('scenarios.json');
const annotations = lire<Annotation[]>('classifications.json');

// Sortie du routeur pour un scénario dont le décor (donnees) et le scénario lui-même peuvent être surchargés.
function sortie(id: string, donnees: Record<string, unknown> = {}, scenario: Partial<Scenario> = {}) {
  const sc = scenarios.find((s) => s.id === id)!;
  const an = annotations.find((x) => x.id === id)!;
  const sc2 = { ...sc, ...scenario, donnees: { ...(sc as { donnees: Record<string, unknown> }).donnees, ...donnees } } as Scenario;
  // Message réécrit : le passage cité par A et B devient le message entier (sinon preuve invalide).
  const passages = scenario.message === undefined ? {} : { passages: [scenario.message] };
  return router(construireEntree(sc2, versClassifieur(id, { ...an.A, ...passages }), versClassifieur(id, { ...an.B, ...passages })));
}
const cle = (r: ReturnType<typeof router>) => `${r.route}/${r.codeMessage ?? '-'}/${r.motif}`;
const suivi = (etape: string, dernierEvenementLe: string, livreLe: string | null = null) => ({ suiviTransporteur: { source: 'colis_prive', etape, dernierEvenementLe, livreLe } });

describe('A : immobilité lue chez le transporteur (décision 27)', () => {
  it('en route depuis plus de 2 JO : F1 puis T2, route du jour l\'exception (ombre seule)', () => {
    const r = sortie('r245');
    assert.equal(cle(r), 'flux_1_C/T2/colis_immobile_suivi_lu');
    assert.deepEqual(r.actions, ['F1']);
    assert.equal(r.routeAujourdhui, 'exception');
  });
  it('borne : 2 JO exactement en route n\'est pas immobile (preuve absente) ; 3 JO l\'est', () => {
    // SUIVI-SANS-LIEN-1202 : plus d'exception, T187 (pris en charge, ni avancement ni date) ; la ligne C ne s'ouvre toujours pas sans sa preuve (aucune action).
    const deux = sortie('r245', suivi('en_transit', '2026-11-06'));
    assert.deepEqual([deux.motif, deux.codeMessage, deux.actions], ['colis_pris_en_charge_sans_mouvement', 'T187', []]);
    assert.equal(sortie('r245', suivi('en_transit', '2026-11-05')).motif, 'colis_immobile_suivi_lu');
    assert.equal(sortie('r245', suivi('en_livraison', '2026-11-05')).motif, 'colis_immobile_suivi_lu');
    assert.equal(sortie('r245', suivi('pris_en_charge', '2026-11-05')).motif, 'colis_immobile_suivi_lu');
  });
  it('non enlevé (préparation) : 1 JO n\'est pas immobile, 2 JO l\'est', () => {
    assert.equal(sortie('r246', suivi('preparation', '2026-11-09T09:00:00Z')).motif, 'preuve_transporteur_absente');
    assert.equal(sortie('r246', suivi('preparation', '2026-11-06T09:00:00Z')).motif, 'colis_immobile_suivi_lu');
  });
  it('tentative échouée : l\'équipe avec son motif ; livré, point relais ou date illisible : rien de nouveau', () => {
    assert.equal(cle(sortie('r248')), 'exception/-/suivi_tentative_echouee');
    for (const etape of ['livre', 'point_relais']) assert.equal(sortie('r245', suivi(etape, '2026-11-01', '2026-11-01')).motif, 'preuve_transporteur_absente', etape);
    assert.equal(sortie('r245', suivi('en_transit', 'pas une date')).motif, 'colis_pris_en_charge_sans_mouvement'); // SUIVI-SANS-LIEN-1202 : T187, jamais la ligne C
  });
  it('preuve Futurlog déjà donnée : la ligne C ordinaire, pas le motif du suivi lu', () => {
    const r = sortie('r245', { preuveTransporteur: true });
    assert.notEqual(r.motif, 'colis_immobile_suivi_lu');
  });
});

describe('A : immobiliteLue', () => {
  const maintenant = new Date('2026-11-10T10:00:00Z');
  const f = (etape: string, le: string) => ({ source: 'colis_prive' as const, etape, dernierEvenementLe: le, livreLe: null }) as never;
  it('seuils stricts', () => {
    assert.equal(immobiliteLue(f('en_transit', '2026-11-06'), maintenant, { enRoute: 2, nonEnleve: 1 }), null);
    assert.equal(immobiliteLue(f('en_transit', '2026-11-05'), maintenant, { enRoute: 2, nonEnleve: 1 }), 'immobile');
    assert.equal(immobiliteLue(f('preparation', '2026-11-09'), maintenant, { enRoute: 2, nonEnleve: 1 }), null);
    assert.equal(immobiliteLue(f('preparation', '2026-11-06'), maintenant, { enRoute: 2, nonEnleve: 1 }), 'immobile');
    assert.equal(immobiliteLue(f('tentative_echouee', '2026-11-10'), maintenant, { enRoute: 2, nonEnleve: 1 }), 'tentative');
    assert.equal(immobiliteLue(f('livre', '2026-11-01'), maintenant, { enRoute: 2, nonEnleve: 1 }), null);
  });
});

describe('B : livré non reçu départagé par le suivi lu', () => {
  it('livré lu chez Colis Privé à une date passée, Futurlog à 60 : T7 en ombre seule, concordance tracée', () => {
    const r = sortie('r249');
    assert.equal(cle(r), 'flux_4/T7/livre_non_recu_suivi_lu');
    assert.equal(r.routeAujourdhui, 'exception');
    assert.deepEqual(r.diagnostic.concordance, ['non_reception_departagee', 'livre_non_recu_par_le_suivi']);
  });
  it('suivi pas « livré » ou livraison à une date future : divergence inchangée', () => {
    assert.equal(sortie('r249', suivi('en_transit', '2026-11-06')).motif, 'divergence_livre_non_recu');
    assert.equal(sortie('r249', suivi('livre', '2026-11-12', '2026-11-12')).motif, 'divergence_livre_non_recu');
    
  });
  // r251 (Mondial Relay, livré lu par Shopify) : T7 en ombre seule depuis la décision 48 (modifié : exception avant).
  // LNR-MONDIAL-RELAY-SUIVI (décision 48, 2026-12-02 : « Oui, inclure Mondial Relay ») : l'exclusion est levée ; le chemin ne s'ouvre que sur un fait « livré » à date passée.
  it('Mondial Relay, livré lu à une date passée, cliente qui n\'a rien reçu : flux 4 (T7) en ombre seule ; sans fait livré ou date future : divergence', () => {
    assert.equal(cle(sortie('r251')), 'flux_4/T7/livre_non_recu_suivi_lu');
    const r = sortie('r249', { carrierCode: 'MRE_24R' });
    assert.equal(cle(r), 'flux_4/T7/livre_non_recu_suivi_lu');
    assert.equal(r.routeAujourdhui, 'exception');
    assert.deepEqual(r.diagnostic.concordance, ['non_reception_departagee', 'livre_non_recu_par_le_suivi']);
    assert.equal(sortie('r249', { carrierCode: 'MRE_24R', ...suivi('en_transit', '2026-11-06') }).motif, 'divergence_livre_non_recu');
    assert.equal(sortie('r249', { carrierCode: 'MRE_24R', ...suivi('livre', '2026-11-12', '2026-11-12') }).motif, 'divergence_livre_non_recu');
    assert.equal(sortie('r249', { carrierCode: 'MRE_24R', suiviTransporteur: undefined }).motif, 'divergence_livre_non_recu');
  });
  it('deux colis ou transporteur absent : jamais le T7 du suivi lu, l\'exception d\'avant ; code inconnu : C15 comme avant', () => {
    assert.equal(sortie('r249', { parcels: 2 }).motif, 'etat_en_retard_possible');
    assert.equal(sortie('r249', { carrierCode: null }).motif, 'etat_en_retard_possible');
    assert.equal(sortie('r249', { carrierCode: 'XYZ_1' }).motif, 'code_transporteur_inconnu');
  });
});

describe('C : rupture de stock lue (décision 37)', () => {
  const rupture = { stockProduit: { etat: 'rupture', titre: 'Sérum Pure K' } };
  it('question de disponibilité, stock en rupture : T38, route du jour l\'exception (ombre seule)', () => {
    const r = sortie('r252');
    assert.equal(cle(r), 'modele_brow_x/T38/produit_en_rupture_lu');
    assert.equal(r.routeAujourdhui, 'exception');
  });
  it('disponible, inconnu, fait absent ou titre vide : rien de nouveau', () => {
    for (const d of [{ stockProduit: { etat: 'disponible', titre: 'Sérum Pure K' } }, { stockProduit: { etat: 'inconnu', titre: null } }, { stockProduit: { etat: 'rupture', titre: ' ' } }]) {
      assert.equal(sortie('r252', d).motif, 'intention_autre_sav_sans_flux', JSON.stringify(d));
    }
    assert.equal(sortie('r253', rupture).motif, 'produit_en_rupture_lu');
  });
  it('formulaire « Question sur un produit » : T15 du jour, inchangé', () => {
    const r = sortie('r252', {}, { canal: 'formulaire', categorie_formulaire: 'Question sur un produit' } as Partial<Scenario>);
    assert.equal(cle(r), 'modele_brow_x/T15/question_produit_attente');
  });
  it('un second sujet produit (temps de pose) : pas de T38', () => {
    const message = 'Bonjour, le Sérum Pure K est-il en rupture de stock ? Et quel est le temps de pose ? Merci';
    assert.equal(sortie('r252', {}, { message } as Partial<Scenario>).motif, 'intention_autre_sav_sans_flux');
    // Un seul sujet produit, autre que la disponibilité : jamais T38 non plus.
    assert.equal(sortie('r252', {}, { message: 'Bonjour, quel est le temps de pose du Sérum Pure K ? Merci' } as Partial<Scenario>).motif, 'intention_autre_sav_sans_flux');
  });
});

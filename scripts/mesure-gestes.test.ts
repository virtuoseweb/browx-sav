// Juge de la mesure des gestes (lot E, conception §10) : exclusion par geste réel, jugés malgré un refus, fiches réelles hors du seuil, divergence grave.
// Données synthétiques.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as positions from '../core/gestes-positions.ts';
import { readFileSync } from 'node:fs';
import { ETATS_REELS_EXCLUS, SEUIL_FICHES, jugerGestes } from './mesure-gestes.ts';
import type { FaitsCommande, FicheSimulee } from './mesure-gestes.ts';

const T0 = new Date('2026-11-02T09:00:00Z');
const jours = (n: number) => new Date(T0.getTime() + n * 86_400_000);
const annulation = (id: number, commande = `#${15400 + id}`): FicheSimulee => ({ id, type: 'annulation', commande, creeLe: T0 });
const faits = (e: Record<string, Partial<FaitsCommande>>) => new Map(Object.entries(e).map(([k, v]) => [k, { annuleeLe: null, renvoiGratuitLe: null, ...v }]));

describe('juge des gestes simulés (scripts/mesure-gestes.ts)', () => {
  it('annulation : accord si annulée dans les 7 jours ; laissée partir : désaccord ET divergence grave ; non lue : inconnu', () => {
    const j = jugerGestes([annulation(1), annulation(2), annulation(3), annulation(4)], [], faits({ '#15401': { annuleeLe: jours(2) }, '#15402': {}, '#15403': { annuleeLe: jours(9) } }));
    assert.deepEqual(j.lignes.map((l) => [l.id, l.mesure, l.grave, l.raison]), [[1, 'accord', false, 'jugee'], [2, 'desaccord', true, 'jugee'], [3, 'desaccord', true, 'jugee'], [4, 'inconnu', false, 'non_lue']]);
    assert.deepEqual([j.jugees, j.accords, j.desaccords, j.graves, j.inconnues], [3, 1, 2, 2, 1]);
  });

  it('renvoi : accord si commande à 0 € dans les 14 jours, désaccord non grave sinon ; adresse : inconnu (aucune adresse gardée)', () => {
    const j = jugerGestes([
      { id: 1, type: 'renvoi', commande: '#1', creeLe: T0 }, { id: 2, type: 'renvoi', commande: '#2', creeLe: T0 }, { id: 3, type: 'adresse', commande: '#3', creeLe: T0 },
    ], [], faits({ '#1': { renvoiGratuitLe: jours(13) }, '#2': { renvoiGratuitLe: jours(15) }, '#3': { annuleeLe: jours(1) } }));
    assert.deepEqual(j.lignes.map((l) => [l.mesure, l.grave]), [['accord', false], ['desaccord', false], ['inconnu', false]]);
  });

  it('exclusion : un geste réel confirme, attente_futurlog, fait, echec ou ambigu sur la commande rend la fiche inconnue (jamais l\'accord de son ombre)', () => {
    assert.deepEqual([...ETATS_REELS_EXCLUS], ['confirme', 'attente_futurlog', 'fait', 'echec', 'ambigu']);
    for (const etat of ETATS_REELS_EXCLUS) {
      const j = jugerGestes([annulation(1, '#1')], [{ commande: '#1', type: 'annulation', etat }], faits({ '#1': { annuleeLe: jours(1) } }));
      assert.deepEqual([j.lignes[0]!.mesure, j.lignes[0]!.raison, j.accords], ['inconnu', 'geste_reel', 0], etat);
    }
  });

  it('un geste réel refusé, « sans objet » ou à confirmer : la fiche RESTE jugée (ce sont les désaccords à compter)', () => {
    for (const etat of ['refuse', 'sans_objet', 'a_confirmer'] as const) {
      const j = jugerGestes([annulation(1, '#1')], [{ commande: '#1', type: 'annulation', etat }], faits({ '#1': {} }));
      assert.deepEqual([j.lignes[0]!.mesure, j.graves], ['desaccord', 1], etat);
    }
  });

  it('fiches réelles comptées à part, jamais dans le seuil ; seuil : 300 jugées sans divergence grave', () => {
    const reels = [
      { commande: '#9', type: 'annulation' as const, etat: 'fait' as const }, { commande: '#8', type: 'adresse' as const, etat: 'refuse' as const },
      { commande: '#7', type: 'renvoi' as const, etat: 'sans_objet' as const }, { commande: '#6', type: 'annulation' as const, etat: 'a_confirmer' as const },
    ];
    const j = jugerGestes([], reels, faits({}));
    assert.deepEqual(j.confirmations, { confirmees: 1, refusees: 1, sansObjet: 1 });
    assert.deepEqual([j.jugees, j.seuilAtteint], [0, false]);
    const n = Array.from({ length: SEUIL_FICHES }, (_, i) => annulation(i + 1, `#c${i}`));
    const tous = faits(Object.fromEntries(n.map((f) => [f.commande, { annuleeLe: jours(1) }])));
    assert.equal(jugerGestes(n, reels, tous).seuilAtteint, true);
    assert.equal(jugerGestes(n.slice(1), reels, tous).seuilAtteint, false, '299 jugées : une fiche réelle confirmée ne complète jamais le seuil');
    tous.set('#c0', { annuleeLe: null, renvoiGratuitLe: null });
    assert.equal(jugerGestes(n, [], tous).seuilAtteint, false, 'une divergence grave');
  });

  it('H13 : plus aucune constante de mesure levée ; ce juge ne pose aucun réglage (aucune écriture, aucun import du magasin)', () => {
    assert.equal('MESURES_LEVEES' in positions, false);
    assert.doesNotMatch(readFileSync(new URL('./mesure-gestes.ts', import.meta.url), 'utf8'), /changerReglage|requeteEcrireParametre|insert\s+into\s+parametres/i);
  });
});

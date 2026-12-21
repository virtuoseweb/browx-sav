// RELANCE-PIECES-REPONSE-1221 (réunion de Brow.X du 2026-12-21) : la cliente relance sans les pièces demandées (T4 ou T7) : T24 une fois par dossier.
// Chemin réel : router() sur l'entrée de référence r309 (données fictives), lecture de la suite changée.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { router } from './route.ts';
import type { Entree } from './route.ts';

const reference: { scenarios: { id: string; entree: Entree }[] } = JSON.parse(readFileSync(new URL('../fixtures/routage/sorties-reference.json', import.meta.url), 'utf8'));
const base = (): Entree => structuredClone(reference.scenarios.find((s) => s.id === 'r309')!.entree);
const avec = (type: string, f: (e: Entree) => void = () => {}): Entree => {
  const e = base();
  (e as any).lectureSuite = { type, confiance: 'haute', source: 'ia' };
  f(e);
  return e;
};

describe('RELANCE-PIECES-REPONSE-1221 : relance sans les pièces demandées', () => {
  it('relance après T4 (photos attendues) : T24, flux 3', () => {
    const s = router(avec('relance'));
    assert.equal(s.codeMessage, 'T24');
    assert.equal(s.route, 'flux_3');
    assert.equal(s.motif, 'pieces_toujours_attendues');
  });

  it('relance après T7 (attestation attendue) : T24, flux 4', () => {
    const s = router(avec('relance', (e) => { e.fil.etat = 'ATTESTATION_ATTENDUE'; e.fil.modeleDejaEnvoye = 'T7'; e.fil.dossier = 'flux_4'; }));
    assert.equal(s.codeMessage, 'T24');
    assert.equal(s.route, 'flux_4');
  });

  it('T24 déjà parti dans le dossier : l’équipe, comme avant', () => {
    const s = router(avec('relance', (e) => { e.historiqueEnvois = [{ modele: 'T24', ilYaJours: 2 }] as Entree['historiqueEnvois']; }));
    assert.equal(s.route, 'exception');
    assert.equal(s.motif, 'reponse_attendue_sans_piece');
  });

  it('autre question sans les pièces : l’équipe, comme avant', () => {
    const s = router(avec('autre'));
    assert.equal(s.route, 'exception');
  });
});

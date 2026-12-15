import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cheminDecision, estCodeAppris, ETAPE_APRES_RECOURS } from './chemin-decision.ts';
import * as redaction from './redaction.ts';

const s = (p: Partial<{ route: string; codeMessage: string | null; regle: string; etape: string | null }>) =>
  cheminDecision({ route: 'exception', codeMessage: null, regle: '§2', etape: null, ...p });

test('chemin : une correction de l’équipe nomme son numéro', () => {
  const c = s({ regle: 'consigne 12', route: 'modele_brow_x', codeMessage: 'T1' });
  assert.equal(c.par, 'correction'); assert.equal(c.consigne, 12); assert.equal(c.flux, 'flux_1');
});
test('chemin : modèle appris, agent IA, moteur', () => {
  assert.equal(s({ route: 'modele_brow_x', codeMessage: 'A7', etape: 'moteur_choix' }).par, 'modele_appris');
  assert.equal(s({ etape: 'recours_modele', route: 'modele_brow_x', codeMessage: 'T20' }).par, 'agent_ia');
  assert.equal(s({ etape: 'recours_equipe' }).par, 'agent_ia');
  assert.equal(s({ etape: ETAPE_APRES_RECOURS }).par, 'agent_ia');
  // Refus ou erreur de l'agent : il n'a rien tranché.
  assert.equal(s({ etape: 'recours_refus' }).par, 'regles');
  assert.equal(s({ etape: 'recours_erreur' }).par, 'regles');
  const m = s({ etape: 'moteur_choix', route: 'modele_brow_x', codeMessage: 'T20' });
  assert.equal(m.par, 'moteur'); assert.equal(m.flux, 'question_produit');
});
test('chemin : un flux nommé par sa route ou son code, sinon les règles', () => {
  assert.deepEqual([s({ route: 'flux_1_A2', codeMessage: 'T1', etape: 'initiale' }).par, s({ route: 'flux_1_A2' }).flux], ['flux', 'flux_1']);
  assert.equal(s({ route: 'modele_brow_x', codeMessage: 'T6' }).flux, 'flux_4');
  // Étape moteur sans choix (refus, liste vide) : la sortie reste celle des règles, jamais un choix de l'IA.
  assert.equal(s({ etape: 'moteur_aucun_admissible' }).par, 'regles');
  // Décision ancienne sans étape : jamais attribuée à l'IA.
  assert.equal(s({ route: 'modele_brow_x', codeMessage: 'T20', etape: null }).par, 'flux');
});
test('chemin : recopies identiques à core/redaction.ts', () => {
  assert.equal(ETAPE_APRES_RECOURS, redaction.ETAPE_APRES_RECOURS);
  for (const c of ['A1', 'A123456', 'T1', 'A', 'A1234567']) assert.equal(estCodeAppris(c), redaction.estCodeAppris(c), c);
});

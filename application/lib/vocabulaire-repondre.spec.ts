// Lot « Répondre » : les textes montrés à l'équipe passent le filtre de mots interdits (docs/ux-equipe.md §4), sans espace insécable oublié
// avant « : », « ? » ou « ! ».
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { trouverMotsInterdits } from './mots-equipe.ts';
import { readFileSync } from 'node:fs';
import { LIBELLE_PROPOSITION } from './journal-reglages.ts';
import { LIBELLE_VARIABLE, REPONDRE, REPONSES_EQUIPE } from './vocabulaire-repondre.ts';

function textes(v: unknown): string[] {
  if (typeof v === 'string') return [v];
  if (typeof v === 'function') {
    try { return textes((v as (...a: string[]) => unknown)('Marie', '12 novembre 2026')); } catch { return []; } // `restantes` (liste) : testée plus bas
  }
  if (typeof v === 'object' && v !== null) return Object.values(v).flatMap(textes);
  return [];
}

describe('vocabulaire du lot « Répondre »', () => {
  const tous = [...textes(REPONDRE), ...textes(REPONSES_EQUIPE), ...textes(LIBELLE_VARIABLE), REPONDRE.restantes(['numero_commande', 'lien_suivi'])];
  it('aucun mot interdit pour l\'équipe', () => {
    assert.ok(tous.length > 40);
    // Une case à compléter écrite telle quelle dans le texte (« {prenom} », « {lien_suivi} ») n'est pas un code interne (comme lib/reponses-equipe.ts, controler).
    for (const t of tous) assert.deepEqual(trouverMotsInterdits(t.replace(/\{[a-z_]+\}/g, ' ')).map((m) => m.mot), [], t);
  });
  it('aucun tiret cadratin ; espace insécable (jamais une espace ordinaire) avant : ? ! ; et dans les guillemets français', () => {
    for (const t of tous) {
      assert.doesNotMatch(t, /—/, t);
      assert.doesNotMatch(t, / [:?!;»]|« /u, t);
    }
  });
  it('le refus d\'un lien, le rappel sous l\'aperçu et le bouton gardent leur libellé', () => {
    assert.equal(REPONDRE.refus.lien, 'Un lien est encore écrit dans le texte. Remplacez-le par {lien_suivi} ou retirez-le.');
    assert.equal(REPONDRE.apercuRappel, 'Vérifiez qu’il ne reste aucun nom ni détail propre à cette cliente.');
    assert.equal(REPONDRE.enregistrer, 'Enregistrer comme réponse type');
    for (const t of tous) assert.doesNotMatch(t, /modèle/i, t);
  });
  it('les variables restantes se disent en mots, jamais avec leur nom technique', () => {
    assert.equal(REPONDRE.restantes(['numero_commande', 'lien_suivi']), 'À compléter avant d’envoyer (entre accolades dans le texte)\u00a0: n° de commande, lien de suivi.');
  });
});

describe('carte Réglages « Proposition de réponse » : dit que l\'interrupteur ouvre aussi le bouton de l\'équipe', () => {
  const page = readFileSync(new URL('../app/(app)/reglages/page.tsx', import.meta.url), 'utf8');
  const carte = page.slice(page.indexOf('data-reglage={CLE_PROPOSITION}'), page.indexOf('data-reglage={CLE_PROPOSITION}') + 2200);
  it('le libellé et la carte ne promettent plus un essai invisible', () => {
    assert.doesNotMatch(LIBELLE_PROPOSITION, /invisible/);
    assert.match(LIBELLE_PROPOSITION, /équipe/);
    assert.doesNotMatch(carte, /jamais affichée/);
    assert.doesNotMatch(carte, /rédige en ombre/);
    assert.match(carte, /Proposer une réponse/);
    assert.match(carte, /Brow\.X/);
  });
});

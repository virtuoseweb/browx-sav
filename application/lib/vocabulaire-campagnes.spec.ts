// Textes de « Nouvelle campagne » (2026-12-15) : les phrases des suggestions sont en mots de l'équipe pour chaque sujet et chaque motif ;
// la liste rendue (app/(app)/campagnes/suggestions.tsx) porte le nombre, la phrase et le lien qui pré-remplit les critères ; l'aide du formulaire
// liste les trois balises ; le refus nouveau se lit.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MOTIFS_DU_GRAPHE } from '../../core/route/graphe.ts';
import { FLUX } from '../../store/db.ts';
import { CRITERES_VIDES, criteresDuGroupe } from '../../store/campagnes.ts';
import { lienDeSuggestion } from './campagnes.ts';
import { estSurPourEquipe, trouverMotsInterdits } from './mots-equipe.ts';
import { BALISES_AIDE, REFUS_CREATION, SUGGESTIONS_TEXTES, phraseDeSuggestion, refusCreation } from './vocabulaire-campagnes.ts';

import './reglages-vue-fixture.ts'; // enregistre la lecture des .tsx et next/link pour le rendu

const { Suggestions } = await import(new URL('../app/(app)/campagnes/suggestions.tsx', import.meta.url).href) as typeof import('../app/(app)/campagnes/suggestions.tsx');

describe('suggestions : phrases en mots de l\'équipe', () => {
  it('pour chaque sujet et chaque motif du graphe, et pour un code inconnu : aucun mot interdit (flux, ticket, fil, dossier, passage, exclusion…)', () => {
    const cas: [string, string][] = [...FLUX.flatMap((f) => MOTIFS_DU_GRAPHE.map((m): [string, string] => [f, m])), ['flux_inconnu', 'motif_inconnu'], ['', '']];
    for (const [f, m] of cas) {
      const p = phraseDeSuggestion(f, m, 4);
      assert.deepEqual(trouverMotsInterdits(`${p.titre} ${p.detail}`), [], `${f} / ${m} : ${p.titre} : ${p.detail}`);
    }
    for (const t of Object.values(SUGGESTIONS_TEXTES)) assert.ok(estSurPourEquipe(t), t);
  });

  it('le nombre, le singulier et le pluriel ; un sujet connu se dit en clair', () => {
    assert.equal(phraseDeSuggestion('flux_1', MOTIFS_DU_GRAPHE[0]!, 3).titre, '3 demandes ouvertes · Suivi de colis');
    assert.equal(phraseDeSuggestion('flux_1', MOTIFS_DU_GRAPHE[0]!, 1).titre, '1 demande ouverte · Suivi de colis');
    assert.equal(phraseDeSuggestion('flux_inconnu', 'motif_inconnu', 2).titre, '2 demandes ouvertes · un autre sujet');
  });
});

describe('suggestions rendues', () => {
  const criteres = criteresDuGroupe({ flux: 'flux_1', route: 'exception', motif: MOTIFS_DU_GRAPHE[0]! });
  it('une ligne par suggestion : nombre, phrase, lien vers les critères pré-remplis ; aucune suggestion : rien', () => {
    const html = renderToStaticMarkup(createElement(Suggestions, { suggestions: [{ criteres, cibles: 3 }] }));
    assert.match(html, /data-suggestion="3"/);
    assert.match(html, /3 demandes ouvertes · Suivi de colis/);
    const lien = lienDeSuggestion(criteres).replace(/&/g, '&amp;');
    assert.ok(html.includes(`href="${lien}"`), html);
    assert.deepEqual(trouverMotsInterdits(html.replace(/<[^>]*>/g, ' ').replace(/data-[a-z-]+="[^"]*"/g, '')), [], 'texte vu : mots de l\'équipe');
    assert.equal(renderToStaticMarkup(createElement(Suggestions, { suggestions: [] })), '');
  });
  it('le lien garde les critères existants : flux, ouvert, réponse, motif, exception ; rien d\'autre', () => {
    const p = new URL(lienDeSuggestion(criteres), 'http://x.test').searchParams;
    assert.deepEqual([...p.keys()].sort(), ['etat', 'exception', 'flux', 'motif', 'route', 'voir']);
    assert.deepEqual(criteres, { ...CRITERES_VIDES, flux: 'flux_1', etat: 'ouvert', route: 'exception', motif: MOTIFS_DU_GRAPHE[0], exception: 'oui' });
  });
});

describe('balises : aide et refus lisibles', () => {
  it('l\'aide liste les trois balises et ne promet plus « sans variable »', () => {
    for (const b of ['{prenom}', '{numero_commande}', '{numero_suivi}']) assert.ok(BALISES_AIDE.precision.includes(b), b);
    assert.doesNotMatch(`${BALISES_AIDE.libelle} ${BALISES_AIDE.precision}`, /sans variable/);
  });
  it('le formulaire utilise cette aide (plus de « sans variable »), le refus nouveau et la phrase de précision', () => {
    const src = readFileSync(new URL('../app/(app)/campagnes/campagne-client.tsx', import.meta.url), 'utf8');
    assert.match(src, /\{BALISES_AIDE\.libelle\}/);
    assert.match(src, /\{BALISES_AIDE\.precision\}/);
    assert.match(src, /refusCreation\(refus\)/);
    assert.doesNotMatch(src, /sans variable/);
  });
  it('envoi manuel coupé : le choix du type reste ouvert, seul le groupe du message se ferme', () => {
    const src = readFileSync(new URL('../app/(app)/campagnes/campagne-client.tsx', import.meta.url), 'utf8');
    const [types, suite] = [src.indexOf('<fieldset disabled={ferme || enCours}>'), src.indexOf('<fieldset className="rg-fieldset" disabled={bloque || enCours}>')];
    assert.ok(types > 0 && suite > types, 'deux groupes, le choix du type d\'abord');
    assert.equal(src.slice(types, suite).match(/type="radio" name="type"/g)?.length, 2);
    assert.match(src, /const ferme = raison !== null \|\| nombre === 0;/);
  });
  it('le refus nouveau a sa phrase ; un autre code s\'affiche tel quel', () => {
    assert.match(refusCreation('balise_interdite'), /\{prenom\}.*\{numero_commande\}.*\{numero_suivi\}/);
    assert.equal(refusCreation('selection_changee'), 'selection_changee');
    assert.deepEqual(Object.keys(REFUS_CREATION), ['balise_interdite']);
  });
});

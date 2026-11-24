// Tests des paramètres d'URL (node --test, lancés par `npm test` dans application/).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chaineFile, filtresDe, lireEtatAlertes, lireEtatExceptions, lireId, lireMessageTraitement, lireParametresFile } from './filtres.ts';

describe('paramètres de la file', () => {
  it('valeurs des listes fermées : lues', () => {
    const p = lireParametresFile({ periode: '30j', flux: 'flux_4', route: 'modele_brow_x', exception: 'oui', urgente: 'oui', avant: '120' });
    assert.deepEqual(p, { periode: '30j', flux: 'flux_4', route: 'modele_brow_x', exception: true, urgente: true, motif: null, regle: null, routeur: false, categorie: null, intention: null, exclusion: null, client: null, avant: 120 });
    assert.equal(chaineFile(p, 99), 'periode=30j&flux=flux_4&route=modele_brow_x&exception=oui&urgente=oui&avant=99');
  });

  it('toute autre valeur est ignorée et ne revient jamais dans un lien (aucune adresse, aucun texte)', () => {
    const p = lireParametresFile({ periode: 'cliente@example.test', flux: 'flux_9', route: 'DROP', exception: 'true', urgente: '1', avant: '-3', q: 'cliente@example.test' });
    assert.deepEqual(p, { periode: '7j', flux: null, route: null, exception: false, urgente: false, motif: null, regle: null, routeur: false, categorie: null, intention: null, exclusion: null, client: null, avant: null });
    assert.equal(chaineFile(p), 'periode=7j');
    assert.equal(lireParametresFile({}, 'jour').periode, 'jour');
  });

  it('valeur répétée : la première seulement', () => {
    assert.equal(lireParametresFile({ flux: ['flux_1', 'flux_2'] }).flux, 'flux_1');
  });

  it('période → début de la fenêtre', () => {
    const maintenant = new Date('2026-11-12T10:00:00Z');
    assert.deepEqual(filtresDe(lireParametresFile({ periode: 'tout' }), maintenant).depuis, null);
    assert.deepEqual(filtresDe(lireParametresFile({}), maintenant).depuis, new Date('2026-11-05T10:00:00Z'));
  });
});

describe('catégorie, intention, exclusion, client (lot L16)', () => {
  it('listes fermées lues, aller-retour par l\'URL (page suivante comprise), `ecartes` jamais passé à la requête des décisions', () => {
    const p = lireParametresFile({ categorie: 'sav_flux_1', intention: 'hors_perimetre', exclusion: 'spam', client: 'nouveau', periode: 'tout' });
    assert.deepEqual([p.categorie, p.intention, p.exclusion, p.client], ['sav_flux_1', 'hors_perimetre', 'spam', 'nouveau']);
    assert.equal(chaineFile(p, 7), 'periode=tout&categorie=sav_flux_1&intention=hors_perimetre&exclusion=spam&client=nouveau&avant=7');
    assert.deepEqual(lireParametresFile(Object.fromEntries(new URLSearchParams(chaineFile(p, 7)))), { ...p, avant: 7 });
    const f = filtresDe(p, new Date('2026-11-12T10:00:00Z'));
    assert.deepEqual([f.categorie, f.intention, f.exclusion, f.client], ['sav_flux_1', 'hors_perimetre', 'spam', 'nouveau']);
    const e = lireParametresFile({ categorie: 'ecartes' });
    assert.equal(e.categorie, 'ecartes');
    assert.equal(filtresDe(e, new Date()).categorie, null);
  });

  it('toute autre valeur est ignorée (aucune adresse ni texte dans un lien)', () => {
    const p = lireParametresFile({ categorie: 'cliente@example.test', intention: 'DROP', exclusion: 'exclusion_spam', client: 'oui' });
    assert.deepEqual([p.categorie, p.intention, p.exclusion, p.client], [null, null, null, null]);
    assert.equal(chaineFile(p), 'periode=7j');
  });
});

describe('motif et règle du canvas', () => {
  it('motif et règle du graphe : lus, et l\'aller-retour par l\'URL garde espaces, §, virgules, parenthèses et apostrophes', () => {
    const regle = '§4 point 7 (divergence_ab), §5.3 T9';
    const p = lireParametresFile({ motif: 't9_precision', regle });
    assert.equal(p.motif, 't9_precision');
    assert.equal(p.regle, regle);
    const relu = lireParametresFile(Object.fromEntries(new URLSearchParams(chaineFile(p))));
    assert.deepEqual(relu, p);
    const apostrophe = "spec silencieuse : le défaut sûr est l'humain";
    assert.equal(lireParametresFile(Object.fromEntries(new URLSearchParams(chaineFile(lireParametresFile({ regle: apostrophe }))))).regle, apostrophe);
    assert.deepEqual(filtresDe(p, new Date('2026-11-12T10:00:00Z')).motif, 't9_precision');
  });

  it('origine=routeur : lue, recopiée, passée au filtre ; toute autre valeur ignorée', () => {
    const p = lireParametresFile({ motif: 'categorie_inconnue', origine: 'routeur' });
    assert.equal(p.routeur, true);
    assert.equal(chaineFile(p), 'periode=7j&motif=categorie_inconnue&origine=routeur');
    assert.equal(filtresDe(p, new Date('2026-11-12T10:00:00Z')).routeur, true);
    assert.equal(lireParametresFile({ origine: 'executeur' }).routeur, false);
  });

  it('hors du graphe : ignorés, jamais recopiés dans un lien', () => {
    const p = lireParametresFile({ motif: 'cliente@example.test', regle: 'R0' });
    assert.equal(p.motif, null);
    assert.equal(p.regle, null);
    assert.equal(chaineFile(p), 'periode=7j');
  });
});

describe('ids', () => {
  it('id : entier positif dans les entiers de Postgres', () => {
    assert.equal(lireId('42'), 42);
    for (const v of [undefined, '', '0', '-1', '1.5', '1e3', '042', '2147483648', '99999999999', 'abc']) assert.equal(lireId(v), null, String(v));
    assert.equal(lireId('2147483647'), 2_147_483_647);
  });
});

describe('onglets et messages des gestes (lot L11)', () => {
  it('exceptions : « à traiter » par défaut, « toutes » seulement sur etat=toutes ; alertes : « non acquittées » par défaut, l\'ancien lien y mène aussi', () => {
    assert.equal(lireEtatExceptions({}), 'a_traiter');
    assert.equal(lireEtatExceptions({ etat: 'toutes' }), 'toutes');
    assert.equal(lireEtatExceptions({ etat: 'cliente@example.test' }), 'a_traiter');
    assert.equal(lireEtatAlertes({}), 'non_acquittees');
    assert.equal(lireEtatAlertes({ etat: 'non_acquittees' }), 'non_acquittees');
    assert.equal(lireEtatAlertes({ etat: 'toutes' }), 'toutes');
    assert.equal(lireEtatAlertes({ etat: ['toutes', 'x'] }), 'toutes');
    assert.equal(lireEtatAlertes({ etat: 'autre' }), 'non_acquittees');
  });

  it('message d\'une action : liste fermée, un code inconnu ou une adresse dans l\'URL n\'écrit rien', () => {
    assert.equal(lireMessageTraitement({ traitee: 'fait' })!.texte, 'Exception marquée traitée.');
    assert.equal(lireMessageTraitement({ traitee: 'inchange' })!.famille, 'etat-attention');
    assert.equal(lireMessageTraitement({ rouverte: 'fait' })!.texte, 'Exception rouverte : elle redevient à traiter.');
    assert.equal(lireMessageTraitement({ acquittee: 'fait' })!.texte, 'Alerte acquittée.');
    assert.deepEqual(lireMessageTraitement({ refus: 'pas_une_exception' }), { texte: 'Refusé : cette décision n\'est pas une exception à traiter.', famille: 'etat-echec' });
    assert.equal(lireMessageTraitement({ traitee: 'cliente@example.test' }), null);
    assert.equal(lireMessageTraitement({ refus: 'cliente@example.test' }), null);
    assert.equal(lireMessageTraitement({ refus: 'texte_vide' }), null, 'les refus propres au dossier gardent leur paragraphe');
    assert.equal(lireMessageTraitement({}), null);
  });
});

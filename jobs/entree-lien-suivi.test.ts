// T10 à T12 : lectures de commandeLue (lien et changement d'état daté), variables du rendu et modèles réels de templates/.
// Chemin réel : commandeLue -> router -> variablesMessage -> rendreMessageDe sur les fichiers de templates/. Données synthétiques.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ExpeditionFuturlog } from '../connectors/futurlog.ts';
import type { CommandeShopify } from '../connectors/shopify.ts';
import { ErreurModele, rendreMessage, VARIABLES_PERMISES, validerModele, lireMd, fichierMessage } from '../core/modeles.ts';
import { fusionnerObservation } from '../store/db.ts';
import { variablesMessage } from './brouillons.ts';
import { commandeLue } from './entree.ts';
import type { LecturesCommande } from './entree.ts';
import type { ContexteDecision } from './passage.ts';

const CLIENTE = 'cliente@exemple.test';
const MAINTENANT = new Date('2026-11-10T10:00:00Z'); // mardi 11 h à Paris
const LIEN = 'http://www.chronopost.fr/tracking-no-cms/suivi-page?listeNumerosLT=SUIVI0001';

const shopify = (): CommandeShopify => ({
  numero: '#15432', email: CLIENTE, creeeLe: '2026-11-08T10:00:00Z', annuleeLe: null, statutExpedition: 'FULFILLED', remboursement: false,
  articleRembourse: false, statutsRetours: [], codePostal: '75001', raisonSociale: null, prenom: 'Prénom', lignes: ['Produit fictif'],
});
const expedition = (codeEtat: number, urlSuivi: string | null = LIEN): ExpeditionFuturlog => ({
  numero: '#15432', etat: 'x', codeEtat, lignesCommande: [{ codeProduit: 'P1', quantite: 1 }],
  colis: [{ transporteur: 'CHR_STD', numeroSuivi: 'SUIVI0001', urlSuivi, dateExpedition: '2026-11-09', etat: 'x', codeEtat, lignes: [{ codeProduit: 'P1', quantite: 1 }] }],
});
const lectures = (p: Partial<LecturesCommande> = {}): LecturesCommande => ({
  numero: '#15432', shopify: shopify(), expeditions: [expedition(40)], erreurs: null, manqueParLignes: false, observation: null, demandeur: CLIENTE, autresLues: true, casEnregistre: false,
  maintenant: MAINTENANT, ...p,
});

describe('commandeLue : lien de suivi et changement d\'état daté', () => {
  it('colisSuivi reprend le n° de suivi et la TrackingUrl de chaque colis, sans les modifier', () => {
    const c = commandeLue(lectures());
    assert.deepEqual(c.colisSuivi, [{ numeroSuivi: 'SUIVI0001', url: LIEN }]);
    assert.deepEqual(commandeLue(lectures({ expeditions: [expedition(40, null)] })).colisSuivi, [{ numeroSuivi: 'SUIVI0001', url: null }]);
    assert.deepEqual(commandeLue(lectures({ expeditions: undefined })).colisSuivi, []);
  });

  it('changementEtatDate : faux à la première vue et tant que l\'état est celui de la première vue, vrai après un changement', () => {
    const vue = (etat: number) => ({ commande: '#15432', etat, colise: false });
    assert.equal(commandeLue(lectures({ observation: null })).changementEtatDate, false);
    const premiere = fusionnerObservation(null, vue(55), new Date('2026-11-09T09:00:00Z'));
    const memeEtat = { ancienne: premiere, nouvelle: fusionnerObservation(premiere, vue(55), MAINTENANT) };
    const c1 = commandeLue(lectures({ expeditions: [expedition(55)], observation: memeEtat }));
    assert.equal(c1.changementEtatDate, false);
    const avant = fusionnerObservation(null, vue(40), new Date('2026-11-09T09:00:00Z'));
    const change = { ancienne: avant, nouvelle: fusionnerObservation(avant, vue(55), MAINTENANT) };
    const c2 = commandeLue(lectures({ expeditions: [expedition(55)], observation: change }));
    assert.equal(c2.changementEtatDate, true);
    assert.equal(c2.immobileJO, 0);
    // le changement reste daté aux passages suivants
    const suivante = { ancienne: change.nouvelle, nouvelle: fusionnerObservation(change.nouvelle, vue(55), new Date('2026-11-11T10:00:00Z')) };
    assert.equal(commandeLue(lectures({ expeditions: [expedition(55)], observation: suivante, maintenant: new Date('2026-11-11T10:00:00Z') })).changementEtatDate, true);
  });
});

describe('variablesMessage et rendu des modèles réels', () => {
  const contexte = (colisSuivi: { numeroSuivi: string | null; url: string | null }[] | undefined): ContexteDecision =>
    ({ sortie: { prenom: null, variante: null, diagnostic: { numeroRetenu: '#15432' } }, commande: { carrierCode: 'CHR_STD', etatsColis: [40], colisSuivi }, entree: null }) as unknown as ContexteDecision;

  it('lien_suivi vient du même validateur que le routeur : lien conforme inséré tel quel, sinon absent', () => {
    assert.equal(variablesMessage(contexte([{ numeroSuivi: 'SUIVI0001', url: LIEN }])).lien_suivi, LIEN);
    assert.equal(variablesMessage(contexte([{ numeroSuivi: 'SUIVI0001', url: 'https://suivi.example/SUIVI0001' }])).lien_suivi, null);
    assert.equal(variablesMessage(contexte(undefined)).lien_suivi, null);
  });

  it('T11 et T12 : le lien est inséré tel quel, http compris, sans réécriture', () => {
    for (const code of ['T11', 'T12'] as const) {
      const r = rendreMessage(code, { prenom: null, numero_commande: '#15432', lien_suivi: LIEN });
      assert.ok(r.corps.includes(`${LIEN}.`), code);
      assert.ok(r.corps.startsWith('Bonjour,\n'), 'repli « Bonjour, » sans prénom');
      assert.ok(r.corps.includes('n° #15432'), code);
      assert.equal(r.fichier, fichierMessage(code));
      assert.ok(!r.corps.includes('{'), code);
    }
  });

  it('T11 et T12 sans lien : variable_manquante, jamais un texte sans lien', () => {
    for (const code of ['T11', 'T12'] as const) {
      assert.throws(() => rendreMessage(code, { numero_commande: '#15432', lien_suivi: null }), (e: unknown) => e instanceof ErreurModele && e.code === 'variable_manquante' && e.variables.includes('lien_suivi'));
    }
  });

  it('lien_suivi : seule une adresse http ou https sans accolade ni crochet est acceptée au rendu', () => {
    for (const lien of ['javascript:alert(1)', 'https://www.dhl.com/a b', 'https://www.dhl.com/{x}', 'https://www.dhl.com/[x]', 'www.dhl.com/x']) {
      assert.throws(() => rendreMessage('T11', { numero_commande: '#15432', lien_suivi: lien }), (e: unknown) => e instanceof ErreurModele && e.code === 'variable_invalide', lien);
    }
  });

  it('T10 : prénom et n° de commande, sans lien (une variable lien_suivi superflue ne change rien)', () => {
    const avec = rendreMessage('T10', { prenom: 'Camille', numero_commande: '#15432' });
    assert.ok(avec.corps.startsWith('Bonjour Camille,\n'));
    assert.ok(avec.corps.includes('Votre commande n° #15432 est actuellement en cours de préparation'));
    assert.equal(rendreMessage('T10', { prenom: null, numero_commande: '#15432', lien_suivi: LIEN }).corps.startsWith('Bonjour,\n'), true);
    assert.throws(() => rendreMessage('T10', { prenom: null, numero_commande: null }), (e: unknown) => e instanceof ErreurModele && e.code === 'variable_manquante');
  });

  it('variables permises et validation du contenu des trois modèles (aperçu de l\'application)', () => {
    assert.deepEqual(VARIABLES_PERMISES.T10, ['prenom', 'numero_commande']);
    assert.deepEqual(VARIABLES_PERMISES.T11, ['prenom', 'numero_commande', 'lien_suivi']);
    assert.deepEqual(VARIABLES_PERMISES.T12, ['prenom', 'numero_commande', 'lien_suivi']);
    for (const code of ['T10', 'T11', 'T12'] as const) assert.doesNotThrow(() => validerModele(code, lireMd(fichierMessage(code))), code);
  });
});

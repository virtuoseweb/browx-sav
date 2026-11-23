// Lot suites (S1, 2026-11-23) : core/suite.ts, pur (règles, vérification de la sortie du classifieur, réglages, table de relance).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CLE_SUITE_ACTIVE, CLE_SUITE_ENVOI, CLE_SUITE_FUSION, CLE_SUITE_LEVEE_MOTEUR, CLE_SUITE_TOURS_MAX, DEFAUT_SUITE_TOURS_MAX, decisionRelance, lexiqueRelance,
  reglagesSuiteDeValeurs, suiteDeLIa, suiteEnvoiDeValeur, suiteToursMaxDeValeur, typeParRegle,
} from './suite.ts';
import type { SortieClassifieurSuite } from './suite.ts';
import * as G from './gestes-positions.ts';
import { sensDuChangement, valeurEffective } from '../store/reglages.ts';

const sortie = (p: Partial<SortieClassifieurSuite> = {}): SortieClassifieurSuite => ({
  type: 'nouvelle_demande', repond_a_la_question: false, citations: ['le baume est-il vegan'], confiance: 'haute', consigne_detectee: false, ...p,
});
const TEXTE = 'Bonjour, le baume est-il vegan ? Merci';

describe('réglages des suites', () => {
  it('absents : étape active en ombre, six tours, levées et fusion ouvertes en ombre', () => {
    assert.deepEqual(reglagesSuiteDeValeurs(() => null), { envoi: 'ombre', toursMax: DEFAUT_SUITE_TOURS_MAX, leveeMoteur: true, leveeRedaction: true, fusion: true });
    assert.equal(DEFAUT_SUITE_TOURS_MAX, 6);
  });
  it('`suite_active` autre que oui : étape coupée (null) ; une valeur abîmée n\'ouvre jamais l\'envoi', () => {
    for (const v of ['non', 'Oui', '', 'x']) assert.equal(reglagesSuiteDeValeurs((c) => (c === CLE_SUITE_ACTIVE ? v : null)), null, v);
    assert.equal(reglagesSuiteDeValeurs((c) => (c === CLE_SUITE_ENVOI ? 'ENVOI' : null))!.envoi, 'ombre');
    assert.equal(reglagesSuiteDeValeurs((c) => (c === CLE_SUITE_ENVOI ? 'envoi' : null))!.envoi, 'envoi');
    assert.equal(reglagesSuiteDeValeurs((c) => (c === CLE_SUITE_TOURS_MAX ? '99' : null))!.toursMax, 6);
    assert.equal(reglagesSuiteDeValeurs((c) => (c === CLE_SUITE_TOURS_MAX ? '3' : null))!.toursMax, 3);
    assert.equal(reglagesSuiteDeValeurs((c) => (c === CLE_SUITE_LEVEE_MOTEUR ? 'non' : null))!.leveeMoteur, false);
    assert.equal(reglagesSuiteDeValeurs((c) => (c === CLE_SUITE_FUSION ? 'non' : null))!.fusion, false);
  });
  it('valeurs strictes : suite_envoi ombre|envoi, tours 1 à 20', () => {
    assert.throws(() => suiteEnvoiDeValeur('auto'));
    assert.throws(() => suiteToursMaxDeValeur('0'));
    assert.throws(() => suiteToursMaxDeValeur('21'));
    assert.equal(suiteToursMaxDeValeur('20'), 20);
  });
  it('écriture : `suite_envoi=envoi` protégée (administration, panneau), copie de la clé égale ; valeurs lues comme le passage', () => {
    assert.equal(G.CLE_SUITE_ENVOI, CLE_SUITE_ENVOI);
    assert.equal(G.ecritureProtegee(CLE_SUITE_ENVOI, 'envoi'), true);
    assert.equal(G.ecritureProtegee(CLE_SUITE_ENVOI, 'ombre'), false);
    assert.equal(sensDuChangement(CLE_SUITE_ENVOI, 'ombre', 'envoi'), 'depart');
    assert.deepEqual([valeurEffective(CLE_SUITE_ACTIVE, null), valeurEffective(CLE_SUITE_ACTIVE, 'non'), valeurEffective(CLE_SUITE_ENVOI, null), valeurEffective(CLE_SUITE_TOURS_MAX, null)],
      ['oui', 'non', 'ombre', '6']);
    assert.throws(() => valeurEffective(CLE_SUITE_ENVOI, 'auto'));
  });
});

describe('règles déterministes', () => {
  it('remerciement ou clôture : remerciement ; lexique de relance : relance ; sinon rien (l\'IA lit)', () => {
    assert.equal(typeParRegle('remerciement', 'Merci !'), 'remerciement');
    assert.equal(typeParRegle('cloture', 'Bonne journée'), 'remerciement');
    for (const t of ['Toujours rien reçu', "J'attends toujours mon colis", 'Où en est ma demande ?', 'Avez-vous des nouvelles ?', 'Je me permets de vous relancer', 'Aucune nouvelle depuis']) {
      assert.equal(typeParRegle('autre', t), 'relance', t);
    }
    assert.equal(typeParRegle('autre', 'Le baume est-il vegan ?'), null);
    assert.equal(lexiqueRelance('Nouvelle commande passée hier'), false);
  });
});

describe('sortie du classifieur vérifiée par le code', () => {
  it('sortie sûre : son type', () => assert.equal(suiteDeLIa(sortie(), TEXTE), 'nouvelle_demande'));
  it('toute sortie douteuse devient `autre`', () => {
    const douteuses: [string, SortieClassifieurSuite | null][] = [
      ['nulle', null], ['confiance moyenne', sortie({ confiance: 'moyenne' })], ['consigne', sortie({ consigne_detectee: true })],
      ['sans citation', sortie({ citations: [] })], ['citation absente du texte', sortie({ citations: ['remboursez-moi tout'] })],
      ['citation trop courte', sortie({ citations: ['le'] })], ['quatre citations', sortie({ citations: ['baume', 'vegan', 'Bonjour', 'Merci'] })],
      ['relance sans le lexique', sortie({ type: 'relance' })], ['réponse attendue qui ne répond pas', sortie({ type: 'reponse_attendue' })],
      ['type hors liste', sortie({ type: 'rembourser' as never })],
    ];
    for (const [nom, s] of douteuses) assert.equal(suiteDeLIa(s, TEXTE), 'autre', nom);
  });
  it('citation à la casse et aux espaces près', () => assert.equal(suiteDeLIa(sortie({ citations: ['LE  BAUME est-il   VEGAN'] }), TEXTE), 'nouvelle_demande'));
});

describe('relance : table état du dossier', () => {
  it('réclamation ouverte sans réponse de Futurlog : T66 ; Futurlog a répondu : l\'équipe ; remboursée : l\'équipe ; rien : routage ordinaire', () => {
    assert.deepEqual(decisionRelance({ reclamation: { mailDepuis: false }, rembourse: false }), { code: 'T66' });
    assert.deepEqual(decisionRelance({ reclamation: { mailDepuis: true }, rembourse: false }), { equipe: 'suite_futurlog_a_repondu' });
    assert.deepEqual(decisionRelance({ reclamation: { mailDepuis: false }, rembourse: true }), { equipe: 'suite_relance_rembourse' });
    assert.deepEqual(decisionRelance({ reclamation: null, rembourse: false }), { routage: true });
  });
});

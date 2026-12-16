// Lot suites (S1, 2026-11-23) : core/suite.ts, pur (règles, vérification de la sortie du classifieur, réglages, table de relance).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CLE_SUITE_ACTIVE, CLE_SUITE_ENVOI, CLE_SUITE_FUSION, CLE_SUITE_LEVEE_MOTEUR, CLE_SUITE_TOURS_MAX, DEFAUT_SUITE_TOURS_MAX, decisionRelance, lexiqueRelance,
  reglagesSuiteDeValeurs, suiteDeLIa, suiteEnvoiDeValeur, suiteToursMaxDeValeur, typeParRegle,
  CAUSES_AUTRE, CAUSES_AUTRE_LEVEES, TYPES_SUITE, causeDeRegle, causeLevee, ISSUES_LEVEE, lectureDeSuite, leveeDeRegle, regleSansCause, regleSuiteAutre,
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

// SUITE-AUTRE-OMBRE-1203 : cause du type `autre`, en code fermé. suiteDeLIa reste celle d'avant le lot (copie figée ci-dessous), sur une grille de sorties.
function suiteDeLIaAvant(s: SortieClassifieurSuite | null, texte: string): string {
  if (s === null || !(TYPES_SUITE as readonly string[]).includes(s.type)) return 'autre';
  if (s.consigne_detectee || s.confiance !== 'haute') return 'autre';
  const norme = (x: string): string => x.replace(/\s+/g, ' ').trim().toLowerCase();
  const t = norme(texte);
  if (s.citations.length === 0 || s.citations.length > 3 || !s.citations.every((c) => norme(c).length >= 3 && t.includes(norme(c)))) return 'autre';
  if (s.type === 'relance' && !lexiqueRelance(texte)) return 'autre';
  if (s.type === 'reponse_attendue' && !s.repond_a_la_question) return 'autre';
  return s.type;
}
describe('SUITE-AUTRE-OMBRE-1203 : cause du type autre', () => {
  it('suiteDeLIa inchangée : même type que la version d\'avant sur toute la grille, et égale au type de lectureDeSuite', () => {
    let n = 0;
    for (const type of [...TYPES_SUITE, 'rembourser' as never]) for (const confiance of ['haute', 'moyenne'] as const) for (const consigne_detectee of [false, true])
      for (const citations of [['le baume est-il vegan'], [], ['absent du texte'], ['le']]) for (const repond_a_la_question of [false, true])
        for (const texte of [TEXTE, 'Toujours rien reçu, le baume est-il vegan ?']) {
          const s = sortie({ type, confiance, consigne_detectee, citations, repond_a_la_question });
          assert.equal(suiteDeLIa(s, texte), suiteDeLIaAvant(s, texte), JSON.stringify(s));
          assert.equal(lectureDeSuite(s, texte).type, suiteDeLIa(s, texte));
          n += 1;
        }
    assert.equal(suiteDeLIa(null, TEXTE), suiteDeLIaAvant(null, TEXTE));
    assert.equal(n, 384, 'grille entière');
  });
  it('une cause par garde, null hors `autre`', () => {
    const cas: [string, SortieClassifieurSuite | null][] = [
      ['ia_absente', null], ['type_inconnu', sortie({ type: 'rembourser' as never })], ['consigne', sortie({ consigne_detectee: true })],
      ['confiance', sortie({ confiance: 'basse' })], ['confiance_moyenne', sortie({ confiance: 'moyenne' })],
      ['confiance', sortie({ confiance: 'moyenne', citations: [] })], ['confiance', sortie({ confiance: 'moyenne', type: 'relance' })],
      ['confiance_moyenne', sortie({ confiance: 'moyenne', type: 'reponse_attendue', repond_a_la_question: true })], ['confiance', sortie({ confiance: 'moyenne', type: 'reponse_attendue', repond_a_la_question: false })], ['confiance', sortie({ confiance: 'moyenne', type: 'remerciement' })], ['confiance_moyenne', sortie({ confiance: 'moyenne', type: 'autre' })], ['confiance', sortie({ confiance: 'basse', type: 'autre' })], ['citations', sortie({ citations: [] })], ['citations', sortie({ citations: ['absent du texte'] })],
      ['relance_hors_lexique', sortie({ type: 'relance' })], ['reponse_sans_question', sortie({ type: 'reponse_attendue' })], ['ia_autre', sortie({ type: 'autre' })],
    ];
    for (const [cause, s] of cas) assert.deepEqual(lectureDeSuite(s, TEXTE), { type: 'autre', cause }, cause);
    assert.deepEqual(lectureDeSuite(sortie(), TEXTE), { type: 'nouvelle_demande', cause: null });
    assert.deepEqual(lectureDeSuite(sortie({ type: 'reponse_attendue', repond_a_la_question: true }), TEXTE), { type: 'reponse_attendue', cause: null });
    assert.deepEqual([...CAUSES_AUTRE].sort(), [...new Set(cas.map(([c]) => c))].sort(), 'chaque cause du code fermé est atteinte');
  });
  it('double échec : une sortie `autre` qui échoue une garde porte la garde, jamais ia_autre (jamais levée)', () => {
    // POURQUOI-1216 : `autre` en confiance moyenne, citations tenues, est levé en ombre (confiance_moyenne, test ci-dessus) ; en confiance basse, jamais.
    const doubles: [string, Partial<SortieClassifieurSuite>][] = [
      ['consigne', { consigne_detectee: true }], ['confiance', { confiance: 'basse' }], ['citations', { citations: ['remboursez-moi tout'] }],
      ['citations', { citations: [] }], ['consigne', { consigne_detectee: true, confiance: 'basse' }],
    ];
    for (const [cause, p] of doubles) {
      const l = lectureDeSuite(sortie({ type: 'autre', ...p }), TEXTE);
      assert.deepEqual(l, { type: 'autre', cause }, JSON.stringify(p));
      assert.equal(causeLevee(l.cause), false);
    }
  });
  it('causes levées : les quatre lectures sûres seules', () => {
    assert.deepEqual([...CAUSES_AUTRE_LEVEES].sort(), ['confiance_moyenne', 'ia_autre', 'relance_hors_lexique', 'reponse_sans_question']);
    for (const c of CAUSES_AUTRE) assert.equal(causeLevee(c), CAUSES_AUTRE_LEVEES.includes(c), c);
    assert.equal(causeLevee(null), false);
    assert.equal(causeLevee(undefined), false);
  });
  it('marque de règle : relue, retirée, bornée à 200, jamais lue sur une règle ordinaire ou une cause hors code', () => {
    const r = regleSuiteAutre('ia_autre', '§3.1 A2, T1');
    assert.equal(r, 'suite_autre_ia_autre : §3.1 A2, T1');
    assert.equal(causeDeRegle(r), 'ia_autre');
    assert.equal(regleSansCause(r), '§3.1 A2, T1');
    assert.equal(regleSuiteAutre('consigne', 'x'.repeat(300)).length, 200);
    assert.equal(leveeDeRegle(r), null);
    const l = regleSuiteAutre('relance_hors_lexique', '§3.1 A2, T1', 'modele');
    assert.equal(l, 'suite_autre_relance_hors_lexique levee_modele : §3.1 A2, T1');
    assert.deepEqual([causeDeRegle(l), leveeDeRegle(l), regleSansCause(l)], ['relance_hors_lexique', 'modele', '§3.1 A2, T1']);
    for (const i of ISSUES_LEVEE) assert.equal(leveeDeRegle(regleSuiteAutre('ia_autre', 'x', i)), i);
    assert.equal(leveeDeRegle('suite_autre_consigne levee_modele : x'), null, 'cause non levable : jamais une levée');
    assert.equal(leveeDeRegle('suite_autre_ia_autre levee_inventee : x'), null);
    for (const ordinaire of ['§4 ligne réponse après un autre modèle', 'suite, invariant 2', 'suite_autre_inventee : x', 'piece_jointe_ignoree_en_ombre : a : b']) {
      assert.equal(causeDeRegle(ordinaire), null, ordinaire);
      assert.equal(regleSansCause(ordinaire), ordinaire);
    }
  });
});

// Agent interrogeable (lot IA-7) : réglages, quotas du jour de Paris, empreinte à clé et journal en codes. Le journal se relit sur une vraie base
// Postgres jetable (SAV_TEST_DATABASE_URL, locale seulement ; sans elle cette partie est sautée).
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import {
  JETONS_JOUR_DEFAUT, MODELE_AGENT_DEFAUT, QUESTIONS_JOUR_DEFAUT, agentActifDeValeur, comptesDuJour, empreinteQuestion, jetonsJourDeValeur, journaliserQuestion, jourDeParis,
  lireReglagesAgent, modeleAgentDeValeur, questionsJourDeValeur, quota,
} from './agent.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';

const ENV = { SAV_CLE_HACHAGE: 'cle-de-test-fictive-de-32-caracteres-au-moins' };

describe('agent : réglages et règles pures', () => {
  it('absent = coupé, Haiku 5.5, 30 questions, 1 000 000 jetons ; valeur inconnue = lève', () => {
    assert.equal(agentActifDeValeur(null), false);
    assert.equal(agentActifDeValeur('oui'), true);
    assert.throws(() => agentActifDeValeur('true'));
    assert.equal(modeleAgentDeValeur(null), MODELE_AGENT_DEFAUT);
    assert.equal(MODELE_AGENT_DEFAUT, 'claude-haiku-5-5');
    assert.throws(() => modeleAgentDeValeur('claude-opus-5-5'));
    assert.equal(questionsJourDeValeur(null), QUESTIONS_JOUR_DEFAUT);
    assert.equal(jetonsJourDeValeur(null), JETONS_JOUR_DEFAUT);
    for (const v of ['0', '-1', '01', '1.5', '501']) assert.throws(() => questionsJourDeValeur(v), v);
  });

  it('quota : personne d’abord, puis jetons de l’équipe ; la limite atteinte bloque', () => {
    const r = { questionsJour: 2, jetonsJour: 100 };
    assert.equal(quota(r, { questionsPersonne: 1, jetonsEquipe: 99 }), 'ok');
    assert.equal(quota(r, { questionsPersonne: 2, jetonsEquipe: 0 }), 'quota_personne');
    assert.equal(quota(r, { questionsPersonne: 0, jetonsEquipe: 100 }), 'quota_jetons');
  });

  it('jour de Paris : minuit de Paris, pas d’UTC', () => {
    assert.equal(jourDeParis(new Date('2026-11-12T22:59:00Z')), '2026-11-12');
    assert.equal(jourDeParis(new Date('2026-11-12T23:00:00Z')), '2026-11-13');
    assert.equal(jourDeParis(new Date('2026-07-12T22:00:00Z')), '2026-07-13');
  });

  it('empreinte de la question : HMAC à clé (différente d’un sha256 nu), stable, refusée sans clé', () => {
    const a = empreinteQuestion('Combien de colis ?', ENV);
    assert.match(a, /^[0-9a-f]{64}$/);
    assert.equal(a, empreinteQuestion('Combien de colis ?', ENV));
    assert.notEqual(a, empreinteQuestion('Combien de colis ?', { SAV_CLE_HACHAGE: 'autre-cle-de-test-fictive-de-32-caracteres' }));
    assert.throws(() => empreinteQuestion('x', {}));
    assert.throws(() => empreinteQuestion('x', { SAV_CLE_HACHAGE: 'REMPLACER_cle_de_hachage_suffisamment_longue' }));
  });
});

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
let base: Base;

describe('agent : journal et comptes sur base réelle', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate agent_questions, parametres restart identity cascade`;
  });
  after(async () => {
    await base?.sql.end();
  });

  const ligne = (auteur: string, jour: string, jetons: number) => ({
    auteur, jour, portee: 'boutique' as const, dossierId: null, modele: 'claude-sonnet-5-5' as const, tours: 2, jetonsEntree: jetons, jetonsSortie: 10,
    outils: ['segments' as const, 'repondre' as const], empreinte: empreinteQuestion('Combien de clientes ?', ENV), issue: 'repondu' as const,
  });

  it('journal relu : codes seulement, adresse en minuscules ; comptes du jour par personne et jetons de toute l’équipe', async () => {
    await journaliserQuestion(base.db, ligne(' Myriam@Equipe.test ', '2026-11-12', 1000));
    await journaliserQuestion(base.db, ligne('myriam@equipe.test', '2026-11-12', 500));
    await journaliserQuestion(base.db, ligne('cindy@equipe.test', '2026-11-12', 200));
    await journaliserQuestion(base.db, ligne('myriam@equipe.test', '2026-11-11', 9000));
    assert.deepEqual(await comptesDuJour(base.db, 'MYRIAM@equipe.test', '2026-11-12'), { questionsPersonne: 2, jetonsEquipe: 1730 });
    const [l] = await base.sql`select * from agent_questions order by id limit 1`;
    assert.equal(l!.auteur, 'myriam@equipe.test');
    assert.deepEqual(Object.keys(l!).sort(), ['auteur', 'cree_le', 'dossier_id', 'empreinte', 'id', 'issue', 'jetons_entree', 'jetons_sortie', 'jour', 'modele', 'outils', 'portee', 'tours']);
    assert.ok(!JSON.stringify(l).includes('Combien'));
  });

  it('contraintes SQL : outil hors liste, issue hors liste, portée demande sans dossier, empreinte non hexadécimale : refusés', async () => {
    const mauvais = [
      { ...ligne('a@equipe.test', '2026-11-12', 1), outils: ['rembourser'] },
      { ...ligne('a@equipe.test', '2026-11-12', 1), issue: 'ok' },
      { ...ligne('a@equipe.test', '2026-11-12', 1), portee: 'demande' },
      { ...ligne('a@equipe.test', '2026-11-12', 1), empreinte: 'Combien de clientes ?' },
      { ...ligne('a@equipe.test', '2026-11-12', 1), tours: 7 },
    ];
    for (const m of mauvais) await assert.rejects(() => journaliserQuestion(base.db, m as any), JSON.stringify(m).slice(0, 80));
  });

  it('lecture des réglages : illisible = coupé, plafonds à 0', async () => {
    await base.sql`insert into parametres (cle, valeur) values ('agent_actif', 'oui'), ('agent_questions_jour', '12')`;
    assert.deepEqual(await lireReglagesAgent(base.db), { actif: true, modele: 'claude-haiku-5-5', questionsJour: 12, jetonsJour: JETONS_JOUR_DEFAUT });
    await base.sql`update parametres set valeur = 'beaucoup' where cle = 'agent_questions_jour'`;
    assert.deepEqual(await lireReglagesAgent(base.db), { actif: false, modele: 'claude-haiku-5-5', questionsJour: 0, jetonsJour: 0 });
  });
});

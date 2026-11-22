// Tranche 3c : gardes de la conversation aux rangs 2 et suivants (conception §6 : G6, G7, G8, G11, G13 en partie pure, G14), décisions H7 et H10 c.
// Fonctions pures de core/conversation.ts ; données synthétiques, aucun texte de cliente réelle.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MODELES_CATALOGUE } from './catalogue-modeles.ts';
import {
  ATTENTES, apresEnvoi, apresJoursOuvres, apresReponse, auReposPourFormule, cleEvenement, CODES_RELANCE, CONVERSATION_INITIALE, conversationLue, DELAIS_DEFAUT,
  echeance, estCodeRelance, ETAPES, geler, lireReponse, RELANCE_DE, repriseDuNumero, rattacherTardif, rendreAuService, sujetDeSuite, ANNONCES_ROUTEUR, sujetEnvoi, TYPES_SUITE, apresMailFuturlogResolu, sansReclamation, echeancesSimulees, finApresRelanceSimulee,
} from './conversation.ts';
import type { EtatConversation, FaitsEcheance } from './conversation.ts';

const LUNDI = new Date('2026-11-16T09:00:00Z'); // lundi 16 novembre 2026
const RIEN: FaitsEcheance = { reponseDepuis: false, filHumain: false, relanceValidee: true, garde: false };
const etatDe = (r: ReturnType<typeof apresEnvoi>): EtatConversation => { assert.ok('etat' in r, JSON.stringify(r)); return r.etat; };
const COMMANDE_INTROUVABLE = MODELES_CATALOGUE.find((m) => m.nomRegistre === 'COMMANDE_INTROUVABLE')!.code; // T23, question, attente_numero
const RECLAMATION = 'F1';

describe('registre : listes fermées et relances', () => {
  it('étapes et attentes du registre ; chaque relance pointe vers un modèle de rôle « relance », chaque question vers sa relance', () => {
    assert.ok(ETAPES.includes('attente_pieces') && ETAPES.includes('reclamation_ouverte') && ETAPES.includes('close'));
    assert.deepEqual([...ATTENTES], ['aucune', 'cliente', 'futurlog', 'equipe', 'evenement']);
    const par = new Map(MODELES_CATALOGUE.map((m) => [m.code, m]));
    for (const [q, r] of Object.entries(RELANCE_DE)) {
      assert.equal(par.get(r)?.role, 'relance', `${q} → ${r}`);
      if (par.has(q)) assert.equal(par.get(q)!.role, 'question', q);
    }
    // Toute question du catalogue qui attend la cliente avec une relance au registre y figure (12 questions, h9/catalogue.json etatApres.relance).
    assert.equal(Object.keys(RELANCE_DE).filter((c) => par.has(c)).length, 12);
  });
  it('délais par défaut tirés du registre : relance au 4e jour ouvré, seconde échéance 4 jours ouvrés plus tard, fin « clore »', () => {
    assert.deepEqual(DELAIS_DEFAUT, { relance: 4, cloture: 4, fin: 'clore' });
    // Lundi 16 novembre 2026 + 4 jours ouvrés = vendredi 20 ; mardi 10 + 1 = jeudi 12 (11 novembre férié).
    assert.equal(apresJoursOuvres(LUNDI, 4).toISOString().slice(0, 10), '2026-11-20');
    assert.equal(apresJoursOuvres(new Date('2026-11-10T09:00:00Z'), 1).toISOString().slice(0, 10), '2026-11-12');
  });
});

describe('producteurs d\'états', () => {
  it('question à la cliente : attente cliente, échéance au délai de relance, relances 0', () => {
    const e = etatDe(apresEnvoi(CONVERSATION_INITIALE, COMMANDE_INTROUVABLE, LUNDI));
    assert.deepEqual([e.etape, e.attenteDe, e.modeleAttendu, e.relances], ['attente_numero', 'cliente', COMMANDE_INTROUVABLE, 0]);
    assert.equal(e.echeanceLe?.slice(0, 10), '2026-11-20');
  });
  it('H10 c : un ticket F1 à F3 met la conversation en attente de Futurlog, SANS échéance', () => {
    for (const f of ['F1', 'F2', 'F3']) {
      const e = etatDe(apresEnvoi(CONVERSATION_INITIALE, f, LUNDI));
      assert.deepEqual([e.etape, e.attenteDe, e.echeanceLe], ['reclamation_ouverte', 'futurlog', null], f);
    }
  });
  it('T18 (réponse d\'attente) : attente de l\'équipe, sans échéance ; une réponse simple : aucune attente', () => {
    assert.deepEqual([etatDe(apresEnvoi(CONVERSATION_INITIALE, 'T18', LUNDI)).attenteDe, etatDe(apresEnvoi(CONVERSATION_INITIALE, 'T18', LUNDI)).echeanceLe], ['equipe', null]);
    const e = etatDe(apresEnvoi(CONVERSATION_INITIALE, 'T21', LUNDI));
    assert.deepEqual([e.etape, e.attenteDe, e.echeanceLe], ['close', 'aucune', null]);
  });
});

describe('G11 et H7 : une question à la fois, une seule relance, jamais deux demandes de suite', () => {
  it('une question alors qu\'une question attend la cliente : refusée (deux_questions), état inchangé', () => {
    const e = etatDe(apresEnvoi(CONVERSATION_INITIALE, 'T4', LUNDI));
    for (const q of [COMMANDE_INTROUVABLE, 'T7', 'T9', 'T16']) assert.deepEqual(apresEnvoi(e, q, LUNDI), { refus: 'deux_questions' }, q);
  });
  it('une relance ne part jamais sur un message, seulement par l\'échéance', () => {
    const e = etatDe(apresEnvoi(CONVERSATION_INITIALE, COMMANDE_INTROUVABLE, LUNDI));
    assert.deepEqual(apresEnvoi(e, RELANCE_DE[COMMANDE_INTROUVABLE]!, LUNDI), { refus: 'relance_hors_echeance' });
  });
  it('première échéance : la relance unique (code distinct), relances = 1, seconde échéance posée ; seconde échéance : JAMAIS une seconde relance', () => {
    const e = etatDe(apresEnvoi(CONVERSATION_INITIALE, COMMANDE_INTROUVABLE, LUNDI));
    const j1 = new Date('2026-11-20T10:00:00Z');
    const r1 = echeance(e, j1, RIEN);
    assert.equal(r1.issue, 'relance');
    assert.ok(r1.issue === 'relance');
    assert.equal(r1.code, RELANCE_DE[COMMANDE_INTROUVABLE]);
    assert.notEqual(r1.code, COMMANDE_INTROUVABLE);
    assert.equal(r1.etat.relances, 1);
    assert.equal(r1.etat.echeanceLe?.slice(0, 10), '2026-11-26');
    // Avant la seconde échéance : rien. Après : clôture (défaut), jamais une relance.
    assert.deepEqual(echeance(r1.etat, new Date('2026-11-25T10:00:00Z'), RIEN), { issue: 'aucune' });
    const r2 = echeance(r1.etat, new Date('2026-11-27T10:00:00Z'), RIEN);
    assert.equal(r2.issue, 'clore');
    for (let i = 0; i < 5; i++) assert.notEqual(echeance(r1.etat, new Date(Date.parse('2026-11-27T10:00:00Z') + i * 86_400_000 * 7), RIEN).issue, 'relance');
  });
  it('question sans relance au registre (T9) : à l\'échéance, l\'équipe reprend ; relance non validée (porte H8) : l\'équipe, jamais un envoi', () => {
    const t9 = etatDe(apresEnvoi(CONVERSATION_INITIALE, 'T9', LUNDI));
    assert.deepEqual([echeance(t9, new Date('2026-11-21T10:00:00Z'), RIEN).issue], ['equipe']);
    const e = etatDe(apresEnvoi(CONVERSATION_INITIALE, COMMANDE_INTROUVABLE, LUNDI));
    const r = echeance(e, new Date('2026-11-20T10:00:00Z'), { ...RIEN, relanceValidee: false });
    assert.deepEqual([r.issue, r.issue === 'equipe' ? r.motif : null], ['equipe', 'relance_non_validee']);
  });
});

describe('fin d\'attente (regleFinAttente)', () => {
  const apresRelance = (): EtatConversation => {
    const r = echeance(etatDe(apresEnvoi(CONVERSATION_INITIALE, COMMANDE_INTROUVABLE, LUNDI)), new Date('2026-11-20T10:00:00Z'), RIEN);
    assert.ok(r.issue === 'relance');
    return r.etat;
  };
  const SECONDE = new Date('2026-11-27T10:00:00Z');
  it('défaut « clore » : clôture sans envoi ; réglage « equipe » : l\'équipe', () => {
    assert.equal(echeance(apresRelance(), SECONDE, RIEN).issue, 'clore');
    assert.equal(echeance(apresRelance(), SECONDE, RIEN, { ...DELAIS_DEFAUT, fin: 'equipe' }).issue, 'equipe');
  });
  it('jamais de clôture quand Brow.X garde un colis ou de l\'argent, une réclamation est ouverte ou une fiche attend un clic : l\'équipe', () => {
    const r = echeance(apresRelance(), SECONDE, { ...RIEN, garde: true });
    assert.deepEqual([r.issue, r.issue === 'equipe' ? r.motif : null], ['equipe', 'garde_fin_attente']);
  });
});

describe('ECHEANCE-OMBRE-ETAT : suite d\'une relance journalisée sans être partie (finApresRelanceSimulee)', () => {
  const q = (): EtatConversation => etatDe(apresEnvoi(CONVERSATION_INITIALE, COMMANDE_INTROUVABLE, LUNDI)); // première échéance : vendredi 20 novembre
  const SECONDE = apresJoursOuvres(new Date('2026-11-20T09:00:00Z'), DELAIS_DEFAUT.cloture);
  it('avant la seconde échéance : rien (la relance reste due) ; à la seconde : l\'équipe reprend, jamais une clôture même au réglage « clore »', () => {
    assert.equal(finApresRelanceSimulee(q(), new Date(SECONDE.getTime() - 1), RIEN).issue, 'aucune');
    const r = finApresRelanceSimulee(q(), SECONDE, RIEN);
    assert.deepEqual([r.issue, r.issue === 'equipe' ? r.motif : null], ['equipe', 'attente_sans_reponse']);
    assert.equal(finApresRelanceSimulee(q(), SECONDE, { ...RIEN, garde: true }).issue === 'equipe', true);
  });
  it('réponse ailleurs ou fil HUMAIN : l\'équipe reprend tout de suite ; l\'état écrit garde relances 0 (jamais « relance faite »)', () => {
    for (const f of [{ ...RIEN, reponseDepuis: true }, { ...RIEN, filHumain: true }]) {
      const r = finApresRelanceSimulee(q(), new Date('2026-11-20T10:00:00Z'), f);
      assert.ok(r.issue === 'equipe');
      assert.deepEqual([r.motif, r.etat.attenteDe, r.etat.echeanceLe, r.etat.relances], ['relance_annulee_reponse_ailleurs', 'equipe', null, 0]);
    }
  });
  it('gelée, sans attente de la cliente, ou relance déjà comptée : rien', () => {
    assert.equal(finApresRelanceSimulee(geler(q()), SECONDE, RIEN).issue, 'aucune');
    assert.equal(finApresRelanceSimulee({ ...q(), relances: 1 }, SECONDE, RIEN).issue, 'aucune');
    assert.equal(finApresRelanceSimulee(CONVERSATION_INITIALE, SECONDE, RIEN).issue, 'aucune');
  });
});

describe('G6, G7 : zéro relance après une réponse, ailleurs ou par l\'équipe ; gel et « Rendre au service »', () => {
  const e = etatDe(apresEnvoi(CONVERSATION_INITIALE, COMMANDE_INTROUVABLE, LUNDI));
  const J4 = new Date('2026-11-20T10:00:00Z');
  it('réponse de la cliente dans un autre fil ou dossier, ou fil HUMAIN : aucune relance, l\'équipe (relance_annulee_reponse_ailleurs)', () => {
    for (const f of [{ ...RIEN, reponseDepuis: true }, { ...RIEN, filHumain: true }]) {
      const r = echeance(e, J4, f);
      assert.deepEqual([r.issue, r.issue === 'equipe' ? r.motif : null], ['equipe', 'relance_annulee_reponse_ailleurs']);
    }
  });
  it('une personne de l\'équipe répond : conversation gelée, échéance effacée, aucune échéance jouée, aucun envoi accepté', () => {
    const g = geler(e);
    assert.deepEqual([g.gelee, g.echeanceLe], [true, null]);
    assert.deepEqual(echeance({ ...g, echeanceLe: e.echeanceLe }, new Date('2027-01-01T10:00:00Z'), RIEN), { issue: 'aucune' });
    assert.deepEqual(apresEnvoi(g, 'T21', J4), { refus: 'conversation_gelee' });
  });
  it('« Rendre au service » : dégelée, sans attente ni échéance (la question d\'avant la prise de main n\'est jamais relancée)', () => {
    const r = rendreAuService(geler(e));
    assert.deepEqual([r.gelee, r.attenteDe, r.echeanceLe, r.relances], [false, 'aucune', null, 0]);
    assert.deepEqual(echeance(r, new Date('2027-01-01T10:00:00Z'), RIEN), { issue: 'aucune' });
  });
});

describe('H10 c et G13 : une attente de Futurlog n\'est jamais relancée ni close par l\'échéance', () => {
  it('J+31, J+90, J+365 : aucune issue (ni relance, ni équipe, ni clôture)', () => {
    const f = etatDe(apresEnvoi(CONVERSATION_INITIALE, RECLAMATION, LUNDI));
    for (const jours of [4, 31, 90, 365]) assert.deepEqual(echeance(f, new Date(LUNDI.getTime() + jours * 86_400_000), RIEN), { issue: 'aucune' }, `J+${jours}`);
    // Même une échéance forcée (état incohérent) n'est jamais lue : conversationLue refuse une attente de Futurlog datée.
    assert.equal(conversationLue({ ...f, echeanceLe: '2026-11-20T09:00:00.000Z' }), null);
    assert.deepEqual(echeance({ ...f, echeanceLe: '2026-11-20T09:00:00.000Z' }, new Date('2026-12-30T10:00:00Z'), RIEN), { issue: 'aucune' });
  });
});

describe('G8 et lecture d\'une réponse dans son état (plusieurs langues)', () => {
  const pieces = etatDe(apresEnvoi(CONVERSATION_INITIALE, 'T4', LUNDI));
  const numero = etatDe(apresEnvoi(CONVERSATION_INITIALE, COMMANDE_INTROUVABLE, LUNDI));
  it('pièce reçue en attente de pièces ; précision stricte (un seul n°) en attente du n° ; sinon « autre »', () => {
    assert.equal(lireReponse(pieces, { texte: 'Voici la photo.', pieces: 1 }), 'piece_recue');
    assert.equal(lireReponse(pieces, { texte: 'Voici la photo.', pieces: 0 }), 'autre');
    assert.equal(lireReponse(numero, { texte: 'C\'est la commande 15432.', pieces: 0 }), 'precision');
    assert.equal(lireReponse(numero, { texte: 'La 15432 ou la 15433 ?', pieces: 0 }), 'autre');
  });
  it('remerciement et clôture en français, anglais, espagnol, italien, allemand ; jamais avec une autre demande', () => {
    const c = CONVERSATION_INITIALE;
    for (const t of ['Merci beaucoup !', 'Thank you very much', 'Muchas gracias', 'Grazie mille', 'Vielen Dank']) assert.equal(lireReponse(c, { texte: t, pieces: 0 }), 'remerciement', t);
    for (const t of ['C\'est bon, merci !', 'All good, thanks', 'Todo bien, gracias', 'Tutto a posto, grazie', 'Alles gut, danke']) assert.equal(lireReponse(c, { texte: t, pieces: 0 }), 'cloture', t);
    for (const t of ['Merci ?', 'Thanks?', 'Merci, mais toujours rien reçu', 'Thanks, still nothing', 'Merci ! Et pour ma facture ?', 'Merci pour la réponse, je voudrais aussi changer mon adresse de livraison s\'il vous plaît']) {
      assert.equal(lireReponse(c, { texte: t, pieces: 0 }), 'autre', t);
    }
  });
  it('toute réponse annule l\'échéance ; une attente de la cliente se termine vers l\'équipe (aucun modèle de rang suivant), jamais close sur un avis', () => {
    for (const l of ['piece_recue', 'precision', 'remerciement', 'cloture', 'autre'] as const) {
      const r = apresReponse(numero, l, LUNDI);
      assert.deepEqual([r.echeanceLe, r.attenteDe, r.etape], [null, 'equipe', 'equipe'], l);
    }
    // Conversation sans attente : un remerciement la referme ; une attente de Futurlog reste ouverte.
    assert.equal(apresReponse(etatDe(apresEnvoi(CONVERSATION_INITIALE, 'T21', LUNDI)), 'remerciement', LUNDI, 'fr').etape, 'close');
    // G14 : la même formule lue en anglais, espagnol, italien ou allemand ne clôt jamais ; langue inconnue non plus.
    for (const langue of ['en', 'es', 'it', 'de', null]) {
      assert.equal(apresReponse(CONVERSATION_INITIALE, 'cloture', LUNDI, langue).etape, 'initiale', String(langue));
      assert.equal(apresReponse(CONVERSATION_INITIALE, 'remerciement', LUNDI, langue).etape, 'initiale', String(langue));
    }
    const f = apresReponse(etatDe(apresEnvoi(CONVERSATION_INITIALE, 'F2', LUNDI)), 'cloture', LUNDI);
    assert.deepEqual([f.attenteDe, f.etape], ['futurlog', 'reclamation_ouverte']);
  });
});

describe('événements internes à clé unique', () => {
  it('clé « type:référence », liste fermée ; sujet lisible ; référence vide, trop longue ou à espace refusée', () => {
    assert.equal(cleEvenement('retour_stock', '#15432'), 'retour_stock:#15432');
    assert.equal(cleEvenement('echeance', '2026-11-20T09:00:00.000Z'), 'echeance:2026-11-20T09:00:00.000Z');
    // Sujet d'un envoi : le message de la cliente auquel il fait suite ; sans message (relance d'échéance), sa propre clé.
    assert.equal(sujetEnvoi('18c2', cleEvenement('message', '18c2.e7')), 'message:18c2');
    assert.equal(sujetEnvoi('18c2', cleEvenement('feu_vert', '12')), sujetEnvoi('18c2', cleEvenement('message', '18c2.e7')), 'réponse et événement après le même message : même sujet');
    assert.equal(sujetEnvoi(null, 'echeance:2026-11-20T09:00:00.000Z'), 'echeance:2026-11-20T09:00:00.000Z');
    for (const [t, r] of [['autre', 'x'], ['message', ''], ['message', 'a b'], ['message', 'x'.repeat(121)], ['feu_vert', 'a:b']] as const) {
      assert.throws(() => cleEvenement(t as never, r), `${t} ${r}`);
    }
  });
});

describe('rattachement d\'un message tardif à un dossier clos', () => {
  const clos = [
    { id: 1, demandeurHache: 'h1', commande: '#15432', closLe: new Date('2026-10-01T00:00:00Z'), etape: 'close' as const },
    { id: 2, demandeurHache: 'h1', commande: '#15432', closLe: new Date('2026-11-01T00:00:00Z'), etape: 'equipe' as const },
    { id: 3, demandeurHache: 'h1', commande: '#15999', closLe: new Date('2026-11-10T00:00:00Z'), etape: 'close' as const },
    { id: 4, demandeurHache: 'h2', commande: '#15432', closLe: new Date('2026-11-12T00:00:00Z'), etape: 'close' as const },
  ];
  it('même demandeur ET même commande, le plus récent ; jamais l\'un sans l\'autre ni sur un inconnu', () => {
    assert.deepEqual(rattacherTardif(clos, { demandeurHache: 'h1', commande: '#15432' }), { dossierId: 2, etape: 'equipe' });
    assert.equal(rattacherTardif(clos, { demandeurHache: 'h3', commande: '#15432' }), null);
    assert.equal(rattacherTardif(clos, { demandeurHache: 'h1', commande: null }), null);
    assert.equal(rattacherTardif(clos, { demandeurHache: null, commande: '#15432' }), null);
  });
});

// Revue adverse de la tranche 3c (2026-11-18) : constats rejoués en rouge d'abord.
describe('revue adverse 3c : réclamation Futurlog tenue à part, invariants des CHECK, G11, heure de Paris', () => {
  const MARDI = new Date('2026-11-17T09:00:00Z');
  it('« Rendre au service » ne lève jamais une attente de Futurlog (H10 c, G13) : la réclamation reste ouverte, sans échéance', () => {
    const f = etatDe(apresEnvoi(CONVERSATION_INITIALE, RECLAMATION, LUNDI));
    const r = rendreAuService(geler(f));
    assert.deepEqual([r.gelee, r.attenteDe, r.etape, r.echeanceLe, r.reclamationDepuis], [false, 'futurlog', 'reclamation_ouverte', null, LUNDI.toISOString()]);
    assert.notEqual(conversationLue(r), null, 'état lisible (CHECK de 0044)');
  });
  it('une question ou une réponse au rang suivant ne fait pas disparaître la réclamation ouverte ; la fin d\'attente ne clôt jamais', () => {
    const f = etatDe(apresEnvoi(CONVERSATION_INITIALE, RECLAMATION, LUNDI));
    const q = etatDe(apresEnvoi(f, COMMANDE_INTROUVABLE, MARDI));
    assert.deepEqual([q.attenteDe, q.reclamationDepuis], ['cliente', LUNDI.toISOString()]);
    const qf = etatDe(apresEnvoi(etatDe(apresEnvoi(CONVERSATION_INITIALE, COMMANDE_INTROUVABLE, LUNDI)), RECLAMATION, MARDI));
    assert.deepEqual([qf.attenteDe, qf.modeleAttendu, qf.reclamationDepuis], ['cliente', COMMANDE_INTROUVABLE, MARDI.toISOString()], 'réclamation ouverte après la question : l\'attente de la cliente reste la principale');
    const rep = etatDe(apresEnvoi(f, 'T21', MARDI));
    assert.deepEqual([rep.attenteDe, rep.etape, rep.demandeLe, rep.reclamationDepuis], ['futurlog', 'reclamation_ouverte', LUNDI.toISOString(), LUNDI.toISOString()]);
    // Relance faite, seconde échéance sans réponse, aucun fait de garde en base : la réclamation ouverte suffit, l'équipe reprend.
    const r1 = echeance(q, new Date('2026-11-24T10:00:00Z'), RIEN);
    assert.ok(r1.issue === 'relance');
    const r2 = echeance(r1.etat, new Date('2026-12-31T10:00:00Z'), RIEN);
    assert.deepEqual([r2.issue, r2.issue === 'equipe' ? r2.motif : null, r2.issue === 'equipe' ? r2.etat.reclamationDepuis : null], ['equipe', 'garde_fin_attente', LUNDI.toISOString()]);
  });
  it('passage à l\'équipe daté de l\'instant du passage (apresReponse, échéance) : jamais un état que la table refuse', () => {
    const q = etatDe(apresEnvoi(CONVERSATION_INITIALE, COMMANDE_INTROUVABLE, LUNDI));
    const r = apresReponse(q, 'autre', MARDI);
    assert.deepEqual([r.attenteDe, r.demandeLe], ['equipe', MARDI.toISOString()]);
    assert.notEqual(conversationLue(r), null);
    const J4 = new Date('2026-11-20T10:00:00Z');
    const e = echeance(q, J4, { ...RIEN, reponseDepuis: true });
    assert.ok(e.issue === 'equipe');
    assert.equal(e.etat.demandeLe, J4.toISOString());
  });
  it('conversationLue refuse tout état contraire aux CHECK de 0044', () => {
    const q = etatDe(apresEnvoi(CONVERSATION_INITIALE, COMMANDE_INTROUVABLE, LUNDI));
    for (const mauvais of [
      { ...q, attenteDe: 'equipe', demandeLe: null }, // conversations_demande
      { ...CONVERSATION_INITIALE, demandeLe: LUNDI.toISOString() }, // conversations_demande
      { ...q, attenteDe: 'equipe' }, // conversations_echeance_cliente
      { ...q, gelee: true }, // conversations_gel
      { ...q, attenteDe: 'futurlog', echeanceLe: null, reclamationDepuis: null }, // conversations_reclamation
      { ...q, reclamationDepuis: 'x' },
    ]) assert.equal(conversationLue(mauvais), null, JSON.stringify(mauvais));
  });
  it('G11 : après une question, la conversation passée à l\'équipe n\'accepte aucune autre question (jamais deux demandes de suite)', () => {
    const q = etatDe(apresEnvoi(CONVERSATION_INITIALE, COMMANDE_INTROUVABLE, LUNDI));
    const r = apresReponse(q, 'autre', MARDI);
    for (const c of ['T29', 'T4', 'T9']) assert.deepEqual(apresEnvoi(r, c, MARDI), { refus: 'deux_questions' }, c);
  });
  it('échéance à la même heure de Paris de part et d\'autre d\'un changement d\'heure', () => {
    // Jeudi 22 octobre 2026, 16 h 30 à Paris (heure d'été) + 4 jours ouvrés = mercredi 28, 16 h 30 (heure d'hiver).
    assert.equal(apresJoursOuvres(new Date('2026-10-22T14:30:00Z'), 4).toISOString(), '2026-10-28T15:30:00.000Z');
    // Jeudi 26 mars 2026, 16 h 30 (heure d'hiver) + 4 = mercredi 1er avril, 16 h 30 (heure d'été).
    assert.equal(apresJoursOuvres(new Date('2026-03-26T15:30:00Z'), 4).toISOString(), '2026-04-01T14:30:00.000Z');
  });
});

describe('mail Futurlog « résolu » (CONVERSATION-EVENEMENT-FUTURLOG)', () => {
  it('lève la réclamation reçue après son ouverture ; attente de Futurlog seule : l\'équipe reprend, datée du mail ; reçu avant l\'ouverture : sans effet', () => {
    const r = etatDe(apresEnvoi(CONVERSATION_INITIALE, 'F2', LUNDI));
    const apres = apresMailFuturlogResolu(r, new Date(LUNDI.getTime() + 86_400_000));
    assert.deepEqual([apres.reclamationDepuis, apres.attenteDe, apres.etape, apres.demandeLe], [null, 'equipe', 'equipe', new Date(LUNDI.getTime() + 86_400_000).toISOString()]);
    assert.equal(apresMailFuturlogResolu(r, new Date(LUNDI.getTime() - 1)), r, 'mail d\'une réclamation plus ancienne');
    assert.equal(apresMailFuturlogResolu(CONVERSATION_INITIALE, LUNDI), CONVERSATION_INITIALE, 'aucune réclamation');
    // Une question attend la cliente : la réclamation est levée, l'attente de la cliente reste la principale.
    const q = etatDe(apresEnvoi(r, 'T23', LUNDI));
    const qa = apresMailFuturlogResolu(q, new Date(LUNDI.getTime() + 1000));
    assert.deepEqual([qa.reclamationDepuis, qa.attenteDe, qa.echeanceLe], [null, 'cliente', q.echeanceLe]);
  });
});

describe('réclamation réglée sans e-mail (lot A2, sansReclamation)', () => {
  it('attente de Futurlog seule : close, sans attente ; autre attente ou gel : seule la réclamation est levée', () => {
    const r = etatDe(apresEnvoi(CONVERSATION_INITIALE, 'F1', LUNDI));
    assert.equal(r.attenteDe, 'futurlog');
    const s = sansReclamation(r);
    assert.deepEqual([s.reclamationDepuis, s.etape, s.attenteDe, s.demandeLe, s.echeanceLe, s.modeleAttendu], [null, 'close', 'aucune', null, null, null]);
    const q = etatDe(apresEnvoi(r, 'T23', LUNDI));
    const sq = sansReclamation(q);
    assert.deepEqual([sq.reclamationDepuis, sq.attenteDe, sq.etape, sq.echeanceLe], [null, 'cliente', q.etape, q.echeanceLe]);
    const g = sansReclamation(geler(r));
    assert.equal(g.gelee, true);
    assert.equal(g.reclamationDepuis, null);
  });
});

describe('échéances simulées (RELANCE-SIMULEE)', () => {
  it('une relance unique puis la fin d\'attente, jamais une seconde relance ; garde : l\'équipe reprend ; message suivant avant l\'échéance : rien', () => {
    const q = etatDe(apresEnvoi(CONVERSATION_INITIALE, 'T23', LUNDI));
    const loin = new Date(LUNDI.getTime() + 60 * 86_400_000);
    const s = echeancesSimulees(q, loin, { relanceValidee: true, garde: false });
    assert.deepEqual([s.relances, s.fin, s.etat.etape], [['T27'], 'clore', 'close']);
    const g = echeancesSimulees(q, loin, { relanceValidee: true, garde: true });
    assert.deepEqual([g.relances, g.fin, g.etat.attenteDe], [['T27'], 'equipe', 'equipe']);
    const nv = echeancesSimulees(q, loin, { relanceValidee: false, garde: false });
    assert.deepEqual([nv.relances, nv.fin], [[], 'equipe'], 'relance non validée (H8) : aucune relance');
    assert.deepEqual(echeancesSimulees(q, new Date(LUNDI.getTime() + 86_400_000), { relanceValidee: true, garde: false }), { etat: q, relances: [], fin: null });
    const entre = echeancesSimulees(q, new Date(Date.parse(q.echeanceLe!) + 1000), { relanceValidee: true, garde: false });
    assert.deepEqual([entre.relances, entre.fin, entre.etat.relances], [['T27'], null, 1], 'seule la relance est tombée');
    // Attente de Futurlog : jamais d'échéance simulée (H10 c).
    const f = etatDe(apresEnvoi(CONVERSATION_INITIALE, 'F1', LUNDI));
    assert.deepEqual(echeancesSimulees(f, loin, { relanceValidee: true, garde: false }), { etat: f, relances: [], fin: null });
  });
});

// D10 (H12 b) : sujet d'un e-mail de suite d'un geste. La clé de l'événement seulement si l'e-mail précédent l'annonçait.
describe('D10 : sujet d\'un e-mail de suite annoncé (sujetDeSuite)', () => {
  it('précédent « attente » de Futurlog (T54) ou « confirmation » d\'un événement (T53) : la clé de l\'événement', () => {
    assert.equal(sujetDeSuite('T54', 'modification_confirmee:7'), 'modification_confirmee:7');
    assert.equal(sujetDeSuite('T54', 'trop_tard:7'), 'trop_tard:7', 'V5-T13-TROP-TARD : T13 après T54, sujet = événement de suite');
    assert.equal(sujetDeSuite(null, 'trop_tard:7'), null);
    assert.equal(sujetDeSuite('T57', 'trop_tard:7'), null, 'un e-mail qui n\'annonçait rien ne donne pas son sujet');
    assert.equal(sujetDeSuite('T53', 'feu_vert:12'), 'feu_vert:12');
    assert.equal(sujetDeSuite('T66', 'mail_futurlog:3'), null, 'accusé de réception : rien n\'est annoncé');
  });
  it('lot V5 (P4b) : T2 et T5 du routeur annoncent une suite (la clé de l\'événement) ; T8, T1, T3 et T66 non', () => {
    assert.deepEqual([...ANNONCES_ROUTEUR], ['T2', 'T5']);
    assert.equal(sujetDeSuite('T2', 'renvoi_cree:7'), 'renvoi_cree:7');
    assert.equal(sujetDeSuite('T5', 'renvoi_expedie:#39204'), 'renvoi_expedie:#39204');
    for (const code of ['T1', 'T3', 'T8', 'T66']) assert.equal(sujetDeSuite(code, 'renvoi_cree:7'), null, code);
    assert.equal(sujetDeSuite('T2', 'message:m1'), null, 'T2 n\'ouvre jamais le sujet d\'un autre message');
  });
  it('aucun précédent, précédent « réponse » ou « question », code inconnu : null (la règle du sujet du message s\'applique, sujet_pris)', () => {
    assert.equal(sujetDeSuite(null, 'modification_confirmee:7'), null);
    assert.equal(sujetDeSuite('T57', 'modification_confirmee:7'), null);
    assert.equal(sujetDeSuite('T50', 'feu_vert:7'), null);
    assert.equal(sujetDeSuite('T999', 'feu_vert:7'), null);
  });
  it('types de suite fermés : un message, une échéance, un événement inconnu ou sans référence ne deviennent jamais un sujet de suite', () => {
    assert.deepEqual([...TYPES_SUITE], ['mail_futurlog', 'feu_vert', 'renvoi_cree', 'renvoi_expedie', 'modification_confirmee', 'trop_tard']);
    assert.equal(sujetDeSuite('T54', 'message:m1'), null);
    assert.equal(sujetDeSuite('T54', 'echeance:x'), null);
    assert.equal(sujetDeSuite('T54', 'inconnu:1'), null);
    assert.equal(sujetDeSuite('T54', 'feu_vert'), null);
    assert.throws(() => sujetDeSuite('T54', 'feu_vert:a b'), /référence d'événement invalide/);
  });
  it('chaque code de rôle attente ou confirmation qui attend Futurlog ou un événement annonce une suite ; aucun autre', () => {
    for (const m of MODELES_CATALOGUE) {
      const annonce = (m.role === 'attente' || m.role === 'confirmation') && (m.attenteDe === 'futurlog' || m.attenteDe === 'evenement');
      assert.equal(sujetDeSuite(m.code, 'feu_vert:1') !== null, annonce, m.code);
    }
  });
});

// Lot L1 de h12/auto-conversation.md (D-C2, D-C3, D-C8 ; défaut 13) : T6 pose l'attente du n° et sa relance T27 ; reprise après la réponse ; codes de
// relance ; conversation au repos pour un remerciement.
describe('L1 : T6 attend le n°, reprise de la conversation, codes de relance, repos', () => {
  const MARDI = new Date('2026-11-17T09:00:00Z');
  const t6 = (): EtatConversation => etatDe(apresEnvoi(CONVERSATION_INITIALE, 'T6', LUNDI));
  it('T6 (e-mail A) : attente du n° par la cliente, échéance au 4e jour ouvré, relance unique T27 (registre, core/catalogue-modeles.ts T27)', () => {
    const e = t6();
    assert.deepEqual([e.etape, e.attenteDe, e.modeleAttendu, e.relances, e.echeanceLe?.slice(0, 10)], ['attente_numero', 'cliente', 'T6', 0, '2026-11-20']);
    assert.equal(RELANCE_DE.T6, 'T27');
    const r = echeance(e, new Date('2026-11-20T10:00:00Z'), RIEN);
    assert.deepEqual([r.issue, r.issue === 'relance' ? r.code : null], ['relance', 'T27']);
  });
  it('D-C2 : la route du jour envoie après une attente du n° (T6, T23) : la conversation repart sans attente et T7 peut être posée', () => {
    for (const q of ['T6', COMMANDE_INTROUVABLE]) {
      const e = etatDe(apresEnvoi(CONVERSATION_INITIALE, q, LUNDI));
      assert.equal(repriseDuNumero(e, true), true, q);
      const r = apresReponse(e, 'autre', MARDI, null, repriseDuNumero(e, true));
      assert.deepEqual([r.etape, r.attenteDe, r.modeleAttendu, r.demandeLe, r.echeanceLe, r.relances], ['initiale', 'aucune', null, null, null, 0], q);
      assert.notEqual(conversationLue(r), null, 'état que la table accepte');
      const t7 = etatDe(apresEnvoi(r, 'T7', MARDI));
      assert.deepEqual([t7.etape, t7.attenteDe, t7.modeleAttendu], ['attente_pieces', 'cliente', 'T7'], q);
    }
  });
  it('D-C2 : sans envoi du jour, ou hors attente du n°, ou gelée : pas de reprise ; la réponse passe à l\'équipe et T7 est refusée', () => {
    const e = t6();
    assert.equal(repriseDuNumero(e, false), false);
    const r = apresReponse(e, 'autre', MARDI, null, repriseDuNumero(e, false));
    assert.deepEqual([r.etape, r.attenteDe], ['equipe', 'equipe']);
    assert.deepEqual(apresEnvoi(r, 'T7', MARDI), { refus: 'deux_questions' });
    const pieces = etatDe(apresEnvoi(CONVERSATION_INITIALE, 'T4', LUNDI));
    assert.equal(repriseDuNumero(pieces, true), false, 'attente des pièces : jamais une reprise par le n°');
    assert.equal(repriseDuNumero(geler(e), true), false, 'conversation gelée : l\'équipe tient la main');
    assert.equal(repriseDuNumero(CONVERSATION_INITIALE, true), false, 'aucune attente');
    assert.equal(repriseDuNumero(apresReponse(e, 'autre', MARDI), true), false, 'déjà à l\'équipe');
    // Sans attente de la cliente, `reprise` ne change rien (une réclamation Futurlog ouverte reste ouverte).
    const f = etatDe(apresEnvoi(CONVERSATION_INITIALE, 'F1', LUNDI));
    assert.deepEqual(apresReponse(f, 'autre', MARDI, null, true), apresReponse(f, 'autre', MARDI));
  });
  it('D-C3, défaut 13 : une T6 décidée alors que la conversation est à l\'équipe ou attend déjà la cliente est refusée deux_questions (H7)', () => {
    const equipe = apresReponse(etatDe(apresEnvoi(CONVERSATION_INITIALE, 'T9', LUNDI)), 'autre', MARDI);
    assert.equal(equipe.attenteDe, 'equipe');
    assert.deepEqual(apresEnvoi(equipe, 'T6', MARDI), { refus: 'deux_questions' });
    assert.deepEqual(apresEnvoi(t6(), 'T6', MARDI), { refus: 'deux_questions' });
  });
  it('codes de relance : valeurs uniques de RELANCE_DE, chacune de rôle « relance » ; une question ou une réponse n\'en est pas une', () => {
    assert.deepEqual([...CODES_RELANCE].sort(), [...new Set(Object.values(RELANCE_DE))].sort());
    assert.equal(new Set(CODES_RELANCE).size, CODES_RELANCE.length);
    for (const c of ['T24', 'T25', 'T26', 'T27', 'T72']) assert.equal(estCodeRelance(c), true, c);
    for (const c of ['T6', 'T4', 'T7', 'T9', 'T2', 'F1', 'BASE', '']) assert.equal(estCodeRelance(c), false, c);
  });
  it('D-C8 : au repos pour un remerciement seulement après une réponse simple (T1), jamais en attente, à l\'équipe, réclamation ouverte ou gelée', () => {
    assert.equal(auReposPourFormule(CONVERSATION_INITIALE), true);
    assert.equal(auReposPourFormule(etatDe(apresEnvoi(CONVERSATION_INITIALE, 'T1', LUNDI))), true, 'après T1 : close');
    assert.equal(auReposPourFormule(t6()), false, 'attente de la cliente');
    assert.equal(auReposPourFormule(apresReponse(t6(), 'autre', MARDI)), false, 'à l\'équipe');
    assert.equal(auReposPourFormule(etatDe(apresEnvoi(CONVERSATION_INITIALE, 'F1', LUNDI))), false, 'attente de Futurlog');
    assert.equal(auReposPourFormule(etatDe(apresEnvoi(CONVERSATION_INITIALE, 'T18', LUNDI))), false, 'T18 : l\'équipe');
    assert.equal(auReposPourFormule(geler(CONVERSATION_INITIALE)), false, 'gelée');
    // Réclamation posée sans attente principale de Futurlog (forme lisible par conversationLue) : jamais au repos.
    const avecReclamation = { ...CONVERSATION_INITIALE, etape: 'close' as const, reclamationDepuis: LUNDI.toISOString() };
    assert.notEqual(conversationLue(avecReclamation), null);
    assert.equal(auReposPourFormule(avecReclamation), false, 'réclamation ouverte');
    assert.equal(auReposPourFormule({ ...CONVERSATION_INITIALE, etape: 'attente_retour_colis' }), false, 'étape hors close et initiale');
  });
});

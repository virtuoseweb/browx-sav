// Tranche 3c sur base jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées) : migration 0044 et son retour arrière, contraintes de la
// conversation (H10 c dans la structure), clé unique d'un événement (jamais deux lignes, donc deux e-mails, sur un même événement ; l'exclusion par sujet est une suite), job d'échéance par le vrai module
// (jobs/echeances.ts : une relance au plus, jamais une ligne dans `envois`, Futurlog ignorée), gel par la vraie prise de main (store/reglages.ts) et
// « Rendre au service », réponse dans un autre fil (G6), garde G13 (attente de Futurlog encore ouverte à J+31). Données synthétiques.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import { CONVERSATION_INITIALE, apresEnvoi, apresJoursOuvres, apresReponse, cleEvenement, echeance, geler, rendreAuService as rendreEtat } from '../core/conversation.ts';
import { depotReel } from '../jobs/actions.ts';
import { requeteExceptions } from './tableau.ts';
import { MODELES_CATALOGUE } from '../core/catalogue-modeles.ts';
import type { EtatConversation } from '../core/conversation.ts';
import { faitsEnBase, jouerEcheances } from '../jobs/echeances.ts';
import { attentesParType, dossiersEnAttente } from './attentes.ts';
import { journaliserEtape, lireConversation, lireDelais, poserConversation } from './conversations.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { estClos, requeteCloreInactifs, requeteDossiersDuFil } from './dossiers.ts';
import { lireJournal } from './journal-jour.ts';
import { demandesEnAttenteCliente } from '../application/lib/demandes-base.ts';
const LECTURES = { attenteCliente: demandesEnAttenteCliente };
import { lireLignesSimulees } from '../application/lib/simule-base.ts';
import { prendreLaMain, rendreAuService } from './reglages.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const SQL_0044 = readFileSync(new URL('./migrations/0044_conversations.sql', import.meta.url), 'utf8');
const retourArriere = SQL_0044.split('\n').filter((l) => /^--\s+(DROP TABLE|ALTER TABLE|UPDATE|DELETE FROM) /.test(l)).map((l) => l.replace(/^--\s+/, ''));
const EQUIPE = 'cindy@exemple.test';
const JOUR = 86_400_000;
const T0 = new Date('2026-11-02T09:00:00Z'); // lundi
const plus = (j: number): Date => new Date(T0.getTime() + j * JOUR);
const etatDe = (r: ReturnType<typeof apresEnvoi>): EtatConversation => { if ('refus' in r) throw new Error(r.refus); return r.etat; };

describe('conversations (tranche 3c) sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(async () => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate conversations, etapes_conversation, dossiers_fils, dossiers, fils, journal_reglages, modeles_versions, parametres, envois, envois_manuels, decisions, passages restart identity cascade`;
  });

  let n = 0;
  async function dossier(o: { commande?: string | null; hache?: string | null; majLe?: Date; dernierAuteur?: string; dernierLe?: Date } = {}): Promise<{ id: number; fil: string }> {
    const fil = (++n).toString(16).padStart(16, 'a');
    await base.sql`insert into fils (id, etat, dernier_auteur, dernier_message_le) values (${fil}, 'AUTO', ${o.dernierAuteur ?? null}, ${o.dernierLe?.toISOString() ?? null}::timestamptz)`;
    const [d] = await base.sql`insert into dossiers (demandeur_hache, commande, etat, maj_le) values (${o.hache ?? null}, ${o.commande === undefined ? null : o.commande}, 'AUTO', ${(o.majLe ?? T0).toISOString()}::timestamptz) returning id`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d!.id}, ${fil})`;
    return { id: d!.id as number, fil };
  }
  const valider = async (code: string): Promise<void> => {
    await base.sql`insert into modeles_versions (code, contenu, empreinte, auteur, active, validee_par, validee_le) values (${code}, 'x', ${'a'.repeat(64)}, ${EQUIPE}, true, ${EQUIPE}, now())`;
  };
  const envois = async (): Promise<number> => ((await base.sql`select count(*)::int as n from envois`)[0]!.n as number);
  const etapes = async (id: number) => base.sql`select evenement, source, issue, code_modele from etapes_conversation where dossier_id = ${id} order by id`;
  const question = (le: Date): EtatConversation => etatDe(apresEnvoi(CONVERSATION_INITIALE, 'T23', le));

  it('retour arrière de 0044 rejoué dans une transaction annulée, APRÈS une simulation chaînée portant « conversation » : tables retirées, clé retirée puis refusée, journal drizzle retiré ; 0044 reste en place', async () => {
    assert.equal(retourArriere.length, 6);
    const d = await dossier();
    const [p] = await base.sql`insert into passages (statut, mode) values ('reussi', 'ombre') returning id`;
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, decide_le)
      values (${p!.id}, ${d.fil}, 'm1', 'v', 'exception', 'exception', '[]'::jsonb, 'x', 'x', false, ${d.id}, now()) returning id`;
    const etatSimule = { modeleDejaEnvoye: 'T23', messagesSortants: 1, envois: [], ticketF1: null, conversation: question(T0) };
    await base.sql`insert into simulations (decision_id, fil_id, rang, rangs_du_fil, message_gmail, contexte_equipe_retire, version_ombre, passage_id, route, route_aujourdhui,
      code_message, actions, urgente, motif, regle, prenom_present, etape, sans_classifieur, source, calcule_le, etat_simule, faits_non_dates, reponse_equipe_le)
      values (${x!.id}, ${d.fil}, 2, 2, 's2', true, 'vo', ${p!.id}, 'exception', 'exception', null, '[]'::jsonb, false, 'x', 'x', false, 'moteur_passe', false, 'chaine', now(), ${JSON.stringify(etatSimule)}::jsonb, false, null)`;
    assert.equal((await base.sql`select count(*)::int as n from drizzle.__drizzle_migrations where created_at = 1796400000000`)[0]!.n, 1, 'la ligne visée par le retour arrière existe');
    const ANNULER = new Error('annuler');
    await assert.rejects(base.sql.begin(async (tx) => {
      for (const q of retourArriere) await tx.unsafe(q);
      const [t] = await tx`select to_regclass('conversations') as r`;
      assert.equal(t!.r, null);
      const [c] = await tx`select pg_get_constraintdef(oid) as d from pg_constraint where conname = 'simulations_etat_simule'`;
      assert.doesNotMatch(String(c!.d), /conversation/);
      const [j] = await tx`select count(*)::int as n from drizzle.__drizzle_migrations where created_at = 1796400000000`;
      assert.equal(j!.n, 0);
      throw ANNULER;
    }), (e) => e === ANNULER);
    const [c] = await base.sql`select pg_get_constraintdef(oid) as d from pg_constraint where conname = 'simulations_etat_simule'`;
    assert.match(String(c!.d), /'conversation'/);
    assert.notEqual((await base.sql`select to_regclass('etapes_conversation') as r`)[0]!.r, null);
  });

  it('contraintes : une attente de Futurlog n\'a jamais d\'échéance (H10 c), jamais deux relances, échéance réservée à la cliente, jamais d\'échéance sur une conversation gelée', async () => {
    const d = await dossier();
    await assert.rejects(base.sql`insert into conversations (dossier_id, etape, attente_de, demande_le, echeance_le) values (${d.id}, 'reclamation_ouverte', 'futurlog', now(), now())`);
    await assert.rejects(base.sql`insert into conversations (dossier_id, etape, attente_de, demande_le, echeance_le, relances) values (${d.id}, 'attente_pieces', 'cliente', now(), now(), 2)`);
    await assert.rejects(base.sql`insert into conversations (dossier_id, etape, attente_de, demande_le, echeance_le) values (${d.id}, 'equipe', 'equipe', now(), now())`);
    await assert.rejects(base.sql`insert into conversations (dossier_id, etape, attente_de, demande_le, echeance_le, gelee) values (${d.id}, 'attente_pieces', 'cliente', now(), now(), true)`, 'gelée : jamais d\'échéance');
    await assert.rejects(base.sql`insert into conversations (dossier_id, etape, attente_de, demande_le) values (${d.id}, 'reclamation_ouverte', 'futurlog', now())`, 'attente de Futurlog sans réclamation datée');
    await base.sql`insert into conversations (dossier_id, etape, attente_de, demande_le, reclamation_depuis) values (${d.id}, 'reclamation_ouverte', 'futurlog', now(), now())`;
    await assert.rejects(base.sql`insert into conversations (dossier_id) values (${d.id})`, 'une seule conversation par dossier');
  });

  it('jamais deux e-mails sur un même événement : la clé (dossier, événement) n\'entre qu\'une fois, la seconde écriture rend faux', async () => {
    const d = await dossier();
    const ligne = { dossierId: d.id, evenement: cleEvenement('message', 'm1'), source: 'moteur' as const, etapeAvant: 'initiale', etapeApres: 'attente_pieces', codeModele: 'T23', issue: 'prevu' as const, versionMoteur: 'v' };
    assert.equal(await journaliserEtape(base.db, ligne), true);
    assert.equal(await journaliserEtape(base.db, { ...ligne, codeModele: 'T24' }), false);
    assert.equal((await etapes(d.id)).length, 1);
    await assert.rejects(base.sql`insert into etapes_conversation (dossier_id, evenement, source, etape_avant, etape_apres, issue, version_moteur) values (${d.id}, 'message:m1', 'moteur', 'a', 'b', 'prevu', 'v')`);
  });

  it('verrou optimiste : une écriture sur une version périmée ne change rien', async () => {
    const d = await dossier();
    assert.equal(await poserConversation(base.db, d.id, question(T0), null), true);
    assert.equal(await poserConversation(base.db, d.id, question(T0), null), false, 'déjà créée');
    const c = (await lireConversation(base.db, d.id))!;
    assert.equal(await poserConversation(base.db, d.id, geler(c.etat), c.version + 1), false);
    assert.equal(await poserConversation(base.db, d.id, geler(c.etat), c.version), true);
    assert.equal((await lireConversation(base.db, d.id))!.etat.gelee, true);
  });

  it('échéance : une seule relance (en ombre, issue « prevu », aucune ligne dans envois), rejouer ne double rien ; ECHEANCE-OMBRE-ETAT : l\'état d\'après relance n\'est jamais écrit, la relance reste due', async () => {
    await valider('T27');
    const d = await dossier({ commande: '#15400' });
    await poserConversation(base.db, d.id, question(T0), null);
    const avant = (await lireConversation(base.db, d.id))!;
    const b1 = await jouerEcheances(base.db, plus(10));
    assert.deepEqual([b1.relances, b1.equipe, b1.closes], [1, 0, 0]);
    const c1 = (await lireConversation(base.db, d.id))!;
    assert.deepEqual([c1.etat, c1.version], [avant.etat, avant.version], 'rien n\'est parti : la conversation garde son état et son échéance');
    assert.equal(c1.etat.relances, 0);
    assert.deepEqual((await etapes(d.id)).map((e) => [e.source, e.issue, e.code_modele]), [['echeance', 'prevu', 'T27']]);
    const b2 = await jouerEcheances(base.db, plus(10));
    assert.deepEqual([b2.lues, b2.relances, b2.deja], [1, 0, 1], 'rejoué : la même échéance est relue, jamais une seconde ligne');
    // Seconde échéance que la relance aurait ouverte : 4 jours ouvrés après la première (vendredi 6 novembre), soit le vendredi 13 à 9 h, plus(11).
    const b3 = await jouerEcheances(base.db, new Date(plus(11).getTime() - 60_000));
    assert.deepEqual([b3.relances, b3.equipe, b3.closes, b3.deja], [0, 0, 0, 1], 'une minute avant la seconde échéance : la relance reste due');
    const b4 = await jouerEcheances(base.db, plus(11));
    assert.deepEqual([b4.relances, b4.equipe, b4.closes], [0, 1, 0], 'seconde échéance : jamais une seconde relance ; commande connue = garde, l\'équipe reprend');
    const c4 = (await lireConversation(base.db, d.id))!.etat;
    assert.deepEqual([c4.attenteDe, c4.echeanceLe, c4.relances], ['equipe', null, 0], 'l\'état écrit ne dit jamais « relance faite »');
    assert.deepEqual((await etapes(d.id)).map((e) => [e.evenement, e.issue]), [[`echeance:${avant.etat.echeanceLe}`, 'prevu'], [`echeance:${avant.etat.echeanceLe}:fin`, 'equipe']]);
    assert.deepEqual((await jouerEcheances(base.db, plus(31))).lues, 0, 'rendu à l\'équipe : plus jamais lu');
    assert.equal(await envois(), 0, 'le job n\'écrit jamais dans envois');
    assert.equal((await base.sql`select clos_le from dossiers where id = ${d.id}`)[0]!.clos_le, null, 'ni dans dossiers');
  });

  it('ECHEANCE-OMBRE-ETAT : après une relance d\'ombre, sans commande ni réclamation, jamais de clôture (la cliente n\'a rien reçu) : l\'équipe reprend', async () => {
    await valider('T27');
    const d = await dossier();
    await poserConversation(base.db, d.id, question(T0), null);
    assert.equal((await jouerEcheances(base.db, plus(10))).relances, 1);
    const b = await jouerEcheances(base.db, plus(30));
    assert.deepEqual([b.equipe, b.closes], [1, 0]);
    assert.equal((await lireConversation(base.db, d.id))!.etat.etape, 'equipe');
  });

  for (const cas of ['reponse_autre_fil', 'fil_humain', 'message_equipe'] as const) {
    it(`ECHEANCE-OMBRE-ETAT : après une relance d'ombre (ligne « prevu »), ${cas} rend le dossier à l'équipe au passage suivant`, async () => {
      await valider('T27');
      const d = await dossier({ hache: 'h1', commande: '#15400' });
      await poserConversation(base.db, d.id, question(T0), null);
      assert.equal((await jouerEcheances(base.db, plus(10))).relances, 1);
      const apres = (h: number): Date => new Date(plus(10).getTime() + h * 3_600_000);
      if (cas === 'message_equipe') {
        await base.sql`insert into envois_manuels (fil_id, dossier_id, auteur, message_gmail, demandeur_hache, empreinte, message_id, statut, cree_le, envoye_le)
          values (${d.fil}, ${d.id}, ${EQUIPE}, 'mm', 'h', ${'b'.repeat(64)}, '<mm@exemple.test>', 'envoye', ${apres(1).toISOString()}::timestamptz, ${apres(1).toISOString()}::timestamptz)`;
      } else {
        const autre = await dossier({ hache: 'h1', dernierAuteur: 'cliente', dernierLe: apres(1) });
        if (cas === 'fil_humain') await base.sql`update fils set etat = 'HUMAIN' where id = ${autre.fil}`;
      }
      const b = await jouerEcheances(base.db, apres(2));
      assert.deepEqual([b.lues, b.relances, b.equipe, b.deja], [1, 0, 1, 0], 'avant la seconde échéance (plus(11)) : la réponse rend la main tout de suite');
      const c = (await lireConversation(base.db, d.id))!.etat;
      assert.deepEqual([c.attenteDe, c.echeanceLe, c.relances], ['equipe', null, 0]);
      assert.deepEqual((await etapes(d.id)).map((e) => e.issue), ['prevu', 'equipe']);
    });
  }

  it('fin d\'attente sans commande ni réclamation : clôture de la conversation selon le réglage (défaut « clore ») ; réglage « equipe » lu dans parametres', async () => {
    await valider('T27');
    const d = await dossier();
    await poserConversation(base.db, d.id, { ...question(T0), relances: 1 }, null);
    assert.deepEqual((await jouerEcheances(base.db, plus(30))).closes, 1);
    assert.equal((await lireConversation(base.db, d.id))!.etat.etape, 'close');
    const e = await dossier();
    await poserConversation(base.db, e.id, { ...question(T0), relances: 1 }, null);
    await base.sql`insert into parametres (cle, valeur) values ('fin_attente_sans_reponse', 'equipe')`;
    assert.equal((await lireDelais(base.db)).fin, 'equipe');
    assert.deepEqual((await jouerEcheances(base.db, plus(30))).equipe, 1);
  });

  it('dossier clos : son échéance n\'est jamais jouée', async () => {
    await valider('T27');
    const d = await dossier();
    await poserConversation(base.db, d.id, question(T0), null);
    await base.sql`update dossiers set clos_le = ${plus(1).toISOString()}::timestamptz where id = ${d.id}`;
    assert.deepEqual((await jouerEcheances(base.db, plus(10))).lues, 0);
  });

  it('relance non validée (porte H8) : aucune relance, l\'équipe reprend', async () => {
    const d = await dossier();
    await base.sql`insert into parametres (cle, valeur) values ('validation_textes_requise', 'oui') on conflict (cle) do update set valeur = 'oui'`; // porte H8 exigée : depuis le 2026-11-22, absente, un texte de templates/ vaut validé (Simon)
    await poserConversation(base.db, d.id, question(T0), null);
    const b = await jouerEcheances(base.db, plus(10));
    assert.deepEqual([b.relances, b.equipe], [0, 1]);
  });

  it('zéro relance après une réponse humaine : la vraie prise de main gèle la conversation, le job ne la lit plus ; « Rendre au service » repart sans attente', async () => {
    await valider('T27');
    const d = await dossier();
    await poserConversation(base.db, d.id, question(T0), null);
    assert.equal(await prendreLaMain(base.db, { auteur: EQUIPE, filId: d.fil, dossierId: d.id }), 'pris');
    const g = (await lireConversation(base.db, d.id))!.etat;
    assert.deepEqual([g.gelee, g.echeanceLe], [true, null]);
    assert.deepEqual((await jouerEcheances(base.db, plus(10))).lues, 0);
    assert.equal(await rendreAuService(base.db, { auteur: EQUIPE, filId: d.fil, dossierId: d.id }), 'rendu');
    const r = (await lireConversation(base.db, d.id))!.etat;
    assert.deepEqual([r.gelee, r.attenteDe, r.echeanceLe, r.relances], [false, 'aucune', null, 0]);
    assert.deepEqual((await jouerEcheances(base.db, plus(30))).lues, 0);
    assert.equal((await etapes(d.id)).length, 0);
  });

  it('G7 : « Je m\'en occupe » sur le fil B gèle la conversation de la question posée depuis le fil A (gel par dossier) ; aucune relance', async () => {
    await valider('T27');
    const d = await dossier();
    const filB = 'b'.repeat(16);
    await base.sql`insert into fils (id, etat) values (${filB}, 'AUTO')`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d.id}, ${filB})`;
    await poserConversation(base.db, d.id, question(T0), null);
    assert.equal(await prendreLaMain(base.db, { auteur: EQUIPE, filId: filB, dossierId: d.id }), 'pris');
    assert.equal((await lireConversation(base.db, d.id))!.etat.gelee, true);
    assert.deepEqual((await jouerEcheances(base.db, plus(10))).lues, 0);
    assert.equal(await envois(), 0);
  });

  it('réponse tapée dans Gmail (fil HUMAIN sans gel) ou réponse de la cliente sur un autre fil (G6) : aucune relance', async () => {
    await valider('T27');
    const a = await dossier();
    await poserConversation(base.db, a.id, question(T0), null);
    await base.sql`update fils set etat = 'HUMAIN' where id = ${a.fil}`;
    const h = await dossier({ hache: 'h1' });
    await poserConversation(base.db, h.id, question(T0), null);
    await dossier({ hache: 'h1', dernierAuteur: 'cliente', dernierLe: plus(2) });
    const b = await jouerEcheances(base.db, plus(10));
    assert.deepEqual([b.relances, b.equipe], [0, 2]);
  });

  it('G6-ENVOIS-LUS : un envoi d\'une autre réponse type ou un message de l\'équipe (même en brouillon) après la demande annule la relance, fil non relu ; l\'envoi de la question elle-même ne l\'annule pas', async () => {
    await valider('T27');
    const [p] = await base.sql`insert into passages (statut, mode) values ('reussi', 'envoi') returning id`;
    const envoi = async (d: { id: number; fil: string }, code: string, statut: string, le: Date, dossierId: number | null = d.id): Promise<void> => {
      const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, decide_le)
        values (${p!.id}, ${d.fil}, ${`m${++n}`}, 'v', 'modele_brow_x', 'modele_brow_x', '[]'::jsonb, 'x', 'x', false, ${dossierId}, now()) returning id`;
      await base.sql`insert into envois (passage_id, decision_id, fil_id, message_gmail, code_message, modele, message_id, statut, dossier_id, cree_le, envoye_le)
        values (${p!.id}, ${x!.id}, ${d.fil}, ${`m${n}`}, ${code}, 'x', ${`<e${n}@exemple.test>`}, ${statut}, ${dossierId}, ${le.toISOString()}::timestamptz, ${statut === 'envoye' ? le.toISOString() : null}::timestamptz)`;
    };
    const question23 = await dossier();
    await poserConversation(base.db, question23.id, question(T0), null);
    await envoi(question23, 'T23', 'envoye', new Date(T0.getTime() + 60_000)); // horodatage de l'envoi un peu après la demande (réconciliation) : jamais une réponse
    const autre = await dossier();
    await poserConversation(base.db, autre.id, question(T0), null);
    await envoi(autre, 'T6', 'envoye', plus(1));
    const enVol = await dossier();
    await poserConversation(base.db, enVol.id, question(T0), null);
    await envoi(enVol, 'T6', 'planifie', plus(1));
    const manuel = await dossier();
    await poserConversation(base.db, manuel.id, question(T0), null);
    await base.sql`insert into envois_manuels (fil_id, dossier_id, auteur, message_gmail, demandeur_hache, empreinte, message_id, statut, cree_le)
      values (${manuel.fil}, ${manuel.id}, ${EQUIPE}, 'mm', 'h', ${'b'.repeat(64)}, '<mm@exemple.test>', 'brouillon_prevu', ${plus(1).toISOString()}::timestamptz)`;
    const annule = await dossier();
    await poserConversation(base.db, annule.id, question(T0), null);
    await envoi(annule, 'T6', 'annule', plus(1));
    const b = await jouerEcheances(base.db, plus(10));
    assert.deepEqual([b.lues, b.relances, b.equipe], [5, 2, 3], 'la question elle-même et un envoi annulé laissent la relance ; les trois autres l\'annulent');
    const relances = (await base.sql`select dossier_id from etapes_conversation where issue = 'prevu' order by dossier_id`).map((l) => l.dossier_id);
    assert.deepEqual(relances, [question23.id, annule.id]);
    assert.equal(await envois(), 4, 'le job n\'écrit jamais dans envois (seulement les lignes posées par le test)');
  });

  it('G13 (H10 c) : une attente de Futurlog est encore ouverte à J+31, jamais relancée ; un dossier sans attente est clos ; la vue des attentes la compte', async () => {
    await valider('T27');
    const f = await dossier({ commande: '#15401', majLe: T0 });
    await poserConversation(base.db, f.id, etatDe(apresEnvoi(CONVERSATION_INITIALE, 'F1', T0)), null);
    const s = await dossier({ majLe: T0 });
    // Rattachement : la vraie lecture des dossiers d'un fil porte l'attente ; à J+31 le dossier en attente de Futurlog reste ouvert, l'autre est clos.
    const [lf] = await requeteDossiersDuFil(base.db, f.fil);
    const [ls] = await requeteDossiersDuFil(base.db, s.fil);
    assert.deepEqual([lf!.attenteFuturlog, estClos(lf!, plus(31)), ls!.attenteFuturlog, estClos(ls!, plus(31))], [true, false, false, true]);
    assert.deepEqual((await jouerEcheances(base.db, plus(31))).lues, 0);
    await requeteCloreInactifs(base.db, plus(31));
    const clos = Object.fromEntries((await base.sql`select id, clos_le is not null as c from dossiers`).map((l) => [l.id, l.c]));
    assert.deepEqual([clos[f.id], clos[s.id]], [false, true]);
    assert.equal(await envois(), 0);
    const att = await dossiersEnAttente(base.db);
    assert.deepEqual(att.map((x) => [x.dossierId, x.attenteDe]), [[f.id, 'futurlog']]);
    assert.deepEqual(attentesParType(att, plus(31)), [{ attenteDe: 'futurlog', nombre: 1, plusAncienJours: 31 }]);
  });

  it('visibilité (D) par les vrais lecteurs : journal du jour (modèle prêt, valeur à renseigner ; attentes du moteur par type) et onglet Simulé (cause propre)', async () => {
    const d = await dossier();
    const [p] = await base.sql`insert into passages (statut, mode) values ('reussi', 'ombre') returning id`;
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, decide_le)
      values (${p!.id}, ${d.fil}, 'm1', 'v', 'exception', 'exception', '[]'::jsonb, 'reponse_apres_modele', 'x', false, ${d.id}, ${plus(1).toISOString()}::timestamptz) returning id`;
    const simulation = (etape: string, rang: number) => base.sql`insert into simulations (decision_id, fil_id, rang, rangs_du_fil, message_gmail, contexte_equipe_retire, version_ombre, passage_id, route, route_aujourdhui,
      code_message, actions, urgente, motif, regle, prenom_present, etape, sans_classifieur, source, calcule_le, etat_simule, faits_non_dates, reponse_equipe_le)
      values (${x!.id}, ${d.fil}, ${rang}, ${rang}, ${`s${rang}`}, ${rang > 1}, 'vo', ${p!.id}, 'modele_brow_x', 'exception', 'T21', '[]'::jsonb, false, 'reprise', 'x', false, ${etape}, false, 'chaine', ${plus(1).toISOString()}::timestamptz, null, false, ${plus(1).toISOString()}::timestamptz)`;
    await simulation('moteur_valeur_a_renseigner', 1);
    await simulation('moteur_passe', 2);
    await poserConversation(base.db, d.id, etatDe(apresEnvoi(CONVERSATION_INITIALE, 'T18', plus(1))), null);
    // Réclamation Futurlog créée sur une autre demande, sans conversation : comptée par la vue des attentes (source ticket), jamais parmi celles du moteur.
    const t = await dossier({ commande: '#15402' });
    const [xt] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, decide_le)
      values (${p!.id}, ${t.fil}, 'm2', 'v', 'flux_1_C', 'flux_1_C', '["F1"]'::jsonb, 'colis_immobile', 'x', false, ${t.id}, ${plus(1).toISOString()}::timestamptz) returning id`;
    await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, statut, dossier_id, cree_le) values (${p!.id}, ${xt!.id}, '#15402', 'F1', 'cree', ${t.id}, ${plus(1).toISOString()}::timestamptz)`;
    assert.deepEqual((await dossiersEnAttente(base.db, plus(3))).map((y) => [y.dossierId, y.attenteDe, y.source]).sort(), [[d.id, 'equipe', 'conversation'], [t.id, 'futurlog', 'ticket']].sort());
    const j = await lireJournal(base.db, plus(0), plus(2), plus(3), LECTURES);
    assert.deepEqual(j.modelesIncomplets, [{ dossierId: d.id, code: 'T21' }]);
    assert.deepEqual(j.attentesConversation, [{ attenteDe: 'equipe', nombre: 1, plusAncienJours: 2 }]);
    const { lignes } = await lireLignesSimulees(base.db, null, 1);
    const l = lignes.find((y) => y.id === d.id);
    assert.deepEqual([l?.parcours.issue, l?.parcours.cause], ['arrete', 'valeurARenseigner']);
  });

  // --- Revue adverse de la tranche 3c (2026-11-18), rouges d'abord ---
  it('G6 : une réponse de l\'équipe ou du service dans un AUTRE dossier du même demandeur annule la relance ; le seul message du service sur le fil de la question ne l\'annule pas', async () => {
    await valider('T27');
    for (const auteur of ['equipe', 'service']) {
      const a = await dossier({ hache: `h-${auteur}` });
      await poserConversation(base.db, a.id, question(T0), null);
      await dossier({ hache: `h-${auteur}`, dernierAuteur: auteur, dernierLe: plus(2) });
    }
    const soi = await dossier({ hache: 'h-soi', dernierAuteur: 'service', dernierLe: new Date(T0.getTime() + 60_000) });
    await poserConversation(base.db, soi.id, question(T0), null);
    const b = await jouerEcheances(base.db, plus(10));
    assert.deepEqual([b.relances, b.equipe], [1, 2]);
    assert.deepEqual((await etapes(soi.id)).map((e) => e.issue), ['prevu']);
  });

  it('G7 : un fil HUMAIN dans un autre dossier du même demandeur : aucune relance', async () => {
    await valider('T27');
    const a = await dossier({ hache: 'h7' });
    await poserConversation(base.db, a.id, question(T0), null);
    const o = await dossier({ hache: 'h7' });
    await base.sql`update fils set etat = 'HUMAIN' where id = ${o.fil}`;
    const f = await faitsEnBase(base.db, (await lireConversation(base.db, a.id))!, new Set(['T27']));
    assert.equal(f.filHumain, true);
  });

  it('G13 par les vrais verbes : réclamation Futurlog, « Je m\'en occupe » puis « Rendre au service » : toujours ouverte et visible à J+31, jamais close', async () => {
    const f = await dossier({ commande: '#15401', majLe: T0 });
    await poserConversation(base.db, f.id, etatDe(apresEnvoi(CONVERSATION_INITIALE, 'F1', T0)), null);
    assert.equal(await prendreLaMain(base.db, { auteur: EQUIPE, filId: f.fil, dossierId: f.id }), 'pris');
    assert.equal(await rendreAuService(base.db, { auteur: EQUIPE, filId: f.fil, dossierId: f.id }), 'rendu');
    const c = (await lireConversation(base.db, f.id))!.etat;
    assert.deepEqual([c.gelee, c.attenteDe, c.reclamationDepuis], [false, 'futurlog', T0.toISOString()]);
    const [l] = await requeteDossiersDuFil(base.db, f.fil);
    assert.deepEqual([l!.attenteFuturlog, estClos(l!, plus(31))], [true, false]);
    await requeteCloreInactifs(base.db, plus(31));
    assert.equal((await base.sql`select clos_le from dossiers where id = ${f.id}`)[0]!.clos_le, null);
    assert.deepEqual((await dossiersEnAttente(base.db)).map((x) => [x.dossierId, x.attenteDe]), [[f.id, 'futurlog']]);
  });

  it('G13 : une question posée après la réclamation ne la fait pas disparaître de la base (attente de Futurlog lue, jamais close)', async () => {
    const f = await dossier({ majLe: T0 });
    const q = etatDe(apresEnvoi(etatDe(apresEnvoi(CONVERSATION_INITIALE, 'F1', T0)), 'T23', plus(1)));
    await poserConversation(base.db, f.id, q, null);
    const [l] = await requeteDossiersDuFil(base.db, f.fil);
    assert.deepEqual([l!.attenteFuturlog, estClos(l!, plus(31))], [true, false]);
    assert.deepEqual((await dossiersEnAttente(base.db)).map((x) => x.attenteDe).sort(), ['cliente', 'futurlog']);
  });

  it('« Je m\'en occupe » qui croise le job d\'échéance (deux connexions) : jamais « pris » avec une conversation non gelée', async () => {
    await valider('T27');
    const autre = ouvrir(URL_BASE!);
    try {
      const d = await dossier();
      await poserConversation(base.db, d.id, question(T0), null);
      let entre!: () => void; const dansJob = new Promise<void>((x) => { entre = x; });
      let libere!: () => void; const liberation = new Promise<void>((x) => { libere = x; });
      const job = jouerEcheances(base.db, plus(10), { faitsDe: async (tx, c, v) => { const f = await faitsEnBase(tx, c, v); entre(); await liberation; return f; } });
      await dansJob;
      const prise = prendreLaMain(autre.db, { auteur: EQUIPE, filId: d.fil, dossierId: d.id });
      await new Promise((x) => setTimeout(x, 300));
      libere();
      await job;
      assert.equal(await prise, 'pris');
      const c = (await lireConversation(base.db, d.id))!.etat;
      assert.deepEqual([c.gelee, c.echeanceLe], [true, null]);
    } finally { await autre.fermer(); }
  });

  it('deux « Je m\'en occupe » simultanés sur deux fils d\'un dossier sans conversation (deux connexions) : les deux sont pris, une seule conversation, gelée', async () => {
    const autre = ouvrir(URL_BASE!);
    try {
      for (let i = 0; i < 8; i++) {
        const d = await dossier();
        const filB = (0xc000 + i).toString(16).padStart(16, 'c');
        await base.sql`insert into fils (id, etat) values (${filB}, 'AUTO')`;
        await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d.id}, ${filB})`;
        const r = await Promise.all([prendreLaMain(base.db, { auteur: EQUIPE, filId: d.fil, dossierId: d.id }), prendreLaMain(autre.db, { auteur: EQUIPE, filId: filB, dossierId: d.id })]);
        assert.deepEqual(r, ['pris', 'pris']);
        assert.equal((await lireConversation(base.db, d.id))!.etat.gelee, true);
      }
    } finally { await autre.fermer(); }
  });

  it('G7 : « Rendre au service » sur le fil A laisse la conversation gelée tant que le fil B du dossier est tenu par l\'équipe', async () => {
    const d = await dossier();
    const filB = 'c'.repeat(16);
    await base.sql`insert into fils (id, etat) values (${filB}, 'AUTO')`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d.id}, ${filB})`;
    await poserConversation(base.db, d.id, question(T0), null);
    assert.equal(await prendreLaMain(base.db, { auteur: EQUIPE, filId: d.fil, dossierId: d.id }), 'pris');
    assert.equal(await prendreLaMain(base.db, { auteur: EQUIPE, filId: filB, dossierId: d.id }), 'pris');
    assert.equal(await rendreAuService(base.db, { auteur: EQUIPE, filId: d.fil, dossierId: d.id }), 'rendu');
    assert.equal((await lireConversation(base.db, d.id))!.etat.gelee, true);
    assert.equal(await rendreAuService(base.db, { auteur: EQUIPE, filId: filB, dossierId: d.id }), 'rendu');
    assert.equal((await lireConversation(base.db, d.id))!.etat.gelee, false);
  });

  it('vue des attentes : la conversation d\'un dossier clos n\'est jamais comptée', async () => {
    const d = await dossier();
    await poserConversation(base.db, d.id, etatDe(apresEnvoi(CONVERSATION_INITIALE, 'T18', T0)), null);
    await base.sql`update dossiers set clos_le = ${plus(1).toISOString()}::timestamptz where id = ${d.id}`;
    assert.deepEqual(await dossiersEnAttente(base.db), []);
  });

  it('tout état produit par les fonctions pures (envoi de chaque modèle, réponse, échéance, gel, retour) tient dans la table (CHECK de 0044)', async () => {
    const d = await dossier();
    const codes = [...new Set([...MODELES_CATALOGUE.map((m) => m.code), 'T4', 'T7', 'T9', 'T16', 'T18', 'F1', 'F2', 'F3'])];
    const departs = [CONVERSATION_INITIALE, etatDe(apresEnvoi(CONVERSATION_INITIALE, 'F1', T0)), question(T0), etatDe(apresEnvoi(CONVERSATION_INITIALE, 'T18', T0))];
    const etats: EtatConversation[] = [];
    for (const dep of departs) {
      for (const code of codes) {
        const r = apresEnvoi(dep, code, plus(1));
        if ('refus' in r) continue;
        etats.push(r.etat, rendreEtat(geler(r.etat)));
        for (const l of ['piece_recue', 'precision', 'remerciement', 'cloture', 'autre'] as const) etats.push(apresReponse(r.etat, l, plus(2), 'fr'));
        for (const garde of [false, true]) {
          const e = echeance(r.etat, plus(10), { reponseDepuis: false, filHumain: false, relanceValidee: true, garde });
          if (e.issue !== 'aucune') { etats.push(e.etat); const e2 = echeance(e.etat, plus(40), { reponseDepuis: false, filHumain: false, relanceValidee: true, garde }); if (e2.issue !== 'aucune') etats.push(e2.etat); }
        }
      }
    }
    assert.ok(etats.length > 300, String(etats.length));
    for (const e of etats) {
      await base.sql`delete from conversations where dossier_id = ${d.id}`;
      assert.equal(await poserConversation(base.db, d.id, e, null), true);
      assert.deepEqual((await lireConversation(base.db, d.id))?.etat, e, JSON.stringify(e));
    }
  });

  it('journal du jour : « modèle prêt, valeur à renseigner » compte une demande une fois, sur la version d\'ombre la plus récente du fil', async () => {
    const d = await dossier();
    const [p] = await base.sql`insert into passages (statut, mode) values ('reussi', 'ombre') returning id`;
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, decide_le)
      values (${p!.id}, ${d.fil}, 'm1', 'v', 'exception', 'exception', '[]'::jsonb, 'reponse_apres_modele', 'x', false, ${d.id}, ${plus(1).toISOString()}::timestamptz) returning id`;
    const sim = (version: string, rang: number, etape: string, h: number) => base.sql`insert into simulations (decision_id, fil_id, rang, rangs_du_fil, message_gmail, contexte_equipe_retire, version_ombre, passage_id, route, route_aujourdhui,
      code_message, actions, urgente, motif, regle, prenom_present, etape, sans_classifieur, source, calcule_le, etat_simule, faits_non_dates, reponse_equipe_le)
      values (${x!.id}, ${d.fil}, ${rang}, 2, ${`s${rang}`}, ${rang > 1}, ${version}, ${p!.id}, 'modele_brow_x', 'exception', 'T21', '[]'::jsonb, false, 'reprise', 'x', false, ${etape}, false, 'chaine',
        ${new Date(plus(1).getTime() + h * 3_600_000).toISOString()}::timestamptz, null, false, ${plus(1).toISOString()}::timestamptz)`;
    await sim('vo1', 1, 'moteur_valeur_a_renseigner', 1);
    await sim('vo2', 1, 'moteur_valeur_a_renseigner', 2);
    await sim('vo2', 2, 'moteur_valeur_a_renseigner', 3);
    assert.deepEqual((await lireJournal(base.db, plus(0), plus(2), plus(3), LECTURES)).modelesIncomplets, [{ dossierId: d.id, code: 'T21' }]);
    await sim('vo3', 1, 'moteur_passe', 4);
    assert.deepEqual((await lireJournal(base.db, plus(0), plus(2), plus(3), LECTURES)).modelesIncomplets, [], 'version courante sans valeur à renseigner : rien');
  });
  // --- Lot L4 (h12/auto-conversation.md, D-C6, D-C7, P10-ECHEANCE-A-TRAITER) : relance réelle sous `relance_cliente`, fin d'attente après elle, ligne à traiter ---
  const BOITE = 'sav@exemple.test';
  async function passageL4(): Promise<{ id: number; versionRouteur: string; boite: string }> {
    const [p] = await base.sql`insert into passages (statut, mode) values ('en_cours', 'envoi') returning id`;
    return { id: p!.id as number, versionRouteur: 'routeur-test', boite: BOITE };
  }
  // Question du routeur envoyée (décision et ligne `envoye` du dossier), puis l'état qu'elle laisse, comme le producteur d'envoi l'écrirait.
  async function questionEnvoyee(d: { id: number; fil: string }, code: string, le: Date, passageId: number, commande: string | null = null): Promise<{ decision: number; envoi: number }> {
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, code_message, actions, motif, regle, urgente, dossier_id)
      values (${passageId}, ${d.fil}, ${`m${d.id}`}, 'v', 'modele_brow_x', 'modele_brow_x', ${code}, '[]'::jsonb, 'x', 'x', false, ${d.id}) returning id`;
    const [e] = await base.sql`insert into envois (passage_id, decision_id, fil_id, message_gmail, code_message, modele, message_id, statut, dossier_id, commande, demandeur_hache, au_plus_tot, envoye_le)
      values (${passageId}, ${x!.id}, ${d.fil}, ${`m${d.id}`}, ${code}, ${code}, ${`<q${d.id}@exemple.test>`}, 'envoye', ${d.id}, ${commande}, 'h-q', ${le.toISOString()}::timestamptz, ${le.toISOString()}::timestamptz) returning id`;
    await poserConversation(base.db, d.id, etatDe(apresEnvoi(CONVERSATION_INITIALE, code, le)), null);
    return { decision: x!.id as number, envoi: e!.id as number };
  }
  const relancesDe = async (dossierId: number) => [...await base.sql`select code_message, statut, dossier_id, decision_id, fil_id, message_gmail, commande, demandeur_hache, au_plus_tot, message_id
    from envois where dossier_id = ${dossierId} and code_message in ('T24', 'T25', 'T26', 'T27', 'T72') order by id`];
  const relanceAuto = async () => { await base.sql`insert into parametres (cle, valeur) values ('relance_cliente', 'auto')`; };

  it('lot L4, D-C6 : relance réelle planifiée à l\'échéance sous relance_cliente=auto, copiée de la question du routeur, dossier de la conversation ; rejouée, rien de plus', async () => {
    await valider('T24');
    const p = await passageL4();
    const d = await dossier({ commande: '#15400' });
    const q = await questionEnvoyee(d, 'T4', T0, p.id, '#15400');
    await relanceAuto();
    const b = await jouerEcheances(base.db, plus(10), { passage: p });
    assert.deepEqual([b.relances, b.relancesPlanifiees, b.relancesNonPlanifiees, b.equipe], [1, 1, 0, 0]);
    const [r] = await relancesDe(d.id);
    assert.deepEqual(r && [r.code_message, r.statut, r.dossier_id, r.decision_id, r.fil_id, r.message_gmail, r.commande, r.demandeur_hache, new Date(r.au_plus_tot).toISOString()],
      ['T24', 'planifie', d.id, q.decision, d.fil, `m${d.id}`, '#15400', 'h-q', plus(10).toISOString()]);
    assert.match(String(r!.message_id), /^<sav-[0-9a-f-]+@exemple\.test>$/);
    assert.deepEqual((await etapes(d.id)).map((e) => [e.issue, e.code_modele]), [['prevu', 'T24']], 'la ligne d\'échéance prévue tient la réservation');
    const b2 = await jouerEcheances(base.db, plus(10), { passage: p });
    assert.deepEqual([b2.deja, b2.relancesPlanifiees], [1, 0]);
    assert.equal((await relancesDe(d.id)).length, 1, 'jamais une seconde ligne');
  });

  it('lot L4, D-C6 : aucune relance planifiée sans le réglage (coupé par défaut), sans le passage, ni après une question du catalogue (T23 : relance en ombre seule)', async () => {
    await valider('T24');
    await valider('T27');
    const p = await passageL4();
    const coupe = await dossier({ commande: '#15401' });
    await questionEnvoyee(coupe, 'T4', T0, p.id, '#15401');
    const b = await jouerEcheances(base.db, plus(10), { passage: p });
    assert.deepEqual([b.relances, b.relancesPlanifiees], [1, 0], 'relance_cliente absent : coupé, relance journalisée en ombre');
    assert.deepEqual(await relancesDe(coupe.id), []);
    await relanceAuto();
    const sansPassage = await dossier({ commande: '#15402' });
    await questionEnvoyee(sansPassage, 'T4', T0, p.id, '#15402');
    assert.equal((await jouerEcheances(base.db, plus(10))).relancesPlanifiees, 0, 'sans le passage : ombre seule');
    assert.deepEqual(await relancesDe(sansPassage.id), []);
    const catalogue = await dossier();
    await questionEnvoyee(catalogue, 'T23', T0, p.id);
    const c = await jouerEcheances(base.db, plus(10), { passage: p });
    assert.deepEqual([c.relances, c.relancesPlanifiees], [1, 0], 'T23 est une question du catalogue : sa T27 reste en ombre');
    assert.deepEqual(await relancesDe(catalogue.id), []);
    await base.sql`update parametres set valeur = 'n_importe' where cle = 'relance_cliente'`;
    await assert.rejects(jouerEcheances(base.db, plus(10), { passage: p }), /deux positions : valeur inconnue/, 'valeur inconnue : arrêt, jamais une relance devinée');
  });

  // Relance réelle envoyée par le vrai module d'écriture (depotReel : réservation sous verrou, issue « envoye » et état produit dans sa transaction).
  async function relancePartie(d: { id: number; fil: string }, code: string, question: string, commande: string | null, envoyeLe: Date): Promise<void> {
    const p = await passageL4();
    await questionEnvoyee(d, question, T0, p.id, commande);
    assert.equal((await jouerEcheances(base.db, plus(10), { passage: p })).relancesPlanifiees, 1);
    const [r] = await base.sql`select id from envois where dossier_id = ${d.id} and code_message = ${code}`;
    const depot = depotReel(base.db, p.id, 'v');
    assert.equal(await depot.marquerPrevu(r!.id as number, 'e'), true);
    await depot.issue(r!.id as number, { statut: 'envoye', gmailMessageId: `g${d.id}`, envoyeLe });
  }

  it('lot L4, D-C7 : après une relance réellement partie, la seconde échéance lit cloture_apres_relance_jours_ouvres et fin_attente_sans_reponse : T6 sans commande close (conversation seule), « equipe » rend à l\'équipe, T4 avec commande garde', async () => {
    await valider('T27');
    await valider('T24');
    await relanceAuto();
    const d = await dossier();
    await relancePartie(d, 'T27', 'T6', null, plus(10));
    const apres = (await lireConversation(base.db, d.id))!.etat;
    assert.deepEqual([apres.relances, apres.attenteDe, apres.echeanceLe], [1, 'cliente', apresJoursOuvres(plus(10), 4).toISOString()], 'relance comptée, seconde échéance à 4 jours ouvrés de l\'envoi');
    assert.deepEqual((await etapes(d.id)).map((e) => [e.issue, e.code_modele]), [['envoye', 'T27']]);
    assert.deepEqual((await jouerEcheances(base.db, new Date(Date.parse(apres.echeanceLe!) - 60_000))).lues, 0, 'avant la seconde échéance : rien');
    const b = await jouerEcheances(base.db, new Date(Date.parse(apres.echeanceLe!) + 60_000));
    assert.deepEqual([b.closes, b.equipe, b.relances], [1, 0, 0], 'T6 sans commande : la conversation est close, jamais une seconde relance');
    assert.equal((await lireConversation(base.db, d.id))!.etat.etape, 'close');
    assert.equal((await base.sql`select clos_le from dossiers where id = ${d.id}`)[0]!.clos_le, null, 'le dossier se clôt par l\'inactivité, jamais par l\'échéance');
    // Délai de clôture réglé à 2 jours ouvrés et fin « equipe ».
    await base.sql`insert into parametres (cle, valeur) values ('cloture_apres_relance_jours_ouvres', '2'), ('fin_attente_sans_reponse', 'equipe')`;
    const e = await dossier();
    await relancePartie(e, 'T27', 'T6', null, plus(10));
    const ee = (await lireConversation(base.db, e.id))!.etat;
    assert.equal(ee.echeanceLe, apresJoursOuvres(plus(10), 2).toISOString());
    assert.deepEqual((await jouerEcheances(base.db, new Date(Date.parse(ee.echeanceLe!) + 60_000))).equipe, 1);
    assert.equal((await lireConversation(base.db, e.id))!.etat.attenteDe, 'equipe');
    // T4 avec commande, fin « clore » : la commande connue garde (jamais de clôture sur une supposition, GARDE-FAITS-COMMANDE).
    await base.sql`update parametres set valeur = 'clore' where cle = 'fin_attente_sans_reponse'`;
    const g = await dossier({ commande: '#15403' });
    await relancePartie(g, 'T24', 'T4', '#15403', plus(10));
    const gg = (await lireConversation(base.db, g.id))!.etat;
    assert.deepEqual((await jouerEcheances(base.db, new Date(Date.parse(gg.echeanceLe!) + 60_000))).equipe, 1);
    assert.deepEqual([(await lireConversation(base.db, g.id))!.etat.etape, (await lireConversation(base.db, g.id))!.etat.attenteDe], ['equipe', 'equipe']);
  });

  it('lot L4, P10-ECHEANCE-A-TRAITER : la conversation rendue à l\'équipe par l\'échéance (sans réponse, relance non validée, garde) écrit une ligne à traiter, une fois ; une réponse ailleurs ou sans passage : aucune', async () => {
    const p = await passageL4();
    const t9 = await dossier({ commande: '#15404', hache: 'h-t9' });
    await base.sql`insert into parametres (cle, valeur) values ('validation_textes_requise', 'oui') on conflict (cle) do update set valeur = 'oui'`; // porte H8 exigée : depuis le 2026-11-22, absente, un texte de templates/ vaut validé (Simon)
    await questionEnvoyee(t9, 'T9', T0, p.id, '#15404');
    const t4 = await dossier({ commande: '#15405' });
    await questionEnvoyee(t4, 'T4', T0, p.id, '#15405'); // T24 non validée : relance_non_validee
    const ailleurs = await dossier({ hache: 'h-ail' });
    await questionEnvoyee(ailleurs, 'T9', T0, p.id);
    await dossier({ hache: 'h-ail', dernierAuteur: 'cliente', dernierLe: plus(2) });
    const b = await jouerEcheances(base.db, plus(10), { passage: p });
    assert.deepEqual([b.equipe, b.aTraiter], [3, 2]);
    const lues = (await requeteExceptions(base.db, null, null, 50, 'a_traiter')).filter((l) => l.motif === 'echeance_sans_reponse');
    assert.deepEqual(lues.map((l) => l.filId).sort(), [t9.fil, t4.fil].sort());
    const [x] = await base.sql`select route, route_aujourdhui, motif, dossier_id, numero_retenu, demandeur_hache, passage_id, version_routeur, message_gmail from decisions where fil_id = ${t9.fil} and route = 'exception'`;
    const c = (await base.sql`select echeance_le from conversations where dossier_id = ${t9.id}`)[0];
    assert.ok(c);
    assert.deepEqual(x && { ...x }, {
      route: 'exception', route_aujourdhui: 'exception', motif: 'echeance_sans_reponse', dossier_id: t9.id, numero_retenu: '#15404', demandeur_hache: 'h-t9', passage_id: p.id,
      version_routeur: 'routeur-test', message_gmail: (x!.message_gmail as string),
    });
    assert.match(String(x!.message_gmail), new RegExp(`^echeance:${t9.id}:2026-11-0\\dT`));
    assert.equal((await base.sql`select count(*)::int as n from decisions where fil_id = ${ailleurs.fil} and route = 'exception'`)[0]!.n, 0, 'réponse ailleurs : elle a sa décision');
    const b2 = await jouerEcheances(base.db, plus(12), { passage: p });
    assert.deepEqual([b2.lues, b2.aTraiter], [0, 0], 'rendue à l\'équipe : plus jamais lue, jamais une seconde ligne');
    const sans = await dossier();
    await questionEnvoyee(sans, 'T9', T0, p.id);
    assert.deepEqual((await jouerEcheances(base.db, plus(10))).aTraiter, 0, 'sans le passage : aucune ligne (lot L5)');
  });
});

// Branchement de la tranche 3c sur base jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées jusqu'à 0045) : producteur d'envoi par le vrai
// module d'écriture (jobs/actions.ts depotReel : réservation avant l'appel, état dans la transaction de `envoye`, panne injectée), jamais deux e-mails
// sur un même sujet, deux questions de suite refusées, envoi manuel qui gèle, ticket qui ouvre la réclamation, lecture d'une réponse (idempotente),
// mail Futurlog « résolu », rattachement tardif, garde G13 et décision ATTENTE-FUTURLOG-TICKET-CLOTURE (J+31, J+90), retour arrière de 0045.
// Données synthétiques.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import { eq } from 'drizzle-orm';
import { CONVERSATION_INITIALE, apresEnvoi, apresJoursOuvres, cleEvenement, VERSION_CONVERSATION } from '../core/conversation.ts';
import { jouerEcheances } from '../jobs/echeances.ts';
import { exceptionHorsRouteur } from '../jobs/entree.ts';
import type { EtatConversation } from '../core/conversation.ts';
import { depotManuelReel, depotReel } from '../jobs/actions.ts';
import { dossiersEnAttente } from './attentes.ts';
import { cleEnvoi, journaliserEtape, lireConversation, lireReponseEnBase, mailFuturlogResolu, poserConversation, produireEnvoi, reserverEnvoi } from './conversations.ts';
import { ouvrir, reclamationsOuvertes } from './db.ts';
import type { Base } from './db.ts';
import { closEnSql, conversationDuFil, depotDossiers, enregistrerEtRattacher, estClos, rattacher, requeteCloreInactifs, requeteDossiersDuFil } from './dossiers.ts';
import { dossiers } from './schema.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const SQL_0045 = readFileSync(new URL('./migrations/0045_conversations_sujet_rattachement.sql', import.meta.url), 'utf8');
const retourArriere = SQL_0045.split('\n').filter((l) => /^--\s+(DROP INDEX|ALTER TABLE|DELETE FROM) /.test(l)).map((l) => l.replace(/^--\s+/, ''));
const JOUR = 86_400_000;
const T0 = new Date('2026-11-02T09:00:00Z'); // lundi
const plus = (j: number): Date => new Date(T0.getTime() + j * JOUR);
const eqId = (id: number) => eq(dossiers.id, id);
const etatDe = (r: ReturnType<typeof apresEnvoi>): EtatConversation => { if ('refus' in r) throw new Error(r.refus); return r.etat; };

describe('conversations branchées (lot 3, suites de 3b et 3c) sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let passage = 0;
  before(async () => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate conversations, etapes_conversation, envois, envois_manuels, tickets, mails_futurlog, decisions, dossiers_fils, dossiers, fils, passages, parametres, ecartes, exceptions_traitees, journal_reglages, modeles_versions restart identity cascade`;
    const [p] = await base.sql`insert into passages (statut, mode) values ('reussi', 'envoi') returning id`;
    passage = p!.id as number;
  });
  // Lot A2 : passage et version de l'exception `mail_futurlog_a_lire` écrite pour tout mail neuf autre que `recue`.
  const CTX_MAIL = { get passageId() { return passage; }, versionRouteur: 'v-mail' };

  let n = 0;
  async function dossier(o: { commande?: string | null; hache?: string | null; majLe?: Date; closLe?: Date } = {}): Promise<{ id: number; fil: string }> {
    const fil = (++n).toString(16).padStart(16, 'b');
    await base.sql`insert into fils (id, etat) values (${fil}, 'AUTO')`;
    const [d] = await base.sql`insert into dossiers (demandeur_hache, commande, etat, maj_le, clos_le)
      values (${o.hache ?? null}, ${o.commande ?? null}, 'AUTO', ${(o.majLe ?? T0).toISOString()}::timestamptz, ${o.closLe?.toISOString() ?? null}::timestamptz) returning id`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d!.id}, ${fil})`;
    return { id: d!.id as number, fil };
  }
  async function decision(d: { id: number; fil: string }, message: string): Promise<number> {
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id)
      values (${passage}, ${d.fil}, ${message}, ${`v${++n}`}, 'modele_brow_x', 'modele_brow_x', '[]'::jsonb, 'x', 'x', false, ${d.id}) returning id`;
    return x!.id as number;
  }
  async function envoi(d: { id: number; fil: string }, code: string, message: string): Promise<number> {
    const x = await decision(d, message);
    const [e] = await base.sql`insert into envois (passage_id, decision_id, fil_id, message_gmail, code_message, modele, message_id, statut, dossier_id, au_plus_tot)
      values (${passage}, ${x}, ${d.fil}, ${message}, ${code}, ${code}, ${`<${code}.${message}.${++n}@exemple.test>`}, 'planifie', ${d.id}, now()) returning id`;
    return e!.id as number;
  }
  const statut = async (id: number): Promise<string> => (await base.sql`select statut from envois where id = ${id}`)[0]!.statut as string;
  const lignes = async (dossierId: number) => base.sql`select evenement, issue, code_modele, sujet, lecture from etapes_conversation where dossier_id = ${dossierId} order by id`;
  const depot = () => depotReel(base.db, passage, 'v');

  it('envoi d\'une question : réservée avant l\'appel (conversation inchangée), état produit dans la transaction de « envoye » ; rejoué, rien deux fois', async () => {
    const d = await dossier();
    const id = await envoi(d, 'T9', 'm1');
    assert.equal(await depot().marquerPrevu(id, 'e'), true);
    assert.equal(await lireConversation(base.db, d.id), null, 'avant l\'appel : aucune conversation écrite');
    assert.deepEqual((await lignes(d.id)).map((l) => [l.evenement, l.issue, l.sujet]), [[cleEnvoi('m1', id), 'prevu', 'message:m1']]);
    await depot().issue(id, { statut: 'envoye', gmailMessageId: 'g1' });
    const c = await lireConversation(base.db, d.id);
    assert.deepEqual([c?.etat.attenteDe, c?.etat.etape, c?.etat.modeleAttendu], ['cliente', 'attente_information', 'T9']);
    assert.deepEqual((await lignes(d.id)).map((l) => l.issue), ['envoye']);
    // Réconciliation rejouée (ligne déjà envoyée) et producteur rappelé : rien deux fois.
    await depot().issue(id, { statut: 'envoye', detail: 'reconcilie', gmailMessageId: 'g1' }, ['prevu', 'ambigu']);
    await base.db.transaction(async (tx) => produireEnvoi(tx, id, plus(3)));
    assert.equal((await lireConversation(base.db, d.id))!.version, c!.version);
    assert.equal((await lignes(d.id)).length, 1);
    // Une réservation rappelée sur une ligne déjà partie ne la remet jamais à « prevu » (seule une ligne « annule » se reprend).
    assert.equal(await base.db.transaction((tx) => reserverEnvoi(tx, id, plus(4))), 'deux_questions');
    await poserConversation(base.db, d.id, CONVERSATION_INITIALE, c!.version);
    assert.equal(await base.db.transaction((tx) => reserverEnvoi(tx, id, plus(4))), null);
    assert.deepEqual((await lignes(d.id)).map((l) => l.issue), ['envoye']);
  });

  it('envoi parti sans réservation (tenté avant ce module) sur un sujet déjà réservé : aucune ligne, aucun état (jamais deux e-mails comptés sur un sujet)', async () => {
    const d = await dossier();
    const a = await envoi(d, 'T9', 'm1');
    const b = await envoi(d, 'T11', 'm1');
    assert.equal(await depot().marquerPrevu(a, 'e'), true);
    await base.db.transaction((tx) => produireEnvoi(tx, b, plus(1)));
    assert.equal(await lireConversation(base.db, d.id), null);
    assert.deepEqual((await lignes(d.id)).map((l) => [l.evenement, l.issue]), [[cleEnvoi('m1', a), 'prevu']]);
  });

  it('transaction : une panne de l\'écriture de la conversation annule aussi l\'issue « envoye » (la ligne reste « prevu », reprise par la réconciliation)', async () => {
    const d = await dossier();
    const id = await envoi(d, 'T9', 'm1');
    assert.equal(await depot().marquerPrevu(id, 'e'), true);
    await base.sql.unsafe(`create function panne_conv() returns trigger language plpgsql as $$ begin raise exception 'panne injectée'; end $$;
      create trigger panne_conv before insert or update on conversations for each row execute function panne_conv();`);
    try {
      await assert.rejects(depot().issue(id, { statut: 'envoye', gmailMessageId: 'g1' }), (e: Error) => /panne injectée/.test(String((e as { cause?: unknown }).cause ?? e)));
    } finally {
      await base.sql.unsafe('drop trigger panne_conv on conversations; drop function panne_conv();');
    }
    assert.equal(await statut(id), 'prevu');
    assert.equal(await lireConversation(base.db, d.id), null);
    assert.deepEqual((await lignes(d.id)).map((l) => l.issue), ['prevu']);
    // Réconciliation : le message retrouvé passe la ligne à `envoye` et produit l'état.
    await depot().issue(id, { statut: 'envoye', detail: 'reconcilie', gmailMessageId: 'g1' }, ['prevu', 'ambigu']);
    assert.equal((await lireConversation(base.db, d.id))?.etat.attenteDe, 'cliente');
  });

  it('envoi refusé (refus sûr) ou rendu à « planifie » (limite de Google) : rien d\'écrit dans la conversation, le sujet est libéré et la réservation reprend', async () => {
    const d = await dossier();
    const id = await envoi(d, 'T9', 'm1');
    assert.equal(await depot().marquerPrevu(id, 'e'), true);
    await depot().rendrePlanifie(id);
    assert.deepEqual((await lignes(d.id)).map((l) => l.issue), ['annule']);
    assert.equal(await depot().marquerPrevu(id, 'e'), true, 'reprise de la même ligne : la réservation repasse « prevu »');
    assert.deepEqual((await lignes(d.id)).map((l) => l.issue), ['prevu']);
    await depot().issue(id, { statut: 'echec', detail: 'refus:x' });
    assert.deepEqual((await lignes(d.id)).map((l) => l.issue), ['annule']);
    assert.equal(await lireConversation(base.db, d.id), null);
    // Ambigu : la réservation est gardée (compté comme parti). T3 tient lieu de réponse quelconque dans ce fichier (T6 est une question depuis le lot L1).
    const id2 = await envoi(d, 'T3', 'm2');
    assert.equal(await depot().marquerPrevu(id2, 'e'), true);
    await depot().issue(id2, { statut: 'ambigu', detail: 'ambigu:x' });
    assert.equal((await lignes(d.id)).at(-1)!.issue, 'prevu');
  });

  it('deux réservations concurrentes sans conversation (revue adverse du lot 3) : une seule passe, l\'autre est refusée « sujet_pris », jamais une erreur', async () => {
    const d = await dossier();
    const a = await envoi(d, 'T2', 'm1');
    const b = await envoi(d, 'T3', 'm1');
    const autre = ouvrir(URL_BASE!); // deux connexions : `ouvrir` n'en a qu'une, qui sérialiserait les deux transactions
    try {
      // La première réservation tient sa transaction ouverte pendant que la seconde insère : celle-ci attend l'index unique, puis le viole.
      let second: Promise<unknown> | undefined;
      await base.db.transaction(async (tx) => {
        assert.equal(await reserverEnvoi(tx, a, plus(0)), null);
        second = depotReel(autre.db, passage, 'v').marquerPrevu(b, 'e').catch((e: unknown) => e);
        await new Promise((r) => setTimeout(r, 300));
      });
      assert.equal(await second, 'sujet_pris');
    } finally {
      await autre.fermer();
    }
    assert.equal(await statut(b), 'planifie', 'le refus annule aussi l\'intention');
    assert.equal((await lignes(d.id)).filter((l) => l.issue === 'prevu').length, 1);
  });

  it('annulation après réservation (revue adverse du lot 3) : la levée d\'un envoi ambigu par l\'administration et la prise de main libèrent le sujet', async () => {
    const { leverBlocageEnvoi, prendreLaMain } = await import('./reglages.ts');
    const d = await dossier();
    const a = await envoi(d, 'T3', 'm1');
    assert.equal(await depot().marquerPrevu(a, 'e'), true);
    await depot().issue(a, { statut: 'ambigu', detail: 'ambigu:test' });
    assert.equal(await leverBlocageEnvoi(base.db, { auteur: 'admin@exemple.test', role: 'admin', id: a, dossierId: d.id, verifie: true }), 'leve');
    assert.deepEqual((await lignes(d.id)).map((l) => [l.evenement, l.issue]), [[cleEnvoi('m1', a), 'annule']]);
    const b = await envoi(d, 'T11', 'm1');
    assert.equal(await depot().marquerPrevu(b, 'e'), true, 'sujet libre : un autre envoi au même message se réserve');
    // Prise de main : la ligne « prevu » de l'envoi annulé repasse « annule ».
    assert.equal(await prendreLaMain(base.db, { auteur: 'equipe@exemple.test', filId: d.fil, dossierId: d.id }), 'pris');
    assert.equal(await statut(b), 'annule');
    assert.deepEqual((await lignes(d.id)).map((l) => l.issue), ['annule', 'annule']);
  });

  it('jamais deux e-mails sur le même sujet : un second envoi au même message est refusé avant l\'appel (reste « planifie ») ; l\'index de 0045 refuse une seconde ligne', async () => {
    const d = await dossier();
    const a = await envoi(d, 'T3', 'm1');
    const b = await envoi(d, 'T11', 'm1');
    assert.equal(await depot().marquerPrevu(a, 'e'), true);
    assert.equal(await depot().marquerPrevu(b, 'e'), 'sujet_pris');
    assert.equal(await statut(b), 'planifie', 'le refus annule aussi l\'intention');
    await depot().issue(a, { statut: 'envoye', gmailMessageId: 'g1' });
    assert.equal(await depot().marquerPrevu(b, 'e'), 'sujet_pris', 'parti : toujours refusé');
    await assert.rejects(base.sql`insert into etapes_conversation (dossier_id, evenement, source, etape_avant, etape_apres, code_modele, issue, version_moteur, sujet)
      values (${d.id}, 'message:m1.x', 'moteur', 'initiale', 'initiale', 'T11', 'prevu', 'v', 'message:m1')`, /etapes_conversation_sujet_unique/);
    // Un autre dossier, ou un autre message : libre.
    const d2 = await dossier();
    assert.equal(await depot().marquerPrevu(await envoi(d2, 'T3', 'm1'), 'e'), true);
    assert.equal(await depot().marquerPrevu(await envoi(d, 'T12', 'm2'), 'e'), true);
  });

  it('D10 (H12 b) : e-mail de suite d\'un geste annoncé par le précédent (T54) : sujet de l\'événement accepté, une fois ; sans D10 ou après une réponse : sujet_pris', async () => {
    const d = await dossier();
    const a = await envoi(d, 'T54', 'm1');
    assert.equal(await depot().marquerPrevu(a, 'e'), true);
    await depot().issue(a, { statut: 'envoye', gmailMessageId: 'g1' });
    const b = await envoi(d, 'T58', 'm1');
    assert.equal(await depot().marquerPrevu(b, 'e'), 'sujet_pris', 'sans D10 : la règle d\'avant');
    assert.equal(await depot().marquerPrevu(b, 'e', undefined, { evenement: 'modification_confirmee:7' }), true);
    assert.deepEqual((await lignes(d.id)).map((l) => `${l.code_modele}:${l.issue}:${l.sujet}`), ['T54:envoye:message:m1', 'T58:prevu:modification_confirmee:7']);
    const c = await envoi(d, 'T56', 'm1'); // un autre e-mail sur le même événement (envois_fil_code refuse déjà un second T58)
    assert.equal(await depot().marquerPrevu(c, 'e', undefined, { evenement: 'modification_confirmee:7' }), 'sujet_pris', 'un événement, un e-mail');
    // Précédent de rôle « réponse » (T57) : rien n'est annoncé, la suite reste refusée.
    const r = await dossier();
    const x = await envoi(r, 'T57', 'm2');
    assert.equal(await depot().marquerPrevu(x, 'e'), true);
    await depot().issue(x, { statut: 'envoye', gmailMessageId: 'g2' });
    assert.equal(await depot().marquerPrevu(await envoi(r, 'T58', 'm2'), 'e', undefined, { evenement: 'modification_confirmee:8' }), 'sujet_pris');
  });

  it('jamais deux questions de suite (G11, H7), jamais d\'envoi sur une conversation gelée : refus avant l\'appel', async () => {
    const d = await dossier();
    const q = await envoi(d, 'T9', 'm1');
    assert.equal(await depot().marquerPrevu(q, 'e'), true);
    await depot().issue(q, { statut: 'envoye', gmailMessageId: 'g1' });
    const q2 = await envoi(d, 'T4', 'm2');
    assert.equal(await depot().marquerPrevu(q2, 'e'), 'deux_questions');
    assert.equal(await statut(q2), 'planifie');
    const g = await dossier();
    await poserConversation(base.db, g.id, { ...CONVERSATION_INITIALE, gelee: true }, null);
    assert.equal(await depot().marquerPrevu(await envoi(g, 'T3', 'm3'), 'e'), 'conversation_gelee');
  });

  it('envoi manuel parti : la conversation existante du dossier est gelée dans la même transaction (aucune relance après une réponse humaine)', async () => {
    const d = await dossier({ hache: 'h' });
    await poserConversation(base.db, d.id, etatDe(apresEnvoi(CONVERSATION_INITIALE, 'T9', T0)), null);
    const [m] = await base.sql`insert into envois_manuels (fil_id, auteur, message_gmail, demandeur_hache, empreinte, message_id, statut)
      values (${d.fil}, 'cindy@exemple.test', 'm1', 'h', 'e', '<man@exemple.test>', 'prevu') returning id`;
    await depotManuelReel(base.db, passage, 'v').issue(m!.id as number, { statut: 'envoye', gmailMessageId: 'g' });
    const c = await lireConversation(base.db, d.id);
    assert.deepEqual([c?.etat.gelee, c?.etat.echeanceLe], [true, null]);
  });

  it('ticket F1 créé : la réclamation Futurlog est notée dans la conversation, dans la transaction de « cree »', async () => {
    const d = await dossier({ commande: '#15401' });
    const x = await decision(d, 'm1');
    const [t] = await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, statut, dossier_id) values (${passage}, ${x}, '#15401', 'F1', 'prevu', ${d.id}) returning id`;
    await depot().issueTicket(t!.id as number, { statut: 'cree', ticketFuturlog: '42' });
    const c = await lireConversation(base.db, d.id);
    assert.equal(c?.etat.attenteDe, 'futurlog');
    assert.notEqual(c?.etat.reclamationDepuis, null);
    assert.equal(c?.etat.echeanceLe, null, 'H10 c : jamais d\'échéance vers Futurlog');
  });

  it('lecture d\'une réponse (G14) : la ligne « message:<id> » d\'abord, l\'état ne change qu\'une fois ; même message relu : rien ; gelée : journal seul', async () => {
    const d = await dossier();
    await poserConversation(base.db, d.id, etatDe(apresEnvoi(CONVERSATION_INITIALE, 'T9', T0)), null);
    assert.equal(await base.db.transaction((tx) => lireReponseEnBase(tx, d.id, { messageGmail: 'r1', lire: 'autre', langue: 'fr', le: plus(1) })), true);
    const c = await lireConversation(base.db, d.id);
    assert.deepEqual([c?.etat.attenteDe, c?.etat.echeanceLe], ['equipe', null]);
    assert.equal(await base.db.transaction((tx) => lireReponseEnBase(tx, d.id, { messageGmail: 'r1', lire: 'autre', langue: 'fr', le: plus(2) })), false);
    assert.equal((await lireConversation(base.db, d.id))!.version, c!.version);
    assert.deepEqual((await lignes(d.id)).map((l) => [l.evenement, l.lecture, l.issue]), [['message:r1', 'autre', 'equipe']]);
    // G14 : un remerciement en anglais ne clôt jamais ; en français, il clôt une conversation sans attente.
    const e = await dossier();
    await poserConversation(base.db, e.id, { ...CONVERSATION_INITIALE, etape: 'close' }, null);
    await base.db.transaction((tx) => lireReponseEnBase(tx, e.id, { messageGmail: 'r2', lire: 'remerciement', langue: 'en', le: plus(1) }));
    assert.equal((await lignes(e.id))[0]!.issue, 'annule');
    const g = await dossier();
    await poserConversation(base.db, g.id, { ...etatDe(apresEnvoi(CONVERSATION_INITIALE, 'T9', T0)), gelee: true, echeanceLe: null }, null);
    await base.db.transaction((tx) => lireReponseEnBase(tx, g.id, { messageGmail: 'r3', lire: 'autre', langue: 'fr', le: plus(1) }));
    assert.equal((await lireConversation(base.db, g.id))?.etat.attenteDe, 'cliente', 'gelée : état inchangé');
    assert.equal((await lignes(g.id))[0]!.issue, 'gele');
    // Sans conversation : rien n'est créé par un message.
    const s = await dossier();
    assert.equal(await base.db.transaction((tx) => lireReponseEnBase(tx, s.id, { messageGmail: 'r4', lire: 'autre', langue: 'fr', le: plus(1) })), false);
    assert.equal(await lireConversation(base.db, s.id), null);
  });

  it('LECTURE-REPONSE-BRANCHEMENT par le vrai passage (executerPassage, stockageReel) : le message suivant de la cliente est lu dans l\'état de sa conversation, une seule fois', async () => {
    process.env.SAV_CLE_HACHAGE ??= 'cle-de-test-fictive-de-32-caracteres-au-moins';
    const { executerPassage, stockageReel } = await import('../jobs/passage.ts');
    const { decoderFil } = await import('../connectors/gmail.ts');
    const b64 = (t: string) => Buffer.from(t, 'utf8').toString('base64url');
    const msg = (id: string, le: number, texte: string) => ({ id, labelIds: ['INBOX'], internalDate: String(le), payload: { mimeType: 'text/plain', body: { data: b64(texte) },
      headers: [{ name: 'From', value: 'Cliente <cliente-z@example.test>' }, { name: 'To', value: 'sav@boite.test' }, { name: 'Subject', value: 'Ma demande' }, { name: 'Message-ID', value: `<${id}@exemple.test>` }] } });
    const gmail: Record<string, ReturnType<typeof msg>[]> = {};
    const refus = { ok: false, modele: 'faux', erreur: { motif: 'refus', detail: '', transitoire: false, fatale: false }, usage: { inputTokens: 0, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0 } };
    const sources = {
      listerFils: async () => Object.keys(gmail).map((id) => ({ id, historyId: String(100 + gmail[id]!.length) })),
      lireFil: async (id: string) => decoderFil({ id, historyId: String(100 + gmail[id]!.length), messages: gmail[id]! } as never),
      lireExpeditions: async () => [], commandeParNom: async () => null, commandesDuClient: async () => [],
      classifierA: async () => refus, classifierB: async () => refus,
    } as never;
    const passer = async () => {
      const [p] = await base.sql`insert into passages (statut, mode) values ('en_cours', 'ombre') returning id`;
      return executerPassage(sources, stockageReel(base.db), { boite: 'sav@boite.test', maintenant: new Date(), curseur: null, passageId: p!.id, passage: null, versionRouteur: 'v', journal: () => {}, rejeu: null });
    };
    const t0 = Date.now() - 3_600_000;
    gmail.z = [msg('z1', t0, 'Bonjour, ma commande n\'est pas arrivée, pouvez-vous regarder ?')];
    await passer();
    const dz = Number((await base.sql`select dossier_id from dossiers_fils where fil_id = 'z'`)[0]!.dossier_id);
    assert.equal((await lignes(dz)).length, 0, 'sans conversation : rien n\'est créé par un message');
    await poserConversation(base.db, dz, etatDe(apresEnvoi(CONVERSATION_INITIALE, 'T9', new Date(t0 + 1000))), null);
    gmail.z.push(msg('z2', t0 + 60_000, 'Voici les précisions demandées : le colis devait arriver lundi.'));
    await passer();
    const c = await lireConversation(base.db, dz);
    assert.deepEqual([c?.etat.attenteDe, c?.etat.echeanceLe], ['equipe', null], 'la réponse termine l\'attente vers l\'équipe et annule l\'échéance');
    assert.deepEqual((await lignes(dz)).map((l) => [l.evenement, l.lecture, l.issue]), [['message:z2', 'autre', 'equipe']]);
    await passer(); // même message relu (aucun nouveau) : rien deux fois
    assert.equal((await lireConversation(base.db, dz))!.version, c!.version);
    assert.equal((await lignes(dz)).length, 1);
  });

  it('mail Futurlog « résolu » par le vrai rattachement (store/enquetes.ts) : la réclamation est levée, l\'équipe reprend, clé unique (le même mail relu ne produit rien)', async () => {
    const d = await dossier({ commande: '#15404' });
    const x = await decision(d, 'm1');
    await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, statut, dossier_id, ticket_futurlog, cree_le) values (${passage}, ${x}, '#15404', 'F1', 'cree', ${d.id}, '54321', ${T0.toISOString()}::timestamptz)`;
    await poserConversation(base.db, d.id, etatDe(apresEnvoi(CONVERSATION_INITIALE, 'F1', T0)), null);
    const { rattacherMailFuturlog } = await import('./enquetes.ts');
    // Un mail « mise à jour » ne lève rien.
    assert.equal(await rattacherMailFuturlog(base.db, { ticket: '54321', statut: 'mise_a_jour', messageGmail: 'mf0', recuLe: plus(3).getTime() }, CTX_MAIL), 'rattache_equipe');
    assert.equal((await lireConversation(base.db, d.id))?.etat.attenteDe, 'futurlog');
    assert.equal(await rattacherMailFuturlog(base.db, { ticket: '54321', statut: 'resolue', messageGmail: 'mf1', recuLe: plus(5).getTime() }, CTX_MAIL), 'rattache_equipe');
    const c = await lireConversation(base.db, d.id);
    assert.deepEqual([c?.etat.reclamationDepuis, c?.etat.attenteDe], [null, 'equipe']);
    assert.equal(await rattacherMailFuturlog(base.db, { ticket: '54321', statut: 'resolue', messageGmail: 'mf1', recuLe: plus(5).getTime() }, CTX_MAIL), 'deja_rattache');
    assert.equal(await base.db.transaction((tx) => mailFuturlogResolu(tx, d.id, 999, plus(6))), false, 'déjà levée : rien');
    assert.deepEqual((await lignes(d.id)).map((l) => l.evenement.split(':')[0]), ['mail_futurlog']);
    assert.equal((await lireConversation(base.db, d.id))!.version, c!.version);
    // Réclamation rouverte ensuite (nouveau ticket) : le même mail rejoué ne la lève pas une seconde fois (clé unique `mail_futurlog:<id>`).
    const [mf1] = await base.sql`select id from mails_futurlog where message_gmail = 'mf1'`;
    await poserConversation(base.db, d.id, { ...c!.etat, attenteDe: 'futurlog', reclamationDepuis: plus(7).toISOString() }, c!.version);
    assert.equal(await base.db.transaction((tx) => mailFuturlogResolu(tx, d.id, mf1!.id as number, plus(8))), false);
    assert.notEqual((await lireConversation(base.db, d.id))?.etat.reclamationDepuis, null);
  });

  it('ATTENTE-FUTURLOG-TICKET-CLOTURE : une réclamation « cree » SANS conversation n\'est jamais close par l\'inactivité (J+31, J+90) ; résolue par un mail après elle : close', async () => {
    const t = await dossier({ commande: '#15402' });
    const x = await decision(t, 'm1');
    await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, statut, dossier_id, cree_le, ticket_futurlog) values (${passage}, ${x}, '#15402', 'F1', 'cree', ${t.id}, ${T0.toISOString()}::timestamptz, '12345')`;
    const sans = await dossier();
    for (const j of [31, 90]) {
      await requeteCloreInactifs(base.db, plus(j));
      const [lu] = await requeteDossiersDuFil(base.db, t.fil);
      assert.equal(estClos(lu!, plus(j)), false, `J+${j}`);
      assert.equal((await base.sql`select clos_le from dossiers where id = ${t.id}`)[0]!.clos_le, null);
      const [enSql] = await base.db.select({ clos: closEnSql(plus(j)) }).from(dossiers).where(eqId(t.id));
      assert.equal(enSql!.clos, false, `J+${j} en SQL`);
    }
    assert.notEqual((await base.sql`select clos_le from dossiers where id = ${sans.id}`)[0]!.clos_le, null, 'un dossier sans attente est clos');
    assert.ok((await dossiersEnAttente(base.db)).some((a) => a.dossierId === t.id && a.attenteDe === 'futurlog'));
    // Un mail Futurlog « resolue » reçu après le ticket : la réclamation n'est plus ouverte, le dossier se clôt à son tour.
    await base.sql`insert into mails_futurlog (ticket_futurlog, message_gmail, dossier_id, statut, recu_le) values ('12345', 'mf1', ${t.id}, 'resolue', ${plus(2).toISOString()}::timestamptz)`;
    assert.ok(!(await dossiersEnAttente(base.db)).some((a) => a.dossierId === t.id), 'résolue : la demande sort de « Ce que le service attend »');
    await requeteCloreInactifs(base.db, plus(91));
    assert.notEqual((await base.sql`select clos_le from dossiers where id = ${t.id}`)[0]!.clos_le, null);
  });

  // Revue adverse du lot 3 : la réclamation se lit ticket par ticket, jamais au niveau du dossier.
  async function ticket(d: { id: number; fil: string }, o: { code: string; statut: string; numero: string | null; le: Date; commande?: string }): Promise<void> {
    const x = await decision(d, `mt${++n}`);
    await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, statut, dossier_id, cree_le, ticket_futurlog)
      values (${passage}, ${x}, ${o.commande ?? '#15410'}, ${o.code}, ${o.statut}, ${d.id}, ${o.le.toISOString()}::timestamptz, ${o.numero})`;
  }
  const closLe = async (id: number): Promise<unknown> => (await base.sql`select clos_le from dossiers where id = ${id}`)[0]!.clos_le;
  const enAttenteFuturlog = async (id: number): Promise<boolean> => (await dossiersEnAttente(base.db)).some((a) => a.dossierId === id && a.attenteDe === 'futurlog');

  it('deux tickets sur un dossier (avec conversation) : le « resolue » du premier ne lève ni la réclamation, ni l\'attente, ni la garde de clôture du second (J+31, J+90)', async () => {
    const d = await dossier({ commande: '#15410' });
    await ticket(d, { code: 'F1', statut: 'cree', numero: '11111', le: T0 });
    await poserConversation(base.db, d.id, etatDe(apresEnvoi(CONVERSATION_INITIALE, 'F1', T0)), null);
    await ticket(d, { code: 'F4', statut: 'cree', numero: '22222', le: plus(1) });
    const { rattacherMailFuturlog } = await import('./enquetes.ts');
    assert.equal(await rattacherMailFuturlog(base.db, { ticket: '11111', statut: 'resolue', messageGmail: 'mfa', recuLe: plus(3).getTime() }, CTX_MAIL), 'rattache_equipe');
    assert.notEqual((await lireConversation(base.db, d.id))?.etat.reclamationDepuis, null, 'le second ticket attend encore Futurlog');
    assert.ok(await enAttenteFuturlog(d.id));
    for (const j of [31, 90]) {
      await requeteCloreInactifs(base.db, plus(j));
      assert.equal(await closLe(d.id), null, `J+${j}`);
      const [enSql] = await base.db.select({ clos: closEnSql(plus(j)) }).from(dossiers).where(eqId(d.id));
      assert.equal(enSql!.clos, false, `J+${j} en SQL`);
    }
    // Le second répond à son tour : la réclamation est levée, la demande sort de la vue, puis se clôt.
    assert.equal(await rattacherMailFuturlog(base.db, { ticket: '22222', statut: 'resolue', messageGmail: 'mfb', recuLe: plus(4).getTime() }, CTX_MAIL), 'rattache_equipe');
    assert.equal((await lireConversation(base.db, d.id))?.etat.reclamationDepuis, null);
    assert.ok(!(await enAttenteFuturlog(d.id)));
    await requeteCloreInactifs(base.db, plus(91));
    assert.notEqual(await closLe(d.id), null);
  });

  it('deux tickets sans conversation : le « resolue » d\'un seul ne clôt pas le dossier et ne le retire pas de la vue', async () => {
    const d = await dossier({ commande: '#15411' });
    await ticket(d, { code: 'F1', statut: 'cree', numero: '33333', le: T0, commande: '#15411' });
    await ticket(d, { code: 'F4', statut: 'cree', numero: '44444', le: plus(1), commande: '#15411' });
    await base.sql`insert into mails_futurlog (ticket_futurlog, message_gmail, dossier_id, statut, recu_le) values ('33333', 'mfc', ${d.id}, 'resolue', ${plus(5).toISOString()}::timestamptz)`;
    assert.ok(await enAttenteFuturlog(d.id));
    await requeteCloreInactifs(base.db, plus(31));
    assert.equal(await closLe(d.id), null);
  });

  it('ticket d\'issue inconnue (« ambigu », « prevu » sans numéro) : peut-être ouvert chez Futurlog, jamais clos à J+31 ni J+90, visible ; « echec » : clos', async () => {
    const amb = await dossier({ commande: '#15412' });
    await ticket(amb, { code: 'F1', statut: 'ambigu', numero: null, le: T0, commande: '#15412' });
    const prv = await dossier({ commande: '#15413' });
    await ticket(prv, { code: 'F1', statut: 'prevu', numero: null, le: T0, commande: '#15413' });
    const ech = await dossier({ commande: '#15414' });
    await ticket(ech, { code: 'F1', statut: 'echec', numero: null, le: T0, commande: '#15414' });
    for (const j of [31, 90]) {
      await requeteCloreInactifs(base.db, plus(j));
      assert.equal(await closLe(amb.id), null, `ambigu J+${j}`);
      assert.equal(await closLe(prv.id), null, `prevu J+${j}`);
    }
    assert.ok(await enAttenteFuturlog(amb.id));
    assert.ok(await enAttenteFuturlog(prv.id));
    assert.ok(!(await enAttenteFuturlog(ech.id)));
    assert.notEqual(await closLe(ech.id), null, 'un refus sûr de Futurlog n\'ouvre aucune réclamation');
  });

  it('estClos (TypeScript) et closEnSql donnent le même verdict à J+29, J+31 et J+90, avec et sans réclamation', async () => {
    const a = await dossier();
    const b = await dossier();
    await poserConversation(base.db, b.id, etatDe(apresEnvoi(CONVERSATION_INITIALE, 'F2', T0)), null);
    for (const j of [29, 31, 90]) {
      for (const d of [a, b]) {
        const [lu] = await requeteDossiersDuFil(base.db, d.fil);
        const [enSql] = await base.db.select({ clos: closEnSql(plus(j)) }).from(dossiers).where(eqId(d.id));
        assert.equal(enSql!.clos, estClos(lu!, plus(j)), `dossier ${d.id} J+${j}`);
      }
    }
  });

  it('message tardif (RATTACHEMENT-TARDIF-BRANCHEMENT) : le nouveau dossier garde le lien vers le dossier clos du même demandeur ET de la même commande, sans le rouvrir', async () => {
    const clos = await dossier({ hache: 'h1', commande: '#15403', closLe: plus(1) });
    await dossier({ hache: 'h1', commande: '#15999', closLe: plus(2) });
    const evenement = async (fil: string, commande: string) => {
      await base.sql`insert into fils (id, etat) values (${fil}, 'AUTO')`;
      const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente)
        values (${passage}, ${fil}, 'mt', ${`v${++n}`}, 'exception', 'exception', '[]'::jsonb, 'x', 'x', false) returning id`;
      return { filId: fil, decisionId: x!.id as number, demandeurHache: 'h1', commande, flux: null, etat: 'AUTO' as const, eluFilId: null };
    };
    const r = await rattacher(depotDossiers(base.db), await evenement('cccccccccccccccc', '#15403'), null, plus(40));
    assert.equal(r.type, 'nouveau');
    const [nv] = await base.sql`select rattache_a from dossiers where id = ${r.dossierId}`;
    assert.equal(nv!.rattache_a, clos.id);
    assert.notEqual((await base.sql`select clos_le from dossiers where id = ${clos.id}`)[0]!.clos_le, null, 'jamais rouvert');
    // Autre commande du même demandeur : aucun lien.
    const r2 = await rattacher(depotDossiers(base.db), await evenement('dddddddddddddddd', '#15000'), null, plus(40));
    assert.equal((await base.sql`select rattache_a from dossiers where id = ${r2.dossierId}`)[0]!.rattache_a, null);
  });

  it('ECHEANCE-BRANCHEMENT : le pas du passage (echeancesDuPassage) ne fait rien interrupteur coupé ; ouvert, il joue l\'échéance sans aucune ligne « envois » ; jamais en rejeu, pour un fil ou une campagne', async () => {
    process.env.SAV_CLE_HACHAGE ??= 'cle-de-test-fictive-de-32-caracteres-au-moins';
    const { echeancesDuPassage } = await import('../jobs/passage.ts');
    const d = await dossier();
    await poserConversation(base.db, d.id, etatDe(apresEnvoi(CONVERSATION_INITIALE, 'T9', T0)), null);
    const tard = plus(30);
    const avant = await lireConversation(base.db, d.id);
    assert.deepEqual(await echeancesDuPassage(base.db, { rejeu: null, fil: null, campagne: null }, tard), {}, 'absent : coupé');
    await base.sql`insert into parametres (cle, valeur) values ('echeances_actives', 'non')`;
    assert.deepEqual(await echeancesDuPassage(base.db, { rejeu: null, fil: null, campagne: null }, tard), {});
    assert.equal((await lireConversation(base.db, d.id))!.version, avant!.version, 'coupé : aucun changement');
    await base.sql`update parametres set valeur = 'oui' where cle = 'echeances_actives'`;
    for (const p of [{ rejeu: 7, fil: null, campagne: null }, { rejeu: null, fil: d.fil, campagne: null }, { rejeu: null, fil: null, campagne: 3 }]) {
      assert.deepEqual(await echeancesDuPassage(base.db, p, tard), {}, JSON.stringify(p));
    }
    const c = await echeancesDuPassage(base.db, { rejeu: null, fil: null, campagne: null }, tard);
    assert.deepEqual([c.echeances_lues, c.echeances_equipe, c.echeances_relances], [1, 1, 0], 'T9 sans relance prévue : l\'équipe reprend');
    assert.equal((await base.sql`select count(*)::int as n from envois`)[0]!.n, 0);
    assert.equal((await lireConversation(base.db, d.id))?.etat.attenteDe, 'equipe');
  });

  it('retour arrière de 0045 rejoué dans une transaction annulée : colonnes, index et contraintes retirés, journal drizzle retiré ; 0045 reste en place', async () => {
    assert.equal(retourArriere.length, 6);
    const ANNULER = new Error('annuler');
    await assert.rejects(base.sql.begin(async (tx) => {
      for (const q of retourArriere) await tx.unsafe(q);
      const [c] = await tx`select count(*)::int as n from information_schema.columns where (table_name, column_name) in (('etapes_conversation', 'sujet'), ('dossiers', 'rattache_a'))`;
      assert.equal(c!.n, 0);
      const [i] = await tx`select to_regclass('etapes_conversation_sujet_unique') as r`;
      assert.equal(i!.r, null);
      const [j] = await tx`select count(*)::int as n from drizzle.__drizzle_migrations where created_at = 1796500000000`;
      assert.equal(j!.n, 0);
      throw ANNULER;
    }), (e) => e === ANNULER);
    assert.notEqual((await base.sql`select to_regclass('etapes_conversation_sujet_unique') as r`)[0]!.r, null);
  });
  // --- Lot L4 (h12/auto-conversation.md §6, tests 19 à 21, D-C2) : réservation et production d'une relance réelle, conversation du fil, réclamations ---
  const valider = async (code: string): Promise<void> => {
    await base.sql`insert into modeles_versions (code, contenu, empreinte, auteur, active, validee_par, validee_le) values (${code}, 'x', ${'a'.repeat(64)}, 'cindy@exemple.test', true, 'cindy@exemple.test', now())`;
  };
  // T4 envoyée à T0 sur un dossier avec commande, échéance passée et journalisée `prevu` par le vrai job (T24 validée), puis la ligne T24 planifiée.
  async function relancePrete(o: { echeance?: boolean; hache?: string } = {}): Promise<{ d: { id: number; fil: string }; r: number }> {
    await valider('T24');
    const d = await dossier({ commande: '#15400', hache: o.hache ?? 'h-rel' });
    const q = await envoi(d, 'T4', 'm1');
    await base.sql`update envois set statut = 'envoye', envoye_le = ${T0.toISOString()}::timestamptz where id = ${q}`;
    await poserConversation(base.db, d.id, etatDe(apresEnvoi(CONVERSATION_INITIALE, 'T4', T0)), null);
    if (o.echeance !== false) assert.equal((await jouerEcheances(base.db, plus(10))).relances, 1);
    return { d, r: await envoi(d, 'T24', 'm1') };
  }
  const echeances = async (id: number) => [...await base.sql`select evenement, issue, code_modele from etapes_conversation where dossier_id = ${id} and evenement like 'echeance:%' order by id`];

  it('lot L4, test 19 : réservation d\'une relance (reserverRelance) acceptée seulement à son échéance journalisée, faits rejoués sous le verrou ; aucune ligne de journal neuve', async () => {
    const ok = await relancePrete();
    assert.equal(await depot().marquerPrevu(ok.r, 'e'), true);
    assert.deepEqual(await echeances(ok.d.id), [{ evenement: (await echeances(ok.d.id))[0]!.evenement, issue: 'prevu', code_modele: 'T24' }], 'la ligne d\'échéance tient la réservation');
    assert.equal((await lignes(ok.d.id)).length, 1);
    await base.sql`truncate conversations, etapes_conversation, envois, decisions, dossiers_fils, dossiers, fils, modeles_versions restart identity cascade`;
    const sans = await relancePrete({ echeance: false });
    assert.equal(await depot().marquerPrevu(sans.r, 'e'), 'relance_hors_echeance', 'sans ligne d\'échéance');
    assert.equal(await statut(sans.r), 'planifie');
    await base.sql`truncate conversations, etapes_conversation, envois, decisions, dossiers_fils, dossiers, fils, modeles_versions restart identity cascade`;
    const fin = await relancePrete();
    const c = (await lireConversation(base.db, fin.d.id))!;
    await journaliserEtape(base.db, { dossierId: fin.d.id, evenement: cleEvenement('echeance', `${c.etat.echeanceLe}:fin`), source: 'echeance', etapeAvant: 'attente_pieces', etapeApres: 'equipe', codeModele: null, issue: 'equipe', versionMoteur: VERSION_CONVERSATION });
    assert.equal(await depot().marquerPrevu(fin.r, 'e'), 'relance_hors_echeance', 'suite « :fin » déjà écrite');
    await base.sql`truncate conversations, etapes_conversation, envois, decisions, dossiers_fils, dossiers, fils, modeles_versions restart identity cascade`;
    const equipe = await relancePrete();
    await base.db.transaction((tx) => lireReponseEnBase(tx, equipe.d.id, { messageGmail: 'r1', lire: 'autre', langue: 'fr', le: plus(10) }));
    assert.equal(await depot().marquerPrevu(equipe.r, 'e'), 'relance_hors_echeance', 'conversation à l\'équipe');
    await base.sql`truncate conversations, etapes_conversation, envois, decisions, dossiers_fils, dossiers, fils, modeles_versions restart identity cascade`;
    const ailleurs = await relancePrete({ hache: 'h-ail' });
    const autre = await dossier({ hache: 'h-ail' });
    await base.sql`update fils set dernier_auteur = 'cliente', dernier_message_le = ${plus(10).toISOString()}::timestamptz where id = ${autre.fil}`;
    assert.equal(await depot().marquerPrevu(ailleurs.r, 'e'), 'relance_hors_echeance', 'G6 : la cliente a écrit dans un autre fil après la planification');
    await base.sql`truncate conversations, etapes_conversation, envois, decisions, dossiers_fils, dossiers, fils, modeles_versions restart identity cascade`;
    const nonValidee = await relancePrete();
    await base.sql`delete from modeles_versions`;
    // Porte H8 exigée (validation_textes_requise = oui) : depuis le 2026-11-22 (Simon), absente, le texte de templates/ vaut validé.
    await base.sql`insert into parametres (cle, valeur) values ('validation_textes_requise', 'oui')`;
    assert.equal(await depot().marquerPrevu(nonValidee.r, 'e'), 'relance_hors_echeance', 'H8 : texte de la relance non validé à l\'appel');
    await base.sql`delete from parametres where cle = 'validation_textes_requise'`;
    await base.sql`truncate conversations, etapes_conversation, envois, decisions, dossiers_fils, dossiers, fils, modeles_versions restart identity cascade`;
    const horsDossier = await relancePrete();
    await base.sql`update envois set dossier_id = null where id = ${horsDossier.r}`;
    assert.equal(await depot().marquerPrevu(horsDossier.r, 'e'), 'relance_hors_echeance', 'relance sans dossier');
  });

  it('lot L4, test 20 : relance partie (produireRelance) : ligne d\'échéance « envoye », relance comptée, seconde échéance ; rejouée, rien deux fois ; partie après une réponse : journal seul, sans erreur ; refus : la ligne reste « prevu »', async () => {
    const { d, r } = await relancePrete();
    assert.equal(await depot().marquerPrevu(r, 'e'), true);
    await depot().issue(r, { statut: 'envoye', gmailMessageId: 'g1', envoyeLe: plus(10) });
    const c = (await lireConversation(base.db, d.id))!;
    assert.deepEqual([c.etat.relances, c.etat.attenteDe, c.etat.echeanceLe], [1, 'cliente', apresJoursOuvres(plus(10), 4).toISOString()]);
    assert.deepEqual((await echeances(d.id)).map((e) => e.issue), ['envoye']);
    await base.db.transaction((tx) => produireEnvoi(tx, r, plus(11)));
    assert.equal((await lireConversation(base.db, d.id))!.version, c.version, 'rejouée : rien deux fois');
    await base.sql`truncate conversations, etapes_conversation, envois, decisions, dossiers_fils, dossiers, fils, modeles_versions restart identity cascade`;
    const tard = await relancePrete();
    assert.equal(await depot().marquerPrevu(tard.r, 'e'), true);
    await base.db.transaction((tx) => lireReponseEnBase(tx, tard.d.id, { messageGmail: 'r1', lire: 'piece_recue', langue: 'fr', le: plus(10) }));
    const avant = (await lireConversation(base.db, tard.d.id))!;
    await depot().issue(tard.r, { statut: 'envoye', detail: 'reconcilie', gmailMessageId: 'g2', envoyeLe: plus(10) }, ['prevu', 'ambigu']);
    assert.deepEqual((await lireConversation(base.db, tard.d.id))!, avant, 'la réponse l\'emporte : conversation inchangée');
    assert.deepEqual((await echeances(tard.d.id)).map((e) => e.issue), ['envoye'], 'le journal dit ce qui est parti');
    // Partie après qu'une autre question attend la cliente (autre échéance) : la relance d'avant ne compte jamais pour elle.
    await base.sql`truncate conversations, etapes_conversation, envois, decisions, dossiers_fils, dossiers, fils, modeles_versions restart identity cascade`;
    const autreQ = await relancePrete();
    assert.equal(await depot().marquerPrevu(autreQ.r, 'e'), true);
    const lue = (await lireConversation(base.db, autreQ.d.id))!;
    await poserConversation(base.db, autreQ.d.id, etatDe(apresEnvoi(CONVERSATION_INITIALE, 'T4', plus(11))), lue.version);
    const neuve = (await lireConversation(base.db, autreQ.d.id))!;
    await depot().issue(autreQ.r, { statut: 'envoye', detail: 'reconcilie', gmailMessageId: 'g3', envoyeLe: plus(12) }, ['prevu', 'ambigu']);
    assert.deepEqual((await lireConversation(base.db, autreQ.d.id))!, neuve, 'nouvelle question : ni relance comptée, ni échéance déplacée');
    await base.sql`truncate conversations, etapes_conversation, envois, decisions, dossiers_fils, dossiers, fils, modeles_versions restart identity cascade`;
    const refus = await relancePrete();
    assert.equal(await depot().marquerPrevu(refus.r, 'e'), true);
    await depot().issue(refus.r, { statut: 'echec', detail: 'refus:x' });
    assert.deepEqual((await echeances(refus.d.id)).map((e) => e.issue), ['prevu'], 'jamais libérée : aucun second essai');
    assert.equal((await lireConversation(base.db, refus.d.id))!.etat.relances, 0);
  });

  it('lot L4, test 21 : conversationDuFil (dossier courant seul, attente de la cliente, au repos sans réclamation ni fiche) ; reclamationsOuvertes par n°, mail de fond et T66 par réclamation', async () => {
    const m = plus(1);
    const t4 = await dossier({ commande: '#15400' });
    await poserConversation(base.db, t4.id, etatDe(apresEnvoi(CONVERSATION_INITIALE, 'T4', T0)), null);
    assert.deepEqual(await conversationDuFil(base.db, t4.fil, m), { attente: { modele: 'T4', commande: '#15400' }, auRepos: false });
    const repos = await dossier();
    await poserConversation(base.db, repos.id, { ...CONVERSATION_INITIALE, etape: 'close' }, null);
    assert.deepEqual(await conversationDuFil(base.db, repos.fil, m), { attente: null, auRepos: true });
    const gele = await dossier();
    await poserConversation(base.db, gele.id, { ...etatDe(apresEnvoi(CONVERSATION_INITIALE, 'T4', T0)), gelee: true, echeanceLe: null }, null);
    assert.deepEqual(await conversationDuFil(base.db, gele.fil, m), { attente: null, auRepos: false });
    const sansConv = await dossier();
    assert.equal(await conversationDuFil(base.db, sansConv.fil, m), null);
    // Deux dossiers ouverts sur le même fil : lecture ambiguë, null.
    const deux = await dossier();
    await poserConversation(base.db, deux.id, { ...CONVERSATION_INITIALE, etape: 'close' }, null);
    const [d2] = await base.sql`insert into dossiers (etat, maj_le) values ('AUTO', ${T0.toISOString()}::timestamptz) returning id`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d2!.id}, ${deux.fil})`;
    assert.equal(await conversationDuFil(base.db, deux.fil, m), null);
    await base.sql`update dossiers set clos_le = ${T0.toISOString()}::timestamptz where id = ${d2!.id}`;
    assert.deepEqual(await conversationDuFil(base.db, deux.fil, m), { attente: null, auRepos: true }, 'le dossier clos ne compte pas');
    // Un ticket `cree` sans réponse : réclamation ouverte, jamais au repos (même conversation close).
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id)
      values (${passage}, ${repos.fil}, 'mt', 'vt', 'flux_1_C', 'flux_1_C', '["F1"]'::jsonb, 'x', 'x', false, ${repos.id}) returning id`;
    const ticket = async (dossierId: number, commande: string, code: string, numero: string, le: Date, decisionId: number): Promise<number> => {
      const [t] = await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, statut, ticket_futurlog, dossier_id, cree_le)
        values (${passage}, ${decisionId}, ${commande}, ${code}, 'cree', ${numero}, ${dossierId}, ${le.toISOString()}::timestamptz) returning id`;
      return t!.id as number;
    };
    await ticket(repos.id, '#15500', 'F1', '100001', T0, x!.id as number);
    assert.deepEqual(await conversationDuFil(base.db, repos.fil, m), { attente: null, auRepos: false });
    assert.deepEqual(await reclamationsOuvertes(base.db, ['#15500', '#99999']), { '#15500': { code: 'F1', mailDepuis: false, t66Envoye: false } }, 'clé : le n° que lit le routeur');
    assert.deepEqual(await reclamationsOuvertes(base.db, []), {});
    const mail = (statut: string, recu: Date, id: string) => base.sql`insert into mails_futurlog (ticket_futurlog, dossier_id, statut, recu_le, message_gmail) values ('100001', ${repos.id}, ${statut}, ${recu.toISOString()}::timestamptz, ${id})`;
    await mail('recue', plus(1), 'mf1');
    await mail('autre', new Date(T0.getTime() - JOUR), 'mf0');
    assert.equal((await reclamationsOuvertes(base.db, ['#15500']))['#15500']!.mailDepuis, false, 'accusé « recue » ou mail d\'avant le ticket : rien');
    await mail('autre', plus(2), 'mf2');
    assert.equal((await reclamationsOuvertes(base.db, ['#15500']))['#15500']!.mailDepuis, true, 'mail de fond après le ticket');
    const [e] = await base.sql`insert into envois (passage_id, decision_id, fil_id, message_gmail, code_message, modele, message_id, statut, dossier_id, commande, au_plus_tot, cree_le)
      values (${passage}, ${x!.id}, ${repos.fil}, 'mt', 'T66', 'T66', '<t66@exemple.test>', 'planifie', ${repos.id}, '#15500', now(), ${plus(1).toISOString()}::timestamptz) returning id`;
    assert.equal((await reclamationsOuvertes(base.db, ['#15500']))['#15500']!.t66Envoye, true);
    assert.equal((await reclamationsOuvertes(base.db, ['#15500'], e!.id as number))['#15500']!.t66Envoye, false, 'la ligne qui se relit elle-même ne compte pas');
    // Plus récent d'abord (F2 plus récent sur la même commande) ; un « resolue » reçu après lui le retire, le F1 reste.
    await ticket(repos.id, '#15500', 'F2', '100002', plus(3), x!.id as number);
    assert.equal((await reclamationsOuvertes(base.db, ['#15500']))['#15500']!.code, 'F2');
    assert.equal((await reclamationsOuvertes(base.db, ['#15500']))['#15500']!.t66Envoye, false, 'une T66 par réclamation : celle d\'avant le ticket ne compte pas');
    await base.sql`insert into mails_futurlog (ticket_futurlog, dossier_id, statut, recu_le, message_gmail) values ('100002', ${repos.id}, 'resolue', ${plus(4).toISOString()}::timestamptz, 'mf3')`;
    assert.equal((await reclamationsOuvertes(base.db, ['#15500']))['#15500']!.code, 'F1');
  });

  it('lot L4, D-C2 : reprise transmise par enregistrerEtRattacher à la lecture de la réponse : attente du n° levée sans passer à l\'équipe ; sans reprise, l\'équipe', async () => {
    const entree = (d: { fil: string }, message: string) => ({
      passageId: passage, filId: d.fil, messageGmail: message, versionRouteur: 'v-rep', sortie: exceptionHorsRouteur('x', 'x'), A: null, B: null, tokens: null, demandeurHache: null, numerosExtraits: [],
    });
    const lire = () => 'precision' as const;
    for (const [reprise, attendu] of [[true, ['initiale', 'aucune']], [false, ['equipe', 'equipe']]] as const) {
      const d = await dossier();
      await poserConversation(base.db, d.id, etatDe(apresEnvoi(CONVERSATION_INITIALE, 'T6', T0)), null);
      await enregistrerEtRattacher(base.db, entree(d, `rep${String(reprise)}`), 'AUTO', { maintenant: plus(1), eluFilId: null, reponse: { lire, langue: 'fr', le: plus(1), reprise } });
      const c = (await lireConversation(base.db, d.id))!.etat;
      assert.deepEqual([c.etape, c.attenteDe], attendu, String(reprise));
    }
  });
});

// Lot B (h12/auto-futurlog.md §5, D-F2 b, D-F10) sur base jetable locale (SAV_TEST_DATABASE_URL) : T48 parti lève les réclamations F1, F2 et F3 `cree`
// du dossier (`renvoi_expedie`), par le vrai module d'écriture (jobs/actions.ts depotReel : réservation avant l'appel, production dans la transaction
// de `envoye`). La conversation n'attend plus rien (close, aucune) quand plus aucun ticket du dossier n'attend Futurlog ; un ticket encore ouvert
// (F4, ou un ticket `ambigu`) garde la réclamation ; un T48 réservé puis annulé ne lève rien ; rejoué, rien deux fois. Données synthétiques.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { CONVERSATION_INITIALE, apresEnvoi } from '../core/conversation.ts';
import type { EtatConversation } from '../core/conversation.ts';
import { depotReel } from '../jobs/actions.ts';
import { lireConversation, poserConversation } from './conversations.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { requeteCloreInactifs } from './dossiers.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const JOUR = 86_400_000;
const ANCIEN = new Date(Date.now() - 40 * JOUR);
const etatDe = (r: ReturnType<typeof apresEnvoi>): EtatConversation => { if ('refus' in r) throw new Error(r.refus); return r.etat; };

describe('T48 parti : levée des réclamations du dossier (lot B) sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let passage = 0;
  before(async () => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate conversations, etapes_conversation, envois, tickets, mails_futurlog, decisions, dossiers_fils, dossiers, fils, passages restart identity cascade`;
    passage = (await base.sql`insert into passages (statut, mode) values ('reussi', 'envoi') returning id`)[0]!.id as number;
  });

  let n = 0;
  const FIL = 'b0b0b0b0b0b0b0b0';
  // Dossier inactif depuis quarante jours, conversation après le ticket F2 : réclamation ouverte, attente de Futurlog.
  async function dossier(): Promise<number> {
    await base.sql`insert into fils (id, etat) values (${FIL}, 'AUTO')`;
    const [d] = await base.sql`insert into dossiers (commande, etat, maj_le) values ('#29201', 'AUTO', ${ANCIEN.toISOString()}::timestamptz) returning id`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d!.id}, ${FIL})`;
    await poserConversation(base.db, d!.id as number, etatDe(apresEnvoi(CONVERSATION_INITIALE, 'F2', ANCIEN)), null);
    return d!.id as number;
  }
  async function decision(dossierId: number): Promise<number> {
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id)
      values (${passage}, ${FIL}, ${`m${++n}`}, 'v', 'modele_brow_x', 'modele_brow_x', '[]'::jsonb, 'x', 'x', false, ${dossierId}) returning id`;
    return x!.id as number;
  }
  async function ticket(dossierId: number, code: string, statut: string, commande: string): Promise<number> {
    const [t] = await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, statut, dossier_id, ticket_futurlog, cree_le)
      values (${passage}, ${await decision(dossierId)}, ${commande}, ${code}, ${statut}, ${dossierId}, ${String(310000 + ++n)}, ${ANCIEN.toISOString()}::timestamptz) returning id`;
    return t!.id as number;
  }
  async function envoiT48(dossierId: number): Promise<number> {
    const [e] = await base.sql`insert into envois (passage_id, decision_id, fil_id, message_gmail, code_message, modele, message_id, statut, dossier_id, au_plus_tot)
      values (${passage}, ${await decision(dossierId)}, ${FIL}, 'renvoi', 'T48', 'T48', ${`<T48.${++n}@exemple.test>`}, 'planifie', ${dossierId}, now()) returning id`;
    await base.sql`update envois set commande = '#29201' where id = ${e!.id}`; // commande du geste de renvoi (jobs/actions.ts ligneReponse : g.commande)
    return e!.id as number;
  }
  const depot = () => depotReel(base.db, passage, 'v');
  const SUITE = { evenement: 'renvoi_expedie:29299' };
  const tick = async (id: number) => ({ ...(await base.sql`select statut, detail from tickets where id = ${id}`)[0] });

  it('T48 envoyé : F2 et F3 `cree` de la commande du renvoi levés (renvoi_expedie) ; conversation close sans attente ; maj_le à l\'envoi ; rejoué : rien', async () => {
    const d = await dossier();
    const f2 = await ticket(d, 'F2', 'cree', '#29201');
    const f3 = await ticket(d, 'F3', 'cree', '#29201');
    const e = await envoiT48(d);
    assert.equal(await depot().marquerPrevu(e, 'e', undefined, SUITE), true);
    assert.deepEqual(await tick(f2), { statut: 'cree', detail: null }, 'réservé, pas encore parti : rien de levé');
    const avant = Date.now();
    await depot().issue(e, { statut: 'envoye', gmailMessageId: 'g48' });
    for (const t of [f2, f3]) assert.deepEqual(await tick(t), { statut: 'leve', detail: 'renvoi_expedie' });
    const c = await lireConversation(base.db, d);
    assert.deepEqual([c?.etat.reclamationDepuis, c?.etat.etape, c?.etat.attenteDe], [null, 'close', 'aucune']);
    assert.ok(new Date((await base.sql`select maj_le from dossiers where id = ${d}`)[0]!.maj_le as string).getTime() >= avant - 1000);
    assert.deepEqual([...await base.sql`select etape_apres, issue from etapes_conversation where dossier_id = ${d}`].map((l) => ({ ...l })), [{ etape_apres: 'close', issue: 'envoye' }]);
    // Inactif depuis quarante jours avant l'envoi : pas clos au passage qui suit, clos trente et un jours plus tard.
    await requeteCloreInactifs(base.db, new Date());
    assert.equal((await base.sql`select clos_le from dossiers where id = ${d}`)[0]!.clos_le, null);
    // Rejoué (réconciliation) : aucune nouvelle version de la conversation, un nouveau ticket `cree` n'est jamais levé par un T48 déjà parti.
    const f1 = await ticket(d, 'F1', 'cree', '#29201');
    await depot().issue(e, { statut: 'envoye', detail: 'reconcilie', gmailMessageId: 'g48' }, ['prevu', 'ambigu']);
    assert.equal((await lireConversation(base.db, d))!.version, c!.version);
    assert.deepEqual(await tick(f1), { statut: 'cree', detail: null });
  });

  it('F1 `cree` d\'une autre commande du dossier : jamais levé, garde la réclamation ; F2 de la commande du renvoi levé', async () => {
    const d = await dossier();
    const f2 = await ticket(d, 'F2', 'cree', '#29201');
    const autre = await ticket(d, 'F1', 'cree', '#29209');
    const e = await envoiT48(d);
    assert.equal(await depot().marquerPrevu(e, 'e', undefined, SUITE), true);
    await depot().issue(e, { statut: 'envoye', gmailMessageId: 'g48' });
    assert.deepEqual(await tick(f2), { statut: 'leve', detail: 'renvoi_expedie' });
    assert.deepEqual(await tick(autre), { statut: 'cree', detail: null });
    assert.notEqual((await lireConversation(base.db, d))?.etat.reclamationDepuis, null, 'la réclamation de #29209 attend encore Futurlog');
  });

  it('un ticket encore ouvert du dossier (F4 `cree`, F1 `ambigu`) garde la réclamation ; les F1 à F3 `cree` de la commande sont levés quand même', async () => {
    const d = await dossier();
    const f2 = await ticket(d, 'F2', 'cree', '#29201');
    const f4 = await ticket(d, 'F4', 'cree', '#29204');
    const amb = await ticket(d, 'F1', 'ambigu', '#29205');
    const e = await envoiT48(d);
    assert.equal(await depot().marquerPrevu(e, 'e', undefined, SUITE), true);
    await depot().issue(e, { statut: 'envoye', gmailMessageId: 'g48' });
    assert.deepEqual(await tick(f2), { statut: 'leve', detail: 'renvoi_expedie' });
    assert.deepEqual([(await tick(f4)).statut, (await tick(amb)).statut], ['cree', 'ambigu']);
    assert.notEqual((await lireConversation(base.db, d))?.etat.reclamationDepuis, null, 'F4 et le F1 ambigu attendent encore Futurlog');
  });

  it('T48 réservé puis en échec (non parti) : aucun ticket levé, réclamation gardée', async () => {
    const d = await dossier();
    const f2 = await ticket(d, 'F2', 'cree', '#29201');
    const e = await envoiT48(d);
    assert.equal(await depot().marquerPrevu(e, 'e', undefined, SUITE), true);
    await depot().issue(e, { statut: 'echec', detail: 'test' });
    assert.deepEqual(await tick(f2), { statut: 'cree', detail: null });
    assert.notEqual((await lireConversation(base.db, d))?.etat.reclamationDepuis, null);
  });
});

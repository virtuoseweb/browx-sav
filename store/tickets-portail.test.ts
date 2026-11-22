// Relevé du portail MyFuturLog en base (store/tickets-portail.ts, migration 0061) sur base jetable locale (SAV_TEST_DATABASE_URL, migrations
// appliquées) : upsert idempotent par n°, liste seule qui garde le détail, rattachement (n° connu, commande d'un seul dossier ouvert, ambigu, aucun),
// rattachement jamais effacé, alerte une fois par jour, signal « Futurlog a répondu » versé dans `mailDepuis` (store/db.ts reclamationsOuvertes),
// ligne de chronologie du dossier (store/vue-client.ts). Données synthétiques.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { ouvrir, reclamationsOuvertes } from './db.ts';
import type { Base } from './db.ts';
import { alerterPortail, detailsLus, rattachementDuTicket, requeteEcrireReleve } from './tickets-portail.ts';
import type { TicketReleve } from './tickets-portail.ts';
import { dossier as vueDossier, lecteurSql } from './vue-client.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const JOUR = 86_400_000;
const T0 = new Date('2026-11-16T09:00:00Z');
const plus = (j: number): Date => new Date(T0.getTime() + j * JOUR);
const E1 = 'a'.repeat(64);
const releve = (o: Partial<TicketReleve> = {}): TicketReleve => ({
  ticket: '106613', statut: 'attente_nous', statutBrut: 'pending', commande: '#15400', creeLe: T0, majLe: plus(1), messages: 2, ...o,
});

describe('relevé du portail MyFuturLog sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let passage = 0;
  let n = 0;
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate tickets_portail, tickets, mails_futurlog, envois, decisions, dossiers_fils, dossiers, fils, passages, alertes restart identity cascade`;
    const [p] = await base.sql`insert into passages (statut, mode) values ('reussi', 'envoi') returning id`;
    passage = p!.id as number;
  });
  async function dossier(o: { commande?: string; closLe?: Date } = {}): Promise<{ id: number; fil: string }> {
    const fil = (++n).toString(16).padStart(16, 'c');
    await base.sql`insert into fils (id, etat) values (${fil}, 'AUTO')`;
    const [d] = await base.sql`insert into dossiers (commande, etat, maj_le, clos_le, flux)
      values (${o.commande ?? null}, 'AUTO', now(), ${o.closLe?.toISOString() ?? null}::timestamptz, 'ou_est_mon_colis') returning id`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d!.id}, ${fil})`;
    return { id: d!.id as number, fil };
  }
  async function ticket(d: { id: number; fil: string }, commande: string, futurlog: string | null, creeLe = T0, code = 'F1'): Promise<number> {
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id)
      values (${passage}, ${d.fil}, ${`m${++n}`}, 'v', 'modele_brow_x', 'modele_brow_x', '[]'::jsonb, 'x', 'x', false, ${d.id}) returning id`;
    const [t] = await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, statut, dossier_id, ticket_futurlog, cree_le)
      values (${passage}, ${x!.id}, ${commande}, ${code}, 'cree', ${d.id}, ${futurlog}, ${creeLe.toISOString()}::timestamptz) returning id`;
    return t!.id as number;
  }
  const ligne = async (num = '106613') => (await base.sql`select statut, statut_brut, detail_maj_le, dernier_auteur, dernier_message_le, dernier_message_empreinte, dossier_id, ticket_id, messages from tickets_portail where ticket_futurlog = ${num}`)[0];
  const ecrire = async (t: TicketReleve, dernier?: Parameters<typeof requeteEcrireReleve>[2], r?: { dossierId: number | null; ticketId: number | null }) =>
    requeteEcrireReleve(base.db, t, dernier, r ?? await rattachementDuTicket(base.db, t, plus(2)), plus(2));

  it('upsert idempotent : deux relevés identiques, une ligne ; la liste seule garde le détail lu ; un détail neuf le remplace', async () => {
    await ecrire(releve(), { le: plus(1), auteur: 'futurlog', empreinte: E1 });
    await ecrire(releve(), { le: plus(1), auteur: 'futurlog', empreinte: E1 });
    assert.equal((await base.sql`select count(*)::int as n from tickets_portail`)[0]!.n, 1);
    // Ticket reporté (liste seule) : statut et date de liste à jour, détail et sa date gardés (le passage suivant le relit).
    await ecrire(releve({ statut: 'resolu', statutBrut: 'solved', majLe: plus(3), messages: 3 }));
    let l = await ligne();
    assert.deepEqual([l!.statut, l!.statut_brut, l!.messages, l!.dernier_auteur, l!.dernier_message_empreinte, new Date(l!.detail_maj_le as string).toISOString()],
      ['resolu', 'solved', 3, 'futurlog', E1, plus(1).toISOString()]);
    assert.equal((await detailsLus(base.db, ['106613', '999'])).get('106613')?.toISOString(), plus(1).toISOString());
    // Détail neuf sans message public : effacé, daté de l'UpdatedAt lu.
    await ecrire(releve({ majLe: plus(3) }), null);
    l = await ligne();
    assert.deepEqual([l!.dernier_auteur, l!.dernier_message_le, new Date(l!.detail_maj_le as string).toISOString()], [null, null, plus(3).toISOString()]);
  });

  it('rattachement : n° déjà connu (dossier et ticket le plus récent), sinon commande d\'un seul dossier ouvert ; ambigu, clos ou inconnu : aucun', async () => {
    const d1 = await dossier({ commande: '#15400' });
    await ticket(d1, '#15400', '106613');
    const recent = await ticket(d1, '#15400', '106613', plus(1), 'F2');
    assert.deepEqual(await rattachementDuTicket(base.db, releve(), plus(2)), { dossierId: d1.id, ticketId: recent });
    // Par la commande : un seul dossier non clos.
    const d2 = await dossier({ commande: '#15500' });
    assert.deepEqual(await rattachementDuTicket(base.db, releve({ ticket: '200', commande: '#15500' }), plus(2)), { dossierId: d2.id, ticketId: null });
    await dossier({ commande: '#15500' });
    assert.deepEqual(await rattachementDuTicket(base.db, releve({ ticket: '200', commande: '#15500' }), plus(2)), { dossierId: null, ticketId: null }, 'deux dossiers ouverts');
    await dossier({ commande: '#15600', closLe: plus(-3) });
    assert.deepEqual(await rattachementDuTicket(base.db, releve({ ticket: '300', commande: '#15600' }), plus(2)), { dossierId: null, ticketId: null }, 'dossier clos');
    assert.deepEqual(await rattachementDuTicket(base.db, releve({ ticket: '400', commande: null }), plus(2)), { dossierId: null, ticketId: null }, 'sans commande');
    // N° sur deux dossiers : ambigu, la commande ne départage pas.
    const d3 = await dossier({ commande: '#15700' });
    const d4 = await dossier({ commande: '#15701' });
    await ticket(d3, '#15700', '500');
    await ticket(d4, '#15701', '500');
    assert.deepEqual(await rattachementDuTicket(base.db, releve({ ticket: '500', commande: '#15700' }), plus(2)), { dossierId: null, ticketId: null });
  });

  it('un relevé sans rattachement n\'efface jamais celui déjà écrit ; le ticket non rattaché reste relevé', async () => {
    const d = await dossier({ commande: '#15400' });
    const t = await ticket(d, '#15400', '106613');
    await ecrire(releve());
    await ecrire(releve({ majLe: plus(3) }), undefined, { dossierId: null, ticketId: null });
    assert.deepEqual([(await ligne())!.dossier_id, (await ligne())!.ticket_id], [d.id, t]);
    await ecrire(releve({ ticket: '777', commande: null }));
    assert.deepEqual([(await ligne('777'))!.dossier_id, (await ligne('777'))!.statut], [null, 'attente_nous']);
  });

  it('alerte de panne : une seule par code sur 24 h, une autre pour un autre code ; détail = code seul', async () => {
    assert.equal(await alerterPortail(base.db, 'delai', plus(0)), true);
    assert.equal(await alerterPortail(base.db, 'delai', plus(0.5)), false);
    assert.equal(await alerterPortail(base.db, 'refus', plus(0.5)), true);
    const a = await base.sql`select type, detail from alertes order by id`;
    assert.deepEqual(a.map((x) => [x.type, x.detail]), [['portail_futurlog_en_echec', 'portail_futurlog delai'], ['portail_futurlog_en_echec', 'portail_futurlog refus']]);
  });

  it('« Futurlog a répondu » : dernier message de Futurlog après la création du ticket = mailDepuis vrai ; le nôtre, ou un plus ancien, non', async () => {
    const d = await dossier({ commande: '#15400' });
    await ticket(d, '#15400', '106613');
    const lu = async () => (await reclamationsOuvertes(base.db, ['#15400']))['#15400']?.mailDepuis;
    assert.equal(await lu(), false, 'aucun relevé');
    await ecrire(releve(), { le: plus(1), auteur: 'marchand', empreinte: E1 });
    assert.equal(await lu(), false, 'dernier message : nous');
    await ecrire(releve({ majLe: plus(2) }), { le: plus(-1), auteur: 'futurlog', empreinte: E1 });
    assert.equal(await lu(), false, 'réponse antérieure au ticket');
    await ecrire(releve({ majLe: plus(3) }), { le: plus(1), auteur: 'futurlog', empreinte: E1 });
    assert.equal(await lu(), true, 'Futurlog a répondu');
    // Autre n° de ticket : aucun effet sur cette réclamation.
    await base.sql`update tickets_portail set ticket_futurlog = '106614'`;
    assert.equal(await lu(), false);
  });

  it('chronologie du dossier : une ligne « ticket_portail » par ticket relevé et rattaché, sans aucun texte', async () => {
    const d = await dossier({ commande: '#15400' });
    await ticket(d, '#15400', '106613');
    await ecrire(releve(), { le: plus(1), auteur: 'futurlog', empreinte: E1 });
    await ecrire(releve({ ticket: '888', commande: null })); // non rattaché : dans aucune fiche
    const v = await vueDossier(lecteurSql(base.db), d.id);
    const p = v!.chronologie.filter((e) => e.genre === 'ticket_portail');
    assert.deepEqual(p.map((e) => ({ ...e })), [{
      genre: 'ticket_portail', le: plus(1), id: 106613, ticketFuturlog: '106613', statut: 'attente_nous', commande: '#15400',
      dernierMessageLe: plus(1), dernierAuteur: 'futurlog', releveLe: plus(2),
    }]);
  });
});

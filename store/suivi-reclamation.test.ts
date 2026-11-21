// Lot A2 (h12/auto-futurlog.md §5) : « Réclamation réglée » sur Postgres jetable (SAV_TEST_DATABASE_URL, locale ; ignoré sans elle). Le clic d'un
// membre de l'équipe lève le ticket `cree` (constat_equipe), journalise, pose maj_le ; la réclamation de la conversation reste tant qu'un autre ticket
// du dossier attend Futurlog (garde `reste`, défaut 9). Lignes du décor en SQL (fixtures fictives) ; la levée par la vraie fonction.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CONVERSATION_INITIALE, apresEnvoi } from '../core/conversation.ts';
import type { EtatConversation } from '../core/conversation.ts';
import { lireConversation, poserConversation } from './conversations.ts';
import { ouvrir } from './db.ts';
import { requeteCloreInactifs } from './dossiers.ts';
import { RefusReglage } from './reglages.ts';
import { reglerReclamation, suivreReclamationsLivrees } from './suivi-reclamation.ts';
import { requeteTicketsDes } from './vue-client.ts';

const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const locale = URL_BASE !== undefined && ['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname);
const EQUIPE = 'membre@exemple.test';
const etatDe = (r: ReturnType<typeof apresEnvoi>): EtatConversation => { if ('refus' in r) throw new Error(r.refus); return r.etat; };

describe('« Réclamation réglée » sur base jetable', { skip: locale ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: ReturnType<typeof ouvrir>;
  let passage = 0;
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate conversations, etapes_conversation, envois, tickets, mails_futurlog, decisions, dossiers_fils, dossiers, fils, passages, journal_reglages, parametres, observations_colis restart identity cascade`;
    passage = (await base.sql`insert into passages (statut, mode) values ('reussi', 'envoi') returning id`)[0]!.id as number;
  });

  const ancien = new Date(Date.now() - 40 * 86_400_000);
  async function dossier(): Promise<number> {
    await base.sql`insert into fils (id, etat) values ('a2a2a2a2a2a2a2a2', 'AUTO')`;
    const [d] = await base.sql`insert into dossiers (commande, etat, maj_le) values ('#29101', 'AUTO', ${ancien.toISOString()}::timestamptz) returning id`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d!.id}, 'a2a2a2a2a2a2a2a2')`;
    await poserConversation(base.db, d!.id as number, etatDe(apresEnvoi(CONVERSATION_INITIALE, 'F1', ancien)), null);
    return d!.id as number;
  }
  async function ticket(dossierId: number, code: string, statut: string, commande: string, n: string): Promise<number> {
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id)
      values (${passage}, 'a2a2a2a2a2a2a2a2', ${`m${n}`}, 'v', 'flux_1_C', 'flux_1_C', '["F1"]'::jsonb, 'colis_immobile', 'x', false, ${dossierId}) returning id`;
    const [t] = await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, statut, dossier_id, ticket_futurlog, cree_le)
      values (${passage}, ${x!.id}, ${commande}, ${code}, ${statut}, ${dossierId}, ${n}, ${ancien.toISOString()}::timestamptz) returning id`;
    return t!.id as number;
  }
  const ligne = async (id: number) => (await base.sql`select statut, detail from tickets where id = ${id}`)[0];

  it('ticket F1 `cree` : `leve` (constat_equipe), journal sans texte, maj_le posé au clic, réclamation levée, conversation close ; deuxième clic : plus_ouvert', async () => {
    const d = await dossier();
    const t = await ticket(d, 'F1', 'cree', '#29101', '300001');
    const avant = Date.now();
    assert.equal(await reglerReclamation(base.db, { auteur: EQUIPE, dossierId: d, ticketId: t, verifie: true }), 'leve');
    assert.deepEqual({ ...await ligne(t) }, { statut: 'leve', detail: 'constat_equipe' });
    assert.deepEqual([...await base.sql`select auteur, cle, avant, apres, motif from journal_reglages`].map((r) => ({ ...r })),
      [{ auteur: EQUIPE, cle: 'reclamation_reglee', avant: 'cree', apres: 'leve', motif: `ticket ${t}` }]);
    const [lu] = await base.sql`select maj_le from dossiers where id = ${d}`;
    assert.ok(new Date(lu!.maj_le as string).getTime() >= avant - 1000, 'maj_le part du clic');
    const c = await lireConversation(base.db, d);
    assert.deepEqual([c?.etat.reclamationDepuis, c?.etat.etape, c?.etat.attenteDe], [null, 'close', 'aucune']);
    // Inactif depuis plus de 30 jours avant le clic : la clôture part du clic, rien n'est clos au passage qui suit.
    await requeteCloreInactifs(base.db, new Date());
    assert.equal((await base.sql`select clos_le from dossiers where id = ${d}`)[0]!.clos_le, null);
    await requeteCloreInactifs(base.db, new Date(Date.now() + 31 * 86_400_000));
    assert.notEqual((await base.sql`select clos_le from dossiers where id = ${d}`)[0]!.clos_le, null);
    assert.equal(await reglerReclamation(base.db, { auteur: EQUIPE, dossierId: d, ticketId: t, verifie: true }), 'plus_ouvert');
    assert.equal((await base.sql`select count(*)::int as n from journal_reglages`)[0]!.n, 1);
  });

  it('un second ticket ouvert du dossier garde la réclamation (garde `reste`) ; sans la case : refus ; autre dossier, F4 ou `ambigu` : plus_ouvert', async () => {
    const d = await dossier();
    const t1 = await ticket(d, 'F1', 'cree', '#29101', '300011');
    const t2 = await ticket(d, 'F2', 'cree', '#29102', '300012');
    await assert.rejects(reglerReclamation(base.db, { auteur: EQUIPE, dossierId: d, ticketId: t1, verifie: false }), (e) => e instanceof RefusReglage && e.code === 'verification_requise');
    assert.equal((await ligne(t1))!.statut, 'cree');
    assert.equal(await reglerReclamation(base.db, { auteur: EQUIPE, dossierId: d, ticketId: t1, verifie: true }), 'leve');
    assert.notEqual((await lireConversation(base.db, d))?.etat.reclamationDepuis, null, 'F2 attend encore Futurlog');
    assert.equal((await ligne(t2))!.statut, 'cree');
    assert.equal(await reglerReclamation(base.db, { auteur: EQUIPE, dossierId: d + 1, ticketId: t2, verifie: true }), 'plus_ouvert');
    assert.equal(await reglerReclamation(base.db, { auteur: EQUIPE, dossierId: d, ticketId: t2, verifie: true }), 'leve');
    assert.equal((await lireConversation(base.db, d))?.etat.reclamationDepuis, null);
    const t4 = await ticket(d, 'F4', 'cree', '#29103', '300013');
    const ta = await ticket(d, 'F3', 'ambigu', '#29104', '300014');
    for (const id of [t4, ta]) assert.equal(await reglerReclamation(base.db, { auteur: EQUIPE, dossierId: d, ticketId: id, verifie: true }), 'plus_ouvert');
  });

  it('fiche du dossier : `mailsALire` compte les réponses de Futurlog du ticket reçues après sa création, hors accusés `recue`, hors autre dossier', async () => {
    const d = await dossier();
    const t = await ticket(d, 'F1', 'cree', '#29101', '300021');
    const autre = await dossier2();
    const mail = async (dossierId: number, n: string, statut: string, jours: number, g: string) => base.sql`insert into mails_futurlog (ticket_futurlog, dossier_id, statut, recu_le, message_gmail)
      values (${n}, ${dossierId}, ${statut}, ${new Date(ancien.getTime() + jours * 86_400_000).toISOString()}::timestamptz, ${g})`;
    await mail(d, '300021', 'autre', 2, 'g1');
    await mail(d, '300021', 'resolue', 3, 'g2');
    await mail(d, '300021', 'recue', 1, 'g3'); // accusé de réception : rien à lire
    await mail(d, '300021', 'autre', -1, 'g4'); // antérieur au ticket
    await mail(autre, '300021', 'autre', 2, 'g5'); // même n°, autre dossier
    await mail(d, '300099', 'autre', 2, 'g6'); // autre ticket
    const [l] = await requeteTicketsDes(base.db, [d]);
    assert.deepEqual([l!.id, l!.mailsALire], [t, 2]);
  });
  // Lot B : colis livré pendant une réclamation, par la vraie fonction du passage (store/suivi-reclamation.ts). Décor en SQL : ticket F1, T2 envoyée sur
  // sa décision, colis relu à 90 après le ticket ; la valeur illisible du réglage est posée en SQL (aucun écran ne l'écrit : c'est le cas à tester).
  async function livre(): Promise<{ d: number; t: number }> {
    const d = await dossier();
    const t = await ticket(d, 'F1', 'cree', '#29101', '300031');
    await base.sql`insert into envois (passage_id, decision_id, fil_id, message_gmail, code_message, modele, message_id, statut, dossier_id, au_plus_tot)
      select ${passage}, decision_id, 'a2a2a2a2a2a2a2a2', 'm300031', 'T2', 'T2', '<T2.300031@exemple.test>', 'envoye', ${d}, now() from tickets where id = ${t}`;
    const vu = new Date(ancien.getTime() + 5 * 86_400_000).toISOString();
    await base.sql`insert into observations_colis (commande, etat, colise, premiere_vue, derniere_vue, etat_depuis) values ('#29101', 90, true, ${vu}::timestamptz, ${vu}::timestamptz, ${vu}::timestamptz)`;
    return { d, t };
  }
  const CTX = { get passageId() { return passage; }, versionRouteur: 'v-b' };
  const exceptionsColis = async () => [...await base.sql`select fil_id, message_gmail, motif from decisions where motif = 'reclamation_colis_livre'`].map((x) => ({ ...x }));

  it('colis livré : réglage absent (equipe) ou illisible : une exception, jamais une levée, une seule au second appel ; lever : F1 levé (colis_livre)', async () => {
    const { t } = await livre();
    await base.sql`insert into parametres (cle, valeur) values ('suivi_reclamation_livre', 'peut_etre')`;
    assert.deepEqual(await suivreReclamationsLivrees(base.db, CTX), { leves: 0, exceptions: 1 });
    assert.deepEqual(await suivreReclamationsLivrees(base.db, CTX), { leves: 0, exceptions: 0 });
    assert.deepEqual(await exceptionsColis(), [{ fil_id: 'a2a2a2a2a2a2a2a2', message_gmail: `ticket:${t}:colis_livre`, motif: 'reclamation_colis_livre' }]);
    assert.equal((await ligne(t))!.statut, 'cree');
    // Une exception déjà écrite n'est jamais suivie d'une levée sur le même ticket, même si l'administration passe ensuite à `lever`.
    await base.sql`update parametres set valeur = 'lever' where cle = 'suivi_reclamation_livre'`;
    assert.deepEqual(await suivreReclamationsLivrees(base.db, CTX), { leves: 0, exceptions: 0 });
  });
  it('colis livré, lever : F1 levé (colis_livre), réclamation levée ; T2 en échec ou réponse « autre » de Futurlog postérieure : rien', async () => {
    const { d, t } = await livre();
    await base.sql`insert into parametres (cle, valeur) values ('suivi_reclamation_livre', 'lever')`;
    await base.sql`update envois set statut = 'echec'`;
    assert.deepEqual(await suivreReclamationsLivrees(base.db, CTX), { leves: 0, exceptions: 0 });
    await base.sql`update envois set statut = 'envoye'`;
    await base.sql`insert into mails_futurlog (ticket_futurlog, dossier_id, statut, recu_le, message_gmail) values ('300031', ${d}, 'autre', ${new Date(ancien.getTime() + 86_400_000).toISOString()}::timestamptz, 'gz')`;
    assert.deepEqual(await suivreReclamationsLivrees(base.db, CTX), { leves: 0, exceptions: 0 });
    await base.sql`update mails_futurlog set statut = 'recue'`;
    assert.deepEqual(await suivreReclamationsLivrees(base.db, CTX), { leves: 1, exceptions: 0 });
    assert.deepEqual({ ...await ligne(t) }, { statut: 'leve', detail: 'colis_livre' });
    assert.equal((await lireConversation(base.db, d))?.etat.reclamationDepuis, null);
    assert.deepEqual(await exceptionsColis(), []);
  });

  async function dossier2(): Promise<number> {
    const [d] = await base.sql`insert into dossiers (commande, etat, maj_le) values ('#29109', 'AUTO', ${ancien.toISOString()}::timestamptz) returning id`;
    return d!.id as number;
  }
});

// Lot A2 (h12/auto-futurlog.md §5) : « Réclamation réglée » sur Postgres jetable (SAV_TEST_DATABASE_URL, locale ; ignoré sans elle). Le clic d'un
// membre de l'équipe lève le ticket `cree` (constat_equipe), journalise, pose maj_le ; la réclamation de la conversation reste tant qu'un autre ticket
// du dossier attend Futurlog (garde `reste`, défaut 9). Lignes du décor en SQL (fixtures fictives) ; la levée par la vraie fonction.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CONVERSATION_INITIALE, apresEnvoi } from '../core/conversation.ts';
import type { EtatConversation } from '../core/conversation.ts';
import { lireConversation, poserConversation } from './conversations.ts';
import { ouvrir } from './db.ts';
import { closEnSql, estClos, requeteCloreInactifs, requeteDossiersDuFil } from './dossiers.ts';
import { rattacherMailFuturlog } from './enquetes.ts';
import { RefusReglage } from './reglages.ts';
import { CODES_REGLABLES, reglerReclamation, suivreReclamationsLivrees } from './suivi-reclamation.ts';
import { requeteTicketsDes } from './vue-client.ts';
import { eq } from 'drizzle-orm';
import { PREPARE_PAR_CONSTAT_LU } from '../core/gestes.ts';
import { preparerRenvoiReel } from './gestes.ts';
import { dossiers, tickets } from './schema.ts';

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

  it('V5-F7-NON-LEVE : un ticket F7 `cree` sans geste se lève par « Réclamation réglée » (constat_equipe), réclamation levée ; la liste des tickets réglables le dit', async () => {
    assert.ok((CODES_REGLABLES as readonly string[]).includes('F7'));
    const d = await dossier();
    const t = await ticket(d, 'F7', 'cree', '#29107', '300071');
    assert.equal(await reglerReclamation(base.db, { auteur: EQUIPE, dossierId: d, ticketId: t, verifie: true }), 'leve');
    assert.deepEqual({ ...await ligne(t) }, { statut: 'leve', detail: 'constat_equipe' });
    assert.equal((await lireConversation(base.db, d))?.etat.reclamationDepuis, null);
  });

  // F7-REGLABLE-GESTE-OUVERT (corrections de la vague 5) : un F7 dont le geste d'adresse réel (même dossier, même commande) n'est pas conclu attend ce geste :
  // « Réclamation réglée » est refusé (`geste_en_cours`), le F7 reste `cree`, la réclamation ouverte (le dossier ne se clôt pas à J+31), la page cache le bouton.
  // Geste conclu (`sans_objet`, repris) ou simulé : le clic lève, comme un F7 sans geste. Une autre commande ne bloque pas.
  it('F7-REGLABLE-GESTE-OUVERT : F7 dont le geste d\'adresse est en cours : refus `geste_en_cours`, F7 `cree`, réclamation ouverte, ticket lu `gesteEnCours` ; conclu : levé', async () => {
    const d = await dossier();
    const t = await ticket(d, 'F7', 'cree', '#29108', '300081');
    const [x] = await base.sql`select decision_id from tickets where id = ${t}`;
    const geste = async (commande: string) => (await base.sql`insert into gestes (dossier_id, decision_id, fil_id, message_gmail, commande, type, voie, simule, etat, etape, position, confirme_par, confirme_le, ticket_id)
      values (${d}, ${x!.decision_id}, 'a2a2a2a2a2a2a2a2', 'm0', ${commande}, 'adresse', 'ticket_f7', false, 'attente_futurlog', 'attente_constat_f7', 'confirme', ${EQUIPE}, now(), ${t}) returning id`)[0]!.id as number;
    // Témoins : geste simulé (ombre) de la même commande, puis (plus bas) geste réel d'une autre commande : aucun ne retient le clic.
    await base.sql`insert into gestes (dossier_id, decision_id, fil_id, message_gmail, commande, type, voie, simule, etat, position)
      values (${d}, ${x!.decision_id}, 'a2a2a2a2a2a2a2a2', 'm0', '#29108', 'adresse', 'ticket_f7', true, 'a_confirmer', 'ombre')`;
    assert.deepEqual((await requeteTicketsDes(base.db, [d])).map((r) => r.gesteEnCours), [false], 'témoins seuls : rien en cours');
    const g = await geste('#29108');
    assert.equal(await reglerReclamation(base.db, { auteur: EQUIPE, dossierId: d, ticketId: t, verifie: true }), 'geste_en_cours');
    assert.deepEqual({ ...await ligne(t) }, { statut: 'cree', detail: null });
    assert.notEqual((await lireConversation(base.db, d))?.etat.reclamationDepuis, null);
    assert.equal((await base.sql`select count(*)::int as n from journal_reglages`)[0]!.n, 0);
    assert.deepEqual((await requeteTicketsDes(base.db, [d])).map((r) => r.gesteEnCours), [true]);
    await base.sql`update gestes set commande = '#29109' where id = ${g}`;
    assert.deepEqual((await requeteTicketsDes(base.db, [d])).map((r) => r.gesteEnCours), [false], 'autre commande : rien en cours');
    await base.sql`update gestes set commande = '#29108' where id = ${g}`;
    for (const etat of ['confirme', 'ambigu']) {
      await base.sql`update gestes set etat = ${etat}, detail = ${etat === 'ambigu' ? 'ticket_f7_ambigu' : null} where id = ${g}`;
      assert.equal(await reglerReclamation(base.db, { auteur: EQUIPE, dossierId: d, ticketId: t, verifie: true }), 'geste_en_cours', etat);
    }
    await base.sql`update gestes set etat = 'sans_objet', etape = null, detail = 'repris', sans_objet_le = now() where id = ${g}`;
    assert.deepEqual((await requeteTicketsDes(base.db, [d])).map((r) => r.gesteEnCours), [false]);
    assert.equal(await reglerReclamation(base.db, { auteur: EQUIPE, dossierId: d, ticketId: t, verifie: true }), 'leve');
    assert.deepEqual({ ...await ligne(t) }, { statut: 'leve', detail: 'constat_equipe' });
  });

  // Corrections de la vague 6 (décision par délégation, à vérifier par Simon) : le F6 d'une annulation conclue sans levée (reprise avant la réponse de Futurlog,
  // échec de l'annulation dans Shopify) restait `cree` pour toujours : aucun clic, dossier jamais clos. F6 rejoint les tickets réglables, avec la même garde que F7 :
  // refusé tant que le geste d'annulation réel de la même commande est ouvert. Un geste d'un autre type ne retient pas : l'annulation ne retient pas un F7, l'adresse un F6.
  it('vague 6 : F6 réglable une fois l\'annulation conclue ; refus `geste_en_cours` tant qu\'elle est ouverte ; un geste d\'un autre type ne retient pas', async () => {
    assert.ok((CODES_REGLABLES as readonly string[]).includes('F6'));
    const d = await dossier();
    const f6 = await ticket(d, 'F6', 'cree', '#29111', '300101');
    const f7 = await ticket(d, 'F7', 'cree', '#29111', '300102');
    const [x] = await base.sql`select decision_id from tickets where id = ${f6}`;
    const [g] = await base.sql`insert into gestes (dossier_id, decision_id, fil_id, message_gmail, commande, type, voie, simule, etat, etape, position, confirme_par, confirme_le, ticket_id)
      values (${d}, ${x!.decision_id}, 'a2a2a2a2a2a2a2a2', 'm0', '#29111', 'annulation', 'ticket_f6', false, 'attente_futurlog', 'attente_constat_f6', 'confirme', ${EQUIPE}, now(), ${f6}) returning id`;
    assert.deepEqual((await requeteTicketsDes(base.db, [d])).map((r) => [r.codeAction, r.gesteEnCours]), [['F6', true], ['F7', false]]);
    assert.equal(await reglerReclamation(base.db, { auteur: EQUIPE, dossierId: d, ticketId: f6, verifie: true }), 'geste_en_cours');
    assert.deepEqual({ ...await ligne(f6) }, { statut: 'cree', detail: null });
    assert.equal(await reglerReclamation(base.db, { auteur: EQUIPE, dossierId: d, ticketId: f7, verifie: true }), 'leve', 'une annulation ouverte ne retient pas un F7');
    await base.sql`update gestes set type = 'adresse', voie = 'ticket_f7', etape = 'attente_constat_f7' where id = ${g!.id}`;
    assert.deepEqual((await requeteTicketsDes(base.db, [d])).map((r) => [r.codeAction, r.gesteEnCours]), [['F6', false], ['F7', true]], 'un geste d\'adresse ne retient pas un F6, il retient son F7');
    await base.sql`update gestes set type = 'annulation', voie = 'ticket_f6', etat = 'sans_objet', etape = null, detail = 'repris', sans_objet_le = now() where id = ${g!.id}`;
    assert.equal(await reglerReclamation(base.db, { auteur: EQUIPE, dossierId: d, ticketId: f6, verifie: true }), 'leve');
    assert.deepEqual({ ...await ligne(f6) }, { statut: 'leve', detail: 'constat_equipe' });
  });

  // F2-REGLABLE-RENVOI-EN-COURS (lot L-F2-RENVOI, vague 7 ; décision par délégation, à vérifier par Simon) : même garde pour le F2 et le renvoi RÉEL de la même commande et
  // du même dossier (a_confirmer, confirmé, en attente de Futurlog, ambigu). Renvoi conclu : la garde se lève. La levée du F2 par le renvoi expédié passe par T48 partie
  // (store/conversations.ts, `renvoi_expedie`, prouvée par store/conversations-levee.test.ts) ; leveeDuGesteConclu ne lève rien pour un renvoi (core/gestes.test.ts). Ici `fait` est
  // posé en SQL, sans T48 : seul le clic est éprouvé.
  it('F2-REGLABLE-RENVOI-EN-COURS : F2 dont le renvoi est ouvert : refus `geste_en_cours`, F2 `cree`, ticket lu `gesteEnCours` ; renvoi conclu (sans T48) : le clic lève ; témoins hors garde', async () => {
    assert.ok((CODES_REGLABLES as readonly string[]).includes('F2'));
    const d = await dossier();
    const t = await ticket(d, 'F2', 'cree', '#29120', '300111');
    const [x] = await base.sql`select decision_id from tickets where id = ${t}`;
    const renvoi = async (commande: string, simule: boolean) => (await base.sql`insert into gestes (dossier_id, decision_id, fil_id, message_gmail, commande, type, voie, simule, etat, etape, position, confirme_par, confirme_le,
      lignes, prepare_par, prepare_le)
      values (${d}, ${x!.decision_id}, 'a2a2a2a2a2a2a2a2', 'm0', ${commande}, 'renvoi', 'ordercreate', ${simule}, ${simule ? 'a_confirmer' : 'confirme'}, ${simule ? null : 'ordercreate'},
      ${simule ? 'ombre' : 'confirme'}, ${simule ? null : EQUIPE}, ${simule ? null : new Date().toISOString()}::timestamptz, '[{"sku":"SKU1","quantite":1}]'::jsonb,
      ${simule ? null : EQUIPE}, ${simule ? null : new Date().toISOString()}::timestamptz) returning id`)[0]!.id as number;
    // Un état à la fois, avec les traces que le CHECK gestes_traces exige.
    const poser = (id: number, etat: string) => base.sql`update gestes set etat = ${etat},
      etape = ${etat === 'attente_futurlog' ? 'attente_expedition_renvoi' : etat === 'confirme' || etat === 'a_confirmer' || etat === 'ambigu' ? 'ordercreate' : null},
      detail = ${etat === 'ambigu' ? 'ordercreate_ambigu' : null},
      confirme_par = ${etat === 'a_confirmer' ? null : EQUIPE}, confirme_le = ${etat === 'a_confirmer' ? null : new Date().toISOString()}::timestamptz,
      ticket_id = ${etat === 'attente_futurlog' ? t : null}, fait_le = ${etat === 'fait' ? new Date().toISOString() : null}::timestamptz where id = ${id}`;
    const lu = async () => (await requeteTicketsDes(base.db, [d])).map((r) => r.gesteEnCours);
    // Témoins : renvoi simulé (ombre) de la même commande, puis renvoi réel d'une autre commande : aucun ne retient le clic.
    await renvoi('#29120', true);
    assert.deepEqual(await lu(), [false], 'renvoi simulé seul : rien en cours');
    const g = await renvoi('#29121', false);
    assert.deepEqual(await lu(), [false], 'renvoi réel d\'une autre commande : rien en cours');
    await base.sql`update gestes set commande = '#29120' where id = ${g}`;
    assert.deepEqual(await lu(), [true]);
    // Chaque état ouvert refuse, rien n'est écrit (ticket `cree`, réclamation ouverte, journal vide).
    for (const etat of ['confirme', 'a_confirmer', 'attente_futurlog', 'ambigu']) {
      await poser(g, etat);
      assert.deepEqual(await lu(), [true], etat);
      assert.equal(await reglerReclamation(base.db, { auteur: EQUIPE, dossierId: d, ticketId: t, verifie: true }), 'geste_en_cours', etat);
      assert.deepEqual({ ...await ligne(t) }, { statut: 'cree', detail: null }, etat);
    }
    assert.notEqual((await lireConversation(base.db, d))?.etat.reclamationDepuis, null);
    assert.equal((await base.sql`select count(*)::int as n from journal_reglages`)[0]!.n, 0);
    // Un geste d'un autre type (annulation) ne retient pas un F2 (témoin de la clause de type).
    await base.sql`update gestes set type = 'annulation', voie = 'ticket_f6', etat = 'confirme', etape = 'annulation_shopify_main', lignes = null, prepare_par = null, prepare_le = null where id = ${g}`;
    assert.deepEqual(await lu(), [false], 'une annulation ouverte ne retient pas un F2');
    await base.sql`update gestes set type = 'renvoi', voie = 'ordercreate', lignes = '[{"sku":"SKU1","quantite":1}]'::jsonb, prepare_par = ${EQUIPE}, prepare_le = now() where id = ${g}`;
    await poser(g, 'attente_futurlog');
    assert.deepEqual(await lu(), [true]);
    // Renvoi conclu : plus rien en cours, le clic lève.
    await poser(g, 'fait');
    assert.deepEqual(await lu(), [false]);
    assert.deepEqual({ ...await ligne(t) }, { statut: 'cree', detail: null }, 'précondition du décor : F2 encore `cree` avant le clic');
    assert.equal(await reglerReclamation(base.db, { auteur: EQUIPE, dossierId: d, ticketId: t, verifie: true }), 'leve');
    assert.deepEqual({ ...await ligne(t) }, { statut: 'leve', detail: 'constat_equipe' });
  });

  // Revue adverse de la vague 7 : la clause « même dossier » de la garde a son témoin. Un renvoi réel ouvert de la même commande dans un AUTRE dossier ne retient pas le F2.
  it('F2-REGLABLE-RENVOI-EN-COURS : un renvoi réel ouvert de la même commande dans un autre dossier ne retient pas le F2 (`gesteEnCours` faux, le clic lève)', async () => {
    const d = await dossier();
    const t = await ticket(d, 'F2', 'cree', '#29122', '300121');
    const [x] = await base.sql`select decision_id from tickets where id = ${t}`;
    const [autre] = await base.sql`insert into dossiers (commande, etat, maj_le) values ('#29122', 'AUTO', now()) returning id`;
    await base.sql`insert into gestes (dossier_id, decision_id, fil_id, message_gmail, commande, type, voie, simule, etat, etape, position, confirme_par, confirme_le, lignes, prepare_par, prepare_le)
      values (${autre!.id}, ${x!.decision_id}, 'a2a2a2a2a2a2a2a2', 'm0', '#29122', 'renvoi', 'ordercreate', false, 'confirme', 'ordercreate', 'confirme', ${EQUIPE}, now(),
      '[{"sku":"SKU1","quantite":1}]'::jsonb, ${EQUIPE}, now())`;
    assert.deepEqual((await requeteTicketsDes(base.db, [d])).map((r) => r.gesteEnCours), [false], 'renvoi d\'un autre dossier : rien en cours');
    assert.equal(await reglerReclamation(base.db, { auteur: EQUIPE, dossierId: d, ticketId: t, verifie: true }), 'leve');
  });

  // Revue adverse de la vague 7 (course) : le constat lu (store/constats-lus.ts appliquerUn) verrouille le ticket F2 puis prépare le renvoi réel dans la même transaction.
  // Un clic « Réclamation réglée » parti pendant ce verrou attend, puis doit voir le renvoi validé entre-temps : la garde se relit APRÈS le verrou, dans une
  // instruction à part (sous READ COMMITTED, un sous-select de l'instruction qui attend garde l'instantané d'avant l'attente). Deux connexions (pool à 1 chacune).
  it('F2-REGLABLE-RENVOI-EN-COURS : clic pendant le verrou du constat lu qui prépare le renvoi : refus `geste_en_cours`, F2 `cree`, réclamation ouverte, jamais clos à J+31', async () => {
    const d = await dossier();
    await base.sql`insert into parametres (cle, valeur) values ('geste_renvoi', 'confirme')`;
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, numero_retenu, demandeur_hache)
      values (${passage}, 'a2a2a2a2a2a2a2a2', 'm300131', 'v', 'flux_1_C', 'flux_1_C', '["F2"]'::jsonb, 'colis_immobile', 'x', false, ${d}, '#29131', 'h0') returning id`;
    const [tk] = await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, statut, dossier_id, ticket_futurlog, cree_le)
      values (${passage}, ${x!.id}, '#29131', 'F2', 'cree', ${d}, '300131', ${ancien.toISOString()}::timestamptz) returning id`;
    const t = tk!.id as number;
    const autre = ouvrir(URL_BASE!);
    const sonde = ouvrir(URL_BASE!); // troisième connexion : `autre` tient sa seule poignée dans la transaction
    try {
      let libere!: () => void; const verrou = new Promise<void>((ok) => { libere = ok; });
      let pret!: () => void; const tenu = new Promise<void>((ok) => { pret = ok; });
      let prep: unknown;
      const ecrivain = autre.db.transaction(async (tx) => {
        await tx.select({ id: tickets.id }).from(tickets).where(eq(tickets.id, t)).for('update', { of: tickets });
        prep = await preparerRenvoiReel(tx, { dossierId: d, auteur: PREPARE_PAR_CONSTAT_LU, constat: 'futurlog_reconnait_erreur', lignes: [{ sku: 'SKU1', quantite: 1 }] }, new Date());
        pret(); await verrou;
      });
      await tenu;
      const clic = reglerReclamation(base.db, { auteur: EQUIPE, dossierId: d, ticketId: t, verifie: true });
      // Le clic attend le verrou du ticket (session en attente de verrou), jamais un délai fixe.
      let attend = false;
      for (let i = 0; i < 200 && !attend; i++) {
        attend = (await sonde.sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`)[0]!.n > 0;
        if (!attend) await new Promise((ok) => setTimeout(ok, 25));
      }
      assert.ok(attend, 'le clic n\'a pas attendu le verrou du ticket');
      libere(); await ecrivain;
      assert.equal((prep as { ok: boolean }).ok, true, JSON.stringify(prep));
      assert.equal(await clic, 'geste_en_cours');
    } finally { await autre.fermer(); await sonde.fermer(); }
    assert.deepEqual({ ...await ligne(t) }, { statut: 'cree', detail: null });
    assert.notEqual((await lireConversation(base.db, d))?.etat.reclamationDepuis, null);
    assert.equal((await base.sql`select count(*)::int as n from journal_reglages`)[0]!.n, 0);
    await requeteCloreInactifs(base.db, new Date(Date.now() + 31 * 86_400_000));
    assert.equal((await base.sql`select clos_le from dossiers where id = ${d}`)[0]!.clos_le, null);
  });

  // CLOTURE-GESTE-OUVERT (revue adverse de la vague 7, décision par délégation, à vérifier par Simon) : un « resolue » de Futurlog (commentaire, vrai rattacherMailFuturlog)
  // lève la réclamation d'un F2 ; le renvoi réel encore ouvert retient la clôture par l'inactivité (requeteCloreInactifs, closEnSql, estClos par la vraie lecture).
  // Témoins : renvoi simulé, puis renvoi conclu : clos.
  it('CLOTURE-GESTE-OUVERT : réclamation levée par un « resolue », renvoi réel ouvert : jamais clos à l\'inactivité ; renvoi simulé ou conclu : clos', async () => {
    for (const cas of ['reel', 'simule', 'conclu'] as const) {
      await base.sql`truncate gestes, conversations, etapes_conversation, envois, tickets, mails_futurlog, decisions, dossiers_fils, dossiers, fils, journal_reglages restart identity cascade`;
      const d = await dossier();
      const t = await ticket(d, 'F2', 'cree', '#29150', '300150');
      const [x] = await base.sql`select decision_id from tickets where id = ${t}`;
      const simule = cas === 'simule';
      await base.sql`insert into gestes (dossier_id, decision_id, fil_id, message_gmail, commande, type, voie, simule, etat, etape, position, confirme_par, confirme_le, lignes, prepare_par, prepare_le, fait_le)
        values (${d}, ${x!.decision_id}, 'a2a2a2a2a2a2a2a2', 'm0', '#29150', 'renvoi', 'ordercreate', ${simule}, ${cas === 'conclu' ? 'fait' : simule ? 'a_confirmer' : 'confirme'},
        ${cas === 'reel' ? 'ordercreate' : null}, ${simule ? 'ombre' : 'confirme'}, ${simule ? null : EQUIPE}, ${simule ? null : new Date().toISOString()}::timestamptz,
        '[{"sku":"SKU1","quantite":1}]'::jsonb, ${simule ? null : EQUIPE}, ${simule ? null : new Date().toISOString()}::timestamptz, ${cas === 'conclu' ? new Date().toISOString() : null}::timestamptz)`;
      assert.equal(await rattacherMailFuturlog(base.db, { ticket: '300150', statut: 'resolue', section: 'commentaire', messageGmail: `gm-${cas}`, recuLe: ancien.getTime() + 86_400_000 },
        { passageId: passage, versionRouteur: 'v' }), 'rattache_equipe', cas);
      assert.equal((await lireConversation(base.db, d))?.etat.reclamationDepuis, null, `${cas} : réclamation levée par le « resolue »`);
      const maintenant = new Date();
      const [lu] = await requeteDossiersDuFil(base.db, 'a2a2a2a2a2a2a2a2');
      const [vu] = await base.db.select({ clos: closEnSql(maintenant) }).from(dossiers).where(eq(dossiers.id, d));
      await requeteCloreInactifs(base.db, maintenant);
      const clos = (await base.sql`select clos_le from dossiers where id = ${d}`)[0]!.clos_le !== null;
      const attendu = cas !== 'reel';
      assert.deepEqual([clos, vu!.clos, estClos(lu!, maintenant)], [attendu, attendu, attendu], cas);
    }
  });

  it('F7-REGLABLE-GESTE-OUVERT : un F1 n\'est jamais lu `gesteEnCours`, même avec un geste d\'adresse ouvert sur sa commande', async () => {
    const d = await dossier();
    const t = await ticket(d, 'F1', 'cree', '#29110', '300091');
    const [x] = await base.sql`select decision_id from tickets where id = ${t}`;
    await base.sql`insert into gestes (dossier_id, decision_id, fil_id, message_gmail, commande, type, voie, simule, etat, etape, position, confirme_par, confirme_le, ticket_id)
      values (${d}, ${x!.decision_id}, 'a2a2a2a2a2a2a2a2', 'm0', '#29110', 'adresse', 'ticket_f7', false, 'attente_futurlog', 'attente_constat_f7', 'confirme', ${EQUIPE}, now(), ${t})`;
    assert.deepEqual((await requeteTicketsDes(base.db, [d])).map((r) => r.gesteEnCours), [false]);
    assert.equal(await reglerReclamation(base.db, { auteur: EQUIPE, dossierId: d, ticketId: t, verifie: true }), 'leve');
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
  // V3A-MAILS-A-LIRE-CONSOMMES (lot L1, décision par délégation) : un mail dont le constat est fait par le service (décision `aucune_action` de clé
  // `ticket:<id>:mail:<id du mail>`, store/constats-lus.ts) n'est plus « à lire ». Une exception sur le mail (le constat n'a pas pu être fait), la décision d'un
  // autre ticket ou d'un autre mail le laissent à lire.
  async function mailEtDecision(dossierId: number, n: string, statut: string, g: string, decision: ((mailId: number) => { cle: string; route: string }) | null): Promise<number> {
    const [m] = await base.sql`insert into mails_futurlog (ticket_futurlog, dossier_id, statut, recu_le, message_gmail)
      values (${n}, ${dossierId}, ${statut}, ${new Date(ancien.getTime() + 2 * 86_400_000).toISOString()}::timestamptz, ${g}) returning id`;
    if (decision !== null) {
      const { cle, route } = decision(m!.id as number);
      await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id)
        values (${passage}, 'a2a2a2a2a2a2a2a2', ${cle}, 'v', ${route}, ${route}, '[]'::jsonb, 'constat_lu_adresse_constatee', 'x', false, ${dossierId})`;
    }
    return m!.id as number;
  }
  it('V3A-MAILS-A-LIRE-CONSOMMES : fiche du dossier, `mailsALire` ne compte pas un mail dont le constat est fait par le service (exception, autre ticket, autre mail : compté)', async () => {
    const d = await dossier();
    const t = await ticket(d, 'F7', 'cree', '#29101', '300041');
    await mailEtDecision(d, '300041', 'adresse_modifiee', 'v1', (id) => ({ cle: `ticket:${t}:mail:${id}`, route: 'aucune_action' })); // constat fait : consommé
    await mailEtDecision(d, '300041', 'adresse_modifiee', 'v2', (id) => ({ cle: `ticket:${t}:mail:${id}`, route: 'exception' })); // constat impossible : à lire
    await mailEtDecision(d, '300041', 'adresse_modifiee', 'v3', (id) => ({ cle: `ticket:${t + 100}:mail:${id}`, route: 'aucune_action' })); // décision d'un autre ticket : à lire
    await mailEtDecision(d, '300041', 'adresse_modifiee', 'v4', (id) => ({ cle: `ticket:${t}:mail:${id + 100}`, route: 'aucune_action' })); // décision d'un autre mail : à lire
    await mailEtDecision(d, '300041', 'adresse_modifiee', 'v5', null); // pas encore lu par le service : à lire
    await mailEtDecision(d, '300041', 'erreur_reconnue', 'v6', (id) => ({ cle: `ticket:${t}:mail:${id}`, route: 'aucune_action' })); // second constat fait : consommé
    const [l] = await requeteTicketsDes(base.db, [d]);
    assert.deepEqual([l!.id, l!.mailsALire, l!.mailsTraites], [t, 4, 2]);
  });
  // Corrections de la vague 6 (revue adverse de L1) : la levée par colis livré ne lit que des F1, et un F1 ne reçoit jamais de décision `aucune_action` par le
  // vrai constat lu (store/constats-lus.test.ts) : la clause « mail consommé » ajoutée par L1 était sans effet atteignable, elle est retirée. Ici : un mail à lire,
  // même rattaché avec son exception `mail_futurlog_a_lire` (ce qu'écrit le vrai rattachement), retient toujours la levée.
  it('colis livré : une réponse de Futurlog à lire retient la levée, avec ou sans son exception `mail_futurlog_a_lire` ; témoin sans mail : levé', async () => {
    const d = await dossier();
    const t = await ticket(d, 'F1', 'cree', '#29101', '300051');
    await base.sql`insert into envois (passage_id, decision_id, fil_id, message_gmail, code_message, modele, message_id, statut, dossier_id, au_plus_tot)
      select ${passage}, decision_id, 'a2a2a2a2a2a2a2a2', 'm300051', 'T2', 'T2', '<T2.300051@exemple.test>', 'envoye', ${d}, now() from tickets where id = ${t}`;
    const vu = new Date(ancien.getTime() + 5 * 86_400_000).toISOString();
    await base.sql`insert into observations_colis (commande, etat, colise, premiere_vue, derniere_vue, etat_depuis) values ('#29101', 90, true, ${vu}::timestamptz, ${vu}::timestamptz, ${vu}::timestamptz)`;
    await base.sql`insert into parametres (cle, valeur) values ('suivi_reclamation_livre', 'lever')`;
    const m = await mailEtDecision(d, '300051', 'adresse_modifiee', 'w1', (id) => ({ cle: `ticket:${t}:mail:${id}`, route: 'exception' }));
    assert.deepEqual(await suivreReclamationsLivrees(base.db, CTX), { leves: 0, exceptions: 0 }, 'mail à lire, exception écrite : rien');
    await base.sql`delete from decisions where message_gmail = ${`ticket:${t}:mail:${m}`}`;
    assert.deepEqual(await suivreReclamationsLivrees(base.db, CTX), { leves: 0, exceptions: 0 }, 'mail à lire, pas encore lu : rien');
    await base.sql`delete from mails_futurlog where id = ${m}`;
    assert.deepEqual(await suivreReclamationsLivrees(base.db, CTX), { leves: 1, exceptions: 0 }, 'aucun mail : levé');
    assert.deepEqual({ ...await ligne(t) }, { statut: 'leve', detail: 'colis_livre' });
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

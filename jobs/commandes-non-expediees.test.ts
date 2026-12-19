// Commandes payées non expédiées (COMMANDES-NON-EXPEDIEES-1219) : le relevé du passage par doublures (interrupteur lu avant tout appel, lecture incomplète ou
// en échec = rien d'écrit, commande expédiée entre deux relevés), puis, sur base jetable locale (SAV_TEST_DATABASE_URL), la chaîne réelle : relevé → liste
// affichée → ticket demandé (aucun second ticket) → envoi par le passage des messages de l'équipe avec un faux outil Futurlog. Aucune écriture externe.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { ErreurFuturlog } from '../connectors/futurlog.ts';
import type { LectureNonExpediees } from '../connectors/shopify-non-expediees.ts';
import type { FaitsNonExpediee, LigneNonExpediee } from '../core/commandes-non-expediees.ts';
import { faitsDesCommandes, garderNonExpediees, nonExpedieesAffichees } from '../store/commandes-non-expediees.ts';
import { ouvrir } from '../store/db.ts';
import type { Base } from '../store/db.ts';
import { demanderTicketCommande } from '../store/tickets-commandes.ts';
import { demanderTicketManuel } from '../store/tickets-manuels.ts';
import { releverNonExpediees } from './commandes-non-expediees.ts';
import type { DepotNonExpediees, LecteursNonExpediees } from './commandes-non-expediees.ts';
import { lecteursReels, releverRetoursEtStocks } from './retours-stocks.ts';
import { envoyerTicketsManuels } from './tickets-manuels.ts';
import type { OutilsTicketsManuels } from './tickets-manuels.ts';

const MAINTENANT = new Date('2026-12-31T10:00:00Z');
const cmd = (n: number, o: Record<string, unknown> = {}) => ({ numero: `#${15400 + n}`, creeeLe: new Date('2026-12-07T09:00:00Z'), annuleeLe: null, statutPaiement: 'PAID', statutExpedition: 'UNFULFILLED', ...o });
const lecture = (commandes: ReturnType<typeof cmd>[], complet = true): LectureNonExpediees => ({ commandes, complet, pages: 1, coutDemande: 102 });
const faitsVides: FaitsNonExpediee = { futurlog: null, enErreurChezFuturlog: false, ticketOuvert: false, adresseEnAttente: false };

function doublures(o: { actif?: boolean | Error; jours?: number; lecture?: () => Promise<LectureNonExpediees>; erreurs?: () => Promise<ReadonlySet<string> | null>; faits?: Map<string, FaitsNonExpediee>; ecriture?: boolean } = {}) {
  const appels = { actives: 0, lireCommandes: 0, lireErreurs: 0, garder: [] as LigneNonExpediee[][] };
  const depot: DepotNonExpediees = {
    async actives() { appels.actives++; if (o.actif instanceof Error) throw o.actif; return o.actif ?? true; },
    async jours() { return o.jours ?? 2; },
    async faits(numeros) { return new Map(numeros.map((n) => [n, o.faits?.get(n) ?? faitsVides])); },
    async garder(lignes) { appels.garder.push([...lignes]); return o.ecriture ?? true; },
  };
  const lecteurs: LecteursNonExpediees = {
    async lireCommandes() { appels.lireCommandes++; return (o.lecture ?? (async () => lecture([cmd(1), cmd(2)])))(); },
    async lireErreurs() { appels.lireErreurs++; return (o.erreurs ?? (async () => new Set<string>()))(); },
  };
  return { depot, lecteurs, appels };
}
const sansJournal = () => {};

describe('relevé des commandes non expédiées (doublures)', () => {
  it('interrupteur coupé (défaut) : aucun appel Shopify ni Futurlog, rien d\'écrit', async () => {
    const d = doublures({ actif: false });
    assert.deepEqual(await releverNonExpediees(d.depot, d.lecteurs, MAINTENANT, sansJournal), { non_expediees_coupees: 1 });
    assert.deepEqual([d.appels.lireCommandes, d.appels.lireErreurs, d.appels.garder.length], [0, 0, 0]);
  });
  it('réglage illisible : un compte d\'échec, jamais une levée, aucun appel', async () => {
    const d = doublures({ actif: new Error('valeur inconnue') });
    assert.deepEqual(await releverNonExpediees(d.depot, d.lecteurs, MAINTENANT, sansJournal), { non_expediees_echec_interne: 1 });
    assert.equal(d.appels.lireCommandes, 0);
  });
  it('ouvert : une lecture Shopify, une lecture des erreurs Futurlog, la liste des commandes en retard écrite (plus ancienne d\'abord)', async () => {
    const d = doublures({ lecture: async () => lecture([cmd(2, { creeeLe: new Date('2026-12-10T09:00:00Z') }), cmd(1), cmd(3, { creeeLe: new Date('2026-12-30T09:00:00Z') })]) });
    const c = await releverNonExpediees(d.depot, d.lecteurs, MAINTENANT, sansJournal);
    assert.deepEqual(c, { non_expediees_lues: 3, non_expediees_en_retard: 2 });
    assert.deepEqual([d.appels.lireCommandes, d.appels.lireErreurs], [1, 1]);
    assert.deepEqual(d.appels.garder[0]!.map((l) => l.commande), ['#15401', '#15402']);
  });
  it('commande expédiée entre deux relevés : elle sort de la liste du relevé suivant (le relevé remplace le précédent)', async () => {
    let expediee = false;
    const d = doublures({ lecture: async () => lecture(expediee ? [cmd(2)] : [cmd(1), cmd(2)]) });
    await releverNonExpediees(d.depot, d.lecteurs, MAINTENANT, sansJournal);
    expediee = true;
    await releverNonExpediees(d.depot, d.lecteurs, MAINTENANT, sansJournal);
    assert.deepEqual(d.appels.garder.map((l) => l.map((x) => x.commande)), [['#15401', '#15402'], ['#15402']]);
  });
  it('exclusions comptées par raison : ticket déjà ouvert, commande en erreur chez Futurlog', async () => {
    const d = doublures({ faits: new Map([['#15401', { ...faitsVides, ticketOuvert: true }]]), erreurs: async () => new Set(['#15402']) });
    // le faux dépôt ne lit pas GetOrderErrors : la règle reçoit enErreurChezFuturlog par le dépôt réel (testé sur base) ; ici le ticket seul
    const c = await releverNonExpediees(d.depot, d.lecteurs, MAINTENANT, sansJournal);
    assert.deepEqual(c, { non_expediees_lues: 2, non_expediees_en_retard: 1, non_expediees_exclues_ticket_ouvert: 1 });
  });
  it('lecture incomplète : rien d\'écrit, la liste précédente reste ; erreurs Futurlog illisibles : comptées, la liste est écrite quand même', async () => {
    const i = doublures({ lecture: async () => lecture([cmd(1)], false) });
    assert.deepEqual(await releverNonExpediees(i.depot, i.lecteurs, MAINTENANT, sansJournal), { non_expediees_incompletes: 1 });
    assert.equal(i.appels.garder.length, 0);
    const e = doublures({ erreurs: async () => null });
    assert.deepEqual(await releverNonExpediees(e.depot, e.lecteurs, MAINTENANT, sansJournal), { non_expediees_erreurs_illisibles: 1, non_expediees_lues: 2, non_expediees_en_retard: 2 });
    const r = doublures({ erreurs: async () => { throw new ErreurFuturlog(403, 'refus', 'E_UNKNOWN_USER_OR_KEY'); } });
    assert.equal((await releverNonExpediees(r.depot, r.lecteurs, MAINTENANT, sansJournal)).non_expediees_erreurs_illisibles, 1);
  });
  it('panne de Shopify (code du connecteur) ou d\'écriture : un compte d\'échec, jamais une levée, rien d\'écrit en cas de panne de lecture', async () => {
    const s = doublures({ lecture: async () => { throw new ErreurFuturlog(500, 'x', 'http_500'); } });
    assert.deepEqual(await releverNonExpediees(s.depot, s.lecteurs, MAINTENANT, sansJournal), { non_expediees_echec_http_500: 1 });
    assert.equal(s.appels.garder.length, 0);
    const w = doublures({ ecriture: false });
    assert.deepEqual(await releverNonExpediees(w.depot, w.lecteurs, MAINTENANT, sansJournal), { non_expediees_echec_base: 1 });
  });
  it('journal : comptes seulement, jamais un numéro de commande', async () => {
    const lignes: string[] = [];
    const d = doublures();
    await releverNonExpediees(d.depot, d.lecteurs, MAINTENANT, (l) => lignes.push(l));
    assert.ok(lignes.length > 0);
    assert.doesNotMatch(lignes.join('\n'), /#\d{5}/);
  });
});

describe('branchement dans le relevé logistique du passage', () => {
  const retoursStocks = { async garderRetours() { return 0; }, async remplacerStocks() { return true; } };
  const lecteursRS = { async lireRetours() { return []; }, async lireStocks() { return []; } };
  it('le relevé du passage appelle le relevé des commandes non expédiées et fusionne ses comptes ; une panne du sien ne touche pas les retours ni les stocks', async () => {
    const d = doublures();
    const c = await releverRetoursEtStocks({ ...retoursStocks, nonExpediees: d.depot }, { ...lecteursRS, nonExpediees: d.lecteurs }, MAINTENANT, sansJournal);
    assert.equal(c.non_expediees_lues, 2);
    assert.equal(c.retours_futurlog_lus, 0);
    assert.equal(d.appels.lireCommandes, 1);
    const p = doublures({ lecture: async () => { throw new Error('boum'); } });
    const e = await releverRetoursEtStocks({ ...retoursStocks, nonExpediees: p.depot }, { ...lecteursRS, nonExpediees: p.lecteurs }, MAINTENANT, sansJournal);
    assert.deepEqual([e.non_expediees_echec_interne, e.retours_futurlog_lus, e.stocks_futurlog_lus], [1, 0, 0]);
  });
  it('sans dépôt ou sans lecteurs des commandes non expédiées : aucun appel, aucun compte', async () => {
    const d = doublures();
    const c = await releverRetoursEtStocks(retoursStocks, { ...lecteursRS, nonExpediees: d.lecteurs }, MAINTENANT, sansJournal);
    assert.equal(Object.keys(c).some((k) => k.startsWith('non_expediees')), false);
    assert.equal(d.appels.lireCommandes, 0);
    const e = await releverRetoursEtStocks({ ...retoursStocks, nonExpediees: d.depot }, lecteursRS, MAINTENANT, sansJournal);
    assert.equal(Object.keys(e).some((k) => k.startsWith('non_expediees')), false);
    assert.equal(d.appels.actives, 0);
  });
  it('lecteurs réels : les commandes non expédiées ne sont lisibles qu\'avec un accès Shopify', () => {
    const futurlog = { baseUrl: 'https://exemple.test', merchantCode: 'x', login: 'l', apiKey: 'k' };
    assert.equal(lecteursReels(futurlog).nonExpediees, undefined);
    assert.equal(typeof lecteursReels(futurlog, { handle: 'h', clientId: 'c', clientSecret: 's', version: 'v' }).nonExpediees?.lireCommandes, 'function');
  });
});

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;

describe('commandes non expédiées sur base jetable : faits lus en base, liste, un seul ticket par commande', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let passage = 0;
  let n = 0;
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate tickets_manuels, tickets, gestes, etats_futurlog, lectures_gardees, parametres, envois, decisions, dossiers_fils, dossiers, fils, passages restart identity cascade`;
    passage = (await base.sql`insert into passages (statut, mode) values ('reussi', 'envoi') returning id`)[0]!.id as number;
  });
  const FIL = 'c0c0c0c0c0c0c0c0';
  async function dossierEtDecision(commande: string): Promise<{ dossierId: number; decisionId: number }> {
    await base.sql`insert into fils (id, etat) values (${FIL}, 'AUTO') on conflict do nothing`;
    const [d] = await base.sql`insert into dossiers (commande, etat, maj_le) values (${commande}, 'AUTO', now()) returning id`;
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id)
      values (${passage}, ${FIL}, ${`m${++n}`}, 'v', 'modele_brow_x', 'modele_brow_x', '[]'::jsonb, 'x', 'x', false, ${d!.id}) returning id`;
    return { dossierId: d!.id as number, decisionId: x!.id as number };
  }
  const ticketService = async (commande: string, statut: string) => {
    const { dossierId, decisionId } = await dossierEtDecision(commande);
    await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, statut, dossier_id) values (${passage}, ${decisionId}, ${commande}, 'F1', ${statut}, ${dossierId})`;
  };
  const ouvrirEnvois = () => base.sql`insert into parametres (cle, valeur) values ('envoi_manuel_actif', 'oui') on conflict (cle) do update set valeur = 'oui'`;
  const faux = () => {
    const appels: string[] = [];
    const outils: OutilsTicketsManuels = {
      async creerTicket(d) { appels.push(`creer:${d.commande}:${d.sujet}`); return { ticket: '200001', logId: 7 }; },
      async repondreTicket(t) { appels.push(`repondre:${t}`); return { logId: 8 }; },
    };
    return { outils, appels };
  };
  const lignes = (...cmds: [string, string][]): LigneNonExpediee[] => cmds.map(([commande, creeeLe]) => ({ commande, creeeLe, joursOuvres: 3 }));

  it('faits lus en base : état Futurlog gardé, ticket du service, ticket de l\'équipe, geste d\'adresse réel ; échec, annulé et fiche simulée ne comptent pas', async () => {
    await base.sql`insert into etats_futurlog (commande, expeditions, vu_le) values ('#15401', ${JSON.stringify([{ etat: 'Expédiée', codeEtat: 40, colis: [{ transporteur: 'T', numeroSuivi: 'S1', etat: 'x', codeEtat: 40, dateExpedition: '2026-12-09' }] }])}::jsonb, now())`;
    await ticketService('#15402', 'cree');
    await ticketService('#15403', 'echec'); // refusé par Futurlog : pas un ticket ouvert
    const { dossierId: dN } = await dossierEtDecision('#15404');
    await demanderTicketManuel(base.db, { dossierId: dN, auteur: 'e', texte: 't', commande: '#15404', sujet: 's' });
    const { dossierId: dA, decisionId: xA } = await dossierEtDecision('#15405');
    await base.sql`insert into gestes (dossier_id, decision_id, fil_id, message_gmail, commande, type, voie, etat, position, simule) values (${dA}, ${xA}, ${FIL}, 'g1', '#15405', 'adresse', 'ticket_f7', 'a_confirmer', 'confirme', false)`;
    const { dossierId: dS, decisionId: xS } = await dossierEtDecision('#15406');
    await base.sql`insert into gestes (dossier_id, decision_id, fil_id, message_gmail, commande, type, voie, etat, position, simule) values (${dS}, ${xS}, ${FIL}, 'g2', '#15406', 'adresse', 'ticket_f7', 'a_confirmer', 'ombre', true)`;
    const numeros = ['#15401', '#15402', '#15403', '#15404', '#15405', '#15406', '#15407'];
    const f = await faitsDesCommandes(base.db, numeros, new Set(['#15407']));
    assert.deepEqual(numeros.map((x) => [x, f.get(x)!.futurlog !== null, f.get(x)!.ticketOuvert, f.get(x)!.adresseEnAttente, f.get(x)!.enErreurChezFuturlog]), [
      ['#15401', true, false, false, false], ['#15402', false, true, false, false], ['#15403', false, false, false, false], ['#15404', false, true, false, false],
      ['#15405', false, false, true, false], ['#15406', false, false, false, false], ['#15407', false, false, false, true],
    ]);
    assert.equal((await faitsDesCommandes(base.db, ['#15407'], null)).get('#15407')!.enErreurChezFuturlog, null);
  });

  it('chaîne réelle : liste → ticket demandé sans dossier → la commande sort de la liste → envoyé par le passage → jamais un second ticket', async () => {
    assert.equal(await garderNonExpediees(base.db, lignes(['#15401', '2026-12-07T09:00:00.000Z'], ['#15402', '2026-12-08T09:00:00.000Z']), MAINTENANT), true);
    assert.deepEqual((await nonExpedieesAffichees(base.db)).lignes.map((l) => l.commande), ['#15401', '#15402']);
    const r = await demanderTicketCommande(base.db, { auteur: 'equipe@brow.test', commande: '#15401', sujet: 'Commande payée non expédiée', texte: 'Bonjour,\n\nLa commande #15401 n’est pas expédiée.' });
    assert.equal(r.ok, true);
    assert.deepEqual((await nonExpedieesAffichees(base.db)).lignes.map((l) => l.commande), ['#15402'], 'sortie de la liste dès la demande, avant le relevé suivant');
    assert.deepEqual(await demanderTicketCommande(base.db, { auteur: 'autre@brow.test', commande: '#15401', sujet: 's', texte: 't' }), { ok: false, code: 'deja_planifie' });
    // envoi : porte des envois de l'équipe fermée = rien ne part ; ouverte = un appel
    const f = faux();
    assert.deepEqual(await envoyerTicketsManuels(base.db, f.outils, sansJournal), {});
    assert.equal(f.appels.length, 0);
    await ouvrirEnvois();
    assert.deepEqual(await envoyerTicketsManuels(base.db, f.outils, sansJournal), { tickets_manuels_envoyes: 1 });
    assert.deepEqual(f.appels, ['creer:#15401:Commande payée non expédiée']);
    const [l] = await base.sql`select dossier_id, statut, ticket_futurlog from tickets_manuels`;
    assert.deepEqual([l!.dossier_id, l!.statut, l!.ticket_futurlog], [null, 'envoye', '200001']);
    // ticket envoyé : toujours refusé, et toujours hors de la liste même si un relevé le remet
    assert.deepEqual(await demanderTicketCommande(base.db, { auteur: 'e', commande: '#15401', sujet: 's', texte: 't' }), { ok: false, code: 'deja_planifie' });
    await garderNonExpediees(base.db, lignes(['#15401', '2026-12-07T09:00:00.000Z']), MAINTENANT);
    assert.deepEqual((await nonExpedieesAffichees(base.db)).lignes, []);
    assert.equal((await envoyerTicketsManuels(base.db, f.outils, sansJournal))?.tickets_manuels_envoyes, undefined);
    assert.equal(f.appels.length, 1);
  });

  it('ticket du service déjà ouvert pour la commande : refusé ; ticket refusé par Futurlog (echec) : un nouveau est possible ; double clic simultané : un seul', async () => {
    await ticketService('#15410', 'prevu');
    assert.deepEqual(await demanderTicketCommande(base.db, { auteur: 'e', commande: '#15410', sujet: 's', texte: 't' }), { ok: false, code: 'deja_planifie' });
    await ticketService('#15411', 'echec');
    assert.equal((await demanderTicketCommande(base.db, { auteur: 'e', commande: '#15411', sujet: 's', texte: 't' })).ok, true);
    const deux = await Promise.all([1, 2].map(() => demanderTicketCommande(base.db, { auteur: 'e', commande: '#15412', sujet: 's', texte: 't' })));
    assert.deepEqual(deux.map((x) => x.ok).sort(), [false, true]);
    assert.equal((await base.sql`select count(*)::int as n from tickets_manuels where commande = '#15412'`)[0]!.n, 1);
  });

  it('index unique de la migration 0099 : deux lignes sans dossier pour la même commande refusées en base ; une ligne annulée ou en échec libère la commande ; l\'existant avec dossier inchangé', async () => {
    const ins = (statut: string) => base.sql`insert into tickets_manuels (commande, sujet, texte, auteur, statut) values ('#15420', 's', 't', 'e', ${statut})`;
    await ins('planifie');
    await assert.rejects(ins('envoye'), /tickets_manuels_commande_sans_dossier/);
    await base.sql`update tickets_manuels set statut = 'annule'`;
    await ins('echec');
    await ins('planifie');
    const { dossierId } = await dossierEtDecision('#15421');
    await demanderTicketManuel(base.db, { dossierId, auteur: 'e', texte: 't', commande: '#15421', sujet: 's' });
    assert.equal((await base.sql`select count(*)::int as n from tickets_manuels where dossier_id is not null`)[0]!.n, 1);
  });

  it('liste jamais relevée : vide, sans date ; valeur gardée illisible : vide', async () => {
    assert.deepEqual(await nonExpedieesAffichees(base.db), { lignes: [], luLe: null });
    await base.sql`insert into lectures_gardees (cle, valeur, lu_le) values ('shopify:nonexpedie:liste', '{"x":1}'::jsonb, now())`;
    assert.deepEqual((await nonExpedieesAffichees(base.db)).lignes, []);
  });

  it('aucun nom, adresse ni e-mail dans la liste gardée', async () => {
    await garderNonExpediees(base.db, lignes(['#15401', '2026-12-07T09:00:00.000Z']), MAINTENANT);
    const [g] = await base.sql`select valeur::text as v from lectures_gardees where cle = 'shopify:nonexpedie:liste'`;
    assert.deepEqual(JSON.parse(g!.v as string), [{ commande: '#15401', creeeLe: '2026-12-07T09:00:00.000Z', joursOuvres: 3 }]);
  });
});


// Relevé du portail MyFuturLog par le job (jobs/portail-futurlog.ts releverPortail), sur base jetable locale (SAV_TEST_DATABASE_URL, migrations
// appliquées) et le faux portail partagé (connectors/faux-portail.test.ts) : actif par défaut (Simon, 2026-11-23 : seul « non » coupe), sans
// identifiants aucun appel ni alerte, marchand découvert à la connexion, panne comptée et alertée sans jamais lever, idempotence (deux relevés identiques : mêmes lignes, aucun détail relu), bornes de pages et de détails, aucun texte libre en base.
// Données synthétiques ; aucun appel réseau réel.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import { ouvrir } from '../store/db.ts';
import type { Base } from '../store/db.ts';
import { configDe, elementPortail, fauxPortail, messagePortail, SENTINELLES } from '../connectors/faux-portail.test.ts';
import { valeurEffective } from '../store/reglages.ts';
import { BORNES_PORTAIL, configPortailDeEnv, releverPortail } from './portail-futurlog.ts';
import { ticketsDuDossier } from '../store/messages-portail.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const T = new Date('2026-11-22T10:00:00Z');
const muet = () => {};

describe('relevé du portail MyFuturLog par le job, sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate tickets_portail, messages_portail, alertes, journal_reglages, parametres restart identity cascade`;
  });
  const ouvrirPortail = () => base.sql`insert into parametres (cle, valeur) values ('portail_futurlog_actif', 'oui')`;
  const lignes = async () => base.sql`select * from tickets_portail order by ticket_futurlog`;

  // Réécrit le 2026-11-23 (Simon : relevé actif par défaut) : avant, « coupé par défaut (clé absente, puis « non ») ».
  it('actif par défaut : clé absente, le relevé se connecte et écrit ; « non » coupe : aucun appel ; valeur illisible : coupé', async () => {
    assert.equal(valeurEffective('portail_futurlog_actif', null), 'oui');
    assert.equal(valeurEffective('portail_futurlog_actif', 'non'), 'non');
    assert.equal(valeurEffective('portail_futurlog_actif', 'zzz'), 'non');
    const p = fauxPortail({ liste: [elementPortail(106613)] });
    const c = await releverPortail(base.db, configDe(p.fetch), T, muet);
    assert.equal(c.portail_futurlog_connexion, 1);
    assert.equal((await lignes()).length, 1);
    const appels = p.appels.length;
    await base.sql`insert into parametres (cle, valeur) values ('portail_futurlog_actif', 'non')`;
    assert.deepEqual(await releverPortail(base.db, configDe(p.fetch), T, muet), {});
    assert.equal(p.appels.length, appels, 'coupé : aucun appel de plus');
  });

  it('FIL-FUTURLOG-1218 : messages publics gardés au détail (texte, auteur, ordre), relecture idempotente ; ticket rattaché sans message gardé relu en priorité ; fil du dossier', async () => {
    const T2 = new Date('2026-11-22T10:00:00Z');
    const H = 'a'.repeat(64);
    await base.sql`delete from dossiers where commande = '#15466'`;
    const [d] = await base.sql`insert into dossiers (demandeur_hache, flux, commande) values (${H}, 'flux_1', '#15466') returning id`;
    const fil = [messagePortail(1, '2026-11-20T09:00:00Z', false, { Body: 'Bonjour, colis bloqué ?' }), messagePortail(2, '2026-11-21T08:00:00Z', true, { Body: 'Nous relançons le transporteur.' }),
      messagePortail(3, '2026-11-21T09:00:00Z', true, { Public: false, Body: 'note interne' })];
    const el = elementPortail(106613, { LinkedReferences: [{ Id: 1, Label: '15466', Type: 'order' }], SupportRequestMessages: { TotalRequestMessages: 3, OlderMessagesCursor: null, SupportRequestMessages: fil } });
    const p = fauxPortail({ liste: [el], details: { 106613: el } });
    const c1 = await releverPortail(base.db, configDe(p.fetch), T2, muet);
    assert.equal(c1.portail_futurlog_messages_gardes, 2);
    const gardes = await base.sql`select message_id, auteur, texte from messages_portail order by le`;
    assert.deepEqual(gardes.map((m) => [m.message_id, m.auteur, m.texte]), [['1', 'marchand', 'Bonjour, colis bloqué ?'], ['2', 'futurlog', 'Nous relançons le transporteur.']]);
    const vu = await ticketsDuDossier(base.db, d!.id, ['#15466']);
    assert.deepEqual(vu.map((t) => [t.ticket, t.messages.map((m) => m.texte)]), [['106613', ['Bonjour, colis bloqué ?', 'Nous relançons le transporteur.']]]);
    // Rattrapage : messages effacés (ticket relevé avant 0094), liste inchangée : le détail est relu quand même, et seulement lui.
    await base.sql`delete from messages_portail`;
    const c2 = await releverPortail(base.db, configDe(p.fetch), T2, muet);
    assert.equal(c2.portail_futurlog_rattrapes, 1);
    assert.equal((await base.sql`select count(*)::int as n from messages_portail`)[0]!.n, 2);
    const c3 = await releverPortail(base.db, configDe(p.fetch), T2, muet);
    assert.equal(c3.portail_futurlog_details, undefined, 'rien à relire ensuite');
  });

  it('sans identifiant ou sans mot de passe dans l’environnement : aucun appel, aucune alerte, un compte portail_sans_identifiants', async () => {
    let appels = 0;
    const espion = (async () => { appels++; return new Response('', { status: 500 }); }) as typeof fetch;
    for (const env of [{}, { FUTURLOG_PORTAIL_LOGIN: 'x' }, { FUTURLOG_PORTAIL_MOT_DE_PASSE: 'y', FUTURLOG_PORTAIL_MARCHAND_ID: '1' }]) {
      assert.deepEqual(await releverPortail(base.db, configPortailDeEnv(env, espion), T, muet), { portail_sans_identifiants: 1 });
    }
    assert.equal(appels, 0);
    assert.equal((await base.sql`select count(*)::int as n from alertes`)[0]!.n, 0);
  });

  it('marchand absent : découvert après la connexion (GET /api/Merchant/GetAll?isTest=false), par le code du marchand ou l’unique marchand ; sinon marchand_introuvable, compté et alerté, jamais levé', async () => {
    const sansMarchand = (f: typeof fetch, code: string | null = null) => configPortailDeEnv({ FUTURLOG_PORTAIL_URL: 'https://portail.exemple.test', FUTURLOG_PORTAIL_LOGIN: 'x', FUTURLOG_PORTAIL_MOT_DE_PASSE: 'y', ...(code ? { FUTURLOG_MERCHANT_CODE: code } : {}) }, f);
    const unique = fauxPortail({ liste: [elementPortail(106613)], marchands: [{ Id: 4242, Name: 'Marchand fictif' }] });
    const c1 = await releverPortail(base.db, sansMarchand(unique.fetch), T, muet);
    assert.equal(c1.portail_futurlog_marchand_decouvert, 1);
    assert.equal(c1.portail_futurlog_listes, 1);
    assert.deepEqual(unique.appels.slice(0, 2).map((a) => a.chemin), ['/api/User/LogIn', '/api/Merchant/GetAll?isTest=false']);
    assert.ok(unique.appels.slice(2).every((a) => a.entetes.MerchantId === '4242'), 'les lectures portent le marchand découvert');
    const parCode = fauxPortail({ liste: [elementPortail(106614)], marchands: [{ Id: 11, Code: 'AUTRE' }, { Id: 4243, Code: 'BRW' }] });
    const c2 = await releverPortail(base.db, sansMarchand(parCode.fetch, 'BRW'), T, muet);
    assert.equal(c2.portail_futurlog_marchand_decouvert, 1);
    assert.ok(parCode.appels.slice(2).every((a) => a.entetes.MerchantId === '4243'));
    for (const [marchands, code] of [[[{ Id: 11 }, { Id: 12 }], null], [[{ Id: 11, Code: 'AUTRE' }], 'BRW'], [[], null], [[{ Id: 'x' }], null]] as const) {
      const p = fauxPortail({ liste: [elementPortail(106615)], marchands: marchands as unknown as Record<string, unknown>[] });
      const c = await releverPortail(base.db, sansMarchand(p.fetch, code), T, muet);
      assert.equal(c.portail_futurlog_echec_marchand_introuvable, 1, JSON.stringify(marchands));
      assert.equal(p.appels.filter((a) => a.chemin.startsWith('/api/SupportRequest')).length, 0, 'aucune lecture de tickets sans marchand sûr');
    }
    assert.deepEqual((await base.sql`select detail from alertes order by id`).map((a) => a.detail), ['portail_futurlog marchand_introuvable'], 'une alerte par code et par jour');
  });

  it('panne : connexion refusée, configuration absente, session expirée : comptée, une alerte par code et par jour, jamais levée ; réglage illisible : coupé', async () => {
    await ouvrirPortail();
    const refus = fauxPortail({ connexion: () => new Response('', { status: 401 }) });
    assert.deepEqual(await releverPortail(base.db, configDe(refus.fetch), T, muet), { portail_futurlog_echec_connexion_refusee: 1, portail_futurlog_alerte: 1 });
    assert.deepEqual(await releverPortail(base.db, configDe(refus.fetch), T, muet), { portail_futurlog_echec_connexion_refusee: 1 }, 'une alerte par jour');
    assert.equal(refus.appels.length, 2, 'une seule tentative de connexion par relevé');
    assert.deepEqual(await releverPortail(base.db, null, T, muet), { portail_sans_identifiants: 1 }, 'sans identifiants : ni panne ni alerte');
    await base.sql`update parametres set valeur = 'zzz' where cle = 'portail_futurlog_actif'`;
    // Valeur illisible : lue coupée (sens sûr), aucun appel.
    assert.deepEqual(await releverPortail(base.db, configDe(refus.fetch), T, muet), {});
    assert.equal(refus.appels.length, 2);
    const alertes = await base.sql`select type, detail from alertes order by id`;
    assert.deepEqual(alertes.map((a) => a.detail), ['portail_futurlog connexion_refusee']);
    // Session expirée en cours de liste : le relevé s'arrête, compte la panne, ne lève pas.
    await base.sql`update parametres set valeur = 'oui' where cle = 'portail_futurlog_actif'`;
    const expire = fauxPortail({ liste: Array.from({ length: 15 }, (_, i) => elementPortail(106600 + i)), expireApres: 1 });
    const c = await releverPortail(base.db, configDe(expire.fetch), T, muet);
    assert.equal(c.portail_futurlog_echec_session_expiree, 1);
    assert.equal((await lignes()).length, 0, 'aucune ligne écrite avant la panne de liste');
  });

  // ALERTES-1219 (production, 17 et 18 décembre 2026) : un message à `User` nul dans UN ticket arrêtait le relevé de tous les tickets rangés après lui.
  it('message sans auteur lisible : écarté et compté, le ticket et les suivants sont relevés, aucune alerte ; détail illisible d\'un ticket : les autres sont relevés, une alerte', async () => {
    await ouvrirPortail();
    const messages = (liste: Record<string, unknown>[]) => ({ SupportRequestMessages: { SupportRequestMessages: liste, TotalRequestMessages: liste.length, OlderMessagesCursor: null } });
    const liste = [elementPortail(1), elementPortail(2), elementPortail(3)];
    const details = {
      1: elementPortail(1, messages([messagePortail(10, '2026-11-21T08:00:00Z', false, { AuthorId: 12 }), messagePortail(11, '2026-11-21T09:00:00Z', false, { AuthorId: 99, User: null })])),
      2: elementPortail(2, messages([messagePortail(20, '2026-11-21T09:00:00Z', true)])),
      3: elementPortail(3, messages([messagePortail(30, '2026-11-21T09:00:00Z', true)])),
    };
    const p = fauxPortail({ liste, details });
    const c = await releverPortail(base.db, configDe(p.fetch), T, muet);
    assert.deepEqual([c.portail_futurlog_details, c.portail_futurlog_auteur_inconnu, c.portail_futurlog_dernier_auteur_inconnu, c.portail_futurlog_alerte, c.portail_futurlog_detail_illisible], [3, 1, 1, undefined, undefined]);
    assert.deepEqual((await lignes()).map((l) => [l.ticket_futurlog, l.dernier_auteur]), [['1', 'marchand'], ['2', 'futurlog'], ['3', 'futurlog']]);
    assert.deepEqual((await base.sql`select message_id from messages_portail order by message_id`).map((m) => m.message_id), ['10', '20', '30']);
    assert.equal((await base.sql`select 1 from alertes`).length, 0);

    await base.sql`truncate tickets_portail, messages_portail, alertes restart identity cascade`;
    const journal: string[] = [];
    const casse = fauxPortail({ liste, details: { ...details, 2: elementPortail(2, messages([messagePortail(20, '2026-11-21T09:00:00Z', true, { User: { IsSuperAdmin: 'oui' } })])) } });
    const c2 = await releverPortail(base.db, configDe(casse.fetch), T, (l) => journal.push(l));
    assert.deepEqual([c2.portail_futurlog_details, c2.portail_futurlog_detail_illisible, c2.portail_futurlog_echec_detail_illisible, c2.portail_futurlog_alerte], [2, 1, 1, 1]);
    assert.deepEqual((await lignes()).map((l) => [l.ticket_futurlog, l.dernier_auteur, l.detail_maj_le === null]), [['1', 'marchand', false], ['2', null, true], ['3', 'futurlog', false]], 'le ticket illisible est écrit par la liste, son détail reste à relire');
    assert.deepEqual((await base.sql`select detail from alertes`).map((a) => a.detail), ['portail_futurlog detail_illisible']);
    assert.ok(journal.some((l) => l.includes('détail illisible (ticket 2)') && l.includes('detail.message.User.IsSuperAdmin')), journal.join(' | '));
    for (const s of SENTINELLES) assert.ok(!journal.join(' ').includes(s), s);
    // Panne qui touche tous les tickets (HTTP 500 répété sur un détail) : le relevé s'arrête, comme avant.
    await base.sql`truncate tickets_portail, messages_portail, alertes restart identity cascade`;
    const panne = fauxPortail({ liste, details, reponse: (chemin) => (chemin === '/api/SupportRequest/GetById' ? new Response('', { status: 500 }) : null) });
    const c3 = await releverPortail(base.db, configDe(panne.fetch), T, muet);
    assert.deepEqual([c3.portail_futurlog_echec_HTTP_500, c3.portail_futurlog_details, (await lignes()).length], [1, undefined, 3], 'toute la liste est écrite avant le premier détail, arrêt au troisième détail en panne');
    assert.ok((await lignes()).every((l) => l.detail_maj_le === null), 'chaque détail reste à relire');
    assert.equal((await base.sql`select valeur from parametres where cle = 'portail_futurlog_liste_le'`)[0]?.valeur, T.toISOString(), 'la liste, elle, fait foi');
    assert.equal(panne.appels.filter((a) => a.chemin.startsWith('/api/SupportRequest/GetById')).length, 9, 'trois essais de trois détails de suite, puis arrêt');
  });
  // PORTAIL-PAGE-EN-PANNE-1223 (production, 23 décembre 2026) : le premier détail en HTTP 500 arrêtait les 29 suivants, la page 53 de la liste perdait les 52 lues.
  it('HTTP 500 sur le détail d\'un seul ticket : les autres sont relevés, il sera relu ; page de liste en panne : les pages d\'avant sont relevées', async () => {
    await ouvrirPortail();
    const liste = [elementPortail(1), elementPortail(2), elementPortail(3), elementPortail(4)];
    const un = fauxPortail({ liste, reponse: (chemin, _corps, url) => (chemin === '/api/SupportRequest/GetById' && ['1', '2', '4'].includes(url.searchParams.get('supportRequestId')!) ? new Response('', { status: 500 }) : null) });
    const c = await releverPortail(base.db, configDe(un.fetch), T, muet);
    assert.deepEqual([c.portail_futurlog_details, c.portail_futurlog_detail_illisible, c.portail_futurlog_echec_HTTP_500, c.portail_futurlog_alerte], [1, 3, undefined, 1], 'jamais trois de suite');
    assert.deepEqual((await lignes()).map((l) => [l.ticket_futurlog, l.detail_maj_le === null]), [['1', true], ['2', true], ['3', false], ['4', true]]);

    await base.sql`truncate tickets_portail, messages_portail, alertes restart identity cascade`;
    const longue = Array.from({ length: 25 }, (_, i) => elementPortail(i + 1));
    const page = fauxPortail({ liste: longue, reponse: (chemin, corps) => (chemin === '/api/SupportRequest/GetAllSupportRequests' && (corps as { Page: number }).Page === 2 ? new Response('', { status: 500 }) : null) });
    const c2 = await releverPortail(base.db, configDe(page.fetch), T, muet);
    assert.deepEqual([c2.portail_futurlog_listes, c2.portail_futurlog_liste_interrompue, c2.portail_futurlog_details, c2.portail_futurlog_echec_HTTP_500], [10, 1, 10, undefined]);
  });
  // COLIS-IMMOBILE-1223 : la liste ne fait foi que si elle remonte assez loin ; sinon un ticket ouvert par l'équipe, jamais vu, laisserait le service en ouvrir un second.
  it('date de la liste : arrêtée (panne, borne de pages) avant 30 jours, aucune ; remontée à 30 jours, ou au relevé précédent : datée', async () => {
    await ouvrirPortail();
    const jours = (j: number) => new Date(T.getTime() - j * 86_400_000).toISOString();
    const datee = async () => (await base.sql`select valeur from parametres where cle = 'portail_futurlog_liste_le'`)[0]?.valeur as string | undefined;
    const vingtCinq = (ancien: number) => Array.from({ length: 25 }, (_, i) => elementPortail(i + 1, { CreatedAt: jours(i === 9 ? ancien : 1) }));
    const enPanne = (ancien: number) => fauxPortail({ liste: vingtCinq(ancien), reponse: (chemin, corps) => (chemin === '/api/SupportRequest/GetAllSupportRequests' && (corps as { Page: number }).Page === 2 ? new Response('', { status: 500 }) : null) });
    const relever = async (p: ReturnType<typeof fauxPortail>, quand: Date, pages = 60) => releverPortail(base.db, configDe(p.fetch), quand, muet, { pages, details: 0 });
    await relever(enPanne(20), T);
    assert.equal(await datee(), undefined, 'panne, dix tickets de moins de 30 jours');
    const borne = await relever(fauxPortail({ liste: vingtCinq(20) }), T, 1);
    assert.deepEqual([borne.portail_futurlog_pages_restantes_inconnues, await datee()], [1, undefined], 'borne de pages');
    await relever(enPanne(31), T);
    assert.equal(await datee(), T.toISOString(), 'panne après 30 jours de tickets');
    const apres = new Date(T.getTime() + 3600_000);
    await relever(enPanne(20), apres);
    assert.equal(await datee(), apres.toISOString(), 'les pages lues remontent avant le relevé précédent');
  });

  it('idempotence : deux relevés identiques, mêmes lignes, détails lus une seule fois ; un UpdatedAt changé fait relire ce seul ticket', async () => {
    await ouvrirPortail();
    const liste = [elementPortail(106613), elementPortail(106614, { Status: 'pending', LinkedReferences: [] })];
    const details = { 106613: elementPortail(106613, { SupportRequestMessages: { SupportRequestMessages: [messagePortail(1, '2026-11-21T09:00:00Z', true)], TotalRequestMessages: 2 } }) };
    const p = fauxPortail({ liste, details });
    const c1 = await releverPortail(base.db, configDe(p.fetch), T, muet);
    assert.equal(c1.portail_futurlog_details, 2);
    const avant = JSON.stringify(await lignes());
    const c2 = await releverPortail(base.db, configDe(p.fetch), T, muet);
    assert.equal(c2.portail_futurlog_details, undefined, 'aucun détail relu : UpdatedAt inchangé');
    assert.equal(JSON.stringify(await lignes()), avant, 'mêmes lignes');
    assert.equal((await lignes()).length, 2);
    const [l] = await lignes();
    assert.equal(l!.dernier_auteur, 'futurlog');
    assert.equal(l!.statut, 'en_cours');
    assert.equal(l!.commande, '#15400');
    const q = fauxPortail({ liste: [elementPortail(106613, { UpdatedAt: '2026-11-22T08:00:00Z' }), liste[1]!], details });
    const c3 = await releverPortail(base.db, configDe(q.fetch), T, muet);
    assert.equal(c3.portail_futurlog_details, 1);
    assert.deepEqual(q.appels.filter((a) => a.chemin.startsWith('/api/SupportRequest/GetById')).map((a) => a.chemin), ['/api/SupportRequest/GetById?supportRequestId=106613']);
    // Aucun texte libre ni donnée de personne en base, ni dans les appels sortants autres que la connexion.
    const tout = JSON.stringify(await lignes());
    for (const s of SENTINELLES) assert.ok(!tout.includes(s), s);
    assert.ok(p.appels.every((a) => a.methode === 'GET' || a.chemin === '/api/User/LogIn' || a.chemin === '/api/SupportRequest/GetAllSupportRequests'), 'lecture seule');
  });

  it('réunion du 21/12 : un ticket rattaché et inchangé n\'est plus réécrit un par un, seulement daté du relevé ; un statut changé le fait réécrire', async () => {
    await ouvrirPortail();
    await base.sql`truncate dossiers, fils restart identity cascade`;
    await base.sql`insert into fils (id, etat) values ('cccccccccccc0001', 'AUTO')`;
    const [d] = await base.sql`insert into dossiers (commande, etat, maj_le, flux) values ('#15400', 'AUTO', now(), 'ou_est_mon_colis') returning id`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d!.id}, 'cccccccccccc0001')`;
    const liste = [elementPortail(106613)];
    const p = fauxPortail({ liste, details: { 106613: elementPortail(106613) } });
    const c1 = await releverPortail(base.db, configDe(p.fetch), T, muet);
    assert.equal(c1.portail_futurlog_rattaches, 1);
    const T2 = new Date(T.getTime() + 3_600_000);
    const c2 = await releverPortail(base.db, configDe(p.fetch), T2, muet);
    assert.deepEqual([c2.portail_futurlog_inchanges, c2.portail_futurlog_rattaches], [1, undefined]);
    const [l] = await lignes();
    assert.equal(new Date(l!.releve_le as string).toISOString(), T2.toISOString(), 'daté du relevé');
    assert.equal(l!.dossier_id, d!.id, 'rattachement gardé');
    const q = fauxPortail({ liste: [elementPortail(106613, { Status: 'pending' })], details: { 106613: elementPortail(106613) } });
    const c3 = await releverPortail(base.db, configDe(q.fetch), T2, muet);
    assert.deepEqual([c3.portail_futurlog_inchanges, c3.portail_futurlog_rattaches], [undefined, 1], 'statut changé : réécrit');
  });

  it(`bornes : au plus ${BORNES_PORTAIL.pages} pages de liste (jamais bornées par le total annoncé) et ${BORNES_PORTAIL.details} détails par relevé ; le reste compté reporté`, async () => {
    await ouvrirPortail();
    const p = fauxPortail({ liste: Array.from({ length: BORNES_PORTAIL.pages * 10 + 10 }, (_, i) => elementPortail(107000 + i)), totalAnnonce: 49 });
    const c = await releverPortail(base.db, configDe(p.fetch), T, muet);
    assert.equal(p.appels.filter((a) => a.chemin === '/api/SupportRequest/GetAllSupportRequests').length, BORNES_PORTAIL.pages);
    assert.equal(c.portail_futurlog_details, BORNES_PORTAIL.details);
    assert.equal(c.portail_futurlog_listes, BORNES_PORTAIL.pages * 10);
    assert.equal(c.portail_futurlog_reportes, BORNES_PORTAIL.pages * 10 - BORNES_PORTAIL.details);
    assert.equal(c.portail_futurlog_pages_restantes_inconnues, 1);
    assert.equal((await lignes()).length, BORNES_PORTAIL.pages * 10);
  });

  it('migration 0066 : `detail_maj_le` remis à null, le relevé suivant relit le détail et corrige l\'auteur (agent Futurlog lu `marchand` avant)', async () => {
    await ouvrirPortail();
    const ancien = { SupportRequestMessages: [messagePortail(1, '2026-11-21T09:00:00Z', false)], TotalRequestMessages: 1 };
    const p = fauxPortail({ liste: [elementPortail(106613)], details: { 106613: elementPortail(106613, { SupportRequestMessages: ancien }) } });
    await releverPortail(base.db, configDe(p.fetch), T, muet);
    assert.equal((await lignes())[0]!.dernier_auteur, 'marchand');
    const agent = { SupportRequestMessages: [messagePortail(1, '2026-11-21T09:00:00Z', true)], TotalRequestMessages: 1 };
    const q = fauxPortail({ liste: [elementPortail(106613)], details: { 106613: elementPortail(106613, { SupportRequestMessages: agent }) } });
    assert.equal((await releverPortail(base.db, configDe(q.fetch), T, muet)).portail_futurlog_details, undefined, 'UpdatedAt inchangé : pas relu');
    await base.sql.unsafe(readFileSync(new URL('../store/migrations/0066_portail_auteur_relire.sql', import.meta.url), 'utf8'));
    assert.equal((await releverPortail(base.db, configDe(q.fetch), T, muet)).portail_futurlog_details, 1);
    assert.equal((await lignes())[0]!.dernier_auteur, 'futurlog');
  });

  it('configuration lue dans l’environnement : identifiant ou mot de passe absent, vide ou au modèle : null (aucune connexion) ; marchand facultatif', () => {
    assert.equal(configPortailDeEnv({}), null);
    assert.equal(configPortailDeEnv({ FUTURLOG_PORTAIL_LOGIN: 'x', FUTURLOG_PORTAIL_MOT_DE_PASSE: 'y' })?.marchandId, null);
    assert.equal(configPortailDeEnv({ FUTURLOG_PORTAIL_LOGIN: 'x', FUTURLOG_PORTAIL_MOT_DE_PASSE: 'y', FUTURLOG_PORTAIL_MARCHAND_ID: 'REMPLACER_ID_MARCHAND' })?.marchandId, null);
    assert.equal(configPortailDeEnv({ FUTURLOG_PORTAIL_LOGIN: 'x', FUTURLOG_PORTAIL_MOT_DE_PASSE: 'REMPLACER_MOI', FUTURLOG_PORTAIL_MARCHAND_ID: '1' }), null);
    assert.equal(configPortailDeEnv({ FUTURLOG_PORTAIL_LOGIN: 'x', FUTURLOG_PORTAIL_MOT_DE_PASSE: 'y', FUTURLOG_PORTAIL_MARCHAND_ID: '1' })?.baseUrl, 'https://my.futurlog.com');
  });
});

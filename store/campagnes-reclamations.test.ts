// Réclamations Futurlog des campagnes `message` (L9, voie B, décision de Brow.X du 2026-12-15 ; migration 0091) sur Postgres réel jetable, SEULEMENT si
// L9_TEST_DATABASE_URL pointe une base locale : intention écrite au clic par le dépôt réel de l'application (depotCibleReel), exécution par le vrai
// creerEcriture branché sur la base (ecritureSurConnecteurs : depotReel, depotReclamationsCampagneReel), Shopify, Futurlog et Gmail simulés par des outils
// injectés (aucun appel réseau). Prouve : simulée par défaut, une réclamation par commande, état changé, déjà ouverte, ancre `aucune_action` hors file et hors
// comptes du routeur, lecteurs des tickets par jointure interne (réconciliation), exclusion étroite de requeteTicketsCreesSansEmail.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { DemandeTicket } from '../connectors/futurlog-support.ts';
import { depotCibleReel } from '../application/lib/campagnes.ts';
import { ecritureSurConnecteurs, expeditionsDeReference, suiviDe } from '../jobs/actions.ts';
import type { OutilsEcriture, SuiviRelu } from '../jobs/actions.ts';
import { cleAncreReclamation, ecrireIntentionReclamation, reclamationsParFil, requeteReclamationsDeLaCampagne } from './campagnes-reclamations.ts';
import { demarrerPassage, hacherDemandeur, ouvrir, requeteTicketsAReconcilier, requeteTicketsCreesSansEmail } from './db.ts';
import type { Db } from './db.ts';
import { appliquerMigrations } from './migrer.ts';
import type { ExpeditionGardee } from './schema.ts';
import { SANS_FILTRE, requeteFile } from './tableau.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const URL_BASE = process.env.L9_TEST_DATABASE_URL;
describe('réclamations des campagnes `message` sur Postgres réel jetable (migration 0091)', { skip: URL_BASE === undefined ? 'L9_TEST_DATABASE_URL absente : base jetable requise' : false }, () => {
  let base: ReturnType<typeof ouvrir>;
  let d: Db;
  const F = ['18c2a3b4d5e6f7c1', '18c2a3b4d5e6f7c2', '18c2a3b4d5e6f7c3', '18c2a3b4d5e6f7c4'];
  const COMMANDES = ['#25401', '#25402', null, '#25401'] as const; // F[3] : même commande que F[0], autre campagne
  const REF: ExpeditionGardee[] = [{ etat: 'Expédiée', codeEtat: 40, colis: [{ transporteur: 'COL_EXP', numeroSuivi: 'X0001', etat: 'Expédié', codeEtat: 40, dateExpedition: '2026-12-10' }] }];
  const dossiers: number[] = [];
  let campagne = 0;
  let autreCampagne = 0;
  let passage = 0;
  const appels: string[] = [];
  const coupure = new Set<string>();
  const suivis = new Map<string, SuiviRelu>();
  const outils = {
    async commandeShopify(c: string) {
      appels.push(`shopify:${c}`);
      return { prenom: null, creeeLe: null, annulee: false, remboursement: false, retourExistant: false, articleRembourse: false, statutExpedition: 'FULFILLED' };
    },
    async suivi(c: string) {
      appels.push(`suivi:${c}`);
      return suivis.get(c) ?? null;
    },
    async creerTicket(t: DemandeTicket) {
      appels.push(`creerTicket:${t.commande}`);
      if (coupure.has(t.commande)) throw new Error('coupure réseau');
      return { ticket: '206700', logId: 31 };
    },
    horloge: () => new Date(),
    attendre: async () => {},
  } as unknown as OutilsEcriture;
  const ecriture = async (passageId: number) => ecritureSurConnecteurs(d, { ecriture: outils, gestes: {} as never, manuel: {} as never, boite: 'sav@browx.example', versionApiShopify: '2026-10' }, 'ombre', { passageId, versionRouteur: 'routeur-l9b' }, () => {});
  const param = async (cle: string, valeur: string) => base.sql`insert into parametres (cle, valeur) values (${cle}, ${valeur}) on conflict (cle) do update set valeur = ${valeur}`;
  const intentions = async () => (await base.sql`select fil_id, issue, ticket_id from campagnes_reclamations order by id`).map((r) => [r.fil_id, r.issue, r.ticket_id === null ? null : 'ticket']);

  before(async () => {
    base = ouvrir(URL_BASE!);
    d = base.db;
    await appliquerMigrations(d);
    for (const [i, fil] of F.entries()) {
      await base.sql`insert into fils (id) values (${fil})`;
      const [x] = await base.sql`insert into dossiers (demandeur_hache, commande) values (${hacherDemandeur(`cliente${i}@exemple.test`)}, ${COMMANDES[i]}) returning id`;
      dossiers.push(x!.id as number);
      await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${x!.id}, ${fil})`;
    }
    await base.sql`insert into etats_futurlog (commande, expeditions, vu_le) values ('#25401', ${JSON.stringify(REF)}::jsonb, now()), ('#25402', ${JSON.stringify(REF)}::jsonb, now())`;
    const [c] = await base.sql`insert into campagnes (type, auteur, criteres, empreinte, nb_cibles, reclamation_f1) values ('message', 'admin@exemple.test', '{}'::jsonb, 'e', 3, true) returning id`;
    campagne = c!.id as number;
    const [c2] = await base.sql`insert into campagnes (type, auteur, criteres, empreinte, nb_cibles, reclamation_f1) values ('message', 'admin@exemple.test', '{}'::jsonb, 'e', 1, true) returning id`;
    autreCampagne = c2!.id as number;
    for (const i of [0, 1, 2]) await base.sql`insert into campagnes_cibles (campagne_id, dossier_id, fil_id, issue) values (${campagne}, ${dossiers[i]!}, ${F[i]!}, 'planifie')`;
    await base.sql`insert into campagnes_cibles (campagne_id, dossier_id, fil_id, issue) values (${autreCampagne}, ${dossiers[3]!}, ${F[3]!}, 'planifie')`;
    for (const c0 of ['#25401', '#25402']) suivis.set(c0, suiviDe(expeditionsDeReference(c0, REF))!);
  });
  after(async () => {
    await base.fermer();
  });

  it('migration 0091 : la case ne vaut que pour `message` ; une intention par cible ; `reservee` exige un ticket ; une commande sauf `sans_commande`', async () => {
    await assert.rejects(base.sql`insert into campagnes (type, auteur, criteres, empreinte, nb_cibles, reclamation_f1) values ('relance', 'a@b.test', '{}'::jsonb, null, 1, true)`, /campagnes_reclamation_f1/);
    await assert.rejects(base.sql`insert into campagnes_reclamations (campagne_id, fil_id, dossier_id, commande, issue) values (${campagne}, ${F[0]!}, ${dossiers[0]!}, '#1', 'reservee')`, /campagnes_reclamations_ticket/);
    await assert.rejects(base.sql`insert into campagnes_reclamations (campagne_id, fil_id, dossier_id, commande) values (${campagne}, ${F[0]!}, ${dossiers[0]!}, null)`, /campagnes_reclamations_commande/);
    await assert.rejects(base.sql`insert into campagnes_reclamations (campagne_id, fil_id, dossier_id, commande) values (${campagne}, '18c2a3b4d5e6f7c9', ${dossiers[0]!}, '#1')`, /campagnes_reclamations_cible_fk|violates foreign key/);
    assert.deepEqual([...await base.sql`select count(*)::int as n from campagnes_reclamations`], [{ n: 0 }]);
  });

  it('au clic (dépôt réel de l\'application) : commande du dossier et état gardé en base comme référence ; sans commande : `sans_commande` ; jamais doublée', async () => {
    const cible = depotCibleReel(d);
    for (const i of [0, 1, 2]) await cible.ecrireReclamation!(campagne, F[i]!, dossiers[i]!);
    await cible.ecrireReclamation!(autreCampagne, F[3]!, dossiers[3]!);
    assert.equal(await ecrireIntentionReclamation(d, { campagneId: campagne, filId: F[0]!, dossierId: dossiers[0]! }), 'deja', 'reprise : jamais doublée');
    const [r] = await base.sql`select commande, reference, reference_vu_le is not null as vu from campagnes_reclamations where fil_id = ${F[0]!}`;
    assert.deepEqual([r!.commande, r!.reference, r!.vu], ['#25401', REF, true]);
    assert.deepEqual(await intentions(), [[F[0], null, null], [F[1], null, null], [F[2], 'sans_commande', null], [F[3], null, null]]);
  });

  it('configuration par défaut (mode_cron absent) : `simulee` pour chaque intention, aucune lecture, aucun appel, aucune ligne tickets ni décision', async () => {
    passage = await demarrerPassage(d, 'ombre', false, { manuels_seulement: 1 });
    const e = await ecriture(passage);
    await e.reclamationsCampagnes!();
    assert.deepEqual(appels, []);
    assert.deepEqual(await intentions(), [[F[0], 'simulee', null], [F[1], 'simulee', null], [F[2], 'sans_commande', null], [F[3], 'simulee', null]]);
    assert.deepEqual([...await base.sql`select (select count(*)::int from tickets) as t, (select count(*)::int from decisions) as d`], [{ t: 0, d: 0 }]);
    assert.equal(e.comptes.campagne_reclamation_simulee, 3);
  });

  it('ouverte (passage en ombre, mode_cron = envoi, flux 1 ouvert) : un appel par commande, ancré ; état changé : aucun appel ; rejoué : rien de plus ; autre campagne, même commande : `deja_ouverte`', async () => {
    await base.sql`update campagnes_reclamations set issue = null, passage_id = null where issue = 'simulee'`;
    for (const [k, v] of [['mode_cron', 'envoi'], ['envoi_actif', 'oui'], ['mode_flux_1', 'envoi']] as const) await param(k, v);
    suivis.set('#25402', suiviDe(expeditionsDeReference('#25402', [{ ...REF[0]!, colis: [{ ...REF[0]!.colis[0]!, codeEtat: 90 }] }]))!); // livré depuis le clic
    const e = await ecriture(passage);
    await e.reclamationsCampagnes!();
    await e.reclamationsCampagnes!();
    await (await ecriture(passage)).reclamationsCampagnes!();
    assert.deepEqual(appels.filter((a) => a.startsWith('creerTicket')), ['creerTicket:#25401']);
    assert.deepEqual(await intentions(), [[F[0], 'reservee', 'ticket'], [F[1], 'etat_change', null], [F[2], 'sans_commande', null], [F[3], 'deja_ouverte', null]]);
    const [t] = await base.sql`select t.commande, t.code_action, t.statut, t.ticket_futurlog, t.dossier_id, t.passage_id, x.message_gmail, x.route, x.motif, x.fil_id
      from tickets t join decisions x on x.id = t.decision_id`;
    assert.deepEqual({ ...t }, {
      commande: '#25401', code_action: 'F1', statut: 'cree', ticket_futurlog: '206700', dossier_id: dossiers[0], passage_id: passage,
      message_gmail: cleAncreReclamation(campagne, F[0]!), route: 'aucune_action', motif: 'campagne_reclamation_ancree', fil_id: F[0],
    });
    assert.deepEqual([...await base.sql`select count(*)::int as n from decisions`], [{ n: 1 }], 'une ancre, aucune pour l\'état changé ni la commande déjà ouverte');
    // Page de la campagne : issue en mots par fil.
    assert.deepEqual([...reclamationsParFil(await requeteReclamationsDeLaCampagne(d, campagne))].sort(), [[F[0], 'ticket_cree'], [F[1], 'etat_change'], [F[2], 'sans_commande']].sort());
  });

  it('ancre : hors de la file des exceptions et des décisions du routeur ; le ticket reste lu par les jointures internes (réconciliation d\'un `prevu`)', async () => {
    const [{ id: ancre }] = await base.sql`select id from decisions where message_gmail = ${cleAncreReclamation(campagne, F[0]!)}` as unknown as [{ id: number }];
    for (const f of [{ ...SANS_FILTRE, exception: true }, { ...SANS_FILTRE, routeur: true }]) {
      assert.ok(!(await requeteFile(d, f, null, 50)).some((l) => l.id === ancre), JSON.stringify(f));
    }
    const [{ id: ticket }] = await base.sql`select id from tickets` as unknown as [{ id: number }];
    await base.sql`update tickets set statut = 'prevu' where id = ${ticket}`;
    assert.deepEqual((await requeteTicketsAReconcilier(d)).map((x) => [x.id, x.filId]), [[ticket, F[0]]]);
    await base.sql`update tickets set statut = 'cree' where id = ${ticket}`;
  });

  it('issue ambiguë : exception urgente visible dans la file de l\'équipe (malgré le préfixe `campagne`), jamais rejouée', async () => {
    await base.sql`update campagnes_reclamations set issue = null, passage_id = null where fil_id = ${F[1]!}`;
    suivis.set('#25402', suiviDe(expeditionsDeReference('#25402', REF))!);
    coupure.add('#25402');
    await (await ecriture(passage)).reclamationsCampagnes!();
    await (await ecriture(passage)).reclamationsCampagnes!();
    assert.deepEqual(appels.filter((a) => a === 'creerTicket:#25402'), ['creerTicket:#25402'], 'une tentative, jamais rejouée');
    const [x] = await base.sql`select id, route, motif from decisions where message_gmail = ${`campagne:${campagne}:${F[1]!}`}`;
    assert.deepEqual([x!.route, x!.motif], ['exception', 'ecriture_futurlog_ambigue']);
    assert.ok((await requeteFile(d, { ...SANS_FILTRE, exception: true }, null, 50)).some((l) => l.id === x!.id), 'dans la file des exceptions');
    assert.deepEqual([...await base.sql`select statut from tickets where commande = '#25402'`].map((r) => r.statut), ['ambigu']);
  });

  it('ticket créé sans e-mail T2 : exclu tant que le message de SA campagne existe sur SON fil ; message annulé ou absent : signalé', async () => {
    const autre = await demarrerPassage(d, 'ombre', false, { manuels_seulement: 1 });
    const lus = async () => (await requeteTicketsCreesSansEmail(d, autre)).map((x) => x.filId);
    assert.deepEqual(await lus(), [F[0]], 'aucun message de la campagne : le filet de sécurité reste');
    await base.sql`insert into envois_manuels (fil_id, dossier_id, auteur, message_gmail, demandeur_hache, empreinte, message_id, statut, campagne_id)
      values (${F[0]!}, ${dossiers[0]!}, 'admin@exemple.test', 'c0', ${hacherDemandeur('cliente0@exemple.test')}, 'e', '<m-l9b@browx.example>', 'envoye', ${campagne})`;
    assert.deepEqual(await lus(), [], 'annoncé par le message de la campagne');
    await base.sql`update envois_manuels set statut = 'annule' where message_id = '<m-l9b@browx.example>'`;
    assert.deepEqual(await lus(), [F[0]], 'message annulé : de nouveau signalé');
    await base.sql`update envois_manuels set statut = 'envoye', campagne_id = ${autreCampagne} where message_id = '<m-l9b@browx.example>'`;
    assert.deepEqual(await lus(), [F[0]], 'message d\'une AUTRE campagne : signalé');
    // Revue du 2026-12-15 : ticket repris par une décision du routeur (même id, requeteReserverTicket après un `echec`) : ce n'est plus celui de la campagne.
    await base.sql`update envois_manuels set campagne_id = ${campagne} where message_id = '<m-l9b@browx.example>'`;
    assert.deepEqual(await lus(), [], 'témoin : de nouveau annoncé par sa campagne');
    const [{ id: ticket, decision_id: ancre }] = await base.sql`select id, decision_id from tickets where commande = '#25401'` as unknown as [{ id: number; decision_id: number }];
    const [{ id: routeur }] = await base.sql`select id from decisions where id <> ${ancre} order by id limit 1` as unknown as [{ id: number }];
    await base.sql`update tickets set decision_id = ${routeur} where id = ${ticket}`;
    assert.ok((await requeteTicketsCreesSansEmail(d, autre)).some((x) => x.id === ticket), 'repris par le routeur : signalé (T2 attendu)');
    assert.equal(new Map(reclamationsParFil(await requeteReclamationsDeLaCampagne(d, campagne))).get(F[0]!), 'ticket_echec', 'la page ne s\'attribue pas le ticket repris');
    await base.sql`update tickets set decision_id = ${ancre} where id = ${ticket}`;
  });

  it('revue du 2026-12-15 : l\'ancre ne porte aucun n° (R4 et R11 f ne la lisent pas)', async () => {
    const n = [...await base.sql`select numeros_extraits from decisions where message_gmail like 'campagne:%:ancre'`].map((r) => r.numeros_extraits);
    assert.ok(n.length >= 1, 'témoin : des ancres existent');
    assert.ok(n.every((x) => Array.isArray(x) && x.length === 0), JSON.stringify(n));
  });
});

// Lecteur de la vue client contre une vraie base Postgres (lot L7b) : joué seulement quand SAV_TEST_DATABASE_URL pointe une base jetable
// déjà migrée (node store/migrer.ts) ; sans elle, ce fichier ne fait rien (la suite racine n'a pas de base). Données synthétiques,
// tables vidées au début : ne jamais viser une base qui compte.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { hacherDemandeur, ouvrir } from './db.ts';
import type { Base } from './db.ts';
import * as s from './schema.ts';
import { filsARelire } from './dernier-auteur.ts';
import { clientParEmpreintes, lecteurSql, requeteDerniersClients, requeteListeDossiers, resumeParEmpreintes } from './vue-client.ts';

process.env.SAV_CLE_HACHAGE ??= 'cle-de-test-fictive-de-32-caracteres-au-moins';
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
// Garde : le test vide des tables ; une base qui n'est pas locale est refusée (jamais Neon ni la production).
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const J = 86_400_000;
const il = (jours: number): Date => new Date(Date.now() - jours * J);
const A1 = hacherDemandeur('cliente1@example.test')!;
const A2 = hacherDemandeur('cliente1.pro@example.test')!;
const B = hacherDemandeur('client2@example.test')!;
const VIDE = hacherDemandeur('personne@example.test')!;

describe('lecteur réel sur Postgres : une page de clients en une lecture', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  const ids: Record<string, number> = {};

  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate passages, fils, decisions, envois, tickets, brouillons, alertes, dossiers, dossiers_fils, mails_futurlog restart identity cascade`;
    const db = base.db;
    const [p] = await db.insert(s.passages).values({ statut: 'reussi', mode: 'brouillon', debut: il(1), fin: il(1), comptes: {} }).returning();
    for (const f of ['f-a1', 'f-a2', 'f-a3', 'f-b1']) await db.insert(s.fils).values({ id: f, etat: 'AUTO' });
    const dossier = async (cle: string, hache: string, commande: string | null, flux: string, ouvert: Date, maj: Date, clos: Date | null = null) => {
      const [d] = await db.insert(s.dossiers).values({ demandeurHache: hache, commande, flux, etat: 'AUTO', ouvertLe: ouvert, majLe: maj, closLe: clos }).returning();
      ids[cle] = d!.id;
    };
    const decision = async (cle: string, fil: string, hache: string, numero: string | null, extraits: string[], version = 'v-test') => {
      const [d] = await db.insert(s.decisions).values({
        passageId: p!.id, filId: fil, messageGmail: `m-${cle}`, versionRouteur: version, route: 'flux_1_A2', routeAujourdhui: 'flux_1_A2', codeMessage: 'T1', actions: [],
        motif: 'colisee_en_attente', regle: '§4', urgente: false, numeroRetenu: numero, numerosExtraits: extraits, demandeurHache: hache, dossierId: ids[cle]!, decideLe: il(1),
      }).returning();
      return d!.id;
    };
    // Cliente 1, adresse 1 : un dossier ouvert (#15400 ; la décision extrait aussi #15300, un rejeu extrait #19999) ; adresse 2 : un clos et un ouvert.
    await dossier('a1', A1, '#15400', 'flux_1', il(5), il(2));
    const d1 = await decision('a1', 'f-a1', A1, '#15400', ['#15400', '#15300']);
    await decision('a1', 'f-a1', A1, null, ['#19999'], 'v-test-rejeu');
    await db.insert(s.envois).values({ passageId: p!.id, decisionId: d1, filId: 'f-a1', messageGmail: 'm-a1', codeMessage: 'T1', modele: 'm', messageId: '<l7b-1@example.test>', statut: 'envoye', commande: '#15400', demandeurHache: A1, dossierId: ids.a1! });
    await dossier('a2', A2, '#15401', 'flux_4', il(40), il(35), il(35));
    await dossier('a3', A2, '#15402', 'flux_1', il(1), il(0));
    await db.insert(s.tickets).values({ passageId: p!.id, decisionId: d1, commande: '#15450', codeAction: 'F1', ticketFuturlog: '106700', statut: 'cree', dossierId: ids.a3! });
    // Client 2 : un dossier ouvert qui cite aussi #15400.
    await dossier('b1', B, '#15500', 'flux_1', il(3), il(1));
    await decision('b1', 'f-b1', B, '#15500', ['#15400']);
  });
  after(async () => { await base?.fermer(); });

  it('une lecture, un résumé par empreinte : comptes, ouverts, dernier dossier, flux, commandes citées (dossier, décisions hors rejeu, envois, tickets)', async () => {
    const l = lecteurSql(base.db);
    const maintenant = new Date();
    const r = await resumeParEmpreintes(l, [A1, A2, B, VIDE], maintenant);
    assert.deepEqual([...r.keys()].sort(), [A1, A2, B].sort(), 'l\'empreinte sans dossier n\'a pas de ligne');
    assert.deepEqual(r.get(A1), { empreinte: A1, dossiers: 1, ouverts: 1, dernier: r.get(A1)!.dernier, dernierDossierId: ids.a1, flux: ['flux_1'], commandes: ['#15300', '#15400'] });
    const a2 = r.get(A2)!;
    assert.deepEqual([a2.dossiers, a2.ouverts, a2.dernierDossierId, a2.flux, a2.commandes], [2, 1, ids.a3, ['flux_1', 'flux_4'], ['#15401', '#15402', '#15450']]);
    assert.deepEqual(r.get(B)!.commandes, ['#15400', '#15500']);
    assert.ok(!r.get(A1)!.commandes.includes('#19999'), 'une décision de rejeu ne cite rien');
  });

  it('G13-LECTURES : un dossier sans activité depuis 40 jours mais dont la réclamation Futurlog est ouverte reste « ouvert » (liste et derniers clients) ; levée par un « resolue », il est clos', async () => {
    const C = hacherDemandeur('client3@example.test')!;
    const [p] = await base.db.insert(s.passages).values({ statut: 'reussi', mode: 'brouillon', debut: il(41), fin: il(41), comptes: {} }).returning();
    await base.db.insert(s.fils).values({ id: 'f-c1', etat: 'HUMAIN', dernierMessage: 'm-c1' });
    const [d] = await base.db.insert(s.dossiers).values({ demandeurHache: C, commande: '#15600', flux: 'flux_1', etat: 'AUTO', ouvertLe: il(45), majLe: il(40) }).returning();
    const [x] = await base.db.insert(s.decisions).values({
      passageId: p!.id, filId: 'f-c1', messageGmail: 'm-c1', versionRouteur: 'v-test', route: 'flux_1_C', routeAujourdhui: 'flux_1_C', codeMessage: 'T2', actions: ['F1'],
      motif: 'm', regle: '§4', urgente: false, numeroRetenu: null, numerosExtraits: [], demandeurHache: C, dossierId: d!.id, decideLe: il(41),
    }).returning();
    await base.db.insert(s.tickets).values({ passageId: p!.id, decisionId: x!.id, commande: '#15600', codeAction: 'F1', ticketFuturlog: '106800', statut: 'cree', dossierId: d!.id, creeLe: il(41) });
    const maintenant = new Date();
    const ouverts = async () => (await requeteListeDossiers(base.db, { flux: null, etat: 'ouverts' }, maintenant, 100, 0)).map((l) => l.id);
    const clos = async () => (await requeteListeDossiers(base.db, { flux: null, etat: 'clos' }, maintenant, 100, 0)).map((l) => l.id);
    const derniers = async () => (await requeteDerniersClients(base.db, maintenant, 100)).find((l) => l.empreinte === C)?.ouverts;
    await base.db.insert(s.dossiersFils).values({ dossierId: d!.id, filId: 'f-c1' });
    // Relecture des fils (store/dernier-auteur.ts) : le fil HUMAIN de ce dossier reste candidat tant que la réclamation est ouverte.
    const relus = async () => filsARelire(base.db, [{ id: 'f-c1', historyId: '7' }], 10, maintenant);
    assert.deepEqual([(await ouverts()).includes(d!.id), (await clos()).includes(d!.id), await derniers(), await relus()], [true, false, 1, ['f-c1']]);
    await base.sql`insert into mails_futurlog (dossier_id, ticket_futurlog, statut, message_gmail, recu_le) values (${d!.id}, '106800', 'resolue', 'mf-c1', ${il(39).toISOString()}::timestamptz)`;
    assert.deepEqual([(await ouverts()).includes(d!.id), (await clos()).includes(d!.id), await derniers(), await relus()], [false, true, 0, []]);
  });

  it('jointure par empreintes : deux adresses d\'un même client réunissent leurs dossiers', async () => {
    const l = lecteurSql(base.db);
    assert.deepEqual((await clientParEmpreintes(l, [A1, A2])).map((d) => d.id).sort(), [ids.a1, ids.a2, ids.a3].sort());
    assert.deepEqual((await clientParEmpreintes(l, [A1])).map((d) => d.id), [ids.a1]);
    assert.deepEqual(await clientParEmpreintes(l, [VIDE]), []);
  });
});

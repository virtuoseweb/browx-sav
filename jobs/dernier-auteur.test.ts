// Lot E1 : auteur du dernier message d'un fil, réponse tapée dans Gmail. Vrai executerPassage, vrai stockageReel, base Postgres jetable
// (SAV_TEST_DATABASE_URL, déjà migrée ; sans elle, ignoré), vraie référence « À vous de répondre » (application/lib/demandes-base.ts). Seuls
// Gmail, Shopify, Futurlog et les classifieurs sont simulés (aucun appel réel, adresses example.test). Le faux Gmail répond à la requête comme
// une recherche par message : `in:inbox after:t` rend les fils dont un message INBOX est postérieur à t, `in:sent after:t` ceux dont un message
// SENT l'est ; le historyId d'un fil change à chaque message (sémantique réelle de Gmail non mesurée ici : élément de suivi du lot).
// Cas : (a) cliente en dernier (et un brouillon après elle), (b) envoi du service, (c) envoi manuel de l'application, (d) réponse tapée dans
// Gmail, (e) Gmail puis nouveau message de la cliente, (f) envoi incertain puis réponse Gmail, (g) réponse Gmail AVANT la première lecture du
// passage (elle compte : arbitrage S2), (h) demande close répondue dans Gmail, (i) e-mail ignoré (publicité) répondu dans Gmail.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const { ouvrir } = await import('../store/db.ts');
const s = await import('../store/schema.ts');
const { decoderFil } = await import('../connectors/gmail.ts');
const { executerPassage, stockageReel } = await import('./passage.ts');
const { RELECTURE_MAX } = await import('../store/dernier-auteur.ts');
const demandes = await import('../application/lib/demandes-base.ts');
const { requeteExceptions } = await import('../store/tableau.ts');

const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const BOITE = 'sav@boite.test';
const b64 = (t: string) => Buffer.from(t, 'utf8').toString('base64url');
type Brut = { id: string; labelIds: string[]; internalDate: string; payload: unknown };
const message = (id: string, de: string, labels: string[], le: number, texte = 'Bonjour, voici ma demande, merci de me répondre rapidement.', objet = 'Ma demande'): Brut => ({
  id, labelIds: labels, internalDate: String(le),
  payload: {
    mimeType: 'text/plain', body: { data: b64(texte) },
    headers: [{ name: 'From', value: de }, { name: 'To', value: BOITE }, { name: 'Subject', value: objet }, { name: 'Message-ID', value: `<${id}@exemple.test>` }],
  },
});
const cliente = (id: string, le: number, n: string) => message(id, `Cliente ${n} <cliente-${n}@example.test>`, ['INBOX'], le);
const equipe = (id: string, le: number) => message(id, `SAV <${BOITE}>`, ['SENT'], le, 'Bonjour, nous avons bien reçu votre message.');

let gmail: Record<string, Brut[]> = {};
const enPanne = new Set<string>();
const listes: string[] = [];
const fil = (id: string) => ({ id, historyId: String(100 + gmail[id]!.length), messages: gmail[id]! });
const sources = {
  async listerFils(q: string) {
    listes.push(q.replace(/\d+/, 't'));
    const m = /^in:(inbox|sent) after:(\d+)$/.exec(q);
    assert.ok(m, `requête inattendue : ${q}`);
    const label = m[1] === 'inbox' ? 'INBOX' : 'SENT';
    return Object.keys(gmail).filter((id) => gmail[id]!.some((x) => x.labelIds.includes(label) && Number(x.internalDate) > Number(m[2]) * 1000))
      .map((id) => ({ id, historyId: fil(id).historyId }));
  },
  async lireFil(id: string) {
    if (enPanne.has(id)) throw new Error('lecture simulée en échec');
    return decoderFil(fil(id) as never);
  },
  lireExpeditions: async () => [],
  commandeParNom: async () => null,
  commandesDuClient: async () => [],
  // Refus définitif des deux classifieurs : exception classification_absente, une demande « À vous de répondre » sans aucune lecture de plus.
  classifierA: async () => ({ ok: false, modele: 'faux', erreur: { motif: 'refus', detail: '', transitoire: false, fatale: false }, usage: { inputTokens: 0, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0 } }),
  classifierB: async () => ({ ok: false, modele: 'faux', erreur: { motif: 'refus', detail: '', transitoire: false, fatale: false }, usage: { inputTokens: 0, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0 } }),
} as never;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('lot E1 : auteur du dernier message et réponse tapée dans Gmail (Postgres réel jetable)', { skip: URL_BASE === undefined ? 'SAV_TEST_DATABASE_URL absente : base jetable requise' : false }, () => {
  let base: ReturnType<typeof ouvrir>;
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate passages, fils, decisions, envois, envois_manuels, ecartes, dossiers, dossiers_fils, exceptions_traitees, journal_reglages restart identity cascade`;
    gmail = {};
    enPanne.clear();
    listes.length = 0;
  });

  const passer = async (curseur: string | null, o: { plafond?: number; rejeu?: number } = {}) => {
    const [p] = await base.sql`insert into passages (statut, mode) values ('en_cours', 'ombre') returning id`;
    return executerPassage(sources, stockageReel(base.db), {
      boite: BOITE, maintenant: new Date(), curseur, passageId: p!.id, passage: null, versionRouteur: o.rejeu ? 'v-rejeu' : 'v', journal: () => {},
      plafond: o.plafond, rejeu: o.rejeu ?? null,
    });
  };
  const auteurs = async () => Object.fromEntries((await base.sql`select id, dernier_auteur from fils order by id`).map((l) => [l.id, l.dernier_auteur]));
  const dossierDe = async (filId: string) => Number((await base.sql`select dossier_id from dossiers_fils where fil_id = ${filId}`)[0]!.dossier_id);
  const groupes = async () => {
    const lignes = await base.db.select({
      id: s.dossiers.id, groupe: demandes.groupeEnBase(new Date()), exceptionEnAttente: demandes.exceptionEnAttenteEnBase, close: demandes.closeEnBase(new Date()),
      derniereMarquee: demandes.derniereMarqueeEnBase, prise: demandes.priseEnBase, reponseDepuis: demandes.reponseDepuisEnBase, envoiIncertain: demandes.envoiIncertainEnBase,
      repondueDansGmail: demandes.repondueDansGmailEnBase,
    }).from(s.dossiers);
    const parFil: Record<string, string> = {};
    for (const l of lignes) {
      // SQL et fonction disent la même chose, demande par demande.
      assert.equal(demandes.groupeDemande({ ...l, close: Boolean(l.close), envoiIncertain: Boolean(l.envoiIncertain), repondueDansGmail: Boolean(l.repondueDansGmail) }), l.groupe);
      const [f] = await base.sql`select fil_id from dossiers_fils where dossier_id = ${l.id}`;
      parFil[f!.fil_id as string] = l.groupe;
    }
    return parFil;
  };

  it('cas (a) à (h) : auteur écrit par le passage, réponse Gmail seule revue par la relecture, groupes et compte « À vous » justes', async () => {
    const t0 = Date.now() - 2 * 3_600_000;
    for (const n of ['a', 'b', 'c', 'd', 'e', 'f', 'h']) gmail[n] = [cliente(`${n}1`, t0, n)];
    // (a) un brouillon de la boîte après le message de la cliente : pas un message, l'auteur reste la cliente.
    gmail.a!.push(message('a-brouillon', `SAV <${BOITE}>`, ['DRAFT'], t0 + 1000, 'Brouillon en cours'));
    gmail.i = [message('i1', 'Promo <promo@example.test>', ['INBOX'], t0, 'Offre du jour', '[SPAM] Offre')];
    gmail.g = [cliente('g1', t0, 'g'), equipe('g2', t0 + 1_800_000)];
    const p1 = await passer(null);
    assert.equal(p1.comptes.decisions, 9, JSON.stringify(p1.comptes));
    const routes = await base.sql`select distinct route_aujourdhui from decisions where fil_id <> 'i'`;
    assert.deepEqual(routes.map((r) => r.route_aujourdhui), ['exception'], 'prémisse : huit demandes « À vous de répondre »');
    // (g) : l'équipe a répondu dans Gmail avant que le passage lise le message ; il décide l'exception du fil humain, datée de sa lecture.
    const [dg] = await base.sql`select motif from decisions where fil_id = 'g'`;
    assert.equal(dg!.motif, 'fil_humain');
    assert.notEqual((await base.sql`select route_aujourdhui from decisions where fil_id = 'i'`)[0]!.route_aujourdhui, 'exception', 'prémisse : (i) sans exception');
    assert.deepEqual(await auteurs(), { a: 'cliente', b: 'cliente', c: 'cliente', d: 'cliente', e: 'cliente', f: 'cliente', h: 'cliente', i: 'cliente', g: 'equipe' });
    const d0 = Math.ceil(Number((await base.sql`select extract(epoch from max(decide_le)) * 1000 as m from decisions`)[0]!.m));
    await pause(30);
    // Après la décision : (b) l'envoi du service, (c) l'envoi manuel de l'application, (d) (e) (f) (h) une réponse tapée dans Gmail.
    for (const n of ['b', 'c', 'd', 'e', 'f', 'h', 'i']) gmail[n]!.push(equipe(`${n}2`, d0 + 5));
    const [p] = await base.sql`select id from passages order by id limit 1`;
    const [db] = await base.sql`select id from decisions where fil_id = 'b'`;
    await base.db.insert(s.envois).values({
      passageId: p!.id, decisionId: db!.id, filId: 'b', messageGmail: 'b1', codeMessage: 'T1', modele: 'T1', messageId: '<auto-b@boite.test>', statut: 'envoye',
      gmailMessageId: 'b2', dossierId: await dossierDe('b'), creeLe: new Date(d0 + 5), envoyeLe: new Date(d0 + 5),
    });
    await base.db.insert(s.envoisManuels).values({
      filId: 'c', dossierId: await dossierDe('c'), auteur: 'equipe@example.test', messageGmail: 'c1', demandeurHache: 'h', empreinte: 'e', messageId: '<manuel-c@boite.test>',
      statut: 'envoye', gmailMessageId: 'c2', creeLe: new Date(d0 + 5), envoyeLe: new Date(d0 + 5),
    });
    await base.db.insert(s.envoisManuels).values({
      filId: 'f', dossierId: await dossierDe('f'), auteur: 'equipe@example.test', messageGmail: 'f1', demandeurHache: 'h', empreinte: 'e', messageId: '<manuel-f@boite.test>',
      statut: 'ambigu', creeLe: new Date(d0 + 5),
    });
    await base.sql`update dossiers set clos_le = now() where id = ${await dossierDe('h')}`;
    // (e) puis la cliente récrit.
    gmail.e!.push(cliente('e3', d0 + 10, 'e'));
    await pause(30);
    // Un rejeu lit ces fils (fenêtre d'un jour) mais n'écrit aucun auteur.
    await passer(null, { rejeu: 1 });
    assert.deepEqual(await auteurs(), { a: 'cliente', b: 'cliente', c: 'cliente', d: 'cliente', e: 'cliente', f: 'cliente', h: 'cliente', i: 'cliente', g: 'equipe' }, 'rejeu : rien écrit');
    const p2 = await passer(p1.curseur);
    assert.deepEqual(listes.slice(-2), ['in:inbox after:t', 'in:sent after:t']);
    assert.equal(p2.comptes.fils_listes, 1, 'seul le fil où la cliente a récrit est dans la liste in:inbox');
    assert.equal(p2.comptes.relecture_reponse_equipe, 4, `b, c, d, f relus ; h (demande close), i (sans exception) et e (déjà listé) non : ${JSON.stringify(p2.comptes)}`);
    assert.deepEqual(await auteurs(), { a: 'cliente', b: 'service', c: 'service', d: 'equipe', e: 'cliente', f: 'equipe', h: 'cliente', i: 'cliente', g: 'equipe' });
    const etats = Object.fromEntries((await base.sql`select id, etat from fils`).map((l) => [l.id, l.etat]));
    assert.equal(etats.d, 'HUMAIN', 'la relecture passe par le chemin ordinaire (deja_decide) : le fil répondu dans Gmail devient HUMAIN');
    const g = await groupes();
    // (h) : close, non relue, son exception en attente la garde « À vous » (règle d'avant le lot, inchangée).
    // (g) : la réponse précède decide_le (heure de lecture) mais suit le message de la cliente sur ce fil : elle compte (arbitrage S2).
    assert.deepEqual(g, { a: 'aVous', b: 'service', c: 'service', d: 'service', e: 'aVous', f: 'aVous', g: 'service', h: 'aVous', i: 'service' });
    assert.equal(await demandes.compterAVousDeRepondre(base.db, new Date()), 4, 'a, e, f, h');
    // La décision de (d) reste dans les exceptions de l'administration jusqu'au geste « C'est réglé » (suiteEnBase inchangé).
    const aTraiter = await requeteExceptions(base.db, null, null, 100, 'a_traiter');
    assert.ok(aTraiter.some((x: { filId: string }) => x.filId === 'd'), 'd reste à traiter dans /exceptions');
    // La page de (d) : la date de la réponse ; celle de (e) : rien (la cliente a récrit depuis).
    assert.equal((await demandes.faitsDeLaDemande(base.db, await dossierDe('d'), new Date()))?.reponseGmailLe?.getTime(), d0 + 5);
    assert.equal((await demandes.faitsDeLaDemande(base.db, await dossierDe('e'), new Date()))?.reponseGmailLe, null);
    // Aucun texte ni adresse dans `fils` : identifiants, codes, dates.
    for (const l of await base.sql`select row_to_json(f)::text as t from fils f`) {
      assert.doesNotMatch(l.t as string, /@|Bonjour|demande|reçu/, l.t as string);
    }
    // Un passage de plus, sans rien de nouveau : rien n'est relu (historyId gardé), l'auteur reste.
    const p3 = await passer(p2.curseur);
    assert.equal(p3.comptes.relecture_reponse_equipe, undefined, JSON.stringify(p3.comptes));
    assert.equal((await auteurs()).d, 'equipe');
  });

  it('auteur périmé : (h) lecture impossible après une réponse Gmail, (i) nouveau message de la cliente lu après elle : « À vous »', async () => {
    const t0 = Date.now() - 2 * 3_600_000;
    gmail.h = [cliente('h1', t0, 'h')];
    gmail.i = [cliente('i1', t0, 'i')];
    const p1 = await passer(null);
    assert.equal(p1.comptes.decisions, 2, JSON.stringify(p1.comptes));
    const d0 = Math.ceil(Number((await base.sql`select extract(epoch from max(decide_le)) * 1000 as m from decisions`)[0]!.m));
    for (const n of ['h', 'i']) gmail[n]!.push(equipe(`${n}2`, d0 + 5));
    await pause(30);
    const p2 = await passer(p1.curseur);
    assert.equal(p2.comptes.relecture_reponse_equipe, 2, JSON.stringify(p2.comptes));
    assert.deepEqual(await groupes(), { h: 'service', i: 'service' }, 'prémisse : les deux demandes répondues dans Gmail');
    // La cliente récrit sur les deux fils ; (h) ne se lit plus (trois passages en échec : lecture_impossible), (i) se lit.
    await pause(30);
    for (const n of ['h', 'i']) gmail[n]!.push(cliente(`${n}3`, Date.now(), n));
    enPanne.add('h');
    for (let k = 0; k < 3; k += 1) await passer(p2.curseur);
    const [dh] = await base.sql`select motif, message_gmail from decisions where fil_id = 'h' order by id desc limit 1`;
    assert.equal(dh!.motif, 'lecture_impossible', 'prémisse : décision sans lecture du fil');
    assert.match(dh!.message_gmail as string, /^fil:h:/);
    assert.equal((await base.sql`select count(*)::int as n from dossiers`)[0]!.n, 2, 'la décision rejoint la même demande');
    assert.equal(((await auteurs()) as Record<string, string>).h, 'equipe', 'prémisse : l\'auteur relevé de (h) est périmé');
    assert.equal(((await auteurs()) as Record<string, string>).i, 'cliente');
    assert.deepEqual(await groupes(), { h: 'aVous', i: 'aVous' });
    assert.equal(await demandes.compterAVousDeRepondre(base.db, new Date()), 2);
    assert.equal((await demandes.faitsDeLaDemande(base.db, await dossierDe('h'), new Date()))?.reponseGmailLe, null);
  });

  it(`relecture bornée : au plus RELECTURE_MAX (${RELECTURE_MAX}) fils, et jamais au-delà du plafond du passage ; rien en rejeu`, async () => {
    // Messages de la cliente plus anciens que la fenêtre du rejeu (1 jour) : seule la liste in:sent les revoit.
    const t0 = Date.now() - 3 * 86_400_000;
    const n = RELECTURE_MAX + 2;
    for (let i = 0; i < n; i += 1) gmail[`r${i}`] = [cliente(`r${i}-1`, t0, `r${i}`)];
    const p1 = await passer(new Date(t0 - 3_600_000).toISOString());
    assert.equal(p1.comptes.decisions, n);
    const d0 = Math.ceil(Number((await base.sql`select extract(epoch from max(decide_le)) * 1000 as m from decisions`)[0]!.m));
    for (let i = 0; i < n; i += 1) gmail[`r${i}`]!.push(equipe(`r${i}-2`, d0 + 5));
    await pause(30);
    const rejeu = await passer(null, { rejeu: 1 });
    assert.equal(rejeu.comptes.fils_listes, 0, 'prémisse : la liste in:inbox du rejeu ne voit aucun de ces fils');
    assert.equal(rejeu.comptes.relecture_reponse_equipe, undefined, 'rejeu : aucune relecture');
    assert.equal(Object.values(await auteurs()).filter((a) => a === 'equipe').length, 0, 'rejeu : aucun auteur écrit');
    const p2 = await passer(p1.curseur);
    assert.equal(p2.comptes.relecture_reponse_equipe, RELECTURE_MAX, `${n} fils répondus, ${RELECTURE_MAX} relus : ${JSON.stringify(p2.comptes)}`);
    assert.equal(Object.values(await auteurs()).filter((a) => a === 'equipe').length, RELECTURE_MAX);
    const petit = await passer(p1.curseur, { plafond: 1 });
    assert.equal(petit.comptes.relecture_reponse_equipe, 1, `deux restent, plafond 1 : un seul relu ${JSON.stringify(petit.comptes)}`);
    assert.equal(Object.values(await auteurs()).filter((a) => a === 'equipe').length, RELECTURE_MAX + 1);
  });
});

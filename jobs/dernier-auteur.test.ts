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

const { ouvrir, requeteRemplacerEnvoiAuto } = await import('../store/db.ts');
const s = await import('../store/schema.ts');
const { decoderFil } = await import('../connectors/gmail.ts');
const { executerPassage, stockageReel } = await import('./passage.ts');
const { RELECTURE_MAX, SUFFIXE_REPRISE, filsReprisEnAttente } = await import('../store/dernier-auteur.ts');
const demandes = await import('../application/lib/demandes-base.ts');
const { requeteExceptions } = await import('../store/tableau.ts');

const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const BOITE = 'sav@boite.test';
const b64 = (t: string) => Buffer.from(t, 'utf8').toString('base64url');
type Brut = { id: string; labelIds: string[]; internalDate: string; payload: unknown };
const message = (id: string, de: string, labels: string[], le: number, texte = 'Bonjour, voici ma demande, merci de me répondre rapidement.', objet = 'Ma demande', a = BOITE, entetes: { name: string; value: string }[] = []): Brut => ({
  id, labelIds: labels, internalDate: String(le),
  payload: {
    mimeType: 'text/plain', body: { data: b64(texte) },
    headers: [{ name: 'From', value: de }, { name: 'To', value: a }, { name: 'Subject', value: objet }, { name: 'Message-ID', value: `<${id}@exemple.test>` }, ...entetes],
  },
});
const cliente = (id: string, le: number, n: string) => message(id, `Cliente ${n} <cliente-${n}@example.test>`, ['INBOX'], le);
// Réponse tapée dans Gmail : de la boîte (SENT), adressée à la cliente `n` du fil (sinon `a`, pour un transfert ou un message boîte vers boîte).
const equipe = (id: string, le: number, n: string, a = `Cliente ${n} <cliente-${n}@example.test>`) =>
  message(id, `SAV <${BOITE}>`, ['SENT'], le, 'Bonjour, nous avons bien reçu votre message.', 'Ma demande', a);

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

  const passer = async (curseur: string | null, o: { plafond?: number; rejeu?: number; filsManuels?: Map<string, 'ambigu' | 'prevu'> } = {}) => {
    const [p] = await base.sql`insert into passages (statut, mode) values ('en_cours', 'ombre') returning id`;
    return executerPassage(sources, stockageReel(base.db), {
      boite: BOITE, maintenant: new Date(), curseur, passageId: p!.id, passage: null, versionRouteur: o.rejeu ? 'v-rejeu' : 'v', journal: () => {},
      plafond: o.plafond, rejeu: o.rejeu ?? null, filsManuels: o.filsManuels,
    });
  };
  const auteurs = async () => Object.fromEntries((await base.sql`select id, dernier_auteur from fils order by id`).map((l) => [l.id, l.dernier_auteur]));
  const dossierDe = async (filId: string) => Number((await base.sql`select dossier_id from dossiers_fils where fil_id = ${filId}`)[0]!.dossier_id);
  const groupes = async () => {
    const lignes = await base.db.select({
      id: s.dossiers.id, groupe: demandes.groupeEnBase(new Date()), exceptionEnAttente: demandes.exceptionEnAttenteEnBase, close: demandes.closeEnBase(new Date()),
      derniereMarquee: demandes.derniereMarqueeEnBase, prise: demandes.priseEnBase, reponseDepuis: demandes.reponseDepuisEnBase, envoiIncertain: demandes.envoiIncertainEnBase,
      repondueDansGmail: demandes.repondueDansGmailEnBase, reponsePrevueEnAttente: demandes.reponsePrevueEnAttenteEnBase, ombreTraite: demandes.ombreTraiteEnBase,
      serviceEnvoiDepuis: demandes.serviceEnvoiDepuisEnBase, ticketService: demandes.ticketServiceEnBase, derniereAttente: demandes.derniereDecisionAttenteEnBase,
      gesteEnAttente: demandes.gesteEnAttenteEnBase, repondueAvantLecture: demandes.repondueAvantLectureEnBase, merciEnDernier: demandes.merciEnDernierEnBase, serviceARepondu: demandes.serviceARepondu,
    }).from(s.dossiers);
    const parFil: Record<string, string> = {};
    for (const l of lignes) {
      // SQL et fonction disent la même chose, demande par demande.
      assert.equal(demandes.groupeDemande({ ...l, close: Boolean(l.close), envoiIncertain: Boolean(l.envoiIncertain), repondueDansGmail: Boolean(l.repondueDansGmail), reponsePrevueEnAttente: Boolean(l.reponsePrevueEnAttente), ombreTraite: Boolean(l.ombreTraite), serviceEnvoiDepuis: Boolean(l.serviceEnvoiDepuis), ticketService: Boolean(l.ticketService), derniereAttente: Boolean(l.derniereAttente) }), l.groupe);
      const [f] = await base.sql`select fil_id from dossiers_fils where dossier_id = ${l.id}`;
      parFil[f!.fil_id as string] = l.groupe;
    }
    return parFil;
  };

  it('ACTUALISER-TRAITE-1223 : une demande déjà rejouée ne revient que sur clic ; jamais si l\'équipe a répondu ou l\'a traitée', async () => {
    const t0 = Date.now() - 2 * 3_600_000;
    for (const n of ['a', 'b', 'c']) gmail[n] = [cliente(`${n}1`, t0, n)];
    await passer(null);
    const attente = async (demande?: string[]) => (await filsReprisEnAttente(base.db, 50, new Date(), demande)).sort();
    assert.deepEqual(await attente(), ['a', 'b', 'c'], 'prémisse : trois demandes en attente');
    await base.sql`update decisions set version_routeur = version_routeur || ${SUFFIXE_REPRISE}`;
    assert.deepEqual(await attente(), []);
    assert.deepEqual([await attente([]), await attente(['b']), await attente(['a', 'b'])], [[], ['b'], ['a', 'b']]);
    // L'équipe marque (a) « Traité » ; (b) a une réponse déjà partie du service : un clic ne les rejoue pas.
    await base.sql`insert into exceptions_traitees (decision_id, traitee_par) select id, 'equipe@example.test' from decisions where fil_id = 'a'`;
    const [db] = await base.sql`select id, passage_id from decisions where fil_id = 'b'`;
    await base.db.insert(s.envois).values({
      passageId: db!.passage_id, decisionId: db!.id, filId: 'b', messageGmail: 'b1', codeMessage: 'T1', modele: 'T1', messageId: '<auto-b@boite.test>', statut: 'planifie', dossierId: await dossierDe('b'),
    });
    assert.deepEqual(await attente(['a', 'b', 'c']), ['c']);
    // REPONSE-REMPLACEE-1223 : l'équipe répond avant le départ : la ligne planifiée s'annule ; une ligne prise par un passage reste.
    await requeteRemplacerEnvoiAuto(base.db, 'b');
    assert.deepEqual((await base.sql`select statut, detail from envois where fil_id = 'b'`).map((l) => [l.statut, l.detail]), [['annule', 'remplace_equipe']]);
    await base.sql`update envois set statut = 'prevu', detail = null where fil_id = 'b'`;
    await requeteRemplacerEnvoiAuto(base.db, 'b');
    assert.equal((await base.sql`select statut from envois where fil_id = 'b'`)[0]!.statut, 'prevu');
  });

  it('SPAM-REPOND-1225 : message sorti du Spam et laissé à l\'équipe par l\'ancienne règle : repris comme les autres, par le passage et par « Actualiser »', async () => {
    const t0 = Date.now() - 2 * 3_600_000;
    for (const n of ['a', 'b', 'c']) gmail[n] = [cliente(`${n}1`, t0, n)];
    await passer(null);
    await base.sql`update fils set etat = 'HUMAIN' where id in ('b', 'c')`;
    await base.sql`update decisions set motif = 'spam_ancien' where fil_id in ('a', 'b')`;
    const attente = async (demande?: string[]) => (await filsReprisEnAttente(base.db, 50, new Date(), demande)).sort();
    assert.deepEqual([await attente(), await attente(['a', 'b', 'c'])], [['a', 'b', 'c'], ['a', 'b', 'c']]);
  });

  it('cas (a) à (h) : auteur écrit par le passage, réponse Gmail seule revue par la relecture, groupes et compte « À vous » justes', async () => {
    const t0 = Date.now() - 2 * 3_600_000;
    for (const n of ['a', 'b', 'c', 'd', 'e', 'f', 'h']) gmail[n] = [cliente(`${n}1`, t0, n)];
    // (a) un brouillon de la boîte après le message de la cliente : pas un message, l'auteur reste la cliente.
    gmail.a!.push(message('a-brouillon', `SAV <${BOITE}>`, ['DRAFT'], t0 + 1000, 'Brouillon en cours'));
    gmail.i = [message('i1', 'Promo <promo@example.test>', ['INBOX'], t0, 'Offre du jour', '[SPAM] Offre')];
    gmail.g = [cliente('g1', t0, 'g'), equipe('g2', t0 + 1_800_000, 'g')];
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
    for (const n of ['b', 'c', 'd', 'e', 'f', 'h', 'i']) gmail[n]!.push(equipe(`${n}2`, d0 + 5, n));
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
    assert.deepEqual(g, { a: 'aVous', b: 'traitees', c: 'attente', d: 'attente', e: 'aVous', f: 'aVous', g: 'attente', h: 'aVous', i: 'autre' });
    assert.equal(await demandes.compterAVousDeRepondre(base.db, new Date()), 4, 'a, e, f, h');
    // Accueil : la même référence, la demande répondue dans Gmail (d) n'y est plus.
    const accueil = (await demandes.requeteAVousAccueil(base.db, new Date(), 501)).map((l) => l.dossier).sort((x, y) => x - y);
    assert.deepEqual(accueil, (await Promise.all(['a', 'e', 'f', 'h'].map(dossierDe))).sort((x, y) => x - y));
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

  it('auteur périmé : (h) illisible après une réponse Gmail (inconnu dès le premier échec, puis lecture impossible), (i) nouveau message de la cliente lu après elle : « À vous »', async () => {
    const t0 = Date.now() - 2 * 3_600_000;
    gmail.h = [cliente('h1', t0, 'h')];
    gmail.i = [cliente('i1', t0, 'i')];
    const p1 = await passer(null);
    assert.equal(p1.comptes.decisions, 2, JSON.stringify(p1.comptes));
    const d0 = Math.ceil(Number((await base.sql`select extract(epoch from max(decide_le)) * 1000 as m from decisions`)[0]!.m));
    for (const n of ['h', 'i']) gmail[n]!.push(equipe(`${n}2`, d0 + 5, n));
    await pause(30);
    const p2 = await passer(p1.curseur);
    assert.equal(p2.comptes.relecture_reponse_equipe, 2, JSON.stringify(p2.comptes));
    assert.deepEqual(await groupes(), { h: 'attente', i: 'attente' }, 'prémisse : les deux demandes répondues dans Gmail');
    // La cliente récrit sur les deux fils ; (h) ne se lit plus (trois passages en échec : lecture_impossible), (i) se lit.
    await pause(30);
    for (const n of ['h', 'i']) gmail[n]!.push(cliente(`${n}3`, Date.now(), n));
    enPanne.add('h');
    // Constat 6 : dès le premier passage en échec, l'auteur de (h) est inconnu (relevé maintenant) et la demande revient « À vous ».
    const p3 = await passer(p2.curseur);
    assert.equal(p3.comptes.dernier_auteur_inconnu, 1, JSON.stringify(p3.comptes));
    assert.equal(((await auteurs()) as Record<string, string>).h, 'inconnu');
    assert.equal(Number((await base.sql`select count(*)::int as n from decisions where fil_id = 'h'`)[0]!.n), 1, 'prémisse : aucune décision de plus sur (h)');
    assert.deepEqual(await groupes(), { h: 'aVous', i: 'aVous' }, 'un seul passage en échec suffit');
    for (let k = 0; k < 2; k += 1) await passer(p2.curseur);
    const [dh] = await base.sql`select motif, message_gmail from decisions where fil_id = 'h' order by id desc limit 1`;
    assert.equal(dh!.motif, 'lecture_impossible', 'prémisse : décision sans lecture du fil');
    assert.match(dh!.message_gmail as string, /^fil:h:/);
    assert.equal((await base.sql`select count(*)::int as n from dossiers`)[0]!.n, 2, 'la décision rejoint la même demande');
    assert.equal(((await auteurs()) as Record<string, string>).h, 'inconnu');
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
    for (let i = 0; i < n; i += 1) gmail[`r${i}`]!.push(equipe(`r${i}-2`, d0 + 5, `r${i}`));
    await pause(30);
    const rejeu = await passer(null, { rejeu: 1 });
    assert.equal(rejeu.comptes.fils_listes, 0, 'prémisse : la liste in:inbox du rejeu ne voit aucun de ces fils');
    assert.equal(rejeu.comptes.relecture_reponse_equipe, undefined, 'rejeu : aucune relecture');
    assert.equal(Object.values(await auteurs()).filter((a) => a === 'equipe').length, 0, 'rejeu : aucun auteur écrit');
    // Ordre stable, auteur relevé le plus ancien d'abord, quel que soit l'ordre de la liste Gmail (ici r0 en tête) : r11 le plus ancien, r0 le plus récent.
    for (let i = 0; i < n; i += 1) await base.sql`update fils set dernier_auteur_releve_le = now() - make_interval(mins => ${i + 1}) where id = ${`r${i}`}`;
    await base.sql`update fils set dernier_auteur_releve_le = null where id = 'r0'`; // jamais relevé (fil d'avant le lot) : en tête
    const p2 = await passer(p1.curseur);
    assert.equal(p2.comptes.relecture_reponse_equipe, RELECTURE_MAX, `${n} fils répondus, ${RELECTURE_MAX} relus : ${JSON.stringify(p2.comptes)}`);
    const apres2 = await auteurs();
    assert.equal(Object.values(apres2).filter((a) => a === 'equipe').length, RELECTURE_MAX);
    assert.deepEqual([apres2.r0, apres2.r1, apres2.r2, apres2.r11, apres2.r3], ['equipe', 'cliente', 'cliente', 'equipe', 'equipe'], 'jamais relevé en tête ; les deux plus récemment relevés attendent');
    const petit = await passer(p1.curseur, { plafond: 1 });
    assert.equal(petit.comptes.relecture_reponse_equipe, 1, `deux restent, plafond 1 : un seul relu ${JSON.stringify(petit.comptes)}`);
    assert.equal(Object.values(await auteurs()).filter((a) => a === 'equipe').length, RELECTURE_MAX + 1);
    // Le dernier est relu à un passage suivant, curseur déjà au-delà de la réponse : la liste in:sent ne dépend pas du curseur.
    const suivant = await passer(new Date(Date.now() + 2 * 3_600_000).toISOString()); // moins le recouvrement d'une heure : encore dans le futur
    assert.equal(suivant.comptes.relecture_reponse_equipe, 1, JSON.stringify(suivant.comptes));
    assert.equal(Object.values(await auteurs()).filter((a) => a === 'equipe').length, n);
  });
  it('constats 3 et 4 : boîte vers boîte et transfert « inconnu », absence de la cliente ignorée, rebond « inconnu », répondeur de la boîte ignoré', async () => {
    const t0 = Date.now() - 2 * 3_600_000;
    for (const n of ['j', 'k', 'l', 'm', 'n', 'o']) gmail[n] = [cliente(`${n}1`, t0, n)];
    const p1 = await passer(null);
    assert.equal(p1.comptes.decisions, 6, JSON.stringify(p1.comptes));
    const d0 = Math.ceil(Number((await base.sql`select extract(epoch from max(decide_le)) * 1000 as m from decisions`)[0]!.m));
    gmail.j!.push(equipe('j2', d0 + 5, 'j', `SAV <${BOITE}>`)); // boîte vers boîte (note interne)
    gmail.k!.push(equipe('k2', d0 + 5, 'k', 'Transporteur <tiers@example.test>')); // transfert à un tiers
    for (const n of ['l', 'm', 'n']) gmail[n]!.push(equipe(`${n}2`, d0 + 5, n));
    // (l) : l'absence de la cliente répond à la réponse Gmail ; (m) : la réponse rebondit.
    gmail.l!.push(message('l3', 'Cliente l <cliente-l@example.test>', ['INBOX'], d0 + 10, 'Je suis absente jusqu\'au 20.', 'Absence', BOITE, [{ name: 'Auto-Submitted', value: 'auto-replied' }]));
    // (o) : répondeur de la boîte SAV (absence Workspace), adressé à la cliente : pas une réponse de l'équipe, la demande reste « À vous ».
    gmail.o!.push(message('o2', `SAV <${BOITE}>`, ['SENT'], d0 + 5, 'Nous sommes absents jusqu\'au 20.', 'Réponse automatique', 'Cliente o <cliente-o@example.test>', [{ name: 'Auto-Submitted', value: 'auto-replied' }]));
    gmail.m!.push(message('m3', 'Mail Delivery Subsystem <mailer-daemon@example.test>', ['INBOX'], d0 + 10, 'Message non remis.', 'Delivery Status Notification (Failure)'));
    await pause(30);
    const p2 = await passer(p1.curseur);
    assert.equal(p2.reussi, true, JSON.stringify(p2.comptes));
    assert.deepEqual(await auteurs(), { j: 'inconnu', k: 'inconnu', l: 'equipe', m: 'inconnu', n: 'equipe', o: 'cliente' });
    assert.deepEqual(await groupes(), { j: 'aVous', k: 'aVous', l: 'attente', m: 'aVous', n: 'attente', o: 'aVous' });
    assert.equal(await demandes.compterAVousDeRepondre(base.db, new Date()), 4);
  });

  it('constat 5 : relecture facultative, une lecture en échec n\'est qu\'un compte, et un fil relu ne retient jamais le curseur', async () => {
    const t0 = Date.now() - 2 * 3_600_000;
    for (const n of ['v', 'w']) gmail[n] = [cliente(`${n}1`, t0, n)];
    const p1 = await passer(null);
    assert.equal(p1.comptes.decisions, 2, JSON.stringify(p1.comptes));
    const d0 = Math.ceil(Number((await base.sql`select extract(epoch from max(decide_le)) * 1000 as m from decisions`)[0]!.m));
    for (const n of ['v', 'w']) gmail[n]!.push(equipe(`${n}2`, d0 + 5, n));
    // (w) : la cliente récrit, message classé hors de la boîte de réception (filtre) : seule la liste in:sent revoit ce fil ; un envoi manuel y attend.
    gmail.w!.push(message('w3', 'Cliente w <cliente-w@example.test>', [], d0 + 10));
    enPanne.add('v');
    await pause(30);
    for (let k = 0; k < 3; k += 1) {
      const avant = Date.now();
      const p = await passer(p1.curseur, { filsManuels: new Map([['w', 'prevu']]) });
      assert.equal(p.reussi, true, `passage ${k} : ${JSON.stringify(p.comptes)}`);
      assert.equal(p.comptes.relecture_lecture_en_echec, 1, JSON.stringify(p.comptes));
      assert.equal(p.comptes.erreur_lecture, undefined);
      assert.equal(p.comptes.message_manuel_en_attente, 1, 'prémisse : (w) relu, sauté pour son envoi manuel');
      assert.ok(Date.parse(p.curseur) >= avant, `curseur ${p.curseur} reculé (w3 : ${new Date(d0 + 10).toISOString()})`);
    }
    const motifs = (await base.sql`select motif from decisions where fil_id = 'v'`).map((l) => l.motif);
    assert.equal(motifs.includes('lecture_impossible'), false, JSON.stringify(motifs));
    assert.equal(Number((await base.sql`select echecs from fils where id = 'v'`)[0]!.echecs), 0);
    assert.equal(((await auteurs()) as Record<string, string>).v, 'inconnu', 'fil relu illisible : auteur inconnu (arbitrage E1-L2)');
    assert.equal((await groupes()).v, 'aVous');
  });
  it('E1-L2 : un budget entier de fils durablement illisibles ne bloque pas le suivant, répondu dans Gmail, relu au passage suivant', async () => {
    const t0 = Date.now() - 3 * 86_400_000;
    const n = RELECTURE_MAX + 1;
    const suivant = `x${RELECTURE_MAX}`;
    for (let i = 0; i < n; i += 1) gmail[`x${i}`] = [cliente(`x${i}-1`, t0, `x${i}`)];
    const p1 = await passer(new Date(t0 - 3_600_000).toISOString());
    assert.equal(p1.comptes.decisions, n);
    const d0 = Math.ceil(Number((await base.sql`select extract(epoch from max(decide_le)) * 1000 as m from decisions`)[0]!.m));
    for (let i = 0; i < n; i += 1) gmail[`x${i}`]!.push(equipe(`x${i}-2`, d0 + 5, `x${i}`));
    // `suivant` relevé le plus récemment : dernier dans l'ordre ; tous ceux d'avant ne se lisent plus.
    for (let i = 0; i < n; i += 1) await base.sql`update fils set dernier_auteur_releve_le = now() - make_interval(mins => ${n - i}) where id = ${`x${i}`}`;
    for (let i = 0; i < RELECTURE_MAX; i += 1) enPanne.add(`x${i}`);
    await pause(30);
    const p2 = await passer(p1.curseur);
    assert.equal(p2.reussi, true, JSON.stringify(p2.comptes));
    assert.equal(p2.comptes.relecture_lecture_en_echec, RELECTURE_MAX, JSON.stringify(p2.comptes));
    const a2 = await auteurs() as Record<string, string>;
    assert.equal(a2[suivant], 'cliente', 'prémisse : le suivant attend, budget épuisé');
    assert.equal(Object.values(a2).filter((a) => a === 'inconnu').length, RELECTURE_MAX, 'les illisibles : inconnu');
    const p3 = await passer(p2.curseur);
    assert.equal(p3.comptes.relecture_reponse_equipe, RELECTURE_MAX, JSON.stringify(p3.comptes));
    assert.equal(((await auteurs()) as Record<string, string>)[suivant], 'equipe', 'relu au passage suivant');
    assert.equal((await groupes() as Record<string, string>)[suivant], 'attente');
  });
});

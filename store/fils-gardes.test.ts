// Fils gardés en base (FILS-GARDES-1215) : écriture en clair, lecture, purge et collecte. La partie base tourne sur une vraie base Postgres jetable
// (SAV_TEST_DATABASE_URL, locale seulement, migrée ; sans elle cette partie est sautée).
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { FilGmail } from '../connectors/gmail.ts';
import { CLE_PURGE_FILS, compterFilsGardes, dateDePurge, filsNonLusEnBase, garderFils, lireFilsGardes, marquerLusEnBase, purgerFilsGardes, purgerFilsJournalise } from './fils-gardes.ts';
import { CLE_CURSEUR_COLLECTE, collecter, lireAvecReessais } from '../jobs/collecte.ts';
import { ouvrir } from './db.ts';
import { compterAbandonsRecents, filsAbandonnes, lireFilsAbandonnesRecents, lireReprisesOuvertes, prochainPassage } from './reprises-api.ts';
import { ErreurGmail } from '../connectors/gmail.ts';
import type { Base } from './db.ts';
import { lireFils, viderJetons } from '../application/lib/lecture-directe.ts';

const fil = (id: string, date: number, texte = 'Bonjour, où est mon colis ?'): FilGmail => ({
  id, historyId: '1',
  messages: [{ id: `m${id}`, labelIds: ['INBOX'], date, entetes: {}, de: { nom: 'Cliente', adresse: 'c@exemple.test' }, repondreA: null, a: [], objet: 'Colis', texte, piecesJointes: false }],
});

describe('fils gardés : sans base', () => {
  it('écriture impossible : rend 0, ne lève jamais', async () => {
    const piege = new Proxy({}, { get: () => { throw new Error('base indisponible'); } }) as never;
    assert.equal(await garderFils(piege, [fil('a', 1)]), 0);
  });
  it('réessais : un fil relu après deux échecs ; trois échecs : null, deux attentes croissantes', async () => {
    const attentes: number[] = [];
    let n = 0;
    const s = { lister: async () => [], lire: async () => { if (++n < 3) throw new Error('quota'); return fil('x', 1); }, attendre: async (ms: number) => { attentes.push(ms); } };
    assert.equal((await lireAvecReessais(s, 'x'))?.id, 'x');
    assert.deepEqual(attentes, [2000, 8000]);
    n = -10;
    assert.equal(await lireAvecReessais(s, 'x'), null);
  });
});

describe('reprises : prochain passage (sans base)', () => {
  it('11 h et 19 h 30 du dimanche au vendredi, heure de Paris', () => {
    assert.equal(prochainPassage(new Date('2026-12-15T10:05:00Z')).toISOString(), '2026-12-15T18:30:00.000Z'); // mardi 11 h 05 : 19 h 30
    assert.equal(prochainPassage(new Date('2026-12-15T19:45:00Z')).toISOString(), '2026-12-16T10:00:00.000Z'); // mardi soir : mercredi 11 h
    assert.equal(prochainPassage(new Date('2026-12-19T20:00:00Z')).toISOString(), '2026-12-20T10:00:00.000Z'); // samedi soir : dimanche 11 h (Brow.X, 2026-12-17)
    assert.equal(prochainPassage(new Date('2026-12-20T10:05:00Z')).toISOString(), '2026-12-20T18:30:00.000Z'); // dimanche 11 h 05 : dimanche 19 h 30
    assert.equal(prochainPassage(new Date('2026-07-04T18:00:00Z')).toISOString(), '2026-07-05T09:00:00.000Z'); // samedi d'été : dimanche 11 h (9 h UTC)
  });
});

describe('purge : date choisie (sans base)', () => {
  it('refuse une date invalide ou de moins de 30 jours', () => {
    const m = new Date('2026-12-15T12:00:00Z');
    assert.equal(dateDePurge('', m), 'date_invalide');
    assert.equal(dateDePurge('2026-02-30', m), 'date_invalide');
    assert.equal(dateDePurge('2026-11-20', m), 'date_recente');
    assert.deepEqual(dateDePurge('2026-11-01', m), new Date('2026-11-01T00:00:00Z'));
  });
});

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
let base: Base;

describe('fils gardés sur base réelle', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate fils_gardes, reprises_api`;
    await base.sql`delete from curseurs where cle = ${CLE_CURSEUR_COLLECTE}`;
  });
  after(async () => { await base.fermer(); });

  it('réunion du 21/12 : non lu d\'après les étiquettes gardées ; marqué lu, seule l\'étiquette UNREAD part, la date de lecture reste', async () => {
    const lu = new Date('2026-12-20T09:00:00Z');
    const f = fil('nonlu1', 10);
    f.messages[0]!.labelIds = ['INBOX', 'UNREAD'];
    f.messages.push({ ...f.messages[0]!, id: 'm2', labelIds: ['SENT'] });
    await garderFils(base.db, [f, fil('lu1', 10)], lu);
    assert.deepEqual(await filsNonLusEnBase(base.db, ['nonlu1', 'lu1', 'absent']), ['nonlu1']);
    assert.equal(await marquerLusEnBase(base.db, ['nonlu1', 'lu1', '../x']), 1);
    assert.deepEqual(await filsNonLusEnBase(base.db, ['nonlu1']), []);
    const relu = (await lireFilsGardes(base.db, ['nonlu1'])).get('nonlu1')!;
    assert.deepEqual(relu.fil.messages.map((m) => m.labelIds), [['INBOX'], ['SENT']]);
    assert.deepEqual(relu.fil.messages.map((m) => m.id), ['mnonlu1', 'm2'], 'ordre des messages gardé');
    assert.equal(relu.luLe.toISOString(), lu.toISOString());
    await base.sql`delete from fils_gardes where fil_id in ('nonlu1', 'lu1')`;
  });
  it('écrit en clair, relit, remplace par une lecture plus récente, jamais par une plus ancienne', async () => {
    const t0 = new Date('2026-12-15T10:00:00Z');
    assert.equal(await garderFils(base.db, [fil('f1', Date.parse('2026-12-14T09:00:00Z'))], t0), 1);
    const [brut] = await base.sql`select fil->'messages'->0->>'texte' as texte, messages from fils_gardes where fil_id = 'f1'`;
    assert.match(String(brut!.texte), /colis/);
    assert.equal(brut!.messages, 1);
    await garderFils(base.db, [fil('f1', Date.parse('2026-12-14T09:00:00Z'), 'nouveau')], new Date('2026-12-15T11:00:00Z'));
    await garderFils(base.db, [fil('f1', Date.parse('2026-12-14T09:00:00Z'), 'ancien')], new Date('2026-12-15T09:00:00Z'));
    const lu = await lireFilsGardes(base.db, ['f1', 'absent']);
    assert.equal(lu.get('f1')?.fil.messages[0]?.texte, 'nouveau');
    assert.equal(lu.has('absent'), false);
  });

  it('dossier : la base sert sans appeler Gmail ; « Actualiser » (forcer) relit Gmail et garde la nouvelle version', async () => {
    await garderFils(base.db, [fil('g1', 1000, 'version gardée')], new Date());
    const env = { GOOGLE_REFRESH_TOKEN: 'rt', GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 's' };
    const reel = globalThis.fetch;
    let lectures = 0;
    globalThis.fetch = (async (url: string | URL | Request) => {
      if (/token$/.test(String(url))) return new Response(JSON.stringify({ access_token: 'at', expires_in: 3600 }), { status: 200, headers: { 'content-type': 'application/json' } });
      lectures++;
      return new Response(JSON.stringify({ id: 'g1', historyId: '2', messages: [{ id: 'mg1', labelIds: ['INBOX'], internalDate: '2000',
        payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: 'Cliente <c@exemple.test>' }, { name: 'Subject', value: 'Colis' }], body: { data: Buffer.from('version relue').toString('base64url') } } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    try {
      viderJetons();
      const garde = { db: base.db, differer: () => {} };
      const r1 = await lireFils(env, ['g1'], { garde });
      assert.ok(r1.etat === 'ok');
      assert.equal(r1.valeur.fils[0]!.messages[0]!.texte, 'version gardée');
      assert.equal(lectures, 0);
      const r2 = await lireFils(env, ['g1'], { garde, forcer: true });
      assert.ok(r2.etat === 'ok');
      assert.equal(r2.valeur.fils[0]!.messages[0]!.texte, 'version relue');
      assert.equal(lectures, 1);
      assert.equal((await lireFilsGardes(base.db, ['g1'])).get('g1')?.fil.messages[0]?.texte, 'version relue');
      // ENVOI-VISIBLE-1228 : une réponse partie depuis la lecture gardée, même récente : la page relit Gmail tout de suite, une seule fois.
      await base.sql`update fils_gardes set lu_le = now() - interval '2 minutes' where fil_id = 'g1'`;
      await base.sql`insert into fils (id, etat) values ('g1', 'HUMAIN') on conflict (id) do nothing`;
      await base.sql`insert into envois_manuels (fil_id, auteur, message_gmail, demandeur_hache, empreinte, message_id, statut, envoye_le)
        values ('g1', 'equipe@exemple.test', 'mg1', ${'a'.repeat(64)}, ${'b'.repeat(64)}, '<g1@exemple.test>', 'envoye', now() - interval '1 minute')`;
      await lireFils(env, ['g1'], { garde });
      assert.equal(lectures, 2, 'relu avant d\'être montré');
      await lireFils(env, ['g1'], { garde });
      assert.equal(lectures, 2, 'la copie relue montre la réponse');
    } finally { globalThis.fetch = reel; await base.sql`delete from envois_manuels where fil_id = 'g1'`; await base.sql`delete from fils where id = 'g1'`; await base.sql`delete from fils_gardes where fil_id = 'g1'`; }
  });

  it('purge par date du dernier message : compte d’abord, ne retire que les plus anciens', async () => {
    await garderFils(base.db, [fil('vieux', Date.parse('2026-01-10T09:00:00Z')), fil('recent', Date.parse('2026-12-10T09:00:00Z'))]);
    const avant = new Date('2026-06-01T00:00:00Z');
    assert.equal((await compterFilsGardes(base.db, avant)).fils, 1);
    assert.equal(await purgerFilsGardes(base.db, avant), 1);
    const restes = (await base.sql`select fil_id from fils_gardes order by fil_id`).map((l) => l.fil_id);
    assert.deepEqual(restes, ['f1', 'recent']);
  });

  it('purge depuis l’écran : refus sans rien retirer, puis retrait journalisé', async () => {
    await garderFils(base.db, [fil('tres-vieux', Date.parse('2026-02-10T09:00:00Z'))]);
    const m = new Date('2026-12-15T12:00:00Z');
    const p = { auteur: 'admin@exemple.test', date: '2026-06-01', maintenant: m };
    assert.deepEqual(await purgerFilsJournalise(base.db, { ...p, role: 'equipe', confirme: true }), { refus: 'reserve_admin' });
    assert.deepEqual(await purgerFilsJournalise(base.db, { ...p, role: 'admin', confirme: false }), { refus: 'confirmation_requise' });
    assert.deepEqual(await purgerFilsJournalise(base.db, { ...p, role: 'admin', confirme: true, date: '2026-12-01' }), { refus: 'date_recente' });
    assert.equal((await compterFilsGardes(base.db, new Date('2026-06-01T00:00:00Z'))).fils, 1);
    assert.deepEqual(await purgerFilsJournalise(base.db, { ...p, role: 'admin', confirme: true }), { retires: 1 });
    const [j] = await base.sql`select avant, apres from journal_reglages where cle = ${CLE_PURGE_FILS} order by id desc limit 1`;
    assert.deepEqual([j!.avant, j!.apres], ['2026-06-01', '1']);
  });

  it('collecte : garde les fils listés, avance le curseur ; un échec garde le curseur (reprise à la collecte suivante)', async () => {
    const m = new Date('2026-12-15T12:00:00Z');
    const ok = { lister: async () => [{ id: 'c1' }, { id: 'c2' }], lire: async (id: string) => fil(id, Date.parse('2026-12-15T11:00:00Z')), attendre: async () => {} };
    const r = await collecter(base.db, ok, m);
    assert.deepEqual(r, { lus: 2, gardes: 2, echecs: 0, curseurAvance: true, traduits: 0, avis: 0 }); // sans traducteur : rien traduit
    const [c] = await base.sql`select valeur from curseurs where cle = ${CLE_CURSEUR_COLLECTE}`;
    assert.equal(c!.valeur, m.toISOString());
    let requete = '';
    const ko = { lister: async (q: string) => { requete = q; return [{ id: 'c3' }]; }, lire: async () => { throw new Error('quota'); }, attendre: async () => {} };
    const r2 = await collecter(base.db, ko, new Date('2026-12-15T12:20:00Z'));
    assert.deepEqual(r2, { lus: 1, gardes: 0, echecs: 1, curseurAvance: false, traduits: 0, avis: 0 });
    // Fenêtre : depuis le curseur moins la marge de 10 minutes.
    assert.match(requete, new RegExp(`after:${Math.floor((m.getTime() - 600_000) / 1000)}$`));
    const [c2] = await base.sql`select valeur from curseurs where cle = ${CLE_CURSEUR_COLLECTE}`;
    assert.equal(c2!.valeur, m.toISOString());
    // Le fil en échec est noté : un essai, prochain essai à la collecte suivante ; relu à la collecte d'après, même hors de la liste, puis fermé.
    const [r1] = await lireReprisesOuvertes(base.db, 'gmail');
    assert.deepEqual([r1!.objet, r1!.essais, r1!.code, r1!.prochainEssaiLe?.toISOString()], ['c3', 1, 'reseau', '2026-12-15T18:30:00.000Z']);
    await collecter(base.db, { ...ko, lister: async () => [] }, new Date('2026-12-15T12:40:00Z'));
    assert.equal((await lireReprisesOuvertes(base.db, 'gmail'))[0]!.essais, 2);
    const relus: string[] = [];
    await collecter(base.db, { lister: async () => [], lire: async (id: string) => { relus.push(id); return fil(id, Date.parse('2026-12-15T11:00:00Z')); }, attendre: async () => {} }, new Date('2026-12-15T13:00:00Z'));
    assert.deepEqual(relus, ['c3']);
    assert.equal((await lireReprisesOuvertes(base.db, 'gmail')).length, 0);
    // Fil supprimé dans Gmail (404) : abandonné tout de suite, sans réessai, et le curseur avance.
    const supprime = { lister: async () => [{ id: 'c9' }], lire: async () => { throw new ErreurGmail(404, 'absent', 'notFound'); }, attendre: async () => { throw new Error('aucune attente'); } };
    assert.equal((await collecter(base.db, supprime, new Date('2026-12-15T13:10:00Z'))).curseurAvance, true);
    assert.equal((await lireReprisesOuvertes(base.db, 'gmail')).length, 0);
    assert.deepEqual(await compterAbandonsRecents(base.db, new Date('2026-12-15T00:00:00Z')), [{ source: 'gmail', n: 1 }]);
    // La page ne le redemande plus à Gmail, et « Aujourd'hui » le nomme.
    assert.deepEqual([...await filsAbandonnes(base.db, ['c9', 'c3'])], ['c9']);
    assert.deepEqual(await lireFilsAbandonnesRecents(base.db, new Date('2026-12-15T00:00:00Z')), ['c9']);
    // Un fil toujours en échec ne fige pas le curseur : le premier échec le retient, ensuite la reprise porte le réessai.
    const toujours = { lister: async () => [{ id: 'c7' }], lire: async () => { throw new Error('x'); }, attendre: async () => {} };
    assert.equal((await collecter(base.db, toujours, new Date('2026-12-15T13:15:00Z'))).curseurAvance, false);
    assert.equal((await collecter(base.db, toujours, new Date('2026-12-15T13:16:00Z'))).curseurAvance, true);
    // Liste illisible : notée, la collecte s'arrête.
    await assert.rejects(collecter(base.db, { lister: async () => { throw new Error('x'); }, lire: async () => fil('z', 1), attendre: async () => {} }, new Date('2026-12-15T13:20:00Z')));
    assert.ok((await lireReprisesOuvertes(base.db, 'gmail')).some((r) => r.objet === 'liste'));
  });
});

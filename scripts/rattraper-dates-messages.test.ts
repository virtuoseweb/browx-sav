// Rattrapage des dates de dernier message (scripts/rattraper-dates-messages.ts), sur une base Postgres jetable (SAV_TEST_DATABASE_URL, déjà migrée ; sans elle,
// ignoré), avec Gmail SIMULÉ (aucun appel réel, adresses et noms inventés). --a-blanc n'écrit rien et compte ; --ecrire écrit auteur, date et relevé des seules
// conversations d'une demande ouverte sans date ; idempotent ; borné par --max ; une conversation illisible ou sans date n'est jamais inventée.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const { ouvrir } = await import('../store/db.ts');
const { decoderFil } = await import('../connectors/gmail.ts');
const { lireArguments, rattraperDates, MAX_ABSOLU } = await import('./rattraper-dates-messages.ts');

const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const BOITE = 'sav@boite.test';
const MAINTENANT = new Date('2026-11-15T10:00:00Z');
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
const message = (id: string, de: string, a: string, quand: string, texte = 'Bonjour, ou est mon colis ?', labels = ['INBOX']) => ({
  id, labelIds: labels, internalDate: String(Date.parse(quand)),
  payload: { mimeType: 'text/plain', body: { data: b64(texte) }, headers: [{ name: 'From', value: de }, { name: 'To', value: a }, { name: 'Subject', value: 'Mon colis' }, { name: 'Message-ID', value: `<${id}@exemple.test>` }] },
});
const cliente = (id: string, quand: string) => message(id, 'Cliente <cliente@exemple.test>', BOITE, quand);
const equipe = (id: string, quand: string) => message(id, `SAV <${BOITE}>`, 'Cliente <cliente@exemple.test>', quand, 'Bonjour, voici votre suivi.', ['SENT']);
const FILS: Record<string, unknown> = {
  lui: { id: 'lui', historyId: '1', messages: [cliente('l1', '2026-11-12T08:00:00Z')] },
  elle: { id: 'elle', historyId: '1', messages: [cliente('e1', '2026-11-12T08:00:00Z'), equipe('e2', '2026-11-13T08:16:00Z')] },
  vieux: { id: 'vieux', historyId: '1', messages: [cliente('v1', '2026-11-10T08:00:00Z')] },
  datee: { id: 'datee', historyId: '1', messages: [cliente('d1', '2026-11-11T08:00:00Z')] },
  close: { id: 'close', historyId: '1', messages: [cliente('c1', '2026-11-11T08:00:00Z')] },
};
const lectures: string[] = [];
const sources = { async lireFil(id: string) {
  lectures.push(id);
  if (id === 'perdu') throw new Error('Gmail : fil supprimé');
  return decoderFil(FILS[id] as never);
} };
const params = (o: Partial<{ ecrire: boolean; max: number }> = {}) => ({ ecrire: false, max: 50, boite: BOITE, ...o });

describe('arguments : --a-blanc par défaut, --ecrire explicite', () => {
  it('rien ne s\'écrit sans --ecrire ; les deux options s\'excluent ; --max borné', () => {
    assert.deepEqual(lireArguments([], { SAV_MAILBOX: BOITE }), { ecrire: false, max: 200, boite: BOITE });
    assert.deepEqual(lireArguments(['--a-blanc'], { SAV_MAILBOX: BOITE }), { ecrire: false, max: 200, boite: BOITE });
    assert.deepEqual(lireArguments(['--ecrire', '--max', '5'], { SAV_MAILBOX: BOITE }), { ecrire: true, max: 5, boite: BOITE });
    assert.equal(lireArguments(['--ecrire', '--a-blanc'], { SAV_MAILBOX: BOITE }), '--a-blanc et --ecrire s’excluent');
    assert.equal(lireArguments(['--max', '0'], { SAV_MAILBOX: BOITE }), 'valeur invalide pour --max');
    assert.equal(lireArguments(['--max', '99999'], { SAV_MAILBOX: BOITE }) !== 'valeur invalide pour --max' && (lireArguments(['--max', '99999'], { SAV_MAILBOX: BOITE }) as { max: number }).max, MAX_ABSOLU);
    assert.equal(lireArguments(['--forcer'], { SAV_MAILBOX: BOITE }), 'argument inconnu : --forcer');
    assert.equal(lireArguments([], {}), 'SAV_MAILBOX absente');
  });
});

describe('rattrapage des dates de messages (Postgres réel jetable)', { skip: URL_BASE === undefined ? 'SAV_TEST_DATABASE_URL absente : base jetable requise' : false }, () => {
  let base: ReturnType<typeof ouvrir>;
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  const etat = () => base.sql`select id, dernier_auteur, dernier_message_le, dernier_auteur_releve_le from fils order by id`;
  beforeEach(async () => {
    lectures.length = 0;
    await base.sql`truncate passages, fils, decisions, envois, envois_manuels, dossiers, dossiers_fils, exceptions_traitees, journal_reglages restart identity cascade`;
    const [p] = await base.sql`insert into passages (statut, mode) values ('reussi', 'ombre') returning id`;
    const dossier = async (fil: string, o: { clos?: boolean; maj?: string } = {}) => {
      await base.sql`insert into fils (id, etat) values (${fil}, 'AUTO')`;
      const [d] = await base.sql`insert into dossiers (etat, ouvert_le, maj_le, clos_le) values ('AUTO', ${o.maj ?? '2026-11-13T00:00:00Z'}, ${o.maj ?? '2026-11-13T00:00:00Z'}, ${o.clos ? '2026-11-14T00:00:00Z' : null}) returning id`;
      await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d!.id}, ${fil})`;
      return d!.id as number;
    };
    await dossier('lui', { maj: '2026-11-14T00:00:00Z' });
    // « elle » : exception en attente, l'équipe a répondu dans Gmail : « À vous de répondre » aujourd'hui, la réponse la ferait sortir.
    const de = await dossier('elle', { maj: '2026-11-13T12:00:00Z' });
    await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, decide_le)
      values (${p!.id}, 'elle', 'e1', 'v-test', 'exception', 'exception', '[]'::jsonb, 'fil_humain', '§test', false, ${de}, '2026-11-12T09:00:00Z')`;
    await dossier('vieux', { maj: '2026-09-01T00:00:00Z' }); // sans message depuis plus de 30 jours : close
    await dossier('perdu', { maj: '2026-11-12T00:00:00Z' });
    await dossier('close', { clos: true });
    await dossier('datee', { maj: '2026-11-13T00:00:00Z' });
    await base.sql`update fils set dernier_auteur = 'cliente', dernier_message_le = '2026-11-11T08:00:00Z', dernier_auteur_releve_le = '2026-11-11T09:00:00Z' where id = 'datee'`;
  });

  it('--a-blanc : lit, compte, n\'écrit rien (aucune ligne modifiée), dit combien de demandes sortiraient de « À vous de répondre »', async () => {
    const avant = await etat();
    const b = await rattraperDates(base.db, sources, params(), MAINTENANT);
    assert.deepEqual(await etat(), avant, 'aucune écriture');
    assert.equal(b.mode, 'a_blanc');
    assert.equal(b.cibles, 3, 'lui, elle, perdu : ouvertes et sans date ; ni close, ni vieux, ni déjà datée');
    assert.deepEqual(lectures.sort(), ['elle', 'lui', 'perdu']);
    assert.equal(b.fil_illisible, 1);
    assert.equal(b.erreurs, 0);
    assert.deepEqual([b.auteurs.cliente, b.auteurs.equipe], [1, 1]);
    assert.equal(b.datees, 2);
    assert.equal(b.ecrites, 0);
    assert.equal(b.sortiraient_de_a_vous, 1);
    assert.equal(b.onglets_avant.aVous, 1);
    assert.equal(b.onglets_apres, null, 'à blanc : rien n\'a bougé, pas de compte « après »');
  });

  it('--ecrire : auteur, date Gmail et relevé des seules conversations cibles ; la date du message, pas celle de la lecture ; idempotent', async () => {
    const b = await rattraperDates(base.db, sources, params({ ecrire: true }), MAINTENANT);
    assert.equal(b.ecrites, 2);
    // Le compte est pris AVANT l'écriture : le même chiffre qu'à blanc, et les onglets montrent la sortie réelle de « À vous de répondre ».
    assert.equal(b.sortiraient_de_a_vous, 1, 'compté avant l\'écriture, pas après');
    assert.equal(b.onglets_avant.aVous, 1);
    assert.equal(b.onglets_apres!.aVous, 0);
    assert.equal(b.onglets_apres!.attente, b.onglets_avant.attente + 1, 'la demande sortie attend la cliente');
    const e = Object.fromEntries((await etat()).map((l) => [l.id, l]));
    assert.equal(e.lui.dernier_auteur, 'cliente');
    assert.equal(new Date(e.lui.dernier_message_le).toISOString(), '2026-11-12T08:00:00.000Z');
    assert.ok(e.lui.dernier_auteur_releve_le !== null);
    assert.equal(e.elle.dernier_auteur, 'equipe');
    assert.equal(new Date(e.elle.dernier_message_le).toISOString(), '2026-11-13T08:16:00.000Z');
    assert.equal(new Date(e.datee.dernier_auteur_releve_le).toISOString(), '2026-11-11T09:00:00.000Z', 'une conversation déjà datée n\'est pas touchée');
    assert.equal(e.close.dernier_message_le, null, 'conversation d\'une demande close : ni lue ni écrite');
    assert.equal(e.vieux.dernier_message_le, null);
    assert.equal(e.perdu.dernier_message_le, null, 'conversation illisible : jamais une date inventée');
    lectures.length = 0;
    const encore = await rattraperDates(base.db, sources, params({ ecrire: true }), MAINTENANT);
    assert.equal(encore.cibles, 1, 'seule la conversation illisible reste cible');
    assert.deepEqual(lectures, ['perdu']);
  });

  it('--max borne les lectures, les plus récentes d\'abord ; l\'écriture ne touche ni décision ni état de fil', async () => {
    const avant = await base.sql`select id, etat from fils order by id`;
    const decs = await base.sql`select id, route, motif from decisions order by id`;
    const b = await rattraperDates(base.db, sources, params({ ecrire: true, max: 1 }), MAINTENANT);
    assert.equal(b.examinees, 1);
    assert.deepEqual(lectures, ['lui'], 'la demande la plus récente d\'abord');
    assert.deepEqual(await base.sql`select id, etat from fils order by id`, avant);
    assert.deepEqual(await base.sql`select id, route, motif from decisions order by id`, decs);
  });
});

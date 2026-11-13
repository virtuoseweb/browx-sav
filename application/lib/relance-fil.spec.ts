// Relance du flux pour un fil (lot L7a) : contrôles de l'application sur un faux dépôt et un vrai décodage Gmail (fetch global simulé, aucun
// appel réseau). Chaque cas « jamais deux réponses » est refusé et nommé, avant tout lancement.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { reessais } from '../../connectors/gmail.ts';
import { outilsEnvoiManuelReels } from './envoi-manuel.ts';
import { controlerRelance } from './relance-fil.ts';
import type { DemandeRelance, DepotRelance } from './relance-fil.ts';
import type { BlocagesRelance } from '../../store/relance-fil.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const BOITE = 'sav@boite.test';
const CLIENTE = 'cliente@exemple.test';
const ID = '18c2a3b4d5e6f708';
const ENV = { GOOGLE_REFRESH_TOKEN: 'rt', GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 's', SAV_MAILBOX: BOITE };
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
const message = (id: string, de: string, date: string, messageId: string) => ({
  id, labelIds: ['INBOX'], internalDate: String(Date.parse(date)),
  payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: de }, { name: 'To', value: BOITE }, { name: 'Subject', value: 'Mon colis' }, { name: 'Message-ID', value: messageId }], body: { data: b64('Où est mon colis 15400 ?') } },
});
const filGmail = (suite: object[] = []) => ({ id: ID, historyId: '9', messages: [message('c1', `Cliente <${CLIENTE}>`, '2026-11-10T07:00:00Z', '<c1@exemple.test>'), ...suite] });

const reseauReel = globalThis.fetch;
let appels: string[] = [];
const simule = (fil: object): void => {
  appels = [];
  globalThis.fetch = (async (url: string | URL | Request) => {
    appels.push(String(url));
    if (/oauth2\.googleapis\.com\/token$/.test(String(url))) return new Response(JSON.stringify({ access_token: 'at' }), { status: 200 });
    if (/\/threads\//.test(String(url))) return new Response(JSON.stringify(fil), { status: 200 });
    throw new Error(`appel inattendu : ${String(url)}`);
  }) as typeof fetch;
};
beforeEach(() => {
  reessais.max = 0;
  globalThis.fetch = (async () => { throw new Error('réseau interdit dans les tests'); }) as typeof fetch;
});
afterEach(() => { globalThis.fetch = reseauReel; });

const SANS: BlocagesRelance = { autos: [], manuels: [], ticketsF1: [] };
function depot(o: { arret?: boolean | 'illisible'; blocages?: Partial<BlocagesRelance>; nos?: string[] } = {}): DepotRelance & { lus: string[] } {
  const lus: string[] = [];
  return {
    lus,
    async arret() { if (o.arret === 'illisible') throw new Error('valeur inconnue'); return o.arret ?? false; },
    async fils(id) { return id === 7 ? [ID, '18c2a3b4d5e6f7ff'] : null; },
    async blocages(filId) { lus.push(filId); return { ...SANS, ...o.blocages }; },
    async nos() { return { messageIds: o.nos ?? [], gmailIds: [] }; },
  };
}
const q: DemandeRelance = { role: 'admin', confirme: true, dossierId: 7, filId: ID };

describe('controlerRelance', () => {
  it('lot L15 : relance ouverte à l\'équipe (même résultat que l\'administration) ; les blocages valent pour les deux', async () => {
    for (const role of ['equipe', 'admin'] as const) {
      simule(filGmail());
      assert.deepEqual(await controlerRelance(depot(), outilsEnvoiManuelReels(ENV), { ...q, role }), { ok: true }, role);
      const r = await controlerRelance(depot({ blocages: { autos: ['planifie'] } }), outilsEnvoiManuelReels(ENV), { ...q, role });
      assert.deepEqual(r, { ok: false, code: 'envoi_automatique_en_attente', detail: null }, role);
    }
  });
  it('fil relançable : ok, après lecture des blocages en base et du fil dans Gmail (lecture seule)', async () => {
    simule(filGmail());
    const d = depot();
    assert.deepEqual(await controlerRelance(d, outilsEnvoiManuelReels(ENV), q), { ok: true });
    assert.deepEqual(d.lus, [ID]);
    assert.ok(appels.some((u) => u.includes(`/threads/${ID}`)) && appels.every((u) => /token$|\/threads\//.test(u)), appels.join(' '));
  });

  const refus = (nom: string, o: Parameters<typeof depot>[0], code: string, plus: Partial<DemandeRelance> = {}, gmail = false) =>
    it(`refus ${code} : ${nom}${gmail ? '' : ', sans appel Gmail'}`, async () => {
      simule(filGmail());
      const issue = await controlerRelance(depot(o), outilsEnvoiManuelReels(ENV), { ...q, ...plus });
      assert.equal(issue.ok, false);
      if (!issue.ok) assert.equal(issue.code, code);
      if (!gmail) assert.equal(appels.length, 0);
    });
  refus('case non cochée', {}, 'confirmation_requise', { confirme: false });
  refus('identifiant invalide', {}, 'fil_invalide', { filId: 'cliente@exemple.test' });
  refus('arrêt général', { arret: true }, 'arret_actif');
  refus('arrêt illisible = arrêt', { arret: 'illisible' }, 'arret_actif');
  refus('dossier inconnu', {}, 'dossier_inconnu', { dossierId: 8 });
  refus('fil d\'un autre dossier', {}, 'fil_hors_dossier', { filId: '18c2a3b4d5e6f700' });
  refus('envoi automatique planifié', { blocages: { autos: ['planifie'] } }, 'envoi_automatique_en_attente');
  refus('envoi automatique prévu', { blocages: { autos: ['prevu'] } }, 'envoi_automatique_en_attente');
  refus('envoi automatique ambigu', { blocages: { autos: ['ambigu'] } }, 'envoi_automatique_en_attente');
  refus('message manuel en attente', { blocages: { manuels: ['planifie'] } }, 'message_manuel_en_attente');
  refus('message manuel ambigu', { blocages: { manuels: ['ambigu'] } }, 'message_manuel_incertain');
  refus('ticket F1 prévu', { blocages: { ticketsF1: ['prevu'] } }, 'ticket_f1_en_cours');
  refus('ticket F1 ambigu', { blocages: { ticketsF1: ['ambigu'] } }, 'ticket_f1_en_cours');

  it('refus reponse_deja_partie : notre envoi (son Message-ID) est dans le fil après le dernier message de la cliente', async () => {
    simule(filGmail([message('n1', BOITE, '2026-11-10T08:00:00Z', '<n1@boite.test>')]));
    const issue = await controlerRelance(depot({ nos: ['<n1@boite.test>'] }), outilsEnvoiManuelReels(ENV), q);
    assert.deepEqual(issue, { ok: false, code: 'reponse_deja_partie', detail: null });
  });

  it('témoin : sans ce Message-ID parmi nos envois, le message de la boîte est une reprise humaine, pas notre réponse (le routeur dira HUMAIN)', async () => {
    simule(filGmail([message('n1', BOITE, '2026-11-10T08:00:00Z', '<n1@boite.test>')]));
    assert.deepEqual(await controlerRelance(depot(), outilsEnvoiManuelReels(ENV), q), { ok: true });
  });

  it('Gmail non configuré : refus configuration_absente ; Gmail en panne : gmail_indisponible', async () => {
    assert.deepEqual(await controlerRelance(depot(), null, q), { ok: false, code: 'configuration_absente', detail: null });
    globalThis.fetch = (async () => new Response('', { status: 503 })) as typeof fetch;
    const issue = await controlerRelance(depot(), outilsEnvoiManuelReels(ENV), q);
    assert.equal(issue.ok === false && issue.code, 'gmail_indisponible');
  });
});

describe('textes de la relance (revue L7a)', () => {
  const page = readFileSync(new URL('../app/(app)/dossiers/[id]/page.tsx', import.meta.url), 'utf8');
  it('la case nomme le ticket Futurlog immédiat ; « accepté » ne promet pas la décision', () => {
    assert.match(page, /un ticket Futurlog peut être ouvert tout de suite, l&apos;e-mail part au passage suivant/);
    const accepte = page.split('\n').find((l) => l.trimStart().startsWith('accepte: '))!;
    assert.doesNotMatch(accepte, /apparaît dans la chronologie dans quelques minutes/);
    assert.match(accepte, /attend la fin d.{1,2}un passage en cours/);
  });
});

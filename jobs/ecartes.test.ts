// Lot L16 : e-mails écartés visibles, client connu. Vrai executerPassage, vrai stockageReel, base Postgres jetable (SAV_TEST_DATABASE_URL, déjà
// migrée ; sans elle, ignoré). Seuls Gmail, Shopify et les classifieurs sont simulés (aucun appel réel, adresses example.test).
// - un rebond et une réponse automatique ⇒ une ligne `ecartes` chacun, AUCUNE décision ni ligne `fils` (un fil marqué décidé ne serait plus
//   traité) ; idempotent au passage suivant ; rien en rejeu ;
// - decisions.client_connu : vrai (commandes trouvées), faux (aucune), null (Shopify indisponible pour cette donnée).
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const { ouvrir } = await import('../store/db.ts');
const { decoderFil } = await import('../connectors/gmail.ts');
const { ErreurShopify } = await import('../connectors/shopify.ts');
const { executerPassage, stockageReel } = await import('./passage.ts');

const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const BOITE = 'sav@boite.test';
const HORLOGE = new Date('2026-11-12T13:00:00Z');
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
const message = (id: string, de: string, objet: string, texte: string, entetes: { name: string; value: string }[] = []) => ({
  id, labelIds: ['INBOX'], internalDate: String(Date.parse('2026-11-12T08:00:00Z')),
  payload: {
    mimeType: 'text/plain', body: { data: b64(texte) },
    headers: [{ name: 'From', value: de }, { name: 'To', value: BOITE }, { name: 'Subject', value: objet }, { name: 'Message-ID', value: `<${id}@exemple.test>` }, ...entetes],
  },
});
const FILS: Record<string, unknown> = {
  rebond: { id: 'rebond', historyId: '1', messages: [message('r1', 'Mail Delivery Subsystem <mailer-daemon@exemple.test>', 'Undelivered Mail Returned to Sender', 'Delivery failed')] },
  auto: { id: 'auto', historyId: '1', messages: [message('q1', 'Absente <absente@exemple.test>', 'Absence', 'Je suis absente jusqu\'au 20.', [{ name: 'Auto-Submitted', value: 'auto-replied' }])] },
  connu: { id: 'connu', historyId: '1', messages: [message('c1', 'Cliente <connue@exemple.test>', 'Ma commande', 'Bonjour, où est ma commande 15400 ? Merci de me répondre rapidement.')] },
  nouveau: { id: 'nouveau', historyId: '1', messages: [message('n1', 'Prospect <nouvelle@exemple.test>', 'Ma commande', 'Bonjour, où est ma commande 15401 ? Merci de me répondre rapidement.')] },
  panne: { id: 'panne', historyId: '1', messages: [message('p1', 'Cliente <panne@exemple.test>', 'Ma commande', 'Bonjour, où est ma commande 15402 ? Merci de me répondre rapidement.')] },
};
const classe = {
  ok: true as const, modele: 'faux', usage: { inputTokens: 1, outputTokens: 1, cacheCreationTokens: 0, cacheReadTokens: 0 },
  sortie: { intention: 'suivi_colis', sousType: null, numero: null, langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false, signaux: [], articlesCites: [], passages: ['où est ma commande'], raisonSociale: null },
};
const sources = {
  listerFils: async () => Object.keys(FILS).map((id) => ({ id, historyId: '1' })),
  lireFil: async (id: string) => decoderFil(FILS[id] as never),
  lireExpeditions: async () => [],
  commandeParNom: async () => null,
  async commandesDuClient(email: string) {
    if (email === 'panne@exemple.test') throw new ErreurShopify(0, 'Shopify : lecture partielle', 'lecture_partielle');
    return email === 'connue@exemple.test' ? [{ numero: '#15300' }] as never : [];
  },
  classifierA: async () => classe,
  classifierB: async () => classe,
} as never;

describe('écartés et client connu au passage (Postgres réel jetable)', { skip: URL_BASE === undefined ? 'SAV_TEST_DATABASE_URL absente : base jetable requise' : false }, () => {
  let base: ReturnType<typeof ouvrir>;
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate passages, fils, decisions, ecartes, dossiers, dossiers_fils restart identity cascade`;
  });

  const passer = async (o: { rejeu?: number } = {}) => {
    const [p] = await base.sql`insert into passages (statut, mode) values ('en_cours', 'ombre') returning id`;
    return executerPassage(sources, stockageReel(base.db), {
      boite: BOITE, maintenant: HORLOGE, curseur: null, passageId: p!.id, passage: null, versionRouteur: o.rejeu ? 'v-rejeu' : 'v', rejeu: o.rejeu ?? null, journal: () => {},
    });
  };

  it('rebond et réponse automatique : une ligne `ecartes` chacun, aucune décision ni ligne `fils` ; idempotent ; client_connu vrai, faux, null', async () => {
    const bilan = await passer();
    assert.equal(bilan.comptes.ecarte_rebond, 1, JSON.stringify(bilan.comptes));
    assert.equal(bilan.comptes.ecarte_reponse_automatique, 1);
    const ecartes = await base.sql`select fil_id, message_gmail, raison from ecartes order by fil_id`;
    assert.deepEqual(ecartes.map((e) => `${e.fil_id}:${e.message_gmail}:${e.raison}`), ['auto:q1:reponse_automatique', 'rebond:r1:rebond']);
    assert.equal((await base.sql`select count(*)::int as n from decisions where fil_id in ('rebond', 'auto')`)[0]!.n, 0, 'jamais une décision');
    assert.equal((await base.sql`select count(*)::int as n from fils where id in ('rebond', 'auto')`)[0]!.n, 0, 'jamais une ligne fils');
    const clients = await base.sql`select fil_id, client_connu from decisions order by fil_id`;
    assert.deepEqual(clients.map((c) => `${c.fil_id}:${c.client_connu}`), ['connu:true', 'nouveau:false', 'panne:null']);
    // Aucune colonne d'adresse ni de texte dans `ecartes`.
    const colonnes = await base.sql`select column_name from information_schema.columns where table_name = 'ecartes' order by ordinal_position`;
    assert.deepEqual(colonnes.map((c) => c.column_name), ['id', 'passage_id', 'fil_id', 'message_gmail', 'raison', 'vu_le']);
    await passer();
    assert.equal((await base.sql`select count(*)::int as n from ecartes`)[0]!.n, 2, 'idempotent (fil, message)');
  });

  it('rejeu : aucune ligne `ecartes`', async () => {
    const bilan = await passer({ rejeu: 7 });
    assert.equal(bilan.comptes.ecarte_rebond, 1, JSON.stringify(bilan.comptes));
    assert.equal((await base.sql`select count(*)::int as n from ecartes`)[0]!.n, 0);
  });
});

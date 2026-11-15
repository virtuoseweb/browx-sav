// Rattrapage de l'identité (scripts/rattacher-clients.ts) sur des décisions déjà en base : vrai executerPassage d'abord SANS source d'identité,
// puis le script avec Gmail et Shopify simulés. Base Postgres jetable (SAV_TEST_DATABASE_URL, déjà migrée ; sans elle, ignoré).
// Écrit dans notre base seulement ; --dry-run n'écrit rien ; idempotent ; borné par --max ; un fil illisible est compté, pas fatal.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const { ouvrir } = await import('../store/db.ts');
const { decoderFil } = await import('../connectors/gmail.ts');
const { executerPassage, stockageReel } = await import('./passage.ts');
const { lireArguments, rattacher } = await import('../scripts/rattacher-clients.ts');

const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const BOITE = 'sav@boite.test';
const HORLOGE = new Date('2026-11-12T13:00:00Z');
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
const message = (id: string, de: string, objet: string, texte: string, entetes: { name: string; value: string }[] = []) => ({
  id, labelIds: ['INBOX'], internalDate: String(Date.parse('2026-11-12T08:00:00Z')),
  payload: { mimeType: 'text/plain', body: { data: b64(texte) }, headers: [{ name: 'From', value: de }, { name: 'To', value: BOITE }, { name: 'Subject', value: objet }, { name: 'Message-ID', value: `<${id}@exemple.test>` }, ...entetes] },
});
const TEXTE = 'Bonjour, où en est mon colis ? Merci de me répondre rapidement.';
const FILS: Record<string, unknown> = {
  facture: { id: 'facture', historyId: '1', messages: [message('f1', 'Cliente <connue@exemple.test>', 'Ma question', TEXTE)] },
  nom: {
    id: 'nom', historyId: '1', messages: [message('n1', 'Boutique <mailer@shopify.com>', 'Nouveau message de client',
      `Nom: Vanessa Exemple\nE-mail: inconnue@exemple.test\nNuméro De Commande #:\nQuel Est Le Sujet De Votre Demande ?: Return / Refund\nMessage: ${TEXTE}`, [{ name: 'Reply-To', value: 'Vanessa <inconnue@exemple.test>' }])],
  },
  rien: { id: 'rien', historyId: '1', messages: [message('r1', 'Autre <rien@exemple.test>', 'Ma question', TEXTE)] },
  perdu: { id: 'perdu', historyId: '1', messages: [message('p1', 'Perdue <perdue@exemple.test>', 'Ma question', TEXTE)] },
};
const classe = {
  ok: true as const, modele: 'faux', usage: { inputTokens: 1, outputTokens: 1, cacheCreationTokens: 0, cacheReadTokens: 0 },
  sortie: { intention: 'suivi_colis', sousType: null, numero: null, langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false, signaux: [], articlesCites: [], passages: ['où en est mon colis'], raisonSociale: null },
};
const lectures = { fils: [] as string[], noms: [] as string[] };
const sourcesPassage = {
  listerFils: async () => Object.keys(FILS).map((id) => ({ id, historyId: '1' })),
  lireFil: async (id: string) => decoderFil(FILS[id] as never),
  lireExpeditions: async () => [], commandeParNom: async () => null, commandesDuClient: async () => [], classifierA: async () => classe, classifierB: async () => classe,
};
const sourcesScript = {
  async lireFil(id: string) {
    lectures.fils.push(id);
    if (id === 'perdu') throw new Error('Gmail : fil supprimé');
    return decoderFil(FILS[id] as never);
  },
  async commandesDuClient(email: string) { return email === 'connue@exemple.test' ? [{ numero: '#15300' }, { numero: '#15200' }] as never : []; },
  async clientsDesCommandes(numeros: string[]) { return numeros.map((numero) => ({ numero, email: 'connue@exemple.test', clientId: '777' })); },
  async clientParNom(nom: string) { lectures.noms.push(nom); return nom === 'Vanessa Exemple' ? { id: '555', numeros: ['#15500'] } : null; },
};

describe('rattrapage de l\'identité (Postgres réel jetable)', { skip: URL_BASE === undefined ? 'SAV_TEST_DATABASE_URL absente : base jetable requise' : false }, () => {
  let base: ReturnType<typeof ouvrir>;
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    lectures.fils = [];
    lectures.noms = [];
    await base.sql`truncate passages, fils, decisions, ecartes, dossiers, dossiers_fils restart identity cascade`;
    const [p] = await base.sql`insert into passages (statut, mode) values ('en_cours', 'ombre') returning id`;
    await executerPassage(sourcesPassage as never, stockageReel(base.db), { boite: BOITE, maintenant: HORLOGE, curseur: null, passageId: p!.id, passage: null, versionRouteur: 'v', rejeu: null, journal: () => {} });
  });
  const etat = () => base.sql`select fil_id, client_shopify_id, commandes_retrouvees, retrouve_par, categorie_formulaire, route, motif from decisions order by fil_id`;
  const params = { max: 50, apres: null, dryRun: false, boite: BOITE, maintenant: HORLOGE };

  it('rattache les décisions sans identité (adresse, nom, catégorie) sans toucher au routeur ; idempotent ; le fil illisible est compté', async () => {
    const avant = await etat();
    assert.equal(avant.length, 4);
    assert.ok(avant.every((x) => x.retrouve_par === null), 'le passage sans source d\'identité n\'a rien gardé');
    const b = await rattacher(base.db, sourcesScript as never, params);
    assert.deepEqual([b.examinees, b.rattachees, b.sansResultat, b.fil_illisible, b.erreurs], [4, 2, 1, 1, 0], JSON.stringify(b));
    const apres = Object.fromEntries((await etat()).map((x) => [x.fil_id, x]));
    assert.deepEqual([apres.facture!.client_shopify_id, apres.facture!.commandes_retrouvees, apres.facture!.retrouve_par], ['777', ['#15300', '#15200'], 'adresse']);
    assert.deepEqual([apres.nom!.client_shopify_id, apres.nom!.retrouve_par, apres.nom!.categorie_formulaire], ['555', 'nom', 'Retour / Remboursement']);
    assert.equal(apres.rien!.retrouve_par, null);
    assert.deepEqual((await etat()).map((x) => `${x.fil_id}:${x.route}:${x.motif}`), avant.map((x) => `${x.fil_id}:${x.route}:${x.motif}`), 'aucune décision du routeur modifiée');
    // Idempotent : les deux demandes rattachées ne sont plus choisies.
    lectures.fils = [];
    const b2 = await rattacher(base.db, sourcesScript as never, params);
    assert.equal(b2.rattachees, 0);
    assert.deepEqual(lectures.fils.sort(), ['perdu', 'rien'], 'seules les demandes sans identité sont relues');
  });

  it('--dry-run n\'écrit rien ; --max borne les demandes examinées', async () => {
    const b = await rattacher(base.db, sourcesScript as never, { ...params, dryRun: true });
    assert.equal(b.rattachees, 2);
    assert.ok((await etat()).every((x) => x.retrouve_par === null && x.client_shopify_id === null), 'rien d\'écrit à blanc');
    lectures.fils = [];
    const un = await rattacher(base.db, sourcesScript as never, { ...params, max: 1 });
    assert.equal(un.examinees, 1);
    assert.equal(lectures.fils.length, 1);
  });

  it('arguments : valeurs refusées, boîte obligatoire, plafond absolu', () => {
    assert.deepEqual(lireArguments(['--max', '10', '--dry-run'], { SAV_MAILBOX: BOITE }, HORLOGE), { max: 10, apres: null, dryRun: true, boite: BOITE, maintenant: HORLOGE });
    for (const a of [['--max', '0'], ['--max', 'x'], ['--zut'], ['--apres']]) assert.equal(typeof lireArguments(a, { SAV_MAILBOX: BOITE }, HORLOGE), 'string');
    assert.equal(lireArguments([], {}, HORLOGE), 'SAV_MAILBOX absente');
    assert.equal((lireArguments(['--max', '99999'], { SAV_MAILBOX: BOITE }, HORLOGE) as { max: number }).max, 500);
  });
});

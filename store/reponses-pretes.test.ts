// REPONSE-PRETE-1216 sur Postgres réel jetable (SAV_TEST_DATABASE_URL ; ignoré sans elle) : migration 0092, demandes à préparer, conversation
// gardée, écriture par le branchement du passage (reponsesPretesApresVerrou), relecture par la page, invalidation après un envoi, purge.
// Gmail et Claude simulés (aucun appel réel ; données synthétiques example.test).
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const { ouvrir } = await import('./db.ts');
const { decoderFil } = await import('../connectors/gmail.ts');
const { executerPassage, stockageReel, reponsesPretesApresVerrou } = await import('../jobs/passage.ts');
const { garderFils } = await import('./fils-gardes.ts');
const { demandesAPreparer, conversationGardee } = await import('./reponses-pretes.ts');
const { lireReponsePrete, gabaritReponsePrete, purgerReponsesPretes } = await import('./reponses-pretes-lues.ts');

const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const BOITE = 'sav@boite.example.test';
const CLIENTE = 'jeanne.martin@example.test';
const C1 = 'c1c1c1c1c1c1c1c1';
const MAINTENANT = new Date();
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
const msg = (id: string, de: string, texte: string, quand: Date) => ({
  id, labelIds: ['INBOX'], internalDate: String(quand.getTime()),
  payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: de }, { name: 'To', value: BOITE }, { name: 'Subject', value: 'Retour' }, { name: 'Message-ID', value: `<${id}@example.test>` }], body: { data: b64(texte) } },
});
const classe = (intention: string) => ({
  ok: true as const, modele: 'faux', usage: { inputTokens: 1, outputTokens: 1, cacheCreationTokens: 0, cacheReadTokens: 0 },
  sortie: { intention, sousType: null, numero: null, langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false, signaux: [], articlesCites: [], passages: ['Quand serai-je remboursée ?'], raisonSociale: null },
});
const GABARIT = 'Bonjour {prenom},\n\nVotre retour est bien arrivé. Le remboursement de 39,90 € est en cours.';
function fauxClaude(gabarit = GABARIT) {
  const appels: any[] = [];
  return { appels, client: { messages: { async create(params: any) {
    appels.push(params);
    return { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't', name: 'preparer_reponse', input: { gabarit } }], usage: { input_tokens: 5000, output_tokens: 200 } };
  } } } };
}

describe('réponses prêtes sur base réelle (Postgres jetable)', { skip: URL_BASE === undefined ? 'SAV_TEST_DATABASE_URL absente : base jetable requise' : false }, () => {
  let base: ReturnType<typeof ouvrir>;
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });

  let dossierId: number;
  let passageId: number;
  beforeEach(async () => {
    await base.sql`truncate passages, fils, decisions, envois, envois_manuels, tickets, dossiers, dossiers_fils, parametres, enquetes, fils_gardes, reponses_pretes restart identity cascade`;
    const fil = decoderFil({ id: C1, historyId: '1', messages: [msg('c1m', `Jeanne Martin <${CLIENTE}>`, 'Bonjour, j’ai renvoyé mon colis. Quand serai-je remboursée ?', new Date(MAINTENANT.getTime() - 3_600_000))] });
    const [p] = await base.sql`insert into passages (statut, mode) values ('en_cours', 'ombre') returning id`;
    passageId = p!.id as number;
    await executerPassage({
      listerFils: async () => [{ id: C1, historyId: '1' }], lireFil: async () => fil, lireExpeditions: async () => [],
      commandeParNom: async () => null, commandesDuClient: async () => [], classifierA: async () => classe('remboursement'), classifierB: async () => classe('remboursement'),
      suiviDeCommande: async () => null,
    } as any, stockageReel(base.db), { boite: BOITE, maintenant: MAINTENANT, curseur: null, passageId, passage: null, versionRouteur: 'v', journal: () => {}, fil: null });
    await garderFils(base.db, [fil]);
    // La demande attend l'équipe : dernière décision en exception, dernier message de la cliente.
    await base.sql`update decisions set route = 'exception'`;
    await base.sql`update fils set dernier_auteur = 'cliente', dernier_message_le = ${new Date(MAINTENANT.getTime() - 3_600_000).toISOString()}::timestamptz`;
    const [d] = await base.sql`select dossier_id from decisions where dossier_id is not null limit 1`;
    dossierId = d!.dossier_id as number;
  });

  it('interrupteur coupé : aucun appel, aucune ligne', async () => {
    const claude = fauxClaude();
    assert.deepEqual(await reponsesPretesApresVerrou(base.db, passageId, claude.client as never, BOITE, () => {}), {});
    assert.equal(claude.appels.length, 0);
    assert.equal((await base.sql`select count(*)::int n from reponses_pretes`)[0]!.n, 0);
  });

  it('préparée, gardée en gabarit avec ses passages à vérifier, lue par la page ; un envoi de l\'équipe l\'efface de la page ; purge', async () => {
    await base.sql`insert into parametres (cle, valeur) values ('proposition_active', 'oui')`;
    assert.deepEqual((await demandesAPreparer(base.db, 10)).map((x) => x.dossierId), [dossierId]);
    const conv = await conversationGardee(base.db, C1, BOITE);
    assert.equal(conv?.messages.at(-1)?.auteur, 'cliente');
    const claude = fauxClaude();
    const c = await reponsesPretesApresVerrou(base.db, passageId, claude.client as never, BOITE, () => {});
    assert.equal(c.reponse_prete_ecrite, 1, JSON.stringify(c));
    assert.match(claude.appels[0].messages[0].content, /Quand serai-je remboursée/);
    const [ligne] = await base.sql`select gabarit, a_verifier, version from reponses_pretes`;
    assert.equal(ligne!.gabarit, GABARIT);
    assert.ok(!JSON.stringify(ligne).includes('Jeanne'), 'aucun prénom en base');
    assert.deepEqual(new Set((ligne!.a_verifier as { regle: string }[]).map((a) => a.regle)), new Set(['remboursement', 'montant']));
    const [comptes] = await base.sql`select comptes from passages where id = ${passageId}`;
    assert.equal(comptes!.comptes.reponse_prete_ecrite, 1);
    // Lue par la page, puis inchangée au passage suivant (aucun nouvel appel).
    assert.equal((await lireReponsePrete(base.db, dossierId))?.gabarit, GABARIT);
    assert.equal(await gabaritReponsePrete(base.db, dossierId), GABARIT);
    const encore = fauxClaude();
    assert.equal((await reponsesPretesApresVerrou(base.db, passageId, encore.client as never, BOITE, () => {})).reponse_prete_inchangee, 1);
    assert.equal(encore.appels.length, 0);
    // Réponse de l'équipe : la page ne la montre plus, et la demande n'est plus à préparer.
    await base.sql`insert into envois_manuels (dossier_id, fil_id, auteur, message_gmail, demandeur_hache, empreinte, message_id, origine)
      values (${dossierId}, ${C1}, 'equipe@example.test', 'c1m', 'h', ${'b'.repeat(64)}, '<x@example.test>', 'ia_telle_quelle')`;
    assert.equal(await lireReponsePrete(base.db, dossierId), null);
    assert.deepEqual(await demandesAPreparer(base.db, 10), []);
    assert.equal(await purgerReponsesPretes(base.db, new Date(Date.now() + 60_000)), 1);
  });

  it('migration 0092 : empreinte et liste vérifiées par la base', async () => {
    await assert.rejects(base.sql`insert into reponses_pretes (dossier_id, fil_id, empreinte, gabarit, version) values (${dossierId}, ${C1}, 'pas-une-empreinte', 'x', 'v')`, (e: any) => e.code === '23514');
    await assert.rejects(base.sql`insert into reponses_pretes (dossier_id, fil_id, empreinte, gabarit, a_verifier, version) values (${dossierId}, ${C1}, ${'a'.repeat(64)}, 'x', '{}'::jsonb, 'v')`, (e: any) => e.code === '23514');
  });
});

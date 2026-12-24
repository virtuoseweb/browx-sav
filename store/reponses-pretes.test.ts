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
const { demandesAPreparer, conversationGardee, pratiqueEquipe } = await import('./reponses-pretes.ts');
const { GESTES_CONSEILLES, filtrerBrouillonRelu } = await import('../core/reponse-prete.ts');
const { GESTES_CONSEILLES_BASE } = await import('./schema-fils.ts');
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
const comptesDe = (c: Record<string, number>, cle: string): number => c[cle] ?? 0;
const GABARIT = 'Bonjour {prenom},\n\nVotre retour est bien arrivé. Le remboursement de 39,90 € est en cours.';
function fauxClaude(gabarit = GABARIT, gestes: string[] = ['remboursement']) {
  const appels: any[] = [];
  return { appels, client: { messages: { async create(params: any) {
    appels.push(params);
    return { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't', name: 'preparer_reponse', input: { gabarit, gestes } }], usage: { input_tokens: 5000, output_tokens: 200 } };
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

  it('formulaire de la boutique : le nom contrôlé est celui écrit dans le formulaire, jamais celui de l\'enveloppe', async () => {
    const F1 = 'f1f1f1f1f1f1f1f1';
    const m = msg('f1m', '"Brow.X Professionnel" <mailer@shopify.com>', `Vous avez reçu un nouveau message du formulaire.\n\nNom:\nJeanne Martin\n\nE-mail:\n${CLIENTE}\n\nMessage:\nVendez-vous aux professionnels ?`, MAINTENANT);
    m.payload.headers.find((h) => h.name === 'Subject')!.value = 'Nouveau message de client le 24 décembre 2026';
    m.payload.headers.push({ name: 'Reply-To', value: CLIENTE });
    await garderFils(base.db, [decoderFil({ id: F1, historyId: '1', messages: [m] })]);
    const conv = await conversationGardee(base.db, F1, BOITE);
    assert.deepEqual(conv?.noms, ['Jeanne Martin']);
    const gabarit = 'Bonjour {prenom},\n\nMerci pour votre message. Notre contact pour les professionnels regarde votre demande.';
    assert.deepEqual(filtrerBrouillonRelu(gabarit, conv!.noms).refus, []);
    assert.ok(filtrerBrouillonRelu(gabarit.replace('Merci', 'Merci Jeanne'), conv!.noms).refus.includes('nom_client'));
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
    const [ligne] = await base.sql`select gabarit, a_verifier, version, gestes from reponses_pretes`;
    assert.equal(ligne!.gabarit, GABARIT);
    assert.deepEqual(ligne!.gestes, ['remboursement']); // REPONSE-PRETE-1219 : geste conseillé gardé avec le brouillon
    assert.deepEqual((await lireReponsePrete(base.db, dossierId))?.gestes, ['remboursement']);
    assert.equal(comptesDe(c, 'reponse_prete_geste_remboursement'), 1);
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

  it('migration 0095 : gestes en codes fermés, même liste que le préparateur ; la page lit une ligne d\'avant la migration', async () => {
    assert.deepEqual([...GESTES_CONSEILLES_BASE], [...GESTES_CONSEILLES]);
    const inserer = (gestes: string[]) => base.sql`insert into reponses_pretes (dossier_id, fil_id, empreinte, gabarit, version, gestes) values (${dossierId}, ${C1}, ${'a'.repeat(64)}, 'x', 'v', ${base.sql.array(gestes)}::text[])`;
    await assert.rejects(inserer(['renvoi', 'virement']), (e: any) => e.code === '23514');
    await assert.rejects(inserer([...GESTES_CONSEILLES, 'renvoi']), (e: any) => e.code === '23514');
    await base.sql`insert into reponses_pretes (dossier_id, fil_id, empreinte, gabarit, version) values (${dossierId}, ${C1}, ${'a'.repeat(64)}, 'x', 'v')`;
    assert.deepEqual((await base.sql`select gestes from reponses_pretes`)[0]!.gestes, []);
    // La page lit `to_jsonb(r) -> 'gestes'` : sans la colonne (application en ligne avant le premier passage), null et non une erreur.
    assert.equal((await base.sql`select to_jsonb(r) -> 'gestes' as gestes from (select 1 as dossier_id) r`)[0]!.gestes, null);
  });

  it('pratique de l\'équipe : dernière lecture du juge par message, groupée par type de demande et pièce jointe, bornée dans le temps', async () => {
    const [x] = await base.sql`select id, passage_id from decisions limit 1`;
    let rang = 0;
    const jugee = async (intention: string, motif: string, gestes: string[], ilYA: number, version = 'j2') => {
      rang += 1;
      const [s] = await base.sql`insert into simulations (decision_id, fil_id, rang, rangs_du_fil, message_gmail, contexte_equipe_retire, version_ombre, passage_id, route, route_aujourdhui,
        code_message, actions, urgente, motif, regle, prenom_present, etape, sans_classifieur, source, calcule_le, faits_non_dates, intention_a)
        values (${x!.id}, ${C1}, ${rang}, 4, ${'s' + rang}, ${rang > 1}, 'vo', ${x!.passage_id}, 'exception', 'exception', null, '[]'::jsonb, false, ${motif}, 'x', false, 'moteur_passe', false, 'chaine', now(), false, ${intention}) returning id`;
      const juger = (g: string[], v: string, quand: string) => base.sql`insert into concordances (simulation_id, version_juge, verdict_juge, ecart, code_equipe, gestes_equipe, substantielle, theme, issue_equipe, issue_service, gravite, cause_gravite, reponse_equipe_le, juge_le)
        values (${s!.id}, ${v}, 'meme_intention', 'concordant', 'T13', ${base.sql.array(g)}::text[], true, 'sans_objet', 'operation', 'laisser', 'laisse', 'automatisation_manquee', now() - make_interval(days => ${ilYA}), ${quand}::timestamptz)`;
      await juger(['annulation'], 'j1', '2026-01-01T00:00:00Z'); // ancienne lecture du même message : jamais comptée
      await juger(gestes, version, '2026-06-01T00:00:00Z');
    };
    await jugee('produit_defectueux', 'piece_jointe_inattendue', ['remboursement_fait', 'remboursement_annonce', 'renvoi'], 20);
    await jugee('produit_defectueux', 'piece_jointe_inattendue', [], 20);
    await jugee('produit_defectueux', 'intention_hors_perimetre_sans_flux', ['geste_commercial'], 20);
    await jugee('suivi_colis', 'x', ['ticket_transporteur'], 2);
    // ETAT-COMMANDE-1219 : la même réponse est aussi rangée par état de la commande quand le contexte du cas le donne.
    await base.sql`update simulations set contexte_cas = 'commande=e25;expedition=unfulfilled;transporteur=-;immobile=-;livree=-;message=premier;familles=-' where message_gmail in ('s1', 's3')`;
    const tous = await pratiqueEquipe(base.db);
    assert.deepEqual(tous.filter((g) => g.etat !== undefined), [{ intention: '', piece: false, reponses: 2, sansGeste: 0, gestes: { remboursement: 1, renvoi: 1, geste_commercial: 1 }, etat: 'non_expediee' }]);
    const tri = (l: Awaited<ReturnType<typeof pratiqueEquipe>>) => [...l].filter((g) => g.etat === undefined).sort((a, b) => `${a.intention}${a.piece}`.localeCompare(`${b.intention}${b.piece}`));
    assert.deepEqual(tri(tous), [
      { intention: 'produit_defectueux', piece: false, reponses: 1, sansGeste: 0, gestes: { geste_commercial: 1 } },
      { intention: 'produit_defectueux', piece: true, reponses: 2, sansGeste: 1, gestes: { remboursement: 1, renvoi: 1 } },
      { intention: 'suivi_colis', piece: false, reponses: 1, sansGeste: 0, gestes: { ticket_transporteur: 1 } },
    ]);
    assert.deepEqual((await pratiqueEquipe(base.db, new Date(Date.now() - 8 * 86_400_000))).filter((g) => g.etat === undefined).map((g) => g.intention).sort(), ['produit_defectueux', 'produit_defectueux']);
  });

  it('ETAT-COMMANDE-1219 : la demande porte les faits du dossier (commande lue par l\'enquête ou retrouvée par e-mail, état Futurlog gardé, tickets)', async () => {
    await base.sql`delete from envois_manuels`;
    await base.sql`delete from reponses_pretes`;
    const [d] = await base.sql`select commande from dossiers where id = ${dossierId}`;
    const lire = async () => (await demandesAPreparer(base.db, 10, MAINTENANT)).find((x) => x.dossierId === dossierId)!.faits!;
    const expeditions = (n: string) => JSON.stringify([{ etat: 'Expédiée', codeEtat: 55, colis: [{ transporteur: 'COL_EXP', numeroSuivi: null, etat: 'En chemin', codeEtat: 55, dateExpedition: new Date(MAINTENANT.getTime() - 9 * 86_400_000).toISOString() }] }]) + n;
    // Dossier sans n° : commande retrouvée par l'adresse e-mail au dernier examen.
    await base.sql`update dossiers set commande = null where id = ${dossierId}`;
    await base.sql`insert into etats_futurlog (commande, expeditions, vu_le) values ('#77001', ${expeditions('')}::jsonb, now()) on conflict (commande) do update set expeditions = excluded.expeditions`;
    await base.sql`insert into enquetes_examens (dossier_id, examine_le, shopify_codes, shopify_lu_le, commande_par_email)
      values (${dossierId}, now(), ${base.sql.array(['shopify_commande:connue', 'shopify_expedition:fulfilled', 'shopify_commande_depuis:8_14'])}::text[], now(), '#77001')
      on conflict (dossier_id) do update set shopify_codes = excluded.shopify_codes, shopify_lu_le = excluded.shopify_lu_le, commande_par_email = excluded.commande_par_email`;
    const parEmail = await lire();
    for (const f of ['shopify_rattachement:email_seule', 'shopify_commande:connue', 'shopify_commande_depuis:8_14', 'futurlog_etat:55', 'futurlog_colis:55', 'futurlog_expedie_depuis:8_14']) assert.ok(parEmail.includes(f), `${f} dans ${parEmail.join(' ')}`);
    assert.ok(!JSON.stringify(parEmail).includes('77001'), 'jamais le n° dans les faits');
    // Sans commande retrouvée : le fait le dit, rien n'est deviné.
    await base.sql`update enquetes_examens set commande_par_email = null, shopify_codes = null, shopify_lu_le = null where dossier_id = ${dossierId}`;
    const sans = await lire();
    assert.ok(sans.includes('shopify_commande:sans_numero') && sans.includes('futurlog_etat:inconnu') && !sans.some((f) => f.startsWith('shopify_rattachement')), sans.join(' '));
    await base.sql`update dossiers set commande = ${d!.commande} where id = ${dossierId}`;
    const claude = fauxClaude();
    await base.sql`insert into parametres (cle, valeur) values ('proposition_active', 'oui') on conflict (cle) do update set valeur = 'oui'`;
    const c = await reponsesPretesApresVerrou(base.db, passageId, claude.client as never, BOITE, () => {});
    assert.equal(c.reponse_prete_ecrite, 1, JSON.stringify(c));
    assert.match(claude.appels[0].messages[0].content, /<etat_commande>[a-z_]+<\/etat_commande>/);
    await base.sql`delete from reponses_pretes`;
    await base.sql`delete from parametres where cle = 'proposition_active'`;
  });

  it('migration 0092 : empreinte et liste vérifiées par la base', async () => {
    await assert.rejects(base.sql`insert into reponses_pretes (dossier_id, fil_id, empreinte, gabarit, version) values (${dossierId}, ${C1}, 'pas-une-empreinte', 'x', 'v')`, (e: any) => e.code === '23514');
    await assert.rejects(base.sql`insert into reponses_pretes (dossier_id, fil_id, empreinte, gabarit, a_verifier, version) values (${dossierId}, ${C1}, ${'a'.repeat(64)}, 'x', '{}'::jsonb, 'v')`, (e: any) => e.code === '23514');
  });
});

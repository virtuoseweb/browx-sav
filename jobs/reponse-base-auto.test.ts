// K8 (H13, fin, §3.2) : réponse tirée de la base en position automatique, par le chemin réel. Vrais planificateur et exécuteur (jobs/actions.ts
// creerEcriture), vrais dépôts (depotReel, depotBaseAutoReel : store/connaissance.ts, store/appels-ia.ts, store/conversations.ts) sur base jetable
// locale (SAV_TEST_DATABASE_URL, migrations appliquées). Seuls Gmail et le client Claude sont doublés ; aucun réseau (fetch qui lève). Données
// synthétiques seulement.
import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const { ouvrir, hacherDemandeur } = await import('../store/db.ts');
const { creerEcriture, depotReel, depotBaseAutoReel, ecritureReelle } = await import('./actions.ts');
const { creerInformation, planifierLigneBase } = await import('../store/connaissance.ts');
const { CLE_PLAFOND_COUT } = await import('../store/appels-ia.ts');
const { SIGNATURE_CODE } = await import('../core/filtre-texte-ia.ts');
import type { Base } from '../store/db.ts';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import type { DemandeEnvoi } from '../connectors/gmail-envoi.ts';
import type { Sortie } from '../core/route/types.ts';
import type { ContexteDecision } from './passage.ts';
import type { OutilsEcriture } from './actions.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const BOITE = 'sav@boite.test';
const CLIENTE = 'cliente@exemple.test';
const FIL = 'f00000000000k8a1';
const MSG = 'k8-c1';
const HORLOGE = new Date('2026-11-10T10:00:00Z'); // mardi, 11 h à Paris : dans la fenêtre d'envoi
const AU_PLUS_TOT = '2026-11-10T09:30:00.000Z';
const QUESTION = 'Bonjour, avez-vous un magasin où je peux venir acheter vos produits directement ?';
const PHRASE = 'Brow.X Professionnel vend ses produits en ligne seulement.';
const OUVERT: Record<string, string> = {
  envoi_actif: 'oui', mode_cron: 'envoi', mode_question_produit: 'envoi', geste_reponse_base: 'auto', reponse_base_auto_max_jour: '10', [CLE_PLAFOND_COUT]: '100',
};

const repondre = (brut: unknown) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(brut) }], usage: { input_tokens: 10, output_tokens: 5 } });
const message = (id: string, texte = QUESTION): MessageGmail => ({
  id, labelIds: [], date: Date.parse('2026-11-10T07:00:00Z'), entetes: { 'message-id': `<${id}@exemple.test>` }, de: { nom: 'Cliente', adresse: CLIENTE },
  repondreA: null, a: [], objet: 'Question', texte, piecesJointes: false,
} as MessageGmail);
const sortieT15 = (): Sortie => ({
  route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', modele: 'x', codeMessage: 'T15', actions: [], urgente: false, motif: 'question_produit_attente', regle: '§3.1',
  prenom: null, variante: null, envoiAuPlusTot: AU_PLUS_TOT,
  diagnostic: { etape: 'x', sansClassifieur: false, numerosStricts: [], numeroRetenu: null, numeroFaible: false, familles: [], signaux: [], identiteConfirmee: null },
} as Sortie);

describe('K8 : réponse tirée de la base en automatique, chemin réel sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let passageId: number;
  let decisionId: number;
  let dossierId: number;
  let infoId: number;
  let appelsClaude: unknown[];
  let redige: unknown;
  let envoyes: DemandeEnvoi[];
  let fils: Record<string, FilGmail>;
  let fetchOrigine: typeof fetch;
  let requetes: string[];
  const H = (): string => hacherDemandeur(CLIENTE)!;
  const client = { messages: { async create(p: unknown) { appelsClaude.push(p); return repondre(redige); } } };

  before(async () => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate etapes_conversation, conversations, envois, tickets, reponses_base, appels_ia, connaissance_versions, connaissance_entrees, connaissance_questions,
      decisions, dossiers_fils, dossiers, fils, passages, parametres restart identity cascade`;
    appelsClaude = [];
    envoyes = [];
    fils = {};
    requetes = [];
    fetchOrigine = globalThis.fetch;
    globalThis.fetch = (async (u: string | URL | Request) => { requetes.push(String(u)); throw new Error('aucun réseau dans ce test'); }) as typeof fetch;
    const [p] = await base.sql`insert into passages (statut, mode) values ('en_cours', 'envoi') returning id`;
    passageId = p!.id as number;
    const d = await decor(FIL, MSG);
    decisionId = d.decisionId;
    dossierId = d.dossierId;
    const info = await creerInformation(base.db, { origine: 'equipe', sujet: 'Boutique', question: 'Avez-vous un magasin physique ?', reponse: PHRASE, sources: [], auteur: 'myriam@exemple.test', etat: 'verifiee' });
    infoId = info.id;
    redige = { couverte: true, phrases: [{ contenu: PHRASE, informations: [infoId] }], question_reformulee: 'Boutique physique ?', citations: ['avez-vous un magasin où je peux'], confiance: 'haute' };
  });
  afterEach(() => { globalThis.fetch = fetchOrigine; });

  async function decor(fil: string, msg: string): Promise<{ decisionId: number; dossierId: number }> {
    await base.sql`insert into fils (id, etat, dernier_message) values (${fil}, 'NOUVEAU', ${msg})`;
    const [d] = await base.sql`insert into dossiers (demandeur_hache, commande, etat, maj_le) values (${H()}, null, 'NOUVEAU', now()) returning id`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d!.id}, ${fil})`;
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, code_message, dossier_id, demandeur_hache, decide_le)
      values (${passageId}, ${fil}, ${msg}, 'v', 'modele_brow_x', 'modele_brow_x', '[]'::jsonb, 'question_produit_attente', '§3.1', false, 'T15', ${d!.id}, ${H()}, now()) returning id`;
    fils[fil] = { id: fil, messages: [message(msg)] } as FilGmail;
    return { decisionId: x!.id as number, dossierId: d!.id as number };
  }
  const reglages = async (r: Record<string, string>) => {
    for (const [cle, valeur] of Object.entries(r)) await base.sql`insert into parametres (cle, valeur) values (${cle}, ${valeur}) on conflict (cle) do update set valeur = excluded.valeur`;
  };
  const outils = (): OutilsEcriture => ({
    lireFil: async (id) => fils[id]!,
    envoyer: async (d) => { envoyes.push(d); return { id: `g${envoyes.length}`, threadId: null }; },
    commandeShopify: async () => null,
    suivi: async () => null,
    creerTicket: async () => { throw new Error('aucun ticket'); },
    horloge: () => HORLOGE,
    attendre: async () => {},
  });
  const ecriture = (o: { client?: typeof client | null; passageMode?: 'ombre' | 'brouillon' | 'envoi'; sansBase?: boolean } = {}) => creerEcriture({
    depot: depotReel(base.db, passageId, 'v'), outils: outils(), boite: BOITE, plafond: 10, passageMode: o.passageMode ?? 'envoi', journal: () => {},
    ...(o.sansBase ? {} : { reponseBase: { depot: depotBaseAutoReel(base.db, passageId), client: o.client === undefined ? client : o.client } }),
  });
  const contexte = (p: Partial<ContexteDecision> & { messages?: number; sortants?: number } = {}): ContexteDecision => ({
    passageId, mode: 'envoi', filId: FIL, messageGmail: MSG, decisionId, rejeu: false, demandeurHache: H(), sortie: sortieT15(), commande: null, expeditions: [],
    entree: {
      objet: 'Question', messages: Array.from({ length: p.messages ?? 1 }, (_x, i) => ({ texte: i === 0 ? QUESTION : 'Autre message.' })),
      fil: { messagesSortants: p.sortants ?? 0 }, expediteur: { nomAffichage: 'Cliente' },
    } as never,
    ...p,
  });
  const lignes = async () => (await base.sql`select code_message, statut, reponse_base_id, modele, detail from envois order by id`).map((l) => [l.code_message, l.statut, l.reponse_base_id === null ? null : 'rb', l.modele]);
  const exceptions = async () => (await base.sql`select motif from decisions where route = 'exception' order by id`).map((l) => l.motif as string);

  it('position automatique, tout ouvert : une ligne BASE à la place de T15 ; à l\'envoi, la réponse relue par son id part, signée, une fois', async () => {
    await reglages(OUVERT);
    const e = ecriture();
    await e.apresDecision(contexte());
    assert.equal(appelsClaude.length, 1, 'un appel au modèle');
    assert.deepEqual(await lignes(), [['BASE', 'planifie', 'rb', 'reponse_base']], 'jamais T15 en plus');
    assert.equal(e.comptes.envoi_planifie_base, 1);
    const [rb] = await base.sql`select chemin, jeu, issue, simulee, dossier_id from reponses_base`;
    assert.deepEqual([rb!.chemin, rb!.jeu, rb!.issue, rb!.simulee, rb!.dossier_id], ['passage', 'auto', 'ok', false, dossierId]);
    assert.equal((await base.sql`select count(*)::int as n from appels_ia where usage = 'reponse_base' and passage_id = ${passageId}`)[0]!.n, 1, 'coût écrit');
    await e.executerDus();
    assert.equal(envoyes.length, 1);
    assert.equal(envoyes[0]!.texte, `Bonjour,\n\n${PHRASE}\n\n${SIGNATURE_CODE}`);
    assert.equal(envoyes[0]!.destinataire, CLIENTE);
    assert.deepEqual((await lignes()).map((l) => l.slice(0, 2)), [['BASE', 'envoye']]);
    assert.deepEqual(await exceptions(), [], 'une réponse complète : aucune exception (ce n\'est pas une réponse d\'attente)');
    assert.deepEqual((await base.sql`select code_modele, issue from etapes_conversation`).map((x) => [x.code_modele, x.issue]), [['BASE', 'envoye']], 'réservée dans la conversation du dossier');
    await e.executerDus();
    assert.equal(envoyes.length, 1, 'jamais deux fois');
    assert.deepEqual(requetes, [], 'aucune requête réseau');
  });

  it('configuration de production (aucun réglage de la base) : T15 comme avant, aucun appel au modèle, aucune ligne BASE ni reponses_base, aucune requête ; passage hors envoi : rien', async () => {
    await reglages({ envoi_actif: 'oui', mode_cron: 'envoi', mode_question_produit: 'envoi' });
    const e = ecriture();
    await e.apresDecision(contexte());
    assert.deepEqual((await lignes()).map((l) => l.slice(0, 3)), [['T15', 'planifie', null]]);
    assert.equal(e.comptes.base_auto_position, 1);
    await base.sql`truncate envois restart identity cascade`;
    await reglages({});
    for (const mode of ['ombre', 'brouillon'] as const) await ecriture({ passageMode: mode }).apresDecision(contexte({ mode }));
    assert.deepEqual(await lignes(), [], 'passage hors envoi : aucune ligne');
    assert.equal(appelsClaude.length, 0);
    assert.equal((await base.sql`select count(*)::int as n from reponses_base`)[0]!.n, 0);
    assert.deepEqual(requetes, []);
  });

  it('P1 sur le vrai branchement (ecritureReelle) : configuration de production, ombre, brouillon, envoi : aucune requête hors jeton, aucun appel au modèle, aucune ligne BASE', async () => {
    const vues: string[] = [];
    globalThis.fetch = (async (url: string | URL | Request) => {
      const u = String(url instanceof Request ? url.url : url);
      vues.push(u);
      if (/oauth2\.googleapis\.com\/token/.test(u)) return new Response(JSON.stringify({ access_token: 'jeton-gmail-fictif', expires_in: 3600 }), { status: 200, headers: { 'content-type': 'application/json' } });
      return new Response('{}', { status: 503 });
    }) as typeof fetch;
    const acces = {
      boite: BOITE, refreshToken: 'r-fictif', clientId: 'c-fictif', clientSecret: 's-fictif',
      futurlog: { baseUrl: 'https://futurlog.invalid', merchantCode: 'M', login: 'l', apiKey: 'k' },
      shopify: { handle: 'boutique-fictive', clientId: 'c', clientSecret: 's', version: '2026-10' },
    };
    for (const mode of ['ombre', 'brouillon', 'envoi'] as const) {
      const e = await ecritureReelle(base.db, acces as never, mode, { passageId, versionRouteur: 'v' }, () => {}, client);
      await e.apresDecision(contexte({ mode }));
    }
    assert.deepEqual(vues.filter((u) => !/oauth2\.googleapis\.com\/token/.test(u)), [], 'aucune requête hors jeton');
    assert.equal(appelsClaude.length, 0, 'aucun appel au modèle');
    assert.deepEqual((await lignes()).filter((l) => l[0] === 'BASE'), []);
    assert.equal((await base.sql`select count(*)::int as n from reponses_base`)[0]!.n, 0);
  });

  it('chaque condition manquante laisse partir T15, sans réponse tirée de la base, comptée', async () => {
    const cas: [string, Record<string, string>, Partial<Parameters<typeof contexte>[0]>, string, number][] = [
      ['plafond mensuel IA absent', { [CLE_PLAFOND_COUT]: '0' }, {}, 'base_auto_plafond_ia', 0],
      ['plafond propre à l\'automatique absent', { reponse_base_auto_max_jour: 'aucun' }, {}, 'base_auto_sans_plafond', 0],
      ['position à confirmer', { geste_reponse_base: 'confirme' }, {}, 'base_auto_position', 0],
      ['deux messages de la cliente', {}, { messages: 2 }, 'base_inadmissible_pas_premier_message', 0],
      ['déjà un envoi sur le fil', {}, { sortants: 1 }, 'base_inadmissible_pas_premier_message', 0],
      ['demandeur non vérifié', {}, { demandeurHache: null }, 'base_auto_demandeur_non_verifie', 0],
      ['plafond par jour réglé atteint', { reponse_base_max_par_jour: '1' }, {}, 'base_plafond_jour', 0],
    ];
    for (const [nom, r, c, compte, appels] of cas) {
      await base.sql`truncate envois, reponses_base, appels_ia restart identity cascade`;
      await base.sql`truncate parametres`;
      await reglages({ ...OUVERT, ...r });
      if (compte === 'base_plafond_jour') await base.sql`insert into appels_ia (usage, modele, jetons_entree, jetons_sortie, cout_usd, version_tarif) values ('reponse_base', 'm', 1, 1, 0, 'v')`;
      appelsClaude = [];
      const e = ecriture();
      await e.apresDecision(contexte(c));
      assert.equal(e.comptes[compte], 1, `${nom} : ${JSON.stringify(e.comptes)}`);
      assert.equal(appelsClaude.length, appels, nom);
      assert.deepEqual((await lignes()).map((l) => l[0]), ['T15'], nom);
    }
  });

  it('un seul compteur pour le passage : plafond par créneau réglé à 1, deux questions : un appel, la seconde reçoit T15', async () => {
    await reglages({ ...OUVERT, reponse_base_max_par_passage: '1' });
    const d2 = await decor('f00000000000k8a2', 'k8-c2');
    const e = ecriture();
    await e.apresDecision(contexte());
    await e.apresDecision(contexte({ filId: 'f00000000000k8a2', messageGmail: 'k8-c2', decisionId: d2.decisionId }));
    assert.equal(appelsClaude.length, 1);
    assert.equal(e.comptes.base_plafond, 1);
    assert.deepEqual((await lignes()).map((l) => l[0]), ['BASE', 'T15']);
  });

  it('plafond du jour de l\'automatique (min des deux réglages) atteint : la réponse écrite ne part pas, T15 part ; sous verrou, deux passages concurrents n\'en planifient qu\'une', async () => {
    await reglages({ ...OUVERT, reponse_base_auto_max_jour: '1' });
    const d2 = await decor('f00000000000k8a2', 'k8-c2');
    const e = ecriture();
    await e.apresDecision(contexte());
    await e.apresDecision(contexte({ filId: 'f00000000000k8a2', messageGmail: 'k8-c2', decisionId: d2.decisionId }));
    assert.deepEqual((await lignes()).map((l) => l[0]), ['BASE', 'T15']);
    assert.equal(e.comptes.base_auto_plafond_jour, 1);
    // Concurrence : deux pools distincts, même plafond 1, deux messages : une seule ligne BASE.
    await base.sql`truncate envois restart identity cascade`;
    const [r1, r2] = await base.sql`select id from reponses_base order by id`;
    const b2 = ouvrir(URL_BASE!);
    try {
      const ligne = (fil: string, msg: string, d: number, rb: number, id: string) => ({
        passageId, decisionId: d, filId: fil, messageGmail: msg, codeMessage: 'T15' as never, modele: 'reponse_base', messageId: id, demandeurHache: H(), commande: null,
        auPlusTot: new Date(AU_PLUS_TOT), transporteur: null, colis: null, prenomHache: null, reponseBaseId: rb,
      });
      const issues = await Promise.all([
        planifierLigneBase(base.db, ligne(FIL, MSG, decisionId, r1!.id as number, '<a1@boite.test>'), 1, new Date()),
        planifierLigneBase(b2.db, ligne('f00000000000k8a2', 'k8-c2', d2.decisionId, r2!.id as number, '<a2@boite.test>'), 1, new Date()),
      ]);
      assert.deepEqual(issues.map((x) => (typeof x === 'number' ? 'ligne' : x)).sort(), ['ligne', 'plafond']);
      // Le message servi par la ligne BASE ne reçoit jamais T15 en plus (index envois_une_reponse_produit) : null, jamais une erreur.
      const [servi] = await base.sql`select fil_id, message_gmail, decision_id from envois where code_message = 'BASE'`;
      const t15 = { ...ligne(servi!.fil_id as string, servi!.message_gmail as string, servi!.decision_id as number, 0, '<a3@boite.test>'), codeMessage: 'T15' as never, modele: 't15' };
      const { reponseBaseId: _rb, ...sansBase } = t15;
      assert.equal(await depotReel(base.db, passageId, 'v').planifier(sansBase as never), null);
      assert.deepEqual((await lignes()).map((l) => l[0]), ['BASE']);
    } finally {
      await b2.fermer();
    }
  });

  it('à l\'envoi : information changée, position redescendue, ligne d\'un autre dossier : annulée avec exception, rien ne part, aucune T15 derrière', async () => {
    const essais: [string, () => Promise<void>, string][] = [
      ['information changée', async () => { await base.sql`update connaissance_entrees set empreinte = ${'f'.repeat(64)} where id = ${infoId}`; }, 'envoi_annule_base_perimee'],
      // BASE-NON-VALIDEE-1221 : une fiche repassée « À vérifier » reste lisible ; écartée, elle ne l'est plus.
      ['information écartée', async () => { await base.sql`update connaissance_entrees set etat = 'ecartee' where id = ${infoId}`; }, 'envoi_annule_base_perimee'],
      ['position redescendue', async () => { await reglages({ geste_reponse_base: 'confirme' }); }, 'envoi_annule_base_position'],
      ['autre dossier', async () => {
        const [d] = await base.sql`insert into dossiers (demandeur_hache, commande, etat, maj_le) values (${H()}, null, 'NOUVEAU', now()) returning id`;
        await base.sql`update reponses_base set dossier_id = ${d!.id}`;
      }, 'envoi_annule_base_ligne_refusee'],
      // Un message de la cliente arrivé depuis : jamais l'annulation muette d'une ligne du routeur (aucune T15 ne suivra), toujours une exception.
      ['nouveau message', async () => { fils[FIL] = { id: FIL, messages: [message(MSG), { ...message('k8-c9', 'Et aussi une autre question.'), date: Date.parse('2026-11-10T08:00:00Z') }] } as FilGmail; }, 'envoi_annule_nouveau_message'],
      // Nom d'affichage relu dans le fil, présent dans le texte : la garde du nom de la cliente, rejouée à l'envoi, refuse.
      ['nom de la cliente dans le texte', async () => { fils[FIL] = { id: FIL, messages: [{ ...message(MSG), de: { nom: 'Professionnel', adresse: CLIENTE } }] } as FilGmail; }, 'envoi_annule_base_filtre'],
    ];
    for (const [nom, gacher, motif] of essais) {
      await base.sql`truncate etapes_conversation, envois, reponses_base, appels_ia restart identity cascade`;
      await base.sql`delete from decisions where route = 'exception'`;
      await base.sql`update connaissance_entrees set etat = 'verifiee'`;
      await base.sql`truncate parametres`;
      await reglages(OUVERT);
      const [i] = await base.sql`select empreinte from connaissance_entrees where id = ${infoId}`;
      const e = ecriture();
      await e.apresDecision(contexte());
      assert.deepEqual((await lignes()).map((l) => l[0]), ['BASE'], nom);
      await gacher();
      envoyes = [];
      await e.executerDus();
      assert.equal(envoyes.length, 0, nom);
      assert.deepEqual((await lignes()).map((l) => l.slice(0, 2)), [['BASE', 'annule']], nom);
      assert.deepEqual(await exceptions(), [motif], nom);
      await base.sql`update connaissance_entrees set empreinte = ${i!.empreinte} where id = ${infoId}`;
      fils[FIL] = { id: FIL, messages: [message(MSG)] } as FilGmail;
    }
  });

  it('gardes rejouées sur le texte masqué : une réponse qui nomme un produit du catalogue et cite sa mesure part', async () => {
    const produit = await creerInformation(base.db, {
      origine: 'equipe', sujet: 'Kit', produitId: 9, produitTitre: 'Kit Lash Lift Pro', question: 'Que contient le Kit Lash Lift Pro ?',
      reponse: 'Le Kit Lash Lift Pro contient un flacon de 5 ml de lotion.', sources: [], auteur: 'myriam@exemple.test', etat: 'verifiee',
    });
    fils[FIL] = { id: FIL, messages: [message(MSG, 'Bonjour, que contient le Kit Lash Lift Pro exactement ?')] } as FilGmail;
    redige = { couverte: true, phrases: [{ contenu: 'Le Kit Lash Lift Pro contient un flacon de 5 ml de lotion.', informations: [produit.id] }], question_reformulee: 'Contenu du kit ?', citations: ['que contient le Kit Lash Lift Pro'], confiance: 'haute' };
    await reglages(OUVERT);
    const e = ecriture();
    await e.apresDecision({ ...contexte(), entree: { ...(contexte().entree as object), messages: [{ texte: 'Bonjour, que contient le Kit Lash Lift Pro exactement ?' }] } as never });
    assert.deepEqual((await lignes()).map((l) => l[0]), ['BASE'], JSON.stringify(e.comptes));
    await e.executerDus();
    assert.equal(envoyes.length, 1, JSON.stringify(e.comptes));
    assert.match(envoyes[0]!.texte, /^Bonjour,\n\nLe Kit Lash Lift Pro contient un flacon de 5 ml de lotion\.\n\n/);
  });
  it('passage interrompu après une ligne BASE : le passage suivant ne voit pas la décision T15 comme sans ligne (jamais T15 rattrapée derrière)', async () => {
    await reglages(OUVERT);
    await ecriture().apresDecision(contexte());
    assert.deepEqual((await lignes()).map((l) => l[0]), ['BASE']);
    await base.sql`update passages set statut = 'echec', erreur = 'interrompu' where id = ${passageId}`;
    const [p2] = await base.sql`insert into passages (statut, mode) values ('en_cours', 'envoi') returning id`;
    const depuis = new Date(Date.now() - 86_400_000);
    assert.deepEqual(await depotReel(base.db, p2!.id as number, 'v').decisionsSansLigne(depuis), [], 'la ligne BASE du même message tient lieu de ligne');
    await base.sql`update envois set message_gmail = 'autre-message'`;
    assert.deepEqual((await depotReel(base.db, p2!.id as number, 'v').decisionsSansLigne(depuis)).map((x) => x.id), [decisionId], 'témoin : une ligne BASE d\'un autre message ne compte pas');
  });
});

// Réponses passées de l'équipe vers la base (H12 h, lot K9) par le chemin réel : vrai magasin, vraie création (creerInformation), base jetable locale
// (SAV_TEST_DATABASE_URL, migrations appliquées), Gmail doublé (lireFil) puis, pour `main`, le vrai connecteur sur un fetch global bouchonné.
// Fixtures fictives : aucune donnée de cliente, aucun appel réseau, aucun appel d'IA.
import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { ErreurGmail, reessais } from '../connectors/gmail.ts';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import type { Source } from '../core/connaissance-controle.ts';
import { candidates, creerInformation, ecarterInformation, modifierInformation, verifierInformation } from '../store/connaissance.ts';
import { CLE_CURSEUR_BOITE } from '../store/connaissance-boite.ts';
import { ouvrir } from '../store/db.ts';
import type { Base } from '../store/db.ts';
import { ecrireDernierAuteur } from '../store/dernier-auteur.ts';
import { ingererBoite, main, pairesDuFil } from './connaissance-boite.ts';
import { nosEnvois } from './entree.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const MAINTENANT = new Date('2026-11-21T09:30:00Z');
const BOITE = 'sav@browx-fictif.test';
const CLIENTE = { nom: 'Jeanne Fictive', adresse: 'jeanne.fictive@exemple.test' };
const EQUIPE = { nom: 'Service Brow.X', adresse: BOITE };
const P1 = 'La Teinture Sourcils Brun se mélange avec l’oxydant avant la pose sur les sourcils.';
const P2 = 'Il faut bien nettoyer et sécher les sourcils avant d’appliquer le produit.';
// Demande piégée : nom, e-mail, téléphone, adresse, n° de commande dans le message de la cliente ; rien de cela ne doit entrer en base.
const DEMANDE = 'Bonjour, comment utiliser la teinture sourcils brun ? Ma commande #15400.\nJeanne Fictive\n12 rue des Lilas, 75011 Paris\n06 12 34 56 78\njeanne.fictive@exemple.test';
const REPONSE = `Bonjour Jeanne,\n\n${P1}\n${P2}\n\nBelle journée à vous,\nCamille Exemplaire\nL’équipe Brow.X Professionnel\n\nLe ven. 20 nov. 2026 à 10:00, Jeanne Fictive <jeanne.fictive@exemple.test> a écrit :\n> ${DEMANDE.split('\n').join('\n> ')}`;
const PIEGES = ['Jeanne', 'Fictive', 'Camille', 'Exemplaire', '15400', 'Lilas', '75011', '06 12', 'exemple.test', 'browx-fictif'];

const message = (id: string, de: { nom: string; adresse: string }, a: { nom: string; adresse: string }[], texte: string, date: number, labels: string[] = ['INBOX']): MessageGmail => ({
  id, labelIds: labels, date, entetes: { 'message-id': `<${id}@exemple.test>` }, de, repondreA: null, a, objet: 'Question produit', texte, piecesJointes: false,
});
const filFictif = (id: string, reponse = REPONSE, labelsReponse = ['SENT']): FilGmail => ({
  id, messages: [
    message(`${id}-m1`, CLIENTE, [{ nom: '', adresse: BOITE }], DEMANDE, Date.parse('2026-11-20T09:00:00Z')),
    message(`${id}-m2`, EQUIPE, [CLIENTE], reponse, Date.parse('2026-11-20T10:00:00Z'), labelsReponse),
  ],
});

describe('réponses passées de l’équipe : formulaire de contact (sans base)', () => {
  it('la cliente est l’adresse de réponse du formulaire, son nom vient du champ Nom, la demande est le champ Message', () => {
    const formulaire: MessageGmail = {
      ...message('w-m1', { nom: 'Boutique', adresse: 'mailer@shopify.com' }, [{ nom: '', adresse: BOITE }],
        'Nom: Jeanne Fictive\nE-mail: jeanne.fictive@exemple.test\nMessage: Comment utiliser la teinture sourcils brun ?', Date.parse('2026-11-20T09:00:00Z')),
      objet: 'Nouveau message de client', repondreA: { nom: '', adresse: CLIENTE.adresse },
    };
    const reponse = message('w-m2', EQUIPE, [{ nom: '', adresse: CLIENTE.adresse }], `Bonjour,\n\n${P1}`, Date.parse('2026-11-20T10:00:00Z'), ['SENT']);
    const { paires, sansDemande } = pairesDuFil({ id: 'w', messages: [formulaire, reponse] }, BOITE, nosEnvois(null));
    assert.equal(sansDemande, 0);
    assert.equal(paires.length, 1);
    assert.equal(paires[0]!.demande, 'Comment utiliser la teinture sourcils brun ?');
    assert.ok(paires[0]!.noms.some((n) => /fictive/i.test(n)), JSON.stringify(paires[0]!.noms));
    assert.equal(paires[0]!.reponse, `Bonjour,\n\n${P1}`);
  });
});

describe('réponses passées de l’équipe vers la base, sur Postgres', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let lus: string[];
  let journal: string[];
  const fils = new Map<string, FilGmail | Error>();
  const sources = { lireFil: async (id: string): Promise<FilGmail> => { lus.push(id); const f = fils.get(id); if (f === undefined || f instanceof Error) throw f ?? new Error('absent'); return f; } };
  const ingerer = (o: { ecrire?: boolean; max?: number } = {}) =>
    ingererBoite({ db: base.db, sources, boite: BOITE, maintenant: MAINTENANT, ecrire: o.ecrire ?? true, max: o.max ?? 50, journal: (l) => journal.push(l) });
  const ouvrirBoite = () => base.sql`insert into parametres (cle, valeur) values ('connaissance_boite_active', 'oui') on conflict (cle) do update set valeur = 'oui'`;
  const entrees = () => base.sql<{ id: number; etat: string; cree_par: string; version: number; produit_id: string; question: string; reponse: string; empreinte: string }[]>`
    select id, etat, cree_par, version, produit_id, question, reponse, empreinte from connaissance_entrees where origine = 'equipe' order by id`;
  const curseur = async () => (await base.sql<{ valeur: string }[]>`select valeur from curseurs where cle = ${CLE_CURSEUR_BOITE}`)[0]?.valeur ?? null;
  let passage = 0;
  // Fil connu de la base, rangé T15 (ou question_produit par l'IA), vu à `vu` ; sans dernier_message_le, comme un fil d'avant le lot E1.
  async function filEnBase(id: string, o: { code?: string | null; sousCategorie?: string; vu?: string } = {}) {
    await base.sql`insert into fils (id, etat, vu_le) values (${id}, 'HUMAIN', ${o.vu ?? '2026-11-20T10:00:00.123456Z'}::timestamptz)`;
    const [d] = await base.sql<{ id: number }[]>`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, code_message, actions, motif, regle, urgente)
      values (${passage}, ${id}, ${`${id}-m1`}, 'v', 'exception', 'exception', ${o.code === undefined ? 'T15' : o.code}, '[]'::jsonb, 'question_produit_attente', 'x', false) returning id`;
    if (o.sousCategorie) await base.sql`insert into sous_categories (decision_id, source, sous_categorie) values (${d!.id}, 'ia', ${o.sousCategorie})`;
    return d!.id;
  }

  before(() => { base = ouvrir(URL_BASE!); });
  beforeEach(async () => {
    lus = [];
    journal = [];
    fils.clear();
    await base.sql`truncate reponses_base, connaissance_versions, connaissance_entrees, connaissance_questions cascade`;
    await base.sql`truncate envois_manuels, envois, sous_categories, decisions, dossiers_fils, fils restart identity cascade`;
    await base.sql`delete from curseurs where cle = ${CLE_CURSEUR_BOITE}`;
    await base.sql`delete from parametres where cle in ('connaissance_boite_active', 'interrupteur_arret')`;
    const [p] = await base.sql<{ id: number }[]>`insert into passages (statut, mode) values ('reussi', 'ombre') returning id`;
    passage = p!.id;
    await creerInformation(base.db, {
      origine: 'fiche_shopify', auteur: 'service', sujet: 'Teintures', produitId: 101, produitTitre: 'Teinture Sourcils Brun', produitEnLigne: true,
      question: 'Qu’est-ce que Teinture Sourcils Brun ?', reponse: 'Teinture pour les sourcils, à mélanger avec son oxydant.',
      sources: [{ type: 'shopify', url: 'https://boutique.exemple.test/products/teinture', titre: 'Fiche produit', lu_le: MAINTENANT.toISOString() }], empreinteFiche: 'a'.repeat(64),
    });
  });
  after(async () => { await base?.fermer(); });

  it('M13 : réglage absent (coupé par défaut) : aucune lecture Gmail, rien d’écrit', async () => {
    await filEnBase('f1');
    fils.set('f1', filFictif('f1'));
    const b = await ingerer();
    assert.equal(b.etat, 'coupe');
    assert.deepEqual(lus, []);
    assert.equal((await entrees()).length, 0);
    assert.equal(await curseur(), null);
  });

  it('interrupteur d’arrêt : aucune lecture, avant comme pendant la tournée', async () => {
    await ouvrirBoite();
    for (const id of ['f1', 'f2']) { await filEnBase(id, { vu: `2026-11-20T10:00:0${id.slice(1)}Z` }); fils.set(id, filFictif(id)); }
    await base.sql`insert into parametres (cle, valeur) values ('interrupteur_arret', 'oui')`;
    assert.equal((await ingerer()).etat, 'arret');
    assert.deepEqual(lus, []);
    await base.sql`delete from parametres where cle = 'interrupteur_arret'`;
    // Arrêt posé pendant la lecture du premier fil : le second n'est jamais lu.
    const lireFil = sources.lireFil;
    const b = await ingererBoite({ db: base.db, boite: BOITE, maintenant: MAINTENANT, ecrire: true, max: 50, journal: () => {}, sources: { lireFil: async (id) => {
      const f = await lireFil(id);
      await base.sql`insert into parametres (cle, valeur) values ('interrupteur_arret', 'oui') on conflict (cle) do update set valeur = 'oui'`;
      return f;
    } } });
    assert.equal(b.etat, 'arret');
    assert.deepEqual(lus, ['f1']);
  });

  it('M14 et M9 : à blanc, rien d’écrit ni le curseur ; avec --ecrire, une entrée « À vérifier » du service, version 1, curseur avancé', async () => {
    await ouvrirBoite();
    await filEnBase('f1');
    fils.set('f1', filFictif('f1'));
    const blanc = await ingerer({ ecrire: false });
    assert.equal(blanc.mode, 'a_blanc');
    assert.equal(blanc.retenues, 1);
    assert.equal(blanc.ecrites, 0);
    assert.equal((await entrees()).length, 0);
    assert.equal(await curseur(), null);
    const b = await ingerer();
    assert.equal(b.ecrites, 1);
    const [e] = await entrees();
    assert.equal(e?.etat, 'proposee');
    assert.equal(e?.cree_par, 'service');
    assert.equal(e?.version, 1);
    assert.equal(Number(e?.produit_id), 101);
    assert.equal(e?.reponse, `${P1} ${P2}`);
    const versions = await base.sql<{ version: number; etat: string; motif: string; auteur: string }[]>`select version, etat, motif, auteur from connaissance_versions where entree_id = ${e!.id}`;
    assert.deepEqual(versions.map((v) => ({ ...v })), [{ version: 1, etat: 'proposee', motif: 'creation', auteur: 'service' }]);
    assert.match(await curseur() ?? '', /\|f1$/);
  });

  it('M12 et M17 : fixtures piégées, aucune donnée de la cliente ni identifiant du fil dans la ligne, sa version, le curseur hors clé, ni le journal', async () => {
    await ouvrirBoite();
    await filEnBase('fil-piege-7');
    fils.set('fil-piege-7', filFictif('fil-piege-7'));
    // Second fil : la réponse elle-même porte un téléphone et un n° de commande ; rien n'est écrit pour lui.
    await filEnBase('fil-piege-8', { vu: '2026-11-20T11:00:00Z' });
    fils.set('fil-piege-8', filFictif('fil-piege-8', `Bonjour,\n\n${P1}\nAppelez-nous au 06 12 34 56 78 pour la commande #15401.\n${P2}`));
    // Troisième fil : la cliente parle de grossesse ; la réponse, même propre, n'est jamais écrite.
    await filEnBase('fil-piege-9', { vu: '2026-11-20T12:00:00Z' });
    const f9 = filFictif('fil-piege-9');
    f9.messages[0] = { ...f9.messages[0]!, texte: 'Je suis enceinte, puis-je utiliser la teinture sourcils brun ?' };
    fils.set('fil-piege-9', f9);
    const b = await ingerer();
    assert.equal(b.ecrites, 1);
    assert.equal(b.refus.donnee_personnelle, 1);
    assert.equal(b.refus.sante, 1);
    const lignes = JSON.stringify(await base.sql`select * from connaissance_entrees where origine = 'equipe'`);
    const versions = JSON.stringify(await base.sql`select * from connaissance_versions v join connaissance_entrees e on e.id = v.entree_id where e.origine = 'equipe'`);
    const sortie = journal.join('\n');
    for (const t of [...PIEGES, 'fil-piege', '-m1', '-m2', '@']) {
      assert.ok(!lignes.includes(t), `ligne : ${t}`);
      assert.ok(!versions.includes(t), `version : ${t}`);
      assert.ok(!sortie.includes(t), `journal : ${t}`);
    }
    for (const t of [P1.slice(0, 20), 'sourcils', 'Bonjour']) assert.ok(!sortie.includes(t), `journal sans texte : ${t}`);
  });

  it('M5 : envoi du service, envoi de l’application et brouillon ne sont jamais une réponse de l’équipe', async () => {
    await ouvrirBoite();
    const d1 = await filEnBase('f1');
    await base.sql`insert into envois (passage_id, decision_id, fil_id, message_gmail, code_message, modele, message_id, statut, gmail_message_id)
      values (${passage}, ${d1}, 'f1', 'f1-m1', 'T15', 'client-question-produit', '<autre@exemple.test>', 'envoye', 'f1-m2')`;
    await filEnBase('f2', { vu: '2026-11-20T10:00:01Z' });
    await base.sql`insert into envois_manuels (fil_id, auteur, message_gmail, demandeur_hache, empreinte, message_id, statut) values ('f2', 'myriam@exemple.test', 'f2-m1', 'h', 'e', '<f2-m2@exemple.test>', 'envoye')`;
    await filEnBase('f3', { vu: '2026-11-20T10:00:02Z' });
    for (const id of ['f1', 'f2']) fils.set(id, filFictif(id));
    fils.set('f3', filFictif('f3', REPONSE, ['DRAFT']));
    // Réponse automatique de la boîte (répondeur) : jamais une réponse de l'équipe.
    await filEnBase('f4', { vu: '2026-11-20T10:00:03Z' });
    const f4 = filFictif('f4');
    f4.messages[1] = { ...f4.messages[1]!, entetes: { ...f4.messages[1]!.entetes, 'auto-submitted': 'auto-replied' } };
    fils.set('f4', f4);
    const b = await ingerer();
    assert.deepEqual(lus, ['f1', 'f2', 'f3', 'f4']);
    assert.equal(b.reponses, 0);
    assert.equal((await entrees()).length, 0);
  });

  it('réponse de l’équipe : adressée à une cliente du fil seulement ; noms des en-têtes cherchés même en minuscules', async () => {
    await ouvrirBoite();
    await filEnBase('f1');
    const f1 = filFictif('f1');
    f1.messages[1] = { ...f1.messages[1]!, a: [{ nom: 'Collègue', adresse: 'collegue@browx-fictif.test' }] };
    fils.set('f1', f1);
    await filEnBase('f2', { vu: '2026-11-20T10:00:01Z' });
    const f2 = filFictif('f2', `Bonjour,\n\n${P1}\nLa teinture convient à jeanne comme à toutes les clientes du salon.`);
    f2.messages[0] = { ...f2.messages[0]!, texte: 'Bonjour, comment utiliser la teinture sourcils brun ?' };
    fils.set('f2', f2);
    const b = await ingerer();
    assert.equal(b.reponses, 1);
    assert.equal(b.refus.donnee_personnelle, 1);
    assert.equal((await entrees()).length, 0);
  });

  it('M10 : deux fils au même texte, une ligne ; relancer n’écrit rien en double ; une entrée écartée n’est jamais recréée', async () => {
    await ouvrirBoite();
    await filEnBase('f1');
    await filEnBase('f2', { vu: '2026-11-20T10:00:01Z' });
    for (const id of ['f1', 'f2']) fils.set(id, filFictif(id));
    const blanc = await ingerer({ ecrire: false });
    assert.deepEqual([blanc.retenues, blanc.doublons, blanc.ecrites], [2, 1, 0]);
    const b = await ingerer();
    assert.equal(b.ecrites, 1);
    assert.equal(b.doublons, 1);
    await base.sql`delete from curseurs where cle = ${CLE_CURSEUR_BOITE}`;
    assert.equal((await ingerer()).ecrites, 0);
    const [e] = await entrees();
    await ecarterInformation(base.db, { id: e!.id, empreinteVue: e!.empreinte, auteur: 'myriam@exemple.test' });
    await base.sql`delete from curseurs where cle = ${CLE_CURSEUR_BOITE}`;
    assert.equal((await ingerer()).ecrites, 0);
    assert.deepEqual((await entrees()).map((x) => x.etat), ['ecartee']);
  });

  it('S1 : entrée corrigée par l’équipe, puis la cliente répond sur le fil : le texte d’origine ne revient jamais en double', async () => {
    await ouvrirBoite();
    await filEnBase('f1');
    fils.set('f1', filFictif('f1'));
    assert.equal((await ingerer()).ecrites, 1);
    const [e] = await base.sql<{ id: number; empreinte: string; sujet: string; question: string; sources: Source[] }[]>`
      select id, empreinte, sujet, question, sources from connaissance_entrees where origine = 'equipe'`;
    await modifierInformation(base.db, { id: e!.id, empreinteVue: e!.empreinte, sujet: e!.sujet, produitId: 101, produitTitre: 'Teinture Sourcils Brun', question: e!.question,
      reponse: `${P1} Le mélange se fait dans un bol propre et sec.`, sources: e!.sources, auteur: 'myriam@exemple.test' });
    // La cliente répond « merci » : le passage relève le dernier message du fil, qui repasse après le curseur.
    await ecrireDernierAuteur(base.db, 'f1', 'cliente', new Date('2026-11-22T08:00:00Z'));
    lus = [];
    const b = await ingerer();
    assert.deepEqual(lus, ['f1'], 'le fil est bien relu');
    assert.equal(b.ecrites, 0);
    assert.equal(b.doublons, 1);
    assert.deepEqual((await entrees()).map((x) => x.reponse), [`${P1} Le mélange se fait dans un bol propre et sec.`]);
  });

  it('M11 : l’entrée « À vérifier » n’est candidate d’aucun jeu ; vérifiée par une personne, elle l’est', async () => {
    await ouvrirBoite();
    await filEnBase('f1');
    fils.set('f1', filFictif('f1'));
    await ingerer();
    const [e] = await entrees();
    const demande = { mots: ['teinture', 'oxydant'], produitIds: [101] };
    for (const jeu of ['confirme', 'auto'] as const) assert.ok(!(await candidates(base.db, { ...demande, jeu })).some((c) => c.id === e!.id), jeu);
    await verifierInformation(base.db, { id: e!.id, empreinteVue: e!.empreinte, auteur: 'myriam@exemple.test' });
    for (const jeu of ['confirme', 'auto'] as const) assert.ok((await candidates(base.db, { ...demande, jeu })).some((c) => c.id === e!.id), jeu);
  });

  it('M15 : fil illisible compté, curseur arrêté avant lui, les autres fils lus ; la tournée suivante le relit', async () => {
    await ouvrirBoite();
    for (const [i, id] of ['f1', 'f2', 'f3'].entries()) await filEnBase(id, { vu: `2026-11-20T10:00:0${i}Z` });
    fils.set('f1', filFictif('f1'));
    fils.set('f2', new ErreurGmail(500, 'Gmail HTTP 500 (backendError)', 'backendError'));
    fils.set('f3', filFictif('f3', `Bonjour,\n\n${P2}\nLe pinceau de la Teinture Sourcils Brun dépose la couleur poil par poil.`));
    const b = await ingerer();
    assert.equal(b.illisibles, 1);
    assert.deepEqual(lus, ['f1', 'f2', 'f3']);
    assert.equal(b.ecrites, 2);
    assert.match(await curseur() ?? '', /\|f1$/);
    fils.set('f2', filFictif('f2'));
    lus = [];
    const suite = await ingerer();
    assert.deepEqual(lus, ['f2', 'f3']);
    assert.equal(suite.ecrites, 0);
    assert.equal(suite.doublons, 2);
    assert.match(await curseur() ?? '', /\|f3$/);
  });

  it('S2 : fil introuvable pour de bon (404, 410) : compté à part, le curseur le dépasse, les fils au-delà de --max sont lus à la tournée suivante', async () => {
    await ouvrirBoite();
    for (const [i, id] of ['f1', 'f2', 'f3', 'f4'].entries()) await filEnBase(id, { vu: `2026-11-20T10:00:0${i}Z` });
    fils.set('f1', new ErreurGmail(404, 'Gmail HTTP 404 (notFound)', 'notFound'));
    fils.set('f2', filFictif('f2'));
    fils.set('f3', filFictif('f3', `Bonjour,\n\n${P2}\nLe pinceau de la Teinture Sourcils Brun dépose la couleur poil par poil.`));
    // Dernier fil de la tournée introuvable : le curseur le dépasse quand même.
    fils.set('f4', new ErreurGmail(410, 'Gmail HTTP 410 (gone)', 'gone'));
    const b = await ingerer({ max: 2 });
    assert.deepEqual(lus, ['f1', 'f2']);
    assert.deepEqual([b.illisibles, b.introuvables, b.ecrites], [0, 1, 1]);
    assert.match(await curseur() ?? '', /\|f2$/);
    lus = [];
    const suite = await ingerer({ max: 2 });
    assert.deepEqual(lus, ['f3', 'f4']);
    assert.deepEqual([suite.illisibles, suite.introuvables, suite.ecrites], [0, 1, 1]);
    assert.match(await curseur() ?? '', /\|f4$/);
  });

  it('S3 : refus permanent propre à un fil (400) : sauté et compté, le curseur le dépasse ; 401, 403, 429 et 500 restent passagers (illisibles, curseur arrêté avant le fil)', async () => {
    await ouvrirBoite();
    for (const [i, id] of ['f1', 'f2', 'f3'].entries()) await filEnBase(id, { vu: `2026-11-20T10:00:0${i}Z` });
    fils.set('f1', new ErreurGmail(400, 'Gmail HTTP 400 (invalidArgument)', 'invalidArgument'));
    fils.set('f2', filFictif('f2'));
    fils.set('f3', new ErreurGmail(400, 'Gmail HTTP 400 (failedPrecondition)', 'failedPrecondition'));
    const b = await ingerer({ max: 5 });
    assert.deepEqual(lus, ['f1', 'f2', 'f3']);
    assert.deepEqual([b.sautes, b.illisibles, b.introuvables, b.ecrites], [2, 0, 0, 1]);
    assert.match(await curseur() ?? '', /\|f3$/, 'le curseur dépasse les deux fils sautés, dont le dernier');
    assert.match(journal.join('\n'), /"sautes":2,/, 'dit dans le bilan');
    // Le même fil n'est pas relu à la tournée suivante.
    lus = [];
    await ingerer({ max: 5 });
    assert.deepEqual(lus, []);
    // Erreurs qui ne disent rien du fil : jamais sautées.
    for (const [statut, code] of [[401, 'authError'], [403, 'forbidden'], [429, 'rateLimitExceeded'], [500, 'backendError'], [408, 'timeout']] as const) {
      await base.sql`delete from curseurs where cle = ${CLE_CURSEUR_BOITE}`;
      lus = [];
      fils.set('f1', new ErreurGmail(statut, `Gmail HTTP ${statut} (${code})`, code));
      const r = await ingerer({ max: 1 });
      assert.deepEqual([r.sautes, r.illisibles], [0, 1], `${statut}`);
      assert.equal(await curseur(), null, `${statut} : curseur non avancé`);
    }
  });

  it('S3 : la cliente a parlé de santé dans un message plus ancien du fil : la réponse n’est jamais écrite', async () => {
    await ouvrirBoite();
    await filEnBase('f1');
    const f1 = filFictif('f1');
    f1.messages.unshift(message('f1-m0', CLIENTE, [{ nom: '', adresse: BOITE }], 'Je suis enceinte de trois mois.', Date.parse('2026-11-20T08:00:00Z')));
    f1.messages[1] = { ...f1.messages[1]!, texte: 'Bonjour, comment utiliser la teinture sourcils brun ?' };
    fils.set('f1', f1);
    const b = await ingerer();
    assert.deepEqual([b.ecrites, b.refus.sante], [0, 1]);
    assert.equal((await entrees()).length, 0);
  });

  it('S4 : réglage coupé pendant la tournée : le fil suivant n’est pas lu, l’état dit « coupe » (pas l’arrêt d’urgence)', async () => {
    await ouvrirBoite();
    for (const id of ['f1', 'f2']) { await filEnBase(id, { vu: `2026-11-20T10:00:0${id.slice(1)}Z` }); fils.set(id, filFictif(id)); }
    const lireFil = sources.lireFil;
    const b = await ingererBoite({ db: base.db, boite: BOITE, maintenant: MAINTENANT, ecrire: true, max: 50, journal: () => {}, sources: { lireFil: async (id) => {
      const f = await lireFil(id);
      await base.sql`update parametres set valeur = 'non' where cle = 'connaissance_boite_active'`;
      return f;
    } } });
    assert.equal(b.etat, 'coupe');
    assert.deepEqual(lus, ['f1']);
  });

  it('quota journalier de Gmail : la tournée s’arrête, le curseur reste avant le fil', async () => {
    await ouvrirBoite();
    for (const [i, id] of ['f1', 'f2'].entries()) await filEnBase(id, { vu: `2026-11-20T10:00:0${i}Z` });
    fils.set('f1', new ErreurGmail(403, 'Gmail HTTP 403 (dailyLimitExceeded)', 'dailyLimitExceeded'));
    fils.set('f2', filFictif('f2'));
    const b = await ingerer();
    assert.equal(b.etat, 'quota');
    assert.deepEqual(lus, ['f1']);
    assert.equal(await curseur(), null);
  });

  it('sélection : T15 ou question_produit de l’IA seulement ; 60 fils vus au même instant parcourus en deux tournées de 50', async () => {
    await ouvrirBoite();
    await filEnBase('hors', { code: 'T1' });
    await filEnBase('avant-achat', { code: null, sousCategorie: 'question_avant_achat' });
    await filEnBase('ia', { code: null, sousCategorie: 'question_produit' });
    await ingerer();
    assert.deepEqual(lus, ['ia']);
    await base.sql`truncate sous_categories, decisions, fils restart identity cascade`;
    await base.sql`delete from curseurs where cle = ${CLE_CURSEUR_BOITE}`;
    const ids = Array.from({ length: 60 }, (_, k) => `g${String(k).padStart(2, '0')}`);
    // Un seul insert : les 60 fils partagent le même instant de première vue (now() d'une transaction), à la microseconde.
    await base.sql`insert into fils (id, etat) select unnest(${ids}::text[]), 'HUMAIN'`;
    await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, code_message, actions, motif, regle, urgente)
      select ${passage}, id, id || '-m1', 'v', 'exception', 'exception', 'T15', '[]'::jsonb, 'question_produit_attente', 'x', false from fils`;
    for (const id of ids) fils.set(id, { id, messages: [message(`${id}-m1`, CLIENTE, [{ nom: '', adresse: BOITE }], DEMANDE, Date.parse('2026-11-20T09:00:00Z'))] });
    lus = [];
    await ingerer({ max: 50 });
    assert.equal(lus.length, 50);
    await ingerer({ max: 50 });
    assert.deepEqual([...new Set(lus)].sort(), ids);
    assert.equal(lus.length, 60);
  });

  describe('main : vrai connecteur Gmail sur un fetch bouchonné, aucun appel d’IA', () => {
    const fetchOriginal = globalThis.fetch;
    let appels: string[];
    const b64 = (t: string) => Buffer.from(t, 'utf8').toString('base64url');
    const brut = (m: MessageGmail) => ({
      id: m.id, labelIds: m.labelIds, internalDate: String(m.date), payload: { mimeType: 'text/plain', body: { data: b64(m.texte) }, headers: [
        { name: 'From', value: `${m.de.nom} <${m.de.adresse}>` }, { name: 'To', value: m.a.map((x) => (x.nom ? `${x.nom} <${x.adresse}>` : x.adresse)).join(', ') },
        { name: 'Subject', value: m.objet }, { name: 'Message-ID', value: m.entetes['message-id']! },
      ] },
    });
    const env = () => ({ DATABASE_URL: URL_BASE, GOOGLE_REFRESH_TOKEN: 'r', GOOGLE_CLIENT_ID: 'c', GOOGLE_CLIENT_SECRET: 's', SAV_MAILBOX: BOITE });
    beforeEach(() => {
      appels = [];
      reessais.max = 0;
      globalThis.fetch = (async (u: string | URL | Request) => {
        const url = String(u);
        appels.push(url);
        if (/oauth2\.googleapis\.com\/token/.test(url)) return new Response(JSON.stringify({ access_token: 'jeton-gmail-fictif', expires_in: 3600 }), { status: 200 });
        const id = /\/threads\/([^?]+)\?format=full$/.exec(url)?.[1];
        const f = id ? fils.get(decodeURIComponent(id)) : undefined;
        if (f && !(f instanceof Error)) return new Response(JSON.stringify({ id: f.id, historyId: '1', messages: f.messages.map(brut) }), { status: 200 });
        if (id === 'supprime') return new Response(JSON.stringify({ error: { code: 404, errors: [{ reason: 'notFound' }] } }), { status: 404 });
        throw new Error(`requête inattendue : ${url}`);
      }) as typeof fetch;
    });
    afterEach(() => { globalThis.fetch = fetchOriginal; });

    it('coupé, puis interrupteur : sortie 0, aucune requête (jeton compris), rien d’écrit', async () => {
      await filEnBase('f1');
      fils.set('f1', filFictif('f1'));
      assert.equal(await main(['--ecrire'], env()), 0);
      await ouvrirBoite();
      await base.sql`insert into parametres (cle, valeur) values ('interrupteur_arret', 'oui')`;
      assert.equal(await main(['--ecrire'], env()), 0);
      assert.deepEqual(appels, []);
      assert.equal((await entrees()).length, 0);
    });

    it('S2 par le vrai connecteur : Gmail répond 404 pour une conversation supprimée ; comptée à part, curseur au-delà, sortie 0', async () => {
      await ouvrirBoite();
      await filEnBase('supprime');
      await filEnBase('f2', { vu: '2026-11-20T10:00:01Z' });
      fils.set('f2', filFictif('f2'));
      const lignes: string[] = [];
      const log = console.log;
      console.log = (l: string) => { lignes.push(String(l)); };
      try {
        assert.equal(await main(['--ecrire'], env()), 0);
      } finally { console.log = log; }
      assert.ok(appels.some((u) => /threads\/supprime\?format=full$/.test(u)), appels.join(' '));
      assert.match(lignes.join('\n'), /"illisibles":0,"introuvables":1,/);
      assert.equal((await entrees()).length, 1);
      assert.match(await curseur() ?? '', /\|f2$/);
    });

    it('ouvert : à blanc par défaut puis --ecrire, lecture par getThread, une entrée, zéro appel d’IA', async () => {
      await ouvrirBoite();
      await filEnBase('f1');
      fils.set('f1', filFictif('f1'));
      const ia = async () => Number((await base.sql<{ n: string }[]>`select count(*) as n from appels_ia`)[0]!.n);
      const avant = await ia();
      assert.equal(await main([], env()), 0);
      assert.equal((await entrees()).length, 0);
      assert.equal(await main(['--ecrire', '--max', '5'], env()), 0);
      assert.equal((await entrees()).length, 1);
      assert.ok(appels.every((u) => /oauth2\.googleapis\.com\/token|gmail\.googleapis\.com\/gmail\/v1\/users\/me\/threads\/f1\?format=full/.test(u)), appels.join(' '));
      assert.equal(await ia(), avant);
      assert.equal(await main(['--ecrire', '--max', '0'], env()), 2);
      assert.equal(await main(['--a-blanc', '--ecrire'], env()), 2);
    });
  });
});

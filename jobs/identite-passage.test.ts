// Lot « identité de la cliente » : le passage garde, avec la décision, l'identifiant Shopify du client, les commandes retrouvées et la catégorie
// du formulaire. Vrai executerPassage, vrai stockageReel, base Postgres jetable (SAV_TEST_DATABASE_URL, déjà migrée ; sans elle, ignoré).
// Seuls Gmail, Shopify et les classifieurs sont simulés (aucun appel réel, adresses example.test).
// - adresse : commandes de l'adresse, un seul client ⇒ identifiant + commandes distinctes des n° cités, retrouve_par = 'adresse' ;
// - deux clients différents sur les commandes de l'adresse ⇒ aucun identifiant (jamais deviné), commandes gardées ;
// - aucune commande à l'adresse : nom du formulaire cherché, un seul client exact ⇒ retrouve_par = 'nom' ; deux clients ⇒ rien ;
// - la catégorie du formulaire est gardée en libellé canonique (traduit, hors liste : null) ;
// - les données ne changent aucune décision du routeur : même route, motif et règle avec et sans le lot (sources d'identité absentes).
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const { ouvrir } = await import('../store/db.ts');
const { decoderFil } = await import('../connectors/gmail.ts');
const { executerPassage, stockageReel } = await import('./passage.ts');
const { categoriesFormulaireDesDossiers, empreintesDuClientShopify, identiteDuDossier, identitesParEmpreintes } = await import('../store/identite.ts');
const { hacherDemandeur } = await import('../store/db.ts');
const { ErreurShopify } = await import('../connectors/shopify.ts');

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
const formulaire = (id: string, nom: string, email: string, categorie: string) => message(
  id, 'Boutique <mailer@shopify.com>', 'Nouveau message de client', `Nom: ${nom}\nE-mail: ${email}\nNuméro De Commande #:\nQuel Est Le Sujet De Votre Demande ?: ${categorie}\nMessage: Bonjour, où en est mon colis ? Merci de me répondre rapidement.`,
  [{ name: 'Reply-To', value: `${nom} <${email}>` }],
);
const FILS: Record<string, unknown> = {
  adresse: { id: 'adresse', historyId: '1', messages: [message('a1', 'Cliente <connue@exemple.test>', 'Mon colis', 'Bonjour, où en est mon colis ? Merci de me répondre rapidement.')] },
  deux: { id: 'deux', historyId: '1', messages: [message('d1', 'Cliente <double@exemple.test>', 'Mon colis', 'Bonjour, où en est mon colis ? Merci de me répondre rapidement.')] },
  nom: { id: 'nom', historyId: '1', messages: [formulaire('n1', 'Vanessa Exemple', 'inconnue@exemple.test', 'Delivery / Parcel tracking')] },
  homonymes: { id: 'homonymes', historyId: '1', messages: [formulaire('h1', 'Camille Exemple', 'autre@exemple.test', 'Sujet inventé hors liste')] },
};
const classe = {
  ok: true as const, modele: 'faux', usage: { inputTokens: 1, outputTokens: 1, cacheCreationTokens: 0, cacheReadTokens: 0 },
  sortie: { intention: 'suivi_colis', sousType: null, numero: null, langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false, signaux: [], articlesCites: [], passages: ['où en est mon colis'], raisonSociale: null },
};
const commande = (numero: string) => ({ numero }) as never;
const appels = { noms: [] as string[], numeros: [] as string[][] };
const base_ = {
  listerFils: async () => Object.keys(FILS).map((id) => ({ id, historyId: '1' })),
  lireFil: async (id: string) => decoderFil(FILS[id] as never),
  lireExpeditions: async () => [],
  commandeParNom: async () => null,
  async commandesDuClient(email: string) {
    if (email === 'connue@exemple.test') return [commande('#15300'), commande('#15200')];
    if (email === 'double@exemple.test') return [commande('#15100'), commande('#15000')];
    return [];
  },
  classifierA: async () => classe,
  classifierB: async () => classe,
};
const avecIdentite = {
  ...base_,
  async clientsDesCommandes(numeros: string[]) {
    appels.numeros.push(numeros);
    const table: Record<string, [string, string]> = { '#15300': ['connue@exemple.test', '777'], '#15200': ['connue@exemple.test', '777'], '#15100': ['double@exemple.test', '901'], '#15000': ['double@exemple.test', '902'] };
    return numeros.map((numero) => ({ numero, email: table[numero]![0], clientId: table[numero]![1] }));
  },
  async clientParNom(nom: string) {
    appels.noms.push(nom);
    return nom === 'Vanessa Exemple' ? { id: '555', numeros: ['#15500', '#15400'] } : null; // « Camille Exemple » : plusieurs clients, rien de sûr
  },
};

describe('identité de la cliente au passage (Postgres réel jetable)', { skip: URL_BASE === undefined ? 'SAV_TEST_DATABASE_URL absente : base jetable requise' : false }, () => {
  let base: ReturnType<typeof ouvrir>;
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    appels.noms = [];
    appels.numeros = [];
    await base.sql`truncate passages, fils, decisions, ecartes, dossiers, dossiers_fils restart identity cascade`;
  });

  const passer = async (sources: unknown) => {
    const [p] = await base.sql`insert into passages (statut, mode) values ('en_cours', 'ombre') returning id`;
    return executerPassage(sources as never, stockageReel(base.db), {
      boite: BOITE, maintenant: HORLOGE, curseur: null, passageId: p!.id, passage: null, versionRouteur: 'v', rejeu: null, journal: () => {},
    });
  };
  const lignes = () => base.sql`select fil_id, client_connu, client_shopify_id, commandes_retrouvees, retrouve_par, categorie_formulaire, route, motif, regle from decisions order by fil_id`;

  it('adresse connue : identifiant, commandes retrouvées ; deux clients : aucun identifiant ; nom exact : « nom » ; catégorie canonique ou null', async () => {
    await passer(avecIdentite);
    const l = Object.fromEntries((await lignes()).map((x) => [x.fil_id, x]));
    assert.equal(l.adresse!.client_shopify_id, '777');
    assert.deepEqual(l.adresse!.commandes_retrouvees, ['#15300', '#15200']);
    assert.equal(l.adresse!.retrouve_par, 'adresse');
    assert.equal(l.deux!.client_shopify_id, null, 'deux clients différents sur les commandes de l\'adresse : aucun');
    assert.deepEqual(l.deux!.commandes_retrouvees, ['#15100', '#15000']);
    assert.equal(l.nom!.client_shopify_id, '555');
    assert.deepEqual(l.nom!.commandes_retrouvees, ['#15500', '#15400']);
    assert.equal(l.nom!.retrouve_par, 'nom');
    assert.equal(l.nom!.client_connu, false, 'client_connu reste celui de l\'adresse : la recherche par le nom ne le change pas');
    assert.equal(l.nom!.categorie_formulaire, 'Livraison / Suivi de colis', 'libellé traduit ramené au jeu fermé français');
    assert.equal(l.homonymes!.client_shopify_id, null);
    assert.equal(l.homonymes!.retrouve_par, null);
    assert.equal(l.homonymes!.categorie_formulaire, null, 'hors liste : jamais un texte libre');
    assert.equal(l.adresse!.categorie_formulaire, null, 'pas un formulaire');
    // Lecture de l'application : par empreinte (liste), par dossier (page d'une demande), catégorie par dossier (colonne « Sujet »).
    const hache = hacherDemandeur('connue@exemple.test')!;
    const parEmpreinte = await identitesParEmpreintes(base.db, [hache, hacherDemandeur('inconnue@exemple.test')!, hacherDemandeur('autre@exemple.test')!]);
    assert.deepEqual(parEmpreinte.get(hache), { clientShopifyId: '777', commandes: ['#15300', '#15200'], retrouvePar: 'adresse' });
    assert.equal(parEmpreinte.get(hacherDemandeur('inconnue@exemple.test')!)?.retrouvePar, 'nom');
    assert.equal(parEmpreinte.has(hacherDemandeur('autre@exemple.test')!), false, 'rien de sûr : aucune identité');
    const dossiers = await base.sql`select d.id, d.demandeur_hache from dossiers d order by id`;
    const idDe = (h: string) => Number(dossiers.find((d) => d.demandeur_hache === h)!.id);
    assert.equal((await identiteDuDossier(base.db, idDe(hache)))?.clientShopifyId, '777');
    assert.equal((await categoriesFormulaireDesDossiers(base.db, dossiers.map((d) => Number(d.id)))).get(idDe(hacherDemandeur('inconnue@exemple.test')!)), 'Livraison / Suivi de colis');
    assert.deepEqual(appels.noms.sort(), ['Camille Exemple', 'Vanessa Exemple'], 'une adresse qui donne des commandes ne déclenche pas la recherche par le nom');
  });

  it('autre adresse que la commande citée, même nom : « commande », client de la commande ; la fiche réunit les deux adresses ; nom différent : rien', async () => {
    const citeA = (id: string, nom: string, email: string) => message(id, 'Boutique <mailer@shopify.com>', 'Nouveau message de client',
      `Nom: ${nom}\nE-mail: ${email}\nNuméro De Commande #: 15300\nQuel Est Le Sujet De Votre Demande ?: Autre demande\nMessage: Bonjour, ma commande est arrivée abîmée, que faire ? Merci de me répondre.`,
      [{ name: 'Reply-To', value: `${nom} <${email}>` }]);
    const fils: Record<string, unknown> = {
      adresse: FILS.adresse,
      vacances: { id: 'vacances', historyId: '1', messages: [citeA('v1', 'Connue Prenom', 'vacances@exemple.test')] },
      tiers: { id: 'tiers', historyId: '1', messages: [citeA('t1', 'Autre Personne', 'tiers@exemple.test')] },
    };
    const sources = {
      ...avecIdentite,
      listerFils: async () => Object.keys(fils).map((id) => ({ id, historyId: '1' })),
      lireFil: async (id: string) => decoderFil(fils[id] as never),
      async clientsDesCommandes(numeros: string[]) {
        return numeros.map((numero) => ({ numero, email: 'connue@exemple.test', clientId: numero === '#15300' || numero === '#15200' ? '777' : '0', nom: 'Prénom Connue' }));
      },
    };
    await passer(sources);
    const l = Object.fromEntries((await lignes()).map((x) => [x.fil_id, x]));
    assert.equal(l.vacances!.retrouve_par, 'commande');
    assert.equal(l.vacances!.client_shopify_id, '777');
    assert.equal(l.tiers!.retrouve_par, null, 'nom différent : le n° cité ne rattache pas');
    assert.equal(l.tiers!.client_shopify_id, null);
    assert.equal(l.vacances!.route, l.tiers!.route, 'le rattachement ne change pas la décision du routeur');
    assert.deepEqual((await empreintesDuClientShopify(base.db, '777')).sort(), [hacherDemandeur('connue@exemple.test')!, hacherDemandeur('vacances@exemple.test')!].sort());
    assert.deepEqual(await empreintesDuClientShopify(base.db, '999'), []);
  });

  // Lot « faits de la demande » : chemins de rattachement par les faits du fil, sur le vrai passage et la vraie contrainte decisions_retrouve_par (0067).
  it('faits de la demande : e-mail du corps ≠ Reply-To ⇒ « email_cite » ; n° de suivi d\'un colis lu ⇒ « suivi » ; téléphone ⇒ « telephone » ; aucune valeur au journal ni en base ; décisions inchangées', async () => {
    const corps = message('c1', 'Boutique <mailer@shopify.com>', 'Nouveau message de client',
      'Nom: Ada Fictive\nE-mail: vraie@exemple.test\nTelephone: 06 00 00 00 11\nNuméro De Commande #: 0000\nQuel Est Le Sujet De Votre Demande ?: Livraison / Suivi de colis\nMessage: Bonjour, où en est mon colis ? Merci de me répondre rapidement.',
      [{ name: 'Reply-To', value: 'Ada Fictive <vriae@exemple.test>' }]);
    const fils: Record<string, unknown> = {
      corps: { id: 'corps', historyId: '1', messages: [corps] },
      suivi: { id: 'suivi', historyId: '1', messages: [message('s1', 'suivi@exemple.test', 'Mon colis', 'Bonjour, mon colis XY12345678FR ne bouge plus, pouvez-vous regarder ? Merci.')] },
      tel: { id: 'tel', historyId: '1', messages: [message('p1', 'tel@exemple.test', 'Mon colis', 'Bonjour, où en est mon colis ? Merci.\n\nCordialement\n06 00 00 00 12')] },
    };
    const expedition = { numero: '#15700', etat: 'Expédiée', codeEtat: 40, colis: [{ transporteur: 'MRE_24R', numeroSuivi: 'XY12345678FR', urlSuivi: null, dateExpedition: '2026-11-10', etat: null, codeEtat: 40, lignes: null }], lignesCommande: null };
    const telephones: string[] = [];
    const sources = {
      ...avecIdentite,
      listerFils: async () => Object.keys(fils).map((id) => ({ id, historyId: '1' })),
      lireFil: async (id: string) => decoderFil(fils[id] as never),
      lireExpeditions: async () => [expedition],
      async commandesDuClient(email: string) { return email === 'vraie@exemple.test' ? [commande('#15600')] : []; },
      async clientsDesCommandes(numeros: string[]) { return numeros.map((numero) => ({ numero, email: 'vraie@exemple.test', clientId: '808' })); },
      async clientParTelephone(t: string) { telephones.push(t); return t === '0600000012' ? { id: '909', numeros: ['#15800'] } : null; },
    };
    const journal: string[] = [];
    const [p] = await base.sql`insert into passages (statut, mode) values ('en_cours', 'ombre') returning id`;
    const bilan = await executerPassage(sources as never, stockageReel(base.db), {
      boite: BOITE, maintenant: HORLOGE, curseur: null, passageId: p!.id, passage: null, versionRouteur: 'v', rejeu: null, journal: (l: string) => { journal.push(l); },
    }) as { comptes?: Record<string, number> };
    const l = Object.fromEntries((await lignes()).map((x) => [x.fil_id, x]));
    assert.deepEqual([l.corps!.retrouve_par, l.corps!.client_shopify_id, l.corps!.commandes_retrouvees], ['email_cite', '808', ['#15600']]);
    assert.deepEqual([l.suivi!.retrouve_par, l.suivi!.commandes_retrouvees], ['suivi', ['#15700']]);
    assert.deepEqual([l.tel!.retrouve_par, l.tel!.client_shopify_id, l.tel!.commandes_retrouvees], ['telephone', '909', ['#15800']]);
    assert.deepEqual(telephones, ['0600000012'], 'seul le fil sans autre chemin cherche le téléphone');
    // Aucune valeur cherchée n'est écrite : ni au journal, ni dans les lignes de décision, de fil ou de dossier.
    const ecrit = JSON.stringify([journal, await base.sql`select * from decisions`, await base.sql`select * from fils`, await base.sql`select * from dossiers`, await base.sql`select comptes from passages`]);
    for (const v of ['vraie@exemple.test', '0600000011', '06 00 00 00 11', '0600000012', '06 00 00 00 12', 'XY12345678FR', 'Ada Fictive']) assert.ok(!ecrit.includes(v), v);
    // Les mêmes fils sans aucune source de rattachement : même route, même motif, même règle (le routeur ne lit pas l'identité).
    const avec = (await lignes()).map((x) => `${x.fil_id}:${x.route}:${x.motif}:${x.regle}`);
    await base.sql`truncate passages, fils, decisions, ecartes, dossiers, dossiers_fils restart identity cascade`;
    await passer({ ...sources, commandesDuClient: async () => [], clientsDesCommandes: undefined, clientParTelephone: undefined, lireExpeditions: async () => [] });
    assert.deepEqual((await lignes()).map((x) => `${x.fil_id}:${x.route}:${x.motif}:${x.regle}`), avec);
    void bilan;
  });

  it('aucun changement de décision : même route, même motif, même règle sans les sources d\'identité', async () => {
    await passer(avecIdentite);
    const avec = (await lignes()).map((x) => `${x.fil_id}:${x.route}:${x.motif}:${x.regle}`);
    await base.sql`truncate passages, fils, decisions, ecartes, dossiers, dossiers_fils restart identity cascade`;
    await passer(base_);
    const sans = await lignes();
    assert.deepEqual(sans.map((x) => `${x.fil_id}:${x.route}:${x.motif}:${x.regle}`), avec);
    assert.ok(sans.every((x) => x.client_shopify_id === null), 'sans source : aucun identifiant');
    assert.equal(sans.find((x) => x.fil_id === 'nom')!.retrouve_par, null);
  });

  it('lecture d\'identité en panne (HTTP 500) : le passage réussit, mêmes décisions que sans source, aucune identité', async () => {
    await passer(base_);
    const sans = (await lignes()).map((x) => `${x.fil_id}:${x.route}:${x.motif}:${x.regle}`);
    await base.sql`truncate passages, fils, decisions, ecartes, dossiers, dossiers_fils restart identity cascade`;
    const enPanne = {
      ...avecIdentite,
      clientsDesCommandes: async () => { throw new ErreurShopify(500, 'x', 'HTTP_500'); },
      clientParNom: async () => { throw new ErreurShopify(500, 'x', 'HTTP_500'); },
    };
    const bilan = await passer(enPanne) as { reussi?: boolean };
    const l = await lignes();
    assert.deepEqual(l.map((x) => `${x.fil_id}:${x.route}:${x.motif}:${x.regle}`), sans, 'la panne de la lecture d\'identité ne change aucune décision');
    assert.ok(l.every((x) => x.client_shopify_id === null && x.retrouve_par !== 'nom'), 'rien de sûr n\'est gardé');
    assert.notEqual(bilan.reussi, false);
  });
});

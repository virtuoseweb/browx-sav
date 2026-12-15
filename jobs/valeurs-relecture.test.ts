// Job de relecture des valeurs proposées (H12 a, lot V) : vrai connecteur (connectors/pages-publiques.ts) devant un faux serveur HTTP local (127.0.0.1,
// aucune requête vers la boutique), vrai magasin sur base jetable locale (SAV_TEST_DATABASE_URL). Données synthétiques.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo, Server } from 'node:net';
import { after, before, beforeEach, describe, it } from 'node:test';
import { lireFicheProduit, lirePolitiqueLivraison } from '../connectors/pages-publiques.ts';
import { ouvrir } from '../store/db.ts';
import type { Base } from '../store/db.ts';
import { poserValeurProposee } from '../store/valeurs.ts';
import { lireLignesValeurs } from '../store/valeurs-lecture.ts';
import { main, relireValeurs } from './valeurs-relecture.ts';
import type { Lecteur } from './valeurs-relecture.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const MAINTENANT = new Date('2026-11-20T08:00:00Z');
const P = (h: string) => `https://browxprofessionnel.com/products/${h}`;

// Faux serveur : chaque chemin répond ce que le test a posé (statut, corps) ; journal des chemins demandés.
type Reponse = { statut: number; corps?: string; type?: string };
let serveur: Server;
let origine = '';
const reponses = new Map<string, Reponse>();
const demandes: string[] = [];
const fiche = (handle: string, description: string): Reponse => ({ statut: 200, type: 'application/json', corps: JSON.stringify({ handle, title: `Kit ${handle}`, description }) });

before(async () => {
  serveur = createServer((req, res) => {
    demandes.push(`${req.url} ${req.headers['accept-language']}`);
    const r = reponses.get(req.url ?? '') ?? { statut: 404 };
    res.writeHead(r.statut, { 'content-type': r.type ?? 'text/html' });
    res.end(r.corps ?? '');
  });
  await new Promise<void>((ok) => serveur.listen(0, '127.0.0.1', () => ok()));
  origine = `http://127.0.0.1:${(serveur.address() as AddressInfo).port}`;
});
after(async () => { await new Promise((ok) => serveur.close(ok)); });
beforeEach(() => { reponses.clear(); demandes.length = 0; });

const opts = () => ({ origine, delaiMs: 2000 });
const lecteur = (): Lecteur => ({ produit: (h) => lireFicheProduit(h, opts()), politique: () => lirePolitiqueLivraison(opts()) });

describe('connecteur des pages publiques (faux serveur local)', () => {
  it('fiche : 200 lue et normalisée ; 404 absente ; 503, 429, 403 illisibles ; corps non JSON illisible ; Accept-Language fr-FR', async () => {
    reponses.set('/products/kit-a.js', fiche('kit-a', '<p>Deux&nbsp;tubes</p>'));
    reponses.set('/products/kit-b.js', { statut: 503 });
    reponses.set('/products/kit-c.js', { statut: 429 });
    reponses.set('/products/kit-d.js', { statut: 403 });
    reponses.set('/products/kit-e.js', { statut: 200, corps: '<html>contrôle</html>' });
    assert.deepEqual(await lireFicheProduit('kit-a', opts()), { sorte: 'produit', statut: 200, handle: 'kit-a', texte: 'kit kit-a deux tubes' });
    assert.deepEqual(await lireFicheProduit('kit-z', opts()), { sorte: 'absente', statut: 404 });
    for (const h of ['kit-b', 'kit-c', 'kit-d', 'kit-e']) assert.deepEqual(await lireFicheProduit(h, opts()), { sorte: 'illisible' }, h);
    assert.ok(demandes.every((d) => d.endsWith(' fr-FR')));
  });
  // Revue adverse du lot V (V7) : une redirection vers une autre origine n'est jamais lue comme une page de la boutique ; même origine : suivie.
  it('redirection vers un autre domaine : illisible ; vers la même origine : lue', async () => {
    const autre = createServer((_req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ handle: 'kit-a', title: 'Kit kit-a', description: 'Ailleurs' })); });
    await new Promise<void>((ok) => autre.listen(0, '127.0.0.1', () => ok()));
    try {
      const ailleurs = `http://127.0.0.1:${(autre.address() as AddressInfo).port}`;
      reponses.set('/products/kit-a.js', { statut: 302, corps: '' });
      const tete = serveur.listeners('request')[0] as (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => void;
      serveur.removeAllListeners('request');
      serveur.on('request', (req, res) => {
        if (req.url === '/products/kit-a.js') { res.writeHead(302, { location: `${ailleurs}/products/kit-a.js` }); res.end(); return; }
        if (req.url === '/products/kit-b.js') { res.writeHead(302, { location: '/products/kit-a2.js' }); res.end(); return; }
        tete(req, res);
      });
      reponses.set('/products/kit-a2.js', fiche('kit-b', 'Ici'));
      try {
        assert.deepEqual(await lireFicheProduit('kit-a', opts()), { sorte: 'illisible' });
        assert.deepEqual(await lireFicheProduit('kit-b', opts()), { sorte: 'produit', statut: 200, handle: 'kit-b', texte: 'kit kit-b ici' });
      } finally {
        serveur.removeAllListeners('request');
        serveur.on('request', tete);
      }
    } finally {
      await new Promise((ok) => autre.close(ok));
    }
  });
  it('délai dépassé : illisible', async () => {
    const lent = createServer(() => { /* ne répond jamais */ });
    await new Promise<void>((ok) => lent.listen(0, '127.0.0.1', () => ok()));
    const o = `http://127.0.0.1:${(lent.address() as AddressInfo).port}`;
    assert.deepEqual(await lireFicheProduit('kit-a', { origine: o, delaiMs: 100 }), { sorte: 'illisible' });
    lent.closeAllConnections();
    await new Promise((ok) => lent.close(ok));
  });
});

describe('job de relecture sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(async () => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => { await base.sql`truncate valeurs_proposees, journal_reglages, alertes, parametres restart identity cascade`; });
  const poser = (cle: string, valeur: unknown, sources: unknown[]) => poserValeurProposee(base.db, { cle, valeur, confiance: 'sur', sources });
  const src = (h: string, extrait: string) => ({ type: 'shopify', url: P(h), extrait, lu_le: '2026-11-19' });
  const ligne = async (cle: string) => (await lireLignesValeurs(base.db)).find((l) => l.cle === cle)!;
  const alertes = async () => (await base.sql`select type, detail from alertes order by id`).map((a) => `${a.type} ${a.detail}`);

  it('inchangée : relue ; extrait disparu : suspendue une fois avec son alerte ; 503 : rien suspendu, relue inchangée', async () => {
    await poser('contenu_lot', '2 tubes de 10 ml', [src('duo', '2 tubes de 10 ml')]);
    await poser('organisme_formation', 'Academie Test', [src('formation', 'avec Academie Test')]);
    await poser('gamme_pads_coquillage', 'Perlina', [src('perlina', 'Coquillage')]);
    reponses.set('/products/duo.js', fiche('duo', 'Le pack : 2 tubes de 10&nbsp;ml.'));
    reponses.set('/products/formation.js', fiche('formation', 'Une autre école.'));
    reponses.set('/products/perlina.js', { statut: 503 });
    const b = await relireValeurs({ db: base.db, lecteur: lecteur(), maintenant: MAINTENANT });
    assert.deepEqual([b.etat, b.inchangees, b.suspendues, b.illisibles], ['fait', 1, 1, 1]);
    assert.equal((await ligne('contenu_lot')).relueLe?.toISOString(), MAINTENANT.toISOString());
    assert.equal((await ligne('organisme_formation')).motifPeremption, 'source_changee');
    assert.equal((await ligne('gamme_pads_coquillage')).relueLe, null);
    assert.equal((await ligne('gamme_pads_coquillage')).perimeeLe, null);
    assert.deepEqual(await alertes(), ['valeur_perimee organisme_formation source_changee']);
    await relireValeurs({ db: base.db, lecteur: lecteur(), maintenant: MAINTENANT });
    assert.deepEqual(await alertes(), ['valeur_perimee organisme_formation source_changee'], 'une seule alerte par clé');
  });

  it('fiche 404 : source_absente ; handle rendu différent : source_changee', async () => {
    await poser('contenu_lot', '2 tubes', [src('duo', '2 tubes')]);
    await poser('organisme_formation', 'Academie', [src('formation', 'Academie')]);
    await poser('effet_courbure', 'courbure', [src('autre', 'courbure')]);
    reponses.set('/products/formation.js', fiche('formation-v2', 'Academie'));
    reponses.set('/products/autre.js', fiche('autre', 'courbure'));
    // Deux valeurs inchangées de plus : 2 périmées sur 5, sous la garde de masse.
    await poser('zone_livree', 'en Espagne', [src('esp', 'Espagne')]);
    await poser('zone_principale', 'en Italie', [src('ita', 'Italie')]);
    reponses.set('/products/esp.js', fiche('esp', 'Espagne'));
    reponses.set('/products/ita.js', fiche('ita', 'Italie'));
    await relireValeurs({ db: base.db, lecteur: lecteur(), maintenant: MAINTENANT });
    assert.equal((await ligne('contenu_lot')).motifPeremption, 'source_absente');
    assert.equal((await ligne('organisme_formation')).motifPeremption, 'source_changee');
  });

  it('garde de masse : 7 valeurs sur 12 changées = exécution illisible, une seule alerte, rien suspendu ni relu', async () => {
    for (let i = 0; i < 12; i += 1) {
      const cle = ['contenu_lot', 'organisme_formation', 'gamme_pads_coquillage', 'zone_principale', 'nom_des_iles', 'zone_livree', 'effet_courbure',
        'gamme_pads_naturel', 'marque_non_distribuee', 'marque_conforme', 'nom_notification', 'gammes_distribution_ouvertes'][i]!;
      await poser(cle, `Valeur ${i}`, [src(`h${i}`, `Valeur ${i}`)]);
      reponses.set(`/products/h${i}.js`, fiche(`h${i}`, i < 7 ? 'Autre chose' : `Valeur ${i}`));
    }
    const b = await relireValeurs({ db: base.db, lecteur: lecteur(), maintenant: MAINTENANT });
    assert.equal(b.etat, 'masse');
    assert.deepEqual(await alertes(), ['valeur_perimee relecture_illisible 7/12']);
    const l = await lireLignesValeurs(base.db);
    assert.ok(l.every((x) => x.perimeeLe === null && x.relueLe === null));
  });

  it('budget dépassé : les valeurs restantes sont illisibles (ni relues ni suspendues) ; borne du nombre de requêtes', async () => {
    await poser('contenu_lot', '2 tubes', [src('duo', '2 tubes')]);
    await poser('organisme_formation', 'Academie', [src('formation', 'Academie')]);
    reponses.set('/products/duo.js', fiche('duo', '2 tubes'));
    reponses.set('/products/formation.js', fiche('formation', 'Academie'));
    let t = 0;
    const b = await relireValeurs({ db: base.db, lecteur: lecteur(), maintenant: MAINTENANT, horloge: () => (t += 40_000), budgetMs: 60_000 });
    assert.deepEqual([b.requetes, b.inchangees, b.illisibles], [1, 1, 1]);
    assert.equal(demandes.length, 1);
    const c = await relireValeurs({ db: base.db, lecteur: lecteur(), maintenant: MAINTENANT, requetesMax: 0 });
    assert.deepEqual([c.requetes, c.inchangees], [0, 0]);
  });

  it('interrupteur coupé (absent ou « non ») : aucune requête ; ouvert : le lecteur est appelé', async () => {
    await poser('contenu_lot', '2 tubes', [src('duo', '2 tubes')]);
    let appels = 0;
    const compteur: Lecteur = { produit: async () => { appels += 1; return { sorte: 'illisible' }; }, politique: async () => { appels += 1; return { sorte: 'illisible' }; } };
    assert.equal(await main({ DATABASE_URL: URL_BASE }, compteur), 0);
    await base.sql`insert into parametres (cle, valeur) values ('valeurs_relecture_active', 'non')`;
    assert.equal(await main({ DATABASE_URL: URL_BASE }, compteur), 0);
    assert.equal(appels, 0);
    await base.sql`update parametres set valeur = 'oui' where cle = 'valeurs_relecture_active'`;
    assert.equal(await main({ DATABASE_URL: URL_BASE }, compteur), 0);
    assert.equal(appels, 1);
  });
});

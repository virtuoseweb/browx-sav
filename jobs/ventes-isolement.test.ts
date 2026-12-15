// Agrégat quotidien des ventes : isolement et données personnelles, par lecture des sources (sans base). Le lot ne touche pas à la version du routeur par ses
// propres fichiers (schema-ventes, store/ventes, jobs/ventes : jamais importés par un fichier décisif, jamais dans l'empreinte), aucune table ni aucun curseur des ventes
// n'est nommé hors de leurs modules, le job n'écrit rien dans `passages`, les documents GraphQL de la lecture n'ont ni e-mail, ni client, ni adresse, ni mutation,
// et le workflow le lance comme `ombre` (après le passage, jamais après une annulation, délai propre, échec sans effet sur le run).
// Conséquence nommée : connectors/shopify.ts, modifié par ce lot, ENTRE dans la version du routeur (fichiersDeVersion) : les décisions prises après la fusion portent une
// version nouvelle (comme à chaque modification de ce connecteur).
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { reessaisShopify } from '../connectors/shopify.ts';
import { ouvrir } from '../store/db.ts';
import type { Base } from '../store/db.ts';
import { hacheurDeLEnvironnement } from '../store/ventes.ts';
import { fichiersDeVersion } from './passage.ts';
import { lancerVentes } from './ventes.ts';
import { boutique26Mois, boutiqueFactice } from './ventes-boutique-factice.ts';

const RACINE = fileURLToPath(new URL('..', import.meta.url));
const lire = (c: string): string => readFileSync(`${RACINE}/${c}`, 'utf8');
export const MODULES_VENTES = new Set([
  'store/schema-ventes.ts', 'store/ventes.ts', 'store/ventes-calcul.ts', 'jobs/ventes.ts', 'jobs/ventes-boutique-factice.ts',
  'jobs/ventes-histo.ts', 'jobs/ventes-catalogue.ts', 'jobs/ventes-actualiser.ts',
  // 2026-12-15 : lecteurs en lecture seule de « Par mois » (TVA, marge), « Couverture » (ventes par variante) et « Revendeuses » (commandes par cliente hachée)
  'application/lib/chiffres-mois-donnees.ts', 'store/couverture.ts', 'store/revendeuses.ts',
]);
const IDENTIFIANTS = new RegExp([
  'ventes_jours|ventesJours|ventesJoursProduits|ventes:maj|CLE_MAJ\\b|marquerJoursManquants|CLE_VERROU_VENTES',
  'ventes_commandes|ventesCommandes|ventesCommandesLignes|catalogue_produits|catalogue_variantes|catalogueProduits|catalogueVariantes',
  'ventes:catalogue|ventes:actualise|CLE_CATALOGUE|CLE_ACTUALISE',
].join('|'));
const MOTS_GLISSES = [
  'ventes_jours', 'ventesJours', 'ventes:maj', 'CLE_MAJ', 'marquerJoursManquants', 'ventes_commandes', 'ventesCommandes', 'ventesCommandesLignes',
  'catalogue_produits', 'catalogue_variantes', 'catalogueProduits', 'catalogueVariantes', 'ventes:catalogue', 'ventes:actualise', 'CLE_CATALOGUE', 'CLE_ACTUALISE',
];
const IGNORES = new Set(['node_modules', 'migrations', '.next', 'coverage', '.claude']);
const SPECIFICATEUR = /(?:^|[;\n])\s*(?:import|export)\s+(?!type\s)[^'";]*?from\s+['"]([^'"]+)['"]|(?:^|[;\n])\s*import\s+['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]/g;

function fichiersScannes(): string[] {
  const sortie: string[] = [];
  const parcourir = (dossier: string) => {
    for (const nom of readdirSync(`${RACINE}/${dossier}`)) {
      const chemin = `${dossier}/${nom}`;
      if (statSync(`${RACINE}/${chemin}`).isDirectory()) { if (!IGNORES.has(nom)) parcourir(chemin); continue; }
      if (/\.(ts|tsx|mts|js|mjs)$/.test(nom) && !/\.(test|spec)\.(ts|tsx)$/.test(nom) && !MODULES_VENTES.has(chemin)) sortie.push(chemin);
    }
  };
  for (const d of ['jobs', 'core', 'connectors', 'store', 'scripts', 'eval', 'application']) parcourir(d);
  return sortie;
}
export function fautifs(lecture: (c: string) => string = lire): string[] {
  return fichiersScannes().filter((c) => IDENTIFIANTS.test(lecture(c)));
}

describe('agrégat des ventes : isolement', () => {
  it('aucun module hors de ceux des ventes ne nomme les tables, le curseur ni le verrou (le lecteur de la page passe par lireAgregat)', () => {
    assert.deepEqual(fautifs(), []);
  });

  it('la garde voit un nom glissé dans le moteur ou l\'application (elle ne scanne pas à vide)', () => {
    const fichiers = fichiersScannes();
    for (const c of ['jobs/passage.ts', 'jobs/actions.ts', 'store/db.ts', 'store/schema.ts', 'application/lib/business.ts', 'application/lib/ventes-agregees.ts']) {
      assert.ok(fichiers.includes(c), `${c} scanné`);
      for (const mot of MOTS_GLISSES) assert.deepEqual(fautifs((x) => (x === c ? `// ${mot}` : '')), [c], `${c} ${mot}`);
    }
    for (const m of MODULES_VENTES) assert.ok(statSync(`${RACINE}/${m}`).isFile(), m);
  });

  it('hors de l\'empreinte du routeur, et aucun fichier décisif ne les importe (ni `from`, ni import nu, ni import dynamique)', () => {
    const version = fichiersDeVersion();
    for (const m of MODULES_VENTES) assert.ok(!version.includes(m), `${m} dans l'empreinte`);
    assert.ok(version.includes('jobs/passage.ts') && version.includes('store/db.ts') && version.includes('store/schema.ts'), 'empreinte lue');
    for (const f of version) {
      const specs = [...lire(f).matchAll(SPECIFICATEUR)].map((m) => (m[1] ?? m[2] ?? m[3])!);
      assert.deepEqual(specs.filter((x) => /(schema-ventes|\/ventes|ventes-calcul|ventes-boutique-factice|ventes-histo|ventes-catalogue|ventes-actualiser)(\.ts)?$/.test(x)), [], f);
    }
  });

  it('conséquence nommée : connectors/shopify.ts, modifié par ce lot, est dans l\'empreinte du routeur (store/schema.ts, store/db.ts et jobs/passage.ts ne sont pas modifiés par lui)', () => {
    assert.ok(fichiersDeVersion().includes('connectors/shopify.ts'));
  });

  it('jobs/ventes.ts n\'écrit rien dans `passages` ni dans le passage : ni import de ses fonctions, ni table, ni ouverture de ligne', () => {
    const src = lire('jobs/ventes.ts');
    assert.doesNotMatch(src.replace(/\/\/.*$/gm, ''), /\bpassages\b|demarrerPassage|clorePassage|ouvrirPassage|jobs\/passage/);
    for (const s of [...src.matchAll(SPECIFICATEUR)].map((m) => (m[1] ?? m[2] ?? m[3])!)) assert.doesNotMatch(s, /passage|veille|ombre/, s);
  });

  it('jobs/ventes-histo.ts, jobs/ventes-actualiser.ts et jobs/ventes-catalogue.ts : ni mutation, ni verbe d\'écriture, ni import du passage, de la veille ou de l\'ombre', () => {
    for (const f of ['jobs/ventes-histo.ts', 'jobs/ventes-actualiser.ts', 'jobs/ventes-catalogue.ts']) {
      const src = lire(f);
      assert.doesNotMatch(src.replace(/\/\/.*$/gm, ''), /mutation|method: '(PUT|PATCH|DELETE)'|\bpassages\b|demarrerPassage|clorePassage/, f);
      for (const s of [...src.matchAll(SPECIFICATEUR)].map((m) => (m[1] ?? m[2] ?? m[3])!)) assert.doesNotMatch(s, /passage|veille|ombre/, `${f} : ${s}`);
    }
  });

  it('store/ventes-calcul.ts reste pur : aucun import de core/hachage.ts, de la base ni d\'un connecteur (le hachage lui est passé)', () => {
    const specs = [...lire('store/ventes-calcul.ts').matchAll(SPECIFICATEUR)].map((m) => (m[1] ?? m[2] ?? m[3])!);
    assert.deepEqual(specs.filter((x) => /hachage|db|connectors|node:crypto|postgres|drizzle/.test(x)), []);
  });
});

describe('agrégat des ventes : aucune donnée personnelle, aucune écriture Shopify', () => {
  const bloc = lire('connectors/shopify.ts');
  const debut = bloc.indexOf('// ---------- agrégat quotidien des ventes');
  const documents = [...bloc.slice(debut).matchAll(/`(query \w+[^`]*)`/g)].map((m) => m[1]!);

  it('la partie du connecteur de ce lot porte ses documents (quatre : mises à jour, jour, lignes de supplément, capacité, sonde)', () => {
    assert.ok(debut > 0);
    assert.ok(documents.length >= 5, `${documents.length} documents`);
  });

  // Deux motifs permis, retirés EXACTEMENT avant la regex d'interdits : la sélection `customer { id }` (clé de cliente hachée avant écriture) et, dans
  // CommandesDuJour seulement, la ligne de tête `id name createdAt cancelledAt taxesIncluded` (le numéro « #… », haché avant écriture).
  const LIGNE_NOM = 'id name createdAt cancelledAt taxesIncluded';
  const nomDe = (d: string): string => /^query (\w+)/.exec(d)![1]!;
  const sansPermis = (d: string): string => (nomDe(d) === 'CommandesDuJour' ? d.replace(LIGNE_NOM, '') : d).replace(/customer \{ id \}/g, '').replace(/shippingAddress \{ countryCodeV2 \}/g, ''); // 0090 : le pays seul

  it('documents GraphQL : requêtes `query` seulement, sans email, customer, shippingAddress, billingAddress, phone, name ni mutation (hors les deux motifs permis)', () => {
    for (const d of documents) {
      assert.match(d, /^query \w+/);
      assert.doesNotMatch(sansPermis(d), /mutation|email|customer|shippingAddress|billingAddress|phone|\bname\b|\bnote\b|\baddress\b/i, d);
    }
  });

  it('(a) `customer { id }` n\'apparaît que dans CommandesDuJour, une fois, sans autre champ client ; (b) `name` n\'y apparaît que sur la ligne de tête', () => {
    const avecClient = documents.filter((d) => /customer/i.test(d));
    assert.deepEqual(avecClient.map(nomDe), ['CommandesDuJour']);
    const d = avecClient[0]!;
    assert.equal(d.match(/customer/gi)!.length, 1);
    assert.match(d, /\n\s*customer \{ id \}\n/);
    assert.deepEqual(documents.filter((x) => /\bname\b/.test(x)).map(nomDe), ['CommandesDuJour']);
    assert.deepEqual(d.split('\n').filter((l) => /\bname\b/.test(l)).map((l) => l.trim()), [LIGNE_NOM]);
  });

  it('la regex d\'interdits voit un champ client glissé à côté de `id`, ou un `name` hors de la ligne permise (elle ne valide pas à vide)', () => {
    const d = documents.find((x) => nomDe(x) === 'CommandesDuJour')!;
    for (const glisse of [d.replace('customer { id }', 'customer { id email }'), d.replace('customer { id }', 'customer { id }\n      shippingAddress { city }'),
      d.replace('taxesIncluded', 'taxesIncluded note'), d.replace('totalTaxSet', 'name totalTaxSet')]) {
      assert.match(sansPermis(glisse), /mutation|email|customer|shippingAddress|billingAddress|phone|\bname\b|\bnote\b|\baddress\b/i);
    }
  });

  it('le job et la lecture des ventes n\'appellent aucun verbe d\'écriture Shopify : pas de POST hors échange de jeton et requêtes GraphQL, pas de mutation', () => {
    const src = `${lire('jobs/ventes.ts')}\n${lire('jobs/ventes-histo.ts')}\n${lire('jobs/ventes-actualiser.ts')}\n${lire('jobs/ventes-catalogue.ts')}\n${bloc.slice(debut)}`.replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(src, /mutation|method: '(PUT|PATCH|DELETE)'/);
  });

  const schema = lire('store/schema-ventes.ts').replace(/\/\/.*$/gm, '');
  // Seul nom retiré avant la regex : l'index `ventes_commandes_client` de la migration 0035 (nom repris tel quel de la spec), un index sur client_cle seul.
  const INDEX_CLIENT = "index('ventes_commandes_client').on(t.cleAcheteuse, t.creeLe)";
  it('colonnes de l\'agrégat : ni numéro de commande, ni client, adresse, e-mail ou nom (schéma ; `client_cle` est la seule exception)', () => {
    assert.equal(schema.split(INDEX_CLIENT).length, 2, 'index client sur la clé hachée seulement');
    assert.doesNotMatch(schema.replace(INDEX_CLIENT, ''), /email|client(?!_cle)|customer|adresse|address|\bnom\b|numero|name'|commande_id|order/i);
    assert.match('client_id', /client(?!_cle)/, 'la regex voit encore une colonne client en clair');
  });

  it('(c) les deux seules colonnes de clé hachée sont commande_cle et client_cle ; (d) leurs CHECK imposent 64 hexadécimaux minuscules', () => {
    // Colonnes de clé hachée = celles qu'un CHECK contraint à 64 hexadécimaux (produit_cle est un identifiant de catalogue, pas une clé hachée).
    const hachees = [...new Set([...schema.matchAll(/"(\w+)" ~ '\^\[0-9a-f\]\{64\}\$'/g)].map((m) => m[1]))].sort();
    assert.deepEqual(hachees, ['client_cle', 'commande_cle']);
    assert.deepEqual([...schema.matchAll(/text\('(\w*_cle)'\)/g)].map((m) => m[1]).sort(), ['client_cle', 'commande_cle', 'produit_cle', 'produit_cle']);
    for (const c of ['commande_cle', 'client_cle']) assert.ok(schema.includes(`"${c}" is null or "${c}" ~ '^[0-9a-f]{64}$'`), c);
    const migration = readFileSync(`${RACINE}/store/migrations/0035_ventes_detail.sql`, 'utf8');
    for (const c of ['commande_cle', 'client_cle']) assert.ok(migration.includes(`"${c}" ~ '^[0-9a-f]{64}$'`), `0035 : ${c}`);
  });
});

describe('agrégat des ventes : workflow', () => {
  it('job « ventes » à part, après le passage, jamais après une annulation, cron/planifie/courant seulement, délais propres, échec sans effet sur le run', () => {
    const yml = lire('.github/workflows/passage.yml');
    const job = yml.slice(yml.indexOf('\n  ventes:\n'));
    assert.ok(job.length > 1, 'job ventes présent');
    for (const ligne of [
      '    needs: passage',
      "    if: ${{ !cancelled() && (github.event_name == 'schedule' || inputs.mode == 'planifie' || inputs.mode == 'courant') }}",
      '    timeout-minutes: 6', '    continue-on-error: true', '      - name: Ventes', '        run: node jobs/ventes.ts',
    ]) assert.ok(job.split('\n').includes(ligne), ligne);
    assert.match(job, /- name: Ventes\n {8}timeout-minutes: 5 /);
    const passage = yml.slice(yml.indexOf('\n  passage:\n'), yml.indexOf('\n  ombre:\n'));
    assert.doesNotMatch(passage, /jobs\/ventes/, 'les ventes ne sont pas une étape du passage');
    assert.match(passage, /\n {4}timeout-minutes: 20\n/);
  });

  it('secrets du job : la base et la lecture Shopify seulement (ni Gmail, ni Futurlog, ni Anthropic)', () => {
    const yml = lire('.github/workflows/passage.yml');
    const job = yml.slice(yml.indexOf('\n  ventes:\n'));
    const secrets = [...job.matchAll(/secrets\.(\w+)/g)].map((m) => m[1]).sort();
    assert.deepEqual([...new Set(secrets)], ['DATABASE_URL', 'SAV_CLE_HACHAGE', 'SHOPIFY_API_VERSION', 'SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET', 'SHOPIFY_STORE_HANDLE']);
    for (const pas of job.split(/\n {6}- name: /).slice(1)) {
      const s = [...pas.matchAll(/secrets\.(\w+)/g)].map((m) => m[1]).sort();
      assert.deepEqual(s, ['DATABASE_URL', 'SAV_CLE_HACHAGE', 'SHOPIFY_API_VERSION', 'SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET', 'SHOPIFY_STORE_HANDLE'], pas.split('\n')[0]);
    }
  });

  it('second pas du job : maturité des ventes (--maturite --max-jours 10), après le pas Ventes, échec sans effet, délai propre', () => {
    const yml = lire('.github/workflows/passage.yml');
    const job = yml.slice(yml.indexOf('\n  ventes:\n'));
    const i = job.indexOf('      - name: Maturité des ventes\n');
    assert.ok(i > job.indexOf('      - name: Ventes\n'), 'après le pas Ventes');
    const pas = job.slice(i).split(/\n {6}- /)[0]!.split('\n');
    for (const ligne of ['        run: node jobs/ventes-histo.ts --maturite --max-jours 10', '        continue-on-error: true']) assert.ok(pas.includes(ligne), ligne);
    assert.ok(pas.some((l) => /^ {8}timeout-minutes: 5\b/.test(l)), 'timeout-minutes: 5');
  });
});

// Interrupteur RGPD du détail par commande : la finalité « pilotage commercial » n'est pas validée par Brow.X. Une seule fonction pure décide (detailAutorise), lue par
// les appelants ; le store ne lit jamais l'environnement ; le workflow ne pose pas la variable ; les modèles d'environnement la listent vide ; les documents la disent.
describe('interrupteur VENTES_DETAIL : sources, workflow, modèles d\'environnement, documents', () => {
  const sansCommentaires = (c: string): string => lire(c).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const JOBS = ['jobs/ventes.ts', 'jobs/ventes-histo.ts', 'jobs/ventes-actualiser.ts'];

  it('store/ventes.ts ne lit jamais l\'environnement ni VENTES_DETAIL (GM12) : la décision lui est passée explicitement', () => {
    const src = sansCommentaires('store/ventes.ts');
    assert.doesNotMatch(src, /process\.env|import\.meta\.env|VENTES_DETAIL|detailAutorise/);
  });

  it('détail : une seule fonction, définie dans store/ventes-calcul.ts, importée par les trois jobs ; aucun autre jobs ne compare VENTES_DETAIL', () => {
    assert.match(sansCommentaires('store/ventes-calcul.ts'), /export (?:function|const) detailAutorise\b/);
    for (const f of JOBS) assert.match(sansCommentaires(f), /detailAutorise\(/, f);
    for (const f of JOBS) assert.doesNotMatch(sansCommentaires(f), /VENTES_DETAIL\s*(===|!==|==|!=|\?)|\.VENTES_DETAIL\b(?!\s*\))/, `${f} : pas de comparaison locale`);
  });

  it('le pas CLI du cron décide par optionsDuCli(env) (testée), sans option imposée : lancerVentes reçoit ces options telles quelles ; actualiserVentes n\'a pas d\'option detail', () => {
    const cli = sansCommentaires('jobs/ventes.ts');
    assert.match(cli, /export function optionsDuCli\(/);
    assert.match(cli, /const options = optionsDuCli\(env\);/);
    assert.match(cli, /rattrapageJours: rattrapage, \.\.\.options\b/);
    assert.doesNotMatch(cli, /detailAutorise\(env\)[\s\S]*detailAutorise\(/);
    assert.doesNotMatch(sansCommentaires('jobs/ventes-actualiser.ts'), /\bdetail\?:|o\.detail\b/);
  });

  it('chaque appel de ecrireJour par un job passe `detail` explicitement (jamais l\'oubli qui ouvrirait ou fermerait en silence)', () => {
    let appels = 0;
    for (const f of JOBS) {
      const src = sansCommentaires(f);
      for (const m of src.matchAll(/\becrireJour\(([^;]*?)\);/g)) {
        if (/import|function/.test(m[0])) continue;
        appels++;
        assert.match(m[1]!, /\{\s*detail\b/, `${f} : ${m[0].slice(0, 80)}`);
      }
    }
    assert.ok(appels >= 2, `${appels} appels vus`);
  });

  it('le workflow pose VENTES_DETAIL: oui sur les pas Ventes et Maturité du job ventes seulement (GM11 : ouvert le 2026-12-04 après l\'accord de Brow.X), et le dit en commentaire', () => {
    const yml = lire('.github/workflows/passage.yml');
    const code = yml.replace(/^\s*#.*$/gm, '').replace(/\s#.*$/gm, '');
    assert.deepEqual(code.match(/^.*VENTES_DETAIL.*$/gm)?.map((l) => l.trim()), ['VENTES_DETAIL: oui', 'VENTES_DETAIL: oui']); // valeur exacte, deux pas, rien d'autre
    const debut = code.indexOf('\n  ventes:\n');
    assert.ok(debut > 0 && !code.slice(0, debut).includes('VENTES_DETAIL'), 'aucun autre job ne pose la variable avant le job ventes');
    const job = code.slice(debut + 1).split(/\n  [a-z-]+:\n/)[1] ?? code.slice(debut);
    assert.equal(job.match(/VENTES_DETAIL: oui/g)?.length, 2, 'les deux poses sont dans le job ventes');
    assert.match(yml, /#[^\n]*Brow\.X[^\n]*VENTES_DETAIL|#[^\n]*VENTES_DETAIL[^\n]*\n(?:\s*#[^\n]*\n)*?\s*#[^\n]*Brow\.X/);
  });

  it('.env.example et application/.env.example listent VENTES_DETAIL vide (jamais « oui » : une copie ne doit pas ouvrir le traitement), avec une phrase', () => {
    for (const f of ['.env.example', 'application/.env.example']) {
      const src = lire(f);
      assert.equal(src.split('\n').filter((l) => /^VENTES_DETAIL=/.test(l)).join('|'), 'VENTES_DETAIL=', f);
      const i = src.split('\n').findIndex((l) => l === 'VENTES_DETAIL=');
      assert.match(src.split('\n').slice(Math.max(0, i - 4), i).join('\n'), /#.*(Brow\.X|valid)/i, `${f} : phrase`);
    }
  });

  it('les trois documents disent l\'interrupteur et l\'état actuel (ouvert)', () => {
    for (const f of ['docs/rgpd/registre-traitement.md', 'docs/architecture.md', 'docs/capacites-sav.md']) {
      const src = lire(f);
      assert.match(src, /`VENTES_DETAIL`[\s\S]{0,900}tat actuel : ouvert depuis le 2026-12-04/, `${f} : l'interrupteur et l'état actuel (ouvert)`);
    }
  });
});

// Aucun gid ne rejoint la base : un job complet (catalogue puis 61 jours, niveau commande et ligne) sur la fausse boutique de 26 mois, puis TOUTES les colonnes
// texte des six tables, lues dans information_schema (une colonne ajoutée plus tard est lue aussi). Les colonnes de clé hachée ne contiennent que 64 hexadécimaux ;
// les autres ni `gid://`, ni `@`, ni numéro `#…`, ni aucun identifiant client de la fausse boutique.
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const TABLES = ['ventes_jours', 'ventes_jours_produits', 'ventes_commandes', 'ventes_commandes_lignes', 'catalogue_produits', 'catalogue_variantes'];

describe('agrégat des ventes : aucun gid ni identifiant client en base après un job complet', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  const MAINTENANT = new Date('2026-11-15T16:00:00Z');
  const boutique = boutique26Mois(7, MAINTENANT, { diviseur: 4 });
  before(async () => {
    process.env.SAV_CLE_HACHAGE = 'cle-de-test-synthetique-isolement-0123456789-pas-un-secret';
    reessaisShopify.max = 0;
    base = ouvrir(URL_BASE!);
    await base.sql`truncate ventes_jours_produits, ventes_jours, ventes_commandes, ventes_commandes_lignes, catalogue_variantes, catalogue_produits restart identity cascade`;
    await base.sql`delete from curseurs where cle like 'ventes:%'`;
    await base.sql`delete from parametres where cle = 'interrupteur_arret'`;
  });
  after(async () => { await base?.fermer(); });

  it('toutes les colonnes texte des six tables : clés hachées en 64 hexadécimaux, ailleurs ni gid, ni @, ni #…, ni identifiant client (MD10)', async () => {
    const b = boutiqueFactice(boutique.commandes, { maintenant: MAINTENANT, variantes: boutique.variantes });
    const bilan = await lancerVentes({ db: base.db, config: b.config, maintenant: MAINTENANT, journal: () => {}, hacheur: hacheurDeLEnvironnement(), detail: true });
    assert.equal(bilan.joursRecalcules.length, 61);
    const colonnes = await base.sql`select table_name as t, column_name as c from information_schema.columns
      where table_schema = 'public' and table_name in ${base.sql(TABLES)} and data_type in ('text', 'character varying') order by 1, 2`;
    assert.ok(colonnes.some((x) => x.c === 'client_cle') && colonnes.some((x) => x.c === 'titre'), 'colonnes texte lues');
    const ids = boutique.clientes.map(String);
    assert.ok(ids.length > 10, `${ids.length} clientes factices`);
    let valeurs = 0;
    for (const { t, c } of colonnes) {
      const lignes = await base.sql`select distinct ${base.sql(c as string)}::text as v from ${base.sql(t as string)} where ${base.sql(c as string)} is not null`;
      for (const { v } of lignes) {
        valeurs++;
        const x = String(v);
        if (c === 'commande_cle' || c === 'client_cle') { assert.match(x, /^[0-9a-f]{64}$/, `${t}.${c}`); continue; }
        assert.doesNotMatch(x, /gid:\/\/|@|#\d/, `${t}.${c}`);
        for (const id of ids) assert.ok(!x.includes(id), `${t}.${c} contient un identifiant client`);
      }
    }
    const [n] = await base.sql`select count(*)::int as n, count(client_cle)::int as k from ventes_commandes`;
    assert.ok(n!.n > 100 && n!.k > 50, JSON.stringify(n));
    assert.ok(valeurs > 200, String(valeurs));
  });
});

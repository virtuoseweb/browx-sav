// Agrégat quotidien des ventes : isolement et données personnelles, par lecture des sources (sans base). Le lot ne touche pas à la version du routeur par ses
// propres fichiers (schema-ventes, store/ventes, jobs/ventes : jamais importés par un fichier décisif, jamais dans l'empreinte), aucune table ni aucun curseur des ventes
// n'est nommé hors de leurs modules, le job n'écrit rien dans `passages`, les documents GraphQL de la lecture n'ont ni e-mail, ni client, ni adresse, ni mutation,
// et le workflow le lance comme `ombre` (après le passage, jamais après une annulation, délai propre, échec sans effet sur le run).
// Conséquence nommée : connectors/shopify.ts, modifié par ce lot, ENTRE dans la version du routeur (fichiersDeVersion) : les décisions prises après la fusion portent une
// version nouvelle (comme à chaque modification de ce connecteur).
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fichiersDeVersion } from './passage.ts';

const RACINE = fileURLToPath(new URL('..', import.meta.url));
const lire = (c: string): string => readFileSync(`${RACINE}/${c}`, 'utf8');
export const MODULES_VENTES = new Set(['store/schema-ventes.ts', 'store/ventes.ts', 'store/ventes-calcul.ts', 'jobs/ventes.ts', 'jobs/ventes-boutique-factice.ts']);
const IDENTIFIANTS = /ventes_jours|ventesJours|ventesJoursProduits|ventes:maj|CLE_MAJ\b|marquerJoursManquants|CLE_VERROU_VENTES/;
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
      for (const mot of ['ventes_jours', 'ventesJours', 'ventes:maj', 'CLE_MAJ', 'marquerJoursManquants']) assert.deepEqual(fautifs((x) => (x === c ? `// ${mot}` : '')), [c], `${c} ${mot}`);
    }
    for (const m of MODULES_VENTES) assert.ok(statSync(`${RACINE}/${m}`).isFile(), m);
  });

  it('hors de l\'empreinte du routeur, et aucun fichier décisif ne les importe (ni `from`, ni import nu, ni import dynamique)', () => {
    const version = fichiersDeVersion();
    for (const m of MODULES_VENTES) assert.ok(!version.includes(m), `${m} dans l'empreinte`);
    assert.ok(version.includes('jobs/passage.ts') && version.includes('store/db.ts') && version.includes('store/schema.ts'), 'empreinte lue');
    for (const f of version) {
      const specs = [...lire(f).matchAll(SPECIFICATEUR)].map((m) => (m[1] ?? m[2] ?? m[3])!);
      assert.deepEqual(specs.filter((x) => /(schema-ventes|\/ventes|ventes-calcul|ventes-boutique-factice)(\.ts)?$/.test(x)), [], f);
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
});

describe('agrégat des ventes : aucune donnée personnelle, aucune écriture Shopify', () => {
  const bloc = lire('connectors/shopify.ts');
  const debut = bloc.indexOf('// ---------- agrégat quotidien des ventes');
  const documents = [...bloc.slice(debut).matchAll(/`(query \w+[^`]*)`/g)].map((m) => m[1]!);

  it('la partie du connecteur de ce lot porte ses documents (quatre : mises à jour, jour, lignes de supplément, capacité, sonde)', () => {
    assert.ok(debut > 0);
    assert.ok(documents.length >= 5, `${documents.length} documents`);
  });

  it('documents GraphQL : requêtes `query` seulement, sans email, customer, shippingAddress, billingAddress, phone, name ni mutation', () => {
    for (const d of documents) {
      assert.match(d, /^query \w+/);
      assert.doesNotMatch(d, /mutation|email|customer|shippingAddress|billingAddress|phone|\bname\b|\bnote\b|\baddress\b/i, d);
    }
  });

  it('le job et la lecture des ventes n\'appellent aucun verbe d\'écriture Shopify : pas de POST hors échange de jeton et requêtes GraphQL, pas de mutation', () => {
    const src = `${lire('jobs/ventes.ts')}\n${bloc.slice(debut)}`.replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(src, /mutation|method: '(PUT|PATCH|DELETE)'/);
  });

  it('colonnes de l\'agrégat : ni numéro de commande, ni client, adresse, e-mail ou nom (schéma)', () => {
    const schema = lire('store/schema-ventes.ts').replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(schema, /email|client|customer|adresse|address|\bnom\b|numero|name'|commande_id|order/i);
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
    assert.deepEqual(secrets, ['DATABASE_URL', 'SHOPIFY_API_VERSION', 'SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET', 'SHOPIFY_STORE_HANDLE']);
  });
});

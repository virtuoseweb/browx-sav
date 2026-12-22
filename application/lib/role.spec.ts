// Rôle courant, garde de l'Espace Simon et menu par rôle (lib/role.ts, lot U1, docs/ux-equipe.md §2). Session et redirection injectées :
// auth.ts et next/navigation ne se chargent pas sous node --test. Garde de source : chaque page de l'Espace Simon appelle exigerAdmin() en
// première instruction (une page sans garde se rend à l'équipe, quel que soit le menu).
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { EMAILS_PRETE, ENTREE_MARKETING, ESPACE_SIMON, destinationAdmin, exigerAdminAvec, menuDe, roleAvec } from './role.ts';
import type { DependancesRole } from './role.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';

class Redirection extends Error { cible: string; constructor(cible: string) { super(cible); this.cible = cible; } }
const LISTE = new Set(['equipe@example.test', 'admin@example.test']);
const deps = (adresse: string | null): DependancesRole => ({
  adresse: async () => adresse,
  autorisee: (a) => LISTE.has((a ?? '').toLowerCase()),
  adressesAdmin: () => ' Admin@Example.test ',
  rediriger: (cible) => { throw new Redirection(cible); },
});
const cibleDe = async (adresse: string | null): Promise<string | null> => {
  try { await exigerAdminAvec(deps(adresse)); return null; } catch (e) { if (e instanceof Redirection) return e.cible; throw e; }
};

describe('roleCourant (roleAvec)', () => {
  it('adresse admin : admin (casse et espaces de ADRESSES_ADMIN ignorés) ; adresse de l\'équipe : equipe', async () => {
    assert.equal(await roleAvec(deps('admin@example.test')), 'admin');
    assert.equal(await roleAvec(deps('equipe@example.test')), 'equipe');
  });
  it('hors liste blanche ou sans session : null, jamais admin ni equipe', async () => {
    assert.equal(await roleAvec(deps('intrus@example.test')), null);
    assert.equal(await roleAvec(deps(null)), null);
    assert.equal(await roleAvec({ ...deps('admin@example.test'), autorisee: () => false }), null, 'admin hors liste blanche');
  });
});

describe('exigerAdmin', () => {
  it('equipe : renvoyée vers / ; hors liste : vers /connexion ; admin : passe', async () => {
    assert.equal(await cibleDe('equipe@example.test'), '/');
    assert.equal(await cibleDe('intrus@example.test'), '/connexion');
    assert.equal(await cibleDe(null), '/connexion');
    assert.equal(await cibleDe('admin@example.test'), null);
    assert.deepEqual([destinationAdmin('admin'), destinationAdmin('equipe'), destinationAdmin(null)], [null, '/', '/connexion']);
  });
});

// Espace Simon (§6, U1) : toute page.tsx sous ces segments, trouvée par parcours du disque (une page ajoutée plus tard est contrôlée d'office).
// La garde est la PREMIÈRE instruction du composant de page (avant tout await de paramètres ou de base). Un segment doté d'un loading.tsx a
// en plus un layout.tsx gardé, dans le dossier du loading ou au-dessus : la page se rend dans la frontière Suspense du loading, sa
// redirection part après le squelette (200 et meta refresh) ; celle du layout part avant tout flux (vrai 307).
const SEGMENTS_ESPACE_SIMON = ['pourquoi', 'file', 'exceptions', 'alertes', 'passages', 'canvas', 'campagnes', 'couts-ia', 'mise-en-service', 'preuves', 'donnees', 'marketing'];
const RACINE_APP = new URL('../app/(app)/', import.meta.url);
const fichiersDe = (segment: string, nom: string): string[] =>
  (readdirSync(new URL(`${segment}/`, RACINE_APP), { recursive: true }) as string[])
    .filter((f) => f === nom || f.endsWith(`/${nom}`)).map((f) => `${segment}/${f}`).sort();
const PAGES_ESPACE_SIMON = SEGMENTS_ESPACE_SIMON.flatMap((s) => fichiersDe(s, 'page.tsx'));
const LOADINGS_ESPACE_SIMON = SEGMENTS_ESPACE_SIMON.flatMap((s) => fichiersDe(s, 'loading.tsx'));
const lire = (chemin: string) => readFileSync(new URL(chemin, RACINE_APP), 'utf8');

export function premiereInstruction(source: string): string | null {
  const sans = source.replace(/\/\/.*$/gm, '');
  const debut = sans.indexOf('export default async function');
  if (debut < 0) return null;
  const corps = sans.indexOf(') {\n', debut);
  return corps < 0 ? null : sans.slice(corps + 4).split('\n').map((l) => l.trim()).find((l) => l !== '') ?? null;
}

// Layouts qui enveloppent un loading.tsx : le dossier du loading, puis ses parents jusqu'à la racine du segment.
function layoutsAuDessus(loading: string): string[] {
  const parties = loading.split('/').slice(0, -1);
  const r: string[] = [];
  for (let n = parties.length; n >= 1; n--) {
    const chemin = `${parties.slice(0, n).join('/')}/layout.tsx`;
    if (existsSync(new URL(chemin, RACINE_APP))) r.push(chemin);
  }
  return r;
}

describe('garde de source : chaque page de l\'Espace Simon commence par await exigerAdmin()', () => {
  it('le parcours trouve les pages et les loading des six segments', () => {
    assert.ok(PAGES_ESPACE_SIMON.length >= 9, PAGES_ESPACE_SIMON.join(', '));
    for (const s of SEGMENTS_ESPACE_SIMON) assert.ok(PAGES_ESPACE_SIMON.some((p) => p.startsWith(`${s}/`)), s);
    assert.ok(LOADINGS_ESPACE_SIMON.length >= 5, LOADINGS_ESPACE_SIMON.join(', '));
  });
  for (const page of PAGES_ESPACE_SIMON) {
    it(page, () => {
      const source = lire(page);
      assert.equal(premiereInstruction(source), 'await exigerAdmin();', page);
      assert.match(source, /^import \{ exigerAdmin \} from '(?:\.\.\/)+lib\/role\.ts';$/m);
    });
  }
  for (const loading of LOADINGS_ESPACE_SIMON) {
    it(`${loading} : un layout gardé l'enveloppe (vrai 307, aucun squelette)`, () => {
      const gardes = layoutsAuDessus(loading).filter((l) => premiereInstruction(lire(l)) === 'await exigerAdmin();');
      assert.ok(gardes.length > 0, `aucun layout gardé au-dessus de ${loading}`);
    });
  }
  it('le contrôle mord : une page sans garde, ou gardée après une lecture, échoue', () => {
    assert.notEqual(premiereInstruction('export default async function P() {\n  const r = await searchParams;\n  await exigerAdmin();\n}'), 'await exigerAdmin();');
    assert.equal(premiereInstruction('export default async function P() {\n  // garde\n  await exigerAdmin(); // note\n}'), 'await exigerAdmin();');
    assert.equal(premiereInstruction('export default async function L({ children }: { children: ReactNode }) {\n  await exigerAdmin();\n  return children;\n}'), 'await exigerAdmin();');
    assert.deepEqual(layoutsAuDessus('passages/(liste)/loading.tsx'), ['passages/layout.tsx']);
  });
  it('chaque entrée de l\'Espace Simon du menu est un segment contrôlé', () => {
    for (const e of [...ESPACE_SIMON.entrees, ENTREE_MARKETING]) assert.ok(SEGMENTS_ESPACE_SIMON.includes(e.href.slice(1)), e.href);
  });
  it('Marketing (lot M1) : le layout du segment garde l\'administration PUIS rend introuvable un module coupé, avant tout rendu', () => {
    const source = lire('marketing/layout.tsx').replace(/\/\/.*$/gm, '');
    assert.match(source, /export default async function \w+\([^)]*\)[^{]*\{\s*await exigerAdmin\(\);\s*if \(!\(await marketingOuvert\(\)\)\) notFound\(\);\s*return children;\s*\}/);
    for (const p of PAGES_ESPACE_SIMON.filter((x) => x.startsWith('marketing/'))) assert.match(lire(p), /if \(r === null \|\| !r\.actif\) notFound\(\);/, p);
    assert.ok(PAGES_ESPACE_SIMON.filter((x) => x.startsWith('marketing/')).length >= 4);
  });
});

describe('menu par rôle', () => {
  it('équipe : un seul groupe sans intitulé, les entrées du §2 (E-mails clientes masquée tant que /emails n\'existe pas)', () => {
    const m = menuDe('equipe');
    assert.equal(m.length, 1);
    assert.equal(m[0]!.titre, null);
    assert.deepEqual(m[0]!.entrees.map((e) => [e.libelle, e.href]), [
      ['Aujourd’hui', '/'], ['À traiter', '/dossiers'], ['Notifications', '/notifications'], ['À confirmer', '/remboursements'], ['Clientes', '/clients'], ['Colis revenus', '/colis-revenus'], ['Non expédiées', '/commandes-non-expediees'], ['Litiges Futurlog', '/litiges'], ['Stocks', '/stocks'], ['Mes chiffres', '/business'],
      ...(EMAILS_PRETE ? [['E-mails clientes', '/emails/automatiques']] : []), ['Base de connaissance', '/connaissance'], ['Parcours', '/parcours'], ['Réglages', '/reglages'],
    ]);
    assert.deepEqual(m[0]!.entrees.filter((e) => e.compteur !== undefined).map((e) => [e.href, e.compteur]), [['/notifications', 'notifications'], ['/remboursements', 'remboursements'], ['/connaissance', 'connaissance']],
      'trois compteurs pour l\'équipe : les notifications (NOTIFICATIONS-1215), « À confirmer », remboursements à valider et actions à confirmer (lot C, D7), les informations à vérifier (lot K5)');
  });
  it('administration : les mêmes, puis « Espace Simon » (Pourquoi laissées, File, Exceptions, Alertes, Passages, Canvas, Campagnes SAV, Coûts IA, Mise en service, Preuves)', () => {
    const [commun, espace] = menuDe('admin');
    assert.deepEqual(commun, menuDe('equipe')[0]);
    assert.equal(espace!.titre, 'Espace Simon');
    assert.deepEqual(espace!.entrees.map((e) => e.libelle), ['Pourquoi laissées', 'File', 'Exceptions', 'Alertes', 'Passages', 'Canvas', 'Campagnes SAV', 'Coûts IA', 'Mise en service', 'Preuves', 'Données']);
  });
  it('Marketing (lot M1) : entrée de l\'Espace Simon seulement module ouvert ; jamais pour l\'équipe', () => {
    assert.deepEqual(menuDe('admin', { marketing: true })[1]!.entrees.map((e) => e.href).at(-1), '/marketing');
    assert.deepEqual(menuDe('admin', { marketing: false }), menuDe('admin'));
    assert.ok(!menuDe('admin').some((g) => g.entrees.some((e) => e.href === '/marketing')));
    assert.deepEqual(menuDe('equipe', { marketing: true }), menuDe('equipe'));
    assert.ok(!ESPACE_SIMON.entrees.includes(ENTREE_MARKETING), 'la constante partagée reste intacte');
  });
  it('les mots du menu de l\'équipe sont propres', () => {
    for (const e of menuDe('equipe')[0]!.entrees) assert.deepEqual(trouverMotsInterdits(e.libelle), [], e.libelle);
  });
});

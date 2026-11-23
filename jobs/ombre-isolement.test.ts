// Isolement de la route d'ombre « première lecture » : les tables routes_ombre et essais_ombre et leur interrupteur ne sont connus que de leurs quatre modules
// (store/schema-ombre.ts, store/ombre-humain.ts, jobs/ombre-humain.ts, scripts/mesure-ombre.ts) ; ni le moteur (jobs/actions.ts, le disjoncteur,
// le rapport, le canvas, le tableau) ne les lit ; l'application ne nomme jamais ces tables, elle ne lit l'ombre que par les deux sorties de store/ombre-humain.ts
// (ombreDuDossierSql, lireOmbreDesDossiers : lot « Demandes justes »). Et aucun de ces modules n'entre dans la version du routeur : les décisions
// réelles gardent leur version. Lecture des sources seulement, sans base.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fichiersDeVersion } from './passage.ts';

const RACINE = fileURLToPath(new URL('..', import.meta.url));
const IDENTIFIANTS = /routes_ombre|routesOmbre|essais_ombre|essaisOmbre|noterEssais|requeteCiblesOmbre|ecrireOmbre|lireInterrupteurOmbre|ombre_humain_active/;
export const MODULES_OMBRE = new Set(['store/schema-ombre.ts', 'store/ombre-humain.ts', 'jobs/ombre-humain.ts', 'scripts/mesure-ombre.ts']);
export const MODULES_SIMULATION = ['store/schema-simulations.ts', 'store/simulations.ts', 'store/revue-simulations.ts', 'store/mesure-simulations.ts', 'store/ecarts.ts', 'jobs/ombre-rangs.ts',
  // Juge v2 (H12 e, lots J1 et J3) : table de gravité et mesure du juge, lues par le script, le job du juge et la page de mesure seulement.
  'store/gravite.ts', 'store/mesure-juge.ts',
  // Rejeu par fil entier (lots R2 et R3, 2026-11-23) : comparateur, verdict du fil, tables de mesure ; lus par la seule phase de comparaison.
  'core/comparateur-etape.ts', 'core/verdict-fil.ts', 'store/schema-mesure.ts', 'store/mesure-fil.ts'];
// Phase de comparaison du rejeu : le service (l'ombre, le passage) n'atteint jamais ses modules ni le juge (il ne voit jamais la réponse de l'équipe).
export const MODULES_COMPARAISON = ['core/comparateur-etape.ts', 'core/verdict-fil.ts', 'store/schema-mesure.ts', 'store/mesure-fil.ts', 'scripts/rapport-rejeu-fil.ts',
  'scripts/juge-concordance.ts', 'core/juge-concordance.ts', 'store/gravite.ts'];
const IGNORES = new Set(['node_modules', 'migrations', '.next', 'coverage', '.claude']);

function fichiersScannes(racine: string): string[] {
  const sortie: string[] = [];
  const parcourir = (dossier: string) => {
    for (const nom of readdirSync(`${racine}/${dossier}`)) {
      const chemin = `${dossier}/${nom}`;
      if (statSync(`${racine}/${chemin}`).isDirectory()) { if (!IGNORES.has(nom)) parcourir(chemin); continue; }
      if (/\.(ts|tsx|mts|js|mjs)$/.test(nom) && !/\.(test|spec)\.(ts|tsx)$/.test(nom) && !MODULES_OMBRE.has(chemin)) sortie.push(chemin);
    }
  };
  for (const d of ['jobs', 'core', 'connectors', 'store', 'scripts', 'eval', 'application']) parcourir(d);
  return sortie;
}
export function fautifs(racine: string, lire: (chemin: string) => string = (c) => readFileSync(`${racine}/${c}`, 'utf8')): string[] {
  return fichiersScannes(racine).filter((c) => IDENTIFIANTS.test(lire(c)));
}

describe('route d\'ombre : isolement', () => {
  it('aucun module hors des quatre de l\'ombre (moteur, application, scripts) ne nomme la table, ses fonctions ni son interrupteur', () => {
    assert.deepEqual(fautifs(RACINE), []);
  });

  it('la garde voit une référence glissée dans un lecteur du moteur ou de l\'application (elle ne scanne pas à vide)', () => {
    const fichiers = fichiersScannes(RACINE);
    for (const c of ['jobs/actions.ts', 'jobs/disjoncteur.ts', 'jobs/rapport.ts', 'store/tableau.ts', 'store/canvas.ts', 'application/lib/agent-sav.ts', 'jobs/passage.ts']) {
      assert.ok(fichiers.includes(c), `${c} scanné`);
      for (const mot of ['routes_ombre', 'routesOmbre', 'essais_ombre', 'essaisOmbre', 'noterEssais', 'requeteCiblesOmbre', 'ecrireOmbre', 'lireInterrupteurOmbre', 'ombre_humain_active']) {
        assert.deepEqual(fautifs(RACINE, (x) => (x === c ? `// ${mot}` : '')), [c], `${c} ${mot}`);
      }
    }
  });

  it('les quatre modules de l\'ombre existent (une exemption sur un nom disparu serait vide)', () => {
    for (const m of MODULES_OMBRE) assert.ok(statSync(`${RACINE}/${m}`).isFile(), m);
  });

  it('version du routeur : aucun module de l\'ombre n\'entre dans son empreinte (ni directement, ni par import d\'un fichier décisif)', () => {
    const version = fichiersDeVersion();
    for (const m of MODULES_OMBRE) assert.ok(!version.includes(m), m);
    assert.ok(version.includes('jobs/passage.ts') && version.includes('store/db.ts') && version.includes('store/schema.ts'), 'empreinte lue');
  });

  it('aucun fichier décisif n\'importe un module de l\'ombre', () => {
    for (const f of fichiersDeVersion()) {
      // Toute forme d'import (from, import nu, import dynamique) : fichiersDeVersion ne suit que `from`, un import nu échapperait à l'empreinte.
      const specs = [...readFileSync(`${RACINE}/${f}`, 'utf8').matchAll(SPECIFICATEUR)].map((m) => (m[1] ?? m[2] ?? m[3])!);
      assert.deepEqual(specs.filter((x) => /(ombre-humain|schema-ombre)(\.ts)?$/.test(x)), [], f);
    }
  });

  // Simulations, avis et concordances (migration 0031) : état de vue et de mesure. Ni le moteur (fichiers décisifs, donc la version du routeur) ni
  // l'envoi, le disjoncteur ou le routeur ne les lisent : un avis ou une concordance ne change jamais une décision ni un réglage.
  it('simulations, avis, concordances : hors de la version du routeur et jamais importés par un fichier décisif', () => {
    const version = fichiersDeVersion();
    for (const m of MODULES_SIMULATION) {
      assert.ok(statSync(`${RACINE}/${m}`).isFile(), `${m} existe`);
      assert.ok(!version.includes(m), `${m} dans l'empreinte`);
    }
    for (const f of version) {
      const specs = [...readFileSync(`${RACINE}/${f}`, 'utf8').matchAll(SPECIFICATEUR)].map((m) => (m[1] ?? m[2] ?? m[3])!);
      assert.deepEqual(specs.filter((x) => /(schema-simulations|\/simulations|revue-simulations|mesure-simulations|\/ecarts|ombre-rangs|\/gravite|mesure-juge|juge-ombre|comparateur-etape|verdict-fil|schema-mesure|mesure-fil|rapport-rejeu-fil)(\.ts)?$/.test(x)), [], f);
    }
  });

  it('la garde des simulations voit un import glissé dans un fichier décisif (elle ne lit pas à vide)', () => {
    const f = 'jobs/passage.ts';
    const specs = [...`import { x } from '../store/simulations.ts';`.matchAll(SPECIFICATEUR)].map((m) => (m[1] ?? m[2] ?? m[3])!);
    assert.deepEqual(specs.filter((x) => /(schema-simulations|\/simulations|revue-simulations|mesure-simulations|\/ecarts|ombre-rangs|\/gravite|mesure-juge|juge-ombre|comparateur-etape|verdict-fil|schema-mesure|mesure-fil|rapport-rejeu-fil)(\.ts)?$/.test(x)), ['../store/simulations.ts'], f);
  });

  it('ni le moteur ni l\'envoi ne portent le graphe des simulations : seuls l\'ombre, le juge, l\'avis et la page de mesure y mènent', () => {
    const decisifs = new Set(fichiersDeVersion());
    for (const m of MODULES_SIMULATION) assert.ok(!decisifs.has(m), m);
    assert.ok(!decisifs.has('jobs/juge-ombre.ts'), 'le job du juge hors de la version du routeur');
    for (const racine of ['jobs/actions.ts', 'jobs/disjoncteur.ts', 'jobs/passage.ts']) {
      const g = grapheSansPassage([racine]);
      for (const m of MODULES_SIMULATION) assert.ok(!g.has(m), `${racine} atteint ${m} : ${g.get(m)?.join(' → ')}`);
    }
  });

  it('rejeu par fil : ni l\'ombre (phase 1) ni le passage n\'atteignent le comparateur, le verdict, les tables de mesure ni le juge', () => {
    for (const m of MODULES_COMPARAISON) assert.ok(statSync(`${RACINE}/${m}`).isFile(), `${m} existe`);
    // Le passage (arrêt du graphe) : ses fichiers décisifs sont lus par la garde des simulations ci-dessus, motifs du rejeu compris.
    for (const racine of ['jobs/ombre-humain.ts', 'store/ombre-humain.ts', 'jobs/actions.ts', 'jobs/disjoncteur.ts']) {
      const g = grapheSansPassage([racine]);
      assert.ok(g.has('store/db.ts') || racine === 'jobs/disjoncteur.ts', `${racine} : graphe réel`);
      for (const m of MODULES_COMPARAISON) assert.ok(!g.has(m), `${racine} atteint ${m} : ${g.get(m)?.join(' → ')}`);
    }
    // Témoin : la garde voit un import glissé (elle ne lit pas à vide).
    const g = grapheSansPassage(['jobs/ombre-humain.ts'], (c) => (c === 'jobs/ombre-humain.ts' ? `import { x } from '../core/comparateur-etape.ts';` : readFileSync(`${RACINE}/${c}`, 'utf8')));
    assert.ok(g.has('core/comparateur-etape.ts'));
  });

  // Compensation de la garde IA-5 (core/proposition-isolement.test.ts) : l'ombre appelle le passage en bibliothèque, sans `enquetes` (test g de
  // jobs/ombre-humain.test.ts). Hors de jobs/passage.ts, son graphe d'imports d'exécution n'atteint ni le proposeur ni sa table.
  it('graphe d\'imports de l\'ombre, arrêté à jobs/passage.ts : jamais core/proposition.ts ni store/propositions.ts', () => {
    const graphe = grapheSansPassage(['jobs/ombre-humain.ts', 'store/ombre-humain.ts', 'store/schema-ombre.ts', 'scripts/mesure-ombre.ts', 'scripts/juge-concordance.ts', 'jobs/juge-ombre.ts']);
    assert.ok(graphe.has('jobs/passage.ts') && graphe.has('store/db.ts'), 'graphe réel');
    for (const c of ['core/proposition.ts', 'store/propositions.ts']) assert.ok(!graphe.has(c), `${c} atteint : ${graphe.get(c)?.join(' → ')}`);
  });
});

const SPECIFICATEUR = /(?:^|[;\n])\s*(?:import|export)\s+(?!type\s)[^'";]*?from\s+['"]([^'"]+)['"]|(?:^|[;\n])\s*import\s+['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]/g;
export function grapheSansPassage(racines: string[], lire: (c: string) => string = (c) => readFileSync(`${RACINE}/${c}`, 'utf8')): Map<string, string[]> {
  const vus = new Map<string, string[]>();
  const pile: [string, string[]][] = racines.map((r) => [r, [r]]);
  while (pile.length > 0) {
    const [f, chemin] = pile.pop()!;
    if (vus.has(f)) continue;
    vus.set(f, chemin);
    if (f === 'jobs/passage.ts') continue; // le passage, producteur des propositions, est exempté par la garde IA-5 elle-même
    for (const m of lire(f).matchAll(SPECIFICATEUR)) {
      const spec = (m[1] ?? m[2] ?? m[3])!;
      if (!spec.startsWith('.')) continue;
      const cible = relative(RACINE, resolve(dirname(`${RACINE}/${f}`), spec));
      if (existsSync(`${RACINE}/${cible}`) && !vus.has(cible)) pile.push([cible, [...chemin, cible]]);
    }
  }
  return vus;
}

// Script de démonstration (start-demo.sh, docs/demo-client.md §3.1) : syntaxe, refus sans application/.env.local, refus des ports réservés, puis le
// vrai script dans un dossier temporaire avec un faux `next` (aucun réseau, aucun vrai build, aucun port tenu) : variables posées, port passé, build
// seulement si besoin, jamais de lecture de .env.local, arrêt propre sur SIGINT. Aucun passage, rejeu ni appel d'IA n'est lancé par ce test.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';

const SCRIPT = new URL('../start-demo.sh', import.meta.url).pathname;
const temporaires: string[] = [];
after(() => { for (const d of temporaires) rmSync(d, { recursive: true, force: true }); });

// Dépôt factice : le script copié, application/ avec un faux `next` qui note ses arguments et son environnement.
function depot({ env = true, build = false }: { env?: boolean; build?: boolean } = {}) {
  const d = mkdtempSync(join(tmpdir(), 'start-demo-'));
  temporaires.push(d);
  copyFileSync(SCRIPT, join(d, 'start-demo.sh'));
  chmodSync(join(d, 'start-demo.sh'), 0o755);
  const app = join(d, 'application');
  mkdirSync(join(app, 'node_modules', '.bin'), { recursive: true });
  const journal = join(d, 'journal.txt');
  const faux = join(app, 'node_modules', '.bin', 'next');
  writeFileSync(faux, [
    '#!/usr/bin/env bash',
    `echo "next $* | DEMO_PERIMETRE=\${DEMO_PERIMETRE:-} AUTH_TRUST_HOST=\${AUTH_TRUST_HOST:-} | pid=$$" >> '${journal}'`,
    `if [ "$1" = start ] && [ -n "\${FAUX_NEXT_DORT:-}" ]; then exec sleep 300; fi`,
    'exit 0',
    '',
  ].join('\n'));
  chmodSync(faux, 0o755);
  // Contenu sentinelle, illisible : le script doit se contenter de constater sa présence.
  if (env) { writeFileSync(join(app, '.env.local'), 'SENTINELLE_SECRETE=ne-jamais-lire\n'); chmodSync(join(app, '.env.local'), 0o000); }
  if (build) { mkdirSync(join(app, '.next'), { recursive: true }); writeFileSync(join(app, '.next', 'BUILD_ID'), 'x'); }
  return { d, app, journal, lancer: (e: Record<string, string> = {}) => spawnSync('bash', [join(d, 'start-demo.sh')], {
    encoding: 'utf8', timeout: 30_000, env: { ...process.env, DEMO_SANS_NAVIGATEUR: '1', PORT_DEMO: '3217', ...e },
  }) };
}
const lignes = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean) : []);

describe('start-demo.sh', () => {
  it('est exécutable et sa syntaxe est valide (bash -n)', () => {
    assert.ok((statSync(SCRIPT).mode & 0o111) !== 0, 'bit exécutable absent');
    const r = spawnSync('bash', ['-n', SCRIPT], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  });

  it('refuse sans application/.env.local : sortie 1, message clair, rien lancé ni installé', () => {
    const { d, journal, lancer } = depot({ env: false });
    const r = lancer();
    assert.equal(r.status, 1, `${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /application\/\.env\.local est absent/);
    assert.deepEqual(lignes(journal), [], 'aucun appel à next');
    assert.equal(existsSync(join(d, 'application', '.next')), false);
  });

  it('refuse les ports réservés 3190 à 3192, un port non numérique ou hors plage : sortie 2, avant toute autre vérification', () => {
    const { lancer, journal } = depot({ env: false });
    for (const p of ['3190', '3191', '3192', 'abc', '80', '70000', '3210; echo']) {
      const r = lancer({ PORT_DEMO: p });
      assert.equal(r.status, 2, `${p} : ${r.stdout}${r.stderr}`);
    }
    assert.deepEqual(lignes(journal), []);
  });

  it('lance next build puis next start sur le port demandé, avec DEMO_PERIMETRE=oui et AUTH_TRUST_HOST=true, sans lire .env.local', () => {
    const { journal, lancer, app } = depot();
    const r = lancer();
    assert.equal(r.status, 3, 'le faux next quitte aussitôt : « s\'est arrêté au démarrage »');
    const l = lignes(journal);
    assert.equal(l.length, 2, l.join('\n'));
    assert.match(l[0]!, /^next build \|/);
    assert.match(l[1]!, /^next start -p 3217 \| DEMO_PERIMETRE=oui AUTH_TRUST_HOST=true \|/);
    assert.doesNotMatch(`${r.stdout}${r.stderr}${l.join('\n')}`, /SENTINELLE|ne-jamais-lire/);
    assert.equal(statSync(join(app, '.env.local')).mode & 0o777, 0o000, '.env.local intact');
  });

  it('un build récent n\'est pas reconstruit ; un build plus vieux que le dernier commit l\'est', () => {
    const frais = depot({ build: true });
    const git = (d: string, ...a: string[]) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...a], { cwd: d, encoding: 'utf8' });
    for (const x of [frais]) { git(x.d, 'init', '-q'); writeFileSync(join(x.d, 'f'), '1'); git(x.d, 'add', 'f'); git(x.d, 'commit', '-q', '-m', 'c'); }
    const futur = new Date(Date.now() + 3_600_000);
    utimesSync(join(frais.app, '.next', 'BUILD_ID'), futur, futur);
    frais.lancer();
    assert.deepEqual(lignes(frais.journal).map((x) => x.split(' ')[1]), ['start'], 'build plus récent que le commit : pas de build');

    const vieux = depot({ build: true });
    git(vieux.d, 'init', '-q'); writeFileSync(join(vieux.d, 'f'), '1'); git(vieux.d, 'add', 'f'); git(vieux.d, 'commit', '-q', '-m', 'c');
    const passe = new Date(Date.now() - 3_600_000);
    utimesSync(join(vieux.app, '.next', 'BUILD_ID'), passe, passe);
    vieux.lancer();
    assert.deepEqual(lignes(vieux.journal).map((x) => x.split(' ')[1]), ['build', 'start'], 'build plus vieux que le commit : reconstruit');
  });

  it('refuse un port déjà occupé sans rien arrêter', async () => {
    const { createServer } = await import('node:net');
    const srv = createServer();
    await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
    const port = String((srv.address() as { port: number }).port);
    try {
      const { journal, lancer } = depot({ build: true });
      const r = lancer({ PORT_DEMO: port });
      assert.equal(r.status, 3);
      assert.match(r.stderr, /déjà utilisé/);
      assert.deepEqual(lignes(journal).filter((x) => x.startsWith('next start')), []);
    } finally { srv.close(); }
  });

  it('Ctrl+C : le serveur lancé par le script est arrêté, sortie 0', async () => {
    const { d, journal } = depot({ build: true });
    const enfant = spawn('bash', [join(d, 'start-demo.sh')], {
      env: { ...process.env, DEMO_SANS_NAVIGATEUR: '1', PORT_DEMO: '3218', FAUX_NEXT_DORT: '1' }, stdio: 'ignore',
    });
    const fini = new Promise<number | null>((ok) => enfant.on('exit', (c) => ok(c)));
    const debut = Date.now();
    while (!lignes(journal).some((x) => x.startsWith('next start')) && Date.now() - debut < 10_000) await new Promise((r) => setTimeout(r, 100));
    const pid = Number(/pid=(\d+)/.exec(lignes(journal).find((x) => x.startsWith('next start'))!)![1]);
    assert.doesNotThrow(() => process.kill(pid, 0), 'le serveur tourne');
    enfant.kill('SIGINT');
    assert.equal(await fini, 0);
    assert.throws(() => process.kill(pid, 0), 'le serveur est arrêté avec le script');
  });
});

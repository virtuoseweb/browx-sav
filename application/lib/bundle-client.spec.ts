// Garde du bundle navigateur : aucun module chargé côté client ('use client' et tout ce qu'il importe en valeur) n'atteint le pilote Postgres
// (store/db.ts, paquet postgres). tsc et les tests unitaires ne le voient pas ; seul le build Next cassait (2026-11-15 : vocabulaire-categories.ts
// importait store/categories.ts, qui importe store/db.ts). Les imports de type (`import type`) sont effacés à la compilation et ne comptent pas ;
// un module 'use server' importé par le client n'envoie que des références d'actions, ses propres imports ne sont pas suivis.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, it } from 'node:test';

const APP = resolve(import.meta.dirname, '..');
const RACINE = resolve(APP, '..');
const INTERDITS = [join(RACINE, 'store/db.ts')];
const PAQUETS_INTERDITS = ['postgres', 'drizzle-orm/postgres-js'];

function sources(dossier: string): string[] {
  return readdirSync(dossier).flatMap((n) => {
    if (['node_modules', '.next', '.claude'].includes(n)) return [];
    const p = join(dossier, n);
    return statSync(p).isDirectory() ? sources(p) : /\.(ts|tsx)$/.test(n) && !/\.spec\.ts$/.test(n) ? [p] : [];
  });
}

// Imports en valeur d'un fichier : `import … from 'x'` hors `import type`, `export … from 'x'` hors `export type`, et `import 'x'`.
export function importsEnValeur(source: string): string[] {
  const r: string[] = [];
  const motif = /^\s*(import|export)\s+(type\s+)?([^'"]*?)\s*from\s*['"]([^'"]+)['"]|^\s*import\s+['"]([^'"]+)['"]/gm;
  for (const m of source.matchAll(motif)) {
    if (m[5] !== undefined) r.push(m[5]);
    else if (m[2] === undefined) r.push(m[4]!);
  }
  return r;
}

function resoudre(depuis: string, cible: string): string | null {
  if (!cible.startsWith('.')) return null;
  const base = resolve(dirname(depuis), cible);
  for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts')]) if (existsSync(c) && statSync(c).isFile()) return c;
  return null;
}

// Chemin d'imports d'un module client vers un module interdit, ou null.
function cheminInterdit(depart: string): string[] | null {
  const vus = new Set<string>();
  const pile: string[][] = [[depart]];
  while (pile.length > 0) {
    const chemin = pile.pop()!;
    const f = chemin[chemin.length - 1]!;
    if (vus.has(f)) continue;
    vus.add(f);
    if (INTERDITS.includes(f)) return chemin;
    const source = readFileSync(f, 'utf8');
    // Module d'actions serveur : le client n'en reçoit que des références (Next), ses imports restent sur le serveur.
    if (chemin.length > 1 && /^\s*['"]use server['"]/m.test(source)) continue;
    for (const i of importsEnValeur(source)) {
      if (PAQUETS_INTERDITS.includes(i)) return [...chemin, i];
      const suivant = resoudre(f, i);
      if (suivant !== null) pile.push([...chemin, suivant]);
    }
  }
  return null;
}

describe('bundle navigateur : jamais le pilote Postgres', () => {
  it('lecture des imports : les imports de type ne comptent pas', () => {
    assert.deepEqual(importsEnValeur("import type { A } from './a.ts';\nimport { B } from './b.ts';\nexport { C } from './c.ts';\nexport type { D } from './d.ts';\nimport './e.css';"),
      ['./b.ts', './c.ts', './e.css']);
  });

  it('aucun module « use client » n\'importe, même de loin, store/db.ts ou postgres', () => {
    const clients = sources(APP).filter((f) => /^\s*['"]use client['"]/m.test(readFileSync(f, 'utf8')));
    assert.ok(clients.length > 0, 'des modules client existent');
    const fautes = clients.flatMap((f) => {
      const c = cheminInterdit(f);
      return c === null ? [] : [c.map((p) => (p.startsWith('/') ? relative(RACINE, p) : p)).join(' → ')];
    });
    assert.deepEqual(fautes, []);
  });
});

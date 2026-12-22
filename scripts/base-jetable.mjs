// Création et suppression d'une base jetable pour scripts/tests-base-ci.sh, sans client psql (sa version varie sur ubuntu-latest) : paquet « postgres » de la racine.
// Usage : node scripts/base-jetable.mjs creer|supprimer <url d'administration> <nom de base>
// L'URL d'administration vise une base existante (« postgres ») sur localhost ou 127.0.0.1 ; le nom ne contient que [a-z0-9_] (pas de SQL libre).
import postgres from 'postgres';

const [action, url, nom] = process.argv.slice(2);
if (!['creer', 'supprimer'].includes(action ?? '') || !url || !/^[a-z][a-z0-9_]{0,62}$/.test(nom ?? '')) {
  console.error("usage : node scripts/base-jetable.mjs creer|supprimer <url d'administration> <nom [a-z0-9_]>");
  process.exit(2);
}
const hote = new URL(url).hostname;
if (hote !== 'localhost' && hote !== '127.0.0.1') {
  console.error("l'URL d'administration doit viser localhost ou 127.0.0.1");
  process.exit(2);
}
const sql = postgres(url, { max: 1, onnotice: () => {} });
try {
  await sql.unsafe(`drop database if exists ${nom}`);
  if (action === 'creer') {
    await sql.unsafe(`create database ${nom}`);
    // La production (Neon) n'a pas de compilation JIT ; l'image postgres:18 de la CI l'a et la déclenche sur les lectures de demandes (coût estimé élevé, tables
    // vides) : 202 s contre 52 s pour jobs/parcours/futurlog.test.ts, suite coupée à 35 minutes (2026-12-22).
    await sql.unsafe(`alter database ${nom} set jit = off`);
  }
} catch (e) {
  console.error(`base-jetable ${action} ${nom} : ${e instanceof Error ? e.message : e}`);
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 5 });
}

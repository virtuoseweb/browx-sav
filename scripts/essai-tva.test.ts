// FACTURE-1201 : le script d'essai refuse sans l'accord de Simon, avant tout import qui lit l'environnement. Seuls les refus sont exécutés : jamais l'appel réel.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { lireArguments } from './essai-tva.ts';

const SCRIPT = new URL('./essai-tva.ts', import.meta.url).pathname;
const ARGS = ['--commande', '#20073', '--tva', 'FR32123456789'];

describe('scripts/essai-tva.ts : arguments', () => {
  it('refuse sans --accord-simon, avant toute autre vérification', () => {
    assert.deepEqual(lireArguments(ARGS), { ok: false, refus: 'accord_simon_manquant' });
    assert.deepEqual(lireArguments([]), { ok: false, refus: 'accord_simon_manquant' });
  });
  it('accepte une commande et un n° de TVA valides avec l\'accord ; le n° est ramené à sa forme canonique', () => {
    assert.deepEqual(lireArguments([...ARGS, '--accord-simon']), { ok: true, arguments: { commande: '#20073', tva: 'FR32123456789' } });
    assert.deepEqual(lireArguments(['--commande', '#20073', '--tva', 'fr 32 123456789', '--accord-simon']), { ok: true, arguments: { commande: '#20073', tva: 'FR32123456789' } });
  });
  it('refuse une commande mal formée, une clé de TVA fausse, un argument inconnu ou manquant', () => {
    assert.deepEqual(lireArguments(['--commande', '20073', '--tva', 'FR32123456789', '--accord-simon']), { ok: false, refus: 'commande_invalide' });
    assert.deepEqual(lireArguments(['--commande', '#20073', '--tva', 'FR33123456789', '--accord-simon']), { ok: false, refus: 'tva_invalide' });
    assert.deepEqual(lireArguments([...ARGS, '--accord-simon', '--force']), { ok: false, refus: 'argument_inconnu' });
    assert.deepEqual(lireArguments(['--commande', '#20073', '--accord-simon']), { ok: false, refus: 'argument_manquant' });
  });
});

describe('scripts/essai-tva.ts : processus', () => {
  const lancer = (args: string[]) => spawnSync(process.execPath, [SCRIPT, ...args], { env: { PATH: process.env.PATH ?? '' }, encoding: 'utf8' });
  it('sans --accord-simon : code 2, un seul code de refus, aucune valeur imprimée, rien chargé (environnement vide)', () => {
    const r = lancer(ARGS);
    assert.equal(r.status, 2);
    assert.equal(r.stdout.trim(), 'refus=accord_simon_manquant');
    assert.ok(!r.stdout.includes('FR32') && !r.stderr.includes('FR32'));
  });
  it('avec l\'accord mais sans environnement Shopify : refus nommé, code 2, aucune connexion', () => {
    const r = lancer([...ARGS, '--accord-simon']);
    assert.equal(r.status, 2);
    assert.match(r.stdout.trim(), /^refus=environnement_incomplet manquantes=4$/);
  });
  it('la source : l\'accord est vérifié avant tout import dynamique, et aucun import statique ne lit l\'environnement ni le réseau', () => {
    const s = readFileSync(SCRIPT, 'utf8');
    const statiques = [...s.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]);
    assert.deepEqual(statiques, ['../core/tva.ts']);
    assert.ok(s.indexOf('lireArguments(process.argv') < s.indexOf("await import('../connectors"), 'les imports dynamiques viennent après la lecture des arguments');
  });
});

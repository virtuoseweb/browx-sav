// Formats des graphiques (lot G) : espaces insécables, signe moins U+2212, `null` jamais 0, compact, durées, mois.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ABSENT, FINE, formatDuree, formatEuros, formatNombre, formatPourcent, formatUnite, libelleMois } from './formats.ts';

describe('formatEuros', () => {
  it('écrit 12 345 € avec une espace fine insécable (U+202F) pour les milliers et avant le signe', () => {
    assert.equal(formatEuros(1_234_500), `12${FINE}345${FINE}€`);
    assert.match(formatEuros(1_234_500), /^12 345 €$/u);
  });
  it('ne contient aucune espace ordinaire', () => {
    for (const c of [0, 99, 100_000, 123_456_789, -250_000]) assert.doesNotMatch(formatEuros(c), / /);
  });
  it('null donne un tiret, jamais 0', () => {
    assert.equal(formatEuros(null), '–');
    assert.notEqual(formatEuros(null), formatEuros(0));
    assert.equal(formatEuros(0), `0${FINE}€`);
  });
  it('deux décimales à la demande, virgule française', () => {
    assert.equal(formatEuros(1_234_567, { decimales: 2 }), `12${FINE}345,67${FINE}€`);
  });
  it('compact : k€ dès 1 000 €, M€ dès un million, sans « ,0 » inutile', () => {
    assert.equal(formatEuros(1_234_500, { compact: true }), `12,3${FINE}k€`);
    assert.equal(formatEuros(1_200_000, { compact: true }), `12${FINE}k€`);
    assert.equal(formatEuros(99_900, { compact: true }), `999${FINE}€`);
    assert.equal(formatEuros(120_000_000, { compact: true }), `1,2${FINE}M€`);
    assert.equal(formatEuros(99_995_000, { compact: true }), `1${FINE}M€`, '999 950 € ne s’écrit pas « 1 000 k€ »');
  });
  it('un montant négatif porte U+2212', () => {
    assert.equal(formatEuros(-250_000), `−2${FINE}500${FINE}€`);
  });
});

describe('formatNombre, formatPourcent, formatDuree, libelleMois', () => {
  it('nombre : milliers fins, décimales, null', () => {
    assert.equal(formatNombre(1234), `1${FINE}234`);
    assert.equal(formatNombre(1234.5, { decimales: 1 }), `1${FINE}234,5`);
    assert.equal(formatNombre(null), '–');
    assert.equal(formatNombre(-3), '−3');
  });
  it('pourcent : « +12,5 % » avec U+202F, signe, moins U+2212, zéro sans signe', () => {
    assert.equal(formatPourcent(0.125, { signe: true, decimales: 1 }), `+12,5${FINE}%`);
    assert.equal(formatPourcent(-0.125, { signe: true, decimales: 1 }), `−12,5${FINE}%`);
    assert.equal(formatPourcent(0.125), `13${FINE}%`);
    assert.equal(formatPourcent(0, { signe: true }), `0${FINE}%`);
    assert.equal(formatPourcent(-0.001, { signe: true }), `0${FINE}%`, 'jamais « −0 % »');
    assert.equal(formatPourcent(null), '–');
    assert.equal(formatPourcent(0.2), `20${FINE}%`);
  });
  it('durée : minutes, heures, jours', () => {
    assert.equal(formatDuree(4), `4${FINE}min`);
    assert.equal(formatDuree(135), `2${FINE}h 15`);
    assert.equal(formatDuree(125), `2${FINE}h 05`);
    assert.equal(formatDuree(120), `2${FINE}h`);
    assert.equal(formatDuree(3 * 1440 + 4 * 60), `3${FINE}j 4${FINE}h`);
    assert.equal(formatDuree(2 * 1440), `2${FINE}j`);
    assert.equal(formatDuree(null), '–');
    assert.equal(formatDuree(-1), '–');
  });
  it('mois : long avec espace insécable, court sans année, clé mal formée rendue telle quelle', () => {
    assert.equal(libelleMois('2026-03'), 'mars 2026');
    assert.equal(libelleMois('2026-03', { court: true }), 'mars');
    assert.equal(libelleMois('2026-12', { court: true }), 'déc.');
    assert.equal(libelleMois('2026-13'), '2026-13');
    assert.equal(libelleMois('n’importe'), 'n’importe');
  });
  it('formatUnite route chaque unité', () => {
    assert.equal(formatUnite('euros', 100), `1${FINE}€`);
    assert.equal(formatUnite('nombre', 5), '5');
    assert.equal(formatUnite('pourcent', 0.5), `50${FINE}%`);
    assert.equal(formatUnite('minutes', 5), `5${FINE}min`);
    for (const u of ['euros', 'nombre', 'pourcent', 'minutes'] as const) assert.equal(formatUnite(u, null), ABSENT);
  });
});

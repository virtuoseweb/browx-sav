// Export CSV de « Mes chiffres » (lib/chiffres-csv.ts, §K.1 de la spécification) : UTF-8 avec BOM, séparateur `;`, décimale `,`, dates AAAA-MM-JJ,
// apostrophe devant toute cellule TEXTE qui commence par =, +, -, @, tabulation ou retour (injection de formule), 5 000 lignes au plus. Aucun accès base.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LIGNES_CSV_MAX, montantCsv, nomFichierCsv, reponseCsv, versCsv } from './chiffres-csv.ts';

const corps = (csv: string): string[] => csv.replace(/^﻿/, '').split('\r\n');

describe('format', () => {
  it('BOM en tête, séparateur `;`, fin de ligne CRLF, en-têtes français', () => {
    const csv = versCsv(['Jour', 'Commandes', 'Ventes TTC (€)'], [['2026-11-01', 12, montantCsv(132_050)]]);
    assert.equal(csv.charCodeAt(0), 0xfeff);
    assert.deepEqual(corps(csv), ['Jour;Commandes;Ventes TTC (€)', '2026-11-01;12;1320,50']);
  });

  it('décimale virgule, nombres négatifs gardés en nombres (jamais protégés), cellule vide pour null', () => {
    assert.deepEqual(corps(versCsv(['a', 'b', 'c', 'd'], [[-12.5, montantCsv(-1_250), null, 0.125]])), ['a;b;c;d', '-12,5;-12,50;;0,125']);
  });

  it('guillemets autour d\'une cellule qui porte `;`, un guillemet ou un retour ; guillemet doublé', () => {
    assert.deepEqual(corps(versCsv(['t'], [['Gel; "test" A']])), ['t', '"Gel; ""test"" A"']);
  });
});

describe('protection contre l\'injection de formule (W-M2)', () => {
  it('= + - @ tabulation retour en tête de texte : précédés d\'une apostrophe', () => {
    for (const t of ['=1+1', '+33 6', '-2', '@SOMME(A1)', '\tx', '\rx']) {
      const ligne = corps(versCsv(['t'], [[t]]))[1]!;
      assert.ok(ligne.replace(/^"/, '').startsWith(`'${t[0]}`), `${JSON.stringify(t)} → ${JSON.stringify(ligne)}`);
    }
  });
  it('un texte ordinaire et une date restent tels quels ; les en-têtes sont protégés aussi', () => {
    assert.deepEqual(corps(versCsv(['=X'], [['Gel test 1'], ['2026-11-01']])), ["'=X", 'Gel test 1', '2026-11-01']);
  });
});

describe('bornes et réponse', () => {
  it('5 000 lignes au plus', () => {
    const lignes = Array.from({ length: LIGNES_CSV_MAX + 10 }, (_, i) => [i]);
    assert.equal(LIGNES_CSV_MAX, 5000);
    assert.equal(corps(versCsv(['n'], lignes)).length, LIGNES_CSV_MAX + 1);
  });

  it('nom de fichier et en-têtes de la réponse : pièce jointe, UTF-8, pas de cache', async () => {
    assert.equal(nomFichierCsv('ventes', { de: '2026-10-16', a: '2026-11-14' }), 'mes-chiffres-ventes-2026-10-16-2026-11-14.csv');
    const r = reponseCsv('﻿a;b', 'mes-chiffres-ventes-2026-10-16-2026-11-14.csv');
    assert.equal(r.headers.get('content-type'), 'text/csv; charset=utf-8');
    assert.equal(r.headers.get('content-disposition'), 'attachment; filename="mes-chiffres-ventes-2026-10-16-2026-11-14.csv"');
    assert.equal(r.headers.get('cache-control'), 'no-store');
    const octets = new Uint8Array(await r.arrayBuffer());
    assert.deepEqual([...octets.slice(0, 3)], [0xef, 0xbb, 0xbf]);
  });
});

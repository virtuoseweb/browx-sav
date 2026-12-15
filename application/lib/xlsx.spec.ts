// Classeur .xlsx maison (lib/xlsx.ts) : signature zip, crc 32 relu entrée par entrée, feuilles attendues, cellules numériques et échappement XML.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { crc32 } from 'node:zlib';
import { classeurXlsx, echapperXml, lettreColonne } from './xlsx.ts';

interface Entree { nom: string; contenu: Buffer; crc: number }

// Relecture indépendante : parcourt le répertoire central et vérifie chaque entrée contre son en-tête local.
function lire(z: Uint8Array): Entree[] {
  const b = Buffer.from(z);
  assert.equal(b.readUInt32LE(0), 0x04034b50);
  const fin = b.length - 22;
  assert.equal(b.readUInt32LE(fin), 0x06054b50);
  const n = b.readUInt16LE(fin + 10);
  let o = b.readUInt32LE(fin + 16);
  const sortie: Entree[] = [];
  for (let i = 0; i < n; i += 1) {
    assert.equal(b.readUInt32LE(o), 0x02014b50);
    assert.equal(b.readUInt16LE(o + 10), 0, 'méthode stored');
    const crc = b.readUInt32LE(o + 16);
    const taille = b.readUInt32LE(o + 24);
    const lNom = b.readUInt16LE(o + 28);
    const local = b.readUInt32LE(o + 42);
    const nom = b.toString('utf8', o + 46, o + 46 + lNom);
    assert.equal(b.readUInt32LE(local), 0x04034b50);
    const debut = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
    sortie.push({ nom, contenu: b.subarray(debut, debut + taille), crc });
    o += 46 + lNom;
  }
  return sortie;
}

const FEUILLES = [
  { nom: 'Résumé', lignes: [['Mois', '2026-11'], ['Total', { n: 1234.5, format: 'euros' as const }], ['Taux', { n: 0.2, format: 'pourcent' as const }], ['Commandes', 12], ['Vide', null]] },
  { nom: 'Anomalies', lignes: [['a & <b>', 'x"y']] },
];

describe('xlsx maison', () => {
  const z = classeurXlsx(FEUILLES);
  const entrees = lire(z);
  const par = new Map(entrees.map((e) => [e.nom, e]));

  it('signature zip, fin de répertoire et crc 32 de chaque entrée', () => {
    assert.deepEqual([...z.subarray(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
    assert.ok(entrees.length >= 7);
    for (const e of entrees) assert.equal(e.crc, crc32(e.contenu) >>> 0, e.nom);
  });

  it('contient les feuilles attendues, dans l\'ordre, et les pièces obligatoires', () => {
    for (const n of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml']) assert.ok(par.has(n), n);
    const wb = par.get('xl/workbook.xml')!.contenu.toString('utf8');
    assert.match(wb, /<sheet name="Résumé" sheetId="1" r:id="rId1"\/><sheet name="Anomalies" sheetId="2" r:id="rId2"\/>/);
  });

  it('nombres en cellules numériques, textes en chaîne en ligne échappée', () => {
    const s1 = par.get('xl/worksheets/sheet1.xml')!.contenu.toString('utf8');
    assert.match(s1, /<c r="B2" s="1"><v>1234.5<\/v><\/c>/);
    assert.match(s1, /<c r="B3" s="2"><v>0.2<\/v><\/c>/);
    assert.match(s1, /<c r="B4"><v>12<\/v><\/c>/);
    assert.match(s1, /<c r="A1" t="inlineStr"><is><t xml:space="preserve">Mois<\/t><\/is><\/c>/);
    assert.doesNotMatch(s1, /r="B5"/);
    const s2 = par.get('xl/worksheets/sheet2.xml')!.contenu.toString('utf8');
    assert.match(s2, /a &amp; &lt;b&gt;/);
    assert.match(s2, /x&quot;y/);
  });

  it('refuse un nom de feuille illisible ou en double, échappe les caractères interdits', () => {
    assert.throws(() => classeurXlsx([{ nom: 'a/b', lignes: [] }]));
    assert.throws(() => classeurXlsx([{ nom: 'x'.repeat(32), lignes: [] }]));
    assert.throws(() => classeurXlsx([{ nom: 'A', lignes: [] }, { nom: 'a', lignes: [] }]));
    assert.equal(echapperXml('a\u0001b<'), 'ab&lt;');
    assert.equal(lettreColonne(0), 'A');
    assert.equal(lettreColonne(26), 'AA');
  });

  it('unzip -t accepte le fichier (si unzip est installé)', (t) => {
    const dossier = mkdtempSync(join(tmpdir(), 'xlsx-spec-'));
    const f = join(dossier, 'x.xlsx');
    writeFileSync(f, z);
    try { execFileSync('unzip', ['-t', f], { stdio: 'pipe' }); } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') { t.skip('unzip absent'); return; }
      throw e;
    }
  });
});

// Tri des fichiers dans le navigateur (DOCUMENTS-EQUIPE-1228) : ce qui est refusé n'entre pas, ce qui est gardé reste.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { trierFichiers } from './fichiers-choisis.ts';

const PLACE = { octets: 15_000_000, nombre: 10 };
const pdf = (nom: string, taille = 20): File => { const c = new Uint8Array(taille); c.set(Buffer.from('%PDF-1.7')); return new File([c], nom); };
const noms = (l: readonly File[]) => l.map((f) => f.name);

describe('trierFichiers', () => {
  it('garde les bons, nomme le premier refusé, ne perd rien de ce qui était choisi', async () => {
    const r = await trierFichiers([pdf('a.pdf')], [pdf('b.pdf'), new File(['MZ'], 'virus.exe'), pdf('c.pdf')], PLACE);
    assert.deepEqual([noms(r.gardes), r.refus], [['a.pdf', 'b.pdf', 'c.pdf'], { nom: 'virus.exe', code: 'fichier_type_refuse' }]);
  });
  it('4 Mo au plus en tout ; un fichier trop gros n\'est même pas lu', async () => {
    const r = await trierFichiers([pdf('a.pdf', 3_000_000)], [pdf('b.pdf', 1_000_001), pdf('c.pdf', 1_000_000)], PLACE);
    assert.deepEqual([noms(r.gardes), r.refus?.code], [['a.pdf', 'c.pdf'], 'fichiers_trop_lourds']);
    const jamaisLu = { name: 'g.pdf', size: 5_000_000, arrayBuffer: async (): Promise<ArrayBuffer> => { throw new Error('lu'); } };
    assert.equal((await trierFichiers([], [jamaisLu], PLACE)).refus?.code, 'fichiers_trop_lourds');
  });
  it('la place laissée par les documents cochés compte ; doublon ignoré ; fichier illisible dit', async () => {
    assert.equal((await trierFichiers([], [pdf('a.pdf')], { ...PLACE, nombre: 0 })).refus?.code, 'trop_de_documents');
    assert.equal((await trierFichiers([], [pdf('a.pdf')], { ...PLACE, octets: 19 })).refus?.code, 'documents_trop_lourds');
    assert.deepEqual(await trierFichiers([], [pdf('a.pdf'), pdf('a.pdf')], PLACE).then((r) => [r.gardes.length, r.refus]), [1, null]);
    const nuage = { name: 'n.pdf', size: 10, arrayBuffer: async (): Promise<ArrayBuffer> => { throw new Error('absent'); } };
    assert.equal((await trierFichiers([], [nuage], PLACE)).refus?.code, 'fichier_vide');
  });
});

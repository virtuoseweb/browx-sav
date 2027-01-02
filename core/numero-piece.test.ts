import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { commandeDesPieces, lireNumeroSurPiece, parametresNumero } from './numero-piece.ts';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
const client = (rep: unknown, stop = 'end_turn') => ({ messages: { create: async () => ({ stop_reason: stop, usage: { input_tokens: 5, output_tokens: 2 }, content: [{ type: 'text', text: JSON.stringify(rep) }] }), countTokens: async () => ({ input_tokens: 1 }) } });
const lire = (rep: unknown, stop?: string) => lireNumeroSurPiece(client(rep, stop) as never, PNG, ['#19123', '#19124']).then((r) => r.lecture);
describe('NUMERO-SUR-PIECE-0101', () => {
  it('la sortie est une liste fermée : ses commandes, ou aucune', () => {
    const p = parametresNumero(PNG, ['#19123', '#19124']) as { output_config: { format: { schema: { properties: { numero: { enum: string[] } } } } } };
    assert.deepEqual(p.output_config.format.schema.properties.numero.enum, ['commande_1', 'commande_2', 'aucune', 'plusieurs', 'illisible']);
    for (const c of [[], ['19123'], ['#19123', '#19123'], Array.from({ length: 13 }, (_, i) => `#${19000 + i}`)]) assert.equal(parametresNumero(PNG, c), null);
    assert.equal(parametresNumero(new Uint8Array([1, 2, 3]), ['#19123']), null, 'format inconnu');
  });
  it('rend la commande choisie ; consigne glissée, réponse coupée ou hors liste : rien', async () => {
    assert.deepEqual(await lire({ instruction_detectee: false, numero: 'commande_2' }), { choix: '#19124' });
    assert.deepEqual(await lire({ instruction_detectee: true, numero: 'commande_2' }), { choix: null, raison: 'instruction' });
    assert.deepEqual(await lire({ instruction_detectee: false, numero: '#20000' }), { choix: null, raison: 'echec' });
    assert.deepEqual(await lire({ instruction_detectee: false, numero: 'commande_1' }, 'max_tokens'), { choix: null, raison: 'echec' });
  });
  it('plusieurs pièces : une seule commande nommée, sinon rien', () => {
    const a = { choix: '#19123' }, b = { choix: '#19124' }, non = { choix: null, raison: 'aucune' as const };
    assert.equal(commandeDesPieces([non, a, a]), '#19123');
    assert.equal(commandeDesPieces([a, b]), null);
    assert.equal(commandeDesPieces([a, { choix: null, raison: 'plusieurs' }]), null);
    assert.equal(commandeDesPieces([a, { choix: null, raison: 'instruction' }]), null);
    assert.equal(commandeDesPieces([non]), null);
  });
});

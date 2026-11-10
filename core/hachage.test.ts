import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { exigerCleHachage, hmac } from './hachage.ts';

// Clés fictives seulement.
const CLE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

function avecCle<T>(valeur: string | undefined, f: () => T): T {
  const avant = process.env.SAV_CLE_HACHAGE;
  if (valeur === undefined) delete process.env.SAV_CLE_HACHAGE;
  else process.env.SAV_CLE_HACHAGE = valeur;
  try {
    return f();
  } finally {
    if (avant === undefined) delete process.env.SAV_CLE_HACHAGE;
    else process.env.SAV_CLE_HACHAGE = avant;
  }
}

describe('hmac (empreinte à clé)', () => {
  it('HMAC-SHA256 hexadécimal avec SAV_CLE_HACHAGE, jamais un sha256 nu ; change avec la clé', () => {
    const h = avecCle(CLE, () => hmac('Margaux'));
    assert.equal(h, createHmac('sha256', CLE).update('Margaux', 'utf8').digest('hex'));
    assert.notEqual(h, createHash('sha256').update('Margaux', 'utf8').digest('hex'));
    assert.notEqual(avecCle(`${CLE}-autre`, () => hmac('Margaux')), h);
    assert.match(h, /^[0-9a-f]{64}$/);
  });

  it('clé absente, trop courte ou au modèle : erreur claire qui ne cite jamais la valeur', () => {
    for (const valeur of [undefined, '', '   ', 'courte-de-31-caracteres-xxxxxxx', 'REMPLACER_cle_de_hachage_de_32_caracteres_au_moins']) {
      assert.throws(() => avecCle(valeur, exigerCleHachage), /^Error: SAV_CLE_HACHAGE absente/);
      assert.throws(() => avecCle(valeur, () => hmac('x')), (e: Error) => {
        assert.match(e.message, /^SAV_CLE_HACHAGE absente/);
        if (valeur?.trim()) assert.ok(!e.message.includes(valeur.trim()));
        return true;
      });
    }
  });

  it('la clé est lue à l\'appel, pas à l\'import : importer le module sans clé ne lève pas', async () => {
    await avecCle(undefined, () => import(`./hachage.ts?sans-cle=${Date.now()}`));
  });
});

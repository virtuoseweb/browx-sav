// Témoins de lecture (2026-12-16) : chaque famille ou signal vrai dans lire() a au moins un mot témoin, sur tout le jeu des scénarios de routage et des
// phrases étrangères ; les mots rendus sont ceux qui ont déclenché la règle.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lire, temoinsDeLecture } from './lexiques.ts';

const scenarios = JSON.parse(readFileSync(new URL('../../fixtures/routage/scenarios.json', import.meta.url), 'utf8')) as { id: string; message: string }[];
const ETRANGERS = [
  'Order not delivered', 'I never received my parcel', 'The product arrived broken', 'I want to cancel my order', 'I have an allergic reaction',
  'No he recibido mi pedido', 'Il pacco non è mai arrivato', 'Ich habe mein Paket nicht erhalten', 'There was a delivery notice but nothing',
];
const FAMILLES = ['autoErreur', 'envoiErrone', 'defaut', 'sante', 'nonReception', 'livre', 'annulMod'] as const;

const mots = (t: string, cle: string): string[] => {
  const r = temoinsDeLecture(t);
  return (r.temoins[cle as keyof typeof r.temoins] ?? []).map((p) => r.jetons.slice(p.debut, p.fin + 1).join(' '));
};

describe('témoins de lecture', () => {
  it('une famille ou un signal lu a toujours au moins un mot témoin', () => {
    const textes = [...scenarios.map((s) => s.message).filter((m) => typeof m === 'string'), ...ETRANGERS];
    assert.ok(textes.length > 300);
    const manques: string[] = [];
    for (const t of textes) {
      const L = lire(t);
      const r = temoinsDeLecture(t);
      for (const f of FAMILLES) if (L.familles[f] && (r.temoins[f] ?? []).length === 0) manques.push(`${f} : ${t.slice(0, 60)}`);
      for (const s of L.signaux) if ((r.temoins[s] ?? []).length === 0) manques.push(`${s} : ${t.slice(0, 60)}`);
    }
    assert.deepEqual(manques, []);
  });

  it('rend les mots exacts, avec leur langue', () => {
    assert.deepEqual(mots('Order not delivered', 'nonReception'), ['not', 'delivered']);
    assert.deepEqual(mots('Order not delivered', 'livre'), ['delivered']);
    assert.equal(temoinsDeLecture('Order not delivered').temoins.livre![0]!.langue, 'en');
    assert.deepEqual(mots('Bonjour, avis de passage reçu hier', 'verifications_deja_faites'), ['avis de pasage']);
    assert.deepEqual(mots('Bonjour, mon colis est bien arrivé', 'nonReception'), []);
  });

  it('une négation qui annule le marqueur n’est pas un témoin', () => {
    assert.equal(lire('le produit n’est pas cassé').familles.defaut, false);
    assert.deepEqual(mots('le produit n’est pas cassé', 'defaut'), []);
  });
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { SIGNATURE_EQUIPE } from './libelles.ts';
import { CORPS_RETOUCHE_MAX, creerPostRetouche } from './route-retouche.ts';
import type { DependancesRetouche } from './route-retouche.ts';

const AUTEUR = 'equipe@example.test';
const ENTETES = { origin: 'https://sav.example.test', host: 'sav.example.test', 'content-type': 'application/json' };
const demande = (corps: unknown, entetes: Record<string, string> = ENTETES) => new Request('https://sav.example.test/api/retouche', { method: 'POST', headers: entetes, body: JSON.stringify(corps) });

function monter(texte: string, plus: Partial<DependancesRetouche> = {}) {
  const recus: any[] = [];
  const client = { messages: { create: async (p: any) => { recus.push(p); return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ texte }) }], usage: { input_tokens: 1, output_tokens: 1 } }; } } } as any;
  const post = creerPostRetouche({
    session: async () => AUTEUR, autorise: (a) => a === AUTEUR, client: () => client, fiches: async () => [], messageCliente: async () => null, noterCout: async () => true, ...plus,
  });
  return { post, recus };
}

describe('route POST /api/retouche (REECRITURE-SANS-BLOCAGE-1222)', () => {
  it('gardes : sans session 401, autre origine 403, corps trop long 413, genre inconnu 400 ; aucun appel', async () => {
    const { post, recus } = monter('x');
    const sans = monter('x', { session: async () => '' });
    const bon = { genre: 'consigne', texte: '', consigne: 'x' };
    assert.equal((await sans.post(demande(bon))).status, 401);
    assert.equal((await post(demande(bon, { ...ENTETES, origin: 'https://pirate.example.test' }))).status, 403);
    assert.equal((await post(demande({ ...bon, texte: 'x'.repeat(CORPS_RETOUCHE_MAX) }))).status, 413);
    assert.equal((await post(demande({ ...bon, genre: 'autre' }))).status, 400);
    assert.equal(recus.length + sans.recus.length, 0);
  });

  it('la réponse préparée est réécrite, signature gardée, message de la cliente lu ; un chiffre sans source est montré, pas refusé', async () => {
    const { post, recus } = monter('Bonjour Inès,\nOui pour continuer. Comptez 3 produits.', { messageCliente: async () => 'Je suis ambassadrice, on continue ?' });
    const r = await (await post(demande({ genre: 'consigne', texte: `Bonjour Inès,\nVotre demande est transmise.\n\n${SIGNATURE_EQUIPE}`, consigne: 'oui on continue', dossierId: 703, fil: 'x' }))).json();
    assert.equal(r.statut, 'ok');
    assert.equal(r.texte, `Bonjour Inès,\nOui pour continuer. Comptez 3 produits.\n\n${SIGNATURE_EQUIPE}`);
    assert.match(r.message, /À vérifier : 3\./);
    const contenu = recus[0].messages[0].content as string;
    assert.match(contenu, /<message_cliente>\nJe suis ambassadrice/);
    assert.ok(!contenu.includes(SIGNATURE_EQUIPE));
  });

  it('message de la cliente ou fiches trop lents ou en échec : la réécriture part quand même', async () => {
    const { post } = monter('Bonjour,\nOui.', { messageCliente: () => new Promise(() => {}), fiches: async () => { throw new Error('base'); }, attenteMessageMs: 10 });
    assert.equal((await (await post(demande({ genre: 'consigne', texte: '', consigne: 'oui', dossierId: 1, fil: 'x' }))).json()).statut, 'ok');
  });

  it('route.ts ne fait que brancher les dépendances réelles', () => {
    const src = readFileSync(new URL('../app/api/retouche/route.ts', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
    assert.match(src, /session: async \(\) => \(await auth\(\)\)\?\.user\?\.email \?\? ''/);
    assert.match(src, /autorise: \(a\) => roleDe\(a, autorisee\(a\), process\.env\.ADRESSES_ADMIN\) !== null/);
    assert.deepEqual([...src.matchAll(/^export (?:async function|const) (\w+)/gm)].map((m) => m[1]), ['maxDuration', 'POST']);
  });
});

// Lot K4 (H12 d) : la réponse tirée de la base ne change aucune sortie du routeur. Référence : fixtures/routage/sorties-reference.json (178
// scénarios, 7 intentions sans flux, 6 entrées « remboursement »), comme core/route-parite-moteur.test.ts. Pour chaque cas : le routeur rend la
// référence, puis admissibleBase et traiterParLaBase (dépôt et client doublés) lisent la sortie sans la modifier.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { admissibleBase, compteurBase, traiterParLaBase } from './connaissance-reponse.ts';
import type { DepotBase } from './connaissance-reponse.ts';
import { router } from './route.ts';
import type { Entree, Sortie } from './route.ts';

interface Cas { id?: string; nom?: string; entree: Entree; sortie: Sortie }
const reference: { scenarios: Cas[]; directes: Cas[]; remboursement: Cas[] } = JSON.parse(readFileSync(new URL('../fixtures/routage/sorties-reference.json', import.meta.url), 'utf8'));
// Décision de Simon du 2026-11-22 : r028 régénéré dans le fichier de référence (veto_t9 scindé, origine vocabulaire fermé : motif veto_t9_vocabulaire).
const tous = [...reference.scenarios.map((c) => ({ ...c, nom: c.id! })), ...reference.directes, ...reference.remboursement];
const json = (s: Sortie): unknown => JSON.parse(JSON.stringify(s));
const texteDe = (e: Entree): string => e.messages.map((m) => m.texte).join('\n\n');

const depot: DepotBase = {
  titres: async () => [], candidates: async () => [], noterQuestion: async () => 1, ecrire: async () => 1, enregistrerAppel: async () => true,
};
const client = { messages: { async create() {
  return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ couverte: false, phrases: [], question_reformulee: '', citations: ['x'], confiance: 'basse' }) }], usage: { input_tokens: 1, output_tokens: 1 } };
} } };

describe('base de connaissance : sorties du routeur inchangées', () => {
  it(`les ${tous.length} sorties de référence (285 scénarios) restent égales, lues par admissibleBase et traiterParLaBase sans être modifiées`, async () => {
    assert.equal(reference.scenarios.length, 303); // SUITE-AUTRE-OMBRE-1203 : r300 à r310 ajoutés sans régénération ; PIECE-JOINTE-OMBRE-1203 : r293 à r299 ajoutés ; REPRISE-APRES-DEMANDE-1203 : r287 à r292 ajoutés ; SUIVI-SANS-LIEN-1202 : r262 à r286 ajoutés, six sorties mises à jour
    for (const c of tous) {
      const s = router(c.entree);
      assert.deepStrictEqual(json(s), c.sortie, c.nom);
      const avant = JSON.stringify(s);
      for (const chemin of ['ombre', 'passage', 'application'] as const) {
        const admissibilite = {
          chemin, codeMessage: s.codeMessage ?? null, motif: s.motif, urgente: s.urgente, etape: s.diagnostic.etape ?? null,
          reprise: s.diagnostic.reprise !== undefined, texte: texteDe(c.entree), premierMessage: true,
        };
        admissibleBase(admissibilite);
        await traiterParLaBase(depot, client, { chemin, jeu: 'confirme', admissibilite, message: { objet: '', texte: texteDe(c.entree) }, noms: [] }, compteurBase(1000, 0, 1000), () => {});
      }
      assert.equal(JSON.stringify(s), avant, `${c.nom} : sortie modifiée`);
    }
  });
});

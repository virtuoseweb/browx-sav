// Tests de scripts/valider-flux.ts : logique pure, faux classifieurs injectés, aucun réseau ni lecture d'environnement.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import type { ResultatClassifieur } from '../core/classifieurs.ts';
import {
  classifieursAnnotes,
  classifieursReels,
  codeSortie,
  lireArguments,
  valider,
  versClassifieur,
} from './valider-flux.ts';
import type { Annotation, Classifieurs, Rapport, Scenario } from './valider-flux.ts';

const scenarios: Scenario[] = JSON.parse(readFileSync(new URL('../fixtures/routage/scenarios.json', import.meta.url), 'utf8'));
const annotations: Annotation[] = JSON.parse(readFileSync(new URL('../fixtures/routage/classifications.json', import.meta.url), 'utf8'));
const OPTIONS = { tous: false, maxUsd: 5, aBlanc: true };
const flux = scenarios.filter((s) => s.route_attendue.startsWith('flux_'));
const total = (r: Rapport, cle: 'scenarios' | 'concordants' | 'divergents' | 'erreurs' | 'nonJoues'): number =>
  Object.values(r.parFlux).reduce((n, c) => n + c[cle], 0);

const USAGE = { inputTokens: 1000, outputTokens: 500, cacheCreationTokens: 0, cacheReadTokens: 0 };
// Faux classifieurs : rendent l'annotation du scénario, avec un usage et une modification facultative de A.
function faux(modifierA?: (id: string, brut: Record<string, unknown>) => Record<string, unknown>, usage = USAGE): Classifieurs & { appels: string[] } {
  const parId = new Map(annotations.map((a) => [a.id, a]));
  const appels: string[] = [];
  const rendre = (nom: 'A' | 'B', id: string): Promise<ResultatClassifieur> => {
    appels.push(`${nom}:${id}`);
    const brut = parId.get(id)![nom];
    return Promise.resolve({
      ok: true,
      modele: nom === 'A' ? 'claude-haiku-5-5' : 'claude-sonnet-5-5',
      sortie: versClassifieur(id, nom === 'A' && modifierA ? modifierA(id, brut) : brut),
      usage,
    });
  };
  return { appels, A: (_e, id) => rendre('A', id), B: (_e, id) => rendre('B', id) };
}

describe('valider-flux : à blanc', () => {
  it('les scénarios flux_* des fixtures concordent à 100 % avec les classifications annotées', async () => {
    const r = await valider(scenarios, annotations, classifieursAnnotes(annotations), OPTIONS);
    assert.equal(total(r, 'scenarios'), 70); // r300 et suivants : SUITE-AUTRE-OMBRE-1203 (levées en ombre vers un flux) ; r295 : PIECE-JOINTE-OMBRE-1203 (image jointe, flux 3 inchangé) ; r287 : REPRISE-APRES-DEMANDE-1203 (réponse à T9 sous la suite, T4) ; SUIVI-SANS-LIEN-1202 : r277, r278, r279 (la ligne C garde la priorité sur T187) ; r251 : décision 48 (Mondial Relay, T7 du suivi lu) ; r256 : ARTICLE-MANQUANT-SANS-NUMERO-1202 (T4 avec n° écrit, jamais T183) ; r245, r246, r249 : COLIS-BLOQUE-RUPTURE-1202 ; r217 : NUMERO-ABSENT-QUESTION-1201 (T4 après T9 du n°)
    assert.equal(total(r, 'concordants'), 70);
    assert.equal(r.divergences.length, 0);
    assert.equal(r.erreurs.length, 0);
    assert.equal(codeSortie(r), 0);
    assert.deepEqual(Object.keys(r.parFlux).sort(), ['flux_1_A2', 'flux_1_C', 'flux_2', 'flux_3', 'flux_4']);
  });

  it('--tous : aucune divergence (r028 atteint T6 depuis le 2026-12-01), sans faux positif de flux', async () => {
    const r = await valider(scenarios, annotations, classifieursAnnotes(annotations), { ...OPTIONS, tous: true });
    assert.equal(total(r, 'scenarios'), 310); // r300 à r310 : SUITE-AUTRE-OMBRE-1203 ; r293 à r299 : PIECE-JOINTE-OMBRE-1203 ; r287 à r292 : REPRISE-APRES-DEMANDE-1203 ; r262 à r286 : SUIVI-SANS-LIEN-1202 ; r258 à r261 : DECISION-49 ; r255 à r257 : ARTICLE-MANQUANT-SANS-NUMERO-1202 ; r245 à r254 : COLIS-BLOQUE-RUPTURE-1202 ; r241 à r244 : MODELES-MANQUANTS-1202 ; r232 à r240 : SUIVI-COLIS-1202 ; r224 à r231 : PRO-PARTENARIAT-1202 ; r223 : LIVRAISON-MONTANT-1201 ; r211 à r222 : NUMERO-ABSENT-QUESTION-1201 ; r207 à r210 : FACTURE-1201 ; r199 à r203 : SANTE-1201 ; r204 à r206 : REMB-AUTO-1201, FUSION-PASSAGES-1201
    assert.deepEqual(r.divergences.map((d) => d.id), []);
    assert.deepEqual(r.fauxPositifs, []);
  });
});

describe('valider-flux : divergence simulée', () => {
  it('une intention changée par A est rapportée avec le bon identifiant et seulement des codes', async () => {
    const cible = flux.find((s) => s.route_attendue === 'flux_2')!;
    const cl = faux((id, brut) => (id === cible.id ? { ...brut, intention: 'sans_demande', passages: ['TEXTE-SECRET-DU-MESSAGE'] } : brut));
    const r = await valider(scenarios, annotations, cl, { ...OPTIONS, aBlanc: false });
    assert.equal(r.divergences.length, 1);
    const d = r.divergences[0]!;
    assert.equal(d.id, cible.id);
    assert.equal(d.attendue, 'flux_2');
    assert.notEqual(d.obtenue, 'flux_2');
    assert.ok(d.champs.some((c) => c.classifieur === 'A' && c.champ === 'intention' && c.obtenu === 'sans_demande'));
    assert.equal(r.parFlux.flux_2!.divergents, 1);
    assert.equal(codeSortie(r), 1);
    // Jamais le texte d'un message : ni dans le rapport JSON, ni dans la sortie console.
    const lignes: string[] = [];
    (await import('./valider-flux.ts')).afficher(r, (l) => lignes.push(l));
    const sortie = JSON.stringify(r) + lignes.join('\n');
    assert.ok(!sortie.includes('TEXTE-SECRET-DU-MESSAGE'));
    for (const s of flux) assert.ok(!sortie.includes(s.message.slice(0, 40)), `${s.id} : texte de message en sortie`);
  });

  it('les classifieurs reçoivent l\'objet et le texte du scénario, B seul reçoit la catégorie', async () => {
    const vus: { nom: string; e: Record<string, unknown> }[] = [];
    const base = faux();
    const cl: Classifieurs = {
      A: (e, id) => { vus.push({ nom: 'A', e }); return base.A(e, id); },
      B: (e, id) => { vus.push({ nom: 'B', e }); return base.B(e, id); },
    };
    await valider(scenarios, annotations, cl, { ...OPTIONS, aBlanc: false });
    assert.equal(vus.length, 2 * flux.length);
    assert.ok(vus.filter((v) => v.nom === 'A').every((v) => !('categorie' in v.e)));
    assert.ok(vus.filter((v) => v.nom === 'B').every((v) => 'categorie' in v.e));
  });
});

describe('valider-flux : plafond, erreurs, code de sortie', () => {
  it('arrêt propre au plafond : les scénarios restants sont non joués, code 1', async () => {
    // Haiku 1000 entrée + 500 sortie = 0,00035 USD ; Sonnet = 0,007 USD : plafond 0,01 atteint après 2 scénarios.
    const cl = faux();
    const r = await valider(scenarios, annotations, cl, { ...OPTIONS, aBlanc: false, maxUsd: 0.01, concurrence: 1 });
    assert.equal(r.arret, 'plafond');
    assert.equal(total(r, 'nonJoues'), 70 - cl.appels.length / 2);
    assert.ok(cl.appels.length / 2 < 70);
    assert.ok(r.coutUsd > 0.01 && r.coutUsd < 0.03, `coût ${r.coutUsd}`);
    assert.equal(total(r, 'scenarios'), 70);
    assert.equal(codeSortie(r), 1);
  });

  it('une erreur d\'API sur un scénario est comptée erreur sans arrêter les autres', async () => {
    const cible = flux[3]!;
    const base = faux();
    const cl: Classifieurs = {
      A: (e, id) =>
        id === cible.id
          ? Promise.resolve({ ok: false, modele: 'claude-haiku-5-5', usage: USAGE, erreur: { motif: 'api', detail: 'x', transitoire: true, fatale: false } })
          : base.A(e, id),
      B: base.B,
    };
    const r = await valider(scenarios, annotations, cl, { ...OPTIONS, aBlanc: false });
    assert.equal(total(r, 'erreurs'), 1);
    assert.equal(total(r, 'concordants'), 69);
    assert.deepEqual(r.erreurs, [{ id: cible.id, classifieur: 'A', motif: 'api' }]);
    assert.equal(r.arret, null);
    assert.equal(codeSortie(r), 1);
  });

  it('une erreur fatale (clé, droit) arrête le lot : code 2', async () => {
    const cl: Classifieurs = {
      A: () => Promise.resolve({ ok: false, modele: 'claude-haiku-5-5', usage: USAGE, erreur: { motif: 'api', detail: 'x', transitoire: false, fatale: true } }),
      B: faux().B,
    };
    const r = await valider(scenarios, annotations, cl, { ...OPTIONS, aBlanc: false, concurrence: 1 });
    assert.equal(r.arret, 'fatale');
    assert.equal(codeSortie(r), 2);
  });

  it('concurrence : jamais plus de 4 appels simultanés', async () => {
    let actifs = 0;
    let max = 0;
    const base = faux();
    const cl: Classifieurs = {
      A: async (e, id) => { actifs++; max = Math.max(max, actifs); await new Promise((r) => setTimeout(r, 2)); actifs--; return base.A(e, id); },
      B: base.B,
    };
    await valider(scenarios, annotations, cl, { ...OPTIONS, aBlanc: false, concurrence: 99 });
    assert.ok(max >= 2 && max <= 4, `max ${max}`);
  });

  it('arguments : défauts, options, refus de l\'inconnu', () => {
    assert.deepEqual(lireArguments([]), { tous: false, maxUsd: 5, sortie: null, aBlanc: false, modeleB: 'claude-haiku-5-5' });
    assert.deepEqual(lireArguments(['--tous', '--a-blanc', '--max-usd', '2.5', '--sortie', 'x.json', '--modele-b', 'claude-sonnet-5-5']), { tous: true, maxUsd: 2.5, sortie: 'x.json', aBlanc: true, modeleB: 'claude-sonnet-5-5' });
    assert.equal(typeof lireArguments(['--max-usd', 'abc']), 'string');
    assert.equal(typeof lireArguments(['--nimporte']), 'string');
    assert.equal(typeof lireArguments(['--modele-b', 'modele-inconnu']), 'string');
  });

  it('--modele-b : le modèle demandé est celui passé au client pour B (A garde le sien), et figure dans le rapport', async () => {
    const vus: { modele: string; categorie: boolean }[] = [];
    const reponse = (id: string, nom: 'A' | 'B') => {
      const b = annotations.find((a) => a.id === id)![nom];
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ ...b, raison_sociale: null }) }], usage: { input_tokens: 10, output_tokens: 5 } };
    };
    let courant = '';
    const client = {
      messages: {
        create: (params: { model: string; messages: { content: string }[] }) => {
          const categorie = String(params.messages[0]!.content).includes('<categorie_formulaire>');
          vus.push({ modele: params.model, categorie });
          return Promise.resolve(reponse(courant, categorie ? 'B' : 'A'));
        },
      },
    };
    const sc = flux[0]!;
    assert.notEqual(sc.categorie_formulaire, null);
    const un = [sc];
    for (const [demande, attendu] of [['claude-haiku-5-5', 'claude-haiku-5-5'], ['claude-sonnet-5-5', 'claude-sonnet-5-5']] as const) {
      vus.length = 0;
      courant = sc.id;
      const cl = classifieursReels(client, demande);
      const r = await valider(un, annotations, cl, { ...OPTIONS, aBlanc: false, concurrence: 1 });
      assert.equal(vus.length, 2, 'un appel par classifieur');
      // A : jamais de catégorie, modèle du service (Haiku) ; B : modèle demandé.
      assert.equal(vus.find((v) => !v.categorie)!.modele, 'claude-haiku-5-5');
      assert.equal(vus.find((v) => v.categorie)!.modele, attendu);
      assert.equal(r.modeles.B, attendu);
      assert.equal(r.modeles.A, 'claude-haiku-5-5');
      assert.ok(r.jetons[attendu]!.appels >= 1);
    }
  });
});

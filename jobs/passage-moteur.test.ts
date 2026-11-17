// Lot 3, tranche 2 : moteur de conversation branché dans executerPassage (chemin réel : préparation, routage final, reprise, deciderMoteur, decider).
// Doublures : Gmail, Shopify, Futurlog, classifieurs et client de Claude (aucun appel réseau). Preuves : sans ParametresPassage.moteur, mêmes
// décisions et aucun appel ; avec, un appel compté et une décision d'étape moteur_* jamais planifiable ; au plafond, la sortie d'aujourd'hui ;
// main ne passe jamais le moteur (test de source).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import type { ResultatClassifieur, ResultatStructure } from '../core/classifieurs.ts';
import { budgetMoteurNeuf, choisirModele, PLAFOND_APPELS_MOTEUR } from '../core/moteur.ts';
import type { BudgetMoteur, ChoixMoteur } from '../core/moteur.ts';
import type { SortieClassifieur } from '../core/route/types.ts';
import { fusionnerObservation, resumerEnvoisDuFil, resumerTicketsF1 } from '../store/db.ts';
import type { DecisionEntree } from '../store/db.ts';
import type { PaireObservation } from './entree.ts';
import { executerPassage } from './passage.ts';
import type { Sources, Stockage } from './passage.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins'; // lue à l'appel de hacherDemandeur
const BOITE = 'sav@browx.example';
const MAINTENANT = new Date('2026-11-10T10:00:00Z');
const BOUTIQUE = 'Bonjour, avez-vous un magasin où je peux venir acheter vos produits directement, sans passer par internet ?';
const usage = { inputTokens: 100, outputTokens: 20, cacheCreationTokens: 0, cacheReadTokens: 0 };

const msg = (id: string, texte: string): MessageGmail => ({
  id, labelIds: [], date: Date.parse('2026-11-10T07:00:00Z'), entetes: { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' },
  de: { nom: 'Cliente Test', adresse: 'cliente@exemple.test' }, repondreA: null, a: [], objet: 'Question', texte, piecesJointes: false,
});
const classe = (passage: string): SortieClassifieur => ({
  intention: 'autre_sav', sousType: null, numero: null, langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false,
  signaux: [], articlesCites: [], passages: [passage], raisonSociale: null,
});

function monter(texte = BOUTIQUE) {
  const fils: Record<string, FilGmail> = { f: { id: 'f', messages: [msg('f1', texte)] } };
  const enregistres: DecisionEntree[] = [];
  const classif: ResultatClassifieur = { ok: true, modele: 'faux', sortie: classe(texte.slice(0, 40)), usage };
  const sources: Sources = {
    listerFils: async () => Object.keys(fils).map((id) => ({ id, historyId: null })),
    lireFil: async (id) => fils[id]!,
    lireExpeditions: async () => [],
    commandeParNom: async () => null,
    commandesDuClient: async () => [],
    classifierA: async () => classif,
    classifierB: async () => classif,
  };
  const stockage: Stockage = {
    etatDuFil: async () => null,
    ecrireEtat: async () => {},
    compterEchec: async () => 1,
    numerosDuDemandeur: async () => [],
    autreCasSurCommande: async () => false,
    envoisDuFil: async () => resumerEnvoisDuFil([]),
    envoisRecents: async () => [],
    ticketF1: async () => resumerTicketsF1([]),
    observer: async (vues, instant) => new Map<string, PaireObservation>(vues.map((v) => [v.commande, { ancienne: null, nouvelle: fusionnerObservation(null, v, instant) }])),
    enregistrer: async (d) => { enregistres.push(d); return enregistres.length; },
  };
  return { sources, stockage, enregistres };
}

// Client de Claude doublé : rend `brut` (JSON) ; capture chaque appel.
function client(brut: unknown) {
  const appels: unknown[] = [];
  return {
    appels,
    messages: {
      async create(params: unknown) {
        appels.push(params);
        return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(brut) }], usage: { input_tokens: 10, output_tokens: 5 } };
      },
    },
  };
}

const CHOIX = { modele: 'T21', citations: ['avez-vous un magasin'], confiance: 'haute' };

async function lancer(o: { moteur?: boolean; budget?: BudgetMoteur; brut?: unknown; sansChoisir?: boolean } = {}) {
  const m = monter();
  const c = client(o.brut ?? CHOIX);
  if (o.sansChoisir !== true) m.sources.choisirModele = (message, liste) => choisirModele(c, message, liste, { maxAttempts: 1, sleep: async () => {} });
  const lignes: ResultatStructure<ChoixMoteur>[] = [];
  const budget = o.budget ?? budgetMoteurNeuf();
  const bilan = await executerPassage(m.sources, m.stockage, {
    boite: BOITE, maintenant: MAINTENANT, curseur: '2026-11-09T15:00:00.000Z', passageId: 7, passage: '11h', versionRouteur: 'routeur-test', journal: () => {},
    ...(o.moteur === true ? { moteur: { valides: new Set<string>(), ombre: true, budget, ecrireAppel: async (r: ResultatStructure<ChoixMoteur>) => { lignes.push(r); } } } : {}),
  });
  const d = m.enregistres[0]!;
  return { bilan, d, appels: c.appels, lignes, budget };
}

describe('passage : moteur de conversation', () => {
  it('sans ParametresPassage.moteur : exception « sans flux » d\'aujourd\'hui, aucun appel, aucune reprise (même avec choisirModele câblé)', async () => {
    const r = await lancer();
    assert.equal(r.appels.length, 0);
    assert.equal(r.d.sortie.motif, 'intention_autre_sav_sans_flux');
    assert.equal(r.d.sortie.route, 'exception');
    assert.equal('reprise' in r.d.sortie.diagnostic, false);
    assert.equal(r.bilan.comptes.appels_moteur, undefined);
  });
  it('moteur passé, sans choisirModele dans les sources : sortie d\'aujourd\'hui, aucun appel', async () => {
    const r = await lancer({ moteur: true, sansChoisir: true });
    assert.equal(r.d.sortie.motif, 'intention_autre_sav_sans_flux');
    assert.equal('reprise' in r.d.sortie.diagnostic, false);
  });
  it('moteur passé : un appel compté, une ligne d\'appel, choix T21 en étape moteur_choix, route du jour « exception » (non validé)', async () => {
    const r = await lancer({ moteur: true });
    assert.equal(r.appels.length, 1);
    assert.equal(r.lignes.length, 1);
    assert.equal(r.bilan.comptes.appels_moteur, 1);
    assert.equal(r.budget.appels, 1);
    assert.deepEqual([r.d.sortie.codeMessage, r.d.sortie.diagnostic.etape, r.d.sortie.routeAujourdhui, r.d.sortie.envoiAuPlusTot], ['T21', 'moteur_choix', 'exception', null]);
  });
  it('moteur passé, l\'IA rend la main : exception d\'origine, étape moteur_passe', async () => {
    const r = await lancer({ moteur: true, brut: { ...CHOIX, modele: 'passer_equipe' } });
    assert.equal(r.appels.length, 1);
    assert.deepEqual([r.d.sortie.route, r.d.sortie.motif, r.d.sortie.diagnostic.etape], ['exception', 'intention_autre_sav_sans_flux', 'moteur_passe']);
  });
  it('G16 : plafond par exécution ou plafond mensuel atteint, ou arrêt : sortie d\'aujourd\'hui sans reprise, aucun appel', async () => {
    const budgets = [{ ...budgetMoteurNeuf(), appels: PLAFOND_APPELS_MOTEUR }, budgetMoteurNeuf(true), { ...budgetMoteurNeuf(), arrete: true }];
    for (const budget of budgets) {
      const r = await lancer({ moteur: true, budget });
      assert.equal(r.appels.length, 0, JSON.stringify(budget));
      assert.equal(r.d.sortie.motif, 'intention_autre_sav_sans_flux');
      assert.equal('reprise' in r.d.sortie.diagnostic, false);
      assert.equal(r.bilan.comptes.moteur_plafond_routage, 1, 'jamais silencieux');
    }
  });
  it('main ne passe jamais le moteur à executerPassage (seule l\'ombre le passe)', () => {
    const source = readFileSync(new URL('./passage.ts', import.meta.url), 'utf8');
    const corpsMain = source.slice(source.indexOf('async function main('));
    assert.ok(corpsMain.includes('executerPassage('), 'main appelle executerPassage');
    assert.equal(/\bmoteur\s*:/.test(corpsMain), false);
    assert.equal(/budgetMoteurNeuf|moteurOuvert|codesValides/.test(source), false);
  });
});

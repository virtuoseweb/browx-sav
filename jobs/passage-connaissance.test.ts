// Lot K4 (H12 d) : point d'appel `connaissance` d'executerPassage (réponse tirée de la base, en ombre). Chemin réel : préparation, routage final,
// reprise, deciderMoteur, puis le point d'appel, puis decider. Doublures : Gmail, Shopify, Futurlog, classifieurs, client de Claude. Preuves : la
// décision est la même avec et sans point d'appel, même s'il modifie ou lève ; il reçoit la sortie finale (après le moteur) ; main ne le passe jamais.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import type { ResultatClassifieur } from '../core/classifieurs.ts';
import { budgetMoteurNeuf, choisirModele } from '../core/moteur.ts';
import type { Sortie, SortieClassifieur } from '../core/route/types.ts';
import { fusionnerObservation, resumerEnvoisDuFil, resumerTicketsF1 } from '../store/db.ts';
import type { DecisionEntree } from '../store/db.ts';
import type { PaireObservation } from './entree.ts';
import { executerPassage } from './passage.ts';
import type { ParametresPassage, Sources, Stockage } from './passage.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const BOITE = 'sav@browx.example';
const MAINTENANT = new Date('2026-11-10T10:00:00Z');
const BOUTIQUE = 'Bonjour, avez-vous un magasin où je peux venir acheter vos produits directement, sans passer par internet ?\n\nCamille';
const usage = { inputTokens: 100, outputTokens: 20, cacheCreationTokens: 0, cacheReadTokens: 0 };

const msg = (id: string, texte: string): MessageGmail => ({
  id, labelIds: [], date: Date.parse('2026-11-10T07:00:00Z'), entetes: { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' },
  de: { nom: 'Cliente Test', adresse: 'cliente@exemple.test' }, repondreA: null, a: [], objet: 'Question', texte, piecesJointes: false,
});
const classe: SortieClassifieur = {
  intention: 'autre_sav', sousType: null, numero: null, langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false,
  signaux: [], articlesCites: [], passages: ['avez-vous un magasin'], raisonSociale: null,
};

type Recu = Parameters<NonNullable<ParametresPassage['connaissance']>>[0];

async function lancer(connaissance?: ParametresPassage['connaissance']) {
  const fils: Record<string, FilGmail> = { f: { id: 'f', messages: [msg('f1', BOUTIQUE)] } };
  const enregistres: DecisionEntree[] = [];
  const classif: ResultatClassifieur = { ok: true, modele: 'faux', sortie: classe, usage };
  const sources: Sources = {
    listerFils: async () => Object.keys(fils).map((id) => ({ id, historyId: null })),
    lireFil: async (id) => fils[id]!,
    lireExpeditions: async () => [],
    commandeParNom: async () => null,
    commandesDuClient: async () => [],
    classifierA: async () => classif,
    classifierB: async () => classif,
  };
  // Moteur ouvert, l'IA rend la main : étape moteur_passe (la reprise reste à l'équipe).
  sources.choisirModele = (message, liste) => choisirModele({ messages: { async create() {
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ modele: 'passer_equipe', citations: ['avez-vous un magasin'], confiance: 'haute' }) }], usage: { input_tokens: 1, output_tokens: 1 } };
  } } }, message, liste, { maxAttempts: 1, sleep: async () => {} });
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
  const bilan = await executerPassage(sources, stockage, {
    boite: BOITE, maintenant: MAINTENANT, curseur: '2026-11-09T15:00:00.000Z', passageId: 7, passage: '11h', versionRouteur: 'routeur-test', journal: () => {},
    moteur: { valides: new Set<string>(), ombre: true, budget: budgetMoteurNeuf() },
    ...(connaissance ? { connaissance } : {}),
  });
  return { bilan, d: enregistres[0]! };
}

const vue = (s: Sortie) => JSON.stringify(s);

describe('passage : point d\'appel de la base de connaissance', () => {
  it('reçoit la sortie finale (après le moteur), le fil, le message et les noms ; la décision est identique sans point d\'appel', async () => {
    const recus: Recu[] = [];
    const sans = await lancer();
    const avec = await lancer(async (c) => { recus.push(c); });
    assert.equal(recus.length, 1);
    const c = recus[0]!;
    assert.deepEqual([c.filId, c.sortie.motif, c.sortie.diagnostic.etape, c.sortie.diagnostic.reprise !== undefined], ['f', 'intention_autre_sav_sans_flux', 'moteur_passe', true]);
    assert.match(c.message.texte, /avez-vous un magasin/);
    assert.ok(c.noms.includes('Cliente Test'), 'nom affiché de l\'expéditrice');
    assert.equal(vue(avec.d.sortie), vue(sans.d.sortie));
  });

  it('un point d\'appel qui modifie sa sortie ne change pas la décision (copie) ; un point d\'appel qui lève est compté, la décision reste', async () => {
    const sans = await lancer();
    const modifie = await lancer(async (c) => {
      const s = c.sortie as Sortie;
      s.route = 'modele_brow_x';
      s.codeMessage = 'T15';
      s.diagnostic.etape = 'moteur_choix';
    });
    assert.equal(vue(modifie.d.sortie), vue(sans.d.sortie));
    const leve = await lancer(async () => { throw new Error('panne'); });
    assert.equal(vue(leve.d.sortie), vue(sans.d.sortie));
    assert.equal(leve.bilan.comptes.base_en_echec, 1);
    assert.equal(sans.bilan.comptes.base_en_echec, undefined);
  });

  it('SANTE-1201 : `signaler` (fiche santé de prudence `reaction`) rend la décision urgente, route du jour l\'exception, sans changer route, code ni étape ; `true` ne change rien', async () => {
    const sans = await lancer();
    assert.equal(sans.d.sortie.urgente, false);
    const vrai = await lancer(async () => true);
    assert.equal(vue(vrai.d.sortie), vue(sans.d.sortie));
    assert.equal(vrai.bilan.comptes.preseance_base, 1);
    const signale = await lancer(async () => 'signaler');
    assert.equal(signale.d.sortie.urgente, true);
    assert.equal(signale.d.sortie.routeAujourdhui, 'exception');
    assert.deepEqual([signale.d.sortie.route, signale.d.sortie.codeMessage, signale.d.sortie.motif, signale.d.sortie.diagnostic.etape],
      [sans.d.sortie.route, sans.d.sortie.codeMessage, sans.d.sortie.motif, sans.d.sortie.diagnostic.etape]);
    assert.equal(signale.bilan.comptes.base_sante_signalee, 1);
    assert.equal(signale.bilan.comptes.preseance_base, 1);
  });

  it('main ne passe jamais le point d\'appel ; seul jobs/ombre-humain.ts le pose', () => {
    const source = readFileSync(new URL('./passage.ts', import.meta.url), 'utf8');
    const corpsMain = source.slice(source.indexOf('async function main('));
    assert.ok(corpsMain.includes('executerPassage('), 'main appelle executerPassage');
    assert.equal(/\bconnaissance\s*:/.test(corpsMain), false);
    assert.equal(/connaissance-reponse|traiterParLaBase/.test(source), false, 'passage.ts n\'importe pas la réponse tirée de la base');
    const ombre = readFileSync(new URL('./ombre-humain.ts', import.meta.url), 'utf8');
    assert.match(ombre, /\bconnaissance: async \(c:/);
  });
});

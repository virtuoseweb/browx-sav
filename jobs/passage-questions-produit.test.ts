// Questions produit (2026-11-23) : bout en bout par le vrai passage (executerPassage : préparation, routage, moteur, décision enregistrée), en ombre.
// Doublures : Gmail, Shopify, Futurlog, classifieurs et client de Claude (aucun appel réseau). Une question « temps de pose » et une question « quelle gamme
// pour débuter » reçoivent leur réponse (T121, T123) à la place de l'attente T15 ; une question hors liste garde T15, sans appel.
// Données synthétiques seulement.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import type { ResultatClassifieur } from '../core/classifieurs.ts';
import { budgetMoteurNeuf, choisirModele } from '../core/moteur.ts';
import type { SortieClassifieur } from '../core/route/types.ts';
import { fusionnerObservation, resumerEnvoisDuFil, resumerTicketsF1 } from '../store/db.ts';
import type { DecisionEntree } from '../store/db.ts';
import type { PaireObservation } from './entree.ts';
import { executerPassage } from './passage.ts';
import type { Sources, Stockage } from './passage.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const BOITE = 'sav@browx.example';
const MAINTENANT = new Date('2026-11-10T10:00:00Z');
const usage = { inputTokens: 100, outputTokens: 20, cacheCreationTokens: 0, cacheReadTokens: 0 };
const POSE = 'Bonjour, combien de temps de pose faut-il pour le brow lift ?';
const GAMME = 'Bonjour, quelle gamme me conseillez-vous pour débuter le rehaussement de cils ?';
const HORS_LISTE = 'Bonjour, j\'ai une petite question sur un de vos produits, pouvez-vous m\'aider ?';

const courriel = (texte: string): MessageGmail => ({
  id: 'f1', labelIds: [], date: Date.parse('2026-11-10T07:00:00Z'), entetes: { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' },
  de: { nom: 'Cliente Test', adresse: 'cliente@exemple.test' }, repondreA: null, a: [], objet: 'Question', texte, piecesJointes: false,
});
// Formulaire de contact de la boutique (même forme que jobs/parcours/harnais.test.ts formulaire), catégorie « Question sur un produit ».
const formulaire = (texte: string): MessageGmail => ({
  id: 'f1', labelIds: ['INBOX'], date: Date.parse('2026-11-10T07:00:00Z'),
  entetes: { 'message-id': '<qp1@shopify.com>', 'authentication-results': 'mx.google.com; dmarc=pass (p=REJECT) header.from=shopify.com' },
  de: { nom: 'Brow.X', adresse: 'mailer@shopify.com' }, repondreA: { nom: 'Cliente Fictive', adresse: 'cliente-qp@exemple.test' }, a: [{ nom: 'SAV', adresse: BOITE }],
  objet: 'Nouveau message de client', piecesJointes: false,
  texte: ['Nom: Cliente Fictive', 'E-mail: cliente-qp@exemple.test', 'Numéro de commande: ', 'Quel est le sujet: Question sur un produit', `Message: ${texte}`].join('\n'),
});
const classe = (passage: string): SortieClassifieur => ({
  intention: 'autre_sav', sousType: null, numero: null, langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false,
  signaux: [], articlesCites: [], passages: [passage], raisonSociale: null,
});

async function lancer(texte: string, message: MessageGmail, code: string) {
  const fils: Record<string, FilGmail> = { f: { id: 'f', messages: [message] } };
  const enregistres: DecisionEntree[] = [];
  const classif: ResultatClassifieur = { ok: true, modele: 'faux', sortie: classe(texte.slice(9, 40)), usage };
  const appels: unknown[] = [];
  const client = {
    messages: {
      async create(x: unknown) {
        appels.push(x);
        return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ modele: code, citations: [texte.slice(9, 60)], confiance: 'haute' }) }], usage: { input_tokens: 10, output_tokens: 5 } };
      },
    },
  };
  const sources: Sources = {
    listerFils: async () => [{ id: 'f', historyId: null }],
    lireFil: async (id) => fils[id]!,
    lireExpeditions: async () => [],
    commandeParNom: async () => null,
    commandesDuClient: async () => [],
    classifierA: async () => classif,
    classifierB: async () => classif,
    choisirModele: (m, liste) => choisirModele(client as never, m, liste, { maxAttempts: 1, sleep: async () => {} }),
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
  const bilan = await executerPassage(sources, stockage, {
    boite: BOITE, maintenant: MAINTENANT, curseur: '2026-11-09T15:00:00.000Z', passageId: 7, passage: '11h', versionRouteur: 'routeur-test', journal: () => {},
    moteur: { valides: new Set<string>(), ombre: true, budget: budgetMoteurNeuf() },
  });
  const s = enregistres[0]!.sortie;
  return { bilan, appels, cle: [s.route, s.codeMessage, s.motif, s.diagnostic.etape] };
}

describe('passage : questions produit en ombre, T15 repli seulement', () => {
  it('formulaire « temps de pose » : T121 à la place de T15, un appel', async () => {
    const r = await lancer(POSE, formulaire(POSE), 'T121');
    assert.deepEqual(r.cle, ['modele_brow_x', 'T121', 'question_produit_temps_de_pose', 'moteur_choix']);
    assert.equal(r.appels.length, 1);
  });
  it('formulaire « quelle gamme pour débuter » : T123 à la place de T15', async () => {
    const r = await lancer(GAMME, formulaire(GAMME), 'T123');
    assert.deepEqual(r.cle, ['modele_brow_x', 'T123', 'question_produit_choix_gamme', 'moteur_choix']);
  });
  it('formulaire hors liste : T15 d\'attente de la table, aucun appel', async () => {
    const r = await lancer(HORS_LISTE, formulaire(HORS_LISTE), 'T121');
    assert.deepEqual(r.cle, ['modele_brow_x', 'T15', 'question_produit_attente', 'table']);
    assert.equal(r.appels.length, 0);
  });
  it('formulaire, l\'IA rend la main : T15 d\'attente inchangée', async () => {
    const r = await lancer(POSE, formulaire(POSE), 'passer_equipe');
    assert.deepEqual(r.cle, ['modele_brow_x', 'T15', 'question_produit_attente', 'table']);
    assert.equal(r.appels.length, 1);
  });
  it('courriel libre « temps de pose » : T121 ; courriel hors liste : T15 libre choisie parmi les admissibles', async () => {
    assert.deepEqual((await lancer(POSE, courriel(POSE), 'T121')).cle, ['modele_brow_x', 'T121', 'question_produit_temps_de_pose', 'moteur_choix']);
    assert.deepEqual((await lancer(HORS_LISTE, courriel(HORS_LISTE), 'T15')).cle, ['modele_brow_x', 'T15', 'question_produit_libre', 'moteur_choix']);
  });
});

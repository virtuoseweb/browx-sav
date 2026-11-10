import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { comparerEquipe, construireRapport, coutBornes, ecrireRapport, lirePassage, repliquesEquipe } from './rapport.ts';
import type { DonneesRapport } from './rapport.ts';
import { LIGNE_TEST } from '../connectors/gmail-brouillons.ts';
import { decoderMessage } from '../connectors/gmail.ts';
import type { FilGmail } from '../connectors/gmail.ts';
import { PRICES } from '../eval/classify-run.ts';
import { MODELE_A, MODELE_B } from '../core/classifieurs.ts';

// Données fictives seulement ; aucun appel, aucune écriture dans data/.
const BOITE = 'sav@boite.test';
const b64 = (s: string): string => Buffer.from(s, 'utf8').toString('base64url');
const message = (id: string, date: number, de: string, labelIds: string[], texte: string) =>
  decoderMessage({ id, labelIds, internalDate: String(date), payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: de }], body: { data: b64(texte) } } });

const donnees = (): DonneesRapport => ({
  passage: { id: 7, mode: 'brouillon', debut: new Date('2026-11-10T10:00:00Z'), fin: new Date('2026-11-10T10:05:00Z'), statut: 'reussi', comptes: { decisions: 2 } },
  decisions: [
    {
      id: 1, filId: 'f1', route: 'flux_1_C', routeAujourdhui: 'exception', motif: 'colis_immobile_reclamation', codeMessage: 'T2',
      modele: 'client-reclamation-en-cours', intentionA: 'suivi_colis', intentionB: 'suivi_colis', tokensEntree: 1_000_000, tokensSortie: 100_000,
      numeroRetenu: '#15400', actions: ['F1'],
    },
    {
      id: 2, filId: 'f2', route: 'exception', routeAujourdhui: 'exception', motif: 'fil_humain', codeMessage: null, modele: null,
      intentionA: null, intentionB: null, tokensEntree: null, tokensSortie: null, numeroRetenu: null, actions: [],
    },
  ],
  brouillons: [{ decisionId: 1, codeMessage: 'T2', modele: 'client-reclamation-en-cours.fr.md', statut: 'cree', detail: null, brouillonGmailId: 'd1' }],
  tickets: [
    { decisionId: 1, codeAction: 'F1', commande: '#15400', modele: 'futurlog-ticket-reclamation.md', pieces: 0, rendu: { objet: '15400 - Où est le colis ?', corps: 'texte | rendu' } },
    { decisionId: 1, codeAction: 'F3', commande: '#15400', modele: null, pieces: 2, rendu: { erreur: 'variable_manquante:date_livraison' } },
  ],
  equipe: new Map([['f1', { label: 'reclamation-en-cours', comparaison: 'concorde' }]]),
  ticketsTest: [{ ticketFuturlog: '555', codeAction: 'F1', commande: '#15401', creeLe: new Date('2026-11-10T09:00:00Z'), reponseEnvoyeeLe: null, statutConstate: 'fermeture_demandee' }],
});

describe('rapport de passage', () => {
  it('totaux, routes idéales et d\'aujourd\'hui, motifs, coûts, tableau par fil, tickets simulés et de test', () => {
    const md = construireRapport(donnees());
    assert.match(md, /^# Rapport du passage 7 \(brouillon\)/);
    assert.match(md, /\| flux_1_C \| 1 \| 0 \|/);
    assert.match(md, /\| exception \| 1 \| 2 \|/);
    assert.match(md, /\| colis_immobile_reclamation \| 1 \|/);
    assert.match(md, /\| cree \| 1 \|/);
    assert.match(md, /\[fil\]\(https:\/\/mail\.google\.com\/mail\/u\/0\/#all\/f1\)/);
    assert.match(md, /\| suivi_colis \| suivi_colis \| flux_1_C \/ exception \| colis_immobile_reclamation \| T2 \(client-reclamation-en-cours\.fr\.md\) \| créé \| F1, F3 \| reclamation-en-cours \(concorde\) \|/);
    assert.match(md, /\| — \| — \| exception \/ exception \| fil_humain \| — \| — \| — \| — \|/);
    assert.match(md, /### F1 · #15400 \(décision 1\)\n\nObjet : 15400 - Où est le colis \?\n\n```text\ntexte \| rendu\n```/);
    assert.match(md, /### F3 · #15400 \(décision 1\)\n\nNon rendu : variable_manquante:date_livraison/);
    assert.match(md, /\| 555 \| F1 \| #15401 \| 2026-11-10T09:00:00\.000Z \| — \| fermeture_demandee \|/);
    const { bas, haut } = coutBornes(1_000_000, 100_000);
    assert.ok(Math.abs(bas - (PRICES[MODELE_A]!.input + 0.1 * PRICES[MODELE_A]!.output)) < 1e-12);
    assert.ok(Math.abs(haut - (1.25 * PRICES[MODELE_B]!.input + 0.1 * PRICES[MODELE_B]!.output)) < 1e-12);
    assert.ok(md.includes(`${bas.toFixed(4)} $`) && md.includes(`${haut.toFixed(4)} $`));
  });

  it('réponses de l\'équipe : après le message décidé, sans nos brouillons de test ni les brouillons', () => {
    const fil: FilGmail = {
      id: 'f1',
      messages: [
        message('a', 1, 'sav@boite.test', ['SENT'], 'Réponse antérieure'),
        message('m', 2, 'cliente@client.test', ['INBOX'], 'Où est mon colis ?'),
        message('b', 3, 'sav@boite.test', ['DRAFT'], `${LIGNE_TEST}\nRéponse prévue…`),
        message('c', 4, 'alias@autre.test', ['SENT'], 'Bonjour, votre colis est parti.'),
        message('d', 5, 'sav@boite.test', ['DRAFT'], 'Brouillon de l\'équipe'),
      ],
    };
    assert.deepEqual(repliquesEquipe(fil, 'm', BOITE), ['Bonjour, votre colis est parti.']);
    assert.deepEqual(comparerEquipe([], 'client-colisee-en-attente.fr.md'), { label: 'aucune_reponse', comparaison: 'aucune réponse de l\'équipe' });
    assert.equal(comparerEquipe(['texte sans rapport avec un modèle'], 'client-colisee-en-attente.fr.md').comparaison, 'réponse libre');
  });

  it('écrit data/rapports/rapport-passage-<id>.md sous la racine donnée, dossier créé au besoin', () => {
    const racine = mkdtempSync(join(tmpdir(), 'rapport-'));
    try {
      const chemin = ecrireRapport(7, '# x\n', pathToFileURL(`${racine}/`));
      assert.equal(chemin, join(racine, 'data', 'rapports', 'rapport-passage-7.md'));
      assert.equal(readFileSync(chemin, 'utf8'), '# x\n');
    } finally {
      rmSync(racine, { recursive: true, force: true });
    }
  });

  it('--passage <id> entier positif exigé', () => {
    assert.equal(lirePassage(['--passage', '12']), 12);
    for (const argv of [[], ['--passage'], ['--passage', 'x'], ['--passage', '0']]) assert.throws(() => lirePassage(argv), /usage/);
  });

  it('data/ est ignoré par git', () => {
    assert.match(readFileSync(new URL('../.gitignore', import.meta.url), 'utf8'), /^data\/$/m);
  });
});

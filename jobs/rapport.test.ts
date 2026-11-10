import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { collecterRapport, comparerEquipe, construireRapport, coutBornes, ecrireRapport, lirePassage, repliquesEquipe } from './rapport.ts';
import type { DepotRapport, DonneesRapport } from './rapport.ts';
import { rendreMessage } from '../core/modeles.ts';
import type { ExpeditionFuturlog } from '../connectors/futurlog.ts';
import { ErreurGmail } from '../connectors/gmail.ts';
import type { brouillons, decisions, passages, ticketsSimules, ticketsTest } from '../store/schema.ts';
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
  brouillons: [{
    id: 1, decisionId: 1, codeMessage: 'T2', modele: 'client-reclamation-en-cours.fr.md', statut: 'cree', detail: null, brouillonGmailId: 'd1',
    filGmailCree: 'f1',
  }],
  tickets: [
    { decisionId: 1, codeAction: 'F1', commande: '#15400', modele: 'futurlog-ticket-reclamation.md', pieces: 0, rendu: { objet: '15400 - Où est le colis ?', corps: 'texte | rendu' } },
    { decisionId: 1, codeAction: 'F3', commande: '#15400', modele: null, pieces: 2, rendu: { erreur: 'variable_manquante:date_livraison' } },
  ],
  equipe: new Map([[1, { label: 'reclamation-en-cours', comparaison: 'concorde' }]]),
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
    assert.match(md, /## Brouillons envoyés \(incidents\)\n\nAucun\./);
    const { bas, haut } = coutBornes(1_000_000, 100_000);
    assert.ok(Math.abs(bas - (PRICES[MODELE_A]!.input + 0.1 * PRICES[MODELE_A]!.output)) < 1e-12);
    assert.ok(Math.abs(haut - (1.25 * PRICES[MODELE_B]!.input + 0.1 * PRICES[MODELE_B]!.output)) < 1e-12);
    assert.ok(md.includes(`${bas.toFixed(4)} $`) && md.includes(`${haut.toFixed(4)} $`));
  });

  it('en tête : mode et rejeu ; en rejeu, jours et limite des lectures du jour', () => {
    const md = construireRapport(donnees());
    assert.match(md, /^Mode brouillon, rejeu : non\.$/m);
    const r = donnees();
    r.passage.comptes = { decisions: 2, rejeu: 1, jours: 3 };
    const rejeu = construireRapport(r);
    assert.match(rejeu, /^Mode brouillon, rejeu sur 3 jours : chaque fil est coupé avant la première réponse de l'équipe/m);
    assert.match(rejeu, /Futurlog et Shopify sont lus le jour du passage : l'état du colis est celui d'aujourd'hui, pas celui du jour du message\./);
    assert.ok(rejeu.indexOf('rejeu sur 3 jours') < rejeu.indexOf('## Totaux'));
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

  it('réponses de l\'équipe : un brouillon de test envoyé par erreur n\'en est pas une ; message décidé absent du fil : null', () => {
    const fil: FilGmail = {
      id: 'f1',
      messages: [
        message('m', 2, 'cliente@client.test', ['INBOX'], 'Où est mon colis ?'),
        message('e', 3, 'sav@boite.test', ['SENT', 'INBOX'], `${LIGNE_TEST}\nRéponse prévue…`),
      ],
    };
    assert.deepEqual(repliquesEquipe(fil, 'm', BOITE), []);
    assert.equal(repliquesEquipe(fil, 'absent', BOITE), null);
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

// --- Bout en bout : collecte depuis un faux dépôt aux lignes complètes de la base, faux Gmail et fausses expéditions ---

type Decision = typeof decisions.$inferSelect;
type Brouillon = typeof brouillons.$inferSelect;
const T0 = new Date('2026-11-10T10:00:00Z');
const decision = (id: number, filId: string, messageGmail: string, extra: Partial<Decision>): Decision => ({
  id, passageId: 7, filId, messageGmail, versionRouteur: 'v-test', route: 'flux_1_A2', routeAujourdhui: 'flux_1_A2', codeMessage: 'T1',
  actions: [], motif: 'colisee_en_attente', regle: '§3.1 A2, T1', urgente: false, numeroRetenu: '#15400', numerosExtraits: ['#15400'],
  demandeurHache: 'h'.repeat(64), variante: null, modele: 'client-colisee-en-attente', prenomPresent: true, langue: 'fr',
  intentionA: 'suivi_colis', intentionB: 'suivi_colis', tokensEntree: 2000, tokensSortie: 100, decideLe: T0, ...extra,
});
const brouillon = (id: number, d: Decision, statut: Brouillon['statut'], extra: Partial<Brouillon> = {}): Brouillon => ({
  id, passageId: 7, decisionId: d.id, filId: d.filId, messageGmail: d.messageGmail, codeMessage: d.codeMessage!,
  modele: `${d.modele}.fr.md`, brouillonGmailId: statut === 'cree' || statut === 'supprime' || statut === 'envoye' ? `d${id}` : null, statut,
  filGmailCree: statut === 'cree' || statut === 'supprime' || statut === 'envoye' ? d.filId : null,
  detail: null, empreinte: statut === 'variable_manquante' ? null : 'e'.repeat(64), creeLe: T0, supprimeLe: statut === 'supprime' ? T0 : null,
  ...extra,
});

function scenario() {
  const d = [
    decision(1, 'f1', 'm1', {
      route: 'flux_1_C', routeAujourdhui: 'exception', codeMessage: 'T2', modele: 'client-reclamation-en-cours', actions: ['F1', 'F3'],
      motif: 'colis_immobile_reclamation',
    }),
    decision(2, 'f2', 'm2', {}),
    decision(3, 'f3', 'm3a', { codeMessage: 'T9', modele: 'client-demande-precision', motif: 'message_ambigu', prenomPresent: false }),
    decision(4, 'f3', 'm3b', {}),
    decision(5, 'f4', 'm4', {
      route: 'exception', routeAujourdhui: 'exception', codeMessage: null, modele: null, motif: 'fil_humain', numeroRetenu: null,
      intentionA: null, intentionB: null, tokensEntree: null, tokensSortie: null,
    }),
    decision(6, 'f5', 'm5', { codeMessage: 'T2', modele: 'client-reclamation-en-cours' }),
    decision(7, 'f6', 'm6', { modele: null }), // modèle non enregistré : le fichier vient du code du message
  ];
  const b = [
    brouillon(1, d[0]!, 'cree'),
    brouillon(2, d[1]!, 'supprime'),
    brouillon(3, d[2]!, 'variable_manquante', { modele: 'client-demande-precision.fr.md', detail: 'variable_manquante:prenom' }),
    brouillon(4, d[3]!, 'envoye'),
    brouillon(5, d[5]!, 'erreur', { detail: 'creation_ambigue:creation_ambigue' }),
    brouillon(6, d[6]!, 'envoye', { modele: 'client-colisee-en-attente.fr.md', filGmailCree: 'X9', detail: 'acquitte' }), // hors du fil d'origine, envoyé puis acquitté
  ];
  const simules: (typeof ticketsSimules.$inferSelect)[] = [
    { id: 1, passageId: 7, decisionId: 1, codeAction: 'F1', commande: '#15400', modele: 'futurlog-ticket-reclamation.md', pieces: 0, creeLe: T0 },
    { id: 2, passageId: 7, decisionId: 1, codeAction: 'F3', commande: '#15400', modele: null, pieces: 2, creeLe: T0 },
  ];
  const tests: (typeof ticketsTest.$inferSelect)[] = [
    { id: 1, ticketFuturlog: '555', codeAction: 'F1', commande: '#15401', creeLe: T0, reponseEnvoyeeLe: T0, statutConstate: 'fermeture_demandee' },
  ];
  const passage: typeof passages.$inferSelect = {
    id: 7, debut: T0, fin: new Date('2026-11-10T10:06:00Z'), statut: 'reussi', mode: 'brouillon', comptes: { fils_lus: 6, decisions: 7 }, erreur: null,
  };
  const demandes: string[] = [];
  const depot: DepotRapport = {
    passage: async (id) => (demandes.push(`passage:${id}`), id === 7 ? passage : null),
    decisions: async (id) => (demandes.push(`decisions:${id}`), d),
    brouillons: async (id) => (demandes.push(`brouillons:${id}`), b),
    ticketsSimules: async (id) => (demandes.push(`simules:${id}`), simules),
    ticketsTest: async () => tests,
  };
  const reclamation = rendreMessage('T2', { prenom: 'Camille', numero_commande: '#15400' }).corps;
  const fils: Record<string, FilGmail> = {
    f1: { id: 'f1', messages: [message('m1', 1, 'cliente@client.test', ['INBOX'], 'Toujours rien'), message('r1', 5, BOITE, ['SENT'], reclamation)] },
    f2: { id: 'f2', messages: [message('m2', 1, 'cliente@client.test', ['INBOX'], 'Où est mon colis ?'), message('r2', 5, BOITE, ['SENT'], 'Bien noté, je regarde.')] },
    f3: {
      id: 'f3',
      messages: [
        message('m3a', 1, 'cliente@client.test', ['INBOX'], 'Bonjour'),
        message('r3', 2, BOITE, ['SENT'], 'Pouvez-vous préciser votre demande ?'),
        message('m3b', 3, 'cliente@client.test', ['INBOX'], 'Ma commande #15400'),
        message('e3', 4, BOITE, ['SENT', 'INBOX'], `${LIGNE_TEST}\nRéponse prévue…`), // brouillon de test envoyé par erreur
      ],
    },
    f4: { id: 'f4', messages: [message('autre', 1, 'cliente@client.test', ['INBOX'], 'Bonjour'), message('r4', 2, BOITE, ['SENT'], 'Réponse')] },
    f6: { id: 'f6', messages: [message('m6', 1, 'cliente@client.test', ['INBOX'], 'Où est mon colis ?')] },
  };
  const lus: string[] = [];
  const expedition: ExpeditionFuturlog = {
    numero: '#15400', etat: null, codeEtat: 40, lignesCommande: null,
    colis: [{ transporteur: 'CPR_72A', numeroSuivi: 'SUIVI1', urlSuivi: null, dateExpedition: '2026-11-03', etat: null, codeEtat: 40, lignes: null }],
  };
  const lectures = {
    boite: BOITE,
    lireFil: async (id: string) => {
      lus.push(id);
      if (!fils[id]) throw new ErreurGmail(404, 'x', 'notFound');
      return fils[id]!;
    },
    expeditions: (commande: string) => (commande === '#15400' ? [expedition] : []),
  };
  return { depot, lectures, demandes, lus };
}

describe('rapport de bout en bout (faux dépôt, faux Gmail, fausses expéditions)', () => {
  it('collecte puis Markdown : chaque statut de brouillon, plusieurs décisions par fil, tickets re-rendus, fils illisibles', async () => {
    const s = scenario();
    const donnees = await collecterRapport(7, s.depot, s.lectures);
    assert.deepEqual(s.demandes, ['passage:7', 'decisions:7', 'brouillons:7', 'simules:7']);
    assert.deepEqual(s.lus, ['f1', 'f2', 'f3', 'f4', 'f5', 'f6']); // un fil relu une fois, même avec deux décisions
    const md = construireRapport(donnees);
    const ligneDe = (id: number) => md.split('\n').filter((l) => l.startsWith('| [fil]'))[id - 1]!;
    assert.match(md, /^# Rapport du passage 7 \(brouillon\)/);
    assert.match(md, /\| décisions \| 7 \|\n\| brouillons \| 6 \|\n\| tickets simulés \| 2 \|\n\| decisions \| 7 \|\n\| fils_lus \| 6 \|/);
    for (const [statut, n] of [['cree', 1], ['envoye', 2], ['erreur', 1], ['supprime', 1], ['variable_manquante', 1]] as const) {
      assert.match(md, new RegExp(`\\| ${statut} \\| ${n} \\|`));
    }
    assert.match(ligneDe(1), /\| T2 \(client-reclamation-en-cours\.fr\.md\) \| créé \| F1, F3 \| reclamation-en-cours \(concorde\) \|$/);
    assert.match(ligneDe(2), /\| supprimé \| — \| reponse_libre \(réponse libre\) \|$/);
    assert.match(ligneDe(3), /\| T9 \(client-demande-precision\.fr\.md\) \| variable_manquante \(variable_manquante:prenom\) \| — \| reponse_libre \(réponse libre\) \|$/);
    assert.match(ligneDe(4), /\| ENVOYÉ \(incident, non acquitté\) \| — \| aucune_reponse \(aucune réponse de l'équipe\) \|$/);
    assert.match(ligneDe(5), /\| — \| — \| — \| illisible \(message décidé absent du fil relu\) \|$/);
    assert.match(ligneDe(6), /\| erreur \(creation_ambigue:creation_ambigue\) \| — \| illisible \(fil illisible \(Error:notFound\)\) \|$/);
    assert.match(ligneDe(7), /\| T1 \(client-colisee-en-attente\.fr\.md\) \| ENVOYÉ \(incident, acquitté\), fil réel \[fil\]\(https:\/\/mail\.google\.com\/mail\/u\/0\/#all\/X9\) \| — \| aucune_reponse/);
    assert.match(md, /## Brouillons envoyés \(incidents\)\n\n\| Ligne \| Décision \| Fil d'origine \| Fil réel \(fil_gmail_cree\) \| Acquitté \|\n\| --- \| --- \| --- \| --- \| --- \|\n\| 4 \| 4 \| \[fil\]\([^)]*#all\/f3\) \| \[fil\]\([^)]*#all\/f3\) \| non \|\n\| 6 \| 7 \| \[fil\]\([^)]*#all\/f6\) \| \[fil\]\([^)]*#all\/X9\) \| oui \|\n/);
    assert.match(md, /Envoyés non acquittés : 1 \(acquitter : node --env-file=\.env jobs\/nettoyer\.ts --acquitter <id>\)\./);
    assert.doesNotMatch(md, /null\.fr\.md|undefined/);
    assert.match(md, /### F1 · #15400 \(décision 1\)\n\nObjet : 15400 - Où est le colis \?\n\n```text\n[^`]*N° de suivi : SUIVI1\n```/);
    assert.match(md, /### F3 · #15400 \(décision 1\)\n\nNon rendu : variable_manquante:[a-z_,]+\n\nPièces du dossier à joindre sans les ouvrir : 2/);
    assert.match(md, /\| 555 \| F1 \| #15401 \| 2026-11-10T10:00:00\.000Z \| 2026-11-10T10:00:00\.000Z \| fermeture_demandee \|/);
    assert.match(md, /Tokens d'entrée 12000, de sortie 600\./);
  });

  it('rejeu : la comparaison prend la seule première réponse de l\'équipe après le message décidé, domaine de la boîte compris', async () => {
    const s = scenario();
    const reclamation = rendreMessage('T2', { prenom: 'Camille', numero_commande: '#15400' }).corps;
    const allerRetour: FilGmail = {
      id: 'f2',
      messages: [
        message('m2', 1, 'cliente@client.test', ['INBOX'], 'Où est mon colis ?'),
        message('r2a', 2, 'collegue@boite.test', ['INBOX'], 'Bien noté, je regarde.'), // adresse du domaine, sans SENT
        message('c2', 3, 'cliente@client.test', ['INBOX'], 'Merci'),
        message('r2b', 4, BOITE, ['SENT'], reclamation),
      ],
    };
    const lireFil = s.lectures.lireFil;
    s.lectures.lireFil = async (id) => (id === 'f2' ? allerRetour : lireFil(id));
    const lignes = await s.depot.decisions(7);
    const ordinaire = lignes[1]!;
    s.depot.decisions = async () => [ordinaire, { ...ordinaire, id: 8, versionRouteur: 'v-test-rejeu', codeMessage: 'T2', modele: 'client-reclamation-en-cours' }];
    const d = await collecterRapport(7, s.depot, s.lectures);
    assert.equal(d.equipe.get(2)!.label, 'reclamation-en-cours', 'témoin : passage ordinaire, toutes les réponses postérieures');
    assert.deepEqual(d.equipe.get(8), { label: 'reponse_libre', comparaison: 'réponse libre' });
  });

  it('passage introuvable : erreur sans autre lecture', async () => {
    const s = scenario();
    await assert.rejects(collecterRapport(8, s.depot, s.lectures), /^Error: passage 8 introuvable$/);
    assert.deepEqual([s.demandes, s.lus], [['passage:8'], []]);
  });
});

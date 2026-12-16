// SUITE-AUTRE-OMBRE-1203 : chemin réel du passage (executerPassage : premier routage, classifieur de suite, routage final). Doublures : Gmail, Shopify,
// Futurlog, classifieurs (aucun réseau, aucun modèle). Preuves : la cause d'un `autre` est portée jusqu'au diagnostic et comptée, en réel comme en ombre ; la
// levée n'est jouée que sous ParametresPassage.suiteAutreOmbre (posé par jobs/ombre-humain.ts seul), route du jour l'exception ; main ne pose jamais le drapeau.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import type { ResultatClassifieur } from '../core/classifieurs.ts';
import type { SortieClassifieur } from '../core/route/types.ts';
import type { SortieClassifieurSuite } from '../core/suite.ts';
import { fusionnerObservation, resumerEnvoisDuFil, resumerTicketsF1 } from '../store/db.ts';
import type { DecisionEntree } from '../store/db.ts';
import type { PaireObservation } from './entree.ts';
import { executerPassage, moteurDuPassage, parametresDesReglages } from './passage.ts';
import type { ReglagesRouteur } from '../store/modeles.ts';
import type { Sources, Stockage } from './passage.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const BOITE = 'sav@browx.example';
const MAINTENANT = new Date('2026-11-10T10:00:00Z');
const SUITE_TEXTE = 'Bonjour, ma commande #15644 est-elle bien partie ? Bonne journée';
const usage = { inputTokens: 10, outputTokens: 2, cacheCreationTokens: 0, cacheReadTokens: 0 };
const AUTH = { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' };
const msg = (id: string, de: string, date: string, texte: string): MessageGmail => ({
  id, labelIds: [], date: Date.parse(date), entetes: de === BOITE ? {} : AUTH, de: { nom: de === BOITE ? '' : 'Cliente Test', adresse: de }, repondreA: null, a: [],
  objet: de === BOITE ? 'Re: Question' : 'Question', texte, piecesJointes: false,
});
const classe: SortieClassifieur = {
  intention: 'suivi_colis', sousType: null, numero: '15644', langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false,
  signaux: [], articlesCites: [], passages: ['ma commande #15644 est-elle bien partie'], raisonSociale: null,
};
const SORTIE_SUITE = (p: Partial<SortieClassifieurSuite> = {}): SortieClassifieurSuite =>
  ({ type: 'autre', repond_a_la_question: false, citations: ['est-elle bien partie'], confiance: 'haute', consigne_detectee: false, ...p });

async function lancer(o: { ombre: boolean; piece?: boolean; suite?: SortieClassifieurSuite; envoisEnPlus?: number; intention?: SortieClassifieur['intention']; reglages?: ReglagesRouteur }) {
  const plus = Array.from({ length: o.envoisEnPlus ?? 0 }, (_, i) => msg(`p${i}`, BOITE, `2026-11-06T0${i}:30:00Z`, 'Bonjour, nous revenons vers vous.'));
  const fil: FilGmail = { id: 'f', messages: [
    msg('c1', 'cliente@exemple.test', '2026-11-05T07:00:00Z', 'Bonjour, avez-vous une boutique physique en France ? Merci'),
    ...plus,
    msg('e1', BOITE, '2026-11-06T08:00:00Z', 'Bonjour, nous vendons en ligne seulement.'),
    { ...msg('c2', 'cliente@exemple.test', '2026-11-10T07:00:00Z', SUITE_TEXTE), piecesJointes: o.piece === true },
  ] };
  const enregistres: DecisionEntree[] = [];
  const appels = { A: 0, suite: 0 };
  const classif: ResultatClassifieur = { ok: true, modele: 'faux', sortie: { ...classe, ...(o.intention === undefined ? {} : { intention: o.intention }) }, usage };
  const sources: Sources = {
    listerFils: async () => [{ id: 'f', historyId: null }],
    lireFil: async () => fil,
    lireExpeditions: async () => [],
    commandeParNom: async () => null,
    commandesDuClient: async () => [],
    classifierA: async () => { appels.A += 1; return classif; },
    classifierB: async () => classif,
    classifierSuite: async () => { appels.suite += 1; return { ok: true as const, modele: 'faux', sortie: o.suite ?? SORTIE_SUITE(), usage }; },
  };
  const stockage: Stockage = {
    etatDuFil: async () => ({ etat: 'AUTO', ancre: null, compteurs: {}, majLe: MAINTENANT } as never),
    ecrireEtat: async () => {},
    compterEchec: async () => 1,
    numerosDuDemandeur: async () => [],
    autreCasSurCommande: async () => false,
    envoisDuFil: async () => resumerEnvoisDuFil([...plus.map((m) => ({ codeMessage: 'T21', statut: 'envoye' as const, le: new Date(m.date), gmailMessageId: m.id })), { codeMessage: 'T21', statut: 'envoye', le: new Date('2026-11-06T08:00:00Z'), gmailMessageId: 'e1' }]),
    envoisRecents: async () => [],
    ticketF1: async () => resumerTicketsF1([]),
    observer: async (vues, instant) => new Map<string, PaireObservation>(vues.map((v) => [v.commande, { ancienne: null, nouvelle: fusionnerObservation(null, v, instant) }])),
    enregistrer: async (d) => { enregistres.push(d); return enregistres.length; },
  };
  const bilan = await executerPassage(sources, stockage, {
    boite: BOITE, maintenant: MAINTENANT, curseur: '2026-11-09T15:00:00.000Z', passageId: 7, passage: '11h', versionRouteur: 'routeur-test', journal: () => {},
    ...(o.reglages === undefined ? { parcours: { suite: { envoi: 'ombre', toursMax: 6, leveeMoteur: true, leveeRedaction: true, fusion: true } } } : parametresDesReglages(o.reglages)),
    ...(o.ombre ? { suiteAutreOmbre: true as const } : {}),
  });
  assert.equal(enregistres.length, 1, JSON.stringify(bilan.comptes));
  return { d: enregistres[0]!, comptes: bilan.comptes, appels };
}

describe('SUITE-AUTRE-OMBRE-1203 : passage, cause et levée en ombre seule', () => {
  it('réel (sans drapeau) : l\'équipe comme avant, sans A ni B ; la cause est au diagnostic et comptée', async () => {
    const r = await lancer({ ombre: false });
    const s = r.d.sortie;
    assert.deepEqual([s.route, s.routeAujourdhui, s.motif], ['exception', 'exception', 'reponse_apres_modele']);
    assert.deepEqual(s.diagnostic.suite, { type: 'autre', source: 'ia', issue: 'equipe', cause: 'ia_autre' });
    assert.deepEqual([r.appels.suite, r.appels.A, r.comptes.suite_lue_autre, r.comptes.suite_autre_ia_autre], [1, 0, 1, 1]);
    assert.equal(r.d.entree?.lectureSuite?.leveeOmbre, undefined);
  });
  it('ombre (drapeau) : la suite est routée comme une nouvelle demande (A et B lus), route du jour l\'exception, levée notée', async () => {
    const r = await lancer({ ombre: true });
    const s = r.d.sortie;
    assert.notEqual(s.motif, 'reponse_apres_modele');
    assert.equal(s.routeAujourdhui, 'exception');
    assert.equal(s.diagnostic.suite?.leveeOmbre, true);
    assert.deepEqual([s.diagnostic.suite?.type, s.diagnostic.suite?.cause], ['autre', 'ia_autre']);
    assert.deepEqual([r.appels.suite, r.appels.A, r.comptes.suite_autre_ia_autre], [1, 1, 1]);
    assert.equal(r.d.entree?.lectureSuite?.leveeOmbre, true, 'la marque suit l\'entrée jusqu\'au routage final');
  });
  it('ombre, cause douteuse (confiance basse) : jamais marquée, la sortie du réel', async () => {
    // POURQUOI-1216 : `autre` en confiance moyenne est levé (confiance_moyenne) ; la confiance basse reste douteuse.
    const suite = SORTIE_SUITE({ confiance: 'basse' });
    const ombre = await lancer({ ombre: true, suite });
    const reel = await lancer({ ombre: false, suite });
    assert.deepEqual(ombre.d.sortie, reel.d.sortie);
    assert.deepEqual([ombre.d.sortie.motif, ombre.d.sortie.diagnostic.suite?.cause, ombre.comptes.suite_autre_confiance], ['reponse_apres_modele', 'confiance', 1]);
    assert.equal(ombre.d.entree?.lectureSuite?.leveeOmbre, undefined);
  });
  it('plafond de tours atteint (6 envois, plafond 6), A = B autre_sav : aucune levée, aucun appel de A ni de B, la sortie du réel', async () => {
    const ombre = await lancer({ ombre: true, envoisEnPlus: 5, intention: 'autre_sav' });
    const reel = await lancer({ ombre: false, envoisEnPlus: 5, intention: 'autre_sav' });
    assert.equal(ombre.d.entree?.fil.messagesSortants, 6, 'témoin : six envois du service lus dans le fil');
    assert.deepEqual(ombre.d.sortie, reel.d.sortie);
    assert.deepEqual([ombre.d.sortie.route, ombre.d.sortie.motif, ombre.d.sortie.codeMessage, ombre.d.sortie.diagnostic.suite?.leveeOmbre], ['exception', 'reponse_apres_modele', null, undefined]);
    assert.deepEqual([ombre.appels.suite, ombre.appels.A], [1, 0]);
    const sous = await lancer({ ombre: true, envoisEnPlus: 4, intention: 'autre_sav' });
    assert.deepEqual([sous.d.sortie.diagnostic.suite?.leveeOmbre, sous.appels.A], [true, 1], 'témoin : cinq envois, levée et A lu');
  });
  it('main ne pose jamais le drapeau : les fonctions partagées par main et l\'ombre (parametresDesReglages, moteurDuPassage), exécutées sur une configuration de production tout ouverte, ne le rendent pas ; la levée n\'a pas lieu', async () => {
    const OUVERTS: ReglagesRouteur = {
      piecesOuvertes: true, manqueParLignes: true, renvoiSurManque: true, moteurEnvoi: true, brouillonsOuverts: ['T21'], reglagesReponses: { reponseReclamation: true, clotureFormule: true },
      fluxCoupes: [], suitePiecesSansValidation: true, valeursRenseignees: {}, leveesMoteur: ['commande_introuvable'], retourCoupe: false,
      suite: { envoi: 'envoi', toursMax: 6, leveeMoteur: true, leveeRedaction: true, fusion: true },
    };
    const params = { ...parametresDesReglages(OUVERTS), moteur: moteurDuPassage({ moteurEnvoi: true, valides: new Set(['T1']), plafondMensuelAtteint: false }) };
    assert.equal(JSON.stringify(params, (_k, v) => (v instanceof Set ? [...v] : v)).includes('suiteAutreOmbre'), false);
    assert.equal(JSON.stringify(params.parcours).includes('"suite"'), true, 'témoin : la suite est bien rendue');
    const r = await lancer({ ombre: false, reglages: OUVERTS });
    assert.deepEqual([r.d.sortie.motif, r.d.sortie.diagnostic.suite?.cause, r.d.sortie.diagnostic.suite?.leveeOmbre, r.appels.A], ['reponse_apres_modele', 'ia_autre', undefined, 0]);
  });
  it('seul jobs/ombre-humain.ts écrit le drapeau (balayage du code de production : jobs, core, store, scripts, connectors, application)', () => {
    const racine = new URL('../', import.meta.url);
    const poseurs: string[] = [];
    const balayer = (rel: string): void => {
      for (const n of readdirSync(new URL(rel, racine))) {
        const r = `${rel}${n}`;
        if (n === 'node_modules' || n.startsWith('.')) continue;
        if (statSync(new URL(r, racine)).isDirectory()) balayer(`${r}/`);
        else if (/\.(ts|tsx)$/.test(n) && !/\.(test|spec)\.tsx?$/.test(n) && /suiteAutreOmbre\s*:\s*true/.test(readFileSync(new URL(r, racine), 'utf8'))) poseurs.push(r);
      }
    };
    for (const d of ['jobs/', 'core/', 'store/', 'scripts/', 'connectors/', 'application/']) balayer(d);
    assert.deepEqual(poseurs, ['jobs/ombre-humain.ts']);
    const source = readFileSync(new URL('./passage.ts', import.meta.url), 'utf8');
    const corpsMain = source.slice(source.indexOf('async function main('));
    assert.ok(corpsMain.includes('executerPassage('), 'main appelle executerPassage');
    assert.equal(/suiteAutreOmbre/.test(corpsMain), false);
  });
});

describe('SUITE-PIECE-OMBRE-1215 : suite avec une pièce non demandée', () => {
  it('réel (sans drapeau) : la sortie d\'avant, texte `suite_a_classer`, aucun appel du classifieur de suite', async () => {
    const r = await lancer({ ombre: false, piece: true, suite: SORTIE_SUITE({ type: 'remerciement' }) });
    assert.deepEqual([r.d.sortie.motif, r.d.sortie.diagnostic.texteInattendu?.motif, r.appels.suite], ['piece_jointe_inattendue', 'suite_a_classer', 0]);
  });
  it('ombre (drapeau) : la suite est lue puis le texte routé ; la garde de la pièce reste (exception, route du jour l\'exception)', async () => {
    const merci = await lancer({ ombre: true, piece: true, suite: SORTIE_SUITE({ type: 'remerciement' }) });
    assert.deepEqual([merci.d.sortie.motif, merci.d.sortie.routeAujourdhui, merci.d.sortie.diagnostic.texteInattendu?.motif, merci.d.sortie.diagnostic.texteInattendu?.route],
      ['piece_jointe_inattendue', 'exception', 'suite_remerciement', 'aucune_action']);
    assert.deepEqual([merci.appels.suite, merci.comptes.suite_lue_remerciement], [1, 1]);
    assert.equal(merci.d.entree?.lectureSuite?.type, 'remerciement', 'la lecture suit l\'entrée');
    const attendue = await lancer({ ombre: true, piece: true, suite: SORTIE_SUITE({ type: 'reponse_attendue' }) });
    assert.notEqual(attendue.d.sortie.diagnostic.texteInattendu?.motif, 'suite_a_classer');
  });
  it('ombre, classifieur en échec définitif : la sortie d\'avant, intacte', async () => {
    const reel = await lancer({ ombre: false, piece: true });
    const r = await lancer({ ombre: true, piece: true, suite: { type: 'inconnu' } as never });
    assert.equal(r.d.sortie.motif, reel.d.sortie.motif);
  });
});

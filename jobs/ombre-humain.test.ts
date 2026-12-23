// Route d'ombre « première lecture » (jobs/ombre-humain.ts). Deux parties :
// 1. doublures (aucune base, aucun réseau) : le vrai executerOmbre, le vrai executerPassage, les vraies sources et le vrai stockage de l'ombre ;
//    seuls les systèmes externes (Gmail, Shopify, Futurlog, Claude) et la base sont doublés ;
// 2. sur une vraie base Postgres jetable (SAV_TEST_DATABASE_URL locale, migrée par node store/migrer.ts) : depsReelles de bout en bout, état de
//    toutes les tables avant et après, verrou rendu pendant le calcul, script réel en sous-processus (interrupteur coupé : rien).
import Anthropic from '@anthropic-ai/sdk';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { ResultatClassifieur } from '../core/classifieurs.ts';
import { choisirModele, MODELE_MOTEUR } from '../core/moteur.ts';
import { choisirRecours, VERSION_RECOURS } from '../core/recours.ts';
import { DEFAUT_BASE_PAR_JOUR } from '../core/connaissance-reponse.ts';
import { GENERALES_CLASSEES_MAX } from '../core/connaissance-controle.ts';
import type { CandidateBase, LigneBase } from '../core/connaissance-reponse.ts';
import { FICHES_GENERALES } from '../core/connaissance-generales.ts';
import { MODELE_JUGE_REDACTION, MODELE_REDACTION, ficheApprise } from '../core/redaction.ts';
import type { Apprentissage, LigneRedaction } from '../core/redaction.ts';
import { CATALOGUE } from '../core/route/catalogue.ts';
import type { FicheModele } from '../core/route/catalogue.ts';
import type { Entree, Sortie, SortieClassifieur } from '../core/route/types.ts';
import { estPieceOmbre } from '../core/route/pieces.ts';
import { router } from '../core/route.ts';
import { causeDeRegle, leveeDeRegle } from '../core/suite.ts';
import type { SortieClassifieurSuite } from '../core/suite.ts';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import type { ExpeditionFuturlog } from '../connectors/futurlog.ts';
import type { CommandeShopify } from '../connectors/shopify.ts';
import { decoderMontants } from '../connectors/shopify.ts';
import { deverrouiller, ouvrir, verrouiller } from '../store/db.ts';
import type { Base, BilanPassage, Observation } from '../store/db.ts';
import { empreinteOmbre } from '../store/ombre-humain.ts';
import { lireReglagesDuRouteur } from '../store/modeles.ts';
import type { ReglagesRouteur } from '../store/modeles.ts';
import type { LigneOmbre } from '../store/ombre-humain.ts';
import type { LigneSimulation } from '../store/simulations.ts';
import * as s from '../store/schema.ts';
import { routesOmbre } from '../store/schema-ombre.ts';
import { CLE_PLAFOND_COUT, enregistrerAppel } from '../store/appels-ia.ts';
import { creerInformation, depotBase, semerFichesGenerales } from '../store/connaissance.ts';
import { FICHES_SANTE } from '../core/connaissance-sante.ts';
import {
  MARQUEUR_OMBRE, REJEU_COMPLET_MARQUE, depsReelles, executerOmbre, faitsRedactionDates, lectureFuturlogUnique, lireOptionsOmbre, stockageOmbre,
} from './ombre-humain.ts';
import type { CibleOmbre, DepsOmbre, OptionsOmbre } from './ombre-humain.ts';
import { CLE_FILS_REJOUES, OMBRE_FILS_DEPART, OMBRE_FILS_MAX, simulationsDeFils } from '../store/ombre-fils.ts';
import { etatsSimules } from '../store/simulations.ts';
import { ETAT_SIMULE_VIDE } from './entree.ts';
import type { EtatSimule } from './entree.ts';
import { parametresDesReglages, versionDuRouteur } from './passage.ts';
import type { Sources } from './passage.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const BOITE = 'sav@browx.example';
const CLIENTE = 'cliente@exemple.test';
const MAINTENANT = new Date('2026-11-10T10:00:00Z');
// Chaîne : aucun nombre dans les options, le job lit le réglage (doublure : `fils`, par défaut la valeur de départ du réglage).
const CHAINE: OptionsOmbre = { jours: 3, max: null, maxSimulations: null, source: 'chaine' };

const msg = (p: Partial<Omit<MessageGmail, 'de' | 'date'>> & { de?: string; date?: string }): MessageGmail => ({
  id: p.id ?? 'm', labelIds: [], date: Date.parse(p.date ?? '2026-11-10T07:00:00Z'), entetes: p.entetes ?? {},
  de: { nom: 'Cliente Test', adresse: p.de ?? CLIENTE }, repondreA: null, a: [], objet: p.objet ?? 'Ma commande',
  texte: p.texte ?? 'Bonjour, indiqué livré mais je n\'ai rien reçu.', piecesJointes: false,
});
const client = (id: string, date = '2026-11-10T07:00:00Z'): MessageGmail => ({ ...msg({ id, date }), entetes: { 'message-id': `<${id}@exemple.test>` } });
const equipe = (id: string, date = '2026-11-10T08:00:00Z'): MessageGmail => msg({ id, de: BOITE, date, texte: 'Bonjour, nous regardons avec le transporteur.' });
// Fil client puis réponse de l'équipe : la décision réelle est fil_humain ; coupé avant la réponse, le routeur choisit T6 (modele_brow_x).
const repondu = (id: string): FilGmail => ({ id, messages: [client(`${id}-c1`), equipe(`${id}-e1`)] });

const nonRecu: SortieClassifieur = {
  intention: 'livre_non_recu', sousType: null, numero: null, langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false,
  signaux: [], articlesCites: [], passages: ['indiqué livré mais je n\'ai rien reçu'], raisonSociale: null,
};
const usage = { inputTokens: 100, outputTokens: 20, cacheCreationTokens: 0, cacheReadTokens: 50 };
// TOUT-HAIKU-1219 : rédacteur, base, juge et lecture de pièce partagent le même modèle (Haiku 5.5) ; les doublures de client Claude les distinguent par la
// consigne système du juge (SYSTEME_JUGE, « Tu relis… ») et par le bloc image ou document de la pièce.
const estJuge = (p: { system?: unknown }): boolean => String((p.system as { text?: unknown }[] | undefined)?.[0]?.text ?? '').startsWith('Tu relis, pour le service');
const estPiece = (p: { messages?: unknown }): boolean => /"type":"(image|document)"/.test(JSON.stringify(p.messages ?? ''));
const ok = (sortie: SortieClassifieur): ResultatClassifieur => ({ ok: true, modele: 'faux', sortie, usage });
const echec = (drapeaux: { transitoire?: boolean; fatale?: boolean }, motif: 'api' | 'refus' = 'api'): ResultatClassifieur => ({
  ok: false, modele: 'faux', usage, erreur: { motif, detail: 'doublure', transitoire: drapeaux.transitoire ?? false, fatale: drapeaux.fatale ?? false },
});
const commande: CommandeShopify = {
  numero: '#15400', email: CLIENTE, creeeLe: '2026-11-02T10:00:00Z', annuleeLe: null, statutExpedition: 'FULFILLED', remboursement: false,
  articleRembourse: false, statutsRetours: [], codePostal: '75001', raisonSociale: null, prenom: 'Prénom', lignes: ['Produit fictif'],
};
const expedition: ExpeditionFuturlog = {
  numero: '#15400', etat: 'Expédiée', codeEtat: 40, lignesCommande: null,
  colis: [{ transporteur: 'CPR_STD', numeroSuivi: 'S1', urlSuivi: null, dateExpedition: '2026-11-03', etat: null, codeEtat: 40, lignes: null }],
};

const RANG_1 = { rang: 1, reponseId: null, reponseLe: null, contexteEquipeRetire: false, fil: { id: 'f', messages: [] } };

let nCible = 0;
const cible = (filId: string, messageGmail = `${filId}-c1`): CibleOmbre => ({ decisionId: ++nCible, filId, messageGmail, versionRouteur: 'routeur-reel' });

// Sources doublées, chaque méthode comptée ; `attente` : appelée au premier classifieur (test du verrou rendu).
function sourcesFaux(fils: Record<string, FilGmail>, classifier: () => ResultatClassifieur = () => ok(nonRecu), attente?: () => Promise<void>) {
  const appels: Record<string, number> = {};
  const lus: string[] = [];
  const compter = (nom: string) => { appels[nom] = (appels[nom] ?? 0) + 1; };
  const classer = async (): Promise<ResultatClassifieur> => {
    compter('classifier');
    if (attente) await attente();
    return classifier();
  };
  const sources: Sources = {
    listerFils: async () => { compter('listerFils'); return Object.keys(fils).map((id) => ({ id, historyId: null })); },
    lireFil: async (id) => { compter('lireFil'); lus.push(id); if (fils[id] === undefined) throw new Error('fil illisible'); return fils[id]; },
    lireExpeditions: async () => { compter('lireExpeditions'); return [expedition]; },
    commandeParNom: async (nom) => { compter('commandeParNom'); return nom === '#15400' ? commande : null; },
    commandesDuClient: async () => { compter('commandesDuClient'); return []; },
    classifierA: classer,
    classifierB: classer,
    suiviDeCommande: async () => { compter('suiviDeCommande'); return null; },
  };
  return { sources, appels, lus };
}

interface Faux {
  deps: DepsOmbre;
  ordre: string[];
  lignes: LigneOmbre[];
  simulations: LigneSimulation[];
  demarres: Record<string, number>[];
  clotures: { id: number; bilan: BilanPassage }[];
  journal: string[];
  essais: number[][];
  src: ReturnType<typeof sourcesFaux>;
}
function faux(cibles: CibleOmbre[], fils: Record<string, FilGmail>, o: {
  classifier?: () => ResultatClassifieur; ouvert?: boolean; arret?: boolean; table?: boolean; verrou?: boolean; verrouOmbre?: boolean; observations?: Observation[];
  fils?: number | Error; clore?: () => Promise<void>; rangsFaits?: number[]; ouvertes?: Map<number, Date>; eligibles?: number; fermees?: [number, string | null][]; etats?: [number, EtatSimule | null][];
} = {}): Faux {
  const ordre: string[] = [];
  const lignes: LigneOmbre[] = [];
  const simulations: LigneSimulation[] = [];
  const demarres: Record<string, number>[] = [];
  const clotures: Faux['clotures'] = [];
  const journal: string[] = [];
  const essais: number[][] = [];
  const src = sourcesFaux(fils, o.classifier);
  const note = <T>(nom: string, v: T) => async (): Promise<T> => { ordre.push(nom); return v; };
  const deps: DepsOmbre = {
    boite: BOITE,
    arretActif: note('arret', o.arret ?? false),
    tablePresente: note('table', o.table ?? true),
    ombreOuverte: note('ouvert', o.ouvert ?? true),
    filsParPassage: async () => { if (o.fils instanceof Error) throw o.fils; return o.fils ?? OMBRE_FILS_DEPART; },
    cibles: async () => { ordre.push('cibles'); return cibles; }, // ignore la limite : le plafond doit tenir dans executerOmbre
    version: note('version', 'routeur-ombre'),
    noterEssais: async (ids) => { ordre.push('essais'); essais.push(ids); },
    verrouillerOmbre: note('verrouOmbre', o.verrouOmbre ?? true),
    deverrouillerOmbre: note('deverrouOmbre', true),
    verrouiller: note('verrouiller', o.verrou ?? true),
    deverrouiller: note('deverrouiller', true),
    demarrer: async (comptes) => { ordre.push('demarrer'); demarres.push(comptes); return 41; },
    clore: async (id, bilan) => { ordre.push('clore'); clotures.push({ id, bilan }); await o.clore?.(); },
    sources: async () => { ordre.push('sources'); return src.sources; },
    lireObservations: async () => o.observations ?? [],
    rangsSimules: async () => new Set(o.rangsFaits ?? []),
    // Rangs déjà écrits : par défaut, un état vide (rien envoyé) ; `etats` pose un état précis, ou null (ligne sans état, d'avant la migration 0040).
    etatsSimules: async () => new Map<number, EtatSimule | null>(o.etats ?? (o.rangsFaits ?? []).map((r): [number, EtatSimule | null] => [r, ETAT_SIMULE_VIDE])),
    rangsOuverts: async () => o.ouvertes ?? new Map(),
    fermerRangOuvert: async (_f, _v, rang, r) => { o.fermees?.push([rang, r.id]); return true; },
    ...(o.eligibles === undefined ? {} : { compterCibles: async () => o.eligibles! }),
    ecrireSimulation: async (ligne) => { simulations.push(ligne); return true; },
    ecrire: async (ligne) => { lignes.push(ligne); return true; },
    maintenant: () => MAINTENANT,
    journal: (l) => journal.push(l),
  };
  return { deps, ordre, lignes, simulations, demarres, clotures, journal, essais, src };
}

describe('lectureFuturlogUnique : GetOrderErrors (R10a)', () => {
  it('lu une seule fois pour toutes les cibles ; absent de la source de base : toujours absent', async () => {
    let lectures = 0;
    const base = { lireExpeditions: async () => [], lireErreursCommandes: async () => (lectures++, new Set(['#1'])) } as unknown as Parameters<typeof lectureFuturlogUnique>[0];
    const u = lectureFuturlogUnique(base);
    const [a, b] = await Promise.all([u.lireErreursCommandes!(), u.lireErreursCommandes!()]);
    assert.deepEqual([lectures, [...a!], [...b!]], [1, ['#1'], ['#1']]);
    assert.equal(lectureFuturlogUnique({ lireExpeditions: async () => [] } as unknown as Parameters<typeof lectureFuturlogUnique>[0]).lireErreursCommandes, undefined);
  });
});

describe('executerOmbre sur doublures (vrai executerPassage en rejeu)', () => {
  it('a. fil client puis réponse de l\'équipe : ombre = modele_brow_x T6, même message, réponse de l\'équipe relevée (id et date), version de l\'ombre sans suffixe', async () => {
    const c = cible('a');
    const f = faux([c], { a: repondu('a') });
    const r = await executerOmbre(f.deps, CHAINE);
    assert.equal(r.issue, 'fait');
    assert.equal(f.lignes.length, 1);
    const l = f.lignes[0]!;
    assert.deepEqual([l.decisionId, l.filId, l.messageGmail, l.memeMessage, l.route, l.codeMessage, l.flux], [c.decisionId, 'a', 'a-c1', true, 'modele_brow_x', 'T6', 'flux_4']);
    assert.deepEqual([l.reponseEquipeGmailId, l.reponseEquipeLe?.toISOString()], ['a-e1', '2026-11-10T08:00:00.000Z']);
    assert.deepEqual([l.versionDecision, l.versionOmbre, l.passageId, l.source, l.sansClassifieur], ['routeur-reel', 'routeur-ombre', 41, 'chaine', false]);
    assert.deepEqual([l.intentionA, l.intentionB, l.tokensEntree, l.tokensSortie], ['livre_non_recu', 'livre_non_recu', 300, 40]);
    assert.equal(r.comptes.erreur_lecture, undefined, 'aucune méthode interdite du stockage n\'a été atteinte');
    assert.deepEqual([r.comptes.rejeu, r.comptes.ombre_humain, r.comptes.lignes_ombre], [1, 1, 1]);
  });

  it('b. l\'équipe ouvre le fil : la coupe garde HUMAIN, exception fil_humain, aucun appel de classifieur', async () => {
    const f = faux([cible('b', 'b-c1')], { b: { id: 'b', messages: [equipe('b-e0', '2026-11-10T06:00:00Z'), client('b-c1')] } });
    await executerOmbre(f.deps, CHAINE);
    assert.equal(f.src.appels.classifier, undefined);
    assert.deepEqual(f.lignes.map((l) => [l.route, l.motif, l.sansClassifieur, l.reponseEquipeGmailId, l.memeMessage]), [['exception', 'fil_humain', true, null, true]]);
  });

  it('c. la cliente réécrit après la réponse : l\'ombre décide le premier message, meme_message faux', async () => {
    const fil: FilGmail = { id: 'c', messages: [client('c-c1'), equipe('c-e1'), client('c-c2', '2026-11-10T09:00:00Z')] };
    const f = faux([cible('c', 'c-c2')], { c: fil });
    await executerOmbre(f.deps, CHAINE);
    assert.deepEqual(f.lignes.map((l) => [l.messageGmail, l.memeMessage, l.reponseEquipeGmailId]), [['c-c1', false, 'c-e1']]);
  });

  it('d. classifieur : transitoire = aucune ligne (retenté) ; définitif = ligne classification_absente ; fatal = passage en échec, aucune ligne, sans lever', async () => {
    const t = faux([cible('t')], { t: repondu('t') }, { classifier: () => echec({ transitoire: true }) });
    const rt = await executerOmbre(t.deps, CHAINE);
    assert.deepEqual([t.lignes.length, rt.comptes.classification_reportee, t.clotures[0]!.bilan.statut], [0, 1, 'echec']);

    const d = faux([cible('d')], { d: repondu('d') }, { classifier: () => echec({}, 'refus') });
    await executerOmbre(d.deps, CHAINE);
    assert.deepEqual(d.lignes.map((l) => [l.route, l.motif, l.sansClassifieur]), [['exception', 'classification_absente', false]]);

    const x = faux([cible('x')], { x: repondu('x') }, { classifier: () => echec({ fatale: true }) });
    const rx = await executerOmbre(x.deps, CHAINE);
    assert.equal(rx.issue, 'echec');
    assert.equal(x.lignes.length, 0);
    assert.equal(x.clotures.length, 1);
    assert.equal(x.clotures[0]!.bilan.statut, 'echec');
    assert.match(String((x.clotures[0]!.bilan.erreur as Error).name), /ErreurArret/);
    assert.equal(x.clotures[0]!.bilan.comptes!.rejeu, 1, 'marqueur rejeu gardé à la clôture en échec');
  });

  it(`e. réglage ${CLE_FILS_REJOUES} à sa valeur de départ (${OMBRE_FILS_DEPART}) : 7 cibles, les 6 plus anciennes seulement`, async () => {
    const ids = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7'];
    const f = faux(ids.map((id) => cible(id)), Object.fromEntries(ids.map((id) => [id, repondu(id)])));
    await executerOmbre(f.deps, CHAINE);
    assert.deepEqual([...f.src.lus].sort(), ids.slice(0, 6));
    assert.equal(f.lignes.length, 6);
    assert.equal(f.src.appels.lireExpeditions, 1, 'Futurlog lu une fois pour les six appels d\'executerPassage');
    assert.deepEqual(f.essais, f.lignes.map((l) => [l.decisionId]), 'une tentative par cible, notée juste avant son calcul');
    assert.deepEqual(f.ordre.slice(f.ordre.indexOf('demarrer')), ['demarrer', 'deverrouiller', 'sources', ...Array(6).fill('essais'), 'clore', 'deverrouOmbre']);
  });

  it('lot R1 : faits lus à la date du message rejoué ; un état Futurlog né après le message est retiré, un fait non daté est noté (comptes par code)', async () => {
    const obs = (etatDepuis: string, etatAvantVuLe: string | null = null): Observation => ({ commande: '#15400', etat: 40, colise: true, premiereVue: new Date('2026-11-03T00:00:00Z'), derniereVue: new Date('2026-11-12T00:00:00Z'), etatDepuis: new Date(etatDepuis), coliseDepuis: null, etatAvantVuLe: etatAvantVuLe === null ? null : new Date(etatAvantVuLe), livreeVueLe: null });
    // REJEU-MASQUES-FENETRE : le fil cite #15400, sa commande est lue par la décision ; un masque n'est posé que pour un n° consulté.
    // Expéditeur authentifié (sinon exception non_authentifie, exclusion dure) ; statut FULFILLED daté par son expédition créée le 3 (REJEU-FAITS-DATES-1126).
    const auth = { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' };
    const cite = (id: string): FilGmail => ({ id, messages: [{ ...client(`${id}-c1`), texte: 'Bonjour, ma commande #15400 indiquée livrée, je n\'ai rien reçu.', entetes: { 'message-id': `<${id}-c1@exemple.test>`, ...auth } }, equipe(`${id}-e1`)] });
    const fauxCite = (o: Parameters<typeof faux>[2]) => {
      const f = faux([cible('a')], { a: cite('a') }, o);
      f.src.sources.commandeParNom = async (nom) => (nom === '#15400' ? { ...commande, expeditionsCreeesLe: [{ creeeLe: '2026-11-03T15:00:00Z', annulee: false }] } : null);
      return f;
    };
    const sansDate = (f: Faux) => { f.src.sources.lireExpeditions = async () => [{ ...expedition, colis: [{ ...expedition.colis[0]!, dateExpedition: null }] }]; return f; };
    // Ancien état encore vu après le message (etatAvantVuLe) : l'état courant est né après lui, retiré.
    const apres = fauxCite({ observations: [obs('2026-11-10T09:00:00Z', '2026-11-10T08:00:00Z')] });
    const ra = await executerOmbre(apres.deps, CHAINE);
    assert.deepEqual([ra.comptes.ombre_fait_masque_futurlog_posterieur, ra.comptes.ombre_rangs_faits_masques], [1, 1]);
    assert.deepEqual(apres.simulations.map((x) => [x.faitsMasques, x.exclusionDure]), [[['futurlog_posterieur'], undefined]], 'lot R3 : masques du rang écrits avec la simulation ; route non exception : aucune exclusion dure');
    // Fil sans n° ni commande de la cliente : l'expédition de la fenêtre n'est pas consultée, aucun masque Futurlog.
    const horsFil = faux([cible('a')], { a: repondu('a') }, { observations: [obs('2026-11-10T09:00:00Z', '2026-11-10T08:00:00Z')] });
    const rh = await executerOmbre(horsFil.deps, CHAINE);
    assert.deepEqual([rh.comptes.ombre_fait_masque_futurlog_posterieur, rh.comptes.ombre_rangs_faits_masques, horsFil.simulations.map((x) => x.faitsMasques)], [undefined, undefined, [[]]]);
    const avant = fauxCite({ observations: [obs('2026-11-05T09:00:00Z')] });
    const rb = await executerOmbre(avant.deps, CHAINE);
    assert.deepEqual(avant.simulations.map((x) => x.faitsMasques), [[]], 'aucun fait masqué : liste vide écrite (relevé fait), jamais null');
    assert.equal(rb.comptes.ombre_fait_masque_futurlog_posterieur, undefined, 'état daté avant le message : gardé');
    // Première vue après le message sans état précédent vu (le passage qui a traité le message) : gardé et noté non daté, jamais retiré.
    // Sans ShippingDate, rien ne date l'état (REJEU-FAITS-DATES-1126) ; avec une ShippingDate antérieure au jour du message, l'état 40 était déjà celui de t.
    const premiere = sansDate(fauxCite({ observations: [obs('2026-11-10T09:00:00Z')] }));
    const rc = await executerOmbre(premiere.deps, CHAINE);
    assert.deepEqual([rc.comptes.ombre_fait_masque_futurlog_posterieur, rc.comptes.ombre_fait_masque_futurlog_non_date], [undefined, 1]);
    const datee = fauxCite({ observations: [obs('2026-11-10T09:00:00Z')] });
    const rd = await executerOmbre(datee.deps, CHAINE);
    assert.deepEqual([rd.comptes.ombre_fait_masque_futurlog_non_date, datee.simulations.map((x) => x.faitsMasques)], [undefined, [[]]], 'ShippingDate du 3, message du 10 : 40 à t');
  });

  it('e1. comptes du passage d\'ombre : cumulés sur les six appels (décisions, appels, tokens), sauf la lecture Futurlog unique (gardée une fois)', async () => {
    const ids = ['k1', 'k2', 'k3', 'k4', 'k5', 'k6'];
    const f = faux(ids.map((id) => cible(id)), Object.fromEntries(ids.map((id) => [id, repondu(id)])));
    const r = await executerOmbre(f.deps, CHAINE);
    assert.deepEqual([r.comptes.decisions, r.comptes.appels_classifieur, r.comptes.tokens_entree, r.comptes.commandes_futurlog, r.comptes.lignes_ombre, r.comptes.rejeu, r.comptes.jours],
      [6, 12, 6 * 300, 1, 6, 1, 1]);
  });

  it('e2. lot de 1 : deux fils de la même cliente, même intention, sans n° : chacun jugé seul, aucun doublon ; mêmes lignes qu\'en deux exécutions', async () => {
    const ensemble = faux([cible('p'), cible('q')], { p: repondu('p'), q: repondu('q') });
    await executerOmbre(ensemble.deps, CHAINE);
    const seuls = [];
    for (const id of ['p', 'q']) {
      const f = faux([cible(id)], { [id]: repondu(id) });
      await executerOmbre(f.deps, CHAINE);
      seuls.push(...f.lignes);
    }
    const vue = (ls: LigneOmbre[]) => ls.map((l) => [l.filId, l.route, l.codeMessage, l.motif, l.regle]);
    assert.deepEqual(vue(ensemble.lignes), vue(seuls));
    assert.deepEqual(ensemble.lignes.map((l) => l.motif.startsWith('doublon')), [false, false]);
  });

  it('e3. erreur fatale à la deuxième cible : la première calculée, la deuxième comptée, la troisième jamais atteinte ne perd aucune tentative', async () => {
    let n = 0;
    const [c1, c2, c3] = [cible('x1'), cible('x2'), cible('x3')];
    const x = faux([c1, c2, c3], { x1: repondu('x1'), x2: repondu('x2'), x3: repondu('x3') }, { classifier: () => (++n > 2 ? echec({ fatale: true }) : ok(nonRecu)) });
    await executerOmbre(x.deps, CHAINE);
    assert.deepEqual(x.essais, [[c1.decisionId], [c2.decisionId]]);
    assert.deepEqual(x.lignes.map((l) => l.decisionId), [c1.decisionId]);
    assert.equal(x.clotures[0]!.bilan.statut, 'echec');
    assert.equal(x.ordre.at(-1), 'deverrouOmbre', 'verrou de l\'ombre rendu même après l\'échec');
  });

  // Trois échanges : la cliente écrit, l'équipe répond, trois fois. Une simulation par réponse de l'équipe, chacune au moment juste avant elle.
  const echanges = (id: string): FilGmail => ({
    id, messages: [
      client(`${id}-c1`, '2026-11-10T07:00:00Z'), equipe(`${id}-e1`, '2026-11-10T08:00:00Z'), client(`${id}-c2`, '2026-11-10T09:00:00Z'),
      equipe(`${id}-e2`, '2026-11-10T09:30:00Z'), client(`${id}-c3`, '2026-11-10T09:40:00Z'), equipe(`${id}-e3`, '2026-11-10T09:50:00Z'),
    ],
  });

  it('r1. réglage à 70 : 70 conversations rejouées et 140 simulations au plus (deux par conversation), les plus anciennes d\'abord, le reste laissé et compté', async () => {
    const ids = Array.from({ length: 80 }, (_, i) => `g${i + 1}`);
    const f = faux(ids.map((id) => cible(id)), Object.fromEntries(ids.map((id) => [id, echanges(id)])), { fils: 70, eligibles: 80 });
    await executerOmbre(f.deps, CHAINE);
    const c = f.clotures[0]!.bilan.comptes!;
    assert.deepEqual([c.cibles, c.cibles_laissees, f.simulations.length], [70, 10, simulationsDeFils(70)]);
    assert.ok(f.simulations.every((x) => ids.slice(0, 70).includes(x.filId)), 'aucune des 10 dernières n\'est rejouée');
    const g = faux(ids.map((id) => cible(id)), Object.fromEntries(ids.map((id) => [id, repondu(id)])), { fils: 70 });
    await executerOmbre(g.deps, CHAINE);
    assert.equal(g.lignes.length, 70, '70 conversations de une réponse : 70 lignes, pas 6');
  });

  it(`r2. réglage ${CLE_FILS_REJOUES} illisible ou lecture en échec : l'exécution s'arrête avec une erreur claire, avant tout verrou, passage et appel externe, jamais sur un nombre caché`, async () => {
    for (const e of [new Error('ombre_fils_par_passage : valeur invalide'), new Error('connexion perdue')]) {
      const f = faux([cible('a')], { a: repondu('a') }, { fils: e });
      await assert.rejects(executerOmbre(f.deps, CHAINE), /ombre : réglage ombre_fils_par_passage illisible ou lecture en échec, exécution arrêtée/);
      assert.equal(f.demarres.length, 0);
      assert.equal(f.ordre.includes('verrouOmbre'), false, 'aucun verrou pris');
      assert.equal(f.src.appels.lireExpeditions ?? 0, 0);
      assert.match(f.journal.join('\n'), /réglage ombre_fils_par_passage illisible ou lecture en échec .*exécution arrêtée/);
    }
  });

  it('r3. le réglage n\'est lu qu\'en chaîne et seulement si la chaîne tourne : rattrapage et chaîne coupée ne le lisent pas', async () => {
    const r = faux([cible('a')], { a: repondu('a') }, { fils: new Error('ne doit pas être lu') });
    assert.equal((await executerOmbre(r.deps, { jours: 30, max: 5, maxSimulations: 10, source: 'rattrapage' })).issue, 'fait');
    const c = faux([cible('a')], { a: repondu('a') }, { fils: new Error('ne doit pas être lu'), ouvert: false });
    assert.equal((await executerOmbre(c.deps, CHAINE)).issue, 'coupe');
  });

  it('s1. une simulation par réponse de l\'équipe : trois rangs, message décidé distinct, réponse et date de chaque rang, contexte retiré dès le rang 2 ; routes_ombre : le rang 1 seul', async () => {
    const f = faux([cible('a')], { a: echanges('a') });
    const r = await executerOmbre(f.deps, CHAINE);
    assert.equal(r.issue, 'fait');
    assert.deepEqual(f.simulations.map((x) => [x.rang, x.messageGmail, x.reponseEquipeGmailId, x.contexteEquipeRetire]), [
      [1, 'a-c1', 'a-e1', false], [2, 'a-c2', 'a-e2', true], [3, 'a-c3', 'a-e3', true],
    ]);
    assert.deepEqual(f.simulations.map((x) => x.reponseEquipeLe?.toISOString()), ['2026-11-10T08:00:00.000Z', '2026-11-10T09:30:00.000Z', '2026-11-10T09:50:00.000Z']);
    assert.deepEqual(f.simulations.map((x) => x.messageLe?.toISOString()), ['2026-11-10T07:00:00.000Z', '2026-11-10T09:00:00.000Z', '2026-11-10T09:40:00.000Z']);
    // Rejeu chaîné (lot 3, tranche 1) : le rang 1 envoie T6 (simulé) ; les rangs 2 et 3 sont rejoués DANS CET ÉTAT, jamais un second envoi. Avant la tranche 1,
    // les trois rangs sortaient en T6. Lot L1 (D-C3) : T6 met la conversation en attente du n° ; la réponse du rang 2 est lue comme la réponse à T6
    // (reprise, sans n° ni pièce : exception `sans_numero_ni_piece`), le rang 3 suit une conversation déjà passée à l'équipe : `reponse_apres_modele`.
    assert.deepEqual(f.simulations.map((x) => [x.route, x.codeMessage]), [['modele_brow_x', 'T6'], ['exception', null], ['exception', null]]);
    assert.deepEqual(f.simulations.slice(1).map((x) => x.motif), ['sans_numero_ni_piece', 'reponse_apres_modele']);
    for (const x of f.simulations) {
      assert.deepEqual([x.versionOmbre, x.source, x.decisionId], ['routeur-ombre', 'chaine', 1 + (nCible - 1)]);
      assert.equal(typeof x.etape, 'string');
      assert.equal(x.texteInattendu, null, 'fil sans pièce jointe : la sous-raison du texte n\'est jamais écrite');
    }
    assert.deepEqual(f.lignes.map((x) => x.messageGmail), ['a-c1'], 'routes_ombre : première lecture seulement');
    const comptes = f.clotures[0]!.bilan.comptes!;
    assert.deepEqual([comptes.simulations, comptes.lignes_ombre, comptes.rangs_neufs, comptes.fils_lus], [3, 1, 3, 1]);
    assert.equal(f.src.appels.lireFil, 1, 'Gmail lu une seule fois par fil, pas une fois par rang');
  });

  // --- Lot 3, tranche 1 : rejeu chaîné et mesure honnête ---
  it('s1a. un rang 2 qui suit un modèle simulé n\'est plus routé comme une demande neuve : réponse à T6 (sans_numero_ni_piece), puis reponse_apres_modele une fois à l\'équipe ; état du rang 1 gardé (T6 envoyé, un message sortant)', async () => {
    const f = faux([cible('a')], { a: echanges('a') });
    await executerOmbre(f.deps, CHAINE);
    const [r1, r2, r3] = f.simulations;
    assert.deepEqual([r1!.route, r1!.codeMessage], ['modele_brow_x', 'T6']);
    // Rang 2 : réponse à T6 sans n° ni pièce (reprise, L1), exception `sans_numero_ni_piece` ; rang 3 : conversation déjà à l'équipe, `reponse_apres_modele`
    // (le routeur sort avant A et B à cette étape, core/route.ts : les vetos ne sont rejoués qu'en tranche 2).
    assert.deepEqual([r2!.route, r2!.motif, r2!.etape], ['exception', 'sans_numero_ni_piece', 'r3_numero']);
    assert.deepEqual([r3!.route, r3!.motif, r3!.etape, r3!.sansClassifieur], ['exception', 'reponse_apres_modele', 'reponse_apres_modele', true]);
    // Tranche 3c : la conversation simulée suit l'état d'un rang à l'autre. Lot L1 (D-C3) : T6 demande le n°, la conversation attend la cliente.
    const envois = { modeleDejaEnvoye: 'T6', messagesSortants: 1, envois: [{ code: 'T6', le: '2026-11-10T07:00:00.000Z' }], ticketF1: null };
    const attente = { etape: 'attente_numero', attenteDe: 'cliente', modeleAttendu: 'T6', demandeLe: '2026-11-10T07:00:00.000Z', echeanceLe: '2026-11-17T07:00:00.000Z', relances: 0, gelee: false, reclamationDepuis: null };
    assert.deepEqual(r1!.etatSimule, { conversation: attente, ...envois });
    // Rang 2 (exception, rien envoyé) : la réponse à T6 passe à l'équipe, datée du message du rang 2 ; la reprise (D-C2) ne vaut que si la route du jour
    // envoie. Rang 3 : déjà à l'équipe, inchangé. Les envois restent ceux du rang 1 (un seul message sortant).
    const equipe = { ...attente, etape: 'equipe', attenteDe: 'equipe', modeleAttendu: null, demandeLe: '2026-11-10T09:00:00.000Z', echeanceLe: null };
    assert.deepEqual(r2!.etatSimule, { conversation: equipe, ...envois }, 'rien envoyé au rang 2 : seuls la conversation change, jamais les envois');
    assert.deepEqual(r3!.etatSimule, r2!.etatSimule);
  });

  it('s1b. aucun second envoi simulé dans un même fil : un seul rang envoie, quel que soit le nombre de rangs', async () => {
    const f = faux([cible('a')], { a: echanges('a') });
    await executerOmbre(f.deps, CHAINE);
    assert.equal(f.simulations.filter((x) => x.route === 'modele_brow_x' && x.codeMessage !== null).length, 1);
    assert.equal(f.simulations.reduce((n, x) => n + (x.etatSimule?.messagesSortants ?? 0), 0), 3, 'état constant à 1 sur trois rangs, jamais 2');
    assert.ok(f.simulations.every((x) => (x.etatSimule?.messagesSortants ?? 0) === 1));
  });

  it('s1c. rang > 1 sans état précédent (ligne d\'avant la migration 0040 ou rang manquant) : jamais rejoué comme une demande neuve, aucun appel, compté', async () => {
    const f = faux([cible('a')], { a: echanges('a') }, { rangsFaits: [1], etats: [[1, null]] });
    const r = await executerOmbre(f.deps, CHAINE);
    assert.deepEqual(f.simulations, []);
    assert.equal(f.src.appels.classifier ?? 0, 0);
    assert.deepEqual([r.comptes.rangs_sans_etat_precedent, r.comptes.rangs_neufs ?? 0], [2, 0]);
    // Même cas, le rang 1 de la même exécution fournit l'état au rang 2 : rien n'est sauté.
    const g = faux([cible('b')], { b: echanges('b') });
    const rg = await executerOmbre(g.deps, CHAINE);
    assert.equal(rg.comptes.rangs_sans_etat_precedent ?? 0, 0);
    assert.equal(g.simulations.length, 3);
  });

  it('s1d. le rang 2 repart de l\'état STOCKÉ du rang 1 (autre exécution) : T6 déjà envoyé, donc reponse_apres_modele ; l\'état vide donnerait un second T6', async () => {
    const etat: EtatSimule = { modeleDejaEnvoye: 'T6', messagesSortants: 1, envois: [{ code: 'T6', le: '2026-11-10T07:00:00.000Z' }], ticketF1: null };
    const f = faux([cible('a')], { a: echanges('a') }, { rangsFaits: [1], etats: [[1, etat]] });
    await executerOmbre(f.deps, CHAINE);
    assert.deepEqual(f.simulations.map((x) => [x.rang, x.route, x.motif]), [[2, 'exception', 'reponse_apres_modele'], [3, 'exception', 'reponse_apres_modele']]);
    const vide = faux([cible('b')], { b: echanges('b') }, { rangsFaits: [1], etats: [[1, ETAT_SIMULE_VIDE]] });
    await executerOmbre(vide.deps, CHAINE);
    assert.deepEqual(vide.simulations.map((x) => [x.rang, x.route, x.codeMessage]), [[2, 'modele_brow_x', 'T6'], [3, 'exception', null]], 'état vide : un second T6 serait simulé, d\'où la garde');
  });

  it('s1e. fait modifiable non daté : commande lue et message de plus d\'un jour avant le calcul = faits_non_dates ; moins d\'un jour, ou aucun fait lu : faux', async () => {
    const avecCommande: FilGmail = { id: 'k', messages: [{ ...client('k-c1'), texte: 'Bonjour, ma commande #15400 indiquée livrée, je n\'ai rien reçu.' }, equipe('k-e1')] };
    const frais = faux([cible('k')], { k: avecCommande });
    await executerOmbre(frais.deps, CHAINE);
    assert.equal(frais.simulations[0]!.faitsNonDates, false, 'message de 3 h avant le calcul : daté');
    const vieux = faux([cible('k')], { k: avecCommande });
    await executerOmbre({ ...vieux.deps, maintenant: () => new Date('2026-11-12T07:00:01Z') }, CHAINE);
    assert.equal(vieux.simulations[0]!.faitsNonDates, true, '48 h : non daté');
    const sansFait = faux([cible('a')], { a: repondu('a') });
    await executerOmbre({ ...sansFait.deps, maintenant: () => new Date('2026-11-14T07:00:00Z') }, CHAINE);
    assert.equal(sansFait.simulations[0]!.faitsNonDates, true, 'revue : lecture Shopify aboutie mais vide, message ancien : non daté (la fenêtre de 60 jours part du calcul)');
    const recent = faux([cible('a')], { a: repondu('a') });
    await executerOmbre(recent.deps, CHAINE);
    assert.equal(recent.simulations[0]!.faitsNonDates, false, 'lecture vide, message de moins d\'un jour : daté');
  });

  it('s2. seuls les rangs manquants sont calculés (rang 1 déjà simulé à cette version : rangs 2 et 3, deux fois plus tôt aucun appel refait)', async () => {
    const f = faux([cible('a')], { a: echanges('a') }, { rangsFaits: [1] });
    await executerOmbre(f.deps, CHAINE);
    assert.deepEqual(f.simulations.map((x) => x.rang), [2, 3]);
    assert.deepEqual(f.lignes, [], 'routes_ombre : le rang 1 n\'est pas recalculé');
    const tout = faux([cible('b')], { b: echanges('b') }, { rangsFaits: [1, 2, 3] });
    const r = await executerOmbre(tout.deps, CHAINE);
    assert.deepEqual([tout.simulations.length, tout.src.appels.classifier ?? 0], [0, 0]);
    assert.equal(r.issue, 'fait');
  });

  it('s2b. cible élargie (fil devenu HUMAIN, première décision autre) : simulations écrites, jamais routes_ombre ; une cible d\'origine écrit toujours les deux', async () => {
    const large = { ...cible('a'), etendue: true };
    const f = faux([large, cible('b')], { a: repondu('a'), b: repondu('b') });
    await executerOmbre(f.deps, CHAINE);
    assert.deepEqual(f.simulations.map((x) => `${x.filId}${x.rang}`), ['a1', 'b1']);
    assert.deepEqual(f.lignes.map((x) => x.filId), ['b'], 'routes_ombre : la cible d\'origine seulement (la mesure de la première lecture reste fil_humain)');
    assert.equal(f.clotures[0]!.bilan.comptes!.cibles_elargies, 1);
  });

  it('s2b2. cible élargie sans réponse de l\'équipe dans Gmail (prise de main depuis l\'application) : aucune ligne, aucun appel, comptée ; une cible d\'origine sans réponse écrit toujours son rang 1', async () => {
    const seule = (id: string): FilGmail => ({ id, messages: [client(`${id}-c1`)] });
    const f = faux([{ ...cible('a'), etendue: true }, cible('b')], { a: seule('a'), b: seule('b') });
    const r = await executerOmbre(f.deps, CHAINE);
    assert.deepEqual(f.simulations.map((x) => `${x.filId}${x.rang}`), ['b1'], 'la cible élargie n\'écrit rien ; la cible fil_humain garde sa ligne (R11 a)');
    assert.equal(r.comptes.elargies_sans_reponse, 1);
    assert.equal(f.essais.length, 2, 'la tentative de la cible élargie sautée reste comptée (espacement et plafond de requeteCiblesOmbre)');
    // L'équipe a répondu ensuite dans Gmail : la même cible élargie est simulée, rang 1 avec sa réponse.
    const g = faux([{ ...cible('c'), etendue: true }], { c: repondu('c') });
    await executerOmbre(g.deps, CHAINE);
    assert.deepEqual(g.simulations.map((x) => [x.filId, x.rang, x.reponseEquipeGmailId]), [['c', 1, 'c-e1']]);
  });

  it('s2c. rang ouvert : la cliente a écrit après la dernière réponse ; la ligne ouverte n\'est refaite que si la cliente a écrit depuis son calcul ; la réponse seule ne coûte aucun appel', async () => {
    const ouvert = (id: string): FilGmail => ({ id, messages: [client(`${id}-c1`, '2026-11-10T06:00:00Z'), equipe(`${id}-e1`, '2026-11-10T07:00:00Z'), client(`${id}-c2`, '2026-11-10T08:00:00Z')] });
    const neuf = faux([cible('a')], { a: ouvert('a') });
    await executerOmbre(neuf.deps, CHAINE);
    assert.deepEqual(neuf.simulations.map((x) => [x.rang, x.reponseEquipeGmailId, x.contexteEquipeRetire, x.messageGmail, x.rangsDuFil]), [[1, 'a-e1', false, 'a-c1', 2], [2, null, true, 'a-c2', 2]]);
    // Ligne 2 ouverte calculée APRÈS le dernier message : rien à refaire, aucun appel.
    const stable = faux([cible('b')], { b: ouvert('b') }, { rangsFaits: [1, 2], ouvertes: new Map([[2, new Date('2026-11-10T09:00:00Z')]]) });
    await executerOmbre(stable.deps, CHAINE);
    assert.deepEqual([stable.simulations.length, stable.src.appels.classifier ?? 0], [0, 0]);
    // Calculée AVANT le dernier message (la cliente a réécrit) : refaite par la même écriture.
    const reecrit = faux([cible('c')], { c: ouvert('c') }, { rangsFaits: [1, 2], ouvertes: new Map([[2, new Date('2026-11-10T07:30:00Z')]]) });
    await executerOmbre(reecrit.deps, CHAINE);
    assert.deepEqual(reecrit.simulations.map((x) => [x.rang, x.messageGmail]), [[2, 'c-c2']]);
    // L'équipe a répondu au rang 2 : entrée identique, seules les deux colonnes de réponse changent, aucun appel de classifieur.
    const fermees: [number, string | null][] = [];
    const ferme = faux([cible('d')], { d: { id: 'd', messages: [...ouvert('d').messages, equipe('d-e2', '2026-11-10T08:30:00Z')] } },
      { rangsFaits: [1, 2], ouvertes: new Map([[2, new Date('2026-11-10T08:45:00Z')]]), fermees });
    const r = await executerOmbre(ferme.deps, CHAINE);
    assert.deepEqual(fermees, [[2, 'd-e2']], 'le rang et l\'identifiant de la réponse sont ceux de la ligne ouverte');
    assert.deepEqual([ferme.simulations.length, ferme.src.appels.classifier ?? 0, r.comptes.rangs_ouverts_fermes], [0, 0, 1]);
  });

  it('s2d. plafond de cibles : les cibles éligibles laissées de côté sont comptées dans le passage', async () => {
    const ids = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7'];
    const f = faux(ids.map((id) => cible(id)), Object.fromEntries(ids.map((id) => [id, repondu(id)])), { eligibles: 10 });
    await executerOmbre(f.deps, CHAINE);
    const c = f.clotures[0]!.bilan.comptes!;
    assert.deepEqual([c.cibles, c.cibles_eligibles, c.cibles_laissees], [OMBRE_FILS_DEPART, 10, 10 - OMBRE_FILS_DEPART]);
  });

  it('s3. plafond de simulations : au plus maxSimulations rangs par exécution (les plus bas d\'abord), le reste à la suivante', async () => {
    const f = faux([cible('a'), cible('b')], { a: echanges('a'), b: echanges('b') });
    await executerOmbre(f.deps, { ...CHAINE, maxSimulations: 4 });
    assert.deepEqual(f.simulations.map((x) => `${x.filId}${x.rang}`), ['a1', 'a2', 'a3', 'b1']);
    assert.deepEqual(f.essais, [[1], [2]].map(([x]) => [x! + (nCible - 2)]), 'chaque fil atteint compte sa tentative');
    const g = faux([cible('a'), cible('b')], { a: echanges('a'), b: echanges('b') });
    await executerOmbre(g.deps, { ...CHAINE, maxSimulations: 3 });
    assert.deepEqual(g.simulations.map((x) => `${x.filId}${x.rang}`), ['a1', 'a2', 'a3']);
    assert.equal(g.essais.length, 1, 'le fil jamais atteint ne perd aucune tentative');
  });

  it('s4. fil illisible : compté, aucune simulation, la suite continue', async () => {
    const f = faux([cible('x'), cible('a')], { a: echanges('a') });
    const r = await executerOmbre(f.deps, CHAINE);
    assert.equal(f.simulations.filter((x) => x.filId === 'a').length, 3);
    assert.equal(r.comptes.fils_illisibles, 1);
    assert.equal(r.issue, 'echec');
  });

  it('f. interrupteur absent ou coupé, arrêt global, table absente, aucune cible, verrou tenu : aucun appel externe, aucune ligne, aucun passage', async () => {
    const cas: [Parameters<typeof faux>[2], string, string[]][] = [
      [{ ouvert: false }, 'coupe', ['arret', 'table', 'ouvert']],
      [{ arret: true }, 'arret', ['arret']],
      [{ table: false }, 'table_absente', ['arret', 'table']],
      [{ verrouOmbre: false }, 'ombre_en_cours', ['arret', 'table', 'ouvert', 'verrouOmbre']],
      [{ verrou: false }, 'verrou_tenu', ['arret', 'table', 'ouvert', 'verrouOmbre', 'version', 'cibles', 'verrouiller', 'deverrouOmbre']],
    ];
    for (const [o, issue, ordre] of cas) {
      const f = faux([cible('a')], { a: repondu('a') }, o);
      const r = await executerOmbre(f.deps, CHAINE);
      assert.equal(r.issue, issue);
      assert.deepEqual(f.ordre, ordre, issue);
      assert.deepEqual([Object.keys(f.src.appels), f.lignes.length, f.demarres.length], [[], 0, 0], issue);
    }
    const vide = faux([], {});
    assert.equal((await executerOmbre(vide.deps, CHAINE)).issue, 'aucune_cible');
    assert.deepEqual(vide.ordre, ['arret', 'table', 'ouvert', 'verrouOmbre', 'version', 'cibles', 'deverrouOmbre']);
  });

  it('migration 0075 : faits de rédaction à la date ; état de commande gardé seulement si aucun fait n\'est masqué (masques relevés et vides) ; jamais piece_recue', () => {
    const entree = { commandes: { '#15400': { etat: 90, expedieeIlYaJours: 3 } } } as never;
    const reprise = { prenom: 'P', identiteConfirmee: true, numeroFaible: false, numeroRetenu: '#15400', commandeAvantMessage: true, numerosStricts: 1 } as never;
    assert.deepEqual(faitsRedactionDates(entree, reprise, new Set()), ['prenom_connu', 'commande_identifiee', 'commande_livree']);
    assert.deepEqual(faitsRedactionDates(entree, reprise, new Set(['futurlog_non_date'])), ['prenom_connu', 'commande_identifiee'], 'fait masqué : aucun état');
    assert.deepEqual(faitsRedactionDates(entree, reprise, undefined), ['prenom_connu', 'commande_identifiee'], 'masques non relevés : aucun état');
    assert.equal(faitsRedactionDates(entree, undefined, new Set()), null, 'sans reprise : rien lu');
    assert.equal(faitsRedactionDates(null, reprise, new Set()), null);
  });

  it('g. sources : seules des lectures (aucun suivi d\'enquête) ; stockage : toute méthode hors observer et enregistrer lève, les optionnelles sont absentes', async () => {
    const f = faux([cible('a')], { a: repondu('a') });
    await executerOmbre(f.deps, CHAINE);
    // listerFils de Gmail n'est jamais appelé : la liste est celle des cibles.
    assert.deepEqual(Object.keys(f.src.appels).sort(), ['classifier', 'commandesDuClient', 'lireExpeditions', 'lireFil']);
    const st = stockageOmbre({ lireObservations: async () => [], ecrire: async () => true, ecrireSimulation: async () => true }, { cibles: [], versionOmbre: 'v', source: 'chaine', reponses: new Map(), rang: RANG_1, rangsDuFil: 1, ecrites: { n: 0, simulations: 0 } });
    for (const nom of ['etatDuFil', 'ecrireEtat', 'compterEchec', 'numerosDuDemandeur', 'autreCasSurCommande', 'envoisDuFil', 'envoisRecents', 'ticketF1'] as const) {
      await assert.rejects((st[nom] as () => Promise<unknown>)(), new RegExp(`ombre : ${nom} interdit`), nom);
    }
    for (const nom of ['garderEtatsFuturlog', 'ecarter', 'blocagesRelance', 'rattacherMailFuturlog', 'nosEnvoisDuFil', 'ecrireDernierAuteur', 'filsARelire'] as const) {
      assert.equal(st[nom], undefined, nom);
    }
    // executerPassage reçoit le rejeu et le plafond, jamais d'extension d'écriture ni de mode `fil` : lu dans la source de l'appel.
    const source = readFileSync(new URL('./ombre-humain.ts', import.meta.url), 'utf8');
    const appel = source.slice(source.indexOf('await executerPassage('), source.indexOf('});', source.indexOf('await executerPassage(')));
    assert.match(appel, /rejeu: 1,/);
    assert.doesNotMatch(appel, /apresDecision|enquetes|filsManuels|\bfils?:/);
  });

  it('h (doublure). observer : fusion depuis l\'observation existante, rien d\'autre que la lecture', async () => {
    const ancienne: Observation = { commande: '#15400', etat: 30, colise: true, premiereVue: new Date('2026-11-01T00:00:00Z'), derniereVue: new Date('2026-11-05T00:00:00Z'), etatDepuis: new Date('2026-11-01T00:00:00Z'), coliseDepuis: new Date('2026-11-01T00:00:00Z'), etatAvantVuLe: null, livreeVueLe: null };
    const st = stockageOmbre({ lireObservations: async () => [ancienne], ecrire: async () => { throw new Error('écriture'); }, ecrireSimulation: async () => { throw new Error('écriture'); } }, { cibles: [], versionOmbre: 'v', source: 'chaine', reponses: new Map(), rang: RANG_1, rangsDuFil: 1, ecrites: { n: 0, simulations: 0 } });
    const p = await st.observer([{ commande: '#15400', etat: 40, colise: true }], MAINTENANT);
    assert.deepEqual(p.get('#15400')!.ancienne, ancienne);
    assert.deepEqual([p.get('#15400')!.nouvelle.etat, p.get('#15400')!.nouvelle.etatDepuis.toISOString()], [40, MAINTENANT.toISOString()]);
  });

  it('verrou : pris pour ouvrir la ligne `passages` (marqueur rejeu dès l\'ouverture), rendu AVANT toute lecture externe ; clôture impossible : journalisée, sans lever', async () => {
    const f = faux([cible('a')], { a: repondu('a') }, { clore: async () => { throw new Error('passage 41 introuvable ou déjà clos'); } });
    const r = await executerOmbre(f.deps, CHAINE);
    assert.deepEqual(f.ordre.slice(6, 11), ['verrouiller', 'demarrer', 'deverrouiller', 'sources', 'essais']);
    assert.deepEqual(f.demarres, [{ ...MARQUEUR_OMBRE }]);
    assert.equal(r.issue, 'fait');
    assert.ok(f.journal.some((l) => /clôture du passage 41 impossible/.test(l)));
  });

  it('workflow : job « ombre » à part, après le passage, jamais après une annulation, délai propre, son échec ne fait pas échouer le run', () => {
    const yml = readFileSync(new URL('../.github/workflows/passage.yml', import.meta.url), 'utf8');
    const job = yml.slice(yml.indexOf('\n  ombre:\n'));
    assert.ok(job.length > 1, 'job ombre présent');
    for (const ligne of [
      '    needs: passage',
      "    if: ${{ !cancelled() && (github.event_name == 'schedule' || inputs.mode == 'planifie' || inputs.mode == 'courant') }}",
      '    continue-on-error: true', '      - name: Ombre fil_humain', '        run: node jobs/ombre-humain.ts',
    ]) assert.ok(job.split('\n').includes(ligne), ligne);
    // 100 conversations à ≈ 6 s chacune (mesuré : 6 en 35 s) ≈ 10 min : l'étape et le job doivent tenir avec marge.
    const [, etape] = /- name: Ombre fil_humain\n {8}timeout-minutes: (\d+) /.exec(job)!;
    assert.ok(Number(etape) >= Math.ceil((OMBRE_FILS_MAX * 6) / 60 * 1.5), `étape trop courte pour ${OMBRE_FILS_MAX} conversations`);
    assert.ok(Number(/\n {4}timeout-minutes: (\d+)\n/.exec(job)![1]) > Number(etape), 'le job dépasse l\'étape (checkout, npm ci)');
    const passage = yml.slice(yml.indexOf('\n  passage:\n'), yml.indexOf('\n  ombre:\n'));
    assert.match(passage, /\n {4}timeout-minutes: 20\n/, 'le passage garde ses 20 minutes');
    assert.doesNotMatch(passage, /run: node jobs\/ombre-humain/, 'l\'ombre n\'est plus une étape du job du passage');
  });

  it('options : chaîne par défaut (3 jours, 6 fils) ; rattrapage borné, --max exigé, refusé au cron et sur GitHub', () => {
    assert.deepEqual(lireOptionsOmbre([], {}), { jours: 3, max: null, maxSimulations: null, source: 'chaine' }, 'aucun nombre dans le job : lu au réglage');
    assert.deepEqual(lireOptionsOmbre(['--depuis-jours', '2'], {}), { jours: 2, max: null, maxSimulations: null, source: 'chaine' });
    assert.throws(() => lireOptionsOmbre(['--depuis-jours', '4'], {}), /ombre : --depuis-jours hors bornes/);
    assert.deepEqual(lireOptionsOmbre(['--rattrapage', '30', '--max', '3'], {}), { jours: 30, max: 3, maxSimulations: 6, source: 'rattrapage' });
    assert.deepEqual(lireOptionsOmbre(['--rattrapage=10', '--max=50'], {}), { jours: 10, max: 50, maxSimulations: 100, source: 'rattrapage' });
    for (const argv of [['--rattrapage', '31', '--max', '3'], ['--rattrapage', '3'], ['--rattrapage', '3', '--max', '51'], ['--rattrapage', '3', '--max', '0']]) {
      assert.throws(() => lireOptionsOmbre(argv, {}), /ombre : /, argv.join(' '));
    }
    assert.throws(() => lireOptionsOmbre(['--rattrapage', '3', '--max', '3'], { GITHUB_EVENT_NAME: 'schedule' }), /rattrapage refusé/);
    assert.throws(() => lireOptionsOmbre(['--rattrapage', '3', '--max', '3'], { GITHUB_ACTIONS: 'true' }), /rattrapage refusé/);
    // « Apprendre de l'historique » : seule OMBRE_HISTORIQUE=oui lève le refus sur GitHub ; jamais le cron.
    const gh = { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'workflow_dispatch' };
    assert.deepEqual(lireOptionsOmbre(['--rattrapage', '30', '--max', '50'], { ...gh, OMBRE_HISTORIQUE: 'oui' }), { jours: 30, max: 50, maxSimulations: 100, source: 'rattrapage' });
    assert.throws(() => lireOptionsOmbre(['--rattrapage', '30', '--max', '50'], gh), /rattrapage refusé/, 'un lancement manuel sans OMBRE_HISTORIQUE reste refusé');
    assert.throws(() => lireOptionsOmbre(['--rattrapage', '30', '--max', '50'], { ...gh, OMBRE_HISTORIQUE: 'non' }), /rattrapage refusé/);
    assert.throws(() => lireOptionsOmbre(['--rattrapage', '30', '--max', '50'], { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'schedule', OMBRE_HISTORIQUE: 'oui' }), /rattrapage refusé/, 'jamais au cron');
  });

  it('workflow : le mode ombre_historique saute le passage, lance seulement le job ombre (étape dédiée, 30 jours, 50 conversations, OMBRE_HISTORIQUE) ; les autres modes gardent l\'étape chaîne', () => {
    const yml = readFileSync(new URL('../.github/workflows/passage.yml', import.meta.url), 'utf8');
    assert.match(yml, /\n {2}passage:\n {4}if: \$\{\{ inputs\.mode != 'ombre_historique' \}\}\n/);
    const job = yml.slice(yml.indexOf('\n  ombre:\n'), yml.indexOf('\n  ventes:\n'));
    assert.match(job, /inputs\.mode == 'courant' \|\| inputs\.mode == 'ombre_historique'/);
    assert.match(job, /- name: Ombre fil_humain\n(?: {8}[^\n]+\n)*? {8}if: \$\{\{ inputs\.mode != 'ombre_historique' \}\}\n {8}run: node jobs\/ombre-humain\.ts\n/);
    assert.match(job, /- name: Ombre historique\n {8}timeout-minutes: 20\n {8}if: \$\{\{ inputs\.mode == 'ombre_historique' \}\}\n {8}run: node jobs\/ombre-humain\.ts --rattrapage 30 --max 50\n {8}env:\n {10}OMBRE_HISTORIQUE: 'oui'\n/);
    // Aucun envoi : l'étape n'a ni secret d'envoi propre au passage ni appel d'actions ; collecte et ventes ne tournent pas dans ce mode.
    for (const j of ['collecte', 'ventes']) assert.doesNotMatch(yml.slice(yml.indexOf(`\n  ${j}:\n`)).split('\n').slice(0, 4).join('\n'), /ombre_historique/, j);
  });

  it('options : rejeu complet, étiquette stricte exigée, bornes du rattrapage, refusé au cron et sur GitHub, jamais avec --rattrapage', () => {
    assert.deepEqual(lireOptionsOmbre(['--rejeu-complet', '--etiquette', 'ref-1'], {}), { jours: 30, max: 50, maxSimulations: 100, source: 'rattrapage', etiquette: 'ref-1' });
    assert.deepEqual(lireOptionsOmbre(['--rejeu-complet', '--etiquette=rec', '--max', '5', '--depuis-jours', '7'], {}), { jours: 7, max: 5, maxSimulations: 10, source: 'rattrapage', etiquette: 'rec' });
    for (const argv of [['--rejeu-complet'], ['--rejeu-complet', '--etiquette', ''], ['--rejeu-complet', '--etiquette', 'Ref'], ['--rejeu-complet', '--etiquette', 'a b'],
      ['--rejeu-complet', '--etiquette', 'a'.repeat(25)], ['--rejeu-complet', '--etiquette', '-x'], ['--etiquette', 'ref'], ['--rejeu-complet', '--etiquette', 'ref', '--rattrapage', '3', '--max', '3'],
      ['--rejeu-complet', '--etiquette', 'ref', '--max', '51']]) {
      assert.throws(() => lireOptionsOmbre(argv, {}), /ombre : /, argv.join(' '));
    }
    assert.throws(() => lireOptionsOmbre(['--rejeu-complet', '--etiquette', 'ref'], { GITHUB_EVENT_NAME: 'schedule' }), /rejeu complet refusé/);
    assert.throws(() => lireOptionsOmbre(['--rejeu-complet', '--etiquette', 'ref'], { GITHUB_ACTIONS: 'true' }), /rejeu complet refusé/);
  });

  it('rejeu complet sur doublures : sans marque de base jetable (lecteur absent, faux ou en échec), refusé avant toute lecture, tout verrou et tout appel', async () => {
    const COMPLET: OptionsOmbre = { jours: 30, max: 5, maxSimulations: 10, source: 'rattrapage', etiquette: 'ref' };
    for (const marque of [undefined, async () => false, async () => { throw new Error('panne'); }]) {
      const f = faux([cible('a')], { a: repondu('a') });
      const r = await executerOmbre({ ...f.deps, ...(marque === undefined ? {} : { baseJetable: marque }) }, COMPLET);
      assert.equal(r.issue, 'rejeu_complet_refuse');
      assert.deepEqual([f.demarres.length, f.lignes.length, f.simulations.length, f.essais.length, Object.keys(f.src.appels).length], [0, 0, 0, 0, 0]);
      assert.deepEqual(f.ordre.filter((x) => ['verrouOmbre', 'verrouiller', 'cibles', 'demarrer'].includes(x)), [], f.ordre.join(' '));
      assert.ok(f.ordre.includes('arret'), 'témoin : la doublure note ses lectures');
    }
  });

  it('rejeu restreint (--seulement-non-verts-de) : rejeu complet seulement, étiquette source valide et distincte ; passée aux cibles et à leur compte', async () => {
    assert.deepEqual(lireOptionsOmbre(['--rejeu-complet', '--etiquette', 'ref2', '--seulement-non-verts-de', 'ref1'], {}),
      { jours: 30, max: 50, maxSimulations: 100, source: 'rattrapage', etiquette: 'ref2', nonVertsDe: 'ref1' });
    for (const argv of [['--seulement-non-verts-de', 'ref1'], ['--rejeu-complet', '--etiquette', 'ref1', '--seulement-non-verts-de', 'ref1'],
      ['--rejeu-complet', '--etiquette', 'ref2', '--seulement-non-verts-de', 'Ref1'], ['--rejeu-complet', '--etiquette', 'ref2', '--seulement-non-verts-de', '']]) {
      assert.throws(() => lireOptionsOmbre(argv, {}), /ombre : /, argv.join(' '));
    }
    const f = faux([], {});
    const vus: unknown[] = [];
    const r = await executerOmbre({
      ...f.deps, baseJetable: async () => true, cibles: async (o) => { vus.push(o); return []; }, compterCibles: async (o) => { vus.push(o); return 0; },
    }, { jours: 30, max: 5, maxSimulations: 10, source: 'rattrapage', etiquette: 'ref2', nonVertsDe: 'ref1' });
    assert.equal(r.issue, 'aucune_cible');
    assert.deepEqual(vus, [{ jours: 30, limite: 5, version: 'routeur-ombre~ref2', complet: true, nonVertsDe: 'ref1' }]);
  });
});

// Lecture des pièces par l'IA dans l'ombre (R2.2) : interrupteur lu une fois par exécution, écrivain d'appels injecté rattaché au passage d'ombre.
describe('ombre : lecture des pièces', () => {
  const erreur: SortieClassifieur = { ...nonRecu, intention: 'erreur_preparation', numero: '15400', passages: ['reçu un mauvais produit'] };
  const conforme = {
    type_piece: 'photo_produit', produit_visible: true, instruction_detectee: false, defaut_visible: 'non', etiquette_lisible: 'oui',
    code_barres_concorde: 'sans_objet', attestation_formulaire: 'sans_objet', attestation_remplie: 'sans_objet', attestation_signee: 'sans_objet',
    nom_concordant: 'sans_objet', attestation_datee: 'sans_objet', numero_concordant: 'sans_objet', identite_visible: false,
  };
  const avecPiece = (id: string, n = 1): FilGmail => ({ id, messages: [{
    ...client(`${id}-c1`), texte: 'Bonjour, j\'ai reçu un mauvais produit dans ma commande 15400 (75001 Paris), voici la photo du produit reçu.',
    piecesJointes: true,
    pieces: Array.from({ length: n }, (_, i) => ({ cle: `${i + 1}`, nom: 'CNI_Canari.jpg', type: 'image/jpeg', taille: 7, attachmentId: `ANGjdJ_canari${i}`, enLigne: false, emailJoint: false })),
  }, equipe(`${id}-e1`)] });
  function monter(active: boolean | undefined, fils = 1, pieces = 1) {
    const ids = Array.from({ length: fils }, (_, i) => (i === 0 ? 'p' : `p${i}`));
    const f = faux(ids.map((id) => cible(id)), Object.fromEntries(ids.map((id) => [id, avecPiece(id, pieces)])), { classifier: () => ok(erreur) });
    const appels: unknown[] = [];
    const lignes: [string, number][] = [];
    f.src.sources.lirePiece = async () => Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    f.src.sources.clientPieces = { messages: {
      async create(params: unknown) {
        appels.push(params);
        return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(conforme) }], usage: { input_tokens: 1200, output_tokens: 60 } };
      },
      async countTokens() { return { input_tokens: 1 }; },
    } };
    if (active !== undefined) {
      f.deps.lecturePieces = async () => active;
      f.deps.ecrireAppelPieces = async (a, passageId) => { lignes.push([a.modele, passageId]); return true; };
    }
    return { f, appels, lignes };
  }

  it('ouverte : premier message (rejeu, état NOUVEAU) = pièce non demandée, jamais lue ; nom du fichier absent partout', async () => {
    const m = monter(true);
    const r = await executerOmbre(m.f.deps, CHAINE);
    assert.equal(r.issue, 'fait');
    assert.equal(m.appels.length + m.lignes.length, 0);
    assert.deepEqual(m.f.simulations.map((x) => [x.route, x.motif]), [['exception', 'piece_jointe_inattendue']]);
    assert.deepEqual(m.f.simulations.map((x) => x.exclusionDure), ['non_authentifie'], 'lot R3 : exclusion dure de l\'exception écrite en code, la première qui s\'applique (fixture sans en-tête d\'authentification) ; le comparateur la met de côté');
    // Mesure (R2.2) : A et B lisent le TEXTE de la pièce non demandée, une fois chacun, comme le passage ; la simulation devient comparable
    // (lectures écrites, sansClassifieur faux, urgente inchangée) et la route d'ombre garde le motif.
    assert.equal(m.f.src.appels.classifier, 2, 'A et B appelés une fois chacun');
    assert.deepEqual(m.f.simulations.map((x) => [x.intentionA, x.intentionB, x.sansClassifieur]), [['erreur_preparation', 'erreur_preparation', false]]);
    assert.deepEqual(m.f.lignes.map((x) => [x.motif, x.intentionA, x.sansClassifieur]), [['piece_jointe_inattendue', 'erreur_preparation', false]]);
    assert.equal(r.comptes.sousraison_piece_jointe_inattendue_jointe, 1);
    // Sous-raison par simulation (migration 0034) : la route et le motif du texte, avec « lu », sont écrits avec la simulation (même valeur que le compte agrégé).
    const t = m.f.simulations[0]!.texteInattendu;
    assert.ok(t !== null && t !== undefined);
    assert.ok(Object.keys(r.comptes).includes(`sousraison_piece_jointe_inattendue_texte_${t.motif}`), 'la sous-raison écrite est celle du compte');
    assert.deepEqual([t.lu, typeof t.route, typeof t.motif], [true, 'string', 'string']);
    assert.ok(Object.keys(r.comptes).some((k) => k.startsWith('sousraison_piece_jointe_inattendue_texte_')), 'sous-raison du texte comptée');
    const tout = JSON.stringify([m.appels, m.f.simulations, m.f.lignes, m.f.journal, r.comptes, m.f.clotures]);
    assert.ok(!tout.includes('Canari'));
  });

  it('ombre, « Merci » + photo : A et B appelés (jamais décidé sans eux), simulation comparable, mais aucune lecture écrite (le texte n\'a rien donné), motif piece_jointe_inattendue', async () => {
    const f = faux([cible('p')], { p: { id: 'p', messages: avecPiece('p').messages.map((m, i) => (i === 0 ? { ...m, texte: 'Merci' } : m)) } }, { classifier: () => ok(erreur) });
    const r = await executerOmbre(f.deps, CHAINE);
    assert.equal(r.issue, 'fait');
    assert.equal(f.src.appels.classifier, 2, 'A et B appelés une fois chacun');
    assert.deepEqual(f.simulations.map((x) => [x.route, x.motif, x.intentionA, x.intentionB, x.sansClassifieur]), [['exception', 'piece_jointe_inattendue', null, null, false]]);
    assert.ok(Object.keys(r.comptes).some((k) => k.startsWith('sousraison_piece_jointe_inattendue_texte_')), 'sous-raison du texte comptée');
    assert.equal(f.simulations[0]!.texteInattendu?.lu, false, '« Merci » : le texte n\'a rien donné, lu faux');
  });

  it('sonde de revue : 20 fils de 5 pièces, rattrapage à 100 simulations, un seul passage d\'ombre : aucun appel (0 ≤ 10)', async () => {
    const m = monter(true, 20, 5);
    const r = await executerOmbre(m.f.deps, { jours: 30, max: 20, maxSimulations: 100, source: 'rattrapage' });
    assert.equal(r.issue, 'fait');
    assert.ok(m.f.simulations.length >= 20, String(m.f.simulations.length));
    assert.equal(m.appels.length, 0);
    assert.equal(r.comptes.pieces_appels, undefined);
  });

  it('interrupteur lu une seule fois, avant la version : la même valeur règle la version et les appels', async () => {
    const m = monter(true);
    const lus: string[] = [];
    m.f.deps.lecturePieces = async () => { lus.push('pieces'); return true; };
    const versions: unknown[] = [];
    m.f.deps.version = async (p?: boolean) => { versions.push(p); lus.push('version'); return 'routeur-ombre'; };
    await executerOmbre(m.f.deps, CHAINE);
    assert.deepEqual(lus, ['pieces', 'version']);
    assert.deepEqual(versions, [true]);
  });

  it('empreinteOmbre : ouverte et coupée donnent deux versions ; absente en base = ouverte, valeur inconnue = coupée', async () => {
    const baseDe = (pieces: unknown[]) => {
      const lectures: unknown[][] = [[], [], pieces];
      let i = 0;
      return { select: () => {
        const lignes = lectures[i++] ?? [];
        const fin = Object.assign(Promise.resolve(lignes), { orderBy: async () => lignes, groupBy: async () => lignes });
        return { from: () => ({ where: () => fin }) };
      } } as never;
    };
    const ouverte = await empreinteOmbre(baseDe([]), true);
    const coupee = await empreinteOmbre(baseDe([]), false);
    assert.notEqual(ouverte, coupee);
    assert.equal(await empreinteOmbre(baseDe([])), ouverte);
    assert.equal(await empreinteOmbre(baseDe([{ valeur: 'peut-etre' }])), coupee);
  });

  it('coupée (Réglages) ou dépendances absentes : aucun appel, piece_jointe_inattendue comme avant', async () => {
    for (const active of [false, undefined]) {
      const m = monter(active);
      await executerOmbre(m.f.deps, CHAINE);
      assert.equal(m.appels.length + m.lignes.length, 0);
      assert.equal(m.f.src.appels.classifier, 2, 'la lecture du texte (A et B) ne dépend pas de l\'interrupteur des pièces');
      assert.deepEqual(m.f.simulations.map((x) => x.motif), ['piece_jointe_inattendue']);
    }
  });
});

// Moteur de conversation (lot 3, tranche 2) : interrupteur, codes validés et plafond mensuel lus une fois ; moteur passé à executerPassage seulement
// interrupteur ouvert ; la simulation porte le choix (aucun envoi : l'ombre n'en fait jamais) ; chaque appel écrit sa ligne rattachée au passage d'ombre.
describe('ombre : moteur de conversation', () => {
  const BOUTIQUE = 'Bonjour, avez-vous un magasin où je peux venir acheter vos produits directement, sans passer par internet ?';
  const autre: SortieClassifieur = { ...nonRecu, intention: 'autre_sav', passages: ['avez-vous un magasin'] };
  const filBoutique = (id: string): FilGmail => ({ id, messages: [{
    ...msg({ id: `${id}-c1`, texte: BOUTIQUE, objet: 'Question' }),
    entetes: { 'message-id': `<${id}-c1@exemple.test>`, 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' },
  }, equipe(`${id}-e1`)] });
  function monter(moteur: { ouvert: boolean; atteint?: boolean; incomplets?: ReadonlySet<string> } | undefined, brut: unknown = { modele: 'T21', citations: ['avez-vous un magasin'], confiance: 'haute' }, ids: string[] = ['m'], erreur?: unknown) {
    const f = faux(ids.map((id) => cible(id)), Object.fromEntries(ids.map((id) => [id, filBoutique(id)])), { classifier: () => ok(autre) });
    const appels: unknown[] = [];
    const lignes: [string, number][] = [];
    const versions: unknown[][] = [];
    f.src.sources.choisirModele = (message, liste) => choisirModele({ messages: { async create(params: unknown) {
      appels.push(params);
      if (erreur !== undefined) throw erreur;
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(brut) }], usage: { input_tokens: 10, output_tokens: 5 } };
    } } }, message, liste, { maxAttempts: 1, sleep: async () => {} });
    f.deps.version = async (...a: unknown[]) => { versions.push(a); return 'routeur-ombre'; };
    if (moteur !== undefined) {
      f.deps.moteur = async () => ({ ouvert: moteur.ouvert, valides: new Set<string>(), plafondMensuelAtteint: moteur.atteint ?? false, ...(moteur.incomplets ? { incomplets: moteur.incomplets } : {}) });
      f.deps.ecrireAppelMoteur = async (r, passageId) => { lignes.push([r.modele, passageId]); return true; };
    }
    return { f, appels, lignes, versions };
  }
  it('absent ou coupé : aucune reprise, aucun appel, version sans le moteur (même empreinte qu\'avant la tranche)', async () => {
    for (const moteur of [undefined, { ouvert: false }]) {
      const m = monter(moteur);
      const r = await executerOmbre(m.f.deps, CHAINE);
      assert.equal(r.issue, 'fait');
      assert.equal(m.appels.length + m.lignes.length, 0);
      assert.deepEqual(m.versions, [[false]]);
      assert.deepEqual(m.f.simulations.map((x) => [x.route, x.motif, x.codeMessage]), [['exception', 'intention_autre_sav_sans_flux', null]]);
      assert.equal(r.comptes.appels_moteur, undefined);
    }
  });
  it('ouvert : un appel, une ligne d\'appel rattachée au passage d\'ombre, simulation T21 ; la version reçoit les codes validés', async () => {
    const m = monter({ ouvert: true });
    const r = await executerOmbre(m.f.deps, CHAINE);
    assert.equal(r.issue, 'fait');
    assert.equal(m.appels.length, 1);
    assert.deepEqual(m.lignes, [[MODELE_MOTEUR, 41]]);
    assert.equal(m.versions.length, 1);
    assert.deepEqual([m.versions[0]![0], (m.versions[0]![1] as { ouvert: boolean }).ouvert], [false, true]);
    assert.deepEqual(m.f.simulations.map((x) => [x.route, x.motif, x.codeMessage]), [['modele_brow_x', 'boutique_physique', 'T21']]);
    assert.equal(r.comptes.appels_moteur, 1);
    // MOTEUR-ROUTES-OMBRE : le rang 1 de routes_ombre (première lecture, mesure « traitée par le service ») ne porte jamais un choix de l'IA ; il garde
    // la sortie du routeur seul (l'exception d'origine), le choix ne vit que dans la simulation (étape moteur_choix).
    assert.deepEqual(m.f.lignes.map((x) => [x.route, x.routeAujourdhui, x.codeMessage, x.motif, x.regle]), [['exception', 'exception', null, 'intention_autre_sav_sans_flux', '§3.1']]);
  });
  // Revue de la tranche 3a (H10) : l'étape « modèle prêt, valeur à renseigner » par le chemin réel executerOmbre, executerPassage, deciderMoteur (doublures
  // des sources seulement). Les codes incomplets lus par l'ombre atteignent la décision : la simulation garde le choix, jamais une route du jour.
  it('ouvert, T21 incomplet : simulation à l\'étape moteur_valeur_a_renseigner, route du jour exception, compté ; la version reçoit les incomplets', async () => {
    const m = monter({ ouvert: true, incomplets: new Set(['T21']) });
    const r = await executerOmbre(m.f.deps, CHAINE);
    assert.equal(r.issue, 'fait');
    assert.deepEqual(m.f.simulations.map((x) => [x.route, x.routeAujourdhui, x.codeMessage, x.etape]), [['modele_brow_x', 'exception', 'T21', 'moteur_valeur_a_renseigner']]);
    assert.equal(r.comptes.moteur_valeur_a_renseigner, 1);
    assert.deepEqual(m.f.lignes.map((x) => [x.route, x.codeMessage, x.motif]), [['exception', null, 'intention_autre_sav_sans_flux']]);
    assert.deepEqual([...((m.versions[0]![1] as { incomplets?: Set<string> }).incomplets ?? [])], ['T21']);
  });
  it('ouvert, plafond mensuel atteint au départ : aucun appel, version du moteur coupé (jamais une version « ouvert » remplie sans moteur), compté', async () => {
    const m = monter({ ouvert: true, atteint: true });
    const r = await executerOmbre(m.f.deps, CHAINE);
    assert.equal(m.appels.length, 0);
    assert.deepEqual(m.versions, [[false]]);
    assert.equal(r.comptes.moteur_plafond_mensuel, 1);
    assert.deepEqual(m.f.simulations.map((x) => [x.route, x.motif]), [['exception', 'intention_autre_sav_sans_flux']]);
  });
  it('budget épuisé en cours d\'exécution (erreur fatale) : les fils suivants ne sont pas simulés sous la version « ouvert », ils restent à simuler', async () => {
    const m = monter({ ouvert: true }, undefined, ['m1', 'm2', 'm3'], new Anthropic.AuthenticationError(401, { type: 'error' }, 'clé', new Headers()));
    const r = await executerOmbre(m.f.deps, CHAINE);
    assert.equal(m.appels.length, 1);
    // Le premier fil : moteur appelé, refusé (moteur_passe) ; les deux autres : aucune simulation écrite.
    assert.equal(m.f.simulations.length, 1);
    assert.equal(r.comptes.moteur_budget_epuise, 1);
    assert.equal(r.issue, 'echec', 'erreur fatale du moteur : exécution en échec');
    // Aucune tentative comptée pour les fils non atteints : ils gardent leurs essais.
    assert.deepEqual(m.f.essais.flat().length, 1);
  });
});

// Annulation avant expédition (Simon, 2026-11-23 : « réponse et action préparée, au lieu de l'équipe seule ») : vrai executerOmbre, vrai executerPassage, vrai
// routeur, vrai deciderRecours et vrai stockage d'ombre (simulation, geste simulé, ligne de rang 1) ; seuls Gmail, Shopify, Futurlog, les classifieurs et le
// client Claude sont doublés. Sous urgence R9, une annulation d'une commande pas encore partie reçoit l'accusé T112 (en ombre), le dossier reste urgent et
// l'annulation est préparée « à confirmer » (geste simulé) ; une commande expédiée reçoit T113 sans geste ; une modification d'adresse garde son chemin.
describe('ombre : annulation avant expédition sous urgence R9 (accusé T112 et annulation préparée)', () => {
  const AUTH = { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' };
  const EN_PREPARATION: ExpeditionFuturlog = { numero: '#15400', etat: 'En préparation', codeEtat: 25, lignesCommande: null, colis: [] };
  function jouerOmbre(texte: string, intention: SortieClassifieur['intention'], citation: string, reponse: object, o: { expedition?: ExpeditionFuturlog; expediee?: boolean } = {}) {
    const fil: FilGmail = { id: 'z', messages: [{ ...msg({ id: 'z-c1', texte, objet: 'Ma commande' }), entetes: { 'message-id': '<z-c1@exemple.test>', ...AUTH } }, equipe('z-e1')] };
    const f = faux([cible('z')], { z: fil }, { classifier: () => ok({ ...nonRecu, intention, numero: '15400', passages: [citation] }) });
    f.src.sources.lireExpeditions = async () => [o.expedition ?? EN_PREPARATION];
    f.src.sources.commandeParNom = async (nom) => (nom === '#15400' ? { ...commande, statutExpedition: o.expediee ? 'FULFILLED' : 'UNFULFILLED', statutFinancier: 'PAID' } : null);
    const listes: { codes: string[]; actions: string[] }[] = [];
    const recours = choisirRecours({ messages: { async create() {
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(reponse) }], usage: { input_tokens: 10, output_tokens: 5 } };
    } } } as never, { maxAttempts: 1, sleep: async () => {} });
    f.src.sources.choisirRecours = async (c) => { listes.push({ codes: c.liste.map((x) => x.fiche.code), actions: [...c.actions] }); return recours(c); };
    const gestes: unknown[] = [];
    const deps: DepsOmbre = {
      ...f.deps,
      recours: async () => ({ ouvert: true, maxJour: 60, motifs: [], plafondMensuelAtteint: false, appelsJour: 0 }),
      creerGesteSimule: async (g) => { gestes.push({ commande: g.commande, type: g.type, voie: g.voie }); return 'creee'; },
    };
    return { f, deps, listes, gestes };
  }
  const modele = (code: string, citation: string) => ({ decision: 'modele', codes: [code], action: 'aucune', raison_equipe: 'aucune', citations: [citation], confiance: 'haute' });

  it('annulation, commande en préparation (25, aucun colis, non expédiée) : T112 simulé, dossier urgent, annulation « à confirmer » préparée ; rang 1 = l\'exception du routeur', async () => {
    const CITE = 'je souhaite annuler ma commande';
    const j = jouerOmbre('Bonjour, je souhaite annuler ma commande #15400 svp', 'annulation', CITE, modele('T112', CITE));
    const r = await executerOmbre(j.deps, CHAINE);
    assert.equal(r.issue, 'fait', JSON.stringify(r.comptes));
    assert.deepEqual(j.listes.map((x) => x.codes), [['T112']], 'sous urgence : l\'accusé T112 seul');
    assert.ok(j.listes[0]!.actions.includes('annulation'), 'l\'annulation reste proposable');
    assert.deepEqual(j.f.simulations.map((x) => [x.route, x.routeAujourdhui, x.codeMessage, x.urgente, x.etape, x.motif, x.flux]),
      [['modele_brow_x', 'exception', 'T112', true, 'recours_modele', 'annulation_avant_expedition_recue', 'remboursement_annulation']]);
    assert.deepEqual(j.gestes, [{ commande: '#15400', type: 'annulation', voie: 'ticket_f6' }], 'annulation préparée « à confirmer » (geste simulé)');
    assert.deepEqual(j.f.lignes.map((x) => [x.route, x.codeMessage, x.motif]), [['exception', null, 'intention_annulation_sans_flux']], 'rang 1 : la sortie du routeur seul');
  });
  it('annulation et remboursement, commande expédiée (40) : T113 simulé, jamais T112, aucune annulation proposée ni geste', async () => {
    const CITE = 'je souhaite annuler ma commande';
    const j = jouerOmbre('Bonjour, je souhaite annuler ma commande #15400 et être remboursée.', 'annulation', CITE, modele('T113', CITE), { expedition, expediee: true });
    const r = await executerOmbre(j.deps, CHAINE);
    assert.equal(r.issue, 'fait', JSON.stringify(r.comptes));
    assert.deepEqual(j.listes, [{ codes: ['T111', 'T113'], actions: ['reclamation_futurlog'] }]); // recours-9 : proposable, jamais l'annulation ; l'IA choisit T113
    assert.deepEqual(j.f.simulations.map((x) => [x.route, x.routeAujourdhui, x.codeMessage, x.urgente, x.etape]), [['modele_brow_x', 'exception', 'T113', false, 'recours_modele']]);
    assert.deepEqual(j.gestes, []);
  });
  it('modification d\'adresse urgente (état 1, sans colis) : comportement d\'avant, aucun modèle montré, l\'exception urgente reste, le geste d\'adresse est préparé', async () => {
    const CITE = 'je me suis trompée d\'adresse de livraison';
    const j = jouerOmbre('Bonjour, je me suis trompée d\'adresse de livraison pour ma commande #15400, pouvez-vous la modifier ? Merci.', 'modification', CITE,
      { decision: 'action', codes: [], action: 'modification_adresse', raison_equipe: 'aucune', citations: [CITE], confiance: 'haute' },
      { expedition: { ...EN_PREPARATION, etat: 'Reçue', codeEtat: 1 } });
    const r = await executerOmbre(j.deps, CHAINE);
    assert.equal(r.issue, 'fait', JSON.stringify(r.comptes));
    assert.deepEqual(j.listes.map((x) => x.codes), [[]], 'modification : jamais un modèle sous urgence');
    assert.ok(j.listes[0]!.actions.includes('modification_adresse'));
    assert.deepEqual(j.f.simulations.map((x) => [x.route, x.routeAujourdhui, x.codeMessage, x.urgente, x.etape, x.motif]),
      [['exception', 'exception', null, true, 'recours_action', 'intention_modification_sans_flux']]);
    assert.deepEqual(j.gestes, [{ commande: '#15400', type: 'adresse', voie: 'ticket_f7' }]);
  });
});

// Lot K4 (H12 d) : réponse tirée de la base de connaissance, en ombre. Vrai executerOmbre, vrai executerPassage, vrai moteur et vrai traiterParLaBase ;
// seuls le client Claude et le dépôt sont doublés. La simulation n'est jamais réécrite : le résultat vit dans reponses_base.
describe('ombre : réponse tirée de la base de connaissance', () => {
  const BOUTIQUE = 'Bonjour, avez-vous un magasin où je peux venir acheter vos produits directement, sans passer par internet ?';
  const autre: SortieClassifieur = { ...nonRecu, intention: 'autre_sav', passages: ['avez-vous un magasin'] };
  const filBoutique = (id: string): FilGmail => ({ id, messages: [{
    ...msg({ id: `${id}-c1`, texte: BOUTIQUE, objet: 'Question' }),
    entetes: { 'message-id': `<${id}-c1@exemple.test>`, 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' },
  }, equipe(`${id}-e1`)] });
  const INFO: CandidateBase = {
    id: 7, question: 'Avez-vous une boutique physique ?', reponse: 'Brow.X Professionnel vend ses produits en ligne seulement.', sujet: 'Boutique',
    produitTitre: null, sources: [], empreinte: 'e7',
  };
  const REDIGE = { couverte: true, phrases: [{ contenu: 'Brow.X Professionnel vend ses produits en ligne seulement.', informations: [7] }],
    question_reformulee: 'Existe-t-il une boutique physique ?', citations: ['avez-vous un magasin où je peux'], confiance: 'haute' };
  const repondre = (brut: unknown) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(brut) }], usage: { input_tokens: 10, output_tokens: 5 } });
  function monter(o: { moteur?: boolean; base?: { ouvert: boolean; atteint?: boolean; appelsJour?: number; plafondJour?: number }; sansClient?: boolean; fil?: FilGmail; candidates?: CandidateBase[]; redige?: unknown } = {}) {
    const f = faux([cible('k')], { k: o.fil ?? filBoutique('k') }, { classifier: () => ok(autre) });
    const versions: unknown[][] = [];
    const appelsBase: unknown[] = [];
    const ecrites: LigneBase[] = [];
    const couts: [number, number][] = [];
    f.deps.version = async (...a: unknown[]) => { versions.push(a); return 'routeur-ombre'; };
    if (o.moteur !== false) {
      // Moteur ouvert, confiance basse : moteur_passe, la reprise reste à l'équipe ; c'est là que la base peut répondre.
      f.src.sources.choisirModele = (message, liste) => choisirModele({ messages: { async create() {
        return repondre({ modele: 'T21', citations: ['avez-vous un magasin'], confiance: 'basse' });
      } } }, message, liste, { maxAttempts: 1, sleep: async () => {} });
      f.deps.moteur = async () => ({ ouvert: true, valides: new Set<string>(), plafondMensuelAtteint: false });
      f.deps.ecrireAppelMoteur = async () => true;
    }
    if (!o.sansClient) f.src.sources.clientPieces = { messages: { async create(params: unknown) { appelsBase.push(params); return repondre(o.redige ?? REDIGE); }, async countTokens() { return { input_tokens: 0 }; } } };
    if (o.base !== undefined) {
      const b = o.base;
      f.deps.connaissance = async () => ({ ouvert: b.ouvert, plafondMensuelAtteint: b.atteint ?? false, appelsJour: b.appelsJour ?? 0, ...(b.plafondJour === undefined ? {} : { plafondJour: b.plafondJour }) });
      f.deps.depotBase = (passageId) => ({
        titres: async () => [],
        candidates: async () => o.candidates ?? [INFO],
        noterQuestion: async () => 1,
        ecrire: async (l) => { ecrites.push(l); return 99; },
        enregistrerAppel: async (u) => { couts.push([passageId, u.inputTokens]); return true; },
      });
    }
    return { f, versions, appelsBase, ecrites, couts };
  }
  const resume = (x: LigneSimulation) => [x.route, x.routeAujourdhui, x.motif, x.codeMessage, x.etape];

  // QUESTION-PRODUIT-FICHE-1201 : question produit du formulaire (T15 d'attente du routeur) ; la fiche admissible la remplace en ombre, sans fiche T15.
  const QP = 'Bonjour, avez-vous un magasin où je peux venir acheter vos produits directement, sans passer par internet ?';
  const filFormulaire = (id: string, texte: string): FilGmail => ({ id, messages: [{
    ...msg({ id: `${id}-c1`, texte: ['Nom: Cliente Fictive', 'E-mail: cliente-qp@exemple.test', 'Numéro de commande: ', 'Quel est le sujet: Question sur un produit', `Message: ${texte}`].join('\n'), objet: 'Nouveau message de client' }),
    entetes: { 'message-id': `<${id}-c1@shopify.com>`, 'authentication-results': 'mx.google.com; dmarc=pass (p=REJECT) header.from=shopify.com' },
    de: { nom: 'Brow.X', adresse: 'mailer@shopify.com' }, repondreA: { nom: 'Cliente Fictive', adresse: 'cliente-qp@exemple.test' },
  }, equipe(`${id}-e1`)] });
  it('question produit du formulaire : une fiche admissible remplace la T15 d\'attente (route cible BASE, route du jour T15) ; sans fiche couverte, T15 ; argent : T15 inchangée', async () => {
    const lire = (m: ReturnType<typeof monter>) => m.f.simulations.map((x) => [x.route, x.routeAujourdhui, x.motif, x.codeMessage]);
    const avec = monter({ moteur: false, base: { ouvert: true }, fil: filFormulaire('k', QP) });
    assert.equal((await executerOmbre(avec.f.deps, CHAINE)).issue, 'fait');
    assert.deepEqual(lire(avec), [['modele_brow_x', 'modele_brow_x', 'question_produit_attente', 'BASE']]);
    assert.equal(avec.ecrites.length, 1);
    assert.deepEqual([avec.f.simulations[0]!.etatSimule?.modeleDejaEnvoye, avec.f.simulations[0]!.etatSimule?.messagesSortants], ['BASE', 1]);
    const coupee = monter({ moteur: false, fil: filFormulaire('k', QP) });
    await executerOmbre(coupee.f.deps, CHAINE);
    assert.deepEqual(lire(coupee), [['modele_brow_x', 'modele_brow_x', 'question_produit_attente', 'T15']], 'base coupée : T15 comme aujourd\'hui');
    const sansFiche = monter({ moteur: false, base: { ouvert: true }, fil: filFormulaire('k', QP), redige: { ...REDIGE, couverte: false, phrases: [] } });
    await executerOmbre(sansFiche.f.deps, CHAINE);
    assert.deepEqual(lire(sansFiche), [['modele_brow_x', 'modele_brow_x', 'question_produit_attente', 'T15']], 'aucune fiche ne répond : T15');
    const sante = monter({ moteur: false, base: { ouvert: true }, fil: filFormulaire('k', `${QP} Mes yeux ont gonflé après la pose, est-ce une allergie ?`) });
    await executerOmbre(sante.f.deps, CHAINE);
    assert.equal(lire(sante).some((l) => l[3] === 'BASE'), false, 'sujet santé : jamais la réponse par fiche ordinaire sur la question produit');
    const TEXTE_ARGENT = `${QP} Je voudrais aussi un remboursement de 20 euros.`;
    const argent = monter({ moteur: false, base: { ouvert: true }, fil: filFormulaire('k', TEXTE_ARGENT) });
    await executerOmbre(argent.f.deps, CHAINE);
    assert.deepEqual(lire(argent), [['modele_brow_x', 'exception', 'question_produit_attente', 'T15']], 'demande d\'argent (urgente) : T15 comme aujourd\'hui');
    assert.equal(argent.ecrites.length, 1, 'la base est tentée comme avant, sa réponse n\'est pas projetée sur la T15 urgente');
  });

  it('absente ou coupée : aucun appel, version d\'avant (deux arguments), aucune ligne', async () => {
    for (const base of [undefined, { ouvert: false }]) {
      const m = monter(base === undefined ? {} : { base });
      const r = await executerOmbre(m.f.deps, CHAINE);
      assert.equal(r.issue, 'fait');
      assert.equal(m.appelsBase.length + m.ecrites.length, 0);
      assert.equal(m.versions[0]!.length, 2);
      assert.equal(Object.keys(r.comptes).some((k) => k.startsWith('base_')), false);
    }
  });

  it('ouverte : un appel, une ligne reponses_base liée à la simulation (fil, rang, version), coût rattaché au passage d\'ombre ; la simulation porte la réponse BASE en route cible (VOIEC-GARDES-REF7), route du jour, motif et étape inchangés', async () => {
    const coupee = monter();
    await executerOmbre(coupee.f.deps, CHAINE);
    const m = monter({ base: { ouvert: true } });
    const r = await executerOmbre(m.f.deps, CHAINE);
    assert.equal(r.issue, 'fait');
    assert.equal(m.versions[0]![2], true, 'la base ouverte entre dans la version');
    assert.equal(m.appelsBase.length, 1);
    assert.deepEqual(m.couts, [[41, 10]]);
    assert.equal(m.ecrites.length, 1);
    const l = m.ecrites[0]!;
    assert.deepEqual([l.chemin, l.jeu, l.issue, l.simulation, l.entrees], ['ombre', 'confirme', 'ok', { filId: 'k', rang: 1, versionOmbre: 'routeur-ombre' }, [7]]);
    assert.match(l.gabarit ?? '', /^Bonjour \{prenom\},\n\nBrow\.X Professionnel vend ses produits en ligne seulement\.$/);
    assert.equal(r.comptes.base_issue_ok, 1);
    assert.equal(r.comptes.preseance_base, 1, 'réponse proposée : préséance de la base (ni recours ni voie C ensuite)');
    // Lot R1 : la réponse proposée par la base est portée au rang suivant (envoi BASE), jamais un rang muet.
    assert.deepEqual([m.f.simulations[0]!.etatSimule?.modeleDejaEnvoye, m.f.simulations[0]!.etatSimule?.messagesSortants], ['BASE', 1]);
    assert.deepEqual([coupee.f.simulations[0]!.etatSimule?.modeleDejaEnvoye, coupee.f.simulations[0]!.etatSimule?.messagesSortants], [null, 0]);
    // VOIEC-GARDES-REF7 (avant : simulation identique à base coupée, donc jugée « bloquée ») : route cible = la réponse BASE ; le reste ne change pas.
    assert.deepEqual(coupee.f.simulations.map(resume), [['exception', 'exception', 'intention_autre_sav_sans_flux', null, 'moteur_passe']]);
    assert.deepEqual(m.f.simulations.map(resume), [['modele_brow_x', 'exception', 'intention_autre_sav_sans_flux', 'BASE', 'moteur_passe']]);
    assert.deepEqual(m.f.lignes.map((x) => [x.route, x.motif]), coupee.f.lignes.map((x) => [x.route, x.motif]));
  });

  it('lot R1 : un choix du moteur en ombre (route du jour exception) est porté au rang suivant par la route cible, jamais un rang muet', async () => {
    const m = monter();
    m.f.src.sources.choisirModele = (message, liste) => choisirModele({ messages: { async create() {
      return repondre({ modele: 'T21', citations: ['avez-vous un magasin'], confiance: 'haute' });
    } } }, message, liste, { maxAttempts: 1, sleep: async () => {} });
    await executerOmbre(m.f.deps, CHAINE);
    const x = m.f.simulations[0]!;
    assert.deepEqual([x.route, x.routeAujourdhui, x.codeMessage], ['modele_brow_x', 'exception', 'T21']);
    assert.deepEqual([x.etatSimule?.modeleDejaEnvoye, x.etatSimule?.messagesSortants, x.etatSimule?.envois.map((e) => e.code)], ['T21', 1, ['T21']]);
  });

  it('plafond mensuel atteint au départ : aucun appel, version sans la base, compté', async () => {
    const m = monter({ base: { ouvert: true, atteint: true } });
    const r = await executerOmbre(m.f.deps, CHAINE);
    assert.equal(m.appelsBase.length, 0);
    assert.equal(m.versions[0]!.length, 2);
    assert.equal(r.comptes.base_plafond_mensuel, 1);
  });

  it('plafond du jour atteint (30 appels déjà faits) : aucun appel, compté base_plafond_jour', async () => {
    const m = monter({ base: { ouvert: true, appelsJour: DEFAUT_BASE_PAR_JOUR } });
    const r = await executerOmbre(m.f.deps, CHAINE);
    assert.equal(m.appelsBase.length, 0);
    assert.equal(r.comptes.base_plafond_jour, 1);
  });

  it('H13, fin (§4) : plafond du jour réglé (reponse_base_max_par_jour) lu par l\'ombre : 3 appels faits sur 3 permis, aucun appel ; 3 sur 4 : appel', async () => {
    const atteint = monter({ base: { ouvert: true, appelsJour: 3, plafondJour: 3 } });
    assert.equal((await executerOmbre(atteint.f.deps, CHAINE)).comptes.base_plafond_jour, 1);
    assert.equal(atteint.appelsBase.length, 0);
    const sous = monter({ base: { ouvert: true, appelsJour: 3, plafondJour: 4 } });
    assert.equal((await executerOmbre(sous.f.deps, CHAINE)).comptes.base_plafond_jour, undefined);
  });

  it('moteur coupé : base_sans_moteur compté ; la reprise n\'est plus exigée en ombre (2026-11-24), l\'exception autre_sav sans flux est admise, un appel', async () => {
    const m = monter({ moteur: false, base: { ouvert: true } });
    const r = await executerOmbre(m.f.deps, CHAINE);
    assert.equal(r.comptes.base_sans_moteur, 1);
    assert.deepEqual([r.comptes.base_inadmissible_motif, r.comptes.base_issue_ok, m.appelsBase.length], [undefined, 1, 1]);
    assert.deepEqual(m.f.simulations.map((x) => [x.motif, x.etape]), [['intention_autre_sav_sans_flux', 'table']], 'sans moteur : aucune reprise, l\'exception de la table');
  });

  it('sans client Claude : aucun appel, compté base_sans_client', async () => {
    const m = monter({ base: { ouvert: true }, sansClient: true });
    const r = await executerOmbre(m.f.deps, CHAINE);
    assert.equal(r.comptes.base_sans_client, 1);
    assert.equal(m.ecrites.length, 0);
  });
});

// Voie C (Simon, 2026-11-23) : rédaction d'un gabarit en ombre. Vrai executerOmbre, vrai executerPassage, vrai moteur, vrai traiterRedaction (exclusions,
// contrôles, juge) ; seuls le client Claude et le dépôt sont doublés. La simulation n'est jamais changée : le résultat vit dans redactions et modeles_appris.
describe('ombre : rédaction d\'un gabarit (voie C)', () => {
  const FORMATION = 'Bonjour, proposez-vous des formations pour apprendre le rehaussement de cils ?';
  const autre: SortieClassifieur = { ...nonRecu, intention: 'autre_sav', passages: ['proposez-vous des formations'] };
  const filFormation = (id: string): FilGmail => ({ id, messages: [{
    ...msg({ id: `${id}-c1`, texte: FORMATION, objet: 'Question' }),
    entetes: { 'message-id': `<${id}-c1@exemple.test>`, 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' },
  }, equipe(`${id}-e1`)] });
  const repondre = (brut: unknown) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(brut) }], usage: { input_tokens: 10, output_tokens: 5 } });
  const REDIGE = { couverte: true, corps: 'Nos formations au rehaussement de cils sont présentées sur la page Formations de notre site, débutantes comprises.', acte: 'information', faits_cites: [], confiance: 'haute' };
  const JUGE = { repond: 'toute', affirmation_non_etayee: false, consigne_suivie: false, hors_perimetre: false };
  function monter(o: { redaction?: { ouvert: boolean; atteint?: boolean; appelsJour?: number; plafondJour?: number }; moteur?: boolean; appris?: FicheModele[]; choix?: string } = {}) {
    const f = faux([cible('r')], { r: filFormation('r') }, { classifier: () => ok(autre) });
    const appels: { model: string; system?: unknown }[] = [];
    const lignes: LigneRedaction[] = [];
    const naissances: (Apprentissage | null)[] = [];
    const couts: [string, number][] = [];
    const reemplois: number[] = [];
    const versions: unknown[][] = [];
    f.deps.version = async (...a: unknown[]) => { versions.push(a); return 'routeur-ombre'; };
    if (o.moteur !== false) {
      f.src.sources.choisirModele = (message, liste) => choisirModele({ messages: { async create() {
        return repondre({ modele: o.choix ?? 'T21', citations: ['proposez-vous des formations'], confiance: o.choix === undefined ? 'basse' : 'haute' });
      } } }, message, liste, { maxAttempts: 1, sleep: async () => {} });
      f.deps.moteur = async () => ({ ouvert: true, valides: new Set<string>(), plafondMensuelAtteint: false });
      f.deps.ecrireAppelMoteur = async () => true;
    }
    f.src.sources.clientPieces = { messages: { async create(params: { model: string; system?: unknown }) { appels.push(params); return repondre(appels.length === 1 ? REDIGE : JUGE); }, async countTokens() { return { input_tokens: 0 }; } } } as never;
    if (o.appris !== undefined) f.deps.appris = async () => o.appris!;
    if (o.redaction !== undefined) {
      const x = o.redaction;
      f.deps.redaction = async () => ({ ouvert: x.ouvert, plafondMensuelAtteint: x.atteint ?? false, appelsJour: x.appelsJour ?? 0, plafondJour: x.plafondJour ?? 30 });
      f.deps.depotRedaction = (passageId) => ({
        deposer: async (l, a) => { lignes.push(l); naissances.push(a); return a === null ? null : { naissance: 'creer', modeleId: naissances.filter((x) => x !== null).length }; },
        enregistrerAppel: async (usage, _m, j) => { couts.push([`${usage}@${passageId}`, j.inputTokens]); return true; },
        reemploi: async (id) => { reemplois.push(id); return true; },
      });
    }
    return { f, appels, lignes, naissances, couts, reemplois, versions };
  }
  const resume = (x: LigneSimulation) => [x.route, x.routeAujourdhui, x.motif, x.codeMessage, x.etape];

  it('absente ou coupée (`redaction_ombre_active` = non) : aucun appel, aucune ligne, aucun compte redaction_', async () => {
    for (const redaction of [undefined, { ouvert: false }]) {
      const m = monter(redaction === undefined ? {} : { redaction });
      const r = await executerOmbre(m.f.deps, CHAINE);
      assert.equal(r.issue, 'fait');
      assert.equal(m.appels.length + m.lignes.length, 0);
      assert.equal(Object.keys(r.comptes).some((k) => k.startsWith('redaction')), false);
    }
  });

  it('ouverte : rédacteur puis juge (aucun outil), ligne liée à la simulation, naissance demandée, coûts au passage d\'ombre ; la simulation porte le modèle né A1 en route cible (VOIEC-GARDES-REF7), version et première lecture identiques à coupée', async () => {
    const coupee = monter({ redaction: { ouvert: false } });
    await executerOmbre(coupee.f.deps, CHAINE);
    const m = monter({ redaction: { ouvert: true } });
    const r = await executerOmbre(m.f.deps, CHAINE);
    assert.equal(r.issue, 'fait');
    assert.deepEqual(m.appels.map((a) => a.model), [MODELE_REDACTION, MODELE_JUGE_REDACTION]);
    assert.deepEqual(m.appels.map(estJuge), [false, true]);
    assert.ok(m.appels.every((a) => !('tools' in a)), 'ni rédacteur ni juge n\'ont d\'outil');
    assert.equal(m.lignes.length, 1);
    const l = m.lignes[0]!;
    assert.deepEqual([l.simulation, l.intention, l.issue, l.juge], [{ filId: 'r', rang: 1, versionOmbre: 'routeur-ombre' }, 'autre_sav', 'ok', 'accepte']);
    assert.match(l.gabarit ?? '', /^Bonjour \{prenom\},\n\nNos formations/);
    assert.deepEqual(m.naissances, [{ intention: 'autre_sav', acte: 'information', socle: 'sans_commande', gabarit: l.gabarit }]);
    assert.deepEqual(m.couts, [['redaction@41', 10], ['juge_redaction@41', 10]]);
    assert.deepEqual([r.comptes.redaction_issue_ok, r.comptes.redaction_naissance_creer], [1, 1]);
    // Parité du routeur : la rédaction ne change ni la ligne de première lecture, ni la version de l'ombre. VOIEC-GARDES-REF7 (avant : simulation
    // identique à coupée) : la simulation porte le modèle né (A1) en route cible, envoi simulé A1 ; route du jour, motif et étape inchangés.
    assert.deepEqual(coupee.f.simulations.map(resume), [['exception', 'exception', 'intention_autre_sav_sans_flux', null, 'moteur_passe']]);
    assert.deepEqual(m.f.simulations.map(resume), [['modele_brow_x', 'exception', 'intention_autre_sav_sans_flux', 'A1', 'moteur_passe']]);
    assert.deepEqual(m.f.simulations[0]!.etatSimule?.envois.map((e) => e.code), ['A1']);
    assert.equal(r.comptes.redaction_reponse_simulee, 1);
    assert.deepEqual(m.f.lignes.map((x) => [x.route, x.motif, x.codeMessage]), coupee.f.lignes.map((x) => [x.route, x.motif, x.codeMessage]));
    assert.deepEqual(m.versions, coupee.versions);
  });

  it('moteur coupé : aucune rédaction (ses étapes n\'existent pas), compté redaction_sans_moteur', async () => {
    const m = monter({ moteur: false, redaction: { ouvert: true } });
    const r = await executerOmbre(m.f.deps, CHAINE);
    assert.equal(r.comptes.redaction_sans_moteur, 1);
    assert.equal(m.appels.length + m.lignes.length, 0);
  });

  it('plafond mensuel atteint, ou plafond du jour (`redaction_max_jour`) atteint : aucun appel, compté', async () => {
    const mois = monter({ redaction: { ouvert: true, atteint: true } });
    assert.equal((await executerOmbre(mois.f.deps, CHAINE)).comptes.redaction_plafond_mensuel, 1);
    const jour = monter({ redaction: { ouvert: true, appelsJour: 3, plafondJour: 3 } });
    assert.equal((await executerOmbre(jour.f.deps, CHAINE)).comptes.redaction_plafond_jour, 1);
    assert.equal(mois.appels.length + jour.appels.length, 0);
    const sous = monter({ redaction: { ouvert: true, appelsJour: 3, plafondJour: 4 } });
    await executerOmbre(sous.f.deps, CHAINE);
    assert.equal(sous.appels.length, 2);
  });

  it('R5 : un modèle appris actif entre au catalogue du moteur de l\'ombre ; choisi, il compte un réemploi et aucune rédaction', async () => {
    const fiche = ficheApprise({ id: 3, intention: 'autre_sav', acte: 'information', socle: 'sans_commande', gabarit: 'Bonjour {prenom},\n\nNos formations sont présentées sur notre site.' });
    const m = monter({ redaction: { ouvert: true }, appris: [fiche], choix: 'A3' });
    const r = await executerOmbre(m.f.deps, CHAINE);
    assert.deepEqual(m.f.simulations.map((x) => [x.codeMessage, x.etape, x.routeAujourdhui]), [['A3', 'moteur_choix', 'exception']], 'choisi en ombre, jamais une route du jour');
    assert.deepEqual(m.reemplois, [3]);
    assert.equal(m.appels.length, 0);
    assert.equal(r.comptes.modeles_appris_actifs, 1);
    assert.equal(r.comptes.redaction_reemploi, 1);
  });
});

// --- Sur Postgres jetable ---

// R10B-OMBRE-REGLAGE (= V2- = V4-) : l'ombre lit les réglages de décision du passage par la MÊME fonction (store/modeles.ts lireReglagesDuRouteur, jobs/passage.ts
// parametresDesReglages) et route comme lui ; vrai executerOmbre, vrai executerPassage, vraies décisions du routeur ; seuls les systèmes externes sont doublés.
const FERMES: ReglagesRouteur = {
  piecesOuvertes: false, manqueParLignes: false, renvoiSurManque: false, moteurEnvoi: false, brouillonsOuverts: [], reglagesReponses: { reponseReclamation: false, clotureFormule: false },
};
// Défauts lus en base vide depuis le 2026-11-22 (Simon) : brouillons T19 à T22 ouverts, suite après pièces ouverte, aucun flux coupé, aucune valeur.
const DEFAUTS: ReglagesRouteur = {
  ...FERMES, piecesOuvertes: true, brouillonsOuverts: ['T19', 'T20', 'T21', 'T22'], fluxCoupes: [], suitePiecesSansValidation: true, valeursRenseignees: {},
  leveesMoteur: [], // moteur partout (2026-11-23) : absent = aucune levée
  suite: { envoi: 'ombre', toursMax: 6, leveeMoteur: true, leveeRedaction: true, fusion: true }, // lot suites (2026-11-23) : absent = actif en ombre
  retourCoupe: false, // F9-TICKET-RETOUR-1202 : `geste_retour` absent = « à confirmer », T180 possible
};
describe('ombre : réglages de décision de la vague 3 (R10B-OMBRE-REGLAGE)', () => {
  const AUTH = { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' };
  const manque: SortieClassifieur = { ...nonRecu, intention: 'erreur_preparation', numero: '15400', passages: ['il manque un produit dans ma commande'] };
  // Un manque pur dans les lignes de Futurlog (deux unités commandées, une dans le colis), commande livrée en France la veille, voie 1 : fermé = commande_incomplete_r10,
  // `manque_prouve_par_lignes` = T4, avec `renvoi_sur_manque_lignes` = T64 (article_manquant_renvoi).
  function monterManque(reglages: ReglagesRouteur | undefined) {
    const fil: FilGmail = { id: 'm', messages: [{ ...msg({ id: 'm-c1', texte: 'Bonjour, il manque un produit dans ma commande 15400.' }), entetes: { 'message-id': '<m-c1@exemple.test>', ...AUTH } }, equipe('m-e1')] };
    const f = faux([cible('m')], { m: fil }, { classifier: () => ok(manque) });
    f.src.sources.lireExpeditions = async () => [{
      numero: '#15400', etat: 'Livrée', codeEtat: 90, lignesCommande: [{ codeProduit: 'PF0001', quantite: 2 }],
      colis: [{ transporteur: 'CPR_STD', numeroSuivi: 'S1', urlSuivi: null, dateExpedition: '2026-11-03', etat: null, codeEtat: 90, lignes: [{ codeProduit: 'PF0001', quantite: 1 }] }],
    }];
    f.src.sources.lireErreursCommandes = async () => new Set<string>();
    f.src.sources.commandeParNom = async (nom) => (nom === '#15400' ? { ...commande, pays: 'FR', livraisonLe: '2026-11-09T09:00:00Z' } : null);
    if (reglages !== undefined) f.deps.reglages = async () => reglages;
    return f;
  }
  const vue = (f: Faux) => f.simulations.map((x) => [x.route, x.codeMessage, x.motif]);

  it('absent ou tout fermé : le routeur d\'avant (commande_incomplete_r10), version sans argument de plus', async () => {
    for (const reglages of [undefined, FERMES]) {
      const f = monterManque(reglages);
      const versions: unknown[][] = [];
      f.deps.version = async (...a: unknown[]) => { versions.push(a); return 'routeur-ombre'; };
      assert.equal((await executerOmbre(f.deps, CHAINE)).issue, 'fait');
      assert.deepEqual(vue(f), [['exception', null, 'commande_incomplete_r10']]);
      assert.equal(versions[0]!.length, reglages === undefined ? 1 : 4, 'sans `reglages`, les arguments d\'avant');
    }
  });

  it('manque_prouve_par_lignes ouvert : T4 ; avec renvoi_sur_manque_lignes : article_manquant_renvoi ; renvoi seul : T4 jamais, la commande reste incomplète (manque non prouvé)', async () => {
    const lire = async (r: Partial<ReglagesRouteur>) => { const f = monterManque({ ...FERMES, ...r }); await executerOmbre(f.deps, CHAINE); return vue(f); };
    assert.deepEqual(await lire({ manqueParLignes: true }), [['flux_3', 'T4', 'erreur_preparation_justificatifs']]);
    assert.deepEqual(await lire({ manqueParLignes: true, renvoiSurManque: true }), [['flux_3', null, 'article_manquant_renvoi']]);
    assert.deepEqual(await lire({ renvoiSurManque: true }), [['exception', null, 'commande_incomplete_r10']]);
  });

  it('brouillons_ouverts : T21 choisi par le moteur est route du jour seulement si son code est ouvert (fermé par défaut)', async () => {
    const lire = async (ouverts: string[]) => {
      const fil: FilGmail = { id: 'b', messages: [{ ...msg({ id: 'b-c1', texte: 'Bonjour, avez-vous un magasin où je peux venir acheter vos produits directement ?', objet: 'Question' }), entetes: { 'message-id': '<b-c1@exemple.test>', ...AUTH } }, equipe('b-e1')] };
      const f = faux([cible('b')], { b: fil }, { classifier: () => ok({ ...nonRecu, intention: 'autre_sav', passages: ['avez-vous un magasin'] }) });
      f.src.sources.choisirModele = (message, liste) => choisirModele({ messages: { async create() {
        return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ modele: 'T21', citations: ['avez-vous un magasin'], confiance: 'haute' }) }], usage: { input_tokens: 10, output_tokens: 5 } };
      } } }, message, liste, { maxAttempts: 1, sleep: async () => {} });
      f.deps.moteur = async () => ({ ouvert: true, valides: new Set(['T21']), plafondMensuelAtteint: false });
      f.deps.reglages = async () => ({ ...FERMES, brouillonsOuverts: ouverts });
      await executerOmbre(f.deps, CHAINE);
      return f.simulations.map((x) => [x.route, x.routeAujourdhui, x.codeMessage, x.etape]);
    };
    assert.deepEqual(await lire([]), [['modele_brow_x', 'exception', 'T21', 'moteur_choix']]);
    assert.deepEqual(await lire(['T21']), [['modele_brow_x', 'modele_brow_x', 'T21', 'moteur_choix']]);
    assert.deepEqual(await lire(['T20']), [['modele_brow_x', 'exception', 'T21', 'moteur_choix']], 'un autre code ouvert n\'ouvre pas T21');
  });

  // Moteur partout (2026-11-23) : réglage `moteur_levees` lu par `reglages`, passé au routeur par le vrai passage (parametresDesReglages, entree.ts) ;
  // n° cité introuvable : T23 choisi par le moteur dans la simulation, jamais une route du jour ; levée fermée : exception d'origine, aucun appel.
  it('moteur_levees : numero_introuvable levé, T23 en simulation (route du jour exception), l\'exception d\'origine en ligne ; fermé : aucun appel (mutant : plomberie retirée)', async () => {
    const lire = async (levees: string[]) => {
      const fil: FilGmail = { id: 'n', messages: [{ ...msg({ id: 'n-c1', texte: 'Bonjour, où en est ma commande #15999 ? Je n\'ai aucune nouvelle depuis dix jours.', objet: 'Ma commande' }), entetes: { 'message-id': '<n-c1@exemple.test>', ...AUTH } }, equipe('n-e1')] };
      const f = faux([cible('n')], { n: fil }, { classifier: () => ok({ ...nonRecu, intention: 'suivi_colis', numero: '15999', passages: ['où en est ma commande'] }) });
      const appels: unknown[] = [];
      f.src.sources.choisirModele = (message, liste) => choisirModele({ messages: { async create() {
        appels.push(liste);
        return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ modele: 'T23', citations: ['où en est ma commande'], confiance: 'haute' }) }], usage: { input_tokens: 10, output_tokens: 5 } };
      } } }, message, liste, { maxAttempts: 1, sleep: async () => {} });
      f.deps.moteur = async () => ({ ouvert: true, valides: new Set(['T23']), plafondMensuelAtteint: false });
      f.deps.reglages = async () => ({ ...FERMES, leveesMoteur: levees });
      await executerOmbre(f.deps, CHAINE);
      return { appels: appels.length, sims: f.simulations.map((x) => [x.route, x.routeAujourdhui, x.codeMessage, x.motif, x.etape]), lignes: f.lignes.map((x) => [x.route, x.motif]) };
    };
    const ouvert = await lire(['numero_introuvable']);
    assert.equal(ouvert.appels, 1);
    assert.deepEqual(ouvert.sims, [['modele_brow_x', 'exception', 'T23', 'commande_introuvable_numero', 'moteur_choix']]);
    assert.deepEqual(ouvert.lignes, [['exception', 'numero_introuvable']]);
    const ferme = await lire([]);
    assert.equal(ferme.appels, 0);
    assert.deepEqual(ferme.sims.map((x) => [x[0], x[3]]), [['exception', 'numero_introuvable']]);
  });

  it('interrupteur des pièces : lu par `reglages` (une fois), jamais par `lecturePieces` quand `reglages` est posé ; il règle la version', async () => {
    const f = monterManque({ ...FERMES, piecesOuvertes: true });
    const lus: string[] = [];
    f.deps.lecturePieces = async () => { lus.push('pieces'); return false; };
    const versions: unknown[][] = [];
    f.deps.version = async (...a: unknown[]) => { versions.push(a); return 'routeur-ombre'; };
    await executerOmbre(f.deps, CHAINE);
    assert.deepEqual(lus, []);
    assert.equal(versions[0]![0], true);
  });

  it('parametresDesReglages : les quatre réglages de décision et les parcours (flux coupés, suite des pièces, valeurs), tels que lus (moteur_envoi reste hors des paramètres)', () => {
    const r: ReglagesRouteur = { piecesOuvertes: true, manqueParLignes: true, renvoiSurManque: true, moteurEnvoi: true, brouillonsOuverts: ['T21'], reglagesReponses: { reponseReclamation: true, clotureFormule: true },
      fluxCoupes: ['flux_2'], suitePiecesSansValidation: true, valeursRenseignees: { gamme_video: ['Gamme fictive'] } };
    assert.deepEqual(parametresDesReglages(r), { reglagesReponses: { reponseReclamation: true, clotureFormule: true }, manqueParLignes: true, renvoiSurManque: true, brouillonsOuverts: ['T21'],
      parcours: { fluxCoupes: ['flux_2'], suitePiecesSansValidation: true, valeursRenseignees: { gamme_video: ['Gamme fictive'] } } });
    assert.deepEqual(parametresDesReglages(FERMES), { reglagesReponses: { reponseReclamation: false, clotureFormule: false }, manqueParLignes: false, renvoiSurManque: false, brouillonsOuverts: [],
      parcours: { fluxCoupes: [], suitePiecesSansValidation: false, valeursRenseignees: {} } });
    for (const un of [{ reglagesReponses: { reponseReclamation: true, clotureFormule: false } }, { reglagesReponses: { reponseReclamation: false, clotureFormule: true } }]) {
      assert.notDeepEqual(parametresDesReglages({ ...FERMES, ...un }), parametresDesReglages(FERMES));
    }
  });

  it('empreinteOmbre : chaque réglage ouvert change la version, tout fermé laisse l\'empreinte d\'avant ; moteur_envoi n\'y entre pas (il ne change que la date d\'envoi)', async () => {
    const baseDe = { select: () => {
      const fin = Object.assign(Promise.resolve([]), { orderBy: async () => [], groupBy: async () => [] });
      return { from: () => ({ where: () => fin }) };
    } } as never;
    const v = (r?: ReglagesRouteur) => empreinteOmbre(baseDe, false, undefined, false, r);
    const avant = await v();
    assert.equal(await v(FERMES), avant, 'tout fermé : l\'empreinte d\'avant');
    const ouvertures: Partial<ReglagesRouteur>[] = [
      { manqueParLignes: true }, { renvoiSurManque: true }, { brouillonsOuverts: ['T21'] }, { brouillonsOuverts: ['T20', 'T21'] },
      { reglagesReponses: { reponseReclamation: true, clotureFormule: false } }, { reglagesReponses: { reponseReclamation: false, clotureFormule: true } },
      { leveesMoteur: ['piece_neutre'] }, { leveesMoteur: ['numero_introuvable', 'piece_neutre'] }, // moteur partout (2026-11-23)
    ];
    const versions = new Set<string>([avant]);
    for (const o of ouvertures) versions.add(await v({ ...FERMES, ...o }));
    assert.equal(versions.size, ouvertures.length + 1, 'neuf versions distinctes');
    assert.equal(await v({ ...FERMES, moteurEnvoi: true }), avant);
  });
});

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const RACINE = fileURLToPath(new URL('..', import.meta.url));

describe('ombre : délais de relance illisibles (revue du lot A)', () => {
  it('une lecture des délais en échec après l\'ouverture du passage le clôt en échec, jamais `en_cours` sans bilan', async () => {
    const f = faux([cible('a')], { a: repondu('a') });
    f.deps.delais = async () => { throw new Error('base indisponible'); };
    const r = await executerOmbre(f.deps, CHAINE);
    assert.equal(r.issue, 'echec');
    assert.equal(f.clotures.length, 1, 'le passage démarré est clos');
  });
});

// Étanchéité de l'ombre (Simon, 2026-11-23 : « éviter toute triche de l'IA, elle ne doit jamais voir la suite du fil ») : un mot repère placé dans les
// réponses de l'équipe, et cité par la cliente au rang 2, n'apparaît dans AUCUNE entrée d'un appel d'IA du service (A, B, suite, moteur, recours, pièces) ni
// dans aucune ligne écrite. Témoin : le même mot dans le message de la cliente est bien capté (la capture n'est pas muette). Vrai executerOmbre et vrai
// executerPassage en rejeu ; seuls les systèmes externes sont doublés.
describe('ombre : étanchéité, aucun texte de l\'équipe vers le service', () => {
  const SENT = 'ZORGLUBSENTINELLE';
  const MAGASIN = 'Bonjour, avez-vous un magasin où je peux venir acheter vos produits directement, sans passer par internet ?';
  const AUTH = { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' };
  const cliente = (id: string, date: string, texte: string): MessageGmail => ({ ...msg({ id, date, texte, objet: 'Question' }), entetes: { 'message-id': `<${id}@exemple.test>`, ...AUTH } });
  const sav = (id: string, date: string, texte: string): MessageGmail => msg({ id, de: BOITE, date, texte, objet: 'Re: Question' });
  const filAvec = (dansCliente: boolean): FilGmail => ({ id: 'x', messages: [
    cliente('x-c1', '2026-11-09T07:00:00Z', dansCliente ? `${MAGASIN} ${SENT}` : MAGASIN),
    sav('x-e1', '2026-11-09T08:00:00Z', `Bonjour, nous n'avons pas de boutique physique, référence ${SENT}.`),
    cliente('x-c2', '2026-11-10T07:00:00Z', `Merci ! Et livrez-vous en Suisse ?\n\nLe 9 nov. 2026, SAV a écrit :\n> Bonjour, nous n'avons pas de boutique physique, référence ${SENT}.`),
    // Lot R1 : bloc transféré par la cliente (réponse de l'équipe reprise dans un « message transféré »), au rang 2 aussi.
    cliente('x-c2b', '2026-11-10T07:30:00Z', `Je vous renvoie votre message.\n\n---------- Forwarded message ---------\nDe : SAV <${BOITE}>\nDate : lun. 9 nov. 2026\nObjet : Re: Question\nÀ : <cliente@exemple.test>\n\nBonjour, nous n'avons pas de boutique physique, référence ${SENT}.`),
    sav('x-e2', '2026-11-10T08:00:00Z', `Oui, nous livrons en Suisse. ${SENT}`),
  ] });
  const json = (texte: string) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: texte }], usage: { input_tokens: 1, output_tokens: 1 } });

  async function jouer(dansCliente: boolean, moteurOuvert: boolean): Promise<{ capte: string; ecrit: string; appels: string[] }> {
    const capte: unknown[] = [];
    const appels: string[] = [];
    const ecrit: unknown[] = [];
    for (const rangs of [{}, { rangsFaits: [1], etats: [[1, ETAT_SIMULE_VIDE]] as [number, EtatSimule | null][] }]) {
      const f = faux([cible('x')], { x: filAvec(dansCliente) }, rangs);
      const classe = (e: unknown): ResultatClassifieur => { capte.push(e); appels.push('classifieur'); return ok({ ...nonRecu, intention: 'autre_sav', passages: ['avez-vous un magasin'] }); };
      f.src.sources.classifierA = async (e) => classe(e);
      f.src.sources.classifierB = async (e) => classe(e);
      f.src.sources.classifierSuite = async (e) => { capte.push(e); appels.push('suite'); return { ok: false, modele: 'faux', usage, erreur: { motif: 'refus', detail: 'doublure', transitoire: false, fatale: false } }; };
      f.src.sources.choisirModele = (message, liste) => choisirModele({ messages: { async create(p: unknown) { capte.push(p); appels.push('moteur'); return json(JSON.stringify({ modele: 'passer_equipe', citations: ['avez-vous un magasin'], confiance: 'haute' })); } } } as never, message, liste, { maxAttempts: 1, sleep: async () => {} });
      f.src.sources.choisirRecours = choisirRecours({ messages: { async create(p: unknown) { capte.push(p); appels.push('recours'); return json(JSON.stringify({ decision: 'equipe', codes: [], action: 'aucune', raison_equipe: 'hors_liste', citations: ['avez-vous un magasin'], confiance: 'haute' })); } } } as never, { maxAttempts: 1, sleep: async () => {} });
      // Même client Claude pour les pièces, la base de connaissance et la voie C (clé du service) : toute requête de l'un d'eux est captée.
      f.src.sources.clientPieces = { messages: { async create(p: unknown) { capte.push(p); appels.push('claude_service'); return json('{}'); }, async countTokens() { return { input_tokens: 0 }; } } } as never;
      const deps: DepsOmbre = {
        ...f.deps,
        moteur: async () => ({ ouvert: moteurOuvert, valides: new Set<string>(), plafondMensuelAtteint: false }),
        recours: async () => ({ ouvert: true, maxJour: 60, motifs: [], plafondMensuelAtteint: false, appelsJour: 0 }),
        // Lot R1 : base de connaissance et voie C ouvertes aussi ; leurs candidates, lignes et requêtes sont captées.
        connaissance: async () => ({ ouvert: true, plafondMensuelAtteint: false, appelsJour: 0 }),
        depotBase: () => ({
          titres: async () => [], candidates: async (q: unknown) => { capte.push(q); appels.push('base'); return [{ id: 7, question: 'Boutique ?', reponse: 'En ligne seulement.', sujet: 'Boutique', produitTitre: null, sources: [], empreinte: 'e7' }]; },
          noterQuestion: async (q: unknown) => { capte.push(q); return 1; }, ecrire: async (l: unknown) => { ecrit.push(l); return 99; }, enregistrerAppel: async () => true,
        }) as never,
        redaction: async () => ({ ouvert: true, plafondMensuelAtteint: false, appelsJour: 0, plafondJour: 30 }),
        depotRedaction: () => ({ deposer: async (l: unknown) => { ecrit.push(l); appels.push('redaction'); return null; }, enregistrerAppel: async () => true, reemploi: async () => true }) as never,
      };
      const r = await executerOmbre(deps, CHAINE);
      assert.equal(r.issue, 'fait', JSON.stringify(r.comptes));
      assert.deepEqual(f.simulations.map((x) => x.rang), 'rangsFaits' in rangs ? [2] : [1, 2], 'rangs 1 et 2 simulés (le rang 2 avec la citation de l\'équipe), puis le rang 2 seul');
      ecrit.push(f.simulations, f.lignes);
    }
    return { capte: JSON.stringify(capte), ecrit: JSON.stringify(ecrit), appels };
  }

  it('mot repère des réponses de l\'équipe (et de sa citation au rang 2) absent de toute entrée d\'IA et de toute ligne ; témoin capté', async () => {
    // Moteur ouvert (il appelle l'IA, le recours se tait), puis moteur coupé (le recours appelle l'IA) : les deux chemins d'appel sont lus.
    for (const [moteurOuvert, attendu] of [[true, 'moteur'], [false, 'recours']] as const) {
      const r = await jouer(false, moteurOuvert);
      assert.ok(r.appels.includes('classifieur') && r.appels.includes(attendu), r.appels.join(' '));
      // Lot R1 : la base de connaissance (candidates puis appel) et la voie C ont bien lu ce rang (sinon le test serait muet pour elles).
      if (moteurOuvert) assert.ok(['base', 'claude_service', 'redaction'].every((x) => r.appels.includes(x)), r.appels.join(' '));
      assert.ok(r.capte.includes('avez-vous un magasin'), 'la capture lit bien les entrées');
      assert.ok(!r.capte.includes(SENT), `aucune entrée d'IA ne porte un texte de l'équipe (${attendu})`);
      assert.ok(!r.ecrit.includes(SENT), 'aucune ligne écrite ne porte un texte de l\'équipe');
      const temoin = await jouer(true, moteurOuvert);
      assert.ok(temoin.capte.includes(SENT), 'témoin : le mot dans le message de la cliente est capté');
    }
  });
});

describe('route d\'ombre sur Postgres (depsReelles, vrai stockage)', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let passageReel = 0;
  const ANCIENNE: Observation = { commande: '#15400', etat: 30, colise: true, premiereVue: new Date('2026-11-01T00:00:00Z'), derniereVue: new Date('2026-11-05T00:00:00Z'), etatDepuis: new Date('2026-11-01T00:00:00Z'), coliseDepuis: new Date('2026-11-01T00:00:00Z'), etatAvantVuLe: null, livreeVueLe: null };

  // Lignes de chaque table publique (hors journal de migration), JSON trié : l'état complet hors routes_ombre et passages.
  async function etat(sauf: string[] = []): Promise<Record<string, string>> {
    const tables = (await base.sql`select tablename from pg_tables where schemaname = 'public' order by tablename`).map((r) => r.tablename as string);
    const sortie: Record<string, string> = {};
    for (const t of tables.filter((x) => !sauf.includes(x))) {
      const lignes = await base.sql.unsafe(`select * from "${t}"`);
      sortie[t] = JSON.stringify(lignes.map((l) => JSON.stringify(l)).sort());
    }
    return sortie;
  }
  async function decisionReelle(filId: string, messageGmail: string): Promise<number> {
    await base.db.insert(s.fils).values({ id: filId, etat: 'HUMAIN', dernierMessage: messageGmail }).onConflictDoNothing();
    const [d] = await base.db.insert(s.decisions).values({
      passageId: passageReel, filId, messageGmail, versionRouteur: 'routeur-reel', route: 'exception', routeAujourdhui: 'exception', codeMessage: null,
      actions: [], motif: 'fil_humain', regle: 'R11 a', urgente: false,
    }).returning({ id: s.decisions.id });
    return d!.id;
  }

  before(async () => { base = ouvrir(URL_BASE!); });
  beforeEach(async () => {
    await base.sql`truncate passages, fils, decisions, observations_colis, parametres, routes_ombre, essais_ombre restart identity cascade`;
    const [p] = await base.db.insert(s.passages).values({ statut: 'reussi', mode: 'ombre', comptes: {} }).returning();
    passageReel = p!.id;
    await base.db.insert(s.observationsColis).values(ANCIENNE);
    // Recours en dernier ressort (lot 1) : absent = actif ; coupé ici, explicitement, pour les cas qui ne le mesurent pas (leurs sources n'ont pas de
    // choisirRecours). Les cas du recours le rouvrent (suppression de la ligne).
    await base.db.insert(s.parametres).values({ cle: 'recours_actif', valeur: 'non' });
  });
  after(async () => { await base?.fermer(); });

  it('a + h + g. de bout en bout : une ligne routes_ombre ; decisions, fils, observations_colis et toute autre table inchangés ; passage d\'ombre marqué rejeu', async () => {
    const id = await decisionReelle('a', 'a-c1');
    await base.db.insert(s.parametres).values({ cle: 'ombre_humain_active', valeur: 'oui' });
    const avant = await etat(['routes_ombre', 'essais_ombre', 'passages', 'sous_categories', 'simulations', 'appels_ia']);
    const src = sourcesFaux({ a: repondu('a') });
    const r = await executerOmbre({ ...depsReelles(base, BOITE, async () => src.sources, () => {}), maintenant: () => MAINTENANT }, CHAINE);
    assert.equal(r.issue, 'fait');
    assert.deepEqual(await etat(['routes_ombre', 'essais_ombre', 'passages', 'sous_categories', 'simulations', 'appels_ia']), avant, 'aucune autre table écrite (decisions, fils, observations_colis, envois, curseurs…) hors la vue sous_categories les simulations (tables d\'ombre) et le coût IA du passage (appels_ia) ; aucun avis ni concordance');
    // Coût des classifieurs de l'ombre (08af990) : une ligne par usage, rattachée au passage d'ombre, rien d'autre dans appels_ia.
    const [po] = await base.sql`select passage_id from routes_ombre`;
    assert.deepEqual((await base.sql`select usage, passage_id from appels_ia order by usage`).map((x) => [x.usage, x.passage_id]), [['tri_A', po!.passage_id], ['tri_B', po!.passage_id]], 'coût IA de l\'ombre écrit pour son passage');
    assert.deepEqual((await base.sql`select rang, decision_id, route from simulations`).map((x) => [x.rang, x.decision_id, x.route]), [[1, id, 'modele_brow_x']], 'une simulation de rang 1, sur la décision lue');
    assert.deepEqual((await base.sql`select texte_inattendu from simulations`).map((x) => x.texte_inattendu), [null], 'fil sans pièce : la colonne reste nulle (écrivain réel, vraie contrainte)');
    assert.deepEqual((await base.sql`select faits_masques, exclusion_dure from simulations`).map((x) => [x.faits_masques, x.exclusion_dure]), [[[], null]], 'REJEU-MASQUES-FENETRE : le fil ne cite aucune commande (T6 demande le n°), aucune expédition consultée, donc aucun masque (avant : futurlog_non_date posé par la fenêtre) ; route non exception : aucune exclusion dure');
    // Seule autre écriture permise : l'intention lue par la route d'ombre, recopiée pour l'affichage (jamais lue par le routeur).
    assert.deepEqual((await base.sql`select decision_id, source, intention, sous_categorie from sous_categories`).map((x) => [x.decision_id, x.source, x.sous_categorie]), [[id, 'ombre', null]]);
    assert.deepEqual((await base.sql`select decision_id, essais from essais_ombre`).map((e) => [e.decision_id, e.essais]), [[id, 1]], 'une tentative notée');
    const [l] = await base.db.select().from(routesOmbre);
    // Version de l'ombre : réglages de décision lus comme le passage (défauts du 2026-11-22 compris : brouillons ouverts, suite après pièces ouverte).
    const version = versionDuRouteur(undefined, await empreinteOmbre(base.db, undefined, undefined, false, await lireReglagesDuRouteur(base.db)));
    assert.deepEqual([l!.decisionId, l!.route, l!.codeMessage, l!.memeMessage, l!.versionOmbre, l!.versionDecision, l!.reponseEquipeGmailId], [id, 'modele_brow_x', 'T6', true, version, 'routeur-reel', 'a-e1']);
    const [p] = await base.sql`select statut, comptes from passages where id = ${l!.passageId}`;
    assert.equal(p!.statut, 'reussi');
    assert.deepEqual([p!.comptes.rejeu, p!.comptes.ombre_humain, p!.comptes.lignes_ombre], [1, 1, 1]);
    // Relance : déjà calculée, plus une cible ; la ligne n'est jamais réécrite.
    const r2 = await executerOmbre({ ...depsReelles(base, BOITE, async () => src.sources, () => {}), maintenant: () => MAINTENANT }, CHAINE);
    assert.equal(r2.issue, 'aucune_cible');
  });

  // H9, tranche 5 : une demande de remboursement en voie 1 sur une commande ancrée, jamais remboursée, devient une fiche SIMULÉE (aucun geste), rattachée
  // au dossier de la décision rejouée, comptée à part dans le bilan ; rejouée, aucune seconde fiche ; hors voie 1 (non authentifiée), aucune fiche.
  it('fiche de remboursement simulée : écrite par le vrai stockage, comptée à part, jamais en double ; hors voie 1, aucune', async () => {
    await base.sql`truncate fiches_remboursement, dossiers_fils, dossiers restart identity cascade`;
    const AUTH = { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' };
    const demande = (id: string, entetes: Record<string, string>): FilGmail => ({ id, messages: [
      { ...msg({ id: `${id}-c1`, texte: 'Bonjour, pour ma commande #15400 je voudrais être remboursée, merci.' }), entetes: { 'message-id': `<${id}-c1@exemple.test>`, ...entetes } },
      equipe(`${id}-e1`),
    ] });
    const avecDossier = async (filId: string): Promise<number> => {
      const id = await decisionReelle(filId, `${filId}-c1`);
      const [d] = await base.sql`insert into dossiers (commande, etat, maj_le) values ('#15400', 'HUMAIN', now()) returning id`;
      await base.sql`update decisions set dossier_id = ${d!.id} where id = ${id}`;
      return d!.id as number;
    };
    const d1 = await avecDossier('r1');
    await avecDossier('r2');
    await base.db.insert(s.parametres).values({ cle: 'ombre_humain_active', valeur: 'oui' });
    const rembourse: SortieClassifieur = { ...nonRecu, intention: 'autre_sav', numero: '15400', passages: ['je voudrais être remboursée'] };
    const src = sourcesFaux({ r1: demande('r1', AUTH), r2: demande('r2', {}) }, () => ok(rembourse));
    const r = await executerOmbre({ ...depsReelles(base, BOITE, async () => src.sources, () => {}), maintenant: () => MAINTENANT }, CHAINE);
    assert.equal(r.issue, 'fait');
    const fiches = await base.sql`select dossier_id, commande, regle, simulee, etat, montant_propose_centimes, deja_rembourse_centimes, manques from fiches_remboursement`;
    assert.deepEqual(fiches.map((f) => [f.dossier_id, f.commande, f.regle, f.simulee, f.etat, f.montant_propose_centimes, f.deja_rembourse_centimes]), [[d1, '#15400', 'sans_regle', true, 'a_valider', null, 0]], 'une seule fiche, simulée, sans règle (commande expédiée : seule l’annulation avant tout colisage a une règle), déjà remboursé gardé à 0 ; le fil non authentifié n’en a aucune');
    assert.equal(r.comptes.ombre_fiche_remboursement_creee, 1, 'comptée à part dans le bilan du passage d’ombre');
    assert.deepEqual(Object.keys(r.comptes).filter((k) => k.startsWith('ombre_fiche_')), ['ombre_fiche_remboursement_creee'], 'le fil hors voie 1 n’a tenté aucune fiche');
    const [p] = await base.sql`select comptes from passages where id = ${r.passageId}`;
    assert.equal(p!.comptes.ombre_fiche_remboursement_creee, 1);
    // Rejouée sous une autre version (nouveau calcul) : la même fiche, jamais une seconde.
    await base.sql`delete from simulations`;
    await base.sql`delete from routes_ombre`;
    await base.sql`delete from essais_ombre`;
    const r2 = await executerOmbre({ ...depsReelles(base, BOITE, async () => src.sources, () => {}), maintenant: () => MAINTENANT }, CHAINE);
    assert.equal(r2.comptes.ombre_fiche_remboursement_existe, 1);
    assert.equal((await base.sql`select count(*)::int as n from fiches_remboursement`)[0]!.n, 1);
  });

  // H12 b, lot E : une demande de modification d'adresse en voie 1, commande à l'état 1 sans colis et non expédiée dans Shopify, devient une fiche de
  // geste SIMULÉE (position `ombre`, aucune empreinte d'adresse), comptée à part ; jamais confirmable, jamais lue par l'exécuteur ; aucune source
  // d'écriture n'existe dans l'ombre (seules des lectures sont appelées) ; rejouée, la même fiche ; hors voie 1, aucune.
  it('lot E : fiche de geste simulée par le vrai stockage, comptée à part, jamais exécutable ; seules des lectures appelées ; hors voie 1, aucune', async () => {
    await base.sql`truncate gestes, dossiers_fils, dossiers restart identity cascade`;
    const AUTH = { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' };
    const demande = (id: string, entetes: Record<string, string>): FilGmail => ({ id, messages: [
      { ...msg({ id: `${id}-c1`, texte: 'Bonjour, je me suis trompée d\'adresse de livraison pour ma commande #15400, pouvez-vous la modifier ? Merci.' }), entetes: { 'message-id': `<${id}-c1@exemple.test>`, ...entetes } },
      equipe(`${id}-e1`),
    ] });
    const avecDossier = async (filId: string): Promise<number> => {
      const id = await decisionReelle(filId, `${filId}-c1`);
      const [d] = await base.sql`insert into dossiers (commande, etat, maj_le) values ('#15400', 'HUMAIN', now()) returning id`;
      await base.sql`update decisions set dossier_id = ${d!.id} where id = ${id}`;
      return d!.id as number;
    };
    const d1 = await avecDossier('g1');
    await avecDossier('g2');
    await base.db.insert(s.parametres).values({ cle: 'ombre_humain_active', valeur: 'oui' });
    const modification: SortieClassifieur = { ...nonRecu, intention: 'modification', numero: '15400', passages: ['trompée d\'adresse de livraison'] };
    const src = sourcesFaux({ g1: demande('g1', AUTH), g2: demande('g2', {}) }, () => ok(modification));
    src.sources.lireExpeditions = async () => [{ numero: '#15400', etat: 'Reçue', codeEtat: 1, lignesCommande: null, colis: [] }];
    src.sources.commandeParNom = async (nom) => (nom === '#15400' ? { ...commande, statutExpedition: 'UNFULFILLED' } : null);
    const r = await executerOmbre({ ...depsReelles(base, BOITE, async () => src.sources, () => {}), maintenant: () => MAINTENANT }, CHAINE);
    assert.equal(r.issue, 'fait');
    const g = await base.sql`select dossier_id, commande, type, voie, etape, simule, position, etat, empreinte_adresse, pays_garde, ticket_id from gestes`;
    assert.deepEqual(g.map((x) => [x.dossier_id, x.commande, x.type, x.voie, x.etape, x.simule, x.position, x.etat, x.empreinte_adresse, x.pays_garde, x.ticket_id]),
      [[d1, '#15400', 'adresse', 'ticket_f7', 'ticket_f7', true, 'ombre', 'a_confirmer', null, null, null]], 'une fiche simulée, sans adresse ; le fil non authentifié n\'en a aucune');
    assert.deepEqual(Object.keys(r.comptes).filter((k) => k.startsWith('ombre_fiche_')), ['ombre_fiche_geste_creee']);
    assert.deepEqual(Object.keys(src.appels).filter((m) => !['listerFils', 'lireFil', 'lireExpeditions', 'commandeParNom', 'commandesDuClient', 'classifier', 'suiviDeCommande'].includes(m)), [], 'lectures seules');
    const { gestesAExecuter, confirmerGeste } = await import('../store/gestes.ts');
    assert.deepEqual(await gestesAExecuter(base.db), [], 'jamais lue par l\'exécuteur');
    assert.equal((await confirmerGeste(base.db, g[0]!.id ?? 1, 'myriam@exemple.test')).ok, false, 'jamais confirmable');
    await base.sql`delete from simulations`;
    await base.sql`delete from routes_ombre`;
    await base.sql`delete from essais_ombre`;
    const r2 = await executerOmbre({ ...depsReelles(base, BOITE, async () => src.sources, () => {}), maintenant: () => MAINTENANT }, CHAINE);
    assert.equal(r2.comptes.ombre_fiche_geste_existe, 1);
    assert.equal((await base.sql`select count(*)::int as n from gestes`)[0]!.n, 1);
  });

  // Lot D, REMBOURSEMENT-MONTANTS-LUS : la fiche simulée lit les montants de sa commande (une requête Shopify, décodée par le vrai décodeur du connecteur
  // sur une réponse fictive) ; le total payé lu est gardé sur la fiche, la lecture est comptée dans le bilan du passage. Une lecture en échec n'empêche pas
  // la fiche (manques écrits), comptée à part.
  it('lot D : fiche simulée avec les montants lus dans Shopify (vrai décodeur) ; lecture en échec : fiche sans montants, comptée', async () => {
    await base.sql`truncate fiches_remboursement, dossiers_fils, dossiers restart identity cascade`;
    const AUTH = { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' };
    const fil: FilGmail = { id: 'm1', messages: [
      { ...msg({ id: 'm1-c1', texte: 'Bonjour, pour ma commande #15400 je voudrais être remboursée, merci.' }), entetes: { 'message-id': '<m1-c1@exemple.test>', ...AUTH } },
      equipe('m1-e1'),
    ] };
    const id = await decisionReelle('m1', 'm1-c1');
    const [d] = await base.sql`insert into dossiers (commande, etat, maj_le) values ('#15400', 'HUMAIN', now()) returning id`;
    await base.sql`update decisions set dossier_id = ${d!.id} where id = ${id}`;
    await base.db.insert(s.parametres).values({ cle: 'ombre_humain_active', valeur: 'oui' });
    const rembourse: SortieClassifieur = { ...nonRecu, intention: 'autre_sav', numero: '15400', passages: ['je voudrais être remboursée'] };
    const src = sourcesFaux({ m1: fil }, () => ok(rembourse));
    const eur = (amount: string) => ({ shopMoney: { amount, currencyCode: 'EUR' } });
    const lus: string[] = [];
    src.sources.montantsDeCommande = async (n) => {
      lus.push(n);
      return decoderMontants({
        name: n, currencyCode: 'EUR', presentmentCurrencyCode: 'EUR', taxesIncluded: true, displayFinancialStatus: 'PAID', totalPriceSet: eur('44.90'), subtotalPriceSet: eur('40.00'),
        totalDiscountsSet: eur('0.00'), totalTaxSet: eur('7.48'), totalRefundedSet: eur('0.00'), refunds: [],
        shippingLines: { nodes: [{ title: 'Livraison fictive', discountedPriceSet: eur('4.90') }], pageInfo: { hasNextPage: false } },
        lineItems: { nodes: [{ title: 'Produit fictif', quantity: 1, discountedTotalSet: eur('40.00') }], pageInfo: { hasNextPage: false } },
      });
    };
    const r = await executerOmbre({ ...depsReelles(base, BOITE, async () => src.sources, () => {}), maintenant: () => MAINTENANT }, CHAINE);
    assert.equal(r.issue, 'fait');
    assert.deepEqual(lus, ['#15400'], 'une lecture, pour la commande de la fiche');
    const [f] = await base.sql`select regle, total_paye_centimes, deja_rembourse_centimes, montant_propose_centimes, manques from fiches_remboursement`;
    assert.deepEqual([f!.regle, f!.total_paye_centimes, f!.deja_rembourse_centimes, f!.montant_propose_centimes, f!.manques], ['sans_regle', 4490, 0, null, []], 'total payé lu et gardé ; sans règle : jamais de montant');
    assert.equal(r.comptes.ombre_montants_lue, 1);
    // Lecture en échec : la fiche naît quand même, sans total, et l'échec est compté (aucune cause gardée).
    await base.sql`truncate fiches_remboursement, simulations, routes_ombre, essais_ombre restart identity cascade`;
    src.sources.montantsDeCommande = async () => { throw new Error('#15400 refusée'); };
    const r2 = await executerOmbre({ ...depsReelles(base, BOITE, async () => src.sources, () => {}), maintenant: () => MAINTENANT }, CHAINE);
    const [g] = await base.sql`select total_paye_centimes, deja_rembourse_centimes from fiches_remboursement`;
    assert.deepEqual([g!.total_paye_centimes, g!.deja_rembourse_centimes], [null, 0]);
    assert.equal(r2.comptes.ombre_montants_echec, 1);
    assert.equal(r2.comptes.ombre_fiche_remboursement_creee, 1);
  });

  // Pièce jointe non demandée (R2.2, mesure) : le vrai stockage reçoit A et B lus sur le texte (comparable), mais la catégorie affichée (sous_categories,
  // copie de l'intention de la route d'ombre) n'est pas écrite pour ce motif.
  it('pièce non demandée : lignes routes_ombre et simulations avec les lectures du texte, aucune ligne sous_categories, A et B appelés', async () => {
    const fil: FilGmail = { id: 'p', messages: [{
      ...client('p-c1'), texte: 'Bonjour, j\'ai reçu un mauvais produit dans ma commande 15400 (75001 Paris), voici la photo du produit reçu.', piecesJointes: true,
      pieces: [{ cle: '1', nom: 'CNI_Canari.jpg', type: 'image/jpeg', taille: 90000, attachmentId: 'ANG1', enLigne: false, emailJoint: false }], nomsPieces: ['CNI_Canari.jpg'],
    }, equipe('p-e1')] };
    await decisionReelle('p', 'p-c1');
    await base.db.insert(s.parametres).values({ cle: 'ombre_humain_active', valeur: 'oui' });
    const src = sourcesFaux({ p: fil }, () => ok({ ...nonRecu, intention: 'erreur_preparation', numero: '15400', passages: ['reçu un mauvais produit'] }));
    const r = await executerOmbre({ ...depsReelles(base, BOITE, async () => src.sources, () => {}), maintenant: () => MAINTENANT }, CHAINE);
    assert.equal(r.issue, 'fait');
    assert.equal(src.appels.classifier, 2, 'A et B appelés une fois chacun');
    const [l] = await base.db.select().from(routesOmbre);
    assert.deepEqual([l!.route, l!.motif, l!.intentionA, l!.intentionB, l!.sansClassifieur], ['exception', 'piece_jointe_inattendue', 'erreur_preparation', 'erreur_preparation', false]);
    assert.deepEqual((await base.sql`select motif, intention_a, sans_classifieur from simulations`).map((x) => [x.motif, x.intention_a, x.sans_classifieur]), [['piece_jointe_inattendue', 'erreur_preparation', false]]);
    assert.equal((await base.sql`select count(*)::int as n from sous_categories`)[0]!.n, 0, 'la lecture du texte ne devient pas la catégorie affichée');
    // Chemin réel jusqu'à la contrainte : la sous-raison du texte est relue en SQL (trois clés, codes seulement), motif de la simulation inchangé.
    const [t] = await base.sql`select motif, texte_inattendu from simulations`;
    assert.equal(t!.motif, 'piece_jointe_inattendue');
    assert.ok(t!.texte_inattendu !== null, 'sous-raison écrite pour le fil à pièce non demandée');
    assert.deepEqual(Object.keys(t!.texte_inattendu).sort(), ['lu', 'motif', 'route']);
    assert.equal(t!.texte_inattendu.lu, true);
    assert.match(String(t!.texte_inattendu.motif), /^[A-Za-z0-9_.:-]{1,200}$/);
    assert.ok(Object.keys(r.comptes).includes(`sousraison_piece_jointe_inattendue_texte_${t!.texte_inattendu.motif}`), 'même motif que le compte agrégé');
    assert.ok(Object.keys(r.comptes).some((k) => k.startsWith('sousraison_piece_jointe_inattendue_texte_')));
  });

  // Revue logique, constat 1 : un fil coupé par le budget de simulations redevient cible (vraie requête requeteCiblesOmbre, vrai stockage), et la
  // seconde exécution calcule les rangs manquants ; tous écrits, le fil n'est plus cible.
  // Revue adverse de la tranche 2 : le plafond mensuel du moteur (G16) par la VRAIE lecture (depsReelles, lireCouts), jamais une doublure.
  it('moteur : interrupteur ouvert ; plafond absent = non atteint ; dépense du mois au-dessus du plafond = atteint ; lecture des coûts en échec = atteint', async () => {
    await base.sql`truncate appels_ia restart identity`;
    try {
      await base.sql`insert into parametres (cle, valeur) values ('moteur_actif', 'oui')`;
      const lire = (b: Base) => depsReelles(b, BOITE, async () => { throw new Error('jamais lu'); }, () => {}).moteur!();
      const absent = await lire(base);
      assert.deepEqual([absent.ouvert, absent.plafondMensuelAtteint], [true, false], 'plafond absent');
      await base.sql`insert into parametres (cle, valeur) values (${CLE_PLAFOND_COUT}, '1')`;
      assert.equal((await lire(base)).plafondMensuelAtteint, false, 'aucune dépense : sous le plafond');
      assert.ok(await enregistrerAppel(base.db, { usage: 'moteur', modele: MODELE_MOTEUR, jetons: { inputTokens: 20_000_000, cacheCreationTokens: 0, cacheReadTokens: 0, outputTokens: 0 } })); // Haiku 5.5 : 20 millions d'entrée = 2 $, au-dessus du plafond de 1 $
      assert.equal((await lire(base)).plafondMensuelAtteint, true, 'dépense du mois au-dessus du plafond');
      await base.sql`truncate appels_ia restart identity`;
      // Lecture des coûts en échec (db.execute rejette ; l'interrupteur se lit par db.select) : tenu pour atteint, aucun appel.
      const enPanne = new Proxy(base.db, { get(t, k) {
        if (k === 'execute') return async () => { throw new Error('panne'); };
        const v = Reflect.get(t, k, t) as unknown;
        return typeof v === 'function' ? (v as (...x: unknown[]) => unknown).bind(t) : v;
      } });
      const panne = await lire({ ...base, db: enPanne } as Base);
      assert.deepEqual([panne.ouvert, panne.plafondMensuelAtteint], [true, true], 'lecture en échec');
    } finally {
      await base.sql`truncate appels_ia restart identity`;
    }
  });
  // Revue de la tranche 3a (H10) : les codes incomplets par la VRAIE lecture (depsReelles, codesIncomplets, texte actif en base) ; marqueur posé en SQL
  // (le magasin refuse un marqueur non déclaré pour T21), retiré ensuite.
  // Lot K4 : réponse tirée de la base, de bout en bout sur le vrai stockage (depsReelles, vraies lectures des réglages, vraies candidates en SQL,
  // vrai traiterParLaBase). Seuls Gmail, les classifieurs et le client de Claude sont doublés. Écrit reponses_base et appels_ia, rien d'autre.
  it('base de connaissance ouverte : une ligne reponses_base (ombre, simulée, fil et rang), coût reponse_base du passage d\'ombre ; toute autre table inchangée', async () => {
    await base.sql`truncate appels_ia, reponses_base, connaissance_versions, connaissance_entrees, connaissance_questions restart identity cascade`;
    try {
      await decisionReelle('k', 'k-c1');
      // Voie C : la rédaction (absente = active en ombre) est coupée ici, ce test ne mesure que la base ; elle a son propre test de bout en bout ci-dessous.
      await base.sql`insert into parametres (cle, valeur) values ('ombre_humain_active', 'oui'), ('moteur_actif', 'oui'), ('connaissance_ombre_active', 'oui'), ('redaction_ombre_active', 'non')`;
      const info = await creerInformation(base.db, { origine: 'equipe', sujet: 'Boutique', question: 'Avez-vous un magasin physique ?', reponse: 'Brow.X Professionnel vend ses produits en ligne seulement.', sources: [], auteur: 'myriam@exemple.test', etat: 'verifiee' });
      const TABLES = ['routes_ombre', 'essais_ombre', 'passages', 'sous_categories', 'simulations', 'appels_ia', 'reponses_base'];
      const avant = await etat(TABLES);
      const QUESTION = 'Bonjour, avez-vous un magasin où je peux venir acheter vos produits directement, sans passer par internet ?';
      const fil: FilGmail = { id: 'k', messages: [{ ...msg({ id: 'k-c1', texte: QUESTION, objet: 'Question' }), entetes: { 'message-id': '<k-c1@exemple.test>', 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' } }, equipe('k-e1')] };
      const src = sourcesFaux({ k: fil }, () => ok({ ...nonRecu, intention: 'autre_sav', passages: ['avez-vous un magasin'] }));
      const repondre = (brut: unknown) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(brut) }], usage: { input_tokens: 10, output_tokens: 5 } });
      src.sources.choisirModele = (message, liste) => choisirModele({ messages: { async create() { return repondre({ modele: 'passer_equipe', citations: ['avez-vous un magasin'], confiance: 'haute' }); } } }, message, liste, { maxAttempts: 1, sleep: async () => {} });
      const appelsBase: unknown[] = [];
      src.sources.clientPieces = { messages: { async create(p: unknown) {
        appelsBase.push(p);
        return repondre({ couverte: true, phrases: [{ contenu: 'Brow.X Professionnel vend ses produits en ligne seulement.', informations: [info.id] }], question_reformulee: 'Boutique physique ?', citations: ['avez-vous un magasin où je peux'], confiance: 'haute' });
      }, async countTokens() { return { input_tokens: 0 }; } } };
      const r = await executerOmbre({ ...depsReelles(base, BOITE, async () => src.sources, () => {}), maintenant: () => MAINTENANT }, CHAINE);
      assert.equal(r.issue, 'fait');
      assert.equal(appelsBase.length, 1);
      assert.equal(r.comptes.base_issue_ok, 1);
      assert.deepEqual(await etat(TABLES), avant, 'aucune autre table écrite (connaissance_entrees, connaissance_questions, decisions…)');
      const [po] = await base.sql`select passage_id, version_ombre from simulations`;
      const lignes = await base.sql`select chemin, jeu, issue, simulee, fil_id, rang, version_ombre, entrees, gabarit from reponses_base`;
      assert.deepEqual(lignes.map((l) => [l.chemin, l.jeu, l.issue, l.simulee, l.fil_id, l.rang, l.version_ombre, l.entrees]), [['ombre', 'confirme', 'ok', true, 'k', 1, po!.version_ombre, [info.id]]]);
      assert.match(lignes[0]!.gabarit as string, /^Bonjour \{prenom\},\n\nBrow\.X Professionnel vend/);
      assert.deepEqual((await base.sql`select passage_id from appels_ia where usage = 'reponse_base'`).map((x) => x.passage_id), [po!.passage_id]);
      // La version de l'ombre porte la base ouverte : une autre empreinte que base coupée.
      assert.notEqual(await empreinteOmbre(base.db, false, { ouvert: true, valides: new Set() }, true), await empreinteOmbre(base.db, false, { ouvert: true, valides: new Set() }));
    } finally {
      await base.sql`truncate appels_ia, reponses_base, connaissance_versions, connaissance_entrees, connaissance_questions restart identity cascade`;
    }
  });
  // Fiches générales semées « À vérifier » (2026-11-24) : vraies candidates en SQL. Le jeu `confirme` ne les voit qu'en ombre, le jeu `auto` jamais ; de
  // bout en bout (depsReelles), une demande de facture sans flux reçoit la fiche facture en ombre, veto « facture » levé, une ligne reponses_base.
  it('fiches générales semées « À vérifier » : idempotentes, lues quand leur texte est celui du dépôt (BASE-NON-VALIDEE-1221) ; vérifiées, réponse de la base rendue sur une demande de facture', async () => {
    await base.sql`truncate appels_ia, reponses_base, connaissance_versions, connaissance_entrees, connaissance_questions restart identity cascade`;
    try {
      assert.deepEqual(await semerFichesGenerales(base.db, FICHES_GENERALES), { creees: FICHES_GENERALES.length, existantes: 0 });
      assert.deepEqual(await semerFichesGenerales(base.db, FICHES_GENERALES), { creees: 0, existantes: FICHES_GENERALES.length });
      assert.deepEqual((await base.sql`select etat, origine, count(*)::int as n from connaissance_entrees group by 1, 2`).map((l) => [l.etat, l.origine, l.n]), [['proposee', 'equipe', FICHES_GENERALES.length]]);
      const depot = depotBase(base.db, async () => true);
      const mots = ['facture', 'commande'];
      // BASE-NON-VALIDEE-1221 (remplace la décision du 2026-12-15) : une fiche semée dont le texte est celui du dépôt est lue « À vérifier », quel que soit le jeu ;
      // une fiche semée d'un texte plus ancien du dépôt ne l'est pas.
      for (const d of [{ jeu: 'confirme' as const }, { jeu: 'confirme' as const, ombre: true }, { jeu: 'auto' as const }, { jeu: 'auto' as const, ombre: true }]) {
        assert.ok((await depot.candidates({ mots, produitIds: [], limite: 12, ...d })).length >= 1, `« À vérifier » du dépôt : lue ${JSON.stringify(d)}`);
      }
      await base.sql`update connaissance_entrees set empreinte = md5('ancienne' || id) || md5(id::text) where origine = 'equipe' and cree_par = 'service'`;
      assert.equal((await depot.candidates({ mots, produitIds: [], limite: 12, jeu: 'auto' })).length, 0, '« À vérifier » d\'un texte plus ancien du dépôt : jamais lue');
      await base.sql`update connaissance_entrees set etat = 'verifiee', verifiee_par = 'equipe@exemple.test', verifiee_le = now() where origine = 'equipe' and cree_par = 'service'`;
      for (const jeu of ['confirme', 'auto'] as const) assert.ok((await depot.candidates({ mots, produitIds: [], jeu, ombre: true, limite: 12 })).length >= 1, `vérifiées : lues (${jeu})`);
      const enOmbre = await depot.candidates({ mots, produitIds: [], jeu: 'confirme', ombre: true, limite: 12 });
      assert.ok(enOmbre.length >= 1 && enOmbre.every((c) => c.proposee !== true), JSON.stringify(enOmbre.map((c) => c.question)));
      const facture = enOmbre.find((c) => c.question === 'Où trouver la facture d’une commande ?')!;
      assert.ok(facture, JSON.stringify(enOmbre.map((c) => c.question)));

      await decisionReelle('kf', 'kf-c1');
      await base.sql`insert into parametres (cle, valeur) values ('ombre_humain_active', 'oui'), ('moteur_actif', 'oui'), ('connaissance_ombre_active', 'oui'), ('redaction_ombre_active', 'non')`;
      const TABLES = ['routes_ombre', 'essais_ombre', 'passages', 'sous_categories', 'simulations', 'appels_ia', 'reponses_base'];
      const avant = await etat(TABLES);
      const CITEF = 'obtenir la facture de ma commande';
      const fil: FilGmail = { id: 'kf', messages: [{ ...msg({ id: 'kf-c1', texte: 'Bonjour, comment obtenir la facture de ma commande pour mon institut ?', objet: 'Question' }), entetes: { 'message-id': '<kf-c1@exemple.test>', 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' } }, equipe('kf-e1')] };
      const src = sourcesFaux({ kf: fil }, () => ok({ ...nonRecu, intention: 'facture', passages: [CITEF] }));
      const repondre = (brut: unknown) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(brut) }], usage: { input_tokens: 10, output_tokens: 5 } });
      src.sources.choisirModele = (message, liste) => choisirModele({ messages: { async create() { return repondre({ modele: 'passer_equipe', citations: [CITEF], confiance: 'haute' }); } } }, message, liste, { maxAttempts: 1, sleep: async () => {} });
      src.sources.clientPieces = { messages: { async create() {
        return repondre({ couverte: true, phrases: [{ contenu: facture.reponse, informations: [facture.id] }], question_reformulee: 'Où trouver une facture ?', citations: [CITEF], confiance: 'haute' });
      }, async countTokens() { return { input_tokens: 0 }; } } };
      const r = await executerOmbre({ ...depsReelles(base, BOITE, async () => src.sources, () => {}), maintenant: () => MAINTENANT }, CHAINE);
      assert.equal(r.issue, 'fait');
      assert.equal(r.comptes.base_issue_ok, 1, JSON.stringify(r.comptes));
      assert.equal(r.comptes.base_veto_leve_facture, 1, JSON.stringify(r.comptes));
      assert.equal(r.comptes.base_candidates_proposees_ombre ?? 0, 0, 'aucune candidate « À vérifier » : ' + JSON.stringify(r.comptes));
      assert.deepEqual(await etat(TABLES), avant, 'aucune autre table écrite');
      const lignes = await base.sql`select chemin, jeu, issue, simulee, entrees from reponses_base`;
      assert.deepEqual(lignes.map((l) => [l.chemin, l.jeu, l.issue, l.simulee]), [['ombre', 'confirme', 'ok', true]]);
      assert.ok((lignes[0]!.entrees as number[]).includes(facture.id), JSON.stringify(lignes[0]!.entrees));
    } finally {
      await base.sql`truncate appels_ia, reponses_base, connaissance_versions, connaissance_entrees, connaissance_questions restart identity cascade`;
    }
  });
  // VOIEC-GARDES-REF7, KB-CANDIDATES-1126 (rejeu ref16 : la bonne fiche générale hors des 8 places), puis KB-PERTINENCE-1202 : en ombre, les fiches générales
  // PERTINENTES (un mot en commun, au plus GENERALES_CLASSEES_MAX) sont montrées, en plus des 8 classées. Décor : des fiches Shopify en ligne qui citent « livrez »
  // plusieurs fois saturent le classement plein texte (limite 8) ; « livrez » ne figure dans aucune fiche générale, « livraison » dans celles qui restent.
  // Les fiches de livraison entrent quand même, une fois vérifiées (décision du 2026-12-15 : « À vérifier » jamais lue, ombre ou non).
  it('fiches générales : les pertinentes montrées en ombre, en plus des 8 fiches Shopify qui saturent le classement', async () => {
    await base.sql`truncate appels_ia, reponses_base, connaissance_versions, connaissance_entrees, connaissance_questions restart identity cascade`;
    try {
      await semerFichesGenerales(base.db, FICHES_GENERALES);
      await base.sql`update connaissance_entrees set origine = 'fiche_shopify', produit_id = 1000 + id, empreinte_fiche = empreinte, produit_en_ligne = true, etat = 'verifiee', verifiee_par = 'equipe', verifiee_le = now(), cle_recherche = cle_recherche || ' livrez livrez livrez'
        where question not like '%livraison%'`;
      const depot = depotBase(base.db, async () => true);
      const lues = async (ombre: boolean) => depot.candidates({ mots: ['livrez', 'livraison'], produitIds: [], jeu: 'confirme', ombre, limite: 8 });
      assert.ok((await lues(true)).filter((c) => c.generale === true).length >= 1, 'fiches du dépôt « À vérifier » : montrées (BASE-NON-VALIDEE-1221)');
      await base.sql`update connaissance_entrees set etat = 'verifiee', verifiee_par = 'equipe@exemple.test', verifiee_le = now() where origine = 'equipe' and cree_par = 'service'`;
      const enOmbre = await lues(true);
      const [equipe] = await base.sql`select count(*)::int as n from connaissance_entrees where origine = 'equipe'`;
      // KB-BOUTIQUE-1126 : 81 fiches ; les fiches restées « équipe » ici sont celles dont la question dit « livraison », plus nombreuses que les 8 places.
      assert.ok(equipe!.n > 8, String(equipe!.n));
      const generales = enOmbre.filter((c) => c.generale === true).map((c) => c.question);
      assert.equal(generales.length, Math.min(equipe!.n, GENERALES_CLASSEES_MAX), JSON.stringify(generales));
      assert.ok(generales.includes('Combien coûtent les frais de livraison ?') && generales.every((q) => q.includes('livraison')), JSON.stringify(generales));
      assert.equal(enOmbre.filter((c) => c.generale !== true).length, 8, 'les 8 places du classement restent aux fiches Shopify');
      assert.deepEqual((await lues(false)).filter((c) => c.generale === true).map((c) => c.question), generales, 'vérifiées : même lecture hors ombre');
    } finally {
      await base.sql`truncate appels_ia, reponses_base, connaissance_versions, connaissance_entrees, connaissance_questions restart identity cascade`;
    }
  });
  // VOIEC-GARDES-REF7, de bout en bout sur le vrai stockage (depsReelles, fiches générales semées, vraies candidates, vrai reponses_base) : une question de
  // livraison avant achat (motif hors de l'ancienne liste de l'ombre) reçoit la fiche « délai de livraison » ; la simulation porte BASE, la route du jour l'exception.
  it('base élargie : question de livraison avant achat sur le vrai stockage, fiche générale citée, simulation BASE', async () => {
    await base.sql`truncate appels_ia, reponses_base, connaissance_versions, connaissance_entrees, connaissance_questions restart identity cascade`;
    try {
      await semerFichesGenerales(base.db, FICHES_GENERALES);
      await base.sql`update connaissance_entrees set etat = 'verifiee', verifiee_par = 'equipe@exemple.test', verifiee_le = now() where origine = 'equipe' and cree_par = 'service'`;
      const [fiche] = await base.sql`select id, reponse from connaissance_entrees where question = 'Quel est le délai de livraison d’une commande ?'`;
      await decisionReelle('kl', 'kl-c1');
      await base.sql`insert into parametres (cle, valeur) values ('ombre_humain_active', 'oui'), ('moteur_actif', 'oui'), ('connaissance_ombre_active', 'oui'), ('redaction_ombre_active', 'non')`;
      const CITEL = 'quel est le délai de livraison';
      const fil: FilGmail = { id: 'kl', messages: [{ ...msg({ id: 'kl-c1', texte: 'Bonjour, avant de commander, je voudrais savoir quel est le délai de livraison pour la Belgique ?', objet: 'Question' }), entetes: { 'message-id': '<kl-c1@exemple.test>', 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' } }, equipe('kl-e1')] };
      let n = 0;
      const src = sourcesFaux({ kl: fil }, () => ok({ ...nonRecu, intention: n++ % 2 === 0 ? 'autre_sav' : 'suivi_colis', passages: [CITEL] }));
      const repondre = (brut: unknown) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(brut) }], usage: { input_tokens: 10, output_tokens: 5 } });
      src.sources.choisirModele = (message, liste) => choisirModele({ messages: { async create() { return repondre({ modele: 'passer_equipe', citations: [CITEL], confiance: 'haute' }); } } }, message, liste, { maxAttempts: 1, sleep: async () => {} });
      src.sources.clientPieces = { messages: { async create() {
        return repondre({ couverte: true, phrases: [{ contenu: fiche!.reponse, informations: [fiche!.id] }], question_reformulee: 'Délai de livraison ?', citations: [CITEL], confiance: 'haute' });
      }, async countTokens() { return { input_tokens: 0 }; } } };
      const r = await executerOmbre({ ...depsReelles(base, BOITE, async () => src.sources, () => {}), maintenant: () => MAINTENANT }, CHAINE);
      assert.equal(r.issue, 'fait');
      assert.equal(r.comptes.base_issue_ok, 1, JSON.stringify(r.comptes));
      assert.equal(r.comptes.base_inadmissible_motif, undefined, JSON.stringify(r.comptes));
      const lignes = await base.sql`select chemin, issue, simulee, entrees from reponses_base`;
      assert.deepEqual(lignes.map((l) => [l.chemin, l.issue, l.simulee]), [['ombre', 'ok', true]]);
      assert.ok((lignes[0]!.entrees as number[]).includes(fiche!.id), JSON.stringify(lignes[0]!.entrees));
      const [s] = await base.sql`select route, code_message, route_aujourdhui from simulations`;
      assert.deepEqual([s!.route, s!.code_message, s!.route_aujourdhui], ['modele_brow_x', 'BASE', 'exception']);
    } finally {
      await base.sql`truncate appels_ia, reponses_base, connaissance_versions, connaissance_entrees, connaissance_questions restart identity cascade`;
    }
  });
  // SANTE-1201 (décision 16), de bout en bout sur le vrai stockage : une réaction déclarée (famille santé : veto du routeur, exclusion dure `sante`) reçoit le
  // texte FIXE de la fiche F03, semée par le dépôt ; prudence `reaction` : la simulation porte BASE, urgente, route du jour l'exception. Une question de
  // grossesse (cas sensible, sans famille santé) reçoit F06, sans urgence ajoutée.
  it('santé : réaction déclarée, produit dans l’œil et grossesse sur le vrai stockage, fiche santé validée à texte fixe, réaction signalée urgente', async () => {
    const cas = [
      { fil: 'sr', texte: 'Bonjour, j’ai fait une réaction allergique après avoir utilisé ce produit, mes paupières sont rouges.', cite: 'réaction allergique après avoir utilisé ce produit', code: 'F03', urgente: true, prudence: 'prudence_reaction' },
      // Sans aucun mot de santé du routeur (ni R9, ni veto) : l'urgence vient du seul signalement de la fiche réaction.
      { fil: 'so', texte: 'Bonjour, j’ai reçu du produit dans l’œil pendant la pose, que dois-je faire maintenant ?', cite: 'reçu du produit dans l’œil pendant la pose', code: 'F05', urgente: true, prudence: 'prudence_reaction' },
      { fil: 'sg', texte: 'Bonjour, puis-je utiliser ce produit pendant ma grossesse ? Merci beaucoup', cite: 'utiliser ce produit pendant ma grossesse', code: 'F06', urgente: false, prudence: 'prudence_non_couvert' },
    ];
    for (const c of cas) {
      await base.sql`truncate appels_ia, reponses_base, connaissance_versions, connaissance_entrees, connaissance_questions restart identity cascade`;
      await base.sql`delete from parametres where cle in ('ombre_humain_active', 'moteur_actif', 'connaissance_ombre_active', 'redaction_ombre_active')`;
      try {
        await semerFichesGenerales(base.db, FICHES_GENERALES);
        await semerFichesGenerales(base.db, FICHES_SANTE);
        await base.sql`update connaissance_entrees set etat = 'verifiee', verifiee_par = 'equipe@exemple.test', verifiee_le = now() where origine = 'equipe' and cree_par = 'service'`;
        const f = FICHES_SANTE.find((x) => x.code === c.code)!;
        const [fiche] = await base.sql`select id from connaissance_entrees where question = ${f.question}`;
        await decisionReelle(c.fil, `${c.fil}-c1`);
        await base.sql`insert into parametres (cle, valeur) values ('ombre_humain_active', 'oui'), ('moteur_actif', 'oui'), ('connaissance_ombre_active', 'oui'), ('redaction_ombre_active', 'non')`;
        const fil: FilGmail = { id: c.fil, messages: [{ ...msg({ id: `${c.fil}-c1`, texte: c.texte, objet: 'Question' }), entetes: { 'message-id': `<${c.fil}-c1@exemple.test>`, 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' } }, equipe(`${c.fil}-e1`)] };
        const src = sourcesFaux({ [c.fil]: fil }, () => ok({ ...nonRecu, intention: 'autre_sav', passages: [c.cite] }));
        const repondre = (brut: unknown) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(brut) }], usage: { input_tokens: 10, output_tokens: 5 } });
        src.sources.choisirModele = (message, liste) => choisirModele({ messages: { async create() { return repondre({ modele: 'passer_equipe', citations: [c.cite], confiance: 'haute' }); } } }, message, liste, { maxAttempts: 1, sleep: async () => {} });
        src.sources.clientPieces = { messages: { async create() {
          return repondre({ couverte: true, fiche: fiche!.id, citations: [c.cite], confiance: 'haute' });
        }, async countTokens() { return { input_tokens: 0 }; } } };
        const r = await executerOmbre({ ...depsReelles(base, BOITE, async () => src.sources, () => {}), maintenant: () => MAINTENANT }, CHAINE);
        assert.equal(r.issue, 'fait', c.code);
        assert.equal(r.comptes.base_sante_issue_ok, 1, `${c.code} ${JSON.stringify(r.comptes)}`);
        assert.equal(r.comptes.base_sante_signalee, c.urgente ? 1 : undefined, c.code);
        const lignes = await base.sql`select chemin, issue, simulee, entrees, gabarit, regles from reponses_base`;
        assert.deepEqual(lignes.map((l) => [l.chemin, l.issue, l.simulee, l.regles]), [['ombre', 'ok', true, ['fiche_sante', c.prudence]]], c.code);
        assert.equal(lignes[0]!.gabarit, `Bonjour {prenom},\n\n${f.reponse}`, c.code);
        const sims = await base.sql`select route, code_message, route_aujourdhui, urgente from simulations where fil_id = ${c.fil}`;
        assert.deepEqual(sims.map((x) => [x.route, x.code_message, x.route_aujourdhui, x.urgente]), [['modele_brow_x', 'BASE', 'exception', c.urgente]], c.code);
      } finally {
        await base.sql`truncate appels_ia, reponses_base, connaissance_versions, connaissance_entrees, connaissance_questions restart identity cascade`;
      }
    }
  });
  // Voie C, de bout en bout sur le vrai stockage (depsReelles : réglage absent = rédaction active en ombre, vraies tables 0062, vrai traiterRedaction,
  // vrai dépôt) : moteur ouvert qui passe ; rédacteur puis juge doublés. Écrit redactions, modeles_appris et appels_ia, rien d'autre ; le modèle
  // né est actif et entre au catalogue du moteur à l'exécution suivante. Coupée (`non`) : aucun appel, aucune ligne.
  it('rédaction en ombre (réglage absent = active) : une ligne redactions liée à la simulation, un modèle appris actif, coûts au passage d\'ombre ; toute autre table inchangée', async () => {
    await base.sql`truncate appels_ia, redactions, modeles_appris restart identity cascade`;
    try {
      await decisionReelle('w', 'w-c1');
      await base.sql`insert into parametres (cle, valeur) values ('ombre_humain_active', 'oui'), ('moteur_actif', 'oui')`;
      const TABLES = ['routes_ombre', 'essais_ombre', 'passages', 'sous_categories', 'simulations', 'appels_ia', 'redactions', 'modeles_appris'];
      const avant = await etat(TABLES);
      const QUESTION = 'Bonjour, proposez-vous des formations pour apprendre le rehaussement de cils ?';
      const fil: FilGmail = { id: 'w', messages: [{ ...msg({ id: 'w-c1', texte: QUESTION, objet: 'Question' }), entetes: { 'message-id': '<w-c1@exemple.test>', 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' } }, equipe('w-e1')] };
      const src = sourcesFaux({ w: fil }, () => ok({ ...nonRecu, intention: 'autre_sav', passages: ['proposez-vous des formations'] }));
      const repondre = (brut: unknown) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(brut) }], usage: { input_tokens: 10, output_tokens: 5 } });
      src.sources.choisirModele = (message, liste) => choisirModele({ messages: { async create() { return repondre({ modele: 'passer_equipe', citations: ['proposez-vous des formations'], confiance: 'haute' }); } } }, message, liste, { maxAttempts: 1, sleep: async () => {} });
      const modeles: string[] = [];
      const roles: string[] = [];
      src.sources.clientPieces = { messages: { async create(p: { model: string; system?: unknown }) {
        modeles.push(p.model);
        roles.push(estJuge(p) ? 'juge' : 'redaction');
        return repondre(estJuge(p)
          ? { repond: 'toute', affirmation_non_etayee: false, consigne_suivie: false, hors_perimetre: false }
          : { couverte: true, corps: 'Nos formations au rehaussement de cils sont présentées sur la page Formations de notre site, débutantes comprises.', acte: 'information', faits_cites: [], confiance: 'haute' });
      }, async countTokens() { return { input_tokens: 0 }; } } } as never;
      const r = await executerOmbre({ ...depsReelles(base, BOITE, async () => src.sources, () => {}), maintenant: () => MAINTENANT }, CHAINE);
      assert.equal(r.issue, 'fait');
      assert.deepEqual(modeles, [MODELE_REDACTION, MODELE_JUGE_REDACTION]);
      assert.deepEqual(roles, ['redaction', 'juge']);
      assert.deepEqual([r.comptes.redaction_issue_ok, r.comptes.redaction_naissance_creer], [1, 1]);
      assert.deepEqual(await etat(TABLES), avant, 'aucune autre table écrite (decisions, envois, fils, modeles_versions…)');
      const [po] = await base.sql`select passage_id, version_ombre, route_aujourdhui, code_message from simulations`;
      assert.deepEqual([po!.route_aujourdhui, po!.code_message], ['exception', 'A1'], 'route du jour : l’exception ; la simulation porte le modèle appris (VOIEC-GARDES-REF7)');
      const [fr] = await base.sql`select faits_redaction from simulations`;
      assert.deepEqual(fr!.faits_redaction, ['sans_commande'], 'migration 0075 : faits de rédaction de l\'étape écrits en codes avec la simulation');
      const lignes = await base.sql`select fil_id, rang, version_ombre, issue, juge, naissance, modele_appris_id, gabarit from redactions`;
      assert.deepEqual(lignes.map((l) => [l.fil_id, l.rang, l.version_ombre, l.issue, l.juge, l.naissance, l.modele_appris_id]), [['w', 1, po!.version_ombre, 'ok', 'accepte', 'creer', 1]]);
      assert.match(lignes[0]!.gabarit as string, /^Bonjour \{prenom\},\n\nNos formations/);
      assert.deepEqual((await base.sql`select etat, intention, socle from modeles_appris`).map((m) => [m.etat, m.intention, m.socle]), [['actif', 'autre_sav', 'sans_commande']]);
      assert.deepEqual((await base.sql`select usage, passage_id from appels_ia where usage like '%redaction' order by usage`).map((x) => [x.usage, x.passage_id]), [['juge_redaction', po!.passage_id], ['redaction', po!.passage_id]]);
      assert.deepEqual((await depsReelles(base, BOITE, async () => src.sources, () => {}).appris!()).map((f) => f.code), ['A1'], 'au catalogue du moteur de l\'ombre');
      // R5 sur le vrai stockage : une autre demande, le moteur choisit A1 ; la simulation est écrite en base avec le code appris, jamais une route du jour ;
      // réemploi compté, aucune rédaction.
      await decisionReelle('w2', 'w2-c1');
      const fil2: FilGmail = { id: 'w2', messages: [{ ...msg({ id: 'w2-c1', texte: QUESTION, objet: 'Question' }), entetes: { 'message-id': '<w2-c1@exemple.test>', 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' } }, equipe('w2-e1')] };
      const src2 = sourcesFaux({ w2: fil2 }, () => ok({ ...nonRecu, intention: 'autre_sav', passages: ['proposez-vous des formations'] }));
      src2.sources.choisirModele = (message, liste) => choisirModele({ messages: { async create() { return repondre({ modele: 'A1', citations: ['proposez-vous des formations'], confiance: 'haute' }); } } }, message, liste, { maxAttempts: 1, sleep: async () => {} });
      src2.sources.clientPieces = src.sources.clientPieces;
      const r2 = await executerOmbre({ ...depsReelles(base, BOITE, async () => src2.sources, () => {}), maintenant: () => MAINTENANT }, CHAINE);
      assert.equal(r2.issue, 'fait');
      assert.deepEqual((await base.sql`select code_message, route_aujourdhui, etape from simulations where fil_id = 'w2'`).map((x) => [x.code_message, x.route_aujourdhui, x.etape]), [['A1', 'exception', 'moteur_choix']]);
      assert.deepEqual((await base.sql`select reemplois from modeles_appris where id = 1`).map((x) => x.reemplois), [1]);
      assert.deepEqual([modeles.length, r2.comptes.redaction_reemploi, r2.comptes.modeles_appris_actifs], [2, 1, 1], 'aucune rédaction de plus');
      // Coupée par l'équipe : aucun appel.
      await base.sql`insert into parametres (cle, valeur) values ('redaction_ombre_active', 'non')`;
      assert.equal((await depsReelles(base, BOITE, async () => src.sources, () => {}).redaction!()).ouvert, false);
    } finally {
      await base.sql`truncate appels_ia, redactions, modeles_appris restart identity cascade`;
    }
  });
  it('moteur : un marqueur dans le texte actif de T21 (base) le rend incomplet ; sans version, seules les fiches dont le fichier garde une valeur à renseigner (T33, T37, T39, T69, T76)', async () => {
    try {
      await base.sql`insert into parametres (cle, valeur) values ('moteur_actif', 'oui')`;
      const lire = () => depsReelles(base, BOITE, async () => { throw new Error('jamais lu'); }, () => {}).moteur!();
      // Flux manquants (2026-11-22) : textes de templates/ tels quels, valeurs {A_RENSEIGNER:…} non inventées ; ces fiches restent « valeur à renseigner », jamais envoyées.
      const FICHIERS_INCOMPLETS = ['T33', 'T37', 'T39', 'T69', 'T76'];
      assert.deepEqual([...((await lire()).incomplets ?? ['absent'])].sort(), FICHIERS_INCOMPLETS, 'fichiers seuls : les fiches aux valeurs à renseigner');
      const md = readFileSync(join(RACINE, 'templates', 'client-boutique-physique.fr.md'), 'utf8').replace('L’équipe Brow.X Professionnel ✨', '{A_RENSEIGNER:essai}\nL’équipe Brow.X Professionnel ✨');
      assert.ok(md.includes('{A_RENSEIGNER:essai}'));
      await base.sql`delete from modeles_versions where code = 'T21'`;
      await base.sql`insert into modeles_versions (code, contenu, empreinte, auteur, active) values ('T21', ${md}, ${'0'.repeat(64)}, 'essai@exemple.test', true)`;
      assert.deepEqual([...((await lire()).incomplets ?? [])].sort(), [...FICHIERS_INCOMPLETS, 'T21'].sort());
    } finally {
      await base.sql`delete from modeles_versions where code = 'T21'`;
    }
  });
  it('s5. budget coupé à 1 : rang 1 seul, puis (espacement passé) la vraie requête rend le fil et les rangs 2 et 3 sont écrits ; complet, plus cible', async () => {
    const trois: FilGmail = { id: 'a', messages: [
      client('a-c1', '2026-11-10T07:00:00Z'), equipe('a-e1', '2026-11-10T08:00:00Z'), client('a-c2', '2026-11-10T09:00:00Z'),
      equipe('a-e2', '2026-11-10T09:30:00Z'), client('a-c3', '2026-11-10T09:40:00Z'), equipe('a-e3', '2026-11-10T09:50:00Z'),
    ] };
    await decisionReelle('a', 'a-c1');
    await base.db.insert(s.parametres).values({ cle: 'ombre_humain_active', valeur: 'oui' });
    const src = sourcesFaux({ a: trois });
    const deps = { ...depsReelles(base, BOITE, async () => src.sources, () => {}), maintenant: () => MAINTENANT };
    const rangs = async () => (await base.sql`select rang from simulations order by rang`).map((x) => x.rang as number);
    assert.equal((await executerOmbre(deps, { ...CHAINE, maxSimulations: 1 })).issue, 'fait');
    assert.deepEqual(await rangs(), [1]);
    await base.sql`update essais_ombre set derniere_tentative = now() - interval '13 hours'`;
    const r2 = await executerOmbre(deps, CHAINE);
    assert.equal(r2.issue, 'fait', 'le fil incomplet est redevenu cible');
    assert.deepEqual(await rangs(), [1, 2, 3]);
    // Rejeu chaîné sur le vrai stockage, entre deux exécutions : les rangs 2 et 3 ont été rejoués dans l'état du rang 1 LU EN BASE (T6 déjà envoyé), jamais comme demandes neuves : le rang 2 est la réponse à T6 sans n° (lot L1, reprise), le rang 3 suit une conversation déjà à l'équipe.
    assert.deepEqual((await base.sql`select rang, route, motif from simulations order by rang`).map((x) => [x.rang, x.route, x.rang === 1 ? 'modele' : x.motif]), [[1, 'modele_brow_x', 'modele'], [2, 'exception', 'sans_numero_ni_piece'], [3, 'exception', 'reponse_apres_modele']]);
    assert.deepEqual((await base.sql`select rang, etat_simule->>'modeleDejaEnvoye' as m, (etat_simule->>'messagesSortants')::int as n, faits_non_dates as f from simulations order by rang`).map((x) => [x.rang, x.m, x.n, x.f]), [[1, 'T6', 1, false], [2, 'T6', 1, false], [3, 'T6', 1, false]]);
    await base.sql`update essais_ombre set derniere_tentative = now() - interval '13 hours'`;
    assert.equal((await executerOmbre(deps, CHAINE)).issue, 'aucune_cible', 'complet : plus cible');
  });

  it('s6. migration 0040 sur le vrai stockage : un rang > 1 dont le rang 1 est une ligne SANS état (d\'avant 0040) n\'est jamais rejoué comme une demande neuve ; la contrainte refuse un état mal formé', async () => {
    const deux: FilGmail = { id: 'a', messages: [client('a-c1', '2026-11-10T07:00:00Z'), equipe('a-e1', '2026-11-10T08:00:00Z'), client('a-c2', '2026-11-10T09:00:00Z'), equipe('a-e2', '2026-11-10T09:30:00Z')] };
    await decisionReelle('a', 'a-c1');
    await base.db.insert(s.parametres).values({ cle: 'ombre_humain_active', valeur: 'oui' });
    const src = sourcesFaux({ a: deux });
    const deps = { ...depsReelles(base, BOITE, async () => src.sources, () => {}), maintenant: () => MAINTENANT };
    assert.equal((await executerOmbre(deps, { ...CHAINE, maxSimulations: 1 })).issue, 'fait');
    await base.sql`update simulations set etat_simule = null, faits_non_dates = null`; // la ligne de l'ancienne version du code
    await base.sql`update essais_ombre set derniere_tentative = now() - interval '13 hours'`;
    const r2 = await executerOmbre(deps, CHAINE);
    assert.deepEqual((await base.sql`select rang from simulations order by rang`).map((x) => x.rang), [1], 'le rang 2 n\'est pas calculé sans l\'état du rang 1');
    assert.equal(r2.comptes.rangs_sans_etat_precedent, 1);
    for (const mauvais of ['[]', '{"x":1}', '{"modeleDejaEnvoye":"F1","messagesSortants":1,"envois":[],"ticketF1":null}', '{"modeleDejaEnvoye":null,"messagesSortants":1,"envois":"x","ticketF1":null}', '{"modeleDejaEnvoye":null,"messagesSortants":1,"envois":[],"ticketF1":"ouvert"}']) {
      await assert.rejects(() => base.sql.unsafe(`update simulations set etat_simule = '${mauvais}'::jsonb`), /simulations_etat_simule/, mauvais);
    }
    await base.sql`update simulations set etat_simule = ${JSON.stringify({ modeleDejaEnvoye: 'T6', messagesSortants: 1, envois: [{ code: 'T6', le: '2026-11-10T07:00:00.000Z' }], ticketF1: null })}::jsonb`;
    // Lecture par version : l'état d'un rang d'une AUTRE version de l'ombre ne nourrit jamais un rang de celle-ci.
    const [{ version_ombre: courante }] = await base.sql`select version_ombre from simulations`;
    assert.deepEqual([...(await etatsSimules(base.db, 'a', courante)).keys()], [1]);
    assert.deepEqual([...(await etatsSimules(base.db, 'a', 'autre-version')).keys()], [], 'aucun état d\'une autre version');
  });

  it('enquête et proposition ouvertes (enquete_active, proposition_active = oui) : l\'ombre n\'écrit aucune enquête ni proposition, seuls A et B sont appelés', async () => {
    await decisionReelle('a', 'a-c1');
    await base.db.insert(s.parametres).values([{ cle: 'ombre_humain_active', valeur: 'oui' }, { cle: 'enquete_active', valeur: 'oui' }, { cle: 'proposition_active', valeur: 'oui' }]);
    const src = sourcesFaux({ a: repondu('a') });
    const r = await executerOmbre({ ...depsReelles(base, BOITE, async () => src.sources, () => {}), maintenant: () => MAINTENANT }, CHAINE);
    assert.equal(r.issue, 'fait');
    const vides = await base.sql`select (select count(*) from propositions)::int as p, (select count(*) from propositions_appels)::int as pa, (select count(*) from enquetes)::int as e, (select count(*) from enquetes_appels)::int as ea`;
    assert.deepEqual(vides[0], { p: 0, pa: 0, e: 0, ea: 0 });
    assert.deepEqual([src.appels.classifier, src.appels.suiviDeCommande], [2, undefined], 'deux appels (A et B), aucun outil d\'enquête');
    assert.equal(r.comptes.enquetes_lancees ?? 0, 0);
  });

  it('verrou rendu pendant le calcul : une autre connexion obtient le verrou du passage pendant l\'appel au classifieur', async () => {
    await decisionReelle('a', 'a-c1');
    await base.db.insert(s.parametres).values({ cle: 'ombre_humain_active', valeur: 'oui' });
    const autre = ouvrir(URL_BASE!);
    const pris: boolean[] = [];
    let essaye = false; // A et B sont appelés ensemble : un seul essai
    try {
      const src = sourcesFaux({ a: repondu('a') }, () => ok(nonRecu), async () => {
        if (essaye) return;
        essaye = true;
        const v = await verrouiller(autre.sql);
        pris.push(v);
        if (v) await deverrouiller(autre.sql);
      });
      await executerOmbre({ ...depsReelles(base, BOITE, async () => src.sources, () => {}), maintenant: () => MAINTENANT }, CHAINE);
    } finally {
      await autre.fermer();
    }
    assert.deepEqual(pris, [true]);
  });

  it('script réel, interrupteur absent puis non : code 0, aucun appel réseau, aucune table modifiée (le passage réel reste seul juge)', () => {
    const dossier = mkdtempSync(join(tmpdir(), 'ombre-'));
    const trace = join(dossier, 'fetch.txt');
    const prechargement = join(dossier, 'sans-reseau.mjs');
    writeFileSync(prechargement, `import { appendFileSync } from 'node:fs';\nglobalThis.fetch = async (u) => { appendFileSync(${JSON.stringify(trace)}, String(u) + '\\n'); throw new Error('réseau interdit'); };\n`);
    const variables = ['FUTURLOG_API_BASE_URL', 'FUTURLOG_MERCHANT_CODE', 'FUTURLOG_LOGIN', 'FUTURLOG_API_KEY', 'SAV_MAILBOX', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET',
      'GOOGLE_REFRESH_TOKEN', 'ANTHROPIC_API_KEY', 'SHOPIFY_STORE_HANDLE', 'SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET', 'SHOPIFY_API_VERSION'];
    const env = { PATH: process.env.PATH, DATABASE_URL: URL_BASE!, SAV_CLE_HACHAGE: process.env.SAV_CLE_HACHAGE, NODE_OPTIONS: `--import ${prechargement}`, ...Object.fromEntries(variables.map((v) => [v, `fictif-${v.toLowerCase()}`])) };
    return (async () => {
      await decisionReelle('a', 'a-c1');
      try {
        for (const valeur of [null, 'non', 'OUI']) {
          await base.sql`delete from parametres where cle = 'ombre_humain_active'`;
          if (valeur !== null) await base.db.insert(s.parametres).values({ cle: 'ombre_humain_active', valeur });
          const avant = await etat();
          const r = spawnSync(process.execPath, ['jobs/ombre-humain.ts'], { cwd: RACINE, env, encoding: 'utf8' });
          assert.equal(r.status, 0, `${valeur} : ${r.stderr}`);
          assert.match(r.stdout, /interrupteur ombre_humain_active coupé/);
          assert.deepEqual(await etat(), avant, `${valeur} : aucune table modifiée`);
          assert.equal(existsSync(trace), false, `${valeur} : aucun appel réseau`);
        }
      } finally {
        rmSync(dossier, { recursive: true, force: true });
      }
    })();
  });

  // R10B-OMBRE-REGLAGE : la lecture réelle (la fonction même de main) et l'ombre de bout en bout sur le vrai stockage, réglages posés en base.
  const OUVERTS: [string, string][] = [
    ['manque_prouve_par_lignes', 'oui'], ['renvoi_sur_manque_lignes', 'oui'], ['geste_renvoi', 'confirme'], ['renvois_max_par_jour', '5'],
    ['renvois_valeur_max_jour_centimes', '10000'], ['renvois_max_par_demandeur_90_jours', '2'], ['moteur_actif', 'oui'], ['moteur_envoi', 'envoi'],
    ['brouillons_ouverts', 'T21,T22'], ['reponse_reclamation_en_cours', 'auto'], ['cloture_sur_remerciement', 'auto'], ['lecture_pieces_active', 'non'],
  ];
  it('lireReglagesDuRouteur : base vide = défauts (fermés, sauf ce que Simon a ouvert le 2026-11-22) ; chaque réglage posé est lu ; une position illisible lève (jamais une position supposée)', async () => {
    assert.deepEqual(await lireReglagesDuRouteur(base.db), DEFAUTS);
    for (const [cle, valeur] of OUVERTS) await base.db.insert(s.parametres).values({ cle, valeur });
    assert.deepEqual(await lireReglagesDuRouteur(base.db), {
      piecesOuvertes: false, manqueParLignes: true, renvoiSurManque: true, moteurEnvoi: true, brouillonsOuverts: ['T21', 'T22'], reglagesReponses: { reponseReclamation: true, clotureFormule: true },
      fluxCoupes: [], suitePiecesSansValidation: true, valeursRenseignees: {}, leveesMoteur: [], suite: DEFAUTS.suite, retourCoupe: false,
    });
    // F9-TICKET-RETOUR-1202 : demande de retour coupée : lue coupée (T13 au lieu de T180) ; valeur illisible : coupée (jamais un ticket promis supposé).
    await base.db.insert(s.parametres).values({ cle: 'geste_retour', valeur: 'coupe' });
    assert.equal((await lireReglagesDuRouteur(base.db)).retourCoupe, true);
    await base.sql`update parametres set valeur = 'tout' where cle = 'geste_retour'`;
    assert.equal((await lireReglagesDuRouteur(base.db)).retourCoupe, true);
    await base.sql`delete from parametres where cle = 'geste_retour'`;
    // Lot suites : `suite_active` coupé : null (sorties d'avant) ; `suite_envoi` illisible : ombre (jamais un envoi supposé).
    await base.db.insert(s.parametres).values({ cle: 'suite_envoi', valeur: 'tout' });
    assert.equal((await lireReglagesDuRouteur(base.db)).suite!.envoi, 'ombre');
    await base.db.insert(s.parametres).values({ cle: 'suite_active', valeur: 'non' });
    assert.equal((await lireReglagesDuRouteur(base.db)).suite, null);
    // Moteur partout : levées posées lues ; une valeur illisible est lue fermée (aucune levée), jamais supposée ouverte.
    await base.db.insert(s.parametres).values({ cle: 'moteur_levees', valeur: 'numero_introuvable,piece_neutre' });
    assert.deepEqual((await lireReglagesDuRouteur(base.db)).leveesMoteur, ['numero_introuvable', 'piece_neutre']);
    await base.sql`update parametres set valeur = 'tout' where cle = 'moteur_levees'`;
    assert.deepEqual((await lireReglagesDuRouteur(base.db)).leveesMoteur, []);
    // Flux coupé et suite après pièces fermée : lus.
    await base.db.insert(s.parametres).values([{ cle: 'marche_flux_3', valeur: 'arret' }, { cle: 'suite_pieces_sans_validation', valeur: 'non' }]);
    const lus = await lireReglagesDuRouteur(base.db);
    assert.deepEqual([lus.fluxCoupes, lus.suitePiecesSansValidation], [['flux_3'], false]);
    await base.sql`update parametres set valeur = 'peut-etre' where cle = 'cloture_sur_remerciement'`;
    await assert.rejects(lireReglagesDuRouteur(base.db), /deux positions : valeur inconnue/);
  });

  it('ombre sur base réelle, réglages ouverts en base : la simulation route comme le passage (T4, puis T64), sous une version qui change ; aucune écriture dehors', async () => {
    const id = await decisionReelle('m', 'm-c1');
    await base.db.insert(s.parametres).values({ cle: 'ombre_humain_active', valeur: 'oui' });
    const AUTH = { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' };
    const fil: FilGmail = { id: 'm', messages: [{ ...msg({ id: 'm-c1', texte: 'Bonjour, il manque un produit dans ma commande 15400.' }), entetes: { 'message-id': '<m-c1@exemple.test>', ...AUTH } }, equipe('m-e1')] };
    const src = sourcesFaux({ m: fil }, () => ok({ ...nonRecu, intention: 'erreur_preparation', numero: '15400', passages: ['il manque un produit dans ma commande'] }));
    src.sources.lireExpeditions = async () => [{
      numero: '#15400', etat: 'Livrée', codeEtat: 90, lignesCommande: [{ codeProduit: 'PF0001', quantite: 2 }],
      colis: [{ transporteur: 'CPR_STD', numeroSuivi: 'S1', urlSuivi: null, dateExpedition: '2026-11-03', etat: null, codeEtat: 90, lignes: [{ codeProduit: 'PF0001', quantite: 1 }] }],
    }];
    src.sources.lireErreursCommandes = async () => new Set<string>();
    src.sources.commandeParNom = async (nom) => (nom === '#15400' ? { ...commande, pays: 'FR', livraisonLe: '2026-11-09T09:00:00Z' } : null);
    const lancer = () => executerOmbre({ ...depsReelles(base, BOITE, async () => src.sources, () => {}), maintenant: () => MAINTENANT }, CHAINE);
    const simu = async () => (await base.sql`select route, code_message, motif, version_ombre from simulations order by id`).map((x) => [x.route, x.code_message, x.motif, x.version_ombre as string]);
    const HORS = ['routes_ombre', 'essais_ombre', 'passages', 'sous_categories', 'simulations', 'appels_ia', 'gestes', 'parametres'];
    // 1. Fermé (défaut) : commande_incomplete_r10, version d'avant.
    assert.equal((await lancer()).issue, 'fait');
    const fermee = versionDuRouteur(undefined, await empreinteOmbre(base.db, true, undefined, false, DEFAUTS));
    assert.deepEqual(await simu(), [['exception', null, 'commande_incomplete_r10', fermee]]);
    // Depuis le 2026-11-22, les défauts ne sont plus « tout fermé » (brouillons ouverts, suite après pièces ouverte) : leur version diffère de celle d'avant.
    assert.notEqual(fermee, versionDuRouteur(undefined, await empreinteOmbre(base.db)), 'défauts du 2026-11-22 : une version neuve');
    // 2. Manque ouvert par l'administration, par le verbe du magasin : T4, nouvelle version, cible reprise.
    await base.sql`delete from essais_ombre`;
    const { changerReglage } = await import('../store/reglages.ts');
    await changerReglage(base.db, { auteur: 'admin@browx.example', role: 'admin', cle: 'manque_prouve_par_lignes', valeur: 'oui', confirme: true, panneau: true, verifie: true });
    const avant = await etat(HORS);
    assert.equal((await lancer()).issue, 'fait');
    assert.deepEqual(await etat(HORS), avant, 'aucune autre table écrite');
    const rows = await simu();
    assert.deepEqual(rows.map((x) => x.slice(0, 3)), [['exception', null, 'commande_incomplete_r10'], ['flux_3', 'T4', 'erreur_preparation_justificatifs']]);
    assert.notEqual(rows[0]![3], rows[1]![3]);
    // 3. Renvoi sur manque ouvert (position du renvoi non coupée, trois plafonds posés) : T64 ; la fiche de geste née est simulée, jamais exécutable.
    await base.sql`delete from essais_ombre`;
    for (const [cle, valeur] of OUVERTS.filter(([c]) => ['renvoi_sur_manque_lignes', 'geste_renvoi', 'renvois_max_par_jour', 'renvois_valeur_max_jour_centimes', 'renvois_max_par_demandeur_90_jours'].includes(c))) await base.db.insert(s.parametres).values({ cle, valeur });
    assert.equal((await lancer()).issue, 'fait');
    assert.deepEqual((await simu()).map((x) => x[2]).sort(), ['article_manquant_renvoi', 'commande_incomplete_r10', 'erreur_preparation_justificatifs']);
    const { gestesAExecuter } = await import('../store/gestes.ts');
    assert.deepEqual(await gestesAExecuter(base.db), [], 'jamais lue par l\'exécuteur');
    assert.deepEqual(Object.keys(src.appels).filter((m) => !['listerFils', 'lireFil', 'lireExpeditions', 'commandeParNom', 'commandesDuClient', 'classifier', 'suiviDeCommande'].includes(m)), [], 'lectures seulement');
    assert.ok(id > 0);
  });

  // Moteur en dernier recours (lot 1) par la vraie lecture des réglages, le vrai écrivain d'appels et la vraie version ; seul le client Claude est doublé.
  it('recours ouvert (réglage absent) : modèle choisi en ombre, appel `recours` au passage d\'ombre, version propre ; plafond du jour atteint : arrêt ; sans source : échec', async () => {
    await base.sql`delete from parametres where cle = 'recours_actif'`;
    await base.db.insert(s.parametres).values({ cle: 'ombre_humain_active', valeur: 'oui' });
    await base.sql`truncate appels_ia, simulations restart identity cascade`;
    const AUTH = { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' };
    const MAGASIN = 'Bonjour, avez-vous un magasin où je peux venir acheter vos produits directement, sans passer par internet ?';
    const filDe = (id: string): FilGmail => ({ id, messages: [{ ...msg({ id: `${id}-c1`, texte: MAGASIN, objet: 'Question' }), entetes: { 'message-id': `<${id}-c1@exemple.test>`, ...AUTH } }, equipe(`${id}-e1`)] });
    const autre = ok({ ...nonRecu, intention: 'autre_sav', passages: ['avez-vous un magasin'] });
    const src = sourcesFaux({ r1: filDe('r1'), r2: filDe('r2') }, () => autre);
    const appelsIa: unknown[] = [];
    src.sources.choisirRecours = choisirRecours({ messages: { async create(params: unknown) {
      appelsIa.push(params);
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ decision: 'modele', codes: ['T21'], action: 'aucune', raison_equipe: 'aucune', citations: ['avez-vous un magasin'], confiance: 'haute' }) }], usage: { input_tokens: 120, output_tokens: 30 } };
    } } } as never, { maxAttempts: 1, sleep: async () => {} });
    const lancer = () => executerOmbre({ ...depsReelles(base, BOITE, async () => src.sources, () => {}), maintenant: () => MAINTENANT }, CHAINE);
    const id1 = await decisionReelle('r1', 'r1-c1');
    const r = await lancer();
    assert.equal(r.issue, 'fait');
    assert.equal(appelsIa.length, 1, 'un appel du recours');
    const [sim] = await base.sql`select decision_id, route, route_aujourdhui, code_message, etape, version_ombre, passage_id from simulations`;
    assert.deepEqual([sim!.decision_id, sim!.route, sim!.route_aujourdhui, sim!.code_message, sim!.etape], [id1, 'modele_brow_x', 'exception', 'T21', 'recours_modele']);
    const reglages = await lireReglagesDuRouteur(base.db);
    const avecRecours = versionDuRouteur(undefined, await empreinteOmbre(base.db, undefined, undefined, false, reglages, { version: VERSION_RECOURS, motifs: [] }));
    assert.equal(sim!.version_ombre, avecRecours);
    assert.notEqual(avecRecours, versionDuRouteur(undefined, await empreinteOmbre(base.db, undefined, undefined, false, reglages)), 'recours coupé : une autre version');
    assert.notEqual(avecRecours, versionDuRouteur(undefined, await empreinteOmbre(base.db, undefined, undefined, false, reglages, { version: VERSION_RECOURS, motifs: ['intention_autre_sav_sans_flux'] })), 'liste blanche : une autre version');
    assert.deepEqual((await base.sql`select usage, passage_id from appels_ia where usage = 'recours'`).map((x) => [x.usage, x.passage_id]), [['recours', sim!.passage_id]]);
    assert.equal(r.comptes.appels_recours, 1);
    // Plafond du jour (recours_max_jour = 1, un appel déjà écrit aujourd'hui) : l'exécution s'arrête avant la cible, aucune tentative, aucune simulation.
    await base.db.insert(s.parametres).values({ cle: 'recours_max_jour', valeur: '1' });
    const id2 = await decisionReelle('r2', 'r2-c1');
    const r2 = await lancer();
    assert.equal(r2.comptes.recours_budget_epuise, 1);
    assert.deepEqual([appelsIa.length, (await base.sql`select count(*)::int as n from simulations`)[0]!.n], [1, 1]);
    assert.deepEqual((await base.sql`select decision_id from essais_ombre where decision_id = ${id2}`).length, 0, 'aucune tentative notée');
    // Recours ouvert sans source d'appel : l'exécution échoue, aucune simulation sous la version « recours ouvert ».
    await base.sql`delete from parametres where cle = 'recours_max_jour'`;
    delete src.sources.choisirRecours;
    assert.equal((await lancer()).issue, 'echec');
    assert.equal((await base.sql`select count(*)::int as n from simulations`)[0]!.n, 1);
    // Coupé (`non`) : aucune source requise, version d'avant.
    await base.db.insert(s.parametres).values({ cle: 'recours_actif', valeur: 'non' });
    assert.equal((await lancer()).issue, 'fait');
    assert.deepEqual((await base.sql`select version_ombre from simulations where decision_id = ${id2}`).map((x) => x.version_ombre), [versionDuRouteur(undefined, await empreinteOmbre(base.db, undefined, undefined, false, reglages))]);
  });

  it('rejeu complet : refusé sur une base sans la marque positive (production), avant toute écriture ; marqué, version étiquetée, essais ignorés et jamais notés', async () => {
    const id = await decisionReelle('a', 'a-c1');
    await base.db.insert(s.parametres).values({ cle: 'ombre_humain_active', valeur: 'oui' });
    await base.sql`truncate simulations restart identity cascade`;
    // Cible épuisée pour la chaîne : trois essais, le dernier à l'instant.
    await base.sql`insert into essais_ombre (decision_id, essais, derniere_tentative) values (${id}, 3, now())`;
    const src = sourcesFaux({ a: repondu('a') });
    const lancer = (o: OptionsOmbre) => executerOmbre({ ...depsReelles(base, BOITE, async () => src.sources, () => {}), maintenant: () => MAINTENANT }, o);
    const complet = (etiquette: string): OptionsOmbre => ({ jours: 30, max: 5, maxSimulations: 10, source: 'rattrapage', etiquette });
    const TABLES = ['routes_ombre', 'essais_ombre', 'passages', 'simulations', 'appels_ia'];
    for (const marque of [null, 'non', 'peut-etre']) {
      await base.sql`delete from parametres where cle = ${REJEU_COMPLET_MARQUE}`;
      if (marque !== null) await base.db.insert(s.parametres).values({ cle: REJEU_COMPLET_MARQUE, valeur: marque });
      const avant = await etat(TABLES);
      assert.equal((await lancer(complet('ref'))).issue, 'rejeu_complet_refuse', String(marque));
      assert.deepEqual(await etat(TABLES), avant, 'rien écrit');
    }
    assert.deepEqual(src.appels, {}, 'aucune lecture externe');
    assert.equal((await lancer(CHAINE)).issue, 'aucune_cible', 'la chaîne ne la reprend plus');
    await base.sql`update parametres set valeur = 'oui' where cle = ${REJEU_COMPLET_MARQUE}`;
    assert.equal((await lancer(complet('ref'))).issue, 'fait');
    const [v] = await base.sql`select version_ombre from simulations`;
    assert.match(v!.version_ombre as string, /~ref$/);
    assert.deepEqual((await base.sql`select essais from essais_ombre where decision_id = ${id}`).map((x) => x.essais), [3], 'aucune tentative notée');
    assert.equal((await lancer(complet('ref'))).issue, 'aucune_cible', 'même étiquette : déjà simulée');
    assert.equal((await lancer(complet('rec'))).issue, 'fait', 'autre étiquette : lignes neuves');
    assert.deepEqual((await base.sql`select version_ombre from simulations order by id`).map((x) => (x.version_ombre as string).split('~')[1]), ['ref', 'rec']);
  });

  it('marque du rejeu complet : hors des réglages de l\'application, posée par aucune migration', async () => {
    const { CLES_REGLABLES } = await import('../store/reglages.ts');
    assert.ok(!CLES_REGLABLES.includes(REJEU_COMPLET_MARQUE));
    const dossier = fileURLToPath(new URL('../store/migrations/', import.meta.url));
    const { readdirSync } = await import('node:fs');
    for (const f of readdirSync(dossier).filter((x) => x.endsWith('.sql'))) assert.ok(!readFileSync(join(dossier, f), 'utf8').includes(REJEU_COMPLET_MARQUE), f);
  });
});

// Recours-6 (2026-11-24) de bout en bout : vrai executerOmbre, vrai executerPassage, vrai routeur et vrai deciderRecours ; seuls Gmail, Shopify, Futurlog et
// Claude sont doublés. A et B en désaccord (facture contre autre_sav) : l'exception naît avant les faits ; relue, la liste montrée à l'IA porte les fiches des
// deux intentions ; un choix en confiance `moyenne` d'un modèle d'information est retenu en ombre (jamais une route du jour), une remise à l'équipe non.
describe('ombre : recours-6, faits relus et seuil de confiance', () => {
  const MAGASIN = 'Bonjour, avez-vous une boutique physique où je peux venir acheter vos produits directement, sans passer par internet ?';
  const AUTH = { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' };
  const json = (texte: string) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: texte }], usage: { input_tokens: 1, output_tokens: 1 } });
  async function jouer(reponse: Record<string, unknown>) {
    const fil: FilGmail = { id: 'r6', messages: [{ ...msg({ id: 'r6-c1', texte: MAGASIN, objet: 'Question' }), entetes: { 'message-id': '<r6-c1@exemple.test>', ...AUTH } }] };
    const f = faux([cible('r6')], { r6: fil });
    const lu = (intention: SortieClassifieur['intention']): ResultatClassifieur => ok({ ...nonRecu, intention, passages: ['avez-vous une boutique physique'] });
    f.src.sources.classifierA = async () => lu('facture');
    f.src.sources.classifierB = async () => lu('autre_sav');
    const listes: string[] = [];
    f.src.sources.choisirRecours = choisirRecours({ messages: { async create(p: unknown) { listes.push(JSON.stringify(p)); return json(JSON.stringify(reponse)); } } } as never, { maxAttempts: 1, sleep: async () => {} });
    const deps: DepsOmbre = {
      ...f.deps,
      moteur: async () => ({ ouvert: false, valides: new Set<string>(), plafondMensuelAtteint: false }),
      recours: async () => ({ ouvert: true, maxJour: 60, motifs: [], plafondMensuelAtteint: false, appelsJour: 0 }),
    };
    const r = await executerOmbre(deps, CHAINE);
    assert.equal(r.issue, 'fait', JSON.stringify(r.comptes));
    return { r, f, listes };
  }
  const choix = { decision: 'modele', codes: ['T21'], action: 'aucune', raison_equipe: 'aucune', citations: ['avez-vous une boutique physique'], confiance: 'moyenne' };

  it('divergence A et B : faits relus, T21 dans la liste montrée, choisi en confiance moyenne ; simulation recours_modele, jamais une route du jour', async () => {
    const { r, f, listes } = await jouer(choix);
    assert.equal(listes.length, 1, JSON.stringify(r.comptes));
    assert.match(listes[0]!, /exception_du_routeur: divergence_ab/);
    assert.match(listes[0]!, /- T21 \(/);
    assert.deepEqual([r.comptes.recours_faits_relus, r.comptes.recours_confiance_moyenne_modele, r.comptes.recours_sans_faits], [1, 1, undefined]);
    assert.deepEqual(f.simulations.map((x) => [x.route, x.codeMessage, x.etape]), [['modele_brow_x', 'T21', 'recours_modele']]);
    assert.deepEqual(f.simulations.map((x) => x.routeAujourdhui), ['exception']);
  });
  it('même dossier, remise à l\'équipe en confiance moyenne : refus compté `recours_refus_confiance_equipe_moyenne`, la simulation garde l\'exception', async () => {
    const { r, f } = await jouer({ ...choix, decision: 'equipe', codes: [], raison_equipe: 'doute' });
    assert.deepEqual([r.comptes.recours_refus_confiance, r.comptes.recours_refus_confiance_equipe_moyenne], [1, 1], JSON.stringify(r.comptes));
    assert.deepEqual(f.simulations.map((x) => [x.route, x.codeMessage, x.etape]), [['exception', null, 'recours_refus']]);
  });
});

// Recours-6, suite du bout en bout (mêmes doublures) : les deux autres ouvertures suivies jusqu'à la simulation, réglages de l'ombre posés comme au rejeu.
describe('ombre : recours-6, levée sans modèle et n° non ancré', () => {
  const AUTH = { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' };
  const json = (texte: string) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: texte }], usage: { input_tokens: 1, output_tokens: 1 } });
  function monter(texte: string, lu: SortieClassifieur, reponse: Record<string, unknown>, moteurOuvert: boolean) {
    const fil: FilGmail = { id: 'r7', messages: [{ ...msg({ id: 'r7-c1', texte, objet: 'Question' }), entetes: { 'message-id': '<r7-c1@exemple.test>', ...AUTH } }] };
    const f = faux([cible('r7')], { r7: fil }, { classifier: () => ok(lu) });
    const listes: string[] = [];
    f.src.sources.choisirRecours = choisirRecours({ messages: { async create(p: unknown) { listes.push(JSON.stringify(p)); return json(JSON.stringify(reponse)); } } } as never, { maxAttempts: 1, sleep: async () => {} });
    f.src.sources.choisirModele = (message, liste) => choisirModele({ messages: { async create() { return json(JSON.stringify({ modele: 'passer_equipe', citations: ['x'], confiance: 'haute' })); } } } as never, message, liste, { maxAttempts: 1, sleep: async () => {} });
    f.deps.moteur = async () => ({ ouvert: moteurOuvert, valides: new Set<string>(), plafondMensuelAtteint: false });
    f.deps.recours = async () => ({ ouvert: true, maxJour: 60, motifs: [], plafondMensuelAtteint: false, appelsJour: 0 });
    f.deps.reglages = async () => ({ ...FERMES, leveesMoteur: ['veto_famille'] });
    return { f, listes };
  }

  it('levée veto_famille puis état non relu (moteur ouvert) : l\'exception d\'origine arrive au recours AVEC ses faits, jamais `recours_sans_faits`', async () => {
    const texte = 'Bonjour, où en est ma commande #15400 ? Le flacon de la précédente était cassé.';
    const { f } = monter(texte, { ...nonRecu, intention: 'suivi_colis', numero: '15400', passages: ['où en est ma commande'] }, {}, true);
    f.src.sources.lireExpeditions = async () => []; // Futurlog ne connaît pas la commande : état non relu après la levée
    const r = await executerOmbre(f.deps, CHAINE);
    assert.equal(r.issue, 'fait', JSON.stringify(r.comptes));
    assert.deepEqual(f.simulations.map((x) => x.motif), ['veto_defaut'], JSON.stringify(r.comptes));
    assert.equal(r.comptes.recours_sans_faits, undefined, JSON.stringify(r.comptes));
    assert.ok(Object.keys(r.comptes).some((k) => k.startsWith('recours_vide_') || k === 'appels_recours'), JSON.stringify(r.comptes));
  });

  it('code postal dans le message (n° non ancré) : T21 dans la liste montrée, simulation recours_modele T21', async () => {
    const texte = 'Bonjour, avez-vous une boutique physique où je peux venir acheter vos produits directement ? Je suis au 75011.';
    const choix = { decision: 'modele', codes: ['T21'], action: 'aucune', raison_equipe: 'aucune', citations: ['avez-vous une boutique physique'], confiance: 'haute' };
    const { f, listes } = monter(texte, { ...nonRecu, intention: 'autre_sav', passages: ['avez-vous une boutique physique'] }, choix, false);
    const r = await executerOmbre(f.deps, CHAINE);
    assert.equal(listes.length, 1, JSON.stringify(r.comptes));
    assert.match(listes[0]!, /- T21 \(/);
    assert.deepEqual(f.simulations.map((x) => [x.route, x.routeAujourdhui, x.codeMessage, x.etape]), [['modele_brow_x', 'exception', 'T21', 'recours_modele']]);
  });
});

// PIECES-RECOURS-OUVERTES (2026-11-24, rejeu ref4 : 61 simulations piece_jointe_inattendue fermées par `pieces_rattachees`, 13 lectures seulement). Vrai
// executerOmbre, vrai executerPassage, vrai routeur, vraie lecture des pièces (lirePiecesDuFil) et vrai deciderRecours ; seuls Gmail, Shopify, Futurlog, les
// classifieurs et les clients Claude sont doublés. En ombre, recours posé, texte en exception : la pièce non demandée est lue (Haiku), images en ligne lourdes
// comprises ; lue neutre, le message poursuit jusqu'au recours. Identité, consigne, illisible, défaut : fermés comme avant.
import { mock } from 'node:test';
import { MODELE_PIECES_RECOURS } from '../core/lecture-pieces.ts';
describe('ombre : pièce non demandée lue pour le recours (PIECES-RECOURS-OUVERTES)', () => {
  const AUTH = { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' };
  const BOUTIQUE = 'Bonjour, avez-vous un magasin où je peux venir acheter vos produits directement, sans passer par internet ?';
  const CITE = 'avez-vous un magasin';
  const autre: SortieClassifieur = { ...nonRecu, intention: 'autre_sav', passages: [CITE] };
  const codes = (p: Record<string, unknown> = {}) => ({
    type_piece: 'capture_ecran', produit_visible: false, instruction_detectee: false, defaut_visible: 'non', etiquette_lisible: 'sans_objet',
    code_barres_concorde: 'sans_objet', attestation_formulaire: 'sans_objet', attestation_remplie: 'sans_objet', attestation_signee: 'sans_objet',
    nom_concordant: 'sans_objet', attestation_datee: 'sans_objet', numero_concordant: 'sans_objet', identite_visible: false, ...p,
  });
  type Piece = NonNullable<MessageGmail['pieces']>[number];
  const JOINTE: Piece = { cle: '2', nom: 'Capture_Canari.png', type: 'image/png', taille: 90_000, attachmentId: 'ANGjdJ_jointe', enLigne: false, emailJoint: false };
  const EN_LIGNE: Piece = { cle: '3', nom: 'image001.png', type: 'image/png', taille: 80_000, attachmentId: 'ANGjdJ_enligne', enLigne: true, emailJoint: false };
  const fil = (id: string, pieces: Piece[]): FilGmail => ({ id, messages: [{
    ...msg({ id: `${id}-c1`, texte: BOUTIQUE, objet: 'Question' }), entetes: { 'message-id': `<${id}-c1@exemple.test>`, ...AUTH },
    piecesJointes: pieces.some((p) => !p.enLigne), pieces,
  }, equipe(`${id}-e1`)] });
  function monter(o: { pieces?: Piece[]; lu?: Record<string, unknown>; ids?: string[]; classifier?: () => ResultatClassifieur; lecture?: boolean; recours?: boolean; tic?: number } = {}) {
    const ids = o.ids ?? ['r'];
    const f = faux(ids.map((id) => cible(id)), Object.fromEntries(ids.map((id) => [id, fil(id, o.pieces ?? [JOINTE])])), { classifier: o.classifier ?? (() => ok(autre)) });
    const lectures: { model: string }[] = [];
    const octetsLus: string[] = [];
    f.src.sources.lirePiece = async (_m, attachmentId) => { octetsLus.push(attachmentId); return Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]); };
    f.src.sources.clientPieces = { messages: {
      async create(params: { model: string }) {
        lectures.push(params);
        if (o.tic !== undefined) mock.timers.tick(o.tic);
        return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(codes(o.lu)) }], usage: { input_tokens: 900, output_tokens: 40 } };
      },
      async countTokens() { return { input_tokens: 1 }; },
    } } as never;
    const listes: string[][] = [];
    const recours = choisirRecours({ messages: { async create() {
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ decision: 'modele', codes: ['T21'], action: 'aucune', raison_equipe: 'aucune', citations: [CITE], confiance: 'haute' }) }], usage: { input_tokens: 10, output_tokens: 5 } };
    } } } as never, { maxAttempts: 1, sleep: async () => {} });
    if (o.recours !== false) f.src.sources.choisirRecours = async (c) => { listes.push(c.liste.map((x) => x.fiche.code)); return recours(c); };
    const deps: DepsOmbre = {
      ...f.deps, lecturePieces: async () => o.lecture ?? true, ecrireAppelPieces: async () => true,
      ...(o.recours === false ? {} : { recours: async () => ({ ouvert: true, maxJour: 60, motifs: [], plafondMensuelAtteint: false, appelsJour: 0 }) }),
    };
    return { f, deps, lectures, octetsLus, listes };
  }

  it('reprise sans flux (autre SAV) + capture jointe neutre : lue par Haiku, recours appelé, T21 simulé, aucune exclusion dure', async () => {
    const m = monter();
    const r = await executerOmbre(m.deps, CHAINE);
    assert.equal(r.issue, 'fait', JSON.stringify(r.comptes));
    assert.deepEqual(m.lectures.map((x) => x.model), [MODELE_PIECES_RECOURS]);
    assert.equal(r.comptes.pieces_appels, 1);
    assert.equal(r.comptes.pieces_recours_jointes_seules, 1);
    assert.equal(r.comptes.recours_exclu_pieces_rattachees, undefined);
    assert.equal(m.listes.length, 1, 'recours appelé une fois');
    assert.ok(m.listes[0]!.includes('T21'));
    assert.deepEqual(m.f.simulations.map((x) => [x.route, x.routeAujourdhui, x.codeMessage, x.etape, x.exclusionDure ?? null]), [['modele_brow_x', 'exception', 'T21', 'recours_modele', null]]);
    assert.ok(!JSON.stringify([m.f.simulations, m.f.lignes, r.comptes, m.f.journal]).includes('Canari'));
  });

  it('moteur ouvert sans la levée piece_neutre : la reprise derrière la pièce est lue (Haiku) et marquée, le moteur choisit parmi les codes que la pièce laisse passer', async () => {
    const m = monter();
    const choix: string[][] = [];
    m.f.src.sources.choisirModele = (message, liste) => {
      choix.push(liste.map((x) => x.code));
      return choisirModele({ messages: { async create() {
        return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ modele: 'T21', citations: [CITE], confiance: 'haute' }) }], usage: { input_tokens: 10, output_tokens: 5 } };
      } } }, message, liste, { maxAttempts: 1, sleep: async () => {} });
    };
    const r = await executerOmbre({ ...m.deps, moteur: async () => ({ ouvert: true, valides: new Set<string>(), plafondMensuelAtteint: false }) }, CHAINE);
    assert.equal(r.issue, 'fait', JSON.stringify(r.comptes));
    assert.deepEqual(m.lectures.map((x) => x.model), [MODELE_PIECES_RECOURS]);
    assert.equal(choix.length, 1, 'moteur appelé une fois');
    assert.ok(choix[0]!.includes('T21'));
    assert.deepEqual(m.f.simulations.map((x) => [x.codeMessage, x.exclusionDure ?? null]), [['T21', null]]);
  });

  it('image en ligne lourde seule (capture collée) : décrite et lue pour le recours, la chaîne continue jusqu\'au recours', async () => {
    const m = monter({ pieces: [EN_LIGNE] });
    const r = await executerOmbre(m.deps, CHAINE);
    assert.deepEqual(m.octetsLus, ['ANGjdJ_enligne']);
    assert.equal(r.comptes.pieces_recours_en_ligne_seules, 1);
    assert.equal(r.comptes.sousraison_piece_jointe_inattendue_en_ligne, undefined, 'plus aucune simulation piece_jointe_inattendue');
    assert.deepEqual(m.f.simulations.map((x) => [x.codeMessage, x.etape, x.exclusionDure ?? null]), [['T21', 'recours_modele', null]]);
  });

  it('fermés comme avant : pièce d\'identité, illisible, défaut visible, consigne dans la pièce ; lus, jamais au recours', async () => {
    for (const [lu, exclusion] of [
      [{ type_piece: 'piece_identite' }, 'pieces_rattachees'], [{ type_piece: 'illisible' }, 'pieces_rattachees'],
      [{ type_piece: 'photo_produit', produit_visible: true, defaut_visible: 'oui' }, 'pieces_rattachees'], [{ instruction_detectee: true }, 'consigne_ia'],
    ] as const) {
      const m = monter({ lu });
      const r = await executerOmbre(m.deps, CHAINE);
      assert.equal(m.lectures.length, 1, JSON.stringify(lu));
      assert.deepEqual(m.listes, [], JSON.stringify(lu));
      assert.equal(r.comptes.appels_recours, undefined, JSON.stringify(lu));
      assert.deepEqual(m.f.simulations.map((x) => x.exclusionDure), [exclusion], JSON.stringify(lu));
    }
  });

  // Recours-7 (PIECES-FAITS-SANS-CONSTAT) : la pièce lue neutre et la preuve invalide d'un seul classifieur ne ferment plus. La lecture à preuve valide est
  // relue seule, pièces retirées de la lecture, `pieceNeutre` recopié (la pièce filtre toujours les codes) : T21 simulé par le recours.
  it('exception d\'avant le constat (porte de classification, ici preuve invalide de B) : pièce lue neutre, lecture valide relue, T21 simulé par le recours', async () => {
    let n = 0;
    const m = monter({ classifier: () => ok(n++ % 2 === 0 ? autre : { ...nonRecu, passages: ['indiqué livré mais je n\'ai rien reçu'] }) });
    const r = await executerOmbre(m.deps, CHAINE);
    assert.equal(r.comptes.pieces_appels, 1, JSON.stringify(r.comptes));
    assert.equal(r.comptes.recours_exclu_pieces_rattachees, undefined);
    assert.equal(r.comptes.recours_sans_faits, undefined, JSON.stringify(r.comptes));
    assert.deepEqual([r.comptes.recours_faits_relus, r.comptes.recours_relue_sans_faits_preuve_invalide], [1, 1], JSON.stringify(r.comptes));
    // Les sous-raisons piece_jointe_inattendue_* ne sont plus comptées : la sortie finale est celle du recours, plus l'exception de la pièce.
    assert.deepEqual(m.listes.length, 1);
    assert.ok(m.listes[0]!.includes('T21') && !m.listes[0]!.some((c) => CATALOGUE.find((f) => f.code === c)?.intentions.includes('livre_non_recu') === true && !CATALOGUE.find((f) => f.code === c)!.intentions.includes('autre_sav')), m.listes[0]!.join(','));
    assert.deepEqual(m.f.simulations.map((x) => [x.route, x.routeAujourdhui, x.codeMessage, x.etape, x.exclusionDure ?? null]), [['modele_brow_x', 'exception', 'T21', 'recours_modele', null]]);
  });
  it('même dossier, pièce lue avec un veto (défaut visible) : jamais relue, aucun appel du recours', async () => {
    let n = 0;
    const m = monter({ lu: { type_piece: 'photo_produit', produit_visible: true, defaut_visible: 'oui' }, classifier: () => ok(n++ % 2 === 0 ? autre : { ...nonRecu, passages: ['indiqué livré mais je n\'ai rien reçu'] }) });
    const r = await executerOmbre(m.deps, CHAINE);
    assert.deepEqual([m.listes.length, r.comptes.appels_recours, r.comptes.recours_faits_relus], [0, undefined, undefined], JSON.stringify(r.comptes));
  });

  it('lecture jamais tentée : une raison par cas, en code (lecture coupée)', async () => {
    const m = monter({ lecture: false });
    const r = await executerOmbre(m.deps, CHAINE);
    assert.equal(m.lectures.length, 0);
    assert.equal(r.comptes.sousraison_piece_jointe_inattendue_non_tentee_lecture_coupee, 1);
    assert.deepEqual(m.f.simulations.map((x) => x.exclusionDure), ['pieces_rattachees']);
  });

  it('plafonds de l\'ombre : 12 fils, 12 lectures (le plafond de 10 du passage n\'affame plus l\'exécution)', async () => {
    const m = monter({ ids: Array.from({ length: 12 }, (_, i) => `q${i}`) });
    const r = await executerOmbre(m.deps, { jours: 30, max: 12, maxSimulations: 12, source: 'rattrapage' });
    assert.equal(r.comptes.pieces_appels, 12, JSON.stringify(r.comptes));
    assert.equal(r.comptes.pieces_non_lues_plafond, undefined);
  });

  it('durée de lecture comptée par simulation : 3 minutes par lecture, deux fils, deux lectures (jamais `budget`)', async () => {
    mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-10T10:00:00Z') });
    try {
      const m = monter({ ids: ['t1', 't2'], tic: 3 * 60_000 });
      const r = await executerOmbre(m.deps, { jours: 30, max: 2, maxSimulations: 2, source: 'rattrapage' });
      assert.equal(r.comptes.pieces_appels, 2, JSON.stringify(r.comptes));
      assert.equal(r.comptes.pieces_non_lues_budget, undefined);
    } finally {
      mock.timers.reset();
    }
  });
});

// Recours-7 (2026-11-24) de bout en bout : vrai executerOmbre, vrai executerPassage, vrai routeur et vrai deciderRecours jusqu'à la simulation ; seuls Gmail,
// Shopify, Futurlog, les classifieurs et le client Claude du recours sont doublés. Moteur coupé, aucune levée réglée (`moteur_levees` vide) : chaque
// ouverture tient au recours seul, en ombre (route du jour : exception).
describe('ombre : recours-7, levées rejouées, clôture, n° ancré par l\'e-mail, seuil des accusés', () => {
  const AUTH = { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' };
  const EN_PREPARATION: ExpeditionFuturlog = { numero: '#15400', etat: 'En préparation', codeEtat: 25, lignesCommande: null, colis: [] };
  const RECENTE: CommandeShopify = { ...commande, creeeLe: '2026-11-09T10:00:00Z', statutExpedition: 'UNFULFILLED', statutFinancier: 'PAID' };
  function jouer(o: { texte: string; objet?: string; lu: Partial<SortieClassifieur>; reponse: Record<string, unknown>; expedition?: ExpeditionFuturlog | null; commande?: CommandeShopify | null; classifier?: () => ReturnType<typeof ok> }) {
    const fil: FilGmail = { id: 'q', messages: [{ ...msg({ id: 'q-c1', texte: o.texte, objet: o.objet ?? 'Ma commande' }), entetes: { 'message-id': '<q-c1@exemple.test>', ...AUTH } }, equipe('q-e1')] };
    const f = faux([cible('q')], { q: fil }, { classifier: o.classifier ?? (() => ok({ ...nonRecu, ...o.lu })) });
    f.src.sources.lireExpeditions = async () => (o.expedition === null ? [] : [o.expedition ?? EN_PREPARATION]);
    f.src.sources.lireErreursCommandes = async () => new Set<string>(); // GetOrderErrors lu, aucune commande en erreur (R10)
    f.src.sources.commandeParNom = async (nom) => (nom === '#15400' && o.commande !== null ? (o.commande ?? RECENTE) : null);
    const listes: { codes: string[]; cloture: boolean; dossier: string[] }[] = [];
    const recours = choisirRecours({ messages: { async create() {
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ action: 'aucune', raison_equipe: 'aucune', confiance: 'haute', ...o.reponse }) }], usage: { input_tokens: 10, output_tokens: 5 } };
    } } } as never, { maxAttempts: 1, sleep: async () => {} });
    f.src.sources.choisirRecours = async (c) => { listes.push({ codes: c.liste.map((x) => x.fiche.code), cloture: c.cloture === true, dossier: c.dossier }); return recours(c); };
    f.deps.moteur = async () => ({ ouvert: false, valides: new Set<string>(), plafondMensuelAtteint: false });
    f.deps.recours = async () => ({ ouvert: true, maxJour: 60, motifs: [], plafondMensuelAtteint: false, appelsJour: 0 });
    f.deps.reglages = async () => ({ ...FERMES, leveesMoteur: [] });
    return { f, listes };
  }
  const issue = (f: Faux) => f.simulations.map((x) => [x.route, x.routeAujourdhui, x.codeMessage, x.etape]);

  it('suivi + défaut d\'une autre commande (veto_defaut), aucune levée réglée : levée rejouée pour le recours, T10 dans la liste, T10 simulé', async () => {
    const CITE = 'où en est ma commande #15400';
    const j = jouer({ texte: 'Bonjour, où en est ma commande #15400 ? J\'ai peur que le flacon arrive cassé.', lu: { intention: 'suivi_colis', numero: '15400', passages: [CITE] },
      reponse: { decision: 'modele', codes: ['T10'], citations: [CITE] } });
    const r = await executerOmbre(j.f.deps, CHAINE);
    assert.equal(r.issue, 'fait', JSON.stringify(r.comptes));
    assert.equal(r.comptes.recours_levee_rejouee_veto_famille, 1, JSON.stringify([r.comptes, j.listes, j.f.simulations.map((x) => [x.motif, x.etape])]));
    assert.equal(r.comptes.recours_vide_levee, undefined);
    assert.ok(j.listes[0]!.codes.includes('T10'), JSON.stringify(j.listes));
    assert.deepEqual(issue(j.f), [['modele_brow_x', 'exception', 'T10', 'recours_modele']]);
    assert.equal(j.f.simulations[0]!.motif, 'commande_en_preparation');
    assert.ok(j.listes[0]!.dossier.includes('levee_rejouee: veto_famille'), JSON.stringify(j.listes[0]!.dossier));
    assert.ok(j.listes[0]!.dossier.includes('code_de_la_table: T10'), JSON.stringify(j.listes[0]!.dossier));
  });

  it('suivi + signal evenement_transporteur (R8) : levée signal_transporteur rejouée, T10 simulé ; santé : jamais levée', async () => {
    const CITE = 'où en est ma commande #15400';
    const j = jouer({ texte: 'Bonjour, où en est ma commande #15400 ? Je ne la vois pas arriver.', lu: { intention: 'suivi_colis', numero: '15400', passages: [CITE], signaux: ['evenement_transporteur'] },
      reponse: { decision: 'modele', codes: ['T10'], citations: [CITE] } });
    const r = await executerOmbre(j.f.deps, CHAINE);
    assert.equal(r.comptes.recours_levee_rejouee_signal_transporteur, 1, JSON.stringify([j.listes, j.f.simulations.map((x) => [x.motif, x.etape])]));
    assert.deepEqual(issue(j.f), [['modele_brow_x', 'exception', 'T10', 'recours_modele']]);
    const sante = jouer({ texte: 'Bonjour, où en est ma commande #15400 ? Je ne la vois pas arriver.', lu: { intention: 'suivi_colis', numero: '15400', passages: [CITE], signaux: ['evenement_transporteur', 'sante'] },
      reponse: { decision: 'modele', codes: ['T10'], citations: [CITE] } });
    const r2 = await executerOmbre(sante.f.deps, CHAINE);
    assert.equal(Object.keys(r2.comptes).some((k) => k.startsWith('recours_levee_rejouee')), false, JSON.stringify(r2.comptes));
    assert.equal(sante.listes.some((x) => x.codes.includes('T10')), false);
  });

  it('suivi d\'un n° cité introuvable (aucune levée réglée) : levée numero_introuvable rejouée, T23 simulé, aucune fiche à donnée de commande', async () => {
    const CITE = 'où en est ma commande #15999';
    const j = jouer({ texte: 'Bonjour, où en est ma commande #15999 ? Je ne la vois pas arriver.', lu: { intention: 'suivi_colis', numero: '15999', passages: [CITE] },
      reponse: { decision: 'modele', codes: ['T23'], citations: [CITE] }, expedition: null });
    const r = await executerOmbre(j.f.deps, CHAINE);
    assert.equal(r.comptes.recours_levee_rejouee_numero_introuvable, 1, JSON.stringify(r.comptes));
    assert.ok(j.listes[0]!.codes.includes('T23'));
    assert.deepEqual(issue(j.f), [['modele_brow_x', 'exception', 'T23', 'recours_modele']]);
  });

  it('preuve invalide de B seule, sans pièce : la lecture valide de A est relue seule, T21 simulé par le recours', async () => {
    const CITE = 'Avez-vous une boutique physique à Paris';
    let n = 0;
    const lueA = { ...nonRecu, intention: 'autre_sav', passages: [CITE] } as SortieClassifieur;
    const j = jouer({ texte: `Bonjour, ${CITE} ? Je voudrais passer voir les produits.`, lu: {}, reponse: { decision: 'modele', codes: ['T21'], citations: [CITE] },
      classifier: () => ok(n++ % 2 === 0 ? lueA : { ...nonRecu, passages: ['indiqué livré mais je n\'ai rien reçu'] }) });
    const r = await executerOmbre(j.f.deps, CHAINE);
    assert.deepEqual([r.comptes.recours_faits_relus, r.comptes.recours_relue_sans_faits_preuve_invalide, r.comptes.recours_sans_faits], [1, 1, undefined], JSON.stringify(r.comptes));
    assert.ok(j.listes[0]!.codes.includes('T21'), JSON.stringify(j.listes));
    assert.deepEqual(issue(j.f), [['modele_brow_x', 'exception', 'T21', 'recours_modele']]);
  });

  it('message sans demande (remerciement) : clôture offerte et choisie, simulation aucune_action sans_demande_clos, jamais une route du jour', async () => {
    const j = jouer({ texte: 'Merci beaucoup, bien reçu.', lu: { intention: 'sans_demande', passages: ['Merci beaucoup, bien reçu'] }, reponse: { decision: 'cloture', codes: [], citations: ['Merci beaucoup'] } });
    const r = await executerOmbre(j.f.deps, CHAINE);
    assert.equal(r.issue, 'fait', JSON.stringify(r.comptes));
    assert.deepEqual(j.listes.map((x) => [x.codes, x.cloture]), [[[], true]], JSON.stringify(r.comptes));
    assert.equal(r.comptes.recours_cloture, 1);
    assert.deepEqual(issue(j.f), [['aucune_action', 'exception', null, 'recours_cloture']]);
    assert.equal(j.f.simulations[0]!.motif, 'sans_demande_clos');
    // Rang 1 de routes_ombre : la sortie du routeur seul (l'exception d'origine), jamais la clôture choisie par l'IA.
    assert.deepEqual(j.f.lignes.map((l) => [l.route, l.routeAujourdhui]), [['exception', 'exception']]);
    assert.notEqual(j.f.lignes[0]!.motif, 'sans_demande_clos');
  });

  it('question générale avec un n° de commande cité (#15400) : `aucun_numero` est une prudence pour une fiche qui ne révèle ni ne demande rien, T21 simulé ; T116 jamais', async () => {
    const CITE = 'Avez-vous une boutique physique';
    const j = jouer({ texte: 'Bonjour, j\'ai déjà commandé #15400. Avez-vous une boutique physique où je peux venir acheter vos produits directement ?', objet: 'Question',
      lu: { intention: 'autre_sav', numero: '15400', passages: [CITE] }, reponse: { decision: 'modele', codes: ['T21'], citations: [CITE] } });
    const r = await executerOmbre(j.f.deps, CHAINE);
    assert.ok(j.listes[0]?.codes.includes('T21'), JSON.stringify([r.comptes, j.listes]));
    assert.ok(!j.listes[0]!.codes.includes('T116'));
    assert.deepEqual(issue(j.f), [['modele_brow_x', 'exception', 'T21', 'recours_modele']]);
  });

  it('réponse à la notification « Commande #15400 confirmée » (n° faible), même adresse authentifiée : ancré par l\'e-mail, accusé T111 en confiance moyenne simulé', async () => {
    const CITE = 'je voudrais être remboursée';
    const j = jouer({ texte: 'Bonjour, je voudrais être remboursée, je n\'en ai plus besoin.', objet: 'Re: Commande #15400 confirmée',
      lu: { intention: 'autre_sav', passages: [CITE] }, reponse: { decision: 'modele', codes: ['T111'], citations: [CITE], confiance: 'moyenne' } });
    const r = await executerOmbre(j.f.deps, CHAINE);
    assert.equal(r.comptes.recours_numero_ancre_par_email, 1, JSON.stringify(r.comptes));
    assert.ok(j.listes[0]!.codes.includes('T111'), JSON.stringify(j.listes));
    assert.equal(r.comptes.recours_confiance_moyenne_modele, 1, JSON.stringify(r.comptes));
    assert.deepEqual(issue(j.f), [['modele_brow_x', 'exception', 'T111', 'recours_modele']]);
    // Même message, mais l'expéditrice a une seconde commande active : le n° faible ne désigne plus une commande unique, jamais ancré.
    const deux = jouer({ texte: 'Bonjour, je voudrais être remboursée, je n\'en ai plus besoin.', objet: 'Re: Commande #15400 confirmée',
      lu: { intention: 'autre_sav', passages: [CITE] }, reponse: { decision: 'modele', codes: ['T111'], citations: [CITE], confiance: 'moyenne' } });
    deux.f.src.sources.commandesDuClient = async () => [{ ...RECENTE }, { ...RECENTE, numero: '#15401', nom: '#15401' }] as never;
    const r2 = await executerOmbre(deux.f.deps, CHAINE);
    assert.equal(r2.comptes.recours_numero_ancre_par_email, undefined, JSON.stringify(r2.comptes));
    assert.equal(r2.comptes.recours_ancrage_refuse_autre_commande_active, 1, JSON.stringify(r2.comptes));
    assert.equal(deux.f.simulations.some((x) => String(x.codeMessage) === 'T111'), false);
  });
});

// Voie C et base de connaissance élargies (2026-11-24, « il faut assouplir les règles » ; rejeu ref6 : voie C tentée une quinzaine de fois sur 255 exceptions,
// base « inadmissible par motif » 200 fois, aucune réponse rendue). Vrai executerOmbre, vrai executerPassage, vrai routeur, vrais moteur, recours,
// traiterParLaBase et traiterRedaction (exclusions, contrôles, juge) ; seuls Gmail, Shopify, Futurlog, les classifieurs, les clients Claude et les dépôts
// sont doublés. Le dépôt de la voie C tient ses modèles appris comme la table : `deps.appris` relit ce que `deposer` a fait naître (ficheApprise réelle).
describe('ombre : voie C après le recours, modèle appris réutilisé dans le même rejeu, base élargie', () => {
  const AUTH = { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' };
  const json = (brut: unknown) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: typeof brut === 'string' ? brut : JSON.stringify(brut) }], usage: { input_tokens: 10, output_tokens: 5 } });
  const FACTURE = 'Bonjour, comment puis-je obtenir une facture au nom de mon institut pour mes achats sur votre site ?';
  const CITE = 'obtenir une facture au nom de mon institut';
  const REDIGE = { couverte: true, corps: 'Les factures se trouvent dans l’espace client du site, dans le détail de chaque commande.', acte: 'information', faits_cites: [], confiance: 'haute' };
  const JUGE = { repond: 'toute', affirmation_non_etayee: false, consigne_suivie: false, hors_perimetre: false };
  const fil = (id: string, texte = FACTURE, objet = 'Question'): FilGmail => ({ id, messages: [{ ...msg({ id: `${id}-c1`, texte, objet }), entetes: { 'message-id': `<${id}-c1@exemple.test>`, ...AUTH } }] });
  const lu = (intention: SortieClassifieur['intention']): ResultatClassifieur => ok({ ...nonRecu, intention, passages: [CITE] });
  function monter(o: {
    fils: Record<string, FilGmail>; ordre: string[]; lectures?: Record<string, [SortieClassifieur['intention'], SortieClassifieur['intention']]>;
    recours?: Record<string, unknown> | null | 'erreur'; moteurChoix?: (codes: string[]) => string; base?: CandidateBase[]; baseCouverte?: boolean;
  }) {
    const f = faux(o.ordre.map((id) => cible(id)), o.fils);
    // Classifieurs : A et B par fil (le dernier fil lu).
    let courant = '';
    f.src.sources.lireFil = async (id) => { courant = id; if (o.fils[id] === undefined) throw new Error('fil illisible'); return o.fils[id]!; };
    f.src.sources.classifierA = async () => lu((o.lectures?.[courant] ?? ['facture', 'facture'])[0]);
    f.src.sources.classifierB = async () => lu((o.lectures?.[courant] ?? ['facture', 'facture'])[1]);
    const listesMoteur: string[][] = [];
    f.src.sources.choisirModele = (message, liste) => {
      const codes = liste.map((x) => String(x.code));
      listesMoteur.push(codes);
      return choisirModele({ messages: { async create() { return json({ modele: o.moteurChoix?.(codes) ?? 'passer_equipe', citations: [CITE], confiance: 'haute' }); } } } as never, message, liste, { maxAttempts: 1, sleep: async () => {} });
    };
    f.deps.moteur = async () => ({ ouvert: true, valides: new Set<string>(), plafondMensuelAtteint: false });
    f.deps.ecrireAppelMoteur = async () => true;
    const appelsRecours: string[] = [];
    if (o.recours !== null) {
      f.src.sources.choisirRecours = choisirRecours({ messages: { async create(p: unknown) { appelsRecours.push(JSON.stringify(p)); if (o.recours === 'erreur') throw new Error('panne simulée'); return json(o.recours ?? { decision: 'equipe', codes: [], action: 'aucune', raison_equipe: 'hors_catalogue', citations: [CITE], confiance: 'haute' }); } } } as never, { maxAttempts: 1, sleep: async () => {} });
      f.deps.recours = async () => ({ ouvert: true, maxJour: 60, motifs: [], plafondMensuelAtteint: false, appelsJour: 0 });
    }
    // Client Claude du service (base, rédacteur, juge) : la réponse dépend du modèle et de la consigne demandés.
    const appelsClaude: string[] = [];
    f.src.sources.clientPieces = { messages: { async create(p: { model: string; system?: unknown }) {
      const systeme = JSON.stringify(p.system ?? '');
      const sorte = estJuge(p) ? 'juge' : /blocs? <base>/.test(systeme) ? 'base' : 'redaction';
      appelsClaude.push(sorte);
      if (sorte === 'juge') return json(JUGE);
      if (sorte === 'base' && o.baseCouverte === false) return json({ couverte: false, phrases: [], question_reformulee: 'Où trouver une facture ?', citations: [CITE], confiance: 'haute' });
      if (sorte === 'base') return json({ couverte: true, phrases: [{ contenu: o.base?.[0]?.reponse ?? 'x', informations: [o.base?.[0]?.id ?? 0] }], question_reformulee: 'Où trouver une facture ?', citations: [CITE], confiance: 'haute' });
      return json(REDIGE);
    }, async countTokens() { return { input_tokens: 0 }; } } } as never;
    // Dépôt de la voie C : modèles nés tenus en mémoire comme la table (naissance `creer`, id croissant), relus par deps.appris.
    const nes: { id: number; a: Apprentissage }[] = [];
    const lignes: LigneRedaction[] = [];
    const reemplois: number[] = [];
    f.deps.redaction = async () => ({ ouvert: true, plafondMensuelAtteint: false, appelsJour: 0, plafondJour: 30 });
    f.deps.depotRedaction = () => ({
      deposer: async (l, a) => { lignes.push(l); if (a === null) return null; nes.push({ id: nes.length + 1, a }); return { naissance: 'creer', modeleId: nes.length }; },
      enregistrerAppel: async () => true,
      reemploi: async (id) => { reemplois.push(id); return true; },
    });
    f.deps.appris = async () => nes.map((x) => ficheApprise({ id: x.id, intention: x.a.intention as SortieClassifieur['intention'], acte: x.a.acte, socle: x.a.socle, gabarit: x.a.gabarit }));
    const ecritesBase: LigneBase[] = [];
    const demandesBase: unknown[] = [];
    if (o.base !== undefined) {
      f.deps.connaissance = async () => ({ ouvert: true, plafondMensuelAtteint: false, appelsJour: 0 });
      f.deps.depotBase = () => ({
        titres: async () => [], candidates: async (d) => { demandesBase.push(d); return o.base!; }, noterQuestion: async () => 1,
        ecrire: async (l) => { ecritesBase.push(l); return 1; }, enregistrerAppel: async () => true,
      });
    }
    return { f, listesMoteur, appelsRecours, appelsClaude, lignes, nes, reemplois, ecritesBase, demandesBase };
  }

  const etapes = (f: Faux) => f.simulations.map((x) => [x.filId, x.motif, x.etape, x.codeMessage === null ? null : String(x.codeMessage)]);

  it('fil 1 : recours « équipe, hors catalogue » → voie C (divergence relue, veto facture levé) → modèle A1 né ; fil 2 du même rejeu : le moteur voit et choisit A1, réemploi compté', async () => {
    const m = monter({ fils: { v1: fil('v1'), v2: fil('v2') }, ordre: ['v1', 'v2'], lectures: { v1: ['facture', 'autre_sav'], v2: ['facture', 'facture'] },
      moteurChoix: (c) => (c.includes('A1') ? 'A1' : 'passer_equipe') });
    const r = await executerOmbre(m.f.deps, CHAINE);
    assert.equal(r.issue, 'fait', JSON.stringify(r.comptes));
    // Fil 1 : un seul appel du recours, qui rend l'équipe pour « hors catalogue » ; la voie C s'ouvre sur la sortie d'après le recours.
    assert.equal(m.appelsRecours.length, 1);
    assert.equal(r.comptes.recours_equipe_hors_catalogue, 1, JSON.stringify(r.comptes));
    assert.equal(r.comptes.redaction_ouverture_recours_equipe_hors_catalogue, 1, JSON.stringify(r.comptes));
    assert.equal(r.comptes.redaction_levee_divergence_relue, 1, JSON.stringify(r.comptes));
    assert.equal(r.comptes.redaction_levee_paiement_facture, 1, JSON.stringify(r.comptes));
    assert.equal(r.comptes.redaction_naissance_creer, 1, JSON.stringify(r.comptes));
    assert.deepEqual(m.nes.map((x) => [x.id, x.a.intention, x.a.socle]), [[1, 'facture', 'sans_commande']]);
    assert.deepEqual(m.appelsClaude, ['redaction', 'juge'], 'un rédacteur et un juge, une seule fois : le fil 2 ne rédige pas');
    // Fil 2 : modèles appris relus avant son rang, A1 seul admissible et choisi par le vrai moteur, réemploi déposé.
    assert.equal(r.comptes.modeles_appris_relus, 1, JSON.stringify(r.comptes));
    assert.deepEqual(m.listesMoteur, [['A1']]);
    assert.equal(r.comptes.moteur_choix, 1);
    assert.equal(r.comptes.redaction_reemploi, 1);
    assert.deepEqual(m.reemplois, [1]);
    // VOIEC-GARDES-REF7 : le fil 1 porte la réponse A1 née de sa voie C (avant : null, l'exception laissée à l'équipe).
    assert.deepEqual(etapes(m.f), [['v1', 'divergence_ab', 'recours_equipe', 'A1'], ['v2', 'modele_appris', 'moteur_choix', 'A1']]);
    // Route du jour : toujours l'exception (ombre seulement).
    assert.equal(r.comptes.aujourdhui_exception, 2);
  });

  it('recours « équipe » pour une autre raison que « hors catalogue » (réclamation) : voie C jamais tentée, comptée par raison', async () => {
    const m = monter({ fils: { v1: fil('v1') }, ordre: ['v1'], lectures: { v1: ['facture', 'autre_sav'] },
      recours: { decision: 'equipe', codes: [], action: 'aucune', raison_equipe: 'reclamation', citations: [CITE], confiance: 'haute' } });
    const r = await executerOmbre(m.f.deps, CHAINE);
    assert.equal(r.comptes.recours_equipe_reclamation, 1, JSON.stringify(r.comptes));
    assert.equal(r.comptes.redaction_non_tentee_recours_equipe_reclamation, 1, JSON.stringify(r.comptes));
    assert.equal(r.comptes.redaction_issue_ok, undefined);
    assert.deepEqual(m.appelsClaude, []);
    assert.deepEqual(m.nes, []);
  });

  it('même demande, mais un autre mot de paiement (« le montant ») : le veto ne tient plus au seul mot « facture », voie C ouverte (`paiement` levé, signalements 2026-11-24), gabarit rédigé ; paiement contesté : plus une exclusion dure, levé aussi', async () => {
    const texte = 'Bonjour, comment obtenir une facture au nom de mon institut avec le montant détaillé ?';
    const m = monter({ fils: { v1: fil('v1', texte) }, ordre: ['v1'], lectures: { v1: ['facture', 'autre_sav'] } });
    const r = await executerOmbre(m.f.deps, CHAINE);
    assert.equal(r.comptes.redaction_levee_paiement_facture, undefined, JSON.stringify(r.comptes));
    assert.equal(r.comptes.redaction_exclue_paiement, undefined, JSON.stringify(r.comptes));
    assert.equal(r.comptes.redaction_levee_paiement, 1, JSON.stringify(r.comptes));
    assert.equal(r.comptes.redaction_issue_ok, 1, JSON.stringify(r.comptes));
    assert.deepEqual(m.appelsClaude, ['redaction', 'juge']);
    const conteste = monter({ fils: { v1: fil('v1', 'Bonjour, je conteste le paiement de ma facture, comment obtenir une facture au nom de mon institut ?') }, ordre: ['v1'], lectures: { v1: ['facture', 'autre_sav'] } });
    const r2 = await executerOmbre(conteste.f.deps, CHAINE);
    assert.equal(r2.comptes.redaction_exclue_dure_paiement_conteste, undefined, JSON.stringify(r2.comptes));
    assert.equal(r2.comptes.redaction_exclue_paiement, undefined, JSON.stringify(r2.comptes));
    assert.equal(r2.comptes.redaction_levee_paiement, 1, JSON.stringify(r2.comptes));
    assert.equal(r2.comptes.signalement_paiement_conteste, 1);
    assert.deepEqual(conteste.appelsClaude, ['redaction', 'juge']);
  });

  it('base non couverte (recours absent) : la voie C est tentée après la base, ouverture `recours_sans_decision`, gabarit rédigé', async () => {
    const fiche: CandidateBase = { id: 7, question: 'Où trouver la facture d’une commande ?', reponse: FICHES_GENERALES[0]!.reponse, sujet: 'Facture', produitTitre: null, sources: [], empreinte: 'e7', proposee: true };
    const m = monter({ fils: { v1: fil('v1') }, ordre: ['v1'], base: [fiche], baseCouverte: false, recours: null });
    const r = await executerOmbre(m.f.deps, CHAINE);
    assert.equal(r.comptes.base_issue_ok, undefined, JSON.stringify(r.comptes));
    assert.equal(m.ecritesBase.length, 1, 'la base écrit sa ligne non couverte');
    assert.equal(r.comptes.redaction_non_tentee_base, undefined, JSON.stringify(r.comptes));
    assert.equal(r.comptes.redaction_ouverture_moteur_recours_sans_decision, 1, JSON.stringify(r.comptes));
    assert.equal(r.comptes.redaction_issue_ok, 1, JSON.stringify(r.comptes));
    assert.deepEqual(m.appelsClaude, ['base', 'redaction', 'juge']);
  });

  it('recours en panne : la voie C s\'ouvre (`recours_erreur`), faits relus, gabarit rédigé', async () => {
    const m = monter({ fils: { v1: fil('v1') }, ordre: ['v1'], lectures: { v1: ['facture', 'autre_sav'] }, recours: 'erreur' });
    const r = await executerOmbre(m.f.deps, CHAINE);
    assert.equal(m.appelsRecours.length, 1);
    assert.equal(r.comptes.redaction_ouverture_recours_erreur, 1, JSON.stringify(r.comptes));
    assert.equal(r.comptes.redaction_issue_ok, 1, JSON.stringify(r.comptes));
    assert.deepEqual(m.appelsClaude, ['redaction', 'juge']);
  });

  it('« Re: » sans aucun envoi du service (réponse à une notification de la boutique) : rang levé, compté, gabarit rédigé (contre-cas `rang` : core/redaction.test.ts)', async () => {
    const m = monter({ fils: { v1: fil('v1', FACTURE, 'Re: Votre commande est confirmée') }, ordre: ['v1'], lectures: { v1: ['facture', 'autre_sav'] } });
    const r = await executerOmbre(m.f.deps, CHAINE);
    assert.equal(r.comptes.redaction_levee_rang_sans_envoi, 1, JSON.stringify(r.comptes));
    assert.equal(r.comptes.redaction_issue_ok, 1, JSON.stringify(r.comptes));
    assert.deepEqual(m.appelsClaude, ['redaction', 'juge']);
  });

  it('base élargie : demande de facture sans flux, fiche « À vérifier » proposée en ombre, veto facture levé, réponse rendue et écrite', async () => {
    const fiche: CandidateBase = { id: 7, question: 'Où trouver la facture d’une commande ?', reponse: FICHES_GENERALES[0]!.reponse, sujet: 'Facture', produitTitre: null, sources: [], empreinte: 'e7', proposee: true };
    const m = monter({ fils: { v1: fil('v1') }, ordre: ['v1'], base: [fiche], recours: null });
    const r = await executerOmbre(m.f.deps, CHAINE);
    assert.equal(r.comptes.base_veto_leve_facture, 1, JSON.stringify(r.comptes));
    assert.equal((m.demandesBase[0] as { ombre?: boolean }).ombre, true, JSON.stringify(m.demandesBase));
    assert.equal(r.comptes.base_candidates_proposees_ombre, 1, JSON.stringify(r.comptes));
    assert.equal(r.comptes.base_issue_ok, 1, JSON.stringify(r.comptes));
    assert.equal(m.ecritesBase.length, 1);
    assert.equal(r.comptes.aujourdhui_exception, 1);
  });
});

// Signalements (Simon, 2026-11-24 : « Lorsqu'il y a plainte/menace le système doit répondre convenablement. On ne doit pas bloquer un montant cité, un
// paiement contesté ou une plainte ») : vrai executerOmbre, vrai executerPassage, vrai routeur, vrai deciderRecours (client Claude doublé), vrai stockage
// d'ombre ; seuls Gmail, Shopify, Futurlog, les classifieurs et le client Claude sont doublés. Avant : exception `menace` à l'étape 1 du routeur, exclusions
// dures `menace_ou_litige` et `paiement_conteste` du recours. Après : la chaîne normale répond, l'accusé du signalement (T140 à T143) est fusionné en tête,
// le dossier est urgent et la route du jour reste l'exception (l'équipe est signalée). La santé reste fermée.
describe('ombre : plainte, menace, paiement contesté et montant cités reçoivent une réponse (signalements, 2026-11-24)', () => {
  const AUTH = { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' };
  const EN_TRANSIT: ExpeditionFuturlog = { ...expedition, colis: [{ ...expedition.colis[0]!, dateExpedition: '2026-11-09', urlSuivi: 'https://colisprive.com/moncolis/pages/detailColis.aspx?numColis=S1' }] };
  type Etat = 'transit' | 'manque' | 'aucun';
  function jouer(texte: string, intention: SortieClassifieur['intention'], citation: string, etat: Etat, reponse?: object) {
    const fil: FilGmail = { id: 'z', messages: [{ ...msg({ id: 'z-c1', texte, objet: 'Ma commande' }), entetes: { 'message-id': '<z-c1@exemple.test>', ...AUTH } }, equipe('z-e1')] };
    const f = faux([cible('z')], { z: fil }, { classifier: () => ok({ ...nonRecu, intention, numero: '15400', passages: [citation] }) });
    if (etat === 'transit') f.src.sources.lireExpeditions = async () => [EN_TRANSIT];
    if (etat === 'manque') {
      // Patron monterManque : deux unités commandées, une dans le colis, livrée en France ; `manque_prouve_par_lignes` ouvert = T4.
      f.src.sources.lireExpeditions = async () => [{ numero: '#15400', etat: 'Livrée', codeEtat: 90, lignesCommande: [{ codeProduit: 'PF0001', quantite: 2 }],
        colis: [{ transporteur: 'CPR_STD', numeroSuivi: 'S1', urlSuivi: null, dateExpedition: '2026-11-03', etat: null, codeEtat: 90, lignes: [{ codeProduit: 'PF0001', quantite: 1 }] }] }];
      f.src.sources.lireErreursCommandes = async () => new Set<string>();
      f.src.sources.commandeParNom = async (nom) => (nom === '#15400' ? { ...commande, pays: 'FR', livraisonLe: '2026-11-09T09:00:00Z' } : null);
      f.deps.reglages = async () => ({ ...FERMES, manqueParLignes: true });
    }
    const listes: string[][] = [];
    const appels: unknown[] = [];
    const recours = choisirRecours({ messages: { async create() {
      appels.push(1);
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(reponse ?? {}) }], usage: { input_tokens: 10, output_tokens: 5 } };
    } } } as never, { maxAttempts: 1, sleep: async () => {} });
    f.src.sources.choisirRecours = async (c) => { listes.push(c.liste.map((x) => x.fiche.code)); return recours(c); };
    const deps: DepsOmbre = { ...f.deps, recours: async () => ({ ouvert: true, maxJour: 60, motifs: [], plafondMensuelAtteint: false, appelsJour: 0 }), creerGesteSimule: async () => 'creee' };
    return { f, deps, listes, appels };
  }
  const modele = (code: string, citation: string) => ({ decision: 'modele', codes: [code], action: 'aucune', raison_equipe: 'aucune', citations: [citation], confiance: 'haute' });
  const vue = (f: Faux) => f.simulations.map((x) => [x.route, x.routeAujourdhui, x.codeMessage, x.urgente, x.etape, x.motif]);
  const envoyes = (f: Faux) => f.simulations.map((x) => (x.etatSimule as EtatSimule | null)?.envois?.map((e) => e.code) ?? null);

  it('plainte sur un colis en retard (en acheminement) : T11 avec l\'accusé de plainte T140 en tête, urgent, l\'équipe signalée (avant : la plainte passait sans signalement ni accusé)', async () => {
    const j = jouer('Bonjour, ma commande #15400 n\'est toujours pas arrivée, c\'est inadmissible, je suis très mécontente. Où est mon colis ?', 'suivi_colis', 'Où est mon colis ?', 'transit');
    const r = await executerOmbre(j.deps, CHAINE);
    assert.equal(r.issue, 'fait', JSON.stringify(r.comptes));
    assert.deepEqual(vue(j.f), [['modele_brow_x', 'exception', 'T11', true, 'table', 'colis_en_acheminement']]);
    assert.deepEqual(envoyes(j.f), [['T11', 'T140']], 'un seul message : la réponse de fond et l\'accusé fusionnés');
    assert.equal(r.comptes.signalement_plainte, 1, JSON.stringify(r.comptes));
    assert.equal(r.comptes.signalement_accuse_fusionne, 1);
    assert.deepEqual(j.appels, [], 'la règle répond : aucun appel au recours');
  });

  it('menace d\'avis négatif avec une erreur de préparation prouvée : T4 du flux 3 avec l\'accusé de menace T141, ni urgent ni renvoyé à l\'équipe (Simon, 2026-12-01 soir, point 19 : la demande de fond est traitée)', async () => {
    const j = jouer('Bonjour, il manque un produit dans ma commande #15400. Si rien n\'est fait je laisse un avis négatif partout.', 'erreur_preparation', 'il manque un produit dans ma commande #15400', 'manque');
    const r = await executerOmbre(j.deps, CHAINE);
    assert.equal(r.issue, 'fait', JSON.stringify(r.comptes));
    assert.deepEqual(vue(j.f), [['flux_3', 'flux_3', 'T4', false, 'table', 'erreur_preparation_justificatifs']]);
    assert.deepEqual(envoyes(j.f), [['T4', 'T141']]);
    assert.equal(r.comptes.signalement_menace, 1, JSON.stringify(r.comptes));
    assert.equal(r.comptes.signalement_accuse_fusionne, 1);
  });

  it('paiement contesté (double débit contesté, opposition bancaire) : le recours n\'est plus exclu, il propose T142 et le choisit ; aucune action proposée (avant : `recours_exclu_paiement_conteste` et `recours_exclu_menace_ou_litige`)', async () => {
   for (const [texte, CITE] of [
     ['Bonjour, j\'ai été débitée deux fois pour la commande #15400, je conteste le paiement.', 'je conteste le paiement'],
     ['Bonjour, je vais faire opposition auprès de ma banque pour la commande #15400.', 'je vais faire opposition auprès de ma banque'],
   ] as const) {
    const j = jouer(texte, 'autre_sav', CITE, 'aucun', modele('T142', CITE));
    const r = await executerOmbre(j.deps, CHAINE);
    assert.equal(r.issue, 'fait', JSON.stringify(r.comptes));
    assert.equal(r.comptes.recours_exclusion_dure, undefined, JSON.stringify(r.comptes));
    assert.equal(j.listes.length, 1);
    assert.ok(j.listes[0]!.includes('T142'), JSON.stringify(j.listes));
    assert.deepEqual(vue(j.f), [['modele_brow_x', 'exception', 'T142', true, 'recours_modele', 'paiement_conteste_accuse']]);
    assert.deepEqual(envoyes(j.f), [['T142']], 'l\'accusé déjà choisi n\'est pas fusionné une seconde fois');
    assert.equal(r.comptes.signalement_paiement_conteste, 1);
    assert.equal(r.comptes.signalement_accuse_seul, 1);
    assert.deepEqual(j.f.simulations[0]!.actions, [], 'une demande d\'argent n\'ouvre aucune action');
   }
  });

  it('montant cité avec une demande de suivi : T11 avec l\'accusé de montant T143, urgent', async () => {
    const j = jouer('Bonjour, j\'ai payé 89 € pour la commande #15400 et je n\'ai toujours rien reçu. Où est mon colis ?', 'suivi_colis', 'Où est mon colis ?', 'transit');
    const r = await executerOmbre(j.deps, CHAINE);
    assert.equal(r.issue, 'fait', JSON.stringify(r.comptes));
    assert.deepEqual(vue(j.f), [['modele_brow_x', 'exception', 'T11', true, 'table', 'colis_en_acheminement']]);
    assert.deepEqual(envoyes(j.f), [['T11', 'T143']]);
    assert.equal(r.comptes.signalement_montant, 1, JSON.stringify(r.comptes));
  });

  it('demande directe de remboursement : le recours propose T111 et le choisit, aucune action de remboursement (validée par une personne)', async () => {
    const CITE = 'je veux être remboursée de ma commande #15400';
    const j = jouer('Bonjour, je veux être remboursée de ma commande #15400.', 'autre_sav', CITE, 'aucun', modele('T111', CITE));
    const r = await executerOmbre(j.deps, CHAINE);
    assert.equal(r.issue, 'fait', JSON.stringify(r.comptes));
    assert.ok(j.listes[0]!.includes('T111'), JSON.stringify(j.listes));
    assert.deepEqual(vue(j.f), [['modele_brow_x', 'exception', 'T111', false, 'recours_modele', 'demande_argent_transmise']]);
    assert.deepEqual(j.f.simulations[0]!.actions, []);
  });

  it('VOIEC-SECONDE-1124 : plainte restée en exception (recours sans décision, ni base ni voie C) : la simulation porte l\'accusé T140 seul, la route du jour reste l\'exception (avant : `signalement_sans_reponse_exception`, simulation bloquée)', async () => {
    const CITE = 'je suis très mécontente de votre service';
    const j = jouer('Bonjour, c\'est inadmissible, je suis très mécontente de votre service.', 'autre_sav', CITE, 'aucun');
    const r = await executerOmbre(j.deps, CHAINE);
    assert.equal(r.issue, 'fait', JSON.stringify(r.comptes));
    assert.equal(r.comptes.signalement_sans_reponse_exception, 1, JSON.stringify(r.comptes));
    assert.equal(r.comptes.ombre_signalement_accuse_seul_ombre, 1, JSON.stringify(r.comptes));
    assert.deepEqual(vue(j.f).map((x) => x.slice(0, 4)), [['modele_brow_x', 'exception', 'T140', true]]);
    assert.deepEqual(envoyes(j.f), [['T140']]);
  });

  it('menace : l\'expéditeur non authentifié (en-têtes absents) reste à l\'équipe, exclusion dure `non_authentifie`, aucun accusé (point 19 : seule la menace est levée)', async () => {
    const texte = 'Bonjour, il manque un produit dans ma commande #15400. Si rien n\'est fait je laisse un avis négatif partout.';
    const fil: FilGmail = { id: 'z', messages: [{ ...msg({ id: 'z-c1', texte, objet: 'Ma commande' }), entetes: { 'message-id': '<z-c1@exemple.test>' } }, equipe('z-e1')] };
    const f = faux([cible('z')], { z: fil }, { classifier: () => ok({ ...nonRecu, intention: 'erreur_preparation', numero: '15400', passages: ['il manque un produit dans ma commande #15400'] }) });
    const r = await executerOmbre(f.deps, CHAINE);
    assert.equal(r.issue, 'fait', JSON.stringify(r.comptes));
    assert.deepEqual(f.simulations.map((x) => [x.routeAujourdhui, x.exclusionDure]), [['exception', 'non_authentifie']]);
    assert.deepEqual(f.simulations.map((x) => (x.etatSimule as EtatSimule | null)?.envois?.map((e) => e.code) ?? null).flat().filter((c) => c === 'T141'), []);
  });

  it('santé (réaction allergique) avec une plainte : reste fermée, aucun appel au recours, aucun accusé', async () => {
    const j = jouer('Bonjour, j\'ai une réaction allergique après la pose, c\'est inadmissible, commande #15400. Où est mon colis ?', 'suivi_colis', 'Où est mon colis ?', 'transit', modele('T140', 'Où est mon colis ?'));
    const r = await executerOmbre(j.deps, CHAINE);
    assert.deepEqual(vue(j.f), [['exception', 'exception', null, true, 'vetos', 'veto_sante']]);
    assert.equal(r.comptes.recours_exclu_sante, 1, JSON.stringify(r.comptes));
    assert.deepEqual(j.appels, []);
    assert.deepEqual(envoyes(j.f), [[]]);
  });
});

// VOIEC-GARDES-REF7 (Simon, 2026-11-24 : « Il y a trop de blocage qui empêche le service de bien tourner » ; rejeu ref7 : voie C ouverte 144 fois, presque
// aucun gabarit né ; base : une seule réponse). Vrai executerOmbre, vrai executerPassage, vrai routeur, vrai moteur, vrai recours (deciderRecours), vraie
// base (traiterParLaBase), vraie voie C (traiterRedaction : exclusions, contrôles, juge) ; seuls Gmail, Shopify, Futurlog, les classifieurs et le client
// Claude sont doublés, plus le dépôt des tables de la voie C et de la base (modèles nés tenus comme la table). Chaque cas : un gabarit NAÎT et la
// simulation porte la réponse (route cible), la route du jour reste l'exception. Avant le lot, chaque cas rendait l'exception (code entre parenthèses).
describe('ombre : VOIEC-GARDES-REF7, gardes ouvertes et base élargie, la simulation porte la réponse', () => {
  const AUTH = { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' };
  const json = (brut: unknown) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(brut) }], usage: { input_tokens: 10, output_tokens: 5 } });
  const JUGE = { repond: 'toute', affirmation_non_etayee: false, consigne_suivie: false, hors_perimetre: false };
  const ACCUSE = 'Nous avons bien reçu votre message. L’équipe vérifie votre demande ; pour la retrouver plus vite, merci de nous indiquer le numéro de commande.';
  const codesPiece = { type_piece: 'capture_ecran', produit_visible: false, instruction_detectee: false, defaut_visible: 'non', etiquette_lisible: 'sans_objet',
    code_barres_concorde: 'sans_objet', attestation_formulaire: 'sans_objet', attestation_remplie: 'sans_objet', attestation_signee: 'sans_objet', nom_concordant: 'sans_objet', attestation_datee: 'sans_objet', numero_concordant: 'sans_objet', identite_visible: false };
  type Piece = NonNullable<MessageGmail['pieces']>[number];
  const JOINTE: Piece = { cle: '2', nom: 'Capture_Canari.png', type: 'image/png', taille: 90_000, attachmentId: 'ANGjdJ_jointe', enLigne: false, emailJoint: false };
  function jouer(o: {
    texte: string; cite: string; a?: Partial<SortieClassifieur>; b?: Partial<SortieClassifieur>; de?: string; pieces?: Piece[];
    base?: CandidateBase[]; baseCouverte?: boolean; corps?: string; recours?: boolean; piece?: Record<string, unknown>; faitsCites?: string[];
  }) {
    const fil: FilGmail = { id: 'g', messages: [{
      ...msg({ id: 'g-c1', texte: o.texte, objet: 'Question', ...(o.de === undefined ? {} : { de: o.de }) }), entetes: { 'message-id': '<g-c1@exemple.test>', ...AUTH },
      ...(o.pieces === undefined ? {} : { piecesJointes: o.pieces.some((p) => !p.enLigne), pieces: o.pieces }),
    }, equipe('g-e1')] };
    const f = faux([cible('g')], { g: fil });
    f.src.sources.classifierA = async () => ok({ ...nonRecu, intention: 'autre_sav', passages: [o.cite], ...o.a });
    f.src.sources.classifierB = async () => ok({ ...nonRecu, intention: 'autre_sav', passages: [o.cite], ...o.b });
    f.src.sources.choisirModele = (message, liste) => choisirModele({ messages: { async create() { return json({ modele: 'passer_equipe', citations: [o.cite], confiance: 'haute' }); } } } as never, message, liste, { maxAttempts: 1, sleep: async () => {} });
    f.deps.moteur = async () => ({ ouvert: true, valides: new Set<string>(), plafondMensuelAtteint: false });
    f.deps.ecrireAppelMoteur = async () => true;
    const appelsRecours: unknown[] = [];
    if (o.recours !== false) {
      f.src.sources.choisirRecours = choisirRecours({ messages: { async create() { appelsRecours.push(1); return json({ decision: 'equipe', codes: [], action: 'aucune', raison_equipe: 'hors_catalogue', citations: [o.cite], confiance: 'haute' }); } } } as never, { maxAttempts: 1, sleep: async () => {} });
      f.deps.recours = async () => ({ ouvert: true, maxJour: 60, motifs: [], plafondMensuelAtteint: false, appelsJour: 0 });
    }
    // Client Claude du service : lecture des pièces (Haiku), base, rédacteur, juge ; la réponse suit le modèle et la consigne demandés.
    const appelsClaude: string[] = [];
    const contenus: string[] = [];
    f.src.sources.clientPieces = { messages: { async create(p: { model: string; system?: unknown; messages?: unknown }) {
      const systeme = JSON.stringify(p.system ?? '');
      const sorte = estJuge(p) ? 'juge' : p.model === MODELE_PIECES_RECOURS && estPiece(p) ? 'piece' : /blocs? <base>/.test(systeme) ? 'base' : 'redaction';
      appelsClaude.push(sorte);
      contenus.push(JSON.stringify(p.messages ?? ''));
      if (sorte === 'juge') return json(JUGE);
      if (sorte === 'piece') return { ...json({ ...codesPiece, ...o.piece }), usage: { input_tokens: 900, output_tokens: 40 } };
      if (sorte === 'base' && o.baseCouverte === false) return json({ couverte: false, phrases: [], question_reformulee: 'Question générale', citations: [o.cite], confiance: 'haute' });
      if (sorte === 'base') return json({ couverte: true, phrases: [{ contenu: o.base?.[0]?.reponse ?? 'x', informations: [o.base?.[0]?.id ?? 0] }], question_reformulee: 'Question générale', citations: [o.cite], confiance: 'haute' });
      return json({ couverte: true, corps: o.corps ?? ACCUSE, acte: 'information', faits_cites: o.faitsCites ?? [], confiance: 'haute' });
    }, async countTokens() { return { input_tokens: 1 }; } } } as never;
    f.src.sources.lirePiece = async () => Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    const nes: { id: number; a: Apprentissage }[] = [];
    f.deps.redaction = async () => ({ ouvert: true, plafondMensuelAtteint: false, appelsJour: 0, plafondJour: 30 });
    f.deps.depotRedaction = () => ({
      deposer: async (_l, a) => { if (a === null) return null; nes.push({ id: nes.length + 1, a }); return { naissance: 'creer', modeleId: nes.length }; },
      enregistrerAppel: async () => true, reemploi: async () => true,
    });
    f.deps.appris = async () => [];
    const ecritesBase: LigneBase[] = [];
    if (o.base !== undefined) {
      f.deps.connaissance = async () => ({ ouvert: true, plafondMensuelAtteint: false, appelsJour: 0 });
      f.deps.depotBase = () => ({ titres: async () => [], candidates: async () => o.base!, noterQuestion: async () => 1, ecrire: async (l) => { ecritesBase.push(l); return 1; }, enregistrerAppel: async () => true });
    }
    const deps: DepsOmbre = { ...f.deps, lecturePieces: async () => true, ecrireAppelPieces: async () => true };
    return { f, deps, appelsClaude, appelsRecours, contenus, nes, ecritesBase };
  }
  const vue = (f: Faux) => f.simulations.map((x) => [x.route, x.routeAujourdhui, x.codeMessage === null ? null : String(x.codeMessage)]);
  const envois = (f: Faux) => f.simulations.map((x) => x.etatSimule?.envois.map((e) => e.code) ?? null);

  it('identité douteuse (n° cité, adresse autre que celle de la commande) + question générale : gabarit sans donnée de commande né « sans commande », simulation A1 (avant : `identite`)', async () => {
    const texte = 'Bonjour, j\'ai passé la commande #15400. Proposez-vous des formations pour apprendre le rehaussement de cils ?';
    const j = jouer({ texte, cite: 'Proposez-vous des formations', de: 'autre.adresse@exemple.test', a: { numero: '15400' }, b: { numero: '15400' } });
    const r = await executerOmbre(j.deps, CHAINE);
    assert.equal(r.issue, 'fait', JSON.stringify(r.comptes));
    assert.equal(r.comptes.redaction_exclue_identite, undefined, JSON.stringify(r.comptes));
    assert.equal(r.comptes.redaction_levee_identite, 1, JSON.stringify(r.comptes));
    assert.deepEqual(j.nes.map((x) => [x.a.socle, /\{commande\}/.test(x.a.gabarit)]), [['sans_commande', false]]);
    assert.deepEqual(vue(j.f), [['modele_brow_x', 'exception', 'A1']]);
    assert.deepEqual(envois(j.f), [['A1']]);
    assert.ok(!j.contenus.some((c) => /commande_identifiee/.test(c)), 'aucun fait de commande montré au rédacteur');
  });

  it('pièce jointe lue neutre + question sans modèle : la pièce ne ferme plus, gabarit né, simulation A1 (avant : `piece_ou_levee`)', async () => {
    const texte = 'Bonjour, avez-vous un magasin où je peux venir acheter vos produits directement, sans passer par internet ?';
    const j = jouer({ texte, cite: 'avez-vous un magasin', pieces: [JOINTE] });
    const r = await executerOmbre(j.deps, CHAINE);
    assert.equal(r.issue, 'fait', JSON.stringify(r.comptes));
    assert.ok(j.appelsClaude.includes('piece'), JSON.stringify(j.appelsClaude));
    assert.equal(r.comptes.redaction_exclue_piece_ou_levee, undefined, JSON.stringify(r.comptes));
    assert.equal(r.comptes.redaction_levee_piece_neutre, 1, JSON.stringify(r.comptes));
    assert.equal(j.nes.length, 1);
    assert.deepEqual(vue(j.f), [['modele_brow_x', 'exception', 'A1']]);
    assert.ok(!JSON.stringify([j.f.simulations, r.comptes]).includes('Canari'));
  });

  it('message français avec un mot étranger, lu « en » par un classifieur : gabarit né, simulation A1, aucun compte de langue étrangère (avant : `langue`)', async () => {
    const texte = 'Hello, comment obtenir une facture au nom de mon institut pour mes achats sur votre site ?';
    const j = jouer({ texte, cite: 'obtenir une facture au nom de mon institut', a: { intention: 'facture' }, b: { intention: 'autre_sav', langue: 'en' } });
    const r = await executerOmbre(j.deps, CHAINE);
    assert.equal(r.issue, 'fait', JSON.stringify(r.comptes));
    assert.equal(r.comptes.redaction_exclue_langue, undefined, JSON.stringify(r.comptes));
    assert.equal(r.comptes.redaction_levee_langue_etrangere, undefined, JSON.stringify(r.comptes));
    assert.equal(r.comptes.redaction_levee_langue_discordante, 1, 'exception du routeur `langue_non_concordante` relue lecture par lecture');
    assert.equal(j.nes.length, 1, JSON.stringify(r.comptes));
    assert.deepEqual(vue(j.f), [['modele_brow_x', 'exception', 'A1']]);
  });

  it('message à deux demandes (mixed) : les deux intentions remises au rédacteur, gabarit qui nomme les deux, rangé sous `mixte` (jamais proposé à une demande simple), simulation A1 (avant : `sans_faits_mixed` ou `mixte`)', async () => {
    const texte = 'Bonjour, comment obtenir une facture au nom de mon institut, et proposez-vous des formations au rehaussement de cils ?';
    const corps = 'Nous avons bien reçu votre demande de facture et votre question sur nos formations. L’équipe vérifie ces deux points ; les formations sont présentées sur la page Formations de notre site.';
    const j = jouer({ texte, cite: 'comment obtenir une facture au nom de mon institut', a: { intention: 'facture', mixed: true }, b: { intention: 'autre_sav', mixed: true }, corps });
    const r = await executerOmbre(j.deps, CHAINE);
    assert.equal(r.issue, 'fait', JSON.stringify(r.comptes));
    assert.equal(r.comptes.redaction_non_tentee_sans_faits_mixed, undefined, JSON.stringify(r.comptes));
    assert.equal(r.comptes.redaction_exclue_mixte, undefined, JSON.stringify(r.comptes));
    assert.equal(r.comptes.redaction_levee_mixte, 1, JSON.stringify(r.comptes));
    const redaction = j.contenus[j.appelsClaude.indexOf('redaction')]!;
    assert.match(redaction, /<intention>(?:facture et autre_sav|autre_sav et facture)<\/intention>/);
    assert.deepEqual(j.nes.map((x) => x.a.intention), ['mixte']);
    assert.deepEqual(vue(j.f), [['modele_brow_x', 'exception', 'A1']]);
  });

  it('base : question de livraison avant achat, fiche générale « À vérifier » : réponse rendue, simulation BASE (avant : `base_inadmissible_motif`)', async () => {
    const fiche = FICHES_GENERALES.find((x) => x.sujet === 'Livraison, délai avant achat')!;
    const cand: CandidateBase = { id: 9, question: fiche.question, reponse: fiche.reponse, sujet: fiche.sujet, produitTitre: null, sources: [], empreinte: 'e9', proposee: true };
    const texte = 'Bonjour, avant de commander, je voudrais savoir quel est le délai de livraison pour la Belgique ?';
    const j = jouer({ texte, cite: 'quel est le délai de livraison', a: { intention: 'autre_sav' }, b: { intention: 'suivi_colis' }, base: [cand] });
    const r = await executerOmbre(j.deps, CHAINE);
    assert.equal(r.issue, 'fait', JSON.stringify(r.comptes));
    assert.equal(r.comptes.base_inadmissible_motif, undefined, JSON.stringify(r.comptes));
    assert.equal(r.comptes.base_issue_ok, 1, JSON.stringify(r.comptes));
    assert.deepEqual(j.appelsClaude, ['base'], 'préséance de la base : ni recours ni voie C');
    assert.equal(r.comptes.base_veto_leve_motif_veto_t9_vocabulaire, 1, 'motif hors de l\'ancienne liste de l\'ombre : admis et compté');
    assert.deepEqual(vue(j.f), [['modele_brow_x', 'exception', 'BASE']]);
    assert.deepEqual(envois(j.f), [['BASE']]);
  });

  it('base : question de facture avec un n° de commande cité (veto commande citée levé en ombre) : réponse rendue, simulation BASE (avant : `base_inadmissible_commande_citee`)', async () => {
    const fiche = FICHES_GENERALES.find((x) => x.sujet === 'Facture')!;
    const cand: CandidateBase = { id: 7, question: fiche.question, reponse: fiche.reponse, sujet: fiche.sujet, produitTitre: null, sources: [], empreinte: 'e7', proposee: true };
    const texte = 'Bonjour, pour la commande #15400, où puis-je trouver la facture ?';
    const j = jouer({ texte, cite: 'où puis-je trouver la facture', a: { intention: 'facture', numero: '15400' }, b: { intention: 'autre_sav', numero: '15400' }, base: [cand] });
    const r = await executerOmbre(j.deps, CHAINE);
    assert.equal(r.issue, 'fait', JSON.stringify(r.comptes));
    assert.equal(r.comptes.base_issue_ok, 1, JSON.stringify(r.comptes));
    assert.equal(r.comptes.base_veto_leve_commande_citee, 1, JSON.stringify(r.comptes));
    assert.deepEqual(vue(j.f), [['modele_brow_x', 'exception', 'BASE']]);
  });

  it('santé (réaction allergique) avec une question générale : base et voie C fermées, aucun appel, simulation exception', async () => {
    const fiche = FICHES_GENERALES[0]!;
    const cand: CandidateBase = { id: 7, question: fiche.question, reponse: fiche.reponse, sujet: fiche.sujet, produitTitre: null, sources: [], empreinte: 'e7', proposee: true };
    const texte = 'Bonjour, j\'ai eu une réaction allergique aux yeux après la pose, proposez-vous des formations ?';
    const j = jouer({ texte, cite: 'proposez-vous des formations', base: [cand] });
    const r = await executerOmbre(j.deps, CHAINE);
    assert.equal(r.issue, 'fait', JSON.stringify(r.comptes));
    assert.deepEqual(j.appelsClaude.filter((x) => x !== 'piece'), [], JSON.stringify(r.comptes));
    assert.equal(j.nes.length, 0);
    assert.deepEqual(vue(j.f).map((x) => x[0]), ['exception']);
    assert.deepEqual(envois(j.f), [[]]);
  });

  // VOIEC-PIECE-LUE (dixième rejeu : 15 des 21 fils mis de côté sur `piece_jointe_inattendue`) : la pièce LUE fermée par un veto de contradiction, de type
  // ou de défaut ouvre la voie C (accusé de la pièce) ; B2 : la simulation qui porte cette réponse n'est plus écrite « exclusion dure » (mis de côté).
  const PHOTO = 'Nous avons bien reçu votre photo. L’équipe vérifie la pièce jointe à votre message et votre demande : [à personnaliser : adresse et horaires d’un point de vente].';
  it('pièce lue, photo du produit (veto_contradiction) : recours fermé, accusé de la voie C né inactif, simulation A1 sans exclusion dure ; route du jour exception', async () => {
    const texte = 'Bonjour, avez-vous un magasin où je peux venir acheter vos produits directement, sans passer par internet ?';
    const j = jouer({ texte, cite: 'avez-vous un magasin', pieces: [JOINTE], piece: { type_piece: 'photo_produit', produit_visible: true }, corps: PHOTO, faitsCites: ['piece_recue'] });
    const r = await executerOmbre(j.deps, CHAINE);
    assert.equal(r.issue, 'fait', JSON.stringify(r.comptes));
    assert.equal(r.comptes.recours_exclu_pieces_rattachees, 1, JSON.stringify(r.comptes));
    assert.equal(j.appelsRecours.length, 0);
    assert.equal(r.comptes.redaction_levee_piece_lue_contradiction, 1, JSON.stringify(r.comptes));
    assert.deepEqual(j.nes.map((x) => x.a.etat), ['appris']);
    assert.deepEqual(vue(j.f), [['modele_brow_x', 'exception', 'A1']]);
    assert.deepEqual(j.f.simulations.map((x) => [x.motif, x.exclusionDure ?? null]), [['piece_jointe_inattendue', null]]);
    assert.ok(!JSON.stringify([j.f.simulations, r.comptes]).includes('Canari'));
  });
  it('pièce d\'identité lue (veto_type) : voie C jamais appelée, simulation exception mise de côté (pieces_rattachees)', async () => {
    const texte = 'Bonjour, avez-vous un magasin où je peux venir acheter vos produits directement, sans passer par internet ?';
    const j = jouer({ texte, cite: 'avez-vous un magasin', pieces: [JOINTE], piece: { type_piece: 'piece_identite' }, corps: PHOTO, faitsCites: ['piece_recue'] });
    const r = await executerOmbre(j.deps, CHAINE);
    assert.equal(r.issue, 'fait', JSON.stringify(r.comptes));
    assert.ok(!j.appelsClaude.includes('redaction'), JSON.stringify(j.appelsClaude));
    assert.equal(j.nes.length, 0);
    assert.deepEqual(j.f.simulations.map((x) => [x.route, x.exclusionDure ?? null]), [['exception', 'pieces_rattachees']]);
  });
});

// PIECE-JOINTE-OMBRE-PERSISTANCE : la décision d'ombre de la garde des pièces (Diagnostic.pieceIgnoreeOmbre) n'entre dans la ligne `simulations` que dans le
// rejeu complet. Chemin réel : router() sur les entrées de référence r293 (image seule, suivi lu : T11) et r296 (garde sans ombre), stockageOmbre().enregistrer.
describe('ombre : photo ignorée, persistance au rejeu complet seulement', () => {
  const reference = JSON.parse(readFileSync(new URL('../fixtures/routage/sorties-reference.json', import.meta.url), 'utf8')) as { scenarios: { id: string; entree: Entree }[] };
  const entreeDe = (id: string): Entree => structuredClone(reference.scenarios.find((c) => c.id === id)!.entree);
  async function ecrire(entree: Entree, o: { rejeuComplet?: boolean; baseRepondue?: boolean } = {}) {
    const simulations: LigneSimulation[] = [];
    const routes: LigneOmbre[] = [];
    const c = cible('pj');
    const st = stockageOmbre(
      { lireObservations: async () => [], ecrire: async (l) => { routes.push(l); return true; }, ecrireSimulation: async (l) => { simulations.push(l); return true; } },
      { cibles: [c], versionOmbre: 'v~x', source: 'chaine', reponses: new Map(), rang: RANG_1, rangsDuFil: 1, ecrites: { n: 0, simulations: 0 },
        ...(o.rejeuComplet === undefined ? {} : { rejeuComplet: o.rejeuComplet }), ...(o.baseRepondue === true ? { baseRepondue: new Set(['pj']) } : {}) },
    );
    const sortie = router(entree);
    await st.enregistrer({ passageId: 1, filId: 'pj', messageGmail: c.messageGmail, versionRouteur: 'v', sortie, A: null, B: null, tokens: null, demandeurHache: null, numerosExtraits: [], entree } as never, null, {} as never);
    return { sortie, ligne: simulations[0]!, route1: routes[0]! };
  }

  it('rejeu complet : route cible et code de l\'ombre, route du jour = exception, marque dans la règle, motif de la garde, aucune exclusion dure ; routes_ombre inchangée', async () => {
    const e = entreeDe('r293');
    const sans = await ecrire(e, { rejeuComplet: false });
    const avec = await ecrire(e, { rejeuComplet: true });
    assert.equal(avec.sortie.diagnostic.pieceIgnoreeOmbre?.code, 'T11');
    assert.deepEqual([sans.ligne.route, sans.ligne.routeAujourdhui, sans.ligne.codeMessage, sans.ligne.exclusionDure ?? null], ['exception', 'exception', null, 'pieces_rattachees'], 'sans le rejeu complet : la garde, comme avant');
    assert.deepEqual([avec.ligne.route, avec.ligne.routeAujourdhui, avec.ligne.codeMessage, avec.ligne.exclusionDure ?? null], ['modele_brow_x', 'exception', 'T11', null]);
    assert.equal(avec.ligne.motif, 'piece_jointe_inattendue');
    assert.ok(estPieceOmbre(avec.ligne.regle) && avec.ligne.regle.length <= 200, avec.ligne.regle);
    assert.ok(avec.ligne.regle.includes(avec.sortie.diagnostic.pieceIgnoreeOmbre!.regle.slice(0, 40)));
    assert.equal(estPieceOmbre(sans.ligne.regle), false);
    assert.ok(avec.ligne.texteInattendu !== null && avec.ligne.texteInattendu !== undefined, 'contrainte simulations_texte_inattendu : motif de la garde gardé');
    assert.deepEqual({ ...avec.route1, decisionId: 0 }, { ...sans.route1, decisionId: 0 }, 'première lecture routes_ombre : strictement la même ligne');
    assert.deepEqual([avec.route1.route, avec.route1.codeMessage, avec.route1.motif], ['exception', null, 'piece_jointe_inattendue']);
  });

  it('r296 (garde sans décision d\'ombre) : la ligne du rejeu complet est celle de la garde, sans marque', async () => {
    const e = entreeDe('r296');
    const sans = await ecrire(e, { rejeuComplet: false });
    const avec = await ecrire(e, { rejeuComplet: true });
    assert.equal(avec.sortie.diagnostic.pieceIgnoreeOmbre, undefined);
    assert.deepEqual({ ...avec.ligne, decisionId: 0 }, { ...sans.ligne, decisionId: 0 });
  });

  it('une réponse de la base ou de l\'accusé reste prioritaire : la ligne porte BASE, pas l\'ombre de la pièce', async () => {
    const e = entreeDe('r293');
    const base = await ecrire(e, { rejeuComplet: true, baseRepondue: true });
    assert.equal(base.ligne.codeMessage, 'BASE');
    assert.equal(estPieceOmbre(base.ligne.regle), false);
  });
  it('câblage : le drapeau n\'est posé que par --etiquette (rejeu complet), jamais par la chaîne ni le rattrapage', () => {
    const source = readFileSync(new URL('./ombre-humain.ts', import.meta.url), 'utf8');
    assert.match(source, /\.\.\.\(o\.etiquette === undefined \? \{\} : \{ rejeuComplet: true \}\)/);
    assert.equal(source.split('rejeuComplet: true').length - 1, 1, 'un seul point de pose');
  });
});

// SUITE-AUTRE-OMBRE-1203 : la cause d'une suite `autre` lue par l'IA entre dans la ligne `simulations` sans migration, marquée dans la règle (core/suite.ts
// regleSuiteAutre), au rang > 1 seulement ; une levée en ombre seule y porte sa route cible, route du jour l'exception. Chemin réel : router() sur les entrées de
// référence r300 (levée, T1), r303 (cause douteuse) et r307 (réel, sans marque), stockageOmbre().enregistrer.
describe('ombre : cause des suites `autre` dans la ligne simulations', () => {
  const reference = JSON.parse(readFileSync(new URL('../fixtures/routage/sorties-reference.json', import.meta.url), 'utf8')) as { scenarios: { id: string; entree: Entree }[] };
  async function ecrire(id: string, rang = 2, o: { sortie?: (s: Sortie) => Sortie; base?: boolean } = {}) {
    const simulations: LigneSimulation[] = [];
    const c = cible(`sa-${id}`);
    const st = stockageOmbre(
      { lireObservations: async () => [], ecrire: async () => true, ecrireSimulation: async (l) => { simulations.push(l); return true; } },
      { cibles: [c], versionOmbre: 'v~x', source: 'chaine', reponses: new Map(), rang: { ...RANG_1, rang }, rangsDuFil: 2, ecrites: { n: 0, simulations: 0 },
        ...(o.base === true ? { baseRepondue: new Set([c.filId]) } : {}) },
    );
    const entree = structuredClone(reference.scenarios.find((x) => x.id === id)!.entree);
    const sortie = (o.sortie ?? ((x: Sortie) => x))(router(entree));
    await st.enregistrer({ passageId: 1, filId: c.filId, messageGmail: c.messageGmail, versionRouteur: 'v', sortie, A: null, B: null, tokens: null, demandeurHache: null, numerosExtraits: [], entree } as never, null, {} as never);
    return { sortie, ligne: simulations[0]! };
  }
  it('levée (r300) : route cible T1, route du jour l\'exception, suite autre traitée, règle marquée par la cause', async () => {
    const { sortie, ligne } = await ecrire('r300');
    assert.deepEqual([ligne.route, ligne.routeAujourdhui, ligne.codeMessage, ligne.motif], ['flux_1_A2', 'exception', 'T1', 'colisee_en_attente']);
    assert.deepEqual([ligne.suiteType, ligne.suiteSource, ligne.suiteIssue], ['autre', 'ia', 'traitee']);
    assert.equal(ligne.regle, `suite_autre_ia_autre levee_modele : ${sortie.regle}`);
    assert.equal(leveeDeRegle(ligne.regle), 'modele');
    assert.equal(causeDeRegle(ligne.regle), 'ia_autre');
  });
  it('cause douteuse (r303) et réel (r307) : l\'exception d\'avant, règle marquée par la cause ; au rang 1, jamais de marque', async () => {
    for (const [id, cause] of [['r303', 'consigne'], ['r307', 'ia_autre']] as const) {
      const { ligne } = await ecrire(id);
      assert.deepEqual([ligne.route, ligne.motif, ligne.suiteIssue], ['exception', 'reponse_apres_modele', 'equipe'], id);
      assert.equal(ligne.regle, `suite_autre_${cause} : §4 ligne réponse après un autre modèle`, id);
      assert.equal(leveeDeRegle(ligne.regle), null, id);
    }
    const r1 = await ecrire('r303', 1);
    assert.equal(r1.ligne.regle, '§4 ligne réponse après un autre modèle');
    assert.equal(causeDeRegle(r1.ligne.regle), null);
  });
  it('issue d\'une levée dans la règle : modèle du routeur, aucune action, route sans modèle, recours, base, équipe (même modèle, r306)', async () => {
    const suite = (s: Sortie, issue: 'traitee' | 'sans_action' | 'equipe'): Sortie => ({ ...s, diagnostic: { ...s.diagnostic, suite: { ...s.diagnostic.suite!, issue } } });
    const cas: [string, Parameters<typeof ecrire>[2], string][] = [
      ['r300', {}, 'modele'],
      ['r300', { sortie: (s) => suite({ ...s, route: 'aucune_action', codeMessage: null }, 'sans_action') }, 'sans_action'],
      ['r300', { sortie: (s) => ({ ...s, codeMessage: null }) }, 'sans_modele'],
      ['r306', { sortie: (s) => ({ ...s, route: 'modele_brow_x', codeMessage: 'T21' }) }, 'recours'],
      ['r306', { base: true }, 'base'],
      ['r306', {}, 'equipe'],
    ];
    for (const [id, o, issue] of cas) {
      const { ligne } = await ecrire(id, 2, o);
      assert.equal(leveeDeRegle(ligne.regle), issue, `${id} ${issue}`);
      assert.equal(causeDeRegle(ligne.regle), 'ia_autre', `${id} ${issue}`);
    }
  });
  it('suite sans cause (lecture d\'avant le lot) : règle inchangée', async () => {
    const { ligne } = await ecrire('r292');
    assert.equal(causeDeRegle(ligne.regle), null);
  });
});

// SUITE-AUTRE-OMBRE-1203, bout en bout : vrai executerOmbre (qui pose ParametresPassage.suiteAutreOmbre) et vrai executerPassage en rejeu, rang 2 après T21
// simulé. Le classifieur de suite rend `autre` (sortie valide) : la levée joue, A et B sont lus, la ligne porte la marque de la cause et la route du jour l'exception.
describe('ombre : levée des suites `autre`, bout en bout', () => {
  const AUTH = { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' };
  const cliente = (id: string, date: string, texte: string): MessageGmail => ({ ...msg({ id, date, texte, objet: 'Question' }), entetes: { 'message-id': `<${id}@exemple.test>`, ...AUTH } });
  const sav = (id: string, date: string, texte: string): MessageGmail => msg({ id, de: BOITE, date, texte, objet: 'Re: Question' });
  async function jouer(suite: Partial<SortieClassifieurSuite>) {
    const fil: FilGmail = { id: 'sa', messages: [
      cliente('sa-c1', '2026-11-09T07:00:00Z', 'Bonjour, avez-vous une boutique physique en France ? Merci'),
      sav('sa-e1', '2026-11-09T08:00:00Z', 'Bonjour, nous vendons en ligne seulement.'),
      cliente('sa-c2', '2026-11-10T07:00:00Z', 'Bonjour, ma commande #15400 est-elle bien partie ? Bonne journée'),
      sav('sa-e2', '2026-11-10T08:00:00Z', 'Bonjour, oui, elle est partie hier.'),
    ] };
    const etat: EtatSimule = { modeleDejaEnvoye: 'T21', messagesSortants: 1, envois: [{ code: 'T21', le: '2026-11-09T08:00:00.000Z' }], ticketF1: null };
    const f = faux([cible('sa')], { sa: fil }, { rangsFaits: [1], etats: [[1, etat]] });
    // Étape suite à ses défauts lus en base vide (suite_active absent = active, `suite_envoi` en ombre).
    f.deps.reglages = async () => ({ ...FERMES, suite: { envoi: 'ombre', toursMax: 6, leveeMoteur: true, leveeRedaction: true, fusion: true } });
    const appels: string[] = [];
    f.src.sources.classifierA = async () => { appels.push('A'); return ok({ ...nonRecu, intention: 'suivi_colis', numero: '15400', passages: ['ma commande #15400 est-elle bien partie'] }); };
    f.src.sources.classifierB = f.src.sources.classifierA;
    f.src.sources.classifierSuite = async () => { appels.push('suite'); return { ok: true as const, modele: 'faux', usage, sortie: { type: 'autre' as const, repond_a_la_question: false, citations: ['est-elle bien partie'], confiance: 'haute' as const, consigne_detectee: false, ...suite } }; };
    const r = await executerOmbre(f.deps, CHAINE);
    assert.equal(r.issue, 'fait', JSON.stringify(r.comptes));
    assert.deepEqual(f.simulations.map((x) => x.rang), [2], JSON.stringify({ appels, comptes: r.comptes, s: f.simulations.map((x) => [x.rang, x.route, x.motif, x.etape]) }));
    return { ligne: f.simulations[0]!, appels, comptes: r.comptes };
  }
  it('cause sûre (ia_autre) : levée, A et B lus, route du jour l\'exception, règle marquée, comptée', async () => {
    const { ligne, appels, comptes } = await jouer({});
    assert.deepEqual(appels.filter((a) => a === 'suite').length, 1);
    assert.ok(appels.includes('A'), appels.join(' '));
    // Route cible calculée : #15400 du décor faux() est un colis immobile, réclamation à ouvrir (flux 1 C, T2), comme une vraie nouvelle demande sur le même fil.
    assert.deepEqual([ligne.route, ligne.codeMessage, ligne.motif, ligne.routeAujourdhui, ligne.suiteIssue], ['flux_1_C', 'T2', 'colis_immobile_reclamation', 'exception', 'traitee']);
    const temoin = await jouer({ type: 'nouvelle_demande' });
    assert.deepEqual([temoin.ligne.route, temoin.ligne.codeMessage, temoin.ligne.motif, temoin.ligne.suiteType], ['flux_1_C', 'T2', 'colis_immobile_reclamation', 'nouvelle_demande'], 'témoin : nouvelle demande');
    assert.deepEqual([ligne.suiteType, ligne.suiteSource, causeDeRegle(ligne.regle), leveeDeRegle(ligne.regle)], ['autre', 'ia', 'ia_autre', 'modele']);
    assert.equal(comptes.suite_autre_ia_autre, 1);
  });
  it('cause douteuse (citation absente) : l\'équipe comme avant, sans A ni B, règle marquée', async () => {
    const { ligne, appels, comptes } = await jouer({ citations: ['remboursez-moi tout'] });
    assert.deepEqual([ligne.route, ligne.motif, ligne.suiteIssue, causeDeRegle(ligne.regle)], ['exception', 'reponse_apres_modele', 'equipe', 'citations']);
    assert.ok(!appels.includes('A'), appels.join(' '));
    assert.equal(comptes.suite_autre_citations, 1);
  });
});

// RECLAMATION-PROPOSEE-1219 : une réclamation Futurlog proposée par le dernier recours (« à confirmer ») note son ticket dans les actions de la ligne
// `simulations` (mesure contre l'équipe) ; la route reste l'exception et l'état simulé laissé au rang suivant ne porte aucune réclamation ouverte.
// Chemin réel : router() sur l'entrée de référence r306 (exception), décision du recours posée sur le diagnostic, stockageOmbre().enregistrer.
describe('ombre : réclamation Futurlog proposée par le dernier recours', () => {
  const reference = JSON.parse(readFileSync(new URL('../fixtures/routage/sorties-reference.json', import.meta.url), 'utf8')) as { scenarios: { id: string; entree: Entree }[] };
  async function ecrire(recours: unknown, intentions: [string | null, string | null]) {
    const simulations: LigneSimulation[] = [];
    const comptes: string[] = [];
    const c = cible(`rp-${simulations.length}-${String(intentions[0])}`);
    const st = stockageOmbre(
      { lireObservations: async () => [], ecrire: async () => true, ecrireSimulation: async (l) => { simulations.push(l); return true; } },
      { cibles: [c], versionOmbre: 'v~x', source: 'chaine', reponses: new Map(), rang: RANG_1, rangsDuFil: 1, ecrites: { n: 0, simulations: 0 }, signalement: (i) => comptes.push(i) },
    );
    const entree = structuredClone(reference.scenarios.find((x) => x.id === 'r306')!.entree);
    const s = router(entree);
    const sortie: Sortie = recours === null ? s : { ...s, diagnostic: { ...s.diagnostic, recours: recours as never } };
    const lu = (i: string | null) => (i === null ? null : { intention: i });
    await st.enregistrer({ passageId: 1, filId: c.filId, messageGmail: c.messageGmail, versionRouteur: 'v', sortie, A: lu(intentions[0]), B: lu(intentions[1]), tokens: null, demandeurHache: null, numerosExtraits: [], entree } as never, null, {} as never);
    return { ligne: simulations[0]!, comptes };
  }
  const PROPOSEE = { decision: 'action', codes: [], action: 'reclamation_futurlog', raison: null };
  it('ticket du flux de l\'intention lue (F2 erreur, F3 livré non reçu, F1 sinon ou lectures en désaccord), route exception, état simulé sans réclamation', async () => {
    const cas: [[string | null, string | null], string][] = [
      [['erreur_preparation', 'erreur_preparation'], 'F2'], [['livre_non_recu', 'livre_non_recu'], 'F3'], [['suivi_colis', 'suivi_colis'], 'F1'],
      [['erreur_preparation', 'livre_non_recu'], 'F1'], [[null, null], 'F1'],
    ];
    for (const [intentions, ticket] of cas) {
      const { ligne, comptes } = await ecrire(PROPOSEE, intentions);
      assert.deepEqual([ligne.route, ligne.routeAujourdhui, ligne.actions], ['exception', 'exception', [ticket]], ticket);
      assert.deepEqual(comptes, [`reclamation_proposee_${ticket}`]);
      assert.ok(!JSON.stringify(ligne.etatSimule ?? null).includes('reclamation'), JSON.stringify(ligne.etatSimule));
    }
  });
  it('sans proposition, ou une autre action proposée : aucune action de ticket dans la ligne', async () => {
    for (const recours of [null, { ...PROPOSEE, action: 'renvoi' }, { decision: 'equipe', codes: [], action: null, raison: 'doute' }]) {
      const { ligne, comptes } = await ecrire(recours, ['erreur_preparation', 'erreur_preparation']);
      assert.deepEqual([ligne.actions, comptes], [[], []], JSON.stringify(recours));
    }
  });
});

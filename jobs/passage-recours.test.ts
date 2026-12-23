// Moteur en dernier recours (lot 1, core/recours.ts) : point d'appel d'executerPassage, EN OMBRE. Chemin réel : préparation, routage final avec le
// constat, pièces, deciderMoteur, puis deciderRecours, puis decider. Doublures : Gmail, Shopify, Futurlog, classifieurs, client de Claude (aucun réseau).
// Preuves : un appel d'IA au plus par message (moteur OU recours) ; recours absent ou source absente = décision identique, aucun appel ; la route du
// jour reste `exception` ; un fil gelé par l'équipe est joué en rejeu (ombre) ; main ne passe jamais le recours.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import type { ResultatClassifieur } from '../core/classifieurs.ts';
import { budgetMoteurNeuf, choisirModele } from '../core/moteur.ts';
import { budgetRecoursNeuf, choisirRecours } from '../core/recours.ts';
import type { SortieClassifieur } from '../core/route/types.ts';
import { fusionnerObservation, resumerEnvoisDuFil, resumerTicketsF1 } from '../store/db.ts';
import type { DecisionEntree } from '../store/db.ts';
import type { PaireObservation } from './entree.ts';
import { executerPassage } from './passage.ts';
import type { ParametresPassage, Sources, Stockage } from './passage.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const BOITE = 'sav@browx.example';
const MAINTENANT = new Date('2026-11-10T10:00:00Z');
const BOUTIQUE = 'Bonjour, avez-vous un magasin où je peux venir acheter vos produits directement, sans passer par internet ?\n\nCamille';
const CITE = 'avez-vous un magasin';
const usage = { inputTokens: 100, outputTokens: 20, cacheCreationTokens: 0, cacheReadTokens: 0 };

const msg = (id: string, texte: string): MessageGmail => ({
  id, labelIds: [], date: Date.parse('2026-11-10T07:00:00Z'), entetes: { 'authentication-results': 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test' },
  de: { nom: 'Cliente Test', adresse: 'cliente@exemple.test' }, repondreA: null, a: [], objet: 'Question', texte, piecesJointes: false,
});
const classe: SortieClassifieur = {
  intention: 'autre_sav', sousType: null, numero: null, langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false,
  signaux: [], articlesCites: [], passages: [CITE], raisonSociale: null,
};
const client = (texte: () => string, appels: { n: number }) => ({ messages: { async create() {
  appels.n += 1;
  return { stop_reason: 'end_turn', content: [{ type: 'text', text: texte() }], usage: { input_tokens: 1, output_tokens: 1 } };
} } });

interface Options {
  moteur?: ParametresPassage['moteur']; recours?: ParametresPassage['recours']; source?: boolean; etat?: 'HUMAIN'; rejeu?: number; base?: boolean; redaction?: boolean; reponseRecours?: object;
  // Pièce non demandée jointe au message : codes rendus par la doublure du lecteur (ou une erreur), lecture ouverte ou coupée.
  piece?: { codes: object | Error; lecture?: boolean; texte?: string };
}

const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x11, 0x22, 0x33]);
export const CODES_CAPTURE = {
  type_piece: 'capture_ecran', produit_visible: false, instruction_detectee: false, defaut_visible: 'non', etiquette_lisible: 'sans_objet',
  code_barres_concorde: 'sans_objet', attestation_formulaire: 'sans_objet', attestation_remplie: 'sans_objet', attestation_signee: 'sans_objet', nom_concordant: 'sans_objet', attestation_datee: 'sans_objet', numero_concordant: 'sans_objet', identite_visible: false,
};
export const CODES_PHOTO_PRODUIT = { ...CODES_CAPTURE, type_piece: 'photo_produit', produit_visible: true, defaut_visible: 'oui' };

async function lancer(o: Options = {}) {
  const premier: MessageGmail = o.piece === undefined ? msg('f1', BOUTIQUE) : {
    ...msg('f1', o.piece.texte ?? BOUTIQUE), piecesJointes: true,
    pieces: [{ cle: '1', nom: 'capture.jpg', type: 'image/jpeg', taille: JPEG.length, attachmentId: 'att_f', enLigne: false, emailJoint: false }],
  } as MessageGmail;
  const fils: Record<string, FilGmail> = { f: { id: 'f', messages: [premier] } };
  const lecturesPieces = { n: 0, modeles: [] as string[] };
  const enregistres: DecisionEntree[] = [];
  const classif: ResultatClassifieur = { ok: true, modele: 'faux', sortie: classe, usage };
  const appelsMoteur = { n: 0 };
  const appelsRecours = { n: 0 };
  const ecrits: unknown[] = [];
  const sources: Sources = {
    listerFils: async () => Object.keys(fils).map((id) => ({ id, historyId: null })),
    lireFil: async (id) => fils[id]!,
    lireExpeditions: async () => [],
    commandeParNom: async () => null,
    commandesDuClient: async () => [],
    classifierA: async () => classif,
    classifierB: async () => classif,
  };
  if (o.piece !== undefined) {
    const codes = o.piece.codes;
    sources.lirePiece = async () => JPEG;
    sources.clientPieces = { messages: {
      async create(params: { model: string }) {
        lecturesPieces.n += 1;
        lecturesPieces.modeles.push(params.model);
        if (codes instanceof Error) throw codes;
        return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(codes) }], usage: { input_tokens: 1500, output_tokens: 80 } };
      },
      async countTokens() { return { input_tokens: 10 }; },
    } };
  }
  // Le moteur rend la main (passer_equipe) ; le recours choisit T21 en citant le message.
  sources.choisirModele = (message, liste) => choisirModele(client(() => JSON.stringify({ modele: 'passer_equipe', citations: [CITE], confiance: 'haute' }), appelsMoteur), message, liste, { maxAttempts: 1, sleep: async () => {} });
  if (o.source !== false) {
    sources.choisirRecours = choisirRecours(client(() => JSON.stringify(o.reponseRecours ?? { decision: 'modele', codes: ['T21'], action: 'aucune', raison_equipe: 'aucune', citations: [CITE], confiance: 'haute' }), appelsRecours), { maxAttempts: 1, sleep: async () => {} });
  }
  const stockage: Stockage = {
    etatDuFil: async () => (o.etat === undefined ? null : { etat: o.etat, ancre: null, compteurs: {}, majLe: MAINTENANT } as never),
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
  const recours = o.recours === undefined ? undefined : { ...o.recours, ecrireAppel: async (r: unknown) => { ecrits.push(r); } };
  // Préséance base, recours, voie C : chaque crochet note son passage (ordre et étape de la sortie reçue).
  const ordre: string[] = [];
  const recoursSource = sources.choisirRecours;
  const listes: string[][] = [];
  if (recoursSource !== undefined) sources.choisirRecours = async (...a) => { ordre.push('recours'); listes.push(a[0].liste.map((x) => x.fiche.code)); return recoursSource(...a); };
  const crochets = {
    ...(o.base === undefined ? {} : { connaissance: async (c: { sortie: { diagnostic: { etape?: string } } }) => { ordre.push(`base:${c.sortie.diagnostic.etape}`); return o.base; } }),
    ...(o.redaction === undefined ? {} : { redaction: async (c: { sortie: { diagnostic: { etape?: string } }; apres: { diagnostic: { etape?: string } } }) => { ordre.push(`redaction:${c.sortie.diagnostic.etape}>${c.apres.diagnostic.etape}`); } }),
  };
  const bilan = await executerPassage(sources, stockage, {
    boite: BOITE, maintenant: MAINTENANT, curseur: '2026-11-09T15:00:00.000Z', passageId: 7, passage: '11h', versionRouteur: 'routeur-test', journal: () => {},
    ...(o.moteur ? { moteur: o.moteur } : {}), ...(recours ? { recours } : {}), ...(o.rejeu === undefined ? {} : { rejeu: o.rejeu }), ...crochets,
    ...(o.piece === undefined ? {} : { lecturePieces: { active: o.piece.lecture ?? true } }),
  });
  return { bilan, d: enregistres[0]!, n: enregistres.length, appelsMoteur: appelsMoteur.n, appelsRecours: appelsRecours.n, ecrits, ordre, lecturesPieces: lecturesPieces.n, modelesPieces: lecturesPieces.modeles, listes };
}

const recoursOmbre = (): NonNullable<ParametresPassage['recours']> => ({ valides: new Set<string>(), ombre: true, budget: budgetRecoursNeuf() });
const vue = (d: DecisionEntree) => JSON.stringify(d.sortie);

describe('passage : moteur en dernier recours (ombre)', () => {
  it('sans moteur : une exception avec constat reçoit un appel de recours, modèle choisi, route du jour exception', async () => {
    const r = await lancer({ recours: recoursOmbre() });
    assert.equal(r.n, 1);
    assert.deepEqual([r.appelsMoteur, r.appelsRecours, r.ecrits.length], [0, 1, 1]);
    const s = r.d.sortie;
    assert.deepEqual([s.route, s.routeAujourdhui, s.codeMessage, s.diagnostic.etape, s.diagnostic.recours?.decision], ['modele_brow_x', 'exception', 'T21', 'recours_modele', 'modele']);
    assert.equal(r.bilan.comptes.appels_recours, 1);
  });

  it('un appel au plus par message : le moteur a appelé l\'IA (moteur_passe), le recours ne rappelle pas', async () => {
    const r = await lancer({ moteur: { valides: new Set<string>(), ombre: true, budget: budgetMoteurNeuf() }, recours: recoursOmbre() });
    assert.deepEqual([r.appelsMoteur, r.appelsRecours], [1, 0]);
    assert.equal(r.d.sortie.diagnostic.etape, 'moteur_passe');
    assert.equal(r.bilan.comptes.appels_recours, undefined);
  });

  it('moteur sans admissible (aucun appel du moteur) : le recours, qui retire les conditions de prudence, appelle une fois', async () => {
    const r = await lancer({ moteur: { valides: new Set<string>(), ombre: false, budget: budgetMoteurNeuf() }, recours: recoursOmbre() });
    assert.deepEqual([r.appelsMoteur, r.appelsRecours], [0, 1]);
    assert.equal(r.bilan.comptes.moteur_aucun_admissible, 1);
    assert.equal(r.d.sortie.diagnostic.etape, 'recours_modele');
    assert.equal(r.d.sortie.routeAujourdhui, 'exception');
  });

  it('coupé : recours absent, ou source absente, = décision identique à la référence, aucun appel, aucun constat', async () => {
    const ref = await lancer({ source: false });
    const sansRecours = await lancer();
    const sansSource = await lancer({ recours: recoursOmbre(), source: false });
    for (const r of [ref, sansRecours, sansSource]) {
      assert.equal(r.appelsRecours, 0);
      assert.equal(r.d.sortie.diagnostic.constatRecours, undefined);
      assert.equal(vue(r.d), vue(ref.d));
    }
    assert.equal(ref.d.sortie.route, 'exception');
  });

  it('fil gelé par l\'équipe : passage ordinaire = gel, aucun appel ; rejeu (ombre) = message joué comme si personne n\'avait répondu', async () => {
    const reelOuvert = { ...recoursOmbre(), ombre: false, valides: new Set(['T15', 'T20', 'T21', 'T22']) };
    assert.equal((await lancer({ recours: reelOuvert })).appelsRecours, 1, 'témoin : le même fil sans gel appelle le recours');
    const reel = await lancer({ recours: reelOuvert, etat: 'HUMAIN' });
    assert.equal(reel.appelsRecours, 0);
    const rejeu = await lancer({ recours: recoursOmbre(), etat: 'HUMAIN', rejeu: 30 });
    assert.equal(rejeu.appelsRecours, 1);
    assert.equal(rejeu.d.sortie.diagnostic.etape, 'recours_modele');
    assert.equal(rejeu.bilan.comptes.recours_exclu_fil_humain, undefined);
  });

  it('main ne passe jamais le recours ; seul jobs/ombre-humain.ts peut le poser', () => {
    const source = readFileSync(new URL('./passage.ts', import.meta.url), 'utf8');
    const corpsMain = source.slice(source.indexOf('async function main('));
    assert.ok(corpsMain.includes('executerPassage('), 'main appelle executerPassage');
    assert.equal(/\brecours\s*:/.test(corpsMain), false);
    assert.equal(/budgetRecoursNeuf/.test(source), false, 'passage.ts ne fabrique aucun budget de recours');
  });
});

// RECOURS-PRESEANCE-VOIE-C (Simon, 2026-11-23) : quand le moteur n'a rien d'admissible, base de connaissance, puis recours, puis voie C.
describe('passage : préséance base, recours, voie C (ombre)', () => {
  const moteurSansAdmissible = (): NonNullable<ParametresPassage['moteur']> => ({ valides: new Set<string>(), ombre: false, budget: budgetMoteurNeuf() });
  it('la base propose une réponse : ni recours (aucun appel) ni voie C (non tentée, comptée) ; la décision reste celle du moteur', async () => {
    const r = await lancer({ moteur: moteurSansAdmissible(), recours: recoursOmbre(), base: true, redaction: true });
    assert.deepEqual(r.ordre, ['base:moteur_aucun_admissible']);
    assert.deepEqual([r.appelsRecours, r.d.sortie.diagnostic.etape, r.bilan.comptes.preseance_base, r.bilan.comptes.redaction_non_tentee_base], [0, 'moteur_aucun_admissible', 1, 1]);
  });
  // 2026-11-24 : la voie C reçoit les deux sorties ; c'est core/redaction.ts preparerRedaction qui juge la décision du recours (comportement prouvé par
  // jobs/ombre-humain.test.ts, « voie C après le recours », de bout en bout).
  it('la base ne propose rien : le recours est appelé APRÈS elle ; il décide (modèle) : la voie C reçoit la sortie d\'avant et celle du recours', async () => {
    const r = await lancer({ moteur: moteurSansAdmissible(), recours: recoursOmbre(), base: false, redaction: true });
    assert.deepEqual(r.ordre, ['base:moteur_aucun_admissible', 'recours', 'redaction:moteur_aucun_admissible>recours_modele']);
    assert.deepEqual([r.appelsRecours, r.d.sortie.diagnostic.etape, r.bilan.comptes.preseance_recours], [1, 'recours_modele', 1]);
  });
  it('le recours décide l\'équipe (hors catalogue) : la voie C reçoit la remise à l\'équipe', async () => {
    const r = await lancer({ moteur: moteurSansAdmissible(), recours: recoursOmbre(), base: false, redaction: true,
      reponseRecours: { decision: 'equipe', codes: [], action: 'aucune', raison_equipe: 'hors_catalogue', citations: [CITE], confiance: 'haute' } });
    assert.equal(r.d.sortie.diagnostic.etape, 'recours_equipe');
    assert.deepEqual(r.ordre, ['base:moteur_aucun_admissible', 'recours', 'redaction:moteur_aucun_admissible>recours_equipe']);
  });
  it('le recours refuse (code hors liste) : la voie C est tentée en dernier, sur la sortie d\'AVANT le recours (étape du moteur)', async () => {
    const r = await lancer({ moteur: moteurSansAdmissible(), recours: recoursOmbre(), base: false, redaction: true,
      reponseRecours: { decision: 'modele', codes: ['T99'], action: 'aucune', raison_equipe: 'aucune', citations: [CITE], confiance: 'haute' } });
    assert.equal(r.d.sortie.diagnostic.etape, 'recours_refus');
    assert.deepEqual(r.ordre, ['base:moteur_aucun_admissible', 'recours', 'redaction:moteur_aucun_admissible>recours_refus']);
  });
  it('recours absent : base puis voie C, comme avant', async () => {
    const r = await lancer({ moteur: moteurSansAdmissible(), base: false, redaction: true, source: false });
    assert.deepEqual(r.ordre, ['base:moteur_aucun_admissible', 'redaction:moteur_aucun_admissible>moteur_aucun_admissible']);
  });
});

// PIECES-SANS-OBJET (2026-11-23) : une pièce non demandée lue « sans objet » ne ferme plus le recours ; une pièce qui porte la demande, non lue ou
// lue en échec, le garde fermé. Texte en exception à faits (question boutique, intention sans flux) : seul le recours peut y répondre. Chemin réel de
// l'ombre : préparation (lecture de la pièce), classe, routage final avec le constat, deciderRecours, decider.
describe('passage : pièce non demandée et recours (ombre)', () => {
  it('capture lue sans objet : lue une fois par Haiku, le fil entre en classe, le recours répond (T21), route du jour exception, pièce signalée', async () => {
    const r = await lancer({ recours: recoursOmbre(), piece: { codes: CODES_CAPTURE } });
    assert.equal(r.n, 1);
    assert.deepEqual([r.lecturesPieces, r.appelsRecours], [1, 1]);
    assert.deepEqual(r.modelesPieces, ['claude-haiku-5-5']);
    const s = r.d.sortie;
    assert.deepEqual([s.diagnostic.etape, s.codeMessage, s.routeAujourdhui, s.diagnostic.sousRaisonPieces], ['recours_modele', 'T21', 'exception', 'inattendues_neutres']);
    assert.ok(r.listes[0]!.includes('T21'));
    for (const c of r.listes[0]!) assert.ok(['T1', 'T2', 'T3', 'T6', 'T7', 'T10', 'T11', 'T12', 'T15', 'T19', 'T20', 'T21', 'T22'].includes(c), c);
    assert.deepEqual([r.bilan.comptes.pieces_appels, r.bilan.comptes.recours_exclusion_dure], [1, undefined]);
  });

  it('même message avec la photo d\'un produit abîmé : lue, aucun appel de recours, reste à l\'équipe (veto compté)', async () => {
    const r = await lancer({ recours: recoursOmbre(), piece: { codes: CODES_PHOTO_PRODUIT } });
    assert.deepEqual([r.lecturesPieces, r.appelsRecours], [1, 0]);
    const s = r.d.sortie;
    assert.deepEqual([s.route, s.motif, s.diagnostic.sousRaisonPieces], ['exception', 'piece_jointe_inattendue', 'veto_defaut']);
    assert.equal(r.bilan.comptes.appels_recours, undefined);
  });

  it('lecture en échec (requête refusée) ou lecture coupée : fermé, aucun appel de recours', async () => {
    const refus = Object.assign(new Error('requête refusée'), { status: 400 });
    for (const piece of [{ codes: refus }, { codes: CODES_CAPTURE, lecture: false }]) {
      const r = await lancer({ recours: recoursOmbre(), piece });
      assert.equal(r.appelsRecours, 0);
      assert.deepEqual([r.d.sortie.route, r.d.sortie.motif], ['exception', 'piece_jointe_inattendue']);
    }
  });

  it('sans recours (chemin de main) : la pièce n\'est pas lue, la décision d\'avant', async () => {
    const r = await lancer({ piece: { codes: CODES_CAPTURE } });
    assert.deepEqual([r.lecturesPieces, r.appelsRecours, r.d.sortie.motif, r.d.sortie.diagnostic.etape], [0, 0, 'piece_jointe_inattendue', 'piece_jointe']);
    assert.equal(r.d.sortie.diagnostic.constatRecours, undefined);
  });
});

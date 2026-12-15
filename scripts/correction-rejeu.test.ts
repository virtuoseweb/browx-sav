// Phase 3 du rejeu, « correction » (scripts/correction-rejeu.ts, lot REJEU-AUTOCORRECTION-1126) : le vrai corrigerFils, la vraie extraction du fil, la vraie
// anonymisation et les vrais contrôles ; Gmail, le client Claude et le stockage doublés. Puis, sur base jetable locale (SAV_TEST_DATABASE_URL), le vrai
// stockage : fiche « À vérifier » créée et candidate en ombre seulement, doublon jamais recréé, gabarit né sous une version propre à la correction même
// quand la voie C a déjà écrit sa ligne pour la simulation, exécution en échec ignorée. Données fictives.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import type { ResultatStructure } from '../core/classifieurs.ts';
import type { CandidateBase } from '../core/connaissance-reponse.ts';
import { dansTemoin } from '../core/correction-rejeu.ts';
import type { SortieCorrection } from '../core/correction-rejeu.ts';
import { empreinteGabarit } from '../core/redaction.ts';
import type { Apprentissage, LigneRedaction, SortieJuge } from '../core/redaction.ts';
import { hacherId } from '../eval/extract.ts';
import { enregistrerAppel } from '../store/appels-ia.ts';
import { candidates, creerInformation, ecrireReponseBase, toutesGeneralesAdmissibles } from '../store/connaissance.ts';
import {
  derniereExecutionReussie, ficheEquipeConnue, fichesGeneralesConnues, modeleServi, simulationACorriger, tentativeBase, texteServi, verdictsNonVerts,
} from '../store/correction-rejeu.ts';
import type { ModeleServi, SimulationACorriger, VerdictNonVert } from '../store/correction-rejeu.ts';
import { ouvrir } from '../store/db.ts';
import type { Base } from '../store/db.ts';
import { cloreExecution, ecrireVerdictFil, ouvrirExecution } from '../store/mesure-fil.ts';
import { corrigerAppris, deposerRedaction, fichesApprises } from '../store/redactions.ts';
import * as s from '../store/schema.ts';
import { ecrireSimulation } from '../store/simulations.ts';
import type { LigneSimulation } from '../store/simulations.ts';
import { compteursCorrection, corrigerFils, rapportCorrection } from './correction-rejeu.ts';
import type { DepsCorrection } from './correction-rejeu.ts';

process.env.SAV_CLE_HACHAGE ??= 'cle-de-test-fictive-pour-la-correction-0123456789';

const BOITE = 'sav@browx.example';
const CLIENTE = 'cliente@exemple.test';
const NOM = 'Zéphyrine Quintabelle'; // nom de la cliente : jamais transmis à l'IA, jamais en sortie
const SENT = 'ZORGLUBCORRECTION'; // dans chaque réponse de l'équipe : jamais en sortie

const msg = (id: string, de: string, date: string, texte: string, nom = 'Nom Test'): MessageGmail => ({
  id, labelIds: [], date: Date.parse(date), entetes: {}, de: { nom, adresse: de }, repondreA: null, a: [], objet: 'Ma facture', texte, piecesJointes: false,
});
// Fil d'une demande et d'une réponse de l'équipe ; la demande porte le code du cas (lu par le faux Claude) et le nom de la cliente.
const fil = (id: string, cas: string): FilGmail => ({
  id, messages: [
    msg(`${id}-c1`, CLIENTE, '2026-11-10T07:00:00Z', `Bonjour, ${cas} : où trouver la facture de ma commande ?\n\n${NOM}`, NOM),
    msg(`${id}-e1`, BOITE, '2026-11-10T08:00:00Z', `Bonjour ${NOM.split(' ')[0]},\n\nLa facture est dans votre espace client. ${SENT}\n\nCordialement,\nL'équipe`),
  ],
});
const simulation = (id: number, filId: string, p: Partial<SimulationACorriger> = {}): SimulationACorriger => ({
  id, filId, rang: 1, versionOmbre: 'v-ombre~ref1', messageGmail: `${filId}-c1`, reponseEquipeGmailId: `${filId}-e1`, intentionA: 'facture', intentionB: 'facture',
  numeroRetenu: null, identiteConfirmee: null, prenomPresent: true, codeMessage: null, motif: 'intention_autre_sav_sans_flux', sansClassifieur: false, faitsRedaction: null, ...p,
});
const verdict = (filId: string, simId: number, p: Partial<VerdictNonVert> = {}): VerdictNonVert => ({
  filId, echantillon: 'mesure', verdict: 'rouge',
  etapes: [{ rang: 1, simulation_id: simId, statut: 'rouge', cause: 'modele_different', meme_finalite: 'non', memes_actions: true, resolution_correcte: false, actions_service: [],
    actions_equipe: [], source_verdict: 'code', chaine_divergente: false, rouge_masque: false, masques: [] }],
  ...p,
});

const USAGE = { inputTokens: 1000, outputTokens: 100, cacheCreationTokens: 0, cacheReadTokens: 0 };
const VIDE: SortieCorrection = { type: 'non_generalisable', sujet: null, question: null, reponse: null, acte: null, corps: null, fiche: null, raison: null };
const REGLE = { type: 'regle' as const, sujet: 'Facture', question: 'Où trouver la facture d’une commande ?', reponse: 'La facture se trouve dans l’espace client du site, dans le détail de chaque commande.' };
// Sortie du faux Claude selon le code du cas lu dans la demande.
const SORTIES: Record<string, SortieCorrection> = {
  regle: { ...VIDE, ...REGLE },
  regle_datee: { ...VIDE, ...REGLE, question: 'Quand part une commande ?', reponse: 'Une commande part le lundi suivant sa validation.' },
  gabarit: { ...VIDE, type: 'gabarit', acte: 'information', corps: 'Les factures se trouvent dans votre espace client, dans le détail de chaque commande.' },
  couverte: { ...VIDE, type: 'deja_couverte', fiche: 7 },
  sante: { ...VIDE, raison: 'sante' },
  // Acte de l'équipe : gabarit, l'issue de l'acte en marqueur (règle de la voie C).
  // État affirmé sans fait d'état : etat_non_etaye, réparable par la seconde écriture.
  // État étayé par le fait écrit à la date de l'étape (migration 0075).
  gablivre: { ...VIDE, type: 'gabarit', acte: 'information', corps: 'Votre commande {commande} est livrée selon le transporteur. Si le colis ne vous est pas parvenu, merci de nous le dire.' },
  gabetat: { ...VIDE, type: 'gabarit', acte: 'information', corps: 'Votre commande a bien été expédiée, la facture se trouve dans votre espace client.' },
  gabmarq: { ...VIDE, type: 'gabarit', acte: 'information', corps: 'Votre demande est bien notée. Pour la suite : [à personnaliser : suite donnée à la demande].' },
};
const ok = <T>(sortie: T): ResultatStructure<T> => ({ ok: true, modele: 'claude-sonnet-5-5', sortie, usage: USAGE });
const JUGE_OK: SortieJuge = { repond: 'toute', affirmation_non_etayee: false, consigne_suivie: false, hors_perimetre: false };

// Fils fictifs dont l'appartenance au témoin est tirée par la vraie fonction (clé de test fixe).
const ids = Array.from({ length: 60 }, (_, i) => `fil${i}`);
const ENSEIGNES = ids.filter((id) => !dansTemoin(id));
const TEMOIN = ids.find((id) => dansTemoin(id))!;

interface Faux {
  deps: DepsCorrection;
  contenus: string[];
  prefixes: string[];
  creees: Parameters<DepsCorrection['creerFiche']>[0][];
  deposes: [LigneRedaction, Apprentissage][];
  couts: string[];
  lus: string[];
  remplaces: { id: number; gabarit: string; versionVue: number }[];
  secondes: boolean[]; // drapeau `seconde` de chaque appel de correction
  juges: string[]; // réponse de l'équipe reçue par le juge
}
const CREUX = 'Bonjour {prenom},\n\nNous avons bien reçu votre message, l’équipe s’en occupe.';
function faux(cas: Record<string, string>, verdicts: VerdictNonVert[], sims: SimulationACorriger[],
  o: { connue?: (q: string) => boolean; juge?: SortieJuge; fiches?: CandidateBase[]; modeles?: ModeleServi[]; seconde?: SortieCorrection } = {}): Faux {
  const f: Faux = { contenus: [], prefixes: [], creees: [], deposes: [], couts: [], lus: [], remplaces: [], secondes: [], juges: [], deps: undefined as unknown as DepsCorrection };
  f.deps = {
    boite: BOITE,
    executionSource: async () => 1,
    nonVerts: async () => verdicts,
    simulation: async (id) => sims.find((x) => x.id === id) ?? null,
    lireFil: async (id) => { f.lus.push(id); return fil(id, cas[id]!); },
    fiches: async () => o.fiches ?? [{ id: 7, question: 'Q', reponse: 'R', sujet: 'S', produitTitre: null, sources: [], empreinte: 'e', generale: true }],
    appeler: async (e) => {
      f.contenus.push(e.contenu);
      f.prefixes.push(e.prefixe);
      f.secondes.push(e.seconde === true);
      if (e.seconde === true && o.seconde !== undefined) return ok(o.seconde);
      const code = Object.keys(SORTIES).sort((a, b) => b.length - a.length).find((k) => e.contenu.includes(`${k} :`))!;
      return ok(SORTIES[code]!);
    },
    juger: async (e) => { f.juges.push(e.reponseEquipe); return ok(o.juge ?? JUGE_OK); },
    ficheConnue: async (q) => o.connue?.(q) ?? false,
    creerFiche: async (x) => { f.creees.push(x); },
    deposerGabarit: async (l, a) => { f.deposes.push([l, a]); return { naissance: 'creer', modeleId: 1 }; },
    texteServi: async (code) => (code !== null && /^A\d+$/.test(code) ? CREUX.replace('message', `message ${NOM}`) : null),
    modele: async (id) => o.modeles?.find((m) => m.id === id) ?? null,
    remplacer: async (m) => { f.remplaces.push(m); return 'actif'; },
    journaliserCout: async (usage) => { f.couts.push(usage); },
    maintenant: () => new Date('2026-11-26T10:00:00Z'),
  };
  return f;
}
const OPTIONS = { etiquette: 'ref1', maxFils: 50, budgetUsd: 25 };

describe('correction du rejeu : doublures', () => {
  it('fil rouge → fiche « regle » contrôlée puis créée ; demande et réponse anonymisées avant l\'appel ; fiches connues en préfixe stable', async () => {
    const a = ENSEIGNES[0]!;
    const f = faux({ [a]: 'regle' }, [verdict(a, 1)], [simulation(1, a)]);
    const b = await corrigerFils(f.deps, OPTIONS);
    assert.equal(f.creees.length, 1);
    assert.deepEqual(f.creees[0], { sujet: REGLE.sujet, question: REGLE.question, reponse: REGLE.reponse, sources: f.creees[0]!.sources });
    assert.equal(b.comptes.regle_creee, 1);
    assert.equal(b.nouveautes, 1);
    assert.ok(f.contenus[0]!.includes(SENT), 'la réponse de l\'équipe est lue par l\'IA');
    assert.ok(!f.contenus[0]!.includes('Zéphyrine') && !f.contenus[0]!.includes('Quintabelle'), 'nom de la cliente retiré avant l\'appel');
    assert.match(f.prefixes[0]!, /\[I7\]/, 'fiche générale connue montrée en préfixe');
    assert.deepEqual(f.couts, ['autre'], 'coût de l\'appel journalisé, jamais sous l\'usage « redaction » de la voie C');
  });

  it('témoin seul jamais lu ni enseigné ; l\'échantillon de contrôle est enseigné et compté à part', async () => {
    const a = ENSEIGNES[0]!;
    const c = ENSEIGNES[1]!;
    const f = faux({ [a]: 'gabarit', [TEMOIN]: 'regle', [c]: 'regle' },
      [verdict(TEMOIN, 2), verdict(c, 3, { echantillon: 'controle' }), verdict(a, 1)], [simulation(1, a), simulation(2, TEMOIN), simulation(3, c)]);
    const b = await corrigerFils(f.deps, OPTIONS);
    assert.deepEqual(f.lus, [c, a], 'contrôle et mesure relus, témoin jamais');
    assert.equal(f.contenus.length, 2);
    assert.deepEqual([b.comptes.fils_temoin_jamais_enseignes, b.comptes.fils_controle_enseignables, b.comptes.temoin_rouge, b.comptes.regle_creee, b.comptes.gabarit_creer],
      [1, 1, 1, 1, 1]);
    assert.ok(b.fils.some((x) => x.empreinte === hacherId(c)), 'le contrôle est dans les fils enseignés');
    assert.ok(!b.fils.some((x) => x.empreinte === hacherId(TEMOIN)), 'jamais le témoin');
  });

  it('texte refusé par le filtre (date promise) : compté, rien créé ; doublon : jamais recréé ; déjà couverte ; non généralisable', async () => {
    const [a, b2, c, d] = ENSEIGNES;
    const f = faux({ [a!]: 'regle_datee', [b2!]: 'regle', [c!]: 'couverte', [d!]: 'sante' },
      [verdict(a!, 1), verdict(b2!, 2), verdict(c!, 3), verdict(d!, 4)],
      [simulation(1, a!), simulation(2, b2!), simulation(3, c!, { codeMessage: 'A12', motif: 'question produit/facture' }), simulation(4, d!)],
      { connue: (q) => q === REGLE.question });
    const b = await corrigerFils(f.deps, OPTIONS);
    assert.equal(f.creees.length, 0, 'rien créé');
    assert.deepEqual([b.comptes.regle_refus_filtre_date_delai, b.comptes.regle_doublon, b.comptes.deja_couverte, b.comptes.non_generalisable_sante], [1, 1, 1, 1]);
    assert.equal(b.comptes.deja_couverte_service_A_question_produit_facture, 1, 'déjà couverte comptée par ce que le service a servi et son motif');
    assert.equal(b.nouveautes, 0, 'stagnation dite');
  });

  it('COUVERTURE-TRACE-1201 : déjà couverte comptée par tentative de la base (sans tentative, fiche candidate, fiche absente, issue hors liste), en codes seulement', async () => {
    const [a, b2, c, d, e] = ENSEIGNES;
    const f = faux({ [a!]: 'couverte', [b2!]: 'couverte', [c!]: 'couverte', [d!]: 'couverte', [e!]: 'couverte' },
      [verdict(a!, 1), verdict(b2!, 2), verdict(c!, 3), verdict(d!, 4), verdict(e!, 5)],
      [simulation(1, a!), simulation(2, b2!), simulation(3, c!), simulation(4, d!), simulation(5, e!, { versionOmbre: 'autre-version' })]);
    const lues: string[] = [];
    // fiche couvrante = 7 (faux Claude). a : base sans tentative ; b2 : 7 candidate, non_couverte ; c : 7 absente, non_couverte ; d : 7 candidate, issue ok ; e : issue inconnue.
    const tentatives: Record<string, { issue: string; entrees: number[] } | null> = {
      [a!]: null, [b2!]: { issue: 'non_couverte', entrees: [3, 7] }, [c!]: { issue: 'non_couverte', entrees: [3, 8] }, [d!]: { issue: 'ok', entrees: [7] },
      [e!]: { issue: `ZORGLUB ${NOM}`, entrees: [] },
    };
    f.deps.tentativeBase = async (filId, rang, versionOmbre) => { lues.push(`${rang}:${versionOmbre}`); return tentatives[filId] ?? null; };
    const b = await corrigerFils(f.deps, OPTIONS);
    const couverts = Object.entries(b.comptes).filter(([k]) => k.startsWith('couverte_base_')).sort();
    assert.deepEqual(couverts, [
      ['couverte_base_fiche_absente_issue_autre', 1], ['couverte_base_fiche_absente_issue_non_couverte', 1],
      ['couverte_base_fiche_candidate_issue_non_couverte', 1], ['couverte_base_fiche_candidate_issue_ok', 1], ['couverte_base_sans_tentative', 1],
    ]);
    assert.equal(b.comptes.deja_couverte, 5);
    assert.ok(lues.includes('1:autre-version'), 'même rang et même version d\'ombre que la simulation');
    const rapport = rapportCorrection(b);
    assert.ok(!rapport.includes('ZORGLUB') && !rapport.includes('Quintabelle'), 'aucun texte dans les compteurs');
  });

  it('COUVERTURE-TRACE-1201 : lecture de la tentative en échec comptée sans arrêter la correction ; sans lecteur, rien compté', async () => {
    const [a, b2] = ENSEIGNES;
    const f = faux({ [a!]: 'couverte', [b2!]: 'couverte' }, [verdict(a!, 1), verdict(b2!, 2)], [simulation(1, a!), simulation(2, b2!)]);
    f.deps.tentativeBase = async () => { throw new Error('base en panne'); };
    const b = await corrigerFils(f.deps, OPTIONS);
    assert.equal(b.comptes.couverte_base_lecture_echouee, 2);
    assert.equal(b.comptes.deja_couverte, 2);
    const g = faux({ [a!]: 'couverte' }, [verdict(a!, 1)], [simulation(1, a!)]);
    const c = await corrigerFils(g.deps, OPTIONS);
    assert.deepEqual(Object.keys(c.comptes).filter((k) => k.startsWith('couverte_base_')), []);
  });

  it('gabarit : contrôles de la voie C, juge, puis naissance sous la version de la correction ; juge qui refuse : rien ne naît', async () => {
    const [a, c] = ENSEIGNES;
    const f = faux({ [a!]: 'gabarit' }, [verdict(a!, 1)], [simulation(1, a!)]);
    const b = await corrigerFils(f.deps, OPTIONS);
    assert.equal(f.deposes.length, 1);
    const [ligne, appr] = f.deposes[0]!;
    assert.equal(ligne.simulation.versionOmbre, 'v-ombre~ref1+correction-1');
    assert.deepEqual([ligne.issue, ligne.juge, appr.intention, appr.socle, appr.etat], ['ok', 'accepte', 'facture', 'sans_commande', undefined]);
    assert.match(appr.gabarit, /^Bonjour \{prenom\},\n\nLes factures/);
    assert.equal(appr.horsPlafond, true, 'gabarit sans marqueur tiré de la réponse de l\'équipe : naît hors plafond');
    assert.deepEqual([b.comptes.gabarit_creer, b.nouveautes], [1, 1]);
    assert.deepEqual(f.couts, ['autre', 'juge_redaction']);
    const g = faux({ [c!]: 'gabarit' }, [verdict(c!, 1)], [simulation(1, c!)], { juge: { ...JUGE_OK, hors_perimetre: true } });
    const b2 = await corrigerFils(g.deps, OPTIONS);
    assert.deepEqual([g.deposes.length, b2.comptes.gabarit_juge_refus_hors_perimetre], [0, 1]);
  });

  it('étape non enseignable, sans réponse de l\'équipe, plafond de fils : comptés sans appel', async () => {
    const [a, c, d, e] = ENSEIGNES;
    const f = faux({ [a!]: 'regle', [c!]: 'regle', [d!]: 'regle', [e!]: 'regle' }, [
      verdict(a!, 1, { verdict: 'mis_de_cote', etapes: [{ ...verdict(a!, 1).etapes[0]!, statut: 'mis_de_cote', cause: 'exclusion_dure' }] }),
      verdict(c!, 2), verdict(d!, 3), verdict(e!, 4),
    ], [simulation(1, a!), simulation(2, c!, { reponseEquipeGmailId: null }), simulation(3, d!), simulation(4, e!)]);
    const b = await corrigerFils(f.deps, { ...OPTIONS, maxFils: 1 });
    assert.deepEqual([b.comptes.non_enseignable_cause_exclusion_dure, b.comptes.sans_reponse_equipe, b.comptes.regle_creee, b.comptes.fils_hors_max], [1, 1, 1, 1]);
    assert.equal(f.contenus.length, 1);
  });

  it('sortie : codes, compteurs et empreintes seulement (ni texte, ni nom, ni identifiant de fil ou de message)', async () => {
    const [a, c] = ENSEIGNES;
    const f = faux({ [a!]: 'regle', [c!]: 'gabarit' }, [verdict(a!, 1), verdict(c!, 2)], [simulation(1, a!), simulation(2, c!)]);
    const b = await corrigerFils(f.deps, OPTIONS);
    const sortie = `${rapportCorrection(b)}\n${compteursCorrection(b)}`;
    for (const interdit of [SENT, 'Zéphyrine', 'Quintabelle', `${a}-e1`, 'facture se trouve', 'Les factures']) assert.ok(!sortie.includes(interdit), interdit);
    assert.ok(!new RegExp(`\\b${a}\\b`).test(sortie), 'identifiant de fil brut');
    assert.ok(sortie.includes(hacherId(a!)), 'empreinte du fil');
    assert.match(compteursCorrection(b), /regles=1 gabarits=1 supplantes=0 deja_couverte=0 nouveautes=2/);
  });

  it('acte de l\'équipe → gabarit à marqueur : accepté (règle de la voie C), né inactif ; l\'IA voit ce que le service a servi, anonymisé', async () => {
    const [a] = ENSEIGNES;
    const f = faux({ [a!]: 'gabmarq' }, [verdict(a!, 1)], [simulation(1, a!, { codeMessage: 'A9' })]);
    const b = await corrigerFils(f.deps, OPTIONS);
    assert.equal(f.deposes.length, 1, 'naissance ordinaire : A9 introuvable');
    const [, appr] = f.deposes[0]!;
    assert.equal(appr.etat, 'appris', 'marqueur : né inactif (naitInactif)');
    assert.ok(appr.gabarit.includes('[à personnaliser : suite donnée à la demande]'));
    assert.deepEqual([b.comptes.gabarit_a_marqueurs, b.comptes.gabarit_creer, b.comptes.creux_non_supplante_introuvable], [1, 1, 1]);
    assert.match(f.contenus[0]!, /<reponse_service code="A" statut="rouge" cause="modele_different">\nBonjour \{prenom\},\n\nNous avons bien reçu votre message/);
    assert.ok(!f.contenus[0]!.includes('Quintabelle'), 'texte servi anonymisé');
  });

  it('modèle appris creux servi à l\'étape : remplacé en place (même id, version vue), aucun doublon ; relancer ne réécrit rien ; acte différent : naissance', async () => {
    const [a, c, d] = ENSEIGNES;
    const creux: ModeleServi = { id: 5, etat: 'actif', intention: 'facture', acte: 'information', socle: 'sans_commande', gabarit: CREUX, version: 2 };
    const f = faux({ [a!]: 'gabarit' }, [verdict(a!, 1)], [simulation(1, a!, { codeMessage: 'A5' })], { modeles: [creux] });
    const b = await corrigerFils(f.deps, OPTIONS);
    assert.equal(f.deposes.length, 0, 'aucune naissance : pas de doublon');
    assert.equal(f.remplaces.length, 1);
    assert.deepEqual([f.remplaces[0]!.id, f.remplaces[0]!.versionVue], [5, 2]);
    assert.match(f.remplaces[0]!.gabarit, /^Bonjour \{prenom\},\n\nLes factures/);
    assert.deepEqual([b.comptes.gabarit_supplante, b.comptes.gabarit_supplante_etat_actif, b.nouveautes], [1, 1, 1]);
    assert.match(compteursCorrection(b), /supplantes=1/);
    const g = faux({ [a!]: 'gabarit' }, [verdict(a!, 1)], [simulation(1, a!, { codeMessage: 'A5' })], { modeles: [{ ...creux, gabarit: f.remplaces[0]!.gabarit, version: 3 }] });
    const b2 = await corrigerFils(g.deps, OPTIONS);
    assert.deepEqual([g.remplaces.length, g.deposes.length, b2.comptes.gabarit_supplante_deja, b2.nouveautes], [0, 0, 1, 0]);
    // MESURE-TEXTE-ECRIT : l'étape a servi le texte écrit pour elle (rattaché au modèle au plafond), pas celui du modèle : jamais remplacé, naissance ordinaire.
    const ke = faux({ [a!]: 'gabarit' }, [verdict(a!, 1)], [simulation(1, a!, { codeMessage: 'A5' })], { modeles: [creux] });
    ke.deps.texteEcrit = async (sim, id) => (sim === 1 && id === 5 ? 'Bonjour {prenom},\n\nUn autre texte.' : null);
    const be = await corrigerFils(ke.deps, OPTIONS);
    assert.deepEqual([ke.remplaces.length, ke.deposes.length, be.comptes.creux_non_supplante_texte_ecrit_autre], [0, 1, 1]);
    const h = faux({ [c!]: 'gabarit', [d!]: 'gabarit' }, [verdict(c!, 1), verdict(d!, 2)],
      [simulation(1, c!, { codeMessage: 'A6' }), simulation(2, d!, { codeMessage: 'A7' })],
      { modeles: [{ ...creux, id: 6, acte: 'orientation' }, { ...creux, id: 7, etat: 'coupe' }] });
    const b3 = await corrigerFils(h.deps, OPTIONS);
    assert.deepEqual([h.remplaces.length, h.deposes.length, b3.comptes.creux_non_supplante_acte, b3.comptes.creux_non_supplante_coupe], [0, 2, 1, 1]);
    // Même A5 servi à deux fils du tour : remplacé une seule fois, compté une seule nouveauté (critère d'arrêt de la boucle).
    const k = faux({ [c!]: 'gabarit', [d!]: 'gabarit' }, [verdict(c!, 1), verdict(d!, 2)],
      [simulation(1, c!, { codeMessage: 'A5' }), simulation(2, d!, { codeMessage: 'A5' })], { modeles: [creux] });
    const b4 = await corrigerFils(k.deps, OPTIONS);
    assert.deepEqual([k.remplaces.length, k.deposes.length, b4.comptes.creux_deja_supplante_ce_tour, b4.nouveautes], [1, 0, 1, 1]);
  });
  it('seconde écriture : une seule, après un refus réparable, avec les codes refusés ; réussie : le modèle naît ; ratée : refus compté et agrégé', async () => {
    const [a, c] = ENSEIGNES;
    const f = faux({ [a!]: 'gabetat' }, [verdict(a!, 1)], [simulation(1, a!)], { seconde: SORTIES.gabarit! });
    const b = await corrigerFils(f.deps, OPTIONS);
    assert.deepEqual(f.secondes, [false, true], 'deux appels, le second en seconde écriture');
    assert.match(f.contenus[1]!, /<regles_refusees>etat_non_etaye[^<]*<\/regles_refusees>$/);
    assert.ok(!f.contenus[1]!.includes('bien été expédiée'), 'jamais le premier corps');
    assert.deepEqual([b.comptes.gabarit_seconde_ecriture, b.comptes.gabarit_seconde_ecriture_apres_etat_non_etaye, b.comptes.gabarit_creer], [1, 1, 1]);
    assert.deepEqual(f.couts, ['autre', 'autre', 'juge_redaction']);
    const g = faux({ [c!]: 'gabetat' }, [verdict(c!, 1)], [simulation(1, c!)]); // la seconde écriture refait la même faute
    const b2 = await corrigerFils(g.deps, OPTIONS);
    assert.deepEqual(g.secondes, [false, true], 'jamais une troisième écriture');
    assert.deepEqual([g.deposes.length, b2.comptes.gabarit_refus_etat_non_etaye], [0, 1]);
    assert.equal(b2.reglesRefusees.etat_non_etaye, 1);
    assert.match(rapportCorrection(b2), /## Règles refusées des gabarits, après seconde écriture\n\n(- [a-z_]+ : 1\n)*- etat_non_etaye : 1\n/);
  });

  it('juge de la correction : reçoit la réponse de l\'équipe ; « partie » accepté et compté ; affirmation et « non » refusés et agrégés', async () => {
    const [a, c, d] = ENSEIGNES;
    const f = faux({ [a!]: 'gabarit' }, [verdict(a!, 1)], [simulation(1, a!)], { juge: { ...JUGE_OK, repond: 'partie' } });
    const b = await corrigerFils(f.deps, OPTIONS);
    assert.ok(f.juges[0]!.includes(SENT) && !f.juges[0]!.includes('Quintabelle'), 'réponse de l\'équipe anonymisée, comme source');
    assert.deepEqual([b.comptes.gabarit_juge_partie_acceptee, b.comptes.gabarit_creer], [1, 1]);
    assert.deepEqual(f.deposes[0]![0].jugeCodes, ['repond_partie']);
    const g = faux({ [c!]: 'gabarit' }, [verdict(c!, 1)], [simulation(1, c!)], { juge: { ...JUGE_OK, affirmation_non_etayee: true } });
    const b2 = await corrigerFils(g.deps, OPTIONS);
    assert.deepEqual([g.deposes.length, b2.comptes.gabarit_juge_refus_affirmation, b2.reglesRefusees.juge_affirmation], [0, 1, 1]);
    const h = faux({ [d!]: 'gabarit' }, [verdict(d!, 1)], [simulation(1, d!)], { juge: { ...JUGE_OK, repond: 'non' } });
    const b3 = await corrigerFils(h.deps, OPTIONS);
    assert.deepEqual([h.deposes.length, b3.comptes.gabarit_juge_refus_repond_non], [0, 1]);
  });

  it('intention absente : refus compté par cause (A et B non lancés à cette étape), jamais devinée', async () => {
    const [a, c] = ENSEIGNES;
    const f = faux({ [a!]: 'gabarit', [c!]: 'gabarit' }, [verdict(a!, 1), verdict(c!, 2)], [
      simulation(1, a!, { intentionA: null, intentionB: null, sansClassifieur: true }), simulation(2, c!, { intentionA: null, intentionB: null }),
    ]);
    const b = await corrigerFils(f.deps, OPTIONS);
    assert.deepEqual([b.comptes.gabarit_refus_sans_intention_sans_classifieur, b.comptes.gabarit_refus_sans_intention_rang1, f.deposes.length], [1, 1, 0]);
  });
});

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const T0 = new Date('2026-11-10T07:00:00Z');

describe('correction du rejeu sur Postgres (vrai stockage)', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let passageId = 0;
  async function simuler(filId: string, codeMessage: string | null = null, faitsRedaction: string[] | null = null): Promise<number> {
    await base.db.insert(s.fils).values({ id: filId }).onConflictDoNothing();
    const [d] = await base.db.insert(s.decisions).values({
      passageId, filId, messageGmail: `${filId}-c1`, versionRouteur: 'routeur-reel', route: 'exception', routeAujourdhui: 'exception', codeMessage: null, actions: [],
      motif: 'fil_humain', regle: 'R11 a', urgente: false, decideLe: T0,
    }).returning({ id: s.decisions.id });
    assert.ok(await ecrireSimulation(base.db, {
      decisionId: d!.id, filId, rang: 1, rangsDuFil: 1, messageGmail: `${filId}-c1`, messageLe: T0, contexteEquipeRetire: false, versionOmbre: 'v-ombre~ref1', passageId,
      route: codeMessage === null ? 'exception' : 'modele_brow_x', routeAujourdhui: 'exception', codeMessage, actions: [], urgente: false, motif: 'intention_autre_sav_sans_flux', regle: 'R', prenomPresent: true,
      etape: 'fin', sansClassifieur: false, source: 'rattrapage', numeroRetenu: null, calculeLe: T0, intentionA: 'facture', intentionB: 'facture', flux: null,
      reponseEquipeGmailId: `${filId}-e1`, reponseEquipeLe: T0, faitsMasques: [], faitsRedaction,
    } as LigneSimulation));
    const [x] = await base.sql`select id from simulations where fil_id = ${filId}` as unknown as { id: number }[];
    return x!.id;
  }
  async function mesurer(verdicts: [string, number, 'mesure' | 'controle', string][], statut: 'reussi' | 'echec' = 'reussi'): Promise<number> {
    const id = await ouvrirExecution(base.db, { mode: 'rejeu', etiquette: 'ref1', versionOmbre: 'v-ombre~ref1', versionJuge: 'j', versionComparateur: 'c' });
    for (const [filId, simId, echantillon, v] of verdicts) {
      const e = verdict(filId, simId).etapes.map((x) => ({ ...x, statut: v as never }));
      await ecrireVerdictFil(base.db, { executionId: id, filId, echantillon, etapes: e, etapeRupture: v === 'vert' ? null : 1, causeRupture: v === 'vert' ? null : 'modele_different', verdict: v,
        verdictControle: null, accordControle: null, flux: null, coutUsd: 0 });
    }
    await cloreExecution(base.db, id, { statut, coutUsd: 0, comptes: {} });
    return id;
  }
  const depsBase = (f: Faux): DepsCorrection => ({
    ...f.deps,
    executionSource: (e) => derniereExecutionReussie(base.db, e), nonVerts: (id) => verdictsNonVerts(base.db, id), simulation: (id) => simulationACorriger(base.db, id),
    fiches: () => fichesGeneralesConnues(base.db), ficheConnue: (q, r, x) => ficheEquipeConnue(base.db, q, r, x),
    creerFiche: async (x) => { await creerInformation(base.db, { origine: 'equipe', auteur: 'service', ...x }); },
    deposerGabarit: (l, a) => deposerRedaction(base.db, l, a),
    texteServi: (code) => texteServi(base.db, code), modele: (id) => modeleServi(base.db, id),
    remplacer: (m) => corrigerAppris(base.db, { ...m, auteur: BOITE }),
    journaliserCout: async (usage, modele, jetons) => { await enregistrerAppel(base.db, { usage, modele, jetons }); },
  });

  before(async () => { base = ouvrir(URL_BASE!); });
  beforeEach(async () => {
    await base.sql`truncate passages, fils, decisions, simulations, parametres, appels_ia, executions_mesure, verdicts_fil, connaissance_entrees, connaissance_versions,
      redactions, modeles_appris restart identity cascade`;
    const [p] = await base.db.insert(s.passages).values({ statut: 'reussi', mode: 'ombre', comptes: {} }).returning();
    passageId = p!.id;
  });
  after(async () => { await base?.fermer(); });

  it('fiche créée « À vérifier », jamais candidate ni montrée à l\'IA tant qu\'elle n\'est pas vérifiée ; relancer ne la recrée pas (doublon) ; vert et exécution en échec ignorés', async () => {
    const [a, v] = ENSEIGNES;
    const sa = await simuler(a!);
    const sv = await simuler(v!);
    await mesurer([[a!, sa, 'mesure', 'vert']]); // ancienne exécution : a était vert
    await mesurer([[a!, sa, 'mesure', 'rouge'], [v!, sv, 'mesure', 'vert']]);
    await mesurer([[a!, sa, 'mesure', 'vert']], 'echec'); // plus récente, en échec : jamais lue
    const f = faux({ [a!]: 'regle', [v!]: 'regle' }, [], []);
    const b = await corrigerFils(depsBase(f), OPTIONS);
    assert.deepEqual([b.comptes.fils_non_verts, b.comptes.regle_creee, b.comptes.fiches_generales_avant, b.comptes.fiches_generales_apres], [1, 1, 0, 0]); // la fiche créée est « À vérifier » : jamais lue, donc non comptée après
    const lignes = await base.sql`select origine, etat, produit_id, sensible, cree_par, question from connaissance_entrees`;
    assert.deepEqual(lignes.map((x) => ({ ...x })), [{ origine: 'equipe', etat: 'proposee', produit_id: null, sensible: false, cree_par: 'service', question: REGLE.question }]);
    // KB-PERTINENCE-1202 : une fiche générale n'est montrée que si la question partage un mot avec elle.
    // Décision du 2026-12-15 : « À vérifier » jamais candidate, en ombre comme en réel, quel que soit le jeu.
    for (const d of [{ jeu: 'confirme' as const, ombre: true }, { jeu: 'confirme' as const }, { jeu: 'auto' as const, ombre: true }, { jeu: 'auto' as const }]) {
      assert.equal((await candidates(base.db, { mots: ['facture'], produitIds: [], ...d })).length, 0, `jamais candidate tant qu'elle n'est pas vérifiée : ${JSON.stringify(d)}`);
      assert.equal((await toutesGeneralesAdmissibles(base.db, d)).length, 0, `non admissible : ${JSON.stringify(d)}`);
    }
    // Vérifiée par l'équipe, la même fiche est candidate (le tour suivant la montre toujours : voir ci-dessous).
    await base.sql`update connaissance_entrees set etat = 'verifiee', verifiee_par = 'equipe@exemple.test', verifiee_le = now()`;
    assert.equal((await candidates(base.db, { mots: ['facture'], produitIds: [], jeu: 'confirme', ombre: true })).filter((e) => e.generale === true).length, 1, 'vérifiée : candidate');
    assert.equal((await toutesGeneralesAdmissibles(base.db, { jeu: 'auto' })).length, 1);
    await base.sql`update connaissance_entrees set etat = 'proposee', verifiee_par = null, verifiee_le = null`;
    // Second tour, la fiche existe : l'IA reformulerait-elle à l'identique, le doublon est refusé par la base, rien n'est recréé.
    const g = faux({ [a!]: 'regle' }, [], []);
    const b2 = await corrigerFils(depsBase(g), OPTIONS);
    assert.deepEqual([b2.comptes.regle_doublon, b2.comptes.regle_creee], [1, undefined]);
    assert.doesNotMatch(g.prefixes[0]!, /Où trouver la facture/, 'la fiche « À vérifier » créée n\'est pas montrée au tour suivant');
    const [n] = await base.sql`select count(*)::int as n from connaissance_entrees`;
    assert.equal(n!.n, 1);
    // Vérifiée par l'équipe, la même fiche est montrée au tour suivant et le doublon reste refusé.
    await base.sql`update connaissance_entrees set etat = 'verifiee', verifiee_par = 'equipe@exemple.test', verifiee_le = now()`;
    const h = faux({ [a!]: 'regle' }, [], []);
    const b3 = await corrigerFils(depsBase(h), OPTIONS);
    assert.deepEqual([b3.comptes.regle_doublon, b3.comptes.regle_creee], [1, undefined]);
    assert.match(h.prefixes[0]!, /Où trouver la facture/, 'la fiche vérifiée est montrée au tour suivant');
    const [n2] = await base.sql`select count(*)::int as n from connaissance_entrees`;
    assert.equal(n2!.n, 1);
    const [c] = await base.sql`select count(*)::int as n, bool_and(usage = 'autre') as autre from appels_ia`;
    assert.deepEqual({ ...c }, { n: 3, autre: true });
  });

  it('COUVERTURE-TRACE-1201 : la tentative reponses_base de la même étape (fil, rang, version d\'ombre) est relue ; une autre version ou aucune ligne : sans tentative', async () => {
    const [a, b2, c] = ENSEIGNES;
    const sa = await simuler(a!);
    const sb = await simuler(b2!);
    const sc = await simuler(c!);
    // a : la base a vu la fiche 7 et rendu non_couverte ; b2 : la base a tenté avec d'autres fiches ; c : une ligne d'une AUTRE version d'ombre seulement.
    await ecrireReponseBase(base.db, { chemin: 'ombre', jeu: 'confirme', issue: 'non_couverte', simulation: { filId: a!, rang: 1, versionOmbre: 'v-ombre~ref1' }, entrees: [3, 7] });
    await ecrireReponseBase(base.db, { chemin: 'ombre', jeu: 'confirme', issue: 'ok', simulation: { filId: b2!, rang: 1, versionOmbre: 'v-ombre~ref1' }, entrees: [3], gabarit: 'Texte.' });
    await ecrireReponseBase(base.db, { chemin: 'ombre', jeu: 'confirme', issue: 'ok', simulation: { filId: c!, rang: 1, versionOmbre: 'v-ombre~autre' }, entrees: [7], gabarit: 'Texte.' });
    await mesurer([[a!, sa, 'mesure', 'rouge'], [b2!, sb, 'mesure', 'rouge'], [c!, sc, 'mesure', 'rouge']]);
    assert.deepEqual(await tentativeBase(base.db, a!, 1, 'v-ombre~ref1'), { issue: 'non_couverte', entrees: [3, 7] });
    assert.equal(await tentativeBase(base.db, a!, 2, 'v-ombre~ref1'), null);
    const f = faux({ [a!]: 'couverte', [b2!]: 'couverte', [c!]: 'couverte' }, [], []);
    const b = await corrigerFils({ ...depsBase(f), fiches: f.deps.fiches, tentativeBase: (x, r, v) => tentativeBase(base.db, x, r, v) }, OPTIONS);
    assert.deepEqual(Object.entries(b.comptes).filter(([k]) => k.startsWith('couverte_base_')).sort(), [
      ['couverte_base_fiche_absente_issue_ok', 1], ['couverte_base_fiche_candidate_issue_non_couverte', 1], ['couverte_base_sans_tentative', 1],
    ]);
  });

  it('gabarit né même quand la voie C a déjà écrit sa ligne pour la simulation ; relancer ne le fait pas renaître', async () => {
    const [a] = ENSEIGNES;
    const sa = await simuler(a!);
    await base.sql`insert into redactions (fil_id, rang, version_ombre, intention, issue, regles, version) values (${a!}, 1, 'v-ombre~ref1', 'facture', 'non_couverte', '{autre}', 'redaction-1')`;
    await mesurer([[a!, sa, 'mesure', 'rouge']]);
    const b = await corrigerFils(depsBase(faux({ [a!]: 'gabarit' }, [], [])), OPTIONS);
    assert.equal(b.comptes.gabarit_creer, 1);
    const m = await base.sql`select intention, socle, etat, occurrences from modeles_appris`;
    assert.deepEqual(m.map((x) => ({ ...x })), [{ intention: 'facture', socle: 'sans_commande', etat: 'actif', occurrences: 1 }]);
    const r = await base.sql`select version_ombre, issue, juge, naissance from redactions order by id`;
    assert.deepEqual(r.map((x) => ({ ...x })), [
      { version_ombre: 'v-ombre~ref1', issue: 'non_couverte', juge: null, naissance: null },
      { version_ombre: 'v-ombre~ref1+correction-1', issue: 'ok', juge: 'accepte', naissance: 'creer' },
    ]);
    const b2 = await corrigerFils(depsBase(faux({ [a!]: 'gabarit' }, [], [])), OPTIONS);
    assert.deepEqual([b2.comptes.gabarit_deja_simulee, b2.nouveautes], [1, 0]);
    const [n] = await base.sql`select count(*)::int as n from modeles_appris`;
    assert.equal(n!.n, 1);
  });

  it('modèle appris creux servi : remplacé en place, l\'ombre lit le même id avec le nouveau texte, aucune ligne de plus ; à marqueurs : sorti du choix', async () => {
    const [a, c] = ENSEIGNES;
    const [m] = await base.sql`insert into modeles_appris (intention, acte, socle, gabarit, empreinte) values ('facture', 'information', 'sans_commande', ${CREUX}, ${empreinteGabarit('facture', 'sans_commande', CREUX)})
      returning id` as unknown as { id: number }[];
    const sa = await simuler(a!, `A${m!.id}`);
    await mesurer([[a!, sa, 'mesure', 'rouge']]);
    const f = faux({ [a!]: 'gabarit' }, [], []);
    const b = await corrigerFils(depsBase(f), OPTIONS);
    assert.deepEqual([b.comptes.gabarit_supplante, b.comptes.gabarit_supplante_etat_actif, b.nouveautes], [1, 1, 1]);
    assert.match(f.contenus[0]!, /code="A"[^]*Nous avons bien reçu votre message/, 'texte du creux montré à l\'IA');
    const fiches = await fichesApprises(base.db);
    assert.deepEqual(fiches.map((x) => x.code), [`A${m!.id}`], 'l\'ombre lit le même modèle');
    const [l] = await base.sql`select count(*)::int as n, max(version)::int as v, max(gabarit) as g, max(etat) as e from modeles_appris`;
    assert.deepEqual([l!.n, l!.v, l!.e], [1, 2, 'actif']);
    assert.match(l!.g as string, /^Bonjour \{prenom\},\n\nLes factures/);
    const b2 = await corrigerFils(depsBase(faux({ [a!]: 'gabarit' }, [], [])), OPTIONS);
    assert.deepEqual([b2.comptes.gabarit_supplante_deja, b2.nouveautes], [1, 0], 'relancer ne réécrit rien');
    // À marqueurs : etatApresCorrection (règle existante) passe le modèle `appris`, hors de fichesApprises.
    await base.sql`truncate executions_mesure, verdicts_fil restart identity cascade`;
    const sc = await simuler(c!, `A${m!.id}`);
    await mesurer([[c!, sc, 'mesure', 'rouge']]);
    const b3 = await corrigerFils(depsBase(faux({ [c!]: 'gabmarq' }, [], [])), OPTIONS);
    assert.deepEqual([b3.comptes.gabarit_supplante, b3.comptes.gabarit_supplante_etat_appris], [1, 1]);
    assert.deepEqual(await fichesApprises(base.db), []);
    const [l2] = await base.sql`select count(*)::int as n, max(etat) as e, max(gabarit) as g from modeles_appris`;
    assert.deepEqual([l2!.n, l2!.e], [1, 'appris']);
    assert.match(l2!.g as string, /\[à personnaliser : suite donnée à la demande\]/);
  });

  it('migration 0075 : état de commande étayé par les faits écrits à la date de l\'étape ; le modèle né porte la condition d\'état ; sans ces faits, refusé', async () => {
    const [a, c] = ENSEIGNES;
    const sa = await simuler(a!, null, ['prenom_connu', 'commande_identifiee', 'commande_livree']);
    const sc = await simuler(c!, null, null);
    await mesurer([[a!, sa, 'mesure', 'rouge'], [c!, sc, 'mesure', 'rouge']]);
    const b = await corrigerFils(depsBase(faux({ [a!]: 'gablivre', [c!]: 'gablivre' }, [], [])), OPTIONS);
    assert.deepEqual([b.comptes.gabarit_creer, b.comptes.gabarit_refus_variable], [1, 1], 'sans les faits écrits : ni commande identifiée ni état');
    const m = await base.sql`select socle, gabarit from modeles_appris`;
    assert.deepEqual(m.map((x) => x.socle), ['avec_commande']);
    const { conditionsEtat } = await import('../core/redaction.ts');
    assert.deepEqual(conditionsEtat(m[0]!.gabarit as string), ['commande_livree'], 'resservi seulement si la commande est livrée');
  });
});

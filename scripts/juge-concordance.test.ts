// Script du juge de concordance (scripts/juge-concordance.ts) : le vrai juger() et le vrai evaluer() sur des fils synthétiques ; seuls Gmail et le client
// Claude sont des doublures (le client capture les paramètres envoyés). Aucun réseau, aucune base.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import Anthropic from '@anthropic-ai/sdk';
import { juger } from '../core/juge-concordance.ts';
import { costUsd } from '../eval/classify-run.ts';
import { codeBlocks, codeDeReponse, gabaritsDeCodes, parseTemplate } from '../eval/team-label.ts';
import { CODES_MODELE, fichierDuModele, lireMd } from '../core/modeles.ts';
import { RACINE_DEPOT } from './mesure-ombre.ts';
import { CODES_EQUIPE, EN_TETE, MAX_DEFAUT, SOURCES_VERSION_JUGE, evaluer, gabaritsEtVersion, lancerJuge, lireMax, rapportComplet, rapportJuge } from './juge-concordance.ts';
import type { DepsJuge, LigneConcordance } from './juge-concordance.ts';

const BOITE = 'sav@browx.example';
const CLIENTE = 'cliente@exemple.test';
const PHRASE_CLIENTE = 'zébu quantique violet';
const PHRASE_EQUIPE = 'narval cryogénique orange';

const msg = (id: string, de: string, date: string, texte: string): MessageGmail => ({
  id, labelIds: [], date: Date.parse(date), entetes: {}, de: { nom: 'Nom Test', adresse: de }, repondreA: null, a: [], objet: `Objet ${PHRASE_CLIENTE}`, texte, piecesJointes: false,
});
// Fil client puis réponse de l'équipe (la demande, coupée avant la réponse, est l'unité lue par le passage).
const fil = (id: string, reponse = `Bonjour, ${PHRASE_EQUIPE}. Cordialement.`): FilGmail => ({
  id, messages: [msg(`${id}-c`, CLIENTE, '2026-11-10T07:00:00Z', `Bonjour, ${PHRASE_CLIENTE}, mon colis.`), msg(`${id}-e`, BOITE, '2026-11-10T08:00:00Z', reponse)],
});
const ligne = (id: number, p: Partial<LigneConcordance> = {}): LigneConcordance => ({
  cible: { genre: 'simulation', id }, decisionId: id, dossierId: id, filId: `fil${id}`, rang: 1, messageGmail: `fil${id}-c`, memeMessage: true, route: 'exception', codeMessage: null, actions: [],
  motif: 'intention_autre_sav_sans_flux', regle: 'R9', flux: 'flux_3', intentionA: 'livre_non_recu', intentionB: 'livre_non_recu', sansClassifieur: false, reponseEquipeGmailId: `fil${id}-e`,
  reponseEquipeLe: null, source: 'chaine', versionOmbre: 'v-ombre', texteInattendu: null, jugeeParCetteVersion: false,
  numeroRetenu: null, geste: null, issueBase: null, ...p,
});

const USAGE = { input_tokens: 1000, output_tokens: 100, cache_creation_input_tokens: 2000, cache_read_input_tokens: 3000 };
function clientFaux(fiches: object[]) {
  const params: any[] = [];
  return { params, messages: { create: async (p: any) => {
    params.push(p);
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(fiches[Math.min(params.length - 1, fiches.length - 1)]) }], usage: USAGE };
  } } };
}
const fiche = (processus: string, intention_traitee: string, confiance = 'haute', v2: object = {}) => ({ processus, intention_traitee, confiance, gestes: [], substantielle: true, theme: 'sans_objet', ...v2 });
// Gabarit synthétique : la phrase de l'équipe des fils de test est reconnue comme le texte T13.
const GABARITS = gabaritsDeCodes([{ code: 'T13', contenu: '```\nBonjour, narval cryogénique orange. Cordialement.\n```' }]);
const MODELES = parseTemplate('client-colisee-en-attente.fr.md', '```\nVotre colis est actuellement en cours acheminement chez le transporteur nous revenons vers vous\n```');

function deps(lignes: LigneConcordance[], fils: Record<string, FilGmail>, claude: ReturnType<typeof clientFaux>, lus: string[] = []): DepsJuge {
  return {
    boite: BOITE, modeles: MODELES, lignes: async () => lignes, versionJuge: 'juge-v2-test', gabarits: GABARITS,
    lireFil: async (id) => { lus.push(id); const f = fils[id]; if (!f) throw new Error(`secret ${PHRASE_EQUIPE}`); return f; },
    juger: (entree) => juger(claude, entree),
  };
}

describe('juge de concordance : pièce jointe non demandée, route du texte contre la réponse de l\'équipe', () => {
  const PIECE = { motif: 'piece_jointe_inattendue', route: 'exception' as const, intentionA: 'suivi_colis', intentionB: 'suivi_colis' };
  it('la route du texte est comparée à ce que l\'équipe a fait ; le verdict et l\'écart de la ligne restent ceux d\'une exception ; un fil sans pièce n\'a pas de comparaison', async () => {
    const lignes = [
      ligne(1, { ...PIECE, texteInattendu: { route: 'flux_1_C', motif: 'colis_en_acheminement', lu: true } }), // le texte aurait donné un flux de suivi, l'équipe a fait un suivi
      ligne(2, { ...PIECE, texteInattendu: { route: 'flux_3', motif: 'erreur_preparation_justificatifs', lu: true } }), // même intention lue et traitée
      ligne(3, { ...PIECE, texteInattendu: { route: 'exception', motif: 'moins_de_3_mots', lu: false }, intentionA: null, intentionB: null }), // texte non lu
      ligne(4), // fil sans pièce
      ligne(5, { ...PIECE }), // fil à pièce d'avant 0034 : sous-raison jamais écrite (aucun rattrapage), donc non mesuré
    ];
    const fils = Object.fromEntries([1, 2, 3, 4, 5].map((i) => [`fil${i}`, fil(`fil${i}`)]));
    const b = await evaluer(deps(lignes, fils, clientFaux([fiche('suivi_info', 'suivi_colis')])), { max: 60 });
    assert.deepEqual(b.jugees.map((x) => x.texte), [
      { verdict: 'meme_intention', ecart: 'concordant' },
      { verdict: 'meme_intention', ecart: 'concordant' },
      { verdict: 'non_comparable_texte_non_lu', ecart: 'non_comparable' },
      null,
      null,
    ]);
    // Écart de la ligne : celui d'une exception, inchangé par la mesure du texte (ligne 4 : intention du juge différente de celle de l'ombre).
    assert.deepEqual(b.jugees.map((x) => x.ecart), ['laisse_mais_automatisable', 'laisse_mais_automatisable', 'non_comparable', 'autre_reponse', 'laisse_mais_automatisable']);
    const r = rapportJuge(b);
    assert.match(r, /## Pièce jointe non demandée/);
    assert.match(r, /lignes concernées : 3\b/);
    assert.match(r, /pièce non demandée non mesurées \(simulées avant 0034, sans sous-raison\) : 1/, 'les fils à pièce d\'avant 0034 sont comptés à part, pas rangés parmi « les autres fils »');
    assert.doesNotMatch(r, /les autres fils n'ont jamais cette mesure/);
    assert.match(r, /intention_concordante : 2/, 'le texte se juge à l\'intention seule : nommé autrement que l\'écart « concordant » des lignes');
    assert.match(r, /ne se compare pas au taux « concordant » des lignes/);
    assert.match(r, /\| fil1 \| flux_1_C \| colis_en_acheminement \| oui \|/);
    assert.doesNotMatch(r, /\| fil4 \| (flux|exception|modele)/, 'le fil sans pièce n\'a pas de ligne de comparaison du texte');
  });
  it('route du texte différente de ce que l\'équipe a traité : autre_reponse ; route exception du texte : même règle que l\'écart d\'une exception', async () => {
    const lignes = [
      ligne(1, { ...PIECE, intentionA: 'livre_non_recu', intentionB: 'livre_non_recu', texteInattendu: { route: 'flux_4', motif: 'livre_non_recu', lu: true } }),
      ligne(2, { ...PIECE, texteInattendu: { route: 'exception', motif: 'intention_autre_sav_sans_flux', lu: true } }),
      ligne(3, { ...PIECE, texteInattendu: { route: 'aucune_action', motif: 'cloture_formule', lu: true } }),
    ];
    const fils = Object.fromEntries([1, 2, 3].map((i) => [`fil${i}`, fil(`fil${i}`)]));
    const b = await evaluer(deps(lignes, fils, clientFaux([fiche('suivi_info', 'suivi_colis')])), { max: 60 });
    assert.deepEqual(b.jugees.map((x) => x.texte), [
      { verdict: 'intention_differente', ecart: 'autre_reponse' },
      { verdict: 'meme_intention', ecart: 'laisse_mais_automatisable' },
      { verdict: 'non_comparable_route', ecart: 'rien_mais_equipe_a_repondu' },
    ]);
  });
});

describe('juge de concordance : exclusions et verdicts', () => {
  it('exclut fil_humain et sans réponse (id nul ou absent du fil, sans appel) ; garde meme_message faux ; verdict en code', async () => {
    const lus: string[] = [];
    const claude = clientFaux([fiche('livre_non_recu_procedure', 'livre_non_recu'), fiche('suivi_info', 'suivi_colis'), fiche('livre_non_recu_procedure', 'livre_non_recu')]);
    const lignes = [
      ligne(1), // exception, même intention, flux existant
      ligne(2, { route: 'modele_brow_x', codeMessage: 'T9', intentionA: 'suivi_colis', intentionB: 'suivi_colis' }), // T9 attendu demande_precision, juge suivi_info
      ligne(3, { motif: 'fil_humain' }),
      ligne(4, { reponseEquipeGmailId: null }),
      ligne(5, { reponseEquipeGmailId: 'absent' }),
      ligne(6, { memeMessage: false as never, route: 'modele_brow_x', codeMessage: 'T6' }),
      ligne(7, { sansClassifieur: true, intentionA: null, intentionB: null }),
    ];
    const fils = Object.fromEntries([1, 2, 5, 6, 7].map((i) => [`fil${i}`, fil(`fil${i}`)]));
    const b = await evaluer(deps(lignes, fils, claude, lus), { max: 60 });
    assert.equal(b.lues, 7);
    assert.equal(b.exclues.fil_ouvert_par_equipe, 1);
    assert.equal(b.exclues.sans_reponse_equipe, 2);
    assert.ok(!lus.includes('fil3') && !lus.includes('fil4'), 'ni Gmail ni juge pour une ligne exclue d\'avance');
    assert.equal(b.appels, 4);
    assert.deepEqual(b.jugees.map((x) => [x.ligne.decisionId, x.verdict, x.fluxExistant]), [
      [1, 'meme_intention', true], [2, 'processus_different', null], [6, 'meme_processus', null], [7, 'non_comparable_sans_classifieur', null],
    ]);
    assert.equal(b.jugees.find((x) => x.ligne.decisionId === 6)!.ligne.memeMessage, false, 'gardée');
    const r = rapportJuge(b);
    assert.match(r, /\| chaine \| fil6 \| non \| modele_brow_x \| T6 \|/, 'marquée dans la table');
    assert.match(r, /- décision 1, fil fil1,/, 'exception avec flux existant listée');
  });

  it('--max respecté : au plus N appels, la suite comptée hors_max, aucune lecture de fil au-delà', async () => {
    const lus: string[] = [];
    const lignes = [1, 2, 3, 4, 5].map((i) => ligne(i));
    const fils = Object.fromEntries([1, 2, 3, 4, 5].map((i) => [`fil${i}`, fil(`fil${i}`)]));
    const claude = clientFaux([fiche('suivi_info', 'livre_non_recu')]);
    const b = await evaluer(deps(lignes, fils, claude, lus), { max: 2 });
    assert.equal(claude.params.length, 2);
    assert.equal(b.appels, 2);
    assert.equal(b.exclues.hors_max, 3);
    assert.deepEqual(lus, ['fil1', 'fil2']);
    assert.equal(lireMax([]), MAX_DEFAUT);
    assert.equal(lireMax(['--max', '100']), 100);
    assert.throws(() => lireMax(['--max', '101']), /refusé au-delà de 100/);
    assert.throws(() => lireMax(['--max', 'x']), /entier positif/);
  });

  it('un fil illisible ou une demande introuvable est exclu sans appel ; la cause (qui citerait le fil) n\'est pas gardée', async () => {
    const claude = clientFaux([fiche('suivi_info', 'suivi_colis')]);
    const seulEquipe: FilGmail = { id: 'fil2', messages: [msg('fil2-e', BOITE, '2026-11-10T08:00:00Z', 'Bonjour')] };
    const b = await evaluer(deps([ligne(1), ligne(2, { reponseEquipeGmailId: 'fil2-e' })], { fil2: seulEquipe }, claude), { max: 5 });
    assert.equal(b.exclues.fil_illisible, 1);
    assert.equal(b.exclues.demande_introuvable, 1);
    assert.equal(claude.params.length, 0);
    assert.ok(!rapportJuge(b).includes(PHRASE_EQUIPE));
  });

  it('une erreur fatale (vraie AuthenticationError) arrête les appels suivants ; échec compté, usage additionné, verdict non comparable ; rc 1 par lancerJuge', async () => {
    let appels = 0;
    const fatale = { messages: { create: async () => { appels++; throw new Anthropic.AuthenticationError(401, {}, 'x', new Headers()); } } };
    const mk = () => ({ ...deps([1, 2, 3].map((i) => ligne(i)), Object.fromEntries([1, 2, 3].map((i) => [`fil${i}`, fil(`fil${i}`)])), clientFaux([])), juger: (e: any, o?: any) => juger(fatale as any, e, o) });
    const b = await evaluer(mk(), { max: 10 });
    assert.equal(appels, 1, 'un seul appel, les suivants évités');
    assert.equal(b.fatale, true);
    assert.equal(b.echecs, 1);
    assert.equal(b.exclues.arret_erreur_fatale, 2);
    assert.equal(b.jugees.length, 1);
    assert.equal(b.jugees[0]!.verdict, 'non_comparable_juge');
    assert.equal(b.jugees[0]!.juge, null);
    appels = 0;
    const dossier = mkdtempSync(join(tmpdir(), 'juge-fatale-'));
    try {
      const journal: string[] = [];
      const env = { DATABASE_URL: 'x', ANTHROPIC_API_KEY: 'x', GOOGLE_REFRESH_TOKEN: 'x', GOOGLE_CLIENT_ID: 'x', GOOGLE_CLIENT_SECRET: 'x', SAV_MAILBOX: BOITE };
      const rc = await lancerJuge(['--sortie', join(dossier, 'r.md')], env, { ecrire: (c, t) => writeFileSync(c, t), journal: (l) => journal.push(l) }, async () => ({ deps: mk(), fermer: async () => {} }));
      assert.equal(rc, 1);
      assert.equal(appels, 1);
    } finally { rmSync(dossier, { recursive: true, force: true }); }
  });

  it('--max plafonne les requêtes envoyées, réessais compris : un 429 persistant ne dépasse jamais N requêtes', async () => {
    let requetes = 0;
    const limite = { messages: { create: async () => { requetes++; throw new Anthropic.RateLimitError(429, {}, 'x', new Headers()); } } };
    const lignes = [1, 2, 3].map((i) => ligne(i));
    const fils = Object.fromEntries([1, 2, 3].map((i) => [`fil${i}`, fil(`fil${i}`)]));
    const d = { ...deps(lignes, fils, clientFaux([])), juger: (e: any, o?: any) => juger(limite as any, e, { ...o, baseDelayMs: 0, sleep: async () => {} }) };
    const b = await evaluer(d, { max: 2 });
    assert.equal(requetes, 2, 'au plus N requêtes');
    assert.equal(b.requetes, 2);
    assert.ok(b.exclues.hors_max >= 1);
    assert.match(rapportJuge(b), /2 requête\(s\) envoyée\(s\)/);
  });

  it('sélection des messages : la demande exclut la relance postérieure, la réponse exclut l\'historique cité, l\'identifiant visé est celui jugé', async () => {
    const DEMANDE = 'okapi mauve initial';
    const RELANCE = 'tapir citron relance';
    const CITE = 'lynx rouillé cité';
    const REP1 = 'phoque ambre premier';
    const REP2 = 'morse indigo second';
    const f: FilGmail = { id: 'filS', messages: [
      msg('filS-c1', CLIENTE, '2026-11-10T07:00:00Z', `Bonjour, ${DEMANDE}.`),
      msg('filS-e1', BOITE, '2026-11-10T08:00:00Z', `Bonjour, ${REP1}.\n\nLe 10/11/2026 à 07:00, Nom Test a écrit :\n> Bonjour, ${CITE}.\n> Merci`),
      msg('filS-c2', CLIENTE, '2026-11-11T07:00:00Z', `Toujours rien, ${RELANCE}.`),
      msg('filS-e2', BOITE, '2026-11-11T08:00:00Z', `Bonjour, ${REP2}.`),
    ] };
    const un = async (l: LigneConcordance) => {
      const claude = clientFaux([fiche('suivi_info', 'livre_non_recu')]);
      await evaluer(deps([l], { filS: f }, claude), { max: 5 });
      assert.equal(claude.params.length, 1);
      return JSON.stringify(claude.params[0].messages);
    };
    const base = { filId: 'filS', messageGmail: 'filS-c1' };
    const p1 = await un(ligne(1, { ...base, memeMessage: false as never, reponseEquipeGmailId: 'filS-e1' }));
    assert.ok(p1.includes(DEMANDE) && p1.includes(REP1));
    assert.ok(!p1.includes(RELANCE), 'la relance postérieure à la réponse n\'est pas la demande');
    assert.ok(!p1.includes(CITE), 'l\'historique cité n\'est pas la réponse de l\'équipe');
    assert.ok(!p1.includes(REP2));
    const p2 = await un(ligne(2, { ...base, reponseEquipeGmailId: 'filS-e2' }));
    assert.ok(p2.includes(REP2), 'l\'identifiant visé est celui jugé');
    assert.ok(!p2.includes(REP1) || p2.includes(REP2));
    assert.ok(!p2.includes('<reponse_equipe>\nBonjour, ' + REP1), 'pas la première réponse de l\'équipe comme réponse');
  });

  it('indices déterministes : team-label (famille reconnue contre l\'intention traitée) et message Futurlog après la demande', async () => {
    const f = fil('fil1', 'Votre colis est actuellement en cours acheminement chez le transporteur nous revenons vers vous');
    f.messages.push({ ...msg('fil1-f', 'ticket@futurlog.zendesk.com', '2026-11-10T09:00:00Z', 'x'), entetes: {} });
    const b = await evaluer(deps([ligne(1, { intentionA: 'suivi_colis', intentionB: 'suivi_colis' })], { fil1: f }, clientFaux([fiche('suivi_info', 'suivi_colis')])), { max: 5 });
    assert.equal(b.jugees[0]!.indiceEquipe, 'colisee-en-attente');
    assert.equal(b.jugees[0]!.indiceFuturlog, true);
    const r = rapportJuge(b);
    assert.match(r, /team-label .*: 1 accord\(s\) sur 1 ligne\(s\) comparable\(s\)/);
    assert.match(r, /message Futurlog dans le fil après la demande : 1 fil\(s\), dont 0 classé\(s\) « enquete_transporteur » par le juge ; sans message Futurlog : 0 fil\(s\), dont 0/);
    assert.match(r, /\| toutes \| 1 sur 1 \| 1 sur 1 \|/, 'concordance par intention puis par processus (suivi_info -> suivi_colis)');
  });
});

describe('juge de concordance : aveuglement par le chemin réel', () => {
  const lignesA = [ligne(1, { route: 'MODELE_ROUTE_QZ', codeMessage: 'T9', motif: 'MOTIF_QZ', intentionA: 'facture', intentionB: 'facture', versionOmbre: 'VERSION_QZ', source: 'SOURCE_QZ' })];
  const lignesB = [ligne(1, { route: 'exception', codeMessage: null, motif: 'AUTRE_MOTIF', intentionA: 'point_relais', intentionB: 'point_relais', versionOmbre: 'v', source: 'chaine' })];

  it('aucune valeur de la ligne n\'apparaît dans les paramètres, et deux lignes aux métadonnées différentes donnent des paramètres identiques', async () => {
    const lancer = async (lignes: LigneConcordance[]) => {
      const claude = clientFaux([fiche('autre', 'autre_sav')]);
      await evaluer(deps(lignes, { fil1: fil('fil1') }, claude), { max: 5 });
      assert.equal(claude.params.length, 1);
      return JSON.stringify(claude.params);
    };
    const a = await lancer(lignesA);
    for (const mot of ['MODELE_ROUTE_QZ', 'MOTIF_QZ', 'VERSION_QZ', 'SOURCE_QZ', 'T9', 'AUTRE_MOTIF', 'fil1-c', 'decisionId']) assert.ok(!a.includes(mot), mot);
    assert.equal(a, await lancer(lignesB));
    assert.ok(a.includes(PHRASE_EQUIPE) && a.includes(PHRASE_CLIENTE), 'les deux textes sont bien envoyés');
  });
});

describe('juge de concordance : coûts IA', () => {
  it('lancerJuge journalise les jetons de l\'exécution une fois (usage « juge ») ; un journal des coûts en échec ne change ni le rapport ni le code de sortie ; sans dépendance, comme avant', async () => {
    const dossier = mkdtempSync(join(tmpdir(), 'juge-couts-'));
    try {
      const env = { DATABASE_URL: 'x', ANTHROPIC_API_KEY: 'x', GOOGLE_REFRESH_TOKEN: 'x', GOOGLE_CLIENT_ID: 'x', GOOGLE_CLIENT_SECRET: 'x', SAV_MAILBOX: BOITE };
      const base = () => deps([1, 2].map((i) => ligne(i)), Object.fromEntries([1, 2].map((i) => [`fil${i}`, fil(`fil${i}`)])), clientFaux([fiche('suivi_info', 'livre_non_recu')]));
      const lancer = async (d: DepsJuge, nom: string) => {
        const sortie = join(dossier, nom);
        const rc = await lancerJuge(['--sortie', sortie], env, { ecrire: (c, t) => writeFileSync(c, t), journal: () => {} }, async () => ({ deps: d, fermer: async () => {} }));
        return { rc, rapport: readFileSync(sortie, 'utf8') };
      };
      const vus: unknown[] = [];
      const avec = await lancer({ ...base(), journaliserCouts: async (u) => { vus.push(u); } }, 'a.md');
      assert.equal(avec.rc, 0);
      assert.deepEqual(vus, [{ inputTokens: 2000, outputTokens: 200, cacheCreationTokens: 4000, cacheReadTokens: 6000 }]);
      const casse = await lancer({ ...base(), journaliserCouts: async () => { throw new Error('base indisponible'); } }, 'b.md');
      const sans = await lancer(base(), 'c.md');
      assert.equal(casse.rc, 0);
      assert.equal(casse.rapport, sans.rapport);
      assert.equal(sans.rc, 0);
    } finally { rmSync(dossier, { recursive: true, force: true }); }
  });
});

describe('juge de concordance : rapport', () => {
  it('aucune phrase des fixtures (cliente, équipe) ni adresse dans le fichier, ni dans stdout ; coût calculé ; en-tête fixe', async () => {
    const dossier = mkdtempSync(join(tmpdir(), 'juge-'));
    try {
      const sortie = join(dossier, 'rapport.md');
      const journal: string[] = [];
      const lignes = [1, 2, 3].map((i) => ligne(i));
      const claude = clientFaux([fiche('suivi_info', 'livre_non_recu'), fiche('indeterminable', 'indeterminable', 'basse'), fiche('livre_non_recu_procedure', 'livre_non_recu')]);
      const d = deps(lignes, Object.fromEntries([1, 2, 3].map((i) => [`fil${i}`, fil(`fil${i}`)])), claude);
      const env = Object.fromEntries(['DATABASE_URL', 'ANTHROPIC_API_KEY', 'GOOGLE_REFRESH_TOKEN', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'SAV_MAILBOX'].map((k) => [k, 'valeur-secrete-QZ']));
      const rc = await lancerJuge(['--sortie', sortie, '--max', '10'], env, { ecrire: (c, t) => writeFileSync(c, t), journal: (l) => journal.push(l) }, async () => ({ deps: d, fermer: async () => {} }));
      assert.equal(rc, 0);
      const r = readFileSync(sortie, 'utf8');
      for (const interdit of [PHRASE_CLIENTE, PHRASE_EQUIPE, 'Bonjour', CLIENTE, BOITE, 'valeur-secrete-QZ', '@']) {
        assert.ok(!r.includes(interdit), `fichier : ${interdit}`);
        assert.ok(!journal.join('\n').includes(interdit), `stdout : ${interdit}`);
      }
      assert.ok(r.includes(EN_TETE));
      assert.ok(r.startsWith(`# Concordance de la route d'ombre selon le juge\n\n${EN_TETE}`));
      const attendu = costUsd('claude-haiku-5-5', { inputTokens: 3000, outputTokens: 300, cacheCreationTokens: 6000, cacheReadTokens: 9000 });
      assert.match(r, new RegExp(`\\| 3000 \\| 6000 \\| 9000 \\| 300 \\| ${attendu.toFixed(4)} \\|`));
      assert.match(r, /3 ligne\(s\) jugée\(s\), 3 requête\(s\)/);
      assert.match(r, /taux d'indéterminable .*: 1 sur 3 \(33\.3 %\)/);
      assert.match(r, /- meme_intention : 2/);
      assert.match(r, /- non_comparable_juge : 1/);
      assert.match(journal[0]!, /^lues=3 exclues=0 jugees=3 appels=3 requetes=3 echecs=0 comparables=2$/);
    } finally {
      rmSync(dossier, { recursive: true, force: true });
    }
  });

  it('une valeur de la base qui ressemblerait à du texte est réduite à des caractères de code dans le rapport', async () => {
    const claude = clientFaux([fiche('suivi_info', 'livre_non_recu')]);
    const l = ligne(1, { motif: 'Bonjour Jean, mon adresse | 12 rue' });
    const r = rapportJuge(await evaluer(deps([l], { fil1: fil('fil1') }, claude), { max: 5 }));
    assert.ok(!r.includes('Bonjour Jean') && !r.includes('12 rue'));
  });
});

describe('juge de concordance : lancement', () => {
  const sorties = { ecrire: () => assert.fail('rien écrit'), journal: () => assert.fail('rien affiché') };
  const jamais = async (): Promise<never> => assert.fail('aucune source ouverte');

  it('sortie refusée dans le dépôt hors data/ (docs, racine), acceptée sous data/ et hors du dépôt ; refus avant toute source', async () => {
    const env = Object.fromEntries(['DATABASE_URL', 'ANTHROPIC_API_KEY', 'GOOGLE_REFRESH_TOKEN', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'SAV_MAILBOX'].map((k) => [k, 'x']));
    for (const chemin of [join(RACINE_DEPOT, 'docs', 'r.md'), join(RACINE_DEPOT, 'r.md')]) await assert.rejects(lancerJuge(['--sortie', chemin], env, sorties, jamais), /--sortie/);
    await assert.rejects(lancerJuge([], env, sorties, jamais), /--sortie/, '--sortie obligatoire');
    await assert.rejects(lancerJuge(['--sortie', join(tmpdir(), 'r.md'), '--max', '101'], env, sorties, jamais), /au-delà de 100/);
    let ouvertes = 0;
    for (const chemin of [join(RACINE_DEPOT, 'data', 'r.md'), join(tmpdir(), 'r.md')]) {
      await lancerJuge(['--sortie', chemin], env, { ecrire: () => {}, journal: () => {} }, async () => { ouvertes++; return { deps: deps([], {}, clientFaux([])), fermer: async () => {} }; });
    }
    assert.equal(ouvertes, 2);
  });

  it('variables manquantes : un message qui ne liste que leurs noms, sans aucune valeur, avant toute source', async () => {
    await assert.rejects(
      lancerJuge(['--sortie', join(tmpdir(), 'r.md')], { DATABASE_URL: 'postgres://secret-QZ', SAV_MAILBOX: 'REMPLACER_ICI' }, sorties, jamais),
      (e: Error) => /^variables manquantes : ANTHROPIC_API_KEY, GOOGLE_REFRESH_TOKEN, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, SAV_MAILBOX$/.test(e.message) && !/secret-QZ/.test(e.message),
    );
  });

  it('script réel en sous-processus, sans variables : sortie 1, noms seulement sur stderr, rien sur stdout, aucun fichier écrit', () => {
    const dossier = mkdtempSync(join(tmpdir(), 'juge-cli-'));
    try {
      const sortie = join(dossier, 'r.md');
      const r = spawnSync(process.execPath, [fileURLToPath(new URL('./juge-concordance.ts', import.meta.url)), '--sortie', sortie], { env: { PATH: process.env.PATH ?? '' }, encoding: 'utf8' });
      assert.equal(r.status, 1);
      assert.equal(r.stdout, '');
      assert.match(r.stderr, /^Erreur : variables manquantes : DATABASE_URL, ANTHROPIC_API_KEY, GOOGLE_REFRESH_TOKEN, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, SAV_MAILBOX\n$/);
      const dedans = spawnSync(process.execPath, [fileURLToPath(new URL('./juge-concordance.ts', import.meta.url)), '--sortie', join(RACINE_DEPOT, 'docs', 'r.md')], { env: { PATH: process.env.PATH ?? '' }, encoding: 'utf8' });
      assert.equal(dedans.status, 1);
      assert.match(dedans.stderr, /--sortie <chemin> exigé/);
    } finally {
      rmSync(dossier, { recursive: true, force: true });
    }
  });
});

describe('juge de concordance : simulations par rang, décisions réelles, écriture (--ecrire)', () => {
  const env = Object.fromEntries(['DATABASE_URL', 'ANTHROPIC_API_KEY', 'GOOGLE_REFRESH_TOKEN', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'SAV_MAILBOX'].map((k) => [k, 'x']));
  // Trois échanges : c1 e1 c2 e2 c3 e3, chacun avec sa phrase propre pour retrouver ce que le juge a lu.
  const filTrois = (id: string): FilGmail => ({
    id, messages: [1, 2, 3].flatMap((k) => [
      msg(`${id}-c${k}`, CLIENTE, `2026-11-1${k}T07:00:00Z`, `Bonjour, demande${k}zeta.`), msg(`${id}-e${k}`, BOITE, `2026-11-1${k}T08:00:00Z`, `Bonjour, reponse${k}omega. Cordialement.`),
    ]),
  });
  const texteEnvoye = (p: any): string => JSON.stringify(p.messages);
  const rang = (k: number, p: Partial<LigneConcordance> = {}): LigneConcordance =>
    ligne(100 + k, { filId: 'filR', rang: k, messageGmail: `filR-c${k}`, reponseEquipeGmailId: `filR-e${k}`, ...p });

  it('rang k : le juge lit la demande de ce rang et la k-ième réponse, jamais les réponses précédentes de l\'équipe', async () => {
    const claude = clientFaux([fiche('suivi_info', 'livre_non_recu')]);
    const b = await evaluer(deps([rang(1), rang(2), rang(3)], { filR: filTrois('filR') }, claude), { max: 10 });
    assert.equal(b.jugees.length, 3);
    for (const k of [1, 2, 3]) {
      const envoye = texteEnvoye(claude.params[k - 1]);
      assert.ok(envoye.includes(`reponse${k}omega`), `rang ${k} : sa réponse`);
      assert.ok(envoye.includes(`demande${k}zeta`), `rang ${k} : sa demande`);
      for (const autre of [1, 2, 3].filter((x) => x !== k)) assert.ok(!envoye.includes(`reponse${autre}omega`), `rang ${k} : pas la réponse ${autre}`);
    }
    assert.ok(!texteEnvoye(claude.params[0]).includes('demande2zeta'), 'rang 1 : pas la demande suivante');
  });

  it('un rang absent du fil lu : demande introuvable, sans appel', async () => {
    const claude = clientFaux([fiche('suivi_info', 'suivi_colis')]);
    const b = await evaluer(deps([rang(5, { reponseEquipeGmailId: 'filR-e3' })], { filR: filTrois('filR') }, claude), { max: 5 });
    assert.equal(b.exclues.demande_introuvable, 1);
    assert.equal(claude.params.length, 0);
  });

  it('décision réelle laissée à l\'équipe : la première réponse de l\'équipe après le message décidé ; sans réponse, exclue', async () => {
    const claude = clientFaux([fiche('suivi_info', 'suivi_colis')]);
    const d1 = ligne(1, { cible: { genre: 'decision', id: 1 }, rang: null, reponseEquipeGmailId: null });
    const d2 = ligne(2, { cible: { genre: 'decision', id: 2 }, rang: null, reponseEquipeGmailId: null });
    const sans: FilGmail = { id: 'fil2', messages: [msg('fil2-c', CLIENTE, '2026-11-10T07:00:00Z', 'Bonjour, mon colis.')] };
    const b = await evaluer(deps([d1, d2], { fil1: fil('fil1'), fil2: sans }, claude), { max: 5 });
    assert.equal(b.jugees.length, 1);
    assert.equal(b.exclues.sans_reponse_equipe, 1);
    assert.ok(texteEnvoye(claude.params[0]).includes(PHRASE_EQUIPE));
    assert.equal(b.jugees[0]!.reponseEquipeLe?.toISOString(), '2026-11-10T08:00:00.000Z');
  });

  it('décision réelle : un accusé automatique de la boutique n\'est jamais la réponse jugée, la vraie réponse de l\'équipe l\'est', async () => {
    const claude = clientFaux([fiche('suivi_info', 'suivi_colis')]);
    const d1 = ligne(1, { cible: { genre: 'decision', id: 1 }, rang: null, reponseEquipeGmailId: null });
    const f = fil('fil1');
    const accuse = msg('fil1-a', BOITE, '2026-11-10T07:01:00Z', 'Nous avons bien reçu votre message et notre équipe vous répondra dans les meilleurs délais. Nous nous efforçons de répondre à toutes les demandes sous 2 jours ouvrés .');
    const b = await evaluer(deps([d1], { fil1: { ...f, messages: [f.messages[0]!, accuse, f.messages[1]!] } }, claude), { max: 5 });
    assert.equal(b.jugees.length, 1);
    assert.ok(texteEnvoye(claude.params[0]).includes(PHRASE_EQUIPE));
    assert.equal(b.jugees[0]!.reponseEquipeLe?.toISOString(), '2026-11-10T08:00:00.000Z');
  });

  it('écart calculé en code et gardé sur la ligne jugée : exception laissée alors que l\'équipe a suivi un flux = automatisable ; ticket sans modèle contre suivi = ticket en trop', async () => {
    const claude = clientFaux([fiche('suivi_info', 'suivi_colis'), fiche('suivi_info', 'suivi_colis')]);
    const exc = ligne(1, { intentionA: 'suivi_colis', intentionB: 'suivi_colis' });
    const tk = ligne(2, { route: 'flux_1_A2', actions: ['F1'], intentionA: 'suivi_colis', intentionB: 'suivi_colis' });
    const b = await evaluer(deps([exc, tk], { fil1: fil('fil1'), fil2: fil('fil2') }, claude), { max: 5 });
    assert.deepEqual(b.jugees.map((x) => x.ecart), ['laisse_mais_automatisable', 'ticket_en_trop']);
  });

  it('blanc par défaut : sans --ecrire, aucune écriture même avec une dépendance d\'écriture, et les lignes déjà jugées sont rejugées', async () => {
    const claude = clientFaux([fiche('suivi_info', 'suivi_colis')]);
    const ecrites: unknown[] = [];
    const d = { ...deps([ligne(1, { jugeeParCetteVersion: true })], { fil1: fil('fil1') }, claude), ecrireConcordance: async (c: unknown) => { ecrites.push(c); } };
    const b = await evaluer(d, { max: 5 });
    assert.equal(ecrites.length, 0);
    assert.equal(b.jugees.length, 1);
    assert.equal(b.ecriture, false);
    assert.match(rapportJuge(b), /aucune écriture en base \(blanc par défaut/);
  });

  it('--ecrire : une concordance par ligne jugée (processus, intention, confiance, verdict, écart, date), les lignes déjà jugées par cette version ne sont pas rejugées', async () => {
    const claude = clientFaux([fiche('suivi_info', 'suivi_colis', 'moyenne')]);
    const ecrites: any[] = [];
    const d = { ...deps([ligne(1, { intentionA: 'suivi_colis', intentionB: 'suivi_colis' }), ligne(2, { jugeeParCetteVersion: true })], { fil1: fil('fil1'), fil2: fil('fil2') }, claude),
      versionJuge: 'juge-test', ecrireConcordance: async (c: any) => { ecrites.push(c); } };
    const b = await evaluer(d, { max: 5, ecrire: true });
    assert.equal(claude.params.length, 1);
    assert.equal(b.exclues.deja_jugee, 1);
    assert.deepEqual(ecrites, [{
      cible: { genre: 'simulation', id: 1 }, versionJuge: 'juge-test', processusEquipe: 'suivi_info', intentionTraitee: 'suivi_colis', confiance: 'moyenne', verdictJuge: 'meme_intention',
      ecart: 'laisse_mais_automatisable', reponseEquipeLe: new Date('2026-11-10T08:00:00Z'),
      v2: { codeEquipe: 'T13', gestesEquipe: [], substantielle: true, theme: 'sans_objet', issueEquipe: 'information', issueService: 'laisser', gravite: 'laisse', causeGravite: 'automatisation_manquee' },
    }]);
    assert.equal(b.ecrites, 1);
  });

  it('--ecrire : un appel du juge en échec n\'écrit rien (retenté plus tard) ; un refus de la base est compté et fait sortir en 1 ; stdout : compteurs', async () => {
    const echec = { messages: { create: async () => { throw new Error('panne'); } } };
    const ecrites: unknown[] = [];
    const d1 = { ...deps([ligne(1)], { fil1: fil('fil1') }, clientFaux([])), juger: (e: any, o?: any) => juger(echec as any, e, o), ecrireConcordance: async (c: unknown) => { ecrites.push(c); } };
    const b1 = await evaluer(d1, { max: 5, ecrire: true });
    assert.equal(b1.echecs, 1);
    assert.equal(ecrites.length, 0);
    const dossier = mkdtempSync(join(tmpdir(), 'juge-ecrire-'));
    try {
      const journal: string[] = [];
      const d2 = { ...deps([ligne(1)], { fil1: fil('fil1') }, clientFaux([fiche('suivi_info', 'suivi_colis')])), ecrireConcordance: async () => { throw new Error('contrainte'); } };
      const rc = await lancerJuge(['--sortie', join(dossier, 'r.md'), '--ecrire'], env, { ecrire: (c, t) => writeFileSync(c, t), journal: (l) => journal.push(l) }, async () => ({ deps: d2, fermer: async () => {} }));
      assert.equal(rc, 1);
      assert.match(journal[0]!, / ecrites=0 ecritures_echouees=1$/);
      assert.ok(!readFileSync(join(dossier, 'r.md'), 'utf8').includes('contrainte'));
    } finally {
      rmSync(dossier, { recursive: true, force: true });
    }
  });

  // Revue logique, constat 4 : nos propres envois ne rendent pas le fil humain ; une décision réelle peut porter sur c2, après un envoi du service.
  it('décision réelle sur un message postérieur à un envoi du service : le juge lit la demande qui se termine au message décidé (c2), pas la première', async () => {
    const claude = clientFaux([fiche('annulation', 'annulation')]);
    const envoi = { ...msg('filD-e1', BOITE, '2026-11-10T08:00:00Z', 'Bonjour, ENVOI_SERVICE suivi. Cordialement.'), labelIds: ['SENT'] };
    const f: FilGmail = { id: 'filD', messages: [
      msg('filD-c1', CLIENTE, '2026-11-10T07:00:00Z', 'Bonjour, DEMANDE_UN ou est mon colis.'), envoi,
      msg('filD-c2', CLIENTE, '2026-11-10T09:00:00Z', 'Bonjour, DEMANDE_DEUX je veux annuler.'), msg('filD-e2', BOITE, '2026-11-10T10:00:00Z', 'Bonjour, REPONSE_EQUIPE annulation faite. Cordialement.'),
    ] };
    const d = ligne(7, { cible: { genre: 'decision', id: 7 }, filId: 'filD', rang: null, messageGmail: 'filD-c2', reponseEquipeGmailId: null });
    const b = await evaluer(deps([d], { filD: f }, claude), { max: 5 });
    assert.equal(b.jugees.length, 1);
    const envoye = texteEnvoye(claude.params[0]);
    assert.ok(envoye.includes('DEMANDE_DEUX') && envoye.includes('REPONSE_EQUIPE'), 'la demande décidée et sa réponse');
    assert.ok(!envoye.includes('DEMANDE_UN'), 'jamais la première demande');
    assert.equal(b.jugees[0]!.ligne.memeMessage, true);
  });

  // Revue logique, constat 5 : avec --ecrire, la comparaison couvre toute la base (relue après les écritures) ; sans, elle le dit.
  it('rapport complet : avec --ecrire, comparaison relue en base (lignes déjà jugées comprises) ; sans --ecrire, limitée à l\'exécution et dit', async () => {
    const dossier = mkdtempSync(join(tmpdir(), 'juge-base-'));
    try {
      const sortie = join(dossier, 'r.md');
      const ancienne = {
        cible: { genre: 'simulation' as const, id: 42 }, filId: 'filX', dossierId: 42, flux: 'flux_3', route: 'exception', codeMessage: null, actions: [], regle: 'R77', motif: 'm', version: 'v-ombre', rang: 1,
        le: new Date('2026-11-01T10:00:00Z'), avis: [], concordance: { ecart: 'autre_reponse' as const, processusEquipe: 'suivi_info', verdictJuge: 'meme_processus', versionJuge: 'j' },
      };
      let relue = 0;
      const d = { ...deps([ligne(1), ligne(42, { jugeeParCetteVersion: true })], { fil1: fil('fil1') }, clientFaux([fiche('suivi_info', 'suivi_colis')])),
        ecrireConcordance: async () => {}, lignesMesure: async () => { relue++; return [ancienne]; } };
      assert.equal(await lancerJuge(['--sortie', sortie, '--ecrire'], env, { ecrire: (c, t) => writeFileSync(c, t), journal: () => {} }, async () => ({ deps: d, fermer: async () => {} })), 0);
      assert.equal(relue, 1);
      const r = readFileSync(sortie, 'utf8');
      assert.match(r, /autre_reponse : laisser, règle R77 : 1/, 'la ligne jugée par une exécution précédente est dans le comparatif');
      assert.match(r, /toutes les lignes jugées en base/);
      assert.equal(await lancerJuge(['--sortie', sortie], env, { ecrire: (c, t) => writeFileSync(c, t), journal: () => {} }, async () => ({ deps: d, fermer: async () => {} })), 0);
      const r2 = readFileSync(sortie, 'utf8');
      assert.equal(relue, 1, 'sans --ecrire : pas de relecture');
      assert.match(r2, /ne couvre que les lignes jugées par cette exécution/);
    } finally {
      rmSync(dossier, { recursive: true, force: true });
    }
  });

  it('rapport complet : la comparaison (écarts par flux, type de réponse et règle) suit le détail du juge, en codes', async () => {
    const claude = clientFaux([fiche('suivi_info', 'suivi_colis')]);
    const dossier = mkdtempSync(join(tmpdir(), 'juge-comparaison-'));
    try {
      const sortie = join(dossier, 'r.md');
      const d = deps([ligne(1, { intentionA: 'suivi_colis', intentionB: 'suivi_colis' })], { fil1: fil('fil1') }, claude);
      assert.equal(await lancerJuge(['--sortie', sortie], env, { ecrire: (c, t) => writeFileSync(c, t), journal: () => {} }, async () => ({ deps: d, fermer: async () => {} })), 0);
      const r = readFileSync(sortie, 'utf8');
      assert.match(r, /# Comparaison de ce que le service aurait fait et de ce que l'équipe a fait/);
      assert.match(r, /\| laisser \| 1 \| 1 \| 0 \|/, 'type de réponse « laisser », écart non concordant');
      assert.match(r, /laisse_mais_automatisable : laisser, règle R9 : 1/);
      assert.match(r, /\| simulation 1 \| 1 \| laisse_mais_automatisable \|/);
      for (const interdit of [PHRASE_CLIENTE, PHRASE_EQUIPE, CLIENTE, BOITE]) assert.ok(!r.includes(interdit), interdit);
    } finally {
      rmSync(dossier, { recursive: true, force: true });
    }
  });
});

describe('juge v2 : code de l\'équipe, gravité, version (H12 e, lot J1e)', () => {
  // Flux manquants (2026-11-23) : onze codes nouveaux de plus (T86, T91 à T96, T98 à T101) ; questions produit (2026-11-23) : neuf de plus (T120 à T128) ; argent : sept de plus (T110 à T116).
  it('CODES_EQUIPE : 141 réponses à la cliente (T140 à T143 depuis le 2026-11-24, T150 depuis le 2026-11-26, T160 à T165 et T170 depuis le 2026-12-01, T180 à T187 depuis le 2026-12-02, T190 à T194 depuis le 2026-12-23, T200 depuis le 2026-12-28) ; T14 et T18 présents ; T17 et les tickets F1 à F7 absents', () => {
    assert.equal(CODES_EQUIPE.length, 141); // SUIVI-SANS-LIEN-1202 (2026-12-02) : T184 à T187
    for (const c of ['T14', 'T18', 'T1', 'T22']) assert.ok((CODES_EQUIPE as readonly string[]).includes(c), c);
    for (const c of ['T17', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7']) assert.ok(!(CODES_EQUIPE as readonly string[]).includes(c), c);
    assert.ok(CODES_EQUIPE.every((c) => CODES_MODELE.includes(c)));
  });
  it('textes réels du dépôt : le premier bloc de chaque code rend un code (le sien ou un texte au bloc identique) ; version portée par le modèle et stable', async () => {
    const lire = async (code: (typeof CODES_EQUIPE)[number]) => lireMd(fichierDuModele(code));
    const { gabarits, versionJuge } = await gabaritsEtVersion(lire);
    assert.match(versionJuge, /^claude-[a-z0-9-]+\+v2-[0-9a-f]{12}$/);
    assert.equal((await gabaritsEtVersion(lire)).versionJuge, versionJuge);
    let siens = 0;
    for (const code of CODES_EQUIPE) {
      const bloc = codeBlocks(await lire(code))[0];
      if (bloc === undefined) continue;
      const rendu = codeDeReponse(bloc, gabarits);
      assert.notEqual(rendu, 'aucun', code);
      if (rendu === code) siens++;
    }
    assert.ok(siens >= 70, `codes reconnus comme eux-mêmes : ${siens}`);
    // Un texte modifié change la version (rejuge le stock).
    const autre = await gabaritsEtVersion(async (c) => (c === 'T1' ? `${await lire(c)}\n` : lire(c)));
    assert.notEqual(autre.versionJuge, versionJuge);
  });
  it('version : la source de la table de gravité, du code de l\'équipe et des lignes à juger entre dans la version (un fichier changé rejuge le stock)', async () => {
    const lire = async (code: (typeof CODES_EQUIPE)[number]) => lireMd(fichierDuModele(code));
    assert.deepEqual([...SOURCES_VERSION_JUGE], ['store/gravite.ts', 'eval/team-label.ts', 'store/simulations.ts', 'core/juge-concordance.ts', 'store/ecarts.ts', 'scripts/juge-concordance.ts']);
    const copie = mkdtempSync(join(tmpdir(), 'juge-version-'));
    try {
      for (const f of SOURCES_VERSION_JUGE) {
        mkdirSync(join(copie, dirname(f)), { recursive: true });
        writeFileSync(join(copie, f), readFileSync(join(RACINE_DEPOT, f)));
      }
      const v = (await gabaritsEtVersion(lire, copie)).versionJuge;
      assert.equal((await gabaritsEtVersion(lire)).versionJuge, v, 'même contenu, même version');
      for (const f of SOURCES_VERSION_JUGE) {
        const avant = readFileSync(join(copie, f), 'utf8');
        writeFileSync(join(copie, f), `${avant}\n// changé\n`);
        assert.notEqual((await gabaritsEtVersion(lire, copie)).versionJuge, v, f);
        writeFileSync(join(copie, f), avant);
      }
      assert.equal((await gabaritsEtVersion(lire, copie)).versionJuge, v);
    } finally {
      rmSync(copie, { recursive: true, force: true });
    }
  });
  it('évaluer : code de l\'équipe, issues et gravité calculés en code ; rapport par gravité et cause, sans texte', async () => {
    const claude = clientFaux([fiche('suivi_info', 'suivi_colis')]);
    const d = deps([ligne(1, { intentionA: 'suivi_colis', intentionB: 'suivi_colis' })], { fil1: fil('fil1') }, claude);
    const b = await evaluer(d, { max: 5 });
    assert.deepEqual([b.jugees[0]!.codeEquipe, b.jugees[0]!.issueService, b.jugees[0]!.issueEquipe, b.jugees[0]!.gravite], ['T13', 'laisser', 'information', { gravite: 'laisse', cause: 'automatisation_manquee' }]);
    const r = rapportComplet(b, new Date('2026-11-21T10:00:00Z'), null, d.versionJuge);
    assert.match(r, /## Gravité selon le code/);
    assert.match(r, /- laisse \/ automatisation_manquee : 1/);
    assert.ok(!r.includes(PHRASE_EQUIPE) && !r.includes(PHRASE_CLIENTE));
  });
});


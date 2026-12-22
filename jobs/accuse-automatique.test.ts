// Accusé de réception automatique de la boutique (directive de Simon, 2026-11-23) : il n'est PAS une réponse de l'équipe. Chemins réels : analyserFil,
// couperAvantReponse, rangsDuFil (ombre), auteurDuDernierMessage, controlerFilManuel (envoi manuel) ; l'envoi planifié du passage est prouvé dans
// jobs/actions.test.ts (« accusé automatique »). Gardes inchangées : une réponse automatique venue de l'extérieur, un rebond, notre propre adresse.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import { hacherDemandeur } from '../store/db.ts';
import { ACCUSES_PAR_DEFAUT, analyserFil, auteurDuDernierMessage, couperAvantReponse, deLEquipe, estAccuseAutomatique, nosEnvois, porteAccuse } from './entree.ts';
import { messagesApresGeste } from './actions.ts';
import { controlerFilManuel } from './envoi-manuel.ts';
import { rangsDuFil } from './ombre-rangs.ts';
import { filAffiche } from '../application/lib/lecture-directe.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const BOITE = 'sav@browx.example';
const CLIENTE = 'cliente@exemple.test';
// Texte réel de l'accusé (forme, sans donnée personnelle) : les deux phrases exactes, l'espace avant le point comprise.
const P1 = 'Nous avons bien reçu votre message et notre équipe vous répondra dans les meilleurs délais';
const P2 = 'Nous nous efforçons de répondre à toutes les demandes sous 2 jours ouvrés';
const ACCUSE = `Bonjour,\n${P1}.\n${P2} .\nNotre service client est joignable du lundi au vendredi, de 9 h à 17 h (hors jours fériés).\nSuivez votre commande sur notre site.`;
let n = 0;
const msg = (id: string, de: string, p: Partial<MessageGmail> = {}): MessageGmail => ({
  id, labelIds: [], date: Date.parse('2026-11-10T07:00:00Z') + ++n * 3_600_000, entetes: { 'message-id': `<${id}@exemple.test>` }, de: { nom: 'X', adresse: de },
  repondreA: null, a: [{ nom: '', adresse: CLIENTE }], objet: 'Ma commande', texte: `Bonjour, où est ma commande ? ${id}`, piecesJointes: false, ...p,
});
const c = (id: string, p: Partial<MessageGmail> = {}) => msg(id, CLIENTE, p);
const e = (id: string, p: Partial<MessageGmail> = {}) => msg(id, BOITE, { labelIds: ['SENT'], texte: `Bonjour, votre colis est parti. ${id}`, ...p });
const accuse = (id: string, texte = ACCUSE) => e(id, { texte });
const fil = (...messages: MessageGmail[]): FilGmail => ({ id: 'f1', messages });

describe('estAccuseAutomatique : texte exact de l\'accusé, toutes les phrases exigées, pliées sans séparateur', () => {
  it('les phrases par défaut sont les deux phrases exactes de l\'accusé', () => {
    assert.deepEqual(ACCUSES_PAR_DEFAUT, [P1, P2]);
  });
  for (const [libelle, texte] of [
    ['texte réel', ACCUSE],
    ['espaces fines et insécables', ACCUSE.replace(/ /g, (x, i: number) => (i % 3 === 0 ? '\u00a0' : i % 3 === 1 ? '\u202f' : x))],
    ['casse et accents perdus', ACCUSE.toUpperCase().normalize('NFKD').replace(/\p{M}/gu, '')],
  ] as const) {
    it(`reconnu : ${libelle}`, () => assert.equal(estAccuseAutomatique(e('a', { texte }), BOITE), true));
  }
  it('une seule phrase ne suffit pas (mesure du 2026-11-23 : une phrase seule marquait à tort des réponses humaines)', () => {
    assert.equal(estAccuseAutomatique(e('a', { texte: `Bonjour, ${P2}. Votre colis est parti.` }), BOITE), false);
    assert.equal(estAccuseAutomatique(e('a', { texte: `Bonjour, ${P1}.` }), BOITE), false);
  });
  it('reconnu par le seul en-tête de réponse automatique, sans aucune phrase (les 144 accusés réels mesurés)', () => {
    const m = e('a', { texte: 'Merci pour votre message.', entetes: { 'message-id': '<a@exemple.test>', 'auto-submitted': 'auto-replied' } });
    assert.equal(estAccuseAutomatique(m, BOITE), true);
    assert.equal(estAccuseAutomatique(m, BOITE, []), true, 'même sans aucune phrase réglée');
  });
  it('réponse humaine dont la signature porte les horaires : reste l\'équipe, le fil gèle', () => {
    const m = e('e1', { texte: 'Bonjour, votre colis est reparti ce matin.\n\nCindy\nService client du lundi au vendredi, de 9 h à 17 h.' });
    assert.equal(estAccuseAutomatique(m, BOITE), false);
    const a = analyserFil(fil(c('c1'), m), BOITE);
    assert.equal(a.type === 'retenu' && a.fil.humain, true);
  });
  it('aucune phrase : pas un accusé (vraie réponse de l\'équipe)', () => {
    assert.equal(estAccuseAutomatique(e('a', { texte: 'Bonjour, votre colis arrive demain.' }), BOITE), false);
  });
  it('une vraie réponse de l\'équipe qui CITE l\'accusé reste l\'équipe (citations retirées avant la lecture)', () => {
    const cite = `Bonjour, votre colis est reparti ce matin.\nCindy\n\nLe mar. 10 nov. 2026 à 09:00, SAV <${BOITE}> a écrit :\n${ACCUSE.split('\n').map((l) => `> ${l}`).join('\n')}`;
    const m = e('e1', { texte: cite });
    assert.equal(estAccuseAutomatique(m, BOITE), false);
    assert.equal(deLEquipe(m, BOITE), true);
  });
  it('venu de l\'extérieur avec les mêmes phrases : jamais un accusé de notre côté (notre adresse exigée)', () => {
    assert.equal(estAccuseAutomatique(c('x', { texte: ACCUSE }), BOITE), false);
  });
  it('un brouillon n\'en est jamais un', () => {
    assert.equal(estAccuseAutomatique(e('d', { texte: ACCUSE, labelIds: ['DRAFT'] }), BOITE), false);
  });
});

describe('analyserFil : l\'accusé ne gèle pas, ne compte pas, n\'est pas une demande', () => {
  it('cliente puis accusé : retenu, pas humain, aucun message sortant, dernier message = celui de la cliente', () => {
    const a = analyserFil(fil(c('c1'), accuse('a1')), BOITE);
    assert.equal(a.type, 'retenu');
    if (a.type !== 'retenu') return;
    assert.deepEqual([a.fil.humain, a.fil.messagesSortants, a.fil.dernierMessage, a.fil.canal], [false, 0, 'c1', 'email']);
  });
  it('mutant témoin : avec une liste vide, le même fil est gelé (humain) : la phrase est bien ce qui décide', () => {
    const a = analyserFil(fil(c('c1'), accuse('a1')), BOITE, undefined, []);
    assert.equal(a.type === 'retenu' && a.fil.humain, true);
  });
  it('une vraie réponse de l\'équipe gèle toujours', () => {
    const a = analyserFil(fil(c('c1'), accuse('a1'), e('e1')), BOITE);
    assert.equal(a.type === 'retenu' && a.fil.humain, true);
  });
  it('réponse automatique EXTÉRIEURE (en-tête) portant la phrase : écartée, jamais une demande', () => {
    const auto = c('x1', { texte: ACCUSE, entetes: { 'auto-submitted': 'auto-replied' } });
    assert.deepEqual(analyserFil(fil(auto), BOITE), { type: 'ecarte', raison: 'reponse_automatique' });
  });
  it('notre propre adresse seule (accusé seul) : écarté propre_adresse', () => {
    assert.deepEqual(analyserFil(fil(accuse('a1')), BOITE), { type: 'ecarte', raison: 'propre_adresse' });
  });
  it('un de NOS envois dont le texte porte les phrases de l\'accusé reste notre envoi : compté sortant, borne de l\'unité intacte, jamais un accusé', () => {
    const notre = e('n1', { texte: `Votre colis est parti. ${P1}. ${P2}.`, entetes: { 'message-id': '<n1@browx.example>' } });
    const a = analyserFil(fil(c('c1'), notre, c('c2')), BOITE, nosEnvois({ messageIds: ['<n1@browx.example>'], gmailIds: [] }));
    assert.equal(a.type, 'retenu');
    if (a.type !== 'retenu') return;
    assert.deepEqual([a.fil.messagesSortants, a.fil.canal, a.fil.dernierMessage, a.fil.messages.length, a.fil.humain], [1, 'reponse_dans_fil', 'c2', 1, false]);
  });
  it('auteur du dernier message : l\'accusé n\'est pas un message, la cliente reste l\'autrice', () => {
    const c1 = c('c1');
    assert.deepEqual(auteurDuDernierMessage(fil(c1, accuse('a1')), BOITE, nosEnvois(null)), { auteur: 'cliente', le: new Date(c1.date) });
  });
});

describe('rejeu et ombre : la comparaison se fait contre la vraie réponse de l\'équipe', () => {
  it('couperAvantReponse coupe avant la vraie réponse, pas avant l\'accusé', () => {
    assert.deepEqual(couperAvantReponse(fil(c('c1'), accuse('a1'), e('e1')), BOITE).messages.map((m) => m.id), ['c1', 'a1']);
  });
  it('c1, accusé, e1, c2, accusé, e2 : deux rangs, réponses e1 et e2 ; aucun rang né de l\'accusé', () => {
    const { rangs } = rangsDuFil(fil(c('c1'), accuse('a1'), e('e1'), c('c2'), accuse('a2'), e('e2')), BOITE);
    assert.deepEqual(rangs.map((r) => r.reponseId), ['e1', 'e2']);
    assert.deepEqual(rangs[1]!.fil.messages.map((m) => m.id), ['c2']); // ni accusé ni réponse de l'équipe dans le fil lu
  });
  it('mutant témoin : avec une liste vide, l\'accusé devient la réponse du rang 1', () => {
    const { rangs } = rangsDuFil(fil(c('c1'), accuse('a1'), e('e1'), c('c2'), e('e2')), BOITE, []);
    assert.equal(rangs[0]!.reponseId, 'a1');
  });
  it('accusé seul après la cliente : rang 1 sans réponse (le service travaille, aucune réponse de l\'équipe)', () => {
    const { rangs } = rangsDuFil(fil(c('c1'), accuse('a1')), BOITE);
    assert.deepEqual(rangs.map((r) => [r.rang, r.reponseId]), [[1, null]]);
  });
});

describe('envoi manuel : l\'annulation nouveau_message n\'est ni déclenchée ni masquée par un accusé', () => {
  const hache = hacherDemandeur(CLIENTE)!;
  it('un accusé arrivé après le message ne refuse pas', () => {
    const r = controlerFilManuel(fil(c('c1'), accuse('a1')), BOITE, nosEnvois(null), hache, 'c1');
    assert.equal(r.ok, true, JSON.stringify(r));
  });
  it('une vraie réponse de l\'équipe refuse (nouveau_message)', () => {
    assert.deepEqual(controlerFilManuel(fil(c('c1'), e('e1')), BOITE, nosEnvois(null), hache, 'c1'), { ok: false, raison: 'nouveau_message' });
  });
  it('un nouveau message de la cliente APRÈS un accusé refuse toujours (non masqué)', () => {
    assert.deepEqual(controlerFilManuel(fil(c('c1'), accuse('a1'), c('c2')), BOITE, nosEnvois(null), hache, 'c1'), { ok: false, raison: 'nouveau_message' });
  });
});

describe('geste confirmé relu : un accusé n\'arrête rien', () => {
  it('accusé seul après : ni message de la cliente, ni réponse de l\'équipe ; vrais messages : chacun compté', () => {
    assert.deepEqual(messagesApresGeste([accuse('a1')], BOITE), { messageClienteApres: false, reponseEquipeApres: false });
    assert.deepEqual(messagesApresGeste([accuse('a1'), e('e1')], BOITE), { messageClienteApres: false, reponseEquipeApres: true });
    assert.deepEqual(messagesApresGeste([accuse('a1'), c('c2')], BOITE), { messageClienteApres: true, reponseEquipeApres: false });
    assert.deepEqual(messagesApresGeste(null, BOITE), { messageClienteApres: true, reponseEquipeApres: false });
  });
});

describe('porteAccuse : le contenu seul, sans dire de quel côté il vient (ACCUSE-AUTOMATIQUE-1222)', () => {
  it('en-tête automatique ou texte exact ; un brouillon et une vraie réponse n\'en sont pas', () => {
    assert.equal(porteAccuse(accuse('p1')), true);
    assert.equal(porteAccuse(e('p2', { entetes: { 'auto-submitted': 'auto-replied' } })), true);
    assert.equal(porteAccuse(e('p3')), false);
    assert.equal(porteAccuse(e('p4', { texte: ACCUSE, labelIds: ['DRAFT'] })), false);
  });
  it('venu de l\'extérieur : le contenu est reconnu, mais ce n\'est pas notre accusé', () => {
    const m = c('p5', { entetes: { 'auto-submitted': 'auto-replied' } });
    assert.equal(porteAccuse(m), true);
    assert.equal(estAccuseAutomatique(m, BOITE), false);
  });
  it('affichage : le message porte « automatique », les autres non', () => {
    const [a, b] = filAffiche(fil(accuse('p6'), e('p7'))).messages;
    assert.equal(a!.automatique, true);
    assert.equal('automatique' in b!, false);
  });
});

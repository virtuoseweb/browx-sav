// Regroupement d'un dossier en conversation (node --test, lancé par `npm test` dans application/) : aucun élément perdu ni doublé, effets
// rattachés à leur décision, un tour par message même redécidé, heures du rail jamais en recul, notre réponse rattachée à son envoi.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ElementChronologie } from '../../store/vue-client.ts';
import { apercuMessage, conversation, estLong, exceptionsATraiter, heuresDuRail, libelleMessageSeul } from './conversation.ts';
import type { Entree, Etape, MessageLu, Tour } from './conversation.ts';

const t = (h: number, s = 0) => new Date(Date.UTC(2026, 10, 7, h, 0, s));
const dec = (id: number, h: number, messageGmail: string, route = 'flux_1_A2', urgente = false): ElementChronologie => ({
  genre: 'decision', le: t(h), id, filId: 'f1', messageGmail, intentionA: 'suivi_colis', intentionB: 'suivi_colis', route,
  routeAujourdhui: route, motif: 'colisee_en_attente', regle: '§4', urgente, codeMessage: 'T1', modele: 'client-colisee-en-attente', langue: 'fr',
});
const envoi = (id: number, h: number, decisionId: number, statut = 'envoye'): ElementChronologie => ({
  genre: 'envoi', le: t(h), id, decisionId, filId: 'f1', codeMessage: 'T1', modele: 'client-colisee-en-attente', statut, detail: null,
});
const ticket = (id: number, h: number, decisionId: number): ElementChronologie => ({
  genre: 'ticket', le: t(h), id, decisionId, commande: '#15400', codeAction: 'F1', statut: 'cree', detail: null, ticketFuturlog: '106700',
});
const brouillon = (id: number, h: number, decisionId: number): ElementChronologie => ({
  genre: 'brouillon', le: t(h), id, decisionId, filId: 'f1', codeMessage: 'T7', modele: 'client-livre-non-recu', statut: 'cree', detail: null,
});
const alerte = (id: number, h: number): ElementChronologie => ({ genre: 'alerte', le: t(h), id, type: 'disjoncteur_ouvert', flux: 'flux_1', detail: 'x' });
const manuel = (id: number, h: number, statut = 'planifie'): ElementChronologie => ({
  genre: 'envoi_manuel', le: t(h), id, filId: 'f1', messageGmail: 'm2', auteur: 'equipe@example.test', statut, detail: null, annulePar: null,
});
const BOITE = 'sav@example.test';
const msg = (id: string, h: number, de = 'cliente@example.test', s = 0, brouillon = false): MessageLu => ({ id, date: t(h, s).getTime(), filId: 'f1', adresse: de, brouillon });

const estTour = (e: Entree<MessageLu>): e is Tour<MessageLu> => e.genre === 'tour';
// Chaque élément de la chronologie et chaque message lu, à plat, dans l'ordre du rendu.
function aplatir(es: Entree<MessageLu>[]): string[] {
  const etape = (x: Etape<MessageLu>): string[] => (x.genre === 'decision' ? [`decision:${x.decision.id}`]
    : x.genre === 'message' ? [`message:${x.message.id}`]
    : [`${x.element.genre}:${x.element.id}`, ...(x.message ? [`message:${x.message.id}`] : [])]);
  return es.flatMap((e) => (estTour(e) ? [...(e.message ? [`message:${e.message.id}`] : []), ...e.etapes.flatMap(etape)] : etape(e)));
}
const monotone = (es: Entree<MessageLu>[]) => {
  const h = heuresDuRail(es).map((d) => d.getTime());
  return h.every((x, i) => i === 0 || x >= h[i - 1]!);
};

describe('conversation d\'un dossier', () => {
  const chrono = [dec(1, 0, 'm1'), envoi(5, 2, 1), ticket(2, 20, 1), dec(2, 50, 'm2'), alerte(8, 52), manuel(7, 70), brouillon(3, 71, 2)];

  it('deux tours : chaque décision avec son message et ses effets ; alerte et envoi manuel dans le tour, à leur heure', () => {
    const es = conversation(chrono, [msg('m1', -1), msg('m2', 49)]);
    assert.deepEqual(es.map((e) => e.genre), ['tour', 'tour']);
    assert.deepEqual(aplatir(es), ['message:m1', 'decision:1', 'envoi:5', 'ticket:2', 'message:m2', 'decision:2', 'alerte:8', 'envoi_manuel:7', 'brouillon:3']);
  });

  it('aucun élément perdu ni doublé, avec ou sans Gmail, notre réponse rattachée comptée une fois', () => {
    const lus = [msg('m1', -1), msg('m2', 49), msg('m9', 30), msg('r1', 2, BOITE, 3)];
    const attendu = [...chrono.map((e) => `${e.genre}:${e.id}`), 'message:m1', 'message:m2', 'message:m9', 'message:r1'].sort();
    assert.deepEqual(aplatir(conversation(chrono, lus, BOITE)).sort(), attendu);
    assert.deepEqual(aplatir(conversation(chrono, null)).sort(), chrono.map((e) => `${e.genre}:${e.id}`).sort());
  });

  it('un message redécidé (relance du flux) : chaque décision suivie de ses propres effets, à leur heure', () => {
    const es = conversation([dec(1, 0, 'm1'), ticket(2, 1, 1), dec(4, 6, 'm1'), envoi(5, 7, 4)], [msg('m1', -1)]);
    assert.equal(es.length, 1);
    const tour = es[0]!;
    assert.ok(estTour(tour));
    assert.deepEqual(aplatir(es), ['message:m1', 'decision:1', 'ticket:2', 'decision:4', 'envoi:5']);
    assert.deepEqual(tour.etapes.map((x) => (x.genre === 'decision' ? x.relance : x.genre === 'element' ? x.origine : null)), [false, null, true, null]);
    assert.ok(monotone(es));
  });

  it('un effet de la première décision venu après la relance reste à son heure et nomme sa décision d\'origine', () => {
    const es = conversation([dec(1, 0, 'm1'), dec(4, 6, 'm1'), envoi(5, 7, 4), ticket(2, 8, 1)], [msg('m1', -1)]);
    assert.deepEqual(aplatir(es), ['message:m1', 'decision:1', 'decision:4', 'envoi:5', 'ticket:2']);
    const ticketEtape = (es[0] as Tour<MessageLu>).etapes.at(-1)!;
    assert.ok(ticketEtape.genre === 'element');
    assert.deepEqual(ticketEtape.origine, t(0));
    assert.ok(monotone(es));
  });

  it('un effet dont la décision n\'est pas lue (rejeu écarté) entre dans le tour qui le précède, à son heure', () => {
    const es = conversation([dec(1, 0, 'm1'), envoi(6, 10, 99)], null);
    assert.equal(es.length, 1);
    const x = (es[0] as Tour<MessageLu>).etapes[1]!;
    assert.ok(x.genre === 'element' && !x.rattache && x.element.id === 6);
  });

  it('le message reçu porte son heure Gmail ; l\'équipe qui répond dans Gmail avant la décision reste entre les deux (8 h, 9 h, 10 h)', () => {
    const es = conversation([dec(1, 10, 'm1')], [msg('m1', 8), msg('e1', 9, BOITE)], BOITE);
    assert.equal(es.length, 1);
    const tour = es[0] as Tour<MessageLu>;
    assert.deepEqual(tour.recu, t(8));
    assert.deepEqual(aplatir(es), ['message:m1', 'message:e1', 'decision:1']);
    assert.deepEqual(heuresDuRail(es), [t(8), t(9), t(10)]);
  });

  it('sans Gmail, le message reçu n\'a pas d\'heure : le rail commence à la décision', () => {
    const es = conversation([dec(1, 10, 'm1')], null);
    assert.equal((es[0] as Tour<MessageLu>).recu, null);
    assert.deepEqual(heuresDuRail(es), [t(10)]);
  });

  it('le message de la boîte SAV est rattaché à l\'envoi le plus proche du même fil, même écrit 2 s avant l\'heure notée en base', () => {
    const chronoEnvoi = [dec(1, 20, 'm1'), envoi(5, 22, 1), ticket(1, 43, 1), dec(2, 91, 'm3', 'exception', true)];
    const lus = [msg('m1', 19), { ...msg('r1', 21), date: t(22).getTime() - 2000, adresse: 'SAV@example.test' }, msg('m3', 90)];
    const es = conversation(chronoEnvoi, lus, BOITE);
    assert.deepEqual(aplatir(es), ['message:m1', 'decision:1', 'envoi:5', 'message:r1', 'ticket:1', 'message:m3', 'decision:2']);
    const reponse = (es[0] as Tour<MessageLu>).etapes.find((x) => x.genre === 'element' && x.element.genre === 'envoi');
    assert.equal(reponse?.genre === 'element' ? reponse.message?.id : null, 'r1');
    assert.ok(monotone(es));
  });

  it('un message de l\'équipe envoyé (envoi manuel) reçoit aussi son corps ; un brouillon de la boîte ne se rattache jamais', () => {
    const c = [dec(2, 50, 'm2'), manuel(7, 70, 'envoye')];
    const es = conversation(c, [msg('m2', 49), msg('b1', 69, BOITE, 0, true), msg('r2', 70, BOITE, 1)], BOITE);
    assert.deepEqual(aplatir(es), ['message:m2', 'decision:2', 'message:b1', 'envoi_manuel:7', 'message:r2']);
    const e = (es[0] as Tour<MessageLu>).etapes.find((x) => x.genre === 'element');
    assert.equal(e?.genre === 'element' ? e.message?.id : null, 'r2');
  });

  it('heures du rail jamais en recul, sur un dossier complet', () => {
    const c = [...chrono, envoi(9, 3, 1)];
    assert.ok(monotone(conversation(c, [msg('m1', -1), msg('m2', 49), msg('r1', 3, BOITE), msg('x', 60, BOITE)], BOITE)));
    assert.ok(monotone(conversation(c, null)));
  });
});

describe('message sans décision', () => {
  it('un brouillon de la boîte SAV n\'est jamais lu comme envoyé', () => {
    assert.deepEqual(libelleMessageSeul({ adresse: BOITE, brouillon: true }, BOITE), { noeud: 'systeme', libelle: 'Brouillon Gmail, non envoyé' });
    assert.equal(libelleMessageSeul({ adresse: BOITE, brouillon: false }, BOITE).noeud, 'humain');
    assert.equal(libelleMessageSeul({ adresse: 'cliente@example.test', brouillon: false }, BOITE).noeud, 'message');
  });
});

const decJour = (id: number, h: number, route: string, routeAujourdhui: string, urgente = false): ElementChronologie => ({ ...dec(id, h, `m${id}`, route, urgente), routeAujourdhui } as ElementChronologie);
const un = (id: number, h: number, urgente = false) => ({ id, le: t(h), urgente });

describe('exceptions à traiter (en-tête du dossier)', () => {
  it('chaque décision du jour en exception sans suite : une entrée, urgente si la décision l\'est', () => {
    assert.deepEqual(exceptionsATraiter([dec(1, 0, 'm1'), envoi(5, 1, 1), dec(2, 5, 'm2', 'exception', true)]), [un(2, 5, true)]);
    assert.deepEqual(exceptionsATraiter([dec(2, 5, 'm2', 'exception'), manuel(7, 6)]), []);
    assert.deepEqual(exceptionsATraiter([dec(2, 5, 'm2', 'exception'), manuel(7, 6, 'annule')]), [un(2, 5)]);
    assert.deepEqual(exceptionsATraiter([dec(2, 5, 'm2')]), []);
  });

  it('même règle que la liste et les compteurs (store/exception-suite.ts) : strictement postérieur, hors annulé et échec, planifié compte', () => {
    assert.deepEqual(exceptionsATraiter([dec(2, 5, 'm2', 'exception'), envoi(7, 5, 2)]), [un(2, 5)], 'même instant : pas de suite');
    assert.deepEqual(exceptionsATraiter([dec(2, 5, 'm2', 'exception'), envoi(7, 6, 2, 'echec')]), [un(2, 5)]);
    assert.deepEqual(exceptionsATraiter([dec(2, 5, 'm2', 'exception'), envoi(7, 6, 2, 'planifie')]), []);
    assert.deepEqual(exceptionsATraiter([dec(2, 5, 'm2', 'exception'), manuel(7, 6, 'ambigu')]), []);
  });

  it('DEJA-REPONDU-1223 : une reprise du même message garde sa première lecture : la réponse partie entre les deux reste une suite', () => {
    assert.deepEqual(exceptionsATraiter([dec(1, 5, 'm1', 'exception'), manuel(7, 6, 'envoye'), dec(2, 7, 'm1', 'exception')]), []);
    assert.deepEqual(exceptionsATraiter([dec(1, 5, 'm1', 'exception'), manuel(7, 6, 'envoye'), dec(2, 7, 'm2', 'exception')]), [un(2, 7)], 'un message neuf reste à traiter');
  });

  it('deux exceptions sans réponse : les deux, dans l\'ordre du temps ; une réponse entre elles ne retire que la première', () => {
    assert.deepEqual(exceptionsATraiter([dec(2, 6, 'm2', 'exception'), dec(1, 5, 'm1', 'exception')]), [un(1, 5), un(2, 6)]);
    assert.deepEqual(exceptionsATraiter([dec(1, 5, 'm1', 'exception'), envoi(9, 6, 1), dec(2, 7, 'm2', 'exception')]), [un(2, 7)]);
  });

  it('une exception suivie d\'une décision aucune_action (un « merci ») reste à traiter : la liste et le compte la comptent', () => {
    assert.deepEqual(exceptionsATraiter([dec(1, 5, 'm1', 'exception'), dec(2, 6, 'm2', 'aucune_action')]), [un(1, 5)]);
  });

  it('la route du JOUR fait foi, comme la liste : une clôture silencieuse (route aucune_action, du jour exception) et une décision bloquée (T2) comptent', () => {
    assert.deepEqual(exceptionsATraiter([decJour(1, 5, 'aucune_action', 'exception')]), [un(1, 5)]);
    assert.deepEqual(exceptionsATraiter([decJour(1, 5, 'flux_1_C', 'exception', true)]), [un(1, 5, true)]);
    assert.deepEqual(exceptionsATraiter([decJour(1, 5, 'exception', 'flux_1_A2')]), [], 'route du jour hors exception : pas à traiter');
  });
});

describe('aperçu d\'un message', () => {
  it('sans ligne vide ni formule d\'appel en tête', () => {
    assert.equal(apercuMessage('Bonjour,\n\nJ\'ai passé la commande 15400.\n\nPouvez-vous vérifier ?\nMerci'), 'J\'ai passé la commande 15400.\nPouvez-vous vérifier ?\nMerci');
    assert.equal(apercuMessage('Bonjour Madame Exemple,\n\nOù est mon colis ?'), 'Où est mon colis ?');
    assert.equal(apercuMessage('Bonjour, où est mon colis 15400 ? Il devait arriver hier.'), 'Bonjour, où est mon colis 15400 ? Il devait arriver hier.');
    assert.equal(estLong('Bonjour,\n\na\nb\nc\nd'), false);
    assert.equal(estLong('a\nb\nc\nd\ne'), true);
  });
});

// Lot U4 : la conversation de l'équipe, sans décision ni identifiant.
import { messagesEquipe, reponseDeLEquipe } from './conversation.ts';
describe('messagesEquipe (lot U4)', () => {
  const manuelEnvoye = (id: number, h: number): ElementChronologie => ({ ...(manuel(id, h, 'envoye') as Extract<ElementChronologie, { genre: 'envoi_manuel' }>) });
  it('cliente et nous, dans l\'ordre du temps ; un brouillon n\'est pas un message', () => {
    const r = messagesEquipe([], [msg('m2', 10), msg('m1', 8), msg('b1', 9, BOITE, 0, true)], BOITE);
    assert.deepEqual(r.map((x) => x.message.id), ['m1', 'm2']);
    assert.ok(r.every((x) => x.auteur.de === 'cliente'));
  });
  it('notre message est rattaché à l\'envoi du service, à celui de l\'équipe, sinon écrit dans Gmail ; un envoi ne sert qu\'une fois', () => {
    const chrono = [dec(1, 8, 'm1'), envoi(2, 9, 1), manuelEnvoye(3, 12)];
    const r = messagesEquipe(chrono, [msg('m1', 8), msg('n1', 9, BOITE, 20), msg('n2', 12, BOITE, 5), msg('n3', 12, BOITE, 30)], BOITE);
    assert.deepEqual(r.map((x) => [x.message.id, x.auteur.de === 'nous' ? x.auteur.par : 'cliente']), [['m1', 'cliente'], ['n1', 'service'], ['n2', 'equipe'], ['n3', 'gmail']]);
  });
  it('un envoi non parti (planifié, annulé) ou d\'un autre fil ne rattache rien', () => {
    const autre = { ...(envoi(2, 9, 1) as Extract<ElementChronologie, { genre: 'envoi' }>), filId: 'f2' };
    const r = messagesEquipe([envoi(1, 9, 1, 'planifie'), autre], [msg('n1', 9, BOITE)], BOITE);
    assert.deepEqual(r.map((x) => x.auteur), [{ de: 'nous', par: 'gmail' }]);
  });
  it('accusé automatique de la boîte : ni l\'équipe ni le service, et il ne prend pas l\'envoi du vrai message ; automatique chez la cliente : la cliente', () => {
    const r = messagesEquipe([envoi(2, 9, 1)], [{ ...msg('c1', 8), automatique: true }, { ...msg('a1', 9, BOITE, 0), automatique: true }, msg('n1', 9, BOITE, 5)], BOITE);
    assert.deepEqual(r.map((x) => x.auteur), [{ de: 'cliente' }, { de: 'nous', par: 'accuse' }, { de: 'nous', par: 'service' }]);
    assert.deepEqual(r.map((x) => reponseDeLEquipe(x.auteur)), [false, false, false]);
  });
});

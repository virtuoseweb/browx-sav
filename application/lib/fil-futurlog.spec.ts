// Messages Futurlog dans la conversation (HISTORIQUE-FUTURLOG-1222) : chacun une fois, à sa date, sans jamais déplacer ni cacher ceux de la cliente.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import type { TicketDuDossier } from '../../store/messages-portail.ts';
import type { TicketManuelLu } from '../../store/tickets-manuels.ts';
import { MENTION_IMAGE_FUTURLOG, intercaler, messagesFuturlogDuFil, nouveauxTickets, sansImagesFuturlog, texteFuturlog } from './fil-futurlog.ts';

const h = (n: number): Date => new Date(Date.UTC(2026, 11, 1, n));
const ticket = (p: Partial<TicketDuDossier> = {}): TicketDuDossier => ({
  ticket: '900', statut: 'attente_futurlog', commande: '#15400', creeLe: h(1), majLe: h(5), releveLe: h(10), messagesChezFuturlog: 2,
  messages: [{ id: 'a', le: h(2), auteur: 'marchand', texte: 'Où est le colis ?', pieces: 0 }, { id: 'b', le: h(5), auteur: 'futurlog', texte: 'Enquête ouverte.', pieces: 1 }], ...p,
});
const manuel = (id: number, p: Partial<TicketManuelLu> = {}): TicketManuelLu => ({
  id, ticketCible: '900', commande: null, sujet: null, texte: `message ${id}`, auteur: 'equipe', statut: 'envoye', ticketFuturlog: '900', detail: null, creeLe: h(3), envoyeLe: h(4), ...p,
} as TicketManuelLu);
const cles = (xs: { cle: string }[]): string[] => xs.map((x) => x.cle);

describe('messagesFuturlogDuFil', () => {
  it('les deux sens, avec leur ticket, dans l\'ordre du temps', () => {
    const r = messagesFuturlogDuFil({ tickets: [ticket()], manuels: [] });
    assert.deepEqual(r.map((m) => [m.cle, m.sens, m.ticket, m.pieces, m.statut]), [['pa', 'aFuturlog', '900', 0, null], ['pb', 'futurlog', '900', 1, null]]);
  });
  it('un message déjà relevé au portail n\'est pas montré deux fois ; envoyé depuis le relevé ou en attente, il s\'ajoute', () => {
    const r = messagesFuturlogDuFil({ tickets: [ticket()], manuels: [manuel(1), manuel(2, { envoyeLe: h(11) }), manuel(3, { statut: 'planifie', envoyeLe: null, creeLe: h(12) })] });
    assert.deepEqual(cles(r), ['pa', 'pb', 'm2', 'm3']);
  });
  it('retiré ou refusé : rien n\'est parti, rien dans l\'historique', () => {
    assert.deepEqual(messagesFuturlogDuFil({ tickets: [], manuels: [manuel(1, { statut: 'annule' }), manuel(2, { statut: 'echec' })] }), []);
  });
  it('nouveau ticket pas encore rattaché : montré ; rattaché : une seule fois', () => {
    const neuf = manuel(4, { ticketCible: null, ticketFuturlog: null, sujet: 'Colis perdu' });
    assert.deepEqual(cles(messagesFuturlogDuFil({ tickets: [], manuels: [neuf] })), ['m4']);
    assert.deepEqual(nouveauxTickets([], [neuf]).map((m) => m.id), [4]);
    assert.deepEqual(cles(messagesFuturlogDuFil({ tickets: [ticket()], manuels: [manuel(4, { ticketCible: null, ticketFuturlog: '900' })] })), ['pa', 'pb']);
  });
  it('tickets illisibles : nos messages envoyés restent, aucune erreur', () => {
    assert.deepEqual(cles(messagesFuturlogDuFil({ tickets: null, manuels: [manuel(1)] })), ['m1']);
    assert.deepEqual(messagesFuturlogDuFil({ tickets: null, manuels: [] }), []);
  });
});

describe('intercaler', () => {
  const c = (id: string, n: number, premier = false) => ({ id, le: h(n), premier });
  const ids = (xs: ReturnType<typeof intercaler<ReturnType<typeof c>, ReturnType<typeof c>>>) => xs.map((x) => `${x.de === 'futurlog' ? 'F' : 'C'}${x.x.id}`);
  it('par date ; à la même heure la conversation d\'abord', () => {
    assert.deepEqual(ids(intercaler([c('1', 1), c('2', 4), c('3', 8)], [c('a', 2), c('b', 4), c('c', 9)])), ['C1', 'Fa', 'C2', 'Fb', 'C3', 'Fc']);
  });
  it('l\'e-mail d\'origine reste premier, même après un message Futurlog plus ancien', () => {
    assert.deepEqual(ids(intercaler([c('o', 3, true), c('1', 4)], [c('a', 1)])), ['Co', 'Fa', 'C1']);
  });
  it('sans message Futurlog, la conversation est inchangée ; aucun message n\'est perdu', () => {
    const conv = [c('1', 5), c('2', 3), c('3', 9)];
    assert.deepEqual(ids(intercaler(conv, [])), ['C1', 'C2', 'C3']);
    assert.equal(intercaler(conv, [c('a', 1), c('b', 20)]).length, 5);
  });
});

describe('branchement dans la page', () => {
  const page = readFileSync(new URL('../app/(app)/dossiers/[id]/vue-equipe.tsx', import.meta.url), 'utf8');
  const echanges = readFileSync(new URL('../app/(app)/dossiers/[id]/echanges-futurlog.tsx', import.meta.url), 'utf8');
  it('la conversation s\'affiche sans attendre les tickets (repli de l\'attente = la conversation), lus une seule fois', () => {
    assert.match(page, /<Suspense fallback=\{<ListeDuFil lignes=\{lignes\} futurlog=\{\[\]\}/);
    assert.equal((page.match(/lireEchangesFuturlog\(/g) ?? []).length, 1);
    assert.equal((echanges.match(/ticketsDuDossier\(/g) ?? []).length, 1);
  });
});

describe('texteFuturlog : le gras de ses gabarits ne s’affiche plus en étoiles', () => {
  it('gras retiré, le reste inchangé', () => {
    assert.equal(texteFuturlog('**Bonjour, **\n**Si votre client a reçu :**\n- une photo'), 'Bonjour,\nSi votre client a reçu :\n- une photo');
    assert.equal(texteFuturlog('2 ** 3 et 5*4'), '2 ** 3 et 5*4');
  });
});

describe('sansImagesFuturlog : une image d\'un ticket, restée en texte, est dite en mots', () => {
  const U = 'https://futurlog.zendesk.com/attachments/token/abc123/?name=photo.jpg';
  const M = MENTION_IMAGE_FUTURLOG;
  it('image seule, texte autour, plusieurs images, texte de remplacement, parenthèses et espaces dans le nom', () => {
    assert.equal(sansImagesFuturlog(`![](${U})`), M);
    assert.equal(sansImagesFuturlog(`Voici la preuve :\n![](${U})\nMerci`), `Voici la preuve :\n${M}\nMerci`);
    assert.equal(sansImagesFuturlog(`![](${U}) et ![capture d'écran](${U}2)`), `${M} et ${M}`);
    assert.equal(sansImagesFuturlog('![](https://futurlog.zendesk.com/attachments/token/x/?name=image (1).png).'), `${M}.`);
    assert.equal(sansImagesFuturlog('![](http://FUTURLOG.zendesk.com/attachments/x)'), M);
  });
  it('rien d\'autre ne change : texte, lien ordinaire, image d\'un autre hôte, forme incomplète', () => {
    for (const t of [
      '', 'Colis livré (voir le bon).', `[le document](${U})`, U, '![](https://example.test/attachments/a.png)',
      '![](https://futurlog.zendesk.com.example.test/attachments/a.png)', '![](https://futurlog.zendesk.com/hc/fr)', `![](${U}`,
    ]) assert.equal(sansImagesFuturlog(t), t, t);
  });
});

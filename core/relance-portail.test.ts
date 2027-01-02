// RELANCE-PORTAIL-1225 : règle pure. Mutants visés : ticket réglé ou question relancés, message de notre côté ignoré, samedi, plafond, réglage illisible.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { etatDuDernierMot, relancePortail, texteRelancePortail } from './relance-portail.ts';
import type { TicketEnAttente } from './relance-portail.ts';

const R = { active: true, delaiJours: 5, max: 10 };
const DIMANCHE = new Date('2026-12-27T10:00:00Z');
const t = (o: Partial<TicketEnAttente> = {}): TicketEnAttente => ({
  ticket: '110459', commande: '#16650', statut: 'en_cours', dernierLe: new Date('2026-12-21T09:00:00Z'), dernierAuteur: 'futurlog', dernierTexte: 'Bonjour, je fais la demande auprès de notre partenaire et reviens vers vous.',
  notreDernierLe: null, enAttente: false, relances: 0, suiviParLeService: false, ...o,
});
const motif = (o: Partial<TicketEnAttente> = {}, r = R, le = DIMANCHE): string => { const v = relancePortail(t(o), r, le); return v.relancer ? 'relance' : v.motif; };

describe('relance de tous les tickets Futurlog', () => {
  it('rien de nouveau depuis cinq jours : relance, que le dernier mot soit à Futurlog (« je reviens vers vous ») ou à nous', () => {
    assert.equal(motif(), 'relance');
    assert.equal(motif({ dernierAuteur: 'marchand', dernierTexte: null }), 'relance');
    assert.equal(motif({ dernierLe: new Date('2026-12-23T09:00:00Z') }), 'trop_tot');
    assert.equal(motif({ dernierLe: new Date('2026-12-23T09:00:00Z') }, { ...R, delaiJours: 3 }), 'relance', 'délai réglable');
  });
  it('notre dernier message compte : une relance tous les cinq jours, jamais deux de suite', () => {
    assert.equal(motif({ notreDernierLe: new Date('2026-12-24T09:00:00Z') }), 'trop_tot');
    assert.equal(motif({ notreDernierLe: new Date('2026-12-22T09:00:00Z') }), 'relance');
    assert.equal(motif({ enAttente: true }), 'en_attente');
    assert.equal(motif({ relances: 10 }), 'plafond');
  });
  it('jamais : réglé, question à l\'équipe, attend notre réponse, résolu, trop ancien, suivi par l\'ancienne relance, samedi, coupée', () => {
    for (const x of ['Le litige a été validé par notre partenaire. Le remboursement est en cours et l\'avoir apparaîtra sur la facture.', 'Bonjour,\nC\'est fait !', 'Nous vous avons rembourser les frais de transport.']) assert.equal(motif({ dernierTexte: x }), 'regle', x);
    assert.equal(motif({ dernierTexte: 'La commande est en rupture. Pouvez-vous me confirmer vos instructions ?' }), 'question');
    assert.equal(motif({ dernierTexte: ' ' }), 'non_lu');
    assert.equal(motif({ statut: 'attente_nous' }), 'statut');
    assert.equal(motif({ statut: 'resolu' }), 'statut');
    assert.equal(motif({ dernierLe: new Date('2026-10-19T09:00:00Z') }), 'ancien');
    assert.equal(motif({ suiviParLeService: true }), 'suivi_service');
    assert.equal(motif({}, R, new Date('2026-12-26T10:00:00Z')), 'samedi');
    assert.equal(motif({}, { ...R, active: false }), 'coupee');
  });
  it('« je n\'ai pas de nouvelles, je vous tiens informé » n\'est ni réglé ni une question ; texte fixe avec la date du dernier message', () => {
    assert.equal(etatDuDernierMot('Litige toujours en cours avec GLS, je vous tiens informé.'), null);
    assert.match(texteRelancePortail(t()), /Avez-vous du nouveau pour la commande 16650 \? Le dernier message de ce ticket date du 21 décembre\./);
    assert.match(texteRelancePortail(t({ commande: null, dernierLe: new Date('2026-12-01T09:00:00Z') })), /Avez-vous du nouveau \? Le dernier message de ce ticket date du 1er décembre\./);
  });
});

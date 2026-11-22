// Ligne « Ticket Futurlog n° X » du dossier (components/ticket-portail.tsx), rendue par le vrai composant : statut, date de mise à jour et auteur
// de la dernière réponse en mots de l'équipe, heure du relevé en titre ; aucun texte du ticket (il n'est pas en base). Données synthétiques.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import './reglages-vue-fixture.ts';

const { LigneTicketPortail, phraseTicketPortail } = await import(new URL('../components/ticket-portail.tsx', import.meta.url).href) as typeof import('../components/ticket-portail.tsx');
const e = (o: Record<string, unknown> = {}) => ({
  genre: 'ticket_portail' as const, le: new Date('2026-11-22T10:05:00Z'), id: 106613, ticketFuturlog: '106613', statut: 'attente_nous' as const, commande: '#15400',
  dernierMessageLe: new Date('2026-11-22T09:00:00Z'), dernierAuteur: 'futurlog' as const, releveLe: new Date('2026-11-22T10:30:00Z'), ...o,
});
const texte = (h: string) => h.replace(/<[^>]+>/g, '').replace(/&#x27;/g, '\'');

describe('ligne du ticket Futurlog relevé au portail : rendu', () => {
  it('statut, mise à jour en heure de Paris, dernière réponse de Futurlog ; titre = heure du relevé (Détails techniques : administration seule, vocabulaire technique permis)', () => {
    const html = renderToStaticMarkup(createElement(LigneTicketPortail, { e: e() }));
    assert.match(html, /data-ticket-portail="106613"/);
    assert.equal(texte(html), 'Ticket Futurlog n° 106613 : en attente de notre réponse, mis à jour le 22 novembre à 11 h 05, dernière réponse : Futurlog');
    assert.match(html, /title="relevé sur le portail MyFuturLog le 22 novembre à 11 h 30"/);
  });
  it('aucune réponse lue ; réponse de notre part ; statut inconnu : « état non reconnu », jamais un statut supposé', () => {
    assert.match(phraseTicketPortail(e({ dernierAuteur: null, dernierMessageLe: null })), /aucune réponse lue$/);
    assert.match(phraseTicketPortail(e({ dernierAuteur: 'marchand' })), /dernière réponse : nous$/);
    assert.match(phraseTicketPortail(e({ statut: 'zzz' as never })), /: état non reconnu,/);
    assert.match(phraseTicketPortail(e({ statut: 'resolu' })), /: résolu,/);
  });
});

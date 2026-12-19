// Commandes payées non expédiées (COMMANDES-NON-EXPEDIEES-1219) : règle pure. Jours ouvrés de Paris : week-end, férié, passage à l'heure d'été ; exclusions
// (expédiée entre-temps chez Shopify ou Futurlog, annulée, remboursée, en erreur, ticket déjà ouvert, adresse en attente) ; réglages. Données fictives.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  JOURS_NON_EXPEDIEES_DEFAUT, brouillonTicketNonExpediee, jugerNonExpediee, lignesEnRetard, nonExpedieesActivesDeValeur, nonExpedieesJoursDeValeur,
} from './commandes-non-expediees.ts';
import type { CommandeALire, FaitsNonExpediee } from './commandes-non-expediees.ts';

const faits = (o: Partial<FaitsNonExpediee> = {}): FaitsNonExpediee => ({ futurlog: null, enErreurChezFuturlog: false, ticketOuvert: false, adresseEnAttente: false, ...o });
const commande = (iso: string, o: Partial<CommandeALire> = {}): CommandeALire => ({
  numero: '#15400', creeeLe: new Date(iso), annuleeLe: null, statutPaiement: 'PAID', statutExpedition: 'UNFULFILLED', ...o,
});
const juge = (cree: string, maintenant: string, f: FaitsNonExpediee = faits(), o: Partial<CommandeALire> = {}, n = 2) => jugerNonExpediee(commande(cree, o), f, new Date(maintenant), n);

describe('délai en jours ouvrés (Paris)', () => {
  it('commande du lundi : pas en retard le mardi ni le mercredi (2 jours), en retard le jeudi', () => {
    // lundi 2026-12-07 10 h Paris
    assert.deepEqual(juge('2026-12-07T09:00:00Z', '2026-12-08T10:00:00Z'), { enRetard: false, raison: 'dans_les_delais', joursOuvres: 1 });
    assert.deepEqual(juge('2026-12-07T09:00:00Z', '2026-12-09T20:00:00Z'), { enRetard: false, raison: 'dans_les_delais', joursOuvres: 2 });
    assert.deepEqual(juge('2026-12-07T09:00:00Z', '2026-12-10T10:00:00Z'), { enRetard: true, joursOuvres: 3 });
  });
  it('week-end : une commande du vendredi n\'est pas en retard le dimanche ni le lundi, l\'est le mercredi', () => {
    // vendredi 2026-12-04 : samedi et dimanche ne comptent pas
    assert.equal(juge('2026-12-04T09:00:00Z', '2026-12-06T10:00:00Z').enRetard, false); // dimanche : 0 jour ouvré
    assert.equal(juge('2026-12-04T09:00:00Z', '2026-12-08T10:00:00Z').enRetard, false); // mardi : 2
    assert.deepEqual(juge('2026-12-04T09:00:00Z', '2026-12-09T10:00:00Z'), { enRetard: true, joursOuvres: 3 }); // mercredi
  });
  it('jour férié : le 25 décembre ne compte pas (commande du mercredi 23, jeudi 24 = 1, vendredi 25 férié, lundi 28 = 2, mardi 29 = 3)', () => {
    assert.equal(juge('2026-12-23T09:00:00Z', '2026-12-28T10:00:00Z').enRetard, false);
    assert.deepEqual(juge('2026-12-23T09:00:00Z', '2026-12-29T10:00:00Z'), { enRetard: true, joursOuvres: 3 });
    assert.equal(juge('2026-12-23T09:00:00Z', '2026-12-25T10:00:00Z').joursOuvres, 1);
  });
  it('heure d\'été : le jour est celui de Paris (une commande de vendredi 23 h 30 à Paris, 22 h 30 UTC, compte pour le vendredi ; le passage de 11 h le lundi suivant compte 1 jour)', () => {
    // 2026-03-27 est un vendredi ; le passage à l'heure d'été a lieu le dimanche 2026-03-29
    assert.equal(juge('2026-03-27T22:30:00Z', '2026-03-30T09:00:00Z').joursOuvres, 1);
    assert.deepEqual(juge('2026-03-27T22:30:00Z', '2026-04-01T09:00:00Z'), { enRetard: true, joursOuvres: 3 });
    // même instant UTC après minuit à Paris (heure d'hiver 23 h 30 UTC = samedi 00 h 30) : la commande est du samedi, 1 jour ouvré le lundi
    assert.equal(juge('2026-03-27T23:30:00Z', '2026-03-30T09:00:00Z').joursOuvres, 1);
  });
  it('délai réglable : à 1 jour, la commande du lundi est en retard le mercredi ; à 5, pas le lundi suivant', () => {
    assert.equal(juge('2026-12-07T09:00:00Z', '2026-12-09T10:00:00Z', faits(), {}, 1).enRetard, true);
    assert.equal(juge('2026-12-07T09:00:00Z', '2026-12-14T10:00:00Z', faits(), {}, 5).enRetard, false);
  });
  it('date de commande illisible : jamais proposée', () => {
    assert.deepEqual(juge('pas une date', '2026-12-10T10:00:00Z'), { enRetard: false, raison: 'date_illisible', joursOuvres: null });
  });
});

describe('exclusions (raison en code, avant le délai)', () => {
  const tard = '2026-12-31T10:00:00Z';
  const vieille = '2026-12-07T09:00:00Z';
  it('expédiée entre-temps chez Shopify, chez Futurlog (colis daté ou n° de suivi), annulée chez Futurlog', () => {
    assert.equal((juge(vieille, tard, faits(), { statutExpedition: 'FULFILLED' }) as { raison: string }).raison, 'expediee');
    assert.equal((juge(vieille, tard, faits(), { statutExpedition: 'PARTIALLY_FULFILLED' }) as { raison: string }).raison, 'expediee');
    const colisDate = faits({ futurlog: [{ codeEtat: 40, colis: [{ numeroSuivi: null, dateExpedition: '2026-12-09' }] }] });
    const colisSuivi = faits({ futurlog: [{ codeEtat: 40, colis: [{ numeroSuivi: 'XX1', dateExpedition: null }] }] });
    assert.equal((juge(vieille, tard, colisDate) as { raison: string }).raison, 'expediee_futurlog');
    assert.equal((juge(vieille, tard, colisSuivi) as { raison: string }).raison, 'expediee_futurlog');
    assert.equal((juge(vieille, tard, faits({ futurlog: [{ codeEtat: 6, colis: [] }] })) as { raison: string }).raison, 'annulee_futurlog');
  });
  it('vue chez Futurlog sans colis : reste proposée ; jamais vue (futurlog null) : proposée', () => {
    assert.equal(juge(vieille, tard, faits({ futurlog: [{ codeEtat: 25, colis: [] }] })).enRetard, true);
    assert.equal(juge(vieille, tard, faits({ futurlog: null })).enRetard, true);
  });
  it('annulée, remboursée (totale ou partielle), non payée', () => {
    assert.equal((juge(vieille, tard, faits(), { annuleeLe: new Date('2026-12-08T10:00:00Z') }) as { raison: string }).raison, 'annulee');
    assert.equal((juge(vieille, tard, faits(), { statutPaiement: 'REFUNDED' }) as { raison: string }).raison, 'remboursee');
    assert.equal((juge(vieille, tard, faits(), { statutPaiement: 'PARTIALLY_REFUNDED' }) as { raison: string }).raison, 'remboursee');
    assert.equal((juge(vieille, tard, faits(), { statutPaiement: 'PENDING' }) as { raison: string }).raison, 'non_payee');
    assert.equal((juge(vieille, tard, faits(), { statutPaiement: null }) as { raison: string }).raison, 'non_payee');
  });
  it('commande en erreur chez Futurlog, ticket déjà ouvert, adresse en attente ; erreurs illisibles (null) : aucune exclusion', () => {
    assert.equal((juge(vieille, tard, faits({ enErreurChezFuturlog: true })) as { raison: string }).raison, 'en_erreur_futurlog');
    assert.equal((juge(vieille, tard, faits({ ticketOuvert: true })) as { raison: string }).raison, 'ticket_ouvert');
    assert.equal((juge(vieille, tard, faits({ adresseEnAttente: true })) as { raison: string }).raison, 'adresse_en_attente');
    assert.equal(juge(vieille, tard, faits({ enErreurChezFuturlog: null })).enRetard, true);
  });
  it('une exclusion l\'emporte sur l\'âge, même une commande vieille de plusieurs semaines', () => {
    assert.equal(juge('2026-11-01T09:00:00Z', tard, faits({ ticketOuvert: true })).enRetard, false);
  });
});

describe('liste et réglages', () => {
  it('lignes en retard triées de la plus ancienne ; exclusions comptées par raison ; « dans les délais » non comptées', () => {
    const maintenant = new Date('2026-12-31T10:00:00Z');
    const r = lignesEnRetard([
      { commande: { ...commande('2026-12-10T09:00:00Z'), numero: '#15402' }, faits: faits() },
      { commande: { ...commande('2026-12-07T09:00:00Z'), numero: '#15401' }, faits: faits() },
      { commande: { ...commande('2026-12-08T09:00:00Z'), numero: '#15403' }, faits: faits({ ticketOuvert: true }) },
      { commande: { ...commande('2026-12-09T09:00:00Z'), numero: '#15404' }, faits: faits({ ticketOuvert: true }) },
      { commande: { ...commande('2026-12-30T09:00:00Z'), numero: '#15405' }, faits: faits() },
    ], maintenant, 2);
    assert.deepEqual(r.lignes.map((l) => l.commande), ['#15401', '#15402']);
    assert.deepEqual(r.exclues, { ticket_ouvert: 2 });
    assert.deepEqual(Object.keys(r.lignes[0]!).sort(), ['commande', 'creeeLe', 'joursOuvres']);
  });
  it('interrupteur : absent = coupé, oui ouvre, non coupe, valeur abîmée lève', () => {
    assert.deepEqual([nonExpedieesActivesDeValeur(null), nonExpedieesActivesDeValeur('non'), nonExpedieesActivesDeValeur('oui')], [false, false, true]);
    assert.throws(() => nonExpedieesActivesDeValeur('Oui'));
    assert.throws(() => nonExpedieesActivesDeValeur(''));
  });
  it('délai : absent = 2, 1 à 10, sinon lève', () => {
    assert.equal(nonExpedieesJoursDeValeur(null), JOURS_NON_EXPEDIEES_DEFAUT);
    assert.deepEqual(['1', '2', '10'].map(nonExpedieesJoursDeValeur), [1, 2, 10]);
    for (const v of ['0', '11', '02', '2.5', '', 'deux']) assert.throws(() => nonExpedieesJoursDeValeur(v), v);
  });
  it('texte prérempli : numéro, date de la commande, demande de raison et de date d\'expédition, signature ; aucun nom ni adresse', () => {
    const b = brouillonTicketNonExpediee('#15400', new Date('2026-12-07T09:00:00Z'));
    assert.equal(b.sujet, 'Commande payée non expédiée');
    assert.match(b.texte, /#15400 passée le 07\/12\/2026 n’est pas expédiée à ce jour/);
    assert.match(b.texte, /la raison et la date d’expédition/);
    assert.match(b.texte, /L’équipe Brow\.X Professionnel$/);
    assert.doesNotMatch(brouillonTicketNonExpediee('#15400', new Date('x')).texte, /passée le/);
  });
});

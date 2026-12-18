// REMB-DETAIL-1218 (accord de Brow.X du 2026-12-18) : date et montant du remboursement dans la réponse « déjà remboursé » (T44), seulement pour une
// commande de la voie 1 entièrement remboursée ; sinon T114, sans date ni montant. Les deux fiches ne sont jamais admissibles ensemble.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { decoderCommande } from '../../connectors/shopify.ts';
import { commandeALaDate } from '../faits-a-la-date.ts';
import { fichierDuModele, lireMd, rendreNouveauDe } from '../modeles.ts';
import { dernierRemboursement } from '../../jobs/entree.ts';
import { variablesDe } from '../moteur.ts';
import { CATALOGUE } from './catalogue.ts';
import { conditionVraie } from './conditions.ts';
import { dateRemboursement, montantEnEuros } from './sources.ts';
import type { Entree, FaitsReprise } from './types.ts';

const ENTREE = {
  expediteur: { adresseBrowX: false, authentifie: true, replyToDifferent: false, nomAffichage: null },
  fil: { etat: 'NOUVEAU', messagesSortants: 0, modeleDejaEnvoye: null },
} as unknown as Entree;
const FAITS = {
  exceptionOrigine: 'intention_autre_sav_sans_flux', intention: 'autre_sav', numeroRetenu: '#15432', numeroFaible: false, numerosStricts: 0, numerosNonAncres: 0,
  familles: [], signaux: [], sousType: null, citationPresente: false, objetDeReponse: false, commandeAvantMessage: false, remboursement: false,
  identiteConfirmee: true, vetosTexte: [], paysTiersListe: false, prenom: 'Camille',
} as unknown as FaitsReprise;
const avec = (p: Record<string, unknown>): Entree => ({
  ...ENTREE,
  commandes: { '#15432': { etatRelu: true, annulee: false, emailIdentique: true, remboursement: true, statutFinancier: 'REFUNDED', rembourseLe: '2026-11-03T10:00:00Z', montantRembourse: '12.90', ...p } },
}) as unknown as Entree;
const T44 = CATALOGUE.find((f) => f.code === 'T44')!;
const T114 = CATALOGUE.find((f) => f.code === 'T114')!;

describe('date et montant du remboursement (T44)', () => {
  it('formats : date de Paris en toutes lettres, « 1er », montant à virgule ; rien de sûr : null', () => {
    assert.equal(dateRemboursement('2026-11-03T10:00:00Z'), '3 novembre 2026');
    assert.equal(dateRemboursement('2026-11-30T23:30:00Z'), '1er décembre 2026'); // minuit passé à Paris
    assert.equal(dateRemboursement('pas une date'), null);
    assert.equal(dateRemboursement(null), null);
    assert.equal(montantEnEuros('12.9'), '12,90 €');
    assert.equal(montantEnEuros('45'), '45,00 €');
    for (const m of ['0', '0.00', '-3', '123456', '12,90', 'abc', null, undefined]) assert.equal(montantEnEuros(m as string | null), null, String(m));
  });

  it('le texte de Brow.X se rend avec ces valeurs (formats acceptés par le rendu)', () => {
    const r = rendreNouveauDe('T44', lireMd(fichierDuModele('T44')), { prenom: 'Camille', numero_commande: '#15432', date_remboursement: '3 novembre 2026', montant_rembourse: '12,90 €' });
    assert.match(r.corps, /effectué le 3 novembre 2026, pour un montant de 12,90 €/);
  });

  it('commande entièrement remboursée, voie 1, date et montant lus : T44 admissible et rempli, T114 non', () => {
    const e = avec({});
    assert.deepEqual(variablesDe(T44, e, FAITS), { valeurs: { prenom: 'Camille', numero_commande: '#15432', date_remboursement: '3 novembre 2026', montant_rembourse: '12,90 €' }, absente: null });
    assert.equal(conditionVraie('remboursement_detaille', e, FAITS), true);
    assert.equal(conditionVraie('remboursement_sans_detail', e, FAITS), false);
    assert.ok(T114.conditions.includes('remboursement_sans_detail') && T44.conditions.includes('remboursement_detaille'));
  });

  it('date ou montant absent, remboursement partiel, autre voie que la voie 1 : jamais de date ni de montant (T114 ou l\'équipe)', () => {
    const cas: [string, Record<string, unknown>, boolean][] = [
      ['date absente', { rembourseLe: null }, true],
      ['montant absent', { montantRembourse: null }, true],
      ['non lus (champs absents)', { rembourseLe: undefined, montantRembourse: undefined }, true],
      ['remboursement partiel', { statutFinancier: 'PARTIALLY_REFUNDED' }, false],
      ['autre adresse que la commande', { emailIdentique: false }, false],
      ['commande annulée', { annulee: true }, false],
    ];
    for (const [nom, p, sansDetail] of cas) {
      const e = avec(p);
      assert.equal(conditionVraie('remboursement_detaille', e, FAITS), false, nom);
      assert.equal(conditionVraie('remboursement_sans_detail', e, FAITS), sansDetail, nom);
      assert.notEqual(variablesDe(T44, e, FAITS).absente, null, nom);
    }
  });

  it('passage : dernier remboursement daté ; liste tronquée, vide ou illisible : null', () => {
    assert.equal(dernierRemboursement(['2026-11-01T10:00:00Z', '2026-11-05T09:00:00Z', '2026-11-03T08:00:00Z']), '2026-11-05T09:00:00Z');
    assert.equal(dernierRemboursement(null), null);
    assert.equal(dernierRemboursement([]), null);
    assert.equal(dernierRemboursement(['2026-11-01T10:00:00Z', 'x']), null);
  });

  it('connecteur : somme remboursée lue, nulle ou illisible : null', () => {
    const noeud = (montant: unknown) => decoderCommande({
      name: '#15432', email: null, createdAt: '2026-10-01T10:00:00Z', cancelledAt: null, displayFulfillmentStatus: 'FULFILLED', displayFinancialStatus: 'REFUNDED',
      totalRefundedSet: { shopMoney: { amount: montant } }, customer: null, shippingAddress: null, returns: { nodes: [] },
      refunds: [{ createdAt: '2026-11-03T10:00:00Z' }], fulfillments: [], shippingLines: { nodes: [], pageInfo: { hasNextPage: false } },
      lineItems: { nodes: [{ name: 'A', title: 'A', quantity: 1, currentQuantity: 0 }], pageInfo: { hasNextPage: false } },
    });
    assert.equal(noeud('12.90').montantRembourse, '12.90');
    assert.equal(noeud('0.0').montantRembourse, null);
    assert.equal(noeud('1e3').montantRembourse, null);
  });

  it('rejeu à une date : la somme ne vaut que si tous les remboursements précèdent le message', () => {
    const c = { numero: '#15432', email: null, creeeLe: '2026-10-01T10:00:00Z', annuleeLe: null, statutExpedition: 'UNFULFILLED', remboursement: true, articleRembourse: false,
      statutsRetours: [], codePostal: null, raisonSociale: null, prenom: null, lignes: [], statutFinancier: 'REFUNDED', montantRembourse: '20.00',
      remboursementsLe: ['2026-11-01T10:00:00Z', '2026-11-10T10:00:00Z'] } as Parameters<typeof commandeALaDate>[0];
    assert.equal(commandeALaDate(c, new Date('2026-11-05T00:00:00Z')).commande!.montantRembourse, null);
    assert.equal(commandeALaDate(c, new Date('2026-11-20T00:00:00Z')).commande!.montantRembourse, '20.00');
  });
});

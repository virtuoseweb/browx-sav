// Faits « à la date » du message rejoué (lot R1) : module pur core/faits-a-la-date.ts et son enrobage des sources de l'ombre (jobs/rejeu-fil.ts).
// Fixtures synthétiques, aucune donnée réelle.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ExpeditionFuturlog } from '../connectors/futurlog.ts';
import type { CommandeShopify } from '../connectors/shopify.ts';
import { sourcesALaDate } from '../jobs/rejeu-fil.ts';
import type { Sources } from '../jobs/passage.ts';
import { commandeALaDate, expeditionALaDate } from './faits-a-la-date.ts';

const T = new Date('2026-11-10T12:00:00Z');
const AVANT = '2026-11-09T10:00:00Z';
const APRES = '2026-11-12T10:00:00Z';
const cmd = (p: Partial<CommandeShopify> = {}): CommandeShopify => ({
  numero: '#15400', email: 'cliente@exemple.test', creeeLe: '2026-11-01T10:00:00Z', annuleeLe: null, statutExpedition: 'UNFULFILLED', remboursement: false,
  articleRembourse: false, statutsRetours: [], codePostal: null, raisonSociale: null, prenom: 'Camille', lignes: null, ...p,
});
const exp = (codeEtat: number): ExpeditionFuturlog => ({ numero: '#15400', etat: null, codeEtat, colis: [], lignesCommande: null });

describe('commandeALaDate', () => {
  it('rien de postérieur ni de non daté : identique, aucun masque', () => {
    assert.deepEqual(commandeALaDate(cmd(), T), { commande: cmd(), masques: [] });
  });
  it('commande créée après le message : absente', () => {
    assert.deepEqual(commandeALaDate(cmd({ creeeLe: APRES }), T), { commande: null, masques: ['commande_posterieure'] });
  });
  it('annulation et livraison postérieures : retirées (datées, pas un masque) ; antérieures : gardées', () => {
    assert.deepEqual(commandeALaDate(cmd({ annuleeLe: APRES, livraisonLe: APRES }), T), { commande: cmd({ annuleeLe: null, livraisonLe: null }), masques: [] });
    assert.deepEqual(commandeALaDate(cmd({ annuleeLe: AVANT, livraisonLe: AVANT }), T).commande, cmd({ annuleeLe: AVANT, livraisonLe: AVANT }));
  });
  it('remboursement daté après le message : retiré avec l\'article remboursé et le statut financier ; daté avant : gardé', () => {
    const apres = commandeALaDate(cmd({ remboursement: true, articleRembourse: true, remboursementsLe: [APRES], statutFinancier: 'REFUNDED' }), T);
    assert.deepEqual([apres.commande?.remboursement, apres.commande?.articleRembourse, apres.commande?.remboursementsLe, apres.commande?.statutFinancier], [false, false, [], null]);
    assert.deepEqual(apres.masques, ['statut_financier_non_date'], 'statut d\'avant le remboursement inconnu : masqué');
    const avant = commandeALaDate(cmd({ remboursement: true, articleRembourse: true, remboursementsLe: [AVANT], statutFinancier: 'PARTIALLY_REFUNDED' }), T);
    assert.deepEqual([avant.commande?.remboursement, avant.commande?.articleRembourse, avant.commande?.statutFinancier, avant.masques], [true, true, 'PARTIALLY_REFUNDED', []]);
  });
  it('faits non datés : remboursement sans date et retours masqués (neutralisés), statut d\'expédition gardé mais noté', () => {
    const r = commandeALaDate(cmd({ remboursement: true, articleRembourse: true, statutsRetours: ['OPEN'], statutExpedition: 'FULFILLED' }), T);
    assert.deepEqual([r.commande?.remboursement, r.commande?.articleRembourse, r.commande?.statutsRetours, r.commande?.statutExpedition], [false, false, [], 'FULFILLED']);
    assert.deepEqual(r.masques, ['remboursement_non_date', 'article_rembourse_non_date', 'retours_non_dates', 'expedition_non_datee']);
  });
});

describe('expeditionALaDate', () => {
  it('état daté avant le message : gardé ; ancien état vu après le message : retiré ; changement non daté ou jamais observé : gardé et noté', () => {
    assert.deepEqual(expeditionALaDate(exp(40), { etat: 40, etatDepuis: new Date(AVANT) }, T), { expedition: exp(40), masque: null });
    // L'ancien état a encore été vu après le message : à t, la commande n'était pas encore dans l'état courant.
    assert.deepEqual(expeditionALaDate(exp(90), { etat: 90, etatDepuis: new Date(APRES), etatAvantVuLe: new Date(APRES) }, T), { expedition: null, masque: 'futurlog_posterieur' });
    assert.deepEqual(expeditionALaDate(exp(90), { etat: 90, etatDepuis: new Date(APRES), etatAvantVuLe: T }, T), { expedition: null, masque: 'futurlog_posterieur' }, 'ancien état vu à t même');
    // Première vue après le message, sans état précédent vu (cas du passage qui traite le message) ou t dans l'intervalle du changement : non daté, gardé.
    assert.deepEqual(expeditionALaDate(exp(90), { etat: 90, etatDepuis: new Date(APRES) }, T), { expedition: exp(90), masque: 'futurlog_non_date' });
    assert.deepEqual(expeditionALaDate(exp(90), { etat: 90, etatDepuis: new Date(APRES), etatAvantVuLe: new Date(AVANT) }, T), { expedition: exp(90), masque: 'futurlog_non_date' });
    assert.deepEqual(expeditionALaDate(exp(90), { etat: 40, etatDepuis: new Date(AVANT) }, T), { expedition: null, masque: 'futurlog_posterieur' }, 'état observé différent, dernière vue inconnue : changé depuis');
    assert.deepEqual(expeditionALaDate(exp(90), { etat: 40, etatDepuis: new Date(AVANT), derniereVue: new Date(APRES) }, T), { expedition: null, masque: 'futurlog_posterieur' }, 'ancien état vu après le message');
    // Ancien état vu pour la dernière fois avant le message : le changement est dans ]derniereVue, maintenant], non daté par rapport à t.
    assert.deepEqual(expeditionALaDate(exp(90), { etat: 40, etatDepuis: new Date(AVANT), derniereVue: new Date(AVANT) }, T), { expedition: exp(90), masque: 'futurlog_non_date' });
    assert.deepEqual(expeditionALaDate(exp(40), null, T), { expedition: exp(40), masque: 'futurlog_non_date' });
  });
});

describe('sourcesALaDate (jobs/rejeu-fil.ts) : enrobage des sources du rejeu', () => {
  const base = {
    commandeParNom: async () => cmd({ annuleeLe: APRES }),
    commandesDuClient: async () => [cmd({ numero: '#15401', creeeLe: APRES }), cmd({ numero: '#15402' })],
    lireExpeditions: async () => [exp(90), { ...exp(40), numero: '#15402' }],
  } as unknown as Sources;
  it('commande par n°, commandes du client, expéditions : filtrées à la date ; masques notés ; la source d\'origine n\'est pas modifiée', async () => {
    const masques: string[] = [];
    const s = sourcesALaDate(base, T, async () => [{ commande: '#15400', etat: 90, etatDepuis: new Date(APRES), etatAvantVuLe: new Date(APRES) }, { commande: '#15402', etat: 40, etatDepuis: new Date(AVANT) }], (m) => masques.push(m));
    assert.equal((await s.commandeParNom('#15400'))?.annuleeLe, null, 'annulée après le message : pas encore annulée');
    assert.deepEqual((await s.commandesDuClient('x', T)).map((c) => c.numero), ['#15402']);
    assert.deepEqual((await s.lireExpeditions(T)).map((e) => e.numero), ['#15402'], 'livrée après le message : état à la date inconnu, retirée');
    assert.deepEqual(masques, ['commande_posterieure', 'futurlog_posterieur']);
    assert.equal((await base.commandeParNom('#15400'))?.annuleeLe, APRES);
  });
});

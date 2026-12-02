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

// SUIVI-COLIS-1202 (point E) : aucun événement de transport postérieur au message rejoué, ni par Shopify (instants) ni par la page Colis Privé (jours).
describe('suivi lu chez le transporteur, à la date du message rejoué', () => {
  it('Shopify : événements postérieurs à t retirés, antérieurs gardés dans l\'ordre ; aucun masque', () => {
    const r = commandeALaDate(cmd({ suiviShopify: [{ etape: 'livre', le: APRES }, { etape: 'en_transit', le: AVANT }, { etape: 'pris_en_charge', le: '2026-11-08T10:00:00Z' }] }), T);
    assert.deepEqual(r.commande?.suiviShopify, [{ etape: 'en_transit', le: AVANT }, { etape: 'pris_en_charge', le: '2026-11-08T10:00:00Z' }]);
    assert.deepEqual(r.masques, []);
    assert.equal(commandeALaDate(cmd(), T).commande?.suiviShopify, undefined, 'absent : rien posé');
  });
  it('Colis Privé : lignes du jour du message et d\'après retirées ; plus aucune ligne : sans_ligne ; panne : telle quelle ; source d\'origine intacte', async () => {
    const page = { issue: 'lu' as const, evenements: [{ etape: 'livre' as const, le: '2026-11-12' }, { etape: 'en_livraison' as const, le: '2026-11-10' }, { etape: 'en_transit' as const, le: '2026-11-09' }] };
    const base = { lireSuiviColisPrive: async () => page } as unknown as Sources;
    const s = sourcesALaDate(base, T, async () => [], () => {});
    assert.deepEqual(await s.lireSuiviColisPrive!('AB12345678'), { issue: 'lu', evenements: [{ etape: 'en_transit', le: '2026-11-09' }] });
    assert.equal(page.evenements.length, 3);
    const tot = sourcesALaDate(base, new Date('2026-11-09T12:00:00Z'), async () => [], () => {});
    assert.deepEqual(await tot.lireSuiviColisPrive!('AB12345678'), { issue: 'sans_ligne' });
    const panne = sourcesALaDate({ lireSuiviColisPrive: async () => ({ issue: 'delai' }) } as unknown as Sources, T, async () => [], () => {});
    assert.deepEqual(await panne.lireSuiviColisPrive!('AB12345678'), { issue: 'delai' });
    assert.equal(sourcesALaDate({} as Sources, T, async () => [], () => {}).lireSuiviColisPrive, undefined, 'source sans lecteur : aucun lecteur ajouté');
  });
});

describe('REJEU-FAITS-DATES-1126 : faits datés par Fulfillment.createdAt, ShippingDate et deliveredAt ; masques posés pour les seuls n° consultés', () => {
  const MINUIT_DU_10 = new Date('2026-11-09T23:00:00Z'); // 10 novembre 2026, 0 h à Paris (UTC+1)
  const f = (creeeLe: string, annulee = false) => ({ creeeLe, annulee });
  const colis = (codeEtat: number, dateExpedition: string | null) => ({ transporteur: 'CPR_STD', numeroSuivi: 'S1', urlSuivi: null, dateExpedition, etat: null, codeEtat, lignes: null });
  const expC = (codeEtat: number, ...c: ReturnType<typeof colis>[]): ExpeditionFuturlog => ({ numero: '#15400', etat: null, codeEtat, colis: c, lignesCommande: null });

  describe('commandeALaDate : statut d\'expédition reconstruit', () => {
    const statut = (p: Partial<CommandeShopify>, t = T) => { const r = commandeALaDate(cmd(p), t); return [r.commande?.statutExpedition, r.masques]; };
    it('aucune expédition créée à t ou avant : UNFULFILLED sans masque (FULFILLED et PARTIALLY_FULFILLED)', () => {
      assert.deepEqual(statut({ statutExpedition: 'FULFILLED', expeditionsCreeesLe: [f(APRES)] }), ['UNFULFILLED', []]);
      assert.deepEqual(statut({ statutExpedition: 'PARTIALLY_FULFILLED', expeditionsCreeesLe: [f(APRES)] }), ['UNFULFILLED', []]);
      assert.deepEqual(statut({ statutExpedition: 'FULFILLED', expeditionsCreeesLe: [f(APRES), f(APRES, true)] }), ['UNFULFILLED', []], 'annulée créée après t : ignorée');
    });
    it('toutes créées à t ou avant : statut gardé sans masque ; créée à t même : comptée', () => {
      assert.deepEqual(statut({ statutExpedition: 'FULFILLED', expeditionsCreeesLe: [f(AVANT), f(AVANT)] }), ['FULFILLED', []]);
      assert.deepEqual(statut({ statutExpedition: 'FULFILLED', expeditionsCreeesLe: [f(T.toISOString())] }), ['FULFILLED', []], 'createdAt = t');
      assert.deepEqual(statut({ statutExpedition: 'FULFILLED', expeditionsCreeesLe: [f('2026-11-10T12:00:00.001Z')] }), ['UNFULFILLED', []], 'une milliseconde après t');
    });
    it('cas partiel, annulée créée avant t, article retiré, liste tronquée, absente ou vide, autre statut : gardé et masqué', () => {
      const masque = (p: Partial<CommandeShopify>) => assert.deepEqual(statut(p), [p.statutExpedition, ['expedition_non_datee']], JSON.stringify(p));
      masque({ statutExpedition: 'FULFILLED', expeditionsCreeesLe: [f(AVANT), f(APRES)] });
      masque({ statutExpedition: 'FULFILLED', expeditionsCreeesLe: [f(AVANT, true)] });
      masque({ statutExpedition: 'FULFILLED', expeditionsCreeesLe: [f(AVANT), f(AVANT, true)] });
      masque({ statutExpedition: 'FULFILLED', expeditionsCreeesLe: null });
      masque({ statutExpedition: 'FULFILLED' });
      masque({ statutExpedition: 'FULFILLED', expeditionsCreeesLe: [] });
      masque({ statutExpedition: 'ON_HOLD', expeditionsCreeesLe: [f(APRES)] });
      masque({ statutExpedition: 'IN_PROGRESS', expeditionsCreeesLe: [f(AVANT)] });
      const r = commandeALaDate(cmd({ statutExpedition: 'FULFILLED', articleRembourse: true, remboursementsLe: [AVANT], remboursement: true, expeditionsCreeesLe: [f(AVANT)] }), T);
      assert.deepEqual([r.commande?.statutExpedition, r.masques], ['FULFILLED', ['expedition_non_datee']], 'article retiré : le statut a pu changer sans expédition');
    });
    it('UNFULFILLED : inchangé, aucun masque (non-régression)', () => {
      assert.deepEqual(statut({ statutExpedition: 'UNFULFILLED', expeditionsCreeesLe: [f(APRES)] }), ['UNFULFILLED', []]);
    });
  });

  describe('expeditionALaDate : datation par les faits après les observations', () => {
    const date = (e: ExpeditionFuturlog, t = T, livraison?: string | null) => expeditionALaDate(e, null, t, livraison).masque;
    it('tous les colis à 40, t après la fin du jour d\'expédition (Paris) : 40 à t, sans masque ; borne à minuit de Paris', () => {
      assert.equal(date(expC(40, colis(40, '2026-11-09'))), null, 'lendemain');
      assert.equal(date(expC(40, colis(40, '2026-11-09')), MINUIT_DU_10), null, 'minuit de Paris exactement');
      assert.equal(date(expC(40, colis(40, '2026-11-09')), new Date(MINUIT_DU_10.getTime() - 1)), 'futurlog_non_date', 'dernière milliseconde du jour d\'expédition');
      assert.equal(date(expC(40, colis(40, '2026-11-10'))), 'futurlog_non_date', 'même jour : 35 ou 40');
      assert.equal(date(expC(40, colis(40, '2026-11-11'))), 'futurlog_non_date', 'veille : avant l\'enlèvement, 1, 25 ou 30 indécidable');
      assert.equal(date(expC(40, colis(40, '2026-11-08'), colis(40, '2026-11-10'))), 'futurlog_non_date', 'un colis expédié le jour même');
      assert.equal(date(expC(40, colis(40, '2026-11-08'), colis(40, null))), 'futurlog_non_date', 'une date absente');
      assert.equal(date(expC(40, colis(40, '09/11/2026'))), 'futurlog_non_date', 'date illisible');
      assert.equal(date(expC(40)), 'futurlog_non_date', 'aucun colis');
    });
    it('colis à 50, 55 ou 60 : l\'intervalle [40, état courant] mêle 40 et 55/60, que le routage distingue : masqué', () => {
      for (const code of [50, 55, 60]) assert.equal(date(expC(code === 50 ? 55 : code, colis(code, '2026-11-01'))), 'futurlog_non_date', String(code));
      assert.equal(date(expC(40, colis(40, '2026-11-01'), colis(55, '2026-11-01'))), 'futurlog_non_date', 'colis mêlés');
      assert.equal(date(expC(70, colis(70, '2026-11-01'))), 'futurlog_non_date', '70');
    });
    it('état 90 : livraison Shopify à t ou avant, sans masque ; après t, absente ou null : masqué', () => {
      assert.equal(date(expC(90, colis(90, '2026-11-03')), T, AVANT), null);
      assert.equal(date(expC(90, colis(90, '2026-11-03')), T, T.toISOString()), null, 'livrée à t même');
      assert.equal(date(expC(90, colis(90, '2026-11-03')), T, '2026-11-10T12:00:00.001Z'), 'futurlog_non_date', 'livrée après t : en route ou au point de retrait');
      assert.equal(date(expC(90, colis(90, '2026-11-03')), T, null), 'futurlog_non_date');
      assert.equal(date(expC(90, colis(90, '2026-11-03')), T), 'futurlog_non_date');
      assert.equal(date(expC(90, colis(90, '2026-11-03'), colis(70, '2026-11-03')), T, AVANT), 'futurlog_non_date', 'un colis pas encore livré');
    });
    it('les observations gardent la priorité : retrait daté gardé, état daté gardé ; non daté par elles, daté par les faits', () => {
      const e = expC(40, colis(40, '2026-11-01'));
      assert.deepEqual(expeditionALaDate(e, { etat: 40, etatDepuis: new Date(APRES), etatAvantVuLe: new Date(APRES) }, T), { expedition: null, masque: 'futurlog_posterieur' });
      assert.deepEqual(expeditionALaDate(e, { etat: 30, etatDepuis: new Date(AVANT) }, T), { expedition: null, masque: 'futurlog_posterieur' });
      assert.deepEqual(expeditionALaDate(e, { etat: 40, etatDepuis: new Date(APRES) }, T), { expedition: e, masque: null }, 'première vue après t, ShippingDate antérieure : 40 à t');
      assert.deepEqual(expeditionALaDate(e, { etat: 40, etatDepuis: new Date(AVANT) }, T), { expedition: e, masque: null });
      const e90 = expC(90, colis(90, '2026-11-01'));
      assert.deepEqual(expeditionALaDate(e90, { etat: 90, etatDepuis: new Date(APRES), etatAvantVuLe: new Date(APRES) }, T, AVANT), { expedition: null, masque: 'futurlog_posterieur' }, 'observation contre livraison Shopify : l\'observation l\'emporte');
    });
  });

  describe('sourcesALaDate : REJEU-MASQUES-FENETRE, masque posé seulement pour un n° consulté', () => {
    const exN = (numero: string, codeEtat: number, ...c: ReturnType<typeof colis>[]): ExpeditionFuturlog => ({ numero, etat: null, codeEtat, colis: c, lignesCommande: null });
    const fenetre = [exN('#15400', 90, colis(90, '2026-11-03')), exN('#15401', 90, colis(90, '2026-11-03')), exN('#15402', 55, colis(55, '2026-11-03')), exN('#15403', 40, colis(40, '2026-11-03'))];
    const obs = async () => [{ commande: '#15403', etat: 40, etatDepuis: new Date(APRES), etatAvantVuLe: new Date(APRES) }]; // #15403 : né après t, retiré
    const sources = (commande: CommandeShopify | null, duClient: CommandeShopify[] = []) => ({
      commandeParNom: async () => commande, commandesDuClient: async () => duClient, lireExpeditions: async () => fenetre,
    } as unknown as Sources);
    const jouer = async (s0: Sources, lire: (s: Sources) => Promise<unknown>) => {
      const masques: string[] = [];
      await lire(sourcesALaDate(s0, T, obs, (m) => masques.push(m)));
      return masques;
    };
    it('fenêtre de quatre expéditions non datables ou retirées, une seule consultée : un seul masque ; aucune lecture de commande : aucun masque Futurlog', async () => {
      assert.deepEqual(await jouer(sources(cmd({ numero: '#15402' })), async (s) => { await s.lireExpeditions(T); await s.commandeParNom('#15402'); }), ['futurlog_non_date']);
      assert.deepEqual(await jouer(sources(cmd()), async (s) => { await s.lireExpeditions(T); }), [], 'fil sans commande lue');
      assert.deepEqual((await sourcesALaDate(sources(null), T, obs, () => {}).lireExpeditions(T)).map((e) => e.numero), ['#15400', '#15401', '#15402'], 'retrait inchangé');
    });
    it('expédition du fil datée : aucun masque, même si la fenêtre en compte des non datées', async () => {
      const datee = [...fenetre, exN('#15404', 40, colis(40, '2026-11-03'))];
      const s0 = { commandeParNom: async () => cmd({ numero: '#15404' }), commandesDuClient: async () => [], lireExpeditions: async () => datee } as unknown as Sources;
      assert.deepEqual(await jouer(s0, async (s) => { await s.lireExpeditions(T); await s.commandeParNom('#15404'); }), []);
    });
    it('n° consulté retiré par les observations : futurlog_posterieur ; n° consulté avant la lecture de la fenêtre : masque posé à la lecture', async () => {
      assert.deepEqual(await jouer(sources(null), async (s) => { await s.lireExpeditions(T); await s.commandeParNom('15403'); }), ['futurlog_posterieur'], 'introuvable dans Shopify : consulté quand même');
      assert.deepEqual(await jouer(sources(cmd({ numero: '#15402' })), async (s) => { await s.commandeParNom('#15402'); await s.lireExpeditions(T); }), ['futurlog_non_date']);
    });
    it('expédition consultée datée par la livraison Shopify de sa commande : aucun masque ; livrée après t ou inconnue : masquée', async () => {
      assert.deepEqual(await jouer(sources(cmd({ livraisonLe: AVANT })), async (s) => { await s.lireExpeditions(T); await s.commandeParNom('#15400'); }), []);
      assert.deepEqual(await jouer(sources(cmd({ livraisonLe: APRES })), async (s) => { await s.lireExpeditions(T); await s.commandeParNom('#15400'); }), ['futurlog_non_date']);
      assert.deepEqual(await jouer(sources(cmd()), async (s) => { await s.lireExpeditions(T); await s.commandeParNom('#15400'); }), ['futurlog_non_date'], 'livraison inconnue');
    });
    it('commandes de la cliente : chacune gardée est consultée ; créée après t : ni lue ni consultée', async () => {
      const client = [cmd({ numero: '#15401', livraisonLe: AVANT }), cmd({ numero: '#15402' }), cmd({ numero: '#15403', creeeLe: APRES })];
      assert.deepEqual(await jouer(sources(null, client), async (s) => { await s.lireExpeditions(T); await s.commandesDuClient('x', T); }), ['futurlog_non_date', 'commande_posterieure']);
    });
  });
});

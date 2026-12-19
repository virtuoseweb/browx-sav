// Lot D (tranche 7, lectures en lecture seule, fixtures anonymes) : champs ajoutés au fragment ChampsCommande (statut financier, pays, titres des lignes et
// des lignes d'expédition, dates des remboursements) et lecture dédiée des montants d'une commande (montantsDeCommande). Aucun appel réel : un faux fetch
// rend des réponses écrites à la main, aux noms de champs de la documentation Admin GraphQL 2026-01. Coût demandé de chaque requête recalculé sur son texte.
import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { incoherenceDe, montantPropose, montantsPourFiche } from '../core/remboursement.ts';
import {
  commandeParNom, decoderCommande, decoderMontants, ErreurAuthShopify, ErreurShopify, montantsDeCommande, REMBOURSEMENTS_LUS_MAX, REQUETE_MONTANTS, reessaisShopify,
  type ConfigShopify,
} from './shopify.ts';

const JETON = 'jeton-fictif-7d8e9f';
const json = (corps: unknown, statut = 200): Response => new Response(JSON.stringify(corps), { status: statut, headers: { 'content-type': 'application/json' } });
function fauxFetch(reponses: Response[]): { fetch: typeof fetch; corps: { query: string; variables: Record<string, unknown> }[] } {
  const corps: { query: string; variables: Record<string, unknown> }[] = [];
  const f = (async (_url: string | URL | Request, init?: RequestInit) => {
    corps.push(JSON.parse(String(init?.body)));
    return reponses[Math.min(corps.length - 1, reponses.length - 1)]!.clone();
  }) as typeof fetch;
  return { fetch: f, corps };
}
const config = (f: typeof fetch): ConfigShopify => ({ handle: 'boutique-fictive', clientId: 'client-fictif', clientSecret: 'secret-fictif', version: '2026-01', fetch: f });
beforeEach(() => {
  reessaisShopify.attenteBaseMs = 0;
  reessaisShopify.max = 2;
});

const eur = (amount: string, currencyCode = 'EUR') => ({ shopMoney: { amount, currencyCode } });
// Commande fictive cohérente : deux lignes (30,00 € et 15,00 € après remises de ligne), une remise de commande de 5,00 €, port 4,90 €, TVA comprise.
// Sous-total 40,00 = 45,00 − 5,00 ; total 44,90 = 40,00 + 4,90. Rien de remboursé.
export const montantsBruts = (extra: Record<string, unknown> = {}) => ({
  name: '#15400', currencyCode: 'EUR', presentmentCurrencyCode: 'EUR', taxesIncluded: true, displayFinancialStatus: 'PAID',
  totalPriceSet: eur('44.90'), subtotalPriceSet: eur('40.00'), totalDiscountsSet: eur('7.00'), totalTaxSet: eur('7.48'), totalRefundedSet: eur('0.00'),
  shippingLines: { nodes: [{ title: 'Livraison fictive en point relais', discountedPriceSet: eur('4.90') }], pageInfo: { hasNextPage: false } },
  refunds: [],
  lineItems: { nodes: [{ title: 'Produit A', quantity: 1, discountedTotalSet: eur('30.00') }, { title: 'Produit B', quantity: 3, discountedTotalSet: eur('15.00') }], pageInfo: { hasNextPage: false } },
  ...extra,
});

describe('fragment ChampsCommande : lectures ajoutées (lot D)', () => {
  const base = {
    name: '#15400', email: 'cliente.fictive@exemple.test', createdAt: '2026-11-02T09:15:00Z', cancelledAt: null, displayFulfillmentStatus: 'FULFILLED',
    totalRefundedSet: { shopMoney: { amount: '0.0' } }, customer: null, returns: { nodes: [] },
    lineItems: { nodes: [{ name: 'Produit A - 50', title: 'Produit A', quantity: 1, currentQuantity: 1 }], pageInfo: { hasNextPage: false } },
  };
  it('le fragment demande chaque champ ajouté ; aucun MoneyBag nouveau (coût du fragment inchangé hors listes bornées)', () => {
    const source = readFileSync(new URL('./shopify.ts', import.meta.url), 'utf8');
    const fragment = /fragment ChampsCommande on Order \{([\s\S]*?)\n\}`/.exec(source)![1]!;
    for (const champ of ['displayFinancialStatus', 'countryCodeV2', 'refunds(first: 5) { createdAt }', 'shippingLines(first: 5) { nodes { title } pageInfo { hasNextPage } }', 'nodes { name title quantity currentQuantity sku }']) {
      assert.ok(fragment.includes(champ), champ);
    }
    assert.equal((fragment.match(/shopMoney/g) ?? []).length, 1, 'seul totalRefundedSet, déjà lu');
  });
  it('décodage : statut financier, pays, titres, dates des remboursements', () => {
    const c = decoderCommande({
      ...base, displayFinancialStatus: 'PARTIALLY_REFUNDED', shippingAddress: { zip: '1200', company: null, countryCodeV2: 'CH' },
      refunds: [{ createdAt: '2026-11-05T10:00:00Z' }, { createdAt: '2026-11-06T11:00:00Z' }],
      shippingLines: { nodes: [{ title: 'Express fictif' }], pageInfo: { hasNextPage: false } },
    });
    assert.deepEqual([c.statutFinancier, c.pays, c.titresLignes, c.titresLivraison, c.remboursementsLe],
      ['PARTIALLY_REFUNDED', 'CH', ['Produit A'], ['Express fictif'], ['2026-11-05T10:00:00Z', '2026-11-06T11:00:00Z']]);
  });
  it('tolérance : un champ ajouté absent ou illisible vaut null et ne fait jamais échouer la commande ; listes tronquées : null', () => {
    const vide = decoderCommande(base);
    assert.deepEqual([vide.statutFinancier, vide.pays, vide.titresLivraison, vide.remboursementsLe], [null, null, null, null]);
    const hostile = decoderCommande({
      ...base, displayFinancialStatus: 'PAYEE', shippingAddress: { countryCodeV2: 'fr' },
      refunds: Array.from({ length: REMBOURSEMENTS_LUS_MAX }, () => ({ createdAt: '2026-11-05T10:00:00Z' })),
      shippingLines: { nodes: [{ title: 'A' }], pageInfo: { hasNextPage: true } },
      lineItems: { nodes: [{ name: 'X', quantity: 1, currentQuantity: 1 }], pageInfo: { hasNextPage: false } },
    });
    assert.deepEqual([hostile.statutFinancier, hostile.pays, hostile.titresLivraison, hostile.remboursementsLe, hostile.titresLignes], [null, null, null, null, null]);
    assert.equal(decoderCommande({ ...base, refunds: [{ createdAt: 'pas une date' }] }).remboursementsLe, null);
    for (const code of ['FRA', 'F', 'XX1']) assert.equal(decoderCommande({ ...base, shippingAddress: { countryCodeV2: code } }).pays, null, code);
    assert.equal(decoderCommande({ ...base, lineItems: { nodes: [{ name: 'X', title: 'X', quantity: 1, currentQuantity: 1 }], pageInfo: { hasNextPage: true } } }).titresLignes, null);
  });
  it('la commande par nom lit le fragment étendu en une seule requête', async () => {
    const { fetch, corps } = fauxFetch([json({ data: { orders: { nodes: [{ ...base, displayFinancialStatus: 'PAID' }] } } })]);
    const c = await commandeParNom(config(fetch), JETON, '#15400');
    assert.equal(c?.statutFinancier, 'PAID');
    assert.equal(corps.length, 1);
    assert.match(corps[0]!.query, /displayFinancialStatus/);
  });
});

describe('montants d\'une commande (montantsDeCommande, lot D)', () => {
  it('une requête « query » par le nom, nom revérifié ; montants en centimes, devises, lignes, port, remboursements', async () => {
    const { fetch, corps } = fauxFetch([json({ data: { orders: { nodes: [montantsBruts({ name: '#154001' }), montantsBruts()] } } })]);
    const m = await montantsDeCommande(config(fetch), JETON, '15400');
    assert.equal(corps.length, 1);
    assert.match(corps[0]!.query, /^query MontantsCommande/);
    assert.equal(corps[0]!.variables.recherche, 'name:#15400');
    assert.deepEqual(m, {
      numero: '#15400', devise: 'EUR', devisePaiement: 'EUR', taxesIncluses: true, statutFinancier: 'PAID', totalPaye: 4490, sousTotal: 4000, remises: 700, taxes: 748, dejaRembourse: 0,
      port: 490, titresLivraison: ['Livraison fictive en point relais'], remboursements: [],
      lignes: [{ titre: 'Produit A', quantite: 1, total: 3000 }, { titre: 'Produit B', quantite: 3, total: 1500 }],
      devisesLues: ['EUR', 'EUR', 'EUR', 'EUR', 'EUR', 'EUR', 'EUR', 'EUR'],
    });
  });
  it('aucune commande de ce nom exact : null ; n° hostile : refusé avant tout appel', async () => {
    const { fetch, corps } = fauxFetch([json({ data: { orders: { nodes: [montantsBruts({ name: '#15401' })] } } })]);
    assert.equal(await montantsDeCommande(config(fetch), JETON, '#15400'), null);
    for (const n of ['', '15400 OR name:*', '#15400"', 'a b']) await assert.rejects(montantsDeCommande(config(fetch), JETON, n), (e: ErreurShopify) => e.code === 'argument_invalide');
    assert.equal(corps.length, 1);
  });
  it('montant illisible ou absent : null, jamais zéro ; liste tronquée : null ; remboursements : montants et dates', () => {
    const m = decoderMontants(montantsBruts({
      totalPriceSet: { shopMoney: { amount: '44,90', currencyCode: 'EUR' } }, totalDiscountsSet: null,
      shippingLines: { nodes: [{ title: 'A', discountedPriceSet: eur('1.00') }], pageInfo: { hasNextPage: true } },
      lineItems: { nodes: [], pageInfo: { hasNextPage: true } },
      refunds: [{ createdAt: '2026-11-05T10:00:00Z', totalRefundedSet: eur('12.5') }],
    }));
    assert.deepEqual([m.totalPaye, m.remises, m.port, m.titresLivraison, m.lignes], [null, null, null, null, null]);
    assert.deepEqual(m.remboursements, [{ le: '2026-11-05T10:00:00Z', montant: 1250 }]);
    const tronques = decoderMontants(montantsBruts({ refunds: Array.from({ length: REMBOURSEMENTS_LUS_MAX }, () => ({ createdAt: null, totalRefundedSet: eur('1.00') })) }));
    assert.equal(tronques.remboursements, null);
    assert.deepEqual(decoderMontants(montantsBruts({ totalRefundedSet: eur('3.00', 'CHF') })).devisesLues.filter((d) => d !== 'EUR'), ['CHF']);
    assert.throws(() => decoderMontants({ ...montantsBruts(), name: '' }), (e: ErreurShopify) => e.code === 'forme_inattendue');
    assert.throws(() => decoderMontants(null), (e: ErreurShopify) => e.code === 'forme_inattendue');
  });
  it('payée en francs suisses (shopMoney en euros, seule la devise de paiement le dit) : devise_paiement, aucun montant ferme ; requête figée', () => {
    // Réponse possible d'une boutique en euros : currencyCode et chaque shopMoney en EUR, presentmentCurrencyCode CHF (documentation Admin GraphQL :
    // « la devise utilisée par la cliente », peut différer de celle de la boutique).
    const chf = decoderMontants(montantsBruts({ presentmentCurrencyCode: 'CHF' }));
    assert.equal(chf.devisePaiement, 'CHF');
    assert.ok(chf.devisesLues.every((d) => d === 'EUR'));
    assert.equal(incoherenceDe(chf), 'devise_paiement');
    assert.deepEqual(montantPropose('annulation_avant_expedition', montantsPourFiche(chf, 0)), { centimes: null, manques: ['devise_paiement'] });
    assert.equal(decoderMontants(montantsBruts({ presentmentCurrencyCode: undefined })).devisePaiement, null);
    assert.equal(incoherenceDe(decoderMontants(montantsBruts())), null);
    for (const champ of ['presentmentCurrencyCode', 'discountedTotalSet(withCodeDiscounts: true)']) assert.ok(REQUETE_MONTANTS.includes(champ), champ);
  });
  it('remises rendues nulles (totalDiscountsSet nullable) : prudence, montants_incoherents, jamais un faux montant (suite LOT-D-SONDE-REELLE)', () => {
    const sansRemise = montantsBruts({ totalDiscountsSet: null, subtotalPriceSet: eur('45.00'), totalPriceSet: eur('49.90') });
    assert.equal(incoherenceDe(decoderMontants(sansRemise)), 'montants_incoherents');
    assert.equal(incoherenceDe(decoderMontants({ ...sansRemise, totalDiscountsSet: eur('0.0') })), null);
  });
  it('erreurs : refus d\'accès sans réessai ; quota persistant : erreur après les réessais ; forme inattendue', async () => {
    const refus = fauxFetch([json({ errors: [{ extensions: { code: 'ACCESS_DENIED' } }] })]);
    await assert.rejects(montantsDeCommande(config(refus.fetch), JETON, '#15400'), (e: ErreurShopify) => e instanceof ErreurAuthShopify);
    assert.equal(refus.corps.length, 1);
    const quota = fauxFetch([json({ errors: [{ extensions: { code: 'THROTTLED' } }] })]);
    await assert.rejects(montantsDeCommande(config(quota.fetch), JETON, '#15400'), (e: ErreurShopify) => e.code === 'THROTTLED');
    assert.equal(quota.corps.length, reessaisShopify.max + 1);
    const essaiUnique = fauxFetch([json({ errors: [{ extensions: { code: 'THROTTLED' } }] })]);
    await assert.rejects(montantsDeCommande(config(essaiUnique.fetch), JETON, '#15400', { essais: 1 }), (e: ErreurShopify) => e.code === 'THROTTLED');
    assert.equal(essaiUnique.corps.length, 1, 'essais: 1 : aucun réessai');
    await assert.rejects(montantsDeCommande(config(fauxFetch([json({ data: { orders: null } })]).fetch), JETON, '#15400'), (e: ErreurShopify) => e.code === 'forme_inattendue');
  });
});

// Coût demandé d'un document, par la règle de Shopify (docs « GraphQL Admin API rate limits » : scalaire et énumération 0, objet 1, connexion
// dimensionnée par `first`) et la convention du dépôt (connectors/shopify.ts, commentaire du coût des lignes : connexion = 2 + first × nœud, `pageInfo`
// compris dans les 2) ; une liste bornée par `first` sans `nodes` (Order.refunds) : first × objet. Fragments développés.
interface Champ { nom: string; enfants: Champ[] | null }
export function coutDemande(document: string): number {
  const fragments = new Map<string, string>();
  for (const m of document.matchAll(/fragment (\w+) on \w+ \{([\s\S]*?)\n\}/g)) fragments.set(m[1]!, m[2]!);
  let texte = document.replace(/fragment \w+ on \w+ \{[\s\S]*?\n\}/g, '');
  for (let n = 0; n < 5; n++) texte = texte.replace(/\.\.\.(\w+)/g, (_t, nom: string) => fragments.get(nom)!);
  const jetons: readonly string[] = texte.match(/\w+(?:\([^)]*\))?|[{}]/g) ?? [];
  let i = jetons.indexOf('{');
  const jeton = (k: number): string | undefined => jetons[k]; // lecture non rétrécie : i avance dans la boucle
  const selection = (): Champ[] => {
    const champs: Champ[] = [];
    i += 1;
    while (jeton(i) !== '}') {
      const nom = jetons[i]!;
      i += 1;
      if (jeton(i) === '{') { champs.push({ nom, enfants: selection() }); i += 1; } else champs.push({ nom, enfants: null });
    }
    return champs;
  };
  const cout = (c: Champ): number => {
    if (c.enfants === null || c.nom.startsWith('pageInfo')) return 0;
    const first = /\bfirst: (\d+)/.exec(c.nom);
    if (first === null) return 1 + c.enfants.reduce((a, x) => a + cout(x), 0);
    const noeuds = c.enfants.find((x) => x.nom === 'nodes');
    if (noeuds !== undefined) return 2 + Number(first[1]) * (1 + noeuds.enfants!.reduce((a, x) => a + cout(x), 0));
    return Number(first[1]) * (1 + c.enfants.reduce((a, x) => a + cout(x), 0));
  };
  return selection().reduce((a, c) => a + cout(c), 0);
}

describe('coût des requêtes (lot D)', () => {
  it('recalcul sur le texte : la lecture des montants reste sous les 1000 points d\'une requête ; le chiffre du commentaire est celui calculé', () => {
    const c = coutDemande(REQUETE_MONTANTS);
    assert.ok(c > 400 && c < 1000, String(c));
    // Contrôle de l'outil sur un document dont le coût se compte à la main : 2 + 3 × (1 + 1 + 2 × (1 + 1)) = 20.
    assert.equal(coutDemande('query X { orders(first: 3) { nodes { name customer { id } lineItems(first: 2) { nodes { title variant { id } } } } } }'), 2 + 3 * (1 + 1 + 2 + 2 * (1 + 1)));
    const source = readFileSync(new URL('./shopify.ts', import.meta.url), 'utf8');
    assert.ok(source.includes(`= ${c} points, sous les 1000`), `commentaire de REQUETE_MONTANTS à ${c}`);
  });
  it('fragment étendu : commande par nom et page de commandes d\'un client restent sous les 1000 points ; ajout du lot D mesuré', () => {
    const source = readFileSync(new URL('./shopify.ts', import.meta.url), 'utf8');
    const champs = /const CHAMPS = `([\s\S]*?)`;/.exec(source)![1]!;
    // SUIVI-COLIS-1202 : la recherche par n° ajoute le fragment SuiviExpeditions (événements d'expédition), la page du client non.
    const suivi = /const SUIVI_EXPEDITIONS = `([\s\S]*?)`;/.exec(source)![1]!;
    const doc = (nom: string) => {
      const m = new RegExp(`const REQUETE_${nom} = \x60([^\x60]*?)\\$\\{CHAMPS\\}(\\$\\{SUIVI_EXPEDITIONS\\})?\x60`).exec(source)!;
      return `${m[1]!}${champs}${m[2] === undefined ? '' : suivi}`;
    };
    const avant = champs.replace(' displayFinancialStatus', '').replace(' countryCodeV2', '').replace(/\n  refunds\(first: 5\) \{ createdAt \}/, '')
      .replace(/\n  shippingLines\(first: 5\) \{ nodes \{ title \} pageInfo \{ hasNextPage \} \}/, '');
    const parNom = coutDemande(doc('PAR_NOM'));
    const duClient = coutDemande(doc('DU_CLIENT'));
    assert.ok(parNom < 1000 && duClient < 1000, `${parNom} ${duClient}`);
    assert.ok(doc('PAR_NOM').includes('...SuiviExpeditions') && !doc('DU_CLIENT').includes('SuiviExpeditions'));
    // Point D (SUIVI-COLIS-1202) : aucune date promise demandée à Shopify, ni ville, adresse ou message d'événement.
    for (const champ of ['estimatedDeliveryAt', 'city', 'address1', 'message', 'province', 'zip']) assert.ok(!new RegExp(`\\b${champ}\\b`).test(suivi), champ);
    // Lot D : refunds (5 × 1) et shippingLines (2 + 5 × 1) par commande, scalaires gratuits.
    assert.equal(coutDemande(`query X { orders(first: 5) { nodes { ...ChampsCommande } } }${champs}`) - coutDemande(`query X { orders(first: 5) { nodes { ...ChampsCommande } } }${avant}`), 5 * 12);
  });
});

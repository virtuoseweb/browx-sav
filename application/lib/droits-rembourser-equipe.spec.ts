// Bouton « Rembourser » de la page d'une demande (REMBOURSEMENT-EQUIPE-1219) : droits et contrôles de l'action serveur
// (app/(app)/dossiers/[id]/commandes-rembourser.ts preparerRemboursementEquipe) par un APPEL de l'action, jamais par une lecture de la source. Seules la
// session (auth.ts), la redirection (next/navigation), le rafraîchissement (next/cache) et l'accès à la base (lib/base.ts) sont remplacés ; la garde
// de rôle (store/reglages.ts roleDe), la lecture du dossier (store/vue-client.ts), la relecture de Shopify (lib/lecture-directe.ts, vrai connecteur
// derrière un fetch FICTIF : aucun appel réel) et le magasin (store/remboursements.ts creerFicheEquipe) sont les vrais. Hors liste : /connexion avant
// toute lecture. Sur base jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées) : fiche écrite, double clic, montant au-delà du reste.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, before, beforeEach, describe, it } from 'node:test';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import { lireFiche } from '../../store/remboursements.ts';

const MYRIAM = 'myriam@exemple.test';
const INCONNUE = 'quelquun@exemple.test';
let courante = MYRIAM;
const lectures: string[] = [];
class Redirection extends Error {
  cible: string;
  constructor(cible: string) { super(cible); this.cible = cible; }
}
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
let reelle: Base | null = null;
process.env.ADRESSES_ADMIN = 'simon@exemple.test';
const doublures = globalThis as unknown as Record<string, unknown>;
doublures.__rembourserEquipe = {
  auth: async () => ({ user: { email: courante } }),
  autorisee: (a: string) => a === MYRIAM,
  redirect: (cible: string) => { throw new Redirection(cible); },
  revalidatePath: () => {},
  base: () => {
    lectures.push('base');
    if (reelle === null) throw new Error('base lue');
    return reelle;
  },
};
const module_ = (noms: string[]): string => `data:text/javascript,${encodeURIComponent(noms.map((n) => `export const ${n} = (...a) => globalThis.__rembourserEquipe.${n}(...a);`).join('\n'))}`;
registerHooks({
  resolve(specifier, context, suite) {
    if (specifier === 'server-only') return { url: 'data:text/javascript,export {}', shortCircuit: true };
    if (context.parentURL?.includes('/commandes-rembourser.ts')) {
      if (specifier === 'next/navigation') return { url: module_(['redirect']), shortCircuit: true };
      if (specifier === 'next/cache') return { url: module_(['revalidatePath']), shortCircuit: true };
      if (specifier.endsWith('/auth.ts')) return { url: module_(['auth', 'autorisee']), shortCircuit: true };
      if (specifier.endsWith('/lib/base.ts')) return { url: module_(['base']), shortCircuit: true };
    }
    return suite(specifier, context);
  },
});

const { preparerRemboursementEquipe } = await import('../app/(app)/dossiers/[id]/commandes-rembourser.ts');
const formulaire = (champs: Record<string, string>): FormData => {
  const f = new FormData();
  for (const [k, v] of Object.entries(champs)) f.set(k, v);
  return f;
};
const issue = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return 'aucune';
  } catch (e) {
    return e instanceof Redirection ? `redirection ${e.cible}` : `erreur ${(e as Error).message}`;
  }
};
const MOTIF = 'Geste commercial décidé';

describe('hors liste et contrôles avant la base', () => {
  it('hors liste ou session vide : /connexion, base jamais lue', async () => {
    lectures.length = 0;
    for (const qui of [INCONNUE, '']) {
      courante = qui;
      assert.equal(await issue(preparerRemboursementEquipe(formulaire({ dossier: '4', commande: '#15432', montant: '12,50', motif: MOTIF, confirme: '1250' }))), 'redirection /connexion');
    }
    assert.deepEqual(lectures, []);
  });
  it('motif trop court, montant illisible ou nul, case absente ou cochée pour un autre montant : refusés sans lire la base ; dossier illisible : la liste', async () => {
    courante = MYRIAM;
    lectures.length = 0;
    const r = (c: Record<string, string>) => issue(preparerRemboursementEquipe(formulaire({ dossier: '4', commande: '#15432', montant: '12,50', motif: MOTIF, confirme: '1250', ...c })));
    assert.equal(await r({ motif: ' a ' }), 'redirection /dossiers/4?rembourser=motif_invalide');
    assert.equal(await r({ montant: 'douze' }), 'redirection /dossiers/4?rembourser=montant_invalide');
    assert.equal(await r({ montant: '0' }), 'redirection /dossiers/4?rembourser=montant_invalide');
    assert.equal(await r({ confirme: '' }), 'redirection /dossiers/4?rembourser=confirmation_requise');
    assert.equal(await r({ confirme: 'oui' }), 'redirection /dossiers/4?rembourser=confirmation_requise');
    assert.equal(await r({ confirme: '3000' }), 'redirection /dossiers/4?rembourser=confirmation_requise', 'case cochée pour le montant prérempli, puis montant changé');
    assert.equal(await r({ dossier: '../x' }), 'redirection /remboursements');
    assert.deepEqual(lectures, []);
  });
});

// Shopify FICTIF derrière le fetch global (même forme que lib/droits-remboursement.spec.ts) : 50,00 € payés, `rembourse` déjà remboursé.
const shopify = { rembourse: '0.00', statut: 'PAID', devise: 'EUR', appels: [] as string[] };
const ENV_SHOPIFY = { SHOPIFY_STORE_HANDLE: 'boutique-fictive', SHOPIFY_CLIENT_ID: 'client-fictif', SHOPIFY_CLIENT_SECRET: 'secret-fictif', SHOPIFY_API_VERSION: '2026-01' };
const fetchReel = globalThis.fetch;
const eur = (amount: string) => ({ shopMoney: { amount, currencyCode: 'EUR' } });
const fauxShopify = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = String(url);
  shopify.appels.push(u);
  if (u === 'https://boutique-fictive.myshopify.com/admin/oauth/access_token') return Response.json({ access_token: 'jeton-fictif', expires_in: 86399, scope: 'read_orders' });
  if (u !== 'https://boutique-fictive.myshopify.com/admin/api/2026-01/graphql.json') throw new Error(`adresse interdite au test : ${u}`);
  const { query, variables } = JSON.parse(String(init?.body)) as { query: string; variables: { recherche: string } };
  if (/^\s*mutation/.test(query)) throw new Error('écriture interdite au test');
  return Response.json({ data: { orders: { nodes: [{
    name: variables.recherche.replace('name:', ''), currencyCode: 'EUR', presentmentCurrencyCode: shopify.devise, taxesIncluded: true, displayFinancialStatus: shopify.statut, totalPriceSet: eur('50.00'), subtotalPriceSet: eur('44.10'),
    totalDiscountsSet: eur('0.00'), totalTaxSet: eur('8.33'), totalRefundedSet: eur(shopify.rembourse), refunds: null,
    shippingLines: { nodes: [{ title: 'Livraison fictive', discountedPriceSet: eur('5.90') }], pageInfo: { hasNextPage: false } },
    lineItems: { nodes: [{ title: 'Produit fictif', quantity: 1, discountedTotalSet: eur('44.10') }], pageInfo: { hasNextPage: false } },
  }] } } });
}) as typeof fetch;

describe('préparer un remboursement sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let dossierId = 0;
  before(() => {
    reelle = ouvrir(URL_BASE!);
    Object.assign(process.env, ENV_SHOPIFY);
    globalThis.fetch = fauxShopify;
  });
  after(async () => {
    await reelle?.fermer(); reelle = null;
    globalThis.fetch = fetchReel;
    for (const k of Object.keys(ENV_SHOPIFY)) delete process.env[k];
  });
  beforeEach(async () => {
    courante = MYRIAM;
    await reelle!.sql`truncate fiches_remboursement, journal_reglages, dossiers_fils, dossiers, fils restart identity cascade`;
    const [d] = await reelle!.sql`insert into dossiers (commande, etat, maj_le) values ('#15432', 'AUTO', now()) returning id`;
    dossierId = d!.id as number;
    Object.assign(shopify, { rembourse: '0.00', statut: 'PAID', devise: 'EUR', appels: [] });
  });
  const preparer = (c: Record<string, string> = {}) => issue(preparerRemboursementEquipe(formulaire({ dossier: String(dossierId), commande: '#15432', montant: '12,50', motif: MOTIF, confirme: '1250', ...c })));
  const fiches = async () => (await reelle!.sql`select id, regle, etat, montant_propose_centimes, deja_rembourse_centimes, demandee_par from fiches_remboursement order by id`)
    .map((f) => `${f.regle}:${f.etat}:${f.montant_propose_centimes}:${f.deja_rembourse_centimes}:${f.demandee_par}`);

  it('montant partiel confirmé : fiche `demande_equipe` à valider, montant saisi, déjà remboursé relu, auteur de la session ; aucune écriture vers Shopify', async () => {
    assert.equal(await preparer(), `redirection /dossiers/${dossierId}?rembourser=creee`);
    assert.deepEqual(await fiches(), [`demande_equipe:a_valider:1250:0:${MYRIAM}`]);
    const [f] = await reelle!.sql`select id from fiches_remboursement`;
    assert.equal((await lireFiche(reelle!.db, f!.id))?.motifDemande, MOTIF);
    assert.ok(shopify.appels.length > 0, 'commande relue dans Shopify');
  });

  it('double clic : une seule fiche, le second lit « déjà ouvert »', async () => {
    assert.equal(await preparer(), `redirection /dossiers/${dossierId}?rembourser=creee`);
    assert.equal(await preparer(), `redirection /dossiers/${dossierId}?rembourser=fiche_ouverte`);
    assert.equal((await fiches()).length, 1);
  });

  it('au-delà de ce qui reste (50,00 − 40,00 déjà remboursés), commande d\'une autre demande, autre devise, non payée : rien écrit', async () => {
    shopify.rembourse = '40.00';
    shopify.statut = 'PARTIALLY_REFUNDED';
    assert.equal(await preparer({ montant: '10,01', confirme: '1001' }), `redirection /dossiers/${dossierId}?rembourser=depasse_le_reste`);
    assert.equal(await preparer({ commande: '#15433' }), `redirection /dossiers/${dossierId}?rembourser=commande_inconnue`);
    shopify.devise = 'CHF';
    assert.equal(await preparer(), `redirection /dossiers/${dossierId}?rembourser=devise`);
    Object.assign(shopify, { devise: 'EUR', statut: 'PENDING', rembourse: '0.00' });
    assert.equal(await preparer(), `redirection /dossiers/${dossierId}?rembourser=non_payee`);
    assert.deepEqual(await fiches(), []);
    Object.assign(shopify, { statut: 'PARTIALLY_REFUNDED', rembourse: '40.00' });
    assert.equal(await preparer({ montant: '10', confirme: '1000' }), `redirection /dossiers/${dossierId}?rembourser=creee`, 'exactement ce qui reste');
    assert.deepEqual(await fiches(), [`demande_equipe:a_valider:1000:4000:${MYRIAM}`]);
  });

  it('Shopify non configuré : rien écrit, « relecture impossible »', async () => {
    delete process.env.SHOPIFY_STORE_HANDLE;
    try {
      assert.equal(await preparer(), `redirection /dossiers/${dossierId}?rembourser=restant_inconnu`);
    } finally {
      process.env.SHOPIFY_STORE_HANDLE = ENV_SHOPIFY.SHOPIFY_STORE_HANDLE;
    }
    assert.deepEqual(await fiches(), []);
  });
});

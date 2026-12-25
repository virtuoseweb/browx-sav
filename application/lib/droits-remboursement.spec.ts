// Fiche de feu vert du remboursement (H9, tranche 5) : droits et gestes des actions serveur de /remboursements par un APPEL des actions
// (validerRemboursement, refuserRemboursement, remboursementFait), jamais par une lecture de la source. Seules la session (auth.ts), la redirection
// (next/navigation) et le rafraîchissement (next/cache) sont remplacés ; la garde de rôle (roleDe, store/reglages.ts) et le magasin
// (store/remboursements.ts) sont les vrais. Hors liste : renvoi vers /connexion avant toute lecture de la base. Sur base jetable locale
// (SAV_TEST_DATABASE_URL, migrations appliquées) : chaque geste écrit en base, un double clic lit « déjà fait », une fiche d'essai refuse tout geste.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, before, beforeEach, describe, it } from 'node:test';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import { creerFiche, lireFiche } from '../../store/remboursements.ts';
import { creerGeste } from '../../store/gestes.ts';

const MYRIAM = 'myriam@exemple.test';
const CINDY = 'cindy@exemple.test';
const INCONNUE = 'quelquun@exemple.test';
const SIMON = 'simon@exemple.test'; // administration (ADRESSES_ADMIN)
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
doublures.__droitsRemboursement = {
  auth: async () => ({ user: { email: courante } }),
  autorisee: (a: string) => a === MYRIAM || a === CINDY || a === SIMON,
  redirect: (cible: string) => { throw new Redirection(cible); },
  revalidatePath: () => {},
  base: () => {
    lectures.push('base');
    if (reelle === null) throw new Error('base lue');
    return reelle;
  },
};
const module_ = (noms: string[]): string => `data:text/javascript,${encodeURIComponent(noms.map((n) => `export const ${n} = (...a) => globalThis.__droitsRemboursement.${n}(...a);`).join('\n'))}`;
registerHooks({
  resolve(specifier, context, suite) {
    if (specifier === 'server-only') return { url: 'data:text/javascript,export {}', shortCircuit: true };
    if (context.parentURL?.includes('/remboursements/commandes-remboursement.ts')) {
      if (specifier === 'next/navigation') return { url: module_(['redirect']), shortCircuit: true };
      if (specifier === 'next/cache') return { url: module_(['revalidatePath']), shortCircuit: true };
      if (specifier.endsWith('/auth.ts')) return { url: module_(['auth', 'autorisee']), shortCircuit: true };
      if (specifier.endsWith('/lib/base.ts')) return { url: module_(['base']), shortCircuit: true };
    }
    return suite(specifier, context);
  },
});

const actions = await import('../app/(app)/remboursements/commandes-remboursement.ts');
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

describe('hors liste', () => {
  it('les trois gestes renvoient vers /connexion, base jamais lue', async () => {
    courante = INCONNUE;
    lectures.length = 0;
    assert.equal(await issue(actions.validerRemboursement(formulaire({ id: '1', confirme: 'oui', retour: '/remboursements' }))), 'redirection /connexion');
    assert.equal(await issue(actions.refuserRemboursement(formulaire({ id: '1', motif: 'non due', retour: '/remboursements' }))), 'redirection /connexion');
    assert.equal(await issue(actions.remboursementFait(formulaire({ id: '1', retour: '/remboursements' }))), 'redirection /connexion');
    assert.equal(await issue(actions.annulerValidationRemboursement(formulaire({ id: '1', confirme: 'oui' }))), 'redirection /connexion');
    assert.equal(await issue(actions.remboursementSansObjet(formulaire({ id: '1', confirme: 'oui' }))), 'redirection /connexion');
    assert.deepEqual(lectures, []);
  });
  it('session vide : renvoyée vers /connexion', async () => {
    courante = '';
    assert.equal(await issue(actions.validerRemboursement(formulaire({ id: '1', confirme: 'oui' }))), 'redirection /connexion');
  });
});

describe('contrôles avant la base', () => {
  it('sans case cochée, motif trop court, id illisible : refusés sans lire la base ; un retour libre revient à la liste', async () => {
    courante = MYRIAM;
    lectures.length = 0;
    assert.equal(await issue(actions.validerRemboursement(formulaire({ id: '1', retour: '/dossiers/4' }))), 'redirection /dossiers/4?remboursement=confirmation_requise');
    assert.equal(await issue(actions.refuserRemboursement(formulaire({ id: '1', motif: '  a ', retour: '/remboursements' }))), 'redirection /remboursements?remboursement=motif_invalide');
    assert.equal(await issue(actions.remboursementFait(formulaire({ id: 'x', retour: 'https://ailleurs.invalid/' }))), 'redirection /remboursements?remboursement=introuvable');
    assert.equal(await issue(actions.annulerValidationRemboursement(formulaire({ id: '1' }))), 'redirection /remboursements?remboursement=confirmation_annulation');
    assert.equal(await issue(actions.remboursementSansObjet(formulaire({ id: '1', retour: '/dossiers/4' }))), 'redirection /dossiers/4?remboursement=confirmation_sans_objet');
    assert.deepEqual(lectures, []);
  });
});

// Lot D, REMBOURSEMENT-RELECTURE : Shopify FICTIF derrière le fetch global (aucun appel réel ; toute autre adresse est refusée). Le vrai connecteur
// (connectors/shopify.ts montantsDeCommande) et le vrai lecteur borné de l'application (lib/lecture-directe.ts lireMontantsShopify) lisent sa réponse.
const shopify = { rembourse: '0.00', statut: 200, appels: [] as string[] };
const ENV_SHOPIFY = { SHOPIFY_STORE_HANDLE: 'boutique-fictive', SHOPIFY_CLIENT_ID: 'client-fictif', SHOPIFY_CLIENT_SECRET: 'secret-fictif', SHOPIFY_API_VERSION: '2026-01' };
const fetchReel = globalThis.fetch;
const eur = (amount: string) => ({ shopMoney: { amount, currencyCode: 'EUR' } });
const fauxShopify = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = String(url);
  shopify.appels.push(u);
  if (u === 'https://boutique-fictive.myshopify.com/admin/oauth/access_token') return Response.json({ access_token: 'jeton-fictif', expires_in: 86399, scope: 'read_orders' });
  if (u !== 'https://boutique-fictive.myshopify.com/admin/api/2026-01/graphql.json') throw new Error(`adresse interdite au test : ${u}`);
  if (shopify.statut !== 200) return new Response('{}', { status: shopify.statut });
  const { variables } = JSON.parse(String(init?.body)) as { variables: { recherche: string } };
  return Response.json({ data: { orders: { nodes: [{
    name: variables.recherche.replace('name:', ''), currencyCode: 'EUR', presentmentCurrencyCode: 'EUR', taxesIncluded: true, displayFinancialStatus: 'PAID', totalPriceSet: eur('50.00'), subtotalPriceSet: eur('44.10'),
    totalDiscountsSet: eur('0.00'), totalTaxSet: eur('8.33'), totalRefundedSet: eur(shopify.rembourse), refunds: null,
    shippingLines: { nodes: [{ title: 'Livraison fictive', discountedPriceSet: eur('5.90') }], pageInfo: { hasNextPage: false } },
    lineItems: { nodes: [{ title: 'Produit fictif', quantity: 1, discountedTotalSet: eur('44.10') }], pageInfo: { hasNextPage: false } },
  }] } } });
}) as typeof fetch;

describe('gestes sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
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
    await reelle!.sql`truncate fiches_remboursement, journal_reglages, dossiers_fils, dossiers, fils restart identity cascade`;
    await reelle!.sql`insert into fils (id, etat) values ('cccccccccccccccc', 'AUTO')`;
    const [d] = await reelle!.sql`insert into dossiers (commande, etat, maj_le) values ('#15432', 'AUTO', now()) returning id`;
    await reelle!.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d!.id}, 'cccccccccccccccc')`;
    dossierId = d!.id as number;
    Object.assign(shopify, { rembourse: '0.00', statut: 200, appels: [] });
  });
  const fiche = async (simulee = false): Promise<number> => {
    const r = await creerFiche(reelle!.db, { dossierId, commande: '#15432', regle: 'non_retire_revenu', simulee, montants: { totalPaye: 5000, portInitial: 590, dejaRembourse: 0 } });
    return r.id;
  };

  it('valider : auteur et heure gardés en base ; le double clic et la seconde personne lisent « déjà »', async () => {
    const id = await fiche();
    courante = MYRIAM;
    assert.equal(await issue(actions.validerRemboursement(formulaire({ id: String(id), confirme: 'oui', retour: '/remboursements' }))), 'redirection /remboursements?remboursement=validee');
    let f = await lireFiche(reelle!.db, id);
    assert.equal(f?.etat, 'a_faire_shopify');
    assert.equal(f?.valideePar, MYRIAM);
    assert.ok(f?.valideeLe instanceof Date);
    assert.equal(await issue(actions.validerRemboursement(formulaire({ id: String(id), confirme: 'oui' }))), 'redirection /remboursements?remboursement=deja');
    courante = CINDY;
    assert.equal(await issue(actions.refuserRemboursement(formulaire({ id: String(id), motif: 'pas due' }))), 'redirection /remboursements?remboursement=deja');
    f = await lireFiche(reelle!.db, id);
    assert.equal(f?.valideePar, MYRIAM);
    assert.equal(f?.refuseePar, null);
    shopify.rembourse = '44.10'; // Cindy a remboursé dans Shopify
    assert.equal(await issue(actions.remboursementFait(formulaire({ id: String(id), retour: `/dossiers/${dossierId}` }))), `redirection /dossiers/${dossierId}?remboursement=faite`);
    f = await lireFiche(reelle!.db, id);
    assert.equal(f?.etat, 'faite');
    assert.equal(f?.faitePar, CINDY);
    assert.equal(f?.differenceRelueCentimes, 4410, 'différence relue dans Shopify, jamais le total');
    assert.equal(await issue(actions.remboursementFait(formulaire({ id: String(id) }))), 'redirection /remboursements?remboursement=deja');
  });
  it('lot D, relecture par l’action : fiche périmée (somme changée dans Shopify) refusée sans écrire ; « Je l’ai fait » sans nouveau remboursement refusé', async () => {
    const id = await fiche();
    courante = MYRIAM;
    shopify.rembourse = '12.50';
    assert.equal(await issue(actions.validerRemboursement(formulaire({ id: String(id), confirme: 'oui' }))), 'redirection /remboursements?remboursement=perimee');
    assert.equal((await lireFiche(reelle!.db, id))?.etat, 'a_valider');
    assert.ok(shopify.appels.some((u) => u.endsWith('/graphql.json')), 'la commande a été relue');
    shopify.rembourse = '0.00';
    assert.equal(await issue(actions.validerRemboursement(formulaire({ id: String(id), confirme: 'oui' }))), 'redirection /remboursements?remboursement=validee');
    assert.equal(await issue(actions.remboursementFait(formulaire({ id: String(id) }))), 'redirection /remboursements?remboursement=rien_rembourse');
    assert.equal((await lireFiche(reelle!.db, id))?.etat, 'a_faire_shopify');
  });
  it('revue H13 : fiche que le service rembourse (preuve posée, envois ouverts) : « Je valide » ne dit jamais « faites-le dans Shopify »', async () => {
    const [p] = await reelle!.sql`insert into passages (statut, mode, version_api_shopify) values ('reussi', 'ombre', '2026-04') returning id`;
    const [x] = await reelle!.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, decide_le)
      values (${p!.id}, 'cccccccccccccccc', 'm1', 'v', 'exception', 'exception', '[]'::jsonb, 'intention_annulation_sans_flux', '§3.1', false, ${dossierId}, now()) returning id`;
    const g = await creerGeste(reelle!.db, { dossierId, decisionId: x!.id as number, filId: 'cccccccccccccccc', messageGmail: 'm1', commande: '#15432', type: 'annulation', voie: 'ticket_f6', position: 'confirme', empreinteAdresse: null, paysGarde: null });
    const liee = async () => {
      const { id } = await creerFiche(reelle!.db, { dossierId, commande: '#15432', regle: 'annulation_avant_expedition', simulee: false, montants: { totalPaye: 5000, portInitial: 590, dejaRembourse: 0 } });
      await reelle!.sql`update fiches_remboursement set geste_id = ${g.id} where id = ${id}`;
      return id;
    };
    const cles = ['geste_remboursement', 'preuve_refundcreate', 'envoi_manuel_actif'];
    try {
      courante = MYRIAM;
      // Production actuelle (aucun réglage) : une personne rembourse, le retour le lui dit.
      const a = await liee();
      assert.equal(await issue(actions.validerRemboursement(formulaire({ id: String(a), confirme: 'oui' }))), 'redirection /remboursements?remboursement=validee');
      await reelle!.sql`delete from fiches_remboursement where id = ${a}`; // une seule fiche par commande et règle
      for (const [cle, v] of [['geste_remboursement', 'confirme'], ['preuve_refundcreate', 'oui'], ['envoi_manuel_actif', 'oui']]) {
        await reelle!.sql`insert into parametres (cle, valeur) values (${cle}, ${v}) on conflict (cle) do update set valeur = excluded.valeur`;
      }
      const b = await liee();
      assert.equal(await issue(actions.validerRemboursement(formulaire({ id: String(b), confirme: 'oui' }))), 'redirection /remboursements?remboursement=validee_service');
      assert.equal((await lireFiche(reelle!.db, b))?.etat, 'a_faire_shopify');
    } finally {
      await reelle!.sql`delete from parametres where cle in ${reelle!.sql(cles)}`;
      await reelle!.sql`delete from fiches_remboursement where geste_id = ${g.id}`;
      await reelle!.sql`delete from gestes where id = ${g.id}`;
      await reelle!.sql`delete from decisions where passage_id = ${p!.id}`;
      await reelle!.sql`delete from passages where id = ${p!.id}`;
    }
  });
  it('REMBOURSER-ET-PREVENIR-1225 : montant saisi et validé d’un seul clic ; au-delà du reste ou case d’un autre montant : aucune fiche ; e-mail impossible à préparer : dit, le remboursement reste validé', async () => {
    courante = MYRIAM;
    const champs = { dossier: String(dossierId), commande: '#15432', motif: 'Demande de la cliente', retour: '/remboursements' };
    const n = async () => Number((await reelle!.sql`select count(*)::int as n from fiches_remboursement`)[0]!.n);
    assert.equal(await issue(actions.rembourserEtPrevenir(formulaire({ ...champs, montant: '60', confirme: '6000' }))), 'redirection /remboursements?rembourser=depasse_le_reste');
    assert.equal(await issue(actions.rembourserEtPrevenir(formulaire({ ...champs, montant: '12,50', confirme: '1000' }))), 'redirection /remboursements?rembourser=confirmation_requise');
    assert.equal(await n(), 0);
    assert.equal(await issue(actions.rembourserEtPrevenir(formulaire({ ...champs, montant: '12,50', confirme: '1250' }))), 'redirection /remboursements?remboursement=validee');
    const [f] = await reelle!.sql`select regle, etat, montant_propose_centimes as m, validee_par as par from fiches_remboursement`;
    assert.deepEqual({ ...f }, { regle: 'demande_equipe', etat: 'a_faire_shopify', m: 1250, par: MYRIAM });
    await reelle!.sql`truncate fiches_remboursement restart identity cascade`;
    // Gmail non configuré ici : la réponse demandée n'est pas préparée ; un texte où le montant manque encore, non plus.
    for (const reponse_texte of ['Bonjour, nous avons remboursé 12,50 €.', 'Bonjour, nous avons remboursé [montant].']) {
      assert.equal(await issue(actions.rembourserEtPrevenir(formulaire({ ...champs, montant: '12,50', confirme: '1250', prevenir: 'oui', reponse_fil: 'cccccccccccccccc', reponse_texte }))), 'redirection /remboursements?remboursement=validee_sans_reponse');
      assert.equal(Number((await reelle!.sql`select count(*)::int as n from envois_manuels`)[0]!.n), 0);
      await reelle!.sql`truncate fiches_remboursement restart identity cascade`;
    }
  });
  it('REMBOURSER-ET-PREVENIR-1225 : la fiche sans montant est reprise, jamais une seconde ; une page restée ouverte après un remboursement ne peut pas en lancer un autre', async () => {
    courante = MYRIAM;
    const { id } = await creerFiche(reelle!.db, { dossierId, commande: '#15432', regle: 'sans_regle' as never, simulee: false, montants: { totalPaye: 5000, dejaRembourse: 0 } });
    const champs = { dossier: String(dossierId), commande: '#15432', motif: 'Demande de la cliente', retour: '/remboursements', montant: '12,50', confirme: '1250', restant: '5000' };
    assert.equal(await issue(actions.rembourserEtPrevenir(formulaire(champs))), 'redirection /remboursements?remboursement=validee');
    const fiches = async () => (await reelle!.sql`select id, regle, etat, montant_propose_centimes as m from fiches_remboursement order by id`).map((f) => ({ ...f }));
    assert.deepEqual(await fiches(), [{ id, regle: 'demande_equipe', etat: 'a_faire_shopify', m: 1250 }], 'la même fiche, une seule');
    assert.equal(await issue(actions.rembourserEtPrevenir(formulaire(champs))), 'redirection /remboursements?rembourser=fiche_ouverte', 'second clic');
    shopify.rembourse = '12.50';
    assert.equal(await issue(actions.remboursementFait(formulaire({ id: String(id) }))), 'redirection /remboursements?remboursement=faite');
    assert.equal(await issue(actions.rembourserEtPrevenir(formulaire(champs))), 'redirection /remboursements?rembourser=restant_change', 'page ouverte avant le remboursement');
    assert.equal((await fiches()).length, 1);
  });
  it('lot D, Shopify indisponible (HTTP 500) ou non configuré : le geste passe, et le retour dit « non relu »', async () => {
    const id = await fiche();
    courante = MYRIAM;
    shopify.statut = 500;
    assert.equal(await issue(actions.validerRemboursement(formulaire({ id: String(id), confirme: 'oui' }))), 'redirection /remboursements?remboursement=validee_non_relue');
    for (const k of Object.keys(ENV_SHOPIFY)) delete process.env[k];
    try {
      const avant = shopify.appels.length;
      assert.equal(await issue(actions.remboursementFait(formulaire({ id: String(id) }))), 'redirection /remboursements?remboursement=faite_non_relue');
      assert.equal(shopify.appels.length, avant, 'non configuré : aucun appel');
    } finally {
      Object.assign(process.env, ENV_SHOPIFY);
    }
    const f = await lireFiche(reelle!.db, id);
    assert.deepEqual([f?.etat, f?.differenceRelueCentimes], ['faite', null]);
  });
  it('lot D, somme gardée inconnue (fiche sans déjà remboursé) : relue mais jamais comparée ; le retour dit « non relu », jamais « validé » ni « fait »', async () => {
    const { id } = await creerFiche(reelle!.db, { dossierId, commande: '#15432', regle: 'sans_regle', simulee: false, montants: {} });
    assert.equal((await lireFiche(reelle!.db, id))?.dejaRembourseCentimes, null);
    courante = MYRIAM;
    shopify.rembourse = '12.50';
    assert.equal(await issue(actions.validerRemboursement(formulaire({ id: String(id), confirme: 'oui' }))), 'redirection /remboursements?remboursement=validee_non_relue');
    assert.ok(shopify.appels.some((u) => u.endsWith('/graphql.json')), 'la commande a bien été relue');
    assert.equal(await issue(actions.remboursementFait(formulaire({ id: String(id) }))), 'redirection /remboursements?remboursement=faite_non_relue');
    const f = await lireFiche(reelle!.db, id);
    assert.deepEqual([f?.etat, f?.differenceRelueCentimes], ['faite', null]);
  });
  it('« Je l’ai fait » avant la validation : refusé, rien n’est écrit', async () => {
    const id = await fiche();
    courante = MYRIAM;
    assert.equal(await issue(actions.remboursementFait(formulaire({ id: String(id) }))), 'redirection /remboursements?remboursement=deja');
    assert.equal((await lireFiche(reelle!.db, id))?.etat, 'a_valider');
  });
  it('refuser : motif nettoyé gardé, auteur et heure gardés', async () => {
    const id = await fiche();
    courante = CINDY;
    assert.equal(await issue(actions.refuserRemboursement(formulaire({ id: String(id), motif: '  la cliente   a renoncé ' }))), 'redirection /remboursements?remboursement=refusee');
    const f = await lireFiche(reelle!.db, id);
    assert.equal(f?.etat, 'refusee');
    assert.equal(f?.refuseePar, CINDY);
    assert.equal(f?.motifRefus, 'la cliente a renoncé');
  });
  it('fiche d’essai : aucun geste, elle reste à valider ; fiche inconnue : introuvable', async () => {
    const id = await fiche(true);
    courante = MYRIAM;
    assert.equal(await issue(actions.validerRemboursement(formulaire({ id: String(id), confirme: 'oui' }))), 'redirection /remboursements?remboursement=essai');
    assert.equal(await issue(actions.refuserRemboursement(formulaire({ id: String(id), motif: 'essai refusé' }))), 'redirection /remboursements?remboursement=essai');
    const f = await lireFiche(reelle!.db, id);
    assert.equal(f?.etat, 'a_valider');
    assert.equal(f?.valideePar, null);
    assert.equal(await issue(actions.validerRemboursement(formulaire({ id: '999999', confirme: 'oui' }))), 'redirection /remboursements?remboursement=introuvable');
  });
  it('annuler ma validation (lot C) : par l’action, de nouveau à valider, journal écrit ; avant la validation : « déjà »', async () => {
    const id = await fiche();
    courante = MYRIAM;
    assert.equal(await issue(actions.annulerValidationRemboursement(formulaire({ id: String(id), confirme: 'oui' }))), 'redirection /remboursements?remboursement=deja');
    await issue(actions.validerRemboursement(formulaire({ id: String(id), confirme: 'oui' })));
    // Revue adverse du lot C : Cindy ne défait pas la validation de Myriam (c'est Myriam qui rembourse), ni ne la clôt ; rien d'écrit.
    courante = CINDY;
    assert.equal(await issue(actions.annulerValidationRemboursement(formulaire({ id: String(id), confirme: 'oui' }))), 'redirection /remboursements?remboursement=pas_vous');
    assert.equal(await issue(actions.remboursementSansObjet(formulaire({ id: String(id), confirme: 'oui' }))), 'redirection /remboursements?remboursement=pas_vous');
    assert.deepEqual([(await lireFiche(reelle!.db, id))?.etat, (await lireFiche(reelle!.db, id))?.valideePar], ['a_faire_shopify', MYRIAM]);
    courante = MYRIAM;
    assert.equal(await issue(actions.annulerValidationRemboursement(formulaire({ id: String(id), confirme: 'oui', retour: `/dossiers/${dossierId}` }))), `redirection /dossiers/${dossierId}?remboursement=validation_annulee`);
    const f = await lireFiche(reelle!.db, id);
    assert.deepEqual([f?.etat, f?.valideePar], ['a_valider', null]);
    // L'administration (rôle relu par l'action) peut annuler la validation d'une autre personne.
    await issue(actions.validerRemboursement(formulaire({ id: String(id), confirme: 'oui' })));
    courante = SIMON;
    assert.equal(await issue(actions.annulerValidationRemboursement(formulaire({ id: String(id), confirme: 'oui' }))), 'redirection /remboursements?remboursement=validation_annulee');
    const j = await reelle!.sql`select auteur, motif from journal_reglages where cle = 'remboursement_validation_annulee' order by id`;
    assert.deepEqual(j.map((l) => [l.auteur, l.motif]), [[MYRIAM, `fiche ${id}`], [SIMON, `fiche ${id}`]]);
  });
  it('plus lieu d’être (lot C) : par l’action, fiche close, journal écrit ; une fiche d’essai refuse', async () => {
    const id = await fiche();
    courante = MYRIAM;
    assert.equal(await issue(actions.remboursementSansObjet(formulaire({ id: String(id), confirme: 'oui' }))), 'redirection /remboursements?remboursement=sans_objet');
    const f = await lireFiche(reelle!.db, id);
    assert.deepEqual([f?.etat, f?.sansObjetPar], ['sans_objet', MYRIAM]);
    assert.equal(await issue(actions.remboursementSansObjet(formulaire({ id: String(id), confirme: 'oui' }))), 'redirection /remboursements?remboursement=deja');
    assert.equal((await reelle!.sql`select count(*)::int as n from journal_reglages where cle = 'remboursement_sans_objet'`)[0]!.n, 1);
    const e = await fiche(true);
    assert.equal(await issue(actions.remboursementSansObjet(formulaire({ id: String(e), confirme: 'oui' }))), 'redirection /remboursements?remboursement=essai');
  });
});

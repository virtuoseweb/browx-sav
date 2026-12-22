// Facture à l'expédition (FACTURE-AUTO-1221) : qui reçoit, texte, MIME, décodage Shopify ; puis l'envoi sur base jetable (SAV_TEST_DATABASE_URL locale, migrée).
// Aucun appel réel : Shopify et Gmail sont des doublures.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { construireMimeFacture } from '../connectors/gmail-envoi.ts';
import { ErreurGmail } from '../connectors/gmail.ts';
import { commandesTraitees, decoderTraitee, notesDeCommande } from '../connectors/shopify-facture.ts';
import type { CommandeDocument } from '../core/facture.ts';
import { raisonSansFacture, texteFacture } from '../core/facture-envoi.ts';
import type { CommandeTraitee } from '../core/facture-envoi.ts';
import { ouvrir } from '../store/db.ts';
import type { Base } from '../store/db.ts';
import { facturesEnvoyees } from '../store/schema-reunion.ts';
import { envoisMarketingDuFil } from '../store/db.ts';
import { envoyerFactures } from './factures.ts';
import type { DependancesFactures } from './factures.ts';

const OUVERT = new Date('2026-12-21T09:00:00Z');
const MIDI = new Date('2026-12-22T11:00:00Z'); // mardi, midi à Paris
const traitee = (numero: string, p: Partial<CommandeTraitee> = {}): CommandeTraitee =>
  ({ numero, statut: 'FULFILLED', annulee: false, total: 4990, rembourseEntier: false, traiteeLe: new Date('2026-12-22T08:00:00Z'), ...p });
const commande = (numero: string, email: string | null = 'cliente@exemple.test'): CommandeDocument => ({
  numero, le: '2026-12-20T10:00:00Z', devise: 'EUR', taxesIncluses: true, exoneree: false, paiement: ['Carte'], codesRemise: [],
  client: { nom: 'Cliente Exemple', email, telephone: null }, facturation: null, expedition: null, tvaCliente: null,
  lignes: [{ id: '1', titre: 'Henné', variante: null, sku: 'H1', quantite: 1, prixUnitaire: 4990, totalAvantRemise: 4990, total: 4990, taux: 20, taxes: 832 }],
  titresLivraison: [], sousTotal: 4990, remise: 0, livraison: 0, taxes: 832, total: 4990, du: 0, rembourse: 0, remboursements: [],
});

describe('facture à l’expédition : règles pures', () => {
  it('part seulement pour une commande entièrement expédiée depuis l’ouverture, payante, ni annulée ni remboursée', () => {
    const r = (p: Partial<CommandeTraitee>) => raisonSansFacture(traitee('#1', p), OUVERT);
    assert.equal(r({}), null);
    assert.equal(r({ statut: 'PARTIALLY_FULFILLED' }), 'pas_traitee');
    assert.equal(r({ traiteeLe: null }), 'pas_traitee');
    assert.equal(r({ traiteeLe: new Date('2026-12-21T08:59:00Z') }), 'avant_ouverture');
    assert.equal(r({ annulee: true }), 'annulee');
    assert.equal(r({ total: 0 }), 'sans_montant');
    assert.equal(r({ rembourseEntier: true }), 'remboursee');
  });
  it('texte : la commande et la pièce jointe, aucune date promise', () => {
    assert.match(texteFacture('#19749'), /Votre commande #19749 a été préparée\. Vous trouverez votre facture en pièce jointe\./);
    assert.doesNotMatch(texteFacture('#19749'), /demain|jours|livr/i);
  });
  it('MIME : un PDF joint ; jamais vers notre propre adresse', () => {
    const d = { destinataire: 'cliente@exemple.test', sujet: 'Votre facture', texte: 'Bonjour', piece: { nom: 'Facture-1.pdf', type: 'application/pdf', contenu: Buffer.from('%PDF-1') } };
    const m = construireMimeFacture('sav@exemple.test', d, 'F');
    assert.match(m, /To: cliente@exemple\.test\r\n/);
    assert.match(m, /filename="Facture-1\.pdf"/);
    assert.throws(() => construireMimeFacture('sav@exemple.test', { ...d, destinataire: 'SAV@exemple.test' }), /propre adresse/);
    assert.throws(() => construireMimeFacture('sav@exemple.test', { ...d, piece: { ...d.piece, contenu: Buffer.alloc(0) } }), /facture absente/);
  });
  it('décodage : la dernière expédition non annulée fait la date', () => {
    const c = decoderTraitee({
      name: '#15400', cancelledAt: null, displayFulfillmentStatus: 'FULFILLED', displayFinancialStatus: 'PAID', totalPriceSet: { shopMoney: { amount: '49.90', currencyCode: 'EUR' } },
      fulfillments: [{ createdAt: '2026-12-20T10:00:00Z', status: 'SUCCESS' }, { createdAt: '2026-12-22T10:00:00Z', status: 'SUCCESS' }, { createdAt: '2026-12-23T10:00:00Z', status: 'CANCELLED' }],
    });
    assert.deepEqual([c?.numero, c?.total, c?.traiteeLe?.toISOString()], ['#15400', 4990, '2026-12-22T10:00:00.000Z']);
  });
});

const config = (reponses: unknown[], requetes: { query: string; variables: Record<string, unknown> }[] = []) => ({
  handle: 'boutique-test', clientId: 'a', clientSecret: 'b', version: '2026-01',
  fetch: (async (_u: unknown, i: RequestInit) => {
    requetes.push(JSON.parse(String(i.body)));
    return new Response(JSON.stringify({ data: reponses.shift() }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch,
});
describe('lectures Shopify', () => {
  it('commandes traitées : filtre daté entre apostrophes, pages suivies', async () => {
    const requetes: { query: string; variables: Record<string, unknown> }[] = [];
    const page = (n: string, suite: boolean) => ({ orders: { nodes: [{ name: n, displayFulfillmentStatus: 'FULFILLED', totalPriceSet: null, fulfillments: [] }], pageInfo: { hasNextPage: suite, endCursor: suite ? 'c1' : null } } });
    const r = await commandesTraitees(config([page('#1', true), page('#2', false)], requetes), 'jeton', OUVERT);
    assert.deepEqual([r.commandes.map((c) => c.numero), r.complet], [['#1', '#2'], true]);
    assert.equal(requetes[0]!.variables.recherche, "fulfillment_status:fulfilled updated_at:>='2026-12-21T09:00:00Z'");
    assert.equal(requetes[1]!.variables.apres, 'c1');
  });
  it('notes : la note de la commande et le renvoi qui la cite, jamais un n° plus long', async () => {
    const r = await notesDeCommande(config([{ orders: { nodes: [{ name: '#19122', note: 'Appeler avant', customer: { orders: { nodes: [
      { name: '#19200', note: 'Renvoi de la 19122' }, { name: '#19122', note: 'Appeler avant' }, { name: '#19300', note: 'réf 191223' }] } } }] } }]), 'jeton', '19122');
    assert.deepEqual(r, { numero: '#19122', note: 'Appeler avant', renvois: ['#19200'] });
  });
});

const URL_BASE = process.env.SAV_TEST_DATABASE_URL && /@(localhost|127\.0\.0\.1)[:/]/.test(process.env.SAV_TEST_DATABASE_URL) ? process.env.SAV_TEST_DATABASE_URL : null;
describe('envoi des factures, sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base.sql`delete from factures_envoyees`; await base.sql`delete from parametres where cle in ('factures_envoi_auto', 'interrupteur_arret')`; await base.fermer(); });
  beforeEach(async () => {
    await base.sql`delete from factures_envoyees`;
    await base.sql`delete from parametres where cle in ('factures_envoi_auto', 'interrupteur_arret')`;
  });
  const ouvrirReglage = () => base.sql`insert into parametres (cle, valeur, maj_le) values ('factures_envoi_auto', 'oui', ${OUVERT.toISOString()})`;
  const deps = (p: Partial<DependancesFactures> & { liste?: CommandeTraitee[] } = {}) => {
    const partis: string[] = [];
    const lus: number[] = [];
    const d: DependancesFactures = {
      boite: 'sav@exemple-boutique.test', maintenant: () => MIDI,
      lister: async () => { lus.push(1); return { commandes: p.liste ?? [traitee('#101')], complet: true }; },
      lire: async (n) => commande(n),
      envoyer: async (c) => { partis.push(`${c.destinataire} ${c.piece.nom} ${Buffer.from(c.piece.contenu).subarray(0, 5).toString()}`); return { id: `g${partis.length}`, threadId: `f${partis.length}` }; },
      ...p,
    };
    return { d, partis, lus };
  };
  const etats = async () => (await base.db.select().from(facturesEnvoyees)).map((l) => `${l.commande} ${l.etat} ${l.detail ?? ''}`.trim()).sort();

  it('réglage coupé (défaut) ou service arrêté : aucune lecture, aucun envoi', async () => {
    const x = deps();
    assert.equal((await envoyerFactures(base.db, x.d)).arret, 'coupe');
    await ouvrirReglage();
    await base.sql`insert into parametres (cle, valeur) values ('interrupteur_arret', 'oui')`;
    assert.equal((await envoyerFactures(base.db, x.d)).arret, 'interrupteur');
    assert.deepEqual([x.partis, x.lus], [[], []]);
  });
  it('une facture par commande, jamais deux ; notre envoi est reconnu dans son fil', async () => {
    await ouvrirReglage();
    const x = deps({ liste: [traitee('#101'), traitee('#102', { total: 0 }), traitee('#103', { traiteeLe: new Date('2026-12-20T08:00:00Z') })] });
    const b = await envoyerFactures(base.db, x.d);
    assert.deepEqual([b.arret, b.envoyees, b.sansObjet], ['fini', 1, 1]);
    assert.equal((await envoyerFactures(base.db, x.d)).envoyees, 0);
    assert.deepEqual(x.partis, ['cliente@exemple.test Facture-101.pdf %PDF-']);
    assert.deepEqual(await etats(), ['#101 envoyee', '#102 sans_objet sans_montant']);
    assert.deepEqual(await envoisMarketingDuFil(base.db, 'f1'), ['g1']);
  });
  it('issue inconnue : échec jamais rejoué ; refus passager : rien n’est gardé, reprise plus tard', async () => {
    await ouvrirReglage();
    const ambigu = deps({ envoyer: async () => { throw new ErreurGmail(0, 'x', 'envoi_ambigu'); } });
    assert.equal((await envoyerFactures(base.db, ambigu.d)).echecs, 1);
    assert.deepEqual(await etats(), ['#101 echec issue_inconnue']);
    assert.equal((await envoyerFactures(base.db, deps().d)).envoyees, 0);
    await base.sql`delete from factures_envoyees`;
    const refus = deps({ envoyer: async () => { throw new ErreurGmail(401, 'x', 'unauthorized'); } });
    assert.equal((await envoyerFactures(base.db, refus.d)).arret, 'gmail_refus');
    assert.deepEqual(await etats(), []);
    assert.equal((await envoyerFactures(base.db, deps().d)).envoyees, 1);
  });
  it('hors des heures d’envoi, sans adresse ou vers une adresse Brow.X : rien ne part', async () => {
    await ouvrirReglage();
    const nuit = deps({ maintenant: () => new Date('2026-12-22T21:00:00Z') });
    assert.equal((await envoyerFactures(base.db, nuit.d)).arret, 'hors_heures');
    const x = deps({ liste: [traitee('#101'), traitee('#102')], lire: async (n) => commande(n, n === '#101' ? null : 'equipe@exemple-boutique.test') });
    assert.equal((await envoyerFactures(base.db, x.d)).sansObjet, 2);
    assert.deepEqual([nuit.partis, x.partis], [[], []]);
  });
  it('ligne laissée en cours par un lancement coupé : échec, jamais renvoyée', async () => {
    await ouvrirReglage();
    await base.sql`insert into factures_envoyees (commande, etat, cree_le) values ('#101', 'en_cours', '2026-12-22T09:00:00Z')`;
    const x = deps();
    const b = await envoyerFactures(base.db, x.d);
    assert.deepEqual([b.perimees, b.envoyees, x.partis], [1, 0, []]);
    assert.deepEqual(await etats(), ['#101 echec issue_inconnue']);
  });
  it('avant la migration 0103 (application en ligne, passage pas encore lancé) : la lecture des envois du fil ne casse pas', async () => {
    await base.sql`alter table factures_envoyees rename to factures_envoyees_absente`;
    try { assert.deepEqual(await envoisMarketingDuFil(base.db, 'f1'), []); } finally { await base.sql`alter table factures_envoyees_absente rename to factures_envoyees`; }
  });
});

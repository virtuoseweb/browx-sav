// E-mails automatiques (EMAILS-AUTO-1222) : évènements, texte, HTML, MIME, décodage Shopify, rédaction par l'IA ; puis l'envoi sur base jetable
// (SAV_TEST_DATABASE_URL locale, migrée). Aucun appel réel : Shopify, Gmail et l'IA sont des doublures.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { construireMimeAuto } from '../connectors/gmail-envoi.ts';
import type { CourrierAuto } from '../connectors/gmail-envoi.ts';
import { ErreurGmail } from '../connectors/gmail.ts';
import { commandeAvecContact, commandesModifiees, decoderEvenements } from '../connectors/shopify-evenements.ts';
import { notesDeCommande } from '../connectors/shopify-facture.ts';
import { EVENEMENTS, EXEMPLE, TEXTES_DEPART, echeance, htmlEmail, occurrencesDe, rendreEmail, validerEmail } from '../core/emails-auto.ts';
import type { CommandeEvenement, Evenement, ExpeditionLue } from '../core/emails-auto.ts';
import type { ClientEnquete } from '../core/enquete.ts';
import type { CommandeDocument } from '../core/facture.ts';
import { parametresEmailAuto, redigerEmailAuto } from '../core/redaction-email-auto.ts';
import { envoisMarketingDuFil, ouvrir } from '../store/db.ts';
import type { Base } from '../store/db.ts';
import { basculerEmail, emailsAutoPrets, enregistrerEmail, envoisDeLaCommande, envoisEnEchec, lireEmail, listerEmails, retirerEmail } from '../store/emails-auto.ts';
import { emailsAutoEnvois } from '../store/schema-emails-auto.ts';
import { envoyerEmailsAuto } from './emails-auto.ts';
import type { DependancesEmails } from './emails-auto.ts';

const OUVERT = new Date('2026-12-21T09:00:00Z');
const MIDI = new Date('2026-12-22T11:00:00Z'); // mardi, midi à Paris
const LE = new Date('2026-12-22T08:00:00Z');
const colis = (p: Partial<ExpeditionLue> = {}): ExpeditionLue =>
  ({ annulee: false, creeeLe: LE, majLe: LE, livreeLe: null, statut: 'IN_TRANSIT', suivi: { transporteur: 'Colissimo', numero: '6A1', url: 'https://suivi.exemple.fr/6A1' }, ...p });
const cde = (numero: string, p: Partial<CommandeEvenement> = {}): CommandeEvenement =>
  ({ numero, creeeLe: LE, annuleeLe: null, paiement: 'PAID', expedition: 'FULFILLED', total: 4990, devise: 'EUR', expeditions: [colis()], remboursements: [], ...p });
const evenements = (c: CommandeEvenement): Evenement[] => EVENEMENTS.filter((e) => occurrencesDe(e, c).length > 0);

describe('évènements d’une commande', () => {
  it('chaque état de commande donne ses évènements, et eux seuls', () => {
    assert.deepEqual(evenements(cde('#1', { expedition: 'UNFULFILLED', expeditions: [] })), ['commande_passee']);
    assert.deepEqual(evenements(cde('#1', { paiement: 'PENDING', expedition: 'UNFULFILLED', expeditions: [] })), ['paiement_attendu']);
    assert.deepEqual(evenements(cde('#1', { expedition: 'PARTIALLY_FULFILLED' })), ['commande_passee', 'expediee_en_partie']);
    assert.deepEqual(evenements(cde('#1')), ['commande_passee', 'commande_expediee']);
    assert.deepEqual(evenements(cde('#1', { expeditions: [colis({ statut: 'OUT_FOR_DELIVERY' })] })), ['commande_passee', 'commande_expediee', 'en_livraison']);
    assert.deepEqual(evenements(cde('#1', { expeditions: [colis({ statut: 'ATTEMPTED_DELIVERY' })] })), ['commande_passee', 'commande_expediee', 'livraison_echouee']);
    assert.deepEqual(evenements(cde('#1', { expeditions: [colis({ livreeLe: LE }), colis()] })), ['commande_passee', 'commande_expediee'], 'un colis pas encore livré');
    assert.deepEqual(evenements(cde('#1', { expeditions: [colis({ livreeLe: LE })] })), ['commande_passee', 'commande_expediee', 'commande_livree']);
    assert.deepEqual(evenements(cde('#1', { annuleeLe: LE })), ['commande_annulee']);
    assert.deepEqual(evenements(cde('#1', { expeditions: [colis({ annulee: true })] })), ['commande_passee']);
  });
  it('un e-mail par remboursement, avec son montant ; un remboursement à zéro n’en fait pas', () => {
    const o = occurrencesDe('commande_remboursee', cde('#1', { remboursements: [{ le: LE, total: 0 }, { le: LE, total: 1990 }] }));
    assert.deepEqual(o.map((x) => [x.cle, x.rembourse, x.rang]), [['r2', 1990, 2]]);
  });
  it('échéance : jamais avant l’activation, le délai compte, sept jours de rattrapage', () => {
    const j = (n: number) => new Date(LE.getTime() + n * 86_400_000);
    assert.equal(echeance(new Date('2026-12-21T08:59:00Z'), 0, OUVERT, MIDI), 'avant_ouverture');
    assert.equal(echeance(LE, 0, OUVERT, MIDI), 'due');
    assert.equal(echeance(LE, 3, OUVERT, j(2)), 'pas_encore');
    assert.equal(echeance(LE, 3, OUVERT, j(4)), 'due');
    assert.equal(echeance(LE, 3, OUVERT, j(11)), 'trop_tard');
  });
});

describe('texte', () => {
  const saisie = (p: Partial<Parameters<typeof validerEmail>[0]> = {}) => ({ intitule: 'Merci', evenement: 'commande_passee', delaiJours: '0', sujet: 'Merci {numero}', contenu: 'Bonjour {prenom},', piece: '', ...p });
  const refus = (p: Partial<Parameters<typeof validerEmail>[0]>) => { const r = validerEmail(saisie(p)); return r.ok ? null : r.refus; };
  it('textes de départ : tous valides et complets, sans date promise', () => {
    for (const e of EVENEMENTS) {
      const d = TEXTES_DEPART[e];
      assert.equal(validerEmail({ intitule: 'x', evenement: e, delaiJours: '0', sujet: d.sujet, contenu: d.contenu, piece: d.piece ?? '' }).ok, true, e);
      assert.deepEqual(rendreEmail(`${d.sujet}\n${d.contenu}`, EXEMPLE).manque, [], e);
      assert.doesNotMatch(d.contenu, /demain|\d+ jours/i, e);
    }
  });
  it('refus : évènement, variable, document ou délai hors liste', () => {
    assert.equal(refus({}), null);
    assert.equal(refus({ evenement: 'panier_abandonne' }), 'evenement_inconnu');
    assert.equal(refus({ contenu: 'Suivi : {lien_suivi}' }), 'variable_inconnue');
    assert.equal(refus({ piece: 'avoir' }), 'piece_invalide');
    assert.equal(refus({ delaiJours: '31' }), 'delai_invalide');
    assert.equal(refus({ delaiJours: '-1' }), 'delai_invalide');
    assert.equal(refus({ sujet: '  ' }), 'sujet_vide');
    assert.equal(refus({ contenu: 'Bonjour [à compléter]' }), 'a_personnaliser');
  });
  it('rendu : un prénom inconnu disparaît proprement, une autre valeur absente retient l’e-mail', () => {
    assert.deepEqual(rendreEmail('Bonjour {prenom}, commande {numero}', { prenom: null, numero: '#1' }), { texte: 'Bonjour, commande #1', manque: [] });
    assert.deepEqual(rendreEmail('{lien_suivi}', {}).manque, ['lien_suivi']);
  });
  it('HTML : le texte est échappé, le lien de suivi seul sur sa ligne devient un bouton', () => {
    const h = htmlEmail('<script>x</script>\n\nhttps://suivi.exemple.fr/1', 'https://suivi.exemple.fr/1');
    assert.doesNotMatch(h, /<script>/);
    assert.match(h, /href="https:\/\/suivi\.exemple\.fr\/1"[^>]*>Suivre mon colis</);
  });
  it('MIME : texte et HTML, PDF joint ou non ; jamais vers notre propre adresse', () => {
    const d: CourrierAuto = { destinataire: 'cliente@exemple.test', sujet: 'Votre facture', texte: 'Bonjour', html: '<p>Bonjour</p>', piece: null };
    const m = construireMimeAuto('sav@exemple.test', d, 'F');
    assert.match(m, /To: cliente@exemple\.test\r\n/);
    assert.match(m, /multipart\/alternative/);
    assert.ok(m.includes(Buffer.from('<p>Bonjour</p>').toString('base64')) && m.includes(Buffer.from('Bonjour').toString('base64')));
    assert.doesNotMatch(m, /multipart\/mixed/);
    const piece = { nom: 'Facture-1.pdf', type: 'application/pdf', contenu: Buffer.from('%PDF-1') };
    assert.match(construireMimeAuto('sav@exemple.test', { ...d, piece }, 'F'), /multipart\/mixed[\s\S]*filename="Facture-1\.pdf"/);
    assert.throws(() => construireMimeAuto('sav@exemple.test', { ...d, destinataire: 'SAV@exemple.test' }), /propre adresse/);
    assert.throws(() => construireMimeAuto('sav@exemple.test', { ...d, piece: { ...piece, contenu: Buffer.alloc(0) } }), /pièce jointe absente/);
    assert.throws(() => construireMimeAuto('sav@exemple.test', { ...d, destinataire: 'a@b.fr\r\nBcc: c@d.fr' }), /destinataire invalide/);
  });
});

describe('écrire avec l’IA', () => {
  const d = { evenement: 'commande_livree' as const, consigne: 'Remercier et proposer 10 % avec le code MERCI10', sujet: 'Arrivée', contenu: 'Bonjour {prenom},' };
  const client = (rep: unknown): ClientEnquete => ({ messages: { create: async () => rep } }) as unknown as ClientEnquete;
  const json = (objet: string, texte: string) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ objet, texte }) }], usage: { input_tokens: 5, output_tokens: 7 } });
  it('Haiku, sans outil ; seules les variables de l’évènement sont proposées', () => {
    const p = parametresEmailAuto(d) as { model: string; system: { text: string }[]; tools?: unknown };
    assert.match(p.model, /haiku/);
    assert.equal(p.tools, undefined);
    assert.match(p.system[0]!.text, /\{lien_suivi\}/);
    assert.doesNotMatch(p.system[0]!.text, /\{montant_rembourse\}/);
  });
  it('un texte fidèle passe ; nombre, lien ou variable inventés : refusé', async () => {
    assert.deepEqual(await redigerEmailAuto(client(json('Merci {numero}', 'Bonjour {prenom},\n10 % avec MERCI10')), d), { issue: 'ok', sujet: 'Merci {numero}', contenu: 'Bonjour {prenom},\n10 % avec MERCI10', usage: { inputTokens: 5, outputTokens: 7, cacheCreationTokens: 0, cacheReadTokens: 0 } });
    for (const [t, regle] of [['20 % pour vous', 'chiffres'], ['https://promo.exemple.fr', 'liens'], ['{montant_rembourse}', 'variables'], ['', 'vide']] as const) {
      const r = await redigerEmailAuto(client(json('Merci', t)), d);
      assert.ok(r.issue === 'garde' && r.regles.includes(regle), regle);
    }
    assert.equal((await redigerEmailAuto(client({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'non' }] }), d)).issue, 'hors_schema');
    assert.equal((await redigerEmailAuto({ messages: { create: async () => { throw new Error('x'); } } } as unknown as ClientEnquete, d)).issue, 'api');
  });
});

const config = (reponses: unknown[], requetes: { query: string; variables: Record<string, unknown> }[] = []) => ({
  handle: 'boutique-test', clientId: 'a', clientSecret: 'b', version: '2026-01',
  fetch: (async (_u: unknown, i: RequestInit) => {
    requetes.push(JSON.parse(String(i.body)));
    return new Response(JSON.stringify({ data: reponses.shift() }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch,
});
const brute = (name: string) => ({
  name, createdAt: '2026-12-20T10:00:00Z', cancelledAt: null, currencyCode: 'EUR', displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'FULFILLED',
  totalPriceSet: { shopMoney: { amount: '49.90' } },
  fulfillments: [{ status: 'SUCCESS', displayStatus: 'DELIVERED', createdAt: '2026-12-21T10:00:00Z', updatedAt: '2026-12-22T10:00:00Z', deliveredAt: '2026-12-22T09:00:00Z', trackingInfo: [{ company: 'Colissimo', number: '6A1', url: 'https://suivi.exemple.fr/6A1' }] }],
  refunds: [{ createdAt: '2026-12-23T10:00:00Z', totalRefundedSet: { shopMoney: { amount: '5.00' } } }, { createdAt: '2026-12-22T10:00:00Z', totalRefundedSet: { shopMoney: { amount: '3.00' } } }],
});
describe('lectures Shopify', () => {
  it('décodage : montants en centimes, livraison, remboursements du plus ancien au plus récent', () => {
    const c = decoderEvenements(brute('#15400'))!;
    assert.deepEqual([c.numero, c.total, c.expeditions[0]!.livreeLe?.toISOString(), c.expeditions[0]!.suivi?.numero], ['#15400', 4990, '2026-12-22T09:00:00.000Z', '6A1']);
    assert.deepEqual(c.remboursements.map((r) => r.total), [300, 500]);
    assert.equal(decoderEvenements({ name: null }), null);
  });
  it('commandes modifiées : filtre daté entre apostrophes, pages suivies', async () => {
    const requetes: { query: string; variables: Record<string, unknown> }[] = [];
    const page = (n: string, suite: boolean) => ({ orders: { nodes: [brute(n)], pageInfo: { hasNextPage: suite, endCursor: suite ? 'c1' : null } } });
    const r = await commandesModifiees(config([page('#1', true), page('#2', false)], requetes), 'jeton', OUVERT);
    assert.deepEqual([r.commandes.map((c) => c.numero), r.complet], [['#1', '#2'], true]);
    assert.equal(requetes[0]!.variables.recherche, "updated_at:>='2026-12-21T09:00:00Z'");
    assert.equal(requetes[1]!.variables.apres, 'c1');
  });
  it('relecture : la commande exacte, jamais une autre du même début', async () => {
    const r = await commandeAvecContact(config([{ orders: { nodes: [{ ...brute('#154001'), email: 'autre@exemple.test' }, { ...brute('#15400'), email: 'cliente@exemple.test', customer: { firstName: 'Camille' } }] } }]), 'jeton', '#15400');
    assert.deepEqual([r?.email, r?.prenom], ['cliente@exemple.test', 'Camille']);
  });
  it('notes : la note de la commande et le renvoi qui la cite, jamais un n° plus long', async () => {
    const r = await notesDeCommande(config([{ orders: { nodes: [{ name: '#19122', note: 'Appeler avant', customer: { orders: { nodes: [
      { name: '#19200', note: 'Renvoi de la 19122' }, { name: '#19122', note: 'Appeler avant' }, { name: '#19300', note: 'réf 191223' }] } } }] } }]), 'jeton', '19122');
    assert.deepEqual(r, { numero: '#19122', note: 'Appeler avant', renvois: ['#19200'] });
  });
});

const doc = (numero: string): CommandeDocument => ({
  numero, le: '2026-12-20T10:00:00Z', devise: 'EUR', taxesIncluses: true, exoneree: false, paiement: ['Carte'], codesRemise: [],
  client: { nom: 'Cliente Exemple', email: 'cliente@exemple.test', telephone: null }, facturation: null, expedition: null, tvaCliente: null,
  lignes: [{ id: '1', titre: 'Henné', variante: null, sku: 'H1', quantite: 1, prixUnitaire: 4990, totalAvantRemise: 4990, total: 4990, taux: 20, taxes: 832 }],
  titresLivraison: [], sousTotal: 4990, remise: 0, livraison: 0, taxes: 832, total: 4990, du: 0, rembourse: 0, remboursements: [],
});
const URL_BASE = process.env.SAV_TEST_DATABASE_URL && /@(localhost|127\.0\.0\.1)[:/]/.test(process.env.SAV_TEST_DATABASE_URL) ? process.env.SAV_TEST_DATABASE_URL : null;
describe('envoi, sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let avant: number[] = []; // les cinq e-mails de la migration, laissés tels quels
  const nettoyer = async () => {
    await base.sql`delete from emails_auto_envois`;
    await base.sql`delete from emails_auto where maj_par <> 'service'`;
    await base.sql`update emails_auto set actif_depuis = null, archive_le = null`;
    await base.sql`delete from parametres where cle = 'interrupteur_arret'`;
  };
  before(async () => { base = ouvrir(URL_BASE!); avant = (await listerEmails(base.db)).map((e) => e.id); });
  beforeEach(nettoyer);
  after(async () => { await nettoyer(); await base.fermer(); });

  const creer = async (p: Partial<Parameters<typeof validerEmail>[0]> = {}, ouvert: Date | null = OUVERT): Promise<number> => {
    const r = await enregistrerEmail(base.db, { id: null, vuLe: null, auteur: 'simon@exemple.test', role: 'admin', saisie: { intitule: 'Test', evenement: 'commande_expediee', delaiJours: '0', sujet: 'Commande {numero}', contenu: 'Bonjour {prenom}, commande {numero}.', piece: '', ...p } });
    assert.ok(r.ok);
    if (ouvert !== null) await base.sql`update emails_auto set actif_depuis = ${ouvert.toISOString()} where id = ${r.id}`;
    return r.id;
  };
  const deps = (liste: CommandeEvenement[] = [cde('#101')], p: Partial<DependancesEmails> = {}) => {
    const partis: CourrierAuto[] = [];
    const lus: Date[] = [];
    const d: DependancesEmails = {
      boite: 'sav@exemple-boutique.test', maintenant: () => MIDI,
      lister: async (depuis) => { lus.push(depuis); return { commandes: liste, complet: true }; },
      relire: async (n) => ({ commande: liste.find((c) => c.numero === n)!, email: 'cliente@exemple.test', prenom: 'Camille' }),
      lireDocument: async (n) => doc(n),
      envoyer: async (c) => { partis.push(c); return { id: `g${partis.length}`, threadId: `f${partis.length}` }; },
      ...p,
    };
    return { d, partis, lus };
  };
  const etats = async () => (await base.db.select().from(emailsAutoEnvois)).map((l) => `${l.commande} ${l.occurrence} ${l.etat} ${l.detail ?? ''}`.trim()).sort();

  it('la migration pose cinq e-mails, tous coupés et valides', async () => {
    const l = await listerEmails(base.db);
    assert.equal(avant.length, 5);
    assert.ok(l.every((e) => e.actifDepuis === null));
    for (const e of l) assert.ok(validerEmail({ ...e, delaiJours: String(e.delaiJours), piece: e.piece ?? '' }).ok, e.intitule);
  });
  it('tout coupé (défaut), service arrêté ou hors des heures : aucun envoi, et rien n’est lu', async () => {
    const x = deps();
    assert.equal((await envoyerEmailsAuto(base.db, x.d)).arret, 'coupe');
    await creer();
    assert.equal((await envoyerEmailsAuto(base.db, { ...x.d, maintenant: () => new Date('2026-12-22T21:00:00Z') })).arret, 'hors_heures');
    await base.sql`insert into parametres (cle, valeur) values ('interrupteur_arret', 'oui')`;
    assert.equal((await envoyerEmailsAuto(base.db, x.d)).arret, 'interrupteur');
    assert.deepEqual([x.partis, x.lus], [[], []]);
  });
  it('un e-mail par commande, jamais deux ; reconnu dans son fil et sur la commande', async () => {
    const id = await creer({ piece: 'facture' });
    const x = deps([cde('#101'), cde('#102', { total: 0 }), cde('#103', { expeditions: [colis({ creeeLe: new Date('2026-12-20T08:00:00Z') })] })]);
    const b = await envoyerEmailsAuto(base.db, x.d);
    assert.deepEqual([b.arret, b.envoyes, b.sansObjet], ['fini', 1, 1]);
    assert.equal((await envoyerEmailsAuto(base.db, x.d)).envoyes, 0);
    assert.deepEqual(x.partis.map((c) => [c.destinataire, c.sujet, c.texte, c.piece?.nom, c.piece?.contenu.subarray(0, 5).toString()]), [['cliente@exemple.test', 'Commande #101', 'Bonjour Camille, commande #101.', 'Facture-101.pdf', '%PDF-']]);
    assert.deepEqual(await etats(), ['#101 unique envoye', '#102 unique sans_objet sans_montant']);
    assert.deepEqual(await envoisMarketingDuFil(base.db, 'f1'), ['g1']);
    assert.deepEqual((await envoisDeLaCommande(base.db, '#101')).map((e) => e.intitule), ['Test']);
    assert.equal((await lireEmail(base.db, id))?.piece, 'facture');
  });
  it('un e-mail par remboursement ; un second remboursement en fait un autre', async () => {
    await creer({ evenement: 'commande_remboursee', contenu: 'Remboursé : {montant_rembourse}' });
    const un = [{ le: LE, total: 1000 }];
    await envoyerEmailsAuto(base.db, deps([cde('#101', { remboursements: un })]).d);
    const x = deps([cde('#101', { remboursements: [...un, { le: LE, total: 500 }] })]);
    assert.equal((await envoyerEmailsAuto(base.db, x.d)).envoyes, 1);
    assert.match(x.partis[0]!.texte, /5,00/);
    assert.deepEqual(await etats(), ['#101 r1 envoye', '#101 r2 envoye']);
  });
  it('REMBOURSER-ET-PREVENIR-1225 : remboursement déjà annoncé par la réponse de l’équipe : aucun second e-mail ; une autre somme, si', async () => {
    await creer({ evenement: 'commande_remboursee', contenu: 'Remboursé : {montant_rembourse}' });
    await base.sql`truncate fiches_remboursement, envois_manuels restart identity cascade`;
    await base.sql`insert into fils (id, etat) values ('fil-remb', 'AUTO') on conflict do nothing`;
    const [d] = await base.sql`insert into dossiers (commande, etat, maj_le) values ('#15101', 'AUTO', now()) returning id`;
    const [f] = await base.sql`insert into fiches_remboursement (dossier_id, commande, regle, simulee, etat, montant_propose_centimes, deja_rembourse_centimes, difference_relue_centimes, validee_par, validee_le, faite_par, faite_le, demandee_par, motif_demande)
      values (${d!.id}, '#15101', 'demande_equipe', false, 'faite', 1000, 0, 1000, 'equipe@exemple.test', now(), 'equipe@exemple.test', now(), 'equipe@exemple.test', 'Produit cassé') returning id`;
    const [m] = await base.sql`insert into envois_manuels (fil_id, dossier_id, auteur, message_gmail, demandeur_hache, empreinte, message_id, statut) values ('fil-remb', ${d!.id}, 'equipe@exemple.test', 'm1', 'h', 'e', '<remb@boite.test>', 'planifie') returning id`;
    await base.sql`insert into envois_manuels_remboursement (envoi_manuel_id, fiche_id) values (${m!.id}, ${f!.id})`;
    const x = deps([cde('#15101', { remboursements: [{ le: LE, total: 1000 }, { le: LE, total: 500 }] })]);
    assert.equal((await envoyerEmailsAuto(base.db, x.d)).envoyes, 1);
    assert.match(x.partis[0]!.texte, /5,00/);
    assert.deepEqual(await etats(), ['#15101 r1 sans_objet deja_annonce', '#15101 r2 envoye']);
  });
  it('lien de suivi pas encore connu, ou commande annulée entre-temps : rien ne part, rien n’est gardé', async () => {
    await creer({ contenu: '{lien_suivi}' });
    const x = deps([cde('#101', { expeditions: [colis({ suivi: null })] })]);
    assert.equal((await envoyerEmailsAuto(base.db, x.d)).enAttente, 1);
    const y = deps([cde('#101')], { relire: async () => ({ commande: cde('#101', { annuleeLe: LE }), email: 'cliente@exemple.test', prenom: null }) });
    assert.equal((await envoyerEmailsAuto(base.db, y.d)).enAttente, 1);
    assert.deepEqual([x.partis, y.partis, await etats()], [[], [], []]);
    assert.equal((await envoyerEmailsAuto(base.db, deps().d)).envoyes, 1);
  });
  it('« livrée » ne part pas quand la cliente a une demande ouverte sur cette commande', async () => {
    await creer({ evenement: 'commande_livree', contenu: 'Arrivée !' });
    const [d] = await base.sql`insert into dossiers (commande, demandeur_hache) values ('#101', ${'a'.repeat(64)}) returning id`;
    try {
      const x = deps([cde('#101', { expeditions: [colis({ livreeLe: LE })] })]);
      assert.equal((await envoyerEmailsAuto(base.db, x.d)).sansObjet, 1);
      assert.deepEqual([x.partis, await etats()], [[], ['#101 unique sans_objet demande_en_cours']]);
    } finally { await base.sql`delete from dossiers where id = ${d!.id}`; }
  });
  it('issue inconnue : échec jamais rejoué et dit à l’équipe ; refus passager : repris plus tard', async () => {
    await creer();
    const ambigu = deps([cde('#101')], { envoyer: async () => { throw new ErreurGmail(0, 'x', 'envoi_ambigu'); } });
    assert.equal((await envoyerEmailsAuto(base.db, ambigu.d)).echecs, 1);
    assert.deepEqual(await etats(), ['#101 unique echec issue_inconnue']);
    assert.deepEqual(await envoisEnEchec(base.db, OUVERT), ['#101']);
    assert.equal((await envoyerEmailsAuto(base.db, deps().d)).envoyes, 0);
    await base.sql`delete from emails_auto_envois`;
    const refus = deps([cde('#101')], { envoyer: async () => { throw new ErreurGmail(401, 'x', 'unauthorized'); } });
    assert.equal((await envoyerEmailsAuto(base.db, refus.d)).arret, 'envoi_refuse');
    assert.deepEqual(await etats(), []);
    assert.equal((await envoyerEmailsAuto(base.db, deps().d)).envoyes, 1);
  });
  it('sans adresse ou vers une adresse Brow.X : rien ne part', async () => {
    await creer();
    const l = [cde('#101'), cde('#102')];
    const x = deps(l, { relire: async (n) => ({ commande: l.find((c) => c.numero === n)!, email: n === '#101' ? null : 'equipe@exemple-boutique.test', prenom: null }) });
    assert.equal((await envoyerEmailsAuto(base.db, x.d)).sansObjet, 2);
    assert.deepEqual(x.partis, []);
  });
  it('coupé pendant l’exécution : le suivant ne part pas', async () => {
    const id = await creer();
    const x = deps([cde('#101'), cde('#102')]);
    const envoyer = x.d.envoyer;
    x.d.envoyer = async (c) => { await basculerEmail(base.db, { id, ouvrir: false, auteur: 'myriam@exemple.test', role: 'equipe' }); return envoyer(c); };
    assert.equal((await envoyerEmailsAuto(base.db, x.d)).envoyes, 1);
  });
  it('ligne laissée en cours par un lancement coupé : échec, jamais renvoyée', async () => {
    const id = await creer();
    await base.sql`insert into emails_auto_envois (email_id, commande, occurrence, etat, cree_le) values (${id}, '#101', 'unique', 'en_cours', '2026-12-22T09:00:00Z')`;
    const x = deps();
    const b = await envoyerEmailsAuto(base.db, x.d);
    assert.deepEqual([b.perimes, b.envoyes, x.partis], [1, 0, []]);
    assert.deepEqual(await etats(), ['#101 unique echec issue_inconnue']);
  });
  it('droits et conflits : l’équipe écrit et coupe, l’administration active ; une version périmée n’écrase rien', async () => {
    const id = await creer({}, null);
    await base.sql`update emails_auto set maj_le = maj_le - interval '1 minute' where id = ${id}`; // créé et enregistré dans la même milliseconde : la version ne changeait pas
    const vuLe = (await lireEmail(base.db, id))!.majLe.toISOString();
    const saisie = { intitule: 'Test', evenement: 'commande_expediee', delaiJours: '0', sujet: 'Neuf', contenu: 'Neuf', piece: '' };
    const equipe = { id, auteur: 'myriam@exemple.test', role: 'equipe' as const };
    assert.deepEqual(await basculerEmail(base.db, { ...equipe, ouvrir: true }), { ok: false, refus: 'reserve_admin' });
    assert.equal((await enregistrerEmail(base.db, { ...equipe, vuLe, saisie })).ok, true);
    assert.deepEqual(await enregistrerEmail(base.db, { ...equipe, vuLe, saisie: { ...saisie, sujet: 'Périmé' } }), { ok: false, refus: 'modifie_entre_temps' });
    assert.equal((await basculerEmail(base.db, { id, ouvrir: true, auteur: 'simon@exemple.test', role: 'admin' })).ok, true);
    const ouvert = (await lireEmail(base.db, id))!;
    assert.deepEqual(await enregistrerEmail(base.db, { ...equipe, vuLe: ouvert.majLe.toISOString(), saisie: { ...saisie, evenement: 'commande_passee' } }), { ok: false, refus: 'reserve_admin' });
    assert.equal((await enregistrerEmail(base.db, { ...equipe, vuLe: ouvert.majLe.toISOString(), saisie: { ...saisie, sujet: 'Encore' } })).ok, true);
    assert.equal(await retirerEmail(base.db, equipe), true);
    assert.equal(await lireEmail(base.db, id), null);
  });
  it('avant la migration 0104 (application en ligne, passage pas encore lancé) : les lectures ne cassent pas', async () => {
    await base.sql`alter table emails_auto_envois rename to emails_auto_envois_absente`;
    try {
      assert.equal(await emailsAutoPrets(base.db), false);
      assert.deepEqual(await envoisMarketingDuFil(base.db, 'f1'), []);
    } finally { await base.sql`alter table emails_auto_envois_absente rename to emails_auto_envois`; }
  });
});

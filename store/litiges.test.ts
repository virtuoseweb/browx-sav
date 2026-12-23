// Litiges Futurlog (LITIGES-FUTURLOG-1222) sur Postgres jetable (SAV_TEST_DATABASE_URL, locale ; ignoré sans elle) : migration 0105 (contraintes,
// table absente), magasin (jamais de doublon, transitions, garde sur l'état lu, journal) et propositions lues de vraies lignes. Décor fictif en SQL.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';
import { ouvrir } from './db.ts';
import { changerEtatLitige, creerLitige, listerLitiges, litigesDeLaDemande, modifierLitige, propositionsLitiges, tableLitigesPresente } from './litiges.ts';

const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const locale = URL_BASE !== undefined && ['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname);
const EQUIPE = 'membre@exemple.test';
const LE = new Date('2026-12-22T10:00:00Z');
const CLE = (numero: string): string => createHash('sha256').update(numero).digest('hex'); // tient lieu du HMAC des ventes

describe('litiges Futurlog sur base jetable', { skip: locale ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: ReturnType<typeof ouvrir>;
  let passage = 0;
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate litiges_futurlog, ventes_commandes, ventes_jours, fiches_remboursement, gestes, tickets_portail, tickets, decisions, dossiers_fils, dossiers, fils, passages, journal_reglages restart identity cascade`;
    passage = (await base.sql`insert into passages (statut, mode) values ('reussi', 'envoi') returning id`)[0]!.id as number;
  });

  let n = 0;
  async function dossier(commande: string): Promise<{ dossierId: number; decisionId: number; filId: string }> {
    n += 1;
    const filId = n.toString(16).padStart(16, 'a');
    await base.sql`insert into fils (id, etat) values (${filId}, 'AUTO')`;
    const [d] = await base.sql`insert into dossiers (commande, etat, maj_le) values (${commande}, 'AUTO', now()) returning id`;
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id)
      values (${passage}, ${filId}, ${`m${n}`}, 'v', 'exception', 'exception', '[]'::jsonb, 'erreur_produit', '§3.1', false, ${d!.id}) returning id`;
    return { dossierId: d!.id as number, decisionId: x!.id as number, filId };
  }
  async function ticket(d: Awaited<ReturnType<typeof dossier>>, commande: string, code: string, statut: string, numero: string | null): Promise<number> {
    const [t] = await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, statut, dossier_id, ticket_futurlog)
      values (${passage}, ${d.decisionId}, ${commande}, ${code}, ${statut}, ${d.dossierId}, ${numero}) returning id`;
    return t!.id as number;
  }
  // Fiche faite par le service sans validation (contrainte fiches_remboursement_traces) ; `simulee` reste `a_valider` (CHECK).
  async function fiche(d: Awaited<ReturnType<typeof dossier>>, commande: string, centimes: number, o: { etat?: 'faite' | 'a_valider'; simulee?: boolean; regle?: string; relue?: number | null } = {}) {
    const faite = (o.etat ?? 'faite') === 'faite';
    await base.sql`insert into fiches_remboursement (dossier_id, commande, regle, simulee, etat, montant_propose_centimes, difference_relue_centimes, validee_par, validee_le, faite_par, faite_le)
      values (${d.dossierId}, ${commande}, ${o.regle ?? 'perte_choix'}, ${o.simulee ?? false}, ${faite ? 'faite' : 'a_valider'}, ${centimes}, ${o.relue ?? null},
        ${faite ? EQUIPE : null}, ${faite ? LE.toISOString() : null}::timestamptz, ${faite ? EQUIPE : null}, ${faite ? LE.toISOString() : null}::timestamptz)`;
  }
  async function renvoi(d: Awaited<ReturnType<typeof dossier>>, commande: string, o: { etat: 'fait' | 'a_confirmer'; simule: boolean }) {
    const lignes = JSON.stringify([{ sku: 'BX-KIT-01', quantite: 1 }]);
    await base.sql`insert into gestes (dossier_id, decision_id, fil_id, message_gmail, commande, type, voie, etape, etat, position, simule, lignes, prepare_par, prepare_le, confirme_par, confirme_le, fait_le)
      values (${d.dossierId}, ${d.decisionId}, ${d.filId}, 'm1', ${commande}, 'renvoi', 'ordercreate', 'ordercreate', ${o.etat}, ${o.simule ? 'ombre' : 'confirme'}, ${o.simule}, ${lignes}::jsonb, ${EQUIPE}, now(),
        ${o.etat === 'fait' ? EQUIPE : null}, ${o.etat === 'fait' ? LE.toISOString() : null}::timestamptz, ${o.etat === 'fait' ? LE.toISOString() : null}::timestamptz)`;
  }
  const portail = (numero: string, commande: string, ticketId: number | null = null) => base.sql`insert into tickets_portail (ticket_futurlog, statut, statut_brut, commande, cree_le, maj_le, messages, releve_le, ticket_id)
    values (${numero}, 'en_cours', 'open', ${commande}, ${LE.toISOString()}::timestamptz, ${LE.toISOString()}::timestamptz, 0, now(), ${ticketId})`;

  const nouveau = (commande = '#15400', cause: 'colis_perdu' | 'autre' = 'colis_perdu', montant: number | null = 1250) =>
    creerLitige(base.db, { commande, cause, montantCentimes: montant, ticketFuturlog: '300100', dossierId: null, auteur: EQUIPE });
  const journal = async () => (await base.sql`select cle, avant, apres, motif from journal_reglages order by id`).map((l) => ({ ...l }));

  it('la migration refuse commande, cause, état, montants et ticket hors liste ; une ligne par commande et cause', async () => {
    const poser = (c: Record<string, unknown>) => base.sql`insert into litiges_futurlog ${base.sql({ commande: '#15400', cause: 'autre', cree_par: EQUIPE, maj_par: EQUIPE, ...c })}`.then(() => undefined);
    for (const [c, contrainte] of [
      [{ commande: '15400' }, /litiges_futurlog_commande/], [{ cause: 'retard' }, /litiges_futurlog_cause/], [{ etat: 'paye' }, /litiges_futurlog_etat/],
      [{ montant_centimes: 0 }, /litiges_futurlog_montant/], [{ etat: 'regle', montant_regle_centimes: -1 }, /litiges_futurlog_montant_regle/],
      [{ montant_regle_centimes: 100 }, /litiges_futurlog_montant_regle/], [{ ticket_futurlog: '1234567890123' }, /litiges_futurlog_ticket/], [{ ticket_futurlog: 'T12' }, /litiges_futurlog_ticket/],
    ] as const) await assert.rejects(poser(c), contrainte, JSON.stringify(c));
    await poser({});
    await assert.rejects(poser({}), /litiges_futurlog_commande_cause/);
    await poser({ cause: 'colis_abime' });
  });

  it('table absente : dite absente sans lever ; présente : vraie', async () => {
    assert.equal(await tableLitigesPresente(base.db), true);
    const annuler = new Error('annuler');
    await assert.rejects(base.db.transaction(async (tx) => {
      await tx.execute('alter table litiges_futurlog rename to litiges_futurlog_cachee');
      assert.equal(await tableLitigesPresente(tx), false);
      throw annuler;
    }), annuler);
  });

  it('créer : jamais de doublon, l’existant est rendu sans être modifié ; deux créations en même temps : une seule ligne ; une ligne de journal', async () => {
    const a = await nouveau();
    assert.equal(a.issue, 'cree');
    assert.deepEqual(await nouveau('#15400', 'colis_perdu', 9999), { issue: 'existe', id: a.id });
    const deux = await Promise.all([nouveau('#15401'), nouveau('#15401')]);
    assert.deepEqual(deux.map((x) => x.issue).sort(), ['cree', 'existe']);
    assert.deepEqual((await listerLitiges(base.db)).map((l) => [l.commande, l.montantCentimes, l.etat]), [['#15400', 1250, 'a_reclamer'], ['#15401', 1250, 'a_reclamer']]);
    assert.equal((await journal()).length, 2);
  });

  it('états : réclamé, accepté, réglé avec le montant reçu, dates posées, journal sans n° de commande ; passage interdit ou montant absent : rien', async () => {
    const { id } = await nouveau();
    const va = (attendu: 'a_reclamer' | 'reclame' | 'accepte' | 'regle', vers: 'reclame' | 'accepte' | 'regle' | 'a_reclamer', montantRegleCentimes?: number) =>
      changerEtatLitige(base.db, { id, attendu, vers, auteur: EQUIPE, le: LE, montantRegleCentimes });
    assert.equal(await va('a_reclamer', 'regle', 100), 'refusee');
    assert.equal(await va('a_reclamer', 'accepte'), 'refusee');
    assert.equal(await va('a_reclamer', 'reclame'), 'ok');
    assert.equal(await va('reclame', 'accepte'), 'ok');
    assert.equal(await va('accepte', 'regle'), 'refusee');
    assert.equal(await va('accepte', 'regle', 900), 'ok');
    const [l] = await listerLitiges(base.db);
    assert.deepEqual([l!.etat, l!.montantRegleCentimes, l!.reclameLe?.toISOString(), l!.closLe?.toISOString(), l!.majPar], ['regle', 900, LE.toISOString(), LE.toISOString(), EQUIPE]);
    assert.equal(await va('regle', 'reclame'), 'refusee');
    assert.deepEqual((await journal()).slice(1), [['a_reclamer', 'reclame'], ['reclame', 'accepte'], ['accepte', 'regle']].map(([avant, apres]) => ({ cle: 'litige_futurlog', avant, apres, motif: `litige ${id}` })));
  });

  it('deux personnes : la seconde part d’un état périmé et n’écrit rien ; un litige refusé se réclame à nouveau et n’est plus clos', async () => {
    const { id } = await nouveau();
    const va = (attendu: 'a_reclamer' | 'reclame' | 'refuse', vers: 'reclame' | 'refuse' | 'sans_suite') => changerEtatLitige(base.db, { id, attendu, vers, auteur: EQUIPE, le: LE });
    assert.equal(await va('a_reclamer', 'reclame'), 'ok');
    assert.equal(await va('a_reclamer', 'sans_suite'), 'deja');
    assert.equal(await va('reclame', 'refuse'), 'ok');
    assert.notEqual((await listerLitiges(base.db))[0]!.closLe, null);
    assert.equal(await va('refuse', 'reclame'), 'ok');
    assert.equal((await listerLitiges(base.db))[0]!.closLe, null);
    assert.equal(await changerEtatLitige(base.db, { id: 999, attendu: 'a_reclamer', vers: 'reclame', auteur: EQUIPE, le: LE }), 'introuvable');
    assert.equal((await journal()).length, 4);
  });

  it('corriger montant et ticket : garde sur l’état lu, ticket illisible et litige réglé refusés', async () => {
    const { id } = await nouveau();
    const corriger = (attendu: 'a_reclamer' | 'reclame' | 'regle', montantCentimes: number | null, ticketFuturlog: string | null) =>
      modifierLitige(base.db, { id, attendu, montantCentimes, ticketFuturlog, auteur: EQUIPE, le: LE });
    assert.equal(await corriger('a_reclamer', 2000, 'abc'), 'refusee');
    assert.equal(await corriger('reclame', 2000, null), 'deja');
    assert.equal(await corriger('regle', 2000, null), 'refusee');
    assert.equal(await corriger('a_reclamer', null, '42'), 'ok');
    const [l] = await listerLitiges(base.db);
    assert.deepEqual([l!.montantCentimes, l!.ticketFuturlog], [null, '42']);
  });

  it('litiges d’une demande : ceux notés depuis elle et ceux de ses commandes, pas les autres', async () => {
    const d = await dossier('#15400');
    await creerLitige(base.db, { commande: '#15400', cause: 'autre', montantCentimes: null, dossierId: null, auteur: EQUIPE });
    await creerLitige(base.db, { commande: '#15999', cause: 'autre', montantCentimes: null, dossierId: d.dossierId, auteur: EQUIPE });
    await creerLitige(base.db, { commande: '#15555', cause: 'autre', montantCentimes: null, dossierId: null, auteur: EQUIPE });
    assert.deepEqual((await litigesDeLaDemande(base.db, d.dossierId, ['#15400'])).map((l) => l.commande).sort(), ['#15400', '#15999']);
    assert.deepEqual((await litigesDeLaDemande(base.db, d.dossierId, [])).map((l) => l.commande), ['#15999']);
  });

  it('propositions : réclamation F1 à F3 ET remboursement fait ou renvoi fait, une ligne par commande avec la somme ; essais et non faits écartés', async () => {
    const a = await dossier('#20001');
    await ticket(a, '#20001', 'F1', 'cree', '300001');
    await ticket(a, '#20001', 'F3', 'cree', '300002');
    await fiche(a, '#20001', 1000);
    await fiche(a, '#20001', 500, { regle: 'express_retard', relue: 250 });
    // Réclamation levée par le renvoi : toujours une réclamation.
    const b = await dossier('#20002');
    await ticket(b, '#20002', 'F2', 'leve', '300003');
    await renvoi(b, '#20002', { etat: 'fait', simule: false });
    // Écartées : annulation (F6) remboursée ; fiche d'essai ; fiche non faite ; renvoi simulé ; renvoi non fait ; ticket refusé ; levé sans n° ; sans coût ; sans ticket.
    const cas: [string, (d: Awaited<ReturnType<typeof dossier>>, c: string) => Promise<unknown>][] = [
      ['#20003', async (d, c) => { await ticket(d, c, 'F6', 'cree', '300004'); await fiche(d, c, 1000); }],
      ['#20004', async (d, c) => { await ticket(d, c, 'F1', 'cree', '300005'); await fiche(d, c, 1000, { etat: 'a_valider', simulee: true }); }],
      ['#20005', async (d, c) => { await ticket(d, c, 'F1', 'cree', '300006'); await fiche(d, c, 1000, { etat: 'a_valider' }); }],
      ['#20006', async (d, c) => { await ticket(d, c, 'F2', 'cree', '300007'); await renvoi(d, c, { etat: 'a_confirmer', simule: true }); }],
      ['#20007', async (d, c) => { await ticket(d, c, 'F2', 'cree', '300008'); await renvoi(d, c, { etat: 'a_confirmer', simule: false }); }],
      ['#20008', async (d, c) => { await ticket(d, c, 'F1', 'echec', null); await fiche(d, c, 1000); }],
      ['#20009', async (d, c) => { await ticket(d, c, 'F1', 'leve', null); await fiche(d, c, 1000); }],
      ['#20010', async (d, c) => { await ticket(d, c, 'F1', 'cree', '300010'); }],
      ['#20011', async (d, c) => { await fiche(d, c, 1000); }],
    ];
    for (const [c, faire] of cas) await faire(await dossier(c), c);
    const r = await propositionsLitiges(base.db, CLE);
    assert.deepEqual(r.map((p) => [p.commande, p.cause, p.montantCentimes, p.ticket]).sort(), [
      ['#20001', 'livre_non_recu', 1250, '300002'],
      ['#20002', 'erreur_preparation', null, '300003'],
    ].sort());
    assert.deepEqual(r.find((p) => p.commande === '#20001')!.dossierId, a.dossierId);
    assert.deepEqual(await journal(), [], 'lecture seule');
    await creerLitige(base.db, { commande: '#20001', cause: 'colis_abime', montantCentimes: null, dossierId: null, auteur: EQUIPE });
    assert.deepEqual((await propositionsLitiges(base.db, CLE)).map((p) => p.commande), ['#20002'], 'un litige d’une autre cause suffit à la retirer');
  });

  it('propositions : ticket lu au portail seul : « autre » ; rattaché à un ticket d’annulation (par id ou par n°) : écarté', async () => {
    const a = await dossier('#21001');
    await portail('400001', '#21001');
    await fiche(a, '#21001', 700);
    const b = await dossier('#21002');
    const t = await ticket(b, '#21002', 'F6', 'cree', null);
    await portail('400002', '#21002', t);
    await fiche(b, '#21002', 700);
    const c = await dossier('#21003');
    await ticket(c, '#21003', 'F9', 'cree', '400003');
    await portail('400003', '#21003');
    await fiche(c, '#21003', 700);
    assert.deepEqual((await propositionsLitiges(base.db, CLE)).map((p) => [p.commande, p.cause, p.ticket, p.montantCentimes]), [['#21001', 'autre', '400001', 700]]);
  });

  it('propositions : remboursement fait dans Shopify (table des ventes), son total fait foi sur la fiche ; sans remboursement ou sans réclamation : rien', async () => {
    await base.sql`insert into ventes_jours (jour, commandes, calcule_le) values ('2026-12-01', 4, now())`;
    const vente = (commande: string, rembourse: number | null) => base.sql`insert into ventes_commandes (jour, cree_le, commande_cle, rembourse_centimes) values ('2026-12-01', now(), ${CLE(commande)}, ${rembourse})`;
    await portail('400011', '#22001');
    await vente('#22001', 3990);
    const b = await dossier('#22002');
    await ticket(b, '#22002', 'F1', 'cree', '400012');
    await fiche(b, '#22002', 1000);
    await vente('#22002', 2500);
    await portail('400013', '#22003');
    await vente('#22003', 0);
    await portail('400014', '#22004');
    await vente('#22005', 900);
    const lues = await propositionsLitiges(base.db, CLE);
    assert.deepEqual(lues.map((p) => [p.commande, p.cause, p.montantCentimes, p.rembourse]).sort(), [['#22001', 'autre', 3990, true], ['#22002', 'colis_perdu', 2500, true]]);
    assert.equal(lues.find((p) => p.commande === '#22002')!.dossierId, b.dossierId);
  });
});

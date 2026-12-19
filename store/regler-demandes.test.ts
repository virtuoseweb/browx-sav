// « C'est réglé » sur des demandes et notifications de l'équipe (NOTIFICATIONS-1215), sur Postgres jetable local (SAV_TEST_DATABASE_URL).
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { eq } from 'drizzle-orm';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import * as s from './schema.ts';
import { ecarterNotification, notificationsDejaEcartees, reglerDemandes, rouvrirDemande } from './regler-demandes.ts';
import { notificationsEquipe, notificationsTechniques } from '../application/lib/notifications.ts';
import { cloreAnciennes } from '../application/lib/clore-anciennes.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const JOUR = 86_400_000;
const EQUIPE = 'equipe@example.test';

describe('régler des demandes, notifications : sur Postgres', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let passageId = 0;
  let n = 0;
  const maintenant = new Date();
  async function demande(o: { joursDepuis: number; auteur: 'cliente' | 'equipe'; urgente?: boolean }) {
    n += 1;
    const le = new Date(maintenant.getTime() - o.joursDepuis * JOUR);
    const filId = `fil-r-${n}`;
    await base.db.insert(s.fils).values({ id: filId, etat: 'AUTO', dernierAuteur: o.auteur, dernierAuteurReleveLe: new Date(le.getTime() + 60_000), dernierMessageLe: le } as never);
    const [d] = await base.db.insert(s.dossiers).values({ etat: 'AUTO', ouvertLe: le, majLe: le }).returning();
    await base.db.insert(s.dossiersFils).values({ dossierId: d!.id, filId } as never);
    const [dec] = await base.db.insert(s.decisions).values({
      passageId, filId, messageGmail: `m-r-${n}`, versionRouteur: 'v-test', route: 'exception', routeAujourdhui: 'exception', codeMessage: null, actions: [],
      motif: 'formulaire_non_conforme', regle: '§4', urgente: o.urgente === true, dossierId: d!.id, decideLe: le,
    }).returning();
    return { dossier: d!.id, decision: dec!.id };
  }

  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate passages, fils, decisions, envois, envois_manuels, tickets, dossiers, dossiers_fils, exceptions_traitees, journal_reglages, notifications_ecartees restart identity cascade`;
    const [p] = await base.db.insert(s.passages).values({ statut: 'reussi', mode: 'brouillon', debut: maintenant, fin: maintenant, comptes: {} }).returning();
    passageId = p!.id;
  });
  after(async () => { await base?.fermer(); });

  it('demandes anciennes et rappel : notifiées ; « C\'est réglé » marque l\'exception, clôt la demande, journalise ; la notification disparaît', async () => {
    const vieille = await demande({ joursDepuis: 40, auteur: 'cliente' });
    const recente = await demande({ joursDepuis: 3, auteur: 'cliente' });
    const avant = await notificationsEquipe(base.db, maintenant);
    const types = avant.map((x) => x.type).sort();
    assert.deepEqual(types, ['rappel_a_vous', 'vieilles_a_vous'], JSON.stringify(avant));
    assert.deepEqual(avant.find((x) => x.type === 'vieilles_a_vous')!.dossiers, [vieille.dossier]);

    assert.equal(await reglerDemandes(base.db, { auteur: EQUIPE, dossierIds: [vieille.dossier] }), 1);
    assert.equal(await reglerDemandes(base.db, { auteur: EQUIPE, dossierIds: [vieille.dossier] }), 0, 'deux clics : rien de plus');
    const [d] = await base.db.select().from(s.dossiers).where(eq(s.dossiers.id, vieille.dossier));
    assert.ok(d!.closLe !== null);
    const marques = await base.db.select().from(s.exceptionsTraitees).where(eq(s.exceptionsTraitees.decisionId, vieille.decision));
    assert.equal(marques.length, 1);
    const journal = (await base.db.select().from(s.journalReglages)).map((j) => j.cle).sort();
    assert.deepEqual(journal, ['demande_reglee', 'exception_traitee']);
    const apres = await notificationsEquipe(base.db, maintenant);
    assert.deepEqual(apres.map((x) => x.type), ['rappel_a_vous'], 'la demande réglée ne fait plus partie des anciennes');

    const rappel = apres[0]!;
    assert.equal(await ecarterNotification(base.db, { auteur: EQUIPE, cle: rappel.cle }), true);
    assert.deepEqual(await notificationsEquipe(base.db, maintenant), [], 'écartée : ne revient pas le même jour');
    assert.equal((await notificationsDejaEcartees(base.db, [rappel.cle])).size, 1);
    assert.equal(await ecarterNotification(base.db, { auteur: EQUIPE, cle: 'pas une clé' }), false);

    assert.equal(await rouvrirDemande(base.db, { auteur: EQUIPE, dossierId: vieille.dossier }), true);
    assert.equal(await rouvrirDemande(base.db, { auteur: EQUIPE, dossierId: recente.dossier }), false, 'jamais close : rien à rouvrir');
  });

  it('urgente d\'abord ; alertes techniques à part ; clore les anciennes : essai sans écriture, puis le geste « C\'est réglé », idempotent', async () => {
    await base.sql`truncate fils, decisions, dossiers, dossiers_fils, exceptions_traitees, journal_reglages, notifications_ecartees, alertes restart identity cascade`;
    const simple = await demande({ joursDepuis: 5, auteur: 'cliente' });
    const plainte = await demande({ joursDepuis: 3, auteur: 'cliente', urgente: true });
    const l = await notificationsEquipe(base.db, maintenant);
    assert.deepEqual(l.map((x) => x.type), ['urgente', 'rappel_a_vous'], 'urgente en tête');
    assert.equal(l[0]!.dossier, plainte.dossier);
    assert.ok(!l.some((x) => x.type === 'technique'), 'jamais de notification technique pour l\'équipe');
    assert.deepEqual(await notificationsTechniques(base.db, maintenant), []);
    await base.db.insert(s.alertes).values({ type: 'passage_manquant', detail: 'test' });
    assert.equal((await notificationsTechniques(base.db, maintenant)).length, 1);

    const essai = await cloreAnciennes(base.db, { avant: new Date(maintenant.getTime() - 4 * JOUR), appliquer: false }, maintenant);
    assert.deepEqual(essai.ids, [simple.dossier], 'seulement avant la date');
    assert.deepEqual(essai.par_statut, { aVous: 1 });
    assert.equal(essai.closes, 0);
    assert.equal((await base.db.select().from(s.journalReglages)).length, 0, 'essai : rien d\'écrit');
    await assert.rejects(cloreAnciennes(base.db, { avant: maintenant, appliquer: true }, maintenant));
    const fait = await cloreAnciennes(base.db, { avant: maintenant, appliquer: true, auteur: EQUIPE }, maintenant);
    assert.equal(fait.closes, 2);
    const journal = (await base.db.select().from(s.journalReglages)).map((j) => `${j.cle}:${j.auteur}`).sort();
    assert.deepEqual(journal, [`demande_reglee:${EQUIPE}`, `demande_reglee:${EQUIPE}`, `exception_traitee:${EQUIPE}`, `exception_traitee:${EQUIPE}`]);
    assert.deepEqual(await notificationsEquipe(base.db, maintenant), [], 'plus rien du passé');
    const encore = await cloreAnciennes(base.db, { avant: maintenant, appliquer: true, auteur: EQUIPE }, maintenant);
    assert.equal(encore.a_clore + encore.closes, 0, 'idempotent');
  });
});

// « C'est réglé » sur des demandes et notifications de l'équipe (NOTIFICATIONS-1215), sur Postgres jetable local (SAV_TEST_DATABASE_URL).
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { eq } from 'drizzle-orm';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import * as s from './schema.ts';
import { ecarterNotification, notificationsDejaEcartees, reglerDemandes, rouvrirDemande } from './regler-demandes.ts';
import { notificationsEquipe, notificationsTechniques } from '../application/lib/notifications.ts';
import { compterAVousDeRepondre, compterDemandes } from '../application/lib/demandes-base.ts';
import { demandesARemettreEnAttente } from '../application/lib/rouvrir-en-attente.ts';
import { remiseEnAttenteDuPassage } from '../jobs/passage.ts';
import { ticketsManuels } from './schema-fils.ts';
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

  // Brow.X, 2026-12-22 : « assure toi que les changements d'état fonctionnent pour les demandes et que tout est bien comptabilisé ». Une demande suivie de bout en
  // bout ; après chaque geste, la catégorie et TOUS les compteurs (onglets, pastille « À traiter ») sont relus.
  it('REGLEES-JUSTES-1222 : chaque geste change la catégorie et les compteurs, une demande n\'est jamais comptée deux fois', async () => {
    await base.sql`truncate fils, decisions, dossiers, dossiers_fils, envois, envois_manuels, tickets_manuels, tickets_portail, exceptions_traitees, journal_reglages, notifications_ecartees, alertes restart identity cascade`;
    const t0 = Date.now();
    const temoin = await demande({ joursDepuis: 2, auteur: 'cliente' });
    const d = await demande({ joursDepuis: 1, auteur: 'cliente' });
    const [lien] = await base.db.select().from(s.dossiersFils).where(eq(s.dossiersFils.dossierId, d.dossier));
    const filId = lien!.filId;
    let pas = 0;
    // Un instant après tous les précédents (les gestes utilisent l'horloge de la base, now()).
    const apres = async () => { await new Promise((r) => setTimeout(r, 15)); pas += 1; return new Date(); };
    const compter = async (attendu: string, quoi: string) => {
      const c = await compterDemandes(base.db, null, new Date());
      const plein = Object.fromEntries(Object.entries(c).filter(([, n]) => n > 0));
      assert.deepEqual(plein, attendu === 'aVous' ? { aVous: 2 } : { aVous: 1, [attendu]: 1 }, `${quoi} (${pas})`);
      assert.equal(await compterAVousDeRepondre(base.db, new Date()), c.aVous, `pastille : ${quoi}`);
    };
    const ecrit = async (auteur: 'cliente' | 'equipe') => {
      const le = await apres();
      await base.db.update(s.fils).set({ dernierAuteur: auteur, dernierMessageLe: le, dernierAuteurReleveLe: new Date(le.getTime() + 1) } as never).where(eq(s.fils.id, filId));
    };
    const lue = async () => {
      const le = await apres();
      await base.db.insert(s.decisions).values({
        passageId, filId, messageGmail: `m-suite-${pas}`, versionRouteur: 'v-test', route: 'exception', routeAujourdhui: 'exception', codeMessage: null, actions: [],
        motif: 'formulaire_non_conforme', regle: '§4', urgente: false, dossierId: d.dossier, decideLe: le,
      });
    };
    const envoyer = async (statut: 'planifie' | 'envoye') => {
      const le = await apres();
      const [e] = await base.db.insert(s.envoisManuels).values({
        filId, dossierId: d.dossier, auteur: EQUIPE, messageGmail: `m-${pas}`, demandeurHache: 'h', empreinte: `e${pas}`, messageId: `<e-${pas}@example.test>`, statut, creeLe: le, envoyeLe: statut === 'envoye' ? le : null,
      } as never).returning();
      return e!.id;
    };
    const regler = async () => { await apres(); assert.equal(await reglerDemandes(base.db, { auteur: EQUIPE, dossierIds: [d.dossier] }), 1); };

    await compter('aVous', 'message reçu');
    const e1 = await envoyer('planifie');
    await compter('attente', 'réponse programmée');
    await base.db.update(s.envoisManuels).set({ statut: 'annule' }).where(eq(s.envoisManuels.id, e1));
    await compter('aVous', 'envoi annulé');
    await envoyer('envoye');
    await ecrit('equipe');
    await compter('attente', 'réponse partie');
    await ecrit('cliente'); await lue();
    await compter('aVous', 'la cliente a répondu');
    const le = await apres();
    await base.db.insert(ticketsManuels).values({ dossierId: d.dossier, commande: '#10001', sujet: 'Colis', texte: 'Où est le colis ?', auteur: EQUIPE, statut: 'envoye', creeLe: le, envoyeLe: le });
    await compter('futurlog', 'message à Futurlog');
    await regler();
    await compter('reglees', '« C\'est réglé »');
    await ecrit('cliente');
    await compter('aVous', 'la cliente réécrit après la clôture');
    await regler();
    await compter('reglees', '« C\'est réglé » de nouveau');
    await envoyer('envoye');
    await compter('attente', 'nous réécrivons après la clôture');
    await regler();
    await compter('reglees', 'réglée une troisième fois');
    const le2 = await apres();
    await base.db.insert(ticketsManuels).values({ dossierId: d.dossier, commande: '#10001', sujet: 'Colis', texte: 'Du nouveau ?', auteur: EQUIPE, statut: 'planifie', creeLe: le2 });
    await compter('futurlog', 'message à Futurlog après la clôture');
    // Réponse programmée, puis « C'est réglé » avant qu'elle parte : son départ ne rouvre rien.
    const e2 = await envoyer('planifie');
    await regler();
    const parti = await apres();
    await base.db.update(s.envoisManuels).set({ statut: 'envoye', envoyeLe: parti }).where(eq(s.envoisManuels.id, e2));
    await ecrit('equipe');
    await compter('reglees', 'réponse demandée avant la clôture, partie après');
    assert.equal(await reglerDemandes(base.db, { auteur: EQUIPE, dossierIds: [temoin.dossier] }), 1);
    const fin = await compterDemandes(base.db, null, new Date());
    assert.deepEqual([fin.aVous, fin.reglees], [0, 2]);
    assert.ok(Date.now() - t0 < 60_000);
  });

  it('REGLEES-JUSTES-1222 : la clôture en bloc garde celles qui attendent la cliente ; celles closes à tort se remettent en attente, les autres non', async () => {
    await base.sql`truncate fils, decisions, dossiers, dossiers_fils, envois, envois_manuels, tickets_manuels, exceptions_traitees, journal_reglages, notifications_ecartees restart identity cascade`;
    const enAttente = [];
    for (let i = 0; i < 3; i += 1) {
      const d = await demande({ joursDepuis: 5, auteur: 'equipe' });
      // La lecture date de la veille de notre réponse, comme en vrai.
      await base.db.update(s.decisions).set({ decideLe: new Date(maintenant.getTime() - 6 * JOUR) }).where(eq(s.decisions.id, d.decision));
      enAttente.push(d.dossier);
    }
    const aNous = [];
    for (let i = 0; i < 20; i += 1) aNous.push((await demande({ joursDepuis: 5, auteur: 'cliente' })).dossier);
    assert.equal((await compterDemandes(base.db, null, maintenant)).attente, 3);
    const essai = await cloreAnciennes(base.db, { avant: maintenant, appliquer: false }, maintenant);
    assert.deepEqual([...essai.ids].sort((a, b) => a - b), aNous, 'celles qui attendent la cliente restent ouvertes');

    // La clôture du 20 décembre, sans cette garde : tout est clos d'un coup.
    assert.equal(await reglerDemandes(base.db, { auteur: EQUIPE, dossierIds: [...enAttente, ...aNous] }), 23);
    assert.equal((await compterDemandes(base.db, null, new Date())).reglees, 23);
    assert.deepEqual(await demandesARemettreEnAttente(base.db, new Date()), [], 'un geste donné depuis la correction n\'est jamais défait');
    const bientot = new Date(Date.now() + JOUR);
    assert.deepEqual(await demandesARemettreEnAttente(base.db, new Date(), bientot), enAttente);
    const partout = { rejeu: null, fil: null, campagne: null };
    for (const p of [{ ...partout, rejeu: 7 }, { ...partout, fil: 'f' }, { ...partout, campagne: 1 }]) assert.deepEqual(await remiseEnAttenteDuPassage(base.db, p, new Date(), bientot), {});
    assert.deepEqual(await remiseEnAttenteDuPassage(base.db, partout, new Date(), bientot), { demandes_remises_en_attente: 3 });
    assert.equal((await base.db.select().from(s.journalReglages)).filter((j) => j.auteur === 'service' && j.cle === 'demande_rouverte').length, 3);
    const c = await compterDemandes(base.db, null, new Date());
    assert.deepEqual([c.attente, c.reglees, c.aVous], [3, 20, 0]);
    assert.deepEqual(await remiseEnAttenteDuPassage(base.db, partout, new Date(), bientot), {}, 'une seule fois');
  });
});

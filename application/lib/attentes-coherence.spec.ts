// ATTENTES-ONGLET-COHERENCE sur une vraie base : « En attente de la cliente » a une seule définition (le groupe `attente` de la liste) et une seule
// lecture (demandesEnAttenteCliente), lue par le compteur de l'onglet (compterDemandes), les lignes « Réponse de la cliente » de « Ce que le service
// attend » (lireAttentesDuService) et le Journal du jour (lireJournal). Les trois nombres sont égaux sur les cas du parcours réel du 2026-11-19 :
// conversation en attente de la cliente sans envoi (en essai), relance `prevu` puis réponse de l'équipe. Et dossiersEnAttente applique la règle de
// clôture de la liste (closEnSql) : une demande inactive depuis 31 jours sans réclamation n'attend plus rien ; une réclamation ouverte, si.
// SAV_TEST_DATABASE_URL pointe une base locale jetable déjà migrée ; sans elle, ce fichier ne fait rien. Tables vidées au début.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import * as s from '../../store/schema.ts';
import { ticketsManuels } from '../../store/schema-fils.ts';
import { conversations, etapesConversation } from '../../store/schema-conversations.ts';
import { dossiersEnAttente } from '../../store/attentes.ts';
import { lireJournal } from '../../store/journal-jour.ts';
import { compterDemandes, demandesEnAttenteCliente, lireAttentesDeLaCliente, lireAttentesDuService, lireDemandes } from './demandes-base.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const MAINTENANT = new Date('2026-11-19T14:00:00Z');
const JOUR_MS = 86_400_000;
const j = (n: number) => new Date(MAINTENANT.getTime() - n * JOUR_MS);

let base: Base;
const id: Record<string, number> = {};

describe('attentes : une définition, trois comptes égaux (ATTENTES-ONGLET-COHERENCE)', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate passages, fils, decisions, envois, envois_manuels, tickets, mails_futurlog, dossiers, dossiers_fils, conversations, etapes_conversation, fiches_remboursement, journal_reglages restart identity cascade`;
    const db = base.db;
    const [p] = await db.insert(s.passages).values({ statut: 'reussi', mode: 'brouillon', debut: j(50), fin: j(50), comptes: {} }).returning();
    let n = 0;
    const dossier = async (nom: string, maj: Date, etat = 'AUTO') => {
      n += 1;
      const filId = `fil-att-${n}`;
      await db.insert(s.fils).values({ id: filId, etat: 'AUTO' });
      const [d] = await db.insert(s.dossiers).values({ etat: etat as 'AUTO', ouvertLe: maj, majLe: maj }).returning();
      await db.insert(s.dossiersFils).values({ dossierId: d!.id, filId });
      id[nom] = d!.id;
      const [x] = await db.insert(s.decisions).values({
        passageId: p!.id, filId, messageGmail: `m-${nom}`, versionRouteur: 'v-test', route: 'exception', routeAujourdhui: 'exception', codeMessage: null, actions: [],
        motif: 'formulaire_non_conforme', regle: '§test', urgente: false, intentionA: 'suivi_colis', dossierId: d!.id, decideLe: maj,
      }).returning();
      return { id: d!.id, filId, decisionId: x!.id, passageId: p!.id };
    };
    const reponseEquipe = async (d: { id: number; filId: string }, le: Date) => db.insert(s.envoisManuels).values({
      filId: d.filId, dossierId: d.id, auteur: 'equipe@example.test', messageGmail: `m-rep-${d.id}`, demandeurHache: 'h', empreinte: `e-${d.id}`,
      messageId: `<r${d.id}@example.test>`, statut: 'envoye', creeLe: le, envoyeLe: le,
    });
    // A : l'équipe a répondu, la cliente n'a pas récrit : en attente de la cliente.
    const a = await dossier('repondue', j(3));
    await reponseEquipe(a, j(2));
    // B : conversation du moteur en attente de la cliente, aucun envoi (en essai) : ni dans l'onglet, ni dans le bloc, ni dans le Journal.
    const b = await dossier('conversationSeule', j(2));
    await db.insert(conversations).values({ dossierId: b.id, etape: 'attente_information', attenteDe: 'cliente', demandeLe: j(2), modeleAttendu: 'T9' });
    // C : relance `prevu` du moteur, puis réponse de l'équipe : en attente de la cliente une seule fois (rendu à l'équipe au passage suivant seulement).
    const c = await dossier('relancePuisEquipe', j(6));
    await db.insert(conversations).values({ dossierId: c.id, etape: 'attente_information', attenteDe: 'cliente', demandeLe: j(6), modeleAttendu: 'T9', relances: 1 });
    await db.insert(etapesConversation).values({ dossierId: c.id, evenement: 'echeance:2026-11-17', source: 'moteur', etapeAvant: 'attente_information', etapeApres: 'attente_information',
      codeModele: 'T9', issue: 'prevu', versionMoteur: 'v-test', sujet: 'echeance:2026-11-17' });
    await reponseEquipe(c, j(1));
    // D : l'équipe a répondu il y a 40 jours, rien depuis, aucune réclamation : réglée par la durée, nulle part en attente.
    const d = await dossier('ancienne', j(41));
    await reponseEquipe(d, j(40));
    // E : réclamation Futurlog créée il y a 40 jours, sans réponse : la demande attend Futurlog (jamais close par la durée), dans le bloc et le Journal.
    const e = await dossier('reclamationAncienne', j(40));
    await db.insert(s.tickets).values({ passageId: e.passageId, decisionId: e.decisionId, commande: '#10040', codeAction: 'F1', statut: 'cree', dossierId: e.id, creeLe: j(40) });
    // F : conversation qui attend un geste de l'équipe, demande inactive depuis 31 jours sans réclamation : close par la règle de la liste.
    const f = await dossier('equipeInactive', j(31));
    await db.insert(conversations).values({ dossierId: f.id, etape: 'attente_information', attenteDe: 'equipe', demandeLe: j(31) });
    // G : l'ancienne définition du Journal (état « en attente d'une précision » du fil) sans réponse partie : pas en attente de la cliente.
    await dossier('etatPrecision', j(1), 'EN_ATTENTE_PRECISION');
  });
  after(async () => { await base?.fermer(); });

  it('le compteur de l’onglet, le bloc et le Journal du jour disent le même nombre, sur les mêmes demandes', async () => {
    const onglet = (await compterDemandes(base.db, null, MAINTENANT)).attente;
    const bloc = (await lireAttentesDuService(base.db, MAINTENANT)).filter((x) => x.attenteDe === 'cliente');
    const journal = (await lireJournal(base.db, j(1), MAINTENANT, MAINTENANT, { attenteCliente: demandesEnAttenteCliente })).attenteCliente;
    assert.deepEqual([onglet, bloc.length, journal.length], [2, 2, 2]);
    const attendues = [id.repondue, id.relancePuisEquipe].sort((x, y) => x! - y!);
    assert.deepEqual(bloc.map((x) => x.dossierId).sort((x, y) => x - y), attendues);
    assert.deepEqual(journal.map((x) => x.dossierId).sort((x, y) => x - y), attendues);
    assert.ok(!bloc.some((x) => x.dossierId === id.conversationSeule), 'une conversation en essai sans envoi n’est pas « Réponse de la cliente »');
    assert.equal(bloc.find((x) => x.dossierId === id.repondue)?.depuis.getTime(), j(2).getTime(), 'depuis notre réponse partie');
  });

  it('le filtre Sujet vaut pour le compteur et pour toutes les lignes du bloc', async () => {
    assert.equal((await compterDemandes(base.db, 'facture', MAINTENANT)).attente, 0);
    assert.deepEqual(await lireAttentesDuService(base.db, MAINTENANT, 'facture'), []);
    const suivi = await lireAttentesDuService(base.db, MAINTENANT, 'suivi_colis');
    assert.equal(suivi.filter((x) => x.attenteDe === 'cliente').length, (await compterDemandes(base.db, 'suivi_colis', MAINTENANT)).attente);
  });

  it('revue adverse : le filtre « Demandes non réglées » vaut pour le compteur, la liste et toutes les lignes du bloc', async () => {
    const trois = async (nonReglees: 2 | 3) => {
      const filtres = { nonReglees } as const;
      const bloc = await lireAttentesDuService(base.db, MAINTENANT, null, filtres);
      return {
        onglet: (await compterDemandes(base.db, null, MAINTENANT, filtres)).attente,
        liste: (await lireDemandes(base.db, 'attente', null, MAINTENANT, 1, 'recentes', filtres)).lignes.map((l) => l.id).sort((x, y) => x - y),
        cliente: bloc.filter((x) => x.attenteDe === 'cliente').map((x) => x.dossierId).sort((x, y) => x - y),
        autres: bloc.filter((x) => x.attenteDe !== 'cliente').length,
      };
    };
    // Chaque demande a sa propre cliente (aucune empreinte) : aucune cliente n'a deux demandes non réglées.
    assert.deepEqual(await trois(2), { onglet: 0, liste: [], cliente: [], autres: 0 });
    // Deux demandes en attente d'une même cliente : 2 partout ; la réclamation d'une autre cliente reste hors du bloc filtré.
    await base.sql`update dossiers set demandeur_hache = 'h-meme-cliente' where id in (${id.repondue!}, ${id.relancePuisEquipe!})`;
    try {
      const attendues = [id.repondue!, id.relancePuisEquipe!].sort((x, y) => x - y);
      assert.deepEqual(await trois(2), { onglet: 2, liste: attendues, cliente: attendues, autres: 0 });
      assert.deepEqual(await trois(3), { onglet: 0, liste: [], cliente: [], autres: 0 });
      assert.deepEqual((await demandesEnAttenteCliente(base.db, MAINTENANT, 'facture', { nonReglees: 2 })), [], 'Sujet et filtre ensemble');
    } finally {
      await base.sql`update dossiers set demandeur_hache = null where id in (${id.repondue!}, ${id.relancePuisEquipe!})`;
    }
  });

  it('dossiersEnAttente applique la règle de clôture de la liste (closEnSql)', async () => {
    const l = await dossiersEnAttente(base.db, MAINTENANT);
    assert.ok(!l.some((x) => x.dossierId === id.equipeInactive), 'inactive depuis 31 jours sans réclamation : n’attend plus rien');
    assert.ok(l.some((x) => x.dossierId === id.reclamationAncienne && x.attenteDe === 'futurlog'), 'réclamation ouverte : attend Futurlog à J+40');
    const journal = await lireJournal(base.db, j(1), MAINTENANT, MAINTENANT, { attenteCliente: demandesEnAttenteCliente });
    assert.deepEqual(journal.attenteFuturlog.map((x) => x.dossierId), [id.reclamationAncienne], 'le Journal la compte aussi (jamais filtrée sur la durée)');
  });

  // ATTENTES-FICHE-1223 : la fiche d'une cliente écrivait « Rien n'attend pour elle » alors que sa demande était « À vous de répondre ».
  it('fiche d’une cliente : ses demandes « À vous de répondre » et celles que l’équipe suit chez Futurlog, sans répétition', async () => {
    const lire = async (...ids: number[]) => (await lireAttentesDeLaCliente(base.db, ids, MAINTENANT)).map((x) => [x.dossierId, x.attenteDe, x.source, x.depuis.getTime()]);
    const aVous = id.etatPrecision!;
    assert.deepEqual((await lireDemandes(base.db, 'aVous', null, MAINTENANT, 1)).lignes.some((l) => l.id === aVous), true, 'la liste la montre « À vous de répondre »');
    assert.ok(!(await lireAttentesDuService(base.db, MAINTENANT)).some((x) => x.dossierId === aVous), 'absente de l’onglet « En attente », inchangé');
    assert.deepEqual(await lire(aVous), [[aVous, 'equipe', 'liste', j(1).getTime()]]);
    assert.deepEqual(await lire(id.repondue!), [[id.repondue, 'cliente', 'liste', j(2).getTime()]], 'en attente de la cliente : une seule ligne');
    assert.deepEqual(await lire(), []);
    // L'équipe écrit elle-même à Futurlog : la demande attend Futurlog, depuis ce message, sans réclamation du service.
    const [m] = await base.db.insert(ticketsManuels).values({ dossierId: aVous, commande: '#10050', sujet: 'Colis', texte: 'Bonjour', auteur: 'equipe@example.test', statut: 'envoye', creeLe: j(0.5), envoyeLe: j(0.5) }).returning();
    try {
      assert.deepEqual(await lire(aVous, id.repondue!), [[id.repondue, 'cliente', 'liste', j(2).getTime()], [aVous, 'futurlog', 'liste', j(0.5).getTime()]]);
    } finally {
      await base.sql`delete from tickets_manuels where id = ${m!.id}`;
    }
  });
});

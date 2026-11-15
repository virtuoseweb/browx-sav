// Onglet « En attente de la cliente » : la date d'une ligne est celle de NOTRE dernière réponse (repondueLeEnBase), sur une vraie base.
// SAV_TEST_DATABASE_URL pointe une base locale jetable déjà migrée (node store/migrer.ts) ; sans elle, ce fichier ne fait rien. Tables vidées au début.
import assert from 'node:assert/strict';
import { before, after, describe, it } from 'node:test';
import { eq } from 'drizzle-orm';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import * as s from '../../store/schema.ts';
import { lireDemandes, lireDemandesParCliente, repondueLeEnBase } from './demandes-base.ts';
import { dateAffichee, titreDate } from './demandes.ts';
import { DEMANDES } from './vocabulaire-equipe.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const MAINTENANT = new Date('2026-11-13T14:00:00Z');
const h = (heures: number) => new Date(MAINTENANT.getTime() - heures * 3_600_000);

let base: Base;
const ids: Record<string, number> = {};

const dateDe = async (nom: string) => (await base.db.select({ d: repondueLeEnBase }).from(s.dossiers).where(eq(s.dossiers.id, ids[nom]!)))[0]!.d;
const iso = (d: Date | string | null) => (d === null ? null : new Date(d).toISOString());

describe('date de notre dernière réponse, onglet « En attente de la cliente »', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate passages, fils, decisions, envois, envois_manuels, tickets, brouillons, alertes, dossiers, dossiers_fils, exceptions_traitees, journal_reglages restart identity cascade`;
    const db = base.db;
    const [p] = await db.insert(s.passages).values({ statut: 'reussi', mode: 'brouillon', debut: h(50), fin: h(50), comptes: {} }).returning();
    let n = 0;
    // Une demande : un fil, une décision du routeur (exception) à `lecture`, dernier auteur du fil = l'équipe (réponse Gmail) si `gmail` est donné.
    const demande = async (nom: string, o: { lecture: Date; gmail?: Date | null; exception?: boolean; cliente?: Date }) => {
      n += 1;
      const filId = `fil-${n}`;
      const auteur = o.cliente ? 'cliente' : o.gmail !== undefined ? 'equipe' : null;
      await db.insert(s.fils).values({ id: filId, etat: 'AUTO', dernierAuteur: auteur, dernierMessageLe: o.cliente ?? o.gmail ?? null, dernierAuteurReleveLe: auteur ? MAINTENANT : null });
      const [d] = await db.insert(s.dossiers).values({ etat: 'AUTO', ouvertLe: h(60), majLe: h(1) }).returning();
      await db.insert(s.dossiersFils).values({ dossierId: d!.id, filId });
      const [x] = await db.insert(s.decisions).values({
        passageId: p!.id, filId, messageGmail: `m-${nom}`, versionRouteur: 'v-test', route: o.exception === false ? 'aucune_action' : 'exception', routeAujourdhui: o.exception === false ? 'aucune_action' : 'exception',
        codeMessage: null, actions: [], motif: 'formulaire_non_conforme', regle: '§test', urgente: false, intentionA: 'facture', dossierId: d!.id, decideLe: o.lecture,
      }).returning();
      ids[nom] = d!.id;
      return { id: d!.id, filId, decisionId: x!.id };
    };
    const manuel = (d: { id: number; filId: string }, statut: string, le: Date, envoye = true) => db.insert(s.envoisManuels).values({
      filId: d.filId, dossierId: d.id, auteur: 'equipe@example.test', messageGmail: 'm', demandeurHache: 'h', empreinte: `e${n}${statut}${le.getTime()}`, messageId: `<${d.id}-${statut}-${le.getTime()}@example.test>`,
      statut: statut as 'envoye', creeLe: le, envoyeLe: envoye ? le : null,
    });
    // 1. Réponse Gmail seule (lecture à h(30), réponse à h(20)).
    await demande('gmail', { lecture: h(30), gmail: h(20) });
    // 2. Envoi manuel seul, depuis l'application.
    const m = await demande('manuel', { lecture: h(30) });
    await manuel(m, 'envoye', h(18));
    // 3. Les deux : l'envoi manuel est le plus récent, puis (4) la réponse Gmail est la plus récente.
    const deux = await demande('deuxManuelRecent', { lecture: h(30), gmail: h(20) });
    await manuel(deux, 'envoye', h(10));
    const deuxG = await demande('deuxGmailRecent', { lecture: h(30), gmail: h(8) });
    await manuel(deuxG, 'envoye', h(12));
    // 5. Aucune date connue : réponse Gmail sans date de message (le fil dit « l'équipe » sans l'heure).
    await demande('sansDate', { lecture: h(30), gmail: null });
    // 6. Statuts exclus : un envoi manuel annulé, en échec ou d'issue inconnue plus récent ne gagne jamais ; antérieur à la décision, il ne compte pas non plus.
    const ex = await demande('statuts', { lecture: h(30), gmail: h(20) });
    for (const st of ['annule', 'echec', 'ambigu']) await manuel(ex, st, h(2));
    await manuel(ex, 'envoye', h(40)); // avant la lecture
    // 7. Prévu, pas encore parti : ce n'est pas « répondu » (Vrai ou rien), aucune date.
    const prevu = await demande('prevu', { lecture: h(30) });
    await manuel(prevu, 'prevu', h(15), false);
    // 8. « À vous » non affectée : exception sans réponse.
    await demande('aVous', { lecture: h(5) });
    // 9. Envoi du SERVICE (table envois) après la lecture : compte dans la date.
    const sv = await demande('service', { lecture: h(30), gmail: h(20) });
    await db.insert(s.envois).values({ passageId: p!.id, decisionId: sv.decisionId, filId: sv.filId, dossierId: sv.id, messageGmail: 'm-service', codeMessage: 'T1' as never, modele: 'T1', messageId: '<sv@example.test>', statut: 'envoye', creeLe: h(6), envoyeLe: h(6) });
  });
  after(async () => { await base?.sql.end(); });

  it('la plus récente entre Gmail, envois de l\'équipe et envois du service ; aucune date : null', async () => {
    assert.equal(iso(await dateDe('gmail')), h(20).toISOString());
    assert.equal(iso(await dateDe('manuel')), h(18).toISOString());
    assert.equal(iso(await dateDe('deuxManuelRecent')), h(10).toISOString());
    assert.equal(iso(await dateDe('deuxGmailRecent')), h(8).toISOString());
    assert.equal(iso(await dateDe('sansDate')), null);
    assert.equal(iso(await dateDe('prevu')), null);
    assert.equal(iso(await dateDe('service')), h(6).toISOString());
    assert.equal(iso(await dateDe('aVous')), null);
  });

  it('un envoi annulé, en échec, d\'issue inconnue ou antérieur à la lecture ne donne jamais la date', async () => {
    assert.equal(iso(await dateDe('statuts')), h(20).toISOString());
  });

  it('Par demande : les lignes de l\'onglet portent la date de la réponse ; « À vous » et les autres onglets restent sans', async () => {
    const att = (await lireDemandes(base.db, 'attente', null, MAINTENANT, 1)).lignes;
    const date = (nom: string) => att.find((l) => l.id === ids[nom])?.repondueLe;
    assert.equal(iso(date('gmail') ?? null), h(20).toISOString());
    assert.equal(iso(date('deuxManuelRecent') ?? null), h(10).toISOString());
    assert.equal(iso(date('sansDate') ?? null), null, 'aucune date connue : affichage inchangé');
    assert.ok(att.some((l) => l.id === ids.sansDate), 'la demande sans date est bien dans l\'onglet');
    const av = (await lireDemandes(base.db, 'aVous', null, MAINTENANT, 1)).lignes;
    assert.ok(av.some((l) => l.id === ids.aVous));
    for (const l of av) assert.equal(l.repondueLe ?? null, null, 'jamais de date de réponse hors de l\'onglet En attente');
  });

  it('Par cliente : les demandes du segment portent la date ; l\'historique non', async () => {
    const lu = await lireDemandesParCliente(base.db, 'attente', null, MAINTENANT, 'recentes');
    const l = lu.segment.find((x) => x.id === ids.manuel);
    assert.equal(iso(l?.repondueLe ?? null), h(18).toISOString());
    for (const x of lu.historique) assert.equal(x.repondueLe ?? null, null);
  });

  it('affichage : « répondu » et son infobulle quand la date est connue, sinon la règle d\'avant', () => {
    const recu = h(30);
    assert.equal(dateAffichee(recu, 'lecture', MAINTENANT, h(20)), 'répondu hier, 19 h 00');
    assert.equal(titreDate('lecture', h(20)), 'Date de votre dernière réponse (Gmail ou application).');
    assert.match(dateAffichee(recu, 'lecture', MAINTENANT), /^lu /);
    assert.equal(titreDate('gmail'), DEMANDES.date.infobulleGmail);
  });
});

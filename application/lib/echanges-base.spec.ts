// Lot B : date du dernier message de plusieurs demandes en une requête, sur une vraie base (fixtures synthétiques).
// SAV_TEST_DATABASE_URL pointe une base locale jetable déjà migrée ; sans elle, ce fichier ne fait rien.
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { after, before, describe, it } from 'node:test';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import * as s from '../../store/schema.ts';
import { commande, lecteurSql } from '../../store/vue-client.ts';
import { groupesDesDemandes } from './demandes-base.ts';
import { derniereReclamationParDemande, dernierMessageDesDemandes, reclamationsDeCommande, ticketsDesDemandes } from './echanges-base.ts';
import { reclamationsLiees } from './echanges-cliente.ts';
import { STATUT_TICKET_EQUIPE } from './vocabulaire-equipe.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const MAINTENANT = new Date('2026-11-13T14:00:00Z');
const h = (heures: number) => new Date(MAINTENANT.getTime() - heures * 3_600_000);

let base: Base;
const ids: Record<string, number> = {};

describe('dernierMessageDesDemandes (base)', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate passages, fils, decisions, envois, envois_manuels, tickets, brouillons, alertes, dossiers, dossiers_fils, exceptions_traitees, journal_reglages restart identity cascade`;
    const db = base.db;
    const [p] = await db.insert(s.passages).values({ statut: 'reussi', mode: 'brouillon', debut: h(50), fin: h(50), comptes: {} }).returning();
    const dossier = async (nom: string, gmail: Date | null, extra: Partial<typeof s.decisions.$inferInsert> = {}) => {
      const filId = `fil-${nom}`;
      await db.insert(s.fils).values({ id: filId, etat: 'AUTO', dernierAuteur: gmail ? 'cliente' : null, dernierMessageLe: gmail, dernierAuteurReleveLe: gmail ? MAINTENANT : null });
      const [d] = await db.insert(s.dossiers).values({ etat: 'AUTO', flux: null, ouvertLe: h(48), majLe: h(1) }).returning();
      await db.insert(s.dossiersFils).values({ dossierId: d!.id, filId });
      await db.insert(s.decisions).values({
        passageId: p!.id, filId, messageGmail: `m-${nom}`, versionRouteur: 'v-test', route: 'aucune_action', routeAujourdhui: 'aucune_action', codeMessage: null, actions: [],
        motif: 'aucune_action', regle: '§test', urgente: false, dossierId: d!.id, decideLe: h(3), ...extra,
      });
      ids[nom] = d!.id;
    };
    await dossier('gmail', h(5));
    await dossier('lecture', null);
    await dossier('deux', h(6), { numeroRetenu: '#15400', numerosExtraits: ['#15400', '#15401'] }); // cite deux commandes
    await dossier('ignoree', h(6), { numeroRetenu: '#15400', numerosExtraits: ['#15400'], motif: 'exclusion_test' }); // e-mail ignoré, même commande
    await dossier('statuts', h(7));
    const decisionDe = async (nom: string) => (await db.select({ id: s.decisions.id }).from(s.decisions).where(eq(s.decisions.dossierId, ids[nom]!)))[0]!.id;
    const ticket = (nom: string, dec: number, commande: string, codeAction: 'F1' | 'F2' | 'F3', statut: 'prevu' | 'cree' | 'ambigu' | 'echec', heures: number) =>
      db.insert(s.tickets).values({ passageId: p!.id, decisionId: dec, commande, codeAction, statut, dossierId: ids[nom]!, creeLe: h(heures) });
    const dDeux = await decisionDe('deux');
    await ticket('deux', dDeux, '#15400', 'F1', 'echec', 30); // commande A, ancien, refusé
    await ticket('deux', dDeux, '#15400', 'F2', 'cree', 20); // commande A, plus récent
    await ticket('deux', dDeux, '#15401', 'F1', 'ambigu', 10); // commande B, le plus récent de la demande
    const dSt = await decisionDe('statuts');
    await ticket('statuts', dSt, '#15402', 'F1', 'prevu', 9);
    await ticket('ignoree', await decisionDe('ignoree'), '#15400', 'F3', 'cree', 5); // ticket d'une demande que la page ne liste pas
    await ticket('gmail', await decisionDe('gmail'), '#15403', 'F3', 'echec', 8);
  });
  after(async () => { await base.fermer(); });

  it('une requête, toutes les demandes : date Gmail ou heure de lecture, source dite', async () => {
    const r = await dernierMessageDesDemandes(base.db, [ids.gmail!, ids.lecture!, 999_999]);
    assert.equal(r.size, 2);
    assert.deepEqual(r.get(ids.gmail!), { le: h(5), source: 'gmail' });
    assert.equal(r.get(ids.lecture!)?.source, 'lecture');
    assert.ok(r.get(ids.lecture!)!.le instanceof Date);
  });
  it('aucune demande : rien lu', async () => assert.equal((await dernierMessageDesDemandes(base.db, [])).size, 0));
  it('tous les statuts sont lus, échec et ambigu compris, avec commande, statut et date', async () => {
    const t = await ticketsDesDemandes(base.db, [ids.deux!, ids.statuts!, ids.gmail!, ids.lecture!, 999_999]);
    assert.equal(t.length, 5);
    assert.deepEqual(new Set(t.map((x) => x.statut)), new Set(['echec', 'cree', 'ambigu', 'prevu']));
    const b = t.find((x) => x.commande === '#15401')!;
    assert.deepEqual({ demande: b.demande, statut: b.statut, codeAction: b.codeAction, le: b.le }, { demande: ids.deux, statut: 'ambigu', codeAction: 'F1', le: h(10) });
    assert.equal((await ticketsDesDemandes(base.db, [])).length, 0);
  });
  it('fiche cliente : la plus récente par demande, quelle que soit la commande', async () => {
    const par = derniereReclamationParDemande(await ticketsDesDemandes(base.db, [ids.deux!, ids.statuts!, ids.gmail!, ids.lecture!]));
    assert.equal(par.size, 3);
    assert.equal(par.get(ids.deux!)!.statut, 'ambigu');
    assert.equal(par.get(ids.statuts!)!.statut, 'prevu');
    assert.equal(par.get(ids.gmail!)!.statut, 'echec');
    assert.equal(par.has(ids.lecture!), false);
  });
  it('page commande : seul le ticket de sa commande, jamais celui d’une autre commande de la même demande', async () => {
    const tickets = await ticketsDesDemandes(base.db, [ids.deux!, ids.statuts!, ids.gmail!, ids.lecture!]);
    const a = derniereReclamationParDemande(tickets, '#15400');
    assert.equal(a.size, 1);
    assert.equal(a.get(ids.deux!)!.statut, 'cree'); // le plus récent de la commande A, pas l'ambigu de la B
    assert.equal(a.get(ids.deux!)!.codeAction, 'F2');
    const b = derniereReclamationParDemande(tickets, '#15401');
    assert.equal(b.get(ids.deux!)!.statut, 'ambigu');
    assert.equal(derniereReclamationParDemande(tickets, '#99999').size, 0);
    assert.equal(derniereReclamationParDemande(tickets, '15400').size, 0); // la colonne porte « # » : pas de repli sur un nombre nu
  });
  it('échec et ambigu sont dits en mots d’équipe sur la page commande', async () => {
    const tickets = await ticketsDesDemandes(base.db, [ids.deux!, ids.gmail!]);
    const maintenant = new Date(MAINTENANT);
    const ligneB = reclamationsLiees([ids.deux!], derniereReclamationParDemande(tickets, '#15401'), maintenant);
    assert.equal(ligneB.length, 1);
    assert.ok(ligneB[0]!.texte.startsWith(STATUT_TICKET_EQUIPE.ambigu));
    const ligneG = reclamationsLiees([ids.gmail!], derniereReclamationParDemande(tickets, '#15403'), maintenant);
    assert.ok(ligneG[0]!.texte.startsWith(STATUT_TICKET_EQUIPE.echec));
    assert.equal(reclamationsLiees([ids.deux!], derniereReclamationParDemande(tickets, '#15999'), maintenant).length, 0);
  });
  it('page commande, par la fonction de la page : la demande citant deux numéros ne prête que le ticket de la commande ouverte', async () => {
    const lecteur = lecteurSql(base.db);
    for (const [numero, statut] of [['#15400', STATUT_TICKET_EQUIPE.cree], ['#15401', STATUT_TICKET_EQUIPE.ambigu]] as const) {
      const demandes = await commande(lecteur, numero);
      assert.ok(demandes.some((d) => d.id === ids.deux), `${numero} : la demande est liée à la commande`);
      const groupes = await groupesDesDemandes(base.db, demandes.map((d) => d.id), MAINTENANT);
      const lignes = await reclamationsDeCommande(base.db, demandes, groupes, numero, MAINTENANT);
      assert.deepEqual(lignes.map((l) => l.demande), [ids.deux], `${numero} : une ligne, la demande liée`);
      assert.ok(lignes[0]!.texte.startsWith(statut), `${numero} : ${lignes[0]!.texte}`);
    }
  });
  it('page commande : une demande ignorée (non listée) n’apporte pas sa réclamation', async () => {
    const demandes = await commande(lecteurSql(base.db), '#15400');
    assert.ok(demandes.some((d) => d.id === ids.ignoree), 'la demande ignorée cite bien la commande');
    const groupes = await groupesDesDemandes(base.db, demandes.map((d) => d.id), MAINTENANT);
    assert.equal(groupes.get(ids.ignoree!)?.exclue, true);
    const lignes = await reclamationsDeCommande(base.db, demandes, groupes, '#15400', MAINTENANT);
    assert.deepEqual(lignes.map((l) => l.demande), [ids.deux]);
  });
});

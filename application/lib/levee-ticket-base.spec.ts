// LEVEE-TICKET-AMBIGU (lot C, 2026-11-19) : la levée d'un ticket Futurlog `ambigu` ou `prevu` ancien par le VRAI appel de l'action (leverTicket,
// app/(app)/dossiers/[id]/commandes-relance.ts), jusqu'au magasin sur une base Postgres jetable locale (SAV_TEST_DATABASE_URL, déjà migrée ; sans
// elle, ce fichier saute). Seules la session, la redirection et la revalidation sont remplacées ; le rôle vient de ADRESSES_ADMIN, comme en vrai.
// Aucun appel à Futurlog : aucune doublure de Futurlog n'est posée, et le fetch global refuse tout appel pendant le test.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, before, describe, it } from 'node:test';
import { sql } from 'drizzle-orm';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import * as s from '../../store/schema.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const ADMIN = 'simon@exemple.test';
const EQUIPE = 'cindy@exemple.test';
process.env.ADRESSES_ADMIN = ADMIN;
class Redirection extends Error {
  cible: string;
  constructor(cible: string) { super(cible); this.cible = cible; }
}
let ouverte: Base | null = null;
let qui = ADMIN;
const doublures = globalThis as unknown as Record<string, unknown>;
doublures.__leveeTicket = {
  auth: async () => ({ user: { email: qui } }),
  autorisee: () => true,
  redirect: (cible: string) => { throw new Redirection(cible); },
  revalidatePath: () => {},
  base: () => (ouverte ??= ouvrir(URL_BASE!)),
};
const module_ = (noms: string[]): string => `data:text/javascript,${encodeURIComponent(noms.map((n) => `export const ${n} = (...a) => globalThis.__leveeTicket.${n}(...a);`).join('\n'))}`;
registerHooks({
  resolve(specifier, context, suite) {
    if (specifier === 'server-only') return { url: 'data:text/javascript,export {}', shortCircuit: true };
    if (context.parentURL?.includes('/dossiers/[id]/commandes-relance.ts') || context.parentURL?.includes('/dossiers/%5Bid%5D/commandes-relance.ts')) {
      if (specifier === 'next/navigation') return { url: module_(['redirect']), shortCircuit: true };
      if (specifier === 'next/cache') return { url: module_(['revalidatePath']), shortCircuit: true };
      if (specifier.endsWith('/auth.ts')) return { url: module_(['auth', 'autorisee']), shortCircuit: true };
      if (specifier.endsWith('/lib/base.ts')) return { url: module_(['base']), shortCircuit: true };
    }
    return suite(specifier, context);
  },
});

const ids: Record<string, number> = {};
let dossierId = 0;
const fetchOrigine = globalThis.fetch;

describe('LEVEE-TICKET-AMBIGU : levée d’un ticket incertain, administration seule, journalisée, jamais reprise', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  before(async () => {
    globalThis.fetch = (() => { throw new Error('appel réseau interdit dans ce test'); }) as typeof fetch;
    const b = (doublures.__leveeTicket as { base: () => Base }).base();
    await b.sql`truncate passages, fils, decisions, tickets, mails_futurlog, dossiers, dossiers_fils, conversations, journal_reglages restart identity cascade`;
    const db = b.db;
    const [p] = await db.insert(s.passages).values({ statut: 'reussi', mode: 'envoi', debut: new Date(), fin: new Date(), comptes: {} }).returning();
    await db.insert(s.fils).values({ id: 'fil-levee', etat: 'AUTO' });
    const [d] = await db.insert(s.dossiers).values({ etat: 'AUTO' }).returning();
    dossierId = d!.id;
    await db.insert(s.dossiersFils).values({ dossierId, filId: 'fil-levee' });
    const [x] = await db.insert(s.decisions).values({
      passageId: p!.id, filId: 'fil-levee', messageGmail: 'm-levee', versionRouteur: 'v-test', route: 'exception', routeAujourdhui: 'exception', codeMessage: null, actions: [],
      motif: 'formulaire_non_conforme', regle: '§test', urgente: false, intentionA: 'suivi_colis', dossierId, decideLe: new Date(),
    }).returning();
    const ticket = async (nom: string, statut: 'ambigu' | 'prevu' | 'cree', heures: number) => {
      const [t] = await db.insert(s.tickets).values({ passageId: p!.id, decisionId: x!.id, commande: `#2${Object.keys(ids).length}`, codeAction: 'F1', statut, dossierId, creeLe: new Date(Date.now() - heures * 3_600_000),
        detail: statut === 'ambigu' ? 'ambigu:timeout' : null }).returning();
      ids[nom] = t!.id;
    };
    await ticket('ambigu', 'ambigu', 30);
    await ticket('prevuAncien', 'prevu', 2);
    await ticket('prevuRecent', 'prevu', 0.1);
    await ticket('cree', 'cree', 30);
  });
  after(async () => { globalThis.fetch = fetchOrigine; await ouverte?.fermer(); });

  const lever = async (id: number, verifie: boolean, dossier = dossierId): Promise<string> => {
    const { leverTicket } = await import('../app/(app)/dossiers/[id]/commandes-relance.ts');
    const f = new FormData();
    f.set('dossier', String(dossier));
    f.set('id', String(id));
    if (verifie) f.set('verifie', 'oui');
    try { await leverTicket(f); } catch (e) { if (e instanceof Redirection) return e.cible; throw e; }
    throw new Error('aucune redirection');
  };
  const statut = async (id: number): Promise<string> => {
    const b = (doublures.__leveeTicket as { base: () => Base }).base();
    return (await b.sql`select statut from tickets where id = ${id}`)[0]!.statut as string;
  };
  const journal = async (): Promise<{ cle: string; avant: string; apres: string; motif: string; auteur: string }[]> =>
    [...await (doublures.__leveeTicket as { base: () => Base }).base().sql`select cle, avant, apres, motif, auteur from journal_reglages order by id`].map((l) => ({ ...l })) as never;

  it('refus : l’équipe (réservé à l’administration), sans la case de vérification, un autre dossier ; rien n’est écrit', async () => {
    qui = EQUIPE;
    assert.equal(await lever(ids.ambigu!, true), `/dossiers/${dossierId}?refus=reserve_admin`);
    qui = ADMIN;
    assert.equal(await lever(ids.ambigu!, false), `/dossiers/${dossierId}?refus=verification_futurlog`);
    assert.equal(await lever(ids.ambigu!, true, dossierId + 1000), `/dossiers/${dossierId + 1000}?refus=ticket_plus_ambigu`);
    assert.equal(await statut(ids.ambigu!), 'ambigu');
    assert.deepEqual(await journal(), []);
  });

  it('ambigu et prevu ancien : levés, journalisés (avant, après, qui) ; prevu récent (appel peut-être en cours) et cree : rien à lever', async () => {
    assert.equal(await lever(ids.ambigu!, true), `/dossiers/${dossierId}?manuel=leve_ticket`);
    assert.equal(await lever(ids.prevuAncien!, true), `/dossiers/${dossierId}?manuel=leve_ticket`);
    assert.equal(await lever(ids.prevuRecent!, true), `/dossiers/${dossierId}?refus=ticket_plus_ambigu`);
    assert.equal(await lever(ids.cree!, true), `/dossiers/${dossierId}?refus=ticket_plus_ambigu`);
    assert.deepEqual([await statut(ids.ambigu!), await statut(ids.prevuAncien!), await statut(ids.prevuRecent!), await statut(ids.cree!)], ['leve', 'leve', 'prevu', 'cree']);
    assert.deepEqual((await journal()).map((l) => ({ ...l, avant: JSON.parse(l.avant) })), [
      { cle: 'ticket_futurlog_leve', avant: { statut: 'ambigu', detail: 'ambigu:timeout', resultatLe: null }, apres: 'leve', motif: `ticket ${ids.ambigu}`, auteur: ADMIN },
      { cle: 'ticket_futurlog_leve', avant: { statut: 'prevu', detail: null, resultatLe: null }, apres: 'leve', motif: `ticket ${ids.prevuAncien}`, auteur: ADMIN },
    ], 'revue adverse : le statut et la cause d’origine restent au journal');
    const b = (doublures.__leveeTicket as { base: () => Base }).base();
    assert.equal((await b.sql`select detail from tickets where id = ${ids.ambigu!}`)[0]!.detail, 'ambigu:timeout', 'le détail d’origine reste sur le ticket');
    assert.equal(await lever(ids.ambigu!, true), `/dossiers/${dossierId}?refus=ticket_plus_ambigu`, 'une deuxième levée ne réécrit rien');
  });

  it('levé : plus une réclamation ouverte, et jamais repris par le passage (aucun doublon de ticket)', async () => {
    const { ticketSansReponseSql } = await import('../../store/conversations.ts');
    const { requeteReserverTicket } = await import('../../store/db.ts');
    const b = (doublures.__leveeTicket as { base: () => Base }).base();
    const ouverts = await b.db.select({ id: s.tickets.id }).from(s.tickets).where(sql.raw(ticketSansReponseSql('tickets')));
    assert.deepEqual(ouverts.map((t) => t.id).sort((a, c) => a - c), [ids.prevuRecent, ids.cree].sort((a, c) => a! - c!));
    const [t] = await b.db.select().from(s.tickets).where(sql`${s.tickets.id} = ${ids.ambigu}`);
    const repris = await requeteReserverTicket(b.db, { passageId: t!.passageId, decisionId: t!.decisionId, commande: t!.commande, codeAction: t!.codeAction });
    assert.deepEqual(repris, [], 'la réservation ne reprend pas un ticket levé');
    assert.equal(await statut(ids.ambigu!), 'leve');
  });

  it('retour arrière écrit en tête de 0048 : les tickets levés repassent `ambigu`, `leve` refusé ensuite (dernier test : la base est jetable)', async () => {
    const { readFileSync } = await import('node:fs');
    const texte = readFileSync(new URL('../../store/migrations/0048_tickets_leves.sql', import.meta.url), 'utf8');
    const lignes = texte.split('\n').filter((l) => l.startsWith('--   ')).map((l) => l.slice(5)).filter((l) => !l.includes('__drizzle_migrations'));
    assert.equal(lignes.length, 3);
    const b = (doublures.__leveeTicket as { base: () => Base }).base();
    for (const l of lignes) await b.sql.unsafe(l);
    assert.deepEqual([await statut(ids.ambigu!), await statut(ids.prevuAncien!)], ['ambigu', 'ambigu']);
    await assert.rejects(b.sql`update tickets set statut = 'leve' where id = ${ids.ambigu!}`, /tickets_statut/);
  });
});

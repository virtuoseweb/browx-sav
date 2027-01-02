// Fiches de geste de H12 b (lot A, migration 0052, store/gestes.ts) : fichier, journal et schéma sans base ; sur base jetable locale
// (SAV_TEST_DATABASE_URL, migrations appliquées) : retour arrière, tickets F6 et F7, création idempotente, un geste ouvert par commande et par dossier,
// clics par le vrai module (double clic, deux connexions), refus sans motif, fiche simulée jamais un geste, traces par état, aucune colonne d'adresse.
// Données synthétiques seulement (n° fictifs, aucune donnée de cliente).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { CONSTATS_GESTE, ETAPES_GESTE, ETATS_GESTE, ETATS_OUVERTS_GESTE, MESURES_GESTE, POSITIONS_FICHE, TYPES_GESTE, VOIES_GESTE } from '../core/gestes.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import {
  annulationFaiteDeFiche, classerGesteSansObjet, confirmerGeste, constaterGeste, creerGeste, gestesDuDossier, gestesOuverts, lireGeste, nombreAConfirmer, noterRenvoiMain,
  preparerRenvoiReel, refuserGeste, rejeterRenvoiMain, reserverIntentionRenvoi,
} from './gestes.ts';
import type { NouveauGeste } from './gestes.ts';
import type { PlafondsGeste } from '../core/gestes.ts';
import { gestes } from './schema-gestes.ts';

const SQL = readFileSync(new URL('./migrations/0052_gestes.sql', import.meta.url), 'utf8');
// H13 (0053) redéfinit gestes_voie, gestes_type_voie et gestes_etape et ajoute quatre colonnes : chaque liste se lit dans la DERNIÈRE migration qui la définit.
const SQL53 = readFileSync(new URL('./migrations/0053_h13_actions.sql', import.meta.url), 'utf8');
const montee53 = SQL53.split('--> statement-breakpoint').map((x) => x.split('\n').filter((l) => !l.startsWith('--')).join('\n').trim()).filter((x) => x !== '').join('\n');
// H13, fin (0054) : trois colonnes et trois contraintes de plus ; gestes_constat et gestes_motif_attente redéfinis (store/migration-0054.test.ts).
const montee54 = readFileSync(new URL('./migrations/0054_h13_renvoi.sql', import.meta.url), 'utf8').split('--> statement-breakpoint')
  .map((x) => x.split('\n').filter((l) => !l.startsWith('--')).join('\n').trim()).filter((x) => x !== '').join('\n');
const JOURNAL = (JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const instructions = SQL.split('--> statement-breakpoint').map((x) => x.split('\n').filter((l) => !l.startsWith('--')).join('\n').trim()).filter((x) => x !== '');
const montee = instructions.join('\n');
// FACTURE-1201 (0077) redéfinit gestes_type, gestes_voie et gestes_etape (geste « tva ») : la dernière définition fait foi.
const montee77 = readFileSync(new URL('./migrations/0077_geste_tva.sql', import.meta.url), 'utf8').split('--> statement-breakpoint')
  .map((x) => x.split('\n').filter((l) => !l.startsWith('--')).join('\n').trim()).filter((x) => x !== '').join('\n');
// F9-TICKET-RETOUR-1202 (0080) redéfinit de même gestes_type, gestes_voie, gestes_etape (geste « retour ») et tickets_code_action (F9).
const montee80 = readFileSync(new URL('./migrations/0080_geste_retour.sql', import.meta.url), 'utf8').split('--> statement-breakpoint')
  .map((x) => x.split('\n').filter((l) => !l.startsWith('--')).join('\n').trim()).filter((x) => x !== '').join('\n');
const listeDe = (contrainte: string): string[] => {
  const re = new RegExp(`"${contrainte}" CHECK \\((?:"\\w+" is null or )?"\\w+" in \\(([^)]*)\\)`);
  const m = re.exec(montee80) ?? re.exec(montee77) ?? re.exec(montee53) ?? re.exec(montee);
  return [...(m?.[1] ?? '').matchAll(/'(\w+)'/g)].map((x) => x[1]!);
};
const retourDe = (texte: string): string[] => texte.split('\n').filter((l) => /^--\s+(DELETE FROM|ALTER TABLE|DROP TABLE|DROP INDEX|CREATE UNIQUE INDEX) /.test(l)).map((l) => l.replace(/^--\s+/, ''));
const retourArriere53 = retourDe(SQL53);
const retourArriere = SQL.split('\n').filter((l) => /^--\s+(DELETE FROM|ALTER TABLE|DROP TABLE) /.test(l)).map((l) => l.replace(/^--\s+/, ''));
const colonnesTable = [
  ...(/CREATE TABLE IF NOT EXISTS "gestes" \(([\s\S]*?)\n\);/.exec(montee)?.[1] ?? '').split('\n').map((l) => /^\t"(\w+)" /.exec(l)?.[1]).filter((c): c is string => c !== undefined),
  ...[...montee53.matchAll(/ALTER TABLE "gestes" ADD COLUMN IF NOT EXISTS "(\w+)"/g)].map((m) => m[1]!),
  ...[...montee54.matchAll(/ALTER TABLE "gestes" ADD COLUMN IF NOT EXISTS "(\w+)"/g)].map((m) => m[1]!),
];

// Colonne interdite : tout nom qui contient « adresse », ou un nom de donnée personnelle ou de texte libre (nom exact).
const interdite = (c: string): boolean => /adresse/.test(c) || /^(nom|prenom|email|telephone|phone|texte|corps|body|objet|note|ville|rue|code_postal|message_texte)$/.test(c);
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const MYRIAM = 'myriam@exemple.test';
const CINDY = 'cindy@exemple.test';
const EMPREINTE = 'a'.repeat(64);

describe('migration 0052 : fichier, journal et schéma', () => {
  it('listes des CHECK égales aux constantes de core/gestes.ts ; tickets : F1 à F7', () => {
    assert.deepEqual(listeDe('gestes_type'), [...TYPES_GESTE]);
    assert.deepEqual(listeDe('gestes_voie'), [...VOIES_GESTE]);
    assert.deepEqual(listeDe('gestes_etat'), [...ETATS_GESTE]);
    assert.deepEqual(listeDe('gestes_etape'), [...ETAPES_GESTE]);
    assert.deepEqual(listeDe('gestes_position'), [...POSITIONS_FICHE]);
    assert.deepEqual(listeDe('gestes_constat'), CONSTATS_GESTE.filter((c) => c !== 'renvoi_cree_main'), 'renvoi_cree_main : migration 0054');
    assert.deepEqual(listeDe('gestes_mesure'), [...MESURES_GESTE]);
    assert.deepEqual(listeDe('tickets_code_action'), ['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F9']); // F9 : migration 0080 (F9-TICKET-RETOUR-1202)
    const ouverts = [...montee.matchAll(/WHERE "etat" in \(([^)]*)\)/g)].map((m) => [...m[1]!.matchAll(/'(\w+)'/g)].map((x) => x[1]));
    assert.deepEqual(ouverts, [[...ETATS_OUVERTS_GESTE], [...ETATS_OUVERTS_GESTE]]);
  });

  it('additive hormis le CHECK des tickets remplacé ; aucune colonne d\'adresse, de nom ni de texte ; retour arrière écrit', () => {
    assert.doesNotMatch(montee, /\b(RENAME|UPDATE|DELETE|INSERT)\b|DROP (TABLE|COLUMN)/i);
    assert.deepEqual([...montee.matchAll(/DROP CONSTRAINT IF EXISTS "(\w+)"/g)].map((m) => m[1]), ['tickets_code_action']);
    assert.deepEqual(colonnesTable.filter(interdite), ['empreinte_adresse']);
    assert.equal(retourArriere.filter((l) => l.startsWith('DROP TABLE')).length, 1);
    assert.match(retourArriere.at(-1)!, /^DELETE FROM "drizzle"\."__drizzle_migrations" WHERE "created_at" = 1797200000000;$/);
  });

  it('journal : idx 52 à la suite de 0051, date croissante, `when` repris par le retour arrière', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0052_gestes');
    assert.deepEqual([JOURNAL[i - 1]!.tag, JOURNAL[i]!.idx, JOURNAL[i]!.when], ['0051_valeurs_proposees', 52, 1797200000000]);
    assert.ok(JOURNAL[i]!.when > JOURNAL[i - 1]!.when);
  });

  it('schéma drizzle : mêmes colonnes et mêmes contraintes nommées que la migration', () => {
    const t = getTableConfig(gestes);
    assert.deepEqual(t.columns.map((c) => c.name).sort(), [...colonnesTable].sort());
    const checksSql = [...new Set([...`${montee}\n${montee53}\n${montee54}`.matchAll(/CONSTRAINT "(gestes_\w+)" CHECK/g)].map((m) => m[1]))].sort();
    assert.deepEqual(t.checks.map((c) => c.name).sort(), checksSql);
    assert.deepEqual(t.indexes.map((x) => x.config.name).sort(), ['gestes_dossier', 'gestes_ouvert_commande', 'gestes_ouvert_dossier']);
  });
});

describe('fiches de geste (lot A) sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let autre: Base;
  before(async () => { base = ouvrir(URL_BASE!); autre = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); await autre?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate gestes, tickets, dossiers_fils, dossiers, decisions, fils, passages restart identity cascade`;
  });

  let n = 0;
  async function dossier(commande = '#15432'): Promise<{ dossierId: number; decisionId: number; filId: string; passageId: number }> {
    const filId = (++n).toString(16).padStart(16, 'c');
    await base.sql`insert into fils (id, etat) values (${filId}, 'AUTO')`;
    const [d] = await base.sql`insert into dossiers (commande, etat, maj_le) values (${commande}, 'AUTO', now()) returning id`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d!.id}, ${filId})`;
    const [p] = await base.sql`insert into passages (statut, mode) values ('reussi', 'ombre') returning id`;
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, decide_le)
      values (${p!.id}, ${filId}, ${`m${n}`}, 'v', 'exception', 'exception', '[]'::jsonb, 'intention_annulation_sans_flux', '§3.1', false, ${d!.id}, now()) returning id`;
    return { dossierId: d!.id as number, decisionId: x!.id as number, filId, passageId: p!.id as number };
  }
  const geste = (d: Awaited<ReturnType<typeof dossier>>, p: Partial<NouveauGeste> = {}): NouveauGeste => ({
    dossierId: d.dossierId, decisionId: d.decisionId, filId: d.filId, messageGmail: 'm1', commande: '#15432', type: 'annulation', voie: 'ticket_f6', position: 'confirme', ...p,
  });
  const viole = (contrainte: string) => (e: unknown) => (e as { constraint_name?: string; cause?: { constraint_name?: string } }).constraint_name === contrainte
    || (e as { cause?: { constraint_name?: string } }).cause?.constraint_name === contrainte;

  it('retour arrière rejoué dans une transaction annulée (0053 d\'abord, 0052 ensuite) : table retirée, CHECK des tickets rendu à F1-F5, journal drizzle retiré ; 0052 reste en place', async () => {
    await creerGeste(base.db, geste(await dossier()));
    assert.equal((await base.sql`select count(*)::int as n from drizzle.__drizzle_migrations where created_at = 1797200000000`)[0]!.n, 1);
    const ANNULER = new Error('annuler');
    await assert.rejects(base.sql.begin(async (tx) => {
      for (const q of [...retourArriere53, ...retourArriere]) await tx.unsafe(q);
      assert.equal((await tx`select to_regclass('gestes') as r`)[0]!.r, null);
      const def = (await tx`select pg_get_constraintdef(oid) as d from pg_constraint where conname = 'tickets_code_action'`)[0]!.d as string;
      assert.doesNotMatch(def, /F6|F7/);
      assert.equal((await tx`select count(*)::int as n from drizzle.__drizzle_migrations where created_at = 1797200000000`)[0]!.n, 0);
      throw ANNULER;
    }), (e) => e === ANNULER);
    assert.equal((await base.sql`select count(*)::int as n from gestes`)[0]!.n, 1);
  });

  it('tickets : F6 et F7 admis par la base, F8 refusé', async () => {
    const d = await dossier();
    for (const [code, commande] of [['F6', '#15432'], ['F7', '#15433']] as const) {
      await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, dossier_id) values (${d.passageId}, ${d.decisionId}, ${commande}, ${code}, ${d.dossierId})`;
    }
    await assert.rejects(base.sql`insert into tickets (passage_id, decision_id, commande, code_action) values (${d.passageId}, ${d.decisionId}, '#15434', 'F8')`, viole('tickets_code_action'));
  });

  it('double préparation : `existe`, même id ; première étape tirée de la voie ; relue telle quelle', async () => {
    const d = await dossier();
    const a = await creerGeste(base.db, geste(d));
    const b = await creerGeste(base.db, geste(d));
    assert.deepEqual([a.issue, b.issue, b.id], ['creee', 'existe', a.id]);
    const g = (await lireGeste(base.db, a.id))!;
    assert.deepEqual([g.type, g.voie, g.etape, g.etat, g.position, g.simule, g.lignes, g.empreinteAdresse], ['annulation', 'ticket_f6', 'ticket_f6', 'a_confirmer', 'confirme', false, null, null]);
    assert.equal((await base.sql`select count(*)::int as n from gestes`)[0]!.n, 1);
  });

  it('un geste ouvert par commande (autre type) et un par dossier (autre commande) ; refusé ou sans objet, la place se libère sauf pour le même type', async () => {
    const d = await dossier();
    const a = await creerGeste(base.db, geste(d));
    assert.deepEqual(await creerGeste(base.db, geste(d, { type: 'adresse', voie: 'ticket_f7', empreinteAdresse: EMPREINTE })), { issue: 'existe', id: a.id }, 'même commande');
    assert.deepEqual(await creerGeste(base.db, geste(d, { commande: '#15433' })), { issue: 'existe', id: a.id }, 'même dossier');
    assert.equal((await refuserGeste(base.db, a.id, MYRIAM, 'La cliente a rappelé, elle garde la commande.')).ok, true);
    assert.equal((await creerGeste(base.db, geste(d, { type: 'adresse', voie: 'ticket_f7', empreinteAdresse: EMPREINTE }))).issue, 'creee', 'place libérée');
    assert.equal((await creerGeste(base.db, geste(await dossier(), { commande: '#15499' }))).issue, 'creee');
    assert.deepEqual(await creerGeste(base.db, geste(d, { dossierId: (await dossier()).dossierId })), { issue: 'existe', id: a.id }, 'même commande et type refusé : existe, l\'équipe');
  });

  it('fiches simulées à part : ne tiennent pas la place d\'une fiche réelle ; jamais un clic ; restent à confirmer (CHECK)', async () => {
    const d = await dossier();
    const s = await creerGeste(base.db, geste(d, { position: 'ombre' }));
    const r = await creerGeste(base.db, geste(d));
    assert.deepEqual([s.issue, r.issue], ['creee', 'creee']);
    assert.equal((await creerGeste(base.db, geste(d, { position: 'ombre' }))).issue, 'existe');
    assert.deepEqual(await confirmerGeste(base.db, s.id, MYRIAM), { ok: false, code: 'simule' });
    assert.deepEqual(await refuserGeste(base.db, s.id, MYRIAM, 'motif valable'), { ok: false, code: 'simule' });
    assert.deepEqual(await classerGesteSansObjet(base.db, s.id, MYRIAM), { ok: false, code: 'simule' });
    await assert.rejects(base.sql`update gestes set etat = 'confirme', confirme_par = ${MYRIAM}, confirme_le = now() where id = ${s.id}`, viole('gestes_simule'));
    await assert.rejects(base.sql`update gestes set position = 'confirme' where id = ${s.id}`, viole('gestes_simule_position'));
    assert.deepEqual((await gestesOuverts(base.db, true)).map((g) => g.id), [s.id]);
    assert.deepEqual((await gestesOuverts(base.db, false)).map((g) => g.id), [r.id]);
  });

  it('double clic et deux personnes sur deux connexions : une seule confirmation écrite, la seconde lit qui l\'a faite', async () => {
    const d = await dossier();
    const { id } = await creerGeste(base.db, geste(d));
    const [a, b] = await Promise.all([confirmerGeste(base.db, id, MYRIAM), confirmerGeste(autre.db, id, CINDY)]);
    const gagnant = a.ok ? a : b;
    const perdant = a.ok ? b : a;
    assert.equal(gagnant.ok, true);
    assert.equal(perdant.ok, false);
    if (perdant.ok || perdant.code !== 'deja' || !gagnant.ok) throw new Error('issue attendue');
    assert.deepEqual([perdant.etat, perdant.par], ['confirme', gagnant.geste.confirmePar]);
    const encore = await confirmerGeste(base.db, id, MYRIAM);
    assert.equal(encore.ok, false);
    assert.equal((await base.sql`select count(*)::int as n from gestes where etat = 'confirme'`)[0]!.n, 1);
    assert.deepEqual(await refuserGeste(base.db, id, CINDY, 'trop tard pour refuser'), { ok: false, code: 'deja', etat: 'confirme', par: gagnant.geste.confirmePar, le: gagnant.geste.confirmeLe });
  });

  it('refus sans motif (ou motif de moins de 3 signes) : rien n\'est écrit ; avec motif : refusé, auteur et heure ; auteur vide refusé', async () => {
    const { id } = await creerGeste(base.db, geste(await dossier()));
    for (const m of ['', '  ', 'no']) assert.deepEqual(await refuserGeste(base.db, id, MYRIAM, m), { ok: false, code: 'motif' }, m);
    assert.deepEqual(await refuserGeste(base.db, id, '', 'motif valable'), { ok: false, code: 'auteur' });
    assert.equal((await lireGeste(base.db, id))!.etat, 'a_confirmer');
    const r = await refuserGeste(base.db, id, MYRIAM, '  Commande déjà partie, vu au téléphone.  ');
    assert.ok(r.ok);
    assert.deepEqual([r.geste.etat, r.geste.refusePar, r.geste.motifRefus], ['refuse', MYRIAM, 'Commande déjà partie, vu au téléphone.']);
    await assert.rejects(base.sql`update gestes set motif_refus = null where id = ${id}`, viole('gestes_traces'));
  });

  it('« Plus lieu d\'être » : sans objet, auteur et heure ; un geste confirmé ne se clôt pas ainsi', async () => {
    const d = await dossier();
    const { id } = await creerGeste(base.db, geste(d));
    const r = await classerGesteSansObjet(base.db, id, CINDY);
    assert.ok(r.ok);
    assert.deepEqual([r.geste.etat, r.geste.sansObjetPar], ['sans_objet', CINDY]);
    const autreGeste = await creerGeste(base.db, geste(await dossier('#15440'), { commande: '#15440' }));
    await confirmerGeste(base.db, autreGeste.id, MYRIAM);
    assert.equal((await classerGesteSansObjet(base.db, autreGeste.id, CINDY)).ok, false);
    assert.deepEqual((await gestesDuDossier(base.db, d.dossierId)).map((g) => g.etat), ['sans_objet']);
  });

  it('traces par état : chaque état porte exactement les siennes (CHECK gestes_traces)', async () => {
    const d = await dossier();
    const { id } = await creerGeste(base.db, geste(d));
    await assert.rejects(base.sql`update gestes set etat = 'confirme' where id = ${id}`, viole('gestes_traces'), 'confirmé sans personne en position « à confirmer »');
    await assert.rejects(base.sql`update gestes set etat = 'fait', confirme_par = ${MYRIAM}, confirme_le = now() where id = ${id}`, viole('gestes_traces'), 'fait sans heure');
    await assert.rejects(base.sql`update gestes set etat = 'ambigu', confirme_par = ${MYRIAM}, confirme_le = now() where id = ${id}`, viole('gestes_traces'), 'ambigu sans code');
    await assert.rejects(base.sql`update gestes set etat = 'attente_futurlog', confirme_par = ${MYRIAM}, confirme_le = now() where id = ${id}`, viole('gestes_traces'), 'attente sans ticket');
    await assert.rejects(base.sql`update gestes set etat = 'trop_tard', confirme_par = ${MYRIAM}, confirme_le = now() where id = ${id}`, viole('gestes_traces'), 'trop tard sans constat');
    await assert.rejects(base.sql`update gestes set etat = 'sans_objet', sans_objet_le = now() where id = ${id}`, viole('gestes_traces'), 'sans objet sans auteur ni code');
    await assert.rejects(base.sql`update gestes set confirme_par = ${MYRIAM} where id = ${id}`, viole('gestes_traces'), 'à confirmer avec une confirmation');
    await base.sql`update gestes set etat = 'sans_objet', sans_objet_le = now(), detail = 'etat_change' where id = ${id}`; // écart relu par le service
    const auto = await creerGeste(base.db, geste(await dossier('#15450'), { commande: '#15450', position: 'auto' }));
    await base.sql`update gestes set etat = 'confirme' where id = ${auto.id}`; // position automatique : aucune personne
    await base.sql`update gestes set etat = 'echec', detail = 'annulee_futurlog_pas_shopify' where id = ${auto.id}`;
  });

  it('geste tva (0077) : seule la voie orderupdate, étape orderupdate admise ; aucune autre fiche ne prend cette voie', async () => {
    const p = await creerGeste(base.db, geste(await dossier('#15470'), { commande: '#15470', type: 'tva', voie: 'orderupdate' }));
    const lu = await lireGeste(base.db, p.id);
    assert.deepEqual([lu!.type, lu!.voie, lu!.etape], ['tva', 'orderupdate', 'orderupdate']);
    await assert.rejects(creerGeste(base.db, geste(await dossier('#15471'), { commande: '#15471', type: 'tva', voie: 'ordercreate' })), /voie hors geste/, 'garde du magasin');
    await assert.rejects(base.sql`update gestes set voie = 'ordercreate' where id = ${p.id}`, viole('gestes_type_voie'), 'garde de la base : tva sans orderupdate');
    await assert.rejects(base.sql`update gestes set type = 'annulation' where id = ${p.id}`, viole('gestes_type_voie'), 'garde de la base : orderupdate hors tva');
    await assert.rejects(base.sql`update gestes set type = 'renvoi' where id = ${p.id}`, (e) => viole('gestes_type_voie')(e) || viole('gestes_lignes')(e));
    await assert.rejects(base.sql`update gestes set type = 'inconnu' where id = ${p.id}`, viole('gestes_type'));
  });

  it('colonnes fermées : code court seulement dans `detail`, empreinte réservée à l\'adresse, lignes au renvoi seul, voie du type', async () => {
    const d = await dossier();
    const { id } = await creerGeste(base.db, geste(d));
    await assert.rejects(base.sql`update gestes set detail = 'Order has been cancelled by staff' where id = ${id}`, viole('gestes_detail'));
    await assert.rejects(base.sql`update gestes set empreinte_adresse = ${EMPREINTE} where id = ${id}`, viole('gestes_adresse'));
    await assert.rejects(base.sql`update gestes set pays_garde = 'FR' where id = ${id}`, viole('gestes_adresse'), 'pays gardé réservé à l\'adresse');
    await assert.rejects(creerGeste(base.db, geste(await dossier('#15464'), { commande: '#15464', type: 'adresse', voie: 'ticket_f7', empreinteAdresse: EMPREINTE, paysGarde: 'fr' })), viole('gestes_adresse'), 'code ISO en capitales');
    await assert.rejects(creerGeste(base.db, geste(await dossier('#15465'), { commande: '#15465', type: 'adresse', voie: 'ticket_f7', empreinteAdresse: EMPREINTE, paysGarde: 'France' })), viole('gestes_adresse'), 'jamais un nom de pays libre');
    const p = await creerGeste(base.db, geste(await dossier('#15466'), { commande: '#15466', type: 'adresse', voie: 'ticket_f7', empreinteAdresse: EMPREINTE, paysGarde: 'FR' }));
    assert.equal((await lireGeste(base.db, p.id))!.paysGarde, 'FR');
    await assert.rejects(base.sql`update gestes set lignes = '[{"sku":"BX-1","quantite":1}]'::jsonb where id = ${id}`, viole('gestes_lignes'));
    await assert.rejects(base.sql`update gestes set voie = 'ordercreate' where id = ${id}`, viole('gestes_type_voie'));
    await assert.rejects(base.sql`update gestes set voie = 'cancelorder' where id = ${id}`, (e) => viole('gestes_voie')(e) || viole('gestes_type_voie')(e), 'H13 : voie CancelOrder retirée');
    await assert.rejects(base.sql`update gestes set reponse_vue_code = 'T58' where id = ${id}`, viole('gestes_reponse_vue'), 'code sans heure ni auteur');
    await assert.rejects(base.sql`update gestes set reponse_vue_code = 'T99', reponse_vue_le = now(), reponse_vue_par = ${MYRIAM} where id = ${id}`, viole('gestes_reponse_vue'));
    await base.sql`update gestes set reponse_vue_code = 'T58', reponse_vue_le = now(), reponse_vue_par = ${MYRIAM} where id = ${id}`;
    await assert.rejects(base.sql`update gestes set motif_attente = 'autre' where id = ${id}`, viole('gestes_motif_attente'));
    await base.sql`update gestes set motif_attente = 'plafond_vide' where id = ${id}`;
    await assert.rejects(creerGeste(base.db, geste(await dossier('#15460'), { commande: '#15460', type: 'adresse', voie: 'ticket_f7', empreinteAdresse: '12 rue des Lilas' })), viole('gestes_adresse'));
    await assert.rejects(creerGeste(base.db, geste(await dossier('#15461'), { commande: '#15461', type: 'renvoi', voie: 'ordercreate', prepare: { par: MYRIAM, le: new Date() } })), viole('gestes_lignes'));
    const r = await creerGeste(base.db, geste(await dossier('#15462'), { commande: '#15462', type: 'renvoi', voie: 'ordercreate', lignes: [{ sku: 'BX-KIT-01', quantite: 2 }], prepare: { par: MYRIAM, le: new Date() } }));
    assert.deepEqual((await lireGeste(base.db, r.id))!.lignes, [{ sku: 'BX-KIT-01', quantite: 2 }]);
    await assert.rejects(creerGeste(base.db, geste(await dossier('#15463'), { commande: '#15463', type: 'renvoi', voie: 'ticket_f6' })), /voie hors geste/);
  });

  it('aucune colonne d\'adresse, de nom ni de texte en base (information_schema)', async () => {
    const cols = (await base.sql`select column_name as c from information_schema.columns where table_name = 'gestes'`).map((r) => r.c as string);
    assert.equal(cols.length, colonnesTable.length);
    assert.deepEqual(cols.filter(interdite), ['empreinte_adresse']);
  });
  // Lot F : constat d'une personne sur la réponse de Futurlog (« Futurlog a fait le changement », « trop tard », « Je reprends la main »).
  async function enAttente(d: Awaited<ReturnType<typeof dossier>>): Promise<number> {
    const { id } = await creerGeste(base.db, geste(d, { type: 'adresse', voie: 'ticket_f7', empreinteAdresse: EMPREINTE, paysGarde: 'FR' }));
    assert.equal((await confirmerGeste(base.db, id, MYRIAM)).ok, true);
    const [t] = await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, dossier_id, statut) values (${d.passageId}, ${d.decisionId}, '#15432', 'F7', ${d.dossierId}, 'cree') returning id`;
    await base.sql`update gestes set etat = 'attente_futurlog', etape = 'attente_constat_f7', ticket_id = ${t!.id} where id = ${id}`;
    return id;
  }

  it('constat : seulement sur une demande à Futurlog sans constat ; double clic et deux connexions : un seul constat, auteur et heure gardés', async () => {
    const d = await dossier();
    const id = await enAttente(d);
    const [a, b] = await Promise.all([constaterGeste(base.db, id, MYRIAM, 'futurlog_trop_tard'), constaterGeste(autre.db, id, CINDY, 'repris')]);
    const gagnant = a.ok ? a : b;
    assert.equal([a.ok, b.ok].filter(Boolean).length, 1);
    if (!gagnant.ok) throw new Error('issue attendue');
    const g = (await base.sql`select constat, constat_par, constat_le, etat from gestes where id = ${id}`)[0]!;
    assert.equal(g.etat, 'attente_futurlog');
    assert.ok(g.constat === 'futurlog_trop_tard' || g.constat === 'repris');
    assert.ok(g.constat_par === MYRIAM || g.constat_par === CINDY);
    assert.notEqual(g.constat_le, null);
    const encore = await constaterGeste(base.db, id, MYRIAM, 'repris');
    assert.equal(encore.ok, false);
    if (encore.ok || encore.code !== 'deja') throw new Error('déjà attendu');
    assert.equal(encore.par, g.constat_par);
  });

  it('H13 : « Futurlog a fait le changement » d’une adresse est accepté par le magasin (plus de constat fermé ; la suite attend le transporteur)', async () => {
    const id = await enAttente(await dossier());
    const r = await constaterGeste(base.db, id, MYRIAM, 'futurlog_fait');
    assert.equal(r.ok, true);
    assert.deepEqual([(await lireGeste(base.db, id))!.constat, (await lireGeste(base.db, id))!.constatPar], ['futurlog_fait', MYRIAM]);
  });

  it('H13 : position automatique (`confirme` sans personne, rien commencé) : une personne peut quand même cliquer « Je confirme » ; commencé : refusé', async () => {
    const d = await dossier();
    const { id } = await creerGeste(base.db, geste(d, { position: 'auto' }));
    await base.sql`update gestes set etat = 'confirme' where id = ${id}`;
    const r = await confirmerGeste(base.db, id, CINDY);
    assert.ok(r.ok);
    assert.equal(r.geste.confirmePar, CINDY);
    assert.equal((await confirmerGeste(base.db, id, MYRIAM)).ok, false, 'un seul clic écrit');
    const c = await creerGeste(base.db, geste(await dossier('#15480'), { commande: '#15480', position: 'auto' }));
    await base.sql`update gestes set etat = 'confirme', etape = 'attente_constat_f6' where id = ${c.id}`;
    assert.equal((await confirmerGeste(base.db, c.id, CINDY)).ok, false, 'étape commencée : refusé');
    assert.equal((await lireGeste(base.db, c.id))!.confirmePar, null);
  });

  it('constat refusé hors attente de Futurlog, sur une fiche simulée, avec un auteur vide ou un constat inconnu', async () => {
    const d = await dossier();
    const { id } = await creerGeste(base.db, geste(d));
    assert.equal((await constaterGeste(base.db, id, MYRIAM, 'futurlog_fait')).ok, false, 'à confirmer');
    const s = await creerGeste(base.db, geste(d, { position: 'ombre' }));
    assert.deepEqual(await constaterGeste(base.db, s.id, MYRIAM, 'futurlog_fait'), { ok: false, code: 'simule' });
    const e = await enAttente(await dossier('#15440'));
    assert.deepEqual(await constaterGeste(base.db, e, '', 'repris'), { ok: false, code: 'auteur' });
    assert.deepEqual(await constaterGeste(base.db, e, MYRIAM, 'autre' as never), { ok: false, code: 'constat' });
    assert.equal((await lireGeste(base.db, e))!.constat, null);
  });

  // F7-SANS-OBJET-NON-LEVE (lot L1) : « Je reprends la main » conclu tout de suite par le chemin direct de constaterGeste (étape reprenable, rien en attente de
  // Futurlog) lève le F7 `cree` de la commande du geste, `adresse_sans_objet`, dans la même transaction ; un F7 d'une autre commande, un F6 de la même commande
  // et le F7 d'un geste d'annulation restent ouverts.
  it('F7-SANS-OBJET-NON-LEVE : « repris » par le chemin direct lève seulement le F7 `cree` de la commande du geste (adresse_sans_objet)', async () => {
    const d = await dossier();
    const id = await enAttente(d);
    await base.sql`update gestes set etat = 'confirme', etape = 'attente_transporteur' where id = ${id}`;
    const ajout = async (commande: string, code: string) => (await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, dossier_id, statut) values (${d.passageId}, ${d.decisionId}, ${commande}, ${code}, ${d.dossierId}, 'cree') returning id`)[0]!.id as number;
    const autreCommande = await ajout('#99999', 'F7');
    const autreCode = await ajout('#15432', 'F6');
    const r = await constaterGeste(base.db, id, MYRIAM, 'repris');
    assert.equal(r.ok, true);
    assert.deepEqual([(await lireGeste(base.db, id))!.etat, (await lireGeste(base.db, id))!.detail], ['sans_objet', 'repris']);
    const lignes = (await base.sql`select commande, code_action, statut, detail from tickets order by id`).map((t) => `${t.commande}:${t.code_action}:${t.statut}:${t.detail}`);
    assert.deepEqual(lignes, ['#15432:F7:leve:adresse_sans_objet', '#99999:F7:cree:null', '#15432:F6:cree:null']);
    assert.ok(autreCommande > 0 && autreCode > 0);
  });
  // Corrections de la vague 6 (décision par délégation, à vérifier par Simon) : « Je reprends la main » sur une annulation à l'étape Shopify faite à la main
  // (Futurlog a déjà annulé) lève le F6 de sa commande (`annulation_sans_objet`) ; sans cette levée, le F6 restait `cree` pour toujours (aucun clic, dossier
  // jamais clos). Le F7 de la même commande, le F6 d'une autre commande restent ouverts : un geste d'annulation ne lève jamais un F7.
  it('vague 6 : « repris » direct d\'une annulation (Shopify à la main) lève seulement le F6 `cree` de sa commande (annulation_sans_objet), jamais un F7', async () => {
    const d = await dossier();
    const { id } = await creerGeste(base.db, geste(d, { type: 'annulation', voie: 'ticket_f6' }));
    assert.equal((await confirmerGeste(base.db, id, MYRIAM)).ok, true);
    await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, dossier_id, statut) values (${d.passageId}, ${d.decisionId}, '#15432', 'F6', ${d.dossierId}, 'cree'),
      (${d.passageId}, ${d.decisionId}, '#15432', 'F7', ${d.dossierId}, 'cree'), (${d.passageId}, ${d.decisionId}, '#99999', 'F6', ${d.dossierId}, 'cree')`;
    await base.sql`update gestes set etat = 'confirme', etape = 'annulation_shopify_main' where id = ${id}`;
    assert.equal((await constaterGeste(base.db, id, MYRIAM, 'repris')).ok, true);
    assert.deepEqual((await base.sql`select commande, code_action, statut, detail from tickets order by id`).map((t) => `${t.commande}:${t.code_action}:${t.statut}:${t.detail}`),
      ['#15432:F6:leve:annulation_sans_objet', '#15432:F7:cree:null', '#99999:F6:cree:null']);
  });
  it('vague 6 : « repris » direct d\'un renvoi ne lève aucun ticket (ni F6 ni F7 de sa commande)', async () => {
    const d = await dossier();
    const { id } = await creerGeste(base.db, geste(d, { type: 'renvoi', voie: 'ordercreate', lignes: [{ sku: 'SKU-1', quantite: 1 }], prepare: { par: MYRIAM, le: new Date() } }));
    assert.equal((await confirmerGeste(base.db, id, MYRIAM)).ok, true);
    await base.sql`update gestes set etat = 'confirme', etape = 'attente_expedition_renvoi' where id = ${id}`;
    await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, dossier_id, statut) values (${d.passageId}, ${d.decisionId}, '#15432', 'F7', ${d.dossierId}, 'cree'), (${d.passageId}, ${d.decisionId}, '#15432', 'F6', ${d.dossierId}, 'cree')`;
    assert.equal((await constaterGeste(base.db, id, MYRIAM, 'repris')).ok, true);
    assert.deepEqual([(await lireGeste(base.db, id))!.etat, (await lireGeste(base.db, id))!.detail], ['sans_objet', 'repris']);
    assert.deepEqual((await base.sql`select code_action, statut, detail from tickets order by id`).map((t) => `${t.code_action}:${t.statut}:${t.detail}`), ['F7:cree:null', 'F6:cree:null']);
  });

  it('nombre à confirmer : fiches réelles à confirmer seulement (ni simulées, ni confirmées, ni closes) ; H13 : aucune preuve ne retire une fiche du compte', async () => {
    assert.equal(await nombreAConfirmer(base.db), 0);
    const adresse = { type: 'adresse', voie: 'ticket_f7', empreinteAdresse: EMPREINTE, paysGarde: 'FR' } as const;
    const d1 = await dossier();
    await creerGeste(base.db, geste(d1, adresse));
    await creerGeste(base.db, geste(d1, { ...adresse, position: 'ombre' }));
    const d2 = await dossier('#15450');
    const b = await creerGeste(base.db, geste(d2, { ...adresse, commande: '#15450' }));
    // H13 : une annulation (demande F6) ou un renvoi (orderCreate) se confirme toujours ; sans preuve, l'étape Shopify est faite par une personne plus loin.
    await creerGeste(base.db, geste(await dossier('#15460'), { commande: '#15460' }));
    await creerGeste(base.db, geste(await dossier('#15470'), { commande: '#15470', type: 'renvoi', voie: 'ordercreate', lignes: [{ sku: 'SKU-1', quantite: 1 }], prepare: { par: MYRIAM, le: new Date() } }));
    assert.equal(await nombreAConfirmer(base.db), 4);
    await confirmerGeste(base.db, b.id, MYRIAM);
    assert.equal(await nombreAConfirmer(base.db), 3);
  });

  it('« À vérifier » (issue inconnue) : une personne qui a vérifié clôt la fiche, auteur et heure gardés ; la place se libère', async () => {
    const d = await dossier();
    const id = await enAttente(d);
    await base.sql`update gestes set etat = 'ambigu', etape = null, detail = 'ticket_f7_ambigu' where id = ${id}`;
    const r = await classerGesteSansObjet(base.db, id, CINDY);
    assert.equal(r.ok, true);
    const g = (await lireGeste(base.db, id))!;
    assert.deepEqual([g.etat, g.sansObjetPar, g.detail, g.confirmePar], ['sans_objet', CINDY, 'ambigu_verifie', MYRIAM]);
    assert.notEqual(g.sansObjetLe, null);
    assert.equal((await classerGesteSansObjet(base.db, id, MYRIAM)).ok, false, 'une seule fois');
  });

  it('fiche de remboursement née d\'une annulation : annulation réelle faite, même dossier et même commande ; sinon null', async () => {
    const d = await dossier();
    const { id } = await creerGeste(base.db, geste(d));
    assert.equal(await annulationFaiteDeFiche(base.db, { dossierId: d.dossierId, commande: '#15432' }), null, 'à confirmer');
    await confirmerGeste(base.db, id, MYRIAM);
    await base.sql`update gestes set etat = 'fait', etape = null, fait_le = now() where id = ${id}`;
    assert.equal(await annulationFaiteDeFiche(base.db, { dossierId: d.dossierId, commande: '#15432' }), id);
    assert.equal(await annulationFaiteDeFiche(base.db, { dossierId: d.dossierId, commande: '#15499' }), null, 'autre commande');
    assert.equal(await annulationFaiteDeFiche(base.db, { dossierId: d.dossierId + 99, commande: '#15432' }), null, 'autre dossier');
  });
});

// H13, fin (§2.3 a, c, f) : renvoi préparé par le constat d'une personne, plafonds relus à l'intention sous verrou, n° d'un renvoi créé à la main.
describe('renvoi (H13, fin) sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let autre: Base;
  before(async () => { base = ouvrir(URL_BASE!); autre = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); await autre?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate gestes, intentions_action, tickets, dossiers_fils, dossiers, decisions, fils, passages, parametres restart identity cascade`;
  });
  const MAINTENANT = new Date('2026-11-19T13:00:00Z');
  const LIGNES = [{ sku: 'BX-KIT-01', quantite: 1 }];
  let n = 0;
  async function dossier(commande = '#15432', o: { demandeur?: string | null; numero?: string | null } = {}): Promise<{ dossierId: number; decisionId: number; filId: string; passageId: number }> {
    const filId = (++n).toString(16).padStart(16, 'f');
    await base.sql`insert into fils (id, etat) values (${filId}, 'AUTO')`;
    const [d] = await base.sql`insert into dossiers (commande, etat, maj_le) values (${commande}, 'AUTO', now()) returning id`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d!.id}, ${filId})`;
    const [p] = await base.sql`insert into passages (statut, mode) values ('reussi', 'envoi') returning id`;
    const demandeur = o.demandeur === undefined ? 'b'.repeat(64) : o.demandeur;
    const numero = o.numero === undefined ? commande : o.numero;
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, decide_le, demandeur_hache, numero_retenu)
      values (${p!.id}, ${filId}, ${`m${n}`}, 'v', 'flux_3', 'flux_3', '[]'::jsonb, 'pieces_rattachees', '§3.1', false, ${d!.id}, now(), ${demandeur}, ${numero}) returning id`;
    // Ligne de l'exécuteur plus récente : jamais la décision retenue.
    await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, decide_le)
      values (${p!.id}, ${filId}, ${`envoi:${n}`}, 'v', 'exception', 'exception', '[]'::jsonb, 'envoi', '§3.1', false, ${d!.id}, now())`;
    return { dossierId: d!.id as number, decisionId: x!.id as number, filId, passageId: p!.id as number };
  }
  const regler = async (cle: string, valeur: string) => { await base.sql`insert into parametres (cle, valeur) values (${cle}, ${valeur}) on conflict (cle) do update set valeur = excluded.valeur`; };
  const preparer = (dossierId: number, p: { constat?: 'futurlog_reconnait_erreur' | 'perte_confirmee'; lignes?: { sku: string; quantite: number }[] } = {}) =>
    preparerRenvoiReel(base.db, { dossierId, auteur: MYRIAM, constat: p.constat ?? 'futurlog_reconnait_erreur', lignes: p.lignes ?? LIGNES }, MAINTENANT);

  it('constat d\'une personne : position coupée (défaut), réglage illisible, sans demandeur ni n° : refusés sans fiche ; à confirmer : fiche à confirmer sur la dernière décision du routeur', async () => {
    const d = await dossier();
    assert.deepEqual(await preparer(d.dossierId), { ok: false, code: 'position_coupee' });
    await regler('geste_renvoi', 'n_importe');
    assert.deepEqual(await preparer(d.dossierId), { ok: false, code: 'reglage_illisible' });
    await regler('geste_renvoi', 'confirme');
    assert.deepEqual(await preparer((await dossier('#15433', { demandeur: null })).dossierId), { ok: false, code: 'sans_commande' });
    assert.deepEqual(await preparer((await dossier('#15434', { numero: null })).dossierId), { ok: false, code: 'sans_commande' });
    assert.deepEqual(await preparer(d.dossierId + 999), { ok: false, code: 'dossier_introuvable' });
    assert.deepEqual(await preparer(d.dossierId, { lignes: [] }), { ok: false, code: 'sans_lignes' });
    assert.deepEqual(await preparer(d.dossierId, { lignes: [{ sku: 'BX <KIT>', quantite: 1 }] }), { ok: false, code: 'lignes_invalides' });
    assert.equal((await base.sql`select count(*)::int as n from gestes`)[0]!.n, 0);
    const r = await preparer(d.dossierId);
    assert.equal(r.ok, true);
    const g = (await lireGeste(base.db, (r as { id: number }).id))!;
    assert.deepEqual([g.type, g.voie, g.etape, g.etat, g.position, g.commande, g.decisionId, g.messageGmail, g.preparePar, g.prepareLe?.toISOString(), g.lignes],
      ['renvoi', 'ordercreate', 'ordercreate', 'a_confirmer', 'confirme', '#15432', d.decisionId, 'm1', MYRIAM, MAINTENANT.toISOString(), LIGNES]);
    assert.deepEqual(await preparer(d.dossierId), { ok: false, code: 'deja_ouvert', id: g.id }, 'un seul renvoi par commande');
    // Revue de H13, fin : renvoi déjà clos (refusé, fait, sans objet) sur la commande : code distinct, jamais « déjà ouvert ».
    assert.equal((await refuserGeste(base.db, g.id, MYRIAM, 'La cliente a trouvé le produit.')).ok, true);
    assert.deepEqual(await preparer(d.dossierId), { ok: false, code: 'deja_traite', id: g.id }, 'un renvoi déjà traité pour cette commande');
  });

  it('RENVOI-ARTICLES-1228, demande 449 : n° retenu absent, la commande choisie sert si la demande la cite ; elle prime sur le n° du routeur ; citée ailleurs : refusée ; ligne nettoyée', async () => {
    await regler('geste_renvoi', 'auto');
    const formulaire = (dossierId: number, commande: string | null) => preparerRenvoiReel(base.db, { dossierId, auteur: MYRIAM, constat: 'decision_equipe', lignes: [{ sku: ' bx kit 01', quantite: 1 }], formulaire: { commande, malgreBrouillon: false } }, MAINTENANT);
    const d = await dossier('#17754', { numero: null });
    assert.deepEqual(await formulaire(d.dossierId, '#17755'), { ok: false, code: 'commande_inconnue' });
    assert.deepEqual(await formulaire(d.dossierId, null), { ok: false, code: 'sans_commande' });
    const r = await formulaire(d.dossierId, '#17754');
    assert.deepEqual([r.ok, (r as { position: string }).position], [true, 'confirme'], 'jamais automatique');
    const g = (await lireGeste(base.db, (r as { id: number }).id))!;
    assert.deepEqual([g.commande, g.etat, g.lignes], ['#17754', 'a_confirmer', [{ sku: 'BXKIT01', quantite: 1 }]]);
    const deux = await dossier('#17760');
    await base.sql`update decisions set numero_retenu = '#17761' where id = ${deux.decisionId}`;
    const r2 = await formulaire(deux.dossierId, '#17760');
    assert.equal((await lireGeste(base.db, (r2 as { id: number }).id))!.commande, '#17760', 'la commande vue et choisie, jamais une autre en silence');
  });

  it('perte : refusée tant que `renvoi_apres_perte` n\'est pas `oui` ; automatique : fiche née confirmée sans clic', async () => {
    await regler('geste_renvoi', 'auto');
    const d = await dossier();
    assert.deepEqual(await preparer(d.dossierId, { constat: 'perte_confirmee' }), { ok: false, code: 'perte_non_reglee' });
    await regler('renvoi_apres_perte', 'non');
    assert.deepEqual(await preparer(d.dossierId, { constat: 'perte_confirmee' }), { ok: false, code: 'perte_non_reglee' });
    await regler('renvoi_apres_perte', 'oui');
    const r = await preparer(d.dossierId, { constat: 'perte_confirmee' });
    assert.deepEqual([r.ok, (r as { position: string }).position], [true, 'auto']);
    const g = (await lireGeste(base.db, (r as { id: number }).id))!;
    assert.deepEqual([g.etat, g.confirmePar, g.position], ['confirme', null, 'auto']);
  });

  async function renvoiAuto(commande: string, demandeur?: string): Promise<{ id: number; passageId: number }> {
    const d = await dossier(commande, demandeur === undefined ? {} : { demandeur });
    const { id } = await creerGeste(base.db, { dossierId: d.dossierId, decisionId: d.decisionId, filId: d.filId, messageGmail: 'm', commande, type: 'renvoi', voie: 'ordercreate',
      position: 'auto', lignes: LIGNES, prepare: { par: MYRIAM, le: MAINTENANT } });
    return { id, passageId: d.passageId };
  }
  const PLAFONDS: PlafondsGeste = { parJour: 2, valeurParJourCentimes: 10_000, parDemandeur90Jours: 1 };
  const reserver = (db: Base, g: { id: number; passageId: number }, commande: string, p = PLAFONDS, valeur: number | null = 3000, clic = false, demandeur = 'b'.repeat(64)) =>
    reserverIntentionRenvoi(db.db, { id: g.id, commande, demandeurHache: demandeur, clic }, p, valeur, g.passageId, MAINTENANT);
  const intentions = async () => (await base.sql`select type from intentions_action order by id`).map((r) => r.type as string);

  it('automatique : plafond vide ou valeur inconnue : aucune intention, fiche à confirmer avec son motif ; permis : intention puis valeur posée', async () => {
    const a = await renvoiAuto('#15440');
    assert.deepEqual(await reserver(base, a, '#15440', { ...PLAFONDS, valeurParJourCentimes: null }), { issue: 'attente', motif: 'plafond_vide' });
    const ga = (await base.sql`select etat, motif_attente, confirme_par from gestes where id = ${a.id}`)[0]!;
    assert.deepEqual([ga.etat, ga.motif_attente], ['a_confirmer', 'plafond_vide']);
    const b = await renvoiAuto('#15441', 'c'.repeat(64));
    assert.deepEqual(await reserver(base, b, '#15441', PLAFONDS, null, false, 'c'.repeat(64)), { issue: 'attente', motif: 'valeur_inconnue' });
    assert.deepEqual(await intentions(), []);
    const c = await renvoiAuto('#15442', 'd'.repeat(64));
    assert.deepEqual(await reserver(base, c, '#15442', PLAFONDS, 4490, false, 'd'.repeat(64)), { issue: 'reserve' });
    assert.deepEqual(await intentions(), [`geste:${c.id}:ordercreate`]);
    assert.equal((await lireGeste(base.db, c.id))!.valeurCentimes, 4490);
    assert.deepEqual(await reserver(base, c, '#15442', PLAFONDS, 4490, false, 'd'.repeat(64)), { issue: 'pris' }, 'jamais deux intentions');
  });

  it('plafonds comptés en base : nombre du jour, valeur du jour (somme), même demandeur sur 90 jours ; un clic passe outre (la personne décide)', async () => {
    const a = await renvoiAuto('#15450', 'e'.repeat(64));
    assert.deepEqual(await reserver(base, a, '#15450', PLAFONDS, 6000, false, 'e'.repeat(64)), { issue: 'reserve' });
    const meme = await renvoiAuto('#15451', 'e'.repeat(64));
    assert.deepEqual(await reserver(base, meme, '#15451', PLAFONDS, 100, false, 'e'.repeat(64)), { issue: 'attente', motif: 'plafond_atteint' }, 'même demandeur, 90 jours');
    const valeur = await renvoiAuto('#15452', 'f'.repeat(64));
    assert.deepEqual(await reserver(base, valeur, '#15452', PLAFONDS, 4001, false, 'f'.repeat(64)), { issue: 'attente', motif: 'plafond_atteint' }, 'valeur du jour dépassée');
    const ok = await renvoiAuto('#15453', '1'.repeat(64));
    assert.deepEqual(await reserver(base, ok, '#15453', PLAFONDS, 4000, false, '1'.repeat(64)), { issue: 'reserve' });
    const nombre = await renvoiAuto('#15454', '2'.repeat(64));
    assert.deepEqual(await reserver(base, nombre, '#15454', PLAFONDS, 1, false, '2'.repeat(64)), { issue: 'attente', motif: 'plafond_atteint' }, 'nombre du jour atteint');
    // Fiche cliquée (confirmée par une personne) : l'avertissement seul, l'intention s'écrit.
    await base.sql`update gestes set etat = 'confirme', confirme_par = ${CINDY}, confirme_le = now() where id = ${nombre.id}`;
    assert.deepEqual(await reserver(base, nombre, '#15454', { parJour: null, valeurParJourCentimes: null, parDemandeur90Jours: null }, null, true, '2'.repeat(64)), { issue: 'reserve' });
    // Hier à Paris : hors du jour (le nombre et la valeur repartent), mais compté sur 90 jours.
    await base.sql`update intentions_action set cree_le = '2026-11-18T22:59:00Z'::timestamptz`;
    const lendemain = await renvoiAuto('#15455', '3'.repeat(64));
    assert.deepEqual(await reserver(base, lendemain, '#15455', PLAFONDS, 9000, false, '3'.repeat(64)), { issue: 'reserve' });
    const encore = await renvoiAuto('#15456', 'e'.repeat(64));
    assert.deepEqual(await reserver(base, encore, '#15456', PLAFONDS, 1, false, 'e'.repeat(64)), { issue: 'attente', motif: 'plafond_atteint' }, '90 jours');
  });

  it('deux passages concurrents (deux connexions), une place au plafond du jour : une seule intention', async () => {
    for (let essai = 0; essai < 5; essai++) {
      await base.sql`truncate gestes, intentions_action restart identity cascade`;
      const a = await renvoiAuto(`#1546${essai}`, '4'.repeat(64));
      const b = await renvoiAuto(`#1547${essai}`, '5'.repeat(64));
      const p = { parJour: 1, valeurParJourCentimes: 10_000, parDemandeur90Jours: 5 };
      const issues = await Promise.all([reserver(base, a, `#1546${essai}`, p, 100, false, '4'.repeat(64)), reserver(autre, b, `#1547${essai}`, p, 100, false, '5'.repeat(64))]);
      assert.deepEqual(issues.map((x) => x.issue).sort(), ['attente', 'reserve'], `essai ${essai}`);
      assert.equal((await intentions()).length, 1);
    }
  });

  it('renvoi créé à la main (preuve absente) : n° vérifié, jamais la commande d\'origine, une fois ; rejet : n° et constat effacés ; jamais un constat de clic', async () => {
    const r = await renvoiAuto('#15480');
    await base.sql`update gestes set etape = 'renvoi_shopify_main' where id = ${r.id}`;
    assert.deepEqual(await noterRenvoiMain(base.db, r.id, MYRIAM, 'quinze'), { ok: false, code: 'numero' });
    assert.deepEqual(await noterRenvoiMain(base.db, r.id, MYRIAM, '#15480'), { ok: false, code: 'meme_commande' });
    assert.deepEqual(await noterRenvoiMain(base.db, r.id, MYRIAM, ' 15999 ', MAINTENANT), { ok: true });
    const g = (await lireGeste(base.db, r.id))!;
    assert.deepEqual([g.commandeRenvoi, g.constat, g.constatPar, g.constatLe?.toISOString()], ['#15999', 'renvoi_cree_main', MYRIAM, MAINTENANT.toISOString()]);
    assert.deepEqual(await noterRenvoiMain(base.db, r.id, CINDY, '#15998'), { ok: false, code: 'deja' });
    assert.equal(await rejeterRenvoiMain(base.db, r.id, '#15998'), false, 'seulement le n° relu');
    assert.equal(await rejeterRenvoiMain(base.db, r.id, '#15999'), true);
    const h = (await lireGeste(base.db, r.id))!;
    assert.deepEqual([h.commandeRenvoi, h.constat, h.constatPar, h.etape, h.etat], [null, null, null, 'renvoi_shopify_main', 'confirme']);
    assert.deepEqual(await constaterGeste(base.db, r.id, MYRIAM, 'renvoi_cree_main'), { ok: false, code: 'constat' });
  });
});

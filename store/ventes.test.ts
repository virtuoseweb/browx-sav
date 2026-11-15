// Agrégat quotidien des ventes : migration 0033 (forme, journal), colonnes en liste blanche (aucune donnée personnelle), curseur `ventes:maj`, jours à
// refaire, écriture d'un jour entier, lecture par la page. Sans base : formes. Sur base jetable (SAV_TEST_DATABASE_URL locale, migrée par
// node store/migrer.ts) : le reste. Données synthétiques, tables vidées.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import { getTableColumns, sql } from 'drizzle-orm';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { curseurs } from './schema.ts';
import { ventesJours, ventesJoursProduits } from './schema-ventes.ts';
import {
  CLE_MAJ, avancerMaj, deverrouillerVentes, ecrireJour, joursARefaire, lireAgregat, lireMaj, marquerJours, marquerJoursManquants, verrouillerVentes,
} from './ventes.ts';
import { agregerJour, agregerPeriode, jourPlus, joursDe, periodesDe } from './ventes-calcul.ts';

const MIGRATION = readFileSync(new URL('./migrations/0033_ventes_jours.sql', import.meta.url), 'utf8');
const COLONNES_PERMISES = {
  ventes_jours: ['jour', 'commandes', 'annulees', 'total_centimes', 'devise', 'rembourse_centimes', 'a_refaire', 'calcule_le'],
  ventes_jours_produits: ['jour', 'produit_cle', 'produit_id', 'titre', 'quantite'],
};

describe('migration 0033 et schéma', () => {
  it('purement additive : deux tables neuves, une clé étrangère, un index partiel ; rien sur une table existante', () => {
    assert.doesNotMatch(MIGRATION, /\b(DROP|RENAME)\b|\b(UPDATE "|DELETE FROM|INSERT INTO)/i);
    const instructions = MIGRATION.split('--> statement-breakpoint').map((x) => x.trim().replace(/;$/, ''));
    assert.deepEqual(instructions.map((x) => /^(CREATE TABLE|ALTER TABLE|CREATE INDEX) "(\w+)"/.exec(x)?.slice(1, 3).join(' ')), [
      'CREATE TABLE ventes_jours', 'CREATE TABLE ventes_jours_produits', 'ALTER TABLE ventes_jours_produits', 'CREATE INDEX ventes_jours_a_refaire',
    ]);
    assert.match(MIGRATION, /WHERE "ventes_jours"\."a_refaire"/);
    assert.match(MIGRATION, /CHECK \("ventes_jours"\."a_refaire" or "ventes_jours"\."calcule_le" is not null\)/);
  });

  it('colonnes en liste blanche : ni numéro de commande, ni client, adresse, e-mail ou nom (schéma Drizzle et SQL de la migration)', () => {
    assert.deepEqual(Object.values(getTableColumns(ventesJours)).map((c) => c.name), COLONNES_PERMISES.ventes_jours);
    assert.deepEqual(Object.values(getTableColumns(ventesJoursProduits)).map((c) => c.name), COLONNES_PERMISES.ventes_jours_produits);
    const colonnes = [...MIGRATION.matchAll(/^\t"(\w+)" (?:date|integer|bigint|text|boolean|timestamp)/gm)].map((m) => m[1]);
    assert.deepEqual([...new Set(colonnes)].sort(), [...new Set([...COLONNES_PERMISES.ventes_jours, ...COLONNES_PERMISES.ventes_jours_produits])].sort());
  });

  it('le journal : 0033 est l\'entrée suivante, idx consécutif et `when` strictement croissant', () => {
    const { entries } = JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { idx: number; when: number; tag: string }[] };
    const e = entries.find((x) => x.tag === '0033_ventes_jours')!;
    assert.ok(e);
    assert.equal(e.idx, entries.indexOf(e));
    assert.ok(e.when > entries[entries.indexOf(e) - 1]!.when);
  });
});

describe('période et somme de jours (sans base)', () => {
  it('D est la veille du jour de Paris de maj − 10 min ; deux périodes de 30 jours qui se suivent', () => {
    // 15 novembre 2026, 16 h 07 à Paris : jour de Paris du 15, veille = 14.
    const p = periodesDe(new Date('2026-11-15T15:07:00Z'));
    assert.deepEqual(p, { jusquau: '2026-11-14', courante: ['2026-10-16', '2026-11-14'], precedente: ['2026-09-16', '2026-10-15'] });
    // 00 h 05 à Paris le 16 : maj − 10 min est encore le 15 à 23 h 55, donc D = 14.
    assert.equal(periodesDe(new Date('2026-11-15T23:05:00Z')).jusquau, '2026-11-14');
    // 23 h 30 UTC le 15 = 00 h 30 Paris le 16 : D = 15.
    assert.equal(periodesDe(new Date('2026-11-15T23:30:00Z')).jusquau, '2026-11-15');
    assert.equal(joursDe(...p.courante).length + joursDe(...p.precedente).length, 60);
  });

  it('agregerPeriode : même règle que ventes() (devises mêlées ou montant illisible : total nul ; jour vide ignoré pour la devise)', () => {
    const j = (jour: string, commandes: number, total: number | null, devise: string | null) => ({ jour, commandes, annulees: 0, totalCentimes: total, devise, rembourseCentimes: 0 });
    assert.deepEqual(agregerPeriode([j('a', 2, 1000, 'EUR'), j('b', 0, 0, null), j('c', 1, 500, 'EUR')]), { commandes: 3, annulees: 0, totalCentimes: 1500, devise: 'EUR', rembourseCentimes: 0 });
    assert.equal(agregerPeriode([j('a', 1, 1000, 'EUR'), j('b', 1, 500, 'USD')]).totalCentimes, null);
    assert.equal(agregerPeriode([j('a', 1, null, null)]).totalCentimes, null);
    assert.equal(agregerPeriode([]).totalCentimes, 0);
  });
});

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;

describe('agrégat des ventes sur Postgres', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  const MAJ = new Date('2026-11-15T15:07:00Z'); // 16 h 07 à Paris le 15 novembre : D = 14 novembre
  const { jusquau, courante, precedente } = periodesDe(MAJ);
  const soixante = joursDe(precedente[0], jusquau);
  const cmd = (jour: string, montant: string, titre = 'Gel', quantite = 1) => ({
    creeeLe: `${jour}T10:00:00Z`, annuleeLe: null, total: { montant, devise: 'EUR' }, rembourse: '0.00', lignes: [{ produitId: 7, titre, quantite }],
  });
  const remplir = async (sauf: string[] = []) => {
    for (const jour of soixante.filter((j) => !sauf.includes(j))) await ecrireJour(base.db, jour, agregerJour([cmd(jour, '10.00', 'Gel', 2)]), MAJ);
  };

  before(async () => { base = ouvrir(URL_BASE!); });
  beforeEach(async () => { await base.sql`truncate ventes_jours_produits, ventes_jours restart identity cascade`; await base.sql`delete from curseurs where cle = ${CLE_MAJ}`; });
  after(async () => { await base?.fermer(); });

  it('les tables de la migration existent avec exactement les colonnes de la liste blanche', async () => {
    const lignes = await base.sql`select table_name, column_name from information_schema.columns where table_schema = 'public' and table_name in ('ventes_jours', 'ventes_jours_produits') order by table_name, ordinal_position`;
    for (const [table, colonnes] of Object.entries(COLONNES_PERMISES)) assert.deepEqual(lignes.filter((l) => l.table_name === table).map((l) => l.column_name), colonnes);
  });

  it('curseur : absent = null ; avance, ne recule jamais ; passage_id reste nul', async () => {
    assert.equal(await lireMaj(base.db), null);
    await avancerMaj(base.db, new Date('2026-11-15T10:00:00Z'));
    await avancerMaj(base.db, new Date('2026-11-15T09:00:00Z'));
    assert.equal((await lireMaj(base.db))!.toISOString(), '2026-11-15T10:00:00.000Z');
    await avancerMaj(base.db, new Date('2026-11-15T11:30:00Z'));
    assert.equal((await lireMaj(base.db))!.toISOString(), '2026-11-15T11:30:00.000Z');
    const [l] = await base.db.select().from(curseurs);
    assert.equal(l!.passageId, null);
    assert.equal(l!.cle, 'ventes:maj');
  });

  it('un jour marqué sans calcul n\'a aucun chiffre ; la base refuse un jour non calculé qui ne serait pas à refaire', async () => {
    await marquerJours(base.db, ['2026-11-01']);
    const [l] = await base.db.select().from(ventesJours);
    assert.deepEqual([l!.commandes, l!.totalCentimes, l!.calculeLe, l!.aRefaire], [null, null, null, true]);
    const refuse = (p: PromiseLike<unknown>, contrainte: string) => assert.rejects(Promise.resolve(p), (e: Error) => String((e.cause as Error | undefined)?.message ?? e.message).includes(contrainte));
    await refuse(base.db.insert(ventesJours).values({ jour: '2026-11-02', aRefaire: false }), 'ventes_jours_calcule');
    await refuse(base.db.insert(ventesJoursProduits).values({ jour: '2026-11-01', produitCle: 'p:1', titre: '', quantite: 1 }), 'ventes_jours_produits_titre');
    await refuse(base.db.insert(ventesJoursProduits).values({ jour: '2026-11-01', produitCle: 'p:1', titre: 'x', quantite: -1 }), 'ventes_jours_produits_quantite');
  });

  it('marquer les jours manquants : crée les lignes des jours suivis (de aujourd’hui − 60 à aujourd’hui) sans toucher aux jours déjà calculés', async () => {
    await ecrireJour(base.db, '2026-11-14', agregerJour([cmd('2026-11-14', '10.00')]), MAJ);
    const n = await marquerJoursManquants(base.db, MAJ);
    assert.equal(n, 60); // aujourd'hui − 60 à aujourd'hui compris (61 jours), moins le 14 déjà là
    const jours = await base.db.select().from(ventesJours);
    assert.equal(jours.find((j) => j.jour === '2026-11-14')!.aRefaire, false);
    assert.equal(jours.filter((j) => j.aRefaire).length, 60);
    assert.equal((await joursARefaire(base.db))[0], '2026-11-15'); // les plus récents d'abord
  });

  it('écrire un jour remplace le jour entier (produits retirés disparus), lève a_refaire, et rejoué donne le même état', async () => {
    const jour = '2026-11-10';
    await marquerJours(base.db, [jour]);
    await ecrireJour(base.db, jour, agregerJour([cmd(jour, '10.00', 'Gel', 2), { ...cmd(jour, '5.00', 'Rouge', 1), lignes: [{ produitId: 8, titre: 'Rouge', quantite: 1 }] }]), MAJ);
    const etat = async () => ({ j: await base.db.select().from(ventesJours), p: await base.db.select().from(ventesJoursProduits) });
    const avant = await etat();
    assert.equal(avant.j[0]!.aRefaire, false);
    assert.equal(avant.p.length, 2);
    await ecrireJour(base.db, jour, agregerJour([cmd(jour, '10.00', 'Gel', 2), { ...cmd(jour, '5.00', 'Rouge', 1), lignes: [{ produitId: 8, titre: 'Rouge', quantite: 1 }] }]), MAJ);
    assert.deepEqual(await etat(), avant);
    // une commande supprimée disparaît au recalcul
    await ecrireJour(base.db, jour, agregerJour([cmd(jour, '10.00', 'Gel', 2)]), MAJ);
    const apres = await etat();
    assert.deepEqual(apres.p.map((p) => p.produitCle), ['p:7']);
    assert.equal(apres.j[0]!.commandes, 1);
  });

  it('une écriture qui échoue en cours ne laisse ni demi-jour ni a_refaire levé (transaction unique)', async () => {
    const jour = '2026-11-10';
    await marquerJours(base.db, [jour]);
    const faux = { ...agregerJour([cmd(jour, '10.00')]), produits: [{ cle: 'p:1', produitId: 1, titre: '', quantite: 1 }] }; // titre vide : refusé par la base
    await assert.rejects(ecrireJour(base.db, jour, faux, MAJ));
    const [l] = await base.db.select().from(ventesJours);
    assert.equal(l!.aRefaire, true);
    assert.equal(l!.calculeLe, null);
    assert.equal((await base.db.select().from(ventesJoursProduits)).length, 0);
  });

  it('lireAgregat : rien en base = vide ; 60 jours calculés = agrégat avec la somme et le classement', async () => {
    const vide = await lireAgregat(base.db);
    assert.deepEqual([vide.ok, !vide.ok && vide.raison], [false, 'vide']);
    await avancerMaj(base.db, MAJ);
    await remplir();
    const l = await lireAgregat(base.db);
    assert.ok(l.ok);
    if (!l.ok) return;
    assert.equal(l.agregat.jusquau, '2026-11-14');
    assert.deepEqual(l.agregat.courante, { commandes: 30, annulees: 0, totalCentimes: 30 * 1000, devise: 'EUR', rembourseCentimes: 0 });
    assert.deepEqual(l.agregat.produits.courante, [{ cle: 'p:7', titre: 'Gel', quantite: 60 }]);
    assert.deepEqual(l.agregat.produits.precedente, [{ cle: 'p:7', titre: 'Gel', quantite: 60 }]);
    assert.equal(l.agregat.majLe.toISOString(), MAJ.toISOString());
  });

  it('un jour calculé puis marqué à refaire garde ses chiffres : l\'agrégat est servi, avec la date de son dernier calcul ; un jour JAMAIS calculé : repli (raison a_refaire)', async () => {
    await avancerMaj(base.db, MAJ);
    await remplir();
    await marquerJours(base.db, [courante[0]]);
    const l = await lireAgregat(base.db);
    assert.ok(l.ok, 'un jour déjà calculé ne renvoie pas la page à la lecture directe');
    if (!l.ok) return;
    assert.equal(l.agregat.joursARefaire, 1);
    assert.equal(l.agregat.aRefaireDepuis!.toISOString(), MAJ.toISOString(), 'fraîcheur réelle : le calcul du jour marqué, pas ventes:maj');
    assert.deepEqual(l.agregat.courante, { commandes: 30, annulees: 0, totalCentimes: 30 * 1000, devise: 'EUR', rembourseCentimes: 0 });
    await base.sql`delete from ventes_jours where jour = ${courante[0]}`;
    await marquerJours(base.db, [courante[0]]); // jamais calculé : ligne créée sans chiffres
    const m = await lireAgregat(base.db);
    assert.deepEqual([m.ok, !m.ok && m.raison, !m.ok && m.joursARefaire], [false, 'a_refaire', 1]);
    await ecrireJour(base.db, courante[0], agregerJour([cmd(courante[0], '10.00', 'Gel', 2)]), MAJ);
    const n = await lireAgregat(base.db);
    assert.ok(n.ok && n.agregat.aRefaireDepuis === null);
    await marquerJours(base.db, [jourPlus(jusquau, 1)]); // aujourd'hui : partiel, la page ne le lit pas
    assert.ok((await lireAgregat(base.db)).ok);
  });

  it('un jour ABSENT n\'est pas tenu pour couvert : repli (jours_manquants), jamais un zéro inventé', async () => {
    await avancerMaj(base.db, MAJ);
    await remplir([courante[0]]);
    const l = await lireAgregat(base.db);
    assert.deepEqual([l.ok, !l.ok && l.raison, !l.ok && l.joursManquants], [false, 'jours_manquants', 1]);
  });

  it('produit renommé : un seul produit, titre du jour le plus récent ; une devise mêlée met le total à nul', async () => {
    await avancerMaj(base.db, MAJ);
    await remplir([jusquau, courante[0]]);
    await ecrireJour(base.db, courante[0], agregerJour([cmd(courante[0], '10.00', 'Gel sourcils', 1)]), MAJ);
    await ecrireJour(base.db, jusquau, agregerJour([{ ...cmd(jusquau, '10.00', 'Gel sourcils V2', 1), total: { montant: '10.00', devise: 'USD' } }]), MAJ);
    const l = await lireAgregat(base.db);
    assert.ok(l.ok);
    if (!l.ok) return;
    const gel = l.agregat.produits.courante.filter((p) => p.cle === 'p:7');
    assert.equal(gel.length, 1);
    assert.equal(gel[0]!.titre, 'Gel sourcils V2');
    assert.equal(l.agregat.courante.totalCentimes, null);
  });

  it('verrou propre au job : un second ne le prend pas tant que le premier le tient, et il est distinct de celui du passage', async () => {
    const autre = ouvrir(URL_BASE!);
    try {
      assert.equal(await verrouillerVentes(base.sql), true);
      assert.equal(await verrouillerVentes(autre.sql), false);
      const [passage] = await autre.sql`select pg_try_advisory_lock(hashtext('browx-sav:passage')) as ok`;
      assert.equal(passage!.ok, true); // le verrou du passage n'est pas pris par celui des ventes
      await autre.sql`select pg_advisory_unlock(hashtext('browx-sav:passage'))`;
      assert.equal(await deverrouillerVentes(base.sql), true);
      assert.equal(await verrouillerVentes(autre.sql), true);
    } finally {
      await autre.fermer();
    }
  });
});

void sql;

// Agrégat quotidien des ventes : migration 0033 (forme, journal), colonnes en liste blanche (aucune donnée personnelle), curseur `ventes:maj`, jours à
// refaire, écriture d'un jour entier, lecture par la page. Sans base : formes. Sur base jetable (SAV_TEST_DATABASE_URL locale, migrée par
// node store/migrer.ts) : le reste. Données synthétiques, tables vidées.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import { getTableColumns, sql } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/pg-core';
import type { PgTable } from 'drizzle-orm/pg-core';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { curseurs } from './schema.ts';
import { catalogueProduits, catalogueVariantes, ventesCommandes, ventesCommandesLignes, ventesJours, ventesJoursProduits } from './schema-ventes.ts';
import {
  CLE_ACTUALISE, CLE_CATALOGUE, hacheurDeLEnvironnement, lireCommandes, lireCouverture, lireCoutsVariantes, lireJoursSansDetail, lireProduitsDesCommandes,
  CLE_MAJ, avancerMaj, deverrouillerVentes, ecrireJour, joursARefaire, lireAgregat, lireMaj, marquerJours, marquerJoursManquants, verrouillerVentes,
} from './ventes.ts';
import { agregerJour, agregerPeriode, cleClient, cleCommande, jourPlus, joursDe, periodesDe } from './ventes-calcul.ts';
import type { CommandeAgregable, LigneAgregable } from './ventes-calcul.ts';
import { hmac } from '../core/hachage.ts';

const MIGRATION = readFileSync(new URL('./migrations/0033_ventes_jours.sql', import.meta.url), 'utf8');
const MIGRATION_0035 = readFileSync(new URL('./migrations/0035_ventes_detail.sql', import.meta.url), 'utf8');
const COLONNES_0033 = {
  ventes_jours: ['jour', 'commandes', 'annulees', 'total_centimes', 'devise', 'rembourse_centimes', 'a_refaire', 'calcule_le'],
  ventes_jours_produits: ['jour', 'produit_cle', 'produit_id', 'titre', 'quantite'],
};
// Liste blanche après 0035 : deux clés hachées seulement (commande_cle, client_cle), jamais numéro, nom, adresse, e-mail ni téléphone.
const COLONNES_PERMISES = {
  ventes_jours: [...COLONNES_0033.ventes_jours, 'remises_centimes', 'port_centimes', 'taxe_centimes', 'ca_produits_centimes', 'cout_centimes', 'ca_sans_cout_centimes', 'detail_le'],
  ventes_jours_produits: [...COLONNES_0033.ventes_jours_produits, 'ca_centimes', 'cout_centimes'],
  ventes_commandes: ['id', 'jour', 'cree_le', 'commande_cle', 'client_cle', 'total_centimes', 'remises_centimes', 'port_centimes', 'taxe_centimes', 'rembourse_centimes', 'devise', 'taxes_incluses', 'pays', 'taxes'],
  ventes_commandes_lignes: ['commande_ref', 'ligne', 'produit_cle', 'variante_id', 'quantite', 'ca_centimes', 'cout_centimes'],
  catalogue_produits: ['produit_id', 'titre', 'statut', 'cree_le', 'lu_le'],
  catalogue_variantes: ['variante_id', 'produit_id', 'cout_centimes', 'cout_devise', 'stock', 'stock_suivi', 'lu_le'],
};
const TABLES_VENTES: Record<string, PgTable> = {
  ventes_jours: ventesJours, ventes_jours_produits: ventesJoursProduits, ventes_commandes: ventesCommandes,
  ventes_commandes_lignes: ventesCommandesLignes, catalogue_produits: catalogueProduits, catalogue_variantes: catalogueVariantes,
};

// Description comparable d'une table telle que drizzle la décrit (getTableConfig) : colonnes (type, nullabilité, identité, clé primaire), contraintes CHECK,
// clés étrangères (colonnes, table visée, suppression), index (colonnes, partiel ou non), clé primaire composée.
function decrireSchema(t: PgTable) {
  const c = getTableConfig(t);
  return {
    colonnes: c.columns.map((x) => `${x.name}:${x.getSQLType()}:${x.notNull ? 'non nul' : 'nul'}:${x.generatedIdentity ? 'identite' : '-'}:${x.primary ? 'pk' : '-'}`).sort(),
    checks: c.checks.map((x) => x.name).sort(),
    etrangeres: c.foreignKeys.map((f) => {
      const r = f.reference();
      return `${f.getName()}:${r.columns.map((x) => x.name).join(',')}>${getTableConfig(r.foreignTable).name}(${r.foreignColumns.map((x) => x.name).join(',')}):${f.onDelete ?? 'no action'}`;
    }).sort(),
    index: c.indexes.map((i) => `${i.config.name}:${i.config.columns.map((x) => (x as { name: string }).name).join(',')}:${i.config.where ? 'partiel' : 'plein'}`).sort(),
    cles: c.primaryKeys.map((k) => `${k.getName()}:${k.columns.map((x) => x.name).join(',')}`).sort(),
  };
}

type RequeteVentes = Parameters<typeof verrouillerVentes>[0];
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
    for (const [nom, t] of Object.entries(TABLES_VENTES)) assert.deepEqual(Object.values(getTableColumns(t)).map((c) => c.name), COLONNES_PERMISES[nom as keyof typeof COLONNES_PERMISES], nom);
    const colonnes = [...MIGRATION.matchAll(/^\t"(\w+)" (?:date|integer|bigint|text|boolean|timestamp)/gm)].map((m) => m[1]);
    assert.deepEqual([...new Set(colonnes)].sort(), [...new Set([...COLONNES_0033.ventes_jours, ...COLONNES_0033.ventes_jours_produits])].sort());
  });

  it('le journal : 0033 est l\'entrée suivante, idx consécutif et `when` strictement croissant', () => {
    const { entries } = JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { idx: number; when: number; tag: string }[] };
    const e = entries.find((x) => x.tag === '0033_ventes_jours')!;
    assert.ok(e);
    assert.equal(e.idx, entries.indexOf(e));
    assert.ok(e.when > entries[entries.indexOf(e) - 1]!.when);
  });
});

describe('migration 0035 (§D.2) : forme et journal', () => {
  it('additive : colonnes nullables ajoutées, quatre tables neuves, rien de supprimé ni de réécrit', () => {
    assert.doesNotMatch(MIGRATION_0035, /\b(DROP|RENAME)\b|\b(UPDATE "|DELETE FROM|INSERT INTO)/i);
    assert.doesNotMatch(MIGRATION_0035, /ADD COLUMN "\w+" [a-z ]+ NOT NULL/i, 'colonne ajoutée non nulle : un jour calculé avant 0035 la ferait refuser');
    const tables = [...MIGRATION_0035.matchAll(/^CREATE TABLE "(\w+)"/gm)].map((m) => m[1]);
    assert.deepEqual(tables, ['ventes_commandes', 'ventes_commandes_lignes', 'catalogue_produits', 'catalogue_variantes']);
    assert.match(MIGRATION_0035, /CHECK \("commande_cle" is null or "commande_cle" ~ '\^\[0-9a-f\]\{64\}\$'\)/);
    assert.match(MIGRATION_0035, /CHECK \("client_cle" is null or "client_cle" ~ '\^\[0-9a-f\]\{64\}\$'\)/);
  });

  it('journal : entrée idx 35, version 7, when 1795500000000, après 0034 de main (1795400000000), suivie de 0036', () => {
    const { entries } = JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { idx: number; version: string; when: number; tag: string; breakpoints: boolean }[] };
    const e = entries.find((x) => x.tag === '0035_ventes_detail')!;
    assert.deepEqual(e, { idx: 35, version: '7', when: 1795500000000, tag: '0035_ventes_detail', breakpoints: true });
    const i = entries.indexOf(e);
    // 0036 (lot 1, 2026-11-16, contrainte avis_attendu) la suit : 0035 n'est plus la dernière entrée, mais reste après 0034.
    assert.equal(entries[i + 1]?.tag, '0036_avis_attendu_modeles_lot1', 'suivie de 0036');
    assert.ok(e.when > entries[i - 1]!.when && e.when > 1795400000000);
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
  // Champs que les assertions ne regardent pas : valeurs neutres (aucun coût, aucun CA de ligne).
  const ligne = (l: Pick<LigneAgregable, 'produitId' | 'titre' | 'quantite'>): LigneAgregable => ({ varianteId: null, quantiteInitiale: l.quantite, total: null, ...l });
  const cmd = (jour: string, montant: string, titre = 'Gel', quantite = 1): CommandeAgregable => ({
    creeeLe: `${jour}T10:00:00Z`, annuleeLe: null, total: { montant, devise: 'EUR' }, rembourse: '0.00',
    remises: null, port: null, taxe: null, taxesIncluses: null, nom: null, clientId: null, lignes: [ligne({ produitId: 7, titre, quantite })],
  });
  const remplir = async (sauf: string[] = []) => {
    for (const jour of soixante.filter((j) => !sauf.includes(j))) await ecrireJour(base.db, jour, agregerJour([cmd(jour, '10.00', 'Gel', 2)]), MAJ);
  };

  before(async () => { base = ouvrir(URL_BASE!); });
  beforeEach(async () => {
    await base.sql`truncate ventes_jours_produits, ventes_jours, ventes_commandes, ventes_commandes_lignes, catalogue_variantes, catalogue_produits restart identity cascade`;
    await base.sql`delete from curseurs where cle in ${base.sql([CLE_MAJ, CLE_CATALOGUE, CLE_ACTUALISE])}`;
  });
  after(async () => { await base?.fermer(); });

  it('les tables de la migration existent avec exactement les colonnes de la liste blanche', async () => {
    const lignes = await base.sql`select table_name, column_name from information_schema.columns where table_schema = 'public' and table_name in ${base.sql(Object.keys(COLONNES_PERMISES))} order by table_name, ordinal_position`;
    for (const [table, colonnes] of Object.entries(COLONNES_PERMISES)) assert.deepEqual(lignes.filter((l) => l.table_name === table).map((l) => l.column_name), colonnes);
  });

  it('schéma drizzle égal à la base migrée (§D.3) pour les six tables : colonnes, types, nullabilité, identité, CHECK, clés, index', async () => {
    for (const [nom, t] of Object.entries(TABLES_VENTES)) {
      const cols = await base.sql`select c.column_name, c.data_type, c.is_nullable, c.is_identity,
        exists (select 1 from information_schema.table_constraints tc join information_schema.key_column_usage k on k.constraint_name = tc.constraint_name
          where tc.table_name = c.table_name and tc.constraint_type = 'PRIMARY KEY' and k.column_name = c.column_name
          and (select count(*) from information_schema.key_column_usage k2 where k2.constraint_name = tc.constraint_name) = 1) as pk
        from information_schema.columns c where c.table_schema = 'public' and c.table_name = ${nom}`;
      const checks = await base.sql`select conname from pg_constraint where conrelid = ${nom}::regclass and contype = 'c'`;
      const fks = await base.sql`select conname, pg_get_constraintdef(oid) as def from pg_constraint where conrelid = ${nom}::regclass and contype = 'f'`;
      const pks = await base.sql`select conname, (select string_agg(a.attname, ',' order by k.n) from unnest(conkey) with ordinality k(att, n) join pg_attribute a on a.attrelid = conrelid and a.attnum = k.att) as cols
        from pg_constraint where conrelid = ${nom}::regclass and contype = 'p' and array_length(conkey, 1) > 1`;
      const idx = await base.sql`select indexname, indexdef from pg_indexes where schemaname = 'public' and tablename = ${nom} and indexname not like '%pkey' and indexname not like '%\_pk'`;
      const suppression = (def: string) => /ON DELETE CASCADE/.test(def) ? 'cascade' : 'no action';
      const enBase = {
        colonnes: cols.map((c) => `${c.column_name}:${c.data_type}:${c.is_nullable === 'NO' ? 'non nul' : 'nul'}:${c.is_identity === 'YES' ? 'identite' : '-'}:${c.pk ? 'pk' : '-'}`).sort(),
        checks: checks.map((c) => c.conname as string).sort(),
        etrangeres: fks.map((f) => {
          const m = /^FOREIGN KEY \(([^)]+)\) REFERENCES (\w+)\(([^)]+)\)/.exec(f.def as string)!;
          return `${f.conname}:${m[1]!.replace(/[" ]/g, '')}>${m[2]}(${m[3]!.replace(/[" ]/g, '')}):${suppression(f.def as string)}`;
        }).sort(),
        index: idx.map((i) => {
          const m = /USING btree \(([^)]+)\)( WHERE .*)?$/.exec(i.indexdef as string)!;
          return `${i.indexname}:${m[1]!.replace(/[" ]/g, '')}:${m[2] ? 'partiel' : 'plein'}`;
        }).sort(),
        cles: pks.map((k) => `${k.conname}:${k.cols}`).sort(),
      };
      assert.deepEqual(enBase, decrireSchema(t), nom);
    }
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
    await ecrireJour(base.db, jour, agregerJour([cmd(jour, '10.00', 'Gel', 2), { ...cmd(jour, '5.00', 'Rouge', 1), lignes: [ligne({ produitId: 8, titre: 'Rouge', quantite: 1 })] }]), MAJ);
    const etat = async () => ({ j: await base.db.select().from(ventesJours), p: await base.db.select().from(ventesJoursProduits) });
    const avant = await etat();
    assert.equal(avant.j[0]!.aRefaire, false);
    assert.equal(avant.p.length, 2);
    await ecrireJour(base.db, jour, agregerJour([cmd(jour, '10.00', 'Gel', 2), { ...cmd(jour, '5.00', 'Rouge', 1), lignes: [ligne({ produitId: 8, titre: 'Rouge', quantite: 1 })] }]), MAJ);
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
    const faux = { ...agregerJour([cmd(jour, '10.00')]), produits: [{ cle: 'p:1', produitId: 1, titre: '', quantite: 1, caCentimes: null, coutCentimes: null }] }; // titre vide : refusé par la base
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

  // ---------- §D.6 : écriture du niveau commande et ligne ----------
  const CLE_ESSAI = 'cle-de-test-synthetique-0123456789abcdef-pas-un-secret';
  const det = (jour: string, n: number, o: Partial<CommandeAgregable> = {}): CommandeAgregable => ({
    creeeLe: `${jour}T${String(8 + n).padStart(2, '0')}:00:00Z`, annuleeLe: null, total: { montant: '120.00', devise: 'EUR' }, rembourse: '0.00',
    remises: '0.00', port: '4.90', taxe: '20.00', taxesIncluses: true, nom: `#${15400 + n}`, clientId: `gid://shopify/Customer/${9000001 + (n % 3)}`,
    lignes: [
      { produitId: 1, varianteId: 11, titre: 'Gel test A', quantite: 2, quantiteInitiale: 2, total: '60.00' },
      { produitId: 2 + (n % 2), varianteId: 21 + (n % 2), titre: 'Gel test B', quantite: 1 + (n % 2), quantiteInitiale: 2, total: '55.10' },
    ],
    ...o,
  });
  const avecCle = async <T>(f: () => Promise<T>): Promise<T> => {
    const avant = process.env.SAV_CLE_HACHAGE;
    process.env.SAV_CLE_HACHAGE = CLE_ESSAI;
    try { return await f(); } finally { if (avant === undefined) delete process.env.SAV_CLE_HACHAGE; else process.env.SAV_CLE_HACHAGE = avant; }
  };

  it('ecrireJour (§D.6) : niveau commande et ligne écrit avec le jour, detail_le et calcule_le posés (MD9), sommes des lignes = ventes_jours_produits, par produit et par commande', async () => {
    await avecCle(async () => {
      const jour = '2026-10-05';
      const couts = { devise: 'EUR', parVariante: new Map([[11, 700], [21, 900]]) };
      const c = agregerJour(Array.from({ length: 7 }, (_, n) => det(jour, n)), hacheurDeLEnvironnement(), couts);
      await ecrireJour(base.db, jour, c, MAJ, { detail: true });
      const [j] = await base.sql`select * from ventes_jours where jour = ${jour}`;
      assert.equal(new Date(j!.calcule_le).toISOString(), MAJ.toISOString());
      assert.equal(new Date(j!.detail_le).toISOString(), MAJ.toISOString());
      assert.deepEqual([j!.remises_centimes, j!.port_centimes, j!.taxe_centimes].map(Number), [0, 7 * 490, 7 * 2000]);
      assert.equal(Number(j!.ca_produits_centimes), c.caProduitsCentimes);
      assert.equal(Number(j!.cout_centimes), c.coutCentimes);
      assert.equal(Number(j!.ca_sans_cout_centimes), c.caSansCoutCentimes);
      assert.ok(c.caSansCoutCentimes! > 0, 'la variante 22 n\'a pas de coût');
      const parProduit = await base.sql`select l.produit_cle, sum(l.quantite)::int as q, sum(l.ca_centimes)::bigint as ca, count(l.cout_centimes) = count(*) as cout_connu, sum(l.cout_centimes)::bigint as cout
        from ventes_commandes_lignes l join ventes_commandes c on c.id = l.commande_ref where c.jour = ${jour} group by 1 order by 1`;
      const produits = await base.sql`select produit_cle, quantite, ca_centimes, cout_centimes from ventes_jours_produits where jour = ${jour} order by 1`;
      assert.equal(parProduit.length, produits.length);
      for (const [i, p] of produits.entries()) {
        assert.equal(parProduit[i]!.produit_cle, p.produit_cle);
        assert.equal(parProduit[i]!.q, p.quantite);
        assert.equal(Number(parProduit[i]!.ca), Number(p.ca_centimes));
        assert.equal(parProduit[i]!.cout_connu ? Number(parProduit[i]!.cout) : null, p.cout_centimes === null ? null : Number(p.cout_centimes));
      }
      // par commande : chaque commande porte SES lignes (un mauvais appariement des identifiants rendus par paquets se verrait ici)
      const parCommande = await base.sql`select c.commande_cle, c.client_cle, c.total_centimes, sum(l.quantite)::int as q from ventes_commandes c join ventes_commandes_lignes l on l.commande_ref = c.id where c.jour = ${jour} group by c.id order by c.cree_le`;
      assert.deepEqual(parCommande.map((x) => [x.commande_cle, x.q]), c.commandesDetail.map((x) => [x.commandeCle, x.lignes.reduce((s, l) => s + l.quantite, 0)]));
      assert.equal(parCommande[0]!.commande_cle, cleCommande(hmac, '#15400'));
      assert.equal(parCommande[0]!.client_cle, cleClient(hmac, 'gid://shopify/Customer/9000001'));
    });
  });

  it('ecrireJour par paquets de 500 : 1 203 commandes d\'un jour, chacune avec ses lignes (identifiants rendus appariés dans l\'ordre)', async () => {
    await avecCle(async () => {
      const jour = '2026-10-06';
      const cmds = Array.from({ length: 1203 }, (_, n) => det(jour, 0, { creeeLe: new Date(Date.parse(`${jour}T06:00:00Z`) + n * 1000).toISOString(), nom: `#${200000 + n}`,
        lignes: Array.from({ length: 1 + (n % 3) }, (_, k) => ({ produitId: 1, varianteId: 11, titre: 'Gel test A', quantite: 1, quantiteInitiale: 1, total: '1.00' })) }));
      const c = agregerJour(cmds, hacheurDeLEnvironnement(), null);
      await ecrireJour(base.db, jour, c, MAJ, { detail: true });
      const r = await base.sql`select c.commande_cle, count(l.*)::int as n from ventes_commandes c join ventes_commandes_lignes l on l.commande_ref = c.id where c.jour = ${jour} group by c.id`;
      assert.equal(r.length, 1203);
      const attendu = new Map(c.commandesDetail.map((x) => [x.commandeCle, x.lignes.length]));
      for (const x of r) assert.equal(x.n, attendu.get(x.commande_cle), x.commande_cle);
    });
  });

  it('ecrireJour remplace le niveau commande (MD3) : rejoué, même état ; une commande retirée disparaît avec ses lignes', async () => {
    await avecCle(async () => {
      const jour = '2026-10-07';
      const h = hacheurDeLEnvironnement();
      await ecrireJour(base.db, jour, agregerJour([det(jour, 1), det(jour, 2)], h, null), MAJ, { detail: true });
      const etat = async () => ({ c: (await base.sql`select commande_cle, total_centimes from ventes_commandes order by commande_cle`).map((x) => ({ ...x })), l: Number((await base.sql`select count(*) as n from ventes_commandes_lignes`)[0]!.n) });
      const avant = await etat();
      await ecrireJour(base.db, jour, agregerJour([det(jour, 1), det(jour, 2)], h, null), MAJ, { detail: true });
      assert.deepEqual(await etat(), avant);
      await ecrireJour(base.db, jour, agregerJour([det(jour, 1)], h, null), MAJ, { detail: true });
      const apres = await etat();
      assert.equal(apres.c.length, 1);
      assert.equal(apres.l, 2);
    });
  });

  it('une écriture du niveau commande qui échoue n\'écrit rien du jour (transaction unique avec ventes_jours et ventes_jours_produits)', async () => {
    const jour = '2026-10-08';
    await marquerJours(base.db, [jour]);
    const c = agregerJour([det(jour, 1)]);
    c.commandesDetail[0]!.clientCle = 'gid://shopify/Customer/9000001'; // refusé par le CHECK : jamais un gid en base
    await assert.rejects(ecrireJour(base.db, jour, c, MAJ, { detail: true }));
    const [l] = await base.db.select().from(ventesJours);
    assert.deepEqual([l!.aRefaire, l!.calculeLe, l!.detailLe], [true, null, null]);
    assert.equal(Number((await base.sql`select count(*) as n from ventes_commandes`)[0]!.n), 0);
    assert.equal((await base.db.select().from(ventesJoursProduits)).length, 0);
  });

  describe('interrupteur du détail par commande (VENTES_DETAIL coupé : ecrireJour ne reçoit pas detail: true)', () => {
    const JOUR = '2026-10-09';
    const nbCommandes = async () => Number((await base.sql`select count(*) as n from ventes_commandes`)[0]!.n);
    const nbLignes = async () => Number((await base.sql`select count(*) as n from ventes_commandes_lignes`)[0]!.n);
    const jourEtProduits = async (jour: string) => ({
      j: (await base.sql`select jour::text, commandes, annulees, total_centimes, devise, rembourse_centimes, remises_centimes, port_centimes, taxe_centimes, ca_produits_centimes, cout_centimes, ca_sans_cout_centimes, a_refaire, calcule_le from ventes_jours where jour = ${jour}`).map((x) => ({ ...x })),
      p: (await base.sql`select produit_cle, produit_id, titre, quantite, ca_centimes, cout_centimes from ventes_jours_produits where jour = ${jour} order by produit_cle`).map((x) => ({ ...x })),
    });
    const calcule = (jour: string) => {
      const couts = { devise: 'EUR', parVariante: new Map([[11, 700], [21, 900]]) };
      return agregerJour(Array.from({ length: 5 }, (_, n) => det(jour, n)), hacheurDeLEnvironnement(), couts);
    };

    it('sans option : aucune ligne de commande ni de ligne, detail_le nul, jour calculé et agrégat écrits (GM13 : absent = coupé)', async () => {
      await avecCle(async () => {
        await ecrireJour(base.db, JOUR, calcule(JOUR), MAJ); // le calcul porte du détail (clés hachées) : l'écriture ne le prend pas
        assert.equal(await nbCommandes(), 0);
        assert.equal(await nbLignes(), 0);
        const [j] = await base.sql`select commandes, calcule_le, detail_le, a_refaire from ventes_jours where jour = ${JOUR}`;
        assert.deepEqual([j!.commandes, j!.detail_le, j!.a_refaire], [5, null, false]);
        assert.equal(new Date(j!.calcule_le).toISOString(), MAJ.toISOString());
        assert.ok(Number((await base.sql`select count(*) as n from ventes_jours_produits where jour = ${JOUR}`)[0]!.n) > 0, 'produits écrits');
      });
    });

    it('detail: false : mêmes chiffres du jour et des produits qu\'avec le détail (seul detail_le et le niveau commande changent), rejouable (GM4, GM5)', async () => {
      await avecCle(async () => {
        const c = calcule(JOUR);
        await ecrireJour(base.db, JOUR, c, MAJ, { detail: true });
        const avec = await jourEtProduits(JOUR);
        assert.equal(await nbCommandes(), 5);
        await ecrireJour(base.db, JOUR, c, MAJ, { detail: false });
        assert.deepEqual(await jourEtProduits(JOUR), avec, 'agrégat du jour et des produits inchangé');
        assert.equal(await nbCommandes(), 0, 'le niveau commande du jour est purgé (pas de reste d\'un détail écrit avant la coupure)');
        assert.equal(await nbLignes(), 0, 'les lignes partent avec les commandes');
        assert.equal((await base.sql`select detail_le from ventes_jours where jour = ${JOUR}`)[0]!.detail_le, null);
        await ecrireJour(base.db, JOUR, c, MAJ, { detail: false });
        assert.deepEqual(await jourEtProduits(JOUR), avec, 'rejoué : même état');
      });
    });

    it('détail coupé : les lectures du niveau commande ne rendent rien et la Couverture dit que le détail est absent (jamais un faux « aucune commande »)', async () => {
      await avecCle(async () => {
        await ecrireJour(base.db, JOUR, calcule(JOUR), MAJ, { detail: true });
        const avant = await lireCouverture(base.db, MAJ);
        assert.equal(avant.detailAbsent, false);
        assert.equal(avant.premierJourDetail, JOUR);
        await ecrireJour(base.db, JOUR, calcule(JOUR), MAJ, { detail: false });
        const c = await lireCouverture(base.db, MAJ);
        assert.deepEqual([c.detailAbsent, c.premierJourDetail, c.joursSansDetail, c.joursCalcules], [true, null, 1, 1]);
        assert.deepEqual(await lireCommandes(base.db, JOUR, JOUR), []);
        assert.equal((await lireProduitsDesCommandes(base.db, ['#15400'])).size, 0);
      });
    });

    it('état mixte (un jour recalculé coupé au milieu de l\'historique) : detailAbsent reste faux mais la Couverture nomme le trou et lireJoursSansDetail le dit par plage (W-M4)', async () => {
      await avecCle(async () => {
        const J1 = '2026-10-08';
        const J2 = '2026-10-09';
        const J3 = '2026-10-10';
        for (const j of [J1, J2, J3]) await ecrireJour(base.db, j, calcule(j), MAJ, { detail: true });
        await ecrireJour(base.db, J2, calcule(J2), MAJ, { detail: false }); // recalculé pendant la coupure : perd son niveau commande
        const c = await lireCouverture(base.db, MAJ);
        assert.equal(c.detailAbsent, false, 'un autre jour porte encore son détail');
        assert.deepEqual([c.premierJourDetail, c.dernierJourDetail, c.joursSansDetail], [J1, J3, 1]);
        assert.deepEqual([c.trousDetail, c.premierTrouDetail], [1, J2], 'le trou est visible : la page ne doit pas lire 0 commande ce jour-là');
        assert.deepEqual(await lireJoursSansDetail(base.db, J1, J3), [J2]);
        assert.deepEqual(await lireJoursSansDetail(base.db, J2, J2), [J2]);
        assert.deepEqual(await lireJoursSansDetail(base.db, J3, J3), []);
        assert.deepEqual(await lireJoursSansDetail(base.db, J1, J1), []);
        await assert.rejects(lireJoursSansDetail(base.db, J3, J1), /plage illisible/);
      });
    });

    it('détail jamais ouvert ou ouvert partout : aucun trou (les jours d\'avant l\'ouverture ne sont pas des trous, ils sont dits par premierJourDetail)', async () => {
      await avecCle(async () => {
        await ecrireJour(base.db, '2026-10-08', calcule('2026-10-08'), MAJ, { detail: false });
        await ecrireJour(base.db, '2026-10-09', calcule('2026-10-09'), MAJ, { detail: true });
        const c = await lireCouverture(base.db, MAJ);
        assert.deepEqual([c.premierJourDetail, c.dernierJourDetail, c.trousDetail, c.premierTrouDetail], ['2026-10-09', '2026-10-09', 0, null]);
        assert.deepEqual(await lireJoursSansDetail(base.db, '2026-10-08', '2026-10-09'), ['2026-10-08'], 'la plage dit tout jour calculé sans détail, avant comme après');
      });
    });

    it('lireProduitsDesCommandes ne rend jamais une ligne d\'un jour sans detail_le, même si des lignes y traînent (GM7 : filet de lecture)', async () => {
      await avecCle(async () => {
        await ecrireJour(base.db, JOUR, calcule(JOUR), MAJ, { detail: true });
        assert.equal((await lireProduitsDesCommandes(base.db, ['#15400'])).size, 1, 'avec détail : rattachée');
        await base.sql`update ventes_jours set detail_le = null where jour = ${JOUR}`; // reste de commandes sur un jour devenu « sans détail »
        assert.equal(await nbCommandes(), 5);
        assert.equal((await lireProduitsDesCommandes(base.db, ['#15400'])).size, 0);
      });
    });

    it('aucune base sans jour : la Couverture dit détail absent, pas d\'erreur', async () => {
      const c = await lireCouverture(base.db, MAJ);
      assert.deepEqual([c.detailAbsent, c.joursCalcules, c.premierJourDetail], [true, 0, null]);
    });
  });

  it('hacheurDeLEnvironnement : HMAC de la clé lue à chaque appel ; sans clé, il lève (jamais une clé vide)', async () => {
    const avant = process.env.SAV_CLE_HACHAGE;
    delete process.env.SAV_CLE_HACHAGE;
    try {
      const h = hacheurDeLEnvironnement();
      assert.throws(() => h.client('gid://shopify/Customer/9000001'), /SAV_CLE_HACHAGE/);
      process.env.SAV_CLE_HACHAGE = CLE_ESSAI;
      assert.equal(h.client('gid://shopify/Customer/9000001'), cleClient(hmac, 'gid://shopify/Customer/9000001'));
      assert.match(h.commande('#15400'), /^[0-9a-f]{64}$/);
    } finally { if (avant === undefined) delete process.env.SAV_CLE_HACHAGE; else process.env.SAV_CLE_HACHAGE = avant; }
  });

  it('lireCoutsVariantes : null si le catalogue est vide ; sinon les variantes à coût renseigné, de la devise la plus fréquente', async () => {
    assert.equal(await lireCoutsVariantes(base.db), null);
    const lu = new Date('2026-11-15T06:00:00Z');
    await base.db.insert(catalogueProduits).values({ produitId: 1, titre: 'Gel test A', luLe: lu });
    await base.db.insert(catalogueVariantes).values([
      { varianteId: 11, produitId: 1, coutCentimes: 700, coutDevise: 'EUR', luLe: lu }, { varianteId: 12, produitId: 1, coutCentimes: null, luLe: lu },
      { varianteId: 13, produitId: 1, coutCentimes: 650, coutDevise: 'EUR', luLe: lu }, { varianteId: 14, produitId: 1, coutCentimes: 9, coutDevise: 'USD', luLe: lu },
    ]);
    const c = await lireCoutsVariantes(base.db);
    assert.equal(c!.devise, 'EUR');
    assert.deepEqual([...c!.parVariante].sort(), [[11, 700], [13, 650]]);
  });

  it('lireAgregat : le compte des jours à refaire est borné à la fenêtre (MD6) ; un vieux jour à refaire n\'y entre pas', async () => {
    await avancerMaj(base.db, MAJ);
    await remplir();
    await marquerJours(base.db, ['2025-01-15', precedente[0]]);
    const l = await lireAgregat(base.db);
    assert.ok(l.ok);
    if (l.ok) assert.equal(l.agregat.joursARefaire, 1);
  });

  it('verrou propre au job : un second ne le prend pas tant que le premier le tient, et il est distinct de celui du passage', async () => {
    const autre = ouvrir(URL_BASE!);
    try {
      assert.equal(await verrouillerVentes(base.sql as RequeteVentes), true);
      assert.equal(await verrouillerVentes(autre.sql as RequeteVentes), false);
      const [passage] = await autre.sql`select pg_try_advisory_lock(hashtext('browx-sav:passage')) as ok`;
      assert.equal(passage!.ok, true); // le verrou du passage n'est pas pris par celui des ventes
      await autre.sql`select pg_advisory_unlock(hashtext('browx-sav:passage'))`;
      assert.equal(await deverrouillerVentes(base.sql as RequeteVentes), true);
      assert.equal(await verrouillerVentes(autre.sql as RequeteVentes), true);
    } finally {
      await autre.fermer();
    }
  });
});

void sql;

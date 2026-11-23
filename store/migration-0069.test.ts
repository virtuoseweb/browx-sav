// Migration 0069 (Suivi du service, lot S2 : correction et exemple de l'équipe) : fichier et journal sans base. Les contraintes elles-mêmes (proposition fermée,
// état arrêté à « rejeu prévu », texte sans coordonnées, garde de sécurité) sont prouvées sur base jetable par store/consignes.test.ts (SAV_TEST_DATABASE_URL).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { ATTENDUS, ETATS_CONSIGNE, FORMAT_CODE_CONSIGNE, GARDES_CONSIGNE, MOTIF_NOTE_INTERDIT, TEXTE_CONSIGNE_MAX } from './schema-simulations.ts';

const SQL = readFileSync(new URL('./migrations/0069_consignes_cas_reference.sql', import.meta.url), 'utf8');
const JOURNAL = (JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const MONTEE = SQL.split('\n').filter((l) => !l.startsWith('--')).join('\n');
const ORDRES = MONTEE.split('--> statement-breakpoint').map((x) => x.trim()).filter((x) => x !== '');
const l = (v: readonly string[]): string => v.map((x) => `'${x}'`).join(', ');

describe('migration 0069 : fichier et journal', () => {
  it('purement additive : deux CREATE TABLE, quatre clés étrangères, quatre index uniques, aucune autre table touchée, aucune donnée écrite', () => {
    assert.equal(ORDRES.length, 10);
    assert.deepEqual(ORDRES.slice(0, 2).map((o) => o.split('\n')[0]), ['CREATE TABLE "consignes" (', 'CREATE TABLE "cas_reference" (']);
    assert.ok(ORDRES.slice(2, 6).every((o) => /^ALTER TABLE "(consignes|cas_reference)" ADD CONSTRAINT "[a-z_]+_fk" FOREIGN KEY/.test(o)));
    assert.ok(ORDRES.slice(6).every((o) => /^CREATE UNIQUE INDEX "(consignes|cas_reference)_(decision|simulation)_auteur" ON "(consignes|cas_reference)"/.test(o)));
    // Seule exception tolérée : la clause d'intégrité des clés étrangères (« ON DELETE no action ON UPDATE no action »), qui n'écrit rien.
    assert.equal(MONTEE.match(/ ON DELETE no action ON UPDATE no action;/g)?.length, 4);
    assert.doesNotMatch(MONTEE.replaceAll(' ON DELETE no action ON UPDATE no action;', ';'), /\b(DELETE|UPDATE|INSERT|DROP|RENAME|TRUNCATE)\b/);
    assert.doesNotMatch(MONTEE, /"(reglages|parametres|envois|gestes|remboursements|journal_reglages|avis_simulations)"/);
  });
  it('les contraintes recopient les listes fermées du schéma (attendus, états, gardes, forme du code, texte de 1 000 caractères sans coordonnées)', () => {
    assert.ok(MONTEE.includes(`CHECK ("consignes"."attendu" in (${l(ATTENDUS)}))`));
    assert.ok(MONTEE.includes(`"consignes"."etat" in (${l(ETATS_CONSIGNE)}) and "consignes"."garde" in (${l(GARDES_CONSIGNE)})`));
    assert.ok(MONTEE.includes(`"consignes"."code" ~ '${FORMAT_CODE_CONSIGNE}'`));
    assert.ok(MONTEE.includes(`between 1 and ${TEXTE_CONSIGNE_MAX} and normalize("consignes"."consigne", NFKC) !~* '${MOTIF_NOTE_INTERDIT}'`));
    // Aucun état au-delà de « rejeu prévu » dans ce lot : la preuve par rejeu élargira la liste par une migration à elle.
    assert.deepEqual([...ETATS_CONSIGNE], ['rejeu_prevu', 'gardee', 'retiree']);
    // Aucune colonne qui nommerait un envoi, une position, un plafond, un montant ou une exclusion.
    const colonnes = [...ORDRES[0]!.matchAll(/^\t"([a-z_]+)" /gm)].map((m) => m[1]);
    assert.deepEqual(colonnes, ['id', 'decision_id', 'simulation_id', 'auteur', 'attendu', 'consigne', 'sens', 'code', 'garde', 'etat', 'cree_le', 'modifie_le']);
  });
  it('journal : idx 69, après 0067 (ou 0068 du lot voisin une fois fusionnée), `when` au-dessus de toutes les entrées d\'avant, retour arrière nommé', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0069_consignes_cas_reference');
    assert.ok(i > 0);
    assert.equal(JOURNAL[i]!.idx, 69);
    assert.match(JOURNAL[i - 1]!.tag, /^006[78]_/);
    for (const e of JOURNAL.slice(0, i)) assert.ok(JOURNAL[i]!.when > e.when, e.tag);
    assert.match(SQL, new RegExp(`^--\\s+DELETE FROM "drizzle"\\."__drizzle_migrations" WHERE "created_at" = ${JOURNAL[i]!.when};$`, 'm'));
  });
});

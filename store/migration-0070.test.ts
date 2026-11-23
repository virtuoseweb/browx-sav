// Migration 0070 (codes de message à trois chiffres dans `simulations.etat_simule`) : fichier, journal et garde sans base. Le troisième rejeu réel a échoué
// 8 exécutions de suite parce que la contrainte de la 0065 refusait un envoi simulé « T1xx » : la garde ci-dessous relie le registre des modèles, le lecteur
// d'état (jobs/entree.ts) et la contrainte, pour qu'un nouveau code ne puisse plus sortir de la forme admise sans qu'un test rougisse.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { CODES_MODELE } from '../core/modeles.ts';
import { CODE_ENVOI_SIMULE, ETAT_SIMULE_VIDE, etatSimuleLu } from '../jobs/entree.ts';

const lire = (chemin: string): string => readFileSync(new URL(chemin, import.meta.url), 'utf8');
const SQL = lire('./migrations/0070_etat_simule_codes_trois_chiffres.sql');
const SQL_0065 = lire('./migrations/0065_etat_simule_r1.sql');
const SCHEMA = lire('./schema-simulations.ts');
const JOURNAL = (JSON.parse(lire('./migrations/meta/_journal.json')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const montee = (sql: string): string => sql.split('\n').filter((l) => !l.startsWith('--')).join('\n');
const MOTIF_SQL = /->>'modeleDejaEnvoye' ~ '(\^[^']+\$)'/;

describe('migration 0070 : codes à trois chiffres dans l\'état simulé', () => {
  it('seule la contrainte change : mêmes deux ordres que la 0065, à la longueur du code près, aucune donnée écrite', () => {
    const ordres = montee(SQL).split('--> statement-breakpoint').map((x) => x.trim()).filter((x) => x !== '');
    assert.equal(ordres.length, 2);
    assert.match(ordres[0]!, /^ALTER TABLE "simulations" DROP CONSTRAINT IF EXISTS "simulations_etat_simule";$/);
    assert.match(ordres[1]!, /^ALTER TABLE "simulations" ADD CONSTRAINT "simulations_etat_simule" CHECK /);
    assert.equal(montee(SQL), montee(SQL_0065).replace('T[0-9]{1,2}', 'T[0-9]{1,3}'));
    assert.doesNotMatch(montee(SQL), /\b(DELETE|UPDATE|INSERT|TRUNCATE|RENAME)\b/);
  });
  it('la contrainte de la migration, celle du schéma et le lecteur d\'état admettent la même forme de code', () => {
    const motifMigration = montee(SQL).match(MOTIF_SQL)?.[1];
    const motifSchema = SCHEMA.match(MOTIF_SQL)?.[1];
    assert.equal(motifMigration, '^(T[0-9]{1,3}|A[0-9]{1,6}|BASE)$');
    assert.equal(motifSchema, motifMigration);
    assert.equal(CODE_ENVOI_SIMULE.source, motifMigration!.replaceAll('[0-9]', '\\d'));
  });
  it('tout code de message du registre passe la contrainte et se relit : un envoi simulé ne peut plus faire échouer un passage ni vider l\'état', () => {
    const motif = new RegExp(montee(SQL).match(MOTIF_SQL)![1]!);
    const messages = CODES_MODELE.filter((c) => c.startsWith('T'));
    assert.ok(messages.some((c) => c.length === 4), 'le registre porte des codes à trois chiffres');
    for (const code of messages) {
      assert.match(code, motif, code);
      const etat = { ...ETAT_SIMULE_VIDE, modeleDejaEnvoye: code, messagesSortants: 1, envois: [{ code, le: '2026-11-10T07:00:00.000Z' }] };
      assert.equal(etatSimuleLu(etat)?.modeleDejaEnvoye, code, code);
    }
    assert.equal(etatSimuleLu({ ...ETAT_SIMULE_VIDE, modeleDejaEnvoye: 'T1234' }), null);
  });
  it('journal : idx 70, juste après la 0069, `when` au-dessus de toutes les entrées d\'avant, retour arrière nommé', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0070_etat_simule_codes_trois_chiffres');
    assert.deepEqual([JOURNAL[i - 1]!.tag, JOURNAL[i]!.idx, i], ['0069_consignes_cas_reference', 70, 70]);
    for (const e of JOURNAL.slice(0, i)) assert.ok(JOURNAL[i]!.when > e.when, e.tag);
    assert.match(SQL, new RegExp(`^--\\s+DELETE FROM "drizzle"\\."__drizzle_migrations" WHERE "created_at" = ${JOURNAL[i]!.when};$`, 'm'));
  });
});

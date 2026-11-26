// Migration 0071 (module Marketing, lot M1) : fichier, journal et garde sans base. Trois tables neuves, purement additives, aucune donnée de cliente en
// clair (empreintes HMAC seulement), aucun réglage inséré (module coupé et ombre par absence), retour arrière nommé.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { CODES_LISTES } from '../connectors/shopify-marketing.ts';
import { CODES_LISTES_MARKETING, SOURCES_OPPOSITION, STATUTS_CAMPAGNE_MARKETING } from './schema-marketing.ts';

const lire = (chemin: string): string => readFileSync(new URL(chemin, import.meta.url), 'utf8');
const SQL = lire('./migrations/0071_marketing.sql');
const JOURNAL = (JSON.parse(lire('./migrations/meta/_journal.json')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const montee = (sql: string): string => sql.split('\n').filter((l) => !l.startsWith('--')).join('\n');
const listeSql = (contrainte: string): string[] => {
  const m = new RegExp(`"${contrainte}" CHECK \\([^)]*? in \\(([^)]*)\\)`).exec(montee(SQL));
  return [...(m?.[1] ?? '').matchAll(/'([a-z_]+)'/g)].map((x) => x[1]!);
};

describe('migration 0071 : module Marketing', () => {
  it('trois tables neuves et leurs index, rien d\'autre : aucune donnée écrite, aucune table existante touchée, aucun réglage inséré', () => {
    const ordres = montee(SQL).split('--> statement-breakpoint').map((x) => x.trim()).filter((x) => x !== '');
    assert.deepEqual(ordres.map((o) => /^CREATE (?:UNIQUE )?(TABLE|INDEX) IF NOT EXISTS "([a-z_]+)"/.exec(o)?.slice(1).join(' ')), [
      'TABLE marketing_campagnes', 'INDEX marketing_campagnes_statut_idx', 'TABLE marketing_destinataires', 'INDEX marketing_destinataires_une_cliente',
      'INDEX marketing_destinataires_file', 'INDEX marketing_destinataires_empreinte_idx', 'TABLE marketing_oppositions',
    ]);
    assert.doesNotMatch(montee(SQL), /\b(DELETE|UPDATE|INSERT|TRUNCATE|RENAME|DROP|ALTER)\b/);
    assert.doesNotMatch(montee(SQL), /parametres/);
  });
  it('aucune colonne d\'adresse, de nom ni de prénom ; empreinte HMAC hexadécimale seulement ; une ligne par cliente et par campagne', () => {
    assert.doesNotMatch(montee(SQL), /"(email|adresse|nom|prenom|first_name|destinataire)"\s/);
    assert.match(montee(SQL), /"marketing_destinataires"\."empreinte" ~ '\^\[0-9a-f\]\{64\}\$'/);
    assert.match(montee(SQL), /"marketing_oppositions"\."empreinte" ~ '\^\[0-9a-f\]\{64\}\$'/);
    assert.match(montee(SQL), /CREATE UNIQUE INDEX IF NOT EXISTS "marketing_destinataires_une_cliente" ON "marketing_destinataires" USING btree \("campagne_id", "client_shopify"\)/);
  });
  it('listes fermées de la migration = celles du schéma et du connecteur', () => {
    assert.deepEqual(listeSql('marketing_campagnes_liste'), [...CODES_LISTES_MARKETING]);
    assert.deepEqual(listeSql('marketing_campagnes_liste'), [...CODES_LISTES]);
    assert.deepEqual(listeSql('marketing_campagnes_statut'), [...STATUTS_CAMPAGNE_MARKETING]);
    // Liste de la 0071 telle qu'écrite ; la 0073 l'élargit de « reponse » (store/migration-0073.test.ts compare la sienne au schéma).
    assert.deepEqual(listeSql('marketing_oppositions_source'), SOURCES_OPPOSITION.filter((s) => s !== 'reponse'));
  });
  it('journal : idx 71, juste après la 0070, `when` au-dessus de toutes les entrées d\'avant, retour arrière nommé', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0071_marketing');
    assert.deepEqual([JOURNAL[i - 1]!.tag, JOURNAL[i]!.idx, i], ['0070_etat_simule_codes_trois_chiffres', 71, 71]);
    for (const e of JOURNAL.slice(0, i)) assert.ok(JOURNAL[i]!.when > e.when, e.tag);
    assert.match(SQL, new RegExp(`^--\\s+DELETE FROM "drizzle"\\."__drizzle_migrations" WHERE "created_at" = ${JOURNAL[i]!.when};$`, 'm'));
    for (const t of ['marketing_oppositions', 'marketing_destinataires', 'marketing_campagnes']) assert.match(SQL, new RegExp(`^--\\s+DROP TABLE IF EXISTS "${t}";$`, 'm'));
  });
});

// Migration 0072 (module Marketing, lot M2 : atelier de contenu) : fichier, journal et garde sans base. Usage IA `marketing_contenu` ajouté au CHECK,
// trois tables neuves, aucune donnée de cliente, aucun réglage inséré (plafond du jour absent = 50), retour arrière nommé.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { GESTES_CONTENU, TYPES_CONTENU } from '../core/marketing-contenu.ts';
import { USAGES_IA } from './schema-appels-ia.ts';
import { GESTES_CONTENU_MARKETING, ISSUES_APPEL_CONTENU, STATUTS_CONTENU_MARKETING, TYPES_CONTENU_MARKETING } from './schema-marketing.ts';

const lire = (chemin: string): string => readFileSync(new URL(chemin, import.meta.url), 'utf8');
const SQL = lire('./migrations/0072_marketing_contenu.sql');
const JOURNAL = (JSON.parse(lire('./migrations/meta/_journal.json')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const montee = (sql: string): string => sql.split('\n').filter((l) => !l.startsWith('--')).join('\n');
const listeSql = (contrainte: string, texte = montee(SQL)): string[] => {
  const m = new RegExp(`"${contrainte}" CHECK \\([^)]*? in \\(([^)]*)\\)`).exec(texte);
  return [...(m?.[1] ?? '').matchAll(/'([A-Za-z_]+)'/g)].map((x) => x[1]!);
};
const RETOUR = SQL.split('\n').filter((l) => l.startsWith('--   ')).join('\n');

describe('migration 0072 : atelier de contenu du module Marketing', () => {
  it('usage IA reconstruit puis trois tables neuves et leurs index, rien d\'autre : aucune donnée écrite, aucun réglage inséré', () => {
    const ordres = montee(SQL).split('--> statement-breakpoint').map((x) => x.trim()).filter((x) => x !== '');
    assert.deepEqual(ordres.map((o) => /^(?:CREATE (?:UNIQUE )?(TABLE|INDEX) IF NOT EXISTS "([a-z_]+)"|ALTER TABLE "(appels_ia)" (DROP|ADD) CONSTRAINT)/.exec(o)?.slice(1).filter(Boolean).join(' ')), [
      'appels_ia DROP', 'appels_ia ADD', 'TABLE marketing_contenus', 'INDEX marketing_contenus_statut_idx', 'TABLE marketing_checklists',
      'TABLE marketing_contenu_appels', 'INDEX marketing_contenu_appels_le',
    ]);
    assert.doesNotMatch(montee(SQL), /\b(DELETE|UPDATE|INSERT|TRUNCATE|RENAME)\b/);
    assert.doesNotMatch(montee(SQL), /parametres/);
  });
  it('aucune colonne d\'adresse, de nom, de prénom ni de cliente', () => {
    assert.doesNotMatch(montee(SQL), /"(email|adresse|nom|prenom|first_name|destinataire|client_shopify|empreinte)"\s/);
  });
  it('usages de la montée = USAGES_IA, dont `marketing_contenu` en dernier ; le retour arrière remet la liste sans lui', () => {
    assert.deepEqual(listeSql('appels_ia_usage'), USAGES_IA.filter((u) => u !== 'traduction')); // 0087 ajoute `traduction`
    assert.equal(USAGES_IA.at(-2), 'marketing_contenu');
    assert.deepEqual(listeSql('appels_ia_usage', RETOUR), USAGES_IA.filter((u) => u !== 'marketing_contenu' && u !== 'traduction'));
  });
  it('listes fermées de la migration = celles du schéma et du cœur', () => {
    assert.deepEqual(listeSql('marketing_contenus_type'), [...TYPES_CONTENU_MARKETING]);
    assert.deepEqual(listeSql('marketing_contenus_type'), [...TYPES_CONTENU]);
    assert.deepEqual(listeSql('marketing_contenus_statut'), [...STATUTS_CONTENU_MARKETING]);
    assert.deepEqual(listeSql('marketing_contenu_appels_geste'), [...GESTES_CONTENU_MARKETING]);
    assert.deepEqual(listeSql('marketing_contenu_appels_geste'), [...GESTES_CONTENU]);
    assert.deepEqual(listeSql('marketing_contenu_appels_issue'), [...ISSUES_APPEL_CONTENU]);
  });
  it('journal : idx 72, juste après la 0071, `when` au-dessus de toutes les entrées d\'avant, retour arrière nommé', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0072_marketing_contenu');
    assert.deepEqual([JOURNAL[i - 1]!.tag, JOURNAL[i]!.idx, i], ['0071_marketing', 72, 72]);
    for (const e of JOURNAL.slice(0, i)) assert.ok(JOURNAL[i]!.when > e.when, e.tag);
    assert.match(SQL, new RegExp(`^--\\s+DELETE FROM "drizzle"\\."__drizzle_migrations" WHERE "created_at" = ${JOURNAL[i]!.when};$`, 'm'));
    for (const t of ['marketing_contenu_appels', 'marketing_checklists', 'marketing_contenus']) assert.match(SQL, new RegExp(`^--\\s+DROP TABLE IF EXISTS "${t}";$`, 'm'));
  });
});

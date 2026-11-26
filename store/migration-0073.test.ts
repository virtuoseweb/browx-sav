// Migration 0073 (module Marketing, lot M3 : ventes attribuées et réponses de campagne) : fichier, journal et garde sans base. Deux colonnes sur
// marketing_destinataires, source `reponse` ajoutée au CHECK des oppositions, trois tables neuves d'agrégats et d'identifiants, aucune donnée de cliente,
// aucun réglage inséré (fenêtre absente = 7 jours), retour arrière nommé.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { MODES_ATTRIBUTION } from '../core/marketing-attribution.ts';
import { marketingDeValeurs } from '../core/marketing-reglages.ts';
import { MODES_ATTRIBUTION_MARKETING, SOURCES_OPPOSITION } from './schema-marketing.ts';

const lire = (chemin: string): string => readFileSync(new URL(chemin, import.meta.url), 'utf8');
const SQL = lire('./migrations/0073_marketing_ventes_reponses.sql');
const JOURNAL = (JSON.parse(lire('./migrations/meta/_journal.json')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const montee = (sql: string): string => sql.split('\n').filter((l) => !l.startsWith('--')).join('\n');
const listeSql = (contrainte: string, texte = montee(SQL)): string[] => {
  const m = new RegExp(`"${contrainte}" CHECK \\([^)]*? in \\(([^)]*)\\)`).exec(texte);
  return [...(m?.[1] ?? '').matchAll(/'([A-Za-z_]+)'/g)].map((x) => x[1]!);
};
const RETOUR = SQL.split('\n').filter((l) => l.startsWith('--   ')).join('\n');

describe('migration 0073 : ventes attribuées et réponses de campagne', () => {
  it('deux colonnes et leur contrainte, CHECK des oppositions reconstruit, trois tables et leurs index, rien d\'autre : aucune donnée écrite', () => {
    const ordres = montee(SQL).split('--> statement-breakpoint').map((x) => x.trim()).filter((x) => x !== '');
    assert.deepEqual(ordres.map((o) => /^(?:CREATE (?:UNIQUE )?(TABLE|INDEX) IF NOT EXISTS "([a-z_]+)"|ALTER TABLE "([a-z_]+)" (ADD COLUMN IF NOT EXISTS "[a-z_]+"|DROP CONSTRAINT|ADD CONSTRAINT "[a-z_]+"))/.exec(o)?.slice(1).filter(Boolean).join(' ')), [
      'marketing_destinataires ADD COLUMN IF NOT EXISTS "fil_id"', 'marketing_destinataires ADD COLUMN IF NOT EXISTS "fil_releve"',
      'marketing_destinataires ADD CONSTRAINT "marketing_destinataires_fil"', 'INDEX marketing_destinataires_fil_idx',
      'marketing_oppositions DROP CONSTRAINT', 'marketing_oppositions ADD CONSTRAINT "marketing_oppositions_source"',
      'TABLE marketing_reponses', 'INDEX marketing_reponses_campagne', 'INDEX marketing_reponses_fil',
      'TABLE marketing_attributions', 'INDEX marketing_attributions_campagne', 'TABLE marketing_attributions_jours',
    ]);
    assert.doesNotMatch(montee(SQL), /\b(DELETE|UPDATE|INSERT|TRUNCATE|RENAME|DROP COLUMN|DROP TABLE)\b/);
    assert.doesNotMatch(montee(SQL), /parametres/);
  });
  it('aucune colonne d\'adresse, de nom, de prénom, de texte de message ni d\'identifiant de commande', () => {
    assert.doesNotMatch(montee(SQL), /"(email|adresse|nom|prenom|first_name|texte|corps|objet|commande|numero|client_shopify|empreinte)"\s/);
  });
  it('listes fermées = schéma et cœur ; le retour arrière remet les sources sans `reponse`', () => {
    assert.deepEqual(listeSql('marketing_oppositions_source'), [...SOURCES_OPPOSITION]);
    assert.equal(SOURCES_OPPOSITION.at(-1), 'reponse');
    assert.deepEqual(listeSql('marketing_oppositions_source', RETOUR), SOURCES_OPPOSITION.filter((s) => s !== 'reponse'));
    assert.deepEqual(listeSql('marketing_attributions_mode'), [...MODES_ATTRIBUTION_MARKETING]);
    assert.deepEqual([...MODES_ATTRIBUTION_MARKETING], [...MODES_ATTRIBUTION]);
  });
  it('fenêtre absente = 7 jours (aucun réglage inséré) ; illisible = 7 jours', () => {
    assert.equal(marketingDeValeurs(() => null).attributionJours, 7);
    assert.equal(marketingDeValeurs((c) => (c === 'marketing_attribution_jours' ? '31' : null)).attributionJours, 7);
    assert.equal(marketingDeValeurs((c) => (c === 'marketing_attribution_jours' ? '14' : null)).attributionJours, 14);
  });
  it('journal : idx 73, juste après la 0072, `when` au-dessus de toutes les entrées d\'avant, retour arrière nommé', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0073_marketing_ventes_reponses');
    assert.deepEqual([JOURNAL[i - 1]!.tag, JOURNAL[i]!.idx, i], ['0072_marketing_contenu', 73, 73]);
    for (const e of JOURNAL.slice(0, i)) assert.ok(JOURNAL[i]!.when > e.when, e.tag);
    assert.match(SQL, new RegExp(`^--\\s+DELETE FROM "drizzle"\\."__drizzle_migrations" WHERE "created_at" = ${JOURNAL[i]!.when};$`, 'm'));
    for (const t of ['marketing_attributions_jours', 'marketing_attributions', 'marketing_reponses']) assert.match(SQL, new RegExp(`^--\\s+DROP TABLE IF EXISTS "${t}";$`, 'm'));
    for (const c of ['fil_releve', 'fil_id']) assert.match(SQL, new RegExp(`^--\\s+ALTER TABLE "marketing_destinataires" DROP COLUMN IF EXISTS "${c}";$`, 'm'));
  });
});

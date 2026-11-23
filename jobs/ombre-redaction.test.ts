// Voie C (Simon, 2026-11-23) : aucun chemin d'envoi nouveau. Tests de source : main (jobs/passage.ts) ne pose jamais la rédaction ni les modèles appris ;
// la rédaction, son dépôt et la page n'importent aucun connecteur ni aucune écriture d'envoi ; `redaction_envoi` n'est lu par aucun code d'envoi (lot R6
// non construit). Le comportement (parité de la simulation, coupée ou ouverte) est prouvé dans jobs/ombre-humain.test.ts, « rédaction d'un gabarit ».
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const lire = (chemin: string): string => readFileSync(new URL(chemin, import.meta.url), 'utf8');
const imports = (source: string): string[] => [...source.matchAll(/^\s*import\s[^;]*?from\s+'([^']+)'/gms)].map((m) => m[1]!);

describe('voie C : rien ne part', () => {
  it('main n\'appelle executerPassage ni avec `redaction` ni avec des modèles appris ; seule l\'ombre les pose', () => {
    const source = lire('./passage.ts');
    const corpsMain = source.slice(source.indexOf('async function main('));
    assert.ok(corpsMain.includes('executerPassage('), 'main appelle executerPassage');
    assert.equal(/\bredaction\b/.test(corpsMain), false, 'main ne pose jamais la rédaction');
    assert.equal(/\bappris\b/.test(corpsMain), false, 'main ne pose jamais de modèle appris');
    const omb = lire('./ombre-humain.ts');
    assert.match(omb, /redaction: async \(c: /);
    assert.match(omb, /\{ appris \}/);
  });
  it('rédaction, dépôt et section de page : aucun connecteur, aucun envoi, aucune planification', () => {
    for (const f of ['../core/redaction.ts', '../core/redaction-reglages.ts', '../store/redactions.ts', '../store/schema-redaction.ts',
      '../application/components/modeles-appris.tsx', '../application/app/(app)/modeles/commandes-appris.ts']) {
      const src = lire(f);
      const interdits = imports(src).filter((i) => /connectors\/|envois|executeur|planifier|gmail|shopify|futurlog/i.test(i));
      assert.deepEqual(interdits, [], f);
      assert.equal(/\b(planifierEnvoi|requetePlanifierEnvoi|reserverEnvoi|envoyer)\s*\(/.test(src), false, f);
    }
  });
  it('`redaction_envoi` n\'est lu que par ses réglages (aucun chemin d\'envoi ne le lit)', () => {
    for (const f of ['./passage.ts', './ombre-humain.ts', './actions.ts', '../store/db.ts']) assert.equal(/redaction_envoi|CLE_REDACTION_ENVOI|redactionEnvoiDeValeur/.test(lire(f)), false, f);
  });
});

// Voie C (Simon, 2026-11-23) : tests de source. main (jobs/passage.ts) ne pose jamais la rédaction de l'ombre ni les modèles appris ; la rédaction, son dépôt
// et la page n'importent aucun connecteur ni aucune écriture d'envoi. REDACTION-ENVOI-1220 (Brow.X, 2026-12-20 : « en fall back avec escalation »,
// changement voulu de la règle « `redaction_envoi` n'a aucun effet ») : main pose la voie C du passage réel (`redactionEnvoi`) par redactionEnvoiDuPassage
// seulement, qui ne rend rien hors `redaction_envoi` = `envoi`, hors passage `envoi`, en rejeu ou en campagne ; la position n'est lue que par ses réglages et par
// store/redaction-envoi.ts (chemin d'envoi relu à la planification et avant l'envoi). Le comportement est prouvé dans jobs/ombre-humain.test.ts (ombre) et
// jobs/parcours/redaction-envoi.test.ts (envoi réel par le vrai main).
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
    assert.equal(/\bredaction\b/.test(corpsMain), false, 'main ne pose jamais la rédaction de l\'ombre');
    // REDACTION-ENVOI-1220 : la voie C du passage réel n'entre que par redactionEnvoiDuPassage, avec le mode, le rejeu et la campagne du passage ; la suite
    // d'une réponse de Futurlog (SUITE-FUTURLOG-1222) passe par la même porte (voieCDuPassage).
    assert.deepEqual([...corpsMain.matchAll(/(?:redactionEnvoi|suiteFuturlog|voieC)\b[^\n]*/g)].map((m) => m[0]), [
      'voieC = await voieCDuPassage(base.db, claudeEnquete, { passageId, mode, rejeu, campagne: campagneCible });',
      'redactionEnvoi = await redactionEnvoiDuPassage(base.db, claudeEnquete, { passageId, mode, rejeu, campagne: campagneCible, choix: (c) => choixRecus.push(c) }, voieC);',
      'redactionEnvoi = redactionEnvoi === undefined ? undefined : (c) => {', // REMBOURSEMENT-PREPARE-1222 : relève l'annonce, puis la même fonction
      'redactionEnvoi(c);',
      'redactionEnvoi: rediger,',
      'voieC === undefined ? undefined : (c) => deposerComplement(base.db, { ...c, passageId }),', // DOCUMENTS-IA-1223 : attestation incomplète, texte fixe, même porte
      'suiteFuturlog: suiteFuturlogDuPassage(base.db, voieC, { passageId, boite: config.SAV_MAILBOX }),',
      'voieC !== undefined && filCible === null) {', // LIVRAISON-APRES-REPONSE-1222 : annonce de livraison, passage planifié en envoi seulement
    ]);
    const porte = source.slice(source.indexOf('async function voieCDuPassage('), source.indexOf('async function main('));
    assert.match(porte, /if \(o\.mode !== 'envoi' \|\| o\.rejeu !== null \|\| o\.campagne !== null \|\| client === null\) return undefined;/);
    assert.match(porte, /if \(!\(await reglagesRedactionEnvoi\(db\)\)\.ouvert\) return undefined;/);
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
  it('`redaction_envoi` n\'est lu que par ses réglages et par store/redaction-envoi.ts (lecteur unique du chemin d\'envoi)', () => {
    const code = (f: string): string => lire(f).replace(/^\s*\/\/.*$/gm, '');
    for (const f of ['./passage.ts', './ombre-humain.ts', './actions.ts', '../store/db.ts', '../store/redaction-envoi.ts']) {
      assert.equal(/redaction_envoi\b|CLE_REDACTION_ENVOI\b|redactionEnvoiDeValeur/.test(code(f)), false, f);
    }
    // Lecteur unique : lireReglagesRedaction (store/redactions.ts), appelé par reglagesRedactionEnvoi, qui ferme sur une valeur illisible.
    assert.match(lire('../store/redaction-envoi.ts'), /return \{ ouvert: r\.envoi === 'envoi', maxJour: r\.envoiMaxJour \};[\s\S]*catch \{\s*return \{ ouvert: false, maxJour: 0 \};/);
    for (const f of ['./passage.ts', './actions.ts']) assert.match(lire(f), /reglagesRedactionEnvoi/, f);
  });
});

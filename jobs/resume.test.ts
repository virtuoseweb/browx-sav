import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ecrireResume } from './resume.ts';

describe('résumé GitHub Actions', () => {
  it('ajoute le texte au fichier GITHUB_STEP_SUMMARY ; sans variable, rien', () => {
    const dossier = mkdtempSync(join(tmpdir(), 'resume-'));
    try {
      const fichier = join(dossier, 'resume.md');
      ecrireResume('## Veille', { GITHUB_STEP_SUMMARY: fichier });
      ecrireResume('- ok', { GITHUB_STEP_SUMMARY: fichier });
      assert.equal(readFileSync(fichier, 'utf8'), '## Veille\n- ok\n');
      assert.doesNotThrow(() => ecrireResume('rien', {}));
      assert.doesNotThrow(() => ecrireResume('introuvable', { GITHUB_STEP_SUMMARY: join(dossier, 'absent', 'x.md') })); // erreur d'écriture avalée
    } finally {
      rmSync(dossier, { recursive: true, force: true });
    }
  });
});

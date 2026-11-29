// Calendrier des moments forts (lib/chiffres-moments.ts) : dates officielles connues, priorité entre moments, prochaine occurrence.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { momentDuJour, occurrencesDe, prochaineOccurrence } from './chiffres-moments.ts';

const de = (annee: number) => Object.fromEntries(occurrencesDe(annee).map((o) => [o.id, [o.de, o.a]]));

describe('moments forts : calendrier', () => {
  it('soldes : 2e mercredi de janvier (1er s\'il tombe après le 12), dernier mercredi de juin (avant-dernier après le 28), 4 semaines', () => {
    assert.deepEqual(de(2025).soldes_hiver, ['2025-01-08', '2025-02-04']);
    assert.deepEqual(de(2026).soldes_hiver, ['2026-01-07', '2026-02-03']); // le 2e mercredi serait le 14
    assert.deepEqual(de(2025).soldes_ete, ['2025-06-25', '2025-07-22']);
    assert.deepEqual(de(2026).soldes_ete, ['2026-06-24', '2026-07-21']);
    assert.deepEqual(de(2027).soldes_ete, ['2027-06-23', '2027-07-20']); // le dernier mercredi serait le 30
  });

  it('Black Friday : du lundi de sa semaine au Cyber Monday ; Noël : du 1er au 24 décembre', () => {
    assert.deepEqual(de(2026).black_friday, ['2026-11-23', '2026-11-30']);
    assert.deepEqual(de(2025).black_friday, ['2025-11-24', '2025-12-01']);
    assert.deepEqual(de(2026).noel, ['2026-12-01', '2026-12-24']);
  });

  it('un jour appartient à un seul moment : le Cyber Monday du 1er décembre reste au Black Friday', () => {
    assert.equal(momentDuJour('2025-12-01')?.id, 'black_friday');
    assert.equal(momentDuJour('2025-12-02')?.id, 'noel');
    assert.equal(momentDuJour('2025-12-25'), null);
    assert.equal(momentDuJour('2026-11-22'), null);
    assert.equal(momentDuJour('2026-01-07')?.id, 'soldes_hiver');
  });

  it('prochaine occurrence : celle en cours tant que son dernier jour n\'est pas passé, sinon celle de l\'année suivante', () => {
    assert.equal(prochaineOccurrence('black_friday', '2026-11-26').de, '2026-11-23');
    assert.equal(prochaineOccurrence('black_friday', '2026-11-30').de, '2027-11-22');
    assert.equal(prochaineOccurrence('soldes_hiver', '2026-11-26').de, '2027-01-06');
  });
});

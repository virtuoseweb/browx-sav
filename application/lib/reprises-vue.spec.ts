// « Ce qui n'a pas pu être fait » (REPRISES-API-1215) : nombre d'essais, prochain essai, cause en mots d'équipe.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { phrasePassageEnEchec, phrasesReprises } from './reprises-vue.ts';

const M = new Date('2026-12-15T12:00:00Z');
const r = (objet: string, essais: number, code: string | null) => ({
  source: 'gmail' as const, operation: 'lecture' as const, objet, essais, code,
  premierEchecLe: new Date('2026-12-15T09:00:00Z'), dernierEssaiLe: M, prochainEssaiLe: new Date('2026-12-15T12:20:00Z'),
});

describe('reprises affichées dans Aujourd’hui', () => {
  it('une phrase par prestataire : combien, combien d’essais, quand le prochain', () => {
    const [p] = phrasesReprises([r('f1', 2, 'reseau'), r('f2', 4, 'RESOURCE_EXHAUSTED')], M);
    assert.equal(p!.phrase, 'Gmail : 2 conversations n’ont pas pu être lues malgré 4 essais. Prochain essai aujourd’hui vers 13 h 20.');
    assert.match(p!.detail, /réseau coupé ou trop lent, quota dépassé/);
  });
  it('accès refusé : le service ne répond pas ; rien en panne : aucune phrase', () => {
    assert.match(phrasesReprises([r('acces', 1, 'invalid_grant')], M)[0]!.phrase, /^Gmail : ne répond pas malgré 1 essai\./);
    assert.deepEqual(phrasesReprises([], M), []);
    assert.equal(phrasePassageEnEchec(null, M, M), null);
    assert.match(phrasePassageEnEchec({ debut: new Date('2026-12-15T10:00:00Z'), erreur: 'Error:reseau' }, new Date('2026-12-15T18:30:00Z'), M)!, /11 h 00 a échoué.*aujourd’hui vers 19 h 30/);
  });
});

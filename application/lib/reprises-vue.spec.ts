// « Ce qui n'a pas pu être fait » (REPRISES-API-1215) : nombre d'essais, prochain essai, cause en mots d'équipe.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { phraseAbandons, phrasePassageEnEchec, phrasesReprises } from './reprises-vue.ts';
import { phraseBlocage } from './mots-bloquants.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';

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
    assert.match(phrasePassageEnEchec({ debut: new Date('2026-12-15T10:00:00Z'), erreur: 'Error:reseau' }, new Date('2026-12-15T18:30:00Z'), M)!, /tournée de 11 h 00 a échoué \(réseau coupé ou trop lent\).*aujourd’hui vers 19 h 30/);
    assert.doesNotMatch(phrasePassageEnEchec({ debut: M, erreur: 'TypeError: x is undefined' }, M, M)!, /TypeError/);
  });
});

describe('phrases d’équipe sans mot technique', () => {
  it('reprises, abandons, passage et blocage passent le contrôle des mots', () => {
    const textes = [
      ...phrasesReprises([r('f1', 2, 'reseau'), r('acces', 1, 'code_inconnu_x')], M).flatMap((p) => [p.phrase, p.detail]),
      phraseAbandons(2)!, phraseAbandons(1)!, phrasePassageEnEchec({ debut: M, erreur: 'Error:reseau' }, M, M)!,
      phraseBlocage({ motif: 'veto_t9_vocabulaire', messageGmail: 'm', intentionA: null, intentionB: null, langue: 'es' }, undefined, 'b')!,
      phraseBlocage({ motif: 'veto_t9_vocabulaire', messageGmail: 'm', intentionA: null, intentionB: null }, undefined, 'b')!,
    ];
    for (const t of textes) assert.deepEqual(trouverMotsInterdits(t).map((x) => x.mot), [], t);
  });
});

describe('reprises des lectures Shopify et Futurlog du passage', () => {
  it('Futurlog : le suivi des colis nommé, essais et cause dits ; aucune « conversation »', async () => {
    const { phrasesReprises } = await import('./reprises-vue.ts');
    const t = new Date('2026-12-15T13:00:00Z');
    const [p] = phrasesReprises([{ source: 'futurlog', operation: 'lecture', objet: 'expeditions', essais: 2, code: 'reseau', premierEchecLe: t, dernierEssaiLe: t, prochainEssaiLe: null } as never], t);
    assert.match(p!.phrase, /^Futurlog : le suivi des colis n’a pas pu être lu malgré 2 essais\.$/);
    assert.match(p!.detail, /réseau coupé ou trop lent/);
  });
  it('lectureAvecReprise : réessaie une lecture, refus d’accès jamais réessayé', async () => {
    const { lectureAvecReprise } = await import('../../store/reprises-api.ts');
    let n = 0;
    const r = await lectureAvecReprise(undefined, { source: 'futurlog', operation: 'lecture', objet: 'expeditions' }, async () => { n++; if (n === 1) throw new Error('fetch failed'); return 7; }, { attendre: async () => {} });
    assert.deepEqual([r, n], [7, 2]);
    class ErreurAuthFuturlog extends Error {}
    let m = 0;
    await assert.rejects(lectureAvecReprise(undefined, { source: 'futurlog', operation: 'lecture', objet: 'expeditions' }, async () => { m++; throw new ErreurAuthFuturlog('refus'); }, { attendre: async () => {} }));
    assert.equal(m, 1);
  });
});

describe('conversations supprimées dans Gmail', () => {
  it('rien sans abandon ; une ou plusieurs : expliquées, sans nouvel essai', () => {
    assert.equal(phraseAbandons(0), null);
    assert.match(phraseAbandons(1)!, /^1 conversation a été supprimée dans Gmail : son texte n’existe plus, le service ne la relit plus/);
    assert.match(phraseAbandons(2)!, /^2 conversations ont été supprimées dans Gmail : leur texte/);
  });
});

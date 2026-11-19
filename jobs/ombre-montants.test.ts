// Lot D, REMBOURSEMENT-MONTANTS-LUS : budget des lectures de montants d'une exécution de l'ombre (jobs/ombre-humain.ts montantsDeFiche) ; fonction pure
// sur un lecteur de doublure (la lecture réelle et le vrai stockage sont prouvés sur base par jobs/ombre-humain.test.ts).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MONTANTS_PAR_EXECUTION, montantsDeFiche } from './ombre-humain.ts';
import type { IssueMontants } from './ombre-humain.ts';
import type { LectureMontants } from '../core/remboursement.ts';

const LUE: LectureMontants = {
  devise: 'EUR', devisePaiement: 'EUR', devisesLues: ['EUR'], taxesIncluses: true, statutFinancier: 'PAID', totalPaye: 4490, sousTotal: 4000, remises: 0, taxes: 748,
  dejaRembourse: 0, port: 490, remboursements: [], lignes: [{ total: 4000 }],
};

describe('lectures des montants sous budget (ombre, lot D)', () => {
  it(`au plus ${MONTANTS_PAR_EXECUTION} lectures par exécution ; au-delà, aucune lecture, fiche sans montants, comptée hors budget`, async () => {
    const issues: IssueMontants[] = [];
    let appels = 0;
    const m = { lire: async () => { appels += 1; return LUE; }, budget: { restants: MONTANTS_PAR_EXECUTION }, compter: (i: IssueMontants) => issues.push(i) };
    for (let i = 0; i < MONTANTS_PAR_EXECUTION + 3; i++) await montantsDeFiche('#15400', 0, m);
    assert.equal(appels, MONTANTS_PAR_EXECUTION);
    assert.deepEqual(issues.filter((i) => i === 'lue').length, MONTANTS_PAR_EXECUTION);
    assert.deepEqual(issues.slice(MONTANTS_PAR_EXECUTION), ['hors_budget', 'hors_budget', 'hors_budget']);
    assert.deepEqual(await montantsDeFiche('#15400', 0, m), { dejaRembourse: 0 });
  });
  it('lue : montants de la lecture ; introuvable ou en échec : seul le déjà remboursé connu, issue comptée ; sans lecteur : rien lu, rien compté', async () => {
    const issues: IssueMontants[] = [];
    const avec = (lire: () => Promise<LectureMontants | null>) => ({ lire, budget: { restants: 5 }, compter: (i: IssueMontants) => issues.push(i) });
    assert.deepEqual(await montantsDeFiche('#15400', 0, avec(async () => LUE)), { totalPaye: 4490, produits: 4000, portInitial: 490, dejaRembourse: 0 });
    assert.deepEqual(await montantsDeFiche('#15400', 0, avec(async () => null)), { dejaRembourse: 0 });
    assert.deepEqual(await montantsDeFiche('#15400', 0, avec(async () => { throw new Error('quota'); })), { dejaRembourse: 0 });
    assert.deepEqual(issues, ['lue', 'introuvable', 'echec']);
    assert.deepEqual(await montantsDeFiche('#15400', 0, undefined), { dejaRembourse: 0 });
  });
});

// COLIS-NON-RETIRE-1228 : règle pure. Mutants visés : retour fait par la cliente pris pour un colis non retiré, remboursement demandé ignoré, tarif France donné ailleurs.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { colisRevenuNonRemis, commandeAReexpedier, ditSeulementNonRetire, retourNonRetire } from './colis-non-retire.ts';
import type { Entree } from './route/types.ts';

const MR = 'Mondial Relay (Point Relais)';
const aller = (numeroSuivi: string | null, codeEtat = 70) => [{ colis: [{ numeroSuivi, codeEtat }] }];
describe('colis non retiré : preuve par le relevé des retours', () => {
  it('même n° de suivi à l\'aller et au retour, colis jamais livré', () => {
    assert.equal(retourNonRetire([{ numeroSuivi: '10000001', transporteur: MR }], aller('10000001')), true);
  });
  it('autre n°, n° absent, colis livré, autre transporteur, plusieurs colis ou aucun état gardé : rien', () => {
    const r = { numeroSuivi: '10000001', transporteur: MR };
    assert.equal(retourNonRetire([r], aller('10000002')), false);
    assert.equal(retourNonRetire([{ ...r, numeroSuivi: null }], aller(null)), false);
    assert.equal(retourNonRetire([r], aller('10000001', 90)), false);
    assert.equal(retourNonRetire([{ ...r, transporteur: 'UPS Standard' }], aller('10000001')), false);
    assert.equal(retourNonRetire([r, r], aller('10000001')), false);
    assert.equal(retourNonRetire([r], [...aller('10000001'), ...aller('10000003')]), false);
    assert.equal(retourNonRetire([r], []), false);
    assert.equal(retourNonRetire([], aller('10000001')), false);
  });
  // COLIS-REVENU-1231 (1002) : aller et retour sous le même n°, retour annoncé le jour où le transporteur dit « livré » : livré à l'entrepôt, jamais à la cliente.
  it('colis revenu sans avoir été remis : même n°, arrivé à l\'entrepôt, annoncé au plus tard le jour de la livraison', () => {
    const r = { numeroSuivi: '10000001', etatCode: 215, annonceLe: new Date('2026-11-25T00:00:00Z') };
    const livre = new Date('2026-11-25T15:07:00Z');
    assert.equal(colisRevenuNonRemis([r], aller('10000001', 90), livre), true);
    assert.equal(colisRevenuNonRemis([{ ...r, etatCode: 300 }], aller('10000001', 70), null), true);
    assert.equal(colisRevenuNonRemis([r], aller('10000002', 90), livre), false, 'autre n° : la cliente l\'a renvoyé');
    assert.equal(colisRevenuNonRemis([{ ...r, annonceLe: new Date('2026-12-02T00:00:00Z') }], aller('10000001', 90), livre), false, 'remis, puis renvoyé');
    assert.equal(colisRevenuNonRemis([r], aller('10000001', 90), null), false, 'livré, date inconnue');
    for (const etatCode of [200, 210, null]) assert.equal(colisRevenuNonRemis([{ ...r, etatCode }], aller('10000001'), null), false, `retour ${etatCode}`);
    assert.equal(colisRevenuNonRemis([{ ...r, numeroSuivi: null }], aller(null), null), false);
    assert.equal(colisRevenuNonRemis([r, r], aller('10000001'), null), false);
    assert.equal(colisRevenuNonRemis([r], [...aller('10000001'), ...aller('10000003')], null), false, 'renvoi ou second colis');
    assert.equal(colisRevenuNonRemis([], aller('10000001'), null), false);
  });
  it('commande : France, même adresse e-mail, rien de déjà fait', () => {
    const c = { annulee: false, remboursement: false, retourExistant: false, articleRembourse: false, pays: 'FR', emailIdentique: true };
    assert.equal(commandeAReexpedier(c), true);
    for (const p of [{ pays: 'BE' }, { pays: null }, { annulee: true }, { remboursement: true }, { retourExistant: true }, { articleRembourse: true }, { renvoi: true }, { emailIdentique: false }]) {
      assert.equal(commandeAReexpedier({ ...c, ...p }), false, JSON.stringify(p));
    }
    assert.equal(commandeAReexpedier(undefined), false);
  });
  it('message : le non-retrait et rien d\'autre', () => {
    const lu = (texte: string, p: { intention?: string; mixed?: boolean; pieces?: number; levees?: string[] } = {}) => {
      const x = { intention: p.intention ?? 'point_relais', mixed: p.mixed ?? false, instructionDetectee: false };
      return ditSeulementNonRetire({ A: x, B: x, piecesJointes: p.pieces ?? 0 } as unknown as Entree, texte, p.levees ?? []);
    };
    const OUI = 'Bonjour, ma commande 28746 a été renvoyée à l\'expéditeur, je n\'ai pas pu récupérer le colis à temps. Pourriez-vous me renvoyer cette commande ? Merci.';
    assert.equal(lu(OUI), true);
    assert.equal(lu('Bonjour, je n\'ai pas eu le temps d\'aller le chercher au point relais, comment faire ? Merci'), true);
    for (const [t, p] of [
      ['Bonjour, mon colis a été renvoyé à l\'expéditeur, je souhaite être remboursée. Merci', {}],
      ['Bonjour, mon colis a été renvoyé à l\'expéditeur, pouvez-vous l\'envoyer à une autre adresse ? Merci', {}],
      ['Bonjour, où est mon colis ? Merci de votre réponse.', {}],
      [OUI, { mixed: true }], [OUI, { pieces: 1 }], [OUI, { intention: 'retractation' }], [OUI, { levees: ['plainte'] }],
    ] as const) assert.equal(lu(t, p as never), false, `${t} ${JSON.stringify(p)}`);
    // Relecture du 2026-12-29 : T181 dit « pas retiré à temps » et fait payer la réexpédition ; jamais à une cliente qui dit que ce n'est pas de son fait.
    for (const t of [
      'Bonjour, mon colis a été renvoyé à l\'expéditeur alors que je n\'ai jamais reçu de notification. Pouvez-vous me le renvoyer ?',
      'Bonjour, mon colis a été renvoyé à l\'expéditeur, je n\'ai pas été prévenue. Pouvez-vous me le renvoyer ?',
      'Bonjour, mon colis est retourné à l\'expéditeur, le point relais était fermé toute la semaine.',
      'Bonjour, mon colis a été renvoyé à l\'expéditeur car il était endommagé, que faire ?',
      'Bonjour, le point relais m\'a refusé le colis, il est renvoyé à l\'expéditeur, ce n\'est pas de ma faute.',
      'Bonjour, mon colis a été renvoyé à l\'expéditeur au bout de deux jours seulement, je n\'ai pas pu le récupérer.',
      'Bonjour, mon colis a été renvoyé à l\'expéditeur suite à une erreur du transporteur.',
      'Bonjour, mon colis a été renvoyé à l\'expéditeur, le point relais était complet.',
    ]) assert.equal(lu(t), false, t);
  });
});

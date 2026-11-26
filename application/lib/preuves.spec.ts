// Écran Preuves (lib/preuves.ts) : le fichier suivi docs/preuves/rejeu-ref20.json est cohérent avec lui-même et se lit en mots. Le vrai fichier, pas
// une copie : une mesure modifiée à la main qui ne tient plus fait échouer ce test.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import figee from '../../docs/preuves/rejeu-ref20.json' with { type: 'json' };
import {
  PHRASE_PORTEE, VERDICTS_PREUVES, compteDe, motDuFlux, compteVerdict, dateFigee, mentionFigee, motDeCause, motDuVerdict, tableauParFlux,
} from './preuves.ts';
import type { RejeuFige } from './preuves.ts';

const mesure: RejeuFige = figee;
const somme = (l: { n: number }[]) => l.reduce((s, x) => s + x.n, 0);

describe('mesure figée ref20', () => {
  it('population : 130 fils de mesure, 37 de contrôle', () => {
    assert.equal(compteDe(mesure, 'mesure'), 130);
    assert.equal(compteDe(mesure, 'controle'), 37);
  });
  it('les verdicts couvrent les fils de mesure, un mot par verdict, rien d\'oublié', () => {
    assert.equal(somme(mesure.verdicts), compteDe(mesure, 'mesure'));
    assert.deepEqual(mesure.verdicts.map((v) => v.verdict).sort(), VERDICTS_PREUVES.map((v) => v.cle).sort());
    assert.deepEqual(VERDICTS_PREUVES.map((v) => compteVerdict(mesure, v.cle)).reduce((a, b) => a + b, 0), 130);
  });
  it('par flux et causes retombent sur les verdicts', () => {
    for (const v of mesure.verdicts) {
      assert.equal(somme(mesure.par_flux.filter((l) => l.verdict === v.verdict)), v.n, `par flux : ${v.verdict}`);
      // Un fil vert n'a pas de cause de rupture : seuls les autres verdicts en portent.
      assert.equal(somme(mesure.causes.filter((l) => l.verdict === v.verdict)), v.verdict === 'vert' ? 0 : v.n, `causes : ${v.verdict}`);
    }
    assert.equal(somme(tableauParFlux(mesure).map((l) => ({ n: l.total }))), 130);
  });
  it('le fichier ne porte que des comptes : aucun texte ni identifiant de cliente', () => {
    const brut = readFileSync(new URL('../../docs/preuves/rejeu-ref20.json', import.meta.url), 'utf8');
    assert.doesNotMatch(brut, /@|[0-9a-f]{16,}|\+33|https?:/i);
  });
});

describe('mise en mots', () => {
  it('verdicts en mots exacts', () => {
    const mots = Object.fromEntries(VERDICTS_PREUVES.map((v) => [v.cle, v.mot]));
    assert.deepEqual(mots, {
      vert: 'répond comme l’équipe', ecart: 'répond en partie, à personnaliser', rouge: 'répond autrement', bloque: 'laissé à l’équipe',
      mis_de_cote: 'fermé exprès', non_mesurable: 'non mesurable', non_joue: 'non joué',
    });
    assert.equal(motDuVerdict('inconnu'), 'inconnu');
  });
  it('mention figée et phrase de portée', () => {
    assert.equal(mentionFigee(mesure), 'Mesure figée du 26 novembre 2026, non rejouée.');
    assert.equal(PHRASE_PORTEE, 'Cette mesure porte surtout sur les demandes hors des quatre flux du cadrage.');
    assert.equal(dateFigee('2026-12-01'), '1er décembre 2026');
    assert.equal(dateFigee('pas une date'), 'pas une date');
    assert.equal(dateFigee('2026-13-01'), '2026-13-01');
  });
  it('tableau par flux : les plus nombreux d\'abord, flux_4 présent, comptes par verdict', () => {
    const t = tableauParFlux(mesure);
    assert.ok(t.length >= 2);
    for (let i = 1; i < t.length; i++) assert.ok(t[i - 1]!.total >= t[i]!.total);
    assert.deepEqual(t.find((l) => l.flux === 'flux_4')?.parVerdict, { mis_de_cote: 1 });
    assert.equal(t.filter((l) => ['flux_1', 'flux_2', 'flux_3'].includes(l.flux)).length, 0);
  });
  it('flux en mots : flux_1 à flux_4 nommés, jamais « Flux 4 »', () => {
    assert.deepEqual(['flux_1', 'flux_2', 'flux_3', 'flux_4'].map(motDuFlux), ['Suivi de colis', 'Rétractation', 'Erreur de produit', 'Livré non reçu']);
    assert.equal(motDuFlux('question_produit'), 'Question produit');
    assert.equal(motDuFlux('sans_flux'), 'Sans flux');
  });
  it('causes en mots, un code inconnu n\'est pas deviné', () => {
    assert.equal(motDeCause('chemin_different'), 'Même but, autre chemin');
    assert.equal(motDeCause('aucune'), 'Cause non relevée');
    assert.equal(motDeCause('toString'), 'Cause non relevée');
    for (const c of mesure.causes.filter((x) => x.cause !== 'aucune')) assert.notEqual(motDeCause(c.cause), 'Cause non relevée', c.cause);
  });
});

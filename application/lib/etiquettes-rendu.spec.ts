// Étiquettes par sujet (ETIQUETTES-1215, décision de Simon du 2026-12-15, 12 h 33) : sur la page Réglages, une rangée par sujet, l'état et un bouton
// confirmé par autre position, pour toute l'équipe ; la santé n'offre jamais « Le service répond » ; le magasin accepte chaque geste de l'équipe.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { champ, decoder, formulaires, rangee, rendre } from './reglages-vue-fixture.ts';
import { sensDuChangement, validerReglage } from '../../store/reglages.ts';

const valeursPostees = (html: string, ancre: string): string[] =>
  formulaires(rangee(html, ancre)).filter((f) => champ(f, 'a') === ancre).map((f) => champ(f, 'valeur') ?? '').sort();

describe('Réglages : qui répond, par sujet', () => {
  it('défaut : « Le service répond » ; l’équipe peut choisir « À valider » ou « L’équipe garde »', async () => {
    const html = await rendre('equipe', {});
    const r = decoder(rangee(html, 'etiquette-suivi-colis'));
    assert.match(r, /Suivi de colis/);
    assert.match(r, /Le service répond/);
    assert.deepEqual(valeursPostees(html, 'etiquette-suivi-colis'), ['a_valider', 'equipe']);
    for (const v of valeursPostees(html, 'etiquette-suivi-colis')) {
      assert.equal(sensDuChangement('etiquette_suivi_colis', null, v), 'arret', 'permis à l’équipe');
      assert.equal(validerReglage('etiquette_suivi_colis', v), v);
    }
  });
  it('position posée : l’état la dit, la phrase l’explique, l’équipe peut revenir au service', async () => {
    const html = await rendre('equipe', { etiquette_facture: 'a_valider' });
    const r = decoder(rangee(html, 'etiquette-facture'));
    assert.match(r, /À valider/);
    assert.match(r, /rien ne part sans le clic d’une personne de l’équipe/);
    assert.deepEqual(valeursPostees(html, 'etiquette-facture'), ['equipe', 'service']);
  });
  it('santé : absente, l’équipe garde ; jamais de bouton « Le service répond »', async () => {
    for (const role of ['equipe', 'admin'] as const) {
      const html = await rendre(role, {});
      const r = decoder(rangee(html, 'etiquette-sante'));
      assert.match(r, /Santé/);
      assert.match(r, /L’équipe garde/);
      assert.match(r, /La santé ne part jamais seule/);
      assert.deepEqual(valeursPostees(html, 'etiquette-sante'), ['a_valider']);
    }
    assert.deepEqual(valeursPostees(await rendre('equipe', { etiquette_sante: 'a_valider' }), 'etiquette-sante'), ['equipe']);
  });
  it('valeur illisible : l’équipe ne voit aucun bouton (le magasin réserve le changement à l’administration)', async () => {
    const html = await rendre('equipe', { etiquette_retractation: 'zzz' });
    assert.deepEqual(valeursPostees(html, 'etiquette-retractation'), []);
    assert.deepEqual(valeursPostees(await rendre('admin', { etiquette_retractation: 'zzz' }), 'etiquette-retractation'), ['a_valider', 'equipe', 'service']);
  });
});

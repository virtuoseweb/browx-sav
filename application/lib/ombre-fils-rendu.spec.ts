// Rangée « conversations rejouées par passage » de la mesure d'ombre (ombre_fils_par_passage, store/ombre-fils.ts), portée sur la page Réglages
// refaite : dans l'administration repliée de Simon seulement, valeur en vigueur (départ marqué « par défaut ») proposée dans le champ, bornes du
// magasin, aide tirée des constantes (valeur habituelle, plafond, appels d'IA par conversation). Le droit et les bornes restent jugés par le magasin.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { champ, decoder, formulaires, rangee, rendre, typo } from './reglages-vue-fixture.ts';
import { CLE_FILS_REJOUES, OMBRE_FILS_DEPART, OMBRE_FILS_MAX, OMBRE_FILS_MIN, SIMULATIONS_PAR_FIL } from '../../store/ombre-fils.ts';
import { LIBELLE_OMBRE_FILS } from './journal-reglages.ts';

const ANCRE = 'conversations-rejouees';
const rang = async (brute: string | null): Promise<string> =>
  decoder(rangee(await rendre('admin', brute === null ? {} : { [CLE_FILS_REJOUES]: brute }), ANCRE));
const nombre = (html: string): string => /<input [^>]*type="number"[^>]*>/.exec(html)?.[0] ?? '';

describe('rangée « conversations rejouées par passage »', () => {
  it('jamais posé : la valeur de départ est la valeur en vigueur, affichée et proposée dans le champ, marquée « par défaut »', async () => {
    const html = await rang(null);
    assert.match(html, new RegExp(`${OMBRE_FILS_DEPART} conversations</span><span class="caption secondaire">\\(par défaut\\)`));
    assert.ok(nombre(html).includes(`value="${OMBRE_FILS_DEPART}"`));
  });

  it('posé à 70 : 70 affiché et proposé, plus de « par défaut » ; une seule conversation au singulier', async () => {
    const html = await rang('70');
    assert.match(html, /70 conversations</);
    assert.doesNotMatch(html, /par défaut/);
    assert.ok(nombre(html).includes('value="70"'));
    assert.match(await rang('1'), /1 conversation</);
  });

  it('formulaire : ancre cachée, nombre borné par le magasin et obligatoire, confirme=oui, un seul envoi', async () => {
    const [f, ...autres] = formulaires(await rang(null));
    assert.equal(autres.length, 0);
    assert.equal(champ(f!, 'a'), ANCRE);
    assert.equal(champ(f!, 'confirme'), 'oui');
    for (const a of [`min="${OMBRE_FILS_MIN}"`, `max="${OMBRE_FILS_MAX}"`, 'required', 'name="valeur"']) assert.ok(nombre(f!).includes(a), a);
    assert.equal(f!.split('type="submit"').length - 1, 1);
  });

  it('libellé clair et aide : valeur habituelle, monter jusqu’au plafond puis remettre, coût en appels d’IA par conversation', async () => {
    const html = await rang(null);
    assert.ok(html.includes(LIBELLE_OMBRE_FILS));
    assert.ok(html.includes(typo(`Valeur habituelle : ${OMBRE_FILS_DEPART}.`)));
    assert.ok(html.includes(`la monter (jusqu’à ${OMBRE_FILS_MAX}) pour tout rejouer, puis la remettre à ${OMBRE_FILS_DEPART}`));
    assert.ok(html.includes(`environ ${SIMULATIONS_PAR_FIL} appels d’IA`));
  });

  it('valeur illisible en base : dite, aucune valeur supposée dans le champ', async () => {
    const html = await rang('plein');
    assert.match(html, /etat-echec/);
    assert.doesNotMatch(nombre(html), /value=/);
  });

  it('branchement : dans l’administration repliée de Simon seulement, une fois ; jamais dans la vue de l’équipe', async () => {
    const admin = await rendre('admin', {});
    assert.equal(admin.split(`data-r="${ANCRE}"`).length - 1, 1);
    assert.ok(admin.indexOf(`data-r="${ANCRE}"`) > admin.indexOf('class="carte rg-admin"'));
    const equipe = await rendre('equipe', {});
    assert.equal(rangee(equipe, ANCRE), '');
    assert.ok(!equipe.includes(LIBELLE_OMBRE_FILS));
  });
});

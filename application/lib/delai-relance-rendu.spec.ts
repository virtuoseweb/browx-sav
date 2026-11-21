// REGLAGES-DELAIS-ECRAN (lot 3), porté sur la page Réglages refaite (conception `h12/reglages-h13.md`) : la rangée « délai avant la relance de la
// cliente » (section Textes et délais) rendue par la vue pure : valeur en vigueur (défaut 4 du registre marqué), bornes 1 à 30, confirmation,
// phrase « une seule fois » qui renvoie au réglage de la relance (revue de l'intégration, constat 15) ; réglable par toute l'équipe (H9) ; l'interrupteur des échéances reste à l'administration.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { champ, decoder, formulaires, rangee, rendre } from './reglages-vue-fixture.ts';
import { CLE_DELAI_RELANCE, valeurEffective } from '../../store/reglages.ts';

const ANCRE = 'relance';
const rang = async (role: 'equipe' | 'admin', brute: string | null): Promise<string> =>
  decoder(rangee(await rendre(role, brute === null ? {} : { [CLE_DELAI_RELANCE]: brute }), ANCRE));
const nombre = (html: string): string => /<input [^>]*type="number"[^>]*>/.exec(html)?.[0] ?? '';

describe('rangée « délai avant la relance de la cliente » (REGLAGES-DELAIS-ECRAN)', () => {
  it('jamais posé : 4 jours ouvrés, marqué « par défaut », proposé dans le champ ; posé à 1 : singulier, plus de « par défaut »', async () => {
    const html = await rang('equipe', null);
    assert.match(html, /4 jours ouvrés<\/span><span class="caption secondaire">\(par défaut\)/);
    assert.ok(nombre(html).includes('value="4"'));
    const un = await rang('equipe', '1');
    assert.match(un, /1 jour ouvré</);
    assert.doesNotMatch(un, /par défaut/);
  });

  it('formulaire : ancre cachée (jamais la clé), nombre de 1 à 30 obligatoire, confirmation, bouton ; phrase « une seule fois », renvoi à la relance unique', async () => {
    const html = await rang('equipe', null);
    const [f, ...autres] = formulaires(html);
    assert.equal(autres.length, 0);
    assert.equal(champ(f!, 'a'), ANCRE);
    assert.doesNotMatch(html, new RegExp(CLE_DELAI_RELANCE));
    for (const a of ['min="1"', 'max="30"', 'required', 'name="valeur"']) assert.ok(nombre(f!).includes(a), a);
    assert.equal(champ(f!, 'confirme'), 'oui');
    assert.match(html, /<summary class="bouton bouton-secondaire"><span class="rg-geste-ferme">Changer<\/span>/);
    assert.match(f!, /<button type="submit"[^>]*>Enregistrer<\/button>/);
    assert.match(html, /une seule fois/);
    assert.match(html, /La relance elle-même est le réglage «\sRelance unique de la cliente\s»/);
    assert.doesNotMatch(html, /rien ne part/);
  });

  it('valeur invalide en base (revue adverse du lot 3) : la vraie lecture applique le défaut, la page dit « par défaut », jamais une valeur réglée', async () => {
    for (const brute of ['abc', '99', '04']) {
      assert.equal(valeurEffective(CLE_DELAI_RELANCE, brute), '4');
      assert.match(await rang('equipe', brute), /4 jours ouvrés<\/span><span class="caption secondaire">\(par défaut\)/, brute);
    }
  });

  it('rendue une fois pour chaque rôle, dans la section Textes et délais, avec un seul formulaire', async () => {
    for (const role of ['equipe', 'admin'] as const) {
      const page = await rendre(role, {});
      assert.equal(page.split(`data-r="${ANCRE}"`).length - 1, 1, role);
      const textes = page.indexOf('id="textes"');
      assert.ok(textes > 0 && page.indexOf(`data-r="${ANCRE}"`) > textes, role);
      assert.equal(formulaires(rangee(page, ANCRE)).length, 1, role);
    }
  });

  it('échéances : rangée de l’administration seule (absente de la vue de l’équipe, présente chez Simon)', async () => {
    assert.equal(rangee(await rendre('equipe', {}), 'relances-jouees'), '');
    const admin = await rendre('admin', {});
    assert.ok(admin.indexOf('data-r="relances-jouees"') > admin.indexOf('class="carte rg-admin"'));
  });
});

// Un seul nom pour l'écran des campagnes de l'Espace Simon (docs/ux-equipe.md §3.9) : menu, titre, onglet du navigateur, fil d'Ariane et lien
// de la liste des dossiers disent tous NOM_CAMPAGNES. « Relances » reste le nom de l'entrée de Mes chiffres (marketing), sans rapport.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { NOM_CAMPAGNES } from './noms-ecrans.ts';
import { ESPACE_SIMON, menuDe } from './role.ts';

const lire = (chemin: string) => readFileSync(new URL(chemin, import.meta.url), 'utf8');
const APP = '../app/(app)/';
const sansCommentaires = (s: string) => s.replace(/\/\/.*$/gm, '');

describe('nom unique de l\'écran des campagnes', () => {
  it('le nom est « Campagnes SAV » et c\'est le libellé de l\'entrée du menu', () => {
    assert.equal(NOM_CAMPAGNES, 'Campagnes SAV');
    assert.equal(ESPACE_SIMON.entrees.find((e) => e.href === '/campagnes')?.libelle, NOM_CAMPAGNES);
  });
  it('titre de la page et onglet du navigateur', () => {
    const page = sansCommentaires(lire(`${APP}campagnes/page.tsx`));
    assert.match(page, /titre=\{NOM_CAMPAGNES\}/);
    assert.match(page, /export const metadata = \{ title: `\$\{NOM_CAMPAGNES\} · SAV Brow\.X` \}/);
  });
  it('fil d\'Ariane des deux sous-pages', () => {
    for (const f of ['campagnes/nouvelle/page.tsx', 'campagnes/[id]/page.tsx']) {
      assert.match(lire(`${APP}${f}`), /ariane=\{\[\{ href: '\/campagnes', libelle: NOM_CAMPAGNES \}\]\}/, f);
    }
  });
  it('lien de la liste des dossiers (bloc technique)', () => {
    assert.match(lire(`${APP}dossiers/(liste)/page.tsx`), /<Link href="\/campagnes">\{NOM_CAMPAGNES\}<\/Link>/);
  });
  it('aucun autre nom en dur pour cet écran dans les pages ni le menu', () => {
    const fichiers = (readdirSync(new URL(APP, import.meta.url), { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f)).map((f) => `${APP}${f}`);
    fichiers.push('./role.ts');
    for (const f of fichiers) {
      const s = sansCommentaires(lire(f));
      assert.doesNotMatch(s, /Relances SAV/, f);
      assert.doesNotMatch(s, /libelle: 'Campagnes'/, f);
      assert.doesNotMatch(s, /titre="Campagnes"/, f);
      assert.doesNotMatch(s, /title: 'Campagnes ·/, f);
    }
  });
  it('les documents de conception disent le même nom', () => {
    for (const d of ['../../docs/ux-equipe.md', '../../docs/design.md']) assert.doesNotMatch(lire(d), /Relances SAV/, d);
    assert.match(lire('../../docs/ux-equipe.md'), /Campagnes SAV `\/campagnes`/);
  });
  it('design.md liste les entrées de l\'équipe telles que le menu les affiche, et ux-equipe.md décrit le layout au présent', () => {
    const design = lire('../../docs/design.md').replace(/\s+/g, ' ').replace(/’/g, "'");
    const menu = design.slice(design.indexOf('**Équipe** :'), design.indexOf('**Administration** :'));
    assert.ok(menu.length > 20);
    const liste = menuDe('equipe')[0]!.entrees.map((e) => e.libelle.replace(/’/g, "'")).join(', ');
    assert.ok(menu.includes(`(${liste})`), liste);
    assert.doesNotMatch(lire('../../docs/ux-equipe.md'), /constante sans filtre/);
  });
});

// Teintes des graphiques (lot G) : les jetons sont lus de app/globals.css (rien n'est recopié), les rapports de contraste WCAG sont calculés ici.
// 3:1 pour une marque contre le fond, 4,5:1 pour un texte contre son fond (paliers de la carte de chaleur compris). La rampe est un seul vert
// (habillage Brow.X du 2026-12-19 : vert d'action et bordeaux de marque remplacent le bleu des liens ; seuils de contraste inchangés).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { FOND_PETITE, RAMPE_CHALEUR, TEINTES, TEXTE_PETITE, teinteChaleur } from './couleurs.ts';

const css = readFileSync(new URL('../../app/globals.css', import.meta.url), 'utf8');
const feuille = readFileSync(new URL('../../components/graphiques/graphiques.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const jetons = new Map<string, string>();
for (const m of css.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) if (!jetons.has(m[1]!)) jetons.set(m[1]!, m[2]!.toLowerCase());

const hex = (v: string): string => {
  const m = /^var\(--([a-z0-9-]+)\)$/.exec(v);
  if (m) {
    const h = jetons.get(m[1]!);
    assert.ok(h, `jeton --${m[1]} absent de globals.css`);
    return h;
  }
  assert.match(v, /^#[0-9a-f]{6}$/i);
  return v.toLowerCase();
};
const lin = (c: number): number => { const x = c / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
const lum = (h: string): number => { const n = parseInt(h.slice(1), 16); return 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255); };
const contraste = (a: string, b: string): number => { const x = lum(hex(a)); const y = lum(hex(b)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

describe('jetons', () => {
  it('chaque teinte est un jeton existant de globals.css', () => {
    for (const v of Object.values(TEINTES)) hex(v);
    assert.equal(hex(TEINTES.courante), hex('var(--action)'), 'la série courante est le vert d\'action de l\'habillage');
  });
});

describe('contraste des marques et des textes', () => {
  it('marques : série courante et référence contre --canvas, 3:1 au moins', () => {
    assert.ok(contraste(TEINTES.courante, 'var(--canvas)') >= 3, String(contraste(TEINTES.courante, 'var(--canvas)')));
    assert.ok(contraste(TEINTES.reference, 'var(--canvas)') >= 3, String(contraste(TEINTES.reference, 'var(--canvas)')));
  });
  it('ligne de lecture : la feuille graphiques.css trace la grille (.graph-grille) et la base (.graph-base) avec des jetons à 3:1 au moins contre --canvas', () => {
    for (const classe of ['graph-grille', 'graph-base']) {
      const regle = new RegExp(`\\.${classe}\\s*\\{([^}]*)\\}`).exec(feuille);
      assert.ok(regle, `règle .${classe} absente de graphiques.css`);
      const trait = /stroke:\s*(var\(--[a-z0-9-]+\))/.exec(regle[1]!);
      assert.ok(trait, `.${classe} sans jeton de trait`);
      assert.ok(contraste(trait[1]!, 'var(--canvas)') >= 3, `.${classe} en ${trait[1]} : ${contraste(trait[1]!, 'var(--canvas)')}`);
    }
  });
  it('TEINTES.grille est le jeton réellement utilisé par la feuille pour la grille', () => {
    const regle = /\.graph-grille\s*\{([^}]*)\}/.exec(feuille)!;
    assert.ok(regle[1]!.includes(`stroke: ${TEINTES.grille}`), TEINTES.grille);
  });
  it('textes : encre, corps et alerte contre le fond, 4,5:1 au moins', () => {
    for (const t of [TEINTES.texte, TEINTES.texteSecondaire, TEINTES.alerte]) assert.ok(contraste(t, 'var(--canvas)') >= 4.5, t);
  });
  it('la teinte courante et la référence se distinguent aussi sans motif (rapport WCAG ≥ 1,2)', () => {
    const r = contraste(TEINTES.courante, TEINTES.reference);
    assert.ok(r >= 1.2, `rapport ${r}`);
  });
  it('chaque palier de la rampe : le texte choisi atteint 4,5:1 contre le fond du palier', () => {
    for (let p = 0; p < RAMPE_CHALEUR.length; p += 1) {
      const t = teinteChaleur((p + 0.5) / RAMPE_CHALEUR.length, 1)!;
      assert.equal(t.palier, p);
      assert.ok(contraste(t.texte, t.fond) >= 4.5, `palier ${p} : ${contraste(t.texte, t.fond)}`);
    }
  });
  it('cellule de petite cohorte : texte du corps sur gris neutre, 4,5:1 au moins', () => {
    assert.ok(contraste(TEXTE_PETITE, FOND_PETITE) >= 4.5);
  });
  it('la rampe : palier le plus clair à 2:1 au moins contre le fond (marque visible), du clair au foncé', () => {
    assert.ok(contraste(RAMPE_CHALEUR[0]!, 'var(--canvas)') >= 2);
    for (let i = 1; i < RAMPE_CHALEUR.length; i += 1) assert.ok(lum(RAMPE_CHALEUR[i]!) < lum(RAMPE_CHALEUR[i - 1]!), `palier ${i} pas plus foncé`);
  });
  it('un seul vert : teinte HSL des cinq paliers à moins de 6 degrés les unes des autres, proche de celle du vert d\'action', () => {
    const teinte = (h: string): number => {
      const n = parseInt(h.slice(1), 16);
      const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((x) => x / 255) as [number, number, number];
      const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); const d = mx - mn;
      const t = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      return ((t * 60) + 360) % 360;
    };
    const ts = RAMPE_CHALEUR.map(teinte);
    assert.ok(Math.max(...ts) - Math.min(...ts) < 6, ts.join(','));
    // Était « bleu » (200 à 230) avant l'habillage Brow.X ; le vert d'action (--action) est à 110,6.
    assert.ok(ts.every((t) => t > 95 && t < 125), 'vert');
  });
});

describe('teinteChaleur', () => {
  it('null : pas de palier (cellule hachurée)', () => assert.equal(teinteChaleur(null, 1), null));
  it('palier croissant avec la part ; plafonné ; part nulle ou max nul : palier 0', () => {
    assert.equal(teinteChaleur(0, 1)!.palier, 0);
    assert.equal(teinteChaleur(0.19, 1)!.palier, 0);
    assert.equal(teinteChaleur(0.2, 1)!.palier, 1);
    assert.equal(teinteChaleur(0.99, 1)!.palier, 4);
    assert.equal(teinteChaleur(1, 1)!.palier, 4);
    assert.equal(teinteChaleur(5, 1)!.palier, 4);
    assert.equal(teinteChaleur(0.5, 0)!.palier, 0);
  });
  it('fond clair : texte encre ; fond foncé : texte blanc (jamais l’inverse)', () => {
    assert.equal(teinteChaleur(0.01, 1)!.texte, 'var(--ink)');
    assert.equal(teinteChaleur(0.5, 1)!.texte, 'var(--ink)');
    assert.equal(teinteChaleur(0.7, 1)!.texte, 'var(--on-ink)');
    assert.equal(teinteChaleur(1, 1)!.texte, 'var(--on-ink)');
  });
});

describe('séries distinctes', () => {
  it('la référence ne reprend jamais la teinte de la courante', () => {
    assert.notEqual(TEINTES.reference, TEINTES.courante);
    assert.notEqual(hex(TEINTES.reference), hex(TEINTES.courante));
  });
});

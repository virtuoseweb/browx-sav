// Cibles tactiles (lot cibles44, suivi A2-NAVIGATEUR ; docs/design.md §8 : « cibles tactiles de 44 px au moins » sous 600 px).
// Garde versionnée, sans navigateur ni base : les feuilles de app/ et components/ sont lues telles quelles, les éléments d'action des quatre écrans de
// l'équipe (liste des demandes, demande, vue cliente, Réglages) sont relevés dans le source (AST TypeScript), et chacun doit être couvert par une règle
// du téléphone. La mesure en pixels est celle du parcours navigateur du lot (captures de nav-v5) ; cette spec garde la règle, pas la géométrie.
// Mutants attendus (chacun fait échouer ce fichier) : jeton `--cible-tactile` à 40px ; règle commune retirée de globals.css ou privée de `.champ` ;
// règle locale d'une classe d'action retirée (`.rg-lien` par exemple) ; littéral `44px` réintroduit dans une feuille ; `min-height: 32px` ajouté sur un lien ou un bouton sous 600 px.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import ts from 'typescript';

const RACINE = fileURLToPath(new URL('..', import.meta.url));
const CIBLE_PX = 44;

// ---- Feuilles de style -------------------------------------------------------------------------------------------------------------------------------

interface Regle { selecteur: string; decls: Map<string, string>; media: string }

function decouper(texte: string, sep: string): string[] {
  const out: string[] = [];
  let prof = 0;
  let debut = 0;
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i];
    if (c === '(' || c === '[') prof++;
    else if (c === ')' || c === ']') prof--;
    else if (c === sep && prof === 0) { out.push(texte.slice(debut, i)); debut = i + 1; }
  }
  out.push(texte.slice(debut));
  return out.map((s) => s.trim()).filter((s) => s !== '');
}

export function lireRegles(css: string, media = ''): Regle[] {
  const sans = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const regles: Regle[] = [];
  let i = 0;
  while (i < sans.length) {
    const ouvre = sans.indexOf('{', i);
    if (ouvre === -1) break;
    let prof = 1;
    let j = ouvre + 1;
    while (j < sans.length && prof > 0) { if (sans[j] === '{') prof++; else if (sans[j] === '}') prof--; j++; }
    const prelude = sans.slice(i, ouvre).trim();
    const corps = sans.slice(ouvre + 1, j - 1);
    if (prelude.startsWith('@media') || prelude.startsWith('@supports')) {
      regles.push(...lireRegles(corps, [media, prelude.replace(/^@(media|supports)\s*/, '')].filter((x) => x !== '').join(' and ')));
    } else if (!prelude.startsWith('@')) {
      const decls = new Map<string, string>();
      for (const d of decouper(corps, ';')) {
        const k = d.indexOf(':');
        if (k > 0) decls.set(d.slice(0, k).trim(), d.slice(k + 1).trim());
      }
      regles.push({ selecteur: prelude, decls, media });
    }
    i = j;
  }
  return regles;
}

// Une condition de largeur s'applique à 375 px : `max-width` d'au moins 375 px et aucun `min-width` au-dessus (une règle « téléphone » vaut sous 600 px).
export function vaut375(media: string): boolean {
  if (!/max-width:\s*\d+px/.test(media) || /prefers-|print/.test(media)) return false;
  const mins = [...media.matchAll(/min-width:\s*(\d+)px/g)].map((m) => Number(m[1]));
  const maxs = [...media.matchAll(/max-width:\s*(\d+)px/g)].map((m) => Number(m[1]));
  return mins.every((n) => n <= 375) && maxs.every((n) => n >= 375);
}

// `seul` : le sélecteur ne porte aucun ancêtre (hors `.contenu`), donc la règle vaut pour tout élément de cette balise ou de ces classes.
interface Cible { classes: Set<string>; elements: Set<string>; seul: boolean }
function derniereCompose(sel: string): string {
  let prof = 0;
  let debut = 0;
  for (let i = 0; i < sel.length; i++) {
    const c = sel[i];
    if (c === '(' || c === '[') prof++;
    else if (c === ')' || c === ']') prof--;
    else if (prof === 0 && (c === ' ' || c === '>' || c === '+' || c === '~')) debut = i + 1;
  }
  return sel.slice(debut).trim();
}
// Classes et éléments visés par le dernier composé de chaque sélecteur ; `:where(...)` et `:is(...)` sont dépliés ; pseudo-éléments ignorés.
export function cibles(liste: string, seulParent = true): Cible[] {
  return decouper(liste, ',').flatMap((sel) => {
    const dernier = derniereCompose(sel);
    const seul = seulParent && dernier === sel.replace(/^\.contenu\s+/, '');
    const plie = /^:(where|is)\((.*)\)$/.exec(dernier);
    if (plie) return cibles(plie[2]!, seul);
    const nu = dernier.replace(/:not\([^)]*\)|::?[a-z-]+(\([^)]*\))?/g, '');
    return [{ classes: new Set([...nu.matchAll(/\.([\w-]+)/g)].map((m) => m[1]!)), elements: new Set([...nu.matchAll(/(?:^|[^\w.#-])([a-z][a-z0-9]*)/g)].map((m) => m[1]!).slice(0, 1)), seul }];
  });
}

const px = (v: string | undefined): number | null => {
  if (v === undefined) return null;
  if (v === 'var(--cible-tactile)') return CIBLE_PX;
  const m = /^(\d+(?:\.\d+)?)px$/.exec(v);
  return m ? Number(m[1]) : v === '0' ? 0 : null;
};

function feuilles(dossier: string, sortie: string[] = []): string[] {
  for (const nom of readdirSync(dossier)) {
    const chemin = join(dossier, nom);
    if (nom === 'node_modules' || nom === '.next') continue;
    if (statSync(chemin).isDirectory()) feuilles(chemin, sortie);
    else if (nom.endsWith('.css')) sortie.push(chemin);
  }
  return sortie;
}
const FEUILLES = [...feuilles(join(RACINE, 'app')), ...feuilles(join(RACINE, 'components'))].sort();
const GLOBALE = join(RACINE, 'app', 'globals.css');
const REGLES = FEUILLES.flatMap((f) => lireRegles(readFileSync(f, 'utf8')).map((r) => ({ ...r, feuille: f })));
const TELEPHONE = REGLES.filter((r) => vaut375(r.media));
// Pour la couverture : une règle sans media de 44 px au moins vaut aussi au téléphone.
const EFFECTIVES = REGLES.filter((r) => r.media === '' || vaut375(r.media));

// ---- Éléments d'action des quatre écrans -------------------------------------------------------------------------------------------------------------

const ECRANS = [
  'app/(app)/dossiers/(liste)/page.tsx',
  'app/(app)/dossiers/[id]/page.tsx',
  'app/(app)/clients/[empreinte]/page.tsx',
  'app/(app)/reglages/page.tsx',
];
const ACTIONS = new Set(['a', 'Link', 'button', 'BoutonAction', 'summary', 'select', 'textarea', 'input']);

// Fichiers .tsx de app/ et components/ atteints depuis les quatre pages par leurs imports relatifs.
function fichiersDesEcrans(): string[] {
  const vus = new Set<string>();
  const pile = ECRANS.map((e) => join(RACINE, e));
  while (pile.length > 0) {
    const f = pile.pop()!;
    if (vus.has(f) || !existsSync(f)) continue;
    vus.add(f);
    const source = readFileSync(f, 'utf8');
    for (const m of source.matchAll(/(?:from|import)\s+'(\.[^']+\.tsx?)'/g)) {
      const cible = resolve(dirname(f), m[1]!);
      if ((cible.startsWith(join(RACINE, 'app')) || cible.startsWith(join(RACINE, 'components'))) && cible.endsWith('.tsx')) pile.push(cible);
    }
  }
  return [...vus].sort();
}

// `dynamique` : className sans aucun littéral (le gabarit `BoutonAction` le reçoit de ses appelants, relevés eux aussi).
interface Action { fichier: string; balise: string; classes: string[]; type: string | null; dynamique: boolean }
function textes(n: ts.Node, sortie: string[]): void {
  if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) sortie.push(n.text);
  ts.forEachChild(n, (c) => textes(c, sortie));
}
export function actionsDe(fichier: string, source: string): Action[] {
  const sf = ts.createSourceFile(fichier, source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  const trouvees: Action[] = [];
  const visite = (n: ts.Node): void => {
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const balise = n.tagName.getText(sf);
      if (ACTIONS.has(balise)) {
        const morceaux: string[] = [];
        let type: string | null = null;
        let aClasse = false;
        for (const a of n.attributes.properties) {
          if (!ts.isJsxAttribute(a) || a.initializer === undefined) continue;
          const nom = a.name.getText(sf);
          if (nom === 'className') { aClasse = true; textes(a.initializer, morceaux); }
          if (nom === 'type') { const t: string[] = []; textes(a.initializer, t); type = t[0] ?? null; }
        }
        trouvees.push({ fichier, balise, classes: morceaux.flatMap((m) => m.split(/\s+/)).filter((c) => c !== ''), type, dynamique: aClasse && morceaux.length === 0 });
      }
    }
    ts.forEachChild(n, visite);
  };
  visite(sf);
  return trouvees;
}

// Éléments d'action à couvrir : ni les champs cachés, cases et boutons radio (leur étiquette porte la cible), ni les liens sans classe (liens du texte
// courant, en ligne : `min-height` n'y a pas d'effet, WCAG 2.5.8 les exempte), ni le lien étiré `fc-lien-carte` (sa cible est la carte, testée plus bas).
const EXEMPTES = new Set(['fc-lien-carte']);
// Classes de typographie seules : un lien qui n'en porte pas d'autre est un lien du texte courant (en ligne), comme un lien sans classe.
const TYPOGRAPHIE = new Set(['caption', 'code', 'secondaire', 'fort', 'mute', 'body-sm']);
function aCouvrir(a: Action): boolean {
  if (a.type !== null && ['hidden', 'checkbox', 'radio'].includes(a.type)) return false;
  if ((a.balise === 'a' || a.balise === 'Link') && a.classes.every((c) => TYPOGRAPHIE.has(c))) return false;
  if (a.classes.some((c) => EXEMPTES.has(c)) || a.dynamique) return false;
  return true;
}

// Un élément est couvert si une règle du téléphone donne au dernier composé d'une de ses classes (ou de sa balise) une hauteur minimale d'au moins 44 px.
function couvert(a: Action): boolean {
  const balise = a.balise === 'Link' ? 'a' : a.balise === 'BoutonAction' ? 'button' : a.balise;
  return EFFECTIVES.some((r) => {
    const h = Math.max(px(r.decls.get('min-height')) ?? 0, px(r.decls.get('height')) ?? 0);
    if (h < CIBLE_PX) return false;
    return cibles(r.selecteur).some((c) => a.classes.some((k) => c.classes.has(k)) || (c.classes.size === 0 && c.seul && c.elements.has(balise)));
  });
}

describe('cibles tactiles de 44 px sous 600 px (docs/design.md §8)', () => {
  it('le jeton --cible-tactile vaut 44 px dans :root de la feuille globale', () => {
    const globale = lireRegles(readFileSync(GLOBALE, 'utf8')).filter((r) => r.media === '' && r.selecteur === ':root');
    assert.ok(globale.length > 0, ':root absent de globals.css');
    assert.equal(globale.map((r) => r.decls.get('--cible-tactile')).find((v) => v !== undefined), '44px');
  });

  it('une règle commune du téléphone donne min-height: var(--cible-tactile) aux boutons, champs, onglets et résumés', () => {
    const commune = REGLES.filter((r) => r.feuille === GLOBALE && vaut375(r.media) && r.decls.get('min-height') === 'var(--cible-tactile)' && /^\.contenu\b/.test(r.selecteur));
    assert.ok(commune.length > 0, 'règle commune absente de globals.css (sous max-width, sur .contenu, au jeton)');
    const visees = commune.flatMap((r) => cibles(r.selecteur));
    for (const classe of ['bouton', 'onglet', 'champ', 'lien-bouton']) assert.ok(visees.some((c) => c.classes.has(classe)), `la règle commune ne vise pas .${classe}`);
    for (const balise of ['summary', 'select', 'input', 'textarea']) assert.ok(visees.some((c) => c.elements.has(balise)), `la règle commune ne vise pas ${balise}`);
  });

  it('chaque élément d\'action des quatre écrans est couvert par une règle du téléphone de 44 px au moins', () => {
    const fichiers = fichiersDesEcrans();
    for (const attendu of ['reglages/vue.tsx', 'components/crm.tsx', 'dossiers/[id]/vue-equipe.tsx']) assert.ok(fichiers.some((f) => f.endsWith(attendu)), `${attendu} absent des fichiers relevés`);
    const actions = fichiers.flatMap((f) => actionsDe(f, readFileSync(f, 'utf8')));
    assert.ok(actions.length > 40, `trop peu d'éléments d'action relevés : ${actions.length}`);
    const nonCouverts = actions.filter(aCouvrir).filter((a) => !couvert(a));
    assert.deepEqual(nonCouverts.map((a) => `${a.fichier.replace(RACINE, '')} <${a.balise} class="${a.classes.join(' ')}">`), []);
  });

  it('aucune règle du téléphone ne rétrécit un lien, un bouton ou un champ sous 44 px (hors lien étiré et cases)', () => {
    const petits = TELEPHONE.flatMap((r) => {
      const fautifs = ['min-height', 'height'].filter((p) => { const v = px(r.decls.get(p)); return v !== null && v < CIBLE_PX; });
      const visee = cibles(r.selecteur).some((c) => !c.classes.has('fc-lien-carte')
        && ([...c.elements].some((e) => ['a', 'button', 'summary', 'select', 'textarea'].includes(e)) || [...c.classes].some((k) => /^(bouton|champ|onglet|lien-bouton)/.test(k))));
      return fautifs.length > 0 && visee ? [`${r.selecteur} { ${fautifs.map((p) => `${p}: ${r.decls.get(p)}`).join('; ')} }`] : [];
    });
    assert.deepEqual(petits, []);
  });

  it('aucune feuille ne garde de littéral 44px : toute cible passe par var(--cible-tactile), seul le jeton de :root porte la valeur', () => {
    const litteraux = FEUILLES.flatMap((f) => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').split('\n')
      .flatMap((ligne, i) => (/\b44px\b/.test(ligne) && !/^\s*--cible-tactile:\s*44px;\s*$/.test(ligne) ? [`${f.replace(RACINE, '')}:${i + 1} ${ligne.trim().slice(0, 80)}`] : [])));
    assert.deepEqual(litteraux, []);
  });

  // Revue adverse de la vague 7 : les règles locales passent par le jeton ; une redéfinition de --cible-tactile (sous .contenu, sur une classe, dans un @media ou un
  // style en ligne) réduirait toutes les cibles sans qu'aucun autre test échoue. Le jeton n'est déclaré qu'une fois : :root de globals.css, sans media.
  it('--cible-tactile n\'est déclaré qu\'une fois, dans :root de globals.css hors media : aucune autre règle, feuille ni style en ligne ne le redéfinit', () => {
    const declarations = REGLES.filter((r) => r.decls.has('--cible-tactile')).map((r) => `${r.feuille.replace(RACINE, '')} ${r.media} ${r.selecteur}`.replace(/\s+/g, ' '));
    assert.deepEqual(declarations, ['app/globals.css :root']);
    const brutes = FEUILLES.flatMap((f) => [...readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/--cible-tactile\s*:/g)].map(() => f.replace(RACINE, '')));
    assert.deepEqual(brutes, ['app/globals.css'], 'déclaration hors du lecteur de règles');
    const sources = (d: string, sortie: string[] = []): string[] => {
      for (const nom of readdirSync(d)) {
        const chemin = join(d, nom);
        if (nom === 'node_modules' || nom === '.next') continue;
        if (statSync(chemin).isDirectory()) sources(chemin, sortie);
        else if (/\.(tsx|ts)$/.test(nom) && !/\.spec\.ts$/.test(nom)) sortie.push(chemin);
      }
      return sortie;
    };
    const enLigne = [...sources(join(RACINE, 'app')), ...sources(join(RACINE, 'components')), ...sources(join(RACINE, 'lib'))]
      .filter((f) => readFileSync(f, 'utf8').replace(/var\(--cible-tactile\)/g, '').includes('--cible-tactile'));
    assert.deepEqual(enLigne.map((f) => f.replace(RACINE, '')), [], 'jeton nommé hors de var() dans un source (style en ligne)');
  });

  it('le lien étiré fc-lien-carte garde une cible d\'au moins 44 px : son ::after couvre la carte, et la carte a la hauteur du jeton', () => {
    const apres = TELEPHONE.find((r) => /\.fc-lien-carte::after/.test(r.selecteur));
    assert.ok(apres, 'règle .fc-lien-carte::after absente du téléphone');
    assert.equal(apres.decls.get('position'), 'absolute');
    assert.equal(apres.decls.get('inset'), '0');
    const carte = TELEPHONE.find((r) => decouper(r.selecteur, ',').includes('.fc-demande'));
    assert.ok(carte && (px(carte.decls.get('min-height')) ?? 0) >= CIBLE_PX, '.fc-demande sans min-height de 44 px sous 600 px');
    assert.equal(carte.decls.get('position'), 'relative');
  });

  describe('lecteur de feuilles et de source (garde de la garde)', () => {
    it('lit les blocs @media imbriqués, ignore les commentaires et sépare les listes de sélecteurs sans couper :where(...)', () => {
      const r = lireRegles('/* c { a: b } */ .x { color: red } @media (max-width: 600px) { .a, .b :where(.c, button) { min-height: var(--cible-tactile); } }');
      assert.deepEqual(r.map((x) => [x.selecteur, x.media]), [['.x', ''], ['.a, .b :where(.c, button)', '(max-width: 600px)']]);
      assert.deepEqual(cibles(r[1]!.selecteur).map((c) => [[...c.classes], [...c.elements]]), [[['a'], []], [['c'], []], [[], ['button']]]);
    });
    it('une règle vaut à 375 px sous max-width ≥ 375 sans min-width plus haut, jamais pour le bureau ni les préférences', () => {
      assert.equal(vaut375('(max-width: 600px)'), true);
      assert.equal(vaut375('(max-width: 767px)'), true);
      assert.equal(vaut375('(min-width: 601px) and (max-width: 1099px)'), false);
      assert.equal(vaut375('(min-width: 1200px)'), false);
      assert.equal(vaut375('(prefers-reduced-motion: reduce)'), false);
    });
    it('relève les classes d\'un bouton dans un gabarit, une condition et un lien sans classe', () => {
      const a = actionsDe('x.tsx', 'const v = <div><button type="submit" className={`bouton ${ok ? \'bouton-principal\' : \'\'} md-x`}>Ok</button><a href="/">t</a><input type="checkbox" className="c" /></div>;');
      assert.deepEqual(a.map((x) => [x.balise, x.classes, x.type]), [['button', ['bouton', 'bouton-principal', 'md-x'], 'submit'], ['a', [], null], ['input', ['c'], 'checkbox']]);
      assert.deepEqual(a.filter(aCouvrir).map((x) => x.balise), ['button']);
    });
  });
});

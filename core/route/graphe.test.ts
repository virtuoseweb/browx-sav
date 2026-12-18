// Couverture graphe ↔ routeur (docs/application.md §3 bis) : le canvas ne peut pas mentir sur le code.
//
// Méthode : lecture statique du source de core/route.ts et de core/route/*.ts (hors tests et hors graphe.ts). Chaque appel de
// sortie (exception, aucuneAction, clos, avecEnvoi, fin) est analysé : motif, règle, route et code. Une valeur doit être un
// littéral, un ternaire de littéraux, une constante exportée du routeur ou un gabarit `${…}` dont le domaine est déclaré ici, tiré
// des constantes du code quand elles existent. Toute autre forme fait échouer le test (extraction fermée). Les sorties ainsi
// étendues doivent être exactement celles du graphe, dans les deux sens.
// Limites : le domaine d'un gabarit est une sur-approximation possible (le test ne prouve pas qu'une valeur est atteignable, il
// prouve qu'elle est permise par le code). Hors de ces cinq fonctions, une sortie n'est vue que par des contrôles de forme : toute
// propriété `motif:`, `regle:`, `route:` ou `codeMessage:` hors des appels lus (sauf type et relais `p.…`), toute sortie décomposée
// (`...exception(`) ou appelée comme méthode, toute affectation `.motif =` (ou `['motif'] =`) et tout Object.assign font échouer.
// Une sortie bâtie par une voie que ces contrôles ignorent (propriété calculée `[cle]:`, Reflect, fonction d'un autre nom qui rend
// une Sortie) reste hors de portée : la revue la voit, pas ce test.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as routeur from '../route.ts';
import { GRAPHE, NOEUDS, SORTIES, cleDeSortie, MOTIFS_DU_GRAPHE, REGLES_DU_GRAPHE } from './graphe.ts';
import { CATALOGUE } from './catalogue.ts';
import { CODES_NOUVEAUX } from '../catalogue-modeles.ts';
import { INTENTIONS_SANS_PARCOURS, MODELES, ROUTES, SIGNAUX, SOUS_TYPES_LUS } from './types.ts';

const lire = (chemin: string) => readFileSync(new URL(chemin, import.meta.url), 'utf8');
const SOURCE_ROUTE = lire('../route.ts');
const SOURCE_TYPES = lire('./types.ts');
const AUTRES = readdirSync(new URL('./', import.meta.url))
  .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && f !== 'graphe.ts')
  .map((f) => ({ f, source: lire(`./${f}`) }));

// --- Lecture du source ---

// Commentaires de ligne retirés (aucune règle ne contient « // ») : un appel cité en commentaire n'est pas une sortie.
const sansCommentaires = (s: string) => s.replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

// Fin de l'expression ouverte à `debut` (juste après une parenthèse ouvrante) : profondeur des parenthèses, crochets, accolades,
// chaînes et gabarits (avec leurs `${…}`).
function fermeture(s: string, debut: number): number {
  const pile: string[] = [];
  for (let i = debut; i < s.length; i++) {
    const c = s[i]!;
    const haut = pile.at(-1);
    if (haut === '\'' || haut === '"') {
      if (c === '\\') i++;
      else if (c === haut) pile.pop();
      continue;
    }
    if (haut === '`') {
      if (c === '\\') i++;
      else if (c === '`') pile.pop();
      else if (c === '$' && s[i + 1] === '{') { pile.push('${'); i++; }
      continue;
    }
    if (c === '\'' || c === '"' || c === '`') pile.push(c);
    else if (c === '(' || c === '[' || c === '{') pile.push(c);
    else if (c === ')' || c === ']' || c === '}') {
      if (pile.length === 0) return i;
      const ouvert = pile.pop();
      if (ouvert === '${' && c !== '}') throw new Error('gabarit mal fermé');
    }
  }
  throw new Error('expression non fermée');
}

// Fin d'une chaîne ouverte en `i` (guillemet ou accent grave) : index du caractère fermant.
function finChaine(s: string, i: number): number {
  const q = s[i]!;
  for (let j = i + 1; j < s.length; j++) {
    if (s[j] === '\\') j++;
    else if (q === '`' && s[j] === '$' && s[j + 1] === '{') j = fermeture(s, j + 2);
    else if (s[j] === q) return j;
  }
  throw new Error('chaîne non fermée');
}

// Index des caractères de niveau 0 (hors chaînes, parenthèses, crochets et accolades).
function niveauZero(s: string): number[] {
  const index: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (c === '(' || c === '[' || c === '{') { i = fermeture(s, i + 1); continue; }
    if (c === '\'' || c === '"' || c === '`') { i = finChaine(s, i); continue; }
    index.push(i);
  }
  return index;
}

// Découpe au niveau 0 sur un séparateur d'un caractère.
function decouper(s: string, sep: string): string[] {
  const parts: string[] = [];
  let depart = 0;
  for (const i of niveauZero(s)) if (s[i] === sep) { parts.push(s.slice(depart, i)); depart = i + 1; }
  parts.push(s.slice(depart));
  return parts;
}

// Ternaire de niveau 0 : [condition, si vrai, si faux] ; null si l'expression n'en est pas un. « ?. » et « ?? » ne comptent pas ;
// un ternaire imbriqué dans la branche vraie est équilibré.
function ternaire(s: string): [string, string, string] | null {
  const n = niveauZero(s);
  const estQuestion = (i: number) => s[i] === '?' && s[i + 1] !== '?' && s[i - 1] !== '?' && s[i + 1] !== '.';
  const q = n.find(estQuestion);
  if (q === undefined) return null;
  let imbrique = 0;
  for (const i of n) {
    if (i <= q) continue;
    if (estQuestion(i)) imbrique++;
    else if (s[i] === ':') {
      if (imbrique === 0) return [s.slice(0, q), s.slice(q + 1, i), s.slice(i + 1)];
      imbrique--;
    }
  }
  throw new Error(`ternaire non lu : ${s.trim()}`);
}

type Valeur = { litteral: string } | { gabarit: string };

// Valeurs possibles d'une expression de motif, de règle, de route ou de code.
function valeurs(expr: string): Valeur[] {
  const e = expr.trim();
  const t = ternaire(e);
  if (t !== null) return [...valeurs(t[1]), ...valeurs(t[2])];
  let m = /^'((?:[^'\\]|\\.)*)'$/.exec(e) ?? /^"((?:[^"\\]|\\.)*)"$/.exec(e);
  if (m) return [{ litteral: m[1]!.replace(/\\(.)/g, '$1') }];
  m = /^`((?:[^`\\]|\\.)*)`$/.exec(e);
  if (m) return m[1]!.includes('${') ? [{ gabarit: m[1]! }] : [{ litteral: m[1]! }];
  if (/^[A-Z][A-Z0-9_]*$/.test(e)) {
    const v = (routeur as Record<string, unknown>)[e];
    if (typeof v !== 'string') throw new Error(`constante non exportée par le routeur : ${e}`);
    return [{ litteral: v }];
  }
  throw new Error(`expression non lue : ${e}`);
}

export interface SortieLue {
  appel: string;
  route: Valeur[];
  code: Valeur[];
  motif: Valeur[];
  regle: Valeur[];
}

const ROUTE_DE: Record<string, string> = { exception: 'exception', aucuneAction: 'aucune_action', clos: 'aucune_action' };
// Paramètres des fonctions de sortie elles-mêmes : leurs appels internes à fin() relaient une sortie déjà lue.
const RELAIS = new Set(['motifCode', 'p.motif']);

export function sortiesDuSource(source: string): { sorties: SortieLue[]; horsAppel: string[] } {
  const s = sansCommentaires(source);
  // Formes qu'aucun appel lu ne couvre : une sortie décomposée (`...exception(`) ou appelée comme méthode (`x.exception(`), puis
  // modifiée ; une propriété de sortie affectée après coup (`s.motif =`, `s['regle'] =`) ; Object.assign. Elles font échouer.
  const interdite = /\.\s*(?:exception|aucuneAction|clos|avecEnvoi|fin)\(|\.\s*(?:motif|regle|route|codeMessage)\s*=(?![=>])|\[\s*['"`](?:motif|regle|route|codeMessage)['"`]\s*\]\s*=(?![=>])|\bObject\.assign\b/.exec(s);
  if (interdite !== null) throw new Error(`forme de sortie non lue : ${interdite[0]}`);
  const sorties: SortieLue[] = [];
  const plages: [number, number][] = [];
  const appel = /(?<![\w.$])(exception|aucuneAction|clos|avecEnvoi|fin)\(/g;
  for (let m = appel.exec(s); m !== null; m = appel.exec(s)) {
    if (/function\s+$/.test(s.slice(Math.max(0, m.index - 20), m.index))) continue; // définition
    const ouvre = m.index + m[0].length;
    const ferme = fermeture(s, ouvre);
    plages.push([ouvre, ferme]);
    const args = decouper(s.slice(ouvre, ferme), ',').map((a) => a.trim()).filter((a) => a !== '');
    const nom = m[1]!;
    if (nom in ROUTE_DE) {
      if (args.length < 2) throw new Error(`${nom}( sans motif ni règle`);
      sorties.push({ appel: nom, route: [{ litteral: ROUTE_DE[nom]! }], code: [{ litteral: '' }], motif: valeurs(args[0]!), regle: valeurs(args[1]!) });
      continue;
    }
    const objet = /^\{([\s\S]*)\}$/.exec(args[0] ?? '');
    if (args.length !== 1 || objet === null) throw new Error(`${nom}( sans objet littéral`);
    const props = new Map<string, string>();
    for (const p of decouper(objet[1]!, ',')) {
      const kv = /^\s*(\w+)\s*:([\s\S]*)$/.exec(p);
      if (kv) props.set(kv[1]!, kv[2]!.trim());
      else if (p.trim() !== '') props.set(p.trim(), p.trim()); // propriété abrégée
    }
    const motif = props.get('motif');
    if (motif === undefined) throw new Error(`${nom}( sans motif`);
    if (RELAIS.has(motif)) continue;
    const route = props.get('route');
    const regle = props.get('regle');
    if (route === undefined || regle === undefined) throw new Error(`${nom}( sans route ou sans règle`);
    const code = props.get('codeMessage');
    sorties.push({ appel: nom, route: valeurs(route), code: code === undefined ? [{ litteral: '' }] : valeurs(code), motif: valeurs(motif), regle: valeurs(regle) });
  }
  // Contrôle de fermeture : toute propriété de sortie (motif, règle, route, code) hors des appels lus est une déclaration de type ou le
  // relais `p.…` de fin() et d'avecEnvoi ; toute autre est une sortie construite à la main, que l'extraction ne lirait pas.
  const horsAppel: string[] = [];
  const prop = /\b(?:motif|regle|route|codeMessage)\s*\??\s*:\s*([^,;\n})=]*)/g;
  const permise = /^(?:string|Route|CodeMessage(?:\s*\|\s*null)?|p\.(?:motif|regle|route|codeMessage)(?:\s*\?\?\s*null)?)$/;
  for (let m = prop.exec(s); m !== null; m = prop.exec(s)) {
    if (plages.some(([a, b]) => m!.index > a && m!.index < b)) continue;
    if (!permise.test(m[1]!.trim())) horsAppel.push(m[0]);
  }
  return { sorties, horsAppel };
}

// --- Domaines des gabarits, tirés du code quand il les nomme ---

function listeLitterale(source: string, debut: RegExp): string[] {
  const m = debut.exec(source);
  if (m === null) throw new Error(`liste introuvable : ${debut}`);
  const corps = source.slice(m.index + m[0].length, fermeture(source, m.index + m[0].length));
  return [...corps.matchAll(/'([^']+)'/g)].map((x) => x[1]!);
}

const EXCLUSIONS = [...(/export type Exclusion =([^;]+);/.exec(SOURCE_TYPES)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((x) => x[1]!);
const SANS_FLUX: string[] = [...INTENTIONS_SANS_PARCOURS]; // POURQUOI-1216 : la liste du routeur vit dans types.ts (aucuneIntentionAction = INTENTIONS_SANS_PARCOURS)
const FAMILLES_T9 = listeLitterale(SOURCE_ROUTE, /const FAMILLES_ADMISES_T9[^=]*=\s*\[/);
// Familles rendues par familleEtrangere : les clés de `marques` et la famille ajoutée à part.
const FAMILLES = (() => {
  const corps = /function familleEtrangere[\s\S]*?\n\}/.exec(SOURCE_ROUTE)?.[0] ?? '';
  const marques = /const marques[^=]*=\s*\{([^}]*)\}/.exec(corps)?.[1] ?? '';
  return [...[...marques.matchAll(/(\w+)\s*:/g)].map((x) => x[1]!), ...[...corps.matchAll(/etrangeres\.push\('([^']+)'\)/g)].map((x) => x[1]!)];
})();
// Doutes de T9 : chaque affectation `doute = …` du routeur ; `veto_${etrangeres[0]}` n'y vaut que pour une famille levable après T9.
const DOUTES = [...sansCommentaires(SOURCE_ROUTE).matchAll(/\bdoute = ([^;]+);/g)].flatMap((m) => {
  const v = m[1]!.trim();
  if (/^'[^']+'$/.test(v)) return [v.slice(1, -1)];
  if (v === '`veto_${etrangeres[0]}`') return FAMILLES_T9.map((f) => `veto_${f}`);
  throw new Error(`doute non lu : ${v}`);
});
// Après le littéral sous_type_portail_en_echec, seuls les autres sous-types lus restent (garde `sousType === …` du routeur).
const SOUS_TYPES_VETO = SOUS_TYPES_LUS.filter((s) => s !== 'portail_en_echec');

const DOMAINES: Record<string, readonly string[]> = {
  'exclusion_${e.exclusion}': EXCLUSIONS,
  'intention_${intention}_sans_flux': SANS_FLUX,
  'veto_${bloquante ?? etrangeres[0]}': FAMILLES,
  'veto_${etrangeres[0]}': FAMILLES_T9,
  'signal_${bloque[0]}': SIGNAUX,
  'sous_type_${sousType}': SOUS_TYPES_VETO,
  'sous_type_${sousTypeR8}': SOUS_TYPES_VETO,
  '§4 point 7 (${doute}), §5.3 T9': DOUTES,
};

function etendre(v: Valeur): string[] {
  if ('litteral' in v) return [v.litteral];
  const domaine = DOMAINES[v.gabarit];
  if (domaine === undefined) throw new Error(`gabarit sans domaine déclaré : ${v.gabarit}`);
  const m = /^([^$]*)\$\{[^}]+\}([^$]*)$/.exec(v.gabarit);
  if (m === null) throw new Error(`gabarit à plusieurs trous : ${v.gabarit}`);
  return domaine.map((d) => `${m[1]}${d}${m[2]}`);
}

export function clesDuSource(source: string): Set<string> {
  const { sorties, horsAppel } = sortiesDuSource(source);
  if (horsAppel.length > 0) throw new Error(`sortie hors des fonctions lues : ${horsAppel.join(' | ')}`);
  const cles = new Set<string>();
  for (const s of sorties)
    for (const route of s.route.flatMap(etendre))
      for (const code of s.code.flatMap(etendre))
        for (const motif of s.motif.flatMap(etendre))
          for (const regle of s.regle.flatMap(etendre)) cles.add(cleDeSortie({ route, code: code === '' ? null : code, motif, regle }));
  return cles;
}

const clesDuGraphe = (sorties = SORTIES) => new Set(sorties.map(cleDeSortie));
const ecart = (a: Set<string>, b: Set<string>) => [...a].filter((k) => !b.has(k));

describe('graphe du routeur : couverture dans les deux sens', () => {
  it('chaque sortie du routeur a son nœud, chaque nœud est une sortie réelle', () => {
    const code = clesDuSource(SOURCE_ROUTE);
    for (const { source } of AUTRES) for (const k of clesDuSource(source)) code.add(k);
    // Les nœuds « moteur » (lot V4) ne sont pas des sorties du routeur : ils sont comparés à la fiche du catalogue, plus bas.
    const graphe = clesDuGraphe(NOEUDS.filter((n) => n.moteur !== true).flatMap((n) => n.sorties));
    assert.deepEqual(ecart(code, graphe), [], 'sorties du routeur sans nœud');
    assert.deepEqual(ecart(graphe, code), [], 'nœuds sans sortie réelle');
    assert.ok(code.size > 150, `${code.size} sorties lues : l'extraction a vu le routeur`);
  });

  it('nœuds « moteur » : exactement les clés des fiches du catalogue que le routeur n\'émet jamais ; mutant : une clé de fiche émise par le routeur est refusée', () => {
    const code = clesDuSource(SOURCE_ROUTE);
    for (const { source } of AUTRES) for (const k of clesDuSource(source)) code.add(k);
    const fiches = new Set(CATALOGUE.map((f) => cleDeSortie({ route: f.routeChoisie, code: f.code, motif: f.motifChoisi, regle: f.regleChoisie })));
    const moteur = clesDuGraphe(NOEUDS.filter((n) => n.moteur === true).flatMap((n) => n.sorties));
    // T15 libre (lot V4) et les dix fiches des flux manquants (2026-11-22) : chaque fiche du catalogue que le routeur n'émet pas a son nœud, et lui seul.
    assert.equal(moteur.size, CATALOGUE.filter((f) => !code.has(cleDeSortie({ route: f.routeChoisie, code: f.code, motif: f.motifChoisi, regle: f.regleChoisie }))).length);
    // T23 (moteur partout, 2026-11-23) ; T10 à T13 de levée reprennent les clés de la table, émises par le routeur : aucun nœud moteur.
    // Flux manquants (2026-11-23) : treize nœuds de plus (T14, T68, T86, T91 à T96, T98 à T101).
    // Questions produit (2026-11-23) : neuf nœuds de plus (T120 à T128) ; argent : sept de plus (T110 à T116).
    // PRO-PARTENARIAT-1202 (2026-12-02) : T31 sous la levée defaut_decision (46).
    // COLISE-1216 (2026-12-16) : T32, adresse demandée avant le colisage (47).
    // REMB-DETAIL-1218 (2026-12-18) : T44, remboursement fait avec date et montant (48).
    assert.equal(moteur.size, 48, 'T15 libre et T23, T31, T32, T33, T36, T37, T39, T51, T59, T69, T70, T71, T76, puis T14, T68, T86, T91 à T96, T98 à T101, puis T110 à T116, T44 et T120 à T128, puis T140 à T143 (signalements, 2026-11-24)');
    assert.deepEqual(ecart(moteur, fiches), [], 'nœud moteur sans fiche');
    assert.deepEqual(ecart(fiches, new Set([...code, ...moteur])), [], 'fiche sans nœud');
    for (const k of moteur) assert.ok(!code.has(k), `${k} : un nœud moteur est émis par le routeur`);
    // Le motif propre du moteur ne figure dans aucun appel du routeur (la provenance d'une ligne en dépend, jobs/actions.ts).
    assert.ok(!SOURCE_ROUTE.includes('question_produit_libre'));
    for (const f of CATALOGUE.filter((x) => (CODES_NOUVEAUX as readonly string[]).includes(x.code))) assert.ok(!SOURCE_ROUTE.includes(`'${f.motifChoisi}'`), f.motifChoisi);
  });

  it('une sortie n\'a qu\'un nœud (une clé de base, un compteur)', () => {
    const vues = new Map<string, string>();
    for (const n of NOEUDS) for (const s of n.sorties) {
      const k = cleDeSortie(s);
      assert.ok(!vues.has(k), `${k} dans ${vues.get(k)} et ${n.id}`);
      vues.set(k, n.id);
    }
  });

  it('les étapes reprennent chaque diag.etape posée par le routeur, et aucune autre', () => {
    const posees = new Set([...sansCommentaires(SOURCE_ROUTE).matchAll(/diag\.etape = '([^']+)'/g)].map((m) => m[1]!));
    const graphe = new Set(GRAPHE.flatMap((e) => e.diag));
    assert.deepEqual([...posees].filter((d) => !graphe.has(d)), []);
    assert.deepEqual([...graphe].filter((d) => !posees.has(d)), []);
  });

  it('identifiants uniques, routes et codes connus, codes seulement sur une route d\'envoi', () => {
    assert.equal(new Set(GRAPHE.map((e) => e.id)).size, GRAPHE.length);
    assert.equal(new Set(NOEUDS.map((n) => n.id)).size, NOEUDS.length);
    for (const n of NOEUDS) {
      assert.ok(n.condition.length > 0 && n.condition.length <= 80, n.id);
      assert.ok(n.sorties.length > 0, n.id);
      for (const s of n.sorties) {
        assert.ok((ROUTES as readonly string[]).includes(s.route), s.motif);
        // Flux manquants (2026-11-22) : un nœud « moteur » peut porter un code nouveau du registre (CODES_NOUVEAUX), jamais un nœud du routeur.
        const codeConnu = s.code !== null && (s.code in MODELES || (n.moteur === true && (CODES_NOUVEAUX as readonly string[]).includes(s.code)));
        if (s.code !== null) assert.ok(codeConnu && s.route !== 'exception' && s.route !== 'aucune_action', s.motif);
      }
    }
  });

  it('listes fermées des filtres : tous les motifs et toutes les règles du graphe', () => {
    assert.ok(MOTIFS_DU_GRAPHE.includes('t9_precision') && MOTIFS_DU_GRAPHE.includes('signal_sante'));
    assert.ok(REGLES_DU_GRAPHE.includes('§4 point 7 (numero_absent), §5.3 T9'));
    assert.ok(REGLES_DU_GRAPHE.includes(routeur.REGLE_DOUBLON_PLANIFIE));
  });
});

describe('le test ne peut pas être contourné', () => {
  const graphe = clesDuGraphe();

  it('mutant : une exception ajoutée au routeur sans nœud fait échouer la couverture', () => {
    const mutant = SOURCE_ROUTE.replace("if (e.exclusion !== null)", "if (e.texteMasque === 'x') return exception('mutant_sans_noeud', 'R0');\n  if (e.exclusion !== null)");
    assert.notEqual(mutant, SOURCE_ROUTE);
    assert.deepEqual(ecart(clesDuSource(mutant), graphe), [cleDeSortie({ route: 'exception', code: null, motif: 'mutant_sans_noeud', regle: 'R0' })]);
  });

  it('mutant : une règle changée, une route changée, un nœud retiré sont vus', () => {
    // Ancre `categorie_inconnue` depuis le 2026-11-24 (l'exception `menace` n'est plus émise).
    assert.equal(ecart(clesDuSource(SOURCE_ROUTE.replace("'categorie_inconnue', '§2 étape 1, §3.2 jeu fermé'", "'categorie_inconnue', '§2 étape 9, §3.2 jeu fermé'")), graphe).length, 1);
    assert.equal(ecart(clesDuSource(SOURCE_ROUTE.replace("route: 'flux_2',", "route: 'flux_3',")), graphe).length, 1);
    const sansNoeud = clesDuGraphe(SORTIES.filter((s) => s.motif !== 'categorie_inconnue'));
    assert.deepEqual(ecart(clesDuSource(SOURCE_ROUTE), sansNoeud).length, 1);
  });

  it('extraction fermée : une forme inconnue fait échouer au lieu d\'être ignorée', () => {
    assert.throws(() => clesDuSource("function f() { return exception(motifCalcule(), 'R0'); }"), /expression non lue/);
    assert.throws(() => clesDuSource('function f() { return exception(`x_${y}`, \'R0\'); }'), /gabarit sans domaine/);
    assert.throws(() => clesDuSource("function f() { return { route: 'exception', motif: 'direct', regle: 'R0' }; }"), /hors des fonctions lues/);
    assert.throws(() => clesDuSource("function f() { return exception('m', REGLE_INEXISTANTE); }"), /constante non exportée/);
  });

  // Formes qu'un appel lu ne couvre pas : sortie décomposée, appelée comme méthode, modifiée après coup. Chacune est jouée sur une copie
  // du routeur réel, à côté d'une ligne d'origine gardée : seule la nouvelle forme peut faire échouer.
  const ANCRE = 'if (e.exclusion !== null)';
  const MUTANTS_DE_FORME: [string, string][] = [
    ['décomposée', "if (e.texteMasque === 'x') return { ...exception('mutant_spread', 'R99'), urgente: true };"],
    ['affectée', "if (e.texteMasque === 'x') { const s = exception('menace', '§2 étape 1'); s.motif = 'mutant_affecte'; return s; }"],
    ['règle ajoutée', "if (e.texteMasque === 'x') return { ...exception('menace', '§2 étape 1'), regle: 'mutant_regle' };"],
    ['Object.assign', "if (e.texteMasque === 'x') { const s = exception('menace', '§2 étape 1'); return Object.assign(s, { regle: 'R_obj' }); }"],
    ['crochets', "if (e.texteMasque === 'x') { const s = exception('menace', '§2 étape 1'); s['route'] = 'flux_9'; return s; }"],
    ['route hors appel', "if (e.texteMasque === 'x') return { ...base, route: 'flux_9' };"],
    ['code hors appel', "if (e.texteMasque === 'x') return { ...base, codeMessage: 'T9' };"],
    ['méthode', "if (e.texteMasque === 'x') return outils.exception('mutant_methode', 'R99');"],
  ];
  for (const [forme, ligne] of MUTANTS_DE_FORME)
    it(`mutant : une sortie ${forme} fait échouer l'extraction`, () => {
      const mutant = SOURCE_ROUTE.replace(ANCRE, `${ligne}\n  ${ANCRE}`);
      assert.notEqual(mutant, SOURCE_ROUTE);
      assert.throws(() => clesDuSource(mutant), /sortie hors des fonctions lues|forme de sortie non lue/);
    });

  it('les commentaires et les définitions ne sont pas des sorties', () => {
    assert.equal(clesDuSource("// return exception('commentaire', 'R0');\nfunction exception(motifCode: string, regle: string) {}").size, 0);
  });
});

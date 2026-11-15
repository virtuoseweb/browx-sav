// Rendu de la liste des pièces jointes (components/pieces-jointes.tsx) et branchement dans les pages de dossier (lot B).
// node --test ne lit pas le JSX : crochet de chargement (comme lib/affichage.spec.ts) ; le rendu passe par react-dom/server, sans navigateur.
// Mutants attendus : `apercu = true`, `telechargeable` ignoré, href sans dossier ou sans empreintes, `dossierId={0}` dans la vue de l'équipe,
// un appel de PiecesJointes sans `lien` : chacun fait échouer ce fichier.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import type { PieceAffichee } from './lecture-directe.ts';
import { valeurEmpreinte } from './pieces-jointes.ts';

registerHooks({
  load: (url, context, nextLoad) => {
    if (url.startsWith('file:') && url.endsWith('.css')) return { format: 'module', source: 'export default {};', shortCircuit: true };
    if (!url.startsWith('file:') || !url.endsWith('.tsx')) return nextLoad(url, context);
    const source = readFileSync(fileURLToPath(url), 'utf8');
    const { outputText } = ts.transpileModule(source, {
      fileName: fileURLToPath(url),
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});

type Props = { dossierId: number; filId: string; messageId: string; pieces: PieceAffichee[] | undefined };
const { PiecesJointes } = await import(new URL('../components/pieces-jointes.tsx', import.meta.url).href) as { PiecesJointes: ComponentType<Props> };
const rendre = (p: Props): string => renderToStaticMarkup(createElement(PiecesJointes, p));

const p = (o: Partial<PieceAffichee> & { cle: string }): PieceAffichee => ({ nom: 'x.bin', type: 'application/octet-stream', taille: 1500, telechargeable: true, enLigne: false, emailJoint: false, ...o });
const base = { dossierId: 42, filId: 'fil-fictif-1', messageId: 'msg-fictif-1' };
const lignes = (html: string): string[] => html.split('<li ').slice(1);

describe('liste des pièces jointes', () => {
  it('rien à afficher : aucun balisage', () => {
    assert.equal(rendre({ ...base, pieces: undefined }), '');
    assert.equal(rendre({ ...base, pieces: [] }), '');
  });

  it('liens vers /api/piece avec le dossier réel et les empreintes, jamais un identifiant brut', () => {
    const html = rendre({ ...base, pieces: [p({ cle: '1.2', nom: 'bordereau-test.pdf', type: 'application/pdf' })] });
    const q = new URLSearchParams({ dossier: '42', fil: valeurEmpreinte('fil-fictif-1'), message: valeurEmpreinte('msg-fictif-1'), partie: '1.2' }).toString().replace(/&/g, '&amp;');
    assert.ok(html.includes(`href="/api/piece?${q}"`), html);
    assert.ok(html.includes(`href="/api/piece?${q}&amp;telecharger=1"`), html);
    assert.ok(!html.includes('fil-fictif-1') && !html.includes('msg-fictif-1'), 'aucun identifiant brut');
    assert.ok(html.includes('dossier=42'));
  });

  it('« Ouvrir » seulement pour les 5 types affichables ; « Télécharger » toujours', () => {
    const types: [string, boolean][] = [['image/png', true], ['image/jpeg', true], ['image/gif', true], ['image/webp', true], ['application/pdf', true],
      ['text/html', false], ['image/svg+xml', false], ['application/zip', false], ['application/octet-stream', false], ['', false]];
    for (const [type, ouvre] of types) {
      const l = lignes(rendre({ ...base, pieces: [p({ cle: '1', type })] }))[0]!;
      assert.equal(l.includes('>Ouvrir<'), ouvre, type);
      assert.ok(l.includes('>Télécharger<'), type);
    }
  });

  it('un e-mail joint : pas d\'aperçu, même annoncé image', () => {
    const l = lignes(rendre({ ...base, pieces: [p({ cle: '1', type: 'image/png', emailJoint: true })] }))[0]!;
    assert.ok(!l.includes('>Ouvrir<'));
  });

  it('sans attachmentId (telechargeable faux) : « Non disponible ici », aucun lien', () => {
    const l = lignes(rendre({ ...base, pieces: [p({ cle: '1', type: 'application/pdf', telechargeable: false })] }))[0]!;
    assert.ok(l.includes('Non disponible ici'));
    assert.ok(!l.includes('href='), l);
  });

  it('le nom vient du texte de la cliente : échappé, marqué data-texte-cliente ; taille lisible', () => {
    const l = lignes(rendre({ ...base, pieces: [p({ cle: '1', nom: '<img src=x onerror=alert(1)>.png', type: 'image/png', taille: 1_400_000 })] }))[0]!;
    assert.ok(!l.includes('<img'), l);
    assert.ok(l.includes('&lt;img'));
    assert.ok(l.includes('data-texte-cliente'));
    assert.ok(l.includes('1,4'), l);
  });
});

describe('branchement dans les pages de dossier', () => {
  const lire = (chemin: string): string => readFileSync(fileURLToPath(new URL(chemin, import.meta.url)), 'utf8');
  const equipe = lire('../app/(app)/dossiers/[id]/vue-equipe.tsx');
  const technique = lire('../app/(app)/dossiers/[id]/details-techniques.tsx');
  const appels = (src: string): string[] => src.match(/<PiecesJointes\b[^>]*\/>/g) ?? [];

  it('vue de l\'équipe : un appel, avec le dossier reçu en propriété (jamais une constante)', () => {
    const a = appels(equipe);
    assert.equal(a.length, 1);
    assert.match(a[0]!, /dossierId=\{dossierId\}/);
    assert.match(equipe, /<Message [^>]*dossierId=\{dossierId\}/);
    assert.match(equipe, /<ConversationLue [^>]*dossierId=\{d\.id\}/);
  });

  it('détails techniques : message seul et message d\'un tour de décision passent le lien (dossier, fil)', () => {
    assert.equal(appels(technique).length, 1, 'un seul rendu, dans Corps');
    assert.match(technique, /<Corps m=\{m\} nous=\{noeud !== 'message'\} lien=\{\{ dossierId, filId: m\.filId \}\} \/>/);
    assert.match(technique, /<Corps m=\{t\.message\} nous=\{false\} lien=\{\{ dossierId, filId: t\.message\.filId \}\} \/>/);
    assert.match(technique, /<CorpsDuTour t=\{t\} gmail=\{ctx\.gmail\} dossierId=\{ctx\.dossierId\} \/>/);
  });
});

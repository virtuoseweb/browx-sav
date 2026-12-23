// VUE CLIENT (lot C, 2026-11-19) : ce qui attend pour la cliente et ses remboursements (components/suivi-cliente.tsx), rendus par react-dom/server ;
// lecture des fiches de plusieurs demandes sur une base Postgres jetable locale (SAV_TEST_DATABASE_URL, déjà migrée ; sans elle, ce bloc saute) ;
// branchement dans les deux fiches (empreinte et Shopify) et état vide d'une empreinte valide sans demande (jamais une page introuvable).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { after, before, describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import * as s from '../../store/schema.ts';
import { creerFiche, fichesDesDossiers } from '../../store/remboursements.ts';
import type { FicheLue } from '../../store/remboursements.ts';
import type { DossierEnAttente } from '../../store/attentes.ts';

registerHooks({
  resolve: (specifier, context, nextResolve) => {
    if (specifier === 'server-only') return { url: 'data:text/javascript,export {}', shortCircuit: true };
    return nextResolve(specifier === 'next/link' ? 'next/link.js' : specifier, context);
  },
  load: (url, context, nextLoad) => {
    if (!url.startsWith('file:') || !url.endsWith('.tsx')) return nextLoad(url, context);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), {
      fileName: fileURLToPath(url), compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});
type P = { attentes: readonly DossierEnAttente[] | null; libelles?: ReadonlyMap<number, string>; fiches: readonly FicheLue[] | null; maintenant: Date };
const { SuiviClienteVue } = await import(new URL('../components/suivi-cliente.tsx', import.meta.url).href) as { SuiviClienteVue: ComponentType<P> };
const rendre = (p: P): string => renderToStaticMarkup(createElement(SuiviClienteVue, p));
const MAINTENANT = new Date('2026-11-19T14:00:00Z');
const j = (n: number) => new Date(MAINTENANT.getTime() - n * 86_400_000);
const fiche = (x: Partial<FicheLue>): FicheLue => ({
  id: 1, dossierId: 7, commande: '#15400', regle: 'non_retire_revenu', simulee: false, etat: 'a_valider', montantProposeCentimes: 1250, totalPayeCentimes: 5000,
  dejaRembourseCentimes: 0, manques: [], creeLe: j(3), valideePar: null, valideeLe: null, refuseePar: null, refuseeLe: null, ...x,
} as FicheLue);

describe('suivi de la cliente : rendu', () => {
  it('attentes : de qui, depuis quand, en lien vers la demande, nommées par leur sujet ; fiches : commande, montant, état, ancienneté, lien', () => {
    const html = rendre({
      attentes: [{ dossierId: 7, attenteDe: 'futurlog', depuis: j(12), gelee: false, source: 'ticket' }, { dossierId: 9, attenteDe: 'cliente', depuis: j(2), gelee: false, source: 'liste' }],
      libelles: new Map([[7, 'Suivi du colis'], [9, 'Facture']]),
      fiches: [fiche({ id: 3, etat: 'a_faire_shopify', creeLe: j(1) }), fiche({ id: 2, dossierId: 9, commande: '#15401', etat: 'sans_objet', montantProposeCentimes: null, creeLe: j(0) })],
      maintenant: MAINTENANT,
    });
    assert.match(html, /data-attente="futurlog" data-demande="7"><a href="\/dossiers\/7">[^]*Suivi du colis[^]*data-anciennete="12"/);
    assert.match(html, /data-attente="cliente" data-demande="9"><a href="\/dossiers\/9">/);
    assert.match(html, /data-fiche="3" data-etat="a_faire_shopify"><a [^>]*href="\/dossiers\/7"[^>]*><span class="dm-ligne-nom">Commande #15400 · 12,50\s€<\/span><span class="dm-ligne-sujet">Suivi du colis<\/span>[^]*il y a 1 jour[^]*À faire dans Shopify/);
    assert.match(html, /data-fiche="2" data-etat="sans_objet"><a [^>]*href="\/dossiers\/9"[^>]*><span class="dm-ligne-nom">Commande #15401<\/span>[^]*aujourd’hui[^]*Plus lieu d’être/);
  });
  it('ATTENTES-FICHE-1223 : une demande « À vous de répondre » est dite « Votre réponse », « À vous » ; l’aide sur Futurlog et les clientes n’y est pas', () => {
    const html = rendre({ attentes: [{ dossierId: 12, attenteDe: 'equipe', depuis: j(1), gelee: false, source: 'liste' }], libelles: new Map([[12, 'Annulation']]), fiches: [], maintenant: MAINTENANT });
    assert.match(html, /data-attente="equipe" data-demande="12"><a href="\/dossiers\/12">[^]*Annulation[^]*Votre réponse<[^]*depuis 1 jour[^]*À vous</);
    assert.doesNotMatch(html, /Rien n’attend pour elle|data-attentes-aide/);
  });
  it('états vides et illisibles, dits en mots', () => {
    const vide = rendre({ attentes: [], fiches: [], maintenant: MAINTENANT });
    assert.match(vide, /data-attentes-cliente="vide">Rien n’attend pour elle/);
    assert.match(vide, /data-fiches-cliente="vide">Aucun remboursement préparé pour elle/);
    const illisible = rendre({ attentes: null, fiches: null, maintenant: MAINTENANT });
    assert.match(illisible, /data-attentes-cliente="illisible">/);
    assert.match(illisible, /data-fiches-cliente="illisible">/);
  });
  it('branché dans les deux fiches ; une empreinte valide sans demande a un état vide, jamais une page introuvable', () => {
    const empreinte = readFileSync(new URL('../app/(app)/clients/[empreinte]/page.tsx', import.meta.url), 'utf8');
    const shopify = readFileSync(new URL('../app/(app)/clients/shopify/[id]/page.tsx', import.meta.url), 'utf8');
    // FICHE-COMMUNE-1223 : une seule vue pour les deux rôles, les détails techniques repliés pour l'administration seule.
    assert.equal((empreinte.match(/<SuiviCliente ids=\{dossiers\.map\(\(d\) => d\.id\)\}/g) ?? []).length, 1);
    assert.match(empreinte, /\{role === 'admin' && <DetailsTechniques /);
    assert.match(shopify, /<SuiviCliente ids=\{visibles\.map\(\(d\) => d\.id\)\}/);
    assert.match(empreinte, /if \(propres\.length === 0\) return <SansDemande \/>;/);
    assert.doesNotMatch(empreinte, /length === 0\) notFound\(\)/);
    // CRM-FICHE-EMPREINTE-RELIEE : les autres adresses du même client Shopify, et la phrase qui le dit.
    assert.match(empreinte, /empreintesReliees\(base\(\)\.db, empreinte\)/);
    assert.equal((empreinte.match(/FICHE_CLIENTE\.autresAdressesIncluses/g) ?? []).length, 1);
  });
  it('revue adverse : la fiche d’une cliente ne dit pas la phrase de l’onglet (ni « cet onglet », ni le Journal du jour)', () => {
    const html = rendre({ attentes: [{ dossierId: 9, attenteDe: 'cliente', depuis: j(2), gelee: false, source: 'liste' }], fiches: [], maintenant: MAINTENANT });
    assert.match(html, /data-attente="cliente" data-demande="9"/, 'sur la fiche, sa demande est listée');
    assert.doesNotMatch(html, /data-attentes-definition|cet onglet|Journal du jour/);
  });
  it('revue adverse : chaque classe dm-* du suivi a sa règle dans une feuille importée par les deux fiches (chargement direct, sans passer par Demandes)', () => {
    const lire = (u: URL): string => readFileSync(u, 'utf8');
    const classes = new Set(['../components/suivi-cliente.tsx', '../components/attentes-conversation.tsx']
      .flatMap((c) => [...lire(new URL(c, import.meta.url)).matchAll(/className="([^"]+)"/g)].flatMap((m) => m[1]!.split(/\s+/)))
      .filter((c) => c.startsWith('dm-')));
    assert.ok(classes.has('dm-lignes') && classes.has('dm-simule-bilan'), 'classes lues');
    for (const page of ['../app/(app)/clients/[empreinte]/page.tsx', '../app/(app)/clients/shopify/[id]/page.tsx']) {
      const u = new URL(page, import.meta.url);
      const feuilles = [...lire(u).matchAll(/^import '([^']+\.css)';/gm)].map((m) => lire(new URL(m[1]!, u))).join('\n');
      const manquantes = [...classes].filter((c) => !new RegExp(`\\.${c}(?![\\w-])`).test(feuilles));
      assert.deepEqual(manquantes, [], `${page} : classes sans règle`);
    }
  });
});

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
describe('suivi de la cliente : fiches de ses demandes en base', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(async () => { base = ouvrir(URL_BASE!); await base.sql`truncate fiches_remboursement, dossiers restart identity cascade`; });
  after(async () => { await base?.fermer(); });
  it('fiches réelles de ses demandes seules, les plus récentes d’abord ; les essais et les demandes d’une autre cliente : jamais', async () => {
    const [a] = await base.db.insert(s.dossiers).values({ etat: 'AUTO' }).returning();
    const [b] = await base.db.insert(s.dossiers).values({ etat: 'AUTO' }).returning();
    const [autre] = await base.db.insert(s.dossiers).values({ etat: 'AUTO' }).returning();
    const montants = { totalPaye: 5000, portInitial: 590, dejaRembourse: 0 };
    const f1 = await creerFiche(base.db, { dossierId: a!.id, commande: '#30001', regle: 'non_retire_revenu', simulee: false, montants });
    const f2 = await creerFiche(base.db, { dossierId: b!.id, commande: '#30002', regle: 'non_retire_revenu', simulee: false, montants });
    await creerFiche(base.db, { dossierId: b!.id, commande: '#30003', regle: 'non_retire_revenu', simulee: true, montants });
    await creerFiche(base.db, { dossierId: autre!.id, commande: '#30004', regle: 'non_retire_revenu', simulee: false, montants });
    const l = await fichesDesDossiers(base.db, [a!.id, b!.id]);
    assert.deepEqual(l.map((f) => f.id), [f2.id, f1.id]);
    assert.deepEqual(await fichesDesDossiers(base.db, []), []);
  });
});

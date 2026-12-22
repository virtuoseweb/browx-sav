// Écran « Litiges Futurlog » (LITIGES-FUTURLOG-1222) par le RENDU RÉEL (react-dom/server) sur une base locale jetable (SAV_TEST_DATABASE_URL, migrée),
// remplie en SQL puis par le vrai magasin ; le bloc d'une demande rendu de même. Seuls la base de l'application (lib/base.ts), `server-only` et les
// actions serveur (aucune session ici) sont remplacés. Données fictives ; sans base, les tests de page sautent.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { after, before, describe, it } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import { changerEtatLitige, creerLitige, litigesDeLaDemande } from '../../store/litiges.ts';
import type { LitigeLu } from '../../store/litiges.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';
import { LITIGES, CAUSES, ETATS, BOUTONS_ETAT } from './vocabulaire-litiges.ts';
import { menuDe } from './role.ts';
import { perimetreEcran } from './perimetre.ts';
import { phraseJournal } from './journal-reglages.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-des-litiges-0123456789abcdef';
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
let reelle: Base | null = null;
(globalThis as unknown as Record<string, unknown>).__litiges = { base: () => { if (reelle === null) throw new Error('base lue'); return reelle; } };
registerHooks({
  resolve(specifier, context, suite) {
    if (specifier === 'server-only') return { url: 'data:text/javascript,export {}', shortCircuit: true };
    if (/^next\/[a-z-]+$/.test(specifier)) return suite(`${specifier}.js`, context);
    if (specifier.endsWith('/lib/base.ts')) return { url: `data:text/javascript,${encodeURIComponent('export const base = (...a) => globalThis.__litiges.base(...a);')}`, shortCircuit: true };
    if (specifier === './commandes-litiges.ts') return { url: `data:text/javascript,${encodeURIComponent('export const ajouterAuxLitiges = async () => {}; export const ecarterProposition = async () => {}; export const changerEtat = async () => {}; export const corrigerLitige = async () => {};')}`, shortCircuit: true };
    if (specifier === './commandes-litige.ts') return { url: `data:text/javascript,${encodeURIComponent('export const noterLitige = async () => {};')}`, shortCircuit: true };
    return suite(specifier, context);
  },
  load(url, context, suite) {
    if (url.startsWith('file:') && url.endsWith('.css')) return { format: 'module', source: 'export default {};', shortCircuit: true };
    if (!url.startsWith('file:') || !url.endsWith('.tsx')) return suite(url, context);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), {
      fileName: fileURLToPath(url), compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});

type Page = { default: (p: { searchParams: Promise<Record<string, string>> }) => Promise<unknown> };
const page = (await import(new URL('../app/(app)/litiges/page.tsx', import.meta.url).href)) as Page;
type Bloc = { LitigeDemande: (p: { dossierId: number; commandes: readonly string[]; litiges: readonly LitigeLu[] | null; retour: string | null }) => unknown };
const bloc = (await import(new URL('../app/(app)/dossiers/[id]/litige.tsx', import.meta.url).href)) as Bloc;
const rendre = async (q: Record<string, string> = {}): Promise<string> => renderToStaticMarkup((await page.default({ searchParams: Promise.resolve(q) })) as never);
const rendreBloc = (p: Parameters<Bloc['LitigeDemande']>[0]): string => renderToStaticMarkup(createElement(bloc.LitigeDemande as never, p));
const texte = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const section = (html: string, cle: string): string => new RegExp(`data-litiges="${cle}"[\\s\\S]*?</section>`).exec(html)?.[0] ?? '';

describe('menu, périmètre, mots et journal', () => {
  it('« Litiges Futurlog » juste après « Non expédiées », en bêta', () => {
    const e = menuDe('equipe')[0]!.entrees.map((x) => x.href);
    assert.equal(e[e.indexOf('/commandes-non-expediees') + 1], '/litiges');
    assert.equal(menuDe('equipe')[0]!.entrees.find((x) => x.href === '/litiges')!.libelle, 'Litiges Futurlog');
    assert.equal(perimetreEcran('/litiges'), 'beta');
  });
  it('aucun mot interdit pour l’équipe (« ticket » excepté : le mot de la page d’une demande), aucun tiret cadratin', () => {
    const tous = [LITIGES.intro, LITIGES.aideAVerifier, LITIGES.texteAide, LITIGES.noterAide, LITIGES.indisponible, LITIGES.sansMontant(2), LITIGES.ticket,
      ...Object.values(CAUSES), ...Object.values(ETATS), ...Object.values(BOUTONS_ETAT), ...Object.values(LITIGES.notes).map((n) => n.texte), LITIGES.texte.debut, LITIGES.texte.fin];
    for (const t of tous) {
      assert.deepEqual(trouverMotsInterdits(t).filter((m) => m.regle !== 'ticket'), [], t);
      assert.doesNotMatch(t, /—/, t);
    }
  });
  it('journal des réglages : une phrase sans code', () => {
    assert.equal(phraseJournal({ cle: 'litige_futurlog', avant: null, apres: 'a_reclamer', motif: 'litige 3' }).changement, 'noté : À réclamer');
    assert.equal(phraseJournal({ cle: 'litige_futurlog', avant: 'reclame', apres: 'accepte', motif: 'litige 3' }).changement, 'Réclamé → Accepté par Futurlog');
  });
});

describe('écran « Litiges Futurlog » rendu pour de vrai', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let dossierId = 0;
  before(async () => {
    base = ouvrir(URL_BASE!);
    reelle = base;
    await base.sql`truncate litiges_futurlog, fiches_remboursement, gestes, tickets_portail, tickets, decisions, dossiers_fils, dossiers, fils, passages, journal_reglages restart identity cascade`;
    const [d] = await base.sql`insert into dossiers (commande, etat, maj_le) values ('#15400', 'AUTO', now()) returning id`;
    dossierId = d!.id as number;
  });
  after(async () => { await base?.fermer(); });

  it('rien : trois totaux à zéro, sections vides dites, aucun texte à copier', async () => {
    const html = await rendre();
    for (const [cle, v] of [['a_reclamer', '0,00 €'], ['reclame', '0,00 €'], ['regle', '0,00 €']]) assert.match(html, new RegExp(`data-total="${cle}"><p class="carte-libelle">[^<]*</p><p class="valeur marge-nulle">${v}</p>`), cle);
    assert.match(texte(html), /Rien à vérifier\./);
    assert.match(texte(html), /Rien à réclamer\./);
    assert.equal(section(html, 'texte'), '');
    assert.doesNotMatch(html, /<form/);
  });

  it('proposition : cause choisie d’après la réclamation, montant prérempli, lien vers la demande', async () => {
    await base.sql`insert into tickets_portail (ticket_futurlog, statut, statut_brut, commande, cree_le, maj_le, messages, releve_le, dossier_id) values ('400001', 'en_cours', 'open', '#15400', now(), now(), 0, now(), ${dossierId})`;
    await base.sql`insert into fiches_remboursement (dossier_id, commande, regle, simulee, etat, montant_propose_centimes, validee_par, validee_le, faite_par, faite_le)
      values (${dossierId}, '#15400', 'perte_choix', false, 'faite', 1250, 'a@exemple.test', now(), 'a@exemple.test', now())`;
    const html = await rendre();
    const p = section(html, 'a_verifier');
    assert.match(p, /data-proposition="#15400"/);
    assert.match(p, /<option value="autre" selected="">Autre problème<\/option>/);
    assert.match(p, /name="montant"[^>]*value="12,50"/);
    assert.match(p, new RegExp(`href="/dossiers/${dossierId}"`));
    assert.match(texte(p), /Remboursée : 12,50 € · Ticket 400001/);
    assert.match(p, /data-ecarter-litige="#15400"[^>]*>Pas un litige</);
    assert.match(texte(p), /Ajouter aux litiges/);
  });

  it('litiges par état : seuls les boutons utiles, totaux, texte à copier des seules commandes à réclamer', async () => {
    const note = async (commande: string, montant: number | null) => (await creerLitige(base.db, { commande, cause: 'colis_perdu', montantCentimes: montant, ticketFuturlog: commande === '#15400' ? '400001' : null, dossierId, auteur: 'a@exemple.test' })).id;
    await note('#15400', 1250);
    await note('#15401', null);
    const reclame = await note('#15402', 2000);
    const regle = await note('#15403', 3000);
    const va = (id: number, attendu: 'a_reclamer' | 'reclame', vers: 'reclame' | 'regle', m?: number) => changerEtatLitige(base.db, { id, attendu, vers, auteur: 'a@exemple.test', le: new Date('2026-12-22T10:00:00Z'), montantRegleCentimes: m });
    await va(reclame, 'a_reclamer', 'reclame');
    await va(regle, 'a_reclamer', 'reclame');
    await va(regle, 'reclame', 'regle', 2500);
    const html = await rendre({ litige: 'ajoute' });
    assert.match(texte(html), /Litige noté\./);
    assert.match(html, /data-total="a_reclamer"><p class="carte-libelle">À réclamer<\/p><p class="valeur marge-nulle">12,50 €<\/p>/);
    assert.match(html, /data-total="reclame">.*?20,00 €/);
    assert.match(html, /data-total="regle">.*?25,00 €/);
    assert.match(texte(html), /1 litige sans montant/);
    assert.doesNotMatch(section(html, 'a_verifier'), /data-proposition/, 'déjà noté : plus proposé');
    const boutons = (s: string) => [...s.matchAll(/data-etat-litige="([a-z_]+)"/g)].map((m) => m[1]);
    assert.deepEqual(boutons(section(html, 'a_reclamer')), ['reclame', 'sans_suite', 'reclame', 'sans_suite']);
    assert.deepEqual(boutons(section(html, 'reclames')), ['accepte', 'refuse', 'regle', 'sans_suite']);
    assert.deepEqual(boutons(section(html, 'clos')), []);
    assert.match(texte(section(html, 'clos')), /#15403 · Colis perdu · Réglé 30,00 € · Reçu : 25,00 € · Clos le 22\/12\/2026/);
    const copie = /<textarea[^>]*data-texte-futurlog[^>]*>([\s\S]*?)<\/textarea>/.exec(html)![1]!;
    assert.match(copie, /- Commande #15400 : colis perdu, 12,50 € \(ticket 400001\)\n- Commande #15401 : colis perdu, montant à préciser\n/);
    assert.doesNotMatch(copie, /#15402|#15403/);
    assert.match(html, /name="attendu" value="reclame"/);
    assert.match(await rendre({ litige: '"><img x>' }), /data-note-litige="&quot;&gt;&lt;img x&gt;">Rien n’a été noté\./, 'code inconnu : échappé, message fixe');
  });

  it('bloc d’une demande : état et lien, bouton « Noter un litige Futurlog » avec les commandes de la demande ; sans table (null) : rien', async () => {
    const litiges = await litigesDeLaDemande(base.db, dossierId, ['#15400']);
    const html = rendreBloc({ dossierId, commandes: ['#15400', '#15999'], litiges, retour: null });
    assert.match(texte(html), /Litige Futurlog #15400 : Colis perdu, à réclamer\./);
    assert.match(html, /href="\/litiges"/);
    assert.match(texte(html), /Noter un litige Futurlog/);
    assert.match(html, /<option value="#15999">/);
    assert.equal(rendreBloc({ dossierId, commandes: ['#15400'], litiges: null, retour: null }), '');
    assert.equal(rendreBloc({ dossierId, commandes: [], litiges: [], retour: null }), '');
  });

  it('table absente : l’écran le dit, sans lever', async () => {
    await base.sql`alter table litiges_futurlog rename to litiges_futurlog_cachee`;
    try {
      assert.match(texte(await rendre()), /pas encore disponibles/);
    } finally {
      await base.sql`alter table litiges_futurlog_cachee rename to litiges_futurlog`;
    }
  });
});

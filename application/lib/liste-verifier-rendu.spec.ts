// Filtre « À vérifier » de l'onglet Simulé et export de la page Mise en service, par le RENDU RÉEL : la page `/dossiers` (server component rendu par react-dom/server,
// jamais lu comme texte) et le vrai gestionnaire GET de `/mise-en-service/export`, sur une base locale jetable. Seuls la base de l'application (lib/base.ts), le
// rôle (lib/role.ts, session) et `server-only` sont remplacés ; la lecture des cibles (store/mesure-juge.ts), la requête de la liste, le formulaire Sujet, les liens
// des deux filtres et les rapports sont les vrais. Tue : verifier forcé à faux dans la page, lien « À vérifier » sans `verifier=1`, champ caché du formulaire Sujet
// perdu, export sans le rapport des conclusions. Données synthétiques. SAV_TEST_DATABASE_URL pointe une base locale jetable déjà migrée ; sans elle, ce fichier ne fait rien.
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
import * as s from '../../store/schema.ts';
import { avisSimulations, concordances, simulations } from '../../store/schema-simulations.ts';
import { ECHANTILLON_SEMAINE } from '../../store/mesure-juge.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
let reelle: Base | null = null;
let role: 'admin' | 'equipe' | null = 'equipe';
let appelsReseau = 0;
const doublures = globalThis as unknown as Record<string, unknown>;
doublures.__listeVerifier = { base: () => { if (reelle === null) throw new Error('base lue'); return reelle; }, roleCourant: async () => role };
const module_ = (noms: string[]): string => `data:text/javascript,${encodeURIComponent(noms.map((n) => `export const ${n} = (...a) => globalThis.__listeVerifier.${n}(...a);`).join('\n'))}`;
registerHooks({
  resolve(specifier, context, suite) {
    if (specifier === 'server-only') return { url: 'data:text/javascript,export {}', shortCircuit: true };
    if (specifier === 'next/link') return suite('next/link.js', context);
    // Panneau « Réglages » de l'écran : il lit la session (next-auth) ; doublé ici, il a sa propre spec (lib/reglages-ecran.spec.ts).
    if (specifier.endsWith('/components/reglages-ecran.tsx')) return { url: 'data:text/javascript,export const ReglagesEcran = () => null;', shortCircuit: true };
    // Geste « Remettre en attente » (REGLEES-JUSTES-1222) : une action serveur, éprouvée par store/regler-demandes.test.ts ; doublée ici (session, next/cache).
    if (specifier.endsWith('/commandes-notifications.ts')) return { url: 'data:text/javascript,export const remettreEnAttenteAction = async () => {};', shortCircuit: true };
    if (specifier.endsWith('/lib/base.ts')) return { url: module_(['base']), shortCircuit: true };
    if (specifier.endsWith('/lib/role.ts') && (context.parentURL?.includes('/dossiers/(liste)/') || context.parentURL?.includes('/mise-en-service/export/'))) return { url: module_(['roleCourant']), shortCircuit: true };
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
// Aucun appel réseau réel : la lecture des noms (Shopify) démarre sous Suspense ; elle ne doit jamais atteindre le réseau.
const fetchOrigine = globalThis.fetch;
globalThis.fetch = (async () => { appelsReseau += 1; throw new Error('réseau interdit'); }) as typeof fetch;

const page = (await import(new URL('../app/(app)/dossiers/(liste)/page.tsx', import.meta.url).href)) as { default: (p: { searchParams: Promise<Record<string, string>> }) => Promise<unknown> };
const route = (await import(new URL('../app/(app)/mise-en-service/export/route.ts', import.meta.url).href)) as { GET: () => Promise<Response> };

const MAINTENANT = new Date();
const h = (heures: number) => new Date(MAINTENANT.getTime() - heures * 3_600_000);
const AVANT_LUNDI = new Date(MAINTENANT.getTime() - 20 * 86_400_000); // jugée bien avant le lundi de la semaine en cours : l'échantillon la tire
const V2 = (gravite: 'divergence_grave' | 'meme_issue', cause: 'ecriture_manquante' | 'meme_code') =>
  ({ codeEquipe: 'T19', gestesEquipe: [] as string[], substantielle: true, theme: 'sans_objet', issueEquipe: 'information', issueService: 'information', gravite, causeGravite: cause });

describe('filtre « À vérifier » : page et export rendus pour de vrai', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  const ids: Record<string, number> = {};
  let n = 0;
  async function demande(nom: string, o: { juge: 'grave' | 'meme'; avis?: boolean }) {
    n += 1;
    const filId = `fil-r-${n}`;
    await base.db.insert(s.fils).values({ id: filId, etat: 'AUTO' });
    const [d] = await base.db.insert(s.dossiers).values({ etat: 'AUTO', flux: null, ouvertLe: h(48), majLe: h(1) }).returning();
    await base.db.insert(s.dossiersFils).values({ dossierId: d!.id, filId });
    ids[nom] = d!.id;
    const [p] = await base.db.select().from(s.passages).limit(1);
    const [dec] = await base.db.insert(s.decisions).values({
      passageId: p!.id, filId, messageGmail: `m-${n}`, versionRouteur: 'v-test', route: 'exception', routeAujourdhui: 'exception', codeMessage: null, actions: [], motif: 'modele', regle: '§test',
      urgente: false, dossierId: d!.id, decideLe: h(10 + n),
    }).returning();
    const [sim] = await base.db.insert(simulations).values({
      decisionId: dec!.id, filId, rang: 1, rangsDuFil: 1, messageGmail: `sim-${n}`, contexteEquipeRetire: false, versionOmbre: 'v-ombre', passageId: p!.id, route: 'modele_brow_x',
      routeAujourdhui: 'modele_brow_x', codeMessage: 'T1', actions: [], urgente: false, motif: 'modele', regle: '§test', prenomPresent: false, etape: 'fin', sansClassifieur: false,
      source: 'chaine', calculeLe: h(10 + n), reponseEquipeLe: h(5), faitsNonDates: false,
    }).returning({ id: simulations.id });
    await base.db.insert(concordances).values({
      simulationId: sim!.id, versionJuge: 'juge-v2', verdictJuge: 'meme_processus', ecart: 'concordant', processusEquipe: 'suivi_info', intentionTraitee: 'suivi_colis', confiance: 'haute', jugeLe: AVANT_LUNDI,
      ...(o.juge === 'grave' ? V2('divergence_grave', 'ecriture_manquante') : V2('meme_issue', 'meme_code')),
    });
    if (o.avis === true) await base.db.insert(avisSimulations).values({ simulationId: sim!.id, auteur: 'myriam@exemple.test', verdict: 'juste' });
  }

  before(async () => {
    base = ouvrir(URL_BASE!);
    reelle = base;
    await base.sql`truncate passages, fils, decisions, simulations, concordances, avis_simulations, dossiers, dossiers_fils restart identity cascade`;
    await base.db.insert(s.passages).values({ statut: 'reussi', mode: 'ombre', debut: h(50), fin: h(50), comptes: {} });
    await demande('grave', { juge: 'grave' });
    await demande('graveAvis', { juge: 'grave', avis: true });
    for (let i = 0; i < 7; i += 1) await demande(`meme${i}`, { juge: 'meme' });
  });
  after(async () => { globalThis.fetch = fetchOrigine; await base?.fermer(); });

  const rendre = async (recherche: Record<string, string>): Promise<string> => renderToStaticMarkup(createElement('div', null, (await page.default({ searchParams: Promise.resolve(recherche) })) as never));
  const listees = (html: string): number[] => [...html.matchAll(/data-demande="(\d+)"/g)].map((m) => Number(m[1])).sort((a, b) => a - b);
  const lien = (html: string, v: string): string => new RegExp(`<a [^>]*href="([^"]*)"[^>]*data-verifier="${v}"|<a [^>]*data-verifier="${v}"[^>]*href="([^"]*)"`).exec(html)?.slice(1).find((x) => x !== undefined) ?? '';

  it('avec « À vérifier » : seules les demandes des cibles sont listées (la grave sans avis et les cinq de l’échantillon), l’explication et le champ caché du formulaire Sujet sont rendus', async () => {
    role = 'equipe';
    const html = await rendre({ vue: 'simule', verifier: '1' });
    const grave = ids.grave!;
    const echantillon = listees(html).filter((i) => i !== grave);
    assert.equal(listees(html).length, 1 + ECHANTILLON_SEMAINE, 'six demandes sur les neuf simulées');
    assert.ok(listees(html).includes(grave), 'la grave sans avis est listée');
    assert.ok(!listees(html).includes(ids.graveAvis!), 'la grave déjà revue ne l’est pas');
    assert.equal(echantillon.filter((i) => Object.entries(ids).some(([k, v]) => v === i && k.startsWith('meme'))).length, ECHANTILLON_SEMAINE);
    assert.match(html, /data-explication-verifier/);
    assert.match(html, /<input type="hidden" name="verifier" value="1"\/?>/, 'le formulaire Sujet garde le filtre');
    assert.equal(appelsReseau, 0, 'aucun appel réseau');
  });

  it('sans le filtre : les neuf demandes, ni explication ni champ caché ; le lien « À vérifier » porte verifier=1, « Toutes » non', async () => {
    const html = await rendre({ vue: 'simule' });
    assert.equal(listees(html).length, 9);
    assert.doesNotMatch(html, /data-explication-verifier/);
    assert.doesNotMatch(html, /name="verifier"/);
    assert.match(lien(html, 'a-verifier'), /[?;]verifier=1(&|$)/, 'le lien « À vérifier » active le filtre');
    assert.ok(lien(html, 'toutes').length > 0 && !/verifier/.test(lien(html, 'toutes')), 'le lien « Toutes » le retire');
    const filtre = await rendre({ vue: 'simule', verifier: '1' });
    assert.match(lien(filtre, 'a-verifier'), /verifier=1/, 'le lien reste actif sous le filtre');
    assert.ok(!/verifier/.test(lien(filtre, 'toutes')));
  });

  it('hors de l’onglet Simulé, verifier=1 ne filtre rien et n’écrit aucun champ caché', async () => {
    const html = await rendre({ verifier: '1' });
    assert.doesNotMatch(html, /name="verifier"|data-explication-verifier/);
  });

  it('export : refus nu hors administration ; en administration, les trois rapports, dont les conclusions avec la grave sous « Divergences à vérifier »', async () => {
    role = null;
    assert.equal((await route.GET()).status, 401);
    role = 'equipe';
    assert.equal((await route.GET()).status, 403);
    role = 'admin';
    const r = await route.GET();
    assert.equal(r.status, 200);
    const texte = await r.text();
    assert.match(texte, /^# Conclusions : ce qu'il reste à faire$/m, 'le rapport des conclusions est dans l’export');
    assert.match(texte, /^# Juge de l'ombre : gravité, fiabilité, sorties d'exception$/m);
    assert.match(texte, /## Divergences à vérifier\n\n- ecriture_manquante : 1 demande, 1 étape/, 'la grave sans avis est la seule divergence à vérifier');
    assert.match(texte, /\| revoir_divergence \| ecriture_manquante \| 1 \| 1 \|/);
    assert.doesNotMatch(texte, /myriam@exemple\.test/);
  });
});

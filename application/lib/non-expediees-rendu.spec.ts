// Page « Commandes non expédiées » (COMMANDES-NON-EXPEDIEES-1219) par le RENDU RÉEL : le server component rendu par react-dom/server sur une base locale jetable
// (SAV_TEST_DATABASE_URL, migrée), remplie par les vraies écritures du relevé (store/commandes-non-expediees.ts). Seuls la base de l'application (lib/base.ts),
// `server-only` et l'action serveur (aucune session ici) sont remplacés. Aucun appel réseau. Données fictives ; sans base, les tests de page sautent.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { after, before, describe, it } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import { garderNonExpediees } from '../../store/commandes-non-expediees.ts';
import { demanderTicketCommande } from '../../store/tickets-commandes.ts';
import { garderErreurs } from '../../store/alertes-futurlog.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';
import { NON_EXPEDIEES } from './vocabulaire-non-expediees.ts';
import { menuDe } from './role.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
let reelle: Base | null = null;
let appelsReseau = 0;
(globalThis as unknown as Record<string, unknown>).__nonexp = { base: () => { if (reelle === null) throw new Error('base lue'); return reelle; } };
registerHooks({
  resolve(specifier, context, suite) {
    if (specifier === 'server-only') return { url: 'data:text/javascript,export {}', shortCircuit: true };
    if (/^next\/[a-z-]+$/.test(specifier)) return suite(`${specifier}.js`, context);
    if (specifier.endsWith('/lib/base.ts')) return { url: `data:text/javascript,${encodeURIComponent('export const base = (...a) => globalThis.__nonexp.base(...a);')}`, shortCircuit: true };
    if (specifier === './envoi-ticket.ts') return { url: `data:text/javascript,${encodeURIComponent('export const envoyerTicketCommande = async () => {};')}`, shortCircuit: true };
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
const fetchOrigine = globalThis.fetch;
globalThis.fetch = (async () => { appelsReseau += 1; throw new Error('réseau interdit'); }) as typeof fetch;

type Page = { default: (p: { searchParams: Promise<Record<string, string>> }) => Promise<unknown> };
const page = (await import(new URL('../app/(app)/commandes-non-expediees/page.tsx', import.meta.url).href)) as Page;
const rendre = async (q: Record<string, string> = {}): Promise<string> => renderToStaticMarkup((await page.default({ searchParams: Promise.resolve(q) })) as never);
const lignes = (html: string, attr: string): string[] => [...html.matchAll(new RegExp(`${attr}="([^"]*)"`, 'g'))].map((m) => m[1]!);
const texte = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&amp;/g, (x) => (x === '&amp;' ? '&' : "'")).replace(/\s+/g, ' ');
const L = (commande: string, creeeLe: string, joursOuvres = 3) => ({ commande, creeeLe, joursOuvres });

describe('navigation', () => {
  it('l\'entrée « Non expédiées » est dans le menu de l\'équipe, vers /commandes-non-expediees', () => {
    assert.ok(menuDe('equipe')[0]!.entrees.some((e) => e.href === '/commandes-non-expediees' && e.libelle === 'Non expédiées'));
  });
  it('mots de l\'écran : aucun mot interdit pour l\'équipe', () => {
    const tous = [NON_EXPEDIEES.intro(2), NON_EXPEDIEES.intro(1), NON_EXPEDIEES.coupee, NON_EXPEDIEES.vide, NON_EXPEDIEES.indisponible, NON_EXPEDIEES.preparer, NON_EXPEDIEES.envoyer,
      ...Object.values(NON_EXPEDIEES.notes), ...Object.values(NON_EXPEDIEES.coupureEnvois), NON_EXPEDIEES.retard(1), NON_EXPEDIEES.retard(3), NON_EXPEDIEES.nombre(2)];
    // « ticket Futurlog » est le mot de la page d'une demande (« Ouvrir un ticket Futurlog ») et celui demandé par Brow.X pour ce bouton : seule cette règle est écartée.
    for (const t of tous) assert.deepEqual(trouverMotsInterdits(t).filter((m) => m.regle !== 'ticket'), [], t);
  });
});

describe('page « Commandes non expédiées » rendue pour de vrai', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(async () => {
    base = ouvrir(URL_BASE!);
    reelle = base;
    await base.sql`truncate tickets_manuels, tickets, lectures_gardees, parametres restart identity cascade`;
  });
  after(async () => {
    globalThis.fetch = fetchOrigine;
    await base?.fermer();
  });

  it('jamais relevé : « Pas encore relevé », liste vide, relevé coupé signalé (absent = coupé)', async () => {
    const html = await rendre();
    assert.match(html, /data-derniere-lecture="jamais"/);
    assert.match(texte(html), /Pas encore relevé/);
    assert.match(texte(html), /relevé des commandes non expédiées est coupé/);
    assert.match(texte(html), /Aucune commande payée n’attend/);
    assert.doesNotMatch(html, /data-commande-non-expediee/);
    assert.match(texte(html), /plus de 2 jours ouvrés/);
  });

  it('liste relevée : une carte par commande, plus ancienne d\'abord, un formulaire prérempli (titre, message, commande cachée) qui ne part qu\'au bouton « Envoyer à Futurlog »', async () => {
    await base.sql`insert into parametres (cle, valeur) values ('commandes_non_expediees_actives', 'oui'), ('commandes_non_expediees_jours', '3'), ('envoi_manuel_actif', 'oui')`;
    await garderNonExpediees(base.db, [L('#15401', '2026-12-07T09:00:00.000Z', 6), L('#15402', '2026-12-10T09:00:00.000Z', 3)], new Date());
    const html = await rendre();
    assert.deepEqual(lignes(html, 'data-commande-non-expediee'), ['#15401', '#15402']);
    assert.match(texte(html), /plus de 3 jours ouvrés/);
    assert.doesNotMatch(texte(html), /est coupé/);
    assert.match(html, /data-non-expediees="2"/);
    assert.match(texte(html), /2 commandes/);
    assert.match(texte(html), /07\/12\/2026[^·]*· 6 jours ouvrés/);
    assert.equal((html.match(/<form /g) ?? []).length, 2);
    assert.match(html, /<input type="hidden" name="commande" value="#15401"\/>/);
    assert.match(html, /name="sujet"[^>]*value="Commande payée non expédiée"/);
    assert.match(html, /La commande #15401 passée le 07\/12\/2026 n’est pas expédiée à ce jour\./);
    assert.equal((html.match(/data-envoyer-non-expediee="#1540\d"/g) ?? []).length, 2);
    assert.doesNotMatch(html, /data-envoyer-non-expediee="[^"]*"[^>]*disabled/);
    assert.deepEqual(trouverMotsInterdits(texte(html)).filter((m) => m.regle !== 'ticket'), []);
  });

  it('un ticket demandé sort la commande de la liste à l\'affichage suivant, sans nouveau relevé ; jamais un second formulaire pour elle', async () => {
    assert.equal((await demanderTicketCommande(base.db, { auteur: 'equipe@brow.test', commande: '#15401', sujet: 'Commande payée non expédiée', texte: 'Bonjour' })).ok, true);
    const html = await rendre();
    assert.deepEqual(lignes(html, 'data-commande-non-expediee'), ['#15402']);
    assert.equal((html.match(/<form /g) ?? []).length, 1);
  });

  it('envois de l\'équipe coupés ou service en pause : boutons désactivés et la raison dite ; retours de l\'action : notes lisibles', async () => {
    await base.sql`update parametres set valeur = 'non' where cle = 'envoi_manuel_actif'`;
    const coupe = await rendre();
    assert.match(coupe, /data-envoyer-non-expediee="#15402"[^>]*disabled|disabled[^>]*data-envoyer-non-expediee="#15402"/);
    assert.match(texte(coupe), /envois depuis l’application sont coupés/);
    await base.sql`update parametres set valeur = 'oui' where cle = 'envoi_manuel_actif'`;
    await base.sql`insert into parametres (cle, valeur) values ('interrupteur_arret', 'oui')`;
    assert.match(texte(await rendre()), /Le service est en pause/);
    await base.sql`delete from parametres where cle = 'interrupteur_arret'`;
    for (const [q, m] of [['planifie', /part vers Futurlog dans quelques minutes/], ['attente', /prochaine tournée/], ['deja_planifie', /Un ticket existe déjà/], ['a_completer', /à compléter/]] as const) {
      assert.match(texte(await rendre({ ticket: q })), m, q);
    }
    assert.doesNotMatch(await rendre({ ticket: 'inconnu<script>' }), /data-note-non-expediees/);
  });

  it('« À corriger chez Futurlog » (ALERTES-FUTURLOG-1224) : montrée même si le relevé des non expédiées est coupé', async () => {
    await base.sql`delete from parametres where cle = 'commandes_non_expediees_actives'`;
    await garderErreurs(base.db, ['#15409'], new Date());
    const html = await rendre();
    assert.match(texte(html), /relevé des commandes non expédiées est coupé/);
    assert.deepEqual(lignes(html, 'data-commande-a-corriger'), ['#15409']);
    assert.deepEqual(lignes(html, 'data-commande-non-expediee'), ['#15402'], 'les deux listes restent distinctes');
  });

  it('aucun appel réseau pendant le rendu', () => {
    assert.equal(appelsReseau, 0);
  });
});

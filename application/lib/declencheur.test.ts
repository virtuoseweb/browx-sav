// Garde de la suite racine (`npm test` à la racine du dépôt) : application/lib/declencheur.ts est le seul module du dépôt qui appelle l'API
// workflow_dispatch de GitHub, et il ne vise que passage.yml. Lecture des sources seulement : aucun import de Next ni de l'application.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';

const MODULE = 'application/lib/declencheur.ts';
const APPEL = /actions\/workflows|\/dispatches\b|workflow_dispatch|api\.github\.com/;

function sources(): string[] {
  const racine = new URL('../../', import.meta.url);
  const liste: string[] = [];
  // Tout dossier de premier niveau et les fichiers de la racine, sauf node_modules, .git, data et .claude (worktrees d'agents, ignorés par git : des copies du dépôt, jamais du code livré) : un nouveau dossier de code est scanné
  // d'office, hors sortie de build de Next (application/.next) et hors tests.
  for (const e of readdirSync(racine, { withFileTypes: true })) {
    if (!e.isDirectory()) {
      if (/\.(?:ts|tsx|mts|cts|mjs|cjs|js|jsx)$/.test(e.name) && !/\.(?:test|spec)\.[a-z]+$/.test(e.name)) liste.push(e.name);
      continue;
    }
    if (['node_modules', '.git', 'data', '.claude'].includes(e.name)) continue;
    for (const n of readdirSync(new URL(`${e.name}/`, racine), { recursive: true, encoding: 'utf8' })) {
      if (/\.(?:ts|tsx|mts|cts|mjs|cjs|js|jsx)$/.test(n) && !/\.(?:test|spec)\.[a-z]+$/.test(n) && !n.includes('node_modules') && !/(?:^|\/)\.next\//.test(n)) {
        liste.push(`${e.name}/${n}`);
      }
    }
  }
  return liste;
}

describe('seul déclencheur de passage du dépôt', () => {
  it('aucun autre module n\'appelle actions/workflows ni l\'API GitHub', () => {
    const racine = new URL('../../', import.meta.url);
    const liste = sources();
    assert.ok(liste.includes(MODULE) && liste.includes('jobs/passage.ts') && liste.includes('application/app/(app)/page.tsx'), 'la garde voit le moteur et l\'application');
    assert.deepEqual(liste.filter((f) => f !== MODULE && APPEL.test(readFileSync(new URL(f, racine), 'utf8'))), []);
  });

  it('le module ne vise que passage.yml/dispatches, en POST, et n\'écrit le jeton que dans l\'en-tête Authorization', () => {
    const source = readFileSync(new URL('./declencheur.ts', import.meta.url), 'utf8');
    const urls = [...source.matchAll(/https:\/\/[^'"`\s]+/g)].map((m) => m[0]);
    assert.deepEqual(urls, ['https://api.github.com/repos/virtuoseweb/browx-sav/actions/workflows/passage.yml/dispatches']);
    assert.deepEqual([...source.matchAll(/method: '([A-Z]+)'/g)].map((m) => m[1]), ['POST']);
    assert.deepEqual([...source.matchAll(/\$\{jeton\}/g)].map((m) => source.slice(m.index! - 23, m.index)), ['Authorization: `Bearer ']);
    assert.doesNotMatch(source, /console\.|NEXT_PUBLIC_/);
  });

  it('neuf appelants seulement plus le cron de Vercel (planifie), chacun avec son mode littéral : réglages (courant), apprentissage de l\'historique (ombre_historique, administration), envoi manuel de l\'équipe (manuels), relance d\'un fil (fil), validation d\'une réclamation (fil), campagnes (campagne, manuels), actions à confirmer et remboursement fait (manuels, H12 b lot F)', () => {
    const racine = new URL('../../', import.meta.url);
    const tous = sources().filter((f) => f !== MODULE && /\blancerPassage\(/.test(readFileSync(new URL(f, racine), 'utf8'))).sort();
    // « Tout actualiser » (PASSAGE-FORCE-1215, Simon, 2026-12-15) : le passage dans le mode en vigueur, comme les Réglages, intention journalisée
    // avant l'appel, issue notée après, une seule fois.
    const ACTUALISER = 'application/app/(app)/actualisation/commandes-actualisation.ts';
    assert.ok(tous.includes(ACTUALISER));
    const act = readFileSync(new URL(ACTUALISER, racine), 'utf8');
    assert.deepEqual([...act.matchAll(/lancerPassage\(([^)]*)\)/g)].map((m) => m[1]), ["jeton, 'courant'"]);
    const oa = ["journaliserLancement(db, { auteur: adresse, role, mode: 'courant' })", "lancerPassage(jeton, 'courant')", 'noterIssueLancement(db, id, issue)'].map((x) => act.indexOf(x));
    assert.ok(oa.every((i) => i > 0), String(oa));
    assert.deepEqual([...oa].sort((a, b) => a - b), oa);
    // Cron de Vercel (DECLENCHEUR-VERCEL-1215) : `planifie` seulement, jamais forcé, gardé par CRON_SECRET avant tout appel.
    const CRON = 'application/app/api/cron/passage/route.ts';
    assert.ok(tous.includes(CRON));
    const cron = readFileSync(new URL(CRON, racine), 'utf8');
    assert.deepEqual([...cron.matchAll(/lancerPassage\(([^)]*)\)/g)].map((m) => m[1]), ["jeton, 'planifie'"]);
    assert.ok(cron.indexOf('autoriseCron(') > 0 && cron.indexOf('autoriseCron(') < cron.indexOf('lancerPassage(jeton'));
    // Messages de l'équipe à Futurlog (FIL-FUTURLOG-1218) : `manuels` seulement, une fois, intention journalisée avant l'appel, issue notée ensuite.
    const FUTURLOG = 'application/app/(app)/dossiers/[id]/commandes-futurlog.ts';
    assert.ok(tous.includes(FUTURLOG));
    const fl = readFileSync(new URL(FUTURLOG, racine), 'utf8');
    assert.deepEqual([...fl.matchAll(/lancerPassage\(([^)]*)\)/g)].map((m) => m[1]), ["jeton, 'manuels'"]);
    const of = ['demanderTicketManuel(', 'jetonDeclencheur(process.env)', 'journaliserLancementManuel(db', "lancerPassage(jeton, 'manuels')", 'noterIssueLancement(db'].map((x) => fl.indexOf(x));
    assert.ok(of.every((i) => i > 0), String(of));
    assert.deepEqual([...of].sort((a, b) => a - b), of);
    // Ticket d'une commande non expédiée (COMMANDES-NON-EXPEDIEES-1219) : `manuels` seulement, une fois, au clic d'une personne, intention journalisée avant.
    const NON_EXPEDIEES = 'application/app/(app)/commandes-non-expediees/envoi-ticket.ts';
    assert.ok(tous.includes(NON_EXPEDIEES));
    const ne = readFileSync(new URL(NON_EXPEDIEES, racine), 'utf8');
    assert.deepEqual([...ne.matchAll(/lancerPassage\(([^)]*)\)/g)].map((m) => m[1]), ["jeton, 'manuels'"]);
    const on = ['demanderTicketCommande(', 'jetonDeclencheur(process.env)', 'journaliserLancementManuel(db', "lancerPassage(jeton, 'manuels')", 'noterIssueLancement(db'].map((x) => ne.indexOf(x));
    assert.ok(on.every((i) => i > 0), String(on));
    assert.deepEqual([...on].sort((a, b) => a - b), on);
    // « Actualiser » d'un dossier (ACTUALISER-TRAITE-1223, Brow.X, 2026-12-23) : `fil` seulement, une fois, seulement si une demande attend et sans relance récente ;
    // intention journalisée avant l'appel, issue notée ensuite.
    const ACTUALISER_DOSSIER = 'application/app/(app)/dossiers/[id]/commandes-actualiser.ts';
    assert.ok(tous.includes(ACTUALISER_DOSSIER));
    const ad = readFileSync(new URL(ACTUALISER_DOSSIER, racine), 'utf8');
    assert.deepEqual([...ad.matchAll(/lancerPassage\(([^;]*)\);/g)].map((m) => m[1]), ["jeton, { mode: 'fil', fil: filId }"]);
    const od = ['await filATraiter(', 'await relanceRecente(', 'jetonDeclencheur(process.env)', 'await journaliserRelanceFil(', "lancerPassage(jeton, { mode: 'fil', fil: filId })", 'await noterIssueLancement('].map((x) => ad.indexOf(x));
    assert.ok(od.every((i) => i > 0), String(od));
    assert.deepEqual([...od].sort((a, b) => a - b), od);
    const appelants = tous.filter((f) => f !== ACTUALISER && f !== CRON && f !== FUTURLOG && f !== NON_EXPEDIEES && f !== ACTUALISER_DOSSIER);
    assert.deepEqual(appelants, [
      'application/app/(app)/campagnes/commandes-campagne.ts',
      'application/app/(app)/dossiers/[id]/commandes-envoi-manuel.ts', 'application/app/(app)/dossiers/[id]/commandes-relance.ts',
      'application/app/(app)/dossiers/[id]/commandes-validation.ts', 'application/app/(app)/reglages/commandes-historique.ts', 'application/app/(app)/reglages/commandes-reglages.ts',
      'application/app/(app)/remboursements/commandes-geste.ts', 'application/app/(app)/remboursements/commandes-remboursement.ts',
    ]);
    // H12 b, lot F : un clic sur une action préparée, et « Je l'ai fait dans Shopify » d'une fiche née d'une annulation, lancent `manuels` seulement,
    // une fois, intention journalisée avant l'appel et issue notée ensuite (comme l'envoi manuel).
    for (const f of appelants.slice(6)) {
      const src = readFileSync(new URL(f, racine), 'utf8');
      assert.deepEqual([...src.matchAll(/lancerPassage\(([^)]*)\)/g)].map((m) => m[1]), ["jeton, 'manuels'"], f);
      const o = ['jetonDeclencheur(process.env)', 'journaliserLancementManuel(db', "lancerPassage(jeton, 'manuels')", 'noterIssueLancement(db'].map((x) => src.indexOf(x));
      assert.ok(o.every((i) => i > 0), `${f} ${o}`);
      assert.deepEqual([...o].sort((a, b) => a - b), o, f);
    }
    // Lot L9 : `campagne` à la création d'une relance (intention journalisée par creerCampagne, issue notée ensuite), `manuels` UNE fois à la
    // fin d'une campagne message (terminerCampagne ne rend `lancer` qu'une fois), journalisé comme l'envoi manuel.
    const campagne = readFileSync(new URL(appelants[0]!, racine), 'utf8');
    assert.deepEqual([...campagne.matchAll(/lancerPassage\(([^;]*)\);/g)].map((m) => m[1]), ["jeton, { mode: 'campagne', campagne: r.id }", "jeton, 'manuels'", "jeton, { mode: 'campagne', campagne: id }"]);
    // Relance du passage d'une campagne `relance` restée en cours : contrôles, intention journalisée (`reprise`), appel, issue sur la même ligne.
    const ordreR = ['export async function reprendreRelance(', 'controlerRelanceCampagne(', 'journaliserRelanceCampagne(', "lancerPassage(jeton, { mode: 'campagne', campagne: id })", 'noterIssueLancement(db, j, lancement)'].map((x) => campagne.lastIndexOf(x));
    assert.ok(ordreR.every((i) => i > 0), String(ordreR));
    assert.deepEqual([...ordreR].sort((a, b) => a - b), ordreR);
    const ordreC = ['creerCampagne(', "mode: 'campagne'", 'terminerCampagne(', 'if (!r.lancer)', 'journaliserLancementManuel(', "lancerPassage(jeton, 'manuels')"].map((x) => campagne.indexOf(x));
    assert.ok(ordreC.every((i) => i > 0), String(ordreC));
    assert.deepEqual([...ordreC].sort((a, b) => a - b), ordreC);
    const manuel = readFileSync(new URL(appelants[1]!, racine), 'utf8');
    assert.deepEqual([...manuel.matchAll(/lancerPassage\(([^)]*)\)/g)].map((m) => m[1]), ["jeton, 'manuels'"]);
    const relance = readFileSync(new URL(appelants[2]!, racine), 'utf8');
    assert.deepEqual([...relance.matchAll(/lancerPassage\(([^;]*)\);/g)].map((m) => m[1]), ["jeton, { mode: 'fil', fil: filId }"]);
    // Contrôles et intention AVANT l'appel : refus nommés (lib/relance-fil.ts), journal relance_fil, puis l'issue sur la même ligne.
    const ordre = ['controlerRelance(', 'journaliserRelanceFil(', 'lancerPassage(', 'noterIssueLancement('].map((x) => relance.indexOf(x));
    assert.ok(ordre.every((i) => i > 0), String(ordre));
    assert.deepEqual([...ordre].sort((a, b) => a - b), ordre);
    // Migration 0038 : la validation d'une réclamation lance le même passage `fil`, une seule fois, après ses contrôles et l'écriture de la ligne ;
    // l'intention est journalisée avant l'appel et l'issue notée sur la même ligne (fonction `lancer`).
    const validation = readFileSync(new URL(appelants[3]!, racine), 'utf8');
    assert.deepEqual([...validation.matchAll(/lancerPassage\(([^;]*)\);/g)].map((m) => m[1]), ["jeton, { mode: 'fil', fil: filId }"]);
    const ordreL = ['async function lancer(', 'jetonDeclencheur(', 'journaliserRelanceFil(', 'lancerPassage(', 'noterIssueLancement('].map((x) => validation.indexOf(x));
    assert.ok(ordreL.every((i) => i > 0), String(ordreL));
    assert.deepEqual([...ordreL].sort((a, b) => a - b), ordreL);
    const ordreV = ['export async function valider(', 'jetonDeclencheur(process.env) === null', 'preparerValidation(', 'reserverValidation(db', 'await lancer(db'].map((x) => validation.indexOf(x, validation.indexOf('export async function valider(')));
    assert.ok(ordreV.every((i) => i > 0), String(ordreV));
    assert.deepEqual([...ordreV].sort((a, b) => a - b), ordreV);
    // Apprentissage de l'historique : administration seule, intention journalisée avant l'appel, issue notée ensuite, un seul appel, mode littéral.
    const hist = readFileSync(new URL(appelants[4]!, racine), 'utf8');
    assert.deepEqual([...hist.matchAll(/lancerPassage\(([^)]*)\)/g)].map((m) => m[1]), ["jeton, 'ombre_historique'"]);
    const oh = ["role !== 'admin'", 'jetonDeclencheur(process.env)', "mode: 'ombre_historique'", "lancerPassage(jeton, 'ombre_historique')", 'noterIssueLancement(db, id, issue)'].map((x) => hist.indexOf(x));
    assert.ok(oh.every((i) => i > 0), String(oh));
    assert.deepEqual([...oh].sort((a, b) => a - b), oh);
    const reglages = readFileSync(new URL(appelants[5]!, racine), 'utf8');
    assert.deepEqual([...reglages.matchAll(/lancerPassage\(jeton, [^;]*;/g)].map((m) => m[0]), ["lancerPassage(jeton, 'courant');"]);
    assert.match(reglages, /journaliserLancement\(db, \{ auteur: adresse, role, mode: 'courant' \}\)/);
    assert.doesNotMatch(reglages, /manuels|champ\(f, 'mode'\)/);
  });

  it('le workflow offre manuels, courant et fil (entrée fil passée par l\'environnement, jamais interpolée dans run) ; le bouton des réglages n\'offre que courant', () => {
    const yml = readFileSync(new URL('.github/workflows/passage.yml', new URL('../../', import.meta.url)), 'utf8');
    assert.match(yml, /options:\n(?:\s+- \w+\n)*\s+- manuels\n\s+- courant\n\s+- fil\n\s+- campagne\n/);
    assert.match(yml, /^ {10}PASSAGE_CAMPAGNE: \$\{\{ github\.event_name == 'workflow_dispatch' && inputs\.campagne \|\| '' \}\}$/m);
    assert.match(yml, /^ {10}PASSAGE_FIL: \$\{\{ github\.event_name == 'workflow_dispatch' && inputs\.fil \|\| '' \}\}$/m);
    assert.doesNotMatch(yml, /run:[^\n]*inputs\./);
    // Lot L9 : un groupe par campagne, comme par fil (un groupe unique remplacerait en silence un run en attente).
    assert.match(yml, /group: \$\{\{ inputs\.mode == 'manuels' && 'passage-manuels' \|\| inputs\.mode == 'fil' && format\('passage-fil-\{0\}', inputs\.fil\) \|\| inputs\.mode == 'campagne' && format\('passage-campagne-\{0\}', inputs\.campagne\) \|\| 'passage' \}\}/);
    const reglages = readFileSync(new URL('store/reglages.ts', new URL('../../', import.meta.url)), 'utf8');
    assert.match(reglages, /export const MODES_LANCEMENT = \['courant', 'ombre_historique'\] as const;/);
    const schema = readFileSync(new URL('store/schema.ts', new URL('../../', import.meta.url)), 'utf8');
    assert.match(schema, /export const MODES_PASSAGE = \['ombre', 'brouillon', 'envoi'\] as const;/);
  });
});

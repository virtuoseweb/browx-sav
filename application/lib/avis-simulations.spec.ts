// Garde de source de l'avis de l'équipe sur une carte « Le service aurait… » : la Server Action se poste sans passer par la page, donc la session et le
// rôle sont relus côté serveur avant toute écriture ; la carte doit appartenir à la demande ; aucune action externe ne passe par ce module. Un seul point
// d'insertion dans la vue de la demande, et l'application ne nomme jamais la table de première lecture du routeur. Un mutant qui retire un de ces
// éléments rend la suite rouge (chaque contrôle est rejoué sur une source mutée).
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const racine = fileURLToPath(new URL('..', import.meta.url));
const lire = (chemin: string): string => readFileSync(join(racine, chemin), 'utf8');
const ACTION = 'app/(app)/dossiers/[id]/commandes-avis.ts';

const COEUR = 'lib/avis-action.ts';

// L'action relit la session puis délègue au corps (lib/avis-action.ts, exécuté sur base réelle par avis-action.spec.ts) ; la garde vérifie le câblage.
export function verifier(source: string, coeur: string): string[] {
  const m: string[] = [];
  const membre = /async function membre\(\)[^{]*\{\n([\s\S]*?)\n\}\n/.exec(source)?.[1] ?? null;
  if (membre === null) return ['membre() absent'];
  if (!/await auth\(\)/.test(membre)) m.push('membre ne relit pas auth()');
  if (!/roleDe\(adresse, autorisee\(adresse\), process\.env\.ADRESSES_ADMIN\) === null\) redirect\('\/connexion'\)/.test(membre)) m.push('membre ne refuse pas une session sans rôle');
  if (!/return adresse;/.test(membre)) m.push('membre ne rend pas l\'adresse');
  const action = /export async function donnerAvis\([^)]*\)[^{]*\{\n([\s\S]*?)\n\}\n/.exec(source)?.[1] ?? null;
  if (action === null) return [...m, 'donnerAvis absente'];
  const premiere = action.split('\n').find((l) => l.trim() !== '' && !l.trim().startsWith('//'))!.trim();
  if (premiere !== 'const auteur = await membre();') m.push(`première instruction « ${premiere} »`);
  if (action.indexOf('base()') < action.indexOf('await membre()')) m.push('accès à la base avant la session');
  if (!/await traiterAvis\(db, auteur, f\)/.test(action)) m.push('auteur non posé par la session (corps non appelé avec l\'auteur de membre())');
  if (!/redirect\(issue\.url\);/.test(action) || /\btry\s*\{/.test(action)) m.push('redirection hors du try absente');
  if (!/lireCartes\(db, vue\.fils\)/.test(coeur) || !/cleDeCible\(c\.cible\) === cleDeCible\(cible\)/.test(coeur)) m.push('la carte n\'est pas contrôlée contre la demande');
  if (!/cible_inconnue/.test(coeur)) m.push('carte étrangère non refusée');
  if (!/ecrireAvis\(db, \{ auteur,/.test(coeur) || /champ\(f, 'auteur'\)/.test(coeur)) m.push('auteur lu dans le formulaire');
  if ((source.match(/^export async function /gm) ?? []).length !== 1) m.push('une seule action exportée attendue');
  if (!/^'use server';/.test(source)) m.push('use server absent');
  const envoi = /import .*(gmail|shopify|futurlog|envoi|disjoncteur|reglages\.ts'.*ecrire)/i;
  if (envoi.test(source.replace(/\{ roleDe \} from '[^']*reglages\.ts'/, '')) || envoi.test(coeur)) m.push('import d\'un module d\'envoi ou de réglage');
  return m;
}

describe('action « donnerAvis » : garde de source', () => {
  const source = lire(ACTION);
  const coeur = lire(COEUR);
  it('la source actuelle passe la garde', () => assert.deepEqual(verifier(source, coeur), []));
  const mutants: Array<[string, (s: string) => string, (c: string) => string, RegExp]> = [
    ['session retirée', (s) => s.replace('const auteur = await membre();', "const auteur = 'x@exemple.test';"), (c) => c, /première instruction/],
    ['rôle non testé', (s) => s.replace(/if \(roleDe\([^\n]*\n/, ''), (c) => c, /sans rôle/],
    ['auteur ignoré par l\'action', (s) => s.replace('traiterAvis(db, auteur, f)', "traiterAvis(db, 'x@exemple.test', f)"), (c) => c, /auteur/],
    ['carte non contrôlée', (s) => s, (c) => c.replace(/if \(!cartes\.some[^\n]*\n/, ''), /pas contrôlée|étrangère/],
    ['auteur lu dans le formulaire', (s) => s, (c) => c.replace('{ auteur,', "{ auteur: champ(f, 'auteur'),"), /auteur/],
    ['redirection retirée', (s) => s.replace('redirect(issue.url); // hors de tout try : redirect lève NEXT_REDIRECT', ''), (c) => c, /redirection/],
    ['directive retirée', (s) => s.replace("'use server';", ''), (c) => c, /use server/],
    ['envoi importé', (s) => s.replace("import { revalidatePath }", "import { envoyerGmail } from '../../../../../connectors/gmail.ts';\nimport { revalidatePath }"), (c) => c, /envoi/],
    ['envoi importé par le corps', (s) => s, (c) => c.replace("import type { Db }", "import { envoyerGmail } from '../../connectors/gmail.ts';\nimport type { Db }"), /envoi/],
  ];
  for (const [nom, muterAction, muterCoeur, attendu] of mutants) {
    it(`mutant tué : ${nom}`, () => {
      const m = verifier(muterAction(source), muterCoeur(coeur));
      assert.ok(m.some((x) => attendu.test(x)), `mutant survivant : ${nom} (${JSON.stringify(m)})`);
    });
  }
});

function fichiers(dir: string, sortie: string[] = []): string[] {
  for (const nom of readdirSync(dir)) {
    if (nom === 'node_modules' || nom === '.next') continue;
    const p = join(dir, nom);
    if (statSync(p).isDirectory()) fichiers(p, sortie);
    else if (/\.(ts|tsx)$/.test(nom)) sortie.push(p);
  }
  return sortie;
}

describe('isolation côté application', () => {
  it('l\'application ne lit pas la table de première lecture du routeur (hors garde de source)', () => {
    // Les specs ne partent pas avec l'application : elles peuvent semer la table (demandes-base.spec.ts, onglet « Traitées par le service »).
    const nomme = fichiers(racine).filter((f) => !/\.spec\.ts$/.test(f) && /routes_ombre|routesOmbre|essais_ombre/.test(readFileSync(f, 'utf8')));
    assert.deepEqual(nomme, []);
  });
  it('un seul point d\'insertion de la carte dans la vue de la demande', () => {
    const v = lire('app/(app)/dossiers/[id]/vue-equipe.tsx');
    assert.equal((v.match(/\{service\}/g) ?? []).length, 1);
    assert.equal((v.match(/service = null/g) ?? []).length, 1);
    // Lot UI 5 (2026-12-19) : Répondre passe avant l'historique étape par étape, qui le repoussait de 1 000 px ; la carte reste sur la page, juste dessous.
    assert.ok(v.indexOf('<Repondre') < v.indexOf('{service}'), 'Répondre précède la carte');
  });
  it('la carte est un composant serveur : aucun \'use client\', aucune importation de la base', () => {
    const c = lire('components/carte-service.tsx');
    assert.doesNotMatch(c, /'use client'/);
    assert.doesNotMatch(c, /store\/db\.ts|store\/revue-simulations\.ts/);
    assert.match(c, /action=\{donnerAvis\}/);
  });
  it('la page de mesure exige l\'administration avant toute lecture', () => {
    const p = lire('app/(app)/mise-en-service/page.tsx');
    const corps = /export default async function \w+\([^)]*\)[^{]*\{\n([\s\S]*?)\n\}\n/.exec(p)?.[1] ?? '';
    assert.match(corps.split('\n').find((l) => l.trim() !== '' && !l.trim().startsWith('//'))!.trim(), /^await exigerAdmin\(\);/);
  });
});

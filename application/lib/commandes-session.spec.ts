// Garde de source (lot L11) : les Server Actions « traiter / rouvrir une exception » et « acquitter une alerte » se postent sans passer par la page ;
// la session doit être relue côté serveur AVANT toute écriture. Pas de test d'exécution possible sans session Auth.js : la garde lit le texte des
// deux modules et exige (1) un `membre()` qui relit auth(), teste autorisee() et renvoie vers /connexion, (2) l'appel `await membre()` en première
// instruction de chaque action (ou de l'aide commune `geste`), avant tout accès à `base()` ou au store. Le parcours `next start` du lot prouve le
// 307 de bout en bout ; ici, un mutant qui retire l'un de ces éléments rend la suite rouge.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const lire = (chemin: string): string => readFileSync(fileURLToPath(new URL(chemin, import.meta.url)), 'utf8');
const MODULES = {
  exceptions: '../app/(app)/exceptions/commandes-exceptions.ts',
  alertes: '../app/(app)/alertes/commandes-alertes.ts',
} as const;

// Corps d'une fonction `async function nom(...) { ... }` : de son accolade ouvrante à la fermante au début de ligne.
export function corps(source: string, nom: string): string | null {
  const m = new RegExp(`(?:export )?async function ${nom}\\([^)]*\\)[^{]*\\{\\n([\\s\\S]*?)\\n\\}\\n`).exec(source);
  return m ? m[1]! : null;
}
export const premiereInstruction = (c: string): string => c.split('\n').find((l) => l.trim() !== '' && !l.trim().startsWith('//'))!.trim();
export const exportees = (source: string): string[] => [...source.matchAll(/^export async function (\w+)\(/gm)].map((m) => m[1]!);

export function verifier(source: string, entrees: Record<string, string>): string[] {
  const manques: string[] = [];
  const m = corps(source, 'membre');
  if (m === null) return ['membre() absent'];
  if (!/await auth\(\)/.test(m)) manques.push('membre ne relit pas auth()');
  if (!/if \(!autorisee\(adresse\)\) redirect\('\/connexion'\)/.test(m)) manques.push('membre ne refuse pas une adresse non autorisée');
  if (!/return adresse;/.test(m)) manques.push('membre ne rend pas l\'adresse');
  for (const [nom, attendu] of Object.entries(entrees)) {
    const c = corps(source, nom);
    if (c === null) manques.push(`${nom} absente`);
    else if (premiereInstruction(c) !== attendu) manques.push(`${nom} : première instruction « ${premiereInstruction(c)} »`);
  }
  return manques;
}

// Entrées : ce qui doit ouvrir chaque action. Une action exportée qui n'est pas listée fait échouer le test (pas d'action oubliée).
const ENTREES: Record<keyof typeof MODULES, Record<string, string>> = {
  exceptions: { geste: 'const auteur = await membre();', traiter: 'await geste(f, marquerTraitee, \'traitee\');', rouvrir: 'await geste(f, rouvrirException, \'rouverte\');' },
  alertes: { acquitter: 'const auteur = await membre();' },
};

describe('Server Actions du lot L11 : la session est relue côté serveur', () => {
  for (const [cle, chemin] of Object.entries(MODULES) as [keyof typeof MODULES, string][]) {
    it(`${cle} : membre() relit la session et refuse ; chaque action passe par lui avant tout accès à la base`, () => {
      const source = lire(chemin);
      assert.deepEqual(verifier(source, ENTREES[cle]), []);
      const attendues = cle === 'exceptions' ? ['rouvrir', 'traiter'] : ['acquitter'];
      assert.deepEqual(exportees(source).sort(), attendues, 'toute action exportée est couverte ci-dessus');
      for (const nom of attendues) {
        const c = corps(source, nom)!;
        const ouvre = nom === 'acquitter' || /^await geste\(/.test(premiereInstruction(c));
        assert.equal(ouvre, true, `${nom} ouvre par membre() ou geste()`);
      }
      // Aucun accès à la base avant membre() dans le module : base() n'apparaît qu'après l'appel de membre dans le corps de l'action.
      const action = corps(source, cle === 'exceptions' ? 'geste' : 'acquitter')!;
      assert.ok(action.indexOf('await membre()') !== -1 && action.indexOf('await membre()') < action.indexOf('base()'));
    });

    it(`${cle} : la garde voit un module sans relecture de session (elle ne passe pas à vide)`, () => {
      const source = lire(chemin);
      assert.notDeepEqual(verifier(source.replace("redirect('/connexion')", 'undefined'), ENTREES[cle]), []);
      assert.notDeepEqual(verifier(source.replace('await auth()', 'null'), ENTREES[cle]), []);
      assert.notDeepEqual(verifier(source.replace('!autorisee(adresse)', 'false'), ENTREES[cle]), []);
      assert.notDeepEqual(verifier(source.replace('const auteur = await membre();', 'const auteur = "x";'), ENTREES[cle]), []);
    });
  }
});

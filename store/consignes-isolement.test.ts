// Suivi du service, lot S2 : une correction de l'équipe (table consignes) et un exemple gardé (table cas_reference) ne sont lus par AUCUN module qui fait
// agir le service. Seuls les connaissent le schéma (store/schema-simulations.ts), le magasin de la revue (store/revue-simulations.ts) et l'application
// qui les écrit et les affiche. Ni le moteur (core/), ni les passages (jobs/), ni les connecteurs, ni les scripts ne les nomment : une correction ne peut
// donc ni ouvrir un envoi, ni lever un plafond, ni changer une position, ni toucher une exclusion ; elle attend le rejeu (lot suivant). Lecture des
// sources seulement, sans base.
// Exception décidée par Brow.X le 2026-12-20 (AVIS-REEL-1220) : le passage réel applique les corrections FERMANTES (laisser à l'équipe, ne plus
// proposer ce modèle) par le seul pont jobs/avis-fermants.ts, chargé par import dynamique, hors de la version du routeur. Une correction ne peut
// toujours ni ouvrir un envoi, ni lever un plafond, ni changer une position (dernier test ci-dessous, et jobs/passage-avis.test.ts).
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fichiersDeVersion } from '../jobs/passage.ts';

const RACINE = fileURLToPath(new URL('..', import.meta.url));
// « consignes » est aussi un mot courant du moteur (les consignes données à l'IA) : seules comptent les formes qui désignent la table (nom entre
// guillemets, colonne, ordre SQL, import depuis le schéma des simulations).
const IDENTIFIANTS = new RegExp([
  String.raw`\bcasReference\b`, String.raw`\bcas_reference\b`, String.raw`\blireCorrections\b`, String.raw`\bpropositionDeCorrection\b`, String.raw`\bCorrectionsLues\b`,
  String.raw`['"\x60]consignes['"\x60]`, String.raw`\bconsignes\.(id|texte|sens|code|garde|etat|auteur|decisionId|simulationId)\b`,
  String.raw`\b(from|into|update|join|truncate)\s+consignes\b`, String.raw`import\s*(type\s*)?\{[^}]*\bconsignes\b[^}]*\}\s*from\s*['"][^'"]*schema-simulations`,
].join('|'), 'i');
const AUTORISES = new Set(['store/schema-simulations.ts', 'store/revue-simulations.ts']);
const IGNORES = new Set(['node_modules', 'migrations', '.next', 'coverage', '.claude']);

function fichiers(dossiers: readonly string[]): string[] {
  const sortie: string[] = [];
  const parcourir = (dossier: string) => {
    for (const nom of readdirSync(`${RACINE}/${dossier}`)) {
      const chemin = `${dossier}/${nom}`;
      if (statSync(`${RACINE}/${chemin}`).isDirectory()) { if (!IGNORES.has(nom)) parcourir(chemin); continue; }
      if (/\.(ts|tsx|mts|js|mjs)$/.test(nom) && !/\.(test|spec)\.(ts|tsx)$/.test(nom)) sortie.push(chemin);
    }
  };
  for (const d of dossiers) parcourir(d);
  return sortie;
}
const nomment = (chemins: readonly string[]) => chemins.filter((c) => IDENTIFIANTS.test(readFileSync(`${RACINE}/${c}`, 'utf8')));

describe('corrections et exemples de l’équipe : isolement du service', () => {
  it('aucun module du moteur, des passages, des connecteurs, des scripts ni de l’évaluation ne nomme les tables ou leurs fonctions', () => {
    const hors = nomment(fichiers(['core', 'jobs', 'connectors', 'scripts', 'eval', 'store'])).filter((c) => !AUTORISES.has(c));
    assert.deepEqual(hors, []);
  });
  it('témoin : le balayage trouve bien les deux modules autorisés (il ne lit pas à vide)', () => {
    assert.deepEqual(nomment(fichiers(['store'])).sort(), [...AUTORISES].sort());
  });
  it('aucun des deux modules n’entre dans la version du routeur : une correction ne change pas les décisions réelles', () => {
    const version = fichiersDeVersion(new URL('../', import.meta.url));
    assert.ok(version.length > 0, 'la version du routeur liste ses fichiers');
    for (const m of AUTORISES) assert.ok(!version.includes(m), m);
  });
  it('AVIS-REEL-1220 : un seul pont vers le passage réel, hors de la version du routeur, qui ne garde que les corrections fermantes', () => {
    const lecteurs = fichiers(['core', 'jobs', 'connectors', 'scripts', 'eval']).filter((c) => /lireConsignesPourOmbre/.test(readFileSync(`${RACINE}/${c}`, 'utf8')));
    assert.deepEqual(lecteurs.sort(), ['jobs/avis-fermants.ts', 'jobs/ombre-humain.ts']);
    assert.ok(!fichiersDeVersion(new URL('../', import.meta.url)).includes('jobs/avis-fermants.ts'));
    const pont = readFileSync(`${RACINE}/jobs/avis-fermants.ts`, 'utf8');
    assert.match(pont, /c\.sens === 'laisser' \|\| c\.sens === 'exclure'/);
    assert.doesNotMatch(pont.split('\n').filter((l) => !l.startsWith('//')).join('\n'), /preferer|valides\.add|envoi|reglage/i);
  });
});

// Suivi du service, lot S2 : droits de la boucle de jugement et du panneau « Ce qui manque » (garde de source, comme les autres droits-*.spec.ts : une
// Server Action ne tourne pas sous node --test). Ouvert à toute l'équipe connectée : dire « C'est juste » ou « À corriger » et écrire ce qu'on aurait
// fait à la place (une seule action, donnerAvis, déjà gardée par avis-simulations.spec.ts). Réservé à l'administration : le lien vers Réglages du
// panneau. Ce que l'écriture touche : l'avis, la correction et l'exemple, rien d'autre (ni réglage, ni position, ni plafond, ni envoi, ni geste).
// Chaque contrôle est rejoué sur une source mutée.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const APP = fileURLToPath(new URL('..', import.meta.url));
const RACINE = fileURLToPath(new URL('../..', import.meta.url));
const lire = (chemin: string): string => readFileSync(join(APP, chemin), 'utf8').replace(/^\s*\/\/.*$/gm, '');
const ACTION = 'app/(app)/dossiers/[id]/commandes-avis.ts';
const LISTE = 'app/(app)/dossiers/(liste)/page.tsx';
const PANNEAU = 'components/ce-qui-manque.tsx';
const MAGASIN = readFileSync(join(RACINE, 'store/revue-simulations.ts'), 'utf8');

const corpsDe = (source: string, debut: string): string => {
  const i = source.indexOf(debut);
  assert.ok(i >= 0, debut);
  const fin = source.indexOf('\n}\n', i);
  return source.slice(i, fin < 0 ? undefined : fin);
};

// L'action est ouverte à l'équipe : session relue, aucun rôle d'administration exigé, une seule action exportée.
export function verifierAction(s: string): string[] {
  const m: string[] = [];
  if (!/^'use server';/.test(s)) m.push('use server absent');
  if (!/roleDe\(adresse, autorisee\(adresse\), process\.env\.ADRESSES_ADMIN\) === null\) redirect\('\/connexion'\)/.test(s)) m.push('session sans rôle non refusée');
  if (/'admin'|reserve_admin/.test(s)) m.push('réservée à l\'administration');
  if ((s.match(/^export async function /gm) ?? []).length !== 1) m.push('une seule action exportée attendue');
  return m;
}

// ecrireAvis n'écrit que dans les trois tables de la boucle.
export function verifierEcritures(magasin: string): string[] {
  const corps = corpsDe(magasin, 'export async function ecrireAvis(');
  const cibles = [...corps.matchAll(/\.(insert|update|delete)\((\w+)\)/g)].map((x) => x[2]!);
  const m: string[] = [];
  if (cibles.length === 0) m.push('aucune écriture lue');
  for (const c of new Set(cibles)) if (!['avisSimulations', 'consignes', 'casReference'].includes(c)) m.push(`écrit dans ${c}`);
  if (/\.delete\(/.test(corps)) m.push('supprime une ligne');
  if (/sql`[^`]*\b(insert|update|delete)\b/i.test(corps)) m.push('ordre SQL brut');
  return m;
}

// Le lien vers Réglages n'est rendu qu'à l'administration ; le rôle vient de la session (roleCourant), jamais du formulaire ni de l'adresse.
export function verifierPanneau(panneau: string, liste: string): string[] {
  const m: string[] = [];
  const liens = [...panneau.matchAll(/href="\/reglages"/g)].length;
  if (liens !== 1) m.push(`${liens} lien(s) vers Réglages`);
  if (!/admin \? <Link className="sv-manque-action" href="\/reglages">/.test(panneau)) m.push('lien Réglages non conditionné au rôle');
  if (!/admin=\{role === 'admin'\}/.test(liste)) m.push('rôle du panneau non tiré de la session');
  if (!/roleCourant\(/.test(liste)) m.push('roleCourant absent de la page');
  if (/'use server'|<form|action=\{/.test(panneau)) m.push('le panneau écrit (formulaire ou action)');
  return m;
}

// Aucune autre Server Action de l'application n'importe le magasin de la revue : la seule porte d'écriture reste donnerAvis.
function actionsQuiImportentLaRevue(): string[] {
  const sortie: string[] = [];
  const parcourir = (dossier: string) => {
    for (const nom of readdirSync(join(APP, dossier))) {
      const chemin = `${dossier}/${nom}`;
      if (statSync(join(APP, chemin)).isDirectory()) { if (!['node_modules', '.next'].includes(nom)) parcourir(chemin); continue; }
      if (!/\.(ts|tsx)$/.test(nom) || /\.(test|spec)\.tsx?$/.test(nom)) continue;
      const s = readFileSync(join(APP, chemin), 'utf8');
      if (/^'use server';/m.test(s) && /revue-simulations|avis-action/.test(s)) sortie.push(chemin);
    }
  };
  parcourir('app');
  parcourir('lib');
  return sortie;
}

describe('droits du suivi (lot S2) : juger, corriger, lire ce qui manque', () => {
  const action = lire(ACTION);
  const panneau = lire(PANNEAU);
  const liste = lire(LISTE);
  it('juger et corriger : ouvert à toute l\'équipe connectée, une seule action', () => assert.deepEqual(verifierAction(action), []));
  it('l\'écriture ne touche que l\'avis, la correction et l\'exemple', () => assert.deepEqual(verifierEcritures(MAGASIN), []));
  it('panneau : lien Réglages pour l\'administration seule, aucun formulaire', () => assert.deepEqual(verifierPanneau(panneau, liste), []));
  it('une seule porte d\'écriture : donnerAvis', () => assert.deepEqual(actionsQuiImportentLaRevue(), [ACTION]));
  const mutants: Array<[string, () => string[], RegExp]> = [
    ['action réservée', () => verifierAction(action.replace("=== null) redirect('/connexion')", "!== 'admin') redirect('/connexion')")), /administration|sans rôle/],
    ['seconde action', () => verifierAction(`${action}\nexport async function autre() {}\n`), /une seule/],
    ['écrit un réglage', () => verifierEcritures(MAGASIN.replace('.insert(casReference)', '.insert(parametres)')), /parametres/],
    ['écrit un envoi', () => verifierEcritures(MAGASIN.replace('.update(consignes)', '.update(envois)')), /envois/],
    ['lien ouvert à tous', () => verifierPanneau(panneau.replace(/admin \? (<Link className="sv-manque-action" href="\/reglages">)/, '$1'), liste), /non conditionné/],
    ['rôle forgé', () => verifierPanneau(panneau, liste.replace("admin={role === 'admin'}", 'admin={true}')), /session/],
  ];
  for (const [nom, f, attendu] of mutants) it(`mutant « ${nom} » rejeté`, () => assert.match(f().join(' ; '), attendu));
});

// Banc de rendu de la page Réglages pour les specs : la vue pure (app/(app)/reglages/vue.tsx) chargée par un crochet de module (tsx transpilé, css
// neutre, next/link résolu), et des lectures fixes construites comme lecture.ts : réglables par la vraie lecture du magasin (reglagesAffiches sur une
// table `parametres` simulée), clés hors liste, état par phraseEtat. Aucun accès base, aucun réseau.
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import type { FaitsReglages } from './actions-reglages.ts';
import { phraseEtat } from './etat-service.ts';
import type { PhraseEtat } from './etat-service.ts';
import { CLES_REGLABLES, reglagesAffiches, valeurEffective } from '../../store/reglages.ts';
import type { ReglageAffiche } from '../../store/reglages.ts';
import { reglagesDeLignesLues } from '../../store/tableau.ts';

registerHooks({
  resolve: (specifier, context, nextResolve) => nextResolve(specifier === 'next/link' ? 'next/link.js' : specifier, context),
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

const DOSSIER = new URL('../app/(app)/reglages/', import.meta.url);
export const I = await import(new URL('inventaire.ts', DOSSIER).href) as typeof import('../app/(app)/reglages/inventaire.ts');
export const { VueReglages } = await import(new URL('vue.tsx', DOSSIER).href) as { VueReglages: ComponentType<Record<string, unknown>> };
export const { CorpsPhrases } = await import(new URL('formulaire-phrases.tsx', DOSSIER).href) as typeof import('../app/(app)/reglages/formulaire-phrases.tsx');
// Typographie appliquée au rendu (insécables) : les phrases du code se comparent après elle.
export const { typo } = await import(new URL('gabarits.tsx', DOSSIER).href) as { typo: (t: string) => string };

const action = async () => {};
const actionPhrases = async () => null;
const lu = <T>(f: () => T) => { try { return { valeur: f() }; } catch (e) { return { illisible: String(e) }; } };

export const FAITS: FaitsReglages = { aujourdhui: {}, versionApi: { valeur: '2026-10', le: null }, plafondIa: 'ok', appelsBaseDuJour: 0 };

// Lectures de la page pour des valeurs brutes en base ; 'zzz' rend illisible une clé hors liste.
export async function lectures(valeurs: Record<string, string>, faits: FaitsReglages | null = FAITS) {
  const lignes = Object.entries(valeurs).map(([cle, valeur]) => ({ cle, valeur }));
  const db = { select: () => ({ from: () => ({ where: async () => lignes.filter((l) => CLES_REGLABLES.includes(l.cle)) }) }) } as never;
  const r: Record<string, ReglageAffiche> = await reglagesAffiches(db);
  for (const cle of I.CLES_HORS_LISTE) {
    const brute = valeurs[cle] ?? null;
    const effective = brute === 'zzz' ? null : cle === 'plafond_cout_mensuel_usd' ? brute ?? 'aucun' : cle === 'fin_attente_sans_reponse' ? brute ?? 'clore'
      : brute ?? '4';
    r[cle] = { cle, brute, effective };
  }
  const brute = (k: string) => valeurs[k] ?? null;
  const etat: PhraseEtat = phraseEtat({
    reglages: { ...reglagesDeLignesLues(lignes), plafond: { valeur: 60 }, modeCron: lu(() => valeurEffective('mode_cron', brute('mode_cron')) as 'ombre') } as never,
    envoiManuelActif: lu(() => valeurEffective('envoi_manuel_actif', brute('envoi_manuel_actif')) === 'oui'), jeton: false, departImmediat: false,
  });
  return {
    r, etat, faits, usage: { questionsPersonne: 1, jetonsEquipe: 1000, questionsEquipe: 2, enCours: 0 }, textesModifies: 0, aConfirmer: 2, aValider: 1, relanceValidee: true, reclamationValidee: true,
    depenseMois: 3.5, aVerifier: 0, jeton: false, journal: [],
  };
}
export type Lectures = Awaited<ReturnType<typeof lectures>>;

export const rendreLectures = (l: Lectures | (Omit<Lectures, 'r'> & { r: null }), role: 'equipe' | 'admin', q: Record<string, string> = {}): string =>
  renderToStaticMarkup(createElement(VueReglages, { l, role, q, changer: action, changerPhrases: actionPhrases, lancer: action }));
export const rendre = async (role: 'equipe' | 'admin', valeurs: Record<string, string>, q: Record<string, string> = {}): Promise<string> =>
  rendreLectures(await lectures(valeurs), role, q);

// Rangée rendue portant data-r="<ancre>" : une rangée (li.rg-rangee) jusqu'à la rangée suivante ou la fin de sa liste, sous-rangées et geste
// compris ; une sous-rangée (div.rg-sous) jusqu'au data-r suivant.
export function rangee(html: string, ancre: string): string {
  const i = html.indexOf(`data-r="${ancre}"`);
  if (i < 0) return '';
  const debut = html.lastIndexOf('<', i);
  const sous = html.slice(debut, i).includes('rg-sous');
  const reste = html.slice(i + 1);
  const fin = sous ? reste.search(/data-r="/) : reste.search(/<li class="rg-rangee|<\/ul>|<\/header>/);
  return html.slice(i, fin < 0 ? undefined : i + 1 + fin);
}
export const formulaires = (html: string): string[] => [...html.matchAll(/<form[^>]*>[\s\S]*?<\/form>/g)].map((m) => m[0]);
export const champ = (form: string, nom: string): string | null =>
  new RegExp(`name="${nom}"(?: [^>]*)? value="([^"]*)"|value="([^"]*)" name="${nom}"`).exec(form)?.slice(1).find((x) => x !== undefined) ?? null;
export const decoder = (t: string): string => t.replace(/&#x27;/g, '\'').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

// Corps du formulaire des phrases monté avec un état d'action (celui que rend `changerPhrases`) : rendu réel, hors page.
export const rendreCorps = (etat: Parameters<typeof CorpsPhrases>[0]['etat'], ancre: string): string => {
  const entree = I.entree(I.cleDeAncre(ancre)!)!;
  return renderToStaticMarkup(createElement(CorpsPhrases, {
    p: { ancre, libelle: entree.libelle, separateur: ancre === 'separateur-futurlog', valeur: '', effet: '', caseTexte: 'Case du panneau', consigne: 'Consigne' }, etat, action: () => {}, enCours: false,
  }));
};

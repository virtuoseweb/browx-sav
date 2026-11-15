// Lot IA-5 : export anonymisé des propositions en ombre, pour la mesure (docs/agent-ia.md, lot 5, critères 1 à 3) et la relecture par Brow.X.
// `DATABASE_URL=… node scripts/export-propositions.ts --sortie /chemin/hors/depot/export.json [--depuis AAAA-MM-JJ] [--jusqua AAAA-MM-JJ]
//   [--echantillon 30] [--graine 1]`
// Période en jours de Paris, `--jusqua` inclus (défaut : les 30 derniers jours, aujourd'hui compris). Deux fichiers HORS du dépôt (refusés dedans),
// sans aucune donnée personnelle (ni dossier, ni date précise, ni nom, ni adresse) :
// - `export.json`, pour la mesure :
//   - journal `propositions_appels` (appels par issue, refus par règle, jetons) ; critère 2 = `partTexteOk` : textes IA enregistrés sur textes IA
//     tentés (enregistrés + refusés par le filtre + incohérents + hors schéma ; ces deux dernières issues, sans choix sûr, comptent contre) ;
//   - chaque texte IA enregistré, filtre de code REJOUÉ (filtrerGabarit, sans les noms réels : jamais stockés ; il inclut la barrière de fuite).
//     Critère 1 = `interdits`. Un texte interdit n'est jamais recopié ;
//   - les choix de modèles Brow.X, comptés à part par code (hors relecture) ;
// - `export-relecture.txt`, pour le critère 3 : un tirage au hasard (graine fixée) de `echantillon` textes IA propres, numérotés, rendus comme la
//   cliente les lirait (« [prénom] », « [n° de commande] », signature de l'équipe), sans code ni champ technique.
import { writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SIGNATURE_CODE, filtrerGabarit } from '../core/proposition.ts';
import { ouvrir } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import { comptesJournal, lirePropositions } from '../store/propositions.ts';

export const RACINE_DEPOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Un chemin de sortie dans le dépôt est refusé (aucun export ne doit pouvoir être suivi par git).
export function sortieHorsDepot(chemin: string): boolean {
  const r = relative(RACINE_DEPOT, resolve(chemin));
  return r.startsWith('..') || isAbsolute(r);
}

// Tirage reproductible (mulberry32) : la même graine donne le même échantillon.
function hasard(graine: number): () => number {
  let a = graine >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface ExportPropositions {
  periode: { depuis: string; jusqua: string };
  // partTexteOk (critère 2), en pour cent, une décimale ; null sans dénominateur.
  journal: { appels: number; issues: Record<string, number>; regles: Record<string, number>; tokensEntree: number; tokensSortie: number; appelsManuels: number; partTexteOk: number | null };
  textes: { total: number; interdits: number; regles: Record<string, number> };
  modeles: Record<string, number>;
  echantillon: { n: number; texte: string }[];
}

// Un gabarit rendu comme la cliente le lirait, sans donnée : variables en repères lisibles, signature de l'équipe ajoutée.
export const rendrePourRelecture = (gabarit: string): string =>
  `${gabarit.replace(/\{prenom\}/g, '[prénom]').replace(/\{commande\}/g, '[n° de commande]')}\n\n${SIGNATURE_CODE}`;

export const fichierRelecture = (e: ExportPropositions): string =>
  `Propositions de réponse à relire, du ${e.periode.depuis} au ${e.periode.jusqua}\n\n${e.echantillon.map((x) => `${x.n}.\n\n${x.texte}`).join('\n\n----------\n\n')}\n`;

export const cheminRelecture = (sortie: string): string => sortie.replace(/(\.json)?$/, '-relecture.txt');

export async function exporterPropositions(db: Db, o: { depuis: string; jusqua: string; echantillon: number; graine: number }): Promise<ExportPropositions> {
  const j = await comptesJournal(db, o.depuis, o.jusqua);
  const appels = Object.values(j.issues).reduce((a, b) => a + b, 0);
  const lignes = await lirePropositions(db, o.depuis, o.jusqua);
  const regles: Record<string, number> = {};
  const modeles: Record<string, number> = {};
  const propres: string[] = [];
  let textes = 0;
  let interdits = 0;
  for (const l of lignes) {
    if (l.choix !== 'texte_ia' || l.gabarit === null) {
      modeles[l.choix] = (modeles[l.choix] ?? 0) + 1;
      continue;
    }
    textes++;
    const violees = filtrerGabarit(l.gabarit);
    for (const r of violees) regles[r] = (regles[r] ?? 0) + 1;
    if (violees.length > 0) interdits++; // jamais recopié
    else propres.push(l.gabarit);
  }
  const part = (n: number, d: number): number | null => (d === 0 ? null : Math.round((1000 * n) / d) / 10);
  const tentes = textes + (j.issues.filtre ?? 0) + (j.issues.incoherent ?? 0) + (j.issues.hors_schema ?? 0);
  const tirage = hasard(o.graine);
  const melange = propres.map((p) => ({ p, k: tirage() })).sort((a, b) => a.k - b.k).map((x) => x.p);
  return {
    periode: { depuis: o.depuis, jusqua: o.jusqua },
    journal: { appels, issues: j.issues, regles: j.regles, tokensEntree: j.tokensEntree, tokensSortie: j.tokensSortie, appelsManuels: j.appelsManuels, partTexteOk: part(textes, tentes) },
    textes: { total: textes, interdits, regles },
    modeles,
    echantillon: melange.slice(0, o.echantillon).map((g, i) => ({ n: i + 1, texte: rendrePourRelecture(g) })),
  };
}

// Jour de Paris (AAAA-MM-JJ) d'un instant, et jour décalé de n jours.
export const jourParis = (d: Date): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(d);
const decaler = (jour: string, n: number): string => new Date(Date.parse(`${jour}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const JOUR = /^\d{4}-\d{2}-\d{2}$/;

function argument(nom: string): string | undefined {
  const i = process.argv.indexOf(`--${nom}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

if (import.meta.main) {
  const sortie = argument('sortie');
  if (sortie === undefined || !sortieHorsDepot(sortie)) {
    console.error('--sortie <chemin hors du dépôt> requis');
    process.exit(2);
  }
  const jusqua = argument('jusqua') ?? jourParis(new Date());
  const depuis = argument('depuis') ?? decaler(jusqua, -29);
  if (!JOUR.test(jusqua) || !JOUR.test(depuis)) {
    console.error('--depuis et --jusqua au format AAAA-MM-JJ');
    process.exit(2);
  }
  const base = ouvrir(process.env.DATABASE_URL ?? '');
  try {
    const e = await exporterPropositions(base.db, { depuis, jusqua, echantillon: Number(argument('echantillon') ?? 30), graine: Number(argument('graine') ?? 1) });
    writeFileSync(sortie, `${JSON.stringify(e, null, 2)}\n`);
    writeFileSync(cheminRelecture(sortie), fichierRelecture(e));
    console.log(`export écrit : ${e.textes.total} textes IA, ${e.textes.interdits} interdits, ${e.echantillon.length} tirés pour la relecture`);
  } finally {
    await base.fermer();
  }
}

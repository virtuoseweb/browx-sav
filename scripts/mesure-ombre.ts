// Mesure de la route d'ombre « première lecture » (routes_ombre, jobs/ombre-humain.ts ; docs/architecture.md « Route d'ombre fil_humain »).
// `DATABASE_URL=… node scripts/mesure-ombre.ts --sortie <chemin>` : lecture seule de la base, aucune écriture en base, un fichier Markdown hors du
// dépôt ou sous data/ (ignoré par git), refusé ailleurs. Codes et identifiants Gmail seulement, jamais un texte client.
// Sources `chaine` et `rattrapage` jamais agrégées. « Action simulée vers un modèle » : ligne qui porte un code de message (un modèle Brow.X serait
// parti), message de l'ombre = message décidé (meme_message). Seuils de docs/routage.md (mise en service) : 100 par flux, 300 pour l'écriture
// externe (flux_1_A2, ticket Futurlog). Borne 3/n : lue dans les avis de l'équipe (store/revue-simulations.ts, page « Mise en service »), affichée
// quand des cartes sont jugées sans « À corriger » ; les avis sont écrits depuis l'application, jamais par ce script.
// Le compte par flux porte sur la version courante de l'ombre (celle du calcul le plus récent de la source) : il repart à zéro à chaque
// changement de version du routeur ; les autres versions sont listées comme historique. Tous les flux attendus sont listés, même à n = 0.
import { writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { estJourOuvre, partiesParis } from '../core/route/calendrier.ts';
import { FLUX, ouvrir } from '../store/db.ts';
import { coutDesComptes } from '../eval/classify-run.ts';
import { miseEnService } from '../store/mesure-simulations.ts';
import type { MiseEnService } from '../store/mesure-simulations.ts';
import type { CouvertureHumain } from '../store/ombre-humain.ts';
import { lireLignesMesure } from '../store/revue-simulations.ts';
import { ESSAIS_OMBRE_MAX, OMBRE_JOURS_CHAINE, lireCouvertureHumain, requeteAbandonsOmbre, requeteComptesOmbre, requeteRoutesOmbre } from '../store/ombre-humain.ts';

export const RACINE_DEPOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const JOUR_MS = 86_400_000;
export const FENETRE_DEBIT_JOURS = 10;
export const DELAI_TARDIF_H = 24; // au-delà, la lecture de l'ombre (Gmail, Shopify, Futurlog) est loin de l'état vu par la décision réelle

export const EN_TETE = 'Ne mesure pas : divergence grave (jugement humain de Brow.X), état avant la réponse de l\'équipe (lecture faite au moment du '
  + 'calcul : en général quelques minutes après le passage pour la source chaine, plusieurs heures ou jours après pour une retentative, '
  + 'l\'arriéré à l\'ouverture de l\'interrupteur et le rattrapage ; voir la colonne délai), R4 et R11 f, envoi, variance de A et B (un seul tirage).';

// Flux attendus, listés même sans observation (le plus en retard fixe la fin de la mesure).
export const GROUPES_ATTENDUS: readonly string[] = [...FLUX, 'flux_1_A2 (écriture externe)'];

export interface LigneMesure {
  filId: string;
  memeMessage: boolean;
  route: string;
  codeMessage: string | null;
  motif: string;
  flux: string | null;
  reponseEquipeGmailId: string | null;
  reponseEquipeLe: Date | null;
  source: string;
  versionOmbre: string;
  decideLe: Date;
  calculeLe: Date;
  sansClassifieur?: boolean;
}
export interface Abandon {
  decisionId: number;
  essais: number;
}

// Sortie permise : hors du dépôt, ou sous data/ (ignoré par git).
// Comparaison sans casse (APFS l'ignore) ; « .. » seul ou suivi d'un séparateur, jamais un nom qui commence par « .. » (« ..x.md »).
export function sortiePermise(chemin: string): boolean {
  const r = relative(RACINE_DEPOT.toLowerCase(), resolve(chemin).toLowerCase());
  return r === '..' || r.startsWith(`..${sep}`) || isAbsolute(r) || r.startsWith(`data${sep}`);
}

const groupe = (l: LigneMesure): string => (l.route === 'flux_1_A2' ? 'flux_1_A2 (écriture externe)' : l.flux ?? 'sans_flux');
const seuil = (g: string): number => (g.startsWith('flux_1_A2') ? 300 : 100);
const versModele = (l: LigneMesure): boolean => l.memeMessage && l.codeMessage !== null;
// Délai depuis le plus ancien repère : la réponse de l'équipe (l'état visé est celui d'avant elle) ou, à défaut, la décision réelle.
const delaiH = (l: LigneMesure): number => (l.calculeLe.getTime() - Math.min(l.decideLe.getTime(), l.reponseEquipeLe?.getTime() ?? Infinity)) / 3_600_000;
const tardive = (l: LigneMesure): boolean => delaiH(l) > DELAI_TARDIF_H;

function joursOuvres(depuis: Date, maintenant: Date): number {
  let n = 0;
  for (let t = depuis.getTime(); t < maintenant.getTime(); t += JOUR_MS) {
    const p = partiesParis(new Date(t));
    if (estJourOuvre(p.annee, p.mois, p.jour)) n += 1;
  }
  return n;
}

// Coût des classifieurs sur tous les passages d'ombre (comptes additionnés ; tarifs de eval/classify-run.ts PRICES). Seul le routeur appelle Claude
// dans l'ombre : ni enquête, ni proposition, ni juge de modèles.
export function sectionCout(comptesPassages: readonly (Record<string, number> | null)[], lignes: readonly LigneMesure[]): string[] {
  const somme: Record<string, number> = {};
  for (const c of comptesPassages) for (const [k, v] of Object.entries(c ?? {})) if (/^jetons_[AB]_/.test(k)) somme[k] = (somme[k] ?? 0) + v;
  const cout = coutDesComptes(somme);
  const sortie = ['## Coût Claude des classifieurs (tous les passages d\'ombre)', ''];
  if (cout === null) return [...sortie, 'Non mesurable : aucun passage d\'ombre ne porte les jetons par classifieur.', ''];
  const classes = lignes.filter((l) => l.sansClassifieur === false).length;
  const j = (nom: string, nature: string): number => somme[`jetons_${nom}_${nature}`] ?? 0;
  sortie.push('| Classifieur | Entrée | Écriture de cache | Lecture de cache | Sortie | Coût ($) |', '| --- | --- | --- | --- | --- | --- |');
  for (const nom of ['A', 'B'] as const) {
    sortie.push(`| ${nom} | ${j(nom, 'entree')} | ${j(nom, 'cache_ecriture')} | ${j(nom, 'cache_lecture')} | ${j(nom, 'sortie')} | ${cout[nom].toFixed(4)} |`);
  }
  sortie.push('', `Total ${cout.total.toFixed(4)} $ pour ${comptesPassages.length} passage(s) et ${lignes.length} ligne(s), dont ${classes} classée(s) par A et B : `
    + `${classes === 0 ? 'non estimable' : `${(cout.total / classes).toFixed(5)} $`} par demande classée.`, '');
  return sortie;
}

// Borne 3/n d'un groupe, lue dans les avis de l'équipe (`revue`, store/mesure-simulations.ts) : jamais calculée ici, jamais inventée.
function borneRevue(revue: MiseEnService | undefined, g: string): string {
  const m = revue?.groupes.find((x) => x.groupe === g);
  if (m === undefined) return 'non affichée (avis non lus)';
  if (m.jugees === 0) return 'non affichée (aucune carte jugée)';
  if (m.borne3n === null) return `non affichée (${m.aCorriger} à corriger sur ${m.jugees} jugée(s))`;
  return `${(100 * m.borne3n).toFixed(1)} % (3/${m.jugees})`;
}

export function rapportOmbre(lignes: readonly LigneMesure[], maintenant: Date, abandons: readonly Abandon[] = [],
  comptesPassages: readonly (Record<string, number> | null)[] = [], revue?: MiseEnService, couverture?: CouvertureHumain): string {
  const sortie: string[] = ['# Route d\'ombre fil_humain : mesure', '', EN_TETE, ''];
  sortie.push(...sectionCout(comptesPassages, lignes));
  const parEssais = abandons.filter((a) => a.essais >= ESSAIS_OMBRE_MAX).length;
  sortie.push(`Cibles perdues (tentées sans ligne d'ombre, hors mesure) : ${abandons.length}, dont ${parEssais} après ${ESSAIS_OMBRE_MAX} tentatives et `
    + `${abandons.length - parEssais} sorties de la fenêtre de ${OMBRE_JOURS_CHAINE} jours avant (rattrapage possible)`, '');
  if (couverture !== undefined) {
    sortie.push(`Fils HUMAIN : ${couverture.humain}, dont ${couverture.couverts} couvert(s) par une simulation et ${couverture.nonCouverts} non couvert(s) `
      + `(${couverture.nonCouvertsClienteDerniere} dont le dernier message est de la cliente : indicateur d'un rang ouvert, non lu) ; ${couverture.lignesOuvertes} ligne(s) ouverte(s) écrite(s)`, '');
  }
  const fenetre = new Date(maintenant.getTime() - FENETRE_DEBIT_JOURS * JOUR_MS);
  for (const source of ['chaine', 'rattrapage']) {
    const toutes = lignes.filter((l) => l.source === source);
    const recente = toutes.reduce<LigneMesure | null>((a, l) => (a === null || l.calculeLe >= a.calculeLe ? l : a), null);
    const version = recente?.versionOmbre ?? null;
    const ls = toutes.filter((l) => l.versionOmbre === version);
    // Débit sur la version courante seulement : depuis son premier calcul quand il est dans la fenêtre de 10 jours.
    const premiere = ls.reduce<number>((m, l) => Math.min(m, l.calculeLe.getTime()), Infinity);
    const depuis = new Date(Math.max(fenetre.getTime(), Number.isFinite(premiere) ? premiere : fenetre.getTime()));
    const ouvres = Math.max(1, joursOuvres(depuis, maintenant));
    sortie.push(`## Source ${source}, version courante ${version ?? 'aucune'} : ${ls.length} ligne(s), dont ${ls.filter((l) => !l.memeMessage).length} exclue(s) (la cliente a réécrit après la réponse)`, '');
    sortie.push(`| Flux | Actions simulées vers un modèle (n) | dont lues > ${DELAI_TARDIF_H} h après la réponse de l'équipe | Reste à observer | Débit (par jour ouvré, 10 j) | Durée restante (jours ouvrés) | Borne 3/n |`);
    sortie.push('| --- | --- | --- | --- | --- | --- | --- |');
    const observes = ls.filter(versModele).map(groupe);
    const groupes = [...GROUPES_ATTENDUS, ...[...new Set(observes)].filter((g) => !GROUPES_ATTENDUS.includes(g)).sort()];
    for (const g of groupes) {
      const du = ls.filter((l) => versModele(l) && groupe(l) === g);
      const reste = Math.max(0, seuil(g) - du.length);
      const debit = du.filter((l) => l.calculeLe >= depuis).length / ouvres;
      const duree = reste === 0 ? '0' : debit === 0 ? 'non estimable' : String(Math.ceil(reste / debit));
      sortie.push(`| ${g} | ${du.length} | ${du.filter(tardive).length} | ${reste} | ${debit.toFixed(2)} | ${duree} | ${borneRevue(revue, g)} |`);
    }
    sortie.push('', `Débit compté depuis le ${depuis.toISOString().slice(0, 10)} (${ouvres} jour(s) ouvré(s)).`);
    const anciennes = new Map<string, number>();
    for (const l of toutes.filter((x) => x.versionOmbre !== version)) anciennes.set(l.versionOmbre, (anciennes.get(l.versionOmbre) ?? 0) + 1);
    sortie.push('', `Versions antérieures (historique, hors compte) : ${anciennes.size === 0 ? 'aucune' : [...anciennes].map(([v, n]) => `${v} (${n})`).join(', ')}`);
    sortie.push('', `### Motifs de l'ombre (HUMAIN levé), source ${source}, version courante, même message seulement`, '');
    const motifs = new Map<string, number>();
    for (const l of ls.filter((x) => x.memeMessage)) {
      const cle = l.codeMessage !== null ? `${l.route} ${l.codeMessage} (vers un modèle)` : `${l.route} ${l.motif}`;
      motifs.set(cle, (motifs.get(cle) ?? 0) + 1);
    }
    for (const [cle, n] of [...motifs].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) sortie.push(`- ${cle} : ${n}`);
    if (motifs.size === 0) sortie.push('- aucun');
    sortie.push('');
  }
  sortie.push('## Feuille de revue (les avis se donnent dans l\'application, sur la carte « Le service aurait… » ; cette feuille ne les contient pas)', '');
  sortie.push('| Source | Version ombre | Fil | Route de l\'ombre | Code | Délai de lecture depuis la réponse de l\'équipe (h) | Réponse de l\'équipe (id) | Réponse le |');
  sortie.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const l of lignes.filter((x) => x.memeMessage)) {
    sortie.push(`| ${l.source} | ${l.versionOmbre} | ${l.filId} | ${l.route} | ${l.codeMessage ?? ''} | ${delaiH(l).toFixed(1)} | ${l.reponseEquipeGmailId ?? ''} | ${l.reponseEquipeLe?.toISOString() ?? ''} |`);
  }
  return `${sortie.join('\n')}\n`;
}

async function main(argv: string[]): Promise<number> {
  const i = argv.indexOf('--sortie');
  const chemin = i >= 0 ? argv[i + 1] : undefined;
  if (!chemin || !sortiePermise(chemin)) {
    console.error('Erreur : --sortie <chemin> exigé, hors du dépôt ou sous data/');
    return 1;
  }
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('Erreur : variables manquantes : DATABASE_URL');
    return 1;
  }
  const base = ouvrir(url);
  try {
    const lignes = await requeteRoutesOmbre(base.db);
    const comptes = (await requeteComptesOmbre(base.db)).map((p) => p.comptes);
    const revue = miseEnService(await lireLignesMesure(base.db));
    writeFileSync(chemin, rapportOmbre(lignes, new Date(), await requeteAbandonsOmbre(base.db), comptes, revue, await lireCouvertureHumain(base.db)));
    console.log(`${lignes.length} ligne(s) lue(s), rapport écrit`);
    return 0;
  } finally {
    await base.fermer();
  }
}

if (import.meta.main) {
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  }, () => {
    console.error('Erreur : mesure impossible');
    process.exitCode = 1;
  });
}

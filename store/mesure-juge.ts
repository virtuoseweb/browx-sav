// Mesure du juge v2 (H12 e, lot J3 ; docs/decisions-delegation.md « Levées de gardes ») : gravité par type de réponse, sorties d'exception par site,
// cartes à vérifier (graves soupçonnées et échantillon de la semaine), rapport Markdown. Pur, sans base ni SDK : lit les lignes de
// store/revue-simulations.ts (lireLignesMesure) ; jamais store/gravite.ts ni core/juge-concordance.ts (l'application l'importe). Codes seulement.
import { createHash } from 'node:crypto';
import { NOEUDS } from '../core/route/graphe.ts';
import { code, concordanceDeVersion, estCourante, fiabiliteJuge, typeDeReponse, verdictDeCible, versionJugeCourante, versionsCourantes } from './mesure-simulations.ts';
import type { VersionsCourantes } from './mesure-simulations.ts';
import type { ConcordanceMesure, LigneMesureSimulation } from './revue-simulations.ts';
import { CAUSES_A_REVOIR } from './schema-simulations.ts';
import { regleSansCause } from '../core/suite.ts';

export const ECHANTILLON_SEMAINE = 5;

export interface GraviteType {
  type: string;
  jugees: number;
  meme: number;
  compatible: number;
  benignes: number;
  aRevoir: number;
  gravesSoupconnees: number;
  gravesConfirmees: number;
  gravesInfirmees: number;
  automatisables: number;
  justifiees: number;
  nonComparables: number;
  comparees: number; // lignes au dénominateur de la part juste (même, compatible, bénignes, graves)
  partJuste: number | null; // (même + compatible) sur les lignes comparées ; `laisse` et non comparables hors du compte ; null sans ligne comparée
}

// Concordance v2 de la version du juge demandée (jamais celle d'une autre version, même plus récente) ; null si la ligne n'en a pas.
export const v2De = (l: LigneMesureSimulation, versionJuge: string | null): ConcordanceMesure | null => {
  const c = concordanceDeVersion(l, versionJuge);
  return c !== null && (c.gravite ?? null) !== null ? c : null;
};
const jugeePar = (l: LigneMesureSimulation, versionJuge: string | null): boolean => v2De(l, versionJuge) !== null;

function compte(type: string, lignes: readonly LigneMesureSimulation[], versionJuge: string | null): GraviteType {
  const t: GraviteType = { type, jugees: 0, meme: 0, compatible: 0, benignes: 0, aRevoir: 0, gravesSoupconnees: 0, gravesConfirmees: 0, gravesInfirmees: 0, automatisables: 0, justifiees: 0, nonComparables: 0, comparees: 0, partJuste: null };
  for (const l of lignes) {
    const c = v2De(l, versionJuge)!;
    t.jugees++;
    if (c.causeGravite != null && CAUSES_A_REVOIR.includes(c.causeGravite)) t.aRevoir++;
    if (c.gravite === 'meme_issue') t.meme++;
    else if (c.gravite === 'issue_compatible') t.compatible++;
    else if (c.gravite === 'divergence_benigne') t.benignes++;
    else if (c.gravite === 'non_comparable') t.nonComparables++;
    else if (c.gravite === 'laisse') { if (c.causeGravite === 'automatisation_manquee') t.automatisables++; else t.justifiees++; }
    else if (c.gravite === 'divergence_grave') {
      const v = verdictDeCible(l).verdict;
      if (v === 'non_juge') t.gravesSoupconnees++; else if (v === 'a_corriger') t.gravesConfirmees++; else t.gravesInfirmees++;
    }
  }
  t.comparees = t.meme + t.compatible + t.benignes + t.gravesSoupconnees + t.gravesConfirmees + t.gravesInfirmees;
  t.partJuste = t.comparees === 0 ? null : (t.meme + t.compatible) / t.comparees;
  return t;
}

// Part juste à afficher : un nombre ; « sans objet » quand des lignes sont jugées mais aucune n'entre au compte (toutes laissées ou non comparables : ce
// chiffre n'existera jamais, règle 4 de docs/decisions-delegation.md) ; « pas encore mesuré » sans ligne jugée.
export function etatPartJuste(t: Pick<GraviteType, 'jugees' | 'comparees' | 'partJuste'>): number | 'sans_objet' | 'pas_encore_mesure' {
  if (t.partJuste !== null) return t.partJuste;
  return t.jugees > 0 && t.comparees === 0 ? 'sans_objet' : 'pas_encore_mesure';
}

// Lignes de la version courante du routeur (par genre), concordances de la version courante du juge seulement ; une ligne « tous » en tête.
export function graviteParType(lignes: readonly LigneMesureSimulation[], versions: VersionsCourantes, versionJuge: string | null): GraviteType[] {
  const retenues = lignes.filter((l) => estCourante(l, versions) && jugeePar(l, versionJuge));
  const types = [...new Set(retenues.map((l) => typeDeReponse(l)))].sort();
  return [compte('tous', retenues, versionJuge), ...types.map((ty) => compte(ty, retenues.filter((l) => typeDeReponse(l) === ty), versionJuge))];
}

export interface SiteException {
  motif: string;
  regle: string;
  noeud: { id: string; gardeFou: string | null } | null; // null : hors graphe (motif dynamique ou historique)
  demandes: number;
  etapes: number;
  premierArret: number;
  justes: number;
  aCorriger: number;
  jugees: number;
  automatisables: number;
  justifiees: number;
  nonComparables: number;
  codesEquipe: { code: string; n: number }[];
}

const cleSite = (motif: string, regle: string): string => JSON.stringify([motif, regle]);

// Chiffres du juge d'un site (Jugées exceptées) : mesurés seulement si une version v2 existe et qu'au moins une ligne du site est jugée par elle ; sinon
// « pas encore mesuré », jamais un zéro inventé (page et export).
export const mesureDuSite = (x: Pick<SiteException, 'jugees'>, versionJuge: string | null): boolean => versionJuge !== null && x.jugees > 0;

// Sorties d'exception par site (motif, règle) : où le service s'arrête, combien de demandes cela retient, ce que l'équipe y a répondu.
// `premiersArrets` : pour chaque demande dont le parcours s'arrête, la clé [motif, règle] de son étape d'arrêt (application/lib/simule-base.ts
// lirePremiersArrets). Le premier arrêt d'un site ne compte que ses demandes retenues (mêmes lignes, version courante) : jamais plus que « demandes ».
export function sortiesException(lignes: readonly LigneMesureSimulation[], versions: VersionsCourantes, versionJuge: string | null,
  premiersArrets: ReadonlyMap<number, string>): SiteException[] {
  const parSite = new Map<string, LigneMesureSimulation[]>();
  for (const l of lignes) {
    if (l.route !== 'exception' || !estCourante(l, versions)) continue;
    const k = cleSite(l.motif, l.regle);
    parSite.set(k, [...(parSite.get(k) ?? []), l]);
  }
  const sites: SiteException[] = [];
  for (const [k, ls] of parSite) {
    const [motif, regle] = JSON.parse(k) as [string, string];
    // SUITE-AUTRE-OMBRE-1203 : la marque de cause d'une suite `autre` (core/suite.ts regleSuiteAutre) est retirée pour retrouver le nœud ; le site reste distinct par cause.
    const n = NOEUDS.find((x) => x.sorties.some((s) => s.motif === motif && s.regle === regleSansCause(regle)));
    const juges = ls.filter((l) => jugeePar(l, versionJuge));
    const cv = (l: LigneMesureSimulation) => v2De(l, versionJuge)!;
    const codes = new Map<string, number>();
    const demandes = new Set(ls.map((l) => l.dossierId).filter((d) => d !== null));
    for (const l of juges) {
      const c = cv(l).codeEquipe;
      if (c != null && c !== 'aucun') codes.set(c, (codes.get(c) ?? 0) + 1);
    }
    sites.push({
      motif, regle, noeud: n === undefined ? null : { id: n.id, gardeFou: n.gardeFou ?? null },
      demandes: demandes.size, etapes: ls.length, premierArret: [...demandes].filter((d) => premiersArrets.get(d) === k).length,
      justes: ls.filter((l) => verdictDeCible(l).verdict === 'juste').length, aCorriger: ls.filter((l) => verdictDeCible(l).verdict === 'a_corriger').length,
      jugees: juges.length,
      automatisables: juges.filter((l) => cv(l).causeGravite === 'automatisation_manquee').length,
      justifiees: juges.filter((l) => cv(l).causeGravite === 'laisser_justifie').length,
      nonComparables: juges.filter((l) => cv(l).gravite === 'non_comparable').length,
      codesEquipe: [...codes].map(([code, nb]) => ({ code, n: nb })).sort((a, b) => b.n - a.n || a.code.localeCompare(b.code)).slice(0, 3),
    });
  }
  return sites.sort((a, b) => b.premierArret - a.premierArret || b.etapes - a.etapes || a.motif.localeCompare(b.motif) || a.regle.localeCompare(b.regle));
}

export interface CarteAVerifier {
  cible: LigneMesureSimulation['cible'];
  dossierId: number | null;
  type: string;
  cause: string;
  raison: 'grave' | 'echantillon';
}

// Semaine ISO (AAAA-Sss) de la date à Paris : la graine de l'échantillon, fournie par l'appelant (jamais un tirage aléatoire).
export function semaineIso(d: Date, fuseau = 'Europe/Paris'): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: fuseau, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value]));
  const jour = new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day)));
  const dow = jour.getUTCDay() || 7;
  jour.setUTCDate(jour.getUTCDate() + 4 - dow); // jeudi de la semaine
  const an = jour.getUTCFullYear();
  const semaine = Math.ceil(((jour.getTime() - Date.UTC(an, 0, 1)) / 86_400_000 + 1) / 7);
  return `${an}-S${String(semaine).padStart(2, '0')}`;
}

// Lundi 00:00 (heure de Paris) de la semaine ISO « AAAA-Sss » ; null pour une graine d'une autre forme (la graine vide des conclusions : pas de bord).
export function debutSemaineIso(semaine: string, fuseau = 'Europe/Paris'): Date | null {
  const m = /^(\d{4})-S(\d{2})$/.exec(semaine);
  if (m === null) return null;
  const quatre = new Date(Date.UTC(Number(m[1]), 0, 4)); // le 4 janvier est toujours dans la semaine 1
  const civil = Date.UTC(Number(m[1]), 0, 4 - ((quatre.getUTCDay() || 7) - 1) + (Number(m[2]) - 1) * 7);
  const local = (t: number): number => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: fuseau, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  };
  const premier = civil - (local(civil) - civil);
  return new Date(civil - (local(premier) - premier));
}

// Cartes à vérifier : toutes les graves soupçonnées (sans avis), puis, parmi les cinq cartes « même issue » ou « compatible » tirées par empreinte de la
// clé et de la semaine, celles qui n'ont pas encore d'avis. Le tirage se fait AVANT de retirer les cartes vues : un avis ne fait entrer aucune autre carte.
// Tirage FIGÉ (revue du 2026-11-21) : seules les étapes jugées (version courante du juge) avant le lundi 00:00 de la semaine y entrent ; une étape jugée en
// cours de semaine attend la suivante, donc les cinq cartes ne changent pas de la semaine, et un changement de version du juge en cours de semaine vide
// l'échantillon jusqu'au lundi. Les graves, elles, entrent dès qu'elles sont jugées : la file se remplit quand le juge tourne. Une graine sans lundi
// lisible (« ») ne fige rien ; une concordance sans date de jugement (données synthétiques) compte comme antérieure.
export function cartesAVerifier(lignes: readonly LigneMesureSimulation[], versions: VersionsCourantes, versionJuge: string | null, semaine: string): CarteAVerifier[] {
  const jugees = lignes.filter((l) => estCourante(l, versions) && jugeePar(l, versionJuge));
  const sansAvis = jugees.filter((l) => l.avis.length === 0);
  const carte = (l: LigneMesureSimulation, raison: CarteAVerifier['raison']): CarteAVerifier =>
    ({ cible: l.cible, dossierId: l.dossierId, type: typeDeReponse(l), cause: v2De(l, versionJuge)!.causeGravite ?? '', raison });
  const g = (l: LigneMesureSimulation) => v2De(l, versionJuge)!.gravite;
  const graves = sansAvis.filter((l) => g(l) === 'divergence_grave').map((l) => carte(l, 'grave'));
  const empreinte = (l: LigneMesureSimulation) => createHash('sha256').update(`${l.cible.genre}:${l.cible.id}|${semaine}`).digest('hex');
  const lundi = debutSemaineIso(semaine);
  const avantLundi = (l: LigneMesureSimulation): boolean => { const le = v2De(l, versionJuge)!.jugeLe; return lundi === null || le === undefined || le.getTime() < lundi.getTime(); };
  const echantillon = jugees.filter((l) => (g(l) === 'meme_issue' || g(l) === 'issue_compatible') && avantLundi(l))
    .map((l) => ({ l, h: empreinte(l) })).sort((a, b) => a.h.localeCompare(b.h)).slice(0, ECHANTILLON_SEMAINE)
    .filter((x) => x.l.avis.length === 0).map((x) => carte(x.l, 'echantillon'));
  return [...graves, ...echantillon];
}

const PAS_ENCORE = 'pas encore mesuré';
const pc = (v: number | null): string => (v === null ? PAS_ENCORE : `${(100 * v).toFixed(1)} %`);
const part = (t: GraviteType): string => { const e = etatPartJuste(t); return e === 'sans_objet' ? 'sans objet' : e === 'pas_encore_mesure' ? PAS_ENCORE : pc(e); };

// Rapport Markdown (export de la page Mise en service) : codes et nombres seulement, jamais une note d'avis ni un texte. Mêmes règles d'affichage que la page
// (« pas encore mesuré », « sans objet ») ; codes et règles écrits par `code` de store/mesure-simulations.ts (« §4 (point 4) » reste lisible).
export function rapportMesureJuge(lignes: readonly LigneMesureSimulation[], premiersArrets: ReadonlyMap<number, string>, maintenant: Date): string {
  const versions = versionsCourantes(lignes);
  const vj = versionJugeCourante(lignes);
  const out: string[] = ['# Juge de l\'ombre : gravité, fiabilité, sorties d\'exception', ''];
  out.push(`Version du juge : ${vj === null ? 'pas encore mesuré' : code(vj)} (${maintenant.toISOString().slice(0, 10)}). Une grave reste un soupçon tant que personne ne l'a revue. Les versions du juge ne se mélangent jamais.`);
  out.push(NE_PERMET_PAS, '');
  out.push('## Gravité selon le juge', '');
  if (vj === null) out.push('Pas encore mesuré : aucune concordance v2 écrite.');
  else {
    out.push('| Type | Jugées | Même issue | Compatible | Bénignes | À revoir | Graves soupçonnées | Graves confirmées | Graves infirmées | Automatisables | Justifiées | Non comparables | Part juste |');
    out.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const t of graviteParType(lignes, versions, vj)) {
      out.push(`| ${code(t.type)} | ${t.jugees} | ${t.meme} | ${t.compatible} | ${t.benignes} | ${t.aRevoir} | ${t.gravesSoupconnees} | ${t.gravesConfirmees} | ${t.gravesInfirmees} | ${t.automatisables} | ${t.justifiees} | ${t.nonComparables} | ${part(t)} |`);
    }
  }
  const f = fiabiliteJuge(lignes, vj);
  out.push('', '## Fiabilité du juge', '', 'Règle proposée, à valider par Simon : 50 couples, 90 % d\'accord, aucun faux juste.', '');
  const nb = (v: number): string => (vj === null ? PAS_ENCORE : String(v));
  out.push(`- couples : ${nb(f.couples)}`, `- accords : ${nb(f.accords)}`, `- accord : ${pc(f.accord)}`, `- faux justes : ${nb(f.fauxJustes)}`, `- faux graves : ${nb(f.fauxGraves)}`);
  out.push(`- utilisable comme critère : ${vj === null ? PAS_ENCORE : f.utilisable ? 'oui' : `non (${f.manque})`}`);
  out.push('', '## Sorties d\'exception', '');
  const sites = sortiesException(lignes, versions, vj, premiersArrets);
  if (sites.length === 0) out.push('- aucune');
  else {
    out.push('| Motif | Règle | Nœud | Demandes | Étapes | Premier arrêt | Justes | À corriger | Jugées | Automatisables | Justifiées | Non comparables | Codes de l\'équipe |');
    out.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const s of sites) {
      const m = mesureDuSite(s, vj);
      const v = (n: number): string => (m ? String(n) : PAS_ENCORE);
      out.push(`| ${code(s.motif)} | ${code(s.regle)} | ${s.noeud === null ? 'hors graphe' : code(s.noeud.id)} | ${s.demandes} | ${s.etapes} | ${s.premierArret} | ${s.justes} | ${s.aCorriger} | ${vj === null ? PAS_ENCORE : s.jugees} | ${v(s.automatisables)} | ${v(s.justifiees)} | ${v(s.nonComparables)} | ${m ? s.codesEquipe.map((c) => `${code(c.code)} ${c.n}`).join(', ') : PAS_ENCORE} |`);
    }
  }
  return `${out.join('\n')}\n`;
}

// Ce que la mesure ne permet pas encore (page et export) : aucune levée de garde ni changement du routeur sur ces chiffres seuls.
export const NE_PERMET_PAS = 'Ce que la mesure ne permet pas encore : lever une garde ou changer une route. Il faut d\'abord un juge jugé fiable (règle ci-dessous), '
  + 'puis les critères de levée écrits dans docs/decisions-delegation.md, validés par Simon.';

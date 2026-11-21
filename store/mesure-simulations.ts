// Mesure de la mise en service à partir des simulations, des décisions réelles et des avis de l'équipe (store/revue-simulations.ts, lireLignesMesure) :
// module pur, sans base ni réseau, lu par la page « Mise en service » de l'application et par scripts/juge-concordance.ts (rapport complet).
//  - Mise en service : par flux et par type de réponse, décisions vues, part jugée juste, liste « À corriger » avec liens, seuils (100 par flux, 300
//    pour une écriture externe), borne 3/n ; les versions du routeur ne se mélangent jamais (le tableau porte sur la version courante de CHAQUE genre :
//    l'ombre hache les modèles seuls, la chaîne les modèles et les modes, leurs versions ne sont jamais égales).
//  - Écarts : ce que l'équipe a fait (juge aveugle) contre ce que le service aurait fait, par flux, type de réponse et règle, taux de concordance et
//    de justesse, écarts fréquents, évolution par version.
// Codes et identifiants seulement : jamais un texte de cliente ni la note d'un avis dans l'export.
import { FLUX } from './db.ts';
import type { LigneMesureSimulation } from './revue-simulations.ts';
import { ECARTS } from './schema-simulations.ts';
import type { Ecart } from './schema-simulations.ts';

export const SEUIL_FLUX = 100;
export const SEUIL_ECRITURE_EXTERNE = 300;
export const GROUPE_ECRITURE_EXTERNE = 'flux_1_A2 (écriture externe)';
export const GROUPE_SANS_FLUX = 'sans_flux';
// Groupes attendus, listés même sans observation (le plus en retard fixe la fin de la mesure).
export const GROUPES_ATTENDUS: readonly string[] = [...FLUX, GROUPE_ECRITURE_EXTERNE];
export const ECARTS_FREQUENTS_MAX = 10;
const TOUS = 'tous';

// Codes et règles du routeur (« §3.1 ligne C, F1 puis T2 », « §4 (point 4) ») : lettres, chiffres et ponctuation des règles ; tout autre caractère devient « ? ».
export const code = (v: string | null | undefined): string => (v == null ? '' : v.replace(/[^A-Za-z0-9_.:+ ,()§-]/g, '?').slice(0, 100));

const codeGroupe = (g: string): string => (g === GROUPE_ECRITURE_EXTERNE ? g : code(g));

export const groupeDe = (l: LigneMesureSimulation): string => (l.route === 'flux_1_A2' ? GROUPE_ECRITURE_EXTERNE : l.flux ?? GROUPE_SANS_FLUX);
export const seuilDe = (groupe: string): number => (groupe === GROUPE_ECRITURE_EXTERNE ? SEUIL_ECRITURE_EXTERNE : SEUIL_FLUX);

// Type de réponse : le code du modèle (T1 à T12), sinon le ticket ouvert (F1 à F5), « laisser » (exception), « rien » (aucune action), sinon la route.
export function typeDeReponse(l: Pick<LigneMesureSimulation, 'route' | 'codeMessage' | 'actions'>): string {
  if (l.codeMessage !== null) return l.codeMessage;
  const ticket = l.actions.find((a) => /^F[1-5]$/.test(a));
  if (ticket !== undefined) return ticket;
  if (l.route === 'exception') return 'laisser';
  if (l.route === 'aucune_action') return 'rien';
  return l.route;
}

export type VerdictCible = 'juste' | 'a_corriger' | 'non_juge';
// Plusieurs avis sur une carte : un seul « À corriger » suffit à la classer à corriger (position prudente) ; `divergent` signale le désaccord.
export function verdictDeCible(l: Pick<LigneMesureSimulation, 'avis'>): { verdict: VerdictCible; divergent: boolean } {
  const corriger = l.avis.some((a) => a.verdict === 'a_corriger');
  const juste = l.avis.some((a) => a.verdict === 'juste');
  return { verdict: corriger ? 'a_corriger' : juste ? 'juste' : 'non_juge', divergent: corriger && juste };
}

// Borne haute approchée à 95 % du taux d'erreur quand aucune erreur n'est vue sur n cartes jugées (règle des 3/n) ; null sans carte jugée ou avec une erreur.
export function borne3n(jugees: number, aCorriger: number): number | null {
  if (jugees === 0 || aCorriger > 0) return null;
  return Math.min(1, 3 / jugees);
}

// --- Fiabilité du juge v2 (H12 e, lot J1f ; docs/decisions-delegation.md « Levées de gardes », point 4) ---
// Règle proposée, à valider par Simon : le juge sert de critère quand 50 couples au moins, 90 % d'accord et aucun faux juste.
export const FIABILITE_COUPLES_MIN = 50;
export const FIABILITE_ACCORD_MIN = 0.9;

type AvecConcordances = Pick<LigneMesureSimulation, 'concordance' | 'concordances'>;
// Toutes les concordances d'une cible, une par version du juge (lireLignesMesure) ; à défaut, la dernière écrite seule.
const concordancesDe = (l: AvecConcordances): readonly NonNullable<LigneMesureSimulation['concordance']>[] => l.concordances ?? (l.concordance === null ? [] : [l.concordance]);
// Concordance d'une version du juge pour une cible : jamais celle d'une autre version, même plus récente (une version peut revenir : un texte modifié puis
// rétabli rend la version précédente). null : aucune.
export function concordanceDeVersion(l: AvecConcordances, version: string | null): LigneMesureSimulation['concordance'] {
  if (version === null) return null;
  return concordancesDe(l).findLast((c) => c.versionJuge === version) ?? null;
}

// Version du juge v2 (gravité écrite) au jugement le plus récent, toutes concordances confondues ; null tant qu'aucune ligne v2 n'existe (jamais une version v1).
export function versionJugeCourante(lignes: readonly AvecConcordances[]): string | null {
  // Règle unique, aussi celle de store/revue-simulations.ts versionJugeEnBase (SQL) : jugement le plus récent à la milliseconde, puis identifiant de la
  // concordance le plus grand. Jamais l'ordre de lecture des lignes (JUGE-DEPARTAGE-VERSION).
  let v: { version: string; le: number; id: number } | null = null;
  for (const l of lignes) {
    for (const c of concordancesDe(l)) {
      if ((c.gravite ?? null) === null) continue;
      const le = c.jugeLe?.getTime() ?? 0;
      const id = c.id ?? 0;
      if (v === null || le > v.le || (le === v.le && id >= v.id)) v = { version: c.versionJuge, le, id };
    }
  }
  return v?.version ?? null;
}

export interface Fiabilite {
  version: string | null;
  couples: number;
  accords: number;
  accord: number | null;
  fauxJustes: number;
  fauxGraves: number;
  utilisable: boolean;
  manque: 'couples' | 'accord' | 'faux_juste' | null;
}

// Couple : une concordance de la version courante du juge, de gravité même issue, issue compatible ou divergence grave, et au moins un avis de l'équipe.
// Accord : même ou compatible et la carte est juste, ou grave et la carte est à corriger. Faux juste : même ou compatible, carte à corriger. Faux grave :
// grave, carte juste. `laisse`, `non_comparable` et les divergences bénignes ne font jamais un couple.
export function fiabiliteJuge(lignes: readonly Pick<LigneMesureSimulation, 'concordance' | 'concordances' | 'avis'>[], version: string | null = versionJugeCourante(lignes)): Fiabilite {
  let couples = 0;
  let accords = 0;
  let fauxJustes = 0;
  let fauxGraves = 0;
  for (const l of lignes) {
    const c = concordanceDeVersion(l, version);
    if (c === null) continue;
    const g = c.gravite ?? null;
    if (g !== 'meme_issue' && g !== 'issue_compatible' && g !== 'divergence_grave') continue;
    const v = verdictDeCible(l).verdict;
    if (v === 'non_juge') continue;
    couples++;
    const grave = g === 'divergence_grave';
    if (grave === (v === 'a_corriger')) accords++;
    if (!grave && v === 'a_corriger') fauxJustes++;
    if (grave && v === 'juste') fauxGraves++;
  }
  const accord = couples === 0 ? null : accords / couples;
  const manque = couples < FIABILITE_COUPLES_MIN ? 'couples' : accord! < FIABILITE_ACCORD_MIN ? 'accord' : fauxJustes > 0 ? 'faux_juste' : null;
  return { version, couples, accords, accord, fauxJustes, fauxGraves, utilisable: manque === null, manque };
}

export type GenreCible = LigneMesureSimulation['cible']['genre'];
export interface VersionsCourantes { simulation: string | null; decision: string | null }
// Version d'une ligne : celle de l'ombre pour une simulation ; pour une décision réelle, celle de sa chaîne (une relance `+fil:N` compte avec elle).
export const versionDe = (l: Pick<LigneMesureSimulation, 'cible' | 'version'>): string => (l.cible.genre === 'decision' ? l.version.replace(/\+fil:\d+$/, '') : l.version);
// Version courante de chaque genre : celle de sa ligne la plus récente. Une ligne d'un genre ne retire jamais l'autre du compte ; une autre version du
// même genre n'entre jamais dans son compte.
export function versionsCourantes(lignes: readonly LigneMesureSimulation[]): VersionsCourantes {
  const derniere = (g: GenreCible): string | null => {
    const l = lignes.filter((x) => x.cible.genre === g).reduce<LigneMesureSimulation | null>((a, x) => (a === null || x.le >= a.le ? x : a), null);
    return l === null ? null : versionDe(l);
  };
  return { simulation: derniere('simulation'), decision: derniere('decision') };
}
export const estCourante = (l: LigneMesureSimulation, v: VersionsCourantes): boolean => versionDe(l) === v[l.cible.genre];

export interface Comptes {
  vues: number;
  jugees: number;
  justes: number;
  aCorriger: number;
  divergentes: number;
  partJuste: number | null; // justes / jugées
  borne3n: number | null;
}
function comptes(ls: readonly LigneMesureSimulation[]): Comptes {
  let jugees = 0, justes = 0, aCorriger = 0, divergentes = 0;
  for (const l of ls) {
    const v = verdictDeCible(l);
    if (v.verdict === 'non_juge') continue;
    jugees++;
    if (v.verdict === 'juste') justes++;
    else aCorriger++;
    if (v.divergent) divergentes++;
  }
  return { vues: ls.length, jugees, justes, aCorriger, divergentes, partJuste: jugees === 0 ? null : justes / jugees, borne3n: borne3n(jugees, aCorriger) };
}

export interface TypeMesure extends Comptes { type: string }
export interface GroupeMesure extends Comptes {
  groupe: string;
  seuil: number;
  resteAVoir: number; // seuil - décisions vues
  resteAJuger: number; // seuil - cartes jugées
  types: TypeMesure[];
}
export interface ACorriger {
  cible: LigneMesureSimulation['cible'];
  dossierId: number | null;
  filId: string;
  groupe: string;
  type: string;
  regle: string;
  version: string;
  rang: number | null;
  attendus: string[]; // ce que les personnes ont dit qu'il aurait fallu faire, sans doublon
  actions: string[]; // réclamations et relances Futurlog du service (F1 à F5) : le type seul masquerait une réclamation
  processusEquipe: string | null; // ce que l'équipe a fait selon le juge (null : pas jugée)
  ecart: Ecart | null;
  notes: string[]; // phrases de l'équipe : page d'administration seulement, jamais dans l'export
}
export interface MiseEnService {
  versions: VersionsCourantes;
  autresVersions: { genre: GenreCible; version: string; vues: number; jugees: number; justes: number; aCorriger: number }[];
  groupes: GroupeMesure[];
  aCorriger: ACorriger[];
}

export function miseEnService(lignes: readonly LigneMesureSimulation[]): MiseEnService {
  const versions = versionsCourantes(lignes);
  const ici = lignes.filter((l) => estCourante(l, versions));
  const observes = [...new Set(ici.map(groupeDe))].filter((g) => !GROUPES_ATTENDUS.includes(g)).sort();
  const groupes: GroupeMesure[] = [...GROUPES_ATTENDUS, ...observes].map((groupe) => {
    const du = ici.filter((l) => groupeDe(l) === groupe);
    const c = comptes(du);
    const seuil = seuilDe(groupe);
    const types = [...new Set(du.map(typeDeReponse))].sort().map((type) => ({ type, ...comptes(du.filter((l) => typeDeReponse(l) === type)) }));
    return { groupe, seuil, resteAVoir: Math.max(0, seuil - c.vues), resteAJuger: Math.max(0, seuil - c.jugees), ...c, types };
  });
  const aCorriger: ACorriger[] = ici.filter((l) => verdictDeCible(l).verdict === 'a_corriger').map((l) => ({
    cible: l.cible, dossierId: l.dossierId, filId: l.filId, groupe: groupeDe(l), type: typeDeReponse(l), regle: l.regle, version: l.version, rang: l.rang,
    attendus: [...new Set(l.avis.filter((a) => a.verdict === 'a_corriger' && a.attendu !== null).map((a) => a.attendu!))].sort(),
    actions: l.actions.filter((a) => /^F[1-5]$/.test(a)), processusEquipe: l.concordance?.processusEquipe ?? null, ecart: l.concordance?.ecart ?? null,
    notes: l.avis.flatMap((a) => (a.verdict === 'a_corriger' && a.note !== null ? [a.note] : [])),
  })).sort((a, b) => (a.dossierId ?? 0) - (b.dossierId ?? 0) || (a.rang ?? 0) - (b.rang ?? 0));
  const autres = parGenreEtVersion(lignes.filter((l) => !estCourante(l, versions))).map(({ genre, version, ls }) => {
    const c = comptes(ls);
    return { genre, version, vues: c.vues, jugees: c.jugees, justes: c.justes, aCorriger: c.aCorriger };
  });
  return { versions, autresVersions: autres, groupes, aCorriger };
}

// Lignes groupées par genre puis par version (décisions d'abord, puis simulations ; versions triées).
function parGenreEtVersion(lignes: readonly LigneMesureSimulation[]): { genre: GenreCible; version: string; ls: LigneMesureSimulation[] }[] {
  const sortie: { genre: GenreCible; version: string; ls: LigneMesureSimulation[] }[] = [];
  for (const genre of ['decision', 'simulation'] as const) {
    const du = lignes.filter((l) => l.cible.genre === genre);
    for (const version of [...new Set(du.map(versionDe))].sort()) sortie.push({ genre, version, ls: du.filter((l) => versionDe(l) === version) });
  }
  return sortie;
}

// --- Écarts avec ce que l'équipe a réellement fait ---

export interface MesureEcarts {
  cle: string;
  lignes: number; // lignes jugées par le juge (une concordance écrite)
  comparables: number; // hors « non comparable »
  concordants: number;
  tauxConcordance: number | null; // concordants / comparables
  parEcart: Record<Ecart, number>;
  jugees: number; // cartes avec un avis de l'équipe
  justes: number;
  tauxJustesse: number | null; // justes / jugées par l'équipe
}
export const CAS_PAR_ECART_MAX = 10;
export interface EcartFrequent { ecart: Ecart; type: string; regle: string; n: number; cas: { cible: LigneMesureSimulation['cible']; dossierId: number | null }[] }
export interface EvolutionVersion {
  genre: GenreCible;
  version: string;
  vues: number;
  comparables: number;
  concordants: number;
  tauxConcordance: number | null;
  jugees: number;
  justes: number;
  tauxJustesse: number | null;
}
export interface Comparaison {
  total: MesureEcarts;
  parFlux: MesureEcarts[];
  parType: MesureEcarts[];
  parRegle: MesureEcarts[];
  frequents: EcartFrequent[];
  evolution: EvolutionVersion[];
}

const ecartsVides = (): Record<Ecart, number> => Object.fromEntries(ECARTS.map((e) => [e, 0])) as Record<Ecart, number>;
const taux = (a: number, b: number): number | null => (b === 0 ? null : a / b);

function mesureEcarts(cle: string, ls: readonly LigneMesureSimulation[]): MesureEcarts {
  const parEcart = ecartsVides();
  let lignes = 0;
  for (const l of ls) {
    if (l.concordance === null) continue;
    lignes++;
    parEcart[l.concordance.ecart]++;
  }
  const comparables = lignes - parEcart.non_comparable;
  const c = comptes(ls);
  return { cle, lignes, comparables, concordants: parEcart.concordant, tauxConcordance: taux(parEcart.concordant, comparables), parEcart, jugees: c.jugees, justes: c.justes, tauxJustesse: c.partJuste };
}
const ventiler = (ls: readonly LigneMesureSimulation[], cle: (l: LigneMesureSimulation) => string): MesureEcarts[] =>
  [...new Set(ls.map(cle))].sort().map((k) => mesureEcarts(k, ls.filter((l) => cle(l) === k)));

// Toutes versions du routeur : `evolution` les sépare (par genre) ; les autres tableaux portent sur les versions courantes de chaque genre.
export function comparaison(lignes: readonly LigneMesureSimulation[], versions: VersionsCourantes = versionsCourantes(lignes)): Comparaison {
  const ici = lignes.filter((l) => estCourante(l, versions));
  const freq = new Map<string, EcartFrequent>();
  for (const l of ici) {
    const e = l.concordance?.ecart;
    if (e === undefined || e === 'concordant' || e === 'non_comparable') continue;
    const type = typeDeReponse(l);
    const k = `${e}|${type}|${l.regle}`;
    const avant = freq.get(k);
    const cas = [...(avant?.cas ?? []), { cible: l.cible, dossierId: l.dossierId }].slice(0, CAS_PAR_ECART_MAX);
    freq.set(k, { ecart: e, type, regle: l.regle, n: (avant?.n ?? 0) + 1, cas });
  }
  const frequents = [...freq.values()].sort((a, b) => b.n - a.n || a.ecart.localeCompare(b.ecart) || a.type.localeCompare(b.type) || a.regle.localeCompare(b.regle)).slice(0, ECARTS_FREQUENTS_MAX);
  const evolution: EvolutionVersion[] = parGenreEtVersion(lignes).map(({ genre, version, ls }) => {
    const m = mesureEcarts(version, ls);
    return { genre, version, vues: ls.length, comparables: m.comparables, concordants: m.concordants, tauxConcordance: m.tauxConcordance, jugees: m.jugees, justes: m.justes, tauxJustesse: m.tauxJustesse };
  });
  return {
    total: mesureEcarts(TOUS, ici), parFlux: ventiler(ici, groupeDe), parType: ventiler(ici, typeDeReponse), parRegle: ventiler(ici, (l) => l.regle),
    frequents, evolution,
  };
}

// --- Export Markdown, en codes ---

const pc = (v: number | null): string => (v === null ? 'non estimable' : `${(100 * v).toFixed(1)} %`);
const tableEcarts = (titre: string, ms: readonly MesureEcarts[]): string[] => [
  `### ${titre}`, '',
  `| Clé | Lignes jugées | Comparables | Concordants | Taux de concordance | ${ECARTS.filter((e) => e !== 'concordant' && e !== 'non_comparable').join(' | ')} | Non comparables | Cartes jugées par l'équipe | Justes | Taux de justesse |`,
  `| --- | --- | --- | --- | --- | ${ECARTS.filter((e) => e !== 'concordant' && e !== 'non_comparable').map(() => '---').join(' | ')} | --- | --- | --- | --- |`,
  ...ms.map((m) => `| ${codeGroupe(m.cle)} | ${m.lignes} | ${m.comparables} | ${m.concordants} | ${pc(m.tauxConcordance)} | ${ECARTS.filter((e) => e !== 'concordant' && e !== 'non_comparable').map((e) => m.parEcart[e]).join(' | ')} | ${m.parEcart.non_comparable} | ${m.jugees} | ${m.justes} | ${pc(m.tauxJustesse)} |`),
  ...(ms.length === 0 ? ['| aucune | | | | | | | | | | | | |'] : []), '',
];

export const NOTE_CONCORDANCE = 'Concordance selon le juge, à confirmer par Brow.X ; ce n\'est pas un critère de mise en service. « Ticket manquant » et « ticket en trop » sont des '
  + 'inférences (l\'API Futurlog ne lit pas les tickets). Une simulation de rang 2 ou plus est faite sans les réponses précédentes de l\'équipe.';

export function rapportComparatif(lignes: readonly LigneMesureSimulation[], maintenant: Date): string {
  const m = miseEnService(lignes);
  const c = comparaison(lignes, m.versions);
  const sortie: string[] = ['# Comparaison de ce que le service aurait fait et de ce que l\'équipe a fait', '', NOTE_CONCORDANCE, '',
    `Versions courantes du routeur (${maintenant.toISOString().slice(0, 10)}) : simulations ${code(m.versions.simulation) || 'aucune'}, décisions réelles ${code(m.versions.decision) || 'aucune'}. Les autres versions ne sont jamais mélangées à leur compte.`, ''];
  sortie.push('## Mise en service (avis de l\'équipe)', '', '| Flux | Type de réponse | Décisions vues | Cartes jugées | Justes | À corriger | Part juste | Seuil | Reste à voir | Reste à juger | Borne 3/n |');
  sortie.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const g of m.groupes) {
    sortie.push(`| ${codeGroupe(g.groupe)} | ${TOUS} | ${g.vues} | ${g.jugees} | ${g.justes} | ${g.aCorriger} | ${pc(g.partJuste)} | ${g.seuil} | ${g.resteAVoir} | ${g.resteAJuger} | ${g.borne3n === null ? 'non affichée' : pc(g.borne3n)} |`);
    for (const t of g.types) sortie.push(`| ${codeGroupe(g.groupe)} | ${code(t.type)} | ${t.vues} | ${t.jugees} | ${t.justes} | ${t.aCorriger} | ${pc(t.partJuste)} | | | | ${t.borne3n === null ? 'non affichée' : pc(t.borne3n)} |`);
  }
  sortie.push('', '### À corriger', '');
  // Jamais la note d'un avis : codes seulement.
  for (const a of m.aCorriger) {
    sortie.push(`- ${a.cible.genre} ${a.cible.id}, demande ${a.dossierId ?? 'inconnue'}, ${codeGroupe(a.groupe)} ${code(a.type)}${a.actions.length === 0 ? '' : ` + ${a.actions.map(code).join('+')}`}, règle ${code(a.regle)}${a.rang === null ? '' : `, rang ${a.rang}`}, attendu ${a.attendus.map(code).join('/') || 'non précisé'}`
      + `${a.processusEquipe === null ? '' : `, équipe ${code(a.processusEquipe)}`}${a.ecart === null ? '' : `, écart ${a.ecart}`}`);
  }
  if (m.aCorriger.length === 0) sortie.push('- aucune');
  sortie.push('', '## Écarts avec les actions réelles de l\'équipe', '');
  sortie.push(...tableEcarts('Total', [c.total]), ...tableEcarts('Par flux', c.parFlux), ...tableEcarts('Par type de réponse', c.parType), ...tableEcarts('Par règle', c.parRegle));
  sortie.push('### Écarts fréquents', '');
  for (const f of c.frequents) sortie.push(`- ${f.ecart} : ${code(f.type)}, règle ${code(f.regle)} : ${f.n} (${f.cas.map((x) => `${x.cible.genre} ${x.cible.id}, demande ${x.dossierId ?? 'inconnue'}`).join(' ; ')})`);
  if (c.frequents.length === 0) sortie.push('- aucun');
  sortie.push('', '### Évolution par version du routeur', '', '| Genre | Version | Décisions vues | Comparables | Concordants | Taux de concordance | Cartes jugées | Justes | Taux de justesse |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const e of c.evolution) sortie.push(`| ${e.genre} | ${code(e.version)} | ${e.vues} | ${e.comparables} | ${e.concordants} | ${pc(e.tauxConcordance)} | ${e.jugees} | ${e.justes} | ${pc(e.tauxJustesse)} |`);
  if (c.evolution.length === 0) sortie.push('| aucune | | | | | | | | |');
  return `${sortie.join('\n')}\n`;
}

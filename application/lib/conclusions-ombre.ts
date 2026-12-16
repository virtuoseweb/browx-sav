// Conclusions de la page Mise en service (JUGE-CONCLUSIONS ; conception juge-h13 §3.4) : ce que la mesure du juge dit qu'il reste à faire pour que le service
// traite plus de demandes, en six listes et une liste de travail ordonnée. Pur, sans base ni SDK : lit les lignes de store/revue-simulations.ts (lireLignesMesure) et
// le bilan des parcours de l'onglet Simulé. Vue d'administration : le vocabulaire technique est permis ; aucun texte de cliente ni note d'avis ne passe ici.
// Version du juge : celle de la page (versionJugeCourante) ; sans elle, les listes qui viennent du juge sont vides, jamais inventées.
import { cartesAVerifier, v2De } from '../../store/mesure-juge.ts';
import { code, estCourante, typeDeReponse, versionJugeCourante, versionsCourantes } from '../../store/mesure-simulations.ts';
import type { VersionsCourantes } from '../../store/mesure-simulations.ts';
import type { LigneMesureSimulation } from '../../store/revue-simulations.ts';
import type { BilanParcours } from './simule.ts';
import { raisonSimulee } from './vocabulaire-categories.ts';
import type { RaisonSimulee } from './vocabulaire-categories.ts';
// Lectures à revoir : désaccord des lecteurs, et les trois causes de lecture séparées le 2026-12-16 (POURQUOI-1216) pour l'affichage.
const LECTURE_A_REVOIR: ReadonlySet<RaisonSimulee> = new Set(['lecture_incertaine', 'plusieurs_demandes', 'langue', 'lecture_non_fiable']);
import { MISE_EN_SERVICE } from './vocabulaire-simulations.ts';

export const ACTIONS_TRAVAIL = ['brancher_modele', 'ecrire_modele', 'ajouter_entree_base', 'renseigner_valeur', 'revoir_lecture', 'revoir_divergence'] as const;
export type ActionTravail = (typeof ACTIONS_TRAVAIL)[number];

export interface ExempleConclusion { cible: LigneMesureSimulation['cible']; dossierId: number | null }
// Un groupe : une clé (code, motif, thème…), les demandes distinctes qu'il retient et ses étapes.
export interface GroupeConclusion { cle: string; demandes: number; etapes: number; exemples: ExempleConclusion[] }
export interface Travail extends GroupeConclusion { action: ActionTravail; preuve: string }
export interface Conclusions {
  mesure: boolean; // une version du juge existe : sans elle, les listes du juge sont « pas encore mesuré », jamais vides par erreur
  causes: BilanParcours['arrets'];
  modelesManquants: GroupeConclusion[];
  modelesNonChoisis: GroupeConclusion[];
  entreesManquantes: GroupeConclusion[];
  valeursARenseigner: GroupeConclusion[];
  lecturesIncertaines: GroupeConclusion[];
  divergences: GroupeConclusion[];
  travail: Travail[];
}

// Ce qui prouvera que le travail est fait (page et export) : une mesure à la version suivante, jamais une impression.
export const PREUVES: Record<ActionTravail, string> = {
  ecrire_modele: 'un modèle enregistré, puis la même clé en meme_code à la version suivante',
  brancher_modele: 'une règle de routage ou une fiche du moteur qui rend ce code, d’abord en ombre',
  ajouter_entree_base: 'issue ok de la réponse tirée de la base sur la même clé',
  renseigner_valeur: 'valeur renseignée dans Réponses types, étape suivante simulée',
  revoir_lecture: 'les deux lectures du message s’accordent à la version suivante',
  revoir_divergence: 'un avis sur chaque carte : confirmée ou infirmée',
};
const EXEMPLES_MAX = 3;
const BASE_SANS_REPONSE: readonly string[] = ['sans_candidate', 'non_couverte', 'hors_base'];

function groupes(lignes: readonly LigneMesureSimulation[], cleDe: (l: LigneMesureSimulation) => string): GroupeConclusion[] {
  const m = new Map<string, LigneMesureSimulation[]>();
  for (const l of lignes) { const k = cleDe(l); m.set(k, [...(m.get(k) ?? []), l]); }
  return [...m].map(([cle, ls]) => ({
    // Une étape restée sans demande (orpheline dont aucune autre étape ne donne la demande de sa conversation) compte pour une demande par conversation : jamais 0.
    cle, etapes: ls.length, demandes: new Set(ls.map((l) => (l.dossierId !== null ? `d:${l.dossierId}` : `f:${l.filId}`))).size,
    exemples: ls.slice(0, EXEMPLES_MAX).map((l) => ({ cible: l.cible, dossierId: l.dossierId })),
  })).sort(parDemandes);
}
// Demandes distinctes d'abord (ce que le travail rend à l'équipe), puis étapes, puis clé : jamais les étapes seules.
const parDemandes = (a: GroupeConclusion, b: GroupeConclusion): number => b.demandes - a.demandes || b.etapes - a.etapes || a.cle.localeCompare(b.cle);

export function conclusions(lues: readonly LigneMesureSimulation[], bilan: BilanParcours, versions: VersionsCourantes, versionJuge: string | null): Conclusions {
  // Décision orpheline (sans demande) : rattachée à la demande d'une autre étape de sa conversation, comme le filtre de l'onglet Simulé (deLaDemande, par la
  // conversation) ; sans autre étape, elle reste sans demande et compte pour une par conversation (groupes).
  const demandeDuFil = new Map(lues.filter((l) => l.dossierId !== null).map((l) => [l.filId, l.dossierId]));
  const lignes = lues.map((l) => (l.dossierId !== null ? l : { ...l, dossierId: demandeDuFil.get(l.filId) ?? null }));
  const courantes = lignes.filter((l) => estCourante(l, versions));
  const jugees = courantes.filter((l) => v2De(l, versionJuge) !== null);
  const v = (l: LigneMesureSimulation) => v2De(l, versionJuge)!;
  const laissees = jugees.filter((l) => v(l).gravite === 'laisse');
  const sansModele = (l: LigneMesureSimulation): boolean => (v(l).codeEquipe ?? 'aucun') === 'aucun';
  const modelesManquants = groupes(laissees.filter((l) => sansModele(l) && v(l).substantielle === true), (l) => `${v(l).intentionTraitee ?? '?'}|${v(l).processusEquipe ?? '?'}|${v(l).theme ?? '?'}`);
  const modelesNonChoisis = groupes(laissees.filter((l) => !sansModele(l)), (l) => v(l).codeEquipe!);
  const entreesManquantes = groupes(jugees.filter((l) => {
    const c = v(l);
    const renseigne = c.issueEquipe === 'information' && c.theme != null && c.theme !== 'sans_objet';
    const baseSansReponse = l.codeMessage === 'T15' && l.issueBase != null && BASE_SANS_REPONSE.includes(l.issueBase);
    return renseigne && (baseSansReponse || c.issueService === 'laisser');
  }), (l) => v(l).theme!);
  const valeursARenseigner = bilan.arrets.filter((a) => a.cause === 'valeurARenseigner').map((a): GroupeConclusion => ({ cle: `etape ${a.etape}`, demandes: a.n, etapes: a.n, exemples: [] })).sort(parDemandes);
  const lecturesIncertaines = groupes(courantes.filter((l) => l.route === 'exception' && LECTURE_A_REVOIR.has(raisonSimulee(l.motif, 'exception', 'exception'))), (l) => l.motif);
  const aVerifier = cartesAVerifier(lignes, versions, versionJuge, '').filter((c) => c.raison === 'grave');
  const parCible = new Map(lignes.map((l) => [`${l.cible.genre}:${l.cible.id}`, l]));
  const divergences = groupes(aVerifier.map((c) => parCible.get(`${c.cible.genre}:${c.cible.id}`)!), (l) => v(l).causeGravite ?? '');
  const entrees: [ActionTravail, GroupeConclusion[]][] = [['ecrire_modele', modelesManquants], ['brancher_modele', modelesNonChoisis], ['ajouter_entree_base', entreesManquantes],
    ['renseigner_valeur', valeursARenseigner], ['revoir_lecture', lecturesIncertaines], ['revoir_divergence', divergences]];
  const travail = entrees.flatMap(([action, gs]) => gs.map((g): Travail => ({ ...g, action, preuve: PREUVES[action] })))
    .sort((a, b) => parDemandes(a, b) || ACTIONS_TRAVAIL.indexOf(a.action) - ACTIONS_TRAVAIL.indexOf(b.action));
  return { mesure: versionJuge !== null, causes: bilan.arrets, modelesManquants, modelesNonChoisis, entreesManquantes, valeursARenseigner, lecturesIncertaines, divergences, travail };
}

// Clé composée lue (page et export) : « | » devient « · » ; `nettoyer` s'applique à chaque champ (code() pour l'export, où « ? » dit un champ inconnu).
export const cleLue = (cle: string, nettoyer: (x: string) => string = (x) => x): string => cle.split('|').map(nettoyer).join(' · ');

// Conclusions telles que la page et l'export les lisent : versions courantes du routeur et du juge tirées des mêmes lignes (jamais une version du juge oubliée).
export const conclusionsDesLignes = (lignes: readonly LigneMesureSimulation[], bilan: BilanParcours): Conclusions =>
  conclusions(lignes, bilan, versionsCourantes(lignes), versionJugeCourante(lignes));

const PAS_ENCORE = 'pas encore mesuré';
// Rapport Markdown (export de la page) : codes, clés et nombres seulement, jamais une note d'avis ni un texte.
export function rapportConclusions(c: Conclusions): string {
  const out: string[] = ['# Conclusions : ce qu\'il reste à faire', ''];
  if (!c.mesure) out.push(`Listes du juge : ${PAS_ENCORE} (aucune concordance v2 écrite).`, '');
  // `mesure` : liste tirée du juge ; vide sans version du juge, elle dit « pas encore mesuré » comme la page (ListeConclusion), jamais « aucun ».
  // `id` : celui de la page (data-conclusions-vide), qui donne le genre de la liste : « aucun » ou « aucune » (MISE_EN_SERVICE.conclusionsAucunDe).
  const liste = (id: string, titre: string, gs: readonly GroupeConclusion[], mesure: boolean): void => {
    out.push(`## ${titre}`, '');
    if (gs.length === 0) out.push(mesure ? `- ${MISE_EN_SERVICE.conclusionsAucunDe(id)}` : `- ${PAS_ENCORE}`);
    else for (const g of gs) out.push(`- ${cleLue(g.cle, code)} : ${g.demandes} demande${g.demandes > 1 ? 's' : ''}, ${g.etapes} étape${g.etapes > 1 ? 's' : ''}`);
    out.push('');
  };
  liste('modeles-manquants', 'Modèles manquants', c.modelesManquants, c.mesure);
  liste('modeles-non-choisis', 'Modèles existants non choisis par le service', c.modelesNonChoisis, c.mesure);
  liste('entrees-manquantes', 'Entrées de base manquantes', c.entreesManquantes, c.mesure);
  liste('valeurs', 'Valeurs à renseigner', c.valeursARenseigner, true);
  liste('lectures-incertaines', 'Lectures incertaines', c.lecturesIncertaines, true);
  liste('divergences', 'Divergences à vérifier', c.divergences, c.mesure);
  out.push('## Liste de travail', '');
  if (c.travail.length === 0) out.push(c.mesure ? '- aucune' : `- ${PAS_ENCORE}`);
  else {
    out.push('| Action | Clé | Demandes | Étapes | Exemples | Preuve |', '| --- | --- | --- | --- | --- | --- |');
    for (const t of c.travail) out.push(`| ${t.action} | ${cleLue(t.cle, code)} | ${t.demandes} | ${t.etapes} | ${t.exemples.map((e) => (e.dossierId === null ? `${e.cible.genre} ${e.cible.id}` : `n° ${e.dossierId}`)).join(', ')} | ${t.preuve} |`);
  }
  return `${out.join('\n')}\n`;
}

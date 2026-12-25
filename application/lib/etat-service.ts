// État du service et compteurs du menu, en données pures (rendus par components/etat-service.tsx, testés par lib/etat-service.spec.ts).
// Une valeur illisible s'écrit « illisible » en famille échec, jamais une position supposée ; seul l'arrêt actif, un disjoncteur ouvert
// ou une lecture en échec prennent la famille échec. Le store n'est importé qu'en type : le module se charge sans base.
//
// Deux lectures du même état : `phraseEtat` (lot U1, docs/ux-equipe.md §2, table de vérité) pour la barre du haut de tous les rôles, et
// `marquesEtat` (marqueurs techniques : arrêt, envoi réel, mode, disjoncteurs) pour les « Détails techniques » de l'administration.
import type { ModePassage } from '../../store/schema.ts';
import type { Lu, ReglagesLus } from '../../store/tableau.ts';
import { MODE_PASSAGE, libelleFlux } from './libelles.ts';
import type { Famille } from './libelles.ts';
import { ETAT_SUJET_EQUIPE, FLUX_EQUIPE, PHRASES_ETAT, PHRASES_ETAT_SUJETS, SUJETS_COMPLEMENT } from './vocabulaire-equipe.ts';

export interface Marque { cle: string; nom: string; texte: string; famille: Famille; detail?: string }

export function rendu<T>(lu: Lu<T>, f: (v: T) => { texte: string; famille: Famille }): { texte: string; famille: Famille; detail?: string } {
  return 'valeur' in lu ? f(lu.valeur) : { texte: 'illisible', famille: 'etat-echec', detail: lu.illisible };
}

// Trois marques toujours (arrêt, envoi réel, mode des passages planifiés), puis une par disjoncteur ouvert ou illisible : un disjoncteur
// fermé n'est pas écrit, la barre reste courte quand tout va bien.
export function marquesEtat(r: ReglagesLus): Marque[] {
  const marques: Marque[] = [
    { cle: 'arret', nom: 'Arrêt', ...rendu(r.arret, (v) => (v ? { texte: 'oui', famille: 'etat-echec' as const } : { texte: 'non', famille: 'etat-ombre' as const })) },
    { cle: 'envoi', nom: 'Envoi réel', ...rendu(r.envoiActif, (v) => (v ? { texte: 'actif', famille: 'etat-envoi' as const } : { texte: 'coupé', famille: 'etat-ombre' as const })) },
    { cle: 'mode', nom: 'Mode', ...rendu(r.modeCron, (v) => (Object.hasOwn(MODE_PASSAGE, v) ? { texte: MODE_PASSAGE[v].libelle, famille: MODE_PASSAGE[v].famille } : { texte: 'illisible', famille: 'etat-echec' as const })) },
  ];
  for (const f of r.flux) {
    const d = rendu(f.disjoncteur, (v) => ({ texte: v === 'ferme' ? 'fermé' : 'ouvert', famille: v === 'ferme' ? 'etat-envoi' as const : 'etat-echec' as const }));
    if (d.texte !== 'fermé') marques.push({ cle: `disjoncteur_${f.flux}`, nom: `Disjoncteur ${libelleFlux(f.flux)}`, ...d });
  }
  return marques;
}

// Compteur d'une ligne du menu : rien à zéro, « ? » en famille échec si la lecture a échoué (jamais un zéro supposé).
export type Compteurs = { urgentes: number; alertes: number } | null;
export function compteurAffiche(c: Compteurs, de: 'urgentes' | 'alertes'): { texte: string; libelle: string; famille: Famille } | null {
  if (c === null) return { texte: '?', libelle: 'compteur illisible', famille: 'etat-echec' };
  const n = c[de];
  if (!Number.isFinite(n) || n < 0) return { texte: '?', libelle: 'compteur illisible', famille: 'etat-echec' };
  if (n === 0) return null;
  const s = n > 1 ? 's' : '';
  return de === 'urgentes'
    ? { texte: String(n), libelle: `${n} exception${s} urgente${s} sur 7 jours`, famille: 'etat-echec' }
    : { texte: String(n), libelle: `${n} alerte${s} non acquittée${s}`, famille: 'etat-attention' };
}

// REMBOURSEMENTS-ECRAN-ALLEGE (lot C) : compteur de l'entrée « À confirmer » du menu, équipe et administration : remboursements à valider (la même
// lecture que le lien d'Aujourd'hui, store/remboursements.ts nombreAValider) et actions réelles à confirmer (store/gestes.ts nombreAConfirmer, D7).
// `gestes` absent : remboursements seuls. Une lecture en échec (null ou illisible) ne ressemble jamais à « rien à confirmer » : « ? » en famille
// échec, précédé du compte connu quand l'autre lecture a réussi, avec une phrase en mots (comme compteurConnaissance). Tout est lu : zéro, rien.
const PARTIE_ILLISIBLE = { remboursements: 'les remboursements à valider n’ont pas pu être comptés', gestes: 'les actions à confirmer n’ont pas pu être comptées', demandes: 'les gestes à faire n’ont pas pu être comptés' };
// `demandes` (A-CONFIRMER-1225, lib/a-confirmer.ts) : demandes déjà répondues où il reste un geste, sans fiche.
export function compteurRemboursements(n: number | null, gestes: number | null = 0, demandes: number | null = 0): { texte: string; libelle: string; famille: Famille } | null {
  const lu = (v: number | null): number | null => (v !== null && Number.isFinite(v) ? Math.max(0, v) : null);
  const r = lu(n);
  const g = lu(gestes);
  const d = lu(demandes);
  const parties = [
    ...(r !== null && r > 0 ? [`${r} remboursement${r > 1 ? 's' : ''} à valider`] : []),
    ...(g !== null && g > 0 ? [`${g} action${g > 1 ? 's' : ''} à confirmer`] : []),
    ...(d !== null && d > 0 ? [`${d} geste${d > 1 ? 's' : ''} à faire`] : []),
  ];
  const connu = (r ?? 0) + (g ?? 0) + (d ?? 0);
  if (r === null || g === null || d === null) {
    if (connu <= 0) return { texte: '?', libelle: 'Le nombre de choses à confirmer n’a pas pu être affiché', famille: 'etat-echec' };
    return { texte: `${connu} ?`, libelle: `${parties.join(', ')} ; ${r === null ? PARTIE_ILLISIBLE.remboursements : g === null ? PARTIE_ILLISIBLE.gestes : PARTIE_ILLISIBLE.demandes}`, famille: 'etat-echec' };
  }
  if (connu <= 0) return null;
  return { texte: String(connu), libelle: parties.length > 2 ? `${parties.slice(0, -1).join(', ')} et ${parties.at(-1)!}` : parties.join(' et '), famille: 'etat-attention' };
}

// Base de connaissance (lot K5) : informations À vérifier ; absent à zéro, « ? » si la lecture échoue (docs/design.md §7, Menu latéral).
export function compteurConnaissance(n: number | null): { texte: string; libelle: string; famille: Famille } | null {
  if (n === null) return { texte: '?', libelle: 'Nombre d’informations à vérifier illisible', famille: 'etat-echec' };
  if (!Number.isFinite(n) || n <= 0) return null;
  return { texte: String(n), libelle: `${n} information${n > 1 ? 's' : ''} à vérifier`, famille: 'etat-attention' };
}

// --- Phrase d'état (lot U1, table de vérité du §2) ---

// Ordre des modes, du plus bas au plus haut (store/schema.ts, MODES_PASSAGE) : recopié ici, le module ne charge pas le schéma (drizzle).
// lib/etat-service.spec.ts vérifie l'égalité avec MODES_PASSAGE et avec modeEffectif (store/db.ts).
const RANG_MODE: readonly ModePassage[] = ['ombre', 'brouillon', 'envoi'];

export type EtatSujet = keyof typeof ETAT_SUJET_EQUIPE;
// Famille de l'état d'un sujet : la barre du haut et /reglages lisent la même table.
export const FAMILLE_SUJET: Record<EtatSujet, Famille> = { observe: 'etat-ombre', prepare: 'etat-brouillon', repond: 'etat-envoi', pause: 'etat-attention' };
export interface SujetLu { flux: string; sujet: string; etat: EtatSujet; texte: string }

export interface EntreeEtat {
  // Réglages du service (store/tableau.ts, reglages) ; null : la lecture a échoué.
  reglages: ReglagesLus | null;
  // `envoi_manuel_actif` (store/db.ts, reglagesEnvoiManuel), que ReglagesLus ne lit pas ; illisible si la lecture a levé.
  envoiManuelActif: Lu<boolean>;
  // Jeton de déclenchement présent (lib/declencheur.ts, jetonDeclencheur) et départ immédiat d'un message de l'équipe (lib/envoi-manuel.ts,
  // departPrevu, L15) : « dans quelques minutes » seulement si les deux sont vrais, sinon la tournée de 11 h ou de 19 h 30.
  jeton: boolean;
  departImmediat: boolean;
}

export type CasEtat = 'illisible' | 'pause' | 'marche';
export interface PhraseEtat {
  cas: CasEtat;
  courte: string;
  longue: string[];
  famille: Famille;
  sujets: SujetLu[];
  // L'arrêt est lu « actif » : le bouton « Mettre en pause » ne s'affiche pas.
  arretActif: boolean;
  // Ce que deviennent les réponses de l'équipe (dernière phrase de `longue`, ou celle que porte « J'observe ») ; null en pause ou illisible.
  // /reglages la montre dans la rangée « Vos envois depuis l'application », jamais en tête.
  vosReponses: string | null;
}

// Mode effectif d'un sujet : le plus bas du mode des passages planifiés et du mode du sujet (store/db.ts, modeEffectif, pour une décision libre).
export const modeDuSujet = (cron: ModePassage, sujet: ModePassage): ModePassage => RANG_MODE[Math.min(RANG_MODE.indexOf(cron), RANG_MODE.indexOf(sujet))]!;

// État d'un sujet, d'après les réglages lus (jobs/actions.ts, reglagesOuverts : le service répond seul si le mode effectif est `envoi`, l'envoi
// réel actif et le disjoncteur fermé). Un disjoncteur ouvert ne met en pause que ce que le service enverrait seul : envoi réel coupé, le sujet
// observe (rien ne partirait, disjoncteur ou non) ; en brouillon il ne change rien.
export function etatDuSujet(cron: ModePassage, sujet: ModePassage, envoiActif: boolean, disjoncteur: 'ouvert' | 'ferme'): EtatSujet {
  const mode = modeDuSujet(cron, sujet);
  if (mode === 'brouillon') return 'prepare';
  if (mode !== 'envoi' || !envoiActif) return 'observe';
  return disjoncteur === 'ouvert' ? 'pause' : 'repond';
}

// Phrase d'un sujet sous son état (/reglages, rangée du sujet) : les phrases de la phrase longue, pour ce seul sujet.
export function phraseSujet(flux: string, etat: EtatSujet): string {
  const s = listeSujets([flux]);
  if (etat === 'repond') return PHRASES_ETAT_SUJETS.repondSeule(s);
  if (etat === 'prepare') return PHRASES_ETAT_SUJETS.prepare(s);
  if (etat === 'pause') return PHRASES_ETAT_SUJETS.enPause(s, 1);
  return PHRASES_ETAT_SUJETS.observe(s);
}

// « au suivi de colis », « au suivi de colis et aux demandes de rétractation », « a, b et c ».
export function listeSujets(flux: readonly string[]): string {
  const c = flux.map((f) => SUJETS_COMPLEMENT[f] ?? 'aux autres demandes');
  return c.length <= 1 ? (c[0] ?? '') : `${c.slice(0, -1).join(', ')} et ${c.at(-1)}`;
}

const ILLISIBLE: Omit<PhraseEtat, 'arretActif' | 'vosReponses'> = {
  cas: 'illisible', courte: PHRASES_ETAT.illisible.courte, longue: [PHRASES_ETAT.illisible.longue], famille: 'etat-echec', sujets: [],
};

export function phraseEtat(e: EntreeEtat): PhraseEtat {
  const r = e.reglages;
  // Arrêt lu « actif » : pause, même si une autre valeur est illisible (rien ne part, c'est vrai).
  if (r !== null && 'valeur' in r.arret && r.arret.valeur) {
    return { cas: 'pause', courte: PHRASES_ETAT.pause.courte, longue: [PHRASES_ETAT.pause.longue], famille: 'etat-echec', sujets: [], arretActif: true, vosReponses: null };
  }
  // Toute valeur nécessaire illisible : la ligne illisible, jamais une position supposée.
  if (r === null || !('valeur' in r.arret) || !('valeur' in r.envoiActif) || !('valeur' in r.modeCron) || !('valeur' in e.envoiManuelActif)
    || r.flux.some((f) => !('valeur' in f.mode) || !('valeur' in f.disjoncteur))) return { ...ILLISIBLE, arretActif: false, vosReponses: null };
  const cron = r.modeCron.valeur;
  const envoiActif = r.envoiActif.valeur;
  const sujets: SujetLu[] = r.flux.map((f) => {
    const etat = etatDuSujet(cron, (f.mode as { valeur: ModePassage }).valeur, envoiActif, (f.disjoncteur as { valeur: 'ouvert' | 'ferme' }).valeur);
    return { flux: f.flux, sujet: FLUX_EQUIPE[f.flux] ?? 'Autre', etat, texte: ETAT_SUJET_EQUIPE[etat] };
  });
  const de = (etat: EtatSujet) => sujets.filter((s) => s.etat === etat).map((s) => s.flux);
  const [repond, prepare, pause] = [de('repond'), de('prepare'), de('pause')];
  const manuel = e.envoiManuelActif.valeur;
  const immediat = e.jeton && e.departImmediat;

  const observe = !manuel ? PHRASES_ETAT.observeEnvoiCoupe : immediat ? PHRASES_ETAT.observeDepartImmediat : PHRASES_ETAT.observeDepartTournee;
  const vosReponses = !manuel ? PHRASES_ETAT_SUJETS.vosReponsesCoupe : immediat ? PHRASES_ETAT_SUJETS.vosReponsesImmediat : PHRASES_ETAT_SUJETS.vosReponsesTournee;
  // J'observe partout, aucun sujet en pause : les trois lignes de la table, mot pour mot.
  if (repond.length === 0 && prepare.length === 0 && pause.length === 0) {
    return { cas: 'marche', courte: observe.courte, longue: [observe.longue], famille: 'etat-ombre', sujets, arretActif: false, vosReponses };
  }
  let courte = repond.length > 0 ? PHRASES_ETAT.repondSeule.courte : prepare.length > 0 ? PHRASES_ETAT_SUJETS.prepareCourte : observe.courte;
  let famille: Famille = repond.length > 0 ? 'etat-envoi' : prepare.length > 0 ? 'etat-brouillon' : 'etat-ombre';
  const longue: string[] = [];
  if (repond.length > 0) longue.push(PHRASES_ETAT_SUJETS.repondSeule(listeSujets(repond)));
  if (prepare.length > 0) longue.push(PHRASES_ETAT_SUJETS.prepare(listeSujets(prepare)));
  if (pause.length > 0) {
    // Ajout de la table : « , un sujet en pause » à la phrase courte, famille attention.
    courte += PHRASES_ETAT_SUJETS.courteEnPause(pause.length);
    famille = 'etat-attention';
    longue.push(PHRASES_ETAT_SUJETS.enPause(listeSujets(pause), pause.length));
  }
  longue.push(vosReponses);
  return { cas: 'marche', courte, longue, famille, sujets, arretActif: false, vosReponses };
}

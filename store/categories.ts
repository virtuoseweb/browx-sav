// Catégorie de chaque e-mail décidé (lot L16) : une étiquette de VUE, sans nouveau classement. Elle se déduit des champs déjà stockés
// (motif, route du jour, route et code, urgence, intentions A et B, état courant du fil) par des tables FERMÉES ; aucune règle du routeur n'est
// recopiée ni changée. La même définition est rendue en SQL (store/tableau.ts, categorieEnBase) pour filtrer et compter ; store/categories.test.ts
// prouve, sur une base jetable, que les deux donnent la même catégorie, et qu'une intention ou un motif nouveau sans catégorie fait échouer.
//
// Ordre de priorité (la première qui s'applique) :
//   1. spam, automatique : motif `exclusion_*` du routeur (CATEGORIE_EXCLUSION) ;
//   2. pris_equipe : fil HUMAIN aujourd'hui (état courant du fil : une réponse de l'équipe après la décision le passe HUMAIN sans nouvelle
//      décision, `deja_decide`), ou motif de reprise humaine (MOTIFS_EQUIPE) ;
//   3. urgente ;
//   4. prospect, sans_demande : famille d'intention (FAMILLE_INTENTION) de A et B, quand elles s'accordent (une seule présente, ou la même) ;
//   5. exception : route du jour `exception` (exceptions du routeur, de l'exécuteur des envois, décisions bloquées aujourd'hui) ;
//   6. sav_<flux> : flux de la décision (store/db.ts, fluxDeDecision), pour chaque flux de FLUX ;
//   7. sav_autre : tout le reste (aucune_action hors exclusion : doublon rattaché, clôture, brouillon caduc…).
// Les e-mails écartés avant le routeur (table `ecartes`) ne sont pas des décisions : la File les montre sous la catégorie de vue `ecartes`.
import { INTENTIONS } from '../core/route/types.ts';
import type { Exclusion, Intention } from '../core/route/types.ts';
import { FLUX, fluxDeDecision } from './db.ts';
import { FAMILLE_INTENTION } from './familles-intention.ts';
import type { FamilleIntention } from './familles-intention.ts';

// Familles d'intention : module pur store/familles-intention.ts (importable côté client, sans le pilote Postgres de store/db.ts).
export { FAMILLE_INTENTION } from './familles-intention.ts';
export type { FamilleIntention } from './familles-intention.ts';

// Chaque exclusion du routeur (motif `exclusion_<x>`, core/route.ts §2 étape 1) a exactement une catégorie.
export const CATEGORIE_EXCLUSION: Record<Exclusion, 'spam' | 'automatique'> = {
  spam: 'spam',
  reponse_automatique: 'automatique',
  rebond_autre: 'automatique',
  no_reply: 'automatique',
  futurlog: 'automatique',
  notification: 'automatique',
  liste_diffusion: 'automatique',
};
export const EXCLUSIONS = Object.keys(CATEGORIE_EXCLUSION) as Exclusion[];

// Motifs du routeur qui disent que l'équipe a repris le fil (R11 a et b).
export const MOTIFS_EQUIPE: readonly string[] = ['fil_humain', 'adresse_brow_x_reprise_humaine'];

export const CATEGORIES = [
  'spam', 'automatique', 'pris_equipe', 'urgente', 'prospect', 'sans_demande', 'exception',
  ...FLUX.map((f) => `sav_${f}`), 'sav_autre',
] as const;
export type Categorie = string; // une valeur de CATEGORIES (les flux sont lus de store/db.ts)
export const CATEGORIE_ECARTES = 'ecartes';
// Catégories de la vue : celles des décisions, puis les écartés (une autre table).
export const CATEGORIES_VUE: readonly string[] = [...CATEGORIES, CATEGORIE_ECARTES];

export interface LigneCategorisable {
  motif: string;
  route: string;
  routeAujourdhui: string;
  codeMessage: string | null;
  urgente: boolean;
  intentionA: string | null;
  intentionB: string | null;
  etatFil: string | null; // état courant du fil (table `fils`)
}

// Pièce jointe non demandée (R2.2) : A et B lisent le texte pour la MESURE seulement (docs/routage.md) ; la catégorie et le sujet d'un dossier
// ne changent pas, ces lectures n'y entrent pas. Même règle en SQL : store/tableau.ts (categorieEnBase), lib/demandes-base.ts (lectureSql).
export const MOTIF_PIECE_NON_DEMANDEE = 'piece_jointe_inattendue';

export const familleDe = (intention: string | null): FamilleIntention | null =>
  intention !== null && Object.hasOwn(FAMILLE_INTENTION, intention) ? FAMILLE_INTENTION[intention as Intention] : null;

// Famille retenue : celle de A et B quand elles s'accordent (une seule présente, ou la même) ; deux familles différentes : aucune.
export function familleRetenue(a: string | null, b: string | null): FamilleIntention | null {
  const fa = familleDe(a);
  const fb = familleDe(b);
  if (fa === null) return fb;
  return fb === null || fa === fb ? fa : null;
}

export function categorieDe(l: LigneCategorisable): Categorie {
  if (l.motif.startsWith('exclusion_')) {
    const e = l.motif.slice('exclusion_'.length);
    if (Object.hasOwn(CATEGORIE_EXCLUSION, e)) return CATEGORIE_EXCLUSION[e as Exclusion];
  }
  if (l.etatFil === 'HUMAIN' || MOTIFS_EQUIPE.includes(l.motif)) return 'pris_equipe';
  if (l.urgente) return 'urgente';
  const famille = l.motif === MOTIF_PIECE_NON_DEMANDEE ? null : familleRetenue(l.intentionA, l.intentionB);
  if (famille === 'prospect' || famille === 'sans_demande') return famille;
  if (l.routeAujourdhui === 'exception') return 'exception';
  const flux = fluxDeDecision({ route: l.route, codeMessage: l.codeMessage });
  return flux !== null && FLUX.includes(flux) ? `sav_${flux}` : 'sav_autre';
}

// Toutes les intentions sont couvertes (sert au test et à la garde de démarrage).
export const intentionsSansFamille = (): string[] => INTENTIONS.filter((i) => !Object.hasOwn(FAMILLE_INTENTION, i));

// --- Catégorie (sujet) affichée d'un dossier : ce que SAIT le dossier, jamais ce que dit seulement sa dernière décision ---
// Une décision `fil_humain` (R11 a : l'équipe a répondu dans Gmail) n'a ni intention ni n° : elle ne doit pas effacer ce qu'une décision antérieure
// du même dossier savait. Ordre (vue seulement, le routeur ne lit rien de ceci) :
//   (a) la dernière intention PRÉCISE (A, à défaut B) d'une décision du dossier : hors autre_sav, sans_demande, hors_perimetre ;
//   (b) la catégorie du formulaire (decisions.categorie_formulaire, libellé canonique de core/route.ts categorieCanonique), dernière valeur non nulle,
//       AVANT toute lecture hors périmètre : un formulaire « Envío / Seguimiento » mal lu en prospect reste un suivi de colis ;
//   (a') la dernière lecture de famille prospect (hors_perimetre : « Question avant achat ») ;
//   (c) la dernière lecture, vague (autre_sav, sans_demande) ; le reste (ligne de sous_categories, motif) se lit dans store/sous-categories-lues.ts.
// La même règle est rendue en SQL par lib/demandes-base.ts (sujetEnBase) ; lib/demandes-base.spec.ts les compare sur une base jetable.
export const INTENTIONS_PRECISES: readonly Intention[] = INTENTIONS.filter((i) => FAMILLE_INTENTION[i] === 'sav' && i !== 'autre_sav');
export const estIntentionPrecise = (i: string | null): i is Intention => i !== null && (INTENTIONS_PRECISES as readonly string[]).includes(i);

// Catégorie du formulaire de contact (jeu fermé du routeur) ramenée à l'intention de vue la plus proche, sans IA. « Autre demande » n'apprend rien :
// absente de la table. Retour / Remboursement : la rétractation (flux 2, avec retour des produits) ; partenariat et question produit : la famille
// prospect, que l'écran dit « Question avant achat ».
export const INTENTION_DU_FORMULAIRE: Readonly<Record<string, Intention>> = {
  'Livraison / Suivi de colis': 'suivi_colis',
  'Produit manquant ou erreur de commande': 'erreur_preparation',
  'Retour / Remboursement': 'retractation',
  'Produit défectueux': 'produit_defectueux',
  'Partenariat / Collaboration': 'hors_perimetre',
  'Question sur un produit': 'hors_perimetre',
};
export const intentionDuFormulaire = (libelle: string | null): Intention | null =>
  libelle !== null && Object.hasOwn(INTENTION_DU_FORMULAIRE, libelle) ? INTENTION_DU_FORMULAIRE[libelle]! : null;

export interface DecisionLue {
  id: number; le: Date; a: string | null; b: string | null; retenu: string | null; extraits: readonly string[]; langue: string | null; formulaire: string | null;
  motif?: string | null; // motif de la décision : piece_jointe_inattendue ne porte aucune lecture (MOTIF_PIECE_NON_DEMANDEE)
}
export interface LectureRetenue {
  intention: string | null; // (a) à (c) ci-dessus ; null : aucune décision n'a lu la demande
  numeros: string[]; // numero_retenu puis numeros_extraits de la dernière décision classée qui en porte
  langue: string | null; // langue de la dernière décision classée qui en porte une
  formulaire: string | null;
  source: number | null; // décision d'où lire les n° et la cliente : la dernière décision classée qui porte un n°, sinon la dernière classée ; null si aucune
}
const lectureDe = (d: DecisionLue): string | null => (d.motif === MOTIF_PIECE_NON_DEMANDEE ? null : d.a ?? d.b);
const plusRecente = (x: DecisionLue, y: DecisionLue): number => y.le.getTime() - x.le.getTime() || y.id - x.id;

export function lectureRetenue(decisions: readonly DecisionLue[]): LectureRetenue {
  const recentes = [...decisions].sort(plusRecente);
  const classees = recentes.filter((d) => lectureDe(d) !== null);
  const formulaire = recentes.find((d) => d.formulaire !== null)?.formulaire ?? null;
  const precise = classees.find((d) => estIntentionPrecise(lectureDe(d)));
  const lue = classees[0];
  const prospect = lue !== undefined && familleDe(lectureDe(lue)) === 'prospect' ? lectureDe(lue) : null;
  const intention = (precise === undefined ? null : lectureDe(precise)) ?? intentionDuFormulaire(formulaire) ?? prospect ?? (lue === undefined ? null : lectureDe(lue));
  const avecNumeros = classees.find((d) => d.retenu !== null || d.extraits.length > 0);
  return {
    intention,
    numeros: avecNumeros === undefined ? [] : [...new Set([...(avecNumeros.retenu === null ? [] : [avecNumeros.retenu]), ...avecNumeros.extraits])],
    langue: classees.find((d) => d.langue !== null)?.langue ?? null,
    formulaire,
    source: avecNumeros?.id ?? lue?.id ?? null,
  };
}

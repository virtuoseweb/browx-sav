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

export type FamilleIntention = 'sav' | 'prospect' | 'sans_demande';

// Chaque intention du routage a exactement une famille (Record : une intention ajoutée à INTENTIONS sans famille ne compile pas, et le test le
// revérifie à l'exécution).
export const FAMILLE_INTENTION: Record<Intention, FamilleIntention> = {
  suivi_colis: 'sav',
  livre_non_recu: 'sav',
  retractation: 'sav',
  erreur_preparation: 'sav',
  produit_defectueux: 'sav',
  annulation: 'sav',
  modification: 'sav',
  facture: 'sav',
  point_relais: 'sav',
  autre_sav: 'sav',
  hors_perimetre: 'prospect', // prospect ou démarchage (partenariat, vente de service)
  sans_demande: 'sans_demande',
  suivi_retour: 'sav',
};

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
  const famille = familleRetenue(l.intentionA, l.intentionB);
  if (famille === 'prospect' || famille === 'sans_demande') return famille;
  if (l.routeAujourdhui === 'exception') return 'exception';
  const flux = fluxDeDecision({ route: l.route, codeMessage: l.codeMessage });
  return flux !== null && FLUX.includes(flux) ? `sav_${flux}` : 'sav_autre';
}

// Toutes les intentions sont couvertes (sert au test et à la garde de démarrage).
export const intentionsSansFamille = (): string[] => INTENTIONS.filter((i) => !Object.hasOwn(FAMILLE_INTENTION, i));

// « Ce qui manque » (Suivi du service, lot S2 ; conception de l'écran de suivi §6) : à partir des MÊMES demandes que la synthèse (fenêtre et filtres hors
// État, lib/suivi-base.ts), ce qu'une personne doit faire à la main maintenant, et ce qu'il faut fournir pour que le service y arrive seul. Module pur, sans
// base ni horloge : il relit l'état de chaque étape (lib/suivi.ts) et la cause qui l'a arrêtée (causeArret), jamais un code montré à l'équipe.
//
// Choix du lot : la source est la fenêtre du Suivi, pas les conclusions de la page Mise en service (lib/conclusions-ombre.ts) : celles-ci portent sur toute
// la mesure du juge, sans fenêtre, et leurs clés sont des codes ; l'en-tête « sur les 30 derniers jours » contredirait leurs nombres.
// Classement par demandes distinctes (ce que le geste rend à l'équipe), puis par genre ; une demande peut figurer dans deux lignes (deux étapes, deux
// manques) : les nombres ne s'additionnent pas, et la page le dit.
import type { EtatEtape, LectureSuivi } from './suivi.ts';
import { causeArret } from './suivi.ts';

// Ordre d'affichage à égalité : ce que l'équipe peut fournir elle-même d'abord, ce qui revient à Simon ensuite.
export const GENRES_MANQUE = ['valeur', 'reponse_a_valider', 'reponse_a_ecrire', 'reponse_fermee', 'lecture', 'panne'] as const;
export type GenreManque = (typeof GENRES_MANQUE)[number];

export interface Manque {
  genre: GenreManque;
  code: string | null; // réponse type concernée (valeur, à valider, pas ouverte) : sert au lien et au nom, jamais affiché
  sujet: string | null; // réponse à écrire : le sujet de la demande (clé de regroupement), jamais un motif
  demandes: number; // demandes distinctes
  exemple: number; // la demande la plus récente du groupe : « Voir un exemple »
}
export interface DemandeAMain { id: number; etape: number; sujet: string | null; le: Date | null }
export interface Manques {
  aLaMain: { total: number; premieres: DemandeAMain[] };
  aFournir: Manque[];
}

export interface LigneManque { id: number; sujet: string | null; lecture: LectureSuivi }

const A_MAIN: readonly EtatEtape[] = ['attend'];
const PREMIERES = 3;

// Genre du manque d'une étape laissée ou arrêtée ; null quand il n'y a rien à fournir (la cliente doit préciser, l'argent revient à l'équipe, la
// conversation est reprise, réponse d'attente) : ces cas restent « à faire à la main », jamais une chose à fournir.
function genreDe(etat: EtatEtape, cause: string | null): GenreManque | null {
  if (etat === 'panne') return 'panne';
  if (etat !== 'bloque' && etat !== 'attend') return null;
  switch (cause) {
    case 'valeurARenseigner': return 'valeur';
    case 'moteurNonValide': return 'reponse_a_valider';
    case 'sans_modele': return 'reponse_a_ecrire';
    case 'fermee': return 'reponse_fermee';
    case 'lecture_en_echec': case 'lecture_incertaine': return 'lecture';
    default: return null;
  }
}

export function manquesDe(lignes: readonly LigneManque[]): Manques {
  const groupes = new Map<string, { m: Omit<Manque, 'demandes' | 'exemple'>; ids: Set<number>; exemple: { id: number; t: number } }>();
  const aMain: DemandeAMain[] = [];
  for (const l of lignes) {
    const t = (l.lecture.dernierLe?.getTime() ?? 0);
    let aMainVue = false;
    l.lecture.etapes.forEach((e, i) => {
      if (!aMainVue && A_MAIN.includes(e.etat)) {
        aMainVue = true;
        aMain.push({ id: l.id, etape: i + 1, sujet: l.sujet, le: l.lecture.dernierLe });
      }
      // Une étape « mise de côté par sécurité » ne demande jamais rien à fournir : rien ne doit la faire traiter seule.
      if (e.etat === 'mis_de_cote') return;
      const genre = genreDe(e.etat, e.etat === 'panne' ? null : causeArret(e.decision));
      if (genre === null) return;
      const code = genre === 'valeur' || genre === 'reponse_a_valider' || genre === 'reponse_fermee' ? e.decision.code : null;
      const sujet = genre === 'reponse_a_ecrire' ? l.sujet : null;
      const cle = `${genre}|${code ?? ''}|${sujet ?? ''}`;
      const g = groupes.get(cle) ?? { m: { genre, code, sujet }, ids: new Set<number>(), exemple: { id: l.id, t } };
      g.ids.add(l.id);
      if (t > g.exemple.t || (t === g.exemple.t && l.id > g.exemple.id)) g.exemple = { id: l.id, t };
      groupes.set(cle, g);
    });
  }
  const aFournir = [...groupes.values()].map((g): Manque => ({ ...g.m, demandes: g.ids.size, exemple: g.exemple.id }))
    .sort((a, b) => b.demandes - a.demandes || GENRES_MANQUE.indexOf(a.genre) - GENRES_MANQUE.indexOf(b.genre) || (a.code ?? a.sujet ?? '').localeCompare(b.code ?? b.sujet ?? ''));
  aMain.sort((a, b) => (b.le?.getTime() ?? 0) - (a.le?.getTime() ?? 0) || b.id - a.id);
  return { aLaMain: { total: aMain.length, premieres: aMain.slice(0, PREMIERES) }, aFournir };
}

export const rienNeManque = (m: Manques): boolean => m.aLaMain.total === 0 && m.aFournir.length === 0;

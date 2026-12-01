// Journal du jour (tranche 4, page app/(app)/journal/page.tsx) : fonctions pures, sans base ni réseau, testées par lib/journal.spec.ts.
// Jour demandé en GET (`?jour=AAAA-MM-JJ`), validé strictement : une date réelle, jamais dans le futur ; sinon le jour de Paris d'aujourd'hui, et la
// page le dit. Fenêtre d'un jour de Paris [minuit, minuit suivant) ; le jour même, la lecture s'arrête à l'instant présent.
// Les lignes sont celles du rapport quotidien (store/journal-jour.ts, composerJournal), avec le même filtre anti-données, mais la fenêtre diffère :
// l'e-mail couvre de 20 h 15 à 20 h 15, la page une journée de minuit à minuit. Un jour passé ne montre rien de l'état présent (attente, fiches à
// valider, sujets en pause, mode d'observation). Seuls les liens vers les demandes s'y ajoutent.
import { instantParis, partiesParis } from '../../core/route/calendrier.ts';
import { composerJournal, verifierSansDonneeClient } from '../../store/journal-jour.ts';
import type { JournalCompose, JournalLu } from '../../store/journal-jour.ts';
import { sujetDansTitre } from './demandes.ts';
import { DEMANDE, FLUX_EQUIPE, JOURNAL, MODELE_EQUIPE, RECLAMATION_EQUIPE } from './vocabulaire-equipe.ts';

export interface Jour { annee: number; mois: number; jour: number }

const deux = (n: number): string => String(n).padStart(2, '0');
export const cleDuJour = (j: Jour): string => `${j.annee}-${deux(j.mois)}-${deux(j.jour)}`;
export const jourDeParis = (instant: Date): Jour => {
  const p = partiesParis(instant);
  return { annee: p.annee, mois: p.mois, jour: p.jour };
};
const rang = (j: Jour): number => Date.UTC(j.annee, j.mois - 1, j.jour);

// Jour demandé : `AAAA-MM-JJ` d'une date qui existe, au plus aujourd'hui (Paris). Absent : aujourd'hui sans avis ; refusé : aujourd'hui avec l'avis.
export function lireJour(brut: string | string[] | undefined, maintenant: Date): { jour: Jour; avis: string | null } {
  const aujourdhui = jourDeParis(maintenant);
  if (brut === undefined || brut === '') return { jour: aujourdhui, avis: null };
  const m = typeof brut === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(brut) : null;
  if (m === null) return { jour: aujourdhui, avis: JOURNAL.jourInconnu };
  const j = { annee: Number(m[1]), mois: Number(m[2]), jour: Number(m[3]) };
  const d = new Date(rang(j));
  if (d.getUTCFullYear() !== j.annee || d.getUTCMonth() !== j.mois - 1 || d.getUTCDate() !== j.jour || j.annee < 2020) return { jour: aujourdhui, avis: JOURNAL.jourInconnu };
  if (rang(j) > rang(aujourdhui)) return { jour: aujourdhui, avis: JOURNAL.jourFutur };
  return { jour: j, avis: null };
}

export function jourVoisin(j: Jour, decalage: number): Jour {
  const d = new Date(Date.UTC(j.annee, j.mois - 1, j.jour + decalage));
  return { annee: d.getUTCFullYear(), mois: d.getUTCMonth() + 1, jour: d.getUTCDate() };
}

export const estAujourdhui = (j: Jour, maintenant: Date): boolean => rang(j) === rang(jourDeParis(maintenant));

// [minuit, minuit suivant) heure de Paris, borné à l'instant présent pour le jour même.
export function fenetreDuJour(j: Jour, maintenant: Date): { debut: Date; fin: Date } {
  const s = jourVoisin(j, 1);
  const fin = instantParis(s.annee, s.mois, s.jour, 0, 0);
  return { debut: instantParis(j.annee, j.mois, j.jour, 0, 0), fin: fin > maintenant ? maintenant : fin };
}

const formatJour = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
// « mardi 17 novembre 2026 » (le jour est déjà celui de Paris : formaté en UTC à midi, sans décalage).
export const titreDuJour = (j: Jour): string => formatJour.format(new Date(Date.UTC(j.annee, j.mois - 1, j.jour, 12))).replace(/ 1 /, ' 1er ');

export const hrefDuJour = (j: Jour): string => `/journal?jour=${cleDuJour(j)}`;

// Nom d'une réponse type, d'une réclamation Futurlog ou d'un sujet : le même que l'e-mail (jobs/recapitulatif.ts, nommer).
export const nommerJournal = (code: string): string => MODELE_EQUIPE[code] ?? RECLAMATION_EQUIPE[code] ?? FLUX_EQUIPE[code] ?? 'autre';

export function composerPage(j: JournalLu, jour: Jour, maintenant: Date): JournalCompose {
  return composerJournal(j, {
    nommer: nommerJournal, filtrer: verifierSansDonneeClient, present: estAujourdhui(jour, maintenant), fenetre: JOURNAL.journeeDu(titreDuJour(jour)),
  });
}

// Texte du lien vers une demande : celui du titre de sa page (app/(app)/dossiers/[id]/vue-equipe.tsx) ; « Camille E., suivi de colis », sans nom
// « Demande, suivi de colis », sujet inconnu « Demande ». Jamais le numéro de la demande (docs/ux-equipe.md §1, principe 1).
export function nomDuLien(nom: string | null, sujet: string | null): string {
  if (sujet === null || sujet === DEMANDE.sujetInconnu) return nom === null ? DEMANDE.sujetInconnu : nom;
  return nom === null ? DEMANDE.titreSansNom(sujetDansTitre(sujet)) : `${nom}, ${sujetDansTitre(sujet)}`;
}

// Liens montrés sous une ligne : au plus N demandes, puis « et N autres ».
export const LIENS_PAR_LIGNE = 12;
export function liensMontres(dossiers: readonly number[]): { montres: number[]; reste: number } {
  return { montres: dossiers.slice(0, LIENS_PAR_LIGNE), reste: Math.max(0, dossiers.length - LIENS_PAR_LIGNE) };
}

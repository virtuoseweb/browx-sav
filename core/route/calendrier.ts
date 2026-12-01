// Calendrier de Brow.X : heure de Paris, jours fériés français calculés, passages de 11 h (lundi à vendredi) et de 19 h 30 (lundi à vendredi
// et dimanche ; décision de Brow.X du 2026-11-30, remplace le passage de 16 h), fenêtre d'envoi 10 h 30 à 20 h 30 (le dimanche : 19 h à 20 h 30
// seulement), âge minimal d'un message 30 minutes (spec §1.3 n° 5, §4 bis.1, C2).
// Aucune horloge implicite : tous les instants sont passés en argument.

const FUSEAU = 'Europe/Paris';

export type NomPassage = '11h' | '19h30';
// `dimanche` : le créneau existe aussi le dimanche (seulement 19 h 30) ; le samedi, aucun créneau.
export const PASSAGES: readonly { heure: number; minute: number; nom: NomPassage; dimanche: boolean }[] = [
  { heure: 11, minute: 0, nom: '11h', dimanche: false },
  { heure: 19, minute: 30, nom: '19h30', dimanche: true },
];
// Le créneau de 19 h 30 couvre de 19 h 00 inclus à 20 h 30 exclu (heure de Paris) : deux crons UTC par créneau (été, hiver), un seul tombe dedans.
export const CRENEAU_SOIR_DEBUT_MIN = 19 * 60;
export const CRENEAU_SOIR_FIN_MIN = 20 * 60 + 30;
export const FENETRE_DEBUT_MIN = 10 * 60 + 30;
export const FENETRE_FIN_MIN = 20 * 60 + 30;
export const AGE_MIN_MESSAGE_MIN = 30;
export const ENLEVEMENT_AU_PLUS_TARD_MIN = 16 * 60 + 30; // T1 en mode (a), spec §4 bis.2

const formateur = new Intl.DateTimeFormat('en-GB', {
  timeZone: FUSEAU,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export interface PartiesParis {
  annee: number;
  mois: number;
  jour: number;
  heure: number;
  minute: number;
  jourSemaine: number; // 0 = dimanche
}

export function partiesParis(instant: Date): PartiesParis {
  const p: Record<string, number> = {};
  for (const part of formateur.formatToParts(instant)) {
    if (part.type !== 'literal') p[part.type] = Number(part.value);
  }
  const jourSemaine = new Date(Date.UTC(p.year!, p.month! - 1, p.day!)).getUTCDay();
  return { annee: p.year!, mois: p.month!, jour: p.day!, heure: p.hour!, minute: p.minute!, jourSemaine };
}

function decalageParisMinutes(instant: Date): number {
  const p = partiesParis(instant);
  const commeUtc = Date.UTC(p.annee, p.mois - 1, p.jour, p.heure, p.minute);
  return Math.round((commeUtc - Math.floor(instant.getTime() / 60000) * 60000) / 60000);
}

export function instantParis(annee: number, mois: number, jour: number, heure: number, minute: number): Date {
  const devine = Date.UTC(annee, mois - 1, jour, heure, minute);
  let utc = devine - decalageParisMinutes(new Date(devine)) * 60000;
  utc = devine - decalageParisMinutes(new Date(utc)) * 60000;
  return new Date(utc);
}

function cle(annee: number, mois: number, jour: number): string {
  return `${annee}-${String(mois).padStart(2, '0')}-${String(jour).padStart(2, '0')}`;
}

function ajouterJours(annee: number, mois: number, jour: number, n: number): [number, number, number] {
  const d = new Date(Date.UTC(annee, mois - 1, jour + n));
  return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()];
}

// Dimanche de Pâques (algorithme de Meeus, Jones et Butcher).
export function paques(annee: number): [number, number, number] {
  const a = annee % 19;
  const b = Math.floor(annee / 100);
  const c = annee % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mois = Math.floor((h + l - 7 * m + 114) / 31);
  const jour = ((h + l - 7 * m + 114) % 31) + 1;
  return [annee, mois, jour];
}

export function joursFeries(annee: number): Set<string> {
  const [pa, pm, pj] = paques(annee);
  const lundiPaques = ajouterJours(pa, pm, pj, 1);
  const ascension = ajouterJours(pa, pm, pj, 39);
  const lundiPentecote = ajouterJours(pa, pm, pj, 50);
  return new Set([
    cle(annee, 1, 1),
    cle(...lundiPaques),
    cle(annee, 5, 1),
    cle(annee, 5, 8),
    cle(...ascension),
    cle(...lundiPentecote),
    cle(annee, 7, 14),
    cle(annee, 8, 15),
    cle(annee, 11, 1),
    cle(annee, 11, 11),
    cle(annee, 12, 25),
  ]);
}

export function estJourOuvre(annee: number, mois: number, jour: number): boolean {
  const js = new Date(Date.UTC(annee, mois - 1, jour)).getUTCDay();
  if (js === 0 || js === 6) return false;
  return !joursFeries(annee).has(cle(annee, mois, jour));
}

// Jours ouvrés d tels que jour(depuis) < d <= jour(jusqua), jours de Paris, fériés compris (lot V2, T64 : au plus 2 jours ouvrés entre la livraison et le
// message). null : une date illisible, ou `jusqua` avant le jour de `depuis` (livraison postérieure au message : rien ne se prouve).
export function joursOuvresEntreInstants(depuis: Date, jusqua: Date): number | null {
  if (Number.isNaN(depuis.getTime()) || Number.isNaN(jusqua.getTime())) return null;
  const a = partiesParis(depuis);
  const b = partiesParis(jusqua);
  const debut = Date.UTC(a.annee, a.mois - 1, a.jour);
  const fin = Date.UTC(b.annee, b.mois - 1, b.jour);
  if (fin < debut) return null;
  let n = 0;
  for (let t = debut + 86_400_000; t <= fin; t += 86_400_000) {
    const d = new Date(t);
    if (estJourOuvre(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())) n++;
  }
  return n;
}

// Créneaux de passage qui existent ce jour-là : lundi à vendredi les deux, dimanche 19 h 30 seul, samedi aucun.
export function passagesDuJour(annee: number, mois: number, jour: number): typeof PASSAGES {
  const js = new Date(Date.UTC(annee, mois - 1, jour)).getUTCDay();
  if (js === 6) return [];
  return js === 0 ? PASSAGES.filter((p) => p.dimanche) : PASSAGES;
}

// Créneau de passage de l'instant (heure de Paris), null hors créneau : 11 h (lundi à vendredi, l'heure de 11 h), 19 h 30 (de 19 h 00 inclus à
// 20 h 30 exclu, lundi à vendredi et dimanche). Les jours fériés ne bloquent pas (R15 b).
export function creneauDeLInstant(instant: Date): NomPassage | null {
  const p = partiesParis(instant);
  if (p.jourSemaine === 6) return null;
  const min = p.heure * 60 + p.minute;
  if (min >= CRENEAU_SOIR_DEBUT_MIN && min < CRENEAU_SOIR_FIN_MIN) return '19h30';
  return p.jourSemaine !== 0 && p.heure === 11 ? '11h' : null;
}

export function minutesDansLaJournee(instant: Date): number {
  const p = partiesParis(instant);
  return p.heure * 60 + p.minute;
}

// Jour d'envoi (D14, Brow.X 2026-11-10, étendu au dimanche le 2026-11-30) : lundi à vendredi, fériés compris, plus le dimanche (créneau du soir seulement,
// voir envoiPermis) ; jamais le samedi. T1 exige un jour ouvré (Futurlog n'enlève pas un jour férié, ni le dimanche). Le décompte immobileJO /
// ageColisageMinJO reste en jours ouvrés.
function jourDEnvoi(annee: number, mois: number, jour: number, jourOuvreExige: boolean): boolean {
  if (jourOuvreExige) return estJourOuvre(annee, mois, jour);
  return new Date(Date.UTC(annee, mois - 1, jour)).getUTCDay() !== 6;
}

// Un envoi au client est permis : lundi à vendredi (jour ouvré pour T1), fenêtre 10 h 30 à 20 h 30 ; le dimanche, de 19 h 00 à 20 h 30 seulement ;
// message âgé de 30 minutes au moins.
export function envoiPermis(instant: Date, recuLe: Date, jourOuvreExige = false): boolean {
  const p = partiesParis(instant);
  if (!jourDEnvoi(p.annee, p.mois, p.jour, jourOuvreExige)) return false;
  const min = p.heure * 60 + p.minute;
  const debut = p.jourSemaine === 0 ? CRENEAU_SOIR_DEBUT_MIN : FENETRE_DEBUT_MIN;
  if (min < debut || min > FENETRE_FIN_MIN) return false;
  return instant.getTime() - recuLe.getTime() >= AGE_MIN_MESSAGE_MIN * 60000;
}

// Envoi MANUEL (Simon, 2026-11-13) : un message écrit par un membre de l'équipe part dès que possible, au premier passage qui le prend :
// ni la fenêtre 10 h 30 à 20 h 30, ni l'âge minimal de 30 minutes, ni le jour d'envoi (un humain a décidé, le week-end et les jours fériés
// compris). Seul l'envoi AUTOMATIQUE garde envoiPermis. Fonction unique, lue par le passage (jobs/actions.ts, executerUnManuel) et par
// l'annonce du départ à l'écran (application/lib/envoi-manuel.ts, departPrevu).
export function prochainEnvoiManuel(maintenant: Date): Date {
  return maintenant;
}

// Premier passage (11 h, ou 19 h 30 ; le dimanche 19 h 30 seul) strictement après `apres` où l'envoi est permis (jamais d'attente à compteur :
// un report de cadence n'est pas un doute, §1.3 n° 14). Jusqu'à 30 jours de recherche.
export function prochainPassage(apres: Date, recuLe: Date, jourOuvreExige = false): Date {
  const base = partiesParis(apres);
  for (let delta = 0; delta <= 30; delta++) {
    const [a, m, j] = ajouterJours(base.annee, base.mois, base.jour, delta);
    if (!jourDEnvoi(a, m, j, jourOuvreExige)) continue;
    for (const passage of passagesDuJour(a, m, j)) {
      const candidat = instantParis(a, m, j, passage.heure, passage.minute);
      if (candidat.getTime() > apres.getTime() && envoiPermis(candidat, recuLe, jourOuvreExige)) return candidat;
    }
  }
  throw new Error("aucun créneau d'envoi trouvé en 30 jours");
}

// Premier instant d'envoi permis : maintenant si c'est permis, sinon le prochain passage valide.
export function prochainEnvoi(maintenant: Date, recuLe: Date, jourOuvreExige = false): Date {
  return envoiPermis(maintenant, recuLe, jourOuvreExige) ? maintenant : prochainPassage(maintenant, recuLe, jourOuvreExige);
}

// Instant de réception du message le plus récent de l'unité (point de départ de l'âge minimal de 30 minutes) ; sans message : la veille.
export function recuLeDe(messages: readonly { recuLe: string }[], maintenant: Date): Date {
  return messages.length > 0 ? new Date(Math.max(...messages.map((m) => new Date(m.recuLe).getTime()))) : new Date(maintenant.getTime() - 24 * 3600000);
}

// Date d'envoi d'un message hors T1 (lot V4, source unique du routeur, core/route.ts avecEnvoi, et du moteur, core/moteur.ts) : le premier instant permis,
// puis, au-delà du plafond du passage (C14 : rang strictement supérieur au plafond), le passage suivant. Un rang ou un plafond inconnu (null) ne reporte rien.
export function dateEnvoi(maintenant: Date, recuLe: Date, rang: number | null, plafond: number | null): Date {
  const envoi = prochainEnvoi(maintenant, recuLe);
  return rang !== null && plafond !== null && rang > plafond ? prochainPassage(envoi, recuLe) : envoi;
}

export function memeJourParis(a: Date, b: Date): boolean {
  const pa = partiesParis(a);
  const pb = partiesParis(b);
  return pa.annee === pb.annee && pa.mois === pb.mois && pa.jour === pb.jour;
}

// Premier passage (11 h ou 19 h 30, Paris) qui suit ou égale l'instant donné : seuls les créneaux qui existent (rien le samedi, 19 h 30 seul le dimanche).
export function premierPassageApres(instant: Date): Date {
  const base = partiesParis(instant);
  for (let delta = 0; delta <= 10; delta++) {
    const [a, m, j] = ajouterJours(base.annee, base.mois, base.jour, delta);
    for (const passage of passagesDuJour(a, m, j)) {
      const candidat = instantParis(a, m, j, passage.heure, passage.minute);
      if (candidat.getTime() >= instant.getTime()) return candidat;
    }
  }
  throw new Error('aucun passage trouvé');
}

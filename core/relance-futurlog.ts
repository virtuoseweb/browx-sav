// Relance des réclamations Futurlog (décision de Brow.X, réunion du 2026-11-30, qui remplace H10 c « aucune relance ni aucun délai vers Futurlog ») :
// « Il suit la procédure et renvoie des tickets à Futurlog : relance tous les 4 jours, autant de fois que nécessaire. » Règle pure, sans base ni
// connecteur : jobs/actions.ts (relancerFuturlog) l'applique à chaque ticket relu sous verrou (store/relances-futurlog.ts), l'application l'affiche.
//
// Un ticket F1, F2 ou F3 ouvert par le service (statut `cree`, n° Futurlog connu) est relancé (ReplySupportRequest, modèle F8, F4 ou F5) quand :
//  - `relance_futurlog_active` l'ouvre (absent ou `oui` : décision du client ; `non` ou une valeur illisible coupe) ;
//  - le dossier n'est pas clos, la réclamation n'est pas réglée (« resolue » de Futurlog, levée par l'équipe), le fil n'est pas repris (HUMAIN) et la
//    conversation n'est pas gelée ;
//  - aucune relance RÉELLE de ce ticket n'est d'issue inconnue (`prevu`, `ambigu`) ni refusée (`echec`) : jamais rejouée, l'équipe vérifie ;
//  - le dernier envoi du service sur ce ticket (création, puis dernière relance de la même piste) date d'au moins `delai_relance_futurlog_jours` jours
//    calendaires, comptés en dates de Paris (lundi → vendredi pour 4 jours) : l'heure du créneau (11 h ou 19 h 30) ne décale jamais la relance d'un passage ;
//  - on n'est pas samedi à Paris (aucun passage planifié ; un passage lancé à la main ne relance pas non plus) ; le dimanche relance (11 h comme 19 h 30) ;
//  - la source « Futurlog a répondu » est lisible à ce passage (e-mails lus en entier et ligne du portail relevée à ce passage, détail à jour) : sinon,
//    le service ne sait pas, il ne relance pas et le compte ;
//  - Futurlog n'a pas répondu depuis ce dernier envoi (e-mail de Futurlog sur ce n°, hors accusé `recue`, ou dernier message du portail de Futurlog) ;
//  - moins de `relance_futurlog_max` relances depuis la dernière réponse de Futurlog (compteur remis à chaque réponse) ; au-delà : exception pour l'équipe.
// Deux pistes, jamais mêlées : `reelle` (appel à Futurlog, tout ouvert) et `simulee` (ombre : ligne écrite, aucun appel). Une relance simulée ne prend jamais
// le rang d'une réelle ni ne date le « dernier envoi » d'une réelle ; une relance réelle compte pour les deux pistes (Futurlog l'a reçue).
import { instantParis, partiesParis, premierPassageApres } from './route/calendrier.ts';

export const CLE_RELANCE_FUTURLOG_ACTIVE = 'relance_futurlog_active';
export const CLE_DELAI_RELANCE_FUTURLOG = 'delai_relance_futurlog_jours';
export const CLE_RELANCE_FUTURLOG_MAX = 'relance_futurlog_max';
export const CLES_RELANCE_FUTURLOG = [CLE_RELANCE_FUTURLOG_ACTIVE, CLE_DELAI_RELANCE_FUTURLOG, CLE_RELANCE_FUTURLOG_MAX] as const;
export const DELAI_RELANCE_FUTURLOG_DEFAUT = 5; // Simon, 2026-12-25 : « si on a pas de réponse sous 5 jours (configurable) » ; avant : 4 (Brow.X, 2026-11-30)
export const RELANCE_FUTURLOG_MAX_DEFAUT = 10; // plafond de sûreté : au-delà, l'équipe reprend
export const DELAI_RELANCE_FUTURLOG_BORNES = { min: 1, max: 30 } as const;
export const RELANCE_FUTURLOG_MAX_BORNES = { min: 1, max: 30 } as const;

// Tickets relancés et modèle de leur relance : F1 (colis immobile) → F8, F2 (erreur de préparation) → F4, F3 (livré non reçu) → F5.
export const CODES_RELANCES = { F1: 'F8', F2: 'F4', F3: 'F5' } as const;
export type CodeTicketRelance = keyof typeof CODES_RELANCES;
export type CodeRelance = (typeof CODES_RELANCES)[CodeTicketRelance];
export const CODES_TICKET_RELANCE: readonly CodeTicketRelance[] = ['F1', 'F2', 'F3'];
export const CODES_MODELE_RELANCE: readonly CodeRelance[] = ['F8', 'F4', 'F5'];
// Flux du ticket (mode, disjoncteur, marche) : F1 est ouvert avec T2 (flux 1) ; F2 et F3 comme leur validation (store/validations.ts FLUX_DU_TICKET).
export const FLUX_DU_TICKET_RELANCE: Readonly<Record<CodeTicketRelance, string>> = { F1: 'flux_1', F2: 'flux_3', F3: 'flux_4' };

// Statuts d'une ligne relances_futurlog (migration 0076). `simulee` : piste d'ombre, aucun appel. Les autres : piste réelle, écriture avant l'appel.
export const STATUTS_RELANCE = ['simulee', 'prevu', 'envoyee', 'ambigu', 'echec'] as const;
export type StatutRelance = (typeof STATUTS_RELANCE)[number];
const BLOQUANTS: readonly StatutRelance[] = ['prevu', 'ambigu', 'echec'];
const PARTIES: readonly StatutRelance[] = ['envoyee', 'ambigu']; // reçues par Futurlog, ou peut-être

export const relanceActiveDeValeur = (brute: string | null): boolean => brute === null || brute === 'oui';
export function delaiRelanceFuturlogDeValeur(brute: string | null): number {
  if (brute === null) return DELAI_RELANCE_FUTURLOG_DEFAUT;
  if (!/^(?:[1-9]|[12]\d|30)$/.test(brute)) throw new Error(`${CLE_DELAI_RELANCE_FUTURLOG} : valeur inconnue`);
  return Number(brute);
}
export function relanceFuturlogMaxDeValeur(brute: string | null): number {
  if (brute === null) return RELANCE_FUTURLOG_MAX_DEFAUT;
  if (!/^(?:[1-9]|[12]\d|30)$/.test(brute)) throw new Error(`${CLE_RELANCE_FUTURLOG_MAX} : valeur inconnue`);
  return Number(brute);
}

export interface ReglagesRelance { active: boolean; delaiJours: number; max: number }
// Réglages lus ensemble : une valeur illisible coupe la relance (jamais le défaut supposé à sa place).
export function reglagesRelanceDeValeurs(lire: (cle: string) => string | null): ReglagesRelance {
  try {
    return {
      active: relanceActiveDeValeur(lire(CLE_RELANCE_FUTURLOG_ACTIVE)),
      delaiJours: delaiRelanceFuturlogDeValeur(lire(CLE_DELAI_RELANCE_FUTURLOG)),
      max: relanceFuturlogMaxDeValeur(lire(CLE_RELANCE_FUTURLOG_MAX)),
    };
  } catch {
    return { active: false, delaiJours: DELAI_RELANCE_FUTURLOG_DEFAUT, max: RELANCE_FUTURLOG_MAX_DEFAUT };
  }
}

export type Piste = 'reelle' | 'simulee';
export interface LigneRelance { rang: number; statut: StatutRelance; le: Date }
export interface FaitsRelance {
  code: string; // code du ticket
  statut: string; // statut du ticket
  ticketFuturlog: string | null;
  creeLe: Date; // création du ticket : premier envoi du service
  relances: readonly LigneRelance[]; // toutes les lignes du ticket, deux pistes
  reponseLe: Date | null; // dernière réponse de Futurlog lue (e-mail hors accusé, ou portail), toutes dates
  reglee: boolean; // « resolue » reçu après le ticket (ticketSansReponseSql faux)
  dossierClos: boolean;
  gele: boolean; // fil HUMAIN ou conversation gelée
  sourceLisible: boolean;
}
export type MotifSansRelance =
  | 'coupee' | 'ticket_hors_champ' | 'reglee' | 'dossier_clos' | 'gele' | 'relance_ambigue' | 'relance_refusee' | 'trop_tot' | 'samedi'
  | 'source_illisible' | 'repondu' | 'plafond';
export interface EtatRelance {
  piste: Piste;
  rang: number; // rang de la prochaine relance de cette piste (1 = première)
  dernierEnvoi: Date; // création, ou dernière relance de la piste (réelle comptée pour les deux)
  relancesDepuisReponse: number; // relances de la piste postérieures à la dernière réponse de Futurlog (plafond)
  prochaineLe: Date; // premier passage qui pourrait relancer (date seulement, sans préjuger des autres conditions)
}
export type VerdictRelance = ({ relancer: true } | { relancer: false; motif: MotifSansRelance }) & EtatRelance;

const JOUR_MS = 86_400_000;
const jourParis = (d: Date): number => {
  const p = partiesParis(d);
  return Date.UTC(p.annee, p.mois - 1, p.jour) / JOUR_MS;
};
// Jours calendaires de Paris entre deux instants (dates seules).
export const joursCalendairesParis = (depuis: Date, jusqua: Date): number => jourParis(jusqua) - jourParis(depuis);
export const estSamediParis = (d: Date): boolean => partiesParis(d).jourSemaine === 6;
// Premier passage d'un jour au moins `delai` jours (dates de Paris) après `depuis` : la date d'une relance si rien d'autre ne l'arrête.
export function prochaineRelanceLe(depuis: Date, delai: number): Date {
  const p = partiesParis(depuis);
  const d = new Date(Date.UTC(p.annee, p.mois - 1, p.jour + delai));
  return premierPassageApres(instantParis(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), 0, 0));
}

const max = (dates: readonly Date[]): Date => new Date(Math.max(...dates.map((d) => d.getTime())));

export function etatRelance(f: FaitsRelance, piste: Piste, delaiJours: number): EtatRelance {
  const reelles = f.relances.filter((r) => r.statut !== 'simulee');
  const dePiste = piste === 'reelle' ? reelles : f.relances.filter((r) => r.statut === 'simulee');
  const envois = [f.creeLe, ...reelles.filter((r) => PARTIES.includes(r.statut)).map((r) => r.le), ...(piste === 'simulee' ? dePiste.map((r) => r.le) : [])];
  const dernierEnvoi = max(envois);
  const rang = dePiste.reduce((m, r) => Math.max(m, r.rang), 0) + 1;
  const relancesDepuisReponse = dePiste.filter((r) => f.reponseLe === null || r.le.getTime() > f.reponseLe.getTime()).length;
  return { piste, rang, dernierEnvoi, relancesDepuisReponse, prochaineLe: prochaineRelanceLe(dernierEnvoi, delaiJours) };
}

// Verdict d'un ticket à l'instant `maintenant`, sur une piste. Ordre : arrêts durables d'abord, puis la date, puis ce qu'il faut lire pour décider.
export function relanceDue(f: FaitsRelance, r: ReglagesRelance, piste: Piste, maintenant: Date): VerdictRelance {
  const e = etatRelance(f, piste, r.delaiJours);
  const non = (motif: MotifSansRelance): VerdictRelance => ({ relancer: false, motif, ...e });
  if (!r.active) return non('coupee');
  if (!(f.code in CODES_RELANCES) || f.statut !== 'cree' || f.ticketFuturlog === null) return non('ticket_hors_champ');
  if (f.reglee) return non('reglee');
  if (f.dossierClos) return non('dossier_clos');
  if (f.gele) return non('gele');
  const bloquante = f.relances.find((l) => BLOQUANTS.includes(l.statut));
  if (bloquante !== undefined) return non(bloquante.statut === 'echec' ? 'relance_refusee' : 'relance_ambigue');
  if (joursCalendairesParis(e.dernierEnvoi, maintenant) < r.delaiJours) return non('trop_tot');
  if (estSamediParis(maintenant)) return non('samedi');
  if (!f.sourceLisible) return non('source_illisible');
  if (f.reponseLe !== null && f.reponseLe.getTime() > e.dernierEnvoi.getTime()) return { relancer: false, motif: 'repondu', ...e, relancesDepuisReponse: 0 };
  if (e.relancesDepuisReponse >= r.max) return non('plafond');
  return { relancer: true, ...e };
}

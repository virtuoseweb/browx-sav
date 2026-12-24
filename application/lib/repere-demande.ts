// Repères de lecture rapide (réunion du 21/12 avec l'équipe SAV) : n° de commande en tête, profil de la cliente en un mot, horloge des passages
// en heure de Paris. Fonctions pures, sans lecture ni base : importables par un composant client (l'horloge) comme par le serveur.
import { prochainPassage } from '../../core/route/calendrier.ts';

// N° de commande affiché en gras : « #15400 », les suivants à la suite ; une référence sans chiffre n'est pas un n° de commande.
export function numerosAffiches(numeros: readonly (string | null | undefined)[], max = 3): string[] {
  const vus: string[] = [];
  for (const n of numeros) {
    const t = typeof n === 'string' ? n.trim() : '';
    if (!/\d/.test(t)) continue;
    const affiche = /^\d+$/.test(t) ? `#${t}` : t;
    if (!vus.includes(affiche)) vus.push(affiche);
    if (vus.length === max) break;
  }
  return vus;
}

// Profil de la cliente en un mot, à côté de son nom. Règles (les mêmes groupes que Mes chiffres, lib/business.ts et connectors/shopify.ts) :
// premium = au moins SEUIL_PREMIUM € dépensés (seuil des grands comptes) ou profil Shopify « Très bonne cliente » ; fidèle = 3 commandes ou plus
// ou profil Shopify « Fidèle » ; nouvelle = une seule commande ou profil Shopify « Nouvelle ». Sans commande lue : aucun badge, jamais deviné.
export const SEUIL_PREMIUM_CENTIMES = 1000_00;
export type CleProfil = 'premium' | 'fidele' | 'nouvelle';
export const PROFILS: Record<CleProfil, string> = { premium: 'Premium', fidele: 'Fidèle', nouvelle: 'Nouvelle' };

export interface ActiviteProfil { commandes: number; total: number | null; devise: string | null; rfm?: string | null }

export function profilCliente(a: ActiviteProfil | null): { cle: CleProfil; libelle: string; detail: string } | null {
  if (a === null || !Number.isFinite(a.commandes) || a.commandes < 1) return null;
  const montant = a.total !== null && a.devise === 'EUR' ? a.total : null;
  const commandes = `${a.commandes} commande${a.commandes > 1 ? 's' : ''}`;
  const depense = montant === null ? '' : `, ${Math.round(montant / 100).toLocaleString('fr-FR')} € dépensés`;
  const detail = `${commandes}${depense}`;
  const cle: CleProfil | null = (montant !== null && montant >= SEUIL_PREMIUM_CENTIMES) || a.rfm === 'CHAMPIONS' ? 'premium'
    : a.commandes >= 3 || a.rfm === 'LOYAL' ? 'fidele'
      : a.commandes === 1 || a.rfm === 'NEW' ? 'nouvelle'
        : null;
  return cle === null ? null : { cle, libelle: PROFILS[cle], detail };
}

// --- Horloge des passages, en heure de Paris (l'équipe n'est pas toujours dans ce fuseau) ---

const fmtHeureParis = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const fmtJourParis = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });
const fmtJourSemaine = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long' });

// « 19 h 30 », « 11 h » (minutes nulles omises), toujours à l'heure de Paris.
export function heureParis(d: Date): string {
  const [h, m] = fmtHeureParis.format(d).split(':');
  return m === '00' ? `${Number(h)}\u00a0h` : `${Number(h)}\u00a0h\u00a0${m}`;
}
const jourNum = (d: Date): number => Date.parse(`${fmtJourParis.format(d)}T00:00:00Z`) / 86_400_000;
// « aujourd'hui à 19 h 30 », « demain à 11 h », « hier à 19 h 30 », « lundi à 11 h ».
export function momentParis(d: Date, maintenant: Date): string {
  const ecart = jourNum(d) - jourNum(maintenant);
  const j = ecart === 0 ? 'aujourd’hui' : ecart === 1 ? 'demain' : ecart === -1 ? 'hier' : fmtJourSemaine.format(d);
  return `${j} à ${heureParis(d)}`;
}
// « dans 2 h 05 », « dans 12 min », « dans moins d'une minute ».
export function dansCombien(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return 'dans moins d’une minute';
  if (min < 60) return `dans ${min}\u00a0min`;
  const h = Math.floor(min / 60);
  const r = min % 60;
  return `dans ${h}\u00a0h\u00a0${String(r).padStart(2, '0')}`; // insécables : « 13 h 35 » ne se coupe pas dans le menu
}

export const DUREE_PASSAGE_EN_COURS_MS = 15 * 60_000;

export interface Horloge { maintenant: string; dernier: string | null; prochain: string; enCours: boolean }

// `dernier` : début du dernier passage planifié lu en base (null : inconnu). Un passage commencé depuis moins de 15 minutes est dit « en cours ».
export function horlogePassages(maintenant: Date, dernier: Date | null): Horloge {
  const prochain = prochainPassage(maintenant, new Date(0));
  const enCours = dernier !== null && maintenant.getTime() - dernier.getTime() >= 0 && maintenant.getTime() - dernier.getTime() < DUREE_PASSAGE_EN_COURS_MS;
  return {
    maintenant: heureParis(maintenant),
    dernier: dernier === null ? null : momentParis(dernier, maintenant),
    prochain: `${momentParis(prochain, maintenant)}, ${dansCombien(prochain.getTime() - maintenant.getTime())}`,
    enCours,
  };
}

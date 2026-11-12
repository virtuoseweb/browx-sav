// Paramètres d'URL des listes (file, exceptions, passages, alertes) : listes fermées seulement (période, flux, route, oui), et des ids
// entiers. Toute autre valeur est ignorée, jamais recopiée dans un lien : aucune donnée personnelle ne peut passer par l'URL.
// Fonctions pures, testées par `npm test` dans application/ (lib/filtres.spec.ts).
import { ROUTES } from '../../core/route/types.ts';
import type { Route } from '../../core/route/types.ts';
import { FLUX } from '../../store/db.ts';
import { PERIODES, debutDePeriode } from '../../store/tableau.ts';
import type { FiltresFile, Periode } from '../../store/tableau.ts';

export const LIBELLE_PERIODE: Record<Periode, string> = { jour: 'aujourd\'hui', '7j': '7 derniers jours', '30j': '30 derniers jours', tout: 'depuis le début' };

export type Recherche = Record<string, string | string[] | undefined>;

const seule = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);
const parmi = <T extends string>(liste: readonly T[], v: string | undefined): T | null => (liste as readonly string[]).includes(v ?? '') ? (v as T) : null;

// Id de ligne : entier strictement positif d'au plus 10 chiffres et dans les entiers de Postgres ; sinon null.
export function lireId(v: string | string[] | undefined): number | null {
  const s = seule(v);
  if (s === undefined || !/^[1-9]\d{0,9}$/.test(s)) return null;
  const n = Number(s);
  return n <= 2_147_483_647 ? n : null;
}

export interface ParametresFile {
  periode: Periode;
  flux: string | null;
  route: Route | null;
  exception: boolean;
  urgente: boolean;
  avant: number | null;
}

export function lireParametresFile(r: Recherche, periodeParDefaut: Periode = '7j'): ParametresFile {
  return {
    periode: parmi(PERIODES, seule(r.periode)) ?? periodeParDefaut,
    flux: parmi(FLUX, seule(r.flux)),
    route: parmi(ROUTES, seule(r.route)),
    exception: seule(r.exception) === 'oui',
    urgente: seule(r.urgente) === 'oui',
    avant: lireId(r.avant),
  };
}

export function filtresDe(p: ParametresFile, maintenant: Date): FiltresFile {
  return { depuis: debutDePeriode(p.periode, maintenant), flux: p.flux, route: p.route, exception: p.exception, urgente: p.urgente };
}

// Chaîne de requête des paramètres posés (valeurs déjà validées), sans le curseur sauf s'il est demandé.
export function chaineFile(p: ParametresFile, avant: number | null = null): string {
  const q = new URLSearchParams();
  q.set('periode', p.periode);
  if (p.flux !== null) q.set('flux', p.flux);
  if (p.route !== null) q.set('route', p.route);
  if (p.exception) q.set('exception', 'oui');
  if (p.urgente) q.set('urgente', 'oui');
  if (avant !== null) q.set('avant', String(avant));
  return q.toString();
}

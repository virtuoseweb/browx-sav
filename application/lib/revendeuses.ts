// Page « Revendeuses » (Mes chiffres) : calcul pur, sans base ni réseau (testé par lib/revendeuses.spec.ts). Aucun appel à un registre : le SIREN et la
// TVA ne sont jugés que par leur forme (clé de Luhn, clé de TVA française), jamais par leur existence.

export type EtatSiren = 'valide' | 'invalide' | 'absent';
export type EtatTva = 'coherente' | 'incoherente' | 'absente';
export interface Identifiants { siren: EtatSiren; tva: EtatTva }

// Clé de Luhn : SIREN (9 chiffres) et SIRET (14 chiffres).
export function luhnValide(chiffres: string): boolean {
  if (!/^\d+$/.test(chiffres)) return false;
  let somme = 0;
  for (let i = 0; i < chiffres.length; i++) {
    let c = Number(chiffres[chiffres.length - 1 - i]);
    if (i % 2 === 1) { c *= 2; if (c > 9) c -= 9; }
    somme += c;
  }
  return somme % 10 === 0;
}

export const sirenValide = (s: string): boolean => /^\d{9}$/.test(s) && luhnValide(s);
export const siretValide = (s: string): boolean => /^\d{14}$/.test(s) && luhnValide(s);

// Clé d'un numéro de TVA français : (12 + 3 × (SIREN mod 97)) mod 97, sur deux chiffres.
export function cleTvaFr(siren: string): string {
  if (!/^\d{9}$/.test(siren)) throw new Error('SIREN de 9 chiffres attendu');
  return String((12 + 3 * (Number(siren) % 97)) % 97).padStart(2, '0');
}

export const tvaFrCoherente = (cle: string, siren: string): boolean => /^\d{2}$/.test(cle) && /^\d{9}$/.test(siren) && cle === cleTvaFr(siren);

const ESPACES = /[   ]/g;
const TVA = /(?<![A-Za-z0-9])FR\s?(\d{2})[\s.]?(\d{3})[\s.]?(\d{3})[\s.]?(\d{3})(?!\d)/gi;
const FORME = String.raw`(\d{3}[ .]?\d{3}[ .]?\d{3}(?:[ .]?\d{5})?)(?!\d)`;
// Après un mot « siren », « siret » ou « rcs » : le numéro cité (forme 3-3-3 ou 3-3-3-5), sinon une suite de chiffres de n'importe quelle longueur (invalide).
const ETIQUETE = new RegExp(String.raw`\b(?:siren|siret|rcs)\b[^\d\n]{0,25}(?:${FORME}|(\d{5,16}))`, 'gi');
const SANS_ETIQUETTE = new RegExp(String.raw`(?<!\d)${FORME}`, 'g');

const chiffresDe = (s: string): string => s.replace(/\D/g, '');
const estSirenOuSiret = (c: string): boolean => sirenValide(c) || siretValide(c);
const sirenDe = (c: string): string => c.slice(0, 9);

// SIREN et TVA d'un ensemble de textes (messages de la cliente). Règles :
//  - SIREN « valide » : un numéro de 9 chiffres (ou SIRET de 14) à clé de Luhn valide, étiqueté (« siren », « siret », « rcs ») ou écrit en groupes 3-3-3(-5) ;
//    « invalide » : un numéro étiqueté dont la forme ou la clé est fausse et aucun valide ; « absent » : rien.
//  - TVA : « FR » + 2 chiffres + 9 chiffres. « cohérente » : la clé correspond au SIREN qu'elle contient, et, si un SIREN valide est cité, c'est le même ;
//    « incohérente » : le numéro est cité mais la clé ou le SIREN ne concordent pas ; « absente » : aucun numéro.
export function extraireIdentifiants(textes: readonly string[]): Identifiants {
  const tvas: { cle: string; siren: string }[] = [];
  const valides = new Set<string>();
  let etiquetes = 0;
  for (const brut of textes) {
    let t = brut.replace(ESPACES, ' ');
    t = t.replace(TVA, (_m, cle: string, a: string, b: string, c: string) => { tvas.push({ cle, siren: `${a}${b}${c}` }); return ' '; });
    for (const m of t.matchAll(ETIQUETE)) {
      etiquetes++;
      const c = chiffresDe(m[1] ?? m[2] ?? '');
      if (estSirenOuSiret(c)) valides.add(sirenDe(c));
    }
    for (const m of t.matchAll(SANS_ETIQUETTE)) {
      const c = chiffresDe(m[1] ?? '');
      if (estSirenOuSiret(c)) valides.add(sirenDe(c));
    }
  }
  const siren: EtatSiren = valides.size > 0 ? 'valide' : etiquetes > 0 ? 'invalide' : 'absent';
  const tva: EtatTva = tvas.length === 0 ? 'absente'
    : tvas.some((t) => tvaFrCoherente(t.cle, t.siren) && (valides.size === 0 || valides.has(t.siren))) ? 'coherente' : 'incoherente';
  return { siren, tva };
}

// --- Statut de la revendeuse ---

export type StatutRevendeuse = 'qualifiee' | 'cliente' | 'a_relancer';
export const JOURS_SANS_COMMANDE = 14; // qualifiée depuis plus de 14 jours sans commande
export const JOURS_DERNIERE_COMMANDE = 90; // dernière commande il y a plus de 90 jours
const JOUR_MS = 86_400_000;

// `commandes` : null quand la demande n'est reliée à aucune cliente Shopify (statut inconnu : jamais « qualifiée » à tort).
export function statutRevendeuse(e: { demandeLe: Date; commandes: number | null; derniereCommandeLe: Date | null; maintenant: Date }): StatutRevendeuse | null {
  if (e.commandes === null) return null;
  const age = (d: Date): number => (e.maintenant.getTime() - d.getTime()) / JOUR_MS;
  if (e.commandes > 0) return e.derniereCommandeLe !== null && age(e.derniereCommandeLe) > JOURS_DERNIERE_COMMANDE ? 'a_relancer' : 'cliente';
  return age(e.demandeLe) > JOURS_SANS_COMMANDE ? 'a_relancer' : 'qualifiee';
}

export const LIBELLE_STATUT: Record<StatutRevendeuse, string> = { qualifiee: 'Qualifiée', cliente: 'Cliente', a_relancer: 'À relancer' };
export const LIBELLE_SIREN: Record<EtatSiren, string> = { valide: 'SIREN valide', invalide: 'SIREN invalide', absent: 'SIREN absent' };
export const LIBELLE_TVA: Record<EtatTva, string> = { coherente: 'TVA cohérente', incoherente: 'TVA incohérente', absente: 'TVA absente' };

// Agrégat de commandes d'une cliente depuis une date : nombre, total (somme des totaux lus ; `incomplet` si un total était illisible), dernière date.
export interface LigneCommande { creeLe: Date; totalCentimes: number | null }
export function agregerCommandes(lignes: readonly LigneCommande[], depuis: Date): { nombre: number; totalCentimes: number; incomplet: boolean; derniereLe: Date | null } {
  const l = lignes.filter((x) => x.creeLe.getTime() >= depuis.getTime());
  return {
    nombre: l.length,
    totalCentimes: l.reduce((s, x) => s + (x.totalCentimes ?? 0), 0),
    incomplet: l.some((x) => x.totalCentimes === null),
    derniereLe: l.reduce<Date | null>((m, x) => (m === null || x.creeLe > m ? x.creeLe : m), null),
  };
}

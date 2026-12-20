// « Base de connaissance » (H12 c et d, lot K5) : lectures des paramètres d'adresse et des formulaires, sans base ni session (testées par
// lib/connaissance.spec.ts). Les écritures passent par app/(app)/connaissance/commandes-connaissance.ts, qui refait ici chaque contrôle côté serveur.
import { ETATS_INFORMATION, ORIGINES_INFORMATION, SOURCES_MAX, TITRE_SOURCE_MAX, urlHttps } from '../../core/connaissance-controle.ts';
import type { EtatInformation, OrigineInformation, Source } from '../../core/connaissance-controle.ts';
import { AUTEUR_SERVICE } from '../../core/connaissance-controle.ts';
import { CONNAISSANCE } from './vocabulaire-connaissance.ts';

// Lignes par page réglables (réunion du 2026-12-17 : « moins d'information sur chaque page ») ; gardées dans l'adresse (`par`), défaut omis.
export const TAILLES_PAGE_CONNAISSANCE = [20, 50, 100] as const;
export const PAR_PAGE_CONNAISSANCE = 20;
export const EXTRAIT_REPONSE = 120;
export const RECHERCHE_MAX = 80;

export interface FiltreEcran {
  recherche: string;
  produitId: number | null;
  etat: EtatInformation | null;
  origine: OrigineInformation | null;
  page: number;
  parPage: number;
}

const un = (v: string | string[] | undefined): string => (typeof v === 'string' ? v : Array.isArray(v) ? (v[0] ?? '') : '');

// Paramètres d'adresse lus sur une liste fermée : une valeur inconnue est ignorée, jamais passée à la requête.
export function filtreDeParametres(p: Record<string, string | string[] | undefined>): FiltreEcran {
  const etat = un(p.etat);
  const origine = un(p.origine);
  const produit = un(p.produit);
  const page = un(p.page);
  const par = Number(un(p.par));
  return {
    recherche: [...un(p.q).normalize('NFC').trim()].slice(0, RECHERCHE_MAX).join(''),
    produitId: /^\d{1,15}$/.test(produit) ? Number(produit) : null,
    etat: (ETATS_INFORMATION as readonly string[]).includes(etat) ? (etat as EtatInformation) : null,
    origine: (ORIGINES_INFORMATION as readonly string[]).includes(origine) ? (origine as OrigineInformation) : null,
    page: /^\d{1,4}$/.test(page) && Number(page) >= 1 ? Number(page) : 1,
    parPage: (TAILLES_PAGE_CONNAISSANCE as readonly number[]).includes(par) ? par : PAR_PAGE_CONNAISSANCE,
  };
}

export const filtreActif = (f: FiltreEcran): boolean => f.recherche !== '' || f.produitId !== null || f.etat !== null || f.origine !== null;

// Adresse de la liste avec ces filtres (page 1 omise).
export function adresseListe(f: FiltreEcran, page = f.page): string {
  const q = new URLSearchParams();
  if (f.recherche !== '') q.set('q', f.recherche);
  if (f.produitId !== null) q.set('produit', String(f.produitId));
  if (f.etat !== null) q.set('etat', f.etat);
  if (f.origine !== null) q.set('origine', f.origine);
  if (f.parPage !== PAR_PAGE_CONNAISSANCE) q.set('par', String(f.parPage));
  if (page > 1) q.set('page', String(page));
  const s = q.toString();
  return s === '' ? '/connaissance' : `/connaissance?${s}`;
}

// Mots de la recherche, pliés en minuscules ; le magasin n'en garde que lettres et chiffres (store/connaissance.ts requeteMots).
export const motsDeRecherche = (t: string): string[] => t.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').split(/[^\p{L}\p{N}]+/u).filter((m) => m.length >= 2).slice(0, 8);

export function extrait(t: string, max = EXTRAIT_REPONSE): string {
  const c = [...t.replace(/\s+/g, ' ').trim()];
  return c.length <= max ? c.join('') : `${c.slice(0, max - 1).join('').trimEnd()}…`;
}

// Qui a ajouté ou modifié : le service, vous, ou l'équipe (jamais une adresse pour l'équipe).
export function parQui(auteur: string, moi: string): string {
  if (auteur === AUTEUR_SERVICE) return CONNAISSANCE.par.service;
  return auteur.trim().toLowerCase() === moi.trim().toLowerCase() && moi !== '' ? CONNAISSANCE.par.vous : CONNAISSANCE.par.equipe;
}

export const domaine = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

// Sources saisies par l'équipe : une adresse https par ligne, cinq au plus, sans doublon ; titre = le domaine. null : une ligne illisible.
export function sourcesDeSaisie(texte: string, maintenant: Date): Source[] | null {
  const lignes = [...new Set(texte.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== ''))];
  if (lignes.length > SOURCES_MAX || lignes.some((l) => !urlHttps(l) || l.length > 2000)) return null;
  return lignes.map((url) => ({ type: 'web' as const, url, titre: [...domaine(url)].slice(0, TITRE_SOURCE_MAX).join(''), lu_le: maintenant.toISOString() }));
}

// Sources d'une information à remettre dans le champ : seules celles qui ont un lien.
export const sourcesEnTexte = (sources: readonly Source[]): string => sources.flatMap((s) => (s.url === null ? [] : [s.url])).join('\n');

export interface SaisieInformation { sujet: string; question: string; reponse: string; produit: { id: number; titre: string } | null; sources: Source[] }

// Produits cochés d'une nouvelle information (components/choix-produits.tsx, un champ `produit` par produit) : chaque identifiant relu dans le
// catalogue, sans doublon, PRODUITS_CHOISIS_MAX au plus ; un identifiant inconnu est ignoré, jamais un titre posté.
export const PRODUITS_CHOISIS_MAX = 50;
export function produitsChoisis(f: FormData, produits: readonly { produitId: number; titre: string }[]): { id: number; titre: string }[] {
  const vus = new Set<number>();
  const r: { id: number; titre: string }[] = [];
  for (const v of f.getAll('produit')) {
    if (typeof v !== 'string' || !/^\d{1,15}$/.test(v) || vus.has(Number(v))) continue;
    const p = produits.find((x) => x.produitId === Number(v));
    if (p === undefined) continue;
    vus.add(p.produitId);
    r.push({ id: p.produitId, titre: p.titre });
    if (r.length >= PRODUITS_CHOISIS_MAX) break;
  }
  return r;
}

// Champs du formulaire d'une information. Le produit vient d'une liste fermée relue en base par l'appelant (`produits`), jamais d'un titre posté.
export function saisieDeFormulaire(
  f: FormData, produits: readonly { produitId: number; titre: string }[], maintenant: Date, sourcesGardees: readonly Source[] = [],
): { ok: true; valeurs: SaisieInformation } | { ok: false; code: 'champs' | 'sources' } {
  const champ = (n: string): string => { const v = f.get(n); return typeof v === 'string' ? v : ''; };
  const question = champ('question').trim();
  const reponse = champ('reponse').trim();
  if (question === '' || reponse === '') return { ok: false, code: 'champs' };
  const saisies = sourcesDeSaisie(champ('sources'), maintenant);
  if (saisies === null) return { ok: false, code: 'sources' };
  // Une source déjà gardée (fiche Shopify, recherche) garde son titre et sa date de lecture si son lien est encore là ; une source sans lien la suit.
  const gardees = new Map(sourcesGardees.flatMap((s) => (s.url === null ? [] : [[s.url, s] as const])));
  const sources = [...sourcesGardees.filter((s) => s.url === null), ...saisies.map((s) => gardees.get(s.url!) ?? s)];
  if (sources.length > SOURCES_MAX) return { ok: false, code: 'sources' };
  const id = champ('produit');
  const p = /^\d{1,15}$/.test(id) ? produits.find((x) => x.produitId === Number(id)) ?? null : null;
  const sujet = champ('sujet').trim() || p?.titre || CONNAISSANCE.sansProduit;
  return { ok: true, valeurs: { sujet: [...sujet].slice(0, 120).join(''), question, reponse, produit: p === null ? null : { id: p.produitId, titre: p.titre }, sources } };
}

// Retour d'un geste : seul un code de la liste fermée revient dans l'adresse.
export const CODES_RETOUR = [
  'creee', 'modifiee', 'verifiee', 'ecartee', 'retablie', 'version', 'version_changee', 'controle', 'champs', 'sources', 'confirmation', 'etat_invalide',
  'introuvable', 'question_introuvable', 'echec', 'etiquette_service', 'etiquette_equipe',
] as const;
export type CodeRetour = (typeof CODES_RETOUR)[number];
export const codeRetour = (v: unknown): CodeRetour | null => (typeof v === 'string' && (CODES_RETOUR as readonly string[]).includes(v) ? (v as CodeRetour) : null);

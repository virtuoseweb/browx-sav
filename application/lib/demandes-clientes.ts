// Demandes « Par cliente » (retour de Simon, 2026-11-15) : deux demandes d'une même cliente, même sur deux commandes ou depuis deux adresses, se
// lisent comme une seule cliente. Fonctions pures, sans base ni réseau (testées par lib/demandes-clientes.spec.ts) ; la lecture en base est dans
// lib/demandes-base.ts (cleClienteEnBase, lireDemandesParCliente), qui calcule la même clé, le tri et les comptes.
//
// Clé d'une cliente, dans cet ordre (le premier connu l'emporte) :
//   1. l'identifiant du client Shopify de la commande citée (lu en direct, lib/noms-clients.ts) ;
//   2. l'identifiant gardé au passage (decisions.client_shopify_id de la dernière identité de l'adresse, store/identite.ts) ;
//   3. l'empreinte de l'adresse ;
//   4. à défaut d'adresse lisible, la demande seule (jamais toutes les demandes sans adresse réunies en une « cliente »).
// Préfixes « s: », « e: », « d: » : un identifiant ne croise jamais une empreinte. La clé ne quitte pas le serveur (ni attribut, ni clé React).
import { parametresSuivi } from './suivi.ts';
import type { FiltreSuivi } from './suivi.ts';
import { hrefFicheCliente } from './liaison-demande.ts';
import type { Vue } from './demandes.ts';
import { DEMANDES, SIMULE } from './vocabulaire-equipe.ts';
import type { GroupeDemandes } from './vocabulaire-equipe.ts';
import { COMPTES_VIDES, additionner, lireSeuilNonReglees, nonReglees } from './demandes-etat.ts';
import type { ComptesEtat, SeuilNonReglees } from './demandes-etat.ts';

type Recherche = Record<string, string | string[] | undefined>;
const seule = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

// --- Paramètres d'URL : `affichage=clientes` et `tri=attente` ; absents, la liste d'avant, inchangée ---

export const AFFICHAGES = ['demandes', 'clientes'] as const;
export type Affichage = (typeof AFFICHAGES)[number];
export const AFFICHAGE_PAR_DEFAUT: Affichage = 'demandes';
export const lireAffichage = (r: Recherche): Affichage => (seule(r.affichage) === 'clientes' ? 'clientes' : AFFICHAGE_PAR_DEFAUT);

export const TRIS = ['recentes', 'attente', 'nombre'] as const;
export type Tri = (typeof TRIS)[number];
export const TRI_PAR_DEFAUT: Tri = 'recentes';
// « nombre » (le plus de demandes non réglées d'abord) ordonne des clientes : il n'existe qu'en Par cliente ; en Par demande, le défaut.
export const trisDe = (affichage: Affichage): readonly Tri[] => (affichage === 'clientes' ? TRIS : TRIS.filter((t) => t !== 'nombre'));
export function lireTri(r: Recherche, affichage: Affichage = AFFICHAGE_PAR_DEFAUT): Tri {
  const t = seule(r.tri);
  return t === 'attente' || (t === 'nombre' && affichage === 'clientes') ? t : TRI_PAR_DEFAUT;
}
// Filtre « Demandes non réglées » : `nonreglees=2|3` (liste blanche, lib/demandes-etat.ts) ; absent ou inconnu, pas de filtre.
export const lireNonReglees = (r: Recherche): SeuilNonReglees | null => lireSeuilNonReglees(seule(r.nonreglees));
// État vide de la liste : il cite ce qui le cause. Sujet et filtre à la fois : les deux, car le vide peut venir de l'un comme de l'autre.
// Filtre « En attente de Futurlog » : `futurlog=1` seul l'active.
export const lireFuturlog = (r: Recherche): boolean => seule(r.futurlog) === '1';
export function phraseVide(groupe: GroupeDemandes, sujet: string | null, seuil: SeuilNonReglees | null, futurlog = false): string {
  if (futurlog) return DEMANDES.futurlog.vide;
  if (seuil !== null) return sujet !== null ? DEMANDES.nonReglees.videSujet(seuil) : DEMANDES.nonReglees.vide(seuil);
  return sujet !== null ? DEMANDES.videSujet : DEMANDES.vide[groupe];
}
// État vide de l'onglet Simulé : avec « À vérifier » et un sujet, la phrase nomme le sujet (il peut rester des étapes à vérifier dans un autre sujet).
export function phraseVideSimule(verifier: boolean, sujet: string | null): string {
  if (verifier) return sujet !== null ? SIMULE.aVerifierVideSujet : SIMULE.aVerifierVide;
  return sujet !== null ? DEMANDES.videSujet : SIMULE.vide;
}
// Les réglées n'attendent rien : le même ordre s'y dit « plus anciennes d'abord ».
export const libelleTri = (tri: Tri, vue: Vue): string =>
  tri === 'recentes' ? DEMANDES.tris.recentes : tri === 'nombre' ? DEMANDES.tris.nombre : vue === 'reglees' ? DEMANDES.tris.anciennes : DEMANDES.tris.attente;

// Filtre « À vérifier » de l'onglet Simulé (JUGE-A-VERIFIER) : `verifier=1` seul l'active ; il n'existe que dans cet onglet.
export const lireVerifier = (r: Recherche): boolean => seule(r.verifier) === '1';

// `suivi` : période, mode, état, étapes et ordre de l'onglet « Suivi du service » (lib/suivi.ts), écrits seulement dans cet onglet.
export interface EtatListe { vue: Vue; sujet: string | null; affichage: Affichage; tri: Tri; nonReglees?: SeuilNonReglees | null; futurlog?: boolean; page?: number; verifier?: boolean; suivi?: FiltreSuivi }
// Adresse de la liste : seules les valeurs autres que le défaut s'écrivent (`/dossiers` reste `/dossiers`) ; segment, sujet, affichage et tri se
// suivent d'un contrôle à l'autre.
export function hrefDemandes(e: EtatListe): string {
  const p = new URLSearchParams();
  if (e.vue !== 'a-vous') p.set('vue', e.vue);
  if (e.sujet !== null) p.set('sujet', e.sujet);
  if (e.nonReglees != null) p.set('nonreglees', String(e.nonReglees));
  if (e.futurlog === true && e.vue !== 'simule') p.set('futurlog', '1');
  if (e.affichage !== AFFICHAGE_PAR_DEFAUT) p.set('affichage', e.affichage);
  if (e.vue === 'simule' && e.verifier === true) p.set('verifier', '1'); // propre à l'onglet Simulé : un autre onglet ne le garde pas
  if (e.vue === 'simule' && e.suivi !== undefined) for (const [k, v] of parametresSuivi(e.suivi)) p.set(k, v);
  if (e.tri !== TRI_PAR_DEFAUT && trisDe(e.affichage).includes(e.tri)) p.set('tri', e.tri); // un tri propre à Par cliente ne suit pas vers Par demande
  if ((e.page ?? 1) > 1) p.set('page', String(e.page));
  const q = p.toString();
  return q === '' ? '/dossiers' : `/dossiers?${q}`;
}

// --- Clé d'une cliente ---

const ID_SHOPIFY = /^\d{1,20}$/;
const idValide = (id: string | null | undefined): id is string => typeof id === 'string' && ID_SHOPIFY.test(id);

// Clé lue en base (même règle que cleClienteEnBase, lib/demandes-base.ts) : identité gardée, sinon empreinte, sinon la demande.
export function cleClienteBase(c: { empreinte: string | null; idIdentite: string | null; demande: number }): string {
  if (typeof c.idIdentite === 'string' && c.idIdentite !== '') return `s:${c.idIdentite}`;
  return c.empreinte !== null ? `e:${c.empreinte}` : `d:${c.demande}`;
}
// Clé finale : l'identifiant de la commande citée (lu en direct) passe devant la clé de base.
export const cleCliente = (cleBase: string, idCommande: string | null | undefined): string => (idValide(idCommande) ? `s:${idCommande}` : cleBase);

// Fiche de la cliente d'après sa clé : Shopify, sinon par empreinte ; une demande sans adresse n'a pas de fiche.
export function ficheDeCle(cle: string): string | null {
  if (cle.startsWith('s:')) return hrefFicheCliente({ shopifyId: cle.slice(2) });
  if (cle.startsWith('e:')) return hrefFicheCliente({ empreinte: cle.slice(2) });
  return null;
}

// --- Regroupement ---

export interface DemandeACle { id: number; client: string | null; cle: string; recuLe: Date; commande: string | null; recuSource?: 'gmail' | 'lecture' }

export interface GroupeCliente<T extends DemandeACle> {
  cle: string;
  empreintes: string[]; // adresses de la cliente vues dans ses demandes (lecture des noms seulement)
  demandes: T[]; // celles du segment, dans l'ordre du temps (la plus ancienne d'abord)
  historique: T[]; // ses autres demandes, dans l'ordre du temps
  historiqueTotal: number; // ses autres demandes en base ; plus que `historique` : la lecture a atteint sa borne, les plus anciennes manquent
  commandes: number; // n° de commande distincts parmi ses demandes du segment
  derniere: Date; // dernier message, toutes demandes du segment
  derniereSource: 'gmail' | 'lecture'; // d'où vient `derniere` : la date Gmail du message, ou l'heure où le service l'a lu
  premiere: Date; // plus ancien dernier message du segment (tri « en attente »)
  premiereSource: 'gmail' | 'lecture';
  etat: ComptesEtat; // bilan sur TOUTES ses demandes en base : les clés de base réunies dans la carte, sommées (jamais déduit de `demandes` ni de `historique`)
}

const chrono = (a: DemandeACle, b: DemandeACle): number => a.recuLe.getTime() - b.recuLe.getTime() || a.id - b.id;

// Ordre des cartes, sur la demande la plus pertinente de chaque cliente : la plus récente (« Plus récentes d'abord »), ou celle qui attend depuis
// le plus longtemps (« Attendent depuis le plus longtemps d’abord »). Le même ordre qu'en base (lib/demandes-base.ts requeteClientesDuSegment).
export function comparerGroupes(tri: Tri) {
  return (a: GroupeCliente<DemandeACle>, b: GroupeCliente<DemandeACle>): number => {
    if (tri === 'nombre') return nonReglees(b.etat) - nonReglees(a.etat) || b.derniere.getTime() - a.derniere.getTime() || Math.max(...b.demandes.map((d) => d.id)) - Math.max(...a.demandes.map((d) => d.id));
    if (tri === 'attente') return a.premiere.getTime() - b.premiere.getTime() || Math.min(...a.demandes.map((d) => d.id)) - Math.min(...b.demandes.map((d) => d.id));
    return b.derniere.getTime() - a.derniere.getTime() || Math.max(...b.demandes.map((d) => d.id)) - Math.max(...a.demandes.map((d) => d.id));
  };
}

// `idsCommande` : identifiant Shopify de la commande citée, par empreinte (vide tant que Shopify n'a pas répondu). `totaux` : autres demandes de
// chaque clé de base, comptées en base. Une demande d'historique déjà dans le segment n'est pas répétée.
export function regrouperParCliente<T extends DemandeACle>(
  segment: readonly T[], historique: readonly T[], tri: Tri,
  idsCommande: Readonly<Record<string, string | null | undefined>> = {}, totaux: ReadonlyMap<string, number> = new Map(),
  etats: ReadonlyMap<string, ComptesEtat> = new Map(), // bilan par clé de base (lib/demandes-base.ts lireDemandesParCliente)
): GroupeCliente<T>[] {
  const cleDe = (d: T): string => cleCliente(d.cle, d.client === null ? null : idsCommande[d.client]);
  const par = new Map<string, GroupeCliente<T>>();
  const cles = new Map<string, Set<string>>(); // clés de base réunies dans chaque carte
  for (const d of segment) {
    const cle = cleDe(d);
    const g = par.get(cle) ?? { cle, empreintes: [], demandes: [], historique: [], historiqueTotal: 0, commandes: 0, derniere: d.recuLe, derniereSource: d.recuSource ?? 'lecture', premiere: d.recuLe, premiereSource: d.recuSource ?? 'lecture', etat: COMPTES_VIDES };
    g.demandes.push(d);
    if (d.client !== null && !g.empreintes.includes(d.client)) g.empreintes.push(d.client);
    par.set(cle, g);
    cles.set(cle, (cles.get(cle) ?? new Set()).add(d.cle));
  }
  const vues = new Set(segment.map((d) => d.id));
  for (const d of historique) {
    const g = par.get(cleDe(d));
    if (g === undefined || vues.has(d.id) || g.historique.some((h) => h.id === d.id)) continue;
    g.historique.push(d);
  }
  const groupes = [...par.values()];
  for (const g of groupes) {
    g.demandes.sort(chrono);
    g.historique.sort(chrono);
    g.historiqueTotal = Math.max(g.historique.length, [...(cles.get(g.cle) ?? [])].reduce((n, c) => n + (totaux.get(c) ?? 0), 0));
    g.etat = [...(cles.get(g.cle) ?? [])].reduce((c, k) => additionner(c, etats.get(k) ?? COMPTES_VIDES), COMPTES_VIDES);
    g.commandes = new Set(g.demandes.flatMap((d) => (d.commande === null ? [] : [d.commande]))).size;
    const dernier = g.demandes[g.demandes.length - 1]!;
    g.derniere = dernier.recuLe;
    g.derniereSource = dernier.recuSource ?? 'lecture';
    g.premiere = g.demandes[0]!.recuLe;
    g.premiereSource = g.demandes[0]!.recuSource ?? 'lecture';
  }
  return groupes.sort(comparerGroupes(tri));
}

// --- Borne : des clientes entières, jusqu'à `borne` demandes (la première cliente toujours, même seule au-delà) ---

export interface GroupeCompte { cle: string; n: number; cumul: number }
export function clientesRetenues(groupes: readonly GroupeCompte[], borne: number): string[] {
  const r: string[] = [];
  for (const g of groupes) {
    if (r.length > 0 && g.cumul > borne) break;
    r.push(g.cle);
  }
  return r;
}

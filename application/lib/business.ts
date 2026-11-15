// CRM business (lot L17) : calculs purs sur ce que Shopify rend en direct (panier moyen, cadence, prochaine commande, taux de SAV,
// ventes d'une période) et lecture des paramètres de la liste des clients (segment, tri, filtres) en liste blanche. Aucun appel, aucune
// base : testé par lib/business.spec.ts. Montants calculés en centimes (jamais en flottants additionnés).
import { enCentimes } from '../../core/montant.ts';
import { BORNES_FILTRES, PERIODES_DERNIERE, SEGMENTS, TRIS } from '../../connectors/shopify.ts';
import type { CommandeLegere, FiltresSegment, LigneVendue, PeriodeDerniere, Segment, Tri } from '../../connectors/shopify.ts';
import { TAILLE_PAGE_DEFAUT, lirePageNumero, lireTaille } from './pages-liste.ts';
import { DERNIERE_COMMANDE_GROUPE, GROUPE_UNE_COMMANDE, SEGMENTS_EQUIPE, SUJETS } from './vocabulaire-equipe.ts';
import { sujetAffine } from './vocabulaire-categories.ts';
import type { SousCategorieLue } from './vocabulaire-categories.ts';

const JOUR_MS = 86_400_000;

// enCentimes (« 245.5 » → 24550 ; illisible : null) vit dans core/montant.ts, partagé avec le job des ventes.
export { enCentimes };

// Panier moyen en centimes (arrondi) ; aucune commande : null.
export function panierMoyen(totalCentimes: number | null, commandes: number | null): number | null {
  if (totalCentimes === null || commandes === null || !Number.isFinite(commandes) || commandes <= 0) return null;
  return Math.round(totalCentimes / commandes);
}

export interface Ventes {
  commandes: number; // non annulées
  annulees: number;
  total: number | null; // centimes ; null si un montant est illisible ou si deux devises se mêlent
  devise: string | null;
  panier: number | null; // centimes
}

// Somme des commandes non annulées (totalPriceSet) : une commande annulée ne compte ni dans le CA ni dans le panier.
export function ventes(commandes: CommandeLegere[]): Ventes {
  const valides = commandes.filter((c) => c.annuleeLe === null);
  let total: number | null = 0;
  let devise: string | null = null;
  for (const c of valides) {
    const centimes = c.total === null ? null : enCentimes(c.total.montant);
    if (total === null || centimes === null || (devise !== null && c.total!.devise !== devise)) {
      total = null;
      break;
    }
    devise = c.total!.devise;
    total += centimes;
  }
  return { commandes: valides.length, annulees: commandes.length - valides.length, total, devise: total === null ? null : devise, panier: panierMoyen(total, valides.length) };
}

export interface Activite {
  premiere: Date | null;
  derniere: Date | null;
  cadenceJours: number | null; // écart moyen entre deux commandes, en jours (une décimale) ; moins de deux commandes : null
  joursDepuis: number | null; // jours entiers depuis la dernière commande
  prochaine: Date | null; // dernière + cadence : une estimation, jamais une promesse
}

// Cadence et récence sur les commandes non annulées : (dernière − première) ÷ (n − 1).
export function activite(commandes: CommandeLegere[], maintenant: Date): Activite {
  const dates = commandes.filter((c) => c.annuleeLe === null).map((c) => Date.parse(c.creeeLe)).filter((t) => !Number.isNaN(t)).sort((a, b) => a - b);
  if (dates.length === 0) return { premiere: null, derniere: null, cadenceJours: null, joursDepuis: null, prochaine: null };
  const premiere = dates[0]!;
  const derniere = dates[dates.length - 1]!;
  const cadence = dates.length < 2 ? null : (derniere - premiere) / (dates.length - 1) / JOUR_MS;
  return {
    premiere: new Date(premiere),
    derniere: new Date(derniere),
    cadenceJours: cadence === null ? null : Math.round(cadence * 10) / 10,
    joursDepuis: Math.max(0, Math.floor((maintenant.getTime() - derniere) / JOUR_MS)),
    prochaine: cadence === null ? null : new Date(derniere + cadence * JOUR_MS),
  };
}

// Taux de SAV : dossiers ÷ commandes, en pour cent (une décimale) ; aucune commande : null.
export function tauxSav(dossiers: number, commandes: number | null): number | null {
  if (commandes === null || commandes <= 0 || !Number.isFinite(dossiers) || dossiers < 0) return null;
  return Math.round((dossiers / commandes) * 1000) / 10;
}

// ---------- liste des clients : paramètres d'URL en liste blanche ----------

export interface EtatListe {
  segment: Segment;
  tri: Tri;
  inverse: boolean; // true : décroissant
  filtres: FiltresSegment;
  taille: number; // clientes par page (liste blanche de pages-liste.ts)
  page: number; // numéro de la page, à partir de 1
  apres: string | null; // curseur de début de cette page, quand l'adresse le porte (lien « Suivante ») ; sinon la mémoire ou un parcours borné le retrouvent
}
export const SEGMENT_DEFAUT: Segment = 'acheteurs';
export const TRI_DEFAUT: Tri = 'depense';

type Parametres = Record<string, string | string[] | undefined>;
const un = (v: string | string[] | undefined): string => (typeof v === 'string' ? v : '');
const CURSEUR = /^[A-Za-z0-9+/=_-]{1,600}$/;

function entier(v: string, [min, max]: readonly [number, number]): number | undefined {
  if (!/^\d{1,9}$/.test(v)) return undefined;
  const n = Number(v);
  return n >= min && n <= max ? n : undefined;
}

// Une valeur hors liste est ignorée (valeur par défaut), jamais transmise : seul ce qui sort d'ici atteint requeteSegment.
export function lireEtatListe(p: Parametres): EtatListe {
  const segment = un(p.segment);
  const tri = un(p.tri);
  const derniere = un(p.derniere);
  const filtres: FiltresSegment = {};
  const cmin = entier(un(p.cmin), BORNES_FILTRES.commandesMin);
  const cnb = entier(un(p.cnb), BORNES_FILTRES.commandesExactes);
  const dmin = entier(un(p.dmin), BORNES_FILTRES.depenseMin);
  if (cmin !== undefined) filtres.commandesMin = cmin;
  if (cnb !== undefined) filtres.commandesExactes = cnb;
  if (dmin !== undefined) filtres.depenseMin = dmin;
  if (Object.hasOwn(PERIODES_DERNIERE, derniere)) filtres.derniere = derniere as PeriodeDerniere;
  const curseur = un(p.apres);
  return {
    segment: (SEGMENTS as readonly string[]).includes(segment) ? (segment as Segment) : SEGMENT_DEFAUT,
    tri: Object.hasOwn(TRIS, tri) ? (tri as Tri) : TRI_DEFAUT,
    inverse: un(p.sens) !== 'asc',
    filtres,
    taille: lireTaille(un(p.taille)),
    page: lirePageNumero(un(p.page)),
    apres: CURSEUR.test(curseur) ? curseur : null,
  };
}

// Retour à la première page : tout changement de segment, de tri, de sens, de filtre ou de taille repart d'en haut, sans curseur.
export const premierePage = (e: EtatListe): EtatListe => ({ ...e, page: 1, apres: null });

// Adresse de la liste pour un état : segment, tri et filtres seulement (jamais un nom, une adresse ni une saisie de recherche).
// Les valeurs par défaut sont omises ; le curseur n'est gardé que s'il est donné.
export function hrefListe(e: EtatListe): string {
  const q = new URLSearchParams();
  if (e.segment !== SEGMENT_DEFAUT) q.set('segment', e.segment);
  if (e.tri !== TRI_DEFAUT) q.set('tri', e.tri);
  if (!e.inverse) q.set('sens', 'asc');
  if (e.filtres.commandesMin !== undefined) q.set('cmin', String(e.filtres.commandesMin));
  if (e.filtres.commandesExactes !== undefined) q.set('cnb', String(e.filtres.commandesExactes));
  if (e.filtres.depenseMin !== undefined) q.set('dmin', String(e.filtres.depenseMin));
  if (e.filtres.derniere !== undefined) q.set('derniere', e.filtres.derniere);
  if (e.taille !== TAILLE_PAGE_DEFAUT) q.set('taille', String(e.taille));
  if (e.page > 1) q.set('page', String(e.page));
  if (e.apres !== null) q.set('apres', e.apres);
  const s = q.toString();
  return s === '' ? '/clients' : `/clients?${s}`;
}

// ---------- comparaison de deux périodes (lot U2) ----------

// Écart en pour cent, une décimale ; période d'avant nulle ou inconnue : null (jamais « +∞ % » ni un chiffre inventé).
export function ecartPourcent(courant: number | null, precedent: number | null): number | null {
  if (courant === null || precedent === null || !Number.isFinite(courant) || !Number.isFinite(precedent) || precedent <= 0) return null;
  return Math.round(((courant - precedent) / precedent) * 1000) / 10;
}

export type VentesLues = Ventes & { partiel: boolean };
export interface ComparaisonVentes {
  commandes: number; // écart en nombre de commandes
  total: number | null; // pour cent
  panier: number | null; // pour cent
}

// null : comparaison impossible (une période partielle, deux devises, un total illisible). Une somme partielle n'est jamais comparée à une
// somme complète : l'écart serait faux sans que rien ne le dise.
export function comparerVentes(courante: VentesLues, precedente: VentesLues): ComparaisonVentes | null {
  if (courante.partiel || precedente.partiel) return null;
  if (courante.total === null || precedente.total === null || courante.devise !== precedente.devise) return null;
  return { commandes: courante.commandes - precedente.commandes, total: ecartPourcent(courante.total, precedente.total), panier: ecartPourcent(courante.panier, precedente.panier) };
}

// ---------- produits vendus (lignes de commande, lot U2) ----------

export interface ProduitVendu { cle: string; titre: string; quantite: number }

// Quantités par produit (titre, casse et espaces de bordure ignorés), les plus vendus d'abord, puis par titre.
export function produitsVendus(lignes: LigneVendue[]): ProduitVendu[] {
  const par = new Map<string, ProduitVendu>();
  for (const l of lignes) {
    const cle = l.titre.trim().toLowerCase();
    const p = par.get(cle);
    if (p) p.quantite += l.quantite;
    else par.set(cle, { cle, titre: l.titre, quantite: l.quantite });
  }
  return [...par.values()].filter((p) => p.quantite > 0).sort((a, b) => b.quantite - a.quantite || a.titre.localeCompare(b.titre, 'fr'));
}

export interface EvolutionProduit { cle: string; titre: string; courante: number; precedente: number; ecart: number }

// Ce qui monte et ce qui baisse, en unités, entre deux périodes. Un produit absent d'une période y compte 0.
export function evolutionProduits(courants: ProduitVendu[], precedents: ProduitVendu[], limite = 5): { monte: EvolutionProduit[]; baisse: EvolutionProduit[] } {
  const tous = new Map<string, EvolutionProduit>();
  for (const p of precedents) tous.set(p.cle, { cle: p.cle, titre: p.titre, courante: 0, precedente: p.quantite, ecart: 0 });
  for (const p of courants) {
    const e = tous.get(p.cle);
    if (e) e.courante = p.quantite;
    else tous.set(p.cle, { cle: p.cle, titre: p.titre, courante: p.quantite, precedente: 0, ecart: 0 });
  }
  const liste = [...tous.values()].map((e) => ({ ...e, ecart: e.courante - e.precedente })).filter((e) => e.ecart !== 0);
  const ordre = (a: EvolutionProduit, b: EvolutionProduit): number => a.titre.localeCompare(b.titre, 'fr');
  return {
    monte: liste.filter((e) => e.ecart > 0).sort((a, b) => b.ecart - a.ecart || ordre(a, b)).slice(0, limite),
    baisse: liste.filter((e) => e.ecart < 0).sort((a, b) => a.ecart - b.ecart || ordre(a, b)).slice(0, limite),
  };
}

// ---------- adresse « Ouvrir dans Shopify » (lot U2) ----------
// Fonction pure : handle de la boutique (SHOPIFY_STORE_HANDLE) et identifiants numériques seulement. Aucune donnée de cliente dans l'adresse
// (ni nom, ni e-mail) ; un identifiant ou un handle hors forme donne null, jamais une adresse « au mieux ». Chemins de l'administration
// pas encore vérifiés dans un navigateur connecté.
export type CibleShopify =
  | { type: 'commande'; id: string } // identifiant numérique de la commande
  | { type: 'commande_numero'; numero: string } // '#15400'
  | { type: 'cliente'; id: string }
  | { type: 'segment'; id?: string } // identifiant numérique du segment créé dans Shopify ; absent : liste des clientes
  | { type: 'shopify_email' };

const HANDLE = /^[a-z0-9][a-z0-9-]{0,60}$/i;
const ID_NUMERIQUE = /^[1-9]\d{0,19}$/;

export function adresseShopify(handle: string, cible: CibleShopify): string | null {
  if (typeof handle !== 'string' || !HANDLE.test(handle)) return null;
  const base = `https://admin.shopify.com/store/${handle}`;
  switch (cible.type) {
    case 'commande':
      return ID_NUMERIQUE.test(cible.id) ? `${base}/orders/${cible.id}` : null;
    case 'commande_numero': {
      const m = /^#?(\d{1,12})$/.exec(typeof cible.numero === 'string' ? cible.numero.trim() : '');
      return m ? `${base}/orders?query=${m[1]}` : null;
    }
    case 'cliente':
      return ID_NUMERIQUE.test(cible.id) ? `${base}/customers/${cible.id}` : null;
    case 'segment':
      if (cible.id === undefined) return `${base}/customers`;
      return ID_NUMERIQUE.test(cible.id) ? `${base}/customers?segment_id=${cible.id}` : null;
    case 'shopify_email':
      return `${base}/apps/shopify-email`;
    default:
      return null;
  }
}

// ---------- Mes chiffres et E-mails clientes, vue de l'équipe (lot U6, docs/ux-equipe.md §3.6 et §3.7) ----------
// Groupes, lecture des paramètres de /emails, comptes des demandes, phrases à nombres, cache court des lectures. Fonctions pures (le cache
// mis à part, qui ne garde qu'en mémoire) : aucune lecture, aucun envoi, rien n'est écrit dans Shopify (l'envoi se fait dans Shopify Email).
// Phrases fixes : lib/vocabulaire-equipe.ts (CHIFFRES_EQUIPE, EMAILS_EQUIPE).

// Un groupe de clientes : un segment de la liste fermée et ses filtres, sous une clé (« pros:plus_90j »). Mêmes conditions que la page
// Clientes (`/clients?segment=…&derniere=…&cnb=…`) : les comptes sont égaux par construction.
export interface Groupe { cle: string; segment: Segment; filtres: FiltresSegment }
const groupe = (segment: Segment, filtres: FiltresSegment = {}, suffixe = ''): Groupe => ({ cle: suffixe === '' ? segment : `${segment}:${suffixe}`, segment, filtres });

// Nouvelles sans 2e achat (§3.6) : première commande il y a moins de 90 jours et une seule commande. `number_of_orders = 1` est documenté
// (opérateur =, entiers seulement : shopify.dev, segment-query-language-reference). Le croisement de la spec (`nouveaux` et `plus_90j`)
// est vide par construction : une première commande de moins de 90 jours ne peut pas être une dernière de plus de 90 jours.
const NOUVELLES_SANS_2E_ACHAT = groupe('nouveaux', { commandesExactes: 1 }, 'une_commande');
const PROS_SANS_COMMANDE_90J = groupe('pros', { derniere: 'plus_90j' }, 'plus_90j');

// Groupes proposés sur /emails : ceux de la page Clientes, puis ceux de « Qui relancer » qui n'y sont pas. La liste est fermée : l'écran ne
// compte jamais un groupe que le choix de l'étape 1 ne pourrait pas montrer.
export const GROUPES_EMAIL: readonly Groupe[] = [...SEGMENTS.map((s) => groupe(s)), NOUVELLES_SANS_2E_ACHAT, PROS_SANS_COMMANDE_90J];
export const QUI_RELANCER: readonly Groupe[] = [GROUPES_EMAIL.find((g) => g.cle === 'a_risque')!, NOUVELLES_SANS_2E_ACHAT, PROS_SANS_COMMANDE_90J];

// Paramètres de /emails : `groupe` est une clé de GROUPES_EMAIL (« pros:plus_90j » venu du formulaire), ou un segment suivi de `derniere`
// (anciens liens « ?groupe=pros&derniere=plus_90j »). Absent : null. Hors liste : null aussi, et groupeRefuse le dit pour que l'écran l'écrive ;
// jamais un groupe voisin ni « Toutes » par défaut.
export function lireGroupe(p: Parametres): Groupe | null {
  const v = p.groupe;
  if (typeof v !== 'string' || v === '') return null;
  const derniere = un(p.derniere);
  const cle = derniere === '' ? v : `${v}:${derniere}`;
  return GROUPES_EMAIL.find((g) => g.cle === cle) ?? null;
}
export const groupeRefuse = (p: Parametres): boolean => p.groupe !== undefined && p.groupe !== '' && lireGroupe(p) === null;

export const hrefEmails = (g: Groupe): string => `/emails?${new URLSearchParams({ groupe: g.cle }).toString()}`;
export const hrefClientesDuGroupe = (g: Groupe): string => hrefListe({ ...lireEtatListe({}), segment: g.segment, filtres: g.filtres });

// Nom du groupe pour l'équipe : « À relancer », « Nouvelles sans 2e achat », « Pros sans commande depuis 90 jours ».
export function nomGroupe(g: Groupe): string {
  const titre = SEGMENTS_EQUIPE[g.segment]?.titre ?? g.segment;
  if (g.filtres.commandesExactes === 1) return `${titre} ${GROUPE_UNE_COMMANDE.nom}`;
  return g.filtres.derniere === undefined ? titre : `${titre} ${DERNIERE_COMMANDE_GROUPE[g.filtres.derniere] ?? ''}`.trim();
}

// Définition affichée à côté du nom : celle du segment, et « une seule commande » quand le groupe l'ajoute.
export function definitionGroupe(g: Groupe): string {
  const d = SEGMENTS_EQUIPE[g.segment]?.definition ?? '';
  return g.filtres.commandesExactes === 1 ? `${d}, ${GROUPE_UNE_COMMANDE.definition}` : d;
}

// --- Demandes SAV de la période ---

// Une demande par dossier ouvert, catégorie et sujet de sa première décision hors rejeu (store/tableau.ts, categorieEnBase).
export interface LigneDemande { ouvertLe: Date; categorie: string; intention: string | null; sous?: SousCategorieLue | null }
// Pas des demandes SAV : spams, notifications et listes (automatique), prospects, messages sans demande.
export const CATEGORIES_HORS_DEMANDE: readonly string[] = ['spam', 'automatique', 'prospect', 'sans_demande'];

// Demandes des `jours` derniers jours et des `jours` d'avant. La période d'avant n'est comparée que si le service tournait déjà à son début
// (premier passage au plus tard ce jour-là) : sinon `precedente` vaut null, l'écran dit « pas de comparaison possible ».
export function compterDemandes(lignes: readonly LigneDemande[], maintenant: Date, premierPassage: Date | null, jours = 30): { courante: number; precedente: number | null; intentions: (string | null)[]; sous: (SousCategorieLue | null)[] } {
  const fin = maintenant.getTime();
  const milieu = fin - jours * JOUR_MS;
  const debut = fin - 2 * jours * JOUR_MS;
  const sav = lignes.filter((l) => !CATEGORIES_HORS_DEMANDE.includes(l.categorie) && l.ouvertLe.getTime() >= debut && l.ouvertLe.getTime() < fin);
  const courantes = sav.filter((l) => l.ouvertLe.getTime() >= milieu);
  const comparable = premierPassage !== null && premierPassage.getTime() <= debut;
  return { courante: courantes.length, precedente: comparable ? sav.length - courantes.length : null, intentions: courantes.map((l) => l.intention), sous: courantes.map((l) => l.sous ?? null) };
}

// --- Cache court des lectures de Mes chiffres ---

// Une lecture réussie sert `dureeMs` (mémoire du processus, jamais sur disque) ; un échec ou une exception ne sont pas gardés ; deux appels
// simultanés partagent la même lecture. La clé est choisie par l'appelant : jamais une variable d'environnement ni un jeton.
export function cacheCourt(dureeMs: number, horloge: () => number = Date.now) {
  const memoire = new Map<string, { jusqua: number; valeur: Promise<{ etat: string }> }>();
  return <T extends { etat: string }>(cle: string, lire: () => Promise<T>): Promise<T> => {
    const t = horloge();
    const e = memoire.get(cle);
    if (e !== undefined && e.jusqua > t) return e.valeur as Promise<T>;
    const valeur = lire();
    memoire.set(cle, { jusqua: t + dureeMs, valeur });
    const oublier = (): void => { if (memoire.get(cle)?.valeur === valeur) memoire.delete(cle); };
    valeur.then((l) => { if (l.etat !== 'ok') oublier(); }, oublier);
    return valeur;
  };
}

// Cache commun aux pages qui lisent les mêmes chiffres bon marché de Shopify (Mes chiffres, onglets de Clientes) : comptes de segments,
// consentement, classements, nombre de commandes. Cinq minutes, échecs non gardés. Sur globalThis (Next charge ce module par bundle).
const memoireShopify = globalThis as typeof globalThis & { __lectureCourteShopify?: ReturnType<typeof cacheCourt> };
export const lectureCourteShopify = (memoireShopify.__lectureCourteShopify ??= cacheCourt(5 * 60_000));

// --- Nombres en mots ---

const fr = new Intl.NumberFormat('fr-FR');
export const nombre = (n: number): string => fr.format(n);

// Écart en pour cent : une seule règle pour Aujourd'hui et Mes chiffres (même chiffre, même forme). Arrondi à l'entier, ,5 loin de zéro ;
// « 8 % » avec l'espace fine insécable, sans signe (la phrase dit « de plus », « de moins », « avance », « retard »).
export const arrondiPourcent = (x: number): number => (x === 0 ? 0 : Math.sign(x) * Math.round(Math.abs(x)));
export const pourcent = (x: number): string => `${fr.format(Math.abs(arrondiPourcent(x)))}\u202f%`;

// Montant en centimes, à l'euro près (« 18 400 € ») : un chiffre de pilotage, pas une facture. Devise inconnue d'Intl : montant et code.
export function euros(centimes: number, devise: string): string {
  try {
    return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: devise, maximumFractionDigits: 0 }).format(Math.round(centimes / 100));
  } catch {
    return `${fr.format(Math.round(centimes / 100))} ${devise}`;
  }
}

// Écart signé : « +22 % », « −8 % », « +15 », « 0 ». null : aucune comparaison.
// Moins typographique (U+2212). En pour cent, le chiffre de `pourcent`.
export function ecartEnMots(ecart: number | null, unite: '%' | '' = ''): string | null {
  if (ecart === null || !Number.isFinite(ecart)) return null;
  const a = arrondiPourcent(ecart);
  const s = a > 0 ? '+' : a < 0 ? '−' : '';
  return unite === '%' ? `${s}${pourcent(a)}` : `${s}${nombre(Math.abs(a))}`;
}

export const clientes = (n: number): string => (n === 0 ? 'aucune cliente' : `${nombre(n)} cliente${n > 1 ? 's' : ''}`);

// Ce qui monte, ce qui baisse : les deux quantités, puis l'écart entre parenthèses (« 8 vendus, contre 15 (−7) »).
export const phraseEvolution = (e: { courante: number; precedente: number; ecart: number }): string =>
  `${nombre(e.courante)} vendu${e.courante > 1 ? 's' : ''}, contre ${nombre(e.precedente)} (${ecartEnMots(e.ecart)})`;

// Phrase d'ouverture de Mes chiffres. Une période partielle ou deux devises : pas de comparaison, la somme seule (« au moins » si partielle).
// `jusquau` (« 12 novembre ») : l'agrégat s'arrête à ce jour, la phrase le dit au lieu de « ces 30 derniers jours ».
export function phraseVentes(courante: VentesLues, precedente: VentesLues | null, jusquau?: string): string {
  const periode = jusquau === undefined ? null : `30\u00a0jours jusqu’au ${jusquau}`;
  if (courante.total === null || courante.devise === null) return `Je n’arrive pas à additionner les ventes de ${periode === null ? 'ces 30 jours' : `ces ${periode}`} : une commande a un montant illisible ou une autre devise.`;
  const c = precedente === null ? null : comparerVentes(courante, precedente);
  const montant = euros(courante.total, courante.devise);
  if (c === null || c.total === null) {
    const titre = periode === null ? 'Ventes des 30 derniers jours' : `Ventes des ${periode}`;
    return courante.partiel ? `${titre} : au moins ${montant}, calcul partiel.` : `${titre} : ${montant}.`;
  }
  const arrondi = arrondiPourcent(c.total);
  const debut = periode === null ? 'Ces 30 derniers jours' : `Sur les ${periode}`;
  if (arrondi === 0) return `${debut}, vos ventes sont au même niveau que les 30 jours d’avant : ${montant}.`;
  return `${debut}, vos ventes sont en ${arrondi > 0 ? 'avance' : 'retard'} de ${pourcent(arrondi)} sur les 30 jours d’avant.`;
}

// Qui recevra l'e-mail (étape 2) : les abonnées, et ce que Shopify fait des autres. Groupe vide : null (l'écran dit « groupe vide »).
export function phraseConsentement(c: { total: number; abonnees: number; nonAbonnees: number }): string | null {
  if (c.total === 0) return null;
  if (c.abonnees === 0) return c.total === 1 ? 'Elle n’accepte pas les e-mails : Shopify n’enverrait rien.' : `Aucune des ${nombre(c.total)} n’accepte les e-mails : Shopify n’enverrait rien.`;
  if (c.nonAbonnees === 0) return c.total === 1 ? 'Elle accepte les e-mails.' : `Les ${nombre(c.total)} acceptent les e-mails.`;
  const oui = `${nombre(c.abonnees)} ${c.abonnees > 1 ? 'acceptent' : 'accepte'} les e-mails.`;
  const non = c.nonAbonnees === 1 ? 'Shopify ne l’enverra pas à la cliente qui les refuse.' : `Shopify ne l’enverra pas aux ${nombre(c.nonAbonnees)} autres.`;
  return `${oui} ${non}`;
}

// Pourquoi elles écrivent : demandes par sujet (liste fermée de vocabulaire-equipe.ts, SUJETS). Intention absente ou hors liste : « Autre », détaillé
// par la sous-catégorie quand elle existe (« Démarchage commercial », « Partenariat », « Répondu dans Gmail avant ma lecture »…, `sous` en parallèle
// de `intentions`). Les plus fréquents d'abord, « Autre » (sans détail) toujours en dernier.
export function demandesParSujet(intentions: readonly (string | null)[], sous: readonly (SousCategorieLue | null)[] = []): { sujet: string; n: number }[] {
  const AUTRE = 'Autre';
  const par = new Map<string, number>();
  intentions.forEach((i, k) => {
    const base = i !== null && Object.hasOwn(SUJETS, i) ? SUJETS[i as keyof typeof SUJETS] : AUTRE;
    const sujet = sujetAffine(base, sous[k]);
    par.set(sujet, (par.get(sujet) ?? 0) + 1);
  });
  return [...par.entries()].map(([sujet, n]) => ({ sujet, n }))
    .sort((a, b) => Number(a.sujet === AUTRE) - Number(b.sujet === AUTRE) || b.n - a.n || a.sujet.localeCompare(b.sujet, 'fr'));
}

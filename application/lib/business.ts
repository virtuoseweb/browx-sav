// CRM business (lot L17) : calculs purs sur ce que Shopify rend en direct (panier moyen, cadence, prochaine commande, taux de SAV,
// ventes d'une période) et lecture des paramètres de la liste des clients (segment, tri, filtres) en liste blanche. Aucun appel, aucune
// base : testé par lib/business.spec.ts. Montants calculés en centimes (jamais en flottants additionnés).
import { enCentimes } from '../../core/montant.ts';
import { BORNES_FILTRES, BORNES_FILTRE_PRODUIT, PERIODES_DERNIERE, SEGMENTS, TRIS } from '../../connectors/shopify.ts';
import type { CommandeLegere, FiltresSegment, LigneVendue, PeriodeDerniere, Segment, Tri } from '../../connectors/shopify.ts';
import { TAILLE_PAGE_DEFAUT, lirePageNumero, lireTaille } from './pages-liste.ts';
import { DERNIERE_COMMANDE_GROUPE, GROUPES_EMAIL_EQUIPE, GROUPE_UNE_COMMANDE, SEGMENTS_EQUIPE } from './vocabulaire-equipe.ts';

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
  | { type: 'brouillon'; id: string } // identifiant numérique d'une commande provisoire
  | { type: 'cliente'; id: string }
  | { type: 'segment'; id?: string } // identifiant numérique du segment créé dans Shopify ; absent : liste des clientes
  | { type: 'shopify_email' };

const HANDLE = /^[a-z0-9][a-z0-9-]{0,60}$/i;
const ID_NUMERIQUE = /^[1-9]\d{0,19}$/;

// Lien d'un bouton « Commande #… dans Shopify » : route de l'application qui ouvre la page de la commande (app/api/commande-shopify) ; null sans boutique réglée.
export const lienCommandeShopify = (handle: string, numero: string): string | null =>
  adresseShopify(handle, { type: 'commande_numero', numero }) === null ? null : `/api/commande-shopify?numero=${encodeURIComponent(numero.trim())}`;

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
    case 'brouillon': // commande provisoire (RENVOI-ARTICLES-1228)
      return ID_NUMERIQUE.test(cible.id) ? `${base}/draft_orders/${cible.id}` : null;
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

// Groupes du chantier « Mes chiffres » (lot P). Les définitions de `derniere` viennent de PERIODES_DERNIERE (connecteur) : le ShopifyQL reste
// composé par requeteSegment, jamais écrit ici. Chaque groupe garde sa définition sans `abonneesEmail` : le compte des abonnées l'ajoute
// (lireConsentementSegment), et l'envoi se fait dans Shopify Email.
const FIDELES_QUI_RALENTISSENT = groupe('acheteurs', { commandesMin: 2, derniere: 'entre_60j_180j' }, 'ralentissent');
const FORTES_VALEURS_EN_SOMMEIL = groupe('grands_comptes', { commandesMin: 2, derniere: 'plus_90j' }, 'sommeil');
const UNE_COMMANDE_3_A_12_MOIS = groupe('acheteurs', { commandesExactes: 1, derniere: 'entre_90j_365j' }, 'une_commande_3_12_mois');
const FIDELES_ACTIVES = groupe('fideles', { derniere: 'moins_90j' }, 'actives');

// Groupes proposés sur /emails : ceux de la page Clientes, puis ceux de « Qui relancer » qui n'y sont pas, puis ceux du lot P. La liste est
// fermée : l'écran ne compte jamais un groupe que le choix de l'étape 1 ne pourrait pas montrer.
export const GROUPES_EMAIL: readonly Groupe[] = [
  ...SEGMENTS.map((s) => groupe(s)), NOUVELLES_SANS_2E_ACHAT, PROS_SANS_COMMANDE_90J,
  FIDELES_QUI_RALENTISSENT, FORTES_VALEURS_EN_SOMMEIL, UNE_COMMANDE_3_A_12_MOIS, FIDELES_ACTIVES,
];
const groupeDeListe = (cle: string): Groupe => GROUPES_EMAIL.find((g) => g.cle === cle)!;

export type ButGroupe = 'relancer' | 'retenir' | 'remercier';
export type Proposition =
  | { type: 'groupe'; cle: string; groupe: Groupe; but: ButGroupe }
  | { type: 'produit'; cle: 'reachat_produit'; but: 'relancer' } // paramétrée : un produit et deux bornes en jours
  | { type: 'compte'; cle: 'paniers_abandonnes'; but: 'relancer' }; // compte seul : aucune règle, aucun lien Shopify
const proposer = (cle: string, but: ButGroupe): Proposition => ({ type: 'groupe', cle, groupe: groupeDeListe(cle), but });
export const PROPOSITIONS_EMAIL: readonly Proposition[] = [
  { type: 'groupe', cle: 'a_risque', groupe: groupeDeListe('a_risque'), but: 'relancer' },
  proposer(FIDELES_QUI_RALENTISSENT.cle, 'retenir'),
  proposer(FORTES_VALEURS_EN_SOMMEIL.cle, 'relancer'),
  proposer(UNE_COMMANDE_3_A_12_MOIS.cle, 'relancer'),
  proposer(NOUVELLES_SANS_2E_ACHAT.cle, 'retenir'),
  proposer(PROS_SANS_COMMANDE_90J.cle, 'relancer'),
  proposer(FIDELES_ACTIVES.cle, 'remercier'),
  { type: 'produit', cle: 'reachat_produit', but: 'relancer' },
  { type: 'compte', cle: 'paniers_abandonnes', but: 'relancer' },
];
// Si deux groupes se recoupent : retenir avant relancer avant remercier (un nombre plus petit passe d'abord).
export const PRIORITE_BUT: Record<ButGroupe, number> = { retenir: 0, relancer: 1, remercier: 2 };

// « Qui relancer » de /business et de /business/relances : les sept groupes des propositions, dans leur ordre (À relancer en premier). Les conditions
// ShopifyQL des groupes 2, 3, 4 et 7 ont passé la sonde de comptage (arbitrage de la vague 2) ; chaque groupe est compté deux fois (total et abonnées),
// gardé cinq minutes en mémoire (lectureCourteShopify) : l'index et la page des relances partagent les mêmes lectures.
export const QUI_RELANCER: readonly Groupe[] = PROPOSITIONS_EMAIL.flatMap((p) => (p.type === 'groupe' ? [p.groupe] : []));

export type GroupeProduit = Groupe & { filtres: FiltresSegment & { produit: NonNullable<FiltresSegment['produit']> } };
export const estGroupeProduit = (g: Groupe): g is GroupeProduit => g.filtres.produit !== undefined;
export const CLE_REACHAT_PRODUIT = 'reachat_produit';

const NOMBRE_ENTIER = /^[1-9]\d{0,14}$/;
const JOURS_ENTIER = /^[1-9]\d{0,3}$/;
const [ID_MIN, ID_MAX] = BORNES_FILTRE_PRODUIT.id;
const [JOURS_MIN, JOURS_MAX] = BORNES_FILTRE_PRODUIT.jours;

// Réachat d'un produit : l'identifiant et les deux bornes sont des entiers bornés, rien d'autre n'entre dans le ShopifyQL.
function groupeReachat(id: number, depuisJours: number, jusquaJours: number): Groupe | null {
  if (!Number.isInteger(id) || id < ID_MIN || id > ID_MAX) return null;
  for (const j of [depuisJours, jusquaJours]) if (!Number.isInteger(j) || j < JOURS_MIN || j > JOURS_MAX) return null;
  if (depuisJours < jusquaJours) return null;
  return { cle: CLE_REACHAT_PRODUIT, segment: 'acheteurs', filtres: { produit: { id, depuisJours, jusquaJours } } };
}

// Bornes du groupe de réachat tirées du délai médian de réachat : de 1,5 fois à 0,8 fois ce délai avant aujourd'hui, arrondies, dans les limites.
export function groupeReachatProduit(produitId: number, delaiMedianJours: number | null): Groupe | null {
  if (delaiMedianJours === null || !Number.isFinite(delaiMedianJours) || delaiMedianJours <= 0) return null;
  if (Math.round(delaiMedianJours * 0.8) > JOURS_MAX) return null; // fenêtre hors des 1 095 jours que Shopify accepte : pas de groupe
  const borne = (x: number): number => Math.min(JOURS_MAX, Math.max(JOURS_MIN, Math.round(x)));
  return groupeReachat(produitId, borne(delaiMedianJours * 1.5), borne(delaiMedianJours * 0.8));
}

// Paramètres de /emails : `groupe` est une clé de GROUPES_EMAIL (« pros:plus_90j » venu du formulaire), ou un segment suivi de `derniere`
// (anciens liens « ?groupe=pros&derniere=plus_90j »), ou `reachat_produit` avec `produit`, `depuis` et `jusqua`. Absent : null. Hors liste :
// null aussi, et groupeRefuse le dit pour que l'écran l'écrive ; jamais un groupe voisin ni « Toutes » par défaut.
export function lireGroupe(p: Parametres): Groupe | null {
  const v = p.groupe;
  if (typeof v !== 'string' || v === '') return null;
  if (v === CLE_REACHAT_PRODUIT) {
    const [produit, depuis, jusqua] = [un(p.produit), un(p.depuis), un(p.jusqua)];
    if (!NOMBRE_ENTIER.test(produit) || !JOURS_ENTIER.test(depuis) || !JOURS_ENTIER.test(jusqua)) return null;
    return groupeReachat(Number(produit), Number(depuis), Number(jusqua));
  }
  const derniere = un(p.derniere);
  const cle = derniere === '' ? v : `${v}:${derniere}`;
  return GROUPES_EMAIL.find((g) => g.cle === cle) ?? null;
}
export const groupeRefuse = (p: Parametres): boolean => p.groupe !== undefined && p.groupe !== '' && lireGroupe(p) === null;

export function hrefEmails(g: Groupe): string {
  const q = new URLSearchParams({ groupe: g.cle });
  if (g.filtres.produit !== undefined) {
    q.set('produit', String(g.filtres.produit.id));
    q.set('depuis', String(g.filtres.produit.depuisJours));
    q.set('jusqua', String(g.filtres.produit.jusquaJours));
  }
  return `/emails?${q.toString()}`;
}
// Page Clientes : le groupe de réachat n'a pas de lien (la page ne sait pas filtrer par produit) ; un appelant qui reçoit un `Groupe` de
// lireGroupe teste d'abord estGroupeProduit. Le type garde la forme d'avant (une adresse) pour tous les autres groupes.
export function hrefClientesDuGroupe(g: GroupeProduit): null;
export function hrefClientesDuGroupe(g: Groupe): string;
export function hrefClientesDuGroupe(g: Groupe): string | null {
  if (estGroupeProduit(g)) return null;
  return hrefListe({ ...lireEtatListe({}), segment: g.segment, filtres: g.filtres });
}

// Le groupe d'e-mail que la liste montre, s'il y en a un : même segment et mêmes filtres (nombre de commandes, montant, dernière commande), rien
// de plus ni de moins. Sert à intituler la section de Clientes et à transmettre le groupe complet à « Préparer un e-mail ».
const FILTRES_DU_GROUPE = ['commandesMin', 'commandesExactes', 'depenseMin', 'derniere'] as const;
export function groupeDeEtat(e: EtatListe): Groupe | null {
  return GROUPES_EMAIL.find((g) => g.segment === e.segment && FILTRES_DU_GROUPE.every((k) => g.filtres[k] === e.filtres[k])) ?? null;
}
// « Préparer un e-mail » (écart 1 de la vague 8, docs/decisions-delegation.md) : le groupe que la liste montre ; sans groupe qui corresponde,
// l'onglet entier (`sansFiltres`, que l'écran dit sous le bouton), jamais un groupe voisin et jamais de bouton retiré.
export function hrefPreparerEmail(e: EtatListe): { href: string; sansFiltres: boolean } {
  const g = groupeDeEtat(e);
  return g !== null ? { href: hrefEmails(g), sansFiltres: false } : { href: hrefEmails(groupeDeListe(e.segment)), sansFiltres: true };
}

// Nom du groupe pour l'équipe : « À relancer », « Nouvelles sans 2e achat », « Pros sans commande depuis 90 jours ».
export function nomGroupe(g: Groupe): string {
  const propre = GROUPES_EMAIL_EQUIPE[g.cle];
  if (propre !== undefined) return propre.nom;
  const titre = SEGMENTS_EQUIPE[g.segment]?.titre ?? g.segment;
  if (g.filtres.commandesExactes === 1) return `${titre} ${GROUPE_UNE_COMMANDE.nom}`;
  return g.filtres.derniere === undefined ? titre : `${titre} ${DERNIERE_COMMANDE_GROUPE[g.filtres.derniere] ?? ''}`.trim();
}

// Définition affichée à côté du nom : celle du groupe quand il a la sienne, sinon celle du segment, et « une seule commande » quand le groupe l'ajoute.
export function definitionGroupe(g: Groupe): string {
  const propre = GROUPES_EMAIL_EQUIPE[g.cle];
  if (propre !== undefined) return propre.definition;
  const d = SEGMENTS_EQUIPE[g.segment]?.definition ?? '';
  return g.filtres.commandesExactes === 1 ? `${d}, ${GROUPE_UNE_COMMANDE.definition}` : d;
}

// Deux groupes peuvent-ils compter la même cliente ? Chaque groupe se réduit à trois choses indépendantes de l'argent et de l'étiquette : le nombre de
// commandes, l'ancienneté de la dernière (en jours, bornes comprises : `last_order_date < -90d` veut dire 91 jours ou plus) et, pour les
// Nouvelles, une première commande de moins de 90 jours (donc une dernière de 90 jours au plus). Le montant dépensé et l'étiquette pro peuvent
// toujours se combiner avec le reste. Lu dans les définitions, jamais dans une liste écrite à la main.
const NOMBRE_DU_SEGMENT: Record<Segment, [number, number]> = { acheteurs: [1, Infinity], fideles: [3, Infinity], grands_comptes: [1, Infinity], a_risque: [2, Infinity], nouveaux: [1, Infinity], pros: [1, Infinity] };
const AGE_DE_LA_DERNIERE: Record<PeriodeDerniere, [number, number]> = {
  moins_30j: [0, 30], moins_90j: [0, 90], moins_365j: [0, 365], plus_90j: [91, Infinity], plus_180j: [181, Infinity], plus_365j: [366, Infinity],
  entre_60j_180j: [61, 180], entre_90j_365j: [91, 365],
};
const AGE_DU_SEGMENT: Partial<Record<Segment, [number, number]>> = { fideles: [0, 365], a_risque: [181, Infinity], nouveaux: [0, 90] };
const croiser = (a: [number, number], b: [number, number]): [number, number] => [Math.max(a[0], b[0]), Math.min(a[1], b[1])];
function formeDuGroupe(g: Groupe): { nombre: [number, number]; age: [number, number] } {
  let nombre = NOMBRE_DU_SEGMENT[g.segment];
  if (g.filtres.commandesMin !== undefined) nombre = croiser(nombre, [g.filtres.commandesMin, Infinity]);
  if (g.filtres.commandesExactes !== undefined) nombre = croiser(nombre, [g.filtres.commandesExactes, g.filtres.commandesExactes]);
  let age: [number, number] = AGE_DU_SEGMENT[g.segment] ?? [0, Infinity];
  if (g.filtres.derniere !== undefined) age = croiser(age, AGE_DE_LA_DERNIERE[g.filtres.derniere]);
  return { nombre, age };
}
export function groupesPeuventSeRecouper(a: Groupe, b: Groupe): boolean {
  const x = formeDuGroupe(a); const y = formeDuGroupe(b);
  const [n0, n1] = croiser(x.nombre, y.nombre);
  const [d0, d1] = croiser(x.age, y.age);
  return n0 <= n1 && d0 <= d1;
}

// --- Cache court des lectures de Mes chiffres ---

// Une lecture réussie sert `dureeMs` (mémoire du processus, jamais sur disque) ; un échec ou une exception ne sont pas gardés ; deux appels
// simultanés partagent la même lecture. La clé est choisie par l'appelant : jamais une variable d'environnement ni un jeton.
export function cacheCourt(dureeMs: number, horloge: () => number = Date.now) {
  const memoire = new Map<string, { jusqua: number; valeur: Promise<{ etat: string }> }>();
  const lireCache = <T extends { etat: string }>(cle: string, lire: () => Promise<T>): Promise<T> => {
    const t = horloge();
    const e = memoire.get(cle);
    if (e !== undefined && e.jusqua > t) return e.valeur as Promise<T>;
    const valeur = lire();
    memoire.set(cle, { jusqua: t + dureeMs, valeur });
    const oublier = (): void => { if (memoire.get(cle)?.valeur === valeur) memoire.delete(cle); };
    valeur.then((l) => { if (l.etat !== 'ok') oublier(); }, oublier);
    return valeur;
  };
  // « Actualiser » : tout oublier, la lecture suivante repart du prestataire.
  return Object.assign(lireCache, { vider: (): void => memoire.clear() });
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


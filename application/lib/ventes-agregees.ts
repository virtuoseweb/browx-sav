// Ventes et produits de Mes chiffres, Aujourd'hui et de l'agent SAV : UNE seule fonction pour les trois écrans, donc le même chiffre partout (lot ventes-produits).
// Elle lit l'agrégat quotidien en base (store/ventes.ts : deux requêtes, rapide) quand il couvre les 60 jours sans jour à refaire. Sinon, et tant que l'agrégat est
// vide, elle retombe sur la lecture directe de lecture-directe.ts, bornée à 5 s et parfois partielle : le repli est annoncé comme tel (source `direct`).
// Fonctions pures pour le choix et les phrases (testées par lib/ventes-agregees.spec.ts) ; seule lireAgregatEquipe touche la base. Pas de `server-only` : testé par node --test.
import { partiesParis } from '../../core/route/calendrier.ts';
import type { Db } from '../../store/db.ts';
import { lireAgregat } from '../../store/ventes.ts';
import type { AgregatVentes, LectureAgregat } from '../../store/ventes.ts';
import { comparerVentes, euros, evolutionProduits, panierMoyen } from './business.ts';
import type { ProduitVendu } from './business.ts';
import { JOURS_VENTES, PRODUITS_AFFICHES, lireProduitsComparees, lireVentesComparees } from './lecture-directe.ts';
import type { Lecture, Options, ProduitsComparees, VentesComparees, VentesPeriode } from './lecture-directe.ts';
import type { Role } from './role.ts';
import { AUJOURDHUI, CHIFFRES_EQUIPE } from './vocabulaire-equipe.ts';

export type SourceVentes = 'agregat' | 'direct';

// Ce que la page sait de l'agrégat, pour dire jusqu'à quand les chiffres vont et quand ils ont été mis à jour.
export interface FraicheurVentes {
  source: SourceVentes;
  jusquau: string | null; // dernier jour des 30 jours (AAAA-MM-JJ, Paris) ; nul en repli
  majLe: Date | null; // instant jusqu'où l'agrégat est à jour (curseur de l'agrégat) ; nul en repli
  joursARefaire: number; // toute la table : détails techniques
  rembourseCentimes: { courante: number | null; precedente: number | null } | null; // détails techniques, TTC avant remboursements montré ailleurs
  calculeLe: Date | null;
  raisonRepli: string | null; // détails techniques : pourquoi l'agrégat n'a pas servi
}
export type VentesEquipe = VentesComparees & { fraicheur: FraicheurVentes };
export type ProduitsEquipe = ProduitsComparees & { fraicheur: FraicheurVentes };

const periode = (a: AgregatVentes, c: AgregatVentes['courante']): VentesPeriode => ({
  commandes: c.commandes, annulees: c.annulees, total: c.totalCentimes, devise: c.devise, panier: panierMoyen(c.totalCentimes, c.commandes), jours: JOURS_VENTES, partiel: false,
});

export function fraicheurAgregat(a: AgregatVentes): FraicheurVentes {
  return {
    // Un jour calculé puis marqué à refaire garde ses chiffres : ils datent de son dernier calcul, plus ancien que le curseur. C'est cette date que l'équipe lit.
    source: 'agregat', jusquau: a.jusquau, majLe: a.aRefaireDepuis !== null && a.aRefaireDepuis.getTime() < a.majLe.getTime() ? a.aRefaireDepuis : a.majLe, joursARefaire: a.joursARefaire, calculeLe: a.calculeLe, raisonRepli: null,
    rembourseCentimes: { courante: a.courante.rembourseCentimes, precedente: a.precedente.rembourseCentimes },
  };
}

export const fraicheurRepli = (raison: string | null, joursARefaire = 0): FraicheurVentes =>
  ({ source: 'direct', jusquau: null, majLe: null, joursARefaire, calculeLe: null, rembourseCentimes: null, raisonRepli: raison });

// Les mêmes formes que la lecture directe, pour que les trois écrans changent le moins possible. Jamais partiel : l'agrégat ne sert que complet.
export function ventesDeLAgregat(a: AgregatVentes): VentesEquipe {
  const courante = periode(a, a.courante);
  const precedente = periode(a, a.precedente);
  return { courante, precedente, comparaison: comparerVentes(courante, precedente), fraicheur: fraicheurAgregat(a) };
}

const enProduit = (p: { cle: string; titre: string; quantite: number }): ProduitVendu => ({ cle: p.cle, titre: p.titre, quantite: p.quantite });

export function produitsDeLAgregat(a: AgregatVentes): ProduitsEquipe {
  const [c, p] = [a.produits.courante.map(enProduit), a.produits.precedente.map(enProduit)];
  return {
    courante: { produits: c.slice(0, PRODUITS_AFFICHES), commandes: a.courante.commandes, tronquees: 0, partiel: false },
    precedente: { produits: p.slice(0, PRODUITS_AFFICHES), commandes: a.precedente.commandes, tronquees: 0, partiel: false },
    evolution: evolutionProduits(c, p),
    cout: null,
    fraicheur: fraicheurAgregat(a),
  };
}

const RAISONS: Record<string, string> = { vide: 'agrégat vide', jours_manquants: 'jours manquants', a_refaire: 'jours à refaire', erreur: 'lecture de l’agrégat en échec' };

// Lit l'agrégat ; une base illisible (table absente avant la migration, panne) n'est pas une panne de l'écran : repli annoncé.
export async function lireAgregatEquipe(db: Db): Promise<LectureAgregat | null> {
  try {
    return await lireAgregat(db);
  } catch {
    return null;
  }
}

const detailRepli = (l: LectureAgregat | null): { raison: string; aRefaire: number } =>
  l === null ? { raison: RAISONS.erreur!, aRefaire: 0 } : l.ok ? { raison: '', aRefaire: 0 } : { raison: RAISONS[l.raison] ?? l.raison, aRefaire: l.joursARefaire };

// Ventes des deux périodes : l'agrégat s'il est complet, sinon la lecture directe annoncée comme repli.
export async function ventesEquipe(agregat: LectureAgregat | null, env: Record<string, string | undefined>, maintenant: Date, o: Options & { budgetMs?: number } = {}): Promise<Lecture<VentesEquipe>> {
  if (agregat?.ok) return { etat: 'ok', valeur: ventesDeLAgregat(agregat.agregat) };
  const d = detailRepli(agregat);
  const l = await lireVentesComparees(env, maintenant, o);
  return l.etat === 'ok' ? { etat: 'ok', valeur: { ...l.valeur, fraicheur: fraicheurRepli(d.raison, d.aRefaire) } } : l;
}

export async function produitsEquipe(agregat: LectureAgregat | null, env: Record<string, string | undefined>, maintenant: Date, o: Options & { budgetMs?: number } = {}): Promise<Lecture<ProduitsEquipe>> {
  if (agregat?.ok) return { etat: 'ok', valeur: produitsDeLAgregat(agregat.agregat) };
  const d = detailRepli(agregat);
  const l = await lireProduitsComparees(env, maintenant, o);
  return l.etat === 'ok' ? { etat: 'ok', valeur: { ...l.valeur, fraicheur: fraicheurRepli(d.raison, d.aRefaire) } } : l;
}

// La fonction commune de Aujourd'hui et de l'agent SAV (une lecture d'agrégat, puis repli éventuel).
export async function lireVentesEquipe(env: Record<string, string | undefined>, db: Db, maintenant: Date, o: Options & { budgetMs?: number } = {}): Promise<Lecture<VentesEquipe>> {
  return ventesEquipe(await lireAgregatEquipe(db), env, maintenant, o);
}

// ---------- phrases pour l'équipe (typographie française : espaces insécables, « 1er », sans tiret cadratin) ----------

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const NBSP = ' ';

// « 14 novembre », « 1er décembre » (jour civil AAAA-MM-JJ, sans fuseau : c'est déjà le jour de Paris).
export function jourEnMots(jour: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(jour);
  if (m === null) throw new Error(`jour illisible : ${jour}`);
  const j = Number(m[3]);
  return `${j === 1 ? '1er' : j}${NBSP}${MOIS[Number(m[2]) - 1]}`;
}

// « 15 novembre à 16 h 07 » (heure de Paris).
export function instantEnMots(instant: Date): string {
  const p = partiesParis(instant);
  return `${jourEnMots(`${p.annee}-${String(p.mois).padStart(2, '0')}-${String(p.jour).padStart(2, '0')}`)} à ${p.heure}${NBSP}h${NBSP}${String(p.minute).padStart(2, '0')}`;
}

export const PHRASES_VENTES = {
  repli: 'Chiffres lus en direct dans Shopify : ils peuvent être incomplets.',
  periode: (jusquau: string): string => `30${NBSP}jours, jusqu’au ${jourEnMots(jusquau)}`,
  aJour: (majLe: Date): string => `Chiffres à jour au ${instantEnMots(majLe)}.`,
} as const;

// « 12 novembre » : le dernier jour couvert par l'agrégat ; nul en repli (la lecture directe va jusqu'à maintenant).
export const jusquauEnMots = (f: FraicheurVentes): string | null => (f.source === 'agregat' && f.jusquau !== null ? jourEnMots(f.jusquau) : null);

// En-tête de Mes chiffres : la même période que la ligne de fraîcheur. Repli ou lecture absente : « 30 derniers jours » (la lecture directe va jusqu'à maintenant).
export const periodeChiffres = (f: FraicheurVentes | null): string => (f !== null && f.source === 'agregat' && f.jusquau !== null ? PHRASES_VENTES.periode(f.jusquau) : CHIFFRES_EQUIPE.periode);

// Repère « Ventes » d'Aujourd'hui : avec l'agrégat, le libellé dit jusqu'à quand (l'agrégat s'arrête à la veille du dernier calcul) ; en repli, la mise en garde.
export function libelleVentesAujourdhui(f: FraicheurVentes): { libelle: string; mention: string | null } {
  const jusquau = jusquauEnMots(f);
  return jusquau === null ? { libelle: AUJOURDHUI.ventes, mention: PHRASES_VENTES.repli } : { libelle: `Ventes des 30${NBSP}jours jusqu’au ${jusquau}`, mention: null };
}

// Ce que la page dit sous le titre : agrégat = la période et la fraîcheur ; repli = la mise en garde. Jamais un détail technique.
export function phraseFraicheur(f: FraicheurVentes): string {
  if (f.source === 'agregat' && f.jusquau !== null && f.majLe !== null) return `${PHRASES_VENTES.periode(f.jusquau)}. ${PHRASES_VENTES.aJour(f.majLe)}`;
  return PHRASES_VENTES.repli;
}

// Détails techniques : seulement pour l'administration. Rôle équipe : aucune ligne (Myriam et Cindy ne voient jamais « agrégat », « jours à refaire », « repli »).
export function lignesDetailsTechniques(role: Role, v: VentesEquipe): { cle: string; texte: string }[] {
  if (role !== 'admin') return [];
  const f = v.fraicheur;
  const rembourse = (c: number | null, devise: string | null): string => (c === null || devise === null ? 'inconnu' : euros(c, devise));
  const lignes = [
    { cle: 'source', texte: `Source : ${f.source === 'agregat' ? 'agrégat quotidien en base' : `lecture directe dans Shopify (repli : ${f.raisonRepli ?? 'agrégat indisponible'})`}` },
    { cle: 'a-jour', texte: f.majLe === null ? 'Agrégat non à jour' : `À jour au ${instantEnMots(f.majLe)}` },
    { cle: 'a-refaire', texte: `Jours à refaire : ${f.joursARefaire}` },
  ];
  if (f.rembourseCentimes !== null) {
    lignes.push({
      cle: 'rembourse',
      texte: `Total remboursé : ${rembourse(f.rembourseCentimes.courante, v.courante.devise)} sur 30 jours, ${rembourse(f.rembourseCentimes.precedente, v.precedente.devise)} sur les 30 jours d’avant (non retiré du total TTC).`,
    });
  }
  return lignes;
}

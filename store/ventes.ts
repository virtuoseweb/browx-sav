// Agrégat quotidien des ventes, côté base (lot ventes-produits, migration 0033) : curseur `ventes:maj`, jours à refaire, écriture d'un jour entier,
// lecture par la page (Mes chiffres, Aujourd'hui, agent SAV). Écrit par jobs/ventes.ts seul ; la page ne fait que lire (deux requêtes).
// Ne modifie ni store/db.ts ni store/schema.ts (ils entrent dans la version du routeur) : le curseur passe par la table `curseurs` avec passage_id nul,
// le verrou est propre au job. Pas de `server-only` : testé par node --test. Aucune donnée personnelle en clair : le niveau commande ne porte que deux clés
// hachées (store/schema-ventes.ts) ; hacheurDeLEnvironnement les calcule ici (HMAC de core/hachage.ts), store/ventes-calcul.ts reste pur.
// Lectures de Mes chiffres (§D.9) : contrat consommé par les lots V, P, S et la vague 2 ; clés de produits déjà fusionnées (t: → p:).
import { and, asc, count, desc, eq, gt, gte, inArray, isNotNull, isNull, lte, sql } from 'drizzle-orm';
import { hmac } from '../core/hachage.ts';
import type { Db } from './db.ts';
import { curseurs } from './schema.ts';
import { catalogueProduits, catalogueVariantes, ventesCommandes, ventesCommandesLignes, ventesJours, ventesJoursProduits } from './schema-ventes.ts';
import {
  JOURS_PERIODE, agregerPeriode, cleClient, cleCommande, fusionnerProduitsMois, fusionnerProduitsPeriode, fusionnerProduitsSupprimes, jourDeParis, jourPlus, joursDe,
  normaliserNumeroCommande, periodesDe, tableDeFusion,
} from './ventes-calcul.ts';
import type { CoutsVariantes, Hacheur, JourCalcule, JourLu, PeriodeAgregee, ProduitMois, ProduitPeriode } from './ventes-calcul.ts';

export type { ProduitMois, ProduitPeriode } from './ventes-calcul.ts';

export const CLE_MAJ = 'ventes:maj';
export const CLE_CATALOGUE = 'ventes:catalogue'; // ISO du dernier relevé du catalogue (jobs/ventes-catalogue.ts)
export const CLE_ACTUALISE = 'ventes:actualise'; // ISO du dernier lancement d'« Actualiser » (jobs/ventes-actualiser.ts)
export const CLE_VERROU_VENTES = 'browx-sav:ventes';
// Jours suivis : de aujourd'hui − 60 à aujourd'hui, soit 61. La page lit 60 jours qui finissent à D = hier au plus (D − 59 = aujourd'hui − 60) ; aujourd'hui
// est suivi aussi, partiel, pour que le jour qui s'achève soit déjà calculé. (La spec disait « 60 derniers jours » : un de moins ferait manquer D − 59.)
export const JOURS_SUIVIS = 2 * JOURS_PERIODE + 1;

// Transaction ou base : les écritures du job passent par l'une ou l'autre.
export type Executeur = Pick<Db, 'insert' | 'select' | 'delete' | 'update'>;
type Requete = (chaines: TemplateStringsArray, ...valeurs: unknown[]) => PromiseLike<Record<string, unknown>[]>;

// Verrou consultatif propre au job : jamais celui du passage (`browx-sav:passage`). Postgres le libère seul si la connexion meurt.
export async function verrouillerVentes(sqlBrut: Requete): Promise<boolean> {
  const [l] = await sqlBrut`select pg_try_advisory_lock(hashtext(${CLE_VERROU_VENTES})) as ok`;
  return l?.ok === true;
}
export async function deverrouillerVentes(sqlBrut: Requete): Promise<boolean> {
  const [l] = await sqlBrut`select pg_advisory_unlock(hashtext(${CLE_VERROU_VENTES})) as ok`;
  return l?.ok === true;
}

// Instant ISO d'un curseur des ventes (passage_id nul) ; absent : null ; illisible : erreur.
export async function lireCurseurVentes(db: Pick<Db, 'select'>, cle: string): Promise<Date | null> {
  const [l] = await db.select({ valeur: curseurs.valeur }).from(curseurs).where(eq(curseurs.cle, cle));
  if (l === undefined) return null;
  const d = new Date(l.valeur);
  if (Number.isNaN(d.getTime())) throw new Error(`${cle} : valeur illisible`);
  return d;
}
export const lireMaj = (db: Pick<Db, 'select'>): Promise<Date | null> => lireCurseurVentes(db, CLE_MAJ);

// Clés hachées des ventes : HMAC (SAV_CLE_HACHAGE, lue à chaque appel ; absente : l'appel lève) avec séparation de domaine (préfixes de ventes-calcul.ts).
export function hacheurDeLEnvironnement(): Hacheur {
  return { client: (gid) => cleClient(hmac, gid), commande: (numero) => cleCommande(hmac, numero) };
}

// Coûts d'achat du catalogue (interne aux jobs) : variantes à coût renseigné, dans la devise la plus fréquente (les autres sont ignorées) ; catalogue vide : null.
export async function lireCoutsVariantes(db: Pick<Db, 'select'>): Promise<CoutsVariantes | null> {
  const lignes = await db.select({ id: catalogueVariantes.varianteId, cout: catalogueVariantes.coutCentimes, devise: catalogueVariantes.coutDevise }).from(catalogueVariantes);
  if (lignes.length === 0) return null;
  const parDevise = new Map<string, number>();
  for (const l of lignes) if (l.cout !== null && l.devise !== null) parDevise.set(l.devise, (parDevise.get(l.devise) ?? 0) + 1);
  const devise = [...parDevise].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0];
  if (devise === undefined) return { devise: '', parVariante: new Map() };
  return { devise, parVariante: new Map(lignes.filter((l) => l.cout !== null && l.devise === devise).map((l) => [l.id, l.cout!])) };
}

// Avance le curseur, jamais en arrière (une valeur plus ancienne ne remplace rien). passage_id reste nul : ce n'est pas le curseur d'un passage.
export async function avancerMaj(db: Pick<Executeur, 'insert'>, instant: Date): Promise<void> {
  const iso = instant.toISOString();
  await db.insert(curseurs).values({ cle: CLE_MAJ, valeur: iso })
    .onConflictDoUpdate({ target: curseurs.cle, set: { valeur: iso, majLe: sql`now()` }, setWhere: sql`${curseurs.valeur} < ${iso}` });
}

// Les jours deviennent « à refaire » (ligne créée sans chiffres si le jour n'existait pas : ce n'est pas un jour à zéro).
export async function marquerJours(db: Pick<Executeur, 'insert'>, jours: readonly string[]): Promise<void> {
  if (jours.length === 0) return;
  await db.insert(ventesJours).values(jours.map((jour) => ({ jour, aRefaire: true })))
    .onConflictDoUpdate({ target: ventesJours.jour, set: { aRefaire: true } });
}

// Jours des JOURS_SUIVIS derniers jours (jusqu'à aujourd'hui compris) qui n'ont pas de ligne : marqués à refaire pour être calculés, même vides.
export async function marquerJoursManquants(db: Pick<Executeur, 'insert'>, maintenant: Date): Promise<number> {
  const aujourdhui = jourDeParis(maintenant);
  const jours = joursDe(jourPlus(aujourdhui, 1 - JOURS_SUIVIS), aujourdhui);
  const ajoutes = await db.insert(ventesJours).values(jours.map((jour) => ({ jour, aRefaire: true }))).onConflictDoNothing().returning({ jour: ventesJours.jour });
  return ajoutes.length;
}

// `depuis` : seulement les jours à partir de cette date (la fenêtre suivie) ; sans lui, toute la table (le rattrapage a pu en marquer de plus anciens).
export async function joursARefaire(db: Pick<Db, 'select'>, depuis?: string): Promise<string[]> {
  const filtre = depuis === undefined ? eq(ventesJours.aRefaire, true) : and(eq(ventesJours.aRefaire, true), gte(ventesJours.jour, depuis));
  return (await db.select({ jour: ventesJours.jour }).from(ventesJours).where(filtre).orderBy(desc(ventesJours.jour))).map((l) => l.jour);
}

export const PAQUET_COMMANDES = 500;
const PAQUET_LIGNES = 2_000;

// Remplace le jour ENTIER (commandes et lignes, produits, agrégat) et lève `a_refaire`, dans une seule transaction : un recalcul rejoué donne le même état
// (une commande supprimée n'y disparaît que si le jour est recalculé : une suppression n'avance pas updatedAt, voir jobs/ventes.ts). À n'appeler que pour un jour lu en entier.
// `detail` (interrupteur RGPD VENTES_DETAIL, décidé par detailAutorise et passé par l'appelant : ce module ne lit jamais l'environnement) : sans `detail: true`
// (absent = coupé), AUCUNE ligne de ventes_commandes ni de ventes_commandes_lignes n'est écrite et `detail_le` reste nul ; l'agrégat du jour et des produits est
// écrit comme avant. Le niveau commande du jour est effacé dans tous les cas : un jour recalculé coupé ne garde rien d'un détail écrit avant la coupure.
// Les commandes sont insérées par paquets de 500 (`returning id`) ; les identifiants rendus sont triés (identité croissante dans l'ordre d'insertion) puis
// appariés aux commandes du paquet, dans l'ordre, avant l'insertion de leurs lignes.
export async function ecrireJour(db: Db, jour: string, c: JourCalcule, maintenant: Date, o: { detail?: boolean } = {}): Promise<void> {
  const detail = o.detail === true;
  await db.transaction(async (tx) => {
    await tx.delete(ventesCommandes).where(eq(ventesCommandes.jour, jour));
    await tx.delete(ventesJoursProduits).where(eq(ventesJoursProduits.jour, jour));
    const valeurs = {
      commandes: c.commandes, annulees: c.annulees, totalCentimes: c.totalCentimes, devise: c.devise, rembourseCentimes: c.rembourseCentimes,
      remisesCentimes: c.remisesCentimes ?? null, portCentimes: c.portCentimes ?? null, taxeCentimes: c.taxeCentimes ?? null,
      caProduitsCentimes: c.caProduitsCentimes ?? null, coutCentimes: c.coutCentimes ?? null, caSansCoutCentimes: c.caSansCoutCentimes ?? null,
      aRefaire: false, calculeLe: maintenant, detailLe: detail ? maintenant : null,
    };
    await tx.insert(ventesJours).values({ jour, ...valeurs }).onConflictDoUpdate({ target: ventesJours.jour, set: valeurs });
    if (c.produits.length > 0) {
      await tx.insert(ventesJoursProduits).values(c.produits.map((p) => ({
        jour, produitCle: p.cle, produitId: p.produitId, titre: p.titre, quantite: p.quantite, caCentimes: p.caCentimes ?? null, coutCentimes: p.coutCentimes ?? null,
      })));
    }
    const commandes = detail ? (c.commandesDetail ?? []) : [];
    for (let i = 0; i < commandes.length; i += PAQUET_COMMANDES) {
      const paquet = commandes.slice(i, i + PAQUET_COMMANDES);
      const ids = (await tx.insert(ventesCommandes).values(paquet.map((x) => ({
        jour, creeLe: new Date(x.creeeLe), cleCommande: x.commandeCle, cleAcheteuse: x.clientCle, totalCentimes: x.totalCentimes, remisesCentimes: x.remisesCentimes,
        portCentimes: x.portCentimes, taxeCentimes: x.taxeCentimes, rembourseCentimes: x.rembourseCentimes, devise: x.devise, taxesIncluses: x.taxesIncluses,
        pays: x.pays ?? null, taxes: x.taxes ?? null,
      }))).returning({ id: ventesCommandes.id })).map((r) => r.id).sort((a, b) => a - b);
      if (ids.length !== paquet.length) throw new Error('ventes_commandes : identifiants rendus incomplets');
      const lignes = paquet.flatMap((x, k) => x.lignes.map((l) => ({
        commandeRef: ids[k]!, ligne: l.ligne, produitCle: l.produitCle, varianteId: l.varianteId, quantite: l.quantite, caCentimes: l.caCentimes, coutCentimes: l.coutCentimes,
      })));
      for (let j = 0; j < lignes.length; j += PAQUET_LIGNES) await tx.insert(ventesCommandesLignes).values(lignes.slice(j, j + PAQUET_LIGNES));
    }
  });
}

// ---------- lecture par la page ----------

export interface ProduitAgrege { cle: string; titre: string; quantite: number }
export interface AgregatVentes {
  majLe: Date; // ventes:maj : les chiffres sont à jour à cet instant
  jusquau: string; // D, dernier jour de la période courante
  courante: PeriodeAgregee;
  precedente: PeriodeAgregee;
  produits: { courante: ProduitAgrege[]; precedente: ProduitAgrege[] }; // somme > 0, tous les produits (le classement n'est plus un minimum)
  joursARefaire: number; // dans la fenêtre lue (jour >= D − 59), pour les détails techniques
  calculeLe: Date | null; // dernier calcul parmi les 60 jours
  aRefaireDepuis: Date | null; // plus ancien calcul parmi les jours de la fenêtre marqués à refaire (leurs chiffres datent d'alors) ; nul s'il n'y en a pas
}
export type LectureAgregat =
  | { ok: true; agregat: AgregatVentes }
  | { ok: false; raison: 'vide' | 'jours_manquants' | 'a_refaire'; joursManquants: number; joursARefaire: number };

const ordreProduits = (a: ProduitAgrege, b: ProduitAgrege): number => b.quantite - a.quantite || a.titre.localeCompare(b.titre, 'fr');

// Une requête pour les ventes (60 lignes au plus), une pour les produits. L'agrégat n'est rendu que si les 60 jours sont présents et ont tous été calculés au moins
// une fois : sinon `ok: false` et l'appelant retombe sur la lecture directe, en le disant. Un jour déjà calculé mais marqué à refaire (une commande a bougé, le
// lancement a échoué ou touché sa borne) GARDE ses chiffres : la page reste sur l'agrégat et dit le dernier calcul de ces jours (`aRefaireDepuis`).
export async function lireAgregat(db: Db): Promise<LectureAgregat> {
  const maj = await lireMaj(db);
  if (maj === null) return { ok: false, raison: 'vide', joursManquants: 2 * JOURS_PERIODE, joursARefaire: 0 };
  const { jusquau, courante, precedente } = periodesDe(maj);
  const debut = precedente[0];
  const lus = await db.select().from(ventesJours).where(and(gte(ventesJours.jour, debut), lte(ventesJours.jour, jusquau))).orderBy(asc(ventesJours.jour));
  // Jours à refaire de la fenêtre lue seulement (jour >= D − 59), comme joursARefaire(db, depuis) : un vieux jour marqué par le rattrapage n'y entre pas.
  const [{ n: aRefaire } = { n: 0 }] = await db.select({ n: count() }).from(ventesJours).where(and(eq(ventesJours.aRefaire, true), gte(ventesJours.jour, debut)));
  const parJour = new Map(lus.map((l) => [l.jour, l]));
  const attendus = joursDe(debut, jusquau);
  const manquants = attendus.filter((j) => !parJour.has(j)).length;
  if (manquants > 0) return { ok: false, raison: manquants === attendus.length ? 'vide' : 'jours_manquants', joursManquants: manquants, joursARefaire: Number(aRefaire) };
  if (lus.some((l) => l.calculeLe === null || l.commandes === null || l.annulees === null)) return { ok: false, raison: 'a_refaire', joursManquants: 0, joursARefaire: Number(aRefaire) };
  const enJours = (de: string, a: string): JourLu[] => lus.filter((l) => l.jour >= de && l.jour <= a).map((l) => ({
    jour: l.jour, commandes: l.commandes!, annulees: l.annulees!, totalCentimes: l.totalCentimes, devise: l.devise, rembourseCentimes: l.rembourseCentimes,
  }));
  const lignes = await db.select({
    cle: ventesJoursProduits.produitCle,
    titre: sql<string>`(array_agg(${ventesJoursProduits.titre} order by ${ventesJoursProduits.jour} desc))[1]`,
    courante: sql<number>`coalesce(sum(${ventesJoursProduits.quantite}) filter (where ${ventesJoursProduits.jour} >= ${courante[0]}), 0)::int`,
    precedente: sql<number>`coalesce(sum(${ventesJoursProduits.quantite}) filter (where ${ventesJoursProduits.jour} < ${courante[0]}), 0)::int`,
  }).from(ventesJoursProduits).where(and(gte(ventesJoursProduits.jour, debut), lte(ventesJoursProduits.jour, jusquau))).groupBy(ventesJoursProduits.produitCle);
  const fusionnees = fusionnerProduitsSupprimes(lignes);
  const produits = (champ: 'courante' | 'precedente'): ProduitAgrege[] =>
    fusionnees.map((l) => ({ cle: l.cle, titre: l.titre, quantite: l[champ] })).filter((p) => p.quantite > 0).sort(ordreProduits);
  const calcules = lus.map((l) => l.calculeLe!.getTime());
  const anciens = lus.filter((l) => l.aRefaire).map((l) => l.calculeLe!.getTime());
  return {
    ok: true,
    agregat: {
      majLe: maj, jusquau, courante: agregerPeriode(enJours(...courante)), precedente: agregerPeriode(enJours(...precedente)),
      produits: { courante: produits('courante'), precedente: produits('precedente') }, joursARefaire: Number(aRefaire), calculeLe: new Date(Math.max(...calcules)),
      aRefaireDepuis: anciens.length === 0 ? null : new Date(Math.min(...anciens)),
    },
  };
}

// ---------- lectures de Mes chiffres (§D.9) : contrat consommé par les lots V, P, S et la vague 2 ----------
// Toutes ne lisent que les jours calculés (calcule_le non nul), rendent les clés de produits déjà fusionnées (t:<titre> → p: de même titre) et lèvent
// `plage illisible` si de > a, si une borne n'est pas un jour AAAA-MM-JJ ou si la plage dépasse 1 200 jours. NULL = non lu, jamais 0.

export const PLAGE_JOURS_MAX = 1_200;
export const NUMEROS_PAR_APPEL_MAX = 500;

export interface JourHisto {
  jour: string; commandes: number; annulees: number;
  totalCentimes: number | null; devise: string | null; rembourseCentimes: number | null;
  remisesCentimes: number | null; portCentimes: number | null; taxeCentimes: number | null;
  caProduitsCentimes: number | null; coutCentimes: number | null; caSansCoutCentimes: number | null;
  detail: boolean; // detail_le non nul : niveau commande et ligne écrit
  aRefaire: boolean; calculeLe: Date;
}
export interface Couverture {
  premierJour: string | null; dernierJour: string | null; joursCalcules: number;
  premierJourDetail: string | null; dernierJourDetail: string | null; joursSansDetail: number; // jours calculés dont detail_le est nul
  // État mixte (détail ouvert un temps puis coupé, ou ouvert d'un côté seulement) : jours calculés SANS détail APRÈS le premier jour de détail. `detailAbsent` reste faux
  // alors que la lecture du niveau commande de ces jours est vide (jamais un 0 à afficher) : une page qui lit une plage lit aussi `lireJoursSansDetail(de, a)`.
  trousDetail: number; premierTrouDetail: string | null;
  detailAbsent: boolean; // aucun jour n'a son niveau commande écrit (VENTES_DETAIL coupé, ou rien de calculé) : commandes, lignes et rattachements par commande sont vides, ce n'est pas « aucune commande »
  joursManquants: number; // trous entre premierJour et dernierJour
  premierTrou: string | null;
  majLe: Date | null; actualiseLe: Date | null; // curseurs ventes:maj et ventes:actualise
  catalogueLe: Date | null; // curseur ventes:catalogue
  joursARefaire: number; // dans la fenêtre suivie seulement
}
export interface CommandeHisto {
  ref: number; jour: string; creeeLe: Date; clientCle: string | null;
  totalCentimes: number | null; remisesCentimes: number | null; portCentimes: number | null; taxeCentimes: number | null; rembourseCentimes: number | null;
  devise: string | null;
}
export interface LigneHisto { ref: number; jour: string; produitCle: string; varianteId: number | null; quantite: number; caCentimes: number | null; coutCentimes: number | null }
export interface ProduitCatalogue {
  cle: string; produitId: number; titre: string; statut: string | null; creeLe: Date | null;
  variantes: number; variantesAvecCout: number;
  coutMoyenCentimes: number | null; coutMinCentimes: number | null; coutMaxCentimes: number | null; // sur les variantes à coût renseigné
  stock: number | null; // somme des stocks suivis ; null si aucune variante suivie
  luLe: Date;
}
export interface ProduitDeCommande { cle: string; quantite: number }

const JOUR = /^\d{4}-\d{2}-\d{2}$/;
function exigerPlage(de: string, a: string): void {
  if (typeof de !== 'string' || typeof a !== 'string' || !JOUR.test(de) || !JOUR.test(a) || de > a || joursDe(de, a).length > PLAGE_JOURS_MAX) throw new Error('plage illisible');
}
const calcule = isNotNull(ventesJours.calculeLe);
const dansPlage = (de: string, a: string) => and(gte(ventesJours.jour, de), lte(ventesJours.jour, a), calcule);

export async function lireJours(db: Pick<Db, 'select'>, de: string, a: string): Promise<JourHisto[]> {
  exigerPlage(de, a);
  const lus = await db.select().from(ventesJours).where(dansPlage(de, a)).orderBy(asc(ventesJours.jour));
  return lus.map((l) => ({
    jour: l.jour, commandes: l.commandes!, annulees: l.annulees!, totalCentimes: l.totalCentimes, devise: l.devise, rembourseCentimes: l.rembourseCentimes,
    remisesCentimes: l.remisesCentimes, portCentimes: l.portCentimes, taxeCentimes: l.taxeCentimes,
    caProduitsCentimes: l.caProduitsCentimes, coutCentimes: l.coutCentimes, caSansCoutCentimes: l.caSansCoutCentimes,
    detail: l.detailLe !== null, aRefaire: l.aRefaire, calculeLe: l.calculeLe!,
  }));
}

// Couverture de l'historique : une requête pour les comptes, une pour le premier trou, trois curseurs. La fenêtre suivie pour `joursARefaire` est celle du job
// (aujourd'hui − 60 à aujourd'hui, jour de Paris de l'instant de lecture).
export async function lireCouverture(db: Pick<Db, 'select'>, maintenant: Date = new Date()): Promise<Couverture> {
  const fenetre = jourPlus(jourDeParis(maintenant), 1 - JOURS_SUIVIS);
  const [c] = await db.select({
    premier: sql<string | null>`min(${ventesJours.jour}) filter (where ${ventesJours.calculeLe} is not null)`,
    dernier: sql<string | null>`max(${ventesJours.jour}) filter (where ${ventesJours.calculeLe} is not null)`,
    calcules: sql<number>`count(*) filter (where ${ventesJours.calculeLe} is not null)::int`,
    premierDetail: sql<string | null>`min(${ventesJours.jour}) filter (where ${ventesJours.detailLe} is not null)`,
    dernierDetail: sql<string | null>`max(${ventesJours.jour}) filter (where ${ventesJours.detailLe} is not null)`,
    sansDetail: sql<number>`count(*) filter (where ${ventesJours.calculeLe} is not null and ${ventesJours.detailLe} is null)::int`,
    aRefaire: sql<number>`count(*) filter (where ${ventesJours.aRefaire} and ${ventesJours.jour} >= ${fenetre})::int`,
  }).from(ventesJours);
  const premierJour = c?.premier ?? null;
  const dernierJour = c?.dernier ?? null;
  const joursCalcules = c?.calcules ?? 0;
  const premierDetail = c?.premierDetail ?? null;
  let trousDetail = 0;
  let premierTrouDetail: string | null = null;
  if (premierDetail !== null) {
    const [t] = await db.select({
      n: sql<number>`count(*)::int`, premier: sql<string | null>`min(${ventesJours.jour})`,
    }).from(ventesJours).where(and(calcule, isNull(ventesJours.detailLe), gt(ventesJours.jour, premierDetail)));
    trousDetail = t?.n ?? 0;
    premierTrouDetail = t?.premier ?? null;
  }
  let premierTrou: string | null = null;
  let joursManquants = 0;
  if (premierJour !== null && dernierJour !== null) {
    joursManquants = joursDe(premierJour, dernierJour).length - joursCalcules;
    if (joursManquants > 0) {
      const presents = new Set((await db.select({ jour: ventesJours.jour }).from(ventesJours).where(dansPlage(premierJour, dernierJour))).map((l) => l.jour));
      premierTrou = joursDe(premierJour, dernierJour).find((j) => !presents.has(j)) ?? null;
    }
  }
  return {
    premierJour, dernierJour, joursCalcules, premierJourDetail: premierDetail, dernierJourDetail: c?.dernierDetail ?? null, joursSansDetail: c?.sansDetail ?? 0, trousDetail, premierTrouDetail, detailAbsent: premierDetail === null, joursManquants, premierTrou,
    majLe: await lireMaj(db), actualiseLe: await lireCurseurVentes(db, CLE_ACTUALISE), catalogueLe: await lireCurseurVentes(db, CLE_CATALOGUE), joursARefaire: c?.aRefaire ?? 0,
  };
}

// Jours calculés SANS niveau commande dans la plage (état mixte comme détail jamais ouvert) : sur ces jours, commandes et lignes lues sont vides, pas « zéro commande ».
export async function lireJoursSansDetail(db: Pick<Db, 'select'>, de: string, a: string): Promise<string[]> {
  exigerPlage(de, a);
  const lus = await db.select({ jour: ventesJours.jour }).from(ventesJours).where(and(dansPlage(de, a), isNull(ventesJours.detailLe))).orderBy(asc(ventesJours.jour));
  return lus.map((l) => l.jour);
}

// Tous les produits de la plage (somme > 0), clés fusionnées : lignes jour par produit lues en une requête, fusion et somme en mémoire (fusionnerProduitsPeriode).
export async function lireProduitsPeriode(db: Pick<Db, 'select'>, de: string, a: string): Promise<ProduitPeriode[]> {
  exigerPlage(de, a);
  const lignes = await db.select({
    jour: ventesJoursProduits.jour, cle: ventesJoursProduits.produitCle, titre: ventesJoursProduits.titre, quantite: ventesJoursProduits.quantite,
    caCentimes: ventesJoursProduits.caCentimes, coutCentimes: ventesJoursProduits.coutCentimes,
  }).from(ventesJoursProduits).innerJoin(ventesJours, eq(ventesJours.jour, ventesJoursProduits.jour)).where(dansPlage(de, a));
  return fusionnerProduitsPeriode(lignes);
}

// Regroupement SQL par mois et clé (mois littéral, `group by 1, 2` : pas de paramètre dans le GROUP BY), puis fusion en mémoire.
export async function lireProduitsParMois(db: Pick<Db, 'select'>, de: string, a: string): Promise<ProduitMois[]> {
  exigerPlage(de, a);
  const p = ventesJoursProduits;
  const lignes = await db.select({
    mois: sql<string>`to_char(${p.jour}, 'YYYY-MM')`,
    cle: p.produitCle,
    titre: sql<string>`(array_agg(${p.titre} order by ${p.jour} desc))[1]`,
    quantite: sql<number>`sum(${p.quantite})::int`,
    caCentimes: sql<string | null>`case when count(${p.caCentimes}) = count(*) then sum(${p.caCentimes}) end`,
    coutCentimes: sql<string | null>`case when count(${p.coutCentimes}) = count(*) then sum(${p.coutCentimes}) end`,
  }).from(p).innerJoin(ventesJours, eq(ventesJours.jour, p.jour)).where(dansPlage(de, a)).groupBy(sql`1`, sql`2`);
  return fusionnerProduitsMois(lignes.map((l) => ({ ...l, caCentimes: l.caCentimes === null ? null : Number(l.caCentimes), coutCentimes: l.coutCentimes === null ? null : Number(l.coutCentimes) })));
}

const detailDansPlage = (de: string, a: string) => and(gte(ventesJours.jour, de), lte(ventesJours.jour, a), calcule, isNotNull(ventesJours.detailLe));

// Commandes des jours au détail écrit, triées par création puis référence. Aucune donnée personnelle : la clé hachée de cliente seule.
export async function lireCommandes(db: Pick<Db, 'select'>, de: string, a: string): Promise<CommandeHisto[]> {
  exigerPlage(de, a);
  const c = ventesCommandes;
  const lus = await db.select({
    ref: c.id, jour: c.jour, creeeLe: c.creeLe, clientCle: c.cleAcheteuse, totalCentimes: c.totalCentimes, remisesCentimes: c.remisesCentimes,
    portCentimes: c.portCentimes, taxeCentimes: c.taxeCentimes, rembourseCentimes: c.rembourseCentimes, devise: c.devise,
  }).from(c).innerJoin(ventesJours, eq(ventesJours.jour, c.jour)).where(detailDansPlage(de, a)).orderBy(asc(c.creeLe), asc(c.id));
  return lus;
}

// Table de fusion t: → p: d'après ventes_jours_produits (titre le plus récent et quantité totale de chaque clé), sur la plage donnée ou toute la table.
async function fusionEnBase(db: Pick<Db, 'select'>, de?: string, a?: string): Promise<Map<string, string>> {
  const p = ventesJoursProduits;
  const lignes = await db.select({
    cle: p.produitCle, titre: sql<string>`(array_agg(${p.titre} order by ${p.jour} desc))[1]`, poids: sql<number>`sum(${p.quantite})::int`,
  }).from(p).where(de === undefined || a === undefined ? undefined : and(gte(p.jour, de), lte(p.jour, a))).groupBy(p.produitCle);
  return tableDeFusion(lignes);
}

// Lignes des mêmes jours, triées par référence puis rang ; clé de produit fusionnée.
export async function lireLignes(db: Pick<Db, 'select'>, de: string, a: string): Promise<LigneHisto[]> {
  exigerPlage(de, a);
  const l = ventesCommandesLignes;
  const lus = await db.select({
    ref: l.commandeRef, jour: ventesCommandes.jour, produitCle: l.produitCle, varianteId: l.varianteId, quantite: l.quantite, caCentimes: l.caCentimes, coutCentimes: l.coutCentimes,
  }).from(l).innerJoin(ventesCommandes, eq(ventesCommandes.id, l.commandeRef)).innerJoin(ventesJours, eq(ventesJours.jour, ventesCommandes.jour))
    .where(detailDansPlage(de, a)).orderBy(asc(l.commandeRef), asc(l.ligne));
  const table = await fusionEnBase(db, de, a);
  return lus.map((x) => ({ ...x, produitCle: table.get(x.produitCle) ?? x.produitCle }));
}

// Catalogue par produit (clé `p:<id>`) : variantes, coût moyen, minimum et maximum sur les variantes à coût renseigné, stock des variantes suivies.
export async function lireCatalogue(db: Pick<Db, 'select'>): Promise<ProduitCatalogue[]> {
  const p = catalogueProduits;
  const v = catalogueVariantes;
  const lus = await db.select({
    produitId: p.produitId, titre: p.titre, statut: p.statut, creeLe: p.creeLe, luLe: p.luLe,
    variantes: sql<number>`count(${v.varianteId})::int`,
    variantesAvecCout: sql<number>`count(${v.coutCentimes})::int`,
    coutMoyen: sql<string | null>`round(avg(${v.coutCentimes}))`,
    coutMin: sql<string | null>`min(${v.coutCentimes})`,
    coutMax: sql<string | null>`max(${v.coutCentimes})`,
    stock: sql<string | null>`sum(${v.stock}) filter (where ${v.stockSuivi})`,
    suivies: sql<number>`count(*) filter (where ${v.stockSuivi})::int`,
  }).from(p).leftJoin(v, eq(v.produitId, p.produitId)).groupBy(p.produitId).orderBy(asc(p.produitId));
  const n = (x: string | null): number | null => (x === null ? null : Number(x));
  return lus.map((l) => ({
    cle: `p:${l.produitId}`, produitId: l.produitId, titre: l.titre, statut: l.statut, creeLe: l.creeLe, variantes: l.variantes, variantesAvecCout: l.variantesAvecCout,
    coutMoyenCentimes: n(l.coutMoyen), coutMinCentimes: n(l.coutMin), coutMaxCentimes: n(l.coutMax), stock: l.suivies === 0 ? null : (n(l.stock) ?? 0), luLe: l.luLe,
  }));
}

// Produits achetés dans des commandes connues par leur numéro (rattachement d'une demande SAV) : SEUL chemin par lequel un numéro rejoint les lignes,
// sans qu'aucun numéro ne soit stocké dans les tables des ventes. Numéros normalisés (les autres ignorés), 500 au plus par appel (au-delà : erreur), hachés par
// hacheurDeLEnvironnement : lève si SAV_CLE_HACHAGE manque (l'appelant le traite comme « non rattachable »). Numéro absent de la base : absent du résultat.
// Détail coupé (Couverture.detailAbsent, ou jours en trou : lireJoursSansDetail) : vide, et seuls les jours au detail_le non nul sont lus ; la page le dit par la Couverture, pas par ce résultat vide.
export async function lireProduitsDesCommandes(db: Pick<Db, 'select'>, numeros: readonly string[]): Promise<Map<string, ProduitDeCommande[]>> {
  if (numeros.length > NUMEROS_PAR_APPEL_MAX) throw new Error(`lireProduitsDesCommandes : ${NUMEROS_PAR_APPEL_MAX} numéros au plus par appel`);
  const h = hacheurDeLEnvironnement();
  const parCle = new Map<string, string>();
  for (const brut of numeros) {
    const n = normaliserNumeroCommande(brut);
    if (n !== null) parCle.set(h.commande(n), n);
  }
  const resultat = new Map<string, ProduitDeCommande[]>();
  if (parCle.size === 0) return resultat;
  const l = ventesCommandesLignes;
  const lus = await db.select({ cle: ventesCommandes.cleCommande, produitCle: l.produitCle, quantite: l.quantite })
    .from(ventesCommandes).innerJoin(l, eq(l.commandeRef, ventesCommandes.id)).innerJoin(ventesJours, eq(ventesJours.jour, ventesCommandes.jour))
    .where(and(inArray(ventesCommandes.cleCommande, [...parCle.keys()]), calcule, isNotNull(ventesJours.detailLe))).orderBy(asc(ventesCommandes.id), asc(l.ligne));
  const table = await fusionEnBase(db);
  for (const x of lus) {
    const numero = parCle.get(x.cle!)!;
    const produits = resultat.get(numero) ?? [];
    const cle = table.get(x.produitCle) ?? x.produitCle;
    const p = produits.find((y) => y.cle === cle);
    if (p) p.quantite += x.quantite;
    else produits.push({ cle, quantite: x.quantite });
    resultat.set(numero, produits);
  }
  return resultat;
}

// Montant remboursé par Shopify, par n° de commande (clé hachée) : seules les commandes au remboursement positif. Lecture seule, pour les litiges
// (store/litiges.ts) : la table des ventes ne se lit que d'ici.
export async function lireRembourseDesCommandes(
  db: Pick<Db, 'select'>, numeros: readonly string[], cle: (numero: string) => string,
): Promise<Map<string, number>> {
  const parCle = new Map<string, string>();
  for (const n of numeros) if (normaliserNumeroCommande(n) !== null) parCle.set(cle(n), n);
  if (parCle.size === 0) return new Map();
  const v = ventesCommandes;
  const lus = await db.select({ cle: v.cleCommande, centimes: v.rembourseCentimes }).from(v)
    .where(and(inArray(v.cleCommande, [...parCle.keys()]), gt(v.rembourseCentimes, 0)));
  return new Map(lus.map((x) => [parCle.get(x.cle!)!, x.centimes!]));
}

// Jours à relire pour la maturité des remboursements : jour <= aujourd'hui − 90 et calculé moins de 90 jours après sa date (date de Paris de calcule_le <
// jour + 90), du plus ancien au plus récent, `limite` au plus.
export async function joursAMaturer(db: Pick<Db, 'select'>, aujourdhui: string, limite: number): Promise<string[]> {
  if (!JOUR.test(aujourdhui) || !Number.isInteger(limite) || limite < 0) throw new Error('joursAMaturer : arguments illisibles');
  if (limite === 0) return [];
  const lus = await db.select({ jour: ventesJours.jour }).from(ventesJours)
    .where(and(lte(ventesJours.jour, jourPlus(aujourdhui, -90)), calcule, sql`(${ventesJours.calculeLe} at time zone 'Europe/Paris')::date < ${ventesJours.jour} + 90`))
    .orderBy(asc(ventesJours.jour)).limit(limite);
  return lus.map((l) => l.jour);
}

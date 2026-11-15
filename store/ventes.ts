// Agrégat quotidien des ventes, côté base (lot ventes-produits, migration 0033) : curseur `ventes:maj`, jours à refaire, écriture d'un jour entier,
// lecture par la page (Mes chiffres, Aujourd'hui, agent SAV). Écrit par jobs/ventes.ts seul ; la page ne fait que lire (deux requêtes).
// Ne modifie ni store/db.ts ni store/schema.ts (ils entrent dans la version du routeur) : le curseur passe par la table `curseurs` avec passage_id nul,
// le verrou est propre au job. Pas de `server-only` : testé par node --test. Aucune donnée personnelle.
import { and, asc, count, desc, eq, gte, lte, sql } from 'drizzle-orm';
import type { Db } from './db.ts';
import { curseurs } from './schema.ts';
import { ventesJours, ventesJoursProduits } from './schema-ventes.ts';
import { JOURS_PERIODE, agregerPeriode, fusionnerProduitsSupprimes, jourDeParis, jourPlus, joursDe, periodesDe } from './ventes-calcul.ts';
import type { JourCalcule, JourLu, PeriodeAgregee } from './ventes-calcul.ts';

export const CLE_MAJ = 'ventes:maj';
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

export async function lireMaj(db: Pick<Db, 'select'>): Promise<Date | null> {
  const [l] = await db.select({ valeur: curseurs.valeur }).from(curseurs).where(eq(curseurs.cle, CLE_MAJ));
  if (l === undefined) return null;
  const d = new Date(l.valeur);
  if (Number.isNaN(d.getTime())) throw new Error(`${CLE_MAJ} : valeur illisible`);
  return d;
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

// Remplace le jour ENTIER (ses lignes produits puis son agrégat) et lève `a_refaire`, dans une seule transaction : un recalcul rejoué donne le même état
// (une commande supprimée n'y disparaît que si le jour est recalculé : une suppression n'avance pas updatedAt, voir jobs/ventes.ts). À n'appeler que pour un jour lu en entier.
export async function ecrireJour(db: Db, jour: string, c: JourCalcule, maintenant: Date): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(ventesJoursProduits).where(eq(ventesJoursProduits.jour, jour));
    const valeurs = { commandes: c.commandes, annulees: c.annulees, totalCentimes: c.totalCentimes, devise: c.devise, rembourseCentimes: c.rembourseCentimes, aRefaire: false, calculeLe: maintenant };
    await tx.insert(ventesJours).values({ jour, ...valeurs }).onConflictDoUpdate({ target: ventesJours.jour, set: valeurs });
    if (c.produits.length > 0) {
      await tx.insert(ventesJoursProduits).values(c.produits.map((p) => ({ jour, produitCle: p.cle, produitId: p.produitId, titre: p.titre, quantite: p.quantite })));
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
  joursARefaire: number; // toute la table, pour les détails techniques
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
  const [{ n: aRefaire } = { n: 0 }] = await db.select({ n: count() }).from(ventesJours).where(eq(ventesJours.aRefaire, true));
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

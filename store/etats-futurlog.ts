// État Futurlog gardé en base (docs/application.md §7, lot L3) : le passage, qui lit déjà GetShipments sur 60 jours, garde le dernier
// état de chaque commande vue ; l'application le lit d'ici au lieu d'appeler Futurlog à l'affichage (5 à 20 s mesurés).
// Aucune donnée personnelle : chaque entrée est reconstruite champ par champ (jamais une copie de l'objet du connecteur), sans lien de
// suivi (il porte souvent le code postal) ni lignes de produits.
import { asc, inArray, min, or, sql } from 'drizzle-orm';
import type { ExpeditionFuturlog } from '../connectors/futurlog.ts';
import { clesSuivies } from '../core/renvoi.ts';
import type { Db } from './db.ts';
import { etatsFuturlog, observationsColis } from './schema.ts';
import type { ExpeditionGardee } from './schema.ts';

const LOT = 500; // ≈ 3 700 commandes sur 60 jours : un upsert par lot, comme les observations de colis (jobs/passage.ts)

export function entreeGardee(e: ExpeditionFuturlog): ExpeditionGardee {
  return {
    etat: e.etat,
    codeEtat: e.codeEtat,
    colis: e.colis.map((c) => ({
      transporteur: c.transporteur, numeroSuivi: c.numeroSuivi, etat: c.etat, codeEtat: c.codeEtat, dateExpedition: c.dateExpedition,
    })),
  };
}

export interface LigneEtatFuturlog {
  commande: string;
  expeditions: ExpeditionGardee[];
  vuLe: Date;
  renvoi?: string; // RENVOI-SUIVI-1223 : référence du renvoi lu à la place de la commande (`19387BIS`) ; absente : la commande elle-même
}

// Index du passage (indexerParNumero : toutes les entrées d'un n°, dans l'ordre reçu) vers les lignes à garder.
export function lignesEtatsFuturlog(index: Map<string, ExpeditionFuturlog[]>, vuLe: Date): LigneEtatFuturlog[] {
  return [...index].map(([commande, liste]) => ({ commande, expeditions: liste.map(entreeGardee), vuLe }));
}

// Upsert : l'état vu remplace l'ancien, sauf s'il est plus ancien que celui gardé (jamais un retour en arrière).
export function requeteGarderEtats(db: Pick<Db, 'insert'>, lignes: LigneEtatFuturlog[]) {
  return db.insert(etatsFuturlog).values(lignes).onConflictDoUpdate({
    target: etatsFuturlog.commande,
    set: { expeditions: sql`excluded.expeditions`, vuLe: sql`excluded.vu_le` },
    setWhere: sql`excluded.vu_le >= ${etatsFuturlog.vuLe}`,
  });
}

export async function garderEtatsFuturlog(db: Db, lignes: LigneEtatFuturlog[]): Promise<number> {
  for (let i = 0; i < lignes.length; i += LOT) await requeteGarderEtats(db, lignes.slice(i, i + LOT));
  return lignes.length;
}

// --- Lectures de l'application ---

// Les commandes demandées et leurs renvois (`#19387BIS`, core/renvoi.ts).
const avecRenvois = (colonne: typeof etatsFuturlog.commande | typeof observationsColis.commande, commandes: string[]) =>
  or(inArray(colonne, commandes), inArray(sql`regexp_replace(${colonne}, 'BIS[BIS0-9]*$', '')`, commandes));

export function requeteEtatsFuturlog(db: Pick<Db, 'select'>, commandes: string[]) {
  return db.select().from(etatsFuturlog).where(avecRenvois(etatsFuturlog.commande, commandes)).orderBy(asc(etatsFuturlog.commande));
}

// Une ligne par commande demandée : celle de son dernier renvoi non annulé s'il y en a un, sous le n° de la commande et avec sa référence.
export function lignesSuivies<L extends { commande: string }>(lignes: readonly L[], commandes: readonly string[], codes: (l: L) => (number | null)[]): (L & { renvoi?: string })[] {
  const parCle = new Map(lignes.map((l) => [l.commande, l]));
  const cle = clesSuivies(new Map(lignes.map((l) => [l.commande, codes(l).map((codeEtat) => ({ codeEtat }))])));
  return [...new Set(commandes)].flatMap((n) => {
    const l = parCle.get(cle(n));
    return l === undefined ? [] : [l.commande === n ? l : { ...l, commande: n, renvoi: l.commande.replace(/^#/, '') }];
  });
}

export interface ObservationSuivie { commande: string; etat: number; etatDepuis: Date; derniereVue: Date; livreeVue: Date | null }
export async function observationsSuivies(db: Pick<Db, 'select'>, commandes: string[]): Promise<ObservationSuivie[]> {
  if (commandes.length === 0) return [];
  const lues = await db.select({
    commande: observationsColis.commande, etat: observationsColis.etat, etatDepuis: observationsColis.etatDepuis, derniereVue: observationsColis.derniereVue, livreeVue: observationsColis.livreeVueLe,
  }).from(observationsColis).where(avecRenvois(observationsColis.commande, commandes));
  return lignesSuivies(lues, commandes, (o) => [o.etat]);
}

// Premier état gardé (toutes commandes) : depuis quand le service garde l'état. null : rien de gardé encore.
export function requeteDebutDesEtats(db: Pick<Db, 'select'>) {
  return db.select({ le: min(etatsFuturlog.vuLe) }).from(etatsFuturlog);
}

export interface EtatsFuturlogLus {
  lignes: LigneEtatFuturlog[];
  depuis: Date | null; // premier état gardé : une commande absente n'a pas été vue depuis cette date
}

export async function etatsFuturlogDe(db: Pick<Db, 'select'>, commandes: string[]): Promise<EtatsFuturlogLus> {
  const lignes = commandes.length === 0 ? [] : lignesSuivies(await requeteEtatsFuturlog(db, commandes), commandes, (l) => l.expeditions.map((e) => e.codeEtat));
  const [debut] = await requeteDebutDesEtats(db);
  return { lignes, depuis: debut?.le ?? null };
}

const JOUR_MS = 86_400_000;

// Jours entiers écoulés depuis `depuis` (0 le jour même) : « vu il y a N jours » ou « pas vu par le service depuis N jours ».
export const joursDepuis = (depuis: Date, maintenant: Date): number => Math.max(0, Math.floor((maintenant.getTime() - depuis.getTime()) / JOUR_MS));

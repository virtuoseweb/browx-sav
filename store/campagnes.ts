// Campagnes SAV (docs/application.md §3, lot L9) : une campagne agit sur une SÉLECTION DE DOSSIERS EXISTANTS, chacun dans son propre fil avec la
// cliente. Jamais un envoi en masse hors fil, jamais une adresse qui n'a pas écrit au SAV. Ce module : critères fermés et validés, aperçu de la
// sélection en UNE requête (dossiers, fil retenu, blocages « jamais deux réponses »), écritures de la campagne et des issues par cible. Aucun
// texte : le texte d'une campagne `message` vit dans le navigateur le temps du traitement, puis dans les brouillons Gmail marqués (lot L6) ; la
// base n'en garde que l'empreinte. Aucune donnée personnelle dans `criteres` : des clés de listes fermées et des dates.
// La règle d'exclusion (quel blocage refuse, avec quel motif) est celle de la relance d'un fil (jobs/relance-fil.ts, motifRefusRelance), appliquée
// par application/lib/campagnes.ts aux tableaux lus ici.
import { and, asc, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { instantParis } from '../core/route/calendrier.ts';
import { MOTIFS_DU_GRAPHE } from '../core/route/graphe.ts';
import { ROUTES } from '../core/route/types.ts';
import type { Route } from '../core/route/types.ts';
import { ENVOIS_AUTO_EN_ATTENTE, FLUX } from './db.ts';
import type { Db } from './db.ts';
import { closEnSql } from './dossiers.ts';
import { TICKETS_F1_BLOQUANTS, faitsDe, motifFreres, sqlFaitsFreres } from './relance-fil.ts';
import { MOTIF_VERSION_REJEU } from './tableau.ts';
import { CIBLES_MAX, STATUTS_MANUEL_BLOQUANT, STATUTS_MANUEL_EN_ATTENTE, campagnes, campagnesCibles, envoisManuels, journalReglages } from './schema.ts';
import type { StatutEnvoi, StatutEnvoiManuel, StatutTicket, TypeCampagne } from './schema.ts';

export { CIBLES_MAX };
// Lignes lues par l'aperçu : au-delà, la sélection est trop large (affiner les critères), jamais tronquée en silence.
export const APERCU_MAX = 100;
import { CLE_CAMPAGNE_JOURNAL } from './reglages.ts';
export const CLE_CAMPAGNE = CLE_CAMPAGNE_JOURNAL; // ligne de journal_reglages : avant = type, après = « <id>:<nombre de cibles> »

// --- Critères ---

export interface Criteres {
  flux: string | null; // clé de FLUX (dossiers.flux)
  etat: 'ouvert' | 'clos' | null; // règle d'estClos (store/dossiers.ts)
  route: Route | null; // route de la dernière décision du dossier (ROUTES)
  motif: string | null; // motif de la dernière décision (MOTIFS_DU_GRAPHE)
  exception: 'oui' | 'non' | null; // dernière décision en exception aujourd'hui (route_aujourdhui)
  du: string | null; // dernière activité du dossier (dossiers.maj_le : décision, rattachement ou relance ; pas la date du message), jour de Paris (AAAA-MM-JJ), inclus
  au: string | null; // idem, inclus
  commande: 'oui' | 'non' | null; // le dossier cite une commande (dossiers.commande)
}

export const CRITERES_VIDES: Criteres = { flux: null, etat: null, route: null, motif: null, exception: null, du: null, au: null, commande: null };

export class RefusCritere extends Error {
  code: string;
  constructor(code: string) {
    super(`critère refusé (${code})`);
    this.name = 'RefusCritere';
    this.code = code;
  }
}

const JOUR = /^(\d{4})-(\d{2})-(\d{2})$/;
function jour(v: string, code: string): string {
  const m = JOUR.exec(v);
  if (!m) throw new RefusCritere(code);
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (d.getUTCFullYear() !== Number(m[1]) || d.getUTCMonth() !== Number(m[2]) - 1 || d.getUTCDate() !== Number(m[3])) throw new RefusCritere(code);
  return v;
}

// Listes fermées : une valeur hors liste est REFUSÉE (jamais ignorée, jamais passée à la requête). Champ vide ou absent : pas de filtre.
export function validerCriteres(brut: Record<string, string | undefined>): Criteres {
  const v = (k: string): string | null => {
    const x = brut[k]?.trim() ?? '';
    return x === '' ? null : x;
  };
  const dans = <T extends string>(k: string, liste: readonly T[]): T | null => {
    const x = v(k);
    if (x !== null && !(liste as readonly string[]).includes(x)) throw new RefusCritere(`${k}_inconnu`);
    return x as T | null;
  };
  const c: Criteres = {
    flux: dans('flux', FLUX), etat: dans('etat', ['ouvert', 'clos'] as const), route: dans('route', ROUTES), motif: dans('motif', MOTIFS_DU_GRAPHE),
    exception: dans('exception', ['oui', 'non'] as const), du: v('du') === null ? null : jour(v('du')!, 'du_invalide'),
    au: v('au') === null ? null : jour(v('au')!, 'au_invalide'), commande: dans('commande', ['oui', 'non'] as const),
  };
  if (c.du !== null && c.au !== null && c.du > c.au) throw new RefusCritere('dates_inversees');
  return c;
}

// Bornes d'un jour de Paris : [minuit, minuit suivant).
function bornesDuJour(j: string): { debut: Date; fin: Date } {
  const [a, m, d] = j.split('-').map(Number) as [number, number, number];
  const suivant = new Date(Date.UTC(a, m - 1, d + 1));
  return { debut: instantParis(a, m, d, 0, 0), fin: instantParis(suivant.getUTCFullYear(), suivant.getUTCMonth() + 1, suivant.getUTCDate(), 0, 0) };
}

// --- Aperçu : une requête ---

// Une ligne par dossier retenu par les critères. `filId` : le fil de la dernière décision non rejeu du dossier, sinon le fil du dossier le plus
// récemment mis à jour (fils.maj_le, puis id) ; null : dossier sans fil. Les tableaux de statuts sont les blocages du fil retenu (mêmes listes
// que la relance d'un fil, store/relance-fil.ts), `autreFil` ceux des autres fils de CE dossier (lot L12, jamais deux réponses par dossier) ; jamais l'empreinte du demandeur : sa présence, et `groupeDemandeur`, un numéro opaque égal
// pour deux dossiers de la même cliente DANS CETTE requête (dense_rank), qui sert à n'en cibler qu'un.
export interface LigneApercu {
  dossierId: number;
  avecDemandeur: boolean;
  flux: string | null;
  commande: string | null;
  majLe: Date;
  closLe: Date | null;
  filId: string | null;
  nbFils: number;
  groupeDemandeur: number | null;
  route: string | null;
  motif: string | null;
  routeAujourdhui: string | null;
  autos: StatutEnvoi[];
  manuels: StatutEnvoiManuel[];
  ticketsF1: StatutTicket[];
  // Lot L12 : une réponse est en cours sur un autre fil du dossier de la cible (store/relance-fil.ts) ; toujours rempli par ligneApercu, optionnel
  // pour les doublures des tests de l'application.
  autreFil?: boolean;
}

const liste = (valeurs: readonly string[]) => sql.raw(valeurs.map((v) => `'${v}'`).join(', '));

// Noms qualifiés écrits en clair (alias « d », « der », « cible ») : dans un sql`` drizzle rend une colonne sans sa table, et une sous-requête
// corrélée comparerait alors une ligne à elle-même sans erreur. Les valeurs reçues passent en paramètres ; les listes sont des constantes.
export function requeteApercu(c: Criteres, maintenant: Date, limite = APERCU_MAX + 1): SQL {
  // Règle d'estClos (store/dossiers.ts closEnSql, G13-LECTURES) : une réclamation Futurlog ouverte garde le dossier ouvert au-delà de 30 jours.
  const ouvert = sql`(not ${closEnSql(maintenant, { id: sql`"d"."id"`, closLe: sql`"d"."clos_le"`, majLe: sql`"d"."maj_le"` })})`;
  const conditions: SQL[] = [];
  if (c.flux !== null) conditions.push(sql`"d"."flux" = ${c.flux}`);
  if (c.etat === 'ouvert') conditions.push(ouvert);
  if (c.etat === 'clos') conditions.push(sql`not ${ouvert}`);
  if (c.route !== null) conditions.push(sql`"der"."route" = ${c.route}`);
  if (c.motif !== null) conditions.push(sql`"der"."motif" = ${c.motif}`);
  if (c.exception === 'oui') conditions.push(sql`"der"."route_aujourdhui" = 'exception'`);
  if (c.exception === 'non') conditions.push(sql`"der"."route_aujourdhui" is distinct from 'exception'`);
  if (c.du !== null) conditions.push(sql`"d"."maj_le" >= ${bornesDuJour(c.du).debut.toISOString()}`);
  if (c.au !== null) conditions.push(sql`"d"."maj_le" < ${bornesDuJour(c.au).fin.toISOString()}`);
  if (c.commande === 'oui') conditions.push(sql`"d"."commande" is not null`);
  if (c.commande === 'non') conditions.push(sql`"d"."commande" is null`);
  const filtre = conditions.length === 0 ? sql`true` : sql.join(conditions, sql` and `);
  return sql`select "d"."id" as "dossier_id", ("d"."demandeur_hache" is not null) as "avec_demandeur", "d"."flux" as "flux", "d"."commande" as "commande",
  "d"."maj_le" as "maj_le", "d"."clos_le" as "clos_le", "cible"."fil_id" as "fil_id",
  (select count(*)::int from "dossiers_fils" as "df_n" where "df_n"."dossier_id" = "d"."id") as "nb_fils",
  case when "d"."demandeur_hache" is null then null else dense_rank() over (order by "d"."demandeur_hache") end::int as "groupe_demandeur",
  "der"."route" as "route", "der"."motif" as "motif", "der"."route_aujourdhui" as "route_aujourdhui",
  array(select "e"."statut" from "envois" as "e" where "e"."fil_id" = "cible"."fil_id" and "e"."statut" in (${liste(ENVOIS_AUTO_EN_ATTENTE)})) as "autos",
  array(select "m"."statut" from "envois_manuels" as "m" where "m"."fil_id" = "cible"."fil_id" and "m"."statut" in (${liste(STATUTS_MANUEL_BLOQUANT)})) as "manuels",
  array(select "t"."statut" from "tickets" as "t" inner join "decisions" as "td" on "td"."id" = "t"."decision_id"
    where "td"."fil_id" = "cible"."fil_id" and "t"."code_action" = 'F1' and "t"."statut" in (${liste(TICKETS_F1_BLOQUANTS)})) as "tickets_f1",
  ${sqlFaitsFreres(sql`"cible"."fil_id"`, sql`"d"."id"`, null)}
from "dossiers" as "d"
left join lateral (select "x"."fil_id", "x"."route", "x"."motif", "x"."route_aujourdhui" from "decisions" as "x"
  where "x"."dossier_id" = "d"."id" and not "x"."version_routeur" like ${MOTIF_VERSION_REJEU} order by "x"."decide_le" desc, "x"."id" desc limit 1) as "der" on true
left join lateral (select coalesce("der"."fil_id", (select "df"."fil_id" from "dossiers_fils" as "df" inner join "fils" as "f" on "f"."id" = "df"."fil_id"
  where "df"."dossier_id" = "d"."id" order by "f"."maj_le" desc, "f"."id" desc limit 1)) as "fil_id") as "cible" on true
where ${filtre}
order by "d"."maj_le" desc, "d"."id" desc
limit ${limite}`;
}

// --- Suggestions : groupes de demandes ouvertes qui attendent la même chose ---

// Groupes candidats, en SQL pur (aucun modèle) : les lignes de l'aperçu lui-même (requeteApercu : mêmes critères, mêmes blocages lus) des demandes
// ouvertes dont la dernière décision est encore une exception, regroupées par (flux, dernière réponse, dernier motif). Chaque colonne de la clé est
// un critère exprimable : une valeur absente ou hors des listes fermées (motif historique) écarte le groupe, jamais un critère vide qui élargirait
// la sélection. Deux demandes au moins, sans fil, sans demandeur ni blocage « jamais deux réponses » (les mêmes colonnes que exclusionDe).
// Le nombre ici est un majorant : l'aperçu retire ensuite un fil ou une cliente déjà ciblés (apercuDe), qui donne le nombre affiché.
export const GROUPES_SUGGERES_MAX = 8;
export const LIGNES_SUGGESTIONS_MAX = 5000;
export interface GroupeSuggere { flux: string; route: Route; motif: string; nombre: number }

export const criteresDuGroupe = (g: Pick<GroupeSuggere, 'flux' | 'route' | 'motif'>): Criteres => ({
  ...CRITERES_VIDES, flux: g.flux, etat: 'ouvert', route: g.route, motif: g.motif, exception: 'oui',
});

export function requeteGroupesSuggeres(maintenant: Date, groupes = GROUPES_SUGGERES_MAX): SQL {
  const base = { ...CRITERES_VIDES, etat: 'ouvert' as const, exception: 'oui' as const };
  return sql`select "a"."flux" as "flux", "a"."route" as "route", "a"."motif" as "motif", count(*)::int as "nombre"
from (${requeteApercu(base, maintenant, LIGNES_SUGGESTIONS_MAX)}) as "a"
where "a"."flux" in (${liste(FLUX)}) and "a"."route" in (${liste(ROUTES)}) and "a"."motif" in (${liste(MOTIFS_DU_GRAPHE)})
  and "a"."fil_id" is not null and "a"."avec_demandeur"
  and cardinality("a"."autos") = 0 and cardinality("a"."manuels") = 0 and cardinality("a"."tickets_f1") = 0
  and cardinality("a"."fr_autos") = 0 and cardinality("a"."fr_manuels") = 0 and cardinality("a"."fr_tickets") = 0
group by "a"."flux", "a"."route", "a"."motif" having count(*) >= 2
order by count(*) desc, "a"."flux", "a"."route", "a"."motif"
limit ${groupes}`;
}

export async function lireGroupesSuggeres(db: Pick<Db, 'execute'>, maintenant: Date): Promise<GroupeSuggere[]> {
  const lignes = await db.execute(requeteGroupesSuggeres(maintenant));
  return [...lignes].map((r) => {
    const x = r as Record<string, unknown>;
    return { flux: String(x.flux), route: String(x.route) as Route, motif: String(x.motif), nombre: Number(x.nombre) };
  });
}

// Tableau Postgres : rendu en tableau par le pilote ; texte « {a,b} » si un pilote le laisse brut.
function tableau<T extends string>(v: unknown): T[] {
  if (Array.isArray(v)) return v as T[];
  if (typeof v === 'string') return v.replace(/^\{|\}$/g, '').split(',').filter((x) => x !== '') as T[];
  return [];
}
const date = (v: unknown): Date => (v instanceof Date ? v : new Date(String(v)));

export function ligneApercu(r: Record<string, unknown>): LigneApercu {
  return {
    dossierId: Number(r.dossier_id), avecDemandeur: r.avec_demandeur === true || r.avec_demandeur === 't', flux: (r.flux as string | null) ?? null,
    commande: (r.commande as string | null) ?? null, majLe: date(r.maj_le), closLe: r.clos_le == null ? null : date(r.clos_le),
    filId: (r.fil_id as string | null) ?? null, nbFils: Number(r.nb_fils ?? 0), groupeDemandeur: r.groupe_demandeur == null ? null : Number(r.groupe_demandeur), route: (r.route as string | null) ?? null, motif: (r.motif as string | null) ?? null,
    routeAujourdhui: (r.route_aujourdhui as string | null) ?? null, autos: tableau(r.autos), manuels: tableau(r.manuels), ticketsF1: tableau(r.tickets_f1),
    // Lot L14 : la règle du dossier, garde `relance` (store/relance-fil.ts) : frères du dossier de la ligne ET du dossier courant du fil cible.
    autreFil: motifFreres(faitsDe(r), 'relance') !== null,
  };
}

export async function lireApercu(db: Pick<Db, 'execute'>, c: Criteres, maintenant: Date): Promise<LigneApercu[]> {
  const lignes = await db.execute(requeteApercu(c, maintenant));
  return [...lignes].map((r) => ligneApercu(r as Record<string, unknown>));
}

// --- Écritures de la campagne ---

export interface NouvelleCampagne {
  type: TypeCampagne;
  auteur: string;
  criteres: Criteres;
  empreinte: string | null; // `message` seulement
  cibles: { dossierId: number; filId: string }[];
  // `message` seulement (migration 0091, voie B) : case « Ouvrir aussi la réclamation Futurlog de chaque commande », gardée ici une fois pour toutes.
  reclamation?: boolean;
}

// Campagne, cibles et ligne de journal dans une seule transaction. Le nombre de cibles est borné par la contrainte (1 à 50) ET ici.
export async function creerCampagneEnBase(db: Db, n: NouvelleCampagne): Promise<{ id: number; journalId: number }> {
  if (n.cibles.length < 1 || n.cibles.length > CIBLES_MAX) throw new RefusCritere('nombre_de_cibles');
  return db.transaction(async (tx) => {
    const [c] = await tx.insert(campagnes).values({
      type: n.type, auteur: n.auteur, criteres: { ...n.criteres }, empreinte: n.empreinte, nbCibles: n.cibles.length, reclamationF1: n.type === 'message' && n.reclamation === true,
    }).returning({ id: campagnes.id });
    await tx.insert(campagnesCibles).values(n.cibles.map((x) => ({ campagneId: c!.id, dossierId: x.dossierId, filId: x.filId })));
    const [j] = await tx.insert(journalReglages).values({ auteur: n.auteur, cle: CLE_CAMPAGNE, avant: n.type, apres: `${c!.id}:${n.cibles.length}`, motif: 'demande' })
      .returning({ id: journalReglages.id });
    return { id: c!.id, journalId: j!.id };
  });
}

export function requeteCampagne(db: Pick<Db, 'select'>, id: number) {
  return db.select({
    id: campagnes.id, type: campagnes.type, auteur: campagnes.auteur, creeLe: campagnes.creeLe, criteres: campagnes.criteres, empreinte: campagnes.empreinte,
    nbCibles: campagnes.nbCibles, statut: campagnes.statut, reclamationF1: campagnes.reclamationF1,
  }).from(campagnes).where(eq(campagnes.id, id));
}

export function requeteCiblesDe(db: Pick<Db, 'select'>, id: number) {
  return db.select({ dossierId: campagnesCibles.dossierId, filId: campagnesCibles.filId, issue: campagnesCibles.issue, majLe: campagnesCibles.majLe })
    .from(campagnesCibles).where(eq(campagnesCibles.campagneId, id)).orderBy(asc(campagnesCibles.dossierId), asc(campagnesCibles.filId));
}

// Liste : une requête, issues comptées par campagne (objet { issue: nombre }, « a_traiter » pour une cible sans issue). Lot L12 : pour une campagne
// `message`, l'issue d'une cible est le sort de son message (`message_<statut>` de sa dernière ligne envois_manuels, voir issueSuivie), et `enAttente`
// compte ses messages encore en attente d'envoi (STATUTS_MANUEL_EN_ATTENTE).
export function requeteCampagnes(db: Pick<Db, 'select'>, limite: number) {
  const issues = sql<Record<string, number>>`(select coalesce(jsonb_object_agg("q"."i", "q"."n"), '{}'::jsonb) from (select coalesce(
      case when "campagnes"."type" = 'message' then (select 'message_' || "mc"."statut" from "envois_manuels" as "mc"
        where "mc"."campagne_id" = "cc"."campagne_id" and "mc"."fil_id" = "cc"."fil_id" order by "mc"."id" desc limit 1) end,
      "cc"."issue", 'a_traiter') as "i", count(*)::int as "n"
    from "campagnes_cibles" as "cc" where "cc"."campagne_id" = "campagnes"."id" group by 1) as "q")`;
  const enAttente = sql<number>`(select count(*)::int from "envois_manuels" as "ma" where "ma"."campagne_id" = "campagnes"."id" and "ma"."statut" in (${liste(STATUTS_MANUEL_EN_ATTENTE)}))`.mapWith(Number);
  return db.select({ id: campagnes.id, type: campagnes.type, auteur: campagnes.auteur, creeLe: campagnes.creeLe, nbCibles: campagnes.nbCibles, statut: campagnes.statut, issues, enAttente })
    .from(campagnes).orderBy(desc(campagnes.id)).limit(limite);
}

// --- Suivi d'une campagne `message` (lot L12) ---
// La cible ne garde que l'issue de sa création (`planifie` : le brouillon est prêt) ; le message part ensuite au passage. Son sort se lit dans SA
// ligne envois_manuels (campagne_id, fil ; la plus récente) : planifié, en cours d'envoi, envoyé, annulé, en échec, d'issue incertaine.
export function requeteManuelsDeLaCampagne(db: Pick<Db, 'select'>, id: number) {
  return db.select({ id: envoisManuels.id, filId: envoisManuels.filId, statut: envoisManuels.statut }).from(envoisManuels)
    .where(eq(envoisManuels.campagneId, id)).orderBy(asc(envoisManuels.id));
}

// Dernière ligne par fil (lignes triées par id).
export function suiviDesMessages(lignes: { filId: string; statut: StatutEnvoiManuel }[]): Map<string, StatutEnvoiManuel> {
  return new Map(lignes.map((l) => [l.filId, l.statut]));
}

// Issue affichée d'une cible : le sort de son message pour une campagne `message` (`message_<statut>`), sinon l'issue écrite.
export function issueSuivie(type: TypeCampagne, issue: string | null, manuel: StatutEnvoiManuel | undefined): string | null {
  return type === 'message' && manuel !== undefined ? `message_${manuel}` : issue;
}

// Messages de la campagne qui attendent encore leur envoi : tant qu'il en reste, la campagne n'est pas affichée « terminée ».
export const messagesEnAttente = (suivi: ReadonlyMap<string, StatutEnvoiManuel>): number =>
  [...suivi.values()].filter((s) => (STATUTS_MANUEL_EN_ATTENTE as readonly string[]).includes(s)).length;

// Prise d'une cible (campagne `message`) : sans issue, ou restée `en_cours` plus de 2 minutes (onglet fermé en route). Atomique : deux onglets
// ne traitent jamais la même cible en même temps. Rend le dossier de la cible, lu en base (jamais posté).
export const REPRISE_EN_COURS_MS = 2 * 60_000;
export function requetePrendreCible(db: Pick<Db, 'update'>, campagneId: number, filId: string, maintenant: Date) {
  const avant = new Date(maintenant.getTime() - REPRISE_EN_COURS_MS);
  return db.update(campagnesCibles).set({ issue: 'en_cours', majLe: sql`now()` })
    .where(and(eq(campagnesCibles.campagneId, campagneId), eq(campagnesCibles.filId, filId),
      or(isNull(campagnesCibles.issue), and(eq(campagnesCibles.issue, 'en_cours'), sql`${campagnesCibles.majLe} < ${avant.toISOString()}`))))
    .returning({ dossierId: campagnesCibles.dossierId, filId: campagnesCibles.filId });
}

// Issue écrite une fois : seulement sur une cible sans issue ou `en_cours`.
export const ISSUE = /^[a-z0-9_:]{1,80}$/;
export function issueCourte(issue: string): string {
  const i = issue.toLowerCase().replace(/[^a-z0-9_:]/g, '_').slice(0, 80);
  return ISSUE.test(i) ? i : 'inconnue';
}
export function requeteEcrireIssue(db: Pick<Db, 'update'>, campagneId: number, filId: string, issue: string) {
  return db.update(campagnesCibles).set({ issue: issueCourte(issue), majLe: sql`now()` })
    .where(and(eq(campagnesCibles.campagneId, campagneId), eq(campagnesCibles.filId, filId), or(isNull(campagnesCibles.issue), eq(campagnesCibles.issue, 'en_cours'))))
    .returning({ filId: campagnesCibles.filId });
}

// Refus passager (arrêt, envoi manuel coupé, Gmail indisponible) : la cible redevient « à traiter », pour la reprise.
export function requeteLibererCible(db: Pick<Db, 'update'>, campagneId: number, filId: string) {
  return db.update(campagnesCibles).set({ issue: null, majLe: sql`now()` })
    .where(and(eq(campagnesCibles.campagneId, campagneId), eq(campagnesCibles.filId, filId), eq(campagnesCibles.issue, 'en_cours')))
    .returning({ filId: campagnesCibles.filId });
}

// Reprise : la ligne d'envoi manuel déjà née de cette campagne sur ce fil (onglet coupé après la création du brouillon) ; son statut fait l'issue.
export function requeteManuelDeLaCible(db: Pick<Db, 'select'>, campagneId: number, filId: string) {
  return db.select({ id: envoisManuels.id, statut: envoisManuels.statut }).from(envoisManuels)
    .where(and(eq(envoisManuels.campagneId, campagneId), eq(envoisManuels.filId, filId))).orderBy(desc(envoisManuels.id)).limit(1);
}

// Fin de campagne : `en_cours` devient `terminee` une seule fois (un double clic ne lance pas deux passages), et SEULEMENT si plus aucune cible
// n'est à traiter ni en cours : une cible prise par un onglet fermé reste reprenable, jamais abandonnée sous une campagne close.
export function requeteTerminer(db: Pick<Db, 'update'>, id: number) {
  return db.update(campagnes).set({ statut: 'terminee' }).where(and(eq(campagnes.id, id), eq(campagnes.statut, 'en_cours'),
    sql`not exists (select 1 from "campagnes_cibles" as "r" where "r"."campagne_id" = ${id} and ("r"."issue" is null or "r"."issue" = 'en_cours'))`))
    .returning({ id: campagnes.id });
}

// Relance du passage d'une campagne `relance` depuis l'application (admin) : intention journalisée avant l'appel, comme la création ; l'issue de
// l'appel GitHub est posée ensuite par noterIssueLancement sur la même ligne. avant = « reprise », après = « <id>:<cibles sans issue> ».
export async function journaliserRelanceCampagne(db: Db, d: { auteur: string; id: number; restantes: number }): Promise<number> {
  const [j] = await db.insert(journalReglages).values({ auteur: d.auteur, cle: CLE_CAMPAGNE, avant: 'reprise', apres: `${d.id}:${d.restantes}`, motif: 'demande' })
    .returning({ id: journalReglages.id });
  return j!.id;
}

// Identifiant de campagne posté, lu dans une URL ou passé au passage : entier positif, 9 chiffres au plus (une seule règle, application et job).
export const ID_CAMPAGNE = /^[1-9]\d{0,8}$/;

// --- Passage `campagne` (jobs/passage.ts) ---

// Cibles à relancer : celles d'une campagne `relance` encore sans issue. Campagne inconnue ou d'un autre type : aucune ligne (le passage refuse).
export function requeteCiblesARelancer(db: Pick<Db, 'select'>, id: number) {
  return db.select({ filId: campagnesCibles.filId }).from(campagnesCibles).innerJoin(campagnes, eq(campagnes.id, campagnesCibles.campagneId))
    .where(and(eq(campagnes.id, id), eq(campagnes.type, 'relance'), isNull(campagnesCibles.issue))).orderBy(asc(campagnesCibles.filId));
}

export function requeteTypeCampagne(db: Pick<Db, 'select'>, id: number) {
  return db.select({ type: campagnes.type, statut: campagnes.statut }).from(campagnes).where(eq(campagnes.id, id));
}

// Issues du passage, puis la campagne close si plus aucune cible n'attend ; une transaction.
export async function ecrireIssuesPassage(db: Db, id: number, issues: ReadonlyMap<string, string>): Promise<number> {
  return db.transaction(async (tx) => {
    let n = 0;
    for (const [filId, issue] of issues) n += (await requeteEcrireIssue(tx, id, filId, issue)).length;
    const restantes = await tx.select({ filId: campagnesCibles.filId }).from(campagnesCibles)
      .where(and(eq(campagnesCibles.campagneId, id), or(isNull(campagnesCibles.issue), eq(campagnesCibles.issue, 'en_cours')))).limit(1);
    if (restantes.length === 0) await requeteTerminer(tx, id);
    return n;
  });
}

// --- Chronologie d'un dossier (store/vue-client.ts) ---

export function requeteCampagnesDesDossiers(db: Pick<Db, 'select'>, dossierIds: number[]) {
  return db.select({
    campagneId: campagnes.id, dossierId: campagnesCibles.dossierId, filId: campagnesCibles.filId, type: campagnes.type, auteur: campagnes.auteur,
    creeLe: campagnes.creeLe, issue: campagnesCibles.issue,
  }).from(campagnesCibles).innerJoin(campagnes, eq(campagnes.id, campagnesCibles.campagneId)).where(inArray(campagnesCibles.dossierId, dossierIds));
}

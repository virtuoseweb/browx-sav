// Accès à la base du service (Postgres, Neon). DATABASE_URL est lue par l'appelant, jamais ici.
// Aucun texte client ne transite : seulement des identifiants, des codes, des dates et des états.
import { and, eq, gt, ne, not, like, or, sql as sqlBrut } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { hmac } from '../core/hachage.ts';
import type { EtatFil, Sortie, SortieClassifieur } from '../core/route/types.ts';
import { curseurs, decisions, fils, observationsColis, parametres, passages } from './schema.ts';
import type { ModePassage, StatutPassage } from './schema.ts';

export type Db = PostgresJsDatabase;

export interface Base {
  sql: ReturnType<typeof postgres>;
  db: Db;
  fermer(): Promise<void>;
}

// --- Connexion ---

// Le verrou est lié à la session : un pooleur Neon (hôte `-pooler`, PgBouncer en mode transaction) le perdrait
// en silence, donc l'URL directe est exigée. `channel_binding` est retiré : postgres.js le transmettrait comme
// paramètre de démarrage et Postgres le refuserait. L'URL n'apparaît jamais dans un message d'erreur (secret).
export function normaliserUrl(url: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new Error('DATABASE_URL absente ou illisible');
  }
  if (u.protocol !== 'postgres:' && u.protocol !== 'postgresql:') throw new Error('DATABASE_URL : schéma postgres attendu');
  if (u.hostname.includes('-pooler')) throw new Error('DATABASE_URL : URL directe exigée (hôte -pooler refusé, il casse le verrou)');
  u.searchParams.delete('channel_binding');
  return u.toString();
}

// Une seule connexion : le passage est séquentiel et le verrou de session doit rester sur la même. Pas de recyclage
// de la connexion (max_lifetime) pendant un passage, sinon le verrou partirait avec elle.
export function ouvrir(url: string): Base {
  const client = postgres(normaliserUrl(url), { max: 1, max_lifetime: null });
  return { sql: client, db: drizzle({ client }), fermer: () => client.end({ timeout: 5 }) };
}

// --- Verrou : un passage refuse de démarrer si un autre tourne ---

const CLE_VERROU = 'browx-sav:passage';

// Exécuteur minimal (étiquette de gabarit postgres.js), pour que le verrou se teste avec un faux.
type Requete = (chaines: TemplateStringsArray, ...valeurs: unknown[]) => PromiseLike<Record<string, unknown>[]>;

// true si le verrou est pris, false si un autre passage le tient. Postgres le libère seul si la connexion meurt.
export async function verrouiller(sql: Requete): Promise<boolean> {
  const [ligne] = await sql`select pg_try_advisory_lock(hashtext(${CLE_VERROU})) as ok`;
  return ligne?.ok === true;
}

export async function deverrouiller(sql: Requete): Promise<boolean> {
  const [ligne] = await sql`select pg_advisory_unlock(hashtext(${CLE_VERROU})) as ok`;
  return ligne?.ok === true;
}

// --- Tables exigées ---

// Les CLI manuels (jobs/nettoyer.ts, jobs/ticket-essai.ts) ne migrent pas : ils vérifient que leurs tables existent, sinon
// s'arrêtent sur la commande à lancer. Seuls store/migrer.ts et le passage planifié appliquent les migrations.
export async function exigerTables(sql: Requete, noms: string[]): Promise<void> {
  // Un seul paramètre texte (noms sans virgule) : aucune dépendance à la sérialisation des tableaux de postgres.js.
  const [ligne] = await sql`select coalesce(array_agg(n), '{}') as absentes from unnest(string_to_array(${noms.join(',')}, ',')) as n where to_regclass('public.' || n) is null`;
  const absentes = (ligne?.absentes ?? []) as string[];
  if (absentes.length > 0) throw new Error(`tables absentes : ${absentes.join(', ')} ; lancer node --env-file=.env store/migrer.ts`);
}

// --- Passages et curseurs ---

// Appelée après `verrouiller` : tout passage resté « en_cours » est mort (le verrou le prouve) et passe en échec.
export async function demarrerPassage(db: Db, mode: ModePassage = 'ombre'): Promise<number> {
  return db.transaction(async (tx) => {
    await tx.update(passages).set({ statut: 'echec', fin: sqlBrut`now()`, erreur: 'interrompu' }).where(eq(passages.statut, 'en_cours'));
    const [ligne] = await tx.insert(passages).values({ mode }).returning({ id: passages.id });
    return ligne.id;
  });
}

const CODE_SUR = /^[A-Za-z0-9_:.-]{1,100}$/;

// Erreur courte (200 caractères au plus) : le nom de l'erreur et son code s'il est sûr, jamais le message,
// qui peut citer le contenu d'un e-mail ou d'une réponse d'API.
export function erreurCourte(erreur: unknown): string {
  if (typeof erreur === 'string') return CODE_SUR.test(erreur) ? erreur : 'erreur';
  if (erreur === null || typeof erreur !== 'object') return 'erreur';
  const { name, code } = erreur as { name?: unknown; code?: unknown };
  const nom = typeof name === 'string' && /^[A-Za-z_]{1,60}$/.test(name) ? name : 'Error';
  return typeof code === 'string' && /^[A-Za-z_]{1,40}$/.test(code) ? `${nom}:${code}` : nom;
}

export interface BilanPassage {
  statut: Exclude<StatutPassage, 'en_cours'>;
  comptes?: Record<string, number>;
  erreur?: unknown;
  // Instant ISO lu par source, par exemple { gmail: '...', futurlog: '...' }. Écrits seulement si le passage réussit,
  // dans la même transaction que sa clôture : un passage en échec ne peut pas faire avancer un curseur.
  curseurs?: Record<string, string>;
}

export async function clorePassage(db: Db, id: number, bilan: BilanPassage): Promise<void> {
  await db.transaction(async (tx) => {
    const clos = await tx.update(passages)
      .set({
        statut: bilan.statut,
        fin: sqlBrut`now()`,
        comptes: bilan.comptes ?? null,
        erreur: bilan.erreur === undefined ? null : erreurCourte(bilan.erreur),
      })
      .where(and(eq(passages.id, id), eq(passages.statut, 'en_cours')))
      .returning({ id: passages.id });
    if (clos.length === 0) throw new Error(`passage ${id} introuvable ou déjà clos`);
    if (bilan.statut !== 'reussi') return;
    for (const [cle, valeur] of Object.entries(bilan.curseurs ?? {})) {
      await tx.insert(curseurs).values({ cle, valeur, passageId: id })
        .onConflictDoUpdate({ target: curseurs.cle, set: { valeur, passageId: id, majLe: sqlBrut`now()` } });
    }
  });
}

export async function lireCurseur(db: Db, cle: string): Promise<string | null> {
  const [ligne] = await db.select({ valeur: curseurs.valeur }).from(curseurs).where(eq(curseurs.cle, cle));
  return ligne?.valeur ?? null;
}

// --- Paramètres et interrupteur d'arrêt ---

const CLE_INTERRUPTEUR = 'interrupteur_arret';

// Ligne absente = pas d'arrêt demandé (le mode ombre n'écrit rien dehors de toute façon). Une valeur inconnue
// ou une lecture en échec lève : on ne suppose jamais l'état de l'interrupteur.
export async function lireInterrupteur(db: Db): Promise<boolean> {
  const [ligne] = await db.select({ valeur: parametres.valeur }).from(parametres).where(eq(parametres.cle, CLE_INTERRUPTEUR));
  if (!ligne) return false;
  if (ligne.valeur === 'oui') return true;
  if (ligne.valeur === 'non') return false;
  throw new Error('interrupteur_arret : valeur inconnue');
}

export async function ecrireInterrupteur(db: Db, arret: boolean): Promise<void> {
  const valeur = arret ? 'oui' : 'non';
  await db.insert(parametres).values({ cle: CLE_INTERRUPTEUR, valeur })
    .onConflictDoUpdate({ target: parametres.cle, set: { valeur, majLe: sqlBrut`now()` } });
}

// --- Fils ---

export interface EtatDuFil {
  etat: EtatFil;
  dernierMessage: string | null;
}

// null : fil jamais vu (l'appelant le traite comme NOUVEAU).
export async function etatDuFil(db: Db, filId: string): Promise<EtatDuFil | null> {
  const [ligne] = await db.select({ etat: fils.etat, dernierMessage: fils.dernierMessage }).from(fils).where(eq(fils.id, filId));
  return ligne ?? null;
}

// Une décision ou un état écrit remet le compteur d'échecs à 0 : il ne compte que les passages en échec de suite.
export async function ecrireEtatFil(db: Db, filId: string, etat: EtatFil, dernierMessage: string | null): Promise<void> {
  await db.insert(fils).values({ id: filId, etat, dernierMessage, echecs: 0 })
    .onConflictDoUpdate({ target: fils.id, set: { etat, dernierMessage, echecs: 0, majLe: sqlBrut`now()` } });
}

// Requête seule (le test lit son SQL) : ajoute un échec au fil, créé s'il manque, et rend le nouveau total.
export function requeteEchec(db: Pick<Db, 'insert'>, filId: string) {
  return db.insert(fils).values({ id: filId, echecs: 1 })
    .onConflictDoUpdate({ target: fils.id, set: { echecs: sqlBrut`${fils.echecs} + 1`, majLe: sqlBrut`now()` } })
    .returning({ echecs: fils.echecs });
}

export async function compterEchec(db: Db, filId: string): Promise<number> {
  const [ligne] = await requeteEchec(db, filId);
  return ligne.echecs;
}

// --- Décisions ---

// Identité du demandeur en base (R4, R11 f) : HMAC-SHA256 à clé (core/hachage.ts, SAV_CLE_HACHAGE) de l'adresse en minuscules ;
// jamais l'adresse elle-même, et pas un sha256 nu qu'un dictionnaire d'adresses retrouverait. La clé n'est exigée qu'à l'appel.
// Adresse vide (formulaire sans Reply-To) : null, pour que tous les fils sans demandeur ne deviennent pas un même client.
export function hacherDemandeur(adresse: string): string | null {
  const a = adresse.trim().toLowerCase();
  return a === '' ? null : hmac(a);
}

export interface DecisionEntree {
  passageId: number;
  filId: string;
  messageGmail: string;
  versionRouteur: string;
  sortie: Sortie;
  A: SortieClassifieur | null;
  B: SortieClassifieur | null;
  tokens: { entree: number; sortie: number } | null;
  demandeurHache: string | null;
  numerosExtraits: string[]; // '#15400', déjà normalisés par l'appelant
}

export function ligneDecision(d: DecisionEntree): typeof decisions.$inferInsert {
  return {
    passageId: d.passageId,
    filId: d.filId,
    messageGmail: d.messageGmail,
    versionRouteur: d.versionRouteur,
    route: d.sortie.route,
    routeAujourdhui: d.sortie.routeAujourdhui,
    codeMessage: d.sortie.codeMessage,
    actions: d.sortie.actions,
    motif: d.sortie.motif,
    regle: d.sortie.regle,
    urgente: d.sortie.urgente,
    numeroRetenu: d.sortie.diagnostic.numeroRetenu,
    numerosExtraits: d.numerosExtraits,
    demandeurHache: d.demandeurHache,
    variante: d.sortie.variante,
    modele: d.sortie.modele,
    prenomPresent: d.sortie.prenom !== null,
    langue: d.A?.langue ?? d.B?.langue ?? null,
    intentionA: d.A?.intention ?? null,
    intentionB: d.B?.intention ?? null,
    tokensEntree: d.tokens?.entree ?? null,
    tokensSortie: d.tokens?.sortie ?? null,
  };
}

// Requête seule (non exécutée tant qu'on ne l'attend pas) : le test lit son SQL sans base.
export function requeteDecision(db: Pick<Db, 'insert'>, ligne: typeof decisions.$inferInsert) {
  const { messageGmail: _m, versionRouteur: _v, ...remplacables } = ligne;
  return db.insert(decisions).values(ligne).onConflictDoUpdate({
    target: [decisions.messageGmail, decisions.versionRouteur],
    set: { ...remplacables, decideLe: sqlBrut`now()` },
  });
}

// Idempotent : le même message rejoué avec la même version du routeur remplace sa décision. Le fil est créé
// s'il manque (état NOUVEAU), pour que la clé étrangère tienne sans ordre imposé à l'appelant. Rend l'id de la décision.
export async function enregistrerDecision(db: Db, d: DecisionEntree): Promise<number> {
  return db.transaction(async (tx) => {
    await tx.insert(fils).values({ id: d.filId }).onConflictDoNothing();
    const [ligne] = await requeteDecision(tx, ligneDecision(d)).returning({ id: decisions.id });
    return ligne.id;
  });
}

// R11 f : un autre fil a une décision sur ce n° depuis `depuis`, quelle que soit l'étape de sortie (n° extraits), ou l'a
// retenu (lignes antérieures aux n° extraits). Une exclusion (notification de commande, liste) n'est pas un cas.
// Les décisions d'un rejeu (version suffixée « -rejeu », jobs/entree.ts) sont des essais : elles ne comptent ni en R4 ni en R11 f.
const REJEU = '%\\-rejeu';

export function requeteAutreCas(db: Pick<Db, 'select'>, filId: string, numero: string, depuis: Date) {
  return db.select({ id: decisions.id }).from(decisions).where(and(
    or(eq(decisions.numeroRetenu, numero), sqlBrut`${numero} = any(${decisions.numerosExtraits})`),
    ne(decisions.filId, filId),
    gt(decisions.decideLe, depuis),
    not(like(decisions.motif, 'exclusion\\_%')),
    not(like(decisions.versionRouteur, REJEU)),
  )).limit(1);
}

// R4 : n° déjà donnés par ce demandeur depuis `depuis`, hors décision du message courant (un rejeu ne se cite pas lui-même).
export async function numerosDuDemandeur(db: Db, hache: string, depuis: Date, saufMessage: string): Promise<string[]> {
  const lignes = await requeteNumerosDuDemandeur(db, hache, depuis, saufMessage);
  return [...new Set(lignes.flatMap((l) => l.numeros))].sort();
}

export function requeteNumerosDuDemandeur(db: Pick<Db, 'select'>, hache: string, depuis: Date, saufMessage: string) {
  return db.select({ numeros: decisions.numerosExtraits }).from(decisions).where(and(
    eq(decisions.demandeurHache, hache),
    ne(decisions.messageGmail, saufMessage),
    gt(decisions.decideLe, depuis),
    not(like(decisions.versionRouteur, REJEU)),
  ));
}

// --- Observations de colis ---

export interface Observation {
  commande: string;
  etat: number;
  colise: boolean;
  premiereVue: Date;
  derniereVue: Date;
  etatDepuis: Date; // première vue de l'état courant : immobileJO se compte depuis cet instant
  coliseDepuis: Date | null; // première vue colisée de suite : ageColisageMinJO se compte depuis cet instant
}

export interface VueColis {
  commande: string;
  etat: number;
  colise: boolean;
}

export function fusionnerObservation(ancienne: Observation | null, vue: VueColis, instant: Date): Observation {
  if (!ancienne) {
    return { ...vue, premiereVue: instant, derniereVue: instant, etatDepuis: instant, coliseDepuis: vue.colise ? instant : null };
  }
  return {
    ...vue,
    premiereVue: ancienne.premiereVue,
    derniereVue: instant,
    etatDepuis: ancienne.etat === vue.etat ? ancienne.etatDepuis : instant,
    coliseDepuis: !vue.colise ? null : ancienne.colise && ancienne.coliseDepuis ? ancienne.coliseDepuis : instant,
  };
}

// Lit l'observation précédente, fusionne, écrit, et rend le résultat pour que l'appelant calcule les jours ouvrés.
// Pas de verrou de ligne : le verrou de passage garantit un seul écrivain.
export async function observerColis(db: Db, vue: VueColis, instant: Date): Promise<Observation> {
  const [ancienne] = await db.select().from(observationsColis).where(eq(observationsColis.commande, vue.commande));
  const nouvelle = fusionnerObservation(ancienne ?? null, vue, instant);
  const { commande: _c, ...remplacables } = nouvelle;
  await db.insert(observationsColis).values(nouvelle)
    .onConflictDoUpdate({ target: observationsColis.commande, set: remplacables });
  return nouvelle;
}

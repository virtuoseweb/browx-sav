// Accès à la base du service (Postgres, Neon). DATABASE_URL est lue par l'appelant, jamais ici.
// Aucun texte client ne transite : seulement des identifiants, des codes, des dates et des états.
import { and, desc, eq, gt, inArray, isNull, ne, not, like, or, sql as sqlBrut } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { hmac } from '../core/hachage.ts';
import { ROUTES } from '../core/route/types.ts';
import type { Contexte, EtatFil, Sortie, SortieClassifieur } from '../core/route/types.ts';
import { MODES_PASSAGE, curseurs, decisions, envois, fils, observationsColis, parametres, passages, tickets } from './schema.ts';
import type { ModePassage, StatutEnvoi, StatutPassage, StatutTicket } from './schema.ts';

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
export function interrupteurDeValeur(valeur: string | null): boolean {
  if (valeur === null || valeur === 'non') return false;
  if (valeur === 'oui') return true;
  throw new Error(`${CLE_INTERRUPTEUR} : valeur inconnue`);
}

export async function lireInterrupteur(db: Db): Promise<boolean> {
  return interrupteurDeValeur(await lireParametre(db, CLE_INTERRUPTEUR));
}

export function requeteParametre(db: Pick<Db, 'select'>, cle: string) {
  return db.select({ valeur: parametres.valeur }).from(parametres).where(eq(parametres.cle, cle));
}

async function lireParametre(db: Db, cle: string): Promise<string | null> {
  const [ligne] = await requeteParametre(db, cle);
  return ligne?.valeur ?? null;
}

// Plafond C14 d'envois automatiques par passage (Simon, 2026-11-11 : 10 au départ, réglable dans l'application). Ligne absente : 10 ;
// valeur autre qu'un entier de 1 à 9999 : erreur, jamais un plafond supposé. 0 est refusé : l'arrêt passe par l'interrupteur.
// Lu par le module d'écriture (phase 3) seulement : jobs/passage.ts ne l'alimente pas, le rang du fil n'étant pas le rang d'envoi.
const CLE_PLAFOND_ENVOIS = 'plafond_envois_passage';
export const PLAFOND_ENVOIS_DEFAUT = 10;

export function plafondDeValeur(valeur: string | null): number {
  if (valeur === null) return PLAFOND_ENVOIS_DEFAUT;
  if (!/^[1-9]\d{0,3}$/.test(valeur)) throw new Error(`${CLE_PLAFOND_ENVOIS} : valeur invalide`);
  return Number(valeur);
}

export async function lirePlafondEnvois(db: Db): Promise<number> {
  const [ligne] = await db.select({ valeur: parametres.valeur }).from(parametres).where(eq(parametres.cle, CLE_PLAFOND_ENVOIS));
  return plafondDeValeur(ligne?.valeur ?? null);
}

// --- Réglages par flux et mode du cron (docs/application.md phase 2) ---
// Absent = position sûre : flux en ombre, cron en ombre, envoi coupé, disjoncteur fermé. Valeur inconnue : erreur, jamais une
// position supposée. Clés : `mode_cron`, `envoi_actif`, `mode_<flux>` et `disjoncteur_<flux>` (`mode_flux_1`, `disjoncteur_flux_4`).

// Flux d'une décision : préfixe flux_N de sa route (flux_1_A2 et flux_1_C donnent flux_1). Route hors flux (modele_brow_x,
// exception, aucune_action) : null, donc mode effectif ombre, aucune action.
export function fluxDeRoute(route: string): string | null {
  return /^(flux_\d+)(?:_|$)/.exec(route)?.[1] ?? null;
}

export const FLUX = [...new Set(ROUTES.map(fluxDeRoute).filter((f) => f !== null))];

export function modeDeValeur(cle: string, valeur: string | null): ModePassage {
  if (valeur === null) return 'ombre';
  if ((MODES_PASSAGE as readonly string[]).includes(valeur)) return valeur as ModePassage;
  throw new Error(`${cle} : valeur inconnue`);
}

// Plafond : le plus bas du mode du passage et du mode du flux (ordre de MODES_PASSAGE) ; route idéale hors flux : ombre ; flux
// absent de la table : ombre. Décision bloquée aujourd'hui (routeAujourdhui hors flux, ex. T2) : au plus brouillon, jamais envoi.
export function modeEffectif(
  passage: ModePassage, sortie: { route: string; routeAujourdhui: string }, modesFlux: Record<string, ModePassage>,
): ModePassage {
  const flux = fluxDeRoute(sortie.route);
  if (flux === null) return 'ombre';
  const plafonds = [passage, modesFlux[flux] ?? 'ombre'];
  if (fluxDeRoute(sortie.routeAujourdhui) === null) plafonds.push('brouillon');
  return MODES_PASSAGE[Math.min(...plafonds.map((m) => MODES_PASSAGE.indexOf(m)))]!;
}

const CLE_MODE_CRON = 'mode_cron';
const CLE_ENVOI_ACTIF = 'envoi_actif';

export function requeteModeCron(db: Pick<Db, 'select'>) {
  return requeteParametre(db, CLE_MODE_CRON);
}

export async function lireModeCron(db: Db): Promise<ModePassage> {
  const [ligne] = await requeteModeCron(db);
  return modeDeValeur(CLE_MODE_CRON, ligne?.valeur ?? null);
}

// Modes de tous les flux en une requête, par clés exactes (un LIKE 'mode_flux_%' lirait `_` comme joker).
export function requeteModesFlux(db: Pick<Db, 'select'>) {
  return db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres)
    .where(inArray(parametres.cle, FLUX.map((f) => `mode_${f}`)));
}

export function modesFluxDeLignes(lignes: { cle: string; valeur: string }[]): Record<string, ModePassage> {
  const par = new Map(lignes.map((l) => [l.cle, l.valeur]));
  return Object.fromEntries(FLUX.map((f) => [f, modeDeValeur(`mode_${f}`, par.get(`mode_${f}`) ?? null)]));
}

export async function lireModesFlux(db: Db): Promise<Record<string, ModePassage>> {
  return modesFluxDeLignes(await requeteModesFlux(db));
}

export interface ReglagesEcriture {
  arret: boolean; // interrupteur_arret
  envoiActif: boolean; // envoi_actif : 'oui' seul l'ouvre
  modeFlux: ModePassage; // mode_<flux>
  disjoncteurOuvert: boolean; // disjoncteur_<flux> : 'ouvert' coupe le flux
}

function cleDeFlux(flux: string): string {
  if (!FLUX.includes(flux)) throw new Error('flux inconnu');
  return flux;
}

// Relecture juste avant chaque écriture externe (phase 3), en une requête : aucune valeur gardée d'un début de passage.
export function requeteReglagesAvantEcriture(db: Pick<Db, 'select'>, flux: string) {
  const f = cleDeFlux(flux);
  return db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres)
    .where(inArray(parametres.cle, [CLE_INTERRUPTEUR, CLE_ENVOI_ACTIF, `mode_${f}`, `disjoncteur_${f}`]));
}


export function reglagesDeLignes(flux: string, lignes: { cle: string; valeur: string }[]): ReglagesEcriture {
  const f = cleDeFlux(flux);
  const par = new Map(lignes.map((l) => [l.cle, l.valeur]));
  const envoi = par.get(CLE_ENVOI_ACTIF) ?? null;
  if (envoi !== null && envoi !== 'oui' && envoi !== 'non') throw new Error(`${CLE_ENVOI_ACTIF} : valeur inconnue`);
  const disjoncteur = par.get(`disjoncteur_${f}`) ?? null;
  if (disjoncteur !== null && disjoncteur !== 'ouvert' && disjoncteur !== 'ferme') throw new Error(`disjoncteur_${f} : valeur inconnue`);
  return {
    arret: interrupteurDeValeur(par.get(CLE_INTERRUPTEUR) ?? null),
    envoiActif: envoi === 'oui',
    modeFlux: modeDeValeur(`mode_${f}`, par.get(`mode_${f}`) ?? null),
    disjoncteurOuvert: disjoncteur === 'ouvert',
  };
}

export async function reglagesAvantEcriture(db: Db, flux: string): Promise<ReglagesEcriture> {
  return reglagesDeLignes(flux, await requeteReglagesAvantEcriture(db, flux));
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

// --- Envois et tickets réels : entrées du routeur (docs/application.md phase 1) ---

// Seul `envoye` est un envoi constaté. `prevu` (intention écrite, issue inconnue) et `ambigu` sont des envois TENTÉS : pour le
// routeur, ils comptent comme partis (R4, doublon 7 jours) et bloquent le fil (C16, §6), jamais un second envoi sur une issue
// inconnue. `echec` (refus sûr, rien n'est parti) n'est pas lu.
export const ENVOIS_LUS = ['envoye', 'prevu', 'ambigu'] as const satisfies readonly StatutEnvoi[];
export const TICKETS_LUS = ['cree', 'prevu', 'ambigu'] as const satisfies readonly StatutTicket[];

const instantEnvoi = sqlBrut<Date>`coalesce(${envois.envoyeLe}, ${envois.creeLe})`.mapWith(envois.creeLe);

export interface EnvoiLu {
  codeMessage: string;
  statut: StatutEnvoi;
  le: Date; // envoye_le, ou cree_le pour un envoi tenté
}

export function requeteEnvoisDuFil(db: Pick<Db, 'select'>, filId: string) {
  return db.select({ codeMessage: envois.codeMessage, statut: envois.statut, le: instantEnvoi }).from(envois)
    .where(and(eq(envois.filId, filId), inArray(envois.statut, [...ENVOIS_LUS])))
    .orderBy(desc(instantEnvoi));
}

export interface EnvoisDuFil {
  dernierEnvoye: string | null; // code du dernier envoi constaté (modeleDejaEnvoye : comparé à 'T9' par le routeur)
  tente: boolean; // un envoi du fil a une issue inconnue (prevu, ambigu)
}

// Lignes triées du plus récent au plus ancien.
export function resumerEnvoisDuFil(lignes: EnvoiLu[]): EnvoisDuFil {
  return {
    dernierEnvoye: lignes.find((l) => l.statut === 'envoye')?.codeMessage ?? null,
    tente: lignes.some((l) => l.statut !== 'envoye'),
  };
}

export async function envoisDuFil(db: Db, filId: string): Promise<EnvoisDuFil> {
  return resumerEnvoisDuFil(await requeteEnvoisDuFil(db, filId));
}

// R4 et doublon 7 jours : envois au même demandeur (haché) OU sur une des commandes, depuis `depuis`. Sans haché ni commande :
// aucune requête (un filtre vide lirait toute la table).
export function requeteEnvoisRecents(db: Pick<Db, 'select'>, hache: string | null, commandes: string[], depuis: Date) {
  const qui = [...(hache === null ? [] : [eq(envois.demandeurHache, hache)]), ...(commandes.length === 0 ? [] : [inArray(envois.commande, commandes)])];
  if (qui.length === 0) return null;
  return db.select({ codeMessage: envois.codeMessage, statut: envois.statut, le: instantEnvoi }).from(envois)
    .where(and(or(...qui), inArray(envois.statut, [...ENVOIS_LUS]), or(
      gt(envois.envoyeLe, depuis), and(isNull(envois.envoyeLe), gt(envois.creeLe, depuis)), // coalesce, avec l'encodeur des colonnes
    )));
}

export async function envoisRecents(db: Db, hache: string | null, commandes: string[], depuis: Date): Promise<EnvoiLu[]> {
  const q = requeteEnvoisRecents(db, hache, commandes, depuis);
  return q === null ? [] : await q;
}

export function requeteTicketsF1(db: Pick<Db, 'select'>, commandes: string[]) {
  return db.select({ statut: tickets.statut }).from(tickets)
    .where(and(eq(tickets.codeAction, 'F1'), inArray(tickets.commande, commandes), inArray(tickets.statut, [...TICKETS_LUS])));
}

export interface TicketF1 {
  etat: Contexte['ticketF1'];
  ouvert: boolean;
}

// Une issue inconnue (prevu, ambigu) l'emporte sur un ticket créé, sur l'ensemble des commandes lues du fil : 'ambigu' mène à
// l'exception ecriture_futurlog_ambigue (§6). Ouvert : tout ticket non en échec, faute de fermeture connue (Futurlog ne se relit pas).
export function resumerTicketsF1(statuts: StatutTicket[]): TicketF1 {
  const lus = statuts.filter((s) => (TICKETS_LUS as readonly string[]).includes(s));
  return {
    etat: lus.some((s) => s !== 'cree') ? 'ambigu' : lus.length > 0 ? 'confirme' : null,
    ouvert: lus.length > 0,
  };
}

export async function ticketF1(db: Db, commandes: string[]): Promise<TicketF1> {
  if (commandes.length === 0) return { etat: null, ouvert: false };
  return resumerTicketsF1((await requeteTicketsF1(db, commandes)).map((l) => l.statut));
}

// Accès à la base du service (Postgres, Neon). DATABASE_URL est lue par l'appelant, jamais ici.
// Aucun texte client ne transite : seulement des identifiants, des codes, des dates et des états.
import { contexteDeCas } from '../core/consignes-equipe.ts';
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, lte, ne, not, like, or, sql as sqlBrut } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { estCodeRelance } from '../core/conversation.ts';
import { hmac } from '../core/hachage.ts';
import { ecritureProtegee } from '../core/gestes-positions.ts';
import { FLUX, cleMarche, fluxDeDecision, marcheDeValeur } from '../core/flux.ts';
import { MESSAGES_ATTENTE, ROUTES, VARIANTE_MOTEUR } from '../core/route/types.ts';
import type { Contexte, Entree, EtatFil, ReclamationLue, Sortie, SortieClassifieur } from '../core/route/types.ts';
import { ticketSansReponseSql } from './conversations.ts';
import type { CodeDocument } from '../core/documents-ia.ts';
import { documentDeLEnvoi, documentDeLaQuestion } from './document-redaction.ts';
import { marketingDestinataires } from './schema-marketing.ts';
import { emailsAutoEnvois } from './schema-emails-auto.ts';
import {
  MODES_PASSAGE, alertes, brouillons, curseurs, decisions, envois, fils, observationsColis, parametres, passages, tickets, ticketsSimules,
} from './schema.ts';
import type { ModePassage, StatutEnvoi, StatutPassage, StatutTicket, TypeAlerte } from './schema.ts';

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
// `connexions` : l'application (lecture seule de pages, jamais le verrou de session) en ouvre plusieurs pour que les blocs d'une page se lisent en
// parallèle ; le passage et les jobs gardent une seule connexion (défaut).
export function ouvrir(url: string, connexions = 1): Base {
  const client = postgres(normaliserUrl(url), { max: connexions, max_lifetime: null });
  return { sql: client, db: drizzle({ client }), fermer: () => client.end({ timeout: 5 }) };
}

// --- Verrou : un passage refuse de démarrer si un autre tourne ---

const CLE_VERROU = 'browx-sav:passage';

// Exécuteur minimal (étiquette de gabarit postgres.js), pour que le verrou se teste avec un faux. valeurs: any[] et non unknown[] : le paramètre de Sql de postgres.js est plus étroit, unknown[] le rendrait inassignable (paramètre contravariant).
type Requete = (chaines: TemplateStringsArray, ...valeurs: any[]) => PromiseLike<Record<string, unknown>[]>;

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
// `planifie` : lancé par le cron ou le déclencheur externe (jamais un lancement manuel forcé) ; voir requetePassagesPlanifies.
// `comptes` : le marqueur posé dès l'ouverture (passage `manuels` : { manuels_seulement: 1 } ; `fil` : { fil_seulement: 1 } ; `campagne` : { campagne_seulement: 1 }), pour qu'un passage tué puis repris en `interrompu`
// porte encore sa nature ; la clôture réécrit les comptes complets.
export async function demarrerPassage(db: Db, mode: ModePassage = 'ombre', planifie = false, comptes?: Record<string, number>): Promise<number> {
  return db.transaction(async (tx) => {
    await tx.update(passages).set({ statut: 'echec', fin: sqlBrut`now()`, erreur: 'interrompu' }).where(eq(passages.statut, 'en_cours'));
    const [ligne] = await tx.insert(passages).values(comptes === undefined ? { mode, planifie } : { mode, planifie, comptes }).returning({ id: passages.id });
    return ligne.id;
  });
}

// Étape en cours d'un passage (0086), pour l'écran de progression ; une panne n'arrête jamais le passage.
export const ETAPES_PASSAGE = ['colis', 'emails', 'lecture', 'envois'] as const;
export type EtapePassage = (typeof ETAPES_PASSAGE)[number];
export async function noterEtape(db: Pick<Db, 'update'>, passageId: number, etape: EtapePassage): Promise<void> {
  await db.update(passages).set({ etape }).where(eq(passages.id, passageId)).catch(() => {});
}

// Passages planifiés réussis depuis `depuis` : un second passage planifié du même créneau ne repasse pas (jobs/passage.ts, creneauDejaPasse),
// sinon plafond, reports et envois d'un créneau seraient consommés deux fois.
export function requetePassagesPlanifies(db: Pick<Db, 'select'>, depuis: Date) {
  return db.select({ debut: passages.debut }).from(passages)
    .where(and(eq(passages.planifie, true), eq(passages.statut, 'reussi'), gt(passages.debut, depuis)));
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

// Plafond C14 d'envois automatiques par passage : frein d'urgence à 60 (Simon, 2026-11-11 : le but est de traiter 100 % des demandes, ≈ 40 par
// jour ; réglable dans l'application, la sûreté vient du disjoncteur). Ligne absente : 60 ;
// valeur autre qu'un entier de 1 à 9999 : erreur, jamais un plafond supposé. 0 est refusé : l'arrêt passe par l'interrupteur.
// Lu par le module d'écriture (phase 3) seulement : jobs/passage.ts ne l'alimente pas, le rang du fil n'étant pas le rang d'envoi.
const CLE_PLAFOND_ENVOIS = 'plafond_envois_passage';
export const PLAFOND_ENVOIS_DEFAUT = 60;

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

// Flux d'une route et d'une décision, FLUX_DU_CODE et FLUX : source unique dans core/flux.ts (le routeur les lit pour l'interrupteur marche/arrêt
// de chaque flux), réexportés ici pour leurs lecteurs.
export { FLUX, FLUX_DU_CODE, fluxDeDecision, fluxDeRoute } from '../core/flux.ts';

export function modeDeValeur(cle: string, valeur: string | null): ModePassage {
  if (valeur === null) return 'ombre';
  if ((MODES_PASSAGE as readonly string[]).includes(valeur)) return valeur as ModePassage;
  throw new Error(`${cle} : valeur inconnue`);
}

// Plafond : le plus bas du mode du passage et du mode du flux (ordre de MODES_PASSAGE) ; décision sans flux : ombre ; flux absent
// de la table : ombre. Décision bloquée aujourd'hui (routeAujourdhui différente de la route : un brouillon de Brow.X (T19 à T22) que `brouillons_ouverts` ne nomme pas, core/route/types.ts brouillonFerme, ou CLOS) : au plus brouillon, jamais envoi.
// Flux coupé par son interrupteur (diagnostic.fluxCoupe, core/flux.ts couperFlux) : ombre, ni brouillon ni envoi.
export function modeEffectif(
  passage: ModePassage, sortie: { route: string; routeAujourdhui: string; codeMessage?: string | null; diagnostic?: { fluxCoupe?: string } }, modesFlux: Record<string, ModePassage>,
): ModePassage {
  const flux = fluxDeDecision(sortie);
  if (flux === null || sortie.diagnostic?.fluxCoupe !== undefined) return 'ombre';
  const plafonds = [passage, modesFlux[flux] ?? 'ombre'];
  if (sortie.routeAujourdhui !== sortie.route) plafonds.push('brouillon');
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
  fluxCoupe?: true; // marche_<flux> = 'arret' (interrupteur de l'écran des flux, core/flux.ts) ; absent : en marche
}

// Mode envoi de bout en bout : arrêt coupé, envoi actif, flux en envoi, disjoncteur fermé. Lu par jobs/actions.ts avant toute écriture externe
// et par la fiche de validation de l'application (le ticket ne part pas tant que c'est faux).
export const reglagesOuverts = (r: ReglagesEcriture): boolean => !r.arret && r.envoiActif && r.modeFlux === 'envoi' && !r.disjoncteurOuvert && r.fluxCoupe !== true;

function cleDeFlux(flux: string): string {
  if (!FLUX.includes(flux)) throw new Error('flux inconnu');
  return flux;
}

// Relecture juste avant chaque écriture externe (phase 3), en une requête : aucune valeur gardée d'un début de passage.
export function requeteReglagesAvantEcriture(db: Pick<Db, 'select'>, flux: string) {
  const f = cleDeFlux(flux);
  return db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres)
    .where(inArray(parametres.cle, [CLE_INTERRUPTEUR, CLE_ENVOI_ACTIF, `mode_${f}`, `disjoncteur_${f}`, cleMarche(f)]));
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
    ...(marcheDeValeur(cleMarche(f), par.get(cleMarche(f)) ?? null) === 'arret' ? { fluxCoupe: true as const } : {}),
  };
}

export async function reglagesAvantEcriture(db: Db, flux: string): Promise<ReglagesEcriture> {
  return reglagesDeLignes(flux, await requeteReglagesAvantEcriture(db, flux));
}

// Envoi manuel depuis l'application (lot L6) : `envoi_manuel_actif`, absent = coupé, 'oui' seul l'ouvre, autre valeur : erreur. Il ne dépend ni du
// mode du passage, ni du mode d'un flux, ni du disjoncteur (ils plafonnent les décisions automatiques ; un message manuel est une décision
// humaine, hors flux) ; l'interrupteur d'arrêt général s'applique.
export const CLE_ENVOI_MANUEL = 'envoi_manuel_actif';

export function envoiManuelDeValeur(valeur: string | null): boolean {
  if (valeur === null || valeur === 'non') return false;
  if (valeur === 'oui') return true;
  throw new Error(`${CLE_ENVOI_MANUEL} : valeur inconnue`);
}

export interface ReglagesEnvoiManuel {
  arret: boolean; // interrupteur_arret
  actif: boolean; // envoi_manuel_actif
}

// Relus juste avant chaque écriture manuelle (application, puis passage), en une requête.
export function requeteReglagesEnvoiManuel(db: Pick<Db, 'select'>) {
  return db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres)
    .where(inArray(parametres.cle, [CLE_INTERRUPTEUR, CLE_ENVOI_MANUEL]));
}

export function reglagesEnvoiManuelDeLignes(lignes: { cle: string; valeur: string }[]): ReglagesEnvoiManuel {
  const par = new Map(lignes.map((l) => [l.cle, l.valeur]));
  return { arret: interrupteurDeValeur(par.get(CLE_INTERRUPTEUR) ?? null), actif: envoiManuelDeValeur(par.get(CLE_ENVOI_MANUEL) ?? null) };
}

export async function reglagesEnvoiManuel(db: Pick<Db, 'select'>): Promise<ReglagesEnvoiManuel> {
  return reglagesEnvoiManuelDeLignes(await requeteReglagesEnvoiManuel(db));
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
  historyId?: string | null; // historyId Gmail vu à la dernière lecture complète (nombre, jamais un texte) ; absent ou null : jamais vu
}

// null : fil jamais vu (l'appelant le traite comme NOUVEAU).
export async function etatDuFil(db: Db, filId: string): Promise<EtatDuFil | null> {
  const [ligne] = await db.select({ etat: fils.etat, dernierMessage: fils.dernierMessage, historyId: fils.historyId }).from(fils).where(eq(fils.id, filId));
  return ligne ?? null;
}

// État du fil relu sous verrou partagé dans la transaction de réservation d'un ticket (jobs/actions.ts, depotReel) : « Je m'en occupe »
// (store/reglages.ts, prendreLaMain) verrouille la même ligne en premier, donc l'un attend l'autre et un HUMAIN validé avant est vu. null : fil inconnu.
export async function etatFilVerrouille(db: Pick<Db, 'select'>, filId: string): Promise<string | null> {
  const [ligne] = await db.select({ etat: fils.etat }).from(fils).where(eq(fils.id, filId)).for('share');
  return ligne?.etat ?? null;
}

// Une décision ou un état écrit remet le compteur d'échecs à 0 : il ne compte que les passages en échec de suite.
// `historyId` : celui de la lecture complète du fil (threads.get), pas de la liste ; toujours écrit (null quand il manque), jamais laissé d'une
// lecture précédente : un historyId resté avec un autre dernier message ferait sauter la relecture d'un fil changé.
export function ecrireEtatFilRequete(db: Pick<Db, 'insert'>, filId: string, etat: EtatFil, dernierMessage: string | null, historyId: string | null = null) {
  // Lot L15 : un fil HUMAIN n'est jamais rétrogradé par cette écriture (SQL, pas seulement le code du passage) : l'équipe a pu prendre la main depuis
  // l'application entre la lecture de l'état par le passage et son écriture. Seule la colonne `etat` est protégée ; le dernier message et le historyId
  // s'écrivent, sinon le fil serait redécidé à chaque passage. Le retour au service se fait par l'application (store/reglages.ts, rendreAuService).
  return db.insert(fils).values({ id: filId, etat, dernierMessage, historyId, echecs: 0 })
    .onConflictDoUpdate({
      target: fils.id,
      set: { etat: sqlBrut`case when ${fils.etat} = 'HUMAIN' then ${fils.etat} else excluded."etat" end`, dernierMessage, historyId, echecs: 0, majLe: sqlBrut`now()` },
    });
}

export async function ecrireEtatFil(db: Db, filId: string, etat: EtatFil, dernierMessage: string | null, historyId: string | null = null): Promise<void> {
  await ecrireEtatFilRequete(db, filId, etat, dernierMessage, historyId);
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
  // Entrée vue par le routeur (null : fil illisible). Lue par la seule ombre (jobs/ombre-humain.ts, fiche de remboursement simulée) ; jamais écrite.
  entree?: Entree | null;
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
    contexteCas: contexteDeCas(d.sortie, d.entree ?? null),
    etape: /^[a-z0-9_]{1,60}$/.test(d.sortie.diagnostic.etape ?? '') ? d.sortie.diagnostic.etape : null,
    tokensEntree: d.tokens?.entree ?? null,
    tokensSortie: d.tokens?.sortie ?? null,
  };
}

// Version d'un rejeu (jobs/entree.ts, SUFFIXE_REJEU) : jamais de dossier.
export const SUFFIXE_VERSION_REJEU = '-rejeu';
export const estVersionRejeu = (version: string): boolean => version.endsWith(SUFFIXE_VERSION_REJEU);

// Requête seule (non exécutée tant qu'on ne l'attend pas) : le test lit son SQL sans base.
// `dossier` : 'fil' pose le dossier courant du fil (exceptions écrites par jobs/actions.ts : elles prennent le dossier du fil ; même règle
// que dossierCourant de store/dossiers.ts : non clos d'abord, puis dernier message le plus récent, puis id le plus grand) ;
// 'aucun' le laisse à son rattachement (store/dossiers.ts). Une décision de rejeu n'a jamais de dossier. Un conflit ne le réécrit pas.
export function requeteDecision(db: Pick<Db, 'insert'>, ligne: typeof decisions.$inferInsert, dossier: 'fil' | 'aucun' = 'fil') {
  const { messageGmail: _m, versionRouteur: _v, ...remplacables } = ligne;
  const dossierId = dossier === 'fil' && !estVersionRejeu(ligne.versionRouteur)
    ? sqlBrut<number | null>`(select df."dossier_id" from "dossiers_fils" df join "dossiers" d on d."id" = df."dossier_id" where df."fil_id" = ${ligne.filId} order by (d."clos_le" is null) desc, d."maj_le" desc, d."id" desc limit 1)` : undefined;
  return db.insert(decisions).values({ ...ligne, dossierId }).onConflictDoUpdate({
    target: [decisions.messageGmail, decisions.versionRouteur],
    set: { ...remplacables, decideLe: sqlBrut`now()` },
  });
}

// Idempotent : le même message rejoué avec la même version du routeur remplace sa décision. Le fil est créé
// s'il manque (état NOUVEAU), pour que la clé étrangère tienne sans ordre imposé à l'appelant. Rend l'id de la décision.
export async function enregistrerDecision(db: Db, d: DecisionEntree): Promise<number> {
  return db.transaction((tx) => ecrireDecision(tx, d));
}

// Le corps d'enregistrerDecision, sur une transaction déjà ouverte : une issue d'envoi ou de ticket et son exception partagent la leur
// (jobs/actions.ts, depotReel) : un processus coupé entre les deux ne laisse jamais une issue sans son exception, que rien ne rattraperait.
export async function ecrireDecision(tx: Pick<Db, 'insert'>, d: DecisionEntree): Promise<number> {
  await tx.insert(fils).values({ id: d.filId }).onConflictDoNothing();
  const [ligne] = await requeteDecision(tx, ligneDecision(d)).returning({ id: decisions.id });
  return ligne.id;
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

// RELANCE-NOUVEAU-FIL-1219 (R11 a) : l'équipe est la dernière autrice d'un AUTRE fil du même demandeur, par un message postérieur à `depuis`
// (fils.dernier_auteur et dernier_message_le, relevés par le passage : store/dernier-auteur.ts). Lecture fermante seulement : elle ne peut que
// remettre une demande à l'équipe. Aucun texte, aucune adresse : le demandeur est haché.
export function requeteEquipeDerniereAilleurs(db: Pick<Db, 'select'>, hache: string, filId: string, depuis: Date) {
  return db.select({ filId: fils.id }).from(fils).innerJoin(decisions, eq(decisions.filId, fils.id)).where(and(
    eq(decisions.demandeurHache, hache),
    ne(fils.id, filId),
    eq(fils.dernierAuteur, 'equipe'),
    gt(fils.dernierMessageLe, depuis),
  )).limit(1);
}

// AUTRES-CONVERSATIONS-1223 (dossiers 801 et 815) : autres conversations de la même cliente (demandeur haché) que l'équipe a reprises, les plus récentes d'abord : celles
// que la garde S4 relit avant un envoi (store/relance-fil.ts requeteFilsReprisSansNumero, sans n° cité), qui retenait la réponse, et, si le message cite la boutique
// (`cite`), celles où l'équipe a écrit en dernier. Le passage relit leurs messages dans Gmail pour les remettre au rédacteur ; aucun lien n'est créé, aucun n° de commande
// n'en est tiré (arbitrage 9).
export async function conversationsReprises(db: Pick<Db, 'select'>, hache: string, filId: string, depuis: Date, cite: boolean, limite: number): Promise<string[]> {
  const l = await db.select({ id: fils.id, le: sqlBrut<Date | null>`max(${fils.dernierMessageLe})` }).from(fils).innerJoin(decisions, eq(decisions.filId, fils.id)).where(and(
    eq(decisions.demandeurHache, hache),
    ne(fils.id, filId),
    gt(fils.dernierMessageLe, depuis),
    sqlBrut`((${cite} and ${fils.dernierAuteur} = 'equipe') or (${decisions.motif} = 'fil_humain' and cardinality(${decisions.numerosExtraits}) = 0))`,
  )).groupBy(fils.id).orderBy(sqlBrut`2 desc nulls last`).limit(limite);
  return l.map((x) => x.id);
}

export async function equipeDerniereAilleurs(db: Pick<Db, 'select'>, hache: string, filId: string, depuis: Date): Promise<boolean> {
  return (await requeteEquipeDerniereAilleurs(db, hache, filId, depuis)).length > 0;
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
  // Dernière vue de la commande dans l'état précédent (migration 0060) : le DERNIER changement d'état, vers l'état courant, a eu lieu dans l'intervalle
  // ]etatAvantVuLe, etatDepuis]. Ne dit rien des entrées antérieures dans le même état (90, autre, 90) : voir livreeVueLe.
  // Null à la première vue (aucun état précédent vu) et pour les lignes d'avant la migration.
  etatAvantVuLe: Date | null;
  // Première vue en état livré (90), jamais réécrite (migration 0060, revue adverse). Ligne d'avant la migration déjà en 90 ou dont l'état a changé depuis
  // sa première vue (etatAvantVuLe nul, historique inconnu) : sa première vue, comme si elle avait pu être livrée dès ce moment (prudent).
  livreeVueLe: Date | null;
}

export interface VueColis {
  commande: string;
  etat: number;
  colise: boolean;
}

const ETAT_LIVRE_OBSERVE = 90;

// Ligne d'avant la migration 0060 (livreeVueLe et etatAvantVuLe nuls) : déjà en 90, ou état changé depuis sa première vue sans borne connue, elle a pu être
// livrée avant ; sa première vue sert de première vue en 90 (prudent : la borne ne sera jamais posée pour elle).
function livreeDejaVue(ancienne: Observation): Date | null {
  if (ancienne.livreeVueLe) return ancienne.livreeVueLe;
  const historiqueInconnu = !ancienne.etatAvantVuLe && ancienne.etatDepuis.getTime() > ancienne.premiereVue.getTime();
  return ancienne.etat === ETAT_LIVRE_OBSERVE || historiqueInconnu ? ancienne.premiereVue : null;
}

export function fusionnerObservation(ancienne: Observation | null, vue: VueColis, instant: Date): Observation {
  const livreeMaintenant = vue.etat === ETAT_LIVRE_OBSERVE ? instant : null;
  if (!ancienne) {
    return { ...vue, premiereVue: instant, derniereVue: instant, etatDepuis: instant, coliseDepuis: vue.colise ? instant : null, etatAvantVuLe: null, livreeVueLe: livreeMaintenant };
  }
  return {
    ...vue,
    premiereVue: ancienne.premiereVue,
    derniereVue: instant,
    etatDepuis: ancienne.etat === vue.etat ? ancienne.etatDepuis : instant,
    etatAvantVuLe: ancienne.etat === vue.etat ? ancienne.etatAvantVuLe ?? null : ancienne.derniereVue,
    livreeVueLe: livreeDejaVue(ancienne) ?? livreeMaintenant,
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
  commande?: string | null; // n° de commande de la ligne (une ligne planifie sans n° redemande le n° : T6)
  filId?: string; // fil de la ligne (le dossier d'un second fil rattaché à une ligne planifie)
  intention?: string | null; // intention A de la décision de l'envoi (R4, doublon avant envoi) ; un nombre de codes, jamais un texte
  messageId?: string; // Message-ID choisi par nous (lu pour reconnaître nos envois dans le fil)
  gmailMessageId?: string | null; // id Gmail rendu à l'envoi (Gmail peut ne pas garder notre Message-ID, routage §10 question 16)
  document?: CodeDocument | null; // DOCUMENTS-IA-1223 : réponse de l'IA à laquelle le code a joint ce document ; elle vaut l'envoi de T7 ou de T4
  attente?: boolean; // ATTENTE-IA-1222 : l'exécuteur a écrit l'exception `attente:<Message-ID>` avec cet envoi (T15, ou réponse de l'IA qui fait attendre)
}

// Code lu par le routeur : celui de la question que l'envoi vaut (T7, T4), sinon le sien.
export const codeLu = (l: Pick<EnvoiLu, 'codeMessage' | 'document'>): string => l.document ?? l.codeMessage;

export function requeteEnvoisDuFil(db: Pick<Db, 'select'>, filId: string) {
  return db.select({
    codeMessage: envois.codeMessage, statut: envois.statut, le: instantEnvoi, messageId: envois.messageId, gmailMessageId: envois.gmailMessageId, document: documentDeLEnvoi,
    attente: sqlBrut<boolean>`exists (select 1 from "decisions" "dat" where "dat"."message_gmail" = 'attente:' || "envois"."message_id")`,
  }).from(envois)
    .where(and(eq(envois.filId, filId), inArray(envois.statut, [...ENVOIS_LUS])))
    .orderBy(desc(instantEnvoi));
}

// Envoi automatique du fil pas encore réglé (planifie, prevu, ambigu) : l'application n'accepte pas de message manuel tant qu'il existe (lot L6,
// jamais deux réponses à la même cliente : l'envoi automatique va partir, ou son issue est inconnue et ne se renvoie pas à la main).
export const ENVOIS_AUTO_EN_ATTENTE = ['planifie', 'prevu', 'ambigu'] as const satisfies readonly StatutEnvoi[];

export function requeteEnvoisAutoEnAttenteDuFil(db: Pick<Db, 'select'>, filId: string) {
  return db.select({ id: envois.id, statut: envois.statut }).from(envois)
    .where(and(eq(envois.filId, filId), inArray(envois.statut, [...ENVOIS_AUTO_EN_ATTENTE])));
}

// REPONSE-REMPLACEE-1223 : l'équipe répond avant le départ de la réponse du service ; seulement depuis `planifie` (une ligne prise par un passage reste).
export function requeteRemplacerEnvoiAuto(db: Pick<Db, 'update'>, filId: string) {
  return db.update(envois).set({ statut: 'annule', detail: 'remplace_equipe' }).where(and(eq(envois.filId, filId), eq(envois.statut, 'planifie')));
}

export async function envoiAutoEnAttenteDuFil(db: Db, filId: string): Promise<boolean> {
  return (await requeteEnvoisAutoEnAttenteDuFil(db, filId)).length > 0;
}

export interface EnvoisDuFil {
  dernierEnvoye: string | null; // code du dernier envoi constaté (modeleDejaEnvoye : comparé à 'T9' par le routeur)
  tente: boolean; // un envoi du fil a une issue inconnue (prevu, ambigu)
  // Nos envois du fil (prevu, envoye, ambigu) : un message sortant qui en porte un n'est pas une intervention humaine (§2 étape 2).
  // `attente` (lot 5, 2026-11-16) : Message-ID et ids Gmail de ceux dont le code est une réponse d'attente (MESSAGES_ATTENTE) ; ils ne refusent pas
  // la réponse de l'équipe (jobs/envoi-manuel.ts, controlerFilManuel).
  nos: { messageIds: string[]; gmailIds: string[]; attente: string[] };
}

// Lignes triées du plus récent au plus ancien. Lot L4 (défaut 1 de la revue du plan conversation) : une relance (T24, T27…) part dans le fil de la
// question ; elle n'est jamais le dernier envoi constaté (sinon la réponse de la cliente après la relance ne serait plus lue comme la réponse à la
// question : attente, garde T16, t6Envoye). `tente` et `nos` la comptent comme tout envoi.
export function resumerEnvoisDuFil(lignes: EnvoiLu[]): EnvoisDuFil {
  return {
    dernierEnvoye: lignes.filter((l) => l.statut === 'envoye' && !estCodeRelance(l.codeMessage)).map(codeLu)[0] ?? null,
    tente: lignes.some((l) => l.statut !== 'envoye'),
    nos: {
      messageIds: lignes.flatMap((l) => (l.messageId ? [l.messageId] : [])),
      gmailIds: lignes.flatMap((l) => (l.gmailMessageId ? [l.gmailMessageId] : [])),
      attente: lignes.filter((l) => l.attente === true || (MESSAGES_ATTENTE as readonly string[]).includes(l.codeMessage))
        .flatMap((l) => [...(l.messageId ? [l.messageId] : []), ...(l.gmailMessageId ? [l.gmailMessageId] : [])]),
    },
  };
}

// MARKETING-ENVOI-VU-COMME-EQUIPE (2026-11-26) : un e-mail de campagne parti dans ce fil est NOTRE envoi, jamais une reprise par l'équipe ; sans
// cela la réponse d'une cliente à une campagne gelait le fil (`fil_humain`) et le service ne la traitait pas. Seul l'id Gmail rendu par l'envoi réel
// compte (`marketing_destinataires.gmail_id`, fil noté à l'envoi) : il n'entre ni dans `dernierEnvoye`, ni dans `tente`, ni dans `attente`.
export async function envoisMarketingDuFil(db: Pick<Db, 'select'>, filId: string): Promise<string[]> {
  const l = await db.select({ g: marketingDestinataires.gmailId }).from(marketingDestinataires).where(eq(marketingDestinataires.filId, filId));
  // EMAILS-AUTO-1222 : de même pour un e-mail automatique (facture à l'expédition…) ; la cliente y répond, le service traite sa réponse.
  // La table naît au premier passage après la mise en ligne (migration 0104), l'application lit avant : sans elle, rien n'est parti.
  const [t] = await db.select({ la: sqlBrut<boolean>`to_regclass('emails_auto_envois') is not null` }).from(sqlBrut`(select 1) as "x"`);
  const f = t?.la !== true ? [] : await db.select({ g: emailsAutoEnvois.messageId }).from(emailsAutoEnvois).where(eq(emailsAutoEnvois.filId, filId));
  return [...l, ...f].flatMap((x) => (x.g ? [x.g] : []));
}

// REPRISE-APRES-DEMANDE-1203 : la dernière demande de précision (T9) partie dans ce fil, lue en base : identifiants de notre envoi (pour situer la demande
// dans le fil Gmail), message décidé et variante de la décision qui l'a fait partir, et le nombre de décisions du fil prises après elle sur un autre message
// que `message` (le message lu maintenant) : une seule reprise. Des codes et des identifiants seulement, jamais un texte : le message d'origine se relit
// dans le fil Gmail (jobs/entree.ts origineDeLaDemande). Aucune : null.
export interface DemandeDuFil { messageId: string | null; gmailMessageId: string | null; messageGmail: string | null; variante: string | null; decisionsApres: number }
export function requeteDerniereDemandeDuFil(db: Pick<Db, 'select'>, filId: string, message: string) {
  return db.select({
    messageId: envois.messageId, gmailMessageId: envois.gmailMessageId, messageGmail: decisions.messageGmail, variante: decisions.variante,
    decisionsApres: sqlBrut<number>`(select count(*)::int from decisions d where d.fil_id = ${envois.filId} and d.id > ${envois.decisionId} and d.message_gmail <> ${message})`,
  })
    .from(envois).innerJoin(decisions, eq(decisions.id, envois.decisionId))
    .where(and(eq(envois.filId, filId), eq(envois.statut, 'envoye'), eq(envois.codeMessage, 'T9')))
    .orderBy(desc(instantEnvoi)).limit(1);
}
export async function derniereDemandeDuFil(db: Pick<Db, 'select'>, filId: string, message: string): Promise<DemandeDuFil | null> {
  const [l] = await requeteDerniereDemandeDuFil(db, filId, message);
  return l === undefined ? null : {
    messageId: l.messageId ?? null, gmailMessageId: l.gmailMessageId ?? null, messageGmail: l.messageGmail ?? null, variante: l.variante ?? null, decisionsApres: Number(l.decisionsApres),
  };
}

export async function envoisDuFil(db: Db, filId: string): Promise<EnvoisDuFil> {
  const r = resumerEnvoisDuFil(await requeteEnvoisDuFil(db, filId));
  const marketing = await envoisMarketingDuFil(db, filId);
  return marketing.length === 0 ? r : { ...r, nos: { ...r.nos, gmailIds: [...r.nos.gmailIds, ...marketing] } };
}

// R4 et doublon 7 jours : envois au même demandeur (haché) OU sur une des commandes, depuis `depuis`. Sans haché ni commande :
// aucune requête (un filtre vide lirait toute la table). Une ligne `planifie` compte aussi comme un envoi (Simon, 2026-11-11 : même
// demandeur, même commande, deux fils avant le premier envoi = une seule réponse ; deux commandes différentes restent deux dossiers),
// mais par (même demandeur ET même commande) seulement : sa commande est une des `citees` (n° que le fil cite lui-même), ou l'un des deux
// côtés n'a pas de n° (une absence de n° vaut tout n°, comme calculerDoublons). Elle compte à son `cree_le`. Sauf celles du fil lui-même
// (`filId`) : sa propre ligne, qu'une nouvelle décision du fil remplace, n'est pas une relance.
export const ENVOIS_RECENTS = [...ENVOIS_LUS, 'planifie'] as const satisfies readonly StatutEnvoi[];

export function requeteEnvoisRecents(db: Pick<Db, 'select'>, hache: string | null, commandes: string[], depuis: Date, filId?: string, citees: string[] = []) {
  // Envois lus (partis ou tentés) : le fil cite un n° (Simon, 2026-11-11, A2), seule la même commande compte (celle du fil, ou un envoi
  // sans n° du même demandeur) ; une autre commande du même client est un nouveau dossier. Sans n° cité : demandeur ou commande lue.
  const memeCommande = citees.length === 0 ? [...(hache === null ? [] : [eq(envois.demandeurHache, hache)]), ...(commandes.length === 0 ? [] : [inArray(envois.commande, commandes)])]
    : [inArray(envois.commande, citees), ...(hache === null ? [] : [and(eq(envois.demandeurHache, hache), isNull(envois.commande))])];
  if (memeCommande.length === 0) return null;
  const planifiees = hache === null ? [] : [and(
    eq(envois.statut, 'planifie'), eq(envois.demandeurHache, hache),
    citees.length === 0 ? undefined : or(isNull(envois.commande), inArray(envois.commande, citees)),
    filId === undefined ? undefined : ne(envois.filId, filId),
  )];
  return db.select({ codeMessage: envois.codeMessage, statut: envois.statut, le: instantEnvoi, intention: decisions.intentionA, commande: envois.commande, filId: envois.filId, document: documentDeLEnvoi })
    .from(envois).leftJoin(decisions, eq(decisions.id, envois.decisionId))
    .where(and(or(and(or(...memeCommande), inArray(envois.statut, [...ENVOIS_LUS])), ...planifiees), or(
      gt(envois.envoyeLe, depuis), and(isNull(envois.envoyeLe), gt(envois.creeLe, depuis)), // coalesce, avec l'encodeur des colonnes
    )));
}

export async function envoisRecents(db: Db, hache: string | null, commandes: string[], depuis: Date, filId?: string, citees: string[] = []): Promise<EnvoiLu[]> {
  const q = requeteEnvoisRecents(db, hache, commandes, depuis, filId, citees);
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

// Lot L4 (D-C4, D-C5) : réclamations F1, F2 ou F3 ouvertes des commandes lues, par n° ('#15400', la clé que lit le routeur, core/route.ts
// reclamationDe). Ouverte : ticket `cree` sans « resolue » de Futurlog reçu après lui (ticketSansReponseSql). Plusieurs tickets ouverts sur une
// commande : le plus récent (cree_le, puis id) fait foi. `mailDepuis` : un mail Futurlog du même ticket (même dossier, même n° Futurlog) reçu après la
// création, d'un statut autre que `recue` (l'accusé de Futurlog ne dit rien du fond). `t66Envoye` : une T66 de la commande planifiée, prévue, envoyée
// ou ambiguë depuis la création du ticket (une T66 par réclamation), autre que l'envoi `saufEnvoi` (la ligne qui se relit elle-même à l'appel).
// Relevé du portail MyFuturLog (migration 0061) : `mailDepuis` est vrai aussi quand le dernier message public du même n° de ticket, lu au portail, est
// de Futurlog et postérieur à la création (Futurlog a répondu depuis notre dernier message). Aucune autre règle ne lit le portail.
export function requeteReclamationsOuvertes(db: Pick<Db, 'select'>, commandes: string[], saufEnvoi?: number) {
  const sauf = saufEnvoi === undefined ? sqlBrut`` : sqlBrut` and "e"."id" <> ${saufEnvoi}`;
  return db.select({
    commande: tickets.commande, code: tickets.codeAction,
    mailDepuis: sqlBrut<boolean>`(exists (select 1 from "mails_futurlog" "m" where "m"."dossier_id" = "tickets"."dossier_id" and "m"."ticket_futurlog" = "tickets"."ticket_futurlog" and "m"."recu_le" > "tickets"."cree_le" and "m"."statut" <> 'recue') or exists (select 1 from "tickets_portail" "p" where "p"."ticket_futurlog" = "tickets"."ticket_futurlog" and "p"."dernier_auteur" = 'futurlog' and "p"."dernier_message_le" > "tickets"."cree_le"))`,
    t66Envoye: sqlBrut<boolean>`exists (select 1 from "envois" "e" where "e"."commande" = "tickets"."commande" and "e"."code_message" = 'T66' and "e"."statut" in ('planifie', 'prevu', 'envoye', 'ambigu') and coalesce("e"."envoye_le", "e"."cree_le") >= "tickets"."cree_le"${sauf})`,
  }).from(tickets)
    .where(and(inArray(tickets.commande, commandes), inArray(tickets.codeAction, ['F1', 'F2', 'F3']), eq(tickets.statut, 'cree'), sqlBrut.raw(ticketSansReponseSql('tickets'))))
    .orderBy(desc(tickets.creeLe), desc(tickets.id));
}

export async function reclamationsOuvertes(db: Pick<Db, 'select'>, commandes: string[], saufEnvoi?: number): Promise<Record<string, ReclamationLue>> {
  if (commandes.length === 0) return {};
  const r: Record<string, ReclamationLue> = {};
  for (const l of await requeteReclamationsOuvertes(db, commandes, saufEnvoi)) {
    if (Object.hasOwn(r, l.commande)) continue; // le plus récent d'abord
    r[l.commande] = { code: l.code as ReclamationLue['code'], mailDepuis: l.mailDepuis === true, t66Envoye: l.t66Envoye === true };
  }
  return r;
}

// --- Écriture : planification, exécution et réconciliation des envois, tickets F1 (jobs/actions.ts, phase 3) ---
// Requêtes seules (non exécutées tant qu'on ne les attend pas) : les tests lisent leur SQL sans base. Aucun texte client.

export type LigneEnvoi = typeof envois.$inferInsert;

// Planification : une ligne `planifie` par (fil, modèle) ; une nouvelle décision du fil ne reprend que `planifie` ou `annule`
// (jamais prevu, envoye, ambigu ni echec : rien ne se renvoie). Rend l'id, ou rien si la ligne existante n'est pas reprenable.
export const ENVOIS_REPRENABLES = ['planifie', 'annule'] as const satisfies readonly StatutEnvoi[];

// Violation d'un index unique nommé, lue sur l'erreur du pilote ou sur sa cause (enveloppe de drizzle) : un conflit attendu devient une issue, jamais
// une erreur qui ferait tomber le passage.
export function violationUnique(e: unknown, contrainte: string): boolean {
  for (let x: unknown = e, i = 0; x !== null && typeof x === 'object' && i < 3; x = (x as { cause?: unknown }).cause, i++) {
    const o = x as { code?: unknown; constraint_name?: unknown };
    if (o.code === '23505' && o.constraint_name === contrainte) return true;
  }
  return false;
}

// Dossier de la décision (rattachée avant toute écriture externe) : l'envoi et le ticket le prennent d'elle, jamais d'un appelant.
const dossierDeLaDecision = (decisionId: number) => sqlBrut<number | null>`(select "dossier_id" from "decisions" where "id" = ${decisionId})`;

export function requetePlanifierEnvoi(db: Pick<Db, 'insert'>, ligne: LigneEnvoi) {
  const { filId: _f, codeMessage: _c, ...remplacables } = ligne;
  const dossierId = dossierDeLaDecision(ligne.decisionId);
  return db.insert(envois).values({ ...ligne, dossierId, statut: 'planifie' }).onConflictDoUpdate({
    target: [envois.filId, envois.codeMessage],
    set: { ...remplacables, dossierId, statut: 'planifie', detail: null, reports: 0, creeLe: sqlBrut`now()` },
    setWhere: inArray(envois.statut, [...ENVOIS_REPRENABLES]),
  }).returning({ id: envois.id });
}

// Lot L4 (D-C6) : relance unique planifiée par le job d'échéance (jobs/echeances.ts). Dossier de la conversation, écrit tel quel (store/conversations.ts
// reserverEnvoi refuse une relance sans dossier). Jamais une reprise : une ligne du même fil et du même code, quel que soit son statut (annulée
// comprise), ne se replanifie pas (aucun second essai, H7) ; rend alors aucune ligne.
export function requetePlanifierRelance(db: Pick<Db, 'insert'>, ligne: LigneEnvoi & { dossierId: number }) {
  return db.insert(envois).values({ ...ligne, statut: 'planifie' }).onConflictDoNothing({ target: [envois.filId, envois.codeMessage] }).returning({ id: envois.id });
}

// Envoi dû : `planifie` échu, avec ce que l'exécution relit (décision liée : route, actions, variante, présence du prénom).
export function requeteEnvoisDus(db: Pick<Db, 'select'>, maintenant: Date) {
  return db.select({
    id: envois.id, filId: envois.filId, messageGmail: envois.messageGmail, codeMessage: envois.codeMessage, modele: envois.modele,
    messageId: envois.messageId, commande: envois.commande, demandeurHache: envois.demandeurHache, auPlusTot: envois.auPlusTot,
    transporteur: envois.transporteur, colis: envois.colis, creeLe: envois.creeLe, reports: envois.reports, prenomHache: envois.prenomHache,
    route: decisions.route, actions: decisions.actions, variante: decisions.variante, prenomPresent: decisions.prenomPresent,
    reponseBaseId: envois.reponseBaseId, dossierId: envois.dossierId, // K8 : ligne `BASE` relue par son id, dossier comparé (jobs/actions.ts rendreBase)
    redactionId: envois.redactionId, // REDACTION-ENVOI-1220 : ligne `REDACTION` relue par son id (jobs/actions.ts rendreRedaction)
    codeDecision: decisions.codeMessage, // lot L4 : code de la décision source ; une relance (T24, T27) prend le flux de sa question (lot L5)
    // LANGUE-CLIENTE-1230 : langue lue par le classifieur, pour traduire la réponse juste avant l'envoi ; une suite née d'une réponse de Futurlog n'en a pas : la dernière lue dans la conversation.
    langue: sqlBrut<string | null>`coalesce(${decisions.langue}, (select "dl"."langue" from "decisions" "dl" where "dl"."fil_id" = ${envois.filId} and "dl"."langue" is not null order by "dl"."id" desc limit 1))`,
    documentQuestion: documentDeLaQuestion, // DOCUMENTS-IA-1223 : question posée par une réponse de l'IA (décision sans code) : document demandé, donc flux de la relance
    moteur: sqlBrut<boolean>`coalesce(${decisions.variante} = ${sqlBrut.raw(`'${VARIANTE_MOTEUR}'`)}, false)`, // littéral (constante du code) : aucun paramètre, les $n de la requête ne bougent pas // lot V4 : décision choisie par le moteur (core/moteur.ts), relue à l'envoi (moteur_envoi)
  }).from(envois).innerJoin(decisions, eq(decisions.id, envois.decisionId))
    .where(and(eq(envois.statut, 'planifie'), lte(envois.auPlusTot, maintenant)));
}

// Report dû à C1 (repli A) : une de plus sur la ligne encore `planifie` ; rend le nouveau compte (aucune ligne : plus planifie).
export function requeteReporterEnvoi(db: Pick<Db, 'update'>, id: number) {
  return db.update(envois).set({ reports: sqlBrut`${envois.reports} + 1` }).where(and(eq(envois.id, id), eq(envois.statut, 'planifie'))).returning({ reports: envois.reports });
}

// Intention (C16) : `planifie` devient `prevu`, empreinte du corps écrite, AVANT l'appel ; rien si la ligne n'est plus `planifie`.
// `modeleEmpreinte` (lot L5a) : empreinte du contenu du modèle rendu, posée dans le même UPDATE que l'intention.
export function requeteMarquerPrevu(db: Pick<Db, 'update'>, id: number, empreinte: string, modeleEmpreinte?: string) {
  return db.update(envois).set({ statut: 'prevu', empreinte, ...(modeleEmpreinte === undefined ? {} : { modeleEmpreinte }) }).where(and(eq(envois.id, id), eq(envois.statut, 'planifie'))).returning({ id: envois.id });
}

// Refus de Google certain avant tout envoi (429, limite de débit ou quota) : rien n'est parti, la ligne `prevu` redevient `planifie`
// (aucun report C1 consommé) et repart au passage suivant ; rien si elle n'est plus `prevu`.
export function requeteRendrePlanifie(db: Pick<Db, 'update'>, id: number) {
  return db.update(envois).set({ statut: 'planifie', empreinte: null }).where(and(eq(envois.id, id), eq(envois.statut, 'prevu'))).returning({ id: envois.id });
}

// Lignes `planifie` dont l'échéance est antérieure à `avant` (jobs/veille.ts : alerte d'un envoi qui attend trop), les plus anciennes d'abord.
export function requeteEnvoisEnAttente(db: Pick<Db, 'select'>, avant: Date) {
  return db.select({ id: envois.id, codeMessage: envois.codeMessage, auPlusTot: envois.auPlusTot }).from(envois)
    .where(and(eq(envois.statut, 'planifie'), lt(envois.auPlusTot, avant))).orderBy(asc(envois.auPlusTot), asc(envois.id));
}

// Annulation sans envoi : seulement depuis `planifie`.
export function requeteAnnulerEnvoi(db: Pick<Db, 'update'>, id: number, detail: string) {
  return db.update(envois).set({ statut: 'annule', detail: detail.slice(0, 200) }).where(and(eq(envois.id, id), eq(envois.statut, 'planifie')));
}

export interface IssueEnvoi {
  statut: 'envoye' | 'ambigu' | 'echec';
  detail?: string | null;
  gmailMessageId?: string | null;
  envoyeLe?: Date; // lot L14 : heure réelle d'un envoi réconcilié (internalDate du message retrouvé) ; absente : now()
}

// Issue d'un envoi tenté : depuis `prevu` (appel fait) ou `ambigu` (réconcilié, trouvé dans le fil). `envoye` date l'envoi.
export function requeteIssueEnvoi(db: Pick<Db, 'update'>, id: number, issue: IssueEnvoi, depuis: readonly StatutEnvoi[] = ['prevu', 'ambigu']) {
  return db.update(envois).set({
    statut: issue.statut, detail: issue.detail?.slice(0, 200) ?? null, gmailMessageId: issue.gmailMessageId ?? null,
    ...(issue.statut === 'envoye' ? { envoyeLe: issue.envoyeLe ?? sqlBrut`now()` } : {}),
  }).where(and(eq(envois.id, id), inArray(envois.statut, [...depuis]))).returning({ id: envois.id });
}

// Lot L14 (constat CR1) : levée d'un envoi automatique `ambigu` par l'administration. La réconciliation ne le sort jamais d'`ambigu` quand le
// message reste introuvable (compte envoi_ambigu_non_retrouve, puis plus relu du tout après la fenêtre de 60 jours) : sans levée, le fil et ses
// frères resteraient bloqués pour toujours. L'admin déclare avoir vérifié dans Gmail (messages envoyés) qu'il n'est pas parti : la ligne passe
// `annule` (statut existant, sans migration ; reprenable par une décision suivante, ENVOIS_REPRENABLES), détail nommé (`detail`, celui de la
// levée d'un message manuel). Rien si la ligne n'est plus `ambigu` (réconciliée entre-temps) ou n'est pas du dossier posté. Journal :
// store/reglages.ts, leverBlocageEnvoi, même transaction.
export function requeteLeverEnvoiAmbigu(db: Pick<Db, 'update'>, id: number, dossierId: number, detail: string) {
  return db.update(envois).set({ statut: 'annule', detail })
    .where(and(eq(envois.id, id), eq(envois.dossierId, dossierId), eq(envois.statut, 'ambigu'))).returning({ id: envois.id, filId: envois.filId });
}

// Envois tentés à réconcilier : `prevu` (processus coupé entre l'intention et le résultat) et `ambigu`, sur la fenêtre.
export function requeteEnvoisAReconcilier(db: Pick<Db, 'select'>, depuis: Date) {
  // codeMessage et demandeurHache (lot 5, 2026-11-16) : une réponse d'attente retrouvée envoyée écrit son exception (jobs/actions.ts, reconcilier).
  return db.select({
    id: envois.id, filId: envois.filId, statut: envois.statut, messageId: envois.messageId, creeLe: envois.creeLe, actions: decisions.actions,
    codeMessage: envois.codeMessage, demandeurHache: envois.demandeurHache, redactionId: envois.redactionId,
  }).from(envois).innerJoin(decisions, eq(decisions.id, envois.decisionId))
    .where(and(inArray(envois.statut, ['prevu', 'ambigu']), gt(envois.creeLe, depuis)));
}

// Décisions d'envoi effectif d'un passage antérieur mort ou dont une exception n'a pu s'écrire (hors rejeu, route non bloquée, sans F1, F2 ni F3 : le ticket a ses
// propres requêtes) qui n'ont ni ligne `envois` posée depuis leur écriture (même fil, même modèle : une ligne reprise par une décision plus
// récente a un cree_le neuf, donc ne compte pas pour l'ancienne) ni exception à la clé `decision:<id>` : le processus est mort entre
// l'enregistrement de la décision et `planifier` (passage `interrompu`), ou l'écriture de l'exception de `planifier` a échoué elle aussi
// (jobs/passage.ts clôture alors en échec `exception_non_ecrite`). Jamais un passage en échec ordinaire (lecture partielle) ni réussi : le catch
// de `planifier` y a écrit son exception, et la table ne garde pas le mode du flux à la décision (un flux alors en ombre n'a pas de ligne, sans
// que rien manque). Le mode courant du flux est relu par l'appelant. L'exception écrite, la décision sort de la requête.
export const ERREURS_PASSAGE_SANS_LIGNE = ['interrompu', 'exception_non_ecrite'] as const;

export function requeteDecisionsSansLigne(db: Pick<Db, 'select'>, passageId: number, depuis: Date) {
  return db.select({ id: decisions.id, filId: decisions.filId, route: decisions.route, codeMessage: decisions.codeMessage, demandeurHache: decisions.demandeurHache })
    .from(decisions).innerJoin(passages, eq(passages.id, decisions.passageId))
    .where(and(
      eq(passages.mode, 'envoi'), eq(passages.statut, 'echec'), inArray(passages.erreur, [...ERREURS_PASSAGE_SANS_LIGNE]), ne(decisions.passageId, passageId), gt(decisions.decideLe, depuis), not(like(decisions.versionRouteur, REJEU)),
      eq(decisions.routeAujourdhui, decisions.route), sqlBrut`${decisions.codeMessage} is not null`, sqlBrut`not (${decisions.actions} @> '["F1"]'::jsonb or ${decisions.actions} @> '["F2"]'::jsonb or ${decisions.actions} @> '["F3"]'::jsonb)`,
      // K8 : une T15 servie par une réponse tirée de la base a sa ligne `BASE` (même fil, même message).
      sqlBrut`not exists (select 1 from "envois" e where e."fil_id" = ${decisions.filId} and (e."code_message" = ${decisions.codeMessage} or (${decisions.codeMessage} = 'T15' and e."code_message" = 'BASE' and e."message_gmail" = ${decisions.messageGmail})) and e."cree_le" >= ${decisions.decideLe})`,
      sqlBrut`not exists (select 1 from "decisions" x where x."message_gmail" = 'decision:' || ${decisions.id})`,
    ));
}

// Ticket : une ligne `prevu` posée avant l'appel ; un ticket `echec` (refus sûr, rien créé) est repris, tout autre statut non.
// `modeleEmpreinte` (lot L5a) : empreinte du contenu du F1 rendu, remplacée à la reprise.
export function requeteReserverTicket(db: Pick<Db, 'insert'>, ligne: typeof tickets.$inferInsert) {
  const dossierId = dossierDeLaDecision(ligne.decisionId);
  return db.insert(tickets).values({ ...ligne, dossierId, statut: 'prevu' }).onConflictDoUpdate({
    target: [tickets.commande, tickets.codeAction],
    set: { passageId: ligne.passageId, decisionId: ligne.decisionId, dossierId, statut: 'prevu', detail: null, ticketFuturlog: null, logId: null, creeLe: sqlBrut`now()`, resultatLe: null, modeleEmpreinte: ligne.modeleEmpreinte ?? null },
    setWhere: eq(tickets.statut, 'echec'),
  }).returning({ id: tickets.id });
}

export interface IssueTicket {
  statut: 'cree' | 'ambigu' | 'echec';
  detail?: string | null;
  ticketFuturlog?: string | null;
  logId?: string | null;
}

export function requeteIssueTicket(db: Pick<Db, 'update'>, id: number, issue: IssueTicket) {
  return db.update(tickets).set({
    statut: issue.statut, detail: issue.detail?.slice(0, 200) ?? null, ticketFuturlog: issue.ticketFuturlog ?? null, logId: issue.logId ?? null,
    resultatLe: sqlBrut`now()`,
  }).where(and(eq(tickets.id, id), eq(tickets.statut, 'prevu')));
}

// Tickets `prevu` à réconcilier : l'appel Futurlog a peut-être eu lieu (processus coupé), personne n'a écrit son issue. Lus au début du
// passage, sous le verrou : tout ticket `prevu` à ce moment est celui d'un passage mort. Le fil et le demandeur viennent de la décision.
export function requeteTicketsAReconcilier(db: Pick<Db, 'select'>) {
  return db.select({ id: tickets.id, decisionId: tickets.decisionId, filId: decisions.filId, demandeurHache: decisions.demandeurHache })
    .from(tickets).innerJoin(decisions, eq(decisions.id, tickets.decisionId)).where(eq(tickets.statut, 'prevu'));
}

// Tickets `cree` d'un passage antérieur dont le fil n'a aucune ligne envois de son e-mail (T2 ou T5) posée depuis la création du ticket (processus coupé avant la
// planification de l'e-mail, ou planification en échec ; une ligne reprise par une autre décision a un cree_le neuf, donc ne compte pas) et aucune exception à la clé `ticket:<id>:<décision>` (jobs/actions.ts, ticketOuvertSansEmail) : un ticket réel
// que rien ne suit. L'exception écrite, le ticket sort de la requête.
export function requeteTicketsCreesSansEmail(db: Pick<Db, 'select'>, passageId: number) {
  return db.select({ id: tickets.id, decisionId: tickets.decisionId, filId: decisions.filId, demandeurHache: decisions.demandeurHache })
    .from(tickets).innerJoin(decisions, eq(decisions.id, tickets.decisionId))
    .where(and(
      eq(tickets.statut, 'cree'), ne(tickets.passageId, passageId),
      // F6 et F7 (gestes de H12 b) : leur suite est portée par le geste (jobs/actions.ts traiterGestes), jamais par un e-mail de ticket ; littéraux.
      // F3 (rupture 9, D-F6) : aucun e-mail à l'ouverture ; T8 suit la décision de Futurlog, sur un clic. Il n'attend donc rien ici.
      sqlBrut`"tickets"."code_action" in ('F1', 'F2')`,
      // E-mail qui suit chaque ticket : T2 après F1, T5 après F2 (core/route.ts) ; écrit en littéraux (aucun paramètre dans le CASE).
      sqlBrut`not exists (select 1 from "envois" e where e."fil_id" = ${decisions.filId} and e."code_message" = (case "tickets"."code_action" when 'F1' then 'T2' when 'F2' then 'T5' end) and e."cree_le" >= ${tickets.creeLe})`,
      sqlBrut`not exists (select 1 from "decisions" x where x."message_gmail" = 'ticket:' || ${tickets.id} || ':' || ${tickets.decisionId})`,
      // F1 d'une campagne `message` (migration 0091, store/campagnes-reclamations.ts) : le message de la campagne l'annonce, aucun T2 n'est attendu ; SEULEMENT tant
      // que ce message existe (ligne envois_manuels de la campagne sur ce fil, ni annulée ni en échec) ET que le ticket porte encore l'ancre de la cible (repris
      // après un échec par une décision du routeur, il attend son T2 comme tout F1 : revue du 2026-12-15), sinon le ticket reste signalé. Littéraux.
      sqlBrut`not exists (select 1 from "campagnes_reclamations" cr inner join "envois_manuels" cm on cm."campagne_id" = cr."campagne_id" and cm."fil_id" = cr."fil_id" where cr."ticket_id" = "tickets"."id" and ${decisions.messageGmail} = 'campagne:' || cr."campagne_id" || ':' || cr."fil_id" || ':ancre' and cm."statut" not in ('annule', 'echec'))`,
    ));
}

// --- Alertes, disjoncteur, récapitulatif (docs/application.md phase 4) ---
// Réglages : `alertes_actives` ('oui' seul ouvre l'envoi, absent = coupé) et `alertes_destinataires` (liste d'adresses de l'équipe,
// absent ou vide = aucun envoi). Les alertes sont écrites dans `alertes` quoi qu'il arrive ; seul l'e-mail est conditionné.

export const CLE_ALERTES_ACTIVES = 'alertes_actives';
export const CLE_ALERTES_DESTINATAIRES = 'alertes_destinataires';
const ADRESSE_ALERTE = /^[^\s@<>",;]+@[^\s@<>",;]+\.[a-z]{2,}$/i;

export interface ReglagesAlertes {
  actives: boolean;
  destinataires: string[];
}

// Valeur inconnue ou adresse invalide : erreur, jamais une adresse devinée.
export function reglagesAlertesDeLignes(lignes: { cle: string; valeur: string }[]): ReglagesAlertes {
  const par = new Map(lignes.map((l) => [l.cle, l.valeur]));
  const actives = par.get(CLE_ALERTES_ACTIVES) ?? null;
  if (actives !== null && actives !== 'oui' && actives !== 'non') throw new Error(`${CLE_ALERTES_ACTIVES} : valeur inconnue`);
  const brut = (par.get(CLE_ALERTES_DESTINATAIRES) ?? '').split(/[,;\s]+/).map((a) => a.trim().toLowerCase()).filter(Boolean);
  if (brut.some((a) => !ADRESSE_ALERTE.test(a))) throw new Error(`${CLE_ALERTES_DESTINATAIRES} : valeur invalide`);
  return { actives: actives === 'oui', destinataires: [...new Set(brut)] };
}

export function requeteReglagesAlertes(db: Pick<Db, 'select'>) {
  return db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres)
    .where(inArray(parametres.cle, [CLE_ALERTES_ACTIVES, CLE_ALERTES_DESTINATAIRES]));
}

export async function lireReglagesAlertes(db: Db): Promise<ReglagesAlertes> {
  return reglagesAlertesDeLignes(await requeteReglagesAlertes(db));
}

export interface NouvelleAlerte {
  type: TypeAlerte;
  flux: string | null;
  detail: string; // codes et comptes, jamais de donnée client
}

export function requeteEcrireAlerte(db: Pick<Db, 'insert'>, a: NouvelleAlerte) {
  return db.insert(alertes).values({ type: a.type, flux: a.flux, detail: a.detail.slice(0, 200) }).returning({ id: alertes.id });
}

// Alerte déjà écrite depuis `depuis` pour ce type, ce flux et ce détail : un relancement ne la double pas.
export function requeteAlerteRecente(db: Pick<Db, 'select'>, a: NouvelleAlerte, depuis: Date) {
  return db.select({ id: alertes.id }).from(alertes).where(and(
    eq(alertes.type, a.type), eq(alertes.detail, a.detail.slice(0, 200)), a.flux === null ? isNull(alertes.flux) : eq(alertes.flux, a.flux), gte(alertes.creeLe, depuis),
  )).limit(1);
}

export interface AlerteLue {
  id: number;
  creeLe: Date;
  type: TypeAlerte;
  flux: string | null;
  detail: string;
}

// À envoyer : jamais envoyée, créée depuis `depuis` (une alerte restée en base pendant que l'e-mail était coupé ne part pas des jours plus tard).
export function requeteAlertesAEnvoyer(db: Pick<Db, 'select'>, depuis: Date) {
  return db.select({ id: alertes.id, creeLe: alertes.creeLe, type: alertes.type, flux: alertes.flux, detail: alertes.detail }).from(alertes)
    .where(and(isNull(alertes.envoyeeLe), gte(alertes.creeLe, depuis))).orderBy(asc(alertes.id));
}

// Intention avant l'appel : posée ici, remise à null seulement par un refus sûr (requeteRendreAlertes).
export function requeteReclamerAlertes(db: Pick<Db, 'update'>, ids: number[]) {
  return db.update(alertes).set({ envoyeeLe: sqlBrut`now()` }).where(and(inArray(alertes.id, ids), isNull(alertes.envoyeeLe))).returning({ id: alertes.id });
}

export function requeteRendreAlertes(db: Pick<Db, 'update'>, ids: number[]) {
  return db.update(alertes).set({ envoyeeLe: null }).where(inArray(alertes.id, ids));
}

// Garde à l'exécution (H13, correction 9) : preuves du premier appel, plafonds d'argent et de nombre, position automatique d'une action ne s'écrivent
// jamais ici (script, job, migration, test) : seul changerReglage (store/reglages.ts) les écrit, rôle admin, panneau coché et journal dans la même
// transaction ; une preuve absente est aussi posée par poserPreuveDuPremierClic (premier appel cliqué, réussi et relu conforme). Lève avant toute requête.
export function requeteEcrireParametre(db: Pick<Db, 'insert'>, cle: string, valeur: string) {
  if (ecritureProtegee(cle, valeur)) throw new Error(`parametre protégé : ${cle} s'écrit seulement par la page Réglages (administration)`);
  return db.insert(parametres).values({ cle, valeur }).onConflictDoUpdate({ target: parametres.cle, set: { valeur, majLe: sqlBrut`now()` } });
}

export type EtatDisjoncteur = 'ouvert' | 'ferme';

export function requeteEtatsDisjoncteur(db: Pick<Db, 'select'>) {
  return db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres)
    .where(inArray(parametres.cle, FLUX.map((f) => `disjoncteur_${f}`)));
}

// Absent = fermé ; valeur inconnue : erreur (comme reglagesDeLignes).
export function etatsDisjoncteurDeLignes(lignes: { cle: string; valeur: string }[]): Record<string, EtatDisjoncteur> {
  const par = new Map(lignes.map((l) => [l.cle, l.valeur]));
  return Object.fromEntries(FLUX.map((f) => {
    const v = par.get(`disjoncteur_${f}`) ?? null;
    if (v !== null && v !== 'ouvert' && v !== 'ferme') throw new Error(`disjoncteur_${f} : valeur inconnue`);
    return [f, v === 'ouvert' ? 'ouvert' : 'ferme'];
  }));
}

export async function lireEtatsDisjoncteur(db: Db): Promise<Record<string, EtatDisjoncteur>> {
  return etatsDisjoncteurDeLignes(await requeteEtatsDisjoncteur(db));
}

// Un changement d'état et son alerte dans la même transaction : jamais un flux ouvert sans trace, jamais une trace sans effet.
export async function changerDisjoncteur(db: Db, flux: string[], etat: EtatDisjoncteur, alertesAEcrire: NouvelleAlerte[]): Promise<void> {
  for (const f of flux) if (!FLUX.includes(f)) throw new Error('flux inconnu');
  await db.transaction(async (tx) => {
    for (const f of flux) await requeteEcrireParametre(tx, `disjoncteur_${f}`, etat);
    for (const a of alertesAEcrire) await requeteEcrireAlerte(tx, a);
  });
}

// Dernière réouverture journalisée : la fenêtre du disjoncteur repart de là (sinon les mêmes 3 jours le refermeraient aussitôt).
// `flux` null : la dernière réouverture GLOBALE (alerte sans flux, `--fermer tous`), seule à remettre à zéro le critère global ; une clé de flux :
// la dernière réouverture de ce flux ou globale, celle d'un autre flux ne le concerne pas.
export function requeteDerniereFermeture(db: Pick<Db, 'select'>, flux: string | null) {
  return db.select({ creeLe: alertes.creeLe }).from(alertes).where(and(
    eq(alertes.type, 'disjoncteur_ferme'), flux === null ? isNull(alertes.flux) : or(isNull(alertes.flux), eq(alertes.flux, flux)),
  )).orderBy(desc(alertes.id)).limit(1);
}

// Lot L7a : une re-décision (`+fil:<n>`, relance du flux) remplace la décision d'origine du même message dans les COMPTEURS (canvas, disjoncteur) :
// seule compte la plus récente décision non rejeu de chaque message (id croissant ; un rejeu ne remplace rien). La file et la chronologie gardent
// tout l'historique. Sous-requête servie par l'index unique (message_gmail, version_routeur).
export const decisionLaPlusRecente = sqlBrut`not exists (select 1 from ${decisions} as "d_plus_recente" where "d_plus_recente"."message_gmail" = ${decisions.messageGmail} and "d_plus_recente"."id" > ${decisions.id} and "d_plus_recente"."version_routeur" not like ${REJEU})`;

// Décisions réelles de la fenêtre (jamais un rejeu, la plus récente de chaque message), une ligne par décision : le calcul agrège en code.
export function requeteDecisionsDepuis(db: Pick<Db, 'select'>, depuis: Date, jusqua?: Date) {
  return db.select({
    route: decisions.route, codeMessage: decisions.codeMessage, motif: decisions.motif, intentionA: decisions.intentionA, intentionB: decisions.intentionB,
    tokensEntree: decisions.tokensEntree, dossierId: decisions.dossierId,
  }).from(decisions).where(and(gte(decisions.decideLe, depuis), jusqua === undefined ? undefined : lt(decisions.decideLe, jusqua), not(like(decisions.versionRouteur, REJEU)),
    decisionLaPlusRecente));
}

// Passages clos ou en cours, hors rejeu (les comptes d'un rejeu portent `rejeu`) et hors passages `manuels` (compte `manuels_seulement`, posé à l'ouverture),
// les plus récents d'abord. Un passage manuels ne lit ni ne décide aucun fil : il ne vaut ni passage du créneau (veille) ni passage sans échec
// classifieur (disjoncteur), et doit rester hors de la fenêtre lue (PASSAGES_LUS) : le filtre est en SQL. Lot L7a : de même pour un passage `fil`
// (compte `fil_seulement`, posé à l'ouverture), qui ne décide qu'un fil choisi par l'équipe ; lot L9 : de même pour un passage `campagne`
// (compte `campagne_seulement`), qui ne décide que les cibles d'une campagne.
export function requetePassagesDepuis(db: Pick<Db, 'select'>, depuis: Date, limite: number) {
  return db.select({ id: passages.id, debut: passages.debut, statut: passages.statut, comptes: passages.comptes, erreur: passages.erreur }).from(passages)
    .where(and(gte(passages.debut, depuis), sqlBrut`${passages.comptes}->>'rejeu' is null`, sqlBrut`${passages.comptes}->>'manuels_seulement' is null`,
      sqlBrut`${passages.comptes}->>'fil_seulement' is null`, sqlBrut`${passages.comptes}->>'campagne_seulement' is null`)).orderBy(desc(passages.id)).limit(limite);
}

// Récapitulatif d'un jour : lignes de statuts et de codes seulement, sur [debut, fin).
export function requeteJourEnvois(db: Pick<Db, 'select'>, debut: Date, fin: Date) {
  return db.select({ statut: envois.statut }).from(envois).where(and(gte(envois.creeLe, debut), lt(envois.creeLe, fin)));
}
export function requeteJourBrouillons(db: Pick<Db, 'select'>, debut: Date, fin: Date) {
  return db.select({ statut: brouillons.statut }).from(brouillons).where(and(gte(brouillons.creeLe, debut), lt(brouillons.creeLe, fin)));
}
export function requeteJourTickets(db: Pick<Db, 'select'>, debut: Date, fin: Date) {
  return db.select({ statut: tickets.statut }).from(tickets).where(and(gte(tickets.creeLe, debut), lt(tickets.creeLe, fin)));
}
export function requeteJourTicketsSimules(db: Pick<Db, 'select'>, debut: Date, fin: Date) {
  return db.select({ id: ticketsSimules.id }).from(ticketsSimules).where(and(gte(ticketsSimules.creeLe, debut), lt(ticketsSimules.creeLe, fin)));
}
export function requeteJourAlertes(db: Pick<Db, 'select'>, debut: Date, fin: Date) {
  return db.select({ type: alertes.type }).from(alertes).where(and(gte(alertes.creeLe, debut), lt(alertes.creeLe, fin)));
}

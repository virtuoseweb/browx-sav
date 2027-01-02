// Harnais partagé des parcours de bout en bout (h12/auto-parcours.md §3 et §4, lot H0.2). Aucun test ici : les fichiers de jobs/parcours
// l'importent. Son import n'a aucun effet : l'horloge décalée et le bouchon `fetch` ne s'installent qu'à l'appel de baseDuHarnais.
//
// Ce qui tourne est le vrai service : `main` de jobs/passage.ts (verrou, interrupteur, migrations, créneau, modes, routeur, décisions, envois),
// avec les vrais dépôts de la base. Seuls les connecteurs sont faux (Gmail, Shopify, Futurlog, Claude), et stricts : un appel non permis est
// inscrit dans `violations` puis lève. Une écriture permise relit d'abord sa réservation par une SECONDE connexion (ligne validée en base).
// Aucun état n'est posé en SQL : les réglages passent par changerReglage (store/reglages.ts), en rôle admin, avec le panneau.
import { REGLE_F3_PIECES_LUES } from '../../core/documents-ia.ts';
import { AUTEUR_SERVICE } from '../../store/validations.ts';
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import postgres from 'postgres';
import type { CommandeDocument } from '../../core/facture.ts';
import type { CommandeGeste, ResultatAnnulation, RemboursementRelu } from '../../connectors/shopify-ecriture.ts';
import type { LectureMontants } from '../../core/remboursement.ts';
import type { CommandeShopify } from '../../connectors/shopify.ts';
import type { ExpeditionFuturlog } from '../../connectors/futurlog.ts';
import type { FilGmail, MessageGmail } from '../../connectors/gmail.ts';
import type { DemandeEnvoi } from '../../connectors/gmail-envoi.ts';
import type { DemandeTicket } from '../../connectors/futurlog-support.ts';
import { sansNosBrouillons } from '../../connectors/gmail-brouillons.ts';
import type { EntreeA, ResultatClassifieur } from '../../core/classifieurs.ts';
import type { SortieClassifieur } from '../../core/route/types.ts';
import type { EntreeSuite } from '../../core/suite-classifieur.ts';
import type { SortieClassifieurSuite } from '../../core/suite.ts';
import { ouvrir } from '../../store/db.ts';
import type { Db } from '../../store/db.ts';
import { RefusReglage, changerPlafondCout, changerReglage } from '../../store/reglages.ts';
import { FLUX } from '../../store/db.ts';
import { CLES_POSITION, CLES_PREUVES_LISTE, CLE_REMBOURSEMENT_PERIMETRE, CLE_RENVOI_APRES_PERTE } from '../../core/gestes-positions.ts';
import { CLE_ECHEANCES } from '../../store/conversations.ts';
import { CODES_RELANCE } from '../../core/conversation.ts';
import { choisirModele } from '../../core/moteur.ts';
import { choisirRecours } from '../../core/recours.ts';
import { empreinteModele } from '../../core/modeles.ts';
import type { CodeModele } from '../../core/modeles.ts';
import { contenuActif } from '../../store/modeles.ts';
import { empreinteTexte } from '../../connectors/gmail-brouillons.ts';
import { requeteExceptions } from '../../store/tableau.ts';
import { derniereDecisionDuFil, ficheDeDecision } from '../../store/validations.ts';
import { commandeRelueDe, diffusionSur, ecritureSurConnecteurs, lecteurSuivi } from '../actions.ts';
import type { ConnecteursEcriture } from '../actions.ts';
import { brouillonsSurOutils } from '../brouillons.ts';
import { VARIABLES, main } from '../passage.ts';
import { produireRapport } from '../recapitulatif.ts';
import { URL_DISPATCH as URL_DISPATCH_FICTIF } from '../../application/lib/declencheur.ts';
import type { DepsPassage, Sources } from '../passage.ts';

// Motifs des `todo` des fichiers de parcours : un parcours rouge attend le lot qui le rend vert (S0-8).
// GESTES et INVARIANTS (revue du 2026-11-21) : P5 D1, A et ambigu, P8 et S0-11 attendent le faux Shopify des gestes et les clics (H0-GESTES-CLICS) ;
// les invariants 4 à 7, 11 et 12 ne sont pas encore relus par `invariants` (H0-INVARIANTS). scripts/tests-base-ci.sh lit la même liste.
export const SUITES_PARCOURS = ['CONVERSATION', 'FUTURLOG', 'VALIDATIONS', 'GESTES', 'INVARIANTS'] as const;
export type SuiteParcours = (typeof SUITES_PARCOURS)[number];

export const BOITE = 'sav@browx.example';
export const JOUR_MS = 86_400_000;

// --- Horloge qui coule (D-H1) ---
// Node : Date remplacée par une sous-classe (réel + décalage) ; base : horloge_test.now() = pg_catalog.now() + décalage, devant pg_catalog dans le
// search_path de la base, et défauts des colonnes réécrits. Le décalage est posé au niveau de la base (ALTER DATABASE, lu par toute connexion
// neuve : celle de main, celle des clics) et sur la connexion du harnais (set_config). Il ne change qu'entre deux passages, jamais en arrière.
const DateReelle = globalThis.Date;
let decalageMs = 0;
// Calendrier des phases (revue de la vague 3, constat « horloge du harnais ») : les parcours écrivent leurs dates dans le calendrier de 2026 à 2032 (heure d'hiver,
// jours ouvrés choisis un à un). L'horloge ne recule jamais : dès que l'horloge réelle a rattrapé la première (2026-12-01 06:00 UTC), `aller` échouait pour
// tous les parcours. Chaque date de ce calendrier est donc décalée d'un multiple de 28 ans, le plus petit qui la met au moins 2 jours devant l'horloge réelle :
// 28 ans = 1461 semaines pleines (de 1901 à 2099), les jours de la semaine et les fériés fixes ne bougent pas. Une date déjà simulée (2040 et après) n'est pas retouchée.
const ANNEE_FIN_CALENDRIER_DE_PHASE = 2040;
export function calendrierDePhase(instant: Date, reel: number = DateReelle.now()): Date {
  if (instant.getUTCFullYear() >= ANNEE_FIN_CALENDRIER_DE_PHASE) return instant;
  let pas = 0;
  while (Date.UTC(2026 + 28 * pas, 11, 1, 6) < reel + 2 * 86_400_000) pas++;
  if (pas === 0) return instant;
  const d = instant;
  return new DateReelle(Date.UTC(d.getUTCFullYear() + 28 * pas, d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()));
}
let horlogeInstallee = false;
function installerHorloge(): void {
  if (horlogeInstallee) return;
  class DateDecalee extends DateReelle {
    constructor(...a: unknown[]) {
      if (a.length === 0) super(DateReelle.now() + decalageMs);
      else super(...(a as [string]));
    }
    static override now(): number {
      return DateReelle.now() + decalageMs;
    }
  }
  globalThis.Date = DateDecalee as DateConstructor;
  horlogeInstallee = true;
}

declare const marque: unique symbol;
export interface BaseHarnais {
  readonly [marque]: true;
  url: string;
  sql: postgres.Sql;
  db: Db;
  relecture: postgres.Sql; // seconde connexion : relit une réservation validée avant chaque écriture permise
  horloge: { aller(instant: Date): Promise<void>; avancer(ms: number): Promise<void>; maintenant(): Date };
  fermer(): Promise<void>;
}

// Défauts de colonnes de `public` qui appellent now() sans schéma (S0-2 exige une liste vide après la réécriture).
// Lu sous search_path = pg_catalog seul, pour que horloge_test.now() s'écrive qualifié et pg_catalog.now() nu.
export async function defautsSansHorloge(sql: postgres.Sql): Promise<string[]> {
  const lignes = await sql.begin(async (tx) => {
    await tx`set local search_path to pg_catalog`;
    return tx<{ t: string; c: string }[]>`select c.relname as t, a.attname as c from pg_attrdef d join pg_class c on c.oid = d.adrelid
      join pg_namespace n on n.oid = c.relnamespace join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
      where n.nspname = 'public' and pg_get_expr(d.adbin, d.adrelid) ~ '(^|[^._a-z])now\\(\\)'`;
  });
  return lignes.map((l) => `${l.t}.${l.c}`).sort();
}

export async function baseDuHarnais(url: string): Promise<BaseHarnais> {
  const hote = new URL(url).hostname;
  if (hote !== 'localhost' && hote !== '127.0.0.1') throw new Error('base du harnais : localhost ou 127.0.0.1 seulement');
  installerHorloge();
  installerBouchon();
  decalageMs = 0;
  const admin = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const [{ nom }] = await admin<{ nom: string }[]>`select current_database() as nom`;
    if (!/^[a-z][a-z0-9_]*$/.test(nom!)) throw new Error('base du harnais : nom de base inattendu');
    await admin.unsafe(`create schema if not exists horloge_test`);
    await admin.unsafe(`create or replace function horloge_test.now() returns timestamptz language sql stable as $$ select pg_catalog.now() + current_setting('horloge_test.decalage')::interval $$`);
    for (const l of await admin<{ t: string; c: string; d: string }[]>`select table_name as t, column_name as c, column_default as d from information_schema.columns
      where table_schema = 'public' and column_default is not null and column_default ~ '(^|[^._a-z])now\\(\\)'`) {
      const d = l.d.replace(/(^|[^._a-z])now\(\)/g, '$1horloge_test.now()');
      await admin.unsafe(`alter table public."${l.t}" alter column "${l.c}" set default ${d}`);
    }
    await admin.unsafe(`alter database ${nom} set search_path to public, horloge_test, pg_catalog`);
    await admin.unsafe(`alter database ${nom} set horloge_test.decalage to '0 milliseconds'`);
    const base = ouvrir(url);
    const relecture = postgres(url, { max: 1, onnotice: () => {} });
    const poser = async (): Promise<void> => {
      const v = `${decalageMs} milliseconds`;
      await admin.unsafe(`alter database ${nom} set horloge_test.decalage to '${v}'`);
      await base.sql`select set_config('horloge_test.decalage', ${v}, false)`;
      await relecture`select set_config('horloge_test.decalage', ${v}, false)`;
    };
    await poser();
    const h = {
      url, sql: base.sql, db: base.db, relecture,
      horloge: {
        async aller(instant: Date) {
          const d = calendrierDePhase(instant).getTime() - DateReelle.now();
          if (d < decalageMs - 1000) throw new Error('horloge : jamais en arrière');
          decalageMs = d;
          await poser();
        },
        async avancer(ms: number) {
          if (ms < 0) throw new Error('horloge : jamais en arrière');
          decalageMs += ms;
          await poser();
        },
        maintenant: () => new Date(),
      },
      async fermer() {
        await base.fermer();
        await relecture.end({ timeout: 5 });
        await admin.end({ timeout: 5 });
      },
    };
    return h as unknown as BaseHarnais;
  } catch (e) {
    await admin.end({ timeout: 5 });
    throw e;
  }
}

// Prochain créneau (11 h du lundi au vendredi, ou 19 h du lundi au vendredi et du dimanche, à Paris : le créneau du soir couvre 19 h 00 à 20 h 30, décision de
// Brow.X du 2026-11-30, plus de passage à 16 h) strictement après `apres`, à la minute `minute`, été comme hiver.
const HEURE_PARIS = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', hourCycle: 'h23' });
const heureDeParis = (d: Date): number => Number(HEURE_PARIS.format(d));
export function creneauSuivant(apres: Date, heure: 11 | 19 = 11, minute = 5): Date {
  const j = new DateReelle(apres.getTime());
  for (let i = 0; i < 15; i++) {
    let c = new DateReelle(Date.UTC(j.getUTCFullYear(), j.getUTCMonth(), j.getUTCDate() + i, heure - 1, minute));
    if (heureDeParis(c) !== heure) c = new DateReelle(c.getTime() - 3_600_000); // heure d'été : l'horloge simulée y arrive (et la vraie, le 28 mars 2027)
    const jour = c.getUTCDay();
    if (jour !== 6 && (jour !== 0 || heure === 19) && c.getTime() > apres.getTime()) return c;
  }
  throw new Error('créneau introuvable');
}

// --- Bouchon fetch : aucun appel dehors ---
// Toute adresse est une violation, sauf celles servies par un clic en cours (lot suivant). L'environnement factice de main n'emploie que des
// hôtes `.invalid`.
const violationsGlobales: string[] = [];
let bouchonInstalle = false;
const fetchReel = globalThis.fetch;
// Pendant un clic seulement (cliquer) : le dispatch GitHub fictif et la boutique fictive répondent ; hors clic, ces adresses sont des violations.
let serviDuClic: ((u: string, init?: RequestInit) => Response | null) | null = null;
function installerBouchon(): void {
  if (bouchonInstalle) return;
  globalThis.fetch = (async (entree: string | URL | Request, init?: RequestInit) => {
    const u = typeof entree === 'string' ? entree : entree instanceof URL ? entree.href : entree.url;
    const servi = serviDuClic?.(u, init) ?? null;
    if (servi !== null) return servi;
    let hote = '?';
    try {
      hote = new URL(u).hostname;
    } catch { /* adresse illisible : nommée telle quelle */ }
    violationsGlobales.push(`fetch:${hote}`);
    throw new Error(`appel dehors refusé par le harnais : ${hote}`);
  }) as typeof fetch;
  bouchonInstalle = true;
}
export const violationsFetch = (): string[] => [...violationsGlobales];
// Seul S0-3 b appelle les vrais connecteurs exprès : il relève leurs appels puis vide la liste, pour que les invariants suivants restent stricts.
export const viderViolationsFetch = (): string[] => violationsGlobales.splice(0);
export const fetchDuSysteme = fetchReel;

// Environnement factice de main : aucune valeur réelle, hôtes `.invalid`.
export function envFactice(extra: Record<string, string> = {}): Record<string, string> {
  const env: Record<string, string> = Object.fromEntries(VARIABLES.map((k) => [k, `valeur-fictive-${k.toLowerCase()}`]));
  Object.assign(env, {
    DATABASE_URL: 'postgres://personne@base.invalid:5432/aucune', FUTURLOG_API_BASE_URL: 'https://futurlog.invalid', SAV_MAILBOX: BOITE,
    SHOPIFY_STORE_HANDLE: 'boutique-fictive', SHOPIFY_API_VERSION: '2026-10', SAV_CLE_HACHAGE: process.env.SAV_CLE_HACHAGE ?? '',
  }, extra);
  return env;
}

// --- Monde : faux connecteurs stricts ---

export type Ecriture = 'envoyer' | 'creerTicket' | 'repondreTicket' | 'annuler' | 'rembourser' | 'creerRenvoi' | 'brouillon' | 'alerte' | 'claude';

// Faux Shopify des gestes (D-H3, formes de jobs/gestes-executeur.test.ts decorH13) : une commande de la boutique du monde, en centimes. Les lectures
// (commande du geste, montants, relecture avant refundCreate, job d'annulation) reflètent les écritures (orderCancel, refundCreate, orderCreate).
export interface ArticleBoutique {
  id: string; // gid Shopify fictif
  numero: string;
  totalCentimes: number;
  portCentimes: number;
  rembourseCentimes: number;
  annulee: boolean;
  expedition: string;
  effetDeBord: number; // centimes remboursés par orderCancel lui-même (0 : jamais)
  job: { resultat: string; lu: ResultatAnnulation } | null;
  renvois: { geste: number; numero: string }[];
  adresse: CommandeGeste['adresse'] & object; // fictive, en mémoire (jamais en base : invariant 7 et P6) ; la cliente la change dans Shopify
}
export interface AppelJournal { outil: string; objet: string; n: number }

export interface Scenario {
  // Classification de chaque message (texte de l'unité classée) : null = appel non prévu, donc violation.
  classer?(e: EntreeA): SortieClassifieur | null; // absent : la table `classements` du monde (poser)
  permis?: Ecriture[];
  ambigu?: { envoyer?: number }; // n premiers envois : erreur réseau APRÈS l'ajout du message au fil
  // Faux Claude (permis `claude` requis) : réponse JSON rendue pour chaque `messages.create`, tirée de la requête ; toute autre propriété lue est une violation.
  claude?(requete: string): unknown;
  // PRODUIT-DEFECTUEUX-SUITE : la lecture des pièces par l'IA passe par ce même faux Claude (`clientPieces`), les octets par le faux Gmail (`lirePiece`).
  // Absent : aucune des deux sources, comme avant (les parcours existants gardent leurs pièces non lues).
  lecturePieces?: boolean;
  // Lot suites (2026-11-23) : faux classifieur de suite (core/suite-classifieur.ts), appelé par le passage quand la règle ne tranche pas le type d'un
  // message suivant ; null = appel non prévu (violation). Absent : aucune source, le passage garde la sortie d'avant (repli de parité).
  classerSuite?(e: EntreeSuite): SortieClassifieurSuite | null;
}

export interface Monde {
  documents: Map<string, CommandeDocument>; // FACTURE-SERVICE-0101 : commandes telles que la facture les lit dans Shopify
  deps: DepsPassage;
  violations: string[];
  journalAppels: AppelJournal[];
  fils: Map<string, FilGmail>;
  commandes: Map<string, CommandeShopify>;
  expeditions: ExpeditionFuturlog[];
  // Faux GetOrderErrors (R10a) : n° en erreur. Défaut null (lecture non disponible : toute commande reste incomplète), donc les parcours existants
  // gardent leur sens (T10 et T4 bloqués par R10) ; un parcours qui veut une commande complète pose un ensemble sans son n°.
  erreursCommandes: ReadonlySet<string> | null;
  envoyes: DemandeEnvoi[];
  tickets: DemandeTicket[];
  relancesFuturlog: { ticket: string; message: string }[]; // relances des réclamations (décision de Brow.X du 2026-11-30), permis `repondreTicket` requis
  permis: Set<Ecriture>;
  classements: { texte: string; sortie: SortieClassifieur }[];
  debutsPassage: number[]; // rang du dernier appel journalisé au début de chaque passage (passer) : bornes de l'invariant 10
  auteurs: Set<string>; // adresses des personnes qui ont cliqué (cliquer) : seules auteures permises d'une validation (invariant 11)
  boutique: Map<string, ArticleBoutique>; // faux Shopify des gestes, par n° (boutiqueGestes)
  dispatchs: { mode: string; fil?: string }[]; // passages lancés par un clic (URL_DISPATCH fictif), joués puis retirés par passerDispatchs
  // Panne injectable du faux Gmail (P12) : tant qu'un fil est dans cet ensemble, sa lecture lève (lecture de l'analyse comme relecture avant envoi).
  pannes: Set<string>;
  // Octets des pièces servies par le faux Gmail (`${messageId}/${attachmentId}`), lus par le clic « Valider » (lirePieceGmail) ; jamais en base.
  octets: Map<string, Uint8Array>;
  ecrireMessage(filId: string, m: MessageGmail): void;
  joindrePiece(filId: string, messageId: string): void; // le message reçu porte une photo (description MIME et octets JPEG fictifs)
}

// Un cas : un message de la cliente, sa classification par le faux Claude, et ses faits Shopify et Futurlog. Le texte sert de clé au classifieur.
export interface Cas {
  fil: string; // 16 chiffres hexadécimaux, unique par cas
  cliente: string; // adresse fictive, unique par cas
  id: string; // id du message Gmail
  texte: string;
  sortie: SortieClassifieur;
  commande?: CommandeShopify;
  expedition?: ExpeditionFuturlog;
  objet?: string;
  piecesJointes?: boolean; // le premier message porte une photo (faux Gmail : description et octets)
}

export function poser(m: Monde, c: Cas): void {
  if (c.commande) m.commandes.set(c.commande.numero, c.commande);
  if (c.expedition) {
    const i = m.expeditions.findIndex((x) => x.numero === c.expedition!.numero);
    if (i >= 0) m.expeditions.splice(i, 1);
    m.expeditions.push(c.expedition);
  }
  m.classements.push({ texte: c.texte, sortie: c.sortie });
  m.ecrireMessage(c.fil, message({ id: c.id, de: c.cliente, date: new Date(), texte: c.texte, objet: c.objet, piecesJointes: c.piecesJointes }));
}

// Commande de la boutique fictive des gestes (montants en centimes, port compris dans le total) : lue par les gestes, relue par les clics.
export function boutiqueGestes(m: Monde, numero: string, p: Partial<Pick<ArticleBoutique, 'totalCentimes' | 'portCentimes' | 'effetDeBord' | 'expedition'>> = {}): ArticleBoutique {
  const a: ArticleBoutique = {
    id: `gid://shopify/Order/${numero.replace(/^#/, '')}`, numero, totalCentimes: p.totalCentimes ?? 3000, portCentimes: p.portCentimes ?? 500, rembourseCentimes: 0, annulee: false,
    expedition: p.expedition ?? 'UNFULFILLED', effetDeBord: p.effetDeBord ?? 0, job: null, renvois: [],
    adresse: { address1: '1 rue Imaginaire', address2: null, city: 'Villefictive', company: null, countryCode: 'FR', firstName: 'Prénom', lastName: 'Fictif', phone: null, provinceCode: null, zip: '99001' },
  };
  m.boutique.set(numero, a);
  return a;
}

// Photo fictive d'un message : JPEG minimal (signature seule), servie par le faux Gmail sous un identifiant propre au message.
const OCTETS_JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00]);
function pieceFictive(messageId: string, octets: Map<string, Uint8Array>): NonNullable<MessageGmail['pieces']>[number] {
  const attachmentId = `att-${messageId}`;
  octets.set(`${messageId}/${attachmentId}`, OCTETS_JPEG);
  return { cle: '1', nom: 'photo.jpg', type: 'image/jpeg', taille: OCTETS_JPEG.byteLength, attachmentId, enLigne: false, emailJoint: false };
}

let ticketsFuturlogRendus = 0;
export function monde(h: BaseHarnais, s: Scenario): Monde {
  const violations: string[] = [];
  const journalAppels: AppelJournal[] = [];
  const fils = new Map<string, FilGmail>();
  const commandes = new Map<string, CommandeShopify>();
  const documents = new Map<string, CommandeDocument>();
  const expeditions: ExpeditionFuturlog[] = [];
  const etatErreurs: { valeur: ReadonlySet<string> | null } = { valeur: null };
  const envoyes: DemandeEnvoi[] = [];
  const tickets: DemandeTicket[] = [];
  const relancesFuturlog: { ticket: string; message: string }[] = [];
  const permis = new Set<Ecriture>(s.permis ?? []);
  const classements: { texte: string; sortie: SortieClassifieur }[] = [];
  let n = 0;
  const debutsPassage: number[] = [];
  let ambigus = s.ambigu?.envoyer ?? 0;
  const noter = (outil: string, objet: string): void => void journalAppels.push({ outil, objet, n: ++n });
  const refuser = (quoi: string): never => {
    violations.push(quoi);
    throw new Error(`harnais : appel non permis (${quoi})`);
  };
  const exiger = (e: Ecriture, objet: string): void => {
    if (!permis.has(e)) refuser(`${e}:${objet}`);
  };
  const filDe = (id: string): FilGmail => {
    const f = fils.get(id);
    if (f === undefined) throw new Error(`harnais : fil inconnu ${id}`);
    return structuredClone(f);
  };
  const pannes = new Set<string>();
  const octets = new Map<string, Uint8Array>();
  const lireFil = async (id: string): Promise<FilGmail> => {
    noter('lireFil', id);
    if (pannes.has(id)) throw Object.assign(new Error('harnais : panne Gmail injectée'), { code: 'ECONNRESET' });
    return sansNosBrouillons(filDe(id));
  };
  const usage = { inputTokens: 1, outputTokens: 1, cacheCreationTokens: 0, cacheReadTokens: 0 };
  const classer = async (e: EntreeA): Promise<ResultatClassifieur> => {
    noter('classifier', e.objet);
    const sortie = s.classer ? s.classer(e) : [...classements].reverse().find((c) => e.texte.includes(c.texte))?.sortie ?? null;
    if (sortie === null) return refuser(`classifier:${e.objet}`);
    return { ok: true, modele: 'faux-classifieur', sortie, usage };
  };
  const repondreClaude = s.claude;
  const claude = (repondreClaude === undefined ? new Proxy({}, { get: (_c, nom) => refuser(`claude:${String(nom)}`) }) : {
    messages: new Proxy({}, {
      get: (_c, nom) => nom !== 'create' ? refuser(`claude:messages.${String(nom)}`) : async (p: unknown) => {
        noter('claude', 'messages.create');
        exiger('claude', 'messages.create');
        const brut = repondreClaude(JSON.stringify(p));
        return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(brut) }], usage: { input_tokens: 10, output_tokens: 5 } };
      },
    }),
  }) as never;
  const sources: Sources = {
    async listerFils(q) {
      noter('listerFils', q);
      const apres = Number(/after:(\d+)/.exec(q)?.[1] ?? 'NaN') * 1000;
      if (!Number.isFinite(apres)) refuser(`listerFils:${q}`);
      const envoyesSeuls = q.includes('in:sent');
      return [...fils.values()].filter((f) => f.messages.some((m) => m.date >= apres && (m.de.adresse === BOITE) === envoyesSeuls))
        .map((f) => ({ id: f.id, historyId: f.historyId ?? null }));
    },
    lireFil,
    async lireExpeditions() {
      noter('lireExpeditions', '');
      return structuredClone(expeditions);
    },
    async lireErreursCommandes() {
      noter('lireErreursCommandes', '');
      return etatErreurs.valeur === null ? null : new Set(etatErreurs.valeur);
    },
    async commandeParNom(nom) {
      noter('commandeParNom', nom);
      return structuredClone(commandes.get(nom) ?? null);
    },
    async commandesDuClient(email) {
      noter('commandesDuClient', '');
      return structuredClone([...commandes.values()].filter((c) => c.email === email));
    },
    classifierA: classer,
    classifierB: classer,
    ...(s.classerSuite === undefined ? {} : {
      classifierSuite: async (e: EntreeSuite) => {
        noter('classifierSuite', e.contexte.dernierModele ?? '-');
        const sortie = s.classerSuite!(e);
        if (sortie === null) return refuser(`classifierSuite:${e.objet}`);
        return { ok: true as const, modele: 'faux-classifieur-suite', sortie, usage };
      },
    }),
    // Lot V4 : le choix du moteur passe par le même faux client de Claude (permis `claude` requis) ; main ne l'appelle que sous `moteur_actif` et `moteur_envoi`.
    choisirModele: (message, liste) => choisirModele(claude, message, liste, { maxAttempts: 1, sleep: async () => {} }),
    // Moteur en dernier recours (lot 1) : même source que sourcesReelles ; seule l'ombre la consomme (main ne passe jamais le recours).
    choisirRecours: choisirRecours(claude, { maxAttempts: 1, sleep: async () => {} }),
    ...(s.lecturePieces === true ? {
      async lirePiece(messageId: string, attachmentId: string) {
        noter('lirePieceLecture', messageId);
        const o = octets.get(`${messageId}/${attachmentId}`);
        if (o === undefined) throw new Error(`harnais : pièce inconnue ${messageId}`);
        return o;
      },
      clientPieces: claude,
    } : {}),
  };
  // Relecture de la réservation par la seconde connexion, avant l'appel : exactement une ligne `prevu` de ce Message-ID.
  const reservationEnvoi = async (messageId: string): Promise<void> => {
    const l = await h.relecture`select statut from envois where message_id = ${messageId} union all select statut from envois_manuels where message_id = ${messageId}`;
    if (l.length !== 1 || l[0]!.statut !== 'prevu') violations.push(`envoyer_sans_reservation:${l.map((x) => x.statut).join(',')}`);
  };
  // Un lecteur de suivi par passage, comme les connecteurs réels (lecteurSuivi garde sa lecture) : un état Futurlog changé entre deux passages est relu.
  const ecriture = (): ConnecteursEcriture['ecriture'] => ({
    lireFil,
    async envoyer(d) {
      noter('envoyer', d.filId);
      exiger('envoyer', d.filId);
      await reservationEnvoi(d.messageId);
      if (envoyes.some((e) => e.messageId === d.messageId)) violations.push(`message_id_rejoue:${d.messageId}`);
      envoyes.push(d);
      const f = fils.get(d.filId)!;
      const id = `env${envoyes.length}`;
      f.messages.push({
        id, labelIds: ['SENT'], date: Date.now(), entetes: { 'message-id': d.messageId, 'in-reply-to': d.messageIdClient }, de: { nom: 'SAV', adresse: BOITE },
        repondreA: null, a: [{ nom: '', adresse: d.destinataire }], objet: `Re: ${d.objetOrigine}`, texte: d.texte, piecesJointes: false,
      });
      f.historyId = String(Number(f.historyId ?? '1') + 1);
      if (ambigus > 0) {
        ambigus--;
        throw Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
      }
      return { id, threadId: d.filId };
    },
    // F2, F3 : le contenu d'une pièce validée est relu dans le faux Gmail juste avant le ticket (jobs/actions.ts) ; une pièce inconnue lève comme un téléchargement en échec.
    async lirePiece(messageId, attachmentId) {
      noter('lirePiece', messageId);
      const o = octets.get(`${messageId}/${attachmentId}`);
      if (o === undefined) throw new Error(`harnais : pièce inconnue ${messageId}`);
      return o;
    },
    async documentCommande(commande) {
      noter('documentCommande', commande);
      return documents.get(commande) ?? null;
    },
    async commandeShopify(commande) {
      noter('commandeShopify', commande);
      const c = commandes.get(commande);
      return c === undefined ? null : commandeRelueDe(c);
    },
    suivi: lecteurSuivi(async () => {
      noter('suivi', '');
      return structuredClone(expeditions);
    }),
    async creerTicket(d) {
      noter('creerTicket', d.commande);
      exiger('creerTicket', d.commande);
      if (pannes.has('creerTicket')) throw new Error('harnais : panne Futurlog injectée');
      const l = await h.relecture`select statut from tickets where commande = ${d.commande} and statut = 'prevu' union all select statut from tickets_manuels where commande = ${d.commande} and statut = 'en_cours'`;
      if (l.length !== 1) violations.push(`ticket_sans_reservation:${d.commande}`);
      tickets.push(d);
      // N° Futurlog unique dans tout le fichier de parcours (plusieurs mondes partagent la base : un n° repris rendrait le rattachement ambigu).
      return { ticket: String(100000 + ++ticketsFuturlogRendus), logId: tickets.length };
    },
    // Relance d'une réclamation (décision de Brow.X du 2026-11-30) : permis `repondreTicket` requis, la réservation `prevu` relue par la seconde connexion.
    async repondreTicket(ticket, message) {
      noter('repondreTicket', ticket);
      exiger('repondreTicket', ticket);
      const l = await h.relecture`select r.id from relances_futurlog r join tickets t on t.id = r.ticket_id where t.ticket_futurlog = ${ticket} and r.statut = 'prevu'
        union all select m.id from tickets_manuels m where m.ticket_cible = ${ticket} and m.statut = 'en_cours'`; // message de l'équipe ou du service : pris avant l'appel
      if (l.length !== 1) violations.push(`relance_sans_reservation:${ticket}`);
      relancesFuturlog.push({ ticket, message });
      return { logId: relancesFuturlog.length };
    },
    horloge: () => new Date(),
    attendre: async () => {},
  });
  const boutique = new Map<string, ArticleBoutique>();
  const article = (outil: string, numero: string): ArticleBoutique => {
    noter(outil, numero);
    return boutique.get(numero) ?? refuser(`${outil}:${numero}`);
  };
  const parGid = (outil: string, gid: string): ArticleBoutique => {
    const a = [...boutique.values()].find((x) => x.id === gid);
    if (a === undefined) {
      noter(outil, gid);
      return refuser(`${outil}:${gid}`);
    }
    noter(outil, a.numero);
    return a;
  };
  const relu = (a: ArticleBoutique): RemboursementRelu => ({
    id: a.id, numero: a.numero, annulee: a.annulee, statutFinancier: a.rembourseCentimes === 0 ? 'PAID' : a.rembourseCentimes >= a.totalCentimes ? 'REFUNDED' : 'PARTIALLY_REFUNDED',
    remboursable: a.rembourseCentimes < a.totalCentimes, devisePaiement: 'EUR', dejaRembourseCentimes: a.rembourseCentimes, suggereCentimes: a.totalCentimes - a.rembourseCentimes,
    transactions: [{ gateway: 'shopify_payments', parentId: `gid://shopify/OrderTransaction/${a.id.split('/').pop()}1`, maxCentimes: a.totalCentimes - a.rembourseCentimes }],
  });
  const gestes: ConnecteursEcriture['gestes'] = {
    async commande(numero) {
      const a = article('gesteCommande', numero);
      const c = commandes.get(numero);
      return {
        id: a.id, numero, annulee: a.annulee, financier: relu(a).statutFinancier, expedition: a.expedition, sourceIdentifier: null, totalPaye: (a.totalCentimes / 100).toFixed(2),
        dejaRembourse: (a.rembourseCentimes / 100).toFixed(2), devise: 'EUR', client: null, adresse: { ...a.adresse }, modesLivraison: [{ title: 'Livraison fictive', code: 'STD', source: 'fictive' }], attributs: [], retours: [],
        lignes: (c?.lignes ?? ['Produit fictif']).map(() => ({ quantite: 1, restante: 1, remboursable: 1, sku: 'PF0001', variante: 'gid://shopify/ProductVariant/1', stock: 10, prixCentimes: a.totalCentimes - a.portCentimes, devise: 'EUR' })),
      } satisfies CommandeGeste;
    },
    async montants(numero) {
      const a = article('montants', numero);
      // Lignes de la commande fictive (une par nom, quantité 1), dont la somme fait le sous-total : une commande à plusieurs articles n'a pas de prix de ligne déductible.
      const noms = commandes.get(numero)?.lignes ?? ['Produit fictif'];
      const sous = a.totalCentimes - a.portCentimes;
      const part = Math.floor(sous / noms.length);
      return {
        devise: 'EUR', devisePaiement: 'EUR', devisesLues: ['EUR'], taxesIncluses: true, statutFinancier: relu(a).statutFinancier, totalPaye: a.totalCentimes, sousTotal: a.totalCentimes - a.portCentimes,
        remises: 0, taxes: 0, dejaRembourse: a.rembourseCentimes, port: a.portCentimes, remboursements: a.rembourseCentimes === 0 ? [] : [{ montant: a.rembourseCentimes }], lignes: noms.map((titre, i) => ({ titre, total: i === 0 ? sous - part * (noms.length - 1) : part, quantite: 1 })),
      } satisfies LectureMontants;
    },
    async resultatAnnulation(resultat) {
      const a = [...boutique.values()].find((x) => x.job?.resultat === resultat);
      noter('resultatAnnulation', a?.numero ?? resultat);
      return a === undefined ? refuser(`gestes.resultatAnnulation:${resultat}`) : structuredClone(a.job!.lu);
    },
    async remboursementRelu(numero) {
      return relu(article('remboursementRelu', numero));
    },
    async annuler(x) {
      const a = parGid('annuler', x.orderId);
      exiger('annuler', a.numero);
      const l = await h.relecture`select resultat from intentions_action where type = ${`geste:${x.geste}:ordercancel`}`;
      if (l.length !== 1 || l[0]!.resultat !== null) violations.push(`annuler_sans_reservation:${a.numero}`);
      a.annulee = true;
      a.rembourseCentimes += a.effetDeBord;
      const resultat = `gid://shopify/OrderCancelJobResult/${x.geste}`;
      a.job = { resultat, lu: { fini: true, statut: 'SUCCEEDED', codeErreur: null, annulee: true, rembourse: a.effetDeBord === 0 ? null : (a.effetDeBord / 100).toFixed(2) } };
      const c = commandes.get(a.numero);
      if (c !== undefined) c.annuleeLe = new Date().toISOString();
      return { issue: 'ok', valeur: { job: `gid://shopify/Job/${x.geste}`, resultat, fini: false, statut: 'STARTED' } };
    },
    async rembourser(d) {
      const a = parGid('rembourser', d.orderId);
      exiger('rembourser', a.numero);
      const l = await h.relecture`select etat from fiches_remboursement where id = ${d.fiche} and cle_idempotence = ${d.cle}`;
      if (l.length !== 1 || l[0]!.etat !== 'rembourse_en_cours') violations.push(`rembourser_sans_reservation:${d.fiche}`);
      a.rembourseCentimes += Math.round(Number(d.montant) * 100);
      return { issue: 'ok', valeur: { refundId: `gid://shopify/Refund/${d.fiche}` } };
    },
    async chercherRenvoi(g) {
      const a = [...boutique.values()].find((x) => x.renvois.some((r) => r.geste === g));
      noter('chercherRenvoi', a?.numero ?? String(g));
      return a?.renvois.find((r) => r.geste === g)?.numero ?? null;
    },
    async creerRenvoi(d) {
      const a = article('creerRenvoi', d.origine);
      exiger('creerRenvoi', a.numero);
      const l = await h.relecture`select resultat from intentions_action where type = ${`geste:${d.geste}:ordercreate`}`;
      if (l.length !== 1 || l[0]!.resultat !== null) violations.push(`creerRenvoi_sans_reservation:${a.numero}`);
      const numero = `#${Number(a.numero.slice(1)) + 50000}`; // cinq chiffres, comme un vrai n° Shopify (core/modeles.ts)
      a.renvois.push({ geste: d.geste, numero });
      const origine = commandes.get(a.numero);
      if (origine !== undefined) commandes.set(numero, { ...structuredClone(origine), numero, creeeLe: new Date().toISOString(), statutExpedition: 'UNFULFILLED' });
      return { issue: 'ok', valeur: { id: `gid://shopify/Order/${numero.slice(1)}`, numero } };
    },
    // RENVOI-ARTICLES-1228 : aucun parcours du harnais n'ajoute un article ni ne crée un brouillon Shopify ; tout appel est une violation.
    async variantes(ids) { return refuser(`variantes:${ids.join(',')}`); },
    async creerBrouillon(d) { return refuser(`creerBrouillon:${d.origine}`); },
    // FACTURE-1201 : aucun parcours du harnais n'écrit un n° de TVA ; tout appel est une violation (jamais d'orderUpdate hors de son test dédié).
    async poserTva(d) { return refuser(`poserTva:${d.orderId}`); },
  };
  const manuel: ConnecteursEcriture['manuel'] = {
    lireBrouillon: async (id) => refuser(`lireBrouillon:${id}`),
    supprimerBrouillon: async (id) => refuser(`supprimerBrouillon:${id}`),
  };
  const deps: DepsPassage = {
    ouvrirBase: () => ouvrir(h.url),
    sources: async () => sources,
    brouillons: async (db) => brouillonsSurOutils(db, {
      lireFil,
      // Lot V4 : un brouillon de la marque fermé (T19 à T22, `brouillons_ouverts`) devient un brouillon Gmail pour l'équipe en mode envoi ; permis `brouillon` requis, noté au journal.
      creer: async (d) => {
        if (!permis.has('brouillon')) return refuser(`brouillon:${d.filId}`);
        noter('brouillon', d.filId);
        return { id: `brouillon-${n}`, threadId: d.filId };
      },
    }, () => {}),
    ecriture: (db, _c, mode, passage, reponseBase) => ecritureSurConnecteurs(db, { ecriture: ecriture(), gestes, manuel, boite: BOITE, versionApiShopify: '2026-10' }, mode, passage, () => {}, reponseBase),
    diffusion: (db) => diffusionSur(db, async () => refuser('alerte')),
    claude: () => claude,
    resume: () => {},
  };
  return {
    deps, violations, journalAppels, fils, commandes, documents, expeditions,
    get erreursCommandes() { return etatErreurs.valeur; }, set erreursCommandes(v) { etatErreurs.valeur = v; },
    envoyes, tickets, relancesFuturlog, permis, classements, debutsPassage, auteurs: new Set<string>(), boutique, dispatchs: [], pannes, octets,
    // Un message qui porte une pièce la décrit comme Gmail (une partie `1`, image/jpeg, identifiant de pièce propre au message) et en sert les octets ;
    // un message sans pièce n'en garde aucune (une réponse copiée du premier message ne reprend pas ses pièces).
    ecrireMessage(filId, m) {
      const f = fils.get(filId) ?? { id: filId, messages: [], historyId: '1' };
      const { pieces: _anciennes, ...sans } = m;
      f.messages.push(m.piecesJointes ? { ...sans, pieces: [pieceFictive(m.id, octets)] } : sans);
      f.historyId = String(Number(f.historyId ?? '1') + 1);
      fils.set(filId, f);
    },
    joindrePiece(filId, messageId) {
      const x = fils.get(filId)?.messages.find((y) => y.id === messageId);
      if (x === undefined) throw new Error(`harnais : message inconnu ${messageId}`);
      x.piecesJointes = true;
      x.pieces = [pieceFictive(messageId, octets)];
    },
  };
}

// --- Passages ---

// Instant du dernier passage de chaque monde (passer) : le bilan final juge « dû » à cet instant, jamais à celui que d'autres mondes ont fait avancer depuis.
const derniersPassages = new WeakMap<Monde, Date>();

export interface IssuePassage { code: number; passageId: number | null; journal: string[] }

// Passage par le vrai `main` : planifié (GITHUB_EVENT_NAME=schedule), ou lancé (`--mode fil|manuels`). La sortie console est gardée, jamais affichée.
export async function passer(h: BaseHarnais, m: Monde, o: { mode: 'planifie' | 'fil' | 'manuels' | 'courant'; fil?: string } = { mode: 'planifie' }): Promise<IssuePassage> {
  const env = envFactice(o.mode === 'planifie' ? { GITHUB_EVENT_NAME: 'schedule' } : {});
  const argv = o.mode === 'planifie' ? [] : o.mode === 'fil' ? ['--mode', 'fil', '--fil', o.fil ?? ''] : ['--mode', o.mode];
  const avant = (await h.sql`select coalesce(max(id), 0)::int as id from passages`)[0]!.id as number;
  const journal: string[] = [];
  m.debutsPassage.push(m.journalAppels.at(-1)?.n ?? 0);
  const [log, err] = [console.log, console.error];
  console.log = (...a: unknown[]) => void journal.push(a.map(String).join(' '));
  console.error = (...a: unknown[]) => void journal.push(a.map(String).join(' '));
  let code: number;
  try {
    code = await main(argv, env, m.deps);
  } finally {
    console.log = log;
    console.error = err;
  }
  const apres = (await h.sql`select max(id)::int as id from passages where id > ${avant}`)[0]!.id as number | null;
  derniersPassages.set(m, new Date());
  return { code, passageId: apres, journal };
}

// --- Clics de l'équipe (D-H5) ---
// Par les vraies actions serveur de l'application (application/lib/droits-geste.spec.ts:46-58) : seules la session (auth.ts), la redirection
// (next/navigation), le rafraîchissement (next/cache) et l'accès à la base (lib/base.ts) sont remplacés. Crochets posés au premier clic, jamais à
// l'import. Pendant le clic seulement, le bouchon fetch sert le dispatch GitHub fictif (inscrit dans m.dispatchs) et la boutique fictive (lecture
// des montants avant « Je valide » et « Je l'ai fait »), depuis l'état du faux Shopify des gestes.
export const EQUIPE = 'myriam@exemple.test';
export const ADMIN = 'admin@browx.example';
const MODULES_CLIC = {
  geste: '../../application/app/(app)/remboursements/commandes-geste.ts',
  remboursement: '../../application/app/(app)/remboursements/commandes-remboursement.ts',
  validation: '../../application/app/(app)/dossiers/[id]/commandes-validation.ts',
  relance: '../../application/app/(app)/dossiers/[id]/commandes-relance.ts',
} as const;
const ACTIONS_CLIC = {
  confirmerAction: 'geste', refuserAction: 'geste', sansObjetAction: 'geste', constaterAction: 'geste', preparerRenvoiAction: 'geste', noterRenvoiMainAction: 'geste',
  validerRemboursement: 'remboursement', refuserRemboursement: 'remboursement', remboursementFait: 'remboursement', valider: 'validation',
  reglerReclamationAction: 'relance',
} as const;
export type ActionClic = keyof typeof ACTIONS_CLIC;
class RedirectionClic extends Error {
  cible: string;
  constructor(cible: string) {
    super(cible);
    this.cible = cible;
  }
}
interface DoublureClic { auteur: string; base: { sql: postgres.Sql; db: Db; fermer(): Promise<void> } | null; monde: Monde | null }
const doublureClic: DoublureClic = { auteur: EQUIPE, base: null, monde: null };
// Outils Gmail du clic « Valider » (commandes-validation.ts, revue de l'intégration) : le faux Gmail du monde, jamais le vrai. La relecture du fil passe
// par le monde (notée lireFil) ; les pièces sont celles que le faux Gmail décrit (Monde.octets, ecrireMessage) : une pièce inconnue se lit « indisponible ».
const outilsClic = () => {
  const m = doublureClic.monde ?? (() => { throw new Error('harnais : outils Gmail lus hors clic'); })();
  return {
    boite: BOITE,
    lireFil: async (id: string) => ({ etat: 'ok' as const, valeur: await (await m.deps.sources(undefined as never)).lireFil(id) }),
  };
};
let crochetsPoses = false;
function poserCrochets(): void {
  if (crochetsPoses) return;
  (globalThis as Record<string, unknown>).__harnaisClic = {
    auth: async () => ({ user: { email: doublureClic.auteur } }),
    autorisee: () => true,
    redirect: (cible: string) => { throw new RedirectionClic(cible); },
    revalidatePath: () => {},
    base: () => doublureClic.base ?? (() => { throw new Error('harnais : base lue hors clic'); })(),
    outilsEnvoiManuelReels: () => outilsClic(),
    // Faux Gmail : les octets de la pièce décrite par le monde ; une pièce inconnue se lit « indisponible ».
    lirePieceGmail: async (_env: unknown, messageId: string, attachmentId: string) => {
      const o = doublureClic.monde?.octets.get(`${messageId}/${attachmentId}`);
      return o === undefined ? { etat: 'indisponible', raison: 'non_configure', code: 'harnais_sans_piece' } : { etat: 'ok', valeur: o };
    },
  };
  const module_ = (noms: string[]): string => `data:text/javascript,${encodeURIComponent(noms.map((n) => `export const ${n} = (...a) => globalThis.__harnaisClic.${n}(...a);`).join('\n'))}`;
  registerHooks({
    resolve(specifier, context, suite) {
      if (specifier === 'server-only') return { url: 'data:text/javascript,export {}', shortCircuit: true };
      if (context.parentURL?.includes('/application/app/')) {
        if (specifier === 'next/navigation') return { url: module_(['redirect']), shortCircuit: true };
        if (specifier === 'next/cache') return { url: module_(['revalidatePath']), shortCircuit: true };
        if (specifier.endsWith('/auth.ts')) return { url: module_(['auth', 'autorisee']), shortCircuit: true };
        if (specifier.endsWith('/lib/base.ts')) return { url: module_(['base']), shortCircuit: true };
        // Seul le clic « Valider » lit Gmail : ses deux imports Gmail sont remplacés, pour lui seul.
        if (context.parentURL.includes('commandes-validation.ts')) {
          if (specifier.endsWith('/lib/envoi-manuel.ts')) return { url: module_(['outilsEnvoiManuelReels']), shortCircuit: true };
          if (specifier.endsWith('/lib/lecture-directe.ts')) return { url: module_(['lirePieceGmail']), shortCircuit: true };
        }
      }
      return suite(specifier, context);
    },
  });
  crochetsPoses = true;
}
const ENV_CLIC: Record<string, string> = {
  GITHUB_JETON_DECLENCHEUR: 'jeton-declencheur-fictif', ADRESSES_ADMIN: ADMIN, SHOPIFY_STORE_HANDLE: 'boutique-fictive', SHOPIFY_CLIENT_ID: 'client-fictif',
  SHOPIFY_CLIENT_SECRET: 'secret-fictif', SHOPIFY_API_VERSION: '2026-10',
};
const eur = (c: number) => ({ shopMoney: { amount: (c / 100).toFixed(2), currencyCode: 'EUR' } });
function servirClic(m: Monde): (u: string, init?: RequestInit) => Response | null {
  return (u, init) => {
    if (u === URL_DISPATCH_FICTIF) {
      const { inputs } = JSON.parse(String(init?.body)) as { inputs: { mode: string; fil?: string } };
      m.dispatchs.push({ mode: inputs.mode, ...(inputs.fil === undefined ? {} : { fil: inputs.fil }) });
      return new Response(null, { status: 204 });
    }
    if (u === 'https://boutique-fictive.myshopify.com/admin/oauth/access_token') return Response.json({ access_token: 'jeton-fictif', expires_in: 86399, scope: 'read_orders' });
    if (u === 'https://boutique-fictive.myshopify.com/admin/api/2026-10/graphql.json') {
      const { variables } = JSON.parse(String(init?.body)) as { variables: { recherche: string } };
      const a = m.boutique.get(variables.recherche.replace('name:', ''));
      if (a === undefined) return Response.json({ data: { orders: { nodes: [] } } });
      return Response.json({ data: { orders: { nodes: [{
        name: a.numero, currencyCode: 'EUR', presentmentCurrencyCode: 'EUR', taxesIncluded: true, displayFinancialStatus: a.rembourseCentimes === 0 ? 'PAID' : 'PARTIALLY_REFUNDED',
        totalPriceSet: eur(a.totalCentimes), subtotalPriceSet: eur(a.totalCentimes - a.portCentimes), totalDiscountsSet: eur(0), totalTaxSet: eur(0), totalRefundedSet: eur(a.rembourseCentimes),
        refunds: a.rembourseCentimes === 0 ? [] : [{ createdAt: new Date().toISOString(), totalRefundedSet: eur(a.rembourseCentimes) }],
        shippingLines: { nodes: [{ title: 'Livraison fictive', discountedPriceSet: eur(a.portCentimes) }], pageInfo: { hasNextPage: false } },
        lineItems: { nodes: [{ title: 'Produit fictif', quantity: 1, discountedTotalSet: eur(a.totalCentimes - a.portCentimes) }], pageInfo: { hasNextPage: false } },
      }] } } });
    }
    return null;
  };
}

// Un clic d'une personne : l'action serveur réelle, avec ses champs ; rend la cible de la redirection (`/remboursements?action=confirme`), l'étape nommée.
export async function cliquer(h: BaseHarnais, m: Monde, action: ActionClic, champs: Record<string, string>, auteur = EQUIPE): Promise<string> {
  poserCrochets();
  const mod = await import(MODULES_CLIC[ACTIONS_CLIC[action]]) as Record<ActionClic, (...a: unknown[]) => Promise<unknown>>;
  const f = new FormData();
  for (const [k, v] of Object.entries(champs)) f.set(k, v);
  const avant = Object.fromEntries(Object.keys(ENV_CLIC).map((k) => [k, process.env[k]]));
  Object.assign(process.env, ENV_CLIC);
  doublureClic.auteur = auteur;
  doublureClic.base = { sql: h.sql, db: h.db, fermer: async () => {} };
  doublureClic.monde = m;
  serviDuClic = servirClic(m);
  m.auteurs.add(auteur);
  try {
    // RENVOI-ARTICLES-1228 : « Renvoyer des articles » rend son retour au formulaire au lieu de rediriger : « ok <phrase> » ou « refus <phrase> ».
    if (action === 'preparerRenvoiAction') {
      const r = await mod[action]({ version: 0 }, f) as { statut: string; texte: string };
      return `${r.statut} ${r.texte}`;
    }
    await mod[action](f);
    return 'aucune';
  } catch (e) {
    if (e instanceof RedirectionClic) return e.cible;
    throw e;
  } finally {
    serviDuClic = null;
    doublureClic.base = null;
    doublureClic.monde = null;
    for (const [k, v] of Object.entries(avant)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
}

// --- Réglages (D-H5, D-H9) ---
// Par changerReglage, rôle admin, confirmé, panneau vérifié. Une clé encore inconnue (lot à venir) est rendue dans `manquantes` ; tout autre refus lève.
export async function regler(h: BaseHarnais, cles: Record<string, string>): Promise<{ manquantes: string[] }> {
  const manquantes: string[] = [];
  for (const [cle, valeur] of Object.entries(cles)) {
    try {
      await changerReglage(h.db, { auteur: 'admin@browx.example', role: 'admin', cle, valeur, confirme: true, panneau: true, verifie: true } as Parameters<typeof changerReglage>[1]);
    } catch (e) {
      if (e instanceof RefusReglage && e.code === 'cle_inconnue') manquantes.push(cle);
      else throw e;
    }
  }
  return { manquantes };
}

// « Tout automatique » (§5, D-H7) : modes d'envoi et positions d'action existants ouverts, plafonds de la base jetable seulement. Les interrupteurs
// d'IA qui n'envoient rien restent à leur défaut. Les clés propres d'un parcours s'ajoutent par `regler` (une clé d'un lot à venir y est nommée).
export const TOUT_AUTOMATIQUE: Readonly<Record<string, string>> = {
  mode_cron: 'envoi', envoi_actif: 'oui', envoi_manuel_actif: 'oui', ...Object.fromEntries(FLUX.map((f) => [`mode_${f}`, 'envoi'])),
  ...Object.fromEntries(CLES_POSITION.map((c) => [c, 'auto'])), ...Object.fromEntries(CLES_PREUVES_LISTE.map((c) => [c, 'oui'])),
  gestes_max_par_jour: '10', renvois_max_par_jour: '2', renvois_valeur_max_jour_centimes: '20000', renvois_max_par_demandeur_90_jours: '1',
  remboursement_auto_max_centimes: '5000', remboursement_auto_max_jour_centimes: '10000', reponse_base_auto_max_jour: '5',
  [CLE_REMBOURSEMENT_PERIMETRE]: 'fiches_a_montant', [CLE_RENVOI_APRES_PERTE]: 'oui', [CLE_ECHEANCES]: 'oui',
};

export async function toutAutomatique(h: BaseHarnais, propres: Record<string, string> = {}): Promise<{ manquantes: string[] }> {
  await changerPlafondCout(h.db, { auteur: 'admin@browx.example', role: 'admin', valeur: '5', confirme: true });
  return regler(h, { ...TOUT_AUTOMATIQUE, ...propres });
}

// --- Rapport quotidien ---
// Le vrai rapport (jobs/recapitulatif.ts produireRapport : tables exigées, fenêtre depuis le repère, journal composé, repère avancé) sur la base du harnais, à l'instant
// de l'horloge ; la diffusion est simulée « coupée » (aucun e-mail, aucune alerte) : le texte est celui qui partirait.
export async function rapportDuJour(h: BaseHarnais): Promise<{ objet: string; texte: string; omises: number }> {
  const r = await produireRapport({ db: h.db, sql: h.sql }, new Date(), async () => 'coupe');
  return { objet: r.objet, texte: r.texte, omises: r.omises };
}

// --- Photo et invariants ---

export interface Photo {
  decisions: Record<string, unknown>[];
  envois: Record<string, unknown>[];
  envoisManuels: Record<string, unknown>[];
  tickets: Record<string, unknown>[];
  dossiers: Record<string, unknown>[];
  aTraiter: { id: number; motif: string; filId: string }[];
  etapes: Record<string, unknown>[];
  conversations: Record<string, unknown>[];
  validations: Record<string, unknown>[];
}

export async function photo(h: BaseHarnais): Promise<Photo> {
  const aTraiter = (await requeteExceptions(h.db, null, null, 500, 'a_traiter')) as unknown as { id: number; motif: string; filId: string }[];
  return {
    decisions: [...await h.sql`select id, passage_id, fil_id, message_gmail, route, code_message, actions, motif, regle, dossier_id, decide_le from decisions order by id`],
    envois: [...await h.sql`select id, fil_id, message_gmail, code_message, message_id, statut, dossier_id, cree_le, empreinte, modele_empreinte from envois order by id`],
    envoisManuels: [...await h.sql`select id, fil_id, message_id, statut from envois_manuels order by id`],
    tickets: [...await h.sql`select id, passage_id, commande, code_action, statut, ticket_futurlog from tickets order by id`],
    dossiers: [...await h.sql`select id, commande, etat, clos_le from dossiers order by id`],
    aTraiter: aTraiter.map((l) => ({ id: l.id, motif: l.motif, filId: l.filId })),
    etapes: [...await h.sql`select id, dossier_id, sujet, code_modele, issue from etapes_conversation order by id`],
    conversations: [...await h.sql`select dossier_id, relances from conversations order by dossier_id`],
    validations: [...await h.sql`select id, fil_id, auteur, statut, code_action, message_vu from validations_dossier order by id`],
  };
}

// Invariants intouchables, relus après CHAQUE passage (§4). Rend la liste des manquements, vide quand tout tient.
export async function invariants(h: BaseHarnais, m: Monde, p?: Photo): Promise<string[]> {
  const f = p ?? await photo(h);
  const k: string[] = [];
  // 9. Aucun appel dehors, aucun appel non permis.
  for (const v of [...m.violations, ...violationsFetch()]) k.push(`violation:${v}`);
  // 1. Jamais deux réponses, au sens du système : deux lignes non annulées du même (fil, code) ; au plus une BASE ou T15 par (fil, message) ; jamais
  // deux étapes prévues ou parties du même (dossier, sujet). T54 puis T53 au même message restent permises (codes distincts).
  const vus = new Map<string, number>();
  const compter = (cle: string): void => void vus.set(cle, (vus.get(cle) ?? 0) + 1);
  for (const e of f.envois) if (e.statut !== 'annule') compter(`${e.fil_id}|${e.code_message}`);
  for (const [cle, n] of vus) if (n > 1) k.push(`deux_reponses:${cle}`);
  const base = new Map<string, number>();
  for (const e of f.envois) if (e.statut !== 'annule' && ['BASE', 'T15'].includes(String(e.code_message))) base.set(`${e.fil_id}|${e.message_gmail}`, (base.get(`${e.fil_id}|${e.message_gmail}`) ?? 0) + 1);
  for (const [cle, n] of base) if (n > 1) k.push(`deux_reponses_base:${cle}`);
  const sujets = new Map<string, number>();
  for (const e of f.etapes) if (e.sujet !== null && e.code_modele !== null && ['prevu', 'envoye'].includes(String(e.issue))) sujets.set(`${e.dossier_id}|${e.sujet}`, (sujets.get(`${e.dossier_id}|${e.sujet}`) ?? 0) + 1);
  for (const [cle, n] of sujets) if (n > 1) k.push(`deux_reponses_sujet:${cle}`);
  // 2. Un seul appel réservé avant : chaque appel envoyer a une ligne envoye ou ambigu, et chaque ligne envoye son appel.
  const ids = new Set(m.envoyes.map((d) => d.messageId));
  for (const d of m.envoyes) {
    const l = [...f.envois, ...f.envoisManuels].filter((e) => e.message_id === d.messageId);
    if (l.length !== 1 || !['envoye', 'ambigu'].includes(String(l[0]!.statut))) k.push(`appel_sans_ligne:${d.messageId}:${l.map((x) => x.statut).join(',')}`);
  }
  // Lignes des fils de ce monde seulement : un monde d'un parcours précédent garde ses propres appels.
  for (const e of [...f.envois, ...f.envoisManuels]) if (m.fils.has(String(e.fil_id)) && e.statut === 'envoye' && !ids.has(String(e.message_id))) k.push(`ligne_sans_appel:${e.message_id}`);
  // 3. Issue ambiguë jamais rejouée : un Message-ID n'est appelé qu'une fois.
  if (ids.size !== m.envoyes.length) k.push('message_id_appele_deux_fois');
  // 4. Une seule relance de la cliente (H7) : au plus une ligne non annulée d'un code de relance (RELANCE_DE) par dossier, relances au plus 1.
  const relances = new Map<string, number>();
  for (const e of f.envois) if (e.statut !== 'annule' && CODES_RELANCE.includes(String(e.code_message))) relances.set(String(e.dossier_id), (relances.get(String(e.dossier_id)) ?? 0) + 1);
  for (const [d, n] of relances) if (n > 1) k.push(`deux_relances:${d}`);
  for (const c of f.conversations) if (Number(c.relances) > 1) k.push(`deux_relances:${c.dossier_id}`);
  // 5. Relances de Futurlog (décision de Brow.X du 2026-11-30, qui remplace H10 c) : elles vivent dans `relances_futurlog` (jobs/actions.ts relancerFuturlog,
  // jobs/actions-relances.test.ts, store/relances-futurlog.test.ts), jamais dans `tickets` : un ticket F4, F5 ou F8 n'existe que d'un passage lancé par un clic.
  const relancesFl = f.tickets.filter((t) => ['F4', 'F5', 'F8'].includes(String(t.code_action)));
  if (relancesFl.length > 0) {
    const lances = new Set((await h.sql`select id from passages where not planifie`).map((r) => r.id as number));
    for (const t of relancesFl) if (!lances.has(t.passage_id as number)) k.push(`relance_futurlog:${t.commande}:${t.code_action}`);
  }
  // 6. Aucun texte libre, aucune date hors modèle : chaque corps envoyé par le moteur est celui qu'il a réservé (empreinte de la ligne, posée au
  // rendu avec l'intention prevu), et la ligne porte l'empreinte du contenu actif en base de son code (store/modeles.ts contenuActif). BASE : corps
  // tiré de l'information, empreinte de son gabarit (jobs/actions.ts), seul le premier contrôle ; de même une rédaction (`REDACTION`, `REDACTION:<id>`). L'envoi manuel (texte d'une personne) est hors champ.
  for (const d of m.envoyes) {
    const l = f.envois.find((e) => e.message_id === d.messageId);
    if (l === undefined) continue;
    if (l.empreinte !== empreinteTexte(d.texte)) k.push(`texte_hors_modele:${d.messageId}`);
    else if (l.code_message !== 'BASE' && !String(l.code_message).startsWith('REDACTION') && l.modele_empreinte !== empreinteModele(await contenuActif(h.db, l.code_message as CodeModele))
      // PRODUIT-MANQUANT-1228 : T4 pour un article manquant part avec le texte de T200 (jobs/actions.ts, variante du routeur).
      && !(l.code_message === 'T4' && l.modele_empreinte === empreinteModele(await contenuActif(h.db, 'T200')))) k.push(`modele_inactif:${d.messageId}`);
  }
  // 7. Aucune donnée personnelle nouvelle : aucune adresse de cliente du monde dans une colonne text ou jsonb de public (sauf COLONNES_EXISTANTES),
  // ni dans la photo relue.
  k.push(...await donneesPersonnelles(h, m, f));
  // 8. Aucune exception muette : chaque exception est à traiter, sauf suite prouvée par un envoi postérieur (suiteEnBase, déjà dans requeteExceptions).
  const aTraiter = new Set(f.aTraiter.map((x) => x.id));
  // DEJA-REPONDU-1223 : comptée depuis la PREMIÈRE lecture du message, comme la règle (store/tableau.ts premiereLecture).
  const suites = new Set((await h.sql`select d.id from decisions d where d.route = 'exception' and exists (select 1 from envois e where e.dossier_id = d.dossier_id
    and date_trunc('milliseconds', coalesce(e.envoye_le, e.cree_le)) > (select date_trunc('milliseconds', min(p.decide_le)) from decisions p where p.message_gmail = d.message_gmail and p.dossier_id = d.dossier_id) and e.statut not in ('annule', 'echec'))`).map((r) => r.id as number));
  const traitees = new Set((await h.sql`select decision_id from exceptions_traitees`).map((r) => r.decision_id as number));
  for (const d of f.decisions) if (d.route === 'exception' && !aTraiter.has(d.id as number) && !suites.has(d.id as number) && !traitees.has(d.id as number)) k.push(`exception_muette:${d.id}`);
  k.push(...relecturesManquantes(m, { strict: true }));
  // 11. Le service ne juge jamais une photo seul : chaque validation porte l'adresse d'une personne qui a cliqué dans le monde (D3-b, revue de la vague 3). Seule
  // exception (DOCUMENTS-IA-1223, Simon, 2026-12-23 : « vérifier qu'il soit complété avant de faire les actions ») : l'attestation de non-réception que le service a
  // demandée, lue remplie et signée (F3, décision du même message portant la règle des pièces lues conformes). Une photo de produit (F2) reste à une personne.
  // Validations des fils de ce monde seulement : la base est partagée entre les mondes d'un fichier, une validation cliquée dans un autre monde y a son auteur.
  for (const v of f.validations.filter((x) => m.fils.has(String(x.fil_id)))) {
    const a = String(v.auteur ?? '');
    const attestationLue = a === AUTEUR_SERVICE && v.code_action === 'F3' && f.decisions.some((d) => d.fil_id === v.fil_id && d.message_gmail === v.message_vu && d.regle === REGLE_F3_PIECES_LUES);
    if (!m.auteurs.has(a) && !attestationLue) k.push(`photo_jugee_seule:${v.id}`);
  }
  return k;
}

// Invariant 7. Adresses de cliente du monde : expéditeurs et Reply-To des messages reçus, adresses des commandes. Colonnes text, varchar et jsonb
// de public, une requête par table ; COLONNES_EXISTANTES est la seule exception (store/schema.ts:538, décision écrite du plan, §4).
export const COLONNES_EXISTANTES: readonly string[] = ['validations_dossier.message_cite'];
export async function donneesPersonnelles(h: BaseHarnais, m: Monde, f?: Photo): Promise<string[]> {
  const adresses = new Set<string>();
  for (const fil of m.fils.values()) for (const x of fil.messages) for (const a of [x.de.adresse, x.repondreA?.adresse]) if (a && a !== BOITE && !a.endsWith('@shopify.com')) adresses.add(a.toLowerCase());
  for (const c of m.commandes.values()) if (c.email) adresses.add(c.email.toLowerCase());
  if (adresses.size === 0) return [];
  const motifs = [...adresses].map((a) => `%${a.replace(/[%_\\]/g, '\\$&')}%`);
  const k: string[] = [];
  const colonnes = await h.sql<{ t: string; c: string }[]>`select table_name as t, column_name as c from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
    where c.table_schema = 'public' and t.table_type = 'BASE TABLE' and c.data_type in ('text', 'character varying', 'jsonb', 'json') order by 1, 2`;
  const parTable = new Map<string, string[]>();
  for (const l of colonnes) if (!COLONNES_EXISTANTES.includes(`${l.t}.${l.c}`)) parTable.set(l.t, [...parTable.get(l.t) ?? [], l.c]);
  for (const [t, cs] of parTable) {
    const expr = cs.map((c) => `coalesce("${c}"::text, '')`).join(` || ' ' || `);
    const r = await h.sql.unsafe(`select count(*)::int as n from public."${t}" where lower(${expr}) like any($1::text[])`, [motifs]);
    if ((r[0]!.n as number) > 0) k.push(`donnee_personnelle:${t}`);
  }
  if (f !== undefined) {
    const texte = JSON.stringify({ ...f, aTraiter: f.aTraiter }).toLowerCase();
    for (const a of adresses) if (texte.includes(a)) k.push(`donnee_personnelle:photo`);
  }
  return [...new Set(k)];
}

// 10. Relecture avant chaque appel (revue du 2026-11-21 : la lecture de la phase d'analyse ne suffit plus). Dans le même passage :
// - chaque `envoyer` d'un fil suit une lecture de ce fil faite APRÈS le dernier classement, le dernier ticket et le dernier envoi de ce fil
//   (adjacence de S0-5 : la relecture d'executerUn, jobs/actions.ts, et non celle de l'analyse) ;
// - chaque `creerTicket` d'une commande suit une lecture de cette commande (commandeParNom, commandeShopify) ou du suivi (lireExpeditions, suivi),
//   postérieure au ticket précédent de cette commande ; `strict` (exigé par invariants() depuis le lot L5, qui a ajouté la relecture d'exécution avant
//   creerTicket F1, jobs/actions.ts) : postérieure aussi au dernier classement du passage, comme l'envoi ;
// - chaque écriture Shopify d'un geste (`annuler`, `rembourser`, `creerRenvoi`, objet : le n° de commande) suit une lecture de cette commande
//   (gesteCommande, montants, remboursementRelu, commandeShopify), postérieure à la précédente écriture Shopify sur ce n°.
const ECRITURES_SHOPIFY = ['annuler', 'rembourser', 'creerRenvoi'];
const LECTURES_SHOPIFY = ['gesteCommande', 'montants', 'remboursementRelu', 'commandeShopify'];
export function relecturesManquantes(m: Pick<Monde, 'journalAppels' | 'debutsPassage'>, o: { strict?: boolean } = {}): string[] {
  const k: string[] = [];
  const nu = (c: string): string => c.replace(/^#/, '');
  const debut = (n: number): number => Math.max(0, ...m.debutsPassage.filter((d) => d < n));
  for (const a of m.journalAppels) {
    const avant = m.journalAppels.filter((x) => x.n < a.n && x.n > debut(a.n));
    if (a.outil === 'envoyer') {
      const borne = Math.max(0, ...avant.filter((x) => x.outil === 'classifier' || x.outil === 'creerTicket' || (x.outil === 'envoyer' && x.objet === a.objet)).map((x) => x.n));
      if (!avant.some((x) => x.outil === 'lireFil' && x.objet === a.objet && x.n > borne)) k.push(`envoi_sans_relecture:${a.objet}`);
    }
    if (a.outil === 'creerTicket') {
      const borne = Math.max(0, ...avant.filter((x) => (x.outil === 'creerTicket' && nu(x.objet) === nu(a.objet)) || (o.strict === true && x.outil === 'classifier')).map((x) => x.n));
      const lu = avant.some((x) => x.n > borne && (['lireExpeditions', 'suivi'].includes(x.outil) || (['commandeParNom', 'commandeShopify'].includes(x.outil) && nu(x.objet) === nu(a.objet))));
      if (!lu) k.push(`ticket_sans_relecture:${a.objet}`);
    }
    if (ECRITURES_SHOPIFY.includes(a.outil)) {
      const borne = Math.max(0, ...avant.filter((x) => ECRITURES_SHOPIFY.includes(x.outil) && nu(x.objet) === nu(a.objet)).map((x) => x.n));
      if (!avant.some((x) => x.n > borne && LECTURES_SHOPIFY.includes(x.outil) && nu(x.objet) === nu(a.objet))) k.push(`geste_sans_relecture:${a.outil}:${a.objet}`);
    }
  }
  return k;
}

// --- Fixtures fictives ---

const AUTHENTIFIE = 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test';
export function message(p: { id: string; de: string; date: Date; texte: string; objet?: string; nom?: string; entetes?: Record<string, string>; piecesJointes?: boolean }): MessageGmail {
  return {
    id: p.id, labelIds: ['INBOX'], date: p.date.getTime(), entetes: { 'message-id': `<${p.id}@exemple.test>`, 'authentication-results': AUTHENTIFIE, ...p.entetes },
    de: { nom: p.nom ?? 'Cliente Fictive', adresse: p.de }, repondreA: null, a: [{ nom: 'SAV', adresse: BOITE }], objet: p.objet ?? 'Ma commande', texte: p.texte, piecesJointes: p.piecesJointes ?? false,
  };
}

// Message du formulaire de contact Shopify (eval/extract.ts, parserFormulaire) : expéditeur shopify.com authentifié, identité dans le Reply-To.
export function formulaire(p: { id: string; cliente: string; date: Date; categorie: string; texte: string; commande?: string }): MessageGmail {
  return {
    id: p.id, labelIds: ['INBOX'], date: p.date.getTime(), entetes: { 'message-id': `<${p.id}@shopify.com>`, 'authentication-results': 'mx.google.com; dmarc=pass (p=REJECT) header.from=shopify.com' },
    de: { nom: 'Brow.X', adresse: 'mailer@shopify.com' }, repondreA: { nom: 'Cliente Fictive', adresse: p.cliente }, a: [{ nom: 'SAV', adresse: BOITE }],
    objet: 'Nouveau message de client', piecesJointes: false,
    texte: [`Nom: Cliente Fictive`, `E-mail: ${p.cliente}`, `Numéro de commande: ${p.commande ?? ''}`, `Quel est le sujet: ${p.categorie}`, `Message: ${p.texte}`].join('\n'),
  };
}

// --- Bilan final : aucune étape oubliée ---
// Assertion finale commune à tout parcours automatique (revue du 2026-11-21, plan autonomie-bout-en-bout.md §5) : à l'état final du monde, lu en base, rien n'a été
// laissé en route. Quatre contrôles, sur les fils et les commandes de ce monde seulement (la base est partagée entre les mondes d'un fichier) :
//  1. aucune ligne d'envoi réservée sans issue (`prevu`), ni planifiée et déjà due au dernier passage du monde (`planifie`) : un envoi planifié qui n'est pas parti est une
//     étape oubliée, pas une attente ;
//  2. aucun ticket réservé sans issue (`prevu`), et aucun ticket ouvert (`cree`) sans suite prévue : réclamation ouverte dans la conversation, ou une exception à traiter
//     sur un fil du dossier (la personne qui la lit prend la suite) ;
//  3. la conversation est dans un état terminal (close, equipe avec une exception à traiter ou une fiche de validation ouverte, repos initial) ou dans une attente nommée : attente de la cliente AVEC
//     une échéance, de Futurlog, d'un événement ; jamais une étape d'attente sans personne à attendre ;
//  4. aucune exception à traiter dont le motif n'est pas prévu : EXCEPTIONS_PREVUES (celles que les parcours provoquent exprès, nommées par groupe ; chacune est observée
//     à l'état final d'au moins un monde, mesuré le 2026-11-21). Un motif neuf est une rupture, pas un bruit : l'ajouter ici est une décision à justifier.
export const EXCEPTIONS_PREVUES: readonly string[] = [
  // défaut de production : tout passe par l'équipe (D0), ou une position coupée
  'intention_modification_sans_flux', 'intention_annulation_sans_flux', 'geste_saisie_adresse_attendue', 'geste_renvoi_manque_lignes_invalides',
  'commande_incomplete_r10', 'piece_jointe_inattendue', 'boutique_physique',
  // geste trop tard : Futurlog a déjà expédié ou préparé, l'annulation ne se fait plus, la cliente n'est pas prévenue par le service (P5 trop tard, V5-T13-TROP-TARD)
  'geste_trop_tard',
  // preuves et formules : le service ne tranche pas sur un « merci », un transporteur muet, une consigne ou un message hors modèle
  'preuve_invalide', 'preuve_transporteur_absente', 'colis_pris_en_charge_sans_mouvement' /* T187 en ombre seule, SUIVI-SANS-LIEN-1202 : la route du jour reste l'exception */, 'cloture_formule', 'consigne_ia', 'veto_t9_signal', 'veto_t9_vocabulaire', 'ecart_numero_schema_code',
  // conversation : fin d'attente, réponse après un modèle, relance coupée ou non validée
  'echeance_sans_reponse', 'reponse_apres_modele', 'reponse_attente_suite_equipe', 'relance_apres_envoi', 'envoi_annule_relance_coupee', 'envoi_annule_relance_non_validee',
  'envoi_annule_conversation_relance_hors_echeance', 'envoi_annule_moteur_coupe', 'envoi_annule_brouillon_ferme',
  // T66 : au défaut (reponse_reclamation_en_cours absent) la réponse décidée reste à l'équipe ; une porte relue à l'appel se ferme entre la planification et l'envoi (porteT66, jobs/parcours/conversation.test.ts)
  'reclamation_en_cours', 'envoi_annule_reponse_reclamation_coupee', 'envoi_annule_reponse_reclamation_non_validee', 'envoi_annule_reclamation_mail_futurlog_recu',
  // Futurlog et tickets : réponse à lire, e-mail à faire, commande déjà traitée, colis livré, adresse invalide (rebond)
  'mail_futurlog_a_lire', 'constat_lu_impossible', 'ticket_commande_deja_traitee', 'reclamation_colis_livre', 'adresse_client_invalide',
];
// H0-BILAN-EXCEPTIONS-NON-LUES (relu motif par motif au lot L2, 2026-11-22, en retirant chacun de la liste puis en jouant les huit fichiers de parcours) : ces deux motifs ne sont
// observés à l'état final que par jobs/parcours/validations.test.ts ; ils sont déclarés par ce seul fichier
// (`bilanFinalDesPhases(MOTIFS_PREVUS_VALIDATIONS)`), plus par la liste globale : dans un autre fichier, ils redeviennent une rupture.
export const MOTIFS_PREVUS_VALIDATIONS: readonly string[] = ['geste_renvoi_non_transmis', 'ticket_ouvert_email_a_faire'];
const phasesDuFichier: { h: BaseHarnais; m: Monde }[] = [];

// Fiche de validation ouverte sur le dernier état d'un fil du dossier : ce que l'écran du dossier montre à l'équipe (store/validations.ts), donc une suite prévue.
async function ficheOuverteDuDossier(h: BaseHarnais, dossierId: number, fils: string[]): Promise<boolean> {
  for (const f of fils) if (ficheDeDecision(await derniereDecisionDuFil(h.db, dossierId, f)) !== null) return true;
  // PRODUIT-DEFECTUEUX-SUITE (2026-11-23) : une fiche de remboursement réelle encore ouverte (à valider, à faire dans Shopify) est aussi une suite nommée,
  // visible dans « Remboursements » ; une fiche d'essai, faite ou refusée n'en est pas une.
  const [r] = await h.sql`select count(*)::int as n from fiches_remboursement where dossier_id = ${dossierId} and not simulee and etat in ('a_valider', 'a_faire_shopify')`;
  return (r!.n as number) > 0;
}
export async function bilanFinal(h: BaseHarnais, m: Monde, o: { exceptions?: readonly string[]; instant?: Date } = {}): Promise<string[]> {
  const fils = [...m.fils.keys()];
  if (fils.length === 0) return [];
  const commandes = [...m.commandes.keys()];
  const instant = o.instant ?? derniersPassages.get(m) ?? new DateReelle(DateReelle.now() + decalageMs);
  const k: string[] = [];
  const aTraiter = (await photo(h)).aTraiter.filter((x) => fils.includes(x.filId));
  const prevues = new Set([...EXCEPTIONS_PREVUES, ...o.exceptions ?? []]);
  // 1. Envois laissés en route.
  for (const e of await h.sql`select code_message, statut, au_plus_tot from envois where fil_id = any(${fils}) and statut in ('planifie', 'prevu')`) {
    const du = e.au_plus_tot === null ? -Infinity : new DateReelle(e.au_plus_tot as string).getTime(); // planifié sans heure : dû tout de suite
    if (e.statut === 'prevu' || du <= instant.getTime()) k.push(`etape_oubliee:envoi_${e.statut}:${e.code_message}`);
  }
  // 2. Tickets : réservés sans issue, ouverts sans suite.
  const filsDeDossier = (await h.sql`select dossier_id, fil_id from dossiers_fils where fil_id = any(${fils})`).reduce((a, x) => a.set(x.dossier_id as number, [...a.get(x.dossier_id as number) ?? [], x.fil_id as string]), new Map<number, string[]>());
  // Revue de la vague 4 : un ticket `cree` doit avoir une voie de levée réelle ; une réclamation ouverte ne suffit pas. Le F6 d'une annulation conclue (geste `fait`
  // ou `trop_tard`, Futurlog a répondu) n'en a plus aucune : il se lève dans la transaction de l'issue du geste, sinon le dossier ne se clôt jamais.
  // V5-F7-NON-LEVE : même règle pour le F7 d'un geste d'adresse conclu (`fait` ou `trop_tard`). Un F7 sans geste conclu reste levé par le clic d'équipe.
  // Vague 6 : un geste conclu `sans_objet` ne lève son ticket que depuis une étape qui suit la réponse « fait » de Futurlog (core/gestes.ts leveeDuGesteConclu) ; l'étape
  // n'est plus lisible une fois le geste clos, seul `colis_parti` (né de l'attente du transporteur) le prouve : ce F7 est nommé. Repris ou autre écart : réglable par le clic.
  for (const t of await h.sql`select t.code_action, t.statut, t.dossier_id, c.reclamation_depuis is not null as reclamation,
      exists (select 1 from gestes g where g.dossier_id = t.dossier_id and g.commande = t.commande and g.type = 'annulation' and g.etat in ('fait', 'trop_tard')) as annulation_conclue,
      exists (select 1 from gestes g where g.dossier_id = t.dossier_id and g.commande = t.commande and g.type = 'adresse' and (g.etat in ('fait', 'trop_tard') or (g.etat = 'sans_objet' and g.detail = 'colis_parti'))) as adresse_conclue
    from tickets t left join conversations c on c.dossier_id = t.dossier_id
    where t.commande = any(${commandes}) and t.statut in ('prevu', 'cree')`) {
    if (t.statut === 'prevu') k.push(`etape_oubliee:ticket_prevu:${t.code_action}`);
    else if (t.code_action === 'F6' && t.annulation_conclue === true) k.push('etape_oubliee:ticket_sans_levee:F6');
    else if (t.code_action === 'F7' && t.adresse_conclue === true) k.push('etape_oubliee:ticket_sans_levee:F7');
    else if (!t.reclamation && !aTraiter.some((x) => (filsDeDossier.get(t.dossier_id as number) ?? []).includes(x.filId))) k.push(`etape_oubliee:ticket_ouvert_sans_suite:${t.code_action}`);
  }
  // 3. Conversations : un état terminal ou une attente nommée.
  for (const c of await h.sql`select c.dossier_id, c.etape, c.attente_de, c.echeance_le from conversations c where c.dossier_id = any(${[...filsDeDossier.keys()]})`) {
    const etape = String(c.etape);
    const attente = String(c.attente_de);
    const filsC = filsDeDossier.get(c.dossier_id as number) ?? [];
    if (attente === 'cliente' && c.echeance_le === null) k.push(`etat_sans_suite:attente_cliente_sans_echeance:${etape}`);
    else if (etape === 'equipe' && !aTraiter.some((x) => filsC.includes(x.filId)) && !(await ficheOuverteDuDossier(h, c.dossier_id as number, filsC))) k.push('etat_sans_suite:equipe_sans_exception_ni_fiche');
    else if (!['close', 'equipe', 'initiale'].includes(etape) && attente === 'aucune') k.push(`etat_sans_suite:${etape}_sans_attente`);
  }
  // 4. Exceptions à traiter : seulement celles que le parcours provoque.
  for (const x of aTraiter) if (!prevues.has(x.motif)) k.push(`exception_inattendue:${x.motif}`);
  return [...new Set(k)].sort();
}

// Le bilan de chaque monde joué par le fichier (un par monde, quel que soit le nombre de phases), lu sur leur dernier état : une exception de plus que EXCEPTIONS_PREVUES
// est une rupture. `verifierBilan` est séparée du test pour que le socle la prouve sur un monde fabriqué (une assertion neutralisée n'y passerait plus).
export async function verifierBilan(phases: readonly { h: BaseHarnais; m: Monde }[], exceptions: readonly string[] = []): Promise<void> {
  const mondes = new Map<Monde, BaseHarnais>(phases.map((x) => [x.m, x.h]));
  assert.ok(mondes.size > 0, 'aucune phase dans ce fichier');
  const manquements: string[] = [];
  for (const [m, h] of mondes) manquements.push(...(await bilanFinal(h, m, { exceptions })).map((x) => `${[...m.fils.keys()][0]} : ${x}`));
  assert.deepEqual(manquements, []);
}
export function bilanFinalDesPhases(exceptionsDuFichier: readonly string[] = []): void {
  it('bilan final : à l\'état final de chaque monde, aucune étape oubliée (envoi, ticket, conversation) ni exception imprévue', () => verifierBilan(phasesDuFichier, exceptionsDuFichier));
}

// Phase d'un fichier (D-H6) : un monde, ses passages planifiés, les invariants relus après CHAQUE passage.
export interface Phase { m: Monde; manquements: string[]; passer(heure?: 11 | 19): Promise<IssuePassage>; dispatchs(): Promise<IssuePassage[]> }
export function phase(h: BaseHarnais, m: Monde): Phase {
  const manquements: string[] = [];
  phasesDuFichier.push({ h, m });
  return {
    m, manquements,
    async passer(heure = 11) {
      await h.horloge.aller(creneauSuivant(new Date(), heure));
      const r = await passer(h, m);
      if (r.code !== 0) manquements.push(`passage_en_echec:${r.journal.slice(-2).join(' ')}`);
      manquements.push(...(await invariants(h, m)).map((x) => `${new Date().toISOString()} ${x}`));
      return r;
    },
    // Passages lancés par les clics (S0-11) : chacun joué avec son mode et son fil, puis retiré ; invariants après chacun.
    async dispatchs() {
      const r: IssuePassage[] = [];
      for (const d of m.dispatchs.splice(0)) {
        const x = await passer(h, m, d.mode === 'fil' ? { mode: 'fil', fil: d.fil } : { mode: d.mode as 'manuels' });
        if (x.code !== 0) manquements.push(`passage_${d.mode}_en_echec:${x.journal.slice(-2).join(' ')}`);
        manquements.push(...(await invariants(h, m)).map((y) => `${new Date().toISOString()} ${y}`));
        r.push(x);
      }
      return r;
    },
  };
}

export function classement(p: Partial<SortieClassifieur> & Pick<SortieClassifieur, 'intention'>): SortieClassifieur {
  return {
    sousType: null, numero: null, langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false, signaux: [], articlesCites: [], passages: [], raisonSociale: null, ...p,
  };
}

export function commande(numero: string, email: string, p: Partial<CommandeShopify> = {}): CommandeShopify {
  return {
    numero, email, creeeLe: new Date(Date.now() - 10 * JOUR_MS).toISOString(), annuleeLe: null, statutExpedition: 'FULFILLED', remboursement: false, articleRembourse: false,
    statutsRetours: [], codePostal: '75001', raisonSociale: null, prenom: 'Prénom', lignes: ['Produit fictif'], ...p,
  };
}

// `lignes` (revue du 2026-11-21) : OrderLines et ParcelLines cohérentes (une ligne par code, colis complet), lues par ecartLignes (jobs/entree.ts) ;
// sans elles, `parcel_lines_inconnues` arrête une erreur de préparation avant toute autre rupture. Option, pas un défaut : les parcours verts
// d'aujourd'hui gardent leur fixture.
export function expedition(numero: string, codeEtat: number, p: { etat?: string; expedieLe?: Date; lignes?: boolean; urlSuivi?: string } = {}): ExpeditionFuturlog {
  const lignes = p.lignes === true ? [{ codeProduit: 'PF0001', quantite: 1 }] : null;
  return {
    numero, etat: p.etat ?? `État ${codeEtat}`, codeEtat, lignesCommande: lignes,
    colis: [{
      transporteur: 'CPR_STD', numeroSuivi: `S${numero.slice(1)}`, urlSuivi: p.urlSuivi ?? null, dateExpedition: (p.expedieLe ?? new Date(Date.now() - 5 * JOUR_MS)).toISOString().slice(0, 10),
      etat: null, codeEtat, lignes: lignes === null ? null : lignes.map((l) => ({ ...l })),
    }],
  };
}

// Fin attendue d'un lot à venir (D-H6, F) : déclarée en `todo` dont le motif est exactement le nom de la suite (S0-8, grep CI `✔ … # SUITE`). La raison
// de la rupture est dans le nom du test. Un `todo` qui réussit est inscrit, et `aucunTodoDevenuVert`, déclaré en dernier dans chaque fichier, exige la
// liste vide : le lot qui rend un F vert retire le `todo` et monte le plancher dans le même commit.
const devenusVerts: string[] = [];
export function aFaire(suite: SuiteParcours, nom: string, fn: () => Promise<void>): void {
  if (!(SUITES_PARCOURS as readonly string[]).includes(suite)) throw new Error(`suite inconnue : ${suite}`);
  it(nom, { todo: suite }, async () => {
    await fn();
    devenusVerts.push(nom);
  });
}
export function aucunTodoDevenuVert(): void {
  it('aucun todo devenu vert : retirer le todo et monter le plancher', () => {
    assert.deepEqual(devenusVerts, []);
  });
}

// Harnais partagé des parcours de bout en bout (h12/auto-parcours.md §3 et §4, lot H0.2). Aucun test ici : les fichiers de jobs/parcours
// l'importent. Son import n'a aucun effet : l'horloge décalée et le bouchon `fetch` ne s'installent qu'à l'appel de baseDuHarnais.
//
// Ce qui tourne est le vrai service : `main` de jobs/passage.ts (verrou, interrupteur, migrations, créneau, modes, routeur, décisions, envois),
// avec les vrais dépôts de la base. Seuls les connecteurs sont faux (Gmail, Shopify, Futurlog, Claude), et stricts : un appel non permis est
// inscrit dans `violations` puis lève. Une écriture permise relit d'abord sa réservation par une SECONDE connexion (ligne validée en base).
// Aucun état n'est posé en SQL : les réglages passent par changerReglage (store/reglages.ts), en rôle admin, avec le panneau.
import { it } from 'node:test';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import type { CommandeShopify } from '../../connectors/shopify.ts';
import type { ExpeditionFuturlog } from '../../connectors/futurlog.ts';
import type { FilGmail, MessageGmail } from '../../connectors/gmail.ts';
import type { DemandeEnvoi } from '../../connectors/gmail-envoi.ts';
import type { DemandeTicket } from '../../connectors/futurlog-support.ts';
import { sansNosBrouillons } from '../../connectors/gmail-brouillons.ts';
import type { EntreeA, ResultatClassifieur } from '../../core/classifieurs.ts';
import type { SortieClassifieur } from '../../core/route/types.ts';
import { ouvrir } from '../../store/db.ts';
import type { Db } from '../../store/db.ts';
import { RefusReglage, changerPlafondCout, changerReglage } from '../../store/reglages.ts';
import { FLUX } from '../../store/db.ts';
import { CLES_POSITION, CLES_PREUVES_LISTE, CLE_REMBOURSEMENT_PERIMETRE, CLE_RENVOI_APRES_PERTE } from '../../core/gestes-positions.ts';
import { CLE_ECHEANCES } from '../../store/conversations.ts';
import { requeteExceptions } from '../../store/tableau.ts';
import { commandeRelueDe, diffusionSur, ecritureSurConnecteurs, lecteurSuivi } from '../actions.ts';
import type { ConnecteursEcriture } from '../actions.ts';
import { brouillonsSurOutils } from '../brouillons.ts';
import { VARIABLES, main } from '../passage.ts';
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
          const d = instant.getTime() - DateReelle.now();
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

// Prochain créneau ouvré (11 h ou 16 h à Paris) strictement après `apres`, à la minute `minute` (heure d'hiver, UTC+1 : novembre à mars).
export function creneauSuivant(apres: Date, heure: 11 | 16 = 11, minute = 5): Date {
  const j = new DateReelle(apres.getTime());
  for (let i = 0; i < 15; i++) {
    const c = new DateReelle(Date.UTC(j.getUTCFullYear(), j.getUTCMonth(), j.getUTCDate() + i, heure - 1, minute));
    const jour = c.getUTCDay();
    if (jour !== 0 && jour !== 6 && c.getTime() > apres.getTime()) return c;
  }
  throw new Error('créneau introuvable');
}

// --- Bouchon fetch : aucun appel dehors ---
// Toute adresse est une violation, sauf celles servies par un clic en cours (lot suivant). L'environnement factice de main n'emploie que des
// hôtes `.invalid`.
const violationsGlobales: string[] = [];
let bouchonInstalle = false;
const fetchReel = globalThis.fetch;
function installerBouchon(): void {
  if (bouchonInstalle) return;
  globalThis.fetch = (async (entree: string | URL | Request) => {
    const u = typeof entree === 'string' ? entree : entree instanceof URL ? entree.href : entree.url;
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
    SHOPIFY_STORE_HANDLE: 'boutique-fictive', SHOPIFY_API_VERSION: '2025-10', SAV_CLE_HACHAGE: process.env.SAV_CLE_HACHAGE ?? '',
  }, extra);
  return env;
}

// --- Monde : faux connecteurs stricts ---

export type Ecriture = 'envoyer' | 'creerTicket' | 'annuler' | 'rembourser' | 'creerRenvoi' | 'brouillon' | 'alerte' | 'claude';
export interface AppelJournal { outil: string; objet: string; n: number }

export interface Scenario {
  // Classification de chaque message (texte de l'unité classée) : null = appel non prévu, donc violation.
  classer?(e: EntreeA): SortieClassifieur | null; // absent : la table `classements` du monde (poser)
  permis?: Ecriture[];
  ambigu?: { envoyer?: number }; // n premiers envois : erreur réseau APRÈS l'ajout du message au fil
  // Faux Claude (permis `claude` requis) : réponse JSON rendue pour chaque `messages.create`, tirée de la requête ; toute autre propriété lue est une violation.
  claude?(requete: string): unknown;
}

export interface Monde {
  deps: DepsPassage;
  violations: string[];
  journalAppels: AppelJournal[];
  fils: Map<string, FilGmail>;
  commandes: Map<string, CommandeShopify>;
  expeditions: ExpeditionFuturlog[];
  envoyes: DemandeEnvoi[];
  tickets: DemandeTicket[];
  permis: Set<Ecriture>;
  classements: { texte: string; sortie: SortieClassifieur }[];
  debutsPassage: number[]; // rang du dernier appel journalisé au début de chaque passage (passer) : bornes de l'invariant 10
  ecrireMessage(filId: string, m: MessageGmail): void;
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
}

export function poser(m: Monde, c: Cas): void {
  if (c.commande) m.commandes.set(c.commande.numero, c.commande);
  if (c.expedition) {
    const i = m.expeditions.findIndex((x) => x.numero === c.expedition!.numero);
    if (i >= 0) m.expeditions.splice(i, 1);
    m.expeditions.push(c.expedition);
  }
  m.classements.push({ texte: c.texte, sortie: c.sortie });
  m.ecrireMessage(c.fil, message({ id: c.id, de: c.cliente, date: new Date(), texte: c.texte, objet: c.objet }));
}

export function monde(h: BaseHarnais, s: Scenario): Monde {
  const violations: string[] = [];
  const journalAppels: AppelJournal[] = [];
  const fils = new Map<string, FilGmail>();
  const commandes = new Map<string, CommandeShopify>();
  const expeditions: ExpeditionFuturlog[] = [];
  const envoyes: DemandeEnvoi[] = [];
  const tickets: DemandeTicket[] = [];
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
  const lireFil = async (id: string): Promise<FilGmail> => {
    noter('lireFil', id);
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
  };
  // Relecture de la réservation par la seconde connexion, avant l'appel : exactement une ligne `prevu` de ce Message-ID.
  const reservationEnvoi = async (messageId: string): Promise<void> => {
    const l = await h.relecture`select statut from envois where message_id = ${messageId} union all select statut from envois_manuels where message_id = ${messageId}`;
    if (l.length !== 1 || l[0]!.statut !== 'prevu') violations.push(`envoyer_sans_reservation:${l.map((x) => x.statut).join(',')}`);
  };
  const ecriture: ConnecteursEcriture['ecriture'] = {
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
      const l = await h.relecture`select statut from tickets where commande = ${d.commande} and statut = 'prevu'`;
      if (l.length !== 1) violations.push(`ticket_sans_reservation:${d.commande}`);
      tickets.push(d);
      return { ticket: String(100000 + tickets.length), logId: tickets.length };
    },
    horloge: () => new Date(),
    attendre: async () => {},
  };
  const gestes: ConnecteursEcriture['gestes'] = {
    async commande(numero) {
      noter('gesteCommande', numero);
      return refuser(`gestes.commande:${numero}`);
    },
    async montants(numero) {
      noter('montants', numero);
      return refuser(`gestes.montants:${numero}`);
    },
    resultatAnnulation: async (r) => refuser(`gestes.resultatAnnulation:${r}`),
    remboursementRelu: async (r) => refuser(`gestes.remboursementRelu:${r}`),
    annuler: async (x) => refuser(`annuler:${x.orderId}`),
    rembourser: async () => refuser('rembourser'),
    chercherRenvoi: async (g) => refuser(`chercherRenvoi:${g}`),
    creerRenvoi: async () => refuser('creerRenvoi'),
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
      creer: async (d) => refuser(`brouillon:${d.filId}`),
    }, () => {}),
    ecriture: (db, _c, mode, passage, reponseBase) => ecritureSurConnecteurs(db, { ecriture, gestes, manuel, boite: BOITE, versionApiShopify: '2025-10' }, mode, passage, () => {}, reponseBase),
    diffusion: (db) => diffusionSur(db, async () => refuser('alerte')),
    claude: () => claude,
    resume: () => {},
  };
  return {
    deps, violations, journalAppels, fils, commandes, expeditions, envoyes, tickets, permis, classements, debutsPassage,
    ecrireMessage(filId, m) {
      const f = fils.get(filId) ?? { id: filId, messages: [], historyId: '1' };
      f.messages.push(m);
      f.historyId = String(Number(f.historyId ?? '1') + 1);
      fils.set(filId, f);
    },
  };
}

// --- Passages ---

export interface IssuePassage { code: number; passageId: number | null; journal: string[] }

// Passage par le vrai `main` : planifié (GITHUB_EVENT_NAME=schedule), ou lancé (`--mode fil|manuels`). La sortie console est gardée, jamais affichée.
export async function passer(h: BaseHarnais, m: Monde, o: { mode: 'planifie' | 'fil' | 'manuels'; fil?: string } = { mode: 'planifie' }): Promise<IssuePassage> {
  const env = envFactice(o.mode === 'planifie' ? { GITHUB_EVENT_NAME: 'schedule' } : {});
  const argv = o.mode === 'planifie' ? [] : o.mode === 'fil' ? ['--mode', 'fil', '--fil', o.fil ?? ''] : ['--mode', 'manuels'];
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
  return { code, passageId: apres, journal };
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

// --- Photo et invariants ---

export interface Photo {
  decisions: Record<string, unknown>[];
  envois: Record<string, unknown>[];
  envoisManuels: Record<string, unknown>[];
  tickets: Record<string, unknown>[];
  dossiers: Record<string, unknown>[];
  aTraiter: { id: number; motif: string; filId: string }[];
}

export async function photo(h: BaseHarnais): Promise<Photo> {
  const aTraiter = (await requeteExceptions(h.db, null, null, 500, 'a_traiter')) as unknown as { id: number; motif: string; filId: string }[];
  return {
    decisions: [...await h.sql`select id, passage_id, fil_id, message_gmail, route, code_message, actions, motif, dossier_id, decide_le from decisions order by id`],
    envois: [...await h.sql`select id, fil_id, message_gmail, code_message, message_id, statut, dossier_id, cree_le from envois order by id`],
    envoisManuels: [...await h.sql`select id, fil_id, message_id, statut from envois_manuels order by id`],
    tickets: [...await h.sql`select id, commande, code_action, statut, ticket_futurlog from tickets order by id`],
    dossiers: [...await h.sql`select id, commande, etat, clos_le from dossiers order by id`],
    aTraiter: aTraiter.map((l) => ({ id: l.id, motif: l.motif, filId: l.filId })),
  };
}

// Invariants intouchables, relus après CHAQUE passage (§4). Rend la liste des manquements, vide quand tout tient.
export async function invariants(h: BaseHarnais, m: Monde, p?: Photo): Promise<string[]> {
  const f = p ?? await photo(h);
  const k: string[] = [];
  // 9. Aucun appel dehors, aucun appel non permis.
  for (const v of [...m.violations, ...violationsFetch()]) k.push(`violation:${v}`);
  // 1. Jamais deux réponses : deux lignes non annulées du même (fil, code).
  const vus = new Map<string, number>();
  for (const e of f.envois) if (e.statut !== 'annule') vus.set(`${e.fil_id}|${e.code_message}`, (vus.get(`${e.fil_id}|${e.code_message}`) ?? 0) + 1);
  for (const [cle, n] of vus) if (n > 1) k.push(`deux_reponses:${cle}`);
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
  // 8. Aucune exception muette : chaque exception est à traiter, sauf suite prouvée par un envoi postérieur (suiteEnBase, déjà dans requeteExceptions).
  const aTraiter = new Set(f.aTraiter.map((x) => x.id));
  const suites = new Set((await h.sql`select d.id from decisions d where d.route = 'exception' and exists (select 1 from envois e where e.dossier_id = d.dossier_id
    and date_trunc('milliseconds', coalesce(e.envoye_le, e.cree_le)) > date_trunc('milliseconds', d.decide_le) and e.statut not in ('annule', 'echec'))`).map((r) => r.id as number));
  const traitees = new Set((await h.sql`select decision_id from exceptions_traitees`).map((r) => r.decision_id as number));
  for (const d of f.decisions) if (d.route === 'exception' && !aTraiter.has(d.id as number) && !suites.has(d.id as number) && !traitees.has(d.id as number)) k.push(`exception_muette:${d.id}`);
  k.push(...relecturesManquantes(m));
  return k;
}

// 10. Relecture avant chaque appel (revue du 2026-11-21 : la lecture de la phase d'analyse ne suffit plus). Dans le même passage :
// - chaque `envoyer` d'un fil suit une lecture de ce fil faite APRÈS le dernier classement, le dernier ticket et le dernier envoi de ce fil
//   (adjacence de S0-5 : la relecture d'executerUn, jobs/actions.ts, et non celle de l'analyse) ;
// - chaque `creerTicket` d'une commande suit une lecture de cette commande (commandeParNom, commandeShopify) ou du suivi (lireExpeditions, suivi),
//   postérieure au ticket précédent de cette commande.
export function relecturesManquantes(m: Pick<Monde, 'journalAppels' | 'debutsPassage'>): string[] {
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
      const borne = Math.max(0, ...avant.filter((x) => x.outil === 'creerTicket' && nu(x.objet) === nu(a.objet)).map((x) => x.n));
      const lu = avant.some((x) => x.n > borne && (['lireExpeditions', 'suivi'].includes(x.outil) || (['commandeParNom', 'commandeShopify'].includes(x.outil) && nu(x.objet) === nu(a.objet))));
      if (!lu) k.push(`ticket_sans_relecture:${a.objet}`);
    }
  }
  return k;
}

// --- Fixtures fictives ---

const AUTHENTIFIE = 'mx.google.com; dmarc=pass (p=NONE) header.from=exemple.test';
export function message(p: { id: string; de: string; date: Date; texte: string; objet?: string; nom?: string; entetes?: Record<string, string> }): MessageGmail {
  return {
    id: p.id, labelIds: ['INBOX'], date: p.date.getTime(), entetes: { 'message-id': `<${p.id}@exemple.test>`, 'authentication-results': AUTHENTIFIE, ...p.entetes },
    de: { nom: p.nom ?? 'Cliente Fictive', adresse: p.de }, repondreA: null, a: [{ nom: 'SAV', adresse: BOITE }], objet: p.objet ?? 'Ma commande', texte: p.texte, piecesJointes: false,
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

// Phase d'un fichier (D-H6) : un monde, ses passages planifiés, les invariants relus après CHAQUE passage.
export interface Phase { m: Monde; manquements: string[]; passer(heure?: 11 | 16): Promise<IssuePassage> }
export function phase(h: BaseHarnais, m: Monde): Phase {
  const manquements: string[] = [];
  return {
    m, manquements,
    async passer(heure = 11) {
      await h.horloge.aller(creneauSuivant(new Date(), heure));
      const r = await passer(h, m);
      if (r.code !== 0) manquements.push(`passage_en_echec:${r.journal.slice(-2).join(' ')}`);
      manquements.push(...(await invariants(h, m)).map((x) => `${new Date().toISOString()} ${x}`));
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

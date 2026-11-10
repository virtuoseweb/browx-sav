// Un passage du service en mode ombre : `node jobs/passage.ts [--force]` (variables dans l'environnement, voir VARIABLES).
// Lit Gmail, Futurlog et Shopify, classe (A et B), route (core/route.ts) et enregistre la décision en base. Rien ne part :
// ce module n'importe aucune fonction d'écriture externe, et les connecteurs n'en ont pas (lecture seule par construction).
// Journaux : comptes, routes, motifs du routeur et identifiants hachés seulement ; jamais de texte client, d'e-mail ni de nom.
// Code de sortie : 0 passage réussi ou rien à faire (hors créneau, verrou tenu, interrupteur) ; 1 configuration, système ou
// lecture en échec.
import { createHash } from 'node:crypto';
import { appendFileSync, readdirSync, readFileSync } from 'node:fs';
import { and, eq, gt, inArray, ne, sql as sqlBrut } from 'drizzle-orm';
import { classifieurA, classifieurB } from '../core/classifieurs.ts';
import type { EntreeA, EntreeB, ResultatClassifieur, UsageClassifieur } from '../core/classifieurs.ts';
import { router } from '../core/route.ts';
import { partiesParis } from '../core/route/calendrier.ts';
import type { AutreCommande, CommandeLue, EtatFil, Sortie, SortieClassifieur } from '../core/route/types.ts';
import { ErreurGmail, accessToken, getThread, listThreadIds } from '../connectors/gmail.ts';
import type { FilGmail } from '../connectors/gmail.ts';
import { ErreurAuthFuturlog, indexerParNumero, lireExpeditions } from '../connectors/futurlog.ts';
import type { ExpeditionFuturlog } from '../connectors/futurlog.ts';
import { ErreurAuthShopify, ErreurShopify, FENETRE_JOURS, commandeParNom, commandesDuClient, obtenirJeton } from '../connectors/shopify.ts';
import type { CommandeShopify } from '../connectors/shopify.ts';
import { createClient } from '../eval/classify-run.ts';
import { cleErreurLecture, hacherId, mapLimite } from '../eval/extract.ts';
import {
  clorePassage, deverrouiller, demarrerPassage, enregistrerDecision, ecrireEtatFil, erreurCourte, etatDuFil, fusionnerObservation,
  lireCurseur, lireInterrupteur, ouvrir, verrouiller,
} from '../store/db.ts';
import type { Db, DecisionEntree, Observation, VueColis } from '../store/db.ts';
import { decisions, observationsColis } from '../store/schema.ts';
import {
  analyserFil, autreCommande, calculerDoublons, commandeLue, construireEntree, deuxJoursOuvresAvant, numerosCites, texteUnite,
  vueDeExpeditions,
} from './entree.ts';
import type { FilAnalyse, PaireObservation } from './entree.ts';

export const PLAFOND_FILS = 60; // fils lus par passage : borne le coût des classifieurs (≈ 11 fils par jour ouvré en M1)
export const CONCURRENCE = 3;
const RECOUVREMENT_MS = 3_600_000; // le curseur Gmail repart une heure plus tôt (indexation tardive) ; les décisions sont dédoublonnées
const JOUR_MS = 86_400_000;
const CLE_CURSEUR = 'gmail';

// --- Configuration ---

// Noms de .env.example utilisés par le passage, plus DATABASE_URL. SHOPIFY_ADMIN_API_TOKEN n'est pas lu : le jeton vient
// de client_credentials (connectors/shopify.ts). Les réglages (section 5) ne servent pas au passage.
export const VARIABLES = [
  'DATABASE_URL', 'FUTURLOG_API_BASE_URL', 'FUTURLOG_MERCHANT_CODE', 'FUTURLOG_LOGIN', 'FUTURLOG_API_KEY', 'SAV_MAILBOX',
  'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN', 'ANTHROPIC_API_KEY', 'SHOPIFY_STORE_HANDLE',
  'SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET', 'SHOPIFY_API_VERSION',
] as const;
export type Config = Record<(typeof VARIABLES)[number], string>;

// Variable absente, vide ou encore au modèle (REMPLACER_) : erreur qui ne cite que les noms, jamais une valeur.
export function lireConfig(env: Record<string, string | undefined>): Config {
  const manquantes = VARIABLES.filter((k) => !env[k]?.trim() || env[k]!.trim().startsWith('REMPLACER_'));
  if (manquantes.length > 0) throw new Error(`variables manquantes : ${manquantes.join(', ')}`);
  return Object.fromEntries(VARIABLES.map((k) => [k, env[k]!.trim()])) as Config;
}

// --- Créneau de Paris ---

// Le cron GitHub est en UTC : deux crons par créneau (9 h et 10 h, 14 h et 15 h UTC) ; seul celui qui tombe à 11 h ou à 16 h
// heure de Paris, du lundi au vendredi, fait le passage. Les jours fériés ne bloquent pas (R15 b).
export function creneauParis(instant: Date): '11h' | '16h' | null {
  const p = partiesParis(instant);
  if (p.jourSemaine < 1 || p.jourSemaine > 5) return null;
  return p.heure === 11 ? '11h' : p.heure === 16 ? '16h' : null;
}

// --- Version du routeur ---

// Empreinte des fichiers qui décident (routeur, lexiques, prompts, construction de l'entrée) : une décision rejouée avec un
// autre code n'écrase pas l'ancienne (store/schema.ts, unicité message et version).
export function versionDuRouteur(racine: URL = new URL('../', import.meta.url)): string {
  const fichiers = [
    'core/route.ts', 'core/classifieurs.ts', 'jobs/entree.ts',
    ...readdirSync(new URL('core/route/', racine)).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts')).sort().map((f) => `core/route/${f}`),
  ];
  const h = createHash('sha256');
  for (const f of fichiers) h.update(f).update(readFileSync(new URL(f, racine)));
  return `routeur-${h.digest('hex').slice(0, 12)}`;
}

// --- Dépendances (injectées pour les tests) ---

export interface Sources {
  listerFils(requete: string): Promise<string[]>;
  lireFil(id: string): Promise<FilGmail>;
  lireExpeditions(depuis: Date): Promise<ExpeditionFuturlog[]>;
  commandeParNom(nom: string): Promise<CommandeShopify | null>;
  commandesDuClient(email: string, maintenant: Date): Promise<CommandeShopify[]>;
  classifierA(e: EntreeA): Promise<ResultatClassifieur>;
  classifierB(e: EntreeB): Promise<ResultatClassifieur>;
}

export interface Stockage {
  dernierMessageDecide(filId: string): Promise<string | null>;
  autreCasSurCommande(filId: string, numero: string, depuis: Date): Promise<boolean>;
  observer(vues: VueColis[], instant: Date): Promise<Map<string, PaireObservation>>;
  enregistrer(d: DecisionEntree, etat: EtatFil): Promise<void>;
}

// Arrêt du passage : authentification ou droit refusés par un système, ou erreur fatale d'un classifieur (clé, modèle).
export class ErreurArret extends Error {
  code: string;
  constructor(code: string) {
    super(`arrêt du passage (${code})`);
    this.name = 'ErreurArret';
    this.code = code;
  }
}

export function estArret(e: unknown): boolean {
  return (
    e instanceof ErreurArret || e instanceof ErreurAuthFuturlog || e instanceof ErreurAuthShopify ||
    (e instanceof ErreurGmail && (e.statut === 400 || e.statut === 401 || e.statut === 403))
  );
}

// Erreurs Shopify dues à la donnée et non au système : l'argument vient d'un e-mail client, ou l'historique est trop long.
const estDonneeShopify = (e: unknown): boolean =>
  e instanceof ErreurShopify && !(e instanceof ErreurAuthShopify) && (e.code === 'argument_invalide' || e.code === 'lecture_partielle');

// --- Exécution ---

export interface ParametresPassage {
  boite: string;
  maintenant: Date;
  curseur: string | null; // dernier curseur Gmail réussi (ISO)
  passageId: number;
  passage: '11h' | '16h' | null;
  versionRouteur: string;
  plafond?: number;
  concurrence?: number;
  journal?: (ligne: string) => void;
}

export interface BilanExecution {
  reussi: boolean; // aucun fil en échec ni reporté : le curseur peut avancer
  curseur: string;
  comptes: Record<string, number>;
}

type Prepare =
  | { type: 'ignore'; compte: string }
  | { type: 'decide'; f: FilAnalyse; sortie: Sortie; rang: number }
  | {
      type: 'classe'; f: FilAnalyse; rang: number; A: SortieClassifieur | null; B: SortieClassifieur | null;
      tokens: { entree: number; sortie: number }; lectures: Lectures;
    };

interface Lectures {
  commandes: Record<string, CommandeLue>;
  autres: AutreCommande[];
  historique: CommandeShopify[];
  autresLues: boolean;
  cites: string[];
}

const entrants = (u: UsageClassifieur): number => u.inputTokens + u.cacheCreationTokens + u.cacheReadTokens;

// Ordre de lecture des fils : Gmail les liste du plus récent au plus ancien ; au-delà du plafond, les plus anciens passent
// d'abord et le curseur s'arrête au dernier message lu, pour que le passage suivant reprenne les autres.
export function choisirFils(ids: string[], plafond: number): { retenus: string[]; plafondAtteint: boolean } {
  return ids.length > plafond ? { retenus: ids.slice(-plafond), plafondAtteint: true } : { retenus: ids, plafondAtteint: false };
}

export async function executerPassage(sources: Sources, stockage: Stockage, p: ParametresPassage): Promise<BilanExecution> {
  const { maintenant } = p;
  const journal = p.journal ?? console.log;
  const comptes: Record<string, number> = {};
  const compter = (cle: string, n = 1): void => {
    comptes[cle] = (comptes[cle] ?? 0) + n;
  };

  // Futurlog relu sur la fenêtre des autres commandes (60 jours) : contient toute commande citée de moins de 60 jours (R14 a).
  // Chaque commande lue est observée, pour dater les changements d'état (immobilité, colisage) d'un passage à l'autre.
  const expeditions = await sources.lireExpeditions(new Date(maintenant.getTime() - FENETRE_JOURS * JOUR_MS));
  const index = indexerParNumero(expeditions);
  const vues = [...index].map(([n, liste]) => vueDeExpeditions(n, liste)).filter((v): v is VueColis => v !== null);
  const observations = await stockage.observer(vues, maintenant);
  compter('commandes_futurlog', index.size);

  const depuis = p.curseur !== null ? new Date(new Date(p.curseur).getTime() - RECOUVREMENT_MS) : deuxJoursOuvresAvant(maintenant);
  const ids = await sources.listerFils(`in:inbox after:${Math.floor(depuis.getTime() / 1000)}`);
  const { retenus, plafondAtteint } = choisirFils(ids, p.plafond ?? PLAFOND_FILS);
  compter('fils_listes', ids.length);
  compter('fils_retenus', retenus.length);
  if (plafondAtteint) compter('plafond_atteint');
  let dernierLu = 0;

  // Historique Shopify du demandeur lu une fois par fil ; les n° ajoutés par A et B ne relisent que leurs commandes.
  async function lire(f: FilAnalyse, numeros: string[], deja: Lectures | null): Promise<Lectures> {
    let historique = deja?.historique ?? [];
    let autresLues = deja?.autresLues ?? false;
    if (deja === null && f.demandeur !== '') {
      try {
        historique = await sources.commandesDuClient(f.demandeur, maintenant);
        autresLues = true;
      } catch (e) {
        if (!estDonneeShopify(e)) throw e;
      }
    }
    const commandes: Lectures['commandes'] = { ...deja?.commandes };
    for (const numero of numeros) {
      let s: CommandeShopify | null = null;
      try {
        s = await sources.commandeParNom(numero);
      } catch (e) {
        if (!estDonneeShopify(e)) throw e;
      }
      if (s === null) continue; // introuvable : le routeur sort en exception numero_introuvable s'il retient ce n°
      const casEnregistre = await stockage.autreCasSurCommande(f.filId, numero, new Date(maintenant.getTime() - FENETRE_JOURS * JOUR_MS));
      commandes[numero] = commandeLue({
        numero, shopify: s, expeditions: index.get(numero), observation: observations.get(numero) ?? null, demandeur: f.demandeur,
        autresLues, casEnregistre, maintenant,
      });
    }
    const cites = new Set([...numeros, ...(deja?.cites ?? [])]);
    const autres = historique.filter((c) => !cites.has(c.numero)).map((c) => autreCommande(c, index.get(c.numero), maintenant));
    return { commandes, autres, historique, autresLues, cites: [...cites] };
  }

  let arrete = false; // après un arrêt, les autres fils en cours ne lancent plus aucune lecture
  async function preparer(id: string, rang: number): Promise<Prepare> {
    if (arrete) return { type: 'ignore', compte: 'non_lu_apres_arret' };
    try {
      const fil = await sources.lireFil(id);
      for (const m of fil.messages) dernierLu = Math.max(dernierLu, m.date);
      const a = analyserFil(fil, p.boite);
      if (a.type === 'ecarte') return { type: 'ignore', compte: `ecarte_${a.raison}` };
      const f = a.fil;
      if ((await stockage.dernierMessageDecide(f.filId)) === f.dernierMessage) return { type: 'ignore', compte: 'deja_decide' };
      if (f.formulaireIllisible) compter('formulaire_illisible');
      let lectures = await lire(f, numerosCites(f, null, null), null);
      const base = { fil: f, maintenant, passage: p.passage, rang, commandes: lectures.commandes, autresCommandes: lectures.autres };
      // Premier routage sans classifieur : exclusion, fil humain, texte trop court… décident avant A et B, sans coût.
      const sans = router(construireEntree({ ...base, A: null, B: null, doublons: { autresFils: 0, elu: true } }));
      if (sans.diagnostic.sansClassifieur) return { type: 'decide', f, sortie: sans, rang };
      const texte = texteUnite(f);
      const [rA, rB] = await Promise.all([
        sources.classifierA({ objet: f.objet, texte }),
        sources.classifierB({ objet: f.objet, texte, categorie: f.categorie }),
      ]);
      compter('appels_classifieur', 2);
      for (const r of [rA, rB]) if (!r.ok && r.erreur.fatale) throw new ErreurArret(`classifieur_${r.erreur.motif}`);
      // Panne passagère : aucune décision, le fil sera relu au passage suivant (le curseur n'avance pas).
      if ((!rA.ok && rA.erreur.transitoire) || (!rB.ok && rB.erreur.transitoire)) return { type: 'ignore', compte: 'classification_reportee' };
      const A = rA.ok ? rA.sortie : null;
      const B = rB.ok ? rB.sortie : null;
      const nouveaux = numerosCites(f, A, B).filter((n) => !lectures.cites.includes(n));
      if (nouveaux.length > 0) lectures = await lire(f, nouveaux, lectures);
      const tokens = {
        entree: entrants(rA.usage) + entrants(rB.usage),
        sortie: rA.usage.outputTokens + rB.usage.outputTokens,
      };
      return { type: 'classe', f, rang, A, B, tokens, lectures };
    } catch (e) {
      if (estArret(e)) {
        arrete = true;
        throw e;
      }
      journal(`fil ${hacherId(id)} : lecture en échec (${cleErreurLecture(e)})`);
      return { type: 'ignore', compte: 'erreur_lecture' };
    }
  }

  const prepares = await mapLimite(retenus.map((id, i) => ({ id, rang: i + 1 })), p.concurrence ?? CONCURRENCE, (x) => preparer(x.id, x.rang));
  const classes = prepares.filter((x): x is Extract<Prepare, { type: 'classe' }> => x.type === 'classe');
  const doublons = calculerDoublons(classes.map((x) => ({ filId: x.f.filId, demandeur: x.f.demandeur, intention: x.A?.intention ?? null, recuLe: x.f.recuLe })));

  for (const x of prepares) {
    if (x.type === 'ignore') {
      compter(x.compte);
      continue;
    }
    const sortie = x.type === 'decide'
      ? x.sortie
      : router(construireEntree({
          fil: x.f, maintenant, passage: p.passage, rang: x.rang, A: x.A, B: x.B, commandes: x.lectures.commandes,
          autresCommandes: x.lectures.autres, doublons: doublons.get(x.f.filId)!,
        }));
    const A = x.type === 'classe' ? x.A : null;
    const B = x.type === 'classe' ? x.B : null;
    const tokens = x.type === 'classe' ? x.tokens : null;
    await stockage.enregistrer(
      { passageId: p.passageId, filId: x.f.filId, messageGmail: x.f.dernierMessage, versionRouteur: p.versionRouteur, sortie, A, B, tokens },
      x.f.humain ? 'HUMAIN' : 'NOUVEAU',
    );
    compter('decisions');
    compter(`route_${sortie.route}`);
    compter(`aujourdhui_${sortie.routeAujourdhui}`);
    if (tokens) {
      compter('tokens_entree', tokens.entree);
      compter('tokens_sortie', tokens.sortie);
    }
    journal(`fil ${hacherId(x.f.filId)} : ${sortie.route} (${sortie.motif})`);
  }

  const reussi = !comptes.erreur_lecture && !comptes.classification_reportee;
  // Plafond atteint : le curseur s'arrête au dernier message lu ; sinon il prend l'instant du passage, d'avant la liste.
  const curseur = plafondAtteint && dernierLu > 0 ? new Date(dernierLu).toISOString() : maintenant.toISOString();
  return { reussi, curseur, comptes };
}

// --- Résumé ---

export function resumeMarkdown(comptes: Record<string, number>, statut: string): string {
  const routes = Object.entries(comptes).filter(([k]) => k.startsWith('route_')).sort();
  const autres = Object.entries(comptes).filter(([k]) => !k.startsWith('route_') && !k.startsWith('aujourdhui_')).sort();
  return [
    `## Passage en ombre : ${statut}`,
    '',
    '| Route | Décisions | Aujourd\'hui |',
    '| --- | ---: | ---: |',
    ...routes.map(([k, n]) => `| ${k.slice(6)} | ${n} | ${comptes[`aujourdhui_${k.slice(6)}`] ?? 0} |`),
    '',
    '| Compte | Valeur |',
    '| --- | ---: |',
    ...autres.map(([k, n]) => `| ${k} | ${n} |`),
    '',
  ].join('\n');
}

// --- Branchements réels ---

function stockageReel(db: Db): Stockage {
  return {
    async dernierMessageDecide(filId) {
      return (await etatDuFil(db, filId))?.dernierMessage ?? null;
    },
    async autreCasSurCommande(filId, numero, depuis) {
      const lignes = await db.select({ id: decisions.id }).from(decisions)
        .where(and(eq(decisions.numeroRetenu, numero), ne(decisions.filId, filId), gt(decisions.decideLe, depuis))).limit(1);
      return lignes.length > 0;
    },
    // Lecture groupée puis upsert groupé : store/db.ts observe une commande à la fois, trop lent pour ≈ 3 700 commandes.
    // La fusion est celle de store/db.ts (fusionnerObservation).
    async observer(vues, instant) {
      const paires = new Map<string, PaireObservation>();
      for (let i = 0; i < vues.length; i += 500) {
        const lot = vues.slice(i, i + 500);
        const anciennes = await db.select().from(observationsColis).where(inArray(observationsColis.commande, lot.map((v) => v.commande)));
        const parCommande = new Map<string, Observation>(anciennes.map((o) => [o.commande, o]));
        const nouvelles = lot.map((v) => {
          const ancienne = parCommande.get(v.commande) ?? null;
          const nouvelle = fusionnerObservation(ancienne, v, instant);
          paires.set(v.commande, { ancienne, nouvelle });
          return nouvelle;
        });
        if (nouvelles.length === 0) continue;
        await db.insert(observationsColis).values(nouvelles).onConflictDoUpdate({
          target: observationsColis.commande,
          set: {
            etat: sqlBrut`excluded.etat`, colise: sqlBrut`excluded.colise`, premiereVue: sqlBrut`excluded.premiere_vue`,
            derniereVue: sqlBrut`excluded.derniere_vue`, etatDepuis: sqlBrut`excluded.etat_depuis`, coliseDepuis: sqlBrut`excluded.colise_depuis`,
          },
        });
      }
      return paires;
    },
    async enregistrer(d, etat) {
      await enregistrerDecision(db, d);
      await ecrireEtatFil(db, d.filId, etat, d.messageGmail);
    },
  };
}

async function sourcesReelles(c: Config): Promise<Sources> {
  const gmail = await accessToken(c.GOOGLE_REFRESH_TOKEN, c.GOOGLE_CLIENT_ID, c.GOOGLE_CLIENT_SECRET);
  const shopify = { handle: c.SHOPIFY_STORE_HANDLE, clientId: c.SHOPIFY_CLIENT_ID, clientSecret: c.SHOPIFY_CLIENT_SECRET, version: c.SHOPIFY_API_VERSION };
  const { jeton } = await obtenirJeton(shopify);
  const futurlog = { baseUrl: c.FUTURLOG_API_BASE_URL, merchantCode: c.FUTURLOG_MERCHANT_CODE, login: c.FUTURLOG_LOGIN, apiKey: c.FUTURLOG_API_KEY };
  const claude = createClient(c.ANTHROPIC_API_KEY);
  return {
    listerFils: (q) => listThreadIds(gmail, q),
    lireFil: (id) => getThread(gmail, id),
    lireExpeditions: (depuis) => lireExpeditions(futurlog, depuis),
    commandeParNom: (nom) => commandeParNom(shopify, jeton, nom),
    commandesDuClient: (email, maintenant) => commandesDuClient(shopify, jeton, email, maintenant),
    classifierA: (e) => classifieurA(claude, e),
    classifierB: (e) => classifieurB(claude, e),
  };
}

function ecrireResume(texte: string): void {
  const fichier = process.env.GITHUB_STEP_SUMMARY;
  if (!fichier) return;
  try {
    appendFileSync(fichier, `${texte}\n`);
  } catch {
    console.error('résumé GitHub non écrit');
  }
}

async function main(argv: string[]): Promise<number> {
  const maintenant = new Date();
  const config = lireConfig(process.env);
  const force = argv.includes('--force') || process.env.PASSAGE_FORCE === 'true';
  const passage = creneauParis(maintenant);
  if (passage === null && !force) {
    console.log('hors créneau (11 h et 16 h, heure de Paris, du lundi au vendredi) : aucun passage');
    return 0;
  }
  const base = ouvrir(config.DATABASE_URL);
  try {
    if (!(await verrouiller(base.sql))) {
      console.log('un autre passage tient le verrou : aucun passage');
      return 0;
    }
    try {
      if (await lireInterrupteur(base.db)) {
        console.log("interrupteur d'arrêt actif : aucun passage");
        ecrireResume("## Passage en ombre : interrupteur d'arrêt actif\n");
        return 0;
      }
      const passageId = await demarrerPassage(base.db);
      let comptes: Record<string, number> = {};
      try {
        const curseur = await lireCurseur(base.db, CLE_CURSEUR);
        const sources = await sourcesReelles(config);
        const bilan = await executerPassage(sources, stockageReel(base.db), {
          boite: config.SAV_MAILBOX, maintenant, curseur, passageId, passage, versionRouteur: versionDuRouteur(),
        });
        comptes = bilan.comptes;
        await clorePassage(base.db, passageId, bilan.reussi
          ? { statut: 'reussi', comptes, curseurs: { [CLE_CURSEUR]: bilan.curseur } }
          : { statut: 'echec', comptes, erreur: 'lecture_partielle' });
        console.log(`passage ${passageId} : ${bilan.reussi ? 'réussi' : 'en échec (lecture partielle, curseur inchangé)'}`);
        console.log(`comptes : ${JSON.stringify(comptes)}`);
        ecrireResume(resumeMarkdown(comptes, bilan.reussi ? 'réussi' : 'en échec, lecture partielle'));
        return bilan.reussi ? 0 : 1;
      } catch (e) {
        await clorePassage(base.db, passageId, { statut: 'echec', comptes, erreur: e });
        console.error(`passage ${passageId} en échec : ${erreurCourte(e)}`);
        ecrireResume(resumeMarkdown(comptes, `en échec (${erreurCourte(e)})`));
        return 1;
      }
    } finally {
      await deverrouiller(base.sql).catch(() => false);
    }
  } finally {
    await base.fermer();
  }
}

if (import.meta.main) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (e: unknown) => {
      // Message de nos propres erreurs (configuration) ou code court : jamais le texte d'une réponse d'API.
      console.error(`Erreur : ${e instanceof Error && e.message.startsWith('variables manquantes') ? e.message : erreurCourte(e)}`);
      process.exitCode = 1;
    },
  );
}

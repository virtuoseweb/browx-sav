// Ventes et produits de Mes chiffres : l'agrégat quotidien en base (store/ventes.ts, jobs/ventes.ts) est lu en premier par lib/ventes-agregees.ts ; les lectures
// directes de ce fichier (lireVentes, lireVentesComparees, lireProduitsComparees, bornées à BUDGET_VENTES_MS) ne servent plus que de REPLI, annoncé comme tel, tant que
// l'agrégat est vide ou incomplet.
//
// Lectures en direct de l'application (docs/application.md §3) : Gmail et Shopify lus côté serveur au moment de l'affichage, par les
// connecteurs de lecture du moteur (connectors/gmail.ts, shopify.ts), jamais un module qui écrit. Mode « métadonnées seules » : rien de ce
// qui est lu n'est écrit en base ; le texte des messages ne vit que le temps du rendu. Futurlog ne se lit plus en direct (GetShipments :
// 5 à 20 s) : l'état vu par le passage est lu en base (store/etats-futurlog.ts, lot L3).
//
// Sans ses variables, une source est « indisponible » (non_configure) sans aucun appel : c'est l'état réel affiché, pas un faux.
// Chaque lecture est bornée (DELAI_LECTURE_MS) : les réessais des connecteurs (jusqu'à une minute sur un quota Gmail) ne tiennent pas
// une page ouverte ; au-delà, « indisponible » (delai). Pas de `server-only` ici : le fichier est testé par node --test
// (lib/lecture-directe.spec.ts) ; seules les pages, composants serveur, l'importent.
import type { AvisAffiche } from './avis-pieces.ts';
import { commandePourDocument, notesDeCommande } from '../../connectors/shopify-facture.ts';
import type { NotesCommande } from '../../connectors/shopify-facture.ts';
import type { CommandeDocument } from '../../core/facture.ts';
import { ErreurGmail, echangerJeton, getAttachment, getThread } from '../../connectors/gmail.ts';
import type { FilGmail, MessageGmail } from '../../connectors/gmail.ts';
import {
  ErreurAuthShopify, ErreurQuotaShopify, ErreurShopify, NUMEROS_MAX, porteeLecture, PLAFOND_COUT, TAILLE_SEGMENT_MAX, clientParId, clientsDesCommandes, clientsParIds, commandesDepuis, commandesDuClient, compterCommandes,
  compterPaniersAbandonnes, compterSegment, ficheDeCommande, historiqueClient, idDeCommande, livraisonDeCommande, lignesDePeriode, listerClients, membresDuSegment, montantsDeCommande, numeroCommandeValide, obtenirJeton, rechercheClients,
} from '../../connectors/shopify.ts';
import type {
  ClientShopify as ClientDuConnecteur, CommandeLegere, CommandeShopify, ConfigShopify, CoutRequete, DemandeSegment, FicheCommandeShopify, FiltresSegment, LivraisonShopify, MembreSegment, MontantsShopify, Segment,
} from '../../connectors/shopify.ts';
import { estFormulaire, parserFormulaire } from '../../eval/extract.ts';
import { nomPlausible, porteAccuse } from '../../jobs/entree.ts';
import { SAUTS_MAX, choisirChemin, cleCurseurs, memoireCurseurs, nombrePages, tailleDernierePage } from './pages-liste.ts';
import type { Memoire } from './pages-liste.ts';
import { comparerVentes, enCentimes, evolutionProduits, panierMoyen, produitsVendus, ventes } from './business.ts';
import type { ComparaisonVentes, EvolutionProduit, ProduitVendu, Ventes } from './business.ts';
import { and, asc, eq, gte, inArray } from 'drizzle-orm';
import type { Db } from '../../store/db.ts';
import { filsNonLusEnBase, garderFils, lireFilsGardes, marquerLusEnBase } from '../../store/fils-gardes.ts';
import { marquerFilsLus } from '../../connectors/gmail-lu.ts';
import { filsAbandonnes, noterAbandon, noterEchec, noterReussite, prochainPassage } from '../../store/reprises-api.ts';
import type { FilGarde } from '../../store/fils-gardes.ts';
import { etatsFuturlog, observationsColis } from '../../store/schema.ts';
import type { ExpeditionGardee } from '../../store/schema.ts';
import { hacherDemandeur } from '../../store/db.ts';
import { numeroDeRecherche } from '../../store/vue-client.ts';
import { nomLuDansUnMessage } from './nom-affiche.ts';

export const DELAI_LECTURE_MS = 8_000;
export const FILS_MAX = 10; // fils Gmail lus pour un dossier
export const COMMANDES_MAX = 5; // commandes citées lues dans Shopify pour une fiche client

type Env = Record<string, string | undefined>;

// `statut` : statut HTTP d'une erreur Gmail (ErreurGmail), seulement quand il existe ; un 404 (fil supprimé) se reconnaît ainsi, jamais par son code
// texte (lot L14, contre-revue : un fil frère supprimé n'est pas une panne, application/lib/envoi-manuel.ts).
export type Indisponible = { etat: 'indisponible'; raison: 'non_configure' | 'delai' | 'refus' | 'erreur' | 'quota'; code: string | null; statut?: number };
export type Lecture<T> = { etat: 'ok'; valeur: T } | Indisponible;

export interface Options {
  delaiMs?: number;
  fetch?: typeof fetch; // Shopify : injectable (tests) ; Gmail lit le fetch global
  maintenant?: () => number; // horloge du cache des jetons (tests), millisecondes
}

// ---------- cache des jetons d'accès ----------
// Un échange de jeton coûte 0,3 à 0,5 s : sans cache, chaque affichage le paie. Le jeton vit dans la mémoire du processus seulement,
// jamais sur disque ni en base, jusqu'à son expiration moins une marge. Un refus d'authentification le vide (jeton révoqué ou secret
// changé) ; si le jeton venait du cache, la lecture est rejouée une fois avec un jeton neuf, pour qu'un jeton périmé ne coûte pas un affichage.
export const MARGE_JETON_MS = 120_000;

interface Entree { jeton: string; expireLe: number }
// Gardés sur globalThis, comme la connexion à la base (lib/base.ts) : Next peut charger ce module dans plusieurs bundles serveur (pages,
// actions), chacun avec sa copie, et un cache par copie referait un échange par bundle (mesuré : 2 échanges au lieu de 1).
const etat = globalThis as typeof globalThis & { __jetonsLectureDirecte?: { jetons: Map<string, Entree>; echanges: Map<string, Promise<Entree>> } };
const { jetons, echanges } = (etat.__jetonsLectureDirecte ??= { jetons: new Map(), echanges: new Map() }); // echanges : deux affichages simultanés n'en font qu'un

// Vide le cache (refus d'authentification, tests).
export function viderJetons(): void {
  jetons.clear();
  echanges.clear();
}

async function avecJeton<T>(
  cle: string, echanger: (maintenant: number) => Promise<Entree>, utiliser: (jeton: string) => Promise<T>, estRefus: (e: unknown) => boolean, horloge: () => number,
): Promise<T> {
  const frais = async (): Promise<Entree> => {
    const enCours = echanges.get(cle);
    if (enCours) return enCours;
    const p = echanger(horloge()).then((e) => {
      jetons.set(cle, e);
      return e;
    }).finally(() => echanges.delete(cle));
    echanges.set(cle, p);
    return p;
  };
  const gardee = jetons.get(cle);
  const duCache = gardee !== undefined && gardee.expireLe - MARGE_JETON_MS > horloge();
  // Un échange refusé ou en échec ne laisse rien en cache : il n'y a rien à vider.
  const entree = duCache ? gardee : await frais();
  try {
    return await utiliser(entree.jeton);
  } catch (e) {
    if (!estRefus(e)) throw e;
    jetons.delete(cle);
    if (!duCache) throw e;
    try {
      return await utiliser((await frais()).jeton);
    } catch (e2) {
      if (estRefus(e2)) jetons.delete(cle);
      throw e2;
    }
  }
}

// Le jeton n'est mis en cause que par un 401 ou un 403 de Shopify, pas par un ACCESS_DENIED GraphQL en HTTP 200 (un champ non accordé :
// le jeton est bon, le vider referait un échange à chaque affichage). Gmail : un 401 seul ; 400 et 403 d'un fil ne disent rien du jeton
// (l'échange, lui, ne passe pas par ce test).
const refusShopify = (e: unknown): boolean => e instanceof ErreurAuthShopify && (e.statut === 401 || e.statut === 403);
const refusGmail = (e: unknown): boolean => e instanceof ErreurGmail && e.statut === 401;

const avecJetonShopify = <T>(config: ConfigShopify, o: Options, utiliser: (jeton: string) => Promise<T>): Promise<T> =>
  avecJeton(`shopify:${config.handle}:${config.clientId}`, async (now) => {
    const j = await obtenirJeton(config, now);
    return { jeton: j.jeton, expireLe: j.expireLe };
  }, utiliser, refusShopify, o.maintenant ?? Date.now);

export const avecJetonGmail = <T>(acces: { refreshToken: string; clientId: string; clientSecret: string }, o: Options, utiliser: (jeton: string) => Promise<T>): Promise<T> =>
  avecJeton(`gmail:${acces.clientId}`, async (now) => {
    const j = await echangerJeton(acces.refreshToken, acces.clientId, acces.clientSecret);
    // Durée absente : pas de cache (expireLe déjà dans la marge), un échange par affichage comme avant.
    return { jeton: j.jeton, expireLe: j.expiresIn === null ? now : now + j.expiresIn * 1000 };
  }, utiliser, refusGmail, o.maintenant ?? Date.now);

// Une valeur absente, vide ou encore au modèle de .env.example (« REMPLACER_… ») : non configurée.
const valeur = (env: Env, nom: string): string | null => {
  const v = env[nom]?.trim() ?? '';
  return v === '' || v.startsWith('REMPLACER_') ? null : v;
};

function toutes<K extends string>(env: Env, noms: readonly K[]): Record<K, string> | null {
  const r = {} as Record<K, string>;
  for (const n of noms) {
    const v = valeur(env, n);
    if (v === null) return null;
    r[n] = v;
  }
  return r;
}

export function configShopify(env: Env, f?: typeof fetch): ConfigShopify | null {
  const v = toutes(env, ['SHOPIFY_STORE_HANDLE', 'SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET', 'SHOPIFY_API_VERSION'] as const);
  return v && { handle: v.SHOPIFY_STORE_HANDLE, clientId: v.SHOPIFY_CLIENT_ID, clientSecret: v.SHOPIFY_CLIENT_SECRET, version: v.SHOPIFY_API_VERSION, fetch: f };
}

export function accesGmail(env: Env): { refreshToken: string; clientId: string; clientSecret: string } | null {
  const v = toutes(env, ['GOOGLE_REFRESH_TOKEN', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'] as const);
  return v && { refreshToken: v.GOOGLE_REFRESH_TOKEN, clientId: v.GOOGLE_CLIENT_ID, clientSecret: v.GOOGLE_CLIENT_SECRET };
}

// Boîte SAV (adresse de l'expéditeur : celle du jeton Gmail), nécessaire à l'envoi manuel ; absente ou au modèle : null.
export const boiteSav = (env: Env): string | null => valeur(env, 'SAV_MAILBOX');

const nonConfigure: Indisponible = { etat: 'indisponible', raison: 'non_configure', code: null };

// Lecture bornée ; une erreur devient « indisponible » avec le code court sûr du connecteur (jamais un message ni un texte libre).
// Au délai, la lecture est ANNULÉE (signal transmis par porteeLecture aux requêtes et aux attentes de réessai du connecteur Shopify) :
// une lecture abandonnée ne continue pas à vider le quota de la page suivante. Quota Shopify (THROTTLED) : raison « quota ».
export async function borner<T>(lire: () => Promise<T>, delaiMs: number): Promise<Lecture<T>> {
  let minuteur: ReturnType<typeof setTimeout> | undefined;
  const controleur = new AbortController();
  const delai = new Promise<Indisponible>((r) => {
    minuteur = setTimeout(() => {
      controleur.abort();
      r({ etat: 'indisponible', raison: 'delai', code: null });
    }, delaiMs);
  });
  try {
    const lecture = porteeLecture.run({ signal: controleur.signal, echeance: Date.now() + delaiMs }, lire);
    lecture.catch(() => {}); // lecture annulée qui échoue après le délai : plus attendue, pas de rejet non traité
    return await Promise.race([lecture.then((v): Lecture<T> => ({ etat: 'ok', valeur: v })), delai]);
  } catch (e) {
    const refus = e instanceof ErreurAuthShopify || (e instanceof ErreurGmail && (e.statut === 400 || e.statut === 401 || e.statut === 403));
    const code = e instanceof ErreurShopify || e instanceof ErreurGmail ? e.code : null;
    const raison = refus ? 'refus' : e instanceof ErreurQuotaShopify ? 'quota' : 'erreur';
    return { etat: 'indisponible', raison, code, ...(e instanceof ErreurGmail ? { statut: e.statut } : {}) };
  } finally {
    clearTimeout(minuteur);
  }
}

// ---------- Gmail : messages des fils d'un dossier ----------

export interface MessageAffiche {
  id: string;
  date: number;
  de: string; // nom affiché, sinon l'adresse
  adresse: string;
  objet: string;
  texte: string; // texte brut, affiché comme texte (jamais interprété en HTML)
  brouillon: boolean;
  automatique?: boolean; // réponse automatique ou accusé de réception (jobs/entree.ts porteAccuse), d'où qu'il vienne ; absent sinon
  piecesJointes: boolean;
  // Description des pièces (nom, type, taille : jamais leur contenu), pour la liste sous le message. Donnée non fiable, jamais transmise à l'IA.
  pieces?: PieceAffichee[];
  // Noms de fichier des pièces (bruts et assainis), en mémoire seulement : retirés du texte transmis à l'IA (lire_fil, retirerNomsDePieces).
  nomsPieces?: string[];
}
export interface PieceAffichee { cle: string; nom: string; type: string; taille: number | null; telechargeable: boolean; enLigne: boolean; emailJoint: boolean; avis?: AvisAffiche | null }
export interface FilAffiche { id: string; messages: MessageAffiche[] }
export interface FilsAffiches {
  fils: FilAffiche[];
  manquants: { id: string; code: string | null }[]; // fils illisibles (supprimés, erreur) : signalés à l'unité, les autres restent affichés
  nonLus: number; // fils au-delà de FILS_MAX, non lus
}

// Auteur d'un message, tel qu'affiché. Message du formulaire de contact Shopify : l'expéditeur Gmail est la boutique, la cliente est dans le champ
// « Nom » et dans Reply-To ; son nom et son adresse remplacent ceux de la boutique (sinon la demande n'a aucun nom et n'est pas reconnue comme la sienne).
// Sans nom lisible, `de` garde l'adresse (les détails techniques) ; l'équipe ne la voit jamais comme un nom (lib/demandes.ts nomCourt).
export function auteurAffiche(m: MessageGmail): { de: string; adresse: string } {
  if (estFormulaire(m) && m.repondreA !== null) {
    const nom = nomPlausible(parserFormulaire(m.texte)?.nom) ?? nomPlausible(m.repondreA.nom);
    return { de: nom ?? m.repondreA.adresse, adresse: m.repondreA.adresse };
  }
  return { de: m.de.nom || m.de.adresse, adresse: m.de.adresse };
}

// Fil tel qu'affiché (texte brut, pièces décrites, jamais leur contenu).
export const filAffiche = (f: FilGmail): FilAffiche => ({
  id: f.id,
  messages: f.messages.map((m) => ({ ...auteurAffiche(m), id: m.id, date: m.date, objet: m.objet, texte: m.texte,
    brouillon: m.labelIds.includes('DRAFT'), ...(porteAccuse(m) ? { automatique: true } : {}), piecesJointes: m.piecesJointes, nomsPieces: m.nomsPieces ?? [],
    pieces: (m.pieces ?? []).map((q) => ({
      cle: q.cle, nom: q.nom, type: q.type, taille: q.taille, telechargeable: q.attachmentId !== null, enLigne: q.enLigne, emailJoint: q.emailJoint,
    })),
  })),
});

// Fils gardés en base (store/fils-gardes.ts, FILS-GARDES-1215) : la page lit d'abord la base, sans attendre Gmail. Un fil gardé depuis moins de
// FRAICHEUR_FIL_MS est montré tel quel ; plus ancien, il est montré aussi, et relu dans Gmail APRÈS la réponse (`differer`, `after` de Next) pour la vue
// suivante. Un fil absent de la base est lu dans Gmail tout de suite (comme avant) puis gardé.
export const FRAICHEUR_FIL_MS = 10 * 60_000;
export interface GardeFils { db: Pick<Db, 'select' | 'insert' | 'update'>; differer?: (tache: () => Promise<void>) => void }

// Le jeton d'abord : refusé, toute la source est indisponible. Puis chaque fil à part : un fil supprimé dans Gmail (404) ne masque pas
// les autres. Tous illisibles : indisponible, classé par borner sur la première erreur (une portée retirée reste un refus).
// `forcer` (bouton « Actualiser » d'un dossier) : chaque fil est relu dans Gmail tout de suite, la base ne sert qu'en repli si Gmail échoue.
export async function lireFils(env: Env, filIds: string[], o: Options & { garde?: GardeFils; forcer?: boolean } = {}): Promise<Lecture<FilsAffiches>> {
  const lus = filIds.slice(0, FILS_MAX);
  const g = o.garde;
  const gardes = g === undefined ? new Map<string, FilGarde>() : await lireFilsGardes(g.db, lus).catch(() => new Map<string, FilGarde>());
  const maintenant = Date.now();
  // Fil supprimé dans Gmail (reprise abandonnée, 404) : jamais redemandé ; dit « supprimée dans Gmail » (ConversationLue), sans nouvel essai.
  const supprimes = g === undefined ? new Set<string>() : await filsAbandonnes(g.db, lus.filter((id) => !gardes.has(id)));
  // ENVOI-VISIBLE-1228 (#19965, « impossible de voir la facture envoyée ») : une réponse partie depuis la lecture gardée ; le fil est relu tout de suite, sans quoi la
  // page montre jusqu'à dix minutes la conversation sans cette réponse ni sa pièce jointe.
  const aLire = (o.forcer === true ? lus : lus.filter((id) => gardes.get(id)?.depasse === true || !gardes.has(id))).filter((id) => !supprimes.has(id));
  const perimes = o.forcer === true ? [] : lus.filter((id) => { const x = gardes.get(id); return x !== undefined && x.depasse !== true && maintenant - x.luLe.getTime() > FRAICHEUR_FIL_MS; });
  const acces = accesGmail(env);
  if (g !== undefined && perimes.length > 0 && acces !== null) {
    const relire = async () => {
      const r = await borner(() => avecJetonGmail(acces, o, (token) => Promise.allSettled(perimes.map((id) => getThread(token, id)))), o.delaiMs ?? DELAI_LECTURE_MS);
      if (r.etat === 'ok') await garderFils(g.db, r.valeur.flatMap((x) => (x.status === 'fulfilled' ? [x.value] : [])));
    };
    (g.differer ?? ((t) => { void t().catch(() => {}); }))(relire);
  }
  const deBase = lus.flatMap((id) => { const x = gardes.get(id); return x === undefined ? [] : [filAffiche(x.fil)]; });
  const manquantsSupprimes = [...supprimes].map((id) => ({ id, code: 'notFound' as string | null }));
  if (aLire.length === 0) {
    if (deBase.length === 0 && supprimes.size > 0) return { etat: 'indisponible', raison: 'erreur', code: 'notFound', statut: 404 };
    return { etat: 'ok', valeur: { fils: deBase, manquants: manquantsSupprimes, nonLus: filIds.length - lus.length } };
  }
  if (acces === null) return deBase.length > 0 ? { etat: 'ok', valeur: { fils: deBase, manquants: aLire.map((id) => ({ id, code: null })), nonLus: filIds.length - lus.length } } : nonConfigure;
  const lecture = await borner(() => avecJetonGmail(acces, o, async (token) => {
    const resultats = await Promise.allSettled(aLire.map((id) => getThread(token, id)));
    const echecs = resultats.flatMap((r, i) => (r.status === 'rejected' ? [{ id: aLire[i]!, erreur: r.reason as unknown }] : []));
    if (deBase.length === 0 && echecs.length === aLire.length) throw echecs[0]!.erreur;
    const vivants = resultats.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    if (g !== undefined) await garderFils(g.db, vivants);
    const parId = new Map([...deBase.map((f) => [f.id, f] as const), ...vivants.map((f) => [f.id, filAffiche(f)] as const)]);
    return {
      fils: lus.flatMap((id) => { const f = parId.get(id); return f === undefined ? [] : [f]; }),
      // Code court sûr du connecteur seulement, jamais le message de l'erreur.
      manquants: echecs.map(({ id, erreur }) => ({ id, code: erreur instanceof ErreurGmail ? (erreur.statut === 404 ? 'notFound' : erreur.code) : null })),
      nonLus: filIds.length - lus.length,
    };
  }), o.delaiMs ?? DELAI_LECTURE_MS);
  // Reprises (REPRISES-API-1215) : un fil que Gmail n'a pas rendu est noté, avec son prochain essai (la collecte suivante le relit) ; un fil lu ferme
  // sa reprise. Après la réponse (`differer`) : la page n'attend pas cette écriture.
  if (g !== undefined) {
    const prochainEssai = prochainPassage(new Date());
    const enEchec = lecture.etat === 'ok' ? lecture.valeur.manquants : aLire.map((id) => ({ id, code: lecture.etat !== 'indisponible' ? null : lecture.statut === 404 ? 'notFound' : lecture.code }));
    const lusOk = lecture.etat === 'ok' ? lecture.valeur.fils.map((f) => f.id).filter((id) => aLire.includes(id)) : [];
    (g.differer ?? ((t) => { void t().catch(() => {}); }))(async () => {
      // Supprimé dans Gmail (404) : abandon, jamais réessayé ; toute autre panne : réessai à la collecte suivante.
      for (const m of enEchec) {
        if (m.code === 'notFound') await noterAbandon(g.db, { source: 'gmail', operation: 'lecture', objet: m.id, code: m.code });
        else await noterEchec(g.db, { source: 'gmail', operation: 'lecture', objet: m.id, code: m.code, prochainEssai });
      }
      await noterReussite(g.db, 'gmail', 'lecture', lusOk);
    });
  }
  // Gmail en panne alors qu'une partie est gardée : la base est montrée, le reste signalé manquant.
  if (lecture.etat !== 'ok' && deBase.length > 0) return { etat: 'ok', valeur: { fils: deBase, manquants: aLire.map((id) => ({ id, code: null })), nonLus: filIds.length - lus.length } };
  return lecture;
}

// Dernier recours de la cascade du nom (lib/nom-affiche.ts) : nom lu dans le dernier message de la cliente de chaque fil (champ « Nom » du
// formulaire, sinon nom de l'expéditeur ; auteurAffiche), pour les seules lignes qu'aucune source Shopify n'a nommées. Un message ne compte que si
// son adresse a l'empreinte de la cliente (une collègue en copie ne la nomme pas). Au plus NOMS_FILS_MAX fils, par paquets de NOMS_FILS_PAQUET
// (quota Gmail) ; un fil illisible reste sans nom, les autres sont rendus. Le nom ne vit que le temps du rendu.
export const NOMS_FILS_MAX = 30;
const NOMS_FILS_PAQUET = 6;
export function nomDeLaClienteDansLeFil(fil: FilGmail, empreinte: string): string | null {
  const siens = fil.messages.filter((m) => !m.labelIds.includes('DRAFT')).map((m) => ({ ...auteurAffiche(m), date: m.date }))
    .filter((m) => hacherDemandeur(m.adresse) === empreinte).sort((a, b) => b.date - a.date);
  for (const m of siens) {
    const n = nomLuDansUnMessage(m.de);
    if (n !== null) return n;
  }
  return null;
}
export async function lireNomsDesFils(env: Env, fils: { filId: string; empreinte: string }[], o: Options = {}): Promise<Lecture<Record<string, string>>> {
  const acces = accesGmail(env);
  if (acces === null) return nonConfigure;
  const lus = fils.slice(0, NOMS_FILS_MAX);
  if (lus.length === 0) return { etat: 'ok', valeur: {} };
  return borner(() => avecJetonGmail(acces, o, async (token) => {
    const noms: Record<string, string> = {};
    for (let i = 0; i < lus.length; i += NOMS_FILS_PAQUET) {
      const paquet = lus.slice(i, i + NOMS_FILS_PAQUET);
      const r = await Promise.allSettled(paquet.map((f) => getThread(token, f.filId)));
      r.forEach((x, j) => {
        const f = paquet[j]!;
        if (x.status !== 'fulfilled' || noms[f.empreinte] !== undefined) return;
        const n = nomDeLaClienteDansLeFil(x.value, f.empreinte);
        if (n !== null) noms[f.empreinte] = n;
      });
    }
    return noms;
  }), o.delaiMs ?? DELAI_LECTURE_MS);
}

// Fil brut (en-têtes, Message-ID, Reply-To compris) pour les contrôles de l'envoi manuel (jobs/envoi-manuel.ts) : lecture seule, rien n'est gardé.
// Lecture bornée comme les autres (jeton refusé ou fil illisible : indisponible, jamais un message d'erreur).
export async function lireFilBrut(env: Env, filId: string, o: Options = {}): Promise<Lecture<FilGmail>> {
  const acces = accesGmail(env);
  if (acces === null) return nonConfigure;
  return borner(() => avecJetonGmail(acces, o, (token) => getThread(token, filId)), o.delaiMs ?? DELAI_LECTURE_MS);
}

export const DELAI_PIECE_MS = 45_000; // 25 Mo en base64 : plus long qu'une lecture de fil

// Contenu d'une pièce (users.messages.attachments.get), lecture seule. Les identifiants viennent d'une lecture du fil par le serveur (route-piece.ts).
// Trop grande : indisponible, statut 413, code 'trop_grande'. Rien du contenu n'est gardé ni journalisé.
export async function lirePieceGmail(env: Env, messageId: string, attachmentId: string, max: number, o: Options = {}): Promise<Lecture<Uint8Array>> {
  const acces = accesGmail(env);
  if (acces === null) return nonConfigure;
  return borner(() => avecJetonGmail(acces, o, (token) => getAttachment(token, messageId, attachmentId, max)), o.delaiMs ?? DELAI_PIECE_MS);
}

// ---------- Shopify : fiche client et fiche commande ----------

// Commande telle qu'affichée : sans l'adresse e-mail (la vue n'en a pas besoin, et le rendu n'en porte aucune).
export type CommandeAffichee = Omit<CommandeShopify, 'email'>;
const sansEmail = ({ email: _email, ...c }: CommandeShopify): CommandeAffichee => c;

export interface FicheAffichee {
  numero: string;
  commande: CommandeAffichee | null; // null : aucune commande Shopify de ce nom
  tags: string[];
  duClient: boolean; // l'adresse de la commande a l'empreinte du client (une commande citée peut être celle d'un autre)
}
export interface ClientShopify {
  fiches: FicheAffichee[];
  client: { id: string | null; nom: string | null; tags: string[]; commandes: number | null } | null; // client Shopify de la première commande du client (id : fiche /clients/shopify/<id>)
  historique: CommandeAffichee[] | null; // commandes des FENETRE_JOURS derniers jours de la même adresse ; null : aucune commande du client
}

export async function lireClientShopify(env: Env, empreinte: string, numeros: string[], maintenant: Date, o: Options = {}): Promise<Lecture<ClientShopify>> {
  const config = configShopify(env, o.fetch);
  if (config === null) return nonConfigure;
  return borner(() => avecJetonShopify(config, o, async (jeton) => {
    const lues = await Promise.all(numeros.slice(0, COMMANDES_MAX).map(async (n) => ({ n, f: await ficheDeCommande(config, jeton, n) })));
    // L'adresse lue dans Shopify ne sert qu'à comparer son empreinte et à lire l'historique ; elle ne sort pas de cette fonction.
    const duClient = (f: FicheCommandeShopify | null): boolean => f?.commande.email != null && hacherDemandeur(f.commande.email) === empreinte;
    const premiere = lues.find((l) => duClient(l.f))?.f ?? null;
    const historique = premiere === null ? null : (await commandesDuClient(config, jeton, premiere.commande.email!, maintenant)).map(sansEmail);
    return {
      fiches: lues.map(({ n, f }) => ({ numero: n, commande: f && sansEmail(f.commande), tags: f?.tags ?? [], duClient: duClient(f) })),
      client: premiere?.client ?? null,
      historique,
    };
  }), o.delaiMs ?? DELAI_LECTURE_MS);
}

export interface CommandeShopifyAffichee { commande: CommandeAffichee; tags: string[]; client: FicheCommandeShopify['client'] }

export async function lireCommandeShopify(env: Env, numero: string, o: Options = {}): Promise<Lecture<CommandeShopifyAffichee | null>> {
  const config = configShopify(env, o.fetch);
  if (config === null) return nonConfigure;
  return borner(() => avecJetonShopify(config, o, async (jeton) => {
    const f = await ficheDeCommande(config, jeton, numero);
    return f && { commande: sansEmail(f.commande), tags: f.tags, client: f.client };
  }), o.delaiMs ?? DELAI_LECTURE_MS);
}

// Lot D, REMBOURSEMENT-RELECTURE : montants d'une commande relus juste avant un geste sur une fiche de remboursement (connectors/shopify.ts
// montantsDeCommande, une requête). Rien n'est gardé ici : l'appelant ne garde que la somme remboursée relue, en centimes.
export async function lireMontantsShopify(env: Env, numero: string, o: Options = {}): Promise<Lecture<MontantsShopify | null>> {
  const config = configShopify(env, o.fetch);
  if (config === null) return nonConfigure;
  return borner(() => avecJetonShopify(config, o, (jeton) => montantsDeCommande(config, jeton, numero)), o.delaiMs ?? DELAI_LECTURE_MS);
}

// FACTURES-1219 : commande lue pour ses documents (facture, avoir…), fabriqués en mémoire et jamais gardés (connectors/shopify-facture.ts).
export async function lireCommandeDocument(env: Env, numero: string, o: Options = {}): Promise<Lecture<CommandeDocument | null>> {
  const config = configShopify(env, o.fetch);
  if (config === null) return nonConfigure;
  return borner(() => avecJetonShopify(config, o, (jeton) => commandePourDocument(config, jeton, numero)), o.delaiMs ?? DELAI_LECTURE_MS);
}

// NOTES-EQUIPE-1221 : note Shopify d'une commande et ses renvois, lus pour l'équipe seule, jamais gardés ni donnés à l'IA.
export async function lireNotesCommande(env: Env, numero: string, o: Options = {}): Promise<Lecture<NotesCommande | null>> {
  const config = configShopify(env, o.fetch);
  if (config === null) return nonConfigure;
  return borner(() => avecJetonShopify(config, o, (jeton) => notesDeCommande(config, jeton, numero)), o.delaiMs ?? DELAI_LECTURE_MS);
}

// Livraison et suivi d'une commande (adresses, mode, point relais, suivi des expéditions) : lus pour le rendu, jamais gardés ni écrits.
export async function lireIdCommandeShopify(env: Env, numero: string, o: Options = {}): Promise<Lecture<string | null>> {
  const config = configShopify(env, o.fetch);
  if (config === null) return nonConfigure;
  return borner(() => avecJetonShopify(config, o, (jeton) => idDeCommande(config, jeton, numero)), o.delaiMs ?? DELAI_LECTURE_MS);
}

export async function lireLivraisonShopify(env: Env, numero: string, o: Options = {}): Promise<Lecture<LivraisonShopify | null>> {
  const config = configShopify(env, o.fetch);
  if (config === null) return nonConfigure;
  return borner(() => avecJetonShopify(config, o, (jeton) => livraisonDeCommande(config, jeton, numero)), o.delaiMs ?? DELAI_LECTURE_MS);
}

// ---------- Shopify : clients (CRM de l'application, lot L7b) ----------
// Nom, adresse e-mail et téléphone ne sortent d'ici que pour le rendu de la page. Ce qui est joint à la base passe par l'empreinte
// (hacherDemandeur, même normalisation que le passage) ; l'adresse hachée n'est pas gardée.

export interface ClientAffiche {
  id: string;
  nom: string | null;
  empreinte: string | null; // de l'adresse du client Shopify : la jointure avec les dossiers
  commandes: number | null;
  depense: ClientDuConnecteur['depense'];
  tags: string[];
  creeLe: string | null;
  majLe: string | null;
  derniereCommande: ClientDuConnecteur['derniereCommande'];
}
const affiche = (c: ClientDuConnecteur): ClientAffiche => ({
  id: c.id, nom: c.nom, empreinte: c.email === null ? null : hacherDemandeur(c.email), commandes: c.commandes, depense: c.depense, tags: c.tags, creeLe: c.creeLe, majLe: c.majLe,
  derniereCommande: c.derniereCommande,
});

export interface PageClientsAffichee { clients: ClientAffiche[]; suivant: string | null }

// Liste des clients Shopify, du plus récemment modifié au plus ancien, par pages à curseur.
export async function lireClientsShopify(env: Env, apres: string | null, o: Options = {}): Promise<Lecture<PageClientsAffichee>> {
  const config = configShopify(env, o.fetch);
  if (config === null) return nonConfigure;
  return borner(() => avecJetonShopify(config, o, async (jeton) => {
    const p = await listerClients(config, jeton, { apres });
    return { clients: p.clients.map(affiche), suivant: p.suivant };
  }), o.delaiMs ?? DELAI_LECTURE_MS);
}

export interface FicheClientAffichee {
  client: ClientAffiche;
  emails: string[]; // rendus sur la fiche, jamais gardés
  telephone: string | null;
  empreintes: string[]; // une par adresse : dossiers de TOUTES ses adresses
  commandes: CommandeAffichee[];
  commandesNonLues: boolean; // plus anciennes que le plafond de lecture (COMMANDES_CLIENT_MAX)
  commandesHorsFenetre: number; // comptées par Shopify sur le client mais absentes de la lecture (read_all_orders est accordée : l'écart devrait rester nul)
}

export async function lireFicheClient(env: Env, id: string, o: Options = {}): Promise<Lecture<FicheClientAffichee | null>> {
  const config = configShopify(env, o.fetch);
  if (config === null) return nonConfigure;
  return borner(() => avecJetonShopify(config, o, async (jeton) => {
    const f = await clientParId(config, jeton, id);
    if (f === null) return null;
    return {
      client: affiche(f.client), emails: f.emails, telephone: f.client.telephone,
      empreintes: [...new Set(f.emails.flatMap((e) => hacherDemandeur(e) ?? []))],
      commandes: f.commandes.map(sansEmail), commandesNonLues: f.commandesNonLues,
      commandesHorsFenetre: f.commandesNonLues ? 0 : Math.max(0, (f.client.commandes ?? 0) - f.commandes.length),
    };
  }), o.delaiMs ?? DELAI_LECTURE_MS);
}


export interface NomDeClient { id: string | null; nom: string | null }

// Nom du client Shopify de chaque empreinte de la base, retrouvé par les commandes que ses dossiers citent (une requête pour la page).
// Le nom n'est rendu que si l'empreinte de l'adresse de la commande est celle du client : une commande citée peut être celle d'un autre.
// Au plus NUMEROS_MAX numéros par page (un tour par rang) : au-delà, les derniers clients restent sans nom, sans autre indication.
// Un n° cité qui n'est pas une commande Shopify ('#', n° d'un autre système) est écarté, il ne fait pas échouer la page.
export async function lireNomsClients(env: Env, citations: { empreinte: string; numeros: string[] }[], o: Options = {}): Promise<Lecture<Record<string, NomDeClient>>> {
  const config = configShopify(env, o.fetch);
  if (config === null) return nonConfigure;
  const clients = citations.map((c) => ({ empreinte: c.empreinte, numeros: c.numeros.flatMap((n) => numeroCommandeValide(n) ?? []) }));
  // Un tour par rang : la première commande de chaque client, puis la deuxième, jusqu'à NUMEROS_MAX numéros distincts.
  const voulus = new Set<string>();
  for (let rang = 0; voulus.size < NUMEROS_MAX && clients.some((c) => rang < c.numeros.length); rang++) {
    for (const c of clients) if (rang < c.numeros.length && voulus.size < NUMEROS_MAX) voulus.add(c.numeros[rang]!);
  }
  if (voulus.size === 0) return { etat: 'ok', valeur: {} };
  return borner(() => avecJetonShopify(config, o, async (jeton) => {
    const trouves = await clientsDesCommandes(config, jeton, [...voulus]);
    const noms: Record<string, NomDeClient> = {};
    for (const t of trouves) {
      if (t.email === null) continue;
      const hache = hacherDemandeur(t.email);
      if (hache === null || noms[hache] !== undefined) continue;
      if (clients.some((c) => c.empreinte === hache && c.numeros.includes(t.numero))) noms[hache] = { id: t.clientId, nom: t.nom };
    }
    return noms;
  }), o.delaiMs ?? DELAI_LECTURE_MS);
}

// Résultat de recherche : nom et identifiant seulement (ni adresse, ni téléphone, ni la saisie).
export interface ClientTrouve { id: string; nom: string | null; commandes: number | null }
export const TROUVES_MAX = 8;

// Recherche d'un client Shopify par nom, adresse e-mail, téléphone ou n° de commande. La saisie ne sert que de variable GraphQL :
// jamais dans une URL, jamais rendue, jamais journalisée.
export async function rechercherClientsShopify(env: Env, saisie: string, o: Options = {}): Promise<Lecture<ClientTrouve[]>> {
  const config = configShopify(env, o.fetch);
  if (config === null) return nonConfigure;
  // Dix chiffres sans « # » : un téléphone, pas un n° de commande.
  const numero = /^\s*#/.test(saisie) || !/\d{9}/.test(saisie) ? numeroDeRecherche(saisie) : null;
  const recherche = numero === null ? rechercheClients(saisie) : null;
  if (numero === null && recherche === null) return { etat: 'ok', valeur: [] };
  return borner(() => avecJetonShopify(config, o, async (jeton) => {
    if (numero !== null) {
      const vus = new Map<string, ClientTrouve>();
      for (const t of await clientsDesCommandes(config, jeton, [numero])) if (t.clientId !== null && !vus.has(t.clientId)) vus.set(t.clientId, { id: t.clientId, nom: t.nom, commandes: null });
      return [...vus.values()];
    }
    return (await listerClients(config, jeton, { recherche })).clients.slice(0, TROUVES_MAX).map((c) => ({ id: c.id, nom: c.nom, commandes: c.commandes }));
  }), o.delaiMs ?? DELAI_LECTURE_MS);
}

// ---------- Shopify : CRM business (lot L17) ----------
// Segments, compteurs, fiche enrichie et ventes de 30 jours, lus en direct (customerSegmentMembers, orders légères). Nom et adresse ne
// servent qu'au rendu et à l'empreinte de jointure, comme la liste du lot L7b.

export interface LigneSegment {
  id: string;
  nom: string | null; // null : client supprimé ou sans nom (la ligne reste, avec ses chiffres de segment)
  empreinte: string | null;
  commandes: number | null;
  depense: { montant: string; devise: string } | null;
  panier: number | null; // centimes : dépensé ÷ commandes (approximation par client)
  derniereCommande: ClientDuConnecteur['derniereCommande'];
  creeLe: string | null;
}
export interface PageSegmentAffichee { total: number; lignes: LigneSegment[]; suivant: string | null }

function ligneDeMembre(m: MembreSegment, c: ClientDuConnecteur | undefined): LigneSegment {
  const depense = m.depense ?? c?.depense ?? null;
  const commandes = m.commandes ?? c?.commandes ?? null;
  return {
    id: m.id, nom: c?.nom ?? null, empreinte: c?.email ? hacherDemandeur(c.email) : null, commandes, depense,
    panier: panierMoyen(depense === null ? null : enCentimes(depense.montant), commandes),
    derniereCommande: c?.derniereCommande ?? null, creeLe: c?.creeLe ?? null,
  };
}

// Une page d'un segment : les membres (triés, avec le total exact) puis leurs fiches Customer en une requête (nom, adresse hachée,
// dernière commande). Deux requêtes par affichage.
export async function lireSegment(env: Env, d: DemandeSegment, o: Options = {}): Promise<Lecture<PageSegmentAffichee>> {
  const config = configShopify(env, o.fetch);
  if (config === null) return nonConfigure;
  return borner(() => avecJetonShopify(config, o, async (jeton) => {
    const p = await membresDuSegment(config, jeton, d);
    const fiches = await clientsParIds(config, jeton, p.membres.map((m) => m.id));
    return {
      total: p.total,
      suivant: p.suivant,
      lignes: p.membres.map((m) => ligneDeMembre(m, fiches.get(m.id))),
    };
  }), o.delaiMs ?? DELAI_LECTURE_MS);
}

export interface PageNumerotee extends PageSegmentAffichee {
  page: number; // page réellement lue (peut différer de la demandée : hors bornes, ou saut impossible)
  pages: number; // nombre de pages, calculé du total exact de cette lecture et de la taille
  taille: number;
  precedentePossible: boolean; // la page d'avant est atteignable (page 1, curseur en mémoire, ou parcours borné) : sinon « Précédente » est désactivée
  sautImpossible: boolean; // la page demandée est trop loin pour être ouverte sans parcours coûteux : la plus proche page connue est rendue
}
export interface DemandePage extends Omit<DemandeSegment, 'apres' | 'taille'> { taille: number; page: number; apres?: string | null }

// Une page numérotée d'un segment. Le curseur de la page vient, dans l'ordre : de l'adresse (`apres`), de la mémoire du processus, d'un
// parcours borné (SAUTS_MAX requêtes de membres sans fiches), ou du tri inversé pour la fin de liste (« Dernière »). Au-delà : saut impossible,
// la plus proche page connue est rendue. Les fiches (nom, adresse hachée) ne sont lues que pour la page rendue.
export async function lireSegmentPage(env: Env, d: DemandePage, o: Options & { memoire?: Memoire } = {}): Promise<Lecture<PageNumerotee>> {
  const config = configShopify(env, o.fetch);
  if (config === null) return nonConfigure;
  const memoire = o.memoire ?? memoireCurseurs;
  return borner(() => avecJetonShopify(config, o, async (jeton) => {
    const { page: demandee, apres: apresUrl, ...base } = d;
    const cle = cleCurseurs(base);
    // Un curseur (adresse ou mémoire) qui ne va pas avec la page demandée donne une page hors liste : on le jette et on relit sans lui.
    const lireUneFois = async (ignorerConnu: boolean): Promise<PageNumerotee> => {
    const apres = ignorerConnu ? null : apresUrl;
    const lireMembres = (inverse: boolean, curseur: string | null, taille: number) => membresDuSegment(config, jeton, { ...base, inverse, apres: curseur, taille });
    let page = demandee;
    let curseur: string | null = null;
    let inverse = d.inverse;
    let taille = d.taille;
    let ordreInverse = false;
    let sautImpossible = false;
    const depuisUrl = !ignorerConnu && page > 1 && apres != null;
    const connu = page === 1 || ignorerConnu ? undefined : apres ?? memoire.lire(cle, page) ?? undefined;
    if (page > 1 && connu === undefined) {
      const total = await compterSegment(config, jeton, base.segment, base.filtres);
      const pages = nombrePages(total, base.taille);
      const chemin = choisirChemin(page, pages, memoire.plusProche(cle, page), SAUTS_MAX);
      if (chemin.mode === 'impossible') {
        sautImpossible = true;
        page = chemin.page;
        curseur = chemin.curseur;
      } else if (chemin.mode === 'avant') {
        page = chemin.page;
        curseur = chemin.curseur;
        for (let i = 0; i < chemin.sauts; i++) {
          const saut = await lireMembres(d.inverse, curseur, base.taille);
          if (saut.suivant === null) break;
          curseur = saut.suivant;
          memoire.noter(cle, page - chemin.sauts + i + 1, curseur);
        }
      } else {
        // Depuis la fin : la dernière page est un reste (tri inversé), puis des pages pleines ; les lignes sont remises dans l'ordre plus bas.
        page = chemin.page;
        ordreInverse = true;
        inverse = !d.inverse;
        taille = pages === chemin.page ? tailleDernierePage(total, base.taille) : base.taille;
        let reste = tailleDernierePage(total, base.taille);
        for (let i = 0; i < chemin.sauts; i++) {
          const saut = await lireMembres(inverse, curseur, reste);
          if (saut.suivant === null) break;
          curseur = saut.suivant;
          reste = base.taille;
        }
      }
    } else if (connu !== undefined) {
      curseur = connu;
    }
    const p = await lireMembres(inverse, curseur, taille);
    // Un curseur d'adresse n'est jamais mémorisé, ni celui qu'il ouvre : la mémoire est partagée et rien ne prouve qu'il va avec cette page.
    if (!depuisUrl && page > 1 && curseur !== null && !ordreInverse) memoire.noter(cle, page, curseur);
    if (!depuisUrl && !ordreInverse && p.suivant !== null) memoire.noter(cle, page + 1, p.suivant);
    const membres = ordreInverse ? [...p.membres].reverse() : p.membres;
    const fiches = await clientsParIds(config, jeton, membres.map((m) => m.id));
    const pages = nombrePages(p.total, base.taille);
    const avant = page - 1;
    return {
      total: p.total,
      suivant: ordreInverse ? null : p.suivant,
      page,
      pages,
      taille: base.taille,
      precedentePossible: avant <= 1 || memoire.lire(cle, avant) !== undefined || choisirChemin(avant, pages, memoire.plusProche(cle, avant), SAUTS_MAX).mode !== 'impossible',
      sautImpossible,
      lignes: membres.map((m) => ligneDeMembre(m, fiches.get(m.id))),
    };
    };
    const premiere = await lireUneFois(false);
    return premiere.page > premiere.pages && premiere.page > 1 ? lireUneFois(true) : premiere;
  }), o.delaiMs ?? DELAI_LECTURE_MS);
}

// Nombre exact de clients de chaque segment, une requête chacun : un compteur en échec vaut null (affiché « ? »), jamais 0. Tous en
// échec : la lecture est indisponible, classée sur la première erreur.
// Lecture Shopify quelconque d'un module (Marketing, lot M1) : configuration, jeton en cache et délai communs ; le module ne voit que la config et le jeton.
export async function lireAvecShopify<T>(env: Env, lire: (config: ConfigShopify, jeton: string) => Promise<T>, o: Options = {}): Promise<Lecture<T>> {
  const config = configShopify(env, o.fetch);
  if (config === null) return nonConfigure;
  return borner(() => avecJetonShopify(config, o, (jeton) => lire(config, jeton)), o.delaiMs ?? DELAI_LECTURE_MS);
}

export async function lireComptesSegments(env: Env, segments: readonly Segment[], o: Options = {}): Promise<Lecture<Partial<Record<Segment, number | null>>>> {
  const config = configShopify(env, o.fetch);
  if (config === null) return nonConfigure;
  return borner(() => avecJetonShopify(config, o, async (jeton) => {
    const r = await Promise.allSettled(segments.map((s) => compterSegment(config, jeton, s)));
    const premier = r.find((x) => x.status === 'rejected');
    if (segments.length > 0 && r.every((x) => x.status === 'rejected')) throw (premier as PromiseRejectedResult).reason;
    // Un refus d'authentification touche le jeton : il remonte, pour que le cache soit vidé et la lecture rejouée.
    if (premier && premier.reason instanceof ErreurAuthShopify && (premier.reason.statut === 401 || premier.reason.statut === 403)) throw premier.reason;
    return Object.fromEntries(segments.map((s, i) => [s, r[i]!.status === 'fulfilled' ? (r[i] as PromiseFulfilledResult<number>).value : null]));
  }), o.delaiMs ?? DELAI_LECTURE_MS);
}

export interface ActiviteClient {
  rfm: string | null;
  palier: string | null;
  commandes: CommandeLegere[]; // de la plus récente à la plus ancienne
  partiel: boolean;
  ventes: Ventes;
}

// Fiche enrichie : commandes légères du client (totalPriceSet) et segment RFM Shopify. null : aucun client de cet identifiant.
export async function lireActiviteClient(env: Env, id: string, o: Options = {}): Promise<Lecture<ActiviteClient | null>> {
  const config = configShopify(env, o.fetch);
  if (config === null) return nonConfigure;
  return borner(() => avecJetonShopify(config, o, async (jeton) => {
    const h = await historiqueClient(config, jeton, id);
    return h === null ? null : { ...h, ventes: ventes(h.commandes) };
  }), o.delaiMs ?? DELAI_LECTURE_MS);
}

export const JOURS_VENTES = 30;
export const BUDGET_VENTES_MS = 5_000; // sous DELAI_LECTURE_MS : au-delà, la somme s'arrête et se dit partielle
export const PAGES_VENTES_MAX = 40; // 250 commandes par page : 10 000 commandes

export interface VentesPeriode extends Ventes { jours: number; partiel: boolean }

// Ventes des JOURS_VENTES derniers jours : somme paginée des commandes, bornée en temps (budgetMs) et en pages. Borne atteinte :
// partiel, la somme lue est rendue telle quelle avec la mention.
export async function lireVentes(env: Env, maintenant: Date, o: Options & { budgetMs?: number } = {}): Promise<Lecture<VentesPeriode>> {
  const config = configShopify(env, o.fetch);
  if (config === null) return nonConfigure;
  const echeance = Date.now() + (o.budgetMs ?? BUDGET_VENTES_MS);
  return borner(() => avecJetonShopify(config, o, async (jeton) => {
    const depuis = new Date(maintenant.getTime() - JOURS_VENTES * 86_400_000);
    const r = await commandesDepuis(config, jeton, depuis, { pagesMax: PAGES_VENTES_MAX, continuer: () => Date.now() < echeance });
    return { ...ventes(r.commandes), jours: JOURS_VENTES, partiel: r.partiel };
  }), o.delaiMs ?? DELAI_LECTURE_MS);
}

export async function lireNombreCommandes(env: Env, o: Options = {}): Promise<Lecture<{ nombre: number; exact: boolean }>> {
  const config = configShopify(env, o.fetch);
  if (config === null) return nonConfigure;
  return borner(() => avecJetonShopify(config, o, (jeton) => compterCommandes(config, jeton)), o.delaiMs ?? DELAI_LECTURE_MS);
}

// ---------- lectures ajoutées pour les écrans de l'équipe (lot U2) : en direct, rien n'est écrit en base ----------
// Chacune est bornée (délai, pages) et dit « partiel » quand une borne est atteinte, « indisponible » en cas d'échec : jamais une valeur
// inventée ni une somme partielle donnée pour complète.

const JOUR_MS = 86_400_000;

export interface VentesComparees {
  courante: VentesPeriode; // [maintenant − 30 j, maintenant[
  precedente: VentesPeriode; // [maintenant − 60 j, maintenant − 30 j[ : les deux périodes ne se recouvrent pas
  comparaison: ComparaisonVentes | null; // null : une période partielle, deux devises ou un total illisible
}

// Ventes des 30 derniers jours et des 30 jours d'avant, bornées des deux côtés. Budget de temps commun aux deux lectures.
export async function lireVentesComparees(env: Env, maintenant: Date, o: Options & { budgetMs?: number } = {}): Promise<Lecture<VentesComparees>> {
  const config = configShopify(env, o.fetch);
  if (config === null) return nonConfigure;
  const echeance = Date.now() + (o.budgetMs ?? BUDGET_VENTES_MS);
  return borner(() => avecJetonShopify(config, o, async (jeton) => {
    const fin = maintenant.getTime();
    const lire = async (depuis: number, jusqua: number): Promise<VentesPeriode> => {
      const r = await commandesDepuis(config, jeton, new Date(depuis), { pagesMax: PAGES_VENTES_MAX, continuer: () => Date.now() < echeance, jusqua: new Date(jusqua) });
      return { ...ventes(r.commandes), jours: JOURS_VENTES, partiel: r.partiel };
    };
    const courante = await lire(fin - JOURS_VENTES * JOUR_MS, fin);
    const precedente = await lire(fin - 2 * JOURS_VENTES * JOUR_MS, fin - JOURS_VENTES * JOUR_MS);
    return { courante, precedente, comparaison: comparerVentes(courante, precedente) };
  }), o.delaiMs ?? DELAI_LECTURE_MS);
}

export const PRODUITS_AFFICHES = 10;
export interface ProduitsPeriode { produits: ProduitVendu[]; commandes: number; tronquees: number; partiel: boolean }
export interface CoutLecture { plafond: number; demandeMax: number | null; reelMax: number | null; disponibleMin: number | null; requetes: number }
export interface ProduitsComparees {
  courante: ProduitsPeriode;
  precedente: ProduitsPeriode;
  evolution: { monte: EvolutionProduit[]; baisse: EvolutionProduit[] } | null; // null : une période partielle, rien n'est comparé
  cout: CoutLecture | null; // mesuré sur extensions.cost de chaque requête ; null : lu dans l'agrégat quotidien (lib/ventes-agregees.ts), aucune requête Shopify
}

// Produits les plus vendus des 30 derniers jours et ce qui monte ou baisse contre les 30 jours d'avant (lignes de commande).
// `tronquees` : commandes de plus de LIGNES_PAR_COMMANDE lignes, dont les lignes en trop ne sont pas lues (le classement est alors un plancher).
export async function lireProduitsComparees(env: Env, maintenant: Date, o: Options & { budgetMs?: number } = {}): Promise<Lecture<ProduitsComparees>> {
  const config = configShopify(env, o.fetch);
  if (config === null) return nonConfigure;
  const echeance = Date.now() + (o.budgetMs ?? BUDGET_VENTES_MS);
  return borner(() => avecJetonShopify(config, o, async (jeton) => {
    const cout: CoutLecture = { plafond: PLAFOND_COUT, demandeMax: null, reelMax: null, disponibleMin: null, requetes: 0 };
    const mesurer = (c: CoutRequete): void => {
      cout.requetes++;
      const max = (a: number | null, b: number | null): number | null => (a === null ? b : b === null ? a : Math.max(a, b));
      cout.demandeMax = max(cout.demandeMax, c.demande);
      cout.reelMax = max(cout.reelMax, c.reel);
      if (c.disponible !== null) cout.disponibleMin = cout.disponibleMin === null ? c.disponible : Math.min(cout.disponibleMin, c.disponible);
    };
    const fin = maintenant.getTime();
    const lire = async (depuis: number, jusqua: number): Promise<{ brut: ProduitVendu[]; p: ProduitsPeriode }> => {
      const r = await lignesDePeriode(config, jeton, new Date(depuis), { pagesMax: PAGES_VENTES_MAX, continuer: () => Date.now() < echeance, jusqua: new Date(jusqua), cout: mesurer });
      const brut = produitsVendus(r.lignes);
      return { brut, p: { produits: brut.slice(0, PRODUITS_AFFICHES), commandes: r.commandes, tronquees: r.tronquees, partiel: r.partiel } };
    };
    const c = await lire(fin - JOURS_VENTES * JOUR_MS, fin);
    const p = await lire(fin - 2 * JOURS_VENTES * JOUR_MS, fin - JOURS_VENTES * JOUR_MS);
    const comparable = !c.p.partiel && !p.p.partiel;
    return { courante: c.p, precedente: p.p, evolution: comparable ? evolutionProduits(c.brut, p.brut) : null, cout };
  }), o.delaiMs ?? DELAI_LECTURE_MS);
}

export interface ConsentementSegment { total: number; abonnees: number; nonAbonnees: number }

// Clientes d'un groupe qui acceptent les e-mails marketing : deux comptes exacts du même segment (total, puis abonnées). Un des deux en
// échec : indisponible (jamais un compte seul présenté comme le tout) ; abonnées > total : réponse incohérente, erreur de forme.
export async function lireConsentementSegment(env: Env, segment: Segment, filtres: FiltresSegment = {}, o: Options = {}): Promise<Lecture<ConsentementSegment>> {
  const config = configShopify(env, o.fetch);
  if (config === null) return nonConfigure;
  return borner(() => avecJetonShopify(config, o, async (jeton) => {
    const { abonneesEmail: _ignore, ...base } = filtres;
    const [total, abonnees] = await Promise.all([compterSegment(config, jeton, segment, base), compterSegment(config, jeton, segment, { ...base, abonneesEmail: true })]);
    if (abonnees > total) throw new ErreurShopify(200, 'Shopify : réponse illisible (forme inattendue)', 'forme_inattendue');
    return { total, abonnees, nonAbonnees: total - abonnees };
  }), o.delaiMs ?? DELAI_LECTURE_MS);
}

// ---------- paniers abandonnés (Mes chiffres, proposition e-mail n° 9) : un compte seul, aucune liste ni donnée de cliente ----------
// abandonedCheckoutsCount sur les PANIERS_JOURS derniers jours (lecture « query », portée read_orders). `exact` faux : Shopify a plafonné le
// compte (precision AT_LEAST), l'écran dit « au moins ». Échec : indisponible, jamais un faux zéro.
export const PANIERS_JOURS = 30;
export interface PaniersAbandonnes { nombre: number; exact: boolean; jours: number }

export async function lirePaniersAbandonnes(env: Env, maintenant: Date, o: Options = {}): Promise<Lecture<PaniersAbandonnes>> {
  const config = configShopify(env, o.fetch);
  if (config === null) return nonConfigure;
  const depuis = new Date(maintenant.getTime() - PANIERS_JOURS * 86_400_000);
  return borner(() => avecJetonShopify(config, o, async (jeton) => ({ ...(await compterPaniersAbandonnes(config, jeton, { depuis })), jours: PANIERS_JOURS })), o.delaiMs ?? DELAI_LECTURE_MS);
}

// ---------- colis immobiles, toute la boutique (base : observations_colis et etats_futurlog, lecture seule) ----------
// Aucun nom ni adresse : des n° de commande, des états et des dates. États en route : 40 (expédié), 55 et 60 (suivi, immobilité du §3.1 de
// docs/flux-ou-est-mon-colis.md). Jours calendaires, ce que l'écran annonce (« depuis 5 jours ») ; le routeur compte en jours ouvrés pour ses
// décisions, ce décompte-ci n'en décide aucune. État 40 : depuis la date d'expédition la plus récente quand l'état Futurlog gardé la porte,
// sinon depuis la première vue de l'état (borne basse : le décompte peut sous-estimer, jamais sur-estimer).
// Une ligne d'observation que le passage ne revoit plus (commande sortie de la fenêtre de 60 jours) garde son dernier état pour toujours :
// seules les lignes revues dans les FRAICHEUR_OBSERVATION_JOURS derniers jours comptent, sinon des colis livrés depuis longtemps
// passeraient pour immobiles.

export const ETATS_EN_ROUTE = [40, 55, 60] as const;
export const SEUIL_IMMOBILE_JOURS = 5;
export const FRAICHEUR_OBSERVATION_JOURS = 3;
export const COLIS_LUS_MAX = 5_000;
export const COMMANDES_LISTEES_MAX = 20;
// Un colis à l'état 40 « Expédiée » passe normalement à 50, 55 ou 60 en un ou deux jours. Au-delà de 15 jours calendaires sans nouvelle étape,
// Futurlog ne met plus l'état à jour : « suivi interrompu », groupe à part, hors du compte des immobiles. Source : fenêtre R6 de
// docs/routage.md (commande expédiée depuis au plus 15 jours calendaires) et docs/flux-ou-est-mon-colis.md (fenêtre d'âge en jours calendaires). Strictement plus de 15 jours
// écoulés : un colis à 15 jours pile reste compté parmi les immobiles.
export const SEUIL_SUIVI_INTERROMPU_JOURS = 15;
// Enlèvement à l'entrepôt (code transporteur ENL_COL…) : aucun suivi transporteur (docs/capacites-sav.md), ce colis ne « bouge » jamais.
// Écarté d'après le code transporteur de ses colis, jamais d'après la forme du n° (#…BIS, une réexpédition Chronopost, est un vrai colis).
export const PREFIXE_ENLEVEMENT = 'ENL_';

export interface ColisEnRoute { commande: string; etat: number; etatDepuis: Date; derniereVue: Date; expeditions: ExpeditionGardee[] | null }

export function requeteColisEnRoute(db: Pick<Db, 'select'>, maintenant: Date) {
  const frais = new Date(maintenant.getTime() - FRAICHEUR_OBSERVATION_JOURS * JOUR_MS);
  return db.select({
    commande: observationsColis.commande, etat: observationsColis.etat, etatDepuis: observationsColis.etatDepuis, derniereVue: observationsColis.derniereVue, expeditions: etatsFuturlog.expeditions,
  }).from(observationsColis).leftJoin(etatsFuturlog, eq(etatsFuturlog.commande, observationsColis.commande))
    .where(and(inArray(observationsColis.etat, [...ETATS_EN_ROUTE]), gte(observationsColis.derniereVue, frais)))
    .orderBy(asc(observationsColis.etatDepuis), asc(observationsColis.commande)).limit(COLIS_LUS_MAX + 1);
}

export interface SuiviInterrompu {
  nombre: number; // colis à l'état 40 expédiés il y a plus de seuilJours sans nouvelle étape
  seuilJours: number;
  joursMax: number | null;
  commandes: string[]; // les plus anciens d'abord, COMMANDES_LISTEES_MAX au plus
}

export interface ColisImmobiles {
  nombre: number; // colis en route immobiles depuis seuilJours ou plus (hors enlèvements et hors suivi interrompu)
  seuilJours: number;
  enRoute: number; // colis en route revus récemment, immobiles ou non (hors enlèvements et hors suivi interrompu)
  enlevements: number; // enlèvements à l'entrepôt écartés (code ENL_, sans suivi), non listés
  suiviInterrompu: SuiviInterrompu;
  joursMax: number | null; // le plus ancien
  commandes: string[]; // les plus anciens d'abord, COMMANDES_LISTEES_MAX au plus
  derniereObservation: Date | null; // dernière vue du passage parmi les lignes lues : fraîcheur de la mesure
  partiel: boolean; // plus de COLIS_LUS_MAX lignes : les plus anciennes seulement
}

const jourCalendaire = (d: Date, maintenant: Date): number => Math.max(0, Math.floor((maintenant.getTime() - d.getTime()) / JOUR_MS));

// Tous les colis de l'entrée en ENL_* : un enlèvement. Entrée absente ou sans colis : jamais un enlèvement (rien ne le prouve).
export function estEnlevement(expeditions: ExpeditionGardee[] | null): boolean {
  const colis = (expeditions ?? []).flatMap((e) => e.colis);
  return colis.length > 0 && colis.every((c) => typeof c.transporteur === 'string' && c.transporteur.trim().toUpperCase().startsWith(PREFIXE_ENLEVEMENT));
}

export function colisImmobiles(lignes: ColisEnRoute[], maintenant: Date, seuilJours = SEUIL_IMMOBILE_JOURS): ColisImmobiles {
  const partiel = lignes.length > COLIS_LUS_MAX;
  const lues = partiel ? lignes.slice(0, COLIS_LUS_MAX) : lignes;
  const enlevements = lues.filter((l) => estEnlevement(l.expeditions)).length;
  const ages = lues.filter((l) => !estEnlevement(l.expeditions)).map((l) => {
    let depuis = l.etatDepuis;
    if (l.etat === 40 && l.expeditions !== null) {
      const dates = l.expeditions.flatMap((e) => e.colis.map((c) => (c.dateExpedition === null ? NaN : Date.parse(c.dateExpedition)))).filter((t) => !Number.isNaN(t));
      if (dates.length > 0) depuis = new Date(Math.max(...dates));
    }
    return { commande: l.commande, etat: l.etat, jours: jourCalendaire(depuis, maintenant) };
  });
  const plusAnciens = (a: { commande: string; jours: number }, b: { commande: string; jours: number }) => b.jours - a.jours || a.commande.localeCompare(b.commande);
  const interrompus = ages.filter((a) => a.etat === 40 && a.jours > SEUIL_SUIVI_INTERROMPU_JOURS).sort(plusAnciens);
  const suivis = ages.filter((a) => !(a.etat === 40 && a.jours > SEUIL_SUIVI_INTERROMPU_JOURS));
  const immobiles = suivis.filter((a) => a.jours >= seuilJours).sort(plusAnciens);
  return {
    nombre: immobiles.length, seuilJours, enRoute: suivis.length, enlevements,
    suiviInterrompu: { nombre: interrompus.length, seuilJours: SEUIL_SUIVI_INTERROMPU_JOURS, joursMax: interrompus[0]?.jours ?? null, commandes: interrompus.slice(0, COMMANDES_LISTEES_MAX).map((a) => a.commande) },
    joursMax: immobiles[0]?.jours ?? null,
    commandes: immobiles.slice(0, COMMANDES_LISTEES_MAX).map((a) => a.commande),
    derniereObservation: lues.length === 0 ? null : new Date(Math.max(...lues.map((l) => l.derniereVue.getTime()))), partiel,
  };
}

// Lecture bornée comme les autres : un échec de base devient « indisponible » (erreur, code null), jamais un zéro.
export async function lireColisImmobiles(db: Pick<Db, 'select'>, maintenant: Date, o: Options & { seuilJours?: number } = {}): Promise<Lecture<ColisImmobiles>> {
  return borner(async () => colisImmobiles(await requeteColisEnRoute(db, maintenant), maintenant, o.seuilJours), o.delaiMs ?? DELAI_LECTURE_MS);
}

// ---------- Shopify : noms des clients par identifiant (lot « identité de la cliente ») ----------

// Nom du client Shopify de chaque identifiant gardé par le passage (decisions.client_shopify_id), une requête pour toute la liste (par lots de
// TAILLE_SEGMENT_MAX). Un identifiant sans client (supprimé) est absent du résultat. Le nom ne vit que le temps du rendu.
export async function lireNomsParIds(env: Env, ids: string[], o: Options = {}): Promise<Lecture<Record<string, string | null>>> {
  const config = configShopify(env, o.fetch);
  if (config === null) return nonConfigure;
  const voulus = [...new Set(ids)];
  if (voulus.length === 0) return { etat: 'ok', valeur: {} };
  return borner(() => avecJetonShopify(config, o, async (jeton) => {
    const noms: Record<string, string | null> = {};
    for (let i = 0; i < voulus.length; i += TAILLE_SEGMENT_MAX) {
      for (const [id, c] of await clientsParIds(config, jeton, voulus.slice(i, i + TAILLE_SEGMENT_MAX))) noms[id] = c.nom;
    }
    return noms;
  }), o.delaiMs ?? DELAI_LECTURE_MS);
}

// Réunion du 21/12 : ouvrir une demande dans l'application marque ses conversations lues dans Gmail (connectors/gmail-lu.ts, portée gmail.modify), puis
// dans les fils gardés (la liste n'affiche plus « Non lu »). Seuls les fils gardés qui ont encore un message non lu sont touchés ; appelé APRÈS la
// réponse (`after` de Next) : la page n'attend jamais Gmail. Ne lève jamais : rend les fils marqués (vide si Gmail n'est pas configuré ou refuse).
export async function marquerDemandeLue(env: Env, db: Pick<Db, 'select' | 'execute'>, filIds: readonly string[], o: Options = {}): Promise<string[]> {
  try {
    const acces = accesGmail(env);
    if (acces === null) return [];
    const nonLus = await filsNonLusEnBase(db, filIds.slice(0, FILS_MAX));
    if (nonLus.length === 0) return [];
    const r = await borner(() => avecJetonGmail(acces, o, (token) => marquerFilsLus(token, nonLus)), o.delaiMs ?? DELAI_LECTURE_MS);
    if (r.etat !== 'ok') { console.error(`gmail_lu_echec ${r.raison} ${r.code ?? ''}`.trim()); return []; }
    for (const e of r.valeur.echecs) console.error(`gmail_lu_echec ${e.statut ?? ''} ${e.code ?? ''}`.trim());
    await marquerLusEnBase(db, r.valeur.lus);
    return r.valeur.lus;
  } catch {
    console.error('gmail_lu_echec');
    return [];
  }
}

// Lectures en direct de l'application (docs/application.md §3) : Gmail et Shopify lus côté serveur au moment de l'affichage, par les
// connecteurs de lecture du moteur (connectors/gmail.ts, shopify.ts), jamais un module qui écrit. Mode « métadonnées seules » : rien de ce
// qui est lu n'est écrit en base ; le texte des messages ne vit que le temps du rendu. Futurlog ne se lit plus en direct (GetShipments :
// 5 à 20 s) : l'état vu par le passage est lu en base (store/etats-futurlog.ts, lot L3).
//
// Sans ses variables, une source est « indisponible » (non_configure) sans aucun appel : c'est l'état réel affiché, pas un faux.
// Chaque lecture est bornée (DELAI_LECTURE_MS) : les réessais des connecteurs (jusqu'à une minute sur un quota Gmail) ne tiennent pas
// une page ouverte ; au-delà, « indisponible » (delai). Pas de `server-only` ici : le fichier est testé par node --test
// (lib/lecture-directe.spec.ts) ; seules les pages, composants serveur, l'importent.
import { ErreurGmail, echangerJeton, getThread } from '../../connectors/gmail.ts';
import type { FilGmail } from '../../connectors/gmail.ts';
import {
  ErreurAuthShopify, ErreurShopify, NUMEROS_MAX, clientParId, clientsDesCommandes, clientsParIds, commandesDepuis, commandesDuClient, compterCommandes, compterSegment,
  ficheDeCommande, historiqueClient, listerClients, membresDuSegment, numeroCommandeValide, obtenirJeton, rechercheClients,
} from '../../connectors/shopify.ts';
import type {
  ClientShopify as ClientDuConnecteur, CommandeLegere, CommandeShopify, ConfigShopify, DemandeSegment, FicheCommandeShopify, Segment,
} from '../../connectors/shopify.ts';
import { enCentimes, panierMoyen, ventes } from './business.ts';
import type { Ventes } from './business.ts';
import { hacherDemandeur } from '../../store/db.ts';
import { numeroDeRecherche } from '../../store/vue-client.ts';

export const DELAI_LECTURE_MS = 8_000;
export const FILS_MAX = 10; // fils Gmail lus pour un dossier
export const COMMANDES_MAX = 5; // commandes citées lues dans Shopify pour une fiche client

type Env = Record<string, string | undefined>;

// `statut` : statut HTTP d'une erreur Gmail (ErreurGmail), seulement quand il existe ; un 404 (fil supprimé) se reconnaît ainsi, jamais par son code
// texte (lot L14, contre-revue : un fil frère supprimé n'est pas une panne, application/lib/envoi-manuel.ts).
export type Indisponible = { etat: 'indisponible'; raison: 'non_configure' | 'delai' | 'refus' | 'erreur'; code: string | null; statut?: number };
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

const avecJetonGmail = <T>(acces: { refreshToken: string; clientId: string; clientSecret: string }, o: Options, utiliser: (jeton: string) => Promise<T>): Promise<T> =>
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
export async function borner<T>(lire: () => Promise<T>, delaiMs: number): Promise<Lecture<T>> {
  let minuteur: ReturnType<typeof setTimeout> | undefined;
  const delai = new Promise<Indisponible>((r) => {
    minuteur = setTimeout(() => r({ etat: 'indisponible', raison: 'delai', code: null }), delaiMs);
  });
  try {
    return await Promise.race([lire().then((v): Lecture<T> => ({ etat: 'ok', valeur: v })), delai]);
  } catch (e) {
    const refus = e instanceof ErreurAuthShopify || (e instanceof ErreurGmail && (e.statut === 400 || e.statut === 401 || e.statut === 403));
    const code = e instanceof ErreurShopify || e instanceof ErreurGmail ? e.code : null;
    return { etat: 'indisponible', raison: refus ? 'refus' : 'erreur', code, ...(e instanceof ErreurGmail ? { statut: e.statut } : {}) };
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
  piecesJointes: boolean;
}
export interface FilAffiche { id: string; messages: MessageAffiche[] }
export interface FilsAffiches {
  fils: FilAffiche[];
  manquants: { id: string; code: string | null }[]; // fils illisibles (supprimés, erreur) : signalés à l'unité, les autres restent affichés
  nonLus: number; // fils au-delà de FILS_MAX, non lus
}

// Le jeton d'abord : refusé, toute la source est indisponible. Puis chaque fil à part : un fil supprimé dans Gmail (404) ne masque pas
// les autres. Tous illisibles : indisponible, classé par borner sur la première erreur (une portée retirée reste un refus).
export async function lireFils(env: Env, filIds: string[], o: Options = {}): Promise<Lecture<FilsAffiches>> {
  const acces = accesGmail(env);
  if (acces === null) return nonConfigure;
  return borner(() => avecJetonGmail(acces, o, async (token) => {
    const lus = filIds.slice(0, FILS_MAX);
    const resultats = await Promise.allSettled(lus.map((id) => getThread(token, id)));
    const echecs = resultats.flatMap((r, i) => (r.status === 'rejected' ? [{ id: lus[i]!, erreur: r.reason as unknown }] : []));
    if (lus.length > 0 && echecs.length === lus.length) throw echecs[0]!.erreur;
    return {
      fils: resultats.flatMap((r) => (r.status === 'fulfilled' ? [{
        id: r.value.id,
        messages: r.value.messages.map((m) => ({
          id: m.id, date: m.date, de: m.de.nom || m.de.adresse, adresse: m.de.adresse, objet: m.objet, texte: m.texte,
          brouillon: m.labelIds.includes('DRAFT'), piecesJointes: m.piecesJointes,
        })),
      }] : [])),
      // Code court sûr du connecteur seulement, jamais le message de l'erreur.
      manquants: echecs.map(({ id, erreur }) => ({ id, code: erreur instanceof ErreurGmail ? erreur.code : null })),
      nonLus: filIds.length - lus.length,
    };
  }), o.delaiMs ?? DELAI_LECTURE_MS);
}

// Fil brut (en-têtes, Message-ID, Reply-To compris) pour les contrôles de l'envoi manuel (jobs/envoi-manuel.ts) : lecture seule, rien n'est gardé.
// Lecture bornée comme les autres (jeton refusé ou fil illisible : indisponible, jamais un message d'erreur).
export async function lireFilBrut(env: Env, filId: string, o: Options = {}): Promise<Lecture<FilGmail>> {
  const acces = accesGmail(env);
  if (acces === null) return nonConfigure;
  return borner(() => avecJetonGmail(acces, o, (token) => getThread(token, filId)), o.delaiMs ?? DELAI_LECTURE_MS);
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
      lignes: p.membres.map((m) => {
        const c = fiches.get(m.id);
        const depense = m.depense ?? c?.depense ?? null;
        const commandes = m.commandes ?? c?.commandes ?? null;
        return {
          id: m.id, nom: c?.nom ?? null, empreinte: c?.email ? hacherDemandeur(c.email) : null, commandes, depense,
          panier: panierMoyen(depense === null ? null : enCentimes(depense.montant), commandes),
          derniereCommande: c?.derniereCommande ?? null, creeLe: c?.creeLe ?? null,
        };
      }),
    };
  }), o.delaiMs ?? DELAI_LECTURE_MS);
}

// Nombre exact de clients de chaque segment, une requête chacun : un compteur en échec vaut null (affiché « ? »), jamais 0. Tous en
// échec : la lecture est indisponible, classée sur la première erreur.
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

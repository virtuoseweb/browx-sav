// Lectures en direct de l'application (docs/application.md §3) : Gmail, Shopify et Futurlog lus côté serveur au moment de l'affichage,
// par les connecteurs de lecture du moteur (connectors/gmail.ts, shopify.ts, futurlog.ts), jamais un module qui écrit. Mode « métadonnées
// seules » : rien de ce qui est lu n'est écrit en base ; le texte des messages ne vit que le temps du rendu.
//
// Sans ses variables, une source est « indisponible » (non_configure) sans aucun appel : c'est l'état réel affiché, pas un faux.
// Chaque lecture est bornée (DELAI_LECTURE_MS) : les réessais des connecteurs (jusqu'à une minute sur un quota Gmail) ne tiennent pas
// une page ouverte ; au-delà, « indisponible » (delai). Pas de `server-only` ici : le fichier est testé par node --test
// (lib/lecture-directe.spec.ts) ; seules les pages, composants serveur, l'importent.
import { ErreurGmail, accessToken, getThread } from '../../connectors/gmail.ts';
import { ErreurAuthFuturlog, ErreurFuturlog, lireExpeditions } from '../../connectors/futurlog.ts';
import type { ConfigFuturlog, ExpeditionFuturlog } from '../../connectors/futurlog.ts';
import { ErreurAuthShopify, ErreurShopify, FENETRE_JOURS, commandesDuClient, ficheDeCommande, obtenirJeton } from '../../connectors/shopify.ts';
import type { CommandeShopify, ConfigShopify, FicheCommandeShopify } from '../../connectors/shopify.ts';
import { hacherDemandeur } from '../../store/db.ts';

export const DELAI_LECTURE_MS = 8_000;
const JOUR_MS = 86_400_000;
export const FILS_MAX = 10; // fils Gmail lus pour un dossier
export const COMMANDES_MAX = 5; // commandes citées lues dans Shopify pour une fiche client

type Env = Record<string, string | undefined>;

export type Indisponible = { etat: 'indisponible'; raison: 'non_configure' | 'delai' | 'refus' | 'erreur'; code: string | null };
export type Lecture<T> = { etat: 'ok'; valeur: T } | Indisponible;

export interface Options {
  delaiMs?: number;
  fetch?: typeof fetch; // Shopify et Futurlog : injectable (tests) ; Gmail lit le fetch global
}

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

export function configFuturlog(env: Env, f?: typeof fetch): ConfigFuturlog | null {
  const v = toutes(env, ['FUTURLOG_API_BASE_URL', 'FUTURLOG_MERCHANT_CODE', 'FUTURLOG_LOGIN', 'FUTURLOG_API_KEY'] as const);
  return v && { baseUrl: v.FUTURLOG_API_BASE_URL, merchantCode: v.FUTURLOG_MERCHANT_CODE, login: v.FUTURLOG_LOGIN, apiKey: v.FUTURLOG_API_KEY, fetch: f };
}

export function accesGmail(env: Env): { refreshToken: string; clientId: string; clientSecret: string } | null {
  const v = toutes(env, ['GOOGLE_REFRESH_TOKEN', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'] as const);
  return v && { refreshToken: v.GOOGLE_REFRESH_TOKEN, clientId: v.GOOGLE_CLIENT_ID, clientSecret: v.GOOGLE_CLIENT_SECRET };
}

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
    const refus = e instanceof ErreurAuthShopify || e instanceof ErreurAuthFuturlog || (e instanceof ErreurGmail && (e.statut === 400 || e.statut === 401 || e.statut === 403));
    const code = e instanceof ErreurShopify || e instanceof ErreurFuturlog || e instanceof ErreurGmail ? e.code : null;
    return { etat: 'indisponible', raison: refus ? 'refus' : 'erreur', code };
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
  return borner(async () => {
    const token = await accessToken(acces.refreshToken, acces.clientId, acces.clientSecret);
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
  }, o.delaiMs ?? DELAI_LECTURE_MS);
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
  client: { nom: string | null; tags: string[]; commandes: number | null } | null; // client Shopify de la première commande du client
  historique: CommandeAffichee[] | null; // commandes des FENETRE_JOURS derniers jours de la même adresse ; null : aucune commande du client
}

export async function lireClientShopify(env: Env, empreinte: string, numeros: string[], maintenant: Date, o: Options = {}): Promise<Lecture<ClientShopify>> {
  const config = configShopify(env, o.fetch);
  if (config === null) return nonConfigure;
  return borner(async () => {
    const { jeton } = await obtenirJeton(config);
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
  }, o.delaiMs ?? DELAI_LECTURE_MS);
}

export interface CommandeShopifyAffichee { commande: CommandeAffichee; tags: string[]; client: FicheCommandeShopify['client'] }

export async function lireCommandeShopify(env: Env, numero: string, o: Options = {}): Promise<Lecture<CommandeShopifyAffichee | null>> {
  const config = configShopify(env, o.fetch);
  if (config === null) return nonConfigure;
  return borner(async () => {
    const f = await ficheDeCommande(config, (await obtenirJeton(config)).jeton, numero);
    return f && { commande: sansEmail(f.commande), tags: f.tags, client: f.client };
  }, o.delaiMs ?? DELAI_LECTURE_MS);
}

// ---------- Futurlog : état de la commande et de ses colis ----------

// GetShipments ne lit pas une commande seule : les commandes modifiées depuis FENETRE_JOURS jours (la fenêtre du passage), filtrées sur
// le n°. Une commande plus ancienne n'y est pas : la page le dit.
export async function lireCommandeFuturlog(env: Env, numero: string, maintenant: Date, o: Options = {}): Promise<Lecture<ExpeditionFuturlog[]>> {
  const config = configFuturlog(env, o.fetch);
  if (config === null) return nonConfigure;
  return borner(async () => (await lireExpeditions(config, new Date(maintenant.getTime() - FENETRE_JOURS * JOUR_MS))).filter((e) => e.numero === numero), o.delaiMs ?? DELAI_LECTURE_MS);
}

// Fonction « Actualiser » de Mes chiffres (§D.8) : appelée par une server action (vague 2 ; aucune interface ici), elle relit tout de suite les commandes
// modifiées depuis le dernier passage et recalcule les JOURS_ACTUALISER derniers jours, par le chemin du cron (lancerVentes, mode incrémental, `forcer`).
// Lecture Shopify seule (documents `query`), aucune écriture externe, rien de destructif : toute personne connectée de l'équipe peut la lancer (la session et
// le rôle sont vérifiés par la server action, pas ici).
// Elle OUVRE SA PROPRE CONNEXION COURTE (fermée dans un finally) : la connexion de l'application (`base()`, max 1, vit autant que le processus) ne doit jamais
// porter le verrou consultatif, car un verrou de session jamais rendu ferait répondre « occupé » au cron indéfiniment.
// Séquence : configuration absente → non_configure ; interrupteur → arret ; anti-rafale atomique sur `ventes:actualise` (un seul INSERT … ON CONFLICT DO UPDATE
// … WHERE … RETURNING, toute l'équipe confondue) → trop_tot ; verrou pris → occupe ; lecture ; finally : verrou rendu, base fermée.
// Toute erreur devient `etat: 'erreur'` avec un code court (shopify_auth, shopify_quota, shopify, base, delai, usage), jamais un message brut.
import { ErreurAuthShopify, ErreurQuotaShopify, ErreurShopify } from '../connectors/shopify.ts';
import type { ConfigShopify, JetonShopify } from '../connectors/shopify.ts';
import { lireInterrupteur, ouvrir } from '../store/db.ts';
import type { Base } from '../store/db.ts';
import { CLE_ACTUALISE, deverrouillerVentes, hacheurDeLEnvironnement, lireCurseurVentes, lireMaj, verrouillerVentes } from '../store/ventes.ts';
import { detailAutorise } from '../store/ventes-calcul.ts';
import type { Hacheur } from '../store/ventes-calcul.ts';
import { lancerVentes } from './ventes.ts';

export const INTERVALLE_ACTUALISER_S = 120; // anti-rafale global (toute l'équipe)
export const JOURS_ACTUALISER = 3; // aujourd'hui, hier, avant-hier : recalculés même sans commande modifiée
export const BUDGET_ACTUALISER_MS = 20_000;
export const PAGES_MAX_ACTUALISER = 12;
export type EtatActualisation = 'ok' | 'borne' | 'trop_tot' | 'occupe' | 'arret' | 'non_configure' | 'erreur';
export interface ResultatActualisation {
  etat: EtatActualisation;
  majLe: Date | null; // curseur ventes:maj après l'appel
  joursRecalcules: number; joursRestants: number;
  reessayerDansS: number | null; // seulement pour 'trop_tot'
  code: string | null; // code court sans secret, jamais un message brut
}

const resultat = (etat: EtatActualisation, r: Partial<ResultatActualisation> = {}): ResultatActualisation =>
  ({ etat, majLe: null, joursRecalcules: 0, joursRestants: 0, reessayerDansS: null, code: null, ...r });

// Erreur de Postgres (postgres.js), directe ou enveloppée par Drizzle (`cause`), ou connexion refusée.
function erreurDeBase(e: unknown): boolean {
  for (let x: unknown = e, i = 0; x instanceof Error && i < 5; x = x.cause, i++) {
    if (x.name === 'PostgresError' || /^(ECONNREFUSED|ECONNRESET|CONNECT_TIMEOUT|CONNECTION_)/.test(String((x as { code?: unknown }).code ?? ''))) return true;
    if (x.name === 'DrizzleQueryError' || x.message.startsWith('Failed query')) return true;
  }
  return false;
}

function codeErreur(e: unknown, signal: AbortSignal | undefined): string {
  if (e instanceof ErreurAuthShopify) return 'shopify_auth';
  if (e instanceof ErreurQuotaShopify) return 'shopify_quota';
  if (signal?.aborted || (e instanceof Error && (e.name === 'AbortError' || e.name === 'TimeoutError'))) return 'delai';
  if (e instanceof ErreurShopify) return 'shopify';
  if (erreurDeBase(e)) return 'base';
  return 'interne';
}

export async function actualiserVentes(o: {
  url: string; config: ConfigShopify | null; maintenant?: Date;
  hacheur?: Hacheur; // exigé par lancerVentes pour le détail seulement (VENTES_DETAIL)
  env?: Readonly<Record<string, string | undefined>>; // défaut process.env : le seul endroit où Actualiser lit VENTES_DETAIL, via detailAutorise
  jours?: number /* défaut JOURS_ACTUALISER, 1 à 7 */; budgetMs?: number; signal?: AbortSignal; jeton?: JetonShopify;
}): Promise<ResultatActualisation> {
  if (o.config === null) return resultat('non_configure');
  const jours = o.jours ?? JOURS_ACTUALISER;
  if (!Number.isInteger(jours) || jours < 1 || jours > 7) return resultat('erreur', { code: 'usage' });
  const maintenant = o.maintenant ?? new Date();
  let base: Base | undefined;
  let verrou = false;
  try {
    base = ouvrir(o.url);
    const db = base.db;
    if (await lireInterrupteur(db)) return resultat('arret', { majLe: await lireMaj(db) });
    // Anti-rafale atomique : la ligne n'est posée ou avancée que si la précédente a plus de INTERVALLE_ACTUALISER_S ; deux appels simultanés, un seul passe.
    const iso = maintenant.toISOString();
    const seuil = new Date(maintenant.getTime() - INTERVALLE_ACTUALISER_S * 1000).toISOString();
    const passe = await base.sql`insert into curseurs (cle, valeur) values (${CLE_ACTUALISE}, ${iso})
      on conflict (cle) do update set valeur = excluded.valeur, maj_le = now() where curseurs.valeur <= ${seuil} returning valeur`;
    if (passe.length === 0) {
      const dernier = await lireCurseurVentes(db, CLE_ACTUALISE);
      const restant = dernier === null ? 1 : Math.max(1, Math.ceil((dernier.getTime() + INTERVALLE_ACTUALISER_S * 1000 - maintenant.getTime()) / 1000));
      return resultat('trop_tot', { majLe: await lireMaj(db), reessayerDansS: restant });
    }
    const sql = base.sql as unknown as Parameters<typeof verrouillerVentes>[0];
    if (!(await verrouillerVentes(sql))) return resultat('occupe', { majLe: await lireMaj(db) });
    verrou = true;
    if (o.signal?.aborted) throw new DOMException('délai épuisé', 'AbortError');
    const detail = detailAutorise(o.env ?? process.env);
    const bilan = await lancerVentes({
      db, config: o.config, maintenant, detail, ...(detail ? { hacheur: o.hacheur ?? hacheurDeLEnvironnement() } : {}), forcer: true, joursForces: jours,
      budgetMs: o.budgetMs ?? BUDGET_ACTUALISER_MS, pagesMax: PAGES_MAX_ACTUALISER, journal: () => {}, ...(o.signal ? { signal: o.signal } : {}), ...(o.jeton ? { jeton: o.jeton } : {}),
    });
    return resultat(bilan.etat === 'borne' ? 'borne' : 'ok', { majLe: bilan.majLe, joursRecalcules: bilan.joursRecalcules.length, joursRestants: bilan.joursRestants.length });
  } catch (e) {
    return resultat('erreur', { code: codeErreur(e, o.signal) });
  } finally {
    if (base) {
      try {
        if (verrou) await deverrouillerVentes(base.sql as unknown as Parameters<typeof deverrouillerVentes>[0]);
      } catch { /* la fermeture rend aussi le verrou de session */ }
      await base.fermer().catch(() => {});
    }
  }
}

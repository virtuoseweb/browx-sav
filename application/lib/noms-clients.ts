// Nom de la cliente dans les tableaux de dossiers et d'exceptions (lot L13) : même enrichissement que l'onglet « Avec un dossier SAV » de /clients
// (lireNomsClients : nom Shopify retrouvé par les commandes que la cliente a citées, une requête groupée pour toute la page, nom rendu seulement
// si l'empreinte de l'adresse de la commande est celle de la cliente). Rien en base ni en URL : le nom ne vit que le temps du rendu. Shopify
// indisponible (non configuré, délai, refus) : `null`, l'empreinte courte reste affichée par l'appelant.
import 'server-only';
import { desc, inArray } from 'drizzle-orm';
import { decisions } from '../../store/schema.ts';
import type { DossierResume } from '../../store/vue-client.ts';
import { base } from './base.ts';
import { lireNomsClients, lireNomsDesFils, lireNomsParIds } from './lecture-directe.ts';
import type { NomDeClient } from './lecture-directe.ts';
import { identitesParEmpreintes } from '../../store/identite.ts';
import { fusionnerIdentites, nomUtilisable } from './nom-affiche.ts';

export type { NomsClients } from './nom-affiche.ts';
import type { NomsClients } from './nom-affiche.ts';

type Citation = { empreinte: string; numeros: string[] };

// Une citation par empreinte, numéros réunis sans doublon.
export function regrouper(paires: { empreinte: string | null; numeros: string[] }[]): Citation[] {
  const par = new Map<string, Set<string>>();
  for (const p of paires) {
    if (p.empreinte === null) continue;
    const s = par.get(p.empreinte) ?? new Set<string>();
    for (const n of p.numeros) s.add(n);
    par.set(p.empreinte, s);
  }
  return [...par].map(([empreinte, numeros]) => ({ empreinte, numeros: [...numeros] }));
}

// Complète les noms par l'identité gardée au passage (decisions.client_shopify_id : client retrouvé par l'adresse ou, à confirmer, par le nom) :
// une demande sans n° de commande a donc un nom. Une requête de lecture en base et une requête Shopify pour toute la liste ; une panne de l'une
// ou de l'autre laisse les noms déjà lus.
// Cascade complète (lib/nom-affiche.ts) : après les commandes citées, l'identité gardée au passage, puis le nom lu dans le dernier message de la
// cliente (avecNomsDesMessages). Chaque étape ne cherche que les empreintes encore sans nom ; une étape en panne laisse les noms déjà trouvés.
export async function avecIdentites(noms: NomsClients, empreintes: string[]): Promise<NomsClients> {
  if (noms === null) return null;
  const sans = sansNom(noms, empreintes);
  if (sans.length === 0) return noms;
  let r = noms;
  try {
    const identites = await identitesParEmpreintes(base().db, sans);
    const lecture = await lireNomsParIds(process.env, [...identites.values()].flatMap((i) => i.clientShopifyId ?? []));
    if (lecture.etat === 'ok') r = fusionnerIdentites(noms, identites, lecture.valeur);
  } catch { /* identité illisible : l'étape suivante cherche quand même */ }
  return avecNomsDesMessages(r, empreintes);
}

const sansNom = (noms: Record<string, NomDeClient>, empreintes: string[]): string[] => [...new Set(empreintes)].filter((e) => !nomUtilisable(noms[e]?.nom));

// Dernier recours : le nom lu dans le dernier fil de chaque cliente encore sans nom (lecture Gmail bornée, lib/lecture-directe.ts lireNomsDesFils).
// L'identifiant Shopify déjà connu est gardé ; le nom ne vit que le temps du rendu.
export async function avecNomsDesMessages(noms: Record<string, NomDeClient>, empreintes: string[]): Promise<Record<string, NomDeClient>> {
  const sans = sansNom(noms, empreintes);
  if (sans.length === 0) return noms;
  try {
    const fils = await base().db.selectDistinctOn([decisions.demandeurHache], { empreinte: decisions.demandeurHache, filId: decisions.filId }).from(decisions)
      .where(inArray(decisions.demandeurHache, sans)).orderBy(decisions.demandeurHache, desc(decisions.decideLe), desc(decisions.id));
    const lecture = await lireNomsDesFils(process.env, fils.flatMap((f) => (f.empreinte === null ? [] : [{ filId: f.filId, empreinte: f.empreinte }])));
    if (lecture.etat !== 'ok') return noms;
    const r = { ...noms };
    for (const [e, nom] of Object.entries(lecture.valeur)) r[e] = { id: noms[e]?.id ?? null, nom };
    return r;
  } catch {
    return noms;
  }
}

async function noms(citations: Citation[]): Promise<NomsClients> {
  if (citations.length === 0) return {};
  const lecture = await lireNomsClients(process.env, citations);
  return lecture.etat === 'ok' ? avecIdentites(lecture.valeur, citations.map((c) => c.empreinte)) : null;
}

export const nomsDesDossiers = (dossiers: DossierResume[]): Promise<NomsClients> =>
  noms(regrouper(dossiers.map((d) => ({ empreinte: d.client, numeros: d.commandes }))));

// Cliente de chaque décision d'exception : l'empreinte du demandeur et les n° que la décision a lus (retenu, extraits). `empreintes` sert à
// l'affichage de repli (empreinte courte) même quand Shopify est indisponible.
export interface ClienteDeDecision { empreinte: string | null; numeros: string[] }
export async function clientesDesDecisions(ids: number[]): Promise<Map<number, ClienteDeDecision>> {
  if (ids.length === 0) return new Map();
  const lignes = await base().db.select({ id: decisions.id, hache: decisions.demandeurHache, retenu: decisions.numeroRetenu, extraits: decisions.numerosExtraits })
    .from(decisions).where(inArray(decisions.id, ids));
  return new Map(lignes.map((l) => [l.id, { empreinte: l.hache, numeros: [...new Set([...(l.retenu === null ? [] : [l.retenu]), ...l.extraits])] }]));
}

export const nomsDesClientes = (clientes: Map<number, ClienteDeDecision>): Promise<NomsClients> => noms(regrouper([...clientes.values()].map((c) => ({ empreinte: c.empreinte, numeros: c.numeros }))));

// Nom affiché d'une cliente (lot U1) : lib/nom-affiche.ts (fonction pure, testée), réexportée ici pour les pages.
export { nomAffiche } from './nom-affiche.ts';

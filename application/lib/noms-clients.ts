// Nom de la cliente dans les tableaux de dossiers et d'exceptions (lot L13) : même enrichissement que l'onglet « Avec un dossier SAV » de /clients
// (lireNomsClients : nom Shopify retrouvé par les commandes que la cliente a citées, une requête groupée pour toute la page, nom rendu seulement
// si l'empreinte de l'adresse de la commande est celle de la cliente). Rien en base ni en URL : le nom ne vit que le temps du rendu. Shopify
// indisponible (non configuré, délai, refus) : `null`, l'empreinte courte reste affichée par l'appelant.
import 'server-only';
import { inArray } from 'drizzle-orm';
import { decisions } from '../../store/schema.ts';
import type { DossierResume } from '../../store/vue-client.ts';
import { base } from './base.ts';
import { lireNomsClients, lireNomsParIds } from './lecture-directe.ts';
import { identitesParEmpreintes } from '../../store/identite.ts';
import { fusionnerIdentites } from './nom-affiche.ts';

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
export async function avecIdentites(noms: NomsClients, empreintes: string[]): Promise<NomsClients> {
  if (noms === null) return null;
  const sans = [...new Set(empreintes)].filter((e) => noms[e]?.nom == null);
  if (sans.length === 0) return noms;
  try {
    const identites = await identitesParEmpreintes(base().db, sans);
    const lecture = await lireNomsParIds(process.env, [...identites.values()].flatMap((i) => i.clientShopifyId ?? []));
    return lecture.etat === 'ok' ? fusionnerIdentites(noms, identites, lecture.valeur) : noms;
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

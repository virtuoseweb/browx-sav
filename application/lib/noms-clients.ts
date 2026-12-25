// Nom de la cliente dans les tableaux de dossiers et d'exceptions (lot L13) : même enrichissement que l'onglet « Avec un dossier SAV » de /clients
// (lireNomsClients : nom Shopify retrouvé par les commandes que la cliente a citées, une requête groupée pour toute la page, nom rendu seulement
// si l'empreinte de l'adresse de la commande est celle de la cliente). Gardé en base depuis le 2026-12-15 (noms(), plus bas), jamais en URL. Shopify
// indisponible (non configuré, délai, refus) : `null`, l'empreinte courte reste affichée par l'appelant.
import 'server-only';
import { desc, inArray } from 'drizzle-orm';
import { decisions, dossiers } from '../../store/schema.ts';
import type { DossierResume } from '../../store/vue-client.ts';
import { base } from './base.ts';
import { lireNomsClients, lireNomsDesFils, lireNomsParIds, nomDeLaClienteDansLeFil } from './lecture-directe.ts';
import { lireFilsGardes } from '../../store/fils-gardes.ts';
import type { NomDeClient } from './lecture-directe.ts';
import { identitesParEmpreintes } from '../../store/identite.ts';
import { garderLecture, lireLecturesGardees } from '../../store/lectures-gardees.ts';
import { FRAICHEUR_LECTURE_MS } from './lecture-gardee.ts';
import { nomCourt } from './demandes.ts';
import { cleNomCliente, fusionnerIdentites, nomUtilisable } from './nom-affiche.ts';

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

// Dernier fil de chaque cliente (décision la plus récente), pour lire son nom dans ses messages.
async function derniersFils(empreintes: string[]): Promise<{ empreinte: string; filId: string }[]> {
  const fils = await base().db.selectDistinctOn([decisions.demandeurHache], { empreinte: decisions.demandeurHache, filId: decisions.filId }).from(decisions)
    .where(inArray(decisions.demandeurHache, empreintes)).orderBy(decisions.demandeurHache, desc(decisions.decideLe), desc(decisions.id));
  return fils.flatMap((f) => (f.empreinte === null ? [] : [{ filId: f.filId, empreinte: f.empreinte }]));
}

// NOMS-FILS-GARDES-1216 : nom lu dans le fil gardé en base par le passage (fils_gardes), sans aucun appel à Gmail ni à Shopify. La liste a ainsi
// un nom dès sa première ouverture, même pour une demande arrivée au dernier passage (« Nom indisponible » sur 12 lignes sur 16 le 2026-12-16).
export async function nomsDesFilsGardes(noms: Record<string, NomDeClient>, empreintes: string[]): Promise<Record<string, NomDeClient>> {
  const sans = sansNom(noms, empreintes);
  if (sans.length === 0) return noms;
  try {
    const fils = await derniersFils(sans);
    const gardes = await lireFilsGardes(base().db, fils.map((f) => f.filId));
    const r = { ...noms };
    for (const f of fils) {
      const g = gardes.get(f.filId);
      const nom = g === undefined ? null : nomDeLaClienteDansLeFil(g.fil, f.empreinte);
      if (nom !== null) r[f.empreinte] = { id: noms[f.empreinte]?.id ?? null, nom };
    }
    return r;
  } catch {
    return noms;
  }
}

// Dernier recours : le nom lu dans le fil gardé en base, puis dans Gmail pour les fils pas encore gardés (lecture bornée, lireNomsDesFils).
// L'identifiant Shopify déjà connu est gardé.
export async function avecNomsDesMessages(noms: Record<string, NomDeClient>, empreintes: string[]): Promise<Record<string, NomDeClient>> {
  const parFils = await nomsDesFilsGardes(noms, empreintes);
  const sans = sansNom(parFils, empreintes);
  if (sans.length === 0) return parFils;
  try {
    const lecture = await lireNomsDesFils(process.env, await derniersFils(sans));
    if (lecture.etat !== 'ok') return parFils;
    const r = { ...parFils };
    for (const [e, nom] of Object.entries(lecture.valeur)) r[e] = { id: parFils[e]?.id ?? null, nom };
    return r;
  } catch {
    return parFils;
  }
}

async function nomsEnDirect(citations: Citation[]): Promise<NomsClients> {
  const lecture = await lireNomsClients(process.env, citations);
  return lecture.etat === 'ok' ? avecIdentites(lecture.valeur, citations.map((c) => c.empreinte)) : null;
}

// Noms gardés en base (LECTURES-GARDEES-1215, décisions de Simon du 2026-12-15 : les listes s'affichent sans attendre Shopify ni Gmail) : une ligne
// par cliente (`noms:cliente:<empreinte>`). Les gardées sont rendues tout de suite ; les manquantes et celles de plus de 10 minutes sont relues après
// la réponse. Aucune gardée : lecture directe, puis gardée ; en échec, null comme avant.
async function garderNoms(r: NomsClients): Promise<void> {
  if (r === null) return;
  const { db } = base();
  await Promise.all(Object.entries(r).map(([e, n]) => garderLecture(db, cleNomCliente(e), n)));
}
async function noms(citations: Citation[]): Promise<NomsClients> {
  if (citations.length === 0) return {};
  const { db } = base();
  const gardes = await lireLecturesGardees<NomDeClient>(db, citations.map((c) => cleNomCliente(c.empreinte))).catch(() => new Map<string, { valeur: NomDeClient; luLe: Date }>());
  const depuisBase = (): Record<string, NomDeClient> => Object.fromEntries(citations.flatMap((c) => {
    const g = gardes.get(cleNomCliente(c.empreinte));
    return g === undefined ? [] : [[c.empreinte, g.valeur]];
  }));
  // Au moins un nom gardé : la liste s'affiche tout de suite avec eux ; les noms manquants (cliente pas encore lue, ou sans fiche Shopify) et les
  // trop anciens sont relus après la réponse, pour la page suivante. Aucun gardé : lecture directe, attendue (première ouverture).
  if (gardes.size > 0) {
    const aRelire = citations.filter((c) => {
      const g = gardes.get(cleNomCliente(c.empreinte));
      return g === undefined || Date.now() - g.luLe.getTime() > FRAICHEUR_LECTURE_MS;
    });
    if (aRelire.length > 0) {
      const relire = async (): Promise<void> => { await garderNoms(await nomsEnDirect(aRelire)); };
      // `after` de Next (chargé à la demande : le fichier reste testable par node --test) ; hors Next, la relecture part sans être attendue.
      await import('next/server').then(({ after }) => after(relire), () => { void relire().catch(() => {}); });
    }
    // Clientes pas encore gardées (arrivées depuis la dernière ouverture) : nom lu tout de suite dans leur fil gardé, sans attendre la relecture.
    return nomsDesFilsGardes(depuisBase(), citations.map((c) => c.empreinte));
  }
  const r = await nomsEnDirect(citations);
  if (r === null) return gardes.size > 0 ? depuisBase() : null;
  await garderNoms(r);
  return r;
}

export const nomsDesCitations = (citations: Citation[]): Promise<NomsClients> => noms(citations);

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

// Nom court de la cliente de chaque demande (journal du jour, synthèse d'une tournée) : l'empreinte du demandeur et le n° de commande du dossier, une lecture
// groupée pour la page.
export async function nomsDesDemandes(ids: number[]): Promise<Map<number, string | null>> {
  if (ids.length === 0) return new Map();
  const lignes = await base().db.select({ id: dossiers.id, hache: dossiers.demandeurHache, commande: dossiers.commande }).from(dossiers).where(inArray(dossiers.id, ids));
  const noms = await nomsDesClientes(new Map(lignes.map((l) => [l.id, { empreinte: l.hache, numeros: l.commande === null ? [] : [l.commande] }])));
  return new Map(lignes.map((l) => [l.id, l.hache === null || noms === null ? null : nomCourt(noms[l.hache]?.nom)]));
}

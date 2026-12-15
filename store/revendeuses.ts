// Lecture de la page « Revendeuses » (Mes chiffres) : lectures de la base seulement, aucun appel à Shopify, Gmail ni à un registre. Les demandes classées
// `revendeur_pro` (dernière sous-catégorie du dossier, comme la liste des demandes), regroupées par demandeur ; chaque demandeur est relié à un client
// Shopify seulement par un lien fiable :
//   1. le nom gardé de la cliente (`noms:cliente:<empreinte>`, lib/noms-clients.ts) : id d'un client retrouvé par une commande dont l'adresse a l'empreinte ;
//   2. l'identité gardée au passage, si elle vient de l'adresse, d'une commande citée ou d'une adresse citée (jamais le nom seul, ni le téléphone).
// Ses commandes : `ventes_commandes.client_cle` = HMAC de `ventes-client:<gid>` (store/ventes-calcul.ts). Commandes non annulées, depuis la première demande.
// Les textes des messages (fils gardés, hors messages envoyés par la boîte SAV) sortent d'ici pour le seul calcul SIREN/TVA ; la page n'en rend aucun.
import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import { hmac } from '../core/hachage.ts';
import type { Db } from './db.ts';
import { identitesParEmpreintes } from './identite.ts';
import { lireLecturesGardees } from './lectures-gardees.ts';
import { decisions, dossiers, dossiersFils } from './schema.ts';
import { filsGardes } from './schema-fils.ts';
import { sousCategories } from './schema-sous-categories.ts';
import { ventesCommandes } from './schema-ventes.ts';
import { lireSousCategoriesDeDossiers } from './sous-categories-lues.ts';
import { cleClient } from './ventes-calcul.ts';

export const SOUS_CATEGORIE_REVENDEUR = 'revendeur_pro';
export const CHEMINS_FIABLES = ['adresse', 'commande', 'email_cite'] as const;

export type LectureRevendeuses = Pick<Db, 'select' | 'selectDistinct' | 'selectDistinctOn'>;

export interface RevendeuseLue {
  empreinte: string | null; // demandeur (jamais rendue)
  dossierId: number; // la demande la plus récente
  demandeLe: Date; // ouverture de la PREMIÈRE demande revendeur_pro de ce demandeur
  nbDemandes: number;
  clientShopifyId: string | null; // null : aucun lien fiable
  nomGarde: { id: string | null; nom: string | null } | null;
  commandes: { creeLe: Date; totalCentimes: number | null }[] | null; // null : aucun lien fiable (inconnu, pas zéro)
  textes: string[];
}

interface MessageGarde { labelIds?: string[]; texte?: string; objet?: string }

export async function lireRevendeuses(db: LectureRevendeuses, hacher: (v: string) => string = hmac): Promise<RevendeuseLue[]> {
  const candidats = await db.selectDistinct({ id: decisions.dossierId }).from(decisions)
    .innerJoin(sousCategories, eq(sousCategories.decisionId, decisions.id))
    .where(and(eq(sousCategories.sousCategorie, SOUS_CATEGORIE_REVENDEUR), isNotNull(decisions.dossierId)));
  const ids = candidats.flatMap((c) => (c.id === null ? [] : [c.id]));
  if (ids.length === 0) return [];
  const finales = await lireSousCategoriesDeDossiers(db, ids);
  const retenus = ids.filter((id) => finales.get(id)?.sousCategorie === SOUS_CATEGORIE_REVENDEUR);
  if (retenus.length === 0) return [];

  const lignes = await db.select({ id: dossiers.id, hache: dossiers.demandeurHache, ouvertLe: dossiers.ouvertLe }).from(dossiers).where(inArray(dossiers.id, retenus));
  const empreintes = [...new Set(lignes.flatMap((l) => (l.hache === null ? [] : [l.hache])))];
  const identites = await identitesParEmpreintes(db, empreintes);
  const gardes = await lireLecturesGardees<{ id: string | null; nom: string | null }>(db, empreintes.map((e) => `noms:cliente:${e}`));
  const fils = await db.select({ dossier: dossiersFils.dossierId, fil: filsGardes.fil }).from(dossiersFils)
    .innerJoin(filsGardes, eq(filsGardes.filId, dossiersFils.filId)).where(inArray(dossiersFils.dossierId, retenus));

  const idDe = (e: string): string | null => {
    const id = gardes.get(`noms:cliente:${e}`)?.valeur.id ?? null;
    if (id !== null && /^\d{1,20}$/.test(id)) return id;
    const i = identites.get(e);
    return i !== undefined && i.clientShopifyId !== null && /^\d{1,20}$/.test(i.clientShopifyId) && (CHEMINS_FIABLES as readonly string[]).includes(i.retrouvePar) ? i.clientShopifyId : null;
  };
  const clients = new Map(empreintes.flatMap((e) => { const id = idDe(e); return id === null ? [] : [[e, id] as const]; }));
  const cles = new Map([...clients].map(([e, id]) => [e, cleClient(hacher, `gid://shopify/Customer/${id}`)] as const));
  const ventes = cles.size === 0 ? [] : await db.select({ cle: ventesCommandes.cleAcheteuse, creeLe: ventesCommandes.creeLe, total: ventesCommandes.totalCentimes })
    .from(ventesCommandes).where(inArray(ventesCommandes.cleAcheteuse, [...cles.values()]));

  const textesDuDossier = new Map<number, string[]>();
  for (const f of fils) {
    const messages = (f.fil as { messages?: MessageGarde[] } | null)?.messages ?? [];
    const t = textesDuDossier.get(f.dossier) ?? [];
    for (const m of messages) if (!(m.labelIds ?? []).includes('SENT')) t.push(`${m.objet ?? ''}\n${m.texte ?? ''}`);
    textesDuDossier.set(f.dossier, t);
  }

  const parDemandeur = new Map<string, typeof lignes>();
  for (const l of lignes) {
    const k = l.hache ?? `dossier:${l.id}`; // sans adresse : la demande seule
    parDemandeur.set(k, [...(parDemandeur.get(k) ?? []), l]);
  }
  return [...parDemandeur].map(([k, ls]): RevendeuseLue => {
    const e = ls[0]!.hache;
    const recente = [...ls].sort((a, b) => b.ouvertLe.getTime() - a.ouvertLe.getTime() || b.id - a.id)[0]!;
    const cle = e === null ? undefined : cles.get(e);
    return {
      empreinte: e, dossierId: recente.id, nbDemandes: ls.length, demandeLe: new Date(Math.min(...ls.map((x) => x.ouvertLe.getTime()))),
      clientShopifyId: e === null ? null : clients.get(e) ?? null,
      nomGarde: e === null ? null : gardes.get(`noms:cliente:${e}`)?.valeur ?? null,
      commandes: cle === undefined ? null : ventes.filter((v) => v.cle === cle).map((v) => ({ creeLe: v.creeLe, totalCentimes: v.total })),
      textes: ls.flatMap((x) => textesDuDossier.get(x.id) ?? []),
    };
  });
}

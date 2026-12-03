// Identité de la cliente gardée avec les décisions (lot « identité de la cliente », colonnes de migrations/0026_identite_client.sql) : lecture
// pour l'application. Aucune donnée personnelle : un identifiant Shopify, des n° de commande, un libellé de catégorie du jeu fermé.
// Valeur la plus récente d'abord : une décision sans identité (Shopify indisponible ce jour-là) n'efface pas celle d'avant.
import type { CheminIdentite } from './schema.ts';
import { and, desc, eq, inArray, isNotNull, isNull, ne, or } from 'drizzle-orm';
import type { Db } from './db.ts';
import { decisions } from './schema.ts';

export interface IdentiteLue {
  clientShopifyId: string | null; // jamais deux clients : null quand l'adresse en donnait plusieurs
  commandes: string[]; // commandes récentes retrouvées, distinctes des n° cités, la plus récente d'abord
  retrouvePar: CheminIdentite; // 'nom' : à confirmer ; 'commande' : n° cité et nom concordant (jobs/identite.ts)
}

type Lecture = Pick<Db, 'selectDistinctOn'>;

const colonnes = { cle: decisions.demandeurHache, dossier: decisions.dossierId, id: decisions.clientShopifyId, commandes: decisions.commandesRetrouvees, par: decisions.retrouvePar };
const lue = (l: { id: string | null; commandes: string[] | null; par: CheminIdentite | null }): IdentiteLue | null =>
  l.par === null ? null : { clientShopifyId: l.id, commandes: l.commandes ?? [], retrouvePar: l.par };

// Par empreinte du demandeur (une seule requête pour toute une page de liste).
export async function identitesParEmpreintes(db: Lecture, empreintes: string[]): Promise<Map<string, IdentiteLue>> {
  const uniques = [...new Set(empreintes)];
  const r = new Map<string, IdentiteLue>();
  if (uniques.length === 0) return r;
  const lignes = await db.selectDistinctOn([decisions.demandeurHache], colonnes).from(decisions)
    .where(and(inArray(decisions.demandeurHache, uniques), isNotNull(decisions.retrouvePar)))
    .orderBy(decisions.demandeurHache, desc(decisions.decideLe), desc(decisions.id));
  for (const l of lignes) {
    const i = lue(l);
    if (l.cle !== null && i !== null) r.set(l.cle, i);
  }
  return r;
}

// Par dossier (page d'une demande).
export async function identiteDuDossier(db: Lecture, dossierId: number): Promise<IdentiteLue | null> {
  const [l] = await db.selectDistinctOn([decisions.dossierId], colonnes).from(decisions)
    .where(and(inArray(decisions.dossierId, [dossierId]), isNotNull(decisions.retrouvePar)))
    .orderBy(decisions.dossierId, desc(decisions.decideLe), desc(decisions.id));
  return l === undefined ? null : lue(l);
}

// Libellé canonique (jeu fermé du routeur) de la catégorie du formulaire de chaque dossier, d'après sa décision la plus récente qui en porte une.
export async function categoriesFormulaireDesDossiers(db: Lecture, ids: number[]): Promise<Map<number, string>> {
  const r = new Map<number, string>();
  if (ids.length === 0) return r;
  const lignes = await db.selectDistinctOn([decisions.dossierId], { dossier: decisions.dossierId, categorie: decisions.categorieFormulaire }).from(decisions)
    .where(and(inArray(decisions.dossierId, ids), isNotNull(decisions.categorieFormulaire)))
    .orderBy(decisions.dossierId, desc(decisions.decideLe), desc(decisions.id));
  for (const l of lignes) if (l.dossier !== null && l.categorie !== null) r.set(l.dossier, l.categorie);
  return r;
}

// Toutes les empreintes rattachées à un client Shopify par le passage (adresse, nom, n° cité au même nom) : une cliente qui écrit d'une autre
// adresse que celle de ses commandes retrouve ainsi toutes ses demandes sur sa fiche (Simon, 2026-11-15). Rattachement le plus récent de chaque
// empreinte seulement : une empreinte rattachée ensuite à un autre client n'est plus la sienne.
export async function empreintesDuClientShopify(db: Lecture, clientShopifyId: string): Promise<string[]> {
  const lignes = await db.selectDistinctOn([decisions.demandeurHache], { cle: decisions.demandeurHache, id: decisions.clientShopifyId }).from(decisions)
    .where(and(isNotNull(decisions.demandeurHache), isNotNull(decisions.clientShopifyId), inArray(decisions.demandeurHache,
      db.selectDistinctOn([decisions.demandeurHache], { cle: decisions.demandeurHache }).from(decisions).where(eq(decisions.clientShopifyId, clientShopifyId)))))
    .orderBy(decisions.demandeurHache, desc(decisions.decideLe), desc(decisions.id));
  return lignes.flatMap((l) => (l.cle !== null && l.id === clientShopifyId ? [l.cle] : []));
}

// Clients Shopify distincts auxquels une empreinte a été rattachée par le passage. Un rattachement par le seul nom (« à confirmer ») ne
// compte pas : une cliente jamais confirmée n'est pas réunie à une autre. Une seule ligne par client, jamais l'adresse.
export async function clientsShopifyDeLEmpreinte(db: Lecture, empreinte: string): Promise<string[]> {
  const lignes = await db.selectDistinctOn([decisions.clientShopifyId], { id: decisions.clientShopifyId }).from(decisions)
    .where(and(eq(decisions.demandeurHache, empreinte), isNotNull(decisions.clientShopifyId), or(isNull(decisions.retrouvePar), ne(decisions.retrouvePar, 'nom'))))
    .orderBy(decisions.clientShopifyId);
  return lignes.flatMap((l) => (l.id === null ? [] : [l.id]));
}

// Toutes les empreintes d'une même cliente d'après son client Shopify (CRM-FICHE-EMPREINTE-RELIEE) : l'empreinte seule quand elle n'est
// rattachée à aucun client, ou à plusieurs (ambiguïté : jamais mêler deux personnes) ; sinon elle et celles que ce client réunit.
export async function empreintesReliees(db: Lecture, empreinte: string): Promise<string[]> {
  const clients = await clientsShopifyDeLEmpreinte(db, empreinte);
  if (clients.length !== 1) return [empreinte];
  return [...new Set([empreinte, ...await empreintesDuClientShopify(db, clients[0]!)])];
}

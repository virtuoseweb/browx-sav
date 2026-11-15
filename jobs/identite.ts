// Identité de la cliente retrouvée au passage (lot « identité de la cliente »). Une demande sans n° de commande dans l'objet ni le texte garde
// pourtant un demandeur : ses commandes Shopify (lues pour le routeur, lot L16) disent qui c'est. On en garde, en base, trois faits sans
// aucune donnée personnelle : l'identifiant Shopify du client (une seule valeur sûre), les n° de ses commandes récentes (distincts des n°
// cités) et la façon de l'avoir retrouvé. Quand l'adresse ne donne rien, le nom complet lu dans le message est cherché dans Shopify, retenu
// seulement si un seul client le porte exactement, et marqué « à confirmer » (retrouvePar = 'nom').
//
// Ces faits servent la vue, l'enquête et la réponse proposée. Ils ne sont jamais lus par le routeur : aucun envoi automatique n'en dépend
// (jobs/identite.test.ts le prouve sur la décision elle-même).
import { COMMANDES_RETROUVEES_MAX } from '../connectors/shopify.ts';
import type { CommandeShopify } from '../connectors/shopify.ts';

export const NOMS_MAX_PAR_PASSAGE = 10; // recherches « par le nom » d'un passage : au-delà, le fil reste sans identité (une requête de plus par fil)
const COMMANDES_POUR_LE_CLIENT = 3; // commandes dont on lit le client Shopify : une requête, les trois plus récentes

export interface IdentiteClient {
  clientShopifyId: string | null;
  commandesRetrouvees: string[];
  retrouvePar: 'adresse' | 'nom';
}

export interface SourcesIdentite {
  // Client Shopify de chaque commande (connectors/shopify.ts, clientsDesCommandes) ; absent : l'identifiant reste inconnu.
  clientsDesCommandes?(numeros: string[]): Promise<{ numero: string; email: string | null; clientId: string | null }[]>;
  // Client retrouvé par son nom exact (connectors/shopify.ts, clientParNomExact) ; absent : pas de recherche de secours.
  clientParNom?(nom: string): Promise<{ id: string; numeros: string[] } | null>;
}

export interface Budget { restant: number }

// null : rien de sûr (Shopify illisible, aucune commande et aucun client du nom). Cette lecture ne sert que la vue : son échec (donnée, HTTP 500,
// réseau, délai) ne doit jamais changer l'issue du passage, le fil garde sa décision et reste sans identité. `remonte` ne désigne que l'arrêt
// du passage (authentification refusée), qui s'impose de toute façon aux autres lectures.
export async function identifierClient(
  sources: SourcesIdentite, f: { demandeur: string; nomLu?: string | null }, historique: CommandeShopify[], autresLues: boolean, cites: string[],
  remonte: (e: unknown) => boolean, budgetNoms: Budget,
): Promise<IdentiteClient | null> {
  if (!autresLues) return null;
  const distincts = (numeros: string[]): string[] => [...new Set(numeros)].filter((n) => !cites.includes(n)).slice(0, COMMANDES_RETROUVEES_MAX);
  if (historique.length > 0) {
    let clientShopifyId: string | null = null;
    if (sources.clientsDesCommandes) {
      try {
        const lignes = await sources.clientsDesCommandes(historique.slice(0, COMMANDES_POUR_LE_CLIENT).map((c) => c.numero));
        // Les commandes de l'historique sont déjà celles de cette adresse ; la comparaison reste faite : un seul client, sinon aucun.
        const ids = new Set(lignes.filter((l) => l.clientId !== null && l.email === f.demandeur.trim().toLowerCase()).map((l) => l.clientId!));
        clientShopifyId = ids.size === 1 ? [...ids][0]! : null;
      } catch (e) {
        if (remonte(e)) throw e;
      }
    }
    return { clientShopifyId, commandesRetrouvees: distincts(historique.map((c) => c.numero)), retrouvePar: 'adresse' };
  }
  if (!sources.clientParNom || f.nomLu == null || f.nomLu === '' || budgetNoms.restant <= 0) return null;
  budgetNoms.restant--;
  try {
    const r = await sources.clientParNom(f.nomLu);
    return r === null ? null : { clientShopifyId: r.id, commandesRetrouvees: distincts(r.numeros), retrouvePar: 'nom' };
  } catch (e) {
    if (remonte(e)) throw e;
    return null;
  }
}

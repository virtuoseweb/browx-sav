// Liaison demande, fiche cliente et commandes (retour de l'équipe : « on devrait pouvoir réunir l'information quand c'est utile »).
// Fonctions pures, sans lecture : la page d'une demande en tire le lien vers la fiche de la cliente et la liste de ses autres demandes.
// Module sans import de la base : il peut être lu partout.

const ID_SHOPIFY = /^\d{1,20}$/;
const EMPREINTE = /^[0-9a-f]{64}$/;

// Fiche de la cliente : son identifiant Shopify quand il est connu (client de la commande citée, sinon client retrouvé par le passage), sinon la fiche
// par empreinte du demandeur (qui renvoie vers Shopify quand la cliente y est trouvée). Une valeur qui n'a pas la forme attendue est écartée, jamais
// recopiée dans une adresse. Aucun lien : ni identifiant, ni demandeur.
export function hrefFicheCliente(s: { shopifyId?: string | null; identiteId?: string | null; empreinte?: string | null }): string | null {
  for (const id of [s.shopifyId, s.identiteId]) if (typeof id === 'string' && ID_SHOPIFY.test(id)) return `/clients/shopify/${id}`;
  return typeof s.empreinte === 'string' && EMPREINTE.test(s.empreinte) ? `/clients/${s.empreinte}` : null;
}

// Les autres demandes de la même cliente : sans celle qu'on lit, les ouvertes d'abord, puis la plus récemment écrite d'abord (id décroissant à égalité).
export function autresDemandes<T extends { id: number; majLe: Date }>(demandes: readonly T[], courante: number, ouverte: (d: T) => boolean): T[] {
  return demandes.filter((d) => d.id !== courante)
    .sort((a, b) => Number(ouverte(b)) - Number(ouverte(a)) || b.majLe.getTime() - a.majLe.getTime() || b.id - a.id);
}

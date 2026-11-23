// Livraison et suivi d'une commande, parties pures du rendu (Lot A, 2026-11-15) : lien de suivi vérifié, adresse en lignes, référence de réexpédition.
// Aucune lecture ici : les données viennent de lib/lecture-directe.ts (Shopify, en direct) et de la base (Futurlog). Pas de `server-only` : testé par node --test.
import { lienSuiviConforme } from '../../core/route/lien-suivi.ts';
import type { AdresseShopify, SuiviExpeditionShopify } from '../../connectors/shopify.ts';

// Lien de suivi cliquable : celui que Shopify donne (trackingInfo.url), accepté seulement par la règle unique de core/route/lien-suivi.ts
// (liste fermée de domaines, sans identifiants ni port, n° de suivi présent dans le lien). Sinon null : le n° s'affiche en texte, jamais une URL fabriquée.
export function lienSuiviAffichable(s: Pick<SuiviExpeditionShopify, 'numero' | 'url'>): string | null {
  const r = lienSuiviConforme([{ numeroSuivi: s.numero, url: s.url }]);
  return r.ok ? r.lien : null;
}

// Une adresse en lignes de texte, dans l'ordre d'une enveloppe ; les parties absentes sont sautées, jamais remplacées par un texte inventé.
export function adresseEnLignes(a: AdresseShopify): string[] {
  const villeLigne = [a.codePostal, a.ville].filter((x) => x !== null).join(' ');
  return [a.destinataire, a.societe, a.ligne1, a.ligne2, villeLigne === '' ? null : villeLigne, a.pays].filter((x): x is string => x !== null);
}

// Référence Futurlog « 14975BIS » : réexpédition de la commande 14975. Rend le n° de base, ou null pour toute autre référence
// (CMDSORTIEBXRU, S-CONSO, un n° ordinaire).
export function baseDeReexpedition(reference: string): string | null {
  const m = /^#?(\d{1,10})BIS$/i.exec(reference.trim());
  return m ? m[1]! : null;
}

// Shopify nomme DHL « TRANSPORT » (docs/capacites-sav.md) : ce nom ne dit rien à l'équipe, il n'est pas affiché ; le transporteur se lit chez Futurlog.
export function transporteurShopifyAffichable(nom: string | null): string | null {
  const n = nom?.trim() ?? '';
  return n === '' || /^transport$/i.test(n) ? null : n;
}

// Le bloc « Livraison et suivi » d'une demande ne parle que de la commande de la cliente, avec la règle de `faitsVerifies` (lib/demandes.ts) :
// fiche Shopify lue, commande trouvée, et soit à son adresse, soit rattachée par le nom (retrouvee 'nom' ou 'commande').
// `fiches` null (Shopify non lu, cliente non identifiée) : aucun n°. Une commande d'une autre adresse ne montre jamais adresse, contact ni suivi.
export function numerosLivraisonAffichables(
  numeros: readonly string[],
  fiches: readonly { numero: string; commande: unknown; duClient: boolean }[] | null,
  retrouvee: 'adresse' | 'nom' | 'commande' | 'suivi' | 'email_cite' | 'telephone' | null | undefined,
): string[] {
  if (fiches === null) return [];
  return numeros.filter((n) => {
    const f = fiches.find((x) => x.numero === n);
    return f !== undefined && f.commande !== null && (f.duClient || (retrouvee != null && retrouvee !== 'adresse'));
  });
}

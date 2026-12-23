// Suivi du colis posé dans une réponse de l'équipe (réunion du 2026-12-23 : « impossible de répondre avec les liens de suivi ») : n°, lien et transporteur de
// la commande, lus en direct dans Shopify, complétés par l'état Futurlog gardé. Fonctions pures : aucune lecture ici, rien n'est gardé.
// Rien d'inventé : plusieurs commandes expédiées ou plusieurs colis, la valeur commune seulement ; sinon elle reste vide, donc visible et bloquante.
import { lienSuiviConforme } from '../../core/route/lien-suivi.ts';
import type { ExpeditionShopify, LivraisonShopify, SuiviExpeditionShopify } from '../../connectors/shopify.ts';
import type { ColisGarde } from '../../store/schema.ts';
import { transporteurShopifyAffichable } from './livraison.ts';
import { TRANSPORTEUR_INCONNU, transporteurEquipe } from './vocabulaire-equipe.ts';

export interface SuiviReponse { numero: string | null; lien: string | null; transporteur: string | null }
export const SANS_SUIVI: SuiviReponse = { numero: null, lien: null, transporteur: null };

const SANS_EFFET = new Set(['CANCELLED', 'ERROR', 'FAILURE']);
const dateDe = (e: ExpeditionShopify): number => (e.creeeLe === null ? 0 : Date.parse(e.creeeLe) || 0);
const seul = <T>(l: readonly T[]): T | null => { const u = [...new Set(l)]; return u.length === 1 ? u[0]! : null; };

// Expédition qui fait foi : la plus récente qui porte un n° de suivi (un renvoi remplace le premier envoi), jamais une expédition annulée.
export function derniereExpeditionSuivie(l: LivraisonShopify): { expedition: ExpeditionShopify; suivis: SuiviExpeditionShopify[] } | null {
  const e = l.expeditions.filter((x) => !SANS_EFFET.has(x.statut ?? '') && x.suivis.some((s) => s.numero !== null)).sort((a, b) => dateDe(b) - dateDe(a))[0];
  return e === undefined ? null : { expedition: e, suivis: e.suivis.filter((s) => s.numero !== null) };
}

const nomFuturlog = (c: ColisGarde | undefined): string | null => {
  const nom = c === undefined ? TRANSPORTEUR_INCONNU : transporteurEquipe(c.transporteur);
  return nom === TRANSPORTEUR_INCONNU ? null : nom;
};

export function suiviPourReponse(livraisons: readonly LivraisonShopify[], futurlog: readonly ColisGarde[]): SuiviReponse {
  const suivies = livraisons.map(derniereExpeditionSuivie).filter((x) => x !== null);
  if (suivies.length > 1) return SANS_SUIVI; // deux commandes parties : laquelle ?
  if (suivies.length === 1) {
    const { suivis } = suivies[0]!;
    const lien = lienSuiviConforme(suivis.map((s) => ({ numeroSuivi: s.numero, url: s.url })));
    return {
      numero: seul(suivis.map((s) => s.numero!)),
      lien: lien.ok ? lien.lien : null,
      transporteur: seul(suivis.map((s) => transporteurShopifyAffichable(s.transporteur) ?? nomFuturlog(futurlog.find((c) => c.numeroSuivi === s.numero)))),
    };
  }
  const colis = futurlog.filter((c) => c.numeroSuivi !== null && c.numeroSuivi.trim() !== '');
  return { numero: seul(colis.map((c) => c.numeroSuivi!)), lien: null, transporteur: seul(colis.map(nomFuturlog)) };
}

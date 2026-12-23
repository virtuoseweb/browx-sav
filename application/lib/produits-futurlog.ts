// Produits d'une commande pour « Échanges avec Futurlog » : lus dans Shopify (lecture seule, comme les documents) et comparés au dernier message
// de la cliente gardé par le passage. Rien n'est écrit ; seuls titre, variante, référence et quantité sortent d'ici (ni adresse, ni e-mail).
import { estAdresseBrowX } from '../../jobs/entree.ts';
import { stripQuoted } from '../../core/anonymize.ts';
import type { Db } from '../../store/db.ts';
import { lireFilsGardes } from '../../store/fils-gardes.ts';
import { dossier, lecteurSql } from '../../store/vue-client.ts';
import { boiteSav, lireCommandeDocument } from './lecture-directe.ts';
import type { Options } from './lecture-directe.ts';
import { reperer } from './modeles-futurlog.ts';
import type { ProduitCommande } from './modeles-futurlog.ts';

export type ProduitLu = ProduitCommande & { repere: boolean };
export type ProduitsLus = { etat: 'ok'; produits: ProduitLu[] } | { etat: 'indisponible' };
type Env = Record<string, string | undefined>;

interface MessageGarde { date: string | number | Date; texte: string; labelIds: string[]; de: { adresse: string } }
export function dernierTexteCliente(messages: readonly MessageGarde[], boite: string): string {
  const siens = messages.filter((m) => !m.labelIds.includes('DRAFT') && !m.labelIds.includes('SENT') && !estAdresseBrowX(m.de.adresse, boite))
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  return siens.length === 0 ? '' : stripQuoted(siens[siens.length - 1]!.texte);
}

// Ne rejette jamais : sans message lu, aucune ligne n'est pré-cochée.
export async function dernierMessageCliente(db: Db, dossierId: number, env: Env): Promise<string> {
  try {
    const boite = boiteSav(env);
    if (boite === null) return ''; // sans l'adresse du SAV, nos propres messages passeraient pour ceux de la cliente
    const vue = await dossier(lecteurSql(db), dossierId);
    if (vue === null) return '';
    const gardes = await lireFilsGardes(db, vue.fils.slice(0, 10));
    return dernierTexteCliente([...gardes.values()].flatMap((g) => g.fil.messages), boite);
  } catch {
    return '';
  }
}

// Ne rejette jamais : Shopify muet ou commande introuvable, la saisie à la main reste.
export async function lireProduitsFuturlog(env: Env, commande: string, message: string, o: Options = {}): Promise<ProduitsLus> {
  try {
    const l = await lireCommandeDocument(env, commande, o);
    if (l.etat !== 'ok' || l.valeur === null) return { etat: 'indisponible' };
    const lignes = l.valeur.lignes.filter((x) => x.quantite > 0).map((x) => ({ titre: x.titre, variante: x.variante, sku: x.sku, quantite: x.quantite }));
    const vus = reperer(message, lignes);
    return { etat: 'ok', produits: lignes.map((x, i) => ({ ...x, repere: vus[i]! })) };
  } catch {
    return { etat: 'indisponible' };
  }
}

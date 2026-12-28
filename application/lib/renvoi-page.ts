// Lectures du bloc « Renvoyer des articles » d'une demande (RENVOI-ARTICLES-1228) : commandes lues dans Shopify au rendu (rien n'est gardé en base) et
// brouillons demandés. Une lecture en échec ne bloque jamais la saisie par référence.
import { cache } from 'react';
import { commandeARenvoyer } from '../../connectors/shopify-renvoi.ts';
import { brouillonsDuDossier, tableBrouillonsPresente } from '../../store/brouillons-renvoi.ts';
import type { Db } from '../../store/db.ts';
import { adresseShopify } from './business.ts';
import { lireAvecShopify } from './lecture-directe.ts';
import { adresseEnLignes } from './livraison.ts';
import { articlesDeLaCommande } from './renvoi.ts';
import type { BrouillonAffiche, CommandeRenvoi } from './renvoi-etat.ts';

// Une lecture par commande et par rendu : le formulaire et la fiche montrent les mêmes faits.
export const commandeRenvoiLue = cache(async (numero: string) => {
  const l = await lireAvecShopify(process.env, (config, jeton) => commandeARenvoyer(config, jeton, numero));
  return l.etat === 'ok' ? l.valeur : null;
});

// `montrables` : commandes de la cliente dont l'adresse peut être montrée (lib/livraison.ts numerosLivraisonAffichables) ; null : on ne sait pas encore à qui
// elles sont (fiche Shopify illisible), l'adresse n'est pas montrée non plus.
export async function commandesDuRenvoi(numeros: readonly string[], montrables: readonly string[] | null): Promise<CommandeRenvoi[]> {
  return Promise.all(numeros.map(async (numero): Promise<CommandeRenvoi> => {
    const c = await commandeRenvoiLue(numero);
    const lus = c === null || c.articles === null ? null : articlesDeLaCommande(c.articles);
    const montrable = montrables !== null && montrables.includes(numero);
    return {
      numero, articles: lus?.articles ?? null, sansReference: lus?.sansReference ?? [],
      adresse: montrable && c?.adresse != null ? adresseEnLignes(c.adresse) : null, pointRelais: montrable && c?.pointRelais === true,
      autreAdresse: montrables !== null && !montrable,
    };
  }));
}

// Table absente (déploiement avant migration) ou lecture en échec : aucun brouillon montré.
export async function brouillonsAffiches(db: Pick<Db, 'select' | 'execute'>, dossierId: number, quand: (d: Date) => string): Promise<BrouillonAffiche[]> {
  try {
    if (!(await tableBrouillonsPresente(db))) return [];
    const handle = process.env.SHOPIFY_STORE_HANDLE ?? '';
    return (await brouillonsDuDossier(db, dossierId)).map((b) => ({
      id: b.id, etat: b.etat, commande: b.commande, par: b.demandePar, quand: quand(b.demandeLe), droit: b.code !== 'ACCESS_DENIED', lignes: b.lignes,
      lien: b.brouillonShopify === null ? null : adresseShopify(handle, { type: 'brouillon', id: b.brouillonShopify }),
    }));
  } catch {
    return [];
  }
}

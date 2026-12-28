// Adresse d'un renvoi à confirmer (RENVOI-ARTICLES-1228), relue dans Shopify au rendu et jamais gardée : la personne voit où part le colis avant « Créer le
// renvoi », sur la page d'une demande comme dans « À confirmer ».
import { commandeRenvoiLue } from '../lib/renvoi-page.ts';
import { adresseEnLignes } from '../lib/livraison.ts';
import { BlocAdresse } from './bloc-adresse-renvoi.tsx';

export async function AdresseRenvoi({ numero }: { numero: string }) {
  const c = await commandeRenvoiLue(numero);
  return <BlocAdresse lignes={c?.adresse == null ? null : adresseEnLignes(c.adresse)} pointRelais={c?.pointRelais === true} />;
}

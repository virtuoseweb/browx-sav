// « Commande #… dans Shopify » : ouvre la page de la commande elle-même (réunion du 2026-12-23), pas la recherche. L'adresse d'une commande porte son
// identifiant, que nos données n'ont pas : il est lu ici, au clic, puis le navigateur est renvoyé. Introuvable ou Shopify muet : la recherche, comme avant.
import { auth, autorisee } from '../../../auth.ts';
import { adresseShopify } from '../../../lib/business.ts';
import { lireIdCommandeShopify } from '../../../lib/lecture-directe.ts';
import { roleDe } from '../../../../store/reglages.ts';

export async function GET(req: Request): Promise<Response> {
  const adresse = (await auth())?.user?.email ?? '';
  if (adresse === '' || roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN) === null) return new Response('Non autorisé.', { status: 401 });
  const numero = new URL(req.url).searchParams.get('numero') ?? '';
  const handle = process.env.SHOPIFY_STORE_HANDLE ?? '';
  const recherche = adresseShopify(handle, { type: 'commande_numero', numero });
  if (recherche === null) return new Response('Commande inconnue.', { status: 400 });
  const lu = await lireIdCommandeShopify(process.env, numero);
  const directe = lu.etat === 'ok' && lu.valeur !== null ? adresseShopify(handle, { type: 'commande', id: lu.valeur }) : null;
  return new Response(null, { status: 302, headers: { location: directe ?? recherche, 'cache-control': 'private, no-store' } });
}

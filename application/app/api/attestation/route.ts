// « Voir » une attestation vierge avant de la joindre : route GET en lecture seule, session relue (le proxy la garde aussi). Aucune donnée de cliente.
import { auth, autorisee } from '../../../auth.ts';
import { estAttestation, lireAttestation } from '../../../lib/attestations.ts';
import { DOSSIER_MODELES_APP } from '../../../lib/dossier-modeles.ts';
import { roleDe } from '../../../../store/reglages.ts';

export async function GET(req: Request): Promise<Response> {
  const adresse = (await auth())?.user?.email ?? '';
  if (adresse === '' || roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN) === null) return new Response('Non autorisé.', { status: 401 });
  const cle = new URL(req.url).searchParams.get('type');
  if (!estAttestation(cle)) return new Response('Document inconnu.', { status: 400 });
  const { nom, contenu } = lireAttestation(cle, DOSSIER_MODELES_APP);
  return new Response(Buffer.from(contenu), { headers: { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="${nom}"`, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' } });
}

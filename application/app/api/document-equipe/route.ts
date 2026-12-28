// « Voir » un document de la liste de l'équipe (DOCUMENTS-EQUIPE-1228) : route GET en lecture seule, session relue (le proxy la garde aussi). PDF et images
// s'affichent, le reste se télécharge (lib/pieces-jointes.ts enTetesPiece).
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { enTetesPiece } from '../../../lib/pieces-jointes.ts';
import { nomDuDocument } from '../../../../core/fichiers-joints.ts';
import { lireDocumentsEquipe } from '../../../../store/documents-equipe.ts';
import { roleDe } from '../../../../store/reglages.ts';

export async function GET(req: Request): Promise<Response> {
  const adresse = (await auth())?.user?.email ?? '';
  if (adresse === '' || roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN) === null) return new Response('Non autorisé.', { status: 401 });
  const id = new URL(req.url).searchParams.get('id') ?? '';
  const d = /^\d{1,9}$/.test(id) ? (await lireDocumentsEquipe(base().db, [Number(id)]).catch(() => null))?.[0] : undefined;
  if (d === undefined) return new Response('Ce document n’est plus dans la liste.', { status: 404 });
  const { enTetes } = enTetesPiece({ nom: nomDuDocument(d.titre, d.type), type: d.type, octets: d.contenu, telecharger: false });
  return new Response(Buffer.from(d.contenu), { headers: enTetes });
}

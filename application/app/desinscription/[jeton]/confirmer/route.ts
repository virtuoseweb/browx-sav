// Désinscription, POST seulement (lot M1) : le bouton de la page et le « un clic » des messageries (en-tête List-Unsubscribe-Post, RFC 8058 : POST
// `List-Unsubscribe=One-Click`, sans cookie ni session). Route publique (application/proxy.ts), idempotente : rejouer ne change rien. La réponse est la
// même que l'empreinte existe ou non (store/marketing.ts desinscrire rend toujours « fait ») ; seul un jeton mal signé est refusé, avant toute base.
// Un GET ici répond 405 (Next, aucun gestionnaire GET) : seul un POST écrit. Logique : lib/desinscription.ts (lib/desinscription.spec.ts).
import { base } from '../../../../lib/base.ts';
import { traiterDesinscription } from '../../../../lib/desinscription.ts';

export const dynamic = 'force-dynamic';

export async function POST(requete: Request, { params }: { params: Promise<{ jeton: string }> }): Promise<Response> {
  const { jeton } = await params;
  return traiterDesinscription(requete, jeton, () => base().db);
}

// Désinscription des e-mails marketing (lot M1) : logique de la route publique app/desinscription/[jeton]/confirmer/route.ts, testable sous node --test
// (lib/desinscription.spec.ts). Jeton vérifié AVANT la base ; un jeton bien signé : opposition écrite (store/marketing.ts desinscrire, idempotente), puis
//  - corps « List-Unsubscribe=One-Click » (messagerie, RFC 8058) : 200, texte court ;
//  - bouton de la page : 303 vers la page, qui dit « c'est fait ».
// Jamais l'adresse, ni dans l'URL, ni dans la réponse ; la même réponse que l'empreinte existe ou non.
import { idDuJeton } from '../../core/marketing.ts';
import { desinscrire } from '../../store/marketing.ts';
import type { Db } from '../../store/db.ts';

const TEXTE = { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' };

// `db` : demandée seulement après la vérification du jeton (la route passe lib/base.ts, server-only).
export async function traiterDesinscription(requete: Request, jeton: string, db: () => Pick<Db, 'select' | 'insert'>): Promise<Response> {
  const id = idDuJeton(jeton);
  if (id === null) return new Response('Lien de désinscription invalide.', { status: 400, headers: TEXTE });
  const corps = await requete.text().catch(() => '');
  const unClic = /(?:^|&)List-Unsubscribe=One-Click(?:&|$)/.test(corps);
  try {
    await desinscrire(db(), id, unClic ? 'un_clic' : 'lien');
  } catch {
    return new Response('Désinscription momentanément indisponible. Réessayez dans quelques minutes.', { status: 503, headers: TEXTE });
  }
  if (unClic) return new Response('Désinscription enregistrée.', { status: 200, headers: TEXTE });
  return new Response(null, { status: 303, headers: { location: `/desinscription/${encodeURIComponent(jeton)}?fait=1`, 'cache-control': 'no-store' } });
}

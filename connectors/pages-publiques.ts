// Lecture des pages publiques de la boutique (H12 a, lot V) : fiche produit par l'API Ajax (`GET /products/<handle>.js`, shopify.dev/docs/api/ajax/
// reference/product) et politique de livraison (`GET /policies/shipping-policy`). Lecture seule, sans jeton ni donnée : en-têtes Accept-Language fr-FR et
// un User-Agent générique. Un seul appelant : jobs/valeurs-relecture.ts. `origine` et `fetchImpl` sont injectables (tests sur faux serveur local).
import { blocPolitique, CHEMIN_POLITIQUE, DOMAINE_BOUTIQUE, normaliser } from '../core/valeurs-relecture.ts';
import type { Lecture } from '../core/valeurs-relecture.ts';

export interface OptionsPages { origine?: string; fetchImpl?: typeof fetch; delaiMs: number; signal?: AbortSignal }
const ENTETES = { 'Accept-Language': 'fr-FR', 'User-Agent': 'Mozilla/5.0 (compatible; lecteur-pages-publiques)' };

async function lire(chemin: string, o: OptionsPages): Promise<{ statut: number; corps: string; url: string } | null> {
  const origine = o.origine ?? DOMAINE_BOUTIQUE;
  const signaux = [AbortSignal.timeout(o.delaiMs), ...(o.signal ? [o.signal] : [])];
  try {
    const r = await (o.fetchImpl ?? fetch)(`${origine}${chemin}`, { headers: ENTETES, redirect: 'follow', signal: AbortSignal.any(signaux) });
    // Redirection vers un autre domaine : illisible (jamais jugée comme une page de la boutique).
    if (r.url !== '' && new URL(r.url).origin !== new URL(origine).origin) return null;
    return { statut: r.status, corps: r.status === 200 ? await r.text() : '', url: r.url };
  } catch {
    return null;
  }
}

export async function lireFicheProduit(handle: string, o: OptionsPages): Promise<Lecture> {
  const r = await lire(`/products/${encodeURIComponent(handle)}.js`, o);
  if (r === null) return { sorte: 'illisible' };
  if (r.statut === 404) return { sorte: 'absente', statut: 404 };
  if (r.statut !== 200) return { sorte: 'illisible' };
  try {
    const j = JSON.parse(r.corps) as { handle?: unknown; title?: unknown; description?: unknown };
    if (typeof j.handle !== 'string' || typeof j.title !== 'string') return { sorte: 'illisible' };
    return { sorte: 'produit', statut: 200, handle: j.handle, texte: normaliser(`${j.title} ${typeof j.description === 'string' ? j.description : ''}`) };
  } catch {
    return { sorte: 'illisible' };
  }
}

export async function lirePolitiqueLivraison(o: OptionsPages): Promise<Lecture> {
  const r = await lire(CHEMIN_POLITIQUE, o);
  if (r === null) return { sorte: 'illisible' };
  if (r.statut === 404) return { sorte: 'absente', statut: 404 };
  if (r.statut !== 200) return { sorte: 'illisible' };
  return { sorte: 'politique', statut: 200, bloc: blocPolitique(r.corps) };
}

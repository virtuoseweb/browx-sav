// Export CSV de Mes chiffres > Produits (§K.5) : toutes les lignes du tableau avec la recherche, le filtre et le tri de l'adresse (5 000 au plus), agrégats
// par produit seulement, aucune donnée de cliente. La session et le rôle d'équipe sont vérifiés ici (un layout ne garde pas une route).
import 'server-only';
import { base } from '../../../../../lib/base.ts';
import { chargerBase, chargerProduits, csvProduits, parametresDe, toutesLesLignes } from '../../../../../lib/chiffres-donnees.ts';
import { nomFichierCsv, reponseCsv, versCsv } from '../../../../../lib/chiffres-csv.ts';
import { lireOptionsTableau } from '../../../../../lib/chiffres-produits.ts';
import { roleCourant } from '../../../../../lib/role.ts';

export const dynamic = 'force-dynamic';

export async function GET(requete: Request): Promise<Response> {
  const role = await roleCourant();
  if (role === null) return new Response(null, { status: 401 });
  try {
    const params = parametresDe(new URL(requete.url).searchParams);
    const db = base().db;
    const b = await chargerBase(db, params, new Date());
    if (b.etat === 'vide') return new Response('aucun chiffre enregistré', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    const p = await chargerProduits(db, b, { verdicts: true, sav: true });
    if (p.etat !== 'ok') throw new Error(p.code);
    const sav = p.valeur.sav;
    const t = csvProduits(toutesLesLignes(p.valeur.lignes, lireOptionsTableau(params)), p.valeur.verdicts === 'calcules', sav?.etat === 'ok' && sav.minimumDepuis !== null);
    return reponseCsv(versCsv(t.entetes, t.lignes), nomFichierCsv('produits', b.periode.courante));
  } catch (e) {
    console.error(`[mes-chiffres] export produits : ${e instanceof Error ? e.name : 'erreur'}`);
    return new Response('chiffres illisibles', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
}

// Export CSV de « Contrôle du catalogue » : toutes les lignes des cinq contrôles (SKU, titres de produits, constat), aucune donnée de cliente. Un layout ne
// garde pas un gestionnaire de route : la session et le rôle d'équipe sont vérifiés ici (refus nu, sans page).
import 'server-only';
import { base } from '../../../../../lib/base.ts';
import { reponseCsv, versCsv } from '../../../../../lib/chiffres-csv.ts';
import type { CelluleCsv } from '../../../../../lib/chiffres-csv.ts';
import { controlerCatalogue, controlerFiches } from '../../../../../lib/controle-catalogue.ts';
import { roleCourant } from '../../../../../lib/role.ts';
import { fichesGardees, stocksGardes, variantesGardees } from '../../../../../../store/logistique.ts';
import { variantesAvecId } from '../../../../../../store/couverture.ts';

export const dynamic = 'force-dynamic';

const ENTETES = ['Contrôle', 'Produit', 'Variante', 'SKU', 'Ce qui ne va pas'];

export async function GET(): Promise<Response> {
  const role = await roleCourant();
  if (role === null) return new Response(null, { status: 401 });
  try {
    const [stocks, variantes] = await Promise.all([stocksGardes(base().db), variantesGardees(base().db)]);
    if (stocks.lignes.length === 0 || variantes.lignes.length === 0) return new Response('aucune donnée enregistrée', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    const r = controlerCatalogue(
      variantes.lignes.map((v) => ({ sku: v.sku, produitId: v.produitId, titreProduit: v.titreProduit, titreVariante: v.titreVariante, statut: v.statut })),
      stocks.lignes.map((s) => ({ code: s.code, codeBarre: s.codeBarre, disponible: s.disponible })),
    );
    const [avecId, fiches] = await Promise.all([variantesAvecId(base().db).catch(() => null), fichesGardees(base().db).catch(() => null)]);
    const f = avecId !== null && fiches !== null ? controlerFiches(avecId, fiches.fiches) : null;
    const groupes: [string, typeof r.sansEan][] = [['Sans code-barres valide', r.sansEan], ['Doublons', r.doublons], ['Actif sans stock', r.sansStock], ['Entrepôt sans boutique', r.entrepotSeul], ['Boutique sans entrepôt', r.boutiqueSeule],
      ...(f === null ? [] : [['Prix nul', f.prixNul], ['Fiche abîmée', f.ficheAbimee]] as [string, typeof r.sansEan][])];
    const lignes = groupes.flatMap(([nom, l]) => l.map((x): CelluleCsv[] => [nom, x.produit, x.variante, x.sku, x.probleme]));
    const jour = new Date().toISOString().slice(0, 10);
    return reponseCsv(versCsv(ENTETES, lignes), `controle-catalogue-${jour}.csv`);
  } catch (e) {
    console.error(`[controle-catalogue] export : ${e instanceof Error ? e.name : 'erreur'}`);
    return new Response('données illisibles', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
}

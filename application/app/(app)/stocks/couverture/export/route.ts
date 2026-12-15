// Export CSV de « Couverture » (stocks) : une ligne par produit, mêmes paramètres d'URL (q, statut) que la page, aucune donnée de cliente.
// Un layout ne garde pas un gestionnaire de route : la session et le rôle d'équipe sont vérifiés ici (refus nu, sans page).
import 'server-only';
import { base } from '../../../../../lib/base.ts';
import { reponseCsv, versCsv } from '../../../../../lib/chiffres-csv.ts';
import type { CelluleCsv } from '../../../../../lib/chiffres-csv.ts';
import { COUVERTURE, JOURS_VENTES, calculerCouverture, filtreCouverture, fournisseurDe, fournisseursParCode, lignesAffichees } from '../../../../../lib/couverture.ts';
import { roleCourant } from '../../../../../lib/role.ts';
import { fichesGardees, stocksGardes } from '../../../../../../store/logistique.ts';
import { variantesAvecId, ventesParVariante } from '../../../../../../store/couverture.ts';

export const dynamic = 'force-dynamic';

const ENTETES = ['Fournisseur', 'Produit', 'Variante', 'Code', 'Disponible', 'Vendus (30 j)', 'Moyenne par jour', 'Couverture (jours)', 'Statut', 'Quantité suggérée (60 j)'];
const un1 = (n: number): number => Math.round(n * 10) / 10;

export async function GET(requete: Request): Promise<Response> {
  const role = await roleCourant();
  if (role === null) return new Response(null, { status: 401 });
  try {
    const url = new URL(requete.url);
    const f = filtreCouverture(Object.fromEntries(url.searchParams));
    const [releve, variantes, ventes, fiches] = await Promise.all([stocksGardes(base().db), variantesAvecId(base().db), ventesParVariante(base().db, JOURS_VENTES), fichesGardees(base().db).catch(() => null)]);
    const parCode = fournisseursParCode(variantes, new Map([...(fiches?.fiches.values() ?? [])].map((x) => [x.varianteId, x.fournisseur])));
    if (releve.lignes.length === 0 || variantes.length === 0) return new Response('aucun stock enregistré', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    const lignes = lignesAffichees(calculerCouverture(releve.lignes, variantes, ventes.parVariante), f).map((l): CelluleCsv[] => [
      fournisseurDe(l.code, parCode), l.produit, l.variante, l.code, l.disponible, l.relie ? l.vendus : null, l.relie ? un1(l.moyenneParJour) : null, l.couvertureJours === null ? null : un1(l.couvertureJours),
      COUVERTURE.statuts[l.statut], l.suggere,
    ]);
    return reponseCsv(versCsv(ENTETES, lignes), 'stocks-couverture.csv');
  } catch (e) {
    console.error(`[stocks] export couverture : ${e instanceof Error ? e.name : 'erreur'}`);
    return new Response('stocks illisibles', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
}

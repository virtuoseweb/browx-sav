// Export CSV de Mes chiffres > Revendeuses : une revendeuse par ligne, mêmes colonnes que la page. Un layout ne garde pas un gestionnaire de route :
// la session et le rôle d'équipe sont vérifiés ici (refus nu, sans page).
import 'server-only';
import { base } from '../../../../../lib/base.ts';
import { montantCsv, reponseCsv, versCsv } from '../../../../../lib/chiffres-csv.ts';
import type { CelluleCsv } from '../../../../../lib/chiffres-csv.ts';
import { roleCourant } from '../../../../../lib/role.ts';
import { lignesRevendeuses } from '../../../../../lib/revendeuses-donnees.ts';
import { LIBELLE_SIREN, LIBELLE_STATUT, LIBELLE_TVA } from '../../../../../lib/revendeuses.ts';

export const dynamic = 'force-dynamic';

const ENTETES = ['Demande', 'Cliente', 'Statut', 'A commandé', 'Commandes', 'Ventes TTC (€)', 'Ventes incomplètes', 'Dernière commande', 'SIREN', 'TVA'];
const jour = (d: Date): string => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

export async function GET(): Promise<Response> {
  const role = await roleCourant();
  if (role === null) return new Response(null, { status: 401 });
  try {
    const maintenant = new Date();
    const lignes = await lignesRevendeuses(base().db, role, maintenant);
    const rows = lignes.map((l): CelluleCsv[] => [
      jour(l.demandeLe), l.nom, l.statut === null ? null : LIBELLE_STATUT[l.statut], l.aCommande === null ? null : l.aCommande ? 'oui' : 'non', l.nbCommandes,
      l.totalCentimes === null ? null : montantCsv(l.totalCentimes), l.totalCentimes === null ? null : l.totalIncomplet ? 'oui' : 'non',
      l.derniereCommandeLe === null ? null : jour(l.derniereCommandeLe), LIBELLE_SIREN[l.siren], LIBELLE_TVA[l.tva],
    ]);
    return reponseCsv(versCsv(ENTETES, rows), `mes-chiffres-revendeuses-${jour(maintenant)}.csv`);
  } catch (e) {
    console.error(`[mes-chiffres] export revendeuses : ${e instanceof Error ? e.name : 'erreur'}`);
    return new Response('revendeuses illisibles', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
}

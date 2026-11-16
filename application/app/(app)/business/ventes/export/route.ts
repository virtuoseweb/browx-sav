// Export CSV de Mes chiffres > Ventes (§K.1) : un jour par ligne sur la période choisie (mêmes paramètres d'URL que la page), agrégats seulement, aucune
// donnée de cliente. Un layout ne garde pas un gestionnaire de route : la session et le rôle d'équipe sont vérifiés ici (refus nu, sans page).
import 'server-only';
import { base } from '../../../../../lib/base.ts';
import { chargerBase, parametresDe } from '../../../../../lib/chiffres-donnees.ts';
import { montantCsv, nomFichierCsv, reponseCsv, versCsv } from '../../../../../lib/chiffres-csv.ts';
import type { CelluleCsv } from '../../../../../lib/chiffres-csv.ts';
import { roleCourant } from '../../../../../lib/role.ts';
import { joursDe } from '../../../../../../store/ventes-calcul.ts';

export const dynamic = 'force-dynamic';

const ENTETES = ['Jour', 'État', 'Commandes', 'Annulées', 'Ventes TTC (€)', 'Devise', 'Remises (€)', 'Port (€)', 'Taxes (€)', 'Remboursé (€)', 'Détail des commandes lu'];
const m = (c: number | null): CelluleCsv => (c === null ? null : montantCsv(c));

export async function GET(requete: Request): Promise<Response> {
  const role = await roleCourant();
  if (role === null) return new Response(null, { status: 401 });
  try {
    const b = await chargerBase(base().db, parametresDe(new URL(requete.url).searchParams), new Date());
    if (b.etat === 'vide') return new Response('aucun chiffre enregistré', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    const parJour = new Map(b.jours.map((j) => [j.jour, j]));
    const lignes = joursDe(b.periode.courante.de, b.periode.courante.a).map((jour): CelluleCsv[] => {
      const j = parJour.get(jour);
      if (j === undefined) return [jour, 'manquant', null, null, null, null, null, null, null, null, null];
      return [jour, j.totalCentimes === null ? 'illisible' : 'lu', j.commandes, j.annulees, m(j.totalCentimes), j.devise, m(j.remisesCentimes), m(j.portCentimes), m(j.taxeCentimes), m(j.rembourseCentimes), j.detail ? 'oui' : 'non'];
    });
    return reponseCsv(versCsv(ENTETES, lignes), nomFichierCsv('ventes', b.periode.courante));
  } catch (e) {
    console.error(`[mes-chiffres] export ventes : ${e instanceof Error ? e.name : 'erreur'}`);
    return new Response('chiffres illisibles', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
}

// Export CSV de Mes chiffres > Par mois : les 13 derniers mois, un mois par ligne, agrégats seulement, aucune donnée de cliente. Un layout ne garde pas un
// gestionnaire de route : la session et le rôle d'équipe sont vérifiés ici (refus nu, sans page), comme pour l'export des ventes.
import 'server-only';
import { base } from '../../../../../lib/base.ts';
import { montantCsv, nomFichierCsv, reponseCsv, versCsv } from '../../../../../lib/chiffres-csv.ts';
import type { CelluleCsv } from '../../../../../lib/chiffres-csv.ts';
import { chargerMois } from '../../../../../lib/chiffres-mois-donnees.ts';
import { premierMoisAffiche } from '../../../../../lib/chiffres-mois.ts';
import { roleCourant } from '../../../../../lib/role.ts';

export const dynamic = 'force-dynamic';

const ENTETES = ['Mois', 'État', 'Commandes', 'Ventes TTC (€)', 'TVA (€)', 'Remboursements (€)', 'Coût d\'achat (€)', 'Marge (€)', 'Taux de marge (%)', 'Part des ventes au coût connu (%)', 'Devise'];
const ETAT = { complet: 'complet', en_cours: 'en cours', incomplet: 'incomplet', absent: 'absent' } as const;
const m = (c: number | null): CelluleCsv => (c === null ? null : montantCsv(c));
const pct = (r: number | null): CelluleCsv => (r === null ? null : Math.round(r * 1000) / 10);

export async function GET(): Promise<Response> {
  const role = await roleCourant();
  if (role === null) return new Response(null, { status: 401 });
  try {
    const b = await chargerMois(base().db, new Date());
    if (b.etat === 'vide') return new Response('aucun chiffre enregistré', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    const lignes = b.lignes.map((l): CelluleCsv[] => [l.mois, ETAT[l.etat], l.commandes, m(l.ventesCentimes), m(l.taxeCentimes), m(l.rembourseCentimes), m(l.coutCentimes), m(l.margeCentimes), pct(l.tauxMarge), pct(l.couvertureCout), l.devise]);
    return reponseCsv(versCsv(ENTETES, lignes), nomFichierCsv('mois', { de: premierMoisAffiche(b.dernierJour), a: b.dernierJour }));
  } catch (e) {
    console.error(`[mes-chiffres] export mois : ${e instanceof Error ? e.name : 'erreur'}`);
    return new Response('chiffres illisibles', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
}

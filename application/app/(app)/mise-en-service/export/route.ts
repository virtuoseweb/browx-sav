// Export Markdown de la comparaison (store/mesure-simulations.ts rapportComparatif) : codes et identifiants seulement, jamais un texte de cliente ni la
// note d'un avis. Administration seulement : un layout ne garde pas un gestionnaire de route, la garde est refaite ici (refus nu, sans page).
import 'server-only';
import { base } from '../../../../lib/base.ts';
import { roleCourant } from '../../../../lib/role.ts';
import { rapportComparatif } from '../../../../../store/mesure-simulations.ts';
import { lireLignesMesure } from '../../../../../store/revue-simulations.ts';
import { rapportMesureJuge } from '../../../../../store/mesure-juge.ts';
import { lireBilanSimule, lirePremiersArrets } from '../../../../lib/simule-base.ts';
import { conclusionsDesLignes, rapportConclusions } from '../../../../lib/conclusions-ombre.ts';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const role = await roleCourant();
  if (role !== 'admin') return new Response(null, { status: role === null ? 401 : 403 });
  try {
    const maintenant = new Date();
    const lignes = await lireLignesMesure(base().db);
    const bilan = await lireBilanSimule(base().db, null);
    const concl = conclusionsDesLignes(lignes, bilan);
    const texte = `${rapportComparatif(lignes, maintenant)}\n${rapportMesureJuge(lignes, await lirePremiersArrets(base().db), maintenant)}\n${rapportConclusions(concl)}`;
    return new Response(texte, { headers: { 'content-type': 'text/markdown; charset=utf-8', 'content-disposition': `attachment; filename="mise-en-service-${maintenant.toISOString().slice(0, 10)}.md"`, 'cache-control': 'no-store' } });
  } catch {
    return new Response('mesures illisibles', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
}

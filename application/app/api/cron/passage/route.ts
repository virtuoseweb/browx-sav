// Déclencheur fiable des passages planifiés (DECLENCHEUR-VERCEL-1215, 2026-12-15) : la planification de GitHub a pris jusqu'à 3 h de retard
// (passage de 11 h parti à 14 h 25). Le cron de Vercel (application/vercel.json, deux horaires UTC par créneau pour l'heure d'hiver et l'heure
// d'été) appelle cette route, qui lance passage.yml en mode `planifie` : le passage garde son filtre horaire (11 h ; 19 h 00 à 20 h 30 exclu ; dimanche à vendredi) et
// ne repasse pas un créneau déjà réussi ; le cron de GitHub reste en secours. Gardée par CRON_SECRET (en-tête posé par Vercel) : sans secret ou
// mauvais en-tête, refus sans appel. Le jeton GitHub ne sort jamais dans la réponse ni le journal.
import { autoriseCron, jetonDeclencheur, lancerPassage } from '../../../../lib/declencheur.ts';

export const dynamic = 'force-dynamic';

export async function GET(requete: Request): Promise<Response> {
  if (!autoriseCron(requete.headers.get('authorization'), process.env.CRON_SECRET)) return Response.json({ issue: 'refus' }, { status: 401 });
  const jeton = jetonDeclencheur(process.env);
  if (jeton === null) return Response.json({ issue: 'jeton_absent' }, { status: 503 });
  const issue = await lancerPassage(jeton, 'planifie');
  console.log(`cron passage : ${issue}`);
  return Response.json({ issue }, { status: issue === 'accepte' ? 200 : 502 });
}

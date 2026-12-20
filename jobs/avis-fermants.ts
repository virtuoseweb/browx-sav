// AVIS-REEL-1220 (Brow.X, 2026-12-20 : « cela devrait fonctionner aussi sur le vrai passage […] Il doit donc pas ignorer mes avis ») : corrections de
// l'équipe appliquées au passage RÉEL, les seules FERMANTES : « laisser à l'équipe » et « ne plus proposer ce modèle » (la décision devient
// l'exception, rien ne part). « Préférer un modèle » reste à l'ombre : il ouvrirait un envoi qu'aucune mesure ne couvre. Jamais en rejeu ni en campagne ;
// lecture en échec : aucune correction (le passage décide comme avant). Mêmes règles que l'ombre : clé fine, correction contredite par un exemple bloquée.
// SEUL pont entre le magasin de la revue et le passage réel : chargé par import dynamique depuis `main`, hors de la version du routeur (un avis est
// une donnée, pas une règle du routeur). Gardes : jobs/ombre-isolement.test.ts, store/consignes-isolement.test.ts, jobs/passage-avis.test.ts.
import { consignesApplicables } from '../core/consignes-equipe.ts';
import type { ConsigneActive, ExempleGarde } from '../core/consignes-equipe.ts';
import { lireConsignesPourOmbre } from '../store/revue-simulations.ts';
import type { Db } from '../store/db.ts';

export type AvisFermants = { actives: ReadonlyMap<string, ConsigneActive>; valides: ReadonlySet<string> };

export function consignesFermantes(lues: { consignes: readonly ConsigneActive[]; exemples: readonly ExempleGarde[] }): AvisFermants | undefined {
  const actives = new Map([...consignesApplicables(lues.consignes, lues.exemples).actives].filter(([, c]) => c.sens === 'laisser' || c.sens === 'exclure'));
  return actives.size === 0 ? undefined : { actives, valides: new Set<string>() };
}
export async function consignesDuPassageReel(db: Db, o: { rejeu: number | null; campagne: number | null }): Promise<AvisFermants | undefined> {
  if (o.rejeu !== null || o.campagne !== null) return undefined;
  return lireConsignesPourOmbre(db).then(consignesFermantes, () => undefined);
}

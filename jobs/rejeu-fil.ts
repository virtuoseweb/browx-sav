// Rejeu par fil entier, lot R1 : sources du service lues « à la date » du message rejoué (core/faits-a-la-date.ts). Enrobage des sources de l'ombre seulement
// (jobs/ombre-humain.ts) : le passage réel ne l'importe jamais. Lecture seule : rien n'est écrit, les masques sont des codes comptés par l'appelant.
// Commandes Shopify (par n° et du client) : créée après t = absente ; faits postérieurs retirés ; faits non datés masqués. Expéditions Futurlog : retirées si
// nos observations datent leur état après t, gardées et notées si jamais observées (observations_colis lues, jamais écrites).
import { commandeALaDate, expeditionALaDate } from '../core/faits-a-la-date.ts';
import type { CodeMasque, ObservationDatee } from '../core/faits-a-la-date.ts';
import type { Sources } from './passage.ts';

export function sourcesALaDate(
  base: Sources, t: Date, lireObservations: (commandes: string[]) => Promise<(ObservationDatee & { commande: string })[]>, masquer: (code: CodeMasque) => void,
): Sources {
  const aLaDate = (c: Awaited<ReturnType<Sources['commandeParNom']>>) => {
    if (c === null) return null;
    const r = commandeALaDate(c, t);
    for (const m of r.masques) masquer(m);
    return r.commande;
  };
  return {
    ...base,
    commandeParNom: async (nom) => aLaDate(await base.commandeParNom(nom)),
    commandesDuClient: async (email, maintenant) => (await base.commandesDuClient(email, maintenant)).map(aLaDate).filter((c) => c !== null),
    async lireExpeditions(depuis) {
      const lues = await base.lireExpeditions(depuis);
      const obs = new Map((await lireObservations(lues.map((e) => e.numero))).map((o) => [o.commande, o]));
      const gardees = [];
      for (const e of lues) {
        const r = expeditionALaDate(e, obs.get(e.numero) ?? null, t);
        if (r.masque !== null) masquer(r.masque);
        if (r.expedition !== null) gardees.push(r.expedition);
      }
      return gardees;
    },
  };
}

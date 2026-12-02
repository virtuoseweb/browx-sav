// Rejeu par fil entier, lot R1 : sources du service lues « à la date » du message rejoué (core/faits-a-la-date.ts). Enrobage des sources de l'ombre seulement
// (jobs/ombre-humain.ts) : le passage réel ne l'importe jamais. Lecture seule : rien n'est écrit, les masques sont des codes comptés par l'appelant.
// Commandes Shopify (par n° et du client) : créée après t = absente ; faits postérieurs retirés ; faits non datés masqués. Expéditions Futurlog : retirées si
// nos observations datent leur état après t, gardées et notées si ni les observations ni les faits ne les datent (observations_colis lues, jamais écrites).
// REJEU-MASQUES-FENETRE : le passage lit toutes les expéditions de la fenêtre (60 jours) avant les commandes ; le masque d'une expédition (non datée ou
// retirée) n'est posé que quand son n° est consulté par la décision : commande lue par n° (commande du fil, piste par suivi), commande de la cliente.
// Une expédition de la fenêtre qu'aucune lecture ne consulte ne masque rien. L'ordre des lectures est indifférent (n° consulté avant ou après la fenêtre).
// La livraison Shopify (livraisonLe) de la commande consultée date un état 90 au moment de la consultation. Suivi transporteur (SUIVI-COLIS-1202) :
// événements Shopify et lignes de la page Colis Privé postérieurs au message retirés.
import { normaliserNumero } from '../connectors/futurlog.ts';
import type { ExpeditionFuturlog } from '../connectors/futurlog.ts';
import type { CommandeShopify } from '../connectors/shopify.ts';
import { commandeALaDate, expeditionALaDate } from '../core/faits-a-la-date.ts';
import { evenementsALaDate } from '../core/suivi-transporteur.ts';
import type { CodeMasque, ObservationDatee } from '../core/faits-a-la-date.ts';
import type { Sources } from './passage.ts';

export function sourcesALaDate(
  base: Sources, t: Date, lireObservations: (commandes: string[]) => Promise<(ObservationDatee & { commande: string })[]>, masquer: (code: CodeMasque) => void,
): Sources {
  // Par n° : expéditions lues et leur observation ; n° consultés (et livraison Shopify lue, null si inconnue) ; n° dont les masques sont déjà posés.
  const lues = new Map<string, { e: ExpeditionFuturlog; obs: ObservationDatee | null }[]>();
  const consultes = new Map<string, string | null>();
  const poses = new Set<string>();
  const poser = (numero: string) => {
    const liste = lues.get(numero);
    if (liste === undefined || poses.has(numero) || !consultes.has(numero)) return;
    poses.add(numero);
    for (const { e, obs } of liste) {
      const r = expeditionALaDate(e, obs, t, consultes.get(numero));
      if (r.masque !== null) masquer(r.masque);
    }
  };
  const consulter = (numero: string | null, c: CommandeShopify | null) => {
    if (numero === null) return;
    const livraison = c?.livraisonLe ?? null;
    if (!consultes.has(numero) || (consultes.get(numero) === null && livraison !== null)) consultes.set(numero, livraison);
    poser(numero);
  };
  const aLaDate = (c: CommandeShopify | null) => {
    if (c === null) return null;
    const r = commandeALaDate(c, t);
    for (const m of r.masques) masquer(m);
    return r.commande;
  };
  return {
    ...base,
    // SUIVI-COLIS-1202 : la page Colis Privé lue aujourd'hui ne garde que les lignes antérieures au jour du message rejoué (core/suivi-transporteur.ts
    // evenementsALaDate) ; aucune ligne avant : sans_ligne, comme une page vide.
    ...(base.lireSuiviColisPrive === undefined ? {} : {
      async lireSuiviColisPrive(numeroSuivi: string, lien?: string | null) {
        const r = await base.lireSuiviColisPrive!(numeroSuivi, lien);
        if (r.issue !== 'lu') return r;
        const gardes = evenementsALaDate(r.evenements, t);
        return gardes.length === 0 ? { issue: 'sans_ligne' as const } : { issue: 'lu' as const, evenements: gardes };
      },
    }),
    async commandeParNom(nom) {
      const c = await base.commandeParNom(nom);
      // Le n° demandé est consulté même introuvable dans Shopify (prudent : son expédition a pu être lue).
      consulter(normaliserNumero(nom), c);
      if (c !== null) consulter(c.numero, c);
      return aLaDate(c);
    },
    async commandesDuClient(email, maintenant) {
      const gardees = [];
      for (const c of await base.commandesDuClient(email, maintenant)) {
        const x = aLaDate(c);
        if (x === null) continue; // créée après t : ni lue par la décision, ni son expédition
        consulter(c.numero, c);
        gardees.push(x);
      }
      return gardees;
    },
    async lireExpeditions(depuis) {
      const brutes = await base.lireExpeditions(depuis);
      const obs = new Map((await lireObservations(brutes.map((e) => e.numero))).map((o) => [o.commande, o]));
      const gardees = [];
      for (const e of brutes) {
        const o = obs.get(e.numero) ?? null;
        // La livraison Shopify ne change que le masque, jamais le retrait : l'expédition gardée ou retirée se décide ici, sans elle.
        const r = expeditionALaDate(e, o, t);
        lues.set(e.numero, [...(lues.get(e.numero) ?? []), { e, obs: o }]);
        if (r.expedition !== null) gardees.push(r.expedition);
      }
      for (const n of lues.keys()) poser(n);
      return gardees;
    },
  };
}

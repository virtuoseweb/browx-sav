// Détection des commandes payées non expédiées (COMMANDES-NON-EXPEDIEES-1219), appelée par jobs/retours-stocks.ts (relevé logistique du passage, jamais en
// rejeu, ni pour un fil ou une campagne). LECTURE SEULE dehors : une page Shopify (connectors/shopify-non-expediees.ts) et la liste Futurlog des commandes
// en erreur (GetOrderErrors, GET) ; le reste vient de la base (états Futurlog gardés par le passage, tickets, gestes). Écrit seulement la liste du relevé
// dans la base du service (lectures_gardees), sans donnée de cliente. Aucun ticket, aucun message : l'équipe prépare et envoie le ticket depuis l'écran.
// Interrupteur `commandes_non_expediees_actives` lu AVANT tout appel (absent ou `non` : ni jeton ni requête). Une panne (réseau, forme, base, réglage illisible)
// ne fait JAMAIS échouer le passage : un compte `non_expediees_echec_<code>` et la liste précédente reste affichée avec sa date. Lecture incomplète : rien
// n'est écrit (jamais une liste donnée pour complète quand elle ne l'est pas).
import { ErreurFuturlog } from '../connectors/futurlog.ts';
import { ErreurShopify } from '../connectors/shopify.ts';
import type { LectureNonExpediees } from '../connectors/shopify-non-expediees.ts';
import { lignesEnRetard } from '../core/commandes-non-expediees.ts';
import type { FaitsNonExpediee, LigneNonExpediee } from '../core/commandes-non-expediees.ts';

export interface DepotNonExpediees {
  actives(): Promise<boolean>;
  jours(): Promise<number>;
  faits(numeros: readonly string[], enErreur: ReadonlySet<string> | null): Promise<Map<string, FaitsNonExpediee>>;
  garder(lignes: readonly LigneNonExpediee[], maintenant: Date): Promise<boolean>;
}

export interface LecteursNonExpediees {
  lireCommandes(maintenant: Date): Promise<LectureNonExpediees>;
  lireErreurs(): Promise<ReadonlySet<string> | null>;
}

const codeDe = (e: unknown, ecriture: boolean): string => (e instanceof ErreurFuturlog || e instanceof ErreurShopify ? e.code : ecriture ? 'base' : 'interne');

// Un relevé. Rend ses comptes. Ne lève jamais.
export async function releverNonExpediees(
  depot: DepotNonExpediees, lecteurs: LecteursNonExpediees, maintenant: Date, journal: (l: string) => void = console.log,
): Promise<Record<string, number>> {
  const comptes: Record<string, number> = {};
  let ecriture = false;
  try {
    if (!(await depot.actives())) return { non_expediees_coupees: 1 };
    const jours = await depot.jours();
    const lecture = await lecteurs.lireCommandes(maintenant);
    if (!lecture.complet) {
      journal(`commandes non expédiées : lecture incomplète (${lecture.pages} pages), la liste précédente est gardée`);
      return { non_expediees_incompletes: 1 };
    }
    let enErreur: ReadonlySet<string> | null = null;
    try {
      enErreur = await lecteurs.lireErreurs();
    } catch {
      enErreur = null; // refus d'accès compris : la lecture des erreurs est un filtre de plus, jamais la raison d'un échec
    }
    if (enErreur === null) comptes.non_expediees_erreurs_illisibles = 1;
    const numeros = lecture.commandes.map((c) => c.numero);
    const faits = await depot.faits(numeros, enErreur);
    const { lignes, exclues } = lignesEnRetard(lecture.commandes.map((c) => ({ commande: c, faits: faits.get(c.numero)! })), maintenant, jours);
    ecriture = true;
    if (!(await depot.garder(lignes, maintenant))) throw new Error('écriture refusée');
    comptes.non_expediees_lues = lecture.commandes.length;
    comptes.non_expediees_en_retard = lignes.length;
    for (const [raison, n] of Object.entries(exclues)) comptes[`non_expediees_exclues_${raison}`] = n;
    if (lignes.length > 0) journal(`commandes non expédiées : ${lignes.length} en retard sur ${lecture.commandes.length} lues`);
  } catch (e) {
    const code = codeDe(e, ecriture);
    comptes[`non_expediees_echec_${code}`] = 1;
    journal(`commandes non expédiées : relevé en échec (${code}), la liste précédente est gardée`);
  }
  return comptes;
}

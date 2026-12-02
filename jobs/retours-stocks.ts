// Relevé des retours et des stocks Futurlog pour l'application (STOCKS-RETOURS-1202), appelé par le passage (jobs/passage.ts main, retoursStocksDuPassage,
// après les envois et les échéances) : jamais en rejeu, ni pour un fil ou une campagne ; un passage `manuels` relève aussi (deux lectures seules).
// Deux lectures seules (connectors/futurlog.ts lireRetours, GET ; connectors/futurlog-stocks.ts lireStocks, POST au corps vide sans effet) ; aucun geste,
// aucune écriture chez Futurlog. Chaque moitié est indépendante : une panne de l'une n'empêche pas l'autre.
// Une panne (réseau, HTTP, forme inattendue, refus d'accès compris, écriture en base) ne fait JAMAIS échouer le passage : un compte
// `retours_futurlog_echec_<code>` ou `stocks_futurlog_echec_<code>`, et l'écran garde le dernier relevé réussi avec sa date. Journal : comptes et codes.
// Bornes : une minute et un réessai par appel (connectors/futurlog.ts BORNES_RELEVE), loin du délai du passage.
import { ErreurFuturlog, JOURS_RETOURS, lireRetours } from '../connectors/futurlog.ts';
import type { ConfigFuturlog, RetourFuturlog } from '../connectors/futurlog.ts';
import { lireStocks } from '../connectors/futurlog-stocks.ts';
import type { StockFuturlog } from '../connectors/futurlog-stocks.ts';
import type { Db } from '../store/db.ts';
import { garderRetours, remplacerStocks } from '../store/logistique.ts';

const JOUR_MS = 86_400_000;

export interface DepotLogistique {
  garderRetours(retours: RetourFuturlog[], maintenant: Date): Promise<number>;
  remplacerStocks(stocks: StockFuturlog[], maintenant: Date): Promise<boolean>;
}

export const depotLogistiqueReel = (db: Db): DepotLogistique => ({
  garderRetours: (r, m) => garderRetours(db, r, m),
  remplacerStocks: (s, m) => remplacerStocks(db, s, m),
});

export interface LecteursLogistique {
  lireRetours(depuis: Date): Promise<RetourFuturlog[]>;
  lireStocks(): Promise<StockFuturlog[]>;
}

export const lecteursReels = (config: ConfigFuturlog): LecteursLogistique => ({
  lireRetours: (depuis) => lireRetours(config, depuis),
  lireStocks: () => lireStocks(config),
});

// Code court d'une panne : celui du connecteur (sûr par construction), sinon `base` pour une écriture refusée, sinon `interne`.
const codeDe = (e: unknown, ecriture: boolean): string => (e instanceof ErreurFuturlog ? e.code : ecriture ? 'base' : 'interne');

// Un relevé. Rend ses comptes. Ne lève jamais.
export async function releverRetoursEtStocks(
  depot: DepotLogistique, lecteurs: LecteursLogistique | null, maintenant: Date, journal: (l: string) => void = console.log,
): Promise<Record<string, number>> {
  const comptes: Record<string, number> = {};
  if (lecteurs === null) return { retours_stocks_sans_configuration: 1 };
  let ecriture = false;
  try {
    const retours = await lecteurs.lireRetours(new Date(maintenant.getTime() - JOURS_RETOURS * JOUR_MS));
    ecriture = true;
    comptes.retours_futurlog_lus = await depot.garderRetours(retours, maintenant);
  } catch (e) {
    const code = codeDe(e, ecriture);
    comptes[`retours_futurlog_echec_${code}`] = 1;
    journal(`retours Futurlog : relevé en échec (${code}), le dernier relevé est gardé`);
  }
  ecriture = false;
  try {
    const stocks = await lecteurs.lireStocks();
    ecriture = true;
    if (await depot.remplacerStocks(stocks, maintenant)) comptes.stocks_futurlog_lus = stocks.length;
    else {
      comptes.stocks_futurlog_vides = 1;
      journal('stocks Futurlog : réponse vide, le dernier relevé est gardé');
    }
  } catch (e) {
    const code = codeDe(e, ecriture);
    comptes[`stocks_futurlog_echec_${code}`] = 1;
    journal(`stocks Futurlog : relevé en échec (${code}), le dernier relevé est gardé`);
  }
  return comptes;
}

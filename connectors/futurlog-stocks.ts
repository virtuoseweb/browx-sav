// Stocks Futurlog (GetStocks), lecture seule. L'API la sert par un POST au corps vide `{}` (mesuré le 2026-12-02 : 843 produits, aucune écriture
// chez Futurlog) : ce fichier est à part de connectors/futurlog.ts pour que celui-ci reste « GET seul » par construction. Ici, UN chemin
// (GetStocks du marchand) et UN corps littéral, `{}` : aucun paramètre de l'appelant n'entre dans le corps (connectors/futurlog-stocks.test.ts).
// Forme : { Data: [ { Code, BarCode, AvailableQuantity, ReservedQuantity, BatchesStock: [ { Number, OnHandQuantity, SaleDeadline } ] } ], LogId }.
// Aucune donnée de cliente dans la réponse ; chaque produit est tout de même reconstruit champ par champ.
import { BORNES_RELEVE, ErreurAuthFuturlog, ErreurFuturlog, entier, estObjet, forme, leverRefusMetier, texte } from './futurlog.ts';
import type { BornesAppel, ConfigFuturlog } from './futurlog.ts';

export interface LotStock {
  numero: string | null; // Number
  quantite: number | null; // OnHandQuantity
  dateLimite: string | null; // SaleDeadline telle que reçue
}

export interface StockFuturlog {
  code: string; // Code (SKU)
  codeBarre: string | null;
  disponible: number | null; // AvailableQuantity ; null = illisible, jamais 0
  reserve: number | null; // ReservedQuantity
  lots: LotStock[];
}

const CORPS_VIDE = '{}';

function produit(brut: unknown, logId: number | null): StockFuturlog {
  if (!estObjet(brut)) throw forme(200, logId);
  const code = texte(brut.Code);
  if (code === null) throw forme(200, logId); // un produit sans code ne s'identifie pas
  const lots = brut.BatchesStock;
  if (lots !== undefined && lots !== null && !Array.isArray(lots)) throw forme(200, logId);
  return {
    code, codeBarre: texte(brut.BarCode), disponible: entier(brut.AvailableQuantity), reserve: entier(brut.ReservedQuantity),
    lots: (lots ?? []).map((l: unknown) => {
      if (!estObjet(l)) throw forme(200, logId);
      return { numero: texte(l.Number), quantite: entier(l.OnHandQuantity), dateLimite: texte(l.SaleDeadline) };
    }),
  };
}

// Corps décodé : { Data, LogId } ou tableau nu. Data absente ou nulle : liste vide (l'appelant ne remplace alors rien).
export function normaliserStocks(corps: unknown): StockFuturlog[] {
  if (Array.isArray(corps)) return corps.map((p) => produit(p, null));
  if (!estObjet(corps)) throw forme(200);
  const logId = typeof corps.LogId === 'number' ? corps.LogId : null;
  leverRefusMetier(corps, logId);
  if (corps.Data === undefined || corps.Data === null) return [];
  if (!Array.isArray(corps.Data)) throw forme(200, logId);
  return corps.Data.map((p) => produit(p, logId));
}

const attendre = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
export const attenteStocks = { baseMs: 500 };

// Un appel, réessayé sur erreur réseau, 429 et 5xx (`essais` fois au plus) ; 401 et 403 : refus d'accès, sans réessai.
export async function lireStocks(config: ConfigFuturlog, bornes: BornesAppel = BORNES_RELEVE): Promise<StockFuturlog[]> {
  const appeler = config.fetch ?? globalThis.fetch;
  const url = `${config.baseUrl.replace(/\/+$/, '')}/v2/Product/GetStocks/${encodeURIComponent(config.merchantCode)}`;
  const entetes = { 'X-FuturLog-Login': config.login, 'X-FuturLog-Key': config.apiKey, accept: 'application/json', 'content-type': 'application/json' };
  for (let tentative = 0; ; tentative++) {
    let res: Response | null = null;
    try {
      res = await appeler(url, { method: 'POST', headers: entetes, body: CORPS_VIDE, signal: AbortSignal.timeout(bornes.delaiMs) });
    } catch {
      if (tentative >= bornes.essais) throw new ErreurFuturlog(0, 'Futurlog : réseau indisponible', 'reseau');
    }
    if (res) {
      if (res.ok) {
        const statut = res.status;
        const corps = await res.json().catch(() => {
          throw forme(statut);
        });
        return normaliserStocks(corps);
      }
      const code = `HTTP_${res.status}`;
      if (res.status === 401 || res.status === 403) throw new ErreurAuthFuturlog(res.status, `Futurlog HTTP ${res.status}`, code);
      if ((res.status !== 429 && res.status < 500) || tentative >= bornes.essais) throw new ErreurFuturlog(res.status, `Futurlog HTTP ${res.status}`, code);
    }
    await attendre(attenteStocks.baseMs * 2 ** tentative);
  }
}

// Relevé des retours et des stocks Futurlog pour l'application (STOCKS-RETOURS-1202), appelé par le passage (jobs/passage.ts main, retoursStocksDuPassage,
// après les envois et les échéances) : jamais en rejeu, ni pour un fil ou une campagne ; un passage `manuels` relève aussi (deux lectures seules).
// Deux lectures seules (connectors/futurlog.ts lireRetours, GET ; connectors/futurlog-stocks.ts lireStocks, POST au corps vide sans effet) ; aucun geste,
// aucune écriture chez Futurlog. Chaque moitié est indépendante : une panne de l'une n'empêche pas l'autre.
// Une panne (réseau, HTTP, forme inattendue, refus d'accès compris, écriture en base) ne fait JAMAIS échouer le passage : un compte
// `retours_futurlog_echec_<code>` ou `stocks_futurlog_echec_<code>`, et l'écran garde le dernier relevé réussi avec sa date. Journal : comptes et codes.
// NOMS-PRODUITS-SKU-1202 : troisième moitié, indépendante, le relevé des variantes Shopify (SKU = code d'entrepôt, connectors/shopify-variantes.ts) pour nommer les
// produits de l'écran « Stocks ». Coupé par le réglage qui coupe déjà les lectures Shopify de fiches (`connaissance_fiches_actives`, lu AVANT tout appel : coupé,
// ni jeton ni requête), remplacé en entier seulement après une lecture complète et non vide ; panne ou refus d'accès : un compte `variantes_shopify_echec_<code>`.
// Bornes : une minute et un réessai par appel (connectors/futurlog.ts BORNES_RELEVE), loin du délai du passage.
import { ErreurFuturlog, JOURS_RETOURS, lireRetours } from '../connectors/futurlog.ts';
import type { ConfigFuturlog, RetourFuturlog } from '../connectors/futurlog.ts';
import { lireStocks } from '../connectors/futurlog-stocks.ts';
import { obtenirJeton, ErreurShopify } from '../connectors/shopify.ts';
import type { ConfigShopify } from '../connectors/shopify.ts';
import { lireVariantes } from '../connectors/shopify-variantes.ts';
import type { LectureVariantes } from '../connectors/shopify-variantes.ts';
import type { StockFuturlog } from '../connectors/futurlog-stocks.ts';
import type { Db } from '../store/db.ts';
import { garderRetours, remplacerStocks, remplacerVariantes, signalerColisRevenus, variantesAutorisees } from '../store/logistique.ts';
import type { BilanVariantes, ColisRevenu } from '../store/logistique.ts';
import type { DecisionEntree } from '../store/db.ts';
import { lireErreursCommandes } from '../connectors/futurlog.ts';
import { lireCommandesNonExpediees } from '../connectors/shopify-non-expediees.ts';
import { faitsDesCommandes, garderNonExpediees, nonExpedieesActives, nonExpedieesJours } from '../store/commandes-non-expediees.ts';
import { releverNonExpediees } from './commandes-non-expediees.ts';
import type { DepotNonExpediees, LecteursNonExpediees } from './commandes-non-expediees.ts';

const JOUR_MS = 86_400_000;

export interface DepotLogistique {
  garderRetours(retours: RetourFuturlog[], maintenant: Date): Promise<number>;
  remplacerStocks(stocks: StockFuturlog[], maintenant: Date): Promise<boolean>;
  // F9-TICKET-RETOUR-1202 : alerte « Colis revenu : remboursement à décider », une par retour (store/logistique.ts signalerColisRevenus). Absente : aucune alerte.
  signalerColisRevenus?(maintenant: Date): Promise<number>;
  // NOMS-PRODUITS-SKU-1202 : absent, aucun relevé de variantes (fermé par construction : `actives` et `remplacer` vont ensemble).
  variantes?: { actives(): Promise<boolean>; remplacer(v: LectureVariantes['variantes'], maintenant: Date): Promise<BilanVariantes | null> };
  // COMMANDES-NON-EXPEDIEES-1219 : commandes payées non expédiées (jobs/commandes-non-expediees.ts). Absent : aucun relevé.
  nonExpediees?: DepotNonExpediees;
}

// Alerte d'un colis revenu : exception urgente du fil (même mécanisme que les exceptions de l'exécuteur : jobs/actions.ts decisionException, appelée par
// jobs/passage.ts, seul importeur permis d'actions.ts ; clé `geste:retour:…`, PREFIXES_EXECUTEUR), une par retour (commande et date d'annonce). Aucun
// remboursement préparé : l'équipe décide.
export const MOTIF_COLIS_REVENU = 'colis_revenu_remboursement';
export const exceptionColisRevenu = (c: ColisRevenu): { cle: string; filId: string; motif: string; regle: string; urgente: boolean; demandeurHache: string | null } => ({
  cle: `geste:retour:${c.commande}:${c.annonceLe.toISOString()}`, filId: c.filId, motif: MOTIF_COLIS_REVENU,
  regle: 'décision 28 (2026-12-02) colis revenu', urgente: true, demandeurHache: c.demandeurHache,
});

// `alerte` : décision d'exception d'un colis revenu (jobs/passage.ts) ; absente, aucune alerte.
export const depotLogistiqueReel = (db: Db, alerte?: (c: ColisRevenu) => DecisionEntree): DepotLogistique => ({
  garderRetours: (r, m) => garderRetours(db, r, m),
  remplacerStocks: (s, m) => remplacerStocks(db, s, m),
  variantes: { actives: () => variantesAutorisees(db), remplacer: (v, m) => remplacerVariantes(db, v, m) },
  nonExpediees: { actives: () => nonExpedieesActives(db), jours: () => nonExpedieesJours(db), faits: (n, e) => faitsDesCommandes(db, n, e), garder: (l, m) => garderNonExpediees(db, l, m) },
  ...(alerte === undefined ? {} : { signalerColisRevenus: (m: Date) => signalerColisRevenus(db, alerte, m) }),
});

export interface LecteursLogistique {
  lireRetours(depuis: Date): Promise<RetourFuturlog[]>;
  lireStocks(): Promise<StockFuturlog[]>;
  lireVariantes?(): Promise<LectureVariantes>; // absent : aucun relevé de variantes (tests, passage sans accès Shopify)
  nonExpediees?: LecteursNonExpediees; // absent : aucun relevé des commandes non expédiées (tests, passage sans accès Shopify)
}

// `shopify` absent : pas de relevé de variantes. Le jeton est obtenu à chaque relevé, après le contrôle du réglage (jobs/retours-stocks releverRetoursEtStocks).
export const lecteursReels = (config: ConfigFuturlog, shopify?: ConfigShopify): LecteursLogistique => ({
  lireRetours: (depuis) => lireRetours(config, depuis),
  lireStocks: () => lireStocks(config),
  ...(shopify === undefined ? {} : {
    lireVariantes: async () => lireVariantes(shopify, (await obtenirJeton(shopify)).jeton),
    nonExpediees: { lireCommandes: async (m: Date) => lireCommandesNonExpediees(shopify, (await obtenirJeton(shopify)).jeton, m), lireErreurs: () => lireErreursCommandes(config) },
  }),
});

// Code court d'une panne : celui du connecteur (sûr par construction), sinon `base` pour une écriture refusée, sinon `interne`.
const codeDe = (e: unknown, ecriture: boolean): string => (e instanceof ErreurFuturlog || e instanceof ErreurShopify ? e.code : ecriture ? 'base' : 'interne');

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
  // F9-TICKET-RETOUR-1202 : colis revenus à signaler, sur le relevé gardé (celui de ce passage s'il a réussi, sinon le dernier) ; ne lève jamais.
  if (depot.signalerColisRevenus !== undefined) {
    try {
      const n = await depot.signalerColisRevenus(maintenant);
      if (n > 0) {
        comptes.colis_revenus_signales = n;
        journal(`retours Futurlog : ${n} colis revenu(s) signalé(s) à l'équipe`);
      }
    } catch {
      comptes.colis_revenus_signalement_en_echec = 1;
      journal('retours Futurlog : signalement des colis revenus en échec, repris au passage suivant');
    }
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
  // NOMS-PRODUITS-SKU-1202 : variantes Shopify. Réglage lu d'abord ; une panne (réglage illisible compris) ne fait jamais échouer le passage.
  if (lecteurs.lireVariantes !== undefined && depot.variantes !== undefined) {
    ecriture = false;
    try {
      if (!(await depot.variantes.actives())) {
        comptes.variantes_shopify_coupees = 1;
      } else {
        const lecture = await lecteurs.lireVariantes();
        if (!lecture.complet) {
          comptes.variantes_shopify_incompletes = 1;
          journal(`variantes Shopify : lecture incomplète (${lecture.pages} pages), le dernier relevé est gardé`);
        } else {
          ecriture = true;
          const bilan = await depot.variantes.remplacer(lecture.variantes, maintenant);
          if (bilan === null) {
            comptes.variantes_shopify_vides = 1;
            journal('variantes Shopify : aucun SKU lu, le dernier relevé est gardé');
          } else {
            comptes.variantes_shopify_lues = bilan.gardees;
            if (bilan.doublons > 0) comptes.variantes_shopify_doublons = bilan.doublons;
            if (bilan.sansSku > 0) comptes.variantes_shopify_sans_sku = bilan.sansSku;
          }
        }
      }
    } catch (e) {
      const code = codeDe(e, ecriture);
      comptes[`variantes_shopify_echec_${code}`] = 1;
      journal(`variantes Shopify : relevé en échec (${code}), le dernier relevé est gardé`);
    }
  }
  // COMMANDES-NON-EXPEDIEES-1219 : cinquième moitié, indépendante ; réglage lu avant tout appel, ne lève jamais.
  if (lecteurs.nonExpediees !== undefined && depot.nonExpediees !== undefined) Object.assign(comptes, await releverNonExpediees(depot.nonExpediees, lecteurs.nonExpediees, maintenant, journal));
  return comptes;
}

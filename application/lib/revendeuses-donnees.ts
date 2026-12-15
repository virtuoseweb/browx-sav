// Lignes de la page Revendeuses et de son export CSV : la même lecture pour les deux (store/revendeuses.ts), puis le calcul pur de lib/revendeuses.ts.
// Aucune écriture, aucun appel externe. Les textes des messages ne servent qu'au SIREN et à la TVA : ils ne sortent pas d'ici.
import { lireRevendeuses } from '../../store/revendeuses.ts';
import type { LectureRevendeuses } from '../../store/revendeuses.ts';
import { hrefFicheCliente } from './liaison-demande.ts';
import { nomAffiche } from './nom-affiche.ts';
import type { Role } from '../../store/reglages.ts';
import { agregerCommandes, extraireIdentifiants, statutRevendeuse } from './revendeuses.ts';
import type { EtatSiren, EtatTva, StatutRevendeuse } from './revendeuses.ts';

export interface LigneRevendeuse {
  nom: string;
  demandeLe: Date;
  nbDemandes: number;
  hrefDemande: string;
  hrefFiche: string | null;
  relie: boolean; // lien fiable avec une cliente Shopify
  aCommande: boolean | null; // null : pas de lien fiable
  nbCommandes: number | null;
  totalCentimes: number | null;
  totalIncomplet: boolean;
  derniereCommandeLe: Date | null;
  statut: StatutRevendeuse | null;
  siren: EtatSiren;
  tva: EtatTva;
}

export async function lignesRevendeuses(db: LectureRevendeuses, role: Role, maintenant: Date, hacher?: (v: string) => string): Promise<LigneRevendeuse[]> {
  const lues = await lireRevendeuses(db, hacher);
  return lues.map((r): LigneRevendeuse => {
    const noms = r.empreinte !== null && r.nomGarde !== null ? { [r.empreinte]: r.nomGarde } : null;
    const agr = r.commandes === null ? null : agregerCommandes(r.commandes, r.demandeLe);
    const ids = extraireIdentifiants(r.textes);
    return {
      nom: nomAffiche(noms, r.empreinte, role),
      demandeLe: r.demandeLe, nbDemandes: r.nbDemandes, hrefDemande: `/dossiers/${r.dossierId}`,
      hrefFiche: hrefFicheCliente({ identiteId: r.clientShopifyId, empreinte: r.empreinte }),
      relie: agr !== null,
      aCommande: agr === null ? null : agr.nombre > 0,
      nbCommandes: agr === null ? null : agr.nombre,
      totalCentimes: agr === null ? null : agr.totalCentimes,
      totalIncomplet: agr?.incomplet ?? false,
      derniereCommandeLe: agr?.derniereLe ?? null,
      statut: statutRevendeuse({ demandeLe: r.demandeLe, commandes: agr === null ? null : agr.nombre, derniereCommandeLe: agr?.derniereLe ?? null, maintenant }),
      siren: ids.siren, tva: ids.tva,
    };
  }).sort((a, b) => b.demandeLe.getTime() - a.demandeLe.getTime());
}

// Chiffre d'affaires des revendeuses reliées : somme des totaux TTC lus de leurs commandes depuis leur première demande (euros supposés : la boutique vend en EUR).
export function totauxRevendeuses(lignes: readonly LigneRevendeuse[]): { demandes: number; reliees: number; ontCommande: number; totalCentimes: number } {
  return {
    demandes: lignes.length, reliees: lignes.filter((l) => l.relie).length, ontCommande: lignes.filter((l) => l.aCommande === true).length,
    totalCentimes: lignes.reduce((s, l) => s + (l.totalCentimes ?? 0), 0),
  };
}

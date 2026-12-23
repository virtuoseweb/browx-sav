// Remboursement préparé (REMBOURSEMENT-PREPARE-1222, Brow.X, 2026-12-22, dossier 765 : « il devrait préparer le remboursement avec le geste à confirmer ») :
// l'équipe a annoncé à la cliente qu'elle la rembourse (core/redaction.ts remboursementAnnonce) et rien n'est fait dans Shopify. Le passage pose la fiche
// « à confirmer », comme si une personne avait rempli le bouton « Rembourser » (règle `demande_equipe`). Rien ne part d'ici : une personne valide.
// Une fiche seulement si : une seule commande est écrite dans la demande (jamais retrouvée par l'e-mail seul, arbitrage 9), payée en euros, jamais remboursée
// (un remboursement déjà fait est sans doute celui qui était annoncé), et aucune fiche de l'équipe n'existe pour elle (une fiche refusée ne revient pas).
import { sql } from 'drizzle-orm';
import { REGLE_EQUIPE, restantDemandeEquipe } from '../core/remboursement.ts';
import type { LectureMontants } from '../core/remboursement.ts';
import type { Db } from './db.ts';
import { creerFicheEquipe } from './remboursements.ts';

export interface AnnonceRemboursement { filId: string; sansPort: boolean }
export const MOTIF_ANNONCE = 'remboursement annoncé à la cliente dans la conversation';
export const MOTIF_ANNONCE_SANS_PORT = `${MOTIF_ANNONCE}, sans les frais de livraison`;

export async function preparerRemboursementAnnonce(
  db: Db, a: AnnonceRemboursement, o: { auteur: string; lireMontants: (commande: string) => Promise<LectureMontants | null> },
): Promise<string> {
  const lignes = await db.execute(sql`select distinct df.dossier_id as "dossierId", n.numero as commande
    from dossiers_fils df join decisions d on d.dossier_id = df.dossier_id cross join lateral unnest(d.numeros_extraits) as n(numero)
    where df.fil_id = ${a.filId}`) as unknown as { dossierId: number; commande: string }[];
  if (lignes.length !== 1 || !/^#\d{4,7}$/.test(lignes[0]!.commande)) return lignes.length === 0 ? 'sans_commande_ecrite' : 'plusieurs_commandes';
  const { dossierId, commande } = lignes[0]!;
  const [deja] = await db.execute(sql`select 1 from fiches_remboursement where commande = ${commande} and regle = ${REGLE_EQUIPE} limit 1`) as unknown as unknown[];
  if (deja !== undefined) return 'deja_preparee';
  const lu = await o.lireMontants(commande);
  if (lu === null) return 'commande_introuvable';
  const r = restantDemandeEquipe(lu);
  if (r.restant === null) return r.raison;
  if (r.dejaRembourse > 0) return 'deja_rembourse';
  if (a.sansPort && lu.port === null) return 'port_non_lu';
  const centimes = r.restant - (a.sansPort ? lu.port! : 0);
  if (centimes <= 0) return 'rien_a_rembourser';
  return (await creerFicheEquipe(db, {
    dossierId, commande, centimes, dejaRembourseCentimes: r.dejaRembourse, totalPayeCentimes: r.totalPaye, auteur: o.auteur, motif: a.sansPort ? MOTIF_ANNONCE_SANS_PORT : MOTIF_ANNONCE,
  })).issue;
}

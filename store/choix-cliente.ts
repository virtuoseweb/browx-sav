// CHOIX-CLIENTE-1225 (core/choix-cliente.ts) : la cliente a choisi ; la fiche « à confirmer » se prépare, une personne valide. Rien ne part d'ici.
//  - `renvoi` : fiche de renvoi d'une unité de l'article nommé (store/gestes.ts preparerRenvoiReel : position, doublons) ;
//  - `remboursement` : fiche du prix payé pour UNE unité de cet article (jamais la commande entière), sous les gardes d'une demande de l'équipe.
// Article non reconnu : aucune fiche, la demande reste « À confirmer » avec le choix dans la conversation. Même commande écrite dans la demande (arbitrage 9).
import { sql } from 'drizzle-orm';
import type { ChoixRecu, LigneCommande } from '../core/choix-cliente.ts';
import { REGLE_EQUIPE, restantDemandeEquipe } from '../core/remboursement.ts';
import type { LectureMontants } from '../core/remboursement.ts';
import type { Db } from './db.ts';
import { preparerRenvoiReel } from './gestes.ts';
import { creerFicheEquipe } from './remboursements.ts';

export const MOTIF_CHOIX = 'remboursement choisi par la cliente, prix d’une unité de l’article';
export async function preparerChoix(
  db: Db, c: ChoixRecu & { filId: string },
  o: { auteur: string; maintenant: Date; lignes: (commande: string) => Promise<readonly LigneCommande[] | null>; montants: (commande: string) => Promise<LectureMontants | null> },
): Promise<string> {
  if (c.article === null) return 'article_non_reconnu';
  const ecrites = await db.execute(sql`select distinct df.dossier_id as "dossierId" from dossiers_fils df join decisions d on d.dossier_id = df.dossier_id
    cross join lateral unnest(d.numeros_extraits) as n(numero) where df.fil_id = ${c.filId} and n.numero = ${c.commande}`) as unknown as { dossierId: number }[];
  if (ecrites.length !== 1) return 'sans_commande_ecrite';
  const { dossierId } = ecrites[0]!;
  const ligne = (await o.lignes(c.commande))?.[c.article];
  if (ligne === undefined) return 'article_non_reconnu';
  // Une fiche déjà faite, refusée ou en cours pour cette commande, d'une sorte ou de l'autre : une personne s'en occupe.
  const [deja] = await db.execute(sql`select 1 from gestes where commande = ${c.commande} and type = 'renvoi' and not simule union all select 1 from fiches_remboursement where commande = ${c.commande} and regle = ${REGLE_EQUIPE} and not simulee limit 1`) as unknown as unknown[];
  if (deja !== undefined) return 'deja_preparee';
  if (c.choix === 'renvoi') {
    if (ligne.sku === null || ligne.sku.trim() === '') return 'sku_vide';
    const r = await preparerRenvoiReel(db, { dossierId, auteur: o.auteur, constat: 'choix_cliente', lignes: [{ sku: ligne.sku.trim(), quantite: 1 }], commande: c.commande }, o.maintenant);
    return r.ok ? 'renvoi_prepare' : `renvoi_${r.code}`;
  }
  const lu = await o.montants(c.commande);
  if (lu === null) return 'commande_introuvable';
  const r = restantDemandeEquipe(lu);
  if (r.restant === null) return r.raison;
  const lignes = (lu.lignes as readonly { titre?: string; total: number | null; quantite?: number | null }[] | null)?.filter((l) => l.titre === ligne.titre) ?? [];
  const l = lignes[0];
  if (lignes.length !== 1 || l === undefined || l.total === null || l.quantite == null || l.quantite < 1) return 'prix_non_lu';
  const centimes = Math.floor(l.total / l.quantite);
  if (centimes <= 0 || centimes > r.restant) return 'montant_impossible';
  const f = await creerFicheEquipe(db, { dossierId, commande: c.commande, centimes, dejaRembourseCentimes: r.dejaRembourse, totalPayeCentimes: r.totalPaye, auteur: o.auteur, motif: MOTIF_CHOIX });
  return `remboursement_${f.issue}`;
}

// Remboursement demandé par une personne (REMBOURSEMENT-EQUIPE-1219) : contrôles côté serveur puis fiche `demande_equipe`, partagés par le bouton « Rembourser » d'une demande
// (commandes-rembourser.ts, fiche à valider ensuite) et par « Rembourser et prévenir la cliente » d'À confirmer (commandes-remboursement.ts, en une étape). Ordre : motif, montant
// lisible, case cochée qui porte CE montant, commande citée par la demande (relue en base), relecture dans Shopify (payée en euros, montant au plus ce qui reste).
import type { Db } from '../../store/db.ts';
import { montantDemandeEquipe, montantSaisi, motifDemande, restantDemandeEquipe } from '../../core/remboursement.ts';
import { creerFicheEquipe } from '../../store/remboursements.ts';
import { dossier, lecteurSql } from '../../store/vue-client.ts';
import { lireMontantsShopify } from './lecture-directe.ts';

const champ = (f: FormData, nom: string): string => {
  const v = f.get(nom);
  return typeof v === 'string' ? v : '';
};

// `ouvrir` : la base n'est ouverte qu'une fois la saisie contrôlée.
export async function preparerFicheEquipe(ouvrir: () => Db, f: FormData, auteur: string, dossierId: number): Promise<{ code: string; ficheId: number | null }> {
  const non = (code: string) => ({ code, ficheId: null });
  const motif = champ(f, 'motif');
  if (motifDemande(motif) === null) return non('motif_invalide');
  const saisi = champ(f, 'montant');
  const centimes = montantSaisi(saisi);
  if (centimes === null) return non('montant_invalide');
  if (champ(f, 'confirme') !== String(centimes)) return non('confirmation_requise');
  const db = ouvrir();
  const vue = await dossier(lecteurSql(db), dossierId);
  const commande = champ(f, 'commande');
  if (vue === null || !vue.dossier.commandes.includes(commande)) return non('commande_inconnue');
  const lu = await lireMontantsShopify(process.env, commande);
  if (lu.etat !== 'ok' || lu.valeur === null) return non('restant_inconnu');
  const r = restantDemandeEquipe(lu.valeur);
  if (r.restant === null) return non(r.raison === 'non_lu' ? 'restant_inconnu' : r.raison);
  // Page restée ouverte pendant qu'un remboursement partait (REMBOURSER-ET-PREVENIR-1225) : le reste affiché n'est plus le vrai, rien ne se crée ; jamais un second remboursement par mégarde.
  const vu = champ(f, 'restant');
  if (vu !== '' && vu !== String(r.restant)) return non('restant_change');
  const m = montantDemandeEquipe(saisi, r.restant);
  if (!m.ok) return non(m.code);
  const issue = await creerFicheEquipe(db, { dossierId, commande, centimes: m.centimes, dejaRembourseCentimes: r.dejaRembourse, totalPayeCentimes: r.totalPaye, auteur, motif });
  return { code: issue.issue, ficheId: issue.issue === 'fiche_ouverte' ? null : issue.id };
}

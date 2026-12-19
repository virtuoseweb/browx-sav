'use server';
// Bouton « Rembourser » de la page d'une demande (REMBOURSEMENT-EQUIPE-1219, demande de Brow.X du 2026-12-19) : une personne de l'équipe prépare un
// remboursement, total ou partiel, qui devient une fiche `demande_equipe` à valider (store/remboursements.ts creerFicheEquipe). Rien ne part vers
// Shopify d'ici : après « Je valide » sur la fiche, le service rembourse au clic en position « à confirmer » (jobs/actions.ts rembourserUne), sinon la
// personne le fait elle-même. Aucun texte n'est écrit à la cliente.
// Contrôles, tous côté serveur, dans cet ordre : session et rôle (comme commandes-remboursement.ts : hors liste, renvoi vers /connexion avant toute
// lecture de la base), motif, montant lisible, case cochée qui porte CE montant (une case cochée pour un autre montant ne vaut rien), commande citée par
// la demande (relue en base, jamais celle du formulaire seule), relecture de la commande dans Shopify (lib/lecture-directe.ts lireMontantsShopify) :
// payée en euros, ce qui reste à rembourser lu, montant au plus ce reste. Retour par `?rembourser=<code>` (liste fermée, REMBOURSER_EQUIPE.retours).
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../../auth.ts';
import { base } from '../../../../lib/base.ts';
import { lireMontantsShopify } from '../../../../lib/lecture-directe.ts';
import { montantDemandeEquipe, montantSaisi, motifDemande, restantDemandeEquipe } from '../../../../../core/remboursement.ts';
import { roleDe } from '../../../../../store/reglages.ts';
import { creerFicheEquipe } from '../../../../../store/remboursements.ts';
import { dossier, lecteurSql } from '../../../../../store/vue-client.ts';

const champ = (f: FormData, nom: string): string => {
  const v = f.get(nom);
  return typeof v === 'string' ? v : '';
};

async function preparer(f: FormData, auteur: string, dossierId: number): Promise<string> {
  const motif = champ(f, 'motif');
  if (motifDemande(motif) === null) return 'motif_invalide';
  const saisi = champ(f, 'montant');
  const centimes = montantSaisi(saisi);
  if (centimes === null) return 'montant_invalide';
  if (champ(f, 'confirme') !== String(centimes)) return 'confirmation_requise';
  const { db } = base();
  const vue = await dossier(lecteurSql(db), dossierId);
  const commande = champ(f, 'commande');
  if (vue === null || !vue.dossier.commandes.includes(commande)) return 'commande_inconnue';
  const lu = await lireMontantsShopify(process.env, commande);
  if (lu.etat !== 'ok' || lu.valeur === null) return 'restant_inconnu';
  const r = restantDemandeEquipe(lu.valeur);
  if (r.restant === null) return r.raison === 'non_lu' ? 'restant_inconnu' : r.raison;
  const m = montantDemandeEquipe(saisi, r.restant);
  if (!m.ok) return m.code;
  const issue = await creerFicheEquipe(db, { dossierId, commande, centimes: m.centimes, dejaRembourseCentimes: r.dejaRembourse, totalPayeCentimes: r.totalPaye, auteur, motif });
  return issue.issue;
}

export async function preparerRemboursementEquipe(f: FormData): Promise<void> {
  const session = await auth();
  const auteur = session?.user?.email ?? '';
  if (roleDe(auteur, autorisee(auteur), process.env.ADRESSES_ADMIN) === null) redirect('/connexion');
  const brut = champ(f, 'dossier');
  if (!/^\d{1,9}$/.test(brut)) redirect('/remboursements');
  const dossierId = Number(brut);
  const code = await preparer(f, auteur, dossierId);
  revalidatePath('/', 'layout');
  redirect(`/dossiers/${dossierId}?rembourser=${code}`); // hors de tout try : redirect lève NEXT_REDIRECT
}

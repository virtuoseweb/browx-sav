'use server';
// « Noter un litige Futurlog » depuis la page d'une demande (LITIGES-FUTURLOG-1222). Session et rôle avant toute lecture, comme commandes-rembourser.ts ;
// cause et montant validés ici ; la commande doit être citée par la demande (relue en base). Rien ne part vers Futurlog ni vers la cliente.
// Retour par `?litige=<code>` (liste fermée, LITIGES.notes).
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../../auth.ts';
import { base } from '../../../../lib/base.ts';
import { champ, montantFacultatif } from '../../../../lib/litiges-saisie.ts';
import { estCause } from '../../../../../core/litiges.ts';
import { roleDe } from '../../../../../store/reglages.ts';
import { creerLitige, tableLitigesPresente } from '../../../../../store/litiges.ts';
import { dossier, lecteurSql } from '../../../../../store/vue-client.ts';

async function noter(f: FormData, auteur: string, dossierId: number): Promise<string> {
  const cause = champ(f, 'cause');
  if (!estCause(cause)) return 'cause_invalide';
  const montant = montantFacultatif(champ(f, 'montant'));
  if (!montant.ok) return 'montant_invalide';
  const { db } = base();
  if (!(await tableLitigesPresente(db))) return 'indisponible';
  const vue = await dossier(lecteurSql(db), dossierId);
  const commande = champ(f, 'commande');
  if (vue === null || !vue.dossier.commandes.includes(commande)) return 'commande_inconnue';
  const r = await creerLitige(db, { commande, cause, montantCentimes: montant.centimes, dossierId, auteur });
  return r.issue === 'cree' ? 'ajoute' : 'existe';
}

export async function noterLitige(f: FormData): Promise<void> {
  const session = await auth();
  const auteur = session?.user?.email ?? '';
  if (roleDe(auteur, autorisee(auteur), process.env.ADRESSES_ADMIN) === null) redirect('/connexion');
  const brut = champ(f, 'dossier');
  if (!/^\d{1,9}$/.test(brut)) redirect('/litiges');
  const dossierId = Number(brut);
  const code = await noter(f, auteur, dossierId);
  revalidatePath('/', 'layout');
  redirect(`/dossiers/${dossierId}?litige=${code}`); // hors de tout try : redirect lève NEXT_REDIRECT
}

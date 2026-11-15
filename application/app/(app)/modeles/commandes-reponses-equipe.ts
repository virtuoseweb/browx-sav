'use server';
// Server Actions des réponses enregistrées par l'équipe (lot « Répondre », page /modeles) : renommer, supprimer. Chacune relit la session côté
// serveur (une action se poste sans passer par la page) ; l'équipe et l'administration y ont droit. Ces textes ne partent jamais seuls : les
// modifier ou les retirer ne change aucun envoi (store/reponses-equipe.ts, usage manuel seulement).
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { renommerReponse, supprimerReponse } from '../../../../store/reponses-equipe.ts';
import { roleDe } from '../../../../store/reglages.ts';

async function membre(): Promise<void> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  if (roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN) === null) redirect('/connexion');
}

const champ = (f: FormData, nom: string): string => {
  const v = f.get(nom);
  return typeof v === 'string' ? v : '';
};
const identifiant = (f: FormData): number | null => (/^\d{1,9}$/.test(champ(f, 'id')) ? Number(champ(f, 'id')) : null);

export async function renommer(f: FormData): Promise<void> {
  await membre();
  const id = identifiant(f);
  const issue = id === null ? null : await renommerReponse(base().db, id, champ(f, 'titre'));
  revalidatePath('/modeles');
  redirect(`/modeles?reponse=${issue === null ? 'introuvable' : issue.ok ? 'renommee' : issue.code === 'titre_invalide' ? 'titre' : 'introuvable'}`);
}

export async function supprimer(f: FormData): Promise<void> {
  await membre();
  const id = identifiant(f);
  // La case de confirmation est vérifiée ici aussi : une action se poste sans passer par la page.
  const issue = id === null || champ(f, 'confirme') !== 'oui' ? null : await supprimerReponse(base().db, id);
  revalidatePath('/modeles');
  redirect(`/modeles?reponse=${issue !== null && issue.ok ? 'supprimee' : 'introuvable'}`);
}

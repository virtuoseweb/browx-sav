'use server';
// Server Action de l'avis de l'équipe sur une carte « Le service aurait… » : « C'est juste » ou « À corriger » (avec ce qu'il aurait fallu faire,
// dans une liste fermée, et une phrase). Ouverte à toute l'équipe connectée, administration comprise : la session et le rôle sont relus côté serveur
// (une action se poste sans passer par la page). Rien ne part dehors et aucun réglage ne change : l'avis est un simple état de vue que ni le routeur,
// ni un envoi, ni le disjoncteur ne lisent. Le corps (carte de la demande, écriture, adresse de retour) est lib/avis-action.ts, exécuté sur base
// réelle par son spec ; ici, seulement la session (avant tout accès à la base) et la redirection.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../../auth.ts';
import { traiterAvis } from '../../../../lib/avis-action.ts';
import { base } from '../../../../lib/base.ts';
import { roleDe } from '../../../../../store/reglages.ts';

async function membre(): Promise<string> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  if (roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN) === null) redirect('/connexion');
  return adresse;
}

export async function donnerAvis(f: FormData): Promise<void> {
  const auteur = await membre();
  const { db } = base();
  const issue = await traiterAvis(db, auteur, f);
  if (issue.ecrit && issue.dossierId !== null) revalidatePath('/', 'layout'); // un avis fermant peut changer le groupe de la demande
  redirect(issue.url); // hors de tout try : redirect lève NEXT_REDIRECT
}

'use server';
// Notes internes de l'équipe sur une demande (NOTES-EQUIPE-1221, réunion du 21/12). Rien ne part à la cliente. Chaque action relit la session côté serveur.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../../auth.ts';
import { base } from '../../../../lib/base.ts';
import { ajouterNote, retirerNote } from '../../../../../store/notes-dossiers.ts';
import { roleDe } from '../../../../../store/reglages.ts';

async function membre(): Promise<string> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  if (roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN) === null) redirect('/connexion');
  return adresse;
}
const entier = (f: FormData, nom: string): number | null => {
  const v = f.get(nom);
  return typeof v === 'string' && /^\d{1,9}$/.test(v) ? Number(v) : null;
};

export async function enregistrerNote(f: FormData): Promise<void> {
  const auteur = await membre();
  const dossierId = entier(f, 'dossier');
  if (dossierId === null) redirect('/dossiers');
  const note = f.get('note');
  await ajouterNote(base().db, { dossierId, note: typeof note === 'string' ? note : '', auteur });
  revalidatePath(`/dossiers/${dossierId}`);
  redirect(`/dossiers/${dossierId}#notes`);
}

export async function supprimerNote(f: FormData): Promise<void> {
  await membre();
  const dossierId = entier(f, 'dossier');
  const id = entier(f, 'id');
  if (dossierId === null || id === null) redirect('/dossiers');
  await retirerNote(base().db, { dossierId, id });
  revalidatePath(`/dossiers/${dossierId}`);
  redirect(`/dossiers/${dossierId}#notes`);
}

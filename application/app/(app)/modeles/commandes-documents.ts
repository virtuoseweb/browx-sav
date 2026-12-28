'use server';
// Server Actions de la liste « Documents à joindre » (DOCUMENTS-EQUIPE-1228, /modeles/documents) : ajouter, renommer, retirer. Session relue à chaque geste ; toute
// l'équipe y a droit. Un document ne part jamais d'ici : il se coche dans « Répondre ».
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { PAGE_DOCUMENTS, REFUS_FICHIER } from '../../../lib/vocabulaire-factures.ts';
import { ajouterDocumentEquipe, renommerDocumentEquipe, retirerDocumentEquipe } from '../../../../store/documents-equipe.ts';
import { roleDe } from '../../../../store/reglages.ts';

async function membre(): Promise<string> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  if (roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN) === null) redirect('/connexion');
  return adresse;
}
const champ = (f: FormData, nom: string): string => {
  const v = f.get(nom);
  return typeof v === 'string' ? v : '';
};
const numero = (f: FormData): number | null => (/^\d{1,9}$/.test(champ(f, 'id')) ? Number(champ(f, 'id')) : null);
function finir(info: keyof typeof PAGE_DOCUMENTS.retour): never {
  revalidatePath('/', 'layout');
  redirect(`/modeles/documents?info=${info}`);
}

export async function ajouterDocument(_avant: { refus: string | null }, f: FormData): Promise<{ refus: string | null }> {
  const auteur = await membre();
  const fichier = f.get('fichier');
  if (!(fichier instanceof File) || fichier.size === 0) return { refus: PAGE_DOCUMENTS.sansFichier };
  const contenu = new Uint8Array(await fichier.arrayBuffer());
  const r = await ajouterDocumentEquipe(base().db, { titre: champ(f, 'titre'), nom: fichier.name, contenu, auteur }).catch(() => null);
  if (r === null) return { refus: PAGE_DOCUMENTS.indisponible };
  if (!r.ok) return { refus: r.code in REFUS_FICHIER ? REFUS_FICHIER[r.code as keyof typeof REFUS_FICHIER] : PAGE_DOCUMENTS.retour[r.code as 'titre_invalide' | 'liste_pleine'] };
  return finir('ajoute');
}

export async function renommerDocument(f: FormData): Promise<void> {
  await membre();
  const id = numero(f);
  const r = id === null ? null : await renommerDocumentEquipe(base().db, id, champ(f, 'titre'));
  finir(r === null ? 'introuvable' : r.ok ? 'renomme' : r.code === 'titre_invalide' ? 'titre_invalide' : 'introuvable');
}

export async function retirerDocument(f: FormData): Promise<void> {
  await membre();
  const id = numero(f);
  // La case de confirmation est vérifiée ici aussi : une action se poste sans passer par la page.
  const r = id === null || champ(f, 'confirme') !== 'oui' ? null : await retirerDocumentEquipe(base().db, id);
  finir(r?.ok === true ? 'retire' : 'introuvable');
}

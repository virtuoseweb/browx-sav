'use server';
// Server Action de l'écran « Données » : purge des messages Gmail gardés en base (fils_gardes seulement). Relit la session et le rôle côté serveur ;
// les règles (administration, date d'au moins 30 jours, confirmation, journal) sont dans store/fils-gardes.ts (purgerFilsJournalise).
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { roleDe } from '../../../../store/reglages.ts';
import { purgerFilsJournalise } from '../../../../store/fils-gardes.ts';

const champ = (f: FormData, nom: string): string => {
  const v = f.get(nom);
  return typeof v === 'string' ? v : '';
};

export async function purgerMessages(f: FormData): Promise<void> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  const role = roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN);
  if (role === null) redirect('/connexion');
  const date = champ(f, 'avant');
  const issue = await purgerFilsJournalise(base().db, { auteur: adresse, role, date, confirme: champ(f, 'confirme') === 'oui' });
  revalidatePath('/donnees');
  const q = new URLSearchParams({ avant: date, ...('refus' in issue ? { refus: issue.refus } : { retires: String(issue.retires) }) });
  redirect(`/donnees?${q.toString()}`); // hors de tout try : redirect lève NEXT_REDIRECT
}

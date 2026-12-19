'use server';
// Écrire à Futurlog depuis le dossier (FIL-FUTURLOG-1218) : nouveau ticket lié à une commande du dossier, ou réponse dans un de ses tickets. L'application
// n'appelle jamais Futurlog : elle écrit l'intention (store/tickets-manuels.ts) et lance un passage `manuels`, qui l'envoie sous la porte des envois de
// l'équipe. Chaque action relit la session côté serveur.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../../auth.ts';
import { base } from '../../../../lib/base.ts';
import { jetonDeclencheur, lancerPassage } from '../../../../lib/declencheur.ts';
import { journaliserLancementManuel, noterIssueLancement, roleDe } from '../../../../../store/reglages.ts';
import { resteACompleter } from '../../../../../core/a-completer.ts';
import { annulerTicketManuel, demanderTicketManuel } from '../../../../../store/tickets-manuels.ts';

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
const entier = (f: FormData, nom: string): number | null => (/^\d{1,9}$/.test(champ(f, nom)) ? Number(champ(f, nom)) : null);

export async function ecrireAFuturlog(f: FormData): Promise<void> {
  const auteur = await membre();
  const dossierId = entier(f, 'dossier');
  if (dossierId === null) redirect('/dossiers');
  const retour = `/dossiers/${dossierId}`;
  const { db } = base();
  const cible = champ(f, 'ticket');
  if (resteACompleter(champ(f, 'texte')) || resteACompleter(champ(f, 'sujet'))) redirect(`${retour}?futurlog=a_completer#futurlog`);
  const issue = await demanderTicketManuel(db, cible !== ''
    ? { dossierId, auteur, texte: champ(f, 'texte'), ticketCible: cible }
    : { dossierId, auteur, texte: champ(f, 'texte'), commande: champ(f, 'commande'), sujet: champ(f, 'sujet') });
  if (!issue.ok) redirect(`${retour}?futurlog=${issue.code}#futurlog`);
  revalidatePath(retour);
  const jeton = jetonDeclencheur(process.env);
  if (jeton === null) redirect(`${retour}?futurlog=attente#futurlog`);
  const id = await journaliserLancementManuel(db, { auteur });
  const lancement = await lancerPassage(jeton, 'manuels');
  await noterIssueLancement(db, id, lancement);
  redirect(`${retour}?futurlog=${lancement === 'accepte' ? 'planifie' : 'attente'}#futurlog`);
}

export async function annulerMessageFuturlog(f: FormData): Promise<void> {
  const auteur = await membre();
  const dossierId = entier(f, 'dossier');
  const id = entier(f, 'id');
  if (dossierId === null) redirect('/dossiers');
  const ok = id !== null && await annulerTicketManuel(base().db, id, dossierId, auteur);
  revalidatePath(`/dossiers/${dossierId}`);
  redirect(`/dossiers/${dossierId}?futurlog=${ok ? 'annule' : 'deja_parti'}#futurlog`);
}

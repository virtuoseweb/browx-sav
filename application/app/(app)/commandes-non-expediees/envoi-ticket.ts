'use server';
// Ticket Futurlog demandé depuis « Commandes non expédiées » (COMMANDES-NON-EXPEDIEES-1219) : la personne a relu et clique « Envoyer à Futurlog ». L'application
// n'appelle jamais Futurlog : elle écrit l'intention (store/tickets-commandes.ts, refus si la commande a déjà un ticket) et lance un passage `manuels`, qui
// l'envoie sous la porte des envois de l'équipe (jobs/tickets-manuels.ts). La session est relue côté serveur.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { jetonDeclencheur, lancerPassage } from '../../../lib/declencheur.ts';
import { journaliserLancementManuel, noterIssueLancement, roleDe } from '../../../../store/reglages.ts';
import { resteACompleter } from '../../../../core/a-completer.ts';
import { demanderTicketCommande } from '../../../../store/tickets-commandes.ts';

const RETOUR = '/commandes-non-expediees';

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

export async function envoyerTicketCommande(f: FormData): Promise<void> {
  const auteur = await membre();
  if (resteACompleter(champ(f, 'texte')) || resteACompleter(champ(f, 'sujet'))) redirect(`${RETOUR}?ticket=a_completer`);
  const { db } = base();
  const issue = await demanderTicketCommande(db, { auteur, texte: champ(f, 'texte'), commande: champ(f, 'commande'), sujet: champ(f, 'sujet') });
  if (!issue.ok) redirect(`${RETOUR}?ticket=${issue.code === 'deja_planifie' ? 'deja_planifie' : 'refus'}`);
  revalidatePath(RETOUR);
  const jeton = jetonDeclencheur(process.env);
  if (jeton === null) redirect(`${RETOUR}?ticket=attente`);
  const id = await journaliserLancementManuel(db, { auteur });
  const lancement = await lancerPassage(jeton, 'manuels');
  await noterIssueLancement(db, id, lancement);
  redirect(`${RETOUR}?ticket=${lancement === 'accepte' ? 'planifie' : 'attente'}`);
}

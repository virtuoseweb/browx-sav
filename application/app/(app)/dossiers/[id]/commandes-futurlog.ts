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
import { annulerTicketManuel, demanderTicketManuel, tablePiecesPresente } from '../../../../../store/tickets-manuels.ts';
import { choisirPieces, lirePiecesDeLaCliente } from '../../../../lib/pieces-futurlog.ts';
import { generaliserProduits } from '../../../../lib/modeles-futurlog.ts';
import { creerModeleFuturlogEquipe, generaliser, titreDe } from '../../../../../store/modeles-futurlog-equipe.ts';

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
  // PIECES-FUTURLOG-1225 : les cases postent des empreintes, retrouvées ici parmi les pièces de la cliente ; une seule inconnue, rien ne part.
  const postees = f.getAll('piece').filter((x): x is string => typeof x === 'string');
  const choix = choisirPieces(postees, postees.length === 0 ? [] : await lirePiecesDeLaCliente(db, dossierId, process.env));
  if (!choix.ok) redirect(`${retour}?futurlog=${choix.code}#futurlog`);
  if (choix.pieces.length > 0 && !(await tablePiecesPresente(db))) redirect(`${retour}?futurlog=pieces_pas_encore#futurlog`);
  const issue = await demanderTicketManuel(db, cible !== ''
    ? { dossierId, auteur, texte: champ(f, 'texte'), pieces: choix.pieces, ticketCible: cible }
    : { dossierId, auteur, texte: champ(f, 'texte'), pieces: choix.pieces, commande: champ(f, 'commande'), sujet: champ(f, 'sujet') });
  if (!issue.ok) redirect(`${retour}?futurlog=${issue.code}#futurlog`);
  // Réunion du 21/12 : case « Garder comme réponse type Futurlog » : le message parti (n° de commande et de ticket remplacés par des variables) est
  // proposé ensuite dans « Réponses types Futurlog ». Un échec d'enregistrement ne retient jamais le message : il est dit dans la note.
  let garde = '';
  if (champ(f, 'garder') === 'oui') {
    const sujet = cible !== '' ? null : champ(f, 'sujet');
    const commande = cible !== '' ? champ(f, 'commande_ticket') : champ(f, 'commande');
    const texte = generaliser(generaliserProduits(champ(f, 'texte')), { commande: commande === '' ? null : commande, ticket: cible === '' ? null : cible });
    const r = await creerModeleFuturlogEquipe(db, {
      titre: champ(f, 'titre_modele').trim() !== '' ? champ(f, 'titre_modele') : titreDe(sujet, champ(f, 'texte')),
      sujet: sujet === null ? null : generaliser(sujet, { commande: commande === '' ? null : commande, ticket: null }), texte, auteur,
    }).catch(() => ({ ok: false as const, code: 'texte_invalide' as const }));
    garde = r.ok ? '&modele=garde' : '&modele=refuse';
  }
  revalidatePath('/', 'layout'); // réunion du 21/12 : la demande passe « À Futurlog de répondre » dès le clic ; compteurs du menu et onglets relus
  const jeton = jetonDeclencheur(process.env);
  if (jeton === null) redirect(`${retour}?futurlog=attente${garde}#futurlog`);
  const id = await journaliserLancementManuel(db, { auteur });
  const lancement = await lancerPassage(jeton, 'manuels');
  await noterIssueLancement(db, id, lancement);
  redirect(`${retour}?futurlog=${lancement === 'accepte' ? 'planifie' : 'attente'}${garde}#futurlog`);
}

export async function annulerMessageFuturlog(f: FormData): Promise<void> {
  const auteur = await membre();
  const dossierId = entier(f, 'dossier');
  const id = entier(f, 'id');
  if (dossierId === null) redirect('/dossiers');
  const ok = id !== null && await annulerTicketManuel(base().db, id, dossierId, auteur);
  revalidatePath('/', 'layout');
  redirect(`/dossiers/${dossierId}?futurlog=${ok ? 'annule' : 'deja_parti'}#futurlog`);
}

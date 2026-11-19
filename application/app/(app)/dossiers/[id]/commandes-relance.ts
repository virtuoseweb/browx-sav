'use server';
// Server Actions du lot L7a (docs/application.md §3), session relue côté serveur : « Relancer le flux » ouvert à l'équipe (lot L15), levées réservées à l'administration :
// - « Relancer le flux » : contrôles (lib/relance-fil.ts), intention journalisée (`relance_fil`), puis passage `fil` lancé par lib/declencheur.ts ;
//   l'issue de l'appel GitHub est notée sur la même ligne de journal. Le passage refait les contrôles avant de décider.
// - « Lever le blocage » : un envoi manuel `ambigu` devient `annule` après vérification déclarée dans Gmail, journalisé (`envoi_manuel_leve`) ;
//   lot L14 : de même pour un envoi AUTOMATIQUE `ambigu` (leverEnvoi, `envoi_automatique_leve`).
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../../auth.ts';
import { base } from '../../../../lib/base.ts';
import { jetonDeclencheur, lancerPassage } from '../../../../lib/declencheur.ts';
import { outilsEnvoiManuelReels } from '../../../../lib/envoi-manuel.ts';
import { controlerRelance, depotRelanceReel } from '../../../../lib/relance-fil.ts';
import { RefusReglage, journaliserRelanceFil, leverBlocageEnvoi, leverBlocageManuel, leverTicketAmbigu, noterIssueLancement, roleDe } from '../../../../../store/reglages.ts';
import type { Role } from '../../../../../store/reglages.ts';

async function membre(): Promise<{ adresse: string; role: Role }> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  const role = roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN);
  if (role === null) redirect('/connexion');
  return { adresse, role };
}

const champ = (f: FormData, nom: string): string => {
  const v = f.get(nom);
  return typeof v === 'string' ? v : '';
};
const entier = (f: FormData, nom: string): number | null => {
  const v = champ(f, nom);
  return /^\d{1,9}$/.test(v) ? Number(v) : null;
};

export async function relancer(f: FormData): Promise<void> {
  const { adresse, role } = await membre();
  const dossierId = entier(f, 'dossier');
  if (dossierId === null) redirect('/dossiers');
  const retour = `/dossiers/${dossierId}`;
  const filId = champ(f, 'fil');
  const { db } = base();
  const controle = await controlerRelance(depotRelanceReel(db), outilsEnvoiManuelReels(process.env), {
    role, confirme: champ(f, 'confirme') === 'oui', dossierId, filId,
  });
  // Contre-revue L14 : le refus « réponse en cours sur un autre fil » de la RELANCE a son libellé (un ticket F1 y bloque, pas pour un message manuel).
  if (!controle.ok) redirect(`${retour}?refus=${controle.code === 'reponse_en_cours_autre_fil' ? 'relance_reponse_en_cours_autre_fil' : controle.code}`);
  const jeton = jetonDeclencheur(process.env);
  if (jeton === null) redirect(`${retour}?refus=jeton_absent`);
  let id: number;
  try {
    id = await journaliserRelanceFil(db, { auteur: adresse, role, filId });
  } catch (e) {
    if (!(e instanceof RefusReglage)) throw e;
    redirect(`${retour}?refus=${e.code}`);
  }
  // Intention journalisée : l'appel part une fois ; son issue (ou « ambigu ») est notée sur la même ligne.
  const issue = await lancerPassage(jeton, { mode: 'fil', fil: filId });
  await noterIssueLancement(db, id, issue);
  revalidatePath('/', 'layout'); // la barre d'état et les pastilles du menu (layout) se relisent : sans cela, elles gardent l'état d'avant jusqu'au rechargement (lot L13)
  redirect(`${retour}?relance=${issue}`); // hors de tout try : redirect lève NEXT_REDIRECT
}

export async function lever(f: FormData): Promise<void> {
  const { adresse, role } = await membre();
  const dossierId = entier(f, 'dossier');
  const id = entier(f, 'id');
  if (dossierId === null) redirect('/dossiers');
  const retour = `/dossiers/${dossierId}`;
  if (id === null) redirect(`${retour}?refus=ligne_inconnue`);
  let cible: string;
  try {
    const issue = await leverBlocageManuel(base().db, { auteur: adresse, role, id, dossierId, verifie: champ(f, 'verifie') === 'oui' });
    cible = issue === 'leve' ? `${retour}?manuel=leve` : `${retour}?refus=plus_ambigu`;
  } catch (e) {
    if (!(e instanceof RefusReglage)) throw e;
    cible = `${retour}?refus=${e.code}`;
  }
  revalidatePath('/', 'layout'); // la barre d'état et les pastilles du menu (layout) se relisent : sans cela, elles gardent l'état d'avant jusqu'au rechargement (lot L13)
  redirect(cible);
}

// Lot L14 : levée d'un envoi automatique `ambigu`, sur le modèle exact de `lever` (admin, case de vérification, journal, même transaction).
export async function leverEnvoi(f: FormData): Promise<void> {
  const { adresse, role } = await membre();
  const dossierId = entier(f, 'dossier');
  const id = entier(f, 'id');
  if (dossierId === null) redirect('/dossiers');
  const retour = `/dossiers/${dossierId}`;
  if (id === null) redirect(`${retour}?refus=ligne_inconnue`);
  let cible: string;
  try {
    const issue = await leverBlocageEnvoi(base().db, { auteur: adresse, role, id, dossierId, verifie: champ(f, 'verifie') === 'oui' });
    cible = issue === 'leve' ? `${retour}?manuel=leve_envoi` : `${retour}?refus=plus_ambigu`;
  } catch (e) {
    if (!(e instanceof RefusReglage)) throw e;
    cible = `${retour}?refus=${e.code}`;
  }
  revalidatePath('/', 'layout');
  redirect(cible);
}

// LEVEE-TICKET-AMBIGU (lot C) : levée d'un ticket Futurlog `prevu` ou `ambigu`, sur le modèle de `leverEnvoi` (admin, case de vérification, journal,
// même transaction). Aucun appel à Futurlog.
export async function leverTicket(f: FormData): Promise<void> {
  const { adresse, role } = await membre();
  const dossierId = entier(f, 'dossier');
  const id = entier(f, 'id');
  if (dossierId === null) redirect('/dossiers');
  const retour = `/dossiers/${dossierId}`;
  if (id === null) redirect(`${retour}?refus=ligne_inconnue`);
  let cible: string;
  try {
    const issue = await leverTicketAmbigu(base().db, { auteur: adresse, role, id, dossierId, verifie: champ(f, 'verifie') === 'oui' });
    cible = issue === 'leve' ? `${retour}?manuel=leve_ticket` : `${retour}?refus=ticket_plus_ambigu`;
  } catch (e) {
    if (!(e instanceof RefusReglage)) throw e;
    cible = `${retour}?refus=${e.code === 'verification_requise' ? 'verification_futurlog' : e.code}`;
  }
  revalidatePath('/', 'layout');
  redirect(cible);
}

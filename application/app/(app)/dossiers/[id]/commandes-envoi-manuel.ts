'use server';
// Server Actions de l'envoi manuel (docs/application.md §3, lot L6). Chacune relit la session côté serveur (une action se poste sans passer par
// la page). Les règles (texte, réglages, fil, ordre des écritures) sont dans lib/envoi-manuel.ts ; ici, seulement l'appel, le lancement d'un
// passage `manuels` (réconciliation et envois manuels seulement : aucun fil n'est décidé, aucun curseur n'avance) et la redirection. L'application n'envoie rien.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../../auth.ts';
import { base } from '../../../../lib/base.ts';
import { jetonDeclencheur, lancerPassage } from '../../../../lib/declencheur.ts';
import { annulerEnvoiManuel, depotEnvoiManuelReel, outilsEnvoiManuelReels, preparerEnvoiManuel } from '../../../../lib/envoi-manuel.ts';
import { journaliserLancementManuel, noterIssueLancement, roleDe } from '../../../../../store/reglages.ts';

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
const entier = (f: FormData, nom: string): number | null => {
  const v = champ(f, nom);
  return /^\d{1,9}$/.test(v) ? Number(v) : null;
};

export async function repondre(f: FormData): Promise<void> {
  const auteur = await membre();
  const dossierId = entier(f, 'dossier');
  if (dossierId === null) redirect('/dossiers');
  const retour = `/dossiers/${dossierId}`;
  const { db } = base();
  const issue = await preparerEnvoiManuel(depotEnvoiManuelReel(db), outilsEnvoiManuelReels(process.env), {
    auteur, dossierId, filId: champ(f, 'fil'), texte: champ(f, 'texte'),
  });
  if (issue.issue === 'refus') redirect(`${retour}?refus=${issue.code}`);
  revalidatePath('/', 'layout'); // la barre d'état et les pastilles du menu (layout) se relisent : sans cela, elles gardent l'état d'avant jusqu'au rechargement (lot L13) (la pastille Exceptions compte une suite planifiée)
  // Demande acceptée : un passage est lancé tout de suite ; sans jeton, la ligne attend le prochain passage planifié.
  const jeton = jetonDeclencheur(process.env);
  const depart = `&depart=${issue.departAu}`;
  if (jeton === null) redirect(`${retour}?manuel=attente_planifie${depart}`);
  const id = await journaliserLancementManuel(db, { auteur });
  const lancement = await lancerPassage(jeton, 'manuels');
  await noterIssueLancement(db, id, lancement);
  redirect(`${retour}?manuel=${lancement === 'accepte' ? 'planifie' : 'attente_planifie'}${depart}`); // hors de tout try : redirect lève NEXT_REDIRECT
}

export async function annuler(f: FormData): Promise<void> {
  const auteur = await membre();
  const dossierId = entier(f, 'dossier');
  const id = entier(f, 'id');
  if (dossierId === null) redirect('/dossiers');
  const retour = `/dossiers/${dossierId}`;
  if (id === null) redirect(`${retour}?refus=ligne_inconnue`);
  const issue = await annulerEnvoiManuel(depotEnvoiManuelReel(base().db), outilsEnvoiManuelReels(process.env), { auteur, dossierId, id });
  revalidatePath('/', 'layout'); // la barre d'état et les pastilles du menu (layout) se relisent : sans cela, elles gardent l'état d'avant jusqu'au rechargement (lot L13)
  redirect(issue.issue === 'refus' ? `${retour}?refus=${issue.code}` : `${retour}?manuel=annule`);
}

'use server';
// Server Action de l'avis de l'équipe sur une carte « Le service aurait… » : « C'est juste » ou « À corriger » (avec ce qu'il aurait fallu faire,
// dans une liste fermée, et une phrase). Ouverte à toute l'équipe connectée, administration comprise : la session et le rôle sont relus côté serveur
// (une action se poste sans passer par la page). Rien ne part dehors et aucun réglage ne change : l'avis est un simple état de vue que ni le routeur,
// ni un envoi, ni le disjoncteur ne lisent. Un avis par personne et par carte, modifiable (store/revue-simulations.ts ecrireAvis). La carte doit
// être l'une de celles de la demande affichée : un avis posté pour une autre demande est refusé. Retour : la page de la demande, par un code court.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../../auth.ts';
import { base } from '../../../../lib/base.ts';
import { lireId } from '../../../../lib/filtres.ts';
import { RefusAvis, cleDeCible, ecrireAvis, lireCartes } from '../../../../../store/revue-simulations.ts';
import { roleDe } from '../../../../../store/reglages.ts';
import { dossier as vueDossier, lecteurSql } from '../../../../../store/vue-client.ts';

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

export async function donnerAvis(f: FormData): Promise<void> {
  const auteur = await membre();
  const dossierId = lireId(champ(f, 'dossier'));
  if (dossierId === null) redirect('/dossiers');
  const retour = (message: string, cle: string | null = null) => `/dossiers/${dossierId}?${message}${cle === null ? '' : `#${cle}`}`;
  const genre = champ(f, 'genre');
  const id = lireId(champ(f, 'id'));
  if ((genre !== 'decision' && genre !== 'simulation') || id === null) redirect(retour('avis_refus=cible_invalide'));
  const { db } = base();
  const vue = await vueDossier(lecteurSql(db), dossierId);
  if (vue === null) redirect('/dossiers');
  const cible = { genre, id } as const;
  // La carte doit être de cette demande (ses conversations) : jamais un avis posé sur la carte d'une autre.
  const cartes = await lireCartes(db, vue.fils);
  if (!cartes.some((c) => cleDeCible(c.cible) === cleDeCible(cible))) redirect(retour('avis_refus=cible_inconnue'));
  let cibleRetour: string;
  try {
    const issue = await ecrireAvis(db, { auteur, cible, verdict: champ(f, 'verdict'), attendu: champ(f, 'attendu') || null, note: champ(f, 'note') });
    cibleRetour = retour(`avis=${issue}`, `${genre}-${id}`);
  } catch (e) {
    if (!(e instanceof RefusAvis)) throw e;
    cibleRetour = retour(`avis_refus=${e.code}`, `${genre}-${id}`);
  }
  revalidatePath(`/dossiers/${dossierId}`);
  redirect(cibleRetour); // hors du try : redirect lève NEXT_REDIRECT
}

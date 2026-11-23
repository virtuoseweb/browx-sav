'use server';
// Server Actions des modèles appris (voie C, section « Appris par le service » de /modeles) : Corriger, Couper. Chacune relit la session côté serveur
// (une action se poste sans passer par la page) ; l'équipe et l'administration y ont droit (couper est un arrêt ; corriger repasse les contrôles de code,
// store/redactions.ts corrigerAppris). Rien ne part : ces modèles ne sont essayés qu'en observation.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { corrigerAppris, couperAppris, RefusAppris } from '../../../../store/redactions.ts';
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
const entier = (f: FormData, nom: string): number | null => (/^\d{1,9}$/.test(champ(f, nom)) ? Number(champ(f, nom)) : null);

// Issue d'un refus en code de retour fermé, jamais le message brut.
const retourDe = (e: unknown): string => {
  if (!(e instanceof RefusAppris)) throw e;
  return e.message.startsWith('texte_refuse') ? 'refuse' : e.message === 'version_perimee' ? 'perime' : 'introuvable';
};

export async function corriger(f: FormData): Promise<void> {
  const auteur = await membre();
  const id = entier(f, 'id');
  const version = entier(f, 'version');
  let retour = 'introuvable';
  if (id !== null && version !== null) {
    retour = await corrigerAppris(base().db, { id, gabarit: champ(f, 'gabarit'), versionVue: version, auteur }).then(() => 'corrige', retourDe);
  }
  revalidatePath('/modeles');
  redirect(`/modeles?appris=${retour}#titre-appris`);
}

export async function couper(f: FormData): Promise<void> {
  const auteur = await membre();
  const id = entier(f, 'id');
  // La case de confirmation est vérifiée ici aussi : une action se poste sans passer par la page.
  let retour = 'introuvable';
  if (id !== null && champ(f, 'confirme') === 'oui') retour = await couperAppris(base().db, { id, auteur }).then(() => 'coupe', retourDe);
  revalidatePath('/modeles');
  redirect(`/modeles?appris=${retour}#titre-appris`);
}

'use server';
// Marche ou arrêt d'un flux, depuis l'écran des flux (Simon, 2026-11-22 : « un interrupteur marche/arrêt par flux, sur l'écran des flux »).
// L'action relit la session et le rôle côté serveur (une action se poste sans passer par la page) ; la règle est celle du magasin
// (store/reglages.ts changerReglage) : couper, toute l'équipe ; remettre en marche, administration ; journalisé dans journal_reglages avec l'auteur.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { cleMarche, FLUX } from '../../../../core/flux.ts';
import { RefusReglage, changerReglage, roleDe } from '../../../../store/reglages.ts';

const champ = (f: FormData, nom: string): string => {
  const v = f.get(nom);
  return typeof v === 'string' ? v : '';
};

// Retour vers l'écran des flux, ancré sur l'interrupteur : jamais la clé ni la saisie dans l'URL, le flux seulement (nom connu de FLUX).
export async function basculerFlux(f: FormData): Promise<void> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  const role = roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN);
  if (role === null) redirect('/connexion');
  const flux = champ(f, 'flux');
  const vers = champ(f, 'vers');
  let cible: string;
  if (!FLUX.includes(flux) || (vers !== 'marche' && vers !== 'arret')) cible = '/canvas?refus=valeur_invalide#interrupteurs';
  else {
    try {
      const issue = await changerReglage(base().db, { auteur: adresse, role, cle: cleMarche(flux), valeur: vers, confirme: true, verifie: false });
      cible = `/canvas?${issue.issue === 'change' ? 'fait' : 'inchange'}=${flux}#interrupteur-${flux}`;
    } catch (e) {
      if (!(e instanceof RefusReglage)) throw e;
      cible = `/canvas?refus=${e.code}&flux=${flux}#interrupteur-${flux}`;
    }
  }
  revalidatePath('/', 'layout');
  redirect(cible); // hors du try : redirect lève NEXT_REDIRECT
}

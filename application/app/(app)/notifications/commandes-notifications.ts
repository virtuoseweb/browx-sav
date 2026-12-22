'use server';
// Gestes des notifications (NOTIFICATIONS-1215) : « C'est réglé » sur une ou plusieurs demandes, « Écarter » une notification. Session relue côté serveur.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { roleDe } from '../../../../store/reglages.ts';
import { cloreAnciennes, finDuJourParis } from '../../../lib/clore-anciennes.ts';
import { remettreEnAttente } from '../../../lib/rouvrir-en-attente.ts';
import { REGLER_MAX, ecarterNotification, reglerDemandes, rouvrirDemande } from '../../../../store/regler-demandes.ts';

async function membre(): Promise<string> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  if (roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN) === null) redirect('/connexion');
  return adresse;
}
const ids = (f: FormData): number[] => f.getAll('dossier').flatMap((v) => (typeof v === 'string' && /^\d{1,9}$/.test(v) ? [Number(v)] : [])).slice(0, REGLER_MAX);
const retour = (f: FormData, defaut: string): string => {
  const v = f.get('retour');
  return typeof v === 'string' && /^\/[a-z0-9/_-]*(\?[a-z0-9=&_-]*)?$/i.test(v) ? v : defaut;
};

export async function regler(f: FormData): Promise<void> {
  const auteur = await membre();
  const n = await reglerDemandes(base().db, { auteur, dossierIds: ids(f) });
  revalidatePath('/', 'layout');
  redirect(`${retour(f, '/notifications')}${retour(f, '/notifications').includes('?') ? '&' : '?'}reglees=${n}`);
}

export async function rouvrir(f: FormData): Promise<void> {
  const auteur = await membre();
  const [id] = ids(f);
  if (id !== undefined) await rouvrirDemande(base().db, { auteur, dossierId: id });
  revalidatePath('/', 'layout');
  redirect(retour(f, `/dossiers/${id ?? ''}`));
}

export async function ecarter(f: FormData): Promise<void> {
  const auteur = await membre();
  const cle = f.get('cle');
  if (typeof cle === 'string') await ecarterNotification(base().db, { auteur, cle });
  revalidatePath('/', 'layout');
  redirect(retour(f, '/notifications'));
}

// Clore toutes les demandes d'avant une date (Brow.X, 2026-12-19) : administration seule, case de confirmation cochée, même geste et même journal
// que « C'est réglé » (lib/clore-anciennes.ts). Réclamations Futurlog, envois en cours et demandes qui attendent la cliente restent ouverts.
export async function cloreAvant(f: FormData): Promise<void> {
  const auteur = await membre();
  if (roleDe(auteur, autorisee(auteur), process.env.ADRESSES_ADMIN) !== 'admin') redirect('/notifications/anciennes');
  const jour = f.get('avant');
  const avant = typeof jour === 'string' ? finDuJourParis(jour) : null;
  if (avant === null || f.get('confirme') !== 'oui') redirect('/notifications/anciennes');
  const bilan = await cloreAnciennes(base().db, { avant, appliquer: true, auteur });
  revalidatePath('/', 'layout');
  redirect(`/notifications/anciennes?reglees=${bilan.closes}`);
}

// Défaire la clôture en bloc pour les demandes qui attendaient la cliente (lib/rouvrir-en-attente.ts) : administration seule, sur son clic ; recalculé ici, jamais une liste reçue.
export async function remettreEnAttenteAction(): Promise<void> {
  const auteur = await membre();
  if (roleDe(auteur, autorisee(auteur), process.env.ADRESSES_ADMIN) !== 'admin') redirect('/dossiers?vue=reglees');
  const n = await remettreEnAttente(base().db, auteur);
  revalidatePath('/', 'layout');
  redirect(`/dossiers?vue=attente&remises=${n}`);
}

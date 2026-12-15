'use server';
// « Apprendre de l'historique » (Simon, 2026-12-15) : administration seulement. Lance le workflow `ombre_historique` (jobs/ombre-humain.ts en rattrapage :
// des conversations passées déjà répondues par l'équipe, rejouées en ombre ; jamais d'envoi). Intention journalisée avant l'appel, issue notée après,
// un seul appel (même schéma que « Lancer le passage » des réglages).
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { jetonDeclencheur, lancerPassage } from '../../../lib/declencheur.ts';
import { journaliserLancement, noterIssueLancement, roleDe } from '../../../../store/reglages.ts';
import type { IssueLancement } from '../../../../store/reglages.ts';

const RETOUR = '/modeles';

export async function apprendreDeLHistorique(f: FormData): Promise<void> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  const role = roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN);
  if (role === null) redirect('/connexion');
  if (role !== 'admin') redirect(`${RETOUR}?historique=refus_reserve_admin`);
  const jeton = jetonDeclencheur(process.env);
  if (jeton === null) redirect(`${RETOUR}?historique=jeton_absent`);
  if (f.get('confirme') !== 'oui') redirect(`${RETOUR}?historique=confirmation_requise`);
  const { db } = base();
  const id = await journaliserLancement(db, { auteur: adresse, role, mode: 'ombre_historique' });
  const issue: IssueLancement = await lancerPassage(jeton, 'ombre_historique');
  await noterIssueLancement(db, id, issue);
  redirect(`${RETOUR}?historique=${issue}`);
}

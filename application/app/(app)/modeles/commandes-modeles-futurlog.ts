'use server';
// Server Actions des réponses types Futurlog de l'équipe (/modeles/futurlog, Brow.X 2026-12-22) : créer, modifier, supprimer. Session relue à chaque geste ;
// toute l'équipe y a droit. Ces textes ne partent jamais seuls : ils se posent dans un ticket écrit et envoyé par une personne.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { champsInconnus } from '../../../lib/modeles-futurlog.ts';
import { creerModeleFuturlogEquipe, modifierModeleFuturlogEquipe, supprimerModeleFuturlogEquipe } from '../../../../store/modeles-futurlog-equipe.ts';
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
const numero = (f: FormData, nom: string): number | null => (/^\d{1,9}$/.test(champ(f, nom)) ? Number(champ(f, nom)) : null);
function finir(f: FormData, info: string): never {
  const demande = numero(f, 'demande');
  revalidatePath('/', 'layout');
  redirect(`/modeles/futurlog?info=${info}${demande === null ? '' : `&demande=${demande}`}`);
}

export interface EtatModeleFuturlog { refus: string | null; version: number }
// Refus : le message revient au formulaire, qui garde le texte saisi.
export async function enregistrerModeleFuturlog(avant: EtatModeleFuturlog, f: FormData): Promise<EtatModeleFuturlog> {
  const auteur = await membre();
  const refus = (message: string): EtatModeleFuturlog => ({ refus: message, version: avant.version + 1 });
  const nouveauTicket = champ(f, 'usage') !== 'reponse';
  const saisie = { titre: champ(f, 'titre'), sujet: nouveauTicket ? champ(f, 'sujet') : null, texte: champ(f, 'texte') };
  if (nouveauTicket && champ(f, 'sujet').trim() === '') return refus('Donnez un titre au ticket.');
  const inconnus = champsInconnus(`${saisie.sujet ?? ''}\n${saisie.texte}`);
  if (inconnus.length > 0) return refus(`${inconnus.join(', ')} ne sera pas rempli : utilisez les champs proposés sous le message.`);
  const id = numero(f, 'id');
  const r = id === null ? await creerModeleFuturlogEquipe(base().db, { ...saisie, auteur }) : await modifierModeleFuturlogEquipe(base().db, id, saisie);
  if (!r.ok) {
    return refus(r.code === 'titre_invalide' ? 'Donnez un nom de 80 caractères au plus.' : r.code === 'introuvable' ? 'Cette réponse type a été supprimée entre-temps.'
      : 'Écrivez un message (5 000 caractères au plus, 200 pour le titre du ticket).');
  }
  return finir(f, id === null ? 'creee' : 'modifiee');
}

export async function supprimerModeleFuturlog(f: FormData): Promise<void> {
  await membre();
  const id = numero(f, 'id');
  finir(f, id !== null && (await supprimerModeleFuturlogEquipe(base().db, id)).ok ? 'supprimee' : 'introuvable');
}

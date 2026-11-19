'use server';
// Server Actions de la fiche de feu vert du remboursement (H9, tranche 5 ; store/remboursements.ts). Session relue côté serveur, ouvertes à toute
// personne autorisée (équipe ou administration) ; hors liste : renvoi vers /connexion avant toute lecture de la base.
// - « Je valide ce remboursement » : case de confirmation exigée, auteur et heure gardés ; n'exécute rien dans Shopify.
// - « Je refuse » : motif obligatoire (3 à 500 caractères), auteur et heure gardés.
// - « Je l'ai fait dans Shopify » : seulement après la validation.
// Chaque geste est une mise à jour conditionnelle sur l'état attendu : un double clic ou deux personnes en même temps n'écrivent qu'une fois, la seconde
// lit « déjà fait ». Une fiche d'essai n'accepte aucun geste. Retour par `?remboursement=<code>` (liste fermée, components/fiche-remboursement.tsx).
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { motifRefus } from '../../../../core/remboursement.ts';
import { roleDe } from '../../../../store/reglages.ts';
import { marquerFaite, refuserFiche, validerFiche } from '../../../../store/remboursements.ts';
import type { IssueGeste } from '../../../../store/remboursements.ts';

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
// Retour : la liste ou la page d'une demande, jamais une adresse libre.
const retourDe = (f: FormData): string => {
  const r = champ(f, 'retour');
  return /^\/(remboursements|dossiers\/\d{1,9})$/.test(r) ? r : '/remboursements';
};
const codeDe = (r: IssueGeste, ok: string): string => (r.ok ? ok : r.code === 'simulee' ? 'essai' : r.code);

async function geste(f: FormData, faire: (id: number, auteur: string) => Promise<IssueGeste> | string, ok: string): Promise<never> {
  const auteur = await membre();
  const retour = retourDe(f);
  const id = entier(f, 'id');
  if (id === null) redirect(`${retour}?remboursement=introuvable`);
  const r = await faire(id, auteur);
  const code = typeof r === 'string' ? r : codeDe(r, ok);
  revalidatePath('/', 'layout');
  redirect(`${retour}?remboursement=${code}`); // hors de tout try : redirect lève NEXT_REDIRECT
}

export async function validerRemboursement(f: FormData): Promise<void> {
  await geste(f, (id, auteur) => (champ(f, 'confirme') !== 'oui' ? 'confirmation_requise' : validerFiche(base().db, { id, auteur, le: new Date() })), 'validee');
}

export async function refuserRemboursement(f: FormData): Promise<void> {
  await geste(f, (id, auteur) => {
    const motif = champ(f, 'motif');
    return motifRefus(motif) === null ? 'motif_invalide' : refuserFiche(base().db, { id, auteur, motif, le: new Date() });
  }, 'refusee');
}

export async function remboursementFait(f: FormData): Promise<void> {
  await geste(f, (id, auteur) => marquerFaite(base().db, { id, auteur, le: new Date() }), 'faite');
}

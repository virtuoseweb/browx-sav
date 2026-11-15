'use server';
// Server Action de l'écran « Coûts IA » : le plafond mensuel. Elle relit la session et le rôle côté serveur (une action se poste sans passer par la
// page). Les règles (montant, administration seule, confirmation, journal) sont dans store/reglages.ts (changerPlafondCout).
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { RefusReglage, changerPlafondCout, roleDe } from '../../../../store/reglages.ts';

const champ = (f: FormData, nom: string): string => {
  const v = f.get(nom);
  return typeof v === 'string' ? v : '';
};

export async function enregistrerPlafond(f: FormData): Promise<void> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  const role = roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN);
  if (role === null) redirect('/connexion');
  let cible: string;
  try {
    const issue = await changerPlafondCout(base().db, { auteur: adresse, role, valeur: champ(f, 'valeur'), confirme: champ(f, 'confirme') === 'oui' });
    cible = `/couts-ia?${issue.issue === 'change' ? 'fait' : 'inchange'}=plafond`;
  } catch (e) {
    if (!(e instanceof RefusReglage)) throw e;
    cible = `/couts-ia?refus=${e.code}`;
  }
  revalidatePath('/couts-ia');
  redirect(cible); // hors du try : redirect lève NEXT_REDIRECT
}

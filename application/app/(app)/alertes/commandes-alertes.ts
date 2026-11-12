'use server';
// Server Action des alertes (lot L11, docs/application.md §3) : « Acquitter ». Elle relit la session côté serveur ; toute adresse autorisée peut
// acquitter (état de vue : l'envoi de l'alerte, sa déduplication et les disjoncteurs n'en dépendent pas, jobs/ ne lit pas acquittee_le). Les règles
// (id, idempotence, journal) sont dans store/traitement.ts. Le retour se reconstruit de listes fermées, jamais d'un champ recopié.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { lireId } from '../../../lib/filtres.ts';
import { RefusTraitement, acquitterAlerte } from '../../../../store/traitement.ts';

async function membre(): Promise<string> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  if (!autorisee(adresse)) redirect('/connexion');
  return adresse;
}

const champ = (f: FormData, nom: string): string => {
  const v = f.get(nom);
  return typeof v === 'string' ? v : '';
};

const retour = (f: FormData, message: string): string => `/alertes?${champ(f, 'etat') === 'toutes' ? 'etat=toutes&' : ''}${message}`;

export async function acquitter(f: FormData): Promise<void> {
  const auteur = await membre();
  const alerteId = lireId(champ(f, 'alerte'));
  let cible: string;
  if (alerteId === null) cible = retour(f, 'refus=id_invalide');
  else {
    try {
      const issue = await acquitterAlerte(base().db, { auteur, alerteId });
      revalidatePath('/', 'layout'); // pastille du menu et carte « À traiter » se relisent
      cible = retour(f, `acquittee=${issue}`);
    } catch (e) {
      if (!(e instanceof RefusTraitement)) throw e;
      cible = retour(f, `refus=${e.code}`);
    }
  }
  redirect(cible); // hors du try : redirect lève NEXT_REDIRECT
}

'use server';
// Server action « Enregistrer » du réglage des minutes par demande (§K.7, point 4). Nommé commandes-minutes.ts (et non actions.ts) : la garde de
// jobs/passage.test.ts réserve tout import d'un module « actions » à jobs/actions.ts. Une garde de page ne protège pas une action : l'adresse de session
// est relue ici (auth()), puis jugée par adresseAutorisee (même règle que les réglages, roleDe ; testée avec le vrai magasin dans contrats-chiffres.spec.ts) ;
// sans elle, rien n'est écrit. Les règles de la valeur, la transaction et le journal sont dans
// store/chiffres-reglages.ts ; le cœur testé est enregistrerMinutesAvec (lib/chiffres-donnees.ts). Le retour est toujours /business/sav avec la période
// (cibleMinutes) : jamais une adresse venue du formulaire. redirect() reste hors de tout try (il lève NEXT_REDIRECT).
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../../auth.ts';
import { base } from '../../../../lib/base.ts';
import { adresseAutorisee, cibleMinutes, enregistrerMinutesAvec } from '../../../../lib/chiffres-donnees.ts';
import { ecrireMinutesParDemande } from '../../../../../store/chiffres-reglages.ts';

const champ = (f: FormData, nom: string): string | null => {
  const v = f.get(nom);
  return typeof v === 'string' ? v : null;
};

export async function enregistrerMinutes(f: FormData): Promise<void> {
  const r = await enregistrerMinutesAvec({
    adresse: async () => adresseAutorisee((await auth())?.user?.email, autorisee, process.env.ADRESSES_ADMIN),
    ecrire: (auteur, valeur) => ecrireMinutesParDemande(base().db, { auteur, valeur }),
    journal: (ligne) => console.error(ligne),
  }, champ(f, 'minutes') ?? '');
  if (r.issue === 'enregistre') revalidatePath('/business', 'layout');
  redirect(cibleMinutes((k) => champ(f, k), r.issue));
}

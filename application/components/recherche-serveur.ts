'use server';
// Action serveur de la recherche (docs/application.md §3) : la saisie arrive dans le corps d'un POST, jamais dans l'URL. Une adresse est
// hachée par la fonction du passage (store/vue-client.ts, rechercher) avec SAV_CLE_HACHAGE, côté serveur ; le résultat ne porte que des
// empreintes, des n° et des comptes. Rien n'est journalisé : une erreur rend un message générique, sans son texte d'origine.
// Seule cette fonction est exportée : tout export d'un fichier « use server » devient un point d'appel public.
import { auth, autorisee } from '../auth.ts';
import { base } from '../lib/base.ts';
import { lecteurSql, rechercher } from '../../store/vue-client.ts';
import type { ResultatRecherche } from '../../store/vue-client.ts';

export interface EtatRecherche {
  resultat: ResultatRecherche | null;
  erreur: string | null;
}

const SAISIE_MAX = 200;

export async function rechercherDepuisLaBarre(_avant: EtatRecherche, donnees: FormData): Promise<EtatRecherche> {
  // Une action est un point POST joignable sans passer par la page : la session et la liste blanche sont revérifiées ici.
  const session = await auth();
  if (!autorisee(session?.user?.email)) return { resultat: null, erreur: 'Session expirée : reconnectez-vous.' };
  const saisie = donnees.get('q');
  if (typeof saisie !== 'string' || saisie.trim() === '') return { resultat: null, erreur: null };
  try {
    return { resultat: await rechercher(lecteurSql(base().db), saisie.slice(0, SAISIE_MAX)), erreur: null };
  } catch {
    return { resultat: null, erreur: 'Recherche impossible pour le moment.' };
  }
}

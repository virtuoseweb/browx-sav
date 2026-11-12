'use server';
// Action serveur de la recherche (docs/application.md §3) : la saisie arrive dans le corps d'un POST, jamais dans l'URL. Une adresse est
// hachée par la fonction du passage (store/vue-client.ts, rechercher) avec SAV_CLE_HACHAGE, côté serveur ; le résultat ne porte que des
// empreintes, des n° et des comptes. Rien n'est journalisé : une erreur rend un message générique, sans son texte d'origine.
// Seule cette fonction est exportée : tout export d'un fichier « use server » devient un point d'appel public.
import { auth, autorisee } from '../auth.ts';
import { base } from '../lib/base.ts';
import { rechercherClientsShopify } from '../lib/lecture-directe.ts';
import type { ClientTrouve, Lecture } from '../lib/lecture-directe.ts';
import { lecteurSql, rechercher } from '../../store/vue-client.ts';
import type { ResultatRecherche } from '../../store/vue-client.ts';

export interface EtatRecherche {
  resultat: ResultatRecherche | null;
  // Clients Shopify trouvés (nom, identifiant, nombre de commandes : jamais l'adresse, le téléphone ni la saisie) ; null : pas de recherche.
  shopify: Lecture<ClientTrouve[]> | null;
  erreur: string | null;
}

const SAISIE_MAX = 200;

export async function rechercherDepuisLaBarre(_avant: EtatRecherche, donnees: FormData): Promise<EtatRecherche> {
  // Une action est un point POST joignable sans passer par la page : la session et la liste blanche sont revérifiées ici.
  const session = await auth();
  if (!autorisee(session?.user?.email)) return { resultat: null, shopify: null, erreur: 'Session expirée : reconnectez-vous.' };
  const saisie = donnees.get('q');
  if (typeof saisie !== 'string' || saisie.trim() === '') return { resultat: null, shopify: null, erreur: null };
  const recherche = saisie.slice(0, SAISIE_MAX);
  try {
    // La base et Shopify en parallèle ; Shopify ne lève jamais (source indisponible = valeur), la base peut lever.
    const [resultat, shopify] = await Promise.all([rechercher(lecteurSql(base().db), recherche), rechercherClientsShopify(process.env, recherche)]);
    return { resultat, shopify, erreur: null };
  } catch {
    return { resultat: null, shopify: null, erreur: 'Recherche impossible pour le moment.' };
  }
}

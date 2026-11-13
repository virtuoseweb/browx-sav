'use server';
// Action serveur de la recherche (docs/application.md §3) : la saisie arrive dans le corps d'un POST, jamais dans l'URL. Une adresse est
// hachée par la fonction du passage (store/vue-client.ts, rechercher) avec SAV_CLE_HACHAGE, côté serveur ; le résultat ne porte que des
// empreintes, des n° et des comptes. Rien n'est journalisé : une erreur rend un message générique, sans son texte d'origine.
// Seule cette fonction est exportée : tout export d'un fichier « use server » devient un point d'appel public.
//
// Lot U1 (docs/ux-equipe.md §1, §2) : le rôle est relu ici, jamais reçu du client. Pour l'équipe, la réponse ne porte ni empreinte, ni
// identifiant Shopify, ni état technique : des demandes (sujet et état en mots), la commande, les clientes Shopify par leur nom. Ce qui n'est
// pas dans la réponse n'arrive pas dans la page, même caché.
import { auth, autorisee } from '../auth.ts';
import { base } from '../lib/base.ts';
import { rechercherClientsShopify } from '../lib/lecture-directe.ts';
import type { ClientTrouve, Lecture } from '../lib/lecture-directe.ts';
import { ETATS_DEMANDE, FLUX_EQUIPE } from '../lib/vocabulaire-equipe.ts';
import { lecteurSql, rechercher } from '../../store/vue-client.ts';
import type { ResultatRecherche } from '../../store/vue-client.ts';
import { roleDe } from '../../store/reglages.ts';
import type { Role } from '../../store/reglages.ts';

// Ce que l'équipe reçoit d'une recherche.
export interface DemandeTrouvee { id: number; sujet: string | null; etat: string; commandes: string[] }
export interface ClienteTrouvee { id: string; nom: string | null; commandes: number | null }
export interface ResultatEquipe { demandes: DemandeTrouvee[]; commande: string | null; reclamation: string | null }

export interface EtatRecherche {
  role: Role | null;
  // Administration : le résultat complet (empreintes, dossiers, ticket).
  resultat: ResultatRecherche | null;
  // Équipe : le résultat réduit.
  equipe: ResultatEquipe | null;
  // Clients Shopify trouvés (nom, identifiant, nombre de commandes : jamais l'adresse, le téléphone ni la saisie) ; null : pas de recherche.
  shopify: Lecture<ClientTrouve[]> | null;
  erreur: string | null;
}

const SAISIE_MAX = 200;
const vide = (role: Role | null, erreur: string | null): EtatRecherche => ({ role, resultat: null, equipe: null, shopify: null, erreur });

function pourEquipe(r: ResultatRecherche): ResultatEquipe {
  return {
    demandes: r.dossiers.map((d) => ({
      id: d.id, sujet: d.flux === null ? null : FLUX_EQUIPE[d.flux] ?? null, etat: ETATS_DEMANDE[d.dernierEtat] ?? 'En cours', commandes: d.commandes,
    })),
    commande: r.commande,
    reclamation: r.ticket,
  };
}

export async function rechercherDepuisLaBarre(_avant: EtatRecherche, donnees: FormData): Promise<EtatRecherche> {
  // Une action est un point POST joignable sans passer par la page : la session et la liste blanche sont revérifiées ici.
  const session = await auth();
  const adresse = session?.user?.email;
  const role = roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN);
  if (role === null) return vide(null, 'Session expirée : reconnectez-vous.');
  const saisie = donnees.get('q');
  if (typeof saisie !== 'string' || saisie.trim() === '') return vide(role, null);
  const recherche = saisie.slice(0, SAISIE_MAX);
  try {
    // La base et Shopify en parallèle ; Shopify ne lève jamais (source indisponible = valeur), la base peut lever.
    const [resultat, shopify] = await Promise.all([rechercher(lecteurSql(base().db), recherche), rechercherClientsShopify(process.env, recherche)]);
    if (role === 'admin') return { role, resultat, equipe: null, shopify, erreur: null };
    // Équipe : l'identifiant Shopify reste (il fait le lien vers la fiche), les clientes sans empreinte ; la raison d'une panne n'est pas transmise.
    const clientes: Lecture<ClienteTrouvee[]> = shopify.etat === 'ok' ? shopify : { etat: 'indisponible', raison: shopify.raison, code: null };
    return { role, resultat: null, equipe: pourEquipe(resultat), shopify: clientes, erreur: null };
  } catch {
    return vide(role, 'Recherche impossible pour le moment. Réessayez dans une minute.');
  }
}

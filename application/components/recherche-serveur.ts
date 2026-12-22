'use server';
// Action serveur de la recherche (docs/application.md §3) : la saisie arrive dans le corps d'un POST, jamais dans l'URL. Une adresse est
// hachée par la fonction du passage (store/vue-client.ts, rechercher) avec SAV_CLE_HACHAGE, côté serveur ; le résultat ne porte que des
// empreintes, des n° et des comptes. Rien n'est journalisé : une erreur rend un message générique, sans son texte d'origine.
// Seule cette fonction est exportée : tout export d'un fichier « use server » devient un point d'appel public.
//
// Lot U1 (docs/ux-equipe.md §1, §2) : le rôle est relu ici, jamais reçu du client. Les deux rôles reçoivent la même réponse (réunion du 21/12) : des demandes
// (sujet et état en mots), la commande, les clientes Shopify par leur nom. L'administration reçoit en plus les fiches par empreinte ; ce qui n'est pas dans
// la réponse n'arrive pas dans la page, même caché.
import { auth, autorisee } from '../auth.ts';
import { base } from '../lib/base.ts';
import { rechercherClientsShopify } from '../lib/lecture-directe.ts';
import type { Lecture } from '../lib/lecture-directe.ts';
import { groupesDesDemandes, sujetsDesDossiers } from '../lib/demandes-base.ts';
import { demandesTrouvees } from '../lib/recherche-demandes.ts';
import type { DemandeTrouvee, EtatLu } from '../lib/recherche-demandes.ts';
import { lecteurSql, rechercher } from '../../store/vue-client.ts';
import type { ResultatRecherche } from '../../store/vue-client.ts';
import { roleDe } from '../../store/reglages.ts';
import type { Role } from '../../store/reglages.ts';

export interface ClienteTrouvee { id: string; nom: string | null; commandes: number | null }
// Ce qu'une recherche rend, pour les deux rôles.
export interface ResultatEquipe { demandes: DemandeTrouvee[]; commande: string | null; reclamation: string | null }

export interface EtatRecherche {
  role: Role | null;
  resultat: ResultatEquipe | null;
  // Administration seule : les fiches cliente par empreinte (vide pour l'équipe).
  fiches: ResultatRecherche['clients'];
  // Clients Shopify trouvés (nom, identifiant, nombre de commandes : jamais l'adresse, le téléphone ni la saisie) ; null : pas de recherche.
  shopify: Lecture<ClienteTrouvee[]> | null;
  erreur: string | null;
}

const SAISIE_MAX = 200;
const vide = (role: Role | null, erreur: string | null): EtatRecherche => ({ role, resultat: null, fiches: [], shopify: null, erreur });

async function resultatAffiche(r: ResultatRecherche, admin: boolean): Promise<ResultatEquipe> {
  const { db } = base();
  const ids = r.dossiers.map((d) => d.id);
  const [etats, sujets] = await Promise.all([
    groupesDesDemandes(db, ids, new Date()).catch(() => new Map<number, EtatLu>()), sujetsDesDossiers(db, ids).catch(() => new Map<number, string | null>()),
  ]);
  return { demandes: demandesTrouvees(r.dossiers, etats, sujets, admin), commande: r.commande, reclamation: r.ticket };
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
    const admin = role === 'admin';
    // L'identifiant Shopify reste (il fait le lien vers la fiche) ; la raison d'une panne n'est pas transmise.
    const clientes: Lecture<ClienteTrouvee[]> = shopify.etat === 'ok' ? shopify : { etat: 'indisponible', raison: shopify.raison, code: null };
    return { role, resultat: await resultatAffiche(resultat, admin), fiches: admin ? resultat.clients : [], shopify: clientes, erreur: null };
  } catch {
    return vide(role, 'Recherche impossible pour le moment. Réessayez dans une minute.');
  }
}

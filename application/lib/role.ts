// Rôle de la personne connectée et garde de l'Espace Simon (docs/ux-equipe.md §2, lot U1). Le rôle vient de roleDe (store/reglages.ts) : admin
// si l'adresse autorisée est aussi dans ADRESSES_ADMIN, sinon equipe ; null hors liste blanche.
//
// Masquer une entrée du menu ne protège rien : chaque page de l'Espace Simon appelle `await exigerAdmin()` en première instruction (garde de
// source : lib/role.spec.ts). Le rôle equipe est renvoyé vers `/`, une session hors liste vers `/connexion`. Une garde de page ne protège pas
// une server action : chaque action garde son propre contrôle de rôle.
//
// Session et redirection sont des dépendances : `auth.ts` (next-auth) et `next/navigation` ne se chargent pas sous node --test. Les vraies
// sont importées à l'appel, côté serveur seulement.
import { cache } from 'react';
import { NOM_CAMPAGNES } from './noms-ecrans.ts';
import { roleDe } from '../../store/reglages.ts';
import type { Role } from '../../store/reglages.ts';
import { NAVIGATION } from './vocabulaire-equipe.ts';
import type { Perimetre } from './perimetre.ts';

export type { Role } from '../../store/reglages.ts';

export interface DependancesRole {
  adresse: () => Promise<string | null | undefined>;
  autorisee: (adresse: string | null | undefined) => boolean;
  adressesAdmin: () => string | undefined;
  rediriger: (cible: string) => never;
}

async function dependancesReelles(): Promise<DependancesRole> {
  const [{ auth, autorisee }, { redirect }] = await Promise.all([import('../auth.ts'), import('next/navigation')]);
  return {
    adresse: async () => (await auth())?.user?.email,
    autorisee,
    adressesAdmin: () => process.env.ADRESSES_ADMIN,
    rediriger: (cible) => redirect(cible),
  };
}

export async function roleAvec(d: DependancesRole): Promise<Role | null> {
  const adresse = (await d.adresse()) ?? '';
  return roleDe(adresse, d.autorisee(adresse), d.adressesAdmin());
}

// Où renvoyer une personne qui ouvre une page de l'Espace Simon : null si elle y a droit.
export function destinationAdmin(role: Role | null): '/connexion' | '/' | null {
  if (role === null) return '/connexion';
  return role === 'admin' ? null : '/';
}

export async function exigerAdminAvec(d: DependancesRole): Promise<void> {
  const cible = destinationAdmin(await roleAvec(d));
  if (cible !== null) d.rediriger(cible);
}

// Une lecture par requête : le layout, la recherche et la page demandent le même rôle.
export const roleCourant = cache(async (): Promise<Role | null> => roleAvec(await dependancesReelles()));

export async function exigerAdmin(): Promise<void> {
  const d = await dependancesReelles();
  const cible = destinationAdmin(await roleCourant());
  if (cible !== null) d.rediriger(cible);
}

// --- Menu par rôle (docs/ux-equipe.md §2) ---

export interface EntreeMenu {
  href: string;
  libelle: string;
  // Compteur de la ligne : exceptions urgentes, alertes non acquittées (administration) ; remboursements à valider (équipe et administration, lot C).
  compteur?: 'urgentes' | 'alertes' | 'remboursements' | 'connaissance' | 'notifications';
  // Autres débuts de chemin où la ligne est active (Clientes sur une commande, Réglages sur les réponses types, Aujourd'hui sur le journal du jour).
  aussi?: readonly string[];
  // Étiquette de périmètre de la démonstration, ajoutée par le layout quand DEMO_PERIMETRE vaut « oui » (lib/perimetre.ts) ; jamais dans les constantes.
  perimetre?: Perimetre;
}
export interface GroupeMenu { titre: string | null; entrees: readonly EntreeMenu[] }

// E-mails clientes (/emails) n'existe qu'avec le lot U6 : l'entrée reste masquée jusque-là, car un lien vers une page absente contredit
// « vrai ou rien » (§1). U6 passe cette constante à true en même temps qu'il crée la page.
export const EMAILS_PRETE = true;

const EQUIPE: readonly EntreeMenu[] = [
  { href: '/', libelle: NAVIGATION.aujourdhui, aussi: ['/journal', '/synthese'] }, // le Journal du jour (tranche 4) et la synthèse d'une tournée s'ouvrent depuis Aujourd'hui
  // Réunion du 21/12 : « À traiter » (les demandes) juste sous Aujourd'hui.
  { href: '/dossiers', libelle: NAVIGATION.demandes },
  // NOTIFICATIONS-1215 : ce qui demande un geste (passer en Réglée, cliente qui réécrit, rappels), avec leur nombre.
  { href: '/notifications', libelle: 'Notifications', compteur: 'notifications' },
  // REMBOURSEMENTS-ECRAN-ALLEGE (lot C) : entrée à part, avec le nombre à valider ; s'ouvre aussi depuis Aujourd'hui et une demande.
  { href: '/remboursements', libelle: NAVIGATION.remboursements, compteur: 'remboursements' },
  { href: '/clients', libelle: NAVIGATION.clientes, aussi: ['/commandes'] },
  // STOCKS-RETOURS-1202 : retours et stocks lus à l'entrepôt (relevé du passage), lecture seule, après Clientes et leurs commandes.
  { href: '/colis-revenus', libelle: NAVIGATION.colisRevenus },
  // COMMANDES-NON-EXPEDIEES-1219 : commandes payées que Futurlog n'a pas expédiées dans le délai, avec le ticket à préparer.
  { href: '/commandes-non-expediees', libelle: NAVIGATION.commandesNonExpediees },
  // LITIGES-FUTURLOG-1222 : ce que le logisticien doit à Brow.X, réclamé et réglé.
  { href: '/litiges', libelle: NAVIGATION.litiges },
  { href: '/stocks', libelle: NAVIGATION.stocks },
  { href: '/business', libelle: NAVIGATION.chiffres },
  ...(EMAILS_PRETE ? [{ href: '/emails/automatiques', libelle: NAVIGATION.emails, aussi: ['/emails'] }] : []),
  // Base de connaissance (H12 c et d, lot K5, décision 5) : juste avant Réglages, avec le nombre d'informations À vérifier.
  { href: '/connaissance', libelle: NAVIGATION.connaissance, compteur: 'connaissance' },
  // Parcours (éditeur de flux en blocs, 2026-12-15) : juste avant Réglages, dont il montre et relie les positions des sujets et des actions.
  { href: '/parcours', libelle: NAVIGATION.parcours },
  { href: '/reglages', libelle: NAVIGATION.reglages, aussi: ['/modeles'] },
];

// Espace Simon : pages de l'administration, vocabulaire technique conservé, chacune gardée par exigerAdmin().
export const ESPACE_SIMON: GroupeMenu = {
  titre: 'Espace Simon',
  entrees: [
    // POURQUOI-1216 : les raisons pour lesquelles le service laisse des demandes, regroupées. Demande de Brow.X du 2026-12-22 : ici, plus dans le menu de l'équipe.
    { href: '/pourquoi', libelle: 'Pourquoi laissées' },
    { href: '/file', libelle: 'File' },
    { href: '/exceptions', libelle: 'Exceptions', compteur: 'urgentes' },
    { href: '/alertes', libelle: 'Alertes', compteur: 'alertes' },
    { href: '/passages', libelle: 'Passages' },
    { href: '/canvas', libelle: 'Canvas' },
    { href: '/campagnes', libelle: NOM_CAMPAGNES },
    { href: '/couts-ia', libelle: 'Coûts IA' },
    { href: '/mise-en-service', libelle: 'Mise en service' },
    { href: '/preuves', libelle: 'Preuves' },
    { href: '/donnees', libelle: 'Données' },
  ],
};

// Équipe : un seul groupe, sans intitulé. Administration : le même, puis l'Espace Simon.
// Module Marketing (lot M1) : écran à part des demandes du SAV, dans l'Espace Simon, seulement quand `marketing_actif` est ouvert (lu par le layout).
export const ENTREE_MARKETING: EntreeMenu = { href: '/marketing', libelle: 'Marketing' };
export function menuDe(role: Role, o: { marketing?: boolean } = {}): GroupeMenu[] {
  const commun: GroupeMenu = { titre: null, entrees: EQUIPE };
  if (role !== 'admin') return [commun];
  return [commun, o.marketing === true ? { ...ESPACE_SIMON, entrees: [...ESPACE_SIMON.entrees, ENTREE_MARKETING] } : ESPACE_SIMON];
}

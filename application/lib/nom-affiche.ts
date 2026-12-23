// Nom affiché d'une cliente (lot U1, docs/ux-equipe.md §4), fonction pure isolée de lib/noms-clients.ts (server-only) pour être testée.
// `noms` vient de lireNomsClients (lib/lecture-directe.ts) : null si Shopify n'a pas répondu ; sinon les seules empreintes dont une commande
// citée a été retrouvée avec l'adresse de la cliente. Une empreinte absente du dictionnaire ne prouve rien : aucun n° cité, n° au-delà de
// NUMEROS_MAX (connectors/shopify.ts), n° d'un autre système, commande d'une autre personne. L'absence de compte n'est vérifiée que dans un
// cas : la commande de la cliente a été lue et elle n'a pas de client Shopify (`id` null, commande passée sans compte).
//   Ordre (cascade, Simon 2026-11-15 : chaque source est essayée jusqu'à trouver un nom) : Shopify (connectors/shopify.ts nomShopify : fiche,
//   prénom et nom, adresse par défaut, facturation puis livraison de la commande), par une commande citée puis par l'identifiant gardé au passage ;
//   puis le nom lu dans le dernier message de la cliente (champ « Nom » du formulaire, sinon l'expéditeur : lib/noms-clients.ts avecNomsDesMessages,
//   ou le fil déjà lu en direct).
//   Administration : le nom, sinon l'empreinte courte (« Client 0edcfaac9016 ») ou « Client inconnu ».
//   Équipe : le nom ; « Cliente sans compte Shopify » si l'absence est vérifiée ; sinon « Nom indisponible ». Jamais l'empreinte.
import type { NomDeClient } from './lecture-directe.ts';
import type { Role } from '../../store/reglages.ts';
import { CLIENTE_SANS_NOM, NOM_INDISPONIBLE, PHRASES } from './vocabulaire-equipe.ts';

// Shopify rend l'adresse e-mail comme displayName quand la fiche n'a ni prénom ni nom : ce n'est pas un nom (jamais affichée comme telle).
export const nomUtilisable = (n: string | null | undefined): n is string => n != null && !n.includes('@');
const nomShopifyUtilisable = nomUtilisable;

export type NomsClients = Record<string, NomDeClient> | null;
// Clé du nom gardé d'une cliente (lectures_gardees).
export const cleNomCliente = (empreinte: string): string => `noms:cliente:${empreinte}`;

// Nom lu dans un message (en-tête From ou champ « Nom » du formulaire) : jamais une adresse, jamais un identifiant.
// Même règle que le passage (jobs/entree.ts nomPlausible), recopiée pour garder ce fichier sans dépendance serveur.
export function nomLuDansUnMessage(brut: string | null | undefined): string | null {
  const n = (brut ?? '').replace(/\s+/g, ' ').trim().replace(/^["']|["']$/g, '').trim();
  return n === '' || n.length > 80 || n.includes('@') || /\d/.test(n) || !/\p{L}/u.test(n) ? null : n;
}

// Nom lu dans le fil déjà lu (Gmail) : celui du dernier message de la cliente (ni brouillon, ni de Brow.X). null : rien de lisible.
export function nomLuDuFil(messages: readonly { de: string; adresse: string; brouillon: boolean; date: number }[], estNous: (adresse: string) => boolean): string | null {
  const siens = messages.filter((m) => !m.brouillon && !estNous(m.adresse)).sort((a, b) => b.date - a.date);
  for (const m of siens) {
    const n = nomLuDansUnMessage(m.de);
    if (n !== null) return n;
  }
  return null;
}

// Identité gardée par le passage (identifiant du client Shopify) + noms lus par identifiant : complète les noms retrouvés par les commandes citées.
// Une empreinte dont le nom est déjà connu n'est pas touchée ; un identifiant sans client lu (supprimé, lecture partielle) ne change rien.
export function fusionnerIdentites(
  noms: Record<string, NomDeClient>, identites: ReadonlyMap<string, { clientShopifyId: string | null }>, nomsParId: Readonly<Record<string, string | null>>,
): Record<string, NomDeClient> {
  const r = { ...noms };
  for (const [empreinte, i] of identites) {
    const id = i.clientShopifyId;
    if (id === null || nomShopifyUtilisable(r[empreinte]?.nom) || !Object.hasOwn(nomsParId, id)) continue;
    const nom = nomsParId[id];
    r[empreinte] = { id, nom: nomShopifyUtilisable(nom) ? nom : null };
  }
  return r;
}

// `nomMail` : nom lu dans le message de la cliente, seulement là où le fil est déjà lu en direct (page d'une demande, Aujourd'hui).
export function nomAffiche(noms: NomsClients, empreinte: string | null, role: Role = 'admin', nomMail: string | null = null): string {
  const lu = empreinte === null || noms === null ? undefined : noms[empreinte];
  if (lu !== undefined && nomShopifyUtilisable(lu.nom)) return lu.nom;
  if (nomMail !== null) return nomMail;
  if (role !== 'equipe') return empreinte === null ? 'Client inconnu' : `Client ${empreinte.slice(0, 12)}`;
  return lu !== undefined && lu.id === null ? PHRASES.clienteSansCompte : NOM_INDISPONIBLE;
}

// Carte de notification (équipe comme administration) : le nom, sinon « Une cliente, demande n° 12 ». Jamais l'empreinte, même pour l'administration :
// la carte se lit d'un coup d'œil et le n° suffit à retrouver la demande.
export function nomPourCarte(noms: NomsClients, empreinte: string | null, nomMail: string | null, dossier: number): string {
  const lu = empreinte === null || noms === null ? undefined : noms[empreinte];
  if (lu !== undefined && nomShopifyUtilisable(lu.nom)) return lu.nom;
  return nomMail ?? CLIENTE_SANS_NOM(dossier);
}

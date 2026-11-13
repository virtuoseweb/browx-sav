// Nom affiché d'une cliente (lot U1, docs/ux-equipe.md §4), fonction pure isolée de lib/noms-clients.ts (server-only) pour être testée.
// `noms` vient de lireNomsClients (lib/lecture-directe.ts) : null si Shopify n'a pas répondu ; sinon les seules empreintes dont une commande
// citée a été retrouvée avec l'adresse de la cliente. Une empreinte absente du dictionnaire ne prouve rien : aucun n° cité, n° au-delà de
// NUMEROS_MAX (connectors/shopify.ts), n° d'un autre système, commande d'une autre personne. L'absence de compte n'est vérifiée que dans un
// cas : la commande de la cliente a été lue et elle n'a pas de client Shopify (`id` null, commande passée sans compte).
//   Administration : le nom, sinon l'empreinte courte (« Client 0edcfaac9016 ») ou « Client inconnu ».
//   Équipe : le nom ; « Cliente sans compte Shopify » si l'absence est vérifiée ; sinon « Nom indisponible ». Jamais l'empreinte.
import type { NomDeClient } from './lecture-directe.ts';
import type { Role } from '../../store/reglages.ts';
import { NOM_INDISPONIBLE, PHRASES } from './vocabulaire-equipe.ts';

export type NomsClients = Record<string, NomDeClient> | null;

export function nomAffiche(noms: NomsClients, empreinte: string | null, role: Role = 'admin'): string {
  const lu = empreinte === null || noms === null ? undefined : noms[empreinte];
  if (lu !== undefined && lu.nom !== null) return lu.nom;
  if (role !== 'equipe') return empreinte === null ? 'Client inconnu' : `Client ${empreinte.slice(0, 12)}`;
  return lu !== undefined && lu.id === null ? PHRASES.clienteSansCompte : NOM_INDISPONIBLE;
}

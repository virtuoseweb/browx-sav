// Lot B (CRM en lecture seule) : phrases et liens purs, sans base ni réseau (testés par lib/echanges-cliente.spec.ts). Les faits viennent de la base
// (lib/echanges-base.ts, lib/demandes-base.ts traitementsDesDemandes) ; les mots, de lib/vocabulaire-equipe.ts.
import { dateCourte } from './fiche-cliente.ts';
import { quand } from './demandes.ts';
import { hrefDemandes } from './demandes-clientes.ts';
import { hrefFicheCliente } from './liaison-demande.ts';
import { DEMANDES, ECHANGES, FICHE_CLIENTE, NAVIGATION, RECLAMATION_EQUIPE, STATUT_TICKET_EQUIPE } from './vocabulaire-equipe.ts';

export interface DernierMessage { le: Date; source: 'gmail' | 'lecture' }
export interface Reclamation { statut: string; codeAction: string; le: Date }

const nom = (table: Readonly<Record<string, string>>, code: string): string | null => (Object.hasOwn(table, code) ? table[code]! : null);

// « Réclamation envoyée à Futurlog (colis immobile), le 10 nov. » ; null si le statut n'est pas dans la liste (jamais le code brut).
export function reclamationEnMots(r: Reclamation, maintenant: Date): string | null {
  const statut = nom(STATUT_TICKET_EQUIPE, r.statut);
  return statut === null ? null : ECHANGES.reclamation(statut, nom(RECLAMATION_EQUIPE, r.codeAction), dateCourte(r.le, maintenant));
}

// Lignes sous une demande de la fiche cliente : date du dernier message (Gmail, ou « lu » quand la date Gmail est inconnue), réclamation Futurlog.
export function lignesEchanges(f: { dernierMessage: DernierMessage | null; reclamation: Reclamation | null }, maintenant: Date): string[] {
  const lignes: string[] = [];
  if (f.dernierMessage !== null) {
    const q = quand(f.dernierMessage.le, maintenant);
    lignes.push(f.dernierMessage.source === 'gmail' ? DEMANDES.parCliente.dernierMessage(q) : DEMANDES.parCliente.dernierMessageLu(q));
  }
  const r = f.reclamation === null ? null : reclamationEnMots(f.reclamation, maintenant);
  if (r !== null) lignes.push(r);
  return lignes;
}

// Page commande : une ligne par demande liée qui porte une réclamation Futurlog. `reclamations` null : lecture en échec, rien d'affirmé.
// `reclamations` : la plus récente de CETTE commande par demande (lib/echanges-base.ts derniereReclamationParDemande).
export function reclamationsLiees(ids: readonly number[], reclamations: ReadonlyMap<number, Reclamation> | null, maintenant: Date): { demande: number; texte: string }[] {
  if (reclamations === null) return [];
  return ids.flatMap((demande) => {
    const t = reclamations.get(demande);
    const texte = t === undefined ? null : reclamationEnMots(t, maintenant);
    return texte === null ? [] : [{ demande, texte }];
  });
}

// Fil d'Ariane de la commande : Clientes > cliente (lien vers sa fiche) ; cliente inconnue ou identifiant invalide : l'existant.
export function arianeCommande(cliente: { id: string; nom: string | null } | null): { href: string; libelle: string }[] {
  const base = [{ href: '/clients', libelle: NAVIGATION.clientes }];
  const fiche = cliente === null ? null : hrefFicheCliente({ shopifyId: cliente.id });
  return cliente === null || fiche === null ? base : [...base, { href: fiche, libelle: cliente.nom ?? FICHE_CLIENTE.sansNom }];
}

// Carnet de l'équipe : la vue existante « À vous de répondre », rangée par cliente (aucun filtre « sans compte »).
export const hrefDemandesParCliente = (): string => hrefDemandes({ vue: 'a-vous', sujet: null, affichage: 'clientes', tri: 'recentes' });

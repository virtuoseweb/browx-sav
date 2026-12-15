// Valeurs des balises d'une campagne `message` (`{prenom}`, `{numero_commande}`, `{numero_suivi}`), lues CIBLE PAR CIBLE au moment du traitement,
// avec les mêmes règles que la page d'une demande (app/(app)/dossiers/[id]/vue-equipe.tsx, valeursLues) : mêmes sources, puis valeursDeLaDemande
// (lib/reponses-equipe.ts) : une seule commande citée, un seul n° de suivi, jamais d'adresse, de téléphone ni de lien de suivi.
// - n° de commande : ceux que la demande cite ; sans n° cité, les commandes retrouvées par l'identité (les deux plus récentes) ;
// - n° de suivi : les colis des états Futurlog gardés en base pour ces commandes (aucun appel) ;
// - prénom : le nom du client Shopify de ces commandes, sinon le nom du dernier message de la cliente dans Gmail.
// Rien n'est écrit ni gardé : les valeurs servent à remplir le texte de CETTE cible, en mémoire. Pas de `server-only` : testé par node --test.
import { estAdresseBrowX } from '../../jobs/entree.ts';
import { hacherDemandeur } from '../../store/db.ts';
import type { Db } from '../../store/db.ts';
import { etatsFuturlogDe } from '../../store/etats-futurlog.ts';
import { identiteDuDossier } from '../../store/identite.ts';
import { dossier as vueDossier, lecteurSql } from '../../store/vue-client.ts';
import { COMMANDES_MAX, boiteSav, lireClientShopify, lireFils } from './lecture-directe.ts';
import type { ClientShopify, FilsAffiches, Lecture, MessageAffiche } from './lecture-directe.ts';
import { valeursDeLaDemande } from './reponses-equipe.ts';
import type { Valeurs } from './variables-reponse.ts';

export const BALISES_CAMPAGNE = ['prenom', 'numero_commande', 'numero_suivi'] as const;
export type BaliseCampagne = (typeof BALISES_CAMPAGNE)[number];

const COMMANDES_RETROUVEES = 2; // comme la page d'une demande (COMMANDES_RETROUVEES_AFFICHEES)

// Lectures injectables : le vrai dépôt lit la base, Shopify et Gmail ; les tests donnent des lectures fixes.
export interface LecturesValeurs {
  demande(dossierId: number): Promise<{ client: string | null; commandes: string[] } | null>;
  retrouvees(dossierId: number): Promise<string[]>; // commandes retrouvées par l'identité (sans n° cité)
  suivis(commandes: string[]): Promise<(string | null)[]>; // n° de suivi des colis gardés en base pour ces commandes
  clientShopify(empreinte: string, commandes: string[], maintenant: Date): Promise<Lecture<ClientShopify>>;
  fils(filId: string): Promise<Lecture<FilsAffiches>>;
  boite: string | null;
}

const deNous = (adresse: string, boite: string | null): boolean => boite !== null && estAdresseBrowX(adresse.trim(), boite);
function deLaCliente(adresse: string, demandeur: string | null): boolean {
  if (demandeur === null) return true; // demandeur inconnu : tout message hors Brow.X est le sien (comme la page)
  try { return hacherDemandeur(adresse) === demandeur; } catch { return true; }
}
// Dernier message de la cliente (ni brouillon, ni de Brow.X) : même règle que dernierDeLaCliente de la page d'une demande.
export function dernierMessageDeLaCliente(lus: FilsAffiches, boite: string | null, demandeur: string | null): MessageAffiche | null {
  return lus.fils.flatMap((f) => f.messages).filter((m) => !m.brouillon && !deNous(m.adresse, boite) && deLaCliente(m.adresse, demandeur))
    .sort((a, b) => b.date - a.date)[0] ?? null;
}

// Valeurs des balises demandées. `null` : une lecture nécessaire est indisponible et aucune autre source ne donne la valeur (la cible reste à
// traiter, rien n'est refusé à tort). Une valeur absente alors que les lectures ont répondu reste vide : la cible est refusée par l'appelant.
export async function lireValeursCampagne(
  l: LecturesValeurs, dossierId: number, filId: string, maintenant: Date, balises: readonly BaliseCampagne[],
): Promise<Valeurs | null> {
  const d = await l.demande(dossierId);
  if (d === null) return {};
  const retrouvees = d.commandes.length === 0 ? (await l.retrouvees(dossierId)).slice(0, COMMANDES_RETROUVEES) : [];
  const commandes = retrouvees.length > 0 ? retrouvees : d.commandes.slice(0, COMMANDES_MAX);
  const suivis = balises.includes('numero_suivi') ? await l.suivis(commandes) : [];
  let nomShopify: string | null = null;
  let nomGmail: string | null = null;
  let indisponible = false;
  if (balises.includes('prenom')) {
    if (d.client !== null && commandes.length > 0) {
      const s = await l.clientShopify(d.client, commandes, maintenant);
      if (s.etat === 'ok') nomShopify = s.valeur.client?.nom ?? null;
      else indisponible = true;
    }
    // Le nom Shopify prime (valeursDeLaDemande) : Gmail n'est lu que sans lui.
    if (nomShopify === null || nomShopify.trim() === '') {
      const g = await l.fils(filId);
      if (g.etat === 'ok') nomGmail = dernierMessageDeLaCliente(g.valeur, l.boite, d.client)?.de ?? null;
      else indisponible = true;
    }
  }
  const v = valeursDeLaDemande({ nomShopify, nomGmail, emailGmail: null, commandes, suivis });
  const retenues: Valeurs = {};
  for (const b of balises) retenues[b] = v[b];
  if (indisponible && balises.includes('prenom') && !(typeof retenues.prenom === 'string' && retenues.prenom.trim() !== '')) return null;
  return retenues;
}

export function lecturesReelles(db: Db, env: Record<string, string | undefined>): LecturesValeurs {
  return {
    async demande(id) {
      const v = await vueDossier(lecteurSql(db), id);
      return v === null ? null : { client: v.dossier.client, commandes: v.dossier.commandes };
    },
    async retrouvees(id) {
      return (await identiteDuDossier(db, id).catch(() => null))?.commandes ?? [];
    },
    async suivis(commandes) {
      const lus = await etatsFuturlogDe(db, commandes);
      return lus.lignes.flatMap((x) => x.expeditions.flatMap((e) => e.colis.map((c) => c.numeroSuivi)));
    },
    clientShopify: (empreinte, commandes, maintenant) => lireClientShopify(env, empreinte, commandes, maintenant),
    fils: (filId) => lireFils(env, [filId]),
    boite: boiteSav(env)?.toLowerCase() ?? null,
  };
}

// Relevé des alertes de Futurlog (ALERTES-FUTURLOG-1224), appelé par executerPassage après les décisions, jamais en rejeu, ni pour un fil ou une campagne.
// LECTURE SEULE dehors : une recherche Gmail (Corbeille comprise : l'équipe y met ces e-mails, souvent avant le passage, qui ne lit que la boîte de réception)
// et un messages.get par message jamais ouvert. Aucune étiquette, aucun envoi, aucun appel à l'IA. Les commandes en erreur sont celles que le passage a déjà
// lues (GetOrderErrors). Une panne ne fait JAMAIS échouer le passage : un compte, et la lecture précédente reste, avec sa date.
import type { MessageGmail } from '../connectors/gmail.ts';
import { ALERTES_JOURS, DOMAINE_ALERTES, EXPEDITEUR_ALERTES, alerteDuMail, sansAnciennes } from '../core/alertes-futurlog.ts';
import type { AlerteGardee } from '../core/alertes-futurlog.ts';
import type { MemoireAlertes } from '../store/alertes-futurlog.ts';
import { authentifieParGoogle } from './entree.ts';

export const REQUETE_ALERTES = `from:${EXPEDITEUR_ALERTES} {subject:"problème de livraison" subject:"erreur sur la commande"} newer_than:${ALERTES_JOURS}d`;
export const PAR_PAGE_ALERTES = 500;
export const ALERTES_LUES_MAX = 40; // messages ouverts par passage : environ cinq arrivent par jour, et le quota Gmail sert d'abord aux demandes
export const BUDGET_ALERTES_MS = 60_000;

export interface GmailAlertes {
  lister(): Promise<string[]>; // identifiants, du plus récent au plus ancien
  lire(id: string): Promise<MessageGmail>;
}
export interface DepotAlertes {
  lire(): Promise<MemoireAlertes>;
  garder(m: MemoireAlertes, maintenant: Date): Promise<boolean>;
  garderErreurs(numeros: readonly string[], maintenant: Date): Promise<boolean>;
}

// Alerte d'un message authentifié ; null : autre e-mail, forme inconnue, expéditeur non authentifié, message classé dans le Spam.
export function alerteDuMessage(m: MessageGmail): AlerteGardee | null {
  if (m.labelIds.includes('SPAM') || !authentifieParGoogle(m, DOMAINE_ALERTES)) return null;
  const a = alerteDuMail({ de: m.de.adresse, objet: m.objet, texte: m.texte });
  return a === null ? null : { id: m.id, le: new Date(m.date).toISOString(), ...a };
}

export async function releverAlertes(d: {
  gmail: GmailAlertes; depot: DepotAlertes; erreurs: ReadonlySet<string> | null; maintenant: Date; compter(cle: string, n?: number): void; horloge?: () => number;
}): Promise<void> {
  const { gmail, depot, erreurs, maintenant, compter } = d;
  // Lecture impossible (null) : la liste précédente reste, jamais une liste vide.
  if (erreurs === null) compter('commandes_en_erreur_illisibles');
  else if (await depot.garderErreurs([...erreurs], maintenant).catch(() => false)) compter('commandes_en_erreur', erreurs.size);
  else compter('commandes_en_erreur_non_gardees');
  try {
    const memoire = await depot.lire(); // illisible : lève, et rien n'est écrasé
    const listes = await gmail.lister();
    const connus = new Set([...memoire.alertes.map((a) => a.id), ...memoire.ignores]);
    // Les plus anciens d'abord : la commande la plus proche du rejet, et les e-mails que la Corbeille va effacer.
    const nouveaux = listes.filter((id) => !connus.has(id)).reverse();
    const alertes = [...memoire.alertes];
    const ignores = memoire.ignores.filter((id) => listes.includes(id));
    const horloge = d.horloge ?? Date.now;
    const fin = horloge() + BUDGET_ALERTES_MS;
    let ouverts = 0;
    for (const id of nouveaux.slice(0, ALERTES_LUES_MAX)) {
      if (horloge() > fin) break;
      ouverts += 1;
      let m: MessageGmail;
      try {
        m = await gmail.lire(id);
      } catch {
        compter('alertes_futurlog_illisibles'); // relu au passage suivant
        continue;
      }
      const a = alerteDuMessage(m);
      if (a === null) ignores.push(id);
      else alertes.push(a);
      compter(a === null ? 'alertes_futurlog_forme_inconnue' : `alertes_futurlog_${a.type}`);
    }
    if (nouveaux.length > ouverts) compter('alertes_futurlog_reportees', nouveaux.length - ouverts);
    if (!(await depot.garder({ alertes: sansAnciennes(alertes, maintenant), ignores }, maintenant))) compter('alertes_futurlog_non_gardees');
  } catch {
    compter('alertes_futurlog_en_echec');
  }
}

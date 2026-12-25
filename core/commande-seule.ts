// ETAT-SANS-NUMERO-1225 (Simon, 2026-12-25 : « Oui, pour l'état seul », amende l'arbitrage 9) : la cliente demande où est son colis sans écrire de n° ; son adresse authentifiée
// n'a qu'une commande. Le CODE donne l'état et le lien de cette commande, en la nommant, à l'adresse qui l'a passée ; l'IA n'en sait rien. Jamais une réclamation, un
// remboursement, un document ni une modification sur cette base : la commande n'entre ni dans les faits, ni dans la décision (numeroRetenu). Module pur.
import { ecritAvantLivraison } from './livraison.ts';
import type { CommandeLue, Entree } from './route/types.ts';

export interface CommandeSeule { numero: string; commande: CommandeLue }
export const FAIT_COMMANDE_SEULE = 'commande_seule'; // code gardé avec la rédaction, jamais montré au rédacteur
const CREEE_JOURS_MAX = 45;
const LIVREE_AVANT_JOURS_MAX = 7;
const JOUR_MS = 86_400_000;

const dernierMessage = (e: Pick<Entree, 'messages'>): number => Math.max(...e.messages.map((m) => Date.parse(m.recuLe)));

// N° de la seule commande de l'adresse, à relire : expéditrice authentifiée, historique lu, aucun n° connu d'elle, une seule commande non annulée avant son message.
// Une commande sans date ou sans n° : on ne sait pas, donc non.
export function numeroDeLaCommandeSeule(e: Readonly<Entree>): string | null {
  if (e.expediteur.authentifie !== true || e.expediteur.replyToDifferent !== false || e.historiqueLu !== true) return null;
  const dernier = dernierMessage(e);
  if (!Number.isFinite(dernier) || Object.keys(e.commandes).length > 0) return null;
  if (e.autresCommandes.some((a) => a.numero === null || a.creeeLe == null || !Number.isFinite(Date.parse(a.creeeLe)))) return null;
  const avant = e.autresCommandes.filter((a) => a.etat !== 6 && Date.parse(a.creeeLe!) <= dernier);
  if (avant.length !== 1) return null;
  const numero = avant[0]!.numero!;
  return e.numerosConnusBase.some((n) => n !== numero) ? null : numero;
}

// L'état de cette commande répond-il à son message ? Récente, à son adresse, ni annulée ni remboursée ni renvoyée ; livrée depuis longtemps quand elle écrit : elle parle
// sans doute d'une autre commande, passée sous une autre adresse.
export function etatSansNumero(e: Readonly<Entree>, c: Readonly<CommandeLue>, intentions: readonly (string | null | undefined)[]): boolean {
  if (c.emailIdentique !== true || c.annulee || c.remboursement || c.retourExistant || c.articleRembourse || c.renvoi === true || !c.etatRelu) return false;
  if (c.creeeIlYaJours === null || c.creeeIlYaJours > CREEE_JOURS_MAX) return false;
  if (c.etat === 90) {
    const livree = c.livreeConnueLe == null ? Number.NaN : Date.parse(c.livreeConnueLe);
    if (!Number.isFinite(livree) || dernierMessage(e) - livree > LIVREE_AVANT_JOURS_MAX * JOUR_MS) return false;
  }
  return intentions.some((x) => x === 'suivi_colis' || x === 'point_relais' || (x === 'livre_non_recu' && ecritAvantLivraison(e, c)));
}

// Paragraphe envoyé : la commande est nommée, pour que la cliente puisse nous reprendre.
export const paragrapheCommandeSeule = (numero: string, suivi: string): string =>
  `Voici où en est votre commande ${numero}.\n\n${suivi}\n\nSi votre message concerne une autre commande, répondez-nous avec son numéro.`;

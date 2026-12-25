// ETAT-SANS-NUMERO-1225 (Simon, 2026-12-25 : « Oui, pour l'état seul », amende l'arbitrage 9) : la cliente demande où est son colis sans écrire de n° ; son adresse authentifiée
// n'a qu'une commande. Le CODE donne l'état et le lien de cette commande, en la nommant, à l'adresse qui l'a passée ; l'IA n'en sait rien. Jamais une réclamation, un
// remboursement, un document ni une modification sur cette base : la commande n'entre ni dans les faits, ni dans la décision (numeroRetenu). Module pur.
import { plier } from './anonymize.ts';
import { ecritAvantLivraison } from './livraison.ts';
import { NOTRE_ETAT } from './route/numero.ts';
import type { CommandeLue, Entree } from './route/types.ts';

export interface CommandeSeule { numero: string; commande: CommandeLue }
// Code gardé avec la rédaction, jamais montré au rédacteur : il porte le n° (`commande_seule_19545`). `envois.commande` reste vide : la commande n'est « citée » nulle part
// (fiche, remboursement, litige, rattachement d'un ticket, annonce de livraison), elle ne sert qu'à relire son état à l'envoi.
const PREFIXE_FAIT = 'commande_seule_';
export const faitCommandeSeule = (numero: string): string => `${PREFIXE_FAIT}${numero.replace('#', '')}`;
export function numeroDuFait(faits: readonly string[] | null | undefined): string | null {
  const n = (faits ?? []).find((x) => x.startsWith(PREFIXE_FAIT))?.slice(PREFIXE_FAIT.length);
  return n !== undefined && /^\d{4,7}$/.test(n) ? `#${n}` : null;
}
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

// Son message dit que la commande est ailleurs : une autre adresse, une autre personne, ou un n° de suivi qui n'est pas celui de cette commande. `adresses` : la sienne et la nôtre.
const AILLEURS = /\b(?:autres? (?:adresses?|mails?|e ?mails?|comptes?|noms?)|other (?:e ?mail|address|account)|otr[ao] (?:correo|cuenta|direccion)|au nom d|sous le nom|(?:mon|ma|mes) (?:mari|epoux|epouse|femme|conjoint|conjointe|compagnon|compagne|collegue|fille|fils|mere|pere|soeur|frere|ami|amie|associee?|patronne?|employee?|salariee?|eleve))\b/;
export function indiceContraire(texte: string, adresses: readonly string[], c: Pick<CommandeLue, 'colisSuivi'>): boolean {
  const miennes = new Set(adresses.map((a) => a.trim().toLowerCase()));
  if ((texte.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) ?? []).some((a) => !miennes.has(a.toLowerCase()))) return true;
  if (AILLEURS.test(plier(texte).replace(/['’-]/g, ' ').replace(/\s+/g, ' '))) return true;
  const net = (t: string): string => t.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const siens = (c.colisSuivi ?? []).map((x) => net(x.numeroSuivi ?? '')).filter((x) => x !== '');
  const sansAdresses = texte.replace(/https?:\/\/\S+|\S+@\S+/g, ' ').replace(/(?<=\d)[ .](?=\d)/g, '');
  const suivis = (sansAdresses.match(/(?<![A-Za-z0-9])[A-Za-z]{0,3}\d[A-Za-z0-9]{7,}(?![A-Za-z0-9])/g) ?? []).map(net)
    .filter((x) => (x.match(/\d/g) ?? []).length >= 7 && !/^(?:0\d{9}|(?:00)?33\d{9})$/.test(x));
  return suivis.some((x) => !siens.some((s) => s === x || s.includes(x) || x.includes(s)));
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
// Déjà donné dans cette conversation : jamais deux fois ; et si elle nous reprend (« pas celle-là »), son n° peut lui être demandé.
export const etatDejaDonne = (echanges: string | undefined): boolean => echanges !== undefined && NOTRE_ETAT.test(echanges);

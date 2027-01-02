// ETAT-SANS-NUMERO-1225 (Simon, 2026-12-25 : « Oui, pour l'état seul », amende l'arbitrage 9) : la cliente demande où est son colis sans écrire de n° ; son adresse authentifiée
// n'a qu'une commande. Le CODE donne l'état et le lien de cette commande, en la nommant, à l'adresse qui l'a passée ; l'IA n'en sait rien. Jamais une réclamation, un
// remboursement, un document ni une modification sur cette base : la commande n'entre ni dans les faits, ni dans la décision (numeroRetenu). Module pur.
import { ecritAvantLivraison } from './livraison.ts';
import { plusieursCommandesEvoquees } from './route/lexiques.ts';
import { NOTRE_ETAT, sansNotreEtat } from './route/numero.ts';
import { plier } from './route/texte.ts';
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

// Ce qu'elle a écrit dit que la commande est peut-être ailleurs : une autre adresse, une autre personne, une autre commande, une date ou un n° qui ne sont pas ceux de celle-ci.
// Les personnes ne se listent pas (« ma nièce », « ma cliente ») : après « mon, ma, mes », tout mot hors d'une liste fermée arrête. Au pire, la réponse d'avant.
const A_ELLE = new Set(('comande comandes colis paquet paquets livraison livraisons envoi expedition suivi numero achat achats produit produits article articles adresse adresses domicile maison boite boites compte mail mails email '
  + 'message messages demande demandes question questions point points relais cote part travail activite prestations rendez rdv salon institut panier kit kits coli tracking facture paiement argent impatience comprehension attention '
  + 'precedent precedents dernier telephone nom prenom code quartier rue ville reception avis site interlocuteur salutations sinceres meileures voeux remerciements felicitations excuses intention connaissance '
  + 'organisation planing agenda clientes clients stock entreprise societe quotidien iphone ipad mobile samsung galaxy smartphone apareil ordinateur').split(' '));
const PROPRE = new Set('premiere premier petite petit propre'.split(' '));
const AILLEURS = new RegExp([
  String.raw`\bautres? (?:adres\w*|mails?|e ?mails?|comptes?|noms?|comandes?|colis|paquets?|achats?)\b`, String.raw`\b(?:adres\w*|e ?mails?|comptes?) (?:\w+ ){0,2}(?:diferente?s?|pro|profesionel\w*|perso|personel\w*)\b`,
  String.raw`\b(?:au|sous le|sous un) nom\b`, String.raw`\bpas (?:cete|cele|la bone|le bon)\b`, String.raw`\best pas (?:ma|mon) (?:comande|colis|paquet)\b`, String.raw`\bmauvaise? (?:comande|colis|numero)\b`,
  String.raw`\b(?:other|another|diferent) (?:e ?mail|adres|acount|order|parcel|name)\b`, String.raw`\b(?:not|isnt) (?:this|that|the right) (?:order|one|parcel)\b`, String.raw`\b(?:otr[ao]s?|diferente) (?:coreo|cuenta|direcion|pedido|paquete|nombre)\b`,
  String.raw`\bmy (?:husband|wife|partner|friend|sister|brother|mother|father|daughter|son|coleague|bos|client|customer)\b`, String.raw`\bmi (?:marido|mujer|esposo|esposa|pareja|amiga|amigo|hermana|hermano|madre|padre|hija|hijo|clienta|jefa)\b`,
].join('|'));
const MOIS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juilet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
const repli = (t: string): string => plier(t).replace(/ +/g, ' ');
// « ma commande du 2 octobre », « commandé le 14/12 » : le jour où la commande a été passée, à un jour près.
interface JourDit { jour: number; mois: number }
const joursLus = (t: string, forme: RegExp): JourDit[] => [...t.matchAll(forme)]
  .map((m) => ({ jour: Number(m[1]), mois: m[2] !== undefined ? Number(m[2]) : MOIS.indexOf((m[3] ?? '').replace(/(.)\1/g, '$1')) + 1 })).filter((d) => d.mois >= 1 && d.mois <= 12 && d.jour >= 1 && d.jour <= 31);
const JOUR_ECRIT = String.raw`(\d{1,2})(?:er)?(?: ?[/.-] ?(\d{1,2})\b| ([a-z]+))`;
function autreJour(texte: string, creeeLe: string | null): boolean {
  const dites = joursLus(plierGarde(texte), new RegExp(String.raw`\b(?:command\w*|achat|achete\w*|passee?)\b(?: \w+){0,4}? (?:du|le) ${JOUR_ECRIT}`, 'g'));
  if (dites.length === 0) return false;
  const cree = creeeLe === null ? Number.NaN : Date.parse(creeeLe);
  if (!Number.isFinite(cree)) return true;
  return dites.some((d) => ![-1, 0, 1].some((k) => { const x = new Date(cree + k * JOUR_MS); return x.getUTCDate() === d.jour && x.getUTCMonth() + 1 === d.mois; }));
}
// COMMANDE-DATEE-1227 (demande 394 : « une commande passée sur votre site le 22 décembre », lue sur sa commande du 1er, la seule dont le n° était connu) : sans n° écrit, le jour
// d'achat qu'elle donne désigne la commande, parmi plusieurs. Forme fermée : entre « commande » et la date, rien qui parle d'une livraison ou d'un envoi (« commande livrée le 22 »).
const JOUR_D_ACHAT = new RegExp(String.raw`(?<!\b(?:pas|jamais|rien) (?:\w+ )?)\b(?:command(?:es?|ee?s?|er)|achat|achete)\b(?: (?:passee?s?|effectuee?s?|faite?s?|realisee?s?|sur|votre|le site|site|internet|en ligne|boutique|chez|vous)){0,6} (?:du|le|en date du) ${JOUR_ECRIT}`, 'g');
const jourParis = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });
// Entrée remise à la voie C seule (jamais au routeur ni aux actions) : cette commande est la seule de l'adresse, le n° connu en base d'un ancien échange est oublié. Tout le
// reste de ETAT-SANS-NUMERO-1225 s'applique ensuite. Un seul jour écrit, une seule commande non annulée ce jour-là ; sinon null, comme avant.
export function entreeDeLaCommandeDatee(e: Readonly<Entree>): Entree | null {
  const dites = joursLus(plierGarde(sansNotreEtat(e.messages.map((m) => m.texte).join('\n'))), JOUR_D_ACHAT);
  const dernier = dernierMessage(e);
  if (new Set(dites.map((d) => `${d.jour}/${d.mois}`)).size !== 1 || !Number.isFinite(dernier) || e.historiqueLu !== true) return null;
  if (e.autresCommandes.some((a) => a.numero === null || a.creeeLe == null || !Number.isFinite(Date.parse(a.creeeLe)))) return null;
  const d = dites[0]!;
  const ceJour = e.autresCommandes.filter((a) => {
    const t = Date.parse(a.creeeLe!);
    const [, mois, jour] = jourParis.format(t).split('-').map(Number);
    return a.etat !== 6 && t <= dernier && dernier - t <= CREEE_JOURS_MAX * JOUR_MS && jour === d.jour && mois === d.mois;
  });
  // La commande déjà lue (l'ancien n°) n'est pas dans `autresCommandes` : du même jour, à un jour près, ou sans âge, elle est peut-être celle dont elle parle.
  const age = ceJour[0]?.creeeIlYaJours ?? null;
  if (ceJour.length !== 1 || Object.values(e.commandes).some((c) => age === null || c.creeeIlYaJours === null || Math.abs(c.creeeIlYaJours - age) <= 1)) return null;
  return { ...e, commandes: {}, numerosConnusBase: [], autresCommandes: ceJour };
}
const plierGarde = (t: string): string => t.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’]/g, ' ').replace(/\s+/g, ' ');

export function indiceContraire(texte: string, adresses: readonly string[], c: Pick<CommandeLue, 'colisSuivi'>, creeeLe: string | null): boolean {
  const miennes = new Set(adresses.map((a) => a.trim().toLowerCase()));
  if ((texte.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) ?? []).some((a) => !miennes.has(a.toLowerCase()))) return true;
  const sans = sansNotreEtat(texte).replace(/https?:\/\/\S+|\S+@\S+/g, ' ');
  const t = repli(sans.replace(/['’]/g, ' '));
  if (plusieursCommandesEvoquees(sans) || AILLEURS.test(t) || autreJour(sans, creeeLe)) return true;
  const mots = t.split(' ');
  if (mots.some((m, k) => /^(?:mon|ma|mes)$/.test(m) && mots[k + 1] !== undefined && !A_ELLE.has(PROPRE.has(mots[k + 1]!) ? mots[k + 2] ?? '' : mots[k + 1]!))) return true;
  // Un nombre écrit après « commande » et que l'extracteur n'a pas pris (trop long, trop court) : son n°, mal écrit. Une année n'en est pas un.
  if (/\b(?:commandes?|cde|order|pedido)\b[^\d\n]{0,12}(?!20\d\d\b)\d{3,}/i.test(sans)) return true;
  const net = (x: string): string => x.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const siens = (c.colisSuivi ?? []).map((x) => net(x.numeroSuivi ?? '')).filter((x) => x !== '');
  const sansTelephone = sans.replace(/(?:\+|\b00)\d[\d .()-]{7,}\d/g, ' ').replace(/(?<!\d[ .-]?)\b0\d(?:[ .-]?\d{2}){4}\b/g, ' ').replace(/(?<=\d)[ .](?=\d)/g, '');
  const suivis = (sansTelephone.match(/(?<![A-Za-z0-9])[A-Za-z]{0,3}\d[A-Za-z0-9]{7,}(?![A-Za-z0-9])/g) ?? []).map(net)
    .filter((x) => (x.match(/\d/g) ?? []).length >= 7 && !/^[6-9]\d{8}$/.test(x));
  return suivis.some((x) => !siens.some((y) => y === x || y.includes(x) || x.includes(y)));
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
// Déjà donné dans cette conversation : jamais deux fois.
export const etatDejaDonne = (echanges: string | undefined): boolean => echanges !== undefined && NOTRE_ETAT.test(echanges);

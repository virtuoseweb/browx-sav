// Écran Aujourd'hui de l'équipe (lot U3, docs/ux-equipe.md §3.1) : fonctions pures, sans base ni réseau, testées par lib/aujourdhui.spec.ts ;
// une seule requête construite ici sans être exécutée (requeteReponduesSeule, lot 5), testée sur base locale par le même fichier.
// Le composant (components/aujourdhui.tsx) lit la base, Gmail et Shopify, puis passe les valeurs lues ici : salutation, date et ancienneté à
// l'heure de Paris, sujet d'une demande, extrait du dernier message de la cliente, phrases rédigées « Depuis 24 h », ventes et colis immobiles.
// Les mots viennent de lib/vocabulaire-equipe.ts (AUJOURDHUI) ; aucun chiffre n'est supposé : une valeur absente ne produit pas de phrase.
import { and, eq, gte, inArray, not, sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { MESSAGES_ATTENTE } from '../../core/route/types.ts';
import type { CodeMessage } from '../../core/route/types.ts';
import { estAdresseBrowX } from '../../jobs/entree.ts';
import { envois } from '../../store/schema.ts';
import { arrondiPourcent, pourcent } from './business.ts';
import type { ComparaisonVentes } from './business.ts';
import { AUJOURDHUI, NOM_INDISPONIBLE, PHRASES, SUJETS, SUJET_QUESTION_AVANT_ACHAT } from './vocabulaire-equipe.ts';

const FUSEAU = 'Europe/Paris';
const MINUTE_MS = 60_000;
// Typographie française : insécable entre un nombre et son unité (« 3 h », « 5 jours ») ; fine insécable avant « % ».
const NBSP = '\u00a0';
const FINE = '\u202f';
// Deux-points précédés d'une fine insécable, entre un libellé et sa valeur (« Ventes des 30 derniers jours : 18 400 € »).
export const DEUX_POINTS = `${FINE}: `;

// Prénom de la session Google (« Cindy Exemple » → « Cindy ») ; rien si le nom manque ou n'est qu'une adresse : la salutation dit alors « Bonjour ».
export function prenomDe(nom: string | null | undefined): string | null {
  const premier = (nom ?? '').trim().split(/\s+/)[0] ?? '';
  if (premier === '' || premier.includes('@')) return null;
  return premier;
}

export const salutation = (prenom: string | null): string => (prenom === null ? AUJOURDHUI.bonjour : `${AUJOURDHUI.bonjour} ${prenom}`);

const formatJour = new Intl.DateTimeFormat('fr-FR', { timeZone: FUSEAU, weekday: 'long', day: 'numeric', month: 'long' });
// « jeudi 13 novembre », à l'heure de Paris (jamais celle du serveur).
export const dateDuJour = (maintenant: Date): string => formatJour.format(maintenant).replace(/ 1 /, ' 1er '); // « mardi 1er décembre »

const formatCle = new Intl.DateTimeFormat('en-CA', { timeZone: FUSEAU, year: 'numeric', month: '2-digit', day: '2-digit' });
// Numéro du jour calendaire de Paris (jours depuis l'époque), pour compter « hier » et « il y a 3 jours » sans dépendre du fuseau du serveur.
function jourParis(d: Date): number {
  const [a, m, j] = formatCle.format(d).split('-').map(Number);
  return Math.round(Date.UTC(a!, m! - 1, j!) / 86_400_000);
}

// Ancienneté d'une demande : « il y a 25 min », « il y a 3 h » le jour même, « hier », puis « il y a 4 jours » (jours calendaires de Paris).
export function depuisQuand(d: Date, maintenant: Date): string {
  const jours = jourParis(maintenant) - jourParis(d);
  if (jours <= 0) {
    const min = Math.max(0, Math.floor((maintenant.getTime() - d.getTime()) / MINUTE_MS));
    if (min < 1) return AUJOURDHUI.aLInstant;
    return min < 60 ? AUJOURDHUI.ilYa(`${min}${NBSP}min`) : AUJOURDHUI.ilYa(`${Math.floor(min / 60)}${NBSP}h`);
  }
  if (jours === 1) return AUJOURDHUI.hier;
  return AUJOURDHUI.ilYa(`${jours}${NBSP}jours`);
}

// Sujet d'une demande (pourquoi elle écrit) : la liste fermée des sujets. Prospect ou démarchage (famille prospect des deux lectures, ou de la
// seule présente) : « Question avant achat ». Lectures A et B différentes : celle de A. Aucune lecture : « Autre ». Jamais un code.
export function sujetDe(a: string | null, b: string | null, famille: Readonly<Record<string, string>>): string {
  const fa = a === null ? null : famille[a] ?? null;
  const fb = b === null ? null : famille[b] ?? null;
  if ((fa === 'prospect' && (fb === null || fb === 'prospect')) || (fa === null && fb === 'prospect')) return SUJET_QUESTION_AVANT_ACHAT;
  const i = a ?? b;
  return i !== null && Object.hasOwn(SUJETS, i) ? SUJETS[i as keyof typeof SUJETS] : SUJETS.autre_sav;
}

export interface MessageLu { date: number; adresse: string; texte: string; brouillon: boolean; automatique?: boolean }

const EXTRAIT_MAX = 280; // l'écran en montre deux lignes ; le reste est coupé par le style, le texte n'a pas à être plus long

// Texte d'un message réduit à ce qu'elle a écrit : citations « > » et historique (« Le … a écrit : ») retirés, blancs réunis.
export function nettoyerExtrait(texte: string): string {
  const lignes: string[] = [];
  for (const l of texte.split(/\r?\n/)) {
    if (/^\s*(le|on)\s.+(a écrit|wrote)\s*:?\s*$/i.test(l) || /^-{2,}\s*(message d'origine|original message)/i.test(l)) break;
    if (/^\s*>/.test(l)) continue;
    lignes.push(l);
  }
  const plat = lignes.join(' ').replace(/\s+/g, ' ').trim();
  return plat.length <= EXTRAIT_MAX ? plat : `${plat.slice(0, EXTRAIT_MAX).replace(/\s+\S*$/, '')}…`;
}

// Dernier message de la cliente dans la conversation : ni un brouillon, ni un message de l'équipe (règle du moteur, jobs/entree.ts
// estAdresseBrowX : la boîte SAV ou toute adresse de son domaine, sauf webmail), sinon l'extrait serait notre réponse. Boîte inconnue : on ne
// sait pas qui est qui, aucun extrait. Aucun message d'elle, ou rien de lisible : null, l'écran n'invente pas d'extrait.
export function extraitDeLaCliente(messages: readonly MessageLu[], boite: string | null): string | null {
  const b = (boite ?? '').trim();
  if (b === '') return null;
  const siens = messages.filter((m) => !m.brouillon && !estAdresseBrowX(m.adresse.trim(), b)).sort((x, y) => x.date - y.date);
  const dernier = siens.at(-1);
  if (dernier === undefined) return null;
  const t = nettoyerExtrait(dernier.texte);
  return t === '' ? null : t;
}

// « Vous avez répondu dans Gmail » : le dernier message envoyé de la conversation (brouillons exclus) vient de l'équipe (règle du moteur,
// estAdresseBrowX : la boîte SAV ou son domaine) ET il suit l'exception la plus ancienne de la demande (`depuis`). Sans la date, la réponse du
// service envoyée avant une exception de l'exécuteur (envoi incertain) passerait pour la vôtre. Boîte inconnue : jamais affirmé.
// Limite : MessageAffiche (lib/lecture-directe.ts) n'expose pas les libellés Gmail ; une réponse partie d'un alias d'un autre domaine (SENT) n'est pas vue.
export function reponduDansGmail(messages: readonly MessageLu[], boite: string | null, depuis: Date): boolean {
  const b = (boite ?? '').trim();
  if (b === '') return false;
  const deNous = (m: MessageLu): boolean => estAdresseBrowX(m.adresse.trim(), b);
  // L'accusé automatique de notre boîte n'est pas une réponse (ACCUSE-AUTOMATIQUE-1222) ; un message automatique reçu garde sa place.
  const dernier = messages.filter((m) => !m.brouillon && !(m.automatique === true && deNous(m))).sort((x, y) => x.date - y.date).at(-1);
  return dernier !== undefined && deNous(dernier) && dernier.date > depuis.getTime();
}

// Nom à lire au lecteur d'écran : le vrai nom, sinon null (« cette demande ») ; jamais « Nom indisponible » ni « Cliente sans compte Shopify ».
export const nomReel = (nom: string | null): string | null => (nom === null || nom === NOM_INDISPONIBLE || nom === PHRASES.clienteSansCompte ? null : nom);

// Demandes en attente sans page : dites en mots (aucune : rien) ; `seule` quand aucune demande nommée n'est listée au-dessus.
export const phraseSansDossier = (n: number, seule = false): string | null => (Number.isInteger(n) && n > 0 ? AUJOURDHUI.sansPage(n, seule) : null);

// « Les voir » montre au plus N commandes : au-delà, la liste le dit (« et 5 autres ») plutôt que de s'arrêter sans un mot.
export const autresColis = (nombre: number, montres: number): string | null => (nombre > montres ? AUJOURDHUI.etAutres(nombre - montres) : null);

// --- Depuis 24 h ---

// Pas de compte « attendent votre réponse » ici (contre-revue U3) : la liste « À vous de répondre », juste au-dessus, est le seul compte de
// l'écran ; un compte d'e-mails des 24 h la contredisait (unités et périodes différentes).
export interface Journee {
  lus: number; // e-mails lus par le service : décisions du tri (hors rejeu, hors exécuteur des envois) et e-mails de robots écartés
  ignores: number; // parmi eux, publicités et robots
}

const pluriel = (n: number, s = 's'): string => (n > 1 ? s : '');

// « Depuis 24 h, j'ai lu 14 e-mails, dont 2 ignorés (publicité, robots). » Ignorés à zéro : tus. Comptes incohérents (négatifs, ignorés
// plus nombreux que les lus) : null, rien n'est écrit.
export function phraseJournee(j: Journee): string | null {
  const { lus, ignores } = j;
  if (![lus, ignores].every((n) => Number.isInteger(n) && n >= 0) || ignores > lus) return null;
  if (lus === 0) return AUJOURDHUI.aucunEmail;
  const debut = `${AUJOURDHUI.depuis24h}, j’ai lu ${lus} e-mail${pluriel(lus)}`;
  return ignores > 0 ? `${debut}, dont ${ignores} ignoré${pluriel(ignores)} (publicité, robots).` : `${debut}.`;
}

// « J'ai répondu seule » (lot 5, 2026-11-16) : une réponse d'attente (MESSAGES_ATTENTE, T15) n'est pas une réponse, la demande revient à l'équipe ;
// elle n'est jamais comptée. Seule lecture de base de ce fichier : la requête est construite ici (testée par lib/aujourdhui.spec.ts), le composant
// (components/aujourdhui.tsx, compterJournee) l'exécute. Clientes à qui le service a répondu seul : une par adresse (empreinte), sinon par demande.
export const CODES_HORS_REPONDU_SEULE: readonly string[] = MESSAGES_ATTENTE;
export const compteCommeReponduSeule = (codeMessage: string): boolean => !(CODES_HORS_REPONDU_SEULE as readonly string[]).includes(codeMessage);
export function requeteReponduesSeule(db: Pick<PgDatabase<PgQueryResultHKT>, 'select'>, depuis: Date) {
  return db.select({ n: sql<number>`count(distinct coalesce(${envois.demandeurHache}, 'd' || ${envois.dossierId}::text, 'e' || ${envois.id}::text))`.mapWith(Number) })
    .from(envois).where(and(eq(envois.statut, 'envoye'), gte(envois.envoyeLe, depuis), not(inArray(envois.codeMessage, [...CODES_HORS_REPONDU_SEULE] as CodeMessage[]))));
}

// « J'ai répondu seule à 9 clientes. » N'est rendue que si au moins un sujet est en réponse automatique (docs/ux-equipe.md §2, défaut 2) :
// l'appelant décide, cette fonction ne fait qu'écrire.
export function phraseRepondueSeule(n: number): string | null {
  if (!Number.isInteger(n) || n < 0) return null;
  return n === 0 ? AUJOURDHUI.repondueSeuleAucune : `J’ai répondu seule à ${n} cliente${pluriel(n)}.`;
}

// --- Un chiffre utile ---

const formatsMontant = new Map<string, Intl.NumberFormat>();
// Montant en centimes, en euros français (« 18 400 € » : pas de décimales au-dessus de 1 000, sinon deux) ; devise inconnue d'Intl : code en clair.
export function montant(centimes: number, devise: string): string {
  const entier = Math.abs(centimes) >= 100_000;
  const cle = `${devise}:${entier}`;
  try {
    let f = formatsMontant.get(cle);
    if (f === undefined) {
      f = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: devise, maximumFractionDigits: entier ? 0 : 2, minimumFractionDigits: entier ? 0 : 2 });
      formatsMontant.set(cle, f);
    }
    return f.format(entier ? Math.round(centimes / 100) : centimes / 100);
  } catch {
    return `${(centimes / 100).toFixed(2)} ${devise}`;
  }
}


export interface VentesAffichees { valeur: string; comparaison: string | null }

// Valeur des ventes des 30 derniers jours : le total, « au moins » s'il est partiel ; total illisible (deux devises) : le nombre de commandes.
// Comparaison : seulement quand U2 l'a calculée (deux périodes complètes, même devise), jamais devinée.
export function ventesAffichees(v: { commandes: number; total: number | null; devise: string | null; partiel: boolean }, c: ComparaisonVentes | null): VentesAffichees {
  const auMoins = v.partiel ? 'au moins ' : '';
  const valeur = v.total !== null && v.devise !== null
    ? `${auMoins}${montant(v.total, v.devise)}`
    : `${auMoins}${v.commandes} commande${pluriel(v.commandes)}`;
  return { valeur, comparaison: comparaisonVentes(c) };
}

export function comparaisonVentes(c: ComparaisonVentes | null): string | null {
  if (c === null || c.total === null || !Number.isFinite(c.total)) return null;
  // Même arrondi et même forme que Mes chiffres (lib/business.ts `pourcent`).
  const a = arrondiPourcent(c.total);
  if (a === 0) return AUJOURDHUI.ventesAutant;
  return a > 0 ? AUJOURDHUI.ventesPlus(pourcent(a)) : AUJOURDHUI.ventesMoins(pourcent(a));
}

// Suivi interrompu (état 40 figé, groupe à part) : rien quand il n'y en a aucun. Même pluriel que le vocabulaire, jamais « immobile ».
export function phraseSuiviInterrompu(s: { nombre: number; seuilJours: number }): string | null {
  return Number.isInteger(s.nombre) && s.nombre > 0 ? AUJOURDHUI.colisInterrompu(s.nombre, s.seuilJours) : null;
}

// Mention discrète des enlèvements à l'entrepôt écartés du compte (jamais listés) : rien à zéro.
export function phraseEnlevements(n: number): string | null {
  return Number.isInteger(n) && n > 0 ? AUJOURDHUI.colisEnlevements(n) : null;
}

// Colis immobiles : rien sans colis en route revu récemment (aucune mesure à dire), « aucun » quand aucun n'est immobile, sinon le compte.
export function phraseColis(c: { nombre: number; enRoute: number; seuilJours: number; partiel: boolean }): string | null {
  if (c.enRoute === 0) return null;
  if (c.nombre === 0) return AUJOURDHUI.colisAucun(c.enRoute, c.seuilJours);
  return `${c.partiel ? 'Au moins ' : ''}${c.nombre} colis n’${c.nombre > 1 ? 'ont' : 'a'} pas bougé depuis ${c.seuilJours}${NBSP}jours ou plus`;
}

// Commandes payées non expédiées, gardées en base (COMMANDES-NON-EXPEDIEES-1219) : la liste du dernier relevé du passage (jobs/commandes-non-expediees.ts) est
// gardée dans `lectures_gardees` (clé ci-dessous, table existante : aucune table neuve), sans donnée de cliente : n° de commande, date de création, jours
// ouvrés. Les faits que juge la règle (core/commandes-non-expediees.ts) se lisent ici, en base seulement : états Futurlog gardés par le passage, tickets du
// service, messages de l'équipe à Futurlog, gestes d'adresse en cours. L'écran relit la garde des tickets au moment de l'affichage : une commande dont le
// ticket est demandé sort de la liste tout de suite, sans attendre le passage suivant.
import { and, eq, inArray, sql } from 'drizzle-orm';
import { ETATS_OUVERTS_GESTE } from '../core/gestes.ts';
import { nonExpedieesActivesDeValeur, nonExpedieesJoursDeValeur, CLE_NON_EXPEDIEES_ACTIVES, CLE_NON_EXPEDIEES_JOURS } from '../core/commandes-non-expediees.ts';
import type { EtatFuturlogLu, FaitsNonExpediee, LigneNonExpediee } from '../core/commandes-non-expediees.ts';
import type { Db } from './db.ts';
import { requeteEtatsFuturlog } from './etats-futurlog.ts';
import { garderLecture, lireLectureGardee } from './lectures-gardees.ts';
import { parametres, tickets } from './schema.ts';
import { gestes } from './schema-gestes.ts';
import { ticketsManuels } from './schema-fils.ts';

export const CLE_LECTURE_NON_EXPEDIEES = 'shopify:nonexpedie:liste';
export const NUMEROS_PAR_LOT = 500;

export async function nonExpedieesActives(db: Pick<Db, 'select'>): Promise<boolean> {
  const [l] = await db.select({ valeur: parametres.valeur }).from(parametres).where(eq(parametres.cle, CLE_NON_EXPEDIEES_ACTIVES));
  return nonExpedieesActivesDeValeur(l?.valeur ?? null);
}

export async function nonExpedieesJours(db: Pick<Db, 'select'>): Promise<number> {
  const [l] = await db.select({ valeur: parametres.valeur }).from(parametres).where(eq(parametres.cle, CLE_NON_EXPEDIEES_JOURS));
  return nonExpedieesJoursDeValeur(l?.valeur ?? null);
}

// Numéros ayant déjà un ticket Futurlog : ticket du service (F1 à F9, `prevu`, `cree` ou `ambigu`) ou nouveau ticket de l'équipe (en attente, en cours,
// envoyé ou d'issue inconnue). Un ticket refusé (`echec`), levé ou annulé ne compte pas : la commande peut en recevoir un.
export async function commandesAvecTicket(db: Pick<Db, 'select'>, numeros: readonly string[]): Promise<Set<string>> {
  const r = new Set<string>();
  for (let i = 0; i < numeros.length; i += NUMEROS_PAR_LOT) {
    const lot = numeros.slice(i, i + NUMEROS_PAR_LOT);
    const service = await db.select({ c: tickets.commande }).from(tickets).where(and(inArray(tickets.commande, lot), inArray(tickets.statut, ['prevu', 'cree', 'ambigu'])));
    for (const l of service) r.add(l.c);
    const equipe = await db.select({ c: ticketsManuels.commande }).from(ticketsManuels)
      .where(and(inArray(ticketsManuels.commande, lot), sql`${ticketsManuels.ticketCible} is null`, inArray(ticketsManuels.statut, ['planifie', 'en_cours', 'envoye', 'ambigu'])));
    for (const l of equipe) if (l.c !== null) r.add(l.c);
  }
  return r;
}

// Numéros dont une modification d'adresse réelle est en cours (geste `adresse` ouvert, jamais une fiche simulée).
export async function commandesAdresseEnAttente(db: Pick<Db, 'select'>, numeros: readonly string[]): Promise<Set<string>> {
  const r = new Set<string>();
  for (let i = 0; i < numeros.length; i += NUMEROS_PAR_LOT) {
    const lot = numeros.slice(i, i + NUMEROS_PAR_LOT);
    const l = await db.select({ c: gestes.commande }).from(gestes)
      .where(and(inArray(gestes.commande, lot), eq(gestes.type, 'adresse'), eq(gestes.simule, false), inArray(gestes.etat, [...ETATS_OUVERTS_GESTE])));
    for (const x of l) r.add(x.c);
  }
  return r;
}

// États Futurlog gardés par le passage (GetShipments, 60 jours) : aucune lecture chez Futurlog.
export async function etatsGardesDesCommandes(db: Pick<Db, 'select'>, numeros: readonly string[]): Promise<Map<string, EtatFuturlogLu[]>> {
  const r = new Map<string, EtatFuturlogLu[]>();
  for (let i = 0; i < numeros.length; i += NUMEROS_PAR_LOT) {
    for (const l of await requeteEtatsFuturlog(db, numeros.slice(i, i + NUMEROS_PAR_LOT))) {
      r.set(l.commande, l.expeditions.map((e) => ({ codeEtat: e.codeEtat, colis: e.colis.map((k) => ({ numeroSuivi: k.numeroSuivi, dateExpedition: k.dateExpedition })) })));
    }
  }
  return r;
}

// Faits de chaque commande pour la règle. `enErreur` : GetOrderErrors lu par le passage (null : illisible).
export async function faitsDesCommandes(db: Pick<Db, 'select'>, numeros: readonly string[], enErreur: ReadonlySet<string> | null): Promise<Map<string, FaitsNonExpediee>> {
  const [etats, avecTicket, adresse] = await Promise.all([etatsGardesDesCommandes(db, numeros), commandesAvecTicket(db, numeros), commandesAdresseEnAttente(db, numeros)]);
  return new Map(numeros.map((n) => [n, {
    futurlog: etats.get(n) ?? null,
    enErreurChezFuturlog: enErreur === null ? null : enErreur.has(n),
    ticketOuvert: avecTicket.has(n),
    adresseEnAttente: adresse.has(n),
  }]));
}

// Le relevé complet remplace le précédent (une commande expédiée sort ; jamais un relevé partiel). Faux : écriture refusée.
export function garderNonExpediees(db: Pick<Db, 'insert'>, lignes: readonly LigneNonExpediee[], maintenant: Date): Promise<boolean> {
  return garderLecture(db, CLE_LECTURE_NON_EXPEDIEES, lignes, maintenant);
}

export interface NonExpedieesLues { lignes: LigneNonExpediee[]; luLe: Date | null }

// Liste affichée : dernier relevé moins les commandes dont un ticket a été demandé depuis (garde relue ici, au moment de l'affichage).
export async function nonExpedieesAffichees(db: Pick<Db, 'select'>): Promise<NonExpedieesLues> {
  const gardee = await lireLectureGardee<LigneNonExpediee[]>(db, CLE_LECTURE_NON_EXPEDIEES);
  if (gardee === null || !Array.isArray(gardee.valeur)) return { lignes: [], luLe: null };
  const avec = await commandesAvecTicket(db, gardee.valeur.map((l) => l.commande));
  return { lignes: gardee.valeur.filter((l) => !avec.has(l.commande)), luLe: gardee.luLe };
}

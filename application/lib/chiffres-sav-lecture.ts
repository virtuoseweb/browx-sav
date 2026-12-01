// Lecture SQL de la section SAV de « Mes chiffres » (lot S, spec §H.1, §H.2, §H.5) : base seule, aucune écriture, aucun appel externe, aucun texte de cliente. Les faits
// de chaque demande viennent des fragments SQL de demandes-base.ts, réutilisés tels quels (aucun nouveau fragment là-bas) ; ceux écrits ici portent des alias préfixés
// « cs_ » pour ne jamais se lier à un alias d'un fragment importé. Le classement (classerTraitement) et le calcul des délais sont dans chiffres-sav.ts, purs.
import { and, asc, gte, lt, not, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { ROUTES, brouillonFerme, MODELES_OMBRE_SEULE } from '../../core/route/types.ts';
import { brouillonsOuvertsDeValeur } from '../../core/gestes-positions.ts';
import { GRAPHE } from '../../core/route/graphe.ts';
import {
  FLUX, FLUX_DU_CODE, fluxDeRoute, modeDeValeur, modeEffectif, modesFluxDeLignes, reglagesDeLignes,
} from '../../store/db.ts';
import type { Db } from '../../store/db.ts';
import { dossiers, parametres } from '../../store/schema.ts';
import { MOTIF_VERSION_REJEU, PREFIXES_EXECUTEUR } from '../../store/tableau.ts';
import { bornesDuJour, jourDeParis } from '../../store/ventes-calcul.ts';
import { ombreConnueDuDossierSql } from '../../store/ombre-humain.ts';
import { inArray } from 'drizzle-orm';
import { classerTraitement, numeroNormalise } from './chiffres-sav.ts';
import {
  CODES_ATTENTE_SQL, exclueEnBase, ombreTraiteEnBase, priseEnBase, repondueDansGmailEnBase, reponseGmailLeEnBase, sujetEnBase, ticketServiceEnBase,
} from './demandes-base.ts';

export type Traitement = 'traite_seul' | 'service_puis_equipe' | 'aurait_traite_seul' | 'ticket_seul' | 'equipe' | 'sans_reponse';
export interface DemandeSav {
  id: number; jour: string;                       // jour de Paris de ouvert_le
  ouvertLe: Date; sujet: string | null;
  traitement: Traitement;
  ombreLue?: boolean;                              // la dernière décision du routeur a sa ligne d'ombre ; absent (jeux synthétiques) : lue
  premiereReponseLe: Date | null; premiereReponseSource: 'service' | 'application' | 'gmail' | null;
  derniereReponseLe: Date | null;
  commande: string | null;                         // numéro normalisé « #15400 » ; JAMAIS écrit en sortie, seulement passé à lireProduitsDesCommandes
}
export interface CouvertureSav { premierJour: string | null; dernierJour: string | null; demandes: number }
export type ModeEnvoiService = 'ouvert' | 'coupe' | 'inconnu';
export interface EtatEnvoiService { mode: ModeEnvoiService; fluxOuverts: string[] }

export const PLAFOND_DEMANDES = 20_000;

const enDate = (v: unknown): Date => (v instanceof Date ? v : new Date(String(v)));
const enDateOuNull = (v: unknown): Date | null => (v === null || v === undefined ? null : enDate(v));
const JOUR = /^\d{4}-\d{2}-\d{2}$/;

// Une demande : un dossier qui n'est pas un e-mail ignoré (exclueEnBase) ET qui a au moins une décision hors rejeu (exclueEnBase est faux pour un dossier qui n'a que des
// décisions de rejeu : il faut le dire).
const aUneDecisionHorsRejeu = sql`exists (select 1 from "decisions" "cs_d" where "cs_d"."dossier_id" = "dossiers"."id" and "cs_d"."version_routeur" not like ${MOTIF_VERSION_REJEU})`;
const estUneDemande = and(not(exclueEnBase), aUneDecisionHorsRejeu)!;

// Réponses parties (statut `envoye` seulement : planifie, prevu, annule, echec et ambigu ne sont pas parties), première et dernière date, par table.
const partie = (table: 'envois' | 'envois_manuels', agregat: 'min' | 'max'): SQL<Date | null> =>
  sql.raw(`(select ${agregat}("cs_r"."envoye_le") from "${table}" "cs_r" where "cs_r"."dossier_id" = "dossiers"."id" and "cs_r"."statut" = 'envoye')`) as SQL<Date | null>;
// Revue du lot 5 : une réponse d'attente du service (MESSAGES_ATTENTE, T15) n'est pas une réponse : elle ne fait ni « traitée seule » ni « service puis
// équipe » (la demande reste à l'équipe). Les envois manuels n'ont pas de code.
const horsAttente = (table: 'envois' | 'envois_manuels', alias: string): string => (table === 'envois' ? ` and "${alias}"."code_message" not in (${CODES_ATTENTE_SQL})` : '');
const existePartie = (table: 'envois' | 'envois_manuels'): SQL<boolean> =>
  sql.raw(`exists (select 1 from "${table}" "cs_x" where "cs_x"."dossier_id" = "dossiers"."id" and "cs_x"."statut" = 'envoye'${horsAttente(table, 'cs_x')})`) as SQL<boolean>;

// Une réponse du service partie APRÈS la dernière décision du routeur (même définition de « décision du routeur » que demandes-base.ts : hors rejeu, hors décision de l'exécuteur
// des envois). Sans elle, la cliente a écrit (ou une exception a été levée) depuis la réponse du service : l'équipe doit intervenir, ou est intervenue, et la demande n'est pas
// « traitée seule », que l'exception ait été marquée « C'est réglé » ou non. Plus stricte que serviceEnvoiDepuisEnBase de la liste (statut `envoye` seul), donc elle l'implique.
const prefixesExecuteur = sql.raw(`'^(${PREFIXES_EXECUTEUR.join('|')}):'`);
const serviceApresLaDerniereDecision = sql<boolean>`exists (select 1 from "envois" "cs_s" where "cs_s"."dossier_id" = "dossiers"."id" and "cs_s"."statut" = 'envoye'${sql.raw(horsAttente('envois', 'cs_s'))}
  and "cs_s"."envoye_le" > coalesce((select max("cs_m"."decide_le") from "decisions" "cs_m" where "cs_m"."dossier_id" = "dossiers"."id"
    and "cs_m"."version_routeur" not like ${MOTIF_VERSION_REJEU} and "cs_m"."message_gmail" !~ ${prefixesExecuteur}), '-infinity'::timestamptz))`;

// Instants d'un jour de Paris : [début de `de`, début du lendemain de `a`[.
function instants(de: string, a: string): { debut: Date; fin: Date } {
  if (!JOUR.test(de) || !JOUR.test(a) || de > a) throw new Error('plage illisible');
  return { debut: bornesDuJour(de).debut, fin: bornesDuJour(a).fin };
}

export async function lireDemandesSav(db: Pick<Db, 'select'>, de: string, a: string, _maintenant: Date): Promise<DemandeSav[]> {
  const { debut, fin } = instants(de, a);
  const lignes = await db.select({
    id: dossiers.id, ouvertLe: dossiers.ouvertLe, commande: dossiers.commande,
    sujet: sql<string | null>`${sujetEnBase}`,
    service: sql<boolean>`${existePartie('envois')}`.mapWith(Boolean),
    manuel: sql<boolean>`${existePartie('envois_manuels')}`.mapWith(Boolean),
    gmail: sql<boolean>`${repondueDansGmailEnBase}`.mapWith(Boolean),
    prise: sql<boolean>`${priseEnBase}`.mapWith(Boolean),
    serviceApres: sql<boolean>`${serviceApresLaDerniereDecision}`.mapWith(Boolean),
    ombre: sql<boolean>`${ombreTraiteEnBase}`.mapWith(Boolean),
    ombreLue: sql<boolean>`${sql.raw(ombreConnueDuDossierSql)}`.mapWith(Boolean),
    ticket: sql<boolean>`${ticketServiceEnBase}`.mapWith(Boolean),
    serviceDebut: sql<Date | null>`${partie('envois', 'min')}`.mapWith(enDateOuNull),
    serviceFin: sql<Date | null>`${partie('envois', 'max')}`.mapWith(enDateOuNull),
    manuelDebut: sql<Date | null>`${partie('envois_manuels', 'min')}`.mapWith(enDateOuNull),
    manuelFin: sql<Date | null>`${partie('envois_manuels', 'max')}`.mapWith(enDateOuNull),
    gmailLe: sql<Date | null>`${reponseGmailLeEnBase}`.mapWith(enDateOuNull),
  }).from(dossiers)
    .where(and(estUneDemande, gte(dossiers.ouvertLe, debut), lt(dossiers.ouvertLe, fin)))
    .orderBy(asc(dossiers.ouvertLe), asc(dossiers.id))
    .limit(PLAFOND_DEMANDES + 1);
  if (lignes.length > PLAFOND_DEMANDES) throw new Error(`trop de demandes à lire (plafond ${PLAFOND_DEMANDES})`);
  return lignes.map((l): DemandeSav => {
    const parties: { le: Date; source: 'service' | 'application' }[] = [];
    if (l.serviceDebut !== null) parties.push({ le: l.serviceDebut, source: 'service' });
    if (l.manuelDebut !== null) parties.push({ le: l.manuelDebut, source: 'application' });
    parties.sort((x, y) => x.le.getTime() - y.le.getTime());
    // La réponse tapée dans Gmail n'a qu'une date, celle du dernier message de l'équipe : elle ne fait la première réponse que si elle est la seule.
    const premiere = parties[0] ?? (l.gmailLe !== null ? { le: l.gmailLe, source: 'gmail' as const } : null);
    const dernieres = [l.serviceFin, l.manuelFin, l.gmailLe].filter((x): x is Date => x !== null);
    const derniere = dernieres.length === 0 ? null : new Date(Math.max(...dernieres.map((x) => x.getTime())));
    return {
      id: l.id, jour: jourDeParis(l.ouvertLe), ouvertLe: l.ouvertLe, sujet: l.sujet,
      traitement: classerTraitement({ service: l.service, equipe: l.manuel || l.gmail, prise: l.prise || (l.service && !l.serviceApres), ombre: l.ombre, ticket: l.ticket }), ombreLue: l.ombreLue,
      premiereReponseLe: premiere?.le ?? null, premiereReponseSource: premiere?.source ?? null, derniereReponseLe: derniere,
      commande: numeroNormalise(l.commande),
    };
  });
}

export async function lireCouvertureSav(db: Pick<Db, 'select'>): Promise<CouvertureSav> {
  const [l] = await db.select({
    premier: sql<Date | null>`min(${dossiers.ouvertLe})`.mapWith(enDateOuNull), dernier: sql<Date | null>`max(${dossiers.ouvertLe})`.mapWith(enDateOuNull),
    n: sql<number>`count(*)`.mapWith(Number),
  }).from(dossiers).where(estUneDemande);
  return { premierJour: l?.premier ? jourDeParis(l.premier) : null, dernierJour: l?.dernier ? jourDeParis(l.dernier) : null, demandes: l?.n ?? 0 };
}

// Codes que le routeur peut émettre : ceux d'une sortie du graphe (core/route/graphe.ts, liste fermée des sorties du routeur). Un code déclaré sans règle
// qui l'émette (lot 1, 2026-11-16 : T13, T15, T16, T18) ne produit aucune décision : son flux ne s'ouvre pas, même réglé en envoi.
const CODES_EMIS: ReadonlySet<string> = new Set(GRAPHE.flatMap((e) => e.noeuds.flatMap((n) => n.sorties.flatMap((x) => (x.code === null ? [] : [x.code])))));

// Les décisions d'envoi que le routeur peut produire pour `flux` : une par route du flux (route d'aujourd'hui = route) et une par code de message du flux (FLUX_DU_CODE)
// émis par le graphe ; un brouillon fermé (brouillonFerme, core/route/types.ts, lu par core/route.ts avec `brouillons_ouverts`) garde sa route cible et a pour route d'aujourd'hui `exception`, comme dans
// la sortie réelle du routeur ; de même un modèle en ombre seule (MODELES_OMBRE_SEULE : T150, T160 à T165). Sert à rejouer modeEffectif, qui juge une décision et non un flux. Un flux n'est ouvert que si l'une d'elles peut partir.
export function sortiesDuFlux(flux: string, brouillonsOuverts: readonly string[] = []): { route: string; routeAujourdhui: string; codeMessage?: string | null }[] {
  const parRoute = ROUTES.filter((r) => fluxDeRoute(r) === flux).map((r) => ({ route: r as string, routeAujourdhui: r as string }));
  const parCode = Object.entries(FLUX_DU_CODE).filter(([code, f]) => f === flux && CODES_EMIS.has(code))
    .map(([code]) => ({ route: 'modele_brow_x', routeAujourdhui: brouillonFerme(code, brouillonsOuverts) || (MODELES_OMBRE_SEULE as readonly string[]).includes(code) ? 'exception' : 'modele_brow_x', codeMessage: code }));
  return [...parRoute, ...parCode];
}

// Mode d'envoi : rejoue le verrou réel d'un envoi automatique (condition C1, store/db.ts) sur une seule lecture de `parametres`. Un flux est ouvert si l'arrêt n'est pas
// posé, `envoi_actif` vaut oui, son disjoncteur n'est pas ouvert et le mode effectif (le plus bas de mode_cron et mode_<flux>, au plus brouillon si le brouillon est fermé) d'au moins une de ses décisions possibles est `envoi`. Une valeur illisible fait lever
// une de ces fonctions : `inconnu`, jamais `ouvert`.
export async function lireModeEnvoiService(db: Pick<Db, 'select'>): Promise<EtatEnvoiService> {
  const cles = ['interrupteur_arret', 'envoi_actif', 'mode_cron', 'brouillons_ouverts', ...FLUX.map((f) => `mode_${f}`), ...FLUX.map((f) => `disjoncteur_${f}`)];
  const lignes = await db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres).where(inArray(parametres.cle, cles));
  try {
    const modeCron = modeDeValeur('mode_cron', lignes.find((l) => l.cle === 'mode_cron')?.valeur ?? null);
    const modes = modesFluxDeLignes(lignes);
    const ouverts = brouillonsOuvertsDeValeur(lignes.find((l) => l.cle === 'brouillons_ouverts')?.valeur ?? null); // illisible : lève, `inconnu`
    const fluxOuverts = FLUX.filter((f) => {
      const r = reglagesDeLignes(f, lignes);
      return !r.arret && r.envoiActif && !r.disjoncteurOuvert && sortiesDuFlux(f, ouverts).some((x) => modeEffectif(modeCron, x, modes) === 'envoi');
    });
    return { mode: fluxOuverts.length > 0 ? 'ouvert' : 'coupe', fluxOuverts };
  } catch {
    return { mode: 'inconnu', fluxOuverts: [] };
  }
}

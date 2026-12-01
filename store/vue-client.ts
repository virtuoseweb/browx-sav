// Vue client de l'application (docs/application.md §3) : lectures seules de la base, aucun appel externe (ni Gmail, ni Shopify, ni
// Futurlog : l'application y lit le texte et la fiche au moment de l'affichage). Un client = l'empreinte HMAC de son adresse
// (hacherDemandeur) ; ses dossiers (store/dossiers.ts) portent leurs décisions, envois, brouillons et tickets. Aucun texte client ici :
// des identifiants, des codes, des comptes, des dates.
//
// Les fonctions publiques prennent un LecteurClient (injecté : les tests le remplacent par une base en mémoire) ; lecteurSql(db) est le vrai.
// commande(n°) : dossiers qui citent le n°, c'est-à-dire dont la commande est ce n°, ou dont une décision l'a retenu ou extrait
// (R4, R11 f), ou dont un envoi ou un ticket le porte.
// rechercher(saisie) : adresse (hachée ici, jamais rendue ni journalisée), n° de commande ou n° de ticket Futurlog. listeDossiers et
// derniersClients : la liste des dossiers (ouverts d'abord, règle d'estClos) et les clients actifs, par empreinte.
import { and, asc, count, desc, eq, gte, inArray, isNotNull, like, lte, max, not, or, sql as sqlBrut } from 'drizzle-orm';
import type { CodeAction, CodeMessage, EtatFil } from '../core/route/types.ts';
import { formaterNumero } from '../core/route/numero.ts';
import { CODES_TICKET_RELANCE } from '../core/relance-futurlog.ts';
import { hacherDemandeur } from './db.ts';
import { gesteDuTicketEnCoursSql } from './gestes.ts';
import type { Db } from './db.ts';
import { closEnSql, estClos } from './dossiers.ts';
import type { DossierLu } from './dossiers.ts';
import { requeteCampagnesDesDossiers } from './campagnes.ts';
import { requeteEnvoisManuelsDes } from './envois-manuels.ts';
import { relancesDesTickets } from './relances-futurlog.ts';
import type { RelancesDuTicket } from './relances-futurlog.ts';
import { ETATS_FIL, alertes, brouillons, decisions, dossiers, dossiersFils, envois, tickets, ticketsPortail } from './schema.ts';
import type { AUTEURS_TICKET_PORTAIL, STATUTS_TICKET_PORTAIL } from './schema.ts';

// Même motif que store/db.ts (REJEU) : un rejeu n'est ni un dossier ni un cas.
const REJEU = '%\\-rejeu';

export interface LigneDecision {
  id: number; dossierId: number; filId: string; messageGmail: string; versionRouteur: string; route: string; routeAujourdhui: string;
  motif: string; regle: string; urgente: boolean; codeMessage: CodeMessage | null; modele: string | null; variante: string | null; langue: string | null;
  intentionA: string | null; intentionB: string | null; numeroRetenu: string | null; numerosExtraits: string[]; decideLe: Date;
}
export interface LigneEnvoi {
  id: number; dossierId: number; decisionId: number; filId: string; codeMessage: CodeMessage; modele: string; statut: string; detail: string | null; commande: string | null;
  creeLe: Date; envoyeLe: Date | null;
}
export interface LigneBrouillon {
  id: number; dossierId: number; decisionId: number; filId: string; codeMessage: CodeMessage; modele: string; statut: string; detail: string | null; creeLe: Date;
}
export interface LigneTicket {
  id: number; dossierId: number; decisionId: number; commande: string; codeAction: CodeAction; statut: string; detail: string | null; ticketFuturlog: string | null; creeLe: Date;
  // Lot A2 : e-mails de Futurlog reçus sur ce ticket depuis sa création, hors accusés de réception (`recue`) et hors mails dont le constat est fait par le service (V3A-MAILS-A-LIRE-CONSOMMES : décision `aucune_action` `ticket:<id>:mail:<id>`) : réponses à lire dans Gmail. Absent : 0.
  mailsALire?: number;
  // Corrections de la vague 6 : les mêmes mails dont le constat est fait par le service (réponse prise en compte : la page ne dit pas « pas encore répondu »). Absent : 0.
  mailsTraites?: number;
  // F7-REGLABLE-GESTE-OUVERT : F7 (vague 6 : ou F6) dont le geste réel n'est pas conclu (gesteDuTicketEnCoursSql) : la page cache « Réclamation réglée ». Absent : false.
  gesteEnCours?: boolean;
}
// Envoi manuel (lot L6) : qui, quand, statut, motif d'annulation ; jamais le texte (il n'est pas en base), ni l'empreinte, ni le Message-ID.
// `messageGmail` : id Gmail du message de la cliente auquel il répond (lot L8b, rattachement à son tour dans la conversation).
export interface LigneEnvoiManuelLue {
  id: number; dossierId: number; filId: string; messageGmail: string; auteur: string; statut: string; detail: string | null; annulePar: string | null;
  creeLe: Date; envoyeLe: Date | null;
}
// État d'un ticket Futurlog relevé au portail MyFuturLog (migration 0061) : statut normalisé, dates, auteur du dernier message ; jamais un texte.
export interface LigneTicketPortail {
  dossierId: number; ticketFuturlog: string; statut: (typeof STATUTS_TICKET_PORTAIL)[number]; commande: string | null; majLe: Date;
  dernierMessageLe: Date | null; dernierAuteur: (typeof AUTEURS_TICKET_PORTAIL)[number] | null; releveLe: Date;
}
export interface LigneAlerte {
  id: number; type: string; flux: string | null; detail: string; creeLe: Date;
}
// Appartenance à une campagne SAV (lot L9) : la campagne, son type, son auteur, sa date, le fil visé et l'issue de la cible ; jamais le texte.
export interface LigneCampagneDuDossier {
  campagneId: number; dossierId: number; filId: string; type: string; auteur: string; creeLe: Date; issue: string | null;
}

export interface LecteurClient {
  dossiersDuDemandeur(hache: string): Promise<DossierLu[]>;
  dossiersDesDemandeurs(haches: string[]): Promise<DossierLu[]>; // plusieurs adresses d'un même client : une lecture
  resumeParEmpreintes(empreintes: string[]): Promise<LigneResumeClient[]>; // une ligne par dossier des empreintes, commandes citées comprises
  dossiersCitant(numero: string): Promise<DossierLu[]>;
  dossierParId(id: number): Promise<DossierLu | null>;
  filsDuDossier(id: number): Promise<string[]>;
  decisionsDes(ids: number[]): Promise<LigneDecision[]>;
  envoisDes(ids: number[]): Promise<LigneEnvoi[]>;
  brouillonsDes(ids: number[]): Promise<LigneBrouillon[]>;
  envoisManuelsDes(ids: number[]): Promise<LigneEnvoiManuelLue[]>;
  ticketsDes(ids: number[]): Promise<LigneTicket[]>;
  alertesDuFlux(flux: string, depuis: Date, jusqua: Date | null): Promise<LigneAlerte[]>;
  campagnesDes?(ids: number[]): Promise<LigneCampagneDuDossier[]>; // lot L9 ; absent : aucune campagne montrée
  ticketsPortailDes?(ids: number[]): Promise<LigneTicketPortail[]>; // relevé du portail MyFuturLog ; absent : aucun état relevé montré
  relancesDes?(tickets: number[], maintenant: Date): Promise<Map<number, RelancesDuTicket>>; // relances Futurlog (2026-11-30) ; absent : aucune montrée
  dossiersDuTicket(ticket: string): Promise<DossierLu[]>;
  listeDossiers(filtre: FiltreDossiers, maintenant: Date, limite: number, decalage: number): Promise<DossierLu[]>;
  derniersClients(maintenant: Date, limite: number): Promise<ClientActif[]>;
  fluxConnus(): Promise<string[]>;
}

// Filtre de la liste : flux exact, et état ouverts, clos ou dernier état du fil (ETATS_FIL). Valeur inconnue : pas de filtre.
export type EtatFiltre = 'ouverts' | 'clos' | EtatFil;
export interface FiltreDossiers { flux: string | null; etat: EtatFiltre | null }

export interface ClientActif {
  empreinte: string; // demandeur_hache, jamais l'adresse
  dossiers: number;
  ouverts: number;
  dernier: Date; // dernier message, tous dossiers confondus
}

// Un dossier d'une empreinte, avec les commandes qu'il cite (dossier, décisions hors rejeu, envois, tickets) : la matière de resumeParEmpreintes.
export interface LigneResumeClient {
  empreinte: string; dossierId: number; flux: string | null; majLe: Date; closLe: Date | null; commandes: string[];
}

// Ce qu'un client a dans la base, vu d'une page de liste (CRM) : comptes, dernier dossier, flux et commandes citées. Jamais l'adresse.
export interface ResumeClient {
  empreinte: string;
  dossiers: number;
  ouverts: number;
  dernier: Date; // dernier message, tous dossiers confondus
  dernierDossierId: number; // dossier du dernier message
  flux: string[]; // flux des dossiers, triés
  commandes: string[]; // commandes citées par ses dossiers, triées
}

export interface ResultatRecherche {
  clients: { empreinte: string; dossiers: number }[]; // demandeurs des dossiers trouvés, par empreinte
  dossiers: DossierResume[];
  commande: string | null; // '#15400' quand la saisie est un n° (la fiche commande existe même sans dossier : Shopify peut la connaître)
  ticket: string | null; // n° de ticket Futurlog quand un ticket en base le porte
}

export interface DossierResume {
  id: number;
  client: string | null; // empreinte du demandeur (lien vers la fiche client), jamais l'adresse
  commande: string | null;
  flux: string | null;
  dernierEtat: EtatFil;
  ouvertLe: Date;
  majLe: Date;
  closLe: Date | null;
  commandes: string[]; // commandes citées par le dossier, triées
  decisions: number;
  envois: number;
  tickets: number;
}

export type ElementChronologie =
  | { genre: 'decision'; le: Date; id: number; filId: string; messageGmail: string; intentionA: string | null; intentionB: string | null; route: string;
    routeAujourdhui: string; motif: string; regle: string; urgente: boolean; codeMessage: CodeMessage | null; modele: string | null; langue: string | null }
  | { genre: 'envoi'; le: Date; id: number; decisionId: number; filId: string; codeMessage: CodeMessage; modele: string; statut: string; detail: string | null }
  | { genre: 'brouillon'; le: Date; id: number; decisionId: number; filId: string; codeMessage: CodeMessage; modele: string; statut: string; detail: string | null }
  | { genre: 'envoi_manuel'; le: Date; id: number; filId: string; messageGmail: string; auteur: string; statut: string; detail: string | null; annulePar: string | null }
  | { genre: 'ticket'; le: Date; id: number; decisionId: number; commande: string; codeAction: CodeAction; statut: string; detail: string | null; ticketFuturlog: string | null; mailsALire?: number; mailsTraites?: number; gesteEnCours?: boolean; relances?: RelancesDuTicket }
  | { genre: 'alerte'; le: Date; id: number; type: string; flux: string | null; detail: string }
  | { genre: 'campagne'; le: Date; id: number; filId: string; type: string; auteur: string; issue: string | null }
  // `id` : le n° du ticket Futurlog en nombre (clé de tri et d'affichage) ; `le` : UpdatedAt relevé.
  | { genre: 'ticket_portail'; le: Date; id: number; ticketFuturlog: string; statut: LigneTicketPortail['statut']; commande: string | null;
    dernierMessageLe: Date | null; dernierAuteur: LigneTicketPortail['dernierAuteur']; releveLe: Date };

export interface VueDossier {
  dossier: DossierResume;
  fils: string[];
  chronologie: ElementChronologie[];
}

// Adresse saisie dans la recherche → empreinte de la base : la même normalisation que le passage (minuscules, trim), parce que c'est la même
// fonction. null : adresse vide.
export const empreinteDeRecherche = (email: string): string | null => hacherDemandeur(email);

// '#15400' ou '15400' ; autre chose : null.
export function numeroDeRecherche(saisie: string): string | null {
  const m = /^\s*#?\s*(\d{1,10})\s*$/.exec(saisie);
  return m ? formaterNumero(m[1]!) : null;
}

const ORDRE_GENRE = ['decision', 'campagne', 'envoi', 'envoi_manuel', 'brouillon', 'ticket', 'ticket_portail', 'alerte'] as const;

// Chronologie : instant, puis genre, puis id (jamais l'ordre d'arrivée des lectures).
export function trierChronologie(elements: ElementChronologie[]): ElementChronologie[] {
  return [...elements].sort((a, b) => a.le.getTime() - b.le.getTime() || ORDRE_GENRE.indexOf(a.genre) - ORDRE_GENRE.indexOf(b.genre) || a.id - b.id);
}

export function resumerDossier(d: DossierLu, decs: LigneDecision[], envs: LigneEnvoi[], tcks: LigneTicket[]): DossierResume {
  const cites = new Set<string>(d.commande === null ? [] : [d.commande]);
  for (const x of decs) {
    if (x.numeroRetenu !== null) cites.add(x.numeroRetenu);
    for (const n of x.numerosExtraits) cites.add(n);
  }
  for (const x of envs) if (x.commande !== null) cites.add(x.commande);
  for (const x of tcks) cites.add(x.commande);
  return {
    id: d.id, client: d.demandeurHache, commande: d.commande, flux: d.flux, dernierEtat: d.etat, ouvertLe: d.ouvertLe, majLe: d.majLe, closLe: d.closLe,
    commandes: [...cites].sort(), decisions: decs.length, envois: envs.length, tickets: tcks.length,
  };
}

// Plus récent d'abord (dernier message, puis id).
const parRecence = (a: DossierLu, b: DossierLu): number => b.majLe.getTime() - a.majLe.getTime() || b.id - a.id;

// Ouverts d'abord (même règle qu'estClos : ni clos, ni sans message depuis JOURS_CLOTURE_DOSSIER jours), puis plus récent d'abord.
export const ouvertsDabord = (maintenant: Date) => (a: DossierLu, b: DossierLu): number =>
  Number(estClos(a, maintenant)) - Number(estClos(b, maintenant)) || parRecence(a, b);

async function resumes(l: LecteurClient, ds: DossierLu[], ordre: (a: DossierLu, b: DossierLu) => number = parRecence): Promise<DossierResume[]> {
  if (ds.length === 0) return [];
  const ids = ds.map((d) => d.id);
  const [decs, envs, tcks] = await Promise.all([l.decisionsDes(ids), l.envoisDes(ids), l.ticketsDes(ids)]);
  return [...ds].sort(ordre).map((d) => resumerDossier(d, decs.filter((x) => x.dossierId === d.id), envs.filter((x) => x.dossierId === d.id), tcks.filter((x) => x.dossierId === d.id)));
}

// Dossiers d'un client (empreinte de son adresse), avec commandes citées, comptes et dernier état.
export async function clientParEmpreinte(l: LecteurClient, demandeurHache: string): Promise<DossierResume[]> {
  return resumes(l, await l.dossiersDuDemandeur(demandeurHache));
}

// Dossiers de plusieurs empreintes (toutes les adresses d'un client Shopify), mêmes résumés que clientParEmpreinte ; liste vide : aucune lecture.
export async function clientParEmpreintes(l: LecteurClient, haches: string[]): Promise<DossierResume[]> {
  return haches.length === 0 ? [] : resumes(l, await l.dossiersDesDemandeurs(haches));
}

// Résumé de chaque empreinte d'une page de liste : une seule lecture pour toute la page (pas une par client). Une empreinte sans dossier
// n'a pas de ligne. Ouvert : même règle qu'estClos.
export async function resumeParEmpreintes(l: LecteurClient, empreintes: string[], maintenant: Date): Promise<Map<string, ResumeClient>> {
  const uniques = [...new Set(empreintes)];
  const lignes = uniques.length === 0 ? [] : await l.resumeParEmpreintes(uniques);
  const parClient = new Map<string, ResumeClient>();
  const commandes = new Map<string, Set<string>>();
  const flux = new Map<string, Set<string>>();
  for (const x of lignes) {
    const ouvert = estOuvert(x, maintenant);
    let r = parClient.get(x.empreinte);
    if (r === undefined) {
      r = { empreinte: x.empreinte, dossiers: 0, ouverts: 0, dernier: x.majLe, dernierDossierId: x.dossierId, flux: [], commandes: [] };
      parClient.set(x.empreinte, r);
      commandes.set(x.empreinte, new Set());
      flux.set(x.empreinte, new Set());
    }
    r.dossiers++;
    if (ouvert) r.ouverts++;
    if (x.majLe.getTime() > r.dernier.getTime() || (x.majLe.getTime() === r.dernier.getTime() && x.dossierId > r.dernierDossierId)) {
      r.dernier = x.majLe;
      r.dernierDossierId = x.dossierId;
    }
    if (x.flux !== null) flux.get(x.empreinte)!.add(x.flux);
    for (const c of x.commandes) commandes.get(x.empreinte)!.add(c);
  }
  for (const r of parClient.values()) {
    r.flux = [...flux.get(r.empreinte)!].sort();
    r.commandes = [...commandes.get(r.empreinte)!].sort();
  }
  return parClient;
}

// Dossiers qui citent ce n° ; saisie qui n'est pas un n° : aucun.
export async function commande(l: LecteurClient, saisie: string): Promise<DossierResume[]> {
  const numero = numeroDeRecherche(saisie);
  return numero === null ? [] : resumes(l, await l.dossiersCitant(numero));
}

// Ouvert à `maintenant` (resume ou dossier lu : seules closLe et majLe comptent) ; même règle qu'estClos.
export const estOuvert = (d: Pick<DossierLu, 'closLe' | 'majLe'>, maintenant: Date): boolean => !estClos(d as DossierLu, maintenant);

// N° de ticket Futurlog saisi : lettres, chiffres et tirets, « # » facultatif ; autre chose : null.
export function ticketDeRecherche(saisie: string): string | null {
  const m = /^\s*#?\s*([A-Za-z0-9-]{1,40})\s*$/.exec(saisie);
  return m ? m[1]! : null;
}

// Recherche de la barre du haut. Une adresse (présence d'un « @ ») est hachée par la fonction du passage, puis oubliée : le résultat ne
// porte que des empreintes, des n° et des comptes, jamais la saisie. Un n° cherche à la fois une commande et un ticket, sans deviner.
// Aucune journalisation ici (un journal garderait l'adresse).
export async function rechercher(l: LecteurClient, saisie: string): Promise<ResultatRecherche> {
  const vide: ResultatRecherche = { clients: [], dossiers: [], commande: null, ticket: null };
  let trouves: DossierLu[] = [];
  let numero: string | null = null;
  let ticket: string | null = null;
  if (saisie.includes('@')) {
    const empreinte = empreinteDeRecherche(saisie);
    if (empreinte === null) return vide;
    trouves = await l.dossiersDuDemandeur(empreinte);
  } else {
    numero = numeroDeRecherche(saisie);
    const t = ticketDeRecherche(saisie);
    const [parCommande, parTicket] = await Promise.all([numero === null ? [] : l.dossiersCitant(numero), t === null ? [] : l.dossiersDuTicket(t)]);
    if (parTicket.length > 0) ticket = t;
    const vus = new Set<number>();
    trouves = [...parCommande, ...parTicket].filter((d) => !vus.has(d.id) && vus.add(d.id));
  }
  const dossiersTrouves = await resumes(l, trouves);
  const parClient = new Map<string, number>();
  for (const d of dossiersTrouves) if (d.client !== null) parClient.set(d.client, (parClient.get(d.client) ?? 0) + 1);
  return { clients: [...parClient].map(([empreinte, n]) => ({ empreinte, dossiers: n })), dossiers: dossiersTrouves, commande: numero, ticket };
}

const ETATS_FILTRE: readonly string[] = ['ouverts', 'clos', ...ETATS_FIL];

// Paramètres d'URL de la liste (?flux=…&etat=…) : valeur vide ou inconnue = pas de filtre ; le flux garde sa forme de clé.
export function filtreDossiers(p: { flux?: string | string[]; etat?: string | string[] }): FiltreDossiers {
  const un = (v: string | string[] | undefined): string => (typeof v === 'string' ? v.trim() : '');
  const flux = un(p.flux);
  const etat = un(p.etat);
  return { flux: /^[a-z0-9_]{1,40}$/.test(flux) ? flux : null, etat: ETATS_FILTRE.includes(etat) ? (etat as EtatFiltre) : null };
}

export const LIMITE_LISTE = 200;
const PAGE_MAX = 10_000;

// Paramètre d'URL ?page=… : entier de 1 à PAGE_MAX, sinon la première page.
export function pageDeListe(v: string | string[] | undefined): number {
  const brut = typeof v === 'string' ? v.trim() : '';
  const n = /^\d{1,5}$/.test(brut) ? Number(brut) : 0;
  return n >= 1 && n <= PAGE_MAX ? n : 1;
}

// Liste des dossiers : ouverts d'abord, puis plus récent d'abord ; LIMITE_LISTE par page. Pagination par décalage (l'ordre commence
// par une expression calculée, ouvert ou non, qui se prête mal à un curseur) ; une ligne de plus lue dit s'il reste une page suivante.
export async function listeDossiers(l: LecteurClient, filtre: FiltreDossiers, maintenant: Date, page: number): Promise<{ dossiers: DossierResume[]; suivante: boolean }> {
  const lus = await l.listeDossiers(filtre, maintenant, LIMITE_LISTE + 1, (page - 1) * LIMITE_LISTE);
  return { dossiers: await resumes(l, lus.slice(0, LIMITE_LISTE), ouvertsDabord(maintenant)), suivante: lus.length > LIMITE_LISTE };
}

// Chronologie d'un dossier : décisions (intentions A et B, route, motif, modèle), envois, envois manuels (qui, quand, statut, jamais le texte), brouillons, tickets, alertes du flux sur la durée du dossier.
export async function dossier(l: LecteurClient, id: number): Promise<VueDossier | null> {
  const d = await l.dossierParId(id);
  if (d === null) return null;
  const [decs, envs, brouillonsLus, manuels, tcks, filsDuDossier, camps, portail] = await Promise.all([
    l.decisionsDes([id]), l.envoisDes([id]), l.brouillonsDes([id]), l.envoisManuelsDes([id]), l.ticketsDes([id]), l.filsDuDossier(id),
    l.campagnesDes?.([id]) ?? Promise.resolve([]), l.ticketsPortailDes?.([id]) ?? Promise.resolve([]),
  ]);
  // Relances Futurlog des tickets créés (F1 à F3 seulement : core/relance-futurlog.ts relanceDue rend « hors champ » pour les autres, non montrés).
  const relances = await (l.relancesDes?.(tcks.filter((t) => t.statut === 'cree' && (CODES_TICKET_RELANCE as readonly string[]).includes(t.codeAction)).map((t) => t.id), new Date()) ?? Promise.resolve(new Map<number, RelancesDuTicket>()));
  // Approximation (les alertes n'ont ni fil ni dossier) : celles du flux du dossier, créées pendant sa vie. Une alerte globale n'en fait pas partie.
  const alertesLiees = d.flux === null ? [] : await l.alertesDuFlux(d.flux, d.ouvertLe, d.closLe);
  const chronologie = trierChronologie([
    ...decs.map((x): ElementChronologie => ({
      genre: 'decision', le: x.decideLe, id: x.id, filId: x.filId, messageGmail: x.messageGmail, intentionA: x.intentionA, intentionB: x.intentionB,
      route: x.route, routeAujourdhui: x.routeAujourdhui, motif: x.motif, regle: x.regle, urgente: x.urgente, codeMessage: x.codeMessage, modele: x.modele, langue: x.langue,
    })),
    ...envs.map((x): ElementChronologie => ({ genre: 'envoi', le: x.envoyeLe ?? x.creeLe, id: x.id, decisionId: x.decisionId, filId: x.filId, codeMessage: x.codeMessage, modele: x.modele, statut: x.statut, detail: x.detail })),
    ...brouillonsLus.map((x): ElementChronologie => ({ genre: 'brouillon', le: x.creeLe, id: x.id, decisionId: x.decisionId, filId: x.filId, codeMessage: x.codeMessage, modele: x.modele, statut: x.statut, detail: x.detail })),
    ...manuels.map((x): ElementChronologie => ({
      genre: 'envoi_manuel', le: x.envoyeLe ?? x.creeLe, id: x.id, filId: x.filId, messageGmail: x.messageGmail, auteur: x.auteur, statut: x.statut, detail: x.detail, annulePar: x.annulePar,
    })),
    ...tcks.map((x): ElementChronologie => ({
      genre: 'ticket', le: x.creeLe, id: x.id, decisionId: x.decisionId, commande: x.commande, codeAction: x.codeAction, statut: x.statut, detail: x.detail, ticketFuturlog: x.ticketFuturlog,
      mailsALire: x.mailsALire ?? 0, mailsTraites: x.mailsTraites ?? 0, gesteEnCours: x.gesteEnCours ?? false,
      ...(relances.has(x.id) ? { relances: relances.get(x.id)! } : {}),
    })),
    ...alertesLiees.map((x): ElementChronologie => ({ genre: 'alerte', le: x.creeLe, id: x.id, type: x.type, flux: x.flux, detail: x.detail })),
    ...camps.map((x): ElementChronologie => ({ genre: 'campagne', le: x.creeLe, id: x.campagneId, filId: x.filId, type: x.type, auteur: x.auteur, issue: x.issue })),
    ...portail.map((x): ElementChronologie => ({
      genre: 'ticket_portail', le: x.majLe, id: Number(x.ticketFuturlog), ticketFuturlog: x.ticketFuturlog, statut: x.statut, commande: x.commande,
      dernierMessageLe: x.dernierMessageLe, dernierAuteur: x.dernierAuteur, releveLe: x.releveLe,
    })),
  ]);
  return { dossier: resumerDossier(d, decs, envs, tcks), fils: [...filsDuDossier].sort(), chronologie };
}

// --- Lecteur réel : une requête par lecture, SQL lisible par les tests (requete*) ---

const colonnesDossier = {
  id: dossiers.id, demandeurHache: dossiers.demandeurHache, commande: dossiers.commande, flux: dossiers.flux, etat: dossiers.etat,
  ouvertLe: dossiers.ouvertLe, majLe: dossiers.majLe, closLe: dossiers.closLe,
};

export function requeteDossiersDuDemandeur(db: Pick<Db, 'select'>, hache: string) {
  return db.select(colonnesDossier).from(dossiers).where(eq(dossiers.demandeurHache, hache)).orderBy(desc(dossiers.majLe), desc(dossiers.id));
}

export function requeteDossiersDesDemandeurs(db: Pick<Db, 'select'>, haches: string[]) {
  return db.select(colonnesDossier).from(dossiers).where(inArray(dossiers.demandeurHache, haches)).orderBy(desc(dossiers.majLe), desc(dossiers.id));
}

// Une requête pour tous les dossiers des empreintes ; les commandes citées de chaque dossier sont un sous-select corrélé (même source que
// requeteDossiersCitant : dossier, décisions hors rejeu retenu ou extrait, envois, tickets), rendu en tableau.
export function requeteResumeParEmpreintes(db: Pick<Db, 'select'>, empreintes: string[]) {
  // Noms qualifiés écrits en toutes lettres : drizzle retire le préfixe de table dans un select à table unique, et « id » seul désignerait
  // alors la table de la sous-requête (décisions, envois ou tickets) au lieu du dossier.
  const citees = sqlBrut<string[]>`array(select c from (
    select "dossiers"."commande" as c
    union select "decisions"."numero_retenu" from "decisions" where "decisions"."dossier_id" = "dossiers"."id" and not "decisions"."version_routeur" like ${REJEU}
    union select unnest("decisions"."numeros_extraits") from "decisions" where "decisions"."dossier_id" = "dossiers"."id" and not "decisions"."version_routeur" like ${REJEU}
    union select "envois"."commande" from "envois" where "envois"."dossier_id" = "dossiers"."id"
    union select "tickets"."commande" from "tickets" where "tickets"."dossier_id" = "dossiers"."id"
  ) q where c is not null order by c)`;
  return db.select({ empreinte: dossiers.demandeurHache, dossierId: dossiers.id, flux: dossiers.flux, majLe: dossiers.majLe, closLe: dossiers.closLe, commandes: citees })
    .from(dossiers).where(inArray(dossiers.demandeurHache, empreintes)).orderBy(desc(dossiers.majLe), desc(dossiers.id));
}

export function requeteDossiersCitant(db: Pick<Db, 'select'>, numero: string) {
  const parDecision = db.select({ id: decisions.dossierId }).from(decisions).where(and(
    isNotNull(decisions.dossierId), not(like(decisions.versionRouteur, REJEU)),
    or(eq(decisions.numeroRetenu, numero), sqlBrut`${numero} = any(${decisions.numerosExtraits})`),
  ));
  const parEnvoi = db.select({ id: envois.dossierId }).from(envois).where(and(isNotNull(envois.dossierId), eq(envois.commande, numero)));
  const parTicket = db.select({ id: tickets.dossierId }).from(tickets).where(and(isNotNull(tickets.dossierId), eq(tickets.commande, numero)));
  return db.select(colonnesDossier).from(dossiers).where(or(
    eq(dossiers.commande, numero), inArray(dossiers.id, parDecision), inArray(dossiers.id, parEnvoi), inArray(dossiers.id, parTicket),
  )).orderBy(desc(dossiers.majLe), desc(dossiers.id));
}

export function requeteDecisionsDes(db: Pick<Db, 'select'>, ids: number[]) {
  return db.select({
    id: decisions.id, dossierId: decisions.dossierId, filId: decisions.filId, messageGmail: decisions.messageGmail, versionRouteur: decisions.versionRouteur,
    route: decisions.route, routeAujourdhui: decisions.routeAujourdhui, motif: decisions.motif, regle: decisions.regle, urgente: decisions.urgente,
    codeMessage: decisions.codeMessage, modele: decisions.modele, variante: decisions.variante, langue: decisions.langue, intentionA: decisions.intentionA,
    intentionB: decisions.intentionB, numeroRetenu: decisions.numeroRetenu, numerosExtraits: decisions.numerosExtraits, decideLe: decisions.decideLe,
  }).from(decisions).where(and(inArray(decisions.dossierId, ids), not(like(decisions.versionRouteur, REJEU)))).orderBy(asc(decisions.decideLe), asc(decisions.id));
}

export function requeteEnvoisDes(db: Pick<Db, 'select'>, ids: number[]) {
  return db.select({
    id: envois.id, dossierId: envois.dossierId, decisionId: envois.decisionId, filId: envois.filId, codeMessage: envois.codeMessage, modele: envois.modele, statut: envois.statut,
    detail: envois.detail, commande: envois.commande, creeLe: envois.creeLe, envoyeLe: envois.envoyeLe,
  }).from(envois).where(inArray(envois.dossierId, ids)).orderBy(asc(envois.creeLe), asc(envois.id));
}

// Un brouillon n'a pas de dossier : il prend celui de sa décision.
export function requeteBrouillonsDes(db: Pick<Db, 'select'>, ids: number[]) {
  return db.select({
    id: brouillons.id, dossierId: decisions.dossierId, decisionId: brouillons.decisionId, filId: brouillons.filId, codeMessage: brouillons.codeMessage, modele: brouillons.modele,
    statut: brouillons.statut, detail: brouillons.detail, creeLe: brouillons.creeLe,
  }).from(brouillons).innerJoin(decisions, eq(decisions.id, brouillons.decisionId)).where(inArray(decisions.dossierId, ids)).orderBy(asc(brouillons.creeLe), asc(brouillons.id));
}

export function requeteTicketsDes(db: Pick<Db, 'select'>, ids: number[]) {
  return db.select({
    id: tickets.id, dossierId: tickets.dossierId, decisionId: tickets.decisionId, commande: tickets.commande, codeAction: tickets.codeAction, statut: tickets.statut, detail: tickets.detail,
    ticketFuturlog: tickets.ticketFuturlog, creeLe: tickets.creeLe,
    mailsALire: sqlBrut<number>`(select count(*) from "mails_futurlog" "mfl" where "mfl"."dossier_id" = "tickets"."dossier_id" and "mfl"."ticket_futurlog" = "tickets"."ticket_futurlog" and "mfl"."statut" <> 'recue' and "mfl"."recu_le" > "tickets"."cree_le" and not exists (select 1 from "decisions" "dmc" where "dmc"."message_gmail" = 'ticket:' || "tickets"."id" || ':mail:' || "mfl"."id" and "dmc"."route" = 'aucune_action'))`.mapWith(Number),
    mailsTraites: sqlBrut<number>`(select count(*) from "mails_futurlog" "mfl" where "mfl"."dossier_id" = "tickets"."dossier_id" and "mfl"."ticket_futurlog" = "tickets"."ticket_futurlog" and "mfl"."statut" <> 'recue' and "mfl"."recu_le" > "tickets"."cree_le" and exists (select 1 from "decisions" "dmc" where "dmc"."message_gmail" = 'ticket:' || "tickets"."id" || ':mail:' || "mfl"."id" and "dmc"."route" = 'aucune_action'))`.mapWith(Number),
    gesteEnCours: gesteDuTicketEnCoursSql,
  }).from(tickets).where(inArray(tickets.dossierId, ids)).orderBy(asc(tickets.creeLe), asc(tickets.id));
}

export function requeteTicketsPortailDes(db: Pick<Db, 'select'>, ids: number[]) {
  return db.select({
    dossierId: ticketsPortail.dossierId, ticketFuturlog: ticketsPortail.ticketFuturlog, statut: ticketsPortail.statut, commande: ticketsPortail.commande,
    majLe: ticketsPortail.majLe, dernierMessageLe: ticketsPortail.dernierMessageLe, dernierAuteur: ticketsPortail.dernierAuteur, releveLe: ticketsPortail.releveLe,
  }).from(ticketsPortail).where(inArray(ticketsPortail.dossierId, ids)).orderBy(asc(ticketsPortail.majLe), asc(ticketsPortail.ticketFuturlog));
}

export function requeteAlertesDuFlux(db: Pick<Db, 'select'>, flux: string, depuis: Date, jusqua: Date | null) {
  return db.select({ id: alertes.id, type: alertes.type, flux: alertes.flux, detail: alertes.detail, creeLe: alertes.creeLe }).from(alertes)
    .where(and(eq(alertes.flux, flux), gte(alertes.creeLe, depuis), jusqua === null ? undefined : lte(alertes.creeLe, jusqua)))
    .orderBy(asc(alertes.creeLe), asc(alertes.id));
}

export function requeteDossiersDuTicket(db: Pick<Db, 'select'>, ticket: string) {
  const parTicket = db.select({ id: tickets.dossierId }).from(tickets).where(and(isNotNull(tickets.dossierId), eq(tickets.ticketFuturlog, ticket)));
  return db.select(colonnesDossier).from(dossiers).where(inArray(dossiers.id, parTicket)).orderBy(desc(dossiers.majLe), desc(dossiers.id));
}

// Ouvert en SQL : la règle d'estClos (store/dossiers.ts closEnSql, G13-LECTURES) : ni clos_le, ni JOURS_CLOTURE_DOSSIER jours sans activité, sauf réclamation
// Futurlog ouverte (jamais close par l'inactivité).
const ouvertSql = (maintenant: Date) => sqlBrut<boolean>`not ${closEnSql(maintenant)}`;

export function requeteListeDossiers(db: Pick<Db, 'select'>, f: FiltreDossiers, maintenant: Date, limite: number, decalage: number) {
  const ouvert = ouvertSql(maintenant);
  const etat = f.etat === null ? undefined
    : f.etat === 'ouverts' ? ouvert
    : f.etat === 'clos' ? closEnSql(maintenant)
    : eq(dossiers.etat, f.etat);
  return db.select(colonnesDossier).from(dossiers).where(and(f.flux === null ? undefined : eq(dossiers.flux, f.flux), etat))
    .orderBy(sqlBrut`${ouvert} desc`, desc(dossiers.majLe), desc(dossiers.id)).limit(limite).offset(decalage);
}

export function requeteDerniersClients(db: Pick<Db, 'select'>, maintenant: Date, limite: number) {
  const dernier = max(dossiers.majLe);
  return db.select({
    empreinte: dossiers.demandeurHache, dossiers: count(), ouverts: sqlBrut<number>`count(*) filter (where ${ouvertSql(maintenant)})`.mapWith(Number),
    dernier,
  }).from(dossiers).where(isNotNull(dossiers.demandeurHache)).groupBy(dossiers.demandeurHache).orderBy(desc(dernier)).limit(limite);
}

export function requeteFluxConnus(db: Pick<Db, 'select'>) {
  return db.select({ flux: dossiers.flux }).from(dossiers).where(isNotNull(dossiers.flux)).groupBy(dossiers.flux).orderBy(asc(dossiers.flux));
}

// Ligne de décision d'un dossier : `dossierId` n'est jamais null (filtré par la clause), le typage de la colonne le laisse nullable.
const avecDossier = <T extends { dossierId: number | null }>(lignes: T[]): (T & { dossierId: number })[] => lignes.filter((l): l is T & { dossierId: number } => l.dossierId !== null);

export function lecteurSql(db: Pick<Db, 'select'>): LecteurClient {
  const vide = <T>(ids: number[], lire: () => PromiseLike<T[]>): Promise<T[]> => (ids.length === 0 ? Promise.resolve([]) : Promise.resolve(lire()));
  return {
    dossiersDuDemandeur: async (hache) => requeteDossiersDuDemandeur(db, hache),
    dossiersDesDemandeurs: async (haches) => (haches.length === 0 ? [] : requeteDossiersDesDemandeurs(db, haches)),
    // empreinte n'est jamais null (filtre inArray) ; le typage de la colonne la laisse nullable.
    async resumeParEmpreintes(empreintes) {
      if (empreintes.length === 0) return [];
      return (await requeteResumeParEmpreintes(db, empreintes)).flatMap((l) => (l.empreinte === null ? [] : [{ ...l, empreinte: l.empreinte }]));
    },
    dossiersCitant: async (numero) => requeteDossiersCitant(db, numero),
    async dossierParId(id) {
      return (await db.select(colonnesDossier).from(dossiers).where(eq(dossiers.id, id)))[0] ?? null;
    },
    async filsDuDossier(id) {
      return (await db.select({ filId: dossiersFils.filId }).from(dossiersFils).where(eq(dossiersFils.dossierId, id))).map((l) => l.filId);
    },
    decisionsDes: async (ids) => avecDossier(await vide(ids, () => requeteDecisionsDes(db, ids))),
    envoisDes: async (ids) => avecDossier(await vide(ids, () => requeteEnvoisDes(db, ids))),
    brouillonsDes: async (ids) => avecDossier(await vide(ids, () => requeteBrouillonsDes(db, ids))),
    envoisManuelsDes: async (ids) => avecDossier(await vide(ids, () => requeteEnvoisManuelsDes(db, ids))),
    ticketsDes: async (ids) => avecDossier(await vide(ids, () => requeteTicketsDes(db, ids))),
    alertesDuFlux: async (flux, depuis, jusqua) => requeteAlertesDuFlux(db, flux, depuis, jusqua),
    campagnesDes: async (ids) => vide(ids, () => requeteCampagnesDesDossiers(db, ids)),
    ticketsPortailDes: async (ids) => avecDossier(await vide(ids, () => requeteTicketsPortailDes(db, ids))),
    relancesDes: async (ids, maintenant) => relancesDesTickets(db, ids, maintenant),
    dossiersDuTicket: async (ticket) => requeteDossiersDuTicket(db, ticket),
    listeDossiers: async (filtre, maintenant, limite, decalage) => requeteListeDossiers(db, filtre, maintenant, limite, decalage),
    async derniersClients(maintenant, limite) {
      // empreinte et dernier ne sont jamais null (filtre et agrégat d'un groupe non vide) ; le typage des colonnes les laisse nullables.
      return (await requeteDerniersClients(db, maintenant, limite)).flatMap((c) => (c.empreinte === null || c.dernier === null ? [] : [{ ...c, empreinte: c.empreinte, dernier: c.dernier }]));
    },
    fluxConnus: async () => (await requeteFluxConnus(db)).flatMap((l) => (l.flux === null ? [] : [l.flux])),
  };
}

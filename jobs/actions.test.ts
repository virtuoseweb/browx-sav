import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { ErreurGmail } from '../connectors/gmail.ts';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import { ErreurAuthFuturlog, ErreurFuturlog, lireExpeditions, reessaisFuturlog } from '../connectors/futurlog.ts';
import { ErreurAuthShopify } from '../connectors/shopify.ts';
import type { ExpeditionFuturlog } from '../connectors/futurlog.ts';
import { envoyerMessage } from '../connectors/gmail-envoi.ts';
import type { DemandeEnvoi } from '../connectors/gmail-envoi.ts';
import type { DemandeTicket } from '../connectors/futurlog-support.ts';
import { rendreMessage } from '../core/modeles.ts';
import { VARIANTE_MOTEUR } from '../core/route/types.ts';
import type { CodeAction, CodeMessage, Sortie } from '../core/route/types.ts';
import { hmac } from '../core/hachage.ts';
import { brouillonsOuvertsDeValeur, moteurEnvoiDeValeur } from '../core/gestes-positions.ts';
import { moteurOuvertDeValeur } from '../core/route/catalogue.ts';
import { ENVOIS_LUS, FLUX_DU_CODE, PLAFOND_ENVOIS_DEFAUT, hacherDemandeur, ligneDecision, modeDeValeur, modeEffectif, modesFluxDeLignes, reglagesDeLignes, resumerEnvoisDuFil } from '../store/db.ts';
import type { IssueEnvoi, IssueTicket, LigneEnvoi } from '../store/db.ts';
import type { StatutEnvoi, StatutTicket } from '../store/schema.ts';
import { ENVOI_PERIME_JOURS, REPORTS_MAX, creerEcriture, decisionException, depotReel, gardeTemporelle, lecteurSuivi, ordreEnvois, reglagesOuverts, suiviDe, suiviPermis } from './actions.ts';
import { prochainEnvoi } from '../core/route/calendrier.ts';
import { joursOuvresDepuisDate } from './entree.ts';
import { decisions as decisionsTable, fils as filsTable } from '../store/schema.ts';
import type { DepotEcriture, Ecriture, ExceptionEnvoi, LigneDue, OutilsEcriture, SuiviRelu } from './actions.ts';
import type { ContexteDecision } from './passage.ts';
import type { ValidationLue } from '../store/validations.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

// Adresses fictives seulement. Mardi 10 novembre 2026 : Paris = UTC+1, fenêtre d'envoi 10 h 30 à 20 h 30 = 09:30Z à 19:30Z (décision de Brow.X du 2026-11-30 ; avant : 17 h 30).
const BOITE = 'sav@boite.test';
const CLIENTE = 'cliente@exemple.test';
const PARIS_11H = new Date('2026-11-10T10:00:00Z');
const PARIS_1631 = new Date('2026-11-10T15:31:00Z');
const PARIS_1745 = new Date('2026-11-10T16:45:00Z');
const PARIS_2045 = new Date('2026-11-10T19:45:00Z');
const AU_PLUS_TOT = '2026-11-10T09:30:00.000Z';

// --- Doublures : un dépôt en mémoire qui rejoue les contraintes de store/db.ts, des outils qui consignent leurs appels ---

interface LigneTest extends LigneEnvoi {
  id: number;
  statut: StatutEnvoi;
  detail: string | null;
  gmailMessageId: string | null;
  empreinte: string | null;
  route: string;
  actions: CodeAction[];
  variante: string | null;
  prenomPresent: boolean;
  reports: number;
}
interface TicketTest {
  id: number;
  commande: string;
  codeAction: 'F1' | 'F2' | 'F3';
  statut: StatutTicket;
  detail: string | null;
  ticketFuturlog: string | null;
  logId: string | null;
  filId?: string; // décision du ticket (réconciliation des tickets prevu)
  decisionId?: number;
}
interface DecisionTest {
  filId: string;
  route: string;
  actions: CodeAction[];
  variante: string | null;
  prenomPresent: boolean;
}

interface Monde {
  ecriture: Ecriture;
  depot: DepotEcriture;
  outils: OutilsEcriture;
  envois: LigneTest[];
  tickets: TicketTest[];
  exceptions: ExceptionEnvoi[]; // une par clé (la décision `exception` est rejouable : même clé, même ligne)
  params: Map<string, string>; // la table parametres : les réglages sont relus par le vrai reglagesDeLignes
  appels: string[]; // ordre des appels dehors et des écritures de planification
  envoyes: DemandeEnvoi[];
  ticketsCrees: DemandeTicket[];
  fils: Record<string, FilGmail>;
  prenoms: Map<string, string | null>;
  creations: Map<string, string | null>; // createdAt Shopify relu à l'exécution (garde d'âge de T10) ; commande absente des deux tables : null
  // Revue du lot 5 : faits Shopify relus à l'exécution de T13 (annulée, remboursée, retour, statut d'expédition) ; absents : commande ni annulée ni
  // remboursée, sans retour, FULFILLED.
  // Une Error est levée (relecture Shopify des tickets F2 et F3, revue adverse du 2026-11-17, tour 2) ; `shopifyLus` : commandes relues, dans l'ordre.
  faitsShopify: Map<string, Partial<{ annulee: boolean; remboursement: boolean; retourExistant: boolean; articleRembourse: boolean; statutExpedition: string }> | Error>;
  shopifyLus: string[];
  // Suivi Futurlog relu à l'exécution (T10, T11, T12) : absent de la table = commande absente (null) ; une Error est levée.
  suivis: Map<string, Awaited<ReturnType<OutilsEcriture['suivi']>> | Error>;
  suivisLus: string[];
  sansLigne: { id: number; filId: string; route: string; codeMessage: string | null; demandeurHache: string | null }[]; // décisions d'envoi sans ligne ni exception (requête réelle : store/db.test.ts)
  attentes: number[]; // durées d'attente demandées avant un nouvel essai (la doublure n'attend jamais)
  horloge: { now: Date; suite: Date[] }; // `suite` : instants rendus d'abord, un par appel (le temps passe pendant le passage)
  surEnvoi: { f: (d: DemandeEnvoi, n: number) => Promise<{ id: string; threadId: string | null }> };
  surTicket: { f: (d: DemandeTicket) => Promise<{ ticket: string; logId: number | null }> };
  surPiece?: () => void; // geste joué pendant le téléchargement d'une pièce (fenêtre de la revue adverse du 2026-11-17)
  // Migration 0038 : validations du fil (store/validations.ts ; dejaTicket recalculé sur `tickets`, comme la requête réelle) et contenus des pièces
  // relus dans Gmail (clé `<message>/<attachmentId>` ; une Error est levée) ; piecesLues : clés lues, dans l'ordre.
  validations: Map<string, Omit<ValidationLue, 'dejaTicket'>>;
  octets: Map<string, Uint8Array | Error>;
  piecesLues: string[];
  planifier(c: ContexteDecision): Promise<void>;
  suivant(): Ecriture;
}

const REGLAGES_OUVERTS: [string, string][] = [
  ['envoi_actif', 'oui'], ['mode_flux_1', 'envoi'], ['mode_flux_2', 'envoi'], ['mode_flux_3', 'envoi'], ['mode_flux_4', 'envoi'], ['mode_precision', 'envoi'],
];

function monde(o: { plafond?: number; passageMode?: 'ombre' | 'brouillon' | 'envoi'; params?: [string, string][]; maintenant?: Date } = {}): Monde {
  const envois: LigneTest[] = [];
  const tickets: TicketTest[] = [];
  const exceptions: ExceptionEnvoi[] = [];
  const decisions = new Map<number, DecisionTest>();
  const params = new Map<string, string>(o.params ?? REGLAGES_OUVERTS);
  const appels: string[] = [];
  const envoyes: DemandeEnvoi[] = [];
  const ticketsCrees: DemandeTicket[] = [];
  const horloge = { now: o.maintenant ?? PARIS_11H, suite: [] as Date[] };
  const m: Monde = {
    envois, tickets, exceptions, params, appels, envoyes, ticketsCrees, fils: {}, prenoms: new Map(), validations: new Map(), octets: new Map(), piecesLues: [], creations: new Map(), faitsShopify: new Map(), shopifyLus: [], suivis: new Map(), suivisLus: [], horloge, ecriture: null as never, sansLigne: [], attentes: [],
    suivant: () => creerEcriture({ depot: m.depot, outils: m.outils, boite: BOITE, plafond: o.plafond ?? PLAFOND_ENVOIS_DEFAUT, passageMode: o.passageMode ?? 'envoi', journal: () => {} }),
    depot: null as never, outils: null as never,
    surEnvoi: { f: async (_d, n) => ({ id: `g${n}`, threadId: null }) },
    surTicket: { f: async () => ({ ticket: '106700', logId: 9 }) },
    planifier: async (c) => {
      decisions.set(c.decisionId, { filId: c.filId, route: c.sortie.route, actions: c.sortie.actions, variante: c.sortie.variante, prenomPresent: c.sortie.prenom !== null });
      await m.ecriture.apresDecision(c);
    },
  };
  let seq = 0;
  const depot: DepotEcriture = {
    async planifier(l) {
      appels.push('planifier');
      const d = decisions.get(l.decisionId)!;
      const existante = envois.find((e) => e.filId === l.filId && e.codeMessage === l.codeMessage);
      // creeLe : instant de planification, remis à l'heure à la reprise (comme requetePlanifierEnvoi, creeLe = now()).
      const champs = { ...l, route: d.route, actions: d.actions, variante: d.variante, prenomPresent: d.prenomPresent, reports: 0, detail: null, gmailMessageId: null, empreinte: null, creeLe: horloge.now };
      if (!existante) {
        envois.push({ ...champs, id: ++seq, statut: 'planifie' } as LigneTest);
        return seq;
      }
      if (existante.statut !== 'planifie' && existante.statut !== 'annule') return null; // prevu, envoye, ambigu, echec : jamais repris
      Object.assign(existante, champs, { statut: 'planifie' });
      return existante.id;
    },
    async dus(maintenant) {
      // `moteur` : dérivé comme la requête réelle (store/db.ts requeteEnvoisDus : decisions.variante = VARIANTE_MOTEUR).
      return envois.filter((e) => e.statut === 'planifie' && e.auPlusTot! <= maintenant).map((e) => ({ ...e, auPlusTot: e.auPlusTot!, moteur: e.variante === VARIANTE_MOTEUR }) as LigneDue);
    },
    // Le vrai reglagesDeLignes lit les lignes de la table : la doublure ne recopie aucune règle de décision.
    reglages: async (flux) => reglagesDeLignes(flux, [...params].map(([cle, valeur]) => ({ cle, valeur }))),
    // Lot V4 : positions du moteur et des brouillons relues à chaque appel, par les vrais lecteurs (même règle que store/modeles.ts : `moteur_actif` ET `moteur_envoi`).
    // Moteur partout (2026-11-23) : le disjoncteur écrit la même clé que depotReel (requeteEcrireParametre(moteur_envoi, ombre)).
    async disjoncterMoteur() {
      appels.push('disjoncterMoteur');
      params.set('moteur_envoi', 'ombre');
    },
    async portesMoteur() {
      appels.push('portesMoteur');
      return {
        moteurEnvoi: moteurOuvertDeValeur(params.get('moteur_actif') ?? null) && moteurEnvoiDeValeur(params.get('moteur_envoi') ?? null) === 'envoi',
        brouillonsOuverts: brouillonsOuvertsDeValeur(params.get('brouillons_ouverts') ?? null),
      };
    },
    async nosDuFil(filId) {
      return resumerEnvoisDuFil(envois.filter((e) => e.filId === filId && (ENVOIS_LUS as readonly string[]).includes(e.statut))
        .map((e) => ({ codeMessage: e.codeMessage, statut: e.statut, le: new Date(), messageId: e.messageId, gmailMessageId: e.gmailMessageId }))).nos;
    },
    async marquerPrevu(id, empreinte) {
      const e = envois.find((x) => x.id === id);
      if (e?.statut !== 'planifie') return false;
      Object.assign(e, { statut: 'prevu', empreinte });
      return true;
    },
    async annuler(id, detail) {
      const e = envois.find((x) => x.id === id);
      if (e?.statut === 'planifie') Object.assign(e, { statut: 'annule', detail });
    },
    async rendrePlanifie(id) {
      const e = envois.find((x) => x.id === id);
      if (e?.statut === 'prevu') Object.assign(e, { statut: 'planifie', empreinte: null });
    },
    async decisionsSansLigne() {
      return m.sansLigne.filter((d) => !exceptions.some((x) => x.cle === `decision:${d.id}`));
    },
    async reporter(id) {
      const e = envois.find((x) => x.id === id);
      if (e?.statut !== 'planifie') return 0;
      return ++e.reports;
    },
    async exception(e) {
      const i = exceptions.findIndex((x) => x.cle === e.cle);
      if (i < 0) exceptions.push(e);
      else exceptions[i] = e;
    },
    async issue(id, issue: IssueEnvoi, depuis = ['prevu', 'ambigu']) {
      const e = envois.find((x) => x.id === id);
      if (e && depuis.includes(e.statut)) Object.assign(e, { statut: issue.statut, detail: issue.detail ?? null, gmailMessageId: issue.gmailMessageId ?? null });
    },
    // Une transaction : l'exception d'abord, l'issue seulement si elle est écrite (le dépôt réel les met dans la même transaction).
    async issueEtException(id, issue: IssueEnvoi, e, depuis) {
      await depot.exception(e);
      await depot.issue(id, issue, depuis);
    },
    // Une transaction : l'exception d'abord, l'annulation seulement si elle est écrite.
    async annulerEtException(id, detail, e) {
      await depot.exception(e);
      await depot.annuler(id, detail);
    },
    // Tickets `cree` dont la décision n'a aucune ligne envois ni exception à la clé du ticket (comme requeteTicketsCreesSansEmail).
    async ticketsCreesSansEmail() {
      // Lot C (rupture 9) : F3 n'attend aucun e-mail à l'ouverture (store/db.ts requeteTicketsCreesSansEmail ne lit que F1 et F2).
      const email: Partial<Record<string, string>> = { F1: 'T2', F2: 'T5' };
      return tickets.filter((t) => t.statut === 'cree' && t.decisionId !== undefined && email[t.codeAction] !== undefined && !envois.some((e) => e.filId === t.filId && e.codeMessage === email[t.codeAction])
        && !exceptions.some((x) => x.cle === `ticket:${t.id}:${t.decisionId}`)).map((t) => ({ id: t.id, filId: t.filId ?? 'f', decisionId: t.decisionId!, demandeurHache: null }));
    },
    async ticketsAReconcilier() {
      return tickets.filter((t) => t.statut === 'prevu').map((t) => ({ id: t.id, filId: t.filId ?? 'f', decisionId: t.decisionId ?? 0, demandeurHache: null }));
    },
    async issueTicketEtException(id, issue: IssueTicket, e) {
      await depot.exception(e);
      await depot.issueTicket(id, issue);
    },
    async aReconcilier() {
      return envois.filter((e) => e.statut === 'prevu' || e.statut === 'ambigu').map((e) => ({ id: e.id, filId: e.filId, statut: e.statut, messageId: e.messageId, actions: e.actions, codeMessage: e.codeMessage, demandeurHache: e.demandeurHache ?? null }));
    },
    // Les refus de la transaction de depotReel (prouvés sur base dans store/validations.test.ts) : fil HUMAIN, validation retirée ou changée.
    async reserverTicket(l) {
      if ((await depot.etatFil?.(l.filId)) === 'HUMAIN') return 'fil_repris';
      const v = m.validations.get(l.filId);
      if (l.codeAction !== 'F1' && (v === undefined || l.validation === null || JSON.stringify({ ...v, dejaTicket: false }) !== JSON.stringify({ ...l.validation, dejaTicket: false }))) return 'validation_retiree';
      const t = tickets.find((x) => x.commande === l.commande && x.codeAction === l.codeAction);
      if (t && t.statut !== 'echec') return null;
      if (t) return Object.assign(t, { statut: 'prevu', detail: null, ticketFuturlog: null, logId: null, decisionId: l.decisionId, filId: decisions.get(l.decisionId)?.filId }).id;
      tickets.push({ id: tickets.length + 1, commande: l.commande, codeAction: l.codeAction, statut: 'prevu', detail: null, ticketFuturlog: null, logId: null, decisionId: l.decisionId, filId: decisions.get(l.decisionId)?.filId });
      return tickets.length;
    },
    async issueTicket(id, issue: IssueTicket) {
      const t = tickets.find((x) => x.id === id);
      if (t?.statut === 'prevu') Object.assign(t, { statut: issue.statut, detail: issue.detail ?? null, ticketFuturlog: issue.ticketFuturlog ?? null, logId: issue.logId ?? null });
    },
    async validation(filId) {
      const v = m.validations.get(filId);
      return v === undefined ? null : { ...v, dejaTicket: tickets.some((t) => t.commande === v.commande && t.codeAction === v.codeAction && t.statut !== 'echec') };
    },
  };
  const outils: OutilsEcriture = {
    lireFil: async (id) => {
      appels.push('lireFil');
      if (!m.fils[id]) throw new ErreurGmail(404, 'absent', 'notFound');
      return m.fils[id]!;
    },
    async envoyer(d) {
      // Invariants vérifiés à chaque appel réel : intention écrite avant l'appel (C16), jamais notre boîte, aucune bannière de test.
      const ligne = envois.find((e) => e.messageId === d.messageId)!;
      assert.equal(ligne.statut, 'prevu', 'la ligne est prevu AVANT l\'appel');
      assert.match(ligne.empreinte ?? '', /^[0-9a-f]{64}$/);
      assert.notEqual(d.destinataire.toLowerCase(), BOITE, 'le destinataire n\'est jamais notre boîte');
      assert.doesNotMatch(d.texte, /TEST|BROUILLON|NE PAS ENVOYER/);
      envoyes.push(d);
      appels.push(`envoyer:${ligne.codeMessage}`);
      return m.surEnvoi.f(d, envoyes.length);
    },
    async commandeShopify(commande) {
      m.shopifyLus.push(commande);
      const faits = m.faitsShopify.get(commande);
      if (faits instanceof Error) throw faits;
      return m.prenoms.has(commande) || m.creations.has(commande) || m.faitsShopify.has(commande)
        ? {
          prenom: m.prenoms.get(commande) ?? null, creeeLe: m.creations.get(commande) ?? null, annulee: false, remboursement: false, retourExistant: false,
          articleRembourse: false,
          statutExpedition: 'FULFILLED', ...faits,
        }
        : null;
    },
    async suivi(commande) {
      m.suivisLus.push(commande);
      const v = m.suivis.get(commande);
      if (v instanceof Error) throw v;
      return v ?? null;
    },
    async creerTicket(d) {
      assert.equal(tickets.at(-1)?.statut, 'prevu', 'la ligne ticket est prevu AVANT l\'appel');
      ticketsCrees.push(d);
      appels.push('creerTicket');
      return m.surTicket.f(d);
    },
    async lirePiece(messageId, attachmentId, max) {
      const cle = `${messageId}/${attachmentId}`;
      m.piecesLues.push(cle);
      appels.push('lirePiece');
      m.surPiece?.();
      const v = m.octets.get(cle);
      if (v instanceof Error) throw v;
      if (v === undefined) throw new ErreurGmail(404, 'absente', 'notFound');
      assert.ok(max >= 5 * 1024 * 1024);
      return v;
    },
    horloge: () => horloge.suite.shift() ?? horloge.now,
    attendre: async (ms) => {
      m.attentes.push(ms);
    },
  };
  m.depot = depot;
  m.outils = outils;
  m.ecriture = creerEcriture({ depot, outils, boite: BOITE, plafond: o.plafond ?? PLAFOND_ENVOIS_DEFAUT, passageMode: o.passageMode ?? 'envoi', journal: () => {} });
  return m;
}

const message = (p: { id: string; de?: string; date?: string; entetes?: Record<string, string>; labelIds?: string[]; repondreA?: string; objet?: string }): MessageGmail => ({
  id: p.id, labelIds: p.labelIds ?? [], date: Date.parse(p.date ?? '2026-11-10T07:00:00Z'), entetes: p.entetes ?? { 'message-id': `<${p.id}@exemple.test>` },
  de: { nom: 'Cliente', adresse: p.de ?? CLIENTE }, repondreA: p.repondreA ? { nom: '', adresse: p.repondreA } : null, a: [], objet: p.objet ?? 'Ma commande',
  texte: 'Bonjour, où est ma commande ?', piecesJointes: false,
});
const filClient = (filId: string, plus: MessageGmail[] = [], client: Partial<Parameters<typeof message>[0]> = {}): FilGmail =>
  ({ id: filId, messages: [message({ id: `${filId}-c1`, ...client }), ...plus] });

const diagnostic = (numeroRetenu: string | null): Sortie['diagnostic'] => ({
  etape: 'x', sansClassifieur: false, numerosStricts: [], numeroRetenu, numeroFaible: false, familles: [], signaux: [], identiteConfirmee: null,
});
const ROUTES: Record<string, string> = { T1: 'flux_1_A2', T2: 'flux_1_C', T3: 'flux_2', T4: 'flux_3', T5: 'flux_3', T6: 'modele_brow_x', T7: 'flux_4', T8: 'flux_4', T9: 'modele_brow_x', T10: 'modele_brow_x', T11: 'modele_brow_x', T12: 'modele_brow_x', T13: 'modele_brow_x', T15: 'modele_brow_x', T16: 'modele_brow_x', T18: 'modele_brow_x', T19: 'modele_brow_x', T20: 'modele_brow_x', T21: 'modele_brow_x', T22: 'modele_brow_x' };
const sortie = (code: CodeMessage, p: Partial<Sortie> = {}): Sortie => ({
  route: ROUTES[code]! as Sortie['route'], routeAujourdhui: ROUTES[code]! as Sortie['route'], modele: 'x', codeMessage: code, actions: [], urgente: false,
  motif: 'm', regle: 'r', prenom: null, variante: null, envoiAuPlusTot: AU_PLUS_TOT, diagnostic: diagnostic(code === 'T3' || code === 'T2' ? '#15400' : null), ...p,
});

let decisionId = 0;
const contexte = (filId: string, s: Sortie, p: Partial<ContexteDecision> = {}): ContexteDecision => ({
  passageId: 7, mode: 'envoi', filId, messageGmail: `${filId}-c1`, decisionId: ++decisionId, rejeu: false, demandeurHache: hacherDemandeur(CLIENTE),
  entree: null, sortie: s, commande: null, expeditions: [], ...p,
});

// Une décision d'envoi d'un fil, planifiée par le vrai planificateur, le fil client lisible.
async function planifie(w: Monde, filId: string, code: CodeMessage = 'T6', p: { sortie?: Partial<Sortie>; fil?: FilGmail } = {}): Promise<LigneTest> {
  w.fils[filId] = p.fil ?? filClient(filId);
  await w.planifier(contexte(filId, sortie(code, p.sortie)));
  return w.envois.find((e) => e.filId === filId && e.codeMessage === code)!;
}

const corpsDe = (code: CodeMessage, v: Parameters<typeof rendreMessage>[1] = {}): string => rendreMessage(code, v).corps;

// --- 1. Planification ---

// Lot V4 : brouillons de la marque ouverts par le réglage (comme l'administration le fait), pour atteindre les gardes situées après la porte.
const BROUILLONS_T19_T22: [string, string] = ['brouillons_ouverts', 'T19,T20,T21,T22'];
const AVEC_BROUILLONS = { params: [...REGLAGES_OUVERTS, BROUILLONS_T19_T22] };

// Lot V4 : positions relues à chaque appel (portesMoteur) ; les réglages sont ceux que l'administration pose (changerReglage), jamais un drapeau de test.
const MOTEUR_EN_ENVOI: [string, string][] = [...REGLAGES_OUVERTS, ['mode_question_produit', 'envoi'], ['moteur_actif', 'oui'], ['moteur_envoi', 'envoi'], BROUILLONS_T19_T22];
const choixMoteur = (code: CodeMessage = 'T21', p: Partial<Sortie> = {}): Sortie =>
  sortie(code, { variante: VARIANTE_MOTEUR, motif: 'boutique_physique', diagnostic: { ...diagnostic(null), etape: 'moteur_choix' }, ...p });

describe('lot V4 : un choix du moteur n\'est planifié que sous `moteur_envoi` relu, puis relu avant l\'envoi', () => {
  it('moteur_envoi absent (ombre par défaut) : un moteur_choix, même validé, route du jour ouverte et date posée, n\'est pas planifié', async () => {
    const w = monde({ params: [...REGLAGES_OUVERTS, ['mode_question_produit', 'envoi'], BROUILLONS_T19_T22] });
    w.fils.fm = filClient('fm');
    const s = choixMoteur();
    assert.equal(s.routeAujourdhui, s.route);
    assert.notEqual(s.envoiAuPlusTot, null);
    await w.planifier(contexte('fm', s));
    assert.deepEqual(w.envois.filter((e) => e.filId === 'fm'), []);
    assert.equal(w.ecriture.comptes.envoi_refuse_moteur, 1);
    // `moteur_envoi` posé mais `moteur_actif` coupé : le moteur ne tourne pas, rien ne part non plus.
    const x = monde({ params: [...REGLAGES_OUVERTS, ['mode_question_produit', 'envoi'], ['moteur_envoi', 'envoi'], BROUILLONS_T19_T22] });
    x.fils.fm = filClient('fm');
    await x.planifier(contexte('fm', choixMoteur()));
    assert.deepEqual(x.envois, []);
  });
  it('moteur_envoi à envoi (moteur ouvert) : le moteur_choix est planifié, sa ligne garde la provenance moteur ; une autre étape moteur_* ne l\'est jamais', async () => {
    const w = monde({ params: MOTEUR_EN_ENVOI });
    w.fils.fm = filClient('fm');
    await w.planifier(contexte('fm', choixMoteur()));
    assert.deepEqual(w.envois.filter((e) => e.filId === 'fm').map((e) => [e.codeMessage, e.statut, e.variante]), [['T21', 'planifie', VARIANTE_MOTEUR]]);
    for (const etape of ['moteur_passe', 'moteur_erreur', 'moteur_valeur_a_renseigner', 'moteur_aucun_admissible', 'moteur_variable_absente']) {
      const x = monde({ params: MOTEUR_EN_ENVOI });
      x.fils.fa = filClient('fa');
      await x.planifier(contexte('fa', choixMoteur('T21', { diagnostic: { ...diagnostic(null), etape } })));
      assert.deepEqual(x.envois, [], etape);
      assert.equal(x.ecriture.comptes.envoi_refuse_moteur, 1, etape);
    }
  });
  it('planifié sous moteur_envoi, puis moteur_envoi coupé (ombre, ou moteur_actif non) avant l\'envoi : annulée `moteur_coupe` avec exception, rien ne part', async () => {
    for (const coupe of [['moteur_envoi', 'ombre'], ['moteur_actif', 'non']] as const) {
      const w = monde({ params: MOTEUR_EN_ENVOI });
      w.fils.fm = filClient('fm');
      await w.planifier(contexte('fm', choixMoteur()));
      const l = w.envois[0]!;
      w.params.set(coupe[0], coupe[1]);
      await w.ecriture.executerDus();
      assert.deepEqual([l.statut, l.detail, w.envoyes.length, exceptionDe(w, l)?.motif], ['annule', 'moteur_coupe', 0, 'envoi_annule_moteur_coupe'], coupe.join('='));
    }
  });
  it('ACTUALISER-TRAITE-1223 : executerDus({ fil }) n\'envoie que la réponse de cette conversation, l\'autre reste due', async () => {
    const w = monde();
    const [a, b] = [await planifie(w, 'fa'), await planifie(w, 'fb')];
    await w.ecriture.executerDus({ fil: 'fb' });
    assert.deepEqual([a.statut, b.statut, w.envoyes.length], ['planifie', 'envoye', 1]);
    await w.ecriture.executerDus();
    assert.deepEqual([a.statut, w.envoyes.length], ['envoye', 2]);
  });
  it('témoin : sous moteur_envoi ouvert, la même ligne part ; un T15 du routeur (question_produit_attente), planifié puis moteur_envoi coupé, part quand même', async () => {
    const w = monde({ params: MOTEUR_EN_ENVOI });
    w.fils.fm = filClient('fm');
    await w.planifier(contexte('fm', choixMoteur()));
    await w.ecriture.executerDus();
    assert.deepEqual([w.envoyes.length, w.envois[0]!.statut], [1, 'envoye']);
    // Le T15 du routeur : aucune provenance moteur, `moteur_envoi` n'est même pas relu à l'exécution.
    const r = monde({ params: MOTEUR_EN_ENVOI });
    const l = await planifie(r, 'ft', 'T15', { sortie: { motif: 'question_produit_attente', route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x' } });
    r.params.set('moteur_envoi', 'ombre');
    r.appels.length = 0;
    await r.ecriture.executerDus();
    assert.deepEqual([l.statut, r.envoyes.length, r.appels.includes('portesMoteur')], ['envoye', 1, false]);
  });
});

// Flux manquants (Simon, 2026-11-22) : une fiche nouvelle choisie par le moteur (T36, question_produit) est rendue depuis templates/ et planifiée par
// le vrai planificateur, puis envoyée par l'exécuteur avec le même texte ; un flux arrêté sur l'écran des flux entre la planification et l'envoi
// l'annule (`flux_coupe`, exception), rien ne part.
describe('flux manquants : fiche nouvelle choisie par le moteur, planifiée, envoyée, annulée par l\'arrêt de son flux', () => {
  const T36 = 'T36' as CodeMessage;
  const nouveau = () => sortie(T36, { route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', variante: VARIANTE_MOTEUR, motif: 'formation_commande_introuvable',
    diagnostic: { ...diagnostic(null), etape: 'moteur_choix' } });
  it('moteur ouvert : T36 planifiée avec le texte de templates/, puis envoyée telle quelle', async () => {
    const w = monde({ params: MOTEUR_EN_ENVOI });
    w.fils.fn = filClient('fn');
    await w.planifier(contexte('fn', nouveau()));
    const l = w.envois.find((e) => e.filId === 'fn');
    assert.deepEqual([l?.codeMessage, l?.statut, l?.variante], ['T36', 'planifie', VARIANTE_MOTEUR]);
    await w.ecriture.executerDus();
    assert.deepEqual([l!.statut, w.envoyes.length], ['envoye', 1]);
    assert.ok(!JSON.stringify(w.envoyes[0]).includes('A_RENSEIGNER'), 'aucun marqueur dans le texte parti');
  });
  it('fiche dont le texte garde une valeur à renseigner (T33, marqueur {A_RENSEIGNER}) : jamais planifiée, exception levée', async () => {
    const w = monde({ params: MOTEUR_EN_ENVOI });
    w.fils.fz = filClient('fz');
    await w.planifier(contexte('fz', sortie('T33' as CodeMessage, { route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', variante: VARIANTE_MOTEUR,
      motif: 'livraison_zone_oui', diagnostic: { ...diagnostic(null), etape: 'moteur_choix' } })));
    assert.deepEqual(w.envois.filter((e) => e.filId === 'fz'), []);
    assert.equal(w.ecriture.comptes.envoi_non_planifie_rendu, 1);
  });
  it('planifiée, puis son flux arrêté (marche_question_produit = arret) avant l\'envoi : annulée flux_coupe avec exception, rien ne part', async () => {
    const w = monde({ params: MOTEUR_EN_ENVOI });
    w.fils.fn = filClient('fn');
    await w.planifier(contexte('fn', nouveau()));
    const l = w.envois.find((e) => e.filId === 'fn')!;
    w.params.set('marche_question_produit', 'arret');
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, l.detail, w.envoyes.length, exceptionDe(w, l)?.motif], ['annule', 'flux_coupe', 0, 'envoi_annule_flux_coupe']);
  });
});

// Flux manquants (Simon, 2026-11-23) : un texte qui porte encore « [à personnaliser : …] » n'est JAMAIS envoyé en réel (le marqueur ne bloque que
// l'envoi : l'ombre et la simulation le comptent). Chemin réel : vrai planificateur, vrai exécuteur, vrai connecteur (envoyerMessage sur un faux fetch).
describe('flux manquants (2026-11-23) : marqueur « à personnaliser » jamais envoyé ; T93 et T95 rendent la demande à l\'équipe', () => {
  const OUVERTS: [string, string][] = [...MOTEUR_EN_ENVOI, ['mode_livraison_avant_achat', 'envoi'], ['mode_professionnel', 'envoi'], ['mode_partenariat', 'envoi']];
  const choix = (code: string, motif: string, numero: string | null = null): Sortie => sortie(code as CodeMessage, { route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x',
    variante: VARIANTE_MOTEUR, motif, diagnostic: { ...diagnostic(numero), etape: 'moteur_choix' } });
  it('T91 (marqueur du délai) : jamais planifiée, exception envoi_non_planifie_a_personnaliser ; témoin T94 sans marqueur : planifiée et envoyée une fois', async () => {
    const w = monde({ params: OUVERTS });
    w.fils.fp = filClient('fp');
    await w.planifier(contexte('fp', choix('T91', 'livraison_frais_et_delai')));
    assert.deepEqual(w.envois.filter((e) => e.filId === 'fp'), []);
    assert.equal(w.ecriture.comptes.envoi_non_planifie_a_personnaliser, 1);
    assert.deepEqual(w.exceptions.map((e) => e.motif), ['envoi_non_planifie_a_personnaliser']);
    w.fils.ft = filClient('ft');
    await w.planifier(contexte('ft', choix('T94', 'professionnel_prix_du_site')));
    await w.ecriture.executerDus();
    assert.deepEqual(w.envois.map((e) => [e.filId, e.codeMessage, e.statut]), [['ft', 'T94', 'envoye']]);
    assert.equal(w.envoyes.length, 1);
    assert.ok(w.envoyes[0]!.texte.includes('tarifs grossistes') && !w.envoyes[0]!.texte.includes('['));
  });
  it('marqueur remis dans le texte actif entre la planification et l\'envoi : annulée rendu:a_personnaliser, rien ne part', async () => {
    const w = monde({ params: OUVERTS });
    w.fils.fx = filClient('fx');
    await w.planifier(contexte('fx', choix('T94', 'professionnel_prix_du_site')));
    const l = w.envois.find((e) => e.filId === 'fx')!;
    assert.equal(l.statut, 'planifie');
    const md = readFileSync(new URL('../templates/client-professionnel-prix-du-site.fr.md', import.meta.url), 'utf8')
      .replace('Ajoutez des produits', '[à personnaliser : lien de la page professionnelle] Ajoutez des produits');
    w.ecriture = creerEcriture({ depot: w.depot, outils: w.outils, boite: BOITE, plafond: PLAFOND_ENVOIS_DEFAUT, passageMode: 'envoi', journal: () => {}, modeles: async () => md });
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, l.detail, w.envoyes.length], ['annule', 'rendu:a_personnaliser', 0]);
  });
  for (const [code, motif] of [['T93', 'facture_a_refaire'], ['T95', 'partenariat_message_transmis']] as const) {
    it(`${code} parti (réponse d'attente) : exception reponse_attente_suite_equipe à la clé attente:, la demande reste à l'équipe`, async () => {
      const w = monde({ params: [...OUVERTS, ['mode_facture', 'envoi']] });
      w.fils.fa = filClient('fa');
      await w.planifier(contexte('fa', choix(code, motif, code === 'T93' ? '#15400' : null)));
      const l = w.envois.find((e) => e.filId === 'fa');
      assert.ok(l !== undefined, `${code} planifiée (${JSON.stringify(w.exceptions.map((e) => e.motif))})`);
      await w.ecriture.executerDus();
      assert.equal(l.statut, 'envoye');
      assert.equal(w.exceptions.find((e) => e.cle === `attente:${l.messageId}`)?.motif, 'reponse_attente_suite_equipe');
    });
  }
});

describe('lot V4 : brouillons de la marque (T19 à T22), ouverts par défaut depuis le 2026-11-22 (Simon), relus à la planification et avant l\'envoi (`brouillons_ouverts`)', () => {
  it('liste absente : tous ouverts (décision de Simon du 2026-11-22), la ligne est planifiée', async () => {
    const w = monde({ params: [...REGLAGES_OUVERTS, ['mode_question_produit', 'envoi']] });
    assert.equal((await planifie(w, 'a', 'T20'))?.statut, 'planifie');
  });
  it('liste vide (arrêt de l\'équipe) : route du jour égale à la route (réglage changé entre la décision et la planification), refusé, exception levée, aucune ligne', async () => {
    for (const code of ['T19', 'T20', 'T21', 'T22'] as const) {
      const w = monde({ params: [...REGLAGES_OUVERTS, ['brouillons_ouverts', '']] });
      w.fils.fo = filClient('fo');
      const s = sortie(code);
      assert.equal(s.routeAujourdhui, s.route, 'les autres barrières sont levées à dessein');
      await w.planifier(contexte('fo', s));
      assert.deepEqual([w.envois, w.tickets], [[], []], code);
      assert.equal(w.ecriture.comptes.envoi_refuse_brouillon_ferme, 1, code);
      assert.deepEqual(w.exceptions.map((e) => e.motif), ['envoi_refuse_brouillon_ferme'], code);
    }
  });
  it('le code listé est planifié, son voisin non ; un modèle hors T19 à T22 (T6) n\'est jamais soumis à la liste', async () => {
    const params: [string, string][] = [...REGLAGES_OUVERTS, ['mode_question_produit', 'envoi'], ['brouillons_ouverts', 'T20']];
    const w = monde({ params });
    const t20 = await planifie(w, 'a', 'T20');
    const t21 = await planifie(w, 'b', 'T21');
    assert.deepEqual([t20?.statut, t21], ['planifie', undefined]);
    const x = monde();
    assert.equal((await planifie(x, 'n-T6', 'T6'))?.statut, 'planifie');
  });
  it('listé puis retiré (arrêt de toute l\'équipe) avant l\'envoi : annulée `brouillon_ferme` avec exception, rien ne part ; toujours listé : part', async () => {
    const params: [string, string][] = [...REGLAGES_OUVERTS, ['mode_question_produit', 'envoi'], BROUILLONS_T19_T22];
    const w = monde({ params });
    const l = await planifie(w, 'a', 'T20');
    w.params.set('brouillons_ouverts', 'T19,T21');
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, l.detail, w.envoyes.length, exceptionDe(w, l)?.motif], ['annule', 'brouillon_ferme', 0, 'envoi_annule_brouillon_ferme']);
    const v = monde({ params });
    const lv = await planifie(v, 'a', 'T20');
    await v.ecriture.executerDus();
    assert.deepEqual([lv.statut, v.envoyes.length], ['envoye', 1]);
  });
  it('forme canonique du réglage : une valeur hors forme (ordre, code inconnu) lève, jamais un brouillon ouvert par erreur (store/modeles.ts la lit alors fermée, testé là)', async () => {
    const { brouillonsOuvertsDeValeur: lire } = await import('../core/gestes-positions.ts');
    assert.throws(() => lire('T20,T19'));
    assert.throws(() => lire('T99'));
    assert.deepEqual(lire(null), ['T19', 'T20', 'T21', 'T22']);
    assert.deepEqual(lire(''), []);
    assert.deepEqual(lire('T19,T22'), ['T19', 'T22']);
  });
});

describe('planification à la décision : une ligne planifie, rien d\'écrit dehors', () => {
  it('mode effectif envoi, message non bloqué : ligne planifie (au_plus_tot, Message-ID du domaine de la boîte, demandeur haché), aucun appel dehors', async () => {
    const w = monde();
    const l = await planifie(w, 'f1');
    assert.deepEqual([l.statut, l.codeMessage, l.filId, l.messageGmail, l.modele, l.commande], ['planifie', 'T6', 'f1', 'f1-c1', 'client-livre-non-recu-numero.fr.md', null]);
    assert.equal(l.auPlusTot!.toISOString(), AU_PLUS_TOT);
    assert.match(l.messageId, /^<sav-[0-9a-f-]{36}@boite\.test>$/);
    assert.equal(l.demandeurHache, hacherDemandeur(CLIENTE));
    assert.deepEqual(w.appels, ['planifier']);
    assert.equal(w.envoyes.length, 0);
    assert.equal(w.ecriture.comptes.envoi_planifie, 1);
  });

  it('T1 du flux_1 : transporteur et nombre de colis de la décision gardés (variables de T7), commande du cas', async () => {
    const w = monde();
    const s = sortie('T7', { diagnostic: diagnostic('#15400') });
    w.fils.f7 = filClient('f7');
    await w.planifier(contexte('f7', s, { commande: { carrierCode: 'CPR_STD', etatsColis: [90] } as ContexteDecision['commande'] }));
    assert.deepEqual([w.envois[0]!.codeMessage, w.envois[0]!.commande, w.envois[0]!.transporteur, w.envois[0]!.colis], ['T7', '#15400', 'CPR_STD', 1]);
  });

  // Plus de fermeture en dur depuis la décision G1 (2026-11-16, lot V4 : `brouillons_ouverts`) ; le mécanisme reste : une décision dont la route du jour diffère de la route
  // (un modèle refermé en une ligne) n'est jamais planifiée.
  it('rien n\'est planifié : mode effectif autre qu\'envoi, route du jour différente de la route (un brouillon refermé), code absent, route sans flux, pas d\'échéance', async () => {
    const w = monde();
    w.fils.f = filClient('f');
    const essais: [string, ContexteDecision][] = [
      ['mode brouillon', contexte('f', sortie('T6'), { mode: 'brouillon' })],
      ['mode ombre', contexte('f', sortie('T6'), { mode: 'ombre' })],
      ['T2 bloqué', contexte('f', sortie('T2', { routeAujourdhui: 'exception' }))],
      ['T4 bloqué', contexte('f', sortie('T4', { routeAujourdhui: 'exception' }))],
      ['T9 bloqué', contexte('f', sortie('T9', { routeAujourdhui: 'exception' }))],
      ['T10 bloqué', contexte('f', sortie('T10', { routeAujourdhui: 'exception' }))],
      ['T11 bloqué', contexte('f', sortie('T11', { routeAujourdhui: 'exception' }))],
      ['T12 bloqué', contexte('f', sortie('T12', { routeAujourdhui: 'exception' }))],
      ['sans code', contexte('f', sortie('T6', { codeMessage: null }))],
      ['route exception', contexte('f', sortie('T6', { route: 'exception', routeAujourdhui: 'exception' }))],
      ['sans échéance', contexte('f', sortie('T6', { envoiAuPlusTot: null }))],
    ];
    for (const [nom, c] of essais) {
      await w.ecriture.apresDecision(c);
      assert.deepEqual(w.envois, [], nom);
    }
    assert.deepEqual(w.appels, []);
  });

  it('jamais en rejeu : refus explicite, aucune ligne, aucun ticket, aucun appel', async () => {
    const w = monde();
    w.fils.f = filClient('f');
    await w.ecriture.apresDecision(contexte('f', sortie('T6'), { rejeu: true }));
    await w.ecriture.apresDecision(contexte('f', sortie('T2', { actions: ['F1'] }), { rejeu: true }));
    assert.deepEqual([w.envois, w.tickets, w.appels], [[], [], []]);
    assert.equal(w.ecriture.comptes.envoi_refuse_rejeu, 2);
  });

  it('rendu impossible dès la décision (variable manquante : T3 sans n°) : jamais planifié', async () => {
    const w = monde();
    w.fils.f = filClient('f');
    await w.planifier(contexte('f', sortie('T3', { diagnostic: diagnostic(null) })));
    assert.deepEqual(w.envois, []);
    assert.equal(w.ecriture.comptes.envoi_non_planifie_rendu, 1);
  });

  it('une nouvelle décision du fil reprend une ligne planifie ou annule (nouveau Message-ID), jamais une ligne partie', async () => {
    const w = monde();
    const l = await planifie(w, 'f1');
    const premier = l.messageId;
    w.fils.f1 = filClient('f1');
    await w.planifier(contexte('f1', sortie('T6'), { messageGmail: 'f1-c1' }));
    assert.equal(w.envois.length, 1);
    assert.notEqual(w.envois[0]!.messageId, premier, 'l\'ancien Message-ID n\'est jamais parti');
    await w.ecriture.executerDus();
    assert.equal(w.envois[0]!.statut, 'envoye');
    await w.planifier(contexte('f1', sortie('T6')));
    assert.equal(w.envois.length, 1);
    assert.equal(w.envois[0]!.statut, 'envoye', 'une ligne envoyée n\'est jamais reprise');
    assert.equal(w.ecriture.comptes.envoi_non_replanifie, 1);
    assert.equal(w.envoyes.length, 1);
  });
});

// --- 2. Exécution ---

describe('exécution d\'un envoi dû', () => {
  it('nominal : fil relu, destinataire relu, ligne prevu AVANT l\'appel, envoyé avec notre Message-ID, puis envoye avec l\'id Gmail', async () => {
    const w = monde();
    const l = await planifie(w, 'f1');
    await w.ecriture.executerDus();
    assert.equal(w.envoyes.length, 1);
    const d = w.envoyes[0]!;
    assert.deepEqual([d.filId, d.destinataire, d.messageId, d.messageIdClient, d.objetOrigine], ['f1', CLIENTE, l.messageId, '<f1-c1@exemple.test>', 'Ma commande']);
    assert.deepEqual([l.statut, l.gmailMessageId], ['envoye', 'g1']);
    assert.equal(l.empreinte!.length, 64);
    assert.equal(w.ecriture.comptes.envoi_envoye, 1);
    // Une ligne envoyée n'est plus due : un second passage de l'exécuteur ne renvoie rien.
    await w.ecriture.executerDus();
    assert.equal(w.envoyes.length, 1);
  });

  it('CONVERSATION-PRODUCTEUR-ENVOI : un refus de la conversation à l\'intention (deux questions, gelée, sujet pris) annule AVEC exception, rien n\'est envoyé', async () => {
    for (const refus of ['deux_questions', 'conversation_gelee', 'sujet_pris', 'relance_hors_echeance'] as const) {
      const w = monde();
      const l = await planifie(w, 'f1');
      w.depot.marquerPrevu = async () => refus;
      await w.ecriture.executerDus();
      assert.equal(w.envoyes.length, 0, refus);
      const motif = `envoi_annule_conversation_${refus.replace(/^conversation_/, '')}`;
      assert.deepEqual([l.statut, w.exceptions.map((e) => e.motif)], ['annule', [motif]], refus);
    }
  });

  it('une ligne d\'envoi manuel en attente sur le fil passe avant : rien n\'est envoyé, la ligne reste planifie ; réglée, l\'envoi repart (lot L6, jamais deux réponses)', async () => {
    const w = monde();
    const l = await planifie(w, 'f1');
    let manuel = true;
    w.depot.manuelEnAttente = async (filId) => manuel && filId === 'f1';
    await w.ecriture.executerDus();
    assert.deepEqual([w.envoyes.length, l.statut, w.ecriture.comptes.envoi_manuel_en_attente], [0, 'planifie', 1]);
    manuel = false;
    await w.suivant().executerDus();
    assert.deepEqual([w.envoyes.length, l.statut], [1, 'envoye']);
  });

  it('une ligne manuelle `ambigu` (peut-être partie) bloque aussi l\'envoi automatique, compte distinct ; levée, l\'envoi repart (lot L7a)', async () => {
    const w = monde();
    const l = await planifie(w, 'f1');
    let manuel: boolean | 'ambigu' = 'ambigu';
    w.depot.manuelEnAttente = async (filId) => (filId === 'f1' ? manuel : false);
    await w.ecriture.executerDus();
    assert.deepEqual([w.envoyes.length, l.statut, w.ecriture.comptes.envoi_manuel_incertain, w.ecriture.comptes.envoi_manuel_en_attente], [0, 'planifie', 1, undefined]);
    manuel = false;
    await w.suivant().executerDus();
    assert.deepEqual([w.envoyes.length, l.statut], [1, 'envoye']);
  });

  it('aucune bannière de test : le texte est le modèle au caractère près ; le message réellement construit n\'a que la boîte, le client et notre Message-ID', async () => {
    const w = monde();
    const requetes: { url: string; corps: { raw: string; threadId: string } }[] = [];
    const fetch = (async (url: string, init: RequestInit) => {
      requetes.push({ url, corps: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify({ id: 'gx', threadId: 'f1' }), { status: 200 });
    }) as unknown as typeof globalThis.fetch;
    w.surEnvoi.f = (d) => envoyerMessage({ token: 't', boite: BOITE, fetch }, d);
    const l = await planifie(w, 'f1');
    await w.ecriture.executerDus();
    assert.equal(w.envoyes[0]!.texte, corpsDe('T6'));
    assert.equal(requetes.length, 1);
    assert.match(requetes[0]!.url, /\/messages\/send$/);
    const mime = Buffer.from(requetes[0]!.corps.raw, 'base64url').toString('utf8');
    assert.match(mime, new RegExp(`^From: ${BOITE}\\r\\nTo: ${CLIENTE}\\r\\n`));
    assert.match(mime, new RegExp(`Message-ID: ${l.messageId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\r\\n`));
    assert.match(mime, /In-Reply-To: <f1-c1@exemple\.test>\r\nReferences: <f1-c1@exemple\.test>\r\n/);
    assert.doesNotMatch(mime, /TEST|BROUILLON|NE PAS ENVOYER/);
    assert.equal(requetes[0]!.corps.threadId, 'f1');
    assert.equal(l.statut, 'envoye');
  });

  it('prénom : relu dans Shopify à l\'envoi (jamais en base) ; absent ou illisible : annulé, jamais « Bonjour, » à la place', async () => {
    const w = monde();
    w.prenoms.set('#15400', 'Camille');
    const l = await planifie(w, 'f1', 'T3', { sortie: { prenom: 'Camille' } });
    await w.ecriture.executerDus();
    assert.equal(w.envoyes[0]!.texte, corpsDe('T3', { prenom: 'Camille', numero_commande: '#15400' }));
    assert.equal(l.statut, 'envoye');
    assert.ok(!JSON.stringify(w.envois).includes('Camille'), 'le prénom n\'est jamais gardé');
    const v = monde();
    const sans = await planifie(v, 'f2', 'T3', { sortie: { prenom: 'Camille' } });
    await v.ecriture.executerDus();
    assert.deepEqual([sans.statut, sans.detail, v.envoyes.length], ['annule', 'prenom_illisible', 0]);
  });

  it('C13 : le rendu refusé à l\'envoi (pièce, transporteur inconnu) annule sans rien envoyer', async () => {
    const w = monde();
    const l = await planifie(w, 'f1', 'T6');
    Object.assign(l, { codeMessage: 'T7', transporteur: 'ENL_COL', colis: 1, commande: '#15400', route: 'flux_4' }); // ligne dont le rendu devient impossible
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, w.envoyes.length], ['annule', 0]);
    assert.match(l.detail!, /^rendu:piece_refusee:transporteur_inconnu$/);
  });
});

describe('fenêtre d\'envoi (C2) à l\'instant même', () => {
  it('hors fenêtre : la ligne reste planifie, sans compteur ; dans la fenêtre au passage suivant : envoyée', async () => {
    // L'échéance du samedi est celle d'une décision du vendredi : au_plus_tot trop ancienne serait périmée (ENVOI_PERIME_JOURS).
    for (const [nom, instant, echeance, suivant] of [['après 20 h 30', PARIS_2045, '2026-11-10T09:00:00.000Z', PARIS_11H], ['avant 10 h 30', new Date('2026-11-10T09:00:00Z'), '2026-11-10T09:00:00.000Z', PARIS_11H],
      ['samedi', new Date('2026-11-14T10:00:00Z'), '2026-11-14T08:00:00.000Z', new Date('2026-11-15T10:00:00Z')], // le passage suivant d'un samedi est le dimanche 11 h (Brow.X, 2026-12-17)
      ['dimanche avant 10 h 30', new Date('2026-11-15T09:00:00Z'), '2026-11-15T08:00:00.000Z', new Date('2026-11-15T10:00:00Z')],
      ['dimanche après 20 h 30', new Date('2026-11-15T19:31:00Z'), '2026-11-15T08:00:00.000Z', new Date('2026-11-16T10:00:00Z')]] as const) {
      const w = monde({ maintenant: instant });
      const l = await planifie(w, 'f1', 'T6', { sortie: { envoiAuPlusTot: echeance } });
      await w.ecriture.executerDus();
      assert.deepEqual([l.statut, w.envoyes.length, w.ecriture.comptes.envoi_report_fenetre], ['planifie', 0, 1], nom);
      w.horloge.now = suivant;
      await w.ecriture.executerDus();
      assert.deepEqual([l.statut, w.envoyes.length], ['envoye', 1], `${nom} : au passage suivant`);
    }
  });

  it('dans la fenêtre étendue (Brow.X, 2026-11-30) : à 17 h 45 en semaine et le dimanche à 11 h, 12 h et 19 h 35, la ligne part ; le même dimanche à 10 h 29 et à 20 h 31, non', async () => {
    for (const [nom, instant, echeance, part] of [['mardi 17 h 45', PARIS_1745, '2026-11-10T09:00:00.000Z', true], ['mardi 20 h 30', new Date('2026-11-10T19:30:00Z'), '2026-11-10T09:00:00.000Z', true],
      ['dimanche 11 h', new Date('2026-11-15T10:00:00Z'), '2026-11-15T08:00:00.000Z', true], ['dimanche 12 h', new Date('2026-11-15T11:00:00Z'), '2026-11-15T08:00:00.000Z', true],
      ['dimanche 10 h 29', new Date('2026-11-15T09:29:00Z'), '2026-11-15T08:00:00.000Z', false],
      ['dimanche 19 h 35', new Date('2026-11-15T18:35:00Z'), '2026-11-15T17:30:00.000Z', true], ['dimanche 20 h 31', new Date('2026-11-15T19:31:00Z'), '2026-11-15T17:30:00.000Z', false]] as const) {
      const w = monde({ maintenant: instant });
      const l = await planifie(w, 'f1', 'T6', { sortie: { envoiAuPlusTot: echeance } });
      await w.ecriture.executerDus();
      assert.deepEqual([l.statut, w.envoyes.length], part ? ['envoye', 1] : ['planifie', 0], nom);
    }
  });

  it('l\'instant est relu juste avant l\'appel : la fenêtre se ferme pendant le passage (20 h 31 après la lecture des envois dus)', async () => {
    const w = monde();
    const l = await planifie(w, 'f1');
    w.horloge.suite = [PARIS_11H, new Date('2026-11-10T19:31:00Z')]; // 1re lecture : dus ; 2e : juste avant l'intention
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, w.envoyes.length], ['planifie', 0]);
  });

  it('message client âgé de moins de 5 minutes : attente (AGE-MIN-5-1220)', async () => {
    const w = monde();
    const l = await planifie(w, 'f1', 'T6', { fil: filClient('f1', [], { date: '2026-11-10T09:57:00Z' }) });
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, w.envoyes.length], ['planifie', 0]);
  });

  it('T1 : jamais après 16 h 30 ni un autre jour que sa décision (annulé, pas reporté) ; avant 16 h 30 : envoyé', async () => {
    const w = monde({ maintenant: new Date('2026-11-10T15:20:00Z') }); // 16 h 20
    const ok = await planifie(w, 'f1', 'T1');
    await w.ecriture.executerDus();
    assert.deepEqual([ok.statut, w.envoyes.length], ['envoye', 1], '16 h 20');
    for (const [nom, instant] of [['16 h 31', PARIS_1631], ['17 h 00', new Date('2026-11-10T16:00:00Z')], ['le lendemain 11 h', new Date('2026-11-12T10:00:00Z')]] as const) {
      const v = monde({ maintenant: instant });
      const l = await planifie(v, 'f2', 'T1');
      await v.ecriture.executerDus();
      assert.deepEqual([l.statut, l.detail, v.envoyes.length], ['annule', 't1_apres_enlevement', 0], nom);
    }
    // Contrôle : le même instant d'un T6 n'est pas caduc (la caducité vise T1 seul).
    const t6 = monde({ maintenant: PARIS_1631 });
    const l6 = await planifie(t6, 'f3', 'T6');
    await t6.ecriture.executerDus();
    assert.equal(l6.statut, 'envoye');
  });

  it('T1 exige un jour ouvré : mercredi 11 novembre (férié), envoi différé ; un autre message le même jour passe', async () => {
    const ferie = new Date('2026-11-11T10:00:00Z');
    const w = monde({ maintenant: ferie });
    const l1 = await planifie(w, 'f1', 'T1', { sortie: { envoiAuPlusTot: '2026-11-11T09:30:00.000Z' }, fil: filClient('f1', [], { date: '2026-11-11T07:00:00Z' }) });
    const l6 = await planifie(w, 'f6', 'T6', { sortie: { envoiAuPlusTot: '2026-11-11T09:30:00.000Z' }, fil: filClient('f6', [], { date: '2026-11-11T07:00:00Z' }) });
    await w.ecriture.executerDus();
    assert.deepEqual([l1.statut, l6.statut], ['planifie', 'envoye']);
  });
});

describe('plafond par passage (C14) sur les envois réels, T1 d\'abord', () => {
  it('ordre : T1 d\'abord, puis échéance, puis id', () => {
    const l = (id: number, codeMessage: CodeMessage, min: number): LigneDue => ({ id, codeMessage, auPlusTot: new Date(Date.UTC(2026, 10, 10, 9, min)) }) as LigneDue;
    assert.deepEqual(ordreEnvois([l(1, 'T6', 0), l(2, 'T3', 5), l(3, 'T1', 40), l(4, 'T1', 30), l(5, 'T6', 0)]).map((x) => x.id), [4, 3, 1, 5, 2]);
  });

  it('au plus `plafond` envois ; le reste attend (planifie), T1 d\'abord même décidé en dernier', async () => {
    const w = monde({ plafond: 2 });
    await planifie(w, 'a', 'T6', { sortie: { envoiAuPlusTot: '2026-11-10T09:30:00.000Z' } });
    await planifie(w, 'b', 'T6', { sortie: { envoiAuPlusTot: '2026-11-10T09:31:00.000Z' } });
    const t1 = await planifie(w, 'c', 'T1', { sortie: { envoiAuPlusTot: '2026-11-10T09:59:00.000Z' } });
    await w.ecriture.executerDus();
    assert.deepEqual(w.envois.map((e) => [e.filId, e.statut]), [['a', 'envoye'], ['b', 'planifie'], ['c', 'envoye']]);
    assert.equal(t1.statut, 'envoye');
    assert.equal(w.ecriture.comptes.envoi_plafond_atteint, 1);
    // Le plafond est par passage : le second tour (après les décisions) ne le remet pas à zéro.
    await w.ecriture.executerDus();
    assert.equal(w.envoyes.length, 2);
    // Au passage suivant (nouvel exécuteur sur le même état), le reste part.
    assert.equal(w.envois[1]!.statut, 'planifie');
  });

  it('seuls les envois réels comptent : un refus sûr ne consomme pas le plafond ; un envoi ambigu coupe le passage (jamais un envoi de plus)', async () => {
    const w = monde({ plafond: 1 });
    await planifie(w, 'a');
    await planifie(w, 'b');
    w.surEnvoi.f = async (_d, n) => {
      if (n === 1) throw new ErreurGmail(400, 'refus', 'invalidArgument');
      return { id: `g${n}`, threadId: null };
    };
    await w.ecriture.executerDus();
    assert.deepEqual(w.envois.map((e) => e.statut), ['echec', 'envoye'], 'le refus sûr n\'a pas compté');
    // Un ambigu coupe : même avec un plafond large, la ligne suivante ne part ni dans ce passage ni dans le second appel de l'exécuteur.
    const v = monde({ plafond: 5 });
    await planifie(v, 'a');
    await planifie(v, 'b');
    v.surEnvoi.f = async () => {
      throw new TypeError('coupé');
    };
    await v.ecriture.executerDus();
    await v.ecriture.executerDus();
    assert.deepEqual([v.envois.map((e) => e.statut), v.envoyes.length], [['ambigu', 'planifie'], 1]);
  });
});

describe('fil relu (C4) : un message arrivé après la décision annule l\'envoi', () => {
  // Lot V5 : seule la réponse d'un geste reprend la cible sur un remerciement seul (executerUn avec `geste`) ; une ligne du routeur garde la règle d'avant.
  it('lot V5 : un « Merci » arrivé après la décision d\'une ligne du routeur annule quand même l\'envoi (nouveau_message), aucune cible déplacée', async () => {
    const w = monde();
    const merci = { ...message({ id: 'fv5-c2', date: '2026-11-10T09:20:00Z' }), texte: 'Merci beaucoup' };
    const l = await planifie(w, 'fv5', 'T6', { fil: filClient('fv5', [merci]) });
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, l.detail, w.envoyes.length], ['annule', 'nouveau_message', 0]);
  });
  it('nouveau message client : annulé, rien envoyé ; la ligne annulée est reprise par la décision suivante', async () => {
    const w = monde();
    const l = await planifie(w, 'f1', 'T6', { fil: filClient('f1', [message({ id: 'f1-c2', date: '2026-11-10T09:20:00Z' })]) });
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, l.detail, w.envoyes.length], ['annule', 'nouveau_message', 0]);
    assert.equal(w.ecriture.comptes.envoi_annule, 1);
    // Nouvelle décision sur le dernier message : la ligne annulée est reprise, puis envoyée.
    await w.planifier(contexte('f1', sortie('T6'), { messageGmail: 'f1-c2' }));
    assert.equal(w.envois.length, 1);
    assert.equal(w.envois[0]!.statut, 'planifie');
    await w.ecriture.executerDus();
    assert.deepEqual([w.envois[0]!.statut, w.envoyes.length], ['envoye', 1]);
  });

  it('message de l\'équipe ou brouillon d\'un collègue arrivé après la décision : annulé', async () => {
    for (const plus of [
      message({ id: 'h1', de: 'collegue@boite.test', labelIds: ['SENT'] }),
      message({ id: 'h2', de: BOITE, labelIds: ['DRAFT'], entetes: { 'message-id': '<brouillon@boite.test>' } }),
    ]) {
      const w = monde();
      const l = await planifie(w, 'f1', 'T6', { fil: filClient('f1', [plus]) });
      await w.ecriture.executerDus();
      assert.deepEqual([l.statut, l.detail, w.envoyes.length], ['annule', 'nouveau_message', 0], plus.id);
    }
  });

  it('accusé automatique de la boutique arrivé après la décision : rien d\'annulé, l\'envoi part (directive de Simon, 2026-11-23)', async () => {
    const accuse = { ...message({ id: 'acc1', de: BOITE, labelIds: ['SENT'], date: '2026-11-10T07:01:00Z' }), texte: 'Nous avons bien reçu votre message et notre équipe vous répondra dans les meilleurs délais. Nous nous efforçons de répondre à toutes les demandes sous 2 jours ouvrés .' };
    const w = monde();
    w.prenoms.set('#15400', 'Camille');
    const l = await planifie(w, 'f1', 'T6', { fil: filClient('f1', [accuse]) });
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, w.envoyes.length], ['envoye', 1]);
    // Non masqué : un message de la cliente arrivé après l'accusé annule toujours.
    const v = monde();
    const m = await planifie(v, 'f1', 'T6', { fil: filClient('f1', [accuse, message({ id: 'f1-c2', date: '2026-11-10T09:20:00Z' })]) });
    await v.ecriture.executerDus();
    assert.deepEqual([m.statut, m.detail, v.envoyes.length], ['annule', 'nouveau_message', 0]);
  });

  it('un message de nos propres envois, après le message client, ne l\'annule pas (reconnu par Message-ID dans envois)', async () => {
    const w = monde();
    w.prenoms.set('#15400', 'Camille');
    const premiere = await planifie(w, 'f1', 'T6');
    await w.ecriture.executerDus();
    assert.equal(premiere.statut, 'envoye');
    // Notre T6 est maintenant dans le fil, avec son Message-ID : il ne compte pas comme un message arrivé.
    const fil = filClient('f1', [message({ id: 'g1', de: BOITE, labelIds: ['SENT'], date: '2026-11-10T08:00:00Z', entetes: { 'message-id': premiere.messageId } })]);
    const seconde = await planifie(w, 'f1', 'T3', { sortie: { prenom: 'Camille' }, fil });
    await w.ecriture.executerDus();
    assert.deepEqual([seconde.statut, w.envoyes.length], ['envoye', 2]);
    // Contre-épreuve : le même message sans le Message-ID de nos envois est un message d'équipe et annule.
    const v = monde();
    v.prenoms.set('#15400', 'Camille');
    const autre = await planifie(v, 'f1', 'T3', { sortie: { prenom: 'Camille' }, fil: filClient('f1', [message({ id: 'g1', de: BOITE, labelIds: ['SENT'], date: '2026-11-10T08:00:00Z', entetes: { 'message-id': '<humain@boite.test>' } })]) });
    await v.ecriture.executerDus();
    assert.deepEqual([autre.statut, autre.detail], ['annule', 'nouveau_message']);
  });

  it('message client introuvable dans le fil relu : annulé', async () => {
    const w = monde();
    const l = await planifie(w, 'f1');
    w.fils.f1 = { id: 'f1', messages: [message({ id: 'autre' })] };
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, l.detail], ['annule', 'message_introuvable']);
  });

  it('lecture du fil en échec : la ligne reste planifie (relue au passage suivant), les autres lignes passent ; accès refusé : arrêt', async () => {
    const w = monde();
    const a = await planifie(w, 'a');
    const b = await planifie(w, 'b');
    delete w.fils.a;
    await w.ecriture.executerDus();
    assert.deepEqual([a.statut, b.statut], ['planifie', 'envoye']);
    assert.equal(w.ecriture.comptes.envoi_lecture_fil_en_echec, 1);
    const v = monde();
    await planifie(v, 'c');
    v.fils = new Proxy({}, { get: () => { throw new ErreurGmail(403, 'refusé', 'forbidden'); } });
    await assert.rejects(v.ecriture.executerDus(), (e: ErreurGmail) => e.statut === 403);
  });
});

describe('destinataire relu dans le fil : jamais notre boîte', () => {
  it('formulaire : Reply-To de la cliente ; e-mail libre : expéditeur', async () => {
    const w = monde();
    await planifie(w, 'f1', 'T6', { fil: filClient('f1', [], { de: 'mailer@shopify.com', repondreA: CLIENTE, objet: 'Nouveau message de client le 10 novembre' }) });
    await w.ecriture.executerDus();
    assert.equal(w.envoyes[0]!.destinataire, CLIENTE);
  });

  it('notre boîte, une adresse Brow.X, un no-reply, une adresse invalide ou un autre demandeur que la décision : annulé avant tout appel', async () => {
    const cas: [string, Partial<Parameters<typeof message>[0]>, string][] = [
      ['notre boîte (Reply-To de formulaire)', { de: 'mailer@shopify.com', repondreA: BOITE, objet: 'Nouveau message de client le 10 novembre' }, 'destinataire_refuse:destinataire_propre_adresse'],
      ['notre boîte, casse', { de: 'SAV@Boite.test' }, 'destinataire_refuse:destinataire_propre_adresse'],
      ['adresse Brow.X', { de: 'collegue@boite.test' }, 'destinataire_refuse:destinataire_propre_adresse'],
      ['no-reply', { de: 'no-reply@exemple.test' }, 'destinataire_refuse:destinataire_sans_reponse'],
      ['invalide', { de: 'pasuneadresse' }, 'destinataire_refuse:destinataire_invalide'],
      ['autre demandeur', { de: 'autre@exemple.test' }, 'destinataire_change'],
    ];
    for (const [nom, client, detail] of cas) {
      const w = monde();
      const l = await planifie(w, 'f1', 'T6', { fil: filClient('f1', [], client) });
      await w.ecriture.executerDus();
      assert.deepEqual([l.statut, l.detail, w.envoyes.length], ['annule', detail, 0], nom);
    }
  });
});

// --- Réglages relus juste avant l'appel ---

describe('réglages relus juste avant chaque appel (C1)', () => {
  const sansEnvoi = async (w: Monde): Promise<void> => {
    const l = await planifie(w, 'f1');
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, w.envoyes.length], ['planifie', 0]);
  };

  it('interrupteur d\'arrêt changé entre la planification et l\'exécution : aucun envoi, plus aucune ligne essayée', async () => {
    const w = monde();
    await planifie(w, 'a');
    await planifie(w, 'b');
    w.params.set('interrupteur_arret', 'oui'); // posé après la planification
    await w.ecriture.executerDus();
    assert.deepEqual(w.envois.map((e) => e.statut), ['planifie', 'planifie']);
    assert.equal(w.ecriture.comptes.envoi_report_interrupteur, 1, 'le passage s\'arrête à la première ligne');
  });

  it('interrupteur posé pendant l\'exécution : relu avant chaque ligne, la suivante ne part pas', async () => {
    const w = monde();
    await planifie(w, 'a');
    await planifie(w, 'b');
    w.surEnvoi.f = async (_d, n) => {
      w.params.set('interrupteur_arret', 'oui'); // la première ligne part, puis l'arrêt est demandé
      return { id: `g${n}`, threadId: null };
    };
    await w.ecriture.executerDus();
    assert.deepEqual(w.envois.map((e) => e.statut), ['envoye', 'planifie']);
  });

  it('envoi_actif absent ou non : aucun envoi ; oui : envoi', async () => {
    await sansEnvoi(monde({ params: REGLAGES_OUVERTS.filter(([c]) => c !== 'envoi_actif') }));
    await sansEnvoi(monde({ params: [...REGLAGES_OUVERTS.filter(([c]) => c !== 'envoi_actif'), ['envoi_actif', 'non']] }));
    const w = monde();
    const l = await planifie(w, 'f1');
    await w.ecriture.executerDus();
    assert.equal(l.statut, 'envoye');
  });

  it('disjoncteur du flux ouvert : aucun envoi pour ce flux, les autres flux partent', async () => {
    const w = monde();
    const t6 = await planifie(w, 'a', 'T6'); // flux_4
    const t1 = await planifie(w, 'b', 'T1'); // flux_1
    w.params.set('disjoncteur_flux_4', 'ouvert');
    await w.ecriture.executerDus();
    assert.deepEqual([t6.statut, t1.statut], ['planifie', 'envoye']);
    assert.equal(w.ecriture.comptes.envoi_report_disjoncteur, 1);
  });

  it('mode du flux abaissé (brouillon, ombre, absent) entre-temps : aucun envoi', async () => {
    for (const mode of ['brouillon', 'ombre', null]) {
      const w = monde();
      const l = await planifie(w, 'f1');
      if (mode === null) w.params.delete('mode_flux_4');
      else w.params.set('mode_flux_4', mode);
      await w.ecriture.executerDus();
      assert.deepEqual([l.statut, w.envoyes.length], ['planifie', 0], String(mode));
    }
  });

  it('passage hors envoi (ombre ou brouillon) : rien n\'est exécuté, même avec tous les réglages ouverts', async () => {
    for (const passageMode of ['ombre', 'brouillon'] as const) {
      const w = monde({ passageMode });
      await planifie(w, 'f1');
      await w.ecriture.executerDus();
      assert.deepEqual([w.envois[0]!.statut, w.envoyes.length], ['planifie', 0], passageMode);
      assert.equal(w.ecriture.comptes.envoi_non_execute_mode, 1);
    }
  });

  it('reglagesOuverts : les quatre conditions ensemble', () => {
    const ok = { arret: false, envoiActif: true, modeFlux: 'envoi', disjoncteurOuvert: false } as const;
    assert.equal(reglagesOuverts(ok), true);
    for (const coupe of [{ arret: true }, { envoiActif: false }, { modeFlux: 'brouillon' }, { modeFlux: 'ombre' }, { disjoncteurOuvert: true }] as const)
      assert.equal(reglagesOuverts({ ...ok, ...coupe }), false, JSON.stringify(coupe));
  });
});

// --- Issues de l'appel (C16, §6) ---

describe('issue ambiguë : jamais renvoyée, réconciliée au passage suivant', () => {
  const ambigu = async (): Promise<never> => {
    throw new ErreurGmail(503, 'issue inconnue', 'envoi_ambigu');
  };

  it('coupure, 5xx ou réponse illisible : ligne ambigu, comptée comme partie, plus aucun envoi dans le passage, jamais de second appel', async () => {
    const w = monde({ plafond: 5 });
    const a = await planifie(w, 'a');
    const b = await planifie(w, 'b');
    w.surEnvoi.f = ambigu;
    await w.ecriture.executerDus();
    assert.deepEqual([a.statut, a.detail, b.statut, w.envoyes.length], ['ambigu', 'ambigu:envoi_ambigu', 'planifie', 1]);
    // Aucun passage suivant ne renvoie la ligne ambiguë : elle n'est plus `planifie`.
    w.surEnvoi.f = async (_d, n) => ({ id: `g${n}`, threadId: null });
    const suivant = creerEcartExecution(w);
    await suivant.executerDus();
    assert.equal(w.envoyes.filter((d) => d.filId === 'a').length, 1, 'jamais renvoyé');
    assert.equal(b.statut, 'envoye');
  });

  it('une erreur inconnue de l\'appel est traitée comme ambiguë, jamais comme un refus sûr', async () => {
    const w = monde();
    const l = await planifie(w, 'a');
    w.surEnvoi.f = async () => {
      throw new TypeError('imprévu');
    };
    await w.ecriture.executerDus();
    assert.equal(l.statut, 'ambigu');
  });

  it('réconciliation : notre Message-ID trouvé dans le fil : envoye (id Gmail relevé) ; introuvable : reste ambigu, compté, jamais renvoyé', async () => {
    const w = monde();
    const trouve = await planifie(w, 'a');
    const perdu = await planifie(w, 'b');
    w.surEnvoi.f = ambigu;
    await w.ecriture.executerDus();
    Object.assign(perdu, { statut: 'ambigu' }); // les deux lignes sont ambiguës, comme après deux passages en panne
    Object.assign(trouve, { statut: 'ambigu' });
    w.fils.a = filClient('a', [message({ id: 'gA', de: BOITE, labelIds: ['SENT'], entetes: { 'message-id': trouve.messageId } })]);
    const suivant = creerEcartExecution(w);
    await suivant.reconcilier();
    assert.deepEqual([trouve.statut, trouve.gmailMessageId, trouve.detail], ['envoye', 'gA', 'reconcilie']);
    assert.deepEqual([perdu.statut, suivant.comptes.envoi_ambigu_non_retrouve], ['ambigu', 1]);
    await suivant.executerDus();
    assert.equal(w.envoyes.length, 1, 'rien n\'est renvoyé après la réconciliation');
  });

  it('intention sans résultat (processus coupé après prevu) : trouvé dans le fil = envoye ; sinon ambigu (parti peut-être), jamais renvoyé', async () => {
    const w = monde();
    const a = await planifie(w, 'a');
    const b = await planifie(w, 'b');
    Object.assign(a, { statut: 'prevu' });
    Object.assign(b, { statut: 'prevu' });
    w.fils.a = filClient('a', [message({ id: 'gA', de: BOITE, entetes: { 'message-id': a.messageId.toUpperCase() } })]);
    const suivant = creerEcartExecution(w);
    await suivant.reconcilier();
    assert.deepEqual([a.statut, b.statut, b.detail], ['envoye', 'ambigu', 'intention_sans_resultat']);
    await suivant.executerDus();
    assert.equal(w.envoyes.length, 0);
  });

  it('un brouillon portant notre Message-ID n\'est pas un envoi', async () => {
    const w = monde();
    const a = await planifie(w, 'a');
    Object.assign(a, { statut: 'ambigu' });
    w.fils.a = filClient('a', [message({ id: 'd1', de: BOITE, labelIds: ['DRAFT'], entetes: { 'message-id': a.messageId } })]);
    await creerEcartExecution(w).reconcilier();
    assert.equal(a.statut, 'ambigu');
  });
});

describe('refus certain', () => {
  it('4xx de Google : ligne echec (code court), rien n\'est parti, jamais de réessai, les autres lignes passent', async () => {
    const w = monde();
    const a = await planifie(w, 'a');
    const b = await planifie(w, 'b');
    w.surEnvoi.f = async (_d, n) => {
      if (n === 1) throw new ErreurGmail(400, 'invalide', 'invalidArgument');
      return { id: `g${n}`, threadId: null };
    };
    await w.ecriture.executerDus();
    assert.deepEqual([a.statut, a.detail, b.statut], ['echec', 'refus:invalidArgument', 'envoye']);
    await w.ecriture.executerDus();
    assert.equal(w.envoyes.length, 2, 'la ligne en échec n\'est pas rejouée');
    assert.equal(w.ecriture.comptes.envoi_echec, 1);
  });

  it('accès refusé (401, 403) : ligne echec, puis arrêt du passage (l\'erreur remonte)', async () => {
    const w = monde();
    const a = await planifie(w, 'a');
    const b = await planifie(w, 'b');
    w.surEnvoi.f = async () => {
      throw new ErreurGmail(403, 'refusé', 'forbidden');
    };
    await assert.rejects(w.ecriture.executerDus(), (e: ErreurGmail) => e.statut === 403);
    assert.deepEqual([a.statut, b.statut], ['echec', 'planifie']);
  });
});

// --- Ticket F1 puis e-mail T2 ---

// Lot L5 : relecture d'exécution du ticket F1 (jobs/actions.ts ouvrirTicket) : la commande, relue dans Shopify, est lisible et non traitée, et le suivi relu
// dans Futurlog est celui de la décision. Un test qui pose d'autres faits les pose avant (jamais écrasés ici).
function relectureF1(w: Monde, e: ExpeditionFuturlog): void {
  if (!w.faitsShopify.has(e.numero)) w.faitsShopify.set(e.numero, {});
  if (!w.suivis.has(e.numero)) w.suivis.set(e.numero, suiviDe([e]));
}


describe('F1 puis T2 (faux routeur : T2 non bloqué)', () => {
  const expedition = { numero: '#15400', etat: 'Expédiée', codeEtat: 40, lignesCommande: null, colis: [{ transporteur: 'CPR_STD', numeroSuivi: 'S1', urlSuivi: null, dateExpedition: '2026-11-03', etat: null, codeEtat: 40, lignes: null }] } as ExpeditionFuturlog;
  const decisionF1 = (w: Monde, filId: string, p: Partial<ContexteDecision> = {}): ContexteDecision => {
    w.fils[filId] ??= filClient(filId);
    relectureF1(w, expedition);
    return contexte(filId, sortie('T2', { actions: ['F1'] }), { expeditions: [expedition], ...p });
  };

  it('ticket d\'abord (ligne tickets prevu avant l\'appel, n° et LogId gardés), puis e-mail T2 planifié, puis envoyé ; ni préfixe ni en-tête de test', async () => {
    const w = monde();
    await w.planifier(decisionF1(w, 'f1'));
    assert.deepEqual(w.appels, ['creerTicket', 'planifier'], 'le ticket précède la planification de l\'e-mail');
    assert.deepEqual(w.tickets.map((t) => [t.commande, t.codeAction, t.statut, t.ticketFuturlog, t.logId]), [['#15400', 'F1', 'cree', '106700', '9']]);
    const t = w.ticketsCrees[0]!;
    assert.deepEqual([t.commande, t.pieces], ['#15400', []]);
    assert.match(t.sujet, /^15400 - Où est le colis \?$/);
    assert.match(t.message, /^15400 - Où est le colis \? FAIRE UNE RECLAMATION, merci\./);
    assert.doesNotMatch(`${t.sujet}${t.message}`, /TEST|ne pas traiter/i);
    assert.equal(w.envois[0]!.codeMessage, 'T2');
    await w.ecriture.executerDus();
    assert.deepEqual([w.envois[0]!.statut, w.envoyes.length, w.envoyes[0]!.texte], ['envoye', 1, corpsDe('T2')]);
    assert.deepEqual(w.appels.filter((a) => a !== 'lireFil'), ['creerTicket', 'planifier', 'envoyer:T2']);
  });

  it('COLIS-IMMOBILE-1223 : un ticket ouvert par l\'équipe entre la décision et l\'appel : ni second ticket ni T2, l\'équipe est prévenue ; aucun, ou réglé depuis longtemps : le ticket part', async () => {
    for (const etat of ['ouvert', 'recent', 'inconnu'] as const) {
      const w = monde();
      w.depot.ticketsDeLaCommande = async (c) => (c === '#15400' ? etat : 'aucun');
      await w.planifier(decisionF1(w, 'f1'));
      assert.deepEqual([w.ticketsCrees.length, w.envois.length, w.ecriture.comptes[etat === 'inconnu' ? 'ticket_releve_non_lu' : 'ticket_futurlog_existant']], [0, 0, 1], etat);
    }
    for (const etat of ['aucun', 'ancien'] as const) {
      const w = monde();
      w.depot.ticketsDeLaCommande = async () => etat;
      await w.planifier(decisionF1(w, 'f1'));
      assert.deepEqual([w.ticketsCrees.length, w.envois[0]!.codeMessage], [1, 'T2'], etat);
    }
  });

  it('ticket ambigu (coupure, 5xx, réponse sans n°, erreur inconnue) : aucun e-mail, jamais de rejeu du ticket par une nouvelle décision', async () => {
    for (const erreur of [new ErreurFuturlog(0, 'coupé', 'ticket_ambigu'), new ErreurFuturlog(200, 'sans n°', 'ticket_ambigu', 12), new TypeError('imprévu')]) {
      const w = monde();
      w.surTicket.f = async () => {
        throw erreur;
      };
      await w.planifier(decisionF1(w, 'f1'));
      assert.deepEqual([w.tickets[0]!.statut, w.envois.length, w.ecriture.comptes.ticket_ambigu], ['ambigu', 0, 1], erreur.constructor.name);
      // Nouveau message du fil, nouvelle décision : le ticket ne repart jamais (issue inconnue), aucun e-mail non plus.
      await w.planifier(decisionF1(w, 'f1'));
      assert.deepEqual([w.ticketsCrees.length, w.envois.length, w.ecriture.comptes.ticket_deja_ligne], [1, 0, 1]);
    }
  });

  it('refus certain du ticket : aucun e-mail ; la décision suivante peut le reprendre (rien n\'a été créé) ; accès refusé : arrêt', async () => {
    const w = monde();
    w.surTicket.f = async () => {
      throw new ErreurFuturlog(200, 'refusé', 'E_UNKNOWN_ERROR', 5);
    };
    await w.planifier(decisionF1(w, 'f1'));
    assert.deepEqual([w.tickets[0]!.statut, w.tickets[0]!.logId, w.envois.length], ['echec', '5', 0]);
    w.surTicket.f = async () => ({ ticket: '106701', logId: 10 });
    await w.planifier(decisionF1(w, 'f1'));
    assert.deepEqual([w.tickets.length, w.tickets[0]!.statut, w.tickets[0]!.ticketFuturlog, w.envois.length], [1, 'cree', '106701', 1]);
    const v = monde();
    v.surTicket.f = async () => {
      throw new ErreurAuthFuturlog(401, 'clé refusée', 'HTTP_401');
    };
    await assert.rejects(v.planifier(decisionF1(v, 'f2')), ErreurAuthFuturlog);
    assert.deepEqual([v.tickets[0]!.statut, v.envois.length], ['echec', 0]);
  });

  it('ticket déjà créé pour la commande : pas de second ticket ni d\'e-mail ; pas de commande, réglages fermés, rendu impossible : aucun appel', async () => {
    const w = monde();
    await w.planifier(decisionF1(w, 'f1'));
    await w.planifier(decisionF1(w, 'f2'));
    assert.deepEqual([w.ticketsCrees.length, w.envois.length, w.ecriture.comptes.ticket_deja_ligne], [1, 1, 1]);
    const v = monde({ params: REGLAGES_OUVERTS.filter(([c]) => c !== 'envoi_actif') });
    await v.planifier(decisionF1(v, 'f1'));
    assert.deepEqual([v.ticketsCrees.length, v.tickets.length, v.envois.length, v.ecriture.comptes.ticket_reglages_fermes], [0, 0, 0, 1]);
    const x = monde();
    x.fils.f = filClient('f');
    await x.planifier(contexte('f', sortie('T2', { actions: ['F1'], diagnostic: diagnostic(null) }), { expeditions: [expedition] }));
    await x.planifier(contexte('f', sortie('T2', { actions: ['F1'] }), { expeditions: [] })); // commande sans colis lu : modèle sans suivi
    assert.deepEqual([x.ticketsCrees.length, x.envois.length], [0, 0]);
    assert.equal(x.ecriture.comptes.ticket_sans_commande, 1);
    assert.equal(x.ecriture.comptes.ticket_rendu_impossible, 1);
  });

  // L2-COUVERTURE-PARCOURS (suivi L5-F1-ETAT-CHANGE) : la relecture d'exécution du F1 (ouvrirTicket, code === 'F1') par la voie réelle planifier → ouvrirTicket.
  // Chaque refus : aucun appel creerTicket, aucune ligne tickets, aucun e-mail T2, une exception nommée ; la commande est relue d'abord, le suivi seulement si elle est saine.
  it('relecture F1 : commande annulée, remboursée, avec retour ou absente de Shopify, état Futurlog changé ou absent, lectures en échec : aucun ticket, exception nommée ; accès refusé : arrêt ; témoin sain', async () => {
    const motifsDe = (w: Monde): string[] => w.exceptions.map((e) => e.motif);
    const sansEcriture = (w: Monde): [number, number, number] => [w.ticketsCrees.length, w.tickets.length, w.envois.length];
    for (const [nom, faits, motif] of [
      ['annulée', { annulee: true }, 'ticket_commande_deja_traitee'],
      ['remboursée', { remboursement: true }, 'ticket_commande_deja_traitee'],
      ['retour', { retourExistant: true }, 'ticket_commande_deja_traitee'],
      ['absente de Shopify', null, 'ticket_commande_deja_traitee'],
      ['illisible', new Error('coupure'), 'ticket_commande_illisible'],
    ] as const) {
      const w = monde();
      const c = decisionF1(w, 'f1');
      if (faits === null) w.faitsShopify.delete('#15400');
      else w.faitsShopify.set('#15400', faits);
      await w.planifier(c);
      assert.deepEqual([sansEcriture(w), motifsDe(w), w.shopifyLus, w.suivisLus], [[0, 0, 0], [motif], ['#15400'], []], `commande ${nom} : le suivi n'est pas relu`);
      assert.ok(!w.appels.includes('creerTicket'), nom);
    }
    const decide = suiviDe([expedition])!;
    for (const [nom, suivi, motif] of [
      ['passé à 55', { ...decide, etats: [55, 55] }, 'ticket_etat_change'],
      ['sans l\'état du colis', { ...decide, etats: [40] }, 'ticket_etat_change'],
      ['absent de Futurlog', null, 'ticket_etat_change'],
      ['illisible', new ErreurFuturlog(503, 'indisponible', 'HTTP_503'), 'ticket_suivi_illisible'],
    ] as Array<[string, SuiviRelu | Error | null, string]>) {
      const w = monde();
      const c = decisionF1(w, 'f1');
      if (suivi === null) w.suivis.delete('#15400');
      else w.suivis.set('#15400', suivi);
      await w.planifier(c);
      assert.deepEqual([sansEcriture(w), motifsDe(w), w.shopifyLus, w.suivisLus], [[0, 0, 0], [motif], ['#15400'], ['#15400']], `suivi ${nom}`);
      assert.ok(!w.appels.includes('creerTicket'), nom);
    }
    // Accès refusé : l'erreur remonte (arrêt du passage), rien n'est créé.
    const a = monde();
    const ca = decisionF1(a, 'f1');
    a.faitsShopify.set('#15400', new ErreurAuthShopify(401, 'jeton refusé'));
    await assert.rejects(a.planifier(ca), ErreurAuthShopify);
    const b = monde();
    const cb = decisionF1(b, 'f1');
    b.suivis.set('#15400', new ErreurAuthFuturlog(401, 'clé refusée', 'HTTP_401'));
    await assert.rejects(b.planifier(cb), ErreurAuthFuturlog);
    assert.deepEqual([sansEcriture(a), sansEcriture(b)], [[0, 0, 0], [0, 0, 0]]);
    // Témoin : mêmes faits sains, le ticket part (la relecture ne bloque pas le cas nominal).
    const t = monde();
    await t.planifier(decisionF1(t, 'f1'));
    assert.deepEqual([t.shopifyLus, t.suivisLus, t.tickets.map((x) => x.statut), motifsDe(t)], [['#15400'], ['#15400'], ['cree'], []]);
  });

  it('F1 n\'est jamais ouvert hors mode envoi ni en rejeu', async () => {
    const w = monde();
    await w.ecriture.apresDecision(decisionF1(w, 'f1', { mode: 'brouillon' }));
    await w.ecriture.apresDecision(decisionF1(w, 'f2', { rejeu: true }));
    assert.deepEqual([w.ticketsCrees.length, w.tickets.length, w.envois.length], [0, 0, 0]);
  });
});

// --- Chemin réel : routeur, planification, exécution, puis reconnaissance de nos envois ---

describe('chemin réel : le vrai routeur décide, le planificateur planifie, l\'exécuteur envoie, le fil suivant n\'est pas HUMAIN', () => {
  it('T6 décidé par le routeur sur un livré non reçu sans n° : planifié, envoyé ; sa réponse dans le fil reconnaît notre envoi', async () => {
    const { executerPassage } = await import('./passage.ts');
    const { fusionnerObservation } = await import('../store/db.ts');
    const texte = 'Bonjour, indiqué livré mais je n\'ai rien reçu.';
    const w = monde({ maintenant: new Date('2026-11-10T10:00:00Z') });
    w.fils.client = { id: 'client', messages: [{ ...message({ id: 'c1', entetes: { 'message-id': '<c1@exemple.test>' } }), texte }] };
    const classe = async () => ({ ok: true as const, modele: 'faux', usage: { inputTokens: 1, outputTokens: 1, cacheCreationTokens: 0, cacheReadTokens: 0 }, sortie: {
      intention: 'livre_non_recu' as const, sousType: null, numero: null, langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false, signaux: [],
      articlesCites: [], passages: ['indiqué livré mais je n\'ai rien reçu'], raisonSociale: null } });
    const stockage = {
      etatDuFil: async () => null, ecrireEtat: async () => {}, compterEchec: async () => 1, numerosDuDemandeur: async () => [], autreCasSurCommande: async () => false,
      envoisDuFil: async (id: string) => resumerEnvoisDuFil(w.envois.filter((e) => e.filId === id && (ENVOIS_LUS as readonly string[]).includes(e.statut))
        .map((e) => ({ codeMessage: e.codeMessage, statut: e.statut, le: new Date('2026-11-10T10:00:00Z'), messageId: e.messageId, gmailMessageId: e.gmailMessageId }))),
      envoisRecents: async () => [], ticketF1: async () => ({ etat: null, ouvert: false }),
      observer: async (vues: { commande: string; etat: number; colise: boolean }[], i: Date) => new Map(vues.map((v) => [v.commande, { ancienne: null, nouvelle: fusionnerObservation(null, v, i) }])),
      enregistrer: async (d: { sortie: Sortie; filId: string; messageGmail: string }) => {
        decisionsReelles.push(d);
        return ++decisionId;
      },
    };
    const decisionsReelles: { sortie: Sortie; filId: string; messageGmail: string }[] = [];
    const sources = {
      listerFils: async () => [{ id: 'client', historyId: null }], lireFil: async (id: string) => w.fils[id]!, lireExpeditions: async () => [], commandeParNom: async () => null,
      commandesDuClient: async () => [], classifierA: classe, classifierB: classe,
    };
    const params = { boite: BOITE, maintenant: new Date('2026-11-10T10:00:00Z'), curseur: null, passageId: 7, passage: '11h' as const, versionRouteur: 'routeur-test', journal: () => {} };
    const bilan = await executerPassage(sources as never, stockage as never, {
      ...params, mode: 'envoi', modesFlux: { flux_1: 'ombre', flux_2: 'ombre', flux_3: 'ombre', flux_4: 'envoi', precision: 'ombre' },
      apresDecision: async (c) => {
        // décisions enregistrées dans la doublure : la ligne de décision existe pour la jointure de l'exécuteur
        await w.planifier(c);
      },
    });
    assert.equal(bilan.reussi, true);
    assert.deepEqual([decisionsReelles[0]!.sortie.route, decisionsReelles[0]!.sortie.codeMessage], ['modele_brow_x', 'T6']);
    assert.equal(w.envois.length, 1);
    assert.equal(w.envois[0]!.statut, 'planifie');
    await w.ecriture.executerDus();
    assert.deepEqual([w.envois[0]!.statut, w.envoyes[0]!.destinataire, w.envoyes[0]!.texte], ['envoye', CLIENTE, corpsDe('T6')]);
    // Notre T6 est dans le fil ; la cliente répond. Sans la reconnaissance de nos Message-ID, le fil serait HUMAIN.
    w.fils.client.messages.push(
      message({ id: 'notre-t6', de: BOITE, labelIds: ['SENT'], date: '2026-11-10T10:05:00Z', entetes: { 'message-id': w.envois[0]!.messageId } }),
      { ...message({ id: 'c2', date: '2026-11-10T10:30:00Z', entetes: { 'message-id': '<c2@exemple.test>' } }), texte: 'Bonjour, toujours rien : indiqué livré mais je n\'ai rien reçu.' },
    );
    const vus: ContexteDecision[] = [];
    await executerPassage(sources as never, stockage as never, { ...params, mode: 'ombre', apresDecision: async (c) => { vus.push(c); } });
    // Notre envoi n'est pas une reprise humaine (pas HUMAIN) ; le fil est AUTO avec T6 constaté, il n'est plus NOUVEAU (constat de revue 1).
    assert.deepEqual([vus[0]!.entree!.fil.etat, vus[0]!.entree!.fil.modeleDejaEnvoye, vus[0]!.entree!.fil.t6Envoye], ['AUTO', 'T6', true]);
    assert.notEqual(decisionsReelles.at(-1)!.sortie.motif, 'fil_humain');
    // Passage en mode envoi sur la réponse sans n° : le vrai routeur sort en exception, jamais un second modèle ni un envoi non replanifié.
    const avant = w.envois.length;
    const apres: ContexteDecision[] = [];
    await executerPassage(sources as never, stockage as never, { ...params, maintenant: new Date('2026-11-10T18:30:00Z'), passage: '19h30' as const, mode: 'envoi',
      modesFlux: { flux_1: 'ombre', flux_2: 'ombre', flux_3: 'ombre', flux_4: 'envoi', precision: 'ombre' },
      apresDecision: async (c) => { apres.push(c); await w.planifier(c); } });
    const s = decisionsReelles.at(-1)!.sortie;
    assert.deepEqual([s.route, s.motif, s.codeMessage], ['exception', 'reponse_apres_modele', null]);
    assert.deepEqual([w.envois.length - avant, w.envois[0]!.statut, w.ecriture.comptes.envoi_non_replanifie ?? 0, w.exceptions.length], [0, 'envoye', 0, 0]);
  });
});

// --- Issues non nominales : exception du fil au moment de l'issue (constats de revue 2, 3, 4, 6) ---

// Clé par épisode : le Message-ID de la ligne est neuf à chaque planification (une ligne reprise garde son id).
const exceptionDe = (w: Monde, l: { messageId: string }): ExceptionEnvoi | undefined => w.exceptions.find((e) => e.cle === `envoi:${l.messageId}`);

describe('issue non nominale : une exception du fil au moment même, jamais un silence', () => {
  it('annulation sans envoi : t1_apres_enlevement, destinataire refusé ou changé, prénom illisible, message introuvable, rendu refusé', async () => {
    const t1 = monde({ maintenant: PARIS_1631 });
    const a = await planifie(t1, 'a', 'T1');
    await t1.ecriture.executerDus();
    assert.deepEqual([a.statut, exceptionDe(t1, a)?.motif, exceptionDe(t1, a)?.filId, exceptionDe(t1, a)?.urgente], ['annule', 't1_apres_enlevement', 'a', false]);
    const noreply = monde();
    const b = await planifie(noreply, 'b', 'T6', { fil: filClient('b', [], { de: 'no-reply@exemple.test' }) });
    await noreply.ecriture.executerDus();
    assert.equal(exceptionDe(noreply, b)?.motif, 'envoi_annule_destinataire_refuse:destinataire_sans_reponse');
    const autre = monde();
    const c = await planifie(autre, 'c', 'T6', { fil: filClient('c', [], { de: 'autre@exemple.test' }) });
    await autre.ecriture.executerDus();
    assert.equal(exceptionDe(autre, c)?.motif, 'envoi_annule_destinataire_change');
    const sansPrenom = monde();
    const d = await planifie(sansPrenom, 'd', 'T3', { sortie: { prenom: 'Camille' } });
    await sansPrenom.ecriture.executerDus();
    assert.equal(exceptionDe(sansPrenom, d)?.motif, 'envoi_annule_prenom_illisible');
    const perdu = monde();
    const e = await planifie(perdu, 'e', 'T6');
    perdu.fils.e = { id: 'e', messages: [message({ id: 'autre-message' })] };
    await perdu.ecriture.executerDus();
    assert.equal(exceptionDe(perdu, e)?.motif, 'envoi_annule_message_introuvable');
    const rendu = monde();
    const f = await planifie(rendu, 'f', 'T6');
    Object.assign(f, { codeMessage: 'T7', transporteur: 'ENL_COL', colis: 1, commande: '#15400', route: 'flux_4' });
    await rendu.ecriture.executerDus();
    assert.match(exceptionDe(rendu, f)?.motif ?? '', /^envoi_annule_rendu:piece_refusee/);
    // Aucune de ces exceptions n'a de n° ni d'adresse : l'exception n'alimente ni R4 ni R11 f.
    for (const w of [t1, noreply, autre, sansPrenom, perdu, rendu]) assert.equal(w.exceptions.length, 1);
  });

  it('un nouveau message dans le fil annule sans exception : le message arrivé fait revoir le fil au passage suivant', async () => {
    const w = monde();
    const l = await planifie(w, 'f1');
    w.fils.f1!.messages.push(message({ id: 'f1-c2', date: '2026-11-10T09:00:00Z' }));
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, l.detail, w.exceptions.length], ['annule', 'nouveau_message', 0]);
  });

  it('refus certain (400) : exception envoi_refuse ; accès refusé (401) : l\'exception est écrite avant l\'arrêt', async () => {
    const w = monde();
    const l = await planifie(w, 'a');
    w.surEnvoi.f = async () => {
      throw new ErreurGmail(400, 'refus', 'invalidArgument');
    };
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, exceptionDe(w, l)?.motif, exceptionDe(w, l)?.urgente], ['echec', 'envoi_refuse', false]);
    const v = monde();
    const m = await planifie(v, 'b');
    v.surEnvoi.f = async () => {
      throw new ErreurGmail(401, 'refusé', 'authError');
    };
    await assert.rejects(v.ecriture.executerDus(), ErreurGmail);
    assert.deepEqual([m.statut, exceptionDe(v, m)?.motif], ['echec', 'envoi_refuse']);
  });

  it('issue ambiguë : exception ecriture_ambigue_jamais_de_renvoi ; processus coupé (prevu sans résultat) à la réconciliation : de même, une seule fois', async () => {
    const w = monde();
    const l = await planifie(w, 'a');
    w.surEnvoi.f = async () => {
      throw new TypeError('coupé');
    };
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, exceptionDe(w, l)?.motif, exceptionDe(w, l)?.regle], ['ambigu', 'ecriture_ambigue_jamais_de_renvoi', '§6 Gmail ambigu']);
    const v = monde();
    const p = await planifie(v, 'p');
    Object.assign(p, { statut: 'prevu' });
    v.fils.p = filClient('p');
    await v.ecriture.reconcilier();
    assert.deepEqual([p.statut, exceptionDe(v, p)?.motif, v.exceptions.length], ['ambigu', 'ecriture_ambigue_jamais_de_renvoi', 1]);
    await creerEcartExecution(v).reconcilier(); // ambigu non retrouvé : rien de nouveau
    assert.equal(v.exceptions.length, 1);
  });

  it('issue et exception dans la même transaction : l\'exception ne s\'écrit pas, la ligne reste prevu (jamais ambigu ou echec sans exception) ; la réconciliation la reprend', async () => {
    for (const [nom, panne] of [
      ['ambigu', () => { throw new TypeError('coupé'); }],
      ['refus sûr', () => { throw new ErreurGmail(400, 'refus', 'invalidArgument'); }],
    ] as const) {
      const w = monde();
      const l = await planifie(w, 'a');
      w.surEnvoi.f = async () => panne();
      const vraie = w.depot.exception;
      w.depot.exception = async () => { throw new Error('base coupée'); };
      await assert.rejects(w.ecriture.executerDus(), /base coupée/, nom);
      assert.equal(l.statut, 'prevu', `${nom} : sans exception, l'issue n'est pas écrite`);
      w.depot.exception = vraie;
      w.fils.a = filClient('a');
      await creerEcartExecution(w).reconcilier();
      // Le refus sûr aussi : rien ne prouve plus qu'il n'est pas parti, la ligne `prevu` est lue comme une intention sans résultat.
      assert.deepEqual([l.statut, exceptionDe(w, l)?.motif], ['ambigu', 'ecriture_ambigue_jamais_de_renvoi'], nom);
    }
  });

  it('exception par épisode : une ligne reprise (même id) puis annulée de nouveau garde la première exception', async () => {
    const w = monde();
    const l = await planifie(w, 'a', 'T6', { fil: filClient('a', [], { de: 'autre@exemple.test' }) });
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, l.detail], ['annule', 'destinataire_change']);
    const premiere = l.messageId;
    w.fils.a = filClient('a', [], { entetes: {} });
    await w.planifier(contexte('a', sortie('T6')));
    assert.notEqual(l.messageId, premiere);
    await creerEcartExecution(w).executerDus();
    assert.deepEqual([l.statut, l.detail], ['annule', 'message_id_client_absent']);
    assert.deepEqual(w.exceptions.map((e) => e.motif).sort(), ['envoi_annule_destinataire_change', 'envoi_annule_message_id_client_absent']);
    assert.equal(new Set(w.exceptions.map((e) => e.cle)).size, 2);
  });

  it('demandeur non haché à la décision (formulaire sans Reply-To) : le destinataire n\'est comparé à rien, l\'envoi est annulé (fermé par défaut) avec exception', async () => {
    const w = monde();
    w.fils.a = filClient('a', [], { de: 'autre@inconnu.test' });
    await w.planifier(contexte('a', sortie('T6'), { demandeurHache: null }));
    await w.ecriture.executerDus();
    const l = w.envois[0]!;
    assert.deepEqual([l.statut, l.detail, w.envoyes.length], ['annule', 'destinataire_non_verifie', 0]);
    assert.equal(exceptionDe(w, l)?.motif, 'envoi_annule_destinataire_non_verifie');
  });

  it('une ligne non replanifiée (déjà échouée, même fil et même modèle) : exception envoi_non_replanifie, rien n\'est envoyé', async () => {
    const w = monde();
    const l = await planifie(w, 'a');
    w.surEnvoi.f = async () => {
      throw new ErreurGmail(400, 'refus', 'invalidArgument');
    };
    await w.ecriture.executerDus();
    assert.equal(l.statut, 'echec');
    const nouvelle = contexte('a', sortie('T6'));
    await w.planifier(nouvelle);
    assert.deepEqual([w.ecriture.comptes.envoi_non_replanifie, w.envoyes.length], [1, 1]);
    const e = w.exceptions.find((x) => x.cle === `decision:${nouvelle.decisionId}`);
    assert.deepEqual([e?.motif, e?.filId, e?.regle], ['envoi_non_replanifie', 'a', 'C10']);
  });

  it('exception de décision : décision `exception` à la clé de la ligne, sans n° extrait ni code de message, urgente et demandeur repris', () => {
    const d = decisionException({ cle: 'envoi:12', filId: 'f', motif: 'envoi_refuse', regle: '§6', urgente: true, demandeurHache: 'h' }, 7, 'v1');
    const ligne = ligneDecision(d);
    assert.deepEqual(
      [ligne.route, ligne.routeAujourdhui, ligne.messageGmail, ligne.versionRouteur, ligne.passageId, ligne.filId, ligne.motif, ligne.urgente, ligne.demandeurHache],
      ['exception', 'exception', 'envoi:12', 'v1', 7, 'f', 'envoi_refuse', true, 'h'],
    );
    assert.deepEqual([ligne.numerosExtraits, ligne.numeroRetenu, ligne.codeMessage, ligne.actions], [[], null, null, []]);
  });
});

describe('dépôt réel : exception et report écrits par les vraies requêtes', () => {
  // Faux client : consigne les insertions et mises à jour. La transaction passe un client DISTINCT : ce qu'elle écrit est défait si elle
  // échoue ; ce qu'on écrit sur le client lui-même (hors transaction) va dans `directs` et n'est jamais défait (comme Postgres).
  function fauxDb(o: { insertEchoue?: unknown } = {}) {
    const ecrits: { table: unknown; valeurs: Record<string, unknown> }[] = [];
    const maj: Record<string, unknown>[] = [];
    const directs: unknown[] = [];
    const conflits: unknown[] = []; // tables dont l'insertion a posé onConflictDoNothing
    const client = (ecrire: (e: { table: unknown; valeurs: Record<string, unknown> } | Record<string, unknown>) => void) => ({
      insert: (table: unknown) => ({
        values: (valeurs: Record<string, unknown>) => {
          if (table === o.insertEchoue) throw new Error('base coupée');
          ecrire({ table, valeurs });
          const fin = { returning: async () => [{ id: 1 }] };
          return { onConflictDoNothing: async () => void conflits.push(table), onConflictDoUpdate: () => fin };
        },
      }),
      update: () => ({ set: (v: Record<string, unknown>) => {
        ecrire(v);
        return { where: () => ({ returning: async () => [{ reports: 2 }] }) };
      } }),
    });
    const tx = client((e) => ('table' in e ? ecrits.push(e as (typeof ecrits)[number]) : maj.push(e)));
    const direct = client((e) => void directs.push(e));
    // Une transaction qui échoue défait ses écritures (comme Postgres).
    const transaction = async (f: (t: typeof tx) => Promise<unknown>) => {
      const [e, m] = [ecrits.length, maj.length];
      try {
        return await f(tx);
      } catch (err) {
        ecrits.length = e;
        maj.length = m;
        throw err;
      }
    };
    return { db: { ...direct, transaction }, ecrits, maj, directs, conflits };
  }

  it('exception : une ligne decisions de route exception à la clé du fil, sans n° extrait, par enregistrerDecision', async () => {
    const f = fauxDb();
    await depotReel(f.db as never, 7, 'v1').exception({ cle: 'envoi:12', filId: 'f', motif: 'envoi_refuse', regle: '§6', urgente: false, demandeurHache: null });
    const decision = f.ecrits.find((e) => e.table === decisionsTable)!.valeurs;
    assert.deepEqual(
      [decision.messageGmail, decision.versionRouteur, decision.passageId, decision.filId, decision.route, decision.routeAujourdhui, decision.motif, decision.numerosExtraits],
      ['envoi:12', 'v1', 7, 'f', 'exception', 'exception', 'envoi_refuse', []],
    );
    assert.ok(f.ecrits.some((e) => e.table === filsTable), 'le fil existe avant la décision (clé étrangère)');
    assert.deepEqual(f.conflits, [filsTable], 'le fil existe déjà presque toujours : onConflictDoNothing, sinon la clé primaire lève');
  });

  it('issue et exception : une seule transaction ; si la décision `exception` échoue, l\'issue de la ligne est défaite', async () => {
    const e: ExceptionEnvoi = { cle: 'envoi:<x>', filId: 'f', motif: 'ecriture_ambigue_jamais_de_renvoi', regle: '§6', urgente: true, demandeurHache: null };
    const bon = fauxDb();
    await depotReel(bon.db as never, 7, 'v1').issueEtException(5, { statut: 'ambigu', detail: 'ambigu:x' }, e);
    assert.deepEqual([bon.maj.length, bon.maj[0]!.statut, bon.ecrits.some((x) => x.table === decisionsTable)], [1, 'ambigu', true]);
    assert.deepEqual(bon.directs, [], 'rien ne passe par le client hors transaction');
    const bonTicket = fauxDb();
    await depotReel(bonTicket.db as never, 7, 'v1').issueTicketEtException(3, { statut: 'ambigu' }, e);
    assert.deepEqual([bonTicket.maj.length, bonTicket.ecrits.some((x) => x.table === decisionsTable), bonTicket.directs], [1, true, []]);
    const bonAnnul = fauxDb();
    await depotReel(bonAnnul.db as never, 7, 'v1').annulerEtException(5, 'destinataire_change', e);
    assert.deepEqual([bonAnnul.maj.length, bonAnnul.maj[0]!.statut, bonAnnul.ecrits.some((x) => x.table === decisionsTable), bonAnnul.directs], [1, 'annule', true, []]);
    const annulEchoue = fauxDb({ insertEchoue: decisionsTable });
    await assert.rejects(depotReel(annulEchoue.db as never, 7, 'v1').annulerEtException(5, 'x', e), /base coupée/);
    assert.equal(annulEchoue.maj.length, 0, 'l\'annulation n\'est pas écrite sans son exception');
    const mauvais = fauxDb({ insertEchoue: decisionsTable });
    await assert.rejects(depotReel(mauvais.db as never, 7, 'v1').issueEtException(5, { statut: 'ambigu' }, e), /base coupée/);
    assert.equal(mauvais.maj.length, 0, 'l\'issue n\'est pas écrite sans son exception');
    const ticket = fauxDb({ insertEchoue: decisionsTable });
    await assert.rejects(depotReel(ticket.db as never, 7, 'v1').issueTicketEtException(3, { statut: 'ambigu' }, e), /base coupée/);
    assert.equal(ticket.maj.length, 0);
  });

  it('report : le nouveau compte de la ligne rendu par la requête, zéro si la ligne n\'est plus planifie', async () => {
    const f = fauxDb();
    assert.equal(await depotReel(f.db as never, 7, 'v1').reporter(5), 2);
  });
});

describe('tickets F1 sans e-mail : exception du fil, urgente si le ticket est peut-être ouvert', () => {
  const expedition = { numero: '#15400', etat: 'Expédiée', codeEtat: 40, lignesCommande: null, colis: [{ transporteur: 'CPR_STD', numeroSuivi: 'S1', urlSuivi: null, dateExpedition: '2026-11-03', etat: null, codeEtat: 40, lignes: null }] } as ExpeditionFuturlog;
  const decisionF1 = (w: Monde, filId: string): ContexteDecision => {
    w.fils[filId] ??= filClient(filId);
    relectureF1(w, expedition);
    return contexte(filId, sortie('T2', { actions: ['F1'] }), { expeditions: [expedition] });
  };

  it('ticket refusé : ticket_refuse ; ambigu : ecriture_futurlog_ambigue urgente ; déjà ligne : ticket_deja_ligne ; accès refusé : écrite avant l\'arrêt', async () => {
    const w = monde();
    w.surTicket.f = async () => {
      throw new ErreurFuturlog(200, 'refusé', 'E_UNKNOWN_ERROR', 5);
    };
    const dRefus = decisionF1(w, 'f1');
    await w.planifier(dRefus);
    assert.deepEqual(w.exceptions.map((e) => [e.cle, e.motif, e.urgente]), [[`ticket:1:${dRefus.decisionId}`, 'ticket_refuse', false]]);
    const v = monde();
    v.surTicket.f = async () => {
      throw new ErreurFuturlog(0, 'coupé', 'ticket_ambigu');
    };
    const dAmbigu = decisionF1(v, 'f1');
    await v.planifier(dAmbigu);
    assert.deepEqual(v.exceptions.map((e) => [e.cle, e.motif, e.urgente]), [[`ticket:1:${dAmbigu.decisionId}`, 'ecriture_futurlog_ambigue', true]]);
    const dejaDecision = decisionF1(v, 'f1');
    await v.planifier(dejaDecision);
    assert.deepEqual(v.exceptions.at(-1)!.motif, 'ticket_deja_ligne');
    assert.equal(v.exceptions.at(-1)!.cle, `decision:${dejaDecision.decisionId}`);
    const x = monde();
    x.surTicket.f = async () => {
      throw new ErreurAuthFuturlog(401, 'clé refusée', 'HTTP_401');
    };
    await assert.rejects(x.planifier(decisionF1(x, 'f2')), ErreurAuthFuturlog);
    assert.deepEqual(x.exceptions.map((e) => e.motif), ['ticket_refuse']);
  });

  it('ticket sans commande, rendu impossible ou réglages fermés : exception, jamais un silence', async () => {
    const x = monde();
    x.fils.f = filClient('f');
    await x.planifier(contexte('f', sortie('T2', { actions: ['F1'], diagnostic: diagnostic(null) }), { expeditions: [expedition] }));
    await x.planifier(contexte('f', sortie('T2', { actions: ['F1'] }), { expeditions: [] }));
    const v = monde({ params: REGLAGES_OUVERTS.filter(([c]) => c !== 'envoi_actif') });
    await v.planifier(decisionF1(v, 'f1'));
    assert.deepEqual(x.exceptions.map((e) => e.motif), ['ticket_sans_commande', 'ticket_rendu_impossible']);
    assert.deepEqual(v.exceptions.map((e) => e.motif), ['ticket_reglages_fermes']);
  });

  it('ticket créé puis e-mail T2 jamais parti (annulé : no-reply, nouveau message ; refus certain) : exception urgente « ticket ouvert, e-mail à faire »', async () => {
    const issues: [string, (w: Monde) => void][] = [
      ['no-reply', (w) => { w.fils.f1 = filClient('f1', [], { de: 'no-reply@exemple.test' }); }],
      ['nouveau message', (w) => { w.fils.f1!.messages.push(message({ id: 'f1-c2', date: '2026-11-10T09:00:00Z' })); }],
      ['refus 400', (w) => { w.surEnvoi.f = async () => { throw new ErreurGmail(400, 'refus', 'invalidArgument'); }; }],
    ];
    for (const [nom, panne] of issues) {
      const w = monde();
      await w.planifier(decisionF1(w, 'f1'));
      assert.equal(w.tickets[0]!.statut, 'cree', nom);
      panne(w);
      await w.ecriture.executerDus();
      assert.equal(w.envois[0]!.statut === 'envoye', false, nom);
      assert.deepEqual(w.exceptions.map((e) => [e.cle, e.motif, e.urgente]), [[`envoi:${w.envois[0]!.messageId}`, 'ticket_ouvert_email_a_faire', true]], nom);
    }
  });

  it('ticket créé puis e-mail T2 PEUT-ÊTRE parti (Gmail ambigu, ou processus coupé : prevu sans résultat) : jamais « e-mail à faire », exception urgente « ne pas renvoyer »', async () => {
    const w = monde();
    await w.planifier(decisionF1(w, 'f1'));
    w.surEnvoi.f = async () => { throw new TypeError('coupé'); };
    await w.ecriture.executerDus();
    assert.equal(w.envois[0]!.statut, 'ambigu');
    assert.deepEqual(w.exceptions.map((e) => [e.motif, e.urgente, e.regle]), [['ecriture_ambigue_jamais_de_renvoi', true, '§6 Gmail ambigu']]);
    assert.equal(w.ecriture.comptes.exception_envoi, 1);
    const v = monde();
    await v.planifier(decisionF1(v, 'f1'));
    Object.assign(v.envois[0]!, { statut: 'prevu' });
    const depuis: unknown[] = [];
    const issueEtException = v.depot.issueEtException;
    v.depot.issueEtException = (id, i, e, d) => (depuis.push(d), issueEtException(id, i, e, d));
    await v.ecriture.reconcilier();
    assert.equal(v.envois[0]!.statut, 'ambigu');
    assert.deepEqual(depuis, [['prevu']], 'la réconciliation n\'écrase que la ligne encore prevu');
    assert.equal(v.ecriture.comptes.exception_envoi, 1);
    assert.deepEqual(v.exceptions.map((e) => [e.motif, e.urgente]), [['ecriture_ambigue_jamais_de_renvoi', true]]);
  });

  it('ticket créé, puis la planification échoue en base (apresDecision) : exception urgente « e-mail à faire » écrite, l\'erreur remonte', async () => {
    const w = monde();
    w.depot.planifier = async () => { throw new Error('base coupée'); };
    const d = decisionF1(w, 'f1');
    await assert.rejects(w.planifier(d), /base coupée/);
    assert.equal(w.tickets[0]!.statut, 'cree');
    assert.deepEqual(w.exceptions.map((e) => [e.cle, e.motif, e.urgente, e.filId]), [[`ticket:1:${d.decisionId}`, 'ticket_ouvert_email_a_faire', true, 'f1']]);
  });

  it('ticket créé, puis son issue `cree` ne s\'écrit pas : exception urgente « e-mail à faire », l\'erreur remonte', async () => {
    const w = monde();
    const issue = w.depot.issueTicket;
    w.depot.issueTicket = async (id, i) => {
      if (i.statut === 'cree') throw new Error('base coupée');
      return issue(id, i);
    };
    const d = decisionF1(w, 'f1');
    await assert.rejects(w.planifier(d), /base coupée/);
    assert.deepEqual(w.exceptions.map((e) => [e.cle, e.motif, e.urgente]), [[`ticket:1:${d.decisionId}`, 'ticket_ouvert_email_a_faire', true]]);
  });

  it('décision d\'envoi sans ticket dont la planification échoue en base : exception non urgente, jamais un silence', async () => {
    const w = monde();
    w.fils.f = filClient('f');
    w.depot.planifier = async () => { throw new Error('base coupée'); };
    const d = contexte('f', sortie('T6'));
    await assert.rejects(w.planifier(d), /base coupée/);
    assert.deepEqual(w.exceptions.map((e) => [e.cle, e.motif, e.urgente, e.regle]), [[`decision:${d.decisionId}`, 'planification_en_echec', false, '§6']]);
  });

  it('accès Futurlog refusé : une seule exception (celle du ticket), pas une seconde de planification', async () => {
    const w = monde();
    w.surTicket.f = async () => { throw new ErreurAuthFuturlog(401, 'clé refusée', 'HTTP_401'); };
    await assert.rejects(w.planifier(decisionF1(w, 'f1')), ErreurAuthFuturlog);
    assert.equal(w.exceptions.length, 1);
  });

  it('ticket F1 créé mais la ligne T2 n\'est pas replanifiable (T2 déjà en echec sur le fil) : exception urgente « e-mail à faire », pas envoi_non_replanifie', async () => {
    const w = monde();
    w.fils.f1 = filClient('f1');
    await w.planifier(contexte('f1', sortie('T2')));
    w.surEnvoi.f = async () => { throw new ErreurGmail(400, 'refus', 'invalidArgument'); };
    await w.ecriture.executerDus();
    assert.equal(w.envois[0]!.statut, 'echec');
    w.exceptions.length = 0;
    const d = decisionF1(w, 'f1');
    await w.planifier(d);
    assert.equal(w.tickets[0]!.statut, 'cree');
    assert.deepEqual(w.exceptions.map((e) => [e.cle, e.motif, e.urgente]), [[`ticket:1:${d.decisionId}`, 'ticket_ouvert_email_a_faire', true]]);
  });

  it('ticket prevu d\'un passage coupé (appel Futurlog sans résultat) : réconciliation = ambigu et exception urgente ecriture_futurlog_ambigue, une seule fois', async () => {
    const w = monde();
    w.tickets.push({ id: 4, commande: '#15400', codeAction: 'F1', statut: 'prevu', detail: null, ticketFuturlog: null, logId: null, filId: 'f1', decisionId: 9 });
    await w.ecriture.reconcilier();
    assert.deepEqual([w.tickets[0]!.statut, w.tickets[0]!.detail, w.ecriture.comptes.ticket_prevu_sans_resultat], ['ambigu', 'intention_sans_resultat', 1]);
    assert.deepEqual(w.exceptions.map((e) => [e.cle, e.motif, e.urgente, e.filId]), [['ticket:4:9:reconcilie', 'ecriture_futurlog_ambigue', true, 'f1']]);
    await creerEcartExecution(w).reconcilier();
    assert.equal(w.exceptions.length, 1);
  });

  it('ticket prevu : si l\'exception ne s\'écrit pas, le ticket reste prevu (même transaction), repris au passage suivant', async () => {
    const w = monde();
    w.tickets.push({ id: 4, commande: '#15400', codeAction: 'F1', statut: 'prevu', detail: null, ticketFuturlog: null, logId: null, filId: 'f1', decisionId: 9 });
    const vraie = w.depot.exception;
    w.depot.exception = async () => { throw new Error('base coupée'); };
    await assert.rejects(w.ecriture.reconcilier(), /base coupée/);
    assert.equal(w.tickets[0]!.statut, 'prevu');
    w.depot.exception = vraie;
    await creerEcartExecution(w).reconcilier();
    assert.deepEqual([w.tickets[0]!.statut, w.exceptions.length], ['ambigu', 1]);
  });

  it('annulation d\'un envoi : l\'exception s\'écrit dans la même transaction que l\'annulation ; si elle échoue, la ligne reste planifie (reprise au passage suivant)', async () => {
    const w = monde();
    const l = await planifie(w, 'f1', 'T6', { fil: filClient('f1', [], { de: 'no-reply@exemple.test' }) });
    const vraie = w.depot.exception;
    w.depot.exception = async () => { throw new Error('base coupée'); };
    await assert.rejects(w.ecriture.executerDus(), /base coupée/);
    assert.deepEqual([l.statut, l.detail], ['planifie', null]);
    w.depot.exception = vraie;
    await creerEcartExecution(w).executerDus();
    assert.deepEqual([l.statut, w.exceptions.map((e) => [e.motif, e.regle])], ['annule', [['envoi_annule_destinataire_refuse:destinataire_sans_reponse', '§6']]]);
    assert.deepEqual([w.ecriture.comptes.envoi_annule, w.ecriture.comptes.exception_envoi], [undefined, undefined], 'les compteurs sont ceux du passage qui écrit (le premier a échoué)');
  });

  it('ticket F1 en échec : l\'issue du ticket s\'écrit avec son exception ; si l\'exception échoue, le ticket reste prevu (la réconciliation le reprend)', async () => {
    for (const [erreur, statut] of [[new ErreurFuturlog(0, 'coupé', 'ticket_ambigu'), 'ambigu'], [new ErreurFuturlog(200, 'refusé', 'E_UNKNOWN_ERROR', 5), 'echec']] as const) {
      const w = monde();
      w.surTicket.f = async () => { throw erreur; };
      w.depot.exception = async () => { throw new Error('base coupée'); };
      await assert.rejects(w.planifier(decisionF1(w, 'f1')), /base coupée/, statut);
      assert.equal(w.tickets[0]!.statut, 'prevu', `${statut} : issue non écrite sans son exception`);
    }
  });

  it('un ticket dont l\'issue `cree` ne s\'écrit pas puis repris par la réconciliation : deux exceptions, l\'urgente « e-mail à faire » n\'est pas écrasée', async () => {
    const w = monde();
    const issue = w.depot.issueTicket;
    w.depot.issueTicket = async (id, i) => {
      if (i.statut === 'cree') throw new Error('base coupée');
      return issue(id, i);
    };
    const d = decisionF1(w, 'f1');
    await assert.rejects(w.planifier(d), /base coupée/);
    await creerEcartExecution(w).reconcilier();
    assert.deepEqual(w.exceptions.map((e) => [e.cle, e.motif]), [[`ticket:1:${d.decisionId}`, 'ticket_ouvert_email_a_faire'], [`ticket:1:${d.decisionId}:reconcilie`, 'ecriture_futurlog_ambigue']]);
  });

  it('ticket `cree` sans ligne envois ni exception (processus coupé après l\'issue, avant la planification) : exception urgente au passage suivant, une seule fois', async () => {
    const w = monde();
    const planifier = w.depot.planifier;
    const exception = w.depot.exception;
    w.depot.planifier = async () => { throw new Error('base coupée'); };
    w.depot.exception = async () => { throw new Error('base coupée'); };
    const d = decisionF1(w, 'f1');
    await assert.rejects(w.planifier(d), /base coupée/);
    assert.deepEqual([w.tickets[0]!.statut, w.exceptions.length, w.ecriture.comptes.exception_non_ecrite], ['cree', 0, 1]);
    w.depot.planifier = planifier;
    w.depot.exception = exception; // la base répond de nouveau
    const suivant = creerEcartExecution(w);
    await suivant.reconcilier();
    assert.deepEqual(w.exceptions.map((e) => [e.cle, e.motif, e.urgente, e.filId]), [[`ticket:1:${d.decisionId}`, 'ticket_ouvert_email_a_faire', true, 'f1']]);
    assert.deepEqual([suivant.comptes.ticket_cree_sans_email, suivant.comptes.exception_envoi], [1, 1]);
    await creerEcartExecution(w).reconcilier();
    assert.equal(w.exceptions.length, 1, 'rien de plus au passage d\'après');
  });

  it('décision F1 sans demandeur haché : refusée à la planification, aucun ticket ouvert dehors, exception du fil', async () => {
    const w = monde();
    w.fils.f1 = filClient('f1');
    const d = contexte('f1', sortie('T2', { actions: ['F1'] }), { expeditions: [expedition], demandeurHache: null });
    await w.planifier(d);
    assert.deepEqual([w.ticketsCrees.length, w.tickets.length, w.envois.length], [0, 0, 0]);
    assert.deepEqual(w.exceptions.map((e) => [e.cle, e.motif, e.urgente]), [[`decision:${d.decisionId}`, 'demandeur_non_verifie', false]]);
    assert.equal(w.ecriture.comptes.envoi_non_planifie_demandeur, 1);
  });
});

describe('reports dus à C1 (2 au plus, puis annulation et exception) et ligne périmée', () => {
  const REPORTS = [
    ['envoi_actif', 'envoi_inactif', (w: Monde) => w.params.delete('envoi_actif')],
    ['mode du flux', 'mode_flux', (w: Monde) => w.params.set('mode_flux_4', 'brouillon')],
    ['disjoncteur', 'disjoncteur', (w: Monde) => w.params.set('disjoncteur_flux_4', 'ouvert')],
    ['interrupteur', 'interrupteur', (w: Monde) => w.params.set('interrupteur_arret', 'oui')],
  ] as const;

  it('chaque panne C1 : deux reports comptés sur la ligne, le troisième passage annule avec exception ; rouverts plus tard, rien ne part', async () => {
    for (const [nom, raison, panne] of REPORTS) {
      const w = monde();
      const l = await planifie(w, 'a'); // T6 : flux_4
      panne(w);
      for (let i = 1; i <= REPORTS_MAX; i++) {
        await creerEcartExecution(w).executerDus();
        assert.deepEqual([l.statut, l.reports, w.exceptions.length], ['planifie', i, 0], `${nom} : report ${i}`);
      }
      const dernier = creerEcartExecution(w);
      await dernier.executerDus();
      assert.deepEqual([l.statut, l.detail, exceptionDe(w, l)?.motif], ['annule', `reports_${raison}`, `envoi_annule_reports_${raison}`], nom);
      // Réglages rouverts : la ligne annulée ne part pas (c'est l'arriéré qui ne doit jamais repartir seul).
      w.params.clear();
      for (const [c, v] of REGLAGES_OUVERTS) w.params.set(c, v);
      await creerEcartExecution(w).executerDus();
      assert.equal(w.envoyes.length, 0, nom);
    }
  });

  it('deux exécutions dans le même passage (début, puis après les décisions) : un seul report par ligne', async () => {
    const w = monde();
    const l = await planifie(w, 'a');
    w.params.delete('envoi_actif');
    await w.ecriture.executerDus();
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, l.reports, w.exceptions.length], ['planifie', 1, 0]);
    // Sans la garde, la ligne à 1 report en prendrait un second dans le même passage puis serait annulée au suivant.
    const passage2 = creerEcartExecution(w);
    await passage2.executerDus();
    await passage2.executerDus();
    assert.deepEqual([l.statut, l.reports], ['planifie', 2]);
    await creerEcartExecution(w).executerDus();
    assert.equal(l.statut, 'annule');
  });

  it('C2 (fenêtre) et C14 (plafond) ne comptent aucun report : A0, sans compteur', async () => {
    const w = monde({ maintenant: PARIS_2045 });
    const l = await planifie(w, 'a');
    for (let i = 0; i < REPORTS_MAX + 2; i++) await creerEcartExecution(w).executerDus();
    assert.deepEqual([l.statut, l.reports, w.exceptions.length], ['planifie', 0, 0]);
    const v = monde({ plafond: 1 });
    await planifie(v, 'a');
    const b = await planifie(v, 'b');
    for (let i = 0; i < REPORTS_MAX + 2; i++) await creerEcartExecution(v).executerDus();
    assert.deepEqual([b.statut, b.reports], ['envoye', 0]);
  });

  it('replanification : une ligne annulée reprise par une nouvelle décision repart de zéro report', async () => {
    const w = monde();
    const l = await planifie(w, 'a');
    w.params.delete('envoi_actif');
    await w.ecriture.executerDus();
    assert.equal(l.reports, 1);
    Object.assign(l, { statut: 'annule' });
    w.params.set('envoi_actif', 'oui');
    await w.planifier(contexte('a', sortie('T6')));
    assert.deepEqual([l.statut, l.reports], ['planifie', 0]);
  });

  it(`ligne périmée : au plus ${ENVOI_PERIME_JOURS} jours après au_plus_tot ; au-delà, annulée avec exception (jamais un arriéré qui part des semaines plus tard)`, async () => {
    const echeance = '2026-11-10T10:00:00.000Z';
    const limite = Date.parse(echeance) + ENVOI_PERIME_JOURS * 86_400_000; // vendredi 13 novembre, 11 h Paris : dans la fenêtre
    const pile = monde({ maintenant: new Date(limite) });
    const ok = await planifie(pile, 'a', 'T6', { sortie: { envoiAuPlusTot: echeance } });
    await pile.ecriture.executerDus();
    assert.deepEqual([ok.statut, pile.envoyes.length], ['envoye', 1], 'à la limite exacte : encore valable');
    const apres = monde({ maintenant: new Date(limite + 60_000) });
    const vieux = await planifie(apres, 'a', 'T6', { sortie: { envoiAuPlusTot: echeance } });
    await apres.ecriture.executerDus();
    assert.deepEqual([vieux.statut, vieux.detail, apres.envoyes.length, exceptionDe(apres, vieux)?.motif], ['annule', 'envoi_perime', 0, 'envoi_annule_envoi_perime']);
    assert.equal(apres.appels.includes('lireFil'), false, 'périmée avant toute relecture du fil');
  });
});

describe('prénom : celui que le routeur a jugé sûr, jamais un autre relu à l\'envoi', () => {
  it('l\'empreinte (HMAC) du prénom de la décision est gardée, jamais le prénom ; un prénom relu différent annule avec exception', async () => {
    const w = monde();
    const l = await planifie(w, 'a', 'T3', { sortie: { prenom: ' Julie ' } });
    assert.equal(l.prenomHache, hmac('Julie'), 'normalisé par trim des deux côtés');
    assert.ok(!JSON.stringify(w.envois).includes('Julie'));
    w.prenoms.set('#15400', 'Boutique 12 @x'); // la fiche Shopify a changé entre la décision et l'envoi
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, l.detail, w.envoyes.length, exceptionDe(w, l)?.motif], ['annule', 'prenom_change', 0, 'envoi_annule_prenom_change']);
    const v = monde();
    const m = await planifie(v, 'b', 'T3', { sortie: { prenom: 'Julie' } });
    v.prenoms.set('#15400', 'Julie  ');
    await v.ecriture.executerDus();
    assert.deepEqual([m.statut, v.envoyes.length], ['envoye', 1]);
    assert.equal(v.envoyes[0]!.texte, corpsDe('T3', { prenom: 'Julie', numero_commande: '#15400' }));
    const sans = monde();
    const n = await planifie(sans, 'c', 'T6');
    assert.equal(n.prenomHache, null, 'sans prénom jugé sûr : aucune empreinte');
    // Un prénom attendu sans empreinte gardée (ligne d'avant la colonne) ne se vérifie pas : annulé, jamais envoyé sur parole.
    const ancien = monde();
    const o = await planifie(ancien, 'd', 'T3', { sortie: { prenom: 'Julie' } });
    ancien.prenoms.set('#15400', 'Julie');
    Object.assign(o, { prenomHache: null });
    await ancien.ecriture.executerDus();
    assert.deepEqual([o.statut, o.detail, ancien.envoyes.length], ['annule', 'prenom_change', 0]);
  });
});

// Un nouveau passage sur le même état : nouvel exécuteur (compteurs et plafond remis à zéro), mêmes dépôt et outils.
const creerEcartExecution = (w: Monde): Ecriture => w.suivant();

// --- Limite de débit de Gmail à l'envoi (Simon, 2026-11-11) : rien n'est parti, nouvel essai sûr ---

describe('envoi refusé par une limite de débit de Gmail : attente et nouvel essai, sinon la ligne reste planifie', () => {
  const limite = (statut: number, code: string, attenteMs: number | null = null): ErreurGmail => Object.assign(new ErreurGmail(statut, 'quota', code), { attenteMs });

  it('429 avec Retry-After : la ligne redevient planifie, attente du Retry-After, puis envoyée dans le même passage (aucun report, aucune exception)', async () => {
    const w = monde();
    const l = await planifie(w, 'a');
    w.surEnvoi.f = async (_d, n) => {
      if (n === 1) throw limite(429, 'rateLimitExceeded', 7000);
      assert.deepEqual([l.statut, l.reports, w.attentes], ['prevu', 0, [7000]], 'l\'intention est réécrite avant le nouvel appel, après l\'attente');
      return { id: 'g2', threadId: null };
    };
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, l.reports, w.envoyes.length, w.attentes, w.exceptions.length, l.gmailMessageId], ['envoye', 0, 2, [7000], 0, 'g2']);
    assert.equal(w.ecriture.comptes.envoi_quota_attente, 1);
    assert.equal(w.ecriture.comptes.envoi_echec, undefined);
  });

  it('sans Retry-After : l\'attente de quota de connectors/gmail.ts (réglable comme les réessais de lecture) ; 403 de débit : même traitement', async () => {
    const { reessais } = await import('../connectors/gmail.ts');
    const avant = reessais.attenteQuotaMs;
    reessais.attenteQuotaMs = 4321;
    try {
      const w = monde();
      const l = await planifie(w, 'a');
      w.surEnvoi.f = async (_d, n) => {
        if (n === 1) throw limite(403, 'userRateLimitExceeded');
        return { id: 'g2', threadId: null };
      };
      await w.ecriture.executerDus();
      assert.deepEqual([l.statut, w.attentes], ['envoye', [4321]]);
    } finally {
      reessais.attenteQuotaMs = avant;
    }
  });

  it('chemin réel du connecteur : un 429 de Google porte son Retry-After jusqu\'à l\'attente, le nouvel essai est un second POST', async () => {
    const w = monde();
    const posts: number[] = [];
    const fetch = (async () => {
      posts.push(posts.length + 1);
      return posts.length === 1
        ? new Response(JSON.stringify({ error: { errors: [{ reason: 'rateLimitExceeded' }] } }), { status: 429, headers: { 'retry-after': '3' } })
        : new Response(JSON.stringify({ id: 'gx', threadId: 'a' }), { status: 200 });
    }) as unknown as typeof globalThis.fetch;
    w.surEnvoi.f = (d) => envoyerMessage({ token: 't', boite: BOITE, fetch }, d);
    const l = await planifie(w, 'a');
    await w.ecriture.executerDus();
    assert.deepEqual([posts.length, w.attentes, l.statut, l.gmailMessageId], [2, [3000], 'envoye', 'gx']);
  });

  it('toujours refusé après 2 nouveaux essais : le passage coupe ses envois, la ligne et les suivantes restent planifie (ni echec, ni report, ni exception) ; passage suivant : les plus anciennes d\'abord', async () => {
    const w = monde();
    const a = await planifie(w, 'a', 'T6', { sortie: { envoiAuPlusTot: '2026-11-10T09:00:00.000Z' } });
    const b = await planifie(w, 'b', 'T6', { sortie: { envoiAuPlusTot: '2026-11-10T09:30:00.000Z' } });
    w.surEnvoi.f = async () => {
      throw limite(429, 'rateLimitExceeded', 1000);
    };
    await w.ecriture.executerDus();
    await w.ecriture.executerDus(); // le second appel du passage ne retente rien
    assert.deepEqual([a.statut, b.statut, a.reports, b.reports, w.envoyes.map((d) => d.filId), w.attentes, w.exceptions.length], ['planifie', 'planifie', 0, 0, ['a', 'a', 'a'], [1000, 1000], 0]);
    assert.equal(w.ecriture.comptes.envoi_quota_epuise, 1);
    assert.equal(w.ecriture.comptes.envoi_plafond_atteint, undefined);
    // Passage suivant : exécuteur neuf, Gmail répond : a (la plus ancienne) puis b.
    w.surEnvoi.f = async (_d, n) => ({ id: `g${n}`, threadId: null });
    await w.suivant().executerDus();
    assert.deepEqual([a.statut, b.statut, w.envoyes.slice(3).map((d) => d.filId)], ['envoye', 'envoye', ['a', 'b']]);
  });

  it('limite d\'envoi quotidienne (dailyLimitExceeded, 403) : aucune attente, aucun autre essai, passage coupé, la ligne reste planifie, aucune exception', async () => {
    const w = monde();
    const a = await planifie(w, 'a');
    const b = await planifie(w, 'b');
    w.surEnvoi.f = async () => {
      throw limite(403, 'dailyLimitExceeded');
    };
    await w.ecriture.executerDus();
    assert.deepEqual([a.statut, b.statut, w.envoyes.length, w.attentes, w.exceptions.length], ['planifie', 'planifie', 1, [], 0]);
    assert.equal(w.ecriture.comptes.envoi_quota_journalier, 1);
  });

  it('la fenêtre et les réglages sont relus à chaque essai : la fenêtre se ferme pendant l\'attente, la ligne reste planifie sans nouvel appel', async () => {
    const w = monde();
    const l = await planifie(w, 'a');
    w.horloge.suite = [PARIS_11H, PARIS_11H, PARIS_2045]; // dus, 1er essai, 2e essai après l'attente
    w.surEnvoi.f = async () => {
      throw limite(429, 'rateLimitExceeded', 1000);
    };
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, w.envoyes.length, w.ecriture.comptes.envoi_report_fenetre], ['planifie', 1, 1]);
  });

  it('le fil est relu après l\'attente : un message du client arrivé pendant l\'attente annule le nouvel essai (nouveau_message), rien de plus n\'est envoyé', async () => {
    const w = monde();
    const l = await planifie(w, 'a');
    w.surEnvoi.f = async () => {
      w.fils.a = filClient('a', [message({ id: 'a-c2', date: '2026-11-10T09:20:00Z' })]); // le client écrit pendant l'attente
      throw limite(429, 'rateLimitExceeded', 1000);
    };
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, l.detail, w.envoyes.length, w.attentes], ['annule', 'nouveau_message', 1, [1000]]);
  });

  it('les réglages sont relus à chaque essai : l\'envoi coupé pendant l\'attente n\'est pas retenté (report C1, la ligne reste planifie)', async () => {
    const w = monde();
    const l = await planifie(w, 'a');
    w.surEnvoi.f = async () => {
      w.params.set('envoi_actif', 'non'); // coupé entre le refus et le nouvel essai
      throw limite(429, 'rateLimitExceeded', 1000);
    };
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, l.reports, w.envoyes.length, w.ecriture.comptes.envoi_report_envoi_inactif], ['planifie', 1, 1, 1]);
  });

  it('le budget d\'attente vaut pour le passage, pas pour chaque ligne : 5 lignes, un refus sur deux, REESSAIS_ENVOI_MAX attentes au plus, puis le passage coupe', async () => {
    const { REESSAIS_ENVOI_MAX } = await import('./actions.ts');
    const w = monde();
    const lignes = [];
    for (const f of ['a', 'b', 'c', 'd', 'e']) lignes.push(await planifie(w, f));
    let n = 0;
    w.surEnvoi.f = async () => {
      if (n++ % 2 === 0) throw limite(429, 'rateLimitExceeded'); // jamais de Retry-After : 61 s par attente
      return { id: `g${n}`, threadId: null };
    };
    await w.ecriture.executerDus();
    assert.equal(w.attentes.length, REESSAIS_ENVOI_MAX, 'au plus REESSAIS_ENVOI_MAX attentes dans tout le passage');
    assert.deepEqual(lignes.map((l) => l.statut), ['envoye', 'envoye', 'planifie', 'planifie', 'planifie']);
    assert.equal(w.ecriture.comptes.envoi_quota_epuise, 1);
    assert.deepEqual([w.exceptions.length, lignes.map((l) => l.reports)], [0, [0, 0, 0, 0, 0]]);
  });

  it('429 dont le Retry-After dépasse l\'attente de quota (limite d\'envoi quotidienne de Google, reprise à l\'heure) : aucune attente, passage coupé, lignes planifie', async () => {
    const w = monde();
    const a = await planifie(w, 'a');
    const b = await planifie(w, 'b');
    const fetch = (async () => new Response(JSON.stringify({ error: { errors: [{ reason: 'rateLimitExceeded' }] } }), { status: 429, headers: { 'retry-after': '3600' } })) as unknown as typeof globalThis.fetch;
    w.surEnvoi.f = (d) => envoyerMessage({ token: 't', boite: BOITE, fetch }, d);
    await w.ecriture.executerDus();
    assert.deepEqual([a.statut, b.statut, w.attentes, w.envoyes.length, w.exceptions.length], ['planifie', 'planifie', [], 1, 0]);
    assert.equal(w.ecriture.comptes.envoi_quota_journalier, 1);
  });

  it('quotaExceeded sans « daily » (429 ou 403) : traité comme la limite quotidienne, aucune attente, passage coupé, ligne planifie', async () => {
    for (const statut of [429, 403]) {
      const w = monde();
      const a = await planifie(w, 'a');
      w.surEnvoi.f = async () => {
        throw limite(statut, 'quotaExceeded');
      };
      await w.ecriture.executerDus();
      assert.deepEqual([a.statut, w.attentes, w.envoyes.length, w.exceptions.length], ['planifie', [], 1, 0], String(statut));
      assert.equal(w.ecriture.comptes.envoi_quota_journalier, 1);
    }
  });

  it('chaque réglage est relu après l\'attente : arrêt, disjoncteur ouvert, flux repassé en ombre, T1 après 16 h 30 : aucun second envoi, la ligne reste planifie (ou t1_apres_enlevement)', async () => {
    const cas: [string, (w: Monde) => void, CodeMessage][] = [
      ['arret', (w) => w.params.set('interrupteur_arret', 'oui'), 'T6'],
      ['disjoncteur', (w) => w.params.set(`disjoncteur_${FLUX_DU_CODE.T6}`, 'ouvert'), 'T6'],
      ['mode flux', (w) => w.params.set(`mode_${FLUX_DU_CODE.T6}`, 'ombre'), 'T6'],
    ];
    for (const [nom, bascule, code] of cas) {
      const w = monde();
      const l = await planifie(w, 'a', code);
      w.surEnvoi.f = async () => {
        bascule(w);
        throw limite(429, 'rateLimitExceeded', 1000);
      };
      await w.ecriture.executerDus();
      assert.deepEqual([l.statut, w.envoyes.length], ['planifie', 1], nom);
    }
    const w = monde();
    const t1 = await planifie(w, 'a', 'T1', { sortie: { envoiAuPlusTot: AU_PLUS_TOT } });
    w.horloge.suite = [PARIS_11H, PARIS_11H, PARIS_1631]; // dus, 1er essai, 2e essai après l'attente : après 16 h 30
    w.surEnvoi.f = async () => {
      throw limite(429, 'rateLimitExceeded', 1000);
    };
    await w.ecriture.executerDus();
    assert.deepEqual([t1.statut, t1.detail, w.envoyes.length], ['annule', 't1_apres_enlevement', 1]);
  });

  it('un refus 400 reste un échec : echec, exception envoi_refuse, aucune attente (le comportement des autres refus est inchangé)', async () => {
    const w = monde();
    const l = await planifie(w, 'a');
    w.surEnvoi.f = async () => {
      throw limite(400, 'invalidArgument');
    };
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, w.attentes, exceptionDe(w, l)?.motif], ['echec', [], 'envoi_refuse']);
  });
});

// --- Fil qui bouge entre la décision et l'envoi : mêmes filtres qu'à l'analyse du fil ---

describe('fil relu à l\'envoi : réponse automatique et nos messages ne comptent pas, un rebond annule avec exception, un vrai message annule sans exception', () => {
  it('réponse automatique du client arrivée après la décision : l\'envoi part', async () => {
    const w = monde();
    const auto = message({ id: 'f1-auto', date: '2026-11-10T09:00:00Z', entetes: { 'message-id': '<auto@exemple.test>', 'auto-submitted': 'auto-replied' } });
    const l = await planifie(w, 'f1', 'T6', { fil: filClient('f1', [auto]) });
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, w.envoyes.length, w.exceptions.length], ['envoye', 1, 0]);
  });

  it('rebond arrivé après la décision (même avec Auto-Submitted, comme un vrai rapport d\'échec) : annulé, exception envoi_annule_rebond', async () => {
    const w = monde();
    const rebond = message({ id: 'f1-nd', de: 'mailer-daemon@googlemail.com', date: '2026-11-10T09:00:00Z', objet: 'Delivery Status Notification (Failure)', entetes: { 'message-id': '<nd@exemple.test>', 'auto-submitted': 'auto-replied' } });
    const l = await planifie(w, 'f1', 'T6', { fil: filClient('f1', [rebond]) });
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, l.detail, w.envoyes.length], ['annule', 'rebond', 0]);
    assert.deepEqual([exceptionDe(w, l)?.motif, exceptionDe(w, l)?.filId], ['envoi_annule_rebond', 'f1']);
  });

  // Directive de Simon (2026-11-23) : un message AUTOMATIQUE de notre côté (en-tête de réponse automatique, jobs/entree.ts estAccuseAutomatique) n'est pas
  // une réponse de l'équipe ; analyserFil ne gèle plus le fil, l'envoi ne l'annule plus (avant : annulé comme un message d'équipe).
  it('message automatique d\'un collègue de l\'équipe (absence, label SENT ou adresse Brow.X) : pas une réponse de l\'équipe, l\'envoi part', async () => {
    for (const plus of [
      message({ id: 'f1-abs', de: 'collegue@boite.test', labelIds: ['SENT'], entetes: { 'message-id': '<abs@boite.test>', 'auto-submitted': 'auto-replied' } }),
      message({ id: 'f1-abs2', de: BOITE, entetes: { 'message-id': '<abs2@boite.test>', 'auto-submitted': 'auto-replied' } }),
    ]) {
      const w = monde();
      const l = await planifie(w, 'f1', 'T6', { fil: filClient('f1', [plus]) });
      await w.ecriture.executerDus();
      assert.deepEqual([l.statut, w.envoyes.length], ['envoye', 1], plus.id);
    }
  });

  it('label SENT seul (alias hors domaine de la boîte) avec Auto-Submitted : automatique de notre côté, l\'envoi part ; sans l\'en-tête, annulé', async () => {
    const w = monde();
    const plus = message({ id: 'f1-alias', de: 'alias@autre-domaine.test', labelIds: ['SENT'], entetes: { 'message-id': '<alias@autre-domaine.test>', 'auto-submitted': 'auto-replied' } });
    const l = await planifie(w, 'f1', 'T6', { fil: filClient('f1', [plus]) });
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, w.envoyes.length, w.exceptions.length], ['envoye', 1, 0]);
    const v = monde();
    const humain = message({ id: 'f1-alias', de: 'alias@autre-domaine.test', labelIds: ['SENT'], entetes: { 'message-id': '<alias@autre-domaine.test>' } });
    const m = await planifie(v, 'f1', 'T6', { fil: filClient('f1', [humain]) });
    await v.ecriture.executerDus();
    assert.deepEqual([m.statut, m.detail, v.envoyes.length, v.exceptions.length], ['annule', 'nouveau_message', 0, 0]);
  });

  it('notification d\'un transporteur (no-reply, sans Auto-Submitted) arrivée après la décision : même filtre qu\'analyserFil, elle ne compte pas, l\'envoi part', async () => {
    const w = monde();
    const notif = message({ id: 'f1-notif', de: 'no-reply@colisprive.com', date: '2026-11-10T09:00:00Z', objet: 'Votre colis arrive', entetes: { 'message-id': '<notif@colisprive.com>' } });
    const l = await planifie(w, 'f1', 'T6', { fil: filClient('f1', [notif]) });
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, w.envoyes.length, w.exceptions.length], ['envoye', 1, 0]);
  });

  it('un vrai message du client avec un rebond : annulé sans exception (le fil est relu au passage suivant) ; une réponse automatique seule ne l\'annule pas', async () => {
    const w = monde();
    const rebond = message({ id: 'f1-nd', de: 'mailer-daemon@googlemail.com', date: '2026-11-10T08:30:00Z', objet: 'Delivery Status Notification (Failure)' });
    const l = await planifie(w, 'f1', 'T6', { fil: filClient('f1', [rebond, message({ id: 'f1-c2', date: '2026-11-10T09:00:00Z' })]) });
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, l.detail, w.exceptions.length], ['annule', 'nouveau_message', 0]);
  });
});

// --- Décision d'envoi sans ligne ni exception (E) ---

describe('planification : une erreur avant la ligne laisse toujours une exception, puis l\'erreur d\'origine remonte', () => {
  const expedition = { numero: '#15400', etat: 'Expédiée', codeEtat: 40, lignesCommande: null, colis: [{ transporteur: 'CPR_STD', numeroSuivi: 'S1', urlSuivi: null, dateExpedition: '2026-11-03', etat: null, codeEtat: 40, lignes: null }] } as ExpeditionFuturlog;
  const decisionF1 = (w: Monde, filId: string): ContexteDecision => {
    w.fils[filId] ??= filClient(filId);
    relectureF1(w, expedition);
    return contexte(filId, sortie('T2', { actions: ['F1'] }), { expeditions: [expedition] });
  };

  it('P1 : les réglages ne se lisent pas (ouvrirTicketF1) : exception decision:<id> non urgente, aucun ticket, aucune ligne, l\'erreur remonte', async () => {
    const w = monde();
    w.depot.reglages = async () => {
      throw new Error('base coupée');
    };
    const d = decisionF1(w, 'f1');
    await assert.rejects(w.planifier(d), /base coupée/);
    assert.deepEqual([w.tickets.length, w.envois.length, w.ticketsCrees.length], [0, 0, 0]);
    assert.deepEqual(w.exceptions.map((e) => [e.cle, e.filId, e.motif, e.urgente, e.demandeurHache]), [[`decision:${d.decisionId}`, 'f1', 'planification_en_echec', false, hacherDemandeur(CLIENTE)]]);
  });

  it('P2 : la réservation du ticket échoue : exception decision:<id>, aucun appel Futurlog, l\'erreur remonte', async () => {
    const w = monde();
    w.depot.reserverTicket = async () => {
      throw new Error('base coupée');
    };
    const d = decisionF1(w, 'f1');
    await assert.rejects(w.planifier(d), /base coupée/);
    assert.deepEqual([w.ticketsCrees.length, w.envois.length], [0, 0]);
    assert.deepEqual(w.exceptions.map((e) => [e.cle, e.motif]), [[`decision:${d.decisionId}`, 'planification_en_echec']]);
  });

  it('erreur inattendue avant la ligne sur un envoi sans F1 : même exception ; si l\'écriture de l\'exception échoue, seul le compte reste et l\'erreur d\'origine remonte', async () => {
    const w = monde();
    w.depot.planifier = async () => {
      throw new Error('base coupée');
    };
    w.fils.a = filClient('a');
    const d = contexte('a', sortie('T6'));
    await assert.rejects(w.planifier(d), /base coupée/);
    assert.deepEqual(w.exceptions.map((e) => [e.cle, e.motif]), [[`decision:${d.decisionId}`, 'planification_en_echec']], 'une seule exception : celle de planifier, pas une seconde de la couche extérieure');
    const v = monde();
    v.depot.planifier = async () => {
      throw new Error('base coupée');
    };
    v.depot.exception = async () => {
      throw new Error('exception impossible');
    };
    v.fils.a = filClient('a');
    await assert.rejects(v.planifier(contexte('a', sortie('T6'))), /base coupée/);
    assert.equal(v.ecriture.comptes.exception_non_ecrite, 1);
  });

  it('rendu impossible dès la décision : jamais planifié, mais plus jamais un silence (exception envoi_non_planifie_rendu)', async () => {
    const w = monde();
    w.fils.f = filClient('f');
    const d = contexte('f', sortie('T3', { diagnostic: diagnostic(null) }));
    await w.planifier(d);
    assert.deepEqual([w.envois.length, w.exceptions.map((e) => [e.cle, e.motif, e.demandeurHache])], [0, [[`decision:${d.decisionId}`, 'envoi_non_planifie_rendu', hacherDemandeur(CLIENTE)]]]);
  });
});

describe('réconciliation : une décision d\'envoi effectif sans ligne ni exception (processus tué avant la planification) reçoit son exception', () => {
  it('flux encore en envoi : exception decision:<id> (une seule fois, la décision sort de la requête) ; flux sorti de l\'envoi, route sans flux : rien', async () => {
    const w = monde();
    w.sansLigne = [
      { id: 41, filId: 'a', route: 'modele_brow_x', codeMessage: 'T6', demandeurHache: 'h' },
      { id: 42, filId: 'b', route: 'flux_2', codeMessage: 'T3', demandeurHache: null },
      { id: 43, filId: 'c', route: 'exception', codeMessage: null, demandeurHache: null },
    ];
    w.params.set('mode_flux_2', 'brouillon'); // T3 : flux 2 sorti de l'envoi depuis la décision
    const premiere = w.suivant();
    await premiere.reconcilier();
    assert.deepEqual(w.exceptions.map((e) => [e.cle, e.filId, e.motif, e.urgente, e.demandeurHache]), [['decision:41', 'a', 'planification_interrompue', false, 'h']]);
    assert.equal(premiere.comptes.decision_sans_ligne, 1);
    const encore = w.suivant();
    await encore.reconcilier();
    assert.equal(w.exceptions.length, 1, 'une fois l\'exception écrite, la décision n\'est plus remontée');
    assert.equal(encore.comptes.decision_sans_ligne, undefined);
  });
});

// --- Lot 3 (2026-11-16) : T10, T11, T12 ouverts ; suivi Futurlog relu à l'exécution (jobs/actions.ts, executerUn) ---
// La base ne garde pas le lien de suivi : il est relu, avec l'état, juste avant le rendu. Données synthétiques (n°, lien et adresses fictifs).
const COMMANDE = '#15400';
const LIEN_SUIVI = 'https://www.chronopost.fr/tracking-no-cms/suivi-page?listeNumerosLT=SUIVI0001';
const EXPEDIE_LE = '2026-11-10'; // ShippingDate du jour (mardi 10) : mouvement récent pour T11 à l'heure du monde
const COLIS_SUIVI = [{ numeroSuivi: 'SUIVI0001', url: LIEN_SUIVI, dateExpedition: EXPEDIE_LE as string | null }];
const CREEE_LE = '2026-11-10T07:00:00Z'; // création Shopify du jour : T10 permis à l'heure du monde (garde d'âge relue)
type CodeSuivi = 'T10' | 'T11' | 'T12';
const SUIVI_CONFORME: Record<CodeSuivi, { etats: number[]; colise: boolean; colis: typeof COLIS_SUIVI }> = {
  T10: { etats: [25], colise: false, colis: [] },
  T11: { etats: [40, 40], colise: false, colis: COLIS_SUIVI },
  T12: { etats: [70, 70], colise: false, colis: COLIS_SUIVI },
};

// Décision planifiée par le vrai planificateur (rendu essayé dès la décision, lien de la commande lue dans le passage) ; suivi relu conforme.
async function planifieSuivi(w: Monde, filId: string, code: CodeSuivi): Promise<LigneTest> {
  w.fils[filId] = filClient(filId);
  w.suivis.set(COMMANDE, SUIVI_CONFORME[code]);
  w.creations.set(COMMANDE, CREEE_LE);
  const commande = { carrierCode: 'CHR_STD', etatsColis: SUIVI_CONFORME[code].etats.slice(1), colisSuivi: code === 'T10' ? [] : COLIS_SUIVI };
  await w.planifier(contexte(filId, sortie(code, { diagnostic: diagnostic(COMMANDE) }), { commande: commande as unknown as ContexteDecision['commande'] }));
  const l = w.envois.find((e) => e.filId === filId && e.codeMessage === code);
  assert.ok(l, `${code} planifié`);
  return l;
}

describe('T10, T11, T12 à l\'exécution : suivi relu, lien passé au rendu', () => {
  for (const code of ['T11', 'T12', 'T10'] as const) {
    it(`${code} : envoyé, lien conforme relu dans le corps, signature ✨ (rouge avant : rendu:variable_manquante:lien_suivi)`, async () => {
      const w = monde();
      const l = await planifieSuivi(w, 'f', code);
      await w.ecriture.executerDus();
      assert.deepEqual([l.statut, l.detail, w.envoyes.length], ['envoye', null, 1]);
      const texte = w.envoyes[0]!.texte;
      assert.equal(texte, corpsDe(code, { numero_commande: COMMANDE, lien_suivi: code === 'T10' ? null : LIEN_SUIVI }));
      if (code !== 'T10') assert.ok(texte.includes(LIEN_SUIVI), 'lien relu dans le corps');
      assert.match(texte, /L’équipe Brow\.X Professionnel ✨/);
      assert.deepEqual(w.suivisLus, [COMMANDE], 'suivi relu une fois, sur la commande de la ligne');
    });
  }

  const annulee = async (code: CodeSuivi, relu: Awaited<ReturnType<OutilsEcriture['suivi']>>, detail: string): Promise<void> => {
    const w = monde();
    const l = await planifieSuivi(w, 'f', code);
    w.suivis.set(COMMANDE, relu);
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, l.detail, w.envoyes.length], ['annule', detail, 0], `${code} ${JSON.stringify(relu)}`);
    assert.equal(exceptionDe(w, l)?.motif, `envoi_annule_${detail}`);
  };

  it('état changé entre décision et envoi : annulé avec exception etat_change (mutant : contrôle d\'état retiré)', async () => {
    await annulee('T12', { ...SUIVI_CONFORME.T12, etats: [90, 90] }, 'etat_change'); // colis livré depuis
    await annulee('T12', { ...SUIVI_CONFORME.T12, etats: [70, 70, 90] }, 'etat_change'); // un colis sur deux livré
    await annulee('T10', { etats: [40, 40], colise: false, colis: COLIS_SUIVI }, 'etat_change'); // déjà expédiée
    await annulee('T10', { etats: [30, 30], colise: true, colis: COLIS_SUIVI }, 'etat_change'); // colisée : A2, pas T10
    await annulee('T11', { ...SUIVI_CONFORME.T11, etats: [90, 90] }, 'etat_change');
    await annulee('T11', { ...SUIVI_CONFORME.T11, etats: [25] }, 'etat_change'); // revenue en préparation (incohérence)
  });

  // Moteur partout (2026-11-23), disjoncteur du moteur : un choix du moteur (T11 après une garde levée) contredit par la relecture coupe tout envoi du
  // moteur (`moteur_envoi` en ombre) ; la ligne suivante du moteur est annulée `moteur_coupe`. Une ligne du routeur annulée ne coupe rien.
  it('disjoncteur du moteur : T11 du moteur annulé etat_change, moteur_envoi passe en ombre, la ligne moteur suivante annulée moteur_coupe (mutant : disjoncteur retiré)', async () => {
    const w = monde({ params: MOTEUR_EN_ENVOI });
    w.fils.f = filClient('f');
    w.suivis.set(COMMANDE, SUIVI_CONFORME.T11);
    w.creations.set(COMMANDE, CREEE_LE);
    const commande = { carrierCode: 'CHR_STD', etatsColis: [40], colisSuivi: COLIS_SUIVI };
    await w.planifier(contexte('f', choixMoteur('T11', { motif: 'veto_retractation', diagnostic: { ...diagnostic(COMMANDE), etape: 'moteur_choix' } }), { commande: commande as unknown as ContexteDecision['commande'] }));
    const l = w.envois.find((e) => e.filId === 'f');
    assert.ok(l, 'T11 du moteur planifié');
    assert.equal(l.variante, VARIANTE_MOTEUR);
    w.fils.fm = filClient('fm');
    await w.planifier(contexte('fm', choixMoteur()));
    const suivante = w.envois.find((e) => e.filId === 'fm')!;
    w.suivis.set(COMMANDE, { ...SUIVI_CONFORME.T11, etats: [90, 90] });
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, l.detail, w.envoyes.length], ['annule', 'etat_change', 0]);
    assert.equal(w.params.get('moteur_envoi'), 'ombre');
    assert.equal(w.ecriture.comptes.moteur_disjoncte, 1);
    assert.deepEqual([suivante.statut, suivante.detail], ['annule', 'moteur_coupe']);
  });
  it('témoin du disjoncteur : une ligne du routeur annulée etat_change ne coupe pas le moteur', async () => {
    const w = monde({ params: MOTEUR_EN_ENVOI });
    const l = await planifieSuivi(w, 'f', 'T11');
    w.suivis.set(COMMANDE, { ...SUIVI_CONFORME.T11, etats: [90, 90] });
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, l.detail], ['annule', 'etat_change']);
    assert.equal(w.params.get('moteur_envoi'), 'envoi');
    assert.equal(w.ecriture.comptes.moteur_disjoncte, undefined);
    assert.equal(w.appels.includes('disjoncterMoteur'), false);
  });
  it('commande absente de la relecture, ou suivie sans aucun colis : etat_change (un tableau vide ne vaut pas « tous à 70 »)', async () => {
    await annulee('T12', null, 'etat_change');
    await annulee('T10', null, 'etat_change');
    await annulee('T12', { etats: [70], colise: false, colis: [] }, 'etat_change');
    await annulee('T11', { etats: [40], colise: false, colis: [] }, 'etat_change');
  });

  it('lien changé d\'hôte ou sans le n° de suivi : annulé avec exception lien_suivi_change (mutant : lienSuiviConforme contourné)', async () => {
    await annulee('T11', { ...SUIVI_CONFORME.T11, colis: [{ numeroSuivi: 'SUIVI0001', url: 'https://suivi.example/SUIVI0001', dateExpedition: EXPEDIE_LE }] }, 'lien_suivi_change');
    await annulee('T12', { ...SUIVI_CONFORME.T12, colis: [{ numeroSuivi: 'SUIVI0001', url: 'https://www.chronopost.fr/autre', dateExpedition: EXPEDIE_LE }] }, 'lien_suivi_change');
    await annulee('T11', { ...SUIVI_CONFORME.T11, colis: [{ numeroSuivi: 'SUIVI0001', url: null, dateExpedition: EXPEDIE_LE }] }, 'lien_suivi_change');
  });

  it('lecture du suivi en échec : la ligne reste planifie, rien n\'est envoyé, compte envoi_lecture_suivi_en_echec ; refus d\'accès Futurlog relancé', async () => {
    const w = monde();
    const l = await planifieSuivi(w, 'f', 'T11');
    w.suivis.set(COMMANDE, new ErreurFuturlog(503, 'indisponible', 'HTTP_503'));
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, w.envoyes.length, w.exceptions.length], ['planifie', 0, 0]);
    assert.equal(w.ecriture.comptes.envoi_lecture_suivi_en_echec, 1);
    const v = monde();
    await planifieSuivi(v, 'g', 'T12');
    v.suivis.set(COMMANDE, new ErreurAuthFuturlog(200, 'refus', 'E_UNKNOWN_USER_OR_KEY'));
    await assert.rejects(v.ecriture.executerDus(), ErreurAuthFuturlog);
    assert.equal(v.envoyes.length, 0);
  });

  it('les autres codes ne relisent pas le suivi', async () => {
    const w = monde();
    await planifie(w, 'f', 'T6');
    await w.ecriture.executerDus();
    assert.deepEqual([w.envoyes.length, w.suivisLus], [1, []]);
  });
});

// Revue du lot 3 (2026-11-16) : les gardes d'âge de T10 et T11 sont jugées par le routeur à la décision ; la ligne peut partir des jours plus tard
// (message trop récent au passage de 16 h, puis lundi ; lectures en échec jusqu'à ENVOI_PERIME_JOURS). Elles sont rejouées à l'instant de l'envoi
// (gardeTemporelle). Calendrier : jeudi 12, vendredi 13, dimanche 15, lundi 16, mardi 17 novembre 2026 (le 11 est férié). La décision est prise au passage de 19 h 30
// du dimanche (plus de passage à 16 h le vendredi, décision de Brow.X du 2026-11-30) : un message de 3 minutes y attend le lundi 11 h, comme avant le vendredi 16 h 07. Valeurs fictives.
const DIMANCHE_19H30 = new Date('2026-11-15T18:30:00Z');
const RECU_DIMANCHE_19H08 = new Date('2026-11-15T18:27:00Z'); // 3 minutes avant le passage : envoi reporté
const LUNDI_11H = new Date('2026-11-16T10:00:00Z');
const MARDI_11H = new Date('2026-11-17T10:00:00Z');
const suiviT11 = (etat: number, dateExpedition: string | null): SuiviRelu => ({ etats: [etat, etat], colise: false, colis: [{ ...COLIS_SUIVI[0]!, dateExpedition }] });

// Décision au passage `decision` (planification par le vrai planificateur, creeLe = instant de décision), message reçu à `recu`, échéance calculée par
// le vrai calendrier (prochainEnvoi). Relectures posées : suivi Futurlog, création Shopify.
async function planifieLe(w: Monde, code: 'T10' | 'T11' | 'T19' | 'T184' | 'T185' | 'T186' | 'T187', p: { decision: Date; recu: Date; suivi: SuiviRelu; creeeLe?: string }): Promise<LigneTest> {
  w.horloge.now = p.decision;
  w.fils.f = filClient('f', [], { date: p.recu.toISOString() });
  w.suivis.set(COMMANDE, p.suivi);
  if (p.creeeLe) w.creations.set(COMMANDE, p.creeeLe);
  const echeance = prochainEnvoi(p.decision, p.recu).toISOString();
  const commande = { carrierCode: 'CHR_STD', etatsColis: p.suivi.etats.slice(1), colisSuivi: p.suivi.colis };
  // T184 à T187 : ombre seule au routeur (route du jour exception, jamais planifiés aujourd'hui) ; la route du jour est posée ici pour prouver les gardes de l'exécuteur
  // le jour où l'administration les ouvrira.
  await w.planifier(contexte('f', sortie(code, { route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', diagnostic: diagnostic(COMMANDE), envoiAuPlusTot: echeance }), { commande: commande as unknown as ContexteDecision['commande'] }));
  const l = w.envois.find((e) => e.filId === 'f' && e.codeMessage === code);
  assert.ok(l, `${code} planifié`);
  assert.equal(l.creeLe!.toISOString(), p.decision.toISOString(), 'creeLe = instant de la décision');
  return l;
}

describe('gardes d\'âge de T10 et T11 rejouées à l\'exécution (revue du lot 3)', () => {
  it('prémisse : décidé dimanche 19 h 30 sur un message de 3 minutes, l\'envoi est reporté au lundi 11 h', () => {
    assert.equal(prochainEnvoi(DIMANCHE_19H30, RECU_DIMANCHE_19H08).toISOString(), LUNDI_11H.toISOString());
  });

  it('T10 créée jeudi, décidée dimanche 19 h 30 (1 jour ouvré), exécutée lundi 11 h (2) : rien n\'est envoyé, exception (mutant : garde T10 retirée)', async () => {
    const w = monde();
    const l = await planifieLe(w, 'T10', { decision: DIMANCHE_19H30, recu: RECU_DIMANCHE_19H08, suivi: SUIVI_CONFORME.T10, creeeLe: '2026-11-12T09:00:00Z' });
    w.horloge.now = LUNDI_11H;
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, l.detail, w.envoyes.length], ['annule', 'commande_en_preparation_en_retard', 0]);
    assert.equal(exceptionDe(w, l)?.motif, 'envoi_annule_commande_en_preparation_en_retard');
  });

  it('témoin T10 : créée vendredi, exécutée lundi (1 jour ouvré) : envoyée', async () => {
    const w = monde();
    const l = await planifieLe(w, 'T10', { decision: DIMANCHE_19H30, recu: RECU_DIMANCHE_19H08, suivi: SUIVI_CONFORME.T10, creeeLe: '2026-11-13T09:00:00Z' });
    w.horloge.now = LUNDI_11H;
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, w.envoyes.length], ['envoye', 1]);
  });

  it('T10 sans date de création relue (commande absente de Shopify) : annulée, jamais « très prochainement » à l\'aveugle', async () => {
    const w = monde();
    const l = await planifieLe(w, 'T10', { decision: DIMANCHE_19H30, recu: RECU_DIMANCHE_19H08, suivi: SUIVI_CONFORME.T10 });
    w.horloge.now = LUNDI_11H;
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, l.detail, w.envoyes.length], ['annule', 'commande_en_preparation_en_retard', 0]);
  });

  it('T10 : suivi illisible le lundi (la ligne reste planifie), relu le mardi : 2 jours ouvrés, annulée (pire cas de la revue)', async () => {
    const w = monde();
    const l = await planifieLe(w, 'T10', { decision: DIMANCHE_19H30, recu: RECU_DIMANCHE_19H08, suivi: SUIVI_CONFORME.T10, creeeLe: '2026-11-13T09:00:00Z' });
    w.horloge.now = LUNDI_11H;
    w.suivis.set(COMMANDE, new ErreurFuturlog(503, 'indisponible', 'HTTP_503'));
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, w.envoyes.length], ['planifie', 0]);
    w.horloge.now = MARDI_11H;
    w.suivis.set(COMMANDE, SUIVI_CONFORME.T10);
    await w.suivant().executerDus();
    assert.deepEqual([l.statut, l.detail, w.envoyes.length], ['annule', 'commande_en_preparation_en_retard', 0]);
  });

  it('T11 à 40 expédiée jeudi : 1 jour ouvré à la décision, 2 le lundi : rien n\'est envoyé (mutant : garde de la ShippingDate retirée)', async () => {
    const w = monde();
    const l = await planifieLe(w, 'T11', { decision: DIMANCHE_19H30, recu: RECU_DIMANCHE_19H08, suivi: suiviT11(40, '2026-11-12') });
    w.horloge.now = LUNDI_11H;
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, l.detail, w.envoyes.length], ['annule', 'mouvement_plus_recent', 0]);
    assert.equal(exceptionDe(w, l)?.motif, 'envoi_annule_mouvement_plus_recent');
  });

  it('témoin T11 à 40 expédiée vendredi : 1 jour ouvré le lundi, envoyée avec le lien relu', async () => {
    const w = monde();
    const l = await planifieLe(w, 'T11', { decision: DIMANCHE_19H30, recu: RECU_DIMANCHE_19H08, suivi: suiviT11(40, '2026-11-13') });
    w.horloge.now = LUNDI_11H;
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, w.envoyes.length], ['envoye', 1]);
    assert.ok(w.envoyes[0]!.texte.includes(LIEN_SUIVI));
  });

  it('T11 à 40 sans ShippingDate relue : annulée', async () => {
    const w = monde();
    const l = await planifieLe(w, 'T11', { decision: DIMANCHE_19H30, recu: RECU_DIMANCHE_19H08, suivi: suiviT11(40, '2026-11-13') });
    w.suivis.set(COMMANDE, suiviT11(40, null));
    w.horloge.now = LUNDI_11H;
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, l.detail, w.envoyes.length], ['annule', 'mouvement_plus_recent', 0]);
  });

  it('T11 à 55 décidé dimanche, exécuté lundi : un jour ouvré les sépare, annulé (mutant : garde de 55 et 60 retirée)', async () => {
    const w = monde();
    const l = await planifieLe(w, 'T11', { decision: DIMANCHE_19H30, recu: RECU_DIMANCHE_19H08, suivi: suiviT11(55, '2026-11-05') });
    w.horloge.now = LUNDI_11H;
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, l.detail, w.envoyes.length], ['annule', 'mouvement_plus_recent', 0]);
  });

  it('témoin T11 à 55 (et 60) : exécuté le jour même de la décision, envoyé ; la ShippingDate ancienne ne compte pas à 55', async () => {
    for (const etat of [55, 60]) {
      const w = monde();
      const l = await planifieLe(w, 'T11', { decision: LUNDI_11H, recu: new Date('2026-11-16T07:00:00Z'), suivi: suiviT11(etat, '2026-11-05') });
      await w.ecriture.executerDus();
      assert.deepEqual([l.statut, w.envoyes.length], ['envoye', 1], `état ${etat}`);
    }
  });

  // Lot 12 (2026-11-17) : T19 (délai de livraison) relit les mêmes faits que T11 : mêmes états, même lien, mêmes gardes d'âge.
  it('T19 : flux_1 comme T11 ; suiviPermis relit les états 40, 55, 60 et le lien ; un autre état ou un lien absent : annulation', () => {
    assert.equal(FLUX_DU_CODE.T19, 'flux_1');
    for (const etat of [40, 55, 60]) assert.deepEqual(suiviPermis('T19', suiviT11(etat, '2026-11-13')), { ok: true, lien: LIEN_SUIVI }, `état ${etat}`);
    for (const etat of [30, 70, 90]) assert.deepEqual(suiviPermis('T19', suiviT11(etat, '2026-11-13')), { ok: false, motif: 'etat_change' }, `état ${etat}`);
    assert.deepEqual(suiviPermis('T19', { ...suiviT11(40, '2026-11-13'), colis: [] }), { ok: false, motif: 'etat_change' });
    assert.deepEqual(suiviPermis('T19', null), { ok: false, motif: 'etat_change' });
  });

  it('T19 à 40 expédiée jeudi, exécutée lundi : annulée (mutant : T19 retiré de gardeTemporelle) ; témoin vendredi : envoyée avec le lien relu', async () => {
    // Brouillons ouverts à dessein : les gardes du suivi relu de T19 restent prouvées pour le jour où l'administration l'ouvre.
    const w = monde(AVEC_BROUILLONS);
    const l = await planifieLe(w, 'T19', { decision: DIMANCHE_19H30, recu: RECU_DIMANCHE_19H08, suivi: suiviT11(40, '2026-11-12') });
    w.horloge.now = LUNDI_11H;
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, l.detail, w.envoyes.length], ['annule', 'mouvement_plus_recent', 0]);
    const w2 = monde(AVEC_BROUILLONS);
    const l2 = await planifieLe(w2, 'T19', { decision: DIMANCHE_19H30, recu: RECU_DIMANCHE_19H08, suivi: suiviT11(40, '2026-11-13') });
    w2.horloge.now = LUNDI_11H;
    await w2.ecriture.executerDus();
    assert.deepEqual([l2.statut, w2.envoyes.length], ['envoye', 1]);
    assert.ok(w2.envoyes[0]!.texte.includes(LIEN_SUIVI));
    assert.deepEqual(w2.suivisLus, [COMMANDE], 'le suivi est relu pour T19 (mutant : T19 hors de la liste des codes relus)');
  });

  it('T19 : l\'état relu a changé (livrée) entre la décision et l\'envoi : annulée etat_change, rien ne part', async () => {
    const w = monde(AVEC_BROUILLONS);
    const l = await planifieLe(w, 'T19', { decision: LUNDI_11H, recu: new Date('2026-11-16T07:00:00Z'), suivi: suiviT11(55, '2026-11-05') });
    w.suivis.set(COMMANDE, suiviT11(90, '2026-11-05'));
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, l.detail, w.envoyes.length], ['annule', 'etat_change', 0]);
  });

  it('gardeTemporelle seule : T12 et les autres codes ne sont pas concernés ; suivi absent pour T11 : annulation', () => {
    assert.equal(gardeTemporelle('T19', null, null, LUNDI_11H, LUNDI_11H), 'mouvement_plus_recent');
    assert.equal(gardeTemporelle('T12', null, null, DIMANCHE_19H30, LUNDI_11H), null);
    assert.equal(gardeTemporelle('T6', null, null, DIMANCHE_19H30, LUNDI_11H), null);
    assert.equal(gardeTemporelle('T11', null, null, LUNDI_11H, LUNDI_11H), 'mouvement_plus_recent');
  });
});

// SUIVI-SANS-LIEN-OUVERTURE (2026-12-03) : T184 (T11 sans lien), T185 (T12 sans lien), T186 (T150 sans lien), T187 (états 40, 55, 60 sans historique) relisent le suivi
// Futurlog juste avant l'envoi. Règle inverse du lien pour T184 à T186 (un lien devenu conforme refuse), le lien n'est jamais une cause de refus pour T187.
// Preuves par le vrai exécuteur (executerDus, faux dépôt) ; ces codes sont en ombre seule au routeur : aucun réglage d'envoi n'est touché.
describe('T184 à T187 : suivi relu à l\'exécution (SUIVI-SANS-LIEN-OUVERTURE)', () => {
  const SANS_LIEN = (etat: number, date: string | null = '2026-11-13'): SuiviRelu => ({ etats: [etat, etat], colise: false, colis: [{ numeroSuivi: 'SUIVI0001', url: null, dateExpedition: date }] });
  const LIEN_HORS_LISTE = 'https://suivi.exemple.test/colis?n=SUIVI0001'; // hôte hors liste fermée : non conforme
  const NON_CONFORME = (etat: number): SuiviRelu => ({ etats: [etat, etat], colise: false, colis: [{ numeroSuivi: 'SUIVI0001', url: LIEN_HORS_LISTE, dateExpedition: '2026-11-13' }] });
  const AVEC_LIEN = (etat: number, date: string | null = '2026-11-13'): SuiviRelu => ({ etats: [etat, etat], colise: false, colis: [{ numeroSuivi: 'SUIVI0001', url: LIEN_SUIVI, dateExpedition: date }] });
  const ETATS: Record<'T184' | 'T185' | 'T186', number[]> = { T184: [40, 55, 60], T185: [70], T186: [90] };

  it('suiviPermis T184 à T186 : bon état et lien absent ou non conforme : permis sans lien ; lien conforme : refusé lien_suivi_change (mutant : règle du lien non inversée)', () => {
    for (const code of ['T184', 'T185', 'T186'] as const) {
      for (const etat of ETATS[code]) {
        assert.deepEqual(suiviPermis(code, SANS_LIEN(etat)), { ok: true, lien: null }, `${code} ${etat} sans lien`);
        assert.deepEqual(suiviPermis(code, NON_CONFORME(etat)), { ok: true, lien: null }, `${code} ${etat} lien non conforme`);
        assert.deepEqual(suiviPermis(code, AVEC_LIEN(etat)), { ok: false, motif: 'lien_suivi_change' }, `${code} ${etat} lien devenu conforme`);
      }
    }
  });

  it('suiviPermis T184 à T187 : autre état, colis absents, état mêlé, suivi absent : refusé etat_change (mutant : ensemble d\'états d\'une voisine)', () => {
    const autres: Record<'T184' | 'T185' | 'T186' | 'T187', number[]> = { T184: [1, 25, 30, 70, 90], T185: [30, 40, 55, 60, 90], T186: [30, 40, 55, 60, 70], T187: [1, 25, 30, 70, 90] };
    for (const code of ['T184', 'T185', 'T186', 'T187'] as const) {
      for (const etat of autres[code]) assert.deepEqual(suiviPermis(code, SANS_LIEN(etat)), { ok: false, motif: 'etat_change' }, `${code} ${etat}`);
      const bon = code === 'T185' ? 70 : code === 'T186' ? 90 : 40;
      assert.deepEqual(suiviPermis(code, { ...SANS_LIEN(bon), colis: [] }), { ok: false, motif: 'etat_change' }, `${code} sans colis`);
      assert.deepEqual(suiviPermis(code, { ...SANS_LIEN(bon), etats: [bon, bon, code === 'T185' ? 40 : 70] }), { ok: false, motif: 'etat_change' }, `${code} un colis d'un autre état`);
      assert.deepEqual(suiviPermis(code, { ...SANS_LIEN(bon), etats: [] }), { ok: false, motif: 'etat_change' }, `${code} sans état`);
      assert.deepEqual(suiviPermis(code, null), { ok: false, motif: 'etat_change' }, `${code} suivi absent`);
    }
  });

  it('suiviPermis T187 : le lien n\'est jamais une cause de refus : conforme rendu, absent ou non conforme sans lien (mutant : règle de T11 appliquée)', () => {
    for (const etat of [40, 55, 60]) {
      assert.deepEqual(suiviPermis('T187', SANS_LIEN(etat)), { ok: true, lien: null }, `${etat} sans lien`);
      assert.deepEqual(suiviPermis('T187', NON_CONFORME(etat)), { ok: true, lien: null }, `${etat} lien non conforme`);
      assert.deepEqual(suiviPermis('T187', AVEC_LIEN(etat)), { ok: true, lien: LIEN_SUIVI }, `${etat} lien conforme`);
    }
  });

  it('gardeTemporelle : T184 comme T11 ; T187 à 40 refuse une date apparue, à 55 et 60 refuse dès qu\'un jour ouvré sépare la décision de l\'envoi', () => {
    // T184 : mêmes cas que T11 (expédiée jeudi : 2 jours ouvrés le lundi, refusée ; vendredi : 1, permise ; suivi absent : refusée).
    assert.equal(gardeTemporelle('T184', SANS_LIEN(40, '2026-11-12'), null, DIMANCHE_19H30, LUNDI_11H), 'mouvement_plus_recent');
    assert.equal(gardeTemporelle('T184', SANS_LIEN(40, '2026-11-13'), null, DIMANCHE_19H30, LUNDI_11H), null);
    assert.equal(gardeTemporelle('T184', SANS_LIEN(55), null, DIMANCHE_19H30, LUNDI_11H), 'mouvement_plus_recent');
    assert.equal(gardeTemporelle('T184', SANS_LIEN(55), null, LUNDI_11H, LUNDI_11H), null);
    assert.equal(gardeTemporelle('T184', null, null, LUNDI_11H, LUNDI_11H), 'mouvement_plus_recent');
    // T185 et T186 : aucune garde d'âge (comme T12 et T150).
    assert.equal(gardeTemporelle('T185', SANS_LIEN(70), null, DIMANCHE_19H30, LUNDI_11H), null);
    assert.equal(gardeTemporelle('T186', SANS_LIEN(90), null, DIMANCHE_19H30, LUNDI_11H), null);
    // T187 : à 40, sans date relue = toujours sans historique ; une date apparue refuse ; à 55 et 60, le jour même seulement.
    assert.equal(gardeTemporelle('T187', SANS_LIEN(40, null), null, DIMANCHE_19H30, LUNDI_11H), null);
    assert.equal(gardeTemporelle('T187', SANS_LIEN(40, '2026-11-13'), null, DIMANCHE_19H30, LUNDI_11H), 'mouvement_plus_recent');
    for (const etat of [55, 60]) {
      assert.equal(gardeTemporelle('T187', SANS_LIEN(etat, null), null, LUNDI_11H, LUNDI_11H), null, `${etat} le jour même`);
      assert.equal(gardeTemporelle('T187', SANS_LIEN(etat, null), null, DIMANCHE_19H30, LUNDI_11H), 'mouvement_plus_recent', `${etat} un jour ouvré plus tard`);
    }
    assert.equal(gardeTemporelle('T187', null, null, LUNDI_11H, LUNDI_11H), 'mouvement_plus_recent');
  });

  it('T184, T185, T186 : suivi relu sans lien, même état : envoyé, aucun lien dans le texte ; le suivi est relu (mutant : code hors de la liste des codes relus)', async () => {
    for (const [code, suivi] of [['T184', SANS_LIEN(40)], ['T185', SANS_LIEN(70)], ['T186', SANS_LIEN(90)]] as const) {
      const w = monde();
      const l = await planifieLe(w, code, { decision: LUNDI_11H, recu: new Date('2026-11-16T07:00:00Z'), suivi });
      await w.ecriture.executerDus();
      assert.deepEqual([l.statut, w.envoyes.length], ['envoye', 1], code);
      assert.ok(!w.envoyes[0]!.texte.includes('https://'), `${code} : aucun lien`);
      assert.deepEqual(w.suivisLus, [COMMANDE], `${code} : le suivi est relu avant l'envoi`);
    }
  });

  it('T184, T185, T186 : Futurlog a donné un lien conforme depuis la décision : annulée lien_suivi_change, rien ne part, exception (mutant : règle inverse retirée)', async () => {
    for (const [code, decide, relu] of [['T184', SANS_LIEN(40), AVEC_LIEN(40)], ['T185', SANS_LIEN(70), AVEC_LIEN(70)], ['T186', SANS_LIEN(90), AVEC_LIEN(90)]] as const) {
      const w = monde();
      const l = await planifieLe(w, code, { decision: LUNDI_11H, recu: new Date('2026-11-16T07:00:00Z'), suivi: decide });
      w.suivis.set(COMMANDE, relu);
      await w.ecriture.executerDus();
      assert.deepEqual([l.statut, l.detail, w.envoyes.length], ['annule', 'lien_suivi_change', 0], code);
      assert.equal(exceptionDe(w, l)?.motif, 'envoi_annule_lien_suivi_change', code);
    }
  });

  it('T184, T185, T186 : l\'état relu a changé depuis la décision : annulée etat_change, rien ne part', async () => {
    for (const [code, decide, relu] of [['T184', SANS_LIEN(40), SANS_LIEN(90)], ['T185', SANS_LIEN(70), SANS_LIEN(90)], ['T186', SANS_LIEN(90), SANS_LIEN(70)]] as const) {
      const w = monde();
      const l = await planifieLe(w, code, { decision: LUNDI_11H, recu: new Date('2026-11-16T07:00:00Z'), suivi: decide });
      w.suivis.set(COMMANDE, relu);
      await w.ecriture.executerDus();
      assert.deepEqual([l.statut, l.detail, w.envoyes.length], ['annule', 'etat_change', 0], code);
    }
  });

  it('T184 : expédiée jeudi, exécutée lundi : annulée mouvement_plus_recent ; vendredi : envoyée (mutant : T184 retiré de gardeTemporelle)', async () => {
    const w = monde();
    const l = await planifieLe(w, 'T184', { decision: DIMANCHE_19H30, recu: RECU_DIMANCHE_19H08, suivi: SANS_LIEN(40, '2026-11-12') });
    w.horloge.now = LUNDI_11H;
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, l.detail, w.envoyes.length], ['annule', 'mouvement_plus_recent', 0]);
    const w2 = monde();
    const l2 = await planifieLe(w2, 'T184', { decision: DIMANCHE_19H30, recu: RECU_DIMANCHE_19H08, suivi: SANS_LIEN(40, '2026-11-13') });
    w2.horloge.now = LUNDI_11H;
    await w2.ecriture.executerDus();
    assert.deepEqual([l2.statut, w2.envoyes.length], ['envoye', 1]);
  });

  it('T187 : relu au même état sans historique : envoyée, avec le lien relu s\'il est conforme, sans lien sinon ; jamais refusée pour le lien', async () => {
    const w = monde();
    const l = await planifieLe(w, 'T187', { decision: LUNDI_11H, recu: new Date('2026-11-16T07:00:00Z'), suivi: SANS_LIEN(55, null) });
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, w.envoyes.length], ['envoye', 1]);
    assert.ok(!w.envoyes[0]!.texte.includes('https://'), 'aucun lien relu : aucun paragraphe du lien');
    assert.deepEqual(w.suivisLus, [COMMANDE]);
    const w2 = monde();
    const l2 = await planifieLe(w2, 'T187', { decision: LUNDI_11H, recu: new Date('2026-11-16T07:00:00Z'), suivi: SANS_LIEN(40, null) });
    w2.suivis.set(COMMANDE, AVEC_LIEN(40, null));
    await w2.ecriture.executerDus();
    assert.deepEqual([l2.statut, w2.envoyes.length], ['envoye', 1]);
    assert.ok(w2.envoyes[0]!.texte.includes(LIEN_SUIVI), 'lien conforme relu : rendu');
  });

  it('T187 : l\'état relu sort de 40, 55, 60 : annulée etat_change ; une ShippingDate apparue à 40 : annulée mouvement_plus_recent ; un jour ouvré écoulé à 55 : annulée', async () => {
    const w = monde();
    const l = await planifieLe(w, 'T187', { decision: LUNDI_11H, recu: new Date('2026-11-16T07:00:00Z'), suivi: SANS_LIEN(55, null) });
    w.suivis.set(COMMANDE, SANS_LIEN(90, null));
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, l.detail, w.envoyes.length], ['annule', 'etat_change', 0]);
    const w2 = monde();
    const l2 = await planifieLe(w2, 'T187', { decision: LUNDI_11H, recu: new Date('2026-11-16T07:00:00Z'), suivi: SANS_LIEN(40, null) });
    w2.suivis.set(COMMANDE, SANS_LIEN(40, '2026-11-13'));
    await w2.ecriture.executerDus();
    assert.deepEqual([l2.statut, l2.detail, w2.envoyes.length], ['annule', 'mouvement_plus_recent', 0]);
    const w3 = monde();
    const l3 = await planifieLe(w3, 'T187', { decision: DIMANCHE_19H30, recu: RECU_DIMANCHE_19H08, suivi: SANS_LIEN(55, null) });
    w3.horloge.now = LUNDI_11H;
    await w3.ecriture.executerDus();
    assert.deepEqual([l3.statut, l3.detail, w3.envoyes.length], ['annule', 'mouvement_plus_recent', 0]);
  });
});

// Revue du lot 5 (2026-11-16) : les faits de T13 (« trop tard ») sont relus à l'exécution, comme ceux de T10 à T12. La décision du dimanche soir part le
// lundi (fenêtre d'envoi) : la commande peut avoir été annulée, remboursée, ou son colis être devenu immobile ; « plus en mesure de l'annuler » serait faux.
const suiviT13 = (etat: number, dateExpedition: string | null, colise = false): SuiviRelu => ({
  etats: [etat, etat], colise, colis: [{ ...COLIS_SUIVI[0]!, dateExpedition }],
});
const MARDI_10 = '2026-11-10'; // le 11 est férié : 3 jours ouvrés le lundi 16

describe('T13 à l\'exécution : suivi et Shopify relus, gardes d\'âge rejouées (revue du lot 5)', () => {
  async function planifieT13(w: Monde, p: { decision: Date; recu: Date; suivi: SuiviRelu }): Promise<LigneTest> {
    w.horloge.now = p.decision;
    w.fils.f = filClient('f', [], { date: p.recu.toISOString() });
    w.suivis.set(COMMANDE, p.suivi);
    w.faitsShopify.set(COMMANDE, { statutExpedition: p.suivi.colise ? 'UNFULFILLED' : 'FULFILLED' });
    const echeance = prochainEnvoi(p.decision, p.recu).toISOString();
    const commande = { carrierCode: 'CHR_STD', etatsColis: p.suivi.etats.slice(1), colisSuivi: p.suivi.colis };
    await w.planifier(contexte('f', sortie('T13', { diagnostic: diagnostic(COMMANDE), envoiAuPlusTot: echeance }), { commande: commande as unknown as ContexteDecision['commande'] }));
    const l = w.envois.find((e) => e.filId === 'f' && e.codeMessage === 'T13');
    assert.ok(l, 'T13 planifié');
    return l;
  }
  const dimancheVersLundi = (w: Monde, suivi: SuiviRelu): Promise<LigneTest> => planifieT13(w, { decision: DIMANCHE_19H30, recu: RECU_DIMANCHE_19H08, suivi });

  it('prémisse : à 40, expédiée le mardi 10 : 2 jours ouvrés le dimanche (T13 permis au routeur), 3 le lundi (ligne C)', () => {
    assert.equal(joursOuvresDepuisDate(MARDI_10, DIMANCHE_19H30), 2);
    assert.equal(joursOuvresDepuisDate(MARDI_10, LUNDI_11H), 3);
  });

  it('40, expédiée mardi, décidée dimanche, exécutée lundi : immobile, rien n\'est envoyé (mutant : T13 retiré de gardeTemporelle)', async () => {
    const w = monde();
    const l = await dimancheVersLundi(w, suiviT13(40, MARDI_10));
    w.horloge.now = LUNDI_11H;
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, l.detail, w.envoyes.length], ['annule', 'trop_tard_a_revoir', 0]);
    assert.equal(exceptionDe(w, l)?.motif, 'envoi_annule_trop_tard_a_revoir');
  });

  it('témoin 40, expédiée vendredi : 1 jour ouvré le lundi, envoyée', async () => {
    const w = monde();
    const l = await dimancheVersLundi(w, suiviT13(40, '2026-11-13'));
    w.horloge.now = LUNDI_11H;
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, w.envoyes.length], ['envoye', 1]);
    assert.equal(w.envoyes[0]!.texte, corpsDe('T13', { numero_commande: COMMANDE }));
  });

  it('colisée (30) ou 55, décidée dimanche, exécutée lundi : un jour ouvré les sépare, annulée ; témoin le jour même : envoyée', async () => {
    for (const suivi of [suiviT13(30, null, true), suiviT13(55, '2026-11-05')]) {
      const w = monde();
      const l = await dimancheVersLundi(w, suivi);
      w.horloge.now = LUNDI_11H;
      await w.ecriture.executerDus();
      assert.deepEqual([l.statut, l.detail, w.envoyes.length], ['annule', 'trop_tard_a_revoir', 0], JSON.stringify(suivi));
      const t = monde();
      const lt = await planifieT13(t, { decision: LUNDI_11H, recu: new Date('2026-11-16T07:00:00Z'), suivi });
      await t.ecriture.executerDus();
      assert.deepEqual([lt.statut, t.envoyes.length], ['envoye', 1], `témoin ${JSON.stringify(suivi)}`);
    }
  });

  it('annulée (état 6 relu, ou Shopify annulée, remboursée, retour) : jamais « plus en mesure de l\'annuler » (mutant : lecture Shopify de T13 retirée)', async () => {
    const cas: [string, (w: Monde) => void, string][] = [
      ['état 6', (w) => w.suivis.set(COMMANDE, { ...suiviT13(40, '2026-11-13'), etats: [6, 6] }), 'etat_change'],
      ['30 non colisée (Shopify non expédiée)', (w) => { w.suivis.set(COMMANDE, suiviT13(30, null, false)); w.faitsShopify.set(COMMANDE, { statutExpedition: 'UNFULFILLED' }); }, 'etat_change'],
      ['sans état de colis', (w) => w.suivis.set(COMMANDE, { etats: [40], colise: false, colis: COLIS_SUIVI }), 'etat_change'],
      ['Shopify annulée', (w) => w.faitsShopify.set(COMMANDE, { annulee: true }), 'commande_deja_traitee'],
      ['remboursée', (w) => w.faitsShopify.set(COMMANDE, { remboursement: true }), 'commande_deja_traitee'],
      ['retour', (w) => w.faitsShopify.set(COMMANDE, { retourExistant: true }), 'commande_deja_traitee'],
      ['commande absente de Shopify', (w) => w.faitsShopify.delete(COMMANDE), 'commande_deja_traitee'],
    ];
    for (const [nom, poser, detail] of cas) {
      const w = monde();
      const l = await planifieT13(w, { decision: LUNDI_11H, recu: new Date('2026-11-16T07:00:00Z'), suivi: suiviT13(40, '2026-11-13') });
      poser(w);
      await w.ecriture.executerDus();
      assert.deepEqual([l.statut, l.detail, w.envoyes.length], ['annule', detail, 0], nom);
    }
  });

  it('colisée relue mais Shopify expédiée (C9) : annulée etat_change', async () => {
    const w = monde();
    const l = await planifieT13(w, { decision: LUNDI_11H, recu: new Date('2026-11-16T07:00:00Z'), suivi: suiviT13(30, null, true) });
    w.faitsShopify.set(COMMANDE, { statutExpedition: 'FULFILLED' });
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, l.detail, w.envoyes.length], ['annule', 'etat_change', 0]);
  });

  it('gardeTemporelle seule : T13 sans suivi relu, annulation', () => {
    assert.equal(gardeTemporelle('T13', null, null, LUNDI_11H, LUNDI_11H), 'trop_tard_a_revoir');
  });
});

// Preuve que l'interrupteur tient (2026-11-16) : modèles ouverts au routeur, passage et flux en envoi, `envoi_actif` absent : ni ticket ni e-mail.
describe('interrupteur : envoi_actif absent, rien ne part même modèles ouverts et flux en envoi', () => {
  it('T2 (F1), T10, T9 : creerTicket et envoyer jamais appelés ; comptes ticket_reglages_fermes et envoi_report_envoi_inactif (mutants : garde r.envoiActif, reglagesOuverts)', async () => {
    const w = monde({ params: [['mode_flux_1', 'envoi'], ['mode_precision', 'envoi']] });
    w.fils.c = filClient('c');
    const expedition = { numero: COMMANDE, etat: 'Expédiée', codeEtat: 40, lignesCommande: null, colis: [{ transporteur: 'CPR_STD', numeroSuivi: 'S1', urlSuivi: null, dateExpedition: '2026-11-03', etat: null, codeEtat: 40, lignes: null }] } as ExpeditionFuturlog;
    await w.planifier(contexte('c', sortie('T2', { actions: ['F1'] }), { expeditions: [expedition] }));
    await planifieSuivi(w, 't10', 'T10');
    w.fils.t9 = filClient('t9');
    await w.planifier(contexte('t9', sortie('T9', { variante: 'objet_de_la_demande' })));
    await w.ecriture.executerDus();
    assert.deepEqual([w.ticketsCrees.length, w.envoyes.length], [0, 0]);
    assert.ok(!w.appels.includes('creerTicket'));
    assert.equal(w.ecriture.comptes.ticket_reglages_fermes, 1);
    assert.equal(w.ecriture.comptes.envoi_report_envoi_inactif, 2);
    assert.deepEqual(w.envois.map((e) => [e.codeMessage, e.statut]), [['T10', 'planifie'], ['T9', 'planifie']]);
  });
});

describe('mode_cron absent : mode effectif ombre, rien planifié', () => {
  it('T10 décidé, mode_flux_1 en envoi, mode_cron absent : ombre, aucune ligne (mutant : modeDeValeur(null) rendu envoi)', async () => {
    const w = monde();
    const s = sortie('T10', { diagnostic: diagnostic(COMMANDE) });
    const mode = modeEffectif(modeDeValeur('mode_cron', null), s, { flux_1: 'envoi' });
    assert.equal(mode, 'ombre');
    w.fils.f = filClient('f');
    await w.planifier(contexte('f', s, { mode }));
    assert.deepEqual([w.envois.length, w.appels], [0, []]);
  });
});

// Chemin réel du suivi relu (ecritureReelle → lecteurSuivi → lireExpeditions → indexerParNumero → suiviDe) sur un faux transport Futurlog :
// la clé est le numéro normalisé (« #15400 », comme numeroRetenu dans passage.ts), une lecture par passage, un échec oublié. Valeurs fictives.
describe('lecteurSuivi : relecture réelle de GetShipments, transport simulé', () => {
  const expedition = {
    OrderNumber: '15400', State: 'En préparation', StateCode: 25,
    OrderLines: [{ ProductCode: 'LL0000001', InitialQuantity: 1, ShippedBatchesReturn: [] }], Parcels: [],
  };
  function lecteur(expeditions: unknown[] = [expedition]) {
    const etat = { appels: 0, echec: false };
    const f = (async () => {
      etat.appels++;
      if (etat.echec) throw new TypeError('réseau coupé (simulé)');
      return new Response(JSON.stringify(expeditions), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    const config = { baseUrl: 'https://jws.exemple.test/', merchantCode: 'BRW', login: 'login.fictif@exemple.test', apiKey: 'cle-fictive', fetch: f };
    return { etat, suivi: lecteurSuivi(() => lireExpeditions(config, new Date('2026-09-17T00:00:00Z'))) };
  }

  it('la commande de la ligne (« #15400 ») est trouvée et permet T10 ; une commande inconnue rend null, donc etat_change', async () => {
    reessaisFuturlog.attenteBaseMs = 0;
    const { etat, suivi } = lecteur();
    const s = await suivi('#15400');
    assert.ok(s, 'suivi trouvé par la clé normalisée');
    assert.deepEqual(s.etats, [25]);
    assert.deepEqual(suiviPermis('T10', s), { ok: true, lien: null });
    const inconnue = await suivi('#99999');
    assert.equal(inconnue, null);
    assert.deepEqual(suiviPermis('T10', inconnue), { ok: false, motif: 'etat_change' });
    assert.equal(etat.appels, 1, 'GetShipments lu une seule fois pour le passage');
  });

  it('RENVOI-SUIVI-1223 : commande renvoyée, l\'état relu avant l\'envoi est celui du renvoi', async () => {
    reessaisFuturlog.attenteBaseMs = 0;
    const { suivi } = lecteur([{ ...expedition, State: 'Annulée', StateCode: 6 }, { ...expedition, OrderNumber: '15400BIS' }]);
    const s = await suivi('#15400');
    assert.deepEqual([s?.etats, s?.renvoi], [[25], true]);
    const { suivi: simple } = lecteur();
    assert.equal('renvoi' in (await simple('#15400'))!, false);
    // Premier colis encore en route : deux colis, aucun état à dire.
    const { suivi: deux } = lecteur([{ ...expedition, StateCode: 60 }, { ...expedition, OrderNumber: '15400BIS' }]);
    assert.equal(await deux('#15400'), null);
  });

  it('une lecture en échec est oubliée : l\'appel suivant relit Futurlog', async () => {
    reessaisFuturlog.attenteBaseMs = 0;
    const { etat, suivi } = lecteur();
    etat.echec = true;
    await assert.rejects(suivi('#15400'));
    const apresEchec = etat.appels;
    etat.echec = false;
    const s = await suivi('#15400');
    assert.ok(etat.appels > apresEchec, 'relu après l\'échec');
    assert.deepEqual(s?.etats, [25]);
  });
});

// --- Lot 12 (2026-11-17) : T20, T21, T22 sont des réponses qui clôturent (hors MESSAGES_ATTENTE), flux question_produit, sans prénom ---
describe('T20, T21, T22 (lot 12) : planifiées dans le flux question_produit, parties sans exception d\'attente', () => {
  const OUVERTS: [string, string][] = [...REGLAGES_OUVERTS, ['mode_question_produit', 'envoi']];
  it('mode question_produit absent : ombre, rien planifié (mutant : FLUX_DU_CODE vers flux_1) ; ouvert : envoyée, « Bonjour, », aucune exception d\'attente', async () => {
    for (const code of ['T20', 'T21', 'T22'] as const) {
      assert.equal(FLUX_DU_CODE[code], 'question_produit', code);
      const ferme = monde();
      const s = sortie(code, { motif: 'm' });
      assert.equal(modeEffectif(modeDeValeur('mode_cron', 'envoi'), s, modesFluxDeLignes(REGLAGES_OUVERTS.map(([cle, valeur]) => ({ cle, valeur })))), 'ombre', code);
      ferme.fils.f = filClient('f');
      await ferme.planifier(contexte('f', s, { mode: 'ombre' }));
      assert.deepEqual([ferme.envois.length, ferme.appels], [0, []], code);
      const w = monde({ params: [...OUVERTS, BROUILLONS_T19_T22] });
      const l = await planifie(w, `d-${code}`, code);
      await w.ecriture.executerDus();
      assert.deepEqual([l.statut, w.envoyes.length], ['envoye', 1], code);
      assert.ok(w.envoyes[0]!.texte.startsWith('Bonjour,\n'), code);
      assert.deepEqual(w.exceptions, [], `${code} : une réponse qui clôt ne laisse aucune exception d'attente`);
    }
  });
});

// --- Réponse d'attente (lot 5, 2026-11-16) : après T15 parti, la demande reste à l'équipe (MESSAGES_ATTENTE) ---

describe('réponse d\'attente (T15) : issue envoye et exception reponse_attente_suite_equipe dans la même transaction', () => {
  const OUVERTS_T15: [string, string][] = [...REGLAGES_OUVERTS, ['mode_question_produit', 'envoi']];
  const attenteDe = (w: Monde, l: { messageId: string }): ExceptionEnvoi | undefined => w.exceptions.find((e) => e.cle === `attente:${l.messageId}`);

  it('T15 parti : ligne envoye, exception non urgente à la clé `attente:`, demandeur repris, une seule écriture (issueEtException)', async () => {
    const w = monde({ params: OUVERTS_T15 });
    const transactions: string[] = [];
    const vraie = w.depot.issueEtException;
    w.depot.issueEtException = async (id, issue, e, depuis) => { transactions.push(`${issue.statut}:${e.motif}`); return vraie(id, issue, e, depuis); };
    const l = await planifie(w, 'q1', 'T15', { sortie: { motif: 'question_produit_attente' } });
    await w.ecriture.executerDus();
    assert.equal(w.envoyes.length, 1);
    assert.deepEqual([l.statut, l.gmailMessageId], ['envoye', 'g1']);
    assert.deepEqual(transactions, ['envoye:reponse_attente_suite_equipe']);
    const x = attenteDe(w, l);
    assert.deepEqual(x, {
      cle: `attente:${l.messageId}`, filId: 'q1', motif: 'reponse_attente_suite_equipe', regle: '§3.1 réponse d\'attente (2026-11-16)', urgente: false,
      demandeurHache: hacherDemandeur(CLIENTE),
    });
    assert.equal(w.ecriture.comptes.envoi_envoye, 1);
    // La décision `exception` écrite a la forme d'une exception de l'exécuteur (clé = message Gmail, aucun n° extrait).
    const d = decisionException(x!, 7, 'v');
    assert.deepEqual([d.messageGmail, d.sortie.route, d.sortie.motif, d.numerosExtraits], [`attente:${l.messageId}`, 'exception', 'reponse_attente_suite_equipe', []]);
  });

  it('exception en panne : l\'issue n\'est pas écrite (même transaction), la ligne reste prevu ; la réconciliation écrit les deux', async () => {
    const w = monde({ params: OUVERTS_T15 });
    const l = await planifie(w, 'q2', 'T15');
    const vraie = w.depot.exception;
    w.depot.exception = async () => { throw new Error('base coupée'); };
    await assert.rejects(w.ecriture.executerDus(), /base coupée/);
    assert.equal(l.statut, 'prevu', 'sans exception, l\'issue envoye n\'est pas écrite');
    w.depot.exception = vraie;
    w.fils.q2 = filClient('q2', [message({ id: 'gQ', de: BOITE, labelIds: ['SENT'], entetes: { 'message-id': l.messageId } })]);
    await creerEcartExecution(w).reconcilier();
    assert.deepEqual([l.statut, l.gmailMessageId, l.detail], ['envoye', 'gQ', 'reconcilie']);
    assert.equal(attenteDe(w, l)?.motif, 'reponse_attente_suite_equipe');
    assert.equal(attenteDe(w, l)?.demandeurHache, hacherDemandeur(CLIENTE));
  });

  it('réconciliation d\'un T15 ambigu retrouvé dans le fil : envoye et exception d\'attente ; non retrouvé : ni l\'un ni l\'autre', async () => {
    const w = monde({ params: OUVERTS_T15 });
    const trouve = await planifie(w, 'qa', 'T15');
    const perdu = await planifie(w, 'qb', 'T15');
    Object.assign(trouve, { statut: 'ambigu' });
    Object.assign(perdu, { statut: 'ambigu' });
    w.fils.qa = filClient('qa', [message({ id: 'gA', de: BOITE, labelIds: ['SENT'], entetes: { 'message-id': trouve.messageId } })]);
    await w.ecriture.reconcilier();
    assert.deepEqual([trouve.statut, attenteDe(w, trouve)?.motif], ['envoye', 'reponse_attente_suite_equipe']);
    assert.deepEqual([perdu.statut, attenteDe(w, perdu)], ['ambigu', undefined]);
  });

  it('T1 et T6 partis (réponses, pas d\'attente) : aucune exception, à l\'envoi comme à la réconciliation', async () => {
    const w = monde();
    const t6 = await planifie(w, 'r6', 'T6');
    await w.ecriture.executerDus();
    assert.equal(t6.statut, 'envoye');
    const t1 = await planifie(w, 'r1', 'T1', { sortie: { diagnostic: diagnostic('#15400') } });
    Object.assign(t1, { statut: 'prevu' });
    w.fils.r1 = filClient('r1', [message({ id: 'g1x', de: BOITE, labelIds: ['SENT'], entetes: { 'message-id': t1.messageId } })]);
    await creerEcartExecution(w).reconcilier();
    assert.equal(t1.statut, 'envoye');
    assert.deepEqual(w.exceptions, []);
  });

  it('T15 en échec sûr ou ambigu : l\'exception d\'envoi d\'avant, jamais celle de l\'attente', async () => {
    for (const [nom, panne, motif] of [
      ['refus', () => { throw new ErreurGmail(400, 'refus', 'invalidArgument'); }, 'envoi_refuse'],
      ['ambigu', () => { throw new ErreurGmail(503, 'issue inconnue', 'envoi_ambigu'); }, 'ecriture_ambigue_jamais_de_renvoi'],
    ] as const) {
      const w = monde({ params: OUVERTS_T15 });
      const l = await planifie(w, 'qe', 'T15');
      w.surEnvoi.f = async () => panne();
      await w.ecriture.executerDus();
      assert.deepEqual([exceptionDe(w, l)?.motif, attenteDe(w, l)], [motif, undefined], nom);
    }
  });
});

// --- Lot 6 (2026-11-16) : T16 (demande de photos, une demande à la cliente) et T18 (réponse d'attente d'un partenariat, MESSAGES_ATTENTE) ---

describe('T16 et T18 à l\'exécution : T18 rend la demande à l\'équipe, T16 attend la cliente ; sans leur mode, rien ne part', () => {
  const OUVERTS_LOT6: [string, string][] = [...REGLAGES_OUVERTS, ['mode_produit_defectueux', 'envoi'], ['mode_partenariat', 'envoi']];
  const attenteDe = (w: Monde, l: { messageId: string }): ExceptionEnvoi | undefined => w.exceptions.find((e) => e.cle === `attente:${l.messageId}`);
  const sortieT16 = { motif: 'produit_defectueux_photos', diagnostic: diagnostic('#15400') };
  // Faits relus à l'envoi pour T16 (revue du lot 6) : commande Shopify sans remboursement ni retour, commande et colis livrés (90) dans Futurlog.
  const livreeSansSuite = (w: Monde): void => {
    w.faitsShopify.set('#15400', {});
    w.suivis.set('#15400', { etats: [90, 90], colise: false, colis: COLIS_SUIVI });
  };

  it('T16 : faits changés entre la décision et l\'envoi (remboursée, retour, article remboursé, annulée, absente, plus livrée) : annulé, rien ne part (mutant : T16 retiré des relectures)', async () => {
    const cas: [string, (w: Monde) => void, string][] = [
      ['remboursée', (w) => w.faitsShopify.set('#15400', { remboursement: true }), 'commande_deja_traitee'],
      ['retour', (w) => w.faitsShopify.set('#15400', { retourExistant: true }), 'commande_deja_traitee'],
      ['article remboursé', (w) => w.faitsShopify.set('#15400', { articleRembourse: true }), 'commande_deja_traitee'],
      ['annulée', (w) => w.faitsShopify.set('#15400', { annulee: true }), 'commande_deja_traitee'],
      ['absente de Shopify', (w) => w.faitsShopify.delete('#15400'), 'commande_deja_traitee'],
      ['colis repassé à 40', (w) => w.suivis.set('#15400', { etats: [40, 40], colise: false, colis: COLIS_SUIVI }), 'etat_change'],
      ['un colis sur deux livré', (w) => w.suivis.set('#15400', { etats: [90, 90, 70], colise: false, colis: [...COLIS_SUIVI, ...COLIS_SUIVI] }), 'etat_change'],
      ['commande sans colis', (w) => w.suivis.set('#15400', { etats: [90], colise: false, colis: [] }), 'etat_change'],
      ['absente de Futurlog', (w) => w.suivis.delete('#15400'), 'etat_change'],
    ];
    for (const [nom, poser, detail] of cas) {
      const w = monde({ params: OUVERTS_LOT6 });
      const l = await planifie(w, 'd', 'T16', { sortie: sortieT16 });
      livreeSansSuite(w);
      poser(w);
      await w.ecriture.executerDus();
      assert.deepEqual([l.statut, l.detail, w.envoyes.length], ['annule', detail, 0], nom);
      assert.equal(w.exceptions.at(-1)?.motif, `envoi_annule_${detail}`, nom);
    }
  });

  it('T16 : lecture Futurlog en échec à l\'envoi : rien ne part, la ligne reste planifiée', async () => {
    const w = monde({ params: OUVERTS_LOT6 });
    const l = await planifie(w, 'd', 'T16', { sortie: sortieT16 });
    livreeSansSuite(w);
    w.suivis.set('#15400', new Error('panne'));
    await w.ecriture.executerDus();
    assert.deepEqual([l.statut, w.envoyes.length, w.ecriture.comptes.envoi_lecture_suivi_en_echec], ['planifie', 0, 1]);
  });

  it('T18 parti : ligne envoye et exception reponse_attente_suite_equipe dans la même écriture (issueEtException)', async () => {
    const w = monde({ params: OUVERTS_LOT6 });
    const transactions: string[] = [];
    const vraie = w.depot.issueEtException;
    w.depot.issueEtException = async (id, issue, e, depuis) => { transactions.push(`${issue.statut}:${e.motif}`); return vraie(id, issue, e, depuis); };
    const l = await planifie(w, 'p1', 'T18', { sortie: { motif: 'partenariat_reponse_attente' } });
    await w.ecriture.executerDus();
    assert.deepEqual([w.envoyes.length, l.statut, l.modele], [1, 'envoye', 'client-partenariat-attente.fr.md']);
    assert.deepEqual(transactions, ['envoye:reponse_attente_suite_equipe']);
    assert.deepEqual([attenteDe(w, l)?.motif, attenteDe(w, l)?.urgente, attenteDe(w, l)?.demandeurHache], ['reponse_attente_suite_equipe', false, hacherDemandeur(CLIENTE)]);
  });

  it('T16 parti : ligne envoye, n° de commande rendu, aucune exception (la demande de photos attend la réponse de la cliente)', async () => {
    const w = monde({ params: OUVERTS_LOT6 });
    let issueEtException = 0;
    const vraie = w.depot.issueEtException;
    w.depot.issueEtException = async (id, issue, e, depuis) => { issueEtException++; return vraie(id, issue, e, depuis); };
    const l = await planifie(w, 'd1', 'T16', { sortie: sortieT16 });
    livreeSansSuite(w);
    await w.ecriture.executerDus();
    assert.deepEqual([w.envoyes.length, l.statut, l.modele, l.commande], [1, 'envoye', 'client-produit-defectueux-photos.fr.md', '#15400']);
    assert.deepEqual(w.suivisLus, ['#15400']);
    assert.equal(issueEtException, 0);
    assert.deepEqual(w.exceptions, []);
  });

  it('modes mode_produit_defectueux et mode_partenariat absents : mode effectif ombre (modesFluxDeLignes), rien planifié (mutant : FLUX_DU_CODE vers flux_1)', async () => {
    assert.deepEqual([FLUX_DU_CODE.T16, FLUX_DU_CODE.T18], ['produit_defectueux', 'partenariat']);
    const modes = modesFluxDeLignes(REGLAGES_OUVERTS.map(([cle, valeur]) => ({ cle, valeur })));
    for (const [code, extra] of [['T16', sortieT16], ['T18', { motif: 'partenariat_reponse_attente' }]] as const) {
      const w = monde();
      const s = sortie(code, extra);
      const mode = modeEffectif(modeDeValeur('mode_cron', 'envoi'), s, modes);
      assert.equal(mode, 'ombre', code);
      w.fils.f = filClient('f');
      await w.planifier(contexte('f', s, { mode }));
      assert.deepEqual([w.envois.length, w.appels], [0, []], code);
      // Mode du flux ouvert : la même décision est planifiée (le refus vient bien du mode du flux).
      const ouvert = modeEffectif(modeDeValeur('mode_cron', 'envoi'), s, modesFluxDeLignes(OUVERTS_LOT6.map(([cle, valeur]) => ({ cle, valeur }))));
      assert.equal(ouvert, 'envoi', code);
    }
  });

  it('ligne déjà planifiée, mode du flux refermé avant l\'envoi : report mode_flux, rien ne part, aucune exception d\'attente', async () => {
    for (const [code, extra] of [['T16', sortieT16], ['T18', { motif: 'partenariat_reponse_attente' }]] as const) {
      const w = monde();
      const l = await planifie(w, 'r', code, { sortie: extra });
      if (code === 'T16') livreeSansSuite(w); // faits relus conformes : le report vient bien du mode du flux
      await w.ecriture.executerDus();
      assert.deepEqual([w.envoyes.length, l.statut, w.ecriture.comptes.envoi_report_mode_flux], [0, 'planifie', 1], code);
      assert.deepEqual(w.exceptions, [], code);
    }
  });
});

// --- F2 et F3 après validation humaine (migration 0038) ---
// Le vrai module d'écriture, une validation posée comme la lirait store/validations.ts, des pièces relues dans un Gmail factice. Données fictives.
describe('F2 et F3 après validation humaine : relecture complète, un seul ticket, pièces vérifiées', () => {
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6]);
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9]);
  const expedition = { numero: '#15400', etat: 'Livrée', codeEtat: 90, lignesCommande: null, colis: [{ transporteur: 'CPR_STD', numeroSuivi: 'S1', urlSuivi: null, dateExpedition: '2026-11-03', etat: null, codeEtat: 90, lignes: null }] } as ExpeditionFuturlog;
  const LIVRE: SuiviRelu = { etats: [90, 90], colise: true, colis: [{ numeroSuivi: 'S1', url: null, dateExpedition: '2026-11-03' }] };
  const F2_SAISIE = { sku: 'LL1274980', quantite: '1', produit_et_quantite_commandes: '1 × Teinte brune', produit_et_quantite_recus: '1 × Teinte blonde' };

  // Fil : le message cité (c1, texte de la cliente), puis le message des pièces (c2, le dernier, celui que l'équipe a vu et que le passage décide).
  function dossier(w: Monde, code: 'F2' | 'F3', filId = 'v1'): ContexteDecision {
    const c1 = { ...message({ id: `${filId}-c1`, date: '2026-11-09T08:00:00Z' }), texte: 'J\'ai reçu la mauvaise teinte.' };
    const c2 = {
      ...message({ id: `${filId}-c2`, date: '2026-11-09T09:00:00Z' }), texte: 'Voici les photos', piecesJointes: true,
      pieces: [{ cle: '2', nom: 'IMG_0001.jpeg', type: 'image/jpeg', taille: JPEG.byteLength, attachmentId: 'a1', enLigne: false, emailJoint: false }],
    };
    w.fils[filId] = { id: filId, messages: [c1, c2] };
    w.octets.set(`${filId}-c2/a1`, JPEG);
    w.suivis.set('#15400', LIVRE);
    w.faitsShopify.set('#15400', {}); // commande présente dans Shopify, ni annulée, ni remboursée, sans retour (relue avant le ticket)
    w.validations.set(filId, {
      id: 1, dossierId: 1, filId, codeAction: code, commande: '#15400', auteur: 'membre@exemple.test', messageVu: `${filId}-c2`,
      messageCite: code === 'F2' ? `${filId}-c1` : null, creeLe: PARIS_11H,
      variables: code === 'F2' ? F2_SAISIE : { date_livraison: '05/11/2026', signature_livraison: 'sans signature' },
      pieces: [{ message: `${filId}-c2`, partie: '2', rang: 1, fichier: 'piece-1.jpg', format: 'jpeg', taille: JPEG.byteLength }],
    });
    const s = code === 'F2' ? sortie('T5', { actions: ['F2'], motif: 'dossier_valide_f2_t5' }) : { ...sortie('T8', { actions: ['F3'], motif: 'dossier_valide_f3_t8', regle: 'R11 c, flux 4 étape 7' }), modele: null, codeMessage: null }; // F3 seul, comme le routeur (lot C)
    // Entrée du routeur réduite au dossier : le n° du cas (numeroDuCas) est celui du dossier validé, le routeur n'en retient aucun.
    return contexte(filId, s, { messageGmail: `${filId}-c2`, expeditions: [expedition], entree: { fil: { numeroDossier: '#15400' } } as ContexteDecision['entree'] });
  }
  const motifs = (w: Monde): string[] => w.exceptions.map((e) => e.motif);

  it('F2 : ticket créé avec le texte du modèle n° 2 (valeurs saisies, message cité relu), la pièce relue sous un nom généré ; puis T5 planifié ; un second clic ne crée rien', async () => {
    const w = monde();
    await w.planifier(dossier(w, 'F2'));
    assert.deepEqual(w.appels, ['lireFil', 'lirePiece', 'lireFil', 'creerTicket', 'planifier'], 'tout est relu avant l\'appel (le fil encore après les pièces), l\'e-mail suit le ticket');
    assert.deepEqual(w.tickets.map((t) => [t.commande, t.codeAction, t.statut, t.ticketFuturlog]), [['#15400', 'F2', 'cree', '106700']]);
    const t = w.ticketsCrees[0]!;
    assert.equal(t.sujet, 'Réclamation – Erreur de préparation – Commande n°#15400 – SKU LL1274980');
    assert.match(t.message, /La cliente avait commandé 1 × Teinte brune, mais a reçu 1 × Teinte blonde\./);
    assert.match(t.message, /^À réexpédier :\n- SKU LL1274980 × 1$/m);
    assert.match(t.message, /Message de la cliente :\n\nJ'ai reçu la mauvaise teinte\.\n/);
    assert.deepEqual(t.pieces.map((p) => [p.nom, p.contenu]), [['piece-1.jpg', JPEG]]);
    assert.doesNotMatch(`${t.sujet}${t.message}${t.pieces.map((p) => p.nom).join()}`, /IMG_0001|TEST/);
    assert.deepEqual(w.envois.map((e) => [e.codeMessage, e.statut, e.actions]), [['T5', 'planifie', ['F2']]]);
    // Second clic, passage relancé : la validation est lue « déjà ticket », aucune lecture de pièce, aucun appel.
    await w.planifier(dossier(w, 'F2'));
    assert.deepEqual([w.ticketsCrees.length, w.piecesLues.length, w.ecriture.comptes.ticket_deja_ligne, motifs(w)], [1, 1, 1, ['ticket_deja_ligne']]);
  });

  it('F3 : livré (90) relu, transporteur et n° de suivi du colis, date et signature saisies ; aucun e-mail planifié (F3 seul, lot C)', async () => {
    const w = monde();
    await w.planifier(dossier(w, 'F3'));
    assert.deepEqual(w.suivisLus, ['#15400']);
    const t = w.ticketsCrees[0]!;
    assert.equal(t.sujet, 'Réclamation livraison – Colis livré non reçu – Commande n° #15400');
    assert.match(t.message, /Transporteur : CPR_STD\nNuméro de suivi : S1\nDate de livraison indiquée : 05\/11\/2026\nLivraison avec ou sans signature : sans signature/);
    assert.deepEqual([w.tickets.map((x) => [x.codeAction, x.statut]), w.envois], [[['F3', 'cree']], []]);
  });

  it('F3 hors état 90 relu (le colis n\'est plus livré, ou suivi absent) : aucun ticket, exception nommée ; Futurlog illisible : idem ; accès refusé : arrêt', async () => {
    for (const [nom, suivi, motif] of [
      ['en transit', { ...LIVRE, etats: [40, 40] as number[] }, 'ticket_etat_change'],
      ['absent', null, 'ticket_etat_change'],
      ['illisible', new Error('coupure'), 'ticket_suivi_illisible'],
    ] as const) {
      const w = monde();
      const c = dossier(w, 'F3');
      if (suivi === null) w.suivis.delete('#15400');
      else w.suivis.set('#15400', suivi);
      await w.planifier(c);
      assert.deepEqual([w.ticketsCrees.length, w.tickets.length, w.envois.length, motifs(w)], [0, 0, 0, [motif]], nom);
    }
    const v = monde();
    const c = dossier(v, 'F3');
    v.suivis.set('#15400', new ErreurAuthFuturlog(401, 'clé refusée', 'HTTP_401'));
    await assert.rejects(v.planifier(c), ErreurAuthFuturlog);
    assert.equal(v.ticketsCrees.length, 0);
  });

  // Revue adverse du 2026-11-17, tour 2 (défaut C) : la commande est relue dans Shopify juste avant le ticket, comme pour T13 et T16.
  it('F2 et F3 : commande annulée, remboursée, avec un retour, un article remboursé ou absente de Shopify à l\'exécution : aucun ticket, aucune ligne, exception nommée ; illisible : idem ; accès refusé : arrêt', async () => {
    for (const code of ['F2', 'F3'] as const) {
      for (const [nom, faits, motif] of [
        ['annulée', { annulee: true }, 'ticket_commande_deja_traitee'],
        ['remboursée', { remboursement: true }, 'ticket_commande_deja_traitee'],
        ['retour', { retourExistant: true }, 'ticket_commande_deja_traitee'],
        ['article remboursé', { articleRembourse: true }, 'ticket_commande_deja_traitee'],
        ['absente de Shopify', null, 'ticket_commande_deja_traitee'],
        ['illisible', new Error('coupure'), 'ticket_commande_illisible'],
      ] as const) {
        const w = monde();
        const c = dossier(w, code);
        if (faits === null) w.faitsShopify.delete('#15400');
        else w.faitsShopify.set('#15400', faits);
        await w.planifier(c);
        assert.deepEqual([w.shopifyLus, w.ticketsCrees.length, w.tickets.length, w.envois.length, motifs(w)], [['#15400'], 0, 0, 0, [motif]], `${code} ${nom}`);
        assert.ok(!w.appels.includes('creerTicket'), `${code} ${nom}`);
      }
      // Témoin : la même commande saine relue donne le ticket (la relecture ne bloque pas le cas nominal).
      const t = monde();
      await t.planifier(dossier(t, code));
      assert.deepEqual([t.shopifyLus, t.tickets.map((x) => x.codeAction), motifs(t)], [['#15400'], [code], []], code);
      const v = monde();
      const c = dossier(v, code);
      v.faitsShopify.set('#15400', new ErreurAuthShopify(401, 'jeton refusé'));
      await assert.rejects(v.planifier(c), ErreurAuthShopify);
      assert.equal(v.ticketsCrees.length, 0);
    }
  });

  it('réglages fermés (envoi coupé, flux en ombre, interrupteur, disjoncteur) : aucune ligne ticket, aucun appel, exception ticket_reglages_fermes', async () => {
    for (const [nom, params] of [
      ['envoi coupé', REGLAGES_OUVERTS.filter(([c]) => c !== 'envoi_actif')],
      ['flux 3 en ombre', REGLAGES_OUVERTS.filter(([c]) => c !== 'mode_flux_3')],
      ['interrupteur', [...REGLAGES_OUVERTS, ['interrupteur_arret', 'oui']]],
      ['disjoncteur', [...REGLAGES_OUVERTS, ['disjoncteur_flux_3', 'ouvert']]],
    ] as [string, [string, string][]][]) {
      const w = monde({ params });
      await w.planifier(dossier(w, 'F2'));
      assert.deepEqual([w.ticketsCrees.length, w.tickets.length, w.envois.length, w.ecriture.comptes.ticket_reglages_fermes, motifs(w)], [0, 0, 0, 1, ['ticket_reglages_fermes']], nom);
    }
  });

  it('pièce changée, absente ou illisible : aucun ticket ni ligne, exception nommée ; Gmail refuse l\'accès : arrêt', async () => {
    const pannes: [string, (w: Monde) => void, string][] = [
      ['taille changée', (w) => w.octets.set('v1-c2/a1', new Uint8Array([...JPEG, 0])), 'piece_changee'],
      ['format changé (même taille)', (w) => w.octets.set('v1-c2/a1', PNG), 'piece_changee'],
      ['contenu inconnu', (w) => w.octets.set('v1-c2/a1', new Uint8Array(JPEG.byteLength)), 'piece_changee'],
      ['partie retirée du message', (w) => { (w.fils.v1!.messages[1]!.pieces = []); }, 'piece_absente'],
      ['courriel joint à sa place', (w) => { w.fils.v1!.messages[1]!.pieces![0]!.emailJoint = true; }, 'piece_absente'],
      ['lecture en échec', (w) => w.octets.set('v1-c2/a1', new ErreurGmail(500, 'panne', 'backendError')), 'piece_illisible'],
    ];
    for (const [nom, panne, motif] of pannes) {
      const w = monde();
      const c = dossier(w, 'F2');
      panne(w);
      await w.planifier(c);
      assert.deepEqual([w.ticketsCrees.length, w.tickets.length, w.envois.length, motifs(w)], [0, 0, 0, [motif]], nom);
    }
    const v = monde();
    const c = dossier(v, 'F2');
    v.octets.set('v1-c2/a1', new ErreurGmail(401, 'jeton', 'authError'));
    await assert.rejects(v.planifier(c), ErreurGmail);
    assert.equal(v.ticketsCrees.length, 0);
  });

  it('fil repris ou périmé : message après la validation, décision sur un autre message, fil HUMAIN en base, fil illisible ; aucun ticket', async () => {
    const cas: [string, (w: Monde, c: ContexteDecision) => ContexteDecision, string][] = [
      ['nouveau message de la cliente', (w, c) => { w.fils.v1!.messages.push(message({ id: 'v1-c3', date: '2026-11-09T10:00:00Z' })); return c; }, 'validation_perimee'],
      ['réponse de l\'équipe dans Gmail', (w, c) => { w.fils.v1!.messages.push(message({ id: 'v1-e1', de: BOITE, labelIds: ['SENT'], date: '2026-11-09T10:00:00Z' })); return c; }, 'validation_perimee'],
      ['message vu absent du fil', (w, c) => { w.fils.v1!.messages.splice(1, 1); return c; }, 'validation_perimee'],
      ['décision sur un autre message', (_w, c) => ({ ...c, messageGmail: 'v1-c1' }), 'validation_perimee'],
      ['fil illisible', (w, c) => { delete w.fils.v1; return c; }, 'ticket_fil_illisible'],
    ];
    for (const [nom, panne, motif] of cas) {
      const w = monde();
      const c = panne(w, dossier(w, 'F2'));
      await w.planifier(c);
      assert.deepEqual([w.ticketsCrees.length, w.tickets.length, w.envois.length, motifs(w)], [0, 0, 0, [motif]], nom);
    }
    // Revue adverse du 2026-11-17 : un message arrivé PENDANT le téléchargement des pièces (fil relu après elles) ; l'équipe annule la validation ou
    // prend la main pendant ce téléchargement (refus de la réservation, mêmes motifs que les gardes d'avant la relecture).
    const pendant: [string, (w: Monde) => void, string][] = [
      ['message de la cliente pendant le téléchargement', (w) => w.fils.v1!.messages.push(message({ id: 'v1-c3', date: '2026-11-09T10:00:00Z' })), 'validation_perimee'],
      ['validation annulée pendant le téléchargement', (w) => w.validations.clear(), 'ticket_sans_validation'],
      ['« Je m\'en occupe » pendant le téléchargement', (w) => { w.depot.etatFil = async () => 'HUMAIN'; }, 'envoi_annule_fil_repris'],
    ];
    for (const [nom, geste, motif] of pendant) {
      const w = monde();
      const c = dossier(w, 'F2');
      w.surPiece = () => geste(w);
      await w.planifier(c);
      assert.deepEqual([w.ticketsCrees.length, w.tickets.length, w.envois.length, motifs(w)], [0, 0, 0, [motif]], nom);
    }
    // L'équipe a pris la main depuis l'application (état HUMAIN en base) : la garde existante, avant tout ticket.
    const h = monde();
    const c = dossier(h, 'F2');
    h.depot.etatFil = async () => 'HUMAIN';
    await h.planifier(c);
    assert.deepEqual([h.ticketsCrees.length, h.appels.includes('lireFil'), motifs(h)], [0, false, ['envoi_annule_fil_repris']]);
  });

  it('validation absente, d\'un autre code, commande retenue différente, message cité introuvable : aucun ticket', async () => {
    const cas: [string, (w: Monde, c: ContexteDecision) => ContexteDecision, string][] = [
      ['aucune validation', (w, c) => { w.validations.clear(); return c; }, 'ticket_sans_validation'],
      ['validation F3, décision F2', (w, c) => { w.validations.set('v1', { ...w.validations.get('v1')!, codeAction: 'F3' }); return c; }, 'ticket_sans_validation'],
      ['autre n° retenu par le routeur', (_w, c) => ({ ...c, sortie: { ...c.sortie, diagnostic: diagnostic('#15401') } }), 'ticket_commande_differente'],
      ['message cité absent', (w, c) => { w.validations.set('v1', { ...w.validations.get('v1')!, messageCite: 'v1-zz' }); return c; }, 'ticket_message_cite_absent'],
      // Historique cité par la cliente : le Message dépasserait les 10 000 caractères du connecteur ; le rendu le refuse (core/modeles.ts) AVANT la
      // réservation : aucune ligne `prevu` qui finirait en échec, la validation reste reprenable.
      ['message cité trop long', (w, c) => { w.fils.v1!.messages[0]!.texte = 'Mauvaise teinte. '.repeat(600); return c; }, 'ticket_rendu_impossible'],
    ];
    for (const [nom, panne, motif] of cas) {
      const w = monde();
      const c = panne(w, dossier(w, 'F2'));
      await w.planifier(c);
      assert.deepEqual([w.ticketsCrees.length, w.tickets.length, w.envois.length, motifs(w)], [0, 0, 0, [motif]], nom);
    }
  });

  it('issue ambiguë : ticket `ambigu`, exception urgente, aucun e-mail ; jamais rejoué par un second passage', async () => {
    const w = monde();
    w.surTicket.f = async () => {
      throw new ErreurFuturlog(0, 'coupé', 'ticket_ambigu');
    };
    await w.planifier(dossier(w, 'F2'));
    assert.deepEqual([w.tickets[0]!.statut, w.envois.length], ['ambigu', 0]);
    assert.deepEqual(w.exceptions.map((e) => [e.motif, e.urgente]), [['ecriture_futurlog_ambigue', true]]);
    await w.planifier(dossier(w, 'F2'));
    assert.deepEqual([w.ticketsCrees.length, w.envois.length], [1, 0]);
  });

  it('ticket F2 créé puis T5 annulé (nouveau message) : jamais une annulation muette, exception urgente « ticket ouvert, e-mail à faire »', async () => {
    const w = monde();
    await w.planifier(dossier(w, 'F2'));
    w.fils.v1!.messages.push(message({ id: 'v1-c3', date: '2026-11-10T09:00:00Z' }));
    await w.ecriture.executerDus();
    assert.notEqual(w.envois[0]!.statut, 'envoye');
    assert.deepEqual(w.exceptions.map((e) => [e.cle, e.motif, e.urgente]), [[`envoi:${w.envois[0]!.messageId}`, 'ticket_ouvert_email_a_faire', true]]);
  });

  it('réconciliation : un ticket F2 créé sans ligne T5 devient « ticket ouvert, e-mail à faire » ; avec sa ligne T5, rien', async () => {
    const w = monde();
    w.tickets.push({ id: 1, commande: '#15400', codeAction: 'F2', statut: 'cree', detail: null, ticketFuturlog: '1', logId: null, filId: 'v1', decisionId: 3 });
    await w.ecriture.reconcilier();
    assert.deepEqual(w.exceptions.map((e) => [e.cle, e.motif]), [['ticket:1:3', 'ticket_ouvert_email_a_faire']]);
    const v = monde();
    await v.planifier(dossier(v, 'F2'));
    await v.ecriture.reconcilier();
    assert.deepEqual(v.exceptions, [], 'la ligne T5 suit le ticket F2');
  });
});

// --- Réunion Brow.X du 2026-11-30 : T1 (colisée) et T2 (réclamation) donnent le lien de suivi quand il est conforme ---
describe('T1 et T2 à l\'exécution : lien de suivi relu, paragraphe ajouté seulement s\'il est conforme', () => {
  const PHRASE = `Vous pouvez suivre son évolution ici : ${LIEN_SUIVI}.`;
  const COLIS_CONFORME = [{ numeroSuivi: 'SUIVI0001', url: LIEN_SUIVI, dateExpedition: null }];
  const envoyee = async (code: 'T1' | 'T2', relu: Awaited<ReturnType<OutilsEcriture['suivi']>> | Error): Promise<{ w: Monde; l: LigneTest }> => {
    const w = monde();
    w.suivis.set(COMMANDE, relu as never);
    const l = await planifie(w, 'f', code, { sortie: { diagnostic: diagnostic(COMMANDE) } });
    await w.ecriture.executerDus();
    return { w, l };
  };
  for (const code of ['T1', 'T2'] as const) {
    it(`${code} : lien conforme relu, le paragraphe est dans le corps envoyé (rouge avant : aucune lecture du suivi pour ${code})`, async () => {
      const { w, l } = await envoyee(code, { etats: [30, 30], colise: true, colis: COLIS_CONFORME });
      assert.deepEqual([l.statut, l.detail, w.envoyes.length], ['envoye', null, 1]);
      assert.ok(w.envoyes[0]!.texte.includes(PHRASE), 'phrase avec le lien');
      assert.equal(w.envoyes[0]!.texte, corpsDe(code, { numero_commande: COMMANDE, lien_suivi: LIEN_SUIVI }));
      assert.notEqual(w.envoyes[0]!.texte, corpsDe(code, { numero_commande: COMMANDE }));
    });
    for (const [nom, relu] of [
      ['commande absente de Futurlog', null],
      ['lien absent', { etats: [30, 30], colise: true, colis: [{ numeroSuivi: 'SUIVI0001', url: null, dateExpedition: null }] }],
      ['lien d\'un hôte hors liste', { etats: [30, 30], colise: true, colis: [{ numeroSuivi: 'SUIVI0001', url: 'https://suivi.example/SUIVI0001', dateExpedition: null }] }],
      ['lien sans le n° de suivi', { etats: [30, 30], colise: true, colis: [{ numeroSuivi: 'AUTRE', url: LIEN_SUIVI, dateExpedition: null }] }],
      ['lecture du suivi en échec (hors accès refusé)', new Error('réseau')],
    ] as const) {
      it(`${code} : ${nom} : le message part comme avant, sans le paragraphe ni lien vide`, async () => {
        const { w, l } = await envoyee(code, relu as never);
        assert.deepEqual([l.statut, l.detail, w.envoyes.length], ['envoye', null, 1]);
        assert.equal(w.envoyes[0]!.texte, corpsDe(code, { numero_commande: COMMANDE }));
        assert.ok(!w.envoyes[0]!.texte.includes('Vous pouvez suivre'), 'aucune phrase de lien');
        assert.ok(!/https?:\/\//.test(w.envoyes[0]!.texte), 'aucun lien');
      });
    }
  }
});

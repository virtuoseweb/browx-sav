// Module Marketing (lot M1, 2026-11-24 ; docs/application.md §3 ter) : état en base des campagnes, des destinataires et des oppositions.
// Aucune adresse ni nom en base : un destinataire est un identifiant Shopify et l'empreinte HMAC de son adresse (hacherDemandeur, la même que
// dossiers.demandeur_hache, d'où la jointure « dossier SAV ouvert » comme la fiche cliente). Les lectures Shopify et l'envoi Gmail ne passent pas ici :
// l'application lit Shopify pour la planification (lib/marketing.ts), le job (jobs/marketing.ts) pour l'envoi.
//  - Création (brouillon) et planification : administration seule ; planifier exige la case et le nombre de destinataires affiché, recalculé ici.
//  - File : reserverProchain prend UN destinataire `en_attente` sous un verrou du jour (Paris), après avoir relu l'arrêt général et les réglages du
//    module, et compté le quota du jour (en_cours, envoye, simule, echec réservés depuis minuit) ; la ligne passe `en_cours` AVANT tout appel. Une
//    ligne `en_cours` trop vieille (le job est mort après l'appel) devient `echec` : jamais rejouée seule.
//  - Désinscription : opposition par empreinte, idempotente (clé primaire, on conflict do nothing).
//  - Lot M3 : fil Gmail de l'envoi réel noté avec l'issue ; réponses de la cliente relevées dans ce fil (un id Gmail par message, jamais son texte),
//    désinscription demandée en réponse par le chemin de désinscription ; ventes attribuées par jour de Paris, campagne et mode, jour remplacé en entier.
import { and, asc, count, countDistinct, desc, eq, gte, inArray, isNotNull, lt, max, or, sql, sum } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Db } from './db.ts';
import { hacherDemandeur } from './db.ts';
import { closEnSql } from './dossiers.ts';
import { dossiers, fils, journalReglages, parametres } from './schema.ts';
import { marketingAttributions, marketingAttributionsJours, marketingCampagnes, marketingDestinataires, marketingOppositions, marketingReponses } from './schema-marketing.ts';
import type { IssueMarketing, ModeAttributionMarketing, SourceOpposition, StatutCampagneMarketing } from './schema-marketing.ts';
import type { Attribution, EnvoiAttribuable } from '../core/marketing-attribution.ts';
import { bornesDuJour, jourDeParis, jourPlus } from './ventes-calcul.ts';
import { exigerAuteur } from './reglages.ts';
import type { Role } from './reglages.ts';
import { CLE_JOURNAL_MARKETING, CLES_MARKETING, marketingDeValeurs } from '../core/marketing-reglages.ts';
import type { ReglagesMarketing } from '../core/marketing-reglages.ts';
import { RAISONS_EXCLUSION, exclusionDe, validerTexteCampagne } from '../core/marketing.ts';
import type { RaisonExclusion, RefusTexte } from '../core/marketing.ts';
import { ADRESSE } from '../connectors/gmail-adresses.ts';
import { CODES_LISTES } from '../connectors/shopify-marketing.ts';
import type { DestinataireLu, LectureListe } from '../connectors/shopify-marketing.ts';

export { CLE_JOURNAL_MARKETING };
export const EN_COURS_PERIME_MINUTES = 30;
// Raisons propres à la planification (deux fiches Shopify pour une même adresse) en plus de celles du cœur.
export const RAISONS_MARKETING = [...RAISONS_EXCLUSION, 'doublon'] as const;
export type RaisonMarketing = (typeof RAISONS_MARKETING)[number];

export type RefusMarketing = 'reserve_admin' | 'liste_inconnue' | 'campagne_inconnue' | 'deja_planifiee' | 'confirmation_requise' | 'nombre_change' | 'aucun_destinataire'
  | 'arret_general' | 'module_coupe' | 'non_arretable' | RefusTexte;
export type Issue<T = object> = ({ ok: true } & T) | { ok: false; refus: RefusMarketing };

const AUTEUR_ADMIN = (role: Role): boolean => role === 'admin';

// --- Réglages lus en base (le module, l'arrêt général) ---

export async function lireReglagesMarketing(db: Pick<Db, 'select'>): Promise<ReglagesMarketing & { arret: boolean }> {
  const lignes = await db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres)
    .where(inArray(parametres.cle, [...CLES_MARKETING, 'interrupteur_arret']));
  const lire = (cle: string): string | null => lignes.find((l) => l.cle === cle)?.valeur ?? null;
  // L'interrupteur : seul `non` ou l'absence le lèvent (store/db.ts interrupteurDeValeur) ; une valeur abîmée arrête.
  const i = lire('interrupteur_arret');
  return { ...marketingDeValeurs(lire), arret: !(i === null || i === 'non') };
}

// --- Campagnes ---

export interface DemandeBrouillon { role: Role; auteur: string; liste: string; intitule: string; sujet: string; contenu: string }

export async function creerBrouillon(db: Pick<Db, 'insert'>, d: DemandeBrouillon): Promise<Issue<{ id: number }>> {
  if (!AUTEUR_ADMIN(d.role)) return { ok: false, refus: 'reserve_admin' };
  const auteur = exigerAuteur(d.auteur);
  if (!(CODES_LISTES as readonly string[]).includes(d.liste)) return { ok: false, refus: 'liste_inconnue' };
  const v = validerTexteCampagne(d);
  if (!v.ok) return { ok: false, refus: v.refus };
  const [l] = await db.insert(marketingCampagnes).values({ ...v.texte, liste: d.liste, auteur }).returning({ id: marketingCampagnes.id });
  return { ok: true, id: l!.id };
}

export interface CampagneLue {
  id: number; intitule: string; liste: string; sujet: string; contenu: string; statut: StatutCampagneMarketing; auteur: string;
  creeLe: Date; planifieeLe: Date | null; termineeLe: Date | null; arreteeLe: Date | null; nonAbonnees: number | null; partiel: boolean;
}
const colonnesCampagne = {
  id: marketingCampagnes.id, intitule: marketingCampagnes.intitule, liste: marketingCampagnes.liste, sujet: marketingCampagnes.sujet, contenu: marketingCampagnes.contenu,
  statut: marketingCampagnes.statut, auteur: marketingCampagnes.auteur, creeLe: marketingCampagnes.creeLe, planifieeLe: marketingCampagnes.planifieeLe,
  termineeLe: marketingCampagnes.termineeLe, arreteeLe: marketingCampagnes.arreteeLe, nonAbonnees: marketingCampagnes.nonAbonnees, partiel: marketingCampagnes.partiel,
};

export async function lireCampagne(db: Pick<Db, 'select'>, id: number): Promise<CampagneLue | null> {
  const [c] = await db.select(colonnesCampagne).from(marketingCampagnes).where(eq(marketingCampagnes.id, id));
  return c ?? null;
}

export function requeteCampagnesMarketing(db: Pick<Db, 'select'>, limite: number) {
  return db.select(colonnesCampagne).from(marketingCampagnes).orderBy(desc(marketingCampagnes.id)).limit(limite);
}

// Issues comptées par campagne (une requête) : { [campagne]: { [issue]: n } }.
export async function comptesParIssue(db: Pick<Db, 'select'>, ids: number[]): Promise<Map<number, Record<string, number>>> {
  const r = new Map<number, Record<string, number>>();
  if (ids.length === 0) return r;
  const lignes = await db.select({ campagneId: marketingDestinataires.campagneId, issue: marketingDestinataires.issue, n: count() })
    .from(marketingDestinataires).where(inArray(marketingDestinataires.campagneId, ids))
    .groupBy(marketingDestinataires.campagneId, marketingDestinataires.issue);
  for (const l of lignes) {
    const c = r.get(l.campagneId) ?? {};
    c[l.issue] = l.n;
    r.set(l.campagneId, c);
  }
  return r;
}

// --- Exclusions, relues en base pour une liste d'empreintes ---

export interface FaitsEnBase { opposees: Set<string>; dossiersOuverts: Set<string>; recentes: Set<string> }

// `recentes` : empreintes qui ont déjà reçu (envoye) ou peut-être reçu (echec) un e-mail marketing depuis `frequenceJours`, ou qu'une autre exécution
// est en train d'envoyer (en_cours d'une ligne plus ancienne que `saufId`). Une ligne simulée ne compte jamais : rien n'est parti.
export async function faitsEnBase(db: Pick<Db, 'select'>, empreintes: string[], maintenant: Date, frequenceJours: number, saufId: number | null = null): Promise<FaitsEnBase> {
  const uniques = [...new Set(empreintes)];
  const vide = { opposees: new Set<string>(), dossiersOuverts: new Set<string>(), recentes: new Set<string>() };
  if (uniques.length === 0) return vide;
  const depuis = new Date(maintenant.getTime() - frequenceJours * 86_400_000);
  const [opp, dos, rec] = await Promise.all([
    db.select({ e: marketingOppositions.empreinte }).from(marketingOppositions).where(inArray(marketingOppositions.empreinte, uniques)),
    db.select({ e: dossiers.demandeurHache }).from(dossiers).where(and(inArray(dossiers.demandeurHache, uniques), sql`not ${closEnSql(maintenant)}`)),
    db.select({ e: marketingDestinataires.empreinte }).from(marketingDestinataires).where(and(
      inArray(marketingDestinataires.empreinte, uniques),
      sql`((${marketingDestinataires.issue} in ('envoye', 'echec') and ${marketingDestinataires.reserveLe} >= ${depuis.toISOString()}::timestamptz)
        or (${marketingDestinataires.issue} = 'en_cours' and ${saufId === null ? sql`true` : sql`${marketingDestinataires.id} < ${saufId}`}))`,
      saufId === null ? undefined : sql`${marketingDestinataires.id} <> ${saufId}`,
    )),
  ]);
  return {
    opposees: new Set(opp.map((l) => l.e)),
    dossiersOuverts: new Set(dos.flatMap((l) => (l.e === null ? [] : [l.e]))),
    recentes: new Set(rec.flatMap((l) => (l.e === null ? [] : [l.e]))),
  };
}

export interface Evalue { empreinte: string | null; raison: RaisonExclusion | null }

// Raison d'exclusion d'une cliente relue dans Shopify (null : joignable). `boite` : adresse de la boîte SAV.
export function evaluer(d: DestinataireLu | null, boite: string, f: FaitsEnBase): Evalue {
  if (d === null) return { empreinte: null, raison: exclusionDe({ trouvee: false, adresseValide: false, adresseBoite: false, abonnee: false, opposee: false, dossierOuvert: false, recemment: false }) };
  const valide = d.email !== null && ADRESSE.test(d.email);
  const empreinte = valide ? hacherDemandeur(d.email!) : null;
  const raison = exclusionDe({
    trouvee: true, adresseValide: valide, adresseBoite: valide && d.email === boite.trim().toLowerCase(), abonnee: d.consentement === 'SUBSCRIBED',
    opposee: empreinte !== null && f.opposees.has(empreinte), dossierOuvert: empreinte !== null && f.dossiersOuverts.has(empreinte), recemment: empreinte !== null && f.recentes.has(empreinte),
  });
  return { empreinte, raison };
}

export interface Apercu {
  totalListe: number; // clientes de la liste, abonnées ou non
  abonnees: number; // abonnées de la liste (compte exact de Shopify)
  lues: number; // abonnées lues (au plus le plafond)
  partiel: boolean;
  exclusions: Record<RaisonMarketing, number>;
  lignes: { client: string; empreinte: string | null; rang: number; raison: RaisonMarketing | null }[];
  joignables: number;
}

// Aperçu d'une liste : destinataires dans l'ordre de priorité, une raison par exclue ; `non_abonnee` compte aussi les clientes non abonnées de la
// liste (jamais lues). Deux fiches pour une même adresse : la mieux placée reste, l'autre est `doublon`.
export async function calculerApercu(db: Pick<Db, 'select'>, lecture: LectureListe, totalListe: number, boite: string, maintenant: Date, frequenceJours: number): Promise<Apercu> {
  const premiere = lecture.abonnees.map((d) => evaluer(d, boite, { opposees: new Set(), dossiersOuverts: new Set(), recentes: new Set() }));
  const faits = await faitsEnBase(db, premiere.flatMap((e) => (e.empreinte === null ? [] : [e.empreinte])), maintenant, frequenceJours);
  const exclusions = Object.fromEntries(RAISONS_MARKETING.map((r) => [r, 0])) as Record<RaisonMarketing, number>;
  exclusions.non_abonnee = Math.max(0, totalListe - lecture.total);
  const vues = new Set<string>();
  const lignes = lecture.abonnees.map((d, rang) => {
    const e = evaluer(d, boite, faits);
    let raison: RaisonMarketing | null = e.raison;
    if (raison === null && e.empreinte !== null && vues.has(e.empreinte)) raison = 'doublon';
    if (e.empreinte !== null) vues.add(e.empreinte);
    if (raison !== null) exclusions[raison]++;
    return { client: d.id, empreinte: e.empreinte, rang, raison };
  });
  return {
    totalListe, abonnees: lecture.total, lues: lecture.abonnees.length, partiel: lecture.partiel, exclusions, lignes,
    joignables: lignes.filter((l) => l.raison === null).length,
  };
}

export interface DemandePlanification { role: Role; auteur: string; campagneId: number; confirme: boolean; nombre: number | null; apercu: Apercu }

// Planifier : brouillon seulement, case cochée, nombre affiché égal au nombre recalculé ; destinataires écrits (exclus compris, pour le décompte) et
// statut `planifiee` dans une transaction, sous le verrou de la ligne. Journal : `marketing_campagne`, avant = brouillon, après = `<id>:<joignables>`.
export async function planifier(db: Db, d: DemandePlanification): Promise<Issue<{ destinataires: number }>> {
  if (!AUTEUR_ADMIN(d.role)) return { ok: false, refus: 'reserve_admin' };
  const auteur = exigerAuteur(d.auteur);
  if (!d.confirme) return { ok: false, refus: 'confirmation_requise' };
  if (d.nombre !== d.apercu.joignables) return { ok: false, refus: 'nombre_change' };
  if (d.apercu.joignables === 0) return { ok: false, refus: 'aucun_destinataire' };
  return db.transaction(async (tx) => {
    const [c] = await tx.select({ statut: marketingCampagnes.statut }).from(marketingCampagnes).where(eq(marketingCampagnes.id, d.campagneId)).for('update');
    if (c === undefined) return { ok: false, refus: 'campagne_inconnue' } as const;
    if (c.statut !== 'brouillon') return { ok: false, refus: 'deja_planifiee' } as const;
    const lignes = d.apercu.lignes.map((l) => ({
      campagneId: d.campagneId, clientShopify: l.client, empreinte: l.empreinte, rang: l.rang,
      issue: (l.raison === null ? 'en_attente' : `exclu_${l.raison}`) as IssueMarketing,
    }));
    for (let i = 0; i < lignes.length; i += 500) await tx.insert(marketingDestinataires).values(lignes.slice(i, i + 500));
    await tx.update(marketingCampagnes).set({ statut: 'planifiee', planifieeLe: sql`now()`, planifieePar: auteur, nonAbonnees: Math.max(0, d.apercu.totalListe - d.apercu.abonnees), partiel: d.apercu.partiel })
      .where(eq(marketingCampagnes.id, d.campagneId));
    await tx.insert(journalReglages).values({ auteur, cle: CLE_JOURNAL_MARKETING, avant: 'brouillon', apres: `${d.campagneId}:${d.apercu.joignables}`, motif: 'planifiee' });
    return { ok: true, destinataires: d.apercu.joignables } as const;
  });
}

// Arrêter : planifiée ou en cours ; les destinataires en attente restent en attente et ne partiront plus (la file ne prend que les campagnes
// planifiées ou en cours). Toute adresse d'administration ; journalisé.
export async function arreter(db: Db, d: { role: Role; auteur: string; campagneId: number }): Promise<Issue> {
  if (!AUTEUR_ADMIN(d.role)) return { ok: false, refus: 'reserve_admin' };
  const auteur = exigerAuteur(d.auteur);
  return db.transaction(async (tx) => {
    const r = await tx.update(marketingCampagnes).set({ statut: 'arretee', arreteeLe: sql`now()`, arreteePar: auteur })
      .where(and(eq(marketingCampagnes.id, d.campagneId), inArray(marketingCampagnes.statut, ['planifiee', 'en_cours']))).returning({ id: marketingCampagnes.id });
    if (r.length === 0) return { ok: false, refus: 'non_arretable' } as const;
    await tx.insert(journalReglages).values({ auteur, cle: CLE_JOURNAL_MARKETING, avant: 'en_cours', apres: `${d.campagneId}:arretee`, motif: 'arretee' });
    return { ok: true } as const;
  });
}

// --- File d'envoi (jobs/marketing.ts) ---

// Début du jour de Paris qui contient `maintenant`, calculé par Postgres (heure d'été comprise).
const debutJourParis = (maintenant: Date) => sql`(date_trunc('day', ${maintenant.toISOString()}::timestamptz at time zone 'Europe/Paris') at time zone 'Europe/Paris')`;
const ISSUES_DU_QUOTA = ['en_cours', 'envoye', 'simule', 'echec'] as const;

export async function utilisesDuJour(db: Pick<Db, 'select'>, maintenant: Date): Promise<number> {
  const [l] = await db.select({ n: count() }).from(marketingDestinataires)
    .where(and(inArray(marketingDestinataires.issue, [...ISSUES_DU_QUOTA]), sql`${marketingDestinataires.reserveLe} >= ${debutJourParis(maintenant)}`));
  return l?.n ?? 0;
}

export interface Reserve { id: number; campagneId: number; client: string; empreinte: string | null; envoi: ReglagesMarketing['envoi']; frequenceJours: number }
export type Reservation = { etat: 'ok'; ligne: Reserve } | { etat: 'arret' | 'coupe' | 'quota' | 'vide'; utilises: number };

// UN destinataire, sous le verrou du jour : arrêt et module relus, quota compté, ligne passée `en_cours` (avant tout appel), campagne passée `en_cours`.
export async function reserverProchain(db: Db, maintenant: Date): Promise<Reservation> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('browx-sav:marketing:' || (${debutJourParis(maintenant)})::text))`);
    const r = await lireReglagesMarketing(tx);
    const utilises = await utilisesDuJour(tx, maintenant);
    if (r.arret) return { etat: 'arret', utilises } as const;
    if (!r.actif) return { etat: 'coupe', utilises } as const;
    if (utilises >= r.quota) return { etat: 'quota', utilises } as const;
    const [l] = await tx.select({ id: marketingDestinataires.id, campagneId: marketingDestinataires.campagneId, client: marketingDestinataires.clientShopify, empreinte: marketingDestinataires.empreinte })
      .from(marketingDestinataires).innerJoin(marketingCampagnes, eq(marketingCampagnes.id, marketingDestinataires.campagneId))
      .where(and(eq(marketingDestinataires.issue, 'en_attente'), inArray(marketingCampagnes.statut, ['planifiee', 'en_cours'])))
      .orderBy(asc(marketingCampagnes.planifieeLe), asc(marketingCampagnes.id), asc(marketingDestinataires.rang), asc(marketingDestinataires.id))
      .limit(1).for('update', { of: marketingDestinataires, skipLocked: true });
    if (l === undefined) return { etat: 'vide', utilises } as const;
    await tx.update(marketingDestinataires).set({ issue: 'en_cours', reserveLe: maintenant }).where(eq(marketingDestinataires.id, l.id));
    await tx.update(marketingCampagnes).set({ statut: 'en_cours' }).where(and(eq(marketingCampagnes.id, l.campagneId), eq(marketingCampagnes.statut, 'planifiee')));
    return { etat: 'ok', ligne: { ...l, envoi: r.envoi, frequenceJours: r.frequenceJours } } as const;
  });
}

export type IssueFinale = { issue: 'envoye'; gmailId: string; filId?: string | null } | { issue: 'simule' } | { issue: 'echec'; detail: string } | { issue: `exclu_${RaisonExclusion}` };

// Issue d'une ligne réservée : seulement depuis `en_cours` (une ligne déjà conclue n'est jamais réécrite) ; l'empreinte relue à l'envoi remplace celle
// de la planification (l'adresse a pu changer).
export async function noterIssue(db: Pick<Db, 'update'>, id: number, i: IssueFinale, empreinte: string | null, maintenant: Date): Promise<boolean> {
  const r = await db.update(marketingDestinataires).set({
    issue: i.issue, traiteLe: maintenant, empreinte, detail: i.issue === 'echec' ? i.detail : null, gmailId: i.issue === 'envoye' ? i.gmailId : null,
    // Lot M3 : le fil Gmail de l'envoi (la réponse de la cliente y arrive) ; une forme inattendue n'est pas écrite (la réponse ne sera pas reconnue).
    filId: i.issue === 'envoye' && typeof i.filId === 'string' && ID_GMAIL.test(i.filId) ? i.filId : null,
  }).where(and(eq(marketingDestinataires.id, id), eq(marketingDestinataires.issue, 'en_cours'))).returning({ id: marketingDestinataires.id });
  return r.length === 1;
}

// Refus CERTAIN avant tout envoi (lecture Shopify impossible, limite de débit, jeton refusé) : la ligne revient en attente, rien n'est parti.
export async function rendreEnAttente(db: Pick<Db, 'update'>, id: number): Promise<void> {
  await db.update(marketingDestinataires).set({ issue: 'en_attente', reserveLe: null })
    .where(and(eq(marketingDestinataires.id, id), eq(marketingDestinataires.issue, 'en_cours')));
}

// Lignes `en_cours` réservées il y a plus de EN_COURS_PERIME_MINUTES : l'exécution est morte, peut-être après l'appel Gmail. Elles deviennent `echec`
// (issue inconnue, à relire dans la boîte d'envoi), jamais `en_attente`.
export async function perimerEnCours(db: Pick<Db, 'update'>, maintenant: Date): Promise<number> {
  const borne = new Date(maintenant.getTime() - EN_COURS_PERIME_MINUTES * 60_000);
  const r = await db.update(marketingDestinataires).set({ issue: 'echec', detail: 'issue_inconnue', traiteLe: maintenant })
    .where(and(eq(marketingDestinataires.issue, 'en_cours'), sql`${marketingDestinataires.reserveLe} < ${borne.toISOString()}::timestamptz`)).returning({ id: marketingDestinataires.id });
  return r.length;
}

// Campagnes en cours sans destinataire en attente ni en cours : terminées.
export async function terminerCampagnesFinies(db: Pick<Db, 'update'>): Promise<number> {
  const r = await db.update(marketingCampagnes).set({ statut: 'terminee', termineeLe: sql`now()` })
    .where(and(inArray(marketingCampagnes.statut, ['planifiee', 'en_cours']), sql`not exists (select 1 from ${marketingDestinataires} where ${marketingDestinataires.campagneId} = ${marketingCampagnes.id} and ${marketingDestinataires.issue} in ('en_attente', 'en_cours'))`))
    .returning({ id: marketingCampagnes.id });
  return r.length;
}

// --- Désinscription ---

// L'empreinte du destinataire du jeton (déjà vérifié par core/marketing.ts idDuJeton) devient une opposition ; rejouer ne change rien. Rend toujours
// « fait » pour un jeton bien signé : la page ne dit jamais si une adresse existe.
export async function desinscrire(db: Pick<Db, 'select' | 'insert'>, destinataireId: number, source: SourceOpposition): Promise<'fait'> {
  const [d] = await db.select({ e: marketingDestinataires.empreinte }).from(marketingDestinataires).where(eq(marketingDestinataires.id, destinataireId));
  if (d?.e) await db.insert(marketingOppositions).values({ empreinte: d.e, source }).onConflictDoNothing();
  return 'fait';
}

// --- Réponses d'une cliente à un e-mail de campagne (lot M3, core/marketing-reponses.ts) ---
const ID_GMAIL = /^[0-9a-zA-Z_-]{1,64}$/;
export const FILS_A_RELEVER_MAX = 50;

export interface FilARelever { destinataireId: number; campagneId: number; filId: string; envoyeLe: Date; history: string }

// Fils d'e-mails de campagne partis que le passage a lus depuis la dernière relève (historyId du fil, store/schema.ts `fils`, différent de celui
// noté sur le destinataire) : seule source, aucune liste de la boîte. Le plus ancien d'abord.
export async function filsARelever(db: Pick<Db, 'select'>, limite = FILS_A_RELEVER_MAX): Promise<FilARelever[]> {
  const l = await db.select({ destinataireId: marketingDestinataires.id, campagneId: marketingDestinataires.campagneId, filId: marketingDestinataires.filId, envoyeLe: marketingDestinataires.traiteLe, history: fils.historyId })
    .from(marketingDestinataires).innerJoin(fils, eq(fils.id, marketingDestinataires.filId))
    .where(and(eq(marketingDestinataires.issue, 'envoye'), isNotNull(fils.historyId), sql`${marketingDestinataires.filReleve} is distinct from ${fils.historyId}`))
    .orderBy(asc(marketingDestinataires.id)).limit(limite);
  return l.flatMap((x) => (x.filId === null || x.envoyeLe === null || x.history === null ? [] : [{ ...x, filId: x.filId, envoyeLe: x.envoyeLe, history: x.history }]));
}

export interface ReponseRelevee { gmailMessage: string; recuLe: Date; desinscription: boolean }

// Réponses d'un fil (un message par ligne, clé primaire : rejouer n'ajoute rien), désinscription par le chemin existant (desinscrire, source `reponse`)
// pour une réponse nouvelle qui la demande, puis l'historyId relevé. Une transaction : rien n'est noté à moitié.
export async function noterReponses(db: Db, f: FilARelever, reponses: ReponseRelevee[]): Promise<{ nouvelles: number; desinscriptions: number }> {
  return db.transaction(async (tx) => {
    let nouvelles = 0;
    let desinscriptions = 0;
    for (const r of reponses) {
      if (!ID_GMAIL.test(r.gmailMessage)) continue;
      const n = await tx.insert(marketingReponses).values({ gmailMessage: r.gmailMessage, destinataireId: f.destinataireId, campagneId: f.campagneId, filId: f.filId, recuLe: r.recuLe, desinscription: r.desinscription })
        .onConflictDoNothing().returning({ id: marketingReponses.gmailMessage });
      if (n.length === 0) continue;
      nouvelles++;
      if (r.desinscription) {
        await desinscrire(tx, f.destinataireId, 'reponse');
        desinscriptions++;
      }
    }
    await tx.update(marketingDestinataires).set({ filReleve: f.history }).where(eq(marketingDestinataires.id, f.destinataireId));
    return { nouvelles, desinscriptions };
  });
}

export interface ComptesReponses { clientes: number; messages: number; desinscriptions: number }

// Par campagne : clientes qui ont répondu, messages reçus, clientes désinscrites par une réponse (jamais qui).
export async function reponsesParCampagne(db: Pick<Db, 'select'>, ids: number[]): Promise<Map<number, ComptesReponses>> {
  const r = new Map<number, ComptesReponses>();
  if (ids.length === 0) return r;
  const l = await db.select({
    campagneId: marketingReponses.campagneId, clientes: countDistinct(marketingReponses.destinataireId), messages: count(),
    desinscriptions: sql<number>`count(distinct ${marketingReponses.destinataireId}) filter (where ${marketingReponses.desinscription})`.mapWith(Number),
  }).from(marketingReponses).where(inArray(marketingReponses.campagneId, ids)).groupBy(marketingReponses.campagneId);
  for (const x of l) r.set(x.campagneId, { clientes: x.clientes, messages: x.messages, desinscriptions: x.desinscriptions });
  return r;
}

export interface MarqueReponse { campagneId: number; intitule: string; filId: string; recuLe: Date; desinscription: boolean }

// Marques « réponse à la campagne » d'une demande (ses fils) ou d'une cliente (empreinte de son adresse, ou identifiant Shopify) : la dernière réponse par
// fil et campagne, désinscription si l'une d'elles l'a demandée. Aucune donnée de cliente : un intitulé de campagne, une date, un booléen.
async function marques(db: Pick<Db, 'select'>, filtre: SQL): Promise<MarqueReponse[]> {
  const l = await db.select({
    campagneId: marketingReponses.campagneId, intitule: marketingCampagnes.intitule, filId: marketingReponses.filId,
    recuLe: max(marketingReponses.recuLe), desinscription: sql<boolean>`bool_or(${marketingReponses.desinscription})`,
  }).from(marketingReponses)
    .innerJoin(marketingCampagnes, eq(marketingCampagnes.id, marketingReponses.campagneId))
    .innerJoin(marketingDestinataires, eq(marketingDestinataires.id, marketingReponses.destinataireId))
    .where(filtre)
    .groupBy(marketingReponses.campagneId, marketingCampagnes.intitule, marketingReponses.filId)
    .orderBy(desc(max(marketingReponses.recuLe)));
  return l.flatMap((x) => (x.recuLe === null ? [] : [{ ...x, recuLe: x.recuLe, desinscription: x.desinscription === true }]));
}

export async function marquesDesFils(db: Pick<Db, 'select'>, filIds: string[]): Promise<MarqueReponse[]> {
  return filIds.length === 0 ? [] : marques(db, inArray(marketingReponses.filId, filIds));
}

export async function marquesDeLaCliente(db: Pick<Db, 'select'>, c: { empreintes?: string[]; clientShopify?: string | null }): Promise<MarqueReponse[]> {
  const conditions = [
    ...(c.empreintes !== undefined && c.empreintes.length > 0 ? [inArray(marketingDestinataires.empreinte, c.empreintes)] : []),
    ...(c.clientShopify != null && /^[1-9]\d{0,19}$/.test(c.clientShopify) ? [eq(marketingDestinataires.clientShopify, c.clientShopify)] : []),
  ];
  return conditions.length === 0 ? [] : marques(db, or(...conditions)!);
}

// --- Ventes attribuées (lot M3, core/marketing-attribution.ts) ---
export const JOURS_ATTRIBUTION_PAR_EXECUTION = 10;
const JOUR_MS = 86_400_000;

// Jours de Paris à relire dans Shopify : chaque jour d'envoi (réel ou simulé) et les N jours qui suivent, jusqu'à aujourd'hui, sauf ceux déjà relus après la
// fin de leur fenêtre (lu_le ≥ fin du jour + N jours : plus rien ne peut y changer, hors un remboursement tardif, limite dite). Les plus anciens d'abord.
export async function joursAAttribuer(db: Pick<Db, 'select' | 'selectDistinct'>, maintenant: Date, fenetreJours: number, plafond = JOURS_ATTRIBUTION_PAR_EXECUTION): Promise<{ jours: string[]; restants: number }> {
  const envois = await db.selectDistinct({ jour: sql<string>`to_char(${marketingDestinataires.traiteLe} at time zone 'Europe/Paris', 'YYYY-MM-DD')` })
    .from(marketingDestinataires).where(and(inArray(marketingDestinataires.issue, ['envoye', 'simule']), isNotNull(marketingDestinataires.traiteLe)));
  const aujourdhui = jourDeParis(maintenant);
  const voulus = new Set<string>();
  for (const { jour } of envois) for (let i = 0, j = jour; i <= fenetreJours && j <= aujourdhui; i++, j = jourPlus(j, 1)) voulus.add(j);
  if (voulus.size === 0) return { jours: [], restants: 0 };
  const lus = new Map((await db.select({ jour: marketingAttributionsJours.jour, luLe: marketingAttributionsJours.luLe }).from(marketingAttributionsJours)
    .where(inArray(marketingAttributionsJours.jour, [...voulus]))).map((x) => [x.jour, x.luLe]));
  const aLire = [...voulus].filter((j) => {
    const lu = lus.get(j);
    return lu === undefined || lu.getTime() < bornesDuJour(j).fin.getTime() + fenetreJours * JOUR_MS;
  }).sort();
  return { jours: aLire.slice(0, plafond), restants: Math.max(0, aLire.length - plafond) };
}

// Envois réels et simulés aux clientes données, dans [debut − N jours, fin[ : les seuls qui peuvent gagner une commande du jour.
export async function envoisPourAttribution(db: Pick<Db, 'select'>, clients: string[], debut: Date, fin: Date, fenetreJours: number): Promise<EnvoiAttribuable[]> {
  if (clients.length === 0) return [];
  const l = await db.select({ campagneId: marketingDestinataires.campagneId, client: marketingDestinataires.clientShopify, le: marketingDestinataires.traiteLe, issue: marketingDestinataires.issue })
    .from(marketingDestinataires).where(and(
      inArray(marketingDestinataires.issue, ['envoye', 'simule']), inArray(marketingDestinataires.clientShopify, [...new Set(clients)]),
      gte(marketingDestinataires.traiteLe, new Date(debut.getTime() - fenetreJours * JOUR_MS)), lt(marketingDestinataires.traiteLe, fin),
    ));
  return l.flatMap((x) => (x.le === null ? [] : [{ campagneId: x.campagneId, client: x.client, le: x.le, mode: (x.issue === 'envoye' ? 'reel' : 'ombre') as ModeAttributionMarketing }]));
}

// Le jour est REMPLACÉ en entier (calcul idempotent) et marqué relu, dans une transaction, sous un verrou propre à l'attribution (deux exécutions à la fois).
export async function remplacerJourAttribue(db: Db, jour: string, attributions: Attribution[], maintenant: Date, fenetreJours: number): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('browx-sav:marketing:attribution'))`);
    await tx.delete(marketingAttributions).where(eq(marketingAttributions.jour, jour));
    if (attributions.length > 0) {
      await tx.insert(marketingAttributions).values(attributions.map((a) => ({ jour, campagneId: a.campagneId, mode: a.mode, commandes: a.commandes, centimes: a.centimes, sansMontant: a.sansMontant, devise: a.devise })));
    }
    await tx.insert(marketingAttributionsJours).values({ jour, luLe: maintenant, fenetreJours })
      .onConflictDoUpdate({ target: marketingAttributionsJours.jour, set: { luLe: maintenant, fenetreJours } });
  });
}

export interface VentesAttribuees { commandes: number; centimes: number; sansMontant: number; devise: string | null }

// Par campagne et par mode : sommes des jours relus. Absente : aucune commande attribuée (ou jours pas encore relus).
export async function ventesParCampagne(db: Pick<Db, 'select'>, ids: number[]): Promise<Map<number, Partial<Record<ModeAttributionMarketing, VentesAttribuees>>>> {
  const r = new Map<number, Partial<Record<ModeAttributionMarketing, VentesAttribuees>>>();
  if (ids.length === 0) return r;
  const l = await db.select({
    campagneId: marketingAttributions.campagneId, mode: marketingAttributions.mode, commandes: sum(marketingAttributions.commandes).mapWith(Number),
    centimes: sum(marketingAttributions.centimes).mapWith(Number), sansMontant: sum(marketingAttributions.sansMontant).mapWith(Number),
    devises: sql<number>`count(distinct ${marketingAttributions.devise})`.mapWith(Number), devise: max(marketingAttributions.devise),
  }).from(marketingAttributions).where(inArray(marketingAttributions.campagneId, ids)).groupBy(marketingAttributions.campagneId, marketingAttributions.mode);
  for (const x of l) {
    const c = r.get(x.campagneId) ?? {};
    // Deux devises sur les jours (jamais attendu d'une boutique d'une devise) : le montant n'est pas sommé, toutes les commandes passent « sans montant ».
    c[x.mode] = x.devises > 1 ? { commandes: x.commandes, centimes: 0, sansMontant: x.commandes, devise: null } : { commandes: x.commandes, centimes: x.centimes, sansMontant: x.sansMontant, devise: x.devise };
    r.set(x.campagneId, c);
  }
  return r;
}

// Dernière relecture d'un jour dans Shopify (toutes campagnes) : « calculé le ». null : jamais.
export async function derniereAttribution(db: Pick<Db, 'select'>): Promise<Date | null> {
  const [l] = await db.select({ le: max(marketingAttributionsJours.luLe) }).from(marketingAttributionsJours);
  return l?.le ?? null;
}

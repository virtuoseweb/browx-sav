// Dossiers (docs/application.md §3, phase 4 bis) : le cas de support d'un client, rattaché par le passage à chaque décision
// (hors rejeu), dans la transaction de la décision. Aucune lecture ni écriture hors de la base, aucun texte client : un demandeur
// haché, un n° de commande, une clé de flux, un état, des dates.
//
// Règle de rattachement (choisirDossier, dans cet ordre) :
//  1. la décision (même message, même version) a déjà son dossier : elle le garde (un rejeu de la décision n'ouvre rien) ;
//  2. le fil est déjà dans un dossier non clos : il y reste (un fil clos par un nouveau message CLOS y reste aussi, un « merci »
//     n'ouvre pas de dossier) ;
//  3. le fil est un doublon (doublon_rattache, doublon_non_authentifie) : il rejoint le dossier de l'élu de son groupe ;
//  4. même demandeur + même commande + même flux, dossier non clos : ce dossier ; un flux inconnu (null, d'un côté ou de l'autre)
//     s'accorde à tout flux, et le flux exact l'emporte (R11 f, commande_deja_traitee, y trouve le dossier de la commande) ;
//  5. sinon un nouveau dossier.
// Demandeur ou commande inconnus (null) : jamais de fusion par clé (comme R4 : sans demandeur, les fils ne forment pas un client).
// Dossier courant d'un fil (dossierCourant) : un dossier non clos d'abord (un fil n'est jamais « oublié » dans un dossier ouvert parce qu'un
// autre, clos, a un id plus grand), puis le dernier message le plus récent, puis le plus grand id.
// Clôture : un fil à l'état CLOS clôt son dossier (sans producteur aujourd'hui : CLOS_ACTIF de core/route.ts vaut false, le passage ne
// transmet jamais CLOS) ; un dossier sans message depuis JOURS_CLOTURE_DOSSIER jours est clos au
// rattachement suivant (cloreInactifs). Un fil qui reprend après la clôture de son dossier en ouvre un autre.
import type { CheminIdentite } from './schema.ts';
import { and, desc, eq, isNull, lte, sql as sqlBrut } from 'drizzle-orm';
import type { AnyColumn, SQL } from 'drizzle-orm';
import type { EtatFil } from '../core/route/types.ts';
import { ecrireEtatFilRequete, fluxDeDecision, ligneDecision, requeteDecision } from './db.ts';
import type { Db, DecisionEntree } from './db.ts';
import { documentDeLEnvoi, faitsDeLEnvoi } from './document-redaction.ts';
import { photosDejaRecues } from '../core/documents-ia.ts';
import type { PhotoRecue } from '../core/route/pieces.ts';
import { decisions, dossiers, dossiersFils, envois, fils } from './schema.ts';
import { conversations } from './schema-conversations.ts';
import { ETAPES, auReposPourFormule, rattacherTardif } from '../core/conversation.ts';
import { ETATS_OUVERTS_GESTE } from '../core/gestes.ts';
import type { DossierClos, Etape, EtatConversation, LectureReponse } from '../core/conversation.ts';
import { lireConversation, lireReponseEnBase, ticketSansReponseSql } from './conversations.ts';

export const JOURS_CLOTURE_DOSSIER = 30; // à trancher par Simon
const JOUR_MS = 86_400_000;

export interface DossierLu {
  id: number;
  demandeurHache: string | null;
  commande: string | null;
  flux: string | null;
  etat: EtatFil;
  ouvertLe: Date;
  majLe: Date;
  closLe: Date | null;
  // Tranche 3c, garde G13 (H10 c) : une conversation du dossier attend Futurlog. Un tel dossier n'est jamais clos par l'inactivité (ni écrit par
  // requeteCloreInactifs, ni lu clos ici) ; seul clos_le le ferme. Absent : faux (lecteurs qui ne le lisent pas encore, suite G13-LECTURES).
  attenteFuturlog?: boolean;
  // H9, tranche 5 (revue argent) : une fiche de remboursement RÉELLE du dossier attend encore un geste (à valider, ou validée à faire dans Shopify) :
  // Brow.X doit de l'argent, jamais de clôture par l'inactivité (registre, « Fin d'attente »). Absent : faux, comme attenteFuturlog.
  ficheRemboursementOuverte?: boolean;
  // Revue adverse de la vague 7 (CLOTURE-GESTE-OUVERT, décision par délégation, à vérifier par Simon) : un geste RÉEL du dossier (annulation, renvoi, adresse) n'est
  // pas conclu (ETATS_OUVERTS_GESTE) : Brow.X doit encore un colis ou un geste, jamais de clôture par l'inactivité. Absent : faux, comme attenteFuturlog.
  gesteOuvert?: boolean;
}

// Ce que le rattachement sait d'une décision : jamais un texte, seulement le haché, le n° retenu, le flux et l'état du fil.
export interface Evenement {
  filId: string;
  decisionId: number;
  demandeurHache: string | null;
  commande: string | null; // '#15400' : n° retenu du routeur
  flux: string | null; // fluxDeDecision
  etat: EtatFil;
  eluFilId: string | null; // fil élu du groupe de doublons, quand ce fil n'est pas l'élu
}

export function estClos(d: DossierLu, maintenant: Date): boolean {
  return d.closLe !== null || (d.attenteFuturlog !== true && d.ficheRemboursementOuverte !== true && d.gesteOuvert !== true && d.majLe.getTime() <= maintenant.getTime() - JOURS_CLOTURE_DOSSIER * JOUR_MS);
}

// Dossier courant d'un fil parmi tous ceux où il est lié : règle unique du rattachement ; requeteDecision (store/db.ts) la redit en SQL.
export function dossierCourant(duFil: DossierLu[], maintenant: Date): DossierLu | null {
  const ouvert = (d: DossierLu): number => (estClos(d, maintenant) ? 1 : 0);
  return [...duFil].sort((a, b) => ouvert(a) - ouvert(b) || b.majLe.getTime() - a.majLe.getTime() || b.id - a.id)[0] ?? null;
}

// Flux inconnu d'un côté ou de l'autre : compatible ; sinon identiques.
export const fluxCompatible = (a: string | null, b: string | null): boolean => a === null || b === null || a === b;

export interface ContexteChoix {
  deLaDecision: DossierLu | null;
  courantDuFil: DossierLu | null; // dossierCourant du fil
  dossierElu: DossierLu | null; // dossier courant du fil élu, si ce fil est un doublon
  memeDemandeur: DossierLu[]; // dossiers du même demandeur et de la même commande (le tri ci-dessous les départage)
}

export type Choix = { type: 'decision' | 'fil' | 'elu' | 'cle'; dossier: DossierLu } | { type: 'nouveau' };

export function choisirDossier(c: ContexteChoix, e: Evenement, maintenant: Date): Choix {
  if (c.deLaDecision) return { type: 'decision', dossier: c.deLaDecision };
  if (c.courantDuFil && (!estClos(c.courantDuFil, maintenant) || e.etat === 'CLOS')) return { type: 'fil', dossier: c.courantDuFil };
  if (c.dossierElu) return { type: 'elu', dossier: c.dossierElu };
  if (e.demandeurHache !== null && e.commande !== null) {
    const exact = (d: DossierLu): number => (d.flux !== null && d.flux === e.flux ? 0 : 1);
    const candidats = c.memeDemandeur
      .filter((d) => d.demandeurHache === e.demandeurHache && d.commande === e.commande && !estClos(d, maintenant) && fluxCompatible(d.flux, e.flux))
      .sort((a, b) => exact(a) - exact(b) || b.majLe.getTime() - a.majLe.getTime() || b.id - a.id);
    if (candidats[0]) return { type: 'cle', dossier: candidats[0] };
  }
  return { type: 'nouveau' };
}

// Exécuteur de la base, injecté pour que la règle se prouve sans Postgres (store/dossiers.test.ts) ; depotDossiers est le vrai.
export interface DepotDossiers {
  cloreInactifs(maintenant: Date): Promise<void>;
  lire(id: number): Promise<DossierLu | null>;
  dossiersDuFil(filId: string): Promise<DossierLu[]>; // tous les dossiers liés au fil, sans ordre : le choix est dossierCourant
  memeDemandeur(hache: string, commande: string): Promise<DossierLu[]>;
  creer(e: Evenement, maintenant: Date): Promise<number>;
  mettreAJour(id: number, valeurs: { etat?: EtatFil; majLe?: Date; commande?: string | null; flux?: string | null; closLe?: Date | null }): Promise<void>;
  lier(dossierId: number, filId: string): Promise<void>;
  attribuer(decisionId: number, dossierId: number): Promise<void>;
  // RATTACHEMENT-TARDIF-BRANCHEMENT (migration 0045) : dossiers clos du même demandeur et de la même commande, avec l'étape de leur conversation, et
  // écriture du lien `rattache_a`. Absents : aucun rattachement (fausses bases des tests de règle).
  closDuDemandeur?(hache: string, commande: string, maintenant: Date): Promise<DossierClos[]>;
  rattacherA?(dossierId: number, closId: number): Promise<void>;
}

export async function rattacher(depot: DepotDossiers, e: Evenement, dossierDeLaDecision: number | null, maintenant: Date): Promise<{ dossierId: number; type: Choix['type'] }> {
  await depot.cloreInactifs(maintenant);
  const contexte: ContexteChoix = {
    deLaDecision: dossierDeLaDecision === null ? null : await depot.lire(dossierDeLaDecision),
    courantDuFil: dossierCourant(await depot.dossiersDuFil(e.filId), maintenant),
    dossierElu: e.eluFilId === null ? null : dossierCourant(await depot.dossiersDuFil(e.eluFilId), maintenant),
    memeDemandeur: e.demandeurHache === null || e.commande === null ? [] : await depot.memeDemandeur(e.demandeurHache, e.commande),
  };
  const choix = choisirDossier(contexte, e, maintenant);
  let dossierId: number;
  if (choix.type === 'nouveau') {
    // Message tardif : un nouveau dossier s'ouvre (règle 5, inchangée) ; il garde le lien vers le dossier clos du même demandeur et de la même commande
    // (core/conversation.ts rattacherTardif : jamais l'un sans l'autre, le plus récent l'emporte). Lien de lecture seul : ni réouverture, ni route changée.
    const clos = e.demandeurHache === null || e.commande === null || depot.closDuDemandeur === undefined ? [] : await depot.closDuDemandeur(e.demandeurHache, e.commande, maintenant);
    dossierId = await depot.creer(e, maintenant);
    const tardif = rattacherTardif(clos, { demandeurHache: e.demandeurHache, commande: e.commande });
    if (tardif !== null && depot.rattacherA !== undefined) await depot.rattacherA(dossierId, tardif.dossierId);
  } else {
    const d = choix.dossier;
    dossierId = d.id;
    if (choix.type === 'decision') {
      await depot.mettreAJour(d.id, { commande: d.commande ?? e.commande, flux: d.flux ?? e.flux }); // rejeu : ni état ni date
    } else if (choix.type === 'elu') {
      await depot.mettreAJour(d.id, { majLe: maintenant }); // un doublon est un message de plus, il ne change ni l'état ni la clôture
    } else {
      await depot.mettreAJour(d.id, {
        etat: e.etat, majLe: maintenant, commande: d.commande ?? e.commande, flux: d.flux ?? e.flux,
        closLe: e.etat === 'CLOS' ? d.closLe ?? maintenant : d.closLe,
      });
    }
  }
  await depot.lier(dossierId, e.filId);
  await depot.attribuer(e.decisionId, dossierId);
  return { dossierId, type: choix.type };
}

// --- Exécuteur réel ---

type Ex = Pick<Db, 'select' | 'insert' | 'update'>;

// G13 et décision déléguée ATTENTE-FUTURLOG-TICKET-CLOTURE (docs/decisions-delegation.md, H10 c : « Futurlog répond toujours, donc on attend et on
// suit ») : le dossier a une réclamation Futurlog ouverte. Deux sources, une seule règle :
//  - la conversation porte reclamation_depuis (tenue à part de attente_de : une question posée ensuite à la cliente ne la fait pas disparaître) ;
//  - un ticket du dossier attend encore Futurlog (ticketSansReponseSql) : `cree`, ou d'issue inconnue (`prevu`, `ambigu` : il existe peut-être
//    chez Futurlog ; aucun geste ne le lève aujourd'hui, suite LEVEE-TICKET-AMBIGU), et le dernier mail Futurlog DE SON NUMÉRO n'est pas « resolue » reçu après lui. Le « resolue »
//    d'un ticket ne lève jamais un autre ticket du même dossier.
// Un tel dossier n'est JAMAIS clos par l'inactivité, avec ou sans conversation, à J+31 comme à J+90 ; seul clos_le le ferme.
export const reclamationOuverteDe = (dossierId: SQL | AnyColumn): SQL<boolean> => sqlBrut<boolean>`(exists (select 1 from "conversations" "cro" where "cro"."dossier_id" = ${dossierId} and "cro"."reclamation_depuis" is not null) or exists (select 1 from "tickets" "tro" where "tro"."dossier_id" = ${dossierId} and ${sqlBrut.raw(ticketSansReponseSql('tro'))}))`;
const attenteFuturlogSql = reclamationOuverteDe(dossiers.id);
// Fiche de feu vert du remboursement réelle encore ouverte (H9, tranche 5 ; store/remboursements.ts) : registre, « Fin d'attente » : « Jamais de
// clôture quand Brow.X garde un colis ou de l'argent ». Tenue à part de reclamationOuverteDe : ce n'est pas une attente de Futurlog (colonne
// attenteFuturlog). Une fiche d'essai (simulee) ne retient rien.
export const ficheRemboursementOuverteDe = (dossierId: SQL | AnyColumn): SQL<boolean> => sqlBrut<boolean>`exists (select 1 from "fiches_remboursement" "fro" where "fro"."dossier_id" = ${dossierId} and not "fro"."simulee" and "fro"."etat" in ('a_valider', 'a_faire_shopify'))`;
const ficheOuverteSql = ficheRemboursementOuverteDe(dossiers.id);
// CLOTURE-GESTE-OUVERT (revue adverse de la vague 7, à vérifier par Simon) : un geste réel du dossier encore ouvert. Sans lui, un mail « resolue » de Futurlog levait la
// réclamation et le dossier se close à J+31 pendant que le renvoi attendait encore (mesuré). Un geste simulé (ombre) ne retient rien.
export const gesteReelOuvertDe = (dossierId: SQL | AnyColumn): SQL<boolean> => sqlBrut<boolean>`exists (select 1 from "gestes" "gro" where "gro"."dossier_id" = ${dossierId} and not "gro"."simule" and "gro"."etat" in (${sqlBrut.raw(ETATS_OUVERTS_GESTE.map((e) => `'${e}'`).join(', '))}))`;
const gesteOuvertSql = gesteReelOuvertDe(dossiers.id);

// La règle d'estClos en SQL, pour un lecteur qui trie ou filtre les dossiers clos : closDuDemandeur (ci-dessous), la liste des demandes de
// l'application (application/lib/demandes-base.ts closeEnBase) et, depuis G13-LECTURES (2026-11-19), la vue client (store/vue-client.ts), la relecture
// des fils (store/dernier-auteur.ts) et l'aperçu des campagnes (store/campagnes.ts). `id` et les colonnes du dossier lu (alias d'une requête brute compris).
export function closEnSql(maintenant: Date, c: { id: SQL | AnyColumn; closLe: SQL | AnyColumn; majLe: SQL | AnyColumn } = dossiers): SQL<boolean> {
  const borne = new Date(maintenant.getTime() - JOURS_CLOTURE_DOSSIER * JOUR_MS);
  return sqlBrut<boolean>`(${c.closLe} is not null or (${c.majLe} <= ${borne.toISOString()}::timestamptz and not ${reclamationOuverteDe(c.id)} and not ${ficheRemboursementOuverteDe(c.id)} and not ${gesteReelOuvertDe(c.id)}))`;
}
export { attenteFuturlogSql };

const colonnes = {
  id: dossiers.id, demandeurHache: dossiers.demandeurHache, commande: dossiers.commande, flux: dossiers.flux, etat: dossiers.etat,
  ouvertLe: dossiers.ouvertLe, majLe: dossiers.majLe, closLe: dossiers.closLe, attenteFuturlog: attenteFuturlogSql,
  ficheRemboursementOuverte: ficheOuverteSql, gesteOuvert: gesteOuvertSql,
};

export function requeteCloreInactifs(db: Pick<Db, 'update'>, maintenant: Date) {
  const limite = new Date(maintenant.getTime() - JOURS_CLOTURE_DOSSIER * JOUR_MS);
  // Comparaison par les colonnes (jamais une Date interpolée dans du SQL brut) ; la clôture est datée de l'échéance, pas de la découverte.
  return db.update(dossiers).set({ closLe: sqlBrut`${dossiers.majLe} + make_interval(days => ${JOURS_CLOTURE_DOSSIER})` })
    .where(and(isNull(dossiers.closLe), lte(dossiers.majLe, limite), sqlBrut`not ${attenteFuturlogSql}`, sqlBrut`not ${ficheOuverteSql}`, sqlBrut`not ${gesteOuvertSql}`));
}

// RATTACHEMENT-TARDIF-LECTURE (lot C, 2026-11-19) : le lien `rattache_a` dans les deux sens, lu par la page de la demande. `suiteDe` : la demande
// close que celle-ci reprend ; `reprisesDans` : les demandes qui reprennent celle-ci (la plus récente d'abord).
export async function lireRattachements(db: Pick<Db, 'select'>, id: number): Promise<{ suiteDe: number | null; reprisesDans: number[] }> {
  const [[d], reprises] = await Promise.all([
    db.select({ rattacheA: dossiers.rattacheA }).from(dossiers).where(eq(dossiers.id, id)),
    db.select({ id: dossiers.id }).from(dossiers).where(eq(dossiers.rattacheA, id)).orderBy(sqlBrut`${dossiers.id} desc`),
  ]);
  return { suiteDe: d?.rattacheA ?? null, reprisesDans: reprises.map((r) => r.id) };
}

export function requeteDossiersDuFil(db: Pick<Db, 'select'>, filId: string) {
  return db.select(colonnes).from(dossiersFils).innerJoin(dossiers, eq(dossiers.id, dossiersFils.dossierId)).where(eq(dossiersFils.filId, filId));
}

export function requeteMemeDemandeur(db: Pick<Db, 'select'>, hache: string, commande: string) {
  return db.select(colonnes).from(dossiers).where(and(eq(dossiers.demandeurHache, hache), eq(dossiers.commande, commande), isNull(dossiers.closLe)));
}

export function depotDossiers(db: Ex): DepotDossiers {
  return {
    async cloreInactifs(maintenant) {
      await requeteCloreInactifs(db, maintenant);
    },
    async lire(id) {
      return (await db.select(colonnes).from(dossiers).where(eq(dossiers.id, id)))[0] ?? null;
    },
    dossiersDuFil: (filId) => requeteDossiersDuFil(db, filId),
    memeDemandeur: (hache, commande) => requeteMemeDemandeur(db, hache, commande),
    async creer(e, maintenant) {
      const [ligne] = await db.insert(dossiers).values({
        demandeurHache: e.demandeurHache, commande: e.commande, flux: e.flux, etat: e.etat, ouvertLe: maintenant, majLe: maintenant,
        closLe: e.etat === 'CLOS' ? maintenant : null,
      }).returning({ id: dossiers.id });
      return ligne!.id;
    },
    async mettreAJour(id, valeurs) {
      await db.update(dossiers).set(valeurs).where(eq(dossiers.id, id));
    },
    async lier(dossierId, filId) {
      await db.insert(dossiersFils).values({ dossierId, filId }).onConflictDoNothing();
    },
    async attribuer(decisionId, dossierId) {
      await db.update(decisions).set({ dossierId }).where(eq(decisions.id, decisionId));
    },
    async closDuDemandeur(hache, commande, maintenant) {
      const l = await db.select({ id: dossiers.id, demandeurHache: dossiers.demandeurHache, commande: dossiers.commande, closLe: dossiers.closLe, majLe: dossiers.majLe, etape: conversations.etape })
        .from(dossiers).leftJoin(conversations, eq(conversations.dossierId, dossiers.id))
        .where(and(eq(dossiers.demandeurHache, hache), eq(dossiers.commande, commande), closEnSql(maintenant)));
      return l.map((d) => ({
        id: d.id, demandeurHache: d.demandeurHache, commande: d.commande, closLe: d.closLe ?? new Date(d.majLe.getTime() + JOURS_CLOTURE_DOSSIER * JOUR_MS),
        etape: (ETAPES as readonly string[]).includes(d.etape ?? '') ? d.etape as Etape : 'close',
      }));
    },
    async rattacherA(dossierId, closId) {
      await db.update(dossiers).set({ rattacheA: closId }).where(eq(dossiers.id, dossierId));
    },
  };
}

// Lot L4 (D-C1, D-C8) : conversation du dossier courant du fil, pour le routeur (jobs/entree.ts EtatStocke.conversation ; branché au passage par le
// lot L5). Dossier courant : le seul dossier non clos du fil (closEnSql) ; aucun, plusieurs (lecture ambiguë) ou aucune conversation : null.
// `attente` : conversation non gelée qui attend la cliente, avec le modèle attendu et la commande du dossier. `auRepos` : rien en cours, au sens de
// core/conversation.ts auReposPourFormule, ET aucune réclamation Futurlog ni fiche de remboursement ouverte sur le dossier.
export async function conversationDuFil(db: Pick<Db, 'select'>, filId: string, maintenant: Date): Promise<{ attente: { modele: string; commande: string | null; photosDejaRecues?: PhotoRecue[] } | null; auRepos: boolean } | null> {
  const ouverts = await db.select({ id: dossiers.id, commande: dossiers.commande, reclamation: attenteFuturlogSql, fiche: ficheOuverteSql })
    .from(dossiersFils).innerJoin(dossiers, eq(dossiers.id, dossiersFils.dossierId))
    .where(and(eq(dossiersFils.filId, filId), sqlBrut`not ${closEnSql(maintenant)}`));
  if (ouverts.length !== 1) return null;
  const d = ouverts[0]!;
  const c = await lireConversation(db, d.id);
  if (c === null) return null;
  const e = c.etat;
  const attend = !e.gelee && e.attenteDe === 'cliente' ? e.modeleAttendu : null;
  return {
    attente: attend === null ? null : { modele: attend, ...(await questionPosee(db, d, attend)) },
    auRepos: auReposPourFormule(e) && d.reclamation !== true && d.fiche !== true,
  };
}

// DOCUMENTS-IA-1223 : commande du document joint à une réponse de l'IA (celle de l'envoi, posée sur le dossier sans commande quand il part : store/conversations.ts
// produireEnvoi). Dossier d'une autre commande : null, aucune attente (une personne regarde). Avec elle, les photos déjà reçues, que cette réponse n'a pas redemandées.
async function questionPosee(db: Pick<Db, 'select'>, d: { id: number; commande: string | null }, modele: string): Promise<{ commande: string | null; photosDejaRecues?: PhotoRecue[] }> {
  const [q] = await db.select({ commande: envois.commande, faits: faitsDeLEnvoi }).from(envois)
    .where(and(eq(envois.dossierId, d.id), eq(envois.statut, 'envoye'), sqlBrut`${documentDeLEnvoi} = ${modele}`)).orderBy(desc(envois.envoyeLe), desc(envois.id)).limit(1);
  if (q === undefined) return { commande: d.commande };
  const photos = photosDejaRecues(q.faits);
  return { commande: q.commande === d.commande ? d.commande : null, ...(photos.length === 0 ? {} : { photosDejaRecues: photos }) };
}

export interface ContexteRattachement {
  maintenant: Date;
  etatDossier?: EtatFil; // état que le routeur a vu pour le fil (AUTO après un envoi) ; absent : l'état écrit pour le fil
  eluFilId: string | null; // fil élu du groupe de doublons du passage, null si ce fil est seul ou est l'élu
  // Lot S4 : n° de rattachement d'un fil décidé AVANT le calcul du n° retenu (fil_humain, R11 a : core/route.ts, étape 2), donc sans n° dans sa décision. Il ne sert
  // qu'à choisir le dossier (règle 4 de choisirDossier), jamais écrit dans la décision. Absent ou null : la décision garde son n° retenu, ou aucun.
  numeroDeRattachement?: string | null;
  historyId?: string | null; // historyId Gmail de la lecture complète (threads.get), gardé avec l'état du fil (lecture incrémentale) ; absent : null
  // Lot L16 : commandes Shopify trouvées pour le demandeur (lues par le passage pour le routeur) ; null ou absent : non lu. Écrit sur la décision
  // dans la même transaction, y compris à la redécision d'un message (l'upsert de store/db.ts ne connaît pas cette colonne).
  clientConnu?: boolean | null;
  // Lot « identité de la cliente » : client Shopify et commandes retrouvées (jobs/identite.ts), libellé canonique de la catégorie du formulaire.
  // Écrits sur la décision comme clientConnu ; absents : null. Ne modifient jamais la décision du routeur (déjà calculée).
  identite?: { clientShopifyId: string | null; commandesRetrouvees: string[]; retrouvePar: CheminIdentite } | null;
  categorieFormulaire?: string | null;
  // LECTURE-REPONSE-BRANCHEMENT (G14) : le message de la cliente lu dans l'état de la conversation de son dossier (core/conversation.ts lireReponse),
  // dans cette transaction (store/conversations.ts lireReponseEnBase). `lire` garde le texte en mémoire, jamais écrit ; `langue` : celle du
  // classifieur ; `le` : réception du message. Absent (rejeu, fil illisible) : aucune lecture.
  // `reprise` (D-C2, lot L4) : core/conversation.ts repriseDuNumero lu par le passage sur l'état d'avant le routage ; absent : faux.
  reponse?: { lire: (etat: EtatConversation) => LectureReponse; langue: string | null; le: Date; reprise?: boolean };
}

export const evenementDeDecision = (d: DecisionEntree, decisionId: number, etat: EtatFil, eluFilId: string | null, numeroDeRattachement: string | null = null): Evenement => ({
  filId: d.filId, decisionId, demandeurHache: d.demandeurHache, commande: d.sortie.diagnostic.numeroRetenu ?? numeroDeRattachement, flux: fluxDeDecision(d.sortie), etat, eluFilId,
});

// Décision, état du fil, dossier et liens dans UNE transaction : jamais une décision sans dossier (le fil décidé n'est pas relu au
// passage suivant, un dossier manquant ne se rattraperait pas). Pas pour un rejeu (jamais de dossier, ni d'état de fil).
export async function enregistrerEtRattacher(db: Db, d: DecisionEntree, etat: EtatFil, r: ContexteRattachement): Promise<number> {
  return db.transaction(async (tx) => {
    await tx.insert(fils).values({ id: d.filId }).onConflictDoNothing();
    // 'aucun' : le dossier de la décision n'est pas celui du fil (requeteDecision) ; l'upsert rend celui qu'un rejeu du message avait déjà.
    const [ligne] = await requeteDecision(tx, ligneDecision(d), 'aucun').returning({ id: decisions.id, dossierId: decisions.dossierId });
    await tx.update(decisions).set({
      clientConnu: r.clientConnu ?? null,
      clientShopifyId: r.identite?.clientShopifyId ?? null,
      commandesRetrouvees: r.identite == null ? null : r.identite.commandesRetrouvees,
      retrouvePar: r.identite?.retrouvePar ?? null,
      categorieFormulaire: r.categorieFormulaire ?? null,
    }).where(eq(decisions.id, ligne!.id));
    await ecrireEtatFilRequete(tx, d.filId, etat, d.messageGmail, r.historyId ?? null);
    const { dossierId } = await rattacher(depotDossiers(tx), evenementDeDecision(d, ligne!.id, r.etatDossier ?? etat, r.eluFilId, r.numeroDeRattachement ?? null), ligne!.dossierId, r.maintenant);
    if (r.reponse !== undefined) {
      const { lire, langue, le, reprise } = r.reponse;
      await lireReponseEnBase(tx, dossierId, { messageGmail: d.messageGmail, langue, le, lire, reprise: reprise === true });
    }
    return ligne!.id;
  });
}

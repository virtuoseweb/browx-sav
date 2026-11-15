// Lecture de la liste des demandes de l'équipe (lot U4, docs/ux-equipe.md §3.2) : base seule, aucun appel externe. Le groupe (À vous de
// répondre, Le service s’en occupe, Réglées) et le sujet sont des colonnes SQL calculées, pour filtrer et compter AVANT la pagination ; la page
// d'une demande lit son groupe par la même expression (faitsDeLaDemande) : une seule définition.
//
// Priorité du groupe (la première qui s'applique) :
//   1. À vous de répondre : un envoi d'issue inconnue ; ou une décision « à vous » du jour sans suite ni marque (la même condition que l'écran
//      Aujourd'hui et que /exceptions : conditionsFile avec exception, et exceptionNonTraitee de store/tableau.ts), sauf si l'équipe a répondu
//      dans Gmail sur le fil de cette décision (lot E1, repondueDansGmailEnBase : la demande reste dans /exceptions jusqu'au geste, mais attend la
//      cliente) ;
//   2. Réglées : demande close (clos_le, ou sans message depuis JOURS_CLOTURE_DOSSIER jours, la règle d'estClos), ou dont la dernière décision
//      a été marquée « C'est réglé » sans rien de nouveau depuis ;
//   3. À vous de répondre : un fil pris par « Je m'en occupe » (fils.etat HUMAIN et dernier geste du journal `main_prise`, comme etatsMain), OU
//      une réponse prévue qui n'a pas de suite (lot R1, reponsePrevueEnAttente : la dernière décision du routeur a route_aujourdhui hors
//      exception/aucune_action, donc une réponse est attendue ; en mode envoi la ligne envois `planifie` naît dans le même passage que la décision,
//      jobs/passage.ts apresDecision -> jobs/actions.ts planifier, et compte comme reponseDepuis ; en ombre ou brouillon rien ne part), tant
//      qu'aucune réponse n'est partie, prévue ou tapée dans Gmail depuis le dernier message lu (une réponse de l'équipe, d'où qu'elle parte, met
//      la demande en attente de la cliente ; un envoi annulé ou en échec n'en est pas une) ; un fil HUMAIN parce que l'équipe a répondu dans Gmail
//      n'attend rien d'elle tant que la cliente n'a pas récrit ; le mode du flux n'est jamais lu ici ;
//   4. Le service s'en occupe : le reste.
// Les e-mails ignorés (toutes les décisions de la demande sont des exclusions du routeur : publicité, robots, notifications) ne sont ni listés ni
// comptés ; leur page reste ouverte (faitsDeLaDemande les signale, l'administration les lit).
// « À vous de répondre » est la référence de tout l'outil (contre-revue U4) : aVousDeRepondreEnBase (SQL), groupeDemande (fonction, même ordre),
// compterAVousDeRepondre (le compte « Voir les N » de l'accueil). Concordance sur base : lib/demandes-base.spec.ts.
// Ces fonctions ne lisent que des identifiants, des codes et des dates ; aucun texte de cliente.
import { and, desc, eq, inArray, isNotNull, like, lte, not, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Db } from '../../store/db.ts';
import { JOURS_CLOTURE_DOSSIER } from '../../store/dossiers.ts';
import { CLE_MAIN_PRISE, CLE_MAIN_RENDUE, empreinteFil } from '../../store/reglages.ts';
import { MOTIFS_SANS_LECTURE, PREFIXE_MESSAGE_SANS_LECTURE } from '../../store/dernier-auteur.ts';
import { decisions, dossiers, exceptionsTraitees } from '../../store/schema.ts';
import { MOTIF_VERSION_REJEU, PREFIXES_EXECUTEUR, SANS_FILTRE, conditionsFile, decisionDeLExecuteur, exceptionNonTraitee, marqueEnBase } from '../../store/tableau.ts';
import { FAMILLE_INTENTION, INTENTIONS_PRECISES, INTENTION_DU_FORMULAIRE } from '../../store/categories.ts';
import type { DecisionLue } from '../../store/categories.ts';
import { lireSousCategoriesDeDossiers } from '../../store/sous-categories-lues.ts';
import type { SousCategorieLue } from '../../store/sous-categories-lues.ts';
import type { GroupeDemandes } from './vocabulaire-equipe.ts';
import { SUJETS } from './vocabulaire-equipe.ts';
import { FLUX_SUJET, INTENTIONS_AUTRE, SUJET_AUTRE_CLE, SUJET_QUESTION } from './demandes.ts';

const JOUR_MS = 86_400_000;
export const PAR_PAGE = 50;

const horsRejeu = not(like(decisions.versionRouteur, MOTIF_VERSION_REJEU));
// La demande de la requête englobante, écrite en entier : en colonne d'une requête sur une seule table, drizzle écrirait `"id"`, qui dans une
// sous-requête se lie à la table la plus proche (« fils », « decisions »). Garde : lib/demandes.spec.ts.
const DOSSIER = sql.raw('"dossiers"."id"');
const litteral = (v: string): SQL => sql.raw(`'${v.replace(/'/g, "''")}'`); // constantes du code seulement, jamais une valeur reçue
const texte = (v: string): string => `'${v.replace(/'/g, "''")}'`;
// Décision du routeur (alias donné) : hors rejeu et pas une décision de l'exécuteur des envois (store/tableau.ts, decisionDeLExecuteur).
const routeurSql = (a: string): string =>
  `"${a}"."version_routeur" not like ${texte(MOTIF_VERSION_REJEU)} and "${a}"."message_gmail" !~ '^(${PREFIXES_EXECUTEUR.join('|')}):'`;

// E-mail ignoré : la demande a des décisions (hors rejeu) et ce sont toutes des exclusions du routeur (motif `exclusion_<x>`, store/categories.ts).
export const exclueEnBase = sql.raw(`(exists (select 1 from "decisions" "dxa" where "dxa"."dossier_id" = "dossiers"."id" and "dxa"."version_routeur" not like ${texte(MOTIF_VERSION_REJEU)})
  and not exists (select 1 from "decisions" "dxb" where "dxb"."dossier_id" = "dossiers"."id" and "dxb"."version_routeur" not like ${texte(MOTIF_VERSION_REJEU)}
    and "dxb"."motif" not like 'exclusion\\_%'))`) as SQL<boolean>;

// Date du dernier message de la cliente : la décision du routeur la plus récente (l'heure où le service l'a lu ; la base ne garde pas l'heure
// de réception Gmail). Sans décision du routeur : la date de la demande.
export const recuLeEnBase = sql.raw(`coalesce((select max("dmx"."decide_le") from "decisions" "dmx" where "dmx"."dossier_id" = "dossiers"."id" and ${routeurSql('dmx')}), "dossiers"."maj_le")`) as SQL<Date>;

// Une décision « à vous » en attente sur la demande.
export const exceptionEnAttenteEnBase = sql<boolean>`exists (select 1 from ${decisions} where ${decisions.dossierId} = ${DOSSIER} and ${conditionsFile({ ...SANS_FILTRE, exception: true })} and ${exceptionNonTraitee})`;

// Close : la règle d'estClos (store/dossiers.ts), la borne passant par l'encodage de la colonne.
export const closeEnBase = (maintenant: Date): SQL =>
  or(isNotNull(dossiers.closLe), lte(dossiers.majLe, new Date(maintenant.getTime() - JOURS_CLOTURE_DOSSIER * JOUR_MS)))!;

// La dernière décision (hors rejeu) de la demande est marquée « C'est réglé » (store/tableau.ts, marqueEnBase : une marque postérieure à elle).
export const derniereMarqueeEnBase = sql<boolean>`exists (select 1 from ${decisions} where ${decisions.dossierId} = ${DOSSIER} and ${horsRejeu} and ${marqueEnBase}
  and not exists (select 1 from "decisions" "d2" where "d2"."dossier_id" = ${DOSSIER} and "d2"."version_routeur" not like ${MOTIF_VERSION_REJEU}
    and ("d2"."decide_le", "d2"."id") > (${decisions.decideLe}, ${decisions.id})))`;

// Un fil de la demande pris par « Je m'en occupe » : HUMAIN, et le dernier geste du journal sur ce fil est la prise. Le motif du journal est
// `fil <16 premiers caractères hex du sha256 de l'id>` (store/reglages.ts, empreinteFil) ; test de concordance : lib/demandes.spec.ts.
export const MOTIF_FIL_SQL = `'fil ' || left(encode(sha256(convert_to("f"."id", 'UTF8')), 'hex'), 16)`;
export const priseEnBase = sql<boolean>`exists (select 1 from "dossiers_fils" "df" join "fils" "f" on "f"."id" = "df"."fil_id"
  where "df"."dossier_id" = ${DOSSIER} and "f"."etat" = 'HUMAIN'
  and (select "j"."cle" from "journal_reglages" "j" where "j"."cle" in (${litteral(CLE_MAIN_PRISE)}, ${litteral(CLE_MAIN_RENDUE)})
    and "j"."motif" = ${sql.raw(MOTIF_FIL_SQL)} order by "j"."id" desc limit 1) = ${litteral(CLE_MAIN_PRISE)})`;

// Une réponse (du service ou de l'équipe, ni annulée ni en échec) partie ou prévue après la dernière décision du routeur de la demande (son
// dernier message lu ; une exception de l'exécuteur des envois n'est pas un message d'elle). Alias écrits en entier
// (voir sujetEnBase).
const derniereDecisionSql = `(select max("dm"."decide_le") from "decisions" "dm" where "dm"."dossier_id" = "dossiers"."id" and ${routeurSql('dm')})`;
// Un envoi d'issue inconnue (ambigu) n'est pas une réponse partie : personne ne sait si elle est partie.
export const reponseDepuisEnBase = sql.raw(`(exists (select 1 from "envois" "re" where "re"."dossier_id" = "dossiers"."id" and "re"."statut" not in ('annule', 'echec', 'ambigu')
    and coalesce("re"."envoye_le", "re"."cree_le") > ${derniereDecisionSql})
  or exists (select 1 from "envois_manuels" "rm" where "rm"."dossier_id" = "dossiers"."id" and "rm"."statut" not in ('annule', 'echec', 'ambigu')
    and coalesce("rm"."envoye_le", "rm"."cree_le") > ${derniereDecisionSql}))`) as SQL<boolean>;

// Un envoi d'issue inconnue sur la demande (du service ou de l'équipe) : la page dit « vérifiez dans Gmail, prévenez Simon » et bloque tout
// nouvel envoi ; la demande reste donc « À vous de répondre » tant que Simon n'a pas tranché (la règle partagée des exceptions, suiteEnBase
// de store/tableau.ts, le compte comme une suite : elle ne suffit pas ici).
export const envoiIncertainEnBase = sql.raw(`(exists (select 1 from "envois" "ri" where "ri"."dossier_id" = "dossiers"."id" and "ri"."statut" = 'ambigu')
  or exists (select 1 from "envois_manuels" "rmi" where "rmi"."dossier_id" = "dossiers"."id" and "rmi"."statut" = 'ambigu'))`) as SQL<boolean>;

// Lot E1 : l'équipe a répondu dans Gmail. La dernière décision du routeur de la demande (son dernier message lu) a LU son fil (aucun motif de
// MOTIFS_SANS_LECTURE, aucun message `fil:`), et l'auteur du dernier message de ce fil, relevé par le passage APRÈS cette décision ou dans le même
// passage (`dernier_auteur_releve_le` >= `decide_le`, deux now() de la base), est un message de la boîte SAV qui n'est pas un envoi connu : il
// suit le dernier message de la cliente sur ce fil, sans comparer à decide_le (heure de lecture, pas de réception). Un auteur périmé (relevé avant
// la décision), `inconnu` ou absent ne fait jamais sortir une demande. La date ne sert que contre les AUTRES fils de la demande : un autre fil
// dont le dernier message est de la cliente (ou d'auteur inconnu) et postérieur à cette réponse, ou non daté, la rend de nouveau « À vous ».
// Une réponse de l'équipe, d'où qu'elle parte (application ou Gmail), met la demande en attente de la cliente. Sans décision du routeur : faux.
// `reponseGmailLeEnBase` : la date de cette réponse, null sinon ; même condition.
const derniereDecisionRouteurSql = `(select "dl"."id" from "decisions" "dl" where "dl"."dossier_id" = "dossiers"."id" and ${routeurSql('dl')}
  order by "dl"."decide_le" desc, "dl"."id" desc limit 1)`;
const reponseGmailSql = (colonne: string) => `(select ${colonne} from "decisions" "dg" join "fils" "fg" on "fg"."id" = "dg"."fil_id"
  where "dg"."id" = ${derniereDecisionRouteurSql} and "dg"."motif" not in (${MOTIFS_SANS_LECTURE.map(texte).join(', ')})
    and "dg"."message_gmail" not like ${texte(`${PREFIXE_MESSAGE_SANS_LECTURE}%`)}
    and "fg"."dernier_auteur" = 'equipe' and "fg"."dernier_auteur_releve_le" >= "dg"."decide_le"
  and not exists (select 1 from "dossiers_fils" "dfa" join "fils" "fa" on "fa"."id" = "dfa"."fil_id" where "dfa"."dossier_id" = "dossiers"."id"
    and "fa"."id" <> "fg"."id" and "fa"."dernier_auteur" in ('cliente', 'inconnu')
    and ("fa"."dernier_message_le" is null or "fg"."dernier_message_le" is null or "fa"."dernier_message_le" > "fg"."dernier_message_le")))`;
export const repondueDansGmailEnBase = sql.raw(`exists ${reponseGmailSql('1')}`) as SQL<boolean>;
export const reponseGmailLeEnBase = sql.raw(reponseGmailSql('"fg"."dernier_message_le"')) as SQL<Date | null>;

// Lot R1 : le routeur a orienté la demande vers une réponse (la dernière décision du routeur, même définition que ci-dessus, a route_aujourdhui
// hors exception et aucune_action : flux_*, modele_brow_x). Ne dit pas si la réponse partira : cela se lit dans reponseDepuisEnBase.
export const reponsePrevueEnAttenteEnBase = sql.raw(`exists (select 1 from "decisions" "dp" where "dp"."id" = ${derniereDecisionRouteurSql}
  and "dp"."route_aujourdhui" not in ('exception', 'aucune_action'))`) as SQL<boolean>;

// Le même ordre, en fonction : pour une page qui a déjà lu ces huit faits, et pour la concordance (lib/demandes-base.spec.ts).
export interface FaitsGroupe {
  envoiIncertain: boolean; exceptionEnAttente: boolean; close: boolean; derniereMarquee: boolean; prise: boolean; reponsePrevueEnAttente: boolean; reponseDepuis: boolean; repondueDansGmail: boolean;
}
export function groupeDemande(f: FaitsGroupe): GroupeDemandes {
  if (f.envoiIncertain || (f.exceptionEnAttente && !f.repondueDansGmail)) return 'aVous';
  if (f.close || f.derniereMarquee) return 'reglees';
  if ((f.prise || f.reponsePrevueEnAttente) && !f.reponseDepuis && !f.repondueDansGmail) return 'aVous';
  return 'service';
}
export const estAVousDeRepondre = (f: FaitsGroupe): boolean => groupeDemande(f) === 'aVous';

export const groupeEnBase = (maintenant: Date): SQL<GroupeDemandes> => sql<GroupeDemandes>`(case
  when ${envoiIncertainEnBase} or (${exceptionEnAttenteEnBase} and not ${repondueDansGmailEnBase}) then 'aVous'
  when (${closeEnBase(maintenant)}) or ${derniereMarqueeEnBase} then 'reglees'
  when (${priseEnBase} or ${reponsePrevueEnAttenteEnBase}) and not ${reponseDepuisEnBase} and not ${repondueDansGmailEnBase} then 'aVous'
  else 'service' end)`;

// « À vous de répondre », la référence : une demande listée (pas un e-mail ignoré) dont le groupe est aVous ; la liste de l'accueil
// (requeteAVousAccueil), son « Voir les N » et /dossiers?vue=a-vous lisent ce même ensemble.
export const aVousDeRepondreEnBase = (maintenant: Date): SQL<boolean> => sql<boolean>`(not ${exclueEnBase} and ${groupeEnBase(maintenant)} = 'aVous')`;
export async function compterAVousDeRepondre(db: Pick<Db, 'select'>, maintenant: Date): Promise<number> {
  const [l] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(dossiers).where(aVousDeRepondreEnBase(maintenant));
  return l?.n ?? 0;
}

// Accueil (components/aujourdhui.tsx, contre-revue E1) : les demandes « À vous de répondre » de la référence, les plus anciennes d'abord, une ligne
// par demande. `depuis` : la plus ancienne exception en attente, sinon le dernier message lu (recuLeEnBase) ; `derniere` : l'exception à montrer
// (celle du routeur d'abord, la plus récente), sinon la dernière décision du routeur, sinon la dernière décision ; `nombre` : exceptions en
// attente (0 pour une demande prise ou d'envoi incertain sans exception : aucun geste « C'est réglé » d'ici).
const enAttenteSql = sql`${decisions.dossierId} = ${DOSSIER} and ${conditionsFile({ ...SANS_FILTRE, exception: true })} and ${exceptionNonTraitee}`;
const enDate = (v: unknown): Date => (v instanceof Date ? v : new Date(String(v)));
export function requeteAVousAccueil(db: Pick<Db, 'select'>, maintenant: Date, limite: number) {
  return db.select({
    dossier: dossiers.id,
    depuis: sql<Date>`coalesce((select min(${decisions.decideLe}) from ${decisions} where ${enAttenteSql}), ${recuLeEnBase})`.mapWith(enDate),
    derniere: sql<number | null>`coalesce(
      (select (array_agg(${decisions.id} order by ${decisionDeLExecuteur} asc, ${decisions.decideLe} desc, ${decisions.id} desc))[1] from ${decisions} where ${enAttenteSql}),
      ${sql.raw(derniereDecisionRouteurSql)},
      (select max("dz"."id") from "decisions" "dz" where "dz"."dossier_id" = "dossiers"."id"))`.mapWith((v) => (v === null ? null : Number(v))),
    nombre: sql<number>`(select count(*) from ${decisions} where ${enAttenteSql})`.mapWith(Number),
  }).from(dossiers).where(aVousDeRepondreEnBase(maintenant)).orderBy(sql`2 asc`, sql`1 asc`).limit(limite);
}

// Sujet (règle partagée avec la fiche cliente, lib/demandes.ts cleSujetDuDossier, concordance : lib/demandes-base.spec.ts) : le flux de la réponse
// d'abord ; sinon ce que SAIT le dossier (store/categories.ts, lectureRetenue : lot « catégorie jamais perdue ») : (a) la dernière intention précise
// d'une décision du ROUTEUR du dossier (A, à défaut B ; jamais une décision de l'exécuteur des envois, qui n'a pas de lecture), (b) la catégorie du formulaire gardée en base (avant toute lecture hors périmètre), (a') la dernière
// lecture si elle est de famille prospect (« question avant achat »), (c) la dernière lecture vague
// (autre SAV, sans demande) ; rien de connu, null. Une décision `fil_humain` plus récente n'efface donc rien. Alias écrits en entier (« dsu… ») :
// dans la liste des colonnes d'une requête sur une seule table, drizzle écrit les colonnes SANS leur table (garde : lib/demandes.spec.ts).
const casFlux = `case "dossiers"."flux" ${Object.entries(FLUX_SUJET).map(([f, k]) => `when ${texte(f)} then ${texte(k)}`).join(' ')} end`;
const PROSPECTS = Object.entries(FAMILLE_INTENTION).filter(([, f]) => f === 'prospect').map(([i]) => texte(i)).join(', ');
const CONNUES = Object.keys(SUJETS).map(texte).join(', ');
const PRECISES = INTENTIONS_PRECISES.map(texte).join(', ');
const lectureSql = (a: string): string => `coalesce("${a}"."intention_a", "${a}"."intention_b")`;
// Décisions du routeur du dossier, la plus récente d'abord, avec une condition en plus.
const decisionsDuDossier = (a: string, condition: string): string =>
  `from "decisions" "${a}" where "${a}"."dossier_id" = "dossiers"."id" and ${routeurSql(a)} and ${condition} order by "${a}"."decide_le" desc, "${a}"."id" desc limit 1`;
const casFormulaire = `case "dsf"."categorie_formulaire" ${Object.entries(INTENTION_DU_FORMULAIRE).map(([f, i]) =>
  `when ${texte(f)} then ${texte(FAMILLE_INTENTION[i] === 'prospect' ? SUJET_QUESTION : i)}`).join(' ')} end`;
export const sujetEnBase = sql.raw(`coalesce(${casFlux},
  (select ${lectureSql('dsp')} ${decisionsDuDossier('dsp', `${lectureSql('dsp')} in (${PRECISES})`)}),
  (select ${casFormulaire} ${decisionsDuDossier('dsf', '"dsf"."categorie_formulaire" is not null')}),
  (select case when ${lectureSql('dsq')} in (${PROSPECTS}) then ${texte(SUJET_QUESTION)} end ${decisionsDuDossier('dsq', `${lectureSql('dsq')} is not null`)}),
  (select case when ${lectureSql('dsu')} in (${CONNUES}) then ${lectureSql('dsu')} end ${decisionsDuDossier('dsu', `${lectureSql('dsu')} is not null`)}))`) as SQL<string | null>;

// Sujet (clé, sujetEnBase) de plusieurs demandes en une requête : l'écran Aujourd'hui dit le même sujet que la liste et la page de la demande.
export async function sujetsDesDossiers(db: Pick<Db, 'select'>, ids: readonly number[]): Promise<Map<number, string | null>> {
  if (ids.length === 0) return new Map();
  const l = await db.select({ id: dossiers.id, sujet: sujetEnBase }).from(dossiers).where(inArray(dossiers.id, [...ids]));
  return new Map(l.map((x) => [x.id, x.sujet]));
}

// Décisions du routeur de plusieurs demandes (hors rejeu, hors exécuteur des envois), lues pour store/categories.ts lectureRetenue : intentions,
// n° de commande, langue, catégorie du formulaire. Codes seulement, aucun texte de cliente.
export async function decisionsLuesDesDossiers(db: Pick<Db, 'select'>, ids: readonly number[]): Promise<Map<number, DecisionLue[]>> {
  const par = new Map<number, DecisionLue[]>();
  if (ids.length === 0) return par;
  const l = await db.select({
    dossier: decisions.dossierId, id: decisions.id, le: decisions.decideLe, a: decisions.intentionA, b: decisions.intentionB, retenu: decisions.numeroRetenu,
    extraits: decisions.numerosExtraits, langue: decisions.langue, formulaire: decisions.categorieFormulaire,
  }).from(decisions).where(and(inArray(decisions.dossierId, [...ids]), horsRejeu, not(decisionDeLExecuteur)));
  for (const x of l) if (x.dossier !== null) par.set(x.dossier, [...(par.get(x.dossier) ?? []), { ...x, extraits: x.extraits ?? [] }]);
  return par;
}

export function conditionSujet(sujet: string | null): SQL | undefined {
  if (sujet === null) return undefined;
  if (sujet === SUJET_AUTRE_CLE) return sql`(${sujetEnBase} is null or ${sujetEnBase} in (${sql.join(INTENTIONS_AUTRE.map(litteral), sql`, `)}))`;
  return sql`${sujetEnBase} = ${sujet}`;
}

export interface LigneDemande {
  id: number;
  client: string | null; // empreinte du demandeur, jamais l'adresse
  commande: string | null;
  recuLe: Date; // dernier message lu par le service (recuLeEnBase)
  etat: string;
  groupe: GroupeDemandes;
  sujet: string | null;
  prise: boolean; // une conversation prise par « Je m'en occupe »
  sousCategorie?: SousCategorieLue | null; // détail de « Autre » (lireDemandes) ; absent : le sujet seul
}

export function requeteDemandes(db: Pick<Db, 'select'>, groupe: GroupeDemandes, sujet: string | null, maintenant: Date, limite: number, decalage: number) {
  return db.select({
    id: dossiers.id, client: dossiers.demandeurHache, commande: dossiers.commande, recuLe: recuLeEnBase.mapWith((v) => (v instanceof Date ? v : new Date(String(v)))), etat: dossiers.etat,
    groupe: groupeEnBase(maintenant), sujet: sujetEnBase, prise: priseEnBase,
  }).from(dossiers)
    .where(and(not(exclueEnBase), sql`${groupeEnBase(maintenant)} = ${groupe}`, conditionSujet(sujet)))
    .orderBy(sql`${recuLeEnBase} desc`, desc(dossiers.id)).limit(limite).offset(decalage);
}

export function requeteComptesDemandes(db: Pick<Db, 'select'>, sujet: string | null, maintenant: Date) {
  const g = groupeEnBase(maintenant);
  return db.select({ groupe: g, n: sql<number>`count(*)`.mapWith(Number) }).from(dossiers).where(and(not(exclueEnBase), conditionSujet(sujet))).groupBy(sql`1`);
}

// Numéros de commande cités par les décisions des demandes (pour retrouver le nom de la cliente dans Shopify, lib/noms-clients.ts).
export function requeteNumerosCites(db: Pick<Db, 'select'>, ids: number[]) {
  return db.select({ dossierId: decisions.dossierId, retenu: decisions.numeroRetenu, extraits: decisions.numerosExtraits })
    .from(decisions).where(and(inArray(decisions.dossierId, ids), horsRejeu));
}

export async function lireDemandes(db: Pick<Db, 'select' | 'selectDistinctOn'>, groupe: GroupeDemandes, sujet: string | null, maintenant: Date, page: number) {
  const lues = (await requeteDemandes(db, groupe, sujet, maintenant, PAR_PAGE + 1, (page - 1) * PAR_PAGE)) as LigneDemande[];
  const lignes = lues.slice(0, PAR_PAGE);
  // Détail de « Autre » pour l'affichage seulement (jamais le filtre) ; lecture en échec : le sujet seul.
  const detail = await lireSousCategoriesDeDossiers(db, lignes.map((l) => l.id)).catch(() => new Map<number, SousCategorieLue>());
  return { lignes: lignes.map((l) => ({ ...l, sousCategorie: detail.get(l.id) ?? null })), suivante: lues.length > PAR_PAGE };
}

export async function compterDemandes(db: Pick<Db, 'select'>, sujet: string | null, maintenant: Date): Promise<Record<GroupeDemandes, number>> {
  const comptes: Record<GroupeDemandes, number> = { aVous: 0, service: 0, reglees: 0 };
  for (const l of await requeteComptesDemandes(db, sujet, maintenant)) comptes[l.groupe as GroupeDemandes] = l.n;
  return comptes;
}

// Lot U8 : groupe (et prise) de plusieurs demandes, par les mêmes expressions que la liste : la fiche cliente et la commande disent le même état
// que les Demandes (« À vous de répondre », « Réglée »), jamais l'état brut du fil (AUTO lu « Le service s'en occupe » pour une exception).
export async function groupesDesDemandes(db: Pick<Db, 'select'>, ids: readonly number[], maintenant: Date): Promise<Map<number, { groupe: GroupeDemandes; prise: boolean }>> {
  if (ids.length === 0) return new Map();
  const lues = await db.select({ id: dossiers.id, groupe: groupeEnBase(maintenant), prise: priseEnBase }).from(dossiers).where(inArray(dossiers.id, [...ids]));
  return new Map(lues.map((l) => [l.id, { groupe: l.groupe as GroupeDemandes, prise: Boolean(l.prise) }]));
}

// Groupe et sujet d'UNE demande (page d'une demande, titre de l'onglet), lus par les mêmes expressions que la liste. `exclue` : un e-mail ignoré,
// absent de la liste ; sa page reste lisible (null seulement pour une demande inconnue).
// `reponseGmailLe` (lot E1) : date de la réponse tapée dans Gmail qui compte pour le groupe (reponseGmailLeEnBase), null sinon.
export async function faitsDeLaDemande(db: Pick<Db, 'select'>, id: number, maintenant: Date): Promise<{ groupe: GroupeDemandes; sujet: string | null; exclue: boolean; reponseGmailLe: Date | null } | null> {
  const [l] = await db.select({ groupe: groupeEnBase(maintenant), sujet: sujetEnBase, exclue: exclueEnBase, reponseGmailLe: reponseGmailLeEnBase }).from(dossiers).where(eq(dossiers.id, id));
  const le = l?.reponseGmailLe ?? null;
  return l === undefined ? null : { groupe: l.groupe as GroupeDemandes, sujet: l.sujet, exclue: Boolean(l.exclue), reponseGmailLe: le === null ? null : le instanceof Date ? le : new Date(String(le)) };
}

// Marques « C'est réglé » valables de plusieurs décisions, en une requête (même règle que store/traitement.ts, marqueDeLaDecision).
export async function marquesDesDecisions(db: Pick<Db, 'select'>, ids: number[]): Promise<Map<number, { par: string; le: Date }>> {
  if (ids.length === 0) return new Map();
  const lues = await db.select({ id: exceptionsTraitees.decisionId, par: exceptionsTraitees.traiteePar, le: exceptionsTraitees.traiteeLe }).from(exceptionsTraitees)
    .innerJoin(decisions, eq(decisions.id, exceptionsTraitees.decisionId))
    .where(and(inArray(exceptionsTraitees.decisionId, ids), sql`${exceptionsTraitees.traiteeLe} >= ${decisions.decideLe}`));
  return new Map(lues.map((m) => [m.id, { par: m.par, le: m.le }]));
}

// Conversation postée par un formulaire de la page de l'équipe : son empreinte (`e:` puis store/reglages.ts empreinteFil), jamais l'identifiant
// Gmail dans la page. Résolue parmi les conversations de la demande ; l'identifiant brut reste accepté (Détails techniques, administration).
export const valeurFil = (filId: string): string => `e:${empreinteFil(filId)}`;
export function resoudreFil(fils: readonly string[], valeur: string): string | null {
  if (fils.includes(valeur)) return valeur;
  if (!valeur.startsWith('e:')) return null;
  return fils.find((f) => valeurFil(f) === valeur) ?? null;
}

// « C'est réglé » ou « Pas réglé » sur plusieurs décisions d'une demande (app/(app)/exceptions/commandes-exceptions.ts) : UNE transaction, tout ou
// rien ; une décision qui n'est plus une exception (`pas_une_exception`) est passée et comptée à part ; toute autre erreur annule tout.
export async function gesteGroupe(
  db: Db, agir: (db: Db, d: { auteur: string; decisionId: number }) => Promise<'fait' | 'inchange'>, auteur: string, ids: readonly number[],
): Promise<{ changees: number; refus: string[] }> {
  return db.transaction(async (tx) => {
    let changees = 0;
    const refus: string[] = [];
    for (const decisionId of ids) {
      try {
        if ((await agir(tx as unknown as Db, { auteur, decisionId })) === 'fait') changees += 1;
      } catch (e) {
        if ((e as { code?: string } | null)?.code !== 'pas_une_exception') throw e;
        refus.push('pas_une_exception');
      }
    }
    return { changees, refus };
  });
}

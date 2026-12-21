// Magasin de la base de connaissance (H12 c et d, lot K0 ; conception `connaissance.md` §3.4). Lectures pour l'écran « Ce que le service sait » et
// pour la réponse tirée de la base ; écritures, chacune dans une transaction avec sa ligne d'historique (connaissance_versions). Les contrôles
// d'entrée sont refaits ici, côté serveur, quel que soit l'appelant (core/connaissance-controle.ts) ; `sensible` est recalculé à chaque écriture,
// jamais lu de la saisie. Aucune écriture n'est faite tant que les réglages qui l'appellent sont absents : ce module ne lit aucun réglage lui-même,
// sauf `lirePositionGeste` et `lireReglagesConnaissance`, lectures pures de la table `parametres`.
import { and, desc, eq, inArray, isNull, not, notInArray, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import {
  AUTEUR_SERVICE, controlerInformation, motsDeTitres, cleRecherche, empreinteInformation, empreinteQuestion, exigerAuteurConnaissance, informationSensible,
  CANDIDATES_MAX, ETIQUETTES_INFORMATION, GENERALES_CLASSEES_MAX, GENERALES_MAX, QUESTION_FILE_MAX, VERSION_REPONSE_BASE,
} from '../core/connaissance-controle.ts';
import type {
  CheminReponse, EtatInformation, EtatQuestion, EtiquetteInformation, IssueReponseBase, JeuReponse, MotifVersion, OrigineInformation, OrigineQuestion, RefusInformation, Source,
} from '../core/connaissance-controle.ts';
import {
  CLE_FICHES_CONNAISSANCE, CLE_GESTE_REPONSE_BASE, CLE_CONNAISSANCE_EN_OMBRE, CLE_RECHERCHE_CONNAISSANCE, CLE_RECHERCHES_PAR_EXECUTION, ouvertDeValeur,
  positionGesteDeValeur, recherchesParExecutionDeValeur,
} from './connaissance-reglages.ts';
import type { PositionGeste } from './connaissance-reglages.ts';
import { CLES_PLAFONDS_BASE, plafondBaseDeValeur } from '../core/gestes-positions.ts';
import type { CandidateBase, DepotBase } from '../core/connaissance-reponse.ts';
import { EMPREINTES_GENERALES, type FicheGenerale } from '../core/connaissance-generales.ts';
import { EMPREINTES_SANTE, EMPREINTES_SANTE_ACTIVES, ficheSanteValidee } from '../core/connaissance-sante.ts';
import type { UsageClassifieur } from '../core/classifieurs.ts';
import { FICHES_VALIDEES_MAX } from '../core/base-validee.ts';
import type { FicheValidee } from '../core/base-validee.ts';
import { requetePlanifierEnvoi, violationUnique } from './db.ts';
import type { Db, LigneEnvoi } from './db.ts';
import { connaissanceEntrees, connaissanceQuestions, connaissanceVersions, reponsesBase } from './schema-connaissance.ts';
import { decisions, parametres } from './schema.ts';
import { PREFIXES_EXECUTEUR } from './tableau.ts';

export const CLE_BASE_PAR_PASSAGE = 'reponse_base_max_par_passage';
export const CLE_BASE_PAR_JOUR = 'reponse_base_max_par_jour';
// Fiches santé montrées au plus à l'IA du chemin santé (18 semées, dont 15 actives).
export const FICHES_SANTE_MAX = 20;

export type Information = typeof connaissanceEntrees.$inferSelect;
export type VersionInformation = typeof connaissanceVersions.$inferSelect;
export type QuestionFile = typeof connaissanceQuestions.$inferSelect;
export type ReponseBase = typeof reponsesBase.$inferSelect;

export class RefusConnaissance extends Error {
  code: string;
  refus: RefusInformation[];
  constructor(code: string, refus: RefusInformation[] = []) {
    super(`connaissance refusée (${code})`);
    this.name = 'RefusConnaissance';
    this.code = code;
    this.refus = refus;
  }
}

// --- Réglages ---

export interface ReglagesConnaissance { fiches: boolean; recherche: boolean; recherchesParExecution: number; ombre: boolean; geste: PositionGeste }

// Lecture des cinq réglages ; une valeur illisible lève (le job, la mesure ou le bouton s'arrête, jamais ne s'ouvre).
export async function lireReglagesConnaissance(db: Pick<Db, 'select'>): Promise<ReglagesConnaissance> {
  const cles = [CLE_FICHES_CONNAISSANCE, CLE_RECHERCHE_CONNAISSANCE, CLE_RECHERCHES_PAR_EXECUTION, CLE_CONNAISSANCE_EN_OMBRE, CLE_GESTE_REPONSE_BASE];
  const lignes = await db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres).where(inArray(parametres.cle, cles));
  const v = (c: string): string | null => lignes.find((l) => l.cle === c)?.valeur ?? null;
  return {
    fiches: ouvertDeValeur(v(CLE_FICHES_CONNAISSANCE)),
    recherche: ouvertDeValeur(v(CLE_RECHERCHE_CONNAISSANCE)),
    recherchesParExecution: recherchesParExecutionDeValeur(v(CLE_RECHERCHES_PAR_EXECUTION)),
    ombre: ouvertDeValeur(v(CLE_CONNAISSANCE_EN_OMBRE)),
    geste: positionGesteDeValeur(v(CLE_GESTE_REPONSE_BASE)),
  };
}

export async function lirePositionGeste(db: Pick<Db, 'select'>): Promise<PositionGeste> {
  const [l] = await db.select({ valeur: parametres.valeur }).from(parametres).where(eq(parametres.cle, CLE_GESTE_REPONSE_BASE));
  return positionGesteDeValeur(l?.valeur ?? null);
}

// --- Lectures ---

export interface FiltreInformations {
  recherche?: string;
  produitId?: number;
  etat?: EtatInformation;
  origine?: OrigineInformation;
  depuis?: Date;
  limite: number;
  decalage?: number;
}

// KB-PERTINENCE-1202 : recherche en français. `cle_recherche` est déjà pliée (core/connaissance-controle.ts cleRecherche : accents et casse retirés), la
// configuration `french` de Postgres en tire la racine (pluriels : « livraisons » trouve « livraison ») ; l'expression est celle de l'index de la
// migration 0078 : l'écrire ailleurs autrement le rendrait inutilisé.
const vecteurRecherche = sql`to_tsvector('french', ${connaissanceEntrees.cleRecherche})`;

const conditions = (f: Omit<FiltreInformations, 'limite' | 'decalage'>, requete: SQL | null): SQL[] => [
  ...(f.produitId === undefined ? [] : [eq(connaissanceEntrees.produitId, f.produitId)]),
  ...(f.etat === undefined ? [] : [eq(connaissanceEntrees.etat, f.etat)]),
  ...(f.origine === undefined ? [] : [eq(connaissanceEntrees.origine, f.origine)]),
  ...(f.depuis === undefined ? [] : [sql`${connaissanceEntrees.creeLe} >= ${f.depuis.toISOString()}::timestamptz`]),
  ...(requete === null ? [] : [sql`${vecteurRecherche} @@ ${requete}`]),
];

// Requête plein texte : union des mots pliés (lettres et chiffres seuls), jamais le texte brut dans la syntaxe tsquery. `prefixe` (écran seulement,
// revue adverse du lot K) : chaque mot sans son « s » ou « x » final devient un début de mot (« cil », « rehauss », « rehaussements » trouvent
// « rehaussement de cils ») ; la sélection des candidates garde le mot exact, sa mesure en dépend.
export function requeteMots(mots: readonly string[], prefixe = false): SQL | null {
  const propres = mots.map((m) => m.replace(/[^\p{L}\p{N}]/gu, '')).filter((m) => m !== '')
    .map((m) => (prefixe ? `${m.length > 3 ? m.replace(/[sx]$/, '') : m}:*` : m));
  return propres.length === 0 ? null : sql`to_tsquery('french', ${propres.join(' | ')})`;
}

// Tri : les plus récentes en tête ; avec une recherche, par rang puis par date. Rend aussi le total pour la pagination.
export async function listerInformations(db: Pick<Db, 'select'>, f: FiltreInformations, motsRecherche: readonly string[] = []): Promise<{ lignes: Information[]; total: number }> {
  const requete = requeteMots(motsRecherche, true);
  const ou = and(...conditions(f, requete));
  const tri = requete === null
    ? [desc(connaissanceEntrees.creeLe), desc(connaissanceEntrees.id)]
    : [sql`ts_rank(${vecteurRecherche}, ${requete}) desc`, desc(connaissanceEntrees.creeLe)];
  const lignes = await db.select().from(connaissanceEntrees).where(ou).orderBy(...tri).limit(f.limite).offset(f.decalage ?? 0);
  const [n] = await db.select({ n: sql<number>`count(*)::int` }).from(connaissanceEntrees).where(ou);
  return { lignes, total: n?.n ?? 0 };
}

export async function lireInformation(db: Pick<Db, 'select'>, id: number): Promise<Information | null> {
  const [l] = await db.select().from(connaissanceEntrees).where(eq(connaissanceEntrees.id, id));
  return l ?? null;
}

export function historiqueInformation(db: Pick<Db, 'select'>, id: number, limite = 20): Promise<VersionInformation[]> {
  return db.select().from(connaissanceVersions).where(eq(connaissanceVersions.entreeId, id)).orderBy(desc(connaissanceVersions.version)).limit(limite);
}

export interface Chiffres { ajouteesSemaine: number; aVerifier: number; verifiees: number; questionsSansReponse: number }

export async function chiffresConnaissance(db: Pick<Db, 'execute'>, maintenant: Date): Promise<Chiffres> {
  const semaine = new Date(maintenant.getTime() - 7 * 86_400_000).toISOString();
  const [l] = await db.execute(sql`select
      (select count(*)::int from connaissance_entrees where cree_le >= ${semaine}::timestamptz) as ajoutees,
      (select count(*)::int from connaissance_entrees where etat = 'proposee') as a_verifier,
      (select count(*)::int from connaissance_entrees where etat = 'verifiee') as verifiees,
      (select count(*)::int from connaissance_questions where etat in ('a_chercher', 'en_cours', 'sans_resultat')) as questions`) as unknown as
    { ajoutees: number; a_verifier: number; verifiees: number; questions: number }[];
  return { ajouteesSemaine: l?.ajoutees ?? 0, aVerifier: l?.a_verifier ?? 0, verifiees: l?.verifiees ?? 0, questionsSansReponse: l?.questions ?? 0 };
}

// Compteur du menu : informations À vérifier.
export async function compterAVerifier(db: Pick<Db, 'select'>): Promise<number> {
  const [n] = await db.select({ n: sql<number>`count(*)::int` }).from(connaissanceEntrees).where(eq(connaissanceEntrees.etat, 'proposee'));
  return n?.n ?? 0;
}

export interface QuestionEnAttente { id: number; question: string; produitId: number | null; etat: EtatQuestion; essais: number; creeLe: Date; demandes: number }

// Questions sans réponse (à chercher, en cours, cherchées sans résultat) avec le nombre de demandes distinctes qui les ont posées (dans reponses_base,
// jamais un compteur incrémenté : l'ombre rejoue les mêmes fils à chaque version).
export async function questionsEnAttente(db: Pick<Db, 'execute'>, limite: number): Promise<QuestionEnAttente[]> {
  const lignes = await db.execute(sql`select q.id, q.question, q.produit_id, q.etat, q.essais, q.cree_le,
      (select count(distinct coalesce(r.dossier_id::text, r.fil_id)) from reponses_base r where r.question_id = q.id)::int as demandes
    from connaissance_questions q where q.etat in ('a_chercher', 'en_cours', 'sans_resultat')
    order by q.cree_le desc, q.id desc limit ${limite}`) as unknown as
    { id: number; question: string; produit_id: string | number | null; etat: EtatQuestion; essais: number; cree_le: Date | string; demandes: number }[];
  return lignes.map((l) => ({
    id: l.id, question: l.question, produitId: l.produit_id === null ? null : Number(l.produit_id), etat: l.etat, essais: l.essais,
    creeLe: new Date(l.cree_le), demandes: l.demandes,
  }));
}

export async function lireQuestion(db: Pick<Db, 'select'>, id: number): Promise<QuestionFile | null> {
  const [l] = await db.select().from(connaissanceQuestions).where(eq(connaissanceQuestions.id, id));
  return l ?? null;
}

// États des candidates (décision de Simon du 2026-12-15) : les fiches « Vérifiées » seules, quel que soit le jeu (`confirme` ou `auto`) et en ombre comme en
// réel ; une fiche « À vérifier » (Shopify, équipe, recherche web) n'est jamais lue. `ombre` reste dans la demande (posé par traiterParLaBase) sans effet d'état.
export interface DemandeCandidates { mots: readonly string[]; produitIds: readonly number[]; jeu: JeuReponse; limite?: number; ombre?: boolean }

const admissibleCandidate = (_jeu: JeuReponse, _ombre = false): SQL => and(
  // Étiquette de l'équipe (ETIQ-FICHE-1218) : « service » la rend lisible même marquée santé, « équipe » l'exclut toujours ; sans choix, `sensible` décide.
  sql`coalesce(${connaissanceEntrees.etiquette}, case when ${connaissanceEntrees.sensible} then 'equipe' else 'service' end) = 'service'`,
  // Fiche santé semée (SANTE-1201, core/connaissance-sante.ts) : jamais candidate du chemin ordinaire, même non sensible ; elle ne répond que par son texte
  // fixe, au chemin santé (candidatesSante).
  notInArray(connaissanceEntrees.empreinte, [...EMPREINTES_SANTE]),
  sql`${connaissanceEntrees.etat} <> 'ecartee'`,
  isNull(connaissanceEntrees.produitRetireLe),
  // Fiche non publiée sur la boutique en ligne : visible, jamais candidate (décision 14).
  sql`not (${connaissanceEntrees.origine} = 'fiche_shopify' and not ${connaissanceEntrees.produitEnLigne})`,
  // Décision de Simon du 2026-12-15 (« à valider n'est pas pris en compte ») remplacée par celle de Brow.X du 2026-12-19, 15 h 12 (« il s'en sert même si
  // pas encore validé par l'équipe », BASE-NON-VALIDEE-1221, réunion du 2026-12-21 : « l'IA pioche dans la base pour les demandes multiples ») : une fiche
  // vérifiée, ou « À vérifier » quand elle vient de la boutique (fiche produit Shopify) ou qu'une personne de l'équipe l'a écrite. Une recherche web, ou une
  // fiche que le service a tirée seul (boîte, rejeu, semis) reste hors des réponses qui partent seules tant qu'une personne ne l'a pas vérifiée ; une fiche
  // Shopify rétablie dont le texte publié a changé entre-temps (`ficheChangeeLe`) aussi, jusqu'à sa relecture. Une fiche générale semée dont le texte
  // est celui du dépôt (EMPREINTES_GENERALES, relues dans le dépôt) ou qu'une personne a modifiée compte comme écrite par l'équipe. `jeu` et `ombre` restent dans la signature pour les appelants.
  sql`(${connaissanceEntrees.etat} = 'verifiee' or (${connaissanceEntrees.etat} = 'proposee' and ((${connaissanceEntrees.origine} = 'fiche_shopify' and ${connaissanceEntrees.ficheChangeeLe} is null) or (${connaissanceEntrees.origine} = 'equipe' and (${connaissanceEntrees.creePar} <> ${AUTEUR_SERVICE} or ${connaissanceEntrees.modifieeParEquipe} or ${inArray(connaissanceEntrees.empreinte, [...EMPREINTES_GENERALES])})))))`,
)!;

// Brouillon préparé et réécriture « Dites-lui » (BASE-NON-VALIDEE-1221) : une personne relit et envoie, donc toute fiche non écartée est lue, y compris
// celles étiquetées « équipe » (une fiche « équipe » veut dire « ce sujet reste à l'équipe », pas « l'IA ne doit pas la connaître » : la fiche partenariat
// du 2026-12-21, étiquetée « équipe », n'était lue par personne). La fiche santé semée et les produits retirés ou hors ligne restent exclus.
const lisiblePourBrouillon = (): SQL => and(
  notInArray(connaissanceEntrees.empreinte, [...EMPREINTES_SANTE]),
  sql`${connaissanceEntrees.etat} <> 'ecartee'`,
  isNull(connaissanceEntrees.produitRetireLe),
  sql`not (${connaissanceEntrees.origine} = 'fiche_shopify' and not ${connaissanceEntrees.produitEnLigne})`,
)!;

// Chemin santé (SANTE-1201, décision 16) : les seules fiches santé VALIDÉES (core/connaissance-sante.ts ficheSanteValidee : semées par le dépôt, origine
// `equipe`, écrites par le service, jamais modifiées par l'équipe, empreinte d'une fiche active), `sensible` ignoré pour elles seules ; mêmes règles
// d'état que `candidates` (vérifiées seules). Une fiche Shopify, une recherche web ou un texte de l'équipe n'y entrent jamais.
export async function candidatesSante(db: Pick<Db, 'select'>, d: { jeu: JeuReponse; ombre?: boolean }): Promise<Information[]> {
  const actives = [...EMPREINTES_SANTE_ACTIVES.keys()];
  if (actives.length === 0) return [];
  const etat = eq(connaissanceEntrees.etat, 'verifiee'); // vérifiées seules (décision du 2026-12-15, admissibleCandidate)
  const l = await db.select().from(connaissanceEntrees).where(and(
    eq(connaissanceEntrees.origine, 'equipe'), eq(connaissanceEntrees.creePar, AUTEUR_SERVICE), eq(connaissanceEntrees.modifieeParEquipe, false),
    isNull(connaissanceEntrees.produitId), isNull(connaissanceEntrees.produitRetireLe), inArray(connaissanceEntrees.empreinte, actives), etat,
  )).orderBy(connaissanceEntrees.id).limit(FICHES_SANTE_MAX);
  return l.filter(ficheSanteValidee);
}

// Parmi ces ids, ceux qui sont encore candidats pour ce jeu (même règle que `candidates`) : relecture d'une réponse déjà prête (lot K6).
export async function candidatesParIds(db: Pick<Db, 'select'>, ids: readonly number[], jeu: JeuReponse): Promise<number[]> {
  if (ids.length === 0) return [];
  const l = await db.select({ id: connaissanceEntrees.id }).from(connaissanceEntrees).where(and(inArray(connaissanceEntrees.id, [...ids]), admissibleCandidate(jeu)));
  return l.map((x) => x.id);
}

// Informations citées par une réponse, relues, avec leur état et si elles sont encore candidates pour ce jeu (« Informations utilisées », réponse prête).
export async function informationsRelues(db: Pick<Db, 'select'>, ids: readonly number[], jeu: JeuReponse): Promise<{ id: number; question: string; etat: EtatInformation; candidate: boolean }[]> {
  if (ids.length === 0) return [];
  const [lues, encore] = await Promise.all([informationsParIds(db, ids), candidatesParIds(db, ids, jeu)]);
  const ok = new Set(encore);
  return lues.map((e) => ({ id: e.id, question: e.question, etat: e.etat as EtatInformation, candidate: ok.has(e.id) }));
}

// KB-PERTINENCE-1202 (décision 43 de Simon ; remplace KB-CANDIDATES-1126, où toutes les fiches générales étaient envoyées, les plus récemment modifiées
// d'abord au-delà de GENERALES_MAX) : deux groupes. (1) Fiches générales (admissibles d'origine `equipe` sans produit ; en ombre, jeu `confirme` : « À vérifier »
// comprises) CLASSÉES par pertinence comme les autres : même requête de mots (requeteMots, union « | » : au moins un mot significatif en commun), rang
// décroissant, GENERALES_CLASSEES_MAX au plus ; aucun mot utile, aucune fiche générale (limite connue : question en langue étrangère). (2) Classées,
// CANDIDATES_MAX au plus : produits nommés, puis recherche plein texte par rang ; une fiche générale n'y prend jamais de place. Texte complet.
const estGenerale = (): SQL => and(eq(connaissanceEntrees.origine, 'equipe'), isNull(connaissanceEntrees.produitId))!;

export async function candidates(db: Pick<Db, 'select'>, d: DemandeCandidates): Promise<(Information & { generale?: true })[]> {
  const limite = Math.min(d.limite ?? CANDIDATES_MAX, CANDIDATES_MAX);
  const base = admissibleCandidate(d.jeu, d.jeu === 'confirme' && d.ombre === true);
  const requete = requeteMots(d.mots);
  const generales = requete === null ? [] : await db.select().from(connaissanceEntrees)
    .where(and(base, estGenerale(), sql`${vecteurRecherche} @@ ${requete}`))
    .orderBy(sql`ts_rank(${vecteurRecherche}, ${requete}) desc`, desc(connaissanceEntrees.id)).limit(GENERALES_CLASSEES_MAX);
  const classable = and(base, not(estGenerale()))!;
  const nommes = d.produitIds.length === 0 ? [] : await db.select().from(connaissanceEntrees)
    .where(and(classable, inArray(connaissanceEntrees.produitId, [...d.produitIds]))).orderBy(desc(connaissanceEntrees.modifieLe), desc(connaissanceEntrees.id)).limit(limite);
  const lexicales = requete === null ? [] : await db.select().from(connaissanceEntrees)
    .where(and(classable, sql`${vecteurRecherche} @@ ${requete}`))
    .orderBy(sql`ts_rank(${vecteurRecherche}, ${requete}) desc`, desc(connaissanceEntrees.id)).limit(limite);
  const vus = new Set<number>();
  const classees: Information[] = [];
  for (const l of [...nommes, ...lexicales]) {
    if (vus.has(l.id) || classees.length >= limite) continue;
    vus.add(l.id);
    classees.push(l);
  }
  return [...generales.map((g) => ({ ...g, generale: true as const })), ...classees];
}

// Toutes les fiches générales admissibles (GENERALES_MAX au plus, les plus récemment modifiées d'abord), par id croissant : lues entières par la voie C
// (VOIEC-LIT-LA-BASE-1126) et le correcteur du rejeu, qui gardent leur bloc stable ; la réponse tirée de la base les classe (`candidates`).
export async function toutesGeneralesAdmissibles(db: Pick<Db, 'select'>, d: { jeu: JeuReponse; ombre?: boolean }): Promise<Information[]> {
  const base = admissibleCandidate(d.jeu, d.jeu === 'confirme' && d.ombre === true);
  return (await db.select().from(connaissanceEntrees).where(and(base, estGenerale()))
    .orderBy(desc(connaissanceEntrees.modifieLe), desc(connaissanceEntrees.id)).limit(GENERALES_MAX)).sort((a, b) => a.id - b.id);
}

// COPILOTE-1218 (idée 5 de l'audit IA) : toutes les fiches candidates (vérifiées par l'équipe, même règle que `candidates`), par id croissant, lues
// d'un coup par le brouillon préparé et la retouche (core/base-validee.ts) au lieu de la recherche par mots.
// BASE-NON-VALIDEE-1221 : toutes les fiches lisibles par un brouillon relu (lisiblePourBrouillon). Ordre de priorité sous la borne de taille : vérifiées,
// puis informations de l'équipe, puis fiches produits, puis recherches web (core/base-validee.ts garde cet ordre, puis les rend par id).
export async function fichesValidees(db: Pick<Db, 'select'>): Promise<FicheValidee[]> {
  return db.select({ id: connaissanceEntrees.id, sujet: connaissanceEntrees.sujet, produitTitre: connaissanceEntrees.produitTitre, question: connaissanceEntrees.question, reponse: connaissanceEntrees.reponse })
    .from(connaissanceEntrees).where(lisiblePourBrouillon())
    .orderBy(sql`case when ${connaissanceEntrees.etat} = 'verifiee' then 0 when ${connaissanceEntrees.origine} = 'equipe' then 1 when ${connaissanceEntrees.origine} = 'fiche_shopify' then 2 else 3 end`, connaissanceEntrees.id)
    .limit(FICHES_VALIDEES_MAX);
}

// Titres de produits connus de la base (pour reconnaître un produit nommé dans un message et l'ancrage des phrases).
export async function titresProduits(db: Pick<Db, 'selectDistinct'>): Promise<{ produitId: number; titre: string }[]> {
  const l = await db.selectDistinct({ produitId: connaissanceEntrees.produitId, titre: connaissanceEntrees.produitTitre }).from(connaissanceEntrees)
    .where(and(sql`${connaissanceEntrees.produitId} is not null`, sql`${connaissanceEntrees.produitTitre} is not null`));
  return l.map((x) => ({ produitId: x.produitId!, titre: x.titre! }));
}

// --- Écritures ---

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

async function ecrireVersion(tx: Tx, e: Information, auteur: string, motif: MotifVersion): Promise<void> {
  await tx.insert(connaissanceVersions).values({
    entreeId: e.id, version: e.version, question: e.question, reponse: e.reponse, sources: e.sources, etat: e.etat, auteur, motif, etiquette: e.etiquette,
  });
}

export interface NouvelleInformation {
  origine: OrigineInformation;
  sujet: string;
  produitId?: number | null;
  produitTitre?: string | null;
  produitEnLigne?: boolean;
  question: string;
  reponse: string;
  sources: Source[];
  auteur: string;
  etat?: Extract<EtatInformation, 'proposee' | 'verifiee'>;
  questionId?: number | null;
  empreinteFiche?: string | null;
}

const net = (t: string): string => t.normalize('NFC').replace(/\r\n?/g, '\n').trim();

function exigerAuteur(auteur: string): string {
  const a = exigerAuteurConnaissance(auteur);
  if (a === null) throw new RefusConnaissance('auteur_invalide');
  return a;
}

// Mots des titres des fiches Shopify de la base (core/connaissance-controle.ts motsDeTitres) : le contrôle de fuite d'une information de recherche web
// ne prend pas un titre de produit pour un nom (parcours réel du lot K/V, défaut 5). La recherche (jobs/connaissance-recherche.ts) lit la même liste.
export async function lireMotsProduits(db: Pick<Db, 'selectDistinct'>): Promise<Set<string>> {
  const l = await db.selectDistinct({ t: connaissanceEntrees.produitTitre }).from(connaissanceEntrees).where(eq(connaissanceEntrees.origine, 'fiche_shopify'));
  return motsDeTitres(l.map((x) => x.t));
}

async function exigerControle(db: Pick<Db, 'selectDistinct'>, origine: OrigineInformation, sujet: string, question: string, reponse: string, sources: Source[]): Promise<void> {
  const mots = origine === 'recherche_web' ? await lireMotsProduits(db) : new Set<string>();
  const refus = controlerInformation(origine, question, reponse, sources, sujet, mots);
  if (refus.length > 0) throw new RefusConnaissance('controle', refus);
}

const DOUBLE_ENVOI_MS = 120_000;

// Création : contrôles refaits, `sensible` calculé, version 1 écrite dans la même transaction. Une information de recherche web naît toujours
// « À vérifier » (injection indirecte possible), quel que soit l'état demandé. La vérification ne vient que d'une personne.
export async function creerInformation(db: Db, n: NouvelleInformation): Promise<Information> {
  const auteur = exigerAuteur(n.auteur);
  const [sujet, question, reponse] = [net(n.sujet), net(n.question), net(n.reponse)];
  await exigerControle(db, n.origine, sujet, question, reponse, n.sources);
  const etat: EtatInformation = n.origine === 'recherche_web' || auteur === AUTEUR_SERVICE ? 'proposee' : (n.etat ?? 'proposee');
  const maintenant = new Date();
  const empreinte = empreinteInformation(question, reponse, n.sources);
  return db.transaction(async (tx) => {
    // Double clic sur « Ajouter » (revue adverse du lot K) : la même information écrite par la même personne il y a moins de deux minutes est
    // rendue telle quelle, rien n'est créé deux fois. Le verrou par auteur sérialise deux envois simultanés.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`connaissance:${auteur}`}))`);
    const [deja] = await tx.select().from(connaissanceEntrees).where(and(eq(connaissanceEntrees.empreinte, empreinte), eq(connaissanceEntrees.creePar, auteur),
      eq(connaissanceEntrees.origine, n.origine), sql`${connaissanceEntrees.creeLe} > ${new Date(maintenant.getTime() - DOUBLE_ENVOI_MS).toISOString()}::timestamptz`)).limit(1);
    if (deja) return deja;
    const [e] = await tx.insert(connaissanceEntrees).values({
      origine: n.origine, sujet, produitId: n.produitId ?? null, produitTitre: n.produitTitre ?? null, produitEnLigne: n.produitEnLigne ?? false,
      question, reponse, sources: n.sources, etat, sensible: informationSensible(question, reponse),
      cleRecherche: cleRecherche(sujet, n.produitTitre ?? null, question, reponse), empreinte,
      empreinteFiche: n.empreinteFiche ?? null, questionId: n.questionId ?? null, creePar: auteur, modifiePar: auteur,
      ...(etat === 'verifiee' ? { verifieePar: auteur, verifieeLe: maintenant } : {}),
    }).returning();
    await ecrireVersion(tx, e!, auteur, 'creation');
    if (n.questionId != null) {
      await tx.update(connaissanceQuestions).set({ etat: 'trouvee', entreeId: e!.id }).where(eq(connaissanceQuestions.id, n.questionId));
    }
    return e!;
  });
}

// Semis des fiches générales (core/connaissance-generales.ts, 2026-11-24) : chacune créée par creerInformation (contrôles refaits, version 1, `sensible`
// calculé), origine `equipe`, auteur `service`, donc « À vérifier ». Idempotent : une fiche dont la question existe déjà en origine `equipe`, dans
// n'importe quel état (vérifiée, modifiée, écartée par l'équipe), n'est jamais recréée ni réécrite. Écrit seulement connaissance_entrees et
// connaissance_versions ; aucun appel externe. Lancé par jobs/connaissance-generales.ts.
// Fiches santé (SANTE-1201) : même semis, même idempotence (core/connaissance-sante.ts FICHES_SANTE passées par jobs/connaissance-generales.ts) ; une
// fiche santé n'est « validée » que tant que son empreinte reste celle du dépôt (ficheSanteValidee).
export async function semerFichesGenerales(db: Db, fiches: readonly FicheGenerale[]): Promise<{ creees: number; existantes: number }> {
  let creees = 0;
  let existantes = 0;
  for (const f of fiches) {
    const [deja] = await db.select({ id: connaissanceEntrees.id }).from(connaissanceEntrees)
      .where(and(eq(connaissanceEntrees.origine, 'equipe'), eq(connaissanceEntrees.question, net(f.question)))).limit(1);
    if (deja) { existantes += 1; continue; }
    await creerInformation(db, { origine: 'equipe', sujet: f.sujet, question: f.question, reponse: f.reponse, sources: f.sources.map((s) => ({ ...s })), auteur: AUTEUR_SERVICE });
    creees += 1;
  }
  return { creees, existantes };
}

// Relecture des fiches générales semées (FICHES-COMPLETEES-1221) : une fiche semée par le service, jamais modifiée par l'équipe et encore « À vérifier »,
// dont le texte du dépôt a changé depuis (même question, autre empreinte), reprend le texte du dépôt (version suivante, motif `fiche_relue`, comme une
// fiche Shopify relue). Une fiche vérifiée, écartée ou modifiée par une personne n'est jamais touchée. Lancé par jobs/connaissance-generales.ts.
export async function relireFichesSemees(db: Db, fiches: readonly FicheGenerale[]): Promise<{ relues: number }> {
  let relues = 0;
  for (const f of fiches) {
    const [sujet, question, reponse] = [net(f.sujet), net(f.question), net(f.reponse)];
    const sources = f.sources.map((x) => ({ ...x }));
    const empreinte = empreinteInformation(question, reponse, sources);
    const fait = await db.transaction(async (tx) => {
      const [e] = await tx.select().from(connaissanceEntrees).where(and(eq(connaissanceEntrees.origine, 'equipe'), eq(connaissanceEntrees.question, question),
        eq(connaissanceEntrees.creePar, AUTEUR_SERVICE), eq(connaissanceEntrees.modifieeParEquipe, false), eq(connaissanceEntrees.etat, 'proposee'))).limit(1).for('update');
      if (!e || e.empreinte === empreinte) return false;
      await exigerControle(tx as unknown as Db, 'equipe', sujet, question, reponse, sources);
      const [n] = await tx.update(connaissanceEntrees).set({
        sujet, reponse, sources, sensible: informationSensible(question, reponse), cleRecherche: cleRecherche(sujet, null, question, reponse), empreinte,
        version: e.version + 1, modifiePar: AUTEUR_SERVICE, modifieLe: new Date(),
      }).where(eq(connaissanceEntrees.id, e.id)).returning();
      await ecrireVersion(tx, n!, AUTEUR_SERVICE, 'fiche_relue');
      return true;
    });
    if (fait) relues += 1;
  }
  return { relues };
}

// Verrou de la ligne et contrôle de ce qui a été vu à l'ouverture : l'empreinte du texte et, quand la page la poste, la version (chaque geste
// l'incrémente : un écart, une vérification ou un retour faits entre-temps par une autre personne refusent aussi). Rien n'est écrit (`version_changee`).
async function verrouiller(tx: Tx, id: number, empreinteVue: string | null, versionVue?: number): Promise<Information> {
  const [e] = await tx.select().from(connaissanceEntrees).where(eq(connaissanceEntrees.id, id)).for('update');
  if (!e) throw new RefusConnaissance('introuvable');
  if (empreinteVue !== null && e.empreinte !== empreinteVue) throw new RefusConnaissance('version_changee');
  if (versionVue !== undefined && e.version !== versionVue) throw new RefusConnaissance('version_changee');
  return e;
}

export interface Modification {
  id: number;
  empreinteVue: string;
  versionVue?: number;
  sujet: string;
  produitId?: number | null;
  produitTitre?: string | null;
  question: string;
  reponse: string;
  sources: Source[];
  auteur: string;
}

// Modification par l'équipe : nouvelle version, état gardé (« vérifiée » reste vérifiée par la personne qui l'a écrite), `sensible` recalculé.
export async function modifierInformation(db: Db, m: Modification): Promise<Information> {
  const auteur = exigerAuteur(m.auteur);
  if (auteur === AUTEUR_SERVICE) throw new RefusConnaissance('auteur_invalide');
  const [sujet, question, reponse] = [net(m.sujet), net(m.question), net(m.reponse)];
  return db.transaction(async (tx) => {
    // Double clic sur « Enregistrer » : la même personne vient d'écrire exactement ce texte, rien à refaire (et pas de faux conflit).
    const [avant] = await tx.select().from(connaissanceEntrees).where(eq(connaissanceEntrees.id, m.id)).for('update');
    const memeProduit = (x: Information): boolean => (m.produitId === undefined || m.produitId === x.produitId) && (m.produitTitre === undefined || m.produitTitre === x.produitTitre);
    if (avant && avant.modifiePar === auteur && avant.sujet === sujet && memeProduit(avant) && avant.empreinte === empreinteInformation(question, reponse, m.sources)) return avant;
    const e = await verrouiller(tx, m.id, m.empreinteVue, m.versionVue);
    await exigerControle(tx, e.origine === 'recherche_web' ? 'recherche_web' : 'equipe', sujet, question, reponse, m.sources);
    const maintenant = new Date();
    const produitTitre = m.produitTitre === undefined ? e.produitTitre : m.produitTitre;
    const [n] = await tx.update(connaissanceEntrees).set({
      sujet, question, reponse, sources: m.sources, produitId: m.produitId === undefined ? e.produitId : m.produitId, produitTitre,
      sensible: informationSensible(question, reponse), cleRecherche: cleRecherche(sujet, produitTitre, question, reponse),
      empreinte: empreinteInformation(question, reponse, m.sources), version: e.version + 1, modifieeParEquipe: true, modifiePar: auteur, modifieLe: maintenant,
      // Texte changé par l'équipe : elle en répond ; une information À vérifier le reste jusqu'au clic « Vérifier ».
      ...(e.etat === 'verifiee' ? { verifieePar: auteur, verifieeLe: maintenant } : {}),
    }).where(eq(connaissanceEntrees.id, e.id)).returning();
    await ecrireVersion(tx, n!, auteur, 'modification');
    return n!;
  });
}

// Empreinte qu'aucune fiche lue ne porte (sha256 de 64 zéros : jamais produit) : la contrainte exige une empreinte, la relecture la voit changée.
const EMPREINTE_FICHE_OUBLIEE = '0'.repeat(64);

export interface GesteVu { id: number; empreinteVue: string | null; versionVue?: number; auteur: string }

async function changerEtat(db: Db, d: GesteVu, depuis: readonly EtatInformation[], vers: EtatInformation, motif: MotifVersion): Promise<Information> {
  const auteur = exigerAuteur(d.auteur);
  if (auteur === AUTEUR_SERVICE) throw new RefusConnaissance('auteur_invalide');
  return db.transaction(async (tx) => {
    const e = await verrouiller(tx, d.id, d.empreinteVue, d.versionVue);
    if (!depuis.includes(e.etat)) throw new RefusConnaissance('etat_invalide');
    const maintenant = new Date();
    // Fiche Shopify changée pendant son écart, puis rétablie : son empreinte est oubliée, la prochaine relecture reprend le texte publié
    // (revue adverse du lot K) ; d'ici là, elle n'est pas candidate (ficheChangeeLe posé).
    const ficheARelire = motif === 'retablissement' && e.origine === 'fiche_shopify' && e.ficheChangeeLe !== null;
    const [n] = await tx.update(connaissanceEntrees).set({
      etat: vers, version: e.version + 1, modifiePar: auteur, modifieLe: maintenant,
      ...(vers === 'verifiee' ? { verifieePar: auteur, verifieeLe: maintenant } : {}),
      ...(ficheARelire ? { empreinteFiche: EMPREINTE_FICHE_OUBLIEE } : {}),
    }).where(eq(connaissanceEntrees.id, e.id)).returning();
    await ecrireVersion(tx, n!, auteur, motif);
    return n!;
  });
}

// Étiquette choisie par l'équipe (ETIQ-FICHE-1218) : nouvelle version (motif `etiquette`), texte et état inchangés ; même verrou que les autres gestes.
export async function etiquetterInformation(db: Db, d: GesteVu & { etiquette: EtiquetteInformation }): Promise<Information> {
  const auteur = exigerAuteur(d.auteur);
  if (auteur === AUTEUR_SERVICE) throw new RefusConnaissance('auteur_invalide');
  if (!(ETIQUETTES_INFORMATION as readonly string[]).includes(d.etiquette)) throw new RefusConnaissance('etat_invalide');
  return db.transaction(async (tx) => {
    const e = await verrouiller(tx, d.id, d.empreinteVue, d.versionVue);
    const [n] = await tx.update(connaissanceEntrees).set({ etiquette: d.etiquette, version: e.version + 1, modifiePar: auteur, modifieLe: new Date() })
      .where(eq(connaissanceEntrees.id, e.id)).returning();
    await ecrireVersion(tx, n!, auteur, 'etiquette');
    return n!;
  });
}

export const verifierInformation = (db: Db, d: GesteVu) => changerEtat(db, d, ['proposee'], 'verifiee', 'verification');
export const ecarterInformation = (db: Db, d: GesteVu) => changerEtat(db, d, ['proposee', 'verifiee'], 'ecartee', 'ecart');
// Rétablir : l'information revient « À vérifier » (l'écart a pu tenir à son contenu).
export const retablirInformation = (db: Db, d: GesteVu) => changerEtat(db, d, ['ecartee'], 'proposee', 'retablissement');

// Revenir à une version : son texte devient une nouvelle version, état « À vérifier » (patron de historique-modele-equipe).
export async function revenirAVersion(db: Db, d: { id: number; version: number; empreinteVue: string; versionVue?: number; auteur: string }): Promise<Information> {
  const auteur = exigerAuteur(d.auteur);
  if (auteur === AUTEUR_SERVICE) throw new RefusConnaissance('auteur_invalide');
  return db.transaction(async (tx) => {
    const e = await verrouiller(tx, d.id, d.empreinteVue, d.versionVue);
    const [v] = await tx.select().from(connaissanceVersions).where(and(eq(connaissanceVersions.entreeId, e.id), eq(connaissanceVersions.version, d.version)));
    if (!v || v.version === e.version) throw new RefusConnaissance('version_inconnue');
    await exigerControle(tx, e.origine === 'recherche_web' ? 'recherche_web' : 'equipe', e.sujet, v.question, v.reponse, v.sources);
    const [n] = await tx.update(connaissanceEntrees).set({
      question: v.question, reponse: v.reponse, sources: v.sources, etat: e.etat === 'ecartee' ? 'ecartee' : 'proposee',
      sensible: informationSensible(v.question, v.reponse), cleRecherche: cleRecherche(e.sujet, e.produitTitre, v.question, v.reponse),
      empreinte: empreinteInformation(v.question, v.reponse, v.sources), version: e.version + 1, modifieeParEquipe: true, modifiePar: auteur, modifieLe: new Date(),
    }).where(eq(connaissanceEntrees.id, e.id)).returning();
    await ecrireVersion(tx, n!, auteur, 'retour_version');
    return n!;
  });
}

// --- Fiches Shopify (service, §4.1) ---

export interface FicheLue {
  produitId: number;
  sujet: string;
  produitTitre: string;
  produitEnLigne: boolean;
  question: string;
  reponse: string;
  sources: Source[];
  empreinteFiche: string;
}

export type IssueFiche = 'creee' | 'inchangee' | 'relue' | 'changee_apres_equipe' | 'ecartee_changee' | 'ecartee_inchangee' | 'refusee';

// Relecture d'une fiche, sous verrou de ligne : empreinte inchangée, rien ; nouvelle, création ; écartée, jamais rétablie ; changée sans
// modification de l'équipe, nouvelle version « À vérifier » ; changée après une modification de l'équipe, texte gardé et `fiche_changee_le` posé.
export async function relireFiche(db: Db, f: FicheLue, maintenant: Date = new Date()): Promise<IssueFiche> {
  if (controlerInformation('fiche_shopify', f.question, f.reponse, f.sources, f.sujet).length > 0) return 'refusee';
  return db.transaction(async (tx) => {
    const [e] = await tx.select().from(connaissanceEntrees)
      .where(and(eq(connaissanceEntrees.origine, 'fiche_shopify'), eq(connaissanceEntrees.produitId, f.produitId))).for('update');
    if (!e) {
      const [n] = await tx.insert(connaissanceEntrees).values({
        origine: 'fiche_shopify', sujet: f.sujet, produitId: f.produitId, produitTitre: f.produitTitre, produitEnLigne: f.produitEnLigne,
        question: f.question, reponse: f.reponse, sources: f.sources, etat: 'proposee', sensible: informationSensible(f.question, f.reponse),
        cleRecherche: cleRecherche(f.sujet, f.produitTitre, f.question, f.reponse), empreinte: empreinteInformation(f.question, f.reponse, f.sources),
        empreinteFiche: f.empreinteFiche, creePar: AUTEUR_SERVICE, modifiePar: AUTEUR_SERVICE,
      }).onConflictDoNothing().returning();
      if (!n) return 'inchangee'; // créée par une exécution concurrente
      await ecrireVersion(tx, n, AUTEUR_SERVICE, 'creation');
      return 'creee';
    }
    // Produit relu : il n'est plus retiré ; la publication en ligne suit la fiche.
    const presence = { produitRetireLe: null, produitEnLigne: f.produitEnLigne };
    if (e.empreinteFiche === f.empreinteFiche) {
      if (e.produitRetireLe !== null || e.produitEnLigne !== f.produitEnLigne) await tx.update(connaissanceEntrees).set(presence).where(eq(connaissanceEntrees.id, e.id));
      return e.etat === 'ecartee' ? 'ecartee_inchangee' : 'inchangee';
    }
    if (e.etat === 'ecartee' || e.modifieeParEquipe) {
      await tx.update(connaissanceEntrees).set({ ...presence, empreinteFiche: f.empreinteFiche, ficheChangeeLe: maintenant }).where(eq(connaissanceEntrees.id, e.id));
      return e.etat === 'ecartee' ? 'ecartee_changee' : 'changee_apres_equipe';
    }
    const [n] = await tx.update(connaissanceEntrees).set({
      ...presence, sujet: f.sujet, produitTitre: f.produitTitre, question: f.question, reponse: f.reponse, sources: f.sources, etat: 'proposee',
      verifieePar: null, verifieeLe: null, sensible: informationSensible(f.question, f.reponse),
      cleRecherche: cleRecherche(f.sujet, f.produitTitre, f.question, f.reponse), empreinte: empreinteInformation(f.question, f.reponse, f.sources),
      empreinteFiche: f.empreinteFiche, ficheChangeeLe: null, version: e.version + 1, modifiePar: AUTEUR_SERVICE, modifieLe: maintenant,
    }).where(eq(connaissanceEntrees.id, e.id)).returning();
    await ecrireVersion(tx, n!, AUTEUR_SERVICE, 'fiche_relue');
    return 'relue';
  });
}

// Après une lecture COMPLÈTE du catalogue (compte égal à productsCount) : les fiches absentes sont dites retirées, jamais supprimées.
export async function marquerProduitsRetires(db: Pick<Db, 'update'>, produitsLus: readonly number[], maintenant: Date): Promise<number> {
  const l = await db.update(connaissanceEntrees).set({ produitRetireLe: maintenant })
    .where(and(eq(connaissanceEntrees.origine, 'fiche_shopify'), isNull(connaissanceEntrees.produitRetireLe),
      produitsLus.length === 0 ? sql`true` : sql`${connaissanceEntrees.produitId} <> all(${sql.raw(`array[${produitsLus.map((p) => String(Math.trunc(p))).join(',')}]::bigint[]`)})`))
    .returning({ id: connaissanceEntrees.id });
  return l.length;
}

// --- File des questions ---

// Insertion, ou rien en cas de conflit sur l'empreinte ; rend l'id (existant ou neuf). La question est déjà contrôlée par l'appelant
// (core/connaissance-reponse.ts questionNotable) ; la contrainte SQL reste le dernier filet.
export async function noterQuestion(db: Pick<Db, 'insert' | 'select'>, q: { question: string; produitId: number | null; origine: OrigineQuestion }): Promise<number> {
  const question = net(q.question).replace(/\s+/g, ' ');
  if ([...question].length < 1 || [...question].length > QUESTION_FILE_MAX) throw new RefusConnaissance('question_invalide');
  const empreinte = empreinteQuestion(question, q.produitId);
  const [n] = await db.insert(connaissanceQuestions).values({ question, empreinte, produitId: q.produitId, origine: q.origine })
    .onConflictDoNothing({ target: connaissanceQuestions.empreinte }).returning({ id: connaissanceQuestions.id });
  if (n) return n.id;
  const [e] = await db.select({ id: connaissanceQuestions.id }).from(connaissanceQuestions).where(eq(connaissanceQuestions.empreinte, empreinte));
  return e!.id;
}

export const ESSAIS_MAX = 2;
const UNE_HEURE_MS = 3_600_000;

// Prend jusqu'à n questions à chercher (ou en cours depuis plus d'une heure : job interrompu), passées `en_cours` sous SKIP LOCKED : deux
// exécutions concurrentes ne prennent jamais la même question.
export async function prendreQuestions(db: Db, n: number, maintenant: Date): Promise<QuestionFile[]> {
  if (n <= 0) return [];
  const limite = new Date(maintenant.getTime() - UNE_HEURE_MS).toISOString();
  return db.transaction(async (tx) => {
    const ids = await tx.select({ id: connaissanceQuestions.id }).from(connaissanceQuestions)
      .where(and(sql`${connaissanceQuestions.essais} < ${ESSAIS_MAX}`, sql`(${connaissanceQuestions.etat} = 'a_chercher' or (${connaissanceQuestions.etat} = 'en_cours' and ${connaissanceQuestions.chercheeLe} < ${limite}::timestamptz))`))
      .orderBy(connaissanceQuestions.creeLe, connaissanceQuestions.id).limit(n).for('update', { skipLocked: true });
    if (ids.length === 0) return [];
    return tx.update(connaissanceQuestions).set({ etat: 'en_cours', chercheeLe: maintenant })
      .where(inArray(connaissanceQuestions.id, ids.map((i) => i.id))).returning();
  });
}

// Fin de recherche d'une question : trouvée (information créée), sans résultat (essai compté, reprise possible jusqu'à ESSAIS_MAX), ou erreur.
export async function finirQuestion(db: Pick<Db, 'update'>, d: { id: number; issue: string; entreeId?: number | null }): Promise<void> {
  const issue = d.issue.slice(0, 40).replace(/[^a-z0-9_]/g, '_');
  if (d.entreeId != null) {
    await db.update(connaissanceQuestions).set({ etat: 'trouvee', entreeId: d.entreeId, derniereIssue: issue, essais: sql`least(${connaissanceQuestions.essais} + 1, ${ESSAIS_MAX})` })
      .where(eq(connaissanceQuestions.id, d.id));
    return;
  }
  await db.update(connaissanceQuestions).set({
    essais: sql`least(${connaissanceQuestions.essais} + 1, ${ESSAIS_MAX})`, derniereIssue: issue,
    etat: sql`case when ${connaissanceQuestions.essais} + 1 >= ${ESSAIS_MAX} then 'sans_resultat' else 'a_chercher' end`,
  }).where(eq(connaissanceQuestions.id, d.id));
}

export async function ecarterQuestion(db: Pick<Db, 'update'>, id: number): Promise<boolean> {
  const l = await db.update(connaissanceQuestions).set({ etat: 'ecartee' })
    .where(and(eq(connaissanceQuestions.id, id), inArray(connaissanceQuestions.etat, ['a_chercher', 'sans_resultat']))).returning({ id: connaissanceQuestions.id });
  return l.length === 1;
}

// --- Réponses tirées de la base ---

export interface LigneReponseBase {
  chemin: CheminReponse;
  jeu: JeuReponse;
  issue: IssueReponseBase;
  dossierId?: number | null;
  simulation?: { filId: string; rang: number; versionOmbre: string } | null;
  gabarit?: string | null;
  entrees?: number[] | null;
  empreinteEntrees?: string | null;
  questionId?: number | null;
  regles?: string[];
}

// Une ligne par tentative ; en ombre, une seule par (fil, rang, version), l'id existant rendu en cas de conflit. En réel, une par clic (revue
// adverse du lot K : dédoublonner sur les informations candidates gardait la première issue, un second clic `ok` n'était jamais écrit).
export async function ecrireReponseBase(db: Pick<Db, 'insert' | 'select'>, l: LigneReponseBase): Promise<number> {
  const simulee = l.chemin === 'ombre';
  const valeurs = {
    chemin: l.chemin, jeu: l.jeu, issue: l.issue, simulee, dossierId: l.dossierId ?? null, filId: l.simulation?.filId ?? null, rang: l.simulation?.rang ?? null,
    versionOmbre: l.simulation?.versionOmbre ?? null, gabarit: l.issue === 'ok' ? (l.gabarit ?? null) : null, entrees: l.entrees && l.entrees.length > 0 ? l.entrees : null,
    empreinteEntrees: l.empreinteEntrees ?? null, questionId: l.questionId ?? null, version: VERSION_REPONSE_BASE, regles: l.regles ?? [],
  };
  if (!simulee) {
    const [r] = await db.insert(reponsesBase).values(valeurs).returning({ id: reponsesBase.id });
    if (!r) throw new RefusConnaissance('reponse_base_non_ecrite');
    return r.id;
  }
  const [n] = await db.insert(reponsesBase).values(valeurs).onConflictDoNothing().returning({ id: reponsesBase.id });
  if (n) return n.id;
  const ou = and(eq(reponsesBase.simulee, true), eq(reponsesBase.filId, valeurs.filId!), eq(reponsesBase.rang, valeurs.rang!), eq(reponsesBase.versionOmbre, valeurs.versionOmbre!));
  const [e] = await db.select({ id: reponsesBase.id }).from(reponsesBase).where(ou).orderBy(desc(reponsesBase.id)).limit(1);
  if (!e) throw new RefusConnaissance('reponse_base_non_ecrite');
  return e.id;
}

export async function lireReponseBase(db: Pick<Db, 'select'>, id: number): Promise<ReponseBase | null> {
  const [l] = await db.select().from(reponsesBase).where(eq(reponsesBase.id, id));
  return l ?? null;
}

// Réponse prête d'un dossier (passage réel ou bouton) : la dernière ligne `ok`, non simulée, de la version courante des gardes.
export async function reponsePreteDuDossier(db: Pick<Db, 'select'>, dossierId: number): Promise<ReponseBase | null> {
  const [l] = await db.select().from(reponsesBase)
    .where(and(eq(reponsesBase.dossierId, dossierId), eq(reponsesBase.simulee, false), eq(reponsesBase.issue, 'ok'), eq(reponsesBase.version, VERSION_REPONSE_BASE))).orderBy(desc(reponsesBase.id)).limit(1);
  return l ?? null;
}

// Appels de rédaction du jour (usage reponse_base) : plafond propre de la réponse tirée de la base.
export async function appelsReponseBaseDuJour(db: Pick<Db, 'execute'>, maintenant: Date): Promise<number> {
  const [l] = await db.execute(sql`select count(*)::int as n from appels_ia where usage = 'reponse_base'
    and le >= date_trunc('day', ${maintenant.toISOString()}::timestamptz at time zone 'Europe/Paris') at time zone 'Europe/Paris'`) as unknown as { n: number }[];
  return l?.n ?? 0;
}

export async function informationsParIds(db: Pick<Db, 'select'>, ids: readonly number[]): Promise<Information[]> {
  if (ids.length === 0) return [];
  return db.select().from(connaissanceEntrees).where(inArray(connaissanceEntrees.id, [...ids]));
}

// --- Réponse tirée de la base en automatique (H13, fin, K8 ; conception `h12/h13-fin.md` §3.2 b) ---

// Dossier d'une décision : une ligne `reponses_base` réelle l'exige (CHECK reponses_base_simulee) ; null : décision sans dossier (rien n'est tenté).
export async function dossierDeDecision(db: Pick<Db, 'select'>, decisionId: number): Promise<number | null> {
  const [l] = await db.select({ dossierId: decisions.dossierId }).from(decisions).where(eq(decisions.id, decisionId));
  return l?.dossierId ?? null;
}

export const VERROU_BASE_AUTO_JOUR = 'browx-sav:base-auto-jour';

// Plafonds réglables de la réponse tirée de la base (H13, fin, §4), un seul lecteur pour le passage, l'ombre et l'application : absents = 5 et 30 ;
// une valeur illisible lève (core/gestes-positions.ts plafondBaseDeValeur), jamais un plafond supposé.
export async function lirePlafondsBase(db: Pick<Db, 'select'>): Promise<{ parPassage: number; parJour: number }> {
  const l = await db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres).where(inArray(parametres.cle, [...CLES_PLAFONDS_BASE]));
  const v = (c: string): string | null => l.find((x) => x.cle === c)?.valeur ?? null;
  return { parPassage: plafondBaseDeValeur(CLE_BASE_PAR_PASSAGE, v(CLE_BASE_PAR_PASSAGE)), parJour: plafondBaseDeValeur(CLE_BASE_PAR_JOUR, v(CLE_BASE_PAR_JOUR)) };
}

// Ligne `BASE` planifiée à la place de T15 : dans une transaction, sous un verrou, les lignes `BASE` du jour (heure de Paris, toute issue) sont comptées ;
// à `plafondJour` (min du plafond propre à l'automatique et du plafond du jour réglé), rien n'est écrit (`plafond`) ; sinon la ligne `planifie`
// (même requête que tout envoi : une par fil et code, seule une ligne `planifie` ou `annule` reprise). null : ligne non reprenable, ou une réponse de
// question produit déjà planifiée pour ce message (index envois_une_reponse_produit de 0055) ; l'appelant planifie alors T15 comme avant, ou rien.
// Réponses tirées de la base planifiées depuis minuit à Paris, annulées comprises (une tentative compte : jamais plus que le plafond n'est tenté) ;
// même compte pour le plafond (planifierLigneBase) et pour la carte de /reglages (application/lib/gestes-page.ts faitsReglages).
export async function reponsesBaseAutoDuJour(db: Pick<Db, 'execute'>, maintenant: Date): Promise<number> {
  const [n] = await db.execute(sql`select count(*)::int as n from envois where code_message = 'BASE'
    and cree_le >= date_trunc('day', ${maintenant.toISOString()}::timestamptz at time zone 'Europe/Paris') at time zone 'Europe/Paris'`) as unknown as { n: number }[];
  return n?.n ?? 0;
}

export async function planifierLigneBase(db: Db, l: LigneEnvoi & { reponseBaseId: number }, plafondJour: number, maintenant: Date): Promise<number | 'plafond' | null> {
  try {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${VERROU_BASE_AUTO_JOUR}))`);
      if ((await reponsesBaseAutoDuJour(tx, maintenant)) >= plafondJour) return 'plafond' as const;
      const [r] = await requetePlanifierEnvoi(tx, { ...l, codeMessage: 'BASE' as LigneEnvoi['codeMessage'], modele: 'reponse_base' });
      return r?.id ?? null;
    });
  } catch (e) {
    if (violationUnique(e, 'envois_une_reponse_produit') || violationUnique(e, 'envois_reponse_base_unique')) return null;
    throw e;
  }
}

// Ligne `BASE` relue juste avant l'envoi (jobs/actions.ts executerUn) : la réponse par son id, ses informations montrées à l'IA et celles qui sont encore
// candidates du jeu `auto` (vérifiées). Jamais un texte gardé sur la ligne `envois`.
export async function relireReponseBaseAuto(db: Pick<Db, 'select'>, id: number): Promise<{ ligne: ReponseBase | null; informations: CandidateBase[]; candidates: number[] }> {
  const ligne = await lireReponseBase(db, id);
  const ids = ligne?.entrees ?? [];
  const [infos, encore] = await Promise.all([informationsParIds(db, ids), candidatesParIds(db, ids, 'auto')]);
  return { ligne, informations: infos.map(candidateDe), candidates: encore };
}

// --- Dépôt de la réponse tirée de la base (core/connaissance-reponse.ts, DepotBase) ---

export const candidateDe = (e: Information): CandidateBase => ({
  id: e.id, question: e.question, reponse: e.reponse, sujet: e.sujet, produitTitre: e.produitTitre, sources: e.sources as Source[], empreinte: e.empreinte,
  ...(e.etiquette === 'service' ? { confieeAuService: true } : {}),
});

// Branchement réel : lectures et écritures de ce module ; `enregistrerAppel` écrit la ligne appels_ia (usage `reponse_base`) de chaque appel.
export function depotBase(db: Db, enregistrerAppel: (usage: UsageClassifieur) => Promise<boolean>): DepotBase {
  return {
    titres: () => titresProduits(db),
    // Ombre : une information « À vérifier » de l'équipe est marquée (mesure : base_candidates_proposees_ombre). Fiche générale : marquée aussi.
    candidates: async (d) => (await candidates(db, d)).map((e) => ({
      ...candidateDe(e), ...(d.ombre === true && e.etat === 'proposee' && e.origine === 'equipe' ? { proposee: true } : {}), ...(e.generale === true ? { generale: true } : {}),
    })),
    candidatesSante: async (d) => (await candidatesSante(db, d)).map(candidateDe),
    noterQuestion: (q) => noterQuestion(db, q),
    ecrire: (l) => ecrireReponseBase(db, l),
    enregistrerAppel,
  };
}

// --- Page d'une demande (lot K6) ---

// Dernière sortie du routeur pour un dossier (décisions du passage, jamais une ligne d'exécuteur) : ce que lit l'admissibilité au chemin `application`.
export async function derniereSortieDuDossier(db: Pick<Db, 'select'>, dossierId: number): Promise<{ codeMessage: string | null; motif: string; urgente: boolean } | null> {
  const lignes = await db.select({ codeMessage: decisions.codeMessage, motif: decisions.motif, urgente: decisions.urgente, messageGmail: decisions.messageGmail })
    .from(decisions).where(eq(decisions.dossierId, dossierId)).orderBy(desc(decisions.id)).limit(20);
  const l = lignes.find((x) => !EXECUTEUR_CONNAISSANCE.test(x.messageGmail));
  return l === undefined ? null : { codeMessage: l.codeMessage ?? null, motif: l.motif, urgente: l.urgente };
}
const EXECUTEUR_CONNAISSANCE = new RegExp(`^(${PREFIXES_EXECUTEUR.join('|')}):`);

// Fiches générales vérifiées lues en ombre (jeu `confirme`) : bloc stable de la réponse tirée de la base, de la voie C
// (VOIEC-LIT-LA-BASE-1126) et du correcteur du rejeu.
export async function fichesGeneralesConnues(db: Pick<Db, 'select'>): Promise<CandidateBase[]> {
  return (await toutesGeneralesAdmissibles(db, { jeu: 'confirme', ombre: true })).map(candidateDe);
}

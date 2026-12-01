// Lectures de la phase 3 du rejeu, « correction » (scripts/correction-rejeu.ts, lot REJEU-AUTOCORRECTION-1126). Lecture seule : verdicts de la dernière
// exécution réussie d'une étiquette, simulations des étapes divergentes, fiches générales connues (préfixe de l'appel et doublons). Les écritures passent
// par les chemins existants (store/connaissance.ts creerInformation, store/redactions.ts deposerRedaction). Codes et identifiants seulement.
// Ni le passage ni l'ombre ne l'importent (jobs/ombre-isolement.test.ts : il lit les tables de mesure).
import { and, desc, eq, ne, or, sql } from 'drizzle-orm';
import { empreinteInformation } from '../core/connaissance-controle.ts';
import type { Source } from '../core/connaissance-controle.ts';
import type { CandidateBase } from '../core/connaissance-reponse.ts';
import { estCodeModele } from '../core/modeles.ts';
import type { Acte, EtatAppris, Socle } from '../core/redaction.ts';
import type { Db } from './db.ts';
import { connaissanceEntrees } from './schema-connaissance.ts';
import { gabaritAppris, gabaritEcrit } from './mesure-fil.ts';
import { contenuActif } from './modeles.ts';
import { executionsMesure, verdictsFil } from './schema-mesure.ts';
import { modelesAppris } from './schema-redaction.ts';
import type { EtapeMesuree } from './schema-mesure.ts';
import { simulations } from './schema-simulations.ts';
import { reponsesBase } from './schema-connaissance.ts';

// Dernière exécution RÉUSSIE de l'étiquette (mode rejeu) : une exécution en échec ou en cours n'a pas tous ses verdicts.
export async function derniereExecutionReussie(db: Pick<Db, 'select'>, etiquette: string): Promise<number | null> {
  const [l] = await db.select({ id: executionsMesure.id }).from(executionsMesure)
    .where(and(eq(executionsMesure.mode, 'rejeu'), eq(executionsMesure.etiquette, etiquette), eq(executionsMesure.statut, 'reussi')))
    .orderBy(desc(executionsMesure.id)).limit(1);
  return l?.id ?? null;
}

export interface VerdictNonVert { filId: string; echantillon: 'mesure' | 'controle'; verdict: string; etapes: EtapeMesuree[] }
export async function verdictsNonVerts(db: Pick<Db, 'select'>, executionId: number): Promise<VerdictNonVert[]> {
  const l = await db.select({ filId: verdictsFil.filId, echantillon: verdictsFil.echantillon, verdict: verdictsFil.verdict, etapes: verdictsFil.etapes }).from(verdictsFil)
    .where(and(eq(verdictsFil.executionId, executionId), ne(verdictsFil.verdict, 'vert'), sql`${verdictsFil.filId} is not null`)).orderBy(verdictsFil.id);
  return l.map((x) => ({ filId: x.filId!, echantillon: x.echantillon as VerdictNonVert['echantillon'], verdict: x.verdict, etapes: x.etapes }));
}

export interface SimulationACorriger {
  id: number; filId: string; rang: number; versionOmbre: string; messageGmail: string; reponseEquipeGmailId: string | null;
  intentionA: string | null; intentionB: string | null; numeroRetenu: string | null; identiteConfirmee: boolean | null; prenomPresent: boolean;
  codeMessage: string | null; motif: string; // ce que le service a servi à cette étape (A<id>, BASE, T<n> ou rien) et le motif de la chaîne
  sansClassifieur: boolean; // A et B n'ont pas tourné à cette étape (intentions nulles)
  faitsRedaction: string[] | null; // migration 0075 : faits de rédaction à la date de l'étape, écrits par l'ombre ; null : ligne d'avant
}
export async function simulationACorriger(db: Pick<Db, 'select'>, id: number): Promise<SimulationACorriger | null> {
  const [l] = await db.select({
    id: simulations.id, filId: simulations.filId, rang: simulations.rang, versionOmbre: simulations.versionOmbre, messageGmail: simulations.messageGmail,
    reponseEquipeGmailId: simulations.reponseEquipeGmailId, intentionA: simulations.intentionA, intentionB: simulations.intentionB, numeroRetenu: simulations.numeroRetenu,
    identiteConfirmee: simulations.identiteConfirmee, prenomPresent: simulations.prenomPresent, codeMessage: simulations.codeMessage, motif: simulations.motif,
    sansClassifieur: simulations.sansClassifieur, faitsRedaction: simulations.faitsRedaction,
  }).from(simulations).where(eq(simulations.id, id)).limit(1);
  return l ?? null;
}

// Fiches générales montrées à l'appel (préfixe stable mis en cache) : celles que la réponse tirée de la base lit en ombre (store/connaissance.ts candidates,
// jeu `confirme`, drapeau `ombre` : « À vérifier » de l'équipe comprises), pour que l'IA réponde `deja_couverte` plutôt que de recréer une fiche.
export { fichesGeneralesConnues } from './connaissance.ts';

// Doublon d'une fiche de l'équipe : même question (comme semerFichesGenerales) ou même empreinte de texte, dans n'importe quel état (vérifiée, modifiée,
// écartée par l'équipe : jamais recréée). creerInformation ne dédoublonne que deux minutes : ce contrôle-ci vient avant lui.
export async function ficheEquipeConnue(db: Pick<Db, 'select'>, question: string, reponse: string, sources: readonly Source[]): Promise<boolean> {
  const q = question.normalize('NFC').replace(/\r\n?/g, '\n').trim();
  const [l] = await db.select({ id: connaissanceEntrees.id }).from(connaissanceEntrees)
    .where(and(eq(connaissanceEntrees.origine, 'equipe'), or(eq(connaissanceEntrees.question, q), eq(connaissanceEntrees.empreinte, empreinteInformation(question, reponse, sources))))).limit(1);
  return l !== undefined;
}

// Texte du modèle que le service a servi (montré à l'IA de correction) : modèle appris par son id (texte courant), modèle de la liste par sa version
// active ; BASE, aucun code ou code inconnu : rien. Une lecture qui échoue rend null (l'appel se fait sans texte).
export async function texteServi(db: Pick<Db, 'select'>, code: string | null, simulationId?: number): Promise<string | null> {
  if (code === null) return null;
  if (/^A\d{1,6}$/.test(code)) {
    const id = Number(code.slice(1));
    const ecrit = simulationId === undefined ? null : await gabaritEcrit(db, simulationId, id).catch(() => null); // MESURE-TEXTE-ECRIT : le texte écrit pour ce message
    return ecrit ?? gabaritAppris(db, id).catch(() => null);
  }
  return estCodeModele(code) ? contenuActif(db, code).catch(() => null) : null;
}

export interface ModeleServi { id: number; etat: EtatAppris; intention: string; acte: Acte; socle: Socle; gabarit: string; version: number }
export async function modeleServi(db: Pick<Db, 'select'>, id: number): Promise<ModeleServi | null> {
  const [l] = await db.select({ id: modelesAppris.id, etat: modelesAppris.etat, intention: modelesAppris.intention, acte: modelesAppris.acte, socle: modelesAppris.socle,
    gabarit: modelesAppris.gabarit, version: modelesAppris.version }).from(modelesAppris).where(eq(modelesAppris.id, id)).limit(1);
  return l ?? null;
}

// COUVERTURE-TRACE-1201 : la tentative de la réponse tirée de la base à la même étape simulée (même fil, même rang, même version d'ombre : index unique
// `reponses_base_simulation`). Lecture seule, codes seulement : l'issue et les identifiants des fiches montrées à l'IA (`entrees`, colonne qui reçoit
// `candidates.map((c) => c.id)` dans core/connaissance-reponse.ts : fiches générales puis classées). Ces identifiants sont ceux de `connaissance_entrees.id`,
// les mêmes que le numéro `[I<id>]` du préfixe de la correction (blocGenerales -> rendreInformations, CandidateBase.id = candidateDe(e).id = e.id).
// Aucune ligne : null (la base n'a pas tenté cette étape). `entrees` nul (aucune candidate) : liste vide.
export interface TentativeBase { issue: string; entrees: number[] }
export async function tentativeBase(db: Pick<Db, 'select'>, filId: string, rang: number, versionOmbre: string): Promise<TentativeBase | null> {
  const [l] = await db.select({ issue: reponsesBase.issue, entrees: reponsesBase.entrees }).from(reponsesBase)
    .where(and(eq(reponsesBase.simulee, true), eq(reponsesBase.filId, filId), eq(reponsesBase.rang, rang), eq(reponsesBase.versionOmbre, versionOmbre))).limit(1);
  return l === undefined ? null : { issue: l.issue, entrees: l.entrees ?? [] };
}

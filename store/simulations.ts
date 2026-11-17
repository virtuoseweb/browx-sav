// Écriture des simulations (store/schema-simulations.ts), par le seul pas d'ombre (jobs/ombre-humain.ts). Ni le routeur, ni un envoi, ni le disjoncteur
// ne l'importent (jobs/ombre-isolement.test.ts). Les lectures de l'application et des scripts sont dans store/revue-simulations.ts.
import { and, asc, eq, getTableColumns, gt, isNull, like, not, sql } from 'drizzle-orm';
import type { Db } from './db.ts';
import { decisions, dossiers } from './schema.ts';
import { avisSimulations, concordances, simulations } from './schema-simulations.ts';
import type { Ecart, TexteInattendu } from './schema-simulations.ts';
import { PREFIXES_EXECUTEUR } from './tableau.ts';

export type LigneSimulation = typeof simulations.$inferInsert;

// Premier calcul gagnant, par (fil, rang, version de l'ombre) : une simulation déjà écrite pour cette version n'est jamais remplacée (une version
// corrigée du routeur écrit ses propres lignes : c'est ce qui permet de comparer les versions sur les mêmes fils). Seule exception : la ligne OUVERTE
// (rang > 1 sans réponse de l'équipe : la cliente a écrit après la dernière réponse) est remplacée tant qu'elle reste ouverte, par un nouveau calcul
// (la cliente a réécrit) ou par la réponse de l'équipe qui la ferme ; une ligne avec réponse n'est jamais touchée. true si la ligne est neuve ou remplacée.
const NON_REMPLACEES = new Set(['id', 'decisionId', 'filId', 'rang', 'versionOmbre']);
const remplacement = Object.fromEntries(Object.entries(getTableColumns(simulations)).filter(([cle]) => !NON_REMPLACEES.has(cle))
  .map(([cle, c]) => [cle, sql.raw(`excluded."${c.name}"`)]));
export async function ecrireSimulation(db: Pick<Db, 'insert' | 'delete'>, ligne: LigneSimulation): Promise<boolean> {
  const ecrites = await db.insert(simulations).values(ligne).onConflictDoUpdate({
    target: [simulations.filId, simulations.rang, simulations.versionOmbre], set: remplacement,
    setWhere: sql`${simulations.rang} > 1 and ${simulations.reponseEquipeLe} is null`,
  }).returning({ id: simulations.id });
  // Une ligne remplacée a un autre contenu : les avis et le jugement posés sur l'ancien ne la concernent plus (ils sont retirés avec lui).
  if (ecrites.length > 0 && ligne.rang !== undefined && ligne.rang > 1) {
    await db.delete(avisSimulations).where(eq(avisSimulations.simulationId, ecrites[0]!.id));
    await db.delete(concordances).where(eq(concordances.simulationId, ecrites[0]!.id));
  }
  return ecrites.length > 0;
}

// Rangs déjà simulés d'un fil pour une version de l'ombre : le pas ne calcule que les rangs manquants (jamais un appel de classifieur refait).
export async function rangsSimules(db: Pick<Db, 'select'>, filId: string, versionOmbre: string): Promise<Set<number>> {
  const lignes = await db.select({ rang: simulations.rang }).from(simulations)
    .where(and(eq(simulations.filId, filId), eq(simulations.versionOmbre, versionOmbre)));
  return new Set(lignes.map((l) => l.rang));
}

// Lignes ouvertes du fil (rang > 1, sans réponse de l'équipe) : rang et date du message simulé (à défaut, instant du calcul). Le pas ne les refait que si la
// cliente a écrit après ce message : comparer à l'instant du calcul (après les appels au modèle) manquerait un message arrivé pendant le calcul.
export async function rangsOuverts(db: Pick<Db, 'select'>, filId: string, versionOmbre: string): Promise<Map<number, Date>> {
  const lignes = await db.select({ rang: simulations.rang, le: sql<Date>`coalesce(${simulations.messageLe}, ${simulations.calculeLe})`.mapWith(simulations.calculeLe) }).from(simulations)
    .where(and(eq(simulations.filId, filId), eq(simulations.versionOmbre, versionOmbre), gt(simulations.rang, 1), isNull(simulations.reponseEquipeLe)));
  return new Map(lignes.map((l) => [l.rang, l.le]));
}

// États laissés par les rangs déjà écrits d'un fil à une version de l'ombre (jsonb brut, validé par le lecteur ; null : ligne sans état, d'avant la migration 0040) :
// le rang suivant est rejoué dans l'état du rang précédent (jobs/ombre-humain.ts), jamais dans celui d'une autre version.
export async function etatsSimules(db: Pick<Db, 'select'>, filId: string, versionOmbre: string): Promise<Map<number, unknown>> {
  const lignes = await db.select({ rang: simulations.rang, etat: simulations.etatSimule }).from(simulations)
    .where(and(eq(simulations.filId, filId), eq(simulations.versionOmbre, versionOmbre)));
  return new Map(lignes.map((l) => [l.rang, l.etat]));
}

// La réponse de l'équipe arrive sur une ligne ouverte dont l'entrée n'a pas changé : seules les deux colonnes de réponse changent (aucun appel d'IA,
// l'avis déjà donné reste valable). Sans effet sur une ligne qui a déjà sa réponse.
export async function fermerRangOuvert(db: Pick<Db, 'update'>, filId: string, versionOmbre: string, rang: number, reponse: { id: string | null; le: Date }): Promise<boolean> {
  const l = await db.update(simulations).set({ reponseEquipeGmailId: reponse.id, reponseEquipeLe: reponse.le })
    .where(and(eq(simulations.filId, filId), eq(simulations.versionOmbre, versionOmbre), eq(simulations.rang, rang), gt(simulations.rang, 1), isNull(simulations.reponseEquipeLe)))
    .returning({ id: simulations.id });
  return l.length > 0;
}

// Codes d'une liste du routeur (signaux, familles) : seuls les caractères permis par la contrainte `simulations_faits`, vingt au plus.
export const codesBornes = (valeurs: readonly string[]): string[] => valeurs.slice(0, 20).map((v) => v.replace(/[^A-Za-z0-9_:.-]/g, '_').slice(0, 60));
export const borne200 = (v: string): string => v.slice(0, 200);
// Motif du texte (texte_inattendu.motif) : la classe de la contrainte `simulations_texte_inattendu` ; tout autre caractère devient « _ », jamais une ligne refusée.
export const motifTexteBorne = (v: string): string => v.replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 200) || '_';

// --- Pour scripts/juge-concordance.ts : lignes à juger et écriture de la concordance ---

export type CibleJuge = { genre: 'decision' | 'simulation'; id: number };
export interface LigneAJuger {
  cible: CibleJuge;
  decisionId: number; // décision réelle (la première du fil pour une simulation)
  dossierId: number | null;
  filId: string;
  rang: number | null; // simulation : k-ième réponse de l'équipe ; décision réelle : null
  messageGmail: string;
  memeMessage: true; // tenu par le juge : une demande lue qui ne se termine pas au message décidé est exclue (demande_decalee)
  route: string;
  codeMessage: string | null;
  actions: string[];
  motif: string;
  regle: string;
  flux: string | null;
  intentionA: string | null;
  intentionB: string | null;
  sansClassifieur: boolean;
  reponseEquipeGmailId: string | null; // null pour une décision réelle : la réponse de l'équipe se cherche dans le fil
  reponseEquipeLe: Date | null;
  source: string;
  versionOmbre: string; // version du routeur de la ligne (simulation : version de l'ombre ; décision : version de la décision)
  texteInattendu: TexteInattendu | null; // simulation d'un fil à pièce non demandée : route et motif que le texte aurait donnés ; null sinon
  jugeeParCetteVersion: boolean; // une concordance existe déjà pour la version du juge demandée
}

const RE_EXECUTEUR = `^(${PREFIXES_EXECUTEUR.join('|')}):`;

// Simulations (une par réponse de l'équipe) puis décisions réelles « laissées à l'équipe » (exception, hors fil repris : celles-là sont remplacées par
// leur simulation de rang 1 quand celle-ci a sa réponse de l'équipe ; sans réponse, le juge l'écarte et la décision reste jugée) ; plus anciennes d'abord. Codes et identifiants seulement.
export async function requeteLignesJuge(db: Pick<Db, 'select'>, versionJuge: string): Promise<LigneAJuger[]> {
  const sims = await db.select({
    id: simulations.id, decisionId: simulations.decisionId, dossierId: decisions.dossierId, filId: simulations.filId, rang: simulations.rang, messageGmail: simulations.messageGmail,
    route: simulations.route, codeMessage: simulations.codeMessage, actions: simulations.actions, motif: simulations.motif, regle: simulations.regle, flux: simulations.flux,
    intentionA: simulations.intentionA, intentionB: simulations.intentionB, sansClassifieur: simulations.sansClassifieur, reponseEquipeGmailId: simulations.reponseEquipeGmailId,
    reponseEquipeLe: simulations.reponseEquipeLe, source: simulations.source, version: simulations.versionOmbre, texteInattendu: simulations.texteInattendu,
    deja: sql<boolean>`exists (select 1 from ${concordances} where ${concordances.simulationId} = ${simulations.id} and ${concordances.versionJuge} = ${versionJuge})`,
  }).from(simulations).innerJoin(decisions, eq(decisions.id, simulations.decisionId)).orderBy(asc(simulations.calculeLe), asc(simulations.id));
  const decs = await db.select({
    id: decisions.id, dossierId: decisions.dossierId, filId: decisions.filId, messageGmail: decisions.messageGmail, route: decisions.route, codeMessage: decisions.codeMessage,
    actions: decisions.actions, motif: decisions.motif, regle: decisions.regle, flux: dossiers.flux, intentionA: decisions.intentionA, intentionB: decisions.intentionB,
    version: decisions.versionRouteur,
    deja: sql<boolean>`exists (select 1 from ${concordances} where ${concordances.decisionId} = ${decisions.id} and ${concordances.versionJuge} = ${versionJuge})`,
  }).from(decisions).leftJoin(dossiers, eq(dossiers.id, decisions.dossierId)).where(and(
    eq(decisions.route, 'exception'), not(eq(decisions.motif, 'fil_humain')), not(sql`${decisions.messageGmail} ~ ${RE_EXECUTEUR}`), not(like(decisions.versionRouteur, '%-rejeu')),
    sql`not exists (select 1 from ${simulations} where ${simulations.decisionId} = ${decisions.id} and ${simulations.reponseEquipeLe} is not null)`, // sa simulation de rang 1 avec réponse la remplace (jamais deux lignes pour le même moment)
  )).orderBy(asc(decisions.decideLe), asc(decisions.id));
  return [
    ...sims.map((s): LigneAJuger => ({
      cible: { genre: 'simulation', id: s.id }, decisionId: s.decisionId, dossierId: s.dossierId, filId: s.filId, rang: s.rang, messageGmail: s.messageGmail, memeMessage: true,
      route: s.route, codeMessage: s.codeMessage, actions: s.actions, motif: s.motif, regle: s.regle, flux: s.flux, intentionA: s.intentionA, intentionB: s.intentionB,
      sansClassifieur: s.sansClassifieur, reponseEquipeGmailId: s.reponseEquipeGmailId, reponseEquipeLe: s.reponseEquipeLe, source: s.source, versionOmbre: s.version, texteInattendu: s.texteInattendu, jugeeParCetteVersion: s.deja,
    })),
    ...decs.map((d): LigneAJuger => ({
      cible: { genre: 'decision', id: d.id }, decisionId: d.id, dossierId: d.dossierId, filId: d.filId, rang: null, messageGmail: d.messageGmail, memeMessage: true, route: d.route,
      codeMessage: d.codeMessage, actions: d.actions, motif: d.motif, regle: d.regle, flux: d.flux, intentionA: d.intentionA, intentionB: d.intentionB, sansClassifieur: false,
      reponseEquipeGmailId: null, reponseEquipeLe: null, source: 'chaine', versionOmbre: d.version, texteInattendu: null, jugeeParCetteVersion: d.deja,
    })),
  ];
}

export interface NouvelleConcordance {
  cible: CibleJuge;
  versionJuge: string;
  processusEquipe: string | null;
  intentionTraitee: string | null;
  confiance: string | null;
  verdictJuge: string;
  ecart: Ecart;
  reponseEquipeLe: Date | null;
}

// Un jugement par cible et par version du juge : un nouveau remplace l'ancien (transaction, jamais deux lignes).
export async function ecrireConcordance(db: Pick<Db, 'transaction'>, c: NouvelleConcordance): Promise<void> {
  const colonne = c.cible.genre === 'decision' ? concordances.decisionId : concordances.simulationId;
  await db.transaction(async (tx) => {
    await tx.delete(concordances).where(and(eq(colonne, c.cible.id), eq(concordances.versionJuge, c.versionJuge)));
    await tx.insert(concordances).values({
      decisionId: c.cible.genre === 'decision' ? c.cible.id : null, simulationId: c.cible.genre === 'simulation' ? c.cible.id : null, versionJuge: c.versionJuge,
      processusEquipe: c.processusEquipe, intentionTraitee: c.intentionTraitee, confiance: c.confiance, verdictJuge: c.verdictJuge, ecart: c.ecart, reponseEquipeLe: c.reponseEquipeLe,
    });
  });
}

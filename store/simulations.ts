// Écriture des simulations (store/schema-simulations.ts), par le seul pas d'ombre (jobs/ombre-humain.ts). Ni le routeur, ni un envoi, ni le disjoncteur
// ne l'importent (jobs/ombre-isolement.test.ts). Les lectures de l'application et des scripts sont dans store/revue-simulations.ts.
import { and, asc, eq, getTableColumns, gt, isNull, like, not, sql } from 'drizzle-orm';
import type { Db } from './db.ts';
import { decisions, dossiers } from './schema.ts';
import { avisSimulations, concordances, simulations } from './schema-simulations.ts';
import type { CauseGravite, Ecart, GraviteJuge, TexteInattendu } from './schema-simulations.ts';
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
  numeroRetenu: string | null;
  // Geste ou fiche de remboursement que le service a préparé pour ce moment (H12 e, lot J1c) : simulation, geste ou fiche simulés écrits juste après ce calcul
  // (même décision et même message pour un geste, même dossier et même commande pour une fiche), sans autre calcul entre les deux ; `inconnu` quand un
  // geste ou une fiche simulés de la même commande existaient déjà (la contrainte unique par commande empêche ce calcul d'écrire le sien : jamais deviné).
  // Décision réelle : geste ou fiche réels, jamais `inconnu`.
  geste: GesteService | null;
  issueBase: string | null; // simulation : issue de la réponse tirée de la base de connaissance (reponses_base), sinon null
  appris?: { acte: string; intention: string } | null; // JUGE-APPRIS-1218 : modèle appris (code A<id>) : acte et intention, sinon null
}
export type GesteService = 'annulation' | 'adresse' | 'renvoi' | 'remboursement' | 'tva' | 'retour' | 'inconnu';
// Motifs sous lesquels une simulation peut préparer un geste (core/preparation.ts, gesteDeDecision).
const MOTIFS_GESTE = ['intention_annulation_sans_flux', 'intention_modification_sans_flux'] as const;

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
    numeroRetenu: simulations.numeroRetenu,
    appris: sql<{ acte: string; intention: string } | null>`(select json_build_object('acte', m.acte, 'intention', m.intention) from modeles_appris m
      where ${simulations.codeMessage} ~ '^A[0-9]+$' and m.id::text = substring(${simulations.codeMessage} from 2))`,
    issueBase: sql<string | null>`(select rb.issue from reponses_base rb where rb.simulee and rb.fil_id = ${simulations.filId} and rb.rang = ${simulations.rang} and rb.version_ombre = ${simulations.versionOmbre} limit 1)`,
    // Rattachement par instant : écrit après ce calcul, aucun autre calcul du même message (geste) ou de la même commande (fiche) entre les deux.
    gesteRattache: sql<string | null>`(select g.type from gestes g where g.simule and g.decision_id = ${simulations.decisionId} and g.message_gmail = ${simulations.messageGmail}
      and g.cree_le >= ${simulations.calculeLe} and not exists (select 1 from simulations s2 where s2.decision_id = ${simulations.decisionId}
      and s2.message_gmail = ${simulations.messageGmail} and s2.calcule_le > ${simulations.calculeLe} and s2.calcule_le <= g.cree_le) order by g.cree_le, g.id limit 1)`,
    // Fiche : la clé est (dossier, commande) ; le calcul intercalé se cherche donc dans tout le dossier, jamais dans le seul fil (deux fils, une fiche).
    ficheRattachee: sql<boolean>`exists (select 1 from fiches_remboursement f where f.simulee and f.dossier_id = ${decisions.dossierId} and f.commande = ${simulations.numeroRetenu}
      and f.cree_le >= ${simulations.calculeLe} and not exists (select 1 from simulations s2 join decisions d2 on d2.id = s2.decision_id
      where d2.dossier_id = ${decisions.dossierId} and s2.numero_retenu = ${simulations.numeroRetenu} and s2.calcule_le > ${simulations.calculeLe} and s2.calcule_le <= f.cree_le))`,
    // Antériorité par commande (clé des contraintes uniques gestes et fiches) ; un geste seulement sous les motifs qui en préparent un.
    anterieur: sql<boolean>`((${simulations.route} = 'exception' and ${simulations.motif} in (${sql.join(MOTIFS_GESTE.map((m) => sql`${m}`), sql`, `)})
      and exists (select 1 from gestes g where g.simule and g.commande = ${simulations.numeroRetenu} and g.cree_le < ${simulations.calculeLe}))
      or (${simulations.numeroRetenu} is not null and exists (select 1 from fiches_remboursement f where f.simulee and f.commande = ${simulations.numeroRetenu}
      and f.cree_le < ${simulations.calculeLe})))`,
  }).from(simulations).innerJoin(decisions, eq(decisions.id, simulations.decisionId)).orderBy(asc(simulations.calculeLe), asc(simulations.id));
  const decs = await db.select({
    id: decisions.id, dossierId: decisions.dossierId, filId: decisions.filId, messageGmail: decisions.messageGmail, route: decisions.route, codeMessage: decisions.codeMessage,
    actions: decisions.actions, motif: decisions.motif, regle: decisions.regle, flux: dossiers.flux, intentionA: decisions.intentionA, intentionB: decisions.intentionB,
    version: decisions.versionRouteur,
    deja: sql<boolean>`exists (select 1 from ${concordances} where ${concordances.decisionId} = ${decisions.id} and ${concordances.versionJuge} = ${versionJuge})`,
    numeroRetenu: decisions.numeroRetenu,
    gesteReel: sql<string | null>`(select g.type from gestes g where not g.simule and g.decision_id = ${decisions.id} order by g.cree_le, g.id limit 1)`,
    // La fiche réelle suit la décision la plus proche avant elle sur la même commande (ni exécuteur ni rejeu) : jamais une décision plus ancienne.
    ficheReelle: sql<boolean>`exists (select 1 from fiches_remboursement f where not f.simulee and f.dossier_id = ${decisions.dossierId} and f.commande = ${decisions.numeroRetenu}
      and f.cree_le >= ${decisions.decideLe} and not exists (select 1 from decisions d2 where d2.dossier_id = ${decisions.dossierId} and d2.numero_retenu = ${decisions.numeroRetenu}
      and d2.decide_le > ${decisions.decideLe} and d2.decide_le <= f.cree_le and d2.message_gmail !~ ${RE_EXECUTEUR} and d2.version_routeur not like '%-rejeu'))`,
  }).from(decisions).leftJoin(dossiers, eq(dossiers.id, decisions.dossierId)).where(and(
    eq(decisions.route, 'exception'), not(eq(decisions.motif, 'fil_humain')), not(sql`${decisions.messageGmail} ~ ${RE_EXECUTEUR}`), not(like(decisions.versionRouteur, '%-rejeu')),
    sql`not exists (select 1 from ${simulations} where ${simulations.decisionId} = ${decisions.id} and ${simulations.reponseEquipeLe} is not null)`, // sa simulation de rang 1 avec réponse la remplace (jamais deux lignes pour le même moment)
  )).orderBy(asc(decisions.decideLe), asc(decisions.id));
  return [
    ...sims.map((s): LigneAJuger => ({
      cible: { genre: 'simulation', id: s.id }, decisionId: s.decisionId, dossierId: s.dossierId, filId: s.filId, rang: s.rang, messageGmail: s.messageGmail, memeMessage: true,
      route: s.route, codeMessage: s.codeMessage, actions: s.actions, motif: s.motif, regle: s.regle, flux: s.flux, intentionA: s.intentionA, intentionB: s.intentionB,
      sansClassifieur: s.sansClassifieur, reponseEquipeGmailId: s.reponseEquipeGmailId, reponseEquipeLe: s.reponseEquipeLe, source: s.source, versionOmbre: s.version, texteInattendu: s.texteInattendu, jugeeParCetteVersion: s.deja,
      numeroRetenu: s.numeroRetenu, issueBase: s.issueBase, appris: s.appris,
      geste: (s.gesteRattache as GesteService | null) ?? (s.ficheRattachee ? 'remboursement' : s.anterieur ? 'inconnu' : null),
    })),
    ...decs.map((d): LigneAJuger => ({
      cible: { genre: 'decision', id: d.id }, decisionId: d.id, dossierId: d.dossierId, filId: d.filId, rang: null, messageGmail: d.messageGmail, memeMessage: true, route: d.route,
      codeMessage: d.codeMessage, actions: d.actions, motif: d.motif, regle: d.regle, flux: d.flux, intentionA: d.intentionA, intentionB: d.intentionB, sansClassifieur: false,
      reponseEquipeGmailId: null, reponseEquipeLe: null, source: 'chaine', versionOmbre: d.version, texteInattendu: null, jugeeParCetteVersion: d.deja,
      numeroRetenu: d.numeroRetenu, issueBase: null, appris: null, geste: (d.gesteReel as GesteService | null) ?? (d.ficheReelle ? 'remboursement' : null),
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
  // Juge v2 (H12 e, lot J1) : les huit champs ensemble (CHECK concordances_v2), ou aucun (ligne v1).
  v2?: ChampsJugeV2;
}
export interface ChampsJugeV2 {
  codeEquipe: string;
  gestesEquipe: readonly string[];
  substantielle: boolean;
  theme: string;
  issueEquipe: string;
  issueService: string;
  gravite: GraviteJuge;
  causeGravite: CauseGravite;
}

// Un jugement par cible et par version du juge : un nouveau remplace l'ancien (transaction, jamais deux lignes).
export async function ecrireConcordance(db: Pick<Db, 'transaction'>, c: NouvelleConcordance): Promise<void> {
  const colonne = c.cible.genre === 'decision' ? concordances.decisionId : concordances.simulationId;
  await db.transaction(async (tx) => {
    await tx.delete(concordances).where(and(eq(colonne, c.cible.id), eq(concordances.versionJuge, c.versionJuge)));
    await tx.insert(concordances).values({
      decisionId: c.cible.genre === 'decision' ? c.cible.id : null, simulationId: c.cible.genre === 'simulation' ? c.cible.id : null, versionJuge: c.versionJuge,
      processusEquipe: c.processusEquipe, intentionTraitee: c.intentionTraitee, confiance: c.confiance, verdictJuge: c.verdictJuge, ecart: c.ecart, reponseEquipeLe: c.reponseEquipeLe,
      ...(c.v2 === undefined ? {} : {
        codeEquipe: c.v2.codeEquipe, gestesEquipe: [...c.v2.gestesEquipe], substantielle: c.v2.substantielle, theme: c.v2.theme, issueEquipe: c.v2.issueEquipe,
        issueService: c.v2.issueService, gravite: c.v2.gravite, causeGravite: c.v2.causeGravite,
      }),
    });
  });
}

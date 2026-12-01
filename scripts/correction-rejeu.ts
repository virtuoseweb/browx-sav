// Rejeu à l'aveugle, phase 3 « correction » (lot REJEU-AUTOCORRECTION-1126). Après la phase 1 (`jobs/ombre-humain.ts --rejeu-complet --etiquette <x>`) et la
// phase 2 (`scripts/rapport-rejeu-fil.ts --rejeu-complet --etiquette <x>`) :
// `node --env-file=<fichier> scripts/correction-rejeu.ts --rejeu-complet --etiquette <x> [--budget-usd N] [--max-fils N] [--sortie <chemin>]`
// Pour chaque fil non vert de la dernière exécution RÉUSSIE de l'étiquette, à la première étape divergente (rupture) où l'équipe a répondu : relit Gmail (lecture
// seule, cadencée comme la phase 2), anonymise la demande et la réponse de l'équipe (core/anonymize.ts), puis UN appel Claude (core/correction-rejeu.ts,
// fiches générales connues en préfixe stable mis en cache) rend une fiche générale neuve, un modèle appris à fond réel, « déjà couverte » ou « non
// généralisable ». Fiche : contrôles de la base et du filtre de l'IA, doublon refusé, puis creerInformation (origine `equipe`, auteur `service` : « À
// vérifier »). Gabarit : contrôles de la voie C, puis le juge de la voie C (second appel, il ne peut que refuser : garde-fou d'AGENTS.md), puis la naissance
// de la voie C (store/redactions.ts deposerRedaction) sous une version d'ombre propre à la correction. Un refus est compté, jamais contourné.
// Jamais enseigné, compté à part : le TÉMOIN seul (un quart des fils, core/correction-rejeu.ts dansTemoin), rejoué par le rejeu restreint
// (`--seulement-non-verts-de`), qui mesure la généralisation. Les fils de CONTRÔLE de la phase 2 sont enseignés (second passage, 2026-11-26), comptés à part.
// Modèle appris creux : quand le service a servi `A<id>` à l'étape de rupture et qu'un gabarit est accepté pour la même intention, le même socle et le
// même acte, le texte du modèle servi est REMPLACÉ en place (store/redactions.ts corrigerAppris, contrôles de la correction de l'équipe, version +1) :
// le moteur ne voit que l'acte, l'intention et le socle (core/redaction.ts descriptionApprise), il reprend donc le même modèle au rejeu suivant, avec le
// nouveau texte ; aucun doublon. Un nouveau texte à marqueurs passe le modèle `appris` (etatApresCorrection, règle existante) : il sort du choix du moteur
// jusqu'à ce que l'équipe retire ses marqueurs.
// Gardes de la phase 2, reprises telles quelles (gardesRejeu), toutes avant de fabriquer un client Gmail ou Claude : jamais sur GitHub ; base sans la marque
// `rejeu_complet_base_jetable` = `oui` refusée ; interrupteur d'arrêt ; plafond mensuel d'IA. Coût dans `appels_ia` (usage `autre` pour la correction,
// `juge_redaction` pour le juge ; jamais `redaction`, que le plafond du jour de la voie C compte). Sortie : codes, compteurs, empreintes de fil seulement.
import { gabaritEcrit } from '../store/mesure-fil.ts';
import { writeFileSync } from 'node:fs';
import { accessToken, getThread } from '../connectors/gmail.ts';
import type { FilGmail } from '../connectors/gmail.ts';
import { sansNosBrouillons } from '../connectors/gmail-brouillons.ts';
import { anonymize, collectNames, normaliserEspaces, stripQuoted, stripSignature } from '../core/anonymize.ts';
import { executerStructure } from '../core/classifieurs.ts';
import type { ResultatStructure, UsageClassifieur } from '../core/classifieurs.ts';
import { AUTEUR_SERVICE, ISSUES_REPONSE_BASE } from '../core/connaissance-controle.ts';
import type { Source } from '../core/connaissance-controle.ts';
import { blocGenerales } from '../core/connaissance-reponse.ts';
import type { CandidateBase } from '../core/connaissance-reponse.ts';
import {
  analyserCorrection, codeService, contenuCorrection, contenuJugeCorrection, contenuSeconde, controlerGabaritCorrection, dansTemoin, etapeACorriger, faitsDeSimulation,
  MODELE_CORRECTION, reecrivable, refusRegle, SCHEMA_CORRECTION, sourceCorrection, SYSTEME_CORRECTION, SYSTEME_CORRECTION_SECONDE, SYSTEME_JUGE_CORRECTION, versionCorrection,
  verdictJugeCorrection,
} from '../core/correction-rejeu.ts';
import type { EntreeCorrection, SortieCorrection } from '../core/correction-rejeu.ts';
import { exigerCleHachage } from '../core/hachage.ts';
import { coutUsd } from '../core/prix-claude.ts';
import { MODELE_JUGE_REDACTION, SCHEMA_JUGE } from '../core/redaction.ts';
import type { Apprentissage, DepotFait, EtatAppris, FaitRedaction, LigneRedaction, SortieJuge } from '../core/redaction.ts';
import { createClient } from '../eval/classify-run.ts';
import { hacherId } from '../eval/extract.ts';
import { analyserFil, objetClassifieur, retirerCitationFinale, texteClassifieur } from '../jobs/entree.ts';
import { deNotreCote, rangsDuFil } from '../jobs/ombre-rangs.ts';
import { enregistrerAppel } from '../store/appels-ia.ts';
import { creerInformation, RefusConnaissance } from '../store/connaissance.ts';
import {
  derniereExecutionReussie, ficheEquipeConnue, fichesGeneralesConnues, modeleServi, simulationACorriger, tentativeBase, texteServi, verdictsNonVerts,
} from '../store/correction-rejeu.ts';
import type { ModeleServi, SimulationACorriger, TentativeBase, VerdictNonVert } from '../store/correction-rejeu.ts';
import { erreurCourte, ouvrir } from '../store/db.ts';
import { corrigerAppris, deposerRedaction, RefusAppris } from '../store/redactions.ts';
import { cadencer, gardesRejeu, lireOptionsRejeuFil, PAUSE_LECTURE_FIL_MS, VARIABLES_REJEU } from './rapport-rejeu-fil.ts';
import type { OptionsRejeuFil } from './rapport-rejeu-fil.ts';

export type UsageCout = 'autre' | 'juge_redaction';
export interface DepsCorrection {
  boite: string;
  executionSource(etiquette: string): Promise<number | null>;
  nonVerts(executionId: number): Promise<VerdictNonVert[]>;
  simulation(id: number): Promise<SimulationACorriger | null>;
  lireFil(id: string): Promise<FilGmail>;
  fiches(): Promise<CandidateBase[]>;
  appeler(e: { prefixe: string; contenu: string; seconde?: boolean }): Promise<ResultatStructure<SortieCorrection>>; // seconde : consigne de seconde écriture
  // Juge de la correction : celui de la voie C, plus la réponse de l'équipe comme source (core/correction-rejeu.ts SYSTEME_JUGE_CORRECTION).
  juger(e: { message: { objet: string; texte: string }; faits: readonly FaitRedaction[]; gabarit: string; reponseEquipe: string }): Promise<ResultatStructure<SortieJuge>>;
  ficheConnue(question: string, reponse: string, sources: readonly Source[]): Promise<boolean>;
  creerFiche(f: { sujet: string; question: string; reponse: string; sources: Source[] }): Promise<void>; // lève RefusConnaissance sur un refus de la base
  deposerGabarit(l: LigneRedaction, a: Apprentissage): Promise<DepotFait | null>;
  texteEcrit?(simulationId: number, modeleId: number): Promise<string | null>; // texte écrit par la voie C pour cette étape (store/mesure-fil.ts gabaritEcrit)
  texteServi(code: string | null, simulationId: number): Promise<string | null>; // texte servi à l'étape : écrit pour elle (voie C), sinon celui du modèle (A<id>, T<n>) ; null sinon
  modele(id: number): Promise<ModeleServi | null>;
  tentativeBase?(filId: string, rang: number, versionOmbre: string): Promise<TentativeBase | null>; // COUVERTURE-TRACE-1201 : tentative `reponses_base` de la même étape simulée
  remplacer(m: { id: number; gabarit: string; versionVue: number }): Promise<EtatAppris>; // lève RefusAppris sur un refus
  journaliserCout(usage: UsageCout, modele: string, u: UsageClassifieur): Promise<void>;
  maintenant(): Date;
}

export interface FilCorrige { empreinte: string; issue: string }
export interface BilanCorrection {
  etiquette: string;
  executionId: number | null;
  comptes: Record<string, number>;
  fils: FilCorrige[];
  coutUsd: number;
  nouveautes: number; // fiches créées + modèles nés : 0 = stagnation (la boucle n'avance plus)
  reglesRefusees: Record<string, number>; // gabarits refusés, après seconde écriture : règles du code et codes du juge (`juge_<code>`)
}

// Demande (le fil lu par le routeur à ce rang) et vraie réponse de l'équipe, anonymisées ; ou un code de refus. Tout reste en mémoire.
export function paireAnonymisee(fil: FilGmail, s: SimulationACorriger, boite: string): { objet: string; demande: string; reponse: string; noms: string[] } | { refus: string } {
  const message = fil.messages.find((m) => m.id === s.reponseEquipeGmailId);
  if (message === undefined) return { refus: 'reponse_introuvable' };
  const lu = rangsDuFil(fil, boite).rangs.find((r) => r.rang === s.rang)?.fil;
  const analyse = lu === undefined ? null : analyserFil(lu, boite);
  if (analyse === null || analyse.type === 'ecarte') return { refus: 'demande_introuvable' };
  if (analyse.fil.dernierMessage !== s.messageGmail) return { refus: 'demande_decalee' };
  const noms = [...new Set([
    ...fil.messages.filter((m) => !deNotreCote(m, boite)).flatMap((m) => collectNames({ from: [m.de.nom, m.repondreA?.nom, ...m.a.map((d) => d.nom)], texte: m.texte })),
    ...collectNames({ texte: message.texte }),
  ])];
  const reponse = anonymize(stripSignature(stripQuoted(retirerCitationFinale(normaliserEspaces(message.texte)))), noms).trim();
  if (reponse === '') return { refus: 'reponse_vide' };
  return { objet: anonymize(objetClassifieur(analyse.fil), noms), demande: anonymize(texteClassifieur(analyse.fil), noms), reponse, noms };
}

const INTENTION = /^[a-z_]{1,40}$/;

// COUVERTURE-TRACE-1201 (instrumentation, aucune règle changée) : pour un fil jugé « déjà couvert », la fiche couvrante faisait-elle partie des candidates de la
// tentative de la réponse tirée de la base à la même étape simulée, et quelle issue la base a-t-elle rendue ? Correspondance : le numéro rendu par l'IA
// (`[I12]` du préfixe, blocGenerales) est `connaissance_entrees.id`, identifiant que `reponses_base.entrees` porte pour chaque fiche montrée à la base.
// Codes seulement : `couverte_base_sans_tentative`, `couverte_base_fiche_candidate_issue_<issue>`, `couverte_base_fiche_absente_issue_<issue>` (issue hors liste fermée : `autre`).
async function tracerCouverture(d: DepsCorrection, s: SimulationACorriger, fiche: number, compter: (cle: string) => void): Promise<void> {
  if (d.tentativeBase === undefined) return;
  const t = await d.tentativeBase(s.filId, s.rang, s.versionOmbre).catch(() => 'echec' as const);
  if (t === 'echec') { compter('couverte_base_lecture_echouee'); return; }
  if (t === null) { compter('couverte_base_sans_tentative'); return; }
  const issue = (ISSUES_REPONSE_BASE as readonly string[]).includes(t.issue) ? t.issue : 'autre';
  compter(`couverte_base_fiche_${t.entrees.includes(fiche) ? 'candidate' : 'absente'}_issue_${issue}`);
}

export async function corrigerFils(d: DepsCorrection, o: Pick<OptionsRejeuFil, 'etiquette' | 'maxFils' | 'budgetUsd'>): Promise<BilanCorrection> {
  const comptes: Record<string, number> = {};
  const compter = (cle: string, n = 1): void => { comptes[cle] = (comptes[cle] ?? 0) + n; };
  const bilan: BilanCorrection = { etiquette: o.etiquette, executionId: null, comptes, fils: [], coutUsd: 0, nouveautes: 0, reglesRefusees: {} };
  const refusees = (codes: readonly string[]): void => { for (const x of new Set(codes)) bilan.reglesRefusees[x] = (bilan.reglesRefusees[x] ?? 0) + 1; };
  const executionId = await d.executionSource(o.etiquette);
  if (executionId === null) { compter('aucune_execution_reussie'); return bilan; }
  bilan.executionId = executionId;
  const fils = await d.nonVerts(executionId);
  compter('fils_non_verts', fils.length);
  const fiches = await d.fiches();
  comptes.fiches_generales_avant = fiches.length;
  const prefixe = blocGenerales(fiches);
  const ids = new Set(fiches.map((f) => f.id));
  let cout = 0;
  const payer = async (usage: UsageCout, modele: string, u: UsageClassifieur): Promise<void> => {
    cout += coutUsd(modele, u);
    await d.journaliserCout(usage, modele, u).catch(() => compter('cout_non_journalise'));
  };
  const vues = new Set<string>(); // questions créées dans cette exécution
  const remplaces = new Set<number>(); // modèles appris remplacés dans cette exécution
  let n = 0;
  for (const v of fils) {
    const empreinte = hacherId(v.filId);
    const issue = (x: string): void => { compter(x); bilan.fils.push({ empreinte, issue: x }); };
    // Jamais enseigné : le témoin, compté à part, rejoué au tour suivant. L'échantillon de contrôle du juge est enseigné, compté à part.
    if (dansTemoin(v.filId)) { compter('fils_temoin_jamais_enseignes'); compter(`temoin_${v.verdict}`); continue; }
    if (v.echantillon === 'controle') compter('fils_controle_enseignables');
    const etape = etapeACorriger(v.etapes);
    if ('nonEnseignable' in etape) { issue(`non_enseignable_${etape.nonEnseignable}`); continue; }
    const s = await d.simulation(etape.etape.simulation_id!);
    if (s === null) { issue('simulation_introuvable'); continue; }
    if (s.reponseEquipeGmailId === null) { issue('sans_reponse_equipe'); continue; }
    if (n >= o.maxFils) { compter('fils_hors_max'); continue; }
    if (cout >= o.budgetUsd) { compter('fils_hors_budget'); continue; }
    n += 1;
    let fil: FilGmail;
    try {
      fil = await d.lireFil(s.filId);
    } catch {
      issue('fil_illisible'); // aucune cause gardée : elle pourrait citer le fil
      continue;
    }
    const paire = paireAnonymisee(fil, s, d.boite);
    if ('refus' in paire) { issue(paire.refus); continue; }
    const intention = s.intentionA ?? s.intentionB;
    const faits = faitsDeSimulation(s);
    const servi = codeService(s.codeMessage);
    const texte = await d.texteServi(s.codeMessage, etape.etape.simulation_id!).catch(() => null);
    const service = { code: servi, statut: etape.etape.statut, cause: etape.etape.cause, texte: texte === null ? null : anonymize(texte, paire.noms) };
    const entree: EntreeCorrection = { objet: paire.objet, demande: paire.demande, reponseEquipe: paire.reponse, intention: intention ?? 'autre', faits, service };
    let r: ResultatStructure<SortieCorrection>;
    try {
      r = await d.appeler({ prefixe, contenu: contenuCorrection(entree) });
    } catch {
      issue('appel_en_echec');
      continue;
    }
    await payer('autre', MODELE_CORRECTION, r.usage);
    if (!r.ok) {
      issue(`appel_${r.erreur.motif}`);
      if (r.erreur.fatale) { compter('arret_erreur_fatale'); break; }
      continue;
    }
    const dec = analyserCorrection(r.sortie, ids);
    if (dec.type === 'malformee') { issue(`malformee_${dec.cause}`); continue; }
    if (dec.type === 'deja_couverte') {
      // Pourquoi la fiche connue n'a pas servi : ce que le service a répondu et le motif de la chaîne.
      compter(`deja_couverte_service_${servi}_${s.motif.replace(/[^a-z0-9_]/gi, '_').slice(0, 60)}`);
      await tracerCouverture(d, s, dec.fiche, compter);
      issue('deja_couverte');
      continue;
    }
    if (dec.type === 'non_generalisable') { issue(`non_generalisable_${dec.raison}`); continue; }
    if (dec.type === 'regle') {
      const sources = sourceCorrection(d.maintenant());
      const refus = refusRegle(dec, sources);
      if (refus !== null) { issue(`regle_refus_${refus[0]}`); continue; }
      if (vues.has(dec.question) || await d.ficheConnue(dec.question, dec.reponse, sources)) { issue('regle_doublon'); continue; }
      try {
        await d.creerFiche({ sujet: dec.sujet, question: dec.question, reponse: dec.reponse, sources });
      } catch (e) {
        if (!(e instanceof RefusConnaissance)) throw e;
        issue(`regle_refus_base_${e.code}`);
        continue;
      }
      vues.add(dec.question);
      bilan.nouveautes += 1;
      issue('regle_creee');
      continue;
    }
    // Gabarit (voie C) : intention lue requise, contrôles de code (une seconde écriture après un refus réparable), juge, puis naissance.
    // Intention absente : A et B n'ont pas tourné à cette étape (sansClassifieur : suite, pièce, automate…) ; comptée par cause, jamais devinée.
    if (intention === null || !INTENTION.test(intention)) {
      issue(`gabarit_refus_sans_intention_${intention !== null ? 'illisible' : s.sansClassifieur ? 'sans_classifieur' : s.rang > 1 ? 'suite' : 'rang1'}`);
      continue;
    }
    let c = controlerGabaritCorrection(dec, faits, paire.noms);
    if (!c.ok && reecrivable(c.issue)) {
      compter('gabarit_seconde_ecriture');
      compter(`gabarit_seconde_ecriture_apres_${c.issue}`);
      let r2: ResultatStructure<SortieCorrection>;
      try {
        r2 = await d.appeler({ prefixe, contenu: contenuSeconde(contenuCorrection(entree), [c.issue, ...c.regles]), seconde: true });
      } catch {
        issue('gabarit_seconde_appel_en_echec');
        continue;
      }
      await payer('autre', MODELE_CORRECTION, r2.usage);
      if (!r2.ok) {
        issue(`gabarit_seconde_appel_${r2.erreur.motif}`);
        if (r2.erreur.fatale) { compter('arret_erreur_fatale'); break; }
        continue;
      }
      const d2 = analyserCorrection(r2.sortie, ids);
      if (d2.type !== 'gabarit') { refusees(c.regles); issue(`gabarit_seconde_${d2.type === 'malformee' ? `malformee_${d2.cause}` : d2.type}`); continue; }
      c = controlerGabaritCorrection(d2, faits, paire.noms);
    }
    if (!c.ok) { refusees(c.regles); issue(`gabarit_refus_${c.regles[0] ?? 'controle'}`); continue; }
    let j: ResultatStructure<SortieJuge>;
    try {
      j = await d.juger({ message: { objet: paire.objet, texte: paire.demande }, faits, gabarit: c.gabarit, reponseEquipe: paire.reponse });
    } catch {
      issue('gabarit_juge_erreur');
      continue;
    }
    await payer('juge_redaction', MODELE_JUGE_REDACTION, j.usage);
    const avis = verdictJugeCorrection(j.ok ? { ok: true, sortie: j.sortie } : { ok: false });
    if (avis.verdict !== 'accepte') {
      if (avis.verdict === 'refuse') refusees(avis.codes.map((x) => `juge_${x}`));
      issue(avis.verdict === 'erreur' ? 'gabarit_juge_erreur' : `gabarit_juge_refus_${avis.codes[0] ?? 'refus'}`);
      continue;
    }
    if (avis.partie) compter('gabarit_juge_partie_acceptee');
    if (c.inactif) compter('gabarit_a_marqueurs');
    // Modèle appris creux servi à cette étape : remplacé en place (même id, le moteur le reprend), sinon naissance ordinaire.
    const creux = s.codeMessage !== null && /^A\d{1,6}$/.test(s.codeMessage) ? await d.modele(Number(s.codeMessage.slice(1))) : null;
    const ecrit = creux === null || d.texteEcrit === undefined ? null : await d.texteEcrit(etape.etape.simulation_id!, creux.id).catch(() => null);
    const nonSupplante = s.codeMessage === null || !/^A\d{1,6}$/.test(s.codeMessage) ? null
      : creux === null ? 'introuvable' : creux.etat === 'coupe' ? 'coupe' : creux.intention !== intention ? 'intention' : creux.socle !== c.socle ? 'socle'
      : creux.acte !== c.acte ? 'acte'
      : ecrit !== null && ecrit !== creux.gabarit ? 'texte_ecrit_autre' : null; // MESURE-TEXTE-ECRIT : l'étape a servi son propre texte, pas celui du modèle
    if (creux !== null && nonSupplante === null) {
      if (creux.gabarit === c.gabarit) { issue('gabarit_supplante_deja'); continue; } // relancer ne réécrit rien
      // Un même modèle servi à plusieurs fils du tour : remplacé une fois (le premier), jamais réécrit par le suivant.
      if (remplaces.has(creux.id)) { issue('creux_deja_supplante_ce_tour'); continue; }
      let etat: EtatAppris;
      try {
        etat = await d.remplacer({ id: creux.id, gabarit: c.gabarit, versionVue: creux.version });
      } catch (e) {
        if (!(e instanceof RefusAppris)) throw e;
        issue(`gabarit_supplante_refus_${e.message.split(':')[0]}`);
        continue;
      }
      remplaces.add(creux.id);
      compter(`gabarit_supplante_etat_${etat}`);
      bilan.nouveautes += 1;
      issue('gabarit_supplante');
      continue;
    }
    if (nonSupplante !== null) compter(`creux_non_supplante_${nonSupplante}`);
    const depot = await d.deposerGabarit(
      { simulation: { filId: s.filId, rang: s.rang, versionOmbre: versionCorrection(s.versionOmbre) }, intention, issue: 'ok', regles: [], acte: c.acte, faitsCites: [...faits], gabarit: c.gabarit,
        juge: 'accepte', jugeCodes: avis.partie ? ['repond_partie'] : [] },
      { intention, acte: c.acte, socle: c.socle, gabarit: c.gabarit, ...(c.inactif ? { etat: 'appris' as const } : { horsPlafond: true as const }) },
    );
    const naissance = depot?.naissance ?? 'aucune';
    if (naissance === 'creer') bilan.nouveautes += 1;
    issue(`gabarit_${naissance}`);
  }
  comptes.fils_enseignables_traites = n;
  comptes.fiches_generales_apres = (await d.fiches()).length;
  bilan.coutUsd = cout;
  return bilan;
}

// --- Sortie : codes, compteurs et empreintes de fil seulement ---

const code = (v: string): string => v.replace(/[^A-Za-z0-9_.:+~-]/g, '?').slice(0, 100);
export function rapportCorrection(b: BilanCorrection): string {
  const l = [`# Correction du rejeu, étiquette ${code(b.etiquette)}`, '', `- exécution source : ${b.executionId ?? 'aucune'}`, `- nouveautés (fiches créées, modèles nés) : ${b.nouveautes}`,
    `- coût : ${b.coutUsd.toFixed(4)} $`, '', '## Comptes', ''];
  for (const [k, v] of Object.entries(b.comptes).sort()) l.push(`- ${code(k)} : ${v}`);
  l.push('', '## Règles refusées des gabarits, après seconde écriture', '');
  for (const [k, v] of Object.entries(b.reglesRefusees).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))) l.push(`- ${code(k)} : ${v}`);
  if (Object.keys(b.reglesRefusees).length === 0) l.push('- aucune');
  l.push('', '## Fils enseignables (empreinte, issue)', '');
  for (const f of b.fils) l.push(`- ${f.empreinte} : ${code(f.issue)}`);
  if (b.fils.length === 0) l.push('- aucun');
  return `${l.join('\n')}\n`;
}
export function compteursCorrection(b: BilanCorrection): string {
  const k = (c: string): number => b.comptes[c] ?? 0;
  return `execution=${b.executionId ?? 0} non_verts=${k('fils_non_verts')} temoin=${k('fils_temoin_jamais_enseignes')} controle=${k('fils_controle_enseignables')} `
    + `traites=${k('fils_enseignables_traites')} regles=${k('regle_creee')} gabarits=${k('gabarit_creer')} supplantes=${k('gabarit_supplante')} deja_couverte=${k('deja_couverte')} `
    + `nouveautes=${b.nouveautes} cout_usd=${b.coutUsd.toFixed(4)}`;
}

// --- Lancement ---

export interface LancementCorrection { gardes(): Promise<string | null>; deps(): Promise<DepsCorrection>; fermer(): Promise<void> }
export interface SortiesCorrection { ecrire(chemin: string, texte: string): void; journal(ligne: string): void }

export async function lancerCorrection(argv: string[], env: Record<string, string | undefined>, sorties: SortiesCorrection,
  fabrique: (v: Record<(typeof VARIABLES_REJEU)[number], string>) => LancementCorrection): Promise<number> {
  const o = lireOptionsRejeuFil(argv, env);
  const manquantes = VARIABLES_REJEU.filter((k) => !env[k]?.trim() || env[k]!.trim().startsWith('REMPLACER_'));
  if (manquantes.length > 0) throw new Error(`variables manquantes : ${manquantes.join(', ')}`);
  exigerCleHachage();
  const v = Object.fromEntries(VARIABLES_REJEU.map((k) => [k, env[k]!.trim()])) as Record<(typeof VARIABLES_REJEU)[number], string>;
  const l = fabrique(v);
  try {
    const refus = await l.gardes();
    if (refus !== null) { sorties.journal(`Correction du rejeu : ${refus}, rien n'est fait.`); return 1; }
    const b = await corrigerFils(await l.deps(), o);
    const rapport = rapportCorrection(b);
    if (o.sortie !== null) sorties.ecrire(o.sortie, rapport); else sorties.journal(rapport);
    sorties.journal(compteursCorrection(b));
    return b.executionId === null || (b.comptes.arret_erreur_fatale ?? 0) > 0 ? 1 : 0;
  } finally {
    await l.fermer();
  }
}

export function lancementCorrectionReel(v: Record<(typeof VARIABLES_REJEU)[number], string>): LancementCorrection {
  const base = ouvrir(v.DATABASE_URL);
  const { db } = base;
  return {
    fermer: () => base.fermer(),
    gardes: () => gardesRejeu(db),
    async deps() {
      const gmail = await accessToken(v.GOOGLE_REFRESH_TOKEN, v.GOOGLE_CLIENT_ID, v.GOOGLE_CLIENT_SECRET);
      const claude = createClient(v.ANTHROPIC_API_KEY);
      return {
        boite: v.SAV_MAILBOX,
        executionSource: (e) => derniereExecutionReussie(db, e),
        nonVerts: (id) => verdictsNonVerts(db, id),
        simulation: (id) => simulationACorriger(db, id),
        lireFil: cadencer((id: string) => getThread(gmail, id).then(sansNosBrouillons), PAUSE_LECTURE_FIL_MS),
        fiches: () => fichesGeneralesConnues(db),
        appeler: (e) => executerStructure(claude, {
          modele: MODELE_CORRECTION, systeme: e.seconde === true ? SYSTEME_CORRECTION_SECONDE : SYSTEME_CORRECTION, schema: SCHEMA_CORRECTION, contenu: e.contenu, prefixeStable: e.prefixe,
          versSortie: (b) => b,
        }, { maxAttempts: 2, baseDelayMs: 500 }),
        juger: (e) => executerStructure(claude, {
          modele: MODELE_JUGE_REDACTION, systeme: SYSTEME_JUGE_CORRECTION, schema: SCHEMA_JUGE, contenu: contenuJugeCorrection(e.message, e.faits, e.gabarit, e.reponseEquipe), versSortie: (b) => b,
        }, { maxAttempts: 2, baseDelayMs: 500 }),
        ficheConnue: (q, r, s) => ficheEquipeConnue(db, q, r, s),
        creerFiche: async (f) => { await creerInformation(db, { origine: 'equipe', auteur: AUTEUR_SERVICE, ...f }); },
        deposerGabarit: (l, a) => deposerRedaction(db, l, a),
        texteServi: (code, simulationId) => texteServi(db, code, simulationId), texteEcrit: (simulationId, modeleId) => gabaritEcrit(db, simulationId, modeleId),
        modele: (id) => modeleServi(db, id),
        tentativeBase: (filId, rang, versionOmbre) => tentativeBase(db, filId, rang, versionOmbre),
        // Auteur : la boîte du service (la colonne exige une adresse ; jamais une personne de l'équipe).
        remplacer: (m) => corrigerAppris(db, { ...m, auteur: v.SAV_MAILBOX }),
        journaliserCout: async (usage, modele, jetons) => { await enregistrerAppel(db, { usage, modele, jetons }); },
        maintenant: () => new Date(),
      };
    },
  };
}

if (import.meta.main) {
  lancerCorrection(process.argv.slice(2), process.env, { ecrire: (c, t) => writeFileSync(c, t), journal: (x) => console.log(x) }, lancementCorrectionReel).then(
    (rc) => { process.exitCode = rc; },
    (e: unknown) => {
      const notre = e instanceof Error && /^(variables manquantes : |rejeu fil : |SAV_CLE_HACHAGE )/.test(e.message);
      console.error(`Erreur : ${notre ? (e as Error).message : erreurCourte(e)}`);
      process.exitCode = 1;
    },
  );
}

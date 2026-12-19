// Juge de concordance (core/juge-concordance.ts ; docs/architecture.md « Route d'ombre fil_humain »).
// `node --env-file=.env scripts/juge-concordance.ts --sortie <chemin> [--max N] [--ecrire] [--etiquette <nom>]` : pour chaque ligne de la route d'ombre, lit la vraie réponse de
// l'équipe dans Gmail, demande à Claude (juge aveugle) quel processus l'équipe a exécuté, puis compare EN CODE avec la route simulée.
// Lignes jugées : chaque simulation (une par réponse de l'équipe, rang 1, 2, 3...) et chaque décision réelle « laissée à l'équipe » suivie d'une réponse
// (store/simulations.ts, requeteLignesJuge). Pour un rang k > 1, la demande lue par le juge est celle que le routeur a vue (sans les réponses précédentes
// de l'équipe, jobs/ombre-rangs.ts) et la réponse est la k-ième.
// Par défaut : lecture seule (base, Gmail), aucune écriture, un seul fichier Markdown, hors du dépôt ou sous data/ ; codes et identifiants Gmail
// seulement, jamais un texte de cliente ou de l'équipe, jamais une adresse. stdout : des compteurs seulement. Blanc par défaut : sans `--ecrire`, rien
// n'est écrit en base. Avec `--ecrire` : une ligne `concordances` par ligne jugée (code du processus de l'équipe, verdict du juge, écart calculé en
// code, store/ecarts.ts), remplacée à chaque nouveau jugement de la même version du juge ; les lignes déjà jugées par cette version ne sont pas
// rejugées (coût) ; un appel du juge en échec n'écrit rien (il sera retenté).
// Juge v2 (H12 e, lot J1e) : code de la réponse de l'équipe calculé en code sur les textes en vigueur (eval/team-label.ts codeDeReponse), gravité tirée
// de la table fermée (store/gravite.ts), version du juge calculée sur le prompt, le schéma, la table, le seuil et les textes (versionJugeDe).
// Ne mesure pas la justesse du juge (fiabilité : page Mise en service) ; une grave reste un soupçon tant que Brow.X ne l'a pas revue.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { accessToken, getThread } from '../connectors/gmail.ts';
import type { FilGmail } from '../connectors/gmail.ts';
import { sansNosBrouillons } from '../connectors/gmail-brouillons.ts';
import { normaliserEspaces } from '../core/anonymize.ts';
import { comparer, juger, MODELE_JUGE, parametresJuge, SCHEMA_JUGE, SYSTEME_JUGE, versionJugeDe } from '../core/juge-concordance.ts';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { CODES_MODELE, empreinteModele, estCodeTicket, ficheCatalogue } from '../core/modeles.ts';
import type { CodeModele } from '../core/modeles.ts';
import type { ClassifyOptions } from '../core/classify.ts';
import type { EntreeJuge, ResultatJuge, SortieJuge, Verdict } from '../core/juge-concordance.ts';
import { analyserFil, deLEquipe, lireMailFuturlog, objetClassifieur, retirerCitationFinale, texteClassifieur } from '../jobs/entree.ts';
import { rangsDuFil } from '../jobs/ombre-rangs.ts';
import { costUsd, createClient, emptyUsage } from '../eval/classify-run.ts';
import { FAMILY_INTENT, SEUIL_CODE, codeDeReponse, gabaritsDeCodes, labelReply, loadTemplates } from '../eval/team-label.ts';
import type { Family, GabaritCode, TemplateBody } from '../eval/team-label.ts';
import { VERSION_GRAVITE, gravite, issueEquipe, issueService } from '../store/gravite.ts';
import type { ClasseIssue, Gravite } from '../store/gravite.ts';
import { contenuActif } from '../store/modeles.ts';
import { enregistrerAppel } from '../store/appels-ia.ts';
import { erreurCourte, ouvrir } from '../store/db.ts';
import { ecartDe, ecartTexteDe } from '../store/ecarts.ts';
import type { ComparaisonTexte } from '../store/ecarts.ts';
import { rapportComparatif } from '../store/mesure-simulations.ts';
import { lireLignesMesure } from '../store/revue-simulations.ts';
import type { LigneMesureSimulation } from '../store/revue-simulations.ts';
import type { Ecart } from '../store/schema-simulations.ts';
import { ecrireConcordance, requeteLignesJuge } from '../store/simulations.ts';
import type { LigneAJuger, NouvelleConcordance } from '../store/simulations.ts';
import { RACINE_DEPOT, sortiePermise } from './mesure-ombre.ts';

export const MAX_DEFAUT = 60;
export const MAX_PLAFOND = 100;
export const VARIABLES = ['DATABASE_URL', 'ANTHROPIC_API_KEY', 'GOOGLE_REFRESH_TOKEN', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'SAV_MAILBOX'] as const;

export const EN_TETE = 'Concordance selon le juge, à confirmer par Brow.X ; ce n\'est pas un critère de mise en service';

export type LigneConcordance = LigneAJuger;

// Codes des réponses à la cliente que l'équipe peut avoir envoyées : messages du catalogue, jamais un ticket Futurlog (F1 à F7).
export const CODES_EQUIPE: readonly CodeModele[] = CODES_MODELE.filter((c) => !estCodeTicket(c) && ficheCatalogue(c)?.role !== 'ticket');

// `demande_decalee` : la demande lue ne se termine pas au message décidé (celui-ci n'est pas un message de la cliente qui compte comme demande) ; le
// juge comparerait deux demandes différentes.
export type Exclusion = 'fil_ouvert_par_equipe' | 'deja_jugee' | 'sans_reponse_equipe' | 'fil_illisible' | 'demande_introuvable' | 'demande_decalee' | 'reponse_vide' | 'hors_max' | 'arret_erreur_fatale';
export const EXCLUSIONS: readonly Exclusion[] = [
  'fil_ouvert_par_equipe', 'deja_jugee', 'sans_reponse_equipe', 'fil_illisible', 'demande_introuvable', 'demande_decalee', 'reponse_vide', 'hors_max', 'arret_erreur_fatale',
];

export interface DepsJuge {
  boite: string;
  lignes(): Promise<LigneConcordance[]>;
  lireFil(id: string): Promise<FilGmail>;
  // `options.maxAttempts` : le budget de requêtes restant, pour que les réessais ne dépassent pas --max.
  juger(entree: EntreeJuge, options?: ClassifyOptions): Promise<ResultatJuge>;
  modeles: readonly TemplateBody[];
  // Coûts IA : une ligne `juge` dans appels_ia (store/appels-ia.ts) avec les jetons de l'exécution ; absent, le coût reste imprimé seulement.
  journaliserCouts?(usage: ReturnType<typeof emptyUsage>): Promise<void>;
  // Écriture d'une concordance (`--ecrire` seulement) ; absente, rien n'est écrit.
  ecrireConcordance?(c: NouvelleConcordance): Promise<void>;
  // Version du juge enregistrée avec la concordance (versionJugeDe du réel) : obligatoire, jamais le seul identifiant du modèle.
  versionJuge: string;
  // Gabarits des textes en vigueur (un par bloc), pour le code de la réponse de l'équipe.
  gabarits: readonly GabaritCode[];
  // Lignes de mesure de toute la base (store/revue-simulations.ts lireLignesMesure), relues après les écritures de --ecrire : le comparatif du rapport
  // couvre alors toutes les lignes jugées, pas seulement celles de l'exécution.
  lignesMesure?(): Promise<LigneMesureSimulation[]>;
}

export interface LigneJugee {
  ligne: LigneConcordance;
  juge: SortieJuge | null; // null : appel en échec
  verdict: Verdict;
  fluxExistant: boolean | null;
  processusConcorde: boolean | null;
  indiceEquipe: Family | 'reponse_libre';
  indiceFuturlog: boolean;
  ecart: Ecart; // calculé en code (store/ecarts.ts) : ce que l'équipe a fait contre ce que le service aurait fait
  codeEquipe: string; // code du texte en vigueur reconnu dans la réponse de l'équipe, ou `aucun`
  issueEquipe: ClasseIssue | null; // null : appel du juge en échec
  issueService: string;
  gravite: Gravite;
  // Fil à pièce non demandée seulement : la route que le TEXTE aurait donnée contre ce que l'équipe a fait (ecartTexteDe) ; null pour tout autre fil. Jamais écrit en base : relu des simulations.
  texte: ComparaisonTexte | null;
  reponseEquipeLe: Date | null;
}

export interface Bilan {
  lues: number;
  exclues: Record<Exclusion, number>;
  jugees: LigneJugee[];
  appels: number; // lignes jugées
  requetes: number; // requêtes HTTP envoyées à Claude, réessais compris
  echecs: number;
  usage: ReturnType<typeof emptyUsage>;
  fatale: boolean;
  ecriture: boolean; // `--ecrire` demandé
  ecrites: number; // concordances écrites
  ecrituresEchouees: number; // écritures refusées par la base (comptées, jamais détaillées)
}

const MOTIF_LIGNE_HUMAINE = 'fil_humain';

export async function evaluer(d: DepsJuge, o: { max: number; ecrire?: boolean; recentesDabord?: boolean }): Promise<Bilan> {
  // Les plus récentes d'abord (JUGE-RECENTES-1218, demande de Brow.X du 2026-12-18 : voir tout de suite si le code du jour avance) : simulations par id
  // décroissant, puis décisions réelles par id décroissant, sous `recentesDabord` (job planifié). Les anciennes restent jugées aux exécutions suivantes.
  const lues = await d.lignes();
  const lignes = o.recentesDabord !== true ? lues : [...lues].sort((a, b) => (a.cible.genre === b.cible.genre ? b.cible.id - a.cible.id : a.cible.genre === 'simulation' ? -1 : 1));
  const bilan: Bilan = { lues: lignes.length, exclues: Object.fromEntries(EXCLUSIONS.map((e) => [e, 0])) as Record<Exclusion, number>, jugees: [], appels: 0, requetes: 0, echecs: 0, usage: emptyUsage(), fatale: false, ecriture: o.ecrire === true, ecrites: 0, ecrituresEchouees: 0 };
  const fils = new Map<string, Promise<FilGmail | null>>();
  const lire = (id: string): Promise<FilGmail | null> => {
    let p = fils.get(id);
    if (p === undefined) { p = d.lireFil(id).then((f) => f, () => null); fils.set(id, p); } // aucune cause d'erreur gardée : elle pourrait citer le fil
    return p;
  };
  for (const ligne of lignes) {
    if (ligne.motif === MOTIF_LIGNE_HUMAINE) { bilan.exclues.fil_ouvert_par_equipe++; continue; }
    if (o.ecrire === true && ligne.jugeeParCetteVersion) { bilan.exclues.deja_jugee++; continue; }
    // Une décision réelle ne porte pas l'identifiant de la réponse de l'équipe : elle se cherche dans le fil (plus bas).
    if (ligne.reponseEquipeGmailId === null && ligne.cible.genre === 'simulation') { bilan.exclues.sans_reponse_equipe++; continue; }
    if (bilan.fatale) { bilan.exclues.arret_erreur_fatale++; continue; }
    if (bilan.requetes >= o.max) { bilan.exclues.hors_max++; continue; }
    const fil = await lire(ligne.filId);
    if (fil === null) { bilan.exclues.fil_illisible++; continue; }
    // Simulation : la k-ième réponse de l'équipe. Décision réelle laissée à l'équipe : la première réponse de l'équipe après le message décidé.
    const iDecide = ligne.reponseEquipeGmailId === null ? fil.messages.findIndex((m) => m.id === ligne.messageGmail) : -1;
    const reponse = ligne.reponseEquipeGmailId !== null
      ? fil.messages.find((m) => m.id === ligne.reponseEquipeGmailId)
      : iDecide < 0 ? undefined : fil.messages.slice(iDecide + 1).find((m) => deLEquipe(m, d.boite)); // un accusé automatique n'est jamais la réponse de l'équipe
    if (reponse === undefined) { bilan.exclues.sans_reponse_equipe++; continue; }
    // La demande : pour une simulation, le fil que le routeur a lu pour ce rang (sans les réponses précédentes de l'équipe) ; pour une décision réelle, le
    // fil coupé juste après le message décidé (un envoi du service avant lui ferme l'unité précédente : nos envois ne rendent pas le fil humain). Extrait
    // comme le passage (analyserFil), hors historique cité ; l'unité doit se terminer au message décidé, sinon le juge comparerait deux demandes.
    const lu = ligne.rang === null ? { ...fil, messages: fil.messages.slice(0, iDecide + 1) } : rangsDuFil(fil, d.boite).rangs.find((r) => r.rang === ligne.rang)?.fil;
    const analyse = lu === undefined ? null : analyserFil(lu, d.boite);
    if (analyse === null) { bilan.exclues.demande_introuvable++; continue; }
    if (analyse.type === 'ecarte') { bilan.exclues.demande_introuvable++; continue; }
    if (analyse.fil.dernierMessage !== ligne.messageGmail) { bilan.exclues.demande_decalee++; continue; }
    const texteReponse = retirerCitationFinale(normaliserEspaces(reponse.texte));
    if (texteReponse === '') { bilan.exclues.reponse_vide++; continue; }
    const demandeCliente = `${objetClassifieur(analyse.fil)}\n\n${texteClassifieur(analyse.fil)}`.trim();
    bilan.appels++;
    // --max plafonne les requêtes, réessais compris : la ligne ne dispose que du budget restant.
    const r = await d.juger({ reponseEquipe: texteReponse, demandeCliente }, { maxAttempts: o.max - bilan.requetes });
    bilan.requetes += r.requetes;
    bilan.usage.inputTokens += r.usage.inputTokens;
    bilan.usage.outputTokens += r.usage.outputTokens;
    bilan.usage.cacheCreationTokens += r.usage.cacheCreationTokens;
    bilan.usage.cacheReadTokens += r.usage.cacheReadTokens;
    if (!r.ok) { bilan.echecs++; if (r.erreur.fatale) bilan.fatale = true; }
    const juge = r.ok ? r.sortie : null;
    const c = comparer(ligne, juge);
    const ecart = ecartDe(ligne, c.verdict, juge === null ? null : { processus: juge.processus, intentionTraitee: juge.intentionTraitee });
    const reponseLe = ligne.reponseEquipeLe ?? new Date(reponse.date);
    const texte = (ligne.texteInattendu ?? null) === null ? null
      : ecartTexteDe(ligne.texteInattendu!, ligne.intentionA, ligne.intentionB, juge === null ? null : { processus: juge.processus, intentionTraitee: juge.intentionTraitee });
    const codeEquipe = codeDeReponse(texteReponse, d.gabarits);
    const g = gravite(ligne, juge, codeEquipe);
    const issueEq = juge === null ? null : issueEquipe(juge);
    const issueSv = issueService(ligne).classe;
    bilan.jugees.push({
      ligne, juge, verdict: c.verdict, texte, fluxExistant: c.fluxExistant, processusConcorde: c.processusConcorde, codeEquipe, issueEquipe: issueEq, issueService: issueSv, gravite: g,
      indiceEquipe: labelReply(texteReponse, [...d.modeles]),
      indiceFuturlog: fil.messages.some((m) => m.date > analyse.fil.recuLe && lireMailFuturlog(m) !== null),
      ecart, reponseEquipeLe: reponseLe,
    });
    // Un appel en échec n'écrit rien : la ligne sera jugée à la prochaine exécution. Un refus de la base est compté, sans détail.
    if (o.ecrire === true && d.ecrireConcordance !== undefined && juge !== null) {
      try {
        await d.ecrireConcordance({
          cible: ligne.cible, versionJuge: d.versionJuge, processusEquipe: juge.processus, intentionTraitee: juge.intentionTraitee, confiance: juge.confiance,
          verdictJuge: c.verdict, ecart, reponseEquipeLe: reponseLe,
          v2: {
            codeEquipe, gestesEquipe: juge.gestes, substantielle: juge.substantielle, theme: juge.theme, issueEquipe: issueEq!, issueService: issueSv,
            gravite: g.gravite, causeGravite: g.cause,
          },
        });
        bilan.ecrites++;
      } catch {
        bilan.ecrituresEchouees++;
      }
    }
  }
  return bilan;
}

// --- Rapport : codes et identifiants seulement ---

// Toute valeur venue de la base est réduite à des caractères de code : un texte libre ne passerait pas, même par erreur.
const code = (v: string | null): string => (v === null ? '' : v.replace(/[^A-Za-z0-9_.:+-]/g, '?').slice(0, 100));
const compter = <T>(xs: readonly T[], cle: (x: T) => string): [string, number][] => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(cle(x), (m.get(cle(x)) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
};
const ventiler = (xs: readonly LigneJugee[], cle: (x: LigneJugee) => string): string[] =>
  [...new Set(xs.map(cle))].sort().map((k) => {
    const du = xs.filter((x) => cle(x) === k);
    return `- ${k} : ${du.length} (${compter(du, (x) => x.verdict).map(([v, n]) => `${v} ${n}`).join(', ')})`;
  });

// Accord du juge avec un indice déterministe, sur les lignes où le juge a tranché ; null d'un indice = pas de comparaison pour la ligne.
function accord(lignes: readonly LigneJugee[], indice: (x: LigneJugee) => boolean | null): string {
  const tranche = lignes.filter((x) => x.juge !== null && x.juge.processus !== 'indeterminable' && x.juge.intentionTraitee !== 'indeterminable');
  const comparables = tranche.map(indice).filter((v): v is boolean => v !== null);
  const ok = comparables.filter(Boolean).length;
  return comparables.length === 0 ? 'aucune ligne comparable' : `${ok} accord(s) sur ${comparables.length} ligne(s) comparable(s)`;
}

export function rapportJuge(b: Bilan): string {
  const j = b.jugees;
  const lignes: string[] = ['# Concordance de la route d\'ombre selon le juge', '', EN_TETE, ''];
  const exclues = EXCLUSIONS.reduce((n, e) => n + b.exclues[e], 0);
  lignes.push('## Lignes', '', `- lues : ${b.lues}`, `- exclues : ${exclues}`, ...EXCLUSIONS.map((e) => `  - ${e} : ${b.exclues[e]}`));
  lignes.push(`- jugées (appels du juge) : ${j.length}, dont ${b.echecs} appel(s) en échec`);
  lignes.push(b.ecriture ? `- concordances écrites en base (--ecrire) : ${b.ecrites}, refusées par la base : ${b.ecrituresEchouees}` : '- aucune écriture en base (blanc par défaut ; --ecrire pour écrire les concordances)');
  lignes.push(`- dont meme_message faux (ombre et réponse de l'équipe portent sur la première demande) : ${j.filter((x) => !x.ligne.memeMessage).length}`, '');
  if (b.fatale) lignes.push('Arrêt sur une erreur fatale de l\'appel (clé, droit, modèle) : les lignes suivantes ne sont pas jugées.', '');

  lignes.push('## Verdicts', '', ...compter(j, (x) => x.verdict).map(([v, n]) => `- ${v} : ${n}`));
  if (j.length === 0) lignes.push('- aucun');
  // Seconde concordance : tirée du seul processus exécuté par l'équipe (INTENTION_DU_PROCESSUS), indépendante de la lecture du message de la
  // cliente, que le juge partage avec les classifieurs. Ventilée selon meme_message.
  const parProcessus = (filtre: (x: LigneJugee) => boolean): string => {
    const c = j.filter((x) => filtre(x) && x.processusConcorde !== null);
    return `${c.filter((x) => x.processusConcorde).length} sur ${c.length}`;
  };
  const parIntention = (filtre: (x: LigneJugee) => boolean): string => {
    const c = j.filter((x) => filtre(x) && (x.verdict === 'meme_intention' || x.verdict === 'intention_differente'));
    return `${c.filter((x) => x.verdict === 'meme_intention').length} sur ${c.length}`;
  };
  lignes.push('', '## Concordance des exceptions : intention lue par le juge, puis processus seul', '');
  lignes.push('| Lignes | Intention traitée = intention de l\'ombre | Processus de l\'équipe (univoque) = intention de l\'ombre |', '| --- | --- | --- |');
  for (const [nom, f] of [['toutes', () => true], ['meme_message vrai', (x: LigneJugee) => x.ligne.memeMessage], ['meme_message faux', (x: LigneJugee) => !x.ligne.memeMessage]] as const) {
    lignes.push(`| ${nom} | ${parIntention(f)} | ${parProcessus(f)} |`);
  }
  lignes.push('', 'La première colonne partage la lecture du message de la cliente avec les classifieurs ; la seconde ne dépend que de ce que l\'équipe a fait,'
    + ' et ne compte que les processus qui désignent une seule intention.');
  // Pièce non demandée : la décision reste l'exception, mais le texte aurait donné une route (simulations.texte_inattendu). Les verdicts ci-dessus ne changent pas.
  const piece = j.filter((x) => x.texte !== null);
  // Lignes d'avant 0034 : motif de la pièce non demandée, sous-raison jamais écrite (onConflictDoNothing, aucun rattrapage) : non mesurées, pas « sans pièce ».
  const nonMesurees = j.filter((x) => x.ligne.motif === 'piece_jointe_inattendue' && x.ligne.texteInattendu === null).length;
  // Le texte se juge à l'intention seule (ecartTexteDe), règle plus souple que l'écart d'une ligne de flux : « concordant » y est nommé « intention_concordante ».
  const nomTexte = (e: string): string => (e === 'concordant' ? 'intention_concordante' : e);
  lignes.push('', '## Pièce jointe non demandée : la route que le texte aurait donnée contre la réponse de l\'équipe', '');
  lignes.push('Le texte se juge à l\'intention seule (celle que l\'équipe a traitée), sans regarder le processus ni l\'enquête transporteur : son taux d\'« intention_concordante »'
    + ' ne se compare pas au taux « concordant » des lignes ci-dessus.');
  lignes.push(`- lignes concernées : ${piece.length}`);
  lignes.push(`- pièce non demandée non mesurées (simulées avant 0034, sans sous-raison) : ${nonMesurees}`);
  for (const [k, n] of compter(piece, (x) => nomTexte(x.texte!.ecart))) lignes.push(`- ${k} : ${n}`);
  if (piece.length > 0) {
    lignes.push('', '| Fil | Route du texte | Motif du texte | Texte lu | Intention ombre | Intention juge | Verdict du texte | Écart du texte | Écart de la ligne |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const x of piece) {
      const l = x.ligne;
      lignes.push(`| ${code(l.filId)} | ${code(l.texteInattendu!.route)} | ${code(l.texteInattendu!.motif)} | ${l.texteInattendu!.lu ? 'oui' : 'non'} | ${code(l.intentionA)} | ${x.juge?.intentionTraitee ?? ''} | ${x.texte!.verdict} | ${nomTexte(x.texte!.ecart)} | ${x.ecart} |`);
    }
  }
  lignes.push('', '## Par route de l\'ombre', '', ...ventiler(j, (x) => code(x.ligne.route)));
  lignes.push('', '## Par intention de l\'ombre', '', ...ventiler(j, (x) => code(x.ligne.intentionA) || 'aucune'));
  const indeterminables = j.filter((x) => x.juge !== null && (x.juge.processus === 'indeterminable' || x.juge.intentionTraitee === 'indeterminable')).length;
  const tranchables = j.filter((x) => x.juge !== null).length;
  lignes.push('', '## Indéterminable', '', `- taux d'indéterminable (processus ou intention, sur les appels réussis) : ${tranchables === 0 ? 'non estimable' : `${indeterminables} sur ${tranchables} (${((100 * indeterminables) / tranchables).toFixed(1)} %)`}`);
  lignes.push('- verdict « processus_different » : divergence possible, à trancher par Brow.X ; jamais affirmée grave.');

  lignes.push('', '## Accord du juge avec les indices déterministes (sans modèle de langage)', '');
  lignes.push(`- team-label (famille de modèle reconnue dans la réponse, FAMILY_INTENT, contre l'intention traitée) : ${accord(j, (x) => (x.indiceEquipe === 'reponse_libre' || x.juge === null ? null : FAMILY_INTENT[x.indiceEquipe] === x.juge.intentionTraitee))}`);
  // Futurlog : positifs et négatifs séparés (un accord global serait porté par les fils sans message Futurlog).
  const tranches = j.filter((x) => x.juge !== null);
  const enquete = (xs: LigneJugee[]): number => xs.filter((x) => x.juge!.processus === 'enquete_transporteur').length;
  const avec = tranches.filter((x) => x.indiceFuturlog);
  const sansF = tranches.filter((x) => !x.indiceFuturlog);
  lignes.push(`- message Futurlog dans le fil après la demande : ${avec.length} fil(s), dont ${enquete(avec)} classé(s) « enquete_transporteur » par le juge ; `
    + `sans message Futurlog : ${sansF.length} fil(s), dont ${enquete(sansF)} classé(s) « enquete_transporteur »`);

  const manquees = j.filter((x) => x.fluxExistant === true);
  lignes.push('', '## Exceptions avec flux existant (automatisation manquée ou garde à revoir)', '');
  for (const x of manquees) lignes.push(`- décision ${x.ligne.decisionId}, fil ${code(x.ligne.filId)}, motif ${code(x.ligne.motif)}, processus ${x.juge!.processus}, intention juge ${x.juge!.intentionTraitee}, verdict ${x.verdict}`);
  if (manquees.length === 0) lignes.push('- aucune');
  const sans = j.filter((x) => x.ligne.route === 'exception' && x.fluxExistant === false).length;
  lignes.push('', `Exceptions justifiées (processus hors flux existant) : ${sans}.`);

  const u = b.usage;
  lignes.push('', '## Coût du juge (compté à part du routeur)', '');
  lignes.push(`- modèle ${MODELE_JUGE}, ${b.appels} ligne(s) jugée(s), ${b.requetes} requête(s) envoyée(s) (réessais compris, plafond --max), ${b.echecs} ligne(s) en échec`);
  lignes.push('', '| Entrée | Écriture de cache | Lecture de cache | Sortie | Coût ($) |', '| --- | --- | --- | --- | --- |');
  lignes.push(`| ${u.inputTokens} | ${u.cacheCreationTokens} | ${u.cacheReadTokens} | ${u.outputTokens} | ${costUsd(MODELE_JUGE, u).toFixed(4)} |`);

  lignes.push('', '## Gravité selon le code', '', `Table ${VERSION_GRAVITE} ; une grave reste un soupçon tant que personne ne l'a revue.`, '');
  for (const [k, n] of compter(j, (x) => `${x.gravite.gravite} / ${x.gravite.cause}`)) lignes.push(`- ${k} : ${n}`);
  if (j.length === 0) lignes.push('- aucune');
  lignes.push('', 'Par type de réponse du service :', '');
  for (const [k, n] of compter(j, (x) => `${x.issueService} : ${x.gravite.gravite}`)) lignes.push(`- ${k} : ${n}`);

  lignes.push('', '## Par ligne', '');
  lignes.push('| Source | Fil | meme_message | Route | Code | Motif | Intention ombre | Processus juge | Intention juge | Confiance | Verdict | Indice team-label | Indice Futurlog | Cible | Rang | Écart | Code équipe | Gravité | Cause |');
  lignes.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const x of j) {
    const l = x.ligne;
    lignes.push(`| ${code(l.source)} | ${code(l.filId)} | ${l.memeMessage ? 'oui' : 'non'} | ${code(l.route)} | ${code(l.codeMessage)} | ${code(l.motif)} | ${code(l.intentionA)} | `
      + `${x.juge?.processus ?? 'échec'} | ${x.juge?.intentionTraitee ?? ''} | ${x.juge?.confiance ?? ''} | ${x.verdict} | ${x.indiceEquipe} | ${x.indiceFuturlog ? 'oui' : 'non'} | ${l.cible.genre} ${l.cible.id} | ${l.rang ?? ''} | ${x.ecart} | ${code(x.codeEquipe)} | ${x.gravite.gravite} | ${x.gravite.cause} |`);
  }
  return `${lignes.join('\n')}\n`;
}

// stdout : des compteurs seulement.
export function compteurs(b: Bilan): string {
  return `lues=${b.lues} exclues=${EXCLUSIONS.reduce((n, e) => n + b.exclues[e], 0)} jugees=${b.jugees.length} appels=${b.appels} requetes=${b.requetes} echecs=${b.echecs} `
    + `comparables=${b.jugees.filter((x) => !x.verdict.startsWith('non_comparable')).length}${b.ecriture ? ` ecrites=${b.ecrites} ecritures_echouees=${b.ecrituresEchouees}` : ''}`;
}

// Une ligne de la mesure (store/mesure-simulations.ts) par ligne jugée : l'avis de l'équipe n'est pas lu ici (la page « Mise en service » le joint).
function versMesure(x: LigneJugee, versionJuge: string): LigneMesureSimulation {
  const l = x.ligne;
  return {
    cible: l.cible, filId: l.filId, dossierId: l.dossierId, flux: l.flux, route: l.route, codeMessage: l.codeMessage, actions: l.actions, regle: l.regle, motif: l.motif,
    version: l.versionOmbre, rang: l.rang, le: x.reponseEquipeLe ?? new Date(0), avis: [],
    issueBase: l.issueBase,
    concordance: x.juge === null ? null : {
      ecart: x.ecart, processusEquipe: x.juge.processus, verdictJuge: x.verdict, versionJuge, codeEquipe: x.codeEquipe, gestesEquipe: x.juge.gestes,
      substantielle: x.juge.substantielle, theme: x.juge.theme, issueEquipe: x.issueEquipe, issueService: x.issueService, gravite: x.gravite.gravite, causeGravite: x.gravite.cause,
    },
  };
}

export const PORTEE_BASE = 'Comparatif sur toutes les lignes jugées en base (relues après les écritures de --ecrire), avis de l\'équipe compris.';
export const PORTEE_EXECUTION = 'Comparatif limité : il ne couvre que les lignes jugées par cette exécution (sans --ecrire, rien n\'est relu en base ; '
  + 'le comparatif complet est l\'export de la page « Mise en service »).';

// Rapport complet : le détail du juge, puis la comparaison complète (écarts par flux, type de réponse et règle, écarts fréquents, évolution par version).
// `base` : les lignes de toute la base, relues après --ecrire ; null : les seules lignes jugées par cette exécution, et le rapport le dit.
export function rapportComplet(b: Bilan, maintenant: Date, base: readonly LigneMesureSimulation[] | null = null, versionJuge = ''): string {
  return `${rapportJuge(b)}\n${base === null ? PORTEE_EXECUTION : PORTEE_BASE}\n\n${rapportComparatif(base ?? b.jugees.map((x) => versMesure(x, versionJuge)), maintenant)}`;
}

// --- Options et lancement ---

export function lireMax(argv: string[]): number {
  const i = argv.indexOf('--max');
  if (i < 0) return MAX_DEFAUT;
  const v = argv[i + 1];
  if (v === undefined || !/^\d+$/.test(v) || Number(v) < 1) throw new Error('--max : entier positif attendu');
  if (Number(v) > MAX_PLAFOND) throw new Error(`--max refusé au-delà de ${MAX_PLAFOND}`);
  return Number(v);
}

export function lireVariables(env: Record<string, string | undefined>): Record<(typeof VARIABLES)[number], string> {
  const manquantes = VARIABLES.filter((k) => !env[k]?.trim() || env[k]!.trim().startsWith('REMPLACER_'));
  if (manquantes.length > 0) throw new Error(`variables manquantes : ${manquantes.join(', ')}`);
  return Object.fromEntries(VARIABLES.map((k) => [k, env[k]!.trim()])) as Record<(typeof VARIABLES)[number], string>;
}

export interface SortiesJuge {
  ecrire(chemin: string, texte: string): void;
  journal(ligne: string): void;
}

// Code de sortie. Les dépendances sont injectables ; `fabrique` crée celles du réel (base, Gmail, Claude) une fois les arguments et variables valides.
export async function lancerJuge(
  argv: string[], env: Record<string, string | undefined>, sorties: SortiesJuge,
  fabrique: (v: ReturnType<typeof lireVariables>) => Promise<{ deps: DepsJuge; fermer(): Promise<void> }>,
): Promise<number> {
  const i = argv.indexOf('--sortie');
  const chemin = i >= 0 ? argv[i + 1] : undefined;
  if (!chemin || !sortiePermise(chemin)) throw new Error('--sortie <chemin> exigé, hors du dépôt ou sous data/');
  const max = lireMax(argv);
  const ecrire = argv.includes('--ecrire');
  const variables = lireVariables(env);
  const { deps: depsBase, fermer } = await fabrique(variables);
  // `--etiquette <nom>` : ne juge que les lignes d'une mesure étiquetée (version d'ombre « …~nom », jobs/ombre-humain.ts --etiquette), pour un rejeu sur branche jetable.
  const iEt = argv.indexOf('--etiquette');
  const etiquette = iEt >= 0 ? argv[iEt + 1] : undefined;
  if (iEt >= 0 && !etiquette) throw new Error('--etiquette <nom> : nom manquant');
  const deps: DepsJuge = etiquette === undefined ? depsBase : { ...depsBase, lignes: async () => (await depsBase.lignes()).filter((l) => l.versionOmbre.endsWith(`~${etiquette}`)) };
  try {
    const bilan = await evaluer(deps, { max, ecrire });
    // Ne lève jamais : un journal de coûts en échec ne change ni le rapport ni le code de sortie.
    try {
      await deps.journaliserCouts?.(bilan.usage);
    } catch {
      // coût non journalisé : rien d'autre ne change
    }
    const base = ecrire && deps.lignesMesure !== undefined ? await deps.lignesMesure() : null;
    sorties.ecrire(chemin, rapportComplet(bilan, new Date(), base, deps.versionJuge));
    sorties.journal(compteurs(bilan));
    return bilan.fatale || bilan.ecrituresEchouees > 0 ? 1 : 0;
  } finally {
    await fermer();
  }
}

// Sources qui calculent ce que le juge écrit en dehors du prompt : la table de gravité, le code de la réponse de l'équipe, les lignes à juger (issue du
// service lue en base). Vérification finale du juge : s'y ajoutent le flux attendu de chaque processus et la comparaison (core/juge-concordance.ts), l'écart
// (store/ecarts.ts) et l'évaluation elle-même (ce fichier). Leur contenu entre dans la version du juge (comme versionDuRouteur pour le routeur) : un fichier changé, même un commentaire,
// change la version et rejuge tout le stock (environ un centime par ligne, 20 lignes par exécution).
export const SOURCES_VERSION_JUGE = ['store/gravite.ts', 'eval/team-label.ts', 'store/simulations.ts', 'core/juge-concordance.ts', 'store/ecarts.ts', 'scripts/juge-concordance.ts'] as const;
export function empreinteSourcesJuge(racine: string = RACINE_DEPOT): string {
  const h = createHash('sha256');
  for (const f of SOURCES_VERSION_JUGE) h.update(f).update(readFileSync(join(racine, f)));
  return h.digest('hex');
}
const PARAMETRES_SANS_ENTREE = parametresJuge({ reponseEquipe: '', demandeCliente: '' });

// Gabarits et version du juge, lus sur les textes en vigueur (version active en base, sinon le fichier) : un texte modifié par l'équipe change la version.
export async function gabaritsEtVersion(lire: (code: CodeModele) => Promise<string>, racine: string = RACINE_DEPOT): Promise<{ gabarits: GabaritCode[]; versionJuge: string }> {
  const modeles = await Promise.all(CODES_EQUIPE.map(async (code) => ({ code, contenu: await lire(code) })));
  return {
    gabarits: gabaritsDeCodes(modeles),
    versionJuge: versionJugeDe({
      systeme: SYSTEME_JUGE, schema: zodOutputFormat(SCHEMA_JUGE).schema, gravite: VERSION_GRAVITE, seuil: SEUIL_CODE,
      parametres: PARAMETRES_SANS_ENTREE, sources: empreinteSourcesJuge(racine),
      gabarits: modeles.map((m) => ({ code: m.code, empreinte: empreinteModele(m.contenu) })),
    }),
  };
}

export async function depsReelles(v: ReturnType<typeof lireVariables>): Promise<{ deps: DepsJuge; fermer(): Promise<void> }> {
  const base = ouvrir(v.DATABASE_URL);
  try {
    const { gabarits, versionJuge } = await gabaritsEtVersion((code) => contenuActif(base.db, code));
    const gmail = await accessToken(v.GOOGLE_REFRESH_TOKEN, v.GOOGLE_CLIENT_ID, v.GOOGLE_CLIENT_SECRET);
    const claude = createClient(v.ANTHROPIC_API_KEY);
    return depsDe(base, v, gabarits, versionJuge, gmail, claude);
  } catch (e) {
    await base.fermer();
    throw e;
  }
}

function depsDe(base: ReturnType<typeof ouvrir>, v: ReturnType<typeof lireVariables>, gabarits: GabaritCode[], versionJuge: string,
  gmail: Awaited<ReturnType<typeof accessToken>>, claude: ReturnType<typeof createClient>): { deps: DepsJuge; fermer(): Promise<void> } {
  return {
    fermer: () => base.fermer(),
    deps: {
      boite: v.SAV_MAILBOX,
      lignes: () => requeteLignesJuge(base.db, versionJuge),
      versionJuge,
      gabarits,
      ecrireConcordance: (c) => ecrireConcordance(base.db, c),
      lignesMesure: () => lireLignesMesure(base.db),
      lireFil: (id) => getThread(gmail, id).then(sansNosBrouillons),
      juger: (entree, options) => juger(claude, entree, options),
      modeles: loadTemplates(join(RACINE_DEPOT, 'templates')),
      journaliserCouts: async (usage) => {
        await enregistrerAppel(base.db, { usage: 'juge', modele: MODELE_JUGE, jetons: usage });
      },
    },
  };
}

if (import.meta.main) {
  lancerJuge(process.argv.slice(2), process.env, { ecrire: (c, t) => writeFileSync(c, t), journal: (l) => console.log(l) }, depsReelles).then(
    (rc) => {
      process.exitCode = rc;
    },
    (e: unknown) => {
      const notre = e instanceof Error && /^(variables manquantes : |--sortie |--max)/.test(e.message);
      console.error(`Erreur : ${notre ? (e as Error).message : erreurCourte(e)}`);
      process.exitCode = 1;
    },
  );
}

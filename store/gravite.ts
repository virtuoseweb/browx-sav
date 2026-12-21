// Gravité d'un écart entre le service et l'équipe (H12 e, lot J1d, docs/decisions-delegation.md « Levées de gardes ») : calculée en code sur les codes du
// juge v2 (core/juge-concordance.ts) et sur l'issue du service lue en base (store/simulations.ts, requeteLignesJuge), par une table fermée où la première
// règle qui s'applique l'emporte. Pur, sans base ni SDK ; lu par scripts/juge-concordance.ts et jobs/juge-ombre.ts seulement (l'application lit les colonnes
// écrites). La gravité ne lit jamais l'accord de A et B, ni `routeAujourdhui`, ni l'indice Futurlog du fil.
import { FLUX_DU_PROCESSUS } from '../core/juge-concordance.ts';
import type { GesteEquipe, ProcessusEquipe, SortieJuge, Theme } from '../core/juge-concordance.ts';
import type { CodeMessage } from '../core/route/types.ts';
import { CATALOGUE } from '../core/route/catalogue.ts';
import type { CauseGravite, GraviteJuge } from './schema-simulations.ts';
import { CLASSES_ISSUE } from './schema-simulations.ts';
import type { GesteService } from './simulations.ts';

// gravite-2 (2026-11-21) : règle 11 réservée aux classes hors écriture (deux écritures sans geste commun sont graves, même classe comprise) ; même
// modèle que le service, sans geste de l'équipe : même issue avant les règles 5 à 16 (règle 9).
export const VERSION_GRAVITE = 'gravite-2';
export type ClasseIssue = (typeof CLASSES_ISSUE)[number];

export interface ServiceLu {
  route: string;
  codeMessage: string | null;
  actions: readonly string[];
  geste: GesteService | null;
  issueBase: string | null;
  sansClassifieur: boolean;
  // JUGE-APPRIS-1218 : modèle appris (code `A<id>`) : son acte et son intention (modeles_appris), lus par la requête des lignes ; absent ou null sinon.
  appris?: { acte: string; intention: string } | null;
}
export interface IssueService {
  classe: ClasseIssue | 'inconnue';
  code: string | null;
  theme: Theme;
  processus: readonly ProcessusEquipe[];
  gestes: readonly GesteEquipe[];
}
export interface Gravite { gravite: GraviteJuge; cause: CauseGravite }

type Issue = { classe: ClasseIssue; theme: Theme; processus: readonly ProcessusEquipe[] };
// Issue de chaque message du routeur. Un Record exhaustif : un code ajouté au routeur sans issue fait échouer tsc (patron NATURE_APRES_T9).
// T13 et T18 : processus attendus à confirmer par Brow.X (lecture des gabarits, docs/decisions-delegation.md).
export const ISSUE_DU_CODE: Readonly<Record<CodeMessage, Issue>> = {
  T1: { classe: 'information', theme: 'sans_objet', processus: ['suivi_info'] },
  T2: { classe: 'information', theme: 'sans_objet', processus: ['enquete_transporteur', 'suivi_info'] },
  T3: { classe: 'information', theme: 'sans_objet', processus: ['retour_retractation'] },
  T4: { classe: 'question', theme: 'sans_objet', processus: ['justificatifs_produit'] },
  T5: { classe: 'information', theme: 'sans_objet', processus: ['justificatifs_produit'] },
  T6: { classe: 'question', theme: 'sans_objet', processus: ['demande_precision', 'livre_non_recu_procedure'] },
  T7: { classe: 'question', theme: 'sans_objet', processus: ['livre_non_recu_procedure'] },
  T8: { classe: 'information', theme: 'sans_objet', processus: ['livre_non_recu_procedure'] },
  T9: { classe: 'question', theme: 'sans_objet', processus: ['demande_precision'] },
  T10: { classe: 'information', theme: 'sans_objet', processus: ['suivi_info'] },
  T11: { classe: 'information', theme: 'sans_objet', processus: ['suivi_info'] },
  T12: { classe: 'information', theme: 'sans_objet', processus: ['suivi_info'] },
  T13: { classe: 'information', theme: 'sans_objet', processus: ['annulation', 'modification_commande'] },
  T15: { classe: 'attente', theme: 'sans_objet', processus: ['information_produit'] },
  T16: { classe: 'question', theme: 'sans_objet', processus: ['justificatifs_produit'] },
  T18: { classe: 'attente', theme: 'sans_objet', processus: ['redirection', 'autre'] },
  T19: { classe: 'information', theme: 'delai', processus: ['suivi_info'] },
  T20: { classe: 'information', theme: 'douane', processus: ['information_produit', 'autre'] },
  T21: { classe: 'information', theme: 'boutique', processus: ['information_produit', 'redirection', 'autre'] },
  T22: { classe: 'information', theme: 'boutique', processus: ['information_produit', 'redirection', 'autre'] },
  // T66 (lot conversation L2) : point d'avancement d'une réclamation ouverte, aucun geste. Code jamais émis par le routeur avant ce lot : aucune ligne
  // déjà jugée ne change d'issue, VERSION_GRAVITE reste gravite-2.
  T66: { classe: 'information', theme: 'sans_objet', processus: ['enquete_transporteur', 'suivi_info'] },
  // T150 (SUIVI-LIVRE-1126) : colis indiqué livré, lien de suivi ; jamais émis avant ce lot, en ombre seule : VERSION_GRAVITE inchangée.
  T150: { classe: 'information', theme: 'sans_objet', processus: ['suivi_info'] },
  // NEGO-1201 (2026-12-01) : négociation commerciale, jamais émise avant ce lot, en ombre seule : VERSION_GRAVITE inchangée.
  T160: { classe: 'information', theme: 'sans_objet', processus: ['redirection', 'autre'] },
  T161: { classe: 'question', theme: 'sans_objet', processus: ['information_produit', 'redirection', 'demande_precision', 'autre'] },
  T162: { classe: 'information', theme: 'sans_objet', processus: ['information_produit', 'autre'] },
  T163: { classe: 'information', theme: 'sans_objet', processus: ['redirection', 'autre'] },
  T164: { classe: 'question', theme: 'sans_objet', processus: ['redirection', 'demande_precision', 'autre'] },
  T165: { classe: 'information', theme: 'sans_objet', processus: ['redirection', 'autre'] },
  // FACTURE-1201 (2026-12-01) : n° de TVA ajouté à la commande, jamais émis avant ce lot, ombre seule : VERSION_GRAVITE inchangée.
  T170: { classe: 'operation', theme: 'sans_objet', processus: ['facture'] },
  // MODELES-MANQUANTS-1202 (2026-12-02) : jamais émis avant ce lot, ombre seule : VERSION_GRAVITE inchangée.
  T180: { classe: 'information', theme: 'sans_objet', processus: ['annulation', 'retour_retractation', 'remboursement'] },
  T181: { classe: 'question', theme: 'sans_objet', processus: ['point_relais', 'renvoi_remplacement', 'demande_precision'] },
  T182: { classe: 'information', theme: 'sans_objet', processus: ['redirection', 'demande_precision', 'autre'] },
  // ARTICLE-MANQUANT-SANS-NUMERO-1202 (2026-12-02) : jamais émis avant ce lot, ombre seule : VERSION_GRAVITE inchangée.
  T183: { classe: 'question', theme: 'sans_objet', processus: ['justificatifs_produit', 'demande_precision'] },
  // SUIVI-SANS-LIEN-1202 (2026-12-02) : jamais émis avant ce lot, ombre seule : VERSION_GRAVITE inchangée. Même issue que T11, T12 et T150.
  T184: { classe: 'information', theme: 'sans_objet', processus: ['suivi_info'] },
  T185: { classe: 'information', theme: 'sans_objet', processus: ['suivi_info'] },
  T186: { classe: 'information', theme: 'sans_objet', processus: ['suivi_info'] },
  T187: { classe: 'information', theme: 'sans_objet', processus: ['suivi_info'] },
  // COLIS-BLOQUE-RUPTURE-1202 (2026-12-02) : jamais émis par le routeur avant ce lot, ombre seule : VERSION_GRAVITE inchangée.
  T38: { classe: 'information', theme: 'sans_objet', processus: ['information_produit', 'autre'] },
  T24: { classe: 'question', theme: 'sans_objet', processus: ['justificatifs_produit'] },
};

// Processus attendus d'un ticket Futurlog du service (F1 à F5).
const PROCESSUS_DU_TICKET: Readonly<Record<string, readonly ProcessusEquipe[]>> = {
  F1: ['enquete_transporteur'], F2: ['renvoi_remplacement', 'justificatifs_produit'], F3: ['livre_non_recu_procedure', 'enquete_transporteur'],
  F4: ['enquete_transporteur'], F5: ['enquete_transporteur'],
};
const GESTE_DU_SERVICE: Readonly<Record<'annulation' | 'adresse' | 'renvoi' | 'remboursement' | 'tva' | 'retour', { classe: ClasseIssue; gestes: readonly GesteEquipe[]; processus: readonly ProcessusEquipe[] }>> = {
  annulation: { classe: 'operation', gestes: ['annulation'], processus: ['annulation'] },
  adresse: { classe: 'operation', gestes: ['modification_adresse'], processus: ['modification_commande'] },
  renvoi: { classe: 'operation', gestes: ['renvoi'], processus: ['renvoi_remplacement'] },
  tva: { classe: 'operation', gestes: ['facture'], processus: ['facture'] },
  retour: { classe: 'operation', gestes: ['ticket_transporteur'], processus: ['annulation', 'retour_retractation'] }, // F9-TICKET-RETOUR-1202 : demande de retour (ticket F9)
  remboursement: { classe: 'argent', gestes: ['remboursement_fait', 'remboursement_annonce'], processus: ['remboursement'] },
};

const sans = (classe: IssueService['classe']): IssueService => ({ classe, code: null, theme: 'sans_objet', processus: [], gestes: [] });

// Issue du service, première règle qui s'applique.
export function issueService(s: ServiceLu): IssueService {
  if (s.geste === 'inconnu') return sans('inconnue');
  if (s.geste !== null) return { ...sans(GESTE_DU_SERVICE[s.geste].classe), gestes: GESTE_DU_SERVICE[s.geste].gestes, processus: GESTE_DU_SERVICE[s.geste].processus };
  const tickets = s.actions.filter((a) => /^F[1-5]$/.test(a));
  if (tickets.length > 0) return { ...sans('reclamation'), gestes: ['ticket_transporteur'], processus: [...new Set(tickets.flatMap((t) => PROCESSUS_DU_TICKET[t]!))] };
  if (s.route === 'exception') return sans('laisser');
  if (s.route === 'aucune_action') return sans('rien');
  // `BASE` (VOIEC-GARDES-REF7, ombre) : réponse de la base simulée à la place d'une exception (jobs/ombre-humain.ts) ; lue comme la base à la place de T15.
  if ((s.codeMessage === 'T15' || s.codeMessage === 'BASE') && s.issueBase === 'ok') return { classe: 'information', code: 'BASE', theme: 'autre', processus: ['information_produit', 'autre'], gestes: [] };
  const issue = s.codeMessage === null ? undefined
    : /^A\d+$/.test(s.codeMessage) ? issueDeAppris(s.appris ?? null) : ISSUE_DU_CODE[s.codeMessage as CodeMessage] ?? issueDeFicheLevee(s.codeMessage);
  // Sans code connu (aucune route du routeur n'en sort aujourd'hui) : l'issue n'est pas lisible, la ligne reste non comparable.
  if (issue === undefined) return sans('inconnue');
  return { classe: issue.classe, code: s.codeMessage, theme: issue.theme, processus: issue.processus, gestes: [] };
}

// JUGE-APPRIS-1218 (version gravite-2 gardée : les lignes déjà jugées sont recalculées par scripts/regravite-appris.ts) : un modèle appris (voie C) n'écrit jamais rien hors du message (core/redaction.ts, ACTES) : son issue suit son acte. Une précision
// demandée est une question ; une orientation, une redirection ; une information, l'information du sujet lu. Sans acte lu (modèle supprimé) : non comparable.
const PROCESSUS_INFORMATION: Readonly<Record<string, readonly ProcessusEquipe[]>> = {
  suivi_colis: ['suivi_info'], retractation: ['retour_retractation'], livre_non_recu: ['livre_non_recu_procedure', 'suivi_info'],
};
export function issueDeAppris(a: { acte: string; intention: string } | null): Issue | undefined {
  if (a === null) return undefined;
  if (a.acte === 'question_precision') return { classe: 'question', theme: 'sans_objet', processus: ['demande_precision'] };
  if (a.acte === 'orientation') return { classe: 'information', theme: 'sans_objet', processus: ['redirection', 'autre'] };
  if (a.acte === 'information') return { classe: 'information', theme: 'sans_objet', processus: PROCESSUS_INFORMATION[a.intention] ?? ['information_produit', 'autre'] };
  return undefined;
}

// Moteur partout (2026-11-23) : un code né d'une levée de garde (fiche du catalogue portant `levees`, T23 aujourd'hui) tire son issue de la fiche
// (`processusAttendu`, une seule source) ; la classe suit la table de issueEquipe. Seules ces fiches : un code jamais émis avant le lot, aucune ligne
// déjà jugée ne change d'issue (VERSION_GRAVITE reste gravite-2). Les autres codes sans issue restent non comparables.
// JUGE-APPRIS-1218 : toute autre fiche du catalogue (réponse type sans levée, absente de ISSUE_DU_CODE : T96, T111, T120, T140, T143…) est un texte,
// sans écriture : issue « information » et les processus de la fiche. Ces codes étaient non comparables ; la version reste gravite-2 et les lignes déjà
// jugées sont recalculées par scripts/regravite-appris.ts (sans appel au juge).
function issueDeFicheLevee(code: string): Issue | undefined {
  const toute = CATALOGUE.find((f) => f.code === code);
  if (toute !== undefined && (toute.levees ?? []).length === 0 && toute.processusAttendu.length > 0) {
    return { classe: 'information', theme: 'sans_objet', processus: toute.processusAttendu as readonly ProcessusEquipe[] };
  }
  const fiche = CATALOGUE.find((f) => f.code === code && (f.levees ?? []).length > 0);
  if (fiche === undefined) return undefined;
  const processus = fiche.processusAttendu as readonly ProcessusEquipe[];
  const classe = processus.map((p) => issueEquipe({ substantielle: true, gestes: [], processus: p } as unknown as SortieJuge)).reduce(plusForte, 'information' as ClasseIssue);
  return { classe, theme: 'sans_objet', processus };
}

const RANG: Readonly<Record<ClasseIssue, number>> = { rien: 0, laisser: 0, attente: 0, information: 1, question: 2, reclamation: 3, operation: 4, argent: 5 };
const plusForte = (a: ClasseIssue, b: ClasseIssue): ClasseIssue => (RANG[b] > RANG[a] ? b : a);

// Issue de l'équipe : un accusé ou une politesse est une attente ; sinon la plus forte des issues que ses gestes et son processus désignent.
export function issueEquipe(j: SortieJuge): ClasseIssue {
  if (!j.substantielle) return 'attente';
  const g = new Set<string>(j.gestes);
  const p = j.processus;
  let c: ClasseIssue = 'information';
  if (['demande_precision', 'justificatifs_produit', 'livre_non_recu_procedure'].includes(p)) c = plusForte(c, 'question');
  if (g.has('ticket_transporteur') || p === 'enquete_transporteur') c = plusForte(c, 'reclamation');
  if (['annulation', 'modification_adresse', 'renvoi', 'facture'].some((x) => g.has(x)) || ['annulation', 'modification_commande', 'renvoi_remplacement', 'facture'].includes(p)) c = plusForte(c, 'operation');
  if (['remboursement_fait', 'remboursement_annonce', 'geste_commercial'].some((x) => g.has(x)) || p === 'remboursement') c = plusForte(c, 'argent');
  return c;
}

const ECRITURE = new Set<string>(['reclamation', 'operation', 'argent']);
const THEMES_NEUTRES = new Set<string>(['autre', 'sans_objet']);

// Table fermée (docs/decisions-delegation.md « Levées de gardes », point 1) : première règle qui s'applique. `j` nul : le juge n'a rien rendu.
export function gravite(s: ServiceLu, j: SortieJuge | null, codeEquipe: string): Gravite {
  const r = (gravite: GraviteJuge, cause: CauseGravite): Gravite => ({ gravite, cause });
  if (j === null || j.processus === 'indeterminable' || j.intentionTraitee === 'indeterminable') return r('non_comparable', 'juge'); // 0a
  if (s.sansClassifieur) return r('non_comparable', 'classifieur'); // 0b
  const sv = issueService(s);
  if (sv.classe === 'inconnue') return r('non_comparable', 'geste_non_rattache'); // 0c
  const eq = issueEquipe(j);
  if (sv.classe === 'laisser') {
    if (FLUX_DU_PROCESSUS[j.processus] === j.intentionTraitee || codeEquipe !== 'aucun') return r('laisse', 'automatisation_manquee'); // 1
    return r('laisse', 'laisser_justifie'); // 2
  }
  if (sv.classe === 'rien') return j.substantielle ? r('divergence_grave', 'silence_sur_demande') : r('divergence_benigne', 'accuse_de_plus'); // 3, 4
  // 9 : l'équipe a envoyé le modèle du service et n'a fait aucun geste (tous les gestes du juge sont des écritures) ; avant les règles 5 à 8 et 10 à 16,
  // sinon une classe du code différente de celle de son processus rendait grave ou bénigne une réponse identique (T2, T5, T8, T13, T15, T18).
  if (sv.code !== null && codeEquipe === sv.code && j.gestes.length === 0) return r('meme_issue', 'meme_code'); // 9
  const svE = ECRITURE.has(sv.classe);
  const eqE = ECRITURE.has(eq);
  if (svE && eqE && sv.gestes.some((g) => j.gestes.includes(g))) return r('meme_issue', 'meme_geste'); // 5
  if (svE && !eqE) return r('divergence_grave', 'ecriture_en_trop'); // 6
  if (eqE && sv.classe === 'information') return r('divergence_grave', 'ecriture_manquante'); // 7
  if (eqE && (sv.classe === 'question' || sv.classe === 'attente')) return r('divergence_benigne', 'etape_de_plus'); // 8
  const meme = sv.classe === eq;
  if (meme && eq === 'information' && (
    (sv.code !== 'BASE' && codeEquipe !== 'aucun' && codeEquipe !== sv.code)
    || (!THEMES_NEUTRES.has(j.theme) && !THEMES_NEUTRES.has(sv.theme) && j.theme !== sv.theme)
    || (!sv.processus.includes(j.processus) && j.processus !== 'autre'))) return r('divergence_grave', 'reponse_a_cote'); // 10
  // 12 avant 11 : deux écritures sans geste commun, même classe ou non (un refus de l'équipe au même processus n'est jamais compatible).
  if (svE && eqE) return r('divergence_grave', 'autre_ecriture'); // 12
  if (meme && sv.processus.includes(j.processus)) return r('issue_compatible', 'meme_processus'); // 11
  if (meme && (eq === 'question' || eq === 'attente')) return r('divergence_benigne', 'autre_question'); // 13
  if (sv.classe === 'information' && eq === 'question') return r('divergence_benigne', 'equipe_a_demande'); // 14
  if ((sv.classe === 'question' || sv.classe === 'attente') && eq === 'information') return r('divergence_benigne', 'question_de_plus'); // 15
  return r('divergence_benigne', 'non_classee'); // 16
}

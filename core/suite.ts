// Étape « suite » (lot suites, Simon, 2026-11-23 : « en général sur les conv si s'est le second / troisième message ou autre le système a tendance a
// passer à l'équipe alors que les choses à faire il doit les faire lui même (pour tout) ») : le message de rang 2 et plus d'une cliente n'est plus rendu
// à l'équipe sur le seul fait de son rang. Module PUR (aucune base, aucun réseau, aucune IA), lu par core/route.ts (branchement), core/classifieurs.ts
// (classifieur de suite, sortie fermée), store/schema-simulations.ts (colonnes de mesure, migration 0063) et l'application (réglages). Codes seulement.
//
// Taxonomie fermée (TYPES_SUITE) :
//  - remerciement : la cliente remercie ou clôt, rien à faire (le dossier se clôt au repos, reste en attente sinon ; aucune réponse) ;
//  - reponse_attendue : elle donne ce que notre dernier modèle demandait (n°, pièces avec un texte qui ne fait que les décrire) : le flux reprend ;
//  - relance : elle demande où en est sa demande (« toujours rien », « aucune nouvelle ») : table état du dossier → code (T66), sinon l'équipe ;
//  - nouvelle_demande : autre chose que la suite de notre modèle : routage ordinaire sur la suite seule (A et B, moteur, voie C sous réglage) ;
//  - autre : tout le reste (mécontentement, mêlé, consigne, désaccord de l'IA avec la règle) : l'équipe, comme avant.
// Ordre : règles déterministes d'abord (typeParRegle), puis un appel du classifieur de suite, dont toute sortie douteuse devient `autre` (suiteDeLIa).
import { plier } from './route/texte.ts';

export const TYPES_SUITE = ['remerciement', 'reponse_attendue', 'relance', 'nouvelle_demande', 'autre'] as const;
export type TypeSuite = (typeof TYPES_SUITE)[number];
export const SOURCES_SUITE = ['regle', 'ia'] as const;
export type SourceSuite = (typeof SOURCES_SUITE)[number];
// Issue d'une suite (mesure, colonne `suite_issue`) : traitée par le service (un envoi ou une reprise du flux), sans action (aucune réponse due), ou
// laissée à l'équipe (avec le motif de la décision).
export const ISSUES_SUITE = ['traitee', 'sans_action', 'equipe'] as const;
export type IssueSuite = (typeof ISSUES_SUITE)[number];
export const CONFIANCES_SUITE = ['haute', 'moyenne', 'basse'] as const;

export interface LectureSuite {
  type: TypeSuite;
  source: SourceSuite;
  // SUITE-AUTRE-OMBRE-1203 : cause, en code fermé, d'un type `autre` rendu par la lecture de l'IA (lectureDeSuite) ; absente : lecture d'avant le lot, ou type
  // autre que `autre`. `leveeOmbre` : posé par le passage d'ombre SEUL (ParametresPassage.suiteAutreOmbre, jamais par main) pour une cause de CAUSES_AUTRE_LEVEES ;
  // le routeur relit la cause avant de lever (core/route.ts leveeSuiteOmbre).
  cause?: CauseAutre;
  leveeOmbre?: true;
}

// SUITE-AUTRE-OMBRE-1203 : causes du type `autre`, dans l'ordre des gardes de suiteDeLIa (la première qui échoue nomme la cause ; une sortie `autre` qui échoue
// aussi une garde porte la garde, jamais `ia_autre`). `ia_autre` : sortie valide, l'IA a rendu `autre` elle-même.
// POURQUOI-1216 : `confiance_moyenne` (confiance « moyenne » sur une `nouvelle_demande`, citations tenues) est séparée de `confiance` (basse, ou une
// autre garde qui tombe aussi) : première cause des suites laissées à l'équipe (63 sur 65 en 30 jours), levée en ombre seule pour la mesurer.
export const CAUSES_AUTRE = ['ia_absente', 'type_inconnu', 'consigne', 'confiance_moyenne', 'confiance', 'citations', 'relance_hors_lexique', 'reponse_sans_question', 'ia_autre'] as const;
export type CauseAutre = (typeof CAUSES_AUTRE)[number];
// Lecture sûre sans traitement du type : levée en ombre seule (lecture de l'assistant, à confirmer par Simon, docs/decisions-delegation.md). Les autres
// causes (lecture douteuse) restent à l'équipe.
export const CAUSES_AUTRE_LEVEES: readonly CauseAutre[] = ['ia_autre', 'relance_hors_lexique', 'reponse_sans_question', 'confiance_moyenne'];
export const causeLevee = (c: CauseAutre | null | undefined): boolean => c != null && CAUSES_AUTRE_LEVEES.includes(c);

// --- Réglages (tous modifiables dans l'application, store/reglages.ts ; aucune constante métier en dur) ---
//  - `suite_active` : absent ou `oui` = l'étape joue (en ombre tant que `suite_envoi` est `ombre`) ; seul `non` coupe : les sorties d'avant, à l'identique
//    (test de parité). Valeur abîmée : coupée. Couper : toute l'équipe ; rouvrir : administration.
//  - `suite_envoi` : `ombre` (défaut) ou `envoi`. En `ombre`, toute sortie que l'étape suite ouvre garde la route du jour `exception` (rien ne part, la
//    mesure voit la route). `envoi` : administration seule, panneau qui nomme l'effet (core/gestes-positions.ts).
//  - `suite_tours_max` : réponses du service par fil au-delà desquelles une suite revient à l'équipe, 1 à 20, défaut 6 (directive de Simon du 2026-11-23
//    après-midi : le plafond ne coupe pas un dossier tant qu'il y a une raison nouvelle d'écrire et un modèle différent ; 6 laisse la place à un
//    dossier complet, la garde « même modèle » et « une réponse par message » font le reste). Baisser : l'équipe ; monter : administration.
//  - `suite_levee_moteur` / `suite_levee_redaction` : l'exclusion « rang 2 et plus » du moteur et de la voie C est levée pour une suite typée
//    `nouvelle_demande` ou `relance` ; absent ou `oui` = levée (en ombre) ; `non` coupe. Couper : l'équipe ; rouvrir : administration.
//  - `suite_fusion_active` : deux modèles admissibles pour un même message (message mêlé de deux demandes) donnent UN message composé ; absent ou `oui`
//    = calculé en ombre ; `non` coupe (le mêlé reste à l'équipe). Couper : l'équipe ; rouvrir : administration.
// L'interrupteur `marche_<flux>` (écran des flux) coupe aussi les suites de ce flux : la sortie d'une suite passe par couperFlux comme toute autre.
export const CLE_SUITE_ACTIVE = 'suite_active';
export const CLE_SUITE_ENVOI = 'suite_envoi';
export const CLE_SUITE_TOURS_MAX = 'suite_tours_max';
export const CLE_SUITE_LEVEE_MOTEUR = 'suite_levee_moteur';
export const CLE_SUITE_LEVEE_REDACTION = 'suite_levee_redaction';
export const CLE_SUITE_FUSION = 'suite_fusion_active';
export const CLES_SUITE = [CLE_SUITE_ACTIVE, CLE_SUITE_ENVOI, CLE_SUITE_TOURS_MAX, CLE_SUITE_LEVEE_MOTEUR, CLE_SUITE_LEVEE_REDACTION, CLE_SUITE_FUSION] as const;
export const DEFAUT_SUITE_TOURS_MAX = 6;
export const POSITIONS_SUITE_ENVOI = ['ombre', 'envoi'] as const;
export type PositionSuiteEnvoi = (typeof POSITIONS_SUITE_ENVOI)[number];

// Interrupteurs « absent = actif » : seul `oui` (ou l'absence) ouvre ; toute autre valeur coupe.
export const ouvertDeValeurSuite = (brute: string | null): boolean => brute === null || brute === 'oui';

export function suiteEnvoiDeValeur(brute: string | null): PositionSuiteEnvoi {
  if (brute === null) return 'ombre';
  if ((POSITIONS_SUITE_ENVOI as readonly string[]).includes(brute)) return brute as PositionSuiteEnvoi;
  throw new Error(`${CLE_SUITE_ENVOI} : valeur inconnue`);
}

export function suiteToursMaxDeValeur(brute: string | null): number {
  if (brute === null) return DEFAUT_SUITE_TOURS_MAX;
  if (!/^(?:[1-9]|1\d|20)$/.test(brute)) throw new Error(`${CLE_SUITE_TOURS_MAX} : valeur inconnue`);
  return Number(brute);
}

// Réglages lus par le routeur (Contexte.suite) ; posés par le passage seulement si `suite_active` est ouvert (sinon absents : sorties d'avant).
export interface ReglagesSuite {
  envoi: PositionSuiteEnvoi;
  toursMax: number;
  leveeMoteur: boolean;
  leveeRedaction: boolean;
  fusion: boolean;
}

// Lecture des six clés (valeur brute ou null) ; `null` : étape coupée. Une valeur abîmée de `suite_envoi` vaut `ombre`, de `suite_tours_max` le défaut
// (jamais une ouverture devinée).
export function reglagesSuiteDeValeurs(lire: (cle: string) => string | null): ReglagesSuite | null {
  if (!ouvertDeValeurSuite(lire(CLE_SUITE_ACTIVE))) return null;
  let envoi: PositionSuiteEnvoi = 'ombre';
  try { envoi = suiteEnvoiDeValeur(lire(CLE_SUITE_ENVOI)); } catch { envoi = 'ombre'; }
  let toursMax = DEFAUT_SUITE_TOURS_MAX;
  try { toursMax = suiteToursMaxDeValeur(lire(CLE_SUITE_TOURS_MAX)); } catch { toursMax = DEFAUT_SUITE_TOURS_MAX; }
  return {
    envoi, toursMax,
    leveeMoteur: ouvertDeValeurSuite(lire(CLE_SUITE_LEVEE_MOTEUR)),
    leveeRedaction: ouvertDeValeurSuite(lire(CLE_SUITE_LEVEE_REDACTION)),
    fusion: ouvertDeValeurSuite(lire(CLE_SUITE_FUSION)),
  };
}

// --- Règles déterministes ---
// Lexique de relance (« où en est ma demande »), lu sur le texte replié de la suite seule, citation retirée. Sert aussi de contrôle à l'IA : une suite
// typée `relance` par le classifieur sans aucun de ces mots devient `autre`.
// Texte replié par plier (core/route/texte.ts) : accents retirés, lettres doublées réduites (« attends » devient « atends », « nouvelles » « noueles »).
const RELANCE = [
  /\btoujours (?:rien|pas|aucune?|en atente)\b/, /\b(?:aucune?|sans|pas de|pas eu de) (?:nouveles?|retour|reponse|suite|information|info)\b/,
  /\bj ?atends? (?:toujours|encore|depuis)\b/, /\bou en est\b/, /\bdu nouveau\b/, /\bdes nouveles\b/, /\bje (?:me permets de |vous |me permet de )*relanc(?:e|er)\b/,
  /\bpouvez vous me (?:tenir informee?|doner des nouveles)\b/, /\bne (?:l ?)?ai toujours pas\b/,
];
export const lexiqueRelance = (texte: string): boolean => {
  const r = plier(texte).replace(/['’]/g, ' ');
  return RELANCE.some((re) => re.test(r));
};

// `lecture` : core/conversation.ts lireReponse sur la suite (remerciement, clôture…). Rend le type sûr sans IA, ou null (l'IA lit).
export function typeParRegle(lecture: string, texte: string): TypeSuite | null {
  if (lecture === 'remerciement' || lecture === 'cloture') return 'remerciement';
  if (lexiqueRelance(texte)) return 'relance';
  return null;
}

// --- Sortie du classifieur de suite : vérifiée par le code ---
export interface SortieClassifieurSuite {
  type: TypeSuite;
  repond_a_la_question: boolean;
  citations: string[];
  confiance: (typeof CONFIANCES_SUITE)[number];
  consigne_detectee: boolean;
}

// Toute sortie douteuse devient `autre` (l'équipe) : confiance autre que `haute`, consigne lue, aucune citation ou une citation absente du texte (sous-
// chaîne exacte, espaces normalisées), `relance` sans le lexique de relance, `reponse_attendue` sans `repond_a_la_question`.
export function suiteDeLIa(s: SortieClassifieurSuite | null, texte: string): TypeSuite {
  return lectureDeSuite(s, texte).type;
}

// SUITE-AUTRE-OMBRE-1203 : même vérification, avec la cause d'un `autre` (null pour tout autre type). suiteDeLIa en est le seul `.type`.
export function lectureDeSuite(s: SortieClassifieurSuite | null, texte: string): { type: TypeSuite; cause: CauseAutre | null } {
  const autre = (cause: CauseAutre): { type: TypeSuite; cause: CauseAutre } => ({ type: 'autre', cause });
  if (s === null) return autre('ia_absente');
  if (!(TYPES_SUITE as readonly string[]).includes(s.type)) return autre('type_inconnu');
  if (s.consigne_detectee) return autre('consigne');
  const norme = (x: string): string => x.replace(/\s+/g, ' ').trim().toLowerCase();
  const t = norme(texte);
  const citationsTenues = s.citations.length > 0 && s.citations.length <= 3 && s.citations.every((c) => norme(c).length >= 3 && t.includes(norme(c)));
  if (s.confiance !== 'haute') {
    // Confiance moyenne sur une nouvelle demande, citations tenues : cause à part, levée en ombre (le routeur la lit comme une nouvelle demande, ce que
    // l'IA a lu). POURQUOI-1216 (2026-12-16, rejeu sur 7 jours : première suite encore laissée) : de même une réponse attendue qui donne ce que notre
    // message demandait (repond_a_la_question) ; la levée la route comme la suite ordinaire d'une réponse attendue (A et B relisent tout). De même un `autre`
    // en confiance moyenne : `autre` en confiance haute est déjà levé (ia_autre), la levée ne lui donne aucune issue que A et B ne lisent pas. Remerciement et
    // relance en confiance moyenne restent `confiance` : la levée leur donnerait une issue (rien, ou une relance) qu'aucun lecteur ne confirme.
    const tenue = s.confiance === 'moyenne' && citationsTenues && (s.type === 'nouvelle_demande' || s.type === 'autre' || (s.type === 'reponse_attendue' && s.repond_a_la_question));
    return autre(tenue ? 'confiance_moyenne' : 'confiance');
  }
  if (!citationsTenues) return autre('citations');
  if (s.type === 'relance' && !lexiqueRelance(texte)) return autre('relance_hors_lexique');
  if (s.type === 'reponse_attendue' && !s.repond_a_la_question) return autre('reponse_sans_question');
  if (s.type === 'autre') return autre('ia_autre');
  return { type: s.type, cause: null };
}

// SUITE-AUTRE-OMBRE-1203 : marque de la cause dans la règle de la ligne `simulations` (patron de reglePieceOmbre : sans migration), posée par jobs/ombre-humain.ts
// sur toute suite `autre` lue par l'IA, levée ou non ; relue par scripts/rapport-rejeu-fil.ts (compte par cause) et retirée par store/mesure-juge.ts pour
// retrouver le nœud du graphe.
// Une levée (diagnostic.suite.leveeOmbre) ajoute son issue : `suite_autre_<cause> levee_<issue> : `. `modele` : la sortie du ROUTEUR porte un modèle ; `base`,
// `voie_c`, `accuse` : réponse simulée de la base, de la voie C ou l'accusé seul sur l'exception du routeur ; `recours` : modèle choisi par le recours sur
// cette exception ; `sans_action` : aucune action ; `sans_modele` : route sans code de message ; `equipe` : l'exception reste à l'équipe.
export const ISSUES_LEVEE = ['modele', 'base', 'voie_c', 'accuse', 'recours', 'sans_action', 'sans_modele', 'equipe'] as const;
export type IssueLevee = (typeof ISSUES_LEVEE)[number];
const MARQUE_SUITE_AUTRE = /^suite_autre_([a-z_]+)(?: levee_([a-z_]+))? : /;
export const regleSuiteAutre = (cause: CauseAutre, regle: string, levee?: IssueLevee): string =>
  `suite_autre_${cause}${levee === undefined ? '' : ` levee_${levee}`} : ${regle}`.slice(0, 200);
export function leveeDeRegle(regle: string): IssueLevee | null {
  const m = MARQUE_SUITE_AUTRE.exec(regle);
  const cause = causeDeRegle(regle);
  return m !== null && cause !== null && causeLevee(cause) && m[2] !== undefined && (ISSUES_LEVEE as readonly string[]).includes(m[2]) ? (m[2] as IssueLevee) : null;
}
export function causeDeRegle(regle: string): CauseAutre | null {
  const c = MARQUE_SUITE_AUTRE.exec(regle)?.[1];
  return c !== undefined && (CAUSES_AUTRE as readonly string[]).includes(c) ? (c as CauseAutre) : null;
}
export const regleSansCause = (regle: string): string => (causeDeRegle(regle) === null ? regle : regle.replace(MARQUE_SUITE_AUTRE, ''));

// --- Relance : table état du dossier → issue ---
// `reclamation` : réclamation ouverte lue pour la commande (core/route/types.ts ReclamationLue, `mailDepuis` : Futurlog a répondu, par e-mail ou au
// portail) ; `rembourse` : remboursement constaté sur une commande lue. Arbitrage de l'orchestrateur (2026-11-23, 3) : quand Futurlog a répondu, l'équipe
// d'abord (T66 dirait « nous attendons leur retour », faux). T44 (« déjà remboursé ») est inactif au registre (date du remboursement sans source,
// core/catalogue-modeles.ts) : jamais envoyé, l'équipe. Sans réclamation ni remboursement : routage ordinaire de la suite (un état qui a changé depuis
// notre modèle donne le modèle de l'état d'aujourd'hui, par exemple T11 après T10 ; le même modèle est refusé par la garde `suite_meme_modele`).
export type IssueRelance = { code: 'T66' } | { equipe: 'suite_futurlog_a_repondu' | 'suite_relance_rembourse' } | { routage: true };
export function decisionRelance(f: { reclamation: { mailDepuis: boolean } | null; rembourse: boolean }): IssueRelance {
  if (f.rembourse) return { equipe: 'suite_relance_rembourse' };
  if (f.reclamation !== null) return f.reclamation.mailDepuis ? { equipe: 'suite_futurlog_a_repondu' } : { code: 'T66' };
  return { routage: true };
}

// --- Invariants (testés : core/suite.test.ts, core/route-suite.test.ts, jobs/parcours/suites.test.ts) ---
// 1. Un message complet par raison d'écrire : une décision par message de la cliente (jobs/passage.ts), au plus un envoi par décision.
// 2. Jamais deux fois le même modèle dans un dossier : `memeModele` sur les envois lus du fil et de la cliente (historique), plus l'index (fil, code).
// 4. Plafond `suite_tours_max` de réponses du service par fil.
// 5. Deux relances de suite sans événement : la seconde n'a plus de modèle (T66 une seule fois), elle va à l'équipe.
// 6. Gel dès qu'une personne écrit : HUMAIN passe avant l'étape suite (core/route.ts, étape etat_fil).
export const memeModele = (code: string, envoyes: readonly string[]): boolean => envoyes.includes(code);
export const plafondAtteint = (tours: number, max: number): boolean => tours >= max;

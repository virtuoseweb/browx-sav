// Catalogue fermé du moteur de conversation (lot 3, tranche 2, docs/agent-ia.md « Moteur de conversation ») : les seuls modèles qu'une reprise
// (core/route.ts, diagnostic.reprise) peut proposer à l'IA, chacun avec ses conditions (core/route/conditions.ts). L'IA choisit un code parmi les
// fiches dont TOUTES les conditions sont vraies, ou rend la main ; elle ne remplit aucune variable (aucune fiche n'en a), ne déclenche aucune
// opération (aucune fiche n'en a) et ne clôt rien. Ajouter une fiche : un .md dans templates/ et son entrée dans core/catalogue-modeles.ts (la base
// ne contrôle que la forme du code, migration 0043), une version validée par l'équipe (porte H8, H11 : enregistrer vaut validation, store/modeles.ts
// codesValides) ; rien dans core/route.ts.
// Les clés de sortie (route, motif, règle) sont celles des branches lexicales de core/route.ts : aucune clé nouvelle au graphe (core/route/graphe.ts).
// Le champ s'appelle `code` (jamais celui des sorties du routeur) : core/route/graphe.test.ts lit les émissions du routeur dans tout core/route/.
import { MODELES_CATALOGUE } from '../catalogue-modeles.ts';
import type { ModeleCatalogue } from '../catalogue-modeles.ts';
import { REPONSES_RETIREES } from '../valeurs.ts';
import { DESCRIPTION_SOURCE, estSource, SOURCES } from './sources.ts';
import type { SourceVariable } from './sources.ts';
import type { CodeMessage, Intention, Route } from './types.ts';

// Interrupteur du moteur (Réglages, admin seul dans les deux sens) : seul `oui` ouvre ; absent ou toute autre valeur : coupé.
export const CLE_MOTEUR = 'moteur_actif';
export const moteurOuvertDeValeur = (brute: string | null): boolean => brute === 'oui';

// Étapes d'une conversation. Tranche 2 : le rang 1 seulement (`initiale`) ; les autres arrivent avec la tranche 3.
export const ETAPES_CONVERSATION = ['initiale'] as const;
export type EtapeConversation = (typeof ETAPES_CONVERSATION)[number];

export const CONDITIONS = [
  'aucun_numero', 'aucune_famille', 'aucun_signal', 'sans_sous_type', 'expediteur_authentifie', 'sans_reply_to_different', 'sans_citation',
  'premier_message', 'aucune_commande_avant_message', 'historique_lu', 'aucun_remboursement', 'identite_confirmee', 'commande_ancree',
  'aucun_veto_texte', 'pays_tiers_liste', 'commande_payee',
] as const;
export type CodeCondition = (typeof CONDITIONS)[number];

// Sources de variables (tranche 3b, core/route/sources.ts) : le code tire chaque valeur de l'entrée et des faits de reprise ; l'IA n'en fournit aucune.
// Une variable dont la source n'est pas dans ce registre rend la fiche non admissible (core/moteur.ts admissibles).
export const SOURCES_VARIABLES: readonly string[] = SOURCES;
export { DESCRIPTION_SOURCE };
// Variable des gabarits → sa source. Une variable absente d'ici n'a pas de source (manquesDe la nomme ; suites SOURCE-* de tasks/todo.md).
export const SOURCE_DE_VARIABLE: Readonly<Record<string, SourceVariable>> = {
  prenom: 'prenom_voie1', numero_commande: 'numero_commande_ancre', order_number: 'order_number_ancre', lien_suivi: 'lien_suivi_conforme',
  pays_livraison: 'pays_livraison_ancre',
};
export const fichesSourcees = (f: Pick<FicheModele, 'variables'>): boolean => Object.values(f.variables).every((source) => estSource(source));

export interface FicheModele {
  code: CodeMessage;
  role: 'reponse' | 'question' | 'relance' | 'accuse';
  description: string; // ce que dit le modèle, montré à l'IA avec le code (jamais le texte du modèle)
  etapesEntree: readonly EtapeConversation[];
  intentions: readonly Intention[];
  conditions: readonly CodeCondition[];
  variables: Readonly<Record<string, string>>; // nom → source (SOURCES_VARIABLES)
  operations: readonly string[]; // aucune en tranche 2
  processusAttendu: readonly string[]; // processus de l'équipe (core/juge-concordance.ts PROCESSUS_EQUIPE) qui concordent
  // Clé de sortie quand le moteur choisit la fiche : celle de la branche lexicale du même code (nœud existant du graphe).
  routeChoisie: Route;
  motifChoisi: string;
  regleChoisie: string;
  // Fiche déclarée mais inatteignable par une reprise (T19 exige suivi_colis, qui ne sort jamais en « sans flux »).
  atteignable: boolean;
  porteNumeroLienOuPrenom: boolean;
}

// Conditions communes des réponses de FAQ, recopiées des branches T20 à T22 de core/route.ts SANS leur déclencheur lexical ni leur vocabulaire fermé
// (l'IA les remplace) ; leurs REFUS restent au code, unis pour les trois fiches (aucun_veto_texte : paiement, plainte, devise, possessif, achat fait,
// hors orientation, plusieurs « ? », chiffre ; core/route/lexiques.ts vetosFaq).
const FAQ: readonly CodeCondition[] = [
  'aucun_numero', 'aucune_famille', 'aucun_signal', 'sans_sous_type', 'expediteur_authentifie', 'sans_citation', 'premier_message', 'aucun_remboursement',
  'aucun_veto_texte',
];

export const CATALOGUE: readonly FicheModele[] = [
  // Lot V4 (D-V4) : T15 entre au catalogue pour une question libre sur un produit (sans formulaire : le routeur ne la lit que par la catégorie du formulaire,
  // motif `question_produit_attente`). Motif propre `question_produit_libre`, jamais émis par le routeur (nœud « moteur » du graphe, core/route/graphe.ts) ;
  // le passage la planifie comme T15, et tenterBase (jobs/actions.ts) peut la remplacer par la réponse tirée de la base en position automatique.
  {
    code: 'T15', role: 'accuse', description: 'question libre sur un produit de la marque, sans commande : accusé de réception, l\'équipe répondra', etapesEntree: ['initiale'],
    intentions: ['autre_sav'], conditions: [...FAQ], variables: {}, operations: [], processusAttendu: ['information_produit', 'autre'],
    routeChoisie: 'modele_brow_x', motifChoisi: 'question_produit_libre', regleChoisie: '§3.1 question produit libre, T15 (lot V4)', atteignable: true, porteNumeroLienOuPrenom: false,
  },
  {
    code: 'T19', role: 'reponse', description: 'délai de livraison d\'un colis en transit', etapesEntree: ['initiale'], intentions: ['suivi_colis'],
    conditions: ['identite_confirmee', 'commande_ancree', 'aucune_famille', 'aucun_signal', 'sans_sous_type', 'premier_message', 'aucun_remboursement'],
    // Tranche 3b : variables du gabarit, chacune avec sa source (la fiche reste inatteignable : suivi_colis ne sort jamais « sans flux »).
    variables: { prenom: 'prenom_voie1', numero_commande: 'numero_commande_ancre', lien_suivi: 'lien_suivi_conforme' }, operations: [], processusAttendu: ['suivi_info'],
    routeChoisie: 'modele_brow_x', motifChoisi: 'delai_livraison', regleChoisie: '§3.1 B, T19 (lot 12, 2026-11-17)', atteignable: false, porteNumeroLienOuPrenom: true,
  },
  {
    code: 'T20', role: 'reponse', description: 'frais de douane et taxes pour une livraison hors de l\'Union européenne', etapesEntree: ['initiale'], intentions: ['autre_sav'],
    conditions: [...FAQ, 'sans_reply_to_different', 'aucune_commande_avant_message', 'historique_lu', 'pays_tiers_liste'],
    variables: {}, operations: [], processusAttendu: ['information_produit', 'autre'],
    routeChoisie: 'modele_brow_x', motifChoisi: 'info_douane', regleChoisie: '§3.1 autre_sav, T20 (lot 12, 2026-11-17)', atteignable: true, porteNumeroLienOuPrenom: false,
  },
  {
    code: 'T21', role: 'reponse', description: 'pas de boutique physique ni de retrait sur place : vente en ligne seulement', etapesEntree: ['initiale'], intentions: ['autre_sav'],
    conditions: [...FAQ],
    variables: {}, operations: [], processusAttendu: ['information_produit', 'redirection', 'autre'],
    routeChoisie: 'modele_brow_x', motifChoisi: 'boutique_physique', regleChoisie: '§3.1 autre_sav, T21 (lot 12, 2026-11-17)', atteignable: true, porteNumeroLienOuPrenom: false,
  },
  {
    code: 'T22', role: 'reponse', description: 'comment obtenir les produits : commande sur le site internet', etapesEntree: ['initiale'], intentions: ['autre_sav'],
    conditions: [...FAQ, 'aucune_commande_avant_message', 'historique_lu'],
    variables: {}, operations: [], processusAttendu: ['information_produit', 'redirection', 'autre'],
    routeChoisie: 'modele_brow_x', motifChoisi: 'orientation_commande_site', regleChoisie: '§3.1 autre_sav, T22 (lot 12, 2026-11-17)', atteignable: true, porteNumeroLienOuPrenom: false,
  },
];

// --- Catalogue H10 (tranche 3a) : les autres modèles, présents mais non admissibles ---
// Chaque modèle du registre H9 (core/catalogue-modeles.ts) qui n'a pas de fiche ci-dessus est déclaré ici avec ce qui lui manque pour en avoir une : aucune
// de ses conditions de fait (prose du registre) n'est traduite en prédicat de conditions.ts (aucune n'y correspond mot pour mot ; pas de condition
// inventée), ses variables sans source (SOURCE_DE_VARIABLE, tranche 3b) sont nommées, et ses manques propres (lectures, écritures,
// étapes de conversation) viennent du registre. admissibles() (core/moteur.ts) ne lit que CATALOGUE : une fiche non admissible n'est jamais proposée.
// Le prénom n'est pas un manque : absent, la ligne devient « Bonjour, » (core/modeles.ts), comme pour T20 à T22.
export interface FicheNonAdmissible {
  code: string;
  manques: readonly string[];
}

export const MANQUE_CONDITIONS = 'conditions de fait du registre non traduites en prédicats (core/route/conditions.ts)';
const ROLES_RANG_2 = new Set(['relance', 'confirmation', 'attente']);

export function manquesDe(m: ModeleCatalogue): string[] {
  const variables = m.variables.filter((v) => !Object.hasOwn(SOURCE_DE_VARIABLE, v));
  const valeursSansStockage = m.valeurs.filter((v) => v.emplacement !== 'texte').map((v) => v.nom);
  return [
    MANQUE_CONDITIONS,
    ...(variables.length > 0 ? [`variables sans source : ${variables.join(', ')}`] : []),
    // H12 a (lot V) : ces valeurs ont désormais un stockage (table valeurs_proposees), mais aucun prédicat ne les lit (suite VALEURS-CONDITION).
    ...(valeursSansStockage.length > 0 ? [`valeurs de condition sans prédicat : ${valeursSansStockage.join(', ')} (tranche 6)`] : []),
    ...(ROLES_RANG_2.has(m.role) || m.etapeApres === 'inchangee' ? ['étape de conversation de rang 2 ou plus (tranche 3c)'] : []),
    ...(m.role === 'ticket' ? ['opération Futurlog hors du moteur (aucune fiche ne déclenche d\'opération)'] : []),
    ...m.manques,
    // Réponse retirée du choix du moteur (registre, décision V-T85) : son texte n'est pas vrai pour toute valeur saisie.
    ...(Object.hasOwn(REPONSES_RETIREES, m.code) ? [`retirée du choix du moteur : ${REPONSES_RETIREES[m.code]}`] : []),
  ];
}

export const FICHES_NON_ADMISSIBLES: readonly FicheNonAdmissible[] = MODELES_CATALOGUE
  .filter((m) => !CATALOGUE.some((f) => f.code === m.code))
  .map((m) => ({ code: m.code, manques: manquesDe(m) }));

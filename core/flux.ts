// Flux d'une décision et marche ou arrêt de chaque flux (Simon, 2026-11-22 : « un interrupteur marche/arrêt par flux, sur l'écran des flux »).
// Source unique de FLUX_DU_CODE et de fluxDeRoute, réexportés par store/db.ts (le routeur ne lit jamais store/). Fonctions pures, sans base.
import { ROUTES } from './route/types.ts';
import type { Sortie } from './route/types.ts';

// Flux d'une route : préfixe flux_N (flux_1_A2 et flux_1_C donnent flux_1). Route hors flux (modele_brow_x, exception,
// aucune_action) : null ; fluxDeDecision lui donne un flux d'après le code du message.
export function fluxDeRoute(route: string): string | null {
  return /^(flux_\d+)(?:_|$)/.exec(route)?.[1] ?? null;
}

// Flux d'une décision d'envoi quand sa route n'en porte pas (modele_brow_x : T6, e-mail A du flux 4 ; T9, demande de précision,
// tous flux). Tranché par la décision G1 de Simon du 2026-11-16 (docs/propositions-brow-x.md section G, ex-« décision à confirmer par Simon ») :
// ce qui retient un envoi, c'est le réglage (ombre par défaut) et l'interrupteur général, pas le modèle. T9 n'a pas de flux : clé 'precision'
// (mode_precision, disjoncteur_precision), réglée à part.
export const FLUX_DU_CODE: Readonly<Record<string, string>> = {
  T1: 'flux_1', T2: 'flux_1', T3: 'flux_2', T4: 'flux_3', T5: 'flux_3', T6: 'flux_4', T7: 'flux_4', T8: 'flux_4', T9: 'precision',
  // T10 à T12 (cas A, B et point relais du flux 1, branchés le 2026-11-15) : sans flux, leur mode effectif serait l'ombre pour toujours et
  // aucun brouillon ne serait créé. Ouverts le 2026-11-16 (aucune liste fermée, décision G1) : retenus comme T1 par mode_cron, mode_flux_1
  // et envoi_actif ; l'état et le lien de suivi sont relus à l'exécution (jobs/actions.ts, suiviPermis).
  T10: 'flux_1', T11: 'flux_1', T12: 'flux_1',
  // Lot 1 (2026-11-16) : déclarés, jamais émis par le routeur dans ce lot. T13 (commande trop avancée) lit les mêmes faits que T10 à T12 : flux 1.
  // T15, T16, T18 : politiques que Brow.X peut ouvrir séparément (le flux 3 est l'erreur de produit, pas le produit défectueux). Clés absentes en
  // base (mode_question_produit, mode_produit_defectueux, mode_partenariat) : ombre (modeDeValeur).
  T13: 'flux_1', T15: 'question_produit', T16: 'produit_defectueux', T18: 'partenariat',
  // Lot 12 (2026-11-17) : T19 lit les mêmes faits que T11 (flux 1) ; T20 à T22 sont des réponses de FAQ sans commande lue : question_produit, ombre si absent.
  T19: 'flux_1', T20: 'question_produit', T21: 'question_produit', T22: 'question_produit',
  // SUIVI-LIVRE-1126 (2026-11-26) : T150 lit les mêmes faits que T12 (état, colis, lien) : flux 1. Route du jour exception quel que soit le mode.
  T150: 'flux_1',
  // Flux manquants (Simon, 2026-11-22) : fiches du moteur rangées dans les flux existants (aucun flux nouveau, aucune clé de mode nouvelle).
  // Livraison, formation, usage, douane : informations comme T20 à T22 ; point relais non modifiable : flux 1 comme T12 ; distribution et partenariat : comme T18.
  T33: 'question_produit', T76: 'question_produit', T36: 'question_produit', T37: 'question_produit', T39: 'question_produit', T51: 'question_produit',
  T59: 'flux_1', T69: 'partenariat', T70: 'partenariat', T71: 'partenariat',
  // Flux manquants, lot du 2026-11-23 (Simon : « même les partenariats devraient avoir un flux et tout devrait être identifiable facilement depuis notre
  // app ») : un flux par sujet, chacun avec son interrupteur `marche_<flux>` sur l'écran des flux, son mode et son disjoncteur (absents en base : marche
  // et ombre, rien ne s'ouvre). Seuls des codes NOUVEAUX y entrent : aucun code existant ne change de flux (son mode_* réglé en production resterait
  // le sien ; déplacements à trancher par Simon, tasks/todo.md FLUX-DEPLACEMENTS). Conseil d'utilisation : question_produit, comme T15 et T39.
  T86: 'question_produit', T101: 'question_produit', T91: 'livraison_avant_achat', T14: 'facture', T92: 'facture', T93: 'facture',
  T94: 'professionnel', T68: 'partenariat', T95: 'partenariat', T96: 'formation', T98: 'code_promo_fidelite', T100: 'code_promo_fidelite', T99: 'frais_retour',
  // Questions produit (2026-11-23) : réponses à la place de l'attente T15, même flux qu'elle (aucun flux nouveau, aucun code existant déplacé).
  T120: 'question_produit', T121: 'question_produit', T122: 'question_produit', T123: 'question_produit', T124: 'question_produit', T125: 'question_produit',
  T126: 'question_produit', T127: 'question_produit', T128: 'question_produit',
  // Argent, annulation et retour (ouvarg, Simon, 2026-11-23) : un flux nouveau, `remboursement_annulation`, pour les seuls codes nouveaux T110 à T116 ;
  // clés `mode_remboursement_annulation` et `marche_remboursement_annulation` absentes en base : ombre et marche, rien ne s'ouvre (aucun défaut changé).
  T110: 'remboursement_annulation', T111: 'remboursement_annulation', T112: 'remboursement_annulation', T113: 'remboursement_annulation',
  T114: 'remboursement_annulation', T115: 'remboursement_annulation', T116: 'remboursement_annulation',
  // Signalements (Simon, 2026-11-24) : accusés T140 à T143 rangés dans un flux existant (aucune clé de mode nouvelle). Seuls, ils ne partent que choisis
  // par le recours (en ombre) ; fusionnés, la décision garde le flux de sa réponse de fond. Un flux propre est une suite (SIGNALEMENT-FLUX, tasks/todo.md).
  T140: 'remboursement_annulation', T141: 'remboursement_annulation', T142: 'remboursement_annulation', T143: 'remboursement_annulation',
  // NEGO-1201 (2026-12-01) : négociation commerciale, rangée dans les flux de ses voisins (aucun flux nouveau) ; route du jour exception (MODELES_OMBRE_SEULE).
  T160: 'partenariat', T161: 'professionnel', T162: 'code_promo_fidelite', T163: 'code_promo_fidelite', T164: 'partenariat', T165: 'partenariat',
  // FACTURE-1201 (2026-12-01) : n° de TVA ajouté à la commande, flux facture existant ; route du jour exception (MODELES_OMBRE_SEULE), réponse envoyée par le geste.
  T170: 'facture',
  // MODELES-MANQUANTS-1202 (2026-12-02) : rangés dans les flux de leurs voisins (aucun flux nouveau) ; route du jour exception (MODELES_OMBRE_SEULE).
  // T180 comme T13 (annulation trop tardive), T181 comme T12 (point relais), T182 au flux 1 (demande sur une commande).
  T180: 'flux_1', T181: 'flux_1', T182: 'flux_1',
  // ARTICLE-MANQUANT-SANS-NUMERO-1202 (2026-12-02) : T183 au flux 3 comme T4 (erreur de produit, justificatifs) ; route du jour exception (MODELES_OMBRE_SEULE).
  T183: 'flux_3',
  // SUIVI-SANS-LIEN-1202 (2026-12-02, décision 49) : variantes de T11, T12 et T150 sans lien, et T187, au flux 1 comme leurs voisines ; route du jour exception (MODELES_OMBRE_SEULE).
  T184: 'flux_1', T185: 'flux_1', T186: 'flux_1', T187: 'flux_1',
  // COLIS-BLOQUE-RUPTURE-1202 (2026-12-02, décision 37) : rupture de stock lue, flux des questions produit ; route du jour exception (MODELES_OMBRE_SEULE).
  T38: 'question_produit',
  T24: 'flux_3', // RELANCE-PIECES-REPONSE-1221 (la route de la sortie dit flux_3 ou flux_4)
};

// Route d'abord, sinon le code du message, mais seulement pour une route modele_brow_x : exception et aucune_action restent sans flux.
export function fluxDeDecision(sortie: { route: string; codeMessage?: string | null }): string | null {
  const parRoute = fluxDeRoute(sortie.route);
  if (parRoute !== null) return parRoute;
  return sortie.route === 'modele_brow_x' && sortie.codeMessage ? FLUX_DU_CODE[sortie.codeMessage] ?? null : null;
}

export const FLUX: readonly string[] = [...new Set([...ROUTES.map(fluxDeRoute).filter((f): f is string => f !== null), ...Object.values(FLUX_DU_CODE)])];

// --- Marche ou arrêt d'un flux (écran des flux, application/app/(app)/canvas) ---
// Une clé par flux, `marche_<flux>` (comme `mode_<flux>` et `disjoncteur_<flux>`) : absente ou `marche` = en marche (décision de Simon : les flux
// traitent) ; `arret` = coupé. Toute autre valeur : la lecture lève (jamais une position supposée). Couper : toute l'équipe ; remettre en marche :
// administration (store/reglages.ts sensDuChangement), journalisé dans journal_reglages avec l'auteur.
export const PREFIXE_MARCHE = 'marche_';
export const cleMarche = (flux: string): string => `${PREFIXE_MARCHE}${flux}`;
export const CLES_MARCHE: readonly string[] = FLUX.map(cleMarche);
export const POSITIONS_MARCHE = ['marche', 'arret'] as const;
export type PositionMarche = (typeof POSITIONS_MARCHE)[number];
export function marcheDeValeur(cle: string, brute: string | null): PositionMarche {
  if (brute === null || brute === 'marche') return 'marche';
  if (brute === 'arret') return 'arret';
  throw new Error(`${cle} : valeur inconnue`);
}
// Flux coupés, triés, depuis les lignes de `parametres` (clés `marche_<flux>` seulement ; une autre clé est ignorée).
export function fluxCoupesDeLignes(lignes: readonly { cle: string; valeur: string }[]): string[] {
  const par = new Map(lignes.map((l) => [l.cle, l.valeur]));
  return FLUX.filter((f) => marcheDeValeur(cleMarche(f), par.get(cleMarche(f)) ?? null) === 'arret').sort();
}

// Flux coupé : la route calculée reste (visible en ombre, mesurée), la route du jour devient l'exception, sans date d'envoi ni action ; le
// diagnostic nomme le flux (`fluxCoupe`). Une sortie déjà retenue aujourd'hui (exception, aucune action) ou sans flux passe inchangée.
export function couperFlux(s: Sortie, coupes: readonly string[] | undefined): Sortie {
  if (coupes === undefined || coupes.length === 0 || s.routeAujourdhui === 'exception') return s;
  const flux = fluxDeDecision(s);
  if (flux === null || !coupes.includes(flux)) return s;
  return { ...s, routeAujourdhui: 'exception', envoiAuPlusTot: null, diagnostic: { ...s.diagnostic, fluxCoupe: flux } };
}

// --- Réglages des parcours autonomes (Simon, 2026-11-22 : « pas de validation humaine, les parcours autonomes sont confirmés ») ---
// Suite sans validation humaine après des pièces demandées lues conformes (Contexte.suitePiecesSansValidation, core/route.ts) : absente ou `oui` =
// ouverte (défaut décidé par Simon) ; `non` = la fiche de validation de l'équipe, comme avant. Couper : toute l'équipe ; rouvrir : administration.
export const CLE_SUITE_PIECES = 'suite_pieces_sans_validation';
export function suitePiecesDeValeur(brute: string | null): boolean {
  if (brute === null || brute === 'oui') return true;
  if (brute === 'non') return false;
  throw new Error(`${CLE_SUITE_PIECES} : valeur inconnue`);
}
// Porte H8 (store/modeles.ts codesValides) : absente ou `non` = un texte de templates/ ou une version active vaut validé (Simon : « ils valident et
// personnalisent plus tard ») ; `oui` = seule une version active validée par une personne passe, comme avant. Exiger : toute l'équipe ; lever : administration.
export const CLE_VALIDATION_TEXTES = 'validation_textes_requise';
export function validationTextesDeValeur(brute: string | null): boolean {
  if (brute === null || brute === 'non') return false;
  if (brute === 'oui') return true;
  throw new Error(`${CLE_VALIDATION_TEXTES} : valeur inconnue`);
}

// Conditions du catalogue du moteur (lot 3, tranche 2) : prédicats purs sur l'entrée du routeur et les faits de reprise (codes seulement, jamais le
// texte de la cliente). Une condition non évaluable (faits absents, valeur inattendue) vaut FAUX : la fiche n'est pas admissible. Seule exception,
// `historique_lu` : un historique absent vaut lu, comme dans le routeur (core/route.ts, clienteACommandeAvantLeMessage) ; le passage le pose toujours.
import type { CodeCondition } from './catalogue.ts';
import type { Entree, FaitsReprise } from './types.ts';
import { STATUTS_PAYES } from './statuts-financiers.ts';
import { commandeVoie1, rembourseeVoie1, valeurDe } from './sources.ts';
import { plier } from './texte.ts';
import { SUJETS_PRODUIT } from './lexiques.ts';

type Predicat = (e: Entree, f: FaitsReprise) => boolean;

// Argent, annulation et retour (ouvarg) : intentions qui portent une demande de rétractation, d'annulation ou de suivi d'un retour ; délai légal de
// rétractation (14 jours à compter de la réception, politique publiée) ; familles d'une réclamation (core/route/lexiques.ts Familles, plus livreNonRecu).
const INTENTIONS_ARGENT: readonly string[] = ['retractation', 'annulation', 'suivi_retour'];
export const DELAI_RETRACTATION_JOURS = 14;
const FAMILLES_RECLAMATION: readonly string[] = ['defaut', 'envoiErrone', 'autoErreur', 'sante', 'nonReception', 'livreNonRecu'];

// Commande ancrée, identité confirmée, état relu, non annulée : la commande que lisent les conditions de commande des fiches nouvelles (2026-11-22).
const commandeLue = (e: Entree, f: FaitsReprise) => {
  const c = typeof f.numeroRetenu === 'string' && f.numeroFaible === false && f.identiteConfirmee === true ? e.commandes[f.numeroRetenu] : undefined;
  return c !== undefined && c.etatRelu === true && c.annulee === false ? c : null;
};
const motLu = (f: FaitsReprise, mot: string): boolean | null => (Array.isArray(f.motsLus) ? f.motsLus.includes(mot) : null);
const nomEcrit = (f: FaitsReprise, nom: string): boolean => Array.isArray(f.nomsRenseignesEcrits) && f.nomsRenseignesEcrits.includes(nom);
// Valeur renseignée (Contexte.valeursRenseignees) : liste non vide de chaînes non vides ; sinon null.
const valeur = (e: Entree, nom: string): readonly string[] | null => {
  const v = e.contexte.valeursRenseignees?.[nom];
  return Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'string' && x.trim() !== '') ? v : null;
};

export const PREDICATS: Readonly<Record<CodeCondition, Predicat>> = {
  aucun_numero: (_e, f) => f.numeroRetenu === null && !f.numeroFaible && f.numerosStricts === 0 && f.numerosNonAncres === 0,
  aucune_famille: (_e, f) => Array.isArray(f.familles) && f.familles.length === 0,
  aucun_signal: (_e, f) => Array.isArray(f.signaux) && f.signaux.length === 0,
  sans_sous_type: (_e, f) => f.sousType === null,
  expediteur_authentifie: (e) => e.expediteur.authentifie === true,
  sans_reply_to_different: (e) => e.expediteur.replyToDifferent === false,
  sans_citation: (_e, f) => f.citationPresente === false,
  premier_message: (e, f) =>
    e.fil.etat === 'NOUVEAU' && e.fil.messagesSortants === 0 && e.fil.modeleDejaEnvoye === null && f.objetDeReponse === false,
  aucune_commande_avant_message: (_e, f) => f.commandeAvantMessage === false,
  historique_lu: (e) => e.historiqueLu !== false,
  aucun_remboursement: (_e, f) => f.remboursement === false,
  identite_confirmee: (_e, f) => f.identiteConfirmee === true,
  // Commande ancrée (R5) : un n° fort retenu, lu par l'extracteur strict, jamais faible ni de la base.
  commande_ancree: (_e, f) => typeof f.numeroRetenu === 'string' && f.numeroFaible === false,
  aucun_veto_texte: (_e, f) => Array.isArray(f.vetosTexte) && f.vetosTexte.length === 0,
  pays_tiers_liste: (_e, f) => f.paysTiersListe === true,
  // Lot D : la commande ancrée a un paiement encaissé (displayFinancialStatus PAID, PARTIALLY_REFUNDED ou REFUNDED ; core/route/statuts-financiers.ts).
  // Non lu (absent, null) : faux.
  commande_payee: (e, f) => {
    const s = typeof f.numeroRetenu === 'string' && f.numeroFaible === false && f.identiteConfirmee === true ? e.commandes[f.numeroRetenu]?.statutFinancier : null;
    return typeof s === 'string' && STATUTS_PAYES.includes(s);
  },
  // --- Flux manquants (Simon, 2026-11-22), conditions de fait du registre H10 (docs/decisions-delegation.md, core/catalogue-modeles.ts) ---
  // Voie 1 de R13 (« même adresse que la commande, expéditeur authentifié, sans Reply-To différent », core/preparation.ts gesteDeDecision) : n° fort ancré.
  identite_voie1: (e, f) => {
    const c = commandeLue(e, f);
    return c !== null && c.emailIdentique === true && e.expediteur.authentifie === true && e.expediteur.replyToDifferent === false;
  },
  // T59 : aucun signal, sauf `verifications_deja_faites` que le mot « point relais » lève (SIG_VERIFICATIONS) et qui n'a pas de sens avant l'expédition ;
  // les signaux bloquants du suivi (événement du transporteur, autre commande, santé) ont déjà arrêté le routeur.
  aucun_signal_hors_verifications: (_e, f) => Array.isArray(f.signaux) && f.signaux.every((x) => x === 'verifications_deja_faites'),
  // T51 : commande livrée (état Futurlog 90, tous ses colis).
  commande_livree: (e, f) => {
    const c = commandeLue(e, f);
    return c !== null && c.etat === 90 && c.etatsColis.length > 0 && c.etatsColis.every((x) => x === 90);
  },
  // T59 : commande colisée chez Futurlog (état 30, colis préparé), pas encore remise au transporteur : tous les colis à 30, aucune expédition Shopify.
  // Brow.X, 2026-12-16 : « dès que le colis est préparé par Futurlog "colisé" c'est trop tard » ; avant (état 1, 25, ou 30 sans colis), le point
  // relais se change encore, T59 (« plus possible ») n'y est jamais choisie.
  commande_avant_remise: (e, f) => {
    const c = commandeLue(e, f);
    return c !== null && c.etat === 30 && c.colise === true && c.etatsColis.length > 0 && c.etatsColis.every((x) => x === 30) && c.fulfillment === 'UNFULFILLED';
  },
  // T32 : pas encore colisée chez Futurlog (états 1, 25, ou 30 sans colis préparé), tous les colis, aucune expédition Shopify (Brow.X, 2026-12-16).
  avant_colisage: (e, f) => {
    const c = commandeLue(e, f);
    return c !== null && [1, 25, 30].includes(c.etat) && c.etatsColis.every((x) => [1, 25, 30].includes(x)) && !(c.etat === 30 && c.colise === true) &&
      c.fulfillment === 'UNFULFILLED';
  },
  // T32 : aucune adresse écrite (numéro et type de voie) et aucune pièce lue dans le message ; mots non lus : faux.
  sans_adresse_ecrite: (_e, f) => motLu(f, 'adresse') === false && f.pieceNeutre !== true,
  // T59 : livraison Mondial Relay (CarrierCode MRE, docs/flux-livre-non-recu.md §5 ; Mondial Relay n'est plus une exception du livré non reçu depuis le 2026-11-30).
  mondial_relay: (e, f) => {
    const c = commandeLue(e, f);
    return c !== null && typeof c.carrierCode === 'string' && c.carrierCode.startsWith('MRE');
  },
  // T51 : pays de livraison de la table fermée des pays tiers (PAYS_LIVRAISON, réglage pays_tiers_douane) ; pays absent ou non listé : faux.
  pays_livraison_tiers: (e, f) => valeurDe('pays_livraison_ancre', e, f) !== null,
  // Aucun mot de paiement fait ni de montant (refus `paiement_ou_plainte` de vetosFaq, sans les autres refus de la FAQ). Depuis les signalements
  // (2026-11-24), la plainte, le litige et la menace sont lus par le refus `plainte`, que cette condition ne lit pas : ils ne ferment plus la fiche.
  sans_paiement_ni_plainte: (_e, f) => Array.isArray(f.vetosTexte) && !f.vetosTexte.includes('paiement_ou_plainte'),
  // T33, T76 : aucun mot de douane ni d'express.
  sans_douane_ni_express: (_e, f) => motLu(f, 'douane') === false && motLu(f, 'express') === false,
  // T51 : le message parle de douane.
  douane_ecrite: (_e, f) => motLu(f, 'douane') === true,
  // T36, T37 : le message parle de formation.
  formation_ecrite: (_e, f) => motLu(f, 'formation') === true,
  // T37 : aucun mot de partenariat, de tarif professionnel ni de revente.
  sans_partenariat_ni_revente: (_e, f) => motLu(f, 'partenariat_revente') === false,
  // T33 : un des noms renseignés du pays livré est écrit (noms_reconnus_zone_livree).
  zone_livree_ecrite: (_e, f) => nomEcrit(f, 'noms_reconnus_zone_livree'),
  // T76 : un nom renseigné de la zone principale ou de ses îles est écrit.
  zone_ou_iles_ecrite: (_e, f) => nomEcrit(f, 'noms_reconnus_zone_principale') || nomEcrit(f, 'noms_reconnus_iles'),
  // T39 : une ligne de la commande porte un produit de gamme_video (titre du catalogue, comparé replié et entier).
  commande_porte_gamme_video: (e, f) => {
    const c = commandeLue(e, f);
    const titres = valeur(e, 'gamme_video');
    if (c === null || titres === null || !Array.isArray(c.lignes)) return false;
    const voulus = new Set(titres.map((t) => plier(t).trim()));
    return c.lignes.some((l) => typeof l === 'string' && voulus.has(plier(l).trim()));
  },
  // T69 remplace T70 une fois ses gammes renseignées (registre H10) : l'une ou l'autre, jamais les deux. Valeurs non posées : les deux faux.
  gammes_distribution_renseignees: (e) => valeur(e, 'gammes_distribution_ouvertes') !== null,
  // --- Moteur partout (2026-11-23) : code que la table aurait donné sans la garde levée ; n° cité introuvable (levée numero_introuvable). ---
  table_donne_T10: (_e, f) => f.codeTable === 'T10',
  table_donne_T11: (_e, f) => f.codeTable === 'T11',
  table_donne_T12: (_e, f) => f.codeTable === 'T12',
  table_donne_T13: (_e, f) => f.codeTable === 'T13',
  numero_cite_introuvable: (e, f) =>
    f.numeroIntrouvable === true && typeof f.numeroRetenu === 'string' && f.numeroFaible === false && e.commandes[f.numeroRetenu] === undefined,
  gammes_distribution_vides: (e) => e.contexte.valeursRenseignees !== undefined && e.contexte.valeursRenseignees !== null && valeur(e, 'gammes_distribution_ouvertes') === null,
  // --- Flux manquants, lot du 2026-11-23 : mots lus (core/route/lexiques.ts motsDeReprise), un mot absent des faits vaut faux (motLu null). ---
  guide_ecrit: (_e, f) => motLu(f, 'guide') === true,
  livraison_ecrite: (_e, f) => motLu(f, 'livraison') === true,
  sans_douane: (_e, f) => motLu(f, 'douane') === false,
  facture_ecrite: (_e, f) => motLu(f, 'facture') === true,
  facture_correction_ecrite: (_e, f) => motLu(f, 'facture_correction') === true,
  sans_facture_correction: (_e, f) => motLu(f, 'facture_correction') === false && motLu(f, 'tva_numero') === false,
  tva_numero_ecrit: (_e, f) => motLu(f, 'tva_numero') === true,
  tva_numero_absent: (_e, f) => motLu(f, 'tva_numero') === false,
  professionnel_ecrit: (_e, f) => motLu(f, 'professionnel') === true,
  partenariat_ecrit: (_e, f) => motLu(f, 'partenariat') === true,
  sans_distribution_revente: (_e, f) => motLu(f, 'distribution_revente') === false,
  // Cliente connue : une commande de l'expéditrice avant le message, historique lu (T95, partenaire en place).
  cliente_connue: (e, f) => f.commandeAvantMessage === true && e.historiqueLu !== false, // historique non lu : la commande « avant » est supposée (échec fermé), jamais une cliente connue
  produits_formation_ecrits: (_e, f) => motLu(f, 'produits_formation') === true,
  code_promo_ecrit: (_e, f) => motLu(f, 'code_promo') === true,
  code_refuse_ecrit: (_e, f) => motLu(f, 'code_refuse') === true,
  sans_code_refuse: (_e, f) => motLu(f, 'code_refuse') === false,
  frais_retour_ecrit: (_e, f) => motLu(f, 'frais_retour') === true,
  appel_demande: (_e, f) => motLu(f, 'appel') === true,
  // --- Questions produit (2026-11-23) : sujet lu (core/route/lexiques.ts SUJETS_PRODUIT), un code par fiche T120 à T127 ; T128 lit `formation_ecrite`.
  sujet_protocole: (_e, f) => motLu(f, 'sujet_protocole') === true,
  sujet_temps_pose: (_e, f) => motLu(f, 'sujet_temps_pose') === true,
  sujet_echec: (_e, f) => motLu(f, 'sujet_echec') === true,
  sujet_gamme: (_e, f) => motLu(f, 'sujet_gamme') === true,
  sujet_composition: (_e, f) => motLu(f, 'sujet_composition') === true,
  sujet_compatibilite: (_e, f) => motLu(f, 'sujet_compatibilite') === true,
  sujet_conservation: (_e, f) => motLu(f, 'sujet_conservation') === true,
  sujet_disponibilite: (_e, f) => motLu(f, 'sujet_disponibilite') === true,
  // Repli T15 : aucun sujet de question produit lu (mots absents des faits : faux, échec fermé comme les autres conditions de mots).
  // Signalements (2026-11-24) : type lu dans la partie écrite (core/route/lexiques.ts signalementLu), rendu en code dans FaitsReprise.motsLus.
  signalement_plainte: (_e, f) => motLu(f, 'signalement_plainte') === true,
  signalement_menace: (_e, f) => motLu(f, 'signalement_menace') === true,
  signalement_paiement_conteste: (_e, f) => motLu(f, 'signalement_paiement_conteste') === true,
  signalement_montant: (_e, f) => motLu(f, 'signalement_montant') === true,
  sans_sujet_produit: (_e, f) => Array.isArray(f.motsLus) && !f.motsLus.some((m) => SUJETS_PRODUIT.includes(m)),
  // --- Argent, annulation et retour (ouvarg, Simon, 2026-11-23 : « Tous ça ne doit pas rester fermé ») : faits relus par le code, jamais le texte. ---
  // Une demande d'argent écrite (lexique du remboursement : remboursement, avoir, bon d'achat, geste commercial, fautes et langues comprises), ou une
  // intention de rétractation, d'annulation ou de suivi d'un retour lue par A et B.
  demande_argent_ou_retour: (_e, f) => f.remboursement === true || INTENTIONS_ARGENT.includes(f.intention),
  // Commande de la voie 1 seule (core/route/sources.ts commandeVoie1) : relue, non annulée.
  commande_voie1: (e, f) => commandeVoie1(e, f) !== null,
  // Pas encore partie : états Futurlog 1, 25 ou 30 (tous les colis), aucune expédition Shopify (mêmes faits que l'action d'annulation, core/recours.ts).
  non_expediee: (e, f) => {
    const c = commandeVoie1(e, f);
    return c !== null && [1, 25, 30].includes(c.etat) && c.etatsColis.every((x) => [1, 25, 30].includes(x)) && c.fulfillment === 'UNFULFILLED';
  },
  // Partie, pas encore livrée : remise au transporteur, en route ou au point relais (40, 55, 60, 70), tous les colis.
  expediee_non_livree: (e, f) => {
    const c = commandeVoie1(e, f);
    return c !== null && [40, 55, 60, 70].includes(c.etat) && c.etatsColis.length > 0 && c.etatsColis.every((x) => [40, 55, 60, 70].includes(x));
  },
  // Livrée (90, tous les colis) au plus 14 jours avant le dernier message de l'unité. Date de livraison : Shopify deliveredAt, sinon la borne BASSE de nos
  // observations (jobs/entree.ts livraisonBornee : la livraison réelle est postérieure) : compter depuis elle surestime l'écart, donc « dans le délai »
  // n'est jamais affirmé à tort. Date absente ou illisible, livraison après le message : faux (la demande va à l'accusé T111, jamais « délai dépassé »).
  livree_dans_14_jours: (e, f) => {
    const c = commandeVoie1(e, f);
    if (c === null || c.etat !== 90 || c.etatsColis.length === 0 || !c.etatsColis.every((x) => x === 90) || typeof c.livreeLe !== 'string') return false;
    const livree = Date.parse(c.livreeLe);
    const message = Math.max(...e.messages.map((m) => Date.parse(m.recuLe)));
    return Number.isFinite(livree) && Number.isFinite(message) && message >= livree && message - livree <= DELAI_RETRACTATION_JOURS * 86_400_000;
  },
  // Aucun retour ni remboursement (commande ou article) déjà fait sur la commande.
  sans_retour_ni_remboursement: (e, f) => {
    const c = commandeVoie1(e, f);
    return c !== null && c.retourExistant === false && c.remboursement === false && c.articleRembourse === false;
  },
  // Commande entièrement remboursée : un remboursement lu ET le statut financier Shopify REFUNDED (un remboursement partiel, des frais seuls, n'y suffit pas).
  commande_remboursee: (e, f) => {
    const c = commandeVoie1(e, f);
    return c !== null && c.remboursement === true && c.statutFinancier === 'REFUNDED';
  },
  // REMB-DETAIL-1218 : date et montant du remboursement lisibles (T44) ; l'inverse garde T114, sans date ni montant.
  remboursement_detaille: (e, f) => valeurDe('date_remboursement_voie1', e, f) !== null && valeurDe('montant_rembourse_voie1', e, f) !== null,
  remboursement_sans_detail: (e, f) => rembourseeVoie1(e, f) !== null && !(valeurDe('date_remboursement_voie1', e, f) !== null && valeurDe('montant_rembourse_voie1', e, f) !== null),
  // Retour enregistré dans Shopify, aucun remboursement encore (commande ni article).
  retour_enregistre: (e, f) => {
    const c = commandeVoie1(e, f);
    return c !== null && c.retourExistant === true && c.remboursement === false && c.articleRembourse === false;
  },
  // Aucune famille de défaut, d'erreur de produit, de non-réception ni de santé, aucun sous-type : un produit abîmé ou faux suit ses flux (photos).
  sans_defaut_ni_erreur: (_e, f) => Array.isArray(f.familles) && !f.familles.some((x) => FAMILLES_RECLAMATION.includes(x)) && f.sousType === null,
};

// Faits de forme attendue (posés par le routeur) : sinon, aucune condition n'est évaluable.
const faitsLisibles = (f: FaitsReprise | undefined): f is FaitsReprise =>
  f !== undefined && f !== null && typeof f.exceptionOrigine === 'string' && typeof f.intention === 'string' && Array.isArray(f.familles) &&
  Array.isArray(f.signaux) && typeof f.numerosStricts === 'number' && typeof f.numerosNonAncres === 'number' && Array.isArray(f.vetosTexte);

export function conditionVraie(c: CodeCondition, e: Entree, f: FaitsReprise | undefined): boolean {
  const p = PREDICATS[c];
  if (p === undefined || !faitsLisibles(f) || e === undefined || e === null) return false;
  try {
    return p(e, f) === true;
  } catch {
    return false;
  }
}

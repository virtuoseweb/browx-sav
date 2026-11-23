// Conditions du catalogue du moteur (lot 3, tranche 2) : prédicats purs sur l'entrée du routeur et les faits de reprise (codes seulement, jamais le
// texte de la cliente). Une condition non évaluable (faits absents, valeur inattendue) vaut FAUX : la fiche n'est pas admissible. Seule exception,
// `historique_lu` : un historique absent vaut lu, comme dans le routeur (core/route.ts, clienteACommandeAvantLeMessage) ; le passage le pose toujours.
import type { CodeCondition } from './catalogue.ts';
import type { Entree, FaitsReprise } from './types.ts';
import { STATUTS_PAYES } from './statuts-financiers.ts';
import { valeurDe } from './sources.ts';
import { plier } from './texte.ts';

type Predicat = (e: Entree, f: FaitsReprise) => boolean;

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
  // T59 : état Futurlog 25 ou 30 (avant remise au transporteur), tous les colis, aucune expédition Shopify.
  commande_avant_remise: (e, f) => {
    const c = commandeLue(e, f);
    return c !== null && [25, 30].includes(c.etat) && c.etatsColis.every((x) => x === 25 || x === 30) && c.fulfillment === 'UNFULFILLED';
  },
  // T59 : livraison Mondial Relay (CarrierCode MRE, docs/flux-livre-non-recu.md §5 ; même préfixe que la branche livre_non_recu_mondial_relay).
  mondial_relay: (e, f) => {
    const c = commandeLue(e, f);
    return c !== null && typeof c.carrierCode === 'string' && c.carrierCode.startsWith('MRE');
  },
  // T51 : pays de livraison de la table fermée des pays tiers (PAYS_LIVRAISON, réglage pays_tiers_douane) ; pays absent ou non listé : faux.
  pays_livraison_tiers: (e, f) => valeurDe('pays_livraison_ancre', e, f) !== null,
  // Aucun mot de paiement fait, de montant ni de plainte (refus `paiement_ou_plainte` de vetosFaq, sans les autres refus de la FAQ).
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

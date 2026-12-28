// Lot 3, tranche 2 : validation du catalogue fermé du moteur (core/route/catalogue.ts) et de ses conditions (core/route/conditions.ts).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { describe, it } from 'node:test';
import { PROCESSUS_EQUIPE } from '../juge-concordance.ts';
import { DOSSIER_MODELES, fichierDuModele } from '../modeles.ts';
import { FORMAT_CODE_MODELE_BASE } from '../../store/schema.ts';
import { CODES_SIGNALEMENT } from '../signalement.ts';
import { CATALOGUE, CLE_MOTEUR, CODES_ARGENT, CODES_DEFAUT_DECISION, CONDITIONS, ETAPES_CONVERSATION, estCodeNouveauFiche, moteurOuvertDeValeur, SOURCES_VARIABLES } from './catalogue.ts';
import { conditionVraie, PREDICATS } from './conditions.ts';
import { NOEUDS } from './graphe.ts';
import { BROUILLONS_BROWX, INTENTIONS } from './types.ts';
import type { Entree, FaitsReprise } from './types.ts';

describe('catalogue du moteur : fiches fermées et cohérentes', () => {
  it('interrupteur : clé moteur_actif, seul « oui » ouvre', () => {
    assert.equal(CLE_MOTEUR, 'moteur_actif');
    assert.deepEqual([null, '', 'non', 'OUI', 'oui ', 'oui'].map(moteurOuvertDeValeur), [false, false, false, false, false, true]);
  });
  // Réécrit le 2026-11-22 (flux manquants) : l'ancienne liste fermée T15, T19 à T22 reçoit dix codes nouveaux du registre H10.
  // Réécrit le 2026-11-23 (moteur partout) : T10 à T13 (fiches de levée, clés de la table) et T23 (n° introuvable) s'ajoutent.
  it('T15 (lot V4), T19 à T22, les flux manquants (2026-11-22), puis le moteur partout (2026-11-23), codes uniques ; T19 déclaré mais inatteignable (il exige suivi_colis, jamais « sans flux »)', () => {
    assert.deepEqual(CATALOGUE.map((f) => f.code), ['T15', 'T19', 'T20', 'T21', 'T22', 'T33', 'T76', 'T36', 'T37', 'T39', 'T51', 'T59', 'T32', 'T69', 'T70', 'T71', 'T10', 'T11', 'T12', 'T13',
      // PRO-PARTENARIAT-1202 (2026-12-02, décision 33) : T31 sous la levée defaut_decision.
      'T31', 'T23',
      // Flux manquants (2026-11-23) : treize fiches de plus.
      'T86', 'T101', 'T91', 'T14', 'T92', 'T93', 'T94', 'T68', 'T95', 'T96', 'T98', 'T100', 'T99',
      // Argent, annulation et retour (ouvarg, 2026-11-23) : sept fiches de plus.
      'T110', 'T111', 'T112', 'T113', 'T114', 'T44', 'T115', 'T116', // T44 : REMB-DETAIL-1218
      // Signalements (2026-11-24) : quatre accusés de plus.
      'T140', 'T141', 'T142', 'T143',
      // Questions produit (2026-11-23) : neuf fiches de plus, à la place de l'attente T15.
      'T120', 'T121', 'T122', 'T123', 'T124', 'T125', 'T126', 'T127', 'T128']);
    // Fiches de levée : seulement sous leur levée, jamais une reprise sans levée ; les autres fiches, jamais après une levée.
    assert.deepEqual(CATALOGUE.filter((f) => f.levees !== undefined).map((f) => [f.code, [...f.levees!]]),
      // Ouvarg : T10 à T12 aussi sous la levée du recours `argent_conditionnel` (argent au conditionnel, jamais un réglage) ; recours-7 : et
      // `signal_transporteur` (signal evenement_transporteur levé pour le rejeu du recours seul).
      [['T10', ['veto_famille', 'argent_conditionnel', 'signal_transporteur']], ['T11', ['veto_famille', 'argent_conditionnel', 'signal_transporteur']], ['T12', ['veto_famille', 'argent_conditionnel', 'signal_transporteur']],
        ['T13', ['veto_famille', 'vocabulaire_t13']], ['T31', ['defaut_decision']], ['T23', ['numero_introuvable']]]);
    assert.equal(new Set(CATALOGUE.map((f) => f.code)).size, CATALOGUE.length);
    assert.equal(CATALOGUE.find((f) => f.code === 'T19')!.atteignable, false);
    assert.deepEqual(CATALOGUE.filter((f) => !f.atteignable).map((f) => f.code), ['T19']);
  });
  for (const f of CATALOGUE) {
    it(`${f.code} : fichier .md, code dans le CHECK de modeles_versions, listes fermées, clé de sortie d'un nœud du graphe`, () => {
      assert.ok(existsSync(new URL(fichierDuModele(f.code), DOSSIER_MODELES)), fichierDuModele(f.code));
      assert.match(f.code, new RegExp(FORMAT_CODE_MODELE_BASE));
      assert.ok(f.etapesEntree.length > 0 && f.etapesEntree.every((x) => (ETAPES_CONVERSATION as readonly string[]).includes(x)));
      assert.ok(f.intentions.length > 0 && f.intentions.every((x) => INTENTIONS.includes(x)));
      assert.ok(f.conditions.length > 0 && f.conditions.every((x) => (CONDITIONS as readonly string[]).includes(x)));
      // Ouvarg (2026-11-23) : veto remboursement commun, sauf les fiches de l'argent, qui exigent à la place une demande d'argent ou de retour lue.
      // Signalements (2026-11-24) : les accusés T140 à T143 répondent aussi à qui parle d'argent (montant cité, paiement contesté) : pas de veto remboursement.
      // PRO-PARTENARIAT-1202 : T31 (défaut, décision demandée) non plus : la demande de retour ou de remboursement est son déclencheur.
      assert.equal(f.conditions.includes('aucun_remboursement'), !CODES_ARGENT.includes(f.code) && !CODES_SIGNALEMENT.includes(f.code) && !CODES_DEFAUT_DECISION.includes(f.code), 'veto remboursement commun, hors fiches de l\'argent, accusés des signalements et défaut avec décision');
      assert.equal(f.conditions.includes('demande_argent_ou_retour'), CODES_ARGENT.includes(f.code));
      for (const [nom, source] of Object.entries(f.variables)) assert.ok(SOURCES_VARIABLES.includes(source), `${nom} sans source`);
      // Identité : ancrée et confirmée ; pour les fiches de l'argent, la voie 1 seule (registre H10), qui révèle le n° par sa propre source.
      if (f.porteNumeroLienOuPrenom || Object.keys(f.variables).some((v) => /numero|lien|prenom/.test(v)))
        assert.ok(CODES_ARGENT.includes(f.code) ? f.conditions.includes('commande_voie1') && f.variables.numero_commande === 'numero_commande_voie1'
          : f.conditions.includes('identite_confirmee') && f.conditions.includes('commande_ancree'));
      assert.deepEqual(f.operations, []);
      assert.ok(f.processusAttendu.length > 0 && f.processusAttendu.every((p) => (PROCESSUS_EQUIPE as readonly string[]).includes(p)));
      assert.ok(f.description.length > 10);
      const noeud = NOEUDS.find((n) => n.sorties.some((s) => s.route === f.routeChoisie && s.code === f.code && s.motif === f.motifChoisi && s.regle === f.regleChoisie));
      assert.ok(noeud !== undefined, `${f.code} : clé hors du graphe`);
      // Brouillons non validés par Brow.X : fermés par défaut (BROUILLONS_BROWX, double verrou avec la porte H8) ; T15 est un modèle ouvert du routeur.
      // Codes nouveaux (2026-11-22) : hors des brouillons, fermés autrement (route du jour toujours exception, core/moteur.ts, prouvé dans core/moteur-flux-manquants.test.ts).
      // Moteur partout (2026-11-23) : T10 à T13 de levée sont des modèles du routeur (jamais des brouillons), route du jour exception (core/moteur.ts).
      assert.equal(BROUILLONS_BROWX.includes(f.code as never), f.code !== 'T15' && !estCodeNouveauFiche(f.code) && f.levees === undefined);
    });
  }
});

const ENTREE = {
  expediteur: { adresseBrowX: false, authentifie: true, replyToDifferent: false, nomAffichage: null },
  fil: { etat: 'NOUVEAU', messagesSortants: 0, modeleDejaEnvoye: null },
} as unknown as Entree;
const FAITS: FaitsReprise = {
  exceptionOrigine: 'intention_autre_sav_sans_flux', intention: 'autre_sav', numeroRetenu: null, numeroFaible: false, numerosStricts: 0, numerosNonAncres: 0,
  familles: [], signaux: [], sousType: null, citationPresente: false, objetDeReponse: false, commandeAvantMessage: false, remboursement: false,
  identiteConfirmee: null, vetosTexte: [], paysTiersListe: false,
};

// Commande #15432 lue, relue, livrée, voie 1 (flux manquants) ; `p` la modifie.
const ANCRE: Partial<FaitsReprise> = { numeroRetenu: '#15432', identiteConfirmee: true };
const cmd = (p: Record<string, unknown> = {}, ctx: Record<string, unknown> = {}) => (e: Entree): Entree => ({
  ...e, contexte: { ...(e as { contexte?: object }).contexte, ...ctx },
  commandes: { '#15432': { etatRelu: true, annulee: false, emailIdentique: true, etat: 90, etatsColis: [90], fulfillment: 'FULFILLED', carrierCode: 'MRE_STD', pays: 'CH', lignes: ['Brow.X Pro - Gamme fictive'], ...p } },
}) as unknown as Entree;
const ctx = (valeurs: Record<string, string[]> | undefined) => (e: Entree): Entree => ({ ...e, contexte: { valeursRenseignees: valeurs } }) as unknown as Entree;
// Ouvarg : commande #15432 livrée le `livreeLe`, message de l'unité reçu le `recu` (null : date de livraison non lue).
const livre = (livreeLe: string | null, recu: string) => (e: Entree): Entree =>
  cmd({ livreeLe })({ ...e, messages: [{ texte: 'x', recuLe: recu }] } as unknown as Entree);
// Commande #15432 de l'entrée avec un statut financier lu (undefined : non lu).
const payee = (statut: string | null | undefined) => (e: Entree): Entree =>
  ({ ...e, commandes: { '#15432': statut === undefined ? {} : { statutFinancier: statut } } }) as unknown as Entree;

describe('conditions : vrai, faux, non évaluable (faux)', () => {
  const vrais: Record<string, [Partial<FaitsReprise>, ((e: Entree) => Entree) | null]> = {
    aucun_numero: [{}, null], aucune_famille: [{}, null], aucun_signal: [{}, null], sans_sous_type: [{}, null], expediteur_authentifie: [{}, null],
    sans_reply_to_different: [{}, null], sans_citation: [{}, null], premier_message: [{}, null], aucune_commande_avant_message: [{}, null],
    historique_lu: [{}, null], aucun_remboursement: [{}, null], identite_confirmee: [{ identiteConfirmee: true }, null],
    commande_ancree: [{ numeroRetenu: '#15432' }, null], aucun_veto_texte: [{}, null], pays_tiers_liste: [{ paysTiersListe: true }, null],
    commande_payee: [{ numeroRetenu: '#15432', identiteConfirmee: true }, payee('PAID')],
    identite_voie1: [ANCRE, cmd()], aucun_signal_hors_verifications: [{ signaux: ['verifications_deja_faites'] }, null], commande_livree: [ANCRE, cmd()], commande_avant_remise: [ANCRE, cmd({ etat: 30, etatsColis: [30], colise: true, fulfillment: 'UNFULFILLED' })],
    avant_colisage: [ANCRE, cmd({ etat: 25, etatsColis: [25], colise: false, fulfillment: 'UNFULFILLED' })], sans_adresse_ecrite: [{ motsLus: [] }, null],
    mondial_relay: [ANCRE, cmd()], pays_livraison_tiers: [ANCRE, cmd()], sans_paiement_ni_plainte: [{ vetosTexte: ['chiffre'] }, null],
    sans_douane_ni_express: [{ motsLus: ['formation'] }, null], douane_ecrite: [{ motsLus: ['douane'] }, null], formation_ecrite: [{ motsLus: ['formation'] }, null],
    sans_partenariat_ni_revente: [{ motsLus: [] }, null], zone_livree_ecrite: [{ nomsRenseignesEcrits: ['noms_reconnus_zone_livree'] }, null],
    zone_ou_iles_ecrite: [{ nomsRenseignesEcrits: ['noms_reconnus_iles'] }, null],
    commande_porte_gamme_video: [ANCRE, cmd({}, { valeursRenseignees: { gamme_video: ['brow.x pro - GAMME fictive'] } })],
    gammes_distribution_renseignees: [{}, ctx({ gammes_distribution_ouvertes: ['Gamme A'] })], gammes_distribution_vides: [{}, ctx({})],
    table_donne_T10: [{ codeTable: 'T10' }, null], table_donne_T11: [{ codeTable: 'T11' }, null], table_donne_T12: [{ codeTable: 'T12' }, null],
    table_donne_T13: [{ codeTable: 'T13' }, null],
    numero_cite_introuvable: [{ numeroRetenu: '#15499', numeroIntrouvable: true }, (e) => ({ ...e, commandes: {} }) as unknown as Entree],
    // Flux manquants (2026-11-23) : un mot lu (core/route/lexiques.ts motsDeReprise) ; absent ou non lu : faux.
    guide_ecrit: [{ motsLus: ['guide'] }, null],
    livraison_ecrite: [{ motsLus: ['livraison'] }, null],
    facture_ecrite: [{ motsLus: ['facture'] }, null],
    facture_correction_ecrite: [{ motsLus: ['facture_correction'] }, null],
    tva_numero_ecrit: [{ motsLus: ['tva_numero'] }, null],
    professionnel_ecrit: [{ motsLus: ['professionnel'] }, null],
    partenariat_ecrit: [{ motsLus: ['partenariat'] }, null],
    produits_formation_ecrits: [{ motsLus: ['produits_formation'] }, null],
    code_promo_ecrit: [{ motsLus: ['code_promo'] }, null],
    code_refuse_ecrit: [{ motsLus: ['code_refuse'] }, null],
    frais_retour_ecrit: [{ motsLus: ['frais_retour'] }, null],
    appel_demande: [{ motsLus: ['appel'] }, null],
    // Questions produit (2026-11-23) : sujet lu ; repli T15 quand aucun sujet (la formation compte comme sujet : T128).
    sujet_protocole: [{ motsLus: ['sujet_protocole'] }, null],
    sujet_temps_pose: [{ motsLus: ['sujet_temps_pose'] }, null],
    sujet_echec: [{ motsLus: ['sujet_echec'] }, null],
    sujet_gamme: [{ motsLus: ['sujet_gamme'] }, null],
    sujet_composition: [{ motsLus: ['sujet_composition'] }, null],
    sujet_compatibilite: [{ motsLus: ['sujet_compatibilite'] }, null],
    sujet_conservation: [{ motsLus: ['sujet_conservation'] }, null],
    sujet_disponibilite: [{ motsLus: ['sujet_disponibilite'] }, null],
    sans_sujet_produit: [{ motsLus: ['appel', 'guide'] }, null],
    signalement_plainte: [{ motsLus: ['signalement_plainte'] }, null],
    signalement_menace: [{ motsLus: ['signalement_menace'] }, null],
    signalement_paiement_conteste: [{ motsLus: ['signalement_paiement_conteste'] }, null],
    signalement_montant: [{ motsLus: ['signalement_montant'] }, null],
    sans_douane: [{ motsLus: ['formation'] }, null],
    tva_numero_absent: [{ motsLus: ['formation'] }, null],
    sans_distribution_revente: [{ motsLus: ['formation'] }, null],
    sans_code_refuse: [{ motsLus: ['formation'] }, null],
    sans_facture_correction: [{ motsLus: ['facture'] }, null], cliente_connue: [{ commandeAvantMessage: true }, null],
    // Ouvarg (2026-11-23) : commande de la voie 1 (identité confirmée ou pas encore lue, jamais infirmée), faits de la commande relus.
    demande_argent_ou_retour: [{ remboursement: true }, null],
    commande_voie1: [{ ...ANCRE, identiteConfirmee: null }, cmd()],
    non_expediee: [ANCRE, cmd({ etat: 25, etatsColis: [], fulfillment: 'UNFULFILLED' })],
    expediee_non_livree: [ANCRE, cmd({ etat: 60, etatsColis: [55, 60] })],
    livree_dans_14_jours: [ANCRE, livre('2026-10-27T09:00:00+01:00', '2026-11-10T09:00:00+01:00')],
    sans_retour_ni_remboursement: [ANCRE, cmd({ retourExistant: false, remboursement: false, articleRembourse: false })],
    commande_remboursee: [ANCRE, cmd({ retourExistant: true, remboursement: true, articleRembourse: false, statutFinancier: 'REFUNDED' })],
    remboursement_detaille: [ANCRE, cmd({ remboursement: true, statutFinancier: 'REFUNDED', rembourseLe: '2026-11-03T10:00:00Z', montantRembourse: '12.90' })],
    remboursement_sans_detail: [ANCRE, cmd({ remboursement: true, statutFinancier: 'REFUNDED', rembourseLe: null, montantRembourse: '12.90' })],
    retour_enregistre: [ANCRE, cmd({ retourExistant: true, remboursement: false, articleRembourse: false })],
    sans_defaut_ni_erreur: [{ familles: ['annulMod'] }, null],
  };
  const faux: Record<string, [Partial<FaitsReprise>, ((e: Entree) => Entree) | null][]> = {
    aucun_numero: [[{ numeroRetenu: '#15432' }, null], [{ numeroFaible: true }, null], [{ numerosStricts: 1 }, null], [{ numerosNonAncres: 1 }, null]],
    aucune_famille: [[{ familles: ['sante'] }, null]],
    aucun_signal: [[{ signaux: ['autre_commande'] }, null]],
    sans_sous_type: [[{ sousType: 'colis_vide' }, null]],
    expediteur_authentifie: [[{}, (e) => ({ ...e, expediteur: { ...e.expediteur, authentifie: false } })]],
    sans_reply_to_different: [[{}, (e) => ({ ...e, expediteur: { ...e.expediteur, replyToDifferent: true } })]],
    sans_citation: [[{ citationPresente: true }, null]],
    premier_message: [[{ objetDeReponse: true }, null], [{}, (e) => ({ ...e, fil: { ...e.fil, messagesSortants: 1 } })], [{}, (e) => ({ ...e, fil: { ...e.fil, etat: 'AUTO' } })], [{}, (e) => ({ ...e, fil: { ...e.fil, modeleDejaEnvoye: 'T21' } })]],
    aucune_commande_avant_message: [[{ commandeAvantMessage: true }, null]],
    historique_lu: [[{}, (e) => ({ ...e, historiqueLu: false })]],
    aucun_remboursement: [[{ remboursement: true }, null]],
    identite_confirmee: [[{ identiteConfirmee: false }, null], [{ identiteConfirmee: null }, null]],
    commande_ancree: [[{ numeroRetenu: null }, null], [{ numeroRetenu: '#15432', numeroFaible: true }, null]],
    aucun_veto_texte: [[{ vetosTexte: ['chiffre'] }, null], [{ vetosTexte: undefined as unknown as string[] }, null]],
    pays_tiers_liste: [[{ paysTiersListe: false }, null], [{ paysTiersListe: undefined as unknown as boolean }, null]],
    // Lot D : autorisée, en attente, annulée avant encaissement ou non lue : faux ; payée mais commande non ancrée ou identité non confirmée : faux.
    commande_payee: [
      [{ numeroRetenu: '#15432', identiteConfirmee: true }, payee('PENDING')], [{ numeroRetenu: '#15432', identiteConfirmee: true }, payee('VOIDED')],
      [{ numeroRetenu: '#15432', identiteConfirmee: true }, payee(null)], [{ numeroRetenu: '#15432', identiteConfirmee: true }, payee(undefined)],
      [{ numeroRetenu: '#15432', identiteConfirmee: false }, payee('PAID')], [{ numeroRetenu: '#15432', numeroFaible: true, identiteConfirmee: true }, payee('PAID')],
      [{ numeroRetenu: '#15499', identiteConfirmee: true }, payee('PAID')],
    ],
    // Flux manquants (2026-11-22) : commande non ancrée, identité non confirmée, non relue ou annulée : faux pour toute condition de commande.
    identite_voie1: [[ANCRE, cmd({ emailIdentique: false })], [{ ...ANCRE, identiteConfirmee: false }, cmd()], [{ ...ANCRE, numeroFaible: true }, cmd()],
      [ANCRE, (e) => cmd()({ ...e, expediteur: { ...e.expediteur, replyToDifferent: true } })], [ANCRE, (e) => cmd()({ ...e, expediteur: { ...e.expediteur, authentifie: false } })]],
    aucun_signal_hors_verifications: [[{ signaux: ['verifications_deja_faites', 'autre_commande'] }, null], [{ signaux: undefined as unknown as string[] }, null]],
    commande_livree: [[ANCRE, cmd({ etat: 70, etatsColis: [70] })], [ANCRE, cmd({ etatsColis: [90, 60] })], [ANCRE, cmd({ etatRelu: false })], [ANCRE, cmd({ annulee: true })]],
    commande_avant_remise: [[ANCRE, cmd({ etat: 40, etatsColis: [40], fulfillment: 'UNFULFILLED' })], [ANCRE, cmd({ etat: 25, etatsColis: [25], fulfillment: 'FULFILLED' })],
      [ANCRE, cmd({ etat: 1, etatsColis: [], fulfillment: 'UNFULFILLED' })], [ANCRE, cmd({ etat: 25, etatsColis: [25, 40], fulfillment: 'UNFULFILLED' })],
      [ANCRE, cmd({ etat: 25, etatsColis: [25], colise: true, fulfillment: 'UNFULFILLED' })], [ANCRE, cmd({ etat: 30, etatsColis: [30], colise: false, fulfillment: 'UNFULFILLED' })]],
    avant_colisage: [[ANCRE, cmd({ etat: 30, etatsColis: [30], colise: true, fulfillment: 'UNFULFILLED' })], [ANCRE, cmd({ etat: 40, etatsColis: [40], fulfillment: 'UNFULFILLED' })],
      [ANCRE, cmd({ etat: 25, etatsColis: [25], fulfillment: 'FULFILLED' })], [ANCRE, cmd({ etat: 25, etatsColis: [25, 40], fulfillment: 'UNFULFILLED' })]],
    sans_adresse_ecrite: [[{ motsLus: ['adresse'] }, null], [{ motsLus: [], pieceNeutre: true }, null], [{ motsLus: undefined as unknown as string[] }, null]],
    mondial_relay: [[ANCRE, cmd({ carrierCode: 'CHR_STD' })], [ANCRE, cmd({ carrierCode: null })], [{ ...ANCRE, identiteConfirmee: null }, cmd()]],
    pays_livraison_tiers: [[ANCRE, cmd({ pays: 'FR' })], [ANCRE, cmd({ pays: null })], [ANCRE, cmd({ pays: undefined })]],
    sans_paiement_ni_plainte: [[{ vetosTexte: ['paiement_ou_plainte'] }, null], [{ vetosTexte: undefined as unknown as string[] }, null]],
    sans_douane_ni_express: [[{ motsLus: ['douane'] }, null], [{ motsLus: ['express'] }, null], [{ motsLus: undefined }, null]],
    douane_ecrite: [[{ motsLus: [] }, null], [{ motsLus: undefined }, null]],
    formation_ecrite: [[{ motsLus: ['douane'] }, null], [{ motsLus: undefined }, null]],
    sans_partenariat_ni_revente: [[{ motsLus: ['partenariat_revente'] }, null], [{ motsLus: undefined }, null]],
    zone_livree_ecrite: [[{ nomsRenseignesEcrits: ['noms_reconnus_iles'] }, null], [{ nomsRenseignesEcrits: undefined }, null]],
    zone_ou_iles_ecrite: [[{ nomsRenseignesEcrits: ['noms_reconnus_zone_livree'] }, null], [{ nomsRenseignesEcrits: [] }, null]],
    commande_porte_gamme_video: [[ANCRE, cmd()], [ANCRE, cmd({}, { valeursRenseignees: { gamme_video: ['Autre produit'] } })],
      [ANCRE, cmd({ lignes: null }, { valeursRenseignees: { gamme_video: ['Brow.X Pro - Gamme fictive'] } })],
      [ANCRE, cmd({ lignes: ['Brow.X Pro - Gamme fictive XL'] }, { valeursRenseignees: { gamme_video: ['Brow.X Pro - Gamme fictive'] } })],
      [ANCRE, cmd({}, { valeursRenseignees: { gamme_video: [] } })], [{ ...ANCRE, identiteConfirmee: false }, cmd({}, { valeursRenseignees: { gamme_video: ['Brow.X Pro - Gamme fictive'] } })]],
    gammes_distribution_renseignees: [[{}, ctx({})], [{}, ctx(undefined)], [{}, ctx({ gammes_distribution_ouvertes: [' '] })]],
    gammes_distribution_vides: [[{}, ctx({ gammes_distribution_ouvertes: ['Gamme A'] })], [{}, ctx(undefined)]],
    table_donne_T10: [[{ codeTable: 'T11' }, null], [{ codeTable: null }, null], [{}, null]],
    table_donne_T11: [[{ codeTable: 'T10' }, null], [{}, null]],
    table_donne_T12: [[{ codeTable: 'T11' }, null], [{}, null]],
    table_donne_T13: [[{ codeTable: 'T12' }, null], [{}, null]],
    // Faux : fait absent, n° faible, n° absent, ou commande lue pour ce n° (le fait ne suffit pas : la commande est relue dans l'entrée).
    numero_cite_introuvable: [[{ numeroRetenu: '#15499' }, (e) => ({ ...e, commandes: {} }) as unknown as Entree],
      [{ numeroRetenu: '#15499', numeroIntrouvable: true, numeroFaible: true }, (e) => ({ ...e, commandes: {} }) as unknown as Entree],
      [{ numeroRetenu: null, numeroIntrouvable: true }, (e) => ({ ...e, commandes: {} }) as unknown as Entree],
      [{ numeroRetenu: '#15432', numeroIntrouvable: true }, cmd()]],
    // Flux manquants (2026-11-23).
    guide_ecrit: [[{ motsLus: ['formation'] }, null], [{ motsLus: undefined }, null]],
    livraison_ecrite: [[{ motsLus: ['formation'] }, null], [{ motsLus: undefined }, null]],
    facture_ecrite: [[{ motsLus: ['formation'] }, null], [{ motsLus: undefined }, null]],
    facture_correction_ecrite: [[{ motsLus: ['formation'] }, null], [{ motsLus: undefined }, null]],
    tva_numero_ecrit: [[{ motsLus: ['formation'] }, null], [{ motsLus: undefined }, null]],
    professionnel_ecrit: [[{ motsLus: ['formation'] }, null], [{ motsLus: undefined }, null]],
    partenariat_ecrit: [[{ motsLus: ['formation'] }, null], [{ motsLus: undefined }, null]],
    produits_formation_ecrits: [[{ motsLus: ['formation'] }, null], [{ motsLus: undefined }, null]],
    code_promo_ecrit: [[{ motsLus: ['formation'] }, null], [{ motsLus: undefined }, null]],
    code_refuse_ecrit: [[{ motsLus: ['formation'] }, null], [{ motsLus: undefined }, null]],
    frais_retour_ecrit: [[{ motsLus: ['formation'] }, null], [{ motsLus: undefined }, null]],
    appel_demande: [[{ motsLus: ['formation'] }, null], [{ motsLus: undefined }, null]],
    // Questions produit (2026-11-23) : un autre sujet ne vaut pas celui de la fiche.
    sujet_protocole: [[{ motsLus: ['sujet_temps_pose', 'formation'] }, null], [{ motsLus: undefined }, null]],
    sujet_temps_pose: [[{ motsLus: ['sujet_echec', 'formation'] }, null], [{ motsLus: undefined }, null]],
    sujet_echec: [[{ motsLus: ['sujet_gamme', 'formation'] }, null], [{ motsLus: undefined }, null]],
    sujet_gamme: [[{ motsLus: ['sujet_composition', 'formation'] }, null], [{ motsLus: undefined }, null]],
    sujet_composition: [[{ motsLus: ['sujet_compatibilite', 'formation'] }, null], [{ motsLus: undefined }, null]],
    sujet_compatibilite: [[{ motsLus: ['sujet_conservation', 'formation'] }, null], [{ motsLus: undefined }, null]],
    sujet_conservation: [[{ motsLus: ['sujet_disponibilite', 'formation'] }, null], [{ motsLus: undefined }, null]],
    sujet_disponibilite: [[{ motsLus: ['sujet_protocole', 'formation'] }, null], [{ motsLus: undefined }, null]],
    sans_sujet_produit: [[{ motsLus: ['appel', 'sujet_temps_pose'] }, null], [{ motsLus: ['formation'] }, null], [{ motsLus: undefined }, null]],
    signalement_plainte: [[{ motsLus: ['signalement_menace'] }, null], [{ motsLus: [] }, null], [{ motsLus: undefined }, null]],
    signalement_menace: [[{ motsLus: ['signalement_plainte'] }, null], [{ motsLus: [] }, null], [{ motsLus: undefined }, null]],
    signalement_paiement_conteste: [[{ motsLus: ['signalement_montant'] }, null], [{ motsLus: [] }, null], [{ motsLus: undefined }, null]],
    signalement_montant: [[{ motsLus: ['signalement_paiement_conteste'] }, null], [{ motsLus: [] }, null], [{ motsLus: undefined }, null]],
    sans_douane: [[{ motsLus: ['douane'] }, null], [{ motsLus: undefined }, null]],
    tva_numero_absent: [[{ motsLus: ['tva_numero'] }, null], [{ motsLus: undefined }, null]],
    sans_distribution_revente: [[{ motsLus: ['distribution_revente'] }, null], [{ motsLus: undefined }, null]],
    sans_code_refuse: [[{ motsLus: ['code_refuse'] }, null], [{ motsLus: undefined }, null]],
    sans_facture_correction: [[{ motsLus: ['facture', 'facture_correction'] }, null], [{ motsLus: ['facture', 'tva_numero'] }, null], [{ motsLus: undefined }, null]],
    // Cliente connue : une commande avant le message ET l'historique lu ; non lu, la commande « avant » est supposée (échec fermé) : jamais connue.
    cliente_connue: [[{ commandeAvantMessage: false }, null], [{ commandeAvantMessage: true }, (e) => ({ ...e, historiqueLu: false }) as unknown as Entree]],
    // Ouvarg : suivi pur sans argent ; identité infirmée, autre voie, annulée, non relue ; bornes de chaque état ; 14 jours et un jour de plus.
    demande_argent_ou_retour: [[{ remboursement: false, intention: 'suivi_colis' }, null], [{ remboursement: false }, null]],
    commande_voie1: [[{ ...ANCRE, identiteConfirmee: false }, cmd()], [ANCRE, cmd({ emailIdentique: false })], [ANCRE, cmd({ annulee: true })], [ANCRE, cmd({ etatRelu: false })],
      [{ ...ANCRE, numeroFaible: true }, cmd()], [ANCRE, (e) => cmd()({ ...e, expediteur: { ...e.expediteur, replyToDifferent: true } })]],
    non_expediee: [[ANCRE, cmd({ etat: 25, etatsColis: [], fulfillment: 'FULFILLED' })], [ANCRE, cmd({ etat: 30, etatsColis: [30, 40], fulfillment: 'UNFULFILLED' })], [ANCRE, cmd({ etat: 40, etatsColis: [40], fulfillment: 'UNFULFILLED' })]],
    expediee_non_livree: [[ANCRE, cmd()], [ANCRE, cmd({ etat: 60, etatsColis: [60, 90] })], [ANCRE, cmd({ etat: 30, etatsColis: [30] })], [ANCRE, cmd({ etat: 60, etatsColis: [] })]],
    livree_dans_14_jours: [[ANCRE, livre('2026-10-26T08:59:00+01:00', '2026-11-10T09:00:00+01:00')], [ANCRE, livre(null, '2026-11-10T09:00:00+01:00')],
      [ANCRE, livre('2026-11-11T09:00:00+01:00', '2026-11-10T09:00:00+01:00')], [ANCRE, livre('illisible', '2026-11-10T09:00:00+01:00')],
      [ANCRE, (e) => cmd({ etat: 70, etatsColis: [70], livreeLe: '2026-11-01T09:00:00+01:00' })({ ...e, messages: [{ texte: 'x', recuLe: '2026-11-10T09:00:00+01:00' }] } as unknown as Entree)]],
    sans_retour_ni_remboursement: [[ANCRE, cmd({ retourExistant: true, remboursement: false, articleRembourse: false })], [ANCRE, cmd({ retourExistant: false, remboursement: true, articleRembourse: false })],
      [ANCRE, cmd({ retourExistant: false, remboursement: false, articleRembourse: true })]],
    commande_remboursee: [[ANCRE, cmd({ remboursement: true, statutFinancier: 'PARTIALLY_REFUNDED' })], [ANCRE, cmd({ remboursement: false, statutFinancier: 'REFUNDED' })]],
    remboursement_detaille: [[ANCRE, cmd({ remboursement: true, statutFinancier: 'PARTIALLY_REFUNDED', rembourseLe: '2026-11-03T10:00:00Z', montantRembourse: '12.90' })],
      [ANCRE, cmd({ remboursement: true, statutFinancier: 'REFUNDED', rembourseLe: '2026-11-03T10:00:00Z', montantRembourse: null })],
      [ANCRE, cmd({ remboursement: true, statutFinancier: 'REFUNDED', rembourseLe: '2026-11-03T10:00:00Z', montantRembourse: '12.90', emailIdentique: false })]],
    remboursement_sans_detail: [[ANCRE, cmd({ remboursement: true, statutFinancier: 'REFUNDED', rembourseLe: '2026-11-03T10:00:00Z', montantRembourse: '12.90' })]],
    retour_enregistre: [[ANCRE, cmd({ retourExistant: true, remboursement: true, articleRembourse: false })], [ANCRE, cmd({ retourExistant: false, remboursement: false, articleRembourse: false })],
      [ANCRE, cmd({ retourExistant: true, remboursement: false, articleRembourse: true })]],
    sans_defaut_ni_erreur: [[{ familles: ['defaut'] }, null], [{ familles: ['livreNonRecu'] }, null], [{ familles: ['envoiErrone'] }, null], [{ sousType: 'colis_vide' }, null]],
  };
  it('chaque condition du catalogue a un prédicat, un cas vrai et au moins un cas faux', () => {
    assert.deepEqual(Object.keys(PREDICATS).sort(), [...CONDITIONS].sort());
    assert.deepEqual(Object.keys(vrais).sort(), [...CONDITIONS].sort());
    assert.deepEqual(Object.keys(faux).sort(), [...CONDITIONS].sort());
  });
  for (const c of CONDITIONS) {
    it(`${c}`, () => {
      const [f, m] = vrais[c]!;
      assert.equal(conditionVraie(c, m ? m(ENTREE) : ENTREE, { ...FAITS, ...f }), true, 'vrai');
      for (const [ff, mm] of faux[c]!) assert.equal(conditionVraie(c, mm ? mm(ENTREE) : ENTREE, { ...FAITS, ...ff }), false, `faux ${JSON.stringify(ff)}`);
      // Non évaluable : aucun fait, ou faits mal formés.
      assert.equal(conditionVraie(c, ENTREE, undefined), false);
      assert.equal(conditionVraie(c, {} as Entree, {} as FaitsReprise), false, 'faits vides');
    });
  }
});

describe('catalogue H10 : chaque modèle du registre est une fiche admissible ou nommée avec ce qui lui manque', () => {
  // Réécrit le 2026-11-22 (flux manquants) : dix modèles de plus au CATALOGUE (T33, T36, T37, T39, T51, T59, T69, T70, T71, T76), 57 non admissibles.
  it('73 modèles : T15, T19 à T22 et les dix des flux manquants au CATALOGUE, les 59 autres non admissibles, chacun avec au moins le manque de conditions ; aucun en double', async () => {
    const { MODELES_CATALOGUE } = await import('../catalogue-modeles.ts');
    const { FICHES_NON_ADMISSIBLES, MANQUE_CONDITIONS } = await import('./catalogue.ts');
    const admis = new Set<string>(CATALOGUE.map((f) => f.code));
    const non = new Map(FICHES_NON_ADMISSIBLES.map((f) => [f.code, f.manques]));
    // T23 au CATALOGUE depuis le 2026-11-23 (moteur partout) ; flux manquants (2026-11-23) : T14 et T68 y entrent, les onze codes nouveaux aussi.
    // SUIVI-LIVRE-1126 (2026-11-26) : T150, code du routeur sans fiche du moteur, non admissible (55).
    // NEGO-1201 (2026-12-01) : T160 à T165, codes du routeur sans fiche du moteur, non admissibles (61).
    // FACTURE-1201 (2026-12-01) : T170, code du routeur sans fiche du moteur, non admissible (62).
    // PRO-PARTENARIAT-1202 (2026-12-02) : T31 entre au CATALOGUE (levée defaut_decision), non admissible de moins (61).
    // MODELES-MANQUANTS-1202 (2026-12-02) : T180 à T182, codes du routeur sans fiche du moteur, non admissibles (64).
    // F9-TICKET-RETOUR-1202 (2026-12-02) : F9, ticket de retour du colis (comme F6 et F7), non admissible (65).
    // ARTICLE-MANQUANT-SANS-NUMERO-1202 (2026-12-02) : T183, code du routeur sans fiche du moteur, non admissible (66).
    // SUIVI-SANS-LIEN-1202 (2026-12-02) : T184 à T187, codes du routeur sans fiche du moteur, non admissibles (70).
    // COLISE-1216 (2026-12-16) : T32 entre au CATALOGUE (adresse demandée avant le colisage), non admissible de moins (69).
    // REMB-DETAIL-1218 (2026-12-18) : T44 entre au CATALOGUE (date et montant du remboursement lus), non admissible de moins (68).
    // REPONSES-TYPES-1223 (2026-12-23) : T190 à T194, réponses types sans fiche du moteur, non admissibles (73).
    // REPONSES-GESTES-1225 (2026-12-25) : T196 à T199, réponses types d'une action faite par une personne, non admissibles (77).
    // PRODUIT-MANQUANT-1228 (2026-12-28) : T200, envoyé par le service à la place de T4, jamais choisi par le moteur (78).
    assert.equal(FICHES_NON_ADMISSIBLES.length, 78);
    for (const m of MODELES_CATALOGUE) {
      assert.ok(admis.has(m.code) !== non.has(m.code), m.code);
      if (non.has(m.code)) assert.ok(non.get(m.code)!.includes(MANQUE_CONDITIONS), m.code);
    }
    // Une variable sans source est nommée (montant, n° de renvoi…) ; F6 et F7 : opération hors du moteur.
    const t = (nom: string) => non.get(MODELES_CATALOGUE.find((m) => m.nomRegistre === nom)!.code)!;
    assert.ok(t('PRODUIT_ENDOMMAGE_REMBOURSE').some((x) => x.includes('montant_rembourse')));
    assert.ok(non.get('F6')!.some((x) => x.startsWith('opération Futurlog')));
    assert.ok(t('RELANCE_PIECES').some((x) => x.includes('rang 2')));
    // LIVRAISON_ZONE_OUI (T33) est au CATALOGUE depuis le 2026-11-22 (prédicat zone_livree_ecrite) ; une valeur de condition sans prédicat reste nommée.
    assert.ok(admis.has('T33'));
    assert.ok(t('CONSEIL_PADS_COURBURE').some((x) => x.includes('produit_pads_coquillage')));
    // Décision V-T85 (lot V, 2026-11-19) : une réponse retirée n'entre jamais au CATALOGUE du moteur, et son retrait est nommé dans ses manques.
    const { REPONSES_RETIREES } = await import('../valeurs.ts');
    assert.deepEqual(Object.keys(REPONSES_RETIREES), ['T85']);
    for (const c of Object.keys(REPONSES_RETIREES)) {
      assert.ok(!admis.has(c), c);
      assert.ok(non.get(c)!.some((x) => x.startsWith('retirée du choix du moteur')), c);
    }
    // Tranche 3b : prénom, n° de commande, n° sans « # » et lien de suivi ont une source ; pays de livraison et titre de produit n'en ont pas (suites).
    const sansSource = (code: string) => (non.get(code) ?? []).find((x) => x.startsWith('variables sans source')) ?? '';
    for (const [code] of non) assert.doesNotMatch(sansSource(code), /\b(prenom|numero_commande|order_number|lien_suivi)\b/, code);
    // Lot D : le pays de livraison a une source (countryCodeV2 lu, table fermée) ; le titre d'un produit reconnu dans le message n'en a pas (tranche 6).
    assert.doesNotMatch(sansSource(MODELES_CATALOGUE.find((m) => m.nomRegistre === 'DOUANE_A_CHARGE_DESTINATAIRE')!.code), /pays_livraison/);
    assert.match(sansSource(MODELES_CATALOGUE.find((m) => m.nomRegistre === 'PRODUIT_INDISPONIBLE')!.code), /nom_produit/);
    assert.match(sansSource('F7'), /adresse_livraison/);
  });
});

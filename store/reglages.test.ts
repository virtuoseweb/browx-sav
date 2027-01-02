import { after, before, describe, it } from 'node:test';
import { CLES_ETIQUETTES } from '../core/etiquettes.ts';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { FLUX, ouvrir, requeteEcrireParametre } from './db.ts';
import type { Base } from './db.ts';
import { CLE_INTERRUPTEUR } from '../core/enquete.ts';
import { CLE_PROPOSITION as CLE_PROPOSITION_CORE } from '../core/proposition.ts';
import { CLE_MOTEUR as CLE_MOTEUR_ROUTEUR, moteurOuvertDeValeur } from '../core/route/catalogue.ts';
import { CLE_INTERRUPTEUR as CLE_SOUS_CATEGORIE_CODES } from '../core/sous-categorie-codes.ts';
import { enqueteActive } from './enquetes.ts';
import { lecturePiecesOuverte } from './modeles.ts';
import { CLE_LECTURE_PIECES as CLE_LECTURE_PIECES_ROUTEUR } from '../core/route/pieces.ts';
import type { Db } from './db.ts';
import {
  CLES_REGLABLES, CLE_JUGE, CLE_LEVEE_MANUEL, CLE_MOTEUR, CLE_PROPOSITION, CLE_SOUS_CATEGORIE, MAX_DESTINATAIRES, destinatairesCanoniques, destinatairesDeLEquipe, CLE_RELANCE_FIL, MODES_LANCEMENT, MOTIF_VERIFICATIONS, RefusReglage, changerReglage, empreinteFil, journaliserLancement, journaliserLancementManuel,
  journaliserRelanceFil, leverBlocageManuel, noterIssueLancement, requeteJournal, requeteReglagesReglables,
  roleDe, brouillonsCanoniques, sensDuChangement, validerReglage, valeurEffective, CLE_FILS_REJOUES,
} from './reglages.ts';

// postgres() est paresseux : aucune socket ne s'ouvre sans requête. La transaction est jouée sur une base locale jetable, hors suite.
const db = drizzle({ client: postgres('postgres://x@127.0.0.1:1/x') });
// Base qui lève à tout appel : un refus doit tomber avant la base.
const sansBase = new Proxy({}, { get: () => () => { throw new Error('la base ne doit pas être touchée'); } }) as unknown as Db;

const refus = (code: string) => (e: unknown) => e instanceof RefusReglage && e.code === code;

describe('réglages de l\'application : clés et valeurs', () => {
  it('clés réglables : les sept simples (envoi_manuel_actif L6, alertes_destinataires et mode_cron L13), puis mode et disjoncteur de chaque flux (precision compris)', () => {
    assert.deepEqual(CLES_REGLABLES, [
      'interrupteur_arret', 'envoi_actif', 'envoi_manuel_actif', 'alertes_actives', 'alertes_destinataires', 'plafond_envois_passage', 'mode_cron',
      ...FLUX.map((f) => `mode_${f}`), ...FLUX.map((f) => `disjoncteur_${f}`),
      'agent_actif', 'agent_modele', 'agent_questions_jour', 'agent_jetons_jour', 'enquete_active', 'proposition_active', 'sous_categorie_active',
      'lecture_pieces_active', 'spam_remonte', CLE_FILS_REJOUES, 'moteur_actif', 'echeances_actives', 'relance_delai_jours_ouvres',
      // Lot L3 (conversation) : seconde échéance, issue sans réponse, puis les trois réglages à deux positions.
      'cloture_apres_relance_jours_ouvres', 'fin_attente_sans_reponse', 'relance_cliente', 'reponse_reclamation_en_cours', 'cloture_sur_remerciement',
      // Base de connaissance (lot K0, H12 c, d et f).
      'connaissance_fiches_actives', 'connaissance_recherche_active', 'connaissance_ombre_active', 'connaissance_boite_active', 'connaissance_recherches_par_execution', 'geste_reponse_base',
      // Relecture des sources des valeurs proposées (lot V, H12 a).
      'valeurs_relecture_active',
      // Juge de l'ombre (H12 e, lot J1).
      'juge_actif',
      // Écritures de H12 b (lot A) : une position par geste ; H13 : remboursement, plafonds, preuves du premier appel, disjoncteur des actions.
      'geste_annulation', 'geste_adresse', 'geste_renvoi', 'geste_tva', 'geste_retour', 'geste_remboursement',
      'gestes_max_par_jour', 'renvois_max_par_jour', 'renvois_valeur_max_jour_centimes', 'renvois_max_par_demandeur_90_jours', 'remboursement_auto_max_centimes',
      'remboursement_auto_max_jour_centimes', 'reponse_base_auto_max_jour',
      'preuve_ordercancel_sans_remboursement', 'preuve_ordercreate_jeton', 'preuve_refundcreate', 'preuve_orderupdate_tva', 'disjoncteur_gestes',
      // H13, fin : réexpédition après une perte (réglage d'argent) ; plafonds de la réponse tirée de la base (réglages visibles, défauts 5 et 30).
      'renvoi_apres_perte', 'reponse_base_max_par_passage', 'reponse_base_max_par_jour',
      // H13 : périmètre du remboursement par le service (réglage d'argent).
      'remboursement_perimetre',
      // Lot A2 : lecture des e-mails Futurlog (formules par statut, séparateur de l'historique), vides par défaut.
      // Lot V3a : phrases de constat lu (erreur reconnue, adresse modifiée), vides par défaut, juste avant le séparateur de l'historique.
      'formules_futurlog_recue', 'formules_futurlog_resolue', 'formules_futurlog_erreur_reconnue', 'formules_futurlog_adresse_modifiee', 'futurlog_separateur_historique',
      // Lot B : colis livré pendant une réclamation (`equipe` par défaut, `lever` réservé à l'administration).
      'suivi_reclamation_livre',
      // Lot R10b : manque prouvé par les lignes de Futurlog (réglage d'argent, coupé par défaut, administration dans les deux sens).
      'manque_prouve_par_lignes',
      // Lot V2 : renvoi sur manque prouvé par les lignes (T64), coupé par défaut, administration dans les deux sens.
      'renvoi_sur_manque_lignes',
      // Lot V3a : constat lu de Futurlog (renvoi préparé, adresse constatée), coupé par défaut, administration dans les deux sens.
      'constat_lu_futurlog',
      // Lot V4 : choix de l'IA envoyé seul (`ombre` par défaut, `envoi` : administration, panneau) et brouillons de la marque ouverts (ajouter : administration, panneau ; retirer : équipe).
      'moteur_envoi', 'brouillons_ouverts',
      // Relevé des tickets Futurlog au portail MyFuturLog (migration 0061), actif par défaut depuis le 2026-11-23 (seul « non » coupe), administration dans les deux sens.
      'portail_futurlog_actif',
      // Relances des réclamations Futurlog (décision de Brow.X du 2026-11-30) : interrupteur, délai, plafond ; administration dans les deux sens.
      'relance_futurlog_active', 'delai_relance_futurlog_jours', 'relance_futurlog_max',
      // Commandes payées non expédiées (COMMANDES-NON-EXPEDIEES-1219) : interrupteur (absent = coupé) et délai en jours ouvrés (1 à 10, défaut 2).
      'commandes_non_expediees_actives', 'commandes_non_expediees_jours',
      // Simon, 2026-11-22 : interrupteur marche/arrêt de chaque flux (écran des flux), suite sans validation après des pièces lues conformes, porte H8 réglable.
      ...FLUX.map((f) => `marche_${f}`), 'suite_pieces_sans_validation', 'validation_textes_requise',
      // Moteur partout (Simon, 2026-11-23) : levées de garde ouvertes au moteur (absent = aucune) ; ajouter = administration, retirer = toute l'équipe.
      'moteur_levees',
      // Voie C (Simon, 2026-11-23) : mesure de la rédaction en ombre (absente = active), envoi (`ombre` ; `envoi` : Simon, panneau), plafond du jour.
      'redaction_ombre_active', 'redaction_envoi', 'redaction_max_jour', 'redaction_envoi_max_jour', 'modeles_appris_actifs', 'modeles_appris_max',
      // Lot suites (Simon, 2026-11-23) : étape suite (absente = active en ombre), envoi (`ombre` ; `envoi` : administration, panneau), plafond, levées, fusion.
      'suite_active', 'suite_envoi', 'suite_tours_max', 'suite_levee_moteur', 'suite_levee_redaction', 'suite_fusion_active',
      // Actions A (2026-11-23) : lecture de la réponse de Futurlog aux tickets F1 et F3, en ombre.
      'constat_futurlog_actif',
      // Recours en dernier ressort (lot 1, 2026-11-23, core/recours-reglages.ts) : en ombre (absent = actif), envoi sans effet, plafond du jour, motifs.
      'recours_actif', 'recours_envoi', 'recours_max_jour', 'recours_motifs',
      // Module Marketing (lot M1, 2026-11-24, core/marketing-reglages.ts) : module coupé par défaut, envoi en ombre, quota de 30 par jour, fréquence de 14 jours.
      'marketing_actif', 'marketing_envoi', 'marketing_quota_jour', 'marketing_frequence_jours',
      // Lot M2 (atelier de contenu) : appels à l'agent de contenu par jour.
      'marketing_contenu_max_jour',
      // Lot M3 (ventes attribuées) : fenêtre d'attribution après l'envoi.
      'marketing_attribution_jours',
      // TRADUCTION-1215 : réponse posée dans la langue de la cliente (au clic seulement).
      'reponses_langue_cliente',
      // LANGUE-CLIENTE-1230 : réponse automatique traduite avant l'envoi (absent = coupé).
      'envoi_langue_cliente',
      // REPONSES-EXEMPLE-IA-1219 : les réponses de l'équipe comme exemples de ton de la réponse préparée (absent = ouvert).
      'reponses_exemples_ia',
      // FACTURES-1219 : mode des factures (simple ou pro).
      'factures_mode',
      // FACTURE-AUTO-1221 : facture envoyée à l'expédition (absent = coupé).
      // ETIQUETTES-1215 : une position par sujet (le service répond, à valider, l'équipe garde), en ombre.
      ...CLES_ETIQUETTES,
    ]);
    assert.ok(FLUX.includes('precision') && FLUX.includes('flux_4'));
  });

  it('ETIQUETTES-1215 : trois positions par sujet ; la santé ne peut jamais être « le service répond »', () => {
    assert.equal(valeurEffective('etiquette_suivi_colis', null), 'service');
    assert.equal(valeurEffective('etiquette_sante', null), 'equipe');
    for (const v of ['service', 'a_valider', 'equipe']) assert.equal(validerReglage('etiquette_facture', v), v);
    assert.equal(validerReglage('etiquette_sante', 'a_valider'), 'a_valider');
    assert.throws(() => validerReglage('etiquette_sante', 'service'), (e: unknown) => e instanceof RefusReglage && e.code === 'valeur_invalide');
    assert.throws(() => validerReglage('etiquette_facture', 'auto'), (e: unknown) => e instanceof RefusReglage && e.code === 'valeur_invalide');
    assert.throws(() => validerReglage('etiquette_inconnu', 'equipe'), (e: unknown) => e instanceof RefusReglage && e.code === 'cle_inconnue');
  });

  it('lot L13, mode_cron : valeur du moteur (absent = ombre, inconnue refusée) ; alertes_destinataires : forme canonique du moteur, 10 au plus', () => {
    assert.equal(valeurEffective('mode_cron', null), 'ombre');
    assert.equal(valeurEffective('mode_cron', 'envoi'), 'envoi');
    assert.throws(() => valeurEffective('mode_cron', 'Envoi'));
    for (const v of ['ombre', 'brouillon', 'envoi']) assert.equal(validerReglage('mode_cron', v), v);
    for (const v of ['', 'Envoi', 'planifie', ' ombre']) assert.throws(() => validerReglage('mode_cron', v), refus('valeur_invalide'), v);
    assert.equal(valeurEffective('alertes_destinataires', null), '');
    assert.equal(validerReglage('alertes_destinataires', ''), '');
    assert.equal(validerReglage('alertes_destinataires', 'a@equipe.test,b@equipe.test'), 'a@equipe.test,b@equipe.test');
    for (const v of ['A@equipe.test', 'a@equipe.test;b@equipe.test', 'a@equipe.test, b@equipe.test', 'a@equipe.test,a@equipe.test', 'pas-une-adresse', 'a@b', 'a@equipe.test,', 'x <a@equipe.test>']) {
      assert.throws(() => validerReglage('alertes_destinataires', v), refus('valeur_invalide'), v);
    }
    const dix = Array.from({ length: MAX_DESTINATAIRES }, (_, i) => `u${i}@equipe.test`);
    assert.equal(validerReglage('alertes_destinataires', dix.join(',')), dix.join(','));
    assert.throws(() => validerReglage('alertes_destinataires', [...dix, 'u10@equipe.test'].join(',')), refus('valeur_invalide'));
    assert.equal(destinatairesCanoniques(' A@Equipe.test ;\n b@equipe.test,a@equipe.test '), 'a@equipe.test,b@equipe.test');
    assert.equal(destinatairesCanoniques(' \n '), '');
  });

  it('valeur effective par les fonctions du moteur : absent = position sûre', () => {
    assert.equal(valeurEffective('interrupteur_arret', null), 'non');
    assert.equal(valeurEffective('envoi_actif', null), 'non');
    assert.equal(valeurEffective('alertes_actives', null), 'non');
    assert.equal(valeurEffective('envoi_manuel_actif', null), 'non');
    assert.equal(valeurEffective('envoi_manuel_actif', 'oui'), 'oui');
    assert.equal(valeurEffective('plafond_envois_passage', null), '60');
    assert.equal(valeurEffective('mode_flux_1', null), 'ombre');
    assert.equal(valeurEffective('disjoncteur_precision', null), 'ferme');
    for (const [cle, v] of [['interrupteur_arret', 'Oui'], ['envoi_actif', 'true'], ['envoi_manuel_actif', 'Oui'], ['mode_flux_2', 'envoyer'], ['disjoncteur_flux_3', 'oui'], ['plafond_envois_passage', '0']]) {
      assert.throws(() => valeurEffective(cle!, v!), cle);
    }
  });

  it('lot IA-7, agent : coupé par défaut, Haiku 5.5 par défaut (TOUT-HAIKU-1219), 30 questions par personne, 1 000 000 jetons ; formes exactes seulement', () => {
    assert.equal(valeurEffective('agent_actif', null), 'non');
    assert.equal(valeurEffective('agent_modele', null), 'claude-haiku-5-5');
    assert.equal(valeurEffective('agent_questions_jour', null), '30');
    assert.equal(valeurEffective('agent_jetons_jour', null), '1000000');
    for (const [cle, v] of [['agent_actif', 'oui'], ['agent_actif', 'non'], ['agent_modele', 'claude-haiku-5-5'], ['agent_modele', 'claude-sonnet-5-5'], ['agent_questions_jour', '1'], ['agent_jetons_jour', '20000000']] as const) {
      assert.equal(validerReglage(cle, v), v);
    }
    for (const [cle, v] of [['agent_actif', 'Oui'], ['agent_modele', 'claude-opus-5-5'], ['agent_modele', 'claude-haiku-4-5'], ['agent_questions_jour', '030'],
      ['agent_questions_jour', '0'], ['agent_questions_jour', '501'], ['agent_jetons_jour', '20000001'], ['agent_jetons_jour', '1e6']] as const) {
      assert.throws(() => validerReglage(cle, v), refus('valeur_invalide'), `${cle}=${v}`);
    }
  });

  it('valeurs acceptées exactement ; toute autre forme refusée (valeur_invalide), clé hors liste refusée (cle_inconnue)', () => {
    for (const [cle, v] of [
      ['interrupteur_arret', 'oui'], ['interrupteur_arret', 'non'], ['envoi_actif', 'oui'], ['envoi_manuel_actif', 'oui'], ['envoi_manuel_actif', 'non'], ['alertes_actives', 'non'], ['plafond_envois_passage', '1'],
      ['plafond_envois_passage', '9999'], ['mode_flux_4', 'envoi'], ['mode_precision', 'brouillon'], ['disjoncteur_flux_1', 'ouvert'],
    ] as const) assert.equal(validerReglage(cle, v), v);
    for (const [cle, v] of [
      ['interrupteur_arret', ''], ['interrupteur_arret', 'OUI'], ['envoi_actif', ' oui'], ['plafond_envois_passage', '060'], ['plafond_envois_passage', '0'],
      ['plafond_envois_passage', '10000'], ['plafond_envois_passage', '1.5'], ['mode_flux_1', 'planifie'], ['disjoncteur_flux_1', 'ferme '],
    ] as const) assert.throws(() => validerReglage(cle, v), refus('valeur_invalide'), `${cle}=${v}`);
    for (const cle of ['mode_cron_2', 'alertes_destinataire', 'mode_flux_9', 'disjoncteur_flux_', 'mode_', 'parametres']) {
      assert.throws(() => validerReglage(cle, 'oui'), refus('cle_inconnue'), cle);
    }
  });
});

describe('REGLAGES-DELAIS-ECRAN et ECHEANCE-BRANCHEMENT : valeurs du délai de relance et de l\'interrupteur d\'échéance', () => {
  it('délai : 1 à 30 jours ouvrés, défaut 4 ; toute autre saisie refusée ; interrupteur : seul « oui » ouvre', () => {
    assert.equal(valeurEffective('relance_delai_jours_ouvres', null), '4');
    for (const v of ['1', '4', '30']) assert.equal(validerReglage('relance_delai_jours_ouvres', v), v);
    for (const v of ['0', '31', '', ' 4', '4.5', 'quatre', '04']) assert.throws(() => validerReglage('relance_delai_jours_ouvres', v), refus('valeur_invalide'), v);
    assert.equal(valeurEffective('echeances_actives', null), 'non');
    assert.equal(valeurEffective('echeances_actives', 'Oui'), 'non');
    assert.equal(validerReglage('echeances_actives', 'oui'), 'oui');
  });
});

describe('lot L3 (conversation) : trois réglages à deux positions et deux délais', () => {
  const d = { auteur: 'equipe@exemple.test', confirme: true, verifie: false };
  const TROIS = ['relance_cliente', 'reponse_reclamation_en_cours', 'cloture_sur_remerciement'];
  const ligneJournal = (insertions: string[]) => insertions.map((i) => JSON.parse(i) as Record<string, unknown>).find((v) => 'auteur' in v);
  it('absent = coupé ; coupe et auto acceptés ; « confirme », casse et vide refusés ; une valeur illisible en base lève', () => {
    for (const cle of TROIS) {
      assert.equal(valeurEffective(cle, null), 'coupe', cle);
      for (const v of ['coupe', 'auto']) assert.equal(validerReglage(cle, v), v, `${cle} ${v}`);
      for (const v of ['confirme', 'Auto', '', 'oui']) assert.throws(() => validerReglage(cle, v), refus('valeur_invalide'), `${cle} ${v}`);
      assert.throws(() => valeurEffective(cle, 'n_importe'), /valeur inconnue/, cle);
    }
  });
  it('auto : équipe refusée, administration sans panneau refusée, rien d\'écrit ; avec le panneau : écrit et journalisé ; l\'équipe coupe', async () => {
    for (const cle of TROIS) {
      const eq = baseFactice(null);
      await assert.rejects(changerReglage(eq.base, { ...d, role: 'equipe', cle, valeur: 'auto', panneau: true }), refus('reserve_admin'), `${cle} équipe`);
      const sans = baseFactice(null);
      await assert.rejects(changerReglage(sans.base, { ...d, role: 'admin', cle, valeur: 'auto' }), refus('panneau_requis'), `${cle} sans panneau`);
      assert.deepEqual([...eq.insertions, ...sans.insertions], [], cle);
      const avec = baseFactice(null);
      assert.equal((await changerReglage(avec.base, { ...d, role: 'admin', cle, valeur: 'auto', panneau: true, mesure: null })).issue, 'change', cle);
      const l = ligneJournal(avec.insertions)!;
      assert.deepEqual([l.cle, l.avant, l.apres, l.motif], [cle, null, 'auto', 'panneau;aucune_mesure'], cle);
      assert.ok(avec.insertions.some((i) => i.includes('"valeur":"auto"')), `${cle} écrit dans parametres`);
      const coupe = baseFactice('auto');
      assert.equal((await changerReglage(coupe.base, { ...d, role: 'equipe', cle, valeur: 'coupe' })).issue, 'change', `${cle} : l'équipe coupe`);
    }
  });
  it('seconde échéance : 1 à 30, défaut 4, l\'équipe dans les deux sens ; issue sans réponse : clore (défaut) ou equipe, clore réservé à l\'administration', async () => {
    assert.equal(valeurEffective('cloture_apres_relance_jours_ouvres', null), '4');
    for (const v of ['1', '30']) assert.equal(validerReglage('cloture_apres_relance_jours_ouvres', v), v);
    for (const v of ['0', '31', '', '04', 'x']) assert.throws(() => validerReglage('cloture_apres_relance_jours_ouvres', v), refus('valeur_invalide'), v);
    assert.equal((await changerReglage(baseFactice('4').base, { ...d, role: 'equipe', cle: 'cloture_apres_relance_jours_ouvres', valeur: '20' })).issue, 'change');
    assert.equal(valeurEffective('fin_attente_sans_reponse', null), 'clore');
    for (const v of ['Clore', '', 'oui']) assert.throws(() => validerReglage('fin_attente_sans_reponse', v), refus('valeur_invalide'), v);
    assert.equal((await changerReglage(baseFactice('clore').base, { ...d, role: 'equipe', cle: 'fin_attente_sans_reponse', valeur: 'equipe' })).issue, 'change');
    const eq = baseFactice('equipe');
    await assert.rejects(changerReglage(eq.base, { ...d, role: 'equipe', cle: 'fin_attente_sans_reponse', valeur: 'clore' }), refus('reserve_admin'));
    assert.deepEqual(eq.insertions, []);
    assert.equal((await changerReglage(baseFactice('equipe').base, { ...d, role: 'admin', cle: 'fin_attente_sans_reponse', valeur: 'clore' })).issue, 'change');
  });
  // Simon, 2026-11-22 : interrupteur marche/arrêt de chaque flux (écran des flux, H13 : couper = toute l'équipe, rouvrir = administration), journalisé avec l'auteur.
  it('marche_<flux> : l\'équipe coupe (journal : auteur, avant, après), ne rouvre pas (reserve_admin, rien d\'écrit) ; l\'administration rouvre', async () => {
    const coupe = baseFactice(null);
    assert.equal((await changerReglage(coupe.base, { ...d, role: 'equipe', cle: 'marche_flux_2', valeur: 'arret' })).issue, 'change');
    const journal = coupe.insertions.map((x) => JSON.parse(x)).find((x) => x.auteur !== undefined);
    assert.deepEqual([journal.auteur, journal.cle, journal.avant, journal.apres], ['equipe@exemple.test', 'marche_flux_2', null, 'arret']);
    const refuse = baseFactice('arret');
    await assert.rejects(changerReglage(refuse.base, { ...d, role: 'equipe', cle: 'marche_flux_2', valeur: 'marche' }), refus('reserve_admin'));
    assert.deepEqual(refuse.insertions, []);
    assert.equal((await changerReglage(baseFactice('arret').base, { ...d, role: 'admin', cle: 'marche_flux_2', valeur: 'marche' })).issue, 'change');
    assert.equal((await changerReglage(baseFactice(null).base, { ...d, role: 'equipe', cle: 'marche_flux_2', valeur: 'marche' })).issue, 'inchange', 'absent = en marche');
  });
  // Lot B (h12/auto-futurlog.md §3) : `lever` fait lever seul la réclamation d'un colis livré : administration et panneau ; `equipe` : tout membre.
  it('colis livré pendant une réclamation : equipe (défaut) ou lever ; lever exige l\'administration et le panneau, journalisé ; l\'équipe revient à equipe', async () => {
    assert.equal(valeurEffective('suivi_reclamation_livre', null), 'equipe');
    for (const v of ['equipe', 'lever']) assert.equal(validerReglage('suivi_reclamation_livre', v), v);
    for (const v of ['oui', 'Lever', '', 'auto', 'coupe']) assert.throws(() => validerReglage('suivi_reclamation_livre', v), refus('valeur_invalide'), v);
    assert.throws(() => valeurEffective('suivi_reclamation_livre', 'n_importe'), /valeur inconnue/);
    const eq = baseFactice(null);
    await assert.rejects(changerReglage(eq.base, { ...d, role: 'equipe', cle: 'suivi_reclamation_livre', valeur: 'lever', panneau: true }), refus('reserve_admin'));
    const sans = baseFactice(null);
    await assert.rejects(changerReglage(sans.base, { ...d, role: 'admin', cle: 'suivi_reclamation_livre', valeur: 'lever' }), refus('panneau_requis'));
    assert.deepEqual([...eq.insertions, ...sans.insertions], []);
    const avec = baseFactice(null);
    assert.equal((await changerReglage(avec.base, { ...d, role: 'admin', cle: 'suivi_reclamation_livre', valeur: 'lever', panneau: true, mesure: null })).issue, 'change');
    const l = avec.insertions.map((i) => JSON.parse(i) as Record<string, unknown>).find((v) => 'auteur' in v)!;
    assert.deepEqual([l.cle, l.avant, l.apres, l.motif], ['suivi_reclamation_livre', null, 'lever', 'panneau']);
    assert.equal((await changerReglage(baseFactice('lever').base, { ...d, role: 'equipe', cle: 'suivi_reclamation_livre', valeur: 'equipe' })).issue, 'change');
  });
  // Module Marketing (lot M1, 2026-11-24) : module réservé à l'administration dans les deux sens ; envoi réel : administration et panneau ; quota 1 à 30.
  it('marketing : module coupé par défaut, administration dans les deux sens ; envoi réel avec panneau ; quota borné à 30 ; fréquence de 7 à 90 jours', async () => {
    assert.deepEqual(['marketing_actif', 'marketing_envoi', 'marketing_quota_jour', 'marketing_frequence_jours'].map((c) => valeurEffective(c, null)), ['non', 'ombre', '30', '14']);
    for (const v of ['31', '0', '030', '']) assert.throws(() => validerReglage('marketing_quota_jour', v), refus('valeur_invalide'), v);
    for (const v of ['6', '91', '014']) assert.throws(() => validerReglage('marketing_frequence_jours', v), refus('valeur_invalide'), v);
    // Lot M2 : appels à l'atelier de contenu, 1 à 200, défaut 50.
    assert.equal(valeurEffective('marketing_contenu_max_jour', null), '50');
    assert.equal(validerReglage('marketing_contenu_max_jour', '200'), '200');
    for (const v of ['0', '201', '050', '', 'x']) assert.throws(() => validerReglage('marketing_contenu_max_jour', v), refus('valeur_invalide'), v);
    // Lot M3 : fenêtre d'attribution, 1 à 30 jours, défaut 7.
    assert.equal(valeurEffective('marketing_attribution_jours', null), '7');
    assert.deepEqual(['1', '30'].map((v) => validerReglage('marketing_attribution_jours', v)), ['1', '30']);
    for (const v of ['0', '31', '07', '', 'x']) assert.throws(() => validerReglage('marketing_attribution_jours', v), refus('valeur_invalide'), v);
    for (const v of ['Oui', '', 'auto']) assert.throws(() => validerReglage('marketing_actif', v), refus('valeur_invalide'), v);
    const ouvrir = baseFactice(null);
    await assert.rejects(changerReglage(ouvrir.base, { ...d, role: 'equipe', cle: 'marketing_actif', valeur: 'oui' }), refus('reserve_admin'));
    const couper = baseFactice('oui');
    await assert.rejects(changerReglage(couper.base, { ...d, role: 'equipe', cle: 'marketing_actif', valeur: 'non' }), refus('reserve_admin'), 'couper aussi : administration');
    assert.deepEqual([...ouvrir.insertions, ...couper.insertions], []);
    assert.equal((await changerReglage(baseFactice(null).base, { ...d, role: 'admin', cle: 'marketing_actif', valeur: 'oui' })).issue, 'change');
    const eq = baseFactice(null);
    await assert.rejects(changerReglage(eq.base, { ...d, role: 'equipe', cle: 'marketing_envoi', valeur: 'envoi', panneau: true }), refus('reserve_admin'));
    const sans = baseFactice(null);
    await assert.rejects(changerReglage(sans.base, { ...d, role: 'admin', cle: 'marketing_envoi', valeur: 'envoi' }), refus('panneau_requis'));
    assert.deepEqual([...eq.insertions, ...sans.insertions], []);
    const avec = baseFactice(null);
    assert.equal((await changerReglage(avec.base, { ...d, role: 'admin', cle: 'marketing_envoi', valeur: 'envoi', panneau: true })).issue, 'change');
    const l = ligneJournal(avec.insertions)!;
    assert.deepEqual([l.cle, l.avant, l.apres, l.motif], ['marketing_envoi', null, 'envoi', 'panneau']);
    assert.equal((await changerReglage(baseFactice('envoi').base, { ...d, role: 'equipe', cle: 'marketing_envoi', valeur: 'ombre' })).issue, 'change', 'l\'équipe revient à l\'ombre');
    assert.equal((await changerReglage(baseFactice(null).base, { ...d, role: 'equipe', cle: 'marketing_quota_jour', valeur: '10' })).issue, 'change', 'baisser le quota : l\'équipe');
    await assert.rejects(changerReglage(baseFactice('10').base, { ...d, role: 'equipe', cle: 'marketing_quota_jour', valeur: '20' }), refus('reserve_admin'));
  });
  // Relances des réclamations Futurlog (décision de Brow.X du 2026-11-30) : 1 à 30 jours, 1 à 30 relances, oui ou non ; administration dans les deux sens.
  it('relances Futurlog : valeurs exactes ; l’équipe règle le délai seul, l’administration le reste (journalisé)', async () => {
    for (const [cle, v] of [['relance_futurlog_active', 'oui'], ['relance_futurlog_active', 'non'], ['delai_relance_futurlog_jours', '1'], ['delai_relance_futurlog_jours', '30'], ['relance_futurlog_max', '10']]) {
      assert.equal(validerReglage(cle!, v!), v, `${cle}=${v}`);
    }
    for (const [cle, v] of [['relance_futurlog_active', 'Oui'], ['delai_relance_futurlog_jours', '0'], ['delai_relance_futurlog_jours', '31'], ['delai_relance_futurlog_jours', '04'], ['relance_futurlog_max', '']]) {
      assert.throws(() => validerReglage(cle!, v!), refus('valeur_invalide'), `${cle}=${v}`);
    }
    assert.equal((await changerReglage(baseFactice('5').base, { ...d, role: 'equipe', cle: 'delai_relance_futurlog_jours', valeur: '3' })).issue, 'change', 'le délai : toute l\'équipe');
    for (const [cle, avant, v] of [['relance_futurlog_active', null, 'non'], ['relance_futurlog_max', '10', '3']] as const) {
      await assert.rejects(changerReglage(baseFactice(avant).base, { ...d, role: 'equipe', cle, valeur: v }), refus('reserve_admin'), cle);
      const f = baseFactice(avant);
      assert.equal((await changerReglage(f.base, { ...d, role: 'admin', cle, valeur: v })).issue, 'change', cle);
    }
  });
});

describe('commandes non expédiées : valeurs exactes, droits', () => {
  it('valeurs : oui/non et 1 à 10 ; « Oui », 0, 11, 02 refusés ; l\'équipe coupe mais ne rouvre pas ni ne règle le délai', async () => {
    for (const [cle, v] of [['commandes_non_expediees_actives', 'oui'], ['commandes_non_expediees_actives', 'non'], ['commandes_non_expediees_jours', '1'], ['commandes_non_expediees_jours', '10']]) {
      assert.equal(validerReglage(cle!, v!), v, `${cle}=${v}`);
    }
    for (const [cle, v] of [['commandes_non_expediees_actives', 'Oui'], ['commandes_non_expediees_jours', '0'], ['commandes_non_expediees_jours', '11'], ['commandes_non_expediees_jours', '02']]) {
      assert.throws(() => validerReglage(cle!, v!), refus('valeur_invalide'), `${cle}=${v}`);
    }
    assert.equal(valeurEffective('commandes_non_expediees_actives', null), 'non', 'absent = coupé');
    assert.equal(valeurEffective('commandes_non_expediees_jours', null), '2');
    const d = { auteur: 'a@b.fr', confirme: true, verifie: false };
    await assert.rejects(changerReglage(baseFactice(null).base, { ...d, role: 'equipe', cle: 'commandes_non_expediees_actives', valeur: 'oui' }), refus('reserve_admin'));
    await assert.rejects(changerReglage(baseFactice('2').base, { ...d, role: 'equipe', cle: 'commandes_non_expediees_jours', valeur: '1' }), refus('reserve_admin'));
    assert.equal((await changerReglage(baseFactice('oui').base, { ...d, role: 'equipe', cle: 'commandes_non_expediees_actives', valeur: 'non' })).issue, 'change');
    assert.equal((await changerReglage(baseFactice(null).base, { ...d, role: 'admin', cle: 'commandes_non_expediees_actives', valeur: 'oui' })).issue, 'change');
  });
});

describe('sens de sûreté : ce qui arrête est permis à tous, ce qui peut faire partir des envois est réservé', () => {
  it('table exhaustive des valeurs cibles', () => {
    const cas: [string, string | null, string, 'arret' | 'depart'][] = [
      ['interrupteur_arret', null, 'oui', 'arret'], ['interrupteur_arret', 'oui', 'non', 'depart'],
      ['envoi_actif', 'oui', 'non', 'arret'], ['envoi_actif', null, 'oui', 'depart'],
      ['envoi_manuel_actif', 'oui', 'non', 'arret'], ['envoi_manuel_actif', null, 'oui', 'depart'],
      ['alertes_actives', 'oui', 'non', 'arret'], ['alertes_actives', null, 'oui', 'depart'],
      ['plafond_envois_passage', null, '59', 'arret'], ['plafond_envois_passage', null, '61', 'depart'], ['plafond_envois_passage', '10', '9', 'arret'],
      ['plafond_envois_passage', '10', '11', 'depart'], ['plafond_envois_passage', 'illisible', '1', 'depart'],
      ['mode_cron', 'envoi', 'ombre', 'arret'], ['mode_cron', null, 'brouillon', 'depart'], ['mode_cron', 'ombre', 'envoi', 'depart'], ['mode_cron', 'envoi', 'brouillon', 'depart'],
      ['alertes_destinataires', 'a@equipe.test', '', 'arret'], ['alertes_destinataires', null, 'a@equipe.test', 'depart'],
      ['alertes_destinataires', 'a@equipe.test,b@equipe.test', 'a@equipe.test', 'depart'], ['alertes_destinataires', 'a@equipe.test', 'b@equipe.test', 'depart'],
      // Lot IA-7 : couper ou baisser = équipe ; ouvrir, relever, changer de modèle = admin.
      ['agent_actif', 'oui', 'non', 'arret'], ['agent_actif', null, 'oui', 'depart'],
      ['agent_modele', null, 'claude-haiku-5-5', 'depart'], ['agent_modele', 'claude-haiku-5-5', 'claude-sonnet-5-5', 'depart'],
      ['agent_questions_jour', null, '29', 'arret'], ['agent_questions_jour', null, '31', 'depart'], ['agent_questions_jour', 'x', '1', 'depart'],
      ['agent_jetons_jour', null, '999999', 'arret'], ['agent_jetons_jour', '500000', '500001', 'depart'],
      // Lot U7 : enquête par dossier : ouvrir = admin, couper = équipe.
      ['enquete_active', null, 'oui', 'depart'], ['enquete_active', 'oui', 'non', 'arret'],
      // Lot IA-5 : proposition en ombre, même règle.
      ['proposition_active', null, 'oui', 'depart'], ['proposition_active', 'oui', 'non', 'arret'],
      ['sous_categorie_active', null, 'oui', 'depart'], ['sous_categorie_active', 'oui', 'non', 'arret'],
      // Lecture des pièces par l'IA (2026-11-15) : absente = ouverte ; couper = équipe, rouvrir = admin.
      ['spam_remonte', null, 'non', 'arret'], ['spam_remonte', 'non', 'oui', 'depart'],
      ['lecture_pieces_active', null, 'non', 'arret'], ['lecture_pieces_active', 'non', 'oui', 'depart'],
      // Conversations rejouées par l'ombre : l'IA travaille, jamais un arrêt (baisse comprise).
      [CLE_FILS_REJOUES, null, '70', 'depart'], [CLE_FILS_REJOUES, '70', '5', 'depart'],
      // Moteur de conversation (lot 3, tranche 2) : ouvrir = départ, couper = arrêt (admin dans les deux sens, changerReglage).
      ['moteur_actif', null, 'oui', 'depart'], ['moteur_actif', 'oui', 'non', 'arret'],
      // Job d'échéance (lot 3) : ouvrir = départ, couper = arrêt (admin dans les deux sens) ; délai de relance : l'équipe dans les deux sens.
      ['echeances_actives', null, 'oui', 'depart'], ['echeances_actives', 'oui', 'non', 'arret'],
      // Commandes non expédiées (1219) : couper le relevé = équipe, le rouvrir et régler le délai = administration.
      ['commandes_non_expediees_actives', null, 'oui', 'depart'], ['commandes_non_expediees_actives', 'oui', 'non', 'arret'],
      ['commandes_non_expediees_jours', null, '3', 'depart'], ['commandes_non_expediees_jours', '3', '1', 'depart'],
      ['relance_delai_jours_ouvres', null, '6', 'arret'], ['relance_delai_jours_ouvres', '6', '2', 'arret'],
      // Lot L3 : seconde échéance (équipe, deux sens) ; issue sans réponse : `equipe` = arrêt, `clore` = départ ; trois réglages à deux positions.
      ['cloture_apres_relance_jours_ouvres', null, '9', 'arret'], ['cloture_apres_relance_jours_ouvres', '9', '2', 'arret'],
      ['fin_attente_sans_reponse', null, 'equipe', 'arret'], ['fin_attente_sans_reponse', 'equipe', 'clore', 'depart'],
      ['relance_cliente', null, 'auto', 'depart'], ['relance_cliente', 'auto', 'coupe', 'arret'],
      ['reponse_reclamation_en_cours', null, 'auto', 'depart'], ['reponse_reclamation_en_cours', 'auto', 'coupe', 'arret'],
      ['cloture_sur_remerciement', null, 'auto', 'depart'], ['cloture_sur_remerciement', 'auto', 'coupe', 'arret'],
      // Base de connaissance (lot K0) : ouvrir = départ, couper = arrêt (admin dans les deux sens) ; recherches par exécution : toujours départ (dépense) ;
      // geste « réponse tirée de la base » : coupé = arrêt, préparé puis confirmé = départ.
      ['connaissance_fiches_actives', null, 'oui', 'depart'], ['connaissance_fiches_actives', 'oui', 'non', 'arret'],
      ['connaissance_recherche_active', null, 'oui', 'depart'], ['connaissance_recherche_active', 'oui', 'non', 'arret'],
      ['connaissance_ombre_active', null, 'oui', 'depart'], ['connaissance_ombre_active', 'oui', 'non', 'arret'],
      // Réponses passées de l'équipe (H12 h, lot K9) : lecture de la boîte, administration dans les deux sens.
      ['connaissance_boite_active', null, 'oui', 'depart'], ['connaissance_boite_active', 'oui', 'non', 'arret'],
      ['connaissance_recherches_par_execution', null, '5', 'depart'], ['connaissance_recherches_par_execution', '20', '50', 'depart'],
      ['geste_reponse_base', null, 'confirme', 'depart'], ['geste_reponse_base', 'confirme', 'coupe', 'arret'],
      // Relecture des valeurs proposées (lot V) : ouvrir = départ (requêtes vers le site), couper = arrêt ; administration dans les deux sens.
      ['valeurs_relecture_active', null, 'oui', 'depart'], ['valeurs_relecture_active', 'oui', 'non', 'arret'],
      // Juge de l'ombre (lot J1) : ouvrir = départ (appels d'IA), couper = arrêt ; administration dans les deux sens.
      ['juge_actif', null, 'oui', 'depart'], ['juge_actif', 'oui', 'non', 'arret'],
      // Écritures de H12 b (lot A) : coupé = arrêt (l'équipe) ; préparé puis confirmé = départ (administration).
      ['geste_annulation', null, 'confirme', 'depart'], ['geste_annulation', 'confirme', 'coupe', 'arret'],
      ['geste_adresse', null, 'confirme', 'depart'], ['geste_adresse', 'confirme', 'coupe', 'arret'],
      ['geste_renvoi', null, 'confirme', 'depart'], ['geste_renvoi', 'confirme', 'coupe', 'arret'],
      ['geste_tva', null, 'confirme', 'depart'], ['geste_tva', 'confirme', 'coupe', 'arret'], ['geste_tva', 'confirme', 'auto', 'depart'], // FACTURE-1201
      ['geste_retour', null, 'confirme', 'depart'], ['geste_retour', 'confirme', 'coupe', 'arret'], ['geste_retour', 'confirme', 'auto', 'depart'], // F9-TICKET-RETOUR-1202
      // H13 : remboursement comme les gestes ; automatique = départ ; plafonds et preuves : départ dans les deux sens (retirer compris) ;
      // disjoncteur des actions : ouvrir = arrêt (toute l'équipe), refermer = départ.
      ['geste_remboursement', null, 'coupe', 'arret'], ['geste_remboursement', 'coupe', 'confirme', 'depart'], ['geste_annulation', 'confirme', 'auto', 'depart'],
      ['gestes_max_par_jour', null, '5', 'depart'], ['gestes_max_par_jour', '5', 'aucun', 'depart'], ['gestes_max_par_jour', '5', '1', 'depart'],
      ['renvois_max_par_jour', null, '2', 'depart'], ['renvois_valeur_max_jour_centimes', null, '5000', 'depart'], ['renvois_max_par_demandeur_90_jours', null, '1', 'depart'],
      ['remboursement_auto_max_centimes', null, '3000', 'depart'], ['remboursement_auto_max_jour_centimes', '9000', 'aucun', 'depart'], ['reponse_base_auto_max_jour', null, '10', 'depart'],
      ['preuve_ordercancel_sans_remboursement', null, 'oui', 'depart'], ['preuve_ordercreate_jeton', 'oui', 'non', 'depart'], ['preuve_refundcreate', null, 'oui', 'depart'], ['preuve_orderupdate_tva', null, 'oui', 'depart'],
      ['disjoncteur_gestes', null, 'ouvert', 'arret'], ['disjoncteur_gestes', 'ouvert', 'ferme', 'depart'],
      // H13, fin : réexpédition après une perte : administration dans les deux sens.
      ['renvoi_apres_perte', null, 'oui', 'depart'], ['renvoi_apres_perte', 'oui', 'non', 'depart'],
      ['manque_prouve_par_lignes', null, 'oui', 'depart'], ['manque_prouve_par_lignes', 'oui', 'non', 'depart'],
      ['renvoi_sur_manque_lignes', null, 'oui', 'depart'], ['renvoi_sur_manque_lignes', 'oui', 'non', 'depart'],
      // Lot V4 : `envoi` = départ, retour à l'ombre = arrêt ; brouillons : un code ajouté (ou remplacé) = départ, retirer un code ou vider = arrêt, avant illisible = départ.
      ['moteur_envoi', null, 'envoi', 'depart'], ['moteur_envoi', 'envoi', 'ombre', 'arret'], ['moteur_envoi', null, 'ombre', 'arret'],
      // Absent (Simon, 2026-11-22) = T19 à T22 ouverts : toute liste posée depuis l'absence est un arrêt ; depuis la liste vide, un code ajouté est un départ.
      ['brouillons_ouverts', null, 'T19', 'arret'], ['brouillons_ouverts', null, '', 'arret'], ['brouillons_ouverts', '', 'T19', 'depart'], ['brouillons_ouverts', 'T19', 'T19,T20', 'depart'], ['brouillons_ouverts', 'T19', 'T20', 'depart'],
      ['brouillons_ouverts', 'T19,T20', 'T19', 'arret'], ['brouillons_ouverts', 'T19,T20', '', 'arret'], ['brouillons_ouverts', 'T19', 'T19', 'arret'], ['brouillons_ouverts', 'T99', 'T19', 'depart'],
      ['remboursement_perimetre', null, 'fiches_a_montant', 'depart'], ['remboursement_perimetre', 'fiches_a_montant', 'annulations_du_service', 'depart'],
      // Lot A2 : formules et séparateur Futurlog : administration dans les deux sens (vider compris).
      ['formules_futurlog_recue', null, 'Nous avons bien reçu', 'depart'], ['formules_futurlog_resolue', 'Demande close', '', 'depart'],
      ['futurlog_separateur_historique', null, 'Fin du commentaire', 'depart'], ['futurlog_separateur_historique', 'Fin du commentaire', '', 'depart'],
      // Lot V3a : phrases de constat lu et réglage d'ouverture : administration dans les deux sens.
      ['formules_futurlog_erreur_reconnue', null, 'Erreur reconnue fictive', 'depart'], ['formules_futurlog_adresse_modifiee', 'Adresse changee fictive', '', 'depart'],
      ['constat_lu_futurlog', null, 'oui', 'depart'], ['constat_lu_futurlog', 'oui', 'non', 'depart'],
      // Lot B : colis livré pendant une réclamation : revenir à `equipe` = arrêt ; `lever` = départ (administration, panneau).
      ['suivi_reclamation_livre', null, 'equipe', 'arret'], ['suivi_reclamation_livre', 'equipe', 'lever', 'depart'],
      // H13, fin (§4) : plafonds de la réponse tirée de la base : baisser = arrêt (absent : 5 et 30), monter ou garder = départ, avant illisible = départ.
      ['reponse_base_max_par_passage', null, '499', 'arret'], ['reponse_base_max_par_passage', null, '501', 'depart'], ['reponse_base_max_par_passage', '8', '5', 'arret'],
      ['reponse_base_max_par_jour', null, '4999', 'arret'], ['reponse_base_max_par_jour', null, '5001', 'depart'], ['reponse_base_max_par_jour', 'x', '1', 'depart'],
      // Relevé du portail MyFuturLog : ouvrir = départ (connexion avec mot de passe), couper = arrêt ; administration dans les deux sens (changerReglage).
      ['portail_futurlog_actif', null, 'oui', 'depart'], ['portail_futurlog_actif', 'oui', 'non', 'arret'],
      // Relances Futurlog (2026-11-30) : elles écrivent chez Futurlog ; administration dans les deux sens, couper compris.
      ['relance_futurlog_active', null, 'non', 'depart'], ['relance_futurlog_active', 'non', 'oui', 'depart'],
      ['delai_relance_futurlog_jours', null, '10', 'arret'], ['delai_relance_futurlog_jours', '10', '2', 'arret'],
      ['relance_futurlog_max', null, '3', 'depart'], ['relance_futurlog_max', '3', '20', 'depart'],
      // Simon, 2026-11-22 : couper un flux, rendre la suite des pièces à la fiche, exiger la validation des textes = arrêt (toute l'équipe) ; l'inverse = départ.
      ...FLUX.flatMap((f): [string, string | null, string, 'arret' | 'depart'][] => [[`marche_${f}`, null, 'arret', 'arret'], [`marche_${f}`, 'arret', 'marche', 'depart']]),
      ['suite_pieces_sans_validation', null, 'non', 'arret'], ['suite_pieces_sans_validation', 'non', 'oui', 'depart'],
      ['validation_textes_requise', null, 'oui', 'arret'], ['validation_textes_requise', 'oui', 'non', 'depart'],
      // Moteur partout : une levée ajoutée = départ, retirer ou vider = arrêt, avant illisible = départ.
      ['moteur_levees', null, 'piece_neutre', 'depart'], ['moteur_levees', 'piece_neutre', 'piece_neutre,veto_famille', 'depart'], ['moteur_levees', 'piece_neutre,veto_famille', 'veto_famille', 'arret'],
      ['moteur_levees', 'piece_neutre', '', 'arret'], ['moteur_levees', null, '', 'arret'], ['moteur_levees', 'x', '', 'depart'],
      // Voie C : couper la mesure, revenir à l'ombre, baisser le plafond = arrêt ; l'inverse = départ.
      ['redaction_ombre_active', null, 'non', 'arret'], ['redaction_ombre_active', 'non', 'oui', 'depart'],
      ['redaction_envoi', null, 'envoi', 'depart'], ['redaction_envoi', 'envoi', 'ombre', 'arret'],
      ['redaction_max_jour', null, '4999', 'arret'], ['redaction_max_jour', null, '5001', 'depart'], ['redaction_max_jour', 'x', '1', 'depart'],
      // REDACTION-ENVOI-1220 : plafond des réponses rédigées envoyées (absent : 20) ; baisser = équipe, monter = administration.
      ['redaction_envoi_max_jour', null, '19', 'arret'], ['redaction_envoi_max_jour', null, '21', 'depart'], ['redaction_envoi_max_jour', '5', '4', 'arret'], ['redaction_envoi_max_jour', 'x', '1', 'depart'],
      ['modeles_appris_actifs', null, 'non', 'arret'], ['modeles_appris_actifs', 'non', 'oui', 'depart'], ['modeles_appris_max', null, '8', 'arret'], ['modeles_appris_max', '5', '8', 'depart'], // défaut 20 depuis VOIEC-GARDES-REF7 (avant 5 : null → 8 montait)
      // Lot suites : couper une étape, revenir à l'ombre, baisser le plafond = arrêt ; l'inverse = départ.
      ...['suite_active', 'suite_levee_moteur', 'suite_levee_redaction', 'suite_fusion_active', 'constat_futurlog_actif'].flatMap((c): [string, string | null, string, 'arret' | 'depart'][] => [[c, null, 'non', 'arret'], [c, 'non', 'oui', 'depart']]),
      ['suite_envoi', null, 'envoi', 'depart'], ['suite_envoi', 'envoi', 'ombre', 'arret'],
      ['suite_tours_max', null, '5', 'arret'], ['suite_tours_max', null, '7', 'depart'], ['suite_tours_max', 'x', '1', 'depart'],
      // Recours (lot 1) : couper, revenir à l'ombre, baisser le plafond du jour (défaut 60), retirer des motifs = arrêt ; l'inverse = départ (administration).
      ['recours_actif', null, 'non', 'arret'], ['recours_actif', 'non', 'oui', 'depart'],
      ['recours_envoi', null, 'envoi', 'depart'], ['recours_envoi', 'envoi', 'ombre', 'arret'],
      ['recours_max_jour', null, '4999', 'arret'], ['recours_max_jour', null, '5001', 'depart'], ['recours_max_jour', 'x', '1', 'depart'],
      ['recours_motifs', null, 'aucune_action', 'arret'], ['recours_motifs', 'aucune_action,mixed', 'mixed', 'arret'], ['recours_motifs', 'mixed', 'aucune_action,mixed', 'depart'],
      ['recours_motifs', 'mixed', '', 'depart'], ['recours_motifs', 'x y', 'mixed', 'depart'],
      // Module Marketing (lot M1) : ouvrir le module, passer à l'envoi, monter le quota, raccourcir la fréquence = départ ; l'inverse = arrêt.
      ['marketing_actif', null, 'oui', 'depart'], ['marketing_actif', 'oui', 'non', 'arret'],
      ['marketing_envoi', null, 'envoi', 'depart'], ['marketing_envoi', 'envoi', 'ombre', 'arret'],
      ['marketing_quota_jour', null, '29', 'arret'], ['marketing_quota_jour', '10', '11', 'depart'], ['marketing_quota_jour', 'x', '1', 'depart'],
      ['marketing_frequence_jours', null, '15', 'arret'], ['marketing_frequence_jours', null, '13', 'depart'], ['marketing_frequence_jours', 'x', '90', 'depart'],
      ['marketing_contenu_max_jour', null, '49', 'arret'], ['marketing_contenu_max_jour', null, '50', 'depart'], ['marketing_contenu_max_jour', 'x', '1', 'depart'],
      ['marketing_attribution_jours', null, '3', 'depart'], ['marketing_attribution_jours', '7', '30', 'depart'],
      ['reponses_langue_cliente', null, 'oui', 'depart'], ['reponses_langue_cliente', 'oui', 'non', 'arret'],
      ['envoi_langue_cliente', null, 'oui', 'depart'], ['envoi_langue_cliente', 'oui', 'non', 'arret'],
      ['reponses_exemples_ia', null, 'oui', 'depart'], ['reponses_exemples_ia', 'oui', 'non', 'arret'], ['reponses_exemples_ia', null, 'non', 'arret'],
      ['factures_mode', null, 'pro', 'depart'], ['factures_mode', 'pro', 'simple', 'arret'],
      // ETIQUETTES-1215 : toute l'équipe, dans les trois sens (décision de Simon du 2026-12-15, 12 h 33).
      ['etiquette_suivi_colis', null, 'equipe', 'arret'], ['etiquette_suivi_colis', 'equipe', 'service', 'arret'], ['etiquette_sante', null, 'a_valider', 'arret'],
      ...CLES_ETIQUETTES.map((c): [string, string | null, string, 'arret' | 'depart'] => [c, null, 'equipe', 'arret']),
    ];
    for (const f of FLUX) {
      cas.push([`mode_${f}`, 'envoi', 'ombre', 'arret'], [`mode_${f}`, null, 'brouillon', 'depart'], [`mode_${f}`, null, 'envoi', 'depart']);
      cas.push([`mode_${f}`, 'envoi', 'brouillon', 'depart']); // lecture littérale : un mode à brouillon reste réservé
      cas.push([`disjoncteur_${f}`, null, 'ouvert', 'arret'], [`disjoncteur_${f}`, 'ouvert', 'ferme', 'depart']);
    }
    for (const [cle, avant, apres, sens] of cas) assert.equal(sensDuChangement(cle, avant, apres), sens, `${cle} ${avant} → ${apres}`);
    for (const cle of CLES_REGLABLES) assert.ok(cas.some((c) => c[0] === cle), `${cle} couverte`);
  });

  it('refus avant toute écriture : sans confirmation, auteur illisible, valeur ou clé inconnue (aucune base touchée)', async () => {
    const d = { auteur: 'equipe@exemple.test', role: 'admin' as const, cle: 'interrupteur_arret', valeur: 'oui', confirme: true, verifie: false };
    await assert.rejects(changerReglage(sansBase, { ...d, confirme: false }), refus('confirmation_requise'));
    await assert.rejects(changerReglage(sansBase, { ...d, auteur: 'pas une adresse' }), refus('auteur_invalide'));
    await assert.rejects(changerReglage(sansBase, { ...d, valeur: 'peut-etre' }), refus('valeur_invalide'));
    await assert.rejects(changerReglage(sansBase, { ...d, cle: 'mode_cron_2', valeur: 'envoi' }), refus('cle_inconnue'));
  });

  it('le rôle et la case §8.4 sont jugés dans la transaction, après la relecture de l\'avant sous verrou (texte du module)', () => {
    const source = readFileSync(new URL('./reglages.ts', import.meta.url), 'utf8');
    const corps = source.slice(source.indexOf('export async function changerReglage('), source.indexOf('// --- Passage lancé'));
    const ordre = ['db.transaction(', 'pg_advisory_xact_lock', 'requeteParametre(tx', "=== 'depart') && d.role !== 'admin'", "throw new RefusReglage('verification_requise')",
      'ecrireReglage(tx', 'requeteEcrireAlerte(tx', 'tx.insert(journalReglages)'];
    const positions = ordre.map((m) => corps.indexOf(m));
    assert.ok(positions.every((p) => p > 0), JSON.stringify(positions));
    assert.deepEqual([...positions].sort((a, b) => a - b), positions);
  });
});

// Fausse base transactionnelle : l'avant relu est `avant` (null = absent), chaque insertion est notée. Elle joue le vrai changerReglage
// jusqu'aux refus jugés dans la transaction (rôle, case §8.4), que les refus « avant la base » ci-dessus n'atteignent pas.
function baseFactice(avant: string | null) {
  const insertions: string[] = [];
  const tx = {
    execute: async () => [],
    select: () => ({ from: () => ({ where: async () => (avant === null ? [] : [{ valeur: avant }]) }) }),
    insert: () => ({
      values: (v: unknown) => {
        insertions.push(JSON.stringify(v));
        return Object.assign(Promise.resolve([]), { onConflictDoUpdate: async () => [], returning: async () => [{ id: 1 }] });
      },
    }),
  };
  const base = { transaction: async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx) } as unknown as Db;
  return { base, insertions };
}

describe('changerReglage dans la transaction : rôle et case §8.4 (comportement)', () => {
  const equipe = new Set(['a@equipe.test', 'b@equipe.test', 'equipe@exemple.test']);
  const d = { auteur: 'equipe@exemple.test', role: 'equipe' as const, confirme: true, verifie: true, equipe };
  const departs: [string, string | null, string][] = [
    ['interrupteur_arret', 'oui', 'non'], ['envoi_actif', 'non', 'oui'], ['envoi_manuel_actif', null, 'oui'], ['alertes_actives', null, 'oui'], ['plafond_envois_passage', '10', '11'],
    ['plafond_envois_passage', null, '61'], ['mode_cron', 'ombre', 'brouillon'], ['mode_cron', null, 'envoi'], ['mode_cron', 'envoi', 'brouillon'],
    ['alertes_destinataires', null, 'a@equipe.test'], ['alertes_destinataires', 'a@equipe.test,b@equipe.test', 'a@equipe.test'], ['alertes_destinataires', '', 'a@equipe.test'],
    [CLE_FILS_REJOUES, null, '70'], [CLE_FILS_REJOUES, '70', '6'], [CLE_FILS_REJOUES, '6', '5'], // l'IA travaille : réservé à l'administration dans les deux sens, baisse comprise
  ];
  for (const f of FLUX) {
    departs.push([`mode_${f}`, null, 'brouillon'], [`mode_${f}`, 'ombre', 'envoi'], [`mode_${f}`, 'envoi', 'brouillon'], [`disjoncteur_${f}`, 'ouvert', 'ferme']);
  }

  it('équipe : tout départ est refusé (reserve_admin) sans aucune écriture', async () => {
    for (const [cle, avant, valeur] of departs) {
      const { base, insertions } = baseFactice(avant);
      await assert.rejects(changerReglage(base, { ...d, cle, valeur }), refus('reserve_admin'), `${cle} ${avant} → ${valeur}`);
      assert.deepEqual(insertions, [], cle);
    }
  });

  it('équipe : un arrêt est écrit avec sa ligne de journal ; admin : un départ aussi', async () => {
    for (const [cle, avant, valeur, role] of [
      ['interrupteur_arret', null, 'oui', 'equipe'], ['envoi_manuel_actif', 'oui', 'non', 'equipe'], ['mode_flux_1', 'envoi', 'ombre', 'equipe'], ['disjoncteur_flux_2', null, 'ouvert', 'equipe'],
      ['plafond_envois_passage', null, '59', 'equipe'], ['mode_cron', 'envoi', 'ombre', 'equipe'], ['mode_cron', null, 'envoi', 'admin'], [CLE_FILS_REJOUES, null, '70', 'admin'], [CLE_FILS_REJOUES, '70', '6', 'admin'],
      ['alertes_destinataires', 'a@equipe.test', '', 'equipe'], ['alertes_destinataires', null, 'a@equipe.test', 'admin'], ['envoi_actif', null, 'oui', 'admin'], ['envoi_manuel_actif', null, 'oui', 'admin'], ['mode_flux_3', null, 'envoi', 'admin'],
    ] as const) {
      const { base, insertions } = baseFactice(avant);
      assert.deepEqual(await changerReglage(base, { ...d, role, cle, valeur }), { issue: 'change', avant, apres: valeur }, cle);
      assert.ok(insertions.some((i) => i.includes('"auteur":"equipe@exemple.test"') && i.includes(`"cle":"${cle}"`)), `${cle} journalisé`);
    }
  });

  it('admin : fermer un disjoncteur sans la case §8.4 est refusé (verification_requise) sans écriture ; avec, le motif est journalisé', async () => {
    for (const f of FLUX) {
      const sans = baseFactice('ouvert');
      await assert.rejects(changerReglage(sans.base, { ...d, role: 'admin', cle: `disjoncteur_${f}`, valeur: 'ferme', verifie: false }), refus('verification_requise'), f);
      assert.deepEqual(sans.insertions, [], f);
      const avec = baseFactice('ouvert');
      await changerReglage(avec.base, { ...d, role: 'admin', cle: `disjoncteur_${f}`, valeur: 'ferme', verifie: true });
      assert.ok(avec.insertions.some((i) => i.includes(`"motif":"${MOTIF_VERIFICATIONS}"`)), f);
    }
  });

  it('valeur illisible en base : l\'équipe ne la remplace pas, même par un arrêt (la corriger peut lever l\'arrêt global), sauf par l\'interrupteur à oui', async () => {
    for (const [cle, avant, valeur] of [
      ['mode_flux_2', 'Envoi', 'ombre'], ['envoi_actif', 'Oui', 'non'], ['envoi_manuel_actif', 'Oui', 'non'], ['alertes_actives', 'true', 'non'], ['disjoncteur_flux_1', 'oui', 'ouvert'],
      ['plafond_envois_passage', '0', '1'], ['interrupteur_arret', 'Oui', 'non'], ['mode_cron', 'Envoi', 'ombre'], ['alertes_destinataires', 'pas-une-adresse', ''],
    ] as const) {
      const equipe = baseFactice(avant);
      await assert.rejects(changerReglage(equipe.base, { ...d, cle, valeur }), refus('reserve_admin'), `${cle} ${avant} → ${valeur}`);
      assert.deepEqual(equipe.insertions, [], cle);
      const admin = baseFactice(avant);
      assert.equal((await changerReglage(admin.base, { ...d, role: 'admin', cle, valeur })).issue, 'change', `admin ${cle}`);
    }
    assert.equal((await changerReglage(baseFactice('Oui').base, { ...d, cle: 'interrupteur_arret', valeur: 'oui' })).issue, 'change');
  });
});

describe('lot L13 : journal des destinataires d\'alertes (jamais une adresse)', () => {
  const equipe = new Set(['a@equipe.test', 'b@equipe.test', 'c@equipe.test']);
  const d = { auteur: 'equipe@exemple.test', cle: 'alertes_destinataires', confirme: true, verifie: false, equipe };
  it('le journal reçoit des nombres, la valeur écrite reste la liste ; vider (équipe) journalise N → 0', async () => {
    const ajout = baseFactice(null);
    await changerReglage(ajout.base, { ...d, role: 'admin', valeur: 'a@equipe.test,b@equipe.test' });
    const ligne = ajout.insertions.find((i) => i.includes('"cle":"alertes_destinataires"') && i.includes('"auteur"'))!;
    assert.ok(ligne.includes('"apres":"2"') && !ligne.includes('"avant":"'), ligne);
    assert.ok(!/@equipe\.test/.test(ligne), 'aucune adresse au journal');
    assert.ok(ajout.insertions.some((i) => i.includes('a@equipe.test,b@equipe.test')), 'la liste est bien écrite dans les paramètres');
    const vide = baseFactice('a@equipe.test,b@equipe.test,c@equipe.test');
    await changerReglage(vide.base, { ...d, role: 'equipe', valeur: '' });
    const l2 = vide.insertions.find((i) => i.includes('"auteur"'))!;
    assert.ok(l2.includes('"avant":"3"') && l2.includes('"apres":"0"') && !l2.includes('@equipe.test'), l2);
  });

  it('journal : une valeur d\'avant illisible s\'écrit « illisible », jamais « 0 » (aucun destinataire) ni la valeur brute', async () => {
    const f = baseFactice('pas-une-adresse');
    await changerReglage(f.base, { ...d, role: 'admin', valeur: 'a@equipe.test' });
    const l = f.insertions.find((i) => i.includes('"auteur"'))!;
    assert.ok(l.includes('"avant":"illisible"') && l.includes('"apres":"1"') && !l.includes('pas-une-adresse'), l);
  });

  it('adresses d\'équipe seulement : une adresse hors ADRESSES_AUTORISEES (une cliente) est refusée sans écriture, par le vrai verbe, même pour l\'administration', async () => {
    for (const valeur of ['cliente@gmail.com', 'a@equipe.test,cliente@gmail.com']) {
      const f = baseFactice(null);
      await assert.rejects(changerReglage(f.base, { ...d, role: 'admin', valeur }), refus('valeur_invalide'), valeur);
      assert.deepEqual(f.insertions, [], valeur);
    }
    // jamais de liste d'équipe fournie : refus (fermé), sauf vider la liste
    const sans = baseFactice(null);
    const { equipe: _e, ...sansEquipe } = d;
    await assert.rejects(changerReglage(sans.base, { ...sansEquipe, role: 'admin', valeur: 'a@equipe.test' }), refus('valeur_invalide'));
    assert.deepEqual(sans.insertions, []);
    assert.equal((await changerReglage(baseFactice('a@equipe.test').base, { ...sansEquipe, role: 'equipe', valeur: '' })).issue, 'change');
    assert.equal(destinatairesDeLEquipe('a@equipe.test,b@equipe.test', new Set(['a@equipe.test', 'b@equipe.test'])), 'a@equipe.test,b@equipe.test');
    assert.equal(destinatairesDeLEquipe('', new Set()), '');
    assert.throws(() => destinatairesDeLEquipe('a@equipe.test,x@autre.test', new Set(['a@equipe.test'])), refus('valeur_invalide'));
  });
});

describe('lot A2 : formules et séparateur des e-mails Futurlog (administration et panneau dans les deux sens, journal sans texte)', () => {
  const d = { auteur: 'equipe@exemple.test', confirme: true, verifie: false };
  const FORMULE = 'Votre demande fictive est close\nDemande fictive traitee';
  it('valeur canonique : lignes jointes par un saut, vide permis ; chiffre, marqueur Zendesk, ligne trop courte ou espaces autour : refusés', () => {
    assert.equal(valeurEffective('formules_futurlog_resolue', null), '');
    assert.equal(validerReglage('formules_futurlog_resolue', FORMULE), FORMULE);
    assert.equal(validerReglage('formules_futurlog_resolue', ''), '');
    for (const v of ['Ticket 106613 clos', '##- Veuillez saisir votre réponse au-dessus de cette ligne -##', 'court', ' Votre demande fictive est close', 'A\n\nB']) {
      assert.throws(() => validerReglage('formules_futurlog_resolue', v), refus('valeur_invalide'), v);
    }
    assert.equal(validerReglage('futurlog_separateur_historique', 'Fin du commentaire fictif'), 'Fin du commentaire fictif');
    assert.throws(() => validerReglage('futurlog_separateur_historique', 'Ligne une\nLigne deux'), refus('valeur_invalide'));
  });
  it('équipe : refusée pour poser comme pour vider, sans écriture ; administration : panneau exigé ; journal : un nombre de phrases, jamais le texte', async () => {
    for (const [cle, avant, valeur] of [['formules_futurlog_resolue', null, FORMULE], ['formules_futurlog_recue', 'Bien recu fictif', ''], ['futurlog_separateur_historique', 'Fin du commentaire', '']] as const) {
      const e = baseFactice(avant);
      await assert.rejects(changerReglage(e.base, { ...d, role: 'equipe', cle, valeur, panneau: true }), refus('reserve_admin'), cle);
      assert.deepEqual(e.insertions, [], cle);
      const sans = baseFactice(avant);
      await assert.rejects(changerReglage(sans.base, { ...d, role: 'admin', cle, valeur }), refus('panneau_requis'), cle);
      assert.deepEqual(sans.insertions, [], cle);
    }
    const a = baseFactice('Bien recu fictif');
    assert.equal((await changerReglage(a.base, { ...d, role: 'admin', cle: 'formules_futurlog_resolue', valeur: FORMULE, panneau: true })).issue, 'change');
    const j = a.insertions.find((i) => i.includes('"auteur"'))!;
    assert.ok(j.includes('"avant":"1"') && j.includes('"apres":"2"') && j.includes('"motif":"panneau"'), j);
    assert.ok(!/close|recu|traitee/i.test(j), 'aucun texte de formule au journal');
    assert.ok(a.insertions.some((i) => i.includes('Votre demande fictive est close')), 'la formule est écrite dans les paramètres');
  });
});

describe('H13 : positions des actions, plafonds, preuves et disjoncteur (réglages d\'administration, panneau renforcé, journal)', () => {
  const d = { auteur: 'equipe@exemple.test', confirme: true, verifie: false };
  const POSITIONS = ['geste_annulation', 'geste_adresse', 'geste_renvoi', 'geste_remboursement'];
  const ligneJournal = (insertions: string[]) => insertions.map((i) => JSON.parse(i) as Record<string, unknown>).find((v) => 'auteur' in v);
  it('positions : défauts H13 (annulation et remboursement à confirmer, adresse et renvoi coupés) ; coupé, à confirmer et automatique acceptés ; valeur inconnue refusée', () => {
    assert.deepEqual(POSITIONS.map((c) => valeurEffective(c, null)), ['confirme', 'coupe', 'coupe', 'confirme']);
    for (const cle of POSITIONS) {
      for (const v of ['coupe', 'confirme', 'auto']) assert.equal(validerReglage(cle, v), v, `${cle} ${v}`);
      for (const v of ['', 'confirmation', 'Auto', 'oui']) assert.throws(() => validerReglage(cle, v), refus('valeur_invalide'), `${cle} ${v}`);
      assert.throws(() => valeurEffective(cle, 'n_importe'), /position inconnue/, cle);
    }
  });
  it('plafonds : absent ou retiré = « aucun » ; bornes ; preuves : absent = « non » ; disjoncteur des actions : absent = fermé', () => {
    assert.equal(valeurEffective('gestes_max_par_jour', null), 'aucun');
    assert.equal(validerReglage('gestes_max_par_jour', 'aucun'), 'aucun');
    assert.equal(validerReglage('remboursement_auto_max_centimes', '100000'), '100000');
    for (const v of ['0', '51', '05', '', 'Aucun']) assert.throws(() => validerReglage('gestes_max_par_jour', v), refus('valeur_invalide'), v);
    assert.throws(() => validerReglage('remboursement_auto_max_jour_centimes', '100001'), refus('valeur_invalide'));
    // « Sans plafond » (décision du 2026-12-01, points 15 et 23) : valeur explicite des deux plafonds du remboursement seulement, jamais lue comme « aucun ».
    for (const c of ['remboursement_auto_max_centimes', 'remboursement_auto_max_jour_centimes']) {
      assert.equal(validerReglage(c, 'sans_plafond'), 'sans_plafond', c);
      assert.equal(valeurEffective(c, 'sans_plafond'), 'sans_plafond', c);
      assert.equal(valeurEffective(c, null), 'aucun', `${c} : absent reste « aucun » (rien d'automatique)`);
    }
    for (const c of ['gestes_max_par_jour', 'renvois_max_par_jour', 'renvois_valeur_max_jour_centimes', 'reponse_base_auto_max_jour']) {
      assert.throws(() => validerReglage(c, 'sans_plafond'), refus('valeur_invalide'), `${c} : refusé`);
    }
    assert.equal(valeurEffective('preuve_refundcreate', null), 'non');
    for (const v of ['oui', 'non']) assert.equal(validerReglage('preuve_ordercreate_jeton', v), v);
    assert.throws(() => validerReglage('preuve_ordercreate_jeton', 'Oui'), refus('valeur_invalide'));
    assert.equal(valeurEffective('disjoncteur_gestes', null), 'ferme');
    assert.throws(() => validerReglage('disjoncteur_gestes', 'oui'), refus('valeur_invalide'));
    // H13, fin (§5.2) : réexpédition après une perte, absente = non réglée.
    assert.equal(valeurEffective('renvoi_apres_perte', null), 'non');
    for (const v of ['oui', 'non']) assert.equal(validerReglage('renvoi_apres_perte', v), v);
    assert.throws(() => validerReglage('renvoi_apres_perte', 'Oui'), refus('valeur_invalide'));
    // R10b : manque prouvé par les lignes, absent = non (fermé).
    assert.equal(valeurEffective('manque_prouve_par_lignes', null), 'non');
    for (const v of ['oui', 'non']) assert.equal(validerReglage('manque_prouve_par_lignes', v), v);
    assert.throws(() => validerReglage('manque_prouve_par_lignes', 'Oui'), refus('valeur_invalide'));
    // V2 : renvoi sur manque prouvé, absent = non (fermé).
    assert.equal(valeurEffective('renvoi_sur_manque_lignes', null), 'non');
    for (const v of ['oui', 'non']) assert.equal(validerReglage('renvoi_sur_manque_lignes', v), v);
    assert.throws(() => validerReglage('renvoi_sur_manque_lignes', 'Oui'), refus('valeur_invalide'));
    // V3a : constat lu de Futurlog, absent = non (fermé) ; phrases de constat vides par défaut, mêmes formes que les autres formules.
    assert.equal(valeurEffective('constat_lu_futurlog', null), 'non');
    for (const v of ['oui', 'non']) assert.equal(validerReglage('constat_lu_futurlog', v), v);
    assert.throws(() => validerReglage('constat_lu_futurlog', 'Oui'), refus('valeur_invalide'));
    for (const cle of ['formules_futurlog_erreur_reconnue', 'formules_futurlog_adresse_modifiee']) {
      assert.equal(valeurEffective(cle, null), '');
      assert.equal(validerReglage(cle, 'Phrase fictive de constat\nAutre phrase fictive'), 'Phrase fictive de constat\nAutre phrase fictive');
      for (const v of ['Ticket 106613 clos', 'court', ' Phrase avec espace avant']) assert.throws(() => validerReglage(cle, v), refus('valeur_invalide'), `${cle} ${v}`);
    }
    // V4 : choix de l'IA, absent = ombre ; brouillons, absent ou vide = aucun, forme canonique (ordre croissant, sans doublon, sans espace) seule acceptée.
    assert.equal(valeurEffective('moteur_envoi', null), 'ombre');
    for (const v of ['ombre', 'envoi']) assert.equal(validerReglage('moteur_envoi', v), v);
    for (const v of ['Envoi', 'oui', '']) assert.throws(() => validerReglage('moteur_envoi', v), refus('valeur_invalide'), v);
    assert.equal(valeurEffective('brouillons_ouverts', null), 'T19,T20,T21,T22', 'absent : tous ouverts (Simon, 2026-11-22)');
    assert.equal(valeurEffective('brouillons_ouverts', ''), '');
    // Interrupteurs des flux, suite des pièces, porte H8 : absents = en marche, ouverte, non requise ; toute autre valeur refusée.
    for (const f of FLUX) {
      assert.equal(valeurEffective(`marche_${f}`, null), 'marche');
      for (const v of ['marche', 'arret']) assert.equal(validerReglage(`marche_${f}`, v), v);
      for (const v of ['', 'oui', 'Arret', 'coupe']) assert.throws(() => validerReglage(`marche_${f}`, v), refus('valeur_invalide'), v);
    }
    assert.deepEqual([valeurEffective('suite_pieces_sans_validation', null), valeurEffective('validation_textes_requise', null)], ['oui', 'non']);
    for (const cle of ['suite_pieces_sans_validation', 'validation_textes_requise']) {
      for (const v of ['oui', 'non']) assert.equal(validerReglage(cle, v), v);
      assert.throws(() => validerReglage(cle, 'Oui'), refus('valeur_invalide'));
    }
    for (const v of ['', 'T19', 'T19,T22', 'T19,T20,T21,T22']) assert.equal(validerReglage('brouillons_ouverts', v), v);
    for (const v of ['T22,T19', 'T19,T19', 't19', 'T19, T20', 'T18', 'T23', 'T66', ' ']) assert.throws(() => validerReglage('brouillons_ouverts', v), refus('valeur_invalide'), v);
    assert.deepEqual([brouillonsCanoniques('t22 ; T19,t22'), brouillonsCanoniques(''), brouillonsCanoniques('T19\nT20')], ['T19,T22', '', 'T19,T20']);
    // H13 : périmètre du remboursement par le service, absent = annulations du service.
    assert.equal(valeurEffective('remboursement_perimetre', null), 'annulations_du_service');
    for (const v of ['annulations_du_service', 'fiches_a_montant']) assert.equal(validerReglage('remboursement_perimetre', v), v);
    assert.throws(() => validerReglage('remboursement_perimetre', 'toutes'), refus('valeur_invalide'));
  });
  it('l\'équipe coupe et ouvre le disjoncteur ; l\'administration seule passe à « préparé puis confirmé », sans panneau', async () => {
    for (const cle of POSITIONS) {
      const coupe = baseFactice('confirme');
      assert.deepEqual(await changerReglage(coupe.base, { ...d, role: 'equipe', cle, valeur: 'coupe' }), { issue: 'change', avant: 'confirme', apres: 'coupe' }, cle);
      const equipe = baseFactice('coupe');
      await assert.rejects(changerReglage(equipe.base, { ...d, role: 'equipe', cle, valeur: 'confirme' }), refus('reserve_admin'), cle);
      assert.deepEqual(equipe.insertions, [], cle);
      const admin = baseFactice('coupe');
      assert.deepEqual(await changerReglage(admin.base, { ...d, role: 'admin', cle, valeur: 'confirme' }), { issue: 'change', avant: 'coupe', apres: 'confirme' }, cle);
      assert.equal(ligneJournal(admin.insertions)!.motif, null, `${cle} : pas de panneau pour « à confirmer »`);
    }
    const ouvre = baseFactice(null);
    assert.equal((await changerReglage(ouvre.base, { ...d, role: 'equipe', cle: 'disjoncteur_gestes', valeur: 'ouvert' })).issue, 'change');
    const ferme = baseFactice('ouvert');
    await assert.rejects(changerReglage(ferme.base, { ...d, role: 'admin', cle: 'disjoncteur_gestes', valeur: 'ferme' }), refus('verification_requise'));
    assert.deepEqual(ferme.insertions, []);
  });
  it('automatique, plafond, preuve (poser ou retirer) : équipe refusée, administration sans panneau refusée (panneau_requis), rien d\'écrit ; avec : écrit et journalisé', async () => {
    const proteges: [string, string | null, string][] = [
      ...['geste_annulation', 'geste_adresse', 'geste_remboursement'].map((c): [string, string | null, string] => [c, 'confirme', 'auto']),
      ['gestes_max_par_jour', null, '5'], ['gestes_max_par_jour', '5', 'aucun'], ['remboursement_auto_max_centimes', null, '3000'],
      ['remboursement_auto_max_jour_centimes', null, '9000'], ['reponse_base_auto_max_jour', null, '10'],
      ['remboursement_auto_max_centimes', null, 'sans_plafond'], ['remboursement_auto_max_jour_centimes', '9000', 'sans_plafond'],
      ['preuve_ordercancel_sans_remboursement', null, 'oui'], ['preuve_ordercreate_jeton', 'oui', 'non'], ['preuve_refundcreate', null, 'oui'],
      ['renvoi_apres_perte', null, 'oui'], ['renvoi_apres_perte', 'oui', 'non'], ['manque_prouve_par_lignes', null, 'oui'], ['manque_prouve_par_lignes', 'oui', 'non'],
      ['renvoi_sur_manque_lignes', null, 'oui'], ['renvoi_sur_manque_lignes', 'oui', 'non'],
      ['constat_lu_futurlog', null, 'oui'], ['constat_lu_futurlog', 'oui', 'non'],
      ['moteur_envoi', null, 'envoi'], ['brouillons_ouverts', '', 'T19,T20'], ['brouillons_ouverts', 'T19', 'T19,T22'], ['brouillons_ouverts', 'T19', 'T20'],
      ['remboursement_perimetre', null, 'fiches_a_montant'], ['remboursement_perimetre', 'fiches_a_montant', 'annulations_du_service'],
    ];
    for (const [cle, avant, valeur] of proteges) {
      const eq = baseFactice(avant);
      await assert.rejects(changerReglage(eq.base, { ...d, role: 'equipe', cle, valeur, panneau: true }), refus('reserve_admin'), `${cle} équipe`);
      const sans = baseFactice(avant);
      await assert.rejects(changerReglage(sans.base, { ...d, role: 'admin', cle, valeur }), refus('panneau_requis'), `${cle} sans panneau`);
      assert.deepEqual([...eq.insertions, ...sans.insertions], [], cle);
      const avec = baseFactice(avant);
      assert.equal((await changerReglage(avec.base, { ...d, role: 'admin', cle, valeur, panneau: true, mesure: null })).issue, 'change', cle);
      const l = ligneJournal(avec.insertions)!;
      assert.deepEqual([l.cle, l.avant, l.apres, l.motif], [cle, avant, valeur, valeur === 'auto' ? 'panneau;aucune_mesure' : 'panneau'], cle);
      assert.ok(avec.insertions.some((i) => i.includes(`"valeur":"${valeur}"`)), `${cle} écrit dans parametres`);
    }
    // V4 : retirer un code, ou revenir à l'ombre, est un arrêt : toute l'équipe, sans panneau, journal sans motif de panneau ; l'administration aussi, sans panneau.
    for (const [cle, avant, valeur] of [['moteur_envoi', 'envoi', 'ombre'], ['brouillons_ouverts', 'T19,T20', 'T19'], ['brouillons_ouverts', 'T19,T20', ''], ['brouillons_ouverts', 'T20', '']] as const) {
      for (const role of ['equipe', 'admin'] as const) {
        const b = baseFactice(avant);
        assert.deepEqual(await changerReglage(b.base, { ...d, role, cle, valeur }), { issue: 'change', avant, apres: valeur }, `${cle} ${role}`);
        const l = ligneJournal(b.insertions)!;
        assert.deepEqual([l.cle, l.avant, l.apres, l.motif], [cle, avant, valeur, null], `${cle} ${role} journal`);
        assert.ok(b.insertions.some((i) => i.includes(`"valeur":"${valeur}"`)), `${cle} ${role} écrit`);
      }
    }
    // Un code ajouté en même temps qu'un autre est retiré reste un départ : l'équipe ne peut pas échanger T19 contre T20.
    await assert.rejects(changerReglage(baseFactice('T19').base, { ...d, role: 'equipe', cle: 'brouillons_ouverts', valeur: 'T20' }), refus('reserve_admin'));
    const mesure = baseFactice('confirme');
    await changerReglage(mesure.base, { ...d, role: 'admin', cle: 'geste_adresse', valeur: 'auto', panneau: true, mesure: { juges: 40, accords: 38, graves: 0 } });
    assert.equal(ligneJournal(mesure.insertions)!.motif, 'panneau;mesure:40/38/0');
  });
  it('H13, fin (P11) : automatique du renvoi et de la réponse tirée de la base accepté en administration avec le panneau, journalisé `panneau;aucune_mesure` ; refusé à l\'équipe et sans panneau ; rien d\'écrit', async () => {
    for (const cle of ['geste_renvoi', 'geste_reponse_base']) {
      const ok = baseFactice('confirme');
      assert.equal((await changerReglage(ok.base, { ...d, role: 'admin', cle, valeur: 'auto', panneau: true, mesure: null })).issue, 'change', `${cle} : automatique écrit`);
      assert.deepEqual([ligneJournal(ok.insertions)!.cle, ligneJournal(ok.insertions)!.apres, ligneJournal(ok.insertions)!.motif], [cle, 'auto', 'panneau;aucune_mesure'], cle);
      assert.ok(ok.insertions.some((i) => i.includes('"valeur":"auto"')), `${cle} écrit dans parametres`);
      const sans = baseFactice('confirme');
      await assert.rejects(changerReglage(sans.base, { ...d, role: 'admin', cle, valeur: 'auto', mesure: null }), refus('panneau_requis'), `${cle} sans panneau`);
      const eq = baseFactice('confirme');
      await assert.rejects(changerReglage(eq.base, { ...d, role: 'equipe', cle, valeur: 'auto', panneau: true, mesure: null }), refus('reserve_admin'), `${cle} équipe`);
      assert.deepEqual([...sans.insertions, ...eq.insertions], [], cle);
      const coupe = baseFactice('auto');
      assert.equal((await changerReglage(coupe.base, { ...d, role: 'equipe', cle, valeur: 'coupe' })).issue, 'change', `${cle} : l'équipe coupe`);
    }
  });
  it('H13, fin (§4) : plafonds de la réponse tirée de la base : absents = 500 et 5000 (PLAFONDS-LEVES, 2026-11-24 ; anciens 5 et 30) ; bornes 1000 et 10000 ; baisser = équipe, monter = administration ; sans panneau, journalisés', async () => {
    assert.deepEqual([valeurEffective('reponse_base_max_par_passage', null), valeurEffective('reponse_base_max_par_jour', null)], ['500', '5000']);
    assert.equal(validerReglage('reponse_base_max_par_jour', '10000'), '10000');
    for (const [cle, v] of [['reponse_base_max_par_passage', '1001'], ['reponse_base_max_par_jour', '10001'], ['reponse_base_max_par_jour', '0'], ['reponse_base_max_par_jour', 'aucun'], ['reponse_base_max_par_passage', '05']] as const) {
      assert.throws(() => validerReglage(cle, v), refus('valeur_invalide'), `${cle}=${v}`);
    }
    const baisse = baseFactice(null);
    assert.equal((await changerReglage(baisse.base, { ...d, role: 'equipe', cle: 'reponse_base_max_par_jour', valeur: '10' })).issue, 'change', 'baisser : l\'équipe');
    assert.deepEqual([ligneJournal(baisse.insertions)!.avant, ligneJournal(baisse.insertions)!.apres, ligneJournal(baisse.insertions)!.motif], [null, '10', null]);
    await assert.rejects(changerReglage(baseFactice('10').base, { ...d, role: 'equipe', cle: 'reponse_base_max_par_jour', valeur: '40' }), refus('reserve_admin'), 'monter : administration');
    await assert.rejects(changerReglage(baseFactice(null).base, { ...d, role: 'equipe', cle: 'reponse_base_max_par_passage', valeur: '501' }), refus('reserve_admin'));
    await assert.rejects(changerReglage(baseFactice('x').base, { ...d, role: 'equipe', cle: 'reponse_base_max_par_passage', valeur: '1' }), refus('reserve_admin'), 'avant illisible : réservé');
    const monte = baseFactice('10');
    assert.equal((await changerReglage(monte.base, { ...d, role: 'admin', cle: 'reponse_base_max_par_jour', valeur: '40' })).issue, 'change', 'administration sans panneau');
  });
});

describe('H13 : écriture protégée hors de la page Réglages (store/db.ts requeteEcrireParametre) et aucune preuve posée par un script ou une migration', () => {
  it('appel direct : preuve, plafond, position automatique refusés avant toute requête ; le reste passe (base qui lève à tout appel)', () => {
    const neTouchePas = { insert: () => { throw new Error('la base ne doit pas être touchée'); } } as unknown as Db;
    for (const [cle, v] of [['preuve_refundcreate', 'oui'], ['preuve_ordercreate_jeton', 'non'], ['gestes_max_par_jour', '5'], ['remboursement_auto_max_centimes', '100'],
      ['moteur_envoi', 'envoi'], ['brouillons_ouverts', 'T19'], ['brouillons_ouverts', 'T19,T22'],
      ['geste_annulation', 'auto'], ['geste_remboursement', 'auto'], ['geste_reponse_base', 'auto'], ['renvoi_apres_perte', 'oui'], ['renvoi_apres_perte', 'non'], ['manque_prouve_par_lignes', 'oui'], ['manque_prouve_par_lignes', 'non'], ['renvoi_sur_manque_lignes', 'oui'], ['renvoi_sur_manque_lignes', 'non'], ['constat_lu_futurlog', 'oui'], ['constat_lu_futurlog', 'non'],
      ['remboursement_perimetre', 'fiches_a_montant'], ['remboursement_perimetre', 'annulations_du_service']] as const) {
      assert.throws(() => requeteEcrireParametre(neTouchePas, cle, v), /parametre protégé/, `${cle}=${v}`);
    }
    // V4 : poser `envoi` ou ouvrir un brouillon n'est écrit que par changerReglage ; revenir à l'ombre ou vider la liste passe jusqu'à la base.
    for (const [cle, v] of [['moteur_envoi', 'envoi'], ['brouillons_ouverts', 'T19'], ['brouillons_ouverts', 'T19,T20']] as const) assert.throws(() => requeteEcrireParametre(neTouchePas, cle, v), /parametre protégé/, `${cle}=${v}`);
    for (const [cle, v] of [['moteur_envoi', 'ombre'], ['brouillons_ouverts', '']] as const) assert.throws(() => requeteEcrireParametre(neTouchePas, cle, v), /la base ne doit pas être touchée/, `${cle}=${v}`);
    assert.throws(() => requeteEcrireParametre(neTouchePas, 'disjoncteur_flux_1', 'ouvert'), /la base ne doit pas être touchée/, 'non protégé : va jusqu\'à la base');
    assert.throws(() => requeteEcrireParametre(neTouchePas, 'geste_annulation', 'confirme'), /la base ne doit pas être touchée/);
  });
  it('balayage : aucune migration, aucun script ni job n\'écrit une preuve, un plafond d\'action ni une position `auto` (seul changerReglage)', () => {
    const racine = new URL('../', import.meta.url);
    const fichiers: string[] = [];
    const parcourir = (dossier: string) => {
      for (const e of readdirSync(new URL(dossier, racine), { withFileTypes: true })) {
        const chemin = `${dossier}${e.name}`;
        if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== 'meta') parcourir(`${chemin}/`); continue; }
        if (/\.(sql|ts|mjs)$/.test(e.name) && !/\.(test|spec)\.ts$/.test(e.name)) fichiers.push(chemin);
      }
    };
    for (const d of ['store/migrations/', 'scripts/', 'jobs/']) parcourir(d);
    assert.ok(fichiers.length > 50, String(fichiers.length));
    const cles = ['preuve_ordercancel_sans_remboursement', 'preuve_ordercreate_jeton', 'preuve_refundcreate', 'gestes_max_par_jour', 'renvois_max_par_jour',
      'renvois_valeur_max_jour_centimes', 'renvois_max_par_demandeur_90_jours', 'remboursement_auto_max_centimes', 'remboursement_auto_max_jour_centimes', 'reponse_base_auto_max_jour', 'renvoi_apres_perte', 'remboursement_perimetre', 'manque_prouve_par_lignes', 'renvoi_sur_manque_lignes', 'moteur_envoi', 'brouillons_ouverts'];
    // Migrations : aucune clé protégée citée. Scripts et jobs : lire est permis (l'exécuteur relit les plafonds), écrire jamais.
    const ecriture = new RegExp(`(requeteEcrireParametre|ecrireParametre|insert into "?parametres"?)[^;]*(${cles.join('|')}|'auto')`, 'i');
    for (const f of fichiers) {
      const texte = readFileSync(new URL(f, racine), 'utf8');
      if (f.startsWith('store/migrations/')) for (const c of cles) assert.ok(!texte.includes(c), `${f} cite ${c}`);
      assert.doesNotMatch(texte, ecriture, f);
    }
    // Premier clic vaut preuve (Simon, 2026-11-23) : seule exception, l'exécuteur pose une preuve absente par store/reglages.ts poserPreuveDuPremierClic
    // (« oui » seulement, jamais par-dessus un « non » de l'administration, journalisé avec l'auteur du clic), et nulle part ailleurs.
    assert.deepEqual(fichiers.filter((f) => readFileSync(new URL(f, racine), 'utf8').includes('poserPreuveDuPremierClic')), ['jobs/actions.ts']);
    const ecrivain = readFileSync(new URL('store/reglages.ts', racine), 'utf8');
    const corps = /export async function poserPreuveDuPremierClic[\s\S]*?\n}\n/.exec(ecrivain)![0];
    assert.match(corps, /if \(ligne !== undefined\) return 'retiree';/);
    assert.match(corps, /ecrireReglage\(tx, cle, 'oui'\)/);
    assert.doesNotMatch(corps, /'non'|'auto'/);
  });
});

describe('rôle (ADRESSES_ADMIN)', () => {
  it('admin : autorisée ET dans ADRESSES_ADMIN, casse et espaces ignorés ; non autorisée : aucun rôle ; liste absente ou vide : personne', () => {
    const admins = ' Simon@Exemple.test ,autre@exemple.test';
    assert.equal(roleDe('SIMON@exemple.test ', true, admins), 'admin');
    assert.equal(roleDe('equipe@exemple.test', true, admins), 'equipe');
    assert.equal(roleDe('simon@exemple.test', false, admins), null);
    for (const v of [undefined, '', ' , ,']) assert.equal(roleDe('simon@exemple.test', true, v), 'equipe', String(v));
    assert.equal(roleDe('', true, ','), 'equipe');
  });
});

describe('passage lancé : journal', () => {
  it('ouvert à l\'équipe (lot L15), le seul mode courant (lot L7a : jamais ombre, brouillon, envoi, planifie, manuels ni fil), avant toute base', async () => {
    assert.deepEqual([...MODES_LANCEMENT], ['courant', 'ombre_historique']); // + « Apprendre de l'historique » (administration, ombre seulement)
    const lignes: Record<string, unknown>[] = [];
    const fausse = { insert: () => ({ values: (v: Record<string, unknown>) => { lignes.push(v); return { returning: async () => [{ id: 3 }] }; } }) } as unknown as Db;
    assert.equal(await journaliserLancement(fausse, { auteur: 'equipe@exemple.test', role: 'equipe', mode: 'courant' }), 3);
    assert.equal(lignes[0]!.apres, 'courant');
    for (const mode of ['ombre', 'brouillon', 'envoi', 'planifie', 'manuels', 'fil']) {
      await assert.rejects(journaliserLancement(sansBase, { auteur: 'admin@exemple.test', role: 'admin', mode }), refus('valeur_invalide'), mode);
    }
    await assert.rejects(noterIssueLancement(sansBase, 1, 'refus_HTTP 401' as 'ambigu'), refus('valeur_invalide'));
  });

  it('« Apprendre de l\'historique » : réservé à l\'administration (refus avant toute base) ; ligne journalisée après = ombre_historique, motif demande', async () => {
    await assert.rejects(journaliserLancement(sansBase, { auteur: 'equipe@exemple.test', role: 'equipe', mode: 'ombre_historique' }), refus('reserve_admin'));
    const lignes: Record<string, unknown>[] = [];
    const fausse = { insert: () => ({ values: (v: Record<string, unknown>) => { lignes.push(v); return { returning: async () => [{ id: 9 }] }; } }) } as unknown as Db;
    assert.equal(await journaliserLancement(fausse, { auteur: 'admin@exemple.test', role: 'admin', mode: 'ombre_historique' }), 9);
    assert.deepEqual([lignes[0]!.cle, lignes[0]!.apres, lignes[0]!.motif], ['passage_lance', 'ombre_historique', 'demande']);
  });

  it('lancement par l\'envoi manuel (lot L6) : auteur invalide refusé avant la base ; ligne journalisée avant = envoi_manuel, après = manuels, motif demande', async () => {
    await assert.rejects(journaliserLancementManuel(sansBase, { auteur: 'pas une adresse' }), refus('auteur_invalide'));
    await assert.rejects(journaliserLancementManuel(sansBase, { auteur: `${'a'.repeat(200)}@exemple.test` }), refus('auteur_invalide'));
    const lignes: Record<string, unknown>[] = [];
    const fausse = { insert: () => ({ values: (v: Record<string, unknown>) => { lignes.push(v); return { returning: async () => [{ id: 42 }] }; } }) } as unknown as Db;
    assert.equal(await journaliserLancementManuel(fausse, { auteur: ' Membre@Exemple.test ' }), 42);
    assert.equal(lignes.length, 1);
    assert.deepEqual([lignes[0]!.auteur, lignes[0]!.avant, lignes[0]!.apres, lignes[0]!.motif], ['membre@exemple.test', 'envoi_manuel', 'manuels', 'demande']);
  });

  it('lot L7a, relance d\'un fil (ouverte à l\'équipe, lot L15) : fil de 16 caractères hexadécimaux, avant toute base ; journal avant = empreinte du fil (jamais l\'id ni une adresse), après = fil', async () => {
    const ID = '18c2a3b4d5e6f708';
    for (const filId of ['', '18C2A3B4D5E6F708', '18c2a3b4d5e6f70', `${ID}0`, 'cliente@exemple.test']) {
      await assert.rejects(journaliserRelanceFil(sansBase, { auteur: 'admin@exemple.test', role: 'admin', filId }), refus('valeur_invalide'), filId);
    }
    const lignes: Record<string, unknown>[] = [];
    const fausse = { insert: () => ({ values: (v: Record<string, unknown>) => { lignes.push(v); return { returning: async () => [{ id: 9 }] }; } }) } as unknown as Db;
    assert.equal(await journaliserRelanceFil(fausse, { auteur: 'Admin@Exemple.test', role: 'admin', filId: ID }), 9);
    assert.deepEqual(lignes, [{ auteur: 'admin@exemple.test', cle: CLE_RELANCE_FIL, avant: empreinteFil(ID), apres: 'fil', motif: 'demande' }]);
    assert.match(String(lignes[0]!.avant), /^[0-9a-f]{16}$/);
    assert.notEqual(lignes[0]!.avant, ID);
    assert.equal(await journaliserRelanceFil(fausse, { auteur: 'equipe@exemple.test', role: 'equipe', filId: ID }), 9); // équipe : permis
  });

  it('lot L7a, levée d\'un envoi manuel incertain : admin seulement, vérification déclarée exigée, refus avant toute base', async () => {
    await assert.rejects(leverBlocageManuel(sansBase, { auteur: 'equipe@exemple.test', role: 'equipe', id: 1, dossierId: 1, verifie: true }), refus('reserve_admin'));
    await assert.rejects(leverBlocageManuel(sansBase, { auteur: 'admin@exemple.test', role: 'admin', id: 1, dossierId: 1, verifie: false }), refus('verification_requise'));
    assert.equal(CLE_LEVEE_MANUEL, 'envoi_manuel_leve');
  });

  it('lectures : réglages par clés exactes, journal le plus récent d\'abord', () => {
    const q = requeteReglagesReglables(db).toSQL();
    assert.deepEqual(q.params, [...CLES_REGLABLES]);
    assert.match(requeteJournal(db, 50).toSQL().sql, /from "journal_reglages" order by "journal_reglages"\."id" desc limit \$1$/);
  });
});

describe('migration 0012 : additive', () => {
  it('deux tables neuves et un index, rien de modifié ni de supprimé ; aucune colonne de donnée personnelle', () => {
    const sql = readFileSync(new URL('./migrations/0012_reglages_et_futurlog.sql', import.meta.url), 'utf8');
    const ordres = sql.split('--> statement-breakpoint').map((o) => o.trim().split(/\s+/).slice(0, 3).join(' '));
    assert.deepEqual(ordres, ['CREATE TABLE "etats_futurlog"', 'CREATE TABLE "journal_reglages"', 'CREATE INDEX "journal_reglages_le"']);
    assert.doesNotMatch(sql, /\b(ALTER|DROP|DELETE|UPDATE)\b/);
    assert.deepEqual([...sql.matchAll(/^\s+"([a-z_]+)" /gm)].map((m) => m[1]), ['commande', 'expeditions', 'vu_le', 'id', 'le', 'auteur', 'cle', 'avant', 'apres', 'motif']);
  });
});

// Lot U7 : enquête par dossier (lot IA-2, store/enquetes.ts) réglable depuis l'application, par l'administration seule, dans les deux sens (brief
// U7 : « admin seulement ») : l'équipe ne l'ouvre ni ne la coupe. Même clé et même règle que la lecture du passage : `oui` ouvre, tout le reste
// (absent compris) est coupé.
describe('lot U7 : enquete_active réglable par l\'administration seule (ouvrir et couper)', () => {
  it('même clé que core/enquete.ts ; valeurs oui et non seulement ; ouvrir = départ, couper = arrêt', () => {
    assert.ok(CLES_REGLABLES.includes(CLE_INTERRUPTEUR));
    assert.equal(valeurEffective('enquete_active', null), 'non');
    assert.equal(valeurEffective('enquete_active', 'oui'), 'oui');
    assert.equal(valeurEffective('enquete_active', 'Oui'), 'non'); // comme enqueteActive : seul `oui` ouvre
    assert.equal(validerReglage('enquete_active', 'oui'), 'oui');
    assert.equal(validerReglage('enquete_active', 'non'), 'non');
    for (const v of ['Oui', '', 'true', ' oui']) assert.throws(() => validerReglage('enquete_active', v), refus('valeur_invalide'), v);
    assert.equal(sensDuChangement('enquete_active', null, 'oui'), 'depart');
    assert.equal(sensDuChangement('enquete_active', 'oui', 'non'), 'arret');
  });

  it('équipe : ouvrir et couper refusés sans écriture ; admin : ouvrir et couper écrivent', async () => {
    const d = { auteur: 'equipe@exemple.test', confirme: true, verifie: false, cle: 'enquete_active' };
    const refuse = baseFactice(null);
    await assert.rejects(changerReglage(refuse.base, { ...d, role: 'equipe', valeur: 'oui' }), refus('reserve_admin'));
    assert.deepEqual(refuse.insertions, []);
    const coupeRefuse = baseFactice('oui');
    await assert.rejects(changerReglage(coupeRefuse.base, { ...d, role: 'equipe', valeur: 'non' }), refus('reserve_admin'));
    assert.deepEqual(coupeRefuse.insertions, []);
    const ouvre = baseFactice(null);
    assert.equal((await changerReglage(ouvre.base, { ...d, role: 'admin', valeur: 'oui' })).issue, 'change');
    const coupe = baseFactice('oui');
    assert.equal((await changerReglage(coupe.base, { ...d, role: 'admin', valeur: 'non' })).issue, 'change');
  });
});

// Lot IA-5 : proposition de réponse en ombre (core/proposition.ts) : même clé que le proposeur, même règle que l'enquête (admin dans les deux sens).
describe('lot IA-5 : proposition_active réglable par l\'administration seule (ouvrir et couper)', () => {
  it('même clé que core/proposition.ts ; seul oui ouvre ; ouvrir = départ, couper = arrêt', () => {
    assert.equal(CLE_PROPOSITION, CLE_PROPOSITION_CORE);
    assert.ok(CLES_REGLABLES.includes(CLE_PROPOSITION_CORE));
    assert.equal(valeurEffective('proposition_active', null), 'non');
    assert.equal(valeurEffective('proposition_active', 'oui'), 'oui');
    assert.equal(valeurEffective('proposition_active', 'Oui'), 'non');
    for (const v of ['Oui', '', 'true', ' oui']) assert.throws(() => validerReglage('proposition_active', v), refus('valeur_invalide'), v);
    assert.equal(sensDuChangement('proposition_active', null, 'oui'), 'depart');
    assert.equal(sensDuChangement('proposition_active', 'oui', 'non'), 'arret');
  });

  it('équipe : ouvrir et couper refusés sans écriture ; admin : ouvrir et couper écrivent', async () => {
    const d = { auteur: 'equipe@exemple.test', confirme: true, verifie: false, cle: 'proposition_active' };
    const refuse = baseFactice(null);
    await assert.rejects(changerReglage(refuse.base, { ...d, role: 'equipe', valeur: 'oui' }), refus('reserve_admin'));
    assert.deepEqual(refuse.insertions, []);
    const coupeRefuse = baseFactice('oui');
    await assert.rejects(changerReglage(coupeRefuse.base, { ...d, role: 'equipe', valeur: 'non' }), refus('reserve_admin'));
    assert.deepEqual(coupeRefuse.insertions, []);
    assert.equal((await changerReglage(baseFactice(null).base, { ...d, role: 'admin', valeur: 'oui' })).issue, 'change');
    assert.equal((await changerReglage(baseFactice('oui').base, { ...d, role: 'admin', valeur: 'non' })).issue, 'change');
  });
});

// Sous-catégorie de « Autre » : même clé que le classifieur de fin de passage, même règle que l'enquête (admin dans les deux sens, absent = coupé).
describe('sous_categorie_active réglable par l\'administration seule (ouvrir et couper)', () => {
  it('même clé que core/sous-categorie-codes.ts ; seul oui ouvre ; ouvrir = départ, couper = arrêt', () => {
    assert.equal(CLE_SOUS_CATEGORIE, CLE_SOUS_CATEGORIE_CODES);
    assert.ok(CLES_REGLABLES.includes(CLE_SOUS_CATEGORIE_CODES));
    assert.equal(valeurEffective('sous_categorie_active', null), 'non');
    assert.equal(valeurEffective('sous_categorie_active', 'oui'), 'oui');
    assert.equal(valeurEffective('sous_categorie_active', 'Oui'), 'non');
    for (const v of ['Oui', '', 'true', ' oui']) assert.throws(() => validerReglage('sous_categorie_active', v), refus('valeur_invalide'), v);
    assert.equal(sensDuChangement('sous_categorie_active', null, 'oui'), 'depart');
    assert.equal(sensDuChangement('sous_categorie_active', 'oui', 'non'), 'arret');
  });

  it('équipe : ouvrir et couper refusés sans écriture ; admin : écrit', async () => {
    const d = { auteur: 'equipe@exemple.test', confirme: true, verifie: false, cle: 'sous_categorie_active' };
    const refuse = baseFactice(null);
    await assert.rejects(changerReglage(refuse.base, { ...d, role: 'equipe', valeur: 'oui' }), refus('reserve_admin'));
    assert.deepEqual(refuse.insertions, []);
    const coupeRefuse = baseFactice('oui');
    await assert.rejects(changerReglage(coupeRefuse.base, { ...d, role: 'equipe', valeur: 'non' }), refus('reserve_admin'));
    assert.equal((await changerReglage(baseFactice(null).base, { ...d, role: 'admin', valeur: 'oui' })).issue, 'change');
  });
});

// Juge de l'ombre (H12 e, lot J1, jobs/juge-ombre.ts) : fait travailler l'IA ; administration dans les deux sens, absent = coupé.
describe('juge_actif réglable par l\'administration seule (ouvrir et couper)', () => {
  it('seul oui ouvre ; absent = non ; Oui refusé', () => {
    assert.equal(CLE_JUGE, 'juge_actif');
    assert.equal(valeurEffective(CLE_JUGE, null), 'non');
    assert.equal(valeurEffective(CLE_JUGE, 'oui'), 'oui');
    assert.equal(valeurEffective(CLE_JUGE, 'Oui'), 'non');
    for (const v of ['Oui', '', 'true', ' oui']) assert.throws(() => validerReglage(CLE_JUGE, v), refus('valeur_invalide'), v);
  });
  it('équipe : ouvrir et couper refusés sans écriture ; admin : écrit', async () => {
    const d = { auteur: 'equipe@exemple.test', confirme: true, verifie: false, cle: CLE_JUGE };
    const refuse = baseFactice(null);
    await assert.rejects(changerReglage(refuse.base, { ...d, role: 'equipe', valeur: 'oui' }), refus('reserve_admin'));
    assert.deepEqual(refuse.insertions, []);
    const coupeRefuse = baseFactice('oui');
    await assert.rejects(changerReglage(coupeRefuse.base, { ...d, role: 'equipe', valeur: 'non' }), refus('reserve_admin'));
    assert.deepEqual(coupeRefuse.insertions, []);
    assert.equal((await changerReglage(baseFactice(null).base, { ...d, role: 'admin', valeur: 'oui' })).issue, 'change');
    assert.equal((await changerReglage(baseFactice('oui').base, { ...d, role: 'admin', valeur: 'non' })).issue, 'change');
  });
});

// Réponses passées de l'équipe dans la base (H12 h, lot K9, jobs/connaissance-boite.ts) : lit la boîte Gmail ; administration dans les deux sens,
// absent = coupé, valeur inconnue illisible.
describe('connaissance_boite_active réglable par l\'administration seule (ouvrir et couper)', () => {
  it('seul oui ouvre ; absent = non ; toute autre valeur refusée', () => {
    assert.equal(valeurEffective('connaissance_boite_active', null), 'non');
    assert.equal(valeurEffective('connaissance_boite_active', 'oui'), 'oui');
    assert.throws(() => valeurEffective('connaissance_boite_active', 'Oui'));
    for (const v of ['Oui', '', 'true', ' oui']) assert.throws(() => validerReglage('connaissance_boite_active', v), refus('valeur_invalide'), v);
  });
  it('équipe : ouvrir et couper refusés sans écriture ; admin : écrit', async () => {
    const d = { auteur: 'equipe@exemple.test', confirme: true, verifie: false, cle: 'connaissance_boite_active' };
    const refuse = baseFactice(null);
    await assert.rejects(changerReglage(refuse.base, { ...d, role: 'equipe', valeur: 'oui' }), refus('reserve_admin'));
    assert.deepEqual(refuse.insertions, []);
    const coupeRefuse = baseFactice('oui');
    await assert.rejects(changerReglage(coupeRefuse.base, { ...d, role: 'equipe', valeur: 'non' }), refus('reserve_admin'));
    assert.deepEqual(coupeRefuse.insertions, []);
    assert.equal((await changerReglage(baseFactice(null).base, { ...d, role: 'admin', valeur: 'oui' })).issue, 'change');
    assert.equal((await changerReglage(baseFactice('oui').base, { ...d, role: 'admin', valeur: 'non' })).issue, 'change');
  });
});

// REPONSES-EXEMPLE-IA-1219 : les réponses de l'équipe comme exemples de la réponse préparée. ABSENTE = OUVERTE ; toute valeur autre que `oui` coupe ;
// l'équipe coupe, l'administration rouvre.
describe('reponses_exemples_ia : absente ouverte, l\'équipe coupe, l\'administration rouvre', () => {
  it('absente ou oui = ouverte ; toute autre valeur = coupée ; ouvrir = départ, couper = arrêt', () => {
    assert.ok(CLES_REGLABLES.includes('reponses_exemples_ia'));
    assert.equal(valeurEffective('reponses_exemples_ia', null), 'oui');
    assert.equal(valeurEffective('reponses_exemples_ia', 'oui'), 'oui');
    for (const v of ['non', 'Oui', '', 'true', ' oui']) assert.equal(valeurEffective('reponses_exemples_ia', v), 'non', v);
    assert.equal(sensDuChangement('reponses_exemples_ia', null, 'non'), 'arret');
    assert.equal(sensDuChangement('reponses_exemples_ia', 'non', 'oui'), 'depart');
  });
  it('équipe : couper écrit le réglage ; rouvrir refusé sans écriture ; admin : rouvre', async () => {
    const d = { auteur: 'equipe@exemple.test', confirme: true, verifie: false, cle: 'reponses_exemples_ia' };
    assert.deepEqual(await changerReglage(baseFactice(null).base, { ...d, role: 'equipe', valeur: 'non' }), { issue: 'change', avant: null, apres: 'non' });
    const rouvre = baseFactice('non');
    await assert.rejects(changerReglage(rouvre.base, { ...d, role: 'equipe', valeur: 'oui' }), refus('reserve_admin'));
    assert.deepEqual(rouvre.insertions, []);
    assert.equal((await changerReglage(baseFactice('non').base, { ...d, role: 'admin', valeur: 'oui' })).issue, 'change');
  });
});

// Lecture des pièces jointes par l'IA (consigne de Brow.X, 2026-11-15) : ABSENTE = OUVERTE ; toute valeur autre que `oui` coupe. Couper : toute l'équipe ;
// rouvrir : administration seule. Jamais dans la liste « administration dans les deux sens ».
describe('lecture_pieces_active : absente ouverte, l\'équipe coupe, l\'administration rouvre', () => {
  it('même clé que le routeur ; absente ou oui = ouverte ; toute autre valeur = coupée, sans lever ; ouvrir = départ, couper = arrêt', () => {
    assert.equal(CLE_LECTURE_PIECES_ROUTEUR, 'lecture_pieces_active');
    assert.ok(CLES_REGLABLES.includes(CLE_LECTURE_PIECES_ROUTEUR));
    assert.equal(valeurEffective('lecture_pieces_active', null), 'oui');
    assert.equal(valeurEffective('lecture_pieces_active', 'oui'), 'oui');
    for (const v of ['non', 'Oui', '', 'true', ' oui', 'ouvert']) assert.equal(valeurEffective('lecture_pieces_active', v), 'non', v);
    assert.equal(validerReglage('lecture_pieces_active', 'non'), 'non');
    assert.equal(validerReglage('lecture_pieces_active', 'oui'), 'oui');
    for (const v of ['Oui', '', 'true', ' oui']) assert.throws(() => validerReglage('lecture_pieces_active', v), refus('valeur_invalide'), v);
    assert.equal(sensDuChangement('lecture_pieces_active', null, 'non'), 'arret');
    assert.equal(sensDuChangement('lecture_pieces_active', 'non', 'oui'), 'depart');
  });

  it('équipe : couper écrit le réglage et sa ligne de journal ; rouvrir refusé sans écriture ; admin : rouvre', async () => {
    const d = { auteur: 'equipe@exemple.test', confirme: true, verifie: false, cle: 'lecture_pieces_active' };
    const coupe = baseFactice(null);
    assert.deepEqual(await changerReglage(coupe.base, { ...d, role: 'equipe', valeur: 'non' }), { issue: 'change', avant: null, apres: 'non' });
    assert.ok(coupe.insertions.some((x) => x.includes('"cle":"lecture_pieces_active"') && x.includes('"auteur":"equipe@exemple.test"')), 'journalisé');
    const rouvre = baseFactice('non');
    await assert.rejects(changerReglage(rouvre.base, { ...d, role: 'equipe', valeur: 'oui' }), refus('reserve_admin'));
    assert.deepEqual(rouvre.insertions, []);
    // Valeur inconnue en base (coupée) : la rouvrir reste réservée à l'administration.
    await assert.rejects(changerReglage(baseFactice('peut-etre').base, { ...d, role: 'equipe', valeur: 'oui' }), refus('reserve_admin'));
    assert.equal((await changerReglage(baseFactice('non').base, { ...d, role: 'admin', valeur: 'oui' })).issue, 'change');
    assert.deepEqual(await changerReglage(baseFactice(null).base, { ...d, role: 'admin', valeur: 'oui' }), { issue: 'inchange' }, 'absente = déjà ouverte');
  });
});

const BRUTE_U7 = process.env.SAV_TEST_DATABASE_URL;
const URL_U7 = BRUTE_U7 && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE_U7) ? BRUTE_U7 : undefined;
describe('lot U7 : enquete_active relu par la lecture du passage (base réelle)', { skip: URL_U7 ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let b: Base;
  before(async () => {
    b = ouvrir(URL_U7!);
    await b.sql`delete from parametres where cle = 'enquete_active'`;
    await b.sql`delete from journal_reglages where cle = 'enquete_active'`;
  });
  after(async () => {
    if (b === undefined) return;
    await b.sql`delete from parametres where cle = 'enquete_active'`;
    await b.sql.end();
  });
  const d = { auteur: 'admin@exemple.test', confirme: true, verifie: false, cle: 'enquete_active' };

  it('absent : coupé ; ouvert par l\'admin : enqueteActive vrai ; l\'équipe ne peut ni l\'ouvrir ni la couper ; coupé par l\'admin : faux', async () => {
    assert.equal(await enqueteActive(b.db), false);
    await assert.rejects(changerReglage(b.db, { ...d, role: 'equipe', valeur: 'oui' }), refus('reserve_admin'));
    assert.equal(await enqueteActive(b.db), false);
    await changerReglage(b.db, { ...d, role: 'admin', valeur: 'oui' });
    assert.equal(await enqueteActive(b.db), true);
    await assert.rejects(changerReglage(b.db, { ...d, auteur: 'equipe@exemple.test', role: 'equipe', valeur: 'non' }), refus('reserve_admin'));
    assert.equal(await enqueteActive(b.db), true);
    await changerReglage(b.db, { ...d, role: 'admin', valeur: 'non' });
    assert.equal(await enqueteActive(b.db), false);
    const journal = await b.sql`select auteur, avant, apres from journal_reglages where cle = 'enquete_active' order by id`;
    assert.deepEqual(journal.map((l) => [l.auteur, l.avant, l.apres]), [['admin@exemple.test', null, 'oui'], ['admin@exemple.test', 'oui', 'non']]);
  });
});

const BRUTE_PIECES = process.env.SAV_TEST_DATABASE_URL;
const URL_PIECES = BRUTE_PIECES && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE_PIECES) ? BRUTE_PIECES : undefined;
describe('lecture_pieces_active relu par la lecture du passage (base réelle)', { skip: URL_PIECES ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let b: Base;
  const nettoyer = async () => {
    await b.sql`delete from parametres where cle = 'lecture_pieces_active'`;
    await b.sql`delete from journal_reglages where cle = 'lecture_pieces_active'`;
  };
  before(async () => { b = ouvrir(URL_PIECES!); await nettoyer(); });
  after(async () => { if (b === undefined) return; await nettoyer(); await b.sql.end(); });
  const d = { confirme: true, verifie: false, cle: 'lecture_pieces_active' };

  it('absente : ouverte ; l\'équipe coupe (journal) ; l\'équipe ne rouvre pas ; l\'admin rouvre ; valeur inconnue : coupée', async () => {
    assert.equal(await lecturePiecesOuverte(b.db), true);
    await changerReglage(b.db, { ...d, auteur: 'equipe@exemple.test', role: 'equipe', valeur: 'non' });
    assert.equal(await lecturePiecesOuverte(b.db), false);
    await assert.rejects(changerReglage(b.db, { ...d, auteur: 'equipe@exemple.test', role: 'equipe', valeur: 'oui' }), refus('reserve_admin'));
    assert.equal(await lecturePiecesOuverte(b.db), false);
    await changerReglage(b.db, { ...d, auteur: 'admin@exemple.test', role: 'admin', valeur: 'oui' });
    assert.equal(await lecturePiecesOuverte(b.db), true);
    const journal = await b.sql`select auteur, avant, apres from journal_reglages where cle = 'lecture_pieces_active' order by id`;
    assert.deepEqual(journal.map((l) => [l.auteur, l.avant, l.apres]), [['equipe@exemple.test', null, 'non'], ['admin@exemple.test', 'non', 'oui']]);
    await b.sql`update parametres set valeur = 'peut-etre' where cle = 'lecture_pieces_active'`;
    assert.equal(await lecturePiecesOuverte(b.db), false);
  });
});

// Lot 3, tranche 2 : moteur de conversation (core/moteur.ts), coupé par défaut ; ouvrir et couper réservés à l'administration.
describe('lot 3, tranche 2 : moteur_actif réglable par l\'administration seule, absent = coupé', () => {
  it('même clé que le catalogue du routeur ; absent, vide ou toute valeur autre que oui : coupé ; même lecture que le moteur', () => {
    assert.equal(CLE_MOTEUR, CLE_MOTEUR_ROUTEUR);
    assert.ok(CLES_REGLABLES.includes(CLE_MOTEUR_ROUTEUR));
    for (const brute of [null, '', 'non', 'Oui', 'oui ', 'true']) {
      assert.equal(valeurEffective(CLE_MOTEUR, brute), 'non', String(brute));
      assert.equal(moteurOuvertDeValeur(brute), false, String(brute));
    }
    assert.equal(valeurEffective(CLE_MOTEUR, 'oui'), 'oui');
    assert.equal(moteurOuvertDeValeur('oui'), true);
    for (const v of ['Oui', '', 'true', ' oui']) assert.throws(() => validerReglage(CLE_MOTEUR, v), refus('valeur_invalide'), v);
  });
  it('équipe : ouvrir et couper refusés sans écriture ; admin : ouvrir et couper écrivent', async () => {
    const d = { auteur: 'equipe@exemple.test', confirme: true, verifie: false, cle: CLE_MOTEUR };
    const refuse = baseFactice(null);
    await assert.rejects(changerReglage(refuse.base, { ...d, role: 'equipe', valeur: 'oui' }), refus('reserve_admin'));
    assert.deepEqual(refuse.insertions, []);
    const coupeRefuse = baseFactice('oui');
    await assert.rejects(changerReglage(coupeRefuse.base, { ...d, role: 'equipe', valeur: 'non' }), refus('reserve_admin'));
    assert.deepEqual(coupeRefuse.insertions, []);
    assert.equal((await changerReglage(baseFactice(null).base, { ...d, role: 'admin', valeur: 'oui' })).issue, 'change');
    assert.equal((await changerReglage(baseFactice('oui').base, { ...d, role: 'admin', valeur: 'non' })).issue, 'change');
  });
});

describe('ECHEANCE-BRANCHEMENT : echeances_actives réservé à l\'administration dans les deux sens ; REGLAGES-DELAIS-ECRAN : délai réglable par l\'équipe', () => {
  it('équipe : ouvrir et couper les échéances refusés sans écriture ; admin : les deux écrivent ; équipe : le délai s\'écrit dans les deux sens', async () => {
    const d = { auteur: 'equipe@exemple.test', confirme: true, verifie: false, cle: 'echeances_actives' };
    const ouvrir = baseFactice(null);
    await assert.rejects(changerReglage(ouvrir.base, { ...d, role: 'equipe', valeur: 'oui' }), refus('reserve_admin'));
    assert.deepEqual(ouvrir.insertions, []);
    const couper = baseFactice('oui');
    await assert.rejects(changerReglage(couper.base, { ...d, role: 'equipe', valeur: 'non' }), refus('reserve_admin'));
    assert.deepEqual(couper.insertions, []);
    assert.equal((await changerReglage(baseFactice(null).base, { ...d, role: 'admin', valeur: 'oui' })).issue, 'change');
    assert.equal((await changerReglage(baseFactice('oui').base, { ...d, role: 'admin', valeur: 'non' })).issue, 'change');
    const delai = { ...d, cle: 'relance_delai_jours_ouvres', role: 'equipe' as const };
    assert.equal((await changerReglage(baseFactice(null).base, { ...delai, valeur: '6' })).issue, 'change');
    assert.equal((await changerReglage(baseFactice('6').base, { ...delai, valeur: '2' })).issue, 'change');
  });
});

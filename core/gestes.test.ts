// Écritures de H12 b : règles pures (core/gestes.ts, core/gestes-positions.ts). Conception `h12/ecritures.md` §5, §8, §10, §11. Données synthétiques
// seulement (n° fictifs, aucun texte de cliente réelle).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  CONSTATS_CLIC, CONSTATS_GESTE, ETAPES_GESTE, ETATS_GESTE, ETATS_OUVERTS_GESTE, VOIES_GESTE, articlesRenvoyes, conclureGeste, conclureRenvoi, constatDuSuivi, CONSTATS_RENVOI, horsCommande, variantesDuBrouillon,
  PHRASE_CONSTAT_LU, effetReel, etapeInitiale, etapeParUnePersonne, preuveAPoser, etapeSuivante, gestePermis, lignesDuRenvoi, plafondsPermis, porteReponseGeste, preparationReelle,
  nomTransporteur, renvoiMainConforme, leveeDuGesteConclu, PREPARE_PAR_CONSTAT_LU, PREPARE_PAR_SERVICE, articlesManquants, reponseDuRenvoi,
} from './gestes.ts';
import type { LigneOrigine } from './gestes.ts';
import { ETATS_RETOUR_DEMANDABLE } from './gestes.ts';
import { ETATS_COLIS_TROP_TARD } from './route.ts';
import type { EntreeConclusion, EtatReglages, FaitsShopifyGeste, PorteReponse, ReglagesPorte, RelectureGeste } from './gestes.ts';
import * as positions from './gestes-positions.ts';
import {
  AUCUNE_PREUVE, CLES_GESTES, CLES_POSITION, CLES_PREUVES_LISTE, CLES_PLAFONDS, CLES_PLAFONDS_BASE, CLE_GESTE_REPONSE_BASE, DEFAUTS_POSITION, DEFAUT_BASE_PAR_JOUR, DEFAUT_BASE_PAR_PASSAGE,
  POSITIONS_GESTE, TYPES_GESTE, SANS_PLAFOND, plafondRemboursementDeValeur, CLE_RENVOI_APRES_PERTE, CLE_REMBOURSEMENT_PERIMETRE, PERIMETRES_REMBOURSEMENT, perimetreRemboursementDeValeur, disjoncteurGestesOuvert, ecritureProtegee, renvoiApresPerteDeValeur, CLE_MANQUE_PAR_LIGNES, manqueParLignesDeValeur, CLE_RENVOI_SUR_MANQUE, renvoiSurManqueDeValeur, CLE_MOTEUR_ENVOI, CLE_BROUILLONS_OUVERTS, CODES_BROUILLONS, moteurEnvoiDeValeur, brouillonsOuvertsDeValeur, plafondActionDeValeur, plafondBaseDeValeur, positionDeValeur, preuveDeValeur,
} from './gestes-positions.ts';
import { CLE_GESTE_REPONSE_BASE as CLE_BASE_CONNAISSANCE, POSITIONS_GESTE as POSITIONS_BASE } from '../store/connaissance-reglages.ts';
import { rendreNouveauDe } from './modeles.ts';
import { BROUILLONS_BROWX } from './route/types.ts';
import { compteurBase, DEFAUT_BASE_PAR_JOUR as JOUR_REPONSE, DEFAUT_BASE_PAR_PASSAGE as PASSAGE_REPONSE } from './connaissance-reponse.ts';

const SHOPIFY: FaitsShopifyGeste = { annulee: false, expedition: 'UNFULFILLED', financier: 'PAID', rembourse: false, retour: false };
const annulation = (p: Partial<Extract<EntreeConclusion, { demande: 'annulation' }>> = {}): EntreeConclusion => ({
  demande: 'annulation', motifRouteur: 'intention_annulation_sans_flux', voieIdentite: 1, intentionA: 'annulation', intentionB: 'annulation',
  texte: 'Bonjour, je souhaite annuler ma commande 15432. Merci', numero: '#15432', noms: [], commandesAncrees: 1, lexiqueAdresse: false,
  futurlog: { etat: 1, colis: false }, shopify: SHOPIFY, ...p,
});
const modification = (p: Partial<Extract<EntreeConclusion, { demande: 'modification' }>> = {}): EntreeConclusion => ({
  demande: 'modification', motifRouteur: 'intention_modification_sans_flux', voieIdentite: 1, intentionA: 'modification', intentionB: 'modification',
  texte: 'Bonjour, je me suis trompée d\'adresse de livraison pour la commande 15432.', numero: '#15432', noms: [], commandesAncrees: 1, lexiqueAdresse: true,
  futurlog: { etat: 1, colis: false }, shopify: SHOPIFY, ...p,
});
const aucun = (e: EntreeConclusion) => { const c = conclureGeste(e); return 'aucun' in c ? c.aucun : `geste:${c.type}:${c.voie}`; };

describe('positions et clés des actions (H12 f, H13)', () => {
  it('cinq gestes (tva : FACTURE-1201 ; retour : F9-TICKET-RETOUR-1202), trois positions identiques au contrat de la base de connaissance ; valeur inconnue lève', () => {
    assert.deepEqual([...TYPES_GESTE], ['annulation', 'adresse', 'renvoi', 'tva', 'retour']); // retour : F9-TICKET-RETOUR-1202
    assert.deepEqual([...POSITIONS_GESTE], [...POSITIONS_BASE]);
    assert.equal(CLE_GESTE_REPONSE_BASE, CLE_BASE_CONNAISSANCE);
    assert.deepEqual(Object.values(CLES_GESTES), ['geste_annulation', 'geste_adresse', 'geste_renvoi', 'geste_tva', 'geste_retour']);
    assert.deepEqual([...CLES_POSITION], ['geste_annulation', 'geste_adresse', 'geste_renvoi', 'geste_tva', 'geste_retour', 'geste_remboursement', 'geste_reponse_base']);
    for (const c of CLES_POSITION) for (const p of POSITIONS_GESTE) assert.equal(positionDeValeur(c, p), p, c);
    for (const v of ['', 'Auto', 'confirmation', 'oui']) assert.throws(() => positionDeValeur('geste_annulation', v), /position inconnue/, v);
    assert.throws(() => positionDeValeur('geste_inconnu', null), /clé de position inconnue/);
  });
  it('H13 : absent = annulation préparée puis confirmée, remboursement validé par une personne, tout le reste coupé', () => {
    assert.deepEqual(Object.fromEntries(CLES_POSITION.map((c) => [c, positionDeValeur(c, null)])), {
      geste_annulation: 'confirme', geste_adresse: 'coupe', geste_renvoi: 'coupe', geste_tva: 'confirme', geste_retour: 'confirme', geste_remboursement: 'confirme', geste_reponse_base: 'coupe',
    });
    assert.deepEqual(Object.keys(DEFAUTS_POSITION).sort(), [...CLES_POSITION].sort());
  });
  it('H13 : plus aucune constante de fermeture (MESURES_LEVEES retirée) ; preuves absentes = non acquises ; seule « oui » les pose', () => {
    assert.equal('MESURES_LEVEES' in positions, false);
    assert.deepEqual(AUCUNE_PREUVE, { ordercancel: false, ordercreate: false, refundcreate: false, orderupdate: false });
    assert.deepEqual([...CLES_PREUVES_LISTE], ['preuve_ordercancel_sans_remboursement', 'preuve_ordercreate_jeton', 'preuve_refundcreate', 'preuve_orderupdate_tva']);
    assert.equal(preuveDeValeur(null), false);
    assert.equal(preuveDeValeur('oui'), true);
    assert.equal(preuveDeValeur('non'), false, 'retirée par l\'administration');
    for (const v of ['Non', 'Oui', '1', '']) assert.throws(() => preuveDeValeur(v), /preuve/, v);
  });
  it('plafonds : absents = null (jamais l\'infini) ; bornes ; valeur illisible lève', () => {
    for (const c of CLES_PLAFONDS) {
      assert.equal(plafondActionDeValeur(c, null), null, c);
      assert.equal(plafondActionDeValeur(c, 'aucun'), null, `${c} retiré`);
    }
    assert.equal(plafondActionDeValeur('gestes_max_par_jour', '50'), 50);
    assert.throws(() => plafondActionDeValeur('gestes_max_par_jour', '51'), /hors bornes/);
    assert.equal(plafondActionDeValeur('remboursement_auto_max_centimes', '100000'), 100000);
    assert.throws(() => plafondActionDeValeur('remboursement_auto_max_centimes', '100001'), /hors bornes/);
    // H13, fin (§4) : la borne du plafond propre à l'automatique passe de 30 à 100 (l'effectif est le plus petit des deux plafonds du jour).
    assert.equal(plafondActionDeValeur('reponse_base_auto_max_jour', '100'), 100);
    assert.throws(() => plafondActionDeValeur('reponse_base_auto_max_jour', '101'), /hors bornes/);
    for (const v of ['0', '-1', '1.5', ' 5', '05', 'Aucun', '']) assert.throws(() => plafondActionDeValeur('gestes_max_par_jour', v), /plafond/, v);
    assert.throws(() => plafondActionDeValeur('plafond_inconnu', '5'), /clé inconnue/);
  });
  it('« sans plafond » : valeur explicite des deux plafonds du remboursement seulement ; vide et « aucun » restent coupés', () => {
    for (const c of ['remboursement_auto_max_centimes', 'remboursement_auto_max_jour_centimes']) {
      assert.equal(plafondRemboursementDeValeur(c, 'sans_plafond'), SANS_PLAFOND, c);
      assert.equal(plafondRemboursementDeValeur(c, null), null, `${c} absent : coupé`);
      assert.equal(plafondRemboursementDeValeur(c, 'aucun'), null, `${c} retiré : coupé`);
      assert.equal(plafondRemboursementDeValeur(c, '5000'), 5000, `${c} nombre : inchangé`);
      assert.throws(() => plafondRemboursementDeValeur(c, '100001'), /hors bornes/);
      assert.throws(() => plafondActionDeValeur(c, 'sans_plafond'), /plafond/, `${c} : la lecture générale ne l'accepte pas`);
    }
    for (const c of CLES_PLAFONDS.filter((x) => !x.startsWith('remboursement_auto'))) {
      assert.throws(() => plafondRemboursementDeValeur(c, 'sans_plafond'), /clé inconnue/, `${c} : jamais « sans plafond »`);
      assert.throws(() => plafondActionDeValeur(c, 'sans_plafond'), /plafond/, c);
    }
    assert.equal(ecritureProtegee('remboursement_auto_max_centimes', 'sans_plafond'), true, 'administration, panneau, journal');
    assert.equal(ecritureProtegee('remboursement_auto_max_jour_centimes', 'sans_plafond'), true);
    // Aucun défaut ne le pose : un plafond absent se lit null.
    assert.equal(plafondRemboursementDeValeur('remboursement_auto_max_jour_centimes', null), null);
  });
  it('disjoncteur des actions : absent ou fermé = fermé ; ouvert ; illisible lève', () => {
    assert.equal(disjoncteurGestesOuvert(null), false);
    assert.equal(disjoncteurGestesOuvert('ferme'), false);
    assert.equal(disjoncteurGestesOuvert('ouvert'), true);
    assert.throws(() => disjoncteurGestesOuvert('Ouvert'), /inconnue/);
  });
  it('écriture protégée : preuves, plafonds, et `auto` de toute clé de position ; le reste non', () => {
    for (const c of CLES_PREUVES_LISTE) assert.equal(ecritureProtegee(c, 'oui'), true, c);
    for (const c of CLES_PLAFONDS) assert.equal(ecritureProtegee(c, '5'), true, c);
    for (const c of CLES_POSITION) {
      assert.equal(ecritureProtegee(c, 'auto'), true, c);
      assert.equal(ecritureProtegee(c, 'confirme'), false, c);
    }
    for (const [c, v] of [['envoi_actif', 'oui'], ['mode_cron', 'envoi'], ['disjoncteur_gestes', 'ferme']]) assert.equal(ecritureProtegee(c!, v!), false, c);
    // H13, fin (§5.2) : réexpédition après une perte, réglage d'argent : protégée dans les deux sens.
    for (const v of ['oui', 'non']) assert.equal(ecritureProtegee(CLE_RENVOI_APRES_PERTE, v), true, v);
    for (const v of ['oui', 'non']) assert.equal(ecritureProtegee(CLE_MANQUE_PAR_LIGNES, v), true, `R10b ${v} : administration dans les deux sens`);
    for (const v of ['oui', 'non']) assert.equal(ecritureProtegee(CLE_RENVOI_SUR_MANQUE, v), true, `V2 ${v} : administration dans les deux sens`);
    for (const v of ['oui', 'non']) assert.equal(ecritureProtegee(positions.CLE_CONSTAT_LU_FUTURLOG, v), true, `V3a ${v} : administration dans les deux sens`);
    // H13 : périmètre du remboursement par le service, réglage d'argent : protégé dans les deux sens.
    for (const v of PERIMETRES_REMBOURSEMENT) assert.equal(ecritureProtegee(CLE_REMBOURSEMENT_PERIMETRE, v), true, v);
    // V4 : `envoi` et un code de brouillon ajouté sont protégés ; revenir à l'ombre ou vider la liste ne l'est pas (retirer un code : jugé d'après l'avant, store/reglages.ts).
    assert.deepEqual([ecritureProtegee(CLE_MOTEUR_ENVOI, 'envoi'), ecritureProtegee(CLE_MOTEUR_ENVOI, 'ombre')], [true, false]);
    assert.deepEqual([ecritureProtegee(CLE_BROUILLONS_OUVERTS, 'T19'), ecritureProtegee(CLE_BROUILLONS_OUVERTS, 'T19,T22'), ecritureProtegee(CLE_BROUILLONS_OUVERTS, '')], [true, true, false]);
  });
  it('lot V4 : moteur_envoi (absent = ombre, `envoi`, toute autre valeur lève) et brouillons_ouverts (absent = tous ouverts, Simon 2026-11-22 ; vide = aucun ; forme canonique, code inconnu lève)', () => {
    assert.deepEqual([CLE_MOTEUR_ENVOI, CLE_BROUILLONS_OUVERTS], ['moteur_envoi', 'brouillons_ouverts']);
    assert.deepEqual([moteurEnvoiDeValeur(null), moteurEnvoiDeValeur('ombre'), moteurEnvoiDeValeur('envoi')], ['ombre', 'ombre', 'envoi']);
    for (const v of ['Envoi', 'oui', '', 'auto']) assert.throws(() => moteurEnvoiDeValeur(v), /valeur inconnue/, v);
    assert.deepEqual([brouillonsOuvertsDeValeur(null), brouillonsOuvertsDeValeur(''), brouillonsOuvertsDeValeur('T19,T22')], [['T19', 'T20', 'T21', 'T22'], [], ['T19', 'T22']]);
    for (const v of ['T22,T19', 'T19,T19', 'T18', 't19', 'T19;T20', ' T19']) assert.throws(() => brouillonsOuvertsDeValeur(v), /valeur inconnue/, v);
    // Recopie de core/route/types.ts (ce module n'importe rien) : égalité exigée.
    assert.deepEqual(CODES_BROUILLONS, BROUILLONS_BROWX);
  });
  it('périmètre du remboursement par le service : absent = annulations du service ; deux valeurs ; toute autre lève', () => {
    assert.equal(CLE_REMBOURSEMENT_PERIMETRE, 'remboursement_perimetre');
    assert.deepEqual([...PERIMETRES_REMBOURSEMENT], ['annulations_du_service', 'fiches_a_montant']);
    assert.equal(perimetreRemboursementDeValeur(null), 'annulations_du_service');
    for (const v of PERIMETRES_REMBOURSEMENT) assert.equal(perimetreRemboursementDeValeur(v), v);
    assert.throws(() => perimetreRemboursementDeValeur('toutes'), /inconnue/);
  });
  it('renvoi après une perte : absent ou `non` = non réglé ; `oui` = réglé ; toute autre valeur lève', () => {
    assert.equal(CLE_RENVOI_APRES_PERTE, 'renvoi_apres_perte');
    assert.deepEqual([renvoiApresPerteDeValeur(null), renvoiApresPerteDeValeur('non'), renvoiApresPerteDeValeur('oui')], [false, false, true]);
    assert.throws(() => renvoiApresPerteDeValeur('Oui'), /inconnue/);
    assert.equal(CLE_MANQUE_PAR_LIGNES, 'manque_prouve_par_lignes');
    assert.deepEqual([manqueParLignesDeValeur(null), manqueParLignesDeValeur('non'), manqueParLignesDeValeur('oui')], [false, false, true], 'fermé par défaut');
    assert.throws(() => manqueParLignesDeValeur('Oui'), /inconnue/);
    assert.equal(CLE_RENVOI_SUR_MANQUE, 'renvoi_sur_manque_lignes');
    assert.deepEqual([renvoiSurManqueDeValeur(null), renvoiSurManqueDeValeur('non'), renvoiSurManqueDeValeur('oui')], [false, false, true], 'V2 : fermé par défaut');
    assert.throws(() => renvoiSurManqueDeValeur('Oui'), /inconnue/);
    assert.equal(positions.CLE_CONSTAT_LU_FUTURLOG, 'constat_lu_futurlog');
    assert.deepEqual([positions.constatLuDeValeur(null), positions.constatLuDeValeur('non'), positions.constatLuDeValeur('oui')], [false, false, true], 'V3a : fermé par défaut');
    assert.throws(() => positions.constatLuDeValeur('Oui'), /inconnue/);
  });
  it('H13, fin (§4) : plafonds de la réponse tirée de la base, réglages visibles : absents = défauts 500 et 5000 (PLAFONDS-LEVES, 2026-11-24 ; anciens 5 et 30, jamais null), bornes 1000 et 10000, illisible lève', () => {
    assert.deepEqual([DEFAUT_BASE_PAR_PASSAGE, DEFAUT_BASE_PAR_JOUR], [500, 5000]); // PLAFONDS-LEVES (2026-11-24, anciens : 5 et 30)
    assert.deepEqual([PASSAGE_REPONSE, JOUR_REPONSE], [DEFAUT_BASE_PAR_PASSAGE, DEFAUT_BASE_PAR_JOUR], 'core/connaissance-reponse.ts réexporte les mêmes');
    assert.equal(compteurBase(1, 0).plafondJour, DEFAUT_BASE_PAR_JOUR);
    assert.deepEqual([...CLES_PLAFONDS_BASE], ['reponse_base_max_par_passage', 'reponse_base_max_par_jour']);
    assert.deepEqual(CLES_PLAFONDS_BASE.map((c) => plafondBaseDeValeur(c, null)), [500, 5000]);
    assert.deepEqual([plafondBaseDeValeur('reponse_base_max_par_passage', '1000'), plafondBaseDeValeur('reponse_base_max_par_jour', '10000')], [1000, 10000]);
    assert.throws(() => plafondBaseDeValeur('reponse_base_max_par_passage', '1001'), /hors bornes/);
    assert.throws(() => plafondBaseDeValeur('reponse_base_max_par_jour', '10001'), /hors bornes/);
    for (const v of ['0', 'aucun', '05', ' 5', '1.5', '']) for (const c of CLES_PLAFONDS_BASE) assert.throws(() => plafondBaseDeValeur(c, v), /plafond de la base/, `${c} ${v}`);
    assert.throws(() => plafondBaseDeValeur('reponse_base_auto_max_jour', '5'), /clé inconnue/, 'le plafond propre à l\'automatique garde son lecteur (absent = rien seul)');
    // Ni plafonds d'argent ni écriture protégée : elles font travailler l'IA, sans écriture dehors (aucun panneau).
    for (const c of CLES_PLAFONDS_BASE) {
      assert.ok(!CLES_PLAFONDS.includes(c), c);
      assert.equal(ecritureProtegee(c, '5'), false, c);
    }
  });
  it('H13, fin : plus aucune position automatique refusée par le code (AUTOMATIQUE_NON_DISPONIBLE retirée)', () => {
    assert.equal('AUTOMATIQUE_NON_DISPONIBLE' in positions, false);
  });
  it('module des positions sans import (lu par l\'application à travers store/reglages.ts)', () => {
    assert.doesNotMatch(readFileSync(new URL('./gestes-positions.ts', import.meta.url), 'utf8'), /^import /m);
  });
});

describe('conclureGeste : annulation (§5.1)', () => {
  it('H13 : états 1, 25 et 30 sans colis, Shopify non expédiée et payée : demande F6 (voie CancelOrder retirée, forme non documentée)', () => {
    assert.equal(aucun(annulation()), 'geste:annulation:ticket_f6');
    assert.deepEqual([...VOIES_GESTE], ['ticket_f6', 'ticket_f7', 'ordercreate', 'orderupdate', 'ticket_f9']);
    assert.equal(aucun(annulation({ futurlog: { etat: 25, colis: false } })), 'geste:annulation:ticket_f6');
    assert.equal(aucun(annulation({ futurlog: { etat: 30, colis: false } })), 'geste:annulation:ticket_f6');
  });
  it('30 colisé, 40, et les états qui passent aussi la sortie du routeur (6, 70, 80, 90), ou état illisible : aucun geste', () => {
    assert.equal(aucun(annulation({ futurlog: { etat: 30, colis: true } })), 'etat_futurlog');
    assert.equal(aucun(annulation({ futurlog: { etat: 1, colis: true } })), 'etat_futurlog');
    for (const etat of [6, 40, 55, 60, 70, 80, 90, null]) assert.equal(aucun(annulation({ futurlog: { etat, colis: false } })), 'etat_futurlog', String(etat));
  });
  it('autre sortie du routeur (adresse ou relais, trop tard) : aucun geste', () => {
    for (const m of ['changement_adresse_ou_relais', 'commande_deja_traitee', 'intention_modification_sans_flux']) assert.equal(aucun(annulation({ motifRouteur: m })), 'sortie_routeur', m);
  });
  it('identité hors voie 1 ; A et B en désaccord ; plusieurs commandes : aucun geste', () => {
    assert.equal(aucun(annulation({ voieIdentite: 2 })), 'identite_voie');
    assert.equal(aucun(annulation({ voieIdentite: null })), 'identite_voie');
    assert.equal(aucun(annulation({ intentionB: 'modification' })), 'intentions_divergentes');
    assert.equal(aucun(annulation({ intentionA: null, intentionB: null })), 'intentions_divergentes');
    assert.equal(aucun(annulation({ commandesAncrees: 2 })), 'plusieurs_commandes');
    assert.equal(aucun(annulation({ texte: 'Bonjour, je souhaite annuler mes deux commandes. Merci' })), 'plusieurs_commandes');
  });
  it('gardes de T13 rejouées : mot hors vocabulaire, négation, condition, remboursement mêlé, autre langue, lieu ou adresse', () => {
    assert.equal(aucun(annulation({ texte: 'Bonjour, je souhaite annuler ma commande 15432 et la faire livrer chez ma mère.' })), 'hors_vocabulaire');
    assert.equal(aucun(annulation({ texte: 'Bonjour, je ne souhaite pas annuler ma commande 15432.' })), 'hors_vocabulaire');
    assert.equal(aucun(annulation({ texte: 'Bonjour, si possible annuler ma commande 15432 sinon tant pis.' })), 'hors_vocabulaire');
    assert.equal(aucun(annulation({ texte: 'Bonjour, je souhaite annuler ma commande 15432 et être remboursée.' })), 'geste:annulation:ticket_f6', 'conséquence de l\'annulation : voir le test dédié');
    assert.equal(aucun(annulation({ texte: 'Hola, quiero cancelar mi pedido 15432 por favor, gracias.' })), 'hors_vocabulaire');
    assert.equal(aucun(annulation({ texte: 'Hello, please cancel my order 15432, thank you' })), 'geste:annulation:ticket_f6');
    assert.equal(aucun(annulation({ texte: 'Bonjour, je souhaite annuler ma commande 15432 et 15433.' })), 'hors_vocabulaire', 'seul le n° retenu est un nombre admis');
    assert.equal(aucun(annulation({ texte: 'Bonjour, je souhaite annuler ma commande 15432, je n\'en ai plus besoin.' })), 'geste:annulation:ticket_f6');
    assert.equal(aucun(annulation({ lexiqueAdresse: true })), 'adresse_ou_relais');
  });
  it('« annulez et remboursez-moi » (décisions du 2026-12-01, points 15 et 23) : le remboursement conséquence de l\'annulation suit le chemin d\'annulation ; toute autre demande d\'argent reste à l\'équipe', () => {
    const conseq = [
      'Bonjour, annulez ma commande 15432 et remboursez-moi, s\'il vous plaît.', 'Bonjour, je souhaite annuler ma commande 15432 et être remboursée. Merci',
      'Bonjour, je voudrais annuler la commande 15432. Merci de me rembourser.', 'Bonjour, annulation de la commande 15432 avec remboursement, merci',
      'Bonjour, annuler ma commande 15432 et me rembourser, merci', 'Bonjour, merci d\'annuler ma commande 15432 et le remboursement.',
    ];
    for (const texte of conseq) assert.equal(aucun(annulation({ texte })), 'geste:annulation:ticket_f6', texte);
    // L'argent qui n'est pas la conséquence de l'annulation : à l'équipe.
    for (const texte of [
      'Bonjour, remboursez-moi, annulez ma commande 15432.', // l'argent d'abord : pas une conséquence
      'Bonjour, annulez ma commande 15432 et ne me remboursez pas.', 'Bonjour, annulez ma commande 15432 et envoyez-moi un avoir.',
      'Bonjour, annulez ma commande 15432 et remboursez-moi les frais de port.', 'Bonjour, annulez ma commande 15432 et remboursez-moi 20 euros.',
      'Bonjour, annulez ma commande 15432 et remboursez-moi partiellement.', 'Bonjour, annulez ma commande 15432 et un dédommagement pour le retard.',
      'Bonjour, annulez ma commande 15432, remboursez-moi, et un geste commercial.', 'Bonjour, annulez ma commande 15432 et remboursez-moi 20 €.',
    ]) assert.equal(aucun(annulation({ texte })), 'remboursement_mele', texte);
    // Commande pas encore colisée seulement : état 30 (colisage engagé) ou colis né avec une demande d'argent : à l'équipe ; sans argent, l'état 30 passe encore (inchangé).
    const T = 'Bonjour, annulez ma commande 15432 et remboursez-moi.';
    assert.equal(aucun(annulation({ texte: T, futurlog: { etat: 25, colis: false } })), 'geste:annulation:ticket_f6');
    assert.equal(aucun(annulation({ texte: T, futurlog: { etat: 30, colis: false } })), 'remboursement_mele');
    assert.equal(aucun(annulation({ texte: T, futurlog: { etat: 1, colis: true } })), 'remboursement_mele');
    // Les autres gardes tiennent encore avec la conséquence : déjà remboursée, expédiée, paiement non encaissé, identité, mot hors vocabulaire.
    assert.equal(aucun(annulation({ texte: T, shopify: { ...SHOPIFY, rembourse: true } })), 'deja_traitee');
    assert.equal(aucun(annulation({ texte: T, shopify: { ...SHOPIFY, expedition: 'FULFILLED' } })), 'shopify_expediee');
    assert.equal(aucun(annulation({ texte: T, shopify: { ...SHOPIFY, financier: 'AUTHORIZED' } })), 'paiement_non_encaisse');
    assert.equal(aucun(annulation({ texte: T, voieIdentite: 2 })), 'identite_voie');
    assert.equal(aucun(annulation({ texte: 'Bonjour, annulez ma commande 15432 et remboursez-moi, livrez chez ma mère.' })), 'hors_vocabulaire');
    // La modification d'adresse ne change pas : un mot d'argent reste mêlé.
    assert.equal(aucun(modification({ texte: 'Je me suis trompée d\'adresse, sinon remboursez-moi la commande 15432.' })), 'remboursement_mele');
  });
  it('Shopify : déjà annulée, remboursée ou retour, expédiée, paiement seulement autorisé ou en attente : aucun geste', () => {
    assert.equal(aucun(annulation({ shopify: { ...SHOPIFY, annulee: true } })), 'deja_annulee');
    assert.equal(aucun(annulation({ shopify: { ...SHOPIFY, rembourse: true } })), 'deja_traitee');
    assert.equal(aucun(annulation({ shopify: { ...SHOPIFY, retour: true } })), 'deja_traitee');
    for (const e of ['FULFILLED', 'PARTIALLY_FULFILLED', null]) assert.equal(aucun(annulation({ shopify: { ...SHOPIFY, expedition: e } })), 'shopify_expediee', String(e));
    for (const f of ['AUTHORIZED', 'PENDING', 'PARTIALLY_PAID', 'PARTIALLY_REFUNDED', null]) assert.equal(aucun(annulation({ shopify: { ...SHOPIFY, financier: f } })), 'paiement_non_encaisse', String(f));
  });
});

describe('conclureGeste : modification d\'adresse (§5.2)', () => {
  it('état 1, lexique d\'adresse positif : demande F7 ; sans lexique (changement d\'article) : aucun geste', () => {
    assert.equal(aucun(modification()), 'geste:adresse:ticket_f7');
    assert.equal(aucun(modification({ lexiqueAdresse: false, texte: 'Bonjour, je voudrais changer la teinte du kit de la commande 15432.' })), 'sans_lexique_adresse');
  });
  it('seule la sortie intention_modification_sans_flux entre ; changement_adresse_ou_relais n\'est jamais une entrée', () => {
    assert.equal(aucun(modification({ motifRouteur: 'changement_adresse_ou_relais' })), 'sortie_routeur');
  });
  // Brow.X, 2026-12-16 : « colisé » = trop tard ; états 1, 25 et 30 sans colis ouvrent le geste, comme l'annulation.
  it('colisée ou état hors 1, 25, 30, voie 2, A ≠ B, remboursement, Shopify expédiée : aucun geste', () => {
    for (const etat of [25, 30]) assert.equal(aucun(modification({ futurlog: { etat, colis: false } })), 'geste:adresse:ticket_f7', String(etat));
    for (const etat of [1, 25, 30]) assert.equal(aucun(modification({ futurlog: { etat, colis: true } })), 'etat_futurlog', `${etat} colisée`);
    for (const etat of [6, 40, 90, null]) assert.equal(aucun(modification({ futurlog: { etat, colis: false } })), 'etat_futurlog', String(etat));
    assert.equal(aucun(modification({ voieIdentite: 3 })), 'identite_voie');
    assert.equal(aucun(modification({ intentionA: 'annulation' })), 'intentions_divergentes');
    assert.equal(aucun(modification({ texte: 'Je me suis trompée d\'adresse, sinon remboursez-moi la commande 15432.' })), 'remboursement_mele');
    assert.equal(aucun(modification({ shopify: { ...SHOPIFY, expedition: 'FULFILLED' } })), 'shopify_expediee');
    assert.equal(aucun(modification({ shopify: { ...SHOPIFY, annulee: true } })), 'deja_annulee');
  });
});

describe('renvoi (H13, fin) : constat d\'une personne, lignes relues contre l\'origine, renvoi fait à la main relu', () => {
  const L = [{ sku: 'BX-KIT-01', quantite: 1 }];
  const c = (e: Parameters<typeof conclureRenvoi>[0]) => { const r = conclureRenvoi(e); return 'aucun' in r ? r.aucun : `${r.type}:${r.voie}:${r.lignes.map((l) => `${l.sku}x${l.quantite}`).join(',')}`; };
  it('S-R1 : le constat « Futurlog reconnaît l\'erreur » suffit (aucun ticket exigé) ; lignes bornées, SKU unique, quantités 1 à 20', () => {
    assert.equal(c({ constat: 'futurlog_reconnait_erreur', renvoiApresPerte: false, lignes: [{ sku: ' BX-KIT-01 ', quantite: 2 }] }), 'renvoi:ordercreate:BX-KIT-01x2');
    assert.equal(c({ constat: 'futurlog_reconnait_erreur', renvoiApresPerte: false, lignes: [] }), 'sans_lignes');
    for (const lignes of [[{ sku: 'BX', quantite: 0 }], [{ sku: 'BX', quantite: 21 }], [{ sku: '', quantite: 1 }], [{ sku: 'BX', quantite: 1.5 }], [{ sku: 'BX', quantite: 1 }, { sku: 'BX', quantite: 1 }],
      Array.from({ length: 21 }, (_, i) => ({ sku: `BX-${i}`, quantite: 1 })), [{ sku: 'BX <b>', quantite: 1 }], [{ sku: 'a@b.fr', quantite: 1 }], [{ sku: 'bx-1', quantite: 1 }, { sku: ' BX -1', quantite: 2 }]]) {
      assert.equal(c({ constat: 'futurlog_reconnait_erreur', renvoiApresPerte: false, lignes }), 'lignes_invalides', JSON.stringify(lignes));
    }
  });
  it('RENVOI-ARTICLES-1228 : « l’équipe décide » suffit ; vingt lignes ; référence nettoyée (espaces, casse), signes de la boutique admis', () => {
    assert.equal(c({ constat: 'decision_equipe', renvoiApresPerte: false, lignes: [{ sku: 'bx kit 01 ', quantite: 1 }, { sku: 'Henné+10ml', quantite: 2 }] }), 'renvoi:ordercreate:BXKIT01x1,HENNÉ+10MLx2');
    assert.match(c({ constat: 'decision_equipe', renvoiApresPerte: false, lignes: Array.from({ length: 20 }, (_, i) => ({ sku: `BX-${i}`, quantite: 1 })) }), /^renvoi:/);
    assert.deepEqual([...CONSTATS_RENVOI], ['decision_equipe', 'futurlog_reconnait_erreur', 'perte_confirmee']);
  });
  it('« perte confirmée » : seulement si le réglage renvoi_apres_perte vaut oui (D8)', () => {
    assert.equal(c({ constat: 'perte_confirmee', renvoiApresPerte: false, lignes: L }), 'perte_non_reglee');
    assert.equal(c({ constat: 'perte_confirmee', renvoiApresPerte: true, lignes: L }), 'renvoi:ordercreate:BX-KIT-01x1');
  });
  const O = (p: Partial<LigneOrigine> = {}): LigneOrigine => ({
    sku: 'BX-KIT-01', variante: 'gid://shopify/ProductVariant/7', quantite: 2, restante: 2, remboursable: 2, stock: 9, prixCentimes: 1990, devise: 'EUR', ...p,
  });
  it('P3 : lignes relues : SKU hors commande, quantité au-delà de currentQuantity, variante absente, SKU en double : refus', () => {
    assert.deepEqual(lignesDuRenvoi([{ sku: 'BX-KIT-01', quantite: 2 }], [O()]), { ok: true, lignes: [{ variante: 'gid://shopify/ProductVariant/7', quantite: 2 }], lignesRemboursees: false, stockSuffisant: true, valeurCentimes: 3980 });
    assert.deepEqual(lignesDuRenvoi([{ sku: 'BX-AUTRE', quantite: 1 }], [O()]), { ok: false });
    assert.deepEqual(lignesDuRenvoi([{ sku: 'BX-KIT-01', quantite: 3 }], [O()]), { ok: false }, 'quantité bornée par currentQuantity');
    assert.deepEqual(lignesDuRenvoi([{ sku: 'BX-KIT-01', quantite: 2 }], [O({ restante: 1 })]), { ok: false }, 'unités retirées de la commande');
    assert.deepEqual(lignesDuRenvoi([{ sku: 'BX-KIT-01', quantite: 1 }], [O({ variante: null })]), { ok: false });
    assert.deepEqual(lignesDuRenvoi([{ sku: 'BX-KIT-01', quantite: 1 }], [O(), O({ variante: 'gid://shopify/ProductVariant/8' })]), { ok: false }, 'SKU porté par deux variantes : ambigu');
    // RENVOI-ARTICLES-1228 : la même variante sur deux lignes (un offert, par exemple) compte pour une ; le prix le plus haut fait la valeur.
    assert.deepEqual(lignesDuRenvoi([{ sku: 'BX-KIT-01', quantite: 3 }], [O(), O({ prixCentimes: 0 })]), { ok: true, lignes: [{ variante: 'gid://shopify/ProductVariant/7', quantite: 3 }], lignesRemboursees: false, stockSuffisant: true, valeurCentimes: 5970 });
    assert.deepEqual(lignesDuRenvoi([{ sku: 'BX-KIT-01', quantite: 5 }], [O(), O()]), { ok: false });
    assert.deepEqual(lignesDuRenvoi([{ sku: 'BX-KIT-01', quantite: 1 }], null), { ok: false }, 'plus de 50 lignes : illisible');
  });
  it('RENVOI-ARTICLES-1228 : référence comparée nettoyée ; article hors de la commande admis seulement s’il est donné relu, avec son stock ; brouillon sans borne de stock', () => {
    assert.equal(lignesDuRenvoi([{ sku: 'BXKIT01', quantite: 1 }], [O({ sku: 'Bx kit 01' })]).ok, true);
    assert.deepEqual(horsCommande([{ sku: 'BX-KIT-01', quantite: 1 }, { sku: 'BX-AUTRE', quantite: 1 }], [O()]), ['BX-AUTRE']);
    const ajout = { sku: 'bx-autre', variante: 'gid://shopify/ProductVariant/9', stock: 1, prixCentimes: 500, devise: 'EUR' };
    const demande = [{ sku: 'BX-KIT-01', quantite: 1 }, { sku: 'BX-AUTRE', quantite: 1 }];
    assert.deepEqual(lignesDuRenvoi(demande, [O()], [ajout]), { ok: true, lignes: [{ variante: 'gid://shopify/ProductVariant/7', quantite: 1 }, { variante: 'gid://shopify/ProductVariant/9', quantite: 1 }], lignesRemboursees: false, stockSuffisant: true, valeurCentimes: 2490 });
    assert.equal((lignesDuRenvoi([{ sku: 'BX-AUTRE', quantite: 2 }], [O()], [ajout]) as { stockSuffisant: boolean }).stockSuffisant, false);
    // Jamais un détour : une quantité au-delà de la commande reste refusée même si l'article est aussi donné en ajout.
    assert.deepEqual(lignesDuRenvoi([{ sku: 'BX-KIT-01', quantite: 3 }], [O()], [{ ...ajout, sku: 'BX-KIT-01' }]), { ok: false });
    assert.deepEqual(variantesDuBrouillon([{ sku: 'BX-KIT-01', quantite: 9 }, { sku: 'BX-AUTRE', quantite: 2 }], [O({ stock: 0 })], [ajout]),
      [{ variante: 'gid://shopify/ProductVariant/7', quantite: 9 }, { variante: 'gid://shopify/ProductVariant/9', quantite: 2 }]);
    assert.equal(variantesDuBrouillon(demande, [O()], []), null, 'jamais un brouillon à moitié');
  });
  it('P3 : ligne déjà remboursée (ou illisible), stock court ou illisible, devise autre qu\'EUR ou prix illisible', () => {
    const r = (o: Partial<LigneOrigine>, q = 1) => lignesDuRenvoi([{ sku: 'BX-KIT-01', quantite: q }], [O(o)]);
    assert.equal((r({ remboursable: 1 }) as { lignesRemboursees: boolean }).lignesRemboursees, true);
    assert.equal((r({ remboursable: null }) as { lignesRemboursees: boolean }).lignesRemboursees, true);
    assert.equal((r({ stock: 0 }) as { stockSuffisant: boolean }).stockSuffisant, false);
    assert.equal((r({ stock: 1 }, 2) as { stockSuffisant: boolean }).stockSuffisant, false);
    assert.equal((r({ stock: null }) as { stockSuffisant: boolean }).stockSuffisant, false);
    assert.equal((r({ devise: 'USD' }) as { valeurCentimes: number | null }).valeurCentimes, null);
    assert.equal((r({ prixCentimes: null }) as { valeurCentimes: number | null }).valeurCentimes, null);
  });
  it('renvoi fait à la main relu : conforme seulement à 0 €, non annulé, même client que l\'origine, chaque SKU présent', () => {
    const o = { numero: '#15432', client: 'gid://shopify/Customer/3' };
    const v = { numero: '#15500', annulee: false, totalPaye: '0.00', client: 'gid://shopify/Customer/3', skus: ['BX-KIT-01', null] };
    assert.equal(renvoiMainConforme(o, v, L), null);
    assert.equal(renvoiMainConforme(o, null, L), 'introuvable');
    assert.equal(renvoiMainConforme(o, { ...v, numero: '#15432' }, L), 'meme_commande');
    assert.equal(renvoiMainConforme(o, { ...v, annulee: true }, L), 'annulee');
    assert.equal(renvoiMainConforme(o, { ...v, totalPaye: '19.90' }, L), 'montant');
    assert.equal(renvoiMainConforme(o, { ...v, totalPaye: null }, L), 'montant');
    assert.equal(renvoiMainConforme({ ...o, client: null }, v, L), 'sans_client', 'achat invité : jamais conforme');
    assert.equal(renvoiMainConforme(o, { ...v, client: 'gid://shopify/Customer/4' }, L), 'client');
    assert.equal(renvoiMainConforme(o, { ...v, skus: ['BX-AUTRE'] }, L), 'articles');
  });
  it('T47 : phrase fixe du gabarit selon le nombre d\'unités, jamais un nom de produit ; constats du clic sans le renvoi fait à la main', () => {
    assert.equal(articlesRenvoyes(L), 'votre produit');
    assert.equal(articlesRenvoyes([{ sku: 'A', quantite: 2 }]), 'vos produits');
    assert.ok(CONSTATS_GESTE.includes('renvoi_cree_main'));
    assert.ok(!(CONSTATS_CLIC as readonly string[]).includes('renvoi_cree_main'));
  });
  // Lot V2 (D-V2, T64) : un renvoi préparé par le service seul (manque prouvé) répond par T64, jamais T47 ; un renvoi d'une personne reste T47.
  it('T64 : le renvoi préparé par le service répond par T64, celui d\'une personne par T47 ; phrase fixe des articles manquants', () => {
    assert.equal(PREPARE_PAR_SERVICE, 'service');
    assert.equal(reponseDuRenvoi({ preparePar: 'service' }), 'T64');
    assert.equal(reponseDuRenvoi({ preparePar: 'myriam@exemple.test' }), 'T47');
    assert.equal(reponseDuRenvoi({ preparePar: null }), 'T47');
    // Lot V3a : le renvoi préparé sur un constat lu de Futurlog répond par T47 (Futurlog a reconnu l'erreur), jamais par T64 (manque prouvé par les lignes).
    assert.notEqual(PREPARE_PAR_CONSTAT_LU, PREPARE_PAR_SERVICE);
    assert.equal(reponseDuRenvoi({ preparePar: PREPARE_PAR_CONSTAT_LU }), 'T47');
    assert.equal(articlesManquants(L), 'l’article manquant');
    assert.equal(articlesManquants([{ sku: 'A', quantite: 1 }, { sku: 'B', quantite: 1 }]), 'les articles manquants');
    assert.equal(articlesManquants([{ sku: 'A', quantite: 2 }]), 'les articles manquants');
  });
});

// ---------- porte de la réponse (§8.8) ----------
const REGLAGES: ReglagesPorte = { arret: false, envoiManuelActif: true, envoiActif: true, modePassage: 'envoi', disjoncteurOuvert: false };
const ouverte = (p: PorteReponse): string => (p.ouverte ? 'ouverte' : p.motif);

describe('porteReponseGeste : porte unique, sans paramètre caché (H13 §3.2, P2)', () => {
  it('signature : position, réglages, texte vu ; aucun paramètre de mesure', () => {
    assert.equal(porteReponseGeste.length, 3);
  });
  it('coupé : fermée ; ombre : fermée ; arrêt : fermée dans toute position', () => {
    assert.equal(ouverte(porteReponseGeste('coupe', REGLAGES, true)), 'position_coupee');
    assert.equal(ouverte(porteReponseGeste('ombre', REGLAGES, true)), 'ombre');
    for (const p of ['confirme', 'auto'] as const) assert.equal(ouverte(porteReponseGeste(p, { ...REGLAGES, arret: true }, true)), 'arret', p);
  });
  it('à confirmer : envoi manuel ouvert et texte vu par une personne ; envoi automatique, mode et disjoncteur sans effet', () => {
    assert.equal(ouverte(porteReponseGeste('confirme', { ...REGLAGES, envoiActif: false, modePassage: 'ombre', disjoncteurOuvert: true }, true)), 'ouverte');
    assert.equal(ouverte(porteReponseGeste('confirme', { ...REGLAGES, envoiManuelActif: false }, true)), 'envoi_manuel_coupe');
    assert.equal(ouverte(porteReponseGeste('confirme', REGLAGES, false)), 'texte_non_vu');
  });
  it('automatique : ouverte avec l\'envoi réel ouvert, le passage en mode envoi et le disjoncteur des actions fermé, rien d\'autre (aucune mesure)', () => {
    assert.equal(ouverte(porteReponseGeste('auto', REGLAGES, false)), 'ouverte');
    assert.equal(ouverte(porteReponseGeste('auto', { ...REGLAGES, envoiManuelActif: false }, false)), 'ouverte', 'l\'envoi depuis l\'application ne compte pas pour l\'automatique');
    assert.equal(ouverte(porteReponseGeste('auto', { ...REGLAGES, envoiActif: false }, false)), 'envoi_coupe');
    assert.equal(ouverte(porteReponseGeste('auto', { ...REGLAGES, disjoncteurOuvert: true }, false)), 'disjoncteur_ouvert');
    for (const m of ['ombre', 'brouillon', 'manuels'] as const) assert.equal(ouverte(porteReponseGeste('auto', { ...REGLAGES, modePassage: m }, false)), 'mode_passage', m);
  });
  it('production actuelle (rien posé, envoi coupé, envoi depuis l\'application coupé, planifié en ombre) : fermée dans toute position et tout passage', () => {
    const prod: ReglagesPorte = { arret: false, envoiManuelActif: false, envoiActif: false, modePassage: 'ombre', disjoncteurOuvert: false };
    for (const p of [...POSITIONS_GESTE, 'ombre'] as const) {
      for (const m of ['ombre', 'brouillon', 'envoi', 'manuels'] as const) {
        for (const vu of [true, false]) assert.equal(porteReponseGeste(p, { ...prod, modePassage: m }, vu).ouverte, false, `${p} ${m} ${vu}`);
      }
    }
  });
});

// ---------- relecture juste avant l'appel (§8.2) ----------
const PORTE_OUVERTE: PorteReponse = { ouverte: true };
const FIL = { messageClienteApres: false, reponseEquipeApres: false, humain: false, gele: false };
const TOUTES = { ordercancel: true, ordercreate: true, refundcreate: true, orderupdate: true };
const relecture = (p: Partial<RelectureGeste> = {}): RelectureGeste => ({
  type: 'annulation', etape: 'ticket_f6', porte: PORTE_OUVERTE, fil: FIL, futurlog: { etat: 1, colis: false }, shopify: SHOPIFY, preuves: TOUTES, ...p,
});
const permis = (r: RelectureGeste): string => { const p = gestePermis(r); return p.permis ? 'permis' : p.motif; };

describe('gestePermis : relecture juste avant chaque appel (§8.2)', () => {
  it('demande F6 à l\'état 1 relu toujours 1 sans colis, Shopify inchangée : permis, même sans aucune preuve (H13 : F6 ne dépend d\'aucune)', () => {
    assert.equal(permis(relecture()), 'permis');
    assert.equal(permis(relecture({ preuves: AUCUNE_PREUVE })), 'permis');
  });
  it('porte de la réponse fermée : aucun geste, dans toutes les étapes', () => {
    for (const etape of ETAPES_GESTE) assert.equal(permis(relecture({ etape, porte: { ouverte: false, motif: 'envoi_manuel_coupe' } })), 'porte_fermee', etape);
  });
  it('fil avant le premier appel : message de la cliente, réponse de l\'équipe, fil repris, conversation gelée', () => {
    assert.equal(permis(relecture({ fil: { ...FIL, messageClienteApres: true } })), 'nouveau_message');
    assert.equal(permis(relecture({ fil: { ...FIL, reponseEquipeApres: true } })), 'reponse_equipe');
    assert.equal(permis(relecture({ fil: { ...FIL, humain: true } })), 'fil_humain');
    assert.equal(permis(relecture({ fil: { ...FIL, gele: true } })), 'conversation_gelee');
    for (const etape of ['ticket_f6', 'ticket_f7', 'ordercreate'] as const) {
      const type = etape === 'ticket_f7' ? 'adresse' : etape === 'ordercreate' ? 'renvoi' : 'annulation';
      assert.equal(permis(relecture({ type, etape, fil: { ...FIL, humain: true } })), 'fil_humain', etape);
    }
  });
  it('demande F6 : Futurlog passé en expédition, déjà annulé, colisé, illisible ; Shopify annulée, expédiée, remboursée, non payée : arrêt', () => {
    for (const etat of [35, 40, 6, null]) assert.equal(permis(relecture({ futurlog: { etat, colis: false } })), 'etat_change', String(etat));
    assert.equal(permis(relecture({ futurlog: { etat: 1, colis: true } })), 'etat_change');
    assert.equal(permis(relecture({ shopify: { ...SHOPIFY, annulee: true } })), 'deja_fait');
    assert.equal(permis(relecture({ shopify: { ...SHOPIFY, expedition: 'FULFILLED' } })), 'etat_change');
    assert.equal(permis(relecture({ shopify: { ...SHOPIFY, rembourse: true } })), 'deja_fait');
    assert.equal(permis(relecture({ shopify: { ...SHOPIFY, retour: true } })), 'deja_fait');
    assert.equal(permis(relecture({ shopify: { ...SHOPIFY, financier: 'AUTHORIZED' } })), 'etat_change');
  });
  it('orderCancel après le constat « Futurlog a annulé » : état 6 seulement ; absente du relevé n\'est pas une annulation', () => {
    assert.equal(permis(relecture({ etape: 'ordercancel_apres_f6', futurlog: { etat: 6, colis: false } })), 'permis');
    assert.equal(permis(relecture({ etape: 'ordercancel_apres_f6', futurlog: { etat: null, colis: false } })), 'absente_du_releve');
    for (const etat of [1, 25, 30, 40]) assert.equal(permis(relecture({ etape: 'ordercancel_apres_f6', futurlog: { etat, colis: false } })), 'etat_change', String(etat));
  });
  it('demande F6 : 1, 25 ou 30 sans colis', () => {
    for (const etat of [1, 25, 30]) assert.equal(permis(relecture({ etape: 'ticket_f6', futurlog: { etat, colis: false } })), 'permis', String(etat));
    assert.equal(permis(relecture({ etape: 'ticket_f6', futurlog: { etat: 30, colis: true } })), 'etat_change');
  });
  it('adresse : état 1, 25 ou 30 sans colis ; adresse Shopify changée par la personne, même pays ; sinon arrêt', () => {
    const adresse = (p: Partial<RelectureGeste> = {}) => relecture({ type: 'adresse', etape: 'ticket_f7', adresse: { empreinteGardee: 'a'.repeat(64), empreinteRelue: 'b'.repeat(64), paysGarde: 'FR', paysRelu: 'FR' }, ...p });
    assert.equal(permis(adresse()), 'permis');
    assert.equal(permis(adresse({ futurlog: { etat: 25, colis: false } })), 'permis');
    assert.equal(permis(adresse({ futurlog: { etat: 30, colis: true } })), 'etat_change', 'colisée');
    assert.equal(permis(adresse({ futurlog: { etat: 40, colis: false } })), 'etat_change');
    assert.equal(permis(adresse({ adresse: { empreinteGardee: 'a'.repeat(64), empreinteRelue: 'a'.repeat(64), paysGarde: 'FR', paysRelu: 'FR' } })), 'adresse_inchangee');
    assert.equal(permis(adresse({ adresse: { empreinteGardee: 'a'.repeat(64), empreinteRelue: null, paysGarde: 'FR', paysRelu: 'FR' } })), 'adresse_illisible');
    assert.equal(permis(adresse({ adresse: { empreinteGardee: 'a'.repeat(64), empreinteRelue: 'b'.repeat(64), paysGarde: 'FR', paysRelu: 'BE' } })), 'pays_change');
    assert.equal(permis(adresse({ adresse: undefined })), 'adresse_illisible');
    // Revue du lot D, S6 : remboursée (ou montant illisible, lu « remboursée » par l'exécuteur) ou retour ouvert entre le clic et le passage : arrêt.
    assert.equal(permis(adresse({ shopify: { ...SHOPIFY, rembourse: true } })), 'deja_fait');
    assert.equal(permis(adresse({ shopify: { ...SHOPIFY, retour: true } })), 'deja_fait');
    assert.equal(permis(adresse({ shopify: { ...SHOPIFY, annulee: true } })), 'deja_fait');
  });
  it('renvoi : origine non annulée, lignes non remboursées, stock suffisant, aucun renvoi déjà trouvé', () => {
    const r = (p: Partial<NonNullable<RelectureGeste['renvoi']>> = {}, q: Partial<RelectureGeste> = {}) => relecture({
      type: 'renvoi', etape: 'ordercreate', renvoi: { stockSuffisant: true, renvoiTrouve: false, rechercheSure: true, lignesRemboursees: false, ...p }, ...q,
    });
    assert.equal(permis(r()), 'permis');
    assert.equal(permis(r({ renvoiTrouve: true })), 'deja_fait');
    assert.equal(permis(r({ dejaRenvoyee: true })), 'deja_renvoyee', 'RENVOI-ARTICLES-1228 : `#19387BIS` chez Futurlog');
    assert.equal(permis(r({ rechercheSure: false })), 'recherche_incertaine');
    assert.equal(permis(r({ stockSuffisant: false })), 'stock');
    assert.equal(permis(r({ lignesRemboursees: true })), 'deja_fait');
    assert.equal(permis(r({}, { shopify: { ...SHOPIFY, annulee: true } })), 'deja_fait');
    assert.equal(permis(relecture({ type: 'renvoi', etape: 'ordercreate', renvoi: undefined })), 'renvoi_non_relu');
  });
  it('étape qui n\'appartient pas au geste : refusée', () => {
    assert.equal(permis(relecture({ type: 'adresse', etape: 'ticket_f6' })), 'etape_hors_geste');
    assert.equal(permis(relecture({ type: 'annulation', etape: 'attente_transporteur' })), 'etape_hors_geste');
    assert.equal(permis(relecture({ type: 'renvoi', etape: 'ticket_f6' })), 'etape_hors_geste');
  });
});

describe('T58 : transporteur traduit par une table fixe (revue du lot D) ; H13 : plus de constat fermé, attente du transporteur', () => {
  it('codes attestés traduits ; code inconnu, collé ou absent : null (envoi bloqué)', () => {
    assert.equal(nomTransporteur('MRE_24R'), 'Mondial Relay');
    assert.equal(nomTransporteur('CPR_72A'), 'Colis Privé');
    assert.equal(nomTransporteur('CHR_18P'), 'Chronopost');
    assert.equal(nomTransporteur('GLS_DEU'), 'GLS');
    assert.equal(nomTransporteur('UPS_STD'), 'UPS');
    for (const c of ['COLISPRIVE', 'ENL_COL', 'XYZ_1', '', null]) assert.equal(nomTransporteur(c), null, String(c));
  });
  it('« Futurlog a fait le changement » d’une adresse : attente du transporteur (T58 rendue en entier quand il est connu), jamais fermé', () => {
    assert.deepEqual(etapeSuivante('attente_constat_f7', 'futurlog_fait'), { etape: 'attente_transporteur', etat: 'confirme' });
    assert.deepEqual(etapeSuivante('attente_transporteur', 'transporteur_connu'), { etape: null, etat: 'fait' });
    assert.deepEqual(etapeSuivante('attente_transporteur', 'colis_parti'), { etape: null, etat: 'sans_objet', detail: 'colis_parti' });
  });
});

describe('gestePermis : orderUpdate du n° de TVA (FACTURE-1201)', () => {
  const tva = (p: Partial<RelectureGeste> & { tva?: RelectureGeste['tva'] } = {}): RelectureGeste =>
    relecture({ type: 'tva', etape: 'orderupdate', tva: { attribut: 'absente', message: 'unique' }, ...p });
  it('permis : attribut absent, un seul n° valide dans le message, commande vivante, fil intact', () => {
    assert.equal(permis(tva()), 'permis');
  });
  it('attribut présent : identique = rien à écrire (tva_deja_identique), différent = l\'équipe (tva_differente)', () => {
    assert.equal(permis(tva({ tva: { attribut: 'identique', message: 'unique' } })), 'tva_deja_identique');
    assert.equal(permis(tva({ tva: { attribut: 'differente', message: 'unique' } })), 'tva_differente');
  });
  it('message sans candidat unique, ou relecture absente : tva_illisible ; commande annulée : etat_change', () => {
    assert.equal(permis(tva({ tva: { attribut: 'absente', message: 'autre' } })), 'tva_illisible');
    assert.equal(permis(tva({ tva: undefined })), 'tva_illisible');
    assert.equal(permis(tva({ shopify: { ...SHOPIFY, annulee: true } })), 'etat_change');
  });
  it('fil : nouveau message, réponse de l\'équipe, fil repris, conversation gelée ; porte fermée ; preuve absente sans clic : sans_preuve, avec clic : permis', () => {
    assert.equal(permis(tva({ fil: { ...FIL, messageClienteApres: true } })), 'nouveau_message');
    assert.equal(permis(tva({ fil: { ...FIL, reponseEquipeApres: true } })), 'reponse_equipe');
    assert.equal(permis(tva({ fil: { ...FIL, humain: true } })), 'fil_humain');
    assert.equal(permis(tva({ fil: { ...FIL, gele: true } })), 'conversation_gelee');
    assert.equal(permis(tva({ porte: { ouverte: false, motif: 'mode_passage' } })), 'porte_fermee');
    assert.equal(permis(tva({ preuves: AUCUNE_PREUVE })), 'sans_preuve');
    assert.equal(permis(tva({ preuves: AUCUNE_PREUVE, clicHumain: true })), 'permis');
    assert.equal(permis(tva({ preuves: { ...AUCUNE_PREUVE, ordercreate: true, ordercancel: true } })), 'sans_preuve', 'chaque étape lit SA preuve');
  });
  it('table : accepté et déjà posé = fait ; refus sûr = échec nommé ; issue inconnue = ambigu ; aucune issue « sans_preuve » (la fiche attend)', () => {
    assert.deepEqual(etapeSuivante('orderupdate', 'accepte'), { etape: null, etat: 'fait' });
    assert.deepEqual(etapeSuivante('orderupdate', 'deja_pose'), { etape: null, etat: 'fait' });
    assert.deepEqual(etapeSuivante('orderupdate', 'refuse_sur'), { etape: null, etat: 'echec', detail: 'orderupdate_refuse' });
    assert.deepEqual(etapeSuivante('orderupdate', 'ambigu'), { etape: null, etat: 'ambigu', detail: 'orderupdate_ambigu' });
    assert.throws(() => etapeSuivante('orderupdate', 'sans_preuve'), /issue sans sens/);
    assert.equal(etapeInitiale('tva', 'orderupdate'), 'orderupdate');
    assert.throws(() => etapeInitiale('tva', 'ordercreate' as never));
  });
});

describe('gestePermis : ticket F9, demande de retour du colis (F9-TICKET-RETOUR-1202)', () => {
  const retour = (p: Partial<RelectureGeste> = {}): RelectureGeste =>
    relecture({ type: 'retour', etape: 'ticket_f9', futurlog: { etat: 40, colis: true }, shopify: { ...SHOPIFY, expedition: 'FULFILLED' }, retourAnnonce: false, ...p });
  it('permis : colis colisé ou en route (30, 40, 55, 60), aucun retour annoncé, commande ni annulée ni remboursée ; aucune preuve requise', () => {
    for (const etat of [30, 40, 55, 60]) assert.equal(permis(retour({ futurlog: { etat, colis: true } })), 'permis', String(etat));
    assert.equal(permis(retour({ preuves: AUCUNE_PREUVE })), 'permis');
    assert.deepEqual([...ETATS_RETOUR_DEMANDABLE], [...ETATS_COLIS_TROP_TARD], 'mêmes états que T13 et T180 dans le routeur');
  });
  it('jamais deux retours : retour déjà annoncé chez Futurlog, retour ouvert, annulée, remboursée ; relevé non relu : rien', () => {
    assert.equal(permis(retour({ retourAnnonce: true })), 'retour_deja_annonce');
    assert.equal(permis(retour({ retourAnnonce: undefined })), 'retour_non_relu');
    assert.equal(permis(retour({ shopify: { ...SHOPIFY, retour: true } })), 'deja_fait');
    assert.equal(permis(retour({ shopify: { ...SHOPIFY, annulee: true } })), 'deja_fait');
    assert.equal(permis(retour({ shopify: { ...SHOPIFY, rembourse: true } })), 'deja_fait');
  });
  it('état changé : livrée (90), annulée (6), à préparer (1) ; absente du relevé ; fil repris, nouveau message ; porte fermée', () => {
    for (const etat of [90, 6, 1, 25, 70]) assert.equal(permis(retour({ futurlog: { etat, colis: true } })), 'etat_change', String(etat));
    assert.equal(permis(retour({ futurlog: { etat: null, colis: false } })), 'absente_du_releve');
    assert.equal(permis(retour({ fil: { ...FIL, humain: true } })), 'fil_humain');
    assert.equal(permis(retour({ fil: { ...FIL, messageClienteApres: true } })), 'nouveau_message');
    assert.equal(permis(retour({ porte: { ouverte: false, motif: 'envoi_manuel_coupe' } })), 'porte_fermee');
    assert.equal(permis(retour({ type: 'annulation' })), 'etape_hors_geste');
  });
  it('table : accepté = fait (T180 part ensuite) ; refus sûr = échec nommé ; issue inconnue = ambigu, jamais rejouée', () => {
    assert.deepEqual(etapeSuivante('ticket_f9', 'accepte'), { etape: null, etat: 'fait' });
    assert.deepEqual(etapeSuivante('ticket_f9', 'refuse_sur'), { etape: null, etat: 'echec', detail: 'ticket_f9_refuse' });
    assert.equal(etapeSuivante('ticket_f9', 'ambigu').etat, 'ambigu');
    assert.equal(etapeInitiale('retour', 'ticket_f9'), 'ticket_f9');
    assert.throws(() => etapeInitiale('retour', 'ticket_f6' as never));
  });
});

describe('preuves du premier appel (H13 V3) : réglages, jamais une fermeture', () => {
  it('sans preuve : orderCancel et orderCreate passent à une personne (`sans_preuve`) ; avec : permis ; F6 et F7 ne dépendent d\'aucune', () => {
    const r6 = { etape: 'ordercancel_apres_f6' as const, futurlog: { etat: 6, colis: false } };
    assert.equal(permis(relecture({ ...r6, preuves: AUCUNE_PREUVE })), 'sans_preuve');
    assert.equal(permis(relecture({ ...r6, preuves: { ...AUCUNE_PREUVE, ordercancel: true } })), 'permis');
    const rc = { type: 'renvoi' as const, etape: 'ordercreate' as const, renvoi: { stockSuffisant: true, renvoiTrouve: false, rechercheSure: true, lignesRemboursees: false } };
    assert.equal(permis(relecture({ ...rc, preuves: AUCUNE_PREUVE })), 'sans_preuve');
    assert.equal(permis(relecture({ ...rc, preuves: { ...AUCUNE_PREUVE, ordercreate: true } })), 'permis');
    assert.equal(permis(relecture({ ...rc, preuves: { ...AUCUNE_PREUVE, ordercancel: true } })), 'sans_preuve', 'chaque étape lit SA preuve');
    for (const e of ETAPES_GESTE) assert.equal(etapeParUnePersonne(e, TOUTES), false, e);
    assert.deepEqual(ETAPES_GESTE.filter((e) => etapeParUnePersonne(e, AUCUNE_PREUVE)), ['ordercancel_apres_f6', 'ordercreate', 'orderupdate']);
  });
  it('premier clic vaut preuve (Simon, 2026-11-23) : fiche cliquée, preuve absente : permis, et la preuve à poser est nommée ; sans clic : `sans_preuve` comme avant', () => {
    const r6 = { etape: 'ordercancel_apres_f6' as const, futurlog: { etat: 6, colis: false } };
    assert.equal(permis(relecture({ ...r6, preuves: AUCUNE_PREUVE, clicHumain: true })), 'permis');
    assert.equal(permis(relecture({ ...r6, preuves: AUCUNE_PREUVE, clicHumain: false })), 'sans_preuve');
    const rc = { type: 'renvoi' as const, etape: 'ordercreate' as const, renvoi: { stockSuffisant: true, renvoiTrouve: false, rechercheSure: true, lignesRemboursees: false } };
    assert.equal(permis(relecture({ ...rc, preuves: AUCUNE_PREUVE, clicHumain: true })), 'permis');
    // Le clic ne lève que la preuve : les autres relectures arrêtent toujours.
    assert.equal(permis(relecture({ ...rc, preuves: AUCUNE_PREUVE, clicHumain: true, renvoi: { ...rc.renvoi, stockSuffisant: false } })), 'stock');
    assert.equal(permis(relecture({ ...r6, preuves: AUCUNE_PREUVE, clicHumain: true, futurlog: { etat: 1, colis: false } })), 'etat_change');
    assert.equal(preuveAPoser('ordercancel_apres_f6', AUCUNE_PREUVE, true), 'ordercancel');
    assert.equal(preuveAPoser('ordercreate', AUCUNE_PREUVE, true), 'ordercreate');
    assert.equal(preuveAPoser('ordercreate', AUCUNE_PREUVE, false), null, 'sans clic : rien à poser (aucun appel)');
    assert.equal(preuveAPoser('ordercreate', TOUTES, true), null, 'déjà posée');
    assert.equal(preuveAPoser('ticket_f6', AUCUNE_PREUVE, true), null, 'F6 et F7 ne dépendent d\'aucune preuve');
  });
  it('étape faite par une personne : orderCancel → annulation dans Shopify à la main ; orderCreate → renvoi créé à la main, puis expédition', () => {
    assert.deepEqual(etapeSuivante('ordercancel_apres_f6', 'sans_preuve'), { etape: 'annulation_shopify_main', etat: 'confirme' });
    assert.deepEqual(etapeSuivante('annulation_shopify_main', 'shopify_annule'), { etape: null, etat: 'fait' });
    assert.deepEqual(etapeSuivante('ordercreate', 'sans_preuve'), { etape: 'renvoi_shopify_main', etat: 'confirme' });
    assert.deepEqual(etapeSuivante('renvoi_shopify_main', 'renvoi_cree'), { etape: 'attente_expedition_renvoi', etat: 'confirme' });
    assert.deepEqual(etapeSuivante('attente_expedition_renvoi', 'renvoi_expedie'), { etape: null, etat: 'fait' });
    for (const e of ['annulation_shopify_main', 'renvoi_shopify_main', 'attente_expedition_renvoi', 'attente_transporteur'] as const) {
      assert.deepEqual(etapeSuivante(e, 'repris'), { etape: null, etat: 'sans_objet', detail: 'repris' }, e);
      assert.throws(() => etapeSuivante(e, 'ambigu'), /issue sans sens/, `${e} : aucune étape d'attente n'appelle, jamais « ambigu »`);
    }
  });
});

describe('constatDuSuivi (H13, correction 6) : la réponse de Futurlog à une demande F6 se lit dans le suivi', () => {
  it('état 6 sans colis : Futurlog a annulé ; colis ou état 35 et plus : trop tard ; sinon on attend', () => {
    assert.equal(constatDuSuivi({ etat: 6, colis: false }), 'futurlog_fait');
    assert.equal(constatDuSuivi({ etat: 6, colis: true }), 'futurlog_trop_tard');
    for (const etat of [35, 40, 70, 90]) assert.equal(constatDuSuivi({ etat, colis: false }), 'futurlog_trop_tard', String(etat));
    assert.equal(constatDuSuivi({ etat: 30, colis: true }), 'futurlog_trop_tard');
    for (const etat of [1, 25, 30, null]) assert.equal(constatDuSuivi({ etat, colis: false }), null, String(etat));
  });
});

describe('etapeSuivante (§5, §8.1, §8.4)', () => {
  it('annulation : orderCancel accepté (preuve posée), job relu jusqu\'à la fin, fait', () => {
    assert.deepEqual(etapeSuivante('ordercancel_apres_f6', 'accepte'), { etape: 'ordercancel_job', etat: 'confirme' });
    assert.deepEqual(etapeSuivante('ordercancel_job', 'job_en_cours'), { etape: 'ordercancel_job', etat: 'confirme' });
    assert.deepEqual(etapeSuivante('ordercancel_job', 'job_fini'), { etape: null, etat: 'fait' });
    assert.deepEqual(etapeSuivante('ordercancel_job', 'job_echec'), { etape: null, etat: 'echec', detail: 'ordercancel_echec' });
  });
  it('orderCancel refusé : échec nommé ; voie CancelOrder retirée', () => {
    assert.deepEqual(etapeSuivante('ordercancel_apres_f6', 'refuse_sur'), { etape: null, etat: 'echec', detail: 'ordercancel_refuse' });
    assert.ok(!(ETAPES_GESTE as readonly string[]).some((e) => /cancelorder/.test(e)));
  });
  it('issue inconnue à toute étape d\'appel : ambigu, jamais rejoué (aucune étape suivante)', () => {
    for (const e of ['ordercancel_apres_f6', 'ticket_f6', 'ticket_f7', 'ordercreate'] as const) {
      assert.deepEqual(etapeSuivante(e, 'ambigu'), { etape: null, etat: 'ambigu', detail: `${e}_ambigu` }, e);
    }
  });
  it('demandes F6 et F7 : attente de Futurlog ; constats d\'une personne', () => {
    assert.equal(etapeInitiale('annulation', 'ticket_f6'), 'ticket_f6');
    assert.equal(etapeInitiale('adresse', 'ticket_f7'), 'ticket_f7');
    assert.deepEqual(etapeSuivante('ticket_f6', 'accepte'), { etape: 'attente_constat_f6', etat: 'attente_futurlog' });
    assert.deepEqual(etapeSuivante('ticket_f7', 'accepte'), { etape: 'attente_constat_f7', etat: 'attente_futurlog' });
    assert.deepEqual(etapeSuivante('attente_constat_f6', 'futurlog_fait'), { etape: 'ordercancel_apres_f6', etat: 'confirme' });
    assert.deepEqual(etapeSuivante('attente_constat_f7', 'futurlog_fait'), { etape: 'attente_transporteur', etat: 'confirme' });
    for (const e of ['attente_constat_f6', 'attente_constat_f7'] as const) {
      assert.deepEqual(etapeSuivante(e, 'futurlog_trop_tard'), { etape: null, etat: 'trop_tard' }, e);
      assert.deepEqual(etapeSuivante(e, 'repris'), { etape: null, etat: 'sans_objet', detail: 'repris' }, e);
    }
  });
  it('renvoi : orderCreate accepté = attente de l\'expédition (T47 puis T48) ; issue sans sens pour l\'étape : erreur', () => {
    assert.equal(etapeInitiale('renvoi', 'ordercreate'), 'ordercreate');
    assert.deepEqual(etapeSuivante('ordercreate', 'accepte'), { etape: 'attente_expedition_renvoi', etat: 'confirme' });
    assert.throws(() => etapeSuivante('ordercreate', 'futurlog_fait'), /issue sans sens/);
    assert.throws(() => etapeSuivante('attente_constat_f6', 'accepte'), /issue sans sens/);
    assert.throws(() => etapeInitiale('renvoi', 'ticket_f6'), /voie hors geste/);
  });
  it('listes fermées cohérentes : états ouverts inclus dans les états, constats', () => {
    assert.ok(ETATS_OUVERTS_GESTE.every((e) => (ETATS_GESTE as readonly string[]).includes(e)));
    assert.deepEqual([...CONSTATS_GESTE], ['futurlog_fait', 'futurlog_trop_tard', 'repris', 'renvoi_cree_main']);
    assert.deepEqual([...CONSTATS_CLIC], ['futurlog_fait', 'futurlog_trop_tard', 'repris']);
  });
});

describe('plafondsPermis (§8.5, D5)', () => {
  const VIDES = { parJour: null, valeurParJourCentimes: null, parDemandeur90Jours: null };
  const POSES = { parJour: 5, valeurParJourCentimes: 20000, parDemandeur90Jours: 2 };
  const COMPTES = { aujourdhui: 0, valeurAujourdhuiCentimes: 0, demandeur90Jours: 0 };
  const p = (r: ReturnType<typeof plafondsPermis>) => (r.permis ? `permis:${r.avertissement ?? '-'}` : r.motif);
  it('renvoi, plafonds vides : automatique refusé ; à confirmer permis avec « Aucun plafond fixé »', () => {
    assert.equal(p(plafondsPermis('renvoi', 'auto', VIDES, COMPTES, 1990)), 'plafond_vide');
    assert.equal(p(plafondsPermis('renvoi', 'auto', { ...POSES, parDemandeur90Jours: null }, COMPTES, 1990)), 'plafond_vide');
    assert.equal(p(plafondsPermis('renvoi', 'confirme', VIDES, COMPTES, 1990)), 'permis:aucun_plafond');
  });
  it('renvoi, plafonds posés : sous le plafond permis ; atteint (nombre, valeur, demandeur) refusé en automatique, signalé à confirmer', () => {
    assert.equal(p(plafondsPermis('renvoi', 'auto', POSES, COMPTES, 1990)), 'permis:-');
    assert.equal(p(plafondsPermis('renvoi', 'auto', POSES, { ...COMPTES, aujourdhui: 5 }, 1990)), 'plafond_atteint');
    assert.equal(p(plafondsPermis('renvoi', 'auto', POSES, { ...COMPTES, valeurAujourdhuiCentimes: 19000 }, 1990)), 'plafond_atteint');
    assert.equal(p(plafondsPermis('renvoi', 'auto', POSES, { ...COMPTES, valeurAujourdhuiCentimes: 18010 }, 1990)), 'permis:-', 'valeur égale au plafond : permise');
    assert.equal(p(plafondsPermis('renvoi', 'auto', POSES, { ...COMPTES, demandeur90Jours: 2 }, 1990)), 'plafond_atteint');
    assert.equal(p(plafondsPermis('renvoi', 'auto', POSES, COMPTES, null)), 'valeur_inconnue');
    assert.equal(p(plafondsPermis('renvoi', 'confirme', POSES, { ...COMPTES, aujourdhui: 5 }, 1990)), 'permis:plafond_atteint');
  });
  it('annulation et adresse : gestes_max_par_jour ; vide en automatique : refusé ; coupé ou ombre : refusé', () => {
    assert.equal(p(plafondsPermis('annulation', 'auto', { ...VIDES, parJour: null }, COMPTES, null)), 'plafond_vide');
    assert.equal(p(plafondsPermis('annulation', 'auto', { ...VIDES, parJour: 5 }, { ...COMPTES, aujourdhui: 4 }, null)), 'permis:-');
    assert.equal(p(plafondsPermis('adresse', 'auto', { ...VIDES, parJour: 5 }, { ...COMPTES, aujourdhui: 5 }, null)), 'plafond_atteint');
    assert.equal(p(plafondsPermis('annulation', 'confirme', VIDES, COMPTES, null)), 'permis:aucun_plafond');
    assert.equal(p(plafondsPermis('annulation', 'coupe', POSES, COMPTES, null)), 'position_coupee');
  });
});

describe('effetReel (H13 §3.3) : la phrase de la page dit ce qui se passe vraiment, calculée par la même porte', () => {
  const PROD: EtatReglages = {
    position: 'confirme', arret: false, envoiActif: false, envoiManuelActif: false, modeCron: 'ombre', disjoncteurOuvert: false, plafondJour: null,
    plafondUnite: null, preuve: false, aujourdhui: 0,
  };
  const OUVERT: EtatReglages = { ...PROD, envoiActif: true, envoiManuelActif: true, modeCron: 'envoi', plafondJour: 10, plafondUnite: 5000, preuve: true, versionApiPermise: true, plafondsRenvoiComplets: true };
  const code = (a: Parameters<typeof effetReel>[0], e: Partial<EtatReglages>) => effetReel(a, { ...OUVERT, ...e }).code;
  it('production actuelle : aucune action, dans aucune position, ne part seule ni après un clic', () => {
    for (const a of ['annulation', 'adresse', 'renvoi', 'remboursement', 'reponse_base'] as const) {
      for (const p of POSITIONS_GESTE) {
        const c = effetReel(a, { ...PROD, position: p }).code;
        assert.ok(!['auto', 'apres_clic'].includes(c), `${a} ${p} : ${c}`);
      }
    }
  });
  it('arrêt avant tout ; coupé ; ombre (sauf la réponse tirée de la base, proposée dans la demande)', () => {
    assert.equal(code('annulation', { arret: true, position: 'auto' }), 'arret');
    assert.equal(code('annulation', { position: 'coupe' }), 'coupe');
    assert.equal(code('annulation', { position: 'confirme', modeCron: 'ombre' }), 'ombre');
    assert.equal(code('reponse_base', { position: 'confirme', modeCron: 'ombre' }), 'apres_clic');
  });
  it('à confirmer : clic impossible sans envoi depuis l’application ; remboursement sans preuve : le clic fait le premier appel (premier clic vaut preuve)', () => {
    assert.equal(code('renvoi', { position: 'confirme' }), 'apres_clic');
    assert.equal(code('renvoi', { position: 'confirme', envoiManuelActif: false }), 'clic_impossible');
    assert.equal(code('remboursement', { position: 'confirme', preuve: false }), 'apres_clic');
    assert.match(effetReel('remboursement', { ...OUVERT, position: 'confirme', preuve: false }).phrase, /premier appel, réussi et relu conforme, vaut preuve/);
    assert.doesNotMatch(effetReel('remboursement', { ...OUVERT, position: 'confirme' }).phrase, /vaut preuve/, 'preuve posée : rien de plus');
    assert.equal(code('remboursement', { position: 'confirme' }), 'apres_clic');
    // Revue de H13 : remboursement, envois depuis l'application coupés : « Je valide » reste possible, la personne rembourse (rembourserUne : porte fermée) ;
    // version d'API non permise : jamais le service ; « à la tournée suivante », jamais « dans les minutes ».
    assert.equal(code('remboursement', { position: 'confirme', envoiManuelActif: false }), 'a_vous_dans_shopify');
    assert.equal(code('remboursement', { position: 'confirme', versionApiPermise: false }), 'a_vous_dans_shopify');
    assert.match(effetReel('remboursement', { ...OUVERT, position: 'confirme' }).phrase, /à la tournée suivante/);
    assert.doesNotMatch(effetReel('remboursement', { ...OUVERT, position: 'confirme' }).phrase, /minutes/);
  });
  it('revue H13 : planifié en ombre, « à confirmer » : la phrase dit qu’une fiche déjà préparée agit encore au clic (le clic lance un passage « manuels », porte confirmée)', () => {
    const p = effetReel('annulation', { ...OUVERT, position: 'confirme', modeCron: 'ombre' });
    assert.equal(p.code, 'ombre');
    assert.match(p.phrase, /déjà préparée agit encore au clic/);
    assert.equal(porteReponseGeste('confirme', { arret: false, envoiManuelActif: true, envoiActif: false, modePassage: 'manuels', disjoncteurOuvert: false }, true).ouverte, true,
      'la même porte, au clic : ouverte en ombre');
    assert.match(effetReel('annulation', { ...OUVERT, position: 'confirme', modeCron: 'ombre', envoiManuelActif: false }).phrase, /n’agit pas tant que les envois depuis l’application sont coupés/);
  });
  it('automatique : chaque fermeture de la porte nommée, puis preuve, plafond absent, plafond atteint', () => {
    assert.equal(code('annulation', { position: 'auto', envoiActif: false }), 'auto_envoi_coupe');
    assert.equal(code('annulation', { position: 'auto', modeCron: 'brouillon' }), 'auto_mode');
    assert.equal(code('annulation', { position: 'auto', disjoncteurOuvert: true }), 'auto_disjoncteur');
    assert.equal(code('remboursement', { position: 'auto', preuve: false }), 'auto_sans_preuve');
    assert.equal(code('remboursement', { position: 'auto', versionApiPermise: false }), 'auto_version_api');
    assert.equal(code('remboursement', { position: 'auto', versionApiPermise: undefined }), 'auto_version_api', 'version inconnue : jamais « auto »');
    assert.equal(code('annulation', { position: 'auto', plafondJour: null }), 'auto_sans_plafond');
    assert.equal(code('remboursement', { position: 'auto', plafondUnite: null }), 'auto_sans_plafond');
    assert.equal(code('annulation', { position: 'auto', aujourdhui: 10 }), 'auto_plafond_atteint');
    assert.equal(code('annulation', { position: 'auto', aujourdhui: 9 }), 'auto');
  });
  it('remboursement « sans plafond » : la carte dit « auto » et le nomme ; un côté vide ou absent reste « rien ne part seul »', () => {
    const sans = { ...OUVERT, position: 'auto' as const, plafondUnite: SANS_PLAFOND, plafondJour: SANS_PLAFOND, aujourdhui: 999_999_999 };
    assert.equal(effetReel('remboursement', sans).code, 'auto', 'aucune limite du jour : jamais « atteint »');
    assert.match(effetReel('remboursement', sans).phrase, /sans aucune limite de montant, ni par remboursement ni par jour/);
    assert.match(effetReel('remboursement', { ...sans, plafondJour: 10000, aujourdhui: 0 }).phrase, /sans limite par remboursement et 100,00 € par jour au plus/);
    assert.equal(effetReel('remboursement', { ...sans, plafondUnite: null }).code, 'auto_sans_plafond');
    assert.equal(effetReel('remboursement', { ...sans, plafondJour: null }).code, 'auto_sans_plafond');
  });
  it('égalité avec la porte : `auto` seulement quand porteReponseGeste est ouverte', () => {
    for (const envoiActif of [true, false]) for (const modeCron of ['ombre', 'brouillon', 'envoi'] as const) for (const disjoncteurOuvert of [true, false]) {
      const e = { ...OUVERT, position: 'auto' as const, envoiActif, modeCron, disjoncteurOuvert };
      const porte = porteReponseGeste('auto', { arret: false, envoiManuelActif: true, envoiActif, modePassage: modeCron, disjoncteurOuvert }, true).ouverte;
      assert.equal(effetReel('renvoi', e).code === 'auto', porte, `${envoiActif} ${modeCron} ${disjoncteurOuvert}`);
    }
  });
  it('phrases : euros pour le remboursement ; base bornée par ses plafonds réglés (défauts 30 par jour et 5 par passage)', () => {
    assert.match(effetReel('remboursement', { ...OUVERT, position: 'auto', plafondJour: 10000, aujourdhui: 1250 }).phrase, /50,00 € par remboursement et 100,00 € par jour.*12,50 €/);
    const IA = { plafondIa: 'ok' as const };
    assert.match(effetReel('reponse_base', { ...OUVERT, ...IA, position: 'auto', plafondJour: 30 }).phrase, /30 par jour au plus et 500 par tournée au plus/);
    // H13, fin (§3.2 f, §4) : l'effectif est le plus petit du plafond propre à l'automatique et du plafond du jour réglé ; le plafond par passage lu.
    assert.match(effetReel('reponse_base', { ...OUVERT, ...IA, position: 'auto', plafondJour: 80, plafondsBase: { parPassage: 12, parJour: 40 } }).phrase, /40 par jour au plus et 12 par tournée au plus/);
    assert.match(effetReel('reponse_base', { ...OUVERT, ...IA, position: 'auto', plafondJour: 8, plafondsBase: { parPassage: 12, parJour: 40 } }).phrase, /8 par jour au plus/);
    assert.equal(code('reponse_base', { ...IA, position: 'auto', plafondJour: 80, plafondsBase: { parPassage: 5, parJour: 40 }, aujourdhui: 40 }), 'auto_plafond_atteint');
    assert.equal(code('reponse_base', { ...IA, position: 'auto', plafondJour: 80, plafondsBase: { parPassage: 5, parJour: 40 }, aujourdhui: 39 }), 'auto');
    // Revue de H13, fin : la porte de l'exécuteur compte aussi TOUS les appels de rédaction du jour (ombre et « Proposer une réponse » compris) contre
    // la limite du jour (jobs/actions.ts tenterBase, compteurBase) : atteinte, rien ne part seul, même sans aucune réponse automatique du jour.
    assert.equal(code('reponse_base', { ...IA, position: 'auto', plafondJour: 10, plafondsBase: { parPassage: 5, parJour: 30 }, aujourdhui: 0, appelsBaseJour: 30 }), 'auto_plafond_atteint');
    assert.match(effetReel('reponse_base', { ...OUVERT, ...IA, position: 'auto', plafondJour: 10, plafondsBase: { parPassage: 5, parJour: 30 }, aujourdhui: 0, appelsBaseJour: 30 }).phrase, /30 rédactions sur 30/);
    assert.equal(code('reponse_base', { ...IA, position: 'auto', plafondJour: 10, plafondsBase: { parPassage: 5, parJour: 30 }, aujourdhui: 0, appelsBaseJour: 29 }), 'auto');
  });
  it('revue de la vague 4 : annulation automatique, la phrase nomme la réponse « commande trop avancée » qui part seule après un « trop tard » ; à confirmer : non', () => {
    const auto = effetReel('annulation', { ...OUVERT, position: 'auto', plafondJour: 5, aujourdhui: 1 });
    assert.equal(auto.code, 'auto');
    assert.match(auto.phrase, /5 par jour au plus \(aujourd’hui : 1\)/);
    assert.match(auto.phrase, /Si Futurlog dit que c’est trop tard, la cliente reçoit seule la réponse « commande trop avancée » selon où en est la commande chez Futurlog ; sinon, la demande vous revient\./);
    assert.doesNotMatch(effetReel('annulation', { ...OUVERT, position: 'confirme' }).phrase, /commande trop avancée/);
    assert.doesNotMatch(effetReel('adresse', { ...OUVERT, position: 'auto', plafondJour: 5 }).phrase, /commande trop avancée/);
  });
  it('H13, fin (§3.2 f) : réponse tirée de la base : plafond mensuel de dépense IA absent, atteint ou illisible = rien seul ; 80 % : seule', () => {
    for (const plafondIa of ['aucun', 'atteint', null, undefined] as const) {
      assert.equal(code('reponse_base', { position: 'auto', plafondJour: 30, plafondIa }), 'auto_sans_plafond_ia', String(plafondIa));
    }
    assert.match(effetReel('reponse_base', { ...OUVERT, position: 'auto', plafondJour: 30, plafondIa: 'aucun' }).phrase, /plafond mensuel de dépense IA/);
    assert.equal(code('reponse_base', { position: 'auto', plafondJour: 30, plafondIa: 'quatre_vingts' }), 'auto');
    assert.equal(code('reponse_base', { position: 'auto', plafondJour: null, plafondIa: 'ok' }), 'auto_sans_plafond', 'plafond propre à l\'automatique absent');
    assert.equal(code('remboursement', { position: 'auto', plafondIa: 'aucun' }), 'auto', 'le plafond IA ne lit que la base');
  });
  it('H13, fin : renvoi : preuve absente = le clic fait le premier appel ; plafonds incomplets = rien seul ; né du constat, même en ombre', () => {
    assert.equal(code('renvoi', { position: 'confirme', preuve: false }), 'apres_clic');
    assert.match(effetReel('renvoi', { ...OUVERT, position: 'confirme', preuve: false }).phrase, /vaut preuve du premier appel/);
    assert.equal(code('renvoi', { position: 'confirme', modeCron: 'ombre' }), 'apres_clic', 'la fiche naît d’un constat, pas du passage');
    assert.equal(code('renvoi', { position: 'auto', preuve: false }), 'auto_sans_preuve');
    assert.equal(code('renvoi', { position: 'auto', plafondsRenvoiComplets: false }), 'auto_sans_plafond');
    assert.equal(code('renvoi', { position: 'auto', plafondsRenvoiComplets: undefined }), 'auto_sans_plafond');
    assert.equal(code('renvoi', { position: 'auto', aujourdhui: 10 }), 'auto_plafond_atteint');
    assert.match(effetReel('renvoi', { ...OUVERT, position: 'auto', aujourdhui: 2 }).phrase, /crée seul le renvoi au prochain passage planifié.*10 par jour au plus \(aujourd’hui : 2\)/);
  });
  it('lot V3a : constat lu ouvert, la phrase du renvoi et celle de l’adresse le disent, sans changer le code ; jamais sur une position qui ne fait rien ni sur une autre action', () => {
    for (const a of ['renvoi', 'adresse'] as const) {
      for (const position of ['confirme', 'auto'] as const) {
        const sans = effetReel(a, { ...OUVERT, position });
        const avec = effetReel(a, { ...OUVERT, position, constatLu: true });
        assert.equal(avec.code, sans.code, `${a} ${position}`);
        assert.equal(avec.phrase, `${sans.phrase} ${PHRASE_CONSTAT_LU[a]}`, `${a} ${position}`);
      }
      for (const e of [{ position: 'coupe' as const }, { arret: true }, { position: 'confirme' as const, envoiManuelActif: false }]) {
        assert.equal(effetReel(a, { ...OUVERT, ...e, constatLu: true }).phrase, effetReel(a, { ...OUVERT, ...e }).phrase, `${a} ${JSON.stringify(e)}`);
      }
    }
    assert.equal(effetReel('annulation', { ...OUVERT, position: 'confirme', constatLu: true }).phrase, effetReel('annulation', { ...OUVERT, position: 'confirme' }).phrase);
  });
  it('préparation réelle : jamais en ombre', () => {
    assert.equal(preparationReelle('ombre'), false);
    assert.equal(preparationReelle('brouillon'), true);
    assert.equal(preparationReelle('envoi'), true);
  });
});

describe('revue H13 : T54 à l’état 1 (l’annulation passe par la demande F6 aux états 1, 25 et 30)', () => {
  it('le texte rendu ne dit jamais « en cours de préparation » ; le catalogue admet l’état 1', async () => {
    const md = readFileSync(new URL('../templates/client-annulation-en-cours.fr.md', import.meta.url), 'utf8');
    const corps = rendreNouveauDe('T54', md, { prenom: null, numero_commande: '#15432', transporteur: null, montant_rembourse: null }).corps;
    assert.match(corps, /#15432/);
    assert.doesNotMatch(corps, /pr[ée]paration/i, corps);
    const { MODELES_CATALOGUE } = await import('./catalogue-modeles.ts');
    assert.match(MODELES_CATALOGUE.find((m) => m.code === 'T54')!.conditionsDeFait[0]!, /^État Futurlog 1, 25 ou 30/);
  });
});

// Corrections de la vague 6 (décision par délégation, à vérifier par Simon) : levée du ticket F6 ou F7 d'un geste conclu. `fait` et `trop_tard` lèvent toujours ;
// `sans_objet` lève seulement depuis une étape qui suit la réponse « fait » de Futurlog (annulation : orderCancel ou Shopify à la main ; adresse : attente du
// transporteur) ; avant cette réponse, le ticket reste ouvert et se règle par le clic « Réclamation réglée ». Un renvoi ne lève jamais rien ; un geste d'annulation ne
// lève jamais un F7, un geste d'adresse jamais un F6.
describe('levée du ticket d\'un geste conclu (vague 6)', () => {
  it('fait, trop tard, sans objet après ou avant la réponse de Futurlog, renvoi, autres états', () => {
    const l = (type: 'annulation' | 'adresse' | 'renvoi', etat: (typeof ETATS_GESTE)[number], etape: (typeof ETAPES_GESTE)[number] | null) => {
      const r = leveeDuGesteConclu(type, etat, etape);
      return r === null ? '-' : `${r.code}:${r.detail}`;
    };
    assert.equal(l('annulation', 'fait', 'ordercancel_job'), 'F6:annulation_faite');
    assert.equal(l('annulation', 'trop_tard', 'attente_constat_f6'), 'F6:annulation_trop_tard');
    assert.equal(l('adresse', 'fait', 'attente_transporteur'), 'F7:adresse_faite');
    assert.equal(l('adresse', 'trop_tard', 'attente_constat_f7'), 'F7:adresse_trop_tard');
    for (const etape of ['ordercancel_apres_f6', 'ordercancel_job', 'annulation_shopify_main'] as const) assert.equal(l('annulation', 'sans_objet', etape), 'F6:annulation_sans_objet', etape);
    assert.equal(l('adresse', 'sans_objet', 'attente_transporteur'), 'F7:adresse_sans_objet');
    for (const etape of ['ticket_f6', 'attente_constat_f6', null] as const) assert.equal(l('annulation', 'sans_objet', etape), '-', String(etape));
    for (const etape of ['ticket_f7', 'attente_constat_f7', null] as const) assert.equal(l('adresse', 'sans_objet', etape), '-', String(etape));
    assert.equal(l('annulation', 'sans_objet', 'attente_transporteur'), '-', 'étape d\'un autre type');
    assert.equal(l('adresse', 'sans_objet', 'annulation_shopify_main'), '-', 'étape d\'un autre type');
    for (const etat of ETATS_GESTE) for (const etape of [...ETAPES_GESTE, null]) assert.equal(l('renvoi', etat, etape), '-', `renvoi ${etat} ${etape}`);
    for (const etat of ['a_confirmer', 'confirme', 'attente_futurlog', 'refuse', 'echec', 'ambigu'] as const) {
      assert.equal(l('annulation', etat, 'annulation_shopify_main'), '-', etat);
      assert.equal(l('adresse', etat, 'attente_transporteur'), '-', etat);
    }
  });
});

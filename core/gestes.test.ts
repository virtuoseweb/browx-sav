// Écritures de H12 b : règles pures (core/gestes.ts, core/gestes-positions.ts). Conception `h12/ecritures.md` §5, §8, §10, §11. Données synthétiques
// seulement (n° fictifs, aucun texte de cliente réelle).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  CONSTATS_GESTE, ETAPES_GESTE, ETATS_GESTE, ETATS_OUVERTS_GESTE, PREUVES_ACQUISES, PREUVES_LOT_0, conclureGeste, etapeInitiale, etapeSuivante, gestePermis,
  plafondsPermis, porteReponseGeste, preuvesManquantes, nomTransporteur, constatFerme,
} from './gestes.ts';
import type { EntreeConclusion, FaitsShopifyGeste, PorteReponse, ReglagesPorte, RelectureGeste } from './gestes.ts';
import { CLES_GESTES, MESURES_LEVEES, POSITIONS_GESTE, TYPES_GESTE, positionDeValeur } from './gestes-positions.ts';
import { POSITIONS_GESTE as POSITIONS_BASE } from '../store/connaissance-reglages.ts';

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
const renvoi = (p: Partial<Extract<EntreeConclusion, { demande: 'renvoi' }>> = {}): EntreeConclusion => ({
  demande: 'renvoi', constat: 'futurlog_reconnait_erreur', ticketF2Cree: true, ticketPerteCree: false, renvoiApresPerteRenseigne: false,
  lignes: [{ sku: 'BX-KIT-01', quantite: 1 }], shopify: SHOPIFY, ...p,
});
const aucun = (e: EntreeConclusion) => { const c = conclureGeste(e); return 'aucun' in c ? c.aucun : `geste:${c.type}:${c.voie}`; };

describe('positions et clés des gestes (H12 f)', () => {
  it('trois gestes, trois positions identiques au contrat de la base de connaissance ; absent = coupé ; valeur inconnue lève', () => {
    assert.deepEqual([...TYPES_GESTE], ['annulation', 'adresse', 'renvoi']);
    assert.deepEqual([...POSITIONS_GESTE], [...POSITIONS_BASE]);
    assert.deepEqual(Object.values(CLES_GESTES), ['geste_annulation', 'geste_adresse', 'geste_renvoi']);
    assert.equal(positionDeValeur(null), 'coupe');
    for (const p of POSITIONS_GESTE) assert.equal(positionDeValeur(p), p);
    for (const v of ['', 'Auto', 'confirmation', 'oui']) assert.throws(() => positionDeValeur(v), /position inconnue/, v);
  });
  it('le remboursement n\'est pas un geste (jamais d\'automatique, H9) ; aucune mesure levée au 2026-11-20', () => {
    assert.ok(!(TYPES_GESTE as readonly string[]).includes('remboursement'));
    assert.ok(!Object.values(CLES_GESTES).some((c) => /rembours/.test(c)));
    assert.deepEqual(MESURES_LEVEES, { annulation: false, adresse: false, renvoi: false });
  });
  it('module des positions sans import (lu par l\'application à travers store/reglages.ts)', () => {
    assert.doesNotMatch(readFileSync(new URL('./gestes-positions.ts', import.meta.url), 'utf8'), /^import /m);
  });
});

describe('conclureGeste : annulation (§5.1)', () => {
  it('état 1 sans colis, Shopify non expédiée et payée : CancelOrder ; 25 et 30 sans colis : demande F6', () => {
    assert.equal(aucun(annulation()), 'geste:annulation:cancelorder');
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
    assert.equal(aucun(annulation({ texte: 'Bonjour, je souhaite annuler ma commande 15432 et être remboursée.' })), 'remboursement_mele');
    assert.equal(aucun(annulation({ texte: 'Hola, quiero cancelar mi pedido 15432 por favor, gracias.' })), 'hors_vocabulaire');
    assert.equal(aucun(annulation({ texte: 'Hello, please cancel my order 15432, thank you' })), 'geste:annulation:cancelorder');
    assert.equal(aucun(annulation({ texte: 'Bonjour, je souhaite annuler ma commande 15432 et 15433.' })), 'hors_vocabulaire', 'seul le n° retenu est un nombre admis');
    assert.equal(aucun(annulation({ texte: 'Bonjour, je souhaite annuler ma commande 15432, je n\'en ai plus besoin.' })), 'geste:annulation:cancelorder');
    assert.equal(aucun(annulation({ lexiqueAdresse: true })), 'adresse_ou_relais');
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
  it('état autre que 1 sans colis, voie 2, A ≠ B, remboursement, Shopify expédiée : aucun geste', () => {
    for (const etat of [25, 30, 6, 40, 90, null]) assert.equal(aucun(modification({ futurlog: { etat, colis: false } })), 'etat_futurlog', String(etat));
    assert.equal(aucun(modification({ voieIdentite: 3 })), 'identite_voie');
    assert.equal(aucun(modification({ intentionA: 'annulation' })), 'intentions_divergentes');
    assert.equal(aucun(modification({ texte: 'Je me suis trompée d\'adresse, sinon remboursez-moi la commande 15432.' })), 'remboursement_mele');
    assert.equal(aucun(modification({ shopify: { ...SHOPIFY, expedition: 'FULFILLED' } })), 'shopify_expediee');
    assert.equal(aucun(modification({ shopify: { ...SHOPIFY, annulee: true } })), 'deja_annulee');
  });
});

describe('conclureGeste : renvoi (§5.3, constats d\'une personne)', () => {
  it('« Futurlog reconnaît l\'erreur » sur F2 créé avec SKU et quantités : renvoi ; sans F2 ou sans lignes : aucun', () => {
    assert.equal(aucun(renvoi()), 'geste:renvoi:ordercreate');
    assert.equal(aucun(renvoi({ ticketF2Cree: false })), 'sans_ticket');
    assert.equal(aucun(renvoi({ lignes: [] })), 'sans_lignes');
    assert.equal(aucun(renvoi({ lignes: [{ sku: 'BX-KIT-01', quantite: 0 }] })), 'sans_lignes');
    assert.equal(aucun(renvoi({ lignes: [{ sku: '', quantite: 1 }] })), 'sans_lignes');
  });
  it('« perte confirmée » : seulement si renvoi_apres_perte est renseigné (D8) ; sinon « à vous »', () => {
    assert.equal(aucun(renvoi({ constat: 'perte_confirmee', ticketF2Cree: false, ticketPerteCree: true })), 'renvoi_apres_perte_vide');
    assert.equal(aucun(renvoi({ constat: 'perte_confirmee', ticketF2Cree: false, ticketPerteCree: true, renvoiApresPerteRenseigne: true })), 'geste:renvoi:ordercreate');
    assert.equal(aucun(renvoi({ constat: 'perte_confirmee', ticketF2Cree: true, ticketPerteCree: false, renvoiApresPerteRenseigne: true })), 'sans_ticket');
  });
  it('origine annulée ou remboursée : aucun renvoi', () => {
    assert.equal(aucun(renvoi({ shopify: { ...SHOPIFY, annulee: true } })), 'deja_annulee');
    assert.equal(aucun(renvoi({ shopify: { ...SHOPIFY, rembourse: true } })), 'deja_traitee');
  });
});

// ---------- porte de la réponse (§8.8) ----------
const REGLAGES: ReglagesPorte = { arret: false, envoiManuelActif: true, envoiActif: true, modePassage: 'envoi', disjoncteurOuvert: false };
const ouverte = (p: PorteReponse): string => (p.ouverte ? 'ouverte' : p.motif);

describe('porteReponseGeste : une seule porte pour la réponse d\'un geste (§8.8)', () => {
  it('coupé : fermée ; ombre : fermée ; arrêt : fermée dans toute position', () => {
    assert.equal(ouverte(porteReponseGeste('annulation', 'coupe', REGLAGES, true)), 'position_coupee');
    assert.equal(ouverte(porteReponseGeste('annulation', 'ombre', REGLAGES, true)), 'ombre');
    for (const p of ['confirme', 'auto'] as const) assert.equal(ouverte(porteReponseGeste('renvoi', p, { ...REGLAGES, arret: true }, true)), 'arret', p);
  });
  it('à confirmer : envoi manuel ouvert et texte vu par une personne ; envoi automatique coupé sans effet', () => {
    assert.equal(ouverte(porteReponseGeste('annulation', 'confirme', { ...REGLAGES, envoiActif: false, modePassage: 'ombre' }, true)), 'ouverte');
    assert.equal(ouverte(porteReponseGeste('annulation', 'confirme', { ...REGLAGES, envoiManuelActif: false }, true)), 'envoi_manuel_coupe');
    assert.equal(ouverte(porteReponseGeste('annulation', 'confirme', REGLAGES, false)), 'texte_non_vu');
  });
  it('automatique : fermée tant que la mesure du geste n\'est pas levée (aucune au 2026-11-20), quels que soient les réglages', () => {
    for (const t of TYPES_GESTE) assert.equal(ouverte(porteReponseGeste(t, 'auto', REGLAGES, true)), 'auto_non_mesure', t);
  });
  it('automatique avec une mesure levée (cas du test) : envoi actif, disjoncteur fermé, passage en mode envoi', () => {
    const leve = { annulation: true, adresse: true, renvoi: true };
    assert.equal(ouverte(porteReponseGeste('renvoi', 'auto', REGLAGES, false, leve)), 'ouverte');
    assert.equal(ouverte(porteReponseGeste('renvoi', 'auto', { ...REGLAGES, envoiActif: false }, false, leve)), 'envoi_coupe');
    assert.equal(ouverte(porteReponseGeste('renvoi', 'auto', { ...REGLAGES, disjoncteurOuvert: true }, false, leve)), 'disjoncteur_ouvert');
    for (const m of ['ombre', 'brouillon', 'manuels'] as const) assert.equal(ouverte(porteReponseGeste('renvoi', 'auto', { ...REGLAGES, modePassage: m }, false, leve)), 'mode_passage', m);
  });
});

// ---------- relecture juste avant l'appel (§8.2) ----------
const PORTE_OUVERTE: PorteReponse = { ouverte: true };
const FIL = { messageClienteApres: false, reponseEquipeApres: false, humain: false, gele: false };
const TOUTES = [...PREUVES_LOT_0];
const relecture = (p: Partial<RelectureGeste> = {}): RelectureGeste => ({
  type: 'annulation', etape: 'cancelorder', porte: PORTE_OUVERTE, fil: FIL, futurlog: { etat: 1, colis: false }, shopify: SHOPIFY, preuves: TOUTES, ...p,
});
const permis = (r: RelectureGeste): string => { const p = gestePermis(r); return p.permis ? 'permis' : p.motif; };

describe('gestePermis : relecture juste avant chaque appel (§8.2)', () => {
  it('annulation à l\'état 1 relu toujours 1 sans colis, Shopify inchangée : permis (preuves du lot 0 supposées acquises)', () => {
    assert.equal(permis(relecture()), 'permis');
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
  it('annulation état 1 : Futurlog passé en préparation, colisé, illisible ; Shopify annulée, expédiée, remboursée, non payée : arrêt', () => {
    for (const etat of [25, 30, 6, null]) assert.equal(permis(relecture({ futurlog: { etat, colis: false } })), 'etat_change', String(etat));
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
  it('orderCancel après CancelOrder accepté : 1 ou 6 sans colis ; colisée entre-temps : arrêt', () => {
    for (const etat of [1, 6]) assert.equal(permis(relecture({ etape: 'ordercancel_apres_cancelorder', futurlog: { etat, colis: false } })), 'permis', String(etat));
    assert.equal(permis(relecture({ etape: 'ordercancel_apres_cancelorder', futurlog: { etat: 30, colis: true } })), 'etat_change');
  });
  it('demande F6 : 25 ou 30 sans colis, ou 1 après un CancelOrder refusé', () => {
    for (const etat of [1, 25, 30]) assert.equal(permis(relecture({ etape: 'ticket_f6', futurlog: { etat, colis: false } })), 'permis', String(etat));
    assert.equal(permis(relecture({ etape: 'ticket_f6', futurlog: { etat: 30, colis: true } })), 'etat_change');
  });
  it('adresse : état 1 ; adresse Shopify changée par la personne, même pays ; sinon arrêt', () => {
    const adresse = (p: Partial<RelectureGeste> = {}) => relecture({ type: 'adresse', etape: 'ticket_f7', adresse: { empreinteGardee: 'a'.repeat(64), empreinteRelue: 'b'.repeat(64), paysGarde: 'FR', paysRelu: 'FR' }, ...p });
    assert.equal(permis(adresse()), 'permis');
    assert.equal(permis(adresse({ futurlog: { etat: 25, colis: false } })), 'etat_change');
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
    assert.equal(permis(r({ rechercheSure: false })), 'recherche_incertaine');
    assert.equal(permis(r({ stockSuffisant: false })), 'stock');
    assert.equal(permis(r({ lignesRemboursees: true })), 'deja_fait');
    assert.equal(permis(r({}, { shopify: { ...SHOPIFY, annulee: true } })), 'deja_fait');
    assert.equal(permis(relecture({ type: 'renvoi', etape: 'ordercreate', renvoi: undefined })), 'renvoi_non_relu');
  });
  it('étape qui n\'appartient pas au geste : refusée', () => {
    assert.equal(permis(relecture({ type: 'adresse', etape: 'cancelorder' })), 'etape_hors_geste');
    assert.equal(permis(relecture({ type: 'renvoi', etape: 'ticket_f6' })), 'etape_hors_geste');
  });
});

describe('T58 : transporteur traduit par une table fixe, constat fermé tant que le texte ne peut être montré (revue du lot D)', () => {
  it('codes attestés traduits ; code inconnu, collé ou absent : null (envoi bloqué)', () => {
    assert.equal(nomTransporteur('MRE_24R'), 'Mondial Relay');
    assert.equal(nomTransporteur('CPR_72A'), 'Colis Privé');
    assert.equal(nomTransporteur('CHR_18P'), 'Chronopost');
    assert.equal(nomTransporteur('GLS_DEU'), 'GLS');
    assert.equal(nomTransporteur('UPS_STD'), 'UPS');
    for (const c of ['COLISPRIVE', 'ENL_COL', 'XYZ_1', '', null]) assert.equal(nomTransporteur(c), null, String(c));
  });
  it('« Futurlog a fait le changement » d’une adresse : fermé, motif nommé ; les autres constats restent ouverts', () => {
    assert.equal(constatFerme('attente_constat_f7', 'futurlog_fait'), 'reponse_non_montree');
    assert.equal(constatFerme('attente_constat_f7', 'repris'), null);
    assert.equal(constatFerme('attente_constat_f7', 'futurlog_trop_tard'), null);
    assert.equal(constatFerme('attente_constat_f6', 'futurlog_fait'), null);
  });
});

describe('inconnues du lot 0 : chemins fermés par le code, motif nommé', () => {
  it('aucune preuve acquise au 2026-11-20', () => {
    assert.deepEqual([...PREUVES_ACQUISES], []);
    assert.deepEqual([...PREUVES_LOT_0], ['cancelorder_forme', 'ordercancel_sans_remboursement', 'ordercreate_jeton']);
  });
  it('par défaut (preuves réelles) : CancelOrder, orderCancel, orderCreate et la demande F6 (l\'annulation finit par orderCancel) refusés ; la demande F7 ne dépend d\'aucune', () => {
    const sans = (p: Partial<RelectureGeste>) => { const r = relecture(p); delete (r as { preuves?: unknown }).preuves; return gestePermis(r); };
    assert.deepEqual(sans({}), { permis: false, motif: 'preuve_manquante', preuves: ['cancelorder_forme', 'ordercancel_sans_remboursement'] });
    assert.deepEqual(sans({ etape: 'ordercancel_apres_f6', futurlog: { etat: 6, colis: false } }), { permis: false, motif: 'preuve_manquante', preuves: ['ordercancel_sans_remboursement'] });
    assert.deepEqual(sans({ type: 'renvoi', etape: 'ordercreate', renvoi: { stockSuffisant: true, renvoiTrouve: false, rechercheSure: true, lignesRemboursees: false } }), { permis: false, motif: 'preuve_manquante', preuves: ['ordercreate_jeton'] });
    assert.deepEqual(preuvesManquantes('ticket_f6'), ['ordercancel_sans_remboursement']);
    assert.deepEqual(preuvesManquantes('ticket_f7'), []);
    assert.deepEqual(preuvesManquantes('ordercancel_job'), ['ordercancel_sans_remboursement']);
  });
});

describe('etapeSuivante (§5, §8.1, §8.4)', () => {
  it('annulation à l\'état 1 : CancelOrder accepté, orderCancel, job relu jusqu\'à la fin, fait', () => {
    assert.equal(etapeInitiale('annulation', 'cancelorder'), 'cancelorder');
    assert.deepEqual(etapeSuivante('cancelorder', 'accepte'), { etape: 'ordercancel_apres_cancelorder', etat: 'confirme' });
    assert.deepEqual(etapeSuivante('ordercancel_apres_cancelorder', 'accepte'), { etape: 'ordercancel_job', etat: 'confirme' });
    assert.deepEqual(etapeSuivante('ordercancel_job', 'job_en_cours'), { etape: 'ordercancel_job', etat: 'confirme' });
    assert.deepEqual(etapeSuivante('ordercancel_job', 'job_fini'), { etape: null, etat: 'fait' });
    assert.deepEqual(etapeSuivante('ordercancel_job', 'job_echec'), { etape: null, etat: 'echec', detail: 'ordercancel_echec' });
  });
  it('CancelOrder refusé par un code sûr (MPO/MPM) : demande F6 ; orderCancel refusé après CancelOrder : échec nommé', () => {
    assert.deepEqual(etapeSuivante('cancelorder', 'refuse_sur'), { etape: 'ticket_f6', etat: 'confirme' });
    assert.deepEqual(etapeSuivante('ordercancel_apres_cancelorder', 'refuse_sur'), { etape: null, etat: 'echec', detail: 'annulee_futurlog_pas_shopify' });
  });
  it('issue inconnue à toute étape d\'appel : ambigu, jamais rejoué (aucune étape suivante)', () => {
    for (const e of ['cancelorder', 'ordercancel_apres_cancelorder', 'ordercancel_apres_f6', 'ticket_f6', 'ticket_f7', 'ordercreate'] as const) {
      assert.deepEqual(etapeSuivante(e, 'ambigu'), { etape: null, etat: 'ambigu', detail: `${e}_ambigu` }, e);
    }
  });
  it('demandes F6 et F7 : attente de Futurlog ; constats d\'une personne', () => {
    assert.equal(etapeInitiale('annulation', 'ticket_f6'), 'ticket_f6');
    assert.equal(etapeInitiale('adresse', 'ticket_f7'), 'ticket_f7');
    assert.deepEqual(etapeSuivante('ticket_f6', 'accepte'), { etape: 'attente_constat_f6', etat: 'attente_futurlog' });
    assert.deepEqual(etapeSuivante('ticket_f7', 'accepte'), { etape: 'attente_constat_f7', etat: 'attente_futurlog' });
    assert.deepEqual(etapeSuivante('attente_constat_f6', 'futurlog_fait'), { etape: 'ordercancel_apres_f6', etat: 'confirme' });
    assert.deepEqual(etapeSuivante('attente_constat_f7', 'futurlog_fait'), { etape: null, etat: 'fait' });
    for (const e of ['attente_constat_f6', 'attente_constat_f7'] as const) {
      assert.deepEqual(etapeSuivante(e, 'futurlog_trop_tard'), { etape: null, etat: 'trop_tard' }, e);
      assert.deepEqual(etapeSuivante(e, 'repris'), { etape: null, etat: 'sans_objet', detail: 'repris' }, e);
    }
  });
  it('renvoi : orderCreate accepté = fait ; issue sans sens pour l\'étape : erreur', () => {
    assert.equal(etapeInitiale('renvoi', 'ordercreate'), 'ordercreate');
    assert.deepEqual(etapeSuivante('ordercreate', 'accepte'), { etape: null, etat: 'fait' });
    assert.throws(() => etapeSuivante('ordercreate', 'futurlog_fait'), /issue sans sens/);
    assert.throws(() => etapeSuivante('attente_constat_f6', 'accepte'), /issue sans sens/);
    assert.throws(() => etapeInitiale('renvoi', 'ticket_f6'), /voie hors geste/);
  });
  it('listes fermées cohérentes : états ouverts inclus dans les états, constats', () => {
    assert.ok(ETATS_OUVERTS_GESTE.every((e) => (ETATS_GESTE as readonly string[]).includes(e)));
    assert.deepEqual([...CONSTATS_GESTE], ['futurlog_fait', 'futurlog_trop_tard', 'repris']);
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

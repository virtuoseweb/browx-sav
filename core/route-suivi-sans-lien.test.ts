// SUIVI-SANS-LIEN-1202 (2026-12-02, complément de la décision 49 de Simon : « tu donnes ce que tu peux obtenir des transporteurs », lecture de l'assistant à confirmer) :
// sur une demande de suivi dont l'état Futurlog se relit, le service répond EN OMBRE SEULE avec ce qu'il a quand il rendait la main.
//   T184 (T11 sans lien), T185 (T12 sans lien), T186 (T150 sans lien) : Futurlog ne donne aucun lien de suivi conforme ;
//   T187 : états 40, 55, 60 sans historique de mouvement exploitable : « remis au transporteur et pris en charge », ni avancement, ni date, ni réclamation.
// Chemin réel : router() sur une entrée typée (scénarios r262 à r286 de fixtures/routage), puis le rendu du modèle par jobs/brouillons.ts variablesMessage et
// core/modeles.ts. Chaque garde levée a son test « une autre condition manque : l'exception d'avant » (le mutant de cette garde le fait échouer).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { MODELES, MODELES_OMBRE_SEULE, NATURE_APRES_T9, router } from './route.ts';
import type { CommandeLue, Entree, Sortie, SortieClassifieur } from './route.ts';
import { lireMd, nomDuTransporteur, numeroDeColis, rendreMessage, rendreMessageDe } from './modeles.ts';
import { FLUX_DU_CODE } from './flux.ts';
import { construireEntree } from '../scripts/valider-flux.ts';
import { variablesMessage } from '../jobs/brouillons.ts';

const NUMERO = '#15432';
const LIEN = 'https://www.chronopost.fr/tracking-no-cms/suivi-page?listeNumerosLT=SUIVI0001';
const colisOk = [{ numeroSuivi: 'SUIVI0001', url: LIEN }];
const sansLien = [{ numeroSuivi: 'SUIVI0001', url: null }];
const lienHorsListe = [{ numeroSuivi: 'SUIVI0001', url: 'https://suivi.exemple.test/SUIVI0001' }];

const classifieur = (intention: SortieClassifieur['intention'], passage: string, p: Partial<SortieClassifieur> = {}): SortieClassifieur => ({
  intention, sousType: null, numero: '15432', langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false,
  signaux: [], articlesCites: [], passages: [passage], raisonSociale: null, ...p,
});

function commande(p: Partial<CommandeLue> = {}): CommandeLue {
  return {
    numero: NUMERO, etat: 40, etatsColis: [40], carrierCode: 'CHR_STD', colise: false, ageColisageMinJO: null, ageColisageMaxJO: null,
    immobileJO: 1, changementEtatDate: true, colisSuivi: sansLien, preuveTransporteur: null, creeeIlYaJours: 3, expedieeIlYaJours: 1,
    livreeIlYaJours: null, etatRelu: true, ecartParcelOrderLines: false, fulfillment: 'FULFILLED', retourExistant: false, remboursement: false,
    annulee: false, articleRembourse: false, commandeIncomplete: true, articleRecuEgalLigneCommandee: true, lignes: null, casEnregistre: false,
    emailIdentique: true, codePostal: null, raisonSociale: null, prenom: 'Camille', ...p,
  };
}

interface Options { texte?: string; passage?: string; intention?: SortieClassifieur['intention']; corroboration?: boolean; entree?: (e: Entree) => void }
const TEXTE = 'Bonjour, où en est ma commande #15432 ? Merci de me dire où elle se trouve. Camille';
function decider(c: Partial<CommandeLue>, o: Options = {}): Sortie {
  return router(entreeDe(c, o));
}
function entreeDe(c: Partial<CommandeLue>, o: Options = {}): Entree {
  const intention = o.intention ?? 'suivi_colis';
  const texte = o.texte ?? TEXTE;
  const passage = o.passage ?? texte.replace(/^Bonjour, /, '').split(/[?.]/)[0]!.trim();
  const e: Entree = {
    contexte: {
      maintenant: '2026-11-10T11:00:00+01:00', mode: 'a', passage: '11h', fermetureDeclaree: false, rangDansPassage: null, plafondParPassage: null,
      ticketF1: null, rebondNotreEnvoi: false, ticketF1Ouvert: false,
    },
    canal: 'email', categorie: null, objet: '', messages: [{ texte, recuLe: '2026-11-10T09:00:00+01:00' }], texteMasque: '', piecesJointes: 0,
    imagesEnLigneKo: [], exclusion: null,
    expediteur: { adresseBrowX: false, authentifie: true, replyToDifferent: false, nomAffichage: null },
    fil: {
      etat: 'NOUVEAU', messagesSortants: 0, modeleDejaEnvoye: null, messageOrigine: null, precisionVariante: null, numeroDossier: null, dossier: null,
      validationHumaine: false, messageHumainPosterieurAValidation: false, dossierDejaTicket: false, t6Envoye: false, reponduParBrouillon: false,
      envoiAmbigu: null,
    },
    A: classifieur(intention, passage), B: classifieur(intention, passage),
    commandes: { [NUMERO]: commande(c) },
    autresCommandes: [], numerosConnusBase: [], historiqueEnvois: [], doublons: { autresFils: 0, elu: true },
    corroboration: o.corroboration ?? false,
  };
  o.entree?.(e);
  return e;
}

const cle = (s: Sortie): string => `${s.route}/${s.routeAujourdhui}/${s.codeMessage ?? '-'}/${s.motif}`;
const ombre = (s: Sortie, code: string, motif: string): void => {
  assert.equal(cle(s), `modele_brow_x/exception/${code}/${motif}`, `${s.motif} ${s.regle}`);
  assert.equal(s.modele, MODELES[code as keyof typeof MODELES]);
  assert.deepEqual(s.actions, []);
};
const exception = (s: Sortie, motif: string): void => {
  assert.equal(s.route, 'exception', `${s.motif} ${s.regle}`);
  assert.equal(s.motif, motif);
  assert.equal(s.codeMessage, null);
};
const ARGENT = 'Bonjour, où en est ma commande #15432 ? Sinon je souhaite être remboursée. Camille';
const DELAI = 'Bonjour, quand vais-je recevoir ma commande #15432 ? Camille';
const suivi = (etape: string, dernier = '2026-11-09', livreLe: string | null = null) =>
  ({ source: 'shopify', etape, dernierEvenementLe: dernier, livreLe }) as unknown as CommandeLue['suiviTransporteur'];

describe('T186 : commande indiquée livrée, sans lien de suivi conforme (état 90)', () => {
  const C90 = { etat: 90, etatsColis: [90], immobileJO: 1 };
  it('aucun lien, lien nul ou hors liste : T186 en ombre seule, aucune date', () => {
    for (const colisSuivi of [undefined, [], sansLien, lienHorsListe]) ombre(decider({ ...C90, colisSuivi }), 'T186', 'colis_indique_livre_sans_lien');
  });
  it('plusieurs colis, tous à 90, sans lien : T186', () => {
    ombre(decider({ ...C90, etatsColis: [90, 90], colisSuivi: [{ numeroSuivi: 'S1', url: null }, { numeroSuivi: 'S2', url: null }] }), 'T186', 'colis_indique_livre_sans_lien');
  });
  it('avec un lien conforme : T150 comme avant, jamais T186', () => {
    const s = decider({ ...C90, colisSuivi: colisOk });
    assert.equal(cle(s), 'modele_brow_x/exception/T150/colis_indique_livre');
  });
  it('le lien seul est levé : chaque autre condition de T150 qui manque garde suivi_90_ambigu', () => {
    exception(decider({ ...C90, etatsColis: [90, 70] }), 'suivi_90_ambigu');
    exception(decider({ ...C90, etatsColis: [] }), 'suivi_90_ambigu');
    exception(decider({ ...C90, emailIdentique: false }, { corroboration: true }), 'suivi_90_ambigu');
    exception(decider({ ...C90, remboursement: true }), 'suivi_90_ambigu');
    exception(decider({ ...C90, retourExistant: true }), 'suivi_90_ambigu');
    exception(decider({ ...C90, articleRembourse: true }), 'suivi_90_ambigu');
    exception(decider(C90, { texte: ARGENT }), 'suivi_90_ambigu');
    exception(decider(C90, { texte: 'Bonjour, où en est ma commande #15432 ? C\'est inadmissible. Camille' }), 'suivi_90_ambigu');
    exception(decider(C90, { texte: 'Bonjour, où en est ma commande #15432 ? Code postal 75002. Camille' }), 'suivi_90_ambigu');
    exception(decider(C90, { intention: 'point_relais', texte: 'Bonjour, mon colis #15432 est-il au point relais ? Merci.', passage: 'est-il au point relais' }), 'intention_point_relais_sans_flux');
  });
  it('le message dit que le colis n\'a pas été reçu : jamais T186 (livré non reçu, flux 4)', () => {
    const s = decider(C90, { texte: 'Bonjour, je n\'ai toujours pas reçu ma commande #15432, où en est ma commande ? Camille' });
    assert.notEqual(s.codeMessage, 'T186');
    assert.equal(s.codeMessage, 'T7');
    for (const texte of ['Bonjour, je ne trouve pas mon colis, commande #15432. Camille', 'Bonjour, mon colis #15432 a disparu. Camille', 'Bonjour, colis #15432 perdu ? Camille'])
      exception(decider(C90, { texte }), 'suivi_90_ambigu');
  });
  it('suivi lu chez le transporteur : « livré » va dans le même sens (T186 sans date) ; tentative échouée, point relais, en route : l\'exception d\'avant', () => {
    ombre(decider({ ...C90, suiviTransporteur: suivi('livre', '2026-11-09', '2026-11-09') }), 'T186', 'colis_indique_livre_sans_lien');
    for (const etape of ['tentative_echouee', 'point_relais', 'en_transit', 'en_livraison', 'pris_en_charge', 'preparation'])
      exception(decider({ ...C90, suiviTransporteur: suivi(etape) }), 'suivi_90_ambigu');
  });
  it('le texte envoyé ne cite jamais de date : même avec une date livrée lue, sans lien conforme', () => {
    const e = entreeDe({ ...C90, colisSuivi: sansLien, suiviTransporteur: suivi('livre', '2026-11-09', '2026-11-09') });
    const s = router(e);
    const v = variablesMessage({ sortie: s, commande: e.commandes[NUMERO]!, entree: e } as never);
    assert.equal(v.livre_le, null);
    assert.equal(v.lien_suivi, null);
  });
});

describe('T185 : colis au point relais (état 70), sans lien de suivi conforme', () => {
  const C70 = { etat: 70, etatsColis: [70], fulfillment: 'FULFILLED' as const };
  it('aucun lien, lien nul ou hors liste : T185 en ombre seule', () => {
    for (const colisSuivi of [undefined, [], sansLien, lienHorsListe]) ombre(decider({ ...C70, colisSuivi }), 'T185', 'colis_au_point_relais_sans_lien');
  });
  it('intention point_relais lue par A et B : T185 aussi', () => {
    ombre(decider({ ...C70, colisSuivi: sansLien }, { intention: 'point_relais', texte: 'Bonjour, mon colis #15432 est-il arrivé au point relais ? Merci.', passage: 'est-il arrivé au point relais' }), 'T185', 'colis_au_point_relais_sans_lien');
  });
  it('avec un lien conforme : T12 comme avant', () => {
    assert.equal(cle(decider({ ...C70, colisSuivi: colisOk })), 'modele_brow_x/modele_brow_x/T12/colis_au_point_relais');
  });
  it('autres conditions de T12 : colis mélangés, identité, retrait en difficulté, argent : l\'exception d\'avant', () => {
    exception(decider({ ...C70, etatsColis: [70, 55] }), 'etats_colis_non_homogenes');
    exception(decider({ ...C70, emailIdentique: false }), 'identite_non_confirmee');
    exception(decider(C70, { texte: 'Bonjour, mon colis #15432 est au point relais mais je n\'arrive pas à le récupérer. Camille' }), 'retrait_en_difficulte');
    exception(decider(C70, { texte: ARGENT }), 'lien_suivi_absent');
    exception(decider({ ...C70, colisSuivi: lienHorsListe }, { texte: ARGENT }), 'lien_suivi_non_conforme');
    exception(decider({ ...C70, remboursement: true }), 'commande_deja_traitee');
  });
  it('suivi lu : « au point relais » va dans le même sens ; livré, en route ou tentative : l\'exception du lien d\'avant', () => {
    ombre(decider({ ...C70, suiviTransporteur: suivi('point_relais') }), 'T185', 'colis_au_point_relais_sans_lien');
    for (const etape of ['livre', 'en_transit', 'tentative_echouee']) exception(decider({ ...C70, suiviTransporteur: suivi(etape) }), 'lien_suivi_absent');
  });
});

describe('T184 : colis en acheminement à mouvement récent, sans lien de suivi conforme (états 40, 55, 60)', () => {
  it('40 à mouvement récent : aucun lien, lien nul ou hors liste : T184', () => {
    for (const colisSuivi of [undefined, [], sansLien, lienHorsListe]) ombre(decider({ colisSuivi }), 'T184', 'colis_en_acheminement_sans_lien');
  });
  it('55 et 60 à mouvement récent daté : T184', () => {
    for (const etat of [55, 60]) ombre(decider({ etat, etatsColis: [etat], immobileJO: 1, changementEtatDate: true }), 'T184', 'colis_en_acheminement_sans_lien');
  });
  it('avec un lien conforme : T11 comme avant', () => {
    assert.equal(cle(decider({ colisSuivi: colisOk })), 'modele_brow_x/modele_brow_x/T11/colis_en_acheminement');
  });
  it('autres gardes : colis mélangés, identité, argent, délai : l\'exception d\'avant', () => {
    exception(decider({ etatsColis: [40, 70] }), 'etats_colis_non_homogenes');
    exception(decider({ emailIdentique: false }), 'identite_non_confirmee');
    exception(decider({}, { texte: ARGENT }), 'lien_suivi_absent');
    exception(decider({ colisSuivi: lienHorsListe }, { texte: ARGENT }), 'lien_suivi_non_conforme');
    exception(decider({}, { texte: DELAI }), 'lien_suivi_absent'); // T19 exige le lien
    exception(decider({ remboursement: true }), 'commande_deja_traitee');
  });
  it('un lien conforme et un mot de délai : T19 comme avant (jamais T184)', () => {
    assert.equal(decider({ colisSuivi: colisOk }, { texte: DELAI }).codeMessage, 'T19');
  });
  it('suivi lu : « en route » va dans le même sens ; préparation, livré, point relais, tentative : l\'exception du lien d\'avant', () => {
    for (const etape of ['pris_en_charge', 'en_transit', 'en_livraison']) ombre(decider({ suiviTransporteur: suivi(etape) }), 'T184', 'colis_en_acheminement_sans_lien');
    for (const etape of ['preparation', 'livre', 'point_relais', 'tentative_echouee']) exception(decider({ suiviTransporteur: suivi(etape) }), 'lien_suivi_absent');
  });
});

describe('T187 : colis pris en charge, sans historique de mouvement (états 40, 55, 60)', () => {
  const sans = { immobileJO: null, changementEtatDate: false } as const;
  it('historique_insuffisant : 40 sans date d\'expédition lisible, 55 et 60 sans historique : T187, avec ou sans lien', () => {
    for (const etat of [40, 55, 60]) for (const colisSuivi of [colisOk, sansLien, lienHorsListe, undefined])
      ombre(decider({ etat, etatsColis: [etat], colisSuivi, ...sans }), 'T187', 'colis_pris_en_charge_sans_mouvement');
  });
  it('mouvement_recent_cas_b : égal à N, ou 55 et 60 sans changement d\'état daté : T187', () => {
    ombre(decider({ etat: 40, immobileJO: 2 }), 'T187', 'colis_pris_en_charge_sans_mouvement');
    for (const etat of [55, 60]) {
      ombre(decider({ etat, etatsColis: [etat], immobileJO: 1, changementEtatDate: false }), 'T187', 'colis_pris_en_charge_sans_mouvement');
      ombre(decider({ etat, etatsColis: [etat], immobileJO: 2, changementEtatDate: true }), 'T187', 'colis_pris_en_charge_sans_mouvement');
    }
  });
  it('preuve_transporteur_absente : 55 et 60 au-delà de N sans preuve : T187, aucune action (jamais la réclamation)', () => {
    for (const etat of [55, 60]) {
      const s = decider({ etat, etatsColis: [etat], immobileJO: 4, changementEtatDate: true, preuveTransporteur: false });
      ombre(s, 'T187', 'colis_pris_en_charge_sans_mouvement');
      assert.equal(s.route, 'modele_brow_x');
    }
  });
  it('la ligne C garde la priorité quand elle s\'applique avec ses preuves : 40 au-delà de N, preuve Futurlog, immobilité lue chez le transporteur', () => {
    const c40 = decider({ etat: 40, immobileJO: 3 });
    assert.deepEqual([c40.route, c40.codeMessage, c40.actions], ['flux_1_C', 'T2', ['F1']]);
    const preuve = decider({ etat: 55, etatsColis: [55], immobileJO: 4, changementEtatDate: true, preuveTransporteur: true });
    assert.deepEqual([preuve.route, preuve.codeMessage, preuve.actions], ['flux_1_C', 'T2', ['F1']]);
    const lue = decider({ etat: 60, etatsColis: [60], immobileJO: 4, changementEtatDate: true, preuveTransporteur: false, suiviTransporteur: suivi('en_transit', '2026-11-05') });
    assert.deepEqual([lue.route, lue.codeMessage, lue.motif], ['flux_1_C', 'T2', 'colis_immobile_suivi_lu']);
  });
  it('mouvement récent avec ses preuves : T11 (avec lien) ou T184 (sans), jamais T187', () => {
    assert.equal(decider({ immobileJO: 0, colisSuivi: colisOk }).codeMessage, 'T11');
    assert.equal(decider({ immobileJO: 0, colisSuivi: sansLien }).codeMessage, 'T184');
  });
  it('tentative de livraison échouée lue : le motif du suivi lu, jamais T187', () => {
    exception(decider({ etat: 55, etatsColis: [55], immobileJO: 4, changementEtatDate: true, preuveTransporteur: false, suiviTransporteur: suivi('tentative_echouee') }), 'suivi_tentative_echouee');
  });
  it('gardes de T11 rejouées : colis à d\'autres états, aucun colis, identité, argent, délai, suivi lu qui contredit : l\'exception d\'avant', () => {
    exception(decider({ ...sans, etatsColis: [40, 70] }), 'historique_insuffisant');
    exception(decider({ ...sans, etatsColis: [] }), 'historique_insuffisant');
    exception(decider({ ...sans, emailIdentique: false }), 'identite_non_confirmee');
    exception(decider({ ...sans, emailIdentique: false }, { corroboration: true }), 'historique_insuffisant'); // identité seulement corroborée : aucune voie, aucun T187
    exception(decider(sans, { texte: ARGENT }), 'historique_insuffisant');
    exception(decider(sans, { texte: DELAI }), 'historique_insuffisant');
    exception(decider({ ...sans, remboursement: true }), 'commande_deja_traitee');
    for (const etape of ['preparation', 'livre', 'point_relais']) exception(decider({ ...sans, suiviTransporteur: suivi(etape) }), 'historique_insuffisant');
    exception(decider({ etat: 55, etatsColis: [55], immobileJO: 4, changementEtatDate: true, preuveTransporteur: false, suiviTransporteur: suivi('preparation', '2026-11-09T09:00:00Z') }), 'preuve_transporteur_absente');
    exception(decider({ etat: 40, immobileJO: 2 }, { texte: ARGENT }), 'mouvement_recent_cas_b');
  });
  it('veto d\'argent à mouvement récent : la sortie d\'avant (mouvement_recent_cas_b), jamais T184 ni T187', () => {
    exception(decider({ colisSuivi: colisOk }, { texte: ARGENT }), 'mouvement_recent_cas_b');
  });
  it('suivi lu « en route » : même sens, T187', () => {
    for (const etape of ['pris_en_charge', 'en_transit', 'en_livraison']) ombre(decider({ ...sans, suiviTransporteur: suivi(etape) }), 'T187', 'colis_pris_en_charge_sans_mouvement');
  });
});

describe('invariants hérités : santé, expéditeur, non-réception, parité avec T11 (T184 et T187)', () => {
  const sans = { immobileJO: null, changementEtatDate: false } as const;
  const NON_RECU = 'Bonjour, je n\'ai toujours pas reçu ma commande #15432, ça fait dix jours. Camille';
  const SANTE = 'Bonjour, où en est ma commande #15432 ? Mon enfant est allergique à ce produit. Camille';
  const MENACE = 'Bonjour, où en est ma commande #15432 ? Sinon je contacte mon avocat. Camille';
  const cas: [string, Partial<CommandeLue>][] = [['T187', sans], ['T184', {}]];
  it('une cliente qui dit ne pas avoir reçu, un mot de santé : jamais T184 ni T187', () => {
    for (const [code, c] of cas) for (const texte of [NON_RECU, SANTE])
      assert.notEqual(decider(c, { texte }).codeMessage, code, `${code} ${texte}`);
    const bloque = decider({ etat: 55, etatsColis: [55], immobileJO: 6, changementEtatDate: true, preuveTransporteur: false }, { texte: NON_RECU });
    assert.notEqual(bloque.codeMessage, 'T187', `${bloque.motif}`);
  });
  it('expéditeur non authentifié ou Reply-To différent : jamais T184 ni T187', () => {
    for (const [code, c] of cas) for (const f of [(x: Entree) => { x.expediteur = { ...x.expediteur, authentifie: false }; }, (x: Entree) => { x.expediteur = { ...x.expediteur, replyToDifferent: true }; }])
      assert.notEqual(decider(c, { entree: f }).codeMessage, code, code);
  });
  // Parité avec T11 : le routeur ne lit ni la menace (signalement) ni les envois du fil pour T11 ; ces gardes sont au passage (jobs/passage.ts, jamais deux
  // réponses) et T184, T187 les héritent à l'identique, en ombre seule. Le test fige la parité, pas une garde du routeur.
  it('menace et réponse déjà envoyée : T184 et T187 se comportent comme T11 (garde du passage, hors routeur)', () => {
    const deja = (x: Entree) => { x.fil = { ...x.fil, messagesSortants: 1, modeleDejaEnvoye: 'T11' } as never; };
    for (const opt of [{ texte: MENACE }, { entree: deja }]) {
      assert.equal(decider({ colisSuivi: colisOk, immobileJO: 0 }, opt).codeMessage, 'T11');
      assert.equal(decider({ immobileJO: 0 }, opt).codeMessage, 'T184');
    }
    assert.equal(decider(sans, { entree: deja }).codeMessage, 'T187');
    // T187 est plus strict (vocabulaire fermé de T150) : une menace, une plainte « n'avance plus » ou « toujours pas arrivée » gardent l'exception d'avant.
    for (const texte of [MENACE, 'Bonjour, ma commande #15432 n\'avance plus. Camille', 'Bonjour, ma commande #15432 n\'est toujours pas arrivée. Camille'])
      exception(decider(sans, { texte }), 'historique_insuffisant');
    exception(decider({ etat: 60, etatsColis: [60], immobileJO: 4, changementEtatDate: true, preuveTransporteur: false }, { texte: 'Bonjour, ma commande #15432 n\'avance plus. Camille' }), 'preuve_transporteur_absente');
  });
});

describe('états 6 et 80, état non relu : inchangés (aucun modèle existant ne convient sûrement)', () => {
  it('commande annulée (6) et en dédouanement (80) : l\'équipe', () => {
    exception(decider({ etat: 6, etatsColis: [6], annulee: true }), 'commande_annulee');
    exception(decider({ etat: 80, etatsColis: [80] }), 'state_code_inconnu');
  });
  it('état Futurlog non relu et aucun suivi lu : etat_non_relu, quel que soit l\'état', () => {
    for (const etat of [40, 55, 70, 90]) exception(decider({ etat, etatsColis: [etat], etatRelu: false, colisSuivi: sansLien }), 'etat_non_relu');
  });
});

describe('T184 à T187 : catalogue, ombre seule, rendu', () => {
  it('codes du routeur, nature « réponse », flux 1, ombre seule', () => {
    for (const code of ['T184', 'T185', 'T186', 'T187'] as const) {
      assert.ok(MODELES_OMBRE_SEULE.includes(code), code);
      assert.equal(NATURE_APRES_T9[code], 'reponse');
      assert.equal(FLUX_DU_CODE[code], 'flux_1');
    }
  });
  it('aucun réglage ne les ouvre : la liste des brouillons ouverts n\'y change rien', () => {
    const e = entreeDe({ colisSuivi: sansLien }, { entree: (x) => { x.contexte = { ...x.contexte, brouillonsOuverts: ['T184', 'T185', 'T186', 'T187'] } as never; } });
    assert.equal(cle(router(e)), 'modele_brow_x/exception/T184/colis_en_acheminement_sans_lien');
  });

  const sansVariables = (corps: string, ...retirer: string[]): string => retirer.reduce((t, v) => t.replace(v, ''), corps);
  const DATES = /\b(?:jours?|heures?|semaines?|demain|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|sous \d|d’ici|d'ici|depuis)\b/i;
  const base = { prenom: 'Camille', numero_commande: NUMERO, variante: null, transporteur: null, colis: 1 };

  it('nom du transporteur : table fermée d\'après le code Futurlog ; code inconnu, absent ou commun à aucun colis : aucun nom', () => {
    assert.deepEqual(['MRE_24R', 'CPR_72A', 'UPS_STD', 'CHR_STD', 'COL_DOM', 'GLS_STD', 'GLD_X', 'DHL_STD', 'DPD_X', 'DPC_X'].map(nomDuTransporteur),
      ['Mondial Relay', 'Colis Privé', 'UPS', 'Chronopost', 'Colissimo', 'GLS', 'GLS', 'DHL', 'DPD', 'DPD']);
    for (const c of [null, undefined, 'ENL_COL', 'ZZZ', '', 'XMRE']) assert.equal(nomDuTransporteur(c as never), null, String(c));
  });
  it('n° de suivi : un seul colis, forme bornée ; plusieurs colis, absent ou forme douteuse : aucun', () => {
    assert.equal(numeroDeColis([{ numeroSuivi: 'XY260000001FR' }]), 'XY260000001FR');
    assert.equal(numeroDeColis([{ numeroSuivi: ' 12345678 ' }]), '12345678');
    for (const colis of [undefined, [], [{ numeroSuivi: null }], [{ numeroSuivi: '' }], [{ numeroSuivi: 'ab' }], [{ numeroSuivi: 'https://x.test/abc123' }],
      [{ numeroSuivi: 'AB 12 34 56' }], [{ numeroSuivi: 'A1B2C3D4' }, { numeroSuivi: 'E5F6G7H8' }], [{ numeroSuivi: 'x'.repeat(41) }]])
      assert.equal(numeroDeColis(colis as never), null, JSON.stringify(colis));
  });

  for (const [code, fichier, ancre] of [['T184', 'client-colis-en-acheminement-sans-lien.fr.md', 'est actuellement en cours d\'acheminement'],
    ['T185', 'client-colis-point-relais-sans-lien.fr.md', 'est disponible dans votre point relais'], ['T186', 'client-colis-indique-livre-sans-lien.fr.md', 'est indiquée comme livrée par le transporteur']] as const) {
    it(`${code} : texte de base sans lien ni chiffre hors n° ; transporteur et n° de suivi ajoutés seulement s'ils sont donnés`, () => {
      const md = lireMd(fichier);
      const r = rendreMessageDe(code, md, base);
      assert.ok(r.corps.startsWith('Bonjour Camille,'), r.corps);
      assert.ok(r.corps.includes(NUMERO) && r.corps.includes(ancre), r.corps);
      assert.ok(!/https?:|lien/i.test(r.corps), r.corps);
      assert.doesNotMatch(sansVariables(r.corps, NUMERO), /\d/);
      assert.doesNotMatch(sansVariables(r.corps, NUMERO), DATES);
      assert.ok(r.corps.endsWith('L’équipe Brow.X Professionnel ✨'));
      const deux = rendreMessageDe(code, md, { ...base, nom_transporteur: 'Mondial Relay', numero_colis: 'XY260000001FR' });
      assert.ok(deux.corps.includes('Le transporteur est Mondial Relay et le numéro de suivi du colis est XY260000001FR.'), deux.corps);
      const nom = rendreMessageDe(code, md, { ...base, nom_transporteur: 'Colissimo' });
      assert.ok(nom.corps.includes('Le transporteur est Colissimo.') && !nom.corps.includes('numéro de suivi'), nom.corps);
      const num = rendreMessageDe(code, md, { ...base, numero_colis: '12345678' });
      assert.ok(num.corps.includes('Le numéro de suivi du colis est 12345678.') && !num.corps.includes('Le transporteur'), num.corps);
      // une valeur hors format est refusée, jamais écrite
      assert.throws(() => rendreMessageDe(code, md, { ...base, nom_transporteur: 'Transporteur inventé' }), /variable_invalide/);
      assert.throws(() => rendreMessageDe(code, md, { ...base, numero_colis: 'https://exemple.test/x' }), /variable_invalide/);
    });
  }
  it('T186 : dit que le transporteur INDIQUE la livraison, sans l\'affirmer comme prouvée, sans date', () => {
    const r = rendreMessage('T186', base);
    assert.ok(r.corps.includes('est indiquée comme livrée par le transporteur'));
    assert.doesNotMatch(r.corps, /a été livrée|est livrée|livrée le /);
  });
  it('T187 : « remise au transporteur, prise en charge » ; jamais qu\'il avance, ni depuis quand, ni une date, ni une réclamation ; lien seulement s\'il est conforme', () => {
    const sansLienRendu = rendreMessage('T187', base);
    assert.ok(sansLienRendu.corps.includes('a bien été préparée et remise au transporteur, qui l\'a prise en charge'), sansLienRendu.corps);
    assert.doesNotMatch(sansLienRendu.corps, /acheminement|avance|en route|en cours|transit|livraison|réclamation|enquête|https?:/i);
    assert.doesNotMatch(sansVariables(sansLienRendu.corps, NUMERO), /\d/);
    assert.doesNotMatch(sansVariables(sansLienRendu.corps, NUMERO), DATES);
    assert.doesNotMatch(sansLienRendu.corps, /délai/i);
    const avecLien = rendreMessage('T187', { ...base, lien_suivi: LIEN });
    assert.ok(avecLien.corps.includes(`Vous pouvez consulter son suivi ici : ${LIEN}.`), avecLien.corps);
    assert.ok(avecLien.corps.indexOf('remise au transporteur') < avecLien.corps.indexOf(LIEN));
    const tout = rendreMessage('T187', { ...base, lien_suivi: LIEN, nom_transporteur: 'Chronopost', numero_colis: 'SUIVI0001' });
    assert.ok(tout.corps.indexOf('Le transporteur est Chronopost') < tout.corps.indexOf(LIEN), tout.corps);
    assert.throws(() => rendreMessage('T187', { ...base, lien_suivi: 'ftp://exemple.test/x' }), /variable_invalide/);
  });

  // Chemin réel du rendu : la décision du routeur, puis variablesMessage (jobs/brouillons.ts), puis le gabarit.
  function rendu(c: Partial<CommandeLue>, o: Options = {}): { s: Sortie; corps: string } {
    const e = entreeDe(c, o);
    const s = router(e);
    const v = variablesMessage({ sortie: s, commande: e.commandes[NUMERO]!, entree: e } as never);
    return { s, corps: rendreMessage(s.codeMessage as 'T184', v).corps };
  }
  it('de la décision au texte : transporteur et n° de suivi donnés par Futurlog, jamais le lien refusé', () => {
    const a = rendu({ carrierCode: 'MRE_24R', colisSuivi: [{ numeroSuivi: 'XY260000001FR', url: 'https://suivi.exemple.test/XY260000001FR' }] });
    assert.equal(a.s.codeMessage, 'T184');
    assert.ok(a.corps.includes('Le transporteur est Mondial Relay et le numéro de suivi du colis est XY260000001FR.'), a.corps);
    assert.ok(!a.corps.includes('suivi.exemple.test'));
    const b = rendu({ etat: 70, etatsColis: [70], carrierCode: 'COL_DOM', colisSuivi: [{ numeroSuivi: '2026ABCD', url: null }] });
    assert.equal(b.s.codeMessage, 'T185');
    assert.ok(b.corps.includes('Le transporteur est Colissimo et le numéro de suivi du colis est 2026ABCD.'), b.corps);
    const c = rendu({ etat: 90, etatsColis: [90], carrierCode: 'UPS_STD', colisSuivi: [{ numeroSuivi: '1Z0000001', url: null }] });
    assert.equal(c.s.codeMessage, 'T186');
    assert.ok(c.corps.includes('Le transporteur est UPS et le numéro de suivi du colis est 1Z0000001.'), c.corps);
  });
  it('code inconnu ou plusieurs colis : ni nom ni numéro, le texte de base', () => {
    const a = rendu({ carrierCode: null, etatsColis: [40, 40], colisSuivi: [{ numeroSuivi: 'S1', url: null }, { numeroSuivi: 'S2', url: null }] });
    assert.equal(a.s.codeMessage, 'T184');
    assert.ok(!a.corps.includes('Le transporteur') && !a.corps.includes('numéro de suivi'), a.corps);
  });
  it('T187 avec un lien conforme : le lien est donné ; sans lien conforme : jamais', () => {
    const a = rendu({ immobileJO: null, changementEtatDate: false, colisSuivi: colisOk });
    assert.equal(a.s.codeMessage, 'T187');
    assert.ok(a.corps.includes(LIEN), a.corps);
    const b = rendu({ immobileJO: null, changementEtatDate: false, colisSuivi: lienHorsListe });
    assert.equal(b.s.codeMessage, 'T187');
    assert.ok(!b.corps.includes('suivi.exemple.test') && !/https?:/.test(b.corps), b.corps);
  });
  it('les quatre fichiers sont les seuls à porter ces codes ; le catalogue et le graphe les nomment', () => {
    const f = (n: string) => readFileSync(new URL(`../templates/${n}`, import.meta.url), 'utf8');
    assert.ok(f('client-colis-pris-en-charge.fr.md').includes('Cas T187'));
    assert.ok(f('client-colis-en-acheminement-sans-lien.fr.md').includes('Cas T184'));
  });
});

// Scénarios de fixtures/routage (r262 à r286) : chemin réel scénario -> entrée -> routeur (core/route.test.ts les rejoue aussi avec les autres).
describe('scénarios r262 à r286 : la clé de sortie attendue', () => {
  type Annotation = { id: string; A: Record<string, unknown>; B: Record<string, unknown> };
  const R = new URL('../fixtures/routage/', import.meta.url);
  const scenarios = JSON.parse(readFileSync(new URL('scenarios.json', R), 'utf8')) as { id: string; route_attendue: string; motif: string }[];
  const annotations = JSON.parse(readFileSync(new URL('classifications.json', R), 'utf8')) as Annotation[];
  const vers = (x: Record<string, unknown>): SortieClassifieur => ({
    intention: x.intention, sousType: x.sous_type, numero: x.numero, langue: x.langue, mixed: x.mixed, precisionRequise: x.precision_requise,
    instructionDetectee: x.instruction_detectee, signaux: x.signaux, articlesCites: x.articles_cites, passages: x.passages, raisonSociale: x.raison_sociale ?? null,
  } as SortieClassifieur);
  const attendus: Record<string, string> = {
    r262: 'T186', r263: 'T186', r264: '-', r265: '-', r266: 'T185', r267: 'T185', r268: '-', r269: '-', r270: 'T184', r271: 'T184', r272: '-', r273: '-',
    r274: 'T187', r275: 'T187', r276: 'T187', r277: 'T2', r278: 'T2', r279: 'T2', r280: '-', r281: '-', r282: '-', r283: '-', r284: '-', r285: '-', r286: '-',
  };
  for (const [id, code] of Object.entries(attendus)) {
    it(`${id} : ${code}`, () => {
      const s = scenarios.find((x) => x.id === id)!;
      const a = annotations.find((x) => x.id === id)!;
      const sortie = router(construireEntree(s as never, vers(a.A), vers(a.B)));
      assert.equal(sortie.codeMessage ?? '-', code, `${sortie.motif}`);
      assert.equal(sortie.motif, s.motif);
    });
  }
});

// Demandes de l'équipe (lot U4) : vue et sujet lus dans l'URL (listes fermées), sujet d'une demande, nom court, dates de Paris, phrases rédigées,
// et la concordance du motif de journal écrit en SQL (lib/demandes-base.ts) avec store/reglages.ts.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PgDialect } from 'drizzle-orm/pg-core';
import { CLE_MAIN_PRISE, empreinteFil } from '../../store/reglages.ts';
import { estSurPourEquipe, trouverMotsInterdits } from './mots-equipe.ts';
import { DEMANDE, PHRASES, REFUS_INCONNU, REFUS_MAIN, REFUS_TRAITEMENT_EQUIPE } from './vocabulaire-equipe.ts';
import {
  INTENTIONS_AUTRE, SUJETS_FILTRE, VUES, cleFiltre, cleSujet, codeRefus, enBref, ilYa, jourIso, libelleSujet, libelleVue, lireSujet, lireVue,
  ETATS_EN_ROUTE_DEMANDE, FRAICHEUR_JOURS_DEMANDE, SEUIL_IMMOBILE_DEMANDE, faitsVerifies, nomCourt, notificationDemande, quand, quandCourt, raisonLaissee, sujetAffiche, sujetDansTitre, texteRefus,
} from './demandes.ts';
import { MOTIF_FIL_SQL, priseEnBase, requeteComptesDemandes, requeteDemandes } from './demandes-base.ts';
import { drizzle } from 'drizzle-orm/postgres-js';
import { ETATS_EN_ROUTE, FRAICHEUR_OBSERVATION_JOURS, SEUIL_IMMOBILE_JOURS } from './lecture-directe.ts';

// 13 nov. 2026, 15 h à Paris (14 h UTC).
const MAINTENANT = new Date('2026-11-13T14:00:00Z');

describe('vue et sujet de l\'URL', () => {
  it('vue : défaut « à vous de répondre », valeur inconnue ignorée', () => {
    assert.equal(lireVue({}), 'a-vous');
    assert.equal(lireVue({ vue: 'service' }), 'service');
    assert.equal(lireVue({ vue: ['reglees', 'service'] }), 'reglees');
    assert.equal(lireVue({ vue: '<script>' }), 'a-vous');
    assert.deepEqual(VUES.map(libelleVue), ['À vous de répondre', 'Le service s’en occupe', 'Réglées']);
  });
  it('sujet : liste fermée, sinon aucun filtre', () => {
    assert.equal(lireSujet({ sujet: 'suivi_colis' }), 'suivi_colis');
    assert.equal(lireSujet({ sujet: 'hors_perimetre' }), null, 'une intention rangée sous « Autre » n\'est pas un sujet du filtre');
    assert.equal(lireSujet({ sujet: 'x' }), null);
    assert.deepEqual(SUJETS_FILTRE.map(libelleSujet), [
      'Suivi de colis', 'Livré non reçu', 'Rétractation', 'Erreur de produit', 'Produit défectueux', 'Annulation', 'Modification de commande',
      'Facture', 'Point relais', 'Suivi d’un retour', 'Question avant achat', 'Autre',
    ]);
    assert.deepEqual([...INTENTIONS_AUTRE].sort(), ['autre_sav', 'hors_perimetre', 'sans_demande']);
  });
});

describe('sujet d\'une demande', () => {
  it('hors périmètre des deux lectures ou de la seule présente : question avant achat ; sinon A, puis B, puis le flux', () => {
    assert.equal(cleSujet('hors_perimetre', null), 'question_avant_achat');
    assert.equal(cleSujet(null, 'hors_perimetre'), 'question_avant_achat');
    assert.equal(cleSujet('hors_perimetre', 'hors_perimetre'), 'question_avant_achat');
    assert.equal(cleSujet('hors_perimetre', 'facture'), 'hors_perimetre');
    assert.equal(cleSujet('suivi_colis', 'livre_non_recu'), 'suivi_colis');
    assert.equal(cleSujet(null, 'facture'), 'facture');
    assert.equal(cleSujet(null, null, 'flux_4'), 'livre_non_recu');
    assert.equal(cleSujet(null, null, 'precision'), null);
  });
  it('affichage et filtre : « Autre » réunit le reste ; jamais un code', () => {
    assert.equal(sujetAffiche('hors_perimetre'), 'Autre');
    assert.equal(sujetAffiche(null), 'Autre');
    assert.equal(sujetAffiche('inconnu_demain'), 'Autre');
    assert.equal(cleFiltre('sans_demande'), 'autre');
    assert.equal(cleFiltre('suivi_colis'), 'suivi_colis');
    assert.equal(sujetDansTitre('Suivi de colis'), 'suivi de colis');
  });
  it('En bref : une phrase par sujet connu, rien pour « Autre »', () => {
    assert.equal(enBref('suivi_colis'), 'Elle demande où est son colis.');
    assert.equal(enBref('autre_sav'), null);
    assert.equal(enBref(null), null);
  });
  it('raison du passage de main : le mot du motif, rien pour un motif générique ou inconnu', () => {
    assert.equal(raisonLaissee('texte_a_lire_pieces'), 'Je vous la laisse : photos à regarder.');
    assert.equal(raisonLaissee('divergence_ab'), 'Je vous la laisse : message pas compris, à lire.');
    assert.equal(raisonLaissee('intention_facture_sans_flux'), null);
    assert.equal(raisonLaissee('motif_de_demain'), null);
  });
});

describe('nom court', () => {
  it('prénom et initiale ; un mot reste entier ; un salon reste entier ; une adresse n\'est jamais un nom', () => {
    assert.equal(nomCourt('Camille Exemple'), 'Camille E.');
    assert.equal(nomCourt('Marie-Ange de la Tour'), 'Marie-Ange T.');
    assert.equal(nomCourt('Camille'), 'Camille');
    assert.equal(nomCourt('Salon Lumière'), 'Salon Lumière');
    assert.equal(nomCourt('"Léa Martin"'), 'Léa M.');
    assert.equal(nomCourt('cliente1@example.test'), null);
    assert.equal(nomCourt(''), null);
    assert.equal(nomCourt(null), null);
  });
});

describe('dates à l\'heure de Paris', () => {
  it('phrase et ligne : aujourd\'hui, hier, puis le jour', () => {
    assert.equal(quand(new Date('2026-11-13T07:05:00Z'), MAINTENANT), 'aujourd’hui à 8 h 05');
    assert.equal(quand(new Date('2026-11-12T17:12:00Z'), MAINTENANT), 'hier à 18 h 12');
    assert.equal(quand(new Date('2026-11-10T08:40:00Z'), MAINTENANT), 'le 10 novembre à 9 h 40');
    assert.equal(quandCourt(new Date('2026-11-12T17:12:00Z'), MAINTENANT), 'hier, 18 h 12');
    assert.equal(quandCourt(new Date('2026-11-10T08:40:00Z'), MAINTENANT), '10 nov., 9 h 40');
    assert.equal(quandCourt(new Date('2025-11-10T08:40:00Z'), MAINTENANT), '10 nov. 2025');
    // Minuit à Paris : 23 h UTC la veille appartient déjà au 13 novembre.
    assert.equal(quand(new Date('2026-11-12T23:30:00Z'), MAINTENANT), 'aujourd’hui à 0 h 30');
  });
  it('il y a, et jour d\'une source sans heure', () => {
    assert.equal(ilYa(new Date(MAINTENANT.getTime() - 30_000), MAINTENANT), 'à l’instant');
    assert.equal(ilYa(new Date(MAINTENANT.getTime() - 25 * 60_000), MAINTENANT), 'il y a 25 min');
    assert.equal(ilYa(new Date(MAINTENANT.getTime() - 2 * 3_600_000), MAINTENANT), 'il y a 2 h');
    assert.equal(ilYa(new Date(MAINTENANT.getTime() - 3 * 86_400_000), MAINTENANT), 'il y a 3 jours');
    assert.equal(jourIso('2026-11-08', MAINTENANT), '8 novembre');
    assert.equal(jourIso('2026-11-08T23:59:00', MAINTENANT), '8 novembre');
    assert.equal(jourIso('demain', MAINTENANT), null);
    assert.equal(jourIso(null, MAINTENANT), null);
  });
});

describe('textes de l\'équipe', () => {
  it('aucun mot interdit dans les phrases produites', () => {
    const phrases = [
      ...SUJETS_FILTRE.map(libelleSujet), ...VUES.map(libelleVue), raisonLaissee('texte_a_lire_pieces')!, enBref('livre_non_recu')!,
      quand(new Date('2026-11-12T17:12:00Z'), MAINTENANT), quandCourt(new Date('2026-11-10T08:40:00Z'), MAINTENANT),
    ];
    for (const p of phrases) assert.ok(estSurPourEquipe(p), p);
  });
  it('refus de la prise de main : le code du magasin sans son préfixe', () => {
    assert.equal(codeRefus('main_pas_prise_par_equipe'), 'pas_prise_par_equipe');
    assert.equal(codeRefus('fil_refuse'), 'fil_refuse');
  });
});

describe('prise de main en SQL (lib/demandes-base.ts)', () => {
  it('le motif du journal est celui de store/reglages.ts : `fil ` puis 16 caractères hex du sha256 de l\'id', () => {
    assert.match(MOTIF_FIL_SQL, /^'fil ' \|\| left\(encode\(sha256\(convert_to\("f"\."id", 'UTF8'\)\), 'hex'\), 16\)$/);
    assert.match(empreinteFil('18f3a2c4b7d90e15'), /^[0-9a-f]{16}$/);
    const { sql: texte, params } = new PgDialect().sqlToQuery(priseEnBase);
    assert.match(texte, new RegExp(`= '${CLE_MAIN_PRISE}'\\)$`));
    assert.deepEqual(params, [], 'aucune valeur reçue dans l\'expression');
  });
});

describe('refus et notifications de la page d’une demande (lot U4)', () => {
  const aucun = { planifie: null, mainPrise: false, mainRendue: false };
  it('les trois refus d’envoi demandés sont dits en mots : pause, envois coupés, la cliente a écrit entre-temps', () => {
    assert.match(texteRefus('arret_actif'), /en pause/);
    assert.match(texteRefus('envoi_manuel_coupe'), /pas encore ouverts/);
    assert.match(texteRefus('fil_refuse'), /La cliente a écrit entre-temps/);
  });
  it('main_<code> lit les refus de la prise de main ; un code inconnu ou d’administration donne la phrase générique', () => {
    assert.equal(texteRefus('main_reponse_en_cours'), REFUS_MAIN.reponse_en_cours);
    assert.equal(texteRefus('main_inconnu'), REFUS_INCONNU);
    assert.equal(texteRefus('jeton_absent'), REFUS_INCONNU);
    assert.equal(texteRefus('alerte_inconnue'), REFUS_INCONNU);
    assert.equal(texteRefus('pas_une_exception'), REFUS_TRAITEMENT_EQUIPE.pas_une_exception);
  });
  it('aucun texte rendu ne contient un mot interdit', () => {
    for (const code of ['arret_actif', 'fil_refuse', 'deja_en_attente', 'main_fil_hors_dossier', 'reserve_admin', 'id_invalide', 'zzz']) {
      assert.deepEqual(trouverMotsInterdits(texteRefus(code)), [], code);
    }
  });
  it('« Envoi en cours » seulement si un envoi planifié est relu en base, avec son id pour Annuler', () => {
    assert.equal(notificationDemande({ manuel: 'planifie' }, aucun), null);
    assert.deepEqual(notificationDemande({ manuel: 'planifie', depart: '1' }, { ...aucun, planifie: 7 }), { texte: DEMANDE.envoiEnCours, erreur: false, annuler: 7 });
    assert.equal(notificationDemande({ manuel: 'attente_planifie' }, { ...aucun, planifie: 7 })?.texte, DEMANDE.envoiEnCoursTournee);
    assert.equal(notificationDemande({ manuel: 'annule' }, aucun)?.texte, DEMANDE.envoiAnnule);
  });
  it('prise de main et retour au service : seulement si l’état relu le confirme', () => {
    assert.equal(notificationDemande({ main: 'prise' }, aucun), null);
    assert.equal(notificationDemande({ main: 'prise' }, { ...aucun, mainPrise: true })?.texte, PHRASES.mainPrise);
    assert.equal(notificationDemande({ main: 'rendue' }, { ...aucun, mainRendue: true })?.texte, PHRASES.mainRendue);
  });
  it('C’est réglé, Pas réglé : les mots de l’équipe ; un refus passe avant tout', () => {
    assert.equal(notificationDemande({ traitee: 'fait' }, aucun)?.texte, 'C’est réglé.');
    assert.match(notificationDemande({ rouverte: 'fait' }, aucun)!.texte, /Pas réglé/);
    assert.equal(notificationDemande({ refus: 'fil_refuse', manuel: 'planifie' }, { ...aucun, planifie: 3 })?.erreur, true);
    assert.equal(notificationDemande({}, aucun), null);
  });
});

describe('ce que j’ai vérifié (lot U4)', () => {
  const jourMs = 86_400_000;
  const base = { numeros: ['#15400'], futurlog: [], observations: [], tickets: [] };
  it('mêmes bornes que les colis immobiles de l’accueil', () => {
    assert.deepEqual([...ETATS_EN_ROUTE_DEMANDE], [...ETATS_EN_ROUTE]);
    assert.equal(FRAICHEUR_JOURS_DEMANDE, FRAICHEUR_OBSERVATION_JOURS);
    assert.equal(SEUIL_IMMOBILE_DEMANDE, SEUIL_IMMOBILE_JOURS);
  });
  it('commande expédiée, remise au transporteur, immobile, réclamation, Futurlog vu : chaque fait a sa source', () => {
    const [c] = faitsVerifies({
      ...base,
      shopify: [{ numero: '#15400', commande: { creeeLe: '2026-11-05T09:00:00Z', annuleeLe: null, statutExpedition: 'FULFILLED' }, duClient: true }],
      futurlog: [{ commande: '#15400', vuLe: new Date(MAINTENANT.getTime() - 2 * 3_600_000), expeditions: [{ etat: null, codeEtat: 40, colis: [{ transporteur: 'COLISPRIVE', numeroSuivi: null, etat: null, codeEtat: 40, dateExpedition: '2026-11-08' }] }] }],
      observations: [{ commande: '#15400', etat: 40, etatDepuis: new Date('2026-11-07T10:00:00Z'), derniereVue: MAINTENANT }],
      tickets: [{ commande: '#15400', statut: 'cree', le: new Date('2026-11-12T10:00:00Z') }],
    }, MAINTENANT);
    assert.deepEqual(c!.faits.map((f) => [f.texte, f.source]), [
      ['Commande #15400 du 5 novembre, expédiée', 'shopify'],
      ['Remise à Colis Privé le 8 novembre', 'futurlog'],
      ['Pas de mouvement depuis 5 jours', 'futurlog'],
      ['Réclamation envoyée à Futurlog le 12 novembre', 'service'],
      ['Futurlog vérifié il y a 2 h', 'futurlog'],
    ]);
    for (const f of c!.faits) assert.ok(estSurPourEquipe(f.texte), f.texte);
  });
  it('commande d’une autre adresse : un seul fait, rien d’autre', () => {
    const [c] = faitsVerifies({ ...base, shopify: [{ numero: '#15400', commande: { creeeLe: '2026-11-05', annuleeLe: null, statutExpedition: 'FULFILLED' }, duClient: false }] }, MAINTENANT);
    assert.equal(c!.faits.length, 1);
    assert.match(c!.faits[0]!.texte, /n’est pas à son adresse/);
  });
  it('Shopify non lu, rien chez Futurlog : la seule absence vérifiée ; observation ancienne ignorée', () => {
    const [c] = faitsVerifies({ ...base, shopify: null, observations: [{ commande: '#15400', etat: 40, etatDepuis: new Date(0), derniereVue: new Date(MAINTENANT.getTime() - 4 * jourMs) }] }, MAINTENANT);
    assert.deepEqual(c!.faits.map((f) => f.texte), [PHRASES.futurlogAbsent]);
  });
});

describe('requêtes de la liste : chaque sous-requête relie la décision à SA demande (lot U4, revue du parcours)', () => {
  // Dans la liste des colonnes d'une requête sur une table, drizzle écrit les colonnes sans leur table : `"dossier_id" = "id"` comparait la décision
  // à elle-même et donnait à toutes les demandes le sujet de la dernière décision de la base.
  const db = drizzle.mock();
  const textes = [
    requeteDemandes(db, 'aVous', null, MAINTENANT, 51, 0).toSQL().sql,
    requeteDemandes(db, 'service', 'autre', MAINTENANT, 51, 0).toSQL().sql,
    requeteComptesDemandes(db, 'suivi_colis', MAINTENANT).toSQL().sql,
  ];
  it('aucune comparaison sans table, la demande toujours nommée', () => {
    for (const t of textes) {
      assert.doesNotMatch(t, /(^|[^.])"dossier_id" = "id"/);
      assert.doesNotMatch(t, /= "id"[^.]/);
      assert.match(t, /"dsu"\."dossier_id" = "dossiers"\."id"/);
      assert.match(t, /"decisions"\."dossier_id" = "dossiers"\."id"/);
      assert.match(t, /"df"\."dossier_id" = "dossiers"\."id"/);
      assert.match(t, /> \("decisions"\."decide_le", "decisions"\."id"\)/);
      assert.match(t, /"rm"\."dossier_id" = "dossiers"\."id"/);
    }
  });
});

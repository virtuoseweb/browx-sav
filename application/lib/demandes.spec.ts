// Demandes de l'équipe (lot U4) : vue et sujet lus dans l'URL (listes fermées), sujet d'une demande, nom court, dates de Paris, phrases rédigées,
// et la concordance du motif de journal écrit en SQL (lib/demandes-base.ts) avec store/reglages.ts.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PgDialect } from 'drizzle-orm/pg-core';
import { CLE_MAIN_PRISE, empreinteFil } from '../../store/reglages.ts';
import { estSurPourEquipe, trouverMotsInterdits } from './mots-equipe.ts';
import { DEMANDE, PHRASES, REFUS_INCONNU, REFUS_MAIN, REFUS_TRAITEMENT_EQUIPE, REPONSE_GMAIL } from './vocabulaire-equipe.ts';
import {
  INTENTIONS_AUTRE, SUJETS_FILTRE, VUES, actionsDuService, causeRefusEnvoi, cleFiltre, cleSujet, etatEnMots, intentionRetenue, codeRefus, enBref, ilYa, jourIso, libelleSujet, libelleVue, lireSujet, lireVue,
  ETATS_EN_ROUTE_DEMANDE, FRAICHEUR_JOURS_DEMANDE, PREFIXE_ENLEVEMENT_DEMANDE, SEUIL_IMMOBILE_DEMANDE, SEUIL_SUIVI_INTERROMPU_DEMANDE, faitsVerifies, nomCourt, notificationDemande, quand, quandCourt, raisonLaissee, sujetAffiche, sujetDansTitre, texteRefus,
} from './demandes.ts';
import { MOTIF_FIL_SQL, groupeDemande, priseEnBase, requeteComptesDemandes, requeteDemandes, valeurFil, resoudreFil } from './demandes-base.ts';
import { sujetDemandeEquipe } from './fiche-cliente.ts';
import { ETATS_DEMANDE, GROUPES_DEMANDES, MOTIFS_EQUIPE, MOTIFS_RESERVES_ADMIN, REPONSE_EQUIPE } from './vocabulaire-equipe.ts';
import { MOTIFS_LIBELLES } from './libelles.ts';
import { raisonExacte } from './vocabulaire-categories.ts';
import { drizzle } from 'drizzle-orm/postgres-js';
import { ETATS_EN_ROUTE, FRAICHEUR_OBSERVATION_JOURS, PREFIXE_ENLEVEMENT, SEUIL_IMMOBILE_JOURS, SEUIL_SUIVI_INTERROMPU_JOURS } from './lecture-directe.ts';

// 13 nov. 2026, 15 h à Paris (14 h UTC).
const MAINTENANT = new Date('2026-11-13T14:00:00Z');

describe('vue et sujet de l\'URL', () => {
  it('vue : défaut « à vous de répondre », valeur inconnue ignorée', () => {
    assert.equal(lireVue({}), 'a-vous');
    assert.equal(lireVue({ vue: 'traitees' }), 'traitees');
    assert.equal(lireVue({ vue: ['reglees', 'attente'] }), 'reglees');
    assert.equal(lireVue({ vue: '<script>' }), 'a-vous');
    assert.equal(lireVue({ vue: 'service' }), 'traitees', 'l\'ancien lien « Le service s\'en occupe » mène à « Traitées par le service », jamais en silence à « À vous de répondre »');
    assert.deepEqual(VUES.map(libelleVue), ['À vous de répondre', 'À confirmer', 'À Futurlog de répondre', 'À la cliente de répondre', 'Le service a répondu', 'Réglées', 'Autres demandes', 'Suivi du service'] /* réunion du 17/12 : « En attente de la cliente » devient « À la cliente de répondre » */);
    assert.equal(lireVue({ vue: 'simule' }), 'simule');
  });
  it('sujet : liste fermée, sinon aucun filtre', () => {
    assert.equal(lireSujet({ sujet: 'suivi_colis' }), 'suivi_colis');
    assert.equal(lireSujet({ sujet: 'hors_perimetre' }), null, 'une intention rangée sous « Autre » n\'est pas un sujet du filtre');
    assert.equal(lireSujet({ sujet: 'x' }), null);
    assert.deepEqual(SUJETS_FILTRE.map(libelleSujet), [
      'Suivi de colis', 'Livré non reçu', 'Rétractation', 'Erreur de produit', 'Produit défectueux', 'Annulation', 'Modification de commande',
      'Facture', 'Point relais', 'Suivi d’un retour', 'Question à la cliente', 'Question avant achat', 'Autre',
    ]);
    assert.deepEqual([...INTENTIONS_AUTRE].sort(), ['autre_sav', 'hors_perimetre', 'sans_demande']);
  });
});

describe('sujet d\'une demande : une seule règle (U4 et U5, contre-revue)', () => {
  it('le flux de la réponse d\'abord, puis la famille prospect, puis l\'intention ; rien de connu : null', () => {
    assert.equal(cleSujet('flux_2', 'suivi_colis'), 'retractation');
    assert.equal(cleSujet('flux_4', null), 'livre_non_recu');
    assert.equal(cleSujet('precision', 'facture'), 'precision');
    assert.equal(cleSujet(null, 'hors_perimetre'), 'question_avant_achat');
    assert.equal(cleSujet(null, 'produit_defectueux'), 'produit_defectueux');
    assert.equal(cleSujet(null, 'code_inconnu'), null);
    assert.equal(cleSujet(null, null), null);
    assert.equal(intentionRetenue('suivi_colis', 'livre_non_recu'), 'suivi_colis');
    assert.equal(intentionRetenue(null, 'facture'), 'facture');
  });
  it('mêmes mots que la fiche cliente (U5) pour chaque flux et chaque intention', () => {
    for (const flux of [null, 'flux_1', 'flux_2', 'flux_3', 'flux_4', 'precision', 'inconnu']) {
      for (const i of [null, 'suivi_colis', 'hors_perimetre', 'sans_demande', 'autre_sav', 'facture', 'suivi_retour', 'zzz']) {
        assert.equal(sujetAffiche(cleSujet(flux, i)), sujetDemandeEquipe(flux, i), `${flux} ${i}`);
      }
    }
  });
  it('affichage et filtre : « Autre » réunit le reste ; jamais un code', () => {
    assert.equal(sujetAffiche('hors_perimetre'), 'Autre');
    assert.equal(sujetAffiche(null), 'Demande');
    assert.equal(sujetAffiche('inconnu_demain'), 'Autre');
    assert.equal(sujetAffiche('precision'), 'Question à la cliente');
    assert.equal(cleFiltre('sans_demande'), 'autre');
    assert.equal(cleFiltre(null), 'autre');
    assert.equal(cleFiltre('suivi_colis'), 'suivi_colis');
    assert.equal(cleFiltre('precision'), 'precision');
    assert.equal(sujetDansTitre('Suivi de colis'), 'suivi de colis');
  });
  it('En bref : une phrase par sujet connu, rien pour « Autre »', () => {
    assert.equal(enBref('suivi_colis'), 'Elle demande où est son colis.');
    assert.equal(enBref('autre_sav'), null);
    assert.equal(enBref(null), null);
  });
  it('raison du passage de main : le mot du motif, rien pour un motif générique ou inconnu', () => {
    assert.equal(raisonLaissee('texte_a_lire_pieces'), 'Je vous la laisse : photos à regarder.');
    // « Message pas compris » seulement quand c'est vrai : deux lectures qui hésitent entre deux sujets ne sont pas un message incompris.
    assert.equal(raisonLaissee('divergence_ab'), 'Je vous la laisse : deux lectures possibles de ce message.');
    assert.equal(raisonLaissee('divergence_livre_non_recu', { a: 'livre_non_recu', b: 'suivi_colis' }), 'Je vous la laisse : deux lectures possibles, livré non reçu ou suivi de colis.');
    assert.equal(raisonLaissee('classification_absente'), 'Je vous la laisse : lecture automatique en échec, à lire.');
    assert.equal(raisonLaissee('intention_facture_sans_flux'), null);
    assert.equal(raisonLaissee('motif_de_demain'), null);
  });
  it('raison du passage de main : le nom propre garde sa capitale, un seul deux-points dans la phrase (motifs de réclamation et de Futurlog)', () => {
    assert.equal(raisonLaissee('mail_futurlog_a_lire'), 'Je vous la laisse : Futurlog a répondu, à lire dans Gmail.');
    assert.equal(raisonLaissee('reclamation_mail_futurlog_recu'), 'Je vous la laisse : Futurlog a répondu à la réclamation, à regarder.');
    assert.equal(raisonLaissee('reclamation_en_cours'), 'Je vous la laisse : réclamation en cours, point d’avancement.');
    assert.equal(raisonLaissee('reclamation_deja_repondue'), 'Je vous la laisse : réclamation déjà répondue une fois, à vous de répondre.');
    for (const m of ['mail_futurlog_a_lire', 'reclamation_mail_futurlog_recu', 'reclamation_en_cours', 'reclamation_deja_repondue']) {
      assert.equal(raisonLaissee(m)!.split(':').length, 2, `un seul deux-points pour ${m}`);
    }
  });
  it('raison du passage de main : chaque motif de constat lu de Futurlog (constat_lu_*) tient en un seul deux-points', () => {
    assert.equal(raisonLaissee('constat_lu_sans_lignes'), 'Je vous la laisse : Futurlog reconnaît l’erreur, articles à renseigner pour le renvoi.');
    assert.equal(raisonLaissee('constat_lu_position_coupee'), 'Je vous la laisse : Futurlog a répondu, l’action est coupée, à vous de lire.');
    for (const m of Object.keys(MOTIFS_EQUIPE).filter((k) => k.startsWith('constat_lu_'))) {
      assert.equal(raisonLaissee(m)!.split(':').length, 2, `un seul deux-points pour ${m}`);
    }
    assert.ok(Object.keys(MOTIFS_EQUIPE).filter((k) => k.startsWith('constat_lu_')).length >= 9);
  });
  // Vérification de la vague 3 : la règle est générale (un « : » du mot d'équipe devient une virgule), sans liste de motifs ni de préfixes à tenir à jour. Balayage de tous les
  // motifs connus (mots d'équipe, motifs réservés, libellés du graphe) et des lectures qui changent le mot : jamais deux deux-points dans « Je vous la laisse : … ».
  it('raison du passage de main : aucun motif connu ne donne deux deux-points, y compris un mot qui en porte déjà un', () => {
    const motifs = [...new Set([...Object.keys(MOTIFS_EQUIPE), ...MOTIFS_RESERVES_ADMIN, ...MOTIFS_LIBELLES])];
    assert.ok(motifs.length > 100, `${motifs.length} motifs balayés`);
    const lectures = [{}, { a: 'livre_non_recu', b: 'suivi_colis' }, { filDejaLu: true }];
    let phrases = 0;
    let avecDeuxPointsDansLeMot = 0;
    for (const m of motifs) for (const l of lectures) {
      const r = raisonLaissee(m, l);
      if (r === null) continue;
      phrases++;
      assert.equal(r.split(':').length, 2, `deux-points en trop pour ${m} : ${r}`);
      if (/:/.test(raisonExacte(m, l) ?? '')) avecDeuxPointsDansLeMot++;
    }
    assert.ok(phrases > 100 && avecDeuxPointsDansLeMot >= 10, `balayage creux : ${phrases} phrases, ${avecDeuxPointsDansLeMot} mots à deux-points`);
    // Un mot fixe hors de l'ancienne liste (il portait deux deux-points avant la règle générale).
    assert.equal(raisonLaissee('manques_differents_livre_non_recu'), 'Je vous la laisse : livré non reçu, les deux lectures ne voient pas le même manque.');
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
  const aucun = { planifie: null, mainPrise: false, mainRendue: false, annule: false, ouvertes: 0, marquees: 0 };
  it('les refus d’envoi sont dits en mots : pause, envois coupés ; « la cliente a écrit » seulement pour un message d’elle', () => {
    assert.match(texteRefus('arret_actif'), /en pause/);
    assert.match(texteRefus('envoi_manuel_coupe'), /pas encore ouverts/);
    assert.match(texteRefus('fil_refuse', 'nouveau_message'), /La cliente a écrit entre-temps/);
    for (const cause of [undefined, 'repondu_gmail', 'deja_repondu', 'destinataire', 'rebond', 'autre', 'zzz']) {
      assert.doesNotMatch(texteRefus('fil_refuse', cause), /La cliente a écrit/, String(cause));
    }
    assert.match(texteRefus('fil_refuse', 'repondu_gmail'), /Gmail/);
    assert.match(texteRefus('reponse_en_cours_autre_fil', 'incertain'), /vérifiez dans Gmail/);
    assert.doesNotMatch(texteRefus('reponse_en_cours_autre_fil', 'incertain'), /Attendez/);
    assert.match(texteRefus('plus_annulable', 'en_cours'), /en train de partir/);
  });
  it('cause d’un refus : une catégorie fermée tirée du détail, jamais le détail lui-même', () => {
    assert.equal(causeRefusEnvoi('fil_refuse', 'nouveau_message_cliente'), 'nouveau_message');
    assert.equal(causeRefusEnvoi('fil_refuse', 'nouveau_message'), 'repondu_gmail');
    assert.equal(causeRefusEnvoi('fil_refuse', 'reponse_deja_partie'), 'deja_repondu');
    assert.equal(causeRefusEnvoi('fil_refuse', 'destinataire_change'), 'destinataire');
    assert.equal(causeRefusEnvoi('fil_refuse', 'destinataire_refuse:inconnu'), 'destinataire');
    assert.equal(causeRefusEnvoi('fil_refuse', 'rebond'), 'rebond');
    assert.equal(causeRefusEnvoi('fil_refuse', 'fil_vide'), 'autre');
    assert.equal(causeRefusEnvoi('fil_refuse', null), 'autre');
    assert.equal(causeRefusEnvoi('reponse_en_cours_autre_fil', 'incertain'), 'incertain');
    assert.equal(causeRefusEnvoi('plus_annulable', 'en_cours'), 'en_cours');
    assert.equal(causeRefusEnvoi('arret_actif', 'quoi'), null);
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
    assert.equal(notificationDemande({ manuel: 'annule' }, aucun), null, 'annulé : seulement si l’envoi relu est annulé');
    assert.equal(notificationDemande({ manuel: 'annule' }, { ...aucun, annule: true })?.texte, DEMANDE.envoiAnnule);
    assert.equal(notificationDemande({ manuel: 'annule', deja: '1' }, { ...aucun, annule: true })?.texte, DEMANDE.dejaAnnule, 'second clic sur Annuler : déjà annulée');
    assert.equal(notificationDemande({ manuel: 'annule', deja: '1' }, aucun), null, 'déjà annulée : seulement si l’envoi relu est annulé');
  });
  it('prise de main et retour au service : seulement si l’état relu le confirme ; « Je m’en occupe » garde son nom', () => {
    assert.equal(notificationDemande({ main: 'prise' }, aucun), null);
    assert.equal(notificationDemande({ main: 'prise' }, { ...aucun, mainPrise: true })?.texte, DEMANDE.mainPrise);
    assert.match(DEMANDE.mainPrise, /^Vous vous en occupez/);
    assert.equal(notificationDemande({ main: 'rendue' }, { ...aucun, mainRendue: true })?.texte, PHRASES.mainRendue);
  });
  it('C’est réglé, Pas réglé : les mots de l’équipe ; un refus passe avant tout', () => {
    assert.equal(notificationDemande({ traitee: 'fait' }, { ...aucun, marquees: 1 })?.texte, 'C’est réglé.');
    assert.equal(notificationDemande({ traitee: 'fait' }, { ...aucun, ouvertes: 1, marquees: 1 }), null, 'une décision encore ouverte : pas « réglé »');
    assert.match(notificationDemande({ rouverte: 'fait' }, { ...aucun, ouvertes: 1 })!.texte, /Pas réglé/);
    assert.equal(notificationDemande({ rouverte: 'fait' }, aucun), null, 'rien de rouvert : pas « Pas réglé »');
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
    assert.equal(SEUIL_SUIVI_INTERROMPU_DEMANDE, SEUIL_SUIVI_INTERROMPU_JOURS);
    assert.equal(PREFIXE_ENLEVEMENT_DEMANDE, PREFIXE_ENLEVEMENT);
  });
  it('état 40 figé et enlèvement : « suivi interrompu » au-delà de 15 jours, rien pour ENL, 55 inchangé', () => {
    const futurlog = (code: string, date: string) => [{ commande: '#15400', vuLe: MAINTENANT, expeditions: [{ etat: null, codeEtat: 40, colis: [{ transporteur: code, numeroSuivi: null, etat: null, codeEtat: 40, dateExpedition: date }] }] }];
    const faits = (etat: number, code: string, date: string) => faitsVerifies({ ...base, shopify: null, futurlog: futurlog(code, date), observations: [{ commande: '#15400', etat, etatDepuis: new Date('2026-09-01T10:00:00Z'), derniereVue: MAINTENANT }] }, MAINTENANT)[0]!.faits.map((f) => f.texte);
    // 13 nov : le 29 oct = 15 jours (immobile), le 28 oct = 16 jours (interrompu).
    assert.ok(faits(40, 'COLISPRIVE', '2026-10-29').includes('Pas de mouvement depuis 15 jours'));
    assert.ok(faits(40, 'COLISPRIVE', '2026-10-28').some((t) => t.startsWith('Suivi interrompu chez Futurlog')));
    assert.ok(!faits(40, 'COLISPRIVE', '2026-10-28').some((t) => t.startsWith('Pas de mouvement')));
    assert.ok(faits(55, 'COLISPRIVE', '2026-10-28').some((t) => t.startsWith('Pas de mouvement depuis')));
    assert.ok(!faits(40, 'ENL_COL', '2026-10-01').some((t) => /mouvement|interrompu/.test(t)));
    for (const t of faits(40, 'COLISPRIVE', '2026-10-28')) assert.ok(estSurPourEquipe(t), t);
  });
  it('RENVOI-SUIVI-1223 : commande renvoyée : son renvoi est nommé, une phrase que l\'équipe peut lire', () => {
    const faits = (renvoi?: string) => faitsVerifies({ ...base, shopify: null, futurlog: [{ commande: '#15400', vuLe: MAINTENANT, expeditions: [], ...(renvoi === undefined ? {} : { renvoi }) }] }, MAINTENANT)[0]!.faits.map((f) => f.texte);
    assert.equal(faits('15400BIS')[0], DEMANDE.renvoi('15400BIS'));
    assert.ok(estSurPourEquipe(DEMANDE.renvoi('15400BIS')));
    assert.ok(!faits().some((t) => t.includes('renvoi')));
  });
  it('colisée chez Futurlog (35) : « trop tard pour changer » ; en préparation (30) ou expédiée (40) : pas dit', () => {
    const dit = (etat: number) => faitsVerifies({ ...base, shopify: null, observations: [{ commande: '#15400', etat, etatDepuis: MAINTENANT, derniereVue: MAINTENANT }] }, MAINTENANT)[0]!.faits.some((f) => f.texte === DEMANDE.colisPrepare);
    assert.deepEqual([30, 35, 40].map(dit), [false, true, false]);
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
    requeteDemandes(db, 'traitees', 'autre', MAINTENANT, 51, 0).toSQL().sql,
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

describe('contre-revue U4 : mots, accords, état et identifiants', () => {
  it('état d’une demande en mots : jamais « Pas encore lu », « Réglée » au singulier', () => {
    assert.equal(etatEnMots('traitees', false), 'Traitée par le service');
    assert.equal(etatEnMots('attente', false), 'À la cliente de répondre'); // réunion du 17/12 : qui doit agir
    assert.equal(etatEnMots('traitees', true), ETATS_DEMANDE.HUMAIN);
    assert.equal(etatEnMots('reglees', false), 'Réglée');
    assert.equal(etatEnMots('aVous', true), GROUPES_DEMANDES.aVous);
    for (const g of ['aVous', 'attente', 'traitees', 'reglees', 'autre'] as const) for (const p of [true, false]) assert.notEqual(etatEnMots(g, p), ETATS_DEMANDE.NOUVEAU);
  });
  it('réponses de l’équipe au féminin, l’incertaine dit quoi faire', () => {
    const le = new Date('2026-11-13T09:00:00Z');
    const textes = (['envoye', 'annule', 'echec', 'ambigu'] as const).map((statut) =>
      actionsDuService([{ genre: 'envoi_manuel', id: 1, filId: 'f', statut, le } as never], [])[0]!.texte);
    // Tour 2 de la flotte : chaque ligne du journal d'une demande est une phrase entière, terminée par un point.
    assert.deepEqual(textes, [REPONSE_EQUIPE.envoye, REPONSE_EQUIPE.annule, REPONSE_EQUIPE.echec, REPONSE_EQUIPE.ambigu].map((t) => `${t}.`));
    assert.equal(REPONSE_EQUIPE.envoye, 'Votre réponse est partie');
    assert.equal(REPONSE_EQUIPE.annule, 'Votre réponse a été annulée');
    assert.match(REPONSE_EQUIPE.ambigu, /vérifiez dans Gmail/);
    for (const t of Object.values(REPONSE_EQUIPE)) assert.deepEqual(trouverMotsInterdits(t), [], t);
  });
  it('date d’une commande Shopify (avec heure) au jour de Paris : 23 h 30 Z le 8 est le 9 novembre', () => {
    const f = faitsVerifies({
      numeros: ['#1'], futurlog: [], observations: [], tickets: [],
      shopify: [{ numero: '#1', duClient: true, commande: { creeeLe: '2026-11-08T23:30:00Z', annuleeLe: null, statutExpedition: 'fulfilled' } }],
    }, MAINTENANT);
    assert.match(f[0]!.faits[0]!.texte, /du 9 novembre/);
  });
  it('conversation postée par son empreinte : jamais l’id Gmail dans la page ; l’id brut reste accepté (administration)', () => {
    const fils = ['18c2f0a1b2c3d4e5', '18c2f0a1b2c3d4e6'];
    assert.doesNotMatch(valeurFil(fils[0]!), /18c2f0a1b2c3d4e5/);
    assert.equal(resoudreFil(fils, valeurFil(fils[1]!)), fils[1]);
    assert.equal(resoudreFil(fils, fils[0]!), fils[0]);
    assert.equal(resoudreFil(fils, valeurFil('autre')), null);
    assert.equal(resoudreFil(fils, 'tous'), null);
  });
});

describe('requêtes de la liste : exclus, sujet du routeur, date du dernier message (contre-revue)', () => {
  const db = drizzle.mock();
  const t = requeteDemandes(db, 'traitees', null, MAINTENANT, 51, 0).toSQL().sql;
  const c = requeteComptesDemandes(db, null, MAINTENANT).toSQL().sql;
  it('les e-mails ignorés (exclusion_*) sont hors de la liste et des comptes', () => {
    for (const x of [t, c]) assert.match(x, /like 'exclusion\\_%'/);
  });
  it('le sujet et la date ne lisent que les décisions du routeur (jamais celles de l’exécuteur des envois)', () => {
    assert.match(t, /"dsu"\."message_gmail" !~ '\^\(envoi\|ticket\|decision\|manuel\|attente\|geste\|campagne\):'/);
    assert.match(t, /"dmx"\."message_gmail" !~ /);
    assert.match(t, /order by coalesce\(\(select "fc"\."dernier_message_le"/, 'tri sur la date affichée : la date Gmail du message de la cliente d\'abord');
    assert.match(t, /"fc"\."dernier_auteur" = 'cliente'/, 'jamais la date d\'un message de l\'équipe');
    assert.match(t, /"fc"\."dernier_auteur_releve_le" >= "dc"\."decide_le"/, 'seulement si l\'auteur a été relevé après la dernière décision');
    assert.match(t, /where "dc"\."id" = \(select "dl"\."id" from "decisions" "dl"[^]*order by "dl"\."decide_le" desc, "dl"\."id" desc limit 1\)\s+and "fc"\."dernier_auteur" = 'cliente'/, 'la conversation de la dernière décision du routeur seulement');
    assert.match(t, /"dmx"\."message_gmail" !~ /, 'repli : l\'heure de lecture du routeur');
  });
});

describe('groupe d’une demande : un envoi incertain (contre-revue U4)', () => {
  const rien = { exceptionEnAttente: false, close: false, derniereMarquee: false, prise: false, reponsePrevueEnAttente: false, reponseDepuis: false, envoiIncertain: false, repondueDansGmail: false, ombreTraite: false, serviceEnvoiDepuis: false, ticketService: false, derniereAttente: false };
  it('un envoi d’issue inconnue garde la demande « À vous de répondre », avant toute autre règle', () => {
    assert.equal(groupeDemande({ ...rien, reponseDepuis: true }), 'attente');
    assert.equal(groupeDemande({ ...rien, envoiIncertain: true }), 'aVous');
    // REGLEES-JUSTES-1222 : ce qui arrive après la clôture fait sortir la demande de « Réglées ».
    assert.equal(groupeDemande({ ...rien, close: true, apresCloture: 'cliente' }), 'aVous');
    assert.equal(groupeDemande({ ...rien, close: true, apresCloture: 'equipe' }), 'attente');
    assert.equal(groupeDemande({ ...rien, derniereMarquee: true, apresCloture: 'futurlog' }), 'futurlog');
    assert.equal(groupeDemande({ ...rien, derniereMarquee: true, apresCloture: 'futurlog', futurlogARepondu: true }), 'aConfirmer');
    assert.equal(groupeDemande({ ...rien, envoiIncertain: true, derniereMarquee: true }), 'aVous', 'la page dit « vérifiez dans Gmail, prévenez Simon »');
    assert.equal(groupeDemande({ ...rien, envoiIncertain: true, prise: true, reponseDepuis: true }), 'aVous');
  });
  it('A-CONFIRMER-1225 : « À vous » = la cliente attend ; un geste restant ou une question de Futurlog = « À confirmer »', () => {
    assert.equal(groupeDemande({ ...rien, gesteEnAttente: true }), 'aConfirmer');
    assert.equal(groupeDemande({ ...rien, gesteEnAttente: true, reponsePrevueEnAttente: true, derniereAttente: true }), 'aConfirmer');
    assert.equal(groupeDemande({ ...rien, gesteEnAttente: true, exceptionEnAttente: true }), 'aVous', 'la cliente a récrit : sa question passe avant le geste');
    assert.equal(groupeDemande({ ...rien, gesteEnAttente: true, repondueDansGmail: true }), 'attente', 'l’équipe a répondu depuis : le geste n’est plus signalé');
    assert.equal(groupeDemande({ ...rien, gesteEnAttente: true, futurlogDepuis: true }), 'futurlog');
    assert.equal(groupeDemande({ ...rien, gesteEnAttente: true, close: true, apresCloture: 'cliente' }), 'aVous');
    assert.equal(groupeDemande({ ...rien, futurlogARepondu: true }), 'aConfirmer');
    assert.equal(groupeDemande({ ...rien, futurlogARepondu: true, exceptionEnAttente: true }), 'aVous');
  });
  it('A-CONFIRMER-1225 : un merci n’attend aucune réponse ; il ne cache ni un geste, ni un envoi incertain', () => {
    assert.equal(groupeDemande({ ...rien, exceptionEnAttente: true, merciEnDernier: true }), 'aVous', 'une question d’une autre conversation attend toujours (exceptionEnAttente ignore celles que le merci solde)');
    assert.equal(groupeDemande({ ...rien, merciEnDernier: true }), 'attente');
    assert.equal(groupeDemande({ ...rien, merciEnDernier: true, serviceARepondu: true }), 'traitees');
    assert.equal(groupeDemande({ ...rien, merciEnDernier: true, close: true, apresCloture: 'cliente' }), 'reglees');
    assert.equal(groupeDemande({ ...rien, merciEnDernier: true, gesteEnAttente: true }), 'aConfirmer');
    assert.equal(groupeDemande({ ...rien, merciEnDernier: true, envoiIncertain: true }), 'aVous');
  });
  it('REPONDUE-AVANT-LECTURE-1225 : réponse de l’équipe depuis l’application avant la lecture du message', () => {
    assert.equal(groupeDemande({ ...rien, exceptionEnAttente: true, repondueAvantLecture: true }), 'attente');
    assert.equal(groupeDemande({ ...rien, prise: true, repondueAvantLecture: true }), 'attente');
  });
  it('lot R1 : une réponse prévue sans suite attend l’équipe ; envoyée ou prévue, tapée dans Gmail ou close, elle n’attend plus', () => {
    assert.equal(groupeDemande({ ...rien, reponsePrevueEnAttente: true }), 'aVous');
    assert.equal(groupeDemande({ ...rien, reponsePrevueEnAttente: true, reponseDepuis: true }), 'attente', 'TRAITEES-JUSTES-1225 : l’équipe a répondu, pas le service');
    assert.equal(groupeDemande({ ...rien, reponsePrevueEnAttente: true, reponseDepuis: true, serviceEnvoiDepuis: true }), 'traitees');
    assert.equal(groupeDemande({ ...rien, repondueDansGmail: true, ombreTraite: true }), 'attente', 'ce qu’il aurait fait ne compte pas (440, 445, 528)');
    // Revue du lot 5 : une réponse d'attente (T15) suivie d'une réponse n'est pas « traitées » ; sans réponse, elle reste « À vous ».
    assert.equal(groupeDemande({ ...rien, reponsePrevueEnAttente: true, derniereAttente: true, reponseDepuis: true }), 'attente');
    assert.equal(groupeDemande({ ...rien, reponsePrevueEnAttente: true, derniereAttente: true }), 'aVous');
    assert.equal(groupeDemande({ ...rien, reponsePrevueEnAttente: true, repondueDansGmail: true }), 'attente');
    assert.equal(groupeDemande({ ...rien, reponsePrevueEnAttente: true, close: true }), 'reglees');
    assert.equal(groupeDemande({ ...rien, reponsePrevueEnAttente: true, derniereMarquee: true }), 'reglees');
    assert.equal(groupeDemande({ ...rien, reponsePrevueEnAttente: true, envoiIncertain: true, reponseDepuis: true }), 'aVous');
  });
});

describe('lot E1 : ligne « Vous avez répondu dans Gmail », deux variantes', () => {
  const maintenant = new Date('2026-11-13T15:00:00Z');
  const le = new Date('2026-11-13T09:37:00Z');
  it('datée par quand(), sans mot interdit ; la variante du fil humain reprend la phrase du fil humain', () => {
    const simple = REPONSE_GMAIL.ligne(quand(le, maintenant));
    const humain = REPONSE_GMAIL.ligneHumain(quand(le, maintenant));
    assert.equal(simple, 'Vous avez répondu dans Gmail aujourd’hui à 10 h 37.');
    assert.equal(humain, 'Vous avez répondu dans Gmail aujourd’hui à 10 h 37 : le service ne reprend pas cette conversation.');
    assert.ok(humain.endsWith(REFUS_MAIN.pas_prise_par_equipe.replace('Vous avez répondu dans Gmail', '')), 'même fait que REFUS_MAIN.pas_prise_par_equipe');
    for (const t of [simple, humain]) assert.deepEqual(trouverMotsInterdits(t), [], t);
  });
});

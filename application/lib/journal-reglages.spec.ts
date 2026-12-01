// Journal des réglages en phrases (node --test) : aucune cellule ne montre un code quand la clé est connue.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { libelleCleJournal, libelleErreurPassage, phraseJournal } from './journal-reglages.ts';
import { CLES_PLAFONDS, CLES_POSITION, CLES_PREUVES_LISTE, CLE_DISJONCTEUR_GESTES } from '../../core/gestes-positions.ts';

describe('journal des réglages', () => {
  it('H12 b, lot F : positions des annulations, changements d’adresse et renvois en clair, jamais la clé', () => {
    assert.equal(libelleCleJournal('geste_annulation'), 'Annulations par le service');
    assert.equal(libelleCleJournal('geste_adresse'), 'Changements d’adresse par le service');
    assert.equal(libelleCleJournal('geste_renvoi'), 'Renvois par le service');
    assert.equal(phraseJournal({ cle: 'geste_annulation', avant: null, apres: 'confirme', motif: null }).changement, 'par défaut → à confirmer');
    assert.equal(phraseJournal({ cle: 'geste_renvoi', avant: 'confirme', apres: 'coupe', motif: null }).changement, 'à confirmer → coupé');
  });
  it('H13 : chaque clé des actions (positions, plafonds, preuves, disjoncteur) a un libellé et une valeur en clair, « automatique » compris', () => {
    for (const cle of [...CLES_POSITION, ...CLES_PLAFONDS, ...CLES_PREUVES_LISTE, CLE_DISJONCTEUR_GESTES]) {
      const l = libelleCleJournal(cle);
      assert.ok(l !== null && !/_/.test(l), `${cle} : ${l}`);
    }
    for (const cle of CLES_POSITION) assert.match(phraseJournal({ cle, avant: 'confirme', apres: 'auto', motif: 'panneau;aucune_mesure' }).changement, /→ automatique$/, cle);
    assert.equal(phraseJournal({ cle: 'geste_remboursement', avant: null, apres: 'coupe', motif: null }).changement, 'par défaut → coupé');
    assert.equal(phraseJournal({ cle: 'remboursement_auto_max_centimes', avant: null, apres: '5000', motif: 'panneau' }).changement, 'par défaut → 50,00 €');
    assert.equal(phraseJournal({ cle: 'gestes_max_par_jour', avant: '3', apres: 'aucun', motif: 'panneau' }).changement, '3 par jour → aucun plafond');
    assert.equal(phraseJournal({ cle: 'remboursement_auto_max_jour_centimes', avant: '9000', apres: 'sans_plafond', motif: 'panneau' }).changement, '90,00 € → sans plafond');
    assert.equal(phraseJournal({ cle: 'remboursement_auto_max_centimes', avant: 'aucun', apres: 'sans_plafond', motif: 'panneau' }).changement, 'aucun plafond → sans plafond');
    assert.equal(phraseJournal({ cle: 'preuve_refundcreate', avant: null, apres: 'oui', motif: 'panneau' }).changement, 'par défaut → prouvé');
    assert.equal(phraseJournal({ cle: 'disjoncteur_gestes', avant: 'ferme', apres: 'ouvert', motif: null }).changement, 'fermé → ouvert');
    assert.equal(phraseJournal({ cle: 'geste_annulation', avant: 'confirme', apres: 'auto', motif: 'panneau;mesure:40/38/0' }).motif, 'panneau confirmé, mesure : 40 jugées, 38 accords, 0 désaccord grave');
    assert.equal(phraseJournal({ cle: 'geste_annulation', avant: 'confirme', apres: 'auto', motif: 'panneau;aucune_mesure' }).motif, 'panneau confirmé, aucune mesure affichée');
    assert.equal(phraseJournal({ cle: 'preuve_refundcreate', avant: null, apres: 'oui', motif: 'panneau' }).motif, 'panneau confirmé');
    // Premier clic vaut preuve : la ligne posée par store/reglages.ts poserPreuveDuPremierClic se lit en clair.
    assert.equal(phraseJournal({ cle: 'preuve_refundcreate', avant: null, apres: 'oui', motif: 'premier_clic' }).motif, 'premier appel du service réussi et relu conforme, au clic');
  });
  it('lot L3 : réponses de la conversation, fin d\u2019attente et son délai en clair, « automatique » et « la demande se termine » compris', () => {
    for (const cle of ['relance_cliente', 'reponse_reclamation_en_cours', 'cloture_sur_remerciement', 'cloture_apres_relance_jours_ouvres', 'fin_attente_sans_reponse']) {
      const l = libelleCleJournal(cle);
      assert.ok(l !== null && !/_/.test(l), `${cle} : ${l}`);
    }
    for (const cle of ['relance_cliente', 'reponse_reclamation_en_cours', 'cloture_sur_remerciement']) {
      assert.equal(phraseJournal({ cle, avant: null, apres: 'auto', motif: 'panneau;aucune_mesure' }).changement, 'par défaut → automatique', cle);
      assert.equal(phraseJournal({ cle, avant: 'auto', apres: 'coupe', motif: null }).changement, 'automatique → coupé', cle);
    }
    assert.equal(phraseJournal({ cle: 'fin_attente_sans_reponse', avant: 'equipe', apres: 'clore', motif: null }).changement, 'la demande revient à l’équipe → la demande se termine');
    assert.equal(phraseJournal({ cle: 'cloture_apres_relance_jours_ouvres', avant: '4', apres: '1', motif: null }).changement, '4 jours ouvrés → 1 jour ouvré');
  });
  it('lot A2 : formules et séparateur de Futurlog, le nombre seulement, jamais le texte ni la clé', () => {
    for (const cle of ['formules_futurlog_recue', 'formules_futurlog_resolue', 'futurlog_separateur_historique']) {
      const l = libelleCleJournal(cle);
      assert.ok(l !== null && !/_/.test(l), `${cle} : ${l}`);
    }
    assert.equal(phraseJournal({ cle: 'formules_futurlog_resolue', avant: null, apres: '2', motif: 'panneau' }).changement, 'par défaut → 2 phrases');
    assert.equal(phraseJournal({ cle: 'formules_futurlog_recue', avant: '1', apres: '0', motif: 'panneau' }).changement, '1 phrase → aucune phrase');
    assert.equal(phraseJournal({ cle: 'futurlog_separateur_historique', avant: '0', apres: '1', motif: 'panneau' }).changement, 'aucune → posée');
  });
  it('lot B : colis livré pendant une réclamation en clair, libellé et deux positions', () => {
    assert.equal(libelleCleJournal('suivi_reclamation_livre'), 'Colis livré pendant une réclamation');
    assert.equal(phraseJournal({ cle: 'suivi_reclamation_livre', avant: null, apres: 'lever', motif: 'panneau;aucune_mesure' }).changement, 'par défaut → la réclamation se lève seule');
    assert.equal(phraseJournal({ cle: 'suivi_reclamation_livre', avant: 'lever', apres: 'equipe', motif: null }).changement, 'la réclamation se lève seule → la demande revient à l’équipe');
  });
  it('lot R10b : manque prouvé par les lignes, libellé et valeurs en mots, jamais la clé ni oui ou non', () => {
    assert.equal(libelleCleJournal('manque_prouve_par_lignes'), 'Article manquant prouvé par les lignes de Futurlog');
    assert.equal(phraseJournal({ cle: 'manque_prouve_par_lignes', avant: null, apres: 'oui', motif: 'panneau' }).changement, 'par défaut → ouvert');
    assert.equal(phraseJournal({ cle: 'manque_prouve_par_lignes', avant: 'oui', apres: 'non', motif: 'panneau' }).changement, 'ouvert → coupé');
  });
  it('lot V2 : renvoi sur manque prouvé, libellé et valeurs en mots, jamais la clé ni oui ou non', () => {
    assert.equal(libelleCleJournal('renvoi_sur_manque_lignes'), 'Article manquant prouvé : renvoi sans photo');
    assert.equal(phraseJournal({ cle: 'renvoi_sur_manque_lignes', avant: null, apres: 'oui', motif: 'panneau' }).changement, 'par défaut → ouvert');
    assert.equal(phraseJournal({ cle: 'renvoi_sur_manque_lignes', avant: 'oui', apres: 'non', motif: 'panneau' }).changement, 'ouvert → coupé');
  });
  it('chaque clé connue se lit en phrase, les codes restent en infobulle', () => {
    assert.deepEqual(phraseJournal({ cle: 'envoi_manuel_leve', avant: 'ambigu', apres: 'annule', motif: 'ligne 1' }).changement, 'Message de l\'équipe n° 1 : issue incertaine → annulé');
    assert.equal(phraseJournal({ cle: 'relance_fil', avant: '0e0cd974735046c2', apres: 'fil', motif: 'accepte' }).changement, 'Fil 0e0cd974 redécidé');
    assert.equal(phraseJournal({ cle: 'relance_fil', avant: '0e0cd974735046c2', apres: 'fil', motif: 'accepte' }).motif, 'accepté par GitHub');
    assert.equal(phraseJournal({ cle: 'passage_lance', avant: 'envoi_manuel', apres: 'manuels', motif: 'accepte' }).changement, 'Passage des messages de l\'équipe');
    assert.equal(phraseJournal({ cle: 'passage_lance', avant: null, apres: 'ombre', motif: 'refus_403' }).motif, 'refusé par GitHub (403)');
    assert.equal(phraseJournal({ cle: 'envoi_actif', avant: 'non', apres: 'oui', motif: null }).changement, 'coupé → actif');
    assert.equal(phraseJournal({ cle: 'mode_flux_1', avant: null, apres: 'envoi', motif: null }).changement, 'par défaut → mode envoi');
    assert.equal(phraseJournal({ cle: 'campagne', avant: 'message', apres: '1:3', motif: 'accepte' }).changement, 'Campagne n° 1 : message de l\'équipe, 3 cibles');
    assert.match(phraseJournal({ cle: 'envoi_manuel_leve', avant: 'ambigu', apres: 'annule', motif: 'ligne 1' }).codes, /ambigu/);
    for (const l of [{ cle: 'disjoncteur_flux_1', avant: 'ouvert', apres: 'ferme', motif: 'verifications_8_4_declarees' }, { cle: 'plafond_envois_passage', avant: '20', apres: '10', motif: null }]) {
      const p = phraseJournal(l);
      assert.ok(!/_/.test(p.changement) && !/_/.test(p.motif ?? ''), JSON.stringify(p));
    }
  });

  it('lot L13 : exception traitée, alerte acquittée et versions de modèle en phrases, empreintes à 12 caractères, jamais un code brut', () => {
    const H1 = 'a'.repeat(12) + 'b'.repeat(52);
    const H2 = 'c'.repeat(12) + 'd'.repeat(52);
    assert.deepEqual(phraseJournal({ cle: 'exception_traitee', avant: 'a_traiter', apres: 'traitee', motif: 'decision 12' }), {
      changement: 'marquée traitée', motif: 'décision n° 12', codes: 'avant : a_traiter · après : traitee · motif : decision 12' });
    assert.equal(phraseJournal({ cle: 'exception_traitee', avant: 'traitee', apres: 'a_traiter', motif: 'decision 12' }).changement, 'rouverte : à traiter');
    assert.deepEqual([phraseJournal({ cle: 'alerte_acquittee', avant: 'non_acquittee', apres: 'acquittee', motif: 'alerte 5' }).changement, phraseJournal({ cle: 'alerte_acquittee', avant: 'non_acquittee', apres: 'acquittee', motif: 'alerte 5' }).motif], ['acquittée', 'alerte n° 5']);
    const m = phraseJournal({ cle: 'modele_T1', avant: H1, apres: H2, motif: null });
    assert.equal(m.changement, `version ${'a'.repeat(12)} → ${'c'.repeat(12)}`);
    assert.ok(!m.changement.includes(H1) && !m.changement.includes(H2));
    assert.equal(phraseJournal({ cle: 'modele_T3', avant: H1, apres: H2, motif: 'retour_version_7' }).motif, 'retour à une version antérieure (n° 7)');
    assert.equal(phraseJournal({ cle: 'modele_T3', avant: H1, apres: H2, motif: 'retour_fichier' }).motif, 'retour au fichier du dépôt');
    assert.equal(libelleCleJournal('modele_T1'), 'Modèle T1 · Colis en attente chez le transporteur');
    assert.equal(libelleCleJournal('exception_traitee'), 'Exception');
    assert.equal(libelleCleJournal('alerte_acquittee'), 'Alerte');
    assert.equal(libelleCleJournal('plafond_envois_passage'), null);
    assert.equal(libelleCleJournal('modele_Z9'), 'Modèle Z9');
  });

  it('lot L13 : destinataires d\'alertes et mode du planifié : nombres et modes, aucune adresse', () => {
    assert.equal(phraseJournal({ cle: 'alertes_destinataires', avant: null, apres: '2', motif: null }).changement, 'aucun destinataire → 2 destinataires');
    assert.equal(phraseJournal({ cle: 'alertes_destinataires', avant: '3', apres: '0', motif: null }).changement, '3 destinataires → aucun destinataire');
    assert.equal(phraseJournal({ cle: 'alertes_destinataires', avant: '0', apres: '1', motif: null }).changement, 'aucun destinataire → 1 destinataire');
    assert.equal(phraseJournal({ cle: 'alertes_destinataires', avant: 'illisible', apres: '1', motif: null }).changement, 'liste illisible → 1 destinataire');
    assert.equal(phraseJournal({ cle: 'mode_cron', avant: 'envoi', apres: 'ombre', motif: null }).changement, 'mode envoi → mode ombre');
  });

  it('lot L13 : erreur de passage en clair, le code reste à l\'appelant', () => {
    assert.equal(libelleErreurPassage('lecture_partielle'), 'lecture partielle (curseur inchangé)');
    assert.equal(libelleErreurPassage('exception_non_ecrite'), 'exception non écrite');
    assert.equal(libelleErreurPassage('ErreurShopify:lecture_partielle'), 'lecture partielle (curseur inchangé)');
    assert.equal(libelleErreurPassage('ErreurGmail:quota'), 'erreur technique');
    assert.equal(libelleErreurPassage('TypeError'), 'erreur technique');
    assert.equal(libelleErreurPassage('erreur'), 'erreur technique');
    assert.equal(libelleErreurPassage('delai_depasse'), 'delai depasse');
  });
});

describe('lot U7 : enquête par dossier au journal', () => {
  it('ouverte et coupée en mots, jamais oui ou non', () => {
    assert.equal(phraseJournal({ cle: 'enquete_active', avant: null, apres: 'oui', motif: null }).changement, 'par défaut → ouverte');
    assert.equal(phraseJournal({ cle: 'enquete_active', avant: 'oui', apres: 'non', motif: null }).changement, 'ouverte → coupée');
  });
});

describe('revue de l’intégration : réclamation réglée par l’équipe au journal (constat 21)', () => {
  it('libellé et phrase en clair, jamais « cree → leve »', () => {
    assert.equal(libelleCleJournal('reclamation_reglee'), 'Réclamation réglée par l’équipe');
    const p = phraseJournal({ cle: 'reclamation_reglee', avant: 'cree', apres: 'leve', motif: 'ticket 42' });
    assert.equal(p.changement, 'réclamation n° 42 : levée');
    assert.equal(p.motif, null);
    assert.match(p.codes, /motif : ticket 42/);
  });
});

describe('lot IA-5 : proposition de réponse au journal', () => {
  it('ouverte et coupée en mots, jamais oui ou non', () => {
    assert.equal(phraseJournal({ cle: 'proposition_active', avant: null, apres: 'oui', motif: null }).changement, 'par défaut → ouverte');
    assert.equal(phraseJournal({ cle: 'proposition_active', avant: 'oui', apres: 'non', motif: null }).changement, 'ouverte → coupée');
    assert.equal(phraseJournal({ cle: 'sous_categorie_active', avant: null, apres: 'oui', motif: null }).changement, 'par défaut → ouverte');
    assert.equal(phraseJournal({ cle: 'lecture_pieces_active', avant: null, apres: 'non', motif: null }).changement, 'par défaut → coupée');
  });
});

// Contre-revue U7 : Réglages et Réponses types tirent l'état de la même phrase que la barre (lib/etat-service.ts). En pause, avec des sujets
// réglés en envoi, aucun sujet n'est dit « Je réponds seule » et la rangée des envois n'est ni « ouverts » ni « partent ».
import { phraseEtat } from './etat-service.ts';
import type { EntreeEtat } from './etat-service.ts';
import { etatEnvois } from './journal-reglages.ts';
import { FLUX } from '../../store/db.ts';
import type { ReglagesLus } from '../../store/tableau.ts';

const lus = (arret: boolean): ReglagesLus => ({
  arret: { valeur: arret }, envoiActif: { valeur: true }, plafond: { valeur: 50 }, modeCron: { valeur: 'envoi' },
  flux: FLUX.map((f) => ({ flux: f, mode: { valeur: 'envoi' }, disjoncteur: { valeur: 'ferme' } })),
});
const entree = (r: ReglagesLus | null): EntreeEtat => ({ reglages: r, envoiManuelActif: { valeur: true }, jeton: true, departImmediat: true });

describe('lot U7 (contre-revue) : état des sujets et des envois, une seule source', () => {
  it('en marche, sujets en envoi : « Je réponds seule » par sujet ; envois ouverts', () => {
    const p = phraseEtat(entree(lus(false)));
    assert.ok(p.sujets.length > 0 && p.sujets.every((s) => s.etat === 'repond'));
    assert.equal(etatEnvois(p, 'oui'), 'ouverts');
  });
  it('en pause, sujets en envoi : aucun état de sujet (rien à dire « seule ») ; envois « en pause », coupés ou non', () => {
    const p = phraseEtat(entree(lus(true)));
    assert.equal(p.cas, 'pause');
    assert.deepEqual(p.sujets, []);
    assert.equal(p.longue.length, 1);
    assert.equal(etatEnvois(p, 'oui'), 'pause');
    assert.equal(etatEnvois(p, 'non'), 'pause');
  });
  it('illisible : rien supposé, sauf des envois lus « coupés »', () => {
    const p = phraseEtat(entree(null));
    assert.deepEqual(p.sujets, []);
    assert.equal(etatEnvois(p, 'oui'), 'illisible');
    assert.equal(etatEnvois(p, 'non'), 'coupes');
    assert.equal(etatEnvois(phraseEtat(entree(lus(false))), null), 'illisible');
  });
});

// Étiquettes exactes et détail de « Autre » (lib/vocabulaire-categories.ts) : le mot dit ce qui s'est passé (« deux lectures possibles » et non
// « message pas compris »), la sous-catégorie remplace « Autre » et « Question avant achat » seulement, jamais un sujet précis ; aucun code à l'écran.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { MOTIFS_DU_GRAPHE } from '../../core/route/graphe.ts';
import { SOUS_CATEGORIES } from '../../core/sous-categorie-codes.ts';
import { PHRASES, SUJETS, motifEquipe } from './vocabulaire-equipe.ts';
import {
  CODES_SOUS_CATEGORIE, DEUX_LECTURES, MANQUE_INCERTAIN, NON_LATIN, SOUS_CATEGORIE_EQUIPE, deuxLectures, estRaisonGenerique, libelleSousCategorie, raisonExacte, sujetAffine, texteParleDe,
} from './vocabulaire-categories.ts';

describe('raisonExacte : divergence', () => {
  it('deux lectures qui hésitent entre deux sujets : les deux sont nommées en mots d\'équipe', () => {
    assert.equal(raisonExacte('divergence_livre_non_recu', { a: 'livre_non_recu', b: 'suivi_colis' }), 'Deux lectures possibles : livré non reçu ou suivi de colis');
    assert.equal(raisonExacte('divergence_ab', { a: 'suivi_colis', b: 'retractation' }), 'Deux lectures possibles : suivi de colis ou rétractation');
    assert.equal(raisonExacte('divergence_non_joignable', { a: 'facture', b: 'hors_perimetre' }), 'Deux lectures possibles : facture ou question avant achat');
    assert.equal(raisonExacte('divergence_ab', { a: 'autre_sav', b: 'suivi_colis' }), 'Deux lectures possibles : autre demande ou suivi de colis');
  });

  it('lecture absente, hors liste ou identique : la phrase sans noms, jamais des noms devinés', () => {
    for (const l of [{}, { a: 'suivi_colis' }, { a: null, b: null }, { a: 'inventee', b: 'suivi_colis' }, { a: 'suivi_colis', b: 'suivi_colis' }, { a: 'toString', b: 'facture' }]) {
      assert.equal(raisonExacte('divergence_ab', l), DEUX_LECTURES);
    }
    assert.equal(deuxLectures({}), DEUX_LECTURES);
  });

  it('« message pas compris » reste là où c\'est vrai (preuve invalide), plus pour une divergence ni pour une lecture en panne', () => {
    assert.equal(raisonExacte('classification_absente'), 'Lecture automatique en échec : à lire', 'la lecture est tombée en panne : le message n\'est pas « incompris »');
    assert.equal(raisonExacte('preuve_invalide'), 'Message pas compris, à lire');
    for (const m of ['divergence_ab', 'divergence_livre_non_recu', 'divergence_non_joignable']) assert.ok(!/pas compris/i.test(raisonExacte(m, { a: 'suivi_colis', b: 'facture' })!), m);
    // motifEquipe garde son texte de départ : les écrans passent par raisonExacte.
    assert.equal(motifEquipe('divergence_ab'), 'Message pas compris, à lire');
  });
});

describe('raisonExacte : ce qui manque, langue, état du message', () => {
  it('précision et manques : ce qui manque, pas « question posée à la cliente » ni « à lire »', () => {
    assert.equal(raisonExacte('precision_divergente'), MANQUE_INCERTAIN);
    assert.equal(raisonExacte('manques_differents'), 'Les deux lectures ne voient pas le même manque');
    assert.equal(raisonExacte('manques_differents_livre_non_recu'), 'Livré non reçu : les deux lectures ne voient pas le même manque');
    assert.equal(raisonExacte('veto_t9_livre_non_recu'), 'Livré non reçu : il manque plus que le numéro de commande');
    assert.equal(raisonExacte('divergence_numero_ab'), 'Les deux lectures ne donnent pas le même numéro de commande');
    // Les précisions réellement demandées à la cliente gardent leur mot de départ.
    assert.equal(raisonExacte('t9_precision'), 'Question posée à la cliente');
  });

  it('langue : jamais une langue nommée (decisions.langue vient de A ou B, pas du détecteur), un mot vrai pour les deux motifs', () => {
    for (const m of ['langue_non_concordante', 'langue_non_confirmee']) {
      for (const langue of [undefined, null, 'en', 'es', 'fr', 'de']) {
        const r = raisonExacte(m, { langue });
        assert.equal(r, 'Langue du message incertaine', `${m} ${langue}`);
        assert.ok(!/Écrit en/.test(r!));
      }
    }
    assert.equal(raisonExacte('ecriture_non_latine'), NON_LATIN);
  });

  it('T9 sans question envoyée : jamais « Question posée à la cliente » (seconde_t9_interdite, t9_pas_premier_envoi, t9_reprise_impossible)', () => {
    for (const m of ['seconde_t9_interdite', 't9_pas_premier_envoi', 't9_reprise_impossible']) {
      const r = raisonExacte(m);
      assert.ok(r !== null && r !== 'Question posée à la cliente' && !/pas compris/i.test(r) && !/_/.test(r), `${m} : ${r}`);
    }
    assert.equal(raisonExacte('seconde_t9_interdite'), 'Une question a déjà été posée à la cliente');
    assert.equal(raisonExacte('t9_pas_premier_envoi'), 'Une réponse est déjà partie à la cliente');
    assert.equal(raisonExacte('t9_reprise_impossible'), 'Une question ne suffirait pas à répondre');
    assert.equal(raisonExacte('t9_precision'), 'Question posée à la cliente');
  });

  it('état du message : répondu dans Gmail, trop court, texte caché, pièce jointe seule', () => {
    assert.equal(raisonExacte('fil_humain'), 'Répondu dans Gmail avant ma lecture');
    assert.equal(raisonExacte('moins_de_3_mots'), 'Message trop court pour être lu');
    assert.equal(raisonExacte('texte_masque'), 'Texte caché dans le message');
    assert.equal(raisonExacte('piece_jointe_inattendue'), 'Pièce jointe non demandée');
  });

  it('texteParleDe : une ligne seulement pour une pièce non demandée dont A et B s\'accordent sur un sujet nommé', () => {
    assert.equal(texteParleDe('piece_jointe_inattendue', { a: 'erreur_preparation', b: 'erreur_preparation' }), 'Le texte parle de : erreur de produit.');
    assert.equal(texteParleDe('piece_jointe_inattendue', { a: 'hors_perimetre', b: 'hors_perimetre' }), 'Le texte parle de : question avant achat.');
    assert.equal(texteParleDe('piece_jointe_inattendue', { a: 'erreur_preparation', b: 'suivi_colis' }), null, 'lectures différentes : rien');
    assert.equal(texteParleDe('piece_jointe_inattendue', { a: null, b: null }), null, 'texte sans lecture : rien');
    assert.equal(texteParleDe('piece_jointe_inattendue', { a: 'erreur_preparation', b: null }), null);
    assert.equal(texteParleDe('piece_jointe_inattendue', { a: 'autre_sav', b: 'autre_sav' }), null, '« Autre » : rien');
    assert.equal(texteParleDe('piece_jointe_inattendue'), null);
    assert.equal(texteParleDe('divergence_ab', { a: 'erreur_preparation', b: 'erreur_preparation' }), null, 'un autre motif : rien');
    assert.ok(!/—|–/.test(texteParleDe('piece_jointe_inattendue', { a: 'facture', b: 'facture' }) ?? ''), 'jamais de tiret cadratin');
  });

  // Garde de source, faute de rendu complet de la page (donnees lourdes) : la ligne est lue du couple A et B de la décision ouverte, rendue sous la raison
  // laissée, et seulement quand la demande attend l'équipe.
  it('la page de la demande rend la ligne sous la raison laissée, quand la demande attend l\'équipe', () => {
    const src = readFileSync(new URL('../app/(app)/dossiers/[id]/vue-equipe.tsx', import.meta.url), 'utf8');
    assert.match(src, /const texteParle = attendLEquipe\(groupe\) && decision\?\.genre === 'decision' \? texteParleDe\(decision\.motif, \{ a: decision\.intentionA, b: decision\.intentionB \}\) : null;/);
    assert.match(src, /data-raison-laissee>\{raison\}<\/p>\}\s*\{texteParle !== null && <p className="marge-nulle secondaire" data-texte-parle-de>\{texteParle\}<\/p>\}/);
    // RESUME-ENQUETE-1222 : le bloc paraît dès qu'une ligne existe, raison et « Le texte parle de » comprises (lib/resume-demande.spec.ts).
    assert.match(src, /resumeDemande\(\{ groupe, sujet, demande: bref, raison, texteParle, enquete: enqueteEnMots, maintenant \}\)/);
    assert.match(src, /\{!resumeVide\(resume\) && \(/);
  });

  it('repli : mêmes sorties que motifEquipe pour tout autre motif (inconnu : null, réservé : « Demande à lire »)', () => {
    assert.equal(raisonExacte('motif_invente'), null);
    assert.equal(raisonExacte('toString'), null);
    assert.equal(raisonExacte('exclusion_spam'), PHRASES.motifALire);
    assert.equal(raisonExacte('texte_a_lire_pieces'), motifEquipe('texte_a_lire_pieces'));
    assert.ok(estRaisonGenerique(raisonExacte('exclusion_spam')) && estRaisonGenerique(null) && !estRaisonGenerique(MANQUE_INCERTAIN));
  });

  it('aucun mot rendu ne contient de code : ni souligné, ni motif du graphe', () => {
    for (const m of MOTIFS_DU_GRAPHE) {
      const r = raisonExacte(m, { a: 'livre_non_recu', b: 'suivi_colis', langue: 'en' });
      if (r === null) continue;
      assert.ok(!/_/.test(r), `${m} : ${r}`);
      assert.ok(!r.includes(m), m);
    }
  });
});

describe('sous-catégorie affichée', () => {
  it('chaque code de la liste fermée a un mot, et chaque mot vise un code existant', () => {
    assert.deepEqual([...CODES_SOUS_CATEGORIE].sort(), [...SOUS_CATEGORIES].sort());
    assert.deepEqual(Object.keys(SOUS_CATEGORIE_EQUIPE).sort(), [...SOUS_CATEGORIES].sort());
    for (const mot of Object.values(SOUS_CATEGORIE_EQUIPE)) assert.ok(mot !== '' && !/_/.test(mot), mot);
  });

  it('les mots demandés', () => {
    const mot = (c: string) => libelleSousCategorie({ sousCategorie: c, intention: null });
    assert.equal(mot('demarchage_commercial'), 'Démarchage commercial');
    assert.equal(mot('partenariat_influence'), 'Partenariat');
    assert.equal(mot('remerciement'), 'Remerciement');
    assert.equal(mot('question_produit'), 'Conseil d’utilisation');
    // 2026-11-15 (P6) : une question avant achat n'est plus un conseil d'utilisation ; elle garde le mot de la famille prospect.
    assert.equal(mot('question_avant_achat'), 'Question avant achat');
    assert.equal(sujetAffine('Autre', { sousCategorie: 'question_avant_achat', intention: null }), 'Question avant achat');
    assert.equal(mot('repondu_dans_gmail'), 'Répondu dans Gmail avant ma lecture');
    assert.equal(mot('autre'), null, '« autre » n\'apprend rien');
    assert.equal(mot('inventee'), null);
    assert.equal(mot('toString'), null);
    assert.equal(libelleSousCategorie(null), null);
    assert.equal(libelleSousCategorie({ sousCategorie: null, intention: null }), null);
  });

  it('intention de la route d\'ombre : son sujet d\'équipe ; hors périmètre : question avant achat ; autre SAV : rien de plus', () => {
    const i = (intention: string) => libelleSousCategorie({ sousCategorie: null, intention });
    assert.equal(i('suivi_colis'), 'Suivi de colis');
    assert.equal(i('livre_non_recu'), 'Livré non reçu');
    assert.equal(i('hors_perimetre'), 'Question avant achat');
    assert.equal(i('autre_sav'), null);
    assert.equal(i('inventee'), null);
  });

  it('sujetAffine : remplace « Autre » et « Question avant achat », jamais un sujet précis', () => {
    const dem = { sousCategorie: 'demarchage_commercial', intention: null };
    assert.equal(sujetAffine('Autre', dem), 'Démarchage commercial');
    assert.equal(sujetAffine('Question avant achat', dem), 'Démarchage commercial');
    assert.equal(sujetAffine('Suivi de colis', dem), 'Suivi de colis');
    assert.equal(sujetAffine('Autre', null), 'Autre');
    assert.equal(sujetAffine('Autre', undefined), 'Autre');
    assert.equal(sujetAffine('Autre', { sousCategorie: 'autre', intention: null }), 'Autre');
    assert.equal(sujetAffine('Autre', { sousCategorie: null, intention: 'suivi_colis' }), 'Suivi de colis');
  });

  it('lot « catégorie jamais perdue » : l\'IA rend une intention SAV, la vue la dit en mot de sujet ; « Demande » (aucun sujet connu) est aussi remplacé', () => {
    for (const i of ['suivi_colis', 'livre_non_recu', 'retractation', 'erreur_preparation', 'produit_defectueux', 'annulation', 'modification', 'facture', 'point_relais', 'suivi_retour']) {
      const m = libelleSousCategorie({ sousCategorie: i, intention: null });
      assert.equal(m, SUJETS[i as keyof typeof SUJETS], i);
      assert.equal(sujetAffine('Autre', { sousCategorie: i, intention: null }), m, i);
    }
    assert.equal(sujetAffine('Demande', { sousCategorie: 'suivi_colis', intention: null }), 'Suivi de colis');
    assert.equal(sujetAffine('Demande', null), 'Demande');
    // « Répondu dans Gmail » est un état, pas une catégorie : il ne prend la place ni de « Demande » ni de « Question avant achat ».
    const gmail = { sousCategorie: 'repondu_dans_gmail', intention: null };
    assert.equal(sujetAffine('Demande', gmail), 'Demande');
    assert.equal(sujetAffine('Question avant achat', gmail), 'Question avant achat');
    assert.equal(sujetAffine('Suivi de colis', { sousCategorie: 'facture', intention: null }), 'Suivi de colis');
  });
});

describe('« Répondu dans Gmail » dans une demande qui attend l’équipe', () => {
  it('À vous : « La cliente a réécrit après votre réponse » ; ailleurs : le mot de l’état ; un sujet connu n’est jamais remplacé', async () => {
    const { sujetAffine, CLIENTE_A_REECRIT } = await import('./vocabulaire-categories.ts');
    const { SUJETS } = await import('./vocabulaire-equipe.ts');
    const s = { sousCategorie: 'repondu_dans_gmail', intention: null } as never;
    assert.equal(sujetAffine(SUJETS.autre_sav, s, true), CLIENTE_A_REECRIT);
    assert.equal(sujetAffine(SUJETS.autre_sav, s), 'Répondu dans Gmail avant ma lecture');
    assert.equal(sujetAffine('Suivi de colis', s, true), 'Suivi de colis');
  });
});

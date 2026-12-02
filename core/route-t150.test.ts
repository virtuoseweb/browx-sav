// SUIVI-LIVRE-1126 (2026-11-26) : T150, suivi d'une commande indiquée livrée (état 90), lien de suivi pour vérifier (docs/routage.md §3.1,
// docs/decisions-delegation.md). Chemin réel : router() sur une entrée typée, puis le rendu du gabarit (core/modeles.ts) et la relecture à l'envoi
// (jobs/actions.ts suiviPermis). Chaque condition manquante rend l'exception d'avant, suivi_90_ambigu. Données synthétiques seulement.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MODELES, MODELES_OMBRE_SEULE, NATURE_APRES_T9, router } from './route.ts';
import type { CommandeLue, Entree, Sortie, SortieClassifieur } from './route.ts';
import { lireMd, rendreMessageDe } from './modeles.ts';
import { FLUX_DU_CODE } from './flux.ts';
import { suiviPermis } from '../jobs/actions.ts';

const NUMERO = '#15432';
const LIEN = 'https://www.chronopost.fr/tracking-no-cms/suivi-page?listeNumerosLT=SUIVI0001';
const colisOk = [{ numeroSuivi: 'SUIVI0001', url: LIEN }];

const classifieur = (intention: SortieClassifieur['intention'], passage: string, p: Partial<SortieClassifieur> = {}): SortieClassifieur => ({
  intention, sousType: null, numero: '15432', langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false,
  signaux: [], articlesCites: [], passages: [passage], raisonSociale: null, ...p,
});

// Commande livrée : état 90, un colis à 90, lien conforme, identité par la voie 1 (même adresse).
function commande(p: Partial<CommandeLue> = {}): CommandeLue {
  return {
    numero: NUMERO, etat: 90, etatsColis: [90], carrierCode: 'CHR_STD', colise: false, ageColisageMinJO: null, ageColisageMaxJO: null,
    immobileJO: 1, changementEtatDate: true, colisSuivi: colisOk, preuveTransporteur: null, creeeIlYaJours: 6, expedieeIlYaJours: 4,
    livreeIlYaJours: 1, etatRelu: true, ecartParcelOrderLines: false, fulfillment: 'FULFILLED', retourExistant: false, remboursement: false,
    annulee: false, articleRembourse: false, commandeIncomplete: false, articleRecuEgalLigneCommandee: true, lignes: null, casEnregistre: false,
    emailIdentique: true, codePostal: null, raisonSociale: null, prenom: 'Camille', ...p,
  };
}

interface Options {
  texte?: string;
  passage?: string;
  intention?: SortieClassifieur['intention'];
  corroboration?: boolean;
  entree?: (e: Entree) => void;
}

const TEXTE = 'Bonjour, où en est ma commande #15432 ? Merci de me dire où elle se trouve. Camille';
function decider(c: Partial<CommandeLue>, o: Options = {}): Sortie {
  const texte = o.texte ?? TEXTE;
  const passage = o.passage ?? 'où en est ma commande';
  const intention = o.intention ?? 'suivi_colis';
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
    A: classifieur(intention, passage),
    B: classifieur(intention, passage),
    commandes: { [NUMERO]: commande(c) },
    autresCommandes: [], numerosConnusBase: [], historiqueEnvois: [], doublons: { autresFils: 0, elu: true },
    corroboration: o.corroboration ?? false,
  };
  o.entree?.(e);
  return router(e);
}

// L'exception d'aujourd'hui, à l'identique (motif, règle, aucun modèle).
const avant = (s: Sortie): void => {
  assert.equal(s.route, 'exception', `${s.motif} ${s.regle}`);
  assert.equal(s.motif, 'suivi_90_ambigu');
  assert.equal(s.regle, '§3.1 suivi 90');
  assert.equal(s.codeMessage, null);
  assert.equal(s.modele, null);
};

describe('T150 : commande indiquée livrée, lien de suivi pour vérifier (SUIVI-LIVRE-1126)', () => {
  it('cas nominal : suivi_colis, tout à 90, identité voie 1, lien conforme, message neutre : T150 en route idéale, exception en route du jour', () => {
    const s = decider({});
    assert.equal(s.route, 'modele_brow_x', `${s.motif} ${s.regle}`);
    assert.equal(s.codeMessage, 'T150');
    assert.equal(s.modele, 'client-colis-indique-livre');
    assert.equal(s.motif, 'colis_indique_livre');
    assert.equal(s.regle, '§3.1 suivi 90, T150 (SUIVI-LIVRE-1126)');
    assert.equal(s.prenom, 'Camille');
    assert.deepEqual(s.actions, []);
    // Ombre seule : aucun réglage ne l'ouvre, même la liste des brouillons ouverts posée avec le code.
    assert.equal(s.routeAujourdhui, 'exception');
    const ouvert = decider({}, { entree: (e) => { e.contexte.brouillonsOuverts = ['T19', 'T20', 'T21', 'T22', 'T150']; } });
    assert.equal(ouvert.codeMessage, 'T150');
    assert.equal(ouvert.routeAujourdhui, 'exception');
  });

  it('plusieurs colis, tous à 90, même lien : T150 ; identité par le code postal (voie 2) : T150', () => {
    assert.equal(decider({ etatsColis: [90, 90], colisSuivi: [...colisOk, ...colisOk] }).codeMessage, 'T150');
    assert.equal(decider({ emailIdentique: false, codePostal: '75001' }, { texte: 'Bonjour, où en est ma commande #15432 ? Code postal 75001. Merci, Camille' }).codeMessage, 'T150');
  });

  it('intention point_relais à 90 : inchangée (intention_point_relais_sans_flux)', () => {
    const s = decider({}, { intention: 'point_relais', texte: 'Bonjour, mon colis #15432 est-il au point relais ? Merci.', passage: 'est-il au point relais' });
    assert.equal(s.route, 'exception');
    assert.equal(s.motif, 'intention_point_relais_sans_flux');
  });

  it('intention livre_non_recu à 90 : jamais T150', () => {
    const s = decider({}, { intention: 'livre_non_recu', texte: 'Bonjour, ma commande #15432 est indiquée livrée mais je ne l\'ai pas reçue.', passage: 'je ne l\'ai pas reçue' });
    assert.notEqual(s.codeMessage, 'T150');
    assert.notEqual(s.motif, 'colis_indique_livre');
  });

  it('colis absents ou pas tous à 90 : exception d\'avant', () => {
    avant(decider({ etatsColis: [] }));
    avant(decider({ etatsColis: [90, 70], colisSuivi: [...colisOk, ...colisOk] }));
  });

  it('identité seulement corroborée (ni voie 1, ni 2, ni 3) : exception d\'avant', () => {
    avant(decider({ emailIdentique: false }, { corroboration: true }));
  });

  it('lien absent ou non conforme : T186 (T150 sans lien, SUIVI-SANS-LIEN-1202, ombre seule) ; une autre condition qui manque garde l\'exception d\'avant', () => {
    for (const colisSuivi of [[], [{ numeroSuivi: 'SUIVI0001', url: 'https://suivi.exemple.test/SUIVI0001' }]]) {
      const s = decider({ colisSuivi });
      assert.deepEqual([s.route, s.codeMessage, s.modele, s.motif, s.routeAujourdhui, s.actions], ['modele_brow_x', 'T186', 'client-colis-indique-livre-sans-lien', 'colis_indique_livre_sans_lien', 'exception', []]);
    }
    avant(decider({ colisSuivi: [], remboursement: true }));
    avant(decider({ colisSuivi: [], emailIdentique: false }, { corroboration: true }));
  });

  it('remboursement, retour ou article remboursé : exception d\'avant', () => {
    avant(decider({ remboursement: true }));
    avant(decider({ retourExistant: true }));
    avant(decider({ articleRembourse: true }));
  });

  it('le message dit que le colis n\'a pas été reçu : jamais T150, la commande livrée est lue livre_non_recu (flux 4, T7) par les faits (2026-12-01)', () => {
    for (const texte of ['Bonjour, je n\'ai toujours pas reçu ma commande #15432, où en est ma commande ? Camille', 'Bonjour, toujours rien pour ma commande #15432, où en est ma commande ? Camille']) {
      const s = decider({}, { texte });
      assert.deepEqual([s.route, s.codeMessage, s.diagnostic.concordance], ['flux_4', 'T7', ['livre_non_recu_par_les_faits']], texte);
    }
  });

  it('non-réception sans le lexique (sonde du lot) : le vocabulaire fermé de T150 garde l\'exception d\'avant (mutant : retirer vocabulaireFerme)', () => {
    for (const texte of [
      'Bonjour, je ne trouve pas mon colis, commande #15432. Camille',
      'Bonjour, le livreur ne l\'a pas déposé, commande #15432. Camille',
      'Bonjour, il n\'est pas dans ma boîte aux lettres, commande #15432. Camille',
      'Bonjour, ma commande #15432 est indiquée livrée mais je ne l\'ai pas. Camille',
      'Bonjour, mon colis #15432 a disparu. Camille',
      'Bonjour, ma commande #15432 a été volée. Camille',
      'Bonjour, colis #15432 perdu ? Camille',
      'Bonjour, le colis #15432 n\'est pas chez moi. Camille',
    ]) avant(decider({}, { texte, passage: texte.slice(9, 25) }));
    // Un autre nombre que le n° retenu ou le code postal de la commande : l'équipe lit.
    avant(decider({}, { texte: 'Bonjour, où en est ma commande #15432 ? Code postal 75002. Camille', passage: 'où en est ma commande' }));
    // La question simple reste servie.
    assert.equal(decider({}, { texte: 'Bonjour, mon colis #15432 est-il arrivé ? Camille', passage: 'est-il arrivé' }).codeMessage, 'T150');
  });

  it('urgence R9 (deux manques déclarés, une autre commande en préparation) : l\'urgence sort avant la table, comme aujourd\'hui ; jamais T150', () => {
    const s = decider({}, {
      entree: (e) => {
        e.A = classifieur('suivi_colis', 'où en est ma commande', { precisionRequise: { manque: 'objet_de_la_demande' } });
        e.B = classifieur('suivi_colis', 'où en est ma commande', { precisionRequise: { manque: 'objet_de_la_demande' } });
        e.autresCommandes = [{ numero: '#15400', etat: 1, colise: false, creeeIlYaJours: 20, creeeLe: '2026-10-20T09:00:00+01:00' } as Entree['autresCommandes'][number]];
      },
    });
    assert.equal(s.motif, 'urgence_prime_sur_precision');
    assert.notEqual(s.codeMessage, 'T150');
  });

  it('le message réclame de l\'argent : exception d\'avant', () => {
    avant(decider({}, { texte: 'Bonjour, où en est ma commande #15432 ? Sinon je souhaite être remboursée. Camille' }));
  });

  it('le message porte un signalement (plainte) : exception d\'avant', () => {
    avant(decider({}, { texte: 'Bonjour, où en est ma commande #15432 ? C\'est inadmissible. Camille' }));
  });

});

describe('T150 : catalogue, rendu et relecture à l\'envoi', () => {
  it('code du routeur, nature « réponse », flux 1, ombre seule', () => {
    assert.equal(MODELES.T150, 'client-colis-indique-livre');
    assert.equal(NATURE_APRES_T9.T150, 'reponse');
    assert.equal(FLUX_DU_CODE.T150, 'flux_1');
    assert.deepEqual(MODELES_OMBRE_SEULE, ['T150', 'T160', 'T161', 'T162', 'T163', 'T164', 'T165', 'T170', 'T180', 'T181', 'T182', 'T183', 'T184', 'T185', 'T186', 'T187', 'T38']); // SUIVI-SANS-LIEN-1202 : T184 à T187 ; ARTICLE-MANQUANT-SANS-NUMERO-1202 : T183 ; COLIS-BLOQUE-RUPTURE-1202 : T38 ; MODELES-MANQUANTS-1202 (2026-12-02) : T180 à T182 ; NEGO-1201 (2026-12-01) : T160 à T165, ombre seule aussi ; FACTURE-1201 : T170
  });

  it('le gabarit se rend sans date, sans délai, sans chiffre hors n° et lien', () => {
    const r = rendreMessageDe('T150', lireMd('client-colis-indique-livre.fr.md'), {
      prenom: 'Camille', numero_commande: NUMERO, variante: null, transporteur: null, colis: 1, lien_suivi: LIEN,
    });
    assert.ok(r.corps.startsWith('Bonjour Camille,'), r.corps);
    assert.ok(r.corps.includes(`votre commande ${NUMERO} est indiquée comme livrée par le transporteur`));
    assert.ok(r.corps.includes(LIEN));
    assert.ok(r.corps.endsWith('L’équipe Brow.X Professionnel ✨'));
    const sansVariables = r.corps.replace(LIEN, '').replace(NUMERO, '');
    assert.doesNotMatch(sansVariables, /\d/);
    assert.doesNotMatch(sansVariables, /\b(?:jours?|heures?|semaines?|demain|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|délai|sous \d|d’ici|d'ici)\b/i);
  });

  it('relecture à l\'envoi : tous les colis à 90 et lien conforme, sinon annulation', () => {
    const relu = (etats: number[], colis: { numeroSuivi: string | null; url: string | null; dateExpedition?: string | null }[]) => ({ etats, colise: false, colis } as Parameters<typeof suiviPermis>[1]);
    assert.deepEqual(suiviPermis('T150', relu([90, 90], colisOk)), { ok: true, lien: LIEN });
    assert.deepEqual(suiviPermis('T150', relu([90, 70], colisOk)), { ok: false, motif: 'etat_change' });
    assert.deepEqual(suiviPermis('T150', relu([90], [])), { ok: false, motif: 'etat_change' });
    assert.deepEqual(suiviPermis('T150', relu([90, 90], [{ numeroSuivi: 'SUIVI0001', url: 'https://suivi.exemple.test/x' }])), { ok: false, motif: 'lien_suivi_change' });
  });
});

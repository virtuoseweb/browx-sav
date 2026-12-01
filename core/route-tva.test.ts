// FACTURE-1201 (2026-12-01) : T170, n° de TVA seul ajouté à la commande. Chemin réel : router() sur une entrée typée, puis le rendu du gabarit (core/modeles.ts).
// Chaque condition manquante rend l'exception d'avant (intention_facture_sans_flux). Données synthétiques seulement (SIREN fictif 123456789, clé 32).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MODELES, MODELES_OMBRE_SEULE, NATURE_APRES_T9, router } from './route.ts';
import type { CommandeLue, Entree, Sortie, SortieClassifieur } from './route.ts';
import { lireMd, rendreMessageDe } from './modeles.ts';
import { FLUX_DU_CODE } from './flux.ts';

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

const TEXTE = 'Bonjour, pouvez-vous ajouter mon numéro de TVA FR32123456789 à la facture de la commande #15432 ? Merci, Camille';
function decider(c: Partial<CommandeLue>, o: Options = {}): Sortie {
  const texte = o.texte ?? TEXTE;
  const passage = o.passage ?? 'ajouter mon numéro de TVA';
  const intention = o.intention ?? 'facture';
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

const toujoursAvant = (s: Sortie): void => {
  assert.equal(s.route, 'exception', `${s.motif} ${s.regle}`);
  assert.equal(s.codeMessage, null);
};

describe('T170 : n° de TVA seul ajouté à la commande (FACTURE-1201)', () => {
  it('cas nominal : T170 en route idéale, exception en route du jour, motif fixe sans le n° de TVA', () => {
    const s = decider({});
    assert.equal(s.route, 'modele_brow_x', `${s.motif} ${s.regle}`);
    assert.equal(s.codeMessage, 'T170');
    assert.equal(s.modele, 'client-facture-tva-ajoutee');
    assert.equal(s.motif, 'facture_tva_a_ajouter');
    assert.equal(s.routeAujourdhui, 'exception');
    assert.equal(s.prenom, 'Camille');
    assert.ok(MODELES_OMBRE_SEULE.includes('T170'));
    assert.equal(FLUX_DU_CODE.T170, 'facture');
    assert.doesNotMatch(JSON.stringify(s), /FR32123456789|32123456789/, 'la valeur n\'entre jamais dans la sortie ni le diagnostic');
    const ouvert = decider({}, { entree: (e) => { e.contexte.brouillonsOuverts = ['T19', 'T170']; } });
    assert.equal(ouvert.routeAujourdhui, 'exception');
  });
  it('le gabarit se rend sans répéter le n° de TVA', () => {
    const md = lireMd('client-facture-tva-ajoutee.fr.md');
    const r = rendreMessageDe('T170', md, { prenom: 'Camille', numero_commande: '#15432' } as never);
    assert.match(r.corps, /commande n° #?15432/);
    assert.doesNotMatch(r.corps, /FR\d|—/);
  });
  it('suite simple : réponse à la demande d\'informations T92', () => {
    const s = decider({}, { entree: (e) => { e.fil.modeleDejaEnvoye = 'T92'; e.fil.messagesSortants = 1; e.fil.etat = 'ATTENTE_CLIENTE' as never; } });
    assert.equal(s.codeMessage, 'T170', `${s.motif}`);
  });
  it('refus : SIRET seul, clé fausse, deux n°, TVA + SIRET', () => {
    for (const texte of [
      'Bonjour, pouvez-vous ajouter mon SIRET 12345678900012 à la facture de la commande #15432 ? Merci',
      'Bonjour, pouvez-vous ajouter mon numéro de TVA FR33123456789 à la facture de la commande #15432 ? Merci',
      'Bonjour, mon numéro de TVA FR32123456789 ou DE123456789 pour la facture de la commande #15432, merci',
      'Bonjour, mon numéro de TVA FR32123456789 et mon SIRET 12345678900012 pour la facture de la commande #15432, merci',
    ]) toujoursAvant(decider({}, { texte }));
  });
  it('refus : TVA + adresse de facturation, raison sociale, « refaire » : l\'équipe', () => {
    for (const texte of [
      'Bonjour, mon numéro de TVA FR32123456789 et ma nouvelle adresse de facturation pour la facture de la commande #15432, merci',
      'Bonjour, mon numéro de TVA FR32123456789 et la raison sociale Salon Fictif pour la facture de la commande #15432, merci',
      'Bonjour, merci de refaire la facture de la commande #15432 avec la TVA FR32123456789, le montant est faux',
    ]) toujoursAvant(decider({}, { texte }));
  });
  it('refus : identité hors voie 1, expéditeur non authentifié, commande annulée ou remboursée, second message, fil repris', () => {
    toujoursAvant(decider({ emailIdentique: false }));
    toujoursAvant(decider({}, { entree: (e) => { e.expediteur.authentifie = false; } }));
    toujoursAvant(decider({ annulee: true }));
    toujoursAvant(decider({ remboursement: true }));
    toujoursAvant(decider({}, { entree: (e) => { e.messages.push({ texte: 'Merci', recuLe: '2026-11-10T09:30:00+01:00' }); } }));
    toujoursAvant(decider({}, { entree: (e) => { e.fil.modeleDejaEnvoye = 'T14'; e.fil.messagesSortants = 1; } }));
  });
  it('autres intentions ou sans n° de TVA : jamais T170', () => {
    assert.notEqual(decider({}, { intention: 'suivi_colis' }).codeMessage, 'T170');
    assert.notEqual(decider({}, { texte: 'Bonjour, pouvez-vous m\'envoyer la facture de la commande #15432 ? Merci' }).codeMessage, 'T170');
  });
});

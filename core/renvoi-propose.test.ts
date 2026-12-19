// RENVOI-PROPOSE-1219 : renvoi et changement d'adresse proposés À CÔTÉ de l'exception, pour les fiches simulées de l'ombre (jobs/ombre-humain.ts).
// Chemin réel : router() sur une entrée typée, puis renvoiProposeDeDecision et adresseProposeeDeDecision (core/preparation.ts). Données fictives seulement.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { adresseProposeeDeDecision, conclureRenvoiPropose, renvoiProposeDeDecision } from './preparation.ts';
import { router } from './route.ts';
import type { CommandeLue, Entree, Sortie, SortieClassifieur } from './route.ts';

const NUMERO = '#15432';
const LIGNES = [
  { titre: 'Velvet Fix Pad', sku: 'VELVETFIXPAD', quantite: 1 },
  { titre: 'Brow Glue Ultra', sku: 'GLUE200', quantite: 2 },
];

const classifieur = (intention: string): SortieClassifieur => ({
  intention, sousType: null, numero: '15432', langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false,
  signaux: [], articlesCites: [], passages: [], raisonSociale: null,
} as SortieClassifieur);

function commande(p: Partial<CommandeLue> = {}): CommandeLue {
  return {
    numero: NUMERO, etat: 90, etatsColis: [90], carrierCode: 'CHR_STD', colise: false, ageColisageMinJO: null, ageColisageMaxJO: null,
    immobileJO: null, colisSuivi: [], preuveTransporteur: null, creeeIlYaJours: 6, expedieeIlYaJours: 5, livreeIlYaJours: 1, etatRelu: true,
    ecartParcelOrderLines: false, fulfillment: 'FULFILLED', retourExistant: false, remboursement: false, annulee: false, articleRembourse: false,
    commandeIncomplete: false, articleRecuEgalLigneCommandee: true, manque: null, livreeLe: '2026-11-09T14:00:00Z', pays: 'FR', lignes: null,
    lignesSku: LIGNES, casEnregistre: false, emailIdentique: true, codePostal: null, raisonSociale: null, prenom: null, ...p,
  };
}

function cas(p: { texte?: string; c?: Partial<CommandeLue>; A?: string; B?: string; pieces?: number; images?: number[] } = {}): { e: Entree; s: Sortie } {
  const e: Entree = {
    contexte: {
      maintenant: '2026-11-10T11:00:00+01:00', mode: 'a', passage: '11h', fermetureDeclaree: false, rangDansPassage: null, plafondParPassage: null,
      ticketF1: null, rebondNotreEnvoi: false, ticketF1Ouvert: false,
    },
    canal: 'email', categorie: null, objet: '',
    messages: [{ texte: p.texte ?? 'Bonjour, il manque le Velvet Fix Pad dans ma commande #15432, voir la photo. Merci.', recuLe: '2026-11-10T09:00:00+01:00' }],
    texteMasque: '', piecesJointes: p.pieces ?? 1, imagesEnLigneKo: p.images ?? [], exclusion: null,
    expediteur: { adresseBrowX: false, authentifie: true, replyToDifferent: false, nomAffichage: null },
    fil: {
      etat: 'NOUVEAU', messagesSortants: 0, modeleDejaEnvoye: null, messageOrigine: null, precisionVariante: null, numeroDossier: null, dossier: null,
      validationHumaine: false, messageHumainPosterieurAValidation: false, dossierDejaTicket: false, t6Envoye: false, reponduParBrouillon: false, envoiAmbigu: null,
    },
    A: classifieur(p.A ?? 'erreur_preparation'), B: classifieur(p.B ?? p.A ?? 'erreur_preparation'), commandes: { [NUMERO]: commande(p.c) }, autresCommandes: [],
    numerosConnusBase: [], historiqueEnvois: [], doublons: { autresFils: 0, elu: true }, corroboration: false,
  };
  return { e, s: router(e) };
}
const renvoi = (p: Parameters<typeof cas>[0] = {}) => {
  const { e, s } = cas(p);
  return renvoiProposeDeDecision(e, s, e.A!.intention, e.B!.intention);
};

describe('renvoi proposé (fiche simulée)', () => {
  it('le produit nommé avec une photo : une unité de sa ligne', () => {
    assert.deepEqual(renvoi(), { commande: NUMERO, lignes: [{ sku: 'VELVETFIXPAD', quantite: 1 }], motif: 'produit_nomme' });
  });
  it('une image en ligne de plus de 30 Ko vaut une photo ; 30 Ko ou moins, non', () => {
    assert.equal(renvoi({ pieces: 0, images: [31] })?.motif, 'produit_nomme');
    assert.equal(renvoi({ pieces: 0, images: [30] }), null);
  });
  it('le manque prouvé par les colis l\'emporte, même sans photo ni nom, avec une seule des deux lectures', () => {
    const r = renvoi({ texte: 'Il manque un article, commande #15432.', pieces: 0, B: 'suivi_colis', c: { manque: [{ sku: 'GLUE200', quantite: 1 }] } });
    assert.deepEqual(r, { commande: NUMERO, lignes: [{ sku: 'GLUE200', quantite: 1 }], motif: 'manque_prouve' });
  });
  it('commande d\'une seule ligne, produit non nommé : cette ligne', () => {
    const r = renvoi({ texte: 'Je n\'ai pas reçu le bon produit, commande #15432, photo jointe.', c: { lignesSku: [LIGNES[1]!] } });
    assert.deepEqual(r, { commande: NUMERO, lignes: [{ sku: 'GLUE200', quantite: 1 }], motif: 'ligne_unique' });
  });
  it('aucune fiche : sans photo, deux lignes sans nom, SKU vide, lignes non lues', () => {
    assert.equal(renvoi({ pieces: 0 }), null);
    assert.equal(renvoi({ texte: 'Je n\'ai pas reçu le bon produit, commande #15432.' }), null);
    assert.equal(renvoi({ c: { lignesSku: [{ titre: 'Velvet Fix Pad', sku: null, quantite: 1 }] } }), null);
    assert.equal(renvoi({ c: { lignesSku: null } }), null);
  });
  it('aucune fiche : demande d\'argent, refus du renvoi, commande remboursée, annulée, retournée, non expédiée', () => {
    assert.equal(renvoi({ texte: 'Il manque le Velvet Fix Pad, commande #15432, je veux être remboursée.' }), null);
    assert.equal(renvoi({ texte: 'Il manque le Velvet Fix Pad, commande #15432, pas de renvoi svp.' }), null);
    for (const c of [{ remboursement: true }, { articleRembourse: true }, { annulee: true }, { retourExistant: true }, { fulfillment: 'UNFULFILLED' as const }]) {
      assert.equal(renvoi({ c }), null, JSON.stringify(c));
    }
  });
  it('routeur sorti avant le n° (pièce jointe) : la seule commande lue écrite dans le message ; deux écrites, aucune', () => {
    const { e, s } = cas();
    assert.equal(s.diagnostic.numeroRetenu, null, 'la garde des pièces sort avant le n°');
    e.commandes['#15433'] = commande({ numero: '#15433' });
    assert.notEqual(renvoiProposeDeDecision(e, s, 'erreur_preparation', 'erreur_preparation'), null, 'la seconde commande n\'est pas écrite');
    e.messages[0]!.texte += ' Et aussi la #15433.';
    assert.equal(renvoiProposeDeDecision(e, s, 'erreur_preparation', 'erreur_preparation'), null);
  });
  it('aucune fiche : identité hors voie 1, lectures en désaccord sans manque prouvé, autre intention', () => {
    assert.equal(renvoi({ c: { emailIdentique: false } }), null);
    assert.equal(renvoi({ B: 'produit_defectueux' }), null);
    assert.equal(renvoi({ A: 'suivi_colis' }), null);
  });
});

describe('renvoi proposé : défaut et raisons', () => {
  it('produit défectueux nommé avec photo, deux lectures d\'accord : fiche comptée à part (defaut_nomme)', () => {
    assert.equal(renvoi({ A: 'produit_defectueux', texte: 'Le Velvet Fix Pad est arrivé cassé, commande #15432, photo jointe.' })?.motif, 'defaut_nomme');
  });
  it('raison de l\'absence de fiche, en code', () => {
    const raison = (p: Parameters<typeof cas>[0]) => {
      const { e, s } = cas(p);
      const r = conclureRenvoiPropose(e, s, e.A!.intention, e.B!.intention);
      return 'aucun' in r ? r.aucun : r.motif;
    };
    assert.equal(raison({ pieces: 0 }), 'sans_photo');
    assert.equal(raison({ A: 'suivi_colis' }), 'intention');
    assert.equal(raison({ c: { lignesSku: undefined } }), 'lignes_non_lues');
    assert.equal(raison({ texte: 'Erreur dans ma commande #15432, photo jointe.' }), 'produit_non_nomme');
    assert.equal(raison({ texte: 'Il manque le Velvet Fix Pad, photo jointe.' }), 'produit_nomme', 'sans n° écrit : la seule commande lue à son adresse');
    assert.equal(raison({ texte: 'Il manque le Velvet Fix Pad, photo jointe.', c: { emailIdentique: false } }), 'commande_non_retenue');
  });
});

describe('renvoi proposé : commande et photo hors du message du rang (rejeu)', () => {
  it('sans commande lue : la seule commande de l\'expéditrice d\'avant le message (commandeSeuleDuClient)', () => {
    const { e, s } = cas({ texte: 'Il manque le Velvet Fix Pad, photo jointe.' });
    const c = e.commandes[NUMERO]!;
    e.commandes = {};
    assert.equal(renvoiProposeDeDecision(e, s, 'erreur_preparation', 'erreur_preparation'), null);
    e.commandeSeuleDuClient = c;
    assert.deepEqual(renvoiProposeDeDecision(e, s, 'erreur_preparation', 'erreur_preparation')?.commande, NUMERO);
    e.commandeSeuleDuClient = { ...c, emailIdentique: false };
    assert.equal(renvoiProposeDeDecision(e, s, 'erreur_preparation', 'erreur_preparation'), null, 'jamais hors de son adresse');
  });
  it('la photo d\'un message plus ancien du fil compte (pieceDansLeFil)', () => {
    const { e, s } = cas({ pieces: 0 });
    assert.equal(renvoiProposeDeDecision(e, s, 'erreur_preparation', 'erreur_preparation'), null);
    e.pieceDansLeFil = true;
    assert.equal(renvoiProposeDeDecision(e, s, 'erreur_preparation', 'erreur_preparation')?.motif, 'produit_nomme');
  });
});

describe('changement d\'adresse proposé (fiche simulée)', () => {
  const adresse = (p: Parameters<typeof cas>[0], route: Partial<Sortie> = { route: 'exception', motif: 'veto_autoErreur' }) => {
    const { e, s } = cas({ A: 'modification', pieces: 0, texte: 'Bonjour, je voudrais changer l\'adresse de livraison de ma commande #15432. Merci.', ...p });
    return adresseProposeeDeDecision(e, { ...s, ...route }, e.A!.intention, e.B!.intention);
  };
  const avantColisage = { etat: 25, etatsColis: [], fulfillment: 'UNFULFILLED' as const, statutFinancier: 'PAID', expedieeIlYaJours: null, livreeIlYaJours: null };
  it('avant le colisage, sur une autre exception du routeur : fiche d\'adresse', () => {
    assert.deepEqual(adresse({ c: avantColisage }), { commande: NUMERO, type: 'adresse', voie: 'ticket_f7' });
  });
  it('aucune fiche : colisée, expédiée, hors exception, sortie déjà couverte par la chaîne', () => {
    assert.equal(adresse({ c: { ...avantColisage, etat: 30, etatsColis: [30] } }), null);
    assert.equal(adresse({ c: { ...avantColisage, fulfillment: 'FULFILLED' } }), null);
    assert.equal(adresse({ c: avantColisage }, { route: 'modele_brow_x', motif: 'x' }), null);
    assert.equal(adresse({ c: avantColisage }, { route: 'exception', motif: 'intention_modification_sans_flux' }), null);
  });
});
